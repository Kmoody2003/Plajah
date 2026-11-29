// Scatter brush (level editor, plan phase G): paint many copies of a piece — trees, rocks, lanterns — by
// dragging across the World view, or rub them out. The game page works out where each copy lands (it knows
// the ground); the Studio turns a whole stroke into one undoable step.

import type { GameLevel, Instance, Vec3 } from './schema';
import type { Op } from './ops';
import { newInstance, prefabById } from './prefabs';
import { clampScale, isLibraryPrefab, libraryAssetId, libraryInstance } from './libraryPieces';

export interface ScatterBrush {
  /** Brush radius in metres. */
  radius: number;
  /** Least distance between two copies, in metres. */
  spacing: number;
  /** Turn each copy a random way. */
  turn: boolean;
  /** Size range for library pieces (built-in pieces stay at 1). */
  sizeMin: number;
  sizeMax: number;
  /** Rub out instead of paint. */
  erase?: boolean;
}

export const DEFAULT_BRUSH: ScatterBrush = { radius: 4, spacing: 2.5, turn: true, sizeMin: 0.85, sizeMax: 1.2 };
/** Most copies one stroke may add, and most pieces a level may hold, so a long drag can't sink the frame rate. */
export const MAX_STROKE = 150;
export const MAX_LEVEL_PIECES = 1500;

export interface ScatterPoint { pos: Vec3; yaw: number; scale: number }

/** Small seeded random numbers (mulberry32), so tests and replays are repeatable. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clampBrush(b: Partial<ScatterBrush>): ScatterBrush {
  const n = (v: unknown, d: number, lo: number, hi: number) => (Number.isFinite(v as number) ? Math.min(hi, Math.max(lo, v as number)) : d);
  const radius = n(b.radius, DEFAULT_BRUSH.radius, 0.5, 30);
  const spacing = n(b.spacing, DEFAULT_BRUSH.spacing, 0.3, 20);
  const lo = n(b.sizeMin, DEFAULT_BRUSH.sizeMin, 0.1, 5), hi = n(b.sizeMax, DEFAULT_BRUSH.sizeMax, 0.1, 5);
  return { radius, spacing, turn: b.turn ?? DEFAULT_BRUSH.turn, sizeMin: Math.min(lo, hi), sizeMax: Math.max(lo, hi), erase: !!b.erase };
}

/**
 * One dab of the brush at (cx, cz): spots inside the circle, each at least `spacing` from every spot in
 * `taken` (copies already there and earlier dabs of this stroke) and from each other. Heights are the
 * caller's (the game drops each spot onto the ground). Returns x, z, a turn in degrees and a size.
 */
export function dab(cx: number, cz: number, brush: ScatterBrush, taken: Array<[number, number]>, rand: () => number): Array<{ x: number; z: number; yaw: number; scale: number }> {
  const { radius, spacing } = brush;
  const near = taken.filter(([x, z]) => Math.hypot(x - cx, z - cz) < radius + spacing);
  const out: Array<{ x: number; z: number; yaw: number; scale: number }> = [];
  // about as many spots as the circle holds at this spacing (hexagonal packing ≈ 0.9·r²/s²), tried a few times each
  const want = Math.max(1, Math.round((0.9 * radius * radius) / (spacing * spacing)));
  const tries = want * 8;
  for (let i = 0; i < tries && out.length < want; i++) {
    const r = radius * Math.sqrt(rand()), a = rand() * Math.PI * 2;
    const x = cx + r * Math.cos(a), z = cz + r * Math.sin(a);
    const clear = (p: [number, number]) => Math.hypot(p[0] - x, p[1] - z) >= spacing;
    if (!near.every(clear) || !out.every(o => Math.hypot(o.x - x, o.z - z) >= spacing)) continue;
    const yaw = brush.turn ? Math.round((rand() * 360 - 180) * 10) / 10 : 0;
    const scale = Math.round((brush.sizeMin + rand() * (brush.sizeMax - brush.sizeMin)) * 100) / 100;
    out.push({ x, z, yaw, scale });
  }
  return out;
}

/** Ids of the pieces inside the circle — only copies of `prefab` when one is given, else any piece. */
export function eraseIn(instances: Instance[], cx: number, cz: number, radius: number, prefab?: string | null): string[] {
  return instances.filter(i => (!prefab || i.prefab === prefab) && Math.hypot(i.pos[0] - cx, i.pos[2] - cz) <= radius).map(i => i.id);
}

/** Where copies of `prefab` already stand, for spacing a new stroke against them. */
export const spotsOf = (instances: Instance[], prefab: string): Array<[number, number]> => instances.filter(i => i.prefab === prefab).map(i => [i.pos[0], i.pos[2]]);

/**
 * A whole stroke as one undoable step: a copy of `prefab` at each point. Library pieces take the point's
 * size; built-in pieces stay at size 1 (they are built in world space and don't scale). Points past what
 * the level may hold are dropped. Returns null when there is nothing to add.
 */
export function scatterOp(level: GameLevel, prefab: string, points: ScatterPoint[], taken: string[], name = 'piece'): { op: Op; added: number } | null {
  const room = Math.max(0, MAX_LEVEL_PIECES - level.instances.length);
  const use = points.slice(0, Math.min(MAX_STROKE, room));
  const d = prefabById(prefab);
  const libId = isLibraryPrefab(prefab) ? libraryAssetId(prefab) : null;
  if (!use.length || (!d && !libId)) return null;
  const ids = [...taken];
  const ops: Op[] = use.map(p => {
    let inst: Instance;
    if (d) inst = newInstance(d, p.pos, p.yaw, ids);
    else {
      const s = clampScale(p.scale);
      inst = { ...libraryInstance(libId!, name, p.pos, ids), rot: [0, p.yaw, 0], scale: [s, s, s] };
    }
    ids.push(inst.id);
    return { op: 'putInstance', levelId: level.id, instance: inst };
  });
  const what = d?.name ?? name;
  return { op: { op: 'batch', label: `Scattered ${ops.length} × ${what} in ${level.name}`, ops }, added: ops.length };
}

/** Rubbing out as one undoable step. */
export function eraseOp(level: GameLevel, ids: string[]): Op | null {
  const have = new Set(level.instances.map(i => i.id));
  const del = [...new Set(ids)].filter(id => have.has(id));
  if (!del.length) return null;
  return { op: 'batch', label: `Removed ${del.length} piece${del.length === 1 ? '' : 's'} in ${level.name}`, ops: del.map(instanceId => ({ op: 'removeInstance', levelId: level.id, instanceId })) };
}

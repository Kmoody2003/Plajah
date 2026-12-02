// Terrain sculpt (level editor, plan phase G): raise, lower, smooth and flatten the ground by dragging in the
// World view. The sculpt is a layer on top of the level's own ground: a grid of points (1 m apart) whose surface
// height is stored wherever it rises above that ground. Lowering takes sculpted ground back down to the level's
// own ground (it can't dig below it). No three.js here: the World view, Play and tests all use it.

import type { GameLevel, LevelTerrain } from './schema';
import type { Op } from './ops';

export type SculptTool = 'raise' | 'lower' | 'smooth' | 'flatten';
export const SCULPT_TOOLS: SculptTool[] = ['raise', 'lower', 'smooth', 'flatten'];
export interface SculptBrush { tool: SculptTool; radius: number; strength: number }
export const DEFAULT_SCULPT: SculptBrush = { tool: 'raise', radius: 6, strength: 0.5 };
export const SCULPT_INFO: Record<SculptTool, { name: string; blurb: string }> = {
  raise: { name: 'Raise', blurb: 'Build up hills and mounds.' },
  lower: { name: 'Lower', blurb: 'Take sculpted ground back down.' },
  smooth: { name: 'Smooth', blurb: 'Soften bumps and sharp edges.' },
  flatten: { name: 'Flatten', blurb: 'Level to the height where the stroke starts.' },
};
export const TERRAIN_CELL = 1;
/** Highest a hill can rise above the level's own ground. */
export const MAX_RAISE = 40;
/** Most sculpted points a level can hold (about 300 m × 300 m of hills). */
export const MAX_POINTS = 90000;
/** Metres a dab at full strength moves the centre of the brush. */
const RATE = 0.25;
/** How far above its neighbour a point's ground can be (1 m apart) and still count as the same ground. */
const STEP = 1.5;

export const clampSculpt = (b: SculptBrush): SculptBrush => ({
  tool: SCULPT_TOOLS.includes(b.tool) ? b.tool : 'raise',
  radius: Math.min(40, Math.max(1, Number.isFinite(b.radius) ? b.radius : 6)),
  strength: Math.min(1, Math.max(0.05, Number.isFinite(b.strength) ? b.strength : 0.5)),
});

export const key = (i: number, j: number) => `${i},${j}`;
export const parseKey = (k: string): [number, number] => { const c = k.indexOf(','); return [+k.slice(0, c), +k.slice(c + 1)]; };
const cm = (n: number) => Math.round(n * 100) / 100;

/** Soft brush: 1 at the centre, 0 at the rim, flat-topped. */
export const falloff = (d: number, r: number) => (d >= r ? 0 : (1 - (d / r) ** 2) ** 2);

/** The level's own ground at grid point (i, j), searching down from `fromY`; null where there is none. */
export type BaseAt = (i: number, j: number, fromY: number) => number | null;

/**
 * A stroke in progress: a working copy of the heights plus the ground under every point it has touched.
 * Each dab changes `heights` in place and records the points it touched; `changes()` is what the stroke did.
 */
export class SculptStroke {
  readonly heights: Map<string, number>;
  private readonly before: Record<string, number>;
  private readonly base = new Map<string, number | null>();
  private readonly known: Record<string, number>;
  readonly touched = new Set<string>();
  /** Flatten: the height the stroke levels to (where it started). */
  flatTo: number | null = null;
  constructor(terrain: LevelTerrain | undefined, private brush: SculptBrush, private baseAt: BaseAt, readonly cell = terrain?.cell ?? TERRAIN_CELL) {
    this.before = terrain?.heights ?? {};
    this.heights = new Map(Object.entries(this.before));
    this.known = terrain?.ground ?? {};
    for (const [k, g] of Object.entries(this.known)) this.base.set(k, g);
  }

  /**
   * The level's own ground at a point (remembered). New points are searched for from a little above the ground the
   * brush stands on, never from the top of a hill: from up there the search finds treetops and roofs instead.
   */
  groundAt(i: number, j: number, fromY: number): number | null {
    const k = key(i, j);
    if (this.base.has(k)) return this.base.get(k)!;
    const y = this.baseAt(i, j, fromY);
    this.base.set(k, y);
    return y;
  }

  /** The ground at a point if already found (no search). */
  knownGround(k: string): number | null | undefined { return this.base.get(k); }

  /** Surface height at a point: sculpted height, or the ground. */
  surface(i: number, j: number, fromY: number): number | null {
    return this.heights.get(key(i, j)) ?? this.groundAt(i, j, fromY);
  }

  /**
   * One dab at (x, z). `groundY` is the level's own ground under the cursor (not the top of a hill); where the
   * centre's ground is already known, that is used instead.
   */
  dab(x: number, z: number, groundY: number): string[] {
    const { tool, radius, strength } = this.brush;
    const c = this.cell, r = radius;
    const y = this.base.get(key(Math.round(x / c), Math.round(z / c))) ?? groundY;
    const i0 = Math.ceil((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.ceil((z - r) / c), j1 = Math.floor((z + r) / c);
    // Find the ground under the brush (and one point past it: a hill's edge comes down onto it), walking out from
    // the centre: each point is searched for from a little above its neighbours' ground. Gentle slopes are followed;
    // a wall or a rock is too tall a step, so the search starts inside it and finds the floor beside it instead.
    const ring: Array<[number, number, number]> = [];
    for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) ring.push([i, j, Math.hypot(i * c - x, j * c - z)]);
    ring.sort((a, b) => a[2] - b[2]);
    for (const [i, j] of ring) {
      if (this.base.has(key(i, j))) continue;
      let from = Infinity;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const g = this.base.get(key(i + di, j + dj)); if (g !== null && g !== undefined && g < from) from = g; }
      this.groundAt(i, j, (from === Infinity ? y : from) + STEP);
    }
    if (tool === 'flatten' && this.flatTo === null) {
      this.flatTo = this.surface(Math.round(x / c), Math.round(z / c), y + 3) ?? y;
    }
    // smooth reads every neighbour before writing any of them
    const reads = new Map<string, number>();
    if (tool === 'smooth') {
      for (let j = j0 - 1; j <= j1 + 1; j++) for (let i = i0 - 1; i <= i1 + 1; i++) {
        const s = this.surface(i, j, y + 3);
        if (s !== null) reads.set(key(i, j), s);
      }
    }
    const out: string[] = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const w = falloff(Math.hypot(i * c - x, j * c - z), r) * strength;
      if (w <= 0) continue;
      const k = key(i, j);
      if (!this.heights.has(k) && this.heights.size >= MAX_POINTS) continue;
      const g = this.groundAt(i, j, y + 3);
      if (g === null) continue;
      const cur = this.heights.get(k) ?? g;
      let next = cur;
      if (tool === 'raise') next = cur + w * RATE;
      else if (tool === 'lower') next = cur - w * RATE;
      else if (tool === 'flatten') next = cur + ((this.flatTo ?? cur) - cur) * Math.min(1, w * 1.5);
      else {
        let sum = 0, n = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const s = reads.get(key(i + di, j + dj)); if (s !== undefined) { sum += s; n++; } }
        if (n) next = cur + (sum / n - cur) * Math.min(1, w * 1.5);
      }
      next = cm(Math.min(g + MAX_RAISE, Math.max(g, next)));
      if (next - g < 0.01) { if (this.heights.delete(k)) { this.touched.add(k); out.push(k); } continue; }
      if (next !== this.heights.get(k)) { this.heights.set(k, next); this.touched.add(k); out.push(k); }
    }
    return out;
  }

  /**
   * What the stroke changed: new heights by point (null where a point went back to the level's ground), and the
   * level's ground under the sculpted points and around them that wasn't known before (so Play needn't search).
   */
  changes(): SculptChanges {
    const set: Record<string, number | null> = {};
    for (const k of this.touched) {
      const now = this.heights.get(k) ?? null, was = k in this.before ? this.before[k] : null;
      if (now !== was) set[k] = now;
    }
    const ground: Record<string, number> = {};
    for (const k of Object.keys(set)) {
      if (set[k] === null) continue;
      const [i, j] = parseKey(k);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const n = key(i + di, j + dj), g = this.base.get(n);
        if (g !== null && g !== undefined && !(n in this.known)) ground[n] = cm(g);
      }
    }
    return { set, ground };
  }
}

export interface SculptChanges { set: Record<string, number | null>; ground: Record<string, number> }

/** A stroke's changes as one undoable step, or null if it changed nothing. */
export function sculptOp(level: GameLevel, changes: SculptChanges, tool: SculptTool): Op | null {
  const n = Object.keys(changes.set).length;
  if (!n) return null;
  const word = tool === 'raise' ? 'Raised' : tool === 'lower' ? 'Lowered' : tool === 'smooth' ? 'Smoothed' : 'Flattened';
  return { op: 'sculpt', levelId: level.id, set: changes.set, ...(Object.keys(changes.ground).length ? { ground: changes.ground } : {}), label: `${word} ground (${n} m²)` };
}

/** Put every sculpted point back to the level's own ground. */
export function clearSculptOp(level: GameLevel): Op | null {
  const keys = Object.keys(level.terrain?.heights ?? {});
  if (!keys.length) return null;
  return { op: 'sculpt', levelId: level.id, set: Object.fromEntries(keys.map(k => [k, null])), label: 'Cleared the sculpted ground' };
}

/** "Sculpted ground · 1,240 m²" for the panel. */
export function terrainSummary(t: LevelTerrain | undefined): string {
  const n = Object.keys(t?.heights ?? {}).length;
  return n ? `Sculpted ground · ${n.toLocaleString('en-US')} m²` : 'No sculpted ground yet';
}

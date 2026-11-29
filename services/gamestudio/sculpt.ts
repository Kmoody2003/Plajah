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
const RATE = 0.6;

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
  readonly touched = new Set<string>();
  /** Flatten: the height the stroke levels to (where it started). */
  flatTo: number | null = null;
  constructor(terrain: LevelTerrain | undefined, private brush: SculptBrush, private baseAt: BaseAt, readonly cell = terrain?.cell ?? TERRAIN_CELL) {
    this.before = terrain?.heights ?? {};
    this.heights = new Map(Object.entries(this.before));
  }

  /** The level's own ground at a point (cached). */
  groundAt(i: number, j: number, fromY: number): number | null {
    const k = key(i, j);
    if (this.base.has(k)) return this.base.get(k)!;
    const y = this.baseAt(i, j, Math.max(fromY, this.heights.get(k) ?? -Infinity) + 0.5);
    this.base.set(k, y);
    return y;
  }

  /** Surface height at a point: sculpted height, or the ground. */
  surface(i: number, j: number, fromY: number): number | null {
    return this.heights.get(key(i, j)) ?? this.groundAt(i, j, fromY);
  }

  /** One dab at (x, z); `y` is the height the cursor hit (where to look for the ground from). */
  dab(x: number, z: number, y: number): string[] {
    const { tool, radius, strength } = this.brush;
    const c = this.cell, r = radius;
    const i0 = Math.ceil((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.ceil((z - r) / c), j1 = Math.floor((z + r) / c);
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

  /** What the stroke changed: new heights by point, null where a point went back to the level's ground. */
  changes(): Record<string, number | null> {
    const set: Record<string, number | null> = {};
    for (const k of this.touched) {
      const now = this.heights.get(k) ?? null, was = k in this.before ? this.before[k] : null;
      if (now !== was) set[k] = now;
    }
    return set;
  }
}

/** A stroke's changes as one undoable step, or null if it changed nothing. */
export function sculptOp(level: GameLevel, set: Record<string, number | null>, tool: SculptTool): Op | null {
  const n = Object.keys(set).length;
  if (!n) return null;
  const word = tool === 'raise' ? 'Raised' : tool === 'lower' ? 'Lowered' : tool === 'smooth' ? 'Smoothed' : 'Flattened';
  return { op: 'sculpt', levelId: level.id, set, label: `${word} ground (${n} m²)` };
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

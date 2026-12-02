// Road grading in the Game Studio (level editor, plan phase G): trails, roads and tracks are graded to
// civil-engineering code with the shared civil grading service (services/civil/grade.ts), the same rules Plajah
// Motorsport Apex builds its roads with. On by default; a level can turn it off, and a path can override its level.
//
// A graded path follows a designed vertical profile instead of every bump: never steeper than its class allows,
// smoothed, and laid flat across its width. The ground is built up under it with shoulders and side slopes that
// widen with their height (embankments). Busier classes are graded first and fixed, so a lane meets the road it
// joins at the road's height. Where a road crosses a river it spans the water.
//
// Cuts: where the profile runs below the ground (through a rise, a bump, a hill) the ground is dug down to it, no
// deeper than the class allows, with cut slopes (~1:1.2) up to the ground beside it. A cut below the level's own
// ground comes back in `cuts`: the game hides its own floor over the trench and lets players walk down into it.
// No three.js here: the World view, Play and tests all use it.

import { ROAD_PRIORITY, ROAD_RULES, designProfile, earthworkAt, earthworkReach, type RoadClass } from '../civil/grade';
import { curve, ribbonEdges } from './paths';
import { key, MAX_POINTS } from './sculpt';
import type { GameLevel, LevelPath, PathKind } from './schema';

/** The road class a kind is graded as unless one is picked. */
export const KIND_CLASS: Record<Exclude<PathKind, 'river'>, RoadClass> = { trail: 'lane', road: 'rural', track: 'circuit' };
export const roadClassOf = (p: Pick<LevelPath, 'kind' | 'roadClass'>): RoadClass | null => (p.kind === 'river' ? null : p.roadClass ?? KIND_CLASS[p.kind]);
/** Whether a level grades its roads (on unless turned off). */
export const levelGrades = (l: Pick<GameLevel, 'gradeRoads'> | null | undefined) => l?.gradeRoads !== false;
/** Whether this path is graded: its own setting, else its level's; rivers never. */
export const pathGraded = (p: Pick<LevelPath, 'kind' | 'grade'>, levelOn: boolean) => p.kind !== 'river' && (p.grade ?? levelOn);

/** The level's own ground at grid point (i, j), searching down from `fromY`; null where there is none. */
export type BaseAt = (i: number, j: number, fromY: number) => number | null;

export interface GradeInput {
  paths: LevelPath[];
  /** The level's switch (true unless turned off). */
  on: boolean;
  cell: number;
  /** Sculpted ground heights by grid point ("i,j"), if any: roads are graded over the hills. */
  sculpt?: Map<string, number> | Record<string, number>;
  baseAt: BaseAt;
  /** Dig cuts (default true). False: fill only, the road climbs over every rise. */
  cut?: boolean;
}

export interface GradedPath {
  /** Height of the road surface at each of the path's curve samples (curve(path, 1)). */
  y: number[];
  rcls: RoadClass;
  /** Steepest grade before (the ground as it is) and after grading. */
  steepBefore: number;
  steepAfter: number;
  /** Most fill under it and deepest cut, metres. */
  maxFill: number;
  maxCut: number;
}

/** A grid point dug below the level's own ground: the new surface (`top`) and the ground that was there. */
export interface Cut { top: number; ground: number }

export interface GradeResult {
  paths: Map<string, GradedPath>;
  /** The ground's new height wherever graded roads built it up or dug it down, by grid point. */
  surface: Map<string, number>;
  /** The points dug below the level's own ground. */
  cuts: Map<string, Cut>;
}

const cm = (n: number) => Math.round(n * 100) / 100;
/** Shortest side slope past the shoulder, metres (Studio ground is 1 m cells). */
export const STUDIO_BLEND = 4;

export function gradeLevel(o: GradeInput): GradeResult {
  const out: GradeResult = { paths: new Map(), surface: new Map(), cuts: new Map() };
  const dig = o.cut !== false;
  const c = o.cell;
  const sculpt = o.sculpt instanceof Map ? o.sculpt : new Map(Object.entries(o.sculpt ?? {}));
  const graded = o.paths
    .filter(p => pathGraded(p, o.on) && p.points.length >= 2)
    .map(p => ({ p, rcls: roadClassOf(p)! }))
    .sort((a, b) => ROAD_PRIORITY[a.rcls] - ROAD_PRIORITY[b.rcls]);
  if (!graded.length) return out;

  // the ground as it stands: earlier roads' earthworks, else the sculpted hills, else the level's own ground
  const baseCache = new Map<string, number | null>();
  const base = (i: number, j: number, fromY: number) => {
    const k = key(i, j);
    if (!baseCache.has(k)) baseCache.set(k, o.baseAt(i, j, fromY));
    return baseCache.get(k)!;
  };
  const surf = (i: number, j: number, fromY: number): number | null => {
    const k = key(i, j);
    return out.surface.get(k) ?? sculpt.get(k) ?? base(i, j, fromY);
  };
  const surfAt = (x: number, z: number, fromY: number): number | null => {
    const fx = x / c, fz = z / c, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = surf(i, j, fromY), b = surf(i + 1, j, fromY), d = surf(i, j + 1, fromY), e = surf(i + 1, j + 1, fromY);
    const vals = [[a, (1 - u) * (1 - v)], [b, u * (1 - v)], [d, (1 - u) * v], [e, u * v]] as const;
    let s = 0, w = 0;
    for (const [h, wt] of vals) if (h !== null) { s += h * wt; w += wt; }
    return w > 0 ? s / w : null;
  };

  // rivers: a road over one spans it, and no fill is dumped in the water (the grid points under each river)
  const water = new Set<string>();
  for (const rv of o.paths) {
    if (rv.kind !== 'river' || rv.points.length < 2) continue;
    const r = rv.width / 2 + 0.5, rr = Math.ceil(r / c);
    for (const q of curve(rv, Math.min(1, c))) {
      const ci = Math.round(q[0] / c), cj = Math.round(q[2] / c);
      for (let j = cj - rr; j <= cj + rr; j++) for (let i = ci - rr; i <= ci + rr; i++) if (Math.hypot(i * c - q[0], j * c - q[2]) <= r) water.add(key(i, j));
    }
  }
  const overWater = (x: number, z: number) => water.has(key(Math.round(x / c), Math.round(z / c)));

  /** Carriageway cells already fixed by an earlier (busier) road, and their height. */
  const locked = new Map<string, number>();

  for (const { p, rcls } of graded) {
    // the class's rules, with a shorter minimum side slope: Apex's 5-28 m blend smooths its 4 m height map; the
    // Studio's ground is 1 m cells, so an embankment needs only its own run (still ~1:2 at its steepest)
    const R = { ...ROAD_RULES[rcls], bl: Math.min(ROAD_RULES[rcls].bl, STUDIO_BLEND) };
    const S = curve(p, 1);
    const n = S.length;
    if (n < 2) continue;
    const closed = p.closed && p.points.length >= 3;
    let len = 0;
    for (let i = 1; i < n; i++) len += Math.hypot(S[i][0] - S[i - 1][0], S[i][2] - S[i - 1][2]);
    const step = Math.max(0.25, len / Math.max(1, n - 1));
    const half = p.width / 2;
    const { left, right } = ribbonEdges(S, p.width, closed);
    const raw: number[] = [], floor: number[] = [], hard: boolean[] = [], wet: boolean[] = [];
    for (let i = 0; i < n; i++) {
      const q = S[i];
      const lk = locked.get(key(Math.round(q[0] / c), Math.round(q[2] / c)));
      wet.push(overWater(q[0], q[2]));
      if (lk !== undefined) { raw.push(lk); floor.push(lk); hard.push(true); continue; }
      const g = surfAt(q[0], q[2], q[1] + 3) ?? q[1];
      // fill only: the road never runs below the ground anywhere across its width
      let f = g;
      if (!dig) for (const e of [left[i], right[i]]) { const ge = surfAt(e[0], e[2], g + 1.5); if (ge !== null && ge < g + 3) f = Math.max(f, ge); }
      raw.push(g); floor.push(f); hard.push(false);
    }
    const smooth = Math.max(1, Math.round(4 / step));
    const { y } = designProfile({ ground: raw, step, rule: R, hard, wet, waterLevel: raw[0], smooth, closed, ...(dig ? {} : { cut: 0, floor }) });
    let steepBefore = 0, steepAfter = 0;
    for (let i = 1; i < n; i++) {
      const d = Math.hypot(S[i][0] - S[i - 1][0], S[i][2] - S[i - 1][2]) || step;
      if (!wet[i] && !wet[i - 1]) steepBefore = Math.max(steepBefore, Math.abs(raw[i] - raw[i - 1]) / d);
      steepAfter = Math.max(steepAfter, Math.abs(y[i] - y[i - 1]) / d);
    }

    // earthworks: each grid cell near the road takes its nearest sample's height (carriageway and shoulder fully,
    // the side slope easing back), built up or dug down as far as the class allows
    const reach = earthworkReach(half, R), rc = Math.ceil(reach / c);
    // (cells keyed by number while stamping: this runs on every move while a point is dragged)
    const best = new Map<number, { d: number; q: number; i: number; j: number }>();
    for (let q = 0; q < n; q++) {
      if (wet[q]) continue;
      const ci = Math.round(S[q][0] / c), cj = Math.round(S[q][2] / c);
      for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) {
        const d = Math.hypot(i * c - S[q][0], j * c - S[q][2]);
        if (d > reach) continue;
        const nk = (i + 32768) * 65536 + (j + 32768), b = best.get(nk);
        if (!b) best.set(nk, { d, q, i, j }); else if (d < b.d) { b.d = d; b.q = q; }
      }
    }
    let maxFill = 0, maxCut = 0;
    const mine: Array<[string, number]> = [];
    for (const b of best.values()) {
      const k = key(b.i, b.j);
      if (locked.has(k) || water.has(k)) continue;
      const yq = y[b.q];
      const onRoad = b.d <= Math.max(half + R.sh, c * 0.75);
      if (onRoad) mine.push([k, yq]);
      const h = surf(b.i, b.j, Math.max(raw[b.q], yq) + 1.5);
      if (h === null || Math.abs(yq - h) < 0.02 || (!dig && yq < h)) continue;
      let next = earthworkAt(h, yq, b.d - (half + R.sh), R);
      if (!dig) next = Math.max(h, next);
      if (Math.abs(next - h) < 0.02) continue;
      if (!out.surface.has(k) && !sculpt.has(k) && out.surface.size >= MAX_POINTS) continue;
      out.surface.set(k, cm(next));
      if (next > h) maxFill = Math.max(maxFill, next - h); else maxCut = Math.max(maxCut, h - next);
    }
    for (const [k, v] of mine) locked.set(k, v);
    out.paths.set(p.id, { y: y.map(cm), rcls, steepBefore, steepAfter, maxFill: cm(maxFill), maxCut: cm(maxCut) });
  }
  // the points dug below the level's own ground (not just down a sculpted hill)
  for (const [k, top] of out.surface) {
    const c0 = k.indexOf(','), i = +k.slice(0, c0), j = +k.slice(c0 + 1);
    const g = base(i, j, (sculpt.get(k) ?? top) + 1.5);
    if (g !== null && top < g - 0.02) out.cuts.set(k, { top, ground: cm(g) });
  }
  return out;
}

/** Sculpted hills with the graded roads' earthworks on top: where a road built up or dug the ground, its height wins. */
export function mergeGround(sculpt: Map<string, number> | Record<string, number> | null | undefined, surface: Map<string, number>): Map<string, number> {
  const m = sculpt instanceof Map ? new Map(sculpt) : new Map(Object.entries(sculpt ?? {}));
  for (const [k, v] of surface) m.set(k, v);
  return m;
}

/**
 * The cut under (x, z), from the nearest grid point: the dug surface and the ground that was there, or null where
 * nothing is dug. Games use it to let the player walk down into a cutting and to hide their own floor over it.
 */
export function cutLookup(cuts: Map<string, Cut>, cell: number): ((x: number, z: number) => Cut | null) | null {
  if (!cuts.size) return null;
  return (x, z) => cuts.get(key(Math.round(x / cell), Math.round(z / cell))) ?? null;
}

/** "Graded as a lane: climbs at most 12% (was 31%), up to 1.4 m of fill" for the panel. */
export function gradeSummary(g: Pick<GradedPath, 'steepBefore' | 'steepAfter' | 'maxFill' | 'maxCut'> | undefined, rcls: RoadClass): string {
  const max = Math.round(ROAD_RULES[rcls].g * 1000) / 10;
  if (!g) return `Climbs at most ${max}%`;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const bits = [`climbs at most ${pct(g.steepAfter)}`];
  if (g.steepBefore > g.steepAfter + 0.01) bits[0] += ` (ground ${pct(g.steepBefore)})`;
  if (g.maxFill > 0.05) bits.push(`up to ${g.maxFill.toFixed(1)} m of fill`);
  if (g.maxCut > 0.05) bits.push(`cuts up to ${g.maxCut.toFixed(1)} m deep`);
  return bits.join(', ');
}

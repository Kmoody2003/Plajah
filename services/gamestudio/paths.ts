// Paths and tracks (level editor, plan phase G): trails, roads, rivers and race tracks drawn in the World view.
// A path is a few control points; the line through them is a smooth curve (centripetal Catmull-Rom, which never
// loops or overshoots on sharp corners). The same curve is drawn in the World view, built in Play, and is what
// a racer (Kith Kart, phase H) drives along.

import type { LevelPath, PathKind, PathSurface, Vec3 } from './schema';
import type { Op } from './ops';

export const PATH_DEFAULTS: Record<PathKind, { name: string; width: number; color: number; blurb: string }> = {
  trail: { name: 'Trail', width: 2.5, color: 0x9a7b55, blurb: 'A worn footpath.' },
  road: { name: 'Road', width: 6, color: 0x55524d, blurb: 'A paved way, wide enough to drive.' },
  river: { name: 'River', width: 8, color: 0x2f7fb8, blurb: 'Running water along the line.' },
  track: { name: 'Track', width: 12, color: 0x3a3a44, blurb: 'A race course; close it for a circuit.' },
};
/** Surfaces: names for the panel, and the surface each kind is made of unless one is picked. */
export const SURFACE_INFO: Record<PathSurface, { name: string; blurb: string }> = {
  dirt: { name: 'Dirt', blurb: 'Packed earth and leaves.' },
  gravel: { name: 'Gravel', blurb: 'Loose grey stones.' },
  paving: { name: 'Paving', blurb: 'Laid stone blocks.' },
  asphalt: { name: 'Asphalt', blurb: 'Dark and smooth, for racing.' },
  planks: { name: 'Planks', blurb: 'A boardwalk of old wood.' },
  marble: { name: 'Marble', blurb: 'White stone veined with gold.' },
  snow: { name: 'Snow', blurb: 'Trodden snow and ice.' },
  obsidian: { name: 'Obsidian', blurb: 'Black glassy stone.' },
};
const KIND_SURFACE: Record<Exclude<PathKind, 'river'>, PathSurface> = { trail: 'dirt', road: 'paving', track: 'asphalt' };
/** What a path is made of (null for a river: water). */
export const surfaceOf = (p: Pick<LevelPath, 'kind' | 'surface'>): PathSurface | null => (p.kind === 'river' ? null : p.surface ?? KIND_SURFACE[p.kind]);

export const MIN_WIDTH = 0.5;
export const MAX_WIDTH = 60;
export const MAX_POINTS = 200;
/** Clicks closer than this to the last point are a double-click, not a new point. */
export const MIN_GAP = 0.5;

const r2 = (n: number) => Math.round(n * 100) / 100;
export const clampWidth = (w: number) => (Number.isFinite(w) ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, r2(w))) : 4);

/** A new path from drawn points: near-duplicate clicks dropped, an id like `road-2`. Null if under two points. */
export function newPath(kind: PathKind, points: Vec3[], taken: string[], closed = false): LevelPath | null {
  const pts = dedupe(points).slice(0, MAX_POINTS);
  if (pts.length < 2) return null;
  let n = 1;
  while (taken.includes(`${kind}-${n}`)) n++;
  return { id: `${kind}-${n}`, kind, points: pts, width: PATH_DEFAULTS[kind].width, closed: closed && pts.length >= 3 };
}

export function dedupe(points: Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  for (const p of points) {
    const q: Vec3 = [r2(p[0]), r2(p[1]), r2(p[2])];
    const last = out[out.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[2] - last[2]) >= MIN_GAP) out.push(q);
  }
  return out;
}

/** One point of a centripetal Catmull-Rom segment p1→p2 at t∈[0,1]. */
function catmull(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): Vec3 {
  const knot = (a: Vec3, b: Vec3) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])));
  const t0 = 0, t1 = t0 + knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const lerp = (a: Vec3, b: Vec3, ta: number, tb: number): Vec3 => { const w = (u - ta) / (tb - ta); return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w]; };
  const a1 = lerp(p0, p1, t0, t1), a2 = lerp(p1, p2, t1, t2), a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2), b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

/**
 * The smooth line through a path's points, about `step` metres apart. It passes through every control point;
 * an open path starts and ends on its first and last point, a loop comes back to its start (the first
 * sample is not repeated at the end).
 */
export function curve(path: Pick<LevelPath, 'points' | 'closed'>, step = 1): Vec3[] {
  const P = path.points;
  const n = P.length;
  if (n < 2) return P.map(p => [...p] as Vec3);
  const closed = path.closed && n >= 3;
  const at = (i: number): Vec3 => {
    if (closed) return P[((i % n) + n) % n];
    if (i < 0) return mirror(P[0], P[1]);
    if (i >= n) return mirror(P[n - 1], P[n - 2]);
    return P[i];
  };
  const segs = closed ? n : n - 1;
  const out: Vec3[] = [];
  for (let i = 0; i < segs; i++) {
    const p1 = at(i), p2 = at(i + 1);
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
    const k = Math.max(1, Math.ceil(len / Math.max(0.1, step)));
    for (let j = 0; j < k; j++) out.push(catmull(at(i - 1), p1, p2, at(i + 2), j / k));
  }
  if (!closed) out.push([...P[n - 1]] as Vec3);
  return out;
}
const mirror = (a: Vec3, b: Vec3): Vec3 => [2 * a[0] - b[0], 2 * a[1] - b[1], 2 * a[2] - b[2]];

/** Length along the curve, in metres. */
export function pathLength(path: Pick<LevelPath, 'points' | 'closed'>): number {
  const c = curve(path, 0.5);
  let L = 0;
  for (let i = 1; i < c.length; i++) L += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1], c[i][2] - c[i - 1][2]);
  if (path.closed && c.length > 2) { const a = c[c.length - 1], b = c[0]; L += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); }
  return L;
}

/** Left and right edges of a strip `width` wide along curve samples (flat sideways, following the samples' heights). */
export function ribbonEdges(samples: Vec3[], width: number, closed: boolean): { left: Vec3[]; right: Vec3[] } {
  const left: Vec3[] = [], right: Vec3[] = [];
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const a = closed ? samples[(i - 1 + n) % n] : samples[Math.max(0, i - 1)];
    const b = closed ? samples[(i + 1) % n] : samples[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[2] - a[2];
    const d = Math.hypot(dx, dz) || 1;
    dx /= d; dz /= d;
    const h = width / 2, p = samples[i];
    // left of the direction of travel is (dz, -dx) in x/z
    left.push([p[0] + dz * h, p[1], p[2] - dx * h]);
    right.push([p[0] - dz * h, p[1], p[2] + dx * h]);
  }
  return { left, right };
}

/** Distance in x/z from (x, z) to the segment a→b, and where along it (0..1). */
function segDist(x: number, z: number, a: Vec3, b: Vec3): { d: number; t: number } {
  const vx = b[0] - a[0], vz = b[2] - a[2];
  const L = vx * vx + vz * vz || 1;
  const t = Math.min(1, Math.max(0, ((x - a[0]) * vx + (z - a[2]) * vz) / L));
  return { d: Math.hypot(a[0] + vx * t - x, a[2] + vz * t - z), t };
}

/** Add a point where the line passes nearest to `p` (between the two control points it falls between). */
export function insertPoint(path: LevelPath, p: Vec3): LevelPath {
  if (path.points.length >= MAX_POINTS) return path;
  const P = path.points, n = P.length;
  const segs = path.closed ? n : n - 1;
  let best = 0, bestD = Infinity;
  for (let i = 0; i < segs; i++) { const { d } = segDist(p[0], p[2], P[i], P[(i + 1) % n]); if (d < bestD) { bestD = d; best = i; } }
  const points = [...P];
  points.splice(best + 1, 0, [r2(p[0]), r2(p[1]), r2(p[2])]);
  return { ...path, points };
}

/** Take a point out. A path keeps two points at least; a loop left with two opens up. */
export function removePoint(path: LevelPath, index: number): LevelPath {
  if (path.points.length <= 2 || index < 0 || index >= path.points.length) return path;
  const points = path.points.filter((_, i) => i !== index);
  return { ...path, points, closed: path.closed && points.length >= 3 };
}

export function movePoint(path: LevelPath, index: number, p: Vec3): LevelPath {
  if (index < 0 || index >= path.points.length) return path;
  return { ...path, points: path.points.map((q, i) => (i === index ? [r2(p[0]), r2(p[1]), r2(p[2])] as Vec3 : q)) };
}

export const reversePath = (path: LevelPath): LevelPath => ({ ...path, points: [...path.points].reverse() });

/** How far (x/z) the point is from the path's line. */
export function distanceToPath(path: Pick<LevelPath, 'points' | 'closed'>, x: number, z: number): number {
  const c = curve(path, 1);
  let best = Infinity;
  for (let i = 0; i < c.length - 1 + (path.closed ? 1 : 0); i++) best = Math.min(best, segDist(x, z, c[i], c[(i + 1) % c.length]).d);
  return best;
}

/** A path change as an undoable op. */
export const putPathOp = (levelId: string, path: LevelPath): Op => ({ op: 'putPath', levelId, path });

/** "Road · 142 m · 6 m wide" for lists. */
export function pathSummary(path: LevelPath): string {
  return `${path.name ?? PATH_DEFAULTS[path.kind].name} · ${Math.round(pathLength(path))} m${path.closed ? ' loop' : ''} · ${path.width} m wide`;
}

// Finds the place a person pointed at on any mesh: a hole, the end of a round part, a round edge or a flat face.
// Works from triangles alone, so it is the same for library parts, printed models and opened STEP files.

import { type V3, add, across, cross, dot, len, scale, sub, unit } from './math';
import type { Body, Point } from './types';

interface Ring { c: V3; r: number; /** Straight out of the flat face it lies on. */ z: V3; /** Material inside the ring (the rim of a rod) or outside it (a hole). */ solid: boolean; face: number }
interface Skin { of: Int32Array; /** Triangle to smooth surface, flat or curved. */ curve: Int32Array; normal: V3[]; centre: V3[]; area: number[]; rings: Ring[]; tri: Float64Array }
const kept = new WeakMap<Body, Skin>();

/** Triangles sorted into flat faces, and the round edges of those faces. Done once for each shape. */
function skinOf(b: Body): Skin {
  const had = kept.get(b); if (had) return had; const { positions: p, indices: t } = b, n = t.length / 3, ids = new Map<string, number>(), at: number[] = [], id = new Int32Array(p.length / 3);
  for (let i = 0; i < id.length; i++) { const k = `${Math.round(p[3 * i] * 1e4)},${Math.round(p[3 * i + 1] * 1e4)},${Math.round(p[3 * i + 2] * 1e4)}`; let v = ids.get(k); if (v === undefined) { v = ids.size; ids.set(k, v); at.push(i); } id[i] = v; }
  const V = (v: number): V3 => [p[at[v] * 3], p[at[v] * 3 + 1], p[at[v] * 3 + 2]], tri = new Float64Array(n * 3), ar = new Float64Array(n), edge = new Map<number, number[]>(), big = ids.size;
  for (let i = 0; i < n; i++) { const [a, c, d] = [V(id[t[3 * i]]), V(id[t[3 * i + 1]]), V(id[t[3 * i + 2]])], m = cross(sub(c, a), sub(d, a)), l = len(m); ar[i] = l / 2; if (l > 1e-12) tri.set(scale(m, 1 / l), 3 * i); for (let e = 0; e < 3; e++) { const x = id[t[3 * i + e]], y = id[t[3 * i + (e + 1) % 3]], k = Math.min(x, y) * big + Math.max(x, y); if (x !== y) (edge.get(k) ?? edge.set(k, []).get(k)!).push(i); } }
  const next: number[][] = Array.from({ length: n }, () => []); for (const l of edge.values()) for (const x of l) for (const y of l) if (x !== y) next[x].push(y);
  const N = (i: number): V3 => [tri[3 * i], tri[3 * i + 1], tri[3 * i + 2]], order = Array.from({ length: n }, (_, i) => i).sort((x, y) => ar[y] - ar[x]);
  const sort = (same: (first: V3, a: V3, c: V3) => boolean) => { const of = new Int32Array(n).fill(-1); let count = 0; for (const i of order) { if (of[i] >= 0) continue; const f = count++, go = [i], z = N(i); of[i] = f; while (go.length) { const a = go.pop()!; for (const c of next[a]) if (of[c] < 0 && (ar[c] < 1e-9 || same(z, N(a), N(c)))) { of[c] = f; go.push(c); } } } return { of, count }; };
  const flat = sort((z, _a, c) => dot(z, c) > 0.99995), curve = sort((_z, a, c) => dot(a, c) > 0.88);
  const normal: V3[] = [], centre: V3[] = [], area: number[] = []; for (let f = 0; f < flat.count; f++) { normal.push([0, 0, 0]); centre.push([0, 0, 0]); area.push(0); }
  for (let i = 0; i < n; i++) { const f = flat.of[i]; area[f] += ar[i]; normal[f] = add(normal[f], N(i), ar[i]); const m = scale(add(add(V(id[t[3 * i]]), V(id[t[3 * i + 1]])), V(id[t[3 * i + 2]])), 1 / 3); centre[f] = add(centre[f], m, ar[i]); }
  for (let f = 0; f < flat.count; f++) { normal[f] = unit(normal[f]); centre[f] = scale(centre[f], 1 / (area[f] || 1)); }
  // Walk the edge of every flat face and keep the loops that are circles.
  const rings: Ring[] = [], out = new Map<number, Map<number, number>>();
  for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) { const x = id[t[3 * i + e]], y = id[t[3 * i + (e + 1) % 3]]; if (x === y) continue; const l = edge.get(Math.min(x, y) * big + Math.max(x, y))!, f = flat.of[i]; if (l.some(o => o !== i && flat.of[o] === f)) continue; (out.get(f) ?? out.set(f, new Map()).get(f)!).set(x, y); }
  for (const [f, go] of out) { if (go.size < 8 || go.size > 20000) continue; const used = new Set<number>(); for (const first of go.keys()) { if (used.has(first)) continue; const loop: V3[] = []; let v: number | undefined = first; while (v !== undefined && !used.has(v)) { used.add(v); loop.push(V(v)); v = go.get(v); } if (v !== first || loop.length < 8) continue; const z = normal[f], r = circle(loop, z); if (r) rings.push({ ...r, z, face: f }); } }
  const made: Skin = { of: flat.of, curve: curve.of, normal, centre, area, rings, tri }; kept.set(b, made); return made;
}
/** A loop is a circle when every corner is as far from the middle, all the way round. */
function circle(loop: V3[], z: V3): { c: V3; r: number; solid: boolean } | null {
  let peri = 0, c: V3 = [0, 0, 0]; loop.forEach((a, i) => { const b = loop[(i + 1) % loop.length], l = len(sub(b, a)); peri += l; c = add(c, add(a, b), l / 2); }); c = scale(c, 1 / peri);
  const rs = loop.map(a => len(sub(a, c))), r = rs.reduce((a, b) => a + b, 0) / rs.length; if (r < 0.05 || rs.some(x => Math.abs(x - r) > Math.max(0.01, r * 0.02)) || peri < 2 * Math.PI * r * 0.95) return null;
  let turn = 0; loop.forEach((a, i) => { turn += dot(cross(sub(a, c), sub(loop[(i + 1) % loop.length], c)), z); }); return { c, r, solid: turn > 0 };
}
const point = (r: Ring): Point => { const d = Math.round(r.r * 2000) / 1000; return { name: r.solid ? `Round end, ${d} mm` : `Hole, ${d} mm`, kind: r.solid ? 'shaft' : 'hole', p: r.c, z: r.z, x: across(r.z), d }; };

/** What was pointed at, given the triangle and the place on it, in the part's own frame. */
export function pickPoint(body: Body, triangle: number, at: V3): Point {
  const s = skinOf(body), f = s.of[triangle], mine = s.rings.filter(r => r.face === f);
  // On a flat face: the hole or rim whose edge is close by, otherwise the middle of the face.
  let best: Ring | null = null, near = Infinity; for (const r of mine) { const d = len(sub(at, r.c)), gap = Math.abs(d - r.r); if (gap < Math.max(1.5, r.r * 0.6) && gap < near) { near = gap; best = r; } }
  if (best) return point(best);
  // On a curved wall: the round edge at the end of it that lies nearest.
  const c = s.curve[triangle], n: V3 = [s.tri[3 * triangle], s.tri[3 * triangle + 1], s.tri[3 * triangle + 2]]; let flats = 0; for (let i = 0; i < s.of.length && flats < 2; i++) if (s.curve[i] === c && s.of[i] !== f) flats++;
  if (flats) { for (const r of s.rings) { if (Math.abs(dot(n, r.z)) > 0.2) continue; const D = sub(at, r.c), h = dot(D, r.z), out = len(sub(D, scale(r.z, h))); if (Math.abs(out - r.r) > Math.max(0.6, r.r * 0.12) || h > 0.05) continue; if (Math.abs(h) < near) { near = Math.abs(h); best = r; } } if (best) return point(best); }
  const rim = mine.find(r => r.solid && len(sub(r.c, s.centre[f])) < r.r * 0.2); if (rim) return point(rim);
  if (!flats || s.area[f] > 25) { const z = s.normal[f]; return { name: 'Flat face', kind: 'face', p: s.centre[f], z, x: longWay(body, s, f, z) }; }
  return { name: 'This spot', kind: 'face', p: at, z: unit(n), x: across(unit(n)) };
}
/** Along the longest straight edge of a face, so two boxes line up square. */
function longWay(b: Body, s: Skin, f: number, z: V3): V3 { let best: V3 = across(z), far = 0; for (let i = 0; i < s.of.length; i++) if (s.of[i] === f) for (let e = 0; e < 3; e++) { const a = b.indices[3 * i + e] * 3, c = b.indices[3 * i + (e + 1) % 3] * 3, d: V3 = [b.positions[c] - b.positions[a], b.positions[c + 1] - b.positions[a + 1], b.positions[c + 2] - b.positions[a + 2]], l = len(d), square = Math.max(...d.map(v => Math.abs(v / (l || 1)))); if (l * (square > 0.9999 ? 4 : 1) > far) { far = l * (square > 0.9999 ? 4 : 1); best = d; } } const d = unit(best), k = d.findIndex(v => Math.abs(v) > 1e-6); return d[k] < 0 ? scale(d, -1) : d; }

/** Every hole and round end on a part, for lists and for "the other holes like it". */
export function roundPoints(bodies: Body[]): Point[] { const out: Point[] = []; for (const b of bodies) for (const r of skinOf(b).rings) out.push(point(r)); return out.slice(0, 400); }
/** Prefers the library's own named point when it is the same place, because named points follow a change of size. */
export function named(p: Point, own: Point[]): Point { return own.find(q => q.kind !== 'face' && p.kind === q.kind && len(sub(q.p, p.p)) < 0.05 && dot(unit(q.z), unit(p.z)) > 0.999 && (q.d === undefined || p.d === undefined || Math.abs(q.d - p.d) < 0.3)) ?? own.find(q => len(sub(q.p, p.p)) < 0.05 && dot(unit(q.z), unit(p.z)) > 0.999) ?? p; }

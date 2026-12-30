// A part made in Build, ready to be held, pushed and solved. Give it a closed surface in millimetres, the faces that are
// held and the face that is pushed; it answers for a push along each axis at once, so any force is then instant.
import { linesFor, makeSolver, mises, reader, weights, type Solver } from './fem';

export interface Stuff { id: string; name: string; /** Pa */ E: number; nu: number; /** kg/m³ */ rho: number; /** where it stops springing back, or breaks, Pa */ limit: number; gives: string; color: string; metal: number; rough: number }
/** Typical data-sheet values. Real stock varies, printed parts most of all. */
export const STUFF: Stuff[] = [
  { id: 'aluminium', name: 'Aluminium 6061-T6', E: 69e9, nu: 0.33, rho: 2700, limit: 240e6, gives: 'bend for good', color: '#b9bfc8', metal: 0.75, rough: 0.38 },
  { id: 'steel', name: 'Structural steel S355', E: 200e9, nu: 0.3, rho: 7850, limit: 355e6, gives: 'bend for good', color: '#8d97a3', metal: 0.75, rough: 0.42 },
  { id: 'stainless', name: 'Stainless steel 304', E: 193e9, nu: 0.29, rho: 8000, limit: 205e6, gives: 'bend for good', color: '#a9b0b8', metal: 0.75, rough: 0.34 }, // annealed, least by ASTM A240
  { id: 'brass', name: 'Brass CW614N', E: 97e9, nu: 0.34, rho: 8500, limit: 230e6, gives: 'bend for good', color: '#c9a24a', metal: 0.75, rough: 0.36 }, // least 0.2% proof stress in Aalco's sheet
  { id: 'pla', name: 'Printed PLA', E: 3.0e9, nu: 0.35, rho: 1240, limit: 30e6, gives: 'crack', color: '#d8d2c6', metal: 0, rough: 0.6 },
  { id: 'petg', name: 'Printed PETG', E: 1.9e9, nu: 0.38, rho: 1270, limit: 28e6, gives: 'bend for good', color: '#a9c4d4', metal: 0, rough: 0.45 },
  { id: 'nylon', name: 'Nylon', E: 2.2e9, nu: 0.39, rho: 1140, limit: 45e6, gives: 'bend for good', color: '#dcd9d0', metal: 0, rough: 0.55 },
];
export interface Surface { positions: Float32Array; indices: Uint32Array }

/** Triangles grouped into the faces a person would point at: a flat side, or all the way round a hole. */
export function faces(s: Surface): { of: Int32Array; count: number; area: Float64Array; normal: Float32Array; centre: Float32Array } {
  const { positions: p, indices: t } = s, n = t.length / 3, id = new Int32Array(p.length / 3), seen = new Map<string, number>(); let size = 0; for (let i = 0; i < p.length; i++) size = Math.max(size, Math.abs(p[i])); const q = 1e5 / (size || 1);
  for (let i = 0; i < id.length; i++) { const k = `${Math.round(p[3 * i] * q)},${Math.round(p[3 * i + 1] * q)},${Math.round(p[3 * i + 2] * q)}`; let g = seen.get(k); if (g === undefined) seen.set(k, g = seen.size); id[i] = g; }
  const nor = new Float64Array(n * 3), ar = new Float64Array(n), edge = new Map<number, number[]>(), big = seen.size;
  for (let i = 0; i < n; i++) { const [a, b, c] = [t[3 * i] * 3, t[3 * i + 1] * 3, t[3 * i + 2] * 3], u = [0, 1, 2].map(d => p[b + d] - p[a + d]), v = [0, 1, 2].map(d => p[c + d] - p[a + d]), m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m); ar[i] = l / 2; for (let d = 0; d < 3; d++) nor[3 * i + d] = l ? m[d] / l : 0;
    for (let e = 0; e < 3; e++) { const x = id[t[3 * i + e]], y = id[t[3 * i + (e + 1) % 3]], k = Math.min(x, y) * big + Math.max(x, y); if (x !== y) (edge.get(k) ?? edge.set(k, []).get(k)!).push(i); } }
  const of = new Int32Array(n).fill(-1), area: number[] = [], normal: number[] = [], centre: number[] = [], total = ar.reduce((a, b) => a + b, 0), next: number[][] = Array.from({ length: n }, () => []); for (const l of edge.values()) if (l.length === 2) { next[l[0]].push(l[1]); next[l[1]].push(l[0]); }
  // Neighbours belong together when the surface turns by less than about 20 degrees. Slivers turn any way they like.
  const tiny = total * 1e-7, order = Array.from({ length: n }, (_, i) => i).sort((a, b) => ar[b] - ar[a]); let count = 0;
  for (const i of order) { if (of[i] >= 0) continue; const f = count++, go = [i]; of[i] = f; let A = 0; const N = [0, 0, 0], C = [0, 0, 0];
    while (go.length) { const a = go.pop()!; A += ar[a]; for (let d = 0; d < 3; d++) { N[d] += nor[3 * a + d] * ar[a]; C[d] += (p[t[3 * a] * 3 + d] + p[t[3 * a + 1] * 3 + d] + p[t[3 * a + 2] * 3 + d]) / 3 * ar[a]; } if (ar[a] < tiny && a !== i) continue; for (const b of next[a]) if (of[b] < 0 && (ar[b] < tiny || nor[3 * a] * nor[3 * b] + nor[3 * a + 1] * nor[3 * b + 1] + nor[3 * a + 2] * nor[3 * b + 2] > 0.94)) { of[b] = f; go.push(b); } }
    const l = Math.hypot(...N); area.push(A); normal.push(...N.map(v => (l > A * 0.05 ? v / l : 0))); centre.push(...C.map(v => v / (A || 1))); }
  return { of, count, area: Float64Array.from(area), normal: Float32Array.from(normal), centre: Float32Array.from(centre) };
}

/** How full each box is, from upright lines through the shape: sixteen lines a box, exact along each line. */
export function fillBoxes(s: Surface, x: Float64Array, y: Float64Array, z: Float64Array, mm = 1000): Float64Array {
  const nx = x.length - 1, ny = y.length - 1, nz = z.length - 1, Q = 4, W = nx * Q, H = ny * Q, hits: number[][] = Array.from({ length: W * H }), { positions: p, indices: t } = s;
  const sx = Float64Array.from({ length: W }, (_, i) => { const c = Math.floor(i / Q); return x[c] + (x[c + 1] - x[c]) * ((i % Q) + 0.5003) / Q; }), sy = Float64Array.from({ length: H }, (_, i) => { const c = Math.floor(i / Q); return y[c] + (y[c + 1] - y[c]) * ((i % Q) + 0.4997) / Q; });
  const from = (l: Float64Array, v: number) => { let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m] < v) a = m + 1; else b = m; } return a; };
  for (let i = 0; i < t.length; i += 3) { const P = [0, 1, 2].map(k => [0, 1, 2].map(d => p[t[i + k] * 3 + d] / mm)), [a, b, c] = P, det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(det) < 1e-18) continue;
    const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), y0 = Math.min(a[1], b[1], c[1]), y1 = Math.max(a[1], b[1], c[1]);
    for (let v = from(sy, y0); v < H && sy[v] < y1; v++) for (let u = from(sx, x0); u < W && sx[u] < x1; u++) { const px = sx[u] - a[0], py = sy[v] - a[1], B = (px * (c[1] - a[1]) - (c[0] - a[0]) * py) / det, C = ((b[0] - a[0]) * py - px * (b[1] - a[1])) / det; if (B < 0 || C < 0 || B + C >= 1) continue; (hits[v * W + u] ??= []).push(a[2] + B * (b[2] - a[2]) + C * (c[2] - a[2])); } }
  const out = new Float64Array(nx * ny * nz); hits.forEach((h, at) => { if (!h) return; h.sort((a, b) => a - b); const c = Math.floor((at % W) / Q) + Math.floor(Math.floor(at / W) / Q) * nx; for (let i = 0; i + 1 < h.length; i += 2) for (let k = 0; k < nz; k++) { const d = Math.min(h[i + 1], z[k + 1]) - Math.max(h[i], z[k]); if (d > 0) out[k * nx * ny + c] += d / (z[k + 1] - z[k]) / (Q * Q); } }); return out;
}

export interface PartJob { surface: Surface; /** triangle → face */ of: Int32Array; held: number[]; pushed: number; stuff: Stuff; /** about how many boxes to use */ boxes: number }
/** Answers for 1 N along x, y and z on the pushed face, then for its own weight, at every point of `points` (mm). */
export interface PartAnswer { /** metres, 4 x 3 per point */ move: Float32Array; /** Pa, 4 x 6 per point */ stress: Float32Array; mass: number; boxes: number; loose: number; steps: number; ok: boolean; /** smallest box, m */ fine: number; /** 1 N·m about `axis` through the middle of the pushed face: metres and Pa, spaced like the pushes */ twist?: { move: Float32Array; stress: Float32Array }; axis?: number[] }
/** The same answers with a twist in place of the push along x, so everything that reads a push reads a twist. */
export const twisted = (a: PartAnswer): PartAnswer => (a.twist ? { ...a, move: a.twist.move, stress: a.twist.stress } : a);

export const spots = (s: Surface, i: number, step: number, each: (x: number, y: number, z: number, area: number) => void) => { // evenly over one triangle, in metres
  const P = [0, 1, 2].map(k => [0, 1, 2].map(d => s.positions[s.indices[i * 3 + k] * 3 + d] / 1000)), [a, b, c] = P, L = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]), Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2])), n = Math.min(60, Math.max(1, Math.ceil(L / step)));
  const u = b.map((v, d) => v - a[d]), w = c.map((v, d) => v - a[d]), A = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2 / (n * n);
  for (let r = 0; r < n; r++) for (let q = 0; q < n - r; q++) for (const f of q + r < n - 1 ? [1 / 3, 2 / 3] : [1 / 3]) { const B = (q + f) / n, C = (r + f) / n; each(a[0] + u[0] * B + w[0] * C, a[1] + u[1] * B + w[1] * C, a[2] + u[2] * B + w[2] * C, A); }
};
/** The boxes for a shape. `hold` marks every point that cannot move. */
export function boxUp(j: Pick<PartJob, 'surface' | 'stuff' | 'boxes'>, hold: (mark: (x: number, y: number, z: number) => void, step: number) => void): { solver: Solver; step: number } {
  const { positions: p, indices: t } = j.surface; let vol = 0; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], planes: Array<Map<number, number>> = [new Map(), new Map(), new Map()]; let total = 0;
  for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); } const size = Math.max(...hi.map((v, d) => v - lo[d])), grain = size * 2e-4;
  for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => [0, 1, 2].map(d => p[t[i + k] * 3 + d])), n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])], l = Math.hypot(...n); vol += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6; total += l; n.forEach((v, d) => { if (l && Math.abs(v) > 0.9995 * l) { const k = Math.round((a[d] + b[d] + c[d]) / 3 / grain); planes[d].set(k, (planes[d].get(k) ?? 0) + l); } }); }
  if (!(Math.abs(vol) > 0)) throw new Error('This shape is not closed, so it has no inside to test.');
  const step = Math.cbrt(Math.abs(vol) / j.boxes), lines = [0, 1, 2].map(d => { // neighbouring slots of the tally are one plane
    const marks: Array<[number, number]> = [[lo[d], Infinity], [hi[d], Infinity]], keys = [...planes[d].keys()].sort((a, b) => a - b); for (let i = 0; i < keys.length;) { let k = i, w = 0, s = 0; do { const m = planes[d].get(keys[k])!; w += m; s += m * keys[k]; k++; } while (k < keys.length && keys[k] - keys[k - 1] <= 3); if (w > total * 0.004) marks.push([s / w * grain, w]); i = k; }
    return linesFor(marks, Math.min(step, (hi[d] - lo[d]) / 2), step * 0.3).map(v => v / 1000); });
  const fill = fillBoxes(j.surface, lines[0], lines[1], lines[2]), E = fill.map(f => (f > 0.08 ? f * j.stuff.E : 0)), rho = fill.map(f => (f > 0.08 ? f * j.stuff.rho : 0)), [x, y, z] = lines, X = x.length, XY = X * y.length, held = new Uint8Array(XY * z.length), h = step / 1000;
  const close = (l: Float64Array, v: number) => { let a = 0; for (let i = 1; i < l.length; i++) if (Math.abs(l[i] - v) < Math.abs(l[a] - v)) a = i; return a; };
  hold((a, b, c) => { held[close(z, c) * XY + close(y, b) * X + close(x, a)] = 1; }, h); return { solver: makeSolver({ grid: { x, y, z }, E, rho, nu: j.stuff.nu }, (_x, _y, _z, c) => !!held[c]), step: h };
}
/** Which way a face points, or the line a round one runs along. */
function axisOf(j: PartJob): number[] {
  const { positions: p, indices: t } = j.surface, N = [0, 0, 0], C = new Float64Array(9); let A = 0; for (let i = 0; i < j.of.length; i++) { if (j.of[i] !== j.pushed) continue; const [a, b, c] = [0, 1, 2].map(k => t[i * 3 + k] * 3), u = [0, 1, 2].map(d => p[b + d] - p[a + d]), v = [0, 1, 2].map(d => p[c + d] - p[a + d]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n); if (!l) continue; A += l; for (let d = 0; d < 3; d++) { N[d] += n[d]; for (let e = 0; e < 3; e++) C[d * 3 + e] += n[d] * n[e] / l; } }
  const l = Math.hypot(...N); if (l > A * 0.5) return N.map(v => v / l); let w = [0.31, 0.52, 0.79]; for (let k = 0; k < 200; k++) { const q = [0, 1, 2].map(d => A * w[d] - C[d * 3] * w[0] - C[d * 3 + 1] * w[1] - C[d * 3 + 2] * w[2]), m = Math.hypot(...q) || 1; w = q.map(v => v / m); } return w;
}
/** Spreads a force (N) and a twist (N·m) taken about `at` over points with areas, the way a stiff pad would. */
export function spread(s: Solver, pts: number[][], F: readonly number[], M: readonly number[], at: readonly number[] | null, out: Float64Array): boolean {
  const on = pts.flatMap(q => { const w = weights(s, q[0], q[1], q[2]); return w ? [{ q, w }] : []; }), A = on.reduce((n, o) => n + o.q[3], 0); if (!A) return false; const c = [0, 1, 2].map(d => on.reduce((n, o) => n + o.q[d] * o.q[3], 0) / A), h = at ? at.map((v, d) => v - c[d]) : [0, 0, 0], m = [M[0] + h[1] * F[2] - h[2] * F[1], M[1] + h[2] * F[0] - h[0] * F[2], M[2] + h[0] * F[1] - h[1] * F[0]], I = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const { q } of on) { const r = [0, 1, 2].map(d => q[d] - c[d]), rr = r[0] ** 2 + r[1] ** 2 + r[2] ** 2; for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) I[i * 3 + k] += q[3] * ((i === k ? rr : 0) - r[i] * r[k]); }
  const e = (I[0] + I[4] + I[8]) * 1e-6 || 1e-30; for (const i of [0, 4, 8]) I[i] += e; const [a, b, d, f, g, i, k, l, n] = I, X = g * n - i * l, Y = i * k - f * n, Z = f * l - g * k, D = a * X + b * Y + d * Z, th = [(X * m[0] + (d * l - b * n) * m[1] + (b * i - d * g) * m[2]) / D, (Y * m[0] + (a * n - d * k) * m[1] + (d * f - a * i) * m[2]) / D, (Z * m[0] + (b * k - a * l) * m[1] + (a * g - b * f) * m[2]) / D];
  for (const { q, w } of on) { const r = [0, 1, 2].map(v => q[v] - c[v]), T = [F[0] / A + th[1] * r[2] - th[2] * r[1], F[1] / A + th[2] * r[0] - th[0] * r[2], F[2] / A + th[0] * r[1] - th[1] * r[0]]; for (const [node, share] of w) for (let v = 0; v < 3; v++) out[node * 3 + v] += share * q[3] * T[v]; } return true;
}
export function setUp(j: PartJob): { solver: Solver; push: Float64Array; step: number } {
  const want = new Set(j.held), { solver, step: h } = boxUp(j, (mark, s) => { for (let i = 0; i < j.of.length; i++) if (want.has(j.of[i])) spots(j.surface, i, s * 0.45, mark); }), push = new Float64Array(solver.nodes); let sum = 0;
  for (let i = 0; i < j.of.length; i++) if (j.of[i] === j.pushed) spots(j.surface, i, h * 0.45, (a, b, c, A) => { const w = weights(solver, a, b, c); if (!w) return; for (const [g, k] of w) push[g] += k * A; sum += A; });
  if (!sum) throw new Error('The pushed face is not joined to the held one.'); for (let g = 0; g < push.length; g++) push[g] /= sum; return { solver, push, step: h };
}
export function solvePart(j: PartJob, points: Float32Array, tell?: (share: number) => void): PartAnswer {
  const { solver: s, push, step } = setUp(j), n = points.length / 3, move = new Float32Array(n * 12), stress = new Float32Array(n * 24), near = reader(s, points, 1000), axis = axisOf(j), twist = { move: new Float32Array(n * 12), stress: new Float32Array(n * 24) }; let steps = 0, ok = true;
  for (let c = 0; c < 4; c++) {
    const F = new Float64Array(s.nodes * 3); for (let g = 0; g < s.nodes; g++) if (c < 3) F[g * 3 + c] = push[g]; else F[g * 3 + 2] = -9.81 * s.mass[g];
    const r = s.solve(F), q = s.stress(r.u); steps += r.steps; ok &&= r.ok;
    // The stress of the solid itself, not of the share in each box.
    near(r.u, 3, move, c * 3, 12, 1); near(q, 6, stress, c * 6, 24, j.stuff.E); tell?.((c + 1) / 5);
    if (c === 3) { near(r.u, 3, twist.move, 9, 12, 1); near(q, 6, twist.stress, 18, 24, j.stuff.E); }
  }
  { const F = new Float64Array(s.nodes * 3), on: number[][] = []; for (let i = 0; i < j.of.length; i++) if (j.of[i] === j.pushed) spots(j.surface, i, step * 0.45, (a, b, c, A) => on.push([a, b, c, A])); spread(s, on, [0, 0, 0], axis, null, F); const r = s.solve(F); steps += r.steps; ok &&= r.ok; near(r.u, 3, twist.move, 0, 12, 1); near(s.stress(r.u), 6, twist.stress, 0, 24, j.stuff.E); tell?.(1); }
  return { move, stress, mass: s.mass.reduce((a, b) => a + b, 0), boxes: s.boxes, loose: s.loose, steps, ok, fine: step, twist, axis };
}

/** The surface cut into triangles no longer than `step` (mm), so colour and bending show smoothly. Returns which triangle each came from. */
export function finer(s: Surface, step: number, most = 90_000): { positions: Float32Array; from: Int32Array } {
  const out: number[] = [], from: number[] = [], p = s.positions; let go = step; for (;;) { let n = 0; for (let i = 0; i < s.indices.length; i += 3) n += cuts(i, go) ** 2; if (n <= most || go > step * 40) break; go *= 1.25; }
  function cuts(i: number, h: number) { const [a, b, c] = [0, 1, 2].map(k => s.indices[i + k] * 3), L = (u: number, v: number) => Math.hypot(p[u] - p[v], p[u + 1] - p[v + 1], p[u + 2] - p[v + 2]); return Math.max(1, Math.ceil(Math.max(L(a, b), L(b, c), L(c, a)) / h)); }
  for (let i = 0; i < s.indices.length; i += 3) { const n = cuts(i, go), [a, b, c] = [0, 1, 2].map(k => s.indices[i + k] * 3), put = (u: number, v: number) => { for (let d = 0; d < 3; d++) out.push(p[a + d] + (p[b + d] - p[a + d]) * u / n + (p[c + d] - p[a + d]) * v / n); }; for (let v = 0; v < n; v++) for (let u = 0; u < n - v; u++) { put(u, v); put(u + 1, v); put(u, v + 1); from.push(i / 3); if (u + v < n - 1) { put(u + 1, v); put(u + 1, v + 1); put(u, v + 1); from.push(i / 3); } } }
  return { positions: Float32Array.from(out), from: Int32Array.from(from) };
}

export interface PartReading { /** Pa */ stress: number; /** share of the limit */ use: number; /** m */ bend: number; /** point with the most stress */ worst: number }
/** One force (N) on the solved part, its own weight included. Fills the moves (m) and the share of the limit at each point. */
export function press(a: PartAnswer, F: readonly number[], limit: number, move: Float32Array, use: Float32Array): PartReading {
  const n = use.length, k = [F[0], F[1], F[2], 1], s = new Float64Array(6); let top = 0, worst = 0, bend = 0;
  for (let i = 0; i < n; i++) { let l = 0; for (let d = 0; d < 3; d++) { const o = i * 12 + d, v = a.move[o] * k[0] + a.move[o + 3] * k[1] + a.move[o + 6] * k[2] + a.move[o + 9]; move[i * 3 + d] = v; l += v * v; } if (l > bend) bend = l; const o = i * 24; for (let d = 0; d < 6; d++) s[d] = a.stress[o + d] * k[0] + a.stress[o + 6 + d] * k[1] + a.stress[o + 12 + d] * k[2] + a.stress[o + 18 + d]; const m = mises(s); use[i] = m / limit; if (m > top) { top = m; worst = i; } }
  return { stress: top, use: top / limit, bend: Math.sqrt(bend), worst };
}
/** The push, along this direction, at which the limit is reached. */
export function breaksAt(a: PartAnswer, dir: readonly number[], limit: number): number {
  let best = Infinity; const n = a.move.length / 12, s = new Float64Array(6);
  for (let i = 0; i < n; i++) { const o = i * 24; for (let d = 0; d < 6; d++) s[d] = a.stress[o + d] * dir[0] + a.stress[o + 6 + d] * dir[1] + a.stress[o + 12 + d] * dir[2]; const w = a.stress.subarray(o + 18, o + 24), A = mises(s) ** 2, C = mises(w) ** 2 - limit * limit; if (C >= 0) return 0; if (A < 1e-20) continue;
    const both = mises(s.map((v, d) => v + w[d])) ** 2, B = both - A - (C + limit * limit); best = Math.min(best, (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A)); }
  return best;
}

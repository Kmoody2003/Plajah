// A building from Build, put to work: its real walls, doors, windows and floors under their own weight, wind and shaking.
// The grid's lines follow the wall faces and openings, so nothing is rounded to a box size. Heights are up (z), in metres.
import { MM_PER_UNIT, type CadModel } from '../cad/model';
import { BIM_DEFAULTS } from '../cad/bim3d';
import { levelsOf, levelView } from '../cad/levels';
import { findJoins, wallFaces, stationOf, type Wall } from '../cad/walls';
import { footprints, pointInPoly } from '../cad/rooms';
import { jacobi } from '../mech/frame';
import { linesFor, makeSolver, pullAndSqueeze, type Solver } from './fem';

export interface Masonry { id: string; name: string; E: number; nu: number; rho: number; /** strongest pull and squeeze before cracks and crushing, Pa */ pull: number; squeeze: number; look: string }
export const MASONRY: Masonry[] = [
  { id: 'brick', name: 'Old brick', E: 3e9, nu: 0.2, rho: 1900, pull: 0.25e6, squeeze: 5e6, look: 'brick_red' },
  { id: 'stone', name: 'Stone blocks', E: 6e9, nu: 0.2, rho: 2300, pull: 0.3e6, squeeze: 12e6, look: 'limestone' },
  { id: 'concrete', name: 'Plain concrete', E: 27e9, nu: 0.2, rho: 2400, pull: 2.2e6, squeeze: 25e6, look: 'concrete' },
];
/** Floors as a solid sheet with the same stiffness in its own plane as the real thing, about. */
const FLOOR = { timber: { E: 0.8e9, rho: 450 }, concrete: { E: 27e9, rho: 2400 } }, SLAB = 0.2;
export type FloorKind = keyof typeof FLOOR;
export interface BuildingAsk { wall: string; floor: FloorKind; /** tie the wall tops together */ roof: boolean; /** a first answer in a few seconds, with fewer boxes */ quick?: boolean }
export interface Building {
  solver: Solver; stuff: Masonry; walls: number; /** walls at an angle: the boxes they cross count for the share they fill */ slanted: number; height: number; /** m, x then y */ size: [number, number]; centre: [number, number]; turn: number;
  /** two triangles for every outside face of every box: corner node numbers */ tris: Int32Array; /** 0 wall, 1 floor or roof, one per triangle */ part: Uint8Array;
  openings: Array<{ door: boolean; at: [number, number, number]; /** half sizes */ half: [number, number, number]; /** radians its width is turned from x */ turn: number }>;
  kind: Uint8Array;
}
type Box = { a: number[]; b: number[]; floor: boolean; /** corners in plan, for a wall at an angle */ poly?: Array<[number, number]> };
const LIMIT = 24_000;

/** Grid lines close enough together that a wall crossing the grid at an angle stays in one piece. */
const fine = (b: Box, d: number, gap: number): Array<[number, number]> => { const n = Math.max(1, Math.round((b.b[d] - b.a[d]) / gap)); return Array.from({ length: n + 1 }, (_, i) => [b.a[d] + (b.b[d] - b.a[d]) * i / n, 0]); };

export function makeBuilding(m: CadModel, ask: BuildingAsk): Building {
  const k = MM_PER_UNIT[m.units] / 1000, upm = 1 / MM_PER_UNIT[m.units], levels = levelsOf(m), stuff = MASONRY.find(x => x.id === ask.wall) ?? MASONRY[0], every = m.entities.filter((e): e is Wall => e.type === 'wall');
  if (!every.length) throw new Error('Draw or build some walls first.');
  // Turn the plan so most of the wall length runs along x or y.
  const tally = new Map<number, number>(), way = (w: Wall) => { const a = Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]) * 180 / Math.PI; return ((a % 90) + 90) % 90; }, long = (w: Wall) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]); for (const w of every) { const a = Math.round(way(w)) % 90; tally.set(a, (tally.get(a) ?? 0) + long(w)); }
  const best = [...tally].sort((a, b) => b[1] - a[1])[0][0], lead = every.filter(w => Math.round(way(w)) % 90 === best).sort((a, b) => long(b) - long(a))[0], turn = -way(lead) * Math.PI / 180, C = Math.cos(turn), S = Math.sin(turn), rot = (p: readonly number[]): [number, number] => [(p[0] * C - p[1] * S) * k, (p[0] * S + p[1] * C) * k], off = (w: Wall) => { const d = Math.abs(way(w) - way(lead)); return Math.min(d, 90 - d) > 2; };
  const boxes: Box[] = [], openings: Building['openings'] = [], plans: Array<{ z: number; outs: Array<[number, number][]> }> = []; let height = 0, walls = 0, slanted = 0; const thin: number[] = [];
  levels.forEach((level, li) => {
    const v = levelView(m, level.id), ws = v.entities.filter((e): e is Wall => e.type === 'wall'), joins = findJoins(ws), z = (level.elevation - levels[0].elevation) * k, outs = footprints(v.entities).map(o => o.map(rot)); let top = 0;
    for (const w of ws) {
      const lean = off(w); if (lean) { slanted++; thin.push(w.thickness * k); } walls++; const f = wallFaces(w, joins.get(w) ?? []), L = long(w) || 1, u = [(w.b[0] - w.a[0]) / L, (w.b[1] - w.a[1]) / L], n = [-u[1], u[0]], h = w.thickness / 2, H = w.height * k; top = Math.max(top, H);
      const ends = [...f.left, ...f.right].map(p => stationOf(w, p).s), s0 = Math.min(...ends), s1 = Math.max(...ends);
      const put = (sa: number, sb: number, z0: number, z1: number, thick = h) => { const c = [[sa, -thick], [sb, -thick], [sb, thick], [sa, thick]].map(([s, t]) => rot([w.a[0] + u[0] * s + n[0] * t, w.a[1] + u[1] * s + n[1] * t])), at = (d: 0 | 1) => c.map(p => p[d]); return { a: [Math.min(...at(0)), Math.min(...at(1)), z + z0], b: [Math.max(...at(0)), Math.max(...at(1)), z + z1], floor: false, ...(lean && sb - sa > 1e-6 ? { poly: c } : {}) }; }, add = (b: Box) => { if (b.b.every((q, d) => q - b.a[d] > 1e-4)) boxes.push(b); };
      let cur = s0; for (const o of [...w.openings].sort((a, b) => a.at - b.at)) {
        const head = Math.min(H, (o.head ?? (o.kind === 'window' ? Number(o.params?.head ?? BIM_DEFAULTS.windowHeadMm) : Number(o.params?.height ?? BIM_DEFAULTS.doorHeadMm)) * upm) * k), sill = o.kind === 'window' ? Math.min(head, (o.sill ?? Number(o.params?.sill ?? BIM_DEFAULTS.windowSillMm) * upm) * k) : 0;
        add(put(cur, o.at, 0, H)); add(put(o.at, o.at + o.width, 0, sill)); add(put(o.at, o.at + o.width, head, H)); if (o.kind !== 'opening') { const g = put(o.at, o.at + o.width, sill, head, o.kind === 'door' ? 20 * upm : 8 * upm); openings.push({ door: o.kind === 'door', at: g.a.map((q, d) => (q + g.b[d]) / 2) as [number, number, number], half: lean ? [o.width * k / 2, o.kind === 'door' ? 0.02 : 0.008, (head - sill) / 2] : g.b.map((q, d) => (q - g.a[d]) / 2) as [number, number, number], turn: lean ? Math.atan2(u[1], u[0]) + turn : 0 }); } cur = Math.max(cur, o.at + o.width); }
      add(put(cur, s1, 0, H));
    }
    height = Math.max(height, z + top); if (li) plans.push({ z, outs }); if (li === levels.length - 1 && ask.roof) plans.push({ z: z + top, outs });
  });
  const lo = [0, 1].map(d => Math.min(...boxes.map(b => b.a[d]))), hi = [0, 1].map(d => Math.max(...boxes.map(b => b.b[d]))), centre: [number, number] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]; for (const b of [...boxes]) for (let d = 0; d < 2; d++) { b.a[d] -= centre[d]; b.b[d] -= centre[d]; for (const p of b.poly ?? []) p[d] -= centre[d]; } for (const o of openings) for (let d = 0; d < 2; d++) o.at[d] -= centre[d];
  // Faces of walls matter most, then the edges of openings.
  let grid!: { x: Float64Array; y: Float64Array; z: Float64Array }, kind!: Uint8Array, share!: Float32Array; const first = ask.quick ? 1.8 : 0.75, tight = Math.max(0.1, Math.min(...thin) * (ask.quick ? 0.8 : 0.5)) / first;
  for (let step = first; ; step *= 1.3) {
    const l = [0, 1, 2].map(d => { const marks = boxes.flatMap(b => b.poly && d < 2 ? fine(b, d, tight * step) : [[b.a[d], b.b[d] - b.a[d]], [b.b[d], b.b[d] - b.a[d]]] as Array<[number, number]>); if (d === 2 && !ask.quick) for (const z of new Set(levels.map(l => (l.elevation - levels[0].elevation) * k))) marks.push([z + 0.12, 0.01], [z + 0.4, 0.01]); // walls bend hardest just above a floor
      if (d === 2) for (const p of plans) marks.push([p.z, 99], [p.z - SLAB, 98]); return linesFor(marks, step, d === 2 ? 0.05 : 0.07); });
    grid = { x: l[0], y: l[1], z: l[2] }; const mid = l.map(a => Array.from({ length: a.length - 1 }, (_, i) => (a[i] + a[i + 1]) / 2)), [nx, ny, nz] = mid.map(a => a.length); kind = new Uint8Array(nx * ny * nz); let used = 0;
    const span = (d: number, a: number, b: number) => { let i = 0; while (i < mid[d].length && mid[d][i] < a) i++; let j = i; while (j < mid[d].length && mid[d][j] < b) j++; return [i, j]; };
    for (const p of plans) { const [k0, k1] = span(2, p.z - SLAB, p.z); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (p.outs.some(o => pointInPoly([mid[0][i] + centre[0], mid[1][j] + centre[1]], o))) for (let q = k0; q < k1; q++) kind[(q * ny + j) * nx + i] = 2; }
    for (const b of boxes) { if (b.poly) continue; const [x0, x1] = span(0, b.a[0], b.b[0]), [y0, y1] = span(1, b.a[1], b.b[1]), [z0, z1] = span(2, b.a[2], b.b[2]); for (let q = z0; q < z1; q++) for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) kind[(q * ny + j) * nx + i] = 1; }
    // A wall at an angle: sample each box it crosses, sixteen spots in plan.
    share = new Float32Array(kind.length).fill(1); const seen = new Map<number, number>(), under = (a: Float64Array, v: number) => { let i = 0; while (i < a.length - 2 && a[i + 1] <= v) i++; return i; };
    for (const b of boxes) { if (!b.poly) continue; const [z0, z1] = span(2, b.a[2], b.b[2]); for (let j = under(l[1], b.a[1]); j <= under(l[1], b.b[1]); j++) for (let i = under(l[0], b.a[0]); i <= under(l[0], b.b[0]); i++) { let bits = 0; for (let s = 0; s < 16; s++) if (pointInPoly([l[0][i] + (l[0][i + 1] - l[0][i]) * ((s & 3) + 0.5) / 4, l[1][j] + (l[1][j + 1] - l[1][j]) * ((s >> 2) + 0.5) / 4], b.poly)) bits |= 1 << s; if (bits) for (let q = z0; q < z1; q++) { const c = (q * ny + j) * nx + i; if (kind[c] !== 1) seen.set(c, (seen.get(c) ?? 0) | bits); } } }
    for (const [c, bits] of seen) { let n = 0; for (let s = bits; s; s &= s - 1) n++; kind[c] = 1; share[c] = n / 16; }
    for (const c of kind) if (c) used++; if (used < LIMIT) break; if (step > 6) throw new Error('This building is too large to test here. Try one floor.');
  }
  // Squared, because a part-filled box also sits further out than the wall it stands for. Checked against straight walls: bending within 10%, leaning along its length within 25%.
  const fl = FLOOR[ask.floor], solver = makeSolver({ grid, E: Float64Array.from(kind, (c, i) => (c === 1 ? stuff.E * share[i] ** 2 : c ? fl.E : 0)), rho: Float64Array.from(kind, (c, i) => (c === 1 ? stuff.rho * share[i] : c ? fl.rho : 0)), nu: stuff.nu }, (_x, _y, z) => z < 1e-6);
  // The outside of every box that has air beside it.
  const nx = grid.x.length - 1, ny = grid.y.length - 1, nz = grid.z.length - 1, X = nx + 1, XY = X * (ny + 1), tris: number[] = [], part: number[] = [], D = [1, X, XY], step = [1, nx, nx * ny], size = [nx, ny, nz];
  for (let c = 0; c < kind.length; c++) { if (!kind[c]) continue; const at = [c % nx, Math.floor(c / nx) % ny, Math.floor(c / nx / ny)], f = at[2] * XY + at[1] * X + at[0]; for (let d = 0; d < 3; d++) for (const s of [0, 1]) { if (s ? at[d] < size[d] - 1 && kind[c + step[d]] : at[d] > 0 && kind[c - step[d]]) continue; const [e, g] = [D[(d + 1) % 3], D[(d + 2) % 3]], o = f + s * D[d], q = (s ? [o, o + e, o + e + g, o + g] : [o, o + g, o + e + g, o + e]).map(i => solver.nodeOf[i]); if (q.some(i => i < 0)) continue; tris.push(q[0], q[1], q[2], q[0], q[2], q[3]); part.push(kind[c] - 1, kind[c] - 1); } }
  return { solver, stuff, walls, slanted, height, size: [hi[0] - lo[0], hi[1] - lo[1]], centre, turn, tris: Int32Array.from(tris), part: Uint8Array.from(part), openings, kind };
}

/** Wind on the outside, at 1 pascal: 0.8 push on the first wall it meets, 0.5 pull on the last. d = 0 along x, 1 along y. */
export function windOn(b: Building, d: 0 | 1): Float64Array {
  const s = b.solver, g = s.solid.grid, nx = g.x.length - 1, ny = g.y.length - 1, nz = g.z.length - 1, X = nx + 1, XY = X * (ny + 1), F = new Float64Array(s.nodes * 3), n = d ? ny : nx, across = d ? nx : ny, l = d ? g.x : g.y;
  for (let k = 0; k < nz; k++) for (let a = 0; a < across; a++) { const cell = (i: number) => (d ? (k * ny + i) * nx + a : (k * ny + a) * nx + i); let i0 = 0, i1 = n - 1; while (i0 < n && !b.kind[cell(i0)]) i0++; if (i0 === n) continue; while (!b.kind[cell(i1)]) i1--;
    const area = (l[a + 1] - l[a]) * (g.z[k + 1] - g.z[k]); for (const [i, p] of [[i0, 0.8], [i1 + 1, 0.5]]) for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const node = s.nodeOf[(k + v) * XY + (d ? i * X + a + u : (a + u) * X + i)]; if (node >= 0) F[node * 3 + d] += p * area / 4; } }
  return F;
}

export interface Shapes { /** rad/s, slowest first */ omega: Float64Array; /** movement patterns, scaled so pattern·mass·pattern = 1 */ phi: Float64Array[]; /** how hard each is driven by ground moving along x and y */ drive: [number, number][]; /** share of the mass covered, x and y */ cover: [number, number] }
/** The ways the building likes to sway, found from what shaking itself does to it (load-dependent Ritz vectors). */
export function shapes(b: Building, per = 4, tell?: (share: number) => void): Shapes {
  const s = b.solver, n = s.nodes * 3, M = new Float64Array(n).map((_, i) => (s.held[(i / 3) | 0] ? 0 : s.mass[(i / 3) | 0])), V: Float64Array[] = [], KV: Float64Array[] = [], dot = (a: Float64Array, c: Float64Array, w?: Float64Array) => { let t = 0; for (let i = 0; i < n; i++) t += a[i] * c[i] * (w ? w[i] : 1); return t; }; let done = 0;
  for (const d of [0, 1]) { let F: Float64Array = new Float64Array(n).map((_, i) => (i % 3 === d ? M[i] : 0)); for (let k = 0; k < per; k++) { const u = s.solve(F, undefined, 1e-4).u, before = Math.sqrt(dot(u, u, M)); for (let t = 0; t < 2; t++) for (const v of V) { const c = dot(u, v, M); for (let i = 0; i < n; i++) u[i] -= c * v[i]; } const l = Math.sqrt(dot(u, u, M)); tell?.(++done / per / 2); if (!(l > before * 1e-7)) break; for (let i = 0; i < n; i++) u[i] /= l; V.push(u); const q = new Float64Array(n); s.times(u, q); KV.push(q); F = u.map((v, i) => v * M[i]); } }
  const m = V.length, A = new Float64Array(m * m); for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) A[i * m + j] = (dot(V[i], KV[j]) + dot(V[j], KV[i])) / 2; const { values, vectors } = jacobi(A, m), order = values.map((_, i) => i).sort((a, c) => values[a] - values[c]);
  const phi = order.map(o => { const p = new Float64Array(n); for (let j = 0; j < m; j++) { const c = vectors[j * m + o]; for (let i = 0; i < n; i++) p[i] += c * V[j][i]; } return p; }), drive = phi.map(p => [0, 1].map(d => { let t = 0; for (let i = d; i < n; i += 3) t += p[i] * M[i]; return t; }) as [number, number]), total = M.reduce((a, c) => a + c, 0) / 3;
  return { omega: Float64Array.from(order, o => Math.sqrt(Math.max(1e-9, values[o]))), phi, drive, cover: [0, 1].map(d => drive.reduce((t, q) => t + q[d] ** 2, 0) / total) as [number, number] };
}

/** Everything the moving picture needs, solved once: weight, wind each way, and each way of swaying. */
export interface Ready { b: Building; /** nodes that belong to walls and nothing else */ wallNode: Uint8Array; s: Shapes; still: Float64Array; wind: [Float64Array, Float64Array]; stress: { still: Float32Array; wind: [Float32Array, Float32Array]; sway: Float32Array[] } }
export function ready(m: CadModel, ask: BuildingAsk, tell?: (share: number) => void): Ready {
  const b = makeBuilding(m, ask), s = b.solver, W = new Float64Array(s.nodes * 3); for (let g = 0; g < s.nodes; g++) W[g * 3 + 2] = -9.81 * s.mass[g]; tell?.(0.05);
  const still = s.solve(W, undefined, 1e-5).u; tell?.(0.15); const wind = [s.solve(windOn(b, 0), undefined, 1e-5).u, s.solve(windOn(b, 1), undefined, 1e-5).u] as [Float64Array, Float64Array]; tell?.(0.3); const sh = shapes(b, ask.quick ? 2 : 3, x => tell?.(0.3 + 0.65 * x));
  // Where a floor meets a wall the two share a corner, and a single stress there would mean nothing.
  const wallNode = new Uint8Array(s.nodes).fill(1), { x, y } = s.solid.grid, nx = x.length - 1, ny = y.length - 1, X = nx + 1, XY = X * (ny + 1); b.kind.forEach((k, c) => { if (k !== 2) return; const f = Math.floor(c / nx / ny) * XY + (Math.floor(c / nx) % ny) * X + c % nx; for (const d of [0, 1, X, X + 1, XY, XY + 1, XY + X, XY + X + 1]) { const g = s.nodeOf[f + d]; if (g >= 0) wallNode[g] = 0; } });
  const strain = (u: Float64Array) => s.stress(u).map(v => v * b.stuff.E); // the solver answers for a stiffness of 1
  return { b, wallNode, s: sh, still, wind, stress: { still: strain(still), wind: [strain(wind[0]), strain(wind[1])], sway: sh.phi.map(strain) } };
}
/** How much of each solved answer is showing: weight is always 1. */
export class Sway {
  readonly q: Float64Array; readonly v: Float64Array; constructor(readonly r: Ready, public damping = 0.05) { this.q = new Float64Array(r.s.omega.length); this.v = new Float64Array(this.q.length); }
  stop() { this.q.fill(0); this.v.fill(0); }
  /** One exact step with the ground accelerating at `a` m/s² along x and y. */
  step(dt: number, a: [number, number]) { const z = this.damping; this.r.s.omega.forEach((w, i) => { const s = -(this.r.s.drive[i][0] * a[0] + this.r.s.drive[i][1] * a[1]) / (w * w), wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt), c = Math.cos(wd * dt), n = Math.sin(wd * dt), x = this.q[i] - s, k = (this.v[i] + z * w * x) / wd; this.q[i] = e * (x * c + k * n) + s; this.v[i] = e * (this.v[i] * c - (w * w * x + z * w * this.v[i]) / wd * n); }); }
}
export interface BuildingReading { /** m, sideways at the most moved point */ sway: number; /** share of what the walls can take */ use: number; node: number; cracks: boolean }
/** Movements (m) and the share of the walls' strength at each node, with wind pressure q (Pa) each way. */
export function picture(r: Ready, sway: Sway, wind: [number, number], move: Float32Array, use: Float32Array | null): BuildingReading {
  const n = r.b.solver.nodes; let top = 0; for (let i = 0; i < n * 3; i++) move[i] = r.wind[0][i] * wind[0] + r.wind[1][i] * wind[1]; sway.q.forEach((q, m) => { const p = r.s.phi[m]; for (let i = 0; i < n * 3; i++) move[i] += p[i] * q; });
  for (let g = 0; g < n; g++) top = Math.max(top, move[g * 3] ** 2 + move[g * 3 + 1] ** 2); const out: BuildingReading = { sway: Math.sqrt(top), use: 0, node: -1, cracks: false }; if (!use) return out;
  const s = new Float64Array(6), T = r.stress, { pull, squeeze } = r.b.stuff; for (let g = 0; g < n; g++) { if (!r.wallNode[g]) { use[g] = 0; continue; } const o = g * 6; for (let d = 0; d < 6; d++) { let t = T.still[o + d] + T.wind[0][o + d] * wind[0] + T.wind[1][o + d] * wind[1]; for (let m = 0; m < sway.q.length; m++) t += T.sway[m][o + d] * sway.q[m]; s[d] = t; } const [a, c] = pullAndSqueeze(s), u = Math.max(a / pull, -c / squeeze); use[g] = u; if (u > out.use) { out.use = u; out.node = g; out.cracks = a / pull >= -c / squeeze; } } return out;
}
/** Pressure of wind at a speed (m/s), Pa. */
export const pressure = (v: number) => 0.5 * 1.225 * v * v;

// 3D frame solver for Plajah Build: how a structure of straight members bends, vibrates and carries load.
//   Members   Euler-Bernoulli beam elements, 6 degrees of freedom per node (3 moves, 3 turns), consistent mass.
//   Static    K·u = F with a banded-free dense Cholesky factor (structures here have tens of nodes, not thousands).
//   Shaking   the lowest natural modes by subspace iteration, each stepped exactly for a load held constant over the step,
//             plus the static answer for everything the kept modes leave out.
// SI units. Y is up. Linear and elastic: small movements, no yielding, no cracking, joints fully rigid.
// Checked against closed-form beams, a pin-jointed truss and known natural frequencies in tests/buildSims.test.ts.

export type V3 = [number, number, number];
export interface Section { name: string; /** m² */ A: number; /** m⁴ */ Iy: number; Iz: number; J: number; /** farthest fibre, m */ cy: number; cz: number; /** drawn size, m */ w: number; h: number }
export interface Material { name: string; E: number; G: number; rho: number; /** yield stress, Pa */ fy: number }
export const STEEL: Material = { name: 'Structural steel (S355)', E: 200e9, G: 77e9, rho: 7850, fy: 355e6 };
export const TIMBER: Material = { name: 'Softwood (C24)', E: 11e9, G: 0.69e9, rho: 420, fy: 24e6 };
export const ALUMINIUM: Material = { name: 'Aluminium (6061-T6)', E: 69e9, G: 26e9, rho: 2700, fy: 240e6 };
export interface Member { a: number; b: number; section: Section; material: Material; kind?: string; /** roughly which way the section's height points */ up?: V3 }
export interface FrameModel { nodes: V3[]; members: Member[]; /** node → six flags, 1 = held */ held: Record<number, number[]>; /** extra mass at a node, kg */ mass?: Record<number, number> }

/** A square or rectangular hollow section, w × h outside, t thick. */
export function hollow(w: number, h: number, t: number): Section {
  const wi = w - 2 * t, hi = h - 2 * t, a = w - t, b = h - t;
  return { name: `${Math.round(w * 1000)}×${Math.round(h * 1000)}×${Math.round(t * 1000)} mm hollow`, A: w * h - wi * hi, Iz: (w * h ** 3 - wi * hi ** 3) / 12, Iy: (h * w ** 3 - hi * wi ** 3) / 12, J: 2 * t * (a * b) ** 2 / (a + b), cy: h / 2, cz: w / 2, w, h };
}
export function solid(w: number, h: number): Section {
  const s = Math.min(w, h), l = Math.max(w, h);
  return { name: `${Math.round(w * 1000)}×${Math.round(h * 1000)} mm`, A: w * h, Iz: w * h ** 3 / 12, Iy: h * w ** 3 / 12, J: l * s ** 3 * (1 / 3 - 0.21 * (s / l) * (1 - (s / l) ** 4 / 12)), cy: h / 2, cz: w / 2, w, h };
}

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
/** Length and the member's own axes: x along it, y the way its height points. */
export function axes(m: FrameModel, e: Member): { L: number; R: [V3, V3, V3] } {
  const p = m.nodes[e.a], q = m.nodes[e.b], d: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d), x = unit(d);
  let up: V3 = e.up ?? [0, 1, 0]; if (Math.abs(x[0] * up[0] + x[1] * up[1] + x[2] * up[2]) > 0.99) up = [1, 0, 0];
  const z = unit(cross(x, up)); return { L, R: [x, cross(z, x), z] };
}
type K12 = Float64Array;
function stiffness(e: Member, L: number): K12 {
  const k = new Float64Array(144), { E, G } = e.material, { A, Iy, Iz, J } = e.section, s = (i: number, j: number, v: number) => { k[12 * i + j] = v; k[12 * j + i] = v; };
  const a = E * A / L, t = G * J / L; s(0, 0, a); s(6, 6, a); s(0, 6, -a); s(3, 3, t); s(9, 9, t); s(3, 9, -t);
  const bend = (I: number, v1: number, r1: number, v2: number, r2: number, sg: number) => { const c = E * I / L ** 3;
    s(v1, v1, 12 * c); s(v2, v2, 12 * c); s(v1, v2, -12 * c); s(r1, r1, 4 * c * L * L); s(r2, r2, 4 * c * L * L); s(r1, r2, 2 * c * L * L);
    s(v1, r1, sg * 6 * c * L); s(v1, r2, sg * 6 * c * L); s(v2, r1, -sg * 6 * c * L); s(v2, r2, -sg * 6 * c * L); };
  bend(Iz, 1, 5, 7, 11, 1); bend(Iy, 2, 4, 8, 10, -1); return k;
}
function massMatrix(e: Member, L: number): K12 {
  const k = new Float64Array(144), m = e.material.rho * e.section.A * L, s = (i: number, j: number, v: number) => { k[12 * i + j] = v; k[12 * j + i] = v; };
  const jr = m * (e.section.Iy + e.section.Iz) / e.section.A;
  s(0, 0, m / 3); s(6, 6, m / 3); s(0, 6, m / 6); s(3, 3, jr / 3); s(9, 9, jr / 3); s(3, 9, jr / 6);
  const bend = (v1: number, r1: number, v2: number, r2: number, sg: number) => { const c = m / 420;
    s(v1, v1, 156 * c); s(v2, v2, 156 * c); s(v1, v2, 54 * c); s(r1, r1, 4 * L * L * c); s(r2, r2, 4 * L * L * c); s(r1, r2, -3 * L * L * c);
    s(v1, r1, sg * 22 * L * c); s(v2, r2, -sg * 22 * L * c); s(v1, r2, -sg * 13 * L * c); s(v2, r1, sg * 13 * L * c); };
  bend(1, 5, 7, 11, 1); bend(2, 4, 8, 10, -1); return k;
}
/** Tᵀ·k·T for the four 3×3 blocks of a member. */
function toWorld(k: K12, R: [V3, V3, V3]): K12 {
  const t = new Float64Array(144), o = new Float64Array(144);
  for (let i = 0; i < 12; i++) for (let b = 0; b < 4; b++) for (let c = 0; c < 3; c++) { let s = 0; for (let j = 0; j < 3; j++) s += k[12 * i + 3 * b + j] * R[j][c]; t[12 * i + 3 * b + c] = s; }
  for (let b = 0; b < 4; b++) for (let c = 0; c < 3; c++) for (let j = 0; j < 12; j++) { let s = 0; for (let i = 0; i < 3; i++) s += R[i][c] * t[12 * (3 * b + i) + j]; o[12 * (3 * b + c) + j] = s; }
  return o;
}

export interface Frame {
  model: FrameModel; /** free unknowns */ n: number; /** full index → free index, or -1 */ free: Int32Array; M: Float64Array; chol: Float64Array;
  parts: { L: number; R: [V3, V3, V3]; k: K12 }[];
}
export class FrameError extends Error {}

/** Assemble and factor once; every later answer reuses it. */
export function buildFrame(model: FrameModel): Frame {
  const N = model.nodes.length * 6, free = new Int32Array(N).fill(-1); let n = 0;
  for (let i = 0; i < N; i++) if (!model.held[Math.floor(i / 6)]?.[i % 6]) free[i] = n++;
  if (n > 1500) throw new FrameError('That structure is too large to solve here. Use fewer parts.');
  const K = new Float64Array(n * n), M = new Float64Array(n * n);
  const parts = model.members.map(e => {
    const { L, R } = axes(model, e); if (!(L > 1e-6)) throw new FrameError('Two joined points are in the same place.');
    const k = stiffness(e, L), kw = toWorld(k, R), mw = toWorld(massMatrix(e, L), R), at = (i: number) => free[(i < 6 ? e.a : e.b) * 6 + i % 6];
    for (let i = 0; i < 12; i++) { const p = at(i); if (p < 0) continue; for (let j = 0; j < 12; j++) { const q = at(j); if (q >= 0) { K[p * n + q] += kw[12 * i + j]; M[p * n + q] += mw[12 * i + j]; } } }
    return { L, R, k };
  });
  for (const [i, m] of Object.entries(model.mass ?? {})) for (let d = 0; d < 3; d++) { const p = free[+i * 6 + d]; if (p >= 0) M[p * n + p] += m; }
  // Cholesky. A zero pivot means some part can move without being resisted.
  const L = K; let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, K[i * n + i]);
  for (let j = 0; j < n; j++) {
    let d = L[j * n + j]; for (let k = 0; k < j; k++) d -= L[j * n + k] ** 2;
    if (!(d > top * 1e-13)) throw new FrameError('This structure is not held firmly. Add a support or a brace.');
    const s = Math.sqrt(d); L[j * n + j] = s;
    for (let i = j + 1; i < n; i++) { let v = L[i * n + j]; for (let k = 0; k < j; k++) v -= L[i * n + k] * L[j * n + k]; L[i * n + j] = v / s; }
  }
  return { model, n, free, M, chol: L, parts };
}
function back(f: Frame, b: Float64Array): Float64Array {
  const { n, chol: L } = f, x = Float64Array.from(b);
  for (let i = 0; i < n; i++) { let v = x[i]; for (let k = 0; k < i; k++) v -= L[i * n + k] * x[k]; x[i] = v / L[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { x[i] /= L[i * n + i]; const v = x[i]; for (let k = 0; k < i; k++) x[k] -= L[i * n + k] * v; }
  return x;
}
export const noLoad = (f: Frame) => new Float64Array(f.model.nodes.length * 6);
const squeeze = (f: Frame, F: Float64Array) => { const b = new Float64Array(f.n); f.free.forEach((p, i) => { if (p >= 0) b[p] = F[i]; }); return b; };
const spread = (f: Frame, x: Float64Array) => { const u = noLoad(f); f.free.forEach((p, i) => { if (p >= 0) u[i] = x[p]; }); return u; };
/** Movements of every node (6 per node) under node forces and moments. */
export const solveStatic = (f: Frame, F: Float64Array) => spread(f, back(f, squeeze(f, F)));
/** The structure's own weight and any extra mass, shared to the nodes. */
export function selfWeight(f: Frame, g = 9.81): Float64Array {
  const F = noLoad(f); f.model.members.forEach((e, i) => { const w = e.material.rho * e.section.A * f.parts[i].L * g / 2; F[e.a * 6 + 1] -= w; F[e.b * 6 + 1] -= w; });
  for (const [i, m] of Object.entries(f.model.mass ?? {})) F[+i * 6 + 1] -= m * g; return F;
}

export interface MemberForce { /** + is stretched, − is squeezed, N */ axial: number; /** worst stress anywhere in the member, Pa */ stress: number; /** share of yield, or of Euler buckling when squeezed: 1 = the limit */ use: number; buckles: boolean }
export function memberForces(f: Frame, u: Float64Array, out: MemberForce[] = []): MemberForce[] {
  const ul = new Float64Array(12);
  f.model.members.forEach((e, i) => {
    const { L, R, k } = f.parts[i]; for (let b = 0; b < 4; b++) for (let r = 0; r < 3; r++) { const o = (b < 2 ? e.a : e.b) * 6 + (b % 2) * 3; ul[3 * b + r] = R[r][0] * u[o] + R[r][1] * u[o + 1] + R[r][2] * u[o + 2]; }
    const q = (r: number) => { let s = 0; for (let c = 0; c < 12; c++) s += k[12 * r + c] * ul[c]; return s; };
    const { A, Iy, Iz, cy, cz } = e.section, axial = q(6), my = Math.max(Math.abs(q(4)), Math.abs(q(10))), mz = Math.max(Math.abs(q(5)), Math.abs(q(11)));
    const stress = Math.abs(axial) / A + my * cz / Iy + mz * cy / Iz, euler = Math.PI ** 2 * e.material.E * Math.min(Iy, Iz) / L ** 2, y = stress / e.material.fy, b = axial < 0 ? -axial / euler : 0;
    out[i] = { axial, stress, use: Math.max(y, b), buckles: b > y };
  });
  return out;
}

export interface Modes { /** rad/s */ omega: Float64Array; /** mass-normalised shapes over the free unknowns */ phi: Float64Array[] }
/** The lowest natural modes, by subspace iteration on K·φ = ω²·M·φ. */
export function modes(f: Frame, want = 12): Modes {
  const { n, M } = f, m = Math.min(n, Math.max(want + 8, 2 * want)), mul = (x: Float64Array) => { const y = new Float64Array(n); for (let i = 0; i < n; i++) { let s = 0; const r = i * n; for (let j = 0; j < n; j++) s += M[r + j] * x[j]; y[i] = s; } return y; };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  let X = Array.from({ length: m }, () => Float64Array.from({ length: n }, rnd)), last = new Float64Array(m).fill(Infinity);
  for (let it = 0; it < 60; it++) {
    const MX = X.map(mul), Y = MX.map(b => back(f, b)), MY = Y.map(mul), a = new Float64Array(m * m), b = new Float64Array(m * m);
    const dot = (p: Float64Array, q: Float64Array) => { let s = 0; for (let i = 0; i < n; i++) s += p[i] * q[i]; return s; };
    for (let i = 0; i < m; i++) for (let j = i; j < m; j++) { a[i * m + j] = a[j * m + i] = dot(Y[i], MX[j]); b[i * m + j] = b[j * m + i] = dot(Y[i], MY[j]); }
    const { values, vectors } = generalEigen(a, b, m);
    X = values.map((_, k) => { const x = new Float64Array(n); for (let j = 0; j < m; j++) { const c = vectors[j * m + k]; if (c) for (let i = 0; i < n; i++) x[i] += c * Y[j][i]; } return x; });
    const done = values.slice(0, want).every((v, i) => Math.abs(v - last[i]) <= 1e-10 * Math.abs(v)); last = Float64Array.from(values); if (done) break;
  }
  const w = Math.min(want, m); return { omega: last.slice(0, w).map(Math.sqrt), phi: X.slice(0, w) };
}
/** a·x = λ·b·x for small symmetric matrices, b positive: reduce by Cholesky, then Jacobi. Vectors come back b-normalised, smallest λ first. */
function generalEigen(a: Float64Array, b: Float64Array, m: number) {
  const L = Float64Array.from(b);
  for (let j = 0; j < m; j++) { let d = L[j * m + j]; for (let k = 0; k < j; k++) d -= L[j * m + k] ** 2; const s = Math.sqrt(Math.max(d, 1e-300)); L[j * m + j] = s; for (let i = j + 1; i < m; i++) { let v = L[i * m + j]; for (let k = 0; k < j; k++) v -= L[i * m + k] * L[j * m + k]; L[i * m + j] = v / s; } }
  const c = Float64Array.from(a), fwd = (at: (i: number) => number, st: number) => { for (let i = 0; i < m; i++) { let v = c[at(i)]; for (let k = 0; k < i; k++) v -= L[i * m + k] * c[at(k)]; c[at(i)] = v / L[i * m + i]; } void st; };
  for (let q = 0; q < m; q++) fwd(i => i * m + q, m); for (let p = 0; p < m; p++) fwd(i => p * m + i, 1);
  const { values, vectors: V } = jacobi(c, m), order = [...values.keys()].sort((x, y) => values[x] - values[y]), out = new Float64Array(m * m);
  order.forEach((src, k) => { for (let i = m - 1; i >= 0; i--) { let v = V[i * m + src]; for (let j = i + 1; j < m; j++) v -= L[j * m + i] * out[j * m + k]; out[i * m + k] = v / L[i * m + i]; } });
  return { values: order.map(i => values[i]), vectors: out };
}
/** Eigenvalues and vectors (columns) of a symmetric matrix, by cyclic Jacobi rotations. */
export function jacobi(src: ArrayLike<number>, m: number): { values: number[]; vectors: Float64Array } {
  const a = Float64Array.from(src), v = new Float64Array(m * m); for (let i = 0; i < m; i++) v[i * m + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0, dia = 0; for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) if (i === j) dia += a[i * m + i] ** 2; else off += a[i * m + j] ** 2;
    if (off <= 1e-28 * dia || off === 0) break;
    for (let p = 0; p < m - 1; p++) for (let q = p + 1; q < m; q++) {
      const x = a[p * m + q]; if (x === 0) continue; const th = (a[q * m + q] - a[p * m + p]) / (2 * x), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < m; k++) { const i = a[k * m + p], j = a[k * m + q]; a[k * m + p] = c * i - s * j; a[k * m + q] = s * i + c * j; }
      for (let k = 0; k < m; k++) { const i = a[p * m + k], j = a[q * m + k]; a[p * m + k] = c * i - s * j; a[q * m + k] = s * i + c * j; }
      for (let k = 0; k < m; k++) { const i = v[k * m + p], j = v[k * m + q]; v[k * m + p] = c * i - s * j; v[k * m + q] = s * i + c * j; }
    }
  }
  return { values: Array.from({ length: m }, (_, i) => a[i * m + i]), vectors: v };
}

/** A structure in motion. `damping` is the share of critical damping (steel bridges about 0.005 to 0.02, buildings 0.02 to 0.05). */
export class FrameMotion {
  readonly q: Float64Array; readonly qd: Float64Array; t = 0;
  constructor(readonly f: Frame, readonly m: Modes, public damping = 0.02) { this.q = new Float64Array(m.omega.length); this.qd = new Float64Array(m.omega.length); }
  /** Start at rest under this load, so nothing jumps at the first step. */
  settle(F: Float64Array) { const b = squeeze(this.f, F); this.m.phi.forEach((p, i) => { this.q[i] = dotn(p, b) / this.m.omega[i] ** 2; this.qd[i] = 0; }); }
  /** One step under node forces held constant for dt. Exact for each mode, so any dt is stable. Returns the movements. */
  step(dt: number, F: Float64Array): Float64Array {
    const b = squeeze(this.f, F), u = back(this.f, b), z = this.damping;
    this.m.phi.forEach((p, i) => {
      const w = this.m.omega[i], s = dotn(p, b) / (w * w), wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt), c = Math.cos(wd * dt), sn = Math.sin(wd * dt), x = this.q[i] - s, v = this.qd[i], k = (v + z * w * x) / wd;
      const nx = e * (x * c + k * sn); this.qd[i] = e * (v * c - (w * w * x + z * w * v) / wd * sn); this.q[i] = nx + s;
      for (let j = 0; j < this.f.n; j++) u[j] += p[j] * nx; // the modes' departure from the full static answer
    });
    this.t += dt; return spread(this.f, u);
  }
  /** Forces felt when the ground accelerates by a (m/s²): −M·a, as seen riding on the ground. */
  groundForce(a: V3): Float64Array { const { n, M, free } = this.f, r = new Float64Array(n), y = new Float64Array(n); free.forEach((p, i) => { if (p >= 0 && i % 6 < 3) r[p] = -a[i % 6]; }); for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += M[i * n + j] * r[j]; y[i] = s; } return spread(this.f, y); }
}
const dotn = (a: Float64Array, b: Float64Array) => { let s = 0; for (let i = 0; i < b.length; i++) s += a[i] * b[i]; return s; };

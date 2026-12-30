// Stress and bending in a solid of any shape. The shape sits in a grid of boxes whose lines follow its own flat faces,
// and each box holds a share of material. Boxes carry three extra bending modes (Wilson), so one box through a thin
// wall still bends correctly. Everything is in SI units: metres, newtons, pascals, kilograms.

export interface Grid { x: Float64Array; y: Float64Array; z: Float64Array }
/** One number per box, x fastest: stiffness and weight, already scaled by how full the box is. */
export interface Solid { grid: Grid; /** Pa */ E: Float64Array; /** kg/m³ */ rho: Float64Array; nu: number }

/** Eight corners in the order x fastest, then y, then z. */
const SIGN = Array.from({ length: 8 }, (_, i) => [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]);
interface Brick { /** 24 x 24, for E = 1 */ K: Float64Array; /** stress at each corner from the 24 movements, 8 x 6 x 24, for E = 1 */ S: Float64Array }

/** The stiffness of one box a x b x c, for a material of stiffness 1. */
export function brick(a: number, b: number, c: number, nu: number): Brick {
  const k = 1 / ((1 + nu) * (1 - 2 * nu)), D = new Float64Array(36); for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) D[i * 6 + j] = i === j ? k * (1 - nu) : k * nu; D[(i + 3) * 7] = 0.5 / (1 + nu); }
  // Strain from movement at one point: 24 corner movements, then 9 bending modes. Order: xx yy zz xy yz zx.
  const strain = (p: number[]) => {
    const B = new Float64Array(6 * 33), put = (col: number, d: number[]) => { B[col] = d[0]; B[33 + col + 1] = d[1]; B[66 + col + 2] = d[2]; B[99 + col] = d[1]; B[99 + col + 1] = d[0]; B[132 + col + 1] = d[2]; B[132 + col + 2] = d[1]; B[165 + col] = d[2]; B[165 + col + 2] = d[0]; };
    SIGN.forEach((s, n) => put(n * 3, [s[0] * (1 + s[1] * p[1]) * (1 + s[2] * p[2]) / 4 / a, s[1] * (1 + s[0] * p[0]) * (1 + s[2] * p[2]) / 4 / b, s[2] * (1 + s[0] * p[0]) * (1 + s[1] * p[1]) / 4 / c]));
    [a, b, c].forEach((L, m) => { const d = [0, 0, 0]; d[m] = -4 * p[m] / L; put(24 + m * 3, d); }); return B;
  };
  const F = new Float64Array(33 * 33), g = 1 / Math.sqrt(3), v = a * b * c / 8;
  for (const s of SIGN) { const B = strain(s.map(x => x * g)); for (let i = 0; i < 33; i++) { const db = [0, 0, 0, 0, 0, 0]; for (let r = 0; r < 6; r++) for (let q = 0; q < 6; q++) db[r] += D[r * 6 + q] * B[q * 33 + i]; for (let j = 0; j < 33; j++) { let t = 0; for (let r = 0; r < 6; r++) t += db[r] * B[r * 33 + j]; F[i * 33 + j] += t * v; } } }
  // Take the bending modes out: they always settle where they cost least. T gives them back from the corners.
  const T = new Float64Array(9 * 24), M = Array.from({ length: 9 }, (_, i) => Float64Array.from({ length: 33 }, (_, j) => (j < 9 ? F[(24 + i) * 33 + 24 + j] : -F[(24 + i) * 33 + j - 9])));
  for (let i = 0; i < 9; i++) { let p = i; for (let r = i + 1; r < 9; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; for (let r = 0; r < 9; r++) if (r !== i) { const q = M[r][i] / M[i][i]; if (q) for (let j = i; j < 33; j++) M[r][j] -= q * M[i][j]; } }
  for (let i = 0; i < 9; i++) for (let j = 0; j < 24; j++) T[i * 24 + j] = M[i][9 + j] / M[i][i];
  const K = new Float64Array(576); for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) { let t = F[i * 33 + j]; for (let m = 0; m < 9; m++) t += F[i * 33 + 24 + m] * T[m * 24 + j]; K[i * 24 + j] = t; }
  for (let i = 0; i < 24; i++) for (let j = 0; j < i; j++) K[i * 24 + j] = K[j * 24 + i] = (K[i * 24 + j] + K[j * 24 + i]) / 2;
  const S = new Float64Array(8 * 6 * 24); SIGN.forEach((s, n) => { const B = strain(s); for (let j = 0; j < 24; j++) { const e = [0, 1, 2, 3, 4, 5].map(r => { let t = B[r * 33 + j]; for (let m = 0; m < 9; m++) t += B[r * 33 + 24 + m] * T[m * 24 + j]; return t; }); for (let r = 0; r < 6; r++) { let t = 0; for (let q = 0; q < 6; q++) t += D[r * 6 + q] * e[q]; S[(n * 6 + r) * 24 + j] = t; } } });
  return { K, S };
}

export class SolidError extends Error {}
export interface Solver {
  solid: Solid; /** corners in use, three unknowns each */ nodes: number; /** grid corner → node, or -1 */ nodeOf: Int32Array; /** x y z of each node */ at: Float64Array; /** kg at each node */ mass: Float64Array; held: Uint8Array;
  boxes: number; /** boxes left out because nothing ties them to the held part */ loose: number;
  /** K·u */ times(u: Float64Array, out: Float64Array): void;
  /** Movements under these forces. `from` is a first guess. */ solve(F: Float64Array, from?: Float64Array, tol?: number): { u: Float64Array; steps: number; ok: boolean };
  /** Six stresses at every node: xx yy zz xy yz zx, in Pa. */ stress(u: Float64Array): Float32Array;
}

/** `hold` says which corners cannot move. */
export function makeSolver(solid: Solid, hold: (x: number, y: number, z: number, corner: number) => boolean): Solver {
  const { x, y, z } = solid.grid, nx = x.length - 1, ny = y.length - 1, nz = z.length - 1, X = nx + 1, XY = X * (ny + 1), corners = [0, 1, X, X + 1, XY, XY + 1, XY + X, XY + X + 1], on = (c: number) => solid.E[c] > 0;
  const first = (c: number) => { const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / nx / ny); return k * XY + j * X + i; };
  const fixed = new Uint8Array(XY * (nz + 1)); for (let k = 0, c = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, c++) if (hold(x[i], y[j], z[k], c)) fixed[c] = 1;
  // Keep only what is joined, face to face, to something held.
  const keep = new Uint8Array(nx * ny * nz), todo: number[] = []; let all = 0;
  for (let c = 0; c < keep.length; c++) if (on(c)) { all++; const f = first(c); if (corners.reduce((n, d) => n + fixed[f + d], 0) >= 3) { keep[c] = 1; todo.push(c); } }
  if (!todo.length) throw new SolidError('Nothing is held, so it would fall. Choose a face to hold.');
  while (todo.length) { const c = todo.pop()!, i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / nx / ny); for (const [ok, d] of [[i > 0, -1], [i < nx - 1, 1], [j > 0, -nx], [j < ny - 1, nx], [k > 0, -nx * ny], [k < nz - 1, nx * ny]] as Array<[boolean, number]>) if (ok && !keep[c + d] && on(c + d)) { keep[c + d] = 1; todo.push(c + d); } }
  const list: number[] = []; for (let c = 0; c < keep.length; c++) if (keep[c]) list.push(c);
  const nodeOf = new Int32Array(fixed.length).fill(-1), n = list.length, conn = new Int32Array(n * 8), kind = new Int32Array(n), Ee = new Float64Array(n), bricks: Brick[] = [], seen = new Map<string, number>(), at: number[] = [], held: number[] = []; let N = 0;
  list.forEach((c, e) => {
    const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / nx / ny), f = first(c), d = [x[i + 1] - x[i], y[j + 1] - y[j], z[k + 1] - z[k]], key = d.map(v => v.toPrecision(7)).join();
    corners.forEach((q, m) => { const g = f + q; if (nodeOf[g] < 0) { nodeOf[g] = N++; at.push(x[i + (m & 1)], y[j + (m >> 1 & 1)], z[k + (m >> 2)]); held.push(fixed[g]); } conn[e * 8 + m] = nodeOf[g]; });
    let b = seen.get(key); if (b === undefined) { b = bricks.push(brick(d[0], d[1], d[2], solid.nu)) - 1; seen.set(key, b); } kind[e] = b; Ee[e] = solid.E[c];
  });
  const D = N * 3, mass = new Float64Array(N), heldN = Uint8Array.from(held), P = new Float64Array(N * 9), ue = new Float64Array(24);
  list.forEach((c, e) => { const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / nx / ny), m = solid.rho[c] * (x[i + 1] - x[i]) * (y[j + 1] - y[j]) * (z[k + 1] - z[k]) / 8, K = bricks[kind[e]].K; for (let q = 0; q < 8; q++) { const g = conn[e * 8 + q]; mass[g] += m; for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) P[g * 9 + r * 3 + s] += Ee[e] * K[(q * 3 + r) * 24 + q * 3 + s]; } });
  for (let g = 0; g < N; g++) { const o = g * 9, [a, b, c, d, e, f, p, q, r] = P.subarray(o, o + 9), A = e * r - f * q, B = f * p - d * r, C = d * q - e * p, t = 1 / (a * A + b * B + c * C); P.set([A * t, (c * q - b * r) * t, (b * f - c * e) * t, B * t, (a * r - c * p) * t, (c * d - a * f) * t, C * t, (b * p - a * q) * t, (a * e - b * d) * t], o); }
  const times = (u: Float64Array, out: Float64Array) => {
    out.fill(0);
    for (let e = 0, o = 0; e < n; e++, o += 8) {
      const K = bricks[kind[e]].K, E = Ee[e]; for (let q = 0; q < 8; q++) { const g = conn[o + q] * 3; ue[q * 3] = u[g]; ue[q * 3 + 1] = u[g + 1]; ue[q * 3 + 2] = u[g + 2]; }
      for (let q = 0, r = 0; q < 8; q++) { const g = conn[o + q] * 3; for (let s = 0; s < 3; s++, r += 24) { let t = 0; for (let j = 0; j < 24; j += 4) t += K[r + j] * ue[j] + K[r + j + 1] * ue[j + 1] + K[r + j + 2] * ue[j + 2] + K[r + j + 3] * ue[j + 3]; out[g + s] += E * t; } }
    }
    for (let g = 0; g < N; g++) if (heldN[g]) out[g * 3] = out[g * 3 + 1] = out[g * 3 + 2] = 0;
  };
  const free = (v: Float64Array) => { for (let g = 0; g < N; g++) if (heldN[g]) v[g * 3] = v[g * 3 + 1] = v[g * 3 + 2] = 0; return v; }, dot = (a: Float64Array, b: Float64Array) => { let s = 0; for (let i = 0; i < D; i++) s += a[i] * b[i]; return s; };
  // Long thin shapes settle very slowly box by box. So the shape is also cut into a few hundred chunks that may only
  // slide and turn, and that small problem is solved outright at every step to put the overall bend right.
  const want = Math.min(190, Math.max(6, Math.round(n / 10))), chunk = new Int32Array(N); let chunks = 0; { const lo = [0, 1, 2].map(d => [x, y, z][d][0]), span = [0, 1, 2].map(d => [x, y, z][d][[nx, ny, nz][d]] - lo[d]); let big = Math.max(...span), small = 0; for (let t = 0; t < 18; t++) { const h = t ? (big + small) / 2 : big, m = [0, 1, 2].map(d => Math.max(1, Math.round(span[d] / h))), ids = new Map<number, number>(); for (let g = 0; g < N; g++) { const c = [0, 1, 2].map(d => Math.min(m[d] - 1, Math.floor((at[g * 3 + d] - lo[d]) / span[d] * m[d]))), k = (c[2] * m[1] + c[1]) * m[0] + c[0]; let v = ids.get(k); if (v === undefined) ids.set(k, v = ids.size); chunk[g] = v; } chunks = ids.size; if (chunks > want) small = h; else big = h; if (chunks <= want && chunks > want * 0.7) break; if (t === 16) small = big; } }
  const mid = new Float64Array(chunks * 4), arm = new Float64Array(N * 3), C = chunks * 6, L = new Float64Array(C * C), rc = new Float64Array(C); for (let g = 0; g < N; g++) { const c = chunk[g] * 4; for (let d = 0; d < 3; d++) mid[c + d] += at[g * 3 + d]; mid[c + 3]++; }
  let reach = 0; for (let g = 0; g < N; g++) for (let d = 0; d < 3; d++) { arm[g * 3 + d] = at[g * 3 + d] - mid[chunk[g] * 4 + d] / mid[chunk[g] * 4 + 3]; reach = Math.max(reach, Math.abs(arm[g * 3 + d])); } if (reach) for (let i = 0; i < arm.length; i++) arm[i] /= reach;
  /** What one corner does when its chunk slides (0 to 2) or turns (3 to 5). */
  const ride = (g: number, m: number, o: Float64Array) => { const a = arm[g * 3], b = arm[g * 3 + 1], c = arm[g * 3 + 2]; o[0] = o[1] = o[2] = 0; if (heldN[g]) return; if (m < 3) o[m] = 1; else if (m === 3) { o[1] = -c; o[2] = b; } else if (m === 4) { o[0] = c; o[2] = -a; } else { o[0] = -b; o[1] = a; } };
  { const R = new Float64Array(24 * 6), o3 = new Float64Array(3), KR = new Float64Array(24 * 6); for (let e = 0; e < n; e++) { const K = bricks[kind[e]].K; for (let q = 0; q < 8; q++) for (let m = 0; m < 6; m++) { ride(conn[e * 8 + q], m, o3); for (let d = 0; d < 3; d++) R[(q * 3 + d) * 6 + m] = o3[d]; }
    for (let q = 0; q < 8; q++) { KR.fill(0); for (let i = 0; i < 24; i++) for (let d = 0; d < 3; d++) { const k = K[i * 24 + q * 3 + d] * Ee[e]; for (let m = 0; m < 6; m++) KR[i * 6 + m] += k * R[(q * 3 + d) * 6 + m]; } const cj = chunk[conn[e * 8 + q]] * 6; for (let i = 0; i < 24; i++) { const ci = chunk[conn[e * 8 + (i / 3 | 0)]] * 6; for (let a = 0; a < 6; a++) { const r = R[i * 6 + a]; if (r) for (let m = 0; m < 6; m++) L[(ci + a) * C + cj + m] += r * KR[i * 6 + m]; } } } } }
  { let top = 0; for (let i = 0; i < C; i++) top = Math.max(top, L[i * C + i]); for (let i = 0; i < C; i++) { L[i * C + i] += top * 1e-12; if (L[i * C + i] <= top * 2e-12) L[i * C + i] = top; }
    for (let i = 0; i < C; i++) for (let j = 0; j <= i; j++) { let t = L[i * C + j]; const a = i * C, b = j * C; for (let k = 0; k < j; k++) t -= L[a + k] * L[b + k]; if (i === j) L[a + i] = Math.sqrt(Math.max(t, top * 1e-13)); else L[a + j] = t / L[b + j]; } for (let i = 0; i < C; i++) for (let j = 0; j < i; j++) L[j * C + i] = L[i * C + j]; }
  const overall = (r: Float64Array, z0: Float64Array) => {
    rc.fill(0); for (let g = 0; g < N; g++) { if (heldN[g]) continue; const c = chunk[g] * 6, o = g * 3, a = arm[o], b = arm[o + 1], d = arm[o + 2], p = r[o], q = r[o + 1], s = r[o + 2]; rc[c] += p; rc[c + 1] += q; rc[c + 2] += s; rc[c + 3] += b * s - d * q; rc[c + 4] += d * p - a * s; rc[c + 5] += a * q - b * p; }
    for (let i = 0; i < C; i++) { let t = rc[i]; const a = i * C; for (let k = 0; k < i; k++) t -= L[a + k] * rc[k]; rc[i] = t / L[a + i]; } for (let i = C - 1; i >= 0; i--) { let t = rc[i]; const a = i * C; for (let k = i + 1; k < C; k++) t -= L[a + k] * rc[k]; rc[i] = t / L[a + i]; }
    for (let g = 0; g < N; g++) { if (heldN[g]) continue; const c = chunk[g] * 6, o = g * 3, a = arm[o], b = arm[o + 1], d = arm[o + 2]; z0[o] += rc[c] + rc[c + 4] * d - rc[c + 5] * b; z0[o + 1] += rc[c + 1] - rc[c + 3] * d + rc[c + 5] * a; z0[o + 2] += rc[c + 2] + rc[c + 3] * b - rc[c + 4] * a; }
  };
  const ease = (r: Float64Array, z0: Float64Array) => { for (let g = 0, o = 0, p = 0; g < N; g++, o += 3, p += 9) { const a = r[o], b = r[o + 1], c = r[o + 2]; z0[o] = P[p] * a + P[p + 1] * b + P[p + 2] * c; z0[o + 1] = P[p + 3] * a + P[p + 4] * b + P[p + 5] * c; z0[o + 2] = P[p + 6] * a + P[p + 7] * b + P[p + 8] * c; } overall(r, z0); };
  return {
    solid, nodes: N, nodeOf, at: Float64Array.from(at), mass, held: heldN, boxes: n, loose: all - n, times,
    solve(F, from, tol = 1e-6) {
      const b = free(F.slice()), u = from ? free(from.slice()) : new Float64Array(D), r = new Float64Array(D), q = new Float64Array(D), h = new Float64Array(D), goal = Math.sqrt(dot(b, b)) * tol, most = 12_000; if (!goal) return { u, steps: 0, ok: true };
      times(u, q); for (let i = 0; i < D; i++) r[i] = b[i] - q[i]; ease(r, h); const p = h.slice(); let rz = dot(r, h), s = 0;
      for (; s < most && Math.sqrt(dot(r, r)) > goal; s++) { times(p, q); const a = rz / dot(p, q); for (let i = 0; i < D; i++) { u[i] += a * p[i]; r[i] -= a * q[i]; } ease(r, h); const next = dot(r, h), k = next / rz; rz = next; for (let i = 0; i < D; i++) p[i] = h[i] + k * p[i]; }
      return { u, steps: s, ok: s < most };
    },
    stress(u) {
      const out = new Float64Array(N * 6), w = new Float64Array(N), full = Ee.reduce((m, v) => Math.max(m, v), 0);
      // Fuller boxes know more about the stress at a shared corner than slivers do.
      for (let e = 0; e < n; e++) { const S = bricks[kind[e]].S, k = Ee[e] / full, share = k * k, E = Ee[e] > 0 ? 1 : 0; for (let q = 0; q < 8; q++) { const g = conn[e * 8 + q] * 3; ue[q * 3] = u[g]; ue[q * 3 + 1] = u[g + 1]; ue[q * 3 + 2] = u[g + 2]; } for (let q = 0; q < 8; q++) { const g = conn[e * 8 + q]; w[g] += share; for (let r = 0; r < 6; r++) { let t = 0; const o = (q * 6 + r) * 24; for (let j = 0; j < 24; j++) t += S[o + j] * ue[j]; out[g * 6 + r] += t * share * E; } } }
      const f = new Float32Array(N * 6); for (let g = 0; g < N; g++) for (let r = 0; r < 6; r++) f[g * 6 + r] = out[g * 6 + r] / (w[g] || 1); return f;
    },
  };
}

/** The stress that decides when a metal or plastic gives way (von Mises). */
export const mises = (s: ArrayLike<number>, o = 0) => { const a = s[o], b = s[o + 1], c = s[o + 2]; return Math.sqrt(Math.max(0, ((a - b) ** 2 + (b - c) ** 2 + (c - a) ** 2) / 2 + 3 * (s[o + 3] ** 2 + s[o + 4] ** 2 + s[o + 5] ** 2))); };
/** The strongest pull and the strongest squeeze at a point, whichever way they face. */
export function pullAndSqueeze(s: ArrayLike<number>, o = 0): [number, number] {
  const a = s[o], b = s[o + 1], c = s[o + 2], d = s[o + 3], e = s[o + 4], f = s[o + 5], m = (a + b + c) / 3, A = a - m, B = b - m, C = c - m, p = Math.sqrt((A * A + B * B + C * C + 2 * (d * d + e * e + f * f)) / 6); if (p < 1e-12) return [m, m];
  const r = (A * (B * C - e * e) - d * (d * C - e * f) + f * (d * e - B * f)) / (2 * p * p * p), t = Math.acos(Math.min(1, Math.max(-1, r))) / 3; return [m + 2 * p * Math.cos(t), m + 2 * p * Math.cos(t + 2 * Math.PI / 3)];
}

/** Grid lines through every line given, then cut so no gap is wider than `step`. Lines nearer than `near` become one. */
export function linesFor(marks: Array<[at: number, weight: number]>, step: number, near: number): Float64Array {
  const s = [...marks].sort((a, b) => a[0] - b[0]), kept: Array<[number, number]> = [];
  for (const [v, w] of s) { const last = kept[kept.length - 1]; if (last && v - last[0] < near) { if (w > last[1] && kept.length > 1) { last[0] = v; last[1] = w; } } else kept.push([v, w]); }
  const end = s[s.length - 1][0]; if (kept[kept.length - 1][0] !== end) kept[kept.length - 1][0] = end;
  const out = [kept[0][0]]; for (let i = 1; i < kept.length; i++) { const a = kept[i - 1][0], b = kept[i][0], n = Math.max(1, Math.round((b - a) / step + 0.2)); for (let k = 1; k <= n; k++) out.push(a + (b - a) * k / n); } return Float64Array.from(out);
}
/** Which gap of these lines holds v. */
export function slot(l: Float64Array, v: number): number { let a = 0, b = l.length - 2; while (a < b) { const m = (a + b + 1) >> 1; if (l[m] <= v) a = m; else b = m - 1; } return a; }
/** Finds, once, which corners each point leans on. Then reads any node values at all of them: `size` numbers a point, written `stride` apart from `o`. */
export function reader(s: Solver, points: ArrayLike<number>, per = 1): (v: ArrayLike<number>, size: number, out: Float32Array, o: number, stride: number, times: number) => void {
  const n = points.length / 3, who: number[] = [], share: number[] = [], start = new Int32Array(n + 1), seen = new Map<string, number>(), same = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) { const a = points[i * 3], b = points[i * 3 + 1], c = points[i * 3 + 2], k = `${a},${b},${c}`, h = seen.get(k); start[i] = who.length; if (h !== undefined) { same[i] = h; continue; } seen.set(k, i); for (const [g, w] of weights(s, a / per, b / per, c / per) ?? []) { who.push(g); share.push(w); } } start[n] = who.length;
  return (v, size, out, o, stride, times) => { for (let i = 0; i < n; i++) { const at = i * stride + o; if (same[i] >= 0) { const f = same[i] * stride + o; for (let r = 0; r < size; r++) out[at + r] = out[f + r]; continue; } for (let r = 0; r < size; r++) { let t = 0; for (let k = start[i]; k < start[i + 1]; k++) t += v[who[k] * size + r] * share[k]; out[at + r] = t * times; } } };
}
export function weights(s: Solver, px: number, py: number, pz: number): Array<[node: number, share: number]> | null {
  const { x, y, z } = s.solid.grid, i = slot(x, px), j = slot(y, py), k = slot(z, pz), X = x.length, XY = X * y.length, near = (reach: number) => { const c: Array<[number, number]> = []; let sum = 0;
    for (let c2 = Math.max(0, k - reach); c2 <= Math.min(z.length - 1, k + 1 + reach); c2++) for (let b = Math.max(0, j - reach); b <= Math.min(y.length - 1, j + 1 + reach); b++) for (let a = Math.max(0, i - reach); a <= Math.min(X - 1, i + 1 + reach); a++) {
      const g = s.nodeOf[c2 * XY + b * X + a]; if (g < 0) continue; const dx = Math.abs(px - x[a]) / (x[i + 1] - x[i]), dy = Math.abs(py - y[b]) / (y[j + 1] - y[j]), dz = Math.abs(pz - z[c2]) / (z[k + 1] - z[k]), w = reach ? 1 / (1e-3 + dx * dx + dy * dy + dz * dz) ** 2 : Math.max(0, 1 - dx) * Math.max(0, 1 - dy) * Math.max(0, 1 - dz); if (w > 1e-9) { c.push([g, w]); sum += w; } }
    return sum > 1e-6 ? c.map(([g, w]) => [g, w / sum] as [number, number]) : null; };
  return near(0) ?? near(1);
}

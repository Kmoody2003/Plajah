/**
 * headFit.ts — shape the head cage to a person's measured 3D face landmarks.
 *
 * The landmarks (scripts/avatar/turntableShape.py: depth measured from how the points move through a turntable) are
 * lined up with the head by a best-fit move, turn and scale, then the cage is bent so the bound vertices
 * (landmarkBinding.json) land on them. Between and beyond the landmarks the cage bends as smoothly as it can
 * (least change of curvature), so the forehead, jaw line and cheeks follow the face while the back of the skull and
 * the pinned neck cut stay where they are. The answer is a cage delta: a likeness shape that reaches every detail
 * level through `upsample`.
 *
 * Pure typed arrays, no three.js.
 */
import { weld } from './subdiv';
import type { HeadCage, HeadLevel } from './headMesh';

export interface LandmarkBinding { level: number; vertices: number; vertex: number[] }

export interface HeadFitResult {
  /** xyz per cage vertex */
  delta: Float32Array;
  /** the landmarks, moved into the head's space (metres) */
  target: Float32Array;
  /** root-mean-square distance, bound vertex to its landmark, millimetres */
  beforeMm: number;
  afterMm: number;
  scale: number;
  used: number;
  /** which landmark each used row is, and how far its vertex ended from it (mm) */
  landmark: number[];
  residualMm: Float32Array;
}

type M3 = number[][];
const mul = (a: M3, b: M3): M3 => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
const tr = (a: M3): M3 => [0, 1, 2].map((i) => [a[0][i], a[1][i], a[2][i]]);

/** Symmetric 3×3 eigen-decomposition (Jacobi). Columns of V are the vectors. */
function eigSym(a: M3): { val: number[]; V: M3 } {
  const A = a.map((r) => [...r]); let V: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 60; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(A[p][q]) < 1e-15) continue;
    const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), c = Math.cos(th), s = Math.sin(th);
    const G: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; G[p][p] = c; G[q][q] = c; G[p][q] = s; G[q][p] = -s;
    const B = mul(mul(tr(G), A), G); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] = B[i][j];
    V = mul(V, G);
  }
  return { val: [A[0][0], A[1][1], A[2][2]], V };
}

/** Best move, turn and scale taking `from` onto `to` (weighted): to ≈ s · R · from + t. */
export function similarity(from: ArrayLike<number>, to: ArrayLike<number>, w: ArrayLike<number>): { s: number; R: M3; t: number[] } {
  const n = w.length; let ws = 0; const cf = [0, 0, 0], ct = [0, 0, 0];
  for (let i = 0; i < n; i++) { ws += w[i]; for (let c = 0; c < 3; c++) { cf[c] += w[i] * from[i * 3 + c]; ct[c] += w[i] * to[i * 3 + c]; } }
  for (let c = 0; c < 3; c++) { cf[c] /= ws; ct[c] /= ws; }
  const H: M3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let varF = 0;
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const fa = from[i * 3 + a] - cf[a]; varF += w[i] * fa * fa;
    for (let b = 0; b < 3; b++) H[a][b] += w[i] * fa * (to[i * 3 + b] - ct[b]);
  }
  // R = (HᵀH)^(-1/2) Hᵀ … via the eigenvectors of HᵀH (H = U Σ Vᵀ → R = V Uᵀ)
  const { val, V } = eigSym(mul(tr(H), H));
  const sig = val.map((v) => Math.sqrt(Math.max(v, 1e-18)));
  const U: M3 = tr(tr(mul(H, V)).map((col, j) => col.map((x) => x / sig[j])));          // U = H V Σ⁻¹
  let R = mul(V, tr(U));
  const det = R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) + R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]);
  let trace = sig[0] + sig[1] + sig[2];
  if (det < 0) {                                           // a mirror: flip the weakest axis
    const k = sig.indexOf(Math.min(...sig)); const D: M3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; D[k][k] = -1;
    R = mul(mul(V, D), tr(U)); trace -= 2 * sig[k];
  }
  const s = trace / varF;
  const t = [0, 1, 2].map((a) => ct[a] - s * (R[a][0] * cf[0] + R[a][1] * cf[1] + R[a][2] * cf[2]));
  return { s, R, t };
}

/**
 * Bend the cage to the landmarks. `landmarks`: xyz × 478 in any scale (x to the person's image right, y up, z to the
 * camera). `weight`: per landmark confidence (0 skips it). `stiffness`: higher keeps the cage's own shape more.
 */
export function fitCageToLandmarks(cage: HeadCage, levels: HeadLevel[], binding: LandmarkBinding, landmarks: ArrayLike<number>, weight?: ArrayLike<number>,
  opts: { stiffness?: number; hold?: number; iterations?: number } = {}): HeadFitResult {
  const L = levels[binding.level], S = L.fromCage;
  if (!S || L.position.length / 3 !== binding.vertices) throw new Error('fitCageToLandmarks: the binding was made for a different head (rebuild landmarkBinding.json)');
  const ks: number[] = [];
  binding.vertex.forEach((v, k) => { if (v >= 0 && (weight ? weight[k] : 1) > 0.05) ks.push(k); });
  const m = ks.length, from = new Float32Array(m * 3), cur = new Float32Array(m * 3), w = new Float32Array(m);
  ks.forEach((k, i) => { for (let c = 0; c < 3; c++) { from[i * 3 + c] = landmarks[k * 3 + c]; cur[i * 3 + c] = L.position[binding.vertex[k] * 3 + c]; } w[i] = weight ? weight[k] : 1; });
  // the body faces +Z with its own left at +X; the landmarks' x runs to the image right = the person's left: same
  const { s, R, t } = similarity(from, cur, w);
  const target = new Float32Array(m * 3);
  for (let i = 0; i < m; i++) for (let a = 0; a < 3; a++) target[i * 3 + a] = s * (R[a][0] * from[i * 3] + R[a][1] * from[i * 3 + 1] + R[a][2] * from[i * 3 + 2]) + t[a];
  const rms = (a: Float32Array, b: Float32Array) => { let q = 0, ws = 0; for (let i = 0; i < m; i++) { q += w[i] * ((a[i * 3] - b[i * 3]) ** 2 + (a[i * 3 + 1] - b[i * 3 + 1]) ** 2 + (a[i * 3 + 2] - b[i * 3 + 2]) ** 2); ws += w[i]; } return Math.sqrt(q / ws) * 1000; };

  // unknowns: one offset per welded cage point
  const { point, count: np, rep } = weld(cage.position);
  const nbr: Array<Set<number>> = Array.from({ length: np }, () => new Set());
  for (let i = 0; i < cage.index.length; i += 3) {
    const a = point[cage.index[i]], b = point[cage.index[i + 1]], c = point[cage.index[i + 2]];
    if (a !== b) { nbr[a].add(b); nbr[b].add(a) } if (b !== c) { nbr[b].add(c); nbr[c].add(b) } if (c !== a) { nbr[c].add(a); nbr[a].add(c) }
  }
  const adj = nbr.map((sset) => [...sset]);
  const fixed = new Uint8Array(np); for (let i = 0; i < cage.pinned.length; i++) if (cage.pinned[i]) fixed[point[i]] = 1;
  const lap = (x: Float64Array, out: Float64Array) => { for (let p = 0; p < np; p++) { const a = adj[p]; let sum = 0; for (const q of a) sum += x[q]; out[p] = a.length ? x[p] - sum / a.length : 0; } };
  const lapT = (x: Float64Array, out: Float64Array) => { out.fill(0); for (let p = 0; p < np; p++) { const a = adj[p]; if (!a.length) continue; out[p] += x[p]; const v = x[p] / a.length; for (const q of a) out[q] -= v; } };
  // data rows: bound vertex k = Σ stencil weights × cage points
  const rows = ks.map((k) => { const r = binding.vertex[k], cols: number[] = [], ws: number[] = []; for (let j = S.ptr[r]; j < S.ptr[r + 1]; j++) { cols.push(point[S.col[j]]); ws.push(S.w[j]); } return { cols, ws }; });
  // hold: 0 on and around the landmarks, rising to 1 a few centimetres away — the skull, ears and neck keep their
  // shape until something measures them (silhouettes), instead of being swung about by the face's edge
  const hold = new Float64Array(np).fill(1);
  { const bp: number[] = []; for (const { cols, ws } of rows) { let best = 0; for (let j = 1; j < cols.length; j++) if (ws[j] > ws[best]) best = j; bp.push(rep[cols[best]]); }
    for (let p = 0; p < np; p++) { const i = rep[p] * 3; let dmin = Infinity; for (const q of bp) { const dd = (cage.position[i] - cage.position[q * 3]) ** 2 + (cage.position[i + 1] - cage.position[q * 3 + 1]) ** 2 + (cage.position[i + 2] - cage.position[q * 3 + 2]) ** 2; if (dd < dmin) dmin = dd; }
      const u = Math.min(1, Math.max(0, (Math.sqrt(dmin) - 0.012) / 0.04)); hold[p] = u * u * (3 - 2 * u); } }
  const mu = (opts.hold ?? 1) * 0.05;
  const lambda = (opts.stiffness ?? 1) * 0.02 * m / np, t1 = new Float64Array(np), t2 = new Float64Array(np);
  // A x = (Sᵀ W S + λ LᵀL) x on free points
  const A = (x: Float64Array, out: Float64Array) => {
    lap(x, t1); lapT(t1, t2);
    for (let p = 0; p < np; p++) out[p] = lambda * np * t2[p] / m + mu * hold[p] * x[p];
    for (let i = 0; i < m; i++) { const { cols, ws } = rows[i]; let v = 0; for (let j = 0; j < cols.length; j++) v += ws[j] * x[cols[j]]; v *= w[i]; for (let j = 0; j < cols.length; j++) out[cols[j]] += ws[j] * v; }
    for (let p = 0; p < np; p++) if (fixed[p]) out[p] = x[p];
  };
  const delta = new Float32Array(cage.position.length), iters = opts.iterations ?? 1500;
  const x = new Float64Array(np), r = new Float64Array(np), d = new Float64Array(np), Ad = new Float64Array(np);
  for (let axis = 0; axis < 3; axis++) {
    const b = new Float64Array(np);
    for (let i = 0; i < m; i++) { const { cols, ws } = rows[i], e = w[i] * (target[i * 3 + axis] - cur[i * 3 + axis]); for (let j = 0; j < cols.length; j++) b[cols[j]] += ws[j] * e; }
    for (let p = 0; p < np; p++) if (fixed[p]) b[p] = 0;
    x.fill(0); r.set(b); d.set(b);
    let rr = r.reduce((a, v) => a + v * v, 0); const stop = rr * 1e-14;
    for (let it = 0; it < iters && rr > stop; it++) {
      A(d, Ad);
      let dAd = 0; for (let p = 0; p < np; p++) dAd += d[p] * Ad[p];
      const alpha = rr / dAd; let rr2 = 0;
      for (let p = 0; p < np; p++) { x[p] += alpha * d[p]; r[p] -= alpha * Ad[p]; rr2 += r[p] * r[p]; }
      const beta = rr2 / rr; rr = rr2;
      for (let p = 0; p < np; p++) d[p] = r[p] + beta * d[p];
    }
    for (let i = 0; i < cage.position.length / 3; i++) delta[i * 3 + axis] = x[point[i]];
  }
  // where the bound vertices end up
  const after = new Float32Array(m * 3);
  ks.forEach((k, i) => { const rr2 = binding.vertex[k]; for (let a = 0; a < 3; a++) { let v = cur[i * 3 + a]; for (let j = S.ptr[rr2]; j < S.ptr[rr2 + 1]; j++) v += S.w[j] * delta[S.col[j] * 3 + a]; after[i * 3 + a] = v; } });
  const residualMm = new Float32Array(m);
  for (let i = 0; i < m; i++) residualMm[i] = Math.hypot(after[i * 3] - target[i * 3], after[i * 3 + 1] - target[i * 3 + 1], after[i * 3 + 2] - target[i * 3 + 2]) * 1000;
  return { delta, target, beforeMm: +rms(cur, target).toFixed(3), afterMm: +rms(after, target).toFixed(3), scale: s, used: m, landmark: ks, residualMm };
}

/**
 * The fit, run a few times: landmarks whose vertex cannot reach them without tearing the surface (a binding that
 * landed on the wrong side of an eyelid, a bad track) lose their say each round.
 */
export function fitCageRobust(cage: HeadCage, levels: HeadLevel[], binding: LandmarkBinding, landmarks: ArrayLike<number>, weight?: ArrayLike<number>,
  opts: { stiffness?: number; hold?: number; iterations?: number; rounds?: number } = {}): HeadFitResult & { dropped: number } {
  const w = Float32Array.from({ length: binding.vertex.length }, (_, k) => (weight ? weight[k] : 1));
  let fit = fitCageToLandmarks(cage, levels, binding, landmarks, w, opts);
  for (let r = 0; r < (opts.rounds ?? 3); r++) {
    const sorted = Float32Array.from(fit.residualMm).sort(), med = sorted[sorted.length >> 1] || 1e-3;
    fit.landmark.forEach((k, i) => { const e = fit.residualMm[i] / (med * 3); w[k] = (weight ? weight[k] : 1) / (1 + e ** 4); });
    fit = fitCageToLandmarks(cage, levels, binding, landmarks, w, opts);
  }
  return { ...fit, dropped: binding.vertex.filter((v, k) => v >= 0 && w[k] <= 0.05 && (weight ? weight[k] : 1) > 0.05).length };
}

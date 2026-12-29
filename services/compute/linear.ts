// Dense linear algebra for Compute. Column storage throughout.
import { jacobi } from '../mech/frame';
import { ComputeError } from './parse';
import { Mat, size, times } from './values';

export function lu(a: Mat): { f: Float64Array; p: number[]; sign: number; singular: boolean } {
  if (a.r !== a.c) throw new ComputeError(`This needs a square matrix, not ${size(a)}.`);
  const n = a.r, f = a.d.slice(), p = Array.from({ length: n }, (_, i) => i); let sign = 1, singular = false, top = 0; for (const x of f) top = Math.max(top, Math.abs(x));
  for (let k = 0; k < n; k++) { let m = k; for (let i = k + 1; i < n; i++) if (Math.abs(f[k * n + i]) > Math.abs(f[k * n + m])) m = i; if (Math.abs(f[k * n + m]) <= top * n * 2.2e-16) { singular = true; continue; } if (m !== k) { for (let j = 0; j < n; j++) [f[j * n + k], f[j * n + m]] = [f[j * n + m], f[j * n + k]]; [p[k], p[m]] = [p[m], p[k]]; sign = -sign; }
    for (let i = k + 1; i < n; i++) { const l = (f[k * n + i] /= f[k * n + k]); if (l) for (let j = k + 1; j < n; j++) f[j * n + i] -= l * f[j * n + k]; } }
  return { f, p, sign, singular };
}
export function det(a: Mat) { const { f, sign, singular } = lu(a); if (singular) return 0; let d = sign; for (let i = 0; i < a.r; i++) d *= f[i * a.r + i]; return d; }
/** a \ b: exact for square systems, least squares for tall ones. */
export function solve(a: Mat, b: Mat): Mat {
  if (a.n === 1) return b.map(x => x / a.d[0]); if (a.r !== b.r) throw new ComputeError(`The sizes don’t match: ${size(a)} and ${size(b)}. Both need the same number of rows.`);
  if (a.r < a.c) throw new ComputeError(`There are ${a.c} unknowns but only ${a.r} equations, so there is no single answer.`);
  if (a.r > a.c) return leastSquares(a, b);
  const { f, p, singular } = lu(a), n = a.r; if (singular) throw new ComputeError('This system has no single answer: some rows repeat the same information (the matrix is singular).');
  const o = new Mat(n, b.c); for (let q = 0; q < b.c; q++) { const x = o.d.subarray(q * n, q * n + n); for (let i = 0; i < n; i++) x[i] = b.d[q * n + p[i]]; for (let j = 0; j < n; j++) for (let i = j + 1; i < n; i++) x[i] -= f[j * n + i] * x[j]; for (let j = n - 1; j >= 0; j--) { x[j] /= f[j * n + j]; for (let i = 0; i < j; i++) x[i] -= f[j * n + i] * x[j]; } } return o;
}
function leastSquares(a0: Mat, b0: Mat): Mat { // Householder QR
  const m = a0.r, n = a0.c, a = a0.d.slice(), b = b0.d.slice(); let top = 0;
  for (let k = 0; k < n; k++) { let s = 0; for (let i = k; i < m; i++) s += a[k * m + i] ** 2; s = Math.sqrt(s); top = Math.max(top, s); if (s <= top * m * 2.2e-16) throw new ComputeError('Some columns repeat the same information, so there is no single best fit.'); const al = a[k * m + k] > 0 ? -s : s, v = a.slice(k * m + k, k * m + m); v[0] -= al; let vv = 0; for (const x of v) vv += x * x;
    const hit = (d: Float64Array, j: number) => { let t = 0; for (let i = k; i < m; i++) t += v[i - k] * d[j * m + i]; t = 2 * t / vv; for (let i = k; i < m; i++) d[j * m + i] -= t * v[i - k]; }; for (let j = k; j < n; j++) hit(a, j); for (let j = 0; j < b0.c; j++) hit(b, j); }
  const o = new Mat(n, b0.c); for (let q = 0; q < b0.c; q++) for (let i = n - 1; i >= 0; i--) { let v = b[q * m + i]; for (let j = i + 1; j < n; j++) v -= a[j * m + i] * o.d[q * n + j]; o.d[q * n + i] = v / a[i * m + i]; } return o;
}
export const eye = (n: number, c = n) => { const m = new Mat(n, c); for (let i = 0; i < Math.min(n, c); i++) m.d[i * n + i] = 1; return m; };
export const inv = (a: Mat) => solve(a, eye(a.r));
export const symmetric = (a: Mat) => { if (a.r !== a.c) throw new ComputeError(`This needs a square matrix, not ${size(a)}.`); let top = 0; for (const x of a.d) top = Math.max(top, Math.abs(x)); for (let i = 0; i < a.r; i++) for (let j = 0; j < i; j++) if (Math.abs(a.at(i, j) - a.at(j, i)) > 1e-12 * top) return false; return true; };
export function eigSym(a: Mat): { values: Mat; vectors: Mat } { const n = a.r, { values, vectors } = jacobi(a.d, n), o = [...values.keys()].sort((x, y) => values[x] - values[y]), V = new Mat(n, n); o.forEach((s, k) => { let big = 0; for (let i = 0; i < n; i++) if (Math.abs(vectors[i * n + s]) > Math.abs(big) + 1e-12) big = vectors[i * n + s]; for (let i = 0; i < n; i++) V.d[k * n + i] = vectors[i * n + s] * (big < 0 ? -1 : 1); }); return { values: Mat.col(o.map(i => values[i])), vectors: V }; }
/** Singular values, largest first. */
export const singular = (a: Mat) => { const w = a.r >= a.c ? times(a.t(), a) : times(a, a.t()); return Mat.col([...eigSym(w).values.d].reverse().map(x => Math.sqrt(Math.max(0, x)))); };
/** Eigenvalues of any square matrix, real and imaginary parts: shifted QR in complex arithmetic. */
export function eigAny(a: Mat): { re: number[]; im: number[] } {
  const n0 = a.r; if (a.c !== n0) throw new ComputeError(`This needs a square matrix, not ${size(a)}.`); if (n0 > 200) throw new ComputeError('That matrix is too large for eigenvalues here. The limit is 200 by 200.');
  const R = Array.from({ length: n0 }, (_, i) => Array.from({ length: n0 }, (_, j) => a.at(i, j))), I = R.map(r => r.map(() => 0)), re: number[] = new Array(n0), im: number[] = new Array(n0); let scale = 0; for (const x of a.d) scale = Math.max(scale, Math.abs(x));
  for (let k = 0; k < n0 - 2; k++) for (let i = n0 - 1; i > k + 1; i--) { const x = R[i - 1][k], y = R[i][k]; if (!y) continue; const h = Math.hypot(x, y), c = x / h, s = y / h; for (let j = 0; j < n0; j++) { const u = R[i - 1][j], v = R[i][j]; R[i - 1][j] = c * u + s * v; R[i][j] = c * v - s * u; } for (let j = 0; j < n0; j++) { const u = R[j][i - 1], v = R[j][i]; R[j][i - 1] = c * u + s * v; R[j][i] = c * v - s * u; } }
  let n = n0, it = 0;
  while (n > 0) {
    if (n === 1 || Math.hypot(R[n - 1][n - 2], I[n - 1][n - 2]) <= 2.2e-16 * (Math.hypot(R[n - 1][n - 1], I[n - 1][n - 1]) + Math.hypot(R[n - 2][n - 2], I[n - 2][n - 2]) + scale * 1e-3)) { re[n - 1] = R[n - 1][n - 1]; im[n - 1] = I[n - 1][n - 1]; n--; it = 0; continue; }
    if (++it > 300) throw new ComputeError('The eigenvalues did not settle. Check the matrix for very large or missing numbers.');
    // Wilkinson shift: the eigenvalue of the last 2×2 closest to its corner.
    const p = n - 2, q = n - 1, hr = (R[p][p] - R[q][q]) / 2, hi = (I[p][p] - I[q][q]) / 2, br = R[p][q] * R[q][p] - I[p][q] * I[q][p], bi = R[p][q] * I[q][p] + I[p][q] * R[q][p];
    const xr = hr * hr - hi * hi + br, xi = 2 * hr * hi + bi, m = Math.hypot(xr, xi); let sr = Math.sqrt((m + xr) / 2), si = Math.sqrt(Math.max(0, (m - xr) / 2)) * (xi < 0 ? -1 : 1); if (hr * sr + hi * si < 0) { sr = -sr; si = -si; }
    const dr = hr + sr, di = hi + si, dd = dr * dr + di * di; let mr = R[q][q], mi = I[q][q]; if (dd > 0) { mr -= (br * dr + bi * di) / dd; mi -= (bi * dr - br * di) / dd; } if (it % 11 === 10) { mr += scale * 0.7; mi += scale * 0.3; }
    for (let i = 0; i < n; i++) { R[i][i] -= mr; I[i][i] -= mi; }
    const rot: [number, number, number, number][] = [];
    for (let k = 0; k < n - 1; k++) { const ar = R[k][k], ai = I[k][k], b1 = R[k + 1][k], b2 = I[k + 1][k], h = Math.hypot(ar, ai, b1, b2) || 1, cr = ar / h, ci = ai / h, s1 = b1 / h, s2 = b2 / h; rot.push([cr, ci, s1, s2]);
      for (let j = k; j < n; j++) { const u = R[k][j], ui = I[k][j], v = R[k + 1][j], vi = I[k + 1][j]; R[k][j] = cr * u + ci * ui + s1 * v + s2 * vi; I[k][j] = cr * ui - ci * u + s1 * vi - s2 * v; R[k + 1][j] = cr * v - ci * vi - (s1 * u - s2 * ui); I[k + 1][j] = cr * vi + ci * v - (s1 * ui + s2 * u); } }
    rot.forEach(([cr, ci, s1, s2], k) => { for (let i = 0; i <= Math.min(n - 1, k + 1); i++) { const u = R[i][k], ui = I[i][k], v = R[i][k + 1], vi = I[i][k + 1]; R[i][k] = u * cr - ui * ci + v * s1 - vi * s2; I[i][k] = u * ci + ui * cr + v * s2 + vi * s1; R[i][k + 1] = v * cr + vi * ci - (u * s1 + ui * s2); I[i][k + 1] = vi * cr - v * ci - (ui * s1 - u * s2); } });
    for (let i = 0; i < n; i++) { R[i][i] += mr; I[i][i] += mi; }
  }
  const big = Math.max(1e-300, ...re.map((x, i) => Math.hypot(x, im[i]))), o = [...re.keys()].sort((x, y) => re[x] - re[y] || im[x] - im[y]); return { re: o.map(i => re[i]), im: o.map(i => (Math.abs(im[i]) < 1e-9 * big ? 0 : im[i])) };
}

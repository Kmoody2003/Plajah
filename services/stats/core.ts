// Shared pieces for the guided statistics: distributions, small matrices and checks. Everything here is tested against R.
import { chisqCdf, fCdf, gammaln, mean, normCdf, normSInv, regIncBeta, sorted, sum, tCdf, tInv, varS } from '../tela/sheet/functions/statcore';
export { mean, median, sum, sorted, varS, normCdf, normSInv, tInv, fInv, chisqInv, correl } from '../tela/sheet/functions/statcore';
/** A problem the person can fix, in plain words. */
export class StatsError extends Error {}
export const need = (ok: unknown, why: string): void => { if (!ok) throw new StatsError(why); };
export const sd = (a: number[]) => Math.sqrt(varS(a));
export const clamp1 = (p: number) => Math.min(1, Math.max(0, p));
export const pT = (t: number, df: number) => clamp1(regIncBeta(df / (df + t * t), df / 2, 0.5));
export const pF = (f: number, a: number, b: number) => (f <= 0 ? 1 : f === Infinity ? 0 : clamp1(regIncBeta(b / (b + a * f), b / 2, a / 2)));
export const pChi = (x: number, k: number) => clamp1(x <= 0 ? 1 : 1 - chisqCdf(x, k));
export const pNorm2 = (z: number) => clamp1(2 * normCdf(-Math.abs(z)));
export { tCdf, fCdf };

/** Ranks with ties shared, and the size of each tie. */
export function ranks(a: number[]): { r: number[]; ties: number[] } {
  const o = a.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]), r = new Array<number>(a.length), ties: number[] = [];
  for (let i = 0; i < o.length;) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2 + 1; if (j > i) ties.push(j - i + 1); i = j + 1; } return { r, ties };
}
/** Holm's correction, kept in the order given. */
export function holm(p: number[]): number[] { const o = p.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]), out = new Array<number>(p.length); let top = 0; o.forEach(([v, i], k) => { top = Math.max(top, Math.min(1, v * (p.length - k))); out[i] = top; }); return out; }

/** Solves A x = b and returns the inverse too. Null when the columns say the same thing twice. */
export function invert(A: number[][]): number[][] | null {
  const n = A.length, d = A.map((r, i) => Math.sqrt(Math.abs(r[i])) || 1), M = A.map((r, i) => [...r.map((v, j) => v / d[i] / d[j]), ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (!(Math.abs(M[p][c]) > 1e-13)) return null; [M[c], M[p]] = [M[p], M[c]]; const v = M[c][c]; for (let j = 0; j < 2 * n; j++) M[c][j] /= v; for (let r = 0; r < n; r++) if (r !== c && M[r][c]) { const f = M[r][c]; for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; } }
  return M.map((r, i) => r.slice(n).map((v, j) => v / d[i] / d[j]));
}
export const times = (A: number[][], x: number[]) => A.map(r => r.reduce((s, v, i) => s + v * x[i], 0));
export const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);

/** What is left over after fitting y by the columns of X. Dependent columns are dropped. */
export function leastSquares(X: number[][], y: number[]): { sse: number; rank: number; fitted: number[] } {
  // Gram-Schmidt twice, which stays accurate when columns nearly agree.
  const n = y.length, Q: number[][] = []; for (let j = 0; j < X[0].length; j++) { let v = X.map(r => r[j]); const size = Math.sqrt(dot(v, v)); for (let k = 0; k < 2; k++) for (const q of Q) { const c = dot(q, v); v = v.map((x, i) => x - c * q[i]); } const s = Math.sqrt(dot(v, v)); if (s > 1e-9 * Math.max(size, 1e-300)) Q.push(v.map(x => x / s)); }
  const fitted = new Array<number>(n).fill(0); let r = [...y]; for (const q of Q) { const c = dot(q, r); r = r.map((x, i) => x - c * q[i]); for (let i = 0; i < n; i++) fitted[i] += c * q[i]; } return { sse: dot(r, r), rank: Q.length, fitted };
}

const GL: [number, number][] = [[0.0243502926634244, 0.0486909570091397], [0.0729931217877990, 0.0485754674415034], [0.1214628192961206, 0.0483447622348030], [0.1696444204239928, 0.0479993885964583], [0.2174236437400071, 0.0475401657148303], [0.2646871622087674, 0.0469681828162100], [0.3113228719902110, 0.0462847965813144], [0.3572201583376681, 0.0454916279274181], [0.4022701579639916, 0.0445905581637566], [0.4463660172534641, 0.0435837245293235], [0.4894031457070530, 0.0424735151236536], [0.5312794640198946, 0.0412625632426235], [0.5718956462026340, 0.0399537411327203], [0.6111553551723933, 0.0385501531786156], [0.6489654712546573, 0.0370551285402400], [0.6852363130542333, 0.0354722132568824], [0.7198818501716109, 0.0338051618371416], [0.7528199072605319, 0.0320579283548516], [0.7839723589433414, 0.0302346570724025], [0.8132653151227975, 0.0283396726142595], [0.8406292962525803, 0.0263774697150547], [0.8659993981540928, 0.0243527025687109], [0.8893154459951141, 0.0222701738083833], [0.9105221370785028, 0.0201348231535302], [0.9295691721319396, 0.0179517157756973], [0.9464113748584028, 0.0157260304760247], [0.9610087996520538, 0.0134630478967186], [0.9733268277899110, 0.0111681394601311], [0.9833362538846260, 0.0088467598263639], [0.9910133714767443, 0.0065044579689784], [0.9963401167719553, 0.0041470332605625], [0.9993050417357722, 0.0017832807216964]];
export const integral = (f: (x: number) => number, a: number, b: number) => { const m = (a + b) / 2, h = (b - a) / 2; let s = 0; for (const [x, w] of GL) s += w * (f(m + h * x) + f(m - h * x)); return s * h; };
/** Chance that the range of k means is at least q standard errors (Tukey's studentized range). */
export function pTukey(q: number, k: number, df: number): number {
  if (!(q > 0)) return 1;
  const range = (w: number) => { const f = (z: number) => Math.exp(-z * z / 2) * (normCdf(z) - normCdf(z - w)) ** (k - 1); let s = 0; const lo = -8, hi = 8 + Math.min(w, 8); for (let i = 0; i < 4; i++) s += integral(f, lo + (hi - lo) * i / 4, lo + (hi - lo) * (i + 1) / 4); return Math.min(1, k * s / Math.sqrt(2 * Math.PI)); };
  if (df > 25000) return clamp1(1 - range(q));
  const c = Math.log(2) + df / 2 * Math.log(df / 2) - gammaln(df / 2), wide = Math.min(8 / Math.sqrt(2 * df), 6), lo = Math.max(0, 1 - wide * 1.2), hi = 1 + wide * (df < 5 ? 2.5 : 1.3); let s = 0; const parts = 4;
  for (let i = 0; i < parts; i++) s += integral(x => (x <= 0 ? 0 : Math.exp(c + (df - 1) * Math.log(x) - df * x * x / 2) * (1 - range(q * x))), lo + (hi - lo) * i / parts, lo + (hi - lo) * (i + 1) / parts); return clamp1(s);
}
export function qTukey(p: number, k: number, df: number): number { // regula falsi (Illinois) on the log of the chance: about ten steps
  const f = (q: number) => Math.log(Math.max(pTukey(q, k, df), 1e-300)) - Math.log(p); let a = 1, b = 5, fa = f(a), fb = f(b); while (fb > 0 && b < 1e4) { a = b; fa = fb; b *= 2; fb = f(b); }
  for (let i = 0; i < 60 && Math.abs(b - a) > 1e-9 * b; i++) { const c = (a * fb - b * fa) / (fb - fa), fc = f(c); if (Math.abs(fc) < 1e-10) return c; if (fc * fb < 0) { a = b; fa = fb; } else fa /= 2; b = c; fb = fc; } return b; }

/** Shapiro-Wilk: do these look like they came from a bell curve? (Royston 1995) */
export function shapiro(a: number[]): { w: number; p: number } | null {
  const n = a.length, x = sorted(a); if (n < 3 || n > 5000 || x[0] === x[n - 1]) return null; const m = x.map((_, i) => normSInv((i + 1 - 0.375) / (n + 0.25))), mm = dot(m, m), u = 1 / Math.sqrt(n), w = new Array<number>(n).fill(0), poly = (c: number[], t: number) => c.reduceRight((s, v) => s * t + v, 0);
  if (n === 3) { w[2] = Math.SQRT1_2; w[0] = -w[2]; } else {
    const an = poly([m[n - 1] / Math.sqrt(mm), 0.221157, -0.147981, -2.07119, 4.434685, -2.706056], u); if (n > 5) { const an1 = poly([m[n - 2] / Math.sqrt(mm), 0.042981, -0.293762, -1.752461, 5.682633, -3.582633], u), phi = (mm - 2 * m[n - 1] ** 2 - 2 * m[n - 2] ** 2) / (1 - 2 * an ** 2 - 2 * an1 ** 2); for (let i = 2; i < n - 2; i++) w[i] = m[i] / Math.sqrt(phi); w[n - 1] = an; w[n - 2] = an1; w[0] = -an; w[1] = -an1; }
    else { const phi = (mm - 2 * m[n - 1] ** 2) / (1 - 2 * an ** 2); for (let i = 1; i < n - 1; i++) w[i] = m[i] / Math.sqrt(phi); w[n - 1] = an; w[0] = -an; } }
  const avg = mean(x), W = Math.min(1, dot(w, x) ** 2 / x.reduce((s, v) => s + (v - avg) ** 2, 0)); if (n === 3) return { w: W, p: clamp1(6 / Math.PI * (Math.asin(Math.sqrt(W)) - Math.asin(Math.sqrt(0.75)))) };
  const y = Math.log(1 - W), l = Math.log(n); let z: number; if (n <= 11) { const g = poly([-2.273, 0.459], n); if (y >= g) return { w: W, p: 1e-99 }; z = (-Math.log(g - y) - poly([0.544, -0.39978, 0.025054, -6.714e-4], n)) / Math.exp(poly([1.3822, -0.77857, 0.062767, -0.0020322], n)); } else z = (y - poly([-1.5861, -0.31082, -0.083751, 0.0038915], l)) / Math.exp(poly([-0.4803, -0.082676, 0.0030302], l));
  return { w: W, p: clamp1(normCdf(-z)) };
}
/** Brown-Forsythe: do the groups spread by about the same amount? */
export function evenSpread(groups: number[][]): { f: number; p: number } | null {
  const z = groups.map(g => { const s = sorted(g), n = s.length, m = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; return g.map(v => Math.abs(v - m)); }), all = z.flat(), N = all.length, k = z.length, g = mean(all), between = sum(z.map(a => a.length * (mean(a) - g) ** 2)) / (k - 1), within = sum(z.map(a => { const m = mean(a); return sum(a.map(v => (v - m) ** 2)); })) / (N - k); if (!(within > 0)) return null; const f = between / within; return { f, p: pF(f, k - 1, N - k) };
}
/** Too few or too many changes of side means the curve misses a pattern. */
export function runsTest(res: number[]): number {
  const s = res.filter(r => r !== 0).map(r => r > 0), a = s.filter(Boolean).length, b = s.length - a; if (!a || !b) return 1; let r = 1; for (let i = 1; i < s.length; i++) if (s[i] !== s[i - 1]) r++;
  const n = a + b; if (n > 40) { const m = 1 + 2 * a * b / n, v = (m - 1) * (m - 2) / (n - 1); return clamp1(normCdf((r + 0.5 - m) / Math.sqrt(v))); }
  const C = (n_: number, k: number) => (k < 0 || k > n_ ? 0 : Math.exp(gammaln(n_ + 1) - gammaln(k + 1) - gammaln(n_ - k + 1))), all = C(n, a); let p = 0; for (let k = 2; k <= r; k++) p += k % 2 ? (C(a - 1, (k - 1) / 2) * C(b - 1, (k - 3) / 2) + C(a - 1, (k - 3) / 2) * C(b - 1, (k - 1) / 2)) / all : 2 * C(a - 1, k / 2 - 1) * C(b - 1, k / 2 - 1) / all; return clamp1(p);
}

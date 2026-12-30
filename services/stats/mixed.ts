// Linear mixed models: the same subjects measured again and again, with gaps and uneven numbers allowed.
// Fitted by REML, with Satterthwaite's degrees of freedom. Checked against lme4 2.0.6 and lmerTest 3.2.1 in R.
import { StatsError, dot, invert, mean, need, pF, pT, sum, tInv } from './core';

/** A part of the model: a number (one column) or a category (a column for each kind after the first). */
export interface Effect { name: string; /** a number for each row, or a word */ values: (number | string)[]; kinds?: string[] }
export interface MixedInput { y: number[]; subject: string[]; effects: Effect[]; /** effects that may change each other */ cross?: [number, number]; /** a numeric effect whose size may differ from subject to subject */ slope?: number }
export interface Part { name: string; value: number; se: number; df: number; t: number; p: number; low: number; high: number }
export interface Whole { name: string; f: number; df1: number; df2: number; p: number }
export interface Mixed {
  parts: Part[]; /** each effect as a whole, the other effects held even (type III) */ wholes: Whole[]; n: number; subjects: number;
  /** SDs: between subjects' starting points, between their slopes, and what is left */ start: number; slope: number | null; corr: number | null; left: number; /** share of the spread that is between subjects, at the average of the slope column */ icc: number; reml: number;
  /** the spread between subjects, or between slopes, came out as nothing, or the two can't be told apart */ singular: boolean;
  fitted: number[]; res: number[]; /** each subject's own line, as steps away from the average */ own: Map<string, [number, number]>;
  /** the average at one setting of the effects, with its 95% range */ at: (set: (number | string | null)[]) => { value: number; low: number; high: number };
}

type M = number[][];
const zeros = (n: number, m = n): M => Array.from({ length: n }, () => new Array<number>(m).fill(0)), quad = (V: M, a: number[], b = a) => { let s = 0; for (let i = 0; i < a.length; i++) if (a[i]) for (let j = 0; j < b.length; j++) s += a[i] * V[i][j] * b[j]; return s; };
/** Eigenvalues and vectors (in columns) of a small symmetric matrix, by Jacobi's turns. */
export function eigen(A: M): { d: number[]; V: M } {
  const n = A.length, a = A.map(r => [...r]), V = zeros(n); for (let i = 0; i < n; i++) V[i][i] = 1;
  for (let go = 0; go < 60; go++) { let off = 0, all = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { all += a[i][j] ** 2; if (i !== j) off += a[i][j] ** 2; } if (off <= 1e-28 * all) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (!a[p][q]) continue; const h = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (h >= 0 ? 1 : -1) / (Math.abs(h) + Math.sqrt(h * h + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c; for (let k = 0; k < n; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; } for (let k = 0; k < n; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; const v = V[k][p], w = V[k][q]; V[k][p] = c * v - s * w; V[k][q] = s * v + c * w; } } }
  return { d: a.map((r, i) => r[i]), V };
}
/** Finds the lowest point by walking a small shape downhill (Nelder and Mead), restarted until it stops improving. */
function lowest(f: (x: number[]) => number, start: number[]): { x: number[]; v: number } {
  const n = start.length; let best = { x: start, v: f(start) };
  for (let round = 0; round < 12; round++) {
    const pts = [best, ...start.map((_, i) => { const x = [...best.x]; x[i] += round % 2 ? -0.05 * Math.max(0.2, Math.abs(x[i])) : 0.3 * Math.max(0.3, Math.abs(x[i])); return { x, v: f(x) }; })], was = best.v;
    for (let it = 0; it < 400 * n; it++) {
      pts.sort((a, b) => a.v - b.v); const wide = Math.max(...pts.slice(1).flatMap(p => p.x.map((v, i) => Math.abs(v - pts[0].x[i])))); if (wide < 1e-9 || (wide < 1e-5 && pts[n].v - pts[0].v < 1e-13 * Math.abs(pts[0].v))) break;
      const mid = start.map((_, i) => mean(pts.slice(0, n).map(p => p.x[i]))), go = (k: number) => { const x = mid.map((v, i) => v + k * (v - pts[n].x[i])); return { x, v: f(x) }; }, r = go(1);
      if (r.v < pts[0].v) { const e = go(2); pts[n] = e.v < r.v ? e : r; } else if (r.v < pts[n - 1].v) pts[n] = r; else { const c = go(r.v < pts[n].v ? 0.5 : -0.5); if (c.v < Math.min(r.v, pts[n].v)) pts[n] = c; else for (let i = 1; i <= n; i++) { const x = pts[i].x.map((v, j) => (v + pts[0].x[j]) / 2); pts[i] = { x, v: f(x) }; } }
    }
    pts.sort((a, b) => a.v - b.v); best = pts[0]; if (round && was - best.v < 1e-10 * (1 + Math.abs(best.v))) break;
  }
  return best;
}

/** The columns one effect adds. Categories use a gap from the first kind, or, for tests of a whole effect, steps that add up to nothing. */
const spread = (e: Effect, v: number | string | null, even: boolean): number[] => { if (!e.kinds) return [v === null ? mean(e.values as number[]) : Number(v)]; const k = e.kinds.length; if (v === null) return Array.from({ length: k - 1 }, () => (even ? 0 : 1 / k)); const at = e.kinds.indexOf(String(v)); return Array.from({ length: k - 1 }, (_, j) => (at === (even ? j : j + 1) ? 1 : even && at === k - 1 ? -1 : 0)); };
const line = (o: MixedInput, row: (number | string | null)[], even = false): number[] => { const c = o.effects.map((e, i) => spread(e, row[i], even)); return [1, ...c.flat(), ...(o.cross ? c[o.cross[0]].flatMap(a => c[o.cross![1]].map(b => a * b)) : [])]; };
const labels = (e: Effect) => (e.kinds ? e.kinds.slice(1).map(k => `${e.name}: ${k} against ${e.kinds![0]}`) : [e.name]);

export function mixed(o: MixedInput): Mixed {
  const n = o.y.length, ids = [...new Set(o.subject)], m = ids.length, rowsOf = ids.map(() => [] as number[]), place = new Map(ids.map((s, i) => [s, i])); o.subject.forEach((s, i) => rowsOf[place.get(s)!].push(i));
  need(m >= 2, 'This needs at least two subjects.'); need(n > m, 'Every subject was measured only once. This is for subjects measured more than once: compare groups instead.');
  for (const e of o.effects) need(e.kinds ? e.kinds.length > 1 : new Set(e.values).size > 1, `“${e.name}” is the same in every row, so its effect can’t be worked out.`);
  const names = ['Start', ...o.effects.flatMap(labels), ...(o.cross ? labels(o.effects[o.cross[0]]).flatMap(a => labels(o.effects[o.cross![1]]).map(b => `${a} × ${b}`)) : [])], X = o.y.map((_, i) => line(o, o.effects.map(e => e.values[i]))), p = X[0].length;
  need(n > p + 1, `There are ${n} measurements for ${p} numbers to find. Add more, or study fewer things.`);
  // Swap the columns for ones at right angles, so very different units cause no trouble. X = Q R.
  const cols: number[][] = [], R = zeros(p); for (let j = 0; j < p; j++) { let v = X.map(r => r[j]); const size = Math.sqrt(dot(v, v)); for (let k = 0; k < 2; k++) cols.forEach((q, i) => { const c = dot(q, v); R[i][j] += c; v = v.map((x, h) => x - c * q[h]); }); const s = Math.sqrt(dot(v, v)); need(s > 1e-8 * size, `“${names[j]}” can’t be told apart from the other effects: either they say the same thing, or no subject has that combination. Leave one out.`); R[j][j] = s; cols.push(v.map(x => x / s)); }
  const back = zeros(p); for (let j = 0; j < p; j++) for (let i = j; i >= 0; i--) { let s = i === j ? 1 : 0; for (let k = i + 1; k <= j; k++) s -= R[i][k] * back[k][j]; back[i][j] = s / R[i][i]; } const bend = 2 * sum(R.map((r, i) => Math.log(r[i])));
  const sx = o.slope === undefined ? null : o.effects[o.slope].values as number[], q = sx ? 2 : 1, cx = sx ? mean(sx) : 0, wx = sx ? Math.sqrt(mean(sx.map(v => (v - cx) ** 2))) : 1, z = sx?.map(v => (v - cx) / wx);
  if (sx) { need(rowsOf.some(r => new Set(r.map(i => sx[i])).size > 1), `No subject has more than one value of “${o.effects[o.slope!].name}”, so each can’t have its own slope.`); need(n > 2 * m, 'There are too few measurements for every subject to have its own slope. Turn that off, or measure each one more often.'); }
  const mid0 = mean(o.y), unit = Math.sqrt(sum(o.y.map(v => (v - mid0) ** 2)) / (n - 1)); need(unit > 0, 'Every measurement is the same, so there is nothing to compare.'); const y = o.y.map(v => v / unit);
  // Everything the fit needs, added up once for each subject.
  const S = rowsOf.map(r => { const zz = zeros(q), zx = zeros(q, p), zy = new Array<number>(q).fill(0); for (const i of r) { const zi = z ? [1, z[i]] : [1]; for (let a = 0; a < q; a++) { for (let b = 0; b < q; b++) zz[a][b] += zi[a] * zi[b]; for (let j = 0; j < p; j++) zx[a][j] += zi[a] * cols[j][i]; zy[a] += zi[a] * y[i]; } } return { zz, zx, zy }; });
  // Subjects measured at the same moments share their matrices, so their cross-products are added together first. y rides along as the last column.
  const P = p + 1, alike = new Map<string, number>(), same: { zz: M; count: number; w: Float64Array[] }[] = [], sort = S.map(s => { const key = s.zz.flat().map(v => Math.round(v * 1e9)).join(), at = alike.get(key) ?? same.push({ zz: s.zz, count: 0, w: Array.from({ length: q * q }, () => new Float64Array(P * P)) }) - 1; alike.set(key, at); const g = same[at], row = s.zx.map((r, a) => [...r, s.zy[a]]); g.count++; for (let a = 0; a < q; a++) for (let b = 0; b < q; b++) { const w = g.w[a * q + b]; for (let i = 0; i < P; i++) for (let j = 0; j < P; j++) w[i * P + j] += row[a][i] * row[b][j]; } return at; });
  const qy = cols.map(c => dot(c, y)), yy = dot(y, y);
  /** The fit for one shape of the spread between subjects, in units of the leftover SD. T is its lower triangle. */
  const solve = (th: number[]) => {
    const T = q === 1 ? [[th[0]]] : [[th[0], 0], [th[1], th[2]]], F = new Float64Array(P * P); let ldet = 0; for (let i = 0; i < p; i++) { F[i * P + i] = 1; F[i * P + p] = qy[i]; } F[P * P - 1] = yy; const cores: number[][] = [];
    for (const { zz, count, w } of same) { // V⁻¹ = I − Z K Z', with K = T (I + T'Z'Z T)⁻¹ T'
      let K: number[]; if (q === 1) { const c = 1 + th[0] ** 2 * zz[0][0]; ldet += count * Math.log(c); K = [th[0] ** 2 / c]; }
      else { const [t, u, v] = th, za = zz[0][0], zb = zz[0][1], zc = zz[1][1], a = 1 + t * t * za + 2 * t * u * zb + u * u * zc, b = v * (t * zb + u * zc), d = 1 + v * v * zc, det = a * d - b * b; ldet += count * Math.log(det); const k01 = (t * u * d - t * v * b) / det; K = [t * t * d / det, k01, k01, (u * u * d - 2 * u * v * b + v * v * a) / det]; }
      cores.push(K); K.forEach((k, a) => { if (k) { const W = w[a]; for (let i = 0; i < F.length; i++) F[i] -= k * W[i]; } }); }
    const XX = Array.from({ length: p }, (_, i) => Array.from(F.subarray(i * P, i * P + p))), xy = qy.map((_, i) => F[i * P + p]), ss = F[P * P - 1];
    const C = invert(XX); if (!C) return null; const g = C.map(r => dot(r, xy)), rss = ss - dot(g, xy), L = zeros(p); let lx = 0; for (let i = 0; i < p; i++) for (let j = 0; j <= i; j++) { let s = XX[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; if (i === j) { if (!(s > 0)) return null; L[i][i] = Math.sqrt(s); lx += Math.log(s); } else L[i][j] = s / L[j][j]; }
    return { C, g, rss: Math.max(rss, 1e-14 * yy), logs: ldet + lx + bend, cores, T };
  };
  const nu = n - p, cost = (th: number[]) => { const s = solve(th); return s ? s.logs + nu * (1 + Math.log(2 * Math.PI * s.rss / nu)) : 1e300; };
  const tries = (q === 1 ? [[1], [0.1], [5]] : [[1, 0, 0.5], [0.2, 0, 0.1], [4, 0, 2]]).map(s => lowest(cost, s)), best = tries.reduce((a, b) => (b.v < a.v ? b : a)), th = best.x.map(v => (Math.abs(v) < 1e-5 ? 0 : v)); if (cost(th) > best.v + 1e-6) best.x.forEach((v, i) => { th[i] = v; });
  const fit = solve(th)!, s2 = fit.rss / nu; need(fit && s2 > 1e-12, 'The effects explain every value exactly, so there is no scatter left to judge by. Check the columns.');
  // Satterthwaite: how sure we are of each spread, and how much each answer leans on them.
  const w0 = [...th, Math.sqrt(s2)], full = (w: number[]) => { const s = solve(w.slice(0, -1)); return s ? s.logs + s.rss / w.at(-1)! ** 2 + nu * Math.log(2 * Math.PI * w.at(-1)! ** 2) : NaN; }, cov = (w: number[]) => { const s = solve(w.slice(0, -1))!; return s.C.map(r => r.map(v => v * w.at(-1)! ** 2)); };
  const k = w0.length, hs = w0.map(v => 2e-3 * Math.max(Math.abs(v), 0.05)), move = (...a: [number, number][]) => { const w = [...w0]; for (const [i, d] of a) w[i] += d * hs[i]; return w; }, mid = full(w0), H = zeros(k);
  for (let i = 0; i < k; i++) { H[i][i] = (-full(move([i, 2])) + 16 * full(move([i, 1])) - 30 * mid + 16 * full(move([i, -1])) - full(move([i, -2]))) / (12 * hs[i] ** 2); for (let j = 0; j < i; j++) { const c = (d: number) => (full(move([i, d], [j, d])) - full(move([i, d], [j, -d])) - full(move([i, -d], [j, d])) + full(move([i, -d], [j, -d]))) / (4 * d * d * hs[i] * hs[j]); H[i][j] = H[j][i] = (4 * c(1) - c(2)) / 3; } }
  const G = w0.map((_, i) => { const a = cov(move([i, 1])), b = cov(move([i, -1])), c = cov(move([i, 2])), d = cov(move([i, -2])); return a.map((r, x) => r.map((_v, y2) => (8 * (a[x][y2] - b[x][y2]) - (c[x][y2] - d[x][y2])) / (12 * hs[i]))); });
  const E = eigen(H), top = Math.max(...E.d), A = zeros(k); E.d.forEach((d, e) => { if (d > 1e-7 * top) for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) A[i][j] += 2 * E.V[i][e] * E.V[j][e] / d; });
  const V = fit.C.map(r => r.map(v => v * s2)), turn = (l: number[]) => back[0].map((_, j) => { let s = 0; for (let i = 0; i <= j; i++) s += l[i] * back[i][j]; return s; }), dfOf = (g: number[]) => { const v = quad(V, g), d = G.map(D => quad(D, g)), u = quad(A, d); return u > 0 ? Math.min(2 * v * v / u, 1e6) : nu; };
  const say = (l: number[]) => { const g = turn(l), v = quad(V, g), df = dfOf(g), se = Math.sqrt(v), b = dot(g, fit.g), w = tInv(0.975, df) * se; return { value: b * unit, se: se * unit, df, low: (b - w) * unit, high: (b + w) * unit }; };
  const parts = names.map((name, i) => { const a = say(names.map((_, j) => (i === j ? 1 : 0))), t = a.value / a.se; return { name, ...a, t, p: pT(t, a.df) }; });
  // Whole effects: rebuild the columns so each category's steps add up to nothing, then ask if all of an effect's columns could be 0.
  const rowsEven = o.y.map((_, i) => line(o, o.effects.map(e => e.values[i]), true)), Qe = zeros(p); for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) Qe[i][j] = cols[i].reduce((s, v, h) => s + v * rowsEven[h][j], 0); const inv = invert(Qe), wholes: Whole[] = [];
  if (inv) { const size = o.effects.map(e => (e.kinds ? e.kinds.length - 1 : 1)), groups: [string, number][] = [...o.effects.map((e, i) => [e.name, size[i]] as [string, number]), ...(o.cross ? [[`${o.effects[o.cross[0]].name} × ${o.effects[o.cross[1]].name}`, size[o.cross[0]] * size[o.cross[1]]] as [string, number]] : [])]; let from = 1;
    for (const [name, d] of groups) { const L = inv.slice(from, from + d); from += d; const W = eigen(L.map(a => L.map(b => quad(V, a, b)))); let f = 0; const nus: number[] = []; W.d.forEach((v, e) => { const l = new Array<number>(p).fill(0); L.forEach((r, i) => r.forEach((x, j) => { l[j] += W.V[i][e] * x; })); f += dot(l, fit.g) ** 2 / v; nus.push(dfOf(l)); }); f /= d; const ex = sum(nus.map(v => v / (v - 2))), df2 = nus.every(v => Math.abs(v - nus[0]) < 1e-8) ? nus[0] : nus.some(v => v <= 2) ? 2 : 2 * ex / (ex - d); wholes.push({ name, f, df1: d, df2, p: pF(f, d, df2) }); } }
  // Each subject's own line, and what is left over.
  const own = new Map<string, [number, number]>(), fitted = new Array<number>(n).fill(0); ids.forEach((id, i) => { const s = S[i], r = s.zy.map((v, a) => v - dot(s.zx[a], fit.g)), K = fit.cores[sort[i]], u = r.map((_, a) => dot(K.slice(a * q, a * q + q), r)); for (const h of rowsOf[i]) fitted[h] = (sum(cols.map((c, j) => c[h] * fit.g[j])) + u[0] + (z ? u[1] * z[h] : 0)) * unit; const b = z ? u[1] / wx * unit : 0; own.set(id, [u[0] * unit - b * cx, b]); });
  const D = fit.T.map(a => fit.T.map(b => dot(a, b) * s2 * unit * unit)), left = Math.sqrt(s2) * unit, base = D[0][0]; let start = Math.sqrt(base), slope: number | null = null, corr: number | null = null; if (q === 2) { const v = D[1][1] / wx ** 2, c = D[0][1] / wx, s0 = base - 2 * cx * c + cx * cx * v; start = Math.sqrt(Math.max(0, s0)); slope = Math.sqrt(v); corr = start * slope > 0 ? Math.max(-1, Math.min(1, (c - cx * v) / (start * slope))) : null; }
  const singular = q === 1 ? Math.abs(th[0]) < 1e-4 : eigen(D.map(r => r.map(v => v / (left * left)))).d.some(v => v < 1e-8);
  return { parts, wholes, n, subjects: m, start, slope, corr, left, icc: base / (base + left * left), reml: best.v + 2 * nu * Math.log(unit), singular, fitted, res: o.y.map((v, i) => v - fitted[i]), own, at: set => say(line(o, set)) };
}
export { StatsError };

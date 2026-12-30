// Are groups different? Tests for two or more groups, two factors, and the same subjects measured more than once.
import { clamp1, correl, evenSpread, fInv, holm, invert, leastSquares, mean, median, need, normCdf, normSInv, pChi, pF, pNorm2, pT, pTukey, qTukey, ranks, sd, shapiro, sorted, sum, tInv, varS } from './core';
import { gammaln } from '../tela/sheet/functions/statcore';

export interface Row { group: string; group2?: string; subject?: string; value: number }
export interface Summary { name: string; n: number; mean: number; sd: number; median: number; /** 95% range of the mean */ low: number; high: number; values: number[] }
export interface Pair { a: string; b: string; diff: number; low: number | null; high: number | null; p: number }
export interface Effect { name: string; stat: string; value: number; df: string; p: number }
export type Way = 'means' | 'ranks';
export interface GroupTest { id: string; name: string; way: Way; main: Effect[]; pairs: Pair[]; /** how the pairs were corrected */ pairsBy: string; size?: { name: string; value: number; low?: number; high?: number }; dropped: number; groups: Summary[] }

export const summary = (name: string, v: number[]): Summary => { const m = mean(v), s = v.length > 1 ? sd(v) : NaN, h = v.length > 1 ? tInv(0.975, v.length - 1) * s / Math.sqrt(v.length) : NaN; return { name, n: v.length, mean: m, sd: s, median: median(v), low: m - h, high: m + h, values: v }; };
const split = (rows: Row[]) => { const m = new Map<string, number[]>(); for (const r of rows) m.set(r.group, [...(m.get(r.group) ?? []), r.value]); return [...m]; };
const enough = (g: [string, number[]][]) => { need(g.length >= 2, 'There is only one group here. Choose a column with at least two.'); const small = g.find(x => x[1].length < 2); need(!small, `“${small?.[0]}” has only one value. Each group needs at least two.`); need(g.some(x => varS(x[1]) > 0), 'Every value inside each group is the same, so there is no spread to compare with.'); };
const hedges = (a: number[], b: number[]) => { const n = a.length + b.length - 2, s = Math.sqrt(((a.length - 1) * varS(a) + (b.length - 1) * varS(b)) / n); return (mean(b) - mean(a)) / s * Math.exp(gammaln(n / 2) - gammaln((n - 1) / 2) - Math.log(Math.sqrt(n / 2))); };

/** Welch's t test, or the classic one. */
export function tTest(rows: Row[], equal = false): GroupTest {
  const g = split(rows); enough(g); need(g.length === 2, 'This test compares two groups.'); const [[A, a], [B, b]] = g, va = varS(a) / a.length, vb = varS(b) / b.length, n = a.length + b.length - 2, sp = ((a.length - 1) * varS(a) + (b.length - 1) * varS(b)) / n;
  const se = equal ? Math.sqrt(sp * (1 / a.length + 1 / b.length)) : Math.sqrt(va + vb), df = equal ? n : (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1)), d = mean(b) - mean(a), t = d / se, h = tInv(0.975, df) * se, p = pT(t, df);
  return { id: equal ? 't' : 'welch-t', name: equal ? 'Two-sample t test' : 'Welch’s t test', way: 'means', main: [{ name: 'Groups', stat: 't', value: t, df: num(df), p }], pairs: [{ a: A, b: B, diff: d, low: d - h, high: d + h, p }], pairsBy: '', size: { name: 'Hedges’ g', value: hedges(a, b) }, dropped: 0, groups: g.map(x => summary(...x)) };
}
const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(v < 10 ? 2 : 1));

/** One-way ANOVA. Welch's by default, which does not need groups to spread equally. */
export function anova(rows: Row[], equal = false): GroupTest {
  const g = split(rows); enough(g); need(g.length > 2, 'Use a t test for two groups.'); const k = g.length, N = rows.length, all = rows.map(r => r.value), gm = mean(all), between = sum(g.map(x => x[1].length * (mean(x[1]) - gm) ** 2)), within = sum(g.map(x => (x[1].length - 1) * varS(x[1]))), mse = within / (N - k); let main: Effect;
  if (equal) { const f = between / (k - 1) / mse; main = { name: 'Groups', stat: 'F', value: f, df: `${k - 1}, ${N - k}`, p: pF(f, k - 1, N - k) }; }
  else { need(g.every(x => varS(x[1]) > 0), 'One group has no spread at all, so Welch’s test can’t weigh it. Choose “groups spread equally” if that is right for your data.'); const w = g.map(x => x[1].length / varS(x[1])), W = sum(w), m = sum(g.map((x, i) => w[i] * mean(x[1]))) / W, L = sum(g.map((x, i) => (1 - w[i] / W) ** 2 / (x[1].length - 1))), f = sum(g.map((x, i) => w[i] * (mean(x[1]) - m) ** 2)) / (k - 1) / (1 + 2 * (k - 2) / (k * k - 1) * L), df2 = (k * k - 1) / (3 * L); main = { name: 'Groups', stat: 'F', value: f, df: `${k - 1}, ${num(df2)}`, p: pF(f, k - 1, df2) }; }
  const qs = new Map<number, number>(), pairs: Pair[] = []; for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) { const [A, a] = g[i], [B, b] = g[j], va = varS(a) / a.length, vb = varS(b) / b.length, d = mean(b) - mean(a), se = Math.sqrt((equal ? mse * (1 / a.length + 1 / b.length) : va + vb) / 2), df = equal ? N - k : (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1)); if (!qs.has(df)) qs.set(df, qTukey(0.05, k, df)); const h = qs.get(df)! * se; pairs.push({ a: A, b: B, diff: d, low: d - h, high: d + h, p: pTukey(Math.abs(d) / se, k, df) }); }
  return { id: equal ? 'anova' : 'welch-anova', name: equal ? 'One-way ANOVA' : 'Welch’s ANOVA', way: 'means', main: [main], pairs, pairsBy: equal ? 'Tukey’s test' : 'the Games-Howell test', size: { name: 'Eta squared', value: between / (between + within) }, dropped: 0, groups: g.map(x => summary(...x)) };
}

/** Chance of a rank sum this far out when every arrangement is equally likely, ties included. Exact for groups under 50. */
function rankSumP(r: number[], take: number, ties: number[]): number {
  const N = r.length, m = take, n = N - m, w = sum(r.slice(n));
  if (m < 50 && n < 50) { const R = r.map(v => Math.round(2 * v)), top = sum(sorted(R).slice(-m)), ways = Array.from({ length: m + 1 }, () => new Float64Array(top + 1)); ways[0][0] = 1; let seen = 0; for (const v of R) { seen++; for (let j = Math.min(m, seen); j >= 1; j--) { const to = ways[j], from = ways[j - 1]; for (let s = top; s >= v; s--) to[s] += from[s - v]; } } return tails(ways[m], Math.round(2 * w)); }
  const u = w - m * (m + 1) / 2, v = m * n / 12 * (N + 1 - sum(ties.map(t => t ** 3 - t)) / (N * (N - 1))), z = u - m * n / 2; return clamp1(2 * normCdf(-Math.max(0, (Math.abs(z) - 0.5) / Math.sqrt(v))));
}
const tails = (w: Float64Array, at: number) => { let lo = 0, hi = 0, all = 0; for (let s = 0; s < w.length; s++) { all += w[s]; if (s <= at) lo += w[s]; if (s >= at) hi += w[s]; } return clamp1(2 * Math.min(lo, hi) / all); };
/** Compares groups by rank, so extreme values and lopsided data matter less. */
export function rankTest(rows: Row[]): GroupTest {
  const g = split(rows); need(g.length >= 2, 'There is only one group here.'); const all = g.flatMap(x => x[1]), { r, ties } = ranks(all), N = all.length; let i = 0; const R = g.map(x => sum(r.slice(i, (i += x[1].length)))); need(ties[0] !== N, 'Every value is the same.');
  if (g.length === 2) { const [[A, a], [B, b]] = g, u = R[1] - b.length * (b.length + 1) / 2, d = sorted(b.flatMap(y => a.map(x => y - x))); const p = rankSumP(r, b.length, ties); return { id: 'mann-whitney', name: 'Mann-Whitney test', way: 'ranks', main: [{ name: 'Groups', stat: 'U', value: u, df: '', p }], pairs: [{ a: A, b: B, diff: median(d), low: null, high: null, p }], pairsBy: '', size: { name: 'Chance that a value from the second group is higher', value: u / a.length / b.length }, dropped: 0, groups: g.map(x => summary(...x)) }; }
  const T = sum(ties.map(t => t ** 3 - t)), h = (12 / (N * (N + 1)) * sum(R.map((s, k) => s * s / g[k][1].length)) - 3 * (N + 1)) / (1 - T / (N ** 3 - N)), pairs: Pair[] = [], s2 = N * (N + 1) / 12 - T / (12 * (N - 1)); for (let a = 0; a < g.length; a++) for (let b = a + 1; b < g.length; b++) { const z = (R[b] / g[b][1].length - R[a] / g[a][1].length) / Math.sqrt(s2 * (1 / g[a][1].length + 1 / g[b][1].length)); pairs.push({ a: g[a][0], b: g[b][0], diff: median(g[b][1]) - median(g[a][1]), low: null, high: null, p: pNorm2(z) }); }
  const P = holm(pairs.map(p => p.p)); pairs.forEach((p, k) => { p.p = P[k]; }); return { id: 'kruskal', name: 'Kruskal-Wallis test', way: 'ranks', main: [{ name: 'Groups', stat: 'H', value: h, df: String(g.length - 1), p: pChi(h, g.length - 1) }], pairs, pairsBy: 'Dunn’s test with Holm’s correction', size: { name: 'Epsilon squared', value: h / ((N * N - 1) / (N + 1)) }, dropped: 0, groups: g.map(x => summary(...x)) };
}

/** Subjects down, conditions across. People missing a condition are left out and counted. */
function grid(rows: Row[]) {
  const names = [...new Set(rows.map(r => r.group))], who = [...new Set(rows.map(r => r.subject ?? ''))], at = new Map<string, number[]>(); for (const r of rows) { const k = `${r.subject}\u0000${r.group}`; at.set(k, [...(at.get(k) ?? []), r.value]); }
  const full = who.filter(s => names.every(g => at.has(`${s}\u0000${g}`))), M = full.map(s => names.map(g => mean(at.get(`${s}\u0000${g}`)!))); need(names.length >= 2, 'There is only one condition here.'); need(M.length >= 2, 'Fewer than two subjects have a value in every condition. Check the subject column.'); return { names, M, dropped: who.length - full.length };
}
const pairT = (a: number[], b: number[]) => { const d = b.map((v, i) => v - a[i]), n = d.length, m = mean(d), se = sd(d) / Math.sqrt(n), t = m / se, h = tInv(0.975, n - 1) * se; return { d: m, t, df: n - 1, p: se > 0 ? pT(t, n - 1) : m === 0 ? 1 : 0, low: m - h, high: m + h, sd: sd(d) }; };
/** The same subjects in two or more conditions. */
export function repeated(rows: Row[]): GroupTest {
  const { names, M, dropped } = grid(rows), n = M.length, k = names.length, col = (j: number) => M.map(r => r[j]), groups = names.map((g, j) => summary(g, col(j)));
  if (k === 2) { const t = pairT(col(0), col(1)); need(t.sd > 0, 'Every subject changed by exactly the same amount, so there is no spread to compare with.'); return { id: 'paired-t', name: 'Paired t test', way: 'means', main: [{ name: 'Conditions', stat: 't', value: t.t, df: String(t.df), p: t.p }], pairs: [{ a: names[0], b: names[1], diff: t.d, low: t.low, high: t.high, p: t.p }], pairsBy: '', size: { name: 'Change ÷ spread of changes', value: t.d / t.sd }, dropped, groups }; }
  const gm = mean(M.flat()), cm = names.map((_, j) => mean(col(j))), rm = M.map(mean), ssc = n * sum(cm.map(v => (v - gm) ** 2)), sse = sum(M.flatMap((r, i) => r.map((v, j) => (v - rm[i] - cm[j] + gm) ** 2))), d1 = k - 1, d2 = d1 * (n - 1), f = ssc / d1 / (sse / d2); need(sse > 0, 'There is no spread left to compare with.');
  // Greenhouse-Geisser: later conditions are often more alike than distant ones, so the test is made stricter to match.
  const S = names.map((_, a) => names.map((__, b) => { const x = col(a), y = col(b); return sum(x.map((v, i) => (v - cm[a]) * (y[i] - cm[b]))) / (n - 1); })), sr = S.map(mean), sg = mean(sr), D = S.map((r, a) => r.map((v, b) => v - sr[a] - sr[b] + sg)), eps = Math.min(1, Math.max(1 / d1, sum(D.map((r, a) => r[a])) ** 2 / (d1 * sum(D.flat().map(v => v * v)))));
  const pairs: Pair[] = []; for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) { const t = pairT(col(a), col(b)); pairs.push({ a: names[a], b: names[b], diff: t.d, low: t.low, high: t.high, p: t.p }); } const P = holm(pairs.map(p => p.p)); pairs.forEach((p, i) => { p.p = P[i]; p.low = p.high = null; });
  return { id: 'rm-anova', name: 'Repeated-measures ANOVA', way: 'means', main: [{ name: 'Conditions', stat: 'F', value: f, df: `${num(d1 * eps)}, ${num(d2 * eps)}`, p: pF(f, d1 * eps, d2 * eps) }], pairs, pairsBy: 'paired t tests with Holm’s correction', size: { name: 'Partial eta squared', value: ssc / (ssc + sse) }, dropped, groups };
}
/** The same subjects, compared by rank. */
export function repeatedRanks(rows: Row[]): GroupTest {
  const { names, M, dropped } = grid(rows), n = M.length, k = names.length, col = (j: number) => M.map(r => r[j]), groups = names.map((g, j) => summary(g, col(j)));
  const signed = (a: number[], b: number[]) => { const every = b.map((v, i) => v - a[i]), rank = ranks(every.map(Math.abs)).r, keep = every.map((v, i) => ({ v, r: rank[i] })).filter(q => q.v !== 0), m = keep.length; if (!m) return { v: 0, p: 1, mid: 0 }; /* pairs that did not change are ranked, then set aside (Pratt) */ const r = keep.map(q => q.r), v = sum(keep.filter(q => q.v > 0).map(q => q.r)), top = sum(r); let p: number; if (m < 50) { const w = new Float64Array(2 * top + 1); w[0] = 1; for (const q of r) for (let i = Math.round(2 * q), s = 2 * top; s >= i; s--) w[s] += w[s - i]; p = tails(w, Math.round(2 * v)); } else { const z = v - top / 2, s = Math.sqrt(sum(r.map(q => q * q)) / 4); p = clamp1(2 * normCdf(-Math.max(0, (Math.abs(z) - 0.5) / s))); } return { v, p, mid: median(b.map((q, i) => q - a[i])) }; };
  if (k === 2) { const s = signed(col(0), col(1)); return { id: 'wilcoxon', name: 'Wilcoxon signed-rank test', way: 'ranks', main: [{ name: 'Conditions', stat: 'V', value: s.v, df: '', p: s.p }], pairs: [{ a: names[0], b: names[1], diff: s.mid, low: null, high: null, p: s.p }], pairsBy: '', dropped, groups }; }
  const rk = M.map(r => ranks(r)), R = names.map((_, j) => sum(rk.map(r => r.r[j]))), T = sum(rk.flatMap(r => r.ties.map(t => t ** 3 - t))), q = 12 * sum(R.map(r => (r - n * (k + 1) / 2) ** 2)) / (n * k * (k + 1) - T / (k - 1)), pairs: Pair[] = []; for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) { const s = signed(col(a), col(b)); pairs.push({ a: names[a], b: names[b], diff: s.mid, low: null, high: null, p: s.p }); } const P = holm(pairs.map(p => p.p)); pairs.forEach((p, i) => { p.p = P[i]; });
  return { id: 'friedman', name: 'Friedman test', way: 'ranks', main: [{ name: 'Conditions', stat: 'χ²', value: q, df: String(k - 1), p: pChi(q, k - 1) }], pairs, pairsBy: 'Wilcoxon signed-rank tests with Holm’s correction', size: { name: 'Kendall’s W', value: q / (n * (k - 1)) }, dropped, groups };
}
/** Two factors at once: each one's effect, and whether one changes the other's. Type II sums of squares, so uneven groups are fine. */
export function twoWay(rows: Row[], names: [string, string]): GroupTest & { cells: Summary[] } {
  const A = [...new Set(rows.map(r => r.group))], B = [...new Set(rows.map(r => r.group2 ?? ''))]; need(A.length > 1 && B.length > 1, 'Each of the two factors needs at least two levels.'); const cell = (a: string, b: string) => rows.filter(r => r.group === a && (r.group2 ?? '') === b).map(r => r.value), empty = A.flatMap(a => B.filter(b => !cell(a, b).length).map(b => `${a} with ${b}`))[0]; need(!empty, `There are no values for ${empty}. Two-way ANOVA needs every combination.`);
  const y = rows.map(r => r.value), code = (v: string, all: string[]) => all.slice(1).map(x => (x === v ? 1 : 0)), a = rows.map(r => code(r.group, A)), b = rows.map(r => code(r.group2 ?? '', B)), ab = rows.map((_, i) => a[i].flatMap(p => b[i].map(q => p * q))), fit = (...parts: number[][][]) => leastSquares(rows.map((_, i) => [1, ...parts.flatMap(p => p[i])]), y);
  const full = fit(a, b, ab), both = fit(a, b), dfe = rows.length - full.rank; need(dfe > 0 && full.sse > 1e-12 * sum(y.map(v => v * v)), 'Two-way ANOVA needs more than one value in some combinations, so it can see how much values vary by chance.'); const mse = full.sse / dfe, eff = (name: string, less: number, more: number, df: number): Effect => { const f = Math.max(0, less - more) / df / mse; return { name, stat: 'F', value: f, df: `${df}, ${dfe}`, p: pF(f, df, dfe) }; };
  const cells = A.flatMap(p => B.map(q => summary(`${p}, ${q}`, cell(p, q)))), pairs: Pair[] = []; for (let i = 0; i < cells.length; i++) for (let j = i + 1; j < cells.length; j++) { const p = cells[i], q = cells[j], d = q.mean - p.mean, se = Math.sqrt(mse * (1 / p.n + 1 / q.n)); pairs.push({ a: p.name, b: q.name, diff: d, low: null, high: null, p: pT(d / se, dfe) }); } const P = holm(pairs.map(p => p.p)); pairs.forEach((p, i) => { p.p = P[i]; });
  return { id: 'two-way', name: 'Two-way ANOVA', way: 'means', main: [eff(names[0], fit(b).sse, both.sse, A.length - 1), eff(names[1], fit(a).sse, both.sse, B.length - 1), eff(`${names[0]} and ${names[1]} together`, both.sse, full.sse, (A.length - 1) * (B.length - 1))], pairs, pairsBy: 't tests with Holm’s correction', dropped: 0, groups: cells, cells };
}
/** Two measurements on the same things. */
export function related(x: number[], y: number[]) {
  const n = x.length; need(n > 3, 'This needs at least four pairs.'); need(varS(x) > 0 && varS(y) > 0, 'One of the columns never changes.'); const t = (r: number) => r * Math.sqrt((n - 2) / Math.max(1e-300, 1 - r * r)), r = correl(x, y), z = Math.atanh(Math.max(-1 + 1e-15, Math.min(1 - 1e-15, r))), h = normSInv(0.975) / Math.sqrt(n - 3), rho = correl(ranks(x).r, ranks(y).r);
  return { n, r, low: Math.tanh(z - h), high: Math.tanh(z + h), p: pT(t(r), n - 2), rho, rhoP: pT(t(rho), n - 2) };
}
/** Counts in categories. Fisher's exact test for a small two-by-two table, chi-squared for the rest. */
export function counts(rows: { a: string; b: string }[]) {
  const A = [...new Set(rows.map(r => r.a))], B = [...new Set(rows.map(r => r.b))]; need(A.length > 1 && B.length > 1, 'Each column needs at least two different answers.'); const T = A.map(a => B.map(b => rows.filter(r => r.a === a && r.b === b).length)), R = T.map(sum), C = B.map((_, j) => sum(T.map(r => r[j]))), N = rows.length, E = T.map((r, i) => r.map((_, j) => R[i] * C[j] / N)), x = sum(T.flatMap((r, i) => r.map((v, j) => (v - E[i][j]) ** 2 / E[i][j]))), df = (A.length - 1) * (B.length - 1), small = E.flat().some(e => e < 5); let p = pChi(x, df), name = 'Chi-squared test', exact = false;
  if (A.length === 2 && B.length === 2 && small) { const lc = (n: number, k: number) => gammaln(n + 1) - gammaln(k + 1) - gammaln(n - k + 1), pr = (k: number) => Math.exp(lc(C[0], k) + lc(C[1], R[0] - k) - lc(N, R[0])), me = pr(T[0][0]); p = 0; for (let k = Math.max(0, R[0] - C[1]); k <= Math.min(R[0], C[0]); k++) { const q = pr(k); if (q <= me * (1 + 1e-7)) p += q; } p = clamp1(p); name = 'Fisher’s exact test'; exact = true; }
  return { A, B, T, E, x, df, p, name, exact, small, v: Math.sqrt(x / N / Math.min(A.length - 1, B.length - 1)) };
}
export interface Check { ok: boolean; what: string; says: string }
/** What the tests on means take for granted, and whether these data go along with it. */
export function checks(rows: Row[], o: { paired?: boolean; equal?: boolean; two?: boolean } = {}): Check[] {
  const out: Check[] = []; let res: number[], g: [string, number[]][];
  if (o.paired) { const { names, M } = grid(rows); if (names.length === 2) res = M.map(r => r[1] - r[0]); else { const cm = names.map((_, j) => mean(M.map(r => r[j]))), gm = mean(cm); res = M.flatMap(r => { const m = mean(r); return r.map((v, j) => v - m - cm[j] + gm); }); } g = [['', res]]; }
  else { g = split(o.two ? rows.map(r => ({ ...r, group: `${r.group}, ${r.group2}` })) : rows); res = g.flatMap(x => { const m = mean(x[1]); return x[1].map(v => v - m); }); }
  const s = shapiro(res), n = Math.min(...g.map(x => x[1].length)); if (s) { const odd = s.p < 0.05, big = n >= 30; out.push({ ok: !odd || big, what: 'Shape', says: !odd ? 'Nothing suggests the values are far from a bell curve.' : big ? 'The values are not bell-shaped, but with 30 or more in each group that rarely matters for means.' : 'The values are not bell-shaped, and the groups are small. Comparing by rank is safer.' }); }
  if (res.length < 12) out.push({ ok: false, what: 'Size', says: `With ${res.length} values, only big differences can show up, and these checks can miss problems.` });
  if (!o.paired) { const e = evenSpread(g.map(x => x[1])); if (e) { const even = e.p >= 0.05; out.push({ ok: even || !o.equal && !o.two, what: 'Spread', says: even ? 'The groups spread by about the same amount.' : o.equal || o.two ? 'Some groups spread much more than others, which this test does not allow for.' : 'Some groups spread more than others. This test allows for that.' }); } }
  const q = sorted(res), a = q[Math.floor(q.length * 0.25)], b = q[Math.min(q.length - 1, Math.floor(q.length * 0.75))], far = res.filter(v => v < a - 3 * (b - a) || v > b + 3 * (b - a)).length; if (far && b > a) out.push({ ok: false, what: 'Far-off values', says: `${far} ${far === 1 ? 'value sits' : 'values sit'} a long way from the rest. Check for a typing slip. Only remove a value for a reason you can write down.` }); return out;
}
export { invert, fInv };

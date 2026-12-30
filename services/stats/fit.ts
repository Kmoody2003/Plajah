// Fits a curve by least squares (Levenberg-Marquardt), then asks how far each number could move before the fit gets clearly worse.
import { dot, fInv, invert, mean, need, pF, runsTest, shapiro, tInv, times } from './core';
import { MODELS, type Model } from './models';

export type Weigh = 'none' | 'y' | 'y2';
export interface PartFit { name: string; says: string; value: number; se: number | null; /** 95% range. Null means the data can't pin that side down. */ low: number | null; high: number | null; fixed?: boolean }
export interface CurveFit { model: Model; parts: PartFit[]; n: number; df: number; sse: number; r2: number; sy: number; aicc: number; runs: number; normal: number | null; at: (x: number) => number; /** 95% band for the curve itself */ band: (x: number) => [number, number] | null; residuals: number[]; settled: boolean }

/** Finds the best values from a first guess. fixed[i] keeps a value where it is. */
function descend(m: Model, x: number[], y: number[], w: number[], start: number[], fixed: boolean[], tries = 300): { p: number[]; sse: number; ok: boolean } {
  const free = start.map((_, i) => i).filter(i => !fixed[i]), n = x.length; let p = [...start], damp = 1e-3, calm = 0;
  const fits = (q: number[]) => m.parts.every((a, i) => !a.pos || q[i] > 0), error = (q: number[]) => { if (!fits(q)) return Infinity; let s = 0; for (let i = 0; i < n; i++) { const r = y[i] - m.f(x[i], q); s += w[i] * r * r; } return Number.isFinite(s) ? s : Infinity; };
  let e = error(p); if (e === Infinity || !free.length) return { p, sse: e, ok: !free.length };
  for (let k = 0; k < tries; k++) {
    const J = slopes(m, x, p, free), A = free.map(() => new Array<number>(free.length).fill(0)), g = new Array<number>(free.length).fill(0);
    for (let i = 0; i < n; i++) { const r = y[i] - m.f(x[i], p); for (let a = 0; a < free.length; a++) { g[a] += w[i] * J[i][a] * r; for (let b = 0; b <= a; b++) A[a][b] += w[i] * J[i][a] * J[i][b]; } } for (let a = 0; a < free.length; a++) for (let b = a + 1; b < free.length; b++) A[a][b] = A[b][a];
    let moved = false; for (let t = 0; t < 30; t++) { const D = invert(A.map((r, i) => r.map((v, j) => (i === j ? v * (1 + damp) + 1e-300 : v)))); if (D) { const d = times(D, g), q = [...p]; free.forEach((i, a) => { q[i] += d[a]; }); const s = error(q); if (s <= e) { const gain = e - s; p = q; damp = Math.max(1e-14, damp / 9); calm = gain <= 1e-15 * (e + 1e-300) ? calm + 1 : 0; e = s; moved = true; break; } } damp = Math.min(1e16, damp * 7); }
    if (!moved || calm > 3 || e === 0) return { p, sse: e, ok: true };
  } return { p, sse: e, ok: false };
}
function slopes(m: Model, x: number[], p: number[], free: number[]): number[][] {
  const step = free.map(i => 6e-6 * Math.max(Math.abs(p[i]), 1e-7)); return x.map(v => free.map((i, a) => { const u = [...p], d = [...p]; u[i] += step[a]; d[i] -= step[a]; return (m.f(v, u) - m.f(v, d)) / (2 * step[a]); }));
}
export function fitCurve(m: Model, x: number[], y: number[], o: { weigh?: Weigh; fix?: Record<string, number>; quick?: boolean } = {}): CurveFit {
  const n = x.length, fixed = m.parts.map(a => o.fix?.[a.name] !== undefined), k = fixed.filter(f => !f).length;
  need(x.every(Number.isFinite) && y.every(Number.isFinite), 'Every row needs a number for X and for Y.'); need(new Set(x).size >= Math.max(2, k), `This curve has ${k} numbers to find, so it needs at least ${Math.max(2, k)} different X values. You have ${new Set(x).size}.`); need(n > k, `This curve needs more than ${k} points. You have ${n}.`); need(!m.above || x.every(v => v > 0), 'This curve needs every X to be above 0.');
  const w = y.map(v => (o.weigh === 'y' ? 1 / Math.abs(v) : o.weigh === 'y2' ? 1 / (v * v) : 1)); need(w.every(Number.isFinite), 'Weighting by Y needs every Y to be different from 0.');
  const base = m.guess(x, y).map((v, i) => (fixed[i] ? o.fix![m.parts[i].name] : m.parts[i].pos ? Math.max(Math.abs(v), 1e-12) : v)); let best = descend(m, x, y, w, base, fixed);
  // Curves can have false bottoms, so start from several places. The order is fixed: the same data always gives the same answer.
  for (const s of o.quick ? [0.3, 3] : [0.1, 0.3, 3, 10]) for (let i = 0; i < base.length; i++) if (!fixed[i] && base[i] !== 0) { const q = [...base]; q[i] *= s; const r = descend(m, x, y, w, q, fixed, 120); if (r.sse < best.sse * (1 - 1e-9)) best = r; }
  need(Number.isFinite(best.sse), 'This curve could not be drawn through these numbers. Try another shape.'); best = descend(m, x, y, w, best.p, fixed);
  const p = best.p, df = n - k, s2 = best.sse / df, free = p.map((_, i) => i).filter(i => !fixed[i]), J = slopes(m, x, p, free), C = invert(free.map((_, a) => free.map((__, b) => { let s = 0; for (let i = 0; i < n; i++) s += w[i] * J[i][a] * J[i][b]; return s; }))), t = tInv(0.975, df), my = dot(w, y) / dot(w, new Array(n).fill(1)), tot = y.reduce((s, v, i) => s + w[i] * (v - my) ** 2, 0);
  const parts = m.parts.map((a, i): PartFit => { if (fixed[i]) return { ...a, value: p[i], se: null, low: null, high: null, fixed: true }; const se = C && best.sse > 0 ? Math.sqrt(s2 * C[free.indexOf(i)][free.indexOf(i)]) : null; if (o.quick) return { ...a, value: p[i], se, low: null, high: null }; const [low, high] = [-1, 1].map(d => edge(m, x, y, w, p, best.sse, df, i, fixed, se, d)); return { ...a, value: p[i], se, low, high }; });
  const residuals = y.map((v, i) => (v - m.f(x[i], p)) * Math.sqrt(w[i])), order = x.map((_, i) => i).sort((a, b) => x[a] - x[b]), K = k + 1;
  return { model: m, parts, n, df, sse: best.sse, r2: tot ? 1 - best.sse / tot : 1, sy: Math.sqrt(s2), aicc: n * Math.log(Math.max(best.sse, 1e-300) / n) + 2 * K + (n - K - 1 > 0 ? 2 * K * (K + 1) / (n - K - 1) : Infinity), runs: runsTest(order.map(i => residuals[i])), normal: shapiro(residuals)?.p ?? null, residuals, settled: best.ok && !!C,
    at: v => m.f(v, p), band: v => { if (!C) return null; const g = slopes(m, [v], p, free)[0], s = Math.sqrt(Math.max(0, s2 * dot(g, times(C, g)))) * t, c = m.f(v, p); return Number.isFinite(s) ? [c - s, c + s] : null; } };
}
/** One end of the 95% range: move the number away, refit the rest, and stop where the fit is clearly worse. */
function edge(m: Model, x: number[], y: number[], w: number[], p: number[], sse: number, df: number, i: number, fixed: boolean[], se: number | null, dir: number): number | null {
  if (!(sse > 0)) return p[i]; const limit = sse * (1 + fInv(0.95, 1, df) / df), held = fixed.map((f, j) => f || j === i), pos = m.parts[i].pos; let warm = p, inside = p[i], outside: number | null = null, step = Math.max((se && se < Math.abs(p[i]) * 10 ? se : Math.abs(p[i]) * 0.1) || 1e-6, Math.abs(p[i]) * 1e-7);
  const cost = (v: number) => { const q = [...warm]; q[i] = v; const r = descend(m, x, y, w, q, held, 80); return r; };
  for (let k = 0; k < 28; k++) { let v = p[i] + dir * step; if (pos && v <= 0) v = inside / 4; const r = cost(v); if (r.sse > limit) { outside = v; break; } if (Number.isFinite(r.sse)) warm = r.p; inside = v; step *= 1.8; if (pos && v < p[i] * 1e-9) return null; if (Math.abs(v) > Math.abs(p[i]) * 1e6 + 1e6 * (se ?? 1)) return null; }
  if (outside === null) return null; let a = inside, b = outside; for (let k = 0; k < 44 && Math.abs(b - a) > 1e-9 * Math.max(Math.abs(a), Math.abs(b)); k++) { const v = (a + b) / 2, r = cost(v); if (r.sse > limit) b = v; else { a = v; warm = r.p; } } return (a + b) / 2;
}
/** Which of several curves explains the points best for its size? Lower AICc is better. */
export function rankCurves(models: Model[], x: number[], y: number[], weigh: Weigh = 'none'): { model: Model; aicc: number; share: number; r2: number }[] {
  const got = models.flatMap(m => { try { const f = fitCurve(m, x, y, { weigh, quick: true }); return Number.isFinite(f.aicc) && f.settled ? [{ model: m, aicc: f.aicc, r2: f.r2 }] : []; } catch { return []; } }).sort((a, b) => a.aicc - b.aicc), top = got[0]?.aicc ?? 0, e = got.map(g => Math.exp(-(g.aicc - top) / 2)), all = e.reduce((s, v) => s + v, 0); return got.map((g, i) => ({ ...g, share: e[i] / all }));
}
/** Two curves where one is a simpler case of the other: is the extra part worth it? */
export function worthIt(simple: CurveFit, full: CurveFit): { f: number; p: number } | null { const a = simple.df - full.df; if (a <= 0 || full.df <= 0) return null; const f = ((simple.sse - full.sse) / a) / (full.sse / full.df); return { f, p: pF(f, a, full.df) }; }
/** Does each group of points need its own curve? Compares one shared curve with one curve for each. */
export function sameCurve(m: Model, groups: { x: number[]; y: number[] }[], weigh: Weigh = 'none'): { f: number; p: number; df1: number; df2: number } {
  const all = fitCurve(m, groups.flatMap(g => g.x), groups.flatMap(g => g.y), { weigh, quick: true }), own = groups.map(g => fitCurve(m, g.x, g.y, { weigh, quick: true })), sse = own.reduce((s, o) => s + o.sse, 0), df2 = own.reduce((s, o) => s + o.df, 0), df1 = all.df - df2, f = ((all.sse - sse) / df1) / (sse / df2); return { f, p: pF(f, df1, df2), df1, df2 };
}
export { MODELS, mean };

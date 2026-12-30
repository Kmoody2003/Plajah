// Snow on the roof and what comes off it. Two editions of one standard are in use and they do not mix:
//   ASCE 7-16  a 50-year ground snow, times an importance factor, times 1.6 in strength design. Drift hd = √Is·(0.43·∛lu·⁴√(pg+10) − 1.5) ft.
//   ASCE 7-22  a larger ground snow already set for its risk, no importance factor, times 1.0. Drift hd = 1.5·√(pg^0.74·lu^0.70·W2^1.7/γ) ft,
//              where W2 is the share of winter with wind over 10 mph.
// The 7-16 drift, density, width, sloping-roof and importance rules are checked against the worked examples in FEMA's roof snowdrift design guide:
//   https://www.fema.gov/sites/default/files/2020-07/fema_roof_snowdrift_design_guide.pdf ; the 7-22 drift is from O'Rourke, STRUCTURE magazine, 2022:
//   https://www.structuremag.org/article/snow-and-rain-loads-in-asce-7-22/ . Inside, the formulas keep their own feet and pounds; everything outside is metric.
// Heat through snow: Sturm and others, 1997, for how well snow of a given density insulates.
import type { Climate } from '../types';
import { toSeg, type P, type V3 } from './ground';
import { edgesOf, hardAt, overRoof, type Eave, type Placed, type Plane } from './place';

const PSF = 0.0478803, FT = 0.3048, PCF = 0.157087;
export type SnowMethod = 'ASCE 7-16' | 'ASCE 7-22';
export interface SnowSet { method: SnowMethod; /** open to wind, trees around: 0.8 to 1.2 */ Ce: number; /** warm roof 1.0, cold or vented 1.1, unheated 1.2 */ Ct: number; Is: number; slippery: boolean; /** ASCE 7-22 only: share of winter with wind over 10 mph */ W2?: number }
export const SNOW_ASSUMED: SnowSet = { method: 'ASCE 7-16', Ce: 1, Ct: 1.1, Is: 1, slippery: false };
/** kN/m³ from kPa on the ground: 0.13·pg + 14, at most 30 pounds a cubic foot. */
export const snowDensity = (pg: number) => Math.min(30, 0.13 * pg / PSF + 14) * PCF;
/** kPa on a flat roof. */
export const flatSnow = (pg: number, s: SnowSet) => 0.7 * s.Ce * s.Ct * (s.method === 'ASCE 7-16' ? s.Is : 1) * pg;
/** The least load on a nearly flat roof (under 15 degrees), 7-16 section 7.3.4: all the ground snow up to 20 psf. */
export const leastSnow = (pg: number, s: SnowSet) => (s.method === 'ASCE 7-16' ? s.Is * Math.min(pg, 20 * PSF) : null);
/** Section 7.4: full load up to one slope, none at 70 degrees, a straight line between. */
export function slopeShare(deg: number, s: Pick<SnowSet, 'Ct' | 'slippery'>): number { const from = s.slippery ? (s.Ct <= 1 ? 5 : s.Ct < 1.2 ? 10 : 15) : s.Ct <= 1 ? 30 : s.Ct < 1.2 ? 37.5 : 45; return Math.max(0, Math.min(1, (70 - deg) / (70 - from))); }
/** Height of a drift in the lee, m, from the length of roof the wind crosses first. */
export function driftHeight(pg: number, lu: number, s: SnowSet): number { const p = pg / PSF, l = Math.max(lu / FT, 1e-6); if (p <= 0) return 0; if (s.method === 'ASCE 7-22') return 1.5 * Math.sqrt(p ** 0.74 * l ** 0.7 * (s.W2 ?? 0.55) ** 1.7 / (snowDensity(pg) / PCF)) * FT; return Math.max(0, Math.sqrt(s.Is) * (0.43 * Math.cbrt(l) * (p + 10) ** 0.25 - 1.5)) * FT; }
export interface Drift { /** m */ hd: number; w: number; /** clear height above the settled snow */ clear: number; /** extra load at the step, kPa */ peak: number; from: 'lee' | 'front' }
/** Drift on a lower roof against a step `rise` high: snow blown off `upper` metres of roof above, or piled by wind over `lower` metres. */
export function stepDrift(pg: number, balanced: number, rise: number, upper: number, lower: number, s: SnowSet): Drift | null {
  const y = snowDensity(pg), hb = balanced / y, hc = rise - hb; if (hc <= 0 || hb <= 0 || hc / hb < 0.2) return null; const lee = upper > 0 ? driftHeight(pg, upper, s) : 0, front = 0.75 * driftHeight(pg, lower, s), from = lee >= front ? 'lee' : 'front', h = Math.max(lee, front); if (h <= 0) return null;
  const w = h <= hc ? 4 * h : Math.min(4 * h * h / hc, 8 * hc), hd = Math.min(h, hc); return { hd, w, clear: hc, peak: hd * y, from };
}
/** Snow blown over a ridge, section 7.6.1, for slopes from 1/2 to 7 in 12. */
export function ridgeDrift(pg: number, ps: number, grade: number, W: number, s: SnowSet): { windward: number; lee: number; extra: number; reach: number } | null {
  if (grade < 0.5 / 12 - 1e-9 || grade > 7 / 12 + 1e-9) return null; if (W <= 20 * FT) return { windward: 0, lee: s.Is * pg, extra: 0, reach: W }; const h = driftHeight(pg, Math.max(W, 20 * FT), s), S = 1 / grade; return { windward: 0.3 * ps, lee: ps, extra: h * snowDensity(pg) / Math.sqrt(S), reach: Math.min(W, 8 / 3 * h * Math.sqrt(S)) };
}
/** Section 7.9: 0.4·pf·W for each metre of eave, spread over 15 feet of the lower roof. kN/m and kPa. */
export function slidingLoad(pf: number, W: number) { const line = 0.4 * pf * W; return { line, over: 15 * FT, load: line / (15 * FT) }; }
export const canSlide = (p: Plane, slippery: boolean) => p.grade > (slippery ? 0.25 / 12 : 2 / 12);
/** How far out snow lands after sliding `run` metres (along the slope) and falling `drop`: no air, sliding friction mu. */
export function throwOf(grade: number, run: number, drop: number, mu = 0.1): number { const a = Math.atan(grade), v2 = 2 * 9.81 * run * (Math.sin(a) - mu * Math.cos(a)); if (v2 <= 0) return 0; const v = Math.sqrt(v2), vy = v * Math.sin(a), t = (-vy + Math.sqrt(vy * vy + 2 * 9.81 * Math.max(0, drop))) / 9.81; return v * Math.cos(a) * t; }

export interface RoofSnow { plane: number; ps: number; /** the least rule governs */ least: boolean; /** rain falling on snow, section 7.10 */ rain: number; ridge: ReturnType<typeof ridgeDrift> }
export interface RoofDrift extends Drift { low: number; high: number | null; a: P; b: P; /** level way across the lower roof, away from the step */ into: P; rise: number; upper: number; lower: number; ps: number; total: number }
export interface Slide { plane: number; eave: Eave; /** kN for each metre of eave */ line: number; /** snow on the whole slope above it, kN/m */ all: number; reach: number; hits: Array<{ what: 'door' | 'walk' | 'drive' | 'gas meter' | 'patio'; at: P }>; onto: number | null }
export interface Valley { a: V3; b: V3; planes: [number, number] }
export interface SnowPicture { pg: number; pf: number; density: number; set: SnowSet; roofs: RoofSnow[]; drifts: RoofDrift[]; slides: Slide[]; valleys: Valley[]; slideLoads: Array<{ low: number; eave: Eave; load: number; over: number }> }
/** Roof pieces that touch and rise above a place, so snow can blow off all of them. */
const span = (ps: Plane[], a: P, into: P) => { let lo = Infinity, hi = -Infinity; for (const p of ps) for (const q of p.pts) { const d = (q[0] - a[0]) * -into[0] + (q[1] - a[1]) * -into[1]; lo = Math.min(lo, d); hi = Math.max(hi, d); } return Math.max(0, hi - Math.max(0, lo)); };
export function snowOn(p: Placed, c: Climate, set: SnowSet = SNOW_ASSUMED): SnowPicture {
  const pg = c.snow.value, pf = flatSnow(pg, set), roofs: RoofSnow[] = p.planes.map(q => { const ps = slopeShare(q.deg, set) * pf, m = leastSnow(pg, set), least = m !== null && q.deg < 15 && m > ps, run = (q.high - q.low) / (q.grade || 1), W = q.grade > 0.01 ? run : Math.sqrt(q.plan); return { plane: q.id, ps, least, rain: pg > 0 && pg <= 20 * PSF && q.deg < W / FT / 50 ? 5 * PSF : 0, ridge: p.planes.some(o => o !== q && o.down[0] * q.down[0] + o.down[1] * q.down[1] < -0.95 && Math.abs(o.high - q.high) < 0.1) ? ridgeDrift(pg, ps, q.grade, run, set) : null }; });
  const drifts: RoofDrift[] = []; for (const q of p.planes) { const o = q.pts.map(v => [v[0], v[1]] as P); for (const e of edgesOf(o)) {
    if (e.len < 0.8) continue; const into: P = [-e.out[0], -e.out[1]], M: P = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2], here = q.z(...M); let steps: Array<{ z: number; ids: Plane[]; lo: number; hi: number }> = []; const at = (t: number): P => [e.a[0] + e.u[0] * t, e.a[1] + e.u[1] * t];
    // What stands beside this edge: a higher roof whose edge runs along it (its eave may lap over), found a little either side.
    for (const h of p.planes) { if (h === q) continue; for (const k of edgesOf(h.pts.map(v => [v[0], v[1]]))) { if (Math.abs(k.u[0] * e.u[0] + k.u[1] * e.u[1]) < 0.98) continue; const d = Math.abs((k.a[0] - e.a[0]) * e.out[0] + (k.a[1] - e.a[1]) * e.out[1]); if (d > 1.1) continue; const s = [k.a, k.b].map(v => (v[0] - e.a[0]) * e.u[0] + (v[1] - e.a[1]) * e.u[1]).sort((x, y) => x - y), lo = Math.max(0, s[0]), hi = Math.min(e.len, s[1]); if (hi - lo < 0.8) continue; const z = h.z(...at((lo + hi) / 2)); if (z - here < 0.3) continue; const same = steps.find(s => Math.min(s.hi, hi) - Math.max(s.lo, lo) > 0.3); if (!same) steps.push({ z, ids: [h], lo, hi }); else if (z > same.z) steps = steps.map(s => (s === same ? { z, ids: [h], lo, hi } : s)); } }
    const wall = p.walls.filter(w => w.outside && w.z1 - here > 0.3 && Math.abs(((w.a[0] - e.a[0]) * e.out[0] + (w.a[1] - e.a[1]) * e.out[1])) < 0.6 && Math.abs(((w.b[0] - e.a[0]) * e.out[0] + (w.b[1] - e.a[1]) * e.out[1])) < 0.6 && toSeg(M, w.a, w.b).d < 0.6)[0]; if (!steps.length && wall) steps = [{ z: wall.z1, ids: [], lo: 0, hi: e.len }]; for (const step of steps) {
    // Every part of the upper roof, following pieces that share an edge height.
    const up = new Set(step.ids); for (let grew = true; grew;) { grew = false; for (const h of p.planes) if (!up.has(h) && h !== q && h.low > here + 0.2 && [...up].some(u => u.pts.filter(v => h.pts.some(w => Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]) < 0.05)).length > 1)) { up.add(h); grew = true; } }
    const low = roofs[q.id], base = Math.max(low.ps, 1e-9), upper = up.size ? span([...up], M, into) : 0, lower = span([q], M, [-into[0], -into[1]]), d = stepDrift(pg, base, step.z - here, upper, lower, set); if (d) drifts.push({ ...d, low: q.id, high: step.ids[0]?.id ?? null, a: at(step.lo), b: at(step.hi), into, rise: step.z - here, upper, lower, ps: base, total: base + d.peak }); } } }
  const slides: Slide[] = [], slideLoads: SnowPicture['slideLoads'] = []; for (const q of p.planes) { if (q.grade < 2 / 12) continue; for (const e of q.eaves) { if (e.len < 0.5) continue; const run = e.share / e.len, z = (e.a[2] + e.b[2]) / 2; if (e.onto !== undefined) { const l = slidingLoad(pf, run); slideLoads.push({ low: e.onto, eave: e, load: l.load, over: l.over }); slides.push({ plane: q.id, eave: e, line: l.line, all: roofs[q.id].ps * run, reach: 0, hits: [], onto: e.onto }); continue; }
    const reach = Math.min(15 * FT, Math.max(1, throwOf(q.grade, run * Math.hypot(1, q.grade), z - p.floor))), u: P = [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len], inside = (s: P) => { const t = (s[0] - e.a[0]) * u[0] + (s[1] - e.a[1]) * u[1], d = (s[0] - e.a[0]) * e.out[0] + (s[1] - e.a[1]) * e.out[1]; return t > -0.2 && t < e.len + 0.2 && d > -1 && d < reach; }, hits: Slide['hits'] = [];
    for (const w of p.walls) if (w.outside && w.level === 0) for (const d of w.openings) { const at: P = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2]; if (d.kind === 'door' && w.out[0] * e.out[0] + w.out[1] * e.out[1] > 0.7 && inside(at)) hits.push({ what: 'door', at }); } for (const s of p.gas) if (inside(s)) hits.push({ what: 'gas meter', at: s });
    const seen = new Set<string>(); for (let t = 0.25; t < e.len; t += 0.5) for (let d = 0.1; d < reach; d += 0.3) { const s: P = [e.a[0] + u[0] * t + e.out[0] * d, e.a[1] + u[1] * t + e.out[1] * d], k = hardAt(p, s); if (k && !seen.has(k)) { seen.add(k); hits.push({ what: k, at: s }); } } slides.push({ plane: q.id, eave: e, line: slidingLoad(pf, run).line, all: roofs[q.id].ps * run, reach, hits, onto: null }); } }
  const valleys: Valley[] = []; for (const q of p.planes) for (const o of p.planes) { if (o.id <= q.id) continue; const n = q.pts.length, m = o.pts.length, same = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.03; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = q.pts[i], b = q.pts[(i + 1) % n]; if (!same(a, o.pts[(j + 1) % m]) || !same(b, o.pts[j])) continue; const l = Math.hypot(b[0] - a[0], b[1] - a[1]), out: P = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; if (q.down[0] * out[0] + q.down[1] * out[1] > 0.1 && o.down[0] * out[0] + o.down[1] * out[1] < -0.1) valleys.push({ a, b, planes: [q.id, o.id] }); } }
  return { pg, pf, density: snowDensity(pg), set, roofs, drifts, slides, valleys, slideLoads };
}
/** Load on one place of a roof, kPa: settled snow plus every drift and slide that reaches it. The picture and the numbers both ask here. */
export function snowAt(s: SnowPicture, plane: Plane, x: number, y: number): number {
  let extra = 0; for (const d of s.drifts) { if (d.low !== plane.id) continue; const e = toSeg([x, y], d.a, d.b), off = (x - d.a[0]) * d.into[0] + (y - d.a[1]) * d.into[1]; if (e.t > 0 && e.t < 1 && off >= -0.01 && off < d.w) extra = Math.max(extra, d.peak * (1 - Math.max(0, off) / d.w)); } return s.roofs[plane.id].ps + extra;
}
/** Heat through snow, W/mK, from its density in kg/m³ (Sturm and others 1997). */
export const snowConducts = (rho: number) => { const r = rho / 1000; return r < 0.156 ? 0.023 + 0.234 * r : 0.138 - 1.01 * r + 3.233 * r * r; };
export interface IceDam { /** °C where the snow meets the roof, above the rooms */ under: number; melts: boolean; /** m of snow at which melting starts */ from: number | null; /** litres a day for each metre of eave */ daily: number }
/** Whether house heat melts the bottom of the snow while the eave stays below freezing. A vented roof is colder than this. */
export function iceDam(o: { R: number; inside: number; outside: number; depth: number; rho: number; run: number }): IceDam { const k = snowConducts(o.rho), rs = o.depth / k + 0.04, T = (d: number) => o.outside + (o.inside - o.outside) * (d / k + 0.04) / (o.R + d / k + 0.04), under = T(o.depth), melts = o.outside < 0 && under > 0, need = -o.outside / o.inside * o.R - 0.04, from = o.outside < 0 ? Math.max(0, need * k) : null, q = melts ? Math.max(0, o.inside / o.R - -o.outside / rs) : 0; return { under: Math.min(0, under) || (melts ? 0 : under), melts, from, daily: q * o.run * 86400 / 334000 }; }
export { overRoof };

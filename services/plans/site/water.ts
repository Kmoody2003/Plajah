// Where rain goes: over the ground, into low spots, against walls, off roofs, along gutters and down pipes.
//   Low spots   priority flood (Barnes, Lehman and Mulla 2014): every place is raised to the level at which it would spill.
//   Peak flow   rational method, Q = C i A.
//   Pipes       Manning's formula, flowing full.
//   Gutters     level eaves gutter, outlet and vertical pipe formulas of EN 12056-3, as set out with worked examples in HR Wallingford
//               report SR 620 (2003), equations 6.3 to 6.9, 7.1, 7.2 and 10.1.
//   Moving      local inertial shallow water (Bates, Horritt and Fewtrell 2010), with friction solved exactly at each step so thin sheets do not flutter. What leaves one square enters the next, so no
//               water is made or lost: rain = lying + soaked in + run off the site + come indoors.
import { areaOf, toPoly, toSeg, within, type Ground, type P, type V3 } from './ground';
import { edgesOf, hardAt, overRoof, type Eave, type HardKind, type Placed } from './place';

export const FT = 0.3048, IN = 0.0254;
/** Share of rain that runs off. Usual textbook values; the project's civil engineer sets the real ones. */
export const RUNOFF = { roof: 0.95, hard: 0.9, soft: 0.35 };
/** m³/s from mm an hour and m². */
export const rational = (c: number, mmh: number, m2: number) => c * mmh * m2 / 3.6e6;
/** A round pipe flowing full, m³/s. n is 0.013 for concrete and aged pipe, 0.011 for smooth plastic. */
export const pipeFull = (d: number, slope: number, n = 0.013) => (slope > 0 ? 1 / n * Math.PI * d * d / 4 * (d / 4) ** (2 / 3) * Math.sqrt(slope) : 0);
export interface Gutter { name: string; kind: 'half round' | 'flat bottom'; /** mm */ top: number; sole: number; deep: number }
export const GUTTERS: Gutter[] = [{ name: '5 inch K-style', kind: 'flat bottom', top: 127, sole: 83, deep: 86 }, { name: '6 inch K-style', kind: 'flat bottom', top: 152, sole: 100, deep: 105 }, { name: '7 inch K-style', kind: 'flat bottom', top: 178, sole: 118, deep: 122 }];
/** m³/s a level gutter carries to an outlet at one end, `run` metres away. */
export function gutterCan(g: Gutter, run: number): number {
  const W = g.deep, A = g.kind === 'half round' ? Math.PI * W * W / 2 : (g.top + g.sole) / 2 * W, s = g.sole / g.top, qn = g.kind === 'half round' ? 2.78e-5 * A ** 1.25 : 3.48e-5 * (W / g.top) ** 0.25 * (0.8943 + 0.2013 * s - 0.0965 * s * s) * A ** 1.25, r = run * 1000 / W, fl = r <= 50 ? 1 : r <= 200 ? 1 - 0.2 / 150 * (r - 50) : Math.max(0.6, 0.8 - 0.2 / 300 * (r - 200)); return 0.9 * fl * qn / 1000;
}
/** m³/s through an outlet of effective width d under a head h, both mm. */
export const outletCan = (d: number, h: number, strainer = false) => (h <= d / 2 ? d * h ** 1.5 / 7500 : d * d * Math.sqrt(h) / 15000) * (strainer ? 0.5 : 1) / 1000;
/** m³/s down a vertical pipe of inside diameter d mm, one third full (Wyly and Eaton). */
export const downpipeCan = (d: number, f = 0.33) => 2.5e-4 * 0.25 ** -0.167 * d ** 2.667 * f ** 1.667 / 1000;
/** The round pipe with the same area as a rectangular one, mm. */
export const roundOf = (a: number, b: number) => Math.sqrt(4 * a * b / Math.PI);
export const DOWNPIPES = [{ name: '2 x 3 inch', d: roundOf(51, 76) }, { name: '3 x 4 inch', d: roundOf(76, 102) }];

/** Plan area draining over every eave, m², counting higher roofs that empty onto it. */
export function eaveAreas(p: Placed): Map<Eave, number> {
  const out = new Map<Eave, number>(), into = p.planes.map(() => 0); for (const q of [...p.planes].sort((a, b) => b.low - a.low)) for (const e of q.eaves) { const a = e.share + into[q.id] * e.share / q.plan; out.set(e, a); if (e.onto !== undefined) into[e.onto] += a; } return out;
}
export interface EaveFlow { eave: Eave; plane: number; area: number; flow: number; pipes: P[]; /** carried by the assumed gutter with the pipes shown, m³/s */ can: number; /** pipes needed with that gutter */ need: number }
/** Every eave that empties to the ground: its flow, and what the assumed gutter and pipes carry. */
export function eaveFlows(p: Placed, mmh: number, g = GUTTERS[0], dp = DOWNPIPES[0]): EaveFlow[] {
  const areas = eaveAreas(p), out: EaveFlow[] = []; for (const q of p.planes) if (q.grade >= 0.01) for (const e of q.eaves) { if (e.onto !== undefined || e.len < 0.5) continue; const area = areas.get(e)!, pipes = p.pipes.filter(s => toSeg(s, [e.a[0], e.a[1]], [e.b[0], e.b[1]]).d < 1.5 && p.planes.every(o => o === q || o.eaves.every(x => x.onto !== undefined || toSeg(s, [x.a[0], x.a[1]], [x.b[0], x.b[1]]).d >= toSeg(s, [e.a[0], e.a[1]], [e.b[0], e.b[1]]).d - 1e-6))), flow = rational(RUNOFF.roof, mmh, area);
    const each = (n: number) => Math.min(gutterCan(g, e.len / n), outletCan(dp.d, g.deep / 2), downpipeCan(dp.d)); let need = 1; while (need < 20 && need * each(need) < flow) need++; out.push({ eave: e, plane: q.id, area, flow, pipes, can: pipes.length * each(Math.max(1, pipes.length)), need }); } return out;
}

export interface Terrain { nx: number; ny: number; cell: number; x0: number; y0: number; z: Float64Array; /** 0 open ground, 1 building, 2 no survey */ kind: Uint8Array; hard: Uint8Array; g: Ground; notes: string[] }
export const HARDS: Array<HardKind | null> = [null, 'walk', 'drive', 'patio'];
export function terrainOf(p: Placed, g: Ground, cells = 7000): Terrain {
  let { x0, y0, x1, y1 } = g.box; const notes: string[] = []; if ((x1 - x0) * (y1 - y0) / cells > 1 && p.outline) { const xs = p.outline.map(q => q[0]), ys = p.outline.map(q => q[1]), r = 30; x0 = Math.max(x0, Math.min(...xs) - r); x1 = Math.min(x1, Math.max(...xs) + r); y0 = Math.max(y0, Math.min(...ys) - r); y1 = Math.min(y1, Math.max(...ys) + r); notes.push('The site is large, so water was followed within 30 m of the building.'); }
  const cell = Math.max(0.2, Math.sqrt((x1 - x0) * (y1 - y0) / cells)), nx = Math.max(3, Math.floor((x1 - x0) / cell)), ny = Math.max(3, Math.floor((y1 - y0) / cell)), z = new Float64Array(nx * ny), kind = new Uint8Array(nx * ny), hard = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = j * nx + i, q: P = [x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell], h = g.at(...q); if (h === null) { kind[c] = 2; z[c] = NaN; } else z[c] = h; if (p.outline && within(q, p.outline)) kind[c] = 1; else if (!kind[c]) hard[c] = Math.max(0, HARDS.indexOf(hardAt(p, q))); }
  return { nx, ny, cell, x0, y0, z, kind, hard, g, notes };
}
export const cellAt = (t: Terrain, x: number, y: number) => { const i = Math.floor((x - t.x0) / t.cell), j = Math.floor((y - t.y0) / t.cell); return i < 0 || j < 0 || i >= t.nx || j >= t.ny ? -1 : j * t.nx + i; };
export const spotOf = (t: Terrain, c: number): P => [t.x0 + (c % t.nx + 0.5) * t.cell, t.y0 + (Math.floor(c / t.nx) + 0.5) * t.cell];
/** The nearest open square to a place, going outwards. */
export function openNear(t: Terrain, q: P, reach = 2): number { let best = -1, far = reach; const r = Math.ceil(reach / t.cell), ci = Math.floor((q[0] - t.x0) / t.cell), cj = Math.floor((q[1] - t.y0) / t.cell); for (let j = Math.max(0, cj - r); j <= Math.min(t.ny - 1, cj + r); j++) for (let i = Math.max(0, ci - r); i <= Math.min(t.nx - 1, ci + r); i++) { const c = j * t.nx + i; if (t.kind[c]) continue; const s = spotOf(t, c), d = Math.hypot(s[0] - q[0], s[1] - q[1]); if (d < far) { far = d; best = c; } } return best; }
const D8 = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
export interface Pond { /** deepest place */ at: P; level: number; depth: number; area: number; volume: number; /** ground sending water here, as m² of full run-off */ feeds: number; /** touches the building */ wall: boolean; cells: number[] }
export interface Flow { level: Float64Array; /** the next square down, or -1 off the site */ to: Int32Array; /** m² of full run-off passing through */ acc: Float64Array; ponds: Pond[]; order: Int32Array }
/** Which way every square drains with the building in the way, and what is left standing. */
export function flowOver(p: Placed, t: Terrain): Flow {
  const n = t.nx * t.ny, level = Float64Array.from(t.z), to = new Int32Array(n).fill(-1), done = new Uint8Array(n), order: number[] = [], heap: number[] = [], less = (a: number, b: number) => level[a] < level[b] || (level[a] === level[b] && a < b);
  const push = (c: number) => { let i = heap.push(c) - 1; while (i) { const u = (i - 1) >> 1; if (!less(heap[i], heap[u])) break; [heap[i], heap[u]] = [heap[u], heap[i]]; i = u; } }, pop = () => { const top = heap[0], e = heap.pop()!; if (heap.length) { heap[0] = e; let i = 0; for (;;) { let m = i; for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && less(heap[k], heap[m])) m = k; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
  const next = (c: number, d: number) => { const i = c % t.nx + D8[d][0], j = Math.floor(c / t.nx) + D8[d][1]; return i < 0 || j < 0 || i >= t.nx || j >= t.ny ? -1 : j * t.nx + i; };
  /** Diagonal moves may not squeeze past a building corner. */
  const free = (c: number, d: number, m: number) => m >= 0 && !t.kind[m] && (d < 4 || (t.kind[c + D8[d][0]] !== 1 && t.kind[c + D8[d][1] * t.nx] !== 1));
  for (let c = 0; c < n; c++) if (!t.kind[c]) { let edge = false; for (let d = 0; d < 4; d++) { const m = next(c, d); if (m < 0 || t.kind[m] === 2) edge = true; } if (edge) { done[c] = 1; push(c); } }
  while (heap.length) { const c = pop(); order.push(c); for (let d = 0; d < 8; d++) { const m = next(c, d); if (!free(c, d, m) || done[m]) continue; done[m] = 1; if (t.z[m] <= level[c]) level[m] = level[c]; to[m] = c; push(m); } }
  // Anywhere not standing in water runs straight down the steepest way instead.
  for (const c of order) { let best = 0, go = -1; for (let d = 0; d < 8; d++) { const m = next(c, d); if (!free(c, d, m)) continue; const s = (level[c] - level[m]) / (d < 4 ? 1 : Math.SQRT2); if (s > best + 1e-12) { best = s; go = m; } } if (go >= 0) to[c] = go; }
  const a = t.cell * t.cell, acc = new Float64Array(n); for (const c of order) acc[c] += a * (t.hard[c] ? RUNOFF.hard : RUNOFF.soft); for (const r of roofOutlets(p, t)) for (const c of r.cells) acc[c] += r.area * RUNOFF.roof / r.cells.length; for (let i = order.length - 1; i >= 0; i--) { const c = order[i]; if (to[c] >= 0) acc[to[c]] += acc[c]; }
  const ponds: Pond[] = [], seen = new Uint8Array(n); for (const s of order) { if (seen[s] || level[s] - t.z[s] < 1e-6) continue; const cells: number[] = [], st = [s]; seen[s] = 1; let low = s, vol = 0, wall = false, feeds = 0; while (st.length) { const c = st.pop()!; cells.push(c); vol += (level[c] - t.z[c]) * a; if (t.z[c] < t.z[low]) low = c; if (to[c] < 0 || level[to[c]] - t.z[to[c]] < 1e-6) feeds = Math.max(feeds, acc[c]); for (let d = 0; d < 8; d++) { const m = next(c, d); if (m >= 0 && t.kind[m] === 1 && d < 4) wall = true; if (free(c, d, m) && !seen[m] && level[m] - t.z[m] >= 1e-6) { seen[m] = 1; st.push(m); } } } ponds.push({ at: spotOf(t, low), level: level[s], depth: level[s] - t.z[low], area: cells.length * a, volume: vol, feeds, wall, cells }); }
  return { level, to, acc, ponds: ponds.filter(q => q.depth > 0.02 && q.volume > 0.02).sort((x, y) => y.volume - x.volume), order: Int32Array.from(order) };
}
/** The way water takes from a place, down to the edge of the site. */
export function pathFrom(t: Terrain, f: Flow, c: number): number[] { const out: number[] = []; while (c >= 0 && out.length < 1e5) { out.push(c); c = f.to[c]; } return out; }
export interface Outlet { area: number; cells: number[]; at: P; /** a pipe, or water dripping off the whole eave */ pipe: boolean; can?: number; /** where it goes over when the pipe is full */ over?: number[] }
/** Where roof water meets the ground. With no pipes drawn, it falls along the eave. */
export function roofOutlets(p: Placed, t: Terrain, mmh = 100): Outlet[] {
  const out: Outlet[] = [], drip = (e: Eave) => { const s = new Set<number>(), n = Math.max(1, Math.ceil(e.len / t.cell * 1.5)); for (let i = 0; i <= n; i++) { const c = openNear(t, [e.a[0] + (e.b[0] - e.a[0]) * i / n + e.out[0] * 0.1, e.a[1] + (e.b[1] - e.a[1]) * i / n + e.out[1] * 0.1]); if (c >= 0) s.add(c); } return [...s]; };
  for (const f of eaveFlows(p, mmh)) { const over = drip(f.eave), at: P = [(f.eave.a[0] + f.eave.b[0]) / 2, (f.eave.a[1] + f.eave.b[1]) / 2]; if (!f.pipes.length) { if (over.length) out.push({ area: f.area, cells: over, at, pipe: false }); } else for (const q of f.pipes) { const c = openNear(t, q); if (c >= 0) out.push({ area: f.area / f.pipes.length, cells: [c], at: q, pipe: true, can: f.can / f.pipes.length, over }); } } return out;
}

export interface WallFall { edge: number; out: P; a: P; b: P; len: number; /** average fall over the reach, m; minus is toward the wall */ fall: number; worst: { at: P; fall: number; reach: number; need: number }; /** share of samples that do not fall enough, and that fall toward the wall */ short: number; toward: number; hard: boolean; /** the lot line or another wall cuts the ten feet short */ cut: boolean; samples: number }
/** The first ten feet out from every wall. */
export function wallFalls(p: Placed, g: Ground, boundary?: P[]): WallFall[] {
  if (!p.outline) return []; const reach = 10 * FT, out: WallFall[] = []; edgesOf(p.outline).forEach((e, i) => {
    if (e.len < 0.5) return; const n = Math.max(2, Math.round(e.len / 1)), r = { edge: i, out: e.out, a: e.a, b: e.b, len: e.len, fall: 0, worst: { at: e.a, fall: Infinity, reach, need: 0 }, short: 0, toward: 0, hard: false, cut: false, samples: 0 }; let slack = Infinity;
    for (let k = 0; k < n; k++) { const s = (k + 0.5) / n * e.len, at = (d: number): P => [e.a[0] + e.u[0] * s + e.out[0] * d, e.a[1] + e.u[1] * s + e.out[1] * d]; let R = reach, hard = 0; for (let d = 0.3; d <= reach; d += 0.2) { const q = at(d); if (within(q, p.outline!) || (boundary && boundary.length > 2 && !within(q, boundary))) { R = d; r.cut = true; break; } if (hardAt(p, q)) hard++; } if (R < 0.8) continue; const z0 = g.at(...at(0.1)), z1 = g.at(...at(R)); if (z0 === null || z1 === null) continue; let peak = -Infinity; for (let d = 0.3; d < R; d += 0.3) peak = Math.max(peak, g.at(...at(d)) ?? -Infinity);
      const paved = hard * 0.2 > R / 2, fall = (z0 - z1) * R / (R - 0.1), need = paved ? 0.02 * R : R < reach - 0.01 ? 0.02 * R : 6 * IN; r.samples++; r.fall += fall; r.hard ||= paved; if (fall < need - 0.003) r.short++; if (fall < -0.003 || peak > z0 + 0.03) r.toward++; if (fall - need < slack) { slack = fall - need; r.worst = { at: at(0), fall, reach: R, need }; } }
    if (r.samples) { r.fall /= r.samples; r.short /= r.samples; r.toward /= r.samples; out.push(r); } }); return out;
}
/** The highest and lowest ground touching the walls. */
export function groundAtWalls(p: Placed, g: Ground): { high: number; low: number; at: P } | null { if (!p.outline) return null; let high = -Infinity, low = Infinity, at: P = p.outline[0]; for (const e of edgesOf(p.outline)) for (let s = 0; s <= e.len; s += 0.5) { const q: P = [e.a[0] + e.u[0] * s + e.out[0] * 0.05, e.a[1] + e.u[1] * s + e.out[1] * 0.05], z = g.at(...q); if (z === null) continue; if (z > high) { high = z; at = q; } low = Math.min(low, z); } return Number.isFinite(high) ? { high, low, at } : null; }
/** Steepest and flattest stretches of a line on the ground, over pieces at least `step` long. */
export function gradesAlong(pts: V3[], g: Ground | null, step = 2): { steep: number; flat: number; length: number; back: number } | null {
  const z = (q: V3) => (pts.some(p => p[2]) ? q[2] : g?.at(q[0], q[1]) ?? null), fine: V3[] = []; for (let i = 0; i + 1 < pts.length; i++) { const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]), n = Math.max(1, Math.round(L / step)); for (let k = i ? 1 : 0; k <= n; k++) fine.push([0, 1, 2].map(a => pts[i][a] + (pts[i + 1][a] - pts[i][a]) * k / n) as V3); } const h = fine.map(z); if (h.some(v => v === null) || h.length < 2) return null; let steep = 0, flat = Infinity, length = 0, back = 0; const dir = Math.sign(h.at(-1)! - h[0]!) || 1; for (let i = 0; i + 1 < fine.length; i++) { const L = Math.hypot(fine[i + 1][0] - fine[i][0], fine[i + 1][1] - fine[i][1]); if (L < 0.2) continue; const s = (h[i + 1]! - h[i]!) / L; length += L; steep = Math.max(steep, Math.abs(s)); flat = Math.min(flat, s * dir); if (s * dir < -0.001) back += L; } return { steep, flat, length, back };
}

/** Cube root by a first guess from the number's own bits and two Newton steps: right to 1 part in 10,000, and several times faster here. */
const bitF = new Float32Array(1), bitI = new Int32Array(bitF.buffer);
export const root3 = (v: number) => { bitF[0] = v; bitI[0] = (bitI[0] / 3 | 0) + 709921077; let y = bitF[0]; y = (2 * y + v / (y * y)) / 3; return (2 * y + v / (y * y)) / 3; };
export interface Tally { /** all m³ */ rain: number; lying: number; soaked: number; off: number; indoors: number }
/** Flow through one side between two open squares. */
function face(h: Float64Array, z: Float64Array, rough: Float64Array, g2: number, g3: number, q: number, c: number, d: number): number { const zc = z[c], zd = z[d], e0 = zc + h[c], e1 = zd + h[d], hf = (e0 > e1 ? e0 : e1) - (zc > zd ? zc : zd); if (hf < 1e-5) return 0; const n = (rough[c] + rough[d]) / 2, push = q - g2 * hf * (e1 - e0), v = 2 * push / (1 + Math.sqrt(1 + 4 * g3 * n * n * Math.abs(push) / (hf * hf * root3(hf)))), m = hf * Math.sqrt(9.81 * hf); return v > m ? m : v < -m ? -m : v; }
/** Off the edge of the survey: the ground is taken to carry on at the slope it has there. `i` is the next square inland. */
function leave(f: Flood, c: number, i: number): number { const h = f.h[c], { z, kind, cell } = f.t; if (h < 1e-5) return 0; const s = i >= 0 && i < z.length && !kind[i] ? (z[i] - z[c]) / cell : 0; return Math.min(h * root3(h) ** 2 * Math.sqrt(Math.max(s, 0.002)) / f.rough[c], h * Math.sqrt(9.81 * h)); }
/** Moves the water and says how much left the site. `row` skips the extra side at the end of each row. */
function move(q: Float64Array, type: Uint8Array, h: Float64Array, out: Float64Array, k: number, row: number, back: number): number { let off = 0; for (let f = 0; f < q.length; f++) { const w = type[f]; if (!w || !q[f]) continue; const R = row ? f - Math.floor(f / row) : f, L = R - back; let v = q[f]; v = q[f] = v * out[v > 0 ? L : R]; v *= k; if (w !== 3) h[L] -= v; if (w !== 2) h[R] += v; if (w > 1) off += Math.abs(v); } return off; }
/** Rain falling and water moving, step by step. */
export class Flood {
  readonly h: Float64Array; readonly qx: Float64Array; readonly qy: Float64Array; time = 0; rained = 0; soaked = 0; off = 0; indoors = 0; private readonly out: Float64Array; private readonly outlets: Outlet[]; private readonly doors: Array<{ c: number; sill: number; w: number }> = []; readonly rough: Float64Array; private readonly fx: Uint8Array; private readonly fy: Uint8Array;
  constructor(readonly p: Placed, readonly t: Terrain) {
    const n = t.nx * t.ny; this.h = new Float64Array(n); this.qx = new Float64Array((t.nx + 1) * t.ny); this.qy = new Float64Array(t.nx * (t.ny + 1)); this.out = new Float64Array(n); this.outlets = roofOutlets(p, t); this.rough = Float64Array.from(t.hard, v => (v ? 0.015 : 0.05));
    // What each side of a square is: 0 shut, 1 open both ways, 2 the edge with land before it, 3 the edge with land after it.
    const sort = (l: number, r: number) => (!l && !r ? 1 : !l && r === 2 ? 2 : !r && l === 2 ? 3 : 0); this.fx = Uint8Array.from(this.qx, (_, f) => { const i = f % (t.nx + 1), c = Math.floor(f / (t.nx + 1)) * t.nx + i; return sort(i ? t.kind[c - 1] : 2, i < t.nx ? t.kind[c] : 2); }); this.fy = Uint8Array.from(this.qy, (_, f) => { const j = Math.floor(f / t.nx); return sort(j ? t.kind[f - t.nx] : 2, j < t.ny ? t.kind[f] : 2); });
    if (p.floorKnown) for (const w of p.walls) if (w.outside && w.level === 0) for (const o of w.openings) { const k = Math.max(1, Math.round(o.width / t.cell)), hit = new Set<number>(); for (let i = 0; i < k; i++) { const f = (i + 0.5) / k, c = openNear(t, [o.a[0] + (o.b[0] - o.a[0]) * f + w.out[0] * w.thick / 2, o.a[1] + (o.b[1] - o.a[1]) * f + w.out[1] * w.thick / 2], 1); if (c >= 0) hit.add(c); } for (const c of hit) this.doors.push({ c, sill: o.sill, w: o.width / hit.size }); }
  }
  lying() { let s = 0; for (const v of this.h) s += v; return s * this.t.cell ** 2; }
  tally(): Tally { return { rain: this.rained, lying: this.lying(), soaked: this.soaked, off: this.off, indoors: this.indoors }; }
  /** Moves on by `seconds` of storm at `mmh`. */
  run(seconds: number, mmh: number) { let left = seconds; while (left > 1e-9) { let top = 0.01; for (const v of this.h) if (v > top) top = v; const dt = Math.min(left, 0.6 * this.t.cell / Math.sqrt(9.81 * top), 5); this.step(dt, mmh); left -= dt; } }
  step(dt: number, mmh: number) {
    const { t, h, qx, qy, out, rough } = this, { nx, ny, cell, z, kind } = t, a = cell * cell, r = mmh / 3.6e6 * dt, g2 = 9.81 * dt / cell, g3 = 9.81 * dt;
    if (mmh > 0) { for (let c = 0; c < h.length; c++) if (!kind[c]) { const k = t.hard[c] ? RUNOFF.hard : RUNOFF.soft; h[c] += r * k; this.soaked += r * (1 - k) * a; this.rained += r * a; }
      for (const o of this.outlets) { const v = r * o.area, run = v * RUNOFF.roof, most = o.can === undefined ? run : Math.min(run, o.can * dt); this.rained += v; this.soaked += v - run; for (const c of o.cells) h[c] += most / o.cells.length / a; const over = o.over?.length ? o.over : o.cells; for (const c of over) h[c] += (run - most) / over.length / a; } }
    const { fx, fy } = this; out.fill(0); for (let j = 0, f = 0; j < ny; j++) for (let i = 0; i <= nx; i++, f++) { const k = fx[f]; if (!k) continue; const R = f - j, L = R - 1, q = qx[f] = k === 1 ? face(h, z, rough, g2, g3, qx[f], L, R) : k === 2 ? leave(this, L, i > 1 ? L - 1 : -1) : -leave(this, R, i < nx - 1 ? R + 1 : -1); if (q > 0) out[L] += q; else if (q < 0) out[R] -= q; }
    for (let f = 0; f < fy.length; f++) { const k = fy[f]; if (!k) continue; const R = f, L = f - nx, q = qy[f] = k === 1 ? face(h, z, rough, g2, g3, qy[f], L, R) : k === 2 ? leave(this, L, L - nx) : -leave(this, R, R + nx); if (q > 0) out[L] += q; else if (q < 0) out[R] -= q; }
    // No square may send out more than it holds.
    const k = dt / cell; for (let c = 0; c < h.length; c++) out[c] = out[c] * k > h[c] ? h[c] / (out[c] * k) : 1;
    this.off += move(qx, fx, h, out, k, nx + 1, 1) * a + move(qy, fy, h, out, k, 0, nx) * a;
    for (let c = 0; c < h.length; c++) if (h[c] < 0) h[c] = 0; // rounding only, of the order of 1e-18 m
    for (const d of this.doors) { const H = z[d.c] + h[d.c] - d.sill; if (H <= 0) continue; const v = Math.min(1.7 * d.w * H ** 1.5 * dt, Math.min(H, h[d.c]) * a); h[d.c] -= v / a; this.indoors += v; }
    this.time += dt;
  }
}
/** The drop that a long pipe run needs to carry a flow, and what it does carry. */
export function pipeRun(pts: V3[], code: string): { d: number | null; slope: number; length: number } { const m = /(\d+(?:\.\d+)?)\s*(mm|in|")/i.exec(code), L = pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0); return { d: m ? Number(m[1]) * (/mm/i.test(m[2]) ? 0.001 : IN) : null, slope: L ? Math.abs(pts[0][2] - pts.at(-1)![2]) / L : 0, length: L }; }
export { areaOf, overRoof, toPoly };

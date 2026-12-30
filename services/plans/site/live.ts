// The live view's numbers and motion, worked out away from the screen. Rain uses the same ground, roof and pond answers as the findings,
// snow the same roof loads, and wind the same frame, so what is seen and what is said come from one place.
import { FrameMotion, noLoad } from '../../mech/frame';
import type { Climate, ProjectFacts } from '../types';
import { sayIn, study, type Finding, type Say, type Study } from './checks';
import { SNOW_ASSUMED, snowOn, type SnowPicture } from './snow';
import { Flood, type Pond, type Tally, type Terrain } from './water';
import type { Bar, Structure } from './structure';
import type { Warmth, Light } from './warmth';

export type Mode = 'rain' | 'snow' | 'wind' | 'sun' | 'heat' | 'load';
export interface Turn { mode: Mode; /** mm an hour */ rain: number; /** kPa on the ground */ snow: number; roof: 'shingle' | 'metal'; /** m/s gust */ wind: number; way: 0 | 1; month: number; hour: number; /** share of the full floor load */ load: number }
export const startTurn = (c: Climate, mode: Mode): Turn => ({ mode, rain: c.rain.value || 50, snow: c.snow.value, roof: 'shingle', wind: c.wind.value, way: 1, month: 12, hour: 10, load: 1 });
export interface Reading { label: string; value: string; bad?: boolean }
/** What the picture needs, with nothing that cannot be sent between threads. */
export interface Scene { terrain: Omit<Terrain, 'g'> | null; ponds: Pond[]; snow: SnowPicture | null; bars: Bar[]; spans: Structure['spans']; wind: Structure['wind']; period: number | null; warmth: Warmth | null; light: Light[]; findings: Finding[]; feet: boolean; levels: number }
export const sceneOf = (s: Study): Scene => ({ terrain: s.terrain && { nx: s.terrain.nx, ny: s.terrain.ny, cell: s.terrain.cell, x0: s.terrain.x0, y0: s.terrain.y0, z: s.terrain.z, kind: s.terrain.kind, hard: s.terrain.hard, notes: s.terrain.notes }, ponds: s.flow?.ponds ?? [], snow: s.snow, bars: s.structure?.bars ?? [], spans: s.structure?.spans ?? [], wind: s.structure?.wind ?? null, period: s.structure?.sway?.period ?? null, warmth: s.warmth, light: s.light, findings: s.findings, feet: s.feet, levels: s.placed.levels.length });

export interface WaterTick { /** depth, m */ h: Float32Array; /** speed, m/s */ vx: Float32Array; vy: Float32Array; tally: Tally; minutes: number; /** m above the floor at the wettest wall; minus is below */ above: number | null; behind: boolean }
export interface SnowTick { picture: SnowPicture; /** kN a metre landed below each slide, in the picture's order */ piles: number[]; /** 0 to 1 while a roof is letting go */ going: number[]; tally: SnowTally; share: number }
export interface WindTick { /** movement of each floor's top, m, east and north */ lean: Array<[number, number]>; gust: number; top: number }
/** kN over the whole roof. Fallen = lying on the roof + slid off + blown away. */
export interface SnowTally { fallen: number; roof: number; slid: number; blown: number }
export interface Tick { water?: WaterTick; snow?: SnowTick; wind?: WindTick; read: Reading[] }

/** Snow building up over the roof and, on metal, letting go. */
export class SnowFall {
  pg = 0; readonly piles: number[]; readonly going: number[]; /** ground snow at which each roof piece was last cleared */ private readonly since: number[]; slid = 0;
  constructor(readonly s: Study) { const n = s.snow?.slides.length ?? 0; this.piles = Array(n).fill(0); this.going = Array(n).fill(0); this.since = s.placed.planes.map(() => 0); }
  /** What each piece of roof carries now: it only counts the snow that fell since it last let go. */
  picture(): SnowPicture { const { s } = this, c = s.facts.climate, set = s.snow?.set ?? SNOW_ASSUMED, now = snowOn(s.placed, { ...c, snow: { ...c.snow, value: this.pg } }, set); for (const r of now.roofs) if (this.since[r.plane]) r.ps *= Math.max(0, 1 - this.since[r.plane] / Math.max(this.pg, 1e-9)); return now; }
  weigh(p: SnowPicture): number { return p.roofs.reduce((t, r) => t + r.ps * this.s.placed.planes[r.plane].plan, 0) + p.drifts.reduce((t, d) => t + d.peak * d.w / 2 * Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), 0); }
  step(dt: number, want: number, metal: boolean): SnowTick {
    if (want < this.pg - 1e-6) { this.pg = 0; this.piles.fill(0); this.going.fill(0); this.since.fill(0); this.slid = 0; } this.pg = Math.min(want, this.pg + Math.max(want, 0.3) * dt / 18); const pic = this.picture(), slides = pic.slides;
    slides.forEach((x, i) => { if (this.going[i] > 0) { this.going[i] += dt / 1.6; if (this.going[i] >= 1) { this.going[i] = 0; const load = pic.roofs[x.plane].ps * x.eave.share; this.piles[i] += load / x.eave.len; this.slid += load; this.since[x.plane] = this.pg; } } else if (metal && pic.roofs[x.plane].ps > 0.45) this.going[i] = 1e-6; });
    const picture = this.picture(), fallen = this.pg * this.s.placed.planes.reduce((t, q) => t + q.plan, 0), roof = this.weigh(picture); return { picture, piles: [...this.piles], going: [...this.going], tally: { fallen, roof, slid: this.slid, blown: fallen - roof - this.slid }, share: want ? this.pg / want : 1 };
  }
}
/** Wind that rises and falls between about a third and all of the gust speed. */
export const gustAt = (t: number) => 0.72 + 0.15 * Math.sin(0.9 * t) + 0.08 * Math.sin(2.3 * t + 1) + 0.05 * Math.sin(5.1 * t + 2);
export class Live {
  readonly s: Study; private flood: Flood | null = null; private snow: SnowFall | null = null; private move: FrameMotion | null = null; private t = 0;
  constructor(f: ProjectFacts) { this.s = study(f); }
  restart() { this.flood = null; this.snow = null; this.move = null; this.t = 0; }
  step(dt: number, k: Turn, budget = 30): Tick {
    const { s } = this, say = sayIn(s.feet), p = s.placed;
    if (k.mode === 'rain') {
      if (!s.terrain) return { read: [{ label: 'Water', value: 'Add a survey to see where it goes' }] }; const w = this.flood ??= new Flood(p, s.terrain), t = s.terrain, until = performance.now() + budget; let left = dt * 60; while (left > 0 && performance.now() < until) { const d = Math.min(4, left); w.run(d, k.rain); left -= d; }
      const n = w.h.length, h = new Float32Array(n), vx = new Float32Array(n), vy = new Float32Array(n); let above = -Infinity, deep = 0; for (let j = 0, c = 0; j < t.ny; j++) for (let i = 0; i < t.nx; i++, c++) { if (t.kind[c]) continue; const d = h[c] = w.h[c]; if (d > 5e-4) { const f = j * (t.nx + 1) + i; vx[c] = (w.qx[f] + w.qx[f + 1]) / 2 / d; vy[c] = (w.qy[c] + w.qy[c + t.nx]) / 2 / d; } if (d > 0.005 && (t.kind[c + 1] === 1 || t.kind[c - 1] === 1 || t.kind[c + t.nx] === 1 || t.kind[c - t.nx] === 1)) { above = Math.max(above, t.z[c] + d - p.floor); deep = Math.max(deep, d); } }
      const tally = w.tally(), floor = p.rooms.filter(r => r.level === 0).reduce((a, r) => a + r.area, 0); return { water: { h, vx, vy, tally, minutes: w.time / 60, above: p.floorKnown && above > -Infinity ? above : null, behind: left > 0 }, read: [{ label: 'Rain so far', value: `${say.n(w.time / 60)} min` }, { label: 'Deepest at a wall', value: deep > 0.005 ? say.len(deep) : 'Dry' }, ...(p.floorKnown ? [{ label: 'Water against the floor', value: above > -Infinity ? `${say.len(Math.abs(above))} ${above > 0 ? 'above' : 'below'}` : 'None', bad: above > 0 }] : []), { label: 'Come indoors', value: tally.indoors > 1e-3 ? `${say.water(tally.indoors)}${floor ? `, ${say.len(tally.indoors / floor)} deep` : ''}` : 'None', bad: tally.indoors > 1e-3 }, { label: 'Soaked in', value: say.water(tally.soaked) }, { label: 'Run off the site', value: say.water(tally.off) }] };
    }
    if (k.mode === 'snow') { if (!s.snow) return { read: [{ label: 'Snow', value: 'Add a roof to see how it loads' }] }; const f = this.snow ??= new SnowFall(s), x = f.step(dt, k.snow, k.roof === 'metal'), top = x.picture.drifts.reduce((a, d) => Math.max(a, d.total), 0), even = Math.max(...x.picture.roofs.map(r => r.ps)); return { snow: x, read: [{ label: 'Lying on the ground', value: say.len(x.picture.pg / Math.max(x.picture.density, 1e-9)) }, { label: 'On the roof, evenly', value: say.load(even) }, { label: 'Deepest drift', value: top ? say.load(top) : 'None', bad: top > even * 1.75 }, { label: 'Slid off so far', value: x.tally.slid ? (s.feet ? `${say.n(x.tally.slid * 224.809)} pounds` : `${say.n(x.tally.slid / 9.81, 1)} tonnes`) : 'None' }] }; }
    if (k.mode === 'wind') { const st = s.structure, sw = st?.sway, w = st?.wind; if (!sw || !w) return { read: [{ label: 'Wind', value: 'Add floor plans to see how it leans' }] }; const m = this.move ??= new FrameMotion(sw.frame, sw.modes, 0.03); this.t += dt; const g = k.wind * gustAt(this.t), way = w.ways[k.way], F = noLoad(sw.frame), nodes = sw.frame.model.nodes, held = sw.frame.model.held, free = nodes.map((n, i) => ({ n, i })).filter(o => !held[o.i]), sum = free.reduce((a, o) => a + o.n[1], 0), push = way.push * (g / Math.max(1, s.facts.climate.wind.value)) ** 2 * 0.75; for (const o of free) { const q = push * o.n[1] / sum; F[o.i * 6] += way.dir[0] * q; F[o.i * 6 + 2] -= way.dir[1] * q; }
      let u = noLoad(sw.frame); for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.02) u = m.step(Math.min(0.02, left), F); const lean = p.levels.map((l, i): [number, number] => { const z = (p.levels[i + 1]?.z ?? l.z + l.height) - p.floor, on = free.filter(o => Math.abs(o.n[1] - z) < 0.3); return on.length ? [on.reduce((a, o) => a + u[o.i * 6], 0) / on.length, -on.reduce((a, o) => a + u[o.i * 6 + 2], 0) / on.length] : [0, 0]; }), top = Math.max(...lean.map(l => Math.hypot(...l)));
      return { wind: { lean, gust: g, top }, read: [{ label: 'Gust now', value: say.speed(g) }, { label: 'Push on the building', value: s.feet ? `${say.n(push / 0.75 / 4.44822)} pounds` : `${say.n(push / 0.75 / 1000)} kN` }, { label: 'Lean at the top', value: say.len(top), bad: top > sw.top / 400 }, { label: 'Sways', value: `${say.n(1 / sw.period, 1)} times a second` }] }; }
    return { read: [] };
  }
}
/** Numbers for the views that stand still. */
export function stillRead(s: Scene, k: Turn, sun?: { altitude: number; azimuth: number; up: number | null; down: number | null; rooms: Array<{ name: string; hours: number }> }): Reading[] {
  const say: Say = sayIn(s.feet), clock = (h: number | null) => (h === null ? '' : `${Math.floor(h) % 12 || 12}:${String(Math.floor(h % 1 * 60)).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`);
  if (k.mode === 'heat') return s.warmth ? [{ label: 'Lost on the coldest day', value: say.heat(s.warmth.peak) }, ...[...s.warmth.parts].sort((a, b) => b.ua - a.ua).map(q => ({ label: q.name, value: `${say.n(q.share * 100)}%` }))] : [{ label: 'Heat', value: 'Add floor plans to work it out' }];
  if (k.mode === 'load') { if (!s.bars.length) return [{ label: 'Floors', value: 'Add floor plans to work it out' }]; const j = s.bars.filter(b => b.kind === 'joist'), top = (kind: Bar['kind']) => Math.max(0, ...s.bars.filter(b => b.kind === kind).map(b => b.dead + b.live * k.load)), sag = Math.max(0, ...j.map(b => b.sag * k.load)); return [{ label: 'On the floors', value: say.load(1.915 * k.load) }, { label: 'Hardest working joist', value: `${say.n(top('joist') * 100)}%`, bad: top('joist') > 1 }, { label: 'Its sag', value: say.len(sag) }, { label: 'Hardest working lintel', value: `${say.n(top('header') * 100)}%`, bad: top('header') > 1 }, { label: 'Hardest working stud', value: `${say.n(top('stud') * 100)}%`, bad: top('stud') > 1 }]; }
  if (k.mode === 'sun' && sun) return [{ label: 'Sun', value: sun.altitude > 0 ? `${say.n(sun.altitude)}° up, in the ${['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(sun.azimuth / 45) % 8]}` : 'Down' }, { label: 'Sunrise and sunset', value: sun.up === null ? 'None' : `${clock(sun.up)} to ${clock(sun.down)}` }, ...sun.rooms.map(r => ({ label: `Sun in ${r.name}`, value: `${say.n(r.hours, 1)} hours` }))];
  return [];
}

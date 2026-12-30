// Heat out through every surface, a year of heating, where damp could settle inside a wall, and how much light rooms get.
//   Loss        U x area x temperature difference; air leaking in at 0.33 W for each m³ an hour and degree; slab edge by the length of the edge.
//   Year        heating degree days, base 18 °C. Sun and people, which cut the bill, are left out, so this is on the high side.
//   Damp        the Glaser method as in ISO 13788: steady heat and vapour through each layer. Rain, stored water and air leaks are left out.
//   Sun         services/cad/sun.ts over the building's own solids.
import { PRESETS } from '../../architecture/solar';
import { daySteps, facing, studySun, type Pane, type SunPlace, type Tris } from '../../cad/sun';
import type { Climate, ProjectFacts } from '../types';
import { areaOf, type P } from './ground';
import { edgesOf, type Placed } from './place';

/** W/m²K. Edge is W for each metre of slab edge and degree. */
export interface Skin { wall: number; roof: number; window: number; door: number; edge: number; /** air changes an hour */ air: number; inside: number }
/** Roughly what a new house in a cold US climate is built to. Used only when nobody has said. */
export const SKIN_ASSUMED: Skin = { wall: 0.28, roof: 0.15, window: 1.7, door: 1.7, edge: 0.9, air: 0.3, inside: 20 };
export interface Part { name: 'Walls' | 'Windows' | 'Doors' | 'Roof' | 'Floor edge' | 'Air leaking in'; area: number; /** W/K */ ua: number; share: number }
export interface Warmth { parts: Part[]; ua: number; /** W on the coldest design day */ peak: number; /** kWh a year, or null without degree days */ year: number | null; skin: Skin }
export function heatLoss(p: Placed, c: Climate, skin = SKIN_ASSUMED): Warmth | null {
  const out = p.walls.filter(w => w.outside); if (!out.length || !p.outline) return null; let wall = 0, win = 0, door = 0; for (const w of out) { let g = w.len * (w.z1 - w.z0); for (const o of w.openings) { const a = o.width * (o.head - o.sill); g -= a; if (o.kind === 'window') win += a; else door += a; } wall += Math.max(0, g); }
  const plan = Math.abs(areaOf(p.outline)), roof = plan, edge = edgesOf(p.outline).reduce((s, e) => s + e.len, 0), vol = p.levels.reduce((s, l, i) => s + p.rooms.filter(r => r.level === i).reduce((t, r) => t + r.area, 0) * l.height, 0) || plan * (p.levels[0]?.height ?? 2.7), parts = ([['Walls', wall, wall * skin.wall], ['Windows', win, win * skin.window], ['Doors', door, door * skin.door], ['Roof', roof, roof * skin.roof], ['Floor edge', edge, edge * skin.edge], ['Air leaking in', vol, 0.33 * skin.air * vol]] as Array<[Part['name'], number, number]>).map(([name, area, ua]) => ({ name, area, ua, share: 0 })), ua = parts.reduce((s, q) => s + q.ua, 0); for (const q of parts) q.share = q.ua / ua;
  return { parts, ua, peak: ua * Math.max(0, skin.inside - c.cold.value), year: c.heating ? ua * c.heating.value * 24 / 1000 : null, skin };
}
/** Pressure of saturated vapour, Pa, over water above freezing and ice below (ISO 13788). */
export const soaked = (t: number) => 610.5 * Math.exp(t >= 0 ? 17.269 * t / (237.3 + t) : 21.875 * t / (265.5 + t));
export interface Layer { name: string; /** m */ d: number; /** W/mK */ k: number; /** times more resistant to vapour than still air */ mu: number }
export interface Damp { /** from inside to outside, at each face between layers */ temp: number[]; vapour: number[]; most: number[]; /** face numbers where water settles, and grams a day for each m² */ wet: Array<{ face: number; between: string; gramsDay: number }>; u: number }
export function glaser(layers: Layer[], o: { inside: number; outside: number; rhIn: number; rhOut: number; ri?: number; ro?: number }): Damp {
  const ri = o.ri ?? 0.13, ro = o.ro ?? 0.04, rs = layers.map(l => l.d / l.k), R = ri + ro + rs.reduce((a, b) => a + b, 0), q = (o.inside - o.outside) / R, temp = [o.inside - q * ri]; for (const r of rs) temp.push(temp.at(-1)! - q * r); const sd = [0]; for (const l of layers) sd.push(sd.at(-1)! + l.d * l.mu); const most = temp.map(soaked), pi = soaked(o.inside) * o.rhIn, pe = soaked(o.outside) * o.rhOut, n = layers.length;
  // The vapour line is the tightest string from inside to outside that never rises above what the air can hold.
  const vapour = most.map(() => 0), keep = [0]; vapour[0] = pi; vapour[n] = pe; let i = 0; while (i < n) { let to = n, slope = (pe - vapour[i]) / (sd[n] - sd[i]); for (let j = i + 1; j < n; j++) { const s = (most[j] - vapour[i]) / (sd[j] - sd[i]); if (s < slope - 1e-12) { slope = s; to = j; } } for (let j = i + 1; j <= to; j++) vapour[j] = vapour[i] + slope * (sd[j] - sd[i]); keep.push(to); i = to; }
  const D = 2e-10, wet = keep.slice(1, -1).map((f, k) => { const a = keep[k], b = keep[k + 2], g = D * ((vapour[a] - vapour[f]) / (sd[f] - sd[a]) - (vapour[f] - vapour[b]) / (sd[b] - sd[f])); return { face: f, between: `${layers[f - 1].name} and ${layers[f].name}`, gramsDay: g * 86400 * 1000 }; }).filter(w => w.gramsDay > 1e-6); return { temp, vapour, most, wet, u: 1 / R };
}
/** Where the building is, if the project's place can be found: "42.3, -83.0" or a city we know. Otherwise a stand-in, marked. */
/** Hours from UTC: worked from longitude, except where the eastern US keeps New York time further west than the sun would. */
const zoneOf = (lat: number, lon: number) => (lat > 24 && lat < 49 && lon < -67 && lon > -85 ? -5 : Math.round(lon / 15));
export function sunPlace(f: ProjectFacts): SunPlace & { known: boolean; name: string } { const s = f.climate.place ?? '', m = /(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)/.exec(s); if (m && Math.abs(+m[1]) <= 90) return { lat: +m[1], lon: +m[2], zone: zoneOf(+m[1], +m[2]), north: 0, known: true, name: s }; const c = PRESETS.find(q => s.toLowerCase().includes(q.name.toLowerCase())); return c ? { lat: c.lat, lon: c.lon, zone: c.tz, north: 0, known: true, name: c.name } : { lat: 42, lon: -83, zone: -5, north: 0, known: false, name: 'latitude 42 north' }; }
/** Walls and roof as triangles, with holes at the windows, for shadows and light. */
export function solidsOf(p: Placed): { tris: Tris; panes: Array<Pane & { wall: string; room: number; area: number }> } {
  const pos: number[] = [], own: number[] = []; let id = 1; const quad = (a: number[], b: number[], c: number[], d: number[], o: number) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); own.push(o, o); }, panes: Array<Pane & { wall: string; room: number; area: number }> = [];
  for (const w of p.walls) { const u: P = [(w.b[0] - w.a[0]) / w.len, (w.b[1] - w.a[1]) / w.len], me = id++, piece = (s0: number, s1: number, z0: number, z1: number) => { if (s1 - s0 < 0.01 || z1 - z0 < 0.01) return; const a = [w.a[0] + u[0] * s0, w.a[1] + u[1] * s0], b = [w.a[0] + u[0] * s1, w.a[1] + u[1] * s1]; quad([...a, z0], [...b, z0], [...b, z1], [...a, z1], me); }; let c = 0; for (const o of [...w.openings].sort((a, b) => Math.hypot(a.a[0] - w.a[0], a.a[1] - w.a[1]) - Math.hypot(b.a[0] - w.a[0], b.a[1] - w.a[1]))) { const s = Math.hypot(o.a[0] - w.a[0], o.a[1] - w.a[1]); piece(c, s, w.z0, w.z1); piece(s, s + o.width, w.z0, o.sill); piece(s, s + o.width, o.head, w.z1); c = s + o.width; if (o.kind === 'window' && w.outside) { const M: P = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], inn: P = [M[0] - w.out[0] * (w.thick / 2 + 0.2), M[1] - w.out[1] * (w.thick / 2 + 0.2)]; panes.push({ id: me, name: o.id, at: [M[0], M[1], (o.sill + o.head) / 2], out: [w.out[0], w.out[1], 0], wall: w.id, room: p.rooms.findIndex(r => r.level === w.level && inside(inn, r.net)), area: o.width * (o.head - o.sill) }); } } piece(c, w.len, w.z0, w.z1); }
  for (const q of p.planes) { const me = id++; for (let i = 1; i + 1 < q.pts.length; i++) { pos.push(...q.pts[0], ...q.pts[i], ...q.pts[i + 1]); own.push(me); } } return { tris: { pos: Float32Array.from(pos), owner: Int32Array.from(own) }, panes };
}
const inside = (p: P, o: P[]) => { let c = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) if (o[i][1] > p[1] !== o[j][1] > p[1] && p[0] < (o[j][0] - o[i][0]) * (p[1] - o[i][1]) / (o[j][1] - o[i][1]) + o[i][0]) c = !c; return c; };
export interface Light { room: number; name: string; floor: number; glass: number; /** hours of sun on its best window, shortest day */ winter: number }
/** Glass against floor for every room with an outside window, and winter sun. */
export function lightOf(p: Placed, at: SunPlace): Light[] { if (!p.rooms.length || !p.outline) return []; const { tris, panes } = solidsOf(p), xs = p.outline.map(q => q[0]), ys = p.outline.map(q => q[1]), day = daySteps(at, at.lat >= 0 ? 12 : 6, 21, 0.5), s = studySun(tris, day.rays, day.hours, { x: Math.min(...xs), y: Math.min(...ys), w: 1, h: 1, ground: p.floor }, panes.map(q => (p.walls.length ? q : facing(tris, q))), 4); return p.rooms.map((r, i) => { const mine = panes.map((q, k) => ({ q, h: s.panes[k].hours })).filter(o => o.q.room === i); return { room: i, name: r.name, floor: r.area, glass: mine.reduce((t, o) => t + o.q.area, 0), winter: Math.max(0, ...mine.map(o => o.h)) }; }); }

// The building where it stands: walls, openings, rooms and roof from the model, turned and moved onto the surveyed outline.
// Everything downstream (water, snow, structure, warmth, the 3D picture) reads this one description, so they cannot disagree.
import { MM_PER_UNIT, type CadModel } from '../../cad/model';
import { levelsOf, levelView, storeyHeight } from '../../cad/levels';
import { detectRooms, footprints } from '../../cad/rooms';
import { roofsOf } from '../../cad/roofStairs';
import type { ProjectFacts } from '../types';
import { groundsOf, areaOf, toPoly, toSeg, within, type P, type V3 } from './ground';

export interface Opening { id: string; kind: 'door' | 'window' | 'opening'; a: P; b: P; width: number; sill: number; head: number }
export interface PlacedWall { id: string; level: number; a: P; b: P; len: number; z0: number; z1: number; thick: number; outside: boolean; /** points outdoors for an outside wall */ out: P; openings: Opening[] }
export interface Eave { a: V3; b: V3; len: number; out: P; /** plan area draining over it, m² */ share: number; /** a lower roof it empties onto */ onto?: number }
export interface Plane { id: number; name: string; pts: V3[]; /** rise over run */ grade: number; deg: number; down: P; plan: number; area: number; low: number; high: number; eaves: Eave[]; /** height at a place */ z(x: number, y: number): number }
export interface RoomAt { level: number; name: string; net: P[]; area: number }
export type HardKind = 'walk' | 'drive' | 'patio'; export interface Hard { kind: HardKind; pts: V3[]; closed: boolean; width: number }
export interface Placed {
  outline: P[] | null; /** where the outline came from */ outlineFrom: 'survey' | 'model' | null; floor: number; floorKnown: boolean; levels: Array<{ id: string; name: string; z: number; height: number }>; walls: PlacedWall[]; rooms: RoomAt[]; planes: Plane[]; roofFrom: 'given' | 'model' | null;
  hard: Hard[]; pipes: P[]; gas: P[]; swales: Array<{ pts: V3[]; code: string }>; drains: Array<{ pts: V3[]; code: string }>;
  /** how the model was laid on the survey */ fit: { turn: number; dx: number; dy: number; /** mean miss of the corners, m */ miss: number; ratio: number; /** it would fit as well another way round */ unsure: boolean } | null; toSite(p: ArrayLike<number>): P; notes: string[];
}
const unit = (a: P, b: P): P => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
const mid = (o: P[]): P => { const A = areaOf(o) || 1; let x = 0, y = 0; o.forEach((p, i) => { const q = o[(i + 1) % o.length], c = p[0] * q[1] - q[0] * p[1]; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; }); return [x / 6 / A, y / 6 / A]; };
export const ccw = (o: P[]) => (areaOf(o) >= 0 ? o : [...o].reverse());
/** Turn and move `m` so its corners meet `s`. Leaves it alone when it already does. */
export function fitOutline(m: P[], s: P[]) {
  const miss = (o: P[]) => (o.reduce((t, p) => t + toPoly(p, s).d, 0) / o.length + s.reduce((t, p) => t + toPoly(p, o).d, 0) / s.length) / 2, ratio = Math.abs(areaOf(m) / areaOf(s)), here = miss(m); if (here < 0.15) return { turn: 0, dx: 0, dy: 0, miss: here, ratio, unsure: false };
  const cm = mid(m), cs = mid(s), ang = (o: P[]) => o.map((p, i) => { const q = o[(i + 1) % o.length]; return { l: Math.hypot(q[0] - p[0], q[1] - p[1]), t: Math.atan2(q[1] - p[1], q[0] - p[0]) }; }), long = ang(ccw(s)).sort((a, b) => b.l - a.l)[0].t;
  const tries = ang(ccw(m)).map(e => { const t = long - e.t, c = Math.cos(t), n = Math.sin(t), dx = cs[0] - cm[0] * c + cm[1] * n, dy = cs[1] - cm[0] * n - cm[1] * c; return { turn: t, dx, dy, miss: miss(m.map(p => [p[0] * c - p[1] * n + dx, p[0] * n + p[1] * c + dy])), ratio }; }).sort((a, b) => a.miss - b.miss || Math.abs(Math.sin(a.turn / 2)) - Math.abs(Math.sin(b.turn / 2)));
  const near = tries.filter(t => t.miss < tries[0].miss + 0.1), pick = near.sort((a, b) => Math.abs(Math.sin(a.turn / 2)) - Math.abs(Math.sin(b.turn / 2)))[0]; return { ...pick, unsure: near.some(t => Math.abs(Math.sin((t.turn - pick.turn) / 2)) > 0.1) };
}
/** One flat piece of roof, and the edges its water leaves by. */
export function planeOf(raw: V3[], id: number, name: string): Plane | null {
  const pts = raw.filter((p, i) => { const q = raw[(i + 1) % raw.length]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-6; }); if (pts.length < 3) return null; let a = 0, b = 0, c = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += (p[1] - q[1]) * (p[2] + q[2]); b += (p[2] - q[2]) * (p[0] + q[0]); c += (p[0] - q[0]) * (p[1] + q[1]); });
  const L = Math.hypot(a, b, c); if (!L || Math.abs(c) / L < 0.05) return null; if (c < 0) { a = -a; b = -b; c = -c; pts.reverse(); } const gx = -a / c, gy = -b / c, grade = Math.hypot(gx, gy), down: P = grade > 1e-6 ? [-gx / grade, -gy / grade] : [0, 0], zs = pts.map(p => p[2]), o = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length, s[2] + p[2] / pts.length], [0, 0, 0]);
  const plan = Math.abs(areaOf(pts.map(p => [p[0], p[1]]))), flat = grade < 0.01, eaves = pts.flatMap((p, i) => { const q = pts[(i + 1) % pts.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 0.05) return []; const u = unit([p[0], p[1]], [q[0], q[1]]), out: P = [u[1], -u[0]], k = out[0] * down[0] + out[1] * down[1]; return flat || (k > 0.3 && Math.abs(q[2] - p[2]) / len < 0.02) ? [{ a: p, b: q, len, out, share: len * (flat ? 1 : k) } as Eave] : []; }), sum = eaves.reduce((s, e) => s + e.share, 0); for (const e of eaves) e.share = plan * e.share / sum;
  return { id, name, pts, grade, deg: Math.atan(grade) * 180 / Math.PI, down, plan, area: L / 2, low: Math.min(...zs), high: Math.max(...zs), eaves, z: (x, y) => o[2] + gx * (x - o[0]) + gy * (y - o[1]) };
}
const HARD = (code = ''): HardKind | null => (/walk|\bsw\d*\b|path|step|landing/i.test(code) ? 'walk' : /drive|\bdw\d*\b|apron/i.test(code) ? 'drive' : /patio|pav|terrace|slab/i.test(code) ? 'patio' : null);
/** Where to stand the building when no floor height is given: under its roof if the roof has heights, else just above the ground. Only for drawing and for loads; heights are never judged from it. */
function guessFloor(f: ProjectFacts, tops: number[], outline: P[] | null, notes: string[]): number {
  const low = f.roof?.planes.length ? Math.max(...f.roof.planes.map(q => Math.min(...q.pts.map(p => p[2])))) : null; if (low !== null && tops.length) { const z = low - Math.max(...tops); if (Math.abs(z) < 1) return 0; notes.push('No floor height was given, so the walls were stood under the roof.'); return z; }
  const g = f.site ? groundsOf(f.site) : null, G = g?.later ?? g?.now; if (!G || !outline) return 0; const zs = outline.map(p => G.at(...p)).filter((z): z is number => z !== null); if (!zs.length) return 0; notes.push('No floor height was given, so the building was drawn just above the ground.'); return Math.max(...zs) + 0.15;
}
export function placeBuilding(f: ProjectFacts): Placed {
  const s = f.site, notes: string[] = [], m = f.model, k = m ? (m.units === 'unitless' ? 0.001 : MM_PER_UNIT[m.units] / 1000) : 1; if (m?.units === 'unitless' && m.entities.some(e => e.type === 'wall')) { notes.push('The building model does not name its unit, so millimetres were used.'); }
  const foot = m ? footprints(levelView(m, levelsOf(m)[0].id).entities).map(o => ccw(o.map(p => [p[0] * k, p[1] * k] as P))).sort((a, b) => areaOf(b) - areaOf(a))[0] : undefined, given = s?.building && s.building.length > 2 ? ccw(s.building.map(p => [p[0], p[1]] as P)) : null;
  const fit = foot && given ? fitOutline(foot, given) : null, c = Math.cos(fit?.turn ?? 0), n = Math.sin(fit?.turn ?? 0), toSite = (p: ArrayLike<number>): P => [p[0] * k * c - p[1] * k * n + (fit?.dx ?? 0), p[0] * k * n + p[1] * k * c + (fit?.dy ?? 0)], floor = s?.floor?.value ?? guessFloor(f, m ? levelsOf(m).map(l => (l.elevation + storeyHeight(m, l.id)) * k) : [], given, notes);
  if (fit?.unsure) notes.push('The plan fits the surveyed outline more than one way round. The smallest turn was used.'); if (foot && s && !given) notes.push('The survey has no building outline, so the plan was placed at its own coordinates.');
  const levels = m ? levelsOf(m).map(l => ({ id: l.id, name: l.name, z: floor + l.elevation * k, height: storeyHeight(m, l.id) * k })) : [], walls: PlacedWall[] = [], rooms: RoomAt[] = [];
  if (m) levels.forEach((l, li) => {
    const v = levelView(m, l.id), feet = footprints(v.entities).map(o => o.map(toSite)); v.entities.forEach((e, i) => { if (e.type !== 'wall') return; const a = toSite(e.a), b = toSite(e.b), u = unit(a, b), len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 0.01) return; const t = e.thickness * k, M: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], side = (g: number): P => [M[0] - u[1] * g * (t / 2 + 0.05), M[1] + u[0] * g * (t / 2 + 0.05)], inL = feet.some(o => within(side(1), o)), inR = feet.some(o => within(side(-1), o));
      const mm = e.unitsPerMm * k, openings = e.openings.map(o => ({ id: o.id, kind: o.kind, a: [a[0] + u[0] * o.at * k, a[1] + u[1] * o.at * k] as P, b: [a[0] + u[0] * (o.at + o.width) * k, a[1] + u[1] * (o.at + o.width) * k] as P, width: o.width * k, sill: l.z + (o.kind === 'window' ? (o.sill !== undefined ? o.sill * k : Number(o.params?.sill ?? 900) * mm) : 0), head: l.z + (o.head !== undefined ? o.head * k : Number(o.params?.[o.kind === 'window' ? 'head' : 'height'] ?? 2100) * mm) }));
      walls.push({ id: e.uid ?? `${l.id}.${i}`, level: li, a, b, len, z0: l.z, z1: l.z + e.height * k, thick: t, outside: inL !== inR, out: inL && !inR ? [u[1], -u[0]] : [-u[1], u[0]], openings }); });
    for (const r of detectRooms(v.entities).filter(r => r.net.length > 2)) rooms.push({ level: li, name: r.name ? `${r.name}${r.number ? ` ${r.number}` : ''}` : 'Room', net: r.net.map(toSite), area: r.area * k * k });
  });
  const raw: Array<{ pts: V3[]; name?: string }> = f.roof?.planes.length ? f.roof.planes : m ? roofsOf(m).flatMap(r => r.solid.map(q => ({ pts: q.map(p => [...toSite(p), floor + p[2] * k] as V3) })).filter(q => { let z = 0; q.pts.forEach((p, i) => { const w = q.pts[(i + 1) % q.pts.length]; z += p[0] * w[1] - w[0] * p[1]; }); return z > 1e-6; })) : [];
  const planes = raw.flatMap((r, i) => planeOf(r.pts.map(p => [...p] as V3), i, r.name ?? '') ?? []); planes.forEach((p, i) => { p.id = i; p.name ||= `Roof ${i + 1}`; });
  for (const p of planes) for (const e of p.eaves) { const at: P = [(e.a[0] + e.b[0]) / 2 + e.out[0] * 0.25, (e.a[1] + e.b[1]) / 2 + e.out[1] * 0.25], z = (e.a[2] + e.b[2]) / 2, t = planes.filter(q => q !== p && within(at, q.pts.map(v => [v[0], v[1]])) && q.z(...at) < z + 0.05).sort((a, b) => b.z(...at) - a.z(...at))[0]; if (t) e.onto = t.id; }
  const hard: Hard[] = [], swales: Placed['swales'] = [], drains: Placed['drains'] = []; for (const l of s?.lines ?? []) { const h = HARD(l.code), a = l.pts[0], b = l.pts.at(-1)!; if (/swale|ditch/i.test(l.code ?? '')) swales.push({ pts: l.pts, code: l.code! }); else if (/pipe|storm|\bsd\b|drain/i.test(l.code ?? '')) drains.push({ pts: l.pts, code: l.code! }); else if (h) { const closed = l.pts.length > 3 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.1; hard.push({ kind: h, pts: closed ? l.pts.slice(0, -1) : l.pts, closed, width: h === 'walk' ? 1.2 : 3.5 }); } }
  if (hard.some(h => !h.closed)) notes.push('A walk or drive drawn as one line was given a usual width: 1.2 m or 3.5 m.');
  const at = (r: RegExp) => (s?.points ?? []).filter(p => r.test(p.code ?? '')).map(p => [p.x, p.y] as P), outline = given ?? foot ?? null;
  return { outline, outlineFrom: given ? 'survey' : foot ? 'model' : null, floor, floorKnown: !!s?.floor, levels, walls, rooms, planes, roofFrom: f.roof?.planes.length ? 'given' : planes.length ? 'model' : null, hard, pipes: at(/^\s*(ds|dp|rwp|downspout|downpipe)\b/i), gas: at(/^\s*(gm|gas)\b/i), swales, drains, fit, toSite, notes };
}
export const hardAt = (p: Placed, q: P): HardKind | null => p.hard.find(h => (h.closed ? within(q, h.pts.map(v => [v[0], v[1]])) : h.pts.some((v, i) => i + 1 < h.pts.length && toSeg(q, [v[0], v[1]], [h.pts[i + 1][0], h.pts[i + 1][1]]).d < h.width / 2)))?.kind ?? null;
export const overRoof = (pl: Plane, q: P) => within(q, pl.pts.map(v => [v[0], v[1]]));
/** Which way a wall or an edge faces, in words. */
export const facingName = (o: P) => ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'][((Math.round(Math.atan2(o[1], o[0]) / (Math.PI / 4)) % 8) + 8) % 8];
export const edgesOf = (o: P[]) => o.map((a, i) => { const b = o[(i + 1) % o.length], u = unit(a, b); return { a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]), out: [u[1], -u[0]] as P, u }; }).filter(e => e.len > 0.05);

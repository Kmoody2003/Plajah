import { type P2, cumLen, project, sampleAt, segIntersect } from './geom';
import { ROAD_CLASS, type RoadClass, type RoadGraph } from './network';
import { type ForcedSection, type HeightLimit, type RailProfile, railProfile, profileModeAt, profileY, smoothPath } from './railProfile';
import { ACCEL, CONSIST, CRUISE, DAY, DECEL, LineRuns, PREP, type TrainKind, type Trip, curveLimit, dayTrips, runAt, stopFront, trainLen } from './timetable';

/**
 * Railways: lines (single or double track) laid on the ground, stations on them, level crossings where they meet roads,
 * and trains that run timetables with dwell times, curve speed limits, block occupancy on single track and headways on double.
 */
export type RailKind = 'single' | 'double';
export type RailService = 'passenger' | 'freight' | 'mixed';
export interface RailLineInput { id: string; kind: RailKind; pts: P2[]; service?: RailService; name?: string; /** a scenic mountain line: 4 % ruling grade, lakes and fjords bridged (not tunnelled) */ scenic?: boolean;
  /** a city line: every road it meets is crossed on a bridge or under it (no level crossings downtown) */ city?: boolean;
  /** stretches built as a viaduct over the streets or a cut-and-cover subway under them, from the point nearest `a` to the one nearest `b` */
  sections?: { mode: 'viaduct' | 'subway'; a: P2; b: P2 }[] }
export interface StationInput { id: string; kind: 'station' | 'halt' | 'freight'; x: number; z: number; name?: string }

export interface Stop { s: number; name: string; kind: 'station' | 'halt' | 'freight' | 'terminus'; id: string }
export interface RailLine { index: number; id: string; name: string; kind: RailKind; service: RailService; profile: RailProfile; stops: Stop[]; tracks: number; trackSpacing: number; scenic?: boolean; city?: boolean }
export interface Crossing {
  id: number; line: number; s: number; x: number; z: number; roadClass: string;
  /** level crossing with gates; highways pass over the railway */
  level: boolean;
  /** how road and rail cross: at grade, the railway on a bridge over the road, the road on a bridge over the railway, or the railway under the road */
  kind: CrossingKind;
  /** the rail-head height, the road's height (lowered where it dips under a rail bridge) and the natural ground there, where they cross */
  railY: number; roadY: number; groundY: number;
  /** road edge (the one that was found) and the twin, with the distance along each */
  edge: number; edgeS: number; twin: number; twinS: number;
  /** angle of the road to the track, for the meshes */
  closed: boolean; closedFor: number;
  /** unit direction of the road where it crosses, and the road's half-width in metres */
  rx: number; rz: number; half: number;
}
export type CrossingKind = 'level' | 'railOver' | 'roadOver' | 'railUnder';
export interface RailNetwork { lines: RailLine[]; crossings: Crossing[];
  /** metres from (x, z) to the edge of the nearest road's pavement (negative: on it; 1e9: none within 40 m), every road counted, the scenic ones too: a bridge's piers and walls stand clear of it */
  roadGap?: (x: number, z: number) => number }

/** where a platform can go near arc length s: the nearest place with 70 m of open ground either side (stations are not built in tunnels or on viaducts);
 * `dir` limits the search to one way (the ends of a line search inward). Falls back to s. */
export function platformSpot(P: RailProfile, s: number, dir: 0 | 1 | -1 = 0, /** is the track here clear of every other line's (a platform is not built across one) */ clear?: (s: number) => boolean): number {
  // open ground, or a city viaduct or subway the whole platform length (an elevated or underground station)
  const fo = (c: number): number => (P.forced?.[Math.max(0, Math.min(P.pts.length - 1, Math.round(c / 10)))] ?? 0) === 2 ? 1 : 0;
  const ok = (c: number): boolean => { if (c < 140 || c > P.len - 140) return false; const f0 = fo(c - 70), m0 = profileModeAt(P, c - 70); for (let q = -70; q <= 70; q += 10) { const m = profileModeAt(P, c + q); if (f0 ? !fo(c + q) || m !== m0 : m !== 'ground') return false; if (f0 && clear && !clear(c + q)) return false; } return true; };
  if (ok(s)) return s;
  for (let d = 10; d <= 1500; d += 10) { if (dir >= 0 && ok(s + d)) return s + d; if (dir <= 0 && ok(s - d)) return s - d; }
  return s;
}

/** clearances where road and rail cross on different levels: a road under a rail bridge (6 m headroom, 1.2 m deck), a rail line under a road bridge (6.4 m to the soffit, 1 m deck) */
export const RAIL_OVER_CLEAR = 7.2, ROAD_OVER_CLEAR = 7.4;
/** rail head to the street over a cut-and-cover box (5.2 m to the roof slab, a 1 m slab) */
export const BOX_CLEAR = 6.2;

/** room between two lines' rail heads where they cross: a train (4.4 m) and the upper line's deck; between two tunnels, the lower one's lining and a slab */
export const LINE_OVER_CLEAR = 6.8, LINE_TUNNEL_CLEAR = 7.4;
export interface LineCrossing { a: { line: number; s: number; tunnel: boolean }; b: { line: number; s: number; tunnel: boolean }; x: number; z: number; /** a's rails over b's */ dy: number; need: number; /** how far along either track the two overlap in plan, each way */ reach: number }
/** every place two lines' tracks cross in plan */
export function lineCrossings(lines: RailLine[]): LineCrossing[] {
  const out: LineCrossing[] = [];
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const A = lines[i].profile, B = lines[j].profile, cells = new Map<number, number[]>(), key = (x: number, z: number): number => Math.floor(x / 40) * 65536 + Math.floor(z / 40);
    for (let k = 0; k + 1 < B.pts.length; k++) for (const q of new Set([key(...B.pts[k]), key(...B.pts[k + 1]), key(B.pts[k][0], B.pts[k + 1][1]), key(B.pts[k + 1][0], B.pts[k][1])])) { const c = cells.get(q); if (c) c.push(k); else cells.set(q, [k]); }
    for (let k = 0; k + 1 < A.pts.length; k++) for (const m of new Set([key(...A.pts[k]), key(...A.pts[k + 1]), key(A.pts[k][0], A.pts[k + 1][1]), key(A.pts[k + 1][0], A.pts[k][1])].flatMap((q) => cells.get(q) ?? []))) {
      const h = segIntersect(A.pts[k], A.pts[k + 1], B.pts[m], B.pts[m + 1]); if (!h) continue;
      const sa = A.cum[k] + h.t * (A.cum[k + 1] - A.cum[k]), sb = B.cum[m] + h.u * (B.cum[m + 1] - B.cum[m]);
      if (out.some((c) => c.a.line === i && c.b.line === j && Math.abs(c.a.s - sa) < 1 && Math.abs(c.b.s - sb) < 1)) continue;
      const ta = profileTangent(A, sa), tb = profileTangent(B, sb), sin = Math.max(0.2, Math.abs(ta[0] * tb[1] - ta[1] * tb[0]));
      const at = A.mode[k] === 'tunnel' && A.mode[k + 1] === 'tunnel', bt = B.mode[m] === 'tunnel' && B.mode[m + 1] === 'tunnel';
      const wide = (l: RailLine): number => (l.tracks === 2 ? l.trackSpacing / 2 : 0) + 2.8;
      out.push({ a: { line: i, s: sa, tunnel: at }, b: { line: j, s: sb, tunnel: bt }, x: A.pts[k][0] + (A.pts[k + 1][0] - A.pts[k][0]) * h.t, z: A.pts[k][1] + (A.pts[k + 1][1] - A.pts[k][1]) * h.t, dy: profileY(A, sa) - profileY(B, sb), need: at && bt ? LINE_TUNNEL_CLEAR : LINE_OVER_CLEAR, reach: Math.min(90, (wide(lines[i]) + wide(lines[j])) / sin) });
    }
  }
  return out;
}
/** no other line within a platform's width (and a second one's) of the track at s, at about its height or just under or over it */
function clearOfLines(lines: RailLine[], line: RailLine): (s: number) => boolean {
  const pts = lines.filter((l) => l !== line).flatMap((l) => l.profile.pts.map((p, i): [number, number, number] => [p[0], p[1], l.profile.y[i]]));
  return (s) => { const i = Math.max(0, Math.min(line.profile.pts.length - 1, Math.round(s / 10))), [x, z] = line.profile.pts[i], y = line.profile.y[i]; return !pts.some((p) => Math.abs(p[0] - x) < 19 && Math.abs(p[1] - z) < 19 && Math.abs(p[2] - y) < 12 && Math.hypot(p[0] - x, p[1] - z) < 19); };
}

interface Hit { s: number; x: number; z: number; e: RoadGraph['edges'][number]; k: number; edgeS: number; /** a designed road the sim does not drive (a scenic highway): never at grade, never a listed crossing */ fixed?: boolean; /** its own designed height here (its banks and cuts are not in the ground yet when the line is laid) */ designY?: number }
/** every place a line's track crosses a road edge (one per road, the twin left out) */
function roadHits(P: RailProfile, graph: RoadGraph): Hit[] {
  const out: Hit[] = [];
  for (let i = 0; i < P.pts.length - 1; i++) {
    const a = P.pts[i], b = P.pts[i + 1];
    for (const e of graph.edgesNear((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 30)) {
      if (e.twin >= 0 && e.twin < e.id) continue;
      for (let k = 0; k < e.pts.length - 1; k++) {
        const hit = segIntersect(a, b, e.pts[k], e.pts[k + 1]);
        if (!hit) continue;
        const s = P.cum[i] + hit.t * (P.cum[i + 1] - P.cum[i]);
        if (out.some((c) => Math.abs(c.s - s) < 12 && c.e.id === e.id)) continue;
        out.push({ s, x: a[0] + (b[0] - a[0]) * hit.t, z: a[1] + (b[1] - a[1]) * hit.t, e, k, edgeS: e.cum[k] + hit.u * (e.cum[k + 1] - e.cum[k]) });
      }
    }
  }
  return out;
}

/** the road's half-width and how far along the track it reaches (the sine of the crossing angle) */
function roadSpan(P: RailProfile, h: Hit): { half: number; along: number; rx: number; rz: number } {
  const e = h.e, dx = e.pts[h.k + 1][0] - e.pts[h.k][0], dz = e.pts[h.k + 1][1] - e.pts[h.k][1], L = Math.hypot(dx, dz) || 1, rx = dx / L, rz = dz / L;
  const t = profileTangent(P, h.s), half = Math.max(ROAD_CLASS[e.cls as RoadClass].half, (e as { half?: number }).half ?? 0);
  return { half, along: half / Math.max(0.35, Math.abs(rx * t[1] - rz * t[0])), rx, rz };
}
/** how far the track stays under (or over) a road it meets at a shallow angle, back and on from the crossing: until its bed is clear of the pavement */
function overlap(P: RailProfile, h: Hit, half: number): [number, number] {
  const p = h.e.pts, near = (s: number): boolean => {
    const i = Math.max(0, Math.min(P.pts.length - 1, Math.round(s / 10))), [x, z] = P.pts[i];
    for (let k = 0; k + 1 < p.length; k++) { const ex = p[k + 1][0] - p[k][0], ez = p[k + 1][1] - p[k][1], t = Math.max(0, Math.min(1, ((x - p[k][0]) * ex + (z - p[k][1]) * ez) / (ex * ex + ez * ez || 1))); if (Math.hypot(p[k][0] + ex * t - x, p[k][1] + ez * t - z) < half + 8) return true; }
    return false;
  };
  let a = 0, b = 0; while (a < 250 && near(h.s - a - 10)) a += 10; while (b < 250 && near(h.s + b + 10)) b += 10;
  return [a, b];
}
function profileTangent(P: RailProfile, s: number): P2 {
  const i = Math.max(0, Math.min(P.pts.length - 2, Math.floor(s / 10))), a = P.pts[i], b = P.pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
}

/**
 * How a road and a railway cross. Streets, collectors and lanes over a line on the ground meet it at grade (gates and signals). Highways and ramps never do,
 * and no road does on a city line's viaduct or subway stretch. Where the line is already high (a viaduct, a bank) it bridges the road; where it is already low
 * (a tunnel, a deep cutting) the road crosses over it: a country road (a designed road, whose mesh builds its own bridge deck) on a road bridge, a street on a
 * short cut-and-cover box (the street stays on the ground, the railway goes under it). On the level a country highway is lifted over the line and anything
 * else (a downtown freeway) is bridged by the railway.
 */
function portalNear(P: RailProfile, s: number, reach: number): boolean {
  for (let d = -reach; d <= reach; d += 10) if (profileModeAt(P, s + d) === 'tunnel') return true;
  return false;
}
/** a road whose end, within 45 m of the track, stands more above the rails than a 12 % ramp from the panel's edge can lose */
function noRamp(h: Hit, railY: number, ground: (x: number, z: number) => number): boolean {
  const p = h.e.pts, ends: [P2, number][] = [[p[0], h.edgeS], [p[p.length - 1], h.e.len - h.edgeS]];
  return ends.some(([q, run]) => run < 45 && ground(q[0], q[1]) - railY > 6 + 0.12 * Math.max(0, run - 7));
}
function classify(P: RailProfile, h: Hit, ground: (x: number, z: number) => number, city: ForcedSection[], dip?: Map<Hit, number>): { kind: CrossingKind; railY: number; roadY: number } {
  const railY = profileY(P, h.s), roadY = dip?.get(h) ?? h.designY ?? ground(h.x, h.z), m = profileModeAt(P, h.s);
  const near = city.find((f) => h.s > f.from - 60 && h.s < f.to + 60), designed = /^g\d/.test(h.e.road);
  // a scenic road on a bank above the line: the railway goes under it in a box; level with it or below, the railway bridges it
  if (h.designY !== undefined) return { kind: railY < roadY - 1.5 ? 'railUnder' : 'railOver', railY, roadY };
  if (m === 'tunnel') return { kind: 'railUnder', railY, roadY };
  if (m === 'bridge') return { kind: 'railOver', railY, roadY };
  if (near) return { kind: near.mode === 'subway' ? 'railUnder' : 'railOver', railY, roadY };
  if (railY < roadY - 4.5) return { kind: designed ? 'roadOver' : 'railUnder', railY, roadY };
  if (railY > roadY + 3) return { kind: 'railOver', railY, roadY };
  if (h.fixed) return { kind: 'railOver', railY, roadY };
  if (h.e.cls !== 'highway' && h.e.cls !== 'ramp') {
    // a line diving to its portal, already well below the street: the box starts here (gates over a 4 m deep trench are no crossing)
    if (railY < roadY - 3.5 && portalNear(P, h.s, 120)) return { kind: 'railUnder', railY, roadY };
    // the road comes off a junction metres above the rails with no room to ramp down to them: it bridges the line
    if (designed && noRamp(h, railY, ground)) return { kind: 'roadOver', railY, roadY };
    return { kind: 'level', railY, roadY };
  }
  return { kind: designed ? 'roadOver' : 'railOver', railY, roadY };
}

export function layoutRail(inputs: RailLineInput[], stationsIn: StationInput[], ground: (x: number, z: number) => number, graph?: RoadGraph | null, fixedRoads?: RoadGraph | null, /** a fixed road's designed surface at a point on it */ fixedY?: (x: number, z: number) => number | undefined): RailNetwork {
  const hitsOf: Hit[][] = [], cityOf: ForcedSection[][] = [], dipOf: Map<Hit, number>[] = [];
  const lay = (l: RailLineInput, index: number, cityGrade: number, other: HeightLimit[] = []): { line: RailLine; hits: Hit[]; city: ForcedSection[]; dip: Map<Hit, number>; tight: boolean } => {
    // mountain lines and city metros (electric multiple units, which climb 4 % like a light-rail line) are steeper than the main lines
    const base = l.scenic ? { maxGrade: 0.04, tunnelWater: Infinity } : { maxGrade: l.city ? cityGrade : l.kind === 'double' ? 0.03 : 0.035 };
    // the drawn sections as arc lengths on the smoothed track (railProfile smooths the same way, so they line up)
    const sm = smoothPath(l.pts), cum = cumLen(sm);
    const forced: ForcedSection[] = (l.sections ?? []).map((q) => { const a = project(sm, cum, q.a[0], q.a[1]).s, b = project(sm, cum, q.b[0], q.b[1]).s; return { from: Math.min(a, b), to: Math.max(a, b), mode: q.mode, station: true }; });
    let profile = railProfile(l.pts, ground, { ...base, forced, limits: other });
    // the designed roads (the scenic highways and passes) keep their own profile: the railway always bridges them, with full headroom (no level crossing, no dip)
    const hits = [...(graph ? roadHits(profile, graph) : []), ...(fixedRoads ? roadHits(profile, fixedRoads).map((h) => ({ ...h, fixed: true, designY: fixedY?.(h.x, h.z) })) : [])], city = l.city ? forced : [];
    // grade separation: where the railway must bridge a road it is held up over it (a short viaduct over the road's width and 12 m either side), where it runs
    // under one it is held down; then the profile is laid again with those bounds, until no crossing asks for more (a bridge raised for one road can lift the line over its neighbour)
    const lim = new Map<Hit, HeightLimit>(), extra: ForcedSection[] = [], dip = new Map<Hit, number>();
    const inSpan = (s: number, mode: 'viaduct' | 'subway'): boolean => [...forced, ...extra].some((f) => f.mode === mode && s >= f.from - 1 && s <= f.to + 1);
    for (let pass = 0; pass < 6; pass++) {
      let more = false;
      const bound = (h: Hit, half: number, minY?: number, maxY?: number): void => {
        const o = lim.get(h);
        if (o && (minY === undefined || (o.minY ?? -1e9) >= minY - 0.05) && (maxY === undefined || (o.maxY ?? 1e9) <= maxY + 0.05)) return;   // asked for already (the profile could not meet it: leave it)
        lim.set(h, { s: h.s, half, minY: minY ?? o?.minY, maxY: maxY ?? o?.maxY }); more = true;
      };
      const span = (h: Hit, from: number, to: number, mode: 'viaduct' | 'subway'): void => { if (!inSpan(h.s, mode)) { extra.push({ from, to, mode, clear: 0 }); more = true; } };
      for (const h of hits) {
        const c = classify(profile, h, ground, city, dip), sp = roadSpan(profile, h), m = profileModeAt(profile, h.s);
        const [back, on] = h.fixed ? overlap(profile, h, (h.e as { half?: number }).half ?? sp.half) : [0, 0], reach = Math.max(sp.along, back, on);
        if (c.kind === 'railOver') {
          // a rail bridge over the road: where the line is already 3 m or more over it the road dips under (an underpass); nearer the ground the line is lifted
          if (c.railY < c.roadY + RAIL_OVER_CLEAR - 0.05) {
            if ((c.railY - c.roadY >= 3 && !h.fixed) || dip.has(h)) { dip.set(h, c.railY - RAIL_OVER_CLEAR); more = true; }
            else bound(h, reach + 12, c.roadY + RAIL_OVER_CLEAR);
          }
          if (m !== 'bridge') span(h, h.s - Math.max(sp.along, back) - 12, h.s + Math.max(sp.along, on) + 12, 'viaduct');
        } else if (c.kind === 'railUnder') {
          // under a street: held down, and a short cut-and-cover box under the road's width (the street is on the ground over it)
          if (c.railY > c.roadY - BOX_CLEAR + 0.05) bound(h, reach + 8, undefined, c.roadY - BOX_CLEAR);
          if (m !== 'tunnel' || h.fixed) span(h, h.s - Math.max(sp.along, back) - 6, h.s + Math.max(sp.along, on) + 6, 'subway');
        }
      }
      if (!more) break;
      profile = railProfile(l.pts, ground, { ...base, forced: [...forced, ...extra], limits: [...other, ...lim.values()] });
    }
    // a street still less than a box's roof over the rails: the line could not climb or dive steeply enough
    const tight = hits.some((h) => { const c = classify(profile, h, ground, city, dip); return c.kind === 'railUnder' && c.railY > c.roadY - BOX_CLEAR + 1; });
    const line: RailLine = { index, id: l.id, name: l.name || `Line ${index + 1}`, kind: l.kind, service: l.service ?? 'mixed', profile, stops: [], tracks: l.kind === 'double' ? 2 : 1, trackSpacing: l.kind === 'double' ? 4.6 : 0, scenic: l.scenic, city: l.city };
    return { line, hits, city, dip, tight };
  };
  const lines: RailLine[] = inputs.filter((l) => l.pts.length >= 2).map((l, index) => {
    // the metro came up from its subway at 4 % so slowly that streets crossed it 3 m over the rails: a city line that needs it takes 6 %, a light-rail line's limit
    let q = lay(l, index, 0.04);
    if (l.city && q.tight) q = lay(l, index, 0.06);
    hitsOf.push(q.hits); cityOf.push(q.city); dipOf.push(q.dip);
    return q.line;
  });
  // where two lines cross, one passes over the other with a train's room between them: the upper line is laid again, held up over the lower one (the lower held
  // down where both are in tunnels). Two lines used to run through each other wherever their heights happened to meet.
  const used = inputs.filter((l) => l.pts.length >= 2), hold: HeightLimit[][] = lines.map(() => []);
  for (let pass = 0; pass < 4; pass++) {
    const redo = new Set<number>();
    for (const c of lineCrossings(lines)) {
      if (Math.abs(c.dy) >= c.need) continue;
      const [up, dn] = c.dy >= 0 ? [c.a, c.b] : [c.b, c.a], both = up.tunnel && dn.tunnel, move = both ? dn : up, stay = both ? up : dn;
      if (!lines[move.line].city) continue;                                       // only the metro climbs or dives for another line; a main line keeps its easy grades
      const S = lines[stay.line].profile, near = S.y.slice(Math.max(0, Math.floor((stay.s - c.reach) / 10)), Math.ceil((stay.s + c.reach) / 10) + 1);
      hold[move.line].push(both ? { s: move.s, half: c.reach, maxY: Math.min(...near) - c.need - 0.3 } : { s: move.s, half: c.reach, minY: Math.max(...near) + c.need + 0.3 });
      redo.add(move.line);
    }
    if (!redo.size) break;
    for (const k of redo) {
      let q = lay(used[k], k, 0.04, hold[k]);
      if (q.tight) q = lay(used[k], k, 0.06, hold[k]);
      hitsOf[k] = q.hits; cityOf[k] = q.city; dipOf[k] = q.dip; lines[k] = q.line;
    }
  }
  // stations snap to the nearest line within 120 m, and to every other line within 160 m (an interchange: Kettle Hills, Finger Lake, Ironport Central)
  for (const st of stationsIn) {
    const hits: { line: RailLine; s: number; d: number }[] = [];
    for (const line of lines) { const pr = project(line.profile.pts, line.profile.cum, st.x, st.z); if (pr.d < 160) hits.push({ line, s: pr.s, d: pr.d }); }
    hits.sort((a, b) => a.d - b.d);
    for (const h of hits) if ((h === hits[0] && h.d < 120) || (h !== hits[0] && h.d < 160)) h.line.stops.push({ s: platformSpot(h.line.profile, h.s, 0, clearOfLines(lines, h.line)), name: st.name || 'Station', kind: st.kind, id: st.id });
  }
  for (const line of lines) {
    line.stops.sort((a, b) => a.s - b.s);
    // the ends are always stops (trains turn round there), on open ground (not in a tunnel or on a viaduct)
    const L = line.profile.len;
    if (!line.stops.length || line.stops[0].s > 260) line.stops.unshift({ s: platformSpot(line.profile, 150, 1), name: line.name + ' (end A)', kind: 'terminus', id: line.id + '-a' });
    else line.stops[0].s = Math.max(150, Math.min(line.stops[0].s, 260));
    const last = line.stops[line.stops.length - 1];
    if (last.s < L - 260) line.stops.push({ s: platformSpot(line.profile, L - 150, -1), name: line.name + ' (end B)', kind: 'terminus', id: line.id + '-b' });
    else last.s = Math.min(L - 150, Math.max(last.s, L - 260));
  }
  const crossings: Crossing[] = [];
  for (const line of lines) {
    const P = line.profile;
    for (const h of hitsOf[line.index]) {
      if (h.fixed) continue;                                                     // bridged: nothing for the traffic sim to wait at
      const c = classify(P, h, ground, cityOf[line.index], dipOf[line.index]), sp = roadSpan(P, h), e = h.e;
      crossings.push({ id: crossings.length, line: line.index, s: h.s, x: h.x, z: h.z, roadClass: e.cls, level: c.kind === 'level', kind: c.kind, railY: c.railY, roadY: c.roadY, groundY: ground(h.x, h.z), edge: e.id, edgeS: h.edgeS, twin: e.twin, twinS: e.twin >= 0 ? e.len - h.edgeS : 0, closed: false, closedFor: 0, rx: sp.rx, rz: sp.rz, half: sp.half });   // the road's own width where it has one (a 6.4 m collector)
    }
  }
  const graphs = [graph, fixedRoads].filter((g): g is RoadGraph => !!g);
  const roadGap = (x: number, z: number): number => {
    let best = 1e9;
    for (const g of graphs) for (const e of g.edgesNear(x, z, 40)) {
      if (e.twin >= 0 && e.twin < e.id) continue;
      const half = Math.max(ROAD_CLASS[e.cls as RoadClass].half, (e as { half?: number }).half ?? 0);
      for (let k = 0; k + 1 < e.pts.length; k++) {
        const a = e.pts[k], b = e.pts[k + 1], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
        best = Math.min(best, Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z) - half);
      }
    }
    return best;
  };
  return { lines, crossings, roadGap };
}

/**
 * Where a road crosses a railway at grade the pavement is flush with the rails: one patch per level crossing, on the track across the road's width,
 * at the panel height (1 cm under the rail heads). The road grade pass (roadGrade.ts gradeRoads, `fixed`) makes every road through it meet it on its
 * vertical curves. Every gated crossing gets one: where the land either side is metres higher or lower the road ramps to the rails (one that cannot is
 * a bridge or a box already: classify). Left out, the gates and markings stood on a road that passed metres over or under the track.
 */
export function levelCrossingPatches(net: RailNetwork): { x: number; z: number; ax: number; az: number; along: number; across: number; y: number; slope: number }[] {
  const out: ReturnType<typeof levelCrossingPatches> = [];
  for (const c of net.crossings) {
    if (!c.level) continue;
    const line = net.lines[c.line], P = line.profile;
    let i = 0; while (i < P.cum.length - 2 && P.cum[i + 1] < c.s) i++;
    const L = Math.max(1e-6, P.cum[i + 1] - P.cum[i]), t = Math.max(0, Math.min(1, (c.s - P.cum[i]) / L));
    const y = P.y[i] + (P.y[i + 1] - P.y[i]) * t;
    const ax = (P.pts[i + 1][0] - P.pts[i][0]) / L, az = (P.pts[i + 1][1] - P.pts[i][1]) / L;
    const span = line.tracks === 2 ? line.trackSpacing + 3 : 2.6;
    // across: the panel half-length along the road (span + 1.4, railScenes.ts) and a little more, so the road holds the height over the whole deck
    out.push({ x: c.x, z: c.z, ax, az, along: c.half / Math.max(0.35, Math.abs(c.rx * az - c.rz * ax)) + 3, across: span + 4.4, y: y + 0.02, slope: (P.y[i + 1] - P.y[i]) / L });
  }
  return out;
}

/**
 * Road bridges over the railway, and streets over cut-and-cover boxes: one patch per crossing for the road grade pass. The road holds the deck height (rail + 7.4 m, or its own
 * ground where that is higher: a street over a deep cutting) across the whole bed and cut, and ramps to it on its vertical curves; `deck` tells the grade
 * pass to leave the ground under it alone, so the cutting stays open and countryScenes builds the bridge where the road runs over it.
 */
export function overpassPatches(net: RailNetwork): { x: number; z: number; ax: number; az: number; along: number; across: number; y: number; slope: number; deck: boolean }[] {
  const out: ReturnType<typeof overpassPatches> = [];
  // a gated crossing of another line close by on the same street: the street over the box is at that crossing's height, not stepped down between the two
  const levels = net.crossings.filter((c) => c.level);
  const boxY = (c: Crossing): number => {
    let bd = 40, y = c.roadY;
    for (const q of levels) { const dx = q.x - c.x, dz = q.z - c.z, d = Math.hypot(dx, dz); if (d < bd && Math.abs(dx * c.rz - dz * c.rx) < 5 && Math.abs(q.rx * c.rx + q.rz * c.rz) > 0.9) { bd = d; y = q.railY + (c.roadY - q.railY) * Math.min(1, Math.max(0, d - 20) / 30); } }
    return Math.max(y, c.railY + BOX_CLEAR - 0.2);
  };
  for (const c of net.crossings) {
    const line = net.lines[c.line], P = line.profile, t = profileTangent(P, c.s);
    const sin = Math.max(0.35, Math.abs(c.rx * t[1] - c.rz * t[0]));
    if (c.kind === 'roadOver') out.push({ x: c.x, z: c.z, ax: t[0], az: t[1], along: c.half / sin + 2, across: (line.tracks === 2 ? 17 : 14) / sin + 4, y: Math.max(c.roadY, c.railY + ROAD_OVER_CLEAR), slope: 0, deck: true });
    // a street over a cut-and-cover box: the ground over the box is put back at the street's height (the cutting either side was dug by the rail carve)
    // an underpass: the road dips under the rail bridge, the ground with it
    else if (c.kind === 'railOver' && c.roadY < c.groundY - 0.3) out.push({ x: c.x, z: c.z, ax: t[0], az: t[1], along: c.half / sin + 2, across: 22, y: c.roadY, slope: 0, deck: false });
    else if (c.kind === 'railUnder' && c.roadY - c.railY < 16) out.push({ x: c.x, z: c.z, ax: t[0], az: t[1], along: c.half / sin + 2, across: 30, y: boxY(c), slope: 0, deck: false });
  }
  return out;
}

/**
 * The railway's own ground, for the road grade pass to keep off: the bed and cut slopes wherever the line runs on the ground, except where a road
 * meets it at grade or passes under a rail bridge (those roads are graded through). Runs of points with a radius, for roadGrade.ts `corridor`.
 */
export function railCorridors(net: RailNetwork): { xz: number[][]; r: number }[] {
  const out: { xz: number[][]; r: number }[] = [];
  for (const line of net.lines) {
    const P = line.profile, r = line.tracks === 2 ? 19 : 16;
    const open = net.crossings.filter((c) => c.line === line.index && (c.kind === 'level' || c.kind === 'railOver')).map((c) => c.s);
    let run: number[][] = [];
    for (let i = 0; i < P.pts.length; i++) {
      const s = P.cum[i], keep = P.mode[i] === 'ground' && !open.some((o) => Math.abs(o - s) < 40);
      if (keep) run.push([P.pts[i][0], P.pts[i][1]]);
      else { if (run.length >= 2) out.push({ xz: run, r }); run = []; }
    }
    if (run.length >= 2) out.push({ xz: run, r });
  }
  return out;
}

/** is open track within `r` metres of (x, z), on the ground or too low over it (under 4.5 m) to pass beneath */
export function openTrackNear(net: RailNetwork, x: number, z: number, r = 4): boolean {
  for (const l of net.lines) { const P = l.profile;
    for (let i = 0; i + 1 < P.pts.length; i++) {
      const a = P.pts[i], b = P.pts[i + 1]; if (Math.abs(a[0] - x) > 20 || Math.abs(a[1] - z) > 20 || P.mode[i] === 'tunnel' || (P.mode[i] === 'bridge' && P.y[i] - P.g[i] > 6.5)) continue;
      const ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
      if (Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z) < r) return true;
    } }
  return false;
}

/** the rail-head height of an open track (not in a tunnel, not high on a bridge) within r of a point */
export function openRailHead(net: RailNetwork, x: number, z: number, r = 3): number | undefined {
  let best = r, y: number | undefined;
  for (const l of net.lines) { const P = l.profile;
    for (let i = 0; i + 1 < P.pts.length; i++) {
      const a = P.pts[i], b = P.pts[i + 1]; if (Math.min(Math.abs(a[0] - x), Math.abs(b[0] - x)) > 60 || Math.min(Math.abs(a[1] - z), Math.abs(b[1] - z)) > 60 || P.mode[i] === 'tunnel' || (P.mode[i] === 'bridge' && P.y[i] - P.g[i] > 2)) continue;
      const ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))), d = Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z) - (l.tracks === 2 ? l.trackSpacing / 2 : 0);
      if (d < best) { best = d; y = P.y[i] + (P.y[i + 1] - P.y[i]) * t; }
    } }
  return y;
}

export type { TrainKind } from './timetable';
export interface Train {
  id: number; line: number; kind: TrainKind; dir: 1 | -1;
  /** the headcode and the name of the service it is running (the trip's) */
  serviceNo: string;
  serviceName: string;
  /** arc length of the front of the train */
  s: number; v: number; cars: number; carLen: number; len: number;
  state: 'run' | 'dwell' | 'hold';
  /** stop index it is at, or leaving; and the one it is heading for */
  at: number; to: number; dwell: number;
  /** blocks (between consecutive stops) held on single track */
  blocks: number[];
  /** metres to the side of the track centre line (double track) */
  lane: number;
  /** inside a tunnel (not drawn) */
  hidden: boolean;
  /** the timetabled trip it is working, and which of its calls it is at or last left */
  trip: Trip | null; k: number;
  /** seconds behind the timetable at its last arrival or departure (negative: early) */
  delay: number;
  /** finished its trip and waiting at the terminus for the next one (or to go to the sidings) */
  layover: number;
  /** driven by the player (the Train Driver game): the sim does not move it, only keeps its blocks and crossings */
  manual?: boolean;
}

export interface TrainScheduleRow {
  id: number;
  serviceNo: string;
  serviceName: string;
  kind: TrainKind;
  lineName: string;
  state: 'run' | 'dwell' | 'hold';
  nextStop: string;
  etaSec: number;
  speedKmh: number;
  x: number;
  z: number;
  /** where it is going, the clock time it is due at the next stop (absolute s), and how late it is */
  dest: string;
  due: number;
  delaySec: number;
}

/** one line on a departure board */
export interface Departure {
  trip: Trip; lineName: string; serviceNo: string; dest: string; kind: TrainKind;
  /** timetabled and expected departure (absolute seconds) */
  time: number; expected: number;
  status: 'on time' | 'late' | 'boarding' | 'due';
  /** the train working it, once there is one */
  train: Train | null;
  /** the call index of this stop in the trip, and which side of a double line it uses */
  call: number; platform: number;
}

export class TrainSim {
  trains: Train[] = [];
  /** railway time, absolute seconds (day d starts at d * 86400) */
  now: number;
  private owner: Map<string, number> = new Map();         // "line:block" -> train id
  private runs: LineRuns[];
  private days = new Map<number, Trip[]>();
  private working = new Map<number, Train>();              // trip id -> the train working it
  private done = new Set<number>();                        // trips that have run (or were missed when the clock jumped)
  private pool: Train[] = [];
  private nextId = 0;
  private spawnAcc = 0;
  constructor(readonly net: RailNetwork, readonly seed = 1, startSec = 8 * 3600) {
    this.runs = net.lines.map((l) => new LineRuns(l));
    this.now = startSec;
    this.jumpTo(startSec);
  }

  get hour(): number { return (((this.now % DAY) + DAY) % DAY) / 3600; }

  /** the timetable for one day (all lines), made on first use */
  tripsOn(day: number): Trip[] {
    let t = this.days.get(day);
    if (!t) {
      t = [];
      for (const line of this.net.lines) if (line.profile.len >= 400 && line.stops.length >= 2) t.push(...dayTrips(line, this.runs[line.index], day, (day + 10) * 100000 + line.index * 5000));
      this.days.set(day, t);
      for (const k of this.days.keys()) if (k < day - 2 || k > day + 2) this.days.delete(k);
    }
    return t;
  }
  /** trips that are running, or start or end, between two times */
  tripsBetween(a: number, b: number): Trip[] {
    const out: Trip[] = [];
    for (let d = Math.floor(a / DAY) - 1; d <= Math.floor(b / DAY); d++) for (const t of this.tripsOn(d)) if (t.arr[0] <= b && t.arr[t.arr.length - 1] >= a) out.push(t);
    return out;
  }

  private newTrain(trip: Trip): Train {
    const c = CONSIST[trip.kind];
    let t = this.pool.findIndex((p) => p.kind === trip.kind) >= 0 ? this.pool.splice(this.pool.findIndex((p) => p.kind === trip.kind), 1)[0] : null;
    if (!t) t = { id: this.nextId++, line: 0, kind: trip.kind, dir: 1, serviceNo: '', serviceName: '', s: 0, v: 0, cars: c.cars, carLen: c.carLen, len: c.cars * c.carLen, state: 'dwell', at: 0, to: 0, dwell: 0, blocks: [], lane: 0, hidden: false, trip: null, k: 0, delay: 0, layover: 0 };
    return t;
  }
  private assign(t: Train, trip: Trip, k: number): void {
    const line = this.net.lines[trip.line];
    t.line = trip.line; t.trip = trip; t.k = k; t.dir = trip.dir; t.serviceNo = trip.serviceNo; t.serviceName = trip.name;
    t.at = trip.calls[k]; t.to = trip.calls[Math.min(k + 1, trip.calls.length - 1)];
    t.lane = line.kind === 'double' ? t.dir * line.trackSpacing / 2 : 0;
    t.layover = 0; t.blocks.length = 0;
    this.working.set(trip.id, t);
  }
  private retire(t: Train): void {
    this.release(this.net.lines[t.line], t);
    if (t.trip) { this.working.delete(t.trip.id); this.done.add(t.trip.id); }
    t.trip = null; t.state = 'dwell'; t.v = 0;
    const i = this.trains.indexOf(t); if (i >= 0) this.trains.splice(i, 1);
    this.pool.push(t);
  }

  /** put a train where the timetable says this trip is at time `now` (or nothing, if the trip is not under way then) */
  private placeOnTrip(trip: Trip, now: number): Train | null {
    const line = this.net.lines[trip.line], R = this.runs[trip.line].get(trip.kind, trip.dir); if (!R) return null;
    const n = trip.calls.length, len = trainLen(trip.kind), st = line.stops;
    if (now < trip.arr[0] || now >= trip.arr[n - 1]) return null;
    const t = this.newTrain(trip);
    let k = 0; while (k + 1 < n && trip.arr[k + 1] <= now) k++;
    this.assign(t, trip, k);
    if (now < trip.dep[k]) {                                                     // standing at call k
      t.state = 'dwell'; t.dwell = trip.dep[k] - now; t.v = 0;
      t.s = k === 0 ? stopFront(st[trip.calls[0]], trip.dir, len) : stopFront(st[trip.calls[k]], trip.dir, len);
    } else {                                                                     // between call k and k + 1
      const run = R.runs[k], f = (now - trip.dep[k]) / R.sched[k], at = runAt(run, f * run.T);
      t.state = 'run'; t.s = stopFront(st[trip.calls[k]], trip.dir, len) + trip.dir * at.d; t.v = at.v;
      if (line.kind === 'single' && !this.reserve(line, t)) { this.working.delete(trip.id); this.pool.push(t); t.trip = null; return null; }
    }
    t.delay = 0;
    this.trains.push(t);
    return t;
  }

  /** the clock jumped (time set on the menu, "wait for the train", load): every train goes to where the timetable has it now */
  jumpTo(sec: number): void {
    for (const t of [...this.trains]) if (!t.manual) this.retire(t);
    this.owner.clear();
    for (const t of this.trains) this.reserveHeld(t);
    this.now = sec; this.done.clear();
    for (const trip of this.tripsBetween(sec - 1, sec + 1)) if (!this.working.has(trip.id)) this.placeOnTrip(trip, sec);
    for (const trip of this.tripsBetween(sec - DAY, sec)) if (trip.dep[0] < sec && !this.working.has(trip.id)) this.done.add(trip.id);
  }
  /** keep railway time on the world clock: small differences are absorbed, a big one is a jump */
  sync(sec: number): void { if (Math.abs(sec - this.now) > 90) this.jumpTo(sec); else this.now = sec; }

  private blockKeys(line: RailLine, t: Train): string[] {
    const a = Math.min(t.at, t.to), b = Math.max(t.at, t.to), out: string[] = [];
    for (let i = a; i < b; i++) out.push(line.index + ':' + i);
    return out;
  }
  private reserve(line: RailLine, t: Train): boolean {
    const keys = this.blockKeys(line, t);
    for (const k of keys) { const o = this.owner.get(k); if (o !== undefined && o !== t.id) return false; }
    keys.forEach((k, i) => { this.owner.set(k, t.id); t.blocks[i] = 1; });
    return true;
  }
  private reserveHeld(t: Train): void { const line = this.net.lines[t.line]; if (line.kind === 'single' && t.state === 'run') this.reserve(line, t); }
  private release(line: RailLine, t: Train): void {
    for (const [k, o] of this.owner) if (o === t.id) this.owner.delete(k);
    t.blocks.length = 0; void line;
  }

  /** a train for the player to drive (Train Driver): it works this trip; the sim keeps its blocks but leaves the moving to the player */
  takeManual(trip: Trip): Train | null {
    let t = this.working.get(trip.id) ?? null;
    if (!t) t = this.placeOnTrip(trip, Math.max(this.now, trip.arr[0]));
    if (t) t.manual = true;
    return t;
  }
  /** the player's train: it has arrived at its next call (or left one), for the timetable and the blocks */
  manualArrive(t: Train): void { this.arrive(this.net.lines[t.line], t); }
  manualDepart(t: Train): boolean { const line = this.net.lines[t.line]; if (line.kind === 'single' && !this.reserve(line, t)) return false; t.state = 'run'; if (t.trip) t.delay = this.now - t.trip.dep[t.k]; return true; }
  release1(t: Train): void { t.manual = false; this.retire(t); }

  private arrive(line: RailLine, t: Train): void {
    const trip = t.trip!;
    t.v = 0; t.k++; t.at = t.to; t.state = 'dwell';
    t.delay = this.now - trip.arr[t.k];
    if (line.kind === 'single') this.release(line, t);
    if (t.k >= trip.calls.length - 1) {                                          // the end of the trip: turn round and look for the next working
      this.working.delete(trip.id); this.done.add(trip.id);
      t.s -= t.dir * t.len;                                                       // the rear is now the front
      t.dir = (t.dir > 0 ? -1 : 1);
      t.layover = 90;
      const next = this.tripsBetween(this.now, this.now + 1800).filter((x) => x.line === trip.line && x.kind === trip.kind && x.dir === t.dir && x.calls[0] === t.at && !this.working.has(x.id) && !this.done.has(x.id) && x.dep[0] >= this.now + 60).sort((a, b) => a.dep[0] - b.dep[0])[0];
      if (next) { this.assign(t, next, 0); t.dwell = next.dep[0] - this.now; t.layover = 0; }
      else t.dwell = t.layover;
      return;
    }
    t.to = trip.calls[t.k + 1];
    t.dwell = Math.max(trip.kind === 'passenger' ? 20 : 60, trip.dep[t.k] - this.now);
  }

  step(dt: number): void {
    this.now += dt;
    // new trips: a train comes out of the sidings to the origin platform a few minutes before departure
    this.spawnAcc += dt;
    if (this.spawnAcc >= 1) {
      this.spawnAcc = 0;
      for (const trip of this.tripsBetween(this.now, this.now + PREP)) {
        if (this.working.has(trip.id) || this.done.has(trip.id) || this.now < trip.arr[0] || this.now >= trip.dep[0]) continue;
        // the platform must be free of another train in the same direction
        const line = this.net.lines[trip.line], st = line.stops[trip.calls[0]];
        if (this.trains.some((o) => o.line === trip.line && o.dir === trip.dir && Math.abs(o.s - st.s) < 260)) continue;
        this.placeOnTrip(trip, this.now);
      }
    }
    for (const t of [...this.trains]) {
      if (t.manual) { t.hidden = profileModeAt(this.net.lines[t.line].profile, Math.max(0, Math.min(this.net.lines[t.line].profile.len, t.s))) === 'tunnel'; continue; }
      const line = this.net.lines[t.line], P = line.profile, a = ACCEL[t.kind], d = DECEL[t.kind];
      if (t.state === 'dwell') {
        t.dwell -= dt; t.v = 0;
        if (t.dwell <= 0) {
          if (!t.trip) { this.retire(t); continue; }                              // no working: off to the sidings
          if (t.layover > 0) { this.retire(t); continue; }
          t.state = 'hold';
        }
        continue;
      }
      if (t.state === 'hold') {
        t.v = 0;
        if (line.kind === 'single' ? this.reserve(line, t) : true) { t.state = 'run'; if (t.trip) t.delay = this.now - t.trip.dep[t.k]; }
        continue;
      }
      // running
      const stop = line.stops[t.to];
      const stopF = stopFront(stop, t.dir, t.len);
      const dRem = (stopF - t.s) * t.dir;
      let vt = CRUISE[t.kind];
      for (let q = 0; q <= 160; q += 40) vt = Math.min(vt, curveLimit(P, t.s + t.dir * q, t.kind));
      vt = Math.min(vt, Math.sqrt(2 * d * Math.max(0, dRem - 3)) + 0.3);
      // headway: the nearest train ahead on the same line and direction
      for (const o of this.trains) {
        if (o === t || o.line !== t.line || o.dir !== t.dir) continue;
        const gap = (o.s - t.s) * t.dir - o.len;
        if (gap > -5 && gap < 900) vt = Math.min(vt, Math.sqrt(2 * d * Math.max(0, gap - 80)));
      }
      t.v += Math.max(-d * 1.3 * dt, Math.min(a * dt, vt - t.v));
      if (t.v < 0) t.v = 0;
      t.s += t.dir * t.v * dt;
      if (dRem < 0.4 || (dRem < 6 && t.v < 0.5)) { t.s = stopF; this.arrive(line, t); }
      t.hidden = profileModeAt(P, Math.max(0, Math.min(P.len, t.s))) === 'tunnel';
    }
    // level crossings: closed while a train is coming or on it
    for (const c of this.net.crossings) {
      if (!c.level) continue;
      let closed = false;
      for (const t of this.trains) {
        if (t.line !== c.line) continue;
        const ahead = Math.max(90, t.v * 15), tail = t.s - t.dir * t.len;
        const lo = t.dir > 0 ? tail - 14 : t.s - ahead, hi = t.dir > 0 ? t.s + ahead : tail + 14;
        if (c.s >= lo && c.s <= hi) { closed = true; break; }
      }
      c.closed = closed; c.closedFor = closed ? c.closedFor + dt : 0;
    }
  }

  /** position and heading of a point `back` metres behind the front of a train, plus the track offset */
  place(t: Train, back: number, out = { x: 0, z: 0, yaw: 0, y: 0 }): { x: number; z: number; yaw: number; y: number } {
    const line = this.net.lines[t.line], P = line.profile;
    const s = Math.max(0, Math.min(P.len, t.s - t.dir * back));
    const sm = sampleAt(P.pts, P.cum, s);
    const nx = -sm.dz, nz = sm.dx;
    out.x = sm.x + nx * t.lane; out.z = sm.z + nz * t.lane;
    out.yaw = Math.atan2(sm.dx * t.dir, sm.dz * t.dir);
    const f = Math.max(0, Math.min(P.pts.length - 1.001, s / 10)), i = Math.floor(f);
    out.y = P.y[i] + (P.y[i + 1] - P.y[i]) * (f - i);
    return out;
  }

  /** the trains due to leave a station (by its id, on every line that calls there), soonest first */
  departures(stationId: string, n = 8, kinds: TrainKind[] = ['passenger']): Departure[] {
    const out: Departure[] = [];
    for (const trip of this.tripsBetween(this.now - 600, this.now + 4 * 3600)) {
      if (!kinds.includes(trip.kind) || this.done.has(trip.id)) continue;
      const line = this.net.lines[trip.line];
      const call = trip.calls.findIndex((ci) => line.stops[ci].id === stationId);
      if (call < 0 || call === trip.calls.length - 1) continue;                    // not calling here, or terminating here
      const train = this.working.get(trip.id) ?? null;
      if (train && (train.k > call || (train.k === call && train.state === 'run'))) continue;   // gone
      const delay = Math.max(0, train?.delay ?? 0), expected = trip.dep[call] + delay;
      if (!train && trip.dep[call] < this.now) continue;
      const boarding = !!train && train.k === call && (train.state === 'dwell' || train.state === 'hold') && !train.layover;
      out.push({ trip, lineName: line.name, serviceNo: trip.serviceNo, dest: trip.dest, kind: trip.kind, time: trip.dep[call], expected, status: boarding ? 'boarding' : delay >= 120 ? 'late' : expected - this.now < 120 ? 'due' : 'on time', train, call, platform: line.kind === 'double' ? (trip.dir > 0 ? 1 : 2) : 1 });
    }
    out.sort((a, b) => a.expected - b.expected);
    return out.slice(0, n);
  }

  /** the stations on the network: id, name, position, the lines calling */
  stations(): { id: string; name: string; kind: Stop['kind']; x: number; z: number; lines: number[] }[] {
    const m = new Map<string, { id: string; name: string; kind: Stop['kind']; x: number; z: number; lines: number[] }>();
    for (const line of this.net.lines) for (const st of line.stops) {
      const p = sampleAt(line.profile.pts, line.profile.cum, st.s);
      const e = m.get(st.id); if (e) { if (!e.lines.includes(line.index)) e.lines.push(line.index); continue; }
      m.set(st.id, { id: st.id, name: st.name, kind: st.kind, x: p.x, z: p.z, lines: [line.index] });
    }
    return [...m.values()];
  }

  /** Live operating timetable snapshot for UI schedule board (passenger & freight). */
  schedule(): TrainScheduleRow[] {
    const tmp = { x: 0, z: 0, yaw: 0, y: 0 };
    return this.trains.filter((t) => t.trip).map((t) => {
      const line = this.net.lines[t.line], trip = t.trip!;
      const dwelling = t.state !== 'run';
      const target = line.stops[dwelling ? t.at : t.to] ?? line.stops[0];
      const due = dwelling ? trip.dep[t.k] : trip.arr[Math.min(t.k + 1, trip.arr.length - 1)];
      const delay = Math.max(0, t.delay);
      this.place(t, 0, tmp);
      return {
        id: t.id, serviceNo: t.serviceNo, serviceName: t.serviceName, kind: t.kind, lineName: line.name, state: t.state,
        nextStop: target.name, etaSec: Math.max(0, Math.round(due + delay - this.now)), speedKmh: Math.round(t.v * 3.6), x: tmp.x, z: tmp.z,
        dest: trip.dest, due, delaySec: Math.round(t.delay),
      };
    });
  }
}

/**
 * networkAudit.ts — the planning commission's check of the road network the car actually drives on (the final, load-time network: city streets,
 * county roads, town streets, lanes, driveways, scenic and access roads after every reroute and trim). Pure data, no three.js: region.ts runs it at load
 * (window.apexNetAudit) and tests/networkAudit.test.ts runs it on the same data in Node.
 *
 * What a real engineer would reject:
 *   - orphans: a road that does not reach the main network;
 *   - dead ends with no purpose: a road end is fine at a cul-de-sac, a driveway, a lot, a dock, a trailhead, a venue or the edge of the map, nowhere else;
 *   - skew junctions (two legs closer than 60°), junctions too close together (< 40 m on streets, < 150 m on rural roads), more than four legs;
 *   - grades over the class's cap;
 *   - a freeway or a ramp crossing anything at grade (a freeway meets other roads only by ramps; a ramp meets a street only at its end).
 */
import { buildRoadGraph, type RoadClass as SimClass, type RoadGraph, type RoadInput } from '../sim/network';

export type NetClass = 'freeway' | 'ramp' | 'highway' | 'arterial' | 'collector' | 'rural' | 'street' | 'lane' | 'drive' | 'service';

export interface NetRoad {
  id: string;
  cls: NetClass;
  pts: [number, number][];
  /** design height of each point (the graded profile), when known: crossings more than 1.5 m apart in height are bridges, not junctions */
  ys?: number[];
  half?: number;
  /** a city street (Detroit grid): 40 m junction spacing and a 12 % grade cap (15 % in short pockets) */
  city?: boolean;
  /** what the road's ends serve, when the planner knows (a cul-de-sac bulb, a lot, a dock…): those ends are never "purposeless" */
  endPurpose?: [string | null, string | null];
  /** where this road is carried over a freeway on an overpass (networkRepair.ts) */
  bridges?: { x: number; z: number }[];
}

export type DestKind = 'lot' | 'driveway' | 'culdesac' | 'dock' | 'trailhead' | 'venue' | 'parking' | 'site' | 'edge' | 'station' | 'farm';
export interface NetDestination { x: number; z: number; r: number; kind: DestKind }

export interface AuditOptions {
  destinations?: NetDestination[];
  /** the world's edge: a road that runs off the map has somewhere to go */
  bounds?: { x0: number; x1: number; z0: number; z1: number };
  /** height of the driven surface, used for grades when a road carries no `ys` */
  heightAt?: (x: number, z: number) => number;
  /** how many examples of each problem to keep (with positions) */
  examples?: number;
  /** stretches where a limited-access road runs in a cut below the streets (the downtown trench): a crossing there is an overpass */
  sunken?: (x: number, z: number) => boolean;
}

export interface AuditIssue { x: number; z: number; road: string; note?: string }
export interface AuditReport {
  roads: number; km: number; nodes: number; junctions: number;
  components: number; mainKm: number;
  orphanRoads: number; orphanKm: number;
  deadEnds: number; purposelessDeadEnds: number;
  acuteJunctions: number; tightSpacing: number; overLegged: number;
  overGrade: number; overGradeRoads: number;
  atGradeFreeway: number;
  /** a freeway or ramp crossing another road in plan with no structure between them (no overpass, no trench, no height difference): the car could drive across */
  unbridgedCrossings: number;
  examples: Record<'orphan' | 'deadEnd' | 'acute' | 'spacing' | 'legs' | 'grade' | 'atGrade' | 'unbridged', AuditIssue[]>;
}

/** the graph's class for each network class; freeways and ramps are limited access */
const SIM: Record<NetClass, SimClass> = { freeway: 'highway', ramp: 'ramp', highway: 'highway', arterial: 'avenue', collector: 'collector', rural: 'collector', street: 'street', lane: 'dirt', drive: 'service', service: 'service' };
export const LIMITED = (c: NetClass): boolean => c === 'freeway' || c === 'ramp';
/** grade caps (rise over run) the audit holds each class to; ROAD_RULES in services/civil/grade.ts plus a 1 % survey tolerance */
export const GRADE_CAP: Record<NetClass, number> = { freeway: 0.06, ramp: 0.08, highway: 0.07, arterial: 0.09, collector: 0.11, rural: 0.11, street: 0.12, lane: 0.13, drive: 0.15, service: 0.13 };
const CITY_POCKET = 0.15;

function segX(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): { t: number; u: number } | null {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1], den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

export function toRoadInputs(roads: NetRoad[]): RoadInput[] {
  return roads.filter((r) => r.pts.length >= 2).map((r) => ({ id: r.id, cls: SIM[r.cls], pts: r.pts.map((p) => [p[0], p[1]] as [number, number]), half: r.half, limited: LIMITED(r.cls), ys: r.ys }));
}

export function auditNetwork(roads: NetRoad[], o: AuditOptions = {}): AuditReport & { graph: RoadGraph } {
  const keep = o.examples ?? 12;
  const byId = new Map(roads.map((r) => [r.id, r] as const));
  const graph = buildRoadGraph(toRoadInputs(roads));
  const { nodes, edges } = graph;
  const ex: AuditReport['examples'] = { orphan: [], deadEnd: [], acute: [], spacing: [], legs: [], grade: [], atGrade: [], unbridged: [] };
  const push = (k: keyof AuditReport['examples'], i: AuditIssue): void => { if (ex[k].length < keep) ex[k].push(i); };

  // undirected adjacency: each piece of road once, at both its ends
  const legs: { e: number; other: number; road: string; dir: [number, number] }[][] = nodes.map(() => []);
  const dirAt = (pts: [number, number][], fromStart: boolean): [number, number] => {
    const P = fromStart ? pts : pts.slice().reverse(), a = P[0];
    let b = P[P.length - 1];
    let acc = 0;
    for (let i = 1; i < P.length; i++) { acc += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); b = P[i]; if (acc >= 15) break; }
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const und: number[] = [];
  for (const e of edges) {
    if (e.twin >= 0 && e.twin < e.id) continue;
    und.push(e.id);
    legs[e.a].push({ e: e.id, other: e.b, road: e.road, dir: dirAt(e.pts, true) });
    legs[e.b].push({ e: e.id, other: e.a, road: e.road, dir: dirAt(e.pts, false) });
  }
  const clsOf = (road: string): NetClass => byId.get(road)?.cls ?? 'street';

  // ---- connected parts: the biggest (by length) is the network, the rest are orphans ----
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (const id of und) { const e = edges[id]; parent[find(e.a)] = find(e.b); }
  const compKm = new Map<number, number>();
  for (const id of und) { const e = edges[id], c = find(e.a); compKm.set(c, (compKm.get(c) ?? 0) + e.len / 1000); }
  let main = -1, mainKm = 0;
  for (const [c, km] of compKm) if (km > mainKm) { mainKm = km; main = c; }
  const orphanRoads = new Set<string>(); let orphanKm = 0;
  const inMain = new Set<string>();
  for (const id of und) { const e = edges[id]; if (find(e.a) === main) inMain.add(e.road); }
  for (const id of und) {
    const e = edges[id];
    if (find(e.a) === main) continue;
    orphanKm += e.len / 1000;
    if (!inMain.has(e.road) && !orphanRoads.has(e.road)) { orphanRoads.add(e.road); push('orphan', { x: e.pts[0][0], z: e.pts[0][1], road: e.road, note: `${(compKm.get(find(e.a)) ?? 0).toFixed(2)} km island` }); }
  }

  // ---- dead ends ----
  // a street with driveways along its end serves the houses on it: every driveway's mouth is a destination too
  const dests = [...(o.destinations ?? []), ...driveMouths(roads)];
  const cell = 200, destGrid = new Map<string, NetDestination[]>();
  for (const d of dests) {
    for (let gx = Math.floor((d.x - d.r) / cell); gx <= Math.floor((d.x + d.r) / cell); gx++) for (let gz = Math.floor((d.z - d.r) / cell); gz <= Math.floor((d.z + d.r) / cell); gz++) {
      const k = gx + ',' + gz; let l = destGrid.get(k); if (!l) destGrid.set(k, (l = [])); l.push(d);
    }
  }
  const served = (x: number, z: number): boolean => {
    const l = destGrid.get(Math.floor(x / cell) + ',' + Math.floor(z / cell));
    if (l) for (const d of l) if (Math.hypot(d.x - x, d.z - z) <= d.r) return true;
    const b = o.bounds;
    return !!b && (x < b.x0 + 150 || x > b.x1 - 150 || z < b.z0 + 150 || z > b.z1 - 150);
  };
  let deadEnds = 0, purposeless = 0;
  nodes.forEach((n, i) => {
    if (legs[i].length !== 1) return;
    const L = legs[i][0], r = byId.get(L.road);
    if (!r || r.cls === 'drive') return;                                   // a driveway ends at its building
    if (find(i) !== main) return;                                          // counted as an orphan already
    deadEnds++;
    const atStart = Math.hypot(r.pts[0][0] - n.x, r.pts[0][1] - n.z) < 5, atEnd = Math.hypot(r.pts[r.pts.length - 1][0] - n.x, r.pts[r.pts.length - 1][1] - n.z) < 5;
    if ((atStart && r.endPurpose?.[0]) || (atEnd && r.endPurpose?.[1])) return;
    if (r.cls === 'freeway' || r.cls === 'ramp') { if (served(n.x, n.z)) return; } else if (served(n.x, n.z)) return;
    purposeless++;
    push('deadEnd', { x: n.x, z: n.z, road: L.road, note: r.cls });
  });

  // ---- junctions: angles, spacing, legs, at-grade freeway ----
  let junctions = 0, acute = 0, overLegged = 0, atGrade = 0;
  const isJ = (i: number): boolean => legs[i].filter((l) => clsOf(l.road) !== 'drive').length >= 3;
  nodes.forEach((n, i) => {
    const L = legs[i].filter((l) => clsOf(l.road) !== 'drive');
    // a freeway or ramp meeting a non-limited road here: legal only where a ramp ends (its terminal at the street) or the freeway itself ends
    const lim = L.filter((l) => LIMITED(clsOf(l.road))), open = L.filter((l) => !LIMITED(clsOf(l.road)));
    if (lim.length && open.length) {
      const through = (road: string) => L.filter((l) => l.road === road).length >= 2;
      const bad = lim.some((l) => through(l.road));
      if (bad) { atGrade++; push('atGrade', { x: n.x, z: n.z, road: lim[0].road, note: `${clsOf(lim[0].road)} × ${clsOf(open[0].road)}` }); }
    }
    if (L.length < 3) return;
    junctions++;
    if (L.length > 4) { overLegged++; push('legs', { x: n.x, z: n.z, road: L[0].road, note: `${L.length} legs` }); }
    if (lim.length) return;                                                // ramp merges are tangential by design
    let minA = 180;
    for (let a = 0; a < L.length; a++) for (let b = a + 1; b < L.length; b++) {
      const d = L[a].dir[0] * L[b].dir[0] + L[a].dir[1] * L[b].dir[1];
      minA = Math.min(minA, Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI);
    }
    if (minA < 60) { acute++; push('acute', { x: n.x, z: n.z, road: L[0].road, note: `${minA.toFixed(0)}°` }); }
  });
  let tight = 0;
  for (const id of und) {
    const e = edges[id];
    if (!isJ(e.a) || !isJ(e.b)) continue;
    const r = byId.get(e.road); if (!r || r.cls === 'drive' || LIMITED(r.cls)) continue;
    const min = r.city || r.cls === 'street' || r.cls === 'arterial' ? 40 : 150;
    if (e.len < min) { tight++; push('spacing', { x: (nodes[e.a].x + nodes[e.b].x) / 2, z: (nodes[e.a].z + nodes[e.b].z) / 2, road: e.road, note: `${e.len.toFixed(0)} m` }); }
  }

  // ---- physical crossings of the limited-access roads ----
  let unbridged = 0;
  {
    const lim = roads.filter((r) => LIMITED(r.cls)), others = roads.filter((r) => !LIMITED(r.cls) && r.cls !== 'drive');
    const C = 100, grid = new Map<string, { r: NetRoad; i: number }[]>();
    for (const r of others) for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      for (let gx = Math.floor(Math.min(a[0], b[0]) / C); gx <= Math.floor(Math.max(a[0], b[0]) / C); gx++) for (let gz = Math.floor(Math.min(a[1], b[1]) / C); gz <= Math.floor(Math.max(a[1], b[1]) / C); gz++) {
        const k = gx + ',' + gz; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push({ r, i });
      }
    }
    for (const L of lim) for (let i = 0; i < L.pts.length - 1; i++) {
      const a = L.pts[i], b = L.pts[i + 1], seen = new Set<string>();
      for (let gx = Math.floor(Math.min(a[0], b[0]) / C); gx <= Math.floor(Math.max(a[0], b[0]) / C); gx++) for (let gz = Math.floor(Math.min(a[1], b[1]) / C); gz <= Math.floor(Math.max(a[1], b[1]) / C); gz++) {
        for (const w of grid.get(gx + ',' + gz) ?? []) {
          const key = w.r.id + ':' + w.i; if (seen.has(key)) continue; seen.add(key);
          const p = w.r.pts[w.i], q = w.r.pts[w.i + 1];
          const h = segX(a, b, p, q); if (!h) continue;
          // the other road only touching the freeway with its end is a terminus (a ramp's street end), not a crossing
          if ((w.i === 0 && h.u < 0.02) || (w.i === w.r.pts.length - 2 && h.u > 0.98)) continue;
          if ((i === 0 && h.t < 0.02) || (i === L.pts.length - 2 && h.t > 0.98)) continue;     // the freeway's own end: its terminus junction
          const x = a[0] + (b[0] - a[0]) * h.t, z = a[1] + (b[1] - a[1]) * h.t;
          if (w.r.bridges?.some((g) => Math.hypot(g.x - x, g.z - z) < 40)) continue;
          if (L.bridges?.some((g) => Math.hypot(g.x - x, g.z - z) < 40)) continue;           // the freeway is on a structure of its own here (the Gateway)
          if (o.sunken?.(x, z)) continue;
          if (L.ys && w.r.ys) { const y1 = L.ys[i] + (L.ys[i + 1] - L.ys[i]) * h.t, y2 = w.r.ys[w.i] + (w.r.ys[w.i + 1] - w.r.ys[w.i]) * h.u; if (Math.abs(y1 - y2) >= 1.5) continue; }
          unbridged++; push('unbridged', { x, z, road: L.id, note: `${L.cls} × ${w.r.cls}` });
        }
      }
    }
  }

  // ---- grades ----
  let overGrade = 0; const steepRoads = new Set<string>();
  for (const r of roads) {
    if (r.pts.length < 2 || (!r.ys && !o.heightAt)) continue;
    // resample every 10 m along the road
    const ys = r.ys ?? r.pts.map((p) => o.heightAt!(p[0], p[1]));
    const S: { s: number; y: number; x: number; z: number }[] = [];
    let s = 0;
    for (let i = 0; i < r.pts.length; i++) {
      if (i) s += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]);
      S.push({ s, y: ys[i], x: r.pts[i][0], z: r.pts[i][1] });
    }
    const cap = GRADE_CAP[r.cls];
    let run = 0, bad = 0;
    for (let i = 1, j = 0; i < S.length; i++) {
      while (S[i].s - S[j].s > 30 && j < i - 1) j++;
      const d = S[i].s - S[j].s; if (d < 10) continue;
      const g = Math.abs(S[i].y - S[j].y) / d;
      // a city street may pitch to 15 % over a short pocket (no more than 60 m); anywhere else the cap holds
      if (g > cap) { run += S[i].s - S[i - 1].s; if (!r.city || g > CITY_POCKET || run > 60) bad++; }
      else run = 0;
    }
    if (bad) { overGrade += bad; steepRoads.add(r.id); push('grade', { x: r.pts[0][0], z: r.pts[0][1], road: r.id, note: r.cls }); }
  }

  return {
    graph,
    roads: roads.length, km: und.reduce((a, id) => a + edges[id].len, 0) / 1000, nodes: nodes.length, junctions,
    components: compKm.size, mainKm,
    orphanRoads: orphanRoads.size, orphanKm,
    deadEnds, purposelessDeadEnds: purposeless,
    acuteJunctions: acute, tightSpacing: tight, overLegged,
    overGrade, overGradeRoads: steepRoads.size,
    atGradeFreeway: atGrade, unbridgedCrossings: unbridged,
    examples: ex,
  };
}

/** both ends of every driveway (one is on its street, the other at the building), as destinations for a dead end within 40 m */
export function driveMouths(roads: { cls?: NetClass; pts?: [number, number][] }[]): NetDestination[] {
  const out: NetDestination[] = [];
  for (const r of roads) if (r.cls === 'drive' && r.pts && r.pts.length) for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) out.push({ x: p[0], z: p[1], r: 40, kind: 'driveway' });
  return out;
}

/** the report without the graph, rounded, for logs and the dev hook */
export function auditSummary(r: AuditReport): Record<string, number> {
  const k = ['roads', 'km', 'junctions', 'components', 'orphanRoads', 'orphanKm', 'deadEnds', 'purposelessDeadEnds', 'acuteJunctions', 'tightSpacing', 'overLegged', 'overGradeRoads', 'atGradeFreeway', 'unbridgedCrossings'] as const;
  return Object.fromEntries(k.map((x) => [x, Math.round((r[x] as number) * 100) / 100]));
}

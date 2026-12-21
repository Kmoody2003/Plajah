/**
 * networkRepair.ts — the planning commission's corrections to the country network before it is graded and built (region.ts runs it once at load,
 * right after the airfield reroute; tests/netWorld.ts runs it the same way). Pure data.
 *
 *   1. The regional freeway is limited access all the way. Through the city grid it runs in its trench (plan_trench.py; the streets over it are
 *      sorted by trenchCut.ts before this pass), so it arrives here in pieces joined by structure spans; nothing here makes it a surface road.
 *   2. Where a country road crosses the freeway it is carried over on an overpass (roadGrade.ts `over`; countryScenes draws the deck, fascia and
 *      parapets). A highway that crosses it gets a diamond interchange: four ramps between the freeway and the highway. A subdivision's streets
 *      are not all bridged: the freeway cut the subdivision in two, one street per 500 m keeps its overpass and the rest end in a cul-de-sac at the
 *      freeway's fence.
 *   3. Every piece of road joins the network: an island is linked to the nearest road of the main network by a short connector (squared to the road
 *      it meets, never over water or across the freeway); an island no connector can reach is not built.
 *   4. A road end that serves nothing (no lot, driveway, dock, trailhead, venue, cul-de-sac, station or map edge) is taken back to its last junction
 *      instead of being run on.
 */
import { buildRoadGraph } from '../sim/network';
import { segIntersect } from '../sim/geom';
import { finalNetwork, type CityRunLike, type CountryRoadLike } from './finalNetwork';
import { LIMITED, driveMouths, toRoadInputs, type NetDestination } from './networkAudit';

export interface RepairRoad extends CountryRoadLike {
  /** the freeway's at-grade piece through the city: a surface boulevard */
  boulevard?: boolean;
  /** a freeway ramp this pass built */
  ramp?: boolean;
  /** a link this pass built to join an island to the network */
  connector?: boolean;
  /** overpasses for the grade pass (roadGrade.ts GradeRoad.over) */
  over?: { x: number; z: number; r?: number; clear?: number }[];
  airfieldAccess?: boolean;
  /** part of the network this pass may join to but never cut, trim or leave out (the scenic roads, the hidden roads) */
  fixed?: boolean;
  /** a span on a structure drawn on its own (the freeway on a bridge or in the trench): limited access, links only at its ends */
  structure?: boolean;
  [k: string]: unknown;
}

export interface RepairOptions {
  city: CityRunLike[];
  water?: (x: number, z: number) => boolean;
  destinations?: NetDestination[];
  bounds?: { x0: number; x1: number; z0: number; z1: number };
}
export interface RepairStats {
  boulevardM: number; overpasses: number; culDeSacs: number; interchanges: number; ramps: number;
  connectors: number; islandsDropped: number; roadsDropped: number; tailsTrimmed: number; tailM: number;
  cityIslands: number; rounds: number;
}

type P = number[];
const len = (xz: P[]): number => { let s = 0; for (let i = 1; i < xz.length; i++) s += Math.hypot(xz[i][0] - xz[i - 1][0], xz[i][1] - xz[i - 1][1]); return s; };
/** the polyline cut at arc length a..b */
function slice(xz: P[], a: number, b: number): P[] {
  const out: P[] = []; let s = 0;
  const at = (i: number, t: number): P => [xz[i][0] + (xz[i + 1][0] - xz[i][0]) * t, xz[i][1] + (xz[i + 1][1] - xz[i][1]) * t];
  for (let i = 0; i < xz.length - 1; i++) {
    const L = Math.hypot(xz[i + 1][0] - xz[i][0], xz[i + 1][1] - xz[i][1]), s1 = s + L;
    if (s1 >= a && s <= b && L > 0) {
      if (!out.length) out.push(at(i, Math.max(0, (a - s) / L)));
      if (s1 <= b) out.push([xz[i + 1][0], xz[i + 1][1]]); else { out.push(at(i, (b - s) / L)); break; }
    }
    s = s1;
  }
  return out;
}
/** arc length along a polyline of segment i at fraction t */
const arcAt = (xz: P[], i: number, t: number): number => { let s = 0; for (let k = 0; k < i; k++) s += Math.hypot(xz[k + 1][0] - xz[k][0], xz[k + 1][1] - xz[k][1]); return s + t * Math.hypot(xz[i + 1][0] - xz[i][0], xz[i + 1][1] - xz[i][1]); };
const pointAt = (xz: P[], s: number): { x: number; z: number; tx: number; tz: number } => {
  let acc = 0;
  for (let i = 0; i < xz.length - 1; i++) {
    const L = Math.hypot(xz[i + 1][0] - xz[i][0], xz[i + 1][1] - xz[i][1]);
    if (acc + L >= s || i === xz.length - 2) { const t = L ? Math.max(0, Math.min(1, (s - acc) / L)) : 0; return { x: xz[i][0] + (xz[i + 1][0] - xz[i][0]) * t, z: xz[i][1] + (xz[i + 1][1] - xz[i][1]) * t, tx: (xz[i + 1][0] - xz[i][0]) / (L || 1), tz: (xz[i + 1][1] - xz[i][1]) / (L || 1) }; }
    acc += L;
  }
  return { x: xz[0][0], z: xz[0][1], tx: 1, tz: 0 };
};
/** a point hash for "within r of this line" tests */
function corridor(lines: P[][], cell = 40): (x: number, z: number, r: number) => boolean {
  const h = new Map<string, number[]>();
  for (const xz of lines) for (let i = 0; i < xz.length - 1; i++) {
    const n = Math.max(1, Math.ceil(Math.hypot(xz[i + 1][0] - xz[i][0], xz[i + 1][1] - xz[i][1]) / 10));
    for (let k = 0; k <= n; k++) {
      const x = xz[i][0] + (xz[i + 1][0] - xz[i][0]) * k / n, z = xz[i][1] + (xz[i + 1][1] - xz[i][1]) * k / n, key = Math.floor(x / cell) + ',' + Math.floor(z / cell);
      let a = h.get(key); if (!a) h.set(key, (a = [])); a.push(x, z);
    }
  }
  return (x, z, r) => {
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell), m = Math.ceil(r / cell);
    for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) { const a = h.get((cx + i) + ',' + (cz + j)); if (a) for (let k = 0; k < a.length; k += 2) if (Math.hypot(a[k] - x, a[k + 1] - z) < r) return true; }
    return false;
  };
}
void corridor;
const isFreeway = (r: RepairRoad): boolean => (r.half ?? 0) >= 9 && !r.boulevard && r.kind !== 'drive' && !r.fixed;

/** Compute [minX, minZ, maxX, maxZ] bounding box of a polyline */
function polyBox(xz: P[]): [number, number, number, number] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < xz.length; i++) {
    const x = xz[i][0], z = xz[i][1];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return [x0, z0, x1, z1];
}

const DEST_CELL = 200;
const destCellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
function buildDestGrid(dests: NetDestination[]): Map<number, NetDestination[]> {
  const g = new Map<number, NetDestination[]>();
  for (let i = 0; i < dests.length; i++) {
    const d = dests[i];
    const gx0 = Math.floor((d.x - d.r) / DEST_CELL), gx1 = Math.floor((d.x + d.r) / DEST_CELL);
    const gz0 = Math.floor((d.z - d.r) / DEST_CELL), gz1 = Math.floor((d.z + d.r) / DEST_CELL);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const k = destCellKey(gx, gz);
      let a = g.get(k); if (!a) { a = []; g.set(k, a); }
      a.push(d);
    }
  }
  return g;
}

/** Some imported connector chords run back along the street they are meant
 * to join. Only remove one if a single retained street covers the whole chord. */
export function uniqueStreetLinks(input: RepairRoad[]): RepairRoad[] {
  const streets = input.filter(r => r.kind === 'paved' && !r.connector && r.town && !r.fixed && !r.over?.length);
  const streetBoxes = streets.map(s => polyBox(s.xz));
  // A short connector may have been exported twice by streets of different
  // widths. Keep one physical road, using the wider cross-section.
  const links = new Map<string, RepairRoad>();
  for (const r of input) {
    if (!r.connector || r.fixed || r.over?.length || r.kind !== 'paved' || r.xz.length !== 2) continue;
    const key = [r.town, ...r.xz.map(p => p.join(',')).sort()].join('|');
    const old = links.get(key);
    if (!old || (r.half ?? 3.4) > (old.half ?? 3.4)) links.set(key, r);
  }
  const preferred = new Set(links.values());
  return input.filter(r => {
    if (!r.connector || r.fixed || r.over?.length || r.kind !== 'paved' || r.xz.length !== 2) return true;
    const [a, b] = r.xz;
    if (!preferred.delete(r)) return false;
    const length = len(r.xz);
    if (!r.town || length > 120) return true;
    const steps = Math.max(2, Math.ceil(length / 4));
    const cMinX = Math.min(a[0], b[0]), cMaxX = Math.max(a[0], b[0]);
    const cMinZ = Math.min(a[1], b[1]), cMaxZ = Math.max(a[1], b[1]);
    for (let si = 0; si < streets.length; si++) {
      const sb = streetBoxes[si];
      const street = streets[si];
      const limit = Math.min(3.4, street.half ?? 3.4);
      if (sb[2] + limit < cMinX || sb[0] - limit > cMaxX || sb[3] + limit < cMinZ || sb[1] - limit > cMaxZ) continue;
      const limit2 = limit * limit;
      let allCovered = true;
      for (let j = 0; j <= steps; j++) {
        const x = a[0] + (b[0] - a[0]) * j / steps, z = a[1] + (b[1] - a[1]) * j / steps;
        let covered = false;
        for (let k = 1; k < street.xz.length; k++) {
          const p = street.xz[k - 1], q = street.xz[k], dx = q[0] - p[0], dz = q[1] - p[1];
          const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1)));
          if ((x - p[0] - t * dx) ** 2 + (z - p[1] - t * dz) ** 2 <= limit2) { covered = true; break; }
        }
        if (!covered) { allCovered = false; break; }
      }
      if (allCovered) return false;
    }
    return true;
  });
}

interface RepairState {
  roads: RepairRoad[];
  city: CityRunLike[];
  removedCity: CityRunLike[];
  st: RepairStats;
  baseDestGrid: Map<number, NetDestination[]>;
  water: (x: number, z: number) => boolean;
  bounds?: RepairOptions['bounds'];
}

function prepareRepair(input: RepairRoad[], o: RepairOptions): RepairState {
  const st: RepairStats = { boulevardM: 0, overpasses: 0, culDeSacs: 0, interchanges: 0, ramps: 0, connectors: 0, islandsDropped: 0, roadsDropped: 0, tailsTrimmed: 0, tailM: 0, cityIslands: 0, rounds: 0 };
  let roads = uniqueStreetLinks(input);
  st.roadsDropped += input.length - roads.length;
  const city = o.city.slice();
  const removedCity: CityRunLike[] = [];

  // ---- 1. (the freeway through the city is in its trench: see trenchCut.ts) ----

  // ---- 2. crossings of the freeway: overpasses, cul-de-sacs, interchanges ----
  const roadBoxes = roads.map((r) => polyBox(r.xz));
  const fwIndices: number[] = [];
  for (let ri = 0; ri < roads.length; ri++) if (isFreeway(roads[ri])) fwIndices.push(ri);
  interface Hit { r: RepairRoad; s: number; f: RepairRoad; fs: number; x: number; z: number; ang: number }
  const hits: Hit[] = [];
  for (const fi of fwIndices) {
    const f = roads[fi], fb = roadBoxes[fi];
    for (let ri = 0; ri < roads.length; ri++) {
      if (ri === fi) continue;
      const r = roads[ri];
      if (isFreeway(r) || r.boulevard || r.fixed) continue;
      const rb = roadBoxes[ri];
      if (rb[2] < fb[0] || rb[0] > fb[2] || rb[3] < fb[1] || rb[1] > fb[3]) continue;
      for (let i = 0; i < f.xz.length - 1; i++) for (let j = 0; j < r.xz.length - 1; j++) {
        const h = segIntersect(f.xz[i] as [number, number], f.xz[i + 1] as [number, number], r.xz[j] as [number, number], r.xz[j + 1] as [number, number]);
        if (!h) continue;
        const s = arcAt(r.xz, j, h.u); if (s < 1 || s > len(r.xz) - 1) continue;          // an end on the freeway is a terminus, not a crossing
        const x = f.xz[i][0] + (f.xz[i + 1][0] - f.xz[i][0]) * h.t, z = f.xz[i][1] + (f.xz[i + 1][1] - f.xz[i][1]) * h.t;
        const a = Math.atan2(f.xz[i + 1][1] - f.xz[i][1], f.xz[i + 1][0] - f.xz[i][0]), b = Math.atan2(r.xz[j + 1][1] - r.xz[j][1], r.xz[j + 1][0] - r.xz[j][0]);
        hits.push({ r, s, f, fs: arcAt(f.xz, i, h.t), x, z, ang: Math.abs(Math.sin(b - a)) });
      }
    }
  }
  // subdivision streets: one overpass per 500 m of freeway, on the longest street; the rest end at the freeway
  const town = hits.filter((h) => h.r.town && h.r.kind !== 'drive').sort((a, b) => a.fs - b.fs);
  const keepTown = new Set<Hit>();
  for (let i = 0; i < town.length;) {
    let j = i; while (j + 1 < town.length && town[j + 1].f === town[i].f && town[j + 1].fs - town[j].fs < 500) j++;
    let best = town[i]; for (let k = i; k <= j; k++) if (len(town[k].r.xz) * town[k].ang > len(best.r.xz) * best.ang) best = town[k];
    keepTown.add(best); i = j + 1;
  }
  const cuts = new Map<RepairRoad, number[]>();
  const ramps: RepairRoad[] = [];
  const fwTrim = new Map<RepairRoad, { start: number; end: number }>();
  const crossesOther = (xz: P[]): boolean => {
    const xb = polyBox(xz);
    for (let ri = 0; ri < roads.length; ri++) {
      const r = roads[ri];
      if (r.kind === 'drive' || isFreeway(r)) continue;
      const rb = roadBoxes[ri];
      if (rb[2] < xb[0] || rb[0] > xb[2] || rb[3] < xb[1] || rb[1] > xb[3]) continue;
      for (let i = 0; i < xz.length - 1; i++) for (let j = 0; j < r.xz.length - 1; j++) {
        const h = segIntersect(xz[i] as [number, number], xz[i + 1] as [number, number], r.xz[j] as [number, number], r.xz[j + 1] as [number, number]);
        if (h && !(i === xz.length - 2 && h.t > 0.97)) return true;            // touching the road it ends on is its terminal
      }
    }
    return false;
  };
  for (const h of hits) {
    // a crossing within 80 m of the freeway's own end is its terminus: the freeway stops at that road (a junction) instead of running a few metres past it
    const fl = len(h.f.xz);
    if (h.fs < 80 || h.fs > fl - 80) { const t = fwTrim.get(h.f) ?? { start: 0, end: fl }; if (h.fs < 80) t.start = Math.max(t.start, h.fs); else t.end = Math.min(t.end, h.fs); fwTrim.set(h.f, t); continue; }
    if (h.r.kind === 'drive' || (h.r.town && !keepTown.has(h))) { const l = cuts.get(h.r) ?? []; l.push(h.s); cuts.set(h.r, l); continue; }
    (h.r.over ??= []).push({ x: h.x, z: h.z, r: 16 / Math.max(0.4, h.ang) + 4 });
    st.overpasses++;
    // a highway gets a diamond: in each quadrant a ramp leaves the freeway 330 m out, runs beside it and meets the highway 70 m off the freeway
    if ((h.r.half ?? 0) >= 6) {
      st.interchanges++;
      const F = pointAt(h.f.xz, h.fs), R = pointAt(h.r.xz, h.s), nx = -F.tz, nz = F.tx;
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        // the highway point on the freeway's b side, 70 m out
        const side = Math.sign(R.tx * nx + R.tz * nz) || 1, rs = h.s + side * b * 70;
        if (rs < 0 || rs > len(h.r.xz)) continue;
        const T = pointAt(h.r.xz, rs), F1 = pointAt(h.f.xz, h.fs + a * 330), F2 = pointAt(h.f.xz, h.fs + a * 170);
        if (h.fs + a * 330 < 0 || h.fs + a * 330 > len(h.f.xz)) continue;
        const xz = [[F1.x + nx * b * 8, F1.z + nz * b * 8], [F2.x + nx * b * 22, F2.z + nz * b * 22], [T.x + (F2.x - T.x) * 0.18 + nx * b * 6, T.z + (F2.z - T.z) * 0.18 + nz * b * 6], [T.x, T.z]];
        xz[0] = [F1.x, F1.z];
        // a ramp that would cross another road is not built (the interchange keeps its other quadrants)
        if (crossesOther(xz.slice(1))) continue;
        ramps.push({ kind: 'paved', xz, half: 4, ramp: true }); st.ramps++;
      }
    }
  }
  roads = roads.flatMap((r) => {
    const ft = fwTrim.get(r);
    if (ft) return [{ ...r, xz: slice(r.xz, ft.start, ft.end), prof: undefined }];
    const c = cuts.get(r); if (!c) return [r];
    if (r.kind === 'drive') { st.roadsDropped++; return []; }
    const L = len(r.xz), cs = c.sort((a, b) => a - b), out: RepairRoad[] = [];
    let a = 0;
    for (const s of [...cs, Infinity]) {
      const b = Math.min(L, s - 28), piece = s === Infinity ? slice(r.xz, a, L) : slice(r.xz, a, b);
      if (len(piece) >= 15) out.push({ ...r, xz: piece, prof: undefined, ends: [a > 0 ? 'culdesac' : r.ends?.[0] ?? null, s !== Infinity ? 'culdesac' : r.ends?.[1] ?? null] });
      if (s !== Infinity) st.culDeSacs += 2;
      a = s + 28;
    }
    return out;
  });
  roads.push(...ramps);

  return {
    roads,
    city,
    removedCity,
    st,
    baseDestGrid: buildDestGrid(o.destinations ?? []),
    water: o.water ?? (() => false),
    bounds: o.bounds,
  };
}

function runRepairRound(state: RepairState, round: number): boolean {
  const { st, baseDestGrid, water, bounds } = state;
  let { roads, city } = state;
  const { removedCity } = state;

  const net = finalNetwork({ country: roads, city });
  const mouthGrid = buildDestGrid(driveMouths(net));
  const served = (x: number, z: number): boolean => {
    const k = destCellKey(Math.floor(x / DEST_CELL), Math.floor(z / DEST_CELL));
    const bd = baseDestGrid.get(k);
    if (bd) for (let i = 0; i < bd.length; i++) { const d = bd[i], dx = d.x - x, dz = d.z - z; if (dx * dx + dz * dz <= d.r * d.r) return true; }
    const md = mouthGrid.get(k);
    if (md) for (let i = 0; i < md.length; i++) { const d = md[i], dx = d.x - x, dz = d.z - z; if (dx * dx + dz * dz <= d.r * d.r) return true; }
    return !!bounds && (x < bounds.x0 + 150 || x > bounds.x1 - 150 || z < bounds.z0 + 150 || z > bounds.z1 - 150);
  };
  const inputs = toRoadInputs(net);
  const g = buildRoadGraph(inputs);
  const parent = g.nodes.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (const e of g.edges) parent[find(e.a)] = find(e.b);
  const km = new Map<number, number>();
  for (const e of g.edges) km.set(find(e.a), (km.get(find(e.a)) ?? 0) + e.len);
  let main = -1, mk = 0; for (const [c, v] of km) if (v > mk) { mk = v; main = c; }
  const roadOf = (id: string): { list: 'k' | 'c'; i: number } => ({ list: id[0] === 'c' ? 'c' : 'k', i: +id.slice(1) });
  const clsOf = new Map(net.map((n) => [n.id, n.cls] as const));
  // islands
  const islandNodes = new Map<number, number[]>();
  g.nodes.forEach((n, i) => { if (!n.out.length) return; const c = find(i); if (c !== main) { let l = islandNodes.get(c); if (!l) islandNodes.set(c, (l = [])); l.push(i); } });
  const limLines = net.filter((n) => LIMITED(n.cls)).map((n) => ({ pts: n.pts, box: polyBox(n.pts) }));
  const dropK = new Set<number>(), dropC = new Set<number>(), add: RepairRoad[] = [];
  let changed = false;
  for (const [c, ids] of islandNodes) {
    const roadsIn = new Set<string>(); for (const i of ids) for (const ei of g.nodes[i].out) roadsIn.add(g.edges[ei].road);
    const onlyDrives = [...roadsIn].every((id) => clsOf.get(id) === 'drive');
    const isCity = [...roadsIn].every((id) => id[0] === 'c');
    // only an island with a purpose is worth a link: houses on it (driveways), a destination, or a real length of road; a scrap left by a cut is not
    const purposeful = [...roadsIn].some((id) => clsOf.get(id) === 'drive') || ids.some((i) => served(g.nodes[i].x, g.nodes[i].z)) || (km.get(c) ?? 0) >= 300;
    let best = null as { from: number; x: number; z: number; d: number; nx: number; nz: number } | null;
    const maxD = onlyDrives || !purposeful ? 0 : isCity ? 120 : 1500;
    // the nearest link from anywhere on the island: every node at one reach before any node at the next (a big island found a long link from
    // its first node and missed a short one elsewhere)
    for (let R = 60; R <= maxD * 2 && !best; R *= 2) for (const i of ids) {
      const n = g.nodes[i];
      {
        for (const e of g.edgesNear(n.x, n.z, Math.min(R, maxD))) {
          if (find(e.a) !== main || e.cls === 'service' || LIMITED(clsOf.get(e.road) ?? 'street')) continue;
          for (let k = 0; k < e.pts.length - 1; k++) {
            const a = e.pts[k], b = e.pts[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
            const t = Math.max(0.02, Math.min(0.98, ((n.x - a[0]) * dx + (n.z - a[1]) * dz) / l2)), px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(px - n.x, pz - n.z);
            if (d > maxD || (best && d >= best.d)) continue;
            // never over water or across the freeway
            let ok = true;
            for (let q = 1; q < 20 && ok; q++) if (water(n.x + (px - n.x) * q / 20, n.z + (pz - n.z) * q / 20)) ok = false;
            if (ok) {
              const sMinX = n.x < px ? n.x : px, sMaxX = n.x > px ? n.x : px;
              const sMinZ = n.z < pz ? n.z : pz, sMaxZ = n.z > pz ? n.z : pz;
              for (let li = 0; li < limLines.length && ok; li++) {
                const lb = limLines[li].box;
                if (lb[2] < sMinX || lb[0] > sMaxX || lb[3] < sMinZ || lb[1] > sMaxZ) continue;
                const L = limLines[li].pts;
                for (let m = 0; m < L.length - 1 && ok; m++) if (segIntersect([n.x, n.z], [px, pz], L[m], L[m + 1])) ok = false;
              }
            }
            if (!ok) continue;
            const l = Math.sqrt(l2), s = Math.sign((n.x - a[0]) * -dz / l + (n.z - a[1]) * dx / l) || 1;
            best = { from: i, x: px, z: pz, d, nx: -dz / l * s, nz: dx / l * s };
          }
        }
      }
    }
    if (best && best.d > 1) {
      const n = g.nodes[best.from], lead = Math.min(30, best.d / 3);
      const paved = [...roadsIn].some((id) => { const k = clsOf.get(id); return k !== 'lane' && k !== 'drive'; });
      add.push({ kind: paved ? 'paved' : 'dirt', half: paved ? 3.6 : 3, connector: true, town: [...roadsIn].some((id) => id[0] === 'k' && roads[+id.slice(1)]?.town) || undefined,
        xz: best.d > 40 ? [[n.x, n.z], [best.x + best.nx * lead, best.z + best.nz * lead], [best.x, best.z]] : [[n.x, n.z], [best.x, best.z]] });
      st.connectors++; changed = true;
    } else {
      if ([...roadsIn].some((id) => id[0] === 'k' && roads[+id.slice(1)]?.fixed)) continue;      // a scenic road stays, joined or not
      st.islandsDropped++; if (isCity) st.cityIslands++;
      for (const id of roadsIn) { const q = roadOf(id); if (q.list === 'k') dropK.add(q.i); else dropC.add(q.i); }
      changed = true;
    }
  }
  // purposeless ends in the main network (local streets only; a freeway end is a terminus, a ramp ends on its road). Only once every island is
  // joined: a connector must never be left pointing at a tail that is taken away in the same round
  const trim = new Map<number, { atStart: boolean; s: number }[]>();
  const islandWork = changed;
  const cityTrim = new Map<number, { start: number; end: number }>();
  const incomingOnly = new Set(g.edges.filter(e => e.twin < 0).map(e => e.b));
  g.nodes.forEach((n, i) => {
    if (islandWork || find(i) !== main) return;
    const legs = new Set<number>(); for (const ei of n.out) legs.add(Math.min(ei, g.edges[ei].twin >= 0 ? g.edges[ei].twin : ei));
    // incoming one-way edges are not in `out`; country roads are two-way so this is exact for them
    if (legs.size !== 1) return;
    const e = g.edges[[...legs][0]], id = e.road;
    if (id[0] === 'c' && !incomingOnly.has(i) && e.twin >= 0 && !served(n.x, n.z)) {
      const index = +id.slice(1), run = city[index];
      if (!run || run.c === 'freeway' || run.c === 'ramp' || run.c === 'rail') return;
      const p = run.p, L = len(p);
      const atStart = Math.hypot(p[0][0] - n.x, p[0][1] - n.z) < 5;
      const end = p[p.length - 1];
      if (!atStart && Math.hypot(end[0] - n.x, end[1] - n.z) >= 5) return;
      // Retain long access streets and any spur serving a destination along its length.
      if (e.len > 65 || e.pts.slice(1, -1).some(q => served(q[0], q[1]))) return;
      const range = cityTrim.get(index) ?? { start: 0, end: L };
      if (atStart) range.start = e.len; else range.end = L - e.len;
      cityTrim.set(index, range);
      return;
    }
    if (id[0] !== 'k') return;
    const r = roads[+id.slice(1)], cls = clsOf.get(id);
    if (!r || cls === 'drive' || cls === 'freeway' || r.ramp || r.airfieldAccess || r.fixed) return;
    const atStart = Math.hypot(r.xz[0][0] - n.x, r.xz[0][1] - n.z) < 5, atEnd = Math.hypot(r.xz[r.xz.length - 1][0] - n.x, r.xz[r.xz.length - 1][1] - n.z) < 5;
    if ((atStart && r.ends?.[0]) || (atEnd && r.ends?.[1]) || (!atStart && !atEnd)) return;
    if (served(n.x, n.z)) return;
    const l = trim.get(+id.slice(1)) ?? []; l.push({ atStart, s: e.len }); trim.set(+id.slice(1), l);
  });
  const next: RepairRoad[] = [];
  roads.forEach((r, i) => {
    if (dropK.has(i)) { st.roadsDropped++; return; }
    const t = trim.get(i);
    if (!t) { next.push(r); return; }
    const L = len(r.xz); let a = 0, b = L;
    for (const q of t) { if (q.atStart) a = Math.max(a, q.s); else b = Math.min(b, L - q.s); }
    st.tailsTrimmed += t.length; st.tailM += L - (b - a); changed = true;
    if (b - a < 15) { st.roadsDropped++; return; }
    next.push({ ...r, xz: slice(r.xz, a, b), prof: undefined });
  });
  roads = [...next, ...add];
  for (const [index, range] of cityTrim) {
    const r = city[index];
    if (range.end - range.start < 3) dropC.add(index);
    else {
      if (range.start > 0) removedCity.push({ ...r, p: slice(r.p, 0, range.start) });
      if (range.end < len(r.p)) removedCity.push({ ...r, p: slice(r.p, range.end, len(r.p)) });
      city[index] = { ...r, p: slice(r.p, range.start, range.end) };
    }
    st.tailsTrimmed++; st.tailM += len(r.p) - Math.max(0, range.end - range.start);
    changed = true;
  }
  for (const i of dropC) removedCity.push(city[i]);
  if (dropC.size) city = city.filter((_, i) => !dropC.has(i));
  state.roads = roads;
  state.city = city;
  st.rounds = round + 1;
  return changed;
}

export function repairNetwork(input: RepairRoad[], o: RepairOptions): { roads: RepairRoad[]; city: CityRunLike[]; removedCity: CityRunLike[]; stats: RepairStats } {
  const state = prepareRepair(input, o);
  for (let round = 0; round < 14; round++) {
    if (!runRepairRound(state, round)) break;
  }
  return { roads: state.roads, city: state.city, removedCity: state.removedCity, stats: state.st };
}

/** Browser-friendly async wrapper around repairNetwork that yields between rounds so boot never stalls the main thread. */
export async function repairNetworkAsync(
  input: RepairRoad[],
  o: RepairOptions,
  yieldRound?: (round: number) => Promise<void>,
): Promise<{ roads: RepairRoad[]; city: CityRunLike[]; removedCity: CityRunLike[]; stats: RepairStats }> {
  const state = prepareRepair(input, o);
  if (yieldRound) await yieldRound(0);
  for (let round = 0; round < 14; round++) {
    const changed = runRepairRound(state, round);
    if (yieldRound) await yieldRound(round + 1);
    if (!changed) break;
  }
  return { roads: state.roads, city: state.city, removedCity: state.removedCity, stats: state.st };
}

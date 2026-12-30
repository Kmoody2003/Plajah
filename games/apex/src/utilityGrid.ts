import { Heap, type P2 } from './sim/geom';
import type { GEdge, RoadGraph } from './sim/network';

/**
 * The region's public utilities, planned the way a real city's are, from its own roads, buildings and terrain (pure data, no three.js):
 *
 *  POWER   generation (the thermal plant on the river, a wind farm on open farmland) feeds bulk SUBSTATIONS at each town by TRANSMISSION lines of
 *          lattice towers. The lines keep to open country: where one has to reach a substation inside a built-up area it drops underground at a
 *          cable terminal at the town's edge, a river narrower than ~650 m is crossed by tall towers on the banks, a wider one by a submarine cable.
 *          From each substation, 13 kV DISTRIBUTION feeders run along the streets: on wooden poles (with pole-top transformers near the houses)
 *          in towns, suburbs and the countryside, underground in the dense core (vault lids in the street).
 *  WATER   an intake on the water feeds the WATER TREATMENT PLANT; trunk mains run under the streets to every served block, ELEVATED TANKS on high
 *          ground hold the pressure of each district (a rural town's own tower and well serve it), HYDRANTS stand on the footway and valve boxes mark
 *          the mains at junctions.
 *  SEWER   sanitary sewers run by gravity under the streets toward the WASTEWATER PLANT on low ground by the water, downstream of the intake;
 *          where a sewer would have to climb a LIFT STATION pumps it. MANHOLES at every junction and at most ~95 m apart along each sewer; a separate
 *          STORM system takes the street's run-off through kerb INLETS (at the low ends of each block and every ~70 m) to OUTFALLS at the water.
 *          Far-off farms and hamlets are on septic tanks, as they would be.
 *
 * Every visible piece is a node of one of these networks: nothing stands only to decorate.
 */

export interface UGBuilding { x: number; z: number; w: number; d: number; h: number }
export interface UGPlant { id: string; kind: 'thermal' | 'wind'; x: number; z: number; mw: number }
export interface UGInput {
  graph: RoadGraph;
  buildings: UGBuilding[];
  ground: (x: number, z: number) => number;
  water: (x: number, z: number) => boolean;
  /** can a fenced yard / plant of radius r stand here (no building, road, rail, course, airfield) */
  siteFree: (x: number, z: number, r: number) => boolean;
  /** progress notes (stage, ms) for the caller's log */
  log?: (stage: string, ms: number) => void;
  /** can a pole, hydrant or tower foot stand at this spot (off the carriageway, courses, rail and buildings) */
  standFree: (x: number, z: number) => boolean;
  /** on the paved carriageway itself (not its footway or verge): finds the gutter line */
  carriageway?: (x: number, z: number) => boolean;
  /** can a hydrant or a pole stand here: off the carriageway, a footway is fine (defaults to standFree) */
  footFree?: (x: number, z: number) => boolean;
  /** may something this tall stand here (airfield approach surfaces) */
  tallFree?: (x: number, z: number, h: number) => boolean;
  /** may a cover / inlet go in the road here (not on a race course's own surface) */
  coverOk?: (x: number, z: number) => boolean;
  /** the thermal plant's switchyard (already built) */
  plants: UGPlant[];
  /** where to look for a wind farm site (open land) */
  windHint?: P2;
  /** or the turbines' own sites, already chosen (the Millbrook ridge) */
  windSites?: P2[];
  /** water towers that already stand (the rural towns', the works'): they are sources of their own districts */
  existingTowers?: P2[];
  bounds: { x0: number; z0: number; x1: number; z1: number };
}

export interface Substation { id: string; x: number; z: number; rot: number; node: number; mw: number; kind: 'bulk' | 'collector' | 'terminal' }
export interface Tower { x: number; z: number; rot: number; h: number; kind: 'line' | 'river' | 'terminal' }
export interface TLine { from: string; to: string; kind: 'overhead' | 'underground' | 'submarine'; pts: P2[] }
export interface Pole { x: number; z: number; rot: number; tx: boolean }
export interface Cover { x: number; z: number; rot: number; kind: 'sewer' | 'storm' | 'water' | 'electric' }
export interface Site { id: string; x: number; z: number; rot: number }
export interface UtilityGrid {
  power: { substations: Substation[]; towers: Tower[]; spans: [number, number][]; lines: TLine[]; poles: Pole[]; wires: [number, number][]; turbines: { x: number; z: number; rot: number }[] };
  water: { plant: Site | null; intake: P2 | null; towers: { x: number; z: number }[]; hydrants: { x: number; z: number }[]; mainKm: number };
  sewer: { plant: Site | null; plants: (Site & { size: number })[]; outfalls: { x: number; z: number; rot: number }[]; lifts: { x: number; z: number }[]; sewerKm: number; septic: number };
  covers: Cover[];
  /** kerb inlets; (nx, nz) points from the inlet to its kerb */
  inlets: { x: number; z: number; rot: number; nx: number; nz: number }[];
  stats: Record<string, number>;
}

const HIGH = new Set(['highway', 'ramp']);
const KW_PER_M2 = 0.03;            // average demand per m² of floor
const SUB_MW = 90;                 // one bulk substation's firm capacity (two 75 MVA transformers)
const URBAN_REACH = 3000, RURAL_REACH = 9500;   // network distance a 13 kV feeder may run

/** an undirected view of the road graph: one entry per road piece, without the limited-access roads (no mains or poles on a freeway) */
interface UEdge { e: GEdge; a: number; b: number; len: number; load: number; n: number; hSum: number; hMax: number; urban: boolean; dense: boolean }

function walk(pts: P2[], step: number, first: number, cb: (x: number, z: number, ux: number, uz: number, s: number) => void): void {
  let s = 0, next = first;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    while (next <= s + L) { const t = next - s; cb(a[0] + ux * t, a[1] + uz * t, ux, uz, next); next += step; }
    s += L;
  }
}
const totalLen = (pts: P2[]): number => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
/** the point and direction a distance s along a polyline (clamped) */
function at(pts: P2[], s: number): { x: number; z: number; ux: number; uz: number } {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    if (acc + L >= s || i === pts.length - 2) { const t = Math.max(0, Math.min(L, s - acc)); return { x: a[0] + (b[0] - a[0]) * t / L, z: a[1] + (b[1] - a[1]) * t / L, ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L }; }
    acc += L;
  }
  const p = pts[pts.length - 1]; return { x: p[0], z: p[1], ux: 1, uz: 0 };
}
const hash01 = (n: number): number => { let h = (n * 2654435761) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };

/** a 2D bucket of points, for "how much is near here" */
class Buckets {
  private m = new Map<number, number[]>();
  constructor(private C: number) {}
  private k(i: number, j: number): number { return (i + 32768) * 65536 + (j + 32768); }
  add(x: number, z: number, w: number): void { const key = this.k(Math.floor(x / this.C), Math.floor(z / this.C)); let a = this.m.get(key); if (!a) { a = []; this.m.set(key, a); } a.push(x, z, w); }
  sum(x: number, z: number, r: number): number {
    let s = 0; const r2 = r * r, i0 = Math.floor((x - r) / this.C), i1 = Math.floor((x + r) / this.C), j0 = Math.floor((z - r) / this.C), j1 = Math.floor((z + r) / this.C);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = this.m.get(this.k(i, j)); if (!a) continue; for (let q = 0; q < a.length; q += 3) { const dx = a[q] - x, dz = a[q + 1] - z; if (dx * dx + dz * dz <= r2) s += a[q + 2]; } }
    return s;
  }
}

export function planUtilityGrid(inp: UGInput): UtilityGrid {
  const steps = planUtilityGridInSteps(inp);
  for (;;) { const s = steps.next(); if (s.done) return s.value; }
}
/** the same plan, stopping between its stages so the caller can give the frame back */
export function* planUtilityGridInSteps(inp: UGInput): Generator<void, UtilityGrid> {
  const { graph, ground, water } = inp;
  const tallFree = inp.tallFree ?? (() => true);
  const coverOk = inp.coverOk ?? (() => true);
  const stats: Record<string, number> = {};
  const clock = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();
  let tl = clock();
  const lap = (stage: string): void => { const t = clock(); inp.log?.(stage, Math.round(t - tl)); stats['ms_' + stage] = Math.round(t - tl); tl = t; };
  let y0 = clock(); const due = (): boolean => clock() - y0 > 5;                  // inside the long loops too: a stage was up to two seconds in one go

  // ── the street network, undirected, and what each street serves ──
  const U: UEdge[] = [], repOf = new Map<number, number>();
  for (const e of graph.edges) {
    if (HIGH.has(e.cls)) continue;
    const rep = e.twin >= 0 ? Math.min(e.id, e.twin) : e.id;
    if (repOf.has(rep)) { repOf.set(e.id, repOf.get(rep)!); continue; }
    repOf.set(rep, U.length); repOf.set(e.id, U.length);
    U.push({ e, a: e.a, b: e.b, len: e.len, load: 0, n: 0, hSum: 0, hMax: 0, urban: false, dense: false });
  }
  const adj = new Map<number, number[]>();
  U.forEach((u, i) => { for (const n of [u.a, u.b]) { let l = adj.get(n); if (!l) { l = []; adj.set(n, l); } l.push(i); } });
  const node = (id: number): { x: number; z: number } => graph.nodes[id];
  // the street network's connected parts (a separate town, an island)
  const comp = new Map<number, number>();
  { const par = new Map<number, number>(); const f = (a: number): number => { let r = a; while (par.has(r) && par.get(r) !== r) r = par.get(r)!; par.set(a, r); return r; };
    for (const u of U) { const ra = f(u.a), rb = f(u.b); if (ra !== rb) par.set(ra, rb); }
    for (const n of adj.keys()) comp.set(n, f(n)); }

  const bk = new Buckets(100), loadB = new Buckets(200), tallB = new Buckets(100);   // all buildings; their load; the tall ones (40 m+)
  let unserved = 0;
  for (const b of inp.buildings) {
    const floors = Math.max(1, b.h / 3.6), kw = b.w * b.d * floors * KW_PER_M2;
    bk.add(b.x, b.z, 1);
    loadB.add(b.x, b.z, kw);
    if (b.h >= 40) tallB.add(b.x, b.z, 1);
    const ne = graph.nearestEdge(b.x, b.z, 140);
    const ui = ne ? repOf.get(ne.edge.id) : undefined;
    if (ui === undefined) { unserved++; continue; }
    const u = U[ui]; u.load += kw; u.n++; u.hSum += b.h; u.hMax = Math.max(u.hMax, b.h);
  }
  for (const u of U) {
    // judged from what stands round the street's middle, not only what was counted onto it (a corner house or a tower is counted onto one street)
    const mid = at(u.e.pts, u.len / 2);
    u.dense = (u.n > 0 && (u.hSum / u.n >= 24 || u.hMax >= 60)) || tallB.sum(mid.x, mid.z, 110) >= 2;   // the core is where the towers are (a close-built street of houses keeps its poles)
    // a town street: houses close along it, or the core, or simply a lot of load per metre
    u.urban = u.dense || (u.n >= 2 && u.n / Math.max(40, u.len) * 100 >= 1.5) || u.load / Math.max(40, u.len) > 3 || bk.sum(mid.x, mid.z, Math.min(160, Math.max(90, u.len / 2 + 30))) >= 4;
  }
  // the town's edge: a served street that meets town streets is a town street too (its houses just split between two corners)
  { const urbanNode = new Set<number>(); U.forEach((u) => { if (u.urban) { urbanNode.add(u.a); urbanNode.add(u.b); } });
    U.forEach((u) => { if (!u.urban && ((u.n > 0 && (urbanNode.has(u.a) || urbanNode.has(u.b))) || (urbanNode.has(u.a) && urbanNode.has(u.b) && u.len < 400))) u.urban = true; }); }
  // a dirt track is never a town street: no kerb, no gutter inlets, no hydrants along it (its farm's load still counts)
  U.forEach((u) => { if (u.e.cls === 'dirt') { u.urban = false; u.dense = false; } });
  // served: a street with load on it, or any town street (every street in a town has its main and its sewer, frontage or not)
  const served = U.map((u) => u.load > 0 || u.urban);
  lap('streets'); yield;
  stats.streets = U.length; stats.servedStreets = served.filter(Boolean).length; stats.buildingsFar = unserved;
  stats.loadMW = Math.round(U.reduce((s, u) => s + u.load, 0) / 1000);

  /** multi-source shortest paths over the streets; cost(u, from) is the price of crossing street u entering from node `from` */
  const dijkstra = (sources: number[], cost: (ui: number, from: number) => number, cap = Infinity): { dist: Map<number, number>; via: Map<number, number>; src: Map<number, number> } => {
    const dist = new Map<number, number>(), via = new Map<number, number>(), src = new Map<number, number>(), h = new Heap<number>();
    sources.forEach((s, k) => { if (s < 0) return; dist.set(s, 0); src.set(s, k); h.push(0, s); });
    for (;;) {
      const top = h.pop(); if (!top) break;
      const n = top.val; if (top.key > (dist.get(n) ?? Infinity) || top.key > cap) continue;
      for (const ui of adj.get(n) ?? []) {
        const u = U[ui], m = u.a === n ? u.b : u.a, nd = top.key + cost(ui, n);
        if (nd < (dist.get(m) ?? Infinity)) { dist.set(m, nd); via.set(m, ui); src.set(m, src.get(n)!); h.push(nd, m); }
      }
    }
    return { dist, via, src };
  };
  const len = (ui: number): number => U[ui].len;
  /** the street node a site connects to (a plant or tank off the grid runs its own trunk main or outfall sewer to the nearest street) */
  const nearNode = (x: number, z: number, r = 600): number => graph.nearestNode(x, z, r, false)?.id ?? -1;
  const flatAt = (x: number, z: number, r: number): boolean => {
    const g = ground(x, z);
    const d = r * 0.72;
    return [[r, 0], [-r, 0], [0, r], [0, -r], [d, d], [-d, d], [d, -d], [-d, -d]]
      .every(([dx, dz]) => Math.abs(ground(x + dx, z + dz) - g) < Math.max(2.5, r * 0.08) && !water(x + dx, z + dz));
  };
  /** a lot for a yard of radius r near (x, z), within `reach`, the least built-up first */
  const findSite = function* (x: number, z: number, r: number, reach: number, score?: (x: number, z: number, d: number) => number): Generator<void, P2 | null> {
    let best: P2 | null = null, bs = Infinity;
    for (let d = 0; d <= reach; d += Math.max(20, r)) {
      const n = d === 0 ? 1 : Math.max(8, Math.round(2 * Math.PI * d / Math.max(30, r)));
      for (let k = 0; k < n; k++) {
        if (due()) { yield; y0 = clock(); } 
        const a = k / n * Math.PI * 2 + d * 0.013, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
        if (px < inp.bounds.x0 || px > inp.bounds.x1 || pz < inp.bounds.z0 || pz > inp.bounds.z1) continue;
        if (water(px, pz) || !flatAt(px, pz, r * 0.8) || !inp.siteFree(px, pz, r)) continue;
        const s = score ? score(px, pz, d) : d + bk.sum(px, pz, 150) * 6;
        if (s < bs) { bs = s; best = [px, pz]; }
      }
      if (best && !score && d > r * 3) break;
    }
    return best;
  };
  /** the distance out from a street's centre line (along the unit normal nx, nz) to where its paved surface ends, or null: the graph's widths are
   *  the traffic lanes', the painted road is often wider */
  const onCarriage = inp.carriageway ?? ((x: number, z: number) => !inp.standFree(x, z));
  const footFree = inp.footFree ?? inp.standFree;
  const kerb = (x: number, z: number, nx: number, nz: number, half: number): number | null => {
    for (let o = Math.max(1, half * 0.6); o <= half + 14; o += 0.25) if (!onCarriage(x + nx * o, z + nz * o)) return o;
    return null;
  };
  const roadDir = (x: number, z: number): number => { const ne = graph.nearestEdge(x, z, 300); if (!ne) return 0; const p = at(ne.edge.pts, ne.s); return Math.atan2(p.ux, p.uz); };

  // ── POWER: bulk substations where the load is ──
  const loadAt = new Map<number, number>();       // load per node: a street's load goes to its nearer-the-middle end
  U.forEach((u) => { if (u.load > 0) loadAt.set(u.a, (loadAt.get(u.a) ?? 0) + u.load); });
  const subs: Substation[] = [];
  const reachOk = (ni: number, d: number): boolean => d <= URBAN_REACH || (d <= RURAL_REACH && loadB.sum(node(ni).x, node(ni).z, 600) < 2500);
  const placeSub = function* (ni: number, kind: Substation['kind'] = 'bulk'): Generator<void, boolean> {
    const p = node(ni);
    // Prefer an open lot completely clear of buildings within 45 m so substations never clip into downtown towers.
    const site = (yield* findSite(p.x, p.z, 28, 720, (px, pz, d) => (bk.sum(px, pz, 45) > 0 ? 1e5 : 0) + d + bk.sum(px, pz, 150) * 6));
    if (!site) return false;
    // the feeders leave from the street it was sited for: a nearer node could be a piece of road cut off from that load
    subs.push({ id: 'sub-' + subs.length, x: site[0], z: site[1], rot: roadDir(site[0], site[1]), node: ni, mw: 0, kind });
    return true;
  };
  const refused = new Set<number>();
  let tapped = 0;
  const near900 = new Map<number, number>();   // the load within 900 m of a junction, measured once
  const load900 = (ni: number): number => { let v = near900.get(ni); if (v === undefined) { v = loadB.sum(node(ni).x, node(ni).z, 900); near900.set(ni, v); } return v; };
  const compLoad = new Map<number, number>();
  for (const [ni, kw] of loadAt) { const c = comp.get(ni)!; compLoad.set(c, (compLoad.get(c) ?? 0) + kw); }
  let lastPass = false;
  for (let guard = 0; guard < 120; guard++) { if (due()) { yield; y0 = clock(); }
    const D = dijkstra(subs.map((s) => s.node), len, RURAL_REACH + 1);
    let pick = -1, pv = 0;
    for (const [ni, kw] of loadAt) {
      if (refused.has(ni) || kw <= 0) continue;
      if (reachOk(ni, D.dist.get(ni) ?? Infinity)) continue;
      // a few houses on a scrap of road the network does not join (under 1.5 MW on it) wait till the towns have theirs, then take a tap line
      // from a substation within 3 km rather than a yard of their own
      const small = (compLoad.get(comp.get(ni)!) ?? 0) < 1500;
      if (small && !lastPass) continue;
      if (small && subs.some((q) => Math.hypot(q.x - node(ni).x, q.z - node(ni).z) < 3000)) { refused.add(ni); tapped++; continue; }
      const v = load900(ni);
      if (v > pv) { pv = v; pick = ni; }
    }
    if (pick < 0 && !lastPass) { lastPass = true; continue; }
    if (pick < 0) {
      // capacity: a substation over its firm rating gets a neighbour at the far side of its area
      const area = new Map<number, number>(), far = new Map<number, [number, number]>();
      for (const [ni, kw] of loadAt) { const s = D.src.get(ni); if (s === undefined) continue; area.set(s, (area.get(s) ?? 0) + kw); const d = D.dist.get(ni)!; if (d > (far.get(s)?.[1] ?? 800) && !refused.has(ni)) far.set(s, [ni, d]); }
      let split = -1;
      for (const [s, kw] of area) if (kw > SUB_MW * 1000 && far.has(s)) { split = far.get(s)![0]; break; }
      if (split < 0 || subs.length >= 40) break;
      pick = split;
    }
    if (!(yield* placeSub(pick))) refused.add(pick);
  }
  // a substation whose load the others can reach as well is not needed: the lightest go first
  const served1 = (list: Substation[]): Set<number> => { const D = dijkstra(list.map((q) => q.node), len, RURAL_REACH + 1); const ok = new Set<number>(); for (const [ni] of loadAt) if (reachOk(ni, D.dist.get(ni) ?? Infinity)) ok.add(ni); return ok; };
  {
    let need = served1(subs).size;
    const area = (list: Substation[]): number[] => { const D = dijkstra(list.map((q) => q.node), len); const a = list.map(() => 0); for (const [ni, kw] of loadAt) { const k = D.src.get(ni); if (k !== undefined) a[k] += kw; } return a; };
    for (let guard = 0; guard < 60 && subs.length > 1; guard++) {
      const a = area(subs), order = subs.map((_, i) => i).sort((i, j) => a[i] - a[j]);
      let dropped = false;
      for (const i of order.slice(0, 6)) {
        if (a[i] > 4000) break;
        const rest = subs.filter((_, j) => j !== i);
        if (served1(rest).size >= need) { subs.splice(i, 1); dropped = true; break; }
      }
      if (!dropped) break;
      need = served1(subs).size;
    }
    subs.forEach((q, i) => { q.id = 'sub-' + i; });
  }
  stats.tappedClusters = tapped;
  lap('substations'); yield;
  // the load on each, from its feeders' reach
  const F = dijkstra(subs.map((s) => s.node), len);
  for (const [ni, kw] of loadAt) { const s = F.src.get(ni); if (s !== undefined && reachOk(ni, F.dist.get(ni)!)) subs[s].mw += kw / 1000; }
  subs.forEach((s) => { s.mw = Math.round(s.mw * 10) / 10; });

  // ── POWER: generation ──
  const turbines: { x: number; z: number; rot: number }[] = [];
  const plants = inp.plants.map((p) => ({ ...p }));
  if (inp.windSites?.length) {
    for (const [x, z] of inp.windSites) if (tallFree(x, z, 125)) turbines.push({ x, z, rot: -Math.PI / 2 + 0.25 });
  } else if (inp.windHint) {
    const [hx, hz] = inp.windHint, SP = 380;
    for (let i = -3; i <= 3 && turbines.length < 10; i++) for (let j = -2; j <= 2 && turbines.length < 10; j++) {
      const x = hx + i * SP + (j & 1) * SP / 2, z = hz + j * SP * 0.9;
      if (water(x, z) || !flatAt(x, z, 25) || !inp.siteFree(x, z, 45) || !tallFree(x, z, 125) || bk.sum(x, z, 300) > 0) continue;
      turbines.push({ x, z, rot: 0.6 });
    }
  }
  {
    if (turbines.length >= 3) {
      const cx = turbines.reduce((s, t) => s + t.x, 0) / turbines.length, cz = turbines.reduce((s, t) => s + t.z, 0) / turbines.length;
      const site = (yield* findSite(cx, cz, 28, 900));
      if (site) { const sn = nearNode(site[0], site[1]); subs.push({ id: 'wind-collector', x: site[0], z: site[1], rot: roadDir(site[0], site[1]), node: sn, mw: 0, kind: 'collector' }); plants.push({ id: 'wind', kind: 'wind', x: site[0], z: site[1], mw: turbines.length * 3.6 }); }
      else turbines.length = 0;
    } else turbines.length = 0;
  }
  stats.turbines = turbines.length;
  lap('generation'); yield;

  // ── POWER: the transmission grid (a tree from the plants, closed into loops where a second route is short) ──
  const T = [...plants.map((p) => ({ id: p.id, x: p.x, z: p.z })), ...subs.filter((s) => s.kind === 'bulk').map((s) => ({ id: s.id, x: s.x, z: s.z }))];
  const links: [number, number][] = [];
  {
    const inTree = new Set<number>(plants.map((_, i) => i).filter((i) => plants[i].kind === 'thermal'));
    if (!inTree.size && T.length) inTree.add(0);
    while (inTree.size < T.length) {
      let bi = -1, bj = -1, bd = Infinity;
      for (const i of inTree) for (let j = 0; j < T.length; j++) { if (inTree.has(j)) continue; const d = Math.hypot(T[i].x - T[j].x, T[i].z - T[j].z); if (d < bd) { bd = d; bi = i; bj = j; } }
      if (bj < 0) break;
      links.push([bi, bj]); inTree.add(bj);
    }
    const deg = T.map((_, i) => links.filter(([a, b]) => a === i || b === i).length);
    const first = T.map((_, i) => { const l = links.find(([a, b]) => a === i || b === i); return l ? Math.hypot(T[l[0]].x - T[l[1]].x, T[l[0]].z - T[l[1]].z) : 0; });
    for (let i = 0; i < T.length; i++) {
      if (deg[i] !== 1) continue;
      let bj = -1, bd = Infinity;
      for (let j = 0; j < T.length; j++) { if (j === i || links.some(([a, b]) => (a === i && b === j) || (a === j && b === i))) continue; const d = Math.hypot(T[i].x - T[j].x, T[i].z - T[j].z); if (d < bd) { bd = d; bj = j; } }
      if (bj >= 0 && bd <= Math.max(1.7 * first[i], 2500) && bd <= 6000) { links.push([i, bj]); deg[i]++; deg[bj]++; }
    }
  }
  // routing raster: 40 m cells; open land is cheap, built-up land and water dear (a line there goes underground or under the water)
  // cells of 40 m, coarser on a very large map so the raster stays under ~450k cells
  const spanX = inp.bounds.x1 - inp.bounds.x0, spanZ = inp.bounds.z1 - inp.bounds.z0;
  const G = Math.max(40, Math.ceil(Math.sqrt(spanX * spanZ / 450000))), NX = Math.ceil(spanX / G), NZ = Math.ceil(spanZ / G);
  stats.rasterCells = NX * NZ; stats.rasterM = G;
  const cellOf = (x: number, z: number): number => { const i = Math.floor((x - inp.bounds.x0) / G), j = Math.floor((z - inp.bounds.z0) / G); return i < 0 || j < 0 || i >= NX || j >= NZ ? -1 : j * NX + i; };
  const cx = (c: number): number => inp.bounds.x0 + (c % NX + 0.5) * G, cz = (c: number): number => inp.bounds.z0 + (Math.floor(c / NX) + 0.5) * G;
  const KIND = new Uint8Array(NX * NZ);     // 0 open, 1 built-up, 2 water
  const COST = new Float32Array(NX * NZ);
  for (let c = 0; c < NX * NZ; c++) { if ((c & 255) === 0 && due()) { yield; y0 = clock(); }
    const x = cx(c), z = cz(c);
    if (water(x, z)) { KIND[c] = 2; COST[c] = 30; continue; }
    const nb = bk.sum(x, z, 70);
    if (nb >= 2) { KIND[c] = 1; COST[c] = 18; continue; }
    const g = ground(x, z), sl = Math.max(Math.abs(ground(x + G, z) - g), Math.abs(ground(x, z + G) - g)) / G;
    COST[c] = 1 + Math.max(0, sl - 0.12) * 30 + nb * 6;
  }
  for (const u of U) walk(u.e.pts, G / 2, 0, (x, z) => { const c = cellOf(x, z); if (c >= 0 && KIND[c] === 0) COST[c] += 1.2; });
  lap(`raster ${NX}x${NZ}@${G}m, ${links.length} links, ${subs.length} substations`);
  const gBuf = new Float64Array(NX * NZ).fill(Infinity), from = new Int32Array(NX * NZ).fill(-1), shut = new Uint8Array(NX * NZ);
  const route = (s: number, t: number): number[] | null => {
    if (s < 0 || t < 0) return null;
    const g = gBuf, touched: number[] = [s], h = new Heap<number>();
    const tx = t % NX, tz = Math.floor(t / NX), H = (c: number): number => Math.hypot(c % NX - tx, Math.floor(c / NX) - tz);
    const reset = (): void => { for (const c of touched) { g[c] = Infinity; from[c] = -1; shut[c] = 0; } };
    g[s] = 0; h.push(H(s), s);
    let found = false;
    for (;;) {
      const top = h.pop(); if (!top) break;
      const c = top.val;
      if (shut[c]) continue;
      shut[c] = 1;
      if (c === t) { found = true; break; }
      const ci = c % NX, cj = Math.floor(c / NX);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= NX || nj >= NZ) continue;
        const n = nj * NX + ni; if (shut[n]) continue;
        const nd = g[c] + COST[n] * (di && dj ? 1.414 : 1);
        if (nd < g[n]) { if (g[n] === Infinity) touched.push(n); g[n] = nd; from[n] = c; h.push(nd + H(n), n); }
      }
    }
    if (!found) { reset(); return null; }
    const path = [t];
    for (let guard = 0; path[path.length - 1] !== s; guard++) { const f = from[path[path.length - 1]]; if (f < 0 || guard > NX * NZ) { reset(); return null; } path.push(f); }
    reset();
    return path.reverse();
  };
  const towers: Tower[] = [], spans: [number, number][] = [], lines: TLine[] = [];
  const towerOk = (x: number, z: number, h: number): boolean => !water(x, z) && inp.standFree(x, z) && inp.siteFree(x, z, 6) && tallFree(x, z, h) && bk.sum(x, z, 25) === 0;
  const putTower = (x: number, z: number, dx: number, dz: number, h: number, kind: Tower['kind']): number => {
    const L = Math.hypot(dx, dz) || 1, px = -dz / L, pz = dx / L;
    for (const o of [0, 12, -12, 24, -24, 40, -40]) {
      const X = x + px * o, Z = z + pz * o;
      if (towerOk(X, Z, h)) { towers.push({ x: X, z: Z, rot: Math.atan2(dx, dz), h, kind }); return towers.length - 1; }
    }
    return -1;
  };
  let ugKm = 0, subKm = 0, ohKm = 0;
  for (const [ia, ib] of links) { if (due()) { yield; y0 = clock(); }
    const A = T[ia], B = T[ib];
    const path = route(cellOf(A.x, A.z), cellOf(B.x, B.z));
    if (!path) { lines.push({ from: A.id, to: B.id, kind: 'underground', pts: [[A.x, A.z], [B.x, B.z]] }); continue; }
    // runs of one kind: open country overhead, built-up land underground, water: tall crossing towers or a submarine cable
    const runs: { k: number; cells: number[] }[] = [];
    for (const c of path) { const k = KIND[c]; if (runs.length && runs[runs.length - 1].k === k) runs[runs.length - 1].cells.push(c); else runs.push({ k, cells: [c] }); }
    // a short gap of open land between two built-up stretches stays underground; a short built-up stretch in open country the line just spans
    for (let r = 0; r < runs.length; r++) if (runs[r].k === 0 && runs[r].cells.length < 6 && (runs[r - 1]?.k === 1 || runs[r + 1]?.k === 1 || runs.length === 1)) runs[r].k = 1;
    for (let r = 0; r < runs.length; r++) if (runs[r].k === 1 && runs[r].cells.length <= 2 && r > 0 && r < runs.length - 1 && runs[r - 1].k === 0 && runs[r + 1].k === 0) runs[r].k = 0;
    let prevTower = -1;
    const P = (c: number): P2 => [cx(c), cz(c)];
    for (let r = 0; r < runs.length; r++) {
      const run = runs[r], pts = run.cells.map(P);
      const runLen = (run.cells.length) * G;
      if (run.k === 1) { lines.push({ from: A.id, to: B.id, kind: 'underground', pts }); ugKm += runLen / 1000; prevTower = -1; continue; }
      if (run.k === 2) {
        const narrow = runLen <= 650 && prevTower >= 0;
        if (narrow) { lines.push({ from: A.id, to: B.id, kind: 'overhead', pts }); ohKm += runLen / 1000; }
        else { lines.push({ from: A.id, to: B.id, kind: 'submarine', pts }); subKm += runLen / 1000; prevTower = -1; }
        if (narrow) (run as { crossing?: boolean }).crossing = true;
        continue;
      }
      // overhead: towers string-pulled along the open-land path, spans up to ~320 m on chords that stay in open country
      ohKm += runLen / 1000;
      lines.push({ from: A.id, to: B.id, kind: 'overhead', pts });
      const crossedBefore = r > 0 && (runs[r - 1] as { crossing?: boolean }).crossing;
      const chordOpen = (p: P2, q: P2): boolean => { const n = Math.max(2, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (G / 2))); for (let k = 0; k <= n; k++) { const c = cellOf(p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n); if (c < 0 || KIND[c] !== 0) return false; } return true; };
      // the ends at a yard or a cable terminal: a terminal structure where the line meets the ground
      const startTerminal = r > 0 && runs[r - 1].k === 1;
      const endTerminal = r < runs.length - 1 && runs[r + 1].k === 1;
      const atYard0 = r === 0, atYard1 = r === runs.length - 1;
      let i0 = 0;
      const chosen: number[] = [0];
      while (i0 < pts.length - 1) {
        let j = i0 + 1;
        while (j + 1 < pts.length && Math.hypot(pts[j + 1][0] - pts[i0][0], pts[j + 1][1] - pts[i0][1]) <= 320 && chordOpen(pts[i0], pts[j + 1])) j++;
        chosen.push(j); i0 = j;
      }
      for (let k = 0; k < chosen.length; k++) {
        const q = pts[chosen[k]], nb = pts[chosen[Math.min(chosen.length - 1, k + 1)]], pb = pts[chosen[Math.max(0, k - 1)]];
        const dx = nb[0] - pb[0], dz = nb[1] - pb[1];
        // the very ends stand back from the yard fence (the yard's own gantry takes the wires in)
        let x = q[0], z = q[1];
        if ((k === 0 && atYard0) || (k === chosen.length - 1 && atYard1)) { const Y = k === 0 ? A : B, L = Math.hypot(x - Y.x, z - Y.z); if (L < 45) { const ux = (x - Y.x) / (L || 1), uz = (z - Y.z) / (L || 1); x = Y.x + ux * 45; z = Y.z + uz * 45; } }
        const river = (k === 0 && crossedBefore) || (k === chosen.length - 1 && r + 1 < runs.length && runs[r + 1].k === 2 && runs[r + 1].cells.length * G <= 650);
        const term = (k === 0 && startTerminal) || (k === chosen.length - 1 && endTerminal);
        const ti = putTower(x, z, dx, dz, river ? 105 : 38, river ? 'river' : term ? 'terminal' : 'line');
        if (ti < 0) continue;
        if (prevTower >= 0) spans.push([prevTower, ti]);
        prevTower = ti;
      }
      if (r + 1 < runs.length && runs[r + 1].k === 2 && !(runs[r + 1].cells.length * G <= 650)) prevTower = -1;
    }
  }
  { // a tower that ended up carrying no wires (its neighbours had nowhere to stand) is not built
    const used = new Set(spans.flat()), keep: number[] = []; const idx = towers.map((_, i) => (used.has(i) ? keep.push(i) - 1 : -1));
    const kept = keep.map((i) => towers[i]); towers.length = 0; towers.push(...kept);
    for (const sp of spans) { sp[0] = idx[sp[0]]; sp[1] = idx[sp[1]]; }
  }
  lap('transmission'); yield;
  stats.towers = towers.length; stats.overheadKm = Math.round(ohKm * 10) / 10; stats.undergroundKm = Math.round(ugKm * 10) / 10; stats.submarineKm = Math.round(subKm * 10) / 10;

  // ── POWER: distribution feeders along the streets ──
  const feeder = new Set<number>();
  const addPath = (n: number, D: { via: Map<number, number> }, into: Set<number>): void => {
    for (let g = 0; g < 4000; g++) { const ui = D.via.get(n); if (ui === undefined || into.has(ui)) return; into.add(ui); n = U[ui].a === n ? U[ui].b : U[ui].a; }
  };
  U.forEach((u, ui) => {
    if (!served[ui]) return;
    const da = F.dist.get(u.a) ?? Infinity, db = F.dist.get(u.b) ?? Infinity, n = da <= db ? u.a : u.b, d = Math.min(da, db);
    if (!reachOk(n, d)) return;
    feeder.add(ui); addPath(n, F, feeder);
  });
  const poles: Pole[] = [], wires: [number, number][] = [], covers: Cover[] = [];
  // poles on the +normal side of each street (the far side from the hydrants), ~40 m apart in town, ~50 m out of town
  const endPole = new Map<string, number>();     // `${street}:${node}` -> the pole nearest that end
  for (const ui of feeder) { if (due()) { yield; y0 = clock(); }
    const u = U[ui], pts = u.e.pts;
    if (u.dense) {     // underground in the core: vault lids in the street
      walk(pts, 110, 40, (x, z, ux, uz) => { const o = u.e.half * 0.45, X = x - uz * o, Z = z + ux * o; if (coverOk(X, Z)) covers.push({ x: X, z: Z, rot: Math.atan2(ux, uz), kind: 'electric' }); });
      continue;
    }
    const step = u.urban ? 40 : 50, L = totalLen(pts);
    if (L < 12) continue;
    const n = Math.max(1, Math.round(L / step)), sp = L / n;
    let prev = -1, first = -1, k = 0;
    for (let s = sp / 2; s < L; s += sp, k++) {
      const p = at(pts, s);
      let X = NaN, Z = NaN;
      for (const sd of [1, -1]) {
        const k = kerb(p.x, p.z, -p.uz * sd, p.ux * sd, u.e.half); if (k === null) continue;
        const o = k + 0.9, x = p.x - p.uz * sd * o, z = p.z + p.ux * sd * o;
        if (footFree(x, z) && !water(x, z)) { X = x; Z = z; break; }
      }
      if (Number.isNaN(X)) continue;
      const near = bk.sum(X, Z, 40) > 0;
      poles.push({ x: X, z: Z, rot: Math.atan2(p.ux, p.uz), tx: near && hash01(poles.length) < (u.urban ? 0.28 : 0.6) });
      const pi = poles.length - 1;
      if (prev >= 0 && Math.hypot(poles[prev].x - X, poles[prev].z - Z) < step * 2.6) wires.push([prev, pi]);
      if (first < 0) first = pi;
      prev = pi;
    }
    if (first >= 0) { endPole.set(ui + ':' + u.a, first); endPole.set(ui + ':' + u.b, prev); }   // the street's points run from its node a to b
  }
  // across each junction: the end pole of a street to the nearest end pole of the street that feeds it
  for (const ui of feeder) { if (due()) { yield; y0 = clock(); }
    const u = U[ui];
    for (const n of [u.a, u.b]) {
      const mine = endPole.get(ui + ':' + n); if (mine === undefined) continue;
      const feed = F.via.get(n);
      if (feed === undefined || feed === ui) continue;
      const theirs = endPole.get(feed + ':' + n); if (theirs === undefined) continue;
      if (Math.hypot(poles[mine].x - poles[theirs].x, poles[mine].z - poles[theirs].z) < 75) wires.push([theirs, mine]);
    }
  }
  stats.substations = subs.length; stats.poles = poles.length;
  lap('distribution'); yield;

  // ── WATER ──
  const loadC: P2 = (() => { let sx = 0, sz = 0, sw = 0; for (const [ni, kw] of loadAt) { sx += node(ni).x * kw; sz += node(ni).z * kw; sw += kw; } return sw ? [sx / sw, sz / sw] : [0, 0]; })();
  const shoreDist = (x: number, z: number, R: number): number => { for (let r = 20; r <= R; r += 20) for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; if (water(x + Math.cos(a) * r, z + Math.sin(a) * r)) return r; } return Infinity; };
  const shoreSite = function* (r: number, score: (x: number, z: number) => number, c: P2 = loadC, reach = 6000, onNet = -1): Generator<void, P2 | null> {
    let best: P2 | null = null, bs = Infinity;
    for (let d = 300; d <= reach; d += 150) {
      const n = Math.round(2 * Math.PI * d / 150);
      for (let k = 0; k < n; k++) {
        if (due()) { yield; y0 = clock(); } 
        const a = k / n * Math.PI * 2, x = c[0] + Math.cos(a) * d, z = c[1] + Math.sin(a) * d;
        if (water(x, z) || shoreDist(x, z, r + 160) === Infinity || bk.sum(x, z, r + 60) > 0 || !flatAt(x, z, r * 0.7) || !inp.siteFree(x, z, r)) continue;
        if (onNet >= 0 && comp.get(nearNode(x, z, 2000)) !== onNet) continue;   // its outfall sewer runs to that network
        const s = score(x, z) + d * 0.4;
        if (s < bs) { bs = s; best = [x, z]; }
      }
    }
    return best;
  };
  const wtpP = (yield* shoreSite(82, (x, z) => -ground(x, z) * 4));
  const wtp: Site | null = wtpP ? { id: 'water-treatment', x: wtpP[0], z: wtpP[1], rot: roadDir(wtpP[0], wtpP[1]) } : null;
  let intake: P2 | null = null;
  if (wtp) { let bd = Infinity; for (let r = 20; r <= 260 && !intake; r += 20) for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2, x = wtp.x + Math.cos(a) * r, z = wtp.z + Math.sin(a) * r; if (water(x, z) && r < bd) { bd = r; intake = [x, z]; } } }
  // each town network (by its own street network) with enough people gets a sewage works on its own low shore, the largest the big one
  const towns = new Map<number, { n: number; x: number; z: number }>();
  U.forEach((u) => { if (!u.urban || !u.n) return; const c = comp.get(u.a)!; const t = towns.get(c) ?? { n: 0, x: 0, z: 0 }; t.n += u.n; t.x += node(u.a).x * u.n; t.z += node(u.a).z * u.n; towns.set(c, t); });
  const wwtps: (Site & { size: number })[] = [];
  for (const [c, t] of [...towns].sort((a, b) => b[1].n - a[1].n)) {
    if (t.n < 60 || wwtps.length >= 6) continue;
    const big = !wwtps.length, cx0 = t.x / t.n, cz0 = t.z / t.n;
    const p = (yield* shoreSite(big ? 96 : 58, (x, z) => ground(x, z) * 25 - Math.min(4000, wtp ? Math.hypot(x - wtp.x, z - wtp.z) : 4000) * 0.9 + (wtp && Math.hypot(x - wtp.x, z - wtp.z) < 1800 ? 1e6 : 0), [cx0, cz0], big ? 6000 : 3500, c));
    if (p) wwtps.push({ id: big ? 'wastewater-treatment' : 'wastewater-treatment-' + wwtps.length, x: p[0], z: p[1], rot: roadDir(p[0], p[1]), size: big ? 1 : 0.6 });
  }
  const wwtp: Site | null = wwtps[0] ?? null;
  const existing = inp.existingTowers ?? [];
  const wTowers: { x: number; z: number }[] = [];
  // one elevated tank per power district that has no tower near: on the highest free ground within 800 m of its load
  const districtLoad = new Map<number, [number, number, number]>();
  for (const [ni, kw] of loadAt) { const s = F.src.get(ni); if (s === undefined) continue; const v = districtLoad.get(s) ?? [0, 0, 0]; v[0] += node(ni).x * kw; v[1] += node(ni).z * kw; v[2] += kw; districtLoad.set(s, v); }
  for (const [, v] of districtLoad) {
    if (v[2] < 1500) continue;
    const x = v[0] / v[2], z = v[1] / v[2];
    if ([...existing, ...wTowers.map((t) => [t.x, t.z] as P2)].some((t) => Math.hypot(t[0] - x, t[1] - z) < 1300)) continue;
    const site = (yield* findSite(x, z, 14, 800, (px, pz, d) => -ground(px, pz) * 3 + d * 0.02 + bk.sum(px, pz, 60) * 4));
    if (site && tallFree(site[0], site[1], 45)) wTowers.push({ x: site[0], z: site[1] });
  }
  const wSources = [wtp ? nearNode(wtp.x, wtp.z, 4000) : -1, ...wTowers.map((t) => nearNode(t.x, t.z, 1500)), ...existing.map((t) => nearNode(t[0], t[1], 1500))];
  const W = dijkstra(wSources, len, 14000);
  const mains = new Set<number>();
  U.forEach((u, ui) => { if (!served[ui] || !u.urban) return; const n = (W.dist.get(u.a) ?? Infinity) <= (W.dist.get(u.b) ?? Infinity) ? u.a : u.b; if (!W.dist.has(n)) return; mains.add(ui); addPath(n, W, mains); });
  const hydrants: { x: number; z: number }[] = [];
  let mainM = 0;
  for (const ui of mains) { if (due()) { yield; y0 = clock(); } 
    const u = U[ui]; mainM += u.len;
    if (!u.urban) continue;
    if (u.e.cls !== 'dirt') walk(u.e.pts, u.dense ? 75 : 90, 30, (x, z, ux, uz) => { const k = kerb(x, z, uz, -ux, u.e.half); if (k === null) return; const o = k + 0.6, X = x + uz * o, Z = z - ux * o; if (footFree(X, Z) && !water(X, Z)) hydrants.push({ x: X, z: Z }); });
  }
  const mainNodes = new Map<number, number>();
  for (const ui of mains) for (const n of [U[ui].a, U[ui].b]) mainNodes.set(n, (mainNodes.get(n) ?? 0) + 1);
  for (const [n, k] of mainNodes) if (k >= 3) { const p = node(n), X = p.x + 2.2, Z = p.z + 2.2; if (coverOk(X, Z)) covers.push({ x: X, z: Z, rot: 0, kind: 'water' }); }

  lap('water'); yield;
  // ── SEWER: gravity to the plant on low ground; lift stations where it must climb ──
  const S = dijkstra(wwtps.map((w) => nearNode(w.x, w.z, 2000)), (ui, from) => { const u = U[ui], to = u.a === from ? u.b : u.a, rise = ground(node(from).x, node(from).z) - ground(node(to).x, node(to).z); return u.len + Math.max(0, rise) * 25; }, 40000);
  const sewers = new Set<number>(); let septic = 0;
  U.forEach((u, ui) => {
    if (!served[ui]) return;
    const n = (S.dist.get(u.a) ?? Infinity) <= (S.dist.get(u.b) ?? Infinity) ? u.a : u.b;
    if (!u.urban || !S.dist.has(n)) { septic += u.n; return; }
    sewers.add(ui); addPath(n, S, sewers);
  });
  const lifts: { x: number; z: number }[] = [];
  const sewerNodes = new Set<number>();
  for (const ui of sewers) { sewerNodes.add(U[ui].a); sewerNodes.add(U[ui].b); }
  for (const n of sewerNodes) { if (due()) { yield; y0 = clock(); }
    const ui = S.via.get(n); if (ui === undefined) continue;
    const down = U[ui].a === n ? U[ui].b : U[ui].a;       // the sewer flows from n toward the plant, through `down`
    const rise = ground(node(down).x, node(down).z) - ground(node(n).x, node(n).z);
    if (rise > 2.5) { const p = node(n); if (!lifts.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < 350)) { const site = (yield* findSite(p.x, p.z, 5, 60)); if (site) lifts.push({ x: site[0], z: site[1] }); } }
  }
  let sewerM = 0;
  const nodeCovered = new Set<number>();
  for (const ui of sewers) { if (due()) { yield; y0 = clock(); }
    const u = U[ui], pts = u.e.pts; sewerM += u.len;
    for (const n of [u.a, u.b]) if (!nodeCovered.has(n)) { nodeCovered.add(n); const p = node(n); if (coverOk(p.x + 1.1, p.z)) covers.push({ x: p.x + 1.1, z: p.z, rot: 0, kind: 'sewer' }); }
    const L = totalLen(pts), m = Math.ceil(L / 95);
    for (let k = 1; k < m; k++) {
      const p = at(pts, L * k / m), o = 1.2;
      const X = p.x - p.uz * o, Z = p.z + p.ux * o;
      if (coverOk(X, Z)) covers.push({ x: X, z: Z, rot: Math.atan2(p.ux, p.uz), kind: 'sewer' });
      if (u.urban && k % 2 === 1) { const X2 = p.x + p.uz * o * 1.6, Z2 = p.z - p.ux * o * 1.6; if (coverOk(X2, Z2)) covers.push({ x: X2, z: Z2, rot: Math.atan2(p.ux, p.uz), kind: 'storm' }); }
    }
  }
  // kerb inlets: at both kerbs a few metres short of every junction, and every ~70 m between (the low end of a sloping block gets one too)
  const inlets: UtilityGrid['inlets'] = [];
  for (const ui of sewers) { if (due()) { yield; y0 = clock(); }
    const u = U[ui]; if (!u.urban) continue;
    const pts = u.e.pts, L = totalLen(pts); if (L < 16) continue;
    const marks = new Set<number>([7, L - 7]);
    const n = Math.floor((L - 14) / 70); for (let k = 1; k <= n; k++) marks.add(7 + (L - 14) * k / (n + 1));
    const ga = ground(node(u.a).x, node(u.a).z), gb = ground(node(u.b).x, node(u.b).z);
    for (const s of marks) {
      const p = at(pts, s);
      for (const sd of [1, -1]) { const k = kerb(p.x, p.z, -p.uz * sd, p.ux * sd, u.e.half); if (k === null || k > u.e.half + 9) continue; const o = k - 0.3, X = p.x - p.uz * o * sd, Z = p.z + p.ux * o * sd; if (coverOk(X, Z)) inlets.push({ x: X, z: Z, rot: Math.atan2(p.ux, p.uz), nx: -p.uz * sd, nz: p.ux * sd }); }
    }
    void ga; void gb;
  }
  // storm outfalls: one per district, from its lowest sewered junction to the nearest water
  const outfalls: { x: number; z: number; rot: number }[] = [];
  const lowest = new Map<number, [number, number]>();
  for (const n of sewerNodes) { const s = F.src.get(n); if (s === undefined) continue; const g = ground(node(n).x, node(n).z); if (g < (lowest.get(s)?.[1] ?? Infinity)) lowest.set(s, [n, g]); }
  for (const [, [n]] of lowest) {
    const p = node(n);
    for (let r = 30, done = false; r <= 2500 && !done; r += 30) for (let k = 0; k < 24; k++) {
      const a = k / 24 * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (!water(x, z)) continue;
      const bx = p.x + Math.cos(a) * (r - 14), bz = p.z + Math.sin(a) * (r - 14);
      if (!water(bx, bz) && inp.standFree(bx, bz)) { outfalls.push({ x: bx, z: bz, rot: a }); done = true; break; }
    }
  }

  lap('sewer'); yield;
  stats.hydrants = hydrants.length; stats.waterTowers = wTowers.length; stats.mainKm = Math.round(mainM / 100) / 10;
  stats.sewerKm = Math.round(sewerM / 100) / 10; stats.manholes = covers.filter((c) => c.kind === 'sewer' || c.kind === 'storm').length; stats.inlets = inlets.length;
  stats.lifts = lifts.length; stats.septicBuildings = septic;

  return {
    power: { substations: subs, towers, spans, lines, poles, wires, turbines },
    water: { plant: wtp, intake, towers: wTowers, hydrants, mainKm: stats.mainKm },
    sewer: { plant: wwtp, plants: wwtps, outfalls, lifts, sewerKm: stats.sewerKm, septic },
    covers, inlets, stats,
  };
}

// Assembles the load-time road network in Node the way region.ts does (src/region.ts, "loadRegion"): the country network (country_roads.json without the
// cliff-raceway pieces, the far-bank and town streets, the lakeshore highway and freeway, the user map's roads), the rural towns, the airfield perimeter
// reroute, the driveways, utility and port streets, the festival access tracks, the sanitizer, and the city street runs. The graded profiles are not run
// here; grades are measured on the designed profile (services/civil/grade.ts designProfile) over the height map instead.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { planRuralNetwork, worldLinesFrom } from '../src/ruralTownPlan';
import { corridor, raiseBeside, sanitizeRoadPolyline, softenTrackBermApron } from '../src/roadGrade';
import { GRID } from '../src/grid';
import { airportKeepOut, routeAround, type KeepOut } from '../src/sim/airfieldClear';
import { layoutAirport } from '../src/sim/airport';
import { featuresToSim, type UserMapData } from '../src/sim/data';
import { destinationsFrom, finalNetwork, type CountryRoadLike } from '../src/civil/finalNetwork';
import type { NetDestination, NetRoad } from '../src/civil/networkAudit';
import { repairNetwork, type RepairStats } from '../src/civil/networkRepair';
import { gradeHillPark } from '../src/civil/hillWall';
import { regradeCityStreets, type RegradeStats } from '../src/civil/cityRegrade';
import { cutAtDeep, downtownJoins, structureSpans, trimCityAtTrench, type TrenchCutStats } from '../src/civil/trenchCut';
import { routeOverBridges } from '../src/riverBridges';
import { loadWater, loadWorld } from './ruralWorld';

const segD = (x: number, z: number, a: number[], b: number[]): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};

const ROOT = fileURLToPath(new URL('../../../public/games/apex/region/', import.meta.url));
const read = <T>(f: string): T => JSON.parse(readFileSync(ROOT + f, 'utf8')) as T;

export interface HeightGrid { W: number; H: number; mpp: number; ox: number; oz: number; h: Float32Array }
export function loadHeights(): HeightGrid {
  const h2 = read<{ w: number; h: number; mpp: number; min: number; max: number; ox?: number; oz?: number }>('height2.json');
  const buf = readFileSync(ROOT + 'height2.u16');
  const u = new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2), k = (h2.max - h2.min) / 65535;
  const h = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) h[i] = h2.min + u[i] * k;
  return { W: h2.w, H: h2.h, mpp: h2.mpp, ox: h2.ox ?? 0, oz: h2.oz ?? 0, h };
}
export function sampler(g: HeightGrid): (x: number, z: number) => number {
  return (xw, zw) => {
    const px = (xw - g.ox) / g.mpp + g.W / 2, py = (zw - g.oz) / g.mpp + g.H / 2;
    const x0 = Math.max(0, Math.min(g.W - 2, Math.floor(px))), y0 = Math.max(0, Math.min(g.H - 2, Math.floor(py)));
    const fx = Math.max(0, Math.min(1, px - x0)), fy = Math.max(0, Math.min(1, py - y0)), h = g.h, W = g.W;
    return (h[y0 * W + x0] * (1 - fx) + h[y0 * W + x0 + 1] * fx) * (1 - fy) + (h[(y0 + 1) * W + x0] * (1 - fx) + h[(y0 + 1) * W + x0 + 1] * fx) * fy;
  };
}

/** inside the downtown trench (trench.json, deeper than 0.3 m): a limited-access road there runs below the streets */
export function loadSunken(): (x: number, z: number) => boolean {
  const tj = read<{ lines: { xz: number[][]; half: number; depth: number[] }[] }>('trench.json');
  const C = 50, h = new Map<string, number[]>();
  for (const l of tj.lines) l.xz.forEach((p, i) => { if (l.depth[i] <= 0.3) return; const k = Math.floor(p[0] / C) + ',' + Math.floor(p[1] / C); let a = h.get(k); if (!a) h.set(k, (a = [])); a.push(p[0], p[1], l.half + 6); });
  return (x, z) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = h.get((Math.floor(x / C) + i) + ',' + (Math.floor(z / C) + j)); if (a) for (let k = 0; k < a.length; k += 3) if (Math.hypot(a[k] - x, a[k + 1] - z) < a[k + 2]) return true; } return false; };
}

export interface NetWorld {
  roads: NetRoad[]; destinations: NetDestination[]; bounds: { x0: number; x1: number; z0: number; z1: number };
  country: CountryRoadLike[]; city: { c: string; p: number[][] }[]; heights: HeightGrid; hAt: (x: number, z: number) => number;
  repair: RepairStats | null; regrade?: RegradeStats | null; trenchCut: TrenchCutStats;
}

export function loadNetWorld(opts: { repair?: boolean; regrade?: boolean; rise?: number; park?: boolean } = {}): NetWorld {
  const { region, countryRoads } = loadWorld();
  const water = loadWater();
  const heights = loadHeights();
  const hAt = sampler(heights);
  const userMap = read<UserMapData>('user_map.json');
  // the country network as region.ts has it before the towns (loadWorld also leaves out the creek pseudo-roads)
  const country: CountryRoadLike[] = countryRoads.map((r) => ({ ...r }));
  const user = read<{ roads: CountryRoadLike[] }>('user_streets.json').roads;
  for (const r of country) if (user.some((u) => u.xz.length === r.xz.length && u.xz[0][0] === r.xz[0][0] && u.xz[0][1] === r.xz[0][1])) r.town = true;
  // identity for the classifier: the coastal highway and the freeway are the region's own lines
  const coastal = country.find((r) => r.half === 6.4 && r.xz.length === region.coastal_highway.xz.length);
  const freeway = country.find((r) => r.half === 10);
  if (coastal) coastal.xz = region.coastal_highway.xz;
  let links: number[][][] = [];
  if (freeway) {
    // region.ts: where the freeway runs down into the downtown trench (trench.json, depth > 0.3 m) the trench bed is the road; the draped line stops
    const tj = read<{ lines: { xz: number[][]; half: number; depth: number[] }[] }>('trench.json');
    const deepPts = tj.lines.flatMap((l) => l.xz.filter((_, i) => l.depth[i] > 0.3).map((p) => [p[0], p[1], l.half + 3]));
    const isDeep = (x: number, z: number): boolean => deepPts.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2]);
    const pcs = cutAtDeep(routeOverBridges(region.freeway.xz, sampler(heights)), isDeep);
    country.splice(country.indexOf(freeway), 1, ...pcs.map((xz) => ({ ...freeway, xz })));
    // the spans between the pieces are on structures drawn on their own (the Gateway, the trench), as region.ts links them
    links = structureSpans(region.freeway.xz, pcs, isDeep);
    links.push(...downtownJoins(region.freeway.xz[0], read<{ c: string; p: number[][] }[]>('city_streets.json')));
  }
  const pushJ = (f: string): void => { try { const j = read<{ roads: CountryRoadLike[] }>(f); country.push(...j.roads); } catch { /* optional */ } };
  // driveways, utility and port streets join before the towns are planned
  pushJ('driveways.json'); pushJ('utility_streets.json'); pushJ('port_streets.json');
  const net = planRuralNetwork(worldLinesFrom(country, userMap as never), water);
  country.push(...net.roads);
  // the airfield perimeter: the same keep-out region.ts builds from the map editor's runway
  const keeps: KeepOut[] = [];
  const L = layoutAirport(featuresToSim(userMap).airport, 4);
  if (L) keeps.push(airportKeepOut(L));
  let out: (CountryRoadLike & { fixed?: boolean })[] = [];
  for (const r of country) {
    let pcs = [r.xz];
    for (const K of keeps) pcs = pcs.flatMap((xz) => routeAround(xz, K, { off: (r.half ?? 3.6) + 16, cutOnly: r.kind === 'drive' || !!r.trail || r.kind === 'dirt' }));
    if (pcs.length === 1 && pcs[0] === r.xz) { out.push(r); continue; }
    for (const xz of pcs) out.push({ ...r, xz });
  }
  // the sanitizer (drives pass through), as region.ts runs it inside the repair pass
  out = out.flatMap((r) => { if (r.kind === 'drive') return [r]; const p = sanitizeRoadPolyline(r.xz, hAt); return p.length >= 2 ? [{ ...r, xz: p }] : []; });
  const cityRaw = read<{ c: string; p: number[][] }[]>('city_streets.json');
  // the streets over the depressed freeway: carried over it, or ended at its wall (civil/trenchCut.ts), as region.ts does
  const cut = trimCityAtTrench(cityRaw.map((r) => ({ c: r.c, p: r.p })), read<{ lines: { xz: number[][]; half: number; depth: number[] }[] }>('trench.json').lines);
  let city = cut.city;
  const scenic = read<{ roads: { xz: number[][]; y?: number[]; surface?: string; name?: string }[] }>('scenic_roads.json').roads;
  const fest = read<{ access?: { xz: number[][]; half: number }[]; sites: { x: number; z: number; kind: string }[] }>('festival.json');
  const cityJ = read<{ items: { x: number; z: number; w: number; d: number; bx?: number; bz?: number }[] }>('city.json');
  const trails = read<{ trails: { trailhead?: number[]; xz: number[][] }[] }>('trails.json');
  const port = read<{ piers: { x: number; z: number; len: number }[] }>('port_district.json');
  const venues = read<Record<string, unknown>>('venues.json');
  const sites: { x: number; z: number; r: number }[] = fest.sites.map((q) => ({ x: q.x, z: q.z, r: 200 }));
  for (const v of Object.values(venues)) for (const o of (Array.isArray(v) ? v : [v]) as { x?: number; z?: number }[]) if (typeof o?.x === 'number' && typeof o?.z === 'number') sites.push({ x: o.x, z: o.z, r: 400 });
  const af = read<{ x: number; z: number }>('airfield.json'); sites.push({ x: af.x, z: af.z, r: 900 });
  if (L) sites.push({ x: L.a[0], z: L.a[1], r: 900 }, { x: L.b[0], z: L.b[1], r: 900 });
  const destinations = destinationsFrom({
    parking: read<number[][]>('parking_lots.json'),
    buildings: cityJ.items,
    lots: net.plans.flatMap((p) => p.lots),
    trailheads: trails.trails.map((t) => t.trailhead ?? t.xz[0]),
    sites,
    docks: port.piers,
    stations: userMap.features.filter((f) => f.type === 'station').map((f) => f.pts[0]),
  });
  const hx = heights.W * heights.mpp / 2 - 60, hz = heights.H * heights.mpp / 2 - 60;
  const bounds = { x0: heights.ox - hx, x1: heights.ox + hx, z0: heights.oz - hz, z1: heights.oz + hz };
  let repair: RepairStats | null = null;
  if (opts.repair !== false) {
    // the planning commission's pass, as region.ts runs it (the scenic roads join as fixed network: never cut, then split off again)
    // the festival's access tracks join first (each runs from a road to its site, so that road's end is not trimmed away under it)
    out.push(...(fest.access ?? []).map((q) => ({ kind: 'dirt', xz: q.xz, half: q.half, ends: ['site', 'site'] as [string, string] })));
    const rep = repairNetwork([...out, ...scenic.map((r) => ({ kind: 'paved', xz: r.xz, half: 4, fixed: true })), ...links.map((xz) => ({ kind: 'paved', xz, half: 10, fixed: true, structure: true }))], { city, water, destinations, bounds });
    out = rep.roads.filter((r) => !r.fixed); city = rep.city; repair = rep.stats;
  }
  const roads = finalNetwork({ country: out, city, scenic, structures: links });
  let regrade: RegradeStats | null = null;
  if (opts.regrade) {
    // the city streets graded to their caps, as region.ts does after the downtown berm apron (the circuits and the trench keep their ground)
    const sunken = loadSunken();
    // first the downtown berm apron (the circuit's hill softened into the blocks), as region.ts does just before
    GRID.ox = heights.ox; GRID.oz = heights.oz;
    const tj = read<{ lines: { xz: number[][]; half: number }[] }>('trench.json');
    const gc = (region.circuits as Record<string, { xz?: number[][] }>).ironport_grand_circuit;
    if (gc?.xz) softenTrackBermApron(heights.h, heights.W, heights.H, heights.mpp, gc.xz, corridor(tj.lines.map((l) => ({ xz: l.xz, r: l.half + 8 }))), raiseBeside(tj.lines, undefined, opts.rise));
    const beside = corridor(tj.lines.map((l) => ({ xz: l.xz, r: l.half + 28 })));
    const circ = Object.values(region.circuits as Record<string, { xz?: number[][] }>).filter((c) => c?.xz && c.xz.length > 1).map((c) => c.xz!);
    const nearCirc = (x: number, z: number): boolean => circ.some((xz) => xz.some((p, i) => i > 0 && segD(x, z, xz[i - 1], p) < 22));
    const C = 60, cells = new Set<string>();
    for (const xz of circ) for (const p of xz) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) cells.add((Math.floor(p[0] / C) + i) + ',' + (Math.floor(p[1] / C) + j));
    regrade = regradeCityStreets(heights.h, heights.W, heights.H, heights.mpp, city, { ox: heights.ox, oz: heights.oz, keep: (x, z) => sunken(x, z) || beside(x, z) || (cells.has(Math.floor(x / C) + ',' + Math.floor(z / C)) && nearCirc(x, z)) });
    if (opts.park !== false) gradeHillPark(heights.h, heights.W, heights.H, heights.mpp, heights.ox, heights.oz);
  }
  return { roads, destinations, bounds, country: out, city, heights, hAt, repair, regrade, trenchCut: cut.stats };
}

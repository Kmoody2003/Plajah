import type { P2 } from './geom';

/**
 * Halcyon International (KIPT): the one place the airport's coordinates live. Laid out after Detroit Metro (DTW), fitted between the lake,
 * the south edge of the map, the Lakeshore rail line and the creek:
 *
 *  - two staggered parallel runways, 09R/27L (3.2 km, arrivals over the lake) and 09L/27R (2.15 km), 680 m apart, and a 1.2 km
 *    crosswind 06/24 for the GA and regional traffic;
 *  - Concourse A in the midfield between the parallels: a 1.3 km linear concourse (McNamara-style) with gates on both faces and a tram
 *    along it, entered from its headhouse at the west end;
 *  - the East Terminal (Evans-style) further along the midfield, with its own kerb, garage and economy lot;
 *  - a cargo apron west of the midfield on 09R/27L's north side, a GA/FBO ramp with T-hangars and helipads at the east end;
 *  - landside: the airport boulevard from the coastal highway, a one-way terminal ring with departures (upper) and arrivals (lower) kerbs,
 *    the McNamara garage, the rental car centre with its shuttle loop, economy lots, and the freeway connector from the freeway's west end.
 *
 * Everything here is plain data (no three.js): the sim, the keep-outs, the grading, the scenes, the life sim, the HUD and the tests read it.
 * x is east, z is south (north is -z), metres.
 */

export type StandSize = 'regional' | 'narrow' | 'wide' | 'cargo';
export interface RunwayDef { id: string; name: string; a: P2; b: P2; width: number; use: 'airline' | 'ga'; /** which side the parallel taxiway is on: +1 = left of a→b */ side: 1 | -1; taxiV: number; strip: number; resa: number }
export interface StandDef {
  id: string; label: string; terminal: string; size: StandSize;
  /** the stand centre (where the aircraft's centre sits) */
  x: number; z: number;
  /** heading of the parked aircraft's nose (yaw, atan2(dx, dz)) */
  yaw: number;
  /** runway it uses (index into RUNWAYS) */
  rw: number;
  /** where pushback ends: on the lane behind the stand, facing along it */
  push: P2;
  /** the lane z (the inner taxilane for arrivals) and the outer taxiway z for departures */
  laneZ: number; taxiZ: number;
}
export interface BuildingDef { id: string; name: string; kind: 'concourse' | 'headhouse' | 'terminal' | 'cargo' | 'hangar' | 'fbo' | 'tower' | 'rcc' | 'garage' | 'thangar' | 'arff'; x0: number; z0: number; x1: number; z1: number; h: number; levels?: number }
export interface RoadDef { id: string; name: string; half: number; xz: P2[]; oneway?: boolean; cls: 'highway' | 'avenue' | 'collector' | 'street' | 'service' | 'ramp'; /** an elevated deck (the departures level), drawn by the airport, not graded into the ground */ deck?: number }
export interface LotDef { id: string; name: string; kind: 'economy' | 'rental' | 'garage' | 'staff' | 'cell'; x0: number; z0: number; x1: number; z1: number; levels: number; rot?: number }
export interface KerbDef { id: string; name: string; level: 'departures' | 'arrivals'; a: P2; b: P2; terminal: string; y: number }
export interface GaSpot { id: string; kind: 'skylark' | 'swift' | 'pelican' | 'heron'; x: number; z: number; yaw: number }
export interface HelipadDef { id: string; x: number; z: number }

export const KIPT = { name: 'Halcyon Intl Airport', code: 'KIPT', short: 'Halcyon Intl' } as const;

// ---- airside ----
export const RUNWAYS: RunwayDef[] = [
  { id: '09R', name: '09R/27L', a: [-6500, 4380], b: [-3300, 4380], width: 60, use: 'airline', side: 1, taxiV: 175, strip: 150, resa: 300 },
  { id: '09L', name: '09L/27R', a: [-4100, 3700], b: [-1950, 3700], width: 45, use: 'airline', side: -1, taxiV: 175, strip: 150, resa: 300 },
  { id: '06', name: '06/24', a: [-2700, 3400], b: [-1700, 2700], width: 30, use: 'ga', side: 1, taxiV: 0, strip: 90, resa: 150 },
];
/** the parallel taxiways (departures, outer) and taxilanes (arrivals, inner) of the two parallels, as z lines over an x span */
export const TAXI = {
  r1: { taxiZ: 4205, laneZ: 4165, x0: -6340, x1: -3140, exitX: -4560 },
  r2: { taxiZ: 3875, laneZ: 3915, x0: -4460, x1: -2110, exitX: -2600 },
  /** the crossing taxiway from the GA ramp over 09L/27R to the crosswind threshold */
  ga: [[-2150, 3990], [-2150, 3875], [-2420, 3600], [-2580, 3500], [-2655, 3432]] as P2[],
};

export const CONCOURSE_A = { x0: -4400, x1: -3100, z0: 4025, z1: 4055, h: 17 } as const;
export const HEADHOUSE = { x0: -4690, x1: -4400, z0: 3990, z1: 4090, h: 26 } as const;
export const EAST_TERMINAL = { x0: -2950, x1: -2500, z0: 3990, z1: 4050, h: 18 } as const;

function nose(dirZ: number): number { return Math.atan2(0, dirZ); }

/** the gates: Concourse A both faces (24), the East Terminal's north face (8) and the cargo apron (3) */
export const STANDS: StandDef[] = (() => {
  const out: StandDef[] = [];
  const A = CONCOURSE_A, n = 12, pitch = (A.x1 - A.x0) / n;
  for (let i = 0; i < n; i++) {
    const x = A.x0 + pitch * (i + 0.5);
    // south face: noses point north (−z) at the concourse; they push back onto 09R/27L's taxilane
    const sS: StandSize = i % 3 === 1 ? 'wide' : 'narrow', zS = A.z1 + 4 + (sS === 'wide' ? 32 : 19);
    out.push({ id: `A${i * 2 + 1}`, label: `A${i * 2 + 1}`, terminal: 'Concourse A', size: sS, x, z: zS, yaw: nose(-1), rw: 0, push: [x, TAXI.r1.laneZ], laneZ: TAXI.r1.laneZ, taxiZ: TAXI.r1.taxiZ });
    // north face: noses point south at the concourse; they push back onto 09L/27R's taxilane
    const sN: StandSize = i % 4 === 2 ? 'wide' : 'narrow', zN = A.z0 - 4 - (sN === 'wide' ? 32 : 19);
    out.push({ id: `A${i * 2 + 2}`, label: `A${i * 2 + 2}`, terminal: 'Concourse A', size: sN, x, z: zN, yaw: nose(1), rw: 1, push: [x, TAXI.r2.laneZ], laneZ: TAXI.r2.laneZ, taxiZ: TAXI.r2.taxiZ });
  }
  const E = EAST_TERMINAL, m = 8, ep = (E.x1 - E.x0) / m;
  for (let i = 0; i < m; i++) {
    const x = E.x0 + ep * (i + 0.5), sz: StandSize = i % 3 === 0 ? 'regional' : 'narrow';
    out.push({ id: `E${i + 1}`, label: `E${i + 1}`, terminal: 'East Terminal', size: sz, x, z: E.z0 - 4 - (sz === 'regional' ? 15 : 19), yaw: nose(1), rw: 1, push: [x, TAXI.r2.laneZ], laneZ: TAXI.r2.laneZ, taxiZ: TAXI.r2.taxiZ });
  }
  for (let i = 0; i < 3; i++) {
    const x = -5920 + i * 125;
    out.push({ id: `C${i + 1}`, label: `C${i + 1}`, terminal: 'Cargo', size: 'cargo', x, z: 4092, yaw: nose(-1), rw: 0, push: [x, TAXI.r1.laneZ], laneZ: TAXI.r1.laneZ, taxiZ: TAXI.r1.taxiZ });
  }
  return out;
})();

/** apron polygons (concrete) */
export const APRONS: { id: string; name: string; poly: P2[] }[] = [
  { id: 'apron-a-south', name: 'Concourse A south apron', poly: [[-4470, 4055], [-3040, 4055], [-3040, 4190], [-4470, 4190]] },
  { id: 'apron-a-north', name: 'Concourse A north apron', poly: [[-4470, 3895], [-3040, 3895], [-3040, 4025], [-4470, 4025]] },
  { id: 'apron-east', name: 'East Terminal apron', poly: [[-3040, 3895], [-2460, 3895], [-2460, 3990], [-3040, 3990]] },
  { id: 'apron-cargo', name: 'Cargo apron', poly: [[-6000, 4055], [-5650, 4055], [-5650, 4190], [-6000, 4190]] },
  { id: 'apron-ga', name: 'GA ramp', poly: [[-2440, 3935], [-1860, 3935], [-1860, 4065], [-2440, 4065]] },
];

export const BUILDINGS: BuildingDef[] = [
  { id: 'concourse-a', name: 'Concourse A', kind: 'concourse', ...CONCOURSE_A },
  { id: 'headhouse', name: 'Halcyon Terminal', kind: 'headhouse', ...HEADHOUSE },
  { id: 'east-terminal', name: 'East Terminal', kind: 'terminal', ...EAST_TERMINAL },
  { id: 'tower', name: 'KIPT Tower', kind: 'tower', x0: -3075, x1: -3025, z0: 4000, z1: 4050, h: 60 },
  { id: 'cargo-1', name: 'Northstar Cargo', kind: 'cargo', x0: -5990, x1: -5830, z0: 3990, z1: 4050, h: 15 },
  { id: 'cargo-2', name: 'Great Lakes Freight', kind: 'cargo', x0: -5810, x1: -5660, z0: 3990, z1: 4050, h: 15 },
  { id: 'hangar-1', name: 'Hangar 1', kind: 'hangar', x0: -2080, x1: -1950, z0: 4070, z1: 4150, h: 0 },
  { id: 'hangar-2', name: 'Hangar 2', kind: 'hangar', x0: -1940, x1: -1810, z0: 4070, z1: 4150, h: 0 },
  { id: 'thangar-1', name: 'T-hangars', kind: 'thangar', x0: -2430, x1: -2270, z0: 4075, z1: 4105, h: 4.5 },
  { id: 'thangar-2', name: 'T-hangars', kind: 'thangar', x0: -2430, x1: -2270, z0: 4115, z1: 4145, h: 4.5 },
  { id: 'fbo', name: 'Halcyon Aviation FBO', kind: 'fbo', x0: -2250, x1: -2130, z0: 4075, z1: 4115, h: 8 },
  { id: 'arff', name: 'ARFF Station 1', kind: 'arff', x0: -3260, x1: -3180, z0: 4060, z1: 4100, h: 9 },
  { id: 'rcc', name: 'Rental Car Center', kind: 'rcc', x0: -5410, x1: -5290, z0: 4040, z1: 4150, h: 12, levels: 3 },
];

/** the multi-level parking structures and the surface lots */
export const LOTS: LotDef[] = [
  { id: 'garage-mcn', name: 'Halcyon Terminal Garage', kind: 'garage', x0: -5150, x1: -4820, z0: 3985, z1: 4115, levels: 6 },
  { id: 'garage-east', name: 'East Terminal Garage', kind: 'garage', x0: -2900, x1: -2660, z0: 4100, z1: 4210, levels: 4 },
  { id: 'econ-west', name: 'Economy Lot West', kind: 'economy', x0: -5330, x1: -5000, z0: 3815, z1: 3925, levels: 1 },
  { id: 'econ-east', name: 'Economy Lot East', kind: 'economy', x0: -2950, x1: -2450, z0: 4260, z1: 4470, levels: 1 },
  { id: 'rental-ready', name: 'Rental ready/return lot', kind: 'rental', x0: -5470, x1: -5420, z0: 4050, z1: 4150, levels: 1 },
  { id: 'staff', name: 'Staff lot', kind: 'staff', x0: -2640, x1: -2490, z0: 4100, z1: 4210, levels: 1 },
];

// ---- landside roads ----
const RING: P2[] = [[-5200, 3950], [-4760, 3950], [-4735, 3975], [-4735, 4110], [-4770, 4150], [-5210, 4150], [-5245, 4115], [-5245, 3985], [-5200, 3950]];
export const ROADS: RoadDef[] = [
  { id: 'kipt-blvd', name: 'Halcyon Airport Blvd', cls: 'avenue', half: 7, xz: [[-5529, 4138], [-5500, 4060], [-5440, 3990], [-5360, 3958], [-5200, 3950]] },
  { id: 'kipt-ring', name: 'Terminal Ring Rd', cls: 'collector', half: 5.5, oneway: true, xz: RING },
  { id: 'kipt-rcc', name: 'Rental Car Center Dr', cls: 'street', half: 4.25, xz: [[-5245, 4060], [-5290, 4060], [-5410, 4060], [-5470, 4060]] },
  { id: 'kipt-econ-w', name: 'Economy Lot West Dr', cls: 'street', half: 4.25, xz: [[-5360, 3958], [-5340, 3935], [-5200, 3930], [-5100, 3930]] },
  { id: 'kipt-cargo', name: 'Cargo Rd', cls: 'service', half: 4.25, xz: [[-5500, 4060], [-5600, 4010], [-5700, 3975], [-5990, 3975]] },
  { id: 'kipt-freeway', name: 'Airport Freeway Connector', cls: 'highway', half: 6.25, xz: [[-3419, 2351], [-3430, 2520], [-3460, 2700], [-3495, 2846]] },
  { id: 'kipt-east-access', name: 'East Terminal Access Rd', cls: 'collector', half: 5, xz: [[-1180, 3504], [-1200, 3700], [-1260, 3900], [-1420, 4120], [-1700, 4200], [-2100, 4225], [-2460, 4230]] },
  { id: 'kipt-east-loop', name: 'East Terminal Loop', cls: 'collector', half: 5, oneway: true, xz: [[-2460, 4230], [-2460, 4075], [-2965, 4075], [-2965, 4235], [-2460, 4230]] },
  { id: 'kipt-econ-e', name: 'Economy Lot East Dr', cls: 'street', half: 4.25, xz: [[-2700, 4233], [-2700, 4260]] },
  { id: 'kipt-ga', name: 'FBO Rd', cls: 'service', half: 4.25, xz: [[-2190, 4226], [-2190, 4120]] },
];
/** the departures level: an elevated deck along the headhouse's west face, up a ramp from the ring's north leg and down onto its south leg */
export const DEPARTURES_DECK: RoadDef = { id: 'kipt-departures', name: 'Departures (upper level)', cls: 'collector', half: 5, deck: 7.5, oneway: true, xz: [[-4880, 3950], [-4790, 3962], [-4715, 3990], [-4712, 4095], [-4790, 4140], [-4880, 4150]] };
export const KERBS: KerbDef[] = [
  { id: 'kerb-dep-a', name: 'Departures · Concourse A', level: 'departures', a: [-4706, 4000], b: [-4706, 4085], terminal: 'Concourse A', y: 7.5 },
  { id: 'kerb-arr-a', name: 'Arrivals · Concourse A', level: 'arrivals', a: [-4727, 3990], b: [-4727, 4100], terminal: 'Concourse A', y: 0 },
  { id: 'kerb-east', name: 'East Terminal kerb', level: 'arrivals', a: [-2900, 4066], b: [-2520, 4066], terminal: 'East Terminal', y: 0 },
];
/** the rental shuttles' loop: Rental Car Center → arrivals kerb → economy lot → Rental Car Center (on the landside roads) */
export const SHUTTLE_LOOP: P2[] = [[-5300, 4060], [-5245, 4060], [-5245, 3985], [-5200, 3950], [-4760, 3950], [-4735, 3975], [-4735, 4110], [-4770, 4150], [-5210, 4150], [-5245, 4115], [-5245, 4060], [-5300, 4060]];
/** the economy-lot shuttle: East lot → East kerb → East lot */
export const SHUTTLE_EAST: P2[] = [[-2700, 4300], [-2700, 4233], [-2965, 4235], [-2965, 4075], [-2460, 4075], [-2460, 4230], [-2700, 4233], [-2700, 4300]];

// ---- GA ----
export const HELIPADS: HelipadDef[] = [{ id: 'H1', x: -1900, z: 3965 }, { id: 'H2', x: -1900, z: 4030 }, { id: 'H3', x: -2330, z: 4270 }];
export const GA_SPOTS: GaSpot[] = (() => {
  const kinds: GaSpot['kind'][] = ['skylark', 'swift', 'pelican', 'skylark', 'swift', 'skylark', 'pelican', 'swift', 'skylark', 'skylark'];
  const out: GaSpot[] = kinds.map((k, i) => ({ id: `T${i + 1}`, kind: k, x: -2410 + i * 46, z: 4038, yaw: Math.PI }));
  out.push({ id: 'HELI1', kind: 'heron', x: HELIPADS[0].x, z: HELIPADS[0].z, yaw: -Math.PI / 2 }, { id: 'HELI2', kind: 'heron', x: HELIPADS[1].x, z: HELIPADS[1].z, yaw: -Math.PI / 2 });
  return out;
})();
/** inside the two big GA hangars, doors open: one each */
export const HANGAR_SPOTS: GaSpot[] = [{ id: 'HG1', kind: 'pelican', x: -2015, z: 4108, yaw: Math.PI }, { id: 'HG2', kind: 'heron', x: -1875, z: 4108, yaw: Math.PI }];

// ---- where things are, for the HUD, the camera, the satnav and the labels ----
export const LABEL_AT: P2 = [-4200, 4040];
/** Halcyon Airport station (the rail features in region/user_map.json are drawn to it): a through station on the Lakeshore Main Line, whose last
 * platform is here, with the Coastal Branch's platform 30 m north of it, side by side, both running west-south-west (u) towards the beach towns.
 * `walk` is the covered walkway from the station building (south side) to the headhouse's north face. */
export const RAIL_STATION = { x: -4750, z: 3565, u: [-0.9285, 0.3714] as P2, walk: [[-4743, 3584], [HEADHOUSE.x0 + 40, HEADHOUSE.z0]] as [P2, P2] };
/** the airport's substation: landside between the west economy lot and the terminal ring; both feeders reach it underground (overhead lines can't cross the approaches) */
export const SUBSTATION: P2 = [-4850, 3880];
export const DRIVE_SPAWN = { p: [-5440, 3990] as P2, q: [-5200, 3950] as P2 };
export const CAMERA = {
  overview: { cam: [-5300, 260, 3420] as [number, number, number], at: [-4000, 15, 4060] as [number, number, number] },
  terminals: { cam: [-4950, 85, 3880] as [number, number, number], at: [-4300, 10, 4040] as [number, number, number] },
  landside: { cam: [-5480, 70, 3880] as [number, number, number], at: [-5000, 6, 4060] as [number, number, number] },
  ga: { cam: [-2680, 55, 4200] as [number, number, number], at: [-2100, 4, 3990] as [number, number, number] },
};
/** the airfield's bounds (everything above, with the approach lights) */
export const BOUNDS = { x0: -7500, x1: -1000, z0: 2350, z1: 4600 };
export const CENTRE: P2 = [-4200, 3900];
/** the populated layer (people, ground vehicles, parked cars, the airliners on stands) is drawn within this distance of anything airport */
export const LIVE_RADIUS = 2400;
export function distToAirport(x: number, z: number): number {
  const dx = Math.max(BOUNDS.x0 - x, 0, x - BOUNDS.x1), dz = Math.max(BOUNDS.z0 - z, 0, z - BOUNDS.z1);
  return Math.hypot(dx, dz);
}

/** all landside roads, for the road network (the departures deck is drawn by the airport) */
export function landsideRoads(): RoadDef[] { return ROADS; }

/** the footprints the landside needs flat and clear (garages, lots, rental centre, terminals' landside), as axis-aligned rectangles */
export function landsideSites(): { x0: number; z0: number; x1: number; z1: number }[] {
  return [...LOTS, ...BUILDINGS.filter((b) => b.kind === 'rcc' || b.kind === 'headhouse'), { x0: -5260, z0: 3935, x1: -4720, z1: 4165 }, { x0: -2980, z0: 4060, x1: -2445, z1: 4245 }];
}

/** the airport's workplaces for the population sim (life/): agents, crews, controllers, the rental counters, cargo, the FBO and the fire crew */
export function lifeBuildings(): { slug: string; x: number; z: number; w: number; d: number; h: number; rotY: number; bx?: number; bz?: number }[] {
  return BUILDINGS.map((b) => {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    return { slug: `kipt-${b.id}`, x: cx, z: cz, w, d, h: b.h > 0 ? Math.min(b.h, 14) : 12, rotY: 0 };
  });
}
/** a life-sim place's name from its kipt-<id> slug */
export function lifePlaceName(slug: string): string | null {
  const b = BUILDINGS.find((q) => `kipt-${q.id}` === slug);
  return b ? (b.kind === 'concourse' || b.kind === 'headhouse' || b.kind === 'terminal' ? `${b.name}, ${KIPT.short}` : b.name) : null;
}

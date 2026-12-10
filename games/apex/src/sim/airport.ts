import { type P2, centroid, cumLen, sampleAt, pointInPoly } from './geom';
import { RUNWAYS, STANDS, TAXI, APRONS, BUILDINGS, CONCOURSE_A, HEADHOUSE, EAST_TERMINAL, type StandSize, type BuildingDef } from './halcyon';

/**
 * The airfield: runways, taxiways, aprons and stands become a layout, and airliners run a turnaround cycle on it: final approach on a 3 degree
 * glide, landing roll, exit, taxi to the stand, deboarding, servicing and boarding at the gate, pushback, taxi (queueing behind each other), hold
 * short, take-off and climb-out. Each runway's use is a reservation timeline, so two aircraft never share it.
 *
 * Two kinds of layout: `layoutAirport` turns a drawn runway, apron, terminal and hangars (the map editor) into a one-runway field, and
 * `layoutHalcyon` builds Halcyon International from sim/halcyon.ts (two parallels, the crosswind, two terminals, cargo).
 */
export type AirportKind = 'runway' | 'taxiway' | 'apron' | 'terminal' | 'hangar';
export interface AirportInput { id: string; kind: AirportKind; pts: P2[] }

export interface Gate { x: number; z: number; yaw: number; u: number; v: number }
export interface RunwayL {
  id: string; name: string; a: P2; b: P2; ux: number; uz: number; /** unit vector to the taxiway side */ vx: number; vz: number;
  len: number; width: number; designator: string; use: 'airline' | 'ga'; taxiV: number; exitU: number; strip: number; resa: number;
}
export interface StandL {
  id: string; label: string; terminal: string; size: StandSize | 'any';
  x: number; z: number; yaw: number; rw: number;
  /** from the runway exit (on the centre line) to the stand */
  arrive: P2[];
  /** where pushback ends, and from there to the line-up point on the runway */
  push: P2; depart: P2[];
}
export interface AirportLayout {
  /** the primary runway's ends: planes land at a and roll toward b */
  a: P2; b: P2; /** unit vector a to b */ ux: number; uz: number; /** unit vector to the apron side */ vx: number; vz: number;
  len: number; width: number; designator: string;
  taxiways: P2[][]; apron: P2[]; terminal: P2[]; hangars: P2[][];
  gates: Gate[];
  /** taxiway lateral offset from the runway centre line, metres, toward the apron */
  taxiV: number;
  /** exit connector position along the runway */
  exitU: number;
  elevation: number;
  /** every runway (the primary first) and every stand: what the sim runs on */
  runways: RunwayL[];
  stands: StandL[];
  /** more apron polygons than the primary one (Halcyon) */
  aprons: P2[][];
  /** Halcyon's buildings (terminals, cargo sheds, hangars, FBO, tower...) */
  buildings: BuildingDef[];
  halcyon: boolean;
}

export const toWorld = (L: { a: P2; ux: number; uz: number; vx: number; vz: number }, u: number, v: number): P2 => [L.a[0] + L.ux * u + L.vx * v, L.a[1] + L.uz * u + L.vz * v];

function designatorOf(ux: number, uz: number): string {
  // magnetic-ish: north is -z
  const hdg = (Math.atan2(ux, -uz) * 180 / Math.PI + 360) % 360, r1 = Math.round(hdg / 10) % 36 || 36, r2 = (Math.round((hdg + 180) % 360 / 10) % 36) || 36;
  return String(r1).padStart(2, '0') + '/' + String(r2).padStart(2, '0');
}

function runwayL(id: string, name: string, a: P2, b: P2, toward: P2 | null, o: { width: number; use: 'airline' | 'ga'; taxiV: number; strip: number; resa: number; side?: 1 | -1 }): RunwayL {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  let vx = -uz, vz = ux;                                                     // left of a→b
  if (o.side === -1) { vx = -vx; vz = -vz; }
  if (toward) { const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if ((toward[0] - mid[0]) * vx + (toward[1] - mid[1]) * vz < 0) { vx = -vx; vz = -vz; } }
  return { id, name, a, b, ux, uz, vx, vz, len, width: o.width, designator: designatorOf(ux, uz), use: o.use, taxiV: o.taxiV, exitU: Math.min(len * 0.62, len - 700), strip: o.strip, resa: o.resa };
}

export function layoutAirport(items: AirportInput[], elevation = 0): AirportLayout | null {
  const rw = items.find((i) => i.kind === 'runway' && i.pts.length >= 2);
  if (!rw) return null;
  const a = rw.pts[0], b = rw.pts[rw.pts.length - 1];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 300) return null;
  const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  const apron = items.find((i) => i.kind === 'apron')?.pts ?? [];
  const terminal = items.find((i) => i.kind === 'terminal')?.pts ?? [];
  const hangars = items.filter((i) => i.kind === 'hangar').map((i) => i.pts);
  const mid: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const refPts = apron.length ? apron : terminal.length ? terminal : hangars[0] ?? [];
  const c = refPts.length ? centroid(refPts) : [mid[0] - uz * 400, mid[1] + ux * 400] as P2;
  const R = runwayL('rw', designatorOf(ux, uz), a, b, c, { width: 45, use: 'airline', taxiV: 175, strip: 150, resa: 300 });
  const L: AirportLayout = { a, b, ux, uz, vx: R.vx, vz: R.vz, len, width: 45, designator: R.designator, taxiways: [], apron, terminal, hangars, gates: [], taxiV: 175, exitU: R.exitU, elevation, runways: [R], stands: [], aprons: [], buildings: [], halcyon: false };
  // taxiways: the drawn ones, or a parallel taxiway with connectors at both ends, at the exit and to the apron
  const drawn = items.filter((i) => i.kind === 'taxiway' && i.pts.length >= 2).map((i) => i.pts);
  const T = L.taxiV;
  if (drawn.length) L.taxiways = drawn;
  else {
    L.taxiways.push([toWorld(L, 160, T), toWorld(L, len - 160, T)]);
    L.taxiways.push([toWorld(L, 160, 0), toWorld(L, 160, T)]);                 // runway-end connectors
    L.taxiways.push([toWorld(L, len - 160, 0), toWorld(L, len - 160, T)]);
    L.taxiways.push([toWorld(L, L.exitU, 0), toWorld(L, L.exitU + 120, T * 0.5), toWorld(L, L.exitU + 160, T)]);   // high-speed exit
  }
  // gates along the runway side of the apron, nose toward the terminal
  if (apron.length >= 3) {
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const p of apron) { const u = (p[0] - a[0]) * ux + (p[1] - a[1]) * uz, v = (p[0] - a[0]) * L.vx + (p[1] - a[1]) * L.vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const gv = v1 - v0 > 90 ? v1 - 40 : v0 + (v1 - v0) * 0.5, yaw = Math.atan2(L.vx, L.vz);
    const n = Math.max(1, Math.min(8, Math.floor((u1 - u0) / 80)));
    for (let i = 0; i < n; i++) {
      const u = u0 + ((u1 - u0) * (i + 0.5)) / n, p = toWorld(L, u, gv);
      if (pointInPoly(apron, p[0], p[1]) || n === 1) L.gates.push({ x: p[0], z: p[1], yaw, u, v: gv });
    }
    if (!drawn.length) { const u = (u0 + u1) / 2; L.taxiways.push([toWorld(L, u, gv), toWorld(L, u, T)]); }
  }
  L.stands = L.gates.map((g, i) => ({
    id: 'G' + (i + 1), label: 'A' + (i + 1), terminal: 'Terminal', size: 'any' as const, x: g.x, z: g.z, yaw: g.yaw, rw: 0,
    arrive: [toWorld(L, L.exitU, 0), toWorld(L, L.exitU + 120, T * 0.5), toWorld(L, L.exitU + 160, T), toWorld(L, g.u, T), [g.x, g.z]],
    push: [g.x, g.z], depart: [[g.x, g.z], toWorld(L, g.u, T), toWorld(L, 200, T), toWorld(L, 160, T * 0.5), toWorld(L, 160, 0), toWorld(L, 60, 0)],
  }));
  return L;
}

const rect = (b: { x0: number; z0: number; x1: number; z1: number }): P2[] => [[b.x0, b.z0], [b.x1, b.z0], [b.x1, b.z1], [b.x0, b.z1]];

/** Halcyon International from sim/halcyon.ts: the one place its coordinates come from */
export function layoutHalcyon(elevation = 0): AirportLayout {
  const towards: P2[] = [[-4200, 4040], [-3000, 4040], [-2000, 3600]];        // each runway's taxiway side: the midfield (crosswind: south-east)
  const R = RUNWAYS.map((r, i) => runwayL(r.id, r.name, r.a, r.b, towards[i], { width: r.width, use: r.use, taxiV: r.taxiV, strip: r.strip, resa: r.resa }));
  const R1 = R[0], R2 = R[1], R3 = R[2];
  R1.exitU = TAXI.r1.exitX - R1.a[0];
  R2.exitU = TAXI.r2.exitX - R2.a[0];
  R3.exitU = R3.len * 0.6;
  const t1 = TAXI.r1, t2 = TAXI.r2, z1 = R1.a[1], z2 = R2.a[1];
  const taxiways: P2[][] = [
    [[t1.x0, t1.taxiZ], [t1.x1, t1.taxiZ]], [[-4470, t1.laneZ], [-3040, t1.laneZ]], [[-6000, t1.laneZ], [-5650, t1.laneZ]],
    [[t1.x0 + 0, z1], [t1.x0 + 0, t1.taxiZ]], [[R1.b[0] - 160, z1], [R1.b[0] - 160, t1.taxiZ]],
    [[t1.exitX, z1], [t1.exitX + 60, z1 - 80], [t1.exitX + 60, t1.laneZ]],
    [[t2.x0, t2.taxiZ], [t2.x1, t2.taxiZ]], [[-4470, t2.laneZ], [-2420, t2.laneZ]],
    [[R2.a[0] + 160, z2], [R2.a[0] + 160, t2.taxiZ]], [[R2.b[0] - 160, z2], [R2.b[0] - 160, t2.taxiZ]],
    [[t2.exitX, z2], [t2.exitX + 60, z2 + 80], [t2.exitX + 60, t2.laneZ]],
    TAXI.ga,
    [[-3200, t1.laneZ], [-3200, t2.laneZ]],                                    // the cross-midfield link round the east end of Concourse A
  ];
  const apronPolys = APRONS.map((a) => a.poly);
  const L: AirportLayout = {
    a: R1.a, b: R1.b, ux: R1.ux, uz: R1.uz, vx: R1.vx, vz: R1.vz, len: R1.len, width: R1.width, designator: R1.designator,
    taxiways, apron: apronPolys[0], terminal: rect(HEADHOUSE), hangars: BUILDINGS.filter((b) => b.kind === 'hangar').map(rect),
    gates: [], taxiV: R1.taxiV, exitU: R1.exitU, elevation, runways: R, stands: [], aprons: apronPolys.slice(1), buildings: BUILDINGS, halcyon: true,
  };
  void CONCOURSE_A; void EAST_TERMINAL;
  for (const s of STANDS) {
    const r = R[s.rw], rz = s.rw === 0 ? z1 : z2, t = s.rw === 0 ? t1 : t2;
    const exitX = t.exitX, sgn = s.rw === 0 ? -1 : 1;                       // toward the taxiway side: north of 09R, south of 09L
    const arrive: P2[] = [[exitX, rz], [exitX + 60, rz + sgn * 80], [exitX + 60, t.laneZ], [s.x, t.laneZ], [s.x, s.z]];
    // along the parallel taxiway to the departure end, then round onto the runway, lined up (facing a→b)
    const endX = r.a[0] + 70;
    const depart: P2[] = [s.push, [s.push[0], t.taxiZ], [endX, t.taxiZ], [endX, rz + sgn * 50], [endX + 45, rz]];
    L.stands.push({ id: s.id, label: s.label, terminal: s.terminal, size: s.size, x: s.x, z: s.z, yaw: s.yaw, rw: s.rw, arrive, push: s.push, depart });
    const u = (s.x - R1.a[0]) * R1.ux + (s.z - R1.a[1]) * R1.uz, v = (s.x - R1.a[0]) * R1.vx + (s.z - R1.a[1]) * R1.vz;
    L.gates.push({ x: s.x, z: s.z, yaw: s.yaw, u, v });
  }
  void R3;
  return L;
}

export type PlaneState = 'parked' | 'pushback' | 'taxi_out' | 'hold' | 'takeoff' | 'climb' | 'approach' | 'rollout' | 'taxi_in' | 'gone';
export type AircraftType = 'jet' | 'prop' | 'regional' | 'narrow' | 'wide' | 'cargo';
export interface Plane {
  id: number; type: AircraftType; state: PlaneState;
  /** Scheduled commercial/regional flight metadata */
  flightNo: string;
  airline: string;
  /** livery index (the airline) */
  livery: number;
  city: string;
  direction: 'ARR' | 'DEP';
  x: number; z: number; /** height above the airfield */ alt: number; yaw: number; pitch: number; v: number;
  /** stand index (into layout.stands), -1 none */
  gate: number; timer: number;
  /** the whole turnaround time at the stand, s (the timer counts it down) */
  turn: number;
  /** runway it is using */
  rw: number;
  /** position along the runway while on it */
  u: number;
  path: P2[]; cum: number[]; ps: number;
  /** stopped in a queue behind another aircraft */
  queued: boolean;
}

export interface FlightScheduleRow {
  id: number; flightNo: string; airline: string; city: string; direction: 'ARR' | 'DEP'; type: AircraftType;
  gateLabel: string; status: string; etaSec: number; altM: number; x: number; z: number;
}

/** flight number, airline, destination, aircraft */
export const AIRLINES = ['Plajah Air', 'Great Lakes Jet', 'Superior Regional', 'Northstar Cargo', 'Lakeshore Airways', 'Aurora Atlantic', 'Meridian Pacific'];
const FLIGHT_ROUTES: [string, number, string, AircraftType][] = [
  ['PJ-104', 0, 'Chicago (ORD)', 'narrow'], ['GL-218', 1, 'Detroit (DTW)', 'narrow'], ['PJ-312', 0, 'New York (JFK)', 'narrow'],
  ['SR-409', 2, 'Milwaukee (MKE)', 'regional'], ['GL-522', 1, 'Toronto (YYZ)', 'narrow'], ['PJ-615', 0, 'Minneapolis (MSP)', 'narrow'],
  ['NC-740', 3, 'Memphis (MEM)', 'cargo'], ['SR-805', 2, 'Traverse City (TVC)', 'regional'], ['AA-90', 5, 'London (LHR)', 'wide'],
  ['LA-233', 4, 'Atlanta (ATL)', 'narrow'], ['MP-11', 6, 'Tokyo (HND)', 'wide'], ['PJ-718', 0, 'Denver (DEN)', 'narrow'],
  ['SR-822', 2, 'Grand Rapids (GRR)', 'regional'], ['LA-457', 4, 'Boston (BOS)', 'narrow'], ['AA-62', 5, 'Amsterdam (AMS)', 'wide'],
  ['GL-631', 1, 'Dallas (DFW)', 'narrow'], ['NC-302', 3, 'Louisville (SDF)', 'cargo'], ['PJ-909', 0, 'Los Angeles (LAX)', 'wide'],
  ['SR-930', 2, 'Marquette (MQT)', 'regional'], ['LA-519', 4, 'Orlando (MCO)', 'narrow'], ['MP-27', 6, 'Seoul (ICN)', 'wide'],
  ['GL-744', 1, 'Phoenix (PHX)', 'narrow'], ['PJ-206', 0, 'Washington (DCA)', 'narrow'], ['SR-117', 2, 'Duluth (DLH)', 'regional'],
];

const APPROACH_FROM = 7800, TOUCH_U = 320, GLIDE = Math.tan(3 * Math.PI / 180);
/** stand size each aircraft fits (a wide stand takes a narrow-body too) */
const FITS: Record<AircraftType, (StandSize | 'any')[]> = {
  jet: ['any', 'narrow', 'wide'], prop: ['any', 'regional', 'narrow'], regional: ['any', 'regional', 'narrow'], narrow: ['any', 'narrow', 'wide'], wide: ['any', 'wide'], cargo: ['any', 'cargo'],
};
export const PHASES = { deboard: 0.22, service: 0.66 } as const;
/** where in its turnaround a parked aircraft is: deboarding, servicing (fuel, bags, catering), boarding */
export function turnPhase(p: Plane): 'deboard' | 'service' | 'boarding' {
  const k = p.turn > 0 ? 1 - p.timer / p.turn : 1;
  return k < PHASES.deboard ? 'deboard' : k < PHASES.service ? 'service' : 'boarding';
}

export class AirportSim {
  planes: Plane[] = [];
  private time = 0;
  /** per runway: its reservations [t0, t1] */
  private res: [number, number][][];
  private nextArrival: number[];
  private id = 0;
  private routeIdx = 0;
  private seed: number;
  /** how many aircraft the airfield keeps busy; callers turn it down when nobody is looking */
  activity = 1.6;
  /** stands taken (by an aircraft parked there or on its way in) */
  private taken: Int32Array;
  constructor(readonly L: AirportLayout, seed = 3) {
    this.seed = seed;
    const nR = L.runways.length;
    this.res = L.runways.map(() => []);
    this.nextArrival = L.runways.map((_, i) => 16 + i * 23);
    this.taken = new Int32Array(L.stands.length).fill(-1);
    // a busy hub from the start: most stands occupied at staggered points in their turnarounds, one taxiing out, one on short final per runway
    L.stands.forEach((s, i) => {
      if (L.runways[s.rw].use !== 'airline') return;
      if (i === 0) this.addParked(i, 6);
      else if (L.halcyon ? this.rnd() < 0.8 : (i % 2 === 0 || i < 4)) this.addParked(i, L.halcyon ? 40 + this.rnd() * 1700 : 38 + ((i * 37) % 260));   // Halcyon's first departures spread over its turn time
    });
    for (let r = 0; r < nR; r++) if (L.runways[r].use === 'airline') this.addArrival(r, true);
  }
  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646; }
  private route(type?: AircraftType): [string, number, string, AircraftType] {
    for (let k = 0; k < FLIGHT_ROUTES.length; k++) {
      const r = FLIGHT_ROUTES[this.routeIdx++ % FLIGHT_ROUTES.length];
      if (!type || r[3] === type || (type === 'narrow' && r[3] === 'regional')) return r;
    }
    return FLIGHT_ROUTES[0];
  }
  private plane(state: PlaneState, direction: 'ARR' | 'DEP', stand: number): Plane {
    const s = this.L.stands[stand], size = s?.size ?? 'any';
    const want: AircraftType | undefined = size === 'cargo' ? 'cargo' : size === 'wide' ? (this.rnd() < 0.7 ? 'wide' : 'narrow') : size === 'regional' ? 'regional' : size === 'narrow' ? 'narrow' : undefined;
    const [flightNo, livery, city, defType] = this.route(want);
    const type: AircraftType = this.L.halcyon ? defType : (this.rnd() < 0.78 ? 'jet' : 'prop');
    return {
      id: this.id++, type, state, flightNo, airline: AIRLINES[livery], livery, city, direction,
      x: 0, z: 0, alt: 0, yaw: 0, pitch: 0, v: 0, gate: stand, timer: 0, turn: 0, rw: s?.rw ?? 0, u: 0, path: [], cum: [], ps: 0, queued: false,
    };
  }
  // Halcyon's turns run eight times longer (16-40 min): at its runways' rate (about one movement a minute each) that keeps most of its 35 stands filled
  private turnTime(t: AircraftType): number { return (t === 'wide' ? 260 : t === 'cargo' ? 240 : t === 'regional' ? 120 : 170) * (0.8 + this.rnd() * 0.4) * (this.L.halcyon ? 8 : 1); }
  private addParked(stand: number, timer: number): void {
    const s = this.L.stands[stand], p = this.plane('parked', 'DEP', stand);
    p.x = s.x; p.z = s.z; p.yaw = s.yaw; p.turn = Math.max(timer, this.turnTime(p.type)); p.timer = timer; this.taken[stand] = p.id; this.planes.push(p);
  }
  private freeStand(rw: number): number {
    const free: number[] = [];
    this.L.stands.forEach((s, i) => { if (s.rw === rw && this.taken[i] < 0) free.push(i); });
    return free.length ? free[Math.floor(this.rnd() * free.length)] : -1;
  }
  private reserved(rw: number, t0: number, t1: number): boolean { return this.res[rw].some(([a, b]) => t0 < b && t1 > a); }
  private reserve(rw: number, t0: number, t1: number): void { this.res[rw].push([t0, t1]); }
  private setPath(p: Plane, pts: P2[]): void { p.path = pts; p.cum = cumLen(pts); p.ps = 0; }
  private onRunway(p: Plane, u: number): void { const R = this.L.runways[p.rw], w = toWorld(R, u, 0); p.x = w[0]; p.z = w[1]; p.yaw = Math.atan2(R.ux, R.uz); }

  private addArrival(rw: number, initial = false): boolean {
    const stand = this.freeStand(rw); if (stand < 0) return false;
    const R = this.L.runways[rw], p = this.plane('approach', 'ARR', stand);
    const dist0 = initial ? 1450 : APPROACH_FROM, speed = p.type === 'regional' || p.type === 'prop' ? 66 : 72, eta = this.time + (dist0 + TOUCH_U) / speed;
    const roll = Math.max(65, 10 + (R.exitU - TOUCH_U) / 22);                // touchdown to clear of the runway at the exit
    if (this.reserved(rw, eta - 12, eta + roll)) return false;
    this.reserve(rw, eta - 12, eta + roll);
    p.u = -dist0; p.v = speed; p.alt = (dist0 + TOUCH_U) * GLIDE + 10; p.rw = rw;
    this.taken[stand] = p.id;
    this.onRunway(p, p.u);
    this.planes.push(p); return true;
  }

  /** a ground crossing or a GA movement on a runway: granted (and reserved) when nothing is landing or taking off there for `dur` s */
  requestRunway(rw: number, dur: number): boolean {
    if (rw < 0 || rw >= this.res.length || this.reserved(rw, this.time, this.time + dur)) return false;
    this.reserve(rw, this.time, this.time + dur); return true;
  }
  get clock(): number { return this.time; }

  /** queueing: stop if another aircraft on the ground is just ahead, heading the same way (or crossing in front) */
  private blocked(p: Plane): boolean {
    const hx = Math.sin(p.yaw), hz = Math.cos(p.yaw);
    for (const q of this.planes) {
      if (q === p || q.alt > 1 || q.state === 'gone' || q.state === 'approach' || q.state === 'climb' || q.state === 'parked') continue;
      const dx = q.x - p.x, dz = q.z - p.z, ahead = dx * hx + dz * hz;
      if (ahead <= 4 || ahead > (p.type === 'wide' || q.type === 'wide' ? 85 : 66)) continue;
      if (Math.abs(-dx * hz + dz * hx) > 24) continue;
      const same = Math.sin(q.yaw) * hx + Math.cos(q.yaw) * hz;
      if (same > 0.2 || q.state === 'hold' || q.state === 'pushback' || (q.v < 0.5 && q.id < p.id)) return true;
    }
    return false;
  }

  step(dt: number): void {
    this.time += dt;
    const L = this.L;
    for (let r = 0; r < this.res.length; r++) this.res[r] = this.res[r].filter((x) => x[1] > this.time - 5);
    const active = this.planes.filter((p) => p.state !== 'parked').length;
    for (let r = 0; r < L.runways.length; r++) {
      if (L.runways[r].use !== 'airline') continue;
      this.nextArrival[r] -= dt;
      // a departure lined up and holding gets the next gap: the arrival waits (otherwise a steady stream of arrivals starves the queue)
      if (L.halcyon && this.planes.some((p) => p.state === 'hold' && p.rw === r)) continue;
      if (this.nextArrival[r] <= 0 && active < (3 + Math.round(this.activity)) * (L.halcyon ? 2.5 : 1) && L.stands.length) {
        if (this.addArrival(r)) this.nextArrival[r] = (L.halcyon ? 42 : 48) + this.rnd() * 38 / Math.max(0.4, this.activity);
        else this.nextArrival[r] = 10;
      }
    }
    for (const p of this.planes) {
      switch (p.state) {
        case 'parked':
          p.timer -= dt;
          if (p.timer <= 0) {
            const s = L.stands[p.gate];
            p.direction = 'DEP';
            if (s && (s.push[0] !== s.x || s.push[1] !== s.z)) { p.state = 'pushback'; this.setPath(p, [[s.x, s.z], s.push]); }
            else { p.state = 'taxi_out'; this.setPath(p, s ? s.depart : []); this.taken[p.gate] = -1; }
          }
          break;
        case 'pushback': {
          // a tug pushes it tail-first out onto the lane, then it swings to face the way it taxis
          const total = p.cum[p.cum.length - 1] || 1, s = L.stands[p.gate];
          if (this.blocked({ ...p, yaw: p.yaw + Math.PI } as Plane) && p.ps < 2) { p.v = 0; break; }
          p.ps = Math.min(total, p.ps + 2.2 * dt); p.v = 2.2;
          const sm = sampleAt(p.path, p.cum, p.ps), k = p.ps / total;
          const nx = s.depart[1] ? s.depart[1][0] - s.push[0] : 0, nz = s.depart[1] ? s.depart[1][1] - s.push[1] : 1;
          const to = Math.abs(nx) + Math.abs(nz) > 1 ? Math.atan2(nx, nz) : s.yaw;
          let d = to - s.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
          p.x = sm.x; p.z = sm.z; p.yaw = s.yaw + d * Math.max(0, (k - 0.35) / 0.65);
          if (p.ps >= total - 0.01) { p.state = 'taxi_out'; this.setPath(p, s.depart); this.taken[p.gate] = -1; p.v = 0; }
          break;
        }
        case 'taxi_out': case 'taxi_in': {
          const total = p.cum[p.cum.length - 1];
          const want = 9 * Math.min(1, Math.max(0.2, (total - p.ps) / 25));
          p.queued = this.blocked(p);
          const sp = p.queued ? Math.max(0, p.v - 4 * dt) : Math.min(want, p.v + 1.5 * dt);
          p.ps += sp * dt; p.v = sp;
          if (p.ps >= total - 0.5) {
            if (p.state === 'taxi_out') { p.state = 'hold'; p.v = 0; p.timer = 0; } else {
              const s = L.stands[p.gate];
              p.state = 'parked'; p.direction = 'DEP'; p.v = 0; p.turn = this.turnTime(p.type); p.timer = p.turn;
              p.x = s.x; p.z = s.z; p.yaw = s.yaw; break;
            }
          }
          const sm = sampleAt(p.path, p.cum, Math.min(p.ps, total));
          p.x = sm.x; p.z = sm.z; p.yaw = Math.atan2(sm.dx, sm.dz); p.alt = 0; p.pitch = 0;
          break;
        }
        case 'hold': {
          // lined up short of the runway: go when no landing is planned for the next 80 s
          if (!this.reserved(p.rw, this.time, this.time + 85)) {
            this.reserve(p.rw, this.time, this.time + 85);
            const R = L.runways[p.rw];
            p.state = 'takeoff'; p.u = Math.max(0, (p.x - R.a[0]) * R.ux + (p.z - R.a[1]) * R.uz); p.v = 0; p.gate = -1;
          }
          break;
        }
        case 'takeoff': {
          p.v += (p.type === 'wide' || p.type === 'cargo' ? 2.0 : 2.3) * dt; p.u += p.v * dt;
          this.onRunway(p, p.u);
          if (p.v >= (p.type === 'regional' || p.type === 'prop' ? 66 : 76)) p.state = 'climb';
          break;
        }
        case 'climb': {
          const R = L.runways[p.rw];
          p.v = Math.min(98, p.v + 1.2 * dt); p.u += p.v * dt; p.alt += p.v * 0.14 * dt; p.pitch = 0.16;
          const w = toWorld(R, p.u, 0); p.x = w[0]; p.z = w[1];
          if (p.u > R.len + 8000) p.state = 'gone';
          break;
        }
        case 'approach': {
          const toTouch = TOUCH_U - p.u;
          p.v = Math.max(62, p.v - (toTouch < 600 ? 0.8 * dt : 0));
          p.u += p.v * dt;
          p.alt = Math.max(0, (TOUCH_U - p.u) * GLIDE);
          p.pitch = toTouch < 90 ? 0.05 : -0.05;
          this.onRunway(p, p.u);
          if (p.u >= TOUCH_U) { p.alt = 0; p.state = 'rollout'; p.pitch = 0; }
          break;
        }
        case 'rollout': {
          const R = L.runways[p.rw];
          p.v = Math.max(16, p.v - 3.4 * dt); p.u += p.v * dt;
          this.onRunway(p, p.u);
          if (p.u >= R.exitU && p.v <= 17) { p.state = 'taxi_in'; this.setPath(p, L.stands[p.gate].arrive); p.v = 8; }
          break;
        }
        case 'gone': break;
      }
    }
    this.planes = this.planes.filter((p) => p.state !== 'gone');
  }

  /** Live Arrivals & Departures board snapshot for Halcyon International Airport (KIPT). */
  schedule(): FlightScheduleRow[] {
    const statusMap: Record<PlaneState, string> = {
      approach: 'FINAL APPROACH', rollout: 'LANDING', taxi_in: 'TAXI TO GATE', parked: 'AT GATE', pushback: 'PUSHBACK', taxi_out: 'TAXI OUT',
      hold: 'HOLD SHORT', takeoff: 'TAKEOFF ROLL', climb: 'DEPARTED', gone: 'AIRBORNE',
    };
    return this.planes.map((p) => {
      let etaSec = 0, status = statusMap[p.state];
      if (p.state === 'approach') etaSec = Math.max(0, Math.round((TOUCH_U - p.u) / Math.max(20, p.v)));
      else if (p.state === 'parked') { etaSec = Math.max(0, Math.round(p.timer)); const ph = turnPhase(p); status = ph === 'boarding' ? 'BOARDING' : ph === 'deboard' ? 'DEPLANING' : 'AT GATE'; }
      else if (p.state === 'taxi_out' || p.state === 'taxi_in') { etaSec = Math.round(Math.max(0, (p.cum[p.cum.length - 1] ?? 0) - p.ps) / 7); if (p.queued) status = 'IN QUEUE'; }
      const R = this.L.runways[p.rw];
      return {
        id: p.id, flightNo: p.flightNo, airline: p.airline, city: p.city, direction: p.direction, type: p.type,
        gateLabel: p.gate >= 0 ? this.L.stands[p.gate]?.label ?? '—' : 'RWY ' + (R?.id ?? R?.designator.split('/')[0] ?? ''),
        status, etaSec, altM: Math.round(p.alt), x: p.x, z: p.z,
      };
    });
  }
}

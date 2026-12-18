/**
 * ruralTownPlan.ts — the street plan of the rural small towns and the county roads that join them. Pure data, no three.js, so it can be tested.
 *
 * Each town is laid out the way a real Midwest small town is:
 *   - a paved Main Street, with the downtown (brick storefronts shoulder to shoulder, fronts on the sidewalk) between its two cross streets,
 *     and the church / town hall on a green at its middle;
 *   - two cross streets and two back streets that close a regular grid of blocks; houses front the back streets and the outer ends of Main Street,
 *     each with its own driveway from the street to beside the house; the water tower and the grain elevator / sawmill sit on service drives;
 *   - six gates where the grid meets the countryside (both ends of Main Street, both ends of each cross street). Every county road enters a town
 *     at a gate, so the roads run into the street grid instead of cutting across the blocks, and every gate no county road uses gets a gravel lane
 *     out to the nearest road of the countryside (or, when there is none, the arm is trimmed back to the grid).
 * A lot is only kept where its building, and its driveway, clear every street, every other lot and the roads and rails of the world (`context`), so
 * nothing is ever placed on a road and no driveway leads to an empty lot.
 */

export interface RuralRoadDef {
  name: string;
  kind: 'paved' | 'dirt' | 'drive';
  half: number;
  town?: boolean;
  xz: number[][];
  /** what each end of the road is for, where it meets no other road ('culdesac': the turning bulb of a subdivision court) */
  ends?: [string, string];
  /** the era the street was laid in (1850s core, 1900s grid, 1990s court) */
  era?: number;
}

export interface RuralTownDef {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;             // Main Street heading (radians): along = (sin yaw, cos yaw)
  theme: 'rail_market' | 'grain_hub' | 'hill_farm' | 'timber_woods';
  mainLen: number;
  labelSubtitle: string;
  /** cross street and back street names */
  names: { cross: [string, string]; back: [string, string] };
  /** why the town is here (what it grew from): the depot of the railway, the meeting of two county roads, the mill on the creek, a harbour */
  founding: 'rail_depot' | 'crossroads' | 'river_mill' | 'harbour';
  /** when it was founded: the 1850s core, then the eras it grew through (1900s grid toward the depot, 1950s highway strip, 1990s cul-de-sacs) */
  founded: number;
  /** the name of the 1990s subdivision court */
  court: string;
}

/**
 * Sited against the world: Kettle Crossing sits north of the Lakeshore highway with Main Street running up from it (the highway and the main line run
 * side by side south of town, the Kettle Hills halt just beyond); Section Corners is squared to the main line, with Main Street starting just north of
 * the tracks by the Section Road halt; Maple Ridge and Cedar Creek are open country crossroads.
 */
export const RURAL_TOWNS: RuralTownDef[] = [
  { id: 'kettle_crossing', name: 'Kettle Crossing', x: -1376, z: 1666, yaw: 0.594, theme: 'rail_market', mainLen: 240, labelSubtitle: 'Rail Depot · Market Town', names: { cross: ['Depot St', 'Mill St'], back: ['Elm St', 'Walnut St'] }, founding: 'rail_depot', founded: 1856, court: 'Depot Meadows Ct' },
  { id: 'section_corners', name: 'Section Corners', x: 1330, z: -306, yaw: -0.735, theme: 'grain_hub', mainLen: 220, labelSubtitle: 'Grain Elevators · Farm Hub', names: { cross: ['Grange Rd', 'Elevator St'], back: ['Prairie Ave', 'Wheat St'] }, founding: 'rail_depot', founded: 1871, court: 'Harvest Ct' },
  { id: 'maple_ridge', name: 'Maple Ridge', x: -2250, z: 2920, yaw: 0.12, theme: 'hill_farm', mainLen: 220, labelSubtitle: 'Hilly Farm Crossroads', names: { cross: ['Church St', 'Orchard St'], back: ['Ridge Rd', 'Hillcrest Ave'] }, founding: 'crossroads', founded: 1848, court: 'Orchard View Ct' },
  // Cedar Creek grew around the sawmill on the creek: sited 220 m from the water (it stood 590 m off in open woods, with no reason to be there)
  { id: 'cedar_creek', name: 'Cedar Creek', x: 967, z: -4172, yaw: -0.35, theme: 'timber_woods', mainLen: 210, labelSubtitle: 'Sawmill on the Creek', names: { cross: ['Sawmill Rd', 'Spruce St'], back: ['Cedar Ave', 'Pine St'] }, founding: 'river_mill', founded: 1852, court: 'Timber Ridge Ct' },
];

/**
 * The thing a town was founded on, as a point: the railway station for a depot town, the nearest water for a mill or harbour town, the town's own
 * crossroads (its county roads meet at its gates) for a crossroads town. A town stands within `FOUNDING_REACH` of it.
 */
export const FOUNDING_REACH: Record<RuralTownDef['founding'], number> = { rail_depot: 320, crossroads: 1, river_mill: 260, harbour: 200 };
export function foundingAnchor(t: RuralTownDef, world: WorldLine[], water?: (x: number, z: number) => boolean): { x: number; z: number; d: number } | null {
  if (t.founding === 'crossroads') return { x: t.x, z: t.z, d: 0 };
  if (t.founding === 'rail_depot') {
    let best: { x: number; z: number; d: number } | null = null;
    for (const w of world) if (w.kind === 'rail' && w.xz.length === 1) { const d = Math.hypot(w.xz[0][0] - t.x, w.xz[0][1] - t.z); if (!best || d < best.d) best = { x: w.xz[0][0], z: w.xz[0][1], d }; }
    return best;
  }
  if (!water) return null;
  let best: { x: number; z: number; d: number } | null = null;
  for (let dx = -900; dx <= 900; dx += 15) for (let dz = -900; dz <= 900; dz += 15) {
    const d = Math.hypot(dx, dz); if (d > 900 || (best && d >= best.d)) continue;
    if (water(t.x + dx, t.z + dz)) best = { x: t.x + dx, z: t.z + dz, d };
  }
  return best;
}

// ---- street dimensions (metres) ----
export const MAIN_HALF = 5.2, CROSS_HALF = 4.0, BACK_HALF = 3.6, DRIVE_HALF = 1.5, LANE_HALF = 3.4;
const BACK_OFF = 60;                 // back streets, from Main Street
const ARM = 38;                      // cross streets run on past the back streets to the gates
const SHOP_FRONT = 9.6;              // storefront face, from Main Street's centre line (the sidewalk lies at 6.8–8.3)
const HOME_SETBACK = 5;              // front yard, behind the sidewalk
const LEAD = 45;                     // a county road leaves a gate straight for this far
const RAIL_CLEAR = 16, ROAD_CLEAR = 5, LOT_GAP = 1.5;

export type LotKind = 'shop' | 'civic' | 'hall' | 'tower' | 'mill' | 'home';
export interface TownLot {
  town: string;
  kind: LotKind;
  /** centre, heading (the front faces local +z: world (sin rot, cos rot)), half width (local x) and half depth (local z) of the footprint */
  x: number; z: number; rot: number; hw: number; hd: number;
  /** the street the lot fronts or takes its driveway from */
  street: string;
  /** the driveway, from the street's edge to beside the building */
  drive?: number[][];
  /** building size within the footprint, for the builder */
  w: number; d: number; h: number;
  seed: number;
}
export interface TownGate { town: string; x: number; z: number; dx: number; dz: number; street: string; used: boolean; /** nothing worth reaching lies out past it: its arm ends at the back street */ closed?: boolean }
export interface TownPlan { town: RuralTownDef; streets: RuralRoadDef[]; drives: RuralRoadDef[]; lanes: RuralRoadDef[]; lots: TownLot[]; gates: TownGate[]; lamps: [number, number][]; pad: { x: number; z: number; w: number; d: number; rot: number } }
/** a road or rail of the world the towns must respect */
export interface WorldLine { xz: number[][]; half: number; kind: 'road' | 'rail' }

/** Catmull-Rom smooth polyline densifier (the same curve countryScenes draws through the points). */
export function smoothRoad(ctrl: number[][], stepM = 18): number[][] {
  if (ctrl.length < 2) return ctrl.map((p) => [p[0], p[1]]);
  const out: number[][] = [];
  const P = (i: number): number[] => ctrl[Math.max(0, Math.min(ctrl.length - 1, i))];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    // Limit the spline handle beside short gate approaches to prevent turnbacks.
    const len = (a: number[], b: number[]) => Math.hypot(a[0]-b[0], a[1]-b[1]);
    const chord = len(p1, p2);
    if (chord < 0.01) continue;
    const tangent = (a: number[], b: number[], c: number[]) =>
      Math.min(0.5, Math.min(len(a, b) || chord, len(b, c) || chord) / Math.max(0.01, len(a, c)));
    const tIn = tangent(p0, p1, p2), tOut = tangent(p1, p2, p3);
    const n = Math.max(2, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / stepM));
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number =>
        b + (c - b) * (3 * t2 - 2 * t3) + (c - a) * tIn * (t3 - 2 * t2 + t) + (d - b) * tOut * (t3 - t2);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  const last = ctrl[ctrl.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

// ---------- geometry ----------
export function distToSeg(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
  return Math.hypot(ax + ex * t - x, az + ez * t - z);
}
export function distToLine(x: number, z: number, xz: number[][]): number {
  let best = Infinity;
  for (let i = 0; i < xz.length - 1; i++) best = Math.min(best, distToSeg(x, z, xz[i][0], xz[i][1], xz[i + 1][0], xz[i + 1][1]));
  if (xz.length === 1) best = Math.hypot(xz[0][0] - x, xz[0][1] - z);
  return best;
}
/** nearest point on a polyline */
export function nearestOnLine(x: number, z: number, xz: number[][]): { x: number; z: number; d: number } {
  let best = { x: xz[0][0], z: xz[0][1], d: Infinity };
  for (let i = 0; i < xz.length - 1; i++) {
    const a = xz[i], b = xz[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / l2));
    const px = a[0] + ex * t, pz = a[1] + ez * t, d = Math.hypot(px - x, pz - z);
    if (d < best.d) best = { x: px, z: pz, d };
  }
  return best;
}
/** the last two points of a road that meets `hit` (a point on one of `lines`) square-on: a point 30 m out along the road's normal, then the road */
export function squaredApproach(from: number[], hit: { x: number; z: number; d: number }, lines: number[][][]): number[][] {
  // the direction of the road hit, from the nearest segment of the line it lies on
  let tx = 0, tz = 0, bd = Infinity;
  for (const xz of lines) for (let i = 0; i < xz.length - 1; i++) {
    const d = distToSeg(hit.x, hit.z, xz[i][0], xz[i][1], xz[i + 1][0], xz[i + 1][1]);
    if (d < bd) { bd = d; const l = Math.hypot(xz[i + 1][0] - xz[i][0], xz[i + 1][1] - xz[i][1]) || 1; tx = (xz[i + 1][0] - xz[i][0]) / l; tz = (xz[i + 1][1] - xz[i][1]) / l; }
  }
  let nx = -tz, nz = tx;
  if ((from[0] - hit.x) * nx + (from[1] - hit.z) * nz < 0) { nx = -nx; nz = -nz; }
  const lead = Math.min(30, hit.d * 0.4);
  return hit.d > 20 ? [[hit.x + nx * lead, hit.z + nz * lead], [hit.x, hit.z]] : [[hit.x, hit.z]];
}
function segsCross(a: number[], b: number[], c: number[], d: number[]): boolean {
  const o = (p: number[], q: number[], r: number[]): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
/** distance from a segment to an oriented rectangle (0 when they touch) */
function segToRect(ax: number, az: number, bx: number, bz: number, L: TownLot | Rect): number {
  const c = Math.cos(L.rot), s = Math.sin(L.rot);
  // world → local: local x along (c, -s), local z along (s, c)
  const lx = (x: number, z: number): number => (x - L.x) * c - (z - L.z) * s;
  const lz = (x: number, z: number): number => (x - L.x) * s + (z - L.z) * c;
  const p = [lx(ax, az), lz(ax, az)], q = [lx(bx, bz), lz(bx, bz)];
  const inBox = (v: number[]): boolean => Math.abs(v[0]) <= L.hw && Math.abs(v[1]) <= L.hd;
  if (inBox(p) || inBox(q)) return 0;
  const corners = [[-L.hw, -L.hd], [L.hw, -L.hd], [L.hw, L.hd], [-L.hw, L.hd]];
  for (let i = 0; i < 4; i++) if (segsCross(p, q, corners[i], corners[(i + 1) % 4])) return 0;
  const boxD = (v: number[]): number => Math.hypot(Math.max(0, Math.abs(v[0]) - L.hw), Math.max(0, Math.abs(v[1]) - L.hd));
  let best = Math.min(boxD(p), boxD(q));
  for (const k of corners) best = Math.min(best, distToSeg(k[0], k[1], p[0], p[1], q[0], q[1]));
  return best;
}
interface Rect { x: number; z: number; rot: number; hw: number; hd: number }
export function lineToRect(xz: number[][], L: Rect): number {
  if (xz.length === 1) return segToRect(xz[0][0], xz[0][1], xz[0][0], xz[0][1], L);
  let best = Infinity;
  for (let i = 0; i < xz.length - 1; i++) { best = Math.min(best, segToRect(xz[i][0], xz[i][1], xz[i + 1][0], xz[i + 1][1], L)); if (best === 0) return 0; }
  return best;
}
export function rectCorners(L: Rect, grow = 0): number[][] {
  const c = Math.cos(L.rot), s = Math.sin(L.rot), hw = L.hw + grow, hd = L.hd + grow;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [L.x + x * c + z * s, L.z - x * s + z * c]);
}
function rectsOverlap(A: Rect, B: Rect, gap: number): boolean {
  // separating axis test on the four edge normals
  const ca = rectCorners(A, gap * 0.5), cb = rectCorners(B, gap * 0.5);
  for (const R of [A, B]) {
    const c = Math.cos(R.rot), s = Math.sin(R.rot);
    for (const ax of [[c, -s], [s, c]]) {
      const pa = ca.map((p) => p[0] * ax[0] + p[1] * ax[1]), pb = cb.map((p) => p[0] * ax[0] + p[1] * ax[1]);
      if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
    }
  }
  return true;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
}

// ---------- the county roads (control points, or a town id where the road enters that town at a gate) ----------
type Ctrl = [number, number] | string;
interface CountyRoad { name: string; kind: 'paved' | 'dirt'; half: number; step?: number; ctrl: Ctrl[] }
export const COUNTY_ROADS: CountyRoad[] = [
  { name: 'Kettle Valley County Highway', kind: 'paved', half: 5.0, ctrl: [[-4500, 3915], [-3920, 3680], [-3280, 3360], [-2680, 3120], 'maple_ridge', [-1960, 2480], [-1720, 1980], 'kettle_crossing'] },
  { name: 'Heartland Rail-Corridor Highway', kind: 'paved', half: 5.0, ctrl: ['kettle_crossing', [-1040, 1120], [-580, 740], [-120, 320], [380, -80], [920, -280], 'section_corners', [1820, -420], [2320, -560], [2780, -780]] },
  { name: 'Northern Timber & Farm Collector', kind: 'paved', half: 4.8, ctrl: ['section_corners', [1480, -980], [1540, -1620], [1380, -2280], [1120, -2960], [880, -3560], 'cedar_creek', [280, -4380]] },
  { name: 'Maple Ridge – Southgate Farm Road', kind: 'paved', half: 4.6, ctrl: ['maple_ridge', [-1650, 3040], [-980, 2920], [-320, 2680], [360, 2560], [1080, 2480], [1840, 2360], [2560, 2240], [3037, 2206]] },
  { name: 'Pinewood Ridge Backroad', kind: 'paved', half: 4.2, step: 14, ctrl: [[-3780, -420], [-3420, -120], [-3180, 240], [-3360, 620], [-2980, 920], [-2520, 740], [-2140, 980], [-1860, 1280], [-1690, 1640]] },   // meets the Lakeshore highway just west of Kettle Crossing
  { name: 'Whispering Pines Dirt Track', kind: 'dirt', half: 3.8, step: 14, ctrl: [[-3420, -120], [-2960, -480], [-2480, -760], [-1920, -540], [-1480, -820], [-980, -640], [-540, -320], [-120, 320]] },
  { name: 'Cedar Creek Wooded Dirt Road', kind: 'dirt', half: 3.8, step: 14, ctrl: ['cedar_creek', [140, -4180], [-360, -3960], [-880, -4240], [-1420, -4020], [-1960, -4280], [-2540, -4060], [-3120, -4180]] },
  { name: 'Heartland Hilltop Farm Road', kind: 'dirt', half: 3.8, step: 16, ctrl: [[-980, 2920], [-740, 2360], [-340, 1860], [180, 1440], [680, 1020], [1140, 560], 'section_corners'] },
  { name: 'Kettle Hollow Farm Lane', kind: 'dirt', half: 3.6, step: 16, ctrl: [[-3280, 3360], [-3140, 2720], [-2860, 2180], [-2340, 1860], [-1860, 1820], 'kettle_crossing'] },
  { name: 'Orchard Bluff Scenic Drive', kind: 'paved', half: 4.1, step: 12, ctrl: [[-1116,-3390],[-960,-3390],[-780,-3270],[-570,-3210],[-340,-3280],[-170,-3400],[-24,-3400]] },
  { name: 'Timber Hollow Cutoff', kind: 'dirt', half: 3.3, step: 10, ctrl: [[-1116,-2670],[-990,-2670],[-935,-2750],[-795,-2810],[-630,-2770],[-550,-2630],[-422,-2550],[-305,-2510],[-174,-2550],[-24,-2550]] },
  { name: 'North Orchard Trail', kind: 'dirt', half: 3.4, step: 10, ctrl: [[-1116,-1790],[-970,-1790],[-800,-1680],[-660,-1720],[-530,-1680],[-418,-1520],[-240,-1490],[-120,-1560],[-24,-1560]] },
];

// ---------- one town's skeleton ----------
interface Skeleton {
  town: RuralTownDef;
  W: (a: number, c: number) => [number, number];
  u: [number, number]; r: [number, number];
  K: number; X: number; L: number;
  streets: (RuralRoadDef & { arm?: number })[];
  gates: TownGate[];
}
function skeleton(t: RuralTownDef): Skeleton {
  const u: [number, number] = [Math.sin(t.yaw), Math.cos(t.yaw)], r: [number, number] = [Math.cos(t.yaw), -Math.sin(t.yaw)];
  const W = (a: number, c: number): [number, number] => [t.x + u[0] * a + r[0] * c, t.z + u[1] * a + r[1] * c];
  const L = t.mainLen, K = Math.round(L * 0.3), X = BACK_OFF + ARM;
  const main = `${t.name} Main St`;
  const streets: Skeleton['streets'] = [
    { name: main, kind: 'paved', half: MAIN_HALF, town: true, xz: [W(-L / 2, 0), W(0, 0), W(L / 2, 0)] },
  ];
  const gates: TownGate[] = [
    { town: t.id, x: W(-L / 2, 0)[0], z: W(-L / 2, 0)[1], dx: -u[0], dz: -u[1], street: main, used: false },
    { town: t.id, x: W(L / 2, 0)[0], z: W(L / 2, 0)[1], dx: u[0], dz: u[1], street: main, used: false },
  ];
  [-K, K].forEach((a, i) => {
    const nm = `${t.name} ${t.names.cross[i]}`;
    // each cross street as two arms out from Main Street, so an arm no road uses can be trimmed back to its back street
    for (const sgn of [-1, 1]) {
      streets.push({ name: nm, kind: 'paved', half: CROSS_HALF, town: true, xz: [W(a, 0), W(a, sgn * BACK_OFF), W(a, sgn * X)], arm: gates.length });
      gates.push({ town: t.id, x: W(a, sgn * X)[0], z: W(a, sgn * X)[1], dx: r[0] * sgn, dz: r[1] * sgn, street: nm, used: false });
    }
  });
  [-1, 1].forEach((sgn, i) => {
    streets.push({ name: `${t.name} ${t.names.back[i]}`, kind: 'paved', half: BACK_HALF, town: true, xz: [W(-K, sgn * BACK_OFF), W(0, sgn * BACK_OFF), W(K, sgn * BACK_OFF)] });
  });
  return { town: t, W, u, r, K, X, L, streets, gates };
}

/** extend Main Street from a gate to a world road it nearly meets (the highway at Kettle Crossing), and close that gate */
function joinNearbyRoad(sk: Skeleton, world: WorldLine[]): void {
  for (const g of sk.gates.slice(0, 2)) {
    let hit: { x: number; z: number; d: number } | null = null;
    for (const w of world) {
      if (w.kind !== 'road') continue;
      for (let i = 0; i < w.xz.length - 1; i++) {
        const a = w.xz[i], b = w.xz[i + 1];
        // ray g + s*(dx,dz), s in [0, 80]
        const ex = b[0] - a[0], ez = b[1] - a[1], den = g.dx * ez - g.dz * ex;
        if (Math.abs(den) < 1e-6) continue;
        const s = ((a[0] - g.x) * ez - (a[1] - g.z) * ex) / den, t = ((a[0] - g.x) * g.dz - (a[1] - g.z) * g.dx) / den;
        if (s >= 0 && s <= 80 && t >= 0 && t <= 1 && (!hit || s < hit.d)) hit = { x: g.x + g.dx * s, z: g.z + g.dz * s, d: s };
      }
    }
    if (!hit) continue;
    const main = sk.streets[0];
    if (g === sk.gates[0]) main.xz.unshift([hit.x, hit.z]); else main.xz.push([hit.x, hit.z]);
    g.x = hit.x; g.z = hit.z; g.used = true;
  }
}

/** the gate that faces the road's next point best, judged from the gate itself (so two roads coming from one side take the gates in order and never cross) */
function pickGate(sk: Skeleton, toward: number[]): TownGate {
  let best = sk.gates[0], bs = -Infinity;
  for (const g of sk.gates) {
    const l = Math.hypot(toward[0] - g.x, toward[1] - g.z) || 1;
    const s = (g.dx * (toward[0] - g.x) + g.dz * (toward[1] - g.z)) / l - (g.used ? 0.9 : 0);
    if (s > bs) { bs = s; best = g; }
  }
  best.used = true;
  return best;
}

export interface RuralNetwork { roads: RuralRoadDef[]; plans: TownPlan[] }

/**
 * The whole rural network: every town's streets, driveways and lots, the county roads between them, and gravel lanes from the towns' spare gates.
 * `world`: the roads and rails already in the world (country roads, the user map's highway and rail lines…), which the towns must respect and the lanes join.
 * `water`: true over the lake, the river and the ponds; no lot is set within 8 m of it.
 */
export function planRuralNetwork(world: WorldLine[] = [], water?: (x: number, z: number) => boolean): RuralNetwork {
  const sks = new Map(RURAL_TOWNS.map((t) => [t.id, skeleton(t)] as const));
  for (const sk of sks.values()) joinNearbyRoad(sk, world);
  const roads: RuralRoadDef[] = [];
  const countyByTown = new Map<string, RuralRoadDef[]>();
  const worldRoads = world.filter((w) => w.kind === 'road');

  // ── county roads, entering each town at a gate ──
  for (const cr of COUNTY_ROADS) {
    // split at towns crossed in the middle: one road in to a gate, another out of a different gate
    const pieces: number[][][] = [];
    let cur: number[][] = [];
    const touched: string[] = [];
    for (let i = 0; i < cr.ctrl.length; i++) {
      const c = cr.ctrl[i];
      if (typeof c !== 'string') { cur.push([c[0], c[1]]); continue; }
      const sk = sks.get(c)!;
      touched.push(c);
      const prev = cr.ctrl[i - 1], next = cr.ctrl[i + 1];
      if (prev !== undefined && typeof prev !== 'string') {
        const g = pickGate(sk, prev);
        cur.push([g.x + g.dx * LEAD, g.z + g.dz * LEAD], [g.x, g.z]);
        pieces.push(cur);
      }
      cur = [];
      if (next !== undefined && typeof next !== 'string') {
        const g = pickGate(sk, next);
        cur.push([g.x, g.z], [g.x + g.dx * LEAD, g.z + g.dz * LEAD]);
      }
    }
    if (cur.length >= 2) pieces.push(cur);
    pieces.forEach((ctrl, k) => {
      // a free end (not at a town) that stops short of the world's roads runs on to the nearest one
      // the far end first: growing the near end shifts the indices
      for (const end of [ctrl.length - 1, 0]) {
        const p = ctrl[end];
        const atTown = [...sks.values()].some((sk) => sk.gates.some((g) => Math.hypot(g.x - p[0], g.z - p[1]) < 0.5));
        if (atTown) continue;
        const others = [...worldRoads.map((w) => w.xz), ...roads.map((r) => r.xz)];
        let best: { x: number; z: number; d: number } | null = null;
        for (const xz of others) { const n = nearestOnLine(p[0], p[1], xz); if (!best || n.d < best.d) best = n; }
        // a county road is the town's way to the rest of the county, so its end runs on to the road it was laid toward, but square-on to it
        // (it used to meet whatever was nearest at whatever angle); past 600 m there is no road it was plainly meant to meet, and the end is
        // left for the network repair to take back
        if (best && best.d > 1 && best.d < 600) {
          const sq = squaredApproach(p, best, others);
          if (end === 0) ctrl.unshift(...sq.reverse()); else ctrl.push(...sq);
        }
      }
      const road: RuralRoadDef = { name: pieces.length > 1 ? `${cr.name} (${k + 1})` : cr.name, kind: cr.kind, half: cr.half, xz: smoothRoad(ctrl, cr.step ?? 18) };
      roads.push(road);
      for (const id of touched) { const l = countyByTown.get(id) ?? []; l.push(road); countyByTown.set(id, l); }
    });
  }

  // ── each town: gravel lanes from the spare gates, then the lots ──
  const plans: TownPlan[] = [];
  for (const sk of sks.values()) {
    const t = sk.town;
    const lanes: RuralRoadDef[] = [];
    const ownXZ = sk.streets.map((s) => s.xz);
    for (const g of sk.gates) {
      if (g.used) continue;
      // the nearest road of the world or of the network, out ahead of the gate (never back through town)
      let best: { x: number; z: number; d: number } | null = null;
      for (const xz of [...worldRoads.map((w) => w.xz), ...roads.map((r) => r.xz)]) {
        if (ownXZ.includes(xz)) continue;
        const n = nearestOnLine(g.x + g.dx * 30, g.z + g.dz * 30, xz);
        const ahead = (n.x - g.x) * g.dx + (n.z - g.z) * g.dz;
        if (ahead < 0.35 * Math.hypot(n.x - g.x, n.z - g.z) || Math.hypot(n.x - t.x, n.z - t.z) < sk.X + 80) continue;
        if (!best || n.d < best.d) best = n;
      }
      // a gate is only run out to a road that is close (a second way out of the grid to a road already there); a lane to a road a kilometre off
      // served nothing on the way and met it at whatever angle
      if (best && best.d < 400 && (best.x - g.x) * g.dx + (best.z - g.z) * g.dz > 65) {
        const lead = [g.x + g.dx * 40, g.z + g.dz * 40];
        const sq = squaredApproach(lead, best, [...worldRoads.map((w) => w.xz), ...roads.map((r) => r.xz)]);
        lanes.push({ name: `${g.street} (gravel)`, kind: 'dirt', half: LANE_HALF, xz: smoothRoad([[g.x, g.z], lead, ...sq], 14) });
        g.used = true;
      } else if (g.street !== sk.streets[0].name) {
        // nowhere to go: trim the arm back to the back street, so it ends at a junction
        const arm = sk.streets.find((s) => s.arm === sk.gates.indexOf(g));
        if (arm) { arm.xz = arm.xz.slice(0, 2); g.closed = true; }
      }
    }
    plans.push(placeLots(sk, lanes, roads, world, water));
    roads.push(...lanes);
  }
  for (const p of plans) roads.push(...p.streets, ...p.drives);
  return { roads, plans };
}

// ---------- lots ----------
function placeLots(sk: Skeleton, lanes: RuralRoadDef[], county: RuralRoadDef[], world: WorldLine[], water?: (x: number, z: number) => boolean): TownPlan {
  const t = sk.town, { W, u, r, K, L } = sk;
  const rnd = makeRng(Math.round(Math.abs(t.x * 31 + t.z * 17)) + 7);
  const lots: TownLot[] = [];
  const drives: RuralRoadDef[] = [];
  const streets: RuralRoadDef[] = sk.streets.map(({ name, kind, half, town, xz }) => ({ name, kind, half, town, xz }));
  // ── the 1990s: a cul-de-sac court off the back street on whichever side has room (no road, rail or water across it), the last growth ──
  const near0 = world.filter((w) => distToLine(t.x, t.z, w.xz) < 600);
  let court: RuralRoadDef | null = null, courtSgn = 0;
  for (const [sgn, a0] of [[1, 0], [-1, 0], [1, -K / 2], [1, K / 2], [-1, -K / 2], [-1, K / 2]]) {
    const len = 105, path = [W(a0, sgn * BACK_OFF), W(a0, sgn * (BACK_OFF + len * 0.5)), W(a0, sgn * (BACK_OFF + len))];
    const room = (p: number[]): boolean => !(water && water(p[0], p[1]))
      && !near0.some((w) => distToLine(p[0], p[1], w.xz) < w.half + (w.kind === 'rail' ? RAIL_CLEAR : ROAD_CLEAR) + 20)
      && ![...lanes, ...county].some((R) => distToLine(p[0], p[1], R.xz) < R.half + 24);
    const probe: number[][] = [];
    for (let k = 1; k <= 10; k++) for (const off of [-22, 0, 22]) probe.push(W(a0 + off, sgn * (BACK_OFF + 8 + (len + 10) * k / 10)));
    if (!probe.every(room)) continue;
    court = { name: `${t.name} ${t.court}`, kind: 'paved', half: BACK_HALF, town: true, xz: path, ends: ['', 'culdesac'], era: 1990 };
    courtSgn = sgn;
    break;
  }
  if (court) streets.push(court);
  const allRoads = [...streets, ...lanes, ...county];
  const near = world.filter((w) => w.xz.some((p) => Math.hypot(p[0] - t.x, p[1] - t.z) < 900) || distToLine(t.x, t.z, w.xz) < 400);
  // facing: the front of a lot looks toward local direction (fa, fc) in (along, across)
  const rotFacing = (fa: number, fc: number): number => Math.atan2(u[0] * fa + r[0] * fc, u[1] * fa + r[1] * fc);
  const wet = (L0: Rect): boolean => {
    if (!water) return false;
    const c = Math.cos(L0.rot), s = Math.sin(L0.rot);
    for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) {
      const x = (L0.hw + 8) * i / 2, z = (L0.hd + 8) * k / 2;
      if (water(L0.x + x * c + z * s, L0.z - x * s + z * c)) return true;
    }
    return false;
  };
  const clear = (L0: Rect, own: RuralRoadDef | null, drive?: number[][]): boolean => {
    if (wet(L0)) return false;
    for (const R of allRoads) {
      const d = lineToRect(R.xz, L0);
      if (d < R.half + (R === own ? 0.4 : 2.5)) return false;
    }
    for (const w of near) if (lineToRect(w.xz, L0) < w.half + (w.kind === 'rail' ? RAIL_CLEAR : ROAD_CLEAR)) return false;
    for (const o of lots) if (rectsOverlap(o, L0, LOT_GAP)) return false;
    for (const D of drives) if (lineToRect(D.xz, L0) < DRIVE_HALF + 0.8) return false;
    if (drive) {
      for (const o of lots) if (lineToRect(drive, o) < DRIVE_HALF + 0.8) return false;
      for (const w of near) if (distToLine(drive[1][0], drive[1][1], w.xz) < w.half + (w.kind === 'rail' ? RAIL_CLEAR : ROAD_CLEAR)) return false;
      for (const R of allRoads) if (R !== own && (distToLine(drive[0][0], drive[0][1], R.xz) < R.half + 4 || distToLine(drive[1][0], drive[1][1], R.xz) < R.half + 1)) return false;
    }
    return true;
  };
  const add = (lot: Omit<TownLot, 'town' | 'seed'>, own: RuralRoadDef | null): boolean => {
    if (!clear(lot, own, lot.drive)) return false;
    const full: TownLot = { ...lot, town: t.id, seed: Math.floor(rnd() * 1e9) };
    lots.push(full);
    if (lot.drive) drives.push({ name: `${lot.street} drive`, kind: 'drive', half: DRIVE_HALF, xz: lot.drive });
    return true;
  };
  const mainSt = streets[0];
  const crossArm = (i: number, sgn: number): RuralRoadDef => streets[1 + i * 2 + (sgn > 0 ? 1 : 0)];
  const back = (sgn: number): RuralRoadDef => streets[5 + (sgn > 0 ? 1 : 0)];

  // ── the civic green: church / town hall facing Main Street at the middle of the downtown, on the west (−across) side ──
  {
    const hd = 11.4, c = -(SHOP_FRONT + hd + 1.5);
    const [x, z] = W(0, c);
    add({ kind: 'civic', x, z, rot: rotFacing(0, 1), hw: 7.4, hd, street: mainSt.name, w: 13.5, d: 20, h: 8.4 }, mainSt);
  }
  // ── downtown storefronts: shoulder to shoulder on both sides of Main Street between the cross streets ──
  for (const side of [-1, 1]) {
    let a = -K + CROSS_HALF + 3.2;
    while (a < K - CROSS_HALF - 3.2) {
      const w = 12 + Math.floor(rnd() * 6), d = 11 + Math.floor(rnd() * 4), h = rnd() > 0.42 ? 10 : 6.2;
      const ac = a + w / 2;
      if (ac + w / 2 > K - CROSS_HALF - 3.2) break;
      const hd = d / 2 + 0.3, hw = w / 2 + 0.3;
      const [x, z] = W(ac, side * (SHOP_FRONT + hd));
      if (add({ kind: 'shop', x, z, rot: rotFacing(0, -side), hw, hd, street: mainSt.name, w, d, h }, mainSt)) a += w + 0.6;
      else a += 2;                                                         // the civic green or a world road: step past it
    }
  }
  // ── a home: front yard to `street`, driveway beside it ──
  const home = (street: RuralRoadDef, at: [number, number], fa: number, fc: number, sideA: number, sideC: number, kindStreet = street): boolean => {
    const w = 9.5 + rnd() * 3.5, d = 8 + rnd() * 3, h = 4.4 + rnd() * 1.6;
    const hw = w / 2 + 0.6, hd = d / 2 + 2.6;                             // the porch steps out 2.3 m in front
    const walkOut = street.half + 0.2 + (street.half >= 4.6 ? 1.4 : 2.2) + 1.5;
    const front = walkOut + HOME_SETBACK;
    // at: (along, across) on the street's centre line; (fa, fc): unit toward the house; (sideA, sideC): unit along the street
    const ca = at[0] + fa * (front + hd), cc = at[1] + fc * (front + hd);
    const [x, z] = W(ca, cc);
    // driveway: from the street's edge, past the house's side, to a parking pad level with the front of the house
    const off = hw + DRIVE_HALF + 0.9;
    const d0 = W(at[0] + fa * (street.half + 0.15) + sideA * off, at[1] + fc * (street.half + 0.15) + sideC * off);
    const d1 = W(at[0] + fa * (front + hd * 0.9) + sideA * off, at[1] + fc * (front + hd * 0.9) + sideC * off);
    return add({ kind: 'home', x, z, rot: rotFacing(-fa, -fc), hw, hd, street: kindStreet.name, drive: [d0, d1], w, d, h }, street);
  };
  // ── service lots: the water tower behind the church, the elevator / sawmill at the north end ──
  {
    const bk = back(-1), hd = 6, c = -(BACK_OFF - bk.half - 3.4 - hd);
    const [x, z] = W(0, c);
    const off = -(6 + DRIVE_HALF + 0.9), d0 = W(off, -(BACK_OFF - bk.half - 0.15)), d1 = W(off, c + hd * 0.4);
    add({ kind: 'tower', x, z, rot: rotFacing(0, -1), hw: 6, hd, street: bk.name, drive: [d0, d1], w: 11, d: 11, h: 32 }, bk);
  }
  // the elevator / sawmill: on a cross street past the edge of the downtown, the first corner where it fits
  for (const [i, sgn] of [[1, -1], [1, 1], [0, -1], [0, 1]] as const) {
    const arm = crossArm(i, sgn), hw = 15, hd = 15, end = i ? 1 : -1;
    if (arm.xz.length < 3) continue;
    const ca = end * (K + arm.half + 6 + hd), cc = sgn * (sk.X - 4 - hw);
    const [x, z] = W(ca, cc);
    const d0 = W(end * (K + arm.half + 0.15), cc - sgn * 4), d1 = W(end * (K + arm.half + 7), cc - sgn * 4);
    if (add({ kind: 'mill', x, z, rot: rotFacing(-end, 0), hw, hd, street: arm.name, drive: [d0, d1], w: 28, d: 28, h: 24 }, arm)) break;
  }
  // ── a Main Street end no road leaves from: the town hall closes the view down the street (or, if it cannot stand there, the street stops at the cross street) ──
  for (const gi of [0, 1]) {
    if (sk.gates[gi].used) continue;
    const end = gi ? 1 : -1, hw = 9, hd = 9.5;
    const [x, z] = W(end * (L / 2 + 6 + hd), 0);
    if (add({ kind: 'hall', x, z, rot: rotFacing(-end, 0), hw, hd, street: mainSt.name, w: 16, d: 15, h: 9 }, mainSt)) continue;
    const a = end * K, p = W(a, 0);
    const al = (q: number[]): number => (q[0] - t.x) * u[0] + (q[1] - t.z) * u[1];
    mainSt.xz = end < 0 ? [p, ...mainSt.xz.filter((q) => al(q) > a + 0.5)] : [...mainSt.xz.filter((q) => al(q) < a - 0.5), p];
  }
  // ── homes on the outer ends of Main Street (past the cross streets) ──
  for (const end of [-1, 1]) for (const side of [-1, 1]) {
    for (let a = K + CROSS_HALF + 9; a < L / 2 - 6; a += 22) home(mainSt, [end * a, 0], 0, side, end, 0);
  }
  // ── homes on both sides of the back streets ──
  for (const sgn of [-1, 1]) {
    const bk = back(sgn);
    for (const facing of [-1, 1]) {                                        // −1: the house stands toward Main Street, +1: beyond the back street
      for (let a = -K + 16; a <= K - 16; a += 21) home(bk, [a, sgn * BACK_OFF], 0, sgn * facing, 1, 0);
    }
  }
  // ── the court's homes: both sides down to the turning bulb ──
  if (court) {
    const sgn = courtSgn, len = 105;
    const ca = (court.xz[0][0] - t.x) * u[0] + (court.xz[0][1] - t.z) * u[1];
    for (let c = 20; c <= len - 14; c += 21) for (const fa of [-1, 1]) home(court, [ca, sgn * (BACK_OFF + c)], fa, 0, 0, sgn);
  }
  // ── homes on the cross streets past the back streets ──
  for (const i of [0, 1]) for (const sgn of [-1, 1]) {
    const arm = crossArm(i, sgn);
    if (arm.xz.length < 3) continue;                                       // trimmed
    for (const fa of [-1, 1]) home(arm, [i ? K : -K, sgn * (BACK_OFF + 16)], fa, 0, 0, sgn);
  }

  // ── Main Street lamps: on the tree lawn, clear of the junctions and the driveways ──
  const lamps: [number, number][] = [];
  for (const side of [-1, 1]) for (let a = -L / 2 + 8; a <= L / 2 - 8; a += 30) {
    if (Math.abs(Math.abs(a) - K) < CROSS_HALF + 6) continue;
    const p = W(a, side * 6.0);
    if (drives.some((D) => Math.hypot(D.xz[0][0] - p[0], D.xz[0][1] - p[1]) < 5)) continue;
    if (distToLine(p[0], p[1], mainSt.xz) > 7) continue;                   // Main Street was shortened here
    if (near.some((w) => distToLine(p[0], p[1], w.xz) < w.half + 3)) continue;
    lamps.push(p);
  }
  const pad = { x: t.x, z: t.z, w: 2 * (sk.X + 14), d: L + 76, rot: t.yaw };
  return { town: t, streets, drives, lanes, lots, gates: sk.gates, lamps, pad };
}

/**
 * The world the towns must fit: every road already in the country network (half widths as countryScenes draws them; driveways left out), and the
 * user map's rail lines (double track wider) and stations (a platform reaches about 60 m either side of the stop).
 */
export function worldLinesFrom(
  roads: { kind: string; xz: number[][]; half?: number }[],
  userMap?: { features: { type: string; kind?: string; pts?: number[][] }[] } | null,
): WorldLine[] {
  const out: WorldLine[] = [];
  for (const r of roads) if (r.kind !== 'drive' && r.xz.length >= 2) out.push({ xz: r.xz, half: r.half ?? (r.kind === 'paved' ? 3.6 : 2.6), kind: 'road' });
  for (const f of userMap?.features ?? []) {
    if (!f.pts?.length) continue;
    if (f.type === 'rail' && f.pts.length >= 2) out.push({ xz: f.pts, half: f.kind === 'double' ? 6 : 4, kind: 'rail' });
    if (f.type === 'station') out.push({ xz: [f.pts[0]], half: f.kind === 'halt' ? 30 : 60, kind: 'rail' });
  }
  return out;
}

let cached: { key: string; net: RuralNetwork } | null = null;
/** the network for this world, computed once (the road network and the town builder share it) */
export function ruralNetwork(world: WorldLine[] = [], water?: (x: number, z: number) => boolean): RuralNetwork {
  const key = `${world.length}:${world.reduce((s, w) => s + w.xz.length, 0)}:${water ? 1 : 0}`;
  if (!cached || cached.key !== key) cached = { key, net: planRuralNetwork(world, water) };
  return cached.net;
}
/** the plan last computed (for the town builder, which runs after the roads) */
export function lastRuralNetwork(): RuralNetwork { return cached?.net ?? ruralNetwork([]); }

/** within `margin` metres of a rural town's graded pad (its street grid and lots): farms, fences and wild scatter stay out */
export function nearRuralTown(x: number, z: number, margin = 0): boolean {
  for (const t of RURAL_TOWNS) {
    const dx = x - t.x, dz = z - t.z;
    const a = Math.abs(dx * Math.cos(t.yaw) - dz * Math.sin(t.yaw)), b = Math.abs(dx * Math.sin(t.yaw) + dz * Math.cos(t.yaw));
    if (a < BACK_OFF + ARM + 14 + margin && b < t.mainLen / 2 + 38 + margin) return true;
  }
  return false;
}

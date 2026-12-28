// Lumina's race courses (2026-12-22, Kenne picked both from the route sketch): street circuits laid on Lumina's own streets
// (tools/plan_lumina_roads.py -> region/lumina_roads.json) and on the Lumina Bay Bridge's upper deck. They lay no road of their own:
// the streets and the deck are the surface. A course adds its line (with the streets' design heights), concrete barriers either side
// (red and white on the outside of the corners), a chequered start line and the grid boxes, all race-day only (event group).
//
//   Lumina Night Street Circuit  ~4.9 km  the CBD grid, anticlockwise from the Esplanade seawall: Southgate, Jade, Lumen, Skyline, Harbour, Lantern, Pearl
//   Lumina Bay Bridge Loop       ~8.5 km  Bayfront Drive west, south over the bridge (upper deck), the Corniche round Port Lumen, the Esplanade north
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ScenicRoad } from '../scenicRoads';
import { smoothClosedPath } from '../circuitSmooth';
import { buildJerseyBarrierRibbon, concreteBarrierMaterial } from '../industrialCircuit';
import { bridgeDeckLanes } from './bridge';
import { BRIDGE } from './plan';

export const LUMINA_STREET = 'lumina_night_street_circuit';
export const LUMINA_BRIDGE = 'lumina_bay_bridge_loop';
export const LUMINA_COURSES = [LUMINA_STREET, LUMINA_BRIDGE];

/** the course's barrier face (how far from the line any point of a car may get) off the bridge: the street courses' own */
const FACE = 6.45;
/** on the bridge deck the parapets are the wall: 5.5 m from the lane's centre, so a car's corner stops just inside them */
const DECK_FACE = 5.2;
/** the barrier blocks stand this far past the face (their inner face 0.15 m past it, 0.62 m thick) */
const BLOCK = 0.45;

/** a course given as its own line (region/district_roads.json, region/track_roads.json): [x, z, height] per point in driving order */
export interface RawCourse { id: string; name: string; kind?: 'street' | 'track'; radius: number; half?: number; face?: number; xz: number[][]; start: number[]; corners: (string | number)[][]; gates?: number[][] }

export interface LuminaCourse {
  id: string; name: string;
  /** 'track': a permanent circuit (barriers, kerbs and start line always there); 'street': closed public streets, dressed on race day only */
  kind: 'street' | 'track';
  /** where a permanent track's barrier opens on to its paddock road: [x, z, radius] (closed by a gate while it races) */
  gates: number[][];
  /** the line (closed; xz[0] is the start/finish line, xz[4] ahead of it), every ~6 m */
  xz: number[][];
  /** the surface height under each point (the street's design height, the upper deck's) */
  ys: number[];
  /** how far from the line a car may get at each point */
  face: number[];
  /** 1 where the point is on the bridge deck (no barrier drawn: the deck's parapets) */
  deck: Uint8Array;
  /** the narrowest half width the AI and the racing line should use */
  half: number;
  length: number;
  corners: { i: number; name: string }[];
}

type Leg = { road: string; from: [number, number]; to: [number, number] } | { bridge: 'upper' };

const BRIDGE_N: [number, number] = [-7250, 5130], BRIDGE_S: [number, number] = [-6350, 7440];
const ESP_NORTH: [number, number] = [-4719, 5647];          // where the Esplanade leaves Bayfront Drive
const ESP_SOUTH: [number, number] = [-5280, 7150];          // where the Corniche leaves the Esplanade

const DEFS: { id: string; name: string; legs: Leg[]; start: [number, number]; radius: number; corners: [string, number, number][] }[] = [
  {
    id: LUMINA_STREET, name: 'Lumina Night Street Circuit', radius: 14,
    // anticlockwise on the map (north up): south along the seawall, east on Southgate, a jog north up Jade and east on Lumen, north on Skyline,
    // west on Harbour, a short drop down Lantern and west on Pearl back to the seawall
    legs: [
      { road: 'Lumina Esplanade', from: [-4782, 6130], to: [-4990, 6979] },
      { road: 'Southgate Street', from: [-4990, 6979], to: [-4050, 6995] },
      { road: 'Jade Avenue', from: [-4050, 6995], to: [-4050, 6430] },
      { road: 'Lumen Street', from: [-4050, 6430], to: [-3650, 6430] },
      { road: 'Skyline Avenue', from: [-3650, 6430], to: [-3650, 5820] },
      { road: 'Harbour Street', from: [-3650, 5820], to: [-4450, 5820] },
      { road: 'Lantern Avenue', from: [-4450, 5820], to: [-4450, 6130] },
      { road: 'Pearl Street', from: [-4450, 6130], to: [-4782, 6130] },
    ],
    start: [-4800, 6420],                                     // on the seawall straight, 290 m before Seawall Bend
    corners: [['Southgate Hook', -4990, 6975], ['Jade Turn', -4050, 6995], ['Lumen Left', -4050, 6430], ['Skyline Corner', -3650, 6430], ['Harbour Turn', -3650, 5820],
      ['Lantern Drop', -4450, 5820], ['Pearl Return', -4450, 6130], ['Seawall Kink', -4782, 6130]],
  },
  {
    id: LUMINA_BRIDGE, name: 'Lumina Bay Bridge Loop', radius: 24,
    // west along Bayfront Drive past the beach, south over the bridge on its upper deck, east on the Corniche round Port Lumen, north up the Esplanade
    legs: [
      { road: 'Bayfront Drive', from: ESP_NORTH, to: BRIDGE_N },
      { bridge: 'upper' },
      { road: 'Corniche Lumen', from: BRIDGE_S, to: ESP_SOUTH },
      { road: 'Lumina Esplanade', from: ESP_SOUTH, to: ESP_NORTH },
    ],
    start: [-5650, 5345],                                    // Bayfront Drive by the beach, 900 m before the bridge
    corners: [['Halcyon Turn', -7250, 5130], ['Mont Lumen Turn', -6350, 7440], ['Basin Hairpin', -5340, 7465], ['Port Lumen Bend', -5280, 7150], ['Bayfront Corner', -4719, 5650]],
  },
];

/** the part of a road's line between the points nearest `from` and `to` (either way along it), with its design heights: [x, z, y] */
function roadPart(r: ScenicRoad, from: [number, number], to: [number, number]): [number, number, number][] {
  const P = r.xz, n = P.length;
  // nearest point on the polyline as a fractional index
  const param = (q: [number, number]): number => {
    let best = 1e18, bt = 0;
    for (let i = 0; i < n - 1; i++) {
      const ax = P[i][0], az = P[i][1], ex = P[i + 1][0] - ax, ez = P[i + 1][1] - az, L2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((q[0] - ax) * ex + (q[1] - az) * ez) / L2)), d = (ax + ex * t - q[0]) ** 2 + (az + ez * t - q[1]) ** 2;
      if (d < best) { best = d; bt = i + t; }
    }
    return bt;
  };
  const at = (u: number): [number, number, number] => {
    const i = Math.min(n - 2, Math.floor(u)), t = u - i;
    return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t, r.y[i] + (r.y[i + 1] - r.y[i]) * t];
  };
  const a = param(from), b = param(to), out: [number, number, number][] = [at(a)];
  if (a <= b) { for (let i = Math.floor(a) + 1; i < b; i++) out.push([P[i][0], P[i][1], r.y[i]]); }
  else { for (let i = Math.ceil(a) - 1; i > b; i--) out.push([P[i][0], P[i][1], r.y[i]]); }
  out.push(at(b));
  return out;
}

/** Douglas-Peucker on [x, z, y] (y counted 8x so the profile keeps within a few cm): long straight runs between the corners' vertices, so the corner rounding gets its full radius */
function simplify(pts: [number, number, number][], tol: number): [number, number, number][] {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!; let worst = 0, wi = -1;
    const A = pts[a], B = pts[b], ex = B[0] - A[0], ez = B[1] - A[1], ey = (B[2] - A[2]) * 8, L2 = ex * ex + ez * ez + ey * ey || 1;
    for (let i = a + 1; i < b; i++) {
      const p = pts[i], t = Math.max(0, Math.min(1, ((p[0] - A[0]) * ex + (p[1] - A[1]) * ez + (p[2] - A[2]) * 8 * ey) / L2));
      const d = Math.hypot(A[0] + ex * t - p[0], A[1] + ez * t - p[1], A[2] * 8 + ey * t - p[2] * 8);
      if (d > worst) { worst = d; wi = i; }
    }
    if (wi >= 0 && worst > tol) { keep[wi] = 1; stack.push([a, wi], [wi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** both Lumina courses' lines, from the Lumina roads as loaded (pure: no meshes) */
export function luminaCourseLines(roads: ScenicRoad[], extra: RawCourse[] = []): LuminaCourse[] {
  const byName = new Map(roads.map((r) => [r.name, r]));
  const lanes = bridgeDeckLanes();
  const out: LuminaCourse[] = [];
  const defs: (typeof DEFS[number] & { raw?: RawCourse })[] = [...DEFS, ...extra.map((c) => ({ id: c.id, name: c.name, legs: [], start: [c.start[0], c.start[1]] as [number, number], radius: c.radius, corners: c.corners as [string, number, number][], raw: c }))];
  for (const D of defs) {
    const track = D.raw?.kind === 'track';
    let raw: [number, number, number][] = (D.raw?.xz ?? []).map((q) => [q[0], q[1], q[2]]);
    let ok = true; const divided: [number, number][] = [];
    for (const [li, leg] of D.legs.entries()) {
      let part: [number, number, number][];
      if ('bridge' in leg) part = lanes.upper.map((q) => [q[0], q[2], q[1]] as [number, number, number]);
      else { const r = byName.get(leg.road); if (!r) { ok = false; break; } part = roadPart(r, leg.from, leg.to);
        // beside the bridge the road is a dual carriageway (bridgeApproach.ts): the course keeps to its own side of the median, and eases back to the middle past it
        const next = D.legs[li + 1], prev = D.legs[li - 1], toBridge = !!next && 'bridge' in next, fromBridge = !!prev && 'bridge' in prev;
        if (toBridge || fromBridge) {
          const M = toBridge ? BRIDGE.medianN : BRIDGE.medianS, src = toBridge ? part.slice().reverse() : part, moved: [number, number, number][] = []; let s = 0;
          src.forEach((q, i) => {
            if (i) s += Math.hypot(q[0] - src[i - 1][0], q[1] - src[i - 1][1]);
            const a = src[Math.max(0, i - 1)], b = src[Math.min(src.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = Math.max(0, Math.min(1, (s - M - 10) / 110)), k = lanes.half * (1 - t * t * (3 - 2 * t)) * (toBridge ? -1 : 1);
            moved.push([q[0] - (b[1] - a[1]) / l * k, q[1] + (b[0] - a[0]) / l * k, q[2]]); if (s < M + 14) divided.push([moved[i][0], moved[i][1]]);
          });
          part = toBridge ? moved.reverse() : moved;
        } }
      for (const q of part) { const l = raw[raw.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > 1.5) raw.push(q); }
    }
    if (!ok || raw.length < 10) continue;
    if (Math.hypot(raw[0][0] - raw[raw.length - 1][0], raw[0][1] - raw[raw.length - 1][1]) < 1.5) raw.pop();
    // where two legs meet, one road's end can run a few metres past the other's line (Jade Avenue ends 5 m short of Southgate Street; Bayfront
    // Drive runs on 19 m past the Esplanade's mouth): drop every point the line doubles back from, so no corner gets an out-and-back spur
    for (let again = !track; again;) {
      again = false;
      for (let i = 0; i < raw.length && raw.length > 4; i++) {
        const a = raw[(i - 1 + raw.length) % raw.length], b = raw[i], c2 = raw[(i + 1) % raw.length];
        if ((b[0] - a[0]) * (c2[0] - b[0]) + (b[1] - a[1]) * (c2[1] - b[1]) < 0) { raw.splice(i, 1); again = true; break; }
      }
    }
    // the bridge leg keeps its own points (its ramps and splay are curves already); the streets are simplified to their corners
    if (!track) raw = simplify(raw, 0.25);                   // (a permanent track's line is the designed one, already smooth)
    // a corner left as a cluster of short pieces (each leg's end projected onto its own road) is collapsed to one vertex where the legs' lines meet,
    // so the rounding gets its full radius (it can only use half of each piece next to a vertex)
    for (let again = !track; again && raw.length > 6;) {
      again = false;
      let si = -1, sl = 12;
      for (let i = 0; i < raw.length; i++) { const a = raw[i], b = raw[(i + 1) % raw.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < sl) { sl = l; si = i; } }
      if (si < 0) break;
      const m = raw.length, p0 = raw[(si - 1 + m) % m], a = raw[si], b = raw[(si + 1) % m], p1 = raw[(si + 2) % m];
      const d1x = a[0] - p0[0], d1z = a[1] - p0[1], d2x = p1[0] - b[0], d2z = p1[1] - b[1], den = d1x * d2z - d1z * d2x;
      let q: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      if (Math.abs(den) > 1e-6) {
        const t = ((b[0] - p0[0]) * d2z - (b[1] - p0[1]) * d2x) / den, x = p0[0] + d1x * t, z = p0[1] + d1z * t;
        if (Math.hypot(x - q[0], z - q[1]) < 15) q = [x, z, q[2]];
      }
      raw.splice(si, 1, q); raw.splice((si + 1) % raw.length, 1); again = true;
    }
    const sm = track ? { xz: raw.map((q) => [q[0], q[1]]), y: raw.map((q) => q[2]) } : smoothClosedPath(raw.map((q) => [q[0], q[1]]), raw.map((q) => q[2]), D.radius, 6);
    let xz = sm.xz, ys = sm.y ?? xz.map(() => 0);
    // start the loop at the start/finish line
    let si = 0, sd = 1e18; xz.forEach((q, i) => { const d = (q[0] - D.start[0]) ** 2 + (q[1] - D.start[1]) ** 2; if (d < sd) { sd = d; si = i; } });
    xz = [...xz.slice(si), ...xz.slice(0, si)]; ys = [...ys.slice(si), ...ys.slice(0, si)];
    const n = xz.length;
    // on the deck: within 2.5 m of the upper lane (and up off the ground: the lane's last metres lie on the landing benches beside the street)
    const deck = new Uint8Array(n);
    for (let i = 0; i < n; i++) for (const q of lanes.upper) if (Math.abs(q[0] - xz[i][0]) < 2.5 && Math.abs(q[2] - xz[i][1]) < 2.5 && Math.hypot(q[0] - xz[i][0], q[2] - xz[i][1]) < 2.5) { deck[i] = 1; break; }
    // the face eases from the street's to the deck's over 40 m either side of the deck
    const face: number[] = [];
    for (let i = 0; i < n; i++) {
      let dd = 1e9; for (let k = -8; k <= 8; k++) if (deck[(i + k + n) % n]) dd = Math.min(dd, Math.abs(k) * 6);
      if (dd > 0 && divided.some((q) => Math.abs(q[0] - xz[i][0]) < 5 && Math.abs(q[1] - xz[i][1]) < 5)) dd = 0;
      face.push(deck[i] || dd === 0 ? DECK_FACE : D.raw?.face ? D.raw.face : dd > 40 ? FACE : DECK_FACE + (FACE - DECK_FACE) * (dd / 40));
    }
    let length = 0; for (let i = 0; i < n; i++) length += Math.hypot(xz[(i + 1) % n][0] - xz[i][0], xz[(i + 1) % n][1] - xz[i][1]);
    // the corners: where the heading turns by more than 25 degrees over 36 m, named in the order the lap meets them
    const head = (i: number): number => { const a = xz[(i - 3 + n) % n], b = xz[(i + 3) % n]; return Math.atan2(b[1] - a[1], b[0] - a[0]); };
    const corners: { i: number; name: string }[] = [];
    for (let i = 0; i < n; i++) {
      let d = head(i + 3) - head(i - 3); d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 0.3) continue;
      const last = corners[corners.length - 1];
      if (last && i - last.i < 10) continue;
      corners.push({ i, name: '' });
    }
    corners.forEach((c, k) => { c.name = `Turn ${k + 1}`; });
    for (const [name, x, z] of D.corners) { let b = -1, bd = 150; corners.forEach((c, k) => { const d = Math.hypot(xz[c.i][0] - x, xz[c.i][1] - z); if (d < bd && c.name.startsWith('Turn ')) { bd = d; b = k; } }); if (b >= 0) corners[b].name = name; }     // a name belongs to one corner: the nearest
    out.push({ id: D.id, name: D.name, xz: xz.map((q) => [+q[0].toFixed(2), +q[1].toFixed(2)]), ys, face, deck, half: D.raw?.half ?? (D.id === LUMINA_BRIDGE ? DECK_FACE - 0.4 : 6.2), length, corners, kind: track ? 'track' : 'street', gates: D.raw?.gates ?? [] });
  }
  return out;
}

export interface LuminaCourseBuild { id: string; group: THREE.Group; event: THREE.Group }

/** a course's race-day dressing: barriers (red and white on the outside of the corners), the chequered start line and the grid boxes */
export function buildLuminaCourse(c: LuminaCourse, o: { ground?: (x: number, z: number) => number; pitOpening?: (x: number, z: number) => boolean; otherCourse?: (x: number, z: number) => boolean } = {}): LuminaCourseBuild {
  const P = c.xz, n = P.length;
  const group = new THREE.Group(); group.name = 'lumina-course-' + c.id;
  const event = new THREE.Group(); event.name = 'race-equipment'; event.visible = false; group.add(event);
  const track = c.kind === 'track', fixed = new THREE.Group(); fixed.name = 'track-equipment'; if (track) group.add(fixed);   // a permanent track's walls and marks stay up
  const gateRuns: [number, number, number][][] = [];
  const tan = (i: number): { tx: number; tz: number } => { const a = P[(i - 1 + n) % n], b = P[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return { tx: dx / l, tz: dz / l }; };
  // where the course passes close to itself, one leg's barrier would stand on the other's road: none within its face of another part of the line
  const CELL = 12, hash = new Map<number, number[]>();
  P.forEach((p, i) => { const k = Math.floor(p[0] / CELL) * 100003 + Math.floor(p[1] / CELL); (hash.get(k) ?? hash.set(k, []).get(k)!).push(i); });
  const inRoad = (x: number, z: number, i: number): boolean => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of hash.get((cx + a) * 100003 + cz + b) ?? []) {
      const di = Math.min(Math.abs(j - i), n - Math.abs(j - i)); if (di < 4) continue;
      if (Math.hypot(P[j][0] - x, P[j][1] - z) < c.face[j] + 0.3) return true;
    }
    return false;
  };
  // on the inside of a corner tighter than the road is wide the offset line loops back into the corner: only what keeps its full distance from the line stands
  const folds = (x: number, z: number, i: number, off: number): boolean => {
    for (let k = -5; k < 5; k++) {
      const a = P[(i + k + n) % n], b = P[(i + k + 1 + n) % n], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < off - 0.35) return true;
    }
    return false;
  };
  const grey: [number, number, number][][] = [], red: [number, number, number][][] = [];
  for (const side of [-1, 1]) {
    let cur: [number, number, number][] = [], curRed = false;
    const flush = (): void => { if (cur.length >= 2) (curRed ? red : grey).push(cur); cur = []; };
    for (let k = 0; k <= n; k++) {
      const i = k % n, { tx, tz } = tan(i), nx = -tz, nz = tx, off = c.face[i] + BLOCK;
      const x = P[i][0] + nx * side * off, z = P[i][1] + nz * side * off;
      const y0 = track && o.ground ? Math.max(o.ground(x, z), c.ys[i] - 1.2) - 0.02 : c.ys[i] + 0.14;
      if (c.gates.some((g) => Math.hypot(g[0] - x, g[1] - z) < g[2])) { flush(); const g = gateRuns[gateRuns.length - 1], l = g?.[g.length - 1]; if (l && Math.hypot(l[0] - x, l[2] - z) < 12) g.push([x, y0, z]); else gateRuns.push([[x, y0, z]]); continue; }
      if (track && o.ground && o.ground(x, z) < c.ys[i] - 1.6) { flush(); continue; }                // beside a viaduct or a high bank: the guardrail at the road's edge is the wall (scenicRoads.ts)
      if (c.deck[i] || o.pitOpening?.(x, z) || inRoad(x, z, i) || folds(x, z, i, off - Math.max(0, off - Math.min(c.face[(i + 5) % n], c.face[(i - 5 + n) % n]) - BLOCK)) || o.otherCourse?.(x, z)) { flush(); continue; }
      const a = tan((i - 2 + n) % n), b = tan((i + 2) % n), turn = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);
      const isRed = Math.abs(turn) > 0.18 && (turn > 0 ? -1 : 1) === side;
      const p: [number, number, number] = [x, y0, z];
      if (cur.length) {
        const q = cur[cur.length - 1], d = Math.hypot(p[0] - q[0], p[2] - q[2]);
        if (d > 0.2 && ((p[0] - q[0]) * tx + (p[2] - q[2]) * tz) / d < 0.25) flush();     // folds back on itself on the inside of a tight corner
      }
      if (cur.length && isRed !== curRed) { cur.push(p); flush(); }
      curRed = isRed; cur.push(p);
    }
    flush();
  }
  const gw = buildJerseyBarrierRibbon(grey, concreteBarrierMaterial('grey'), 'lumina-jersey-grey');
  const rw = buildJerseyBarrierRibbon(red, concreteBarrierMaterial('red'), 'lumina-jersey-red');
  const kit = track ? fixed : event;
  if (gw) kit.add(gw); if (rw) kit.add(rw);
  { const g = buildJerseyBarrierRibbon(gateRuns.filter((r) => r.length > 1), concreteBarrierMaterial('hazard'), 'track-gate'); if (g) event.add(g); }
  // painted marks, just over the street (the streets' ribbons sit 0.18 m over their design height)
  const paint = (hex: number): THREE.Material => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const white = paint(0xf2f2f2), black = paint(0x111111);
  const marks = new Map<THREE.Material, THREE.BufferGeometry[]>();             // one mesh a colour: sixty single quads a course were 60 draws each, from anywhere on the map
  const quad = (x: number, y: number, z: number, w: number, l: number, yaw: number, m: THREE.Material): void => {
    const q = new THREE.Mesh(new THREE.PlaneGeometry(w, l), m); q.rotation.order = 'YXZ'; q.rotation.y = yaw; q.rotation.x = -Math.PI / 2; q.position.set(x, y, z); q.updateMatrix();
    (marks.get(m) ?? marks.set(m, []).get(m)!).push(q.geometry.applyMatrix4(q.matrix));
  };
  {
    // the start line: a chequered band across the road at the first point
    const { tx, tz } = tan(0), nx = -tz, nz = tx, yaw = Math.atan2(tx, tz), W = Math.min(track ? c.half * 2 + 0.4 : 12, c.face[0] * 2 - 0.6), cells = 12;
    for (let k = 0; k < cells; k++) for (let r = 0; r < 2; r++) {
      const off = -W / 2 + (k + 0.5) * (W / cells), al = (r - 0.5) * 0.6;
      quad(P[0][0] + nx * off + tx * al, c.ys[0] + 0.21, P[0][1] + nz * off + tz * al, W / cells, 0.6, yaw, (k + r) % 2 ? black : white);
    }
    // the grid: twelve boxes behind the line, two by two, 8 m apart, staggered (a white bar and two short side marks each)
    let s = 0, i = 0;
    for (let slot = 0; slot < 12; slot++) {
      const back = 8 + slot * 8;
      while (s < back && i < n - 1) { const a = P[(n - i) % n], b = P[(n - i - 1) % n]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); i++; }
      const j = (n - i) % n, t = tan(j), gx = -t.tz, gz = t.tx, side = slot % 2 ? -1 : 1, lat = side * 2.6, yy = c.ys[j] + 0.21, yaw2 = Math.atan2(t.tx, t.tz);
      const cx = P[j][0] + gx * lat, cz = P[j][1] + gz * lat;
      quad(cx, yy, cz, 2.6, 0.18, yaw2, white);
      for (const e of [-1.3, 1.3]) quad(cx + gx * e - t.tx * 0.8, yy, cz + gz * e - t.tz * 0.8, 0.14, 1.6, yaw2, white);
    }
  }
  for (const [m, l] of marks) { const q = new THREE.Mesh(mergeGeometries(l), m); q.name = 'course-marks'; kit.add(q); }
  group.traverse((q) => { q.userData.noCull = true; });
  return { id: c.id, group, event };
}

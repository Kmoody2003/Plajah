// The rest of the standard parts library: fixings, bearings, motion, framing, seals and lab items, all generated here.
// Every size below is a published dimension with its source beside it. A part without a source is left out.
// Each part also says where other parts can meet it: named connection points, used by assemblies (services/cad/asm).
//
// A connection point looks outwards: its z axis points away from the part. Two points that meet face each other, so
// the underside of a screw head (z down the shank) sits on the face around a hole (z out of the plate).
//
// Millimetres, z up. Threads are drawn at their nominal diameter, as in the rest of the library.

import { type P2, type Solid, axesToX, circlePts, extrude, lathe, merge, regularPolygon, translate } from './geometry';
import type { MechPart } from './parts';

export type V3 = [number, number, number];
export type PointKind = 'hole' | 'shaft' | 'face';
export interface PartPoint { id: string; name: string; kind: PointKind; p: V3; z: V3; /** Which way "round" starts, across z. */ x?: V3; /** Diameter there, mm. */ d?: number }
export type Params = Record<string, number | string>;
/** Weights of what parts are made of, kg/m3. Typical data-sheet values. */
export const MATERIALS: Array<{ id: string; name: string; rho: number }> = [
  { id: 'steel', name: 'Steel', rho: 7850 }, { id: 'stainless', name: 'Stainless steel', rho: 8000 }, { id: 'aluminium', name: 'Aluminium', rho: 2700 }, { id: 'brass', name: 'Brass', rho: 8500 },
  { id: 'pla', name: 'Printed PLA', rho: 1240 }, { id: 'petg', name: 'Printed PETG', rho: 1270 }, { id: 'nylon', name: 'Nylon', rho: 1140 }, { id: 'acrylic', name: 'Acrylic', rho: 1190 },
  { id: 'polypropylene', name: 'Polypropylene', rho: 905 }, { id: 'nitrile', name: 'Nitrile rubber', rho: 1200 }, { id: 'glass', name: 'Glass', rho: 2500 }, { id: 'quartz', name: 'Quartz glass', rho: 2200 }, { id: 'plywood', name: 'Plywood', rho: 600 },
];
export const rhoOf = (id?: string) => MATERIALS.find(m => m.id === id)?.rho;

const num = (p: Params, k: string) => Number(p[k]);
const STEEL = '#b9bec7', ALU = '#c9ced6', BLACK = '#3a3d44', BRASS = '#c9a24a', GLASS = '#bfe3ee', RUBBER = '#2c2e33', PLASTIC = '#e9ecef';
const UP: V3 = [0, 0, 1], DOWN: V3 = [0, 0, -1];

// ── A skin over a chain of rings ────────────────────────────────────────────

const ringAt = (pts: P2[], z: number): V3[] => pts.map(([x, y]) => [x, y, z]);
const signedVolume = (s: Solid) => { let v = 0; const p = s.positions; for (let t = 0; t < s.indices.length; t += 3) { const [a, b, c] = [s.indices[t] * 3, s.indices[t + 1] * 3, s.indices[t + 2] * 3]; v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]); } return v / 6; };
/** Joins rings one after another round the z axis, so a hexagon can meet a circle with no gap. Open chains get end caps. */
export function skin(rings: V3[][], closed = false): Solid {
  const s: Solid = { positions: [], indices: [] }, base = rings.map(r => { const b = s.positions.length / 3; for (const p of r) s.positions.push(...p); return b; });
  const join = (i: number, j: number) => {
    const A = rings[i], B = rings[j], a0 = base[i], b0 = base[j], n = A.length, m = B.length;
    if (n === m) { for (let k = 0; k < n; k++) { const l = (k + 1) % n; s.indices.push(a0 + k, a0 + l, b0 + k, a0 + l, b0 + l, b0 + k); } return; }
    const ang = (p: V3) => Math.atan2(p[1], p[0]), turn = (d: number) => { d %= 2 * Math.PI; return d < 0 ? d + 2 * Math.PI : d; };
    let b = 0, near = Infinity; for (let k = 0; k < m; k++) { const d = Math.abs(((ang(B[k]) - ang(A[0]) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); if (d < near) { near = d; b = k; } }
    const start = ang(A[0]), first = ((ang(B[b]) - start + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; let i2 = 0, j2 = 0, ta = 0, tb = first;
    while (i2 < n || j2 < m) {
      const pa = a0 + i2 % n, pb = b0 + (b + j2) % m, na = i2 < n ? ta + turn(ang(A[(i2 + 1) % n]) - ang(A[i2 % n])) : Infinity, nb = j2 < m ? tb + turn(ang(B[(b + j2 + 1) % m]) - ang(B[(b + j2) % m])) : Infinity;
      if (na <= nb) { s.indices.push(pa, a0 + (i2 + 1) % n, pb); i2++; ta = na; } else { s.indices.push(pa, b0 + (b + j2 + 1) % m, pb); j2++; tb = nb; }
    }
  };
  for (let i = 0; i + 1 < rings.length; i++) join(i, i + 1);
  if (closed) join(rings.length - 1, 0);
  else for (const [i, flip] of [[0, true], [rings.length - 1, false]] as const) { const r = rings[i], c = s.positions.length / 3; s.positions.push(0, 1, 2); for (let d = 0; d < 3; d++) s.positions[c * 3 + d] = r.reduce((t, p) => t + p[d], 0) / r.length; for (let k = 0; k < r.length; k++) { const a = base[i] + k, b = base[i] + (k + 1) % r.length; if (flip) s.indices.push(c, b, a); else s.indices.push(c, a, b); } }
  if (signedVolume(s) < 0) for (let t = 0; t < s.indices.length; t += 3) { const k = s.indices[t + 1]; s.indices[t + 1] = s.indices[t + 2]; s.indices[t + 2] = k; }
  return s;
}
export const hexagon = (acrossFlats: number, start = Math.PI / 6) => regularPolygon(acrossFlats / Math.sqrt(3), 6, start);
const N = 48;
/** A round bar from z0 to z1 with small edges taken off. */
const bar = (r: number, z0: number, z1: number, e = Math.min(0.5, r * 0.15)): Solid => lathe([[0, z0], [r - e, z0], [r, z0 + e], [r, z1 - e], [r - e, z1], [0, z1]], N);
const pipe = (r0: number, r1: number, z0: number, z1: number, n = N): Solid => lathe([[r0, z0], [r1, z0], [r1, z1], [r0, z1]], n);
const box = (x: number, y: number): P2[] => [[-x / 2, -y / 2], [x / 2, -y / 2], [x / 2, y / 2], [-x / 2, y / 2]];

/** Screw with a round head and a hex key hole: shank from 0 to L, head on top. */
export function socketScrew(d: number, L: number, dk: number, k: number, s: number, t: number): Solid {
  const c = d * 0.1;
  return skin([ringAt(circlePts(d / 2 - c, N), 0), ringAt(circlePts(d / 2, N), c), ringAt(circlePts(d / 2, N), L), ringAt(circlePts(dk / 2, N), L), ringAt(circlePts(dk / 2, N), L + k), ringAt(hexagon(s), L + k), ringAt(hexagon(s), L + k - t)]);
}
export function hexScrew(d: number, L: number, s: number, k: number): Solid {
  const c = d * 0.1;
  return skin([ringAt(circlePts(d / 2 - c, N), 0), ringAt(circlePts(d / 2, N), c), ringAt(circlePts(d / 2, N), L), ringAt(hexagon(s), L), ringAt(hexagon(s), L + k)]);
}
export const hexNut = (d: number, s: number, m: number): Solid => skin([ringAt(circlePts(d / 2, N), 0), ringAt(hexagon(s), 0), ringAt(hexagon(s), m), ringAt(circlePts(d / 2, N), m)], true);

// ── Where parts meet ────────────────────────────────────────────────────────

export const through = (id: string, name: string, d: number, z0: number, z1: number, at: P2 = [0, 0]): PartPoint[] => [
  { id: `${id}-top`, name: `${name}, top`, kind: 'hole', p: [at[0], at[1], z1], z: UP, d }, { id: `${id}-bottom`, name: `${name}, bottom`, kind: 'hole', p: [at[0], at[1], z0], z: DOWN, d }];
export const screwPoints = (d: number, L: number, k: number): PartPoint[] => [
  { id: 'head', name: 'Under the head', kind: 'shaft', p: [0, 0, L], z: DOWN, d }, { id: 'tip', name: 'Tip', kind: 'shaft', p: [0, 0, 0], z: DOWN, d }, { id: 'top', name: 'Top of the head', kind: 'face', p: [0, 0, L + k], z: UP }];
export const barPoints = (d: number, L: number): PartPoint[] => [
  { id: 'end-a', name: 'One end', kind: 'shaft', p: [0, 0, 0], z: DOWN, d }, { id: 'end-b', name: 'Other end', kind: 'shaft', p: [0, 0, L], z: UP, d }, { id: 'middle', name: 'Middle', kind: 'shaft', p: [0, 0, L / 2], z: UP, d }];

// ── Published dimensions, mm ────────────────────────────────────────────────

/** ISO 10642 countersunk socket screws. dk: smallest allowed head, cone: the sharp-edged 90 degree cone, k: head height, s: key.
 *  Boellhoff data sheet ISO 10642 (dk, cone, k); RS data sheet A700000010001572 (s, t). M10 and up are left out: not checked. */
export const CSK: Record<string, { dk: number; cone: number; k: number; s: number; t: number }> = {
  M3: { dk: 5.54, cone: 6.72, k: 1.86, s: 2, t: 1.1 }, M4: { dk: 7.53, cone: 8.96, k: 2.48, s: 2.5, t: 1.5 }, M5: { dk: 9.43, cone: 11.2, k: 3.1, s: 3, t: 1.9 }, M6: { dk: 11.34, cone: 13.44, k: 3.72, s: 4, t: 2.2 }, M8: { dk: 15.24, cone: 17.92, k: 4.96, s: 5, t: 3 } };
/** Brass heat-set inserts for prints. ruthex sizes RX-M3x5.7 to RX-M6x12.7 as listed by 3DJake: D1 across the knurl, D3 the hole to print. */
export const INSERTS: Record<string, { D: number; hole: number; L: number }> = { M3: { D: 4.6, hole: 4, L: 5.7 }, M4: { D: 6.3, hole: 5.6, L: 8.1 }, M5: { D: 7.1, hole: 6.4, L: 9.5 }, M6: { D: 8.7, hole: 8, L: 12.7 } };
/** LM-UU linear ball bearings: bore, outside, length. THK LM series, confirmed by the Aims Industrial size table. */
export const LMUU: Record<string, { d: number; D: number; L: number }> = { LM6UU: { d: 6, D: 12, L: 19 }, LM8UU: { d: 8, D: 15, L: 24 }, LM10UU: { d: 10, D: 19, L: 29 }, LM12UU: { d: 12, D: 21, L: 30 }, LM16UU: { d: 16, D: 28, L: 37 }, LM20UU: { d: 20, D: 32, L: 42 } };
/** Shaft collars with a set screw, DIN 705 A: bore, outside, width, screw. Ganter GN 705 and Kipp B0143 tables. */
export const COLLARS: Record<string, { D: number; b: number; screw: number }> = { '5': { D: 10, b: 6, screw: 3 }, '6': { D: 12, b: 8, screw: 4 }, '8': { D: 16, b: 8, screw: 4 }, '10': { D: 20, b: 10, screw: 5 }, '12': { D: 22, b: 12, screw: 6 }, '16': { D: 28, b: 12, screw: 6 }, '20': { D: 32, b: 14, screw: 6 } };
/** O-rings, AS568 dash sizes (also ISO 3601-1 size codes): inside diameter and thickness. FST O-ring AS568 size guide. */
export const ORINGS: Record<string, [number, number]> = {
  '006': [2.9, 1.78], '008': [4.47, 1.78], '010': [6.07, 1.78], '012': [9.25, 1.78], '014': [12.42, 1.78], '016': [15.6, 1.78], '018': [18.77, 1.78], '020': [21.95, 1.78], '022': [25.12, 1.78], '024': [28.3, 1.78], '026': [31.47, 1.78], '028': [34.65, 1.78],
  '110': [9.19, 2.62], '112': [12.37, 2.62], '114': [15.54, 2.62], '116': [18.72, 2.62], '118': [21.89, 2.62], '120': [25.07, 2.62], '122': [28.24, 2.62], '124': [31.42, 2.62], '126': [34.59, 2.62],
  '210': [18.64, 3.53], '212': [21.82, 3.53], '214': [24.99, 3.53], '216': [28.17, 3.53], '218': [31.34, 3.53], '220': [34.52, 3.53], '222': [37.69, 3.53] };
/** Stepper motors. NEMA 17: StepperOnline 17HS19-2004S1 drawing A0842 (48 mm) and Pololu SY42STH38-1684A (38 mm, 0.28 kg); weight of the 48 mm motor from its manual.
 *  NEMA 23: 23HS22-2804S drawing; its 47.14 mm hole spacing is the NEMA figure (1.856 in). */
export const MOTORS = {
  '17': { face: 42.3, holes: 31, hole: 3, blind: 4.5, pilot: 22, rise: 2, shaft: 5, out: 24, flat: 4.5, flatLong: 15, bodies: { '38': 0.28, '48': 0.39 } as Record<string, number> },
  '23': { face: 57, holes: 47.14, hole: 5, blind: 0, pilot: 38.1, rise: 1.6, shaft: 6.35, out: 21, flat: 5.85, flatLong: 15, bodies: { '56': 0.7 } as Record<string, number> } };
/** ANSI SLAS 1-2004 footprint, 2-2004 height, 4-2004 well positions; well size from Corning's 3596 drawing. */
export const PLATE96 = { x: 127.76, y: 85.48, h: 14.35, a1: [14.38, 11.24] as P2, pitch: 9, top: 6.86, bottom: 6.35, deep: 10.67 };
/** Extrusion profiles. 2020: MISUMI HFS5-2020 drawing (6 mm slot, 2 mm lip, 12 mm inside, 4.2 mm bore, 183 mm2, 0.50 kg/m).
 *  3030: Alux 3030 (8 mm slot, 9 mm deep, 7.3 mm bore, 311 mm2, 0.835 kg/m). 4040: MISUMI HFS8-4040 (10 mm slot, 640 mm2, 1.73 kg/m).
 *  The makers do not publish the inside of the 3030 and 4040 slots, so that shape is ours, sized to give the published area. */
export const EXTRUSIONS: Record<string, { S: number; slot: number; lip: number; wide: number; straight: number; deep: number; bore: number; area: number; perMetre: number }> = {
  '2020': { S: 20, slot: 6, lip: 2, wide: 12, straight: 1, deep: 6, bore: 4.2, area: 183, perMetre: 0.5 },
  '3030': { S: 30, slot: 8, lip: 2, wide: 21, straight: 1.9, deep: 9, bore: 7.3, area: 311, perMetre: 0.835 },
  '4040': { S: 40, slot: 10, lip: 3, wide: 26, straight: 3.2, deep: 12, bore: 6.8, area: 640, perMetre: 1.73 } };
export function extrusionOutline(id: string): P2[] {
  const { S, slot, lip, wide, straight, deep } = EXTRUSIONS[id], h = S / 2, w = wide / 2, floor = w - (deep - lip - straight), side: P2[] = [[-h, -h], [-slot / 2, -h], [-slot / 2, -h + lip], [-w, -h + lip], [-w, -h + lip + straight], [-floor, -h + deep], [floor, -h + deep], [w, -h + lip + straight], [w, -h + lip], [slot / 2, -h + lip], [slot / 2, -h]];
  return [0, 1, 2, 3].flatMap(q => side.map(([x, y]): P2 => (q === 0 ? [x, y] : q === 1 ? [-y, x] : q === 2 ? [-x, -y] : [y, -x])));
}
const LENGTHS = ['5', '6', '8', '10', '12', '16', '20', '25', '30', '35', '40', '45', '50', '60', '70', '80', '100'];

/** A plate with many round holes in rows. xs and ys are the grid lines, each square holds one hole at its own middle point.
 *  Every square is its own small face, so hundreds of holes stay quick. With a floor above 0 the holes stop there. */
function holedGrid(xs: number[], ys: number[], cx: number[], cy: number[], r: number, h: number, floor = 0, sides = 16): Solid {
  const s: Solid = { positions: [], indices: [] }, ids = new Map<string, number>(), nx = cx.length, ny = cy.length, per = sides / 4;
  const at = (q: P2, z: number) => { const k = `${Math.round(q[0] * 1e4)},${Math.round(q[1] * 1e4)},${z}`; let i = ids.get(k); if (i === undefined) { i = s.positions.length / 3; ids.set(k, i); s.positions.push(q[0], q[1], z); } return i; };
  const quad = (a: P2, b: P2, z0: number, z1: number) => { const [a0, b0, a1, b1] = [at(a, z0), at(b, z0), at(a, z1), at(b, z1)]; s.indices.push(b0, a0, a1, b0, a1, b1); };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const ring = circlePts(r, sides, cx[i], cy[j], Math.PI / 4), corner: P2[] = [[xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]], [xs[i], ys[j]], [xs[i + 1], ys[j]]], mid: P2 = [cx[i], cy[j]];
    const tri = (z: number, up: boolean, p: P2, q: P2, t: P2) => { const v = [at(p, z), at(q, z), at(t, z)]; s.indices.push(v[0], ...(up ? [v[1], v[2]] : [v[2], v[1]])); };
    for (let k = 0; k < 4; k++) {
      const a = corner[k], b = corner[(k + 1) % 4];
      for (let m = 0; m < per; m++) {
        const u = ring[k * per + m], v = ring[(k * per + m + 1) % sides];
        for (const [z, up] of (floor ? [[h, true]] : [[h, true], [0, false]]) as Array<[number, boolean]>) { tri(z, up, m < per / 2 ? a : b, v, u); if (m === per / 2 - 1) tri(z, up, a, b, v); }
        quad(u, v, floor, h); if (floor) tri(floor, true, mid, u, v);
      }
      if (k === 0 ? j === ny - 1 : k === 1 ? i === 0 : k === 2 ? j === 0 : i === nx - 1) quad(b, a, 0, h);
    }
    if (floor) { tri(0, false, corner[0], corner[1], corner[2]); tri(0, false, corner[0], corner[2], corner[3]); }
  }
  return s;
}

/** A plate whose holes change part of the way up: wide below and narrow above (a screw seat), or closed above (a blind hole). */
function steppedPlate(outer: P2[], holes: Array<{ at: P2; low: number; high: number }>, plain: P2[][], zm: number, h: number, sides = 32): Solid {
  // The two flat sides come from ordinary plates; only their caps and the shared outside wall are kept.
  const low = extrude(outer, [...plain, ...holes.map(q => circlePts(q.low, sides, ...q.at))], 0, h), high = extrude(outer, [...plain, ...holes.filter(q => q.high).map(q => circlePts(q.high, sides, ...q.at))], 0, h), out: Solid = { positions: [], indices: [] };
  const inHole = (s: Solid, t: number) => { const c = [0, 1].map(d => (s.positions[s.indices[t] * 3 + d] + s.positions[s.indices[t + 1] * 3 + d] + s.positions[s.indices[t + 2] * 3 + d]) / 3); return holes.some(q => Math.hypot(c[0] - q.at[0], c[1] - q.at[1]) < Math.max(q.low, q.high) * 1.0001); };
  const keep = (s: Solid, test: (z: number[], t: number) => boolean) => { const b = out.positions.length / 3; out.positions.push(...s.positions); for (let t = 0; t < s.indices.length; t += 3) { const z = [0, 1, 2].map(k => s.positions[s.indices[t + k] * 3 + 2]); if (test(z, t)) out.indices.push(s.indices[t] + b, s.indices[t + 1] + b, s.indices[t + 2] + b); } };
  const flat = (z: number[]) => z[0] === z[1] && z[1] === z[2];
  keep(low, (z, t) => (flat(z) ? z[0] === 0 : !inHole(low, t))); keep(high, z => flat(z) && z[0] === h);
  for (const q of holes) {
    const ring = (r: number, z: number) => { const b = out.positions.length / 3; for (const [x, y] of circlePts(r, sides, ...q.at)) out.positions.push(x, y, z); return b; };
    const rings = [ring(q.low, 0), ring(q.low, zm), ...(q.high ? [ring(q.high, zm), ring(q.high, h)] : [])], c = q.high ? -1 : out.positions.push(q.at[0], q.at[1], zm) / 3 - 1;
    for (let k = 0; k < sides; k++) { const l = (k + 1) % sides; for (let i = 0; i + 1 < rings.length; i++) out.indices.push(rings[i] + k, rings[i + 1] + l, rings[i] + l, rings[i] + k, rings[i + 1] + k, rings[i + 1] + l); if (c >= 0) out.indices.push(rings[1] + k, c, rings[1] + l); }
  }
  return out;
}

/** "0 0 5; 20 0 5" as holes: across, up, diameter. Anything that would not fit on the plate is left out. */
export function readHoles(text: unknown, w: number, h: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const one of String(text ?? '').slice(0, 4000).split(/[;\n]+/)) {
    const n = one.trim().split(/[\s,x×]+/).map(Number); if (n.length !== 3 || !n.every(Number.isFinite)) continue; const [x, y, d] = n;
    if (d < 0.5 || Math.abs(x) + d / 2 > w / 2 - 0.2 || Math.abs(y) + d / 2 > h / 2 - 0.2 || out.some(q => Math.hypot(q[0] - x, q[1] - y) < (q[2] + d) / 2 + 0.2)) continue; out.push([x, y, d]); if (out.length >= 200) break;
  }
  return out;
}

/** Turned over about the x axis: what was the underside at z = 0 looks up. */
const upsideDown = (s: Solid): Solid => ({ positions: s.positions.map((v, i) => (i % 3 ? -v : v)), indices: s.indices.slice() });

/** Angle past the left side of a shaft, counter-clockwise. */
const past = ([x, v]: P2) => { const a = Math.atan2(v, x); return a < Math.PI * 0.499 ? a + 2 * Math.PI : a; };
const motor = (id: '17' | '23', name: string, about: string, standard: string): MechPart => {
  const M = MOTORS[id], longs = Object.keys(M.bodies), h = M.holes / 2;
  return { id: `nema${id}-motor`, name, category: 'Motors & motion', standard, about, words: `stepper drive nema${id} nema-${id}`, material: 'steel', madeOf: 'Aluminium, steel and copper', main: 'face',
    params: [{ key: 'body', label: 'Body length', kind: 'choice', default: longs[longs.length - 1], choices: longs, unit: 'mm' }, { key: 'shaft', label: 'Shaft', kind: 'choice', default: 'Plain', choices: ['Plain', 'None'] }],
    grams: p => (M.bodies[String(p.body)] ?? 0) * 1000,
    // The face is at z = 0 and the shaft points up. "None" is for motors whose rotor is a lead screw, added as its own part so it can turn.
    build: p => { const L = num(p, 'body'), f = M.face / 2, c = f * 0.14, cap = Math.min(10, L * 0.2);
      const sq = (r: number, e: number): P2[] => [[-r + e, -r], [r - e, -r], [r, -r + e], [r, r - e], [r - e, r], [-r + e, r], [-r, r - e], [-r, -r + e]];
      const corners = [[h, h], [-h, h], [-h, -h], [h, -h]] as P2[];
      const top = M.blind ? upsideDown(steppedPlate(sq(f, c), corners.map(at => ({ at, low: M.hole / 2, high: 0 })), [], M.blind, cap, 20)) : extrude(sq(f, c), corners.map(([x, y]) => circlePts(M.hole / 2, 20, x, y)), -cap, 0);
      const out = [{ name: 'Body', color: BLACK, solid: extrude(sq(f - 0.6, c * 1.3), [], -L + cap, -cap) }, { name: 'Front cap', color: ALU, solid: top }, { name: 'Back cap', color: ALU, solid: extrude(sq(f, c), [], -L, -L + cap) }, { name: 'Pilot', color: ALU, solid: bar(M.pilot / 2, 0, M.rise, 0.2) }];
      if (String(p.shaft) !== 'None') { const r = M.shaft / 2, y = M.flat - r, R = r - 0.01, e = Math.sqrt(R * R - y * y), D: P2[] = [[e, y], [-e, y], ...circlePts(R, 48).filter(([, v]) => v < y - 1e-6).sort((a, b) => past(a) - past(b))], z = M.out - M.flatLong; out.push({ name: 'Shaft', color: STEEL, solid: skin([ringAt(circlePts(r, 48), M.rise), ringAt(circlePts(r, 48), z), ringAt(D, z), ringAt(D, M.out)]) }); }
      return out; },
    points: p => [{ id: 'face', name: 'Mounting face', kind: 'face', p: [0, 0, 0], z: UP, d: M.pilot }, { id: 'shaft', name: 'Shaft', kind: 'shaft', p: [0, 0, String(p.shaft) === 'None' ? M.rise : M.out], z: UP, d: String(p.shaft) === 'None' ? undefined : M.shaft }, ...[[h, h], [-h, h], [-h, -h], [h, -h]].map(([x, y], i): PartPoint => ({ id: `hole-${i + 1}`, name: `Screw hole ${i + 1}`, kind: 'hole', p: [x, y, 0], z: UP, d: M.hole })), { id: 'back', name: 'Back', kind: 'face', p: [0, 0, -num(p, 'body')], z: DOWN }] };
};

export const STANDARD_PARTS: MechPart[] = [
  { id: 'countersunk-screw', name: 'Countersunk screw', category: 'Fasteners', standard: 'ISO 10642 dimensions', about: 'Sits flush in a 90° countersink. Hex key.', words: 'flat head csk machine screw bolt', material: 'steel', main: 'head',
    params: [{ key: 'size', label: 'Size', kind: 'choice', default: 'M5', choices: Object.keys(CSK) }, { key: 'length', label: 'Length', kind: 'choice', default: '20', choices: LENGTHS.slice(2), unit: 'mm' }],
    // The length of a countersunk screw includes its head.
    build: p => { const sz = String(p.size), { dk, cone, k, s, t } = CSK[sz], d = Number(sz.slice(1)), L = Math.max(num(p, 'length'), k + 1), rim = (cone - dk) / 2, c = d * 0.1;
      return [{ name: `Countersunk ${sz}x${L}`, color: BLACK, solid: skin([ringAt(circlePts(d / 2 - c, N), 0), ringAt(circlePts(d / 2, N), c), ringAt(circlePts(d / 2, N), L - k), ringAt(circlePts(dk / 2, N), L - rim), ringAt(circlePts(dk / 2, N), L), ringAt(hexagon(s), L), ringAt(hexagon(s), L - t)]) }]; },
    points: p => { const sz = String(p.size), d = Number(sz.slice(1)), L = Math.max(num(p, 'length'), CSK[sz].k + 1); return [{ id: 'head', name: 'Level with the face', kind: 'shaft', p: [0, 0, L], z: DOWN, d }, { id: 'tip', name: 'Tip', kind: 'shaft', p: [0, 0, 0], z: DOWN, d }]; } },
  { id: 'heat-insert', name: 'Heat-set insert', category: 'Fasteners', standard: 'ruthex sizes RX-M3x5.7 to RX-M6x12.7', about: 'Brass thread pressed into a print with a hot iron.', words: 'threaded brass print 3d printing', material: 'brass', main: 'top',
    params: [{ key: 'size', label: 'Size', kind: 'choice', default: 'M3', choices: Object.keys(INSERTS) }],
    build: p => { const sz = String(p.size), { D, hole, L } = INSERTS[sz], r = Number(sz.slice(1)) / 2, R = D / 2, q = hole / 2 - 0.05;
      return [{ name: `Insert ${sz}x${L}`, color: BRASS, solid: lathe([[r, 0], [q, 0], [q, L * 0.12], [R, L * 0.18], [R, L * 0.42], [q, L * 0.48], [q, L * 0.56], [R, L * 0.62], [R, L], [r, L]], N) }]; },
    points: p => { const sz = String(p.size), { L } = INSERTS[sz]; return [{ id: 'top', name: 'Top edge', kind: 'shaft', p: [0, 0, L], z: DOWN, d: INSERTS[sz].hole }, { id: 'thread', name: 'Thread', kind: 'hole', p: [0, 0, L], z: UP, d: Number(sz.slice(1)) }]; } },
  { id: 'round-rod', name: 'Round rod', category: 'Motors & motion', standard: 'Shaft diameters to match LM-UU bearings', about: 'Smooth ground rod to slide on.', words: 'linear shaft guide rail bar axle', material: 'steel', main: 'end-a',
    params: [{ key: 'd', label: 'Diameter', kind: 'choice', default: '8', choices: ['5', '6', '8', '10', '12', '16', '20'], unit: 'mm' }, { key: 'length', label: 'Length', kind: 'number', default: 200, min: 5, max: 3000, unit: 'mm' }],
    build: p => [{ name: `Rod ${p.d}x${p.length}`, color: STEEL, solid: bar(num(p, 'd') / 2, 0, num(p, 'length')) }], points: p => barPoints(num(p, 'd'), num(p, 'length')) },
  { id: 'linear-bearing', name: 'Linear bearing LM-UU', category: 'Bearings', standard: 'LM-UU series, THK sizes', about: 'Slides along a round rod.', words: 'lm8uu lm10uu ball bushing', material: 'steel', weightless: true, main: 'end-a',
    params: [{ key: 'size', label: 'Size', kind: 'choice', default: 'LM8UU', choices: Object.keys(LMUU) }],
    build: p => { const { d, D, L } = LMUU[String(p.size)], g = D / 2 * 0.95, a = L * 0.12; return [{ name: String(p.size), color: STEEL, solid: lathe([[D / 2 - (D - d) * 0.14, 0], [D / 2, 0], [D / 2, a], [g, a], [g, a + 1.1], [D / 2, a + 1.1], [D / 2, L - a - 1.1], [g, L - a - 1.1], [g, L - a], [D / 2, L - a], [D / 2, L], [D / 2 - (D - d) * 0.14, L]], N) }, { name: 'Seals and cage', color: RUBBER, solid: pipe(d / 2, D / 2 - (D - d) * 0.14, 0.4, L - 0.4) }]; },
    points: p => { const { d, D, L } = LMUU[String(p.size)]; return [{ id: 'end-a', name: 'Bore, one end', kind: 'hole', p: [0, 0, 0], z: DOWN, d }, { id: 'end-b', name: 'Bore, other end', kind: 'hole', p: [0, 0, L], z: UP, d }, { id: 'centre', name: 'Middle of the bore', kind: 'hole', p: [0, 0, L / 2], z: UP, d }, { id: 'outside', name: 'Outside, end', kind: 'shaft', p: [0, 0, 0], z: DOWN, d: D }]; } },
  { id: 'shaft-collar', name: 'Shaft collar', category: 'Bearings', standard: 'DIN 705 A dimensions', about: 'Ring with a set screw. Stops things sliding along a rod.', words: 'stop ring lock', material: 'steel', main: 'side-bottom',
    params: [{ key: 'd', label: 'Bore', kind: 'choice', default: '8', choices: Object.keys(COLLARS), unit: 'mm' }],
    build: p => { const { D, b } = COLLARS[String(p.d)]; return [{ name: `Collar ${p.d}`, color: STEEL, solid: pipe(num(p, 'd') / 2, D / 2, 0, b) }]; }, points: p => through('side', 'Side', num(p, 'd'), 0, COLLARS[String(p.d)].b) },
  motor('17', 'NEMA 17 stepper motor', 'The usual motor for printers and small stages.', 'NEMA 17 face, 17HS19-2004S1 and SY42STH38 drawings'),
  motor('23', 'NEMA 23 stepper motor', 'A bigger stepper for routers and heavier stages.', 'NEMA 23 face, 23HS22-2804S drawing'),
  { id: 'lead-screw', name: 'Lead screw Tr8x8', category: 'Motors & motion', standard: 'Tr8x8 (P2): 8 mm across, 2 mm pitch, 4 starts', about: 'One turn moves the nut 8 mm.', words: 't8 trapezoidal acme threaded rod drive', material: 'steel', main: 'end-a', lead: 8,
    params: [{ key: 'length', label: 'Length', kind: 'number', default: 280, min: 20, max: 1500, unit: 'mm' }], build: p => [{ name: `Tr8x8 x ${p.length}`, color: '#9aa0a8', solid: bar(4, 0, num(p, 'length'), 0.6) }], points: p => barPoints(8, num(p, 'length')) },
  // Pololu item 2688, drawn on data sheet SY42STH38-1684A: 22 mm flange, 10 mm body, 11.5 mm long with the flange 4 mm from each end, four M3 on an 11.5 mm square.
  { id: 'lead-nut', name: 'Lead screw nut Tr8x8', category: 'Motors & motion', standard: 'Pololu 2688 drawing', about: 'Runs along the Tr8x8 screw. Four M3 holes in the flange.', words: 't8 brass flange travelling', material: 'brass', main: 'flange', lead: 8, params: [],
    build: () => { const q = 11.5 / 2; return [{ name: 'Flange', color: BRASS, solid: extrude(circlePts(11, N), [circlePts(5, N), ...[[q, q], [-q, q], [-q, -q], [q, -q]].map(([x, y]) => circlePts(1.5, 16, x, y))], 4, 7.5) }, { name: 'Barrel', color: BRASS, solid: pipe(4, 5, 0, 11.5) }]; },
    points: () => { const q = 11.5 / 2; return [{ id: 'flange', name: 'Flange', kind: 'shaft', p: [0, 0, 7.5], z: UP, d: 10 }, { id: 'flange-back', name: 'Flange, other side', kind: 'shaft', p: [0, 0, 4], z: DOWN, d: 10 }, { id: 'bore-a', name: 'Thread, one end', kind: 'hole', p: [0, 0, 0], z: DOWN, d: 8 }, { id: 'bore-b', name: 'Thread, other end', kind: 'hole', p: [0, 0, 11.5], z: UP, d: 8 }, ...[[q, q], [-q, q], [-q, -q], [q, -q]].flatMap(([x, y], i) => through(`hole-${i + 1}`, `Screw hole ${i + 1}`, 3, 4, 7.5, [x, y]))]; } },
  // Gates 2GT belt profile: 2 mm pitch, 0.254 mm from pitch line to tooth tip, 0.76 mm teeth. McMaster lists 12.22 mm across the teeth and 16 mm flanges for 20 teeth; Adafruit 1251 and 1252 are 16 mm long with 5 and 8 mm bores.
  { id: 'gt2-pulley', name: 'GT2 pulley, 20 teeth', category: 'Power transmission', standard: 'GT2 (2GT) 2 mm pitch, 6 mm belt', about: 'Drives a 6 mm toothed belt. 40 mm of belt a turn.', words: 'belt timing toothed 2gt', material: 'aluminium', main: 'bore-bottom', teeth: () => 20, pitchRadius: () => 20 / Math.PI,
    params: [{ key: 'bore', label: 'Bore', kind: 'choice', default: '5', choices: ['5', '8'], unit: 'mm' }],
    build: p => { const r = num(p, 'bore') / 2, tip = 12.22 / 2, root = tip - 0.76, T = 20, teeth: P2[] = Array.from({ length: T }, (_, k) => k / T * 2 * Math.PI).flatMap(a => ([[-0.29, tip], [-0.2, root], [0.2, root], [0.29, tip]] as P2[]).map(([f, R]): P2 => [R * Math.cos(a + f * 2 * Math.PI / T), R * Math.sin(a + f * 2 * Math.PI / T)]));
      const c = (R: number, z: number) => ringAt(circlePts(R, N), z); return [{ name: 'GT2 pulley 20T', color: ALU, solid: skin([c(r, 0), c(8, 0), c(8, 8), ringAt(teeth, 8), ringAt(teeth, 15), c(8, 15), c(8, 16), c(r, 16)], true) }]; },
    points: p => [...through('bore', 'Bore', num(p, 'bore'), 0, 16), { id: 'belt', name: 'Middle of the belt', kind: 'hole', p: [0, 0, 11.5], z: UP, d: num(p, 'bore') }] },
  { id: 'gear-rack', name: 'Gear rack', category: 'Power transmission', standard: 'ISO 53 basic rack, 20° pressure angle', about: 'Straight teeth that mesh with a gear of the same module.', words: 'pinion linear teeth', material: 'steel', main: 'back',
    params: [{ key: 'module', label: 'Module', kind: 'number', default: 1, min: 0.3, max: 10, unit: 'mm' }, { key: 'teeth', label: 'Teeth', kind: 'number', default: 40, min: 4, max: 400 }, { key: 'width', label: 'Face width', kind: 'number', default: 6, min: 1, max: 200, unit: 'mm' }, { key: 'height', label: 'Height to the pitch line', kind: 'number', default: 8, min: 2, max: 200, unit: 'mm' }],
    // Lies along x. The pitch line is at y = 0 and the teeth point up +y, with a tooth centred on x = 0.
    build: p => { const m = num(p, 'module'), z = Math.round(num(p, 'teeth')), H = Math.max(num(p, 'height'), 1.25 * m + 0.5), P = Math.PI * m, t = Math.tan(Math.PI / 9), k0 = -Math.floor(z / 2), out: P2[] = [[k0 * P - P / 2, -H], [(k0 + z) * P - P / 2, -H]], up: P2[] = [];
      for (let k = k0; k < k0 + z; k++) up.push([k * P - P / 4 - 1.25 * m * t, -1.25 * m], [k * P - P / 4 + m * t, m], [k * P + P / 4 - m * t, m], [k * P + P / 4 + 1.25 * m * t, -1.25 * m]);
      return [{ name: `Rack m${m} z${z}`, color: STEEL, solid: extrude([...out, [(k0 + z) * P - P / 2, -1.25 * m], ...up.reverse(), [k0 * P - P / 2, -1.25 * m]], [], 0, num(p, 'width')) }]; },
    points: p => { const w = num(p, 'width'), H = Math.max(num(p, 'height'), 1.25 * num(p, 'module') + 0.5); return [{ id: 'back', name: 'Back', kind: 'face', p: [0, -H, w / 2], z: [0, -1, 0], x: [1, 0, 0] }, { id: 'pitch', name: 'Pitch line', kind: 'face', p: [0, 0, w / 2], z: [0, 1, 0], x: [1, 0, 0] }, { id: 'side', name: 'Side', kind: 'face', p: [0, 0, 0], z: DOWN, x: [1, 0, 0] }]; } },
  { id: 'o-ring', name: 'O-ring', category: 'Seals', standard: 'AS568 / ISO 3601-1 sizes', about: 'Rubber seal. The size is its standard dash number.', words: 'seal gasket rubber oring', material: 'nitrile', main: 'side-bottom',
    params: [{ key: 'size', label: 'Dash number', kind: 'choice', default: '014', choices: Object.keys(ORINGS) }],
    build: p => { const [id, cs] = ORINGS[String(p.size)], r = cs / 2; return [{ name: `O-ring ${p.size}`, color: RUBBER, solid: lathe(circlePts(r, 16).map(([x, z]): P2 => [id / 2 + r + x, z + r]), 64) }]; }, points: p => through('side', 'Side', ORINGS[String(p.size)][0], 0, ORINGS[String(p.size)][1]) },

  { id: 'drilled-plate', name: 'Plate with holes', category: 'Make your own', about: 'A flat plate, drilled where you say. Write each hole as across, up and size, measured from the middle.', words: 'sheet panel mount bracket custom', material: 'aluminium', main: 'top',
    params: [{ key: 'w', label: 'Across', kind: 'number', default: 80, min: 2, max: 3000, unit: 'mm' }, { key: 'h', label: 'Up', kind: 'number', default: 50, min: 2, max: 3000, unit: 'mm' }, { key: 't', label: 'Thickness', kind: 'number', default: 5, min: 0.2, max: 500, unit: 'mm' }, { key: 'holes', label: 'Holes', kind: 'text', default: '-30 -15 5.5; 30 -15 5.5; 30 15 5.5; -30 15 5.5' }],
    build: p => { const w = num(p, 'w'), h = num(p, 'h'); return [{ name: `Plate ${w}x${h}x${p.t}`, color: ALU, solid: extrude(box(w, h), readHoles(p.holes, w, h).map(([x, y, d]) => circlePts(d / 2, d > 15 ? 64 : 32, x, y)), 0, num(p, 't')) }]; },
    points: p => { const w = num(p, 'w'), h = num(p, 'h'), t = num(p, 't'); return [{ id: 'top', name: 'Top', kind: 'face', p: [0, 0, t], z: UP }, { id: 'bottom', name: 'Bottom', kind: 'face', p: [0, 0, 0], z: DOWN }, { id: 'side-left', name: 'Left edge', kind: 'face', p: [-w / 2, 0, t / 2], z: [-1, 0, 0], x: [0, 1, 0] }, { id: 'side-right', name: 'Right edge', kind: 'face', p: [w / 2, 0, t / 2], z: [1, 0, 0], x: [0, 1, 0] }, { id: 'side-up', name: 'Upper edge', kind: 'face', p: [0, h / 2, t / 2], z: [0, 1, 0], x: [1, 0, 0] }, { id: 'side-down', name: 'Lower edge', kind: 'face', p: [0, -h / 2, t / 2], z: [0, -1, 0], x: [1, 0, 0] }, ...readHoles(p.holes, w, h).flatMap(([x, y, d], i) => through(`hole-${i + 1}`, `Hole ${i + 1}`, d, 0, t, [x, y]))]; } },
  { id: 'link-bar', name: 'Link bar', category: 'Make your own', about: 'A round-ended bar with a hole at each end, for linkages.', words: 'arm lever crank linkage rocker', material: 'aluminium', main: 'hole-a-bottom',
    params: [{ key: 'length', label: 'Hole to hole', kind: 'number', default: 60, min: 4, max: 2000, unit: 'mm' }, { key: 'width', label: 'Width', kind: 'number', default: 14, min: 3, max: 300, unit: 'mm' }, { key: 't', label: 'Thickness', kind: 'number', default: 5, min: 0.5, max: 100, unit: 'mm' }, { key: 'hole', label: 'Hole', kind: 'number', default: 6, min: 0.5, max: 200, unit: 'mm' }],
    build: p => { const L = num(p, 'length'), r = num(p, 'width') / 2, d = Math.min(num(p, 'hole'), r * 1.8), end = (cx: number, a: number): P2[] => Array.from({ length: 25 }, (_, i) => { const t = a + i / 24 * Math.PI; return [cx + r * Math.cos(t), r * Math.sin(t)]; }); return [{ name: `Link ${L}`, color: ALU, solid: extrude([...end(L, -Math.PI / 2), ...end(0, Math.PI / 2)], [circlePts(d / 2, 32), circlePts(d / 2, 32, L)], 0, num(p, 't')) }]; },
    points: p => { const d = Math.min(num(p, 'hole'), num(p, 'width') * 0.9), t = num(p, 't'); return [...through('hole-a', 'First hole', d, 0, t).map(q => ({ ...q, x: [1, 0, 0] as V3 })), ...through('hole-b', 'Second hole', d, 0, t, [num(p, 'length'), 0]).map(q => ({ ...q, x: [1, 0, 0] as V3 }))]; } },
  { id: 'round-pin', name: 'Round pin', category: 'Make your own', about: 'A plain pin or axle for hinges.', words: 'axle dowel pivot shaft', material: 'steel', main: 'end-b',
    params: [{ key: 'd', label: 'Diameter', kind: 'number', default: 6, min: 0.5, max: 200, unit: 'mm' }, { key: 'length', label: 'Length', kind: 'number', default: 12, min: 0.5, max: 2000, unit: 'mm' }], build: p => [{ name: `Pin ${p.d}x${p.length}`, color: STEEL, solid: bar(num(p, 'd') / 2, 0, num(p, 'length')) }], points: p => barPoints(num(p, 'd'), num(p, 'length')) },

  // Thorlabs TR/M series: 12.7 mm stainless post, M6 thread below, M4 set screw on top.
  { id: 'optical-post', name: 'Optical post 12.7 mm', category: 'Lab', standard: '½ in (12.7 mm) post, M6 below, M4 on top', about: 'Holds a mount at the right height.', words: 'optics thorlabs newport laser stand tr75', material: 'stainless', main: 'base',
    params: [{ key: 'length', label: 'Length', kind: 'choice', default: '75', choices: ['20', '30', '40', '50', '75', '100', '150', '200'], unit: 'mm' }],
    build: p => { const L = num(p, 'length'), R = 6.35, c = (r: number, z: number) => ringAt(circlePts(r, N), z); return [{ name: `Post ${L}`, color: STEEL, solid: skin([c(3, Math.min(8, L * 0.4)), c(3, 0), c(R - 0.4, 0), c(R, 0.4), c(R, L - 0.4), c(R - 0.4, L), c(2, L), c(2, L + 5)]) }]; },
    points: p => { const L = num(p, 'length'); return [{ id: 'base', name: 'Base', kind: 'shaft', p: [0, 0, 0], z: DOWN, d: 12.7 }, { id: 'thread', name: 'M6 thread in the base', kind: 'hole', p: [0, 0, 0], z: DOWN, d: 6 }, { id: 'top', name: 'Top, M4 stud', kind: 'face', p: [0, 0, L], z: UP, d: 4 }]; } },
  // Thorlabs PH/M series: 12.7 mm bore, M6 below, lengths as listed. Body 1.00 in across: Newport gives its 0.75 in slim holder as 25% slimmer than standard, and Edmund drawing 59006 shows 1.00 in.
  { id: 'post-holder', name: 'Post holder', category: 'Lab', standard: '½ in (12.7 mm) bore, M6 below', about: 'A post slides in and a thumbscrew holds it.', words: 'optics thorlabs newport ph75', material: 'aluminium', main: 'base',
    params: [{ key: 'length', label: 'Height', kind: 'choice', default: '75', choices: ['20', '30', '40', '50', '75', '100', '150'], unit: 'mm' }],
    build: p => { const L = num(p, 'length'), R = 12.7, floor = Math.min(8, L * 0.3), z = L - Math.min(12, L * 0.4), c = (r: number, h: number) => ringAt(circlePts(r, N), h); const thumb = axesToX(bar(4.5, 0, 7)), stem = axesToX(extrude(circlePts(2.5, 24), [], 0, 3.4));
      return [{ name: `Post holder ${L}`, color: BLACK, solid: skin([c(3, 0), c(R, 0), c(R, L - 1), c(R - 1, L), c(6.35, L), c(6.35, floor), c(3, floor)], true) }, { name: 'Thumbscrew', color: BLACK, solid: merge(translate(stem, R - 0.2, 0, z), translate(thumb, R + 3, 0, z)) }]; },
    points: p => { const L = num(p, 'length'); return [{ id: 'base', name: 'Base', kind: 'hole', p: [0, 0, 0], z: DOWN, d: 6 }, { id: 'bore', name: 'Top of the bore', kind: 'hole', p: [0, 0, L], z: UP, d: 12.7 }, { id: 'floor', name: 'Bottom of the bore', kind: 'hole', p: [0, 0, Math.min(8, L * 0.3)], z: UP, d: 12.7 }]; } },
  // Edmund Optics #03-655 on drawing 59006, inches: 3.00 x 2.00 x .37, two slots .28 wide and 1.42 between centres 2.00 apart, three .28 holes .50 apart, counterbored .44 x .28 from below.
  { id: 'post-base', name: 'Base for a post holder', category: 'Lab', standard: 'Edmund Optics 03-655 drawing (3 × 2 in)', about: 'Two slots to bolt it down, and a screw up into the holder.', words: 'optics foot mount', material: 'aluminium', main: 'bottom', params: [],
    build: () => { const i = 25.4, r = 0.14 * i, h = 0.37 * i, deep = 0.28 * i, slot = (x: number): P2[] => [...Array.from({ length: 13 }, (_, k): P2 => { const t = k / 12 * Math.PI; return [x + r * Math.cos(t), 0.71 * i + r * Math.sin(t)]; }), ...Array.from({ length: 13 }, (_, k): P2 => { const t = Math.PI + k / 12 * Math.PI; return [x + r * Math.cos(t), -0.71 * i + r * Math.sin(t)]; })], out = box(3 * i, 2 * i), three = [-0.5, 0, 0.5].map(y => y * i);
      return [{ name: 'Post holder base', color: BLACK, solid: steppedPlate(out, three.map(y => ({ at: [0, y] as P2, low: 0.22 * i, high: r })), [slot(-i), slot(i)], deep, h) }]; },
    points: () => { const i = 25.4, h = 0.37 * i; return [{ id: 'bottom', name: 'Bottom', kind: 'face', p: [0, 0, 0], z: DOWN }, { id: 'top', name: 'Middle hole, top', kind: 'hole', p: [0, 0, h], z: UP, d: 0.28 * i }, { id: 'seat', name: 'Screw seat below', kind: 'hole', p: [0, 0, 0.28 * i], z: DOWN, d: 0.28 * i }, { id: 'slot-a', name: 'First slot', kind: 'hole', p: [-i, 0, h], z: UP, d: 0.28 * i }, { id: 'slot-b', name: 'Second slot', kind: 'hole', p: [i, 0, h], z: UP, d: 0.28 * i }]; } },
  // Thorlabs MB-/M and Edmund metric boards: 12.7 mm plate, M6 on a 25 mm grid starting 12.5 mm from the edge.
  { id: 'breadboard', name: 'Optical breadboard', category: 'Lab', standard: 'M6 holes every 25 mm, 12.7 mm plate', about: 'A plate to bolt things to.', words: 'optics table thorlabs newport mb2020', material: 'aluminium', main: 'top',
    params: [{ key: 'nx', label: 'Holes across', kind: 'number', default: 8, min: 2, max: 48 }, { key: 'ny', label: 'Holes up', kind: 'number', default: 8, min: 2, max: 48 }],
    build: p => { const x = Math.round(num(p, 'nx')), y = Math.round(num(p, 'ny')), line = (n: number, off: number) => Array.from({ length: n }, (_, i) => (i + off - (off ? n : n - 1) / 2) * 25); return [{ name: `Breadboard ${x * 25}x${y * 25}`, color: '#54575e', solid: holedGrid(line(x + 1, 0), line(y + 1, 0), line(x, 0.5), line(y, 0.5), 3, 12.7) }]; },
    points: p => { const x = Math.round(num(p, 'nx')), y = Math.round(num(p, 'ny')), out: PartPoint[] = [{ id: 'top', name: 'Top', kind: 'face', p: [0, 0, 12.7], z: UP }, { id: 'bottom', name: 'Bottom', kind: 'face', p: [0, 0, 0], z: DOWN }]; for (let j = 0; j < y; j++) for (let i = 0; i < x; i++) out.push({ id: `hole-${i + 1}-${j + 1}`, name: `Hole ${i + 1} across, ${j + 1} up`, kind: 'hole', p: [(i + 0.5 - x / 2) * 25, (j + 0.5 - y / 2) * 25, 12.7], z: UP, d: 6 }); return out; } },
  // Hellma 100-QS: 45 x 12.5 x 12.5 mm, 10 mm light path, 1.5 mm base, 9.5 mm inside width.
  { id: 'cuvette', name: 'Cuvette, 10 mm path', category: 'Lab', standard: 'Hellma 100-QS dimensions', about: 'The 12.5 mm square cell a spectrometer takes.', words: 'spectroscopy cell quartz sample', material: 'quartz', main: 'bottom', params: [],
    build: () => { const q = (x: number, y: number, z: number) => ringAt(box(x, y), z); return [{ name: 'Cuvette', color: GLASS, solid: skin([q(12.5, 12.5, 0), q(12.5, 12.5, 45), q(10, 9.5, 45), q(10, 9.5, 1.5)]) }]; },
    points: () => [{ id: 'bottom', name: 'Bottom', kind: 'face', p: [0, 0, 0], z: DOWN, x: [1, 0, 0] }, { id: 'top', name: 'Top', kind: 'face', p: [0, 0, 45], z: UP, x: [1, 0, 0] }, { id: 'window', name: 'Window', kind: 'face', p: [6.25, 0, 22.5], z: [1, 0, 0], x: [0, 1, 0] }] },
  { id: 'well-plate-96', name: '96-well plate', category: 'Lab', standard: 'ANSI SLAS 1, 2 and 4-2004; Corning 3596 wells', about: 'The standard footprint, with well A1 at the back left.', words: 'microplate sbs microtiter assay slas', material: 'nylon', weightless: true, main: 'bottom', params: [],
    build: () => { const P = PLATE96, cx = Array.from({ length: 12 }, (_, c) => -P.x / 2 + P.a1[0] + c * 9), cy = Array.from({ length: 8 }, (_, r) => P.y / 2 - P.a1[1] - (7 - r) * 9), lines = (c: number[], h: number) => [-h, ...c.slice(1).map(v => v - 4.5), h];
      return [{ name: '96-well plate', color: PLASTIC, solid: holedGrid(lines(cx, P.x / 2), lines(cy, P.y / 2), cx, cy, (P.top + P.bottom) / 4, P.h, P.h - P.deep) }]; },
    points: () => { const P = PLATE96; return [{ id: 'bottom', name: 'Bottom', kind: 'face', p: [0, 0, 0], z: DOWN, x: [1, 0, 0] }, { id: 'top', name: 'Top', kind: 'face', p: [0, 0, P.h], z: UP, x: [1, 0, 0] }, ...([['a1', 'Well A1', 0, 0], ['a12', 'Well A12', 11, 0], ['h1', 'Well H1', 0, 7], ['h12', 'Well H12', 11, 7]] as const).map(([id, name, c, r]): PartPoint => ({ id, name, kind: 'hole', p: [-P.x / 2 + P.a1[0] + c * 9, P.y / 2 - P.a1[1] - r * 9, P.h], z: UP, d: P.top }))]; } },
  // Corning Falcon 352096 (17 x 120 mm) and 352070 (30 x 115 mm, 33 mm cap, 0.97 mm wall). The cone and cap height are drawn by eye.
  { id: 'falcon-tube', name: 'Conical tube (Falcon)', category: 'Lab', standard: 'Corning 352096 and 352070 sizes', about: 'Centrifuge tube, 15 or 50 mL.', words: 'centrifuge falcon 15ml 50ml sample', material: 'polypropylene', weightless: true, main: 'tip',
    params: [{ key: 'size', label: 'Volume', kind: 'choice', default: '50 mL', choices: ['15 mL', '50 mL'] }],
    build: p => { const big = p.size !== '15 mL', R = big ? 15 : 8.5, L = big ? 115 : 120, cone = big ? 14 : 22, w = 0.97, tip = big ? 3 : 2.5; return [{ name: `Tube ${p.size}`, color: PLASTIC, solid: lathe([[0, 0], [tip, 0], [R, cone], [R, L - 0.5], [R - w, L - 0.5], [R - w, cone + w * 0.6], [tip - w * 0.6, w], [0, w]], N) }, { name: 'Cap', color: '#2f6fd0', solid: lathe(big ? [[0, L - 0.5], [R + 0.05, L - 0.5], [R + 0.05, L - 11], [16.5, L - 11], [16.5, L], [0, L]] : [[0, L - 0.5], [R, L - 0.5], [R, L], [0, L]], N) }]; },
    points: p => { const big = p.size !== '15 mL'; return [{ id: 'tip', name: 'Tip', kind: 'shaft', p: [0, 0, 0], z: DOWN, d: big ? 30 : 17 }, { id: 'top', name: 'Cap', kind: 'face', p: [0, 0, big ? 115 : 120], z: UP }]; } },
  { id: 'slide', name: 'Microscope slide 75 × 25', category: 'Lab', standard: 'Corning 2947 (75 × 25 mm, 0.9 to 1.1 mm)', about: 'Plain glass slide, 1 mm thick.', words: 'glass microscopy specimen', material: 'glass', main: 'bottom', params: [], build: () => [{ name: 'Slide', color: GLASS, solid: extrude(box(75, 25), [], 0, 1) }], points: () => [{ id: 'bottom', name: 'Bottom', kind: 'face', p: [0, 0, 0], z: DOWN, x: [1, 0, 0] }, { id: 'top', name: 'Top', kind: 'face', p: [0, 0, 1], z: UP, x: [1, 0, 0] }] },
];

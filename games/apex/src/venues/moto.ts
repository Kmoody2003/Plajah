import * as THREE from 'three';
import { DetailBatch } from '../detailBatch';
import { PathHash, carveFormation, curvature, limitGrade, samplePath, smoothLoop, type HeightGrid, type P2, type PathPt } from './geom';
import { Strip, frameAt, signBoard, venueMats } from './kit';

// A motocross course: a closed dirt loop graded into the land (tools/plan_venues.py found the loop), with berms banked up on the outside of the tight
// turns and jumps built on the straights: tabletops, doubles, step-ups and whoops. The jumps are part of the course's own profile, so the riders (and the
// game's physics) ride exactly what is drawn. The arena's supercross track is built by the same code on a flat floor.

export type MotoKind = 'mountain' | 'dunes' | 'country' | 'supercross';
export interface MotoSpec { id: string; name: string; kind: MotoKind; length_m?: number; xz: number[][] }
export type FeatureKind = 'tabletop' | 'double' | 'stepup' | 'whoops' | 'roller';
export interface Feature { kind: FeatureKind; from: number; to: number }        // point indices along the course
export interface MotoDesign {
  spec: MotoSpec;
  P: PathPt[];                       // every 2 m, s = 0 at the start gate
  base: number[];                    // the graded ground along the line
  feat: number[];                    // jump heights over it
  berm: number[];                    // cross slope (rise per metre) toward the outside of the turn; the sign says which side (+n or -n) is raised
  features: Feature[];
  half: number;
  hash: PathHash;
}

const STEP = 2;

/** the height of a feature `kind` at fraction t (0..1) of its length L, and its length */
function featureShape(kind: FeatureKind, t: number, L: number): number {
  const x = t * L;
  const ramp = (a: number, b: number, h0: number, h1: number): number => h0 + (h1 - h0) * Math.min(1, Math.max(0, (x - a) / (b - a)));
  switch (kind) {
    case 'tabletop': return x < 7 ? ramp(0, 7, 0, 1.8) : x < 17 ? 1.8 : ramp(17, 26, 1.8, 0);
    case 'double': return x < 6 ? ramp(0, 6, 0, 1.6) : x < 8 ? ramp(6, 8, 1.6, 0) : x < 18 ? 0 : x < 21 ? ramp(18, 21, 0, 1.5) : ramp(21, 30, 1.5, 0);
    case 'stepup': return x < 6 ? ramp(0, 6, 0, 1.3) : x < 9 ? ramp(6, 9, 1.3, 0.6) : x < 14 ? 0.6 : x < 17 ? ramp(14, 17, 0.6, 2.0) : x < 26 ? 2.0 : ramp(26, 36, 2.0, 0);
    case 'whoops': { const k = Math.sin(Math.PI * x / 5); return 0.65 * k * k; }
    case 'roller': { const k = Math.sin(Math.PI * x / 9); return 0.9 * k * k; }
  }
}
const FEATURE_LEN: Record<FeatureKind, number> = { tabletop: 26, double: 30, stepup: 36, whoops: 35, roller: 36 };

/** design the course: `ground` gives the land's height (before grading); `flat` (supercross) makes the floor the base */
export function designMoto(spec: MotoSpec, ground: (x: number, z: number) => number, opts: { half?: number; flat?: number; maxGrade?: number } = {}): MotoDesign {
  let P = samplePath(spec.xz.map((q) => ({ x: q[0], z: q[1] })), STEP);
  let n = P.length;
  let kap = smoothLoop(curvature(P, 3), 2);
  // the start gate on the longest straight: rotate the lap so s = 0 is 12 m into it
  {
    let bestLen = 0, bestAt = 0, run = 0;
    for (let k = 0; k < 2 * n; k++) { const i = k % n; if (Math.abs(kap[i]) < 1 / 70) { run++; if (run > bestLen) { bestLen = run; bestAt = (i - run + 1 + n) % n; } } else run = 0; if (run >= n) break; }
    const start = (bestAt + 6) % n;
    P = samplePath([...P.slice(start), ...P.slice(0, start)].map((p) => ({ x: p.x, z: p.z })), STEP);
    n = P.length;
    kap = smoothLoop(curvature(P, 3), 2);
  }
  const raw = P.map((p) => opts.flat ?? ground(p.x, p.z));
  const base = opts.flat !== undefined ? raw : limitGrade(smoothLoop(raw, 8), STEP, opts.maxGrade ?? 0.24);
  // berms: tight turns get their outside built up (a cross slope of up to 32 %)
  const bermRaw = kap.map((k) => { const a = Math.abs(k); return a > 1 / 40 ? -Math.sign(k) * Math.min(0.32, (a - 1 / 40) * 22) : 0; });
  const berm = smoothLoop(bermRaw, 3);
  // jumps on the straights, in turn: no feature in the first 20 m after a corner or the last 14 m before one, nor across the start
  const feat = new Array<number>(n).fill(0);
  const features: Feature[] = [];
  const cycle: FeatureKind[] = spec.kind === 'supercross' ? ['whoops', 'double', 'tabletop', 'roller', 'stepup', 'whoops', 'tabletop', 'double']
    : spec.kind === 'dunes' ? ['roller', 'tabletop', 'whoops', 'roller', 'double'] : ['tabletop', 'whoops', 'double', 'roller', 'stepup', 'tabletop'];
  let ci = 0, i = 12;
  const straightAt = (j: number): boolean => Math.abs(kap[j % n]) < 1 / 55;
  while (i < n - 10) {
    const kind = cycle[ci % cycle.length], len = Math.ceil(FEATURE_LEN[kind] / STEP);
    const lead = spec.kind === 'supercross' ? 5 : 10, tail = spec.kind === 'supercross' ? 4 : 7;
    let ok = true;
    for (let j = i - lead; j <= i + len + tail && ok; j++) if (!straightAt((j + n) % n) || j >= n - 6) ok = false;
    if (ok) {
      for (let j = 0; j <= len; j++) feat[i + j] = Math.max(feat[i + j], featureShape(kind, j / len, FEATURE_LEN[kind]));
      features.push({ kind, from: i, to: i + len });
      ci++;
      i += len + (spec.kind === 'supercross' ? 6 : 28);                                // room to land and set up for the next one
    } else i++;
  }
  return { spec, P, base, feat, berm, features, half: opts.half ?? 4, hash: new PathHash(P) };
}

/** the riding surface's height at point i, offset `off` along n */
export function motoY(D: MotoDesign, i: number, off: number): number {
  const b = D.berm[i], raise = b !== 0 && Math.sign(off) === Math.sign(b) ? Math.abs(off) * Math.abs(b) : 0;
  return D.base[i] + D.feat[i] + raise;
}

/** grade the ground along the course (not for supercross: the arena floor is already flat) */
export function carveMoto(g: HeightGrid, D: MotoDesign): { cut: number; filled: number } {
  return carveFormation(g, D.P, D.base, D.half + 2.5, 18, 0.22);
}

export interface MotoBuild { group: THREE.Group; surfaces: THREE.Mesh[]; circuit: { name: string; kind: string; xz: number[][]; y: number[] } }

/** the dirt ribbon (with the jump sides run down to the ground as skirts), course stakes and tape, hay bales on the berms, the start gate, a banner
 *  and a paddock. `ribbon: false` leaves the surface out (the dune course rides the dune field itself) */
export function buildMoto(D: MotoDesign, ground: (x: number, z: number) => number, opts: { ribbon?: boolean; lift?: number; paddock?: boolean; surfaceY?: (x: number, z: number) => number } = {}): MotoBuild {
  const M = venueMats();
  const group = new THREE.Group(); group.name = 'circuit:venue_' + D.spec.id;
  const P = D.P, n = P.length, lift = opts.lift ?? 0.08;
  const surfaces: THREE.Mesh[] = [];
  const at = (i: number, off: number, y?: number): THREE.Vector3 => new THREE.Vector3(P[i].x + P[i].nx * off, y ?? motoY(D, i, off) + lift, P[i].z + P[i].nz * off);
  const yOn = (i: number, off: number): number => (opts.surfaceY ? opts.surfaceY(P[i].x + P[i].nx * off, P[i].z + P[i].nz * off) : motoY(D, i, off) + lift);
  if (opts.ribbon !== false) {
    const s = new Strip(), rows: number[] = [];
    const H = D.half;
    for (let k = 0; k <= n; k++) {
      const i = k % n, f = D.feat[i];
      const skirt = 1.2 + f * 1.6;                                                   // a jump's sides fall to the ground at about 30 degrees
      const cols = [-H - skirt, -H, -H * 0.5, 0, H * 0.5, H, H + skirt];
      rows.push(s.row(cols.map((off, c) => {
        const edge = c === 0 || c === cols.length - 1;
        // the skirt's outer edge lies on the drawn terrain, so the ribbon runs down into the ground without a jagged seam
        const p = edge ? at(i, off, ground(P[i].x + P[i].nx * off, P[i].z + P[i].nz * off) + 0.03) : at(i, off);
        const shade = edge ? 0xbdb6a8 : c === 3 ? 0xd2cabe : Math.abs(c - 3) === 1 ? 0xeee8de : 0xf6f2ea;
        return { x: p.x, y: p.y, z: p.z, u: off / 6, v: P[i].s / 6, c: shade };
      })));
    }
    for (let k = 0; k < n; k++) s.join(rows[k], rows[k + 1], 7, true);
    const mesh = s.mesh(M.dirt, 'moto ribbon ' + D.spec.id); mesh.castShadow = true;
    group.add(mesh); surfaces.push(mesh);
  }
  // stakes every 8 m both sides, orange and white, with tape between them at knee height
  const kit = new DetailBatch('Motocross course ' + D.spec.id);
  const tape = new Strip();
  for (const side of [-1, 1]) {
    let prev: number | null = null;
    for (let i = 0; i < n; i += 4) {
      const off = side * (D.half + 1.5 + D.feat[i] * 1.6 + Math.max(0, side * Math.sign(D.berm[i])) * 1.2);
      const p = at(i, off, 0), y = Math.max(ground(p.x, p.z), yOn(i, off) - 0.1);
      kit.box(p.x, y + 0.5, p.z, 0.07, 1.0, 0.07, (i / 4) % 2 ? 0xff7a1a : 0xf2f2f2);
      const r = tape.row([{ x: p.x, y: y + 0.72, z: p.z, u: 0, v: 0, c: (i / 4) % 2 ? 0xff7a1a : 0xf2f2f2 }, { x: p.x, y: y + 0.8, z: p.z, u: 0, v: 1, c: (i / 4) % 2 ? 0xff7a1a : 0xf2f2f2 }]);
      if (prev !== null) tape.join(prev, r, 2, false);
      prev = r;
    }
  }
  const tapeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });
  group.add(tape.mesh(tapeMat, 'course tape'));
  // hay bales along the outside of the berms
  for (let i = 0; i < n; i += 3) {
    if (Math.abs(D.berm[i]) < 0.12) continue;
    const off = Math.sign(D.berm[i]) * (D.half + 2.6);
    const p = at(i, off, 0), y = Math.max(ground(p.x, p.z), yOn(i, off * 0.95) - 0.2);
    frameAt(kit, p.x, y, p.z, Math.atan2(P[i].tx, P[i].tz));
    kit.box(0, 0.3, 0, 0.55, 0.6, 1.25, 0xd8bf6a);
    frameAt(kit, 0, 0, 0, 0);
  }
  // the start gate: a steel frame across the course with the gate drop and the starting banner
  {
    const i = 0, yaw = Math.atan2(P[i].tx, P[i].tz), y = yOn(i, 0);
    frameAt(kit, P[i].x, y, P[i].z, yaw);
    const w = D.half * 2 + 3;
    for (const sx of [-1, 1]) kit.beam([sx * w / 2, 0, 0], [sx * w / 2, 7.2, 0], 0.35, 0x2c3138);
    kit.beam([-w / 2, 7.2, 0], [w / 2, 7.2, 0], 0.4, 0x2c3138);
    for (let k = -Math.floor(D.half); k <= Math.floor(D.half); k += 1) kit.box(k, 0.03, 1.2, 0.85, 0.06, 0.6, 0x9aa1a7, 1);   // the gates, dropped: the line is ridden over on every lap
    frameAt(kit, 0, 0, 0, 0);
    const sign = signBoard(D.spec.name.toUpperCase(), w, 1.8, '#1b0a06', '#ffffff', '#ff7a1a');
    sign.position.set(P[i].x, y + 6.1, P[i].z); sign.rotation.y = yaw;
    group.add(sign);
  }
  // the paddock beside the start: team rigs, awnings and a few flags
  if (opts.paddock !== false) {
    const i = Math.floor(n * 0.97), side = -Math.sign(D.berm[i] || 1) || 1;
    for (let k = 0; k < 5; k++) {
      const off = side * (D.half + 26 + (k % 2) * 16), j = (i + k * 9) % n, p = at(j, off, 0), y = ground(p.x, p.z), yaw = Math.atan2(P[j].tx, P[j].tz);
      frameAt(kit, p.x, y, p.z, yaw);
      kit.box(0, 1.9, 0, 2.5, 3.6, 12, [0xf2f2f2, 0x1d1d22, 0xd7262e, 0x2a5aa8, 0xf2c200][k], 1);            // the rig
      kit.box(2.6, 2.6, 0, 2.6, 0.12, 9, 0xe8e8e8);                                                          // its awning
      for (const z of [-4.2, 4.2]) kit.beam([3.8, 0, z], [3.8, 2.6, z], 0.08, 0x9aa1a7);
    }
    frameAt(kit, 0, 0, 0, 0);
  }
  group.add(kit.build());
  // the circuit for events and the AI: the line every 6 m with the riding height
  const xz: number[][] = [], y: number[] = [];
  for (let i = 0; i < n; i += 3) { xz.push([Math.round(P[i].x * 10) / 10, Math.round(P[i].z * 10) / 10]); y.push(Math.round(yOn(i, 0) * 100) / 100); }
  return { group, surfaces, circuit: { name: D.spec.name, kind: D.spec.kind === 'supercross' ? 'supercross' : 'motocross', xz, y } };
}

/** on the course (within its ribbon and skirts) */
export function motoNear(D: MotoDesign, x: number, z: number, pad: number): boolean {
  const h = D.hash.nearest(x, z, D.half + 8 + pad);
  return h.i >= 0 && h.d <= D.half + 2 + D.feat[h.i] * 1.6 + pad;
}

/** the supercross loop inside the arena floor, in the arena's local frame (x along its width, z along its depth), from the waypoints rounded off */
export function supercrossLoop(cx: number, cz: number, rot: number): P2[] {
  const W: [number, number][] = [
    [60, -50], [-50, -50], [-63, -50], [-63, -26], [-50, -26], [48, -26], [61, -26], [61, -2], [48, -2], [-50, -2], [-63, -2], [-63, 22], [-50, 22],
    [60, 22], [72, 22], [72, 10], [72, -38], [72, -50],
  ];
  let pts = W.map(([x, z]) => ({ x, z }));
  for (let it = 0; it < 3; it++) {                                                  // Chaikin corner cutting
    const out: P2[] = [];
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 }); }
    pts = out;
  }
  const c = Math.cos(rot), s = Math.sin(rot);
  return pts.map((p) => ({ x: cx + p.x * c + p.z * s, z: cz - p.x * s + p.z * c }));
}

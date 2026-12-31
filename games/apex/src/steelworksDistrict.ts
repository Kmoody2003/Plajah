import * as THREE from 'three';
import { bufferStop, distillationTower, flareStack, hortonSphere, manufacturingHall, railTrack, relayHut, signalGantry, storageTank, wagon, bulkWarehouse } from './library/industrial';
import { floodMast } from './library/port';
import { Kit, mat, PAL, seeded } from './library/kit';
import {
  blastFurnace, bofShop, canteen, carGeometry, chimney, cokeOvenBattery, coilCar, coilStock, coolingTower, forklift, fuelTanks, gantryCrane, gasHolder, gatehouse,
  grabUnloader, grandstand, hazardSign, marshalPost, oreCar, rollingMill, semiTruck, slagPotCar, stackerReclaimer, stockPile, switcherLoco, torpedoCar,
  transformerYard, waterTower, weighbridge, worksOffice,
} from './library/steelworks';
import type { WorksEnd, WorksItem, WorksLine, WorksLot, WorksManifest } from './ironworksAudit';
import { concreteStructMat } from './industrialCircuit';
const _loadAsph = (f: string, srgb: boolean): THREE.Texture => {
  const tx = new THREE.TextureLoader().load(`/games/apex/tex/bld/${f}`);
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tx.anisotropy = 4;
  return tx;
};
/** a solid for the world's collision (region.ts adds them to worldPhys) */
export interface DistrictSolid { x: number; z: number; hw: number; hd: number; rot: number; kind: 'building' | 'pillar' | 'car' }

/**
 * The Ironworks as an integrated steelworks (Kenne's North Harbor Circuit II): the race runs through a working plant laid out by its process flow.
 *  - Ore and coal terminal on the east quay: grab unloaders on the two piers over the bulk carriers, the pier belts to a quay belt, stacker-reclaimers on
 *    their runways between the ore, coal and flux piles.
 *  - The charging conveyor from the stockyard over the course (a gallery bridge at the esses exit) to the blast furnace top; the coal conveyor over the
 *    diagonal to the coke oven battery in the harbour hairpin.
 *  - Ironmaking (blast furnace, stoves, downcomer, dust catcher, cast house) and the hot-metal line in front of it: torpedo cars to the BOF shop, slag pots.
 *  - The BOF shop, the slab yard, the hot strip mill (long and low, roof monitor) and its coil yard under two gantry cranes; coil cars on the dispatch siding,
 *    trucks at the loading bays, and the dispatch gate onto the public road (the course, closed for the race).
 *  - The power plant (BF gas: a pipe bridge over the diagonal, cooling tower, chimney), the gas holder and flare, fuel tanks, transformer yards.
 *  - The gate side by the start: gatehouse, weighbridge, offices, canteen, car park.
 *  - The west side: engineering shops along the underpass straight, the oxygen plant, the slag bank by the old quarry, the exchange sidings on the
 *    Port Branch under the bridge (turnouts and buffer stops), light towers, signs, bollards, puddles and oil.
 * Every piece stands clear of the course (14 m from its line: the barriers, a margin), of the water, the streets, the railway and every other lot; lines
 * that meet the course either bridge it (galleries and pipes 7 m and more over the road, no support on it) or end at a gate in the race barrier.
 * The whole plant is listed in a manifest (src/ironworksAudit.ts checks it).
 */
export interface SteelOpts {
  route: number[][]; sectors: Record<string, number[]>;
  ground: (x: number, z: number) => number;
  water: (x: number, z: number) => boolean;
  /** something already stands or runs here (a course with `r` metres to spare, a street, a building) */
  blocked: (x: number, z: number, r: number) => boolean;
  /** the Port Branch near the course bridge (the exchange sidings line up with it) */
  rail?: { x: number; z: number; dx: number; dz: number };
  /** the course as built (its smoothed line) and its finished surface height at each point */
  course: { x: number; z: number }[];
  courseY: (i: number) => number;
  /** the port's piers (the ore and coal piers) */
  piers?: { x: number; z: number; len: number; w: number }[];
  /** the level of the port platform (deck tops) */
  deckY?: number;
}

/** where the works stands: city and port pieces inside these outlines give way to it (region.ts) */
export const STEEL_CLEAR: number[][][] = [
  [[3835, 160], [4112, 160], [4112, 800], [4030, 760], [3860, 525]],                      // ore and coal terminal (north of the diagonal)
  [[3575, 530], [3860, 530], [4175, 950], [4130, 1012], [3575, 1012]],                    // ironmaking, steelmaking, rolling, the hairpin
];
/** buildings that do not belong inside a steelworks (a hay barn, a pizza kitchen) */
export const STEEL_MISFIT = /barn|farm|diner|pizza|strip-mall|car-wash|garden|hardware|tractor|equipment-shed|self-stor|stable|coop/i;
export function inPolygon(poly: number[][], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export const inSteelClear = (x: number, z: number): boolean => STEEL_CLEAR.some((p) => inPolygon(p, x, z));

type Rect = { x: number; z: number; hw: number; hd: number; c: number; s: number };
type V3 = [number, number, number];

export interface Steelworks {
  group: THREE.Group;
  /** the race's own furniture (grandstands, marshal posts): shown while the circuit is raced (behind the barriers: not solid) */
  raceDress: THREE.Group;
  /** catch fence runs on the race barriers in front of the grandstands (points on the barrier line at the road surface) */
  fenceRuns: { x: number; y: number; z: number }[][];
  counts: Record<string, number>;
  at: Record<string, [number, number][]>;
  solids: DistrictSolid[];
  lots: Rect[];
  manifest: WorksManifest;
}

export function buildSteelworks(o: SteelOpts): Steelworks {
  const group = new THREE.Group(); group.name = 'ironworks-steelworks';
  const raceDress = new THREE.Group(); raceDress.name = 'ironworks-race-dress';
  const counts: Record<string, number> = {}, at: Record<string, [number, number][]> = {};
  const solids: DistrictSolid[] = [], placed: Rect[] = [];
  const manifest: WorksManifest = { items: [], lines: [], lots: [] };
  const fenceRuns: { x: number; y: number; z: number }[][] = [];
  const rnd = seeded(5813);
  const padMat = concreteStructMat(false);
  const count = (k: string, x: number, z: number): void => { counts[k] = (counts[k] ?? 0) + 1; (at[k] ??= []).push([Math.round(x), Math.round(z)]); };
  const P = o.course, n = P.length;
  // ---- the course: nearest point and distance (12 m hash) ----
  const CELL = 12, hash = new Map<number, number[]>();
  P.forEach((p, i) => { const k = Math.floor(p.x / CELL) * 100003 + Math.floor(p.z / CELL); let a = hash.get(k); if (!a) hash.set(k, a = []); a.push(i); });
  const nearCourse = (x: number, z: number, reach = 60): { i: number; d: number } => {
    let bi = -1, bd = Infinity; const r = Math.ceil(reach / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (const j of hash.get((cx + a) * 100003 + cz + b) ?? []) { const d = Math.hypot(P[j].x - x, P[j].z - z); if (d < bd) { bd = d; bi = j; } }
    return { i: bi, d: bd };
  };
  const tanAt = (i: number): [number, number] => { const a = P[(i - 1 + n) % n], b = P[(i + 1) % n], L = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / L, (b.z - a.z) / L]; };

  // ---- lots ----
  const footprint = (obj: THREE.Object3D): THREE.Box3 => { obj.rotation.set(0, 0, 0); obj.position.set(0, 0, 0); obj.updateMatrixWorld(true); return new THREE.Box3().setFromObject(obj); };
  const lotRect = (b: THREE.Box3, x: number, z: number, ry: number, m: number): Rect => {
    const c = Math.cos(ry), sn = Math.sin(ry), lx = (b.min.x + b.max.x) / 2, lz = (b.min.z + b.max.z) / 2;
    return { x: x + lx * c + lz * sn, z: z - lx * sn + lz * c, hw: (b.max.x - b.min.x) / 2 + m, hd: (b.max.z - b.min.z) / 2 + m, c, s: sn };
  };
  const overlap = (A: Rect, B: Rect): boolean => {
    const ax = [[A.c, -A.s], [A.s, A.c]], bx = [[B.c, -B.s], [B.s, B.c]], dx = B.x - A.x, dz = B.z - A.z;
    for (const [ux, uz] of [...ax, ...bx]) {
      const ra = A.hw * Math.abs(ax[0][0] * ux + ax[0][1] * uz) + A.hd * Math.abs(ax[1][0] * ux + ax[1][1] * uz);
      const rb = B.hw * Math.abs(bx[0][0] * ux + bx[0][1] * uz) + B.hd * Math.abs(bx[1][0] * ux + bx[1][1] * uz);
      if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
    }
    return true;
  };
  const rectPts = (r: Rect, step = 6): [number, number][] => {
    const out: [number, number][] = [], nx = Math.max(2, Math.ceil((r.hw * 2) / step)), nz = Math.max(2, Math.ceil((r.hd * 2) / step));
    for (let a = 0; a <= nx; a++) for (let e = 0; e <= nz; e++) { const lx = -r.hw + (2 * r.hw * a) / nx, lz = -r.hd + (2 * r.hd * e) / nz; out.push([r.x + lx * r.c + lz * r.s, r.z - lx * r.s + lz * r.c]); }
    return out;
  };
  const inRect = (r: Rect, x: number, z: number, pad = 0): boolean => { const dx = x - r.x, dz = z - r.z, lx = dx * r.c - dz * r.s, lz = dx * r.s + dz * r.c; return Math.abs(lx) <= r.hw + pad && Math.abs(lz) <= r.hd + pad; };
  /** keep-outs that are not lots (the galleries' and pipes' corridors, the runways): checked by site() like lots */
  const keepOuts: Rect[] = [];
  const railRect = ((): Rect | null => { if (!o.rail) return null; const { x, z, dx, dz } = o.rail, L = Math.hypot(dx, dz) || 1; return { x, z, hw: 17, hd: 230, c: dz / L, s: dx / L }; })();
  const MAX_FALL = 3.4;
  /** may a lot (`r`, already grown by its yard) stand: clear of the water, the course (14 m from its line), streets, buildings, the other lots */
  const siteRect = (r: Rect, courseR = 6): { lo: number; hi: number } | null => {
    if (placed.some((p) => overlap(p, r)) || keepOuts.some((p) => overlap(p, r))) return null;
    if (railRect && overlap(r, railRect)) return null;
    let lo = Infinity, hi = -Infinity;
    for (const [px, pz] of rectPts(r)) {
      if (o.water(px, pz) || o.blocked(px, pz, courseR)) return null;
      const g = o.ground(px, pz); lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    if (!Number.isFinite(lo) || hi - lo > MAX_FALL) return null;
    return { lo, hi };
  };
  /** stand a piece on its lot: a concrete yard pad level with the highest ground under it (its sides go into the ground on the low side) */
  const put = (obj: THREE.Object3D, b: THREE.Box3, x: number, z: number, ry: number, g: { lo: number; hi: number }, kind: string, opts: { yard?: number; solid?: DistrictSolid['kind'] | null; front?: boolean; over?: string[]; door?: number; h?: number; id?: string; parent?: THREE.Group } = {}): WorksItem => {
    const yard = opts.yard ?? 4, y = g.hi + 0.12, r = lotRect(b, x, z, ry, yard);
    obj.position.set(x, y, z); obj.rotation.set(0, ry, 0); (opts.parent ?? group).add(obj);
    const depth = y - g.lo + 0.5, pad = new THREE.Mesh(new THREE.BoxGeometry(r.hw * 2, depth, r.hd * 2), padMat);
    pad.position.set(r.x, y - depth / 2, r.z); pad.rotation.y = ry; pad.receiveShadow = true; pad.name = 'steelworks-lot-pad'; (opts.parent ?? group).add(pad);
    placed.push(r);
    const s = lotRect(b, x, z, ry, 0);
    if (opts.solid !== null && opts.parent !== raceDress) solids.push({ x: s.x, z: s.z, hw: s.hw, hd: s.hd, rot: ry, kind: opts.solid ?? 'building' });
    count(kind, x, z);
    const it: WorksItem = { id: opts.id ?? `${kind}-${counts[kind]}`, kind, x: s.x, z: s.z, hw: s.hw, hd: s.hd, rot: ry, y, gLo: g.lo, gHi: g.hi, padded: true, h: b.max.y, over: opts.over, door: opts.door };
    if (opts.front) it.front = [Math.sin(ry), Math.cos(ry)];
    manifest.items.push(it);
    return it;
  };
  /** look for a site near (ax, az) on rings out to `radius`, the piece turned `ry` (and the alternatives in `turns`); the first clear one wins */
  const find = (make: () => THREE.Object3D, ax: number, az: number, ry: number, kind: string, opts: { radius?: number; step?: number; yard?: number; turns?: number[]; courseR?: number } & Parameters<typeof put>[7] = {}): { it: WorksItem; obj: THREE.Object3D } | null => {
    const obj = make(), b = footprint(obj), yard = opts.yard ?? 4, step = opts.step ?? 6, R = opts.radius ?? 60;
    for (let ring = 0; ring * step <= R; ring++) {
      const k = ring === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * ring * step) / step));
      for (let q = 0; q < k; q++) {
        const a = (q / k) * Math.PI * 2, x = ax + Math.cos(a) * ring * step, z = az + Math.sin(a) * ring * step;
        for (const t of opts.turns ?? [ry]) {
          const g = siteRect(lotRect(b, x, z, t, yard), opts.courseR);
          if (g) return { it: put(obj, b, x, z, t, g, kind, opts), obj };
        }
      }
    }
    return null;
  };

  // ---- world-space builders (lines): one kit at the origin, merged with the rest ----
  const kw = new Kit('steelworks-lines'); group.add(kw.g);
  const frame = mat(PAL.darkSteel, 0.6, 0.5), galv = mat(PAL.galvanized, 0.5, 0.5), gallery = mat(0x8e9396, 0.7, 0.35), conc = mat(PAL.concrete, 0.88);
  const boxAlong = (a: V3, b: V3, w: number, h: number, m: THREE.Material): THREE.Mesh => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 0.01;
    const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, L), m);
    me.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    me.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0, 'YXZ');
    me.castShadow = true; me.receiveShadow = true; kw.g.add(me); return me;
  };
  const clearOfCourse = (x: number, z: number, r: number): boolean => nearCourse(x, z, 40).d > 8 + r;
  /** an elevated conveyor gallery through 3D points: the enclosed belt box, trestles (A-frames) every ~24 m where the ground is free (never on the course
   *  or its barriers: the span over the track is a truss), a transfer tower at each end that is not a machine */
  const conveyor = (id: string, pts: V3[], ends: [WorksEnd, WorksEnd], opts: { towers?: [boolean, boolean]; w?: number } = {}): WorksLine => {
    const supports: [number, number][] = [], W = opts.w ?? 3.2;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      boxAlong(a, b, W, 2.6, gallery);
      boxAlong([a[0], a[1] - 1.45, a[2]], [b[0], b[1] - 1.45, b[2]], W + 0.4, 0.3, frame);                    // walkway floor / truss chord
      const L = Math.hypot(b[0] - a[0], b[2] - a[2]), k = Math.max(1, Math.round(L / 24));
      for (let j = i === 0 ? 1 : 0; j < k; j++) {
        const t = j / k, x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t, y = a[1] + (b[1] - a[1]) * t - 1.6;
        if (!clearOfCourse(x, z, 3) || o.water(x, z)) continue;
        const g = o.ground(x, z), ux = (b[2] - a[2]) / (L || 1), uz = -(b[0] - a[0]) / (L || 1);
        for (const s of [-1, 1]) kw.beam([x + ux * s * 3.2, g, z + uz * s * 3.2], [x + ux * s * 1.4, y, z + uz * s * 1.4], 0.35, frame);
        kw.slab(x, y - 0.3, z, 0.6, 0.3, 0.6, frame);
        for (let yy = g + 5; yy < y - 2; yy += 6) kw.beam([x + ux * 2.9, yy, z + uz * 2.9], [x - ux * 2.9, yy, z - uz * 2.9], 0.12, frame);
        supports.push([x, z]);
      }
    }
    (opts.towers ?? [false, false]).forEach((on, e) => {
      if (!on) return;
      const p = e === 0 ? pts[0] : pts[pts.length - 1], g = o.ground(p[0], p[2]);
      kw.slab(p[0], g, p[2], 7, p[1] + 3 - g, 7, gallery); kw.slab(p[0], p[1] + 3, p[2], 7.6, 0.4, 7.6, frame);
      supports.push([p[0], p[2]]);
    });
    const ln: WorksLine = { id, kind: 'conveyor', pts, ends, supports };
    manifest.lines.push(ln); count('conveyor', pts[0][0], pts[0][2]);
    return ln;
  };
  /** a pipe rack through 3D points (its top tier at y): portal frames every ~8 m on the ground (none on the course: there it spans as a pipe bridge),
   *  three pipes */
  const pipeRun = (id: string, pts: V3[], ends: [WorksEnd, WorksEnd]): WorksLine => {
    const supports: [number, number][] = [], pm = [galv, mat(0xb8a24a, 0.5, 0.4), mat(0x8a3a2c, 0.6, 0.3)];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]), ux = (b[2] - a[2]) / (L || 1), uz = -(b[0] - a[0]) / (L || 1);
      for (let p = 0; p < 3; p++) { const off = (p - 1) * 1.1; boxAlong([a[0] + ux * off, a[1] + 0.5, a[2] + uz * off], [b[0] + ux * off, b[1] + 0.5, b[2] + uz * off], 0.55 + (p === 1 ? 0.35 : 0), 0.55 + (p === 1 ? 0.35 : 0), pm[p]); }
      const k = Math.max(1, Math.round(L / 9));
      for (let j = i === 0 ? 0 : 1; j <= k; j++) {
        const t = j / k, x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t, y = a[1] + (b[1] - a[1]) * t;
        if (!clearOfCourse(x, z, 2.5) || o.water(x, z)) continue;
        const g = o.ground(x, z);
        for (const s of [-1, 1]) kw.slab(x + ux * s * 1.9, g, z + uz * s * 1.9, 0.35, y - g, 0.35, frame);
        boxAlong([x + ux * 2.1, y, z + uz * 2.1], [x - ux * 2.1, y, z - uz * 2.1], 0.3, 0.3, frame);
        supports.push([x, z]);
      }
    }
    const ln: WorksLine = { id, kind: 'pipe', pts, ends, supports };
    manifest.lines.push(ln); count('pipe rack', pts[0][0], pts[0][2]);
    return ln;
  };
  /** works railway through ground points (x, z): ballasted track pieces per segment on the ground, a buffer stop at a 'buffer' end; the line is cut short
   *  (with a buffer stop) where it would meet the course, the water or a lot it does not serve */
  const railLine = (id: string, xz: number[][], ends: [WorksEnd, WorksEnd], through: string[] = []): WorksLine | null => {
    const throughRects = manifest.items.filter((i) => through.includes(i.id)).map((i) => ({ x: i.x, z: i.z, hw: i.hw, hd: i.hd, c: Math.cos(i.rot), s: Math.sin(i.rot) }));
    const ok = (x: number, z: number): boolean => !o.water(x, z) && clearOfCourse(x, z, 4) && !o.blocked(x, z, 1.5) && !placed.some((r) => inRect(r, x, z, -0.5) && !throughRects.some((t) => inRect(t, x, z, 5)));
    // densify and cut at the first bad point
    const pts: number[][] = [];
    let cut = false;
    for (let i = 0; i < xz.length - 1 && !cut; i++) {
      const a = xz[i], b = xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 15));
      for (let j = i === 0 ? 0 : 1; j <= k; j++) { const t = j / k, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; if (!ok(x, z)) { cut = true; break; } pts.push([x, z]); }
    }
    if (pts.length < 2) return null;
    const P3: V3[] = pts.map(([x, z]) => [x, o.ground(x, z), z]);
    for (let i = 0; i < P3.length - 1; i++) {
      const a = P3[i], b = P3[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]); if (L < 0.5) continue;
      const t = railTrack(L + 0.3), yaw = Math.atan2(b[0] - a[0], b[2] - a[2]), slope = Math.atan2(a[1] - b[1], L);
      t.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.12, (a[2] + b[2]) / 2); t.rotation.set(slope, yaw, 0, 'YXZ'); group.add(t);
    }
    const e: [WorksEnd, WorksEnd] = [ends[0], cut ? { t: 'buffer' } : ends[1]];
    e.forEach((end, k) => {
      if (end.t !== 'buffer') return;
      const p = k === 0 ? P3[0] : P3[P3.length - 1], q = k === 0 ? P3[1] : P3[P3.length - 2];
      const bs = bufferStop(); bs.position.set(p[0], p[1] + 0.33, p[2]); bs.rotation.y = Math.atan2(q[0] - p[0], q[2] - p[2]) + Math.PI; group.add(bs); count('buffer stop', p[0], p[2]);
    });
    const ln: WorksLine = { id, kind: 'rail', pts: P3.map((p) => [p[0], p[1] + 0.33, p[2]] as V3), ends: e, through, supports: [] };
    for (let i = 0; i < P3.length - 1; i++) { const a = P3[i], b = P3[i + 1], ry = Math.atan2(b[0] - a[0], b[2] - a[2]); keepOuts.push({ x: (a[0] + b[0]) / 2, z: (a[2] + b[2]) / 2, hw: 3.5, hd: Math.hypot(b[0] - a[0], b[2] - a[2]) / 2 + 1, c: Math.cos(ry), s: Math.sin(ry) }); }   // nothing is built on the track
    manifest.lines.push(ln); count('works railway', P3[0][0], P3[0][2]);
    return ln;
  };
  /** stand rolling stock on a rail line at distance s along it (wheels on the railhead) */
  const onRail = (ln: WorksLine, s: number, car: THREE.Group, kind: string): boolean => {
    let acc = 0;
    for (let i = 0; i < ln.pts.length - 1; i++) {
      const a = ln.pts[i], b = ln.pts[i + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (acc + L >= s) { const t = (s - acc) / (L || 1); car.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 0.42, a[2] + (b[2] - a[2]) * t); car.rotation.set(Math.atan2(a[1] - b[1], L), Math.atan2(b[0] - a[0], b[2] - a[2]), 0, 'YXZ'); group.add(car); count(kind, car.position.x, car.position.z); return true; }
      acc += L;
    }
    return false;
  };
  const lineLen = (ln: WorksLine): number => { let L = 0; for (let i = 0; i < ln.pts.length - 1; i++) L += Math.hypot(ln.pts[i + 1][0] - ln.pts[i][0], ln.pts[i + 1][2] - ln.pts[i][2]); return L; };
  const asphalt = new THREE.MeshStandardMaterial({
    color: 0x9ea0a2,
    map: _loadAsph('ground_asphalt_dry_base.jpg', true),
    normalMap: _loadAsph('ground_asphalt_dry_nrm.jpg', false),
    roughnessMap: _loadAsph('ground_asphalt_dry_rgh.jpg', false),
    roughness: 0.90,
    metalness: 0.04,
  }), paintW = mat(0xe8e6de, 0.7), paintY = mat(PAL.safetyYellow, 0.6);
  /** an access road (7 m) on the ground through (x, z) points: the surface a hand's breadth over the yard, a dashed centre line */
  const road = (id: string, xz: number[][], ends: [WorksEnd, WorksEnd], w = 7): WorksLine => {
    const pos: number[] = [], idx: number[] = [], dense: number[][] = [];
    for (let i = 0; i < xz.length - 1; i++) { const a = xz[i], b = xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 5)); for (let j = 0; j < k; j++) dense.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); }
    dense.push(xz[xz.length - 1]);
    dense.forEach(([x, z], i) => {
      const a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      for (const s of [-1, 1]) { const px = x + nx * s * w / 2, pz = z + nz * s * w / 2; pos.push(px, o.ground(px, pz) + 0.07, pz); }
      if (i) { const q = (i - 1) * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      if (i % 3 === 1 && i < dense.length - 1) { const g = o.ground(x, z) + 0.09; boxAlong([x - (b[0] - a[0]) / L * 1.2, g, z - (b[1] - a[1]) / L * 1.2], [x + (b[0] - a[0]) / L * 1.2, g, z + (b[1] - a[1]) / L * 1.2], 0.14, 0.02, paintW); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const uv: number[] = []; for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] / 6, pos[i + 2] / 6); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const me = new THREE.Mesh(g, asphalt); me.receiveShadow = true; me.name = 'steelworks-road'; group.add(me);
    for (let i = 0; i < xz.length - 1; i++) { const a = xz[i], b = xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), ry = Math.atan2(b[0] - a[0], b[1] - a[1]); keepOuts.push({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, hw: w / 2 + 1, hd: L / 2, c: Math.cos(ry), s: Math.sin(ry) }); }
    const ln: WorksLine = { id, kind: 'road', pts: dense.map(([x, z]) => [x, o.ground(x, z) + 0.07, z] as V3), ends };
    manifest.lines.push(ln); count('access road', xz[0][0], xz[0][1]);
    return ln;
  };
  /** a palisade fence (posts every 3 m, three rails) along ground points, skipping any stretch inside a lot or near the course */
  const fence = (id: string, xz: number[][]): void => {
    const runs: V3[][] = []; let cur: V3[] = [];
    for (let i = 0; i < xz.length - 1; i++) {
      const a = xz[i], b = xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / 3));
      for (let j = 0; j <= k; j++) {
        const x = a[0] + (b[0] - a[0]) * j / k, z = a[1] + (b[1] - a[1]) * j / k;
        const bad = !clearOfCourse(x, z, 6) || o.water(x, z) || o.blocked(x, z, 0.5) || placed.some((r) => inRect(r, x, z, 1));
        if (bad) { if (cur.length > 1) runs.push(cur); cur = []; } else cur.push([x, o.ground(x, z), z]);
      }
    }
    if (cur.length > 1) runs.push(cur);
    runs.forEach((run, ri) => {
      for (const p of run) kw.slab(p[0], p[1], p[2], 0.1, 2.4, 0.1, galv);
      for (let i = 0; i < run.length - 1; i++) for (const y of [0.3, 1.3, 2.3]) boxAlong([run[i][0], run[i][1] + y, run[i][2]], [run[i + 1][0], run[i + 1][1] + y, run[i + 1][2]], 0.05, 0.05, galv);
      manifest.lines.push({ id: `${id}-${ri}`, kind: 'fence', pts: run.map((p) => [p[0], p[1], p[2]] as V3), ends: [{ t: 'buffer' }, { t: 'buffer' }] });
      count('fence', run[0][0], run[0][2]);
    });
  };
  const light = (x: number, z: number, h = 30): void => {
    if (!clearOfCourse(x, z, 2) || o.water(x, z) || o.blocked(x, z, 1) || placed.some((r) => inRect(r, x, z, -1))) return;
    const g = floodMast(h); g.position.set(x, o.ground(x, z), z); group.add(g); count('light tower', x, z);
    manifest.items.push({ id: 'light-' + counts['light tower'], kind: 'light tower', x, z, hw: 0.8, hd: 0.8, rot: 0, y: o.ground(x, z), gLo: o.ground(x, z), gHi: o.ground(x, z) });
    solids.push({ x, z, hw: 0.8, hd: 0.8, rot: 0, kind: 'pillar' });
  };
  const deckY = o.deckY ?? 5;

  // ================= 1. the race furniture first (its stands claim their yards) =================
  // grandstands in the yards along the start straight and at the harbour hairpin, set back behind the barriers, front to the track
  const standAt = (i: number, side: number, len: number, rows: number, seed: number): void => {
    const [tx, tz] = tanAt(i), nx = -tz * side, nz = tx * side, gs = grandstand(seed, len, rows), b = footprint(gs);
    const ry = Math.atan2(-nx, -nz);
    for (let d = 15 + (b.max.z - b.min.z) / 2; d < 34; d += 2) {
      const x = P[i].x + nx * d, z = P[i].z + nz * d, r = lotRect(b, x, z, ry, 1.5), g = siteRect(r, 1);
      if (!g) continue;
      const it = put(gs, b, x, z, ry, g, 'grandstand', { yard: 1.5, parent: raceDress, solid: 'building' });
      it.front = [-nx, -nz];
      // the catch fence on the barrier in front of it, 15 m past each end
      const run: { x: number; y: number; z: number }[] = [], reach = len / 2 + 15;
      let k0 = 0, k1 = 0;
      while (k0 > -n / 2 && Math.hypot(P[(i + k0 - 1 + n) % n].x - P[i].x, P[(i + k0 - 1 + n) % n].z - P[i].z) < reach) k0--;
      while (k1 < n / 2 && Math.hypot(P[(i + k1 + 1) % n].x - P[i].x, P[(i + k1 + 1) % n].z - P[i].z) < reach) k1++;
      for (let k = k0; k <= k1; k++) {
        const j = (i + k + n) % n, [ux, uz] = tanAt(j), mx = -uz * side, mz = ux * side;
        run.push({ x: P[j].x + mx * 6.9, y: o.courseY(j), z: P[j].z + mz * 6.9 });
      }
      if (run.length > 1) fenceRuns.push(side < 0 ? run.reverse() : run);
      return;
    }
  };
  const iStart = nearCourse(o.route[0][0], o.route[0][1], 80).i;
  if (iStart >= 0) {
    for (const [k, side, len] of [[6, 1, 60], [6, -1, 60], [20, 1, 44], [20, -1, 44]] as const) standAt((iStart + k) % n, side, len, 10, 70 + k + side);
    const h = o.sectors.harbour; if (h) { const p = o.route[Math.floor((h[0] + h[1]) / 2) % o.route.length]; const j = nearCourse(p[0], p[1], 80).i; if (j >= 0) { standAt(j, 1, 40, 8, 81); standAt(j, -1, 40, 8, 82); } }
    const s = o.sectors.warehouse; if (s) { const p = o.route[10]; const j = nearCourse(p[0], p[1], 80).i; if (j >= 0) standAt(j, 1, 36, 8, 83); }
  }
  // marshal posts every ~300 m, alternating sides, just behind the barrier; catch fences in front of the stands (catchFence, region.ts) are listed for it
  {
    let acc = 0, side = 1;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n]; acc += Math.hypot(b.x - a.x, b.z - a.z);
      if (acc < 300) continue;
      acc = 0; side = -side;
      const [tx, tz] = tanAt(i), nx = -tz * side, nz = tx * side, mp = marshalPost(), bb = footprint(mp), ry = Math.atan2(-nx, -nz);
      for (const d of [9.6, 11, 12.5]) {
        const x = a.x + nx * d, z = a.z + nz * d;
        if (nearCourse(x, z, 30).d < d - 0.5 || o.water(x, z)) continue;
        const r = lotRect(bb, x, z, ry, 0.3);
        if (placed.some((p) => overlap(p, r)) || rectPts(r, 1.5).some(([px, pz]) => nearCourse(px, pz, 30).d < 8.6 || o.water(px, pz))) continue;
        const g = o.ground(x, z); put(mp, bb, x, z, ry, { lo: g, hi: g }, 'marshal post', { yard: 0.3, parent: raceDress, solid: 'pillar' });
        break;
      }
    }
  }

  // ================= 2. ore and coal terminal on the east quay =================
  const piers = o.piers ?? [];
  const unloaders: WorksItem[] = [];
  const pierBelts: WorksLine[] = [];
  piers.forEach((pr, pi) => {
    // the pier runs east from the quay (x .. x + len) at z; the ship lies along its south side: unloaders on the deck, booms south over the hold
    const x0 = pr.x, x1 = pr.x + pr.len, zc = pr.z, gauge = 9;
    const rails = [zc - gauge, zc + gauge].map((zz, k) => {
      const ln: WorksLine = { id: `pier${pi}-runway-${k}`, kind: 'craneRail', pts: [[x0 + 8, deckY + 0.1, zz], [x1 - 6, deckY + 0.1, zz]], ends: [{ t: 'buffer' }, { t: 'buffer' }] };
      kw.slab((x0 + x1) / 2 + 1, deckY, zz, x1 - x0 - 14, 0.18, 0.2, frame);
      for (const xe of [x0 + 8, x1 - 6]) kw.slab(xe, deckY, zz, 0.8, 0.9, 0.8, mat(PAL.red, 0.6));
      manifest.lines.push(ln); return ln;
    });
    for (const fx of [0.3, 0.62]) {
      const ux = x0 + 14 + (x1 - x0 - 28) * fx, un = grabUnloader(pi * 2 + (fx > 0.5 ? 1 : 0));
      un.position.set(ux, deckY, zc); un.rotation.y = 0; group.add(un); count('ship unloader', ux, zc);
      const it: WorksItem = { id: `unloader-${pi}-${fx > 0.5 ? 1 : 0}`, kind: 'unloader', x: ux, z: zc, hw: 8, hd: 10, rot: 0, y: deckY, gLo: deckY, gHi: deckY, onDeck: true, rails: rails[0].id, needsWater: true, front: [0, 1] };
      manifest.items.push(it); unloaders.push(it);
      solids.push({ x: ux - 7, z: zc - 9, hw: 1.3, hd: 1.7, rot: 0, kind: 'pillar' }); solids.push({ x: ux + 7, z: zc - 9, hw: 1.3, hd: 1.7, rot: 0, kind: 'pillar' });
      solids.push({ x: ux - 7, z: zc + 9, hw: 1.3, hd: 1.7, rot: 0, kind: 'pillar' }); solids.push({ x: ux + 7, z: zc + 9, hw: 1.3, hd: 1.7, rot: 0, kind: 'pillar' });
    }
    // the pier belt from under the unloaders' hoppers to the quay transfer tower at the pier root
    const qx = (piers[0]?.x ?? 4110) - 6, uOut = x0 + 14 + (x1 - x0 - 28) * 0.62;
    pierBelts.push(conveyor(`pier${pi}-belt`, [[uOut, deckY + 4, zc - 2], [qx, deckY + 4, zc - 2]], [{ t: 'item', id: unloaders[unloaders.length - 1].id }, { t: 'line', id: 'quay-belt' }], { towers: [false, true], w: 2.6 }));
  });
  // the stockyard: E-W piles either side of two stacker runways, the first runway on pier 0's line, the second north of it... laid out from the quay
  const yard: { runways: WorksLine[]; piles: WorksItem[]; belts: WorksLine[] } = { runways: [], piles: [], belts: [] };
  {
    const pz0 = piers[0]?.z ?? 330, xq = (piers[0]?.x ?? 4110) - 10;
    const runZ = [pz0, pz0 + 92];
    const pileKinds: [string, number][] = [['iron ore', 0x7c3f26], ['iron ore pellets', 0x5c5049], ['coking coal', 0x161616], ['limestone', 0xb9b6ae]];
    runZ.forEach((rz, ri) => {
      // the runway: from 12 m inside the quay west as far as the ground stays clear (the esses beyond)
      let xw = xq - 12;
      while (xw > xq - 230 && clearOfCourse(xw - 10, rz, 6) && clearOfCourse(xw - 10, rz - 34, 6) && clearOfCourse(xw - 10, rz + 34, 6) && !o.blocked(xw - 10, rz, 2) && !o.water(xw - 10, rz)) xw -= 4;
      const xe = xq - 12, len = xe - xw;
      if (len < 80) return;
      const ry: V3[] = [[xw, deckY + 0.1, rz - 3.5], [xe, deckY + 0.1, rz - 3.5]];
      const runway: WorksLine = { id: `stockyard-runway-${ri}`, kind: 'craneRail', pts: [[xw, deckY + 0.1, rz], [xe, deckY + 0.1, rz]], ends: [{ t: 'buffer' }, { t: 'buffer' }] };
      for (const dz of [-3.5, 3.5]) { kw.slab((xw + xe) / 2, o.ground((xw + xe) / 2, rz + dz), rz + dz, len, 0.2, 0.25, frame); for (const xx of [xw, xe]) kw.slab(xx, o.ground(xx, rz + dz), rz + dz, 0.8, 0.9, 0.8, mat(PAL.red, 0.6)); }
      void ry;
      manifest.lines.push(runway); yard.runways.push(runway);
      keepOuts.push({ x: (xw + xe) / 2, z: rz, hw: len / 2 + 4, hd: 40, c: 1, s: 0 });
      // the yard belt beside the runway (low, on stools)
      const belt: V3[] = [[xq + 4, deckY + 1.4, rz + 6], [xw - 5, deckY + 1.4, rz + 6]];
      boxAlong(belt[0], belt[1], 1.6, 0.6, mat(PAL.black, 0.7, 0.4)); for (let x = xw + 6; x < xe; x += 10) kw.slab(x, deckY, rz + 6, 1.8, 1.1, 0.3, frame);
      const yb: WorksLine = { id: `yard-belt-${ri}`, kind: 'conveyor', pts: belt, ends: [{ t: 'line', id: 'quay-belt' }, { t: 'buffer' }], supports: [] };
      kw.slab(xw - 5, deckY, rz + 6, 2.4, 2, 2.4, frame);                                                  // the tail pulley house
      manifest.lines.push(yb); yard.belts.push(yb);
      // piles either side
      for (const [k, side] of [[ri * 2, -1], [ri * 2 + 1, 1]] as const) {
        const [what, col] = pileKinds[k], pzc = rz + side * 20, pl = len - 16, pw = 24;
        const pile = stockPile(pl, pw, 10 + rnd() * 3, col, (lx, lz) => o.ground((xw + xe) / 2 + lx, pzc + lz) - deckY);
        pile.position.set((xw + xe) / 2, deckY, pzc); group.add(pile); count('stockpile', (xw + xe) / 2, pzc);
        const it: WorksItem = { id: `pile-${k}`, kind: 'stockpile', x: (xw + xe) / 2, z: pzc, hw: pl / 2, hd: pw / 2, rot: 0, y: deckY, gLo: deckY, gHi: deckY, over: ['kind:stacker'] };
        const g0 = o.ground(it.x, it.z); it.y = g0; it.gLo = g0; it.gHi = g0;
        manifest.items.push(it); yard.piles.push(it);
        void what;
      }
      // the stacker-reclaimer, partway along
      // the stacker-reclaimer parked near one end of its runway, its boom slewed out over the end of a pile with the bucket wheel resting in it
      const sx = ri ? xe - 16 : xw + 16, sr = stackerReclaimer(ri + 1), dx = ri ? -0.85 : 0.85, dz = ri ? 0.5 : -0.5;
      sr.position.set(sx, o.ground(sx, rz), rz); sr.rotation.y = Math.atan2(-dz, dx); group.add(sr); count('stacker-reclaimer', sx, rz);
      manifest.items.push({ id: `stacker-${ri}`, kind: 'stacker', x: sx, z: rz, hw: 4.5, hd: 5.5, rot: 0, y: o.ground(sx, rz), gLo: o.ground(sx, rz), gHi: o.ground(sx, rz), rails: runway.id, over: ['kind:stockpile'] });
      solids.push({ x: sx, z: rz, hw: 4.5, hd: 5.5, rot: 0, kind: 'pillar' });
    });
    // the quay belt along the quay from pier 1's root north to pier 0's root, past the runways' east ends
    if (piers.length) {
      const zs = piers.map((p) => p.z), z0 = Math.min(...zs, runZ[1] + 6), z1 = Math.max(...zs, runZ[0]);
      const qb = conveyor('quay-belt', [[xq + 4, deckY + 4, z1 - 2], [xq + 4, deckY + 4, z0 - 4]], [{ t: 'line', id: pierBelts[pierBelts.length - 1]?.id ?? '' }, { t: 'line', id: pierBelts[0]?.id ?? '' }], { w: 2.6 });
      keepOuts.push({ x: xq + 4, z: (z0 + z1) / 2, hw: 6, hd: (z1 - z0) / 2 + 6, c: 1, s: 0 });
      void qb;
    }
  }

  // ================= 3. ironmaking and steelmaking =================
  // true scale (the library pieces are modelled small): a blast furnace stands ~90 m to its top, a BOF shop's converter aisle ~60 m
  const BF_S = 1.6, BOF_S = 1.4;
  const scaled = (g: THREE.Group, k: number): THREE.Group => { g.scale.setScalar(k); return g; };
  const bf = find(() => scaled(blastFurnace(3), BF_S), 3800, 610, 0, 'blast furnace', { radius: 60, yard: 3, door: 9 * BF_S, front: true });
  const bof = find(() => scaled(bofShop(2), BOF_S), 3650, 600, 0, 'BOF shop', { radius: 50, yard: 3, door: 14 * BOF_S, front: true });
  // the stockyard's charging conveyor over the course to the furnace top
  if (bf && yard.runways.length) {
    const ch = bf.obj.userData.charge as V3, bx = bf.obj.position.x + ch[0] * BF_S, by = bf.obj.position.y + ch[1] * BF_S, bz = bf.obj.position.z + ch[2] * BF_S;
    const yb = yard.belts[yard.belts.length - 1], west = yb.pts[1];
    // a junction tower at the yard belt's tail, the gallery south over the course (where the esses run out onto the diagonal) and up to the top
    const jx = west[0], jz = west[2];
    let cx = jx, cz = bz - 70;
    // the crossing point: where the line from the junction to the furnace front meets the course, kept square-ish
    const mid: V3 = [cx, deckY + 24, cz];
    void mid;
    const path: V3[] = [[jx, deckY + 16, jz], [jx, deckY + 22, (jz + bz) / 2 - 10], [bx + 30, by - 12, bz - 18], [bx, by, bz - 2]];
    conveyor('charging-conveyor', path, [{ t: 'line', id: yb.id }, { t: 'item', id: bf.it.id }], { towers: [true, false] });
    yb.ends[1] = { t: 'line', id: 'charging-conveyor' };
    for (let i = 0; i < path.length - 1; i++) keepOuts.push({ x: (path[i][0] + path[i + 1][0]) / 2, z: (path[i][2] + path[i + 1][2]) / 2, hw: 4, hd: Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][2] - path[i][2]) / 2, c: Math.cos(Math.atan2(path[i + 1][0] - path[i][0], path[i + 1][2] - path[i][2])), s: Math.sin(Math.atan2(path[i + 1][0] - path[i][0], path[i + 1][2] - path[i][2])) });
    cx = 0; cz = 0;
  }
  // the hot-metal line in front of the cast house and the BOF's ladle doors: torpedo cars, slag pots, the switcher
  let hotLine: WorksLine | null = null;
  if (bf) {
    const zl = bf.it.z + bf.it.hd + 8, xa = (bof ? bof.it.x - bof.it.hw + 6 : bf.obj.position.x - 120), xb = bf.it.x + bf.it.hw + 6;
    hotLine = railLine('hot-metal-line', [[xa, zl], [xb, zl]], [{ t: 'buffer' }, { t: 'buffer' }]);
    if (hotLine) {
      const L = lineLen(hotLine), xbf = bf.obj.position.x - hotLine.pts[0][0];
      for (const s of [xbf - 14, xbf + 14]) onRail(hotLine, s, torpedoCar(s > xbf ? 3 : 1), 'torpedo car');
      if (bof) onRail(hotLine, bof.obj.position.x - hotLine.pts[0][0] + 22, torpedoCar(2), 'torpedo car');
      for (const s of [xbf + 34, xbf + 43]) if (s < L - 6) onRail(hotLine, s, slagPotCar(Math.round(s)), 'slag pot car');
      onRail(hotLine, Math.min(L - 10, xbf + 60), switcherLoco(1), 'switcher');
    }
  }
  // the slab yard between the BOF and the mill's furnace end
  const MILL_LEN = 250, hotZ = hotLine ? hotLine.pts[0][2] : (bf ? bf.it.z + bf.it.hd + 8 : 700);
  const mill = find(() => rollingMill(4, MILL_LEN, 50, 30), 3725, hotZ + 42, 0, 'hot strip mill', { radius: 40, yard: 3, door: 7, front: true });
  const slabYard = bof ? find(() => { const g = new THREE.Group(); g.name = 'slab-yard'; const sl: number[][] = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) sl.push([-15 + c * 10.5, 0, -4 + r * 4, 0]); g.add(coilStock([], sl)); return g; }, mill ? mill.obj.position.x - MILL_LEN / 2 + 40 : bof.obj.position.x, mill ? mill.it.z + mill.it.hd + 18 : bof.obj.position.z + 80, 0, 'slab yard', { radius: 30, yard: 2, solid: null }) : null;
  // the coil yard at the mill's run-out end: coils in rows under two gantry cranes on their runway, the dispatch siding through it
  let coilYard: { it: WorksItem; obj: THREE.Object3D } | null = null;
  if (mill) {
    const ex = mill.obj.position.x + MILL_LEN / 2 + 42, ez = mill.obj.position.z;
    coilYard = find(() => { const g = new THREE.Group(); g.name = 'coil-yard'; const k = new Kit('coil-yard-floor'); k.slab(0, 0, 0, 72, 0.15, 44, mat(PAL.darkConcrete, 0.9)); g.add(k.g); const coils: number[][] = []; for (let row = 0; row < 4; row++) for (let c = 0; c < 22; c++) { if ((row * 7 + c * 3) % 9 === 0) continue; const x = -31 + c * 2.95, z = -15 + row * 7 + (row > 1 ? 5 : 0); coils.push([x, 0.15, z, 0]); if (c % 2 && row % 2) coils.push([x + 1.47, 1.75, z, 0]); } g.add(coilStock(coils, [])); return g; }, ex, ez, 0, 'coil yard', { radius: 40, yard: 2, solid: 'building' });
    if (coilYard) {
      const cy = coilYard.obj.position, gY = o.ground(cy.x, cy.z);
      const runways = [-21, 21].map((dz, k) => { const z = cy.z + dz; kw.slab(cy.x, gY, z, 72, 0.25, 0.4, frame); const ln: WorksLine = { id: `coil-runway-${k}`, kind: 'craneRail', through: [coilYard!.it.id], pts: [[cy.x - 36, gY + 0.25, z], [cy.x + 36, gY + 0.25, z]], ends: [{ t: 'buffer' }, { t: 'buffer' }] }; for (const xx of [cy.x - 36, cy.x + 36]) kw.slab(xx, gY, z, 0.8, 0.9, 0.8, mat(PAL.red, 0.6)); manifest.lines.push(ln); return ln; });
      for (const fx of [-16, 18]) {
        const gc = gantryCrane(fx > 0 ? 2 : 1, 42, 16); gc.position.set(cy.x + fx, gY + 0.25, cy.z); gc.rotation.y = Math.PI / 2; group.add(gc); count('gantry crane', cy.x + fx, cy.z);
        manifest.items.push({ id: `gantry-${fx > 0 ? 1 : 0}`, kind: 'gantry crane', x: cy.x + fx, z: cy.z, hw: 4.5, hd: 24, rot: 0, y: gY + 0.25, gLo: gY, gHi: gY, rails: runways[0].id, over: [coilYard.it.id] });
      }
      // trucks loading coils on the yard's south side; forklifts
      for (let t = 0; t < 3; t++) { const tr = semiTruck(t + 4, t === 1 ? 'none' : 'coils'); const x = cy.x - 30 + t * 8.5, z = cy.z + 37; if (placed.some((r) => inRect(r, x, z, 1)) || !clearOfCourse(x, z, 6)) continue; tr.position.set(x, o.ground(x, z), z); tr.rotation.y = Math.PI; group.add(tr); count('truck', x, z); solids.push({ x, z, hw: 1.4, hd: 8.5, rot: Math.PI, kind: 'car' }); manifest.items.push({ id: `truck-${t}`, kind: 'truck', x, z: z - 0.5, hw: 1.3, hd: 8.2, rot: 0, y: o.ground(x, z), gLo: o.ground(x, z), gHi: o.ground(x, z) }); }
    }
  }
  // the dispatch siding: off the hot-metal line's east end, round into the coil yard, coil cars on it
  if (hotLine && coilYard) {
    const e = hotLine.pts[hotLine.pts.length - 1], cy = coilYard.obj.position;
    const d = railLine('dispatch-siding', [[e[0] - 12, e[2]], [Math.max(e[0], cy.x + 30), e[2] + 6], [cy.x + 46, e[2] + 22], [cy.x + 46, cy.z - 12], [cy.x + 36, cy.z - 4], [cy.x - 30, cy.z - 4]], [{ t: 'line', id: hotLine.id }, { t: 'buffer' }], [coilYard.it.id]);
    if (d) { const L = lineLen(d); for (let s = L - 12; s > L - 60 && s > 30; s -= 17) onRail(d, s, coilCar(Math.round(s)), 'coil car'); }
  }
  // the dispatch gate: the coil yard's road to the public road (the course), barred for the race
  if (coilYard) {
    const cy = coilYard.obj.position, nc = nearCourse(cy.x, cy.z + 60, 120);
    if (nc.i >= 0) { const q = P[nc.i], dx = q.x - cy.x, dz = q.z - cy.z, L = Math.hypot(dx, dz) || 1, stop = 12; road('dispatch-road', [[cy.x, cy.z + 26], [q.x - dx / L * stop, q.z - dz / L * stop]], [{ t: 'item', id: coilYard.it.id }, { t: 'course' }]); }
  }

  // ================= 4. coke ovens, gas, power =================
  // the hairpin: the coke oven battery square to the diagonal, its quench track, the gas holder and the BF gas flare toward the apex
  const diag = (o.sectors.container_port ?? [16, 20])[0];
  const da = o.route[diag % o.route.length], db = o.route[(diag + 1) % o.route.length], dL = Math.hypot(db[0] - da[0], db[1] - da[1]) || 1;
  const dux = (db[0] - da[0]) / dL, duz = (db[1] - da[1]) / dL, dRy = Math.atan2(-duz, dux);   // a piece's local x along the diagonal
  const coke = find(() => cokeOvenBattery(5, 130), 3985, 848, dRy, 'coke ovens', { radius: 70, yard: 3, turns: [dRy, dRy + Math.PI] });
  if (coke) {
    const p = coke.obj.position, ry = coke.obj.rotation.y, c = Math.cos(ry), s = Math.sin(ry);
    const w = (lx: number, lz: number): number[] => [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
    const q = railLine('quench-track', [w(-48, 12.5), w(70, 12.5)], [{ t: 'buffer' }, { t: 'buffer' }], [coke.it.id]);
    if (q) onRail(q, 40, oreCar(9), 'quench car');
    // coal from the coal pile's runway to the coal tower: over the diagonal
    const cin = coke.obj.userData.coalIn as V3, ct = w(cin[0], cin[2]);
    const coalBelt = yard.belts[1] ?? yard.belts[0];
    if (coalBelt) { const sx = coalBelt.pts[0][0] - 6, sz = coalBelt.pts[0][2]; conveyor('coal-conveyor', [[sx, deckY + 14, sz], [sx, deckY + 22, (sz + ct[1]) / 2], [ct[0], p.y + 36, ct[1]]], [{ t: 'line', id: coalBelt.id }, { t: 'item', id: coke.it.id }], { towers: [true, false] }); }
  }
  const gh = find(() => gasHolder(20, 62), 4078, 930, 0, 'gas holder', { radius: 50, yard: 3 });
  const flare = find(() => flareStack(42), gh ? gh.obj.position.x - 40 : 4040, gh ? gh.obj.position.z + 10 : 960, 0, 'BF gas flare', { radius: 40, yard: 2, solid: 'pillar' });
  // the power plant in the terminal's south corner: turbine hall, chimney, cooling tower; the BF gas main to it over the diagonal
  const ct = find(() => coolingTower(76, 30), 4045, 610, 0, 'cooling tower', { radius: 60, yard: 2 });
  const hall = find(() => bulkWarehouse(77, 30, 60, 24), ct ? ct.obj.position.x - 66 : 3980, ct ? ct.obj.position.z - 10 : 590, Math.PI / 2, 'power house', { radius: 50, yard: 3, front: true, door: 7, turns: [Math.PI / 2, 0] });
  const stack = find(() => chimney(112, 4.2), hall ? hall.obj.position.x : 3990, hall ? hall.obj.position.z + 36 : 630, 0, 'chimney', { radius: 40, yard: 2, solid: 'pillar' });
  if (bf && hall) {
    const bp = bf.obj.position, hp = hall.obj.position;
    pipeRun('bf-gas-main', [[bp.x + 33, bp.y + 14, bp.z - 12], [bp.x + 60, bp.y + 14, bp.z - 12], [hp.x - 26, bp.y + 14, hp.z - 4], [hp.x - 16, bp.y + 14, hp.z]], [{ t: 'item', id: bf.it.id }, { t: 'item', id: hall.it.id }]);
  }
  if (bf && gh) {
    const bp = bf.obj.position, gp = gh.obj.position;
    pipeRun('gas-holder-main', [[bp.x + 30, bp.y + 9, bp.z + 4], [gp.x - 30, bp.y + 9, bp.z + 4], [gp.x - 18, bp.y + 9, gp.z]], [{ t: 'item', id: bf.it.id }, { t: 'item', id: gh.it.id }]);
  }
  if (flare && gh) pipeRun('flare-line', [[gh.obj.position.x - 17, gh.obj.position.y + 4, gh.obj.position.z], [flare.obj.position.x + 2, flare.obj.position.y + 4, flare.obj.position.z]], [{ t: 'item', id: gh.it.id }, { t: 'item', id: flare.it.id }]);
  // utilities round the mill and the furnace
  const tx1 = find(() => transformerYard(34, 26), mill ? mill.obj.position.x - 60 : 3650, mill ? mill.obj.position.z + 50 : 790, 0, 'transformer yard', { radius: 50, yard: 2 });
  const wt = find(() => waterTower(28), bf ? bf.obj.position.x - 60 : 3730, bf ? bf.obj.position.z + 75 : 690, 0, 'water tower', { radius: 50, yard: 2, solid: 'pillar' });
  const ft = find(() => fuelTanks(3, 16, 1.8), bof ? bof.obj.position.x + 55 : 3700, bof ? bof.obj.position.z - 18 : 580, 0, 'oxygen tanks', { radius: 40, yard: 2 });
  if (bof && ft) pipeRun('oxygen-line', [[ft.obj.position.x - 10, ft.obj.position.y + 6, ft.obj.position.z], [bof.obj.position.x + 34, bof.obj.position.y + 6, ft.obj.position.z]], [{ t: 'item', id: ft.it.id }, { t: 'item', id: bof.it.id }]);
  void tx1; void wt; void stack; void slabYard;

  // ================= 5. the gate side by the start =================
  const sw = o.sectors.warehouse ?? [0, 16];
  // the gate where the ground inside the loop is level for 170 m in from the course (the works' own plain, not the bank up to the start)
  const cxl0 = o.route.reduce((a, p) => a + p[0], 0) / o.route.length, czl0 = o.route.reduce((a, p) => a + p[1], 0) / o.route.length;
  let gateI = -1;
  {
    const iA = nearCourse(o.route[sw[0]][0], o.route[sw[0]][1], 80).i, iB = nearCourse(o.route[Math.min(sw[1], 4)][0], o.route[Math.min(sw[1], 4)][1], 80).i;
    let best = Infinity;
    for (let i = iA; iA >= 0 && iB >= 0 && i !== iB; i = (i + 1) % n) {
      const [tx, tz] = tanAt(i); let nx = -tz, nz = tx;
      if ((cxl0 - P[i].x) * nx + (czl0 - P[i].z) * nz < 0) { nx = -nx; nz = -nz; }
      let lo = Infinity, hi = -Infinity, bad = false;
      for (let d = 14; d <= 180 && !bad; d += 8) for (const sd of [-24, 0, 24, 40]) { const x = P[i].x + nx * d + tx * sd, z = P[i].z + nz * d + tz * sd; if (o.water(x, z)) bad = true; const g = o.ground(x, z); lo = Math.min(lo, g); hi = Math.max(hi, g); }
      const sc = bad ? Infinity : hi - lo; if (sc < best - 0.5) { best = sc; gateI = i; }
    }
  }
  if (gateI >= 0) {
    // inside the loop, off the start straight: the gate road runs square into the works; the gatehouse beside it, the weighbridge on it, the offices
    // and the canteen fronting it, the staff car park at its end with its own entrance
    const [tx, tz] = tanAt(gateI); let nx = -tz, nz = tx;
    const cxl = o.route.reduce((a, p) => a + p[0], 0) / o.route.length, czl = o.route.reduce((a, p) => a + p[1], 0) / o.route.length;
    if ((cxl - P[gateI].x) * nx + (czl - P[gateI].z) * nz < 0) { nx = -nx; nz = -nz; }
    const ry = Math.atan2(nx, nz);                                                              // a piece's +z away from the straight (into the works)
    const at0 = (d: number, s = 0): [number, number] => [P[gateI].x + nx * d + tx * s, P[gateI].z + nz * d + tz * s];
    /** a piece `s` metres to the side of the gate road at `d` along it, its front to the road */
    const byRoad = (make: () => THREE.Object3D, d: number, s: number, kind: string, opts: Parameters<typeof find>[5] = {}) => {
      const face = Math.atan2(-tx * Math.sign(s), -tz * Math.sign(s));
      return find(make, ...at0(d, s), face, kind, { radius: 9, step: 3, yard: 2, front: true, ...opts });
    };
    const gh2 = byRoad(() => gatehouse(), 26, 11, 'gatehouse', { yard: 1, door: 2.1 });
    if (gh2) {
      const off = byRoad(() => worksOffice(44, 16, 3), 82, 18.5, 'works offices', { door: 2.4 });
      const cant = byRoad(() => canteen(26, 14), 74, -17.5, 'canteen', { door: 2.3 });
      const lotW = 46, lotD = 30;
      let pk: ReturnType<typeof find> = null, pkD = 0, pkS = 1;
      for (const [d, sd] of [[132, 1], [132, -1], [112, -1], [150, 1], [150, -1]]) { pk = byRoad(() => { const g = new THREE.Group(); g.name = 'car-park'; const k = new Kit('car-park'); k.slab(0, 0, 0, lotW, 0.08, lotD, mat(0x353739, 0.88)); for (let i = 0; i <= 16; i++) for (const zz of [-7.5, 7.5]) k.slab(-lotW / 2 + 1 + i * 2.75, 0.08, zz + (zz > 0 ? 3.5 : -3.5), 0.12, 0.01, 5, paintW); g.add(k.g); return g; }, d, sd * (3.5 + 7 + lotD / 2), 'car park', { yard: 1, solid: null, front: false, radius: 4 }); if (pk) { pkD = d; pkS = sd; break; } }
      const wbA = at0(44), wb = find(() => weighbridge(), wbA[0], wbA[1], ry, 'weighbridge', { radius: 3, step: 3, yard: 0.5, solid: null });
      // the gate road: from the course through the gate, over the weighbridge, past the offices and the canteen to the car park
      const ar = road('gate-road', [at0(13), at0(pk ? pkD + 14 : 100)], [{ t: 'course' }, pk ? { t: 'item', id: pk.it.id } : { t: 'buffer' }]);
      ar.through = [...(wb ? [wb.it.id] : [])];
      if (pk) {
        const pp = pk.obj.position, cars: number[][] = [];
        const c = Math.cos(pk.obj.rotation.y), s = Math.sin(pk.obj.rotation.y);
        for (let i = 0; i < 16; i++) for (const zz of [-11, 11]) if (rnd() < 0.72) { const lxx = -lotW / 2 + 2.4 + i * 2.75, lzz = zz; cars.push([pp.x + lxx * c + lzz * s, pp.z - lxx * s + lzz * c, pk.obj.rotation.y + (zz > 0 ? 0 : Math.PI) + (rnd() - 0.5) * 0.06]); }
        const im = new THREE.InstancedMesh(carGeometry(), mat(0xffffff, 0.35, 0.4), cars.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
        const cols = [0x1d1e20, 0xd8d8d4, 0x8a9096, 0x7a1f1c, 0x2a3b5a, 0x4b5157, 0xf1f1ee];
        cars.forEach(([x, z, yaw], i) => { im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, o.ground(x, z) + 0.1, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1))); im.setColorAt(i, col.setHex(cols[Math.floor(rnd() * cols.length)])); solids.push({ x, z, hw: 0.92, hd: 2.2, rot: yaw, kind: 'car' }); });
        im.castShadow = true; im.receiveShadow = true; im.name = 'car-park-cars'; group.add(im); counts['parked car'] = cars.length;
        // its entrance: across the aisle from the gate road (the lot's middle aisle runs square to the road)
        const e0 = at0(pkD, pkS * 3.5), e1 = at0(pkD, pkS * (3.5 + 6.5));
        const ent = road('car-park-entrance', [e0, e1], [{ t: 'line', id: ar.id }, { t: 'item', id: pk.it.id }], 6);
        manifest.lots.push({ id: 'staff-car-park', kind: 'parking', x: pk.it.x, z: pk.it.z, hw: pk.it.hw, hd: pk.it.hd, rot: pk.it.rot, access: ent.id });
      }
      void off; void cant;
      // hazard signs at the gate, facing the incoming road
      for (const s of [-1, 1]) { const hs = hazardSign(), [x, z] = at0(20, s * 6); if (clearOfCourse(x, z, 4)) { hs.position.set(x, o.ground(x, z), z); hs.rotation.y = ry + Math.PI; group.add(hs); count('hazard sign', x, z); } }
    }
  }

  // ================= 6. the west side: shops, oxygen plant, slag bank, exchange sidings =================
  const cxr = o.route.reduce((a, p) => a + p[0], 0) / o.route.length, czr = o.route.reduce((a, p) => a + p[1], 0) / o.route.length;
  const lineUp = (sector: string, make: (k: number) => THREE.Object3D, kind: string, every = 2, inside = true, extra = 0): void => {
    const s = o.sectors[sector]; if (!s) return;
    let k = 0;
    for (let i = s[0]; i < s[1]; i += every) {
      const a = o.route[i % o.route.length], b = o.route[(i + 1) % o.route.length], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      if ((mx - cxr) * nx + (mz - czr) * nz < 0) { nx = -nx; nz = -nz; }
      const side = inside ? -1 : 1, obj = make(k), bb = footprint(obj), ry = Math.atan2(-nx * side, -nz * side);
      for (let d = 16 + extra + Math.max(0, bb.max.z); d < 110; d += 6) {
        const x = mx + nx * side * d, z = mz + nz * side * d, g = siteRect(lotRect(bb, x, z, ry, 4));
        if (!g) continue;
        put(obj, bb, x, z, ry, g, kind, { front: true, door: 4.6, h: 9 }); k++; break;
      }
    }
  };
  lineUp('underpass', (k) => manufacturingHall(300 + k, 48, 36, 9, 4), 'engineering shop', 2, true);
  lineUp('rail_yard', (k) => bulkWarehouse(910 + k, 24, 40, 10), 'stores', 3, true, 6);
  // the oxygen plant (air separation columns and a sphere) and a transformer yard on the plateau
  const ox = find(() => { const g = new THREE.Group(); g.name = 'oxygen-plant'; const a = distillationTower(31, 36, 2.2); a.position.set(-8, 0, 0); const b = distillationTower(32, 30, 1.9); b.position.set(8, 0, 0); const c = hortonSphere(33, 6); c.position.set(0, 0, 22); g.add(a, b, c); return g; }, cxr - 380, czr - 260, 0, 'oxygen plant', { radius: 120, step: 10, yard: 3 });
  find(() => transformerYard(34, 26), ox ? ox.obj.position.x + 60 : cxr - 320, ox ? ox.obj.position.z : czr - 260, 0, 'transformer yard', { radius: 90, step: 10, yard: 2 });
  // the slag bank beside the old quarry pond: grey and rust heaps, a haul road onto them
  {
    let done = 0;
    for (let i = (o.sectors.rail_yard ?? [41, 50])[0]; i < (o.sectors.rail_yard ?? [41, 50])[1] && done < 2; i += 2) {
      const a = o.route[i % o.route.length], b = o.route[(i + 1) % o.route.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      if (((a[0] + b[0]) / 2 - cxr) * nx + ((a[1] + b[1]) / 2 - czr) * nz < 0) { nx = -nx; nz = -nz; }
      const ry = Math.atan2(b[0] - a[0], b[1] - a[1]) + Math.PI / 2;
      for (let d = 40; d < 120 && done < 2; d += 8) {
        const x = (a[0] + b[0]) / 2 + nx * d, z = (a[1] + b[1]) / 2 + nz * d;
        const r: Rect = { x, z, hw: 36, hd: 16, c: Math.cos(ry), s: Math.sin(ry) };
        if (placed.some((p) => overlap(p, r)) || rectPts(r).some(([px, pz]) => o.water(px, pz) || o.blocked(px, pz, 6))) continue;
        const heap = stockPile(64, 26, 9, done ? 0x6e6c68 : 0x5a4e46, (lx, lz) => o.ground(x + lx * r.c + lz * r.s, z - lx * r.s + lz * r.c) - o.ground(x, z));
        heap.position.set(x, o.ground(x, z), z); heap.rotation.y = ry; group.add(heap); placed.push(r); count('slag heap', x, z);
        manifest.items.push({ id: `slag-${done}`, kind: 'slag heap', x, z, hw: 32, hd: 13, rot: ry, y: o.ground(x, z), gLo: o.ground(x, z), gHi: o.ground(x, z) });
        done++;
      }
    }
  }
  // exchange sidings on the Port Branch under the course bridge: two either side of the main line, each joined to it by a turnout at its bridge end and
  // closed by a buffer stop at the other; ore cars, coil cars and hoppers waiting; a signal gantry and relay huts
  if (o.rail) {
    const { x: rx, z: rz } = o.rail, L = Math.hypot(o.rail.dx, o.rail.dz) || 1, ux = o.rail.dx / L, uz = o.rail.dz / L, vx = -uz, vz = ux;
    for (const off of [-9, -4.6, 4.6, 9]) for (const sign of [-1, 1]) {
      // the turnout leaves the main line 30 m from the bridge, diverges to the siding's offset over 40 m, then runs on
      const s0 = sign * 30, s1 = sign * 70, pts: number[][] = [[rx + ux * s0, rz + uz * s0], [rx + ux * s1 + vx * off, rz + uz * s1 + vz * off]];
      for (let s = 100; s <= 260; s += 30) pts.push([rx + ux * sign * s + vx * off, rz + uz * sign * s + vz * off]);
      const ok = (x: number, z: number): boolean => !o.water(x, z) && !o.blocked(x, z, 1.5);   // (the region's test lets a siding run under the course bridge)
      let cut = pts.length; for (let i = 1; i < pts.length; i++) if (!ok(pts[i][0], pts[i][1])) { cut = i; break; }
      if (cut < 3) continue;
      const P3: V3[] = [];
      pts.slice(0, cut).forEach((q, i, A) => { if (!i) { P3.push([q[0], o.ground(q[0], q[1]), q[1]]); return; } const a = A[i - 1], k = Math.max(1, Math.ceil(Math.hypot(q[0] - a[0], q[1] - a[1]) / 4)); for (let j = 1; j <= k; j++) { const x = a[0] + (q[0] - a[0]) * j / k, z = a[1] + (q[1] - a[1]) * j / k; P3.push([x, o.ground(x, z), z]); } });
      for (let i = 0; i < P3.length - 1; i++) {
        const a = P3[i], b = P3[i + 1], Lg = Math.hypot(b[0] - a[0], b[2] - a[2]);
        const t = railTrack(Lg + 0.3); t.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.12, (a[2] + b[2]) / 2); t.rotation.set(Math.atan2(a[1] - b[1], Lg), Math.atan2(b[0] - a[0], b[2] - a[2]), 0, 'YXZ'); group.add(t);
      }
      const e = P3[P3.length - 1], f = P3[P3.length - 2], bs = bufferStop(); bs.position.set(e[0], e[1] + 0.33, e[2]); bs.rotation.y = Math.atan2(f[0] - e[0], f[2] - e[2]) + Math.PI; group.add(bs); count('buffer stop', e[0], e[2]);
      const ln: WorksLine = { id: `exchange-${off}-${sign}`, kind: 'rail', pts: P3.map((p) => [p[0], p[1] + 0.33, p[2]] as V3), ends: [{ t: 'public' }, { t: 'buffer' }] };
      manifest.lines.push(ln); count('exchange siding', e[0], e[2]);
      const kinds = [() => oreCar(Math.floor(rnd() * 99)), () => coilCar(Math.floor(rnd() * 99)), () => wagon('hopper', Math.floor(rnd() * 99))];
      const Ls = lineLen(ln), pick = kinds[Math.floor(rnd() * 3)];
      for (let s = 50; s < Ls - 12; s += pick === kinds[0] ? 8.2 : 17) { if (rnd() < 0.18) continue; onRail(ln, s, pick(), 'wagon'); }
    }
    for (const s of [-150, 150]) { const x = rx + ux * s, z = rz + uz * s; if (clearOfCourse(x, z, 4) && !o.water(x, z)) { const g = signalGantry(5); g.position.set(x, o.ground(x, z), z); g.rotation.y = Math.atan2(ux, uz) + Math.PI / 2; group.add(g); count('signal gantry', x, z); } }
    for (const s of [-110, 90]) { const x = rx + ux * s + vx * 16, z = rz + uz * s + vz * 16; if (clearOfCourse(x, z, 4) && !o.water(x, z) && !o.blocked(x, z, 2)) { const h = relayHut(); h.position.set(x, o.ground(x, z), z); h.rotation.y = Math.atan2(ux, uz); group.add(h); count('relay hut', x, z); } }
  }

  // ================= 6b. infill: the works crowd the course =================
  // a real works is dense: along the whole lap, sheds, fabrication halls, process tanks, slab and coil stacks and scrap fill the ground behind the barriers
  // in up to two rows, long sides to the track, fronts (doors) to it; every one on a level pad, clear of everything (siteRect)
  {
    const kinds = [
      (k: number) => ({ obj: bulkWarehouse(600 + k, 28 + Math.floor(rnd() * 26), 18 + Math.floor(rnd() * 10), 12 + Math.floor(rnd() * 8)), kind: 'works shed', door: 5, front: true }),
      (k: number) => ({ obj: manufacturingHall(700 + k, 36 + Math.floor(rnd() * 24), 24 + Math.floor(rnd() * 10), 10 + Math.floor(rnd() * 5), 3), kind: 'fabrication hall', door: 4.6, front: true }),
      (k: number) => { const g = new THREE.Group(); g.name = 'process-tanks'; for (let i = 0; i < 3; i++) { const t = storageTank(800 + k * 3 + i, 6 + rnd() * 3, 10 + rnd() * 8, rnd() < 0.6, false); t.position.set(-18 + i * 18, 0, 0); g.add(t); } return { obj: g, kind: 'process tanks', door: undefined, front: false }; },
      (k: number) => { const g = new THREE.Group(); g.name = 'stock-stacks'; const sl: number[][] = [], co: number[][] = []; for (let c = 0; c < 4; c++) for (let r = 0; r < 2; r++) { if (k % 2) for (let l = 0; l < 3; l++) sl.push([-16 + c * 10.5, l * 0.25, -3 + r * 5, 0]); else co.push([-16 + c * 3, 0, -3 + r * 5, 0], [-4 + c * 3, 0, -3 + r * 5, 0], [8 + c * 3, 0, -3 + r * 5, 0]); } g.add(coilStock(co, sl)); return { obj: g, kind: k % 2 ? 'slab stack' : 'coil stack', door: undefined, front: false }; },
      () => { const g = new THREE.Group(); g.name = 'scrap-bay'; const pl = stockPile(34, 16, 6 + rnd() * 3, 0x4e3b2e); g.add(pl); const k2 = new Kit('scrap-bay-walls'); for (const sx of [-19, 19]) k2.slab(sx, 0, 0, 1, 4, 18, mat(PAL.concrete, 0.9)); k2.slab(0, 0, -9.5, 39, 4, 1, mat(PAL.concrete, 0.9)); g.add(k2.g); return { obj: g, kind: 'scrap bay', door: undefined, front: false }; },
    ];
    const weights = [0.3, 0.27, 0.13, 0.15, 0.15];
    const pick = (): number => { let u = rnd(), i = 0; while (i < weights.length - 1 && u > weights[i]) { u -= weights[i]; i++; } return i; };
    let acc = 0, k = 0;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n]; acc += Math.hypot(b.x - a.x, b.z - a.z);
      if (acc < 34) continue;
      acc = 0;
      const [tx, tz] = tanAt(i);
      for (const side of [1, -1]) {
        const nx = -tz * side, nz = tx * side, ry = Math.atan2(-nx, -nz);          // front to the course, long side along it
        let d = 16, rows = 0;
        while (d < 90 && rows < 2) {
          const f = kinds[pick()](k), bb = footprint(f.obj), depth = bb.max.z - bb.min.z;
          let placedHere = false;
          for (let tries = 0; tries < 3 && !placedHere; tries++, d += 4) {
            const dc = d + depth / 2 + 2, x = a.x + nx * dc, z = a.z + nz * dc;
            if (nearCourse(x, z, 120).d < dc - 4) continue;                         // another stretch of the course is nearer: not this one's frontage
            const r = lotRect(bb, x, z, ry, 2.5), g = siteRect(r);
            if (!g) continue;
            put(f.obj, bb, x, z, ry, g, f.kind, { yard: 2.5, front: f.front, door: f.door, solid: 'building' });
            placedHere = true; rows++; k++; d = dc + depth / 2 + 10;
          }
          if (!placedHere) d += 10;
        }
      }
    }
  }

  // ================= 7. yard dressing: light towers, forklifts, signs, bollards, puddles and oil =================
  for (const it of manifest.items.filter((i) => /blast furnace|BOF|coil yard|hot strip|coke|stockpile|grandstand/.test(i.kind))) {
    const c = Math.cos(it.rot), s = Math.sin(it.rot);
    for (const [u, v] of [[1, 1], [-1, -1]]) { const lx = u * (it.hw + 7), lz = v * (it.hd + 7); light(it.x + lx * c + lz * s, it.z - lx * s + lz * c, it.kind === 'grandstand' ? 24 : 30); }
  }
  const yardSpots = manifest.items.filter((i) => /BOF|coil yard|hot strip|slab yard|power house|engineering/.test(i.kind));
  const bollards: number[][] = [], decals: number[][] = [];
  yardSpots.forEach((it, k) => {
    const c = Math.cos(it.rot), s = Math.sin(it.rot);
    // a forklift parked in front, bollards at the door corners, a hazard sign
    const fl = forklift(k), fx = it.x + (it.hd + 3) * s + (k % 2 ? 6 : -6) * c, fz = it.z + (it.hd + 3) * c - (k % 2 ? 6 : -6) * s;
    if (!placed.some((r) => inRect(r, fx, fz, -0.2) && !inRect({ x: it.x, z: it.z, hw: it.hw + 4, hd: it.hd + 4, c, s }, fx, fz)) && clearOfCourse(fx, fz, 6)) { fl.position.set(fx, o.ground(fx, fz) + 0.12, fz); fl.rotation.y = it.rot + 0.4; group.add(fl); count('forklift', fx, fz); }
    for (let u = -it.hw; u <= it.hw; u += 9) { const x = it.x + u * c + (it.hd + 1.2) * s, z = it.z - u * s + (it.hd + 1.2) * c; if (clearOfCourse(x, z, 6)) bollards.push([x, o.ground(x, z) + 0.12, z]); }
    for (let q = 0; q < 6; q++) { const lx = (rnd() - 0.5) * (it.hw * 2 + 6), lz = it.hd + 1.5 + rnd() * 2.5; const x = it.x + lx * c + lz * s, z = it.z - lx * s + lz * c; if (clearOfCourse(x, z, 6)) decals.push([x, o.ground(x, z) + 0.13, z, 1.2 + rnd() * 2.6, rnd() < 0.55 ? 0 : 1]); }
    const hs = hazardSign(), hx = it.x + (it.hd + 2) * s + (it.hw - 2) * c, hz = it.z + (it.hd + 2) * c - (it.hw - 2) * s;
    if (clearOfCourse(hx, hz, 6)) { hs.position.set(hx, o.ground(hx, hz) + 0.12, hz); hs.rotation.y = it.rot; group.add(hs); count('hazard sign', hx, hz); }
  });
  if (bollards.length) {
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.11, 1.1, 8), mat(PAL.safetyYellow, 0.6, 0.3), bollards.length), m4 = new THREE.Matrix4();
    bollards.forEach(([x, y, z], i) => im.setMatrixAt(i, m4.makeTranslation(x, y + 0.55, z)));
    im.name = 'steelworks-bollards'; group.add(im); counts.bollard = bollards.length;
  }
  if (decals.length) {
    // puddles (dark, glossy) and oil stains (near black, satin) as flat discs a hair over the yard
    for (const kind of [0, 1]) {
      const list = decals.filter((d) => d[4] === kind); if (!list.length) continue;
      const m = new THREE.MeshStandardMaterial({ color: kind ? 0x0e0d0c : 0x23272a, roughness: kind ? 0.35 : 0.06, metalness: kind ? 0.2 : 0.0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const geo = new THREE.CircleGeometry(1, 12); geo.rotateX(-Math.PI / 2);
      const im = new THREE.InstancedMesh(geo, m, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      list.forEach(([x, y, z, r], i) => im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, rnd() * 6.28), new THREE.Vector3(r * (0.7 + rnd() * 0.6), 1, r))));
      im.receiveShadow = true; im.name = kind ? 'oil-stains' : 'puddles'; im.userData.keep = true; group.add(im); counts[kind ? 'oil stain' : 'puddle'] = list.length;
    }
  }
  // the works fence: along the course's sides where the plant fronts it, behind the barriers (gaps where a road or a lot comes through)
  {
    for (const [sec, side] of [['container_port', 1], ['container_port', -1], ['harbour', 1], ['harbour', -1]] as const) {
      const s = o.sectors[sec]; if (!s) continue;
      const a = nearCourse(o.route[s[0] % o.route.length][0], o.route[s[0] % o.route.length][1], 80).i, b = nearCourse(o.route[s[1] % o.route.length][0], o.route[s[1] % o.route.length][1], 80).i;
      if (a < 0 || b < 0) continue;
      const pts: number[][] = [];
      for (let i = a; i !== b; i = (i + 1) % n) { const [tx, tz] = tanAt(i); pts.push([P[i].x - tz * side * 17, P[i].z + tx * side * 17]); }
      fence(`works-fence-${sec}-${side}`, pts);
    }
  }
  // plume hooks for the stacks (region.ts adds the plume billboards)
  const plumes: number[][] = [];
  for (const obj of group.children) {
    const u = obj.userData as { plume?: number[]; quench?: number[] };
    const hook = u.plume ?? u.quench;
    if (!hook) continue;
    const c = Math.cos(obj.rotation.y), s = Math.sin(obj.rotation.y), k = obj.scale.x;
    plumes.push([obj.position.x + (hook[0] * c + hook[2] * s) * k, obj.position.y + hook[1] * k, obj.position.z + (-hook[0] * s + hook[2] * c) * k, (hook[3] ?? 3) * k]);
  }
  if (bf) { const p = bf.obj.position; plumes.push([p.x, p.y + 49 * BF_S, p.z, 1.6 * BF_S]); }
  if (bof) { const p = bof.obj.position; plumes.push([p.x + 18 * BOF_S, p.y + 72 * BOF_S, p.z - 26 * BOF_S, 1.8 * BOF_S]); }
  const pm = buildPlumes(plumes); if (pm) { group.add(pm); counts.plume = plumes.length; }

  // ---- the works floor: hardstanding, compacted gravel and slag in place of lawn, black and red with coal and ore dust by the stockyards, furnace and
  // ovens (one draped mesh, vertex coloured, one draw); the strip by the barriers stays verge ----
  {
    const C = 8, cells = new Set<number>(), key = (i: number, j: number): number => (i + 32768) * 65536 + (j + 32768);   // offset: a cell south or west of the origin (negative j) must not wrap
    const mark = (r: Rect, grow: number): void => {
      const R = Math.hypot(r.hw + grow, r.hd + grow), g2 = { ...r, hw: r.hw + grow, hd: r.hd + grow };
      for (let i = Math.floor((r.x - R) / C); i <= Math.floor((r.x + R) / C); i++) for (let j = Math.floor((r.z - R) / C); j <= Math.floor((r.z + R) / C); j++) if (inRect(g2, (i + 0.5) * C, (j + 0.5) * C)) cells.add(key(i, j));
    };
    for (const it of manifest.items) if (!/grandstand|marshal|light/.test(it.kind)) mark({ x: it.x, z: it.z, hw: it.hw, hd: it.hd, c: Math.cos(it.rot), s: Math.sin(it.rot) }, /stockpile|blast|BOF|mill|coke|coil yard|slab|scrap/.test(it.kind) ? 26 : 12);
    for (const ln of manifest.lines) if (ln.kind !== 'fence') for (let q = 0; q < ln.pts.length - 1; q++) { const a = ln.pts[q], b = ln.pts[q + 1], L = Math.hypot(b[0] - a[0], b[2] - a[2]), ry = Math.atan2(b[0] - a[0], b[2] - a[2]); mark({ x: (a[0] + b[0]) / 2, z: (a[2] + b[2]) / 2, hw: 6, hd: L / 2, c: Math.cos(ry), s: Math.sin(ry) }, 2); }
    for (const poly of STEEL_CLEAR) { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) if (inPolygon(poly, (i + 0.5) * C, (j + 0.5) * C)) cells.add(key(i, j)); }
    const dusty = manifest.items.filter((it) => /stockpile|blast|coke|scrap|slag/.test(it.kind)).map((it) => ({ x: it.x, z: it.z, r: Math.max(it.hw, it.hd) + 30, col: /pile-2|coke/.test(it.id + ' ' + it.kind) ? [0.137, 0.15, 0.12] : /pile-0|pile-1|blast|scrap/.test(it.id + ' ' + it.kind) ? [0.378, 0.283, 0.178] : [0.326, 0.335, 0.24] }));
    const pos: number[] = [], col: number[] = [], idx: number[] = [], vid = new Map<number, number>(), nr = seeded(4242);
    const vert = (i: number, j: number): number => {
      const k = key(i, j); let v = vid.get(k); if (v !== undefined) return v;
      const x = i * C, z = j * C; v = pos.length / 3; vid.set(k, v); pos.push(x, o.ground(x, z) + 0.09, z);
      const n0 = 0.88 + nr() * 0.2, f = Math.sin(x * 0.013 + z * 0.007) * Math.sin(z * 0.011 - x * 0.005);
      // warm concrete hardstanding (~0.45 linear), darker compacted gravel bands and oil-dark tarmac patches. Standard materials here pick up a magenta lift
      // from the scene lighting/grade (green comes out ~13% low against red and blue; the terrain's own TSL material doesn't), so the albedo carries extra
      // green and less blue to land on dusty warm grey on screen, matching the dirt around the works
      const base = f > 0.35 ? [0.234, 0.252, 0.199] : f < -0.3 ? [0.326, 0.346, 0.26] : [0.447, 0.48, 0.363];
      for (let q = 0; q < 3; q++) base[q] *= n0;
      let w = 0, dc = [0, 0, 0];
      for (const d of dusty) { const t = 1 - Math.hypot(d.x - x, d.z - z) / d.r; if (t > w) { w = t; dc = d.col; } }
      w = Math.min(0.8, Math.max(0, w) * 1.3);
      col.push(base[0] * (1 - w) + dc[0] * w, base[1] * (1 - w) + dc[1] * w, base[2] * (1 - w) + dc[2] * w);
      return v;
    };
    for (const k of cells) {
      const i = Math.floor(k / 65536) - 32768, j = (k % 65536) - 32768, cx = (i + 0.5) * C, cz = (j + 0.5) * C;
      if (o.water(cx, cz) || nearCourse(cx, cz, 30).d < 10 || o.blocked(cx, cz, -7.9)) continue;   // (blocked at r -7.9: streets and the world's buildings, not the course's own margin)
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
      idx.push(a, d, c, a, c, b);
    }
    if (idx.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
      const floor = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      floor.name = 'steelworks-floor'; floor.receiveShadow = true; floor.castShadow = false; floor.userData.keep = true; group.add(floor);
      counts['floor m2'] = (idx.length / 6) * C * C;
    }
  }
  // ---- shadows: only the big pieces cast them (the iGPU budget); small kit, rolling stock, vehicles, signs, fences, pipes and pads do not ----
  {
    const small = /bollard|sign|forklift|wagon|car|truck|torpedo|slag-pot|loco|switcher|flood|mast|fence|marshal|crowd|rail-track|buffer|relay|pad|road|puddle|oil|weighbridge|steel-coils|steel-slabs/i;
    const box = new THREE.Box3(), size = new THREE.Vector3();
    for (const root of [group, raceDress]) {
      root.updateMatrixWorld(true);
      root.traverse((m) => {
        const me = m as THREE.Mesh; if (!me.isMesh || !me.castShadow) return;
        let named = false; for (let q: THREE.Object3D | null = me; q && q !== root; q = q.parent) if (small.test(q.name)) { named = true; break; }
        if (!me.geometry.boundingBox) me.geometry.computeBoundingBox();
        box.copy(me.geometry.boundingBox!).applyMatrix4(me.matrixWorld).getSize(size);
        if (named || size.y < 3 || Math.max(size.x, size.z) < 2.5 || (me as unknown as THREE.InstancedMesh).isInstancedMesh) me.castShadow = false;
      });
    }
  }
  return { group, raceDress, fenceRuns, counts, at, solids, lots: placed, manifest };
}

/** steam and smoke plumes as crossed soft billboards (one merged mesh, one material): each plume a column of puffs rising and spreading downwind */
export function buildPlumes(points: number[][], wind: [number, number] = [0.8, 0.3]): THREE.Mesh | null {
  if (!points.length) return null;
  const S = 128, cv = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  let tex: THREE.Texture | null = null;
  if (cv) {
    cv.width = cv.height = S; const g = cv.getContext('2d');
    if (g && typeof g.createRadialGradient === 'function') {
      const r = seeded(77);
      for (let i = 0; i < 14; i++) { const x = S * (0.3 + r() * 0.4), y = S * (0.3 + r() * 0.4), rr = S * (0.16 + r() * 0.2); const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); }
      tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    }
  }
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const r = seeded(91), wl = Math.hypot(wind[0], wind[1]) || 1, wx = wind[0] / wl, wz = wind[1] / wl;
  for (const [x, y, z, r0] of points) {
    for (let k = 0; k < 7; k++) {
      const t = k / 6, h = 4 + t * 46, sz = r0 * 2.2 + t * 22, px = x + wx * t * 34 + (r() - 0.5) * 3, pz = z + wz * t * 34 + (r() - 0.5) * 3, py = y + h * 0.75;
      for (const a of [r() * Math.PI, r() * Math.PI + Math.PI / 2]) {
        const cx = Math.cos(a) * sz / 2, cz = Math.sin(a) * sz / 2, b = pos.length / 3;
        pos.push(px - cx, py - sz / 2, pz - cz, px + cx, py - sz / 2, pz + cz, px + cx, py + sz / 2, pz + cz, px - cx, py + sz / 2, pz - cz);
        uv.push(0, 0, 1, 0, 1, 1, 0, 1);
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
  const m = new THREE.MeshBasicMaterial({ color: 0xe9e8e4, map: tex, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
  const me = new THREE.Mesh(geo, m); me.name = 'steelworks-plumes'; me.userData.keep = true; me.renderOrder = 2; me.castShadow = false; me.receiveShadow = false;
  return me;
}

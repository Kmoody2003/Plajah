import * as THREE from 'three';
import { bulkWarehouse, containerBlock, controlTower, customsBuilding, distillationTower, flareStack, hortonSphere, locomotive, logisticsCentre, manufacturingHall, pipeRack, quayCrane, railTrack, relayHut, signalGantry, storageTank, wagon, type WagonKind } from './library/industrial';
import { mat, PAL, seeded } from './library/kit';
import { piece } from './library/modelled';
import { concreteStructMat } from './industrialCircuit';

/**
 * The districts round the new Ironworks Industrial Circuit (Kenne's North Harbor Circuit II), dressed from the library pieces in src/library/industrial.ts by
 * the map's sectors: the warehouse district along the start straight, the container port and the harbour round the hairpin on the river, the oil refinery
 * through the sweepers, the freight rail yard on the Port Branch under the bridge, the manufacturing halls at the underpass.
 * Every piece stands outside the track facing it, clear of every course, of the water, of the city's buildings and of the other pieces.
 */
export interface DistrictOpts {
  /** the circuit's planned points (region/industrial_circuit.json xz) and its sectors by point index */
  route: number[][]; sectors: Record<string, number[]>;
  ground: (x: number, z: number) => number;
  water: (x: number, z: number) => boolean;
  /** something already stands or runs here (a course with `r` metres to spare, a street, a building) */
  blocked: (x: number, z: number, r: number) => boolean;
  /** the Port Branch near the bridge: a point on it and its direction (the rail yard lines up with it) */
  rail?: { x: number; z: number; dx: number; dz: number };
}

export interface DistrictSolid { x: number; z: number; hw: number; hd: number; rot: number; kind: 'building' | 'pillar' }

export function buildIronworksDistrict(o: DistrictOpts): { group: THREE.Group; counts: Record<string, number>; at: Record<string, [number, number][]>; solids: DistrictSolid[]; lots: { x: number; z: number; hw: number; hd: number; c: number; s: number }[] } {
  const group = new THREE.Group(); group.name = 'ironworks-district';
  const R = o.route, n = R.length, rnd = seeded(9137), counts: Record<string, number> = {};
  const cx = R.reduce((a, p) => a + p[0], 0) / n, cz = R.reduce((a, p) => a + p[1], 0) / n;
  /** every placed lot as a turned rectangle (centre, half sizes with the yard round it, turn) */
  const placed: { x: number; z: number; hw: number; hd: number; c: number; s: number }[] = [];
  const solids: DistrictSolid[] = [];
  const padMat = concreteStructMat(false);
  /** a piece's own footprint, unturned (its box at the origin) */
  const footprint = (obj: THREE.Object3D): THREE.Box3 => { obj.rotation.set(0, 0, 0); obj.position.set(0, 0, 0); obj.updateMatrixWorld(true); return new THREE.Box3().setFromObject(obj); };
  /** the lot's corners and edge points in world space, every ~6 m over the rectangle grown by `m` (the yard round the building) */
  const lotPts = (b: THREE.Box3, x: number, z: number, ry: number, m: number): [number, number][] => {
    const c = Math.cos(ry), sn = Math.sin(ry), x0 = b.min.x - m, x1 = b.max.x + m, z0 = b.min.z - m, z1 = b.max.z + m;
    const nx = Math.max(2, Math.ceil((x1 - x0) / 6)), nz = Math.max(2, Math.ceil((z1 - z0) / 6)), out: [number, number][] = [];
    for (let a = 0; a <= nx; a++) for (let e = 0; e <= nz; e++) { const lx = x0 + (x1 - x0) * a / nx, lz = z0 + (z1 - z0) * e / nz; out.push([x + lx * c + lz * sn, z - lx * sn + lz * c]); }
    return out;
  };
  /** two turned rectangles overlap (separating axis) */
  const overlap = (A: { x: number; z: number; hw: number; hd: number; c: number; s: number }, B: typeof A): boolean => {
    const ax = [[A.c, -A.s], [A.s, A.c]], bx = [[B.c, -B.s], [B.s, B.c]], dx = B.x - A.x, dz = B.z - A.z;
    for (const [ux, uz] of [...ax, ...bx]) {
      const ra = A.hw * Math.abs(ax[0][0] * ux + ax[0][1] * uz) + A.hd * Math.abs(ax[1][0] * ux + ax[1][1] * uz);
      const rb = B.hw * Math.abs(bx[0][0] * ux + bx[0][1] * uz) + B.hd * Math.abs(bx[1][0] * ux + bx[1][1] * uz);
      if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
    }
    return true;
  };
  /** the lot as a rectangle centred where the box's centre lands */
  const lotRect = (b: THREE.Box3, x: number, z: number, ry: number, m: number): { x: number; z: number; hw: number; hd: number; c: number; s: number } => {
    const c = Math.cos(ry), sn = Math.sin(ry), lx = (b.min.x + b.max.x) / 2, lz = (b.min.z + b.max.z) / 2;
    return { x: x + lx * c + lz * sn, z: z - lx * sn + lz * c, hw: (b.max.x - b.min.x) / 2 + m, hd: (b.max.z - b.min.z) / 2 + m, c, s: sn };
  };
  /** may a piece with this footprint stand here: its whole lot (the building and a 4 m yard) is clear of the water, the courses (6 m), the streets and the
   *  city's buildings and of every other lot, and the land under it is near enough level that a pad can carry it (an industrial lot is graded flat; a
   *  hall on a hillside was half buried on its uphill side) */
  const MAX_FALL = 3.2;
  const site = (b: THREE.Box3, x: number, z: number, ry: number, yard = 4): { lo: number; hi: number } | null => {
    const r = lotRect(b, x, z, ry, yard);
    if (placed.some((p) => overlap(p, r))) return null;
    if (o.rail) {
      const {x:rx,z:rz,dx,dz}=o.rail, len=Math.hypot(dx,dz);
      if (len && overlap(r,{x:rx,z:rz,hw:17,hd:211,c:dz/len,s:dx/len})) return null;
    }
    let lo = Infinity, hi = -Infinity;
    for (const [px, pz] of lotPts(b, x, z, ry, yard)) {
      if (o.water(px, pz) || o.blocked(px, pz, 6)) return null;
      const g = o.ground(px, pz); lo = Math.min(lo, g); hi = Math.max(hi, g);
    }
    if (!Number.isFinite(lo) || hi - lo > MAX_FALL) return null;
    return { lo, hi };
  };
  /** where each kind of piece stands (x, z), for hero spots and review shots */
  const at: Record<string, [number, number][]> = {};
  /** stand a piece on its lot: a concrete pad, level at the highest ground under the lot, carries it (its edges go down into the ground on the low side, so
   *  nothing is buried and nothing hangs); the building is solid to cars */
  const put = (obj: THREE.Object3D, b: THREE.Box3, x: number, z: number, ry: number, g: { lo: number; hi: number }, kind: string, solid: DistrictSolid['kind'] | null = 'building', yard = 4): void => {
    const y = g.hi + 0.15, r = lotRect(b, x, z, ry, yard);
    obj.position.set(x, y, z); obj.rotation.set(0, ry, 0); group.add(obj);
    const depth = y - g.lo + 0.6, pad = new THREE.Mesh(new THREE.BoxGeometry(r.hw * 2, depth, r.hd * 2), padMat);
    pad.position.set(r.x, y - depth / 2, r.z); pad.rotation.y = ry; pad.receiveShadow = true; pad.name = 'ironworks-lot-pad'; group.add(pad);
    placed.push(r);
    if (solid) { const s = lotRect(b, x, z, ry, 0); solids.push({ x: s.x, z: s.z, hw: s.hw, hd: s.hd, rot: ry, kind: solid }); }
    counts[kind] = (counts[kind] ?? 0) + 1; (at[kind] ??= []).push([Math.round(x), Math.round(z)]);
  };
  /** the track's direction at route segment i, averaged over its neighbours (a building lines up with the road it fronts, not with one short chord) */
  const dirAt = (i: number): [number, number] => {
    let dx = 0, dz = 0;
    for (const k of [-1, 0, 1]) { const a = R[((i + k) % n + n) % n], b = R[((i + k + 1) % n + n) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; dx += (b[0] - a[0]) / L; dz += (b[1] - a[1]) / L; }
    const L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L];
  };
  /** along a sector, on the outside of the loop (and the inside where `inside`), stand pieces in a row facing the track: square to it, set back the same
   *  distance along the row (the first setback that is clear, kept for the next piece when it is clear there too), on level lots */
  const line = (sector: string, _r: number, make: (k: number) => THREE.Object3D, kind: string, every = 1, inside = false, extraOff = 0): void => {
    const s = o.sectors[sector]; if (!s) return;
    let k = 0;
    const setback: Record<number, number> = {};
    for (let i = s[0]; i < s[1]; i += every) {
      const a = R[i % n], b = R[(i + 1) % n], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, [tx, tz] = dirAt(i);
      let nx = -tz, nz = tx;
      if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }                                    // outward
      for (const side of inside ? [1, -1] : [1]) {
        const obj = make(k), bb = footprint(obj);                                                         // the piece's front (+z) toward the track: its near face is bb.max.z from its origin
        const ry = Math.atan2(-nx * side, -nz * side), near = Math.max(0, bb.max.z);
        const start = 14 + extraOff + near, tries = [setback[side], ...Array.from({ length: 16 }, (_, q) => start + q * 5)].filter((d): d is number => d !== undefined && d >= start);
        for (const d of tries) {
          const x = mx + nx * side * d, z = mz + nz * side * d, g = site(bb, x, z, ry);
          if (!g) continue;
          put(obj, bb, x, z, ry, g, kind); k++; setback[side] = d;
          break;
        }
      }
    }
  };
  /** stand one piece at x, z turned ry if its lot is clear and level (`foot`: the footprint to test instead of the whole piece, e.g. a crane without its boom) */
  const place = (obj: THREE.Object3D, x: number, z: number, ry: number, kind: string, solid: DistrictSolid['kind'] | null = 'building', yard = 4, foot?: THREE.Box3): boolean => {
    const bb = foot ?? footprint(obj), g = site(bb, x, z, ry, yard);
    if (!g) return false;
    put(obj, bb, x, z, ry, g, kind, solid, yard); return true;
  };

  // ---- warehouse district (start straight and the esses): logistics centres and bulk warehouses ----
  line('warehouse', 40, (k) => (k % 2 ? bulkWarehouse(100 + k, 36, 56, 11) : logisticsCentre(200 + k, 84, 52, 12)), 'warehouse', 1, true);
  // ---- the underpass approach: brick manufacturing halls ----
  line('underpass', 30, (k) => piece('manufacturing_hall', () => manufacturingHall(300 + k, 48, 40, 9, 4)), 'manufacturing hall', 2, true);
  // ---- container port and harbour: container blocks inland, quay cranes on the water's edge, the control tower and customs at the hairpin ----
  line('container_port', 27, (k) => containerBlock(400 + k, 4, 6, 4), 'container block', 1, true);
  line('harbour', 27, (k) => containerBlock(450 + k, 4, 6, 4), 'container block', 1, true);
  line('container_yard', 27, (k) => containerBlock(480 + k, 5, 7, 5), 'container block', 1, true);
  {
    const s = [...(o.sectors.container_port ?? []), ...(o.sectors.harbour ?? [])];
    if (s.length) for (let i = Math.min(...s); i < Math.max(...s); i++) {
      const a = R[i % n], b = R[(i + 1) % n], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      // the quay: the first water within 120 m square to the track; a crane stands 14 m back from it, its boom out over the water
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
      for (const sd of [1, -1]) for (let d = 16; d < 120; d += 4) {
        const x = mx + nx * sd * d, z = mz + nz * sd * d;
        if (!o.water(x, z)) continue;
        const qx = x - nx * sd * 14, qz = z - nz * sd * 14;
        place(quayCrane(500 + i), qx, qz, Math.atan2(nx * sd, nz * sd), 'quay crane', null, 1, new THREE.Box3(new THREE.Vector3(-9, 0, -7), new THREE.Vector3(9, 1, 7)));
        break;
      }
    }
    const h = o.sectors.harbour;
    if (h) { const p = R[Math.floor((h[0] + h[1]) / 2) % n]; for (let d = 30; d < 140; d += 8) { const x = p[0] + (p[0] - cx) / Math.hypot(p[0] - cx, p[1] - cz) * d, z = p[1] + (p[1] - cz) / Math.hypot(p[0] - cx, p[1] - cz) * d; if (place(piece('control_tower', () => controlTower(7)), x, z, Math.atan2(cx - x, cz - z), 'control tower')) break; } }
    const c = o.sectors.container_port;
    if (c) { const p = R[c[0] % n], q = R[(c[0] + 1) % n]; for (let d = 30; d < 120; d += 6) { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, x = p[0] - (q[1] - p[1]) / L * d, z = p[1] + (q[0] - p[0]) / L * d; if (place(customsBuilding(3), x, z, Math.atan2(p[0] - x, p[1] - z), 'customs')) break; } }
  }
  // ---- the oil refinery: storage tanks, Horton spheres, distillation towers, a pipe rack along the track and the flare ----
  line('refinery', 24, (k) => (k % 3 === 0 ? storageTank(600 + k, 14, 15, k % 2 === 0) : k % 3 === 1 ? hortonSphere(600 + k, 8) : distillationTower(600 + k, 34 + (k % 4) * 4)), 'refinery unit', 1, true, 6);
  {
    const s = o.sectors.refinery;
    if (s) {
      const i = Math.floor((s[0] + s[1]) / 2), a = R[i % n], b = R[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, nx = -uz, nz = ux;
      // the pipe rack runs alongside the track (its length along the road), behind the barriers
      for (const d of [22, 28, 36, 44]) {
        const x = (a[0] + b[0]) / 2 + nx * d, z = (a[1] + b[1]) / 2 + nz * d;
        if (place(pipeRack(60), x, z, Math.atan2(b[1] - a[1], -(b[0] - a[0])) + Math.PI / 2, 'pipe rack', 'building', 2)) break;
      }
      for (let d = 60; d < 200; d += 10) { const p = R[s[1] % n], x = p[0] + (p[0] - cx) / Math.hypot(p[0] - cx, p[1] - cz) * d, z = p[1] + (p[1] - cz) / Math.hypot(p[0] - cx, p[1] - cz) * d; if (place(flareStack(46), x, z, 0, 'flare', 'pillar')) break; }
    }
  }
  // Infill leftover industrial frontage with smaller independent service lots.
  line('container_yard', 18, k => containerBlock(820+k,2,4,3), 'transfer yard', 1, true);
  line('rail_yard', 18, k => bulkWarehouse(900+k,22,27,8), 'freight depot', 1, true, 12);
  line('warehouse', 16, k => bulkWarehouse(950+k,18,24,8), 'service shop', 1, true);
  // ---- the freight rail yard on the Port Branch, under the bridge: sidings either side of the main line, wagon strings, a locomotive, a gantry, relay huts ----
  if (o.rail) {
    const { x: rx, z: rz } = o.rail, L = Math.hypot(o.rail.dx, o.rail.dz) || 1, ux = o.rail.dx / L, uz = o.rail.dz / L, vx = -uz, vz = ux;
    const yaw = Math.atan2(ux, uz), LEN = 420;
    const kinds: WagonKind[] = ['hopper', 'tanker', 'boxcar', 'flatcar'];
    for (const off of [-13.5, -9, -4.5, 4.5, 9, 13.5]) {
      // Trace a continuous siding from the bridge out. Stop at the first
      // obstruction instead of restarting beyond it with stranded rolling stock.
      for (const sign of [-1,1]) {
        const at = (s:number) => {
          const x=rx+ux*s+vx*off, z=rz+uz*s+vz*off;
          return {x,z,y:o.ground(x,z)};
        };
        for (let i=0;i<LEN/60;i++) {
          const s=sign*(i*30+15), p=at(s), a=at(s-15), b=at(s+15);
          if (Math.abs(a.y-b.y)>1.2 || [a,at(s-7.5),p,at(s+7.5),b].some(q=>
            o.water(q.x,q.z) || o.blocked(q.x,q.z,1.5) || Math.abs(q.y-p.y)>1.2)) break;
          const t=railTrack(30), slope=Math.atan2(a.y-b.y,30);
          t.position.set(p.x,(a.y+b.y)/2-0.1,p.z);
          t.scale.z=Math.hypot(30,a.y-b.y)/30;
          t.rotation.set(slope,yaw,0,'YXZ');
          group.add(t); counts.track=(counts.track??0)+1;
          if (i===0 || rnd()>0.8) continue;
          const w=i===1 && sign===1 ? locomotive(700+s) : wagon(kinds[Math.floor(rnd()*kinds.length)],700+s+off*10);
          w.position.set(p.x,t.position.y+0.75,p.z); w.rotation.copy(t.rotation);
          group.add(w); counts.rollingStock=(counts.rollingStock??0)+1;
          solids.push({x:p.x,z:p.z,hw:1.5,hd:8,rot:yaw,kind:'building'});
        }
      }
    }
    for (const s of [-170, 150]) { const x = rx + ux * s, z = rz + uz * s; if (!o.blocked(x, z, 4)) { const g = signalGantry(7); g.position.set(x, o.ground(x, z), z); g.rotation.y = yaw + Math.PI / 2; group.add(g); counts.gantry = (counts.gantry ?? 0) + 1; } }
    for (const s of [-120, -40, 60]) { const x = rx + ux * s + vx * 19, z = rz + uz * s + vz * 19; if (!o.blocked(x, z, 3) && !o.water(x, z)) { const h = relayHut(); h.position.set(x, o.ground(x, z), z); h.rotation.y = yaw; group.add(h); counts.relayHut = (counts.relayHut ?? 0) + 1; } }
  }
  return { group, counts, at, solids, lots: placed };
}

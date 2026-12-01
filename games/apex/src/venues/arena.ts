import * as THREE from 'three';
import { DetailBatch } from '../detailBatch';
import { rectPt, type P2, type Wall } from './geom';
import { Strip, frameAt, signBoard, standBlock, venueMats } from './kit';
import { designMoto, supercrossLoop, type MotoDesign } from './moto';

// Ironport Arena: the downtown arena landmark, now a building you can drive into. Two vehicle tunnels (east and west ends) run under the stands to a dirt
// floor; a supercross track fills most of the floor and a 100 m truck-pull lane runs down the north side behind a concrete barrier. Stands all round,
// trusses and lighting under the roof, a centre-hung scoreboard. The roof casts no sun shadow, so the bowl is lit like a show.

export interface ArenaSpec { id: string; name: string; x: number; z: number; rot: number; w: number; d: number; replacesSlug?: string }
export interface ArenaDesign {
  spec: ArenaSpec; level: number; hw: number; hd: number; fw: number; fd: number;
  sx: MotoDesign;
  pull: { start: P2; dir: P2; yaw: number; length: number; half: number; mid: P2 };
  tunnels: { inside: P2; outside: P2; yaw: number }[];          // yaw faces into the building
}

const TUN_Z = 32, TUN_HALF = 4.2, FLOOR_LIFT = 0.05, ROOF = 30;

export function designArena(spec: ArenaSpec, level: number): ArenaDesign {
  const hw = spec.w / 2, hd = spec.d / 2, fw = hw - 22, fd = hd - 22;
  const P = (lx: number, lz: number): P2 => rectPt(spec.x, spec.z, spec.rot, lx, lz);
  const sx = designMoto({ id: spec.id + '_sx', name: spec.name + ' Supercross', kind: 'supercross', xz: supercrossLoop(spec.x, spec.z, spec.rot).map((p) => [p.x, p.z]) }, () => level, { flat: level + FLOOR_LIFT, half: 3.4 });
  const c = Math.cos(spec.rot), s = Math.sin(spec.rot), dir = { x: c, z: -s };          // local +x
  const start = P(-62, 49);
  return {
    spec, level, hw, hd, fw, fd, sx,
    pull: { start, dir, yaw: Math.atan2(dir.x, dir.z), length: 100, half: 6.5, mid: P(-12, 49) },
    tunnels: [
      { inside: P(-fw + 6, TUN_Z), outside: P(-hw - 14, TUN_Z), yaw: Math.atan2(dir.x, dir.z) },
      { inside: P(fw - 6, TUN_Z), outside: P(hw + 14, TUN_Z), yaw: Math.atan2(-dir.x, -dir.z) },
    ],
  };
}

/** inside the building's footprint */
export function inArena(D: ArenaDesign, x: number, z: number, pad = 0): boolean {
  const dx = x - D.spec.x, dz = z - D.spec.z, c = Math.cos(D.spec.rot), s = Math.sin(D.spec.rot);
  return Math.abs(dx * c - dz * s) <= D.hw + pad && Math.abs(dx * s + dz * c) <= D.hd + pad;
}
/** on the arena floor or in a tunnel (where the dirt is the ground) */
export function onArenaFloor(D: ArenaDesign, x: number, z: number): boolean {
  const dx = x - D.spec.x, dz = z - D.spec.z, c = Math.cos(D.spec.rot), s = Math.sin(D.spec.rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return (Math.abs(lx) <= D.fw && Math.abs(lz) <= D.fd) || (Math.abs(lx) <= D.hw + 2 && Math.abs(lz - TUN_Z) <= TUN_HALF);
}

export interface ArenaBuild { group: THREE.Group; landmark: THREE.Group; surfaces: THREE.Mesh[]; walls: Wall[]; sled: THREE.Group }

export function buildArena(D: ArenaDesign): ArenaBuild {
  const M = venueMats(), S = D.spec;
  const group = new THREE.Group(); group.name = 'circuit:venue_' + S.id;
  const landmark = new THREE.Group(); landmark.name = 'venue-landmark:' + S.id;
  const P = (lx: number, lz: number): P2 => rectPt(S.x, S.z, S.rot, lx, lz);
  const V = (lx: number, y: number, lz: number): THREE.Vector3 => { const p = P(lx, lz); return new THREE.Vector3(p.x, y, p.z); };
  const y0 = D.level, yf = D.level + FLOOR_LIFT;
  // the dirt floor and the two tunnel floors (a 6 m grid, faces up: rows along local +z, columns along local +x)
  const floor = new Strip();
  const grid = (x0: number, x1: number, z0: number, z1: number, step: number): void => {
    const nx = Math.max(1, Math.round((x1 - x0) / step)), nz = Math.max(1, Math.round((z1 - z0) / step)), rows: number[] = [];
    for (let j = 0; j <= nz; j++) {
      const lz = z0 + (z1 - z0) * j / nz;
      rows.push(floor.row(Array.from({ length: nx + 1 }, (_, i) => { const lx = x0 + (x1 - x0) * i / nx, p = P(lx, lz); return { x: p.x, y: yf, z: p.z, u: lx / 6, v: lz / 6, c: 0xb7987a }; })));
    }
    // rows run along local +z and columns along local +x; local (x, z) maps to the world by a rotation, which keeps this winding facing up
    for (let j = 0; j < nz; j++) floor.join(rows[j], rows[j + 1], nx + 1, false);
  };
  grid(-D.fw, D.fw, -D.fd, D.fd, 6);
  grid(-D.hw - 3, -D.fw, TUN_Z - TUN_HALF, TUN_Z + TUN_HALF, 4);
  grid(D.fw, D.hw + 3, TUN_Z - TUN_HALF, TUN_Z + TUN_HALF, 4);
  const floorMesh = floor.mesh(M.dirt, 'arena floor');
  group.add(floorMesh);
  // the pull lane's paint: the start line, a line every 10 m and the full-pull line
  const paint = new Strip();
  for (let m = 0; m <= D.pull.length; m += 10) {
    const lx = -62 + m, w = m === 0 || m === D.pull.length ? 0.5 : 0.18, col = m === D.pull.length ? 0xd7262e : 0xf4f4f4;
    paint.quad(V(lx - w, yf + 0.02, 49 - D.pull.half), V(lx - w, yf + 0.02, 49 + D.pull.half), V(lx + w, yf + 0.02, 49 + D.pull.half), V(lx + w, yf + 0.02, 49 - D.pull.half), col);
  }
  group.add(paint.mesh(M.paint, 'pull lane paint'));
  const kit = new DetailBatch('Ironport Arena interior');
  frameAt(kit, S.x, y0, S.z, S.rot);                                                // the kit works in the arena's local frame from here (local +z = world (sin rot, cos rot))
  // the floor barrier (concrete, with tunnel gaps), the pull lane's barriers
  const barrier = (x0: number, z0: number, x1: number, z1: number): void => { const L = Math.hypot(x1 - x0, z1 - z0); kit.box((x0 + x1) / 2, FLOOR_LIFT + 0.6, (z0 + z1) / 2, x0 === x1 ? 0.6 : L, 1.2, x0 === x1 ? L : 0.6, 0xd9d9d3); };
  barrier(-D.fw, -D.fd, D.fw, -D.fd); barrier(-D.fw, D.fd, D.fw, D.fd);
  for (const sx of [-1, 1]) { barrier(sx * D.fw, -D.fd, sx * D.fw, TUN_Z - TUN_HALF); barrier(sx * D.fw, TUN_Z + TUN_HALF, sx * D.fw, D.fd); }
  barrier(-D.fw + 6, 49 - D.pull.half - 0.6, D.fw - 6, 49 - D.pull.half - 0.6);
  // stands on all four sides (split at the tunnels), their fronts at the floor barrier
  const standAt = (lx: number, lz: number, yaw: number, len: number): void => {
    const m = new THREE.Matrix4().makeRotationY(S.rot).multiply(new THREE.Matrix4().compose(new THREE.Vector3(lx, 0, lz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
    kit.frame(new THREE.Matrix4().makeTranslation(S.x, y0, S.z).multiply(m));
    standBlock(kit, len, 21, { roof: false, crowd: 0.82, seed: Math.round(lx + lz * 3), seat: [0x2d2f6b, 0x2d2f6b, 0xb3124f, 0x1e1f24] });
  };
  standAt(0, D.fd + 0.8, 0, D.fw * 2);
  standAt(0, -D.fd - 0.8, Math.PI, D.fw * 2);
  const lowLen = TUN_Z - TUN_HALF + D.fd, highLen = D.fd - TUN_Z - TUN_HALF;
  for (const sx of [-1, 1]) {
    standAt(sx * (D.fw + 0.8), (-D.fd + TUN_Z - TUN_HALF) / 2, sx * Math.PI / 2, lowLen);
    standAt(sx * (D.fw + 0.8), (TUN_Z + TUN_HALF + D.fd) / 2, sx * Math.PI / 2, highLen);
  }
  frameAt(kit, S.x, y0, S.z, S.rot);
  // tunnel walls and lintels
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box(sx * (D.fw + D.hw) / 2, 3.2, TUN_Z + sz * (TUN_HALF + 0.3), D.hw - D.fw, 6.4, 0.6, 0x9a9b96);
  // roof trusses with lighting, a centre-hung scoreboard
  for (let lx = -D.hw + 8; lx <= D.hw - 8; lx += 12) {
    kit.beam([lx, ROOF - 1, -D.hd], [lx, ROOF - 1, D.hd], 0.6, 0x4a5058);
    kit.beam([lx, ROOF - 4, -D.hd + 6], [lx, ROOF - 4, D.hd - 6], 0.35, 0x4a5058);
    for (let lz = -D.hd + 10; lz <= D.hd - 10; lz += 14) { kit.beam([lx, ROOF - 1, lz], [lx, ROOF - 4, lz + 7], 0.2, 0x4a5058); kit.box(lx, ROOF - 4.6, lz, 1.6, 0.4, 1.6, 0xfff6dc, 1); }
  }
  kit.beam([0, ROOF - 4, 0], [0, 23, 0], 0.4, 0x2c3138);
  kit.box(0, 20.5, 0, 14, 5, 14, 0x1b1d22, 1);
  frameAt(kit, 0, 0, 0, 0);
  group.add(kit.build());
  for (let k = 0; k < 4; k++) {
    const a = S.rot + k * Math.PI / 2, sign = signBoard(k % 2 ? 'SUPERCROSS' : 'IRONPORT ARENA', 13.6, 4.6, '#06040c', '#ffffff', '#ff2d9a');
    sign.position.set(S.x + Math.sin(a) * 7.05, y0 + 20.5, S.z + Math.cos(a) * 7.05); sign.rotation.y = a;
    group.add(sign);
  }
  // the shell (a landmark, never culled with the details): concrete base with a glass band, metal cladding above, a magenta crown stripe; tunnel mouths open
  const shell = new Strip();
  const sideRuns: [number, number, number, number][] = [[-D.hw, -D.hd, D.hw, -D.hd], [D.hw, -D.hd, D.hw, D.hd], [D.hw, D.hd, -D.hw, D.hd], [-D.hw, D.hd, -D.hw, -D.hd]];
  const bands: [number, number, number][] = [[0, 3, 0xb9bab4], [3, 7.5, 0x24364a], [7.5, ROOF - 2.2, 0xc9ced3], [ROOF - 2.2, ROOF - 1, 0xff2d9a], [ROOF - 1, ROOF + 0.6, 0xc9ced3]];
  for (const [x0, z0, x1, z1] of sideRuns) {
    const L = Math.hypot(x1 - x0, z1 - z0), steps = Math.ceil(L / 4);
    for (let q = 0; q < steps; q++) {
      const t0 = q / steps, t1 = (q + 1) / steps;
      const ax = x0 + (x1 - x0) * t0, az = z0 + (z1 - z0) * t0, bx = x0 + (x1 - x0) * t1, bz = z0 + (z1 - z0) * t1;
      const tunnel = Math.abs(Math.abs(ax) - D.hw) < 0.1 && Math.abs(ax - bx) < 0.1 && Math.max(az, bz) > TUN_Z - TUN_HALF && Math.min(az, bz) < TUN_Z + TUN_HALF;
      for (const [h0, h1, col] of bands) {
        if (tunnel && h1 <= 6.4) continue;                                              // the tunnel mouth
        const lo = tunnel ? Math.max(h0, 6.4) : h0;
        shell.quad(V(bx, y0 + lo, bz), V(ax, y0 + lo, az), V(ax, y0 + h1, az), V(bx, y0 + h1, bz), q % 6 === 0 && col === 0xc9ced3 ? 0xaeb4ba : col);
      }
    }
  }
  const shellMesh = shell.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25, side: THREE.DoubleSide }), 'arena shell');
  shellMesh.castShadow = true;
  landmark.add(shellMesh);
  // the roof: a shallow vault across the short way
  const roof = new Strip(), rrows: number[] = [];
  for (let j = 0; j <= 20; j++) {
    const lz = -D.hd + (2 * D.hd) * j / 20, arch = 4.5 * (1 - (lz / D.hd) ** 2);
    rrows.push(roof.row([-D.hw - 1, -D.hw / 2, 0, D.hw / 2, D.hw + 1].map((lx) => { const p = V(lx, y0 + ROOF + 0.6 + arch, lz); return { x: p.x, y: p.y, z: p.z, u: lx / 10, v: lz / 10, c: j % 4 === 0 ? 0xb7bcc0 : 0xd2d6d9 }; })));
  }
  for (let j = 0; j < 20; j++) roof.join(rrows[j], rrows[j + 1], 5, false);
  const roofMesh = roof.mesh(M.roof, 'arena roof'); roofMesh.castShadow = false;
  landmark.add(roofMesh);
  for (const [lx, a] of [[-D.hw - 0.4, -Math.PI / 2], [D.hw + 0.4, Math.PI / 2]] as [number, number][]) {
    const sign = signBoard(S.name.toUpperCase(), 60, 7, '#14001c', '#ffffff', '#ff2d9a');
    const p = V(lx, y0 + 17, -20); sign.position.copy(p); sign.rotation.y = S.rot + a;
    landmark.add(sign);
  }
  // the sled for the truck pull: a steel deck on skids with the weight box that slides forward as it is pulled
  const sled = new THREE.Group(); sled.name = 'pull sled';
  { const deck = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.5, 9), M.steel); deck.position.y = 0.45; sled.add(deck);
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.6, 2.4), new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.6 })); box.name = 'weight'; box.position.set(0, 1.5, -3); sled.add(box);
    const pan = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.3, 1.6), M.steel); pan.position.set(0, 0.2, 4.4); pan.rotation.x = 0.35; sled.add(pan);
    for (const sx of [-1.3, 1.3]) { const skid = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 9.4), M.steel); skid.position.set(sx, 0.12, 0); sled.add(skid); } }
  const p0 = D.pull.start; sled.position.set(p0.x, yf, p0.z); sled.rotation.y = D.pull.yaw;
  group.add(sled);
  // the walls a car meets: the shell (tunnel mouths open), the floor barrier (tunnel gaps), the tunnel sides, the pull lane barrier
  const W = (pts: [number, number][], top: number, half: number, id?: string): Wall => ({ pts: pts.map(([lx, lz]) => P(lx, lz)), closed: false, top, base: y0, half, id });
  const walls: Wall[] = [
    W([[-D.hw, TUN_Z + TUN_HALF], [-D.hw, D.hd], [D.hw, D.hd], [D.hw, TUN_Z + TUN_HALF]], ROOF, 1.0, 'shell-n'),
    W([[-D.hw, TUN_Z - TUN_HALF], [-D.hw, -D.hd], [D.hw, -D.hd], [D.hw, TUN_Z - TUN_HALF]], ROOF, 1.0, 'shell-s'),
    W([[-D.fw, TUN_Z + TUN_HALF], [-D.fw, D.fd], [D.fw, D.fd], [D.fw, TUN_Z + TUN_HALF]], 1.3, 0.6, 'floor-n'),
    W([[-D.fw, TUN_Z - TUN_HALF], [-D.fw, -D.fd], [D.fw, -D.fd], [D.fw, TUN_Z - TUN_HALF]], 1.3, 0.6, 'floor-s'),
    W([[-D.hw - 2, TUN_Z + TUN_HALF], [-D.fw, TUN_Z + TUN_HALF]], 6.4, 0.6), W([[-D.hw - 2, TUN_Z - TUN_HALF], [-D.fw, TUN_Z - TUN_HALF]], 6.4, 0.6),
    W([[D.hw + 2, TUN_Z + TUN_HALF], [D.fw, TUN_Z + TUN_HALF]], 6.4, 0.6), W([[D.hw + 2, TUN_Z - TUN_HALF], [D.fw, TUN_Z - TUN_HALF]], 6.4, 0.6),
    W([[-D.fw + 6, 49 - D.pull.half - 0.6], [D.fw - 6, 49 - D.pull.half - 0.6]], 1.3, 0.6, 'pull-barrier'),
  ];
  return { group, landmark, surfaces: [floorMesh], walls, sled };
}

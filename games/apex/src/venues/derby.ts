import * as THREE from 'three';
import { DetailBatch } from '../detailBatch';
import { rectPt, roundedRect, type P2, type Wall } from './geom';
import { Strip, frameAt, lightMast, signBoard, standBlock, venueMats } from './kit';

// A demolition derby bowl: a mud floor inside a ring of concrete jersey barriers (a gate at one end lets cars in and out; it is closed while a derby runs),
// grandstands down both long sides, light masts at the corners. The fairground bowl has a Ferris wheel, barns and food stands round it; the speedbowl
// on the industrial bank has stacked containers and a scoreboard.

export interface BowlSpec { id: string; name: string; kind: 'fairground' | 'speedbowl'; x: number; z: number; rot: number; arenaW: number; arenaD: number; w: number; d: number }
export interface BowlDesign {
  spec: BowlSpec; level: number; hw: number; hd: number; r: number;
  gate: { mid: P2; out: P2; yaw: number };           // the gate's middle, the way out of it (unit), the yaw facing out
}

export function designBowl(spec: BowlSpec, level: number): BowlDesign {
  const hw = spec.arenaW / 2, hd = spec.arenaD / 2, c = Math.cos(spec.rot), s = Math.sin(spec.rot);
  const mid = rectPt(spec.x, spec.z, spec.rot, hw + 0.6, 0);
  const out = { x: c, z: -s };                                                      // local +x in the world
  return { spec, level, hw, hd, r: 14, gate: { mid, out, yaw: Math.atan2(out.x, out.z) } };
}

/** inside the bowl's barrier ring */
export function inBowl(D: BowlDesign, x: number, z: number, pad = 0): boolean {
  const dx = x - D.spec.x, dz = z - D.spec.z, c = Math.cos(D.spec.rot), s = Math.sin(D.spec.rot);
  const lx = Math.abs(dx * c - dz * s), lz = Math.abs(dx * s + dz * c);
  const ax = lx - (D.hw - D.r), az = lz - (D.hd - D.r);
  return Math.hypot(Math.max(ax, 0), Math.max(az, 0)) + Math.min(Math.max(ax, az), 0) <= D.r + pad;
}

export interface BowlBuild { group: THREE.Group; surfaces: THREE.Mesh[]; walls: Wall[] }

export function buildBowl(D: BowlDesign, ground: (x: number, z: number) => number, gateClosed: () => boolean): BowlBuild {
  const M = venueMats(), S = D.spec;
  const group = new THREE.Group(); group.name = 'circuit:venue_' + S.id;
  const y0 = D.level + 0.05;
  // the floor: rings of the bowl's outline shrinking to the middle, plus an apron out through the gate
  const floor = new Strip();
  const outline = roundedRect(S.x, S.z, S.rot, D.hw + 1.2, D.hd + 1.2, D.r + 1.2, 3);
  const rings = [0, 0.3, 0.6, 0.85, 1].map((k) => floor.row([...outline, outline[0]].map((p) => {
    const x = S.x + (p.x - S.x) * k, z = S.z + (p.z - S.z) * k;
    const churn = 0.88 + 0.12 * Math.sin(x * 0.7 + z * 0.3);
    return { x, y: y0, z, u: x / 7, v: z / 7, c: new THREE.Color(0xb59b80).multiplyScalar(churn).getHex() };
  })));
  for (let i = 0; i < rings.length - 1; i++) floor.join(rings[i], rings[i + 1], outline.length + 1, true);   // rings grow outward, columns run round: faces up
  {
    const a = rectPt(S.x, S.z, S.rot, D.hw - 2, -6), b = rectPt(S.x, S.z, S.rot, D.hw + 14, -6), c2 = rectPt(S.x, S.z, S.rot, D.hw + 14, 6), d = rectPt(S.x, S.z, S.rot, D.hw - 2, 6);
    floor.quad(new THREE.Vector3(a.x, y0, a.z), new THREE.Vector3(d.x, y0, d.z), new THREE.Vector3(c2.x, y0, c2.z), new THREE.Vector3(b.x, y0, b.z), 0xa48a70);
  }
  const floorMesh = floor.mesh(M.mud, 'derby floor ' + S.id);
  group.add(floorMesh);
  // the barrier ring: jersey barriers every ~3 m, with the gate gap at the +x end
  const ring = roundedRect(S.x, S.z, S.rot, D.hw + 0.6, D.hd + 0.6, D.r + 0.6, 3);
  const inGate = (p: P2): boolean => { const dx = p.x - S.x, dz = p.z - S.z, c = Math.cos(S.rot), s = Math.sin(S.rot); return dx * c - dz * s > D.hw - 2 && Math.abs(dx * s + dz * c) < 5.5; };
  let startAt = ring.findIndex((p, i) => inGate(ring[(i - 1 + ring.length) % ring.length]) && !inGate(p));
  if (startAt < 0) startAt = 0;
  const open: P2[] = [];
  for (let k = 0; k < ring.length; k++) { const p = ring[(startAt + k) % ring.length]; if (inGate(p)) break; open.push(p); }
  const kit = new DetailBatch('Derby bowl ' + S.id);
  for (let i = 0; i < open.length - 1; i++) {
    const a = open[i], b = open[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
    frameAt(kit, (a.x + b.x) / 2, y0, (a.z + b.z) / 2, Math.atan2(b.x - a.x, b.z - a.z));
    kit.box(0, 0.42, 0, 0.62, 0.84, L + 0.05, i % 9 === 0 ? 0xd7262e : i % 9 === 4 ? 0x2a5aa8 : 0xcfcfc8);
  }
  // the gate: two steel gates that stand closed across the gap while a derby runs (the wall below is only solid then)
  const g0 = open[open.length - 1], g1 = open[0];
  const gateMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.4, Math.hypot(g1.x - g0.x, g1.z - g0.z)), M.steel);
  gateMesh.position.set((g0.x + g1.x) / 2, y0 + 0.7, (g0.z + g1.z) / 2); gateMesh.rotation.y = Math.atan2(g1.x - g0.x, g1.z - g0.z);
  gateMesh.userData.isGate = true;
  group.add(gateMesh);
  // grandstands down both long sides, facing in; light masts at the corners
  for (const side of [-1, 1]) {
    const p = rectPt(S.x, S.z, S.rot, -4, side * (D.hd + 6.5));
    frameAt(kit, p.x, Math.min(ground(p.x, p.z), y0), p.z, side > 0 ? S.rot : S.rot + Math.PI);
    standBlock(kit, D.hw * 2 - 22, 12, { roof: S.kind === 'speedbowl', seed: S.id.length * 13 + side, crowd: 0.7, seat: S.kind === 'fairground' ? [0x9d6b3a, 0x8a5a2e] : [0x3b3f46, 0x23262b, 0xd7262e] });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const p = rectPt(S.x, S.z, S.rot, sx * (D.hw + 9), sz * (D.hd + 4));
    frameAt(kit, p.x, ground(p.x, p.z), p.z, 0);
    lightMast(kit, 22, Math.atan2(S.x - p.x, S.z - p.z));
  }
  if (S.kind === 'fairground') {
    // a Ferris wheel, two red barns and a row of food stands
    const fw = rectPt(S.x, S.z, S.rot, -D.hw - 30, D.hd + 24), fy = ground(fw.x, fw.z);
    frameAt(kit, fw.x, fy, fw.z, S.rot);
    const R = 14, hub = R + 2;
    for (const sx of [-1.2, 1.2]) { kit.beam([sx, 0, -5], [sx, hub, 0], 0.4, 0xdedede); kit.beam([sx, 0, 5], [sx, hub, 0], 0.4, 0xdedede); }
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, b = ((k + 1) / 16) * Math.PI * 2;
      kit.beam([0, hub, 0], [0, hub + Math.sin(a) * R, Math.cos(a) * R], 0.12, 0xdedede);
      kit.beam([0, hub + Math.sin(a) * R, Math.cos(a) * R], [0, hub + Math.sin(b) * R, Math.cos(b) * R], 0.2, 0xd7262e);
      kit.box(0, hub + Math.sin(a) * R - 1.2, Math.cos(a) * R, 1.6, 1.4, 1.4, [0xf2c200, 0x2a5aa8, 0xd7262e, 0x3aa35b][k % 4], 1);
    }
    for (const [lx, lz] of [[D.hw + 30, -D.hd - 22], [D.hw + 30, D.hd + 18]]) {
      const b = rectPt(S.x, S.z, S.rot, lx, lz);
      frameAt(kit, b.x, ground(b.x, b.z), b.z, S.rot);
      kit.box(0, 3.5, 0, 16, 7, 26, 0x9e2b22); kit.box(0, 8.4, 0, 12, 2.8, 26.4, 0x5a3a2a); kit.box(0, 2.6, 13.05, 5, 5.2, 0.1, 0xefe6d8);
    }
    for (let k = 0; k < 5; k++) {
      const b = rectPt(S.x, S.z, S.rot, -D.hw + 10 + k * 14, -D.hd - 26);
      frameAt(kit, b.x, ground(b.x, b.z), b.z, S.rot);
      kit.box(0, 1.3, 0, 5, 2.6, 3.5, 0xf2f2f2); kit.box(0, 2.9, 0, 5.6, 0.25, 4.2, [0xd7262e, 0xf2c200, 0x2a5aa8][k % 3]);
    }
  } else {
    // stacked shipping containers behind the far end and a scoreboard over it
    for (let k = 0; k < 8; k++) {
      const b = rectPt(S.x, S.z, S.rot, -D.hw - 16 - (k % 2) * 3, -D.hd + 8 + Math.floor(k / 2) * 14);
      frameAt(kit, b.x, ground(b.x, b.z), b.z, S.rot + Math.PI / 2);
      for (let lvl = 0; lvl < 1 + (k % 3); lvl++) kit.box(0, 1.3 + lvl * 2.6, 0, 2.44, 2.59, 12.2, [0x2a5aa8, 0xb0402a, 0x3a7a46, 0x8a8f94, 0xd18f2a][(k + lvl) % 5], 1);
    }
  }
  frameAt(kit, 0, 0, 0, 0);
  group.add(kit.build());
  {
    const p = rectPt(S.x, S.z, S.rot, -D.hw - 5, 0);
    const sign = signBoard(S.name.toUpperCase(), 34, 4.2, '#160b06', '#ffffff', S.kind === 'fairground' ? '#f2c200' : '#ff2d9a');
    sign.position.set(p.x, y0 + 13, p.z); sign.rotation.y = S.rot + Math.PI / 2;
    group.add(sign);
  }
  const walls: Wall[] = [
    { pts: open, closed: false, top: 1.3, base: y0, half: 0.75, id: S.id + ':ring' },
    { pts: [g0, g1], closed: false, top: 1.6, base: y0, half: 0.75, id: S.id + ':gate', enabled: gateClosed },
  ];
  // the stands' front parapets are solid from outside too
  for (const side of [-1, 1]) walls.push({ pts: [rectPt(S.x, S.z, S.rot, -D.hw + 7, side * (D.hd + 6)), rectPt(S.x, S.z, S.rot, D.hw - 15, side * (D.hd + 6))], closed: false, top: 12, base: y0, half: 0.6 });
  return { group, surfaces: [floorMesh], walls };
}

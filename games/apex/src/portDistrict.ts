import * as THREE from 'three';
import { GRID } from './grid';
import { containerBlock, flareStack, pipeRack, quayCrane, storageTank } from './library/industrial';
import { cargoShip, concretePier, floodMast, reachStacker, rtgCrane, tugboat, yardTractor } from './library/port';

/**
 * The Ironworks port district's ground and props (planned in tools/plan_port_district.py, data in region/port_district.json):
 * the bluff is cut down to a level platform with graded slopes, then the quay, two piers on piles, gantry cranes, ships alongside, container stacks, a tank farm with bunds, a pipe rack,
 * a flare stack and a fence are built on it, every piece from the asset library (src/library/industrial.ts, src/library/port.ts). The caller merges the group by material.
 */
export interface PortData {
  platform: { poly: number[][]; y: number };
  piers: { x: number; z: number; len: number; w: number }[];
  ships: { x: number; z: number; len: number; w: number; rot: number; color: number; kind?: 'container' | 'bulk' }[];
  cranes: { x: number; z: number; rot: number }[];
  containers: number[][];                         // x, z, columns (length-wise), rows
  tanks: { x: number; z: number; r: number; h: number; roof: string }[];
  pipeRack: number[][];
  flare: number[];
  fence: number[][];
}

function inPoly(poly: number[][], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function distToPoly(poly: number[][], x: number, z: number): number {
  let d = 1e18;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    d = Math.min(d, Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z));
  }
  return d;
}
export function inPort(p: PortData | null, x: number, z: number, margin = 0): boolean {
  if (!p) return false;
  return inPoly(p.platform.poly, x, z) || (margin > 0 && distToPoly(p.platform.poly, x, z) < margin);
}

/** cut (or fill) the ground to the platform: flat inside the outline, sloping 1:2.2 back up to the old ground outside it, never raised above the old water-side ground */
export function carvePlatform(heights: Float32Array, W: number, H: number, mpp: number, p: PortData): void {
  const poly = p.platform.poly, y = p.platform.y;
  let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
  for (const q of poly) { mnx = Math.min(mnx, q[0]); mxx = Math.max(mxx, q[0]); mnz = Math.min(mnz, q[1]); mxz = Math.max(mxz, q[1]); }
  const R = 90;
  const x0 = Math.max(0, Math.floor(((mnx - R) - GRID.ox) / mpp + W / 2)), x1 = Math.min(W - 1, Math.ceil(((mxx + R) - GRID.ox) / mpp + W / 2));
  const z0 = Math.max(0, Math.floor(((mnz - R) - GRID.oz) / mpp + H / 2)), z1 = Math.min(H - 1, Math.ceil(((mxz + R) - GRID.oz) / mpp + H / 2));
  for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
    const x = (((ix - W / 2) * mpp) + GRID.ox), z = (((iz - H / 2) * mpp) + GRID.oz), k = iz * W + ix, old = heights[k];
    if (inPoly(poly, x, z)) { heights[k] = y; continue; }
    if (old <= y) continue;                                                    // lower ground outside (the water side) stays
    const d = distToPoly(poly, x, z), reach = Math.min(R, Math.max(12, (old - y) * 2.2));
    if (d >= reach) continue;
    const t = d / reach, w = 1 - t * t * (3 - 2 * t);
    heights[k] = old * (1 - w) + (y + (old - y) * Math.min(1, d / reach)) * w;
  }
}

export interface PortSolid { x: number; z: number; hw: number; hd: number; rot: number; kind: 'container' | 'pillar' }
export interface Port { group: THREE.Group; solids: PortSolid[] }

export function buildPortDistrict(p: PortData, o: { waterY: number; /** something runs here (a race course): no machinery stands within r */ keepOff?: (x: number, z: number, r: number) => boolean }): Port {
  const off = (x: number, z: number, r: number): boolean => !o.keepOff?.(x, z, r);
  const group = new THREE.Group(); group.name = 'port-district';
  const solids: PortSolid[] = [];
  const y0 = p.platform.y;
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a949c, roughness: 0.55, metalness: 0.5 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(1, 1, 1), tp = new THREE.Vector3();
  const place = (im: THREE.InstancedMesh, i: number, x: number, y: number, z: number, rot: number): void => {
    q.setFromAxisAngle(up, rot); tp.set(x, y, z); im.setMatrixAt(i, m4.compose(tp, q, sc));
  };
  /** a library piece (built along local z) set down at (x, y, z), turned by rot */
  const put = (g: THREE.Group, x: number, y: number, z: number, rot = 0): THREE.Group => { g.position.set(x, y, z); g.rotation.y = rot; group.add(g); return g; };
  // the plan's ships, tugs and tractors face local +x; the library's face +z, a quarter turn round
  const Q = Math.PI / 2;

  // ---- piers: the library's concrete pier on piles (fenders, kerbs, bollards), running out over the river from the quay ----
  p.piers.forEach((pr) => put(concretePier(pr.len, pr.w), pr.x + pr.len / 2, y0, pr.z, Q));

  // ---- ships alongside: library cargo ships (container carriers), and harbour tugs standing by ----
  p.ships.forEach((sh, i) => put(cargoShip(i + 1, sh.len, sh.w, sh.kind ?? 'container', sh.color), sh.x, o.waterY, sh.z, sh.rot + Q));
  if (p.piers.length > 0) {
    put(tugboat(1), p.piers[0].x + p.piers[0].len + 26, o.waterY, p.piers[0].z - 32, 0.35 + Q);
    put(tugboat(2), p.piers[0].x + p.piers[0].len * 0.45, o.waterY, p.piers[0].z - 28, 0.04 + Q);
  }
  if (p.piers.length > 1) put(tugboat(3), p.piers[1].x + p.piers[1].len + 24, o.waterY, p.piers[1].z - 30, -0.25 + Q);

  // ---- yard machinery: a rubber-tyred gantry over each container block, a reach stacker in the transfer lane beside it ----
  for (let bi = 0; bi < p.containers.length; bi++) {
    const [bx, bz, cols, rows] = p.containers[bi];
    const spanW = rows * 2.6 + 5.0;
    const cx = bx + cols * 6.3 + (bi % 2 === 0 ? -4 : 4), cz = bz + rows * 1.3 - 1.3;
    if (off(cx, cz - spanW * 0.5, 7.5) && off(cx, cz + spanW * 0.5, 7.5)) {
      put(rtgCrane(bi + 1, spanW), cx, y0, cz, Q);                                     // its legs either side of the rows (across z)
      solids.push({ x: cx, z: cz - spanW * 0.5, hw: 7, hd: 1.5, rot: 0, kind: 'pillar' });
      solids.push({ x: cx, z: cz + spanW * 0.5, hw: 7, hd: 1.5, rot: 0, kind: 'pillar' });
    }
    const rx = bx - 12, rz = cz + (bi % 2 === 0 ? -4 : 4), rr = bi % 2 === 0 ? 0.25 : -0.35;
    if (off(rx, rz, 5)) {
      put(reachStacker(bi + 1), rx, y0, rz, rr + Q);
      solids.push({ x: rx, z: rz, hw: 4.0, hd: 2.2, rot: rr, kind: 'pillar' });
    }
  }
  // terminal tractors with loaded chassis under the ship-to-shore cranes, and a high-mast floodlight behind each crane
  p.cranes.forEach((c, ci) => {
    if (off(c.x - 16, c.z + (ci % 2 === 0 ? 8 : -8) + 1.5, 4)) put(yardTractor(ci + 1, true), c.x - 16, y0, c.z + (ci % 2 === 0 ? 8 : -8) + 1.5, Math.PI);
    if (off(c.x - 42, c.z, 1.5)) put(floodMast(30), c.x - 42, y0, c.z);
  });

  // ---- the library's ship-to-shore quay cranes ----
  p.cranes.forEach((c, ci) => {
    put(quayCrane(ci + 1), c.x, y0, c.z, c.rot);
    solids.push({ x: c.x, z: c.z, hw: 8.5, hd: 14, rot: c.rot, kind: 'pillar' });
  });

  // ---- container yard: library container blocks, rows square to the quay, on a darker tarmac pad ----
  p.containers.forEach((b, i) => {
    const [bx, bz, cols, rows] = b;
    put(containerBlock(41 + i * 7, cols, rows, 4), bx + 6.2 + (cols - 1) * 6.3, y0, bz + (rows - 1) * 1.3);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(cols * 12.6 + 10, 0.12, rows * 2.6 + 12), dark);
    pad.position.set(bx + cols * 6.3, y0 + 0.07, bz + rows * 1.3 - 1.3); pad.receiveShadow = true; group.add(pad);
    solids.push({ x: bx + cols * 6.3, z: bz + rows * 1.3 - 1.3, hw: cols * 6.3, hd: rows * 1.3, rot: 0, kind: 'container' });
  });

  // ---- tank farm: library storage tanks (domed or floating roof) in their bunds, the pipe rack to the quay, the flare stack ----
  p.tanks.forEach((t, i) => put(storageTank(i + 1, t.r, t.h, t.roof === 'dome'), t.x, y0, t.z));
  if (p.pipeRack.length >= 2) {                                                         // (left out when a race course runs through it)
    const [a, b] = p.pipeRack, len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    put(pipeRack(len, 3), (a[0] + b[0]) / 2, y0, (a[1] + b[1]) / 2, -ang);
  }
  if (p.flare.length >= 2) put(flareStack(40), p.flare[0], y0, p.flare[1]);
  {
    // fence round the plant
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 2.2, 0.15), steel, 400); let fk = 0;
    for (let i = 0; i < p.fence.length; i++) {
      const A = p.fence[i], B = p.fence[(i + 1) % p.fence.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      for (let s = 0; s < L && fk < 400; s += 4) place(posts, fk++, A[0] + (B[0] - A[0]) * s / L, y0 + 1.1, A[1] + (B[1] - A[1]) * s / L, 0);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(L, 1.8, 0.05), new THREE.MeshStandardMaterial({ color: 0x777b7e, roughness: 0.7, transparent: true, opacity: 0.55 }));
      wall.position.set((A[0] + B[0]) / 2, y0 + 1.1, (A[1] + B[1]) / 2); wall.rotation.y = -Math.atan2(B[1] - A[1], B[0] - A[0]); group.add(wall);
    }
    posts.count = fk; group.add(posts);
  }

  // ---- floodlight masts along the quay lane ----
  for (let x = 3700; x < 4060; x += 90) put(floodMast(24), x, y0, 195);
  for (let z = 300; z < 600; z += 90) put(floodMast(24), 4098, y0, z);
  return { group, solids };
}

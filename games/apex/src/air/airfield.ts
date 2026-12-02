import * as THREE from 'three';
import { DetailBatch } from '../detailBatch';
import { inRect, rectPt, type P2 } from '../venues/geom';
import { Strip, frameAt, signBoard, venueMats } from '../venues/kit';

// Meadowbrook Airfield (tools/plan_airfield.py found the site): a 900 m asphalt runway with piano keys and a dashed centre line, a parallel taxiway with
// three connectors, an apron where the planes are parked, two hangars, the skydiving centre, a fuel pump, a windsock and two helipads. Its frame: local z
// along the runway (heading), local x across it, toward the apron side (the side the road comes from).

export interface AirfieldSpec { id: string; name: string; x: number; z: number; heading: number; runway: { length: number; width: number }; level: number; road: [number, number] }
export interface ParkSpot { kind: 'skylark' | 'swift' | 'pelican' | 'heron'; x: number; z: number; heading: number }
export interface AirfieldDesign { spec: AirfieldSpec; side: 1 | -1; level: number; spots: ParkSpot[]; stand: P2; apronEdge: P2; L: (lx: number, lz: number) => P2 }

const TAXI = 38, APRON = 78, APRON_HALF_Z = 70;

export function designAirfield(spec: AirfieldSpec, level: number): AirfieldDesign {
  const rot = spec.heading;
  // the apron goes on the road's side of the runway
  const dx = spec.road[0] - spec.x, dz = spec.road[1] - spec.z, across = dx * Math.cos(rot) - dz * Math.sin(rot);
  const side: 1 | -1 = across >= 0 ? 1 : -1;
  const L = (lx: number, lz: number): P2 => rectPt(spec.x, spec.z, rot, lx * side, lz);
  const face = rot + (side > 0 ? -Math.PI / 2 : Math.PI / 2);                          // parked aircraft face the runway
  const spot = (kind: ParkSpot['kind'], lx: number, lz: number, h = face): ParkSpot => { const p = L(lx, lz); return { kind, x: p.x, z: p.z, heading: h }; };
  const spots = [spot('skylark', APRON + 8, -40), spot('pelican', APRON + 10, -10), spot('swift', APRON + 8, 16), spot('heron', APRON + 20, 58), spot('heron', APRON + 20, -66)];
  return { spec, side, level, spots, stand: L(APRON + 8, -40), apronEdge: L(APRON + 32, 0), L };
}

/** inside the airfield's footprint (runway strip, apron, buildings) */
export function onAirfield(D: AirfieldDesign, x: number, z: number, pad = 0): boolean {
  const s = D.spec, c = rectPt(s.x, s.z, s.heading, D.side * 55, 0);
  return inRect(x, z, c.x, c.z, s.heading, 95, s.runway.length / 2 + 80, pad);
}
/** on the paved surfaces */
export function onAirfieldPaving(D: AirfieldDesign, x: number, z: number): boolean {
  const s = D.spec, dx = x - s.x, dz = z - s.z, c = Math.cos(s.heading), sn = Math.sin(s.heading);
  const lx = (dx * c - dz * sn) * D.side, lz = dx * sn + dz * c, hl = s.runway.length / 2;
  if (Math.abs(lx) <= s.runway.width / 2 + 3 && Math.abs(lz) <= hl) return true;                       // runway
  if (Math.abs(lx - TAXI) <= 7 && Math.abs(lz) <= hl - 20) return true;                               // taxiway
  if (lx >= 0 && lx <= TAXI && [-(hl - 30), 0, hl - 30].some((z) => Math.abs(lz - z) <= 8)) return true;   // connectors
  return lx >= TAXI && lx <= APRON + 40 && Math.abs(lz) <= APRON_HALF_Z;                                 // apron
}

/** the pad the airfield is graded on (pads.ts frame: w across, d along, rot = heading) */
export function airfieldPad(D: AirfieldDesign): { x: number; z: number; w: number; d: number; rot: number } {
  const c = D.L(55, 0);
  return { x: c.x, z: c.z, w: 190, d: D.spec.runway.length + 160, rot: D.spec.heading };
}

export interface AirfieldBuild { group: THREE.Group; surfaces: THREE.Mesh[]; windsock: THREE.Object3D }

export function buildAirfield(D: AirfieldDesign, ground: (x: number, z: number) => number): AirfieldBuild {
  const S = D.spec, M = venueMats(), y0 = D.level + 0.06, hl = S.runway.length / 2, hw = S.runway.width / 2;
  const group = new THREE.Group(); group.name = 'circuit:airfield_' + S.id;
  const V = (lx: number, lz: number, y = y0): THREE.Vector3 => { const p = D.L(lx, lz); return new THREE.Vector3(p.x, y, p.z); };
  // paving: runway, taxiway, connectors, apron, each a flat quad (faces up whichever side the apron is on)
  const pave = new Strip();
  const quad = (x0: number, x1: number, z0: number, z1: number, col: number, y = y0): void => {
    const a = V(x0, z0, y), b = V(x1, z0, y), c = V(x1, z1, y), d = V(x0, z1, y);
    if (D.side > 0) pave.quad(a, d, c, b, col, 3); else pave.quad(a, b, c, d, col, 3);
  };
  quad(-hw, hw, -hl, hl, 0x9a9a98);
  quad(TAXI - 7, TAXI + 7, -(hl - 20), hl - 20, 0x8c8c8a);
  for (const z of [-(hl - 30), 0, hl - 30]) quad(hw, TAXI - 7, z - 8, z + 8, 0x8c8c8a);
  quad(TAXI + 7, APRON + 40, -APRON_HALF_Z, APRON_HALF_Z, 0xa2a29e);
  const paveMesh = pave.mesh(M.asphalt, 'airfield paving');
  group.add(paveMesh);
  // markings: piano keys at both thresholds, a dashed centre line, taxiway yellow line, helipad circles
  const paint = new Strip(), py = y0 + 0.02;
  const pq = (x0: number, x1: number, z0: number, z1: number, col: number): void => { const a = V(x0, z0, py), b = V(x1, z0, py), c = V(x1, z1, py), d = V(x0, z1, py); if (D.side > 0) paint.quad(a, d, c, b, col); else paint.quad(a, b, c, d, col); };
  for (const end of [-1, 1]) for (let k = 0; k < 8; k++) { const x = -hw + 1.5 + k * ((2 * hw - 3) / 8); pq(x, x + 1.6, end * (hl - 36), end * (hl - 6), 0xf4f4f4); }
  for (let z = -hl + 60; z < hl - 60; z += 50) pq(-0.45, 0.45, z, z + 30, 0xf4f4f4);
  for (const x of [-hw + 0.6, hw - 1.1]) pq(x, x + 0.5, -hl + 4, hl - 4, 0xf4f4f4);
  pq(TAXI - 0.2, TAXI + 0.2, -(hl - 20), hl - 20, 0xf2c200);
  for (const [lx, lz] of [[APRON + 20, 58], [APRON + 20, -66]]) {
    for (let k = 0; k < 24; k++) { const a0 = (k / 24) * Math.PI * 2, a1 = ((k + 1) / 24) * Math.PI * 2; const p = (a: number, r: number): THREE.Vector3 => V(lx + Math.cos(a) * r, lz + Math.sin(a) * r, py); if (D.side > 0) paint.quad(p(a0, 7), p(a0, 6.4), p(a1, 6.4), p(a1, 7), 0xf4f4f4); else paint.quad(p(a0, 7), p(a1, 7), p(a1, 6.4), p(a0, 6.4), 0xf4f4f4); }
    pq(lx - 2.2, lx - 1.4, lz - 2.6, lz + 2.6, 0xf4f4f4); pq(lx + 1.4, lx + 2.2, lz - 2.6, lz + 2.6, 0xf4f4f4); pq(lx - 1.4, lx + 1.4, lz - 0.4, lz + 0.4, 0xf4f4f4);
  }
  group.add(paint.mesh(M.paint, 'airfield markings'));
  const kit = new DetailBatch('Meadowbrook Airfield');
  const frame = (lx: number, lz: number, yawLocal: number): void => { const p = D.L(lx, lz); frameAt(kit, p.x, D.level, p.z, S.heading + (D.side > 0 ? 0 : Math.PI) + yawLocal); };
  // two hangars behind the apron, doors open toward it
  for (const [lz, w] of [[-38, 32], [8, 28]] as [number, number][]) {
    frame(APRON + 62, lz, 0);
    kit.box(0, 4.5, 0, 22, 9, w, 0xb8bcc0, 1);
    kit.box(0, 9.6, 0, 22.4, 1.4, w + 0.4, 0x7c8691, 1);
    kit.box(-11.05, 3.8, 0, 0.12, 7.4, w - 4, 0x2a2f35);                               // the open door side faces the apron
  }
  // the skydiving centre: a clubhouse with a deck, the packing shed and the landing target
  frame(APRON + 52, 52, 0);
  kit.box(0, 2.2, 0, 14, 4.4, 20, 0xdcd3c1); kit.box(0, 4.7, 0, 15, 0.6, 21, 0x8a3b2a); kit.box(-8.5, 0.4, 0, 3, 0.8, 20, 0x7a5c3e);
  {
    const p = D.L(APRON + 160, 0), y = ground(p.x, p.z);
    frameAt(kit, p.x, y, p.z, 0);
    for (let k = 0; k < 3; k++) kit.box(0, 0.02 + k * 0.01, 0, 16 - k * 5, 0.04, 16 - k * 5, k % 2 ? 0xf4f4f4 : 0xff6a00);
  }
  // fuel pump, windsock, a row of tie-down markers
  frame(TAXI + 14, -APRON_HALF_Z + 8, 0);
  kit.box(0, 1.6, 0, 2.6, 3.2, 2.6, 0xd7262e, 1); kit.box(0, 0.7, 3, 1, 1.4, 0.6, 0x2a2f35, 1);
  frameAt(kit, 0, 0, 0, 0);
  const sockPos = D.L(hw + 30, hl - 120), sy = ground(sockPos.x, sockPos.z);
  kit.box(sockPos.x, sy + 4, sockPos.z, 0.16, 8, 0.16, 0xd9d9d3, 1);
  group.add(kit.build());
  const windsock = new THREE.Group(); windsock.position.set(sockPos.x, sy + 7.8, sockPos.z);
  const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.45, 2.6, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: 0.8, side: THREE.DoubleSide }));
  sock.rotation.x = Math.PI / 2; sock.position.z = 1.3; windsock.add(sock); group.add(windsock);
  {
    const p = D.L(APRON + 45, 52), sign = signBoard('MEADOWBROOK SKYDIVING', 12, 1.6, '#14001c', '#ffffff', '#ff6a00');
    sign.position.set(p.x, D.level + 6.2, p.z); sign.rotation.y = S.heading + (D.side > 0 ? -Math.PI / 2 : Math.PI / 2); group.add(sign);
    const q = D.L(APRON + 50.9, -38), s2 = signBoard(S.name.toUpperCase(), 18, 2, '#14001c', '#ffffff', '#2457a6');
    s2.position.set(q.x, D.level + 7, q.z); s2.rotation.y = S.heading + (D.side > 0 ? -Math.PI / 2 : Math.PI / 2); group.add(s2);
  }
  return { group, surfaces: [paveMesh], windsock };
}

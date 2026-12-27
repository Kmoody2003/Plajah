// playkit/physics/core/solverTs.ts
//
// Deterministic TypeScript fallback mirroring `rust/plajah-physics` so every Plajah game runs
// identically even before WASM loads or where WASM is unavailable, and tests compare both.

import {
  getMaterialRecord,
  MAT_STONE,
  type MaterialRecord,
  type PhysicsMaterialId,
} from './materials';
import type { ContactEvent, ContactKind } from './contacts';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type BodyKind = 'static' | 'dynamic' | 'kinematic';
export type CoreShape =
  | { kind: 'box'; halfExtents: Vec3 }
  | { kind: 'sphere'; radius: number }
  | { kind: 'capsule'; radius: number; halfHeight: number }
  | { kind: 'trimesh' };

export interface DebrisHandoff {
  bodyId: number;
  materialId: PhysicsMaterialId;
  pos: Vec3;
  vel: Vec3;
  angVel: Vec3;
  halfExtents: Vec3;
}

export interface CoreRaycastHit {
  bodyId: number;
  materialId: PhysicsMaterialId;
  distance: number;
  point: Vec3;
  normal: Vec3;
}

export interface CoreBodySnapshot {
  pos: Vec3;
  rot: Quat;
  vel: Vec3;
  angVel: Vec3;
  sleeping: boolean;
  onGround: boolean;
  structurallyHeld: boolean;
}

export interface CoreBodyDesc {
  kind: BodyKind;
  position: Vec3;
  rotation?: Quat;
  shape: Exclude<CoreShape, { kind: 'trimesh' }>;
  mass?: number;
  materialId?: PhysicsMaterialId;
  friction?: number;
  restitution?: number;
  linearDamping?: number;
  ccd?: boolean;
}

export interface CoreJointDesc {
  kind: 'distance' | 'spring' | 'hinge' | 'fixed';
  bodyA: number;
  bodyB: number;
  restLength?: number;
  stiffness?: number;
  damping?: number;
  minAngle?: number;
  maxAngle?: number;
}

export interface CorePhysicsWorldLike {
  readonly backend: 'wasm' | 'ts';
  setSolverIterations(iters: number): void;
  setDebrisMassThreshold(maxMass: number): void;
  addBody(desc: CoreBodyDesc): number;
  addTrimesh(positions: Float32Array, indices: Uint32Array, materialId?: PhysicsMaterialId, frictionOverride?: number): number;
  removeBody(bodyId: number): boolean;
  applyImpulse(bodyId: number, impulse: Vec3): void;
  setVelocity(bodyId: number, vel: Vec3, angVel?: Vec3): void;
  setGroundAnchor(bodyId: number, anchored: boolean): void;
  setStructurallyHeld(bodyId: number, held: boolean): void;
  addBond(bodyA: number, bodyB: number, area?: number, strengthScale?: number): number;
  applyDamageImpulse(center: Vec3, radius: number, impulse: number): number;
  intactBondCount(): number;
  addJoint(desc: CoreJointDesc): number;
  step(dt: number): void;
  stepN(dt: number, steps: number): void;
  bodyCount(): number;
  awakeCount(): number;
  stateHash(): number;
  readBodyState(bodyId: number): CoreBodySnapshot | null;
  readTransforms(out: Float32Array): number;
  getContactEvents(): ContactEvent[];
  getDebrisHandoffs(): DebrisHandoff[];
  raycast(origin: Vec3, dir: Vec3, maxDist: number): CoreRaycastHit | null;
  applyWaterBuoyancy(bodyId: number, waterY: number, waveFlow: Vec3, waveNormal: Vec3, dt: number): number;
  dispose(): void;
}

const F = Math.fround;

interface V3 { x: number; y: number; z: number }
interface Q4 { x: number; y: number; z: number; w: number }
interface M3 { cx: V3; cy: V3; cz: V3 }
interface Sym3 { xx: number; xy: number; xz: number; yy: number; yz: number; zz: number }
interface Aabb { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }

const v3 = (x: number, y: number, z: number): V3 => ({ x: F(x), y: F(y), z: F(z) });
const vAdd = (a: V3, b: V3): V3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
const vSub = (a: V3, b: V3): V3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const vScale = (a: V3, s: number): V3 => v3(a.x * s, a.y * s, a.z * s);
const vNeg = (a: V3): V3 => v3(-a.x, -a.y, -a.z);
const vDot = (a: V3, b: V3): number => F(F(a.x * b.x) + F(a.y * b.y) + F(a.z * b.z));
const vCross = (a: V3, b: V3): V3 => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const vLenSq = (a: V3): number => vDot(a, a);
const vLen = (a: V3): number => F(Math.sqrt(vLenSq(a)));
const vNorm = (a: V3, fb: V3): V3 => {
  const lsq = vLenSq(a);
  return lsq > 1e-12 ? vScale(a, F(1 / Math.sqrt(lsq))) : fb;
};

function tangentBasis(n: V3): [V3, V3] {
  const t1 = Math.abs(n.x) >= 0.57735
    ? vNorm(v3(n.y, -n.x, 0), v3(1, 0, 0))
    : vNorm(v3(0, n.z, -n.y), v3(0, 0, 1));
  return [t1, vCross(n, t1)];
}

function qNorm(q: Q4): Q4 {
  const lsq = F(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  if (lsq <= 1e-12) return { x: 0, y: 0, z: 0, w: 1 };
  const inv = F(1 / Math.sqrt(lsq));
  return { x: F(q.x * inv), y: F(q.y * inv), z: F(q.z * inv), w: F(q.w * inv) };
}

function qIntegrate(q: Q4, w: V3, dt: number): Q4 {
  const h = F(0.5 * dt);
  return qNorm({
    x: F(q.x + h * (w.x * q.w + w.y * q.z - w.z * q.y)),
    y: F(q.y + h * (w.y * q.w + w.z * q.x - w.x * q.z)),
    z: F(q.z + h * (w.z * q.w + w.x * q.y - w.y * q.x)),
    w: F(q.w + h * (-w.x * q.x - w.y * q.y - w.z * q.z)),
  });
}

function qToMat3(q: Q4): M3 {
  const x2 = F(q.x + q.x), y2 = F(q.y + q.y), z2 = F(q.z + q.z);
  const xx = F(q.x * x2), xy = F(q.x * y2), xz = F(q.x * z2);
  const yy = F(q.y * y2), yz = F(q.y * z2), zz = F(q.z * z2);
  const wx = F(q.w * x2), wy = F(q.w * y2), wz = F(q.w * z2);
  return {
    cx: v3(1 - (yy + zz), xy + wz, xz - wy),
    cy: v3(xy - wz, 1 - (xx + zz), yz + wx),
    cz: v3(xz + wy, yz - wx, 1 - (xx + yy)),
  };
}

function qYaw(q: Q4): number {
  return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
}

const mCol = (m: M3, i: number): V3 => (i === 0 ? m.cx : i === 1 ? m.cy : m.cz);
const mMul = (m: M3, v: V3): V3 => v3(
  m.cx.x * v.x + m.cy.x * v.y + m.cz.x * v.z,
  m.cx.y * v.x + m.cy.y * v.y + m.cz.y * v.z,
  m.cx.z * v.x + m.cy.z * v.y + m.cz.z * v.z,
);
const mMulT = (m: M3, v: V3): V3 => v3(vDot(m.cx, v), vDot(m.cy, v), vDot(m.cz, v));

function worldInvInertia(m: M3, invI: V3): Sym3 {
  const ax = vScale(m.cx, invI.x), ay = vScale(m.cy, invI.y), az = vScale(m.cz, invI.z);
  return {
    xx: F(ax.x * m.cx.x + ay.x * m.cy.x + az.x * m.cz.x),
    xy: F(ax.x * m.cx.y + ay.x * m.cy.y + az.x * m.cz.y),
    xz: F(ax.x * m.cx.z + ay.x * m.cy.z + az.x * m.cz.z),
    yy: F(ax.y * m.cx.y + ay.y * m.cy.y + az.y * m.cz.y),
    yz: F(ax.y * m.cx.z + ay.y * m.cy.z + az.y * m.cz.z),
    zz: F(ax.z * m.cx.z + ay.z * m.cy.z + az.z * m.cz.z),
  };
}

const symMul = (s: Sym3, v: V3): V3 => v3(
  s.xx * v.x + s.xy * v.y + s.xz * v.z,
  s.xy * v.x + s.yy * v.y + s.yz * v.z,
  s.xz * v.x + s.yz * v.y + s.zz * v.z,
);

const ZERO_SYM: Sym3 = { xx: 0, xy: 0, xz: 0, yy: 0, yz: 0, zz: 0 };

function aabbOverlaps(a: Aabb, b: Aabb): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
}

function rayAabb(a: Aabb, o: V3, invD: V3, maxT: number): number | null {
  const tx1 = (a.minX - o.x) * invD.x, tx2 = (a.maxX - o.x) * invD.x;
  let tmin = Math.min(tx1, tx2), tmax = Math.max(tx1, tx2);
  const ty1 = (a.minY - o.y) * invD.y, ty2 = (a.maxY - o.y) * invD.y;
  tmin = Math.max(tmin, Math.min(ty1, ty2));
  tmax = Math.min(tmax, Math.max(ty1, ty2));
  const tz1 = (a.minZ - o.z) * invD.z, tz2 = (a.maxZ - o.z) * invD.z;
  tmin = Math.max(tmin, Math.min(tz1, tz2));
  tmax = Math.min(tmax, Math.max(tz1, tz2));
  return tmax >= 0 && tmin <= tmax && tmin <= maxT ? Math.max(0, tmin) : null;
}

interface TriData {
  v0: V3; v1: V3; v2: V3; e1: V3; e2: V3; normal: V3; aabb: Aabb; centroid: V3;
}
interface BvhNode {
  aabb: Aabb; leftOrFirst: number; count: number;
}
interface TsTriMesh {
  bodyId: number;
  tris: TriData[];
  order: Int32Array;
  nodes: BvhNode[];
  bounds: Aabb;
}

function unionAabb(a: Aabb, b: Aabb): Aabb {
  return {
    minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), minZ: Math.min(a.minZ, b.minZ),
    maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY), maxZ: Math.max(a.maxZ, b.maxZ),
  };
}

function emptyAabb(): Aabb {
  return { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
}

function buildTriMesh(bodyId: number, positions: Float32Array, indices: Uint32Array): TsTriMesh {
  const tris: TriData[] = [];
  let bounds = emptyAabb();
  const triCount = (indices.length / 3) | 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3] * 3, i1 = indices[t * 3 + 1] * 3, i2 = indices[t * 3 + 2] * 3;
    if (i0 + 2 >= positions.length || i1 + 2 >= positions.length || i2 + 2 >= positions.length) continue;
    const p0 = v3(positions[i0], positions[i0 + 1], positions[i0 + 2]);
    const p1 = v3(positions[i1], positions[i1 + 1], positions[i1 + 2]);
    const p2 = v3(positions[i2], positions[i2 + 1], positions[i2 + 2]);
    const e1 = vSub(p1, p0), e2 = vSub(p2, p0);
    const cr = vCross(e1, e2);
    const lsq = vLenSq(cr);
    if (lsq < 1e-12) continue;
    const normal = vScale(cr, F(1 / Math.sqrt(lsq)));
    const aabb: Aabb = {
      minX: Math.min(p0.x, p1.x, p2.x), minY: Math.min(p0.y, p1.y, p2.y), minZ: Math.min(p0.z, p1.z, p2.z),
      maxX: Math.max(p0.x, p1.x, p2.x), maxY: Math.max(p0.y, p1.y, p2.y), maxZ: Math.max(p0.z, p1.z, p2.z),
    };
    bounds = unionAabb(bounds, aabb);
    tris.push({
      v0: p0, v1: p1, v2: p2, e1, e2, normal, aabb,
      centroid: v3((p0.x + p1.x + p2.x) / 3, (p0.y + p1.y + p2.y) / 3, (p0.z + p1.z + p2.z) / 3),
    });
  }
  const order = new Int32Array(tris.length);
  for (let i = 0; i < tris.length; i++) order[i] = i;
  const nodes: BvhNode[] = [];
  if (tris.length > 0) {
    nodes.push({ aabb: bounds, leftOrFirst: 0, count: tris.length });
    const build = (ni: number) => {
      const node = nodes[ni];
      const first = node.leftOrFirst, count = node.count;
      if (count <= 4) return;
      let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      for (let k = first; k < first + count; k++) {
        const c = tris[order[k]].centroid;
        if (c.x < minX) minX = c.x; if (c.x > maxX) maxX = c.x;
        if (c.y < minY) minY = c.y; if (c.y > maxY) maxY = c.y;
        if (c.z < minZ) minZ = c.z; if (c.z > maxZ) maxZ = c.z;
      }
      const ex = maxX - minX, ey = maxY - minY, ez = maxZ - minZ;
      const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
      const span = axis === 0 ? ex : axis === 1 ? ey : ez;
      if (span < 1e-5) return;
      const mid = axis === 0 ? 0.5 * (minX + maxX) : axis === 1 ? 0.5 * (minY + maxY) : 0.5 * (minZ + maxZ);
      let i = first, j = first + count;
      while (i < j) {
        const c = tris[order[i]].centroid;
        const val = axis === 0 ? c.x : axis === 1 ? c.y : c.z;
        if (val < mid) i++;
        else { j--; const tmp = order[i]; order[i] = order[j]; order[j] = tmp; }
      }
      let lc = i - first;
      if (lc === 0 || lc === count) lc = count >> 1;
      const rc = count - lc;
      let lb = emptyAabb(), rb = emptyAabb();
      for (let k = first; k < first + lc; k++) lb = unionAabb(lb, tris[order[k]].aabb);
      for (let k = first + lc; k < first + count; k++) rb = unionAabb(rb, tris[order[k]].aabb);
      const li = nodes.length;
      nodes.push({ aabb: lb, leftOrFirst: first, count: lc });
      nodes.push({ aabb: rb, leftOrFirst: first + lc, count: rc });
      node.leftOrFirst = li;
      node.count = 0;
      build(li);
      build(li + 1);
    };
    build(0);
  }
  return { bodyId, tris, order, nodes, bounds };
}

interface CPoint { pt: V3; pen: number; fid: number }
interface Manifold { bodyA: number; bodyB: number; normal: V3; points: CPoint[] }

interface TsBody {
  id: number;
  alive: boolean;
  kind: BodyKind;
  pos: V3;
  rot: Q4;
  rotMat: M3;
  vel: V3;
  angVel: V3;
  mass: number;
  invMass: number;
  localInvI: V3;
  worldInvI: Sym3;
  friction: number;
  restitution: number;
  linDamping: number;
  angDamping: number;
  ccd: boolean;
  shape: CoreShape;
  ext: V3;
  boundR: number;
  materialId: PhysicsMaterialId;
  sleeping: boolean;
  sleepTimer: number;
  onGround: boolean;
  aabb: Aabb;
  groundAnchor: boolean;
  structurallyHeld: boolean;
  heldMass: number;
  heldLocalInvI: V3;
}

interface TsBond {
  id: number;
  bodyA: number;
  bodyB: number;
  yieldThreshold: number;
  maxStrength: number;
  damage: number;
  area: number;
  intact: boolean;
}

function shapeExtents(s: CoreShape): { ext: V3; boundR: number; vol: number } {
  if (s.kind === 'box') {
    const ext = v3(Math.max(0.01, s.halfExtents[0]), Math.max(0.01, s.halfExtents[1]), Math.max(0.01, s.halfExtents[2]));
    return { ext, boundR: vLen(ext), vol: 8 * ext.x * ext.y * ext.z };
  }
  if (s.kind === 'sphere') {
    const r = Math.max(0.01, s.radius);
    return { ext: v3(r, r, r), boundR: r, vol: (4 / 3) * Math.PI * r * r * r };
  }
  if (s.kind === 'capsule') {
    const r = Math.max(0.01, s.radius), hh = Math.max(0, s.halfHeight);
    return { ext: v3(r, hh, r), boundR: F(r + hh), vol: Math.PI * r * r * (2 * hh + (4 / 3) * r) };
  }
  return { ext: v3(0, 0, 0), boundR: 0, vol: 1 };
}

function localInvInertia(s: CoreShape, ext: V3, mass: number): V3 {
  if (s.kind === 'box') {
    const wx = ext.x * 2, wy = ext.y * 2, wz = ext.z * 2;
    const ix = Math.max(1e-5, mass * (wy * wy + wz * wz) / 12);
    const iy = Math.max(1e-5, mass * (wx * wx + wz * wz) / 12);
    const iz = Math.max(1e-5, mass * (wx * wx + wy * wy) / 12);
    return v3(1 / ix, 1 / iy, 1 / iz);
  }
  if (s.kind === 'sphere') {
    const i = Math.max(1e-5, 0.4 * mass * ext.x * ext.x);
    return v3(1 / i, 1 / i, 1 / i);
  }
  if (s.kind === 'capsule') {
    const r = ext.x, h = ext.y * 2;
    const iy = Math.max(1e-5, 0.5 * mass * r * r);
    const ix = Math.max(1e-5, mass * (0.25 * r * r + (h + r) * (h + r) / 12));
    return v3(1 / ix, 1 / iy, 1 / ix);
  }
  return v3(0, 0, 0);
}

function computeAabb(pos: V3, rot: M3, s: CoreShape, ext: V3): Aabb {
  if (s.kind === 'sphere') {
    const r = ext.x;
    return { minX: pos.x - r, minY: pos.y - r, minZ: pos.z - r, maxX: pos.x + r, maxY: pos.y + r, maxZ: pos.z + r };
  }
  if (s.kind === 'box') {
    const hx = Math.abs(rot.cx.x) * ext.x + Math.abs(rot.cy.x) * ext.y + Math.abs(rot.cz.x) * ext.z;
    const hy = Math.abs(rot.cx.y) * ext.x + Math.abs(rot.cy.y) * ext.y + Math.abs(rot.cz.y) * ext.z;
    const hz = Math.abs(rot.cx.z) * ext.x + Math.abs(rot.cy.z) * ext.y + Math.abs(rot.cz.z) * ext.z;
    return { minX: pos.x - hx, minY: pos.y - hy, minZ: pos.z - hz, maxX: pos.x + hx, maxY: pos.y + hy, maxZ: pos.z + hz };
  }
  if (s.kind === 'capsule') {
    const hx = Math.abs(rot.cy.x) * ext.y + ext.x;
    const hy = Math.abs(rot.cy.y) * ext.y + ext.x;
    const hz = Math.abs(rot.cy.z) * ext.y + ext.x;
    return { minX: pos.x - hx, minY: pos.y - hy, minZ: pos.z - hz, maxX: pos.x + hx, maxY: pos.y + hy, maxZ: pos.z + hz };
  }
  return emptyAabb();
}

function closestPtTriangle(p: V3, a: V3, b: V3, c: V3): V3 {
  const ab = vSub(b, a), ac = vSub(c, a), ap = vSub(p, a);
  const d1 = vDot(ab, ap), d2 = vDot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = vSub(p, b), d3 = vDot(ab, bp), d4 = vDot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return vAdd(a, vScale(ab, d1 / (d1 - d3)));
  const cp = vSub(p, c), d5 = vDot(ab, cp), d6 = vDot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return vAdd(a, vScale(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return vAdd(b, vScale(vSub(c, b), w));
  }
  const denom = 1 / (va + vb + vc);
  return vAdd(a, vAdd(vScale(ab, vb * denom), vScale(ac, vc * denom)));
}

function closestPtsSegments(p1: V3, q1: V3, p2: V3, q2: V3): [V3, V3] {
  const d1 = vSub(q1, p1), d2 = vSub(q2, p2), r = vSub(p1, p2);
  const a = vDot(d1, d1), e = vDot(d2, d2), f = vDot(d2, r);
  let s = 0, t = 0;
  if (a <= 1e-10 && e <= 1e-10) {
    s = 0; t = 0;
  } else if (a <= 1e-10) {
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = vDot(d1, r);
    if (e <= 1e-10) {
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = vDot(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); }
      else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (b - c) / a)); }
    }
  }
  return [vAdd(p1, vScale(d1, s)), vAdd(p2, vScale(d2, t))];
}

function reducePoints(raw: CPoint[], normal: V3): CPoint[] {
  if (raw.length <= 4) return raw;
  let i0 = 0;
  for (let i = 1; i < raw.length; i++) if (raw[i].pen > raw[i0].pen) i0 = i;
  let i1 = i0, maxD = -1;
  for (let i = 0; i < raw.length; i++) {
    const d = vLenSq(vSub(raw[i].pt, raw[i0].pt));
    if (d > maxD) { maxD = d; i1 = i; }
  }
  let i2 = i0, maxA = -1;
  const e01 = vSub(raw[i1].pt, raw[i0].pt);
  for (let i = 0; i < raw.length; i++) {
    const a = Math.abs(vDot(vCross(e01, vSub(raw[i].pt, raw[i0].pt)), normal));
    if (a > maxA) { maxA = a; i2 = i; }
  }
  let i3 = i0, maxQ = -1;
  const p0 = raw[i0].pt, p1 = raw[i1].pt, p2 = raw[i2].pt;
  for (let i = 0; i < raw.length; i++) {
    if (i === i0 || i === i1 || i === i2) continue;
    const p = raw[i].pt;
    const score = Math.max(
      Math.abs(vDot(vCross(vSub(p1, p0), vSub(p, p0)), normal)),
      Math.abs(vDot(vCross(vSub(p2, p1), vSub(p, p1)), normal)),
      Math.abs(vDot(vCross(vSub(p0, p2), vSub(p, p2)), normal)),
    );
    if (score > maxQ) { maxQ = score; i3 = i; }
  }
  const out: CPoint[] = [];
  for (const idx of [i0, i1, i2, i3]) {
    if (!out.some((o) => vLenSq(vSub(o.pt, raw[idx].pt)) < 1e-6)) out.push(raw[idx]);
  }
  return out;
}

function collideBoxBox(a: TsBody, b: TsBody): Manifold | null {
  const dw = vSub(b.pos, a.pos);
  const t = [vDot(a.rotMat.cx, dw), vDot(a.rotMat.cy, dw), vDot(a.rotMat.cz, dw)];
  const ae = [a.ext.x, a.ext.y, a.ext.z], be = [b.ext.x, b.ext.y, b.ext.z];
  const R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const AbsR = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) {
    const ai = mCol(a.rotMat, i);
    for (let j = 0; j < 3; j++) {
      const v = vDot(ai, mCol(b.rotMat, j));
      R[i][j] = v;
      AbsR[i][j] = Math.abs(v) + 1e-6;
    }
  }
  let minPen = Infinity, bestAxis = -1;
  for (let i = 0; i < 3; i++) {
    const pen = ae[i] + (be[0] * AbsR[i][0] + be[1] * AbsR[i][1] + be[2] * AbsR[i][2]) - Math.abs(t[i]);
    if (pen <= 0) return null;
    if (pen < minPen) { minPen = pen; bestAxis = i; }
  }
  const tb = [
    t[0] * R[0][0] + t[1] * R[1][0] + t[2] * R[2][0],
    t[0] * R[0][1] + t[1] * R[1][1] + t[2] * R[2][1],
    t[0] * R[0][2] + t[1] * R[1][2] + t[2] * R[2][2],
  ];
  for (let j = 0; j < 3; j++) {
    const pen = (ae[0] * AbsR[0][j] + ae[1] * AbsR[1][j] + ae[2] * AbsR[2][j]) + be[j] - Math.abs(tb[j]);
    if (pen <= 0) return null;
    if (pen < minPen * 0.999) { minPen = pen; bestAxis = 3 + j; }
  }
  let bestEdge = minPen * 0.95 - 0.005;
  for (let i = 0; i < 3; i++) {
    const i1 = (i + 1) % 3, i2 = (i + 2) % 3;
    for (let j = 0; j < 3; j++) {
      const j1 = (j + 1) % 3, j2 = (j + 2) % 3;
      const lsq = 1 - R[i][j] * R[i][j];
      if (lsq < 1e-4) continue;
      const ra = ae[i1] * AbsR[i2][j] + ae[i2] * AbsR[i1][j];
      const rb = be[j1] * AbsR[i][j2] + be[j2] * AbsR[i][j1];
      const rawPen = ra + rb - Math.abs(t[i2] * R[i1][j] - t[i1] * R[i2][j]);
      if (rawPen <= 0) return null;
      const pen = rawPen / Math.sqrt(lsq);
      if (pen < bestEdge) { bestEdge = pen; minPen = pen; bestAxis = 6 + i * 3 + j; }
    }
  }
  if (bestAxis < 0) return null;
  if (bestAxis >= 6) {
    const idx = bestAxis - 6, ai = (idx / 3) | 0, bj = idx % 3;
    const axisA = mCol(a.rotMat, ai), axisB = mCol(b.rotMat, bj);
    let n = vNorm(vCross(axisA, axisB), v3(0, 1, 0));
    if (vDot(n, dw) < 0) n = vNeg(n);
    let pa = a.pos;
    for (let k = 0; k < 3; k++) if (k !== ai) pa = vAdd(pa, vScale(mCol(a.rotMat, k), vDot(mCol(a.rotMat, k), n) >= 0 ? ae[k] : -ae[k]));
    let pb = b.pos;
    for (let k = 0; k < 3; k++) if (k !== bj) pb = vAdd(pb, vScale(mCol(b.rotMat, k), vDot(mCol(b.rotMat, k), n) <= 0 ? be[k] : -be[k]));
    const ha = vScale(axisA, ae[ai]), hb = vScale(axisB, be[bj]);
    const [ca, cb] = closestPtsSegments(vSub(pa, ha), vAdd(pa, ha), vSub(pb, hb), vAdd(pb, hb));
    return { bodyA: a.id, bodyB: b.id, normal: n, points: [{ pt: vScale(vAdd(ca, cb), 0.5), pen: minPen, fid: bestAxis << 16 }] };
  }

  const aIsRef = bestAxis < 3;
  const refAxis = aIsRef ? bestAxis : bestAxis - 3;
  const [rPos, rRot, rExt, iPos, iRot, iExt] = aIsRef
    ? [a.pos, a.rotMat, ae, b.pos, b.rotMat, be]
    : [b.pos, b.rotMat, be, a.pos, a.rotMat, ae];
  let refN = mCol(rRot, refAxis);
  const refSign = vDot(refN, vSub(iPos, rPos)) < 0 ? ((refN = vNeg(refN)), 0) : 1;
  const manifoldN = aIsRef ? refN : vNeg(refN);

  const uIdx = (refAxis + 1) % 3, vIdx = (refAxis + 2) % 3;
  const refU = mCol(rRot, uIdx), refV = mCol(rRot, vIdx);
  const refCenter = vAdd(rPos, vScale(refN, rExt[refAxis]));

  let incAxis = 0, minDot = Infinity, incNeg = false;
  for (let k = 0; k < 3; k++) {
    const dk = vDot(mCol(iRot, k), refN);
    if (dk < minDot) { minDot = dk; incAxis = k; incNeg = false; }
    if (-dk < minDot) { minDot = -dk; incAxis = k; incNeg = true; }
  }
  const incN = incNeg ? vNeg(mCol(iRot, incAxis)) : mCol(iRot, incAxis);
  const iuIdx = (incAxis + 1) % 3, ivIdx = (incAxis + 2) % 3;
  const incU = vScale(mCol(iRot, iuIdx), iExt[iuIdx]), incV = vScale(mCol(iRot, ivIdx), iExt[ivIdx]);
  const incCenter = vAdd(iPos, vScale(incN, iExt[incAxis]));
  const baseFid = (bestAxis << 12) | (refSign << 10) | (incAxis << 6) | ((incNeg ? 1 : 0) << 5);

  let poly: Array<{ p: V3; id: number }> = [
    { p: vAdd(vAdd(incCenter, incU), incV), id: baseFid | 0 },
    { p: vAdd(vSub(incCenter, incU), incV), id: baseFid | 1 },
    { p: vSub(vSub(incCenter, incU), incV), id: baseFid | 2 },
    { p: vSub(vAdd(incCenter, incU), incV), id: baseFid | 3 },
  ];
  const planes: Array<[V3, number, number]> = [
    [refU, vDot(refCenter, refU) + rExt[uIdx], 1],
    [vNeg(refU), -(vDot(refCenter, refU) - rExt[uIdx]), 2],
    [refV, vDot(refCenter, refV) + rExt[vIdx], 3],
    [vNeg(refV), -(vDot(refCenter, refV) - rExt[vIdx]), 4],
  ];
  for (const [pn, pd, tag] of planes) {
    if (poly.length === 0) return null;
    const next: Array<{ p: V3; id: number }> = [];
    let prev = poly[poly.length - 1];
    let prevD = vDot(prev.p, pn) - pd;
    for (let k = 0; k < poly.length; k++) {
      const cur = poly[k];
      const curD = vDot(cur.p, pn) - pd;
      if (curD <= 0) {
        if (prevD > 0) {
          const alpha = prevD / (prevD - curD);
          next.push({ p: vAdd(prev.p, vScale(vSub(cur.p, prev.p), alpha)), id: baseFid | (tag << 2) | (k & 3) });
        }
        next.push(cur);
      } else if (prevD <= 0) {
        const alpha = prevD / (prevD - curD);
        next.push({ p: vAdd(prev.p, vScale(vSub(cur.p, prev.p), alpha)), id: baseFid | (tag << 2) | (k & 3) });
      }
      prev = cur; prevD = curD;
    }
    poly = next;
  }
  const refPlaneD = vDot(refCenter, refN);
  const raw: CPoint[] = [];
  for (const v of poly) {
    const sep = vDot(v.p, refN) - refPlaneD;
    if (sep <= 0.002) {
      const pen = Math.max(0, -sep);
      raw.push({ pt: vAdd(v.p, vScale(refN, 0.5 * pen)), pen, fid: v.id });
    }
  }
  if (raw.length === 0) return null;
  return { bodyA: a.id, bodyB: b.id, normal: manifoldN, points: reducePoints(raw, manifoldN) };
}

function collideBoxSphere(box: TsBody, sph: TsBody): Manifold | null {
  const lc = mMulT(box.rotMat, vSub(sph.pos, box.pos));
  const cl = v3(
    Math.max(-box.ext.x, Math.min(box.ext.x, lc.x)),
    Math.max(-box.ext.y, Math.min(box.ext.y, lc.y)),
    Math.max(-box.ext.z, Math.min(box.ext.z, lc.z)),
  );
  const diff = vSub(lc, cl);
  const dsq = vLenSq(diff);
  const r = sph.ext.x;
  if (dsq >= r * r) return null;
  let ln: V3, pen: number, lpt: V3;
  if (dsq > 1e-10) {
    const d = Math.sqrt(dsq);
    ln = vScale(diff, 1 / d);
    pen = r - d;
    lpt = cl;
  } else {
    const dx = box.ext.x - Math.abs(lc.x), dy = box.ext.y - Math.abs(lc.y), dz = box.ext.z - Math.abs(lc.z);
    if (dx <= dy && dx <= dz) {
      const s = lc.x >= 0 ? 1 : -1;
      ln = v3(s, 0, 0); pen = dx + r; lpt = v3(s * box.ext.x, lc.y, lc.z);
    } else if (dy <= dz) {
      const s = lc.y >= 0 ? 1 : -1;
      ln = v3(0, s, 0); pen = dy + r; lpt = v3(lc.x, s * box.ext.y, lc.z);
    } else {
      const s = lc.z >= 0 ? 1 : -1;
      ln = v3(0, 0, s); pen = dz + r; lpt = v3(lc.x, lc.y, s * box.ext.z);
    }
  }
  return {
    bodyA: box.id,
    bodyB: sph.id,
    normal: mMul(box.rotMat, ln),
    points: [{ pt: vAdd(box.pos, mMul(box.rotMat, lpt)), pen, fid: 2 }],
  };
}

function collidePrimitives(a: TsBody, b: TsBody): Manifold | null {
  const dw = vSub(b.pos, a.pos);
  const rSum = a.boundR + b.boundR;
  if (vLenSq(dw) > rSum * rSum) return null;
  if (a.shape.kind === 'sphere' && b.shape.kind === 'sphere') {
    const dsq = vLenSq(dw);
    const rs = a.ext.x + b.ext.x;
    if (dsq >= rs * rs) return null;
    const dist = dsq > 1e-10 ? Math.sqrt(dsq) : 0;
    const n = dist > 0 ? vScale(dw, 1 / dist) : v3(0, 1, 0);
    const pen = rs - dist;
    return { bodyA: a.id, bodyB: b.id, normal: n, points: [{ pt: vAdd(a.pos, vScale(n, a.ext.x - 0.5 * pen)), pen, fid: 1 }] };
  }
  if (a.shape.kind === 'box' && b.shape.kind === 'box') return collideBoxBox(a, b);
  if (a.shape.kind === 'box' && b.shape.kind === 'sphere') return collideBoxSphere(a, b);
  if (a.shape.kind === 'sphere' && b.shape.kind === 'box') {
    const m = collideBoxSphere(b, a);
    if (!m) return null;
    return { bodyA: a.id, bodyB: b.id, normal: vNeg(m.normal), points: m.points };
  }
  // Capsule fallback using endpoint spheres
  if (a.shape.kind === 'capsule' || b.shape.kind === 'capsule') {
    const cap = a.shape.kind === 'capsule' ? a : b;
    const other = a.shape.kind === 'capsule' ? b : a;
    const up = vScale(cap.rotMat.cy, cap.ext.y);
    const p0 = vSub(cap.pos, up), p1 = vAdd(cap.pos, up);
    const ab = vSub(p1, p0);
    const denom = vLenSq(ab);
    const t = denom > 1e-10 ? Math.max(0, Math.min(1, vDot(vSub(other.pos, p0), ab) / denom)) : 0.5;
    const cPt = vAdd(p0, vScale(ab, t));
    const fakeSph: TsBody = { ...cap, pos: cPt, shape: { kind: 'sphere', radius: cap.ext.x }, ext: v3(cap.ext.x, cap.ext.x, cap.ext.x), boundR: cap.ext.x };
    const m = other.shape.kind === 'box' ? collideBoxSphere(other, fakeSph) : collidePrimitives(fakeSph, other);
    if (!m) return null;
    if (m.bodyA === a.id) return m;
    return { bodyA: a.id, bodyB: b.id, normal: vNeg(m.normal), points: m.points };
  }
  return null;
}

function collideTriSphere(tri: TriData, center: V3, radius: number): { n: V3; pt: V3; pen: number } | null {
  const signedD = vDot(vSub(center, tri.v0), tri.normal);
  if (signedD > radius || signedD < -(radius + 0.35)) return null;
  const closest = closestPtTriangle(center, tri.v0, tri.v1, tri.v2);
  const diff = vSub(center, closest);
  const dsq = vLenSq(diff);
  if (signedD >= 0) {
    if (dsq >= radius * radius) return null;
    const dist = Math.sqrt(dsq);
    let n = tri.normal;
    if (dist > 1e-6) {
      const rawN = vScale(diff, 1 / dist);
      n = vDot(rawN, tri.normal) > 0.7 ? tri.normal : rawN;
    }
    return { n, pt: closest, pen: Math.max(0, radius - dist) };
  }
  if (dsq > (radius + 0.35) * (radius + 0.35)) return null;
  const proj = vSub(center, vScale(tri.normal, signedD));
  const cp = closestPtTriangle(proj, tri.v0, tri.v1, tri.v2);
  if (vLenSq(vSub(proj, cp)) > radius * radius) return null;
  return { n: tri.normal, pt: cp, pen: radius - signedD };
}

function collideTriBox(tri: TriData, b: TsBody, out: Array<{ n: V3; pt: V3; pen: number }>): void {
  const n = tri.normal;
  const rBox = Math.abs(vDot(b.rotMat.cx, n)) * b.ext.x + Math.abs(vDot(b.rotMat.cy, n)) * b.ext.y + Math.abs(vDot(b.rotMat.cz, n)) * b.ext.z;
  const dist = vDot(vSub(b.pos, tri.v0), n);
  if (dist > rBox || dist < -(rBox + 0.35)) return;
  const lv0 = mMulT(b.rotMat, vSub(tri.v0, b.pos));
  const lv1 = mMulT(b.rotMat, vSub(tri.v1, b.pos));
  const lv2 = mMulT(b.rotMat, vSub(tri.v2, b.pos));
  if (Math.min(lv0.x, lv1.x, lv2.x) > b.ext.x || Math.max(lv0.x, lv1.x, lv2.x) < -b.ext.x) return;
  if (Math.min(lv0.y, lv1.y, lv2.y) > b.ext.y || Math.max(lv0.y, lv1.y, lv2.y) < -b.ext.y) return;
  if (Math.min(lv0.z, lv1.z, lv2.z) > b.ext.z || Math.max(lv0.z, lv1.z, lv2.z) < -b.ext.z) return;

  const edges = [vSub(lv1, lv0), vSub(lv2, lv1), vSub(lv0, lv2)];
  for (const e of edges) {
    {
      const p0 = -lv0.y * e.z + lv0.z * e.y, p1 = -lv1.y * e.z + lv1.z * e.y, p2 = -lv2.y * e.z + lv2.z * e.y;
      const r = b.ext.y * Math.abs(e.z) + b.ext.z * Math.abs(e.y);
      if (Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r) return;
    }
    {
      const p0 = lv0.x * e.z - lv0.z * e.x, p1 = lv1.x * e.z - lv1.z * e.x, p2 = lv2.x * e.z - lv2.z * e.x;
      const r = b.ext.x * Math.abs(e.z) + b.ext.z * Math.abs(e.x);
      if (Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r) return;
    }
    {
      const p0 = -lv0.x * e.y + lv0.y * e.x, p1 = -lv1.x * e.y + lv1.y * e.x, p2 = -lv2.x * e.y + lv2.y * e.x;
      const r = b.ext.x * Math.abs(e.y) + b.ext.y * Math.abs(e.x);
      if (Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r) return;
    }
  }

  const ln = mMulT(b.rotMat, n);
  const ax = Math.abs(ln.x), ay = Math.abs(ln.y), az = Math.abs(ln.z);
  const fa = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
  const fs = (fa === 0 ? ln.x : fa === 1 ? ln.y : ln.z) >= 0 ? -1 : 1;
  const uIdx = (fa + 1) % 3, vIdx = (fa + 2) % 3;
  const ex = [b.ext.x, b.ext.y, b.ext.z];
  const fc = vAdd(b.pos, vScale(mCol(b.rotMat, fa), fs * ex[fa]));
  const fu = vScale(mCol(b.rotMat, uIdx), ex[uIdx]), fv = vScale(mCol(b.rotMat, vIdx), ex[vIdx]);
  let poly: V3[] = [vAdd(vAdd(fc, fu), fv), vAdd(vSub(fc, fu), fv), vSub(vSub(fc, fu), fv), vSub(vAdd(fc, fu), fv)];
  const tv = [tri.v0, tri.v1, tri.v2];
  for (let ei = 0; ei < 3 && poly.length > 0; ei++) {
    const a = tv[ei], c = tv[(ei + 1) % 3];
    const en = vCross(vSub(c, a), n);
    const pd = vDot(a, en);
    const next: V3[] = [];
    let prev = poly[poly.length - 1], prevD = vDot(prev, en) - pd;
    for (const cur of poly) {
      const curD = vDot(cur, en) - pd;
      if (curD <= 0) {
        if (prevD > 0) next.push(vAdd(prev, vScale(vSub(cur, prev), prevD / (prevD - curD))));
        next.push(cur);
      } else if (prevD <= 0) {
        next.push(vAdd(prev, vScale(vSub(cur, prev), prevD / (prevD - curD))));
      }
      prev = cur; prevD = curD;
    }
    poly = next;
  }
  const planeD = vDot(tri.v0, n);
  let added = 0;
  for (const p of poly) {
    const sep = vDot(p, n) - planeD;
    if (sep <= 0.002) {
      const pen = Math.max(0, -sep);
      out.push({ n, pt: vAdd(p, vScale(n, 0.5 * pen)), pen });
      added++;
    }
  }
  for (const [lv, wv] of [[lv0, tri.v0], [lv1, tri.v1], [lv2, tri.v2]] as const) {
    if (Math.abs(lv.x) <= b.ext.x && Math.abs(lv.y) <= b.ext.y && Math.abs(lv.z) <= b.ext.z) {
      out.push({ n, pt: wv, pen: Math.min(0.5, Math.max(0, rBox - dist)) });
      added++;
    }
  }
  if (added === 0 && rBox - dist > 0) {
    const pen = rBox - dist;
    out.push({ n, pt: vSub(b.pos, vScale(n, rBox - 0.5 * pen)), pen });
  }
}

export class TsPhysicsWorld implements CorePhysicsWorldLike {
  readonly backend = 'ts' as const;
  gravity: V3;
  solverIterations = 4;
  debrisMassThreshold = 0;

  private bodies: TsBody[] = [];
  private trimeshes: TsTriMesh[] = [];
  private joints: Array<CoreJointDesc & { id: number }> = [];
  private bonds: TsBond[] = [];
  private supportDirty = false;
  private nextBondId = 1;
  private nextJointId = 1;
  private contactEvents: ContactEvent[] = [];
  private debrisHandoffs: DebrisHandoff[] = [];
  private cache = new Map<string, { jn: number; jt1: number; jt2: number; stamp: number }>();
  private cacheStamp = 1;

  constructor(gravity: Vec3 = [0, -9.81, 0]) {
    this.gravity = v3(gravity[0], gravity[1], gravity[2]);
  }

  setSolverIterations(iters: number): void {
    this.solverIterations = Math.max(1, Math.min(20, iters | 0));
  }

  setDebrisMassThreshold(maxMass: number): void {
    this.debrisMassThreshold = Math.max(0, maxMass);
  }

  addBody(desc: CoreBodyDesc): number {
    const matId = desc.materialId ?? MAT_STONE;
    const mat: MaterialRecord = getMaterialRecord(matId);
    const { ext, boundR, vol } = shapeExtents(desc.shape);
    const rawMass = desc.mass && desc.mass > 0 ? desc.mass : Math.max(0.05, mat.mechanics.density * vol);
    const isDyn = desc.kind === 'dynamic';
    const mass = isDyn ? rawMass : 0;
    const invMass = isDyn ? F(1 / rawMass) : 0;
    const locInvI = isDyn ? localInvInertia(desc.shape, ext, rawMass) : v3(0, 0, 0);
    const heldInvI = localInvInertia(desc.shape, ext, rawMass);
    const rot = desc.rotation
      ? qNorm({ x: desc.rotation[0], y: desc.rotation[1], z: desc.rotation[2], w: desc.rotation[3] })
      : { x: 0, y: 0, z: 0, w: 1 };
    const rotMat = qToMat3(rot);
    const pos = v3(desc.position[0], desc.position[1], desc.position[2]);
    const id = this.bodies.length;
    this.bodies.push({
      id,
      alive: true,
      kind: desc.kind,
      pos,
      rot,
      rotMat,
      vel: v3(0, 0, 0),
      angVel: v3(0, 0, 0),
      mass,
      invMass,
      localInvI: locInvI,
      worldInvI: isDyn ? worldInvInertia(rotMat, locInvI) : ZERO_SYM,
      friction: desc.friction !== undefined && desc.friction >= 0 ? desc.friction : mat.mechanics.friction,
      restitution: desc.restitution !== undefined && desc.restitution >= 0 ? desc.restitution : mat.mechanics.restitution,
      linDamping: Math.max(0, desc.linearDamping ?? 0.02),
      angDamping: 0.05,
      ccd: desc.ccd ?? false,
      shape: desc.shape,
      ext,
      boundR,
      materialId: matId,
      sleeping: false,
      sleepTimer: 0,
      onGround: false,
      aabb: computeAabb(pos, rotMat, desc.shape, ext),
      groundAnchor: desc.kind === 'static',
      structurallyHeld: false,
      heldMass: rawMass,
      heldLocalInvI: heldInvI,
    });
    return id;
  }

  addTrimesh(positions: Float32Array, indices: Uint32Array, materialId = MAT_STONE, frictionOverride = -1): number {
    const mat = getMaterialRecord(materialId);
    const id = this.bodies.length;
    const tm = buildTriMesh(id, positions, indices);
    this.bodies.push({
      id,
      alive: true,
      kind: 'static',
      pos: v3(0, 0, 0),
      rot: { x: 0, y: 0, z: 0, w: 1 },
      rotMat: qToMat3({ x: 0, y: 0, z: 0, w: 1 }),
      vel: v3(0, 0, 0),
      angVel: v3(0, 0, 0),
      mass: 0,
      invMass: 0,
      localInvI: v3(0, 0, 0),
      worldInvI: ZERO_SYM,
      friction: frictionOverride >= 0 ? frictionOverride : mat.mechanics.friction,
      restitution: 0,
      linDamping: 0,
      angDamping: 0,
      ccd: false,
      shape: { kind: 'trimesh' },
      ext: v3(0, 0, 0),
      boundR: 0,
      materialId,
      sleeping: false,
      sleepTimer: 0,
      onGround: false,
      aabb: tm.bounds,
      groundAnchor: true,
      structurallyHeld: false,
      heldMass: 0,
      heldLocalInvI: v3(0, 0, 0),
    });
    this.trimeshes.push(tm);
    return id;
  }

  removeBody(bodyId: number): boolean {
    const b = this.bodies[bodyId];
    if (!b || !b.alive) return false;
    b.alive = false;
    b.invMass = 0;
    b.worldInvI = ZERO_SYM;
    if (b.shape.kind === 'trimesh') {
      this.trimeshes = this.trimeshes.filter((t) => t.bodyId !== bodyId);
    }
    return true;
  }

  applyImpulse(bodyId: number, impulse: Vec3): void {
    const b = this.bodies[bodyId];
    if (!b || !b.alive || b.invMass === 0) return;
    b.sleeping = false;
    b.sleepTimer = 0;
    b.vel = vAdd(b.vel, vScale(v3(impulse[0], impulse[1], impulse[2]), b.invMass));
  }

  setVelocity(bodyId: number, vel: Vec3, angVel: Vec3 = [0, 0, 0]): void {
    const b = this.bodies[bodyId];
    if (!b || !b.alive) return;
    b.sleeping = false;
    b.sleepTimer = 0;
    b.vel = v3(vel[0], vel[1], vel[2]);
    b.angVel = v3(angVel[0], angVel[1], angVel[2]);
  }

  setGroundAnchor(bodyId: number, anchored: boolean): void {
    const b = this.bodies[bodyId];
    if (!b || !b.alive) return;
    b.groundAnchor = anchored;
    this.supportDirty = true;
  }

  setStructurallyHeld(bodyId: number, held: boolean): void {
    const b = this.bodies[bodyId];
    if (!b || !b.alive) return;
    if (held) {
      if (b.mass > 0) { b.heldMass = b.mass; b.heldLocalInvI = b.localInvI; }
      b.structurallyHeld = true;
      b.kind = 'static';
      b.invMass = 0;
      b.worldInvI = ZERO_SYM;
      b.vel = v3(0, 0, 0);
      b.angVel = v3(0, 0, 0);
    } else if (b.structurallyHeld) {
      this.releaseHeld(b);
    }
  }

  private releaseHeld(b: TsBody): void {
    b.structurallyHeld = false;
    b.kind = 'dynamic';
    b.mass = Math.max(0.05, b.heldMass);
    b.invMass = F(1 / b.mass);
    b.localInvI = b.heldLocalInvI;
    b.worldInvI = worldInvInertia(b.rotMat, b.localInvI);
    b.sleeping = false;
    b.sleepTimer = 0;
  }

  addBond(bodyA: number, bodyB: number, area = 1, strengthScale = 1): number {
    const ba = this.bodies[bodyA], bb = this.bodies[bodyB];
    if (!ba || !bb) return 0;
    const ma = getMaterialRecord(ba.materialId), mb = getMaterialRecord(bb.materialId);
    const a = Math.max(0.01, area), sc = strengthScale > 0 ? strengthScale : 1;
    const yieldT = Math.min(ma.mechanics.yieldStrength, mb.mechanics.yieldStrength) * a * sc;
    const maxS = Math.min(ma.mechanics.fractureStrength, mb.mechanics.fractureStrength) * a * sc;
    const id = this.nextBondId++;
    this.bonds.push({
      id, bodyA, bodyB,
      yieldThreshold: Math.min(yieldT, maxS * 0.9),
      maxStrength: Math.max(1, maxS),
      damage: 0, area: a, intact: true,
    });
    this.supportDirty = true;
    return id;
  }

  intactBondCount(): number {
    let c = 0;
    for (const b of this.bonds) if (b.intact) c++;
    return c;
  }

  addJoint(desc: CoreJointDesc): number {
    const id = this.nextJointId++;
    this.joints.push({ ...desc, id });
    return id;
  }

  applyDamageImpulse(centerArr: Vec3, radius: number, impulse: number): number {
    const center = v3(centerArr[0], centerArr[1], centerArr[2]);
    const rSq = radius * radius;
    let broken = 0;
    for (const bond of this.bonds) {
      if (!bond.intact) continue;
      const ba = this.bodies[bond.bodyA], bb = this.bodies[bond.bodyB];
      const mid = vScale(vAdd(ba.pos, bb.pos), 0.5);
      const dSq = vLenSq(vSub(mid, center));
      if (dSq > rSq) continue;
      const falloff = 1 - Math.min(1, Math.sqrt(dSq) / radius);
      const stress = impulse * falloff;
      if (stress <= bond.yieldThreshold) continue;
      const excess = stress - bond.yieldThreshold;
      const rem = Math.max(0, 1 - bond.damage) * bond.maxStrength;
      const n = vNorm(vSub(mid, center), v3(0, 1, 0));
      if (excess >= rem) {
        bond.damage = 1;
        bond.intact = false;
        this.supportDirty = true;
        broken++;
        this.contactEvents.push({
          bodyA: bond.bodyA, bodyB: bond.bodyB, matA: ba.materialId, matB: bb.materialId,
          kind: 'break', point: [mid.x, mid.y, mid.z], normal: [n.x, n.y, n.z],
          normalImpulse: stress, tangentImpulse: 0, relativeSpeed: 0, tangentSpeed: 0,
          energy: Math.max(1, rem), penetration: 0,
        });
      } else {
        bond.damage = Math.min(0.99, bond.damage + excess / bond.maxStrength);
        this.contactEvents.push({
          bodyA: bond.bodyA, bodyB: bond.bodyB, matA: ba.materialId, matB: bb.materialId,
          kind: 'crack', point: [mid.x, mid.y, mid.z], normal: [n.x, n.y, n.z],
          normalImpulse: stress, tangentImpulse: 0, relativeSpeed: 0, tangentSpeed: 0,
          energy: excess, penetration: 0,
        });
      }
    }
    if (this.supportDirty) {
      this.detachUnsupported(center, radius, impulse);
    }
    return broken;
  }

  private detachUnsupported(blastCenter?: V3, blastRadius = 0, blastImpulse = 0): void {
    const n = this.bodies.length;
    const adj: number[][] = Array.from({ length: n }, () => []);
    for (const bond of this.bonds) {
      if (!bond.intact) continue;
      if (this.bodies[bond.bodyA]?.alive && this.bodies[bond.bodyB]?.alive) {
        adj[bond.bodyA].push(bond.bodyB);
        adj[bond.bodyB].push(bond.bodyA);
      }
    }
    const vis = new Uint8Array(n);
    const q: number[] = [];
    for (let i = 0; i < n; i++) {
      if (this.bodies[i].alive && this.bodies[i].groundAnchor) {
        vis[i] = 1;
        q.push(i);
      }
    }
    for (let head = 0; head < q.length; head++) {
      for (const nb of adj[q[head]]) {
        if (!vis[nb]) { vis[nb] = 1; q.push(nb); }
      }
    }
    this.supportDirty = false;
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      if (b.alive && b.structurallyHeld && !vis[i]) {
        this.releaseHeld(b);
        if (blastCenter && blastRadius > 0) {
          const d = vSub(b.pos, blastCenter);
          const dist = Math.max(0.1, vLen(d));
          if (dist < blastRadius * 1.5) {
            const push = vScale(d, (1 / dist) * (blastImpulse * 0.08 * (1 - dist / (blastRadius * 1.5))));
            b.vel = vAdd(b.vel, vScale(push, b.invMass));
          }
        }
        if (this.debrisMassThreshold > 0 && b.mass < this.debrisMassThreshold) {
          this.debrisHandoffs.push({
            bodyId: b.id, materialId: b.materialId,
            pos: [b.pos.x, b.pos.y, b.pos.z],
            vel: [b.vel.x, b.vel.y, b.vel.z],
            angVel: [b.angVel.x, b.angVel.y, b.angVel.z],
            halfExtents: [b.ext.x, b.ext.y, b.ext.z],
          });
          this.removeBody(b.id);
        }
      }
    }
  }

  stepN(dt: number, steps: number): void {
    for (let i = 0; i < steps; i++) this.step(dt);
  }

  step(dtRaw: number): void {
    const dt = F(Math.max(1 / 240, Math.min(1 / 20, dtRaw)));
    const n = this.bodies.length;
    this.contactEvents = [];
    this.debrisHandoffs = [];
    if (n === 0) return;

    // 1. Integrate gravity & damping, update AABBs
    for (const b of this.bodies) {
      if (!b.alive) continue;
      b.onGround = false;
      if (b.kind === 'dynamic' && !b.sleeping) {
        b.vel = vAdd(b.vel, vScale(this.gravity, dt));
        b.vel = vScale(b.vel, F(1 / (1 + b.linDamping * dt)));
        b.angVel = vScale(b.angVel, F(1 / (1 + b.angDamping * dt)));
        if (b.ccd) {
          const sv = vScale(b.vel, dt);
          const sl = vLen(sv);
          if (sl > b.boundR * 0.6 && sl > 0.05) {
            const dir: Vec3 = [sv.x / sl, sv.y / sl, sv.z / sl];
            const hit = this.raycastInternal([b.pos.x, b.pos.y, b.pos.z], dir, sl + b.boundR, b.id);
            if (hit && hit.distance <= sl + b.boundR * 0.5) {
              const md = Math.max(0, hit.distance - b.boundR * 0.5);
              b.pos = vSub(vAdd(b.pos, vScale(v3(dir[0], dir[1], dir[2]), md)), vScale(v3(hit.normal[0], hit.normal[1], hit.normal[2]), 0.01));
            }
          }
        }
        const base = computeAabb(b.pos, b.rotMat, b.shape, b.ext);
        const disp = vScale(b.vel, dt);
        b.aabb = {
          minX: Math.min(base.minX, base.minX + disp.x) - 0.01,
          minY: Math.min(base.minY, base.minY + disp.y) - 0.01,
          minZ: Math.min(base.minZ, base.minZ + disp.z) - 0.01,
          maxX: Math.max(base.maxX, base.maxX + disp.x) + 0.01,
          maxY: Math.max(base.maxY, base.maxY + disp.y) + 0.01,
          maxZ: Math.max(base.maxZ, base.maxZ + disp.z) + 0.01,
        };
      } else if (b.kind === 'kinematic') {
        b.aabb = computeAabb(b.pos, b.rotMat, b.shape, b.ext);
      }
    }

    // 2. SAP Broadphase on X
    const items: Array<{ b: TsBody; flags: number }> = [];
    for (const b of this.bodies) {
      if (!b.alive || b.shape.kind === 'trimesh') continue;
      const flags = b.kind === 'dynamic' ? (b.sleeping ? 2 : 3) : b.kind === 'kinematic' ? 1 : 0;
      items.push({ b, flags });
    }
    items.sort((x, y) => (x.b.aabb.minX - y.b.aabb.minX) || (x.b.id - y.b.id));
    const pairs: Array<[number, number]> = [];
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      for (let j = i + 1; j < items.length; j++) {
        const c = items[j];
        if (c.b.aabb.minX > a.b.aabb.maxX) break;
        const comb = a.flags | c.flags;
        if ((comb & 1) && (comb & 2) && aabbOverlaps(a.b.aabb, c.b.aabb)) {
          pairs.push(a.b.id < c.b.id ? [a.b.id, c.b.id] : [c.b.id, a.b.id]);
        }
      }
    }
    pairs.sort((p, q) => (p[0] - q[0]) || (p[1] - q[1]));

    // 3. Narrowphase
    const manifolds: Manifold[] = [];
    for (const [ia, ib] of pairs) {
      const m = collidePrimitives(this.bodies[ia], this.bodies[ib]);
      if (m) manifolds.push(m);
    }

    for (const tm of this.trimeshes) {
      for (const b of this.bodies) {
        if (!b.alive || b.kind !== 'dynamic' || b.sleeping) continue;
        if (!aabbOverlaps(b.aabb, tm.bounds)) continue;
        const hits: Array<{ n: V3; pt: V3; pen: number }> = [];
        const stack = [0];
        while (stack.length > 0) {
          const node = tm.nodes[stack.pop()!];
          if (!aabbOverlaps(b.aabb, node.aabb)) continue;
          if (node.count > 0) {
            for (let k = node.leftOrFirst; k < node.leftOrFirst + node.count; k++) {
              const tri = tm.tris[tm.order[k]];
              if (!aabbOverlaps(b.aabb, tri.aabb)) continue;
              if (b.shape.kind === 'sphere') {
                const h = collideTriSphere(tri, b.pos, b.ext.x);
                if (h) hits.push(h);
              } else if (b.shape.kind === 'box') {
                collideTriBox(tri, b, hits);
              } else if (b.shape.kind === 'capsule') {
                const up = vScale(b.rotMat.cy, b.ext.y);
                const h0 = collideTriSphere(tri, vSub(b.pos, up), b.ext.x);
                if (h0) hits.push(h0);
                const h1 = collideTriSphere(tri, vAdd(b.pos, up), b.ext.x);
                if (h1) hits.push(h1);
              }
            }
          } else {
            stack.push(node.leftOrFirst + 1, node.leftOrFirst);
          }
        }
        if (hits.length === 0) continue;
        const fn = hits[0].n;
        let n0 = v3(0, 0, 0), w0 = 0, n1 = v3(0, 0, 0), w1 = 0;
        const p0: CPoint[] = [], p1: CPoint[] = [];
        hits.forEach((h, hi) => {
          const w = Math.max(0.001, h.pen);
          const cp: CPoint = { pt: h.pt, pen: h.pen, fid: (0x80000000 | (hi & 0xffff)) >>> 0 };
          if (vDot(h.n, fn) >= 0.707) { n0 = vAdd(n0, vScale(h.n, w)); w0 += w; if (p0.length < 16) p0.push(cp); }
          else { n1 = vAdd(n1, vScale(h.n, w)); w1 += w; if (p1.length < 16) p1.push(cp); }
        });
        if (p0.length > 0 && w0 > 0) {
          const an = vNorm(n0, fn);
          manifolds.push({ bodyA: tm.bodyId, bodyB: b.id, normal: an, points: reducePoints(p0, an) });
        }
        if (p1.length > 0 && w1 > 0) {
          const an = vNorm(n1, v3(0, 1, 0));
          manifolds.push({ bodyA: tm.bodyId, bodyB: b.id, normal: an, points: reducePoints(p1, an) });
        }
      }
    }

    for (const m of manifolds) {
      if (m.normal.y > 0.5) this.bodies[m.bodyB].onGround = true;
      else if (m.normal.y < -0.5) this.bodies[m.bodyA].onGround = true;
    }

    // 4. TGS-Soft solver prep & warm start
    const prevStamp = this.cacheStamp++;
    const omega = 2 * Math.PI * 30;
    const aSoft = dt * omega * (2 + dt * omega);
    const biasRate = omega / (2 + dt * omega);
    const impScale = 1 / (1 + aSoft);
    const massScale = aSoft * impScale;

    interface SPoint {
      rnA: V3; rnB: V3; iRnA: V3; iRnB: V3;
      effN: number; targetBias: number; jn: number;
      vn0: number; pen: number; pt: V3; key: string; warm: boolean;
    }
    interface SMan {
      a: TsBody; b: TsBody; n: V3; t1: V3; t2: V3; mu: number; pts: SPoint[];
      rt1A: V3; rt1B: V3; iRt1A: V3; iRt1B: V3;
      rt2A: V3; rt2B: V3; iRt2A: V3; iRt2B: V3;
      effT1: number; effT2: number; jt1: number; jt2: number; fricKey: string;
    }
    const sms: SMan[] = [];

    for (const m of manifolds) {
      const a = this.bodies[m.bodyA], b = this.bodies[m.bodyB];
      if (a.invMass + b.invMass === 0 || m.points.length === 0) continue;
      const [t1, t2] = tangentBasis(m.normal);
      const mu = Math.sqrt(a.friction * b.friction);
      const rest = Math.max(a.restitution, b.restitution);
      const pts: SPoint[] = [];
      let cent = v3(0, 0, 0);

      for (const cp of m.points) {
        cent = vAdd(cent, cp.pt);
        const ra = vSub(cp.pt, a.pos), rb = vSub(cp.pt, b.pos);
        const rnA = vCross(ra, m.normal), rnB = vCross(rb, m.normal);
        const iRnA = symMul(a.worldInvI, rnA), iRnB = symMul(b.worldInvI, rnB);
        const kn = a.invMass + b.invMass + vDot(rnA, iRnA) + vDot(rnB, iRnB);
        const relV = vSub(vAdd(b.vel, vCross(b.angVel, rb)), vAdd(a.vel, vCross(a.angVel, ra)));
        const vn0 = vDot(relV, m.normal);
        const restBias = vn0 < -1.0 ? -rest * vn0 : 0;
        const bias = Math.min(4.0, biasRate * Math.max(0, cp.pen - 0.005));
        const key = `${m.bodyA}:${m.bodyB}:${cp.fid}`;
        const hit = this.cache.get(key);
        let jn = 0, warm = false;
        if (hit && hit.stamp === prevStamp) {
          jn = hit.jn; warm = true;
          if (jn > 0) {
            const pn = vScale(m.normal, jn);
            if (a.invMass > 0) { a.vel = vSub(a.vel, vScale(pn, a.invMass)); a.angVel = vSub(a.angVel, vScale(iRnA, jn)); }
            if (b.invMass > 0) { b.vel = vAdd(b.vel, vScale(pn, b.invMass)); b.angVel = vAdd(b.angVel, vScale(iRnB, jn)); }
          }
        }
        pts.push({
          rnA, rnB, iRnA, iRnB,
          effN: kn > 1e-9 ? 1 / kn : 0, targetBias: Math.max(bias, restBias), jn,
          vn0, pen: cp.pen, pt: cp.pt, key, warm,
        });
      }

      const cPt = vScale(cent, 1 / m.points.length);
      const raC = vSub(cPt, a.pos), rbC = vSub(cPt, b.pos);
      const rt1A = vCross(raC, t1), rt1B = vCross(rbC, t1);
      const iRt1A = symMul(a.worldInvI, rt1A), iRt1B = symMul(b.worldInvI, rt1B);
      const kt1 = a.invMass + b.invMass + vDot(rt1A, iRt1A) + vDot(rt1B, iRt1B);
      const rt2A = vCross(raC, t2), rt2B = vCross(rbC, t2);
      const iRt2A = symMul(a.worldInvI, rt2A), iRt2B = symMul(b.worldInvI, rt2B);
      const kt2 = a.invMass + b.invMass + vDot(rt2A, iRt2A) + vDot(rt2B, iRt2B);
      const fricKey = `${m.bodyA}:${m.bodyB}:f`;
      const fHit = this.cache.get(fricKey);
      let jt1 = 0, jt2 = 0;
      if (fHit && fHit.stamp === prevStamp) {
        jt1 = fHit.jt1; jt2 = fHit.jt2;
        const pf = vAdd(vScale(t1, jt1), vScale(t2, jt2));
        if (a.invMass > 0) { a.vel = vSub(a.vel, vScale(pf, a.invMass)); a.angVel = vSub(a.angVel, vAdd(vScale(iRt1A, jt1), vScale(iRt2A, jt2))); }
        if (b.invMass > 0) { b.vel = vAdd(b.vel, vScale(pf, b.invMass)); b.angVel = vAdd(b.angVel, vAdd(vScale(iRt1B, jt1), vScale(iRt2B, jt2))); }
      }
      sms.push({
        a, b, n: m.normal, t1, t2, mu, pts,
        rt1A, rt1B, iRt1A, iRt1B, rt2A, rt2B, iRt2A, iRt2B,
        effT1: kt1 > 1e-9 ? 1 / kt1 : 0, effT2: kt2 > 1e-9 ? 1 / kt2 : 0, jt1, jt2, fricKey,
      });
    }

    const solveIters = (iters: number, useBias: boolean) => {
      const ms = useBias ? massScale : 1;
      const is = useBias ? impScale : 0;
      for (let it = 0; it < iters; it++) {
        const rev = (it & 1) === 1;
        for (let si = 0; si < sms.length; si++) {
          const sm = sms[rev ? sms.length - 1 - si : si];
          const { a, b, n, t1, t2, mu } = sm;
          let sumJn = 0;
          for (const p of sm.pts) {
            const vn = vDot(vSub(b.vel, a.vel), n) + vDot(b.angVel, p.rnB) - vDot(a.angVel, p.rnA);
            const target = useBias ? p.targetBias : 0;
            const djRaw = ms * p.effN * (target - vn) - is * p.jn;
            const newJn = Math.max(0, p.jn + djRaw);
            const djn = newJn - p.jn;
            p.jn = newJn;
            sumJn += newJn;
            if (djn !== 0) {
              const pn = vScale(n, djn);
              if (a.invMass > 0) { a.vel = vSub(a.vel, vScale(pn, a.invMass)); a.angVel = vSub(a.angVel, vScale(p.iRnA, djn)); }
              if (b.invMass > 0) { b.vel = vAdd(b.vel, vScale(pn, b.invMass)); b.angVel = vAdd(b.angVel, vScale(p.iRnB, djn)); }
            }
          }
          const maxF = mu * sumJn;
          if (maxF > 0) {
            const dv = vSub(b.vel, a.vel);
            const vt1 = vDot(dv, t1) + vDot(b.angVel, sm.rt1B) - vDot(a.angVel, sm.rt1A);
            const newJt1 = Math.max(-maxF, Math.min(maxF, sm.jt1 - vt1 * sm.effT1));
            const djt1 = newJt1 - sm.jt1; sm.jt1 = newJt1;
            const vt2 = vDot(dv, t2) + vDot(b.angVel, sm.rt2B) - vDot(a.angVel, sm.rt2A);
            const newJt2 = Math.max(-maxF, Math.min(maxF, sm.jt2 - vt2 * sm.effT2));
            const djt2 = newJt2 - sm.jt2; sm.jt2 = newJt2;
            if (djt1 !== 0 || djt2 !== 0) {
              const pf = vAdd(vScale(t1, djt1), vScale(t2, djt2));
              if (a.invMass > 0) { a.vel = vSub(a.vel, vScale(pf, a.invMass)); a.angVel = vSub(a.angVel, vAdd(vScale(sm.iRt1A, djt1), vScale(sm.iRt2A, djt2))); }
              if (b.invMass > 0) { b.vel = vAdd(b.vel, vScale(pf, b.invMass)); b.angVel = vAdd(b.angVel, vAdd(vScale(sm.iRt1B, djt1), vScale(sm.iRt2B, djt2))); }
            }
          }
        }
      }
    };

    solveIters(this.solverIterations, true);

    // 5. Joints
    for (const j of this.joints) {
      const a = this.bodies[j.bodyA], b = this.bodies[j.bodyB];
      if (!a?.alive || !b?.alive) continue;
      const totInv = a.invMass + b.invMass;
      if (totInv === 0) continue;
      if (j.kind === 'hinge') {
        const yaw = qYaw(b.rot);
        if (j.minAngle !== undefined && yaw < j.minAngle && b.angVel.y < 0) b.angVel.y = 0;
        if (j.maxAngle !== undefined && yaw > j.maxAngle && b.angVel.y > 0) b.angVel.y = 0;
      } else {
        const delta = vSub(b.pos, a.pos);
        const dist = Math.max(1e-6, vLen(delta));
        const dir = vScale(delta, 1 / dist);
        const err = dist - (j.restLength ?? 1);
        const relV = vDot(vSub(b.vel, a.vel), dir);
        if (j.kind === 'spring') {
          const force = err * (j.stiffness ?? 60) + relV * (j.damping ?? 6);
          if (a.invMass > 0) { a.sleeping = false; a.vel = vAdd(a.vel, vScale(dir, force * a.invMass * dt)); }
          if (b.invMass > 0) { b.sleeping = false; b.vel = vSub(b.vel, vScale(dir, force * b.invMass * dt)); }
        } else {
          const imp = (relV + (err * 0.2) / dt) / totInv;
          if (a.invMass > 0) a.vel = vAdd(a.vel, vScale(dir, imp * a.invMass));
          if (b.invMass > 0) b.vel = vSub(b.vel, vScale(dir, imp * b.invMass));
        }
      }
    }

    // 6. Integrate positions & orientations
    for (const b of this.bodies) {
      if (!b.alive || b.kind !== 'dynamic' || b.sleeping) continue;
      b.pos = vAdd(b.pos, vScale(b.vel, dt));
      b.rot = qIntegrate(b.rot, b.angVel, dt);
      b.rotMat = qToMat3(b.rot);
      b.worldInvI = worldInvInertia(b.rotMat, b.localInvI);
      b.aabb = computeAabb(b.pos, b.rotMat, b.shape, b.ext);
    }

    // 7. Relaxation pass
    solveIters(1, false);

    // 8. Save cache, emit contact events, evaluate bonds
    const bodyImpulseAcc = this.bonds.length > 0 ? new Float32Array(n) : null;
    for (const sm of sms) {
      let sumJn = 0, maxVn = 0, maxPen = 0, cx = 0, cy = 0, cz = 0, anyFresh = false;
      for (const p of sm.pts) {
        this.cache.set(p.key, { jn: p.jn, jt1: 0, jt2: 0, stamp: this.cacheStamp });
        sumJn += p.jn;
        maxVn = Math.max(maxVn, -p.vn0);
        maxPen = Math.max(maxPen, p.pen);
        const w = Math.max(1e-4, p.jn);
        cx += p.pt.x * w; cy += p.pt.y * w; cz += p.pt.z * w;
        if (!p.warm) anyFresh = true;
      }
      this.cache.set(sm.fricKey, { jn: 0, jt1: sm.jt1, jt2: sm.jt2, stamp: this.cacheStamp });
      const sumJt = Math.hypot(sm.jt1, sm.jt2);
      if (bodyImpulseAcc && sumJn > 0) {
        bodyImpulseAcc[sm.a.id] += sumJn;
        bodyImpulseAcc[sm.b.id] += sumJn;
      }
      const wTot = Math.max(sumJn, sm.pts.length * 1e-4);
      const centroid: Vec3 = [cx / wTot, cy / wTot, cz / wTot];
      const relV = vSub(sm.b.vel, sm.a.vel);
      const vnNow = vDot(relV, sm.n);
      const vtSpeed = vLen(vSub(relV, vScale(sm.n, vnNow)));
      const angSpeed = Math.max(vLen(sm.a.angVel), vLen(sm.b.angVel));
      const energy = 0.5 * (sumJn * maxVn + sumJt * vtSpeed);

      let kind: ContactKind | null = null;
      let outEnergy = energy;
      let outTanSpd = vtSpeed;
      if ((anyFresh && maxVn > 0.35 && sumJn > 0.05) || (maxVn > 0.85 && sumJn > 0.1)) kind = 'hit';
      else if (vtSpeed > 0.25 && sumJt > 0.02) { kind = 'scrape'; outEnergy = Math.max(energy, 0.5 * sumJt * vtSpeed); }
      else if (angSpeed > 0.45 && sumJn > 0.05) { kind = 'roll'; outTanSpd = angSpeed; outEnergy = 0.25 * sumJn * angSpeed; }

      if (kind) {
        this.contactEvents.push({
          bodyA: sm.a.id, bodyB: sm.b.id, matA: sm.a.materialId, matB: sm.b.materialId,
          kind, point: centroid, normal: [sm.n.x, sm.n.y, sm.n.z],
          normalImpulse: sumJn, tangentImpulse: sumJt, relativeSpeed: maxVn, tangentSpeed: outTanSpd,
          energy: outEnergy, penetration: maxPen,
        });
      }
    }

    if (bodyImpulseAcc) {
      let anyBroken = false;
      for (const bond of this.bonds) {
        if (!bond.intact) continue;
        const stress = Math.max(bodyImpulseAcc[bond.bodyA], bodyImpulseAcc[bond.bodyB]);
        if (stress <= bond.yieldThreshold) continue;
        const excess = stress - bond.yieldThreshold;
        const rem = Math.max(0, 1 - bond.damage) * bond.maxStrength;
        const ba = this.bodies[bond.bodyA], bb = this.bodies[bond.bodyB];
        const mid = vScale(vAdd(ba.pos, bb.pos), 0.5);
        const bn = vNorm(vSub(bb.pos, ba.pos), v3(0, 1, 0));
        if (excess >= rem) {
          bond.damage = 1; bond.intact = false; this.supportDirty = true; anyBroken = true;
          this.contactEvents.push({
            bodyA: bond.bodyA, bodyB: bond.bodyB, matA: ba.materialId, matB: bb.materialId,
            kind: 'break', point: [mid.x, mid.y, mid.z], normal: [bn.x, bn.y, bn.z],
            normalImpulse: stress, tangentImpulse: 0, relativeSpeed: 0, tangentSpeed: 0,
            energy: Math.max(1, rem), penetration: 0,
          });
        } else {
          bond.damage = Math.min(0.99, bond.damage + excess / bond.maxStrength);
          this.contactEvents.push({
            bodyA: bond.bodyA, bodyB: bond.bodyB, matA: ba.materialId, matB: bb.materialId,
            kind: 'crack', point: [mid.x, mid.y, mid.z], normal: [bn.x, bn.y, bn.z],
            normalImpulse: stress, tangentImpulse: 0, relativeSpeed: 0, tangentSpeed: 0,
            energy: excess, penetration: 0,
          });
        }
      }
      if (anyBroken) {
        for (const sm of sms) {
          if (sm.a.structurallyHeld && sm.b.kind === 'dynamic') sm.b.vel = vScale(sm.b.vel, 0.75);
          else if (sm.b.structurallyHeld && sm.a.kind === 'dynamic') sm.a.vel = vScale(sm.a.vel, 0.75);
        }
      }
      if (this.supportDirty) this.detachUnsupported();
    }

    // 9. Union-Find island sleeping
    const parent = Int32Array.from({ length: n }, (_, i) => i);
    const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    for (const m of manifolds) {
      if (this.bodies[m.bodyA].kind === 'dynamic' && this.bodies[m.bodyB].kind === 'dynamic') {
        const ra = find(m.bodyA), rb = find(m.bodyB);
        if (ra !== rb) { if (ra < rb) parent[rb] = ra; else parent[ra] = rb; }
      }
    }
    const canSleep = new Uint8Array(n).fill(1);
    const hasAwake = new Uint8Array(n);
    for (const b of this.bodies) {
      if (!b.alive || b.kind !== 'dynamic') continue;
      const r = find(b.id);
      if (!b.sleeping) {
        hasAwake[r] = 1;
        if (vLenSq(b.vel) < 0.05 && vLenSq(b.angVel) < 0.08) {
          b.sleepTimer += dt;
          if (b.sleepTimer < 0.5) canSleep[r] = 0;
        } else {
          b.sleepTimer = 0;
          canSleep[r] = 0;
        }
      }
    }
    for (const b of this.bodies) {
      if (!b.alive || b.kind !== 'dynamic') continue;
      const r = find(b.id);
      if (hasAwake[r]) {
        if (canSleep[r]) { b.sleeping = true; b.vel = v3(0, 0, 0); b.angVel = v3(0, 0, 0); }
        else if (b.sleeping) { b.sleeping = false; b.sleepTimer = 0; }
      }
    }
  }

  bodyCount(): number { return this.bodies.length; }

  awakeCount(): number {
    let c = 0;
    for (const b of this.bodies) if (b.alive && b.kind === 'dynamic' && !b.sleeping) c++;
    return c;
  }

  stateHash(): number {
    let h = 0;
    for (const b of this.bodies) {
      if (!b.alive || b.kind !== 'dynamic') continue;
      const v = (F(b.pos.x + b.pos.y * 7 + b.pos.z * 13) * 1e4) | 0;
      h = (Math.imul(h, 31) + v) | 0;
    }
    return h;
  }

  readBodyState(bodyId: number): CoreBodySnapshot | null {
    const b = this.bodies[bodyId];
    if (!b || !b.alive) return null;
    return {
      pos: [b.pos.x, b.pos.y, b.pos.z],
      rot: [b.rot.x, b.rot.y, b.rot.z, b.rot.w],
      vel: [b.vel.x, b.vel.y, b.vel.z],
      angVel: [b.angVel.x, b.angVel.y, b.angVel.z],
      sleeping: b.sleeping,
      onGround: b.onGround,
      structurallyHeld: b.structurallyHeld,
    };
  }

  readTransforms(out: Float32Array): number {
    const count = Math.min(this.bodies.length, (out.length / 8) | 0);
    for (let i = 0; i < count; i++) {
      const b = this.bodies[i], o = i * 8;
      out[o] = b.pos.x; out[o + 1] = b.pos.y; out[o + 2] = b.pos.z;
      out[o + 3] = b.rot.x; out[o + 4] = b.rot.y; out[o + 5] = b.rot.z; out[o + 6] = b.rot.w;
      out[o + 7] = !b.alive ? -1 : b.sleeping ? 1 : 0;
    }
    return count;
  }

  getContactEvents(): ContactEvent[] { return this.contactEvents; }
  getDebrisHandoffs(): DebrisHandoff[] { return this.debrisHandoffs; }

  raycast(origin: Vec3, dir: Vec3, maxDist: number): CoreRaycastHit | null {
    return this.raycastInternal(origin, dir, maxDist, -1);
  }

  private raycastInternal(originArr: Vec3, dirRaw: Vec3, maxDist: number, ignoreId: number): CoreRaycastHit | null {
    const o = v3(originArr[0], originArr[1], originArr[2]);
    const d = vNorm(v3(dirRaw[0], dirRaw[1], dirRaw[2]), v3(0, -1, 0));
    const invD = v3(
      Math.abs(d.x) > 1e-12 ? 1 / d.x : 1e12,
      Math.abs(d.y) > 1e-12 ? 1 / d.y : 1e12,
      Math.abs(d.z) > 1e-12 ? 1 / d.z : 1e12,
    );
    let bestT = maxDist, bestId = -1, bestN = v3(0, 1, 0);

    for (const b of this.bodies) {
      if (!b.alive || b.id === ignoreId || b.shape.kind === 'trimesh') continue;
      if (rayAabb(b.aabb, o, invD, bestT) === null) continue;
      if (b.shape.kind === 'sphere') {
        const oc = vSub(o, b.pos);
        const bb = vDot(oc, d), cc = vLenSq(oc) - b.ext.x * b.ext.x, disc = bb * bb - cc;
        if (disc >= 0) {
          const t = -bb - Math.sqrt(disc);
          if (t >= 0 && t < bestT) { bestT = t; bestId = b.id; bestN = vNorm(vSub(vAdd(o, vScale(d, t)), b.pos), v3(0, 1, 0)); }
        }
      } else {
        const lo = mMulT(b.rotMat, vSub(o, b.pos)), ld = mMulT(b.rotMat, d);
        const ext = b.shape.kind === 'box' ? b.ext : v3(b.ext.x, b.ext.y + b.ext.x, b.ext.x);
        const loa = [lo.x, lo.y, lo.z], lda = [ld.x, ld.y, ld.z], exa = [ext.x, ext.y, ext.z];
        let tmin = 0, tmax = bestT, hAxis = 1, hSign = 1, miss = false;
        for (let i = 0; i < 3; i++) {
          if (Math.abs(lda[i]) < 1e-8) { if (loa[i] < -exa[i] || loa[i] > exa[i]) { miss = true; break; } }
          else {
            let t1 = (-exa[i] - loa[i]) / lda[i], t2 = (exa[i] - loa[i]) / lda[i], s = -1;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
            if (t1 > tmin) { tmin = t1; hAxis = i; hSign = s; }
            if (t2 < tmax) tmax = t2;
            if (tmin > tmax) { miss = true; break; }
          }
        }
        if (!miss && tmin < bestT) {
          bestT = tmin; bestId = b.id;
          bestN = mMul(b.rotMat, hAxis === 0 ? v3(hSign, 0, 0) : hAxis === 1 ? v3(0, hSign, 0) : v3(0, 0, hSign));
        }
      }
    }

    for (const tm of this.trimeshes) {
      if (tm.bodyId === ignoreId || tm.nodes.length === 0 || rayAabb(tm.bounds, o, invD, bestT) === null) continue;
      const stack = [{ ni: 0, t: 0 }];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        if (cur.t > bestT) continue;
        const node = tm.nodes[cur.ni];
        if (node.count > 0) {
          for (let k = node.leftOrFirst; k < node.leftOrFirst + node.count; k++) {
            const tri = tm.tris[tm.order[k]];
            const pv = vCross(d, tri.e2);
            const det = vDot(tri.e1, pv);
            if (Math.abs(det) < 1e-8) continue;
            const inv = 1 / det;
            const tv = vSub(o, tri.v0);
            const u = vDot(tv, pv) * inv;
            if (u < 0 || u > 1) continue;
            const qv = vCross(tv, tri.e1);
            const v = vDot(d, qv) * inv;
            if (v < 0 || u + v > 1) continue;
            const t = vDot(tri.e2, qv) * inv;
            if (t >= 0 && t < bestT) {
              bestT = t; bestId = tm.bodyId;
              bestN = vDot(tri.normal, d) <= 0 ? tri.normal : vNeg(tri.normal);
            }
          }
        } else {
          const l = node.leftOrFirst, r = l + 1;
          const tl = rayAabb(tm.nodes[l].aabb, o, invD, bestT);
          const tr = rayAabb(tm.nodes[r].aabb, o, invD, bestT);
          if (tl !== null && tr !== null) {
            if (tl <= tr) { stack.push({ ni: r, t: tr }, { ni: l, t: tl }); }
            else { stack.push({ ni: l, t: tl }, { ni: r, t: tr }); }
          } else if (tl !== null) stack.push({ ni: l, t: tl });
          else if (tr !== null) stack.push({ ni: r, t: tr });
        }
      }
    }

    if (bestId < 0) return null;
    const pt = vAdd(o, vScale(d, bestT));
    return {
      bodyId: bestId,
      materialId: this.bodies[bestId].materialId,
      distance: bestT,
      point: [pt.x, pt.y, pt.z],
      normal: [bestN.x, bestN.y, bestN.z],
    };
  }

  applyWaterBuoyancy(bodyId: number, waterY: number, waveFlow: Vec3, waveNormal: Vec3, dt: number): number {
    const b = this.bodies[bodyId];
    if (!b || !b.alive || b.invMass === 0) return 0;
    const height = Math.max(0.05, b.aabb.maxY - b.aabb.minY);
    const subDepth = Math.max(0, Math.min(height, waterY - b.aabb.minY));
    if (subDepth <= 0) return 0;
    const subFrac = Math.max(0, Math.min(1, subDepth / height));
    const waterDensity = getMaterialRecord('water').mechanics.density;
    const bodyDensity = Math.max(50, getMaterialRecord(b.materialId).mechanics.density);
    const bodyMass = Math.max(0.05, b.mass);
    const displacedMass = (bodyMass / bodyDensity) * waterDensity * subFrac;
    const gMag = Math.max(0.1, vLen(this.gravity));
    const wn = v3(waveNormal[0], waveNormal[1], waveNormal[2]);
    const upDir = vNorm(vAdd(v3(0, 0.75, 0), vScale(wn, 0.25)), v3(0, 1, 0));
    const buoyImp = vScale(upDir, displacedMass * gMag * dt);
    const relV = vSub(b.vel, v3(waveFlow[0], waveFlow[1], waveFlow[2]));
    const dragLin = vScale(relV, -Math.min(0.85, 2.4 * subFrac * dt));
    const angDrag = 1 / (1 + 3.2 * subFrac * dt);

    b.sleeping = false;
    b.sleepTimer = 0;
    b.vel = vAdd(vAdd(b.vel, vScale(buoyImp, b.invMass)), dragLin);
    b.angVel = vScale(b.angVel, angDrag);
    b.angVel = vAdd(b.angVel, vScale(vCross(b.rotMat.cy, wn), 1.8 * subFrac * dt));
    return subFrac;
  }

  dispose(): void {
    this.bodies = [];
    this.trimeshes = [];
    this.joints = [];
    this.bonds = [];
    this.cache.clear();
  }
}

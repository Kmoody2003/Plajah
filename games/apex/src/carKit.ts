/**
 * carKit.ts — the moving-parts kit for a scan car, built from code (no hand modelling, no image-to-3D):
 *
 *   - live suspension: control arms, knuckles, tie rods, driveshafts, dampers and coil springs whose ends follow each
 *     wheel's travel from the physics (wheelCompression) and the steering angle. Six instanced draws for all four corners.
 *   - damage: hits dent the body shell itself (vertex displacement with tilted normals, so the dent catches light),
 *     tracked per zone (front / rear / left / right), capped so the car never turns inside out, repairable.
 *     Debris shards fly off in world space on harder hits.
 *   - cockpit: dash and gauge cluster with live tach / speed needles and gear, steering wheel that turns with the
 *     front wheels, A-pillars, roof liner, door cards, seats, console and mirror. Drawn in the Driver view only (the
 *     generated glass is opaque from outside, and the Dash camera sits where the dash itself is).
 *
 * Car frame: +x left, +y up from the ground, +z nose, metres, wheels touching y = 0 (same as scancar.ts).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  cockpitThemeFor,
  drawClusterCanvas,
  drawInfotainmentCanvas,
  type CockpitTheme,
  type InfotainmentSnapshot,
} from './cockpitInfotainment';
import { getInteriorPbrSet, type InteriorTexKind } from './interiorPbrTextures';

export interface KitWheels { frontZ: number; rearZ: number; frontX: number; rearX: number; centreY: number; tyreR?: number }

// ---------------------------------------------------------------- shared helpers

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _d = new THREE.Vector3();

/** matrix that takes a unit part (base at y = 0, top at y = 1, radius 1) onto the segment a→b with radius r */
export function linkMatrix(a: THREE.Vector3, b: THREE.Vector3, r: number, out = new THREE.Matrix4()): THREE.Matrix4 {
  _d.copy(b).sub(a);
  const len = _d.length();
  if (len < 1e-6) return out.makeScale(0, 0, 0);
  _q.setFromUnitVectors(UP, _d.multiplyScalar(1 / len));
  _s.set(r, len, r);
  return out.compose(a, _q, _s);
}

function unitCylinder(seg = 10): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, seg, 1);
  g.translate(0, 0.5, 0);
  return g;
}

/**
 * A coil spring of unit length along +y, radius 1, `turns` turns of round wire, closed (ground) end coils. Each instance is scaled
 * (r, length, r), so the wire is built for a nominal coil (radius r0, length len0, wire radius `wire` in metres): its section is an ellipse
 * in unit space that scales back to a round wire, and its normals are pre-divided the same way. A plain tube scaled by the length had wire
 * ~5 cm tall and 6 mm wide: the turns overlapped into a solid slab.
 */
function unitCoil(turns = 6.5, wire = 0.0065, r0 = 0.05, len0 = 0.42, sides = 6): THREE.BufferGeometry {
  const n = Math.round(turns * 18), wr = wire / r0, wa = wire / len0;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = t * Math.PI * 2 * turns;
    // closed ends: the first and last turn lie flat (no pitch), the active coils share the rest of the height
    const e = 1 / turns, y = t < e ? (wa) * (t / e) : t > 1 - e ? 1 - wa * ((1 - t) / e) : wa + (1 - 2 * wa) * ((t - e) / (1 - 2 * e));
    const cx = Math.cos(a), cz = Math.sin(a);
    for (let k = 0; k < sides; k++) {
      const f = (k / sides) * Math.PI * 2, c = Math.cos(f), s = Math.sin(f);
      pos.push(cx * (1 + c * wr), y + s * wa, cz * (1 + c * wr));
      const nx = cx * c / r0, ny = s / len0, nz = cz * c / r0, l = Math.hypot(nx, ny, nz) || 1;
      nor.push(nx / l, ny / l, nz / l);
      if (i < n) { const a0 = i * sides + k, a1 = i * sides + ((k + 1) % sides); idx.push(a0, a1, a0 + sides, a1, a1 + sides, a0 + sides); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  return g;
}

function std(color: number, rough: number, metal: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
}

// ---------------------------------------------------------------- live suspension

export interface CornerPose {
  /** endpoints in the car frame, recomputed every update */
  hub: THREE.Vector3;
  lowerA: [THREE.Vector3, THREE.Vector3]; lowerB: [THREE.Vector3, THREE.Vector3];
  upperA: [THREE.Vector3, THREE.Vector3]; upperB: [THREE.Vector3, THREE.Vector3];
  damperLo: THREE.Vector3; damperHi: THREE.Vector3;
  rod: [THREE.Vector3, THREE.Vector3];                 // tie rod (front) or driveshaft (rear)
}

export interface LiveSuspension {
  group: THREE.Group;
  /** comp: wheel travel per corner in metres (+ = wheel up into the body), order FL FR RL RR; steer: front road-wheel angle, rad */
  update: (comp: readonly number[] | undefined, steer: number) => void;
  corners: CornerPose[];
}

const v = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** pose one corner: chassis pickups stay put, everything on the upright moves with the wheel */
export function poseCorner(W: KitWheels, front: boolean, left: boolean, comp: number, steer: number, out?: CornerPose): CornerPose {
  const sx = left ? 1 : -1;
  const z = front ? W.frontZ : W.rearZ;
  const wx = front ? W.frontX : W.rearX;
  const hy = W.centreY + comp;
  const hubX = sx * (wx - 0.17);                                 // knuckle sits just inboard of the wheel's inner face
  const inX = sx * Math.max(0.26, wx - 0.5);                     // subframe pickups
  const p = out ?? {
    hub: v(), lowerA: [v(), v()], lowerB: [v(), v()], upperA: [v(), v()], upperB: [v(), v()],
    damperLo: v(), damperHi: v(), rod: [v(), v()],
  } as CornerPose;
  p.hub.set(hubX, hy, z);
  // the arms are rigid: each ball joint swings on an arc round its chassis pickup (constant length in the front view), so the arms pivot with the
  // travel instead of stretching like rubber; the upper arm is the shorter one, so the top of the upright pulls in as it rises (camber gain)
  const swing = (bx: number, by: number, px: number, py: number, dy: number): number => {
    const L2 = (bx - px) * (bx - px) + (by - py) * (by - py), h = by + dy - py;
    return px + sx * Math.sqrt(Math.max(1e-4, L2 - h * h));
  };
  const bLoX = swing(hubX, W.centreY - 0.13, inX, 0.22, comp), bUpX = swing(hubX - sx * 0.04, W.centreY + 0.15, inX + sx * 0.06, 0.53, comp);
  const ballLo = v(bLoX, hy - 0.13, z), ballUp = v(bUpX, hy + 0.15, z);
  p.lowerA[0].copy(ballLo); p.lowerA[1].set(inX, 0.22, z + 0.22);
  p.lowerB[0].copy(ballLo); p.lowerB[1].set(inX, 0.22, z - 0.22);
  p.upperA[0].copy(ballUp); p.upperA[1].set(inX + sx * 0.06, 0.53, z + 0.15);
  p.upperB[0].copy(ballUp); p.upperB[1].set(inX + sx * 0.06, 0.53, z - 0.13);
  // damper: bottom eye on the lower arm, a third of the way in from the ball joint; top mount fixed in the tower
  p.damperLo.copy(ballLo).lerp(v(inX, 0.22, z), 0.3);
  // (the top mount sits a tyre's height above the hub, under the arch's crown: at 0.76 m it stood proud of a low car's wings)
  p.damperHi.set(sx * (wx - 0.3), W.centreY + 0.34, z + (front ? 0.02 : -0.02));
  if (front) {
    // steering arm behind the axle, swung by the steering angle round the kingpin
    const armZ = -0.12, c = Math.cos(steer), s = Math.sin(steer);
    p.rod[1].set(hubX + s * armZ, hy + 0.02, z + c * armZ);
    p.rod[0].set(sx * 0.3 + s * armZ, 0.3, z + armZ);              // the rack slides across with the steering arms (rack and pinion)
  } else {
    p.rod[0].set(sx * 0.13, 0.3, z);                              // differential output
    p.rod[1].copy(p.hub);
  }
  return p;
}

export function buildLiveSuspension(W: KitWheels): LiveSuspension {
  const group = new THREE.Group();
  group.name = 'kit-suspension';
  const cyl = unitCylinder(10);
  const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, name: string): THREE.InstancedMesh => {
    const im = new THREE.InstancedMesh(geo, mat, n);
    im.name = name; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(im);
    return im;
  };
  const arms = mk(cyl, std(0xa9adb4, 0.32, 0.9), 16, 'kit-arms');
  const rods = mk(cyl, std(0x141518, 0.5, 0.6), 4, 'kit-rods');
  const knuckle = new THREE.BoxGeometry(1, 1, 1);
  const knuckles = mk(knuckle, std(0x202226, 0.45, 0.7), 4, 'kit-knuckles');
  // coilover: a black anodised damper body, a chromed shaft, a gunmetal powder-coated spring (round wire, closed ends) between two perches
  // (the threaded lower seat and the top hat): dark parts that sit back in the shaded arch instead of glowing out of it
  const round = unitCylinder(16);
  // (the perches share the damper bodies' instanced draw: instances 4..11)
  const bodies = mk(round, std(0x17181c, 0.34, 0.8), 12, 'kit-damper');
  const shafts = mk(cyl, std(0xd9dde3, 0.12, 1.0), 4, 'kit-shaft');
  const springs = mk(unitCoil(), std(0x4a4f57, 0.42, 0.7, { side: THREE.DoubleSide }), 4, 'kit-springs');
  const corners: CornerPose[] = [];
  const order: [boolean, boolean][] = [[true, true], [true, false], [false, true], [false, false]];
  for (const [f, l] of order) corners.push(poseCorner(W, f, l, 0, 0));
  const tmp = new THREE.Vector3(), axis = new THREE.Vector3(), seatV = new THREE.Vector3();
  const update = (comp: readonly number[] | undefined, steer: number): void => {
    for (let i = 0; i < 4; i++) {
      const [front, left] = order[i];
      const c = poseCorner(W, front, left, Math.max(-0.15, Math.min(0.16, comp?.[i] ?? 0)), front ? steer : 0, corners[i]);
      arms.setMatrixAt(i * 4 + 0, linkMatrix(c.lowerA[0], c.lowerA[1], 0.015, _m));
      arms.setMatrixAt(i * 4 + 1, linkMatrix(c.lowerB[0], c.lowerB[1], 0.015, _m));
      arms.setMatrixAt(i * 4 + 2, linkMatrix(c.upperA[0], c.upperA[1], 0.012, _m));
      arms.setMatrixAt(i * 4 + 3, linkMatrix(c.upperB[0], c.upperB[1], 0.012, _m));
      rods.setMatrixAt(i, linkMatrix(c.rod[0], c.rod[1], front ? 0.009 : 0.024, _m));
      _q.setFromAxisAngle(UP, front ? steer : 0);
      knuckles.setMatrixAt(i, _m.compose(c.hub, _q, _s.set(0.05, 0.34, 0.1)));
      // damper body hangs from the top mount at a fixed length; the shaft runs the rest of the way; the spring spans both seats
      axis.copy(c.damperLo).sub(c.damperHi);
      const len = axis.length();
      axis.normalize();
      tmp.copy(c.damperHi).addScaledVector(axis, Math.min(len * 0.95, 0.24));
      bodies.setMatrixAt(i, linkMatrix(c.damperHi, tmp, 0.024, _m));
      shafts.setMatrixAt(i, linkMatrix(tmp, c.damperLo, 0.009, _m));
      const seat = seatV.copy(c.damperLo).addScaledVector(axis, -0.05);
      springs.setMatrixAt(i, linkMatrix(seat, c.damperHi, 0.05, _m));
      // perches: the lower spring seat (on the body, at the spring's foot) and the top hat over the mount
      tmp.copy(seat).addScaledVector(axis, 0.012);
      bodies.setMatrixAt(4 + i * 2, linkMatrix(tmp, seat, 0.058, _m));
      tmp.copy(c.damperHi).addScaledVector(axis, -0.018);
      bodies.setMatrixAt(5 + i * 2, linkMatrix(c.damperHi, tmp, 0.062, _m));
    }
    for (const im of [arms, rods, knuckles, bodies, shafts, springs]) im.instanceMatrix.needsUpdate = true;
  };
  update(undefined, 0);
  return { group, update, corners };
}

// ---------------------------------------------------------------- damage

export type DamageZone = 'front' | 'rear' | 'left' | 'right';

/**
 * which zone an impact direction lands in (car frame, x left, z nose). The direction is the contact normal (from the
 * velocity change), so anything within ~51° of the long axis is a nose / tail hit, corners included.
 */
export function zoneFor(dx: number, dz: number): DamageZone {
  if (Math.abs(dz) >= Math.abs(dx) * 0.8) return dz >= 0 ? 'front' : 'rear';
  return dx >= 0 ? 'left' : 'right';
}

/** zone boxes (car frame) — the code-built collision volumes used to place hits; also shown with ?kitdebug */
export function zoneBoxes(halfW: number, halfL: number, height: number): Record<DamageZone, THREE.Box3> {
  const end = Math.min(0.75, halfL * 0.3);
  return {
    front: new THREE.Box3(v(-halfW, 0.12, halfL - end), v(halfW, height * 0.75, halfL)),
    rear: new THREE.Box3(v(-halfW, 0.12, -halfL), v(halfW, height * 0.8, -halfL + end)),
    left: new THREE.Box3(v(halfW - 0.3, 0.15, -halfL + end), v(halfW, height, halfL - end)),
    right: new THREE.Box3(v(-halfW, 0.15, -halfL + end), v(-halfW + 0.3, height, halfL - end)),
  };
}

/** false for a shell that is off the car just now (a replay swaps the best body in and out): it has no place to be struck */
export function onCar(m: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = m; o; o = o.parent) if (o === root) return true;
  return false;
}

interface DentTrack { mesh: THREE.Mesh; orig: Float32Array; origN: Float32Array | null; disp: Float32Array }

export interface DamageModel {
  /** 0 (clean) .. 1 (wrecked) per zone */
  levels: Record<DamageZone, number>;
  /** a hit from car-frame direction (dx, dz) — the side of the car that struck — with closing speed change dv m/s. Returns the zone dented, or null if too soft */
  hit: (dx: number, dz: number, dv: number) => { zone: DamageZone; point: THREE.Vector3; depth: number } | null;
  repair: () => void;
  total: () => number;
}

const MAX_DENT = 0.15;

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Dent model over the body meshes. `root` is the car group; the meshes may sit under hinge pivots, so every hit is
 * taken into each mesh's own frame. Contact points come from the shell itself (its outermost vertex toward the hit,
 * between sill and shoulder height), so the dent lands on real bodywork, not on a box corner in the air.
 */
export function createDamage(root: THREE.Object3D, meshes: THREE.Mesh[], dims: { halfW: number; halfL: number; height: number }): DamageModel {
  const levels: Record<DamageZone, number> = { front: 0, rear: 0, left: 0, right: 0 };
  const tracks: DentTrack[] = [];
  const track = (m: THREE.Mesh): DentTrack => {
    let t = tracks.find((k) => k.mesh === m);
    if (!t) {
      const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
      const nrm = m.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
      t = { mesh: m, orig: Float32Array.from(pos.array as ArrayLike<number>), origN: nrm ? Float32Array.from(nrm.array as ArrayLike<number>) : null, disp: new Float32Array(pos.count * 3) };
      tracks.push(t);
    }
    return t;
  };
  // the smallest mesh is the cheapest place to look for the contact point (the lowest LOD has the same outline)
  const probe = [...meshes].sort((a, b) => a.geometry.getAttribute('position').count - b.geometry.getAttribute('position').count)[0];
  const toRoot = new THREE.Matrix4(), toMesh = new THREE.Matrix4(), rootInv = new THREE.Matrix4();
  const contactPoint = (dx: number, dz: number): THREE.Vector3 => {
    const out = v(dx * dims.halfW, 0.55, dz * dims.halfL);
    if (!probe) return out;
    toRoot.multiplyMatrices(rootInv, probe.matrixWorld);
    const pos = probe.geometry.getAttribute('position') as THREE.BufferAttribute;
    const me = toRoot.elements;
    const m0 = me[0], m1 = me[1], m2 = me[2], m4 = me[4], m5 = me[5], m6 = me[6], m8 = me[8], m9 = me[9], m10 = me[10], m12 = me[12], m13 = me[13], m14 = me[14];
    let best = -Infinity;
    const yLo = 0.28, yHi = Math.max(0.6, dims.height * 0.62);
    const step = pos.count > 2048 ? Math.max(1, (pos.count / 1024) | 0) : 1;
    const arr = !pos.isInterleavedBufferAttribute && pos.array instanceof Float32Array ? pos.array : null;
    for (let i = 0; i < pos.count; i += step) {
      const ix = arr ? arr[i * 3] : pos.getX(i), iy = arr ? arr[i * 3 + 1] : pos.getY(i), iz = arr ? arr[i * 3 + 2] : pos.getZ(i);
      const py = m1 * ix + m5 * iy + m9 * iz + m13;
      if (py < yLo || py > yHi) continue;
      const px = m0 * ix + m4 * iy + m8 * iz + m12, pz = m2 * ix + m6 * iy + m10 * iz + m14;
      const d = px * dx + pz * dz;
      if (d > best) { best = d; out.set(px, py, pz); }
    }
    return out;
  };
  const pLocal = new THREE.Vector3(), dLocal = new THREE.Vector3();
  const dent = (point: THREE.Vector3, dir: THREE.Vector3, R: number, depth: number): void => {
    const R2 = R * R, invR = 1 / R;
    for (let mi = 0; mi < meshes.length; mi++) {
      const m = meshes[mi];
      if (!onCar(m, root)) continue;
      toMesh.multiplyMatrices(rootInv, m.matrixWorld).invert();     // root frame -> mesh frame
      pLocal.copy(point).applyMatrix4(toMesh);
      dLocal.copy(dir).transformDirection(toMesh);
      const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
      const nrm = m.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const bs = m.geometry.boundingSphere!;
      if (bs.center.distanceTo(pLocal) > bs.radius + R) continue;
      const px = pLocal.x, py = pLocal.y, pz = pLocal.z;
      const dlx = dLocal.x, dly = dLocal.y, dlz = dLocal.z;
      const pArr = !pos.isInterleavedBufferAttribute && pos.array instanceof Float32Array ? pos.array : null;
      const nArr = nrm && !nrm.isInterleavedBufferAttribute && nrm.array instanceof Float32Array ? nrm.array : null;
      let t: DentTrack | null = tracks.find((k) => k.mesh === m) ?? null;
      let touched = false, minV = Infinity, maxV = -1;
      for (let i = 0; i < pos.count; i++) {
        const o = i * 3;
        const ox = t ? t.orig[o] : (pArr ? pArr[o] : pos.getX(i));
        const oy = t ? t.orig[o + 1] : (pArr ? pArr[o + 1] : pos.getY(i));
        const oz = t ? t.orig[o + 2] : (pArr ? pArr[o + 2] : pos.getZ(i));
        const dxv = ox - px, dyv = (oy - py) * 1.25, dzv = oz - pz;   // a little flatter than round: impacts spread along the panel
        const r2 = dxv * dxv + dyv * dyv + dzv * dzv;
        if (r2 >= R2) continue;
        if (!t) t = track(m);
        touched = true;
        if (i < minV) minV = i;
        if (i > maxV) maxV = i;
        const dist = Math.sqrt(r2), r = dist * invR, oneMinusR2 = 1 - r * r;
        const w = oneMinusR2 * oneMinusR2;
        const crumple = 0.7 + 0.6 * hash3(ox * 9.1, oy * 9.1, oz * 9.1);
        const h = depth * w * crumple;
        let qx = t.disp[o] - dlx * h, qy = t.disp[o + 1] - dly * h, qz = t.disp[o + 2] - dlz * h;
        const qLen = Math.hypot(qx, qy, qz);
        if (qLen > MAX_DENT) { const sc = MAX_DENT / qLen; qx *= sc; qy *= sc; qz *= sc; }
        t.disp[o] = qx; t.disp[o + 1] = qy; t.disp[o + 2] = qz;
        if (pArr) { pArr[o] = t.orig[o] + qx; pArr[o + 1] = t.orig[o + 1] + qy; pArr[o + 2] = t.orig[o + 2] + qz; }
        else pos.setXYZ(i, t.orig[o] + qx, t.orig[o + 1] + qy, t.orig[o + 2] + qz);
        if (nrm) {
          const dwdr = -4 * r * oneMinusR2;
          const k = (depth * crumple * dwdr) / (R * (dist || 1));
          let gx = dxv * k, gy = dyv * k, gz = dzv * k;
          const gd = gx * dlx + gy * dly + gz * dlz;
          gx -= dlx * gd; gy -= dly * gd; gz -= dlz * gd;
          const nx = (nArr ? nArr[o] : nrm.getX(i)) + gx;
          const ny = (nArr ? nArr[o + 1] : nrm.getY(i)) + gy;
          const nz = (nArr ? nArr[o + 2] : nrm.getZ(i)) + gz;
          const invN = 1 / (Math.hypot(nx, ny, nz) || 1);
          if (nArr) { nArr[o] = nx * invN; nArr[o + 1] = ny * invN; nArr[o + 2] = nz * invN; }
          else nrm.setXYZ(i, nx * invN, ny * invN, nz * invN);
        }
      }
      if (touched && maxV >= minV) {
        const span = (maxV - minV + 1) * 3;
        pos.clearUpdateRanges(); pos.addUpdateRange(minV * 3, span); pos.needsUpdate = true;
        if (nrm) { nrm.clearUpdateRanges(); nrm.addUpdateRange(minV * 3, span); nrm.needsUpdate = true; }
      }
    }
  };
  let lastDentAt = -1e9;
  return {
    levels,
    hit(dx, dz, dv) {
      if (!(dv > 2.5)) return null;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : 0;
      if (nowMs - lastDentAt < 180) return null;
      lastDentAt = nowMs;
      const n = Math.hypot(dx, dz);
      if (n < 1e-6) return null;
      dx /= n; dz /= n;
      const zone = zoneFor(dx, dz);
      root.updateMatrixWorld(true);
      rootInv.copy(root.matrixWorld).invert();
      const point = contactPoint(dx, dz);
      const depth = Math.min(0.09, 0.012 + (dv - 2.5) * 0.0065);
      const R = 0.28 + Math.min(0.32, (dv - 2.5) * 0.018);
      dent(point, v(dx, 0, dz), R, depth);
      levels[zone] = Math.min(1, levels[zone] + depth / 0.35);
      return { zone, point, depth };
    },
    repair() {
      for (const t of tracks) {
        const pos = t.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
        (pos.array as Float32Array).set(t.orig); pos.needsUpdate = true;
        const nrm = t.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
        if (nrm && t.origN) { (nrm.array as Float32Array).set(t.origN); nrm.needsUpdate = true; }
        t.disp.fill(0);
        t.mesh.geometry.computeBoundingSphere();
      }
      for (const k of Object.keys(levels) as DamageZone[]) levels[k] = 0;
    },
    total: () => (levels.front + levels.rear + levels.left + levels.right) / 4,
  };
}

/** world-space debris shards (paint flakes, carbon, glass) thrown off by harder hits; one instanced draw */
export interface Debris { group: THREE.InstancedMesh; spawn: (at: THREE.Vector3, vel: THREE.Vector3, n: number, paint: number) => void; update: (dt: number, groundY: (x: number, z: number) => number) => void }

export function createDebris(max = 72): Debris {
  const geo = new THREE.TetrahedronGeometry(0.05);
  geo.scale(1.4, 0.35, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.4 });
  const im = new THREE.InstancedMesh(geo, mat, max);
  im.name = 'kit-debris'; im.frustumCulled = false; im.castShadow = false;
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const P = Array.from({ length: max }, () => ({ p: v(), u: v(), spin: v(), rot: new THREE.Euler(), life: 0, rest: false }));
  const col = new THREE.Color();
  for (let i = 0; i < max; i++) { im.setMatrixAt(i, _m.makeScale(0, 0, 0)); im.setColorAt(i, col.setHex(0x222222)); }
  let next = 0;
  return {
    group: im,
    spawn(at, vel, n, paint) {
      for (let k = 0; k < n; k++) {
        const s = P[next]; const i = next; next = (next + 1) % max;
        s.p.copy(at).add(v((Math.random() - 0.5) * 0.4, Math.random() * 0.25, (Math.random() - 0.5) * 0.4));
        s.u.copy(vel).multiplyScalar(0.35 + Math.random() * 0.35).add(v((Math.random() - 0.5) * 4, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 4));
        s.spin.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
        s.life = 3.5 + Math.random() * 2; s.rest = false;
        const kind = Math.random();
        im.setColorAt(i, col.setHex(kind < 0.55 ? paint : kind < 0.85 ? 0x17181a : 0x9fb4c0));
      }
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    },
    update(dt, groundY) {
      for (let i = 0; i < max; i++) {
        const s = P[i];
        if (s.life <= 0) continue;
        s.life -= dt;
        if (!s.rest) {
          s.u.y -= 9.81 * dt;
          s.p.addScaledVector(s.u, dt);
          s.rot.x += s.spin.x * dt; s.rot.y += s.spin.y * dt; s.rot.z += s.spin.z * dt;
          const gy = groundY(s.p.x, s.p.z) + 0.01;
          if (s.p.y < gy) { s.p.y = gy; s.u.multiplyScalar(0.35); s.u.y = Math.abs(s.u.y) * 0.3; s.spin.multiplyScalar(0.4); if (s.u.lengthSq() < 0.2) { s.rest = true; s.rot.x = 0; s.rot.z = 0; } }
        }
        const fade = Math.min(1, s.life / 0.6);
        _q.setFromEuler(s.rot);
        im.setMatrixAt(i, _m.compose(s.p, _q, _s.setScalar(s.life > 0 ? fade : 0)));
      }
      im.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- cockpit

export interface CockpitDims {
  /** interior half width at the shoulder, belt-line height, roof liner height, windscreen base z and top z */
  halfW: number; belt: number; roof: number; screenBaseZ: number; screenTopZ: number;
  /** driver lateral position (+x = left-hand drive) */
  driverX: number;
  accent: number;
  redlineRpm: number; maxRpm: number; maxMph: number;
  carId?: string;
  archetype?: string;
}

export interface Cockpit {
  group: THREE.Group;
  theme: CockpitTheme;
  dims: CockpitDims;
  update: (o: { steer: number; rpm: number; speedMps: number; gear: number; throttle?: number; brake?: number; info?: InfotainmentSnapshot }) => void;
  /** the driver's steering wheel turns this many times the road-wheel angle */
  ratio: number;
  /** re-scale the dials for this car's engine (redraws the dial face once) */
  configure: (o: { redlineRpm?: number; maxRpm?: number; maxMph?: number; carId?: string; archetype?: string }) => void;
  setAmbientHex: (hex: string) => void;
  steeringWheel: THREE.Object3D;
}

function drawDial(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, max: number, step: number, red: number, label: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#07080a'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#3a3d44'; ctx.lineWidth = 3; ctx.stroke();
  const a0 = Math.PI * 0.75, span = Math.PI * 1.5;
  if (red < max) {
    ctx.strokeStyle = '#d2262c'; ctx.lineWidth = r * 0.07;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.86, a0 + span * (red / max), a0 + span); ctx.stroke();
  }
  ctx.fillStyle = '#e9ecf1'; ctx.strokeStyle = '#e9ecf1';
  ctx.font = `600 ${Math.round(r * 0.17)}px Outfit, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let x = 0; x <= max + 1e-6; x += step / 2) {
    const a = a0 + span * (x / max), major = Math.abs(x / step - Math.round(x / step)) < 1e-6;
    ctx.lineWidth = major ? 3 : 1.5;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * (major ? 0.74 : 0.8), Math.sin(a) * r * (major ? 0.74 : 0.8)); ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); ctx.stroke();
    if (major) ctx.fillText(String(Math.round(x / (max > 1000 ? 1000 : 1))), Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58);
  }
  ctx.fillStyle = '#8b919c'; ctx.font = `500 ${Math.round(r * 0.11)}px Outfit, system-ui, sans-serif`;
  ctx.fillText(label, 0, r * 0.42);
  ctx.restore();
}

/** a dial needle angle for value x on a 270° sweep (same as drawDial; canvas y points down, so the angle is mirrored in 3D) */
export function needleAngle(x: number, max: number): number {
  const t = Math.max(0, Math.min(1.04, x / max));
  return -(Math.PI * 0.75 + Math.PI * 1.5 * t);
}

export function buildCockpit(d: CockpitDims): Cockpit {
  const group = new THREE.Group();
  group.name = 'kit-cockpit';
  const theme = cockpitThemeFor(d.carId ?? 'sovereign', d.accent, d.archetype);
  const pbr = (
    color: number,
    texKind: InteriorTexKind,
    rough: number,
    metal: number,
    rx = 2,
    ry = 2,
    extra: THREE.MeshPhysicalMaterialParameters = {},
  ): THREE.MeshPhysicalMaterial => {
    const maps = getInteriorPbrSet(texKind, rx, ry);
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: rough,
      metalness: metal,
      ...(maps ? { map: maps.map, normalMap: maps.normalMap, roughnessMap: maps.roughnessMap, normalScale: new THREE.Vector2(1.15, 1.15) } : {}),
      ...extra,
    });
  };
  const fasciaKind: InteriorTexKind = theme.wood !== null
    ? 'walnut'
    : (theme.style === 'classic' || d.carId === 'veloce' || d.carId === 'ironhide')
      ? 'brushed'
      : 'carbon';
  const dashTopMat = pbr(
    theme.dashTop,
    theme.style === 'motorsport' || theme.style === 'digital' ? 'alcantara' : 'nappa',
    theme.leatherRough,
    0.04,
    3,
    2,
    { sheen: theme.style === 'motorsport' ? 0.25 : 0.42, sheenRoughness: 0.65 },
  );
  const fasciaMat = pbr(
    theme.fascia,
    fasciaKind,
    fasciaKind === 'walnut' ? 0.22 : fasciaKind === 'brushed' ? 0.28 : 0.26,
    fasciaKind === 'brushed' ? 0.88 : fasciaKind === 'carbon' ? 0.35 : 0.08,
    fasciaKind === 'carbon' ? 4 : 2,
    fasciaKind === 'carbon' ? 2 : 1,
    fasciaKind === 'walnut'
      ? { clearcoat: 0.92, clearcoatRoughness: 0.07 }
      : fasciaKind === 'carbon'
        ? { clearcoat: 0.78, clearcoatRoughness: 0.12 }
        : {},
  );
  const lowerMat = pbr(theme.lowerTrim, 'nappa', theme.leatherRough, 0.03, 3, 2, { sheen: 0.32, sheenRoughness: 0.7 });
  const consoleMat = pbr(
    theme.console,
    theme.wood !== null ? 'walnut' : 'carbon',
    0.26,
    theme.wood !== null ? 0.08 : 0.32,
    3,
    2,
    { clearcoat: 0.68, clearcoatRoughness: 0.14 },
  );
  const seatKind: InteriorTexKind = theme.plush ? 'quilted' : theme.style === 'motorsport' ? 'alcantara' : 'nappa';
  const seatMat = pbr(theme.seatBase, 'nappa', theme.leatherRough, 0.04, 2, 2, { sheen: 0.45, sheenRoughness: 0.62 });
  const seatInsertMat = pbr(theme.seatInsert, seatKind, theme.plush ? 0.48 : theme.leatherRough + 0.05, 0.03, 2, 2, { sheen: 0.55, sheenRoughness: 0.56 });
  const doorMat = pbr(theme.doorCard, theme.plush ? 'quilted' : 'nappa', theme.leatherRough, 0.04, 2, 2, { sheen: 0.38, sheenRoughness: 0.66 });
  const headlinerMat = pbr(theme.headliner, 'alcantara', 0.94, 0.0, 3, 3, { sheen: 0.25, sheenRoughness: 0.85 });
  const metalMat = pbr(theme.metal, 'brushed', 0.22, 0.94, 2, 1);
  const carpetMat = pbr(0x141416, 'carpet', 0.96, 0.0, 5, 5);
  const accent = std(theme.accent, 0.42, 0.32);
  const black = pbr(0x0b0b0e, 'nappa', 0.55, 0.12, 2, 2);
  const ambientColor = new THREE.Color(theme.ambientDefault);
  const ambientLedMat = new THREE.MeshStandardMaterial({
    color: ambientColor,
    emissive: ambientColor.clone(),
    emissiveIntensity: theme.ambientIntensity,
    roughness: 0.25,
    metalness: 0.1,
  });
  // static parts are collected per material and merged: one draw per material
  const bins = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => {
    geo.applyMatrix4(new THREE.Matrix4().compose(v(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), v(1, 1, 1)));
    const list = bins.get(mat) ?? []; list.push(geo.index ? geo.toNonIndexed() : geo); bins.set(mat, list);
  };
  const box = (w: number, h: number, l: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => put(new THREE.BoxGeometry(w, h, l), mat, x, y, z, rx, ry, rz);
  const strut = (a: THREE.Vector3, b: THREE.Vector3, w: number, t: number, mat: THREE.Material): void => {
    const g = new THREE.BoxGeometry(w, 1, t); g.translate(0, 0.5, 0);
    const len = a.distanceTo(b);
    g.applyMatrix4(new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()), v(1, len, 1)));
    const list = bins.get(mat) ?? []; list.push(g.toNonIndexed()); bins.set(mat, list);
  };
  const W = d.halfW, belt = d.belt, roof = d.roof, zB = d.screenBaseZ, zT = d.screenTopZ, dx = d.driverX;
  const floorY = 0.27, seatZ = -0.42;
  // floor (plush automotive loop-pile carpet), transmission tunnel, firewall
  box(W * 2, 0.02, 1.9, carpetMat, 0, floorY, -0.25);
  box(0.26, 0.2, 1.3, consoleMat, 0, floorY + 0.1, -0.05);
  box(W * 2, 0.5, 0.04, carpetMat, 0, floorY + 0.3, zB - 0.22, -0.5);
  // dash: top pad running from the screen base back to the cluster, fascia below it (lacquered walnut / twill carbon / brushed alloy)
  const dashTop = belt - 0.02;
  box(W * 2 - 0.04, 0.044, zB - 0.4, dashTopMat, 0, dashTop, (zB + 0.4) / 2);
  box(W * 2.06, 0.065, 0.22, black, 0, belt - 0.015, zB + 0.06); // seals windshield-base cowl corners beside A-pillars
  box(W * 2 - 0.04, 0.34, 0.058, fasciaMat, 0, dashTop - 0.18, 0.41, 0.18);
  box(W * 2 - 0.06, 0.012, 0.014, metalMat, 0, dashTop - 0.092, 0.380, 0.18);      // brushed chrome / brass / alloy inlay trim
  // Sculpted upper center speaker grille (luxury & digital get brushed metal bezel)
  box(0.22, 0.008, 0.09, metalMat, 0, dashTop + 0.024, 0.56);
  box(0.19, 0.009, 0.072, carpetMat, 0, dashTop + 0.025, 0.56);
  // Ambient LED contour lighting strip running across dash (subtle champagne in luxury, crisp car-unique accent in digital!)
  box(W * 2 - 0.10, 0.006, 0.009, ambientLedMat, 0, dashTop - 0.108, 0.374, 0.18);
  // Lower sculpted leather knee panel
  box(W * 2 - 0.06, 0.16, 0.052, lowerMat, 0, dashTop - 0.30, 0.44, 0.22);
  // 4 sculpted AC air vents with metallic bezels & louvers across the fascia
  for (const vx of [-W + 0.14, -0.22, 0.22, W - 0.14]) {
    box(0.098, 0.036, 0.020, metalMat, vx, dashTop - 0.145, 0.392, 0.18);
    box(0.086, 0.024, 0.022, black, vx, dashTop - 0.145, 0.390, 0.18);
    box(0.082, 0.004, 0.024, metalMat, vx, dashTop - 0.145, 0.388, 0.18);
  }
  // low sculpted visor hood over the cluster (frames live cluster cleanly without blocking gauges)
  box(theme.clusterSize[0] + 0.06, 0.018, theme.style === 'classic' ? 0.095 : 0.065, dashTopMat, dx, dashTop + 0.007, 0.39);
  for (const sx of [-1, 1]) {
    box(0.018, 0.09, 0.06, dashTopMat, dx + sx * (theme.clusterSize[0] * 0.5 + 0.022), dashTop - 0.036, 0.395, 0.18);
  }
  // Classic cars get tactile brushed chrome toggle switches; modern/luxury get twin rotary climate knobs
  if (theme.style === 'classic') {
    for (let i = 0; i < 6; i++) {
      put(new THREE.CylinderGeometry(0.009, 0.011, 0.024, 8), metalMat, -0.075 + i * 0.03, dashTop - 0.245, 0.386, Math.PI / 2);
    }
  } else {
    for (const kx of [-0.075, 0.075]) {
      put(new THREE.CylinderGeometry(0.018, 0.020, 0.020, 16), metalMat, kx, dashTop - 0.205, 0.392, Math.PI / 2);
      put(new THREE.CylinderGeometry(0.012, 0.012, 0.022, 16), black, kx, dashTop - 0.205, 0.390, Math.PI / 2);
    }
  }
  // Centre stack bezel + live touchscreen infotainment display mesh (real 768x480 CanvasTexture below!)
  const [scrW, scrH] = theme.screenAspect;
  const scrY = dashTop + theme.screenOffsetY;
  const scrZ = 0.385;
  box(scrW + 0.028, scrH + 0.028, 0.035, theme.style === 'classic' ? metalMat : consoleMat, 0, scrY, scrZ + 0.016, 0.24);
  // Centre console, plush armrest, inlay trim & shifter
  box(0.25, 0.16, 0.88, consoleMat, 0, floorY + 0.3, -0.02);
  box(0.21, 0.012, 0.62, metalMat, 0, floorY + 0.385, -0.05);
  box(0.21, 0.045, 0.28, seatMat, 0, floorY + 0.415, -0.26); // padded armrest lid
  if (theme.style === 'classic' || theme.style === 'motorsport') {
    put(new THREE.CylinderGeometry(0.008, 0.01, 0.13, 8), metalMat, 0, floorY + 0.445, 0.08, -0.2);
    put(new THREE.SphereGeometry(0.028, 12, 10), theme.style === 'classic' ? fasciaMat : seatMat, 0, floorY + 0.515, 0.095);
  } else if (theme.style === 'luxury') {
    // Crystal rotary selector dial
    put(new THREE.CylinderGeometry(0.024, 0.026, 0.022, 16), metalMat, 0, floorY + 0.40, 0.08);
  } else {
    // Sleek toggle switch blade
    box(0.038, 0.024, 0.068, metalMat, 0, floorY + 0.40, 0.08);
  }
  // Door cards with plush armrest, ambient light strip, handle & sill trim
  for (const sx of [1, -1]) {
    const x = sx * (W - 0.01);
    box(0.03, belt - floorY - 0.02, 1.45, doorMat, x, (belt + floorY) / 2, 0.05);
    box(0.095, theme.plush ? 0.065 : 0.048, 0.62, seatMat, x - sx * 0.052, 0.68, 0.0);
    box(0.016, 0.018, 0.13, metalMat, x - sx * 0.026, 0.80, 0.2);
    box(0.08, 0.024, 1.45, theme.wood !== null ? fasciaMat : consoleMat, x - sx * 0.02, belt, 0.05);
    box(0.008, 0.007, 1.25, ambientLedMat, x - sx * 0.035, belt - 0.045, 0.05);
    // Lower door speaker grille ring (premium metallic trim)
    put(new THREE.CylinderGeometry(0.072, 0.072, 0.014, 18), metalMat, x - sx * 0.018, floorY + 0.20, 0.32, 0, 0, Math.PI / 2);
    put(new THREE.CylinderGeometry(0.058, 0.058, 0.018, 18), black, x - sx * 0.018, floorY + 0.20, 0.32, 0, 0, Math.PI / 2);
    // A-pillar: screen base corner up to the header
    strut(v(sx * (W - 0.02), belt + 0.01, zB - 0.02), v(sx * W * 0.72, roof - 0.02, zT), 0.07, 0.05, headlinerMat);
    // Seats: plush quilted inserts for luxury/classic, deep side bolsters for motorsport/digital
    const sxs = sx * Math.abs(dx);
    box(0.51, theme.plush ? 0.13 : 0.11, 0.52, seatInsertMat, sxs, 0.42, seatZ + 0.02, -0.08);
    box(0.50, 0.66, theme.plush ? 0.13 : 0.11, seatInsertMat, sxs, 0.78, seatZ - 0.27, -0.2);
    if (theme.plush) {
      // Subtle quilted horizontal stitch ribs on luxury/classic seat backs
      for (const qy of [0.56, 0.66, 0.76, 0.86, 0.96]) {
        box(0.38, 0.008, 0.012, seatMat, sxs, qy, seatZ - 0.205, -0.2);
      }
    }
    for (const b of [1, -1]) box(0.075, 0.52, 0.145, seatMat, sxs + b * 0.23, 0.74, seatZ - 0.23, -0.2);
    if (!theme.plush) box(0.08, 0.5, 0.012, accent, sxs, 0.78, seatZ - 0.212, -0.2);
    box(theme.plush ? 0.30 : 0.25, 0.15, 0.11, seatMat, sxs, 1.16, seatZ - 0.37, -0.12);
  }
  // header, roof liner sloping down to the rear screen, rear bulkhead with parcel shelf
  box(W * 1.46, 0.026, 0.10, headlinerMat, 0, roof + 0.015, zT - 0.02);
  box(W * 1.46, 0.02, 1.2, headlinerMat, 0, roof + 0.005, zT - 0.62, -0.05);
  box(W * 2, 0.75, 0.04, black, 0, floorY + 0.4, -0.95);
  box(W * 2, 0.02, 0.5, fasciaMat, 0, belt + 0.02, -1.18, -0.08);
  // rear-view mirror on its stalk
  box(0.18, 0.042, 0.014, black, 0, roof - 0.042, zT + 0.05, 0.08);
  strut(v(0, roof + 0.01, zT + 0.06), v(0, roof - 0.035, zT + 0.05), 0.012, 0.012, black);
  for (const [mat, geos] of bins) {
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    const m = new THREE.Mesh(merged, mat);
    m.receiveShadow = true;
    group.add(m);
  }

  // steering wheel: wood-grain + slotted alloy for classic, satin brass + dark leather for luxury, racing stripe for motorsport/digital
  const wheelPos = v(dx, 0.82, 0.13);
  const column = new THREE.Group();
  column.position.copy(wheelPos);
  column.rotation.x = -0.38;
  group.add(column);
  const sw = new THREE.Group();
  column.add(sw);
  const R = theme.style === 'classic' ? 0.185 : 0.175;
  const swRimMat = std(theme.wheelRim, theme.style === 'classic' ? 0.25 : 0.72, theme.style === 'classic' ? 0.08 : 0.05);
  const swSpokeMat = std(theme.wheelSpoke, 0.28, theme.style === 'motorsport' ? 0.35 : 0.88);
  const rim = new THREE.TorusGeometry(R, theme.style === 'classic' ? 0.014 : 0.017, 10, 40);
  sw.add(new THREE.Mesh(rim, swRimMat));
  const spokeGeos: THREE.BufferGeometry[] = [];
  for (const a of [Math.PI * 0.5 + Math.PI, Math.PI * 0.5 + Math.PI * 0.62, Math.PI * 0.5 - Math.PI * 0.62 + Math.PI * 2]) {
    const sp = new THREE.BoxGeometry(R * 0.95, theme.style === 'classic' ? 0.024 : 0.032, 0.012);
    sp.translate(R * 0.48, 0, 0);
    sp.rotateZ(a);
    spokeGeos.push(sp.index ? sp.toNonIndexed() : sp);
  }
  const boss = new THREE.CylinderGeometry(0.055, 0.06, 0.048, 18); boss.rotateX(Math.PI / 2);
  sw.add(new THREE.Mesh(mergeGeometries(spokeGeos, false)!, swSpokeMat));
  sw.add(new THREE.Mesh(boss, theme.style === 'classic' ? metalMat : seatMat));
  // Emblem ring on the wheel horn boss
  const hubRing = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0035, 8, 24), metalMat);
  hubRing.position.z = -0.025;
  sw.add(hubRing);
  // Paddle shifters on digital / luxury / motorsport wheels
  if (theme.style !== 'classic') {
    for (const sx of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.072, 0.006), metalMat);
      pad.position.set(sx * 0.088, 0.01, 0.028);
      pad.rotation.z = sx * -0.14;
      sw.add(pad);
    }
  }
  // Twin column stalks (turn signal + wipers)
  for (const sx of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.11, 8), black);
    stalk.rotation.z = sx * (Math.PI / 2 - 0.12);
    stalk.position.set(sx * 0.095, -0.006, 0.065);
    column.add(stalk);
  }
  if (theme.style !== 'classic') {
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.036, 0.022), accent);
    marker.position.set(0, R, 0);
    sw.add(marker);
  }
  const colMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.22, 10), black);
  colMesh.rotation.x = Math.PI / 2; colMesh.position.set(0, -0.022, 0.16);
  column.add(colMesh);

  // Live 3D Instrument Cluster (1024x320 CanvasTexture styled by theme: analog / luxury / MoTeC / digital!)
  const cluster = new THREE.Group();
  cluster.position.set(dx, dashTop - 0.048, 0.372);
  cluster.rotation.y = Math.PI;
  cluster.rotation.x = 0.34;
  group.add(cluster);
  const [cw, ch] = theme.clusterSize;
  let clusterCtx: CanvasRenderingContext2D | null = null;
  let clusterTex: THREE.CanvasTexture | null = null;
  let infoCtx: CanvasRenderingContext2D | null = null;
  let infoTex: THREE.CanvasTexture | null = null;
  const range = { redlineRpm: d.redlineRpm, maxRpm: d.maxRpm, maxMph: d.maxMph };
  let ambientHex = '#' + (theme.ambientDefault & 0xffffff).toString(16).padStart(6, '0');
  let lastDrawMs = 0;

  const fallbackSnap = (rpm: number, speedMps: number, gear: number, throttle: number, brake: number): InfotainmentSnapshot => ({
    tab: 'nav',
    ambientHex,
    nav: { routeName: 'Ironport Circuit', routePts: [], playerX: 0, playerZ: 0, playerYaw: 0, rivals: [] },
    media: {
      source: 'soundtrack', playing: false, title: 'Plajah Music', artist: 'Chora Collective',
      subtitle: 'Press [I] for Touchscreen', progress01: 0, durationSec: 0, currentSec: 0,
      musicVol: 1, engineVol: 0.75, stationName: 'Plajah FM', stationIdx: 0, stationCount: 1,
      trackIdx: 0, trackCount: 1, radioHostOn: true, accentHex: ambientHex,
    },
    car: {
      carName: d.carId ?? 'Apex GT', rpm, redlineRpm: range.redlineRpm, maxRpm: range.maxRpm,
      speedMph: Math.abs(speedMps) * 2.23694, maxMph: range.maxMph, gear, throttle, brake,
      hp: 0, drivetrain: '', isEv: false, headlightsOn: false,
    },
  });

  if (typeof document !== 'undefined') {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 320;
    clusterCtx = cv.getContext('2d');
    if (clusterCtx) {
      clusterTex = new THREE.CanvasTexture(cv); clusterTex.colorSpace = THREE.SRGBColorSpace; clusterTex.anisotropy = 4;
      drawClusterCanvas(clusterCtx, 1024, 320, theme, fallbackSnap(900, 0, 1, 0, 0));
      cluster.add(new THREE.Mesh(
        new THREE.PlaneGeometry(cw, ch),
        new THREE.MeshStandardMaterial({ map: clusterTex, emissiveMap: clusterTex, emissive: 0xffffff, emissiveIntensity: 0.92, roughness: 0.22, metalness: 0.05 }),
      ));
    }
    // Live 3D Center Infotainment Touchscreen (768x480 CanvasTexture: Nav map · Plajah Music · Media · Car!)
    const ic = document.createElement('canvas'); ic.width = 768; ic.height = 480;
    infoCtx = ic.getContext('2d');
    if (infoCtx) {
      infoTex = new THREE.CanvasTexture(ic); infoTex.colorSpace = THREE.SRGBColorSpace; infoTex.anisotropy = 4;
      drawInfotainmentCanvas(infoCtx, 768, 480, theme, fallbackSnap(900, 0, 1, 0, 0));
      const scrMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(scrW, scrH),
        new THREE.MeshStandardMaterial({ map: infoTex, emissiveMap: infoTex, emissive: 0xffffff, emissiveIntensity: 0.95, roughness: 0.16, metalness: 0.06 }),
      );
      scrMesh.name = 'kit-infotainment-screen';
      scrMesh.position.set(0, scrY, scrZ - 0.004);
      scrMesh.rotation.y = Math.PI;
      scrMesh.rotation.x = 0.24;
      group.add(scrMesh);
    }
  }

  const ratio = 14;
  let rpmShown = 0, mphShown = 0;
  const setAmbientHex = (hex: string): void => {
    ambientHex = hex;
    ambientLedMat.color.set(hex);
    ambientLedMat.emissive.set(hex);
  };
  return {
    group,
    theme,
    dims: d,
    ratio,
    setAmbientHex,
    configure(o) {
      const next = { ...range, ...o };
      if (next.maxRpm < next.redlineRpm) next.maxRpm = Math.ceil((next.redlineRpm + 500) / 1000) * 1000;
      Object.assign(range, next);
    },
    steeringWheel: sw,
    update({ steer, rpm, speedMps, gear, throttle = 0, brake = 0, info }) {
      sw.rotation.z = -Math.max(-2.6, Math.min(2.6, steer * ratio));
      rpmShown += (rpm - rpmShown) * 0.35;
      const mph = Math.abs(speedMps) * 2.23694;
      mphShown += (mph - mphShown) * 0.35;
      const now = performance.now();
      if (now - lastDrawMs < 75) return; // ~13 Hz live cockpit redraw: silky smooth, negligible CPU/GPU cost!
      lastDrawMs = now;
      const snap = info ? {
        ...info,
        car: { ...info.car, rpm: rpmShown, speedMph: mphShown, gear, throttle, brake },
      } : fallbackSnap(rpmShown, mphShown / 2.23694, gear, throttle, brake);
      if (clusterCtx && clusterTex) {
        drawClusterCanvas(clusterCtx, 1024, 320, theme, snap);
        clusterTex.needsUpdate = true;
      }
      if (infoCtx && infoTex) {
        drawInfotainmentCanvas(infoCtx, 768, 480, theme, snap);
        infoTex.needsUpdate = true;
      }
    },
  };
}

// ---------------------------------------------------------------- attaching the kit to a car

export interface CarKit {
  suspension: LiveSuspension;
  damage: DamageModel;
  cockpit: Cockpit | null;
  /** the zone boxes (car frame) */
  zones: Record<DamageZone, THREE.Box3>;
  /** the body meshes the kit dents (the derby's crush folds them too) */
  bodyMeshes: THREE.Mesh[];
  /** the wheel positions the kit was built for (car frame) */
  wheels: KitWheels;
}

export interface KitOptions {
  wheels: KitWheels;
  /** body meshes to dent (every LOD level and opening panel) */
  bodyMeshes: THREE.Mesh[];
  accent: number;
  /** belt line height (window sill), from the door cut spec when there is one */
  belt?: number;
  /** per-car overrides of the measured interior (spec.json "kit") */
  cockpit?: Partial<CockpitDims> | false;
  carId?: string;
  archetype?: string;
}

/**
 * Build the kit onto a car group `g` (car frame). Interior dimensions are read off the shell's own bounds; a spec can
 * override them. The cockpit starts hidden: the game shows it in the Driver view only.
 */
export function attachCarKit(g: THREE.Group, o: KitOptions): CarKit {
  const bb = new THREE.Box3();
  for (const m of o.bodyMeshes) { m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld.clone().premultiply(new THREE.Matrix4().copy(g.matrixWorld).invert()))); }
  if (bb.isEmpty()) bb.set(v(-0.95, 0, -2.35), v(0.95, 1.35, 2.35));
  const halfW = Math.max(Math.abs(bb.min.x), bb.max.x), halfL = Math.max(Math.abs(bb.min.z), bb.max.z), height = bb.max.y;
  const suspension = buildLiveSuspension(o.wheels);
  g.add(suspension.group);
  const damage = createDamage(g, o.bodyMeshes, { halfW, halfL, height });
  let cockpit: Cockpit | null = null;
  if (o.cockpit !== false) {
    const belt = o.belt ?? height * 0.71;
    cockpit = buildCockpit({
      halfW: Math.min(0.78, halfW * 0.78),
      belt,
      roof: height - 0.06,
      // the screen runs from just behind the front wheels' tops to roughly over the B-post; a coupe's sits back
      screenBaseZ: Math.min(halfL * 0.33, o.wheels.frontZ - 0.65),
      screenTopZ: Math.min(halfL * 0.05, o.wheels.frontZ - 1.35),
      driverX: 0.4,
      accent: o.accent,
      redlineRpm: 7500, maxRpm: 9000, maxMph: 220,
      carId: o.carId,
      archetype: o.archetype,
      ...(o.cockpit ?? {}),
    });
    cockpit.group.visible = false;
    g.add(cockpit.group);
  }
  const zones = zoneBoxes(halfW, halfL, height);
  if (typeof location !== 'undefined' && location.search.includes('kitdebug')) {
    for (const b of Object.values(zones)) g.add(new THREE.Box3Helper(b, 0xff3bd0));
  }
  return { suspension, damage, cockpit, zones, bodyMeshes: o.bodyMeshes, wheels: o.wheels };
}

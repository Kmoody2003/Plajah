// playkit/physics/core/wasmHost.ts
//
// Host for `rust/plajah-physics` (`plajah_physics.wasm`, built with `node scripts/buildPhysicsWasm.mjs`).
// Follows the exact pattern of `playkit/mesh/meshWasm.ts`: plain C ABI, automatic fallback to
// `TsPhysicsWorld` when WASM isn't ready yet or fails, and synchronous init for Node/workers.

import { decodeContactEvents, type ContactEvent } from './contacts';
import { MAT_STONE, type PhysicsMaterialId } from './materials';
import {
  TsPhysicsWorld,
  type CoreBodyDesc,
  type CoreBodySnapshot,
  type CoreJointDesc,
  type CorePhysicsWorldLike,
  type CoreRaycastHit,
  type DebrisHandoff,
  type Vec3,
} from './solverTs';

const ABI_VERSION = 3;

export interface PhysicsExports {
  memory: WebAssembly.Memory;
  pp_abi_version(): number;
  pp_alloc(bytes: number): number;
  pp_free(ptr: number, bytes: number): void;
  pp_world_create(gx: number, gy: number, gz: number): number;
  pp_world_destroy(handle: number): void;
  pp_world_set_iterations(handle: number, iters: number): void;
  pp_world_set_debris_threshold(handle: number, maxMass: number): void;
  pp_add_body(
    handle: number, kind: number,
    px: number, py: number, pz: number,
    qx: number, qy: number, qz: number, qw: number,
    shapeKind: number, ex: number, ey: number, ez: number,
    mass: number, materialId: number, frictionOverride: number, restitutionOverride: number,
    linDamping: number, ccd: number,
  ): number;
  pp_add_trimesh(
    handle: number, posPtr: number, posLen: number, idxPtr: number, idxLen: number,
    materialId: number, frictionOverride: number,
  ): number;
  pp_remove_body(handle: number, bodyId: number): number;
  pp_apply_impulse(handle: number, bodyId: number, ix: number, iy: number, iz: number): void;
  pp_set_velocity(handle: number, bodyId: number, vx: number, vy: number, vz: number, wx: number, wy: number, wz: number): void;
  pp_set_ground_anchor(handle: number, bodyId: number, anchored: number): void;
  pp_set_structurally_held(handle: number, bodyId: number, held: number): void;
  pp_add_bond(handle: number, bodyA: number, bodyB: number, area: number, strengthScale: number): number;
  pp_apply_damage_impulse(handle: number, cx: number, cy: number, cz: number, radius: number, impulse: number): number;
  pp_intact_bond_count(handle: number): number;
  pp_add_joint(
    handle: number, kind: number, bodyA: number, bodyB: number,
    restLen: number, stiffness: number, damping: number, minAngle: number, maxAngle: number,
  ): number;
  pp_step(handle: number, dt: number): void;
  pp_step_n(handle: number, dt: number, steps: number): void;
  pp_body_count(handle: number): number;
  pp_awake_count(handle: number): number;
  pp_state_hash(handle: number): number;
  pp_read_transforms(handle: number, outPtr: number, maxBodies: number): number;
  pp_read_body_state(handle: number, bodyId: number, outPtr: number): number;
  pp_raycast(
    handle: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
    maxDist: number, outPtr: number,
  ): number;
  pp_raycast_batch(handle: number, raysPtr: number, count: number, lastHitOut: number): number;
  pp_contact_event_count(handle: number): number;
  pp_contact_events_ptr(handle: number): number;
  pp_debris_handoff_count(handle: number): number;
  pp_debris_handoffs_ptr(handle: number): number;
  pp_apply_water_buoyancy(
    handle: number, bodyId: number, waterY: number,
    fx: number, fy: number, fz: number, nx: number, ny: number, nz: number, dt: number,
  ): number;
  pp_cloth_create(
    cols: number, rows: number, wrapU: number, pointsPtr: number, pinsPtr: number, maxDistPtr: number,
    drive: number, stretch: number, bend: number, damping: number, radius: number,
  ): number;
  pp_cloth_destroy(handle: number): void;
  pp_cloth_set_wind(handle: number, wx: number, wy: number, wz: number): void;
  pp_cloth_set_lod_distances(handle: number, fullDist: number, reducedDist: number): void;
  pp_cloth_update_lod(handle: number, cx: number, cy: number, cz: number): number;
  pp_cloth_set_lod(handle: number, lod: number): void;
  pp_cloth_set_anchors(handle: number, anchorsPtr: number, len: number): void;
  pp_cloth_set_capsules(handle: number, capsPtr: number, count: number): void;
  pp_cloth_step(handle: number, dt: number): void;
  pp_cloth_read_positions(handle: number, outPtr: number, maxFloats: number): number;
  pp_flesh_create(): number;
  pp_flesh_destroy(handle: number): void;
  pp_flesh_add_region(handle: number, hz: number, zeta: number, maxSwing: number, amount: number): number;
  pp_flesh_inject_shockwave(handle: number, regionIdx: number, ix: number, iy: number, iz: number): void;
  pp_flesh_update_lod(handle: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): number;
  pp_flesh_step(handle: number, dt: number, bonesPtr: number, count: number): void;
  pp_flesh_read_displacements(handle: number, outPtr: number, maxRegions: number): number;
  pp_hair_create(strands: number, segs: number, restPtr: number, stiffness: number, damping: number, radius: number): number;
  pp_hair_destroy(handle: number): void;
  pp_hair_set_wind(handle: number, wx: number, wy: number, wz: number): void;
  pp_hair_update_lod(handle: number, hx: number, hy: number, hz: number, cx: number, cy: number, cz: number): number;
  pp_hair_set_capsules(handle: number, capsPtr: number, count: number): void;
  pp_hair_step(handle: number, dt: number, hx: number, hy: number, hz: number, qx: number, qy: number, qz: number, qw: number): void;
  pp_hair_read_positions(handle: number, outPtr: number, maxFloats: number): number;
  // Step 4: Sheet-metal crush & 4-wheel Pacejka vehicle dynamics
  pp_campbell_crush(energyJ: number, widthM: number, zone: number, materialId: number): number;
  pp_campbell_energy(depthM: number, widthM: number, zone: number, materialId: number): number;
  pp_crush_plane(
    posPtr: number, floatLen: number,
    px: number, py: number, pz: number,
    dx: number, dy: number, dz: number,
    depth: number, radius: number, buckle: number, outer: number,
  ): number;
  pp_vehicle_create(
    paramsPtr: number, ratiosPtr: number, ratiosLen: number, curvePtr: number, curveLen: number,
  ): number;
  pp_vehicle_destroy(handle: number): void;
  pp_vehicle_set_pose(
    handle: number, x: number, y: number, z: number, yaw: number, vx: number, vz: number, yawRate: number,
  ): void;
  pp_vehicle_step(
    handle: number, dt: number, throttle: number, brake: number, steer: number,
    handbrake: number, absOn: number, tcsOn: number, surfGrip: number,
    g0: number, g1: number, g2: number, g3: number,
  ): void;
  pp_vehicle_read_state(handle: number, outPtr: number): number;
  pp_vehicle_read_wheels(handle: number, outPtr: number): number;
}

let wasmMod: PhysicsExports | null = null;
let failed = false;

function adopt(instance: WebAssembly.Instance): void {
  const e = instance.exports as unknown as PhysicsExports;
  if (e.pp_abi_version() !== ABI_VERSION) {
    failed = true;
    console.warn('[plajah-physics] ABI mismatch, using TypeScript fallback');
    return;
  }
  wasmMod = e;
}

/** Synchronous load from raw bytes (Node tests, workers, embedded bundles). */
export function initPhysicsWasmSync(bytes: BufferSource): boolean {
  try {
    adopt(new WebAssembly.Instance(new WebAssembly.Module(bytes), {}));
  } catch (e) {
    failed = true;
    console.warn('[plajah-physics]', e);
  }
  return wasmMod !== null;
}

/** Resolves true once the Rust WASM physics core is live in browsers. */
export const physicsWasmReady: Promise<boolean> = (async () => {
  if (typeof fetch !== 'function' || typeof location === 'undefined' || /^(file|node):/.test(import.meta.url)) {
    return false;
  }
  try {
    const url = new URL('./plajah_physics.wasm', import.meta.url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`plajah_physics.wasm ${res.status}`);
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
    if (!wasmMod) adopt(instance);
  } catch (e) {
    failed = true;
    console.warn('[plajah-physics] using TypeScript fallback:', e);
  }
  return wasmMod !== null;
})();

export function physicsWasmLive(): boolean {
  return wasmMod !== null && !failed;
}

export function getPhysicsWasmExports(): PhysicsExports | null {
  return wasmMod;
}

export class WasmPhysicsWorld implements CorePhysicsWorldLike {
  readonly backend = 'wasm' as const;
  private readonly e: PhysicsExports;
  private readonly handle: number;
  private readonly stateScratchPtr: number;
  private readonly rayScratchPtr: number;
  private xformScratchPtr = 0;
  private xformScratchBytes = 0;
  private disposed = false;

  constructor(gravity: Vec3 = [0, -9.81, 0]) {
    if (!wasmMod) throw new Error('plajah-physics WASM module is not initialized');
    this.e = wasmMod;
    this.handle = this.e.pp_world_create(gravity[0], gravity[1], gravity[2]);
    this.stateScratchPtr = this.e.pp_alloc(16 * 4);
    this.rayScratchPtr = this.e.pp_alloc(40);
  }

  setSolverIterations(iters: number): void {
    this.e.pp_world_set_iterations(this.handle, iters);
  }

  setDebrisMassThreshold(maxMass: number): void {
    this.e.pp_world_set_debris_threshold(this.handle, maxMass);
  }

  addBody(desc: CoreBodyDesc): number {
    const kind = desc.kind === 'dynamic' ? 1 : desc.kind === 'kinematic' ? 2 : 0;
    const rot = desc.rotation ?? [0, 0, 0, 1];
    let shapeKind = 0, ex = 0.5, ey = 0.5, ez = 0.5;
    if (desc.shape.kind === 'box') {
      shapeKind = 0; ex = desc.shape.halfExtents[0]; ey = desc.shape.halfExtents[1]; ez = desc.shape.halfExtents[2];
    } else if (desc.shape.kind === 'sphere') {
      shapeKind = 1; ex = desc.shape.radius; ey = desc.shape.radius; ez = desc.shape.radius;
    } else {
      shapeKind = 2; ex = desc.shape.radius; ey = desc.shape.halfHeight; ez = desc.shape.radius;
    }
    return this.e.pp_add_body(
      this.handle, kind,
      desc.position[0], desc.position[1], desc.position[2],
      rot[0], rot[1], rot[2], rot[3],
      shapeKind, ex, ey, ez,
      desc.mass ?? 0,
      desc.materialId ?? MAT_STONE,
      desc.friction ?? -1,
      desc.restitution ?? -1,
      desc.linearDamping ?? 0.02,
      desc.ccd ? 1 : 0,
    );
  }

  addTrimesh(positions: Float32Array, indices: Uint32Array, materialId: PhysicsMaterialId = MAT_STONE, frictionOverride = -1): number {
    const pb = positions.byteLength, ib = indices.byteLength;
    const pp = this.e.pp_alloc(pb);
    const ip = this.e.pp_alloc(ib);
    try {
      new Float32Array(this.e.memory.buffer, pp, positions.length).set(positions);
      new Uint32Array(this.e.memory.buffer, ip, indices.length).set(indices);
      return this.e.pp_add_trimesh(this.handle, pp, positions.length, ip, indices.length, materialId, frictionOverride);
    } finally {
      this.e.pp_free(pp, pb);
      this.e.pp_free(ip, ib);
    }
  }

  removeBody(bodyId: number): boolean {
    return this.e.pp_remove_body(this.handle, bodyId) !== 0;
  }

  applyImpulse(bodyId: number, impulse: Vec3): void {
    this.e.pp_apply_impulse(this.handle, bodyId, impulse[0], impulse[1], impulse[2]);
  }

  setVelocity(bodyId: number, vel: Vec3, angVel: Vec3 = [0, 0, 0]): void {
    this.e.pp_set_velocity(this.handle, bodyId, vel[0], vel[1], vel[2], angVel[0], angVel[1], angVel[2]);
  }

  setGroundAnchor(bodyId: number, anchored: boolean): void {
    this.e.pp_set_ground_anchor(this.handle, bodyId, anchored ? 1 : 0);
  }

  setStructurallyHeld(bodyId: number, held: boolean): void {
    this.e.pp_set_structurally_held(this.handle, bodyId, held ? 1 : 0);
  }

  addBond(bodyA: number, bodyB: number, area = 1, strengthScale = 1): number {
    return this.e.pp_add_bond(this.handle, bodyA, bodyB, area, strengthScale);
  }

  applyDamageImpulse(center: Vec3, radius: number, impulse: number): number {
    return this.e.pp_apply_damage_impulse(this.handle, center[0], center[1], center[2], radius, impulse);
  }

  intactBondCount(): number {
    return this.e.pp_intact_bond_count(this.handle);
  }

  addJoint(desc: CoreJointDesc): number {
    const k = desc.kind === 'spring' ? 1 : desc.kind === 'hinge' ? 2 : desc.kind === 'fixed' ? 3 : 0;
    return this.e.pp_add_joint(
      this.handle, k, desc.bodyA, desc.bodyB,
      desc.restLength ?? 1, desc.stiffness ?? 60, desc.damping ?? 6,
      desc.minAngle ?? -Math.PI * 0.5, desc.maxAngle ?? Math.PI * 0.5,
    );
  }

  step(dt: number): void {
    this.e.pp_step(this.handle, dt);
  }

  stepN(dt: number, steps: number): void {
    this.e.pp_step_n(this.handle, dt, steps);
  }

  bodyCount(): number {
    return this.e.pp_body_count(this.handle);
  }

  awakeCount(): number {
    return this.e.pp_awake_count(this.handle);
  }

  stateHash(): number {
    return this.e.pp_state_hash(this.handle);
  }

  readBodyState(bodyId: number): CoreBodySnapshot | null {
    const ok = this.e.pp_read_body_state(this.handle, bodyId, this.stateScratchPtr);
    if (!ok) return null;
    const f = new Float32Array(this.e.memory.buffer, this.stateScratchPtr, 16);
    return {
      pos: [f[0], f[1], f[2]],
      rot: [f[3], f[4], f[5], f[6]],
      vel: [f[7], f[8], f[9]],
      angVel: [f[10], f[11], f[12]],
      sleeping: f[13] > 0.5,
      onGround: f[14] > 0.5,
      structurallyHeld: f[15] > 1.5,
    };
  }

  readTransforms(out: Float32Array): number {
    const maxBodies = (out.length / 8) | 0;
    const needed = maxBodies * 8 * 4;
    if (needed > this.xformScratchBytes) {
      if (this.xformScratchPtr) this.e.pp_free(this.xformScratchPtr, this.xformScratchBytes);
      this.xformScratchBytes = needed;
      this.xformScratchPtr = this.e.pp_alloc(needed);
    }
    const n = this.e.pp_read_transforms(this.handle, this.xformScratchPtr, maxBodies);
    out.set(new Float32Array(this.e.memory.buffer, this.xformScratchPtr, n * 8));
    return n;
  }

  getContactEvents(): ContactEvent[] {
    const count = this.e.pp_contact_event_count(this.handle);
    if (count === 0) return [];
    const ptr = this.e.pp_contact_events_ptr(this.handle);
    return decodeContactEvents(this.e.memory.buffer, ptr, count);
  }

  getDebrisHandoffs(): DebrisHandoff[] {
    const count = this.e.pp_debris_handoff_count(this.handle);
    if (count === 0) return [];
    const ptr = this.e.pp_debris_handoffs_ptr(this.handle);
    const out: DebrisHandoff[] = new Array(count);
    const u32 = new Uint32Array(this.e.memory.buffer, ptr, count * 14);
    const u16 = new Uint16Array(this.e.memory.buffer, ptr, count * 28);
    const f32 = new Float32Array(this.e.memory.buffer, ptr, count * 14);
    for (let i = 0; i < count; i++) {
      const w = i * 14;
      const h = i * 28;
      out[i] = {
        bodyId: u32[w],
        materialId: u16[h + 2],
        pos: [f32[w + 2], f32[w + 3], f32[w + 4]],
        vel: [f32[w + 5], f32[w + 6], f32[w + 7]],
        angVel: [f32[w + 8], f32[w + 9], f32[w + 10]],
        halfExtents: [f32[w + 11], f32[w + 12], f32[w + 13]],
      };
    }
    return out;
  }

  raycast(origin: Vec3, dir: Vec3, maxDist: number): CoreRaycastHit | null {
    const hit = this.e.pp_raycast(
      this.handle, origin[0], origin[1], origin[2], dir[0], dir[1], dir[2], maxDist, this.rayScratchPtr,
    );
    if (!hit) return null;
    const u32 = new Uint32Array(this.e.memory.buffer, this.rayScratchPtr, 10);
    const u16 = new Uint16Array(this.e.memory.buffer, this.rayScratchPtr, 20);
    const f32 = new Float32Array(this.e.memory.buffer, this.rayScratchPtr, 10);
    return {
      bodyId: u32[1],
      materialId: u16[4],
      distance: f32[3],
      point: [f32[4], f32[5], f32[6]],
      normal: [f32[7], f32[8], f32[9]],
    };
  }

  /** Fast zero-JS-overhead batch raycast for benchmarks & acoustics. */
  raycastBatch(raysFlat: Float32Array): { hits: number; last: CoreRaycastHit | null } {
    const count = (raysFlat.length / 7) | 0;
    const bytes = raysFlat.byteLength;
    const ptr = this.e.pp_alloc(bytes);
    try {
      new Float32Array(this.e.memory.buffer, ptr, raysFlat.length).set(raysFlat);
      const hits = this.e.pp_raycast_batch(this.handle, ptr, count, this.rayScratchPtr);
      if (hits === 0) return { hits: 0, last: null };
      const u32 = new Uint32Array(this.e.memory.buffer, this.rayScratchPtr, 10);
      const u16 = new Uint16Array(this.e.memory.buffer, this.rayScratchPtr, 20);
      const f32 = new Float32Array(this.e.memory.buffer, this.rayScratchPtr, 10);
      return {
        hits,
        last: {
          bodyId: u32[1],
          materialId: u16[4],
          distance: f32[3],
          point: [f32[4], f32[5], f32[6]],
          normal: [f32[7], f32[8], f32[9]],
        },
      };
    } finally {
      this.e.pp_free(ptr, bytes);
    }
  }

  applyWaterBuoyancy(bodyId: number, waterY: number, waveFlow: Vec3, waveNormal: Vec3, dt: number): number {
    return this.e.pp_apply_water_buoyancy(
      this.handle, bodyId, waterY,
      waveFlow[0], waveFlow[1], waveFlow[2],
      waveNormal[0], waveNormal[1], waveNormal[2],
      dt,
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.e.pp_free(this.stateScratchPtr, 16 * 4);
    this.e.pp_free(this.rayScratchPtr, 40);
    if (this.xformScratchPtr) this.e.pp_free(this.xformScratchPtr, this.xformScratchBytes);
    this.e.pp_world_destroy(this.handle);
  }
}

/** Create the Plajah Physics Core world (WASM SIMD when live, deterministic TS fallback otherwise). */
export function createCorePhysicsWorld(opts?: {
  gravity?: Vec3;
  forceBackend?: 'wasm' | 'ts';
}): CorePhysicsWorldLike {
  const gravity = opts?.gravity ?? [0, -9.81, 0];
  if (opts?.forceBackend === 'ts') return new TsPhysicsWorld(gravity);
  if (opts?.forceBackend === 'wasm') return new WasmPhysicsWorld(gravity);
  return physicsWasmLive() ? new WasmPhysicsWorld(gravity) : new TsPhysicsWorld(gravity);
}

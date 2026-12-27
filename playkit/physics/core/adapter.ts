// playkit/physics/core/adapter.ts
//
// `PhysicsBackendAdapter` implementation joining `rust/plajah-physics` (and its TS fallback)
// to `PlajahPhysicsWorld` in `playkit/physics/runtime.ts`. No game-specific names live here.

import type {
  JointSpec,
  PhysicsBackendAdapter,
  RaycastHit,
  RigidBodySpec,
  Vec3,
} from '../runtime';
import type { ContactEvent } from './contacts';
import { getMaterialRecord, resolveMaterialId } from './materials';
import type { CorePhysicsWorldLike, DebrisHandoff, Quat } from './solverTs';
import { createCorePhysicsWorld } from './wasmHost';

export class PlajahCorePhysicsAdapter implements PhysicsBackendAdapter {
  readonly name: string;
  readonly core: CorePhysicsWorldLike;

  private stringToHandle = new Map<string, number>();
  private handleToString = new Map<number, { bodyId: string; surfaceTag: string }>();

  constructor(opts?: { gravity?: Vec3; forceBackend?: 'wasm' | 'ts' }) {
    this.core = createCorePhysicsWorld(opts);
    this.name = this.core.backend === 'wasm' ? 'plajah-physics-wasm' : 'plajah-physics-ts';
  }

  addBody(spec: RigidBodySpec): void {
    if (this.stringToHandle.has(spec.id)) this.removeBody(spec.id);
    const matId = resolveMaterialId(spec.surfaceTag);
    const yaw = spec.rotationYaw ?? 0;
    const half = yaw * 0.5;
    const handle = this.core.addBody({
      kind: spec.kind,
      position: spec.position,
      rotation: [0, Math.sin(half), 0, Math.cos(half)],
      shape: spec.shape,
      mass: spec.mass,
      materialId: matId,
      friction: spec.friction,
      restitution: spec.restitution,
      linearDamping: spec.linearDamping,
      ccd: spec.ccd,
    });
    this.stringToHandle.set(spec.id, handle);
    this.handleToString.set(handle, { bodyId: spec.id, surfaceTag: spec.surfaceTag ?? getMaterialRecord(matId).key });
  }

  addTrimesh(id: string, positions: Float32Array, indices: Uint32Array, surfaceTag = 'stone'): void {
    if (this.stringToHandle.has(id)) this.removeBody(id);
    const matId = resolveMaterialId(surfaceTag);
    const handle = this.core.addTrimesh(positions, indices, matId);
    this.stringToHandle.set(id, handle);
    this.handleToString.set(handle, { bodyId: id, surfaceTag });
  }

  addJoint(spec: JointSpec): boolean {
    const a = this.stringToHandle.get(spec.bodyA);
    const b = this.stringToHandle.get(spec.bodyB);
    if (a === undefined || b === undefined) return false;
    this.core.addJoint({
      kind: spec.kind,
      bodyA: a,
      bodyB: b,
      restLength: spec.restLength,
      stiffness: spec.stiffness,
      damping: spec.damping,
      minAngle: spec.minAngle,
      maxAngle: spec.maxAngle,
    });
    return true;
  }

  addBond(bodyAId: string, bodyBId: string, area = 1, strengthScale = 1): number {
    const a = this.stringToHandle.get(bodyAId);
    const b = this.stringToHandle.get(bodyBId);
    if (a === undefined || b === undefined) return 0;
    return this.core.addBond(a, b, area, strengthScale);
  }

  setGroundAnchor(id: string, anchored: boolean): void {
    const h = this.stringToHandle.get(id);
    if (h !== undefined) this.core.setGroundAnchor(h, anchored);
  }

  setStructurallyHeld(id: string, held: boolean): void {
    const h = this.stringToHandle.get(id);
    if (h !== undefined) this.core.setStructurallyHeld(h, held);
  }

  removeBody(id: string): void {
    const h = this.stringToHandle.get(id);
    if (h === undefined) return;
    this.core.removeBody(h);
    this.stringToHandle.delete(id);
    this.handleToString.delete(h);
  }

  step(dt: number): void {
    this.core.step(dt);
  }

  getBodyPosition(id: string): Vec3 | null {
    const h = this.stringToHandle.get(id);
    if (h === undefined) return null;
    const s = this.core.readBodyState(h);
    return s ? s.pos : null;
  }

  getBodyRotation(id: string): Quat | null {
    const h = this.stringToHandle.get(id);
    if (h === undefined) return null;
    const s = this.core.readBodyState(h);
    return s ? s.rot : null;
  }

  applyImpulse(id: string, impulse: Vec3): void {
    const h = this.stringToHandle.get(id);
    if (h !== undefined) this.core.applyImpulse(h, impulse);
  }

  raycast(origin: Vec3, dir: Vec3, maxDist: number): RaycastHit | null {
    const hit = this.core.raycast(origin, dir, maxDist);
    if (!hit) return null;
    const meta = this.handleToString.get(hit.bodyId) ?? {
      bodyId: `body_${hit.bodyId}`,
      surfaceTag: getMaterialRecord(hit.materialId).key,
    };
    return {
      bodyId: meta.bodyId,
      distance: hit.distance,
      point: hit.point,
      normal: hit.normal,
      surfaceTag: meta.surfaceTag,
    };
  }

  getContactEvents(): ContactEvent[] {
    return this.core.getContactEvents();
  }

  getDebrisHandoffs(): DebrisHandoff[] {
    return this.core.getDebrisHandoffs();
  }

  getHandle(id: string): number | undefined {
    return this.stringToHandle.get(id);
  }

  dispose(): void {
    this.stringToHandle.clear();
    this.handleToString.clear();
    this.core.dispose();
  }
}

export function createPlajahCorePhysicsAdapter(opts?: {
  gravity?: Vec3;
  forceBackend?: 'wasm' | 'ts';
}): PlajahCorePhysicsAdapter {
  return new PlajahCorePhysicsAdapter(opts);
}

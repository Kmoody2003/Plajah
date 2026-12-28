// playkit/render/destructionInstancing.ts
//
// Step 2 Instanced Destruction Renderer: groups fractured physics bodies by `PhysicsMaterialId`
// into one `THREE.InstancedMesh` per material so collapsing walls and multi-story buildings never
// add a draw call per detached piece.
//
// Reads the flat packed `[x, y, z, qx, qy, qz, qw, sleepFlag]` buffer directly from
// `CorePhysicsWorldLike.readTransforms()` in one zero-allocation pass per frame, hides pieces
// handed off to GPU debris, and skips matrix uploads on batches whose pieces are all asleep.

import * as THREE from 'three';
import { getMaterialRecord, type PhysicsMaterialId } from '../physics/core/materials';
import type { CorePhysicsWorldLike, Vec3 } from '../physics/core/solverTs';

export interface DestructionPieceEntry {
  bodyId: number;
  materialId: PhysicsMaterialId;
  halfExtents: Vec3;
  baseColorHex: number;
  slotIndex: number;
  removed: boolean;
}

export interface DestructionBatchStats {
  /** Number of Three.js InstancedMeshes (= draw calls regardless of how many pieces detach). */
  drawCalls: number;
  materialBatches: number;
  totalPieces: number;
  activePieces: number;
  sleepingPieces: number;
  hiddenPieces: number;
  batchesUploadedLastSync: number;
}

interface MaterialBatch {
  materialId: PhysicsMaterialId;
  mesh: THREE.InstancedMesh;
  capacity: number;
  count: number;
  entries: DestructionPieceEntry[];
  dirtyOnce: boolean;
}

/**
 * Instanced batch renderer for Plajah Physics Core destructible structures.
 * One `THREE.InstancedMesh` per unique `PhysicsMaterialId` — a 500-piece building collapse stays
 * at 3–4 draw calls (brick, concrete, steel, glass) from intact standing state through full rubble.
 */
export class DestructionInstanceBatcher {
  readonly group: THREE.Group;
  private readonly maxPerMaterial: number;
  private readonly unitBox: THREE.BoxGeometry;
  private readonly batches = new Map<PhysicsMaterialId, MaterialBatch>();
  private readonly byBodyId = new Map<number, DestructionPieceEntry>();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();
  private readonly zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  private transformScratch = new Float32Array(256 * 8);
  private lastStats: DestructionBatchStats = {
    drawCalls: 0,
    materialBatches: 0,
    totalPieces: 0,
    activePieces: 0,
    sleepingPieces: 0,
    hiddenPieces: 0,
    batchesUploadedLastSync: 0,
  };

  constructor(opts?: { maxPerMaterial?: number; name?: string }) {
    this.maxPerMaterial = Math.max(16, opts?.maxPerMaterial ?? 2048);
    this.group = new THREE.Group();
    this.group.name = opts?.name ?? 'DestructionInstanceBatcher';
    // Unit 2x2x2 cube so scaling by `halfExtents` reproduces exact box collider extents
    this.unitBox = new THREE.BoxGeometry(2, 2, 2);
  }

  private getOrCreateBatch(materialId: PhysicsMaterialId, materialFactory?: (matId: PhysicsMaterialId) => THREE.Material): MaterialBatch {
    let batch = this.batches.get(materialId);
    if (batch) return batch;

    const rec = getMaterialRecord(materialId);
    const mat = materialFactory
      ? materialFactory(materialId)
      : new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: rec.mechanics.failureMode === 'shatter' ? 0.12 : rec.mechanics.failureMode === 'bend' ? 0.35 : 0.85,
          metalness: rec.mechanics.failureMode === 'bend' ? 0.82 : 0.04,
          transparent: rec.mechanics.failureMode === 'shatter',
          opacity: rec.mechanics.failureMode === 'shatter' ? 0.45 : 1.0,
        });

    const mesh = new THREE.InstancedMesh(this.unitBox, mat, this.maxPerMaterial);
    mesh.name = `destruction-batch-${rec.key}`;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = rec.mechanics.failureMode !== 'shatter';
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Explicitly opt out of static-only shader sharing so dynamic rubble keeps accurate motion vectors
    mesh.userData.staticInstances = false;
    mesh.userData.physicsMaterialId = materialId;

    this.group.add(mesh);
    batch = {
      materialId,
      mesh,
      capacity: this.maxPerMaterial,
      count: 0,
      entries: [],
      dirtyOnce: true,
    };
    this.batches.set(materialId, batch);
    return batch;
  }

  /** Register a rigid-body piece into its material's single `InstancedMesh` draw batch. */
  registerPiece(
    bodyId: number,
    materialId: PhysicsMaterialId,
    halfExtents: Vec3,
    opts?: { colorHex?: number; materialFactory?: (matId: PhysicsMaterialId) => THREE.Material },
  ): DestructionPieceEntry {
    const existing = this.byBodyId.get(bodyId);
    if (existing) return existing;

    const batch = this.getOrCreateBatch(materialId, opts?.materialFactory);
    if (batch.count >= batch.capacity) {
      throw new Error(`DestructionInstanceBatcher capacity (${batch.capacity}) exceeded for material ${materialId}`);
    }
    const slotIndex = batch.count++;
    batch.mesh.count = batch.count;
    const rec = getMaterialRecord(materialId);
    const baseColorHex = opts?.colorHex ?? rec.particles.tintRgb;

    const entry: DestructionPieceEntry = {
      bodyId,
      materialId,
      halfExtents: [...halfExtents],
      baseColorHex,
      slotIndex,
      removed: false,
    };
    batch.entries.push(entry);
    batch.dirtyOnce = true;
    this.byBodyId.set(bodyId, entry);

    this.tmpColor.setHex(baseColorHex);
    batch.mesh.setColorAt(slotIndex, this.tmpColor);
    if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    return entry;
  }

  /** Darken / stress-tint a cracked piece without detaching it or adding a draw call. */
  applyCrackTint(bodyId: number, crackRatio: number): boolean {
    const entry = this.byBodyId.get(bodyId);
    if (!entry || entry.removed) return false;
    const batch = this.batches.get(entry.materialId);
    if (!batch) return false;
    const k = Math.max(0.35, 1 - Math.max(0, Math.min(1, crackRatio)) * 0.45);
    this.tmpColor.setHex(entry.baseColorHex).multiplyScalar(k);
    batch.mesh.setColorAt(entry.slotIndex, this.tmpColor);
    if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
    return true;
  }

  /** Hide a piece once it has been handed off to GPU particle debris (zero draw-call churn). */
  removePiece(bodyId: number): boolean {
    const entry = this.byBodyId.get(bodyId);
    if (!entry || entry.removed) return false;
    entry.removed = true;
    const batch = this.batches.get(entry.materialId);
    if (batch) {
      batch.mesh.setMatrixAt(entry.slotIndex, this.zeroMat);
      batch.mesh.instanceMatrix.needsUpdate = true;
      batch.dirtyOnce = true;
    }
    return true;
  }

  /**
   * Sync all registered pieces from `world` in a single flat `readTransforms` call.
   * Automatically hides pieces flagged dead/handed-off (`sleepFlag < 0`) and skips GPU upload for
   * batches where every visible piece is already asleep.
   */
  syncFromPhysicsWorld(world: CorePhysicsWorldLike): DestructionBatchStats {
    const bodyCount = world.bodyCount();
    const neededFloats = Math.max(8, bodyCount * 8);
    if (this.transformScratch.length < neededFloats) {
      this.transformScratch = new Float32Array(neededFloats);
    }
    const readCount = world.readTransforms(this.transformScratch);
    const xf = this.transformScratch;

    let activePieces = 0;
    let sleepingPieces = 0;
    let hiddenPieces = 0;
    let batchesUploaded = 0;

    for (const batch of this.batches.values()) {
      let batchChanged = batch.dirtyOnce;
      for (let i = 0; i < batch.entries.length; i++) {
        const e = batch.entries[i];
        if (e.removed || e.bodyId >= readCount) {
          hiddenPieces++;
          continue;
        }
        const o = e.bodyId * 8;
        const sleepFlag = xf[o + 7];
        if (sleepFlag < -0.5) {
          e.removed = true;
          batch.mesh.setMatrixAt(e.slotIndex, this.zeroMat);
          batchChanged = true;
          hiddenPieces++;
          continue;
        }
        const isSleeping = sleepFlag > 0.5;
        if (isSleeping) {
          sleepingPieces++;
          if (!batch.dirtyOnce) continue;
        } else {
          activePieces++;
          batchChanged = true;
        }
        this.tmpPos.set(xf[o], xf[o + 1], xf[o + 2]);
        this.tmpQuat.set(xf[o + 3], xf[o + 4], xf[o + 5], xf[o + 6]);
        this.tmpScale.set(e.halfExtents[0], e.halfExtents[1], e.halfExtents[2]);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        batch.mesh.setMatrixAt(e.slotIndex, this.tmpMat);
      }

      if (batchChanged) {
        batch.mesh.instanceMatrix.needsUpdate = true;
        batch.dirtyOnce = false;
        batchesUploaded++;
      }
    }

    this.lastStats = {
      drawCalls: this.batches.size,
      materialBatches: this.batches.size,
      totalPieces: this.byBodyId.size,
      activePieces,
      sleepingPieces,
      hiddenPieces,
      batchesUploadedLastSync: batchesUploaded,
    };
    return this.lastStats;
  }

  stats(): DestructionBatchStats {
    return { ...this.lastStats };
  }

  getMaterialBatch(materialId: PhysicsMaterialId): THREE.InstancedMesh | null {
    return this.batches.get(materialId)?.mesh ?? null;
  }

  dispose(): void {
    for (const batch of this.batches.values()) {
      const mat = batch.mesh.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
      batch.mesh.dispose();
      this.group.remove(batch.mesh);
    }
    this.batches.clear();
    this.byBodyId.clear();
    this.unitBox.dispose();
  }
}

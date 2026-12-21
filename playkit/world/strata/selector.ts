// playkit/world/strata/selector.ts
//
// Projected-pixel-error traversal with hysteresis, residency-gated parent
// fallback (zero holes while children stream), bounded LRU memory cache,
// and explicit GPU device-loss fallback.

import type {
  ClusterResidencyState,
  FrustumPlane,
  StrataBounds,
  StrataCluster,
  StrataManifest,
  StrataTraversalResult,
  StrataViewParams,
  Vec3,
} from './types';

/** Compute screen-space projected geometric error in pixels for a cluster. */
export function projectedErrorPx(
  cluster: StrataCluster,
  view: StrataViewParams,
): number {
  if (cluster.error <= 0) return 0;
  const s = cluster.bounds.sphere;
  const dx = view.cameraPos[0] - s[0];
  const dy = view.cameraPos[1] - s[1];
  const dz = view.cameraPos[2] - s[2];
  // Distance from camera to closest point on bounding sphere (clamped > 0).
  const dist = Math.max(0.01, Math.hypot(dx, dy, dz) - s[3]);
  const halfTan = Math.max(1e-4, Math.tan(Math.max(0.05, Math.min(Math.PI - 0.1, view.fovYRad)) * 0.5));
  const sseScale = view.viewportHeight / (2 * halfTan);
  return (cluster.error / dist) * sseScale;
}

/** Conservative sphere-vs-frustum test (inward normals). Returns true when fully outside. */
export function isOutsideFrustum(bounds: StrataBounds, planes?: readonly FrustumPlane[]): boolean {
  if (!planes || planes.length === 0) return false;
  const [cx, cy, cz, r] = bounds.sphere;
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i];
    if (p[0] * cx + p[1] * cy + p[2] * cz + p[3] < -r) return true;
  }
  return false;
}

/**
 * Hysteresis split decision for an internal cluster.
 * - `hysteresis = 1.15`: must exceed `threshold * 1.15` to split, must drop
 *   below `threshold / 1.15` to collapse — preventing frame-to-frame thrashing.
 */
export function shouldRefineCluster(
  cluster: StrataCluster,
  view: StrataViewParams,
  wasRefined: boolean,
): boolean {
  if (cluster.childCount === 0) return false;
  const h = Math.max(1.0, view.hysteresis ?? 1.15);
  const errPx = projectedErrorPx(cluster, view);
  const splitThreshold = wasRefined ? view.errorThresholdPx / h : view.errorThresholdPx * h;
  return errPx > splitThreshold;
}

/**
 * Bounded LRU residency cache for Strata cluster payloads.
 * Enforces:
 *   - Parent remains pinned/resident while any selected child is not `'ready'`.
 *   - Unpinned `'ready'` clusters are evicted LRU-first until `residentBytes <= maxResidentBytes`.
 *   - On GPU device loss, clears GPU residency and flags fallback mode without losing root metadata.
 */
export class StrataResidencyCache {
  private readonly states: ClusterResidencyState[];
  private readonly lastUsedFrame: Float64Array;
  private readonly pinned: Uint8Array;
  private readonly rootSet: Set<number>;
  private residentBytesInternal = 0;
  private deviceLostInternal = false;
  private frameCounter = 0;

  constructor(
    readonly manifest: StrataManifest,
    readonly maxResidentBytes: number,
  ) {
    if (!Number.isFinite(maxResidentBytes) || maxResidentBytes < 0) {
      throw new RangeError('maxResidentBytes must be non-negative');
    }
    const n = manifest.clusters.length;
    this.states = new Array<ClusterResidencyState>(n).fill('evicted');
    this.lastUsedFrame = new Float64Array(n);
    this.pinned = new Uint8Array(n);
    this.rootSet = new Set(manifest.rootIds);
  }

  get residentBytes(): number {
    return this.residentBytesInternal;
  }

  get deviceLost(): boolean {
    return this.deviceLostInternal;
  }

  getState(clusterId: number): ClusterResidencyState {
    return this.states[clusterId] ?? 'evicted';
  }

  /** Pre-seed root clusters as resident (standard cold-start guarantee). */
  markRootsReady(): void {
    for (const rid of this.manifest.rootIds) this.markReady(rid);
  }

  markLoading(clusterId: number): void {
    if (this.deviceLostInternal) return;
    if (this.states[clusterId] === 'evicted') this.states[clusterId] = 'loading';
  }

  markReady(clusterId: number): void {
    if (this.deviceLostInternal) return;
    const c = this.manifest.clusters[clusterId];
    if (!c) return;
    if (this.states[clusterId] !== 'ready') {
      this.states[clusterId] = 'ready';
      this.residentBytesInternal += c.byteLength;
    }
    this.lastUsedFrame[clusterId] = this.frameCounter;
  }

  evict(clusterId: number): boolean {
    if (this.pinned[clusterId] || this.rootSet.has(clusterId)) return false;
    if (this.states[clusterId] !== 'ready') return false;
    this.states[clusterId] = 'evicted';
    this.residentBytesInternal -= this.manifest.clusters[clusterId].byteLength;
    return true;
  }

  /** Simulate or handle WebGPU `device.lost`: drops GPU allocations & forces safe fallback cut. */
  handleDeviceLoss(): void {
    this.deviceLostInternal = true;
    this.states.fill('evicted');
    this.pinned.fill(0);
    this.residentBytesInternal = 0;
  }

  /** Restore streaming after a replacement device is created. */
  recoverDevice(pinRootsReady = true): void {
    this.deviceLostInternal = false;
    this.states.fill('evicted');
    this.pinned.fill(0);
    this.residentBytesInternal = 0;
    if (pinRootsReady) this.markRootsReady();
  }

  /** Export a compact 0/1 residency mask for WebGPU compute traversal parity. */
  exportResidencyMask(out?: Uint32Array): Uint32Array {
    const mask = out && out.length >= this.states.length ? out : new Uint32Array(this.states.length);
    for (let i = 0; i < this.states.length; i++) mask[i] = this.states[i] === 'ready' ? 1 : 0;
    return mask;
  }

  beginFrame(pinnedIds: readonly number[]): { evictedCount: number; overBudget: boolean } {
    this.frameCounter++;
    this.pinned.fill(0);
    for (const rid of this.manifest.rootIds) this.pinned[rid] = 1;
    for (const id of pinnedIds) {
      this.pinned[id] = 1;
      this.lastUsedFrame[id] = this.frameCounter;
    }
    let evictedCount = 0;
    if (this.residentBytesInternal > this.maxResidentBytes) {
      const candidates: number[] = [];
      for (let i = 0; i < this.states.length; i++) {
        if (this.states[i] === 'ready' && !this.pinned[i]) candidates.push(i);
      }
      candidates.sort((a, b) => this.lastUsedFrame[a] - this.lastUsedFrame[b]);
      for (const cid of candidates) {
        if (this.residentBytesInternal <= this.maxResidentBytes) break;
        if (this.evict(cid)) evictedCount++;
      }
    }
    return {
      evictedCount,
      overBudget: this.residentBytesInternal > this.maxResidentBytes,
    };
  }
}

export interface TraversalOptions {
  /** Previously refined internal cluster IDs (for hysteresis). */
  readonly prevRefinedIds?: ReadonlySet<number>;
  /** Maximum new cluster load requests queued per frame (default 16). */
  readonly maxRequestsPerFrame?: number;
}

/**
 * Select a crack-free, hole-free cluster cut for one frame using CPU traversal.
 * Guarantees:
 *   - Every selected cluster is `'ready'` unless device loss / unseeded root fallback triggered.
 *   - No parent is retired until ALL of its selected descendant clusters are `'ready'`.
 *   - No parent and descendant are ever selected simultaneously.
 */
export function selectStrataCut(
  manifest: StrataManifest,
  cache: StrataResidencyCache,
  view: StrataViewParams,
  opts: TraversalOptions = {},
): StrataTraversalResult {
  const prevRefined = opts.prevRefinedIds ?? new Set<number>();
  const maxRequests = opts.maxRequestsPerFrame ?? 16;

  // Device loss fallback: always render coarse root cluster IDs from CPU backup
  if (cache.deviceLost) {
    let tris = 0;
    for (const rid of manifest.rootIds) tris += manifest.clusters[rid].triangleCount;
    return {
      selectedIds: [...manifest.rootIds],
      requestedIds: [],
      fallbackParentIds: [...manifest.rootIds],
      nextRefinedIds: new Set<number>(),
      totalTriangles: tris,
      residentBytes: 0,
      usedDeviceLossFallback: true,
      overBudget: false,
      frustumCulled: 0,
    };
  }

  const selectedIds: number[] = [];
  const requestedSet = new Set<number>();
  const fallbackParentIds: number[] = [];
  const nextRefinedIds = new Set<number>();
  let frustumCulled = 0;
  let usedFallbackRoot = false;

  const enqueue = (id: number): void => {
    if (requestedSet.size >= maxRequests) return;
    if (cache.getState(id) === 'ready') return;
    requestedSet.add(id);
    cache.markLoading(id);
  };

  /**
   * Returns `true` if `nodeId` produced a complete, 100%-ready cut covering its subtree.
   * Returns `false` if any required descendant is missing (caller must keep parent resident).
   */
  const resolveSubtree = (
    nodeId: number,
    outCut: number[],
    outRefined: number[],
    outFallbackParents: number[],
  ): boolean => {
    const cluster = manifest.clusters[nodeId];
    if (isOutsideFrustum(cluster.bounds, view.frustumPlanes)) {
      frustumCulled++;
      return true;
    }

    const wantsRefine = shouldRefineCluster(cluster, view, prevRefined.has(nodeId));
    if (!wantsRefine || cluster.childCount === 0) {
      if (cache.getState(nodeId) === 'ready') {
        outCut.push(nodeId);
        return true;
      }
      enqueue(nodeId);
      return false;
    }

    // Attempt full refinement across ALL direct children.
    const childCut: number[] = [];
    const childRefined: number[] = [];
    const childFallbacks: number[] = [];
    let allChildrenReady = true;
    for (let k = 0; k < cluster.childCount; k++) {
      const cid = cluster.childStart + k;
      if (!resolveSubtree(cid, childCut, childRefined, childFallbacks)) {
        allChildrenReady = false;
      }
    }

    if (allChildrenReady) {
      outRefined.push(nodeId);
      for (const r of childRefined) outRefined.push(r);
      for (const f of childFallbacks) outFallbackParents.push(f);
      for (const c of childCut) outCut.push(c);
      return true;
    }

    // One or more children aren't ready: KEEP THIS PARENT RESIDENT (zero holes!).
    if (cache.getState(nodeId) === 'ready') {
      outCut.push(nodeId);
      outFallbackParents.push(nodeId);
      return true;
    }
    enqueue(nodeId);
    return false;
  };

  for (const rid of manifest.rootIds) {
    const cut: number[] = [];
    const ref: number[] = [];
    const fb: number[] = [];
    const ok = resolveSubtree(rid, cut, ref, fb);
    if (!ok) {
      // Even root isn't marked ready yet — emit root fallback ID to prevent blank screen.
      selectedIds.push(rid);
      fallbackParentIds.push(rid);
      usedFallbackRoot = true;
      enqueue(rid);
    } else {
      for (const id of cut) selectedIds.push(id);
      for (const id of ref) nextRefinedIds.add(id);
      for (const id of fb) fallbackParentIds.push(id);
    }
  }

  const { overBudget } = cache.beginFrame(selectedIds);
  let totalTriangles = 0;
  for (const id of selectedIds) totalTriangles += manifest.clusters[id].triangleCount;

  return {
    selectedIds,
    requestedIds: [...requestedSet],
    fallbackParentIds,
    nextRefinedIds,
    totalTriangles,
    residentBytes: cache.residentBytes,
    usedDeviceLossFallback: usedFallbackRoot,
    overBudget,
    frustumCulled,
  };
}

/**
 * Verify mathematical cut completeness for a non-frustum-culled traversal:
 * Every leaf cluster in the asset must be covered by EXACTLY ONE selected node
 * (0 = hole, >1 = overlapping parent+child double draw).
 */
export function verifyCutCompleteness(
  manifest: StrataManifest,
  selectedIds: readonly number[],
): { valid: boolean; holes: number[]; overlaps: number[] } {
  const leafCoverage = new Int32Array(manifest.clusters.length);
  const markLeaves = (nodeId: number): void => {
    const c = manifest.clusters[nodeId];
    if (c.childCount === 0) {
      leafCoverage[nodeId]++;
      return;
    }
    for (let k = 0; k < c.childCount; k++) markLeaves(c.childStart + k);
  };
  for (const id of selectedIds) markLeaves(id);
  const holes: number[] = [];
  const overlaps: number[] = [];
  for (let i = 0; i < manifest.clusters.length; i++) {
    if (manifest.clusters[i].childCount !== 0) continue;
    if (leafCoverage[i] === 0) holes.push(i);
    else if (leafCoverage[i] > 1) overlaps.push(i);
  }
  return { valid: holes.length === 0 && overlaps.length === 0, holes, overlaps };
}

/** Build a simple camera frustum-free test view helper. */
export function makeTestView(
  cameraPos: Vec3,
  errorThresholdPx = 2.0,
  viewportHeight = 1080,
  fovYDeg = 55,
  hysteresis = 1.15,
): StrataViewParams {
  return {
    cameraPos,
    viewportHeight,
    fovYRad: (fovYDeg * Math.PI) / 180,
    errorThresholdPx,
    hysteresis,
  };
}

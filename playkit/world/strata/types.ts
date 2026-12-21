// playkit/world/strata/types.ts
//
// Strata bounded mesh cluster hierarchy contract (version 1).
// Shared across Plajah titles (world metres, Y up, linear RGB).
// Pure TypeScript — no DOM, Three.js, or game-specific imports.

export const STRATA_VERSION = 1 as const;

export type Vec3 = readonly [number, number, number];
export type Vec4 = readonly [number, number, number, number];

/** Tight world-space bounds for a cluster (metres, Y up). */
export interface StrataBounds {
  /** Axis-aligned minimum corner [x, y, z]. */
  readonly min: Vec3;
  /** Axis-aligned maximum corner [x, y, z]. */
  readonly max: Vec3;
  /** Bounding sphere [cx, cy, cz, radius]. */
  readonly sphere: Vec4;
}

/** One static PBR material slot in a Strata asset (linear RGB). */
export interface StrataMaterial {
  readonly id: number;
  readonly name: string;
  /** Linear RGB base reflectance [r, g, b]. */
  readonly baseColor: Vec3;
  readonly roughness: number;
  readonly metalness: number;
}

/**
 * One bounded mesh cluster node in a hierarchical LOD tree.
 * Children of any internal cluster are stored contiguously at
 * `[childStart, childStart + childCount)` inside `asset.clusters`.
 */
export interface StrataCluster {
  readonly id: number;
  /** 0 = finest leaf geometry; higher levels are coarser parent simplifications. */
  readonly level: number;
  /** Parent cluster index, or -1 for root clusters. */
  readonly parent: number;
  /** First child index inside `asset.clusters` (0 when `childCount === 0`). */
  readonly childStart: number;
  /** Number of direct children (0 for leaf clusters). */
  readonly childCount: number;
  /** Index into `asset.materials`. */
  readonly materialId: number;
  /** World-space bounds (metres, Y up). */
  readonly bounds: StrataBounds;
  /**
   * Monotonic geometric error in world metres.
   * Leaf clusters have `error === 0`. Every parent satisfies
   * `parent.error >= max(child.error)` so projected-error cuts remain crack-free.
   */
  readonly error: number;
  /** Byte offset of this cluster's packed vertex + index payload in `binary`. */
  readonly byteOffset: number;
  /** Total byte length of this cluster's packed vertex + index payload (4-byte aligned). */
  readonly byteLength: number;
  /** Byte offset relative to `byteOffset` where indices begin. */
  readonly indexByteOffset: number;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly triangleCount: number;
}

/** Serialized JSON manifest (no raw geometry payload; suitable for HTTP Range streaming). */
export interface StrataManifest {
  readonly version: typeof STRATA_VERSION;
  readonly name: string;
  readonly units: 'meters';
  readonly upAxis: 'Y';
  readonly colorSpace: 'linear-srgb';
  readonly vertexStrideBytes: number;
  readonly indexFormat: 'uint16' | 'uint32';
  readonly bounds: StrataBounds;
  readonly rootIds: readonly number[];
  readonly materials: readonly StrataMaterial[];
  readonly clusters: readonly StrataCluster[];
  readonly totalBytes: number;
}

/** Full offline Strata asset including contiguous packed cluster payload. */
export interface StrataAsset extends StrataManifest {
  readonly binary: Uint8Array;
}

/** Raw indexed geometry input for one material part (world metres, Y up). */
export interface StrataSourcePart {
  readonly material: Omit<StrataMaterial, 'id'>;
  /** Optional HLOD fallback hint: `'frame'` keeps slim corner piers/caps so glass inside stays visible. */
  readonly proxyKind?: 'solid' | 'frame';
  /** Flat positions [x0, y0, z0, ...]. */
  readonly positions: Float32Array;
  /** Flat normals [nx0, ny0, nz0, ...]. Optional (auto-computed when omitted). */
  readonly normals?: Float32Array;
  /** Flat UVs [u0, v0, ...]. Optional (zeros when omitted). */
  readonly uvs?: Float32Array;
  /** Triangle indices (length multiple of 3). */
  readonly indices: Uint32Array;
}

/** Frustum plane `nx*x + ny*y + nz*z + d >= 0` is inside. */
export type FrustumPlane = readonly [number, number, number, number];

/** Camera & quality settings for projected-pixel-error traversal. */
export interface StrataViewParams {
  readonly cameraPos: Vec3;
  /** Vertical viewport resolution in pixels. */
  readonly viewportHeight: number;
  /** Vertical field of view in radians. */
  readonly fovYRad: number;
  /** Maximum tolerable geometric error on screen, in pixels (default 2.0). */
  readonly errorThresholdPx: number;
  /**
   * Hysteresis multiplier >= 1.0 (default 1.15).
   * A cluster splits when error > threshold * hysteresis, and collapses when
   * error < threshold / hysteresis — eliminating edge thrashing.
   */
  readonly hysteresis?: number;
  /** Optional 6 world-space frustum planes (inward normals). */
  readonly frustumPlanes?: readonly FrustumPlane[];
}

/** Decoded CPU view of one cluster's packed geometry payload. */
export interface StrataClusterGeometry {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint16Array | Uint32Array;
}

/** Per-cluster GPU residency status used by the no-holes selector. */
export type ClusterResidencyState = 'evicted' | 'loading' | 'ready';

/** Output of one traversal frame. */
export interface StrataTraversalResult {
  /** Final selected cluster IDs to render (zero holes, no parent+child overlap). */
  readonly selectedIds: number[];
  /** Clusters requested for streaming because a finer child was desired but not ready. */
  readonly requestedIds: number[];
  /** Parent cluster IDs kept resident to prevent holes while children stream. */
  readonly fallbackParentIds: number[];
  /** Next-frame refined internal cluster set for hysteresis state. */
  readonly nextRefinedIds: Set<number>;
  /** Total triangles across `selectedIds`. */
  readonly totalTriangles: number;
  /** Total resident bytes after LRU eviction. */
  readonly residentBytes: number;
  /** True when the device is marked lost or even root clusters are unavailable. */
  readonly usedDeviceLossFallback: boolean;
  /** True when pinned cut bytes exceed the configured cache budget. */
  readonly overBudget: boolean;
  /** Number of clusters culled by the optional frustum planes. */
  readonly frustumCulled: number;
}

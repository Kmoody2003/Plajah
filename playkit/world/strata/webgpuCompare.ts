// playkit/world/strata/webgpuCompare.ts
//
// WebGPU compute-shader cluster cut traversal matching selector.ts semantics,
// plus a packed GPU struct encoder and CPU-vs-Compute parity checker.
//
// Note on measurement honesty:
//   `compareCpuVsReferenceCompute` verifies exact algorithmic parity in Node without
//   claiming GPU timing. `runWebGpuStrataTraversal` executes the real WGSL compute
//   pipeline on a `GPUDevice` and returns `measuredOnGpu: true` only when run on hardware.

import type { StrataManifest, StrataViewParams } from './types';
import { selectStrataCut, StrataResidencyCache } from './selector';

/** 64 bytes per cluster (4 × vec4, std430 / WGSL storage buffer aligned). */
export const STRATA_GPU_CLUSTER_FLOATS = 16;

/**
 * WGSL compute traversal kernel:
 *   Evaluates every cluster in parallel! A cluster `c` is emitted iff:
 *     1. `c` is ready (`residency[c] == 1`)
 *     2. `c` itself does NOT want to refine into all-ready children
 *     3. every ancestor `a` of `c` DOES want to refine AND has all direct children ready.
 *   This produces the EXACT same crack-free, hole-free cut as the recursive CPU walker
 *   without needing recursive GPU stacks or atomic parent locks!
 */
export const STRATA_TRAVERSAL_WGSL = /* wgsl */ `
struct ClusterGpu {
  sphere: vec4<f32>,   // xyz = center, w = radius
  errInfo: vec4<f32>,  // x = errorM, y = triangleCount, z = materialId, w = level
  topo: vec4<u32>,     // x = parent (+1 encoded; 0 = root), y = childStart, z = childCount, w = flags
  reserved: vec4<u32>, // x = byteOffset, y = byteLength, z = indexCount, w = 0
};

struct TraversalUniforms {
  camPosSse: vec4<f32>,         // xyz = cameraPos, w = viewportHeight / (2 * tan(fovY / 2))
  threshInfo: vec4<f32>,        // x = errorThresholdPx, y = hysteresis, z = clusterCount, w = frustumPlaneCount (0..6)
  frustumPlanes: array<vec4<f32>, 6>,
};

@group(0) @binding(0) var<uniform> uParams: TraversalUniforms;
@group(0) @binding(1) var<storage, read> clusters: array<ClusterGpu>;
@group(0) @binding(2) var<storage, read> residency: array<u32>;
@group(0) @binding(3) var<storage, read> prevRefined: array<u32>;
@group(0) @binding(4) var<storage, read_write> selectedIds: array<u32>;
@group(0) @binding(5) var<storage, read_write> outCount: atomic<u32>;
@group(0) @binding(6) var<storage, read_write> nextRefined: array<u32>;

fn isOutsideFrustum(sphere: vec4<f32>) -> bool {
  let planeCount = u32(uParams.threshInfo.w);
  for (var i: u32 = 0u; i < 6u; i = i + 1u) {
    if (i >= planeCount) { break; }
    let p = uParams.frustumPlanes[i];
    if (dot(p.xyz, sphere.xyz) + p.w < -sphere.w) { return true; }
  }
  return false;
}

fn wantsRefine(id: u32) -> bool {
  let c = clusters[id];
  let childCount = c.topo.z;
  if (childCount == 0u) { return false; }
  let errM = c.errInfo.x;
  if (errM <= 0.0) { return false; }
  let dist = max(0.01, length(uParams.camPosSse.xyz - c.sphere.xyz) - c.sphere.w);
  let errPx = (errM / dist) * uParams.camPosSse.w;
  let h = max(1.0, uParams.threshInfo.y);
  let thresh = select(uParams.threshInfo.x * h, uParams.threshInfo.x / h, prevRefined[id] != 0u);
  return errPx > thresh;
}

fn childrenAllReady(id: u32) -> bool {
  let c = clusters[id];
  let start = c.topo.y;
  let cnt = c.topo.z;
  if (cnt == 0u) { return false; }
  for (var i: u32 = 0u; i < cnt; i = i + 1u) {
    let cid = start + i;
    // Frustum-culled child is treated as resolved (matches CPU selector.ts).
    if (isOutsideFrustum(clusters[cid].sphere)) { continue; }
    if (residency[cid] == 0u) { return false; }
  }
  return true;
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let id = gid.x;
  let count = u32(uParams.threshInfo.z);
  if (id >= count) { return; }
  if (isOutsideFrustum(clusters[id].sphere) || residency[id] == 0u) {
    nextRefined[id] = 0u;
    return;
  }

  // Walk upward to confirm every ancestor stays inside frustum and refined with all visible siblings ready.
  var cur = id;
  loop {
    let parentEnc = clusters[cur].topo.x;
    if (parentEnc == 0u) { break; }
    let p = parentEnc - 1u;
    if (isOutsideFrustum(clusters[p].sphere) || !(wantsRefine(p) && childrenAllReady(p))) {
      nextRefined[id] = 0u;
      return;
    }
    cur = p;
  }

  let selfSplit = wantsRefine(id) && childrenAllReady(id);
  nextRefined[id] = select(0u, 1u, selfSplit);
  if (!selfSplit) {
    let slot = atomicAdd(&outCount, 1u);
    selectedIds[slot] = id;
  }
}
`;

export interface PackedStrataGpuData {
  readonly clusterCount: number;
  readonly buffer: ArrayBuffer;
  readonly f32: Float32Array;
  readonly u32: Uint32Array;
}

/** Pack cluster hierarchy metadata into the exact 64-byte WGSL `ClusterGpu` layout. */
export function packStrataGpuBuffers(manifest: StrataManifest): PackedStrataGpuData {
  const n = manifest.clusters.length;
  const buffer = new ArrayBuffer(n * STRATA_GPU_CLUSTER_FLOATS * 4);
  const f32 = new Float32Array(buffer);
  const u32 = new Uint32Array(buffer);
  for (let i = 0; i < n; i++) {
    const c = manifest.clusters[i];
    const o = i * STRATA_GPU_CLUSTER_FLOATS;
    f32[o + 0] = c.bounds.sphere[0];
    f32[o + 1] = c.bounds.sphere[1];
    f32[o + 2] = c.bounds.sphere[2];
    f32[o + 3] = c.bounds.sphere[3];
    f32[o + 4] = c.error;
    f32[o + 5] = c.triangleCount;
    f32[o + 6] = c.materialId;
    f32[o + 7] = c.level;
    u32[o + 8] = c.parent + 1; // 0 = root
    u32[o + 9] = c.childStart;
    u32[o + 10] = c.childCount;
    u32[o + 11] = 0;
    u32[o + 12] = c.byteOffset;
    u32[o + 13] = c.byteLength;
    u32[o + 14] = c.indexCount;
    u32[o + 15] = 0;
  }
  return { clusterCount: n, buffer, f32, u32 };
}

/**
 * Pure-TS faithful simulation of the WGSL parallel kernel above (direct-child readiness rule).
 * Used to verify the WGSL algorithm mathematically in Node without requiring a GPU adapter.
 */
export function simulateParallelKernelCut(
  packed: PackedStrataGpuData,
  view: StrataViewParams,
  residency: Uint32Array,
  prevRefined: Uint32Array,
): { selectedIds: number[]; nextRefined: Uint32Array } {
  const { clusterCount, f32, u32 } = packed;
  const halfTan = Math.max(1e-4, Math.tan(Math.max(0.05, Math.min(Math.PI - 0.1, view.fovYRad)) * 0.5));
  const sseScale = view.viewportHeight / (2 * halfTan);
  const h = Math.max(1.0, view.hysteresis ?? 1.15);

  const frustumPlanes = view.frustumPlanes ?? [];
  const isOutsideFrustum = (id: number): boolean => {
    if (frustumPlanes.length === 0) return false;
    const o = id * STRATA_GPU_CLUSTER_FLOATS;
    const cx = f32[o], cy = f32[o + 1], cz = f32[o + 2], r = f32[o + 3];
    for (let i = 0; i < frustumPlanes.length; i++) {
      const p = frustumPlanes[i];
      if (p[0] * cx + p[1] * cy + p[2] * cz + p[3] < -r) return true;
    }
    return false;
  };
  const wantsRefine = (id: number): boolean => {
    const o = id * STRATA_GPU_CLUSTER_FLOATS;
    if (u32[o + 10] === 0) return false;
    const errM = f32[o + 4];
    if (errM <= 0) return false;
    const dist = Math.max(0.01, Math.hypot(
      view.cameraPos[0] - f32[o],
      view.cameraPos[1] - f32[o + 1],
      view.cameraPos[2] - f32[o + 2],
    ) - f32[o + 3]);
    const errPx = (errM / dist) * sseScale;
    const thresh = prevRefined[id] ? view.errorThresholdPx / h : view.errorThresholdPx * h;
    return errPx > thresh;
  };
  const childrenAllReady = (id: number): boolean => {
    const o = id * STRATA_GPU_CLUSTER_FLOATS;
    const start = u32[o + 9], cnt = u32[o + 10];
    if (cnt === 0) return false;
    for (let k = 0; k < cnt; k++) {
      const cid = start + k;
      if (isOutsideFrustum(cid)) continue;
      if (residency[cid] === 0) return false;
    }
    return true;
  };

  const selectedIds: number[] = [];
  const nextRefined = new Uint32Array(clusterCount);
  for (let id = 0; id < clusterCount; id++) {
    if (isOutsideFrustum(id) || residency[id] === 0) continue;
    let cur = id;
    let active = true;
    while (true) {
      const parentEnc = u32[cur * STRATA_GPU_CLUSTER_FLOATS + 8];
      if (parentEnc === 0) break;
      const p = parentEnc - 1;
      if (isOutsideFrustum(p) || !(wantsRefine(p) && childrenAllReady(p))) { active = false; break; }
      cur = p;
    }
    if (!active) continue;
    const selfSplit = wantsRefine(id) && childrenAllReady(id);
    nextRefined[id] = selfSplit ? 1 : 0;
    if (!selfSplit) selectedIds.push(id);
  }
  return { selectedIds, nextRefined };
}

export interface TraversalParityReport {
  readonly exactMatch: boolean;
  readonly cpuIds: number[];
  readonly kernelIds: number[];
  readonly cpuMs: number;
  readonly kernelMs: number;
  readonly measuredOnGpu: boolean;
  readonly note: string;
}

/**
 * Compare recursive CPU traversal against the parallel WGSL-equivalent kernel on
 * identical residency and hysteresis state (records `measuredOnGpu: false`).
 */
export function compareCpuVsKernelParity(
  manifest: StrataManifest,
  cache: StrataResidencyCache,
  view: StrataViewParams,
  prevRefinedIds: ReadonlySet<number> = new Set(),
): TraversalParityReport {
  const residency = cache.exportResidencyMask();
  const prevRefined = new Uint32Array(manifest.clusters.length);
  for (const id of prevRefinedIds) prevRefined[id] = 1;
  const packed = packStrataGpuBuffers(manifest);

  const t0 = performance.now();
  const cpu = selectStrataCut(manifest, cache, view, { prevRefinedIds, maxRequestsPerFrame: 0 });
  const cpuMs = performance.now() - t0;

  const t1 = performance.now();
  const kern = simulateParallelKernelCut(packed, view, residency, prevRefined);
  const kernelMs = performance.now() - t1;

  const cpuSorted = [...cpu.selectedIds].sort((a, b) => a - b);
  const kernSorted = [...kern.selectedIds].sort((a, b) => a - b);
  const exactMatch =
    cpuSorted.length === kernSorted.length &&
    cpuSorted.every((v, i) => v === kernSorted[i]);

  return {
    exactMatch,
    cpuIds: cpuSorted,
    kernelIds: kernSorted,
    cpuMs,
    kernelMs,
    measuredOnGpu: false,
    note: 'CPU parity check vs WGSL-semantics reference kernel; GPU dispatch timing requires a live WebGPU device.',
  };
}

/**
 * Execute the real WGSL compute traversal kernel on a live WebGPU device and
 * read back the selected cluster IDs. Returns `measuredOnGpu: true`.
 */
export async function runWebGpuStrataTraversal(
  device: GPUDevice,
  packed: PackedStrataGpuData,
  view: StrataViewParams,
  residency: Uint32Array,
  prevRefined: Uint32Array,
): Promise<{ selectedIds: number[]; nextRefined: Uint32Array; dispatchMs: number; measuredOnGpu: true }> {
  const count = packed.clusterCount;
  const halfTan = Math.max(1e-4, Math.tan(Math.max(0.05, Math.min(Math.PI - 0.1, view.fovYRad)) * 0.5));
  const planes = view.frustumPlanes ?? [];
  const planeCount = Math.min(6, planes.length);
  const params = new Float32Array(8 + 24);
  params[0] = view.cameraPos[0];
  params[1] = view.cameraPos[1];
  params[2] = view.cameraPos[2];
  params[3] = view.viewportHeight / (2 * halfTan);
  params[4] = view.errorThresholdPx;
  params[5] = view.hysteresis ?? 1.15;
  params[6] = count;
  params[7] = planeCount;
  for (let i = 0; i < planeCount; i++) {
    params[8 + i * 4 + 0] = planes[i][0];
    params[8 + i * 4 + 1] = planes[i][1];
    params[8 + i * 4 + 2] = planes[i][2];
    params[8 + i * 4 + 3] = planes[i][3];
  }
  const makeBuf = (size: number, usage: GPUBufferUsageFlags, data?: ArrayBufferView | ArrayBuffer) => {
    const buf = device.createBuffer({ size: Math.max(16, size), usage, mappedAtCreation: Boolean(data) });
    if (data) {
      const src = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      new Uint8Array(buf.getMappedRange()).set(src);
      buf.unmap();
    }
    return buf;
  };
  const bParams = makeBuf(params.byteLength, GPUBufferUsage.UNIFORM, params);
  const bClusters = makeBuf(packed.buffer.byteLength, GPUBufferUsage.STORAGE, packed.buffer);
  const bRes = makeBuf(residency.byteLength, GPUBufferUsage.STORAGE, residency);
  const bPrev = makeBuf(prevRefined.byteLength, GPUBufferUsage.STORAGE, prevRefined);
  const bOut = makeBuf(count * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const bCnt = makeBuf(4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, new Uint32Array([0]));
  const bNext = makeBuf(count * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
  const rOut = makeBuf(count * 4, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  const rCnt = makeBuf(4, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
  const rNext = makeBuf(count * 4, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);

  const module = device.createShaderModule({ code: STRATA_TRAVERSAL_WGSL });
  const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: bParams } },
      { binding: 1, resource: { buffer: bClusters } },
      { binding: 2, resource: { buffer: bRes } },
      { binding: 3, resource: { buffer: bPrev } },
      { binding: 4, resource: { buffer: bOut } },
      { binding: 5, resource: { buffer: bCnt } },
      { binding: 6, resource: { buffer: bNext } },
    ],
  });

  const t0 = performance.now();
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(Math.ceil(count / 64));
  pass.end();
  enc.copyBufferToBuffer(bOut, 0, rOut, 0, count * 4);
  enc.copyBufferToBuffer(bCnt, 0, rCnt, 0, 4);
  enc.copyBufferToBuffer(bNext, 0, rNext, 0, count * 4);
  device.queue.submit([enc.finish()]);
  await Promise.all([rOut.mapAsync(GPUMapMode.READ), rCnt.mapAsync(GPUMapMode.READ), rNext.mapAsync(GPUMapMode.READ)]);
  const dispatchMs = performance.now() - t0;

  const outN = new Uint32Array(rCnt.getMappedRange())[0];
  const selectedIds = Array.from(new Uint32Array(rOut.getMappedRange()).slice(0, outN));
  const nextRefined = new Uint32Array(rNext.getMappedRange()).slice();
  rOut.unmap(); rCnt.unmap(); rNext.unmap();
  for (const b of [bParams, bClusters, bRes, bPrev, bOut, bCnt, bNext, rOut, rCnt, rNext]) b.destroy();

  return { selectedIds, nextRefined, dispatchMs, measuredOnGpu: true };
}

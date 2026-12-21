// playkit/world/strata/builder.ts
//
// Offline bounded mesh cluster builder + multi-material static architectural tower
// fixture for Strata (world metres, Y up, linear RGB).
//
// Algorithm:
//   1. Split each material's triangles into spatially compact leaf meshlets via
//      longest-axis median BVH partitioning (<= maxTrisPerCluster per leaf).
//   2. Build a bottom-up hierarchy per material, merging up to `branchFactor`
//      neighboring clusters into one parent using deterministic 3D voxel vertex
//      clustering simplification and measuring true max geometric error (metres).
//   3. Enforces monotonic error (`parent.error >= max(child.error)`) and lays out
//      siblings contiguously so every parent stores `[childStart, childCount)`.
//   4. Packs each cluster's interleaved vertices (pos+nrm+uv, 32 B/vert) and
//      cluster-local indices (4-byte aligned) into one contiguous binary buffer
//      with exact `byteOffset` / `byteLength` ranges.

import {
  STRATA_VERSION,
  type StrataAsset,
  type StrataBounds,
  type StrataCluster,
  type StrataClusterGeometry,
  type StrataManifest,
  type StrataMaterial,
  type StrataSourcePart,
  type Vec3,
} from './types';

export const STRATA_VERTEX_STRIDE = 32; // Float32: 3 pos + 3 nrm + 2 uv = 8 * 4 B

export interface StrataBuildOptions {
  readonly name?: string;
  readonly maxTrisPerCluster?: number;
  readonly branchFactor?: number;
  /** Force uint32 indices even when every cluster fits in uint16. */
  readonly forceUint32?: boolean;
}

interface RawTriMesh {
  materialId: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

interface TempNode {
  level: number;
  materialId: number;
  mesh: RawTriMesh;
  bounds: StrataBounds;
  error: number;
  children: TempNode[];
}

function align4(n: number): number {
  return (n + 3) & ~3;
}

function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const nrm = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const abx = positions[b] - positions[a];
    const aby = positions[b + 1] - positions[a + 1];
    const abz = positions[b + 2] - positions[a + 2];
    const acx = positions[c] - positions[a];
    const acy = positions[c + 1] - positions[a + 1];
    const acz = positions[c + 2] - positions[a + 2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    nrm[a] += nx; nrm[a + 1] += ny; nrm[a + 2] += nz;
    nrm[b] += nx; nrm[b + 1] += ny; nrm[b + 2] += nz;
    nrm[c] += nx; nrm[c + 1] += ny; nrm[c + 2] += nz;
  }
  for (let i = 0; i < nrm.length; i += 3) {
    const len = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]);
    if (len > 1e-8) {
      nrm[i] /= len; nrm[i + 1] /= len; nrm[i + 2] /= len;
    } else {
      nrm[i + 1] = 1;
    }
  }
  return nrm;
}

export function computeBoundsFromPositions(positions: Float32Array): StrataBounds {
  const count = positions.length / 3;
  if (count === 0) {
    return { min: [0, 0, 0], max: [0, 0, 0], sphere: [0, 0, 0, 0] };
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let r2 = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const dx = positions[i] - cx;
    const dy = positions[i + 1] - cy;
    const dz = positions[i + 2] - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r2) r2 = d2;
  }
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    sphere: [cx, cy, cz, Math.sqrt(r2)],
  };
}

export function unionBounds(list: readonly StrataBounds[]): StrataBounds {
  if (list.length === 0) return { min: [0, 0, 0], max: [0, 0, 0], sphere: [0, 0, 0, 0] };
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const b of list) {
    if (b.min[0] < minX) minX = b.min[0];
    if (b.min[1] < minY) minY = b.min[1];
    if (b.min[2] < minZ) minZ = b.min[2];
    if (b.max[0] > maxX) maxX = b.max[0];
    if (b.max[1] > maxY) maxY = b.max[1];
    if (b.max[2] > maxZ) maxZ = b.max[2];
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let r = 0;
  for (const b of list) {
    const dx = b.sphere[0] - cx;
    const dy = b.sphere[1] - cy;
    const dz = b.sphere[2] - cz;
    const d = Math.hypot(dx, dy, dz) + b.sphere[3];
    if (d > r) r = d;
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ], sphere: [cx, cy, cz, r] };
}

function extractSubMesh(src: RawTriMesh, triIds: number[]): RawTriMesh {
  const remap = new Map<number, number>();
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx = new Uint32Array(triIds.length * 3);
  for (let t = 0; t < triIds.length; t++) {
    const base = triIds[t] * 3;
    for (let k = 0; k < 3; k++) {
      const oldV = src.indices[base + k];
      let newV = remap.get(oldV);
      if (newV === undefined) {
        newV = pos.length / 3;
        remap.set(oldV, newV);
        pos.push(src.positions[oldV * 3], src.positions[oldV * 3 + 1], src.positions[oldV * 3 + 2]);
        nrm.push(src.normals[oldV * 3], src.normals[oldV * 3 + 1], src.normals[oldV * 3 + 2]);
        uv.push(src.uvs[oldV * 2], src.uvs[oldV * 2 + 1]);
      }
      idx[t * 3 + k] = newV;
    }
  }
  return {
    materialId: src.materialId,
    positions: new Float32Array(pos),
    normals: new Float32Array(nrm),
    uvs: new Float32Array(uv),
    indices: idx,
  };
}

function splitTriangles(src: RawTriMesh, triIds: number[], maxTris: number, out: RawTriMesh[]): void {
  if (triIds.length <= maxTris) {
    out.push(extractSubMesh(src, triIds));
    return;
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const centers = new Float32Array(triIds.length * 3);
  for (let i = 0; i < triIds.length; i++) {
    const b = triIds[i] * 3;
    const i0 = src.indices[b] * 3, i1 = src.indices[b + 1] * 3, i2 = src.indices[b + 2] * 3;
    const cx = (src.positions[i0] + src.positions[i1] + src.positions[i2]) / 3;
    const cy = (src.positions[i0 + 1] + src.positions[i1 + 1] + src.positions[i2 + 1]) / 3;
    const cz = (src.positions[i0 + 2] + src.positions[i1 + 2] + src.positions[i2 + 2]) / 3;
    centers[i * 3] = cx; centers[i * 3 + 1] = cy; centers[i * 3 + 2] = cz;
    if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
    if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
    if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;
  }
  const ex = maxX - minX, ey = maxY - minY, ez = maxZ - minZ;
  const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
  const order = triIds.map((id, i) => {
    const b = id * 3;
    const i0 = src.indices[b] * 3 + axis;
    const i1 = src.indices[b + 1] * 3 + axis;
    const i2 = src.indices[b + 2] * 3 + axis;
    const lo = Math.min(src.positions[i0], src.positions[i1], src.positions[i2]);
    const hi = Math.max(src.positions[i0], src.positions[i1], src.positions[i2]);
    return { id, k: centers[i * 3 + axis], lo, hi };
  });
  order.sort((a, b) => a.lo - b.lo || a.k - b.k);
  // Split at any large empty void (> 4 m) along the widest axis first so disjoint
  // architectural parts (e.g. podium vs rooftop penthouse) never share a leaf cluster.
  let splitIdx = -1;
  let runningMax = order[0].hi;
  let bestGap = 4.0;
  for (let i = 1; i < order.length; i++) {
    const gap = order[i].lo - runningMax;
    if (gap > bestGap) {
      bestGap = gap;
      splitIdx = i;
    }
    if (order[i].hi > runningMax) runningMax = order[i].hi;
  }
  const mid = splitIdx > 0 ? splitIdx : (order.length >> 1);
  splitTriangles(src, order.slice(0, mid).map((o) => o.id), maxTris, out);
  splitTriangles(src, order.slice(mid).map((o) => o.id), maxTris, out);
}

function mergeMeshes(meshes: readonly RawTriMesh[]): RawTriMesh {
  let vTotal = 0, iTotal = 0;
  for (const m of meshes) { vTotal += m.positions.length / 3; iTotal += m.indices.length; }
  const positions = new Float32Array(vTotal * 3);
  const normals = new Float32Array(vTotal * 3);
  const uvs = new Float32Array(vTotal * 2);
  const indices = new Uint32Array(iTotal);
  let vOff = 0, iOff = 0;
  for (const m of meshes) {
    positions.set(m.positions, vOff * 3);
    normals.set(m.normals, vOff * 3);
    uvs.set(m.uvs, vOff * 2);
    for (let k = 0; k < m.indices.length; k++) indices[iOff + k] = m.indices[k] + vOff;
    vOff += m.positions.length / 3;
    iOff += m.indices.length;
  }
  return { materialId: meshes[0].materialId, positions, normals, uvs, indices };
}

/**
 * Find vertices lying on open mesh boundary edges (edges referenced by only 1 triangle).
 * Pinning these boundary vertices during parent simplification preserves shared seams
 * between neighboring clusters and prevents cross-LOD cracks.
 */
function findBoundaryVertexMask(vCount: number, indices: Uint32Array): Uint8Array {
  const edgeCounts = new Map<string, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const tri = [indices[i], indices[i + 1], indices[i + 2]];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
    }
  }
  const mask = new Uint8Array(vCount);
  for (const [key, count] of edgeCounts) {
    if (count === 1) {
      const sep = key.indexOf(':');
      mask[Number(key.slice(0, sep))] = 1;
      mask[Number(key.slice(sep + 1))] = 1;
    }
  }
  return mask;
}

/** Build a slim corner-pier + cornice frame proxy for sparse structural frames (mullions/trusses)
 * so coarse LODs & device-loss fallbacks never swallow solid walls or curtain glass inside! */
function buildPerimeterFrameProxy(group: readonly TempNode[], materialId: number): RawTriMesh {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const pushFace = (o: Vec3, u: Vec3, v: Vec3, n: Vec3): void => {
    const base = pos.length / 3;
    const pts: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [fu, fv] of pts) {
      pos.push(o[0] + u[0] * fu + v[0] * fv, o[1] + u[1] * fu + v[1] * fv, o[2] + u[2] * fu + v[2] * fv);
      nrm.push(n[0], n[1], n[2]);
      uv.push(fu, fv);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const pushBox = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void => {
    const sx = Math.max(0.05, x1 - x0);
    const sy = Math.max(0.05, y1 - y0);
    const sz = Math.max(0.05, z1 - z0);
    pushFace([x0, y0, z1], [sx, 0, 0], [0, sy, 0], [0, 0, 1]);
    pushFace([x1, y0, z0], [-sx, 0, 0], [0, sy, 0], [0, 0, -1]);
    pushFace([x1, y0, z1], [0, 0, -sz], [0, sy, 0], [1, 0, 0]);
    pushFace([x0, y0, z0], [0, 0, sz], [0, sy, 0], [-1, 0, 0]);
    pushFace([x0, y1, z1], [sx, 0, 0], [0, 0, -sz], [0, 1, 0]);
    pushFace([x0, y0, z0], [sx, 0, 0], [0, 0, sz], [0, -1, 0]);
  };
  const ub = unionBounds(group.map((g) => g.bounds));
  const [x0, y0, z0] = ub.min;
  const [x1, y1, z1] = ub.max;
  const sx = Math.max(0.2, x1 - x0);
  const sy = Math.max(0.2, y1 - y0);
  const sz = Math.max(0.2, z1 - z0);
  const pierT = Math.min(0.65, Math.max(0.18, Math.min(sx, sz) * 0.045));
  const capH = Math.min(0.85, Math.max(0.25, sy * 0.035));
  // 4 corner piers + bottom sill collar + top cornice cap (6 solid boxes = 72 tris max).
  pushBox(x0, y0, z0, x0 + pierT, y1, z0 + pierT);
  pushBox(x1 - pierT, y0, z0, x1, y1, z0 + pierT);
  pushBox(x0, y0, z1 - pierT, x0 + pierT, y1, z1);
  pushBox(x1 - pierT, y0, z1 - pierT, x1, y1, z1);
  pushBox(x0, y0, z0, x1, y0 + capH, z1);
  pushBox(x0, y1 - capH, z0, x1, y1, z1);
  return {
    materialId,
    positions: new Float32Array(pos),
    normals: new Float32Array(nrm),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(idx),
  };
}

/** Build a crisp watertight 12-triangle box proxy per child cluster (solid normals & UVs). */
function buildChildBoxesProxy(group: readonly TempNode[], materialId: number): RawTriMesh {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const pushFace = (
    o: Vec3, u: Vec3, v: Vec3, n: Vec3,
  ): void => {
    const base = pos.length / 3;
    const pts: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [fu, fv] of pts) {
      pos.push(o[0] + u[0] * fu + v[0] * fv, o[1] + u[1] * fu + v[1] * fv, o[2] + u[2] * fu + v[2] * fv);
      nrm.push(n[0], n[1], n[2]);
      uv.push(fu, fv);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const boxes = group.length > 0 ? group.map((g) => g.bounds) : [];
  for (const b of boxes) {
    const [x0, y0, z0] = b.min;
    const [x1, y1, z1] = b.max;
    const sx = Math.max(0.05, x1 - x0);
    const sy = Math.max(0.05, y1 - y0);
    const sz = Math.max(0.05, z1 - z0);
    // Outward CCW faces
    pushFace([x0, y0, z1], [sx, 0, 0], [0, sy, 0], [0, 0, 1]);
    pushFace([x1, y0, z0], [-sx, 0, 0], [0, sy, 0], [0, 0, -1]);
    pushFace([x1, y0, z1], [0, 0, -sz], [0, sy, 0], [1, 0, 0]);
    pushFace([x0, y0, z0], [0, 0, sz], [0, sy, 0], [-1, 0, 0]);
    pushFace([x0, y1, z1], [sx, 0, 0], [0, 0, -sz], [0, 1, 0]);
    pushFace([x0, y0, z0], [sx, 0, 0], [0, 0, sz], [0, -1, 0]);
  }
  return {
    materialId,
    positions: new Float32Array(pos),
    normals: new Float32Array(nrm),
    uvs: new Float32Array(uv),
    indices: new Uint32Array(idx),
  };
}

/** Total surface area of a triangle mesh (used to reject collapsing voxel shreds). */
function meshSurfaceArea(mesh: RawTriMesh): number {
  let area = 0;
  const p = mesh.positions, idx = mesh.indices;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const abx = p[b] - p[a], aby = p[b + 1] - p[a + 1], abz = p[b + 2] - p[a + 2];
    const acx = p[c] - p[a], acy = p[c + 1] - p[a + 1], acz = p[c + 2] - p[a + 2];
    const cx = aby * acz - abz * acy;
    const cy = abz * acx - abx * acz;
    const cz = abx * acy - aby * acx;
    area += 0.5 * Math.hypot(cx, cy, cz);
  }
  return area;
}

/**
 * Deterministic 3D voxel vertex clustering simplification with boundary-edge pinning.
 * When aggressive clustering collapses too much surface area (shredding thin architectural
 * walls/mullions into floating slices), falls back cleanly to watertight solid child-AABB
 * HLOD boxes so far cuts and device-loss fallbacks always hold a solid silhouette!
 */
function simplifyByVoxelClustering(
  merged: RawTriMesh,
  bounds: StrataBounds,
  targetMaxTris: number,
  group?: readonly TempNode[],
  pinBoundaries = true,
  proxyKind: 'solid' | 'frame' = 'solid',
): { mesh: RawTriMesh; measuredError: number; maxBoundaryDrift: number } {
  const inputTris = merged.indices.length / 3;
  const dx = bounds.max[0] - bounds.min[0];
  const dy = bounds.max[1] - bounds.min[1];
  const dz = bounds.max[2] - bounds.min[2];
  const extent = Math.max(dx, dy, dz, 1e-3);
  const vCountAll = merged.positions.length / 3;
  const isBoundary = pinBoundaries ? findBoundaryVertexMask(vCountAll, merged.indices) : new Uint8Array(vCountAll);

  const attempt = (cellSize: number, lockBorder: boolean): { mesh: RawTriMesh; measuredError: number; maxBoundaryDrift: number } => {
    const cellMap = new Map<string, number>();
    const sumP: number[] = [];
    const sumN: number[] = [];
    const sumU: number[] = [];
    const cnt: number[] = [];
    const pinSumP: number[] = [];
    const pinCnt: number[] = [];
    const vCount = merged.positions.length / 3;
    const vToCell = new Int32Array(vCount);
    for (let v = 0; v < vCount; v++) {
      const px = merged.positions[v * 3];
      const py = merged.positions[v * 3 + 1];
      const pz = merged.positions[v * 3 + 2];
      const gx = Math.floor((px - bounds.min[0]) / cellSize);
      const gy = Math.floor((py - bounds.min[1]) / cellSize);
      const gz = Math.floor((pz - bounds.min[2]) / cellSize);
      const key = `${gx},${gy},${gz}`;
      let cid = cellMap.get(key);
      if (cid === undefined) {
        cid = cnt.length;
        cellMap.set(key, cid);
        sumP.push(0, 0, 0);
        sumN.push(0, 0, 0);
        sumU.push(0, 0);
        cnt.push(0);
        pinSumP.push(0, 0, 0);
        pinCnt.push(0);
      }
      vToCell[v] = cid;
      sumP[cid * 3] += px; sumP[cid * 3 + 1] += py; sumP[cid * 3 + 2] += pz;
      sumN[cid * 3] += merged.normals[v * 3]; sumN[cid * 3 + 1] += merged.normals[v * 3 + 1]; sumN[cid * 3 + 2] += merged.normals[v * 3 + 2];
      sumU[cid * 2] += merged.uvs[v * 2]; sumU[cid * 2 + 1] += merged.uvs[v * 2 + 1];
      cnt[cid]++;
      if (lockBorder && isBoundary[v]) {
        pinSumP[cid * 3] += px; pinSumP[cid * 3 + 1] += py; pinSumP[cid * 3 + 2] += pz;
        pinCnt[cid]++;
      }
    }
    const repPos = new Float32Array(cnt.length * 3);
    const repNrm = new Float32Array(cnt.length * 3);
    const repUv = new Float32Array(cnt.length * 2);
    for (let c = 0; c < cnt.length; c++) {
      // Anchor cell representative to pinned boundary vertices when present (prevents seam shrink!).
      if (lockBorder && pinCnt[c] > 0) {
        const invP = 1 / pinCnt[c];
        repPos[c * 3] = pinSumP[c * 3] * invP;
        repPos[c * 3 + 1] = pinSumP[c * 3 + 1] * invP;
        repPos[c * 3 + 2] = pinSumP[c * 3 + 2] * invP;
      } else {
        const inv = 1 / cnt[c];
        repPos[c * 3] = sumP[c * 3] * inv;
        repPos[c * 3 + 1] = sumP[c * 3 + 1] * inv;
        repPos[c * 3 + 2] = sumP[c * 3 + 2] * inv;
      }
      const invN = 1 / cnt[c];
      const nx = sumN[c * 3], ny = sumN[c * 3 + 1], nz = sumN[c * 3 + 2];
      const nl = Math.hypot(nx, ny, nz) || 1;
      repNrm[c * 3] = nx / nl; repNrm[c * 3 + 1] = ny / nl; repNrm[c * 3 + 2] = nz / nl;
      repUv[c * 2] = sumU[c * 2] * invN;
      repUv[c * 2 + 1] = sumU[c * 2 + 1] * invN;
    }
    // Deduplicate collapsed triangles and track max displacement from every original vertex
    const seenTris = new Set<string>();
    const kept: number[] = [];
    for (let i = 0; i < merged.indices.length; i += 3) {
      const a = vToCell[merged.indices[i]];
      const b = vToCell[merged.indices[i + 1]];
      const c = vToCell[merged.indices[i + 2]];
      if (a === b || b === c || a === c) continue;
      const s0 = Math.min(a, b, c), s2 = Math.max(a, b, c), s1 = a + b + c - s0 - s2;
      const tk = `${s0},${s1},${s2}`;
      if (seenTris.has(tk)) continue;
      seenTris.add(tk);
      kept.push(a, b, c);
    }
    let maxErr = 0;
    let maxBoundaryDrift = 0;
    for (let v = 0; v < vCount; v++) {
      const c = vToCell[v];
      const err = Math.hypot(
        merged.positions[v * 3] - repPos[c * 3],
        merged.positions[v * 3 + 1] - repPos[c * 3 + 1],
        merged.positions[v * 3 + 2] - repPos[c * 3 + 2],
      );
      if (err > maxErr) maxErr = err;
      if (isBoundary[v] && err > maxBoundaryDrift) maxBoundaryDrift = err;
    }
    if (kept.length === 0) {
      return {
        mesh: merged,
        measuredError: extent * 0.08,
        maxBoundaryDrift: 0,
      };
    }
    const used = new Map<number, number>();
    const outP: number[] = [], outN: number[] = [], outU: number[] = [];
    const outIdx = new Uint32Array(kept.length);
    for (let i = 0; i < kept.length; i++) {
      const oldC = kept[i];
      let nc = used.get(oldC);
      if (nc === undefined) {
        nc = outP.length / 3;
        used.set(oldC, nc);
        outP.push(repPos[oldC * 3], repPos[oldC * 3 + 1], repPos[oldC * 3 + 2]);
        outN.push(repNrm[oldC * 3], repNrm[oldC * 3 + 1], repNrm[oldC * 3 + 2]);
        outU.push(repUv[oldC * 2], repUv[oldC * 2 + 1]);
      }
      outIdx[i] = nc;
    }
    return {
      mesh: {
        materialId: merged.materialId,
        positions: new Float32Array(outP),
        normals: new Float32Array(outN),
        uvs: new Float32Array(outU),
        indices: outIdx,
      },
      measuredError: Math.max(maxErr, cellSize * 0.25),
      maxBoundaryDrift,
    };
  };

  // Detect large empty void between child clusters (e.g. podium vs rooftop penthouse):
  // never let voxel clustering stretch triangles across empty air or merge them into one giant box.
  const hasLargeVoid = (() => {
    if (!group || group.length < 2) return false;
    for (let axis = 0; axis < 3; axis++) {
      const sorted = [...group].sort((a, b) => a.bounds.min[axis] - b.bounds.min[axis]);
      let reach = sorted[0].bounds.max[axis];
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].bounds.min[axis] - reach > 8.0) return true;
        if (sorted[i].bounds.max[axis] > reach) reach = sorted[i].bounds.max[axis];
      }
    }
    return false;
  })();

  if (inputTris <= targetMaxTris && !hasLargeVoid) {
    return { mesh: merged, measuredError: Math.max(1e-3, extent * 0.004), maxBoundaryDrift: 0 };
  }

  const srcArea = Math.max(1e-3, meshSurfaceArea(merged));
  const useSolidFallback = (candidate: { mesh: RawTriMesh; measuredError: number; maxBoundaryDrift: number }) => {
    if (!group || group.length === 0) return candidate;
    const candArea = meshSurfaceArea(candidate.mesh);
    // Reject collapsed/shredded voxel shells that lose >30% surface area or bridge large empty voids.
    if (hasLargeVoid || candArea < srcArea * 0.72 || candidate.mesh.indices.length / 3 < Math.min(12, targetMaxTris)) {
      // Sparse structural frames keep a slim perimeter pier/cap cage so glass remains visible inside.
      const proxy = proxyKind === 'frame'
        ? buildPerimeterFrameProxy(group, merged.materialId)
        : buildChildBoxesProxy(group, merged.materialId);
      const ext = Math.max(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]);
      return {
        mesh: proxy,
        measuredError: Math.max(candidate.measuredError, ext * 0.045),
        maxBoundaryDrift: 0,
      };
    }
    return candidate;
  };

  let best = attempt(extent * 0.025, true);
  for (let step = 0; step < 12; step++) {
    const outTris = best.mesh.indices.length / 3;
    if (outTris <= targetMaxTris && outTris > 0) return useSolidFallback(best);
    const cellSize = extent * (0.04 * Math.pow(1.42, step));
    const cand = attempt(cellSize, true);
    if (cand.mesh.indices.length > 0) best = cand;
    if (best.mesh.indices.length / 3 <= targetMaxTris) return useSolidFallback(best);
  }
  return useSolidFallback(best);
}

/** Spatially group clusters into batches of at most `branchFactor` along the widest axis,
 * breaking groups at large empty voids so disjoint parts (e.g. podium vs rooftop penthouse)
 * never merge into one giant proxy box spanning empty air! */
function groupSpatially(nodes: TempNode[], branchFactor: number): TempNode[][] {
  if (nodes.length <= 2) return [nodes];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const n of nodes) {
    const s = n.bounds.sphere;
    if (s[0] < minX) minX = s[0]; if (s[0] > maxX) maxX = s[0];
    if (s[1] < minY) minY = s[1]; if (s[1] > maxY) maxY = s[1];
    if (s[2] < minZ) minZ = s[2]; if (s[2] > maxZ) maxZ = s[2];
  }
  const ex = maxX - minX, ey = maxY - minY, ez = maxZ - minZ;
  const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
  const sorted = [...nodes].sort((a, b) => a.bounds.sphere[axis] - b.bounds.sphere[axis]);
  const groups: TempNode[][] = [];
  let cur: TempNode[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const node = sorted[i];
    if (cur.length > 0) {
      const prev = cur[cur.length - 1];
      const gap = node.bounds.min[axis] - prev.bounds.max[axis];
      if (cur.length >= branchFactor || gap > 8.0) {
        groups.push(cur);
        cur = [];
      }
    }
    cur.push(node);
  }
  if (cur.length > 0) groups.push(cur);
  // Guarantee forward progress if every node was isolated by > 8 m voids.
  if (groups.every((g) => g.length === 1)) {
    return [sorted.slice(0, Math.min(2, sorted.length)), ...sorted.slice(2).map((x) => [x])];
  }
  // Avoid merging a singleton back across a large void (> 8 m); only merge close singletons.
  if (groups.length >= 2 && groups[groups.length - 1].length === 1 && groups[groups.length - 2].length < branchFactor) {
    const prevGroup = groups[groups.length - 2];
    const single = groups[groups.length - 1][0];
    const gap = single.bounds.min[axis] - prevGroup[prevGroup.length - 1].bounds.max[axis];
    if (gap <= 8.0) {
      prevGroup.push(single);
      groups.pop();
    }
  }
  return groups;
}

/** Build a complete Strata bounded mesh cluster asset from multi-material source parts. */
export function buildStrataAsset(
  parts: readonly StrataSourcePart[],
  opts: StrataBuildOptions = {},
): StrataAsset {
  const maxTris = Math.max(16, Math.min(2048, opts.maxTrisPerCluster ?? 128));
  const branchFactor = Math.max(2, Math.min(8, opts.branchFactor ?? 4));
  const materials: StrataMaterial[] = [];
  const roots: TempNode[] = [];

  parts.forEach((part, materialId) => {
    materials.push({ id: materialId, ...part.material });
    const vCount = part.positions.length / 3;
    const raw: RawTriMesh = {
      materialId,
      positions: new Float32Array(part.positions),
      normals: part.normals ? new Float32Array(part.normals) : computeNormals(part.positions, part.indices),
      uvs: part.uvs ? new Float32Array(part.uvs) : new Float32Array(vCount * 2),
      indices: new Uint32Array(part.indices),
    };
    const triCount = raw.indices.length / 3;
    if (triCount === 0) return;
    const triIds = Array.from({ length: triCount }, (_, i) => i);
    const leavesRaw: RawTriMesh[] = [];
    splitTriangles(raw, triIds, maxTris, leavesRaw);

    let levelNodes: TempNode[] = leavesRaw.map((mesh) => ({
      level: 0,
      materialId,
      mesh,
      bounds: computeBoundsFromPositions(mesh.positions),
      error: 0,
      children: [],
    }));

    let level = 1;
    while (levelNodes.length > 1) {
      const groups = groupSpatially(levelNodes, branchFactor);
      const nextLevel: TempNode[] = [];
      for (const group of groups) {
        if (group.length === 1) {
          nextLevel.push(group[0]);
          continue;
        }
        const merged = mergeMeshes(group.map((g) => g.mesh));
        const bounds = unionBounds(group.map((g) => g.bounds));
        const { mesh, measuredError } = simplifyByVoxelClustering(merged, bounds, maxTris, group, true, part.proxyKind ?? 'solid');
        let maxChildErr = 0;
        for (const c of group) if (c.error > maxChildErr) maxChildErr = c.error;
        // Strictly monotonic error ensures parent->child cuts stay consistent & crack-free
        const error = Math.max(measuredError, maxChildErr * 1.05 + 1e-3);
        nextLevel.push({
          level,
          materialId,
          mesh,
          bounds,
          error,
          children: group,
        });
      }
      levelNodes = nextLevel;
      level++;
    }
    roots.push(levelNodes[0]);
  });

  // Assign contiguous IDs via BFS so EVERY parent's children sit in [childStart, childStart + childCount).
  const orderedNodes: TempNode[] = [];
  const parentIds: number[] = [];
  const childStarts: number[] = [];
  const childCounts: number[] = [];
  const rootIds: number[] = [];
  const queue: number[] = [];

  for (const r of roots) {
    const id = orderedNodes.length;
    orderedNodes.push(r);
    parentIds.push(-1);
    childStarts.push(0);
    childCounts.push(0);
    rootIds.push(id);
    queue.push(id);
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const pid = queue[qi];
    const node = orderedNodes[pid];
    if (node.children.length === 0) continue;
    childStarts[pid] = orderedNodes.length;
    childCounts[pid] = node.children.length;
    for (const ch of node.children) {
      const cid = orderedNodes.length;
      orderedNodes.push(ch);
      parentIds.push(pid);
      childStarts.push(0);
      childCounts.push(0);
      queue.push(cid);
    }
  }

  let needsUint32 = Boolean(opts.forceUint32);
  if (!needsUint32) {
    for (const n of orderedNodes) {
      if (n.mesh.positions.length / 3 > 65535) { needsUint32 = true; break; }
    }
  }
  const indexFormat: 'uint16' | 'uint32' = needsUint32 ? 'uint32' : 'uint16';
  const indexBytes = indexFormat === 'uint32' ? 4 : 2;

  // Compute packed byte offsets
  let totalBytes = 0;
  const clusterOffsets: { byteOffset: number; indexByteOffset: number; byteLength: number }[] = [];
  for (const n of orderedNodes) {
    const vCount = n.mesh.positions.length / 3;
    const iCount = n.mesh.indices.length;
    const vBytes = vCount * STRATA_VERTEX_STRIDE;
    const iBytes = iCount * indexBytes;
    const byteLength = align4(vBytes + iBytes);
    clusterOffsets.push({ byteOffset: totalBytes, indexByteOffset: vBytes, byteLength });
    totalBytes += byteLength;
  }

  const binary = new Uint8Array(totalBytes);
  const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength);
  const clusters: StrataCluster[] = [];

  for (let id = 0; id < orderedNodes.length; id++) {
    const n = orderedNodes[id];
    const off = clusterOffsets[id];
    const vCount = n.mesh.positions.length / 3;
    const iCount = n.mesh.indices.length;
    let w = off.byteOffset;
    for (let v = 0; v < vCount; v++) {
      view.setFloat32(w, n.mesh.positions[v * 3], true);
      view.setFloat32(w + 4, n.mesh.positions[v * 3 + 1], true);
      view.setFloat32(w + 8, n.mesh.positions[v * 3 + 2], true);
      view.setFloat32(w + 12, n.mesh.normals[v * 3], true);
      view.setFloat32(w + 16, n.mesh.normals[v * 3 + 1], true);
      view.setFloat32(w + 20, n.mesh.normals[v * 3 + 2], true);
      view.setFloat32(w + 24, n.mesh.uvs[v * 2], true);
      view.setFloat32(w + 28, n.mesh.uvs[v * 2 + 1], true);
      w += STRATA_VERTEX_STRIDE;
    }
    let iw = off.byteOffset + off.indexByteOffset;
    if (indexFormat === 'uint32') {
      for (let i = 0; i < iCount; i++) { view.setUint32(iw, n.mesh.indices[i], true); iw += 4; }
    } else {
      for (let i = 0; i < iCount; i++) { view.setUint16(iw, n.mesh.indices[i], true); iw += 2; }
    }
    clusters.push({
      id,
      level: n.level,
      parent: parentIds[id],
      childStart: childStarts[id],
      childCount: childCounts[id],
      materialId: n.materialId,
      bounds: n.bounds,
      error: n.error,
      byteOffset: off.byteOffset,
      byteLength: off.byteLength,
      indexByteOffset: off.indexByteOffset,
      vertexCount: vCount,
      indexCount: iCount,
      triangleCount: iCount / 3,
    });
  }

  return {
    version: STRATA_VERSION,
    name: opts.name ?? 'strata-asset',
    units: 'meters',
    upAxis: 'Y',
    colorSpace: 'linear-srgb',
    vertexStrideBytes: STRATA_VERTEX_STRIDE,
    indexFormat,
    bounds: unionBounds(roots.map((r) => r.bounds)),
    rootIds,
    materials,
    clusters,
    totalBytes,
    binary,
  };
}

/** Extract JSON-serializable manifest (without binary payload). */
export function encodeStrataManifest(asset: StrataAsset): StrataManifest {
  const { binary: _bin, ...manifest } = asset;
  void _bin;
  return manifest;
}

/** Decode and validate a Strata manifest JSON string/object. */
export function decodeStrataManifest(raw: string | StrataManifest): StrataManifest {
  const m: StrataManifest = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (m.version !== STRATA_VERSION) {
    throw new Error(`Unsupported Strata version: ${String((m as { version?: unknown }).version)}`);
  }
  if (!Array.isArray(m.clusters) || !Array.isArray(m.rootIds)) {
    throw new Error('Invalid Strata manifest: missing clusters or rootIds');
  }
  return m;
}

/** Slice and unpack one cluster directly from its `[byteOffset, byteOffset + byteLength)` range. */
export function readClusterGeometry(asset: StrataAsset, clusterId: number): StrataClusterGeometry {
  const c = asset.clusters[clusterId];
  if (!c) throw new RangeError(`Cluster ${clusterId} out of range`);
  if (c.byteOffset + c.byteLength > asset.binary.byteLength) {
    throw new RangeError(`Cluster ${clusterId} byte range exceeds binary size`);
  }
  const view = new DataView(asset.binary.buffer, asset.binary.byteOffset + c.byteOffset, c.byteLength);
  const positions = new Float32Array(c.vertexCount * 3);
  const normals = new Float32Array(c.vertexCount * 3);
  const uvs = new Float32Array(c.vertexCount * 2);
  let r = 0;
  for (let v = 0; v < c.vertexCount; v++) {
    positions[v * 3] = view.getFloat32(r, true);
    positions[v * 3 + 1] = view.getFloat32(r + 4, true);
    positions[v * 3 + 2] = view.getFloat32(r + 8, true);
    normals[v * 3] = view.getFloat32(r + 12, true);
    normals[v * 3 + 1] = view.getFloat32(r + 16, true);
    normals[v * 3 + 2] = view.getFloat32(r + 20, true);
    uvs[v * 2] = view.getFloat32(r + 24, true);
    uvs[v * 2 + 1] = view.getFloat32(r + 28, true);
    r += asset.vertexStrideBytes;
  }
  const indices = asset.indexFormat === 'uint32' ? new Uint32Array(c.indexCount) : new Uint16Array(c.indexCount);
  let ir = c.indexByteOffset;
  if (asset.indexFormat === 'uint32') {
    for (let i = 0; i < c.indexCount; i++) { indices[i] = view.getUint32(ir, true); ir += 4; }
  } else {
    for (let i = 0; i < c.indexCount; i++) { indices[i] = view.getUint16(ir, true); ir += 2; }
  }
  return { positions, normals, uvs, indices };
}

// ── Static Architectural Tower Fixture (Multi-Material, World Metres, Y Up) ──

interface BoxBuilder {
  pos: number[];
  nrm: number[];
  uv: number[];
  idx: number[];
}

function makeBoxBuilder(): BoxBuilder {
  return { pos: [], nrm: [], uv: [], idx: [] };
}

function addSubdividedBox(
  b: BoxBuilder,
  cx: number, cy: number, cz: number,
  sx: number, sy: number, sz: number,
  segsX: number, segsY: number, segsZ: number,
): void {
  const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  const pushFace = (
    origin: Vec3, uVec: Vec3, vVec: Vec3, normal: Vec3,
    nu: number, nv: number, uScale: number, vScale: number,
  ): void => {
    const base = b.pos.length / 3;
    for (let j = 0; j <= nv; j++) {
      const fv = j / nv;
      for (let i = 0; i <= nu; i++) {
        const fu = i / nu;
        b.pos.push(
          origin[0] + uVec[0] * fu + vVec[0] * fv,
          origin[1] + uVec[1] * fu + vVec[1] * fv,
          origin[2] + uVec[2] * fu + vVec[2] * fv,
        );
        b.nrm.push(normal[0], normal[1], normal[2]);
        b.uv.push(fu * uScale, fv * vScale);
      }
    }
    const row = nu + 1;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = base + j * row + i;
        b.idx.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
      }
    }
  };
  // +Z, -Z, +X, -X, +Y, -Y
  pushFace([cx - hx, cy - hy, cz + hz], [sx, 0, 0], [0, sy, 0], [0, 0, 1], segsX, segsY, sx * 0.25, sy * 0.25);
  pushFace([cx + hx, cy - hy, cz - hz], [-sx, 0, 0], [0, sy, 0], [0, 0, -1], segsX, segsY, sx * 0.25, sy * 0.25);
  pushFace([cx + hx, cy - hy, cz + hz], [0, 0, -sz], [0, sy, 0], [1, 0, 0], segsZ, segsY, sz * 0.25, sy * 0.25);
  pushFace([cx - hx, cy - hy, cz - hz], [0, 0, sz], [0, sy, 0], [-1, 0, 0], segsZ, segsY, sz * 0.25, sy * 0.25);
  pushFace([cx - hx, cy + hy, cz + hz], [sx, 0, 0], [0, 0, -sz], [0, 1, 0], segsX, segsZ, sx * 0.25, sz * 0.25);
  pushFace([cx - hx, cy - hy, cz - hz], [sx, 0, 0], [0, 0, sz], [0, -1, 0], segsX, segsZ, sx * 0.25, sz * 0.25);
}

/**
 * Generates one static multi-material architectural high-rise tower (base at y = 0,
 * ~92 m tall including crown & spire) suitable for Strata clustering & LOD benchmarks.
 */
export function buildStaticTowerFixture(floors = 18): StrataSourcePart[] {
  const concrete = makeBoxBuilder();
  const spandrels = makeBoxBuilder();
  const mullions = makeBoxBuilder();
  const glass = makeBoxBuilder();

  const floorH = 3.8;
  const podiumH = 8.4;
  // Podium plinth, colonnade piers, and wide podium cap (grouped into architectural_concrete so
  // the wider 27x23 m podium lip never expands the narrower 18x14 m facade mullion frame cage).
  addSubdividedBox(concrete, 0, podiumH * 0.5, 0, 26, podiumH, 22, 6, 3, 6);
  for (let px = -11; px <= 11; px += 4.4) {
    addSubdividedBox(concrete, px, podiumH * 0.5, 11.4, 0.9, podiumH, 1.0, 2, 4, 2);
    addSubdividedBox(concrete, px, podiumH * 0.5, -11.4, 0.9, podiumH, 1.0, 2, 4, 2);
  }
  addSubdividedBox(concrete, 0, podiumH + 0.35, 0, 27, 0.7, 23, 6, 1, 6);

  // Main tower shaft with setback crown
  for (let f = 0; f < floors; f++) {
    const setback = f >= floors - 4 ? 0.82 : 1.0;
    const w = 18.0 * setback;
    const d = 14.0 * setback;
    const y0 = podiumH + 0.7 + f * floorH;
    const yc = y0 + floorH * 0.5;
    // Recessed curtain-wall glass core
    addSubdividedBox(glass, 0, yc, 0, w - 0.5, floorH - 0.35, d - 0.5, 6, 2, 5);
    // Floor slab spandrel band (separated as proxyKind:'frame' so far/device-loss cuts keep blue glass visible!)
    addSubdividedBox(spandrels, 0, y0 + 0.25, 0, w + 0.35, 0.5, d + 0.35, 6, 1, 5);
    // Structural facade mullions & fins
    const baysX = setback < 1 ? 4 : 6;
    for (let i = 0; i <= baysX; i++) {
      const mx = -w * 0.5 + (i / baysX) * w;
      addSubdividedBox(mullions, mx, yc, d * 0.5 + 0.12, 0.26, floorH, 0.34, 1, 2, 1);
      addSubdividedBox(mullions, mx, yc, -d * 0.5 - 0.12, 0.26, floorH, 0.34, 1, 2, 1);
    }
    const baysZ = setback < 1 ? 3 : 5;
    for (let i = 0; i <= baysZ; i++) {
      const mz = -d * 0.5 + (i / baysZ) * d;
      addSubdividedBox(mullions, w * 0.5 + 0.12, yc, mz, 0.34, floorH, 0.26, 1, 2, 1);
      addSubdividedBox(mullions, -w * 0.5 - 0.12, yc, mz, 0.34, floorH, 0.26, 1, 2, 1);
    }
  }

  // Mechanical penthouse + parapet + spire (keep parapet/spire in architectural_concrete so the
  // bronze_mullion frame cage hugs the exact 18x14 m shaft height and never floats above the roof).
  const topY = podiumH + 0.7 + floors * floorH;
  addSubdividedBox(concrete, 0, topY + 2.4, 0, 10.5, 4.8, 8.5, 4, 2, 4);
  addSubdividedBox(concrete, 0, topY + 0.65, 0, 15.2, 1.3, 12.0, 4, 1, 4);
  addSubdividedBox(concrete, 0, topY + 9.2, 0, 0.7, 9.0, 0.7, 2, 6, 2);

  return [
    {
      material: { name: 'architectural_concrete', baseColor: [0.46, 0.44, 0.41], roughness: 0.84, metalness: 0.04 },
      positions: new Float32Array(concrete.pos),
      normals: new Float32Array(concrete.nrm),
      uvs: new Float32Array(concrete.uv),
      indices: new Uint32Array(concrete.idx),
    },
    {
      material: { name: 'concrete_spandrel', baseColor: [0.46, 0.44, 0.41], roughness: 0.84, metalness: 0.04 },
      proxyKind: 'frame',
      positions: new Float32Array(spandrels.pos),
      normals: new Float32Array(spandrels.nrm),
      uvs: new Float32Array(spandrels.uv),
      indices: new Uint32Array(spandrels.idx),
    },
    {
      material: { name: 'bronze_mullion', baseColor: [0.18, 0.16, 0.14], roughness: 0.36, metalness: 0.85 },
      proxyKind: 'frame',
      positions: new Float32Array(mullions.pos),
      normals: new Float32Array(mullions.nrm),
      uvs: new Float32Array(mullions.uv),
      indices: new Uint32Array(mullions.idx),
    },
    {
      material: { name: 'curtain_glass', baseColor: [0.12, 0.22, 0.30], roughness: 0.08, metalness: 0.12 },
      positions: new Float32Array(glass.pos),
      normals: new Float32Array(glass.nrm),
      uvs: new Float32Array(glass.uv),
      indices: new Uint32Array(glass.idx),
    },
  ];
}

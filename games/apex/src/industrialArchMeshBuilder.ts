// games/apex/src/industrialArchMeshBuilder.ts
//
// Pure, zero-Three.js indexed mesh batch builder for Apex's 200 Industrial, Warehouse, Logistics,
// Port & Rail buildings (IND-001..IND-100 + WHS-001..WHS-100).
// Merges indexed geometry per `(district|matId)` bucket to minimize draw calls on Intel Arc & mobile.

import { buildPartSingleLod } from '../../../playkit/parts/build';
import type { PartMaterial } from '../../../playkit/parts/materials';
import type { GpuTier, PartRecipe } from '../../../playkit/parts/types';

export type IndustrialLodProfile = 'high' | 'mid' | 'low';

export interface PersistentIndustrialEntry {
  id: string;
  slug: string;
  collection: 'industrial_100' | 'warehouse_port_rail_100';
  zone: string;
  name: string;
  archetype: string;
  district: 'ironworks' | 'harbor';
  sector: string;
  x: number;
  z: number;
  rotY: number;
  w: number;
  d: number;
  h: number;
  approxHeightM: number;
  circuitDist: number;
  recipe: PartRecipe;
}

export interface PersistentIndustrialPlan {
  version: number;
  persistent: boolean;
  stats: {
    industrialCount: number;
    warehousePortRailCount: number;
    totalBuildings: number;
    ironworksPlaced: number;
    harborPlaced: number;
    unplaced: number;
  };
  buildings: PersistentIndustrialEntry[];
}

export interface IndustrialChunkPayload {
  key: string;
  matId: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  cx: number;
  cz: number;
  radius: number;
  triangles: number;
}

export interface IndustrialBuildResult {
  chunks: IndustrialChunkPayload[];
  materials: PartMaterial[];
  triangles: number;
  builtCount: number;
  ms: number;
}

interface Accum {
  matId: string;
  posParts: Float32Array[];
  nrmParts: Float32Array[];
  uvParts: Float32Array[];
  idxParts: Uint32Array[];
  vertCount: number;
  idxCount: number;
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
}

export function selectIndustrialLod(entry: PersistentIndustrialEntry, profile: IndustrialLodProfile): 0 | 1 | 2 {
  if (profile === 'high') return entry.circuitDist < 95 ? 0 : entry.circuitDist < 220 ? 1 : 2;
  if (profile === 'mid') return entry.circuitDist < 65 ? 0 : entry.circuitDist < 170 ? 1 : 2;
  return entry.circuitDist < 50 ? 1 : 2;
}

export function buildIndustrialBatch(opts: {
  entries: PersistentIndustrialEntry[];
  groundYs: number[];
  partTier: GpuTier;
  lodProfile: IndustrialLodProfile;
}): IndustrialBuildResult {
  const t0 = performance.now();
  const buckets = new Map<string, Accum>();
  const matMap = new Map<string, PartMaterial>();
  const { entries, groundYs, partTier, lodProfile } = opts;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const gy = groundYs[i] ?? 0;
    const lodIdx = selectIndustrialLod(entry, lodProfile);
    const built = buildPartSingleLod(
      { ...entry.recipe, params: { ...entry.recipe.params, includeSubterranean: false } },
      { tier: partTier, lod: lodIdx },
    );
    for (const pm of built.materials) {
      if (!matMap.has(pm.id)) matMap.set(pm.id, pm);
    }

    const cosY = Math.cos(entry.rotY);
    const sinY = Math.sin(entry.rotY);
    const tx = entry.x;
    const tz = entry.z;

    for (const prim of built.prims) {
      if (prim.group === 'subterranean') continue;
      // Group strictly per district × material (~28–36 draws total for ALL 200 buildings, tight frustum & shadow bounds!)
      const key = `${entry.district}|${prim.mat}`;
      let b = buckets.get(key);
      if (!b) {
        b = {
          matId: prim.mat,
          posParts: [], nrmParts: [], uvParts: [], idxParts: [],
          vertCount: 0, idxCount: 0,
          minX: Infinity, minY: Infinity, minZ: Infinity,
          maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity,
        };
        buckets.set(key, b);
      }

      const srcP = prim.positions;
      const srcN = prim.normals;
      const srcU = prim.uvs;
      const srcI = prim.indices;
      const vCount = srcP.length / 3;

      const dstP = new Float32Array(srcP.length);
      const dstN = new Float32Array(srcN.length);
      const dstU = srcU instanceof Float32Array ? srcU.slice() : new Float32Array(srcU);
      const dstI = new Uint32Array(srcI.length);

      for (let v = 0; v < vCount; v++) {
        const px = srcP[v * 3], py = srcP[v * 3 + 1], pz = srcP[v * 3 + 2];
        const wx = px * cosY + pz * sinY + tx;
        const wy = py + gy;
        const wz = -px * sinY + pz * cosY + tz;
        dstP[v * 3] = wx;
        dstP[v * 3 + 1] = wy;
        dstP[v * 3 + 2] = wz;
        if (wx < b.minX) b.minX = wx; if (wx > b.maxX) b.maxX = wx;
        if (wy < b.minY) b.minY = wy; if (wy > b.maxY) b.maxY = wy;
        if (wz < b.minZ) b.minZ = wz; if (wz > b.maxZ) b.maxZ = wz;

        const nx = srcN[v * 3], ny = srcN[v * 3 + 1], nz = srcN[v * 3 + 2];
        dstN[v * 3] = nx * cosY + nz * sinY;
        dstN[v * 3 + 1] = ny;
        dstN[v * 3 + 2] = -nx * sinY + nz * cosY;
      }

      const baseV = b.vertCount;
      for (let k = 0; k < srcI.length; k++) dstI[k] = srcI[k] + baseV;

      b.posParts.push(dstP);
      b.nrmParts.push(dstN);
      b.uvParts.push(dstU);
      b.idxParts.push(dstI);
      b.vertCount += vCount;
      b.idxCount += dstI.length;
    }
  }

  const chunks: IndustrialChunkPayload[] = [];
  let totalTris = 0;
  for (const [key, b] of buckets.entries()) {
    const positions = new Float32Array(b.vertCount * 3);
    const normals = new Float32Array(b.vertCount * 3);
    const uvs = new Float32Array(b.vertCount * 2);
    const indices = new Uint32Array(b.idxCount);
    let pv = 0, uv = 0, iv = 0;
    for (let k = 0; k < b.posParts.length; k++) {
      positions.set(b.posParts[k], pv);
      normals.set(b.nrmParts[k], pv);
      uvs.set(b.uvParts[k], uv);
      indices.set(b.idxParts[k], iv);
      pv += b.posParts[k].length;
      uv += b.uvParts[k].length;
      iv += b.idxParts[k].length;
    }
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const radius = Math.hypot(b.maxX - cx, b.maxY - (b.minY + b.maxY) * 0.5, b.maxZ - cz);
    const triangles = Math.round(b.idxCount / 3);
    totalTris += triangles;
    chunks.push({ key, matId: b.matId, positions, normals, uvs, indices, cx, cz, radius, triangles });
  }

  return {
    chunks,
    materials: [...matMap.values()],
    triangles: totalTris,
    builtCount: entries.length,
    ms: Math.round(performance.now() - t0),
  };
}

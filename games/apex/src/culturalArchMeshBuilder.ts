// games/apex/src/culturalArchMeshBuilder.ts
//
// Zero-Three.js indexed mesh batch builder for Apex's 80 Arts, Culture, Entertainment & Waterfront buildings
// (CUL-001 .. CUL-080). Groups indexed geometry per `sector|matId` (~32 draws total for all 80 cultural landmarks!).

import { buildPartSingleLod } from '../../../playkit/parts/build';
import type { PartMaterial } from '../../../playkit/parts/materials';
import type { GpuTier, PartRecipe } from '../../../playkit/parts/types';

export interface PersistentCulturalEntry {
  id: string;
  slug: string;
  sector: 'opera_marina' | 'museum_gardens' | 'amphitheatre_beach' | 'parklands';
  name: string;
  archetype: string;
  x: number;
  z: number;
  rotY: number;
  w: number;
  d: number;
  h: number;
  circuitDist: number;
  recipe: PartRecipe;
  /** how far its paving runs out in front, to the sides and behind before it meets a street's footway (tools/plan_plaza_aprons.py) */
  apron?: [number, number, number];
}

export interface PersistentCulturalPlan {
  version: number;
  persistent: boolean;
  stats: { totalBuildings: number; unplaced: number; bySector: Record<string, number> };
  buildings: PersistentCulturalEntry[];
}

export interface CulturalChunkPayload {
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

export interface CulturalBuildResult {
  chunks: CulturalChunkPayload[];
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

export function buildCulturalBatch(opts: {
  entries: PersistentCulturalEntry[];
  groundYs: number[];
  partTier: GpuTier;
  lodProfile: 'high' | 'mid' | 'low';
}): CulturalBuildResult {
  const t0 = performance.now();
  const buckets = new Map<string, Accum>();
  const matMap = new Map<string, PartMaterial>();
  const { entries, groundYs, partTier, lodProfile } = opts;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const gy = groundYs[i] ?? 0;
    const isHero = e.archetype === 'opera_glass_vault' || e.archetype === 'sculpted_glass_museum' || e.archetype === 'beaux_arts_museum' || e.archetype === 'botanical_pavilion';
    const lodIdx: 0 | 1 | 2 = lodProfile === 'high'
      ? (isHero || e.circuitDist < 100 ? 0 : 1)
      : lodProfile === 'mid'
        ? (isHero && e.circuitDist < 120 ? 0 : e.circuitDist < 180 ? 1 : 2)
        : (isHero && e.circuitDist < 70 ? 1 : 2);

    const built = buildPartSingleLod(e.recipe, { tier: partTier, lod: lodIdx });
    for (const pm of built.materials) if (!matMap.has(pm.id)) matMap.set(pm.id, pm);

    const cosY = Math.cos(e.rotY);
    const sinY = Math.sin(e.rotY);
    for (const prim of built.prims) {
      const key = prim.mat;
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
      const srcP = prim.positions, srcN = prim.normals, srcU = prim.uvs, srcI = prim.indices;
      const vCount = srcP.length / 3;
      const dstP = new Float32Array(srcP.length);
      const dstN = new Float32Array(srcN.length);
      const dstU = srcU instanceof Float32Array ? srcU.slice() : new Float32Array(srcU);
      const dstI = new Uint32Array(srcI.length);
      for (let v = 0; v < vCount; v++) {
        const px = srcP[v * 3], py = srcP[v * 3 + 1], pz = srcP[v * 3 + 2];
        const wx = px * cosY + pz * sinY + e.x;
        const wy = py + gy;
        const wz = -px * sinY + pz * cosY + e.z;
        dstP[v * 3] = wx; dstP[v * 3 + 1] = wy; dstP[v * 3 + 2] = wz;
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
      b.posParts.push(dstP); b.nrmParts.push(dstN); b.uvParts.push(dstU); b.idxParts.push(dstI);
      b.vertCount += vCount; b.idxCount += dstI.length;
    }
  }

  const chunks: CulturalChunkPayload[] = [];
  let totalTris = 0;
  for (const [key, b] of buckets.entries()) {
    const positions = new Float32Array(b.vertCount * 3);
    const normals = new Float32Array(b.vertCount * 3);
    const uvs = new Float32Array(b.vertCount * 2);
    const indices = new Uint32Array(b.idxCount);
    let pv = 0, uv = 0, iv = 0;
    for (let k = 0; k < b.posParts.length; k++) {
      positions.set(b.posParts[k], pv); normals.set(b.nrmParts[k], pv);
      uvs.set(b.uvParts[k], uv); indices.set(b.idxParts[k], iv);
      pv += b.posParts[k].length; uv += b.uvParts[k].length; iv += b.idxParts[k].length;
    }
    const cx = (b.minX + b.maxX) * 0.5, cz = (b.minZ + b.maxZ) * 0.5;
    const radius = Math.hypot(b.maxX - cx, b.maxY - (b.minY + b.maxY) * 0.5, b.maxZ - cz);
    const triangles = Math.round(b.idxCount / 3);
    totalTris += triangles;
    chunks.push({ key, matId: b.matId, positions, normals, uvs, indices, cx, cz, radius, triangles });
  }
  return { chunks, materials: [...matMap.values()], triangles: totalTris, builtCount: entries.length, ms: Math.round(performance.now() - t0) };
}

/**
 * Time-sliced async version of buildCulturalBatch so building all 80 cultural riverfront buildings
 * never stalls the main thread or triggers browser "Page Unresponsive" warnings.
 */
export async function buildCulturalBatchSliced(
  opts: {
    entries: PersistentCulturalEntry[];
    groundYs: number[];
    partTier: GpuTier;
    lodProfile: 'high' | 'mid' | 'low';
  },
  sliceMs = 10,
): Promise<CulturalBuildResult> {
  const t0 = performance.now();
  const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));
  const buckets = new Map<string, Accum>();
  const matMap = new Map<string, PartMaterial>();
  const { entries, groundYs, partTier, lodProfile } = opts;
  let sliceStart = performance.now();

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const gy = groundYs[i] ?? 0;
    const isHero = e.archetype === 'opera_glass_vault' || e.archetype === 'sculpted_glass_museum' || e.archetype === 'beaux_arts_museum' || e.archetype === 'botanical_pavilion';
    const lodIdx: 0 | 1 | 2 = lodProfile === 'high'
      ? (isHero || e.circuitDist < 100 ? 0 : 1)
      : lodProfile === 'mid'
        ? (isHero && e.circuitDist < 120 ? 0 : e.circuitDist < 180 ? 1 : 2)
        : (isHero && e.circuitDist < 70 ? 1 : 2);

    const built = buildPartSingleLod(e.recipe, { tier: partTier, lod: lodIdx });
    for (const pm of built.materials) if (!matMap.has(pm.id)) matMap.set(pm.id, pm);

    const cosY = Math.cos(e.rotY);
    const sinY = Math.sin(e.rotY);
    for (const prim of built.prims) {
      const key = prim.mat;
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
      const srcP = prim.positions, srcN = prim.normals, srcU = prim.uvs, srcI = prim.indices;
      const vCount = srcP.length / 3;
      const dstP = new Float32Array(srcP.length);
      const dstN = new Float32Array(srcN.length);
      const dstU = srcU instanceof Float32Array ? srcU.slice() : new Float32Array(srcU);
      const dstI = new Uint32Array(srcI.length);
      for (let v = 0; v < vCount; v++) {
        const px = srcP[v * 3], py = srcP[v * 3 + 1], pz = srcP[v * 3 + 2];
        const wx = px * cosY + pz * sinY + e.x;
        const wy = py + gy;
        const wz = -px * sinY + pz * cosY + e.z;
        dstP[v * 3] = wx; dstP[v * 3 + 1] = wy; dstP[v * 3 + 2] = wz;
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
      b.posParts.push(dstP); b.nrmParts.push(dstN); b.uvParts.push(dstU); b.idxParts.push(dstI);
      b.vertCount += vCount; b.idxCount += dstI.length;
    }
    if (performance.now() - sliceStart >= sliceMs) {
      await yieldNow();
      sliceStart = performance.now();
    }
  }

  const chunks: CulturalChunkPayload[] = [];
  let totalTris = 0;
  for (const [key, b] of buckets.entries()) {
    const positions = new Float32Array(b.vertCount * 3);
    const normals = new Float32Array(b.vertCount * 3);
    const uvs = new Float32Array(b.vertCount * 2);
    const indices = new Uint32Array(b.idxCount);
    let pv = 0, uv = 0, iv = 0;
    for (let k = 0; k < b.posParts.length; k++) {
      positions.set(b.posParts[k], pv); normals.set(b.nrmParts[k], pv);
      uvs.set(b.uvParts[k], uv); indices.set(b.idxParts[k], iv);
      pv += b.posParts[k].length; uv += b.uvParts[k].length; iv += b.idxParts[k].length;
    }
    const cx = (b.minX + b.maxX) * 0.5, cz = (b.minZ + b.maxZ) * 0.5;
    const radius = Math.hypot(b.maxX - cx, b.maxY - (b.minY + b.maxY) * 0.5, b.maxZ - cz);
    const triangles = Math.round(b.idxCount / 3);
    totalTris += triangles;
    chunks.push({ key, matId: b.matId, positions, normals, uvs, indices, cx, cz, radius, triangles });
    if (performance.now() - sliceStart >= sliceMs) {
      await yieldNow();
      sliceStart = performance.now();
    }
  }
  return { chunks, materials: [...matMap.values()], triangles: totalTris, builtCount: entries.length, ms: Math.round(performance.now() - t0) };
}

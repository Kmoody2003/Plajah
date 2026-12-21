// games/apex/src/ironportTowerMeshBuilder.ts
//
// Pure, zero-Three.js indexed tower-batch builder shared by BOTH the dedicated Web Worker
// (`ironportTowerWorker.ts`) and main-thread fallback.
//   - Runs the fast zero-string `buildPartSingleLod()` generator
//   - Applies exact world transform (rotY + groundY) directly into typed arrays (no Matrix4 churn)
//   - Merges INDEXED geometry per `(cell, matId)` bucket (eliminates `toNonIndexed()` 3× vertex bloat!)
//   - Returns Transferable `ArrayBuffer` payloads for zero-copy Worker -> main-thread delivery

import { buildPartSingleLod } from '../../../playkit/parts/build';
import type { PartMaterial } from '../../../playkit/parts/materials';
import type { GpuTier } from '../../../playkit/parts/types';
import type { PersistentTowerEntry } from './ironportTowerRuntime';

export type TowerLodProfile = 'high' | 'mid' | 'low';

export interface TowerChunkPayload {
  key: string;
  suffix: string;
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

export interface TowerWaveResult {
  chunks: TowerChunkPayload[];
  materials: PartMaterial[];
  triangles: number;
  builtCount: number;
  ms: number;
}

interface IndexedAccum {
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

export function selectTowerLod(
  entry: PersistentTowerEntry,
  profile: TowerLodProfile,
): 0 | 1 | 2 {
  const isShowcase = entry.kind === 'showcase_325' || entry.kind === 'showcase_200' || entry.kind === 'showcase_100';
  const isCathedral = entry.collection === 'catholic_cathedrals' || entry.style.startsWith('cathedral_');
  if (profile === 'high') {
    if (isCathedral) return entry.circuitDist < 140 ? 0 : entry.circuitDist < 320 ? 1 : 2;
    if (isShowcase && entry.circuitDist < 65) return 0;
    return entry.circuitDist < 190 ? 1 : 2;
  }
  if (profile === 'mid') {
    // Intel Arc Xe-LPG sweet spot: crisp hero cathedrals & front-row Grand Circuit, lean outer dense ring!
    if (isCathedral) return entry.circuitDist < 90 ? 0 : entry.circuitDist < 260 ? 1 : 2;
    if (isShowcase && entry.circuitDist < 50) return 0;
    return entry.circuitDist < 140 ? 1 : 2;
  }
  // Low / phone
  if (isCathedral) return entry.circuitDist < 60 ? 0 : entry.circuitDist < 180 ? 1 : 2;
  if (isShowcase && entry.circuitDist < 40) return 0;
  return entry.circuitDist < 100 ? 1 : 2;
}

/**
 * Build an entire wave of persistent Ironport towers into pre-transformed, indexed, merged
 * per-`(cell, material)` typed-array chunks. Zero Three.js dependencies so it runs cleanly in a Worker.
 */
export function buildIronportTowerWave(opts: {
  entries: PersistentTowerEntry[];
  groundYs: number[];
  partTier: GpuTier;
  lodProfile: TowerLodProfile;
  cellSize: number;
  suffix: string;
  isolate?: string[];
}): TowerWaveResult {
  const t0 = performance.now();
  const buckets = new Map<string, IndexedAccum>();
  const matMap = new Map<string, PartMaterial>();
  const { entries, groundYs, partTier, lodProfile, cellSize, suffix } = opts;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const gy = groundYs[i] ?? 0;
    const lodIdx = selectTowerLod(entry, lodProfile);
    const fast = buildPartSingleLod(
      {
        ...entry.recipe,
        params: {
          ...entry.recipe.params,
          includeSubterranean: false, // Zero underground triangles wasted while racing!
        },
      },
      { tier: partTier, lod: lodIdx },
    );

    for (const pm of fast.materials) {
      if (!matMap.has(pm.id)) matMap.set(pm.id, pm);
    }

    const cosY = Math.cos(entry.rotY);
    const sinY = Math.sin(entry.rotY);
    const tx = entry.x;
    const tz = entry.z;
    const cellX = Math.floor(tx / cellSize);
    const cellZ = Math.floor(tz / cellSize);
    const cell = opts.isolate?.includes(entry.id) ? entry.id : `${cellX},${cellZ}`;

    for (const prim of fast.prims) {
      if (prim.group === 'subterranean') continue;
      const key = `${cell}|${prim.mat}`;
      let b = buckets.get(key);
      if (!b) {
        b = {
          matId: prim.mat,
          posParts: [],
          nrmParts: [],
          uvParts: [],
          idxParts: [],
          vertCount: 0,
          idxCount: 0,
          minX: Infinity, minY: Infinity, minZ: Infinity,
          maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity,
        };
        buckets.set(key, b);
      }

      const sp = prim.positions;
      const sn = prim.normals;
      const vc = sp.length / 3;
      const tp = new Float32Array(sp.length);
      const tn = new Float32Array(sn.length);
      for (let v = 0; v < vc; v++) {
        const o = v * 3;
        const lx = sp[o], ly = sp[o + 1], lz = sp[o + 2];
        const wx = lx * cosY + lz * sinY + tx;
        const wy = ly + gy;
        const wz = -lx * sinY + lz * cosY + tz;
        tp[o] = wx; tp[o + 1] = wy; tp[o + 2] = wz;
        if (wx < b.minX) b.minX = wx; if (wx > b.maxX) b.maxX = wx;
        if (wy < b.minY) b.minY = wy; if (wy > b.maxY) b.maxY = wy;
        if (wz < b.minZ) b.minZ = wz; if (wz > b.maxZ) b.maxZ = wz;

        const nlx = sn[o], nly = sn[o + 1], nlz = sn[o + 2];
        tn[o] = nlx * cosY + nlz * sinY;
        tn[o + 1] = nly;
        tn[o + 2] = -nlx * sinY + nlz * cosY;
      }

      b.posParts.push(tp);
      b.nrmParts.push(tn);
      b.uvParts.push(prim.uvs);
      b.idxParts.push(prim.indices);
      b.vertCount += vc;
      b.idxCount += prim.indices.length;
    }
  }

  const chunks: TowerChunkPayload[] = [];
  let totalTris = 0;
  for (const [key, b] of buckets) {
    if (!b.idxCount) continue;
    const positions = new Float32Array(b.vertCount * 3);
    const normals = new Float32Array(b.vertCount * 3);
    const uvs = new Float32Array(b.vertCount * 2);
    const indices = new Uint32Array(b.idxCount);
    let vo = 0, io = 0;
    for (let k = 0; k < b.posParts.length; k++) {
      const pp = b.posParts[k];
      const np = b.nrmParts[k];
      const up = b.uvParts[k];
      const ip = b.idxParts[k];
      positions.set(pp, vo * 3);
      normals.set(np, vo * 3);
      uvs.set(up, vo * 2);
      for (let j = 0; j < ip.length; j++) indices[io + j] = ip[j] + vo;
      vo += pp.length / 3;
      io += ip.length;
    }
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const dx = b.maxX - cx, dy = b.maxY - cy, dz = b.maxZ - cz;
    const tris = b.idxCount / 3;
    chunks.push({
      key,
      suffix,
      matId: b.matId,
      positions,
      normals,
      uvs,
      indices,
      cx,
      cz,
      radius: Math.hypot(dx, dy, dz),
      triangles: tris,
    });
    totalTris += tris;
  }

  return {
    chunks,
    materials: [...matMap.values()],
    triangles: Math.round(totalTris),
    builtCount: entries.length,
    ms: Math.round(performance.now() - t0),
  };
}

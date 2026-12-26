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
  /** which building each vertex belongs to (tagged waves: Lumina) */
  ids?: Float32Array;
  indices: Uint32Array;
  cx: number;
  cz: number;
  radius: number;
  triangles: number;
}

/** a whole wave on one set of buffers: each range of the index is one material in one cell, everything that throws a shadow first */
export interface TowerPack {
  positions: Float32Array; normals: Float32Array; uvs: Float32Array; ids?: Float32Array; indices: Uint32Array;
  ranges: { cell: string; matId: string; start: number; count: number; /** x, y, z, radius */ sphere: [number, number, number, number] }[];
  /** the first this many indices are the shadow casters */
  casters: number;
}

/** glass and signs throw no shadow */
export const castsShadow = (matId: string): boolean => !/glass|sign/.test(matId);

/** join a wave's chunks: casters first, then by material, then by cell */
export function packTowerChunks(chunks: TowerChunkPayload[]): TowerPack {
  const list = [...chunks].sort((a, b) => Number(castsShadow(b.matId)) - Number(castsShadow(a.matId)) || (a.matId < b.matId ? -1 : a.matId > b.matId ? 1 : a.key < b.key ? -1 : 1));
  const nv = list.reduce((n, c) => n + c.positions.length / 3, 0), ni = list.reduce((n, c) => n + c.indices.length, 0);
  const pack: TowerPack = { positions: new Float32Array(nv * 3), normals: new Float32Array(nv * 3), uvs: new Float32Array(nv * 2), ids: list[0]?.ids && new Float32Array(nv), indices: new Uint32Array(ni), ranges: [], casters: 0 };
  let v = 0, i = 0;
  for (const c of list) {
    pack.positions.set(c.positions, v * 3); pack.normals.set(c.normals, v * 3); pack.uvs.set(c.uvs, v * 2); if (c.ids) pack.ids?.set(c.ids, v);
    for (let k = 0; k < c.indices.length; k++) pack.indices[i + k] = c.indices[k] + v;
    let y0 = Infinity, y1 = -Infinity; for (let k = 1; k < c.positions.length; k += 3) { const y = c.positions[k]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    pack.ranges.push({ cell: c.key.split('|')[0], matId: c.matId, start: i, count: c.indices.length, sphere: [c.cx, (y0 + y1) / 2, c.cz, c.radius] });
    v += c.positions.length / 3; i += c.indices.length; if (castsShadow(c.matId)) pack.casters = i;
  }
  return pack;
}

export interface TowerWaveResult {
  chunks: TowerChunkPayload[];
  /** with `pack`: the chunks joined on one set of buffers (`chunks` is then empty) */
  pack?: TowerPack;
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
  idParts: number[];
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

/** a stone block from just above the ground floor down, so a building on a slope stands on something */
function plinthPrim(hw: number, hd: number, depth: number) {
  const p: number[] = [], n: number[] = [], u: number[] = [], ix: number[] = [], y0 = -depth, y1 = 0.08;
  const quad = (a: number[], b: number[], c: number[], d: number[], nx: number, ny: number, nz: number) => {
    const o = p.length / 3; p.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) n.push(nx, ny, nz); u.push(0, 0, 1, 0, 1, 1, 0, 1); ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  quad([-hw, y0, hd], [hw, y0, hd], [hw, y1, hd], [-hw, y1, hd], 0, 0, 1); quad([hw, y0, -hd], [-hw, y0, -hd], [-hw, y1, -hd], [hw, y1, -hd], 0, 0, -1);
  quad([hw, y0, hd], [hw, y0, -hd], [hw, y1, -hd], [hw, y1, hd], 1, 0, 0); quad([-hw, y0, -hd], [-hw, y0, hd], [-hw, y1, hd], [-hw, y1, -hd], -1, 0, 0);
  quad([-hw, y1, hd], [hw, y1, hd], [hw, y1, -hd], [-hw, y1, -hd], 0, 1, 0);
  return { mat: 'b_cast_stone', positions: new Float32Array(p), normals: new Float32Array(n), uvs: new Float32Array(u), indices: new Uint32Array(ix) };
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
  /** the same level of detail for every building in the wave, instead of by its distance to the circuit */
  lod?: 0 | 1 | 2;
  /** writes each vertex's building number: numbers[i] for entries[i] */
  numbers?: number[];
  /** a stone plinth this deep under each building (ground that falls away under it) */
  plinth?: number;
  /** material -> material, to fold trims together in the far view */
  fold?: Record<string, string>;
  /** all of it on one set of buffers */
  pack?: boolean;
}): TowerWaveResult {
  const t0 = performance.now();
  const buckets = new Map<string, IndexedAccum>();
  const matMap = new Map<string, PartMaterial>();
  const { entries, groundYs, partTier, lodProfile, cellSize, suffix } = opts;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const gy = groundYs[i] ?? 0;
    const lodIdx = opts.lod ?? selectTowerLod(entry, lodProfile);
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

    const prims: { mat: string; group?: string; positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array }[] = [...fast.prims];
    if (opts.plinth) prims.push(plinthPrim(entry.w / 2 + 0.7, entry.d / 2 + 0.7, opts.plinth));
    for (const prim of prims) {
      if (prim.group === 'subterranean') continue;
      const mat = opts.fold?.[prim.mat] ?? prim.mat;
      const key = `${cell}|${mat}`;
      let b = buckets.get(key);
      if (!b) {
        b = {
          matId: mat,
          idParts: [],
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
      b.idParts.push(opts.numbers?.[i] ?? 0);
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
    const ids = opts.numbers ? new Float32Array(b.vertCount) : undefined;
    let vo = 0, io = 0;
    for (let k = 0; k < b.posParts.length; k++) {
      const pp = b.posParts[k];
      const np = b.nrmParts[k];
      const up = b.uvParts[k];
      const ip = b.idxParts[k];
      positions.set(pp, vo * 3);
      normals.set(np, vo * 3);
      uvs.set(up, vo * 2);
      ids?.fill(b.idParts[k], vo, vo + pp.length / 3);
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
      ids,
      indices,
      cx,
      cz,
      radius: Math.hypot(dx, dy, dz),
      triangles: tris,
    });
    totalTris += tris;
  }

  return {
    chunks: opts.pack ? [] : chunks,
    pack: opts.pack ? packTowerChunks(chunks) : undefined,
    materials: [...matMap.values()],
    triangles: Math.round(totalTris),
    builtCount: entries.length,
    ms: Math.round(performance.now() - t0),
  };
}

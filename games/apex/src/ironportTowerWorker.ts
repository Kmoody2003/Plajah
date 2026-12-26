// games/apex/src/ironportTowerWorker.ts
//
// Dedicated off-main-thread Web Worker for building Ironport's 650 unique Plajah buildings
// without stealing a single millisecond from Apex's boot, terrain, shaders, or 60 FPS frame loop.
// Transfers pre-merged indexed Float32/Uint32 ArrayBuffers back to the main thread with zero copy.

import { buildIronportTowerWave, type TowerLodProfile } from './ironportTowerMeshBuilder';
import type { GpuTier } from '../../../playkit/parts/types';
import type { PersistentTowerEntry } from './ironportTowerRuntime';

export interface TowerWorkerRequest {
  id: number;
  entries: PersistentTowerEntry[];
  groundYs: number[];
  partTier: GpuTier;
  lodProfile: TowerLodProfile;
  cellSize: number;
  suffix: string;
  lod?: 0 | 1 | 2;
  numbers?: number[];
  plinth?: number;
  fold?: Record<string, string>;
  pack?: boolean;
}

self.onmessage = (ev: MessageEvent<TowerWorkerRequest>) => {
  const req = ev.data;
  try {
    const result = buildIronportTowerWave(req);
    const transfers: Transferable[] = [];
    for (const c of result.chunks) {
      transfers.push(c.positions.buffer, c.normals.buffer, c.uvs.buffer, c.indices.buffer);
      if (c.ids) transfers.push(c.ids.buffer);
    }
    if (result.pack) { const p = result.pack; transfers.push(p.positions.buffer, p.normals.buffer, p.uvs.buffer, p.indices.buffer); if (p.ids) transfers.push(p.ids.buffer); }
    (self as unknown as Worker).postMessage({ id: req.id, ok: true, result }, transfers);
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

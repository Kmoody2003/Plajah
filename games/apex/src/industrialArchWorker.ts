// games/apex/src/industrialArchWorker.ts
//
// Dedicated off-thread Web Worker for building Apex's 200 Industrial, Warehouse, Logistics, Port & Rail buildings.

import { buildIndustrialBatch, type IndustrialLodProfile, type PersistentIndustrialEntry } from './industrialArchMeshBuilder';
import type { GpuTier } from '../../../playkit/parts/types';

export interface IndustrialWorkerRequest {
  id: number;
  entries: PersistentIndustrialEntry[];
  groundYs: number[];
  partTier: GpuTier;
  lodProfile: IndustrialLodProfile;
}

self.onmessage = (ev: MessageEvent<IndustrialWorkerRequest>) => {
  const req = ev.data;
  try {
    const result = buildIndustrialBatch(req);
    const transfers: Transferable[] = [];
    for (const c of result.chunks) {
      transfers.push(c.positions.buffer, c.normals.buffer, c.uvs.buffer, c.indices.buffer);
    }
    (self as unknown as Worker).postMessage({ id: req.id, ok: true, result }, transfers);
  } catch (err) {
    (self as unknown as Worker).postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};

// playkit/world/radiance/radianceWorker.ts
//
// Samples radiance map cells off the main thread. It keeps its own copy of the lighting sources (street bounce grid, district probe
// grids) and answers batches of cell centres with their (up, down, horizon) luma ratios. Messages arrive in order, so a source added
// before a batch is always used by it.

import { StreetBounce, type StreetGridMeta } from '../../lighting/streetBounce';
import { luma } from './radianceMap';
import { StreetCellSampler, type GridData } from './streetCell';

export type RadianceWorkerIn =
  | { type: 'street'; meta: StreetGridMeta; bytes: Uint8Array }
  | { type: 'grid'; grid: GridData }
  | { type: 'batch'; id: number; daylight: number; xz: Float32Array };
export interface RadianceWorkerOut { id: number; lumas: Float32Array; ms: number; error?: string }

const sampler = new StreetCellSampler();
const bands = new Float32Array(9);

self.onmessage = (ev: MessageEvent<RadianceWorkerIn>) => {
  const m = ev.data;
  if (m.type === 'street') { sampler.street = new StreetBounce(m.meta, m.bytes); return; }
  if (m.type === 'grid') { sampler.grids.push(m.grid); return; }
  const start = performance.now();
  const n = m.xz.length >> 1, lumas = new Float32Array(n * 3);
  try {
    sampler.daylight = m.daylight;
    for (let i = 0; i < n; i++) {
      sampler.sample(m.xz[i * 2], m.xz[i * 2 + 1], bands);
      lumas[i * 3] = luma(bands, 0); lumas[i * 3 + 1] = luma(bands, 1); lumas[i * 3 + 2] = luma(bands, 2);
    }
    const out: RadianceWorkerOut = { id: m.id, lumas, ms: performance.now() - start };
    (self as unknown as Worker).postMessage(out, [lumas.buffer]);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id: m.id, lumas: new Float32Array(0), ms: 0, error: String((e as Error)?.message ?? e) });
  }
};

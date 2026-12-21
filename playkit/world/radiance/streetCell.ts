// playkit/world/radiance/streetCell.ts
//
// One street-level radiance cell: the detailed district probe grid where a block is baked (DistrictLight, which fills its uncovered
// edge with street bounce), the street bounce grid elsewhere, neutral outside both. The same class runs on the main thread (the focus,
// and the fallback) and in radianceWorker.ts, so both produce identical cells.

import { DistrictLight } from './districtLight';
import { gridBounds, gridEdgeWeight, gridGroundAt, type LayeredProbeGrid } from './localRadiance';
import { STREET_SAMPLE_HEIGHT } from './radianceMap';
import type { StreetBounce } from '../../lighting/streetBounce';

export class StreetCellSampler {
  street?: StreetBounce;
  readonly grids: LayeredProbeGrid[] = [];
  /** live daylight weight, 0 (night) .. 1 */
  daylight = 1;
  private readonly district = new DistrictLight();
  private readonly streetBands = new Float32Array(9);

  /** the grid holding (x, z) with the largest edge weight (first wins ties), as ProbeGridSet.at picks it */
  gridAt(x: number, z: number): LayeredProbeGrid | undefined {
    let best: LayeredProbeGrid | undefined, bw = -1;
    for (const g of this.grids) {
      const b = gridBounds(g);
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const w = gridEdgeWeight(g, x, z);
      if (w > bw) { bw = w; best = g; }
    }
    return best;
  }

  /** fills `out` (9 floats: up, down, horizon RGB ratios) */
  sample(x: number, z: number, out: Float32Array): void {
    const dl = this.daylight;
    if (!this.street || !this.street.sample(x, z, dl, this.streetBands)) this.streetBands.fill(1);
    const g = this.gridAt(x, z);
    out.set(g ? this.district.sample(g, x, gridGroundAt(g, x, z) + STREET_SAMPLE_HEIGHT, z, dl, this.streetBands) : this.streetBands);
  }
}

/** the part of a probe grid the samplers read, as plain data a worker can receive */
export interface GridData {
  meta: { origin: number[]; spacing: (number | null)[]; layers: number[]; dims: number[] };
  sh: Float32Array;
  ground: Float32Array;
}
export function gridData(g: LayeredProbeGrid): GridData {
  const m = g.meta;
  return { meta: { origin: [...m.origin], spacing: [...m.spacing], layers: [...m.layers], dims: [...m.dims] },
    sh: g.sh.slice(), ground: g.ground.slice() };
}

// playkit/world/radiance/radianceMap.ts
//
// A camera-following map of local baked lighting for shaders. Merged and instanced city meshes can't carry a per-object value, so a
// band source (the per-object sampler in localRadiance.ts, a street bounce grid, or a blend of both) is evaluated on a grid of
// street-level cells, and every material looks its own world position up in it. n x n cells of `cell` metres, addressed toroidally
// (texel = world cell mod n), so moving the window only re-samples the cells that changed owner; the shader samples with repeat
// wrapping and fades to neutral before the wrap could show.
//
// Each texel holds the luminance of the three GI ratios (up, down, horizon) at that place. The shader divides by the same value at the
// focus (setFocus), because the global GI colours already carry the focus ratio: at the focus the result is exactly today's lighting,
// elsewhere it is that place's own.

import {
  gridEdgeWeight, gridGroundAt, localBands, newLocalSample, forgetGridReference,
  type LayeredProbeGrid, type Occluder, type RGB,
} from './localRadiance';

/** Fills `out` (9 floats: up, down, horizon RGB ratios, 1 = neutral) for street level at (x, z). */
export type BandSampler = (x: number, z: number, out: Float32Array) => void;

/** luminance of band i (0 up, 1 down, 2 horizon) of 9 RGB band floats */
export const luma = (b: Float32Array, i: number) => 0.2126 * b[i * 3] + 0.7152 * b[i * 3 + 1] + 0.0722 * b[i * 3 + 2];
/** street level: layered grids are sampled this far above the terrain */
export const STREET_SAMPLE_HEIGHT = 3;

/** The layered SH9 probe grids as a band source: the best-covering grid, sampled at street level with the given live light. */
export function layeredGridSampler(grids: readonly LayeredProbeGrid[], light: { sky: RGB; sun: RGB }, occluder?: Occluder): BandSampler {
  const scratch = newLocalSample();
  return (x, z, out) => {
    let best: LayeredProbeGrid | undefined, bw = 0;
    for (const g of grids) { const w = gridEdgeWeight(g, x, z); if (w > bw) { bw = w; best = g; } }
    if (!best) { out.fill(1); return; }
    localBands(best, x, gridGroundAt(best, x, z) + STREET_SAMPLE_HEIGHT, z, light.sky, light.sun, { occluder }, out, scratch);
  };
}
export { forgetGridReference };

export class RadianceMap {
  /** n * n * 4 floats: up, down, horizon luma ratio, 1 */
  readonly data: Float32Array;
  /** bumps whenever `data` changes (re-upload the texture) */
  version = 0;
  /** the focus' own values (up, down, horizon), for the shader's divide */
  readonly focus: RGB = [1, 1, 1];
  readonly size: number;
  centreX = 0; centreZ = 0;

  private readonly owner: Int32Array;
  private readonly isDirty: Uint8Array;
  private queue: number[] = [];
  private readonly bands = new Float32Array(9);
  private baseX = Number.NaN; private baseZ = Number.NaN;

  constructor(readonly n: number, readonly cell: number, private readonly sampler: BandSampler) {
    this.size = n * cell;
    this.data = new Float32Array(n * n * 4).fill(1);
    this.owner = new Int32Array(n * n * 2).fill(0x7fffffff);
    this.isDirty = new Uint8Array(n * n);
  }

  get pending(): number { return this.queue.length; }

  /** the source changed (a grid loaded, the daylight moved): re-sample every cell, nearest first; old values stay until replaced */
  invalidate(): void {
    this.isDirty.fill(1);
    this.rebuildQueue();
  }

  /** move the window so it is centred near (x, z); cells that change owner reset to neutral and queue for sampling */
  recentre(x: number, z: number): void {
    const half = this.n >> 1;
    const bx = Math.floor(x / this.cell) - half, bz = Math.floor(z / this.cell) - half;
    // only move once the camera is an eighth of the window from the centre: fewer re-samples while driving, and the shader's fade
    // (from 0.7 of the half-size) still leaves ~58 m of local lighting ahead at worst
    if (Number.isFinite(this.baseX) && Math.abs(bx - this.baseX) < this.n / 8 && Math.abs(bz - this.baseZ) < this.n / 8) return;
    this.baseX = bx; this.baseZ = bz;
    this.centreX = (bx + half) * this.cell; this.centreZ = (bz + half) * this.cell;
    let changed = false;
    for (let wz = bz; wz < bz + this.n; wz++) for (let wx = bx; wx < bx + this.n; wx++) {
      const t = this.texel(wx, wz);
      if (this.owner[t * 2] === wx && this.owner[t * 2 + 1] === wz) continue;
      this.owner[t * 2] = wx; this.owner[t * 2 + 1] = wz;
      this.data.fill(1, t * 4, t * 4 + 4);
      this.isDirty[t] = 1; changed = true;
    }
    if (changed) { this.version++; this.rebuildQueue(); }
  }

  /** sample up to maxCells queued cells, nearest the window centre first; returns how many */
  step(maxCells: number): number {
    let done = 0;
    while (done < maxCells && this.queue.length) {
      const t = this.queue.pop()!;
      if (!this.isDirty[t]) continue;
      this.isDirty[t] = 0;
      const wx = this.owner[t * 2], wz = this.owner[t * 2 + 1];
      this.sampleCell((wx + 0.5) * this.cell, (wz + 0.5) * this.cell, this.data, t * 4);
      done++;
    }
    if (done) this.version++;
    return done;
  }

  /** cells sampled per millisecond, smoothed: what this device's CPU actually manages (for reports and budgeting) */
  cellsPerMs = 0;
  /**
   * Sample queued cells until `budgetMs` has passed (checking the clock every few cells), nearest first; returns how many.
   * A time budget instead of a cell count is what lets the map scale with the hardware: a fast desktop CPU fills the whole window in a
   * few frames, a phone takes longer but never misses its frame. `maxCells` caps one call (default: the whole map).
   */
  stepFor(budgetMs: number, now: () => number = () => performance.now(), maxCells = this.n * this.n): number {
    if (!(budgetMs > 0) || !this.queue.length) return 0;
    const start = now(), deadline = start + budgetMs;
    let done = 0;
    do done += this.step(Math.min(4, maxCells - done));
    while (done < maxCells && this.queue.length && now() < deadline);
    const ms = now() - start;
    if (done >= 8 && ms > 0) this.cellsPerMs += (done / ms - this.cellsPerMs) * (this.cellsPerMs ? 0.2 : 1);
    return done;
  }

  // ── Off-thread sampling (radianceFeed.ts): hand out cells, take values back ──────────────────────────────────────────────

  /**
   * Take up to `max` queued cells (nearest first) for sampling elsewhere: [texel, worldCellX, worldCellZ] per cell. They leave the
   * queue; if anything re-dirties them before the values come back (a recentre, a new grid, the daylight moving), they queue again.
   */
  takeCells(max: number): Int32Array {
    const out: number[] = [];
    while (out.length < max * 3 && this.queue.length) {
      const t = this.queue.pop()!;
      if (!this.isDirty[t]) continue;
      this.isDirty[t] = 0;
      out.push(t, this.owner[t * 2], this.owner[t * 2 + 1]);
    }
    return Int32Array.from(out);
  }

  /** street-level centre of a taken cell, world metres */
  cellCentre(cells: Int32Array, i: number): [number, number] {
    return [(cells[i * 3 + 1] + 0.5) * this.cell, (cells[i * 3 + 2] + 0.5) * this.cell];
  }

  /** write the (up, down, horizon) luma ratios sampled for `cells`; cells that changed owner meanwhile are skipped. Returns how many landed. */
  applyCells(cells: Int32Array, lumas: Float32Array): number {
    let n = 0;
    for (let i = 0; i * 3 < cells.length; i++) {
      const t = cells[i * 3];
      if (this.owner[t * 2] !== cells[i * 3 + 1] || this.owner[t * 2 + 1] !== cells[i * 3 + 2]) continue;
      for (let b = 0; b < 3; b++) { const v = lumas[i * 3 + b]; this.data[t * 4 + b] = Number.isFinite(v) ? v : 1; }
      n++;
    }
    if (n) this.version++;
    return n;
  }

  /** cells that were taken but will never come back (a worker died): queue them again */
  requeueCells(cells: Int32Array): void {
    for (let i = 0; i * 3 < cells.length; i++) {
      const t = cells[i * 3];
      if (this.owner[t * 2] === cells[i * 3 + 1] && this.owner[t * 2 + 1] === cells[i * 3 + 2]) this.isDirty[t] = 1;
    }
    this.rebuildQueue();
  }

  private readonly focusTmp = new Float32Array(4);
  /** the focus' own values, computed exactly as a cell would be, so the shader's divide is 1 at the focus */
  setFocus(x: number, z: number): void {
    this.sampleCell(x, z, this.focusTmp, 0);
    this.focus[0] = this.focusTmp[0]; this.focus[1] = this.focusTmp[1]; this.focus[2] = this.focusTmp[2];
  }

  /** the value a shader reads at (x, z) before the divide (bilinear over cell centres, like the GPU's linear filter) */
  lookup(x: number, z: number, band: number): number {
    const fx = x / this.cell - 0.5, fz = z / this.cell - 0.5, ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const v = (a: number, b: number) => this.data[this.texel(a, b) * 4 + band];
    return (v(ix, iz) * (1 - tx) + v(ix + 1, iz) * tx) * (1 - tz) + (v(ix, iz + 1) * (1 - tx) + v(ix + 1, iz + 1) * tx) * tz;
  }

  private sampleCell(x: number, z: number, out: Float32Array, o: number): void {
    this.sampler(x, z, this.bands);
    for (let b = 0; b < 3; b++) { const v = luma(this.bands, b); out[o + b] = Number.isFinite(v) ? v : 1; }
    out[o + 3] = 1;
  }

  private texel(wx: number, wz: number): number {
    const n = this.n;
    return (((wz % n) + n) % n) * n + (((wx % n) + n) % n);
  }

  /** dirty cells sorted so the nearest to the centre pops first */
  private rebuildQueue(): void {
    const n = this.n, cx = this.baseX + (n >> 1), cz = this.baseZ + (n >> 1), q: number[] = [];
    for (let t = 0; t < n * n; t++) if (this.isDirty[t] && this.owner[t * 2] !== 0x7fffffff) q.push(t);
    const d = (t: number) => (this.owner[t * 2] - cx) ** 2 + (this.owner[t * 2 + 1] - cz) ** 2;
    q.sort((a, b) => d(b) - d(a));
    this.queue = q;
  }
}

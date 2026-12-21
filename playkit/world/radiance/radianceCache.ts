// playkit/world/radiance/radianceCache.ts
//
// Incremental per-object lighting: objects keep their last bands and are re-sampled only when they move, when the live sky / sun
// changes by more than a small step, or when a grid is added or edited. Each frame does at most `maxItems` re-samples, nearest the
// camera first, so a time-of-day change spreads over a few frames instead of a spike. Static buildings sample once.

import {
  forgetGridReference, gridEdgeWeight, localBands, newLocalSample,
  type LayeredProbeGrid, type Occluder, type RGB,
} from './localRadiance';

export interface RadianceItem {
  readonly id: string;
  x: number; y: number; z: number;
  normal?: RGB;
  /** up, down, horizon ratios (RGB each); 1 = neutral */
  readonly bands: Float32Array;
  weight: number;
  enclosed: boolean;
  dirty: boolean;
  /** how many times this item was sampled (for tests and the perf overlay) */
  samples: number;
}

/** lighting steps finer than this (relative) don't re-sample: the 2.5/s smoothing on the GI colours hides them */
const LIGHT_STEP = 1 / 32;

export class RadianceCache {
  private readonly items = new Map<string, RadianceItem>();
  private readonly grids: LayeredProbeGrid[] = [];
  private readonly scratch = newLocalSample();
  private readonly sky: RGB = [1, 1, 1];
  private readonly sun: RGB = [1, 1, 1];
  private dirtyCount = 0;

  constructor(private occluder?: Occluder) {}

  addGrid(g: LayeredProbeGrid): void { this.grids.push(g); this.invalidate(); }
  setOccluder(o: Occluder | undefined): void { this.occluder = o; this.invalidate(); }
  /** re-sample everything; pass gridsEdited after changing a grid's data in place so its open-sky reference is rebuilt too */
  invalidate(gridsEdited = false): void {
    if (gridsEdited) for (const g of this.grids) forgetGridReference(g);
    for (const it of this.items.values()) this.mark(it);
  }

  add(id: string, x: number, y: number, z: number, normal?: RGB): RadianceItem {
    const it: RadianceItem = { id, x, y, z, normal, bands: new Float32Array(9).fill(1), weight: 0, enclosed: false, dirty: false, samples: 0 };
    this.items.set(id, it);
    this.mark(it);
    return it;
  }

  get(id: string): RadianceItem | undefined { return this.items.get(id); }
  get size(): number { return this.items.size; }
  get pending(): number { return this.dirtyCount; }

  remove(id: string): void {
    const it = this.items.get(id);
    if (it?.dirty) this.dirtyCount--;
    this.items.delete(id);
  }

  move(id: string, x: number, y: number, z: number): void {
    const it = this.items.get(id);
    if (!it || (it.x === x && it.y === y && it.z === z)) return;
    it.x = x; it.y = y; it.z = z;
    this.mark(it);
  }

  /** the live sky and sun weights (sun = colour x intensity / pi, as in probeGrid.ts) */
  setLighting(sky: RGB, sun: RGB): void {
    if (!this.changed(this.sky, sky) && !this.changed(this.sun, sun)) return;
    this.sky[0] = sky[0]; this.sky[1] = sky[1]; this.sky[2] = sky[2];
    this.sun[0] = sun[0]; this.sun[1] = sun[1]; this.sun[2] = sun[2];
    this.invalidate();
  }

  /** re-sample up to maxItems dirty objects, nearest (camX, camZ) first; returns how many were sampled */
  step(camX: number, camZ: number, maxItems: number): number {
    if (!this.dirtyCount || maxItems <= 0) return 0;
    const dirty: RadianceItem[] = [];
    for (const it of this.items.values()) if (it.dirty) dirty.push(it);
    const d2 = (it: RadianceItem) => (it.x - camX) ** 2 + (it.z - camZ) ** 2;
    dirty.sort((a, b) => d2(a) - d2(b));
    const n = Math.min(maxItems, dirty.length);
    for (let i = 0; i < n; i++) this.sample(dirty[i]);
    return n;
  }

  private sample(it: RadianceItem): void {
    const g = this.gridAt(it.x, it.z);
    if (g) {
      const r = localBands(g, it.x, it.y, it.z, this.sky, this.sun, { normal: it.normal, occluder: this.occluder }, it.bands, this.scratch);
      it.weight = r.weight; it.enclosed = r.enclosed;
    } else { it.bands.fill(1); it.weight = 0; it.enclosed = false; }
    it.dirty = false; it.samples++; this.dirtyCount--;
  }

  /** the grid holding (x, z) with the largest edge weight (same rule as ProbeGridSet.at) */
  private gridAt(x: number, z: number): LayeredProbeGrid | undefined {
    let best: LayeredProbeGrid | undefined, bw = 0;
    for (const g of this.grids) { const w = gridEdgeWeight(g, x, z); if (w > bw) { bw = w; best = g; } }
    return best;
  }

  private mark(it: RadianceItem): void { if (!it.dirty) { it.dirty = true; this.dirtyCount++; } }

  private changed(a: RGB, b: RGB): boolean {
    for (let c = 0; c < 3; c++) if (Math.abs(a[c] - b[c]) > LIGHT_STEP * Math.max(1e-3, Math.abs(a[c]), Math.abs(b[c]))) return true;
    return false;
  }
}

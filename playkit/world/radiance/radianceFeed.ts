// playkit/world/radiance/radianceFeed.ts
//
// Feeds a RadianceMap from a worker, so filling the local lighting map costs the main thread only bookkeeping (take a batch of cell
// ids, post it, write the answers back), on every platform that has workers.
//
// Scaling: batch size follows the worker's measured speed (about 6 ms of work per batch, two batches in flight), so a fast desktop
// fills the whole map in a handful of frames and a phone fills it more slowly, both without touching the frame. If the worker fails
// or never starts, `alive` goes false, cells in flight are queued again, and the caller samples on the main thread (stepFor).
//
// The worker is a parameter so tests can run it in-process; in the browser use `RadianceFeed.create()`.

import type { RadianceMap } from './radianceMap';
import type { RadianceWorkerIn, RadianceWorkerOut } from './radianceWorker';
import { gridData } from './streetCell';
import type { LayeredProbeGrid } from './localRadiance';
import type { StreetBounce } from '../../lighting/streetBounce';

export interface FeedPort {
  postMessage(msg: RadianceWorkerIn, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<RadianceWorkerOut>) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  terminate(): void;
}

export class RadianceFeed {
  alive = true;
  /** cells the worker samples per millisecond, smoothed */
  cellsPerMs = 0;
  /** cells written back so far */
  landed = 0;
  readonly maxInFlight = 2;
  private next = 1;
  private inFlight = new Map<number, Int32Array>();
  private map?: RadianceMap;

  constructor(private port: FeedPort) {
    port.onmessage = ev => this.receive(ev.data);
    port.onerror = () => this.fail();
  }

  /** a module worker in the browser; null where workers are unavailable */
  static create(): RadianceFeed | null {
    if (typeof Worker === 'undefined') return null;
    try {
      const w = new Worker(new URL('./radianceWorker.ts', import.meta.url), { type: 'module', name: 'radiance' });
      return new RadianceFeed(w as unknown as FeedPort);
    } catch { return null; }
  }

  get busy(): number { return this.inFlight.size; }

  setStreet(street: StreetBounce): void {
    if (!this.alive) return;
    const bytes = street.bytes.slice();
    this.port.postMessage({ type: 'street', meta: { ...street.meta }, bytes }, [bytes.buffer]);
  }
  addGrid(grid: LayeredProbeGrid): void {
    if (!this.alive) return;
    const g = gridData(grid);
    this.port.postMessage({ type: 'grid', grid: g }, [g.sh.buffer, g.ground.buffer]);
  }

  /** keep the worker busy with the map's queued cells; call once a frame */
  pump(map: RadianceMap, daylight: number): void {
    if (!this.alive) return;
    this.map = map;
    while (this.inFlight.size < this.maxInFlight && map.pending) {
      const size = this.cellsPerMs ? Math.max(32, Math.min(1024, Math.round(this.cellsPerMs * 6))) : 64;
      const cells = map.takeCells(size);
      const n = cells.length / 3;
      if (!n) break;
      const xz = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { const [x, z] = map.cellCentre(cells, i); xz[i * 2] = x; xz[i * 2 + 1] = z; }
      const id = this.next++;
      this.inFlight.set(id, cells);
      this.port.postMessage({ type: 'batch', id, daylight, xz }, [xz.buffer]);
    }
  }

  private receive(out: RadianceWorkerOut): void {
    const cells = this.inFlight.get(out.id);
    if (!cells) return;
    this.inFlight.delete(out.id);
    if (out.error || out.lumas.length !== cells.length) { this.fail(); this.map?.requeueCells(cells); return; }
    const n = cells.length / 3;
    if (n >= 16 && out.ms > 0) this.cellsPerMs += (n / out.ms - this.cellsPerMs) * (this.cellsPerMs ? 0.3 : 1);
    this.landed += this.map?.applyCells(cells, out.lumas) ?? 0;
  }

  private fail(): void {
    if (!this.alive) return;
    this.alive = false;
    console.warn('[radiance] worker unavailable, sampling on the main thread');
    this.port.terminate();
    for (const cells of this.inFlight.values()) this.map?.requeueCells(cells);
    this.inFlight.clear();
  }

  dispose(): void { this.alive = false; this.port.terminate(); this.inFlight.clear(); }
}

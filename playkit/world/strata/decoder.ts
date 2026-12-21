// playkit/world/strata/decoder.ts
//
// Decodes Strata towers on a worker when the platform has one (every current browser, including phones on MediaTek, Snapdragon and
// Apple silicon), and on the calling thread otherwise (Node tests, a worker that failed to start). One worker serves every tower: a
// decode takes a few milliseconds, so more would only add start-up cost. If the worker dies, pending and later decodes fall back to
// the main thread rather than leaving towers stuck on their coarse mesh.

import { decodeTower, type DecodedTower } from './decode';
import { unpackWire } from './packCodec';
import type { StrataManifest } from './types';

type Pending = { resolve: (t: DecodedTower) => void; reject: (e: Error) => void; manifest: StrataManifest; binary: Uint8Array; ground: number; packed: boolean };

async function decodeHere(manifest: StrataManifest, binary: Uint8Array, ground: number, packed: boolean): Promise<DecodedTower> {
  return decodeTower(manifest, packed ? await unpackWire(manifest, binary) : binary, ground);
}

export class StrataDecoder {
  private worker?: Worker;
  private next = 1;
  private pending = new Map<number, Pending>();
  /** decodes served by the worker / by the calling thread */
  readonly counts = { worker: 0, inline: 0 };
  /** smoothed decode time, ms (worker round trip when on the worker) */
  decodeMs = 4;

  constructor(useWorker = typeof Worker !== 'undefined') {
    if (!useWorker) return;
    try {
      this.worker = new Worker(new URL('./decodeWorker.ts', import.meta.url), { type: 'module', name: 'strata-decode' });
      this.worker.onmessage = (ev: MessageEvent<{ id: number; ok: boolean; tower?: DecodedTower; error?: string }>) => {
        const p = this.pending.get(ev.data.id);
        if (!p) return;
        this.pending.delete(ev.data.id);
        if (ev.data.ok && ev.data.tower) p.resolve(ev.data.tower); else p.reject(Error(ev.data.error ?? 'Strata decode failed'));
      };
      this.worker.onerror = () => this.dropWorker();
    } catch { this.worker = undefined; }
  }

  get onWorker(): boolean { return !!this.worker; }

  /** `packed`: `binary` is PJS2 wire bytes (packCodec.ts) rather than the bake's layout */
  decode(manifest: StrataManifest, binary: Uint8Array, ground: number, packed = false): Promise<DecodedTower> {
    const started = performance.now();
    const timed = (p: Promise<DecodedTower>) => p.then(t => { this.decodeMs += (performance.now() - started - this.decodeMs) * 0.3; return t; });
    if (!this.worker) { this.counts.inline++; return timed(decodeHere(manifest, binary, ground, packed)); }
    const id = this.next++;
    this.counts.worker++;
    return timed(new Promise<DecodedTower>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, manifest, binary, ground, packed });
      // a copy: the bytes may be a view into the pack's cached file, which must not be detached
      const own = binary.slice();
      this.worker!.postMessage({ id, manifest, binary: own, ground, packed }, [own.buffer]);
    }));
  }

  private dropWorker(): void {
    this.worker?.terminate();
    this.worker = undefined;
    const left = [...this.pending.values()];
    this.pending.clear();
    for (const p of left) {
      this.counts.inline++;
      decodeHere(p.manifest, p.binary, p.ground, p.packed).then(p.resolve, p.reject);
    }
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = undefined;
    for (const p of this.pending.values()) p.reject(Error('Decoder disposed'));
    this.pending.clear();
  }
}

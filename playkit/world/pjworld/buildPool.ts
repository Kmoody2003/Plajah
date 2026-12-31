// playkit/world/pjworld/buildPool.ts
//
// A few workers that turn mesh parts into PJWorlds (buildWorker.ts), for any game that streams geometry into the Plajah world renderer.
// The parts' arrays are handed over, not copied: the caller must not use them afterwards. No three.js here.
import { workerBudget } from '../../platform/workerBudget';
import type { PJMaterial, PJWorld, PJWorldPart } from './format';
import type { PJBuildReply, PJBuildRequest } from './buildWorker';
import type { PJMergeSpec, PJSourceGeo } from './merge';

export class PJBuildPool {
  private workers: { w: Worker; busy: number; has: Set<string> }[] = [];
  private waiting = new Map<number, { resolve: (w: PJWorld) => void; reject: (e: Error) => void }>();
  private next = 1;
  /** worlds built, the workers' own time, and the longest single build */
  readonly stats = { built: 0, failed: 0, workerMs: 0, maxMs: 0, pending: 0 };

  /** throws where workers cannot be started; the caller then builds on its own thread */
  constructor(count = workerBudget('build')) {
    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL('./buildWorker.ts', import.meta.url), { type: 'module' }), slot = { w, busy: 0, has: new Set<string>() };
      w.onmessage = (e: MessageEvent<PJBuildReply>) => {
        const r = e.data, p = this.waiting.get(r.id); this.waiting.delete(r.id); slot.busy--; this.stats.pending--;
        if (r.world) { this.stats.built++; this.stats.workerMs += r.ms; if (r.ms > this.stats.maxMs) this.stats.maxMs = r.ms; p?.resolve(r.world); }
        else { this.stats.failed++; p?.reject(new Error(r.error ?? 'PJWorld build failed')); }
      };
      w.onerror = (e) => { for (const [id, p] of this.waiting) { p.reject(new Error('PJWorld build worker: ' + e.message)); this.waiting.delete(id); } this.stats.failed++; };
      this.workers.push(slot);
    }
  }

  /** `strata`: detail is chosen cluster by cluster (strata.ts); slower to build, far cheaper to draw from a distance */
  build(name: string, parts: PJWorldPart[], materials: PJMaterial[], strata = false): Promise<PJWorld> {
    const id = this.next++, slot = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
    const buffers = new Set<ArrayBufferLike>();
    for (const p of parts) for (const a of [p.positions, p.normals, p.indices, p.uvs, p.aux, p.colors]) if (ArrayBuffer.isView(a)) buffers.add(a.buffer);
    slot.busy++; this.stats.pending++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      slot.w.postMessage({ id, name, parts, strata, materials } satisfies PJBuildRequest, [...buffers] as Transferable[]);
    });
  }

  /**
   * The same for an object made of placed models: the worker merges them (positions, normals, height) and then clusters, so the game thread does
   * neither. `geoOf` is asked once per worker for each model it has not seen; those arrays are copied to it, not handed over.
   */
  buildMerged(name: string, spec: PJMergeSpec, materials: PJMaterial[], geoOf: (key: string) => PJSourceGeo, strata = false): Promise<PJWorld> {
    const id = this.next++, slot = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a)), geos: PJSourceGeo[] = [];
    for (const p of spec.placements) if (!slot.has.has(p.key)) { slot.has.add(p.key); geos.push(geoOf(p.key)); }
    slot.busy++; this.stats.pending++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      slot.w.postMessage({ id, name, merge: spec, geos, strata, materials } satisfies PJBuildRequest);
    });
  }

  dispose(): void { for (const s of this.workers) s.w.terminate(); this.workers = []; }
}

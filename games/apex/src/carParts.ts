// carParts.ts: a textured car's body, made on another core and kept: a second car of the same model only takes a copy. ?carworker=0 makes it on the page's own thread.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildCarParts, unpackParts, type CarPartsJob, type PackedGeo, type Parts } from './carPartsBuild';

const made = new Map<string, Promise<Parts>>(), waits = new Map<number, { ok: (g: PackedGeo[]) => void; no: (e: Error) => void; w: Worker }>();
let pool: { w: Worker; busy: number }[] | null = null, serial = 0;
export const carPartsStats = { worker: 0, page: 0 };

function workers(): NonNullable<typeof pool> {
  if (pool) return pool;
  pool = [];
  if (typeof Worker === 'undefined' || (typeof location !== 'undefined' && /[?&]carworker=0/.test(location.search))) return pool;
  const n = (navigator.hardwareConcurrency || 4) >= 16 ? 4 : (navigator.hardwareConcurrency || 4) >= 8 ? 2 : 1;
  try {
    for (let i = 0; i < n; i++) {
      const slot = { w: new Worker(new URL('./carParts.worker.ts', import.meta.url), { type: 'module' }), busy: 0 };
      slot.w.onmessage = (e: MessageEvent): void => { const d = e.data as { id: number; geos?: PackedGeo[]; error?: string }, x = waits.get(d.id); if (!x) return; waits.delete(d.id); slot.busy--; if (d.geos) x.ok(d.geos); else x.no(new Error(d.error)); };
      slot.w.onerror = (): void => { pool = pool!.filter((s) => s !== slot); for (const [id, x] of waits) if (x.w === slot.w) { waits.delete(id); x.no(new Error('car worker stopped')); } };
      pool.push(slot);
    }
  } catch { pool = []; }
  return pool;
}
async function build(job: CarPartsJob, breathe: () => Promise<void> | undefined): Promise<Parts> {
  const slot = [...workers()].sort((a, b) => a.busy - b.busy)[0];
  if (slot) {
    try {
      const id = ++serial, url = new URL(job.url, location.href).href; slot.busy++;
      const geos = await new Promise<PackedGeo[]>((ok, no) => { waits.set(id, { ok, no, w: slot.w }); slot.w.postMessage({ id, job: JSON.parse(JSON.stringify({ ...job, url })) as CarPartsJob }); });
      carPartsStats.worker++; return unpackParts(geos);
    } catch (e) { console.warn('[apex] car body made on the page instead:', job.url, e); }
  }
  const steps = buildCarParts((await new GLTFLoader().loadAsync(job.url)).scene, job); await breathe();
  let r = steps.next(); while (!r.done) { await breathe(); r = steps.next(); }
  carPartsStats.page++; return r.value;
}
/** the parts of one LOD file, the caller's own to bend (dents, hinges) */
export async function carParts(job: CarPartsJob, breathe: () => Promise<void> | undefined): Promise<Parts> {
  const key = `${job.url}|${job.spec.id}|${job.align?.join() ?? ''}`;
  let p = made.get(key);
  if (!p) { p = build(job, breathe); made.set(key, p); p.catch(() => made.delete(key)); }
  const kept = await p; await breathe();
  return Object.fromEntries(Object.entries(kept).map(([k, g]) => { const c = g.clone(); return [k, c]; }));
}

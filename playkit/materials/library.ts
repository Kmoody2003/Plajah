// playkit/materials — the runtime library: generate maps off the main thread, keep them in IndexedDB, hand them out
// once per id. Games ask `materialMaps('brick_red', 'high')`; the first visit on a device pays ~1–4 s of worker time
// per set (in parallel), every later visit reads the cache (~10 ms).
import { MATERIAL_DEFS, generateMaterial, type MaterialId, type MaterialMaps } from './texgen';
import { hasScan, scanMaterial, scanRes } from './scans';

export type MaterialTier = 'low' | 'high';
export const tierRes = (id: MaterialId, tier: MaterialTier) => (tier === 'high' ? MATERIAL_DEFS[id].res : Math.max(256, MATERIAL_DEFS[id].res >> 1));
const keyOf = (id: MaterialId, res: number) => `${id}@v${MATERIAL_DEFS[id].version}:${res}`;

// ── IndexedDB cache (absent in node / private modes: then it's a no-op) ─────────────────────────────

const DB = 'plajah-materials', STORE = 'maps';
let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    try {
      if (typeof indexedDB === 'undefined') return res(null);
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbp;
}
async function cacheGet(k: string): Promise<MaterialMaps | null> {
  const d = await db(); if (!d) return null;
  return new Promise((res) => { try { const q = d.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res((q.result as MaterialMaps) ?? null); q.onerror = () => res(null); } catch { res(null); } });
}
async function cachePut(k: string, m: MaterialMaps) {
  const d = await db(); if (!d) return;
  try { d.transaction(STORE, 'readwrite').objectStore(STORE).put(m, k); } catch { /* quota: fine, regenerate next time */ }
}

// ── worker pool ─────────────────────────────────────────────────────────────────────────────

interface Job { id: MaterialId; res: number; resolve: (m: MaterialMaps) => void; reject: (e: unknown) => void }
let workers: Worker[] | null = null;
const idle: Worker[] = [];
const queue: Job[] = [];
const running = new Map<Worker, Job>();
function pool(): Worker[] | null {
  if (workers) return workers;
  if (typeof Worker === 'undefined') return null;
  try {
    const n = Math.max(1, Math.min(4, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) - 2));
    workers = Array.from({ length: n }, () => {
      const w = new Worker(new URL('./texgen.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<MaterialMaps | { error: string }>) => {
        const job = running.get(w)!; running.delete(w); idle.push(w);
        if ('error' in e.data) job.reject(new Error(e.data.error)); else job.resolve(e.data);
        pump();
      };
      w.onerror = (e) => { const job = running.get(w); running.delete(w); idle.push(w); job?.reject(e); pump(); };
      return w;
    });
    idle.push(...workers);
    return workers;
  } catch { workers = null; return null; }
}
function pump() {
  while (idle.length && queue.length) {
    const w = idle.pop()!, job = queue.shift()!;
    running.set(w, job);
    w.postMessage({ id: job.id, res: job.res });
  }
}

const inflight = new Map<string, Promise<MaterialMaps>>();
/** One material's maps at a tier: cache → worker → (no workers) main thread. */
export function materialMaps(id: MaterialId, tier: MaterialTier = 'high'): Promise<MaterialMaps> {
  // a photo-scanned set (scans.ts) wins when there is one; it is decoded from the (HTTP-cached) WebP files each visit
  // rather than kept in IndexedDB, where raw 2K maps would take tens of MB per set. `?scans=0` keeps the generator.
  const useScan = hasScan(id) && !(typeof location !== 'undefined' && /[?&]scans=0/.test(location.search));
  const res = useScan ? scanRes(id, tier) : tierRes(id, tier), k = useScan ? `scan:${id}:${res}` : keyOf(id, res);
  let p = inflight.get(k);
  if (p) return p;
  if (useScan) {
    p = scanMaterial(id, res).catch((e) => { console.warn('[materials] scan failed, using the generator', id, e); return generateMaterial(id, tierRes(id, tier)); });
    inflight.set(k, p);
    return p;
  }
  p = (async () => {
    const hit = await cacheGet(k);
    if (hit) return hit;
    const m = pool()
      ? await new Promise<MaterialMaps>((resolve, reject) => { queue.push({ id, res, resolve, reject }); pump(); })
      : generateMaterial(id, res);
    void cachePut(k, m);
    return m;
  })();
  inflight.set(k, p);
  return p;
}

/** Everything a scene needs, generated in parallel. */
export async function materialSet(ids: MaterialId[], tier: MaterialTier = 'high'): Promise<Map<MaterialId, MaterialMaps>> {
  const out = await Promise.all(ids.map((id) => materialMaps(id, tier)));
  return new Map(ids.map((id, i) => [id, out[i]]));
}

export * from './platformTextures';

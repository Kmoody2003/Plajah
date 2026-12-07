// Pulse 8.3 — a small pool of stem workers (services/pulse/stemWorker.ts), so every instrument in a
// phrase renders on its own core instead of queueing on the browser's one worklet render thread.

import { DSP_ABI_VERSION, getModule } from '../melos/beats/engine/InstrumentHost';

interface Pending { resolve: (v: { L: Float32Array; R: Float32Array }) => void; reject: (e: Error) => void; worker: number }

let workers: Worker[] | null = null;
/** Stems queued or rendering on each worker; a new stem goes to the least-loaded one. */
let load: number[] = [];
let broken = false;
let nextId = 1;
/** Worker-side time of the last stem (setup = engine + messages, render = the audio loop). */
export let lastStemMs: { setup: number; render: number } | null = null;
const pending = new Map<number, Pending>();

/** Workers are available (a browser with module workers) and haven't failed. */
export function stemWorkersAvailable(): boolean {
  return !broken && typeof Worker !== 'undefined' && typeof window !== 'undefined';
}

function pool(): Worker[] {
  if (workers) return workers;
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  // One per instrument seat a phrase can have (6), leaving cores for the page and the mix.
  // Phones are big.LITTLE: 8 "cores" is often 1 prime + 3 big + 4 little. Workers past the big
  // cores land on little cores, run 3–4× slower and wake the whole cluster (heat → throttle), so
  // phones and tablets get at most 3.
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  const phone = /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  const n = Math.max(2, Math.min(phone ? 3 : 6, cores - 2));
  load = new Array(n).fill(0);
  workers = Array.from({ length: n }, () => {
    const w = new Worker(new URL('./stemWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const { id, L, R, ms, error } = e.data ?? {};
      lastStemMs = ms ?? null;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      load[p.worker]--;
      if (error) p.reject(new Error(error)); else p.resolve({ L, R });
    };
    w.onerror = (e) => {
      broken = true;
      for (const [id, p] of pending) { pending.delete(id); load[p.worker]--; p.reject(new Error(e.message || 'stem worker failed')); }
    };
    return w;
  });
  return workers;
}

/** Render one recorded instrument (Instrument.createRecorder) for `frames` frames. */
export async function renderStemInWorker(messages: Array<Record<string, unknown>>, frames: number, sampleRate: number): Promise<{ L: Float32Array; R: Float32Array }> {
  const module = await getModule();
  const ws = pool();
  const id = nextId++;
  let wi = 0;
  for (let i = 1; i < ws.length; i++) if (load[i] < load[wi]) wi = i;
  load[wi]++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, worker: wi });
    ws[wi].postMessage({ id, module, abi: DSP_ABI_VERSION, sampleRate, frames, messages });
  });
}

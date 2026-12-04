// Browser embedding lane. The first use downloads the model into the browser's cache, so only create
// it after the person has said yes. dispose() ends the worker, which frees all of its memory.
import { EMBED_MODEL_ID, QUERY_PREFIX } from './embedModel';
import type { Embedder } from './types';

export function createBrowserEmbedder(): Embedder {
  let worker: Worker | null = null;
  let next = 0;
  const waiting = new Map<number, { ok: (v: Float32Array[]) => void; no: (e: Error) => void }>();

  const stop = (error: Error) => {
    worker?.terminate();
    worker = null;
    for (const w of waiting.values()) w.no(error);
    waiting.clear();
  };

  const start = () => {
    if (worker) return worker;
    worker = new Worker(new URL('./embed.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; vectors?: Float32Array[]; error?: string }>) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      waiting.delete(e.data.id);
      if (e.data.vectors) w.ok(e.data.vectors); else w.no(new Error(e.data.error || 'Embedding failed.'));
    };
    worker.onerror = e => stop(new Error(e.message || 'The embedding worker stopped.'));
    return worker;
  };

  return {
    id: EMBED_MODEL_ID,
    embed: (texts, kind, signal) => new Promise<Float32Array[]>((ok, no) => {
      signal?.throwIfAborted();
      const id = ++next;
      waiting.set(id, { ok, no });
      signal?.addEventListener('abort', () => { if (waiting.delete(id)) no(new DOMException('Aborted', 'AbortError')); }, { once: true });
      start().postMessage({ id, texts: kind === 'query' ? texts.map(t => QUERY_PREFIX + t) : texts });
    }),
    dispose: async () => { stop(new Error('Embedder closed.')); },
  };
}

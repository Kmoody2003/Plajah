// Runs the embedder off the main thread, on the processor (wasm), so it never competes for the GPU.
import { EMBED_MODEL_REPO } from './embedModel';

let extractor: Promise<any> | null = null;

const load = () => (extractor ??= (async () => {
  const { pipeline } = await import('@huggingface/transformers');
  return pipeline('feature-extraction', EMBED_MODEL_REPO, { dtype: 'q8', device: 'wasm' } as any);
})());

self.onmessage = async (event: MessageEvent<{ id: number; texts: string[] }>) => {
  const { id, texts } = event.data;
  try {
    const run = await load();
    // bge is trained for CLS pooling.
    const out = await run(texts, { pooling: 'cls', normalize: true });
    const [rows, dims] = out.dims as [number, number];
    const vectors = Array.from({ length: rows }, (_, i) => Float32Array.from(out.data.slice(i * dims, (i + 1) * dims)));
    (self as any).postMessage({ id, vectors });
  } catch (e: any) {
    extractor = null;
    (self as any).postMessage({ id, error: String(e?.message || e) });
  }
};

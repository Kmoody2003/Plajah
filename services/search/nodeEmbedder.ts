// bge-small embeddings on the server, without native code. The API runs on Alpine (musl), where the
// native onnxruntime-node build does not load, and @huggingface/transformers' Node build imports it
// eagerly. So: the pure-JS tokenizer + onnxruntime-web's WebAssembly engine, which runs the same on
// Windows, glibc and Alpine. Model files come from the Hub once and are kept in the temp folder.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EMBED_MODEL_REPO } from '../grounding/embedModel';

const FILES = ['tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx'] as const;
const MAX_TOKENS = 256; // titles + short descriptions; the opening of a text says what it is

async function fetchCached(file: string): Promise<Buffer> {
  const dir = path.join(os.tmpdir(), 'plajah-embed', EMBED_MODEL_REPO.replace('/', '__'));
  const local = path.join(dir, file.replace('/', '__'));
  try { return await fs.readFile(local); } catch { /* not cached yet */ }
  const res = await fetch(`https://huggingface.co/${EMBED_MODEL_REPO}/resolve/main/${file}`);
  if (!res.ok) throw new Error(`model file ${file}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(local + '.part', buf);
  await fs.rename(local + '.part', local);
  return buf;
}

interface Loaded { tokenizer: any; session: any; ort: any }
let loading: Promise<Loaded> | null = null;

const load = () => (loading ??= (async () => {
  const [tok, cfg, model] = await Promise.all(FILES.map(fetchCached));
  const { Tokenizer } = await import('@huggingface/tokenizers');
  const ort: any = await import('onnxruntime-web');
  ort.env.wasm.numThreads = 1; // no worker threads on the server; batches are small
  const tokenizer = new Tokenizer(JSON.parse(tok.toString('utf8')), JSON.parse(cfg.toString('utf8')));
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
  return { tokenizer, session, ort };
})().catch(e => { loading = null; throw e; }));

/** CLS-pooled, L2-normalised 384-d vectors, matching transformers.js `pooling: 'cls', normalize: true`. */
export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  if (!texts.length) return [];
  const { tokenizer, session, ort } = await load();
  const enc = texts.map(t => {
    const ids: number[] = tokenizer.encode(t).ids;
    // keep [CLS] … [SEP] when cutting a long text
    return ids.length > MAX_TOKENS ? [...ids.slice(0, MAX_TOKENS - 1), ids[ids.length - 1]] : ids;
  });
  const L = Math.max(...enc.map(e => e.length));
  const B = enc.length;
  const ids = new BigInt64Array(B * L);
  const mask = new BigInt64Array(B * L);
  enc.forEach((e, b) => e.forEach((id, i) => { ids[b * L + i] = BigInt(id); mask[b * L + i] = 1n; }));
  const feeds: Record<string, any> = {
    input_ids: new ort.Tensor('int64', ids, [B, L]),
    attention_mask: new ort.Tensor('int64', mask, [B, L]),
  };
  if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = new ort.Tensor('int64', new BigInt64Array(B * L), [B, L]);
  const out = await session.run(feeds);
  const hidden = (out.last_hidden_state ?? out[session.outputNames[0]]) as { data: Float32Array; dims: number[] };
  const D = hidden.dims[2];
  return Array.from({ length: B }, (_, b) => {
    const v = hidden.data.slice(b * L * D, b * L * D + D); // token 0 = [CLS]
    let n = 0; for (let i = 0; i < D; i++) n += v[i] * v[i];
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < D; i++) v[i] /= n;
    return v;
  });
}

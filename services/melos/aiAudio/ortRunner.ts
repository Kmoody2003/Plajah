// ONNX Runtime web sessions on the best device: NPU (WebNN) → GPU (WebGPU) → CPU (wasm).
// Worker-only (imported by aiAudio.worker.ts). Each attempt must load AND pass a warm-up run
// with finite output, otherwise the next device is tried — an EP that "loads" but returns NaNs
// (as fp16 Whisper did on the Intel iGPU, see Ambo) counts as a failure.

import * as ort from 'onnxruntime-web';
import { DEVICE_LABEL, type AiDevice } from './device';

let envSet = false;
function setupEnv(): void {
  if (envSet) return;
  envSet = true;
  try { ort.env.logLevel = 'error'; } catch { /* */ }
  // Not cross-origin isolated → no wasm threads; say so instead of letting ORT probe and warn.
  try { ort.env.wasm.numThreads = (globalThis as any).crossOriginIsolated ? Math.min(4, (navigator as any).hardwareConcurrency || 2) : 1; } catch { /* */ }
  try { (ort.env as any).webgpu.powerPreference = 'high-performance'; } catch { /* */ }
}

function providers(device: AiDevice): ort.InferenceSession.SessionOptions['executionProviders'] {
  switch (device) {
    case 'webnn-npu': return [{ name: 'webnn', deviceType: 'npu' } as any];
    case 'webnn-gpu': return [{ name: 'webnn', deviceType: 'gpu' } as any];
    case 'webgpu': return ['webgpu'];
    default: return ['wasm'];
  }
}

export interface OpenedSession {
  session: ort.InferenceSession;
  device: AiDevice;
  loadMs: number;
  warmMs: number;
  tried: { device: AiDevice; error: string }[];
}

const bytesCache = new Map<string, Promise<Uint8Array>>();
function modelBytes(url: string): Promise<Uint8Array> {
  let p = bytesCache.get(url);
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`model ${url}: HTTP ${r.status}`);
      if (/text\/html/i.test(r.headers.get('content-type') || '')) throw new Error(`model ${url} is missing (server answered with HTML)`);
      return new Uint8Array(await r.arrayBuffer());
    });
    bytesCache.set(url, p);
    p.catch(() => bytesCache.delete(url));
  }
  return p;
}

const now = () => performance.now();

/**
 * Open `url` on the first device in `order` that loads and survives `warm` (which runs one
 * representative inference and returns false if the output is unusable).
 */
export async function openOnBestDevice(
  url: string,
  order: AiDevice[],
  /** One representative inference (after a first compile run): ms it took, or false if the output is unusable. */
  warm: (s: ort.InferenceSession) => Promise<number | false>,
  freeDims?: Record<string, number>,
  budgetMs?: number,
): Promise<OpenedSession> {
  setupEnv();
  const bytes = await modelBytes(url);
  const tried: OpenedSession['tried'] = [];
  for (const device of order) {
    const t0 = now();
    let session: ort.InferenceSession | null = null;
    try {
      const opts: ort.InferenceSession.SessionOptions = {
        executionProviders: providers(device),
        graphOptimizationLevel: 'all',
      };
      // WebNN compiles static graphs: pin symbolic dims (batch = 1).
      if (device.startsWith('webnn') && freeDims) opts.freeDimensionOverrides = { ...freeDims };
      session = await ort.InferenceSession.create(bytes, opts);
      const loadMs = Math.round(now() - t0);
      const t1 = now();
      const steady = await warm(session);
      const warmMs = Math.round(now() - t1);
      if (steady === false) throw new Error('warm-up output was not finite');
      const last = device === order[order.length - 1];
      if (budgetMs && steady > budgetMs && !last) throw new Error(`too slow: ${steady.toFixed(1)} ms per run (budget ${budgetMs} ms)`);
      console.info(`[ai-audio] ${url.split('/').pop()} on ${DEVICE_LABEL[device]} · load ${loadMs} ms · warm ${warmMs} ms`);
      return { session, device, loadMs, warmMs, tried };
    } catch (e) {
      tried.push({ device, error: String((e as Error)?.message || e).slice(0, 300) });
      console.warn(`[ai-audio] ${url.split('/').pop()} failed on ${DEVICE_LABEL[device]}:`, e);
      try { await session?.release(); } catch { /* */ }
    }
  }
  throw new Error(`no device could run ${url}: ${tried.map((t) => `${t.device}: ${t.error}`).join(' | ')}`);
}

export const allFinite = (a: ArrayLike<number>): boolean => {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
};

export { ort };

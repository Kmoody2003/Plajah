// Which accelerators this browser exposes. Runs on the main thread or inside a worker (WebNN
// and WebGPU are both exposed to dedicated workers), so each AI worker probes for itself.
//
//   NPU   — WebNN `navigator.ml.createContext({ deviceType: 'npu' })`. Edge/Chrome ship WebNN
//           behind a flag today (chrome://flags/#web-machine-learning-neural-network); on Windows
//           it runs on DirectML / Windows ML, so the Intel/AMD/Qualcomm NPU is reachable.
//   GPU   — WebGPU adapter (high-performance), with its name and fp16 support.
//   CPU   — ONNX Runtime wasm (SIMD). Always there. Single-threaded: the site is not
//           cross-origin isolated, so no SharedArrayBuffer / wasm threads.
//
// In the native WinUI app the same ONNX files go through Windows ML / ONNX Runtime with the
// NPU/DirectML execution providers; this module is the browser half of that plan.

export type AiDevice = 'webnn-npu' | 'webnn-gpu' | 'webgpu' | 'wasm';
export const DEVICE_ORDER: AiDevice[] = ['webnn-npu', 'webgpu', 'wasm'];

export const DEVICE_LABEL: Record<AiDevice, string> = {
  'webnn-npu': 'NPU (WebNN)',
  'webnn-gpu': 'GPU (WebNN)',
  webgpu: 'GPU (WebGPU)',
  wasm: 'CPU (wasm)',
};

export interface AiDeviceProbe {
  webnn: boolean;            // navigator.ml exists at all
  npu: boolean;
  webnnGpu: boolean;
  webgpu: boolean;
  gpuName: string;
  gpuF16: boolean;
  crossOriginIsolated: boolean;
  cores: number;
  notes: string[];
}

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]).catch(() => null);

let cached: Promise<AiDeviceProbe> | null = null;

export function probeAiDevices(force = false): Promise<AiDeviceProbe> {
  if (cached && !force) return cached;
  cached = (async () => {
    const g: any = globalThis as any;
    const nav: any = g.navigator || {};
    const notes: string[] = [];
    const out: AiDeviceProbe = {
      webnn: !!nav.ml, npu: false, webnnGpu: false, webgpu: false, gpuName: '', gpuF16: false,
      crossOriginIsolated: !!g.crossOriginIsolated, cores: nav.hardwareConcurrency || 1, notes,
    };
    if (nav.ml?.createContext) {
      const npu = await withTimeout(nav.ml.createContext({ deviceType: 'npu' }), 4000);
      out.npu = !!npu;
      const gpu = await withTimeout(nav.ml.createContext({ deviceType: 'gpu' }), 4000);
      out.webnnGpu = !!gpu;
      if (!npu) notes.push('WebNN is on but no NPU context was granted');
    } else {
      notes.push('WebNN is off — enable chrome://flags/#web-machine-learning-neural-network (Edge: edge://flags) to reach the NPU');
    }
    if (nav.gpu?.requestAdapter) {
      const ad: any = await withTimeout(nav.gpu.requestAdapter({ powerPreference: 'high-performance' }), 4000);
      if (ad) {
        out.webgpu = true;
        out.gpuF16 = !!ad.features?.has?.('shader-f16');
        const info = ad.info || (await withTimeout(ad.requestAdapterInfo?.() ?? Promise.resolve(null), 1000));
        out.gpuName = [info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || 'WebGPU adapter';
      } else notes.push('WebGPU adapter request failed');
    } else notes.push('WebGPU is not available here');
    if (!out.crossOriginIsolated) notes.push('Not cross-origin isolated: CPU inference is single-threaded per worker');
    return out;
  })();
  return cached;
}

/** The devices to try, best first, given a probe (or a forced device). */
export function deviceCandidates(p: AiDeviceProbe, forced?: AiDevice | 'auto', allowed?: AiDevice[]): AiDevice[] {
  if (forced && forced !== 'auto') return [forced];
  const have = (d: AiDevice) => d === 'wasm' || (d === 'webnn-npu' && p.npu) || (d === 'webnn-gpu' && p.webnnGpu) || (d === 'webgpu' && p.webgpu);
  const list = (allowed || DEVICE_ORDER).filter(have);
  if (!list.includes('wasm')) list.push('wasm');
  return list;
}

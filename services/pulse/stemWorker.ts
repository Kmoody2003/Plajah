// Pulse 8.3 — renders one instrument stem off the audio thread.
//
// Runs the real instrument worklet (services/melos/beats/engine/instrumentProcessor.worklet.js)
// inside a Web Worker: the same file, the same Rust/WASM core, the same 128-frame render quanta and
// the same message order as an OfflineAudioContext bounce, so the stem is the same audio. Chrome
// renders every offline context's worklets on one thread, so stems "rendered in parallel" there
// actually queue behind the slowest one; in workers each stem gets its own core.

import workletUrl from '../melos/beats/engine/instrumentProcessor.worklet.js?url';

const QUANTUM = 128;
const g = globalThis as any;
let Processor: any = null;

g.AudioWorkletProcessor = class {
  port = {
    error: '',
    postMessage(m: { type?: string; message?: string }) {
      if (m.type === 'error') this.error = m.message || 'unknown processor error';
    },
    onmessage: null as unknown,
  };
};
g.registerProcessor = (_name: string, cls: unknown) => { Processor = cls; };
g.sampleRate = 44100;
g.currentFrame = 0;
g.currentTime = 0;
const loaded = import(/* @vite-ignore */ workletUrl);
// One DSP build per worker. Synchronous jobs reuse the heap after pa_destroy.
let idle: { abi: number; exports: WebAssembly.Exports } | undefined;

export interface StemJob {
  id: number;
  module: WebAssembly.Module;
  abi: number;
  sampleRate: number;
  frames: number;
  messages: Array<Record<string, unknown>>;
}

self.onmessage = async (e: MessageEvent<StemJob>) => {
  const { id, module, abi, sampleRate, frames, messages } = e.data;
  try {
    await loaded;
    if (!Processor) throw new Error('instrument worklet did not register');
    g.sampleRate = sampleRate;
    g.currentFrame = 0;
    g.currentTime = 0;
    const t0 = performance.now();
    const reusableExports = idle?.abi === abi ? idle.exports : undefined;
    idle = undefined;
    const proc = new Processor({ processorOptions: { module, abi, reusableExports } });
    if (!proc.ready) throw new Error('instrument engine did not start: ' + (proc.port.error || 'no processor response'));
    for (const m of messages) proc.onMessage(m);
    const t1 = performance.now();
    const L = new Float32Array(frames), R = new Float32Array(frames);
    const outs = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
    for (let f = 0; f < frames; f += QUANTUM) {
      g.currentFrame = f;
      g.currentTime = f / sampleRate;
      outs[0].fill(0); outs[1].fill(0);
      proc.process([], [outs]);
      const n = Math.min(QUANTUM, frames - f);
      L.set(n === QUANTUM ? outs[0] : outs[0].subarray(0, n), f);
      R.set(n === QUANTUM ? outs[1] : outs[1].subarray(0, n), f);
    }
    const t2 = performance.now();
    if (!proc.ready || proc.port.error) throw new Error(proc.port.error || 'instrument stopped during render');
    proc.dispose();
    idle = { abi, exports: proc.x };
    (self as unknown as Worker).postMessage({ id, L, R, ms: { setup: t1 - t0, render: t2 - t1 } }, [L.buffer, R.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};

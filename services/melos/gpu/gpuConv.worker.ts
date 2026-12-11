/// <reference lib="webworker" />
// The GPU convolution worker: one per page, one WebGPU device, any number of convolvers.
//
// Each convolver gets its input straight from an audio-thread tap (chunks of K frames stamped with
// their context frame) and sends the convolved tail straight to a frame-addressed ring worklet, so
// neither the main thread nor the audio thread does any of the work. Each convolution channel
// reads one input channel (`inputs[c]`) and adds into one output channel (`outputs[c]`): a stereo
// reverb is 2 channels, a true-stereo one 4, an ambisonic-to-binaural decode 2 × the SH channels.
//
// The tail is the impulse response after its first `offset` frames (the browser's own
// ConvolverNode plays those), so each chunk's result is due `offset` frames after the chunk began:
// that is the GPU's whole time budget, with no latency added to the sound.

import { ConvGpu, irSpectra } from './convCore';

export type GpuConvMsg =
  | { type: 'init'; power?: GPUPowerPreference }
  | { type: 'create'; id: number; sampleRate: number; B: number; M: number; irs: Float32Array[]; inputs: number[]; outputs: number[]; nIn: number; nOut: number; offset: number; tap: MessagePort; ring: MessagePort }
  | { type: 'flush'; id: number }
  /** Stop using the GPU for this one (it moved to the CPU); its chunks are dropped. */
  | { type: 'pause'; id: number }
  /** Start again from silence; the result is whole again after one IR length. */
  | { type: 'resume'; id: number }
  | { type: 'remove'; id: number };

interface Conv {
  id: number; gpu: ConvGpu; K: number; M: number; inputs: number[]; outputs: number[]; nIn: number; nOut: number;
  offset: number; ring: MessagePort; tap: MessagePort; epoch: number; silent: number; tailFrames: number;
  queue: Array<{ frame: number; data: Float32Array }>; paused: boolean;
  n: number; sumMs: number; maxMs: number; skipped: number;
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let device: GPUDevice | null = null;
const convs = new Map<number, Conv>();

async function init(power: GPUPowerPreference) {
  try {
    const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
    if (!gpu) throw new Error('no WebGPU');
    const adapter = await gpu.requestAdapter({ powerPreference: power });
    if (!adapter) throw new Error('no adapter');
    device = await adapter.requestDevice({
      requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize },
    });
    device.lost.then((l) => { device = null; ctx.postMessage({ type: 'lost', reason: l.message }); });
    const info: { vendor?: string; architecture?: string; description?: string } = (adapter as any).info ?? {};
    ctx.postMessage({ type: 'ready', adapter: [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'WebGPU' });
  } catch (e) {
    ctx.postMessage({ type: 'fail', reason: String((e as Error)?.message ?? e) });
  }
}

let inflight = false;
let rounds = 0, roundSum = 0, sampleRate = 48000;

/**
 * Every convolver's next chunk goes into ONE command buffer and ONE submit, so many reverbs cost
 * the GPU one round trip per chunk instead of one each (eight halls: one ~5 ms trip, not eight).
 */
async function pump() {
  if (inflight) return;
  inflight = true;
  try {
    for (;;) {
      if (!device) break;
      const batch: Array<{ c: Conv; frame: number; epoch: number; x: Float32Array }> = [];
      let waiting = false;
      for (const c of convs.values()) {
        const next = c.queue.shift();
        if (!next) continue;
        if (c.queue.length) waiting = true;
        const { frame, data } = next;
        const K = c.K, chs = c.inputs.length;
        let quiet = true;
        for (let i = 0; i < data.length; i++) if (data[i] !== 0) { quiet = false; break; }
        c.silent = quiet ? c.silent + K : 0;
        if (quiet && c.silent > c.tailFrames + K) {
          // Long silence: the GPU's history is all zeros, so the result is too. Keep the ring's
          // clock moving without touching the GPU.
          c.skipped++;
          c.ring.postMessage({ frame: frame + c.offset, frames: K, epoch: c.epoch });
          continue;
        }
        const x = new Float32Array(chs * K);
        for (let ch = 0; ch < chs; ch++) x.set(data.subarray(c.inputs[ch] * K, c.inputs[ch] * K + K), ch * K);
        batch.push({ c, frame, epoch: c.epoch, x });
      }
      if (batch.length) {
        const t0 = performance.now();
        const enc = device.createCommandEncoder();
        const bytes = batch.map((b) => b.c.gpu.encode(enc, b.x, b.c.M));
        device.queue.submit([enc.finish()]);
        const ys = await Promise.all(batch.map((b, i) => b.c.gpu.read(bytes[i])));
        const dt = performance.now() - t0;
        // GPU load = round trip / the audio time one chunk covers. Near 1 a new convolver
        // would make everyone late, so GpuConvolver starts it on the CPU instead.
        roundSum += dt / ((batch[0].c.K / sampleRate) * 1000);
        if (++rounds === 24) { ctx.postMessage({ type: 'load', ratio: roundSum / rounds, convs: batch.length }); rounds = 0; roundSum = 0; }
        batch.forEach(({ c, frame, epoch }, i) => {
          const y = ys[i], K = c.K, out = new Float32Array(2 * K);
          for (let ch = 0; ch < c.inputs.length; ch++) {
            const o = Math.min(1, c.outputs[ch]) * K, src = ch * K;
            for (let j = 0; j < K; j++) out[o + j] += y[src + j];
          }
          if (epoch === c.epoch && convs.get(c.id) === c) c.ring.postMessage({ frame: frame + c.offset, frames: K, epoch, samples: out }, [out.buffer]);
          c.n++; c.sumMs += dt; c.maxMs = Math.max(c.maxMs, dt);
          if (c.n % 64 === 0) {
            ctx.postMessage({ type: 'stat', id: c.id, avgMs: c.sumMs / 64, maxMs: c.maxMs, skipped: c.skipped, backlog: c.queue.length, batch: batch.length });
            c.sumMs = 0; c.maxMs = 0;
          }
        });
      }
      if (!batch.length && !waiting) {
        let any = false;
        for (const c of convs.values()) if (c.queue.length) { any = true; break; }
        if (!any) break;
      }
    }
  } catch (e) {
    ctx.postMessage({ type: 'lost', reason: String((e as Error)?.message ?? e) });
  } finally {
    inflight = false;
  }
}

ctx.onmessage = (e: MessageEvent<GpuConvMsg>) => {
  const m = e.data;
  switch (m.type) {
    case 'init':
      void init(m.power ?? 'low-power');
      break;
    case 'create': {
      if (!device) { ctx.postMessage({ type: 'error', id: m.id, reason: 'no device' }); break; }
      sampleRate = m.sampleRate;
      const { P, spec, fft } = irSpectra(m.B, m.irs);
      const gpu = new ConvGpu(device, m.B, m.irs.length, P, spec, fft, m.M);
      const c: Conv = {
        id: m.id, gpu, K: m.B * m.M, M: m.M, inputs: m.inputs, outputs: m.outputs, nIn: m.nIn, nOut: m.nOut,
        offset: m.offset, ring: m.ring, tap: m.tap, epoch: 0, silent: 0, tailFrames: P * m.B,
        queue: [], paused: false, n: 0, sumMs: 0, maxMs: 0, skipped: 0,
      };
      // Compile the pipelines and touch every buffer before audio arrives: the first submit is
      // slow, and a slow first chunk would look like a late GPU. Silent input leaves the
      // convolution state silent, so this changes nothing audible.
      const warm = async () => {
        for (let i = 0; i < 2; i++) await gpu.process(new Float32Array(m.irs.length * c.K), m.M);
        m.tap.onmessage = (ev) => { if (!c.paused) { c.queue.push(ev.data); void pump(); } };
        convs.set(m.id, c);
        ctx.postMessage({ type: 'created', id: m.id, partitions: P });
      };
      warm().catch((err) => ctx.postMessage({ type: 'error', id: m.id, reason: String(err?.message ?? err) }));
      break;
    }
    case 'flush': {
      const c = convs.get(m.id);
      if (c) { c.epoch++; c.queue.length = 0; }
      break;
    }
    case 'pause': {
      const c = convs.get(m.id);
      if (c) { c.paused = true; c.queue.length = 0; c.epoch++; }
      break;
    }
    case 'resume': {
      const c = convs.get(m.id);
      if (c && c.paused) { c.gpu.reset(); c.silent = 0; c.paused = false; }
      break;
    }
    case 'remove': {
      const c = convs.get(m.id);
      if (c) { convs.delete(m.id); c.tap.close(); c.ring.close(); setTimeout(() => c.gpu.destroy(), 500); }
      break;
    }
  }
};

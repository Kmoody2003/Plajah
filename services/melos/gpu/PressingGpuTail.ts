// The long tail of a Rust reverb (The Pressing: reverb, spaces, cosmos) on the GPU.
//
// The Rust device keeps the first 4096 frames of its impulse response (zero latency, cheap) and
// can take the rest — almost all of a long reverb's cost — from outside (rust/plajah-fx/src/
// conv.rs). Its worklet (engine/pressing.worklet.js) streams the convolver's input to the GPU
// worker and plays the tail that comes back; this class runs the GPU side for one convolver
// version: register it, let it warm up unheard for one IR length, switch the device over, and
// hand back to the CPU (one 2048-frame period, then a 30 ms crossfade) whenever the GPU is busy
// or lost. A new IR is a new version; the old one rings out on its own tail.

import { GpuTail, gpuAudioReady } from './GpuConvolver';

/** Frames the Rust device keeps (conv.rs A_END): the GPU's time budget per chunk. */
const RUST_HEAD = 4096;

export class PressingGpuTail extends GpuTail {
  private constructor(private ctx: BaseAudioContext, private port: MessagePort, readonly version: number) {
    super();
    // Rust restarts its own level B at the next period boundary and needs one full period
    // (2 × 2048 frames at most) plus a 30 ms crossfade: keep the GPU tail coming meanwhile.
    this.handbackMs = 250;
  }

  /** Starts the GPU copy of `version`'s tail, or returns null when WebGPU isn't usable here. */
  static async create(ctx: BaseAudioContext, port: MessagePort, version: number, l: Float32Array, r: Float32Array): Promise<PressingGpuTail | null> {
    const adapter = await gpuAudioReady();
    if (!adapter) return null;
    const t = new PressingGpuTail(ctx, port, version);
    t.adapter = adapter;
    const tapCh = new MessageChannel();
    const ringCh = new MessageChannel();
    try {
      await t.attach({ sampleRate: ctx.sampleRate, irs: [l, r], inputs: [0, 1], outputs: [0, 1], nIn: 2, offset: RUST_HEAD, B: 1024, M: 1, tap: tapCh.port2, ring: ringCh.port2 });
    } catch (e) {
      console.warn('[gpu-audio] reverb tail stays on the CPU', e);
      t.dispose();
      return null;
    }
    // Wired only now: chunks streamed while the worker warmed up would all arrive late.
    port.postMessage({ type: 'gpuWire', version, tap: tapCh.port1, ring: ringCh.port1 }, [tapCh.port1, ringCh.port1]);
    t.activateWarm();
    return t;
  }

  /** The worklet's ring report for this version. */
  report(d: { missed: number; late: number }) { this.ringReport(d); }

  protected nowMs() { return this.ctx.currentTime * 1000; }
  protected flushRing() { this.port.postMessage({ type: 'gpuFlush', version: this.version }); }
  protected toCpu() { this.port.postMessage({ type: 'gpuExt', version: this.version, on: false }); }
  protected toGpu() { this.port.postMessage({ type: 'gpuExt', version: this.version, on: true }); }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.detach();
    try { this.port.postMessage({ type: 'gpuDrop', version: this.version }); } catch { /* */ }
  }
}

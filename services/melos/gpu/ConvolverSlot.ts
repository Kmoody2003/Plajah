// A drop-in stand-in for a ConvolverNode whose long tail moves to the GPU.
//
//   const slot = new ConvolverSlot(ctx);  src.connect(slot.input);  slot.output.connect(dst);
//   slot.buffer = ir;                      // same meaning as ConvolverNode.buffer (normalize too)
//
// A new IR plays at once through a plain ConvolverNode, exactly as before. When the IR is long
// enough to be worth it and the context is live, a GpuConvolver is built for it in the background
// (after knob drags settle) and crossfaded in; the ConvolverNode then drops its buffer, so it
// stops costing the CPU. Offline renders, `plajah.gpuAudio = cpu`, browsers without WebGPU and short
// IRs simply stay on the ConvolverNode. GpuConvolver itself falls back to the CPU when the GPU is
// busy or lost, so the sound never depends on the GPU being there.

// GpuConvolver (and its worklet URLs) loads only when a reverb actually goes to the GPU, so every
// page and Node test that merely builds effects never pulls it in.
import type { GpuConvolver } from './GpuConvolver';
import { gpuAudioMode } from './policy';

/** IRs shorter than this stay on the CPU: the GPU would only save a short tail. */
const MIN_GPU_SECONDS = 0.5;
/** Wait this long after the last IR change before building the GPU copy (knob drags). */
const SETTLE_MS = 400;
const FADE_S = 0.04;

/** ConvolverNode's own normalization scale (Web Audio spec, "normalize" = true). */
export function convolverNormalizeScale(buf: AudioBuffer): number {
  const n = buf.numberOfChannels;
  let power = 0;
  for (let c = 0; c < n; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) power += d[i] * d[i];
  }
  power = Math.sqrt(power / (n * buf.length));
  if (!Number.isFinite(power) || power < 0.000125) power = 0.000125;
  let scale = (1 / power) * Math.pow(10, -58 / 20); // −58 dB gain calibration
  scale *= 44100 / buf.sampleRate;
  if (n === 4) scale *= 0.5;
  return scale;
}

/** The GpuConvolver channel layout that matches what a ConvolverNode does with this IR. */
function layout(buf: AudioBuffer, scale: number) {
  const ch = (c: number) => {
    const d = buf.getChannelData(c);
    if (scale === 1) return d.slice();
    const o = new Float32Array(d.length);
    for (let i = 0; i < d.length; i++) o[i] = d[i] * scale;
    return o;
  };
  if (buf.numberOfChannels === 4) {
    // True stereo: L = inL*c0 + inR*c2, R = inL*c1 + inR*c3.
    return { irs: [ch(0), ch(1), ch(2), ch(3)], inputs: [0, 0, 1, 1], outputs: [0, 1, 0, 1] };
  }
  if (buf.numberOfChannels >= 2) return { irs: [ch(0), ch(1)], inputs: [0, 1], outputs: [0, 1] };
  const m = ch(0);
  return { irs: [m, m], inputs: [0, 1], outputs: [0, 1] };
}

export class ConvolverSlot {
  readonly input: GainNode;
  readonly output: GainNode;
  /** Same as ConvolverNode.normalize; set before `buffer`. */
  normalize = true;

  private cpu: ConvolverNode;
  private cpuGain: GainNode;
  private gpu: { conv: GpuConvolver; gain: GainNode; buf: AudioBuffer } | null = null;
  private current: AudioBuffer | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private disposed = false;

  constructor(private ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.cpu = ctx.createConvolver();
    this.cpuGain = ctx.createGain();
    this.input.connect(this.cpu);
    this.cpu.connect(this.cpuGain);
    this.cpuGain.connect(this.output);
  }

  get buffer(): AudioBuffer | null { return this.current; }

  set buffer(buf: AudioBuffer | null) {
    if (this.disposed || buf === this.current) return;
    this.current = buf;
    this.generation++;
    // New IR: play it now on the CPU and retire the GPU copy of the old one.
    this.cpu.normalize = this.normalize;
    this.cpu.buffer = buf;
    this.fade(this.cpuGain, 1);
    this.retireGpu();
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (buf && this.wantsGpu(buf)) {
      const gen = this.generation;
      this.timer = setTimeout(() => { this.timer = null; void this.buildGpu(buf, gen); }, SETTLE_MS);
    }
  }

  /** Where the tail runs right now (for meters and the lab). */
  get path(): 'gpu' | 'cpu' { return this.gpu?.conv.path === 'gpu' ? 'gpu' : 'cpu'; }

  /** Clears a GPU tail on transport stop (the ConvolverNode has no such call). */
  flush() { this.gpu?.conv.flush(); }

  private wantsGpu(buf: AudioBuffer) {
    if (typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext) return false;
    if (gpuAudioMode() === 'cpu') return false;
    if (!(globalThis.navigator as Navigator & { gpu?: unknown })?.gpu) return false;
    return buf.length / buf.sampleRate >= MIN_GPU_SECONDS && buf.sampleRate === this.ctx.sampleRate;
  }

  private async buildGpu(buf: AudioBuffer, gen: number) {
    const scale = this.normalize ? convolverNormalizeScale(buf) : 1;
    let conv: GpuConvolver;
    try {
      const { GpuConvolver } = await import('./GpuConvolver');
      if (this.disposed || gen !== this.generation) return;
      conv = await GpuConvolver.create(this.ctx, layout(buf, scale));
    } catch (e) {
      console.warn('[gpu-audio] reverb stays on the CPU', e);
      return;
    }
    if (this.disposed || gen !== this.generation) { conv.dispose(); return; }
    // GpuConvolver chose the CPU tail itself (no adapter, GPU busy at the start, policy): nothing
    // is saved by swapping, so keep the plain ConvolverNode, which is already playing.
    if (conv.gpuState === 'off') { conv.dispose(); return; }
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    this.input.connect(conv.input);
    conv.output.connect(gain);
    gain.connect(this.output);
    this.gpu = { conv, gain, buf };
    // The GPU copy starts from silence: let it hear one full IR length (muted, the ConvolverNode
    // still playing) so the crossfade lands on an identical tail instead of a thinned one.
    await new Promise((r) => setTimeout(r, buf.duration * 1000 + 100));
    if (this.disposed || this.gpu?.conv !== conv) return;
    this.fade(gain, 1);
    this.fade(this.cpuGain, 0);
    // After the crossfade the ConvolverNode holds no IR: it costs nothing until the next change.
    setTimeout(() => {
      if (this.gpu?.conv === conv && this.current === buf) this.cpu.buffer = null;
    }, (FADE_S * 1000) + 150);
  }

  private retireGpu() {
    const g = this.gpu;
    if (!g) return;
    this.gpu = null;
    // The old room stops hearing new input and rings out on its own while the new one builds up,
    // as a real space change would (a cut here would drop the wet signal for a moment).
    try { this.input.disconnect(g.conv.input); } catch { /* */ }
    if (g.gain.gain.value < 0.5) g.gain.gain.value = 0; // never faded in: nothing to ring out
    setTimeout(() => {
      g.gain.disconnect();
      g.conv.dispose();
    }, g.buf.duration * 1000 + 200);
  }

  private fade(g: GainNode, to: number) {
    const t = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(to, t + FADE_S);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    const g = this.gpu;
    this.gpu = null;
    if (g) { g.gain.disconnect(); g.conv.dispose(); }
    for (const n of [this.input, this.output, this.cpu, this.cpuGain]) { try { n.disconnect(); } catch { /* */ } }
  }
}

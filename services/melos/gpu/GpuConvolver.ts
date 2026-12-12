// A convolution reverb / body / binaural decoder whose long tail runs on the GPU.
//
// The impulse response is split at `head` frames. The browser's own ConvolverNode plays the head
// (short, cheap, zero latency). The tail goes to the GPU worker (gpuConv.worker.ts): an audio-
// thread tap streams the input there, and the convolved tail comes back to a frame-addressed ring
// exactly `head` frames after its input, so the GPU gets `head` frames (~85 ms) to answer and the
// sound has no added latency. The CPU then carries only the head: a 3 s stereo hall costs the CPU
// what an 85 ms one does.
//
// When the GPU can't keep up (busy with a game, a lost device, no WebGPU), the tail switches to
// a CPU ConvolverNode holding the same tail (crossfaded), and switches back after a clean spell
// that doubles each time it fails again. The CPU tail is only built and connected while it is in
// use, so GPU mode really does free the CPU.
//
// Each convolution channel c reads input channel `inputs[c]` and adds into output `outputs[c]`
// (0 = left, 1 = right): stereo = 2 channels, true stereo = 4, ambisonic → binaural = 2 × SH.

import tapUrl from './gpuConv.worklet.js?url';
import ringUrl from '../beats/engine/renderPool.worklet.js?url';
import type { GpuConvMsg } from './gpuConv.worker';
import { gpuAudioMode } from './policy';

export interface GpuConvolverOptions {
  /** One impulse response per convolution channel. */
  irs: Float32Array[];
  /** Input channel each convolution channel reads (default: c). */
  inputs?: number[];
  /** Output channel (0 L, 1 R) each convolution channel adds into (default: c % 2). */
  outputs?: number[];
  /** Input channel count (default: max(inputs) + 1). */
  channels?: number;
  /** Frames the CPU head covers = the GPU's time budget (default 4096, 85 ms at 48 kHz). */
  head?: number;
  /** GPU partition size (default 1024, the largest conv.wgsl fits in 16 KB of workgroup memory;
   *  GPU work per second scales with IR length / partition) and partitions per chunk (default 1). */
  partition?: number;
  blocksPerChunk?: number;
}

export type GpuConvPath = 'gpu' | 'cpu';

interface Hub {
  worker: Worker;
  ready: Promise<string | null>;
  ids: number;
  waiters: Map<number, (m: any) => void>;
  listeners: Set<(m: any) => void>;
  /** GPU round trip / chunk duration, from the worker; refreshed about twice a second. */
  load: number;
  loadAt: number;
}

let hub: Hub | null = null;
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

function getHub(): Hub {
  if (hub) return hub;
  const worker = new Worker(new URL('./gpuConv.worker.ts', import.meta.url), { type: 'module' });
  const h: Hub = { worker, ready: null as any, ids: 1, waiters: new Map(), listeners: new Set(), load: 0, loadAt: 0 };
  h.ready = new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), 8000);
    worker.addEventListener('message', (e) => {
      const m = e.data;
      if (m.type === 'load') { h.load = m.ratio; h.loadAt = performance.now(); }
      if (m.type === 'ready') { clearTimeout(t); resolve(m.adapter); }
      else if (m.type === 'fail') { clearTimeout(t); console.warn('[gpu-audio] WebGPU unavailable:', m.reason); resolve(null); }
      if (m.id != null && h.waiters.has(m.id) && (m.type === 'created' || m.type === 'error')) { h.waiters.get(m.id)!(m); h.waiters.delete(m.id); }
      for (const l of h.listeners) l(m);
    });
  });
  const power = (globalThis.localStorage?.getItem('plajah.gpuAudio.power') as GPUPowerPreference | null) ?? 'low-power';
  worker.postMessage({ type: 'init', power } satisfies GpuConvMsg);
  hub = h;
  return h;
}

/** The GPU adapter's name once ready, or null when WebGPU can't be used here. */
export function gpuAudioReady(): Promise<string | null> {
  if (!(globalThis.navigator as Navigator & { gpu?: unknown })?.gpu) return Promise.resolve(null);
  return getHub().ready;
}

function loadModules(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    p = Promise.all([ctx.audioWorklet.addModule(tapUrl), ctx.audioWorklet.addModule(ringUrl)]).then(() => undefined);
    loaded.set(ctx, p);
  }
  return p;
}

function monoBuffer(ctx: BaseAudioContext, data: Float32Array): AudioBuffer {
  const b = ctx.createBuffer(1, Math.max(1, data.length), ctx.sampleRate);
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return b;
}

/** One ConvolverNode per convolution channel, wired input → splitter → conv → merger → out. */
function convBank(ctx: BaseAudioContext, splitter: ChannelSplitterNode, merger: ChannelMergerNode, irs: Float32Array[], inputs: number[], outputs: number[]): ConvolverNode[] {
  return irs.map((h, c) => {
    const n = ctx.createConvolver();
    n.normalize = false;
    n.channelCount = 1;
    n.channelCountMode = 'explicit';
    n.buffer = monoBuffer(ctx, h);
    splitter.connect(n, inputs[c]);
    n.connect(merger, 0, outputs[c]);
    return n;
  });
}

export class GpuConvolver {
  readonly input: GainNode;
  readonly output: GainNode;
  path: GpuConvPath = 'cpu';
  /** off: no GPU at all; active: tail from the GPU; paused: on the CPU, GPU idle; warming: coming back. */
  gpuState: 'off' | 'active' | 'paused' | 'warming' = 'off';
  adapter: string | null = null;
  /** Last ring reports (debug): context ms, cumulative missed/late frames, lead. */
  history: Array<Record<string, number>> = [];
  stats = { gpuAvgMs: 0, gpuMaxMs: 0, skipped: 0, late: 0, missed: 0, switches: 0 };

  private splitter: ChannelSplitterNode;
  private headMerger: ChannelMergerNode;
  private gpuGain: GainNode;
  private cpuGain: GainNode;
  private cpuTail: { merger: ChannelMergerNode; convs: ConvolverNode[] } | null = null;
  private tap: AudioWorkletNode | null = null;
  private ring: AudioWorkletNode | null = null;
  private id = 0;
  private tailIrs: Float32Array[];
  private inputs: number[];
  private outputs: number[];
  private head: number;
  private lastBad = 0;
  private warmTimer: ReturnType<typeof setTimeout> | null = null;
  private onHub = (m: any) => {
    if (m.id !== this.id) return;
    if (m.type === 'stat') { this.stats.gpuAvgMs = m.avgMs; this.stats.gpuMaxMs = m.maxMs; this.stats.skipped = m.skipped; }
    if (m.type === 'error') this.fail(`gpu error: ${m.reason}`);
  };
  private onLost = (m: any) => { if (m.type === 'lost') this.fail(`device lost: ${m.reason}`, true); };
  private disposed = false;
  private gpuDead = false;
  private started = false;
  private strikes = 0;

  private constructor(private ctx: BaseAudioContext, o: GpuConvolverOptions) {
    const irs = o.irs;
    this.inputs = o.inputs ?? irs.map((_, c) => c);
    this.outputs = o.outputs ?? irs.map((_, c) => c % 2);
    const nIn = o.channels ?? Math.max(...this.inputs) + 1;
    this.head = Math.max(512, o.head ?? 4096);
    this.input = ctx.createGain();
    this.input.channelCount = nIn;
    this.input.channelCountMode = 'explicit';
    // Mono or stereo in: up-mix like a ConvolverNode does (a mono send reaches both sides).
    this.input.channelInterpretation = nIn <= 2 ? 'speakers' : 'discrete';
    this.output = ctx.createGain();
    this.splitter = ctx.createChannelSplitter(nIn);
    this.input.connect(this.splitter);
    this.headMerger = ctx.createChannelMerger(2);
    this.headMerger.connect(this.output);
    convBank(ctx, this.splitter, this.headMerger, irs.map((h) => h.subarray(0, Math.min(h.length, this.head))), this.inputs, this.outputs);
    this.tailIrs = irs.map((h) => h.length > this.head ? h.slice(this.head) : new Float32Array(0));
    this.gpuGain = ctx.createGain();
    this.cpuGain = ctx.createGain();
    this.gpuGain.connect(this.output);
    this.cpuGain.connect(this.output);
  }

  /** Builds the convolver; the GPU path is used when the policy allows it and WebGPU answers. */
  static async create(ctx: BaseAudioContext, o: GpuConvolverOptions): Promise<GpuConvolver> {
    const g = new GpuConvolver(ctx, o);
    const hasTail = g.tailIrs.some((h) => h.length > 0);
    const want = hasTail && gpuAudioMode() !== 'cpu' && !(ctx instanceof OfflineAudioContext);
    const adapter = want ? await gpuAudioReady() : null;
    if (adapter) {
      g.adapter = adapter;
      try { await g.startGpu(o.partition ?? 1024, o.blocksPerChunk ?? 1); } catch (e) { console.warn('[gpu-audio] GPU convolver failed, using CPU', e); g.gpuDead = true; }
    }
    if (g.path !== 'gpu' && hasTail) g.useCpu(true);
    return g;
  }

  private async startGpu(B: number, M: number) {
    const ctx = this.ctx;
    await loadModules(ctx);
    const h = getHub();
    const K = B * M;
    if (this.head < K + 256) throw new Error(`head ${this.head} too short for chunk ${K}`);
    const nIn = this.input.channelCount;
    this.tap = new AudioWorkletNode(ctx, 'plajah-gpu-tap', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
      channelCount: nIn, channelCountMode: 'explicit', channelInterpretation: 'discrete',
      processorOptions: { channels: nIn, chunk: K },
    });
    this.ring = new AudioWorkletNode(ctx, 'plajah-pool-ring', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    const tapCh = new MessageChannel();
    const ringCh = new MessageChannel();
    this.ring.port.postMessage({ type: 'wire', port: ringCh.port1 }, [ringCh.port1]);
    this.ring.port.onmessage = (e) => this.ringReport(e.data);
    this.id = h.ids++;
    const created = new Promise<any>((r) => h.waiters.set(this.id, r));
    h.listeners.add(this.onHub);
    h.listeners.add(this.onLost);
    h.worker.postMessage({
      type: 'create', id: this.id, sampleRate: ctx.sampleRate, B, M, irs: this.tailIrs, inputs: this.inputs, outputs: this.outputs, nIn, nOut: 2,
      offset: this.head, tap: tapCh.port2, ring: ringCh.port2,
    } satisfies GpuConvMsg, [tapCh.port2, ringCh.port2]);
    const res = await created;
    if (res.type !== 'created') throw new Error(res.reason);
    // Only now start streaming: chunks sent while the worker warmed up would all arrive late.
    this.tap.port.postMessage({ type: 'wire', port: tapCh.port1 }, [tapCh.port1]);
    this.input.connect(this.tap);
    // The tap's (silent) output keeps it on the rendered graph in every browser.
    this.tap.connect(this.output);
    this.ring.connect(this.gpuGain);
    this.path = 'gpu';
    this.gpuState = 'active';
    this.started = true;
    GpuConvolver.register(this);
    if (GpuConvolver.busy()) {
      // The GPU is already near capacity: start on the CPU and come over when there is room.
      this.pauseGpu();
      this.useCpu(true);
    }
  }

  // ── Sharing the GPU ────────────────────────────────────────────────────────────────────────
  // All convolvers share one GPU submit per chunk, so when the GPU can't keep up they would all
  // run late together. Instead the newest GPU convolver moves to the CPU (and stops costing the
  // GPU anything), one per second until the rest are on time. After a clean spell the oldest one
  // on the CPU comes back: its GPU history restarts from silence, so it warms up for one IR
  // length while the CPU keeps playing, then crossfades over.

  private static live: GpuConvolver[] = [];
  private static lastLate = 0;
  private static lastShed = 0;
  private static cooldownMs = 4000;
  private static timer: ReturnType<typeof setInterval> | null = null;

  private static register(g: GpuConvolver) {
    GpuConvolver.live.push(g);
    if (!GpuConvolver.timer) GpuConvolver.timer = setInterval(() => GpuConvolver.tick(), 1000);
  }

  private static unregister(g: GpuConvolver) {
    GpuConvolver.live = GpuConvolver.live.filter((x) => x !== g);
    if (!GpuConvolver.live.length && GpuConvolver.timer) { clearInterval(GpuConvolver.timer); GpuConvolver.timer = null; }
  }

  /** A convolver on the GPU ran late: the GPU is over capacity, so the newest one moves to the CPU. */
  private static overloaded() {
    const now = performance.now();
    GpuConvolver.lastLate = now;
    if (now - GpuConvolver.lastShed < 1000) return;
    const victim = [...GpuConvolver.live].reverse().find((g) => g.gpuState === 'active');
    if (!victim) return;
    GpuConvolver.lastShed = now;
    GpuConvolver.cooldownMs = Math.min(120000, GpuConvolver.cooldownMs * 1.5);
    victim.shed('GPU over capacity');
  }

  /** Whether the shared GPU's recent load (round trip / chunk time) is above `limit`. */
  private static busy(limit = 0.85): boolean {
    const h = hub;
    return !!h && performance.now() - h.loadAt < 3000 && h.load > limit;
  }

  private static tick() {
    const now = performance.now();
    // Come back only with real room: a convolver adds its share to every round trip.
    if (GpuConvolver.busy(0.6)) return;
    if (now - GpuConvolver.lastLate < GpuConvolver.cooldownMs) return;
    if (GpuConvolver.live.some((g) => g.gpuState === 'warming')) return;
    const next = GpuConvolver.live.find((g) => g.gpuState === 'paused' && !g.gpuDead);
    if (!next) { GpuConvolver.cooldownMs = Math.max(4000, GpuConvolver.cooldownMs * 0.8); return; }
    GpuConvolver.lastLate = now; // one comeback per cooldown
    next.resume();
  }

  private ringReport(d: { missed: number; late: number }) {
    if (!this.started) return;
    this.history.push({ t: Math.round(this.ctx.currentTime * 1000), ...d });
    if (this.history.length > 40) this.history.shift();
    this.stats.missed = d.missed;
    this.stats.late = d.late;
    const bad = d.missed + d.late;
    if (bad <= this.lastBad) { this.strikes = 0; return; }
    const jump = bad - this.lastBad;
    this.lastBad = bad;
    if (this.gpuState === 'warming') {
      // Not back yet and already late: stay on the CPU.
      this.pauseGpu();
      GpuConvolver.lastLate = performance.now();
      GpuConvolver.cooldownMs = Math.min(120000, GpuConvolver.cooldownMs * 2);
      return;
    }
    if (this.gpuState !== 'active') return;
    // One late chunk is a few ms of missing tail ~30 dB under the dry sound; only a GPU that
    // stays late (two reports running, or a big gap at once) counts as over capacity.
    this.strikes += 1;
    if (this.strikes >= 2 || jump > 4096) { this.strikes = 0; GpuConvolver.overloaded(); }
  }

  private shed(why: string) {
    console.warn(`[gpu-audio] convolver ${this.id} tail → CPU (${why})`);
    this.pauseGpu();
    this.useCpu(false);
  }

  private pauseGpu() {
    if (this.warmTimer) { clearTimeout(this.warmTimer); this.warmTimer = null; }
    if (this.gpuState === 'off') return;
    this.gpuState = 'paused';
    this.ring?.port.postMessage({ type: 'flush' });
    getHub().worker.postMessage({ type: 'pause', id: this.id } satisfies GpuConvMsg);
  }

  private resume() {
    if (this.gpuDead || this.gpuState !== 'paused') return;
    this.gpuState = 'warming';
    getHub().worker.postMessage({ type: 'resume', id: this.id } satisfies GpuConvMsg);
    const tailMs = (Math.max(...this.tailIrs.map((t) => t.length)) / this.ctx.sampleRate) * 1000;
    this.warmTimer = setTimeout(() => {
      this.warmTimer = null;
      if (this.gpuState !== 'warming' || this.disposed) return;
      this.gpuState = 'active';
      this.useGpu();
    }, tailMs + 500);
  }

  private fail(why: string, dead = false) {
    if (dead) this.gpuDead = true;
    if (this.gpuState === 'active' || this.gpuState === 'warming') {
      console.warn(`[gpu-audio] convolver ${this.id} tail → CPU (${why})`);
      this.pauseGpu();
    }
    if (this.path === 'gpu') this.useCpu(false);
  }

  private fade(g: GainNode, to: number) {
    const t = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(to, t + 0.03);
  }

  private useCpu(immediate: boolean) {
    if (!this.cpuTail) {
      const merger = this.ctx.createChannelMerger(2);
      merger.connect(this.cpuGain);
      // The tail IR delayed by `head` frames: head ConvolverNode + this = the whole response.
      const delayed = this.tailIrs.map((t) => { const h = new Float32Array(this.head + t.length); h.set(t, this.head); return h; });
      this.cpuTail = { merger, convs: convBank(this.ctx, this.splitter, merger, delayed, this.inputs, this.outputs) };
    }
    if (this.path === 'gpu' || immediate) this.stats.switches += immediate ? 0 : 1;
    this.path = 'cpu';
    if (immediate) { this.cpuGain.gain.value = 1; this.gpuGain.gain.value = 0; }
    else { this.fade(this.cpuGain, 1); this.fade(this.gpuGain, 0); }
  }

  private useGpu() {
    this.path = 'gpu';
    this.stats.switches++;
    this.fade(this.gpuGain, 1);
    this.fade(this.cpuGain, 0);
    const tail = this.cpuTail;
    this.cpuTail = null;
    // Drop the CPU tail once the crossfade is over, so GPU mode costs the CPU nothing for it.
    if (tail) setTimeout(() => { for (const n of tail.convs) n.disconnect(); tail.merger.disconnect(); }, 200);
  }

  /** Clears the tail (transport stop): stale GPU chunks are dropped. */
  flush() {
    if (!this.ring) return;
    this.ring.port.postMessage({ type: 'flush' });
    getHub().worker.postMessage({ type: 'flush', id: this.id } satisfies GpuConvMsg);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.warmTimer) clearTimeout(this.warmTimer);
    GpuConvolver.unregister(this);
    this.input.disconnect();
    this.output.disconnect();
    if (this.tap) { this.tap.port.postMessage({ type: 'dispose' }); this.tap.disconnect(); }
    if (this.ring) { this.ring.port.postMessage({ type: 'dispose' }); this.ring.disconnect(); }
    if (this.id && hub) {
      hub.worker.postMessage({ type: 'remove', id: this.id } satisfies GpuConvMsg);
      hub.listeners.delete(this.onHub);
      hub.listeners.delete(this.onLost);
    }
  }
}

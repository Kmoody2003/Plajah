// The Pressing on Rust (rust/plajah-fx → engine/dsp/plajah_fx.wasm). See docs/chora/pressing-rust-port.md.
//
// Two ways in:
//   • RustFxNode — a live FxNode for FxChainHost (Melos, Fabula, Ambo). It starts on the old Web
//     Audio device so audio never drops while the worklet loads, then swaps the Rust device in.
//     If the worklet can't start, the Web Audio device simply stays.
//   • loadPressing() → PressingChain — whole chains on plain Float32Arrays on the main thread,
//     for offline renderers (Pulse) that already hold the audio as buffers.
import type { FxDescriptor, FxNode } from './devices';
import { irByIndex, getCachedIr, loadIr } from './irLibrary';
import { trackAsyncInsert } from './airwindows';
import { gpuAudioMode } from '../../gpu/policy';
import type { PressingGpuTail } from '../../gpu/PressingGpuTail';

export const PRESSING_ABI_VERSION = 10; // 10: micsim In model (param 17); 9: Studio Collection (61–68: console, bus comp, tape, mic sim, FET, opto, program EQ, class-A pre); 5: KLASMA slicer (sl_*); 6: external reverb tail (fx_conv_*); 7: tubeamp (47, the FULGUR rig as an insert) + pitch (48); 8: Chora Modular ensembles (kind 60)

/** TS device type → Rust kind (permanent numbers; rust/plajah-fx/src/lib.rs KINDS). */
export const RUST_KINDS: Readonly<Record<string, number>> = {
  eq: 0, consoleeq: 1, comp: 2, gate: 3, gluecomp: 4, multiband: 5, upexp: 6,
  saturator: 7, tape: 8, exciter: 9, imager: 10, limiter: 11, transient: 12, trim: 13,
  chorus: 14, ensemble: 15, flanger: 16, phaser: 17, tremolo: 18, autopan: 19, vibrato: 20,
  rotary: 21, comb: 22, ringmod: 23, freqshift: 24, autofilter: 25, gater: 26, beatmasher: 27,
  stutter: 28, bitcrush: 29,
  reverb: 30, spaces: 31, delay: 32, echo: 33, cosmos: 34, freeze: 35, vocoder: 36, deess: 37,
  dehum: 38, pristine: 39,
  amprig: 40, lofi: 41, chipmunk: 42, radio: 43, boost: 44,
  // Master-bus devices outside the catalog (fx/mastering.ts, fx/spectraEq.ts).
  mastering: 45, spectra: 46,
  // The FULGUR amp rig as an insert (fx/tubeAmp.ts).
  tubeamp: 47,
  // The rig rack's harmonizer / octaver (rust/plajah-fx/src/pitch.rs).
  pitch: 48,
  // Chora Modular (instruments/modular/fxDevice.ts): an FX ensemble, its patch sent as an "IR".
  modular: 60,
  // The Studio Collection (fx/studioGear.ts): vintage console, tape, outboard, mic simulator.
  ferrostrip: 61, ferrobus: 62, tapedeck: 63, micsim: 64, fetcomp: 65, optocomp: 66, programeq: 67, wexford: 68,
};

/** Convolution devices that can take a library IR (param `irMode` 1 + `irIndex`). */
const IR_DEVICES = new Set(['spaces', 'cosmos']);
/** Convolution reverbs whose long tail can run on the GPU (fx_conv_*, PressingGpuTail). */
const GPU_TAIL_DEVICES = new Set(['reverb', 'spaces', 'cosmos']);

/** Whether this context's Rust reverbs should move their tails to the GPU. */
function wantsGpuTail(ctx: BaseAudioContext): boolean {
  if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) return false;
  if (gpuAudioMode() === 'cpu') return false;
  return !!(globalThis.navigator as Navigator & { gpu?: unknown })?.gpu;
}

export type PressingEngine = 'rust' | 'webaudio';
let engine: PressingEngine = 'rust';
/** A/B switch: 'webaudio' builds the old devices (only affects devices created afterwards). */
export function setPressingEngine(e: PressingEngine): void { engine = e; }
export function getPressingEngine(): PressingEngine { return engine; }

interface FxExports {
  memory: WebAssembly.Memory;
  fx_abi_version(): number;
  fx_param_count(kind: number): number;
  fx_create(kind: number, sr: number): number;
  fx_destroy(h: number): void;
  fx_set_param(h: number, i: number, v: number): void;
  fx_buf(ch: number): number;
  fx_max_block(): number;
  fx_process(h: number, frames: number): void;
  fx_gr(h: number): number;
  fx_meter(h: number, i: number): number;
  fx_latency(h: number): number;
  fx_set_tempo(h: number, bpm: number): void;
  fx_ir_begin(h: number, frames: number, channels: number): void;
  fx_ir_write(h: number, ch: number, offset: number, n: number): void;
  fx_ir_end(h: number): void;
}

/** Copy an IR into a device through the shared buffer, a block at a time. */
function writeIr(x: FxExports, h: number, channels: Float32Array[]): void {
  const frames = channels[0]?.length ?? 0;
  x.fx_ir_begin(h, frames, channels.length);
  const max = x.fx_max_block();
  for (let c = 0; c < channels.length; c++) {
    for (let off = 0; off < frames; off += max) {
      const n = Math.min(max, frames - off);
      new Float32Array(x.memory.buffer, x.fx_buf(0), n).set(channels[c].subarray(off, off + n));
      x.fx_ir_write(h, c, off, n);
    }
  }
  x.fx_ir_end(h);
}

let modulePromise: Promise<WebAssembly.Module> | null = null;
const workletLoaded = new WeakMap<BaseAudioContext, Promise<void>>();

export function getPressingModule(): Promise<WebAssembly.Module> {
  if (!modulePromise) {
    const url = new URL('../engine/dsp/plajah_fx.wasm', import.meta.url).href;
    modulePromise = fetch(`${url}?abi=${PRESSING_ABI_VERSION}`)
      .then((r) => { if (!r.ok) throw new Error(`Pressing fetch failed: ${r.status}`); return r.arrayBuffer(); })
      .then((bytes) => WebAssembly.compile(bytes));
    modulePromise.catch(() => { modulePromise = null; });
  }
  return modulePromise;
}

function ensureWorklet(ctx: BaseAudioContext): Promise<void> {
  let p = workletLoaded.get(ctx);
  if (!p) { p = ctx.audioWorklet.addModule(new URL('../engine/pressing.worklet.js', import.meta.url).href); workletLoaded.set(ctx, p); }
  return p;
}

/** Parameter values in descriptor order (what the Rust device indexes by). */
function orderedValues(desc: FxDescriptor, p: Record<string, number>): number[] {
  return desc.params.map((s) => { const v = p[s.key]; return Number.isFinite(v) ? v : s.default; });
}

/**
 * A Pressing device running in Rust. Wraps the Web Audio device as a stand-in until the worklet
 * is up (and as the fallback if it never comes up).
 */
export class RustFxNode implements FxNode {
  readonly input: GainNode;
  readonly output: GainNode;
  readonly pre: AnalyserNode;
  readonly post: AnalyserNode;
  private node: AudioWorkletNode | null = null;
  private fallback: FxNode | null;
  private values: number[];
  private grDb = 0;
  private meterValues: Float32Array | null = null;
  private bpm = 0;
  private irId: string | null = null;
  private pendingIr: Float32Array[] | null = null;
  private readonly ctx: BaseAudioContext;
  private disposed = false;
  private readonly readyPromise: Promise<void>;
  /** GPU copies of this reverb's tail, by convolver version (null while one is being made). */
  private gpuTails = new Map<number, PressingGpuTail | null>();
  /** Samples of latency the Rust device reports (0 until it is in the path). */
  latency = 0;

  constructor(ctx: BaseAudioContext, private readonly desc: FxDescriptor, kind: number, makeFallback: () => FxNode, private readonly opts: { meters?: number } = {}) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.pre = ctx.createAnalyser(); this.pre.fftSize = 2048; this.pre.smoothingTimeConstant = 0.7;
    this.post = ctx.createAnalyser(); this.post.fftSize = 2048; this.post.smoothingTimeConstant = 0.7;
    this.input.connect(this.pre);
    this.output.connect(this.post);
    this.fallback = makeFallback();
    this.input.connect(this.fallback.input);
    this.fallback.output.connect(this.output);
    this.values = desc.params.map((s) => s.default);
    this.readyPromise = this.start(ctx, kind).catch((err) => {
      console.warn(`[pressing] ${desc.type} stays on Web Audio:`, err);
    });
    // Offline renders wait for every async insert (airwindowsSettled) before startRendering.
    trackAsyncInsert(ctx, this.readyPromise);
  }

  private async start(ctx: BaseAudioContext, kind: number): Promise<void> {
    const [module] = await Promise.all([getPressingModule(), ensureWorklet(ctx)]);
    if (this.disposed) return;
    const node = new AudioWorkletNode(ctx, 'plajah-pressing', {
      numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit',
      channelInterpretation: 'speakers', outputChannelCount: [2],
      processorOptions: { module, abi: PRESSING_ABI_VERSION, kind, params: this.values, meters: this.opts.meters ?? 0 },
    });
    await new Promise<void>((resolve, reject) => {
      node.port.onmessage = (e) => {
        const d = e.data;
        if (d?.type === 'ready') { this.latency = d.latency | 0; resolve(); }
        else if (d?.type === 'error') reject(new Error(d.message));
        else if (d?.type === 'gr') this.grDb = d.db;
        else if (d?.type === 'meters') this.meterValues = d.values;
        else if (d?.type === 'gpuIr') this.gpuTailFor(d.version, d.l, d.r);
        else if (d?.type === 'gpuRing') this.gpuTails.get(d.version)?.report(d);
        else if (d?.type === 'gpuGone') this.dropGpuTail(d.version);
      };
    });
    if (this.disposed) { node.disconnect(); return; }
    node.port.postMessage({ type: 'params', values: this.values });
    if (this.bpm > 0) node.port.postMessage({ type: 'tempo', bpm: this.bpm });
    if (GPU_TAIL_DEVICES.has(this.desc.type) && wantsGpuTail(ctx)) node.port.postMessage({ type: 'gpuOn' });
    this.node = node;
    this.flushIr();
    // Swap atomically (between render quanta): Rust in, Web Audio out.
    this.input.connect(node);
    node.connect(this.output);
    if (this.fallback) {
      try { this.input.disconnect(this.fallback.input); } catch { /* */ }
      try { this.fallback.output.disconnect(this.output); } catch { /* */ }
      this.fallback.dispose();
      this.fallback = null;
    }
  }

  ready(): Promise<void> { return this.readyPromise; }

  /** A convolver version settled in the worklet: put its tail on the GPU (loaded on first use, so
   *  pages and tests that never run a reverb live never load the GPU code). */
  private gpuTailFor(version: number, l: Float32Array, r: Float32Array): void {
    if (this.disposed || !this.node || this.gpuTails.has(version)) return;
    this.gpuTails.set(version, null);
    const port = this.node.port;
    void import('../../gpu/PressingGpuTail')
      .then(({ PressingGpuTail }) => PressingGpuTail.create(this.ctx, port, version, l, r))
      .then((t) => {
        if (!t) return;
        // Gone (new IR, or the device disposed) while it was being made.
        if (this.disposed || !this.gpuTails.has(version)) { t.dispose(); return; }
        this.gpuTails.set(version, t);
      })
      .catch((e) => console.warn('[gpu-audio] reverb tail stays on the CPU', e));
  }

  private dropGpuTail(version: number): void {
    const t = this.gpuTails.get(version);
    this.gpuTails.delete(version);
    t?.dispose();
  }

  /** Where this reverb's current tail runs (debug / lab): 'gpu', 'cpu', or null for non-reverbs. */
  gpuTailState(): Array<{ version: number; path: string; state: string; late: number; missed: number }> {
    return [...this.gpuTails].map(([version, t]) => ({ version, path: t?.path ?? 'pending', state: t?.gpuState ?? 'pending', late: t?.stats.late ?? 0, missed: t?.stats.missed ?? 0 }));
  }

  /** Raw channel upload through the IR path (Chora Modular sends its ensemble blob this way). */
  upload(channels: Float32Array[]): void {
    this.pendingIr = channels.map((c) => c.slice());
    this.flushIr();
  }

  /** One parameter by its Rust index, outside the descriptor's list (Chora Modular's module params). */
  setRawParam(index: number, value: number): void {
    this.node?.port.postMessage({ type: 'param', index, value });
  }

  /** True once the Rust device is in the path (false while the Web Audio stand-in plays). */
  get live(): boolean { return this.node !== null; }

  /** Device meters (Spectra: per-band dynamic gain offsets), refreshed ≈ 30 Hz; null until live. */
  meters(): Float32Array | null { return this.node ? this.meterValues : null; }

  setParams(p: Record<string, number>): void {
    this.values = orderedValues(this.desc, p);
    this.fallback?.setParams(p);
    this.node?.port.postMessage({ type: 'params', values: this.values });
    this.syncIr(p);
  }

  /** Library IR for Spaces/Cosmos: decoded on the main thread (cached ones at once, so offline
   *  renders get them before ready()), then handed to the worklet. */
  private syncIr(p: Record<string, number>): void {
    if (!IR_DEVICES.has(this.desc.type) || !((p.irMode ?? 0) > 0.5)) return;
    const def = irByIndex(p.irIndex ?? 0);
    if (!def || def.id === this.irId) return;
    const id = def.id;
    this.irId = id;
    const take = (buf: AudioBuffer | null): void => {
      if (!buf || this.irId !== id || this.disposed) return;
      this.pendingIr = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c).slice());
      this.flushIr();
    };
    const cached = getCachedIr(id, this.ctx.sampleRate);
    if (cached) take(cached); else void loadIr(this.ctx, id).then(take);
  }

  private flushIr(): void {
    if (!this.node || !this.pendingIr) return;
    const channels = this.pendingIr;
    this.pendingIr = null;
    this.node.port.postMessage({ type: 'ir', channels }, channels.map((c) => c.buffer));
  }

  gr(): number { return this.node ? this.grDb : (this.fallback?.gr?.() ?? 0); }

  setTempo(bpm: number): void {
    if (!(bpm > 0)) return;
    this.bpm = bpm;
    this.fallback?.setTempo?.(bpm);
    this.node?.port.postMessage({ type: 'tempo', bpm });
  }

  dispose(): void {
    this.disposed = true;
    for (const v of [...this.gpuTails.keys()]) this.dropGpuTail(v);
    this.fallback?.dispose();
    this.fallback = null;
    // Free the device's slot in the context's shared wasm instance.
    try { this.node?.port.postMessage({ type: 'destroy' }); } catch { /* */ }
    for (const n of [this.input, this.output, this.pre, this.post, this.node]) { try { n?.disconnect(); } catch { /* */ } }
    this.node = null;
  }
}

/** A Rust device for `desc` (by `desc.type` in RUST_KINDS), or the Web Audio one when Rust can't
 *  run here (engine switched to 'webaudio', no AudioWorklet). */
export function createRustNode(ctx: BaseAudioContext, desc: FxDescriptor, makeFallback: () => FxNode, opts: { meters?: number } = {}): FxNode {
  const kind = RUST_KINDS[desc.type];
  if (kind === undefined || engine === 'webaudio' || typeof AudioWorkletNode === 'undefined' || !ctx.audioWorklet) return makeFallback();
  return new RustFxNode(ctx, desc, kind, makeFallback, opts);
}

/** Wrap a descriptor's Web Audio `create` so the device runs on Rust when it can. */
export function withRust(desc: FxDescriptor): void {
  const kind = RUST_KINDS[desc.type];
  if (kind === undefined) return;
  const webCreate = desc.create.bind(desc);
  desc.create = (ctx: BaseAudioContext): FxNode => {
    if (engine === 'webaudio' || typeof AudioWorkletNode === 'undefined' || !ctx.audioWorklet) return webCreate(ctx);
    return new RustFxNode(ctx, desc, kind, () => webCreate(ctx));
  };
}

// ── Offline: whole chains on buffers ─────────────────────────────────────────
export interface ChainDevice {
  type: string;
  params?: Record<string, number>;
  /** Channel data uploaded through the IR path once the device exists (Chora Modular's blob). */
  upload?: Float32Array[];
}

/** A chain of Rust devices in one wasm instance, processing Float32Arrays in place. */
export class PressingChain {
  private handles: number[] = [];
  private l!: Float32Array; private r!: Float32Array; private mem = 0;
  /** Total latency (samples) of the chain. process() returns audio delayed by this much. */
  readonly latency: number;
  constructor(private readonly x: FxExports, sr: number, devices: Array<{ kind: number; values: number[]; upload?: Float32Array[] }>) {
    for (const d of devices) {
      const h = x.fx_create(d.kind, sr);
      if (!h) throw new Error(`Pressing: unknown kind ${d.kind}`);
      d.values.forEach((v, i) => x.fx_set_param(h, i, v));
      this.handles.push(h);
      if (d.upload?.length) writeIr(x, h, d.upload);
    }
    this.latency = this.handles.reduce((a, h) => a + x.fx_latency(h), 0);
  }
  private views(): void {
    const buf = this.x.memory.buffer;
    if (buf.byteLength === this.mem) return;
    this.mem = buf.byteLength;
    const n = this.x.fx_max_block();
    this.l = new Float32Array(buf, this.x.fx_buf(0), n);
    this.r = new Float32Array(buf, this.x.fx_buf(1), n);
  }
  setParam(device: number, index: number, value: number): void { this.x.fx_set_param(this.handles[device], index, value); }
  /** Hand a library impulse response (1–2 channels at the chain's rate) to a convolution device. */
  loadIr(device: number, channels: Float32Array[]): void { writeIr(this.x, this.handles[device], channels.slice(0, 2)); }
  /** Tempo for every tempo-synced device in the chain. */
  setTempo(bpm: number): void { for (const h of this.handles) this.x.fx_set_tempo(h, bpm); }
  /** Process [L, R] (or [mono]) in place. With `compensate`, the chain latency is removed. */
  process(channels: Float32Array[], compensate = true): void {
    const L = channels[0]; const R = channels[1] ?? channels[0];
    const n = L.length;
    const lat = compensate ? this.latency : 0;
    const total = n + lat;
    const max = this.x.fx_max_block();
    const outL = new Float32Array(n); const outR = new Float32Array(n);
    for (let off = 0; off < total; off += max) {
      const len = Math.min(max, total - off);
      this.views();
      for (let i = 0; i < len; i++) { const j = off + i; this.l[i] = j < n ? L[j] : 0; this.r[i] = j < n ? R[j] : 0; }
      for (const h of this.handles) this.x.fx_process(h, len);
      this.views(); // reverbs allocate while building an IR — memory may have grown
      for (let i = 0; i < len; i++) {
        const j = off + i - lat;
        if (j >= 0 && j < n) { outL[j] = this.l[i]; outR[j] = this.r[i]; }
      }
    }
    L.set(outL);
    if (R !== L) R.set(outR);
  }
  /** Gain reduction (dB) of device `i` right now. */
  gr(i: number): number { return this.x.fx_gr(this.handles[i]); }
  dispose(): void { for (const h of this.handles) this.x.fx_destroy(h); this.handles = []; }
}

export interface Pressing {
  chain(sr: number, devices: ChainDevice[]): PressingChain;
  paramCount(type: string): number;
}

let pressingPromise: Promise<Pressing> | null = null;

/** Main-thread engine for offline buffer processing. `deviceParams(type)` = descriptor param order. */
export function loadPressing(deviceParams: (type: string) => Array<{ key: string; default: number }> | undefined, module?: Promise<WebAssembly.Module>): Promise<Pressing> {
  if (!pressingPromise) {
    pressingPromise = (module ?? getPressingModule()).then(async (m) => {
      const inst = await WebAssembly.instantiate(m, {});
      const x = inst.exports as unknown as FxExports;
      if (x.fx_abi_version() !== PRESSING_ABI_VERSION) throw new Error('Pressing ABI mismatch — run npm run fx:build');
      return {
        chain(sr: number, devices: ChainDevice[]): PressingChain {
          return new PressingChain(x, sr, devices.map((d) => {
            const kind = RUST_KINDS[d.type];
            const spec = deviceParams(d.type);
            if (kind === undefined || !spec) throw new Error(`Pressing: no Rust device "${d.type}"`);
            return { kind, values: spec.map((s) => { const v = d.params?.[s.key]; return Number.isFinite(v) ? (v as number) : s.default; }), upload: d.upload };
          }));
        },
        paramCount(type: string): number { const k = RUST_KINDS[type]; return k === undefined ? 0 : x.fx_param_count(k); },
      };
    });
    pressingPromise.catch(() => { pressingPromise = null; });
  }
  return pressingPromise;
}

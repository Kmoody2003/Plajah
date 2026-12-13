// The immersive (3D) bus: sources are encoded into Ambisonics, the sound field is decoded to
// headphones through the computed head, and a 3D room tail runs on the GPU.
//
//   SpatialSource ─SH─▶ input ─▶ binaural decoder (one short FIR per SH channel, CPU) ─▶ output
//                 └W,Y─▶ roomInput ─▶ room (GpuConvolver: long tail on the GPU) ──────▶ output
//
// Cost does not grow with the number of sources beyond their encoding gains: a 60-track score
// decodes as cheaply as one track. The decoder's right ear reuses the left ear's filters
// (mirror symmetry), so order 3 is 16 short convolutions in total.
//
// The room is the part worth a GPU: four long impulse responses (W and Y to each ear) shaped as a
// diffuse field — coherent between the ears in the lows, decorrelated in the highs, with the Y
// (left/right) component keeping a hint of where the source sits. Offline (export) and without
// WebGPU, GpuConvolver plays the same tail on the CPU.

import { binauralFilters, levelDb, type BinauralFilters } from './binauralDecoder';
import { shCount, shEval } from './sh';
import type { GpuConvolver } from '../../melos/gpu/GpuConvolver';

export type ImmersiveOrder = 1 | 2 | 3;

export interface RoomSpec { label: string; rtLow: number; rtMid: number; rtHigh: number; preDelayMs: number; erCount: number; erSpanMs: number }

export const IMMERSIVE_ROOMS: Record<string, RoomSpec> = {
  studio: { label: 'Studio', rtLow: 0.5, rtMid: 0.45, rtHigh: 0.3, preDelayMs: 6, erCount: 10, erSpanMs: 25 },
  scoring: { label: 'Scoring stage', rtLow: 2.0, rtMid: 1.8, rtHigh: 1.2, preDelayMs: 14, erCount: 14, erSpanMs: 45 },
  hall: { label: 'Concert hall', rtLow: 2.6, rtMid: 2.2, rtHigh: 1.5, preDelayMs: 20, erCount: 16, erSpanMs: 60 },
  cathedral: { label: 'Cathedral', rtLow: 6.5, rtMid: 5.5, rtHigh: 3.0, preDelayMs: 30, erCount: 18, erSpanMs: 95 },
};
export type ImmersiveRoom = keyof typeof IMMERSIVE_ROOMS | 'off';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 * 2 - 1; };
}

/** White noise with a three-band exponential decay (RT60 per band). */
function decayedNoise(sr: number, len: number, room: RoomSpec, seed: number): Float32Array {
  const r = rng(seed);
  const out = new Float32Array(len);
  const kL = 6.91 / (room.rtLow * sr), kM = 6.91 / (room.rtMid * sr), kH = 6.91 / (room.rtHigh * sr);
  const aL = 1 - Math.exp((-2 * Math.PI * 250) / sr), aH = 1 - Math.exp((-2 * Math.PI * 2500) / sr);
  let lp1 = 0, lp2 = 0;
  for (let i = 0; i < len; i++) {
    const x = r();
    lp1 += aL * (x - lp1); lp2 += aH * (x - lp2);
    out[i] = lp1 * Math.exp(-kL * i) + (lp2 - lp1) * Math.exp(-kM * i) + (x - lp2) * Math.exp(-kH * i);
  }
  return out;
}

function onePole(x: Float32Array, hz: number, sr: number, high: boolean): Float32Array {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / sr);
  const out = new Float32Array(x.length); let y = 0;
  for (let i = 0; i < x.length; i++) { y += k * (x[i] - y); out[i] = high ? x[i] - y : y; }
  return out;
}

/** The room's four responses: W→L, W→R, Y→L, Y→R. */
export function roomResponses(sr: number, room: RoomSpec): Float32Array[] {
  const len = Math.floor(Math.max(room.rtLow, room.rtMid) * 1.1 * sr);
  const pre = Math.floor((room.preDelayMs / 1000) * sr);
  const a = decayedNoise(sr, len, room, 11), b = decayedNoise(sr, len, room, 23), c = decayedNoise(sr, len, room, 37);
  // Diffuse field between two ears: the same sound below ~400 Hz, independent above.
  const lo = onePole(a, 400, sr, false), hi = onePole(b, 400, sr, true);
  const out = [new Float32Array(len + pre), new Float32Array(len + pre), new Float32Array(len + pre), new Float32Array(len + pre)];
  for (let i = 0; i < len; i++) {
    out[0][pre + i] = lo[i] + hi[i];
    out[1][pre + i] = lo[i] - hi[i];
    out[2][pre + i] = 0.5 * c[i];
    out[3][pre + i] = -0.5 * c[i];
  }
  // Early reflections: sparse, different per ear.
  const r = rng(53);
  const span = Math.floor((room.erSpanMs / 1000) * sr);
  for (let e = 0; e < room.erCount; e++) {
    const g = 0.6 * (1 - e / room.erCount);
    for (const ch of [0, 1]) {
      const at = pre + Math.floor(Math.abs(r()) * span);
      if (at < out[ch].length) out[ch][at] += g * (r() > 0 ? 1 : -1);
    }
  }
  // Fade in over 2 ms (no click at the pre-delay edge); unit energy on W→L.
  const fade = Math.floor(0.002 * sr);
  for (const ch of out) for (let i = 0; i < fade; i++) ch[pre + i] *= i / fade;
  let e = 0; for (const v of out[0]) e += v * v;
  const g = 1 / Math.sqrt(Math.max(1e-12, e));
  for (const ch of out) for (let i = 0; i < ch.length; i++) ch[i] *= g;
  return out;
}

export class ImmersiveBus {
  readonly order: ImmersiveOrder;
  readonly channels: number;
  /** Ambisonic input (ACN/N3D, `channels` wide). SpatialSource connects here. */
  readonly input: GainNode;
  /** Room send (2 channels: W, Y). */
  readonly roomInput: GainNode;
  /** Binaural stereo out. */
  readonly output: GainNode;
  readonly filters: BinauralFilters;
  private roomWet: GainNode;
  private room: { conv: GpuConvolver; name: string; seconds: number } | null = null;
  private roomName: ImmersiveRoom = 'off';
  private roomBuild = 0;
  private nodes: AudioNode[] = [];
  private disposed = false;

  constructor(private ctx: BaseAudioContext, order: ImmersiveOrder = 3) {
    this.order = order;
    this.channels = shCount(order);
    const n = this.channels;
    const own = <T extends AudioNode>(x: T) => { this.nodes.push(x); return x; };
    this.input = own(ctx.createGain());
    this.input.channelCount = n; this.input.channelCountMode = 'explicit'; this.input.channelInterpretation = 'discrete';
    this.roomInput = own(ctx.createGain());
    this.roomInput.channelCount = 2; this.roomInput.channelCountMode = 'explicit'; this.roomInput.channelInterpretation = 'discrete';
    this.output = own(ctx.createGain());
    this.roomWet = own(ctx.createGain()); this.roomWet.gain.value = 0.35;
    this.roomWet.connect(this.output);

    // Decoder: per SH channel one left-ear FIR; even channels sum to S, odd ones to A;
    // L = S + A, R = S − A.
    const f = binauralFilters(order, ctx.sampleRate);
    this.filters = f;
    const split = own(ctx.createChannelSplitter(n));
    this.input.connect(split);
    const S = own(ctx.createGain()), A = own(ctx.createGain()), negA = own(ctx.createGain());
    negA.gain.value = -1;
    for (const g of [S, A]) { g.channelCount = 1; g.channelCountMode = 'explicit'; }
    for (let c = 0; c < n; c++) {
      const conv = own(ctx.createConvolver());
      conv.normalize = false;
      conv.channelCount = 1; conv.channelCountMode = 'explicit';
      const b = ctx.createBuffer(1, f.left[c].length, ctx.sampleRate);
      b.copyToChannel(f.left[c] as Float32Array<ArrayBuffer>, 0);
      conv.buffer = b;
      split.connect(conv, c);
      conv.connect(f.sign[c] > 0 ? S : A);
    }
    const merge = own(ctx.createChannelMerger(2));
    S.connect(merge, 0, 0); S.connect(merge, 0, 1);
    A.connect(merge, 0, 0); A.connect(negA); negA.connect(merge, 0, 1);
    merge.connect(this.output);
  }

  /** Resolves once the current room choice is built and playing. */
  ready: Promise<void> = Promise.resolve();

  /** Room preset ('off' = dry field only) and its level. Resolves once the room plays; calling
   *  again with the same room only moves the level and returns the build already in flight. */
  setRoom(name: ImmersiveRoom, wet?: number): Promise<void> {
    if (wet != null) this.roomWet.gain.setTargetAtTime(Math.max(0, wet), this.ctx.currentTime, 0.02);
    if (name === this.roomName) return this.ready;
    this.roomName = name;
    this.ready = this.buildRoom(name);
    return this.ready;
  }

  private async buildRoom(name: ImmersiveRoom): Promise<void> {
    const build = ++this.roomBuild;
    const old = this.room;
    this.room = null;
    if (old) this.retire(old);
    const spec = name === 'off' ? null : IMMERSIVE_ROOMS[name];
    if (!spec) return;
    const irs = roomResponses(this.ctx.sampleRate, spec);
    const { GpuConvolver } = await import('../../melos/gpu/GpuConvolver');
    const conv = await GpuConvolver.create(this.ctx, { irs, inputs: [0, 0, 1, 1], outputs: [0, 1, 0, 1], channels: 2 });
    if (this.disposed || build !== this.roomBuild) { conv.dispose(); return; }
    this.roomInput.connect(conv.input);
    conv.output.connect(this.roomWet);
    this.room = { conv, name, seconds: irs[0].length / this.ctx.sampleRate };
  }

  /** The old room hears no new input and rings out, then is freed. */
  private retire(r: { conv: GpuConvolver; seconds: number }) {
    try { this.roomInput.disconnect(r.conv.input); } catch { /* */ }
    setTimeout(() => r.conv.dispose(), r.seconds * 1000 + 300);
  }

  /** Where the room tail runs (debug / UI): 'gpu', 'cpu' or 'off'. */
  get roomPath(): 'gpu' | 'cpu' | 'off' { return this.room ? this.room.conv.path : 'off'; }
  get roomStats() { return this.room?.conv.stats ?? null; }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.room?.conv.dispose();
    for (const n of this.nodes) { try { n.disconnect(); } catch { /* */ } }
  }
}

export interface SpatialParams {
  /** Degrees, counter-clockwise from the front (+90 = left, ±180 = behind). */
  az?: number;
  /** Degrees above the horizon. */
  el?: number;
  /** Metres (default 2 = unity gain; nearer is louder, farther is quieter, darker and wetter). */
  dist?: number;
  /** Degrees between a stereo source's left and right halves (0 = a point). */
  width?: number;
  /** Room send 0..1. */
  room?: number;
}

/** One source (mono or stereo) placed in the immersive bus. */
export class SpatialSource {
  readonly input: GainNode;
  private sides: Array<{ air: BiquadFilterNode; sh: GainNode[]; w: GainNode; y: GainNode }> = [];
  private nodes: AudioNode[] = [];
  private y = new Float64Array(16);

  constructor(private ctx: BaseAudioContext, readonly bus: ImmersiveBus, p: SpatialParams = {}) {
    const own = <T extends AudioNode>(x: T) => { this.nodes.push(x); return x; };
    this.input = own(ctx.createGain());
    this.input.channelCount = 2; this.input.channelCountMode = 'explicit'; this.input.channelInterpretation = 'speakers';
    const split = own(ctx.createChannelSplitter(2));
    this.input.connect(split);
    const n = bus.channels;
    const merge = own(ctx.createChannelMerger(n));
    const roomMerge = own(ctx.createChannelMerger(2));
    for (let s = 0; s < 2; s++) {
      const air = own(ctx.createBiquadFilter()); air.type = 'lowpass'; air.Q.value = 0.5; air.frequency.value = 20000;
      split.connect(air, s);
      const sh: GainNode[] = [];
      for (let c = 0; c < n; c++) { const g = own(ctx.createGain()); g.gain.value = 0; air.connect(g); g.connect(merge, 0, c); sh.push(g); }
      // Room send taps before the distance gain: a room's reverb level hardly changes with distance.
      const w = own(ctx.createGain()), y = own(ctx.createGain());
      w.gain.value = 0; y.gain.value = 0;
      split.connect(w, s); split.connect(y, s);
      w.connect(roomMerge, 0, 0); y.connect(roomMerge, 0, 1);
      this.sides.push({ air, sh, w, y });
    }
    merge.connect(bus.input);
    roomMerge.connect(bus.roomInput);
    this.set(p, true);
  }

  set(p: SpatialParams, immediate = false) {
    const az = p.az ?? 0, el = Math.max(-90, Math.min(90, p.el ?? 0));
    const dist = Math.max(0.3, Math.min(100, p.dist ?? 2));
    const width = Math.max(0, Math.min(180, p.width ?? 60));
    const room = Math.max(0, Math.min(1, p.room ?? 0.25));
    const gain = Math.min(2, 2 / dist) * 0.5; // two halves summed: each at half
    /** Share of the head's own level change with direction that is cancelled (a mixer pans at
     *  near-constant loudness; the rest stays as a natural cue). */
    const LEVEL_COMP = 0.7;
    const air = Math.max(2500, 20000 * Math.exp(-dist / 40));
    const t = this.ctx.currentTime;
    const put = (prm: AudioParam, v: number) => { if (immediate) prm.value = v; else prm.setTargetAtTime(v, t, 0.02); };
    this.sides.forEach((side, s) => {
      const a = az + (s === 0 ? width / 2 : -width / 2);
      const comp = Math.pow(10, (-LEVEL_COMP * levelDb(this.bus.filters, a, el)) / 20);
      shEval(this.bus.order, a, el, this.y);
      side.sh.forEach((g, c) => put(g.gain, this.y[c] * gain * comp));
      put(side.air.frequency, air);
      put(side.w.gain, room * 0.5);
      put(side.y.gain, room * 0.5 * this.y[1]);
    });
  }

  dispose() { for (const n of this.nodes) { try { n.disconnect(); } catch { /* */ } } }
}

/** Master immersive settings as Fabula stores them (trackSettings.master.immersive). */
export interface ImmersiveSettings { on?: boolean; order?: ImmersiveOrder; room?: ImmersiveRoom; wet?: number }
export const IMMERSIVE_DEFAULTS = { order: 3 as ImmersiveOrder, room: 'scoring' as ImmersiveRoom, wet: 0.35 };

/** A track's place in the sound field. Without its own `spatial`, the stereo pan becomes the
 *  azimuth (hard right = 90° right), so a mix keeps its picture the moment 3D is switched on. */
export function spatialFromTrack(ts: any): SpatialParams {
  const sp = ts?.spatial || {};
  const pan = Math.max(-1, Math.min(1, Number(ts?.pan) || 0));
  return {
    az: sp.az ?? -pan * 90,
    el: sp.el ?? 0,
    dist: sp.dist ?? 2,
    width: sp.width ?? 60,
    room: sp.room ?? 0.25,
  };
}

// KLASMA Slicer — TS host for the Rust slicer in plajah-fx (rust/plajah-fx/src/slicer.rs, sl_* ABI).
//
// One wasm instance per slicer (the Rust side keeps its slicers in a module-level table, and the
// instance's memory may grow while a long source loads). Everything here is offline and runs far
// faster than real time: load a buffer, apply a program, render or resample.

import { RUST_KINDS, PRESSING_ABI_VERSION, getPressingModule } from '../../beats/fx/rustFx';

export const SL_ACT = { play: 0, repeat: 1, reverse: 2, tapeStop: 3, tapeStart: 4, glide: 5, freeze: 6, shuffle: 7, rest: 8, tie: 9 } as const;
export type SlicerAction = keyof typeof SL_ACT;

const STEP_FIELD = {
  act: 0, slice: 1, divFrom: 2, divTo: 3, pitch: 4, glide: 5, gain: 6, pan: 7, reverse: 8, gate: 9, gateDiv: 10, speed: 11,
  prob: 12, fx: 13, shape: 14, offset: 15, filter: 16, span: 17, grain: 18, spray: 19, scan: 20,
} as const;

const GLOBAL = {
  bpm: 0, srcBpm: 1, stepsPerBeat: 2, length: 3, warp: 4, timeMode: 5, swing: 6, gain: 7, sliceMode: 8, sensitivity: 9,
  grid: 10, minSliceMs: 11, seed: 12, grainMs: 13, width: 14, loopBars: 15,
} as const;

/** One step of a program. Divisions are notes per beat: 1 = 1/4, 2 = 1/8, 4 = 1/16, 16 = 1/64, 3 = 1/8T, 6 = 1/16T. */
export interface SlicerStep {
  act?: SlicerAction;
  /** −1 (default) = follow the loop's grid, ≥ 0 = slice index. */
  slice?: number;
  divFrom?: number;
  divTo?: number;
  pitch?: number;
  glide?: number;
  gain?: number;
  pan?: number;
  reverse?: boolean;
  /** Sub-step on/off bits across the step (0 = open). */
  gate?: number;
  gateDiv?: number;
  speed?: number;
  prob?: number;
  /** Bit per FX slot. */
  fx?: number;
  shape?: number;
  offset?: number;
  filter?: number;
  span?: number;
  grain?: number;
  spray?: number;
  scan?: number;
}

/** Pressing devices the effect lanes can host, with their parameter order (plajah-fx kinds). */
export const SLICER_FX_PARAMS: Record<string, readonly string[]> = {
  bitcrush: ['bits', 'rateHz', 'mix'],
  delay: ['time', 'feedback', 'tone', 'spread', 'wetGain', 'mix'],
  reverb: ['size', 'decay', 'preDelay', 'damping', 'lowCut', 'wetGain', 'mix'],
  freqshift: ['shift', 'feedback', 'mix'],
  ringmod: ['freq', 'mix'],
  comb: ['freq', 'feedback', 'mix'],
  flanger: ['rate', 'depth', 'center', 'feedback', 'mix'],
  phaser: ['rate', 'depth', 'center', 'stages', 'feedback', 'mix'],
  autofilter: ['mode', 'cutoff', 'res', 'drive', 'rate', 'depth'],
  saturator: ['drive', 'warmth', 'mix', 'output', 'mode'],
  lofi: ['filter', 'wow', 'flutter', 'crackle', 'drive', 'mix'],
  chipmunk: ['shift', 'formant', 'resonance', 'mix'],
};

export interface SlicerFx {
  type: keyof typeof SLICER_FX_PARAMS;
  /** Throw: the step gates the device's input and its tail keeps ringing (delays, reverbs). */
  send?: boolean;
  params?: Record<string, number>;
  /** Per-step automation of one parameter (null = leave it). */
  lane?: { param: string; values: (number | null)[] };
}

export interface SlicerProgram {
  id: string;
  name: string;
  category: SlicerCategory;
  genres: string[];
  description: string;
  /** Tempo the program is written for (the host tempo wins when it plays in a song). */
  bpm: number;
  stepsPerBeat?: number;
  length?: number;
  /** 'stretch' keeps pitch when the tempo changes; 'tape' re-pitches. */
  warp?: 'stretch' | 'tape';
  timeMode?: 'normal' | 'half' | 'double';
  swing?: number;
  width?: number;
  gain?: number;
  seed?: number;
  steps: SlicerStep[];
  fx?: SlicerFx[];
}

export type SlicerCategory = 'stutter' | 'glitch' | 'rearrange' | 'tape' | 'granular' | 'gate' | 'timeshift' | 'fx' | 'resample';

interface SlExports {
  memory: WebAssembly.Memory;
  fx_abi_version(): number;
  fx_buf(ch: number): number;
  fx_max_block(): number;
  sl_create(sr: number): number;
  sl_destroy(h: number): void;
  sl_load_begin(h: number, frames: number, ch: number): void;
  sl_load_write(h: number, ch: number, off: number, n: number): void;
  sl_load_end(h: number, ch: number): void;
  sl_set(h: number, i: number, v: number): void;
  sl_step(h: number, s: number, f: number, v: number): void;
  sl_clear(h: number): void;
  sl_fx(h: number, slot: number, kind: number, send: number): void;
  sl_fx_param(h: number, slot: number, idx: number, v: number): void;
  sl_fx_lane(h: number, slot: number, param: number, step: number, v: number): void;
  sl_analyze(h: number): void;
  sl_reset(h: number): void;
  sl_slice_count(h: number): number;
  sl_slice_pos(h: number, i: number): number;
  sl_set_slices(h: number, n: number): void;
  sl_src_bpm(h: number): number;
  sl_frames_for(h: number, steps: number): number;
  sl_process(h: number, frames: number): void;
  sl_resample(h: number, steps: number): number;
  sl_len(h: number): number;
}

export class KlasmaSlicer {
  private constructor(private x: SlExports, private h: number, readonly sampleRate: number) {}

  /** `module` defaults to the app's compiled Pressing (pass one in from Node/tests). */
  static async create(sampleRate: number, module?: WebAssembly.Module): Promise<KlasmaSlicer> {
    const mod = module ?? (await getPressingModule());
    const x = (await WebAssembly.instantiate(mod, {})).exports as unknown as SlExports;
    if (x.fx_abi_version() !== PRESSING_ABI_VERSION) throw new Error('Pressing ABI mismatch — run npm run fx:build');
    return new KlasmaSlicer(x, x.sl_create(sampleRate), sampleRate);
  }

  private buf(ch: number): Float32Array { return new Float32Array(this.x.memory.buffer, this.x.fx_buf(ch), this.x.fx_max_block()); }

  /** Load a source (mono or stereo). Runs transient analysis. */
  load(left: Float32Array, right?: Float32Array): void {
    const { x, h } = this;
    const n = left.length;
    const max = x.fx_max_block();
    x.sl_load_begin(h, n, right ? 2 : 1);
    const chans = right ? [left, right] : [left];
    chans.forEach((src, ch) => {
      for (let o = 0; o < n; o += max) {
        const len = Math.min(max, n - o);
        this.buf(0).set(src.subarray(o, o + len));
        x.sl_load_write(h, ch, o, len);
      }
    });
    x.sl_load_end(h, right ? 2 : 1);
  }

  /** Slice by transients (sensitivity 0..1) or into `grid` equal parts. Re-analyses. */
  setSlicing(opts: { mode: 'transient' | 'grid'; sensitivity?: number; grid?: number; minSliceMs?: number }): void {
    const { x, h } = this;
    x.sl_set(h, GLOBAL.sliceMode, opts.mode === 'grid' ? 1 : 0);
    if (opts.sensitivity !== undefined) x.sl_set(h, GLOBAL.sensitivity, opts.sensitivity);
    if (opts.grid !== undefined) x.sl_set(h, GLOBAL.grid, opts.grid);
    if (opts.minSliceMs !== undefined) x.sl_set(h, GLOBAL.minSliceMs, opts.minSliceMs);
    x.sl_analyze(h);
  }

  /** Manual slice points (frames). */
  setSlices(frames: number[]): void {
    const pts = frames.slice(0, this.x.fx_max_block());
    this.buf(0).set(pts);
    this.x.sl_set_slices(this.h, pts.length);
  }

  slices(): number[] { const n = this.x.sl_slice_count(this.h); return Array.from({ length: n }, (_, i) => this.x.sl_slice_pos(this.h, i)); }
  sourceBpm(): number { return this.x.sl_src_bpm(this.h); }
  setSourceTempo(bpm: number, loopBars?: number): void { this.x.sl_set(this.h, GLOBAL.srcBpm, bpm); if (loopBars) this.x.sl_set(this.h, GLOBAL.loopBars, loopBars); }

  /** Apply a program at the host tempo. */
  apply(p: SlicerProgram, hostBpm = p.bpm): void {
    const { x, h } = this;
    x.sl_clear(h);
    x.sl_set(h, GLOBAL.bpm, hostBpm);
    x.sl_set(h, GLOBAL.stepsPerBeat, p.stepsPerBeat ?? 4);
    x.sl_set(h, GLOBAL.length, p.length ?? p.steps.length ?? 16);
    x.sl_set(h, GLOBAL.warp, p.warp === 'tape' ? 0 : 1);
    x.sl_set(h, GLOBAL.timeMode, p.timeMode === 'half' ? 1 : p.timeMode === 'double' ? 2 : 0);
    x.sl_set(h, GLOBAL.swing, p.swing ?? 0);
    x.sl_set(h, GLOBAL.width, p.width ?? 1);
    x.sl_set(h, GLOBAL.gain, p.gain ?? 1);
    x.sl_set(h, GLOBAL.seed, p.seed ?? 1);
    p.steps.forEach((s, i) => {
      for (const [k, v] of Object.entries(s)) {
        const f = STEP_FIELD[k as keyof typeof STEP_FIELD];
        if (f === undefined || v === undefined) continue;
        const num = k === 'act' ? SL_ACT[v as SlicerAction] : typeof v === 'boolean' ? (v ? 1 : 0) : (v as number);
        x.sl_step(h, i, f, num);
      }
    });
    for (let slot = 0; slot < 4; slot++) {
      const fx = p.fx?.[slot];
      if (!fx) { x.sl_fx(h, slot, -1, 0); continue; }
      const order = SLICER_FX_PARAMS[fx.type];
      x.sl_fx(h, slot, RUST_KINDS[fx.type], fx.send ? 1 : 0);
      for (const [k, v] of Object.entries(fx.params ?? {})) { const i = order.indexOf(k); if (i >= 0) x.sl_fx_param(h, slot, i, v); }
      if (fx.lane) {
        const pi = order.indexOf(fx.lane.param);
        fx.lane.values.forEach((v, step) => { if (v !== null && pi >= 0) x.sl_fx_lane(h, slot, pi, step, v); });
      }
    }
    x.sl_reset(h);
  }

  /** Frames that `steps` steps take at the current tempo. */
  framesFor(steps: number): number { return this.x.sl_frames_for(this.h, steps); }

  /** Render `steps` steps (plus a tail for ringing throws) from the top. */
  render(steps: number, tailMs = 0): [Float32Array, Float32Array] {
    const { x, h } = this;
    x.sl_reset(h);
    const total = this.framesFor(steps) + Math.round((tailMs / 1000) * this.sampleRate);
    const L = new Float32Array(total), R = new Float32Array(total);
    const max = x.fx_max_block();
    for (let o = 0; o < total; o += max) {
      const n = Math.min(max, total - o);
      x.sl_process(h, n);
      L.set(this.buf(0).subarray(0, n), o);
      R.set(this.buf(1).subarray(0, n), o);
    }
    x.sl_reset(h);
    return [L, R];
  }

  /** Bounce `steps` and make the bounce the new source (re-chopped). Returns its length in frames. */
  resample(steps: number): number { return this.x.sl_resample(this.h, steps); }

  dispose(): void { this.x.sl_destroy(this.h); }
}

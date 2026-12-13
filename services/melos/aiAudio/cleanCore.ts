// Live vocal cleanup core: GTCRN (a 16 kHz streaming speech-enhancement net) driven frame by
// frame, with its result lifted back to the full-band signal.
//
// GTCRN sees 16 kHz audio, so its own output tops out at 8 kHz — fine for a call, dull for a
// vocal take. Instead of using its waveform we read the gain it applied per frequency bin
// (|enhanced| / |noisy|) and apply that mask to an STFT of the original full-rate signal over the
// SAME time frames (sample-exact, thanks to StreamResampler). Above 8 kHz the mask carries on at
// the mean gain the model chose for 4–8 kHz, so hiss up there is pulled down with the rest. A
// strength knob and a floor keep the result from sounding gated.
//
// Pure apart from the injected `model` call; unit-tested in tests/aiAudio.test.ts.

import { FFT, sqrtHann } from './fft';
import { StreamResampler } from './resample';

/** One GTCRN step: 257 bins × (re, im) in, the same out. Keeps its own caches. */
export type CleanModelStep = (mix: Float32Array) => Promise<Float32Array>;

export interface CleanOptions {
  bypass: boolean;     // same latency, no model (A/B)
  strength: number;    // 0..1, how much of the model's attenuation to apply
  floorDb: number;     // never cut a bin below this (e.g. -30)
}

const N16 = 512, H16 = 256, BINS = 257;

/** Growable FIFO addressed by absolute sample index. */
class Fifo {
  buf = new Float32Array(1 << 15);
  base = 0; len = 0;
  push(x: Float32Array): void {
    if (this.len + x.length > this.buf.length) {
      const nb = new Float32Array(Math.max(this.buf.length * 2, this.len + x.length));
      nb.set(this.buf.subarray(0, this.len)); this.buf = nb;
    }
    this.buf.set(x, this.len); this.len += x.length;
  }
  get end(): number { return this.base + this.len; }
  read(abs: number, n: number, out: Float32Array): void { out.set(this.buf.subarray(abs - this.base, abs - this.base + n)); }
  dropBefore(abs: number): void {
    const d = abs - this.base;
    if (d <= 0) return;
    this.buf.copyWithin(0, d, this.len); this.len -= d; this.base = abs;
  }
}

export class CleanCore {
  readonly sr: number;
  readonly fullband: boolean;
  /** Algorithmic latency in output samples (window + resampler look-ahead). */
  readonly latency: number;
  opts: CleanOptions = { bypass: false, strength: 1, floorDb: -30 };

  private down: StreamResampler;
  private up: StreamResampler | null;
  private x = new Fifo();     // full-rate input
  private y = new Fifo();     // 16 kHz input
  private frame = 0;          // next frame index
  private fft16 = new FFT(N16);
  private w16 = sqrtHann(N16);
  private F: number;          // sr / 16000 (fullband only)
  private NH: number; private HH: number; private WH: number; // hi-rate fft size, hop, window
  private fftH: FFT; private wH: Float32Array;
  private ola: Float32Array;  // overlap-add accumulator (fullband: hi rate, else 16 kHz)
  private re16 = new Float32Array(N16); private im16 = new Float32Array(N16);
  private reH: Float32Array; private imH: Float32Array;
  private mix = new Float32Array(BINS * 2);
  private gain = new Float32Array(BINS);
  /** Last frame's mean gain in dB, for the meter. */
  lastReductionDb = 0;

  constructor(sr: number, private model: CleanModelStep) {
    this.sr = sr;
    this.F = sr / 16000;
    this.fullband = Number.isInteger(this.F) && this.F >= 1;
    this.down = new StreamResampler(sr, 16000);
    if (this.fullband) {
      this.WH = N16 * this.F; this.HH = H16 * this.F;
      let n = 1; while (n < this.WH) n <<= 1; this.NH = n;
      this.up = null;
      this.latency = this.WH + this.down.latencyIn;
    } else {
      this.WH = N16; this.HH = H16; this.NH = N16;
      this.up = new StreamResampler(16000, sr);
      this.latency = Math.round((N16 * sr) / 16000 + this.down.latencyIn + this.up.latencyIn * this.F);
    }
    this.fftH = new FFT(this.NH); this.wH = sqrtHann(this.WH);
    this.reH = new Float32Array(this.NH); this.imH = new Float32Array(this.NH);
    this.ola = new Float32Array(this.WH);
  }

  /** Feed full-rate input; resolves with the cleaned full-rate output that is now ready. */
  async push(input: Float32Array): Promise<Float32Array> {
    this.x.push(input);
    this.y.push(this.down.push(input));
    const outs: Float32Array[] = [];
    while (this.y.end >= this.frame * H16 + N16 && (!this.fullband || this.x.end >= this.frame * this.HH + this.WH)) {
      outs.push(await this.step());
      this.frame++;
      this.y.dropBefore(this.frame * H16);
      if (this.fullband) this.x.dropBefore(this.frame * this.HH);
    }
    let total = 0; for (const o of outs) total += o.length;
    const out = new Float32Array(total);
    let p = 0; for (const o of outs) { out.set(o, p); p += o.length; }
    if (!this.fullband) { this.x.dropBefore(this.x.end); return this.up!.push(out); }
    return out;
  }

  private async step(): Promise<Float32Array> {
    const f = this.frame;
    // 16 kHz analysis frame → model.
    this.y.read(f * H16, N16, this.re16);
    for (let i = 0; i < N16; i++) { this.re16[i] *= this.w16[i]; this.im16[i] = 0; }
    this.fft16.transform(this.re16, this.im16);
    for (let k = 0; k < BINS; k++) { this.mix[2 * k] = this.re16[k]; this.mix[2 * k + 1] = this.im16[k]; }

    const { bypass, strength, floorDb } = this.opts;
    const floor = Math.pow(10, floorDb / 20);
    let enh: Float32Array | null = null;
    if (!bypass) enh = await this.model(this.mix);
    let gsum = 0;
    for (let k = 0; k < BINS; k++) {
      let g = 1;
      if (enh) {
        const mx = Math.hypot(this.mix[2 * k], this.mix[2 * k + 1]);
        const me = Math.hypot(enh[2 * k], enh[2 * k + 1]);
        g = mx > 1e-9 ? Math.min(1, me / mx) : 0;
        g = Math.max(floor, 1 - strength * (1 - g));
      }
      this.gain[k] = g; gsum += g;
    }
    this.lastReductionDb = 20 * Math.log10(Math.max(1e-4, gsum / BINS));

    if (!this.fullband) {
      // Narrow-band path: use the model's own spectrum (or the dry one) and resynthesise at 16 kHz.
      for (let k = 0; k < BINS; k++) {
        const g = this.gain[k];
        this.re16[k] = this.mix[2 * k] * g; this.im16[k] = this.mix[2 * k + 1] * g;
        if (k > 0 && k < N16 / 2) { this.re16[N16 - k] = this.re16[k]; this.im16[N16 - k] = -this.im16[k]; }
      }
      this.fft16.transform(this.re16, this.im16, true);
      return this.overlapAdd(this.re16, N16, H16, this.w16);
    }

    // Full-band path: the same time span at the original rate, masked by the 16 kHz gains.
    const WH = this.WH, NH = this.NH;
    this.x.read(f * this.HH, WH, this.reH.subarray(0, WH));
    for (let i = 0; i < WH; i++) this.reH[i] *= this.wH[i];
    this.reH.fill(0, WH); this.imH.fill(0);
    this.fftH.transform(this.reH, this.imH);
    // Mean gain 4–8 kHz carries on above the model's band.
    let hs = 0, hn = 0;
    for (let k = 128; k < BINS; k++) { hs += this.gain[k]; hn++; }
    const gHigh = hn ? hs / hn : 1;
    const binHz = this.sr / NH, hz16 = 16000 / N16;
    for (let j = 0; j <= NH / 2; j++) {
      const hz = j * binHz;
      let g: number;
      if (hz >= 8000) g = gHigh;
      else { const p = hz / hz16, k = Math.floor(p), fr = p - k; g = this.gain[k] * (1 - fr) + this.gain[Math.min(BINS - 1, k + 1)] * fr; }
      this.reH[j] *= g; this.imH[j] *= g;
      if (j > 0 && j < NH / 2) { this.reH[NH - j] = this.reH[j]; this.imH[NH - j] = -this.imH[j]; }
    }
    this.fftH.transform(this.reH, this.imH, true);
    return this.overlapAdd(this.reH, NH, this.HH, this.wH);
  }

  /** Window, scale (1/n for the inverse FFT), overlap-add; returns the hop that is now final. */
  private overlapAdd(frame: Float32Array, n: number, hop: number, w: Float32Array): Float32Array {
    const W = w.length, ola = this.ola;
    for (let i = 0; i < W; i++) ola[i] += (frame[i] / n) * w[i];
    const out = ola.slice(0, hop);
    ola.copyWithin(0, hop); ola.fill(0, W - hop);
    return out;
  }
}

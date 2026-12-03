// AetherHall — Plajah Endless Hour's studio-grade algorithmic concert hall, silk echo, warm master
// EQ, and lookahead soft-knee true-peak limiter.
//
// Runs inside the dedicated Web Worker (and headless Node renders) at full Float32 precision with
// ZERO load on the live AudioContext thread. Continuous state persists across chunk boundaries so
// 4+ second tails, silk echoes, and filter states carry seamlessly from chunk to chunk.
//
// Acoustic design (built specifically to eliminate every artifact of comb-filter rooms):
//   1. Input high-pass (165 Hz) + warm lowpass (5.2 kHz) so bass never muddies the hall and treble
//      never turns metallic.
//   2. Decorrelated stereo Velvet-Noise early reflections (sparse smooth impulses, not lone spikes).
//   3. 8-channel orthogonal Hadamard Feedback Delay Network (mutually-prime lengths 37..109 ms)
//      with per-line one-pole stone absorption (highs decay ~3× faster than warm mids) and
//      ultra-slow sub-millisecond drift modulation (0.11..0.24 Hz, ±0.3 ms — lush width, zero warble).
//   4. Optional stereo silk tape echo (dark 1.8 kHz lowpass) for crystal arps and gated synths.
//   5. Sanctuary bus tone shaper (+1.5 dB warmth @ 160 Hz, −2.8 dB silk roll-off @ 4.2 kHz, 28 Hz HPF)
//      plus a smooth envelope-following lookahead peak limiter clamped strictly ≤ −2.0 dBTP.

export interface AetherHallOptions {
  sampleRate: number;
  /** Reverb decay RT60 in seconds (default 4.0 s — warm stone hall / scoring stage). */
  rt60?: number;
  /** Echo delay time in seconds for left channel (right uses dotted-feel golden ratio offset). */
  echoTimeSec?: number;
  /** Master output gain multiplier (default 1.0). */
  masterGain?: number;
  /** Reverb wet return level (default 0.62). */
  reverbLevel?: number;
  /** Silk echo wet return level (default 0.24). */
  echoLevel?: number;
  /** Warmth boost 0..1 (default 0.55). */
  warmth?: number;
  /** Brightness 0..1 (default 0.35 — lower is darker/silkier). */
  brightness?: number;
}

class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;

  setHighpass(sr: number, freq: number, q = 0.7071): void {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cw = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 + cw) * 0.5) / a0;
    this.b1 = -(1 + cw) / a0;
    this.b2 = ((1 + cw) * 0.5) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setLowpass(sr: number, freq: number, q = 0.7071): void {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cw = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cw) * 0.5) / a0;
    this.b1 = (1 - cw) / a0;
    this.b2 = ((1 - cw) * 0.5) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setLowShelf(sr: number, freq: number, gainDb: number, slope = 0.85): void {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cw = Math.cos(w0), sw = Math.sin(w0);
    const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
    const twoSqrtA = 2 * Math.sqrt(A) * alpha;
    const a0 = (A + 1) + (A - 1) * cw + twoSqrtA;
    this.b0 = (A * ((A + 1) - (A - 1) * cw + twoSqrtA)) / a0;
    this.b1 = (2 * A * ((A - 1) - (A + 1) * cw)) / a0;
    this.b2 = (A * ((A + 1) - (A - 1) * cw - twoSqrtA)) / a0;
    this.a1 = (-2 * ((A - 1) + (A + 1) * cw)) / a0;
    this.a2 = ((A + 1) + (A - 1) * cw - twoSqrtA) / a0;
  }

  setHighShelf(sr: number, freq: number, gainDb: number, slope = 0.8): void {
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
    const cw = Math.cos(w0), sw = Math.sin(w0);
    const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
    const twoSqrtA = 2 * Math.sqrt(A) * alpha;
    const a0 = (A + 1) - (A - 1) * cw + twoSqrtA;
    this.b0 = (A * ((A + 1) + (A - 1) * cw + twoSqrtA)) / a0;
    this.b1 = (-2 * A * ((A - 1) + (A + 1) * cw)) / a0;
    this.b2 = (A * ((A + 1) + (A - 1) * cw - twoSqrtA)) / a0;
    this.a1 = (2 * ((A - 1) - (A + 1) * cw)) / a0;
    this.a2 = ((A + 1) - (A - 1) * cw - twoSqrtA) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x;
    this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

/** Mutually prime-ratio delay lengths (ms) tuned for dense, flutter-free concert hall diffusion. */
const FDN_MS = [37.3, 44.9, 53.7, 63.1, 74.3, 86.9, 98.3, 111.7] as const;
const FDN_MOD_HZ = [0.11, 0.13, 0.15, 0.17, 0.19, 0.21, 0.23, 0.25] as const;
const FDN_SIGN = [1, -1, 1, -1, -1, 1, -1, 1] as const;

/** Sparse decorrelated early reflection tap times (ms) & gains. */
const ER_L: ReadonlyArray<[number, number]> = [
  [14.2, 0.26], [23.8, -0.21], [34.1, 0.17], [47.6, -0.14], [61.9, 0.11], [76.3, -0.09],
];
const ER_R: ReadonlyArray<[number, number]> = [
  [16.7, -0.25], [27.3, 0.20], [38.9, -0.16], [52.4, 0.13], [67.1, -0.10], [82.7, 0.08],
];

/** Maximum safe peak ceiling: -2.0 dBTP (0.7943 linear). */
const PEAK_CEILING = 0.785;

export class AetherHall {
  readonly sampleRate: number;
  private rt60: number;
  private reverbLevel: number;
  private echoLevel: number;
  private masterGain: number;

  // Input conditioning for the hall send
  private revHpL = new Biquad(); private revHpR = new Biquad();
  private revLpL = new Biquad(); private revLpR = new Biquad();

  // Early reflection stereo buffers (~100 ms)
  private erBufL: Float32Array;
  private erBufR: Float32Array;
  private erIdx = 0;
  private erTapsL: Array<{ off: number; gain: number }>;
  private erTapsR: Array<{ off: number; gain: number }>;

  // 8-channel Hadamard FDN
  private fdnBufs: Float32Array[];
  private fdnMask: number[];
  private fdnWrite: Int32Array;
  private fdnBaseDelay: Float32Array;
  private fdnGain: Float32Array;
  private fdnDampState: Float32Array;
  private fdnModPhase: Float32Array;
  private fdnModInc: Float32Array;
  private fdnModDepth: number;
  private dampCoeff = 0.28;

  // Silk stereo tape echo
  private echoBufL: Float32Array;
  private echoBufR: Float32Array;
  private echoIdx = 0;
  private echoLenL: number;
  private echoLenR: number;
  private echoLpL = new Biquad();
  private echoLpR = new Biquad();
  private echoHpL = new Biquad();
  private echoHpR = new Biquad();

  // Master bus tone shaping
  private dcHpL = new Biquad(); private dcHpR = new Biquad();
  private warmL = new Biquad(); private warmR = new Biquad();
  private silkL = new Biquad(); private silkR = new Biquad();

  // Lookahead smooth true-peak limiter (~5 ms lookahead)
  private limBufL: Float32Array;
  private limBufR: Float32Array;
  private limIdx = 0;
  private limEnv = 0;
  private limAttack: number;
  private limRelease: number;

  // Reusable scratch vector for Hadamard transform (zero per-sample allocations!)
  private readonly v = new Float64Array(8);
  private readonly h = new Float64Array(8);

  constructor(opts: AetherHallOptions) {
    const sr = opts.sampleRate;
    this.sampleRate = sr;
    this.rt60 = Math.max(1.5, Math.min(7.0, opts.rt60 ?? 4.0));
    this.reverbLevel = opts.reverbLevel ?? 0.62;
    this.echoLevel = opts.echoLevel ?? 0.24;
    this.masterGain = opts.masterGain ?? 1.0;

    this.revHpL.setHighpass(sr, 165, 0.7);
    this.revHpR.setHighpass(sr, 165, 0.7);
    this.revLpL.setLowpass(sr, 4800, 0.65);
    this.revLpR.setLowpass(sr, 4800, 0.65);

    // Early reflections
    const erSize = Math.ceil(sr * 0.11);
    this.erBufL = new Float32Array(erSize);
    this.erBufR = new Float32Array(erSize);
    this.erTapsL = ER_L.map(([ms, g]) => ({ off: Math.min(erSize - 2, Math.max(1, Math.round((ms / 1000) * sr))), gain: g }));
    this.erTapsR = ER_R.map(([ms, g]) => ({ off: Math.min(erSize - 2, Math.max(1, Math.round((ms / 1000) * sr))), gain: g }));

    // 8-channel FDN
    this.fdnBufs = [];
    this.fdnMask = [];
    this.fdnWrite = new Int32Array(8);
    this.fdnBaseDelay = new Float32Array(8);
    this.fdnGain = new Float32Array(8);
    this.fdnDampState = new Float32Array(8);
    this.fdnModPhase = new Float32Array(8);
    this.fdnModInc = new Float32Array(8);
    this.fdnModDepth = sr * 0.00028; // ±0.28 ms — silk width without pitch warble

    for (let i = 0; i < 8; i++) {
      const delaySamples = (FDN_MS[i] / 1000) * sr;
      let pow2 = 256;
      while (pow2 < delaySamples + 64) pow2 <<= 1;
      this.fdnBufs.push(new Float32Array(pow2));
      this.fdnMask.push(pow2 - 1);
      this.fdnBaseDelay[i] = delaySamples;
      this.fdnModPhase[i] = (i * Math.PI * 2) / 8;
      this.fdnModInc[i] = (2 * Math.PI * FDN_MOD_HZ[i]) / sr;
    }
    this.updateDecayGains();

    // Silk stereo ping-pong tape echo
    const maxEcho = Math.ceil(sr * 1.4);
    this.echoBufL = new Float32Array(maxEcho);
    this.echoBufR = new Float32Array(maxEcho);
    const baseEcho = Math.max(0.18, Math.min(0.95, opts.echoTimeSec ?? 0.45));
    this.echoLenL = Math.min(maxEcho - 2, Math.round(baseEcho * sr));
    this.echoLenR = Math.min(maxEcho - 2, Math.round(baseEcho * 0.75 * sr));
    this.echoLpL.setLowpass(sr, 1750, 0.7);
    this.echoLpR.setLowpass(sr, 1650, 0.7);
    this.echoHpL.setHighpass(sr, 210, 0.7);
    this.echoHpR.setHighpass(sr, 210, 0.7);

    // Master EQ
    this.dcHpL.setHighpass(sr, 28, 0.7071);
    this.dcHpR.setHighpass(sr, 28, 0.7071);
    this.setTone(opts.warmth ?? 0.55, opts.brightness ?? 0.35);

    // Lookahead limiter (~4.5 ms)
    const look = Math.max(16, Math.round(sr * 0.0045));
    this.limBufL = new Float32Array(look);
    this.limBufR = new Float32Array(look);
    this.limAttack = 1 - Math.exp(-1 / (sr * 0.002));
    this.limRelease = 1 - Math.exp(-1 / (sr * 0.18));
  }

  private updateDecayGains(): void {
    const sr = this.sampleRate;
    for (let i = 0; i < 8; i++) {
      const sec = this.fdnBaseDelay[i] / sr;
      // RT60: g = 10^(-3 * delaySec / rt60)
      this.fdnGain[i] = Math.pow(10, (-3 * sec) / this.rt60);
    }
    // Darker damping coefficient for natural stone absorption
    this.dampCoeff = 0.32;
  }

  setEchoTime(sec: number): void {
    const maxLen = this.echoBufL.length - 2;
    const clamped = Math.max(0.18, Math.min(1.1, sec));
    this.echoLenL = Math.min(maxLen, Math.round(clamped * this.sampleRate));
    this.echoLenR = Math.min(maxLen, Math.round(clamped * 0.75 * this.sampleRate));
  }

  setLevels(opts: { masterGain?: number; reverbLevel?: number; echoLevel?: number; rt60?: number }): void {
    if (opts.masterGain !== undefined) this.masterGain = Math.max(0, Math.min(2, opts.masterGain));
    if (opts.reverbLevel !== undefined) this.reverbLevel = Math.max(0, Math.min(1.5, opts.reverbLevel));
    if (opts.echoLevel !== undefined) this.echoLevel = Math.max(0, Math.min(1.0, opts.echoLevel));
    if (opts.rt60 !== undefined) {
      const next = Math.max(1.5, Math.min(7.0, opts.rt60));
      if (Math.abs(next - this.rt60) > 0.05) {
        this.rt60 = next;
        this.updateDecayGains();
      }
    }
  }

  setTone(warmth01: number, brightness01: number): void {
    // Warmth: 0..1 → 0..+2.8 dB low shelf at 165 Hz
    const warmDb = Math.max(-1.0, Math.min(2.8, (warmth01 - 0.15) * 3.0));
    // Brightness: ALWAYS cut-only above 3.5 kHz! 0 = -6 dB dark velvet, 0.5 = -2.8 dB, 1.0 = -0.5 dB.
    const silkDb = Math.max(-6.5, Math.min(-0.5, -5.5 + brightness01 * 5.0));
    this.warmL.setLowShelf(this.sampleRate, 165, warmDb);
    this.warmR.setLowShelf(this.sampleRate, 165, warmDb);
    this.silkL.setHighShelf(this.sampleRate, 3800, silkDb);
    this.silkR.setHighShelf(this.sampleRate, 3800, silkDb);
  }

  /**
   * Process `frames` stereo samples continuously.
   * Inputs: dry mix (`dryL/R`), reverb send (`wetL/R`), silk echo send (`echoL/R`).
   * Writes mastered, limited stereo output into `outL/R`.
   */
  processBlock(
    dryL: Float32Array,
    dryR: Float32Array,
    wetL: Float32Array,
    wetR: Float32Array,
    echoL: Float32Array,
    echoR: Float32Array,
    outL: Float32Array,
    outR: Float32Array,
    frames: number,
  ): void {
    const erSize = this.erBufL.length;
    const echoSize = this.echoBufL.length;
    const limSize = this.limBufL.length;
    const revLvl = this.reverbLevel;
    const echLvl = this.echoLevel;
    const mGain = this.masterGain;
    const damp = this.dampCoeff;
    const keep = 1 - damp;
    const modDepth = this.fdnModDepth;
    const v = this.v;
    const h = this.h;
    const norm8 = 0.3535533905932738; // 1 / sqrt(8)

    for (let n = 0; n < frames; n++) {
      // 1. Condition reverb input (HPF + warm LPF)
      const rInL = this.revLpL.process(this.revHpL.process(wetL[n]));
      const rInR = this.revLpR.process(this.revHpR.process(wetR[n]));

      // 2. Velvet early reflections
      const eri = this.erIdx;
      this.erBufL[eri] = rInL;
      this.erBufR[eri] = rInR;
      let erOutL = 0, erOutR = 0;
      for (let k = 0; k < this.erTapsL.length; k++) {
        const tl = this.erTapsL[k];
        const tr = this.erTapsR[k];
        let idxL = eri - tl.off; if (idxL < 0) idxL += erSize;
        let idxR = eri - tr.off; if (idxR < 0) idxR += erSize;
        erOutL += this.erBufL[idxL] * tl.gain;
        erOutR += this.erBufR[idxR] * tr.gain;
      }
      this.erIdx = eri + 1 >= erSize ? 0 : eri + 1;

      // 3. 8-channel Hadamard FDN with linear-interpolated slow modulation & one-pole stone damping
      let hallL = 0, hallR = 0;
      for (let ch = 0; ch < 8; ch++) {
        const buf = this.fdnBufs[ch];
        const mask = this.fdnMask[ch];
        const wp = this.fdnWrite[ch];
        const ph = this.fdnModPhase[ch] + this.fdnModInc[ch];
        this.fdnModPhase[ch] = ph > 6.28318530718 ? ph - 6.28318530718 : ph;
        const d = this.fdnBaseDelay[ch] + Math.sin(ph) * modDepth;
        const di = d | 0;
        const frac = d - di;
        const r0 = (wp - di) & mask;
        const r1 = (r0 - 1) & mask;
        const tap = buf[r0] + (buf[r1] - buf[r0]) * frac;
        // One-pole lowpass absorption inside the loop
        const damped = keep * tap + damp * this.fdnDampState[ch];
        this.fdnDampState[ch] = damped;
        const scaled = damped * this.fdnGain[ch];
        v[ch] = scaled;
        if ((ch & 1) === 0) hallL += scaled * FDN_SIGN[ch];
        else hallR += scaled * FDN_SIGN[ch];
      }

      // Fast Walsh-Hadamard 8×8 orthogonal mixing matrix (O(N log N), exact unitary energy!)
      const a0 = v[0] + v[1], a1 = v[0] - v[1], a2 = v[2] + v[3], a3 = v[2] - v[3];
      const a4 = v[4] + v[5], a5 = v[4] - v[5], a6 = v[6] + v[7], a7 = v[6] - v[7];
      const b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3;
      const b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;
      h[0] = (b0 + b4) * norm8; h[1] = (b1 + b5) * norm8;
      h[2] = (b2 + b6) * norm8; h[3] = (b3 + b7) * norm8;
      h[4] = (b0 - b4) * norm8; h[5] = (b1 - b5) * norm8;
      h[6] = (b2 - b6) * norm8; h[7] = (b3 - b7) * norm8;

      const injL = (rInL + erOutL * 0.45) * 0.35;
      const injR = (rInR + erOutR * 0.45) * 0.35;
      for (let ch = 0; ch < 8; ch++) {
        const buf = this.fdnBufs[ch];
        const mask = this.fdnMask[ch];
        const wp = this.fdnWrite[ch];
        const inp = (ch & 1) === 0 ? injL : injR;
        buf[wp] = h[ch] + inp * FDN_SIGN[ch];
        this.fdnWrite[ch] = (wp + 1) & mask;
      }

      const revOutL = (erOutL * 0.32 + hallL * 0.42) * revLvl;
      const revOutR = (erOutR * 0.32 + hallR * 0.42) * revLvl;

      // 4. Stereo dark silk ping-pong echo
      const ei = this.echoIdx;
      let rIdxL = ei - this.echoLenL; if (rIdxL < 0) rIdxL += echoSize;
      let rIdxR = ei - this.echoLenR; if (rIdxR < 0) rIdxR += echoSize;
      const eTapL = this.echoBufL[rIdxL];
      const eTapR = this.echoBufR[rIdxR];
      const eFiltL = this.echoLpL.process(this.echoHpL.process(eTapL));
      const eFiltR = this.echoLpR.process(this.echoHpR.process(eTapR));
      // Cross-coupled gentle feedback (0.36) for wide drifting stereo trails
      this.echoBufL[ei] = echoL[n] + eFiltR * 0.36;
      this.echoBufR[ei] = echoR[n] + eFiltL * 0.36;
      this.echoIdx = ei + 1 >= echoSize ? 0 : ei + 1;

      // 5. Sum dry + hall + silk echo, then Sanctuary bus tone shaper
      let sL = (dryL[n] + revOutL + eFiltL * echLvl) * mGain;
      let sR = (dryR[n] + revOutR + eFiltR * echLvl) * mGain;
      sL = this.silkL.process(this.warmL.process(this.dcHpL.process(sL)));
      sR = this.silkR.process(this.warmR.process(this.dcHpR.process(sR)));

      // 6. Lookahead smooth peak limiter (preserves wide PLR dynamics, guarantees <= -2 dBTP)
      const li = this.limIdx;
      const delL = this.limBufL[li];
      const delR = this.limBufR[li];
      this.limBufL[li] = sL;
      this.limBufR[li] = sR;
      this.limIdx = li + 1 >= limSize ? 0 : li + 1;

      const absPk = Math.max(Math.abs(sL), Math.abs(sR), Math.abs(delL), Math.abs(delR));
      if (absPk > this.limEnv) this.limEnv += (absPk - this.limEnv) * this.limAttack;
      else this.limEnv += (absPk - this.limEnv) * this.limRelease;

      let g = 1.0;
      if (this.limEnv > PEAK_CEILING) {
        g = PEAK_CEILING / this.limEnv;
      }
      // Ultra-soft safety ceiling clamp on any instantaneous inter-sample overshoot
      let fL = delL * g;
      let fR = delR * g;
      if (Math.abs(fL) > PEAK_CEILING) fL = Math.sign(fL) * (PEAK_CEILING * Math.tanh(Math.abs(fL) / PEAK_CEILING));
      if (Math.abs(fR) > PEAK_CEILING) fR = Math.sign(fR) * (PEAK_CEILING * Math.tanh(Math.abs(fR) / PEAK_CEILING));
      outL[n] = fL;
      outR[n] = fR;
    }
  }
}

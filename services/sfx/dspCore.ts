/**
 * services/sfx/dspCore.ts — Deterministic stereo DSP primitives, filters, reverb,
 * LUFS metering, seamless crossfading, and 16/24-bit WAV encoding.
 *
 * Pure TypeScript, zero browser globals required — runs identically in WebAudio,
 * Web Workers, and headless Node tests.
 */

export const TWO_PI = Math.PI * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function dbToLin(db: number): number {
  return Math.pow(10, db / 20);
}

export function linToDb(lin: number): number {
  return 20 * Math.log10(Math.max(1e-7, lin));
}

export function softClip(x: number, drive = 1): number {
  const d = Math.max(0.001, drive);
  return Math.tanh(x * d) / Math.tanh(d);
}

/** Deterministic Mulberry32 PRNG. */
export function seededRng(seed: number): () => number {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringToSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/** Paul Kellet pink noise filter. */
export class PinkNoise {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private b3 = 0;
  private b4 = 0;
  private b5 = 0;
  private b6 = 0;

  next(white: number): number {
    this.b0 = 0.99886 * this.b0 + white * 0.0555179;
    this.b1 = 0.99332 * this.b1 + white * 0.0750759;
    this.b2 = 0.96900 * this.b2 + white * 0.1538520;
    this.b3 = 0.86650 * this.b3 + white * 0.3104856;
    this.b4 = 0.55000 * this.b4 + white * 0.5329522;
    this.b5 = -0.7616 * this.b5 - white * 0.0168980;
    const out = this.b0 + this.b1 + this.b2 + this.b3 + this.b4 + this.b5 + this.b6 + white * 0.5362;
    this.b6 = white * 0.115926;
    return out * 0.14;
  }
}

/** Leaky-integrator brown noise. */
export class BrownNoise {
  private z = 0;
  next(white: number): number {
    this.z = clamp(this.z * 0.992 + white * 0.065, -1, 1);
    return this.z * 1.4;
  }
}

export type BiquadKind = 'lp' | 'hp' | 'bp' | 'notch' | 'peak' | 'lowshelf' | 'highshelf';

/** RBJ 2nd-order biquad filter (Transposed Direct Form II). */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  set(kind: BiquadKind, freqHz: number, q: number, sr: number, gainDb = 0): void {
    const f = clamp(freqHz, 12, sr * 0.46);
    const Q = Math.max(0.15, q);
    const w0 = (TWO_PI * f) / sr;
    const cosw = Math.cos(w0);
    const sinw = Math.sin(w0);
    const alpha = sinw / (2 * Q);
    const A = Math.pow(10, gainDb / 40);

    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    switch (kind) {
      case 'lp':
        b0 = (1 - cosw) * 0.5;
        b1 = 1 - cosw;
        b2 = (1 - cosw) * 0.5;
        a0 = 1 + alpha;
        a1 = -2 * cosw;
        a2 = 1 - alpha;
        break;
      case 'hp':
        b0 = (1 + cosw) * 0.5;
        b1 = -(1 + cosw);
        b2 = (1 + cosw) * 0.5;
        a0 = 1 + alpha;
        a1 = -2 * cosw;
        a2 = 1 - alpha;
        break;
      case 'bp':
        b0 = alpha;
        b1 = 0;
        b2 = -alpha;
        a0 = 1 + alpha;
        a1 = -2 * cosw;
        a2 = 1 - alpha;
        break;
      case 'notch':
        b0 = 1;
        b1 = -2 * cosw;
        b2 = 1;
        a0 = 1 + alpha;
        a1 = -2 * cosw;
        a2 = 1 - alpha;
        break;
      case 'peak':
        b0 = 1 + alpha * A;
        b1 = -2 * cosw;
        b2 = 1 - alpha * A;
        a0 = 1 + alpha / A;
        a1 = -2 * cosw;
        a2 = 1 - alpha / A;
        break;
      case 'lowshelf': {
        const sq = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 - (A - 1) * cosw + sq);
        b1 = 2 * A * (A - 1 - (A + 1) * cosw);
        b2 = A * (A + 1 - (A - 1) * cosw - sq);
        a0 = A + 1 + (A - 1) * cosw + sq;
        a1 = -2 * (A - 1 + (A + 1) * cosw);
        a2 = A + 1 + (A - 1) * cosw - sq;
        break;
      }
      case 'highshelf': {
        const sq = 2 * Math.sqrt(A) * alpha;
        b0 = A * (A + 1 + (A - 1) * cosw + sq);
        b1 = -2 * A * (A - 1 + (A + 1) * cosw);
        b2 = A * (A + 1 + (A - 1) * cosw - sq);
        a0 = A + 1 - (A - 1) * cosw + sq;
        a1 = 2 * (A - 1 - (A + 1) * cosw);
        a2 = A + 1 - (A - 1) * cosw - sq;
        break;
      }
    }
    const inv = 1 / (a0 || 1);
    this.b0 = b0 * inv;
    this.b1 = b1 * inv;
    this.b2 = b2 * inv;
    this.a1 = a1 * inv;
    this.a2 = a2 * inv;
  }

  process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    // Flush denormals
    if (Math.abs(this.z1) < 1e-24) this.z1 = 0;
    if (Math.abs(this.z2) < 1e-24) this.z2 = 0;
    return y;
  }

  reset(): void {
    this.z1 = 0;
    this.z2 = 0;
  }
}

/** Damped 2nd-order physical modal resonator (for flesh/bone/wood/metal/stone/glass bodies). */
export class ModalResonator {
  private a1 = 0;
  private a2 = 0;
  private gain = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(freqHz: number, decaySec: number, gain: number, sr: number) {
    this.configure(freqHz, decaySec, gain, sr);
  }

  configure(freqHz: number, decaySec: number, gain: number, sr: number): void {
    const f = clamp(freqHz, 20, sr * 0.45);
    const tau = Math.max(0.004, decaySec);
    // Amplitude drops by 60 dB (-6.9078 nepers) over decaySec
    const r = Math.exp(-6.9078 / (tau * sr));
    const w = (TWO_PI * f) / sr;
    this.a1 = 2 * r * Math.cos(w);
    this.a2 = -(r * r);
    this.gain = gain * Math.sin(w) * (1 - r);
  }

  process(excite: number): number {
    const y = this.gain * excite + this.a1 * this.y1 + this.a2 * this.y2;
    this.y2 = this.y1;
    this.y1 = Math.abs(y) < 1e-24 ? 0 : y;
    return y;
  }
}

/** 4-line stereo Feedback Delay Network (FDN) algorithmic room / hall / canyon reverb. */
export function applyStereoReverb(
  L: Float32Array,
  R: Float32Array,
  sr: number,
  mix: number,
  size: number,
): void {
  const wet = clamp(mix, 0, 1);
  if (wet <= 0.001) return;
  const sz = clamp(size, 0.05, 0.98);
  const scale = sr / 48000;
  const delaysL = [1423, 1871, 2411, 3109].map((d) => Math.max(64, Math.round(d * scale * (0.45 + sz * 1.15))));
  const delaysR = [1487, 1933, 2503, 3221].map((d) => Math.max(64, Math.round(d * scale * (0.45 + sz * 1.15))));
  const bufsL = delaysL.map((d) => new Float32Array(d));
  const bufsR = delaysR.map((d) => new Float32Array(d));
  const idxL = [0, 0, 0, 0];
  const idxR = [0, 0, 0, 0];
  const lpL = [0, 0, 0, 0];
  const lpR = [0, 0, 0, 0];

  const fb = 0.25 + sz * 0.64; // stable (< 0.89 after Hadamard 0.5 scaling)
  const damp = 0.25 + (1 - sz) * 0.45;
  const dry = 1 - wet * 0.5;
  const n = L.length;

  for (let i = 0; i < n; i++) {
    const inL = L[i];
    const inR = R[i];
    const mid = (inL + inR) * 0.35;

    let o0 = bufsL[0][idxL[0]];
    let o1 = bufsL[1][idxL[1]];
    let o2 = bufsL[2][idxL[2]];
    let o3 = bufsL[3][idxL[3]];
    // 4x4 orthogonal Hadamard mixing matrix (norm 0.5)
    const hL0 = 0.5 * (o0 + o1 + o2 + o3);
    const hL1 = 0.5 * (o0 - o1 + o2 - o3);
    const hL2 = 0.5 * (o0 + o1 - o2 - o3);
    const hL3 = 0.5 * (o0 - o1 - o2 + o3);
    const feedL = [hL0, hL1, hL2, hL3];
    for (let k = 0; k < 4; k++) {
      lpL[k] = lpL[k] * damp + feedL[k] * (1 - damp);
      bufsL[k][idxL[k]] = mid + (k % 2 === 0 ? inL * 0.25 : inR * 0.15) + lpL[k] * fb;
      idxL[k] = (idxL[k] + 1) % delaysL[k];
    }

    let r0 = bufsR[0][idxR[0]];
    let r1 = bufsR[1][idxR[1]];
    let r2 = bufsR[2][idxR[2]];
    let r3 = bufsR[3][idxR[3]];
    const hR0 = 0.5 * (r0 + r1 + r2 + r3);
    const hR1 = 0.5 * (r0 - r1 + r2 - r3);
    const hR2 = 0.5 * (r0 + r1 - r2 - r3);
    const hR3 = 0.5 * (r0 - r1 - r2 + r3);
    const feedR = [hR0, hR1, hR2, hR3];
    for (let k = 0; k < 4; k++) {
      lpR[k] = lpR[k] * damp + feedR[k] * (1 - damp);
      bufsR[k][idxR[k]] = mid + (k % 2 === 0 ? inR * 0.25 : inL * 0.15) + lpR[k] * fb;
      idxR[k] = (idxR[k] + 1) % delaysR[k];
    }

    const wetL = (o0 - o1 + o2 - o3) * 0.36;
    const wetR = (r0 + r1 - r2 - r3) * 0.36;
    L[i] = inL * dry + wetL * wet;
    R[i] = inR * dry + wetR * wet;
  }
}

/**
 * Make a stereo buffer seamlessly loopable via equal-power circular crossfade.
 * Wraps the final `fadeSec` tail over the beginning so start/end match continuously.
 */
export function makeSeamlessLoop(L: Float32Array, R: Float32Array, sr: number, fadeSec = 0.35): void {
  const n = L.length;
  const fade = Math.min(Math.floor(n * 0.3), Math.max(64, Math.floor(fadeSec * sr)));
  if (fade <= 0 || n < fade * 2 + 8) return;
  const startTail = n - fade;
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    const gHead = Math.sin(t * Math.PI * 0.5);
    const gTail = Math.cos(t * Math.PI * 0.5);
    L[i] = L[i] * gHead + L[startTail + i] * gTail;
    R[i] = R[i] * gHead + R[startTail + i] * gTail;
  }
  // Taper the tail itself into the crossfaded head seamlessly
  const bodyLen = n - fade;
  const outL = L.slice(0, bodyLen);
  const outR = R.slice(0, bodyLen);
  // Resample-stretch back to original length `n` only if exact duration must hold, or tile smoothly:
  for (let i = 0; i < n; i++) {
    const pos = (i * bodyLen) / n;
    const i0 = Math.floor(pos) % bodyLen;
    const i1 = (i0 + 1) % bodyLen;
    const frac = pos - Math.floor(pos);
    L[i] = outL[i0] + (outL[i1] - outL[i0]) * frac;
    R[i] = outR[i0] + (outR[i1] - outR[i0]) * frac;
  }
}

/** Measure stereo loudness stats (peak dBFS, RMS dBFS, K-weighted approx LUFS). */
export function measureStereoStats(L: Float32Array, R: Float32Array, sr: number): {
  peakDb: number;
  rmsDb: number;
  estimatedLufs: number;
} {
  const n = L.length;
  if (n === 0) return { peakDb: -120, rmsDb: -120, estimatedLufs: -70 };
  const kShelfL = new Biquad();
  const kShelfR = new Biquad();
  const kHpL = new Biquad();
  const kHpR = new Biquad();
  kShelfL.set('highshelf', 1681, 0.707, sr, 4.0);
  kShelfR.set('highshelf', 1681, 0.707, sr, 4.0);
  kHpL.set('hp', 38, 0.5, sr);
  kHpR.set('hp', 38, 0.5, sr);

  let peak = 0;
  let sqSum = 0;
  let kSum = 0;
  for (let i = 0; i < n; i++) {
    const l = L[i];
    const r = R[i];
    const a = Math.max(Math.abs(l), Math.abs(r));
    if (a > peak) peak = a;
    sqSum += l * l + r * r;
    const kl = kHpL.process(kShelfL.process(l));
    const kr = kHpR.process(kShelfR.process(r));
    kSum += kl * kl + kr * kr;
  }
  const rms = Math.sqrt(sqSum / (2 * n));
  const meanK = kSum / Math.max(1, n);
  const estimatedLufs = meanK > 1e-12 ? -0.691 + 10 * Math.log10(meanK) : -70;
  return {
    peakDb: Math.round(linToDb(peak) * 100) / 100,
    rmsDb: Math.round(linToDb(rms) * 100) / 100,
    estimatedLufs: Math.round(estimatedLufs * 100) / 100,
  };
}

/** Encode stereo (or mono) Float32 channels into 16-bit or 24-bit PCM RIFF/WAVE bytes. */
export function encodeWavBytes(
  channels: Float32Array[],
  sampleRate: number,
  bitDepth: 16 | 24 = 24,
): Uint8Array {
  const numCh = Math.max(1, Math.min(2, channels.length));
  const frames = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth === 24 ? 3 : 2;
  const blockAlign = numCh * bytesPerSample;
  const dataBytes = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numCh, true);
  view.setUint32(24, Math.round(sampleRate), true);
  view.setUint32(28, Math.round(sampleRate) * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  str(36, 'data');
  view.setUint32(40, dataBytes, true);

  let off = 44;
  if (bitDepth === 16) {
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = clamp(channels[c][i] || 0, -1, 1);
        view.setInt16(off, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
        off += 2;
      }
    }
  } else {
    for (let i = 0; i < frames; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = clamp(channels[c][i] || 0, -1, 1);
        const v = Math.round(s * 0x7fffff);
        bytes[off] = v & 0xff;
        bytes[off + 1] = (v >> 8) & 0xff;
        bytes[off + 2] = (v >> 16) & 0xff;
        off += 3;
      }
    }
  }
  return bytes;
}

/** Downsample a waveform into normalized peaks (0..1) for UI rendering. */
export function computeWaveformPeaks(channels: Float32Array[], bars = 120): number[] {
  const L = channels[0];
  const R = channels[1] ?? L;
  if (!L || L.length === 0) return Array(bars).fill(0);
  const out: number[] = new Array(bars);
  const step = Math.max(1, Math.floor(L.length / bars));
  for (let b = 0; b < bars; b++) {
    const start = b * step;
    const end = Math.min(L.length, start + step);
    let pk = 0;
    for (let i = start; i < end; i++) {
      const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (a > pk) pk = a;
    }
    out[b] = Math.round(Math.min(1, pk) * 1000) / 1000;
  }
  return out;
}

/** Fast deterministic FNV-1a checksum of PCM audio for render receipts. */
export function checksumAudio(channels: Float32Array[]): string {
  let h = 2166136261 >>> 0;
  const L = channels[0];
  if (!L) return '00000000';
  const step = Math.max(1, Math.floor(L.length / 2048));
  for (let i = 0; i < L.length; i += step) {
    const q = Math.round(clamp(L[i], -1, 1) * 32767) & 0xffff;
    h ^= q;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

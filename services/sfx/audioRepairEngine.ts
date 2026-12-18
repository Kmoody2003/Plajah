/**
 * services/sfx/audioRepairEngine.ts — Single-Clip Audio Editing, Spectral Spot Healing &
 * Professional Audio Repair DSP Engine for Plajah Sound Studio.
 *
 * Surfaces and extends Plajah's native repair & clip DSP modules:
 *   - `services/audio/spectralDenoise.ts` (75%-overlap Hann STFT Spectral Subtraction + Wiener filter)
 *   - 2D STFT Spectral Spot Healing Brush (time-frequency region inpainting)
 *   - Auto De-Click / De-Pop (2nd-order transient spike detection + smooth sample interpolation)
 *   - De-Clip Peak Restoration (flat-top saturation detector + parabolic peak reconstruction)
 *   - Multi-Harmonic De-Hum (50/60 Hz × harmonics 1..6) + Subsonic Rumble HPF
 *   - De-Reverb (transient-preserving adaptive late-tail attenuation)
 *   - Split-Band De-Ess (4.5–9.5 kHz dynamic sibilance control)
 *   - 5-Band Parametric EQ (80 · 250 · 1k · 4k · 12k Hz)
 *   - Audition-style Basic & Advanced Single-Clip Edits (Trim/Crop, Cut, Silence, S-Curve Fades,
 *     Reverse, DC Offset Removal, Gain, -14 LUFS / -1 dBTP Normalize, WSOLA Time-Stretch & Pitch).
 *
 * Pure TypeScript — zero browser globals required; runs in Node tests, Web Workers, and browsers.
 */

import { denoiseChannel, estimateNoiseSpectrum } from '../audio/spectralDenoise';
import { Biquad, TWO_PI, clamp, dbToLin, measureStereoStats, softClip } from './dspCore';

export type StereoChannels = [Float32Array, Float32Array];

export interface SpectrogramData {
  frames: number;
  bins: number;
  sampleRate: number;
  durationSec: number;
  minDb: number;
  maxDb: number;
  /** Row-major `[frame * bins + bin]` magnitude in dBFS. */
  magnitudesDb: Float32Array;
}

export interface SpectralHealRegion {
  id: string;
  startSec: number;
  endSec: number;
  lowHz: number;
  highHz: number;
  /** Blend strength 0..1 (default 1.0). */
  strength?: number;
}

export interface NoisePrint {
  spectrum: Float32Array;
  fftSize: number;
  sampleRate: number;
  startSec: number;
  endSec: number;
}

export interface Eq5BandSettings {
  low80Db: number;
  lowMid250Db: number;
  mid1kDb: number;
  highMid4kDb: number;
  air12kDb: number;
}

export interface AudioRepairRackSettings {
  denoiseEnabled: boolean;
  denoiseReductionDb: number;
  noisePrint: NoisePrint | null;
  deClickEnabled: boolean;
  /** 0..1 sensitivity */
  deClickSensitivity: number;
  deClipEnabled: boolean;
  /** Clipping ceiling detection threshold (default 0.94) */
  deClipThreshold: number;
  deHumEnabled: boolean;
  humFreqHz: 50 | 60;
  /** 0..1 amount */
  humAmount: number;
  /** 0 = off, else 20..140 Hz subsonic HPF */
  rumbleHpfHz: number;
  deReverbEnabled: boolean;
  /** 0..1 amount */
  deReverbAmount: number;
  deEssEnabled: boolean;
  /** 0..1 amount */
  deEssAmount: number;
  eqEnabled: boolean;
  eq: Eq5BandSettings;
  spotHealRegions: SpectralHealRegion[];
}

export interface RepairPipelineResult {
  channels: StereoChannels;
  clicksRepaired: number;
  clippedSamplesRestored: number;
  spotRegionsHealed: number;
  lufs: number;
  peakDb: number;
}

export function createDefaultRepairSettings(): AudioRepairRackSettings {
  return {
    denoiseEnabled: false,
    denoiseReductionDb: 14,
    noisePrint: null,
    deClickEnabled: false,
    deClickSensitivity: 0.55,
    deClipEnabled: false,
    deClipThreshold: 0.94,
    deHumEnabled: false,
    humFreqHz: 60,
    humAmount: 0.8,
    rumbleHpfHz: 40,
    deReverbEnabled: false,
    deReverbAmount: 0.45,
    deEssEnabled: false,
    deEssAmount: 0.45,
    eqEnabled: false,
    eq: { low80Db: 0, lowMid250Db: 0, mid1kDb: 0, highMid4kDb: 0, air12kDb: 0 },
    spotHealRegions: [],
  };
}

export function cloneStereo(ch: StereoChannels): StereoChannels {
  return [new Float32Array(ch[0]), new Float32Array(ch[1])];
}

// ── Internal Radix-2 FFT ─────────────────────────────────────────────────────

function fftInPlace(re: Float32Array, im: Float32Array, inverse: boolean): void {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n - 1; i++) {
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
    let k = n >> 1;
    while (k <= j) { j -= k; k >>= 1; }
    j += k;
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * TWO_PI) / len;
    const wrStep = Math.cos(ang);
    const wiStep = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wr = 1, wi = 0;
      for (let k = 0; k < half; k++) {
        const uR = re[i + k], uI = im[i + k];
        const vR = re[i + k + half] * wr - im[i + k + half] * wi;
        const vI = re[i + k + half] * wi + im[i + k + half] * wr;
        re[i + k] = uR + vR;
        im[i + k] = uI + vI;
        re[i + k + half] = uR - vR;
        im[i + k + half] = uI - vI;
        const nWr = wr * wrStep - wi * wiStep;
        wi = wr * wiStep + wi * wrStep;
        wr = nWr;
      }
    }
  }
  if (inverse) {
    const inv = 1 / n;
    for (let i = 0; i < n; i++) { re[i] *= inv; im[i] *= inv; }
  }
}

function hannWindow(size: number): Float32Array {
  const w = new Float32Array(size);
  for (let i = 0; i < size; i++) w[i] = 0.5 * (1 - Math.cos((TWO_PI * i) / size));
  return w;
}

// ── 1. Spectrogram Matrix Computation ────────────────────────────────────────

export function computeSpectrogram(
  channels: StereoChannels,
  sampleRate: number,
  opts: { fftSize?: number; maxFrames?: number } = {},
): SpectrogramData {
  const fftSize = opts.fftSize ?? 1024;
  const maxFrames = opts.maxFrames ?? 280;
  const n = Math.min(channels[0].length, channels[1].length);
  const bins = (fftSize >> 1) + 1;
  const frames = Math.max(1, Math.min(maxFrames, Math.ceil(n / (fftSize >> 2))));
  const hop = frames > 1 ? Math.max(1, Math.floor(Math.max(1, n - fftSize) / (frames - 1))) : 1;

  const win = hannWindow(fftSize);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const magnitudesDb = new Float32Array(frames * bins);
  const minDb = -96;
  const maxDb = 0;
  const invScale = 2 / fftSize;

  for (let f = 0; f < frames; f++) {
    const start = Math.min(Math.max(0, n - fftSize), f * hop);
    for (let i = 0; i < fftSize; i++) {
      const idx = start + i;
      const mono = idx < n ? 0.5 * (channels[0][idx] + channels[1][idx]) : 0;
      re[i] = mono * win[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    const rowOff = f * bins;
    for (let b = 0; b < bins; b++) {
      const mag = Math.hypot(re[b], im[b]) * invScale;
      const db = 20 * Math.log10(Math.max(1e-5, mag));
      magnitudesDb[rowOff + b] = clamp(db, minDb, maxDb);
    }
  }

  return {
    frames,
    bins,
    sampleRate,
    durationSec: n / sampleRate,
    minDb,
    maxDb,
    magnitudesDb,
  };
}

// ── 2. Spectral Spot Healing Brush (2D Time-Frequency STFT Inpainting) ───────

function spotHealMono(
  samples: Float32Array,
  sampleRate: number,
  regions: SpectralHealRegion[],
  fftSize = 1024,
): Float32Array {
  if (regions.length === 0 || samples.length < fftSize) return new Float32Array(samples);
  const hop = fftSize >> 2;
  const bins = (fftSize >> 1) + 1;
  const win = hannWindow(fftSize);
  const frameStarts: number[] = [];
  for (let pos = 0; pos < samples.length; pos += hop) frameStarts.push(pos);
  const numFrames = frameStarts.length;

  // Forward STFT: store magnitude & phase per frame/bin
  const mags = new Float32Array(numFrames * bins);
  const phases = new Float32Array(numFrames * bins);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  for (let f = 0; f < numFrames; f++) {
    const pos = frameStarts[f];
    for (let i = 0; i < fftSize; i++) {
      const idx = pos + i;
      re[i] = (idx < samples.length ? samples[idx] : 0) * win[i];
      im[i] = 0;
    }
    fftInPlace(re, im, false);
    const off = f * bins;
    for (let b = 0; b < bins; b++) {
      mags[off + b] = Math.hypot(re[b], im[b]);
      phases[off + b] = Math.atan2(im[b], re[b]);
    }
  }

  const binHz = sampleRate / fftSize;

  // Inpaint each painted time-frequency box by blending surrounding clean frames & bins
  for (const reg of regions) {
    const strength = clamp(reg.strength ?? 1.0, 0, 1);
    if (strength <= 0) continue;
    const f0 = clamp(Math.floor((reg.startSec * sampleRate) / hop), 0, numFrames - 1);
    const f1 = clamp(Math.ceil((reg.endSec * sampleRate) / hop), f0, numFrames - 1);
    const b0 = clamp(Math.floor(Math.min(reg.lowHz, reg.highHz) / binHz), 1, bins - 2);
    const b1 = clamp(Math.ceil(Math.max(reg.lowHz, reg.highHz) / binHz), b0, bins - 2);

    const leftRefF = Math.max(0, f0 - 2);
    const rightRefF = Math.min(numFrames - 1, f1 + 2);
    const lowRefB = Math.max(1, b0 - 2);
    const highRefB = Math.min(bins - 2, b1 + 2);

    for (let f = f0; f <= f1; f++) {
      const uT = f1 === f0 ? 0.5 : (f - f0) / (f1 - f0);
      const tFeather = Math.sin(clamp(uT, 0, 1) * Math.PI);
      for (let b = b0; b <= b1; b++) {
        const uF = b1 === b0 ? 0.5 : (b - b0) / (b1 - b0);
        const fFeather = Math.sin(clamp(uF, 0, 1) * Math.PI);
        const mask = clamp((0.45 + 0.55 * Math.sqrt(Math.max(0.05, tFeather * fFeather))) * strength, 0, 1);

        // Temporal neighbor interpolation + frequency neighbor interpolation
        const magTime = mags[leftRefF * bins + b] * (1 - uT) + mags[rightRefF * bins + b] * uT;
        const magFreq = mags[f * bins + lowRefB] * (1 - uF) + mags[f * bins + highRefB] * uF;
        // Take geometric/min-biased estimate so prominent glitch spikes vanish completely
        const cleanEst = Math.min(magTime, magFreq) * 0.65 + 0.5 * (magTime + magFreq) * 0.35;

        const idx = f * bins + b;
        mags[idx] = mags[idx] * (1 - mask) + cleanEst * mask;
      }
    }
  }

  // Inverse STFT overlap-add
  const out = new Float32Array(samples.length);
  const norm = new Float32Array(samples.length);
  for (let f = 0; f < numFrames; f++) {
    const off = f * bins;
    for (let b = 0; b < bins; b++) {
      const m = mags[off + b];
      const p = phases[off + b];
      const r = m * Math.cos(p);
      const ii = m * Math.sin(p);
      re[b] = r;
      im[b] = ii;
      if (b > 0 && b < bins - 1) {
        re[fftSize - b] = r;
        im[fftSize - b] = -ii;
      }
    }
    fftInPlace(re, im, true);
    const pos = frameStarts[f];
    for (let i = 0; i < fftSize && pos + i < samples.length; i++) {
      const w = win[i];
      out[pos + i] += re[i] * w;
      norm[pos + i] += w * w;
    }
  }

  for (let i = 0; i < out.length; i++) {
    out[i] = norm[i] > 1e-6 ? out[i] / norm[i] : samples[i];
  }
  return out;
}

export function applySpectralSpotHeal(
  channels: StereoChannels,
  sampleRate: number,
  regions: SpectralHealRegion[],
): StereoChannels {
  if (regions.length === 0) return cloneStereo(channels);
  return [
    spotHealMono(channels[0], sampleRate, regions),
    spotHealMono(channels[1], sampleRate, regions),
  ];
}

// ── 3. Capture Noise Print + Spectral Denoise (wires spectralDenoise.ts) ────

export function captureNoisePrintFromRange(
  channels: StereoChannels,
  sampleRate: number,
  startSec: number,
  endSec: number,
  fftSize = 2048,
): NoisePrint {
  const n = Math.min(channels[0].length, channels[1].length);
  const s0 = clamp(Math.floor(Math.min(startSec, endSec) * sampleRate), 0, Math.max(0, n - 1));
  const s1 = clamp(Math.ceil(Math.max(startSec, endSec) * sampleRate), s0 + 1, n);
  const len = Math.max(fftSize, s1 - s0);
  const mono = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const idx = s0 + (i % Math.max(1, s1 - s0));
    mono[i] = 0.5 * (channels[0][idx] + channels[1][idx]);
  }
  const spectrum = estimateNoiseSpectrum(mono, sampleRate, len / sampleRate, fftSize);
  return {
    spectrum,
    fftSize,
    sampleRate,
    startSec: s0 / sampleRate,
    endSec: s1 / sampleRate,
  };
}

export function applySpectralDenoise(
  channels: StereoChannels,
  sampleRate: number,
  reductionDb: number,
  noisePrint?: NoisePrint | null,
): StereoChannels {
  if (reductionDb <= 0.1) return cloneStereo(channels);
  const opts = {
    reductionDb: clamp(reductionDb, 0, 36),
    fftSize: noisePrint?.fftSize ?? 2048,
    noiseProfile: noisePrint?.spectrum,
  };
  return [
    denoiseChannel(channels[0], sampleRate, opts),
    denoiseChannel(channels[1], sampleRate, opts),
  ];
}

// ── 4. Auto De-Click / De-Pop ────────────────────────────────────────────────

function deClickMono(samples: Float32Array, sensitivity: number): { out: Float32Array; count: number } {
  const out = new Float32Array(samples);
  const n = out.length;
  if (n < 16) return { out, count: 0 };

  // 2nd-order finite difference highlights sudden impulse clicks while ignoring smooth tones
  const diff = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) {
    diff[i] = Math.abs(out[i] - 0.5 * (out[i - 1] + out[i + 1]));
  }

  // Sliding local average of |diff|
  const winRadius = 24;
  const threshMult = 8.5 - clamp(sensitivity, 0, 1) * 5.2; // 8.5 down to 3.3
  const minAbsSpike = 0.045 * (1.2 - clamp(sensitivity, 0, 1) * 0.75);
  let count = 0;

  let i = winRadius;
  while (i < n - winRadius) {
    let localSum = 0;
    for (let k = i - winRadius; k <= i + winRadius; k++) {
      if (Math.abs(k - i) > 2) localSum += diff[k];
    }
    const localAvg = localSum / (winRadius * 2 - 4);
    if (diff[i] > Math.max(minAbsSpike, localAvg * threshMult)) {
      // Group contiguous spike samples (up to 14 samples wide) and smoothly interpolate across them
      let end = i;
      while (end < Math.min(n - 3, i + 14) && diff[end] > Math.max(minAbsSpike * 0.5, localAvg * threshMult * 0.6)) {
        end++;
      }
      const leftIdx = Math.max(0, i - 2);
      const rightIdx = Math.min(n - 1, end + 2);
      const y0 = out[leftIdx];
      const y1 = out[rightIdx];
      const span = Math.max(1, rightIdx - leftIdx);
      for (let p = leftIdx + 1; p < rightIdx; p++) {
        const u = (p - leftIdx) / span;
        // Smoothstep interpolation avoids sharp corners
        const s = u * u * (3 - 2 * u);
        out[p] = y0 * (1 - s) + y1 * s;
      }
      count++;
      i = rightIdx + 1;
    } else {
      i++;
    }
  }
  return { out, count };
}

export function applyDeClick(
  channels: StereoChannels,
  sensitivity: number,
): { channels: StereoChannels; clicksRepaired: number } {
  const l = deClickMono(channels[0], sensitivity);
  const r = deClickMono(channels[1], sensitivity);
  return { channels: [l.out, r.out], clicksRepaired: l.count + r.count };
}

// ── 5. De-Clip Peak Restoration ──────────────────────────────────────────────

function deClipMono(samples: Float32Array, threshold: number): { out: Float32Array; restored: number } {
  const out = new Float32Array(samples);
  const n = out.length;
  const thr = clamp(threshold, 0.7, 0.999);
  let restored = 0;
  let maxPeak = 1.0;

  let i = 2;
  while (i < n - 2) {
    if (Math.abs(out[i]) >= thr) {
      const sign = out[i] >= 0 ? 1 : -1;
      let end = i;
      while (end < n - 2 && Math.abs(out[end]) >= thr && (out[end] >= 0 ? 1 : -1) === sign) {
        end++;
      }
      const runLen = end - i;
      if (runLen >= 2 && runLen <= 128) {
        // Estimate entry & exit slopes and reconstruct a smooth cubic Hermite arch over the flat top
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(n - 1, end);
        const y0 = out[i0];
        const y1 = out[i1];
        const m0 = out[i0] - out[Math.max(0, i0 - 1)];
        const m1 = out[Math.min(n - 1, i1 + 1)] - out[i1];
        const slopeBoost = clamp((Math.abs(m0) + Math.abs(m1)) * 0.5 * runLen * 0.42, 0.04, 0.48);
        const span = Math.max(1, i1 - i0);
        for (let p = i0 + 1; p < i1; p++) {
          const u = (p - i0) / span;
          const arch = Math.sin(u * Math.PI) * slopeBoost * sign;
          const val = y0 * (1 - u) + y1 * u + arch;
          out[p] = val;
          if (Math.abs(val) > maxPeak) maxPeak = Math.abs(val);
        }
        restored += runLen;
      }
      i = end + 1;
    } else {
      i++;
    }
  }

  // Re-gain smoothly to safe headroom so restored peaks never re-clip at 0 dBFS
  if (maxPeak > 0.96) {
    const scale = 0.94 / maxPeak;
    for (let k = 0; k < n; k++) out[k] *= scale;
  }
  return { out, restored };
}

export function applyDeClip(
  channels: StereoChannels,
  threshold = 0.94,
): { channels: StereoChannels; clippedSamplesRestored: number } {
  const l = deClipMono(channels[0], threshold);
  const r = deClipMono(channels[1], threshold);
  return { channels: [l.out, r.out], clippedSamplesRestored: l.restored + r.restored };
}

// ── 6. Multi-Harmonic De-Hum (50/60 Hz × 1..6) + Rumble HPF ──────────────────

export function applyDeHumAndRumble(
  channels: StereoChannels,
  sampleRate: number,
  humFreqHz: 50 | 60,
  humAmount: number,
  rumbleHpfHz: number,
): StereoChannels {
  const out = cloneStereo(channels);
  const amt = clamp(humAmount, 0, 1);

  for (let c = 0; c < 2; c++) {
    const buf = out[c];
    if (rumbleHpfHz >= 18) {
      const hpf = new Biquad();
      hpf.set('hp', clamp(rumbleHpfHz, 18, 180), 0.707, sampleRate);
      for (let i = 0; i < buf.length; i++) buf[i] = hpf.process(buf[i]);
    }
    if (amt > 0.01) {
      const harmonics = [1, 2, 3, 4, 5, 6];
      const filters = harmonics.map((h) => {
        const f = new Biquad();
        f.set('notch', humFreqHz * h, 18 + h * 3, sampleRate);
        return f;
      });
      for (let i = 0; i < buf.length; i++) {
        let wet = buf[i];
        for (let f = 0; f < filters.length; f++) wet = filters[f].process(wet);
        buf[i] = buf[i] * (1 - amt) + wet * amt;
      }
    }
  }
  return out;
}

// ── 7. Adaptive De-Reverb ────────────────────────────────────────────────────

export function applyDeReverb(
  channels: StereoChannels,
  sampleRate: number,
  amount: number,
): StereoChannels {
  const amt = clamp(amount, 0, 1);
  if (amt <= 0.01) return cloneStereo(channels);
  const out = cloneStereo(channels);
  const n = Math.min(out[0].length, out[1].length);

  // Fast envelope tracks direct transients; slow envelope tracks diffuse room tail
  const aFast = Math.exp(-1 / (0.008 * sampleRate));
  const aSlow = Math.exp(-1 / (0.14 * sampleRate));
  let fastEnv = 0;
  let slowEnv = 0;
  let gainSmooth = 1;

  for (let i = 0; i < n; i++) {
    const mag = 0.5 * (Math.abs(out[0][i]) + Math.abs(out[1][i]));
    fastEnv = Math.max(mag, fastEnv * aFast + mag * (1 - aFast));
    slowEnv = slowEnv * aSlow + mag * (1 - aSlow);
    const ratio = fastEnv / (slowEnv + 1e-5);
    // When fast <= slow (decaying reverb tail), gently push down; when fast > slow (direct hit), keep unity
    const targetGain = ratio >= 1.15 ? 1.0 : clamp(1 - amt * 0.78 * (1 - clamp(ratio / 1.15, 0, 1)), 0.16, 1.0);
    gainSmooth = gainSmooth * 0.992 + targetGain * 0.008;
    out[0][i] *= gainSmooth;
    out[1][i] *= gainSmooth;
  }
  return out;
}

// ── 8. Split-Band De-Ess (4.5 – 9.5 kHz) ─────────────────────────────────────

export function applyDeEss(
  channels: StereoChannels,
  sampleRate: number,
  amount: number,
): StereoChannels {
  const amt = clamp(amount, 0, 1);
  if (amt <= 0.01) return cloneStereo(channels);
  const out = cloneStereo(channels);
  const n = Math.min(out[0].length, out[1].length);

  const detL = new Biquad();
  const detR = new Biquad();
  detL.set('bp', 6800, 1.4, sampleRate);
  detR.set('bp', 6800, 1.4, sampleRate);

  const aAtk = Math.exp(-1 / (0.0015 * sampleRate));
  const aRel = Math.exp(-1 / (0.045 * sampleRate));
  let sibEnv = 0;
  const thresh = 0.14 - amt * 0.095;

  for (let i = 0; i < n; i++) {
    const sL = detL.process(out[0][i]);
    const sR = detR.process(out[1][i]);
    const sibMag = 0.5 * (Math.abs(sL) + Math.abs(sR));
    sibEnv = sibMag > sibEnv ? aAtk * sibEnv + (1 - aAtk) * sibMag : aRel * sibEnv + (1 - aRel) * sibMag;
    const excess = Math.max(0, sibEnv - thresh);
    const atten = excess > 0 ? clamp(1 - (excess / (sibEnv + 1e-5)) * amt * 0.85, 0.2, 1.0) : 1.0;
    // Subtract only the excess sibilant band (keeps rest of voice warm & clear)
    const cut = 1 - atten;
    out[0][i] -= sL * cut;
    out[1][i] -= sR * cut;
  }
  return out;
}

// ── 9. 5-Band Parametric EQ (80 · 250 · 1k · 4k · 12k Hz) ────────────────────

export function apply5BandEq(
  channels: StereoChannels,
  sampleRate: number,
  eq: Eq5BandSettings,
): StereoChannels {
  const out = cloneStereo(channels);
  const specs: Array<{ kind: 'lowshelf' | 'peak' | 'highshelf'; hz: number; q: number; db: number }> = [
    { kind: 'lowshelf', hz: 80, q: 0.7, db: eq.low80Db },
    { kind: 'peak', hz: 250, q: 1.0, db: eq.lowMid250Db },
    { kind: 'peak', hz: 1000, q: 1.0, db: eq.mid1kDb },
    { kind: 'peak', hz: 4000, q: 1.1, db: eq.highMid4kDb },
    { kind: 'highshelf', hz: 12000, q: 0.7, db: eq.air12kDb },
  ];

  for (let c = 0; c < 2; c++) {
    const buf = out[c];
    for (const s of specs) {
      if (Math.abs(s.db) < 0.05) continue;
      const bq = new Biquad();
      bq.set(s.kind, s.hz, s.q, sampleRate, clamp(s.db, -18, 18));
      for (let i = 0; i < buf.length; i++) buf[i] = bq.process(buf[i]);
    }
  }
  return out;
}

// ── 10. Single-Clip Basic & Advanced Editing Operations ──────────────────────

export function trimClip(
  channels: StereoChannels,
  sampleRate: number,
  startSec: number,
  endSec: number,
): StereoChannels {
  const n = Math.min(channels[0].length, channels[1].length);
  const s0 = clamp(Math.floor(Math.min(startSec, endSec) * sampleRate), 0, Math.max(0, n - 1));
  const s1 = clamp(Math.ceil(Math.max(startSec, endSec) * sampleRate), s0 + 1, n);
  return [channels[0].slice(s0, s1), channels[1].slice(s0, s1)];
}

export function cutRange(
  channels: StereoChannels,
  sampleRate: number,
  startSec: number,
  endSec: number,
): StereoChannels {
  const n = Math.min(channels[0].length, channels[1].length);
  const s0 = clamp(Math.floor(Math.min(startSec, endSec) * sampleRate), 0, n);
  const s1 = clamp(Math.ceil(Math.max(startSec, endSec) * sampleRate), s0, n);
  const outLen = Math.max(1, n - (s1 - s0));
  const outL = new Float32Array(outLen);
  const outR = new Float32Array(outLen);
  outL.set(channels[0].subarray(0, s0), 0);
  outR.set(channels[1].subarray(0, s0), 0);
  outL.set(channels[0].subarray(s1, n), s0);
  outR.set(channels[1].subarray(s1, n), s0);
  return [outL, outR];
}

export function silenceRange(
  channels: StereoChannels,
  sampleRate: number,
  startSec: number,
  endSec: number,
): StereoChannels {
  const out = cloneStereo(channels);
  const n = Math.min(out[0].length, out[1].length);
  const s0 = clamp(Math.floor(Math.min(startSec, endSec) * sampleRate), 0, n);
  const s1 = clamp(Math.ceil(Math.max(startSec, endSec) * sampleRate), s0, n);
  const xfade = Math.min(128, Math.floor((s1 - s0) / 4));
  for (let i = s0; i < s1; i++) {
    let g = 0;
    if (i < s0 + xfade) g = 1 - (i - s0) / Math.max(1, xfade);
    else if (i >= s1 - xfade) g = (i - (s1 - xfade)) / Math.max(1, xfade);
    out[0][i] *= g;
    out[1][i] *= g;
  }
  return out;
}

export function applySCurveFade(
  channels: StereoChannels,
  sampleRate: number,
  fadeInSec: number,
  fadeOutSec: number,
): StereoChannels {
  const out = cloneStereo(channels);
  const n = Math.min(out[0].length, out[1].length);
  const fIn = clamp(Math.round(fadeInSec * sampleRate), 0, n);
  const fOut = clamp(Math.round(fadeOutSec * sampleRate), 0, n);
  for (let i = 0; i < fIn; i++) {
    const u = i / Math.max(1, fIn);
    const g = 0.5 - 0.5 * Math.cos(u * Math.PI);
    out[0][i] *= g;
    out[1][i] *= g;
  }
  for (let i = 0; i < fOut; i++) {
    const u = i / Math.max(1, fOut);
    const g = 0.5 + 0.5 * Math.cos(u * Math.PI);
    const idx = n - fOut + i;
    out[0][idx] *= g;
    out[1][idx] *= g;
  }
  return out;
}

export function reverseClip(channels: StereoChannels): StereoChannels {
  const out = cloneStereo(channels);
  out[0].reverse();
  out[1].reverse();
  return out;
}

export function removeDcOffset(channels: StereoChannels): StereoChannels {
  const out = cloneStereo(channels);
  for (let c = 0; c < 2; c++) {
    const b = out[c];
    let mean = 0;
    for (let i = 0; i < b.length; i++) mean += b[i];
    mean /= Math.max(1, b.length);
    for (let i = 0; i < b.length; i++) b[i] -= mean;
  }
  return out;
}

export function applyClipGainDb(channels: StereoChannels, gainDb: number): StereoChannels {
  const out = cloneStereo(channels);
  const g = dbToLin(clamp(gainDb, -36, 24));
  for (let i = 0; i < out[0].length; i++) {
    out[0][i] *= g;
    out[1][i] *= g;
  }
  return out;
}

export function normalizeClipLufs(
  channels: StereoChannels,
  sampleRate: number,
  targetLufs = -14,
  truePeakCeilingDb = -1.0,
): StereoChannels {
  const out = cloneStereo(channels);
  const stats = measureStereoStats(out[0], out[1], sampleRate);
  if (stats.peakDb <= -80) return out;
  const g = dbToLin(clamp(targetLufs - stats.estimatedLufs, -24, 24));
  const ceil = dbToLin(truePeakCeilingDb);
  for (let i = 0; i < out[0].length; i++) {
    out[0][i] = Math.tanh(((out[0][i] * g) / ceil) * 1.15) * ceil;
    out[1][i] = Math.tanh(((out[1][i] * g) / ceil) * 1.15) * ceil;
  }
  return out;
}

/**
 * Overlap-add WSOLA-style time-stretch + pitch-shift processor usable cleanly in
 * Node tests and browsers (mirrors `services/melos/beats/audio/timeStretch.ts`).
 */
export function timeStretchAndPitchClip(
  channels: StereoChannels,
  sampleRate: number,
  tempoRatio: number,
  pitchSemitones: number,
): StereoChannels {
  const tRatio = clamp(tempoRatio, 0.5, 2.0);
  const pRatio = Math.pow(2, clamp(pitchSemitones, -12, 12) / 12);
  if (Math.abs(tRatio - 1) < 0.005 && Math.abs(pitchSemitones) < 0.05) {
    return cloneStereo(channels);
  }
  const srcLen = Math.min(channels[0].length, channels[1].length);
  const targetLen = Math.max(256, Math.round(srcLen / tRatio));
  const winLen = Math.min(1024, Math.max(128, Math.round(sampleRate * 0.03)));
  const hopOut = winLen >> 1;
  const outL = new Float32Array(targetLen);
  const outR = new Float32Array(targetLen);
  const norm = new Float32Array(targetLen);
  const win = hannWindow(winLen);

  for (let outPos = 0; outPos < targetLen; outPos += hopOut) {
    const srcCenter = (outPos / targetLen) * srcLen;
    for (let k = 0; k < winLen && outPos + k < targetLen; k++) {
      const readIdx = srcCenter + k * pRatio;
      const i0 = Math.floor(readIdx);
      const frac = readIdx - i0;
      if (i0 >= 0 && i0 < srcLen - 1) {
        const w = win[k];
        outL[outPos + k] += (channels[0][i0] * (1 - frac) + channels[0][i0 + 1] * frac) * w;
        outR[outPos + k] += (channels[1][i0] * (1 - frac) + channels[1][i0 + 1] * frac) * w;
        norm[outPos + k] += w;
      }
    }
  }
  for (let i = 0; i < targetLen; i++) {
    if (norm[i] > 1e-5) {
      outL[i] /= norm[i];
      outR[i] /= norm[i];
    }
  }
  return [outL, outR];
}

// ── 11. Full Non-Destructive Audio Repair Pipeline ───────────────────────────

export function runFullRepairPipeline(
  source: StereoChannels,
  sampleRate: number,
  settings: AudioRepairRackSettings,
): RepairPipelineResult {
  let cur = cloneStereo(source);
  let clicksRepaired = 0;
  let clippedSamplesRestored = 0;

  // Order matters acoustically: De-Clip → De-Click → De-Hum/Rumble → Spot Heal → Spectral Denoise → De-Reverb → De-Ess → 5-Band EQ
  if (settings.deClipEnabled) {
    const res = applyDeClip(cur, settings.deClipThreshold);
    cur = res.channels;
    clippedSamplesRestored = res.clippedSamplesRestored;
  }
  if (settings.deClickEnabled) {
    const res = applyDeClick(cur, settings.deClickSensitivity);
    cur = res.channels;
    clicksRepaired = res.clicksRepaired;
  }
  if (settings.deHumEnabled) {
    cur = applyDeHumAndRumble(cur, sampleRate, settings.humFreqHz, settings.humAmount, settings.rumbleHpfHz);
  }
  if (settings.spotHealRegions.length > 0) {
    cur = applySpectralSpotHeal(cur, sampleRate, settings.spotHealRegions);
  }
  if (settings.denoiseEnabled) {
    cur = applySpectralDenoise(cur, sampleRate, settings.denoiseReductionDb, settings.noisePrint);
  }
  if (settings.deReverbEnabled) {
    cur = applyDeReverb(cur, sampleRate, settings.deReverbAmount);
  }
  if (settings.deEssEnabled) {
    cur = applyDeEss(cur, sampleRate, settings.deEssAmount);
  }
  if (settings.eqEnabled) {
    cur = apply5BandEq(cur, sampleRate, settings.eq);
  }

  const stats = measureStereoStats(cur[0], cur[1], sampleRate);
  return {
    channels: cur,
    clicksRepaired,
    clippedSamplesRestored,
    spotRegionsHealed: settings.spotHealRegions.length,
    lufs: stats.estimatedLufs,
    peakDb: stats.peakDb,
  };
}

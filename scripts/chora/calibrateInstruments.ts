#!/usr/bin/env tsx
/**
 * Chora Acoustic Instrument Calibration & A/B Profiler
 *
 * Measures real/reference solo instrument WAV recordings (direct-sound gated to avoid baking
 * concert-hall reverb tails into dry physical models, capped at 16 kHz to avoid lossy AAC artifacts)
 * and compares them side-by-side against live renders from `plajah_audio.wasm` across ARCO, CORNU,
 * AULOS, and LYRA.
 *
 * Reusable as more folders/videos are added:
 *   node ./node_modules/tsx/dist/cli.mjs scripts/chora/calibrateInstruments.ts \
 *     --manifest <path/to/manifest.json> --out <path/to/report.json>
 */

import fs from 'node:fs';
import path from 'node:path';
import { AR, AU, CN, RV as ORCH_RV } from '../../services/melos/instruments/orchestra/params';
import { LY, LYRA_DEFAULTS, RV as LYRA_RV, modelIndex } from '../../services/melos/instruments/lyra/params';
import { ARCO_PRESETS, CORNU_PRESETS, AULOS_PRESETS, type OrchestraPreset } from '../../services/melos/instruments/orchestra/presets';
import { LYRA_PRESETS, type LyraPreset } from '../../services/melos/instruments/lyra/presets';

const SR = 48000;
const BLOCK = 128;
const FFT_N = 4096;
const HOP = 1024;
const BANDS: Array<[string, number, number]> = [
  ['low_80_250', 80, 250],
  ['chest_250_600', 250, 600],
  ['mid_600_1k5', 600, 1500],
  ['pres_1k5_3k5', 1500, 3500],
  ['bite_3k5_7k', 3500, 7000],
  ['air_7k_14k', 7000, 14000],
];

// ── Minimal PCM WAV Reader (16/24/32-bit PCM or 32-bit float) ────────────────────────────────────
function readWavMono(filePath: string): { samples: Float32Array; sampleRate: number } {
  const buf = fs.readFileSync(filePath);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`Not a RIFF/WAVE file: ${filePath}`);
  }
  let off = 12;
  let fmt = 1;
  let ch = 1;
  let sr = SR;
  let bits = 16;
  let dataOff = -1;
  let dataLen = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const sz = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      fmt = buf.readUInt16LE(off + 8);
      ch = buf.readUInt16LE(off + 10);
      sr = buf.readUInt32LE(off + 12);
      bits = buf.readUInt16LE(off + 22);
    } else if (id === 'data') {
      dataOff = off + 8;
      dataLen = Math.min(sz, buf.length - dataOff);
      break;
    }
    off += 8 + sz + (sz & 1);
  }
  if (dataOff < 0) throw new Error(`No data chunk in ${filePath}`);
  const bytesPerSample = bits / 8;
  const frameCount = Math.floor(dataLen / (bytesPerSample * ch));
  const out = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let c = 0; c < ch; c++) {
      const p = dataOff + (i * ch + c) * bytesPerSample;
      if (fmt === 3 && bits === 32) sum += buf.readFloatLE(p);
      else if (bits === 16) sum += buf.readInt16LE(p) / 32768;
      else if (bits === 24) {
        const v = buf[p]! | (buf[p + 1]! << 8) | (buf[p + 2]! << 16);
        sum += (v & 0x800000 ? v - 0x1000000 : v) / 8388608;
      } else if (bits === 32) sum += buf.readInt32LE(p) / 2147483648;
    }
    out[i] = sum / ch;
  }
  return { samples: out, sampleRate: sr };
}

// ── Radix-2 Cooley-Tukey FFT (precomputed Hann + twiddles) ───────────────────────────────────────
const HANN = new Float64Array(FFT_N);
for (let i = 0; i < FFT_N; i++) HANN[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_N - 1));
const HANN_NORM = HANN.reduce((a, b) => a + b, 0) / 2;

const BITREV = new Uint32Array(FFT_N);
const LOGN = Math.round(Math.log2(FFT_N));
for (let i = 0; i < FFT_N; i++) {
  let x = i;
  let y = 0;
  for (let b = 0; b < LOGN; b++) {
    y = (y << 1) | (x & 1);
    x >>= 1;
  }
  BITREV[i] = y;
}
const COS_T: Float64Array[] = [];
const SIN_T: Float64Array[] = [];
for (let len = 2; len <= FFT_N; len <<= 1) {
  const half = len >> 1;
  const c = new Float64Array(half);
  const s = new Float64Array(half);
  for (let k = 0; k < half; k++) {
    const a = (-2 * Math.PI * k) / len;
    c[k] = Math.cos(a);
    s[k] = Math.sin(a);
  }
  COS_T.push(c);
  SIN_T.push(s);
}

const fftRe = new Float64Array(FFT_N);
const fftIm = new Float64Array(FFT_N);
const fftMag = new Float64Array(FFT_N >> 1);

function computeMagSpectrum(x: Float32Array, offset: number): Float64Array {
  for (let i = 0; i < FFT_N; i++) {
    const s = offset + i < x.length ? x[offset + i]! : 0;
    const j = BITREV[i]!;
    fftRe[j] = s * HANN[i]!;
    fftIm[j] = 0;
  }
  let stage = 0;
  for (let len = 2; len <= FFT_N; len <<= 1) {
    const half = len >> 1;
    const ct = COS_T[stage]!;
    const st = SIN_T[stage]!;
    stage++;
    for (let i = 0; i < FFT_N; i += len) {
      for (let k = 0; k < half; k++) {
        const uRe = fftRe[i + k]!;
        const uIm = fftIm[i + k]!;
        const vRe = fftRe[i + k + half]! * ct[k]! - fftIm[i + k + half]! * st[k]!;
        const vIm = fftRe[i + k + half]! * st[k]! + fftIm[i + k + half]! * ct[k]!;
        fftRe[i + k] = uRe + vRe;
        fftIm[i + k] = uIm + vIm;
        fftRe[i + k + half] = uRe - vRe;
        fftIm[i + k + half] = uIm - vIm;
      }
    }
  }
  for (let k = 0; k < FFT_N >> 1; k++) {
    fftMag[k] = Math.hypot(fftRe[k]!, fftIm[k]!) / HANN_NORM;
  }
  return fftMag;
}

// ── Fast YIN Pitch Estimator (35 Hz .. 2800 Hz via 3x decimation / 16 kHz) ───────────────────────
const yinDiff = new Float64Array(640);
const yinCmnd = new Float64Array(640);

function estimatePitchYin(x: Float32Array, offset: number, sr: number, fMin = 35, fMax = 2100): { f0: number; conf: number } {
  const decim = fMax > 2200 ? 2 : 3;
  const effSr = sr / decim;
  const maxLag = Math.min(yinDiff.length - 2, Math.floor(effSr / fMin), Math.floor((x.length - offset) / (2 * decim)));
  const minLag = Math.max(3, Math.floor(effSr / fMax));
  const win = Math.min(Math.floor(2048 / decim), Math.floor((x.length - offset) / decim) - maxLag);
  if (win < 128 || maxLag <= minLag + 2) return { f0: 0, conf: 0 };

  let e = 0;
  for (let i = 0; i < win; i++) {
    const v = x[offset + i * decim]!;
    e += v * v;
  }
  if (Math.sqrt(e / win) < 0.005) return { f0: 0, conf: 0 };

  const stride = maxLag > 300 ? 2 : 1;
  yinDiff[0] = 0;
  let running = 0;
  for (let tau = 1; tau <= maxLag; tau++) {
    const tOff = tau * decim;
    let sum = 0;
    for (let i = 0; i < win; i += stride) {
      const idx = offset + i * decim;
      const d = x[idx]! - x[idx + tOff]!;
      sum += d * d;
    }
    yinDiff[tau] = sum;
    running += sum;
    yinCmnd[tau] = running > 1e-12 ? (sum * tau) / running : 1;
  }

  let bestTau = -1;
  const thresh = 0.16;
  for (let tau = minLag; tau < maxLag - 1; tau++) {
    if (yinCmnd[tau]! < thresh) {
      while (tau + 1 < maxLag - 1 && yinCmnd[tau + 1]! < yinCmnd[tau]!) tau++;
      bestTau = tau;
      break;
    }
  }
  if (bestTau < 0) {
    let minV = 1;
    for (let tau = minLag; tau < maxLag - 1; tau++) {
      if (yinCmnd[tau]! < minV) {
        minV = yinCmnd[tau]!;
        bestTau = tau;
      }
    }
    if (minV > 0.35 || bestTau < 0) return { f0: 0, conf: 0 };
  }

  const y0 = yinCmnd[bestTau - 1] ?? yinCmnd[bestTau]!;
  const y1 = yinCmnd[bestTau]!;
  const y2 = yinCmnd[bestTau + 1] ?? yinCmnd[bestTau]!;
  const denom = 2 * (y0 - 2 * y1 + y2);
  const shift = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (y0 - y2) / denom)) : 0;
  const tauRefined = bestTau + shift;
  return { f0: effSr / tauRefined, conf: Math.max(0, 1 - y1) };
}

// ── Per-Clip Acoustic Signature ──────────────────────────────────────────────────────────────────
export interface AcousticProfile {
  durationSec: number;
  peakDbfs: number;
  rmsDbfs: number;
  directFrames: number;
  medianF0Hz: number;
  medianMidi: number;
  p10Midi: number;
  p90Midi: number;
  centroidHz: number;
  rolloff85Hz: number;
  rolloff95Hz: number;
  spectralTiltDbOct: number;
  /** dB energy relative to total 80..14000 Hz energy. */
  bandsDb: Record<string, number>;
  /** Harmonics H1..H12 in dB relative to H1. */
  harmonicsDb: number[];
  oddMinusEvenDb: number;
  /** d(log2(centroidHz)) / d(frameDbfs) across pitched direct frames — captures brass/reed nonlinearity. */
  dynBrightnessSlope: number;
  /** Typical note attack rise time 10% -> 90% peak RMS (ms). */
  attackMs: number;
  /** Ratio of high-band (>2.5 kHz) energy during onset vs sustain (dB). */
  attackChiffDb: number;
  /** Median harmonic-to-residual-noise ratio (dB) measured between harmonics 2..8. */
  hnrDb: number;
  /** Estimated vibrato rate (Hz) and peak-to-peak depth (cents) on steady held notes. */
  vibratoRateHz: number;
  vibratoDepthCents: number;
  /** Simple tail decay rate indicator (dB/s in quietest declining segments; higher = drier). */
  decayRateDbPerSec: number;
}

function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length & 1 ? s[m]! : 0.5 * (s[m - 1]! + s[m]!);
}

function quantile(arr: number[], q: number): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const pos = Math.max(0, Math.min(s.length - 1, q * (s.length - 1)));
  const i = Math.floor(pos);
  const f = pos - i;
  return s[i]! * (1 - f) + (s[i + 1] ?? s[i]!) * f;
}

function db(v: number): number {
  return 20 * Math.log10(Math.max(1e-7, v));
}

function analyzeAudio(samples: Float32Array, sr: number, minF0 = 35, maxF0 = 2100): AcousticProfile {
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]!);
    if (a > peak) peak = a;
    sumSq += a * a;
  }
  const rmsAll = Math.sqrt(sumSq / Math.max(1, samples.length));

  // Fine RMS envelope (5 ms hop) for attack & decay detection
  const envHop = Math.round(sr * 0.005);
  const envWin = Math.round(sr * 0.01);
  const env: number[] = [];
  for (let i = 0; i + envWin <= samples.length; i += envHop) {
    let e = 0;
    for (let j = 0; j < envWin; j++) e += samples[i + j]! * samples[i + j]!;
    env.push(Math.sqrt(e / envWin));
  }
  const envPeak = Math.max(...env, 1e-6);
  const envFloor = quantile(env, 0.15);

  // Detect note onset attack times (10% -> 90% of local peak)
  const attackTimesMs: number[] = [];
  const onsetIndices: number[] = [];
  const thrHi = envPeak * 0.25;
  for (let i = 2; i < env.length - 12; i++) {
    if (env[i]! > thrHi && env[i]! > env[i - 1]! * 1.45 && env[i - 1]! < thrHi * 0.85) {
      let localMax = env[i]!;
      let peakIdx = i;
      for (let j = i + 1; j < Math.min(env.length, i + 45); j++) {
        if (env[j]! > localMax) {
          localMax = env[j]!;
          peakIdx = j;
        }
      }
      if (peakIdx > i) {
        const lo = localMax * 0.12;
        const hi = localMax * 0.88;
        let i10 = i;
        while (i10 > 0 && env[i10]! > lo) i10--;
        let i90 = i10;
        while (i90 < peakIdx && env[i90]! < hi) i90++;
        const ms = (i90 - i10) * 5;
        if (ms >= 2 && ms <= 260) {
          attackTimesMs.push(ms);
          onsetIndices.push(i10 * envHop);
        }
      }
      i = peakIdx + 10;
    }
  }
  if (!attackTimesMs.length && env.length > 6) {
    let i10 = env.findIndex((v) => v > envPeak * 0.12);
    let i90 = env.findIndex((v, idx) => idx >= i10 && v > envPeak * 0.88);
    if (i10 >= 0 && i90 > i10) {
      attackTimesMs.push(Math.min(400, (i90 - i10) * 5));
      onsetIndices.push(i10 * envHop);
    }
  }

  // Tail / decay slope estimation across falling frames
  const decaySlopes: number[] = [];
  for (let i = 4; i < env.length - 8; i++) {
    const db0 = db(env[i]!);
    const db1 = db(env[i + 6]!);
    const drop = db0 - db1;
    if (drop > 2.5 && db0 > db(envPeak) - 18 && db1 > db(envFloor) + 3) {
      decaySlopes.push(drop / (6 * 0.005));
    }
  }

  // Frame-by-frame spectral + pitch pass (direct-sound gate: top energy frames above peak - 20 dB)
  const f0s: number[] = [];
  const f0Time: Array<{ t: number; f0: number; rmsDb: number }> = [];
  const centroids: number[] = [];
  const r85s: number[] = [];
  const r95s: number[] = [];
  const tilts: number[] = [];
  const dynPts: Array<[number, number]> = [];
  const bandSums: Record<string, number[]> = {};
  for (const [b] of BANDS) bandSums[b] = [];
  const harmAccum: number[][] = Array.from({ length: 12 }, () => []);
  const hnrs: number[] = [];
  const oddEvenDiffs: number[] = [];

  const frameGateDb = db(envPeak) - 22;
  const binHz = sr / FFT_N;
  const kLo = Math.max(1, Math.floor(80 / binHz));
  const kHi = Math.min((FFT_N >> 1) - 1, Math.floor(14000 / binHz));

  for (let off = 0; off + FFT_N <= samples.length; off += HOP) {
    let e = 0;
    for (let i = 0; i < FFT_N; i++) e += samples[off + i]! * samples[off + i]!;
    const fRms = Math.sqrt(e / FFT_N);
    const fDb = db(fRms);
    if (fDb < frameGateDb) continue;

    const mag = computeMagSpectrum(samples, off);
    let totPow = 0;
    let cNum = 0;
    for (let k = kLo; k <= kHi; k++) {
      const p = mag[k]! * mag[k]!;
      totPow += p;
      cNum += p * k * binHz;
    }
    if (totPow < 1e-10) continue;
    const cent = cNum / totPow;
    centroids.push(cent);

    let acc = 0;
    let r85 = 14000;
    let r95 = 14000;
    for (let k = kLo; k <= kHi; k++) {
      acc += mag[k]! * mag[k]!;
      if (r85 === 14000 && acc >= totPow * 0.85) r85 = k * binHz;
      if (acc >= totPow * 0.95) {
        r95 = k * binHz;
        break;
      }
    }
    r85s.push(r85);
    r95s.push(r95);

    for (const [bName, bLo, bHi] of BANDS) {
      let bp = 0;
      const bk0 = Math.max(1, Math.floor(bLo / binHz));
      const bk1 = Math.min((FFT_N >> 1) - 1, Math.ceil(bHi / binHz));
      for (let k = bk0; k <= bk1; k++) bp += mag[k]! * mag[k]!;
      bandSums[bName]!.push(10 * Math.log10(Math.max(1e-12, bp / totPow)));
    }

    // Spectral tilt across 1/3-octave-ish log bins (200 Hz .. 8000 Hz)
    let sx = 0, sy = 0, sxx = 0, sxy = 0, nc = 0;
    for (let f = 200; f <= 8000; f *= 1.25) {
      const k0 = Math.max(1, Math.floor((f * 0.9) / binHz));
      const k1 = Math.min((FFT_N >> 1) - 1, Math.ceil((f * 1.1) / binHz));
      let bp = 0;
      for (let k = k0; k <= k1; k++) bp += mag[k]! * mag[k]!;
      const x = Math.log2(f);
      const y = 10 * Math.log10(Math.max(1e-12, bp / Math.max(1, k1 - k0 + 1)));
      sx += x; sy += y; sxx += x * x; sxy += x * y; nc++;
    }
    if (nc > 3) {
      const den = nc * sxx - sx * sx;
      if (Math.abs(den) > 1e-9) tilts.push((nc * sxy - sx * sy) / den);
    }

    const { f0, conf } = estimatePitchYin(samples, off, sr, minF0, maxF0);
    if (f0 > 0 && conf > 0.72) {
      f0s.push(f0);
      f0Time.push({ t: off / sr, f0, rmsDb: fDb });
      dynPts.push([fDb, Math.log2(Math.max(80, cent))]);

      // Harmonic peaks H1..H12 relative to H1
      const peakAtHarm = (h: number): number => {
        const targetK = (h * f0) / binHz;
        const rad = Math.max(2, Math.round(targetK * 0.04));
        const a = Math.max(1, Math.floor(targetK - rad));
        const b = Math.min((FFT_N >> 1) - 1, Math.ceil(targetK + rad));
        let pk = 0;
        for (let k = a; k <= b; k++) if (mag[k]! > pk) pk = mag[k]!;
        return pk;
      };
      const h1 = peakAtHarm(1);
      if (h1 > 1e-4) {
        let oddP = 0, evenP = 0;
        for (let h = 1; h <= 12; h++) {
          if (h * f0 > 14000) break;
          const hv = peakAtHarm(h);
          harmAccum[h - 1]!.push(db(hv / h1));
          if (h >= 2 && h <= 8) {
            if (h & 1) oddP += hv * hv;
            else evenP += hv * hv;
          }
        }
        if (oddP > 1e-12 && evenP > 1e-12) {
          oddEvenDiffs.push(10 * Math.log10(oddP / evenP));
        }
        // In-sustain HNR from inter-harmonic troughs (harmonics 2..7)
        let hPow = 0, nPow = 0, nt = 0;
        for (let h = 2; h <= 7; h++) {
          if ((h + 0.5) * f0 > 12000) break;
          const hv = peakAtHarm(h);
          hPow += hv * hv;
          const midK = Math.round(((h + 0.5) * f0) / binHz);
          const halfW = Math.max(1, Math.min(3, Math.floor((0.18 * f0) / binHz)));
          for (let k = Math.max(1, midK - halfW); k <= Math.min((FFT_N >> 1) - 1, midK + halfW); k++) {
            nPow += mag[k]! * mag[k]!;
            nt++;
          }
        }
        if (nt > 0 && nPow > 1e-14) {
          hnrs.push(Math.max(-10, Math.min(60, 10 * Math.log10(hPow / ((nPow / nt) * 6)))));
        }
      }
    }
  }

  // Dynamic brightness slope: d(log2 centroid) / d(dBFS)
  let dynSlope = 0;
  if (dynPts.length >= 6) {
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [x, y] of dynPts) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const den = dynPts.length * sxx - sx * sx;
    if (Math.abs(den) > 1e-6) dynSlope = Math.max(-0.2, Math.min(0.4, (dynPts.length * sxy - sx * sy) / den));
  }

  // Attack chiff ratio (first 35 ms high-band >2.5 kHz ratio vs steady median)
  let attackChiffDb = 0;
  if (onsetIndices.length) {
    const chiffRatios: number[] = [];
    for (const st of onsetIndices.slice(0, 6)) {
      if (st + FFT_N > samples.length) continue;
      const mag = computeMagSpectrum(samples, st);
      let loP = 0, hiP = 0;
      for (let k = kLo; k <= kHi; k++) {
        const f = k * binHz;
        const p = mag[k]! * mag[k]!;
        if (f < 2500) loP += p;
        else hiP += p;
      }
      if (loP > 1e-12) chiffRatios.push(10 * Math.log10(Math.max(1e-9, hiP / loP)));
    }
    const steadyRatios = bandSums['pres_1k5_3k5']!.map((v, idx) =>
      Math.max(-40, 10 * Math.log10(Math.pow(10, (bandSums['bite_3k5_7k']![idx] ?? -30) / 10) + Math.pow(10, (bandSums['air_7k_14k']![idx] ?? -40) / 10))),
    );
    if (chiffRatios.length && steadyRatios.length) {
      attackChiffDb = Math.max(-20, Math.min(30, median(chiffRatios) - median(steadyRatios)));
    }
  }

  // Vibrato rate & peak-to-peak cents across contiguous stable pitch segments (>= 0.45 s)
  const vibRates: number[] = [];
  const vibDepths: number[] = [];
  const dt = HOP / sr;
  let segStart = 0;
  for (let i = 1; i <= f0Time.length; i++) {
    const brk = i === f0Time.length
      || (f0Time[i]!.t - f0Time[i - 1]!.t > dt * 2.5)
      || (Math.abs(1200 * Math.log2(f0Time[i]!.f0 / f0Time[i - 1]!.f0)) > 110);
    if (brk) {
      const seg = f0Time.slice(segStart, i);
      segStart = i;
      if (seg.length >= Math.ceil(0.55 / dt)) {
        const fMed = median(seg.map((p) => p.f0));
        const cents = seg.map((p) => 1200 * Math.log2(p.f0 / fMed));
        // Remove linear drift
        const n = cents.length;
        let mx = (n - 1) / 2, my = cents.reduce((a, b) => a + b, 0) / n;
        let sxx = 0, sxy = 0;
        for (let k = 0; k < n; k++) { sxx += (k - mx) * (k - mx); sxy += (k - mx) * (cents[k]! - my); }
        const slope = sxx > 1e-6 ? sxy / sxx : 0;
        const det = cents.map((c, k) => c - (my + slope * (k - mx)));
        const rmsCents = Math.sqrt(det.reduce((a, b) => a + b * b, 0) / n);
        // Zero-crossing vibrato rate estimate between 3 and 9 Hz
        let zc = 0;
        for (let k = 1; k < n; k++) if ((det[k - 1]! <= 0 && det[k]! > 0) || (det[k - 1]! >= 0 && det[k]! < 0)) zc++;
        const estRate = (zc * 0.5) / (n * dt);
        if (estRate >= 2.8 && estRate <= 9.5 && rmsCents >= 3 && rmsCents <= 60) {
          vibRates.push(estRate);
          vibDepths.push(rmsCents * 2 * Math.SQRT2);
        }
      }
    }
  }

  const bandsDb: Record<string, number> = {};
  for (const [bName] of BANDS) bandsDb[bName] = Number(median(bandSums[bName]!).toFixed(2));
  const midis = f0s.map((f) => 69 + 12 * Math.log2(f / 440));

  return {
    durationSec: Number((samples.length / sr).toFixed(2)),
    peakDbfs: Number(db(peak).toFixed(2)),
    rmsDbfs: Number(db(rmsAll).toFixed(2)),
    directFrames: centroids.length,
    medianF0Hz: Number(median(f0s).toFixed(1)),
    medianMidi: Number(median(midis).toFixed(1)),
    p10Midi: Number(quantile(midis, 0.1).toFixed(1)),
    p90Midi: Number(quantile(midis, 0.9).toFixed(1)),
    centroidHz: Number(median(centroids).toFixed(0)),
    rolloff85Hz: Number(median(r85s).toFixed(0)),
    rolloff95Hz: Number(median(r95s).toFixed(0)),
    spectralTiltDbOct: Number(median(tilts).toFixed(2)),
    bandsDb,
    harmonicsDb: harmAccum.map((arr) => Number((arr.length ? median(arr) : -60).toFixed(2))),
    oddMinusEvenDb: Number(median(oddEvenDiffs).toFixed(2)),
    dynBrightnessSlope: Number(dynSlope.toFixed(4)),
    attackMs: Number(median(attackTimesMs).toFixed(1)),
    attackChiffDb: Number(attackChiffDb.toFixed(2)),
    hnrDb: Number(median(hnrs).toFixed(1)),
    vibratoRateHz: Number(median(vibRates).toFixed(2)),
    vibratoDepthCents: Number(median(vibDepths).toFixed(1)),
    decayRateDbPerSec: Number(median(decaySlopes).toFixed(1)),
  };
}

// ── WASM Instrument Renderer (real plajah_audio.wasm ABI v30) ────────────────────────────────────
async function bootWasm() {
  const wasmPath = path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm');
  const mod = await WebAssembly.compile(fs.readFileSync(wasmPath));
  const inst = new WebAssembly.Instance(mod, {});
  const x = inst.exports as Record<string, Function> & { memory: WebAssembly.Memory };
  const abi = x.pa_abi_version() as number;
  return { x, abi };
}

function renderWasmPhrase(
  wasm: { x: Record<string, Function> & { memory: WebAssembly.Memory } },
  params: Record<number, number>,
  notes: Array<{ midi: number; vel: number; startSec: number; durSec: number }>,
  totalSec: number,
): Float32Array {
  const { x } = wasm;
  const eng = x.pa_create(SR);
  try {
    // Enable engine params in sorted order so ENABLE triggers cleanly
    const entries = Object.entries(params).sort((a, b) => Number(a[0]) - Number(b[0]));
    for (const [id, val] of entries) x.pa_set_param(eng, Number(id), Number(val));
    const totalFrames = Math.ceil(totalSec * SR);
    const out = new Float32Array(totalFrames);
    const events = notes.map((n, idx) => ({
      on: Math.round(n.startSec * SR),
      off: Math.round((n.startSec + n.durSec) * SR),
      midi: Number(n.midi),
      voiceId: idx + 1,
      vel: n.vel,
      onDone: false,
      offDone: false,
    }));
    const ptrL = x.pa_out_ptr(eng, 0);
    const ptrR = x.pa_out_ptr(eng, 1);
    for (let f = 0; f < totalFrames; f += BLOCK) {
      for (const ev of events) {
        if (!ev.onDone && ev.on >= f && ev.on < f + BLOCK) {
          x.pa_note_on(eng, ev.midi, ev.vel, ev.voiceId, ev.on - f);
          ev.onDone = true;
        }
        if (!ev.offDone && ev.off >= f && ev.off < f + BLOCK) {
          if (typeof x.pa_note_off_offset === 'function') x.pa_note_off_offset(eng, ev.voiceId, ev.off - f);
          else x.pa_note_off(eng, ev.voiceId);
          ev.offDone = true;
        }
      }
      const n = Math.min(BLOCK, totalFrames - f);
      x.pa_render(eng, n);
      const l = new Float32Array(x.memory.buffer, ptrL, n);
      const r = new Float32Array(x.memory.buffer, ptrR, n);
      for (let i = 0; i < n; i++) out[f + i] = 0.5 * (l[i]! + r[i]!);
    }
    return out;
  } finally {
    x.pa_destroy(eng);
  }
}

// ── Mapping: Reference Instrument Key -> Chora Models/Presets ────────────────────────────────────
interface ModelTarget {
  label: string;
  family: 'arco' | 'cornu' | 'aulos' | 'lyra';
  presetId: string;
  baseParams: Record<number, number>;
  defaultMidi: number;
  minF0?: number;
  maxF0?: number;
}

function findOrch(arr: OrchestraPreset[], id: string): Record<number, number> {
  const p = arr.find((q) => q.id === id);
  if (!p) throw new Error(`Missing orchestra preset: ${id}`);
  return { ...p.params, [ORCH_RV.MIX]: 0 };
}
function findLyra(id: string): Record<number, number> {
  const p = LYRA_PRESETS.find((q) => q.id === id);
  if (!p) throw new Error(`Missing LYRA preset: ${id}`);
  return { ...p.params, [LYRA_RV.MIX]: 0 };
}

function buildTargets(): Record<string, ModelTarget[]> {
  return {
    alto_sax: [
      { label: 'AULOS alto_sax', family: 'aulos', presetId: 'aulos-alto-sax-soul', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-alto-sax-soul'), [AU.ENSEMBLE]: 0, [AU.SECTION]: 0 }, defaultMidi: 63 },
      { label: 'LYRA alto_sax', family: 'lyra', presetId: 'lyra-alto', baseParams: { ...findLyra('lyra-alto') }, defaultMidi: 63 },
    ],
    tenor_sax: [
      { label: 'AULOS tenor_sax', family: 'aulos', presetId: 'aulos-tenor-sax-noir', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-tenor-sax-noir'), [AU.ENSEMBLE]: 0, [AU.SECTION]: 0 }, defaultMidi: 55 },
      { label: 'LYRA tenor_sax', family: 'lyra', presetId: 'lyra-mark-vi-jazz-tenor', baseParams: { ...findLyra('lyra-mark-vi-jazz-tenor') }, defaultMidi: 55 },
    ],
    soprano_sax: [
      { label: 'AULOS soprano_sax', family: 'aulos', presetId: 'aulos-alto-sax-soul', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-alto-sax-soul'), [AU.INSTRUMENT]: 9, [AU.ENSEMBLE]: 0, [AU.SECTION]: 0 }, defaultMidi: 69 },
      { label: 'LYRA soprano_sax', family: 'lyra', presetId: 'lyra-alto', baseParams: { ...findLyra('lyra-alto'), [LY.VARIANT]: 3 }, defaultMidi: 69 },
    ],
    trumpet: [
      { label: 'CORNU trumpet_bb', family: 'cornu', presetId: 'cornu-concert-trumpet', baseParams: { [CN.ENABLE]: 1, ...findOrch(CORNU_PRESETS, 'cornu-concert-trumpet'), [CN.INSTRUMENT]: 0 }, defaultMidi: 67 },
      { label: 'LYRA trumpet_phys', family: 'lyra', presetId: 'lyra-trumpet-open', baseParams: { ...findLyra('lyra-trumpet-open'), [LY.PHYS]: 1 }, defaultMidi: 67 },
    ],
    trombone: [
      { label: 'CORNU trombone', family: 'cornu', presetId: 'cornu-trap-brass-hits', baseParams: { [CN.ENABLE]: 1, ...findOrch(CORNU_PRESETS, 'cornu-trap-brass-hits'), [CN.INSTRUMENT]: 6, [CN.ENSEMBLE]: 0, [CN.SECTION]: 0, [CN.ARTIC]: 0 }, defaultMidi: 50 },
      { label: 'LYRA trombone_phys', family: 'lyra', presetId: 'lyra-trombone', baseParams: { ...findLyra('lyra-trombone'), [LY.PHYS]: 1 }, defaultMidi: 50 },
    ],
    tuba: [
      { label: 'CORNU tuba', family: 'cornu', presetId: 'cornu-tuba-orchestral', baseParams: { [CN.ENABLE]: 1, ...findOrch(CORNU_PRESETS, 'cornu-tuba-orchestral') }, defaultMidi: 36, minF0: 30, maxF0: 400 },
      { label: 'LYRA tuba_phys', family: 'lyra', presetId: 'lyra-tuba', baseParams: { ...findLyra('lyra-tuba'), [LY.PHYS]: 1 }, defaultMidi: 36, minF0: 30, maxF0: 400 },
    ],
    violin: [
      { label: 'ARCO violin', family: 'arco', presetId: 'arco-solo-violin', baseParams: { [AR.ENABLE]: 1, ...findOrch(ARCO_PRESETS, 'arco-solo-violin') }, defaultMidi: 69 },
      { label: 'LYRA violin', family: 'lyra', presetId: 'lyra-concert-violin', baseParams: { ...findLyra('lyra-concert-violin') }, defaultMidi: 69 },
    ],
    viola: [
      { label: 'ARCO viola', family: 'arco', presetId: 'arco-viola-melancholy', baseParams: { [AR.ENABLE]: 1, ...findOrch(ARCO_PRESETS, 'arco-viola-melancholy') }, defaultMidi: 57 },
      { label: 'LYRA viola', family: 'lyra', presetId: 'lyra-viola', baseParams: { ...findLyra('lyra-viola') }, defaultMidi: 57 },
    ],
    cello: [
      { label: 'ARCO cello', family: 'arco', presetId: 'arco-solo-cello-expressive', baseParams: { [AR.ENABLE]: 1, ...findOrch(ARCO_PRESETS, 'arco-solo-cello-expressive') }, defaultMidi: 48, minF0: 55, maxF0: 900 },
      { label: 'LYRA cello', family: 'lyra', presetId: 'lyra-cello', baseParams: { ...findLyra('lyra-cello') }, defaultMidi: 48, minF0: 55, maxF0: 900 },
    ],
    double_bass: [
      { label: 'ARCO double_bass', family: 'arco', presetId: 'arco-contrabass-dark', baseParams: { [AR.ENABLE]: 1, ...findOrch(ARCO_PRESETS, 'arco-contrabass-dark'), [AR.ENSEMBLE]: 0, [AR.SECTION]: 0 }, defaultMidi: 36, minF0: 30, maxF0: 420 },
      { label: 'LYRA double_bass', family: 'lyra', presetId: 'lyra-double-bass-arco', baseParams: { ...findLyra('lyra-double-bass-arco') }, defaultMidi: 36, minF0: 30, maxF0: 420 },
    ],
    flute: [
      { label: 'AULOS flute', family: 'aulos', presetId: 'aulos-concert-flute', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-concert-flute') }, defaultMidi: 72, minF0: 230, maxF0: 2400 },
      { label: 'LYRA flute', family: 'lyra', presetId: 'lyra-concert-flute', baseParams: { ...findLyra('lyra-concert-flute') }, defaultMidi: 72, minF0: 230, maxF0: 2400 },
    ],
    piccolo: [
      { label: 'AULOS piccolo', family: 'aulos', presetId: 'aulos-concert-flute', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-concert-flute'), [AU.INSTRUMENT]: 1 }, defaultMidi: 84, minF0: 500, maxF0: 4000 },
      { label: 'LYRA piccolo', family: 'lyra', presetId: 'lyra-piccolo', baseParams: { ...findLyra('lyra-piccolo') }, defaultMidi: 84, minF0: 500, maxF0: 4000 },
    ],
    alto_flute: [
      { label: 'AULOS alto_flute', family: 'aulos', presetId: 'aulos-alto-flute-cinema', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-alto-flute-cinema') }, defaultMidi: 62 },
      { label: 'LYRA alto_flute', family: 'lyra', presetId: 'lyra-alto-flute', baseParams: { ...findLyra('lyra-alto-flute') }, defaultMidi: 62 },
    ],
    oboe: [
      { label: 'AULOS oboe', family: 'aulos', presetId: 'aulos-oboe-solo', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-oboe-solo') }, defaultMidi: 69 },
      { label: 'LYRA oboe', family: 'lyra', presetId: 'lyra-oboe', baseParams: { ...findLyra('lyra-oboe') }, defaultMidi: 69 },
    ],
    english_horn: [
      { label: 'AULOS cor_anglais', family: 'aulos', presetId: 'aulos-cor-anglais-elegy', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-cor-anglais-elegy') }, defaultMidi: 60 },
      { label: 'LYRA english_horn', family: 'lyra', presetId: 'lyra-english-horn', baseParams: { ...findLyra('lyra-english-horn') }, defaultMidi: 60 },
    ],
    clarinet: [
      { label: 'AULOS clarinet', family: 'aulos', presetId: 'aulos-clarinet-solo', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-clarinet-solo') }, defaultMidi: 62 },
      { label: 'LYRA clarinet', family: 'lyra', presetId: 'lyra-clarinet', baseParams: { ...findLyra('lyra-clarinet') }, defaultMidi: 62 },
    ],
    bass_clarinet: [
      { label: 'AULOS bass_clarinet', family: 'aulos', presetId: 'aulos-bass-clarinet-thriller', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-bass-clarinet-thriller'), [AU.ARTIC]: 0 }, defaultMidi: 46, minF0: 55, maxF0: 700 },
      { label: 'LYRA bass_clarinet', family: 'lyra', presetId: 'lyra-bass-clarinet', baseParams: { ...findLyra('lyra-bass-clarinet') }, defaultMidi: 46, minF0: 55, maxF0: 700 },
    ],
    contrabassoon: [
      { label: 'AULOS contrabassoon', family: 'aulos', presetId: 'aulos-bassoon', baseParams: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-bassoon'), [AU.INSTRUMENT]: 8 }, defaultMidi: 36, minF0: 28, maxF0: 360 },
      { label: 'LYRA bassoon_low', family: 'lyra', presetId: 'lyra-bassoon', baseParams: { ...findLyra('lyra-bassoon') }, defaultMidi: 38, minF0: 28, maxF0: 360 },
    ],
  };
}

function aggregateProfiles(list: AcousticProfile[]): AcousticProfile {
  const bandsDb: Record<string, number> = {};
  for (const [b] of BANDS) bandsDb[b] = Number(median(list.map((p) => p.bandsDb[b]!)).toFixed(2));
  const harmonicsDb = Array.from({ length: 12 }, (_, h) =>
    Number(median(list.map((p) => p.harmonicsDb[h]!)).toFixed(2)),
  );
  return {
    durationSec: Number(median(list.map((p) => p.durationSec)).toFixed(2)),
    peakDbfs: Number(median(list.map((p) => p.peakDbfs)).toFixed(2)),
    rmsDbfs: Number(median(list.map((p) => p.rmsDbfs)).toFixed(2)),
    directFrames: Math.round(median(list.map((p) => p.directFrames))),
    medianF0Hz: Number(median(list.map((p) => p.medianF0Hz)).toFixed(1)),
    medianMidi: Number(median(list.map((p) => p.medianMidi)).toFixed(1)),
    p10Midi: Number(median(list.map((p) => p.p10Midi)).toFixed(1)),
    p90Midi: Number(median(list.map((p) => p.p90Midi)).toFixed(1)),
    centroidHz: Number(median(list.map((p) => p.centroidHz)).toFixed(0)),
    rolloff85Hz: Number(median(list.map((p) => p.rolloff85Hz)).toFixed(0)),
    rolloff95Hz: Number(median(list.map((p) => p.rolloff95Hz)).toFixed(0)),
    spectralTiltDbOct: Number(median(list.map((p) => p.spectralTiltDbOct)).toFixed(2)),
    bandsDb,
    harmonicsDb,
    oddMinusEvenDb: Number(median(list.map((p) => p.oddMinusEvenDb)).toFixed(2)),
    dynBrightnessSlope: Number(median(list.map((p) => p.dynBrightnessSlope)).toFixed(4)),
    attackMs: Number(median(list.map((p) => p.attackMs)).toFixed(1)),
    attackChiffDb: Number(median(list.map((p) => p.attackChiffDb)).toFixed(2)),
    hnrDb: Number(median(list.map((p) => p.hnrDb)).toFixed(1)),
    vibratoRateHz: Number(median(list.map((p) => p.vibratoRateHz)).toFixed(2)),
    vibratoDepthCents: Number(median(list.map((p) => p.vibratoDepthCents)).toFixed(1)),
    decayRateDbPerSec: Number(median(list.map((p) => p.decayRateDbPerSec)).toFixed(1)),
  };
}

function bandMaeDb(a: AcousticProfile, b: AcousticProfile): number {
  let s = 0;
  for (const [k] of BANDS) s += Math.abs((a.bandsDb[k] ?? -40) - (b.bandsDb[k] ?? -40));
  return Number((s / BANDS.length).toFixed(2));
}

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main() {
  const manifestPath = getArg('--manifest');
  const outPath = getArg('--out');
  if (!manifestPath || !outPath) {
    console.error('Usage: calibrateInstruments.ts --manifest <manifest.json> --out <report.json>');
    process.exit(1);
  }
  const onlyArg = getArg('--only');
  const onlySet = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim())) : null;
  const cachePath = getArg('--cache');

  let clipResults: Array<any> = [];
  const byInstOpen: Record<string, AcousticProfile[]> = {};
  const byInstMute: Record<string, Record<string, AcousticProfile[]>> = {};

  if (cachePath && fs.existsSync(cachePath)) {
    console.log(`Loading cached reference profiles from ${cachePath}...`);
    clipResults = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    for (const c of clipResults) {
      if (onlySet && !onlySet.has(c.instrument)) continue;
      if (c.mute === 'open') (byInstOpen[c.instrument] ??= []).push(c.profile);
      else ((byInstMute[c.instrument] ??= {})[c.mute] ??= []).push(c.profile);
    }
  } else {
    const manifestData = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const entries = (manifestData.manifest as Array<{
      id: string;
      name: string;
      family: string;
      instrument: string;
      mute: string;
      artic: string;
      isCloseUp: boolean;
      inHall: boolean;
      duration: number;
      wavPath: string | null;
    }>).filter((e) => e.wavPath && fs.existsSync(e.wavPath));

    console.log(`Measuring ${entries.length} extracted WAV clips...`);
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]!;
      // Normalize truncated filename classifications discovered during frame inspection
      let inst = e.instrument;
      if (inst === 'unknown') {
        const low = e.name.toLowerCase();
        if (low.includes('bass_clar')) inst = 'bass_clarinet';
        else if (low.includes('alto_sa')) inst = 'alto_sax';
        else if (low.includes('brass_t')) inst = 'trumpet';
      }
      if (onlySet && !onlySet.has(inst)) continue;
      const { samples, sampleRate } = readWavMono(e.wavPath!);
      const fMin = /tuba|contrabassoon|double_bass/.test(inst) ? 28 : /piccolo/.test(inst) ? 450 : /flute/.test(inst) ? 220 : 45;
      const fMax = /tuba|contrabassoon|double_bass/.test(inst) ? 450 : /piccolo/.test(inst) ? 4200 : /violin|flute/.test(inst) ? 2600 : 1800;
      const prof = analyzeAudio(samples, sampleRate, fMin, fMax);
      clipResults.push({ id: e.id, name: e.name, instrument: inst, mute: e.mute, artic: e.artic, inHall: e.inHall, isCloseUp: e.isCloseUp, profile: prof });
      if (e.mute === 'open') {
        (byInstOpen[inst] ??= []).push(prof);
      } else {
        ((byInstMute[inst] ??= {})[e.mute] ??= []).push(prof);
      }
      if ((i + 1) % 60 === 0 || i + 1 === entries.length) {
        console.log(`  analyzed ${i + 1}/${entries.length}`);
      }
    }
    if (cachePath) {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(clipResults));
      console.log(`Cached reference profiles -> ${cachePath}`);
    }
  }

  const wasm = await bootWasm();
  console.log(`Loaded plajah_audio.wasm ABI v${wasm.abi}`);
  const targets = buildTargets();

  const comparison: Record<string, any> = {};
  console.log('\n=== REFERENCE vs CURRENT PLAJAH WASM (DIRECT SOUND, 80 Hz - 14 kHz) ===');
  console.log(
    'Instrument       |  N | RefCent | RefTilt | RefAtk | RefVib(Hz/c) | Model               | ModCent | ModTilt | ModAtk | ModVib | BandMAE | HNR(R/M)',
  );
  console.log('-'.repeat(145));

  for (const [instKey, refs] of Object.entries(byInstOpen).sort((a, b) => b[1].length - a[1].length)) {
    const refAgg = aggregateProfiles(refs);
    const modelTargets = targets[instKey] ?? [];
    const modelResults: any[] = [];

    // Choose 3 representative pitches spanning the reference's observed range (clamped safely)
    const testMidi = refAgg.medianMidi > 24 && refAgg.medianMidi < 96
      ? Math.round(refAgg.medianMidi)
      : (modelTargets[0]?.defaultMidi ?? 60);
    const midiLo = refAgg.p10Midi > 24 && refAgg.p10Midi < testMidi ? Math.max(testMidi - 7, Math.round(refAgg.p10Midi)) : testMidi - 3;
    const midiHi = refAgg.p90Midi > testMidi && refAgg.p90Midi < 100 ? Math.min(testMidi + 7, Math.round(refAgg.p90Midi)) : testMidi + 3;

    const phrase = [
      { midi: midiLo, vel: 0.48, startSec: 0.05, durSec: 0.9 },
      { midi: testMidi, vel: 0.72, startSec: 1.05, durSec: 1.2 },
      { midi: midiHi, vel: 0.92, startSec: 2.35, durSec: 0.9 },
    ];

    for (const mt of modelTargets) {
      const mMin = mt.minF0 ?? 35;
      const mMax = mt.maxF0 ?? 2200;
      const rendered = renderWasmPhrase(wasm, mt.baseParams, phrase, 3.6);
      const mp = analyzeAudio(rendered, SR, mMin, mMax);
      const mae = bandMaeDb(refAgg, mp);
      modelResults.push({
        label: mt.label,
        family: mt.family,
        presetId: mt.presetId,
        testNotes: phrase.map((n) => n.midi),
        profile: mp,
        bandMaeDb: mae,
        centroidRatio: refAgg.centroidHz > 0 ? Number((mp.centroidHz / refAgg.centroidHz).toFixed(2)) : 0,
        tiltDelta: Number((mp.spectralTiltDbOct - refAgg.spectralTiltDbOct).toFixed(2)),
        oddEvenDelta: Number((mp.oddMinusEvenDb - refAgg.oddMinusEvenDb).toFixed(2)),
      });
      console.log(
        `${instKey.padEnd(16)} | ${String(refs.length).padStart(2)} | ${String(refAgg.centroidHz).padStart(7)} | ${refAgg.spectralTiltDbOct.toFixed(1).padStart(7)} | ${String(refAgg.attackMs).padStart(6)} | ${(refAgg.vibratoRateHz + '/' + refAgg.vibratoDepthCents).padStart(12)} | ${mt.label.padEnd(19)} | ${String(mp.centroidHz).padStart(7)} | ${mp.spectralTiltDbOct.toFixed(1).padStart(7)} | ${String(mp.attackMs).padStart(6)} | ${(mp.vibratoRateHz + '/' + mp.vibratoDepthCents).padStart(6)} | ${mae.toFixed(2).padStart(7)} | ${refAgg.hnrDb}/${mp.hnrDb}`,
      );
    }
    if (!modelTargets.length) {
      console.log(
        `${instKey.padEnd(16)} | ${String(refs.length).padStart(2)} | ${String(refAgg.centroidHz).padStart(7)} | ${refAgg.spectralTiltDbOct.toFixed(1).padStart(7)} | ${String(refAgg.attackMs).padStart(6)} | ${(refAgg.vibratoRateHz + '/' + refAgg.vibratoDepthCents).padStart(12)} | (no 1:1 target)`,
      );
    }

    // Mute deltas
    const muteDeltas: Record<string, any> = {};
    if (byInstMute[instKey]) {
      for (const [mName, mProfs] of Object.entries(byInstMute[instKey]!)) {
        const mAgg = aggregateProfiles(mProfs);
        const dBands: Record<string, number> = {};
        for (const [b] of BANDS) dBands[b] = Number((mAgg.bandsDb[b]! - refAgg.bandsDb[b]!).toFixed(2));
        muteDeltas[mName] = { count: mProfs.length, centroidRatio: Number((mAgg.centroidHz / Math.max(1, refAgg.centroidHz)).toFixed(2)), tiltDelta: Number((mAgg.spectralTiltDbOct - refAgg.spectralTiltDbOct).toFixed(2)), dBands, profile: mAgg };
      }
    }

    comparison[instKey] = {
      refCount: refs.length,
      refProfile: refAgg,
      models: modelResults,
      muteDeltas,
    };
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ abi: wasm.abi, generatedAt: new Date().toISOString(), totalMeasured: clipResults.length, comparison, clips: clipResults }, null, 2));
  console.log(`\nSaved calibration report -> ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

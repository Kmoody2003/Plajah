// Measured checks for VOX renders: pitch (YIN), harmonic levels, subharmonic (period-doubling)
// strength, overtone prominence, LPC formant peaks, level / clipping. Pure TS, no deps.

import { VOICE_SR } from './engine';

export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const ai = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j + len / 2] = re[i + j] - ar; im[i + j + len / 2] = im[i + j] - ai;
        re[i + j] += ar; im[i + j] += ai;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

/** Power spectrum (dB) of x[start, start+len) with a Hann window, zero-padded 4×. */
export function spectrum(x: Float32Array, start: number, len: number): { db: Float64Array; hzPerBin: number } {
  let n = 1;
  while (n < len * 4) n <<= 1;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < len; i++) re[i] = (x[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1)));
  fft(re, im);
  const db = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) db[i] = 10 * Math.log10(re[i] * re[i] + im[i] * im[i] + 1e-20);
  return { db, hzPerBin: VOICE_SR / n };
}

const peakNear = (s: { db: Float64Array; hzPerBin: number }, hz: number, tolHz: number) => {
  const a = Math.max(1, Math.floor((hz - tolHz) / s.hzPerBin)), b = Math.min(s.db.length - 1, Math.ceil((hz + tolHz) / s.hzPerBin));
  let m = -Infinity;
  for (let i = a; i <= b; i++) if (s.db[i] > m) m = s.db[i];
  return m;
};

/** YIN pitch over a window; returns f0 and periodicity (1 = perfectly periodic). */
export function yin(x: Float32Array, start: number, len: number, fmin = 40, fmax = 600): { hz: number; periodicity: number } {
  const maxLag = Math.floor(VOICE_SR / fmin), minLag = Math.floor(VOICE_SR / fmax);
  const W = len - maxLag;
  const d = new Float64Array(maxLag + 1);
  for (let lag = 1; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = 0; i < W; i += 2) { const df = x[start + i] - x[start + i + lag]; s += df * df; }
    d[lag] = s;
  }
  const cm = new Float64Array(maxLag + 1);
  cm[0] = 1;
  let run = 0;
  for (let lag = 1; lag <= maxLag; lag++) { run += d[lag]; cm[lag] = (d[lag] * lag) / (run || 1); }
  let best = minLag;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (cm[lag] < 0.2) { while (lag + 1 <= maxLag && cm[lag + 1] < cm[lag]) lag++; best = lag; break; }
    if (cm[lag] < cm[best]) best = lag;
  }
  // parabolic refinement
  const a = cm[best - 1] ?? cm[best], b = cm[best], c = cm[best + 1] ?? cm[best];
  const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
  return { hz: VOICE_SR / (best + (Number.isFinite(shift) ? shift : 0)), periodicity: Math.max(0, 1 - b) };
}

/** LPC (order 12 at 11.025 kHz) spectral-envelope peaks, averaged over frames: formant estimates. */
export function formants(x: Float32Array, start: number, len: number, count = 4): number[] {
  const dec = 4, fs = VOICE_SR / dec, taps = 63, fc = 4800 / VOICE_SR;
  const h = new Float64Array(taps);
  for (let i = 0; i < taps; i++) {
    const m = i - (taps - 1) / 2;
    h[i] = (m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)));
  }
  const nOut = Math.floor(len / dec);
  const y = new Float64Array(nOut);
  for (let o = 0; o < nOut; o++) {
    let s = 0;
    const base = start + o * dec;
    for (let k = 0; k < taps; k++) s += (x[base - k + taps] ?? 0) * h[k];
    y[o] = s;
  }
  const order = 12, frame = Math.floor(0.04 * fs), grid = 2500;
  const env = new Float64Array(grid);
  let frames = 0;
  for (let f0 = 0; f0 + frame < nOut; f0 += Math.floor(frame / 2)) {
    const w = new Float64Array(frame);
    for (let i = 0; i < frame; i++) w[i] = (y[f0 + i] - 0.95 * (y[f0 + i - 1] ?? 0)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (frame - 1)));
    const R = new Float64Array(order + 1);
    for (let l = 0; l <= order; l++) { let s = 0; for (let i = l; i < frame; i++) s += w[i] * w[i - l]; R[l] = s; }
    if (R[0] <= 0) continue;
    R[0] *= 1.0001;
    const a = new Float64Array(order + 1); a[0] = 1;
    let e = R[0];
    for (let i = 1; i <= order; i++) {
      let acc = R[i];
      for (let j = 1; j < i; j++) acc += a[j] * R[i - j];
      const k = -acc / e;
      const prev = a.slice();
      for (let j = 1; j < i; j++) a[j] = prev[j] + k * prev[i - j];
      a[i] = k; e *= 1 - k * k;
    }
    for (let g = 0; g < grid; g++) {
      const w0 = (2 * Math.PI * (g * 2)) / fs;
      let re = 0, im = 0;
      for (let j = 0; j <= order; j++) { re += a[j] * Math.cos(w0 * j); im -= a[j] * Math.sin(w0 * j); }
      env[g] += -10 * Math.log10(re * re + im * im + 1e-20);
    }
    frames++;
  }
  const peaks: number[] = [];
  for (let g = 40; g < grid - 1 && peaks.length < count; g++) if (env[g] > env[g - 1] && env[g] >= env[g + 1]) peaks.push(g * 2);
  return frames ? peaks : [];
}

export interface VoiceCheck {
  pitchHz: number; expectedHz: number; centsOff: number; periodicity: number;
  harmonicsDb: number[];             // levels of harmonics 1..12 of the heard pitch, re: strongest
  subharmonicDb?: number;            // energy at half-integer multiples of the fold rate vs integer ones
  overtone?: { h: number; hz: number; aboveNeighboursDb: number };
  formantsHz: number[];
  peakDb: number; rmsDb: number; clipped: number;
}

export function checkVoice(x: Float32Array, probe: { t0: number; t1: number; hz: number; foldHz?: number; overtoneH?: number }, full?: Float32Array[]): VoiceCheck {
  const s0 = Math.floor(probe.t0 * VOICE_SR), len = Math.floor((probe.t1 - probe.t0) * VOICE_SR);
  const sp = spectrum(x, s0, len);
  // heard pitch: subharmonic summation (Hermes 1988) — robust when one overtone dominates
  let bestF = 0, bestS = -1;
  for (let f = 35; f <= 900; f *= 1.0015) {
    let s = 0;
    for (let k = 1; k <= 10 && f * k < 5000; k++) s += Math.pow(0.84, k - 1) * Math.pow(10, peakNear(sp, f * k, Math.max(1, f * k * 0.004)) / 40);
    if (s > bestS) { bestS = s; bestF = f; }
  }
  const y = yin(x, s0, Math.min(len, Math.floor(0.25 * VOICE_SR)), 35, 900);
  const p = { hz: bestF, periodicity: y.periodicity };
  const tol = (hz: number) => Math.max(3, hz * 0.02);
  const hs: number[] = [];
  for (let k = 1; k <= 12; k++) hs.push(peakNear(sp, probe.hz * k, tol(probe.hz)));
  const mx = Math.max(...hs);
  const res: VoiceCheck = {
    pitchHz: +p.hz.toFixed(2), expectedHz: +probe.hz.toFixed(2), centsOff: Math.round(1200 * Math.log2(p.hz / probe.hz)),
    periodicity: +p.periodicity.toFixed(3), harmonicsDb: hs.map((h) => Math.round(h - mx)),
    formantsHz: formants(x, s0, len), peakDb: 0, rmsDb: 0, clipped: 0,
  };
  if (probe.foldHz) {
    let half = 0, whole = 0;
    for (let k = 1; k <= 10; k++) { half += 10 ** (peakNear(sp, probe.foldHz * (k - 0.5), tol(probe.foldHz) * 0.5) / 10); whole += 10 ** (peakNear(sp, probe.foldHz * k, tol(probe.foldHz) * 0.5) / 10); }
    res.subharmonicDb = +(10 * Math.log10(half / whole)).toFixed(1);
  }
  const h = probe.overtoneH;
  if (h) {
    const base = probe.foldHz ?? probe.hz;
    const lv = (k: number) => peakNear(sp, base * k, tol(base));
    const nb = [lv(h - 2), lv(h - 1), lv(h + 1), lv(h + 2)];
    res.overtone = { h, hz: Math.round(base * h), aboveNeighboursDb: +(lv(h) - Math.max(...nb)).toFixed(1) };
  }
  let pk = 0, ss = 0, n = 0, clip = 0;
  for (const ch of full ?? [x]) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > pk) pk = a; if (a >= 0.999) clip++; ss += ch[i] * ch[i]; n++; }
  res.peakDb = +(20 * Math.log10(pk + 1e-12)).toFixed(1);
  res.rmsDb = +(10 * Math.log10(ss / Math.max(1, n) + 1e-20)).toFixed(1);
  res.clipped = clip;
  return res;
}

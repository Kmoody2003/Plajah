// Ambisonics → headphones: one FIR filter per SH channel for the left ear (the right ear uses the
// same filter times mirrorSign(c), because the head and the virtual speakers are left/right
// symmetric).
//
// Virtual speakers on a product quadrature (exact for the decoder's degree), each with the
// computed head's left-ear response. Two decoders are blended with a linear-phase crossover at
// ~700 Hz: below it the plain "basic" decoder (keeps the time difference between the ears, which is
// how we hear direction in the lows), above it max-rE (the tightest image, which is what we hear
// in the highs).

import { hrirLeft } from './headModel';
import { maxReWeights, mirrorSign, shCount, shEval, sphereQuadrature, acnNm } from './sh';

export interface BinauralFilters {
  order: number;
  sampleRate: number;
  /** Left-ear filter per ACN channel. */
  left: Float32Array[];
  /** mirrorSign per channel: right-ear filter = sign × left filter. */
  sign: number[];
  /** Frames of latency common to every filter (crossover + head-model offset). */
  latency: number;
  /** Per channel, the filter's spectrum at LEVEL_BANDS (re, im interleaved), for levelDb. */
  spectra: Float64Array[];
  frontPower?: number;
}

/** Third-octave-ish bands from 63 Hz to 16 kHz, pink-weighted (equal power per band). */
const LEVEL_BANDS = Array.from({ length: 24 }, (_, i) => 63 * Math.pow(2, i / 3));

/** Linear-phase low-pass FIR (Blackman-windowed sinc), odd length. */
function lowpassFir(cutoff: number, sampleRate: number, taps: number): Float64Array {
  const h = new Float64Array(taps);
  const mid = (taps - 1) / 2, fc = cutoff / sampleRate;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const d = i - mid;
    const sinc = d === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * d) / (Math.PI * d);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w; sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  return h;
}

function convolve(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(a.length + b.length - 1);
  for (let i = 0; i < a.length; i++) { const ai = a[i]; if (ai === 0) continue; for (let j = 0; j < b.length; j++) out[i + j] += ai * b[j]; }
  return out;
}

const cache = new Map<string, BinauralFilters>();

export function binauralFilters(order: number, sampleRate: number): BinauralFilters {
  const key = `${order}:${sampleRate}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const nch = shCount(order);
  // Rings/azimuths beyond the minimum keep the HRIR's own higher-degree detail from aliasing
  // into a few channels.
  const pts = sphereQuadrature(order + 3, 2 * order + 8);
  const hrirLen = 256;
  const hrirs = pts.map((p) => hrirLeft(sampleRate, p.az, p.el, { length: hrirLen }));
  const ys = pts.map((p) => shEval(order, p.az, p.el));
  const re = maxReWeights(order);
  const basic: Float64Array[] = [], sharp: Float64Array[] = [];
  for (let c = 0; c < nch; c++) {
    const b = new Float64Array(hrirLen), s = new Float64Array(hrirLen);
    const g = re[acnNm(c).n];
    for (let k = 0; k < pts.length; k++) {
      const wy = pts[k].w * ys[k][c];
      const h = hrirs[k];
      for (let i = 0; i < hrirLen; i++) { b[i] += wy * h[i]; s[i] += wy * g * h[i]; }
    }
    basic.push(b); sharp.push(s);
  }
  // Crossover: lows from basic, highs from max-rE (δ − lp, both linear phase, same delay).
  const taps = 63;
  const lp = lowpassFir(700, sampleRate, taps);
  const hp = lp.map((v, i) => (i === (taps - 1) / 2 ? 1 - v : -v));
  const left = basic.map((b, c) => {
    const lo = convolve(b, lp), hi = convolve(sharp[c], hp);
    const f = new Float64Array(lo.length);
    for (let i = 0; i < f.length; i++) f[i] = lo[i] + hi[i];
    return f;
  });
  // Level: a source straight ahead should reach each ear at −3 dB, like an equal-power centre pan.
  const front = shEval(order, 0, 0);
  const resp = new Float64Array(left[0].length);
  for (let c = 0; c < nch; c++) for (let i = 0; i < resp.length; i++) resp[i] += front[c] * left[c][i];
  let e = 0; for (const v of resp) e += v * v;
  const scale = Math.sqrt(0.5 / Math.max(1e-12, e));
  const leftF = left.map((f) => Float32Array.from(f, (v) => v * scale));
  const spectra = leftF.map((h) => {
    const sp = new Float64Array(2 * LEVEL_BANDS.length);
    LEVEL_BANDS.forEach((hz, b) => {
      let re = 0, im = 0;
      for (let i = 0; i < h.length; i++) { const p = (2 * Math.PI * hz * i) / sampleRate; re += h[i] * Math.cos(p); im -= h[i] * Math.sin(p); }
      sp[2 * b] = re; sp[2 * b + 1] = im;
    });
    return sp;
  });
  const out: BinauralFilters = {
    order, sampleRate,
    left: leftF,
    sign: Array.from({ length: nch }, (_, c) => mirrorSign(c)),
    latency: (taps - 1) / 2,
    spectra,
  };
  out.frontPower = 0;
  out.frontPower = bandPower(out, shEval(order, 0, 0));
  cache.set(key, out);
  return out;
}

function bandPower(f: BinauralFilters, y: Float64Array): number {
  let tot = 0;
  for (let b = 0; b < LEVEL_BANDS.length; b++) {
    let lr = 0, li = 0, rr = 0, ri = 0;
    for (let c = 0; c < f.spectra.length; c++) {
      const re = f.spectra[c][2 * b], im = f.spectra[c][2 * b + 1], g = y[c], sg = f.sign[c] * g;
      lr += g * re; li += g * im; rr += sg * re; ri += sg * im;
    }
    tot += lr * lr + li * li + rr * rr + ri * ri;
  }
  return tot;
}

const yTmp = new Float64Array(16);
/** Loudness (both ears, pink-weighted) of a source at (az, el) relative to straight ahead, dB. Cheap
 *  enough to call on every parameter change. */
export function levelDb(f: BinauralFilters, azDeg: number, elDeg: number): number {
  return 10 * Math.log10(bandPower(f, shEval(f.order, azDeg, elDeg, yTmp)) / f.frontPower!);
}

/** The two ear responses the decoder gives a plane wave from (az, el) — for tests and meters. */
export function binauralResponse(f: BinauralFilters, azDeg: number, elDeg: number): { l: Float64Array; r: Float64Array } {
  const y = shEval(f.order, azDeg, elDeg);
  const n = f.left[0].length;
  const l = new Float64Array(n), r = new Float64Array(n);
  for (let c = 0; c < f.left.length; c++) {
    const h = f.left[c], s = f.sign[c];
    for (let i = 0; i < n; i++) { l[i] += y[c] * h[i]; r[i] += s * y[c] * h[i]; }
  }
  return { l, r };
}

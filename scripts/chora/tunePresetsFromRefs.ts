#!/usr/bin/env tsx
/**
 * Fast cached preset optimizer & A/B verifier for Chora physical instruments.
 * Reads `ref_profiles_cache.json` produced by `calibrateInstruments.ts`, separates bowed vs
 * plucked double bass, compares ONLY frequency bands >= 0.75 * f0 (eliminating hall HVAC rumble
 * false penalties below f0), and searches bounded physical preset parameters against real
 * `plajah_audio.wasm` (ABI v30) renders.
 */

import fs from 'node:fs';
import path from 'node:path';
import { AR, AU, CN, RV as ORCH_RV } from '../../services/melos/instruments/orchestra/params';
import { LY, RV as LYRA_RV } from '../../services/melos/instruments/lyra/params';
import { ARCO_PRESETS, CORNU_PRESETS, AULOS_PRESETS, type OrchestraPreset } from '../../services/melos/instruments/orchestra/presets';
import { LYRA_PRESETS } from '../../services/melos/instruments/lyra/presets';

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

// FFT tables
const HANN = new Float64Array(FFT_N);
for (let i = 0; i < FFT_N; i++) HANN[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_N - 1));
const HANN_NORM = HANN.reduce((a, b) => a + b, 0) / 2;
const BITREV = new Uint32Array(FFT_N);
const LOGN = Math.round(Math.log2(FFT_N));
for (let i = 0; i < FFT_N; i++) {
  let x = i, y = 0;
  for (let b = 0; b < LOGN; b++) { y = (y << 1) | (x & 1); x >>= 1; }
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
  COS_T.push(c); SIN_T.push(s);
}
const fftRe = new Float64Array(FFT_N);
const fftIm = new Float64Array(FFT_N);
const fftMag = new Float64Array(FFT_N >> 1);

function magSpec(x: Float32Array, off: number): Float64Array {
  for (let i = 0; i < FFT_N; i++) {
    const j = BITREV[i]!;
    fftRe[j] = (off + i < x.length ? x[off + i]! : 0) * HANN[i]!;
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
        const uR = fftRe[i + k]!, uI = fftIm[i + k]!;
        const vR = fftRe[i + k + half]! * ct[k]! - fftIm[i + k + half]! * st[k]!;
        const vI = fftRe[i + k + half]! * st[k]! + fftIm[i + k + half]! * ct[k]!;
        fftRe[i + k] = uR + vR; fftIm[i + k] = uI + vI;
        fftRe[i + k + half] = uR - vR; fftIm[i + k + half] = uI - vI;
      }
    }
  }
  for (let k = 0; k < FFT_N >> 1; k++) fftMag[k] = Math.hypot(fftRe[k]!, fftIm[k]!) / HANN_NORM;
  return fftMag;
}

const median = (a: number[]) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length & 1 ? s[m]! : 0.5 * (s[m - 1]! + s[m]!);
};
const db = (v: number) => 20 * Math.log10(Math.max(1e-7, v));

interface SimpleProfile {
  centroidHz: number;
  spectralTiltDbOct: number;
  bandsDb: Record<string, number>;
  hnrDb: number;
  vibratoDepthCents: number;
  oddMinusEvenDb: number;
}

function quickAnalyze(x: Float32Array, f0Target: number): SimpleProfile {
  const binHz = SR / FFT_N;
  const kLo = Math.max(1, Math.floor(80 / binHz));
  const kHi = Math.min((FFT_N >> 1) - 1, Math.floor(14000 / binHz));
  let peakRms = 0;
  for (let off = 0; off + FFT_N <= x.length; off += HOP) {
    let e = 0;
    for (let i = 0; i < FFT_N; i++) e += x[off + i]! * x[off + i]!;
    peakRms = Math.max(peakRms, Math.sqrt(e / FFT_N));
  }
  const gate = peakRms * Math.pow(10, -20 / 20);
  const cents: number[] = [];
  const tilts: number[] = [];
  const hnrs: number[] = [];
  const oddEvens: number[] = [];
  const bands: Record<string, number[]> = {};
  for (const [b] of BANDS) bands[b] = [];

  for (let off = 0; off + FFT_N <= x.length; off += HOP) {
    let e = 0;
    for (let i = 0; i < FFT_N; i++) e += x[off + i]! * x[off + i]!;
    if (Math.sqrt(e / FFT_N) < gate) continue;
    const mag = magSpec(x, off);
    let tot = 0, cNum = 0;
    for (let k = kLo; k <= kHi; k++) {
      const p = mag[k]! * mag[k]!;
      tot += p; cNum += p * k * binHz;
    }
    if (tot < 1e-10) continue;
    cents.push(cNum / tot);
    for (const [bn, lo, hi] of BANDS) {
      let bp = 0;
      for (let k = Math.max(1, Math.floor(lo / binHz)); k <= Math.min((FFT_N >> 1) - 1, Math.ceil(hi / binHz)); k++) bp += mag[k]! * mag[k]!;
      bands[bn]!.push(10 * Math.log10(Math.max(1e-12, bp / tot)));
    }
    let sx = 0, sy = 0, sxx = 0, sxy = 0, nc = 0;
    for (let f = Math.max(200, f0Target * 0.85); f <= 8000; f *= 1.25) {
      const a = Math.max(1, Math.floor((f * 0.9) / binHz));
      const b = Math.min((FFT_N >> 1) - 1, Math.ceil((f * 1.1) / binHz));
      let bp = 0;
      for (let k = a; k <= b; k++) bp += mag[k]! * mag[k]!;
      const lx = Math.log2(f), ly = 10 * Math.log10(Math.max(1e-12, bp / Math.max(1, b - a + 1)));
      sx += lx; sy += ly; sxx += lx * lx; sxy += lx * ly; nc++;
    }
    if (nc > 3 && Math.abs(nc * sxx - sx * sx) > 1e-9) tilts.push((nc * sxy - sx * sy) / (nc * sxx - sx * sx));

    // Harmonic peak ratios around f0Target
    const peakAt = (h: number) => {
      const tk = (h * f0Target) / binHz;
      const r = Math.max(2, Math.round(tk * 0.04));
      let pk = 0;
      for (let k = Math.max(1, Math.floor(tk - r)); k <= Math.min((FFT_N >> 1) - 1, Math.ceil(tk + r)); k++) pk = Math.max(pk, mag[k]!);
      return pk;
    };
    const h1 = peakAt(1);
    if (h1 > 1e-4) {
      let oddP = 0, evenP = 0, hP = 0, nP = 0, nt = 0;
      for (let h = 2; h <= 8; h++) {
        if (h * f0Target > 12000) break;
        const hv = peakAt(h);
        if (h & 1) oddP += hv * hv; else evenP += hv * hv;
        hP += hv * hv;
        const mk = Math.round(((h + 0.5) * f0Target) / binHz);
        for (let k = Math.max(1, mk - 2); k <= Math.min((FFT_N >> 1) - 1, mk + 2); k++) { nP += mag[k]! * mag[k]!; nt++; }
      }
      if (oddP > 1e-12 && evenP > 1e-12) oddEvens.push(10 * Math.log10(oddP / evenP));
      if (nt > 0 && nP > 1e-14) hnrs.push(Math.max(-10, Math.min(60, 10 * Math.log10(hP / ((nP / nt) * 6)))));
    }
  }
  const bandsDb: Record<string, number> = {};
  for (const [bn] of BANDS) bandsDb[bn] = median(bands[bn]!);
  return {
    centroidHz: median(cents),
    spectralTiltDbOct: median(tilts),
    bandsDb,
    hnrDb: median(hnrs),
    vibratoDepthCents: 0,
    oddMinusEvenDb: median(oddEvens),
  };
}

async function bootWasm() {
  const wasmPath = path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm');
  const mod = await WebAssembly.compile(fs.readFileSync(wasmPath));
  const inst = new WebAssembly.Instance(mod, {});
  return inst.exports as Record<string, Function> & { memory: WebAssembly.Memory };
}

function renderOne(x: Record<string, Function> & { memory: WebAssembly.Memory }, params: Record<number, number>, midi: number, vel = 0.72, sec = 1.65): Float32Array {
  const eng = x.pa_create(SR);
  try {
    for (const [id, val] of Object.entries(params).sort((a, b) => Number(a[0]) - Number(b[0]))) {
      x.pa_set_param(eng, Number(id), Number(val));
    }
    const frames = Math.ceil(sec * SR);
    const out = new Float32Array(frames);
    const ptrL = x.pa_out_ptr(eng, 0);
    const ptrR = x.pa_out_ptr(eng, 1);
    const onF = Math.round(0.04 * SR);
    const offF = Math.round((sec - 0.15) * SR);
    let onD = false, offD = false;
    for (let f = 0; f < frames; f += BLOCK) {
      if (!onD && onF >= f && onF < f + BLOCK) { x.pa_note_on(eng, midi, vel, 1, onF - f); onD = true; }
      if (!offD && offF >= f && offF < f + BLOCK) { x.pa_note_off_offset(eng, 1, offF - f); offD = true; }
      const n = Math.min(BLOCK, frames - f);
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

function activeBands(refF0: number): string[] {
  return BANDS.filter(([, , hi]) => hi >= refF0 * 0.85).map(([n]) => n);
}

function score(ref: SimpleProfile, mod: SimpleProfile, f0: number): number {
  const act = activeBands(f0);
  let bandErr = 0;
  for (const b of act) bandErr += Math.abs((ref.bandsDb[b] ?? -50) - (mod.bandsDb[b] ?? -50));
  bandErr /= Math.max(1, act.length);
  const centErr = Math.abs(Math.log2(Math.max(40, mod.centroidHz) / Math.max(40, ref.centroidHz))) * 8.0;
  const tiltErr = Math.abs(mod.spectralTiltDbOct - ref.spectralTiltDbOct) * 0.45;
  const hnrErr = Math.max(0, Math.abs(mod.hnrDb - ref.hnrDb) - 5) * 0.25;
  return bandErr + centErr + tiltErr + hnrErr;
}

const findOrch = (arr: OrchestraPreset[], id: string) => ({ ...arr.find((q) => q.id === id)!.params, [ORCH_RV.MIX]: 0 });
const findLyra = (id: string) => ({ ...LYRA_PRESETS.find((q) => q.id === id)!.params, [LYRA_RV.MIX]: 0 });

interface TuneJob {
  label: string;
  refKey: string;
  filter?: (c: any) => boolean;
  base: Record<number, number>;
  knobs: Array<[number, number[]]>;
  midiFallback: number;
}

async function main() {
  const cachePath = process.argv[2];
  const clips: any[] = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  const x = await bootWasm();

  const jobs: TuneJob[] = [
    // ARCO bowed strings
    { label: 'ARCO violin', refKey: 'violin', base: { [AR.ENABLE]: 1, ...findOrch(ARCO_PRESETS, 'arco-solo-violin') }, midiFallback: 69,
      knobs: [[AR.BOW_POS, [0.32, 0.42, 0.50, 0.58]], [AR.BOW_FORCE, [0.34, 0.44, 0.52]], [AR.ROSIN, [0.30, 0.42, 0.50]], [AR.BODY, [0.55, 0.72, 0.85]]] },
    { label: 'ARCO viola', refKey: 'viola', base: { [AR.ENABLE]: 1, ...findOrch(ARCO_PRESETS, 'arco-viola-melancholy') }, midiFallback: 64,
      knobs: [[AR.BOW_POS, [0.24, 0.34, 0.44]], [AR.BOW_FORCE, [0.32, 0.42, 0.52]], [AR.ROSIN, [0.28, 0.40, 0.50]], [AR.MUTE, [0.0, 0.18, 0.32]]] },
    { label: 'ARCO cello', refKey: 'cello', base: { [AR.ENABLE]: 1, ...findOrch(ARCO_PRESETS, 'arco-solo-cello-expressive') }, midiFallback: 55,
      knobs: [[AR.BOW_POS, [0.38, 0.48, 0.58]], [AR.BOW_FORCE, [0.42, 0.52, 0.62]], [AR.ROSIN, [0.34, 0.46, 0.55]], [AR.BODY, [0.55, 0.72, 0.86]]] },
    { label: 'ARCO double_bass (bowed)', refKey: 'double_bass', filter: (c) => /bow|arco/i.test(c.name), base: { [AR.ENABLE]: 1, ...findOrch(ARCO_PRESETS, 'arco-contrabass-dark'), [AR.ENSEMBLE]: 0, [AR.SECTION]: 0 }, midiFallback: 38,
      knobs: [[AR.BOW_POS, [0.18, 0.30, 0.42]], [AR.BOW_FORCE, [0.32, 0.44, 0.58]], [AR.ROSIN, [0.24, 0.36, 0.48]], [AR.DEEP, [0.55, 0.75, 0.90]], [AR.MUTE, [0.0, 0.25, 0.45]]] },

    // CORNU brass
    { label: 'CORNU trumpet_bb', refKey: 'trumpet', base: { [CN.ENABLE]: 1, ...findOrch(CORNU_PRESETS, 'cornu-concert-trumpet'), [CN.INSTRUMENT]: 0 }, midiFallback: 70,
      knobs: [[CN.DYNAMICS, [0.68, 0.78, 0.86]], [CN.BRASSINESS, [0.52, 0.66, 0.78]], [CN.BELL, [0.55, 0.72, 0.86]], [CN.LIP, [0.40, 0.52, 0.65]]] },
    { label: 'CORNU trombone', refKey: 'trombone', base: { [CN.ENABLE]: 1, ...findOrch(CORNU_PRESETS, 'cornu-trap-brass-hits'), [CN.INSTRUMENT]: 6, [CN.ENSEMBLE]: 0, [CN.SECTION]: 0, [CN.ARTIC]: 0 }, midiFallback: 58,
      knobs: [[CN.DYNAMICS, [0.72, 0.82, 0.90]], [CN.BRASSINESS, [0.48, 0.62, 0.76]], [CN.BELL, [0.45, 0.60, 0.78]], [CN.LIP, [0.38, 0.50, 0.64]]] },
    { label: 'CORNU tuba', refKey: 'tuba', base: { [CN.ENABLE]: 1, ...findOrch(CORNU_PRESETS, 'cornu-tuba-orchestral') }, midiFallback: 46,
      knobs: [[CN.DYNAMICS, [0.68, 0.78, 0.88]], [CN.BRASSINESS, [0.38, 0.52, 0.68]], [CN.BELL, [0.50, 0.66, 0.82]], [CN.LIP, [0.38, 0.50, 0.62]]] },

    // AULOS woodwinds & saxes
    { label: 'AULOS alto_sax', refKey: 'alto_sax', base: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-alto-sax-soul'), [AU.ENSEMBLE]: 0, [AU.SECTION]: 0 }, midiFallback: 68,
      knobs: [[AU.DYNAMICS, [0.66, 0.76, 0.86]], [AU.REED, [0.42, 0.58, 0.72]], [AU.EMBOUCHURE, [0.35, 0.50, 0.66]], [AU.LATTICE, [0.38, 0.56, 0.76]]] },
    { label: 'AULOS tenor_sax', refKey: 'tenor_sax', base: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-tenor-sax-noir'), [AU.ENSEMBLE]: 0, [AU.SECTION]: 0 }, midiFallback: 61,
      knobs: [[AU.DYNAMICS, [0.62, 0.74, 0.84]], [AU.REED, [0.44, 0.60, 0.76]], [AU.EMBOUCHURE, [0.38, 0.54, 0.70]], [AU.LATTICE, [0.42, 0.62, 0.82]]] },
    { label: 'AULOS soprano_sax', refKey: 'soprano_sax', base: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-alto-sax-soul'), [AU.INSTRUMENT]: 9, [AU.ENSEMBLE]: 0, [AU.SECTION]: 0 }, midiFallback: 72,
      knobs: [[AU.DYNAMICS, [0.60, 0.72, 0.82]], [AU.REED, [0.40, 0.54, 0.68]], [AU.EMBOUCHURE, [0.32, 0.46, 0.62]], [AU.LATTICE, [0.35, 0.52, 0.70]]] },
    { label: 'AULOS oboe', refKey: 'oboe', base: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-oboe-solo') }, midiFallback: 73,
      knobs: [[AU.DYNAMICS, [0.64, 0.76, 0.86]], [AU.REED, [0.45, 0.62, 0.80]], [AU.EMBOUCHURE, [0.36, 0.54, 0.72]], [AU.LATTICE, [0.40, 0.64, 0.85]]] },
    { label: 'AULOS cor_anglais', refKey: 'english_horn', base: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-cor-anglais-elegy') }, midiFallback: 68,
      knobs: [[AU.DYNAMICS, [0.62, 0.74, 0.84]], [AU.REED, [0.46, 0.64, 0.80]], [AU.EMBOUCHURE, [0.36, 0.54, 0.72]], [AU.LATTICE, [0.40, 0.64, 0.85]]] },
    { label: 'AULOS clarinet', refKey: 'clarinet', base: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-clarinet-solo') }, midiFallback: 70,
      knobs: [[AU.DYNAMICS, [0.62, 0.72, 0.82]], [AU.REED, [0.40, 0.56, 0.72]], [AU.EMBOUCHURE, [0.35, 0.50, 0.68]], [AU.LATTICE, [0.36, 0.56, 0.76]]] },
    { label: 'AULOS bass_clarinet', refKey: 'bass_clarinet', base: { [AU.ENABLE]: 1, ...findOrch(AULOS_PRESETS, 'aulos-bass-clarinet-thriller'), [AU.ARTIC]: 0 }, midiFallback: 56,
      knobs: [[AU.DYNAMICS, [0.68, 0.78, 0.86]], [AU.REED, [0.44, 0.62, 0.78]], [AU.EMBOUCHURE, [0.38, 0.56, 0.74]], [AU.LATTICE, [0.45, 0.68, 0.88]]] },

    // LYRA winds, reeds, strings, brass
    { label: 'LYRA alto_sax', refKey: 'alto_sax', base: findLyra('lyra-alto'), midiFallback: 68,
      knobs: [[LY.BRIGHTNESS, [0.34, 0.42, 0.50]], [LY.EXCITE_HARD, [0.32, 0.40, 0.48]], [LY.BODY, [0.76, 0.88, 0.96]], [LY.NOISE, [0.16, 0.24, 0.34]]] },
    { label: 'LYRA tenor_sax', refKey: 'tenor_sax', base: findLyra('lyra-mark-vi-jazz-tenor'), midiFallback: 61,
      knobs: [[LY.BRIGHTNESS, [0.32, 0.40, 0.48]], [LY.EXCITE_HARD, [0.30, 0.38, 0.46]], [LY.BODY, [0.80, 0.90, 0.98]], [LY.NOISE, [0.16, 0.26, 0.36]]] },
    { label: 'LYRA flute', refKey: 'flute', base: findLyra('lyra-concert-flute'), midiFallback: 77,
      knobs: [[LY.BRIGHTNESS, [0.22, 0.32, 0.44]], [LY.NOISE, [0.10, 0.16, 0.24]], [LY.BODY, [0.70, 0.84, 0.95]], [LY.EXCITE_HARD, [0.32, 0.44, 0.55]]] },
    { label: 'LYRA alto_flute', refKey: 'alto_flute', base: findLyra('lyra-alto-flute'), midiFallback: 73,
      knobs: [[LY.BRIGHTNESS, [0.20, 0.30, 0.40]], [LY.NOISE, [0.12, 0.20, 0.30]], [LY.BODY, [0.76, 0.88, 0.96]]] },
    { label: 'LYRA piccolo', refKey: 'piccolo', base: findLyra('lyra-piccolo'), midiFallback: 86,
      knobs: [[LY.BRIGHTNESS, [0.28, 0.38, 0.48]], [LY.NOISE, [0.08, 0.14, 0.22]], [LY.BODY, [0.72, 0.86, 0.96]]] },
    { label: 'LYRA oboe', refKey: 'oboe', base: findLyra('lyra-oboe'), midiFallback: 73,
      knobs: [[LY.BRIGHTNESS, [0.24, 0.34, 0.44]], [LY.EXCITE_HARD, [0.32, 0.42, 0.52]], [LY.BODY, [0.78, 0.88, 0.96]], [LY.NOISE, [0.08, 0.16, 0.24]]] },
    { label: 'LYRA english_horn', refKey: 'english_horn', base: findLyra('lyra-english-horn'), midiFallback: 68,
      knobs: [[LY.BRIGHTNESS, [0.20, 0.28, 0.38]], [LY.EXCITE_HARD, [0.28, 0.38, 0.48]], [LY.BODY, [0.80, 0.90, 0.98]]] },
    { label: 'LYRA clarinet', refKey: 'clarinet', base: findLyra('lyra-clarinet'), midiFallback: 70,
      knobs: [[LY.BRIGHTNESS, [0.24, 0.36, 0.48]], [LY.EXCITE_HARD, [0.32, 0.44, 0.54]], [LY.BODY, [0.78, 0.88, 0.96]], [LY.NOISE, [0.12, 0.20, 0.28]]] },
    { label: 'LYRA violin', refKey: 'violin', base: findLyra('lyra-concert-violin'), midiFallback: 69,
      knobs: [[LY.BRIGHTNESS, [0.26, 0.38, 0.50]], [LY.EXCITE_POS, [0.40, 0.52, 0.64]], [LY.EXCITE_HARD, [0.34, 0.44, 0.54]], [LY.BODY, [0.78, 0.88, 0.96]]] },
    { label: 'LYRA viola', refKey: 'viola', base: findLyra('lyra-viola'), midiFallback: 64,
      knobs: [[LY.BRIGHTNESS, [0.24, 0.34, 0.46]], [LY.EXCITE_POS, [0.40, 0.52, 0.64]], [LY.EXCITE_HARD, [0.34, 0.44, 0.54]], [LY.BODY, [0.78, 0.88, 0.96]]] },
    { label: 'LYRA cello', refKey: 'cello', base: findLyra('lyra-cello'), midiFallback: 55,
      knobs: [[LY.BRIGHTNESS, [0.22, 0.34, 0.46]], [LY.EXCITE_POS, [0.40, 0.52, 0.64]], [LY.EXCITE_HARD, [0.36, 0.46, 0.56]], [LY.BODY, [0.78, 0.88, 0.96]]] },
    { label: 'LYRA trumpet_phys', refKey: 'trumpet', base: { ...findLyra('lyra-trumpet-open'), [LY.PHYS]: 1 }, midiFallback: 70,
      knobs: [[LY.BRIGHTNESS, [0.30, 0.42, 0.54]], [LY.EXCITE_HARD, [0.34, 0.46, 0.58]], [LY.DRIVE, [0.0, 0.14, 0.28]], [LY.BODY, [0.70, 0.84, 0.95]]] },
    { label: 'LYRA trombone_phys', refKey: 'trombone', base: { ...findLyra('lyra-trombone'), [LY.PHYS]: 1 }, midiFallback: 58,
      knobs: [[LY.BRIGHTNESS, [0.20, 0.30, 0.42]], [LY.EXCITE_HARD, [0.28, 0.38, 0.50]], [LY.BODY, [0.76, 0.88, 0.96]]] },
    { label: 'LYRA tuba_phys', refKey: 'tuba', base: { ...findLyra('lyra-tuba'), [LY.PHYS]: 1 }, midiFallback: 46,
      knobs: [[LY.BRIGHTNESS, [0.18, 0.28, 0.40]], [LY.EXCITE_HARD, [0.26, 0.36, 0.48]], [LY.BODY, [0.78, 0.90, 0.98]]] },
  ];

  const out: any[] = [];
  console.log('Model                    |  BaseScore -> BestScore | BaseCent -> BestCent (Ref) | BaseHNR -> BestHNR (Ref) | Changes');
  console.log('-'.repeat(130));

  for (const job of jobs) {
    const matched = clips.filter((c) => c.instrument === job.refKey && c.mute === 'open' && (!job.filter || job.filter(c)));
    if (!matched.length) continue;
    const refBands: Record<string, number> = {};
    for (const [bn] of BANDS) refBands[bn] = median(matched.map((c) => c.profile.bandsDb[bn]));
    const ref: SimpleProfile = {
      centroidHz: median(matched.map((c) => c.profile.centroidHz)),
      spectralTiltDbOct: median(matched.map((c) => c.profile.spectralTiltDbOct)),
      bandsDb: refBands,
      hnrDb: median(matched.map((c) => c.profile.hnrDb)),
      vibratoDepthCents: median(matched.map((c) => c.profile.vibratoDepthCents)),
      oddMinusEvenDb: median(matched.map((c) => c.profile.oddMinusEvenDb)),
    };
    const midi = Math.round(median(matched.map((c) => c.profile.medianMidi)) || job.midiFallback);
    const f0 = 440 * Math.pow(2, (midi - 69) / 12);

    const baseAudio = renderOne(x, job.base, midi);
    const baseProf = quickAnalyze(baseAudio, f0);
    const baseScore = score(ref, baseProf, f0);

    // Coordinate descent (1 full greedy sweep over knobs)
    const cur = { ...job.base };
    let curProf = baseProf;
    let curScore = baseScore;
    const changes: Record<number, number> = {};
    for (const [paramId, vals] of job.knobs) {
      let bestVal = cur[paramId] ?? vals[0]!;
      let bestProf = curProf;
      let bestS = curScore;
      for (const v of vals) {
        if (Math.abs((cur[paramId] ?? -999) - v) < 1e-4) continue;
        const trial = { ...cur, [paramId]: v };
        const tp = quickAnalyze(renderOne(x, trial, midi), f0);
        const ts = score(ref, tp, f0);
        if (ts < bestS - 0.08) {
          bestS = ts;
          bestVal = v;
          bestProf = tp;
        }
      }
      if (Math.abs((cur[paramId] ?? -999) - bestVal) > 1e-4) {
        cur[paramId] = bestVal;
        curProf = bestProf;
        curScore = bestS;
        changes[paramId] = bestVal;
      }
    }

    const deltaStr = Object.entries(changes).map(([k, v]) => `${k}=${v}`).join(', ') || '(already optimal)';
    console.log(
      `${job.label.padEnd(24)} | ${baseScore.toFixed(2).padStart(10)} -> ${curScore.toFixed(2).padStart(9)} | ${Math.round(baseProf.centroidHz).toString().padStart(8)} -> ${Math.round(curProf.centroidHz).toString().padStart(8)} (${String(Math.round(ref.centroidHz)).padStart(4)}) | ${baseProf.hnrDb.toFixed(1).padStart(7)} -> ${curProf.hnrDb.toFixed(1).padStart(7)} (${ref.hnrDb.toFixed(1).padStart(4)}) | ${deltaStr}`,
    );
    out.push({ label: job.label, refKey: job.refKey, midi, n: matched.length, baseScore: Number(baseScore.toFixed(2)), bestScore: Number(curScore.toFixed(2)), ref, baseProf, bestProf: curProf, changes });
  }

  const outFile = process.argv[3];
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });

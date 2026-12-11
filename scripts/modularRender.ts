// Offline renders of Chora Modular ensembles through the shipped wasm, for level calibration
// (scripts/calibrate-modular-levels.ts) and the library tests. Node only.
import { readFileSync } from 'node:fs';
import { compileEnsemble, type Ensemble } from '../services/melos/instruments/modular/patch';
import { macroParams } from '../services/melos/instruments/modular/ensembles';
import '../services/melos/beats/fx/devices'; // registers every Pressing device as a module

export const SR = 48000;
const DSP = '../services/melos/beats/engine/dsp/';
let audioMod: WebAssembly.Module | null = null;
let fxMod: WebAssembly.Module | null = null;
const audio = () => (audioMod ??= new WebAssembly.Module(readFileSync(new URL(DSP + 'plajah_audio.wasm', import.meta.url))));
const fx = () => (fxMod ??= new WebAssembly.Module(readFileSync(new URL(DSP + 'plajah_fx.wasm', import.meta.url))));

export interface Note { on: number; off: number; note: number; vel?: number }

/** A held minor-seventh chord for five seconds (long pads reach sustain), then a short melody. Starts
 *  100 ms in, so a pluck's attack is past the 50 ms that settledPeak skips. */
const LEAD = 4800;
export const CAL_PHRASE: Note[] = [
  { on: 0, off: 240_000, note: 48 }, { on: 0, off: 240_000, note: 51 }, { on: 0, off: 240_000, note: 55 }, { on: 0, off: 240_000, note: 58 },
  { on: 264_000, off: 300_000, note: 60 }, { on: 300_000, off: 336_000, note: 63 }, { on: 336_000, off: 372_000, note: 67 }, { on: 372_000, off: 420_000, note: 70 },
].map((n) => ({ ...n, on: n.on + LEAD, off: n.off + LEAD }));
export const CAL_FRAMES = 456_000 + LEAD;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function renderInstrument(e: Ensemble, notes: Note[] = CAL_PHRASE, frames = CAL_FRAMES): Float32Array {
  const x: any = new WebAssembly.Instance(audio(), {}).exports;
  const eng = x.pa_create(SR);
  const blob = compileEnsemble(e);
  new Float32Array(x.memory.buffer, x.pa_upload_ptr(eng), blob.length).set(blob);
  if (x.pa_modular_load(eng, blob.length) !== 1) throw new Error(`${e.name} did not load`);
  x.pa_set_tempo(eng, 124 / 60);
  x.pa_reset_transport(eng, 0);
  notes.forEach((n, i) => { x.pa_schedule_note_on(eng, n.note, n.vel ?? 0.85, i + 1, n.on); x.pa_schedule_note_off(eng, i + 1, n.off); });
  const out = new Float32Array(frames * 2);
  // The audio engine renders at most MAX_BLOCK (512) frames a call.
  for (let f = 0; f < frames; f += 512) {
    const n = Math.min(512, frames - f);
    x.pa_render(eng, n);
    out.set(new Float32Array(x.memory.buffer, x.pa_out_ptr(eng, 0), n), f);
    out.set(new Float32Array(x.memory.buffer, x.pa_out_ptr(eng, 1), n), frames + f);
  }
  return out;
}

/** Stereo in → the FX ensemble → stereo out ([L…, R…]). */
export function renderFx(e: Ensemble, input: Float32Array, block = 1024): Float32Array {
  const x: any = new WebAssembly.Instance(fx(), {}).exports;
  const h = x.fx_create(60, SR);
  [0, 1, 0, ...Object.values(macroParams(e))].forEach((v, i) => x.fx_set_param(h, i, v));
  x.fx_set_tempo(h, 124);
  const blob = compileEnsemble(e);
  const max = x.fx_max_block();
  x.fx_ir_begin(h, blob.length, 1);
  for (let off = 0; off < blob.length; off += max) {
    const n = Math.min(max, blob.length - off);
    new Float32Array(x.memory.buffer, x.fx_buf(0), n).set(blob.subarray(off, off + n));
    x.fx_ir_write(h, 0, off, n);
  }
  x.fx_ir_end(h);
  const len = input.length;
  block = Math.min(block, max);
  const out = new Float32Array(len * 2);
  for (let f = 0; f < len; f += block) {
    const n = Math.min(block, len - f);
    new Float32Array(x.memory.buffer, x.fx_buf(0), n).set(input.subarray(f, f + n));
    new Float32Array(x.memory.buffer, x.fx_buf(1), n).set(input.subarray(f, f + n));
    x.fx_process(h, n);
    out.set(new Float32Array(x.memory.buffer, x.fx_buf(0), n), f);
    out.set(new Float32Array(x.memory.buffer, x.fx_buf(1), n), len + f);
  }
  x.fx_destroy?.(h);
  return out;
}

// ── test material ────────────────────────────────────────────────────────────

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1; }

/** Two-pole resonator, for formants. */
function resonate(x: Float32Array, hz: number, bw: number, gain: number, into: Float32Array): void {
  const r = Math.exp(-Math.PI * bw / SR), c = 2 * r * Math.cos(2 * Math.PI * hz / SR);
  let y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const y = (1 - r) * x[i] + c * y1 - r * r * y2; y2 = y1; y1 = y; into[i] += gain * y; }
}

/** A sung phrase: a glottal pulse train with vibrato through vowel formants, syllable envelopes and 's' bursts. */
export function vocalish(frames: number): Float32Array {
  const src = new Float32Array(frames), out = new Float32Array(frames), noise = rng(3);
  const notes = [220, 247, 262, 196, 220, 294];
  let ph = 0;
  for (let i = 0; i < frames; i++) {
    const t = i / SR, k = Math.floor(t / 0.5) % notes.length;
    const f0 = notes[k] * (1 + 0.012 * Math.sin(2 * Math.PI * 5.5 * t));
    ph += f0 / SR; if (ph >= 1) ph -= 1;
    src[i] = (ph < 0.4 ? Math.sin(Math.PI * ph / 0.4) : 0) - 0.25 + 0.02 * noise();
  }
  resonate(src, 700, 110, 6, out); resonate(src, 1200, 120, 4, out); resonate(src, 2600, 160, 2, out); resonate(src, 3400, 250, 1, out);
  for (let i = 0; i < frames; i++) {
    const t = (i / SR) % 0.5;
    const env = Math.min(1, t / 0.04) * (t > 0.42 ? Math.max(0, (0.5 - t) / 0.08) : 1);
    const s = t > 0.42 ? 0.05 * noise() * Math.sin(Math.PI * (t - 0.42) / 0.08) : 0;
    out[i] = out[i] * env + s;
  }
  return normalize(out, 0.5);
}

export function guitarish(frames: number): Float32Array {
  const a = new Float32Array(frames), noise = rng(7);
  for (let i = 0; i < frames; i++) {
    const t = (i % 12_000) / SR, f = 110 * (1 + Math.floor(i / 12_000) % 3);
    a[i] = Math.exp(-t * 5) * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.25 * Math.sin(6 * Math.PI * f * t)) + 0.01 * noise();
  }
  return normalize(a, 0.5);
}

export function drumish(frames: number): Float32Array {
  const a = new Float32Array(frames), noise = rng(11), beat = Math.round(SR * 60 / 124);
  for (let i = 0; i < frames; i++) {
    const b = i % beat, t = b / SR, h = (i % (beat >> 1)) / SR;
    const kick = Math.exp(-t * 18) * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-t * 40)) * t);
    a[i] = kick + 0.25 * Math.exp(-h * 60) * noise();
  }
  return normalize(a, 0.5);
}

function normalize(a: Float32Array, peak: number): Float32Array {
  const m = a.reduce((p, v) => Math.max(p, Math.abs(v)), 0) || 1;
  for (let i = 0; i < a.length; i++) a[i] *= peak / m;
  return a;
}

/** What a shelf is calibrated and tested on: voices for the vocal suite, guitar for amp rigs, else a mix. */
export function fxMaterial(shelf: string): Float32Array {
  if (shelf.startsWith('Vocal')) return vocalish(6 * SR);
  if (shelf.startsWith('Amp')) return guitarish(6 * SR);
  return fxProgram();
}

/** Voice, then guitar, then drums, two seconds each. */
export function fxProgram(): Float32Array {
  const n = 2 * SR, out = new Float32Array(3 * n);
  out.set(vocalish(n), 0); out.set(guitarish(n), n); out.set(drumish(n), 2 * n);
  return out;
}

// ── measures ─────────────────────────────────────────────────────────────────

export const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** Peak of a stereo render after its first 50 ms (a device's start-up settle is not the patch's level). */
export function settledPeak(stereo: Float32Array): number {
  const half = stereo.length / 2, skip = Math.round(SR * 0.05);
  let m = 0;
  for (let i = skip; i < half; i++) m = Math.max(m, Math.abs(stereo[i]), Math.abs(stereo[half + i]));
  return m;
}
export const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

/** Loudness of what is playing: the 90th-percentile RMS of 50 ms windows over both channels. */
export function activeRms(stereo: Float32Array): number {
  const half = stereo.length / 2, w = Math.round(SR * 0.05), list: number[] = [];
  for (let f = 0; f + w <= half; f += w) {
    let s = 0;
    for (let i = f; i < f + w; i++) s += stereo[i] * stereo[i] + stereo[half + i] * stereo[half + i];
    list.push(Math.sqrt(s / (2 * w)));
  }
  list.sort((a, b) => a - b);
  return list[Math.floor(list.length * 0.9)] ?? 0;
}

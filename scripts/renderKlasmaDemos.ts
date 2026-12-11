// Render KLASMA demo WAVs from the committed wasm — one file per synth preset family and one per
// slicer program family — and print real-time factors measured in wasm.
//
//   npx tsx scripts/renderKlasmaDemos.ts [outDir]      (default D:/plajah-tmp/klasma-demos)
//
// The slicer source is a break synthesised right here (our own render): nothing third-party.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KLASMA_CATEGORY_ORDER, KLASMA_PRESETS, type KlasmaPreset } from '../services/melos/instruments/klasma/presets';
import { klasmaEngineParams, newKlasmaPatch } from '../services/melos/instruments/klasma/patch';
import { KlasmaSlicer } from '../services/melos/instruments/klasma/slicer';
import { SLICER_PROGRAMS } from '../services/melos/instruments/klasma/slicerPrograms';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DSP = join(ROOT, 'services', 'melos', 'beats', 'engine', 'dsp');
const OUT = process.argv[2] ?? 'D:/plajah-tmp/klasma-demos';
const SR = 48000;
const BLOCK = 128;
mkdirSync(OUT, { recursive: true });

function writeWav(path: string, L: Float32Array, R: Float32Array) {
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = peak > 0.98 ? 0.98 / peak : 1;
  const n = L.length, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g)) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g)) * 32767), 46 + i * 4);
  }
  writeFileSync(path, buf);
  return peak;
}
const concat = (parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

// ── Synth ──────────────────────────────────────────────────────────────────
interface PA {
  memory: WebAssembly.Memory;
  pa_abi_version(): number; pa_create(sr: number): number; pa_destroy(e: number): void;
  pa_out_ptr(e: number, ch: number): number; pa_render(e: number, n: number): void;
  pa_note_on(e: number, note: number, vel: number, id: number, off: number): void; pa_note_off(e: number, id: number): void;
  pa_set_param(e: number, id: number, v: number): void; pa_set_tempo(e: number, bps: number): void;
}

const DNB = new Set(['liquid', 'neuro-dnb', 'jump-up', 'jungle']);
/** Two bars: a riff that shows the preset (held notes for subs/pads, rhythm for basses). */
function phrase(p: KlasmaPreset): { bpm: number; notes: [number, number, number][] } {
  const bpm = p.genres.some((g) => DNB.has(g)) ? 174 : p.genres.includes('glitch-hop') ? 105 : 140;
  const r = p.note;
  if (p.category === 'fx') return { bpm, notes: [[0, 8, r]] };
  if (p.category === 'stab' || p.category === 'lead') return { bpm, notes: [[0, 0.5, r], [0.75, 0.5, r], [1.5, 0.75, r + 3], [3, 0.5, r - 2], [4, 0.5, r], [4.75, 0.5, r], [5.5, 1, r + 5], [7, 0.75, r + 3]] };
  if (p.category === 'sub') return { bpm, notes: [[0, 1.5, r], [2, 1, r], [3.5, 0.5, r + 3], [4, 2, r - 2], [6.5, 1, r]] };
  return { bpm, notes: [[0, 1.5, r], [1.5, 0.5, r], [2, 1.75, r + 3], [4, 0.75, r], [4.75, 0.25, r + 12], [5, 1, r - 2], [6, 2, r]] };
}

async function synthDemos() {
  const mod = await WebAssembly.compile(readFileSync(join(DSP, 'plajah_audio.wasm')));
  const x = (await WebAssembly.instantiate(mod, {})).exports as unknown as PA;
  console.log(`plajah_audio ABI ${x.pa_abi_version()}`);
  let rendered = 0, ms = 0;
  for (const cat of KLASMA_CATEGORY_ORDER) {
    const ls: Float32Array[] = [], rs: Float32Array[] = [];
    const list = KLASMA_PRESETS.filter((p) => p.category === cat);
    for (const p of list) {
      const e = x.pa_create(SR);
      for (const [id, v] of klasmaEngineParams(newKlasmaPatch(p))) x.pa_set_param(e, id, v);
      const { bpm, notes } = phrase(p);
      x.pa_set_tempo(e, bpm / 60);
      const spb = (60 / bpm) * SR;
      const total = Math.round(8 * spb + SR * 0.6);
      const L = new Float32Array(total), R = new Float32Array(total);
      const ev: { f: number; on: boolean; note: number; id: number }[] = [];
      notes.forEach(([b, len, n], i) => { ev.push({ f: Math.round(b * spb), on: true, note: n, id: i + 1 }, { f: Math.round((b + len) * spb), on: false, note: n, id: i + 1 }); });
      ev.sort((a, b) => a.f - b.f || (a.on ? 1 : -1));
      const t0 = performance.now();
      let k = 0;
      for (let o = 0; o < total; o += BLOCK) {
        const n = Math.min(BLOCK, total - o);
        while (k < ev.length && ev[k].f < o + n) {
          const v = ev[k++];
          if (v.on) x.pa_note_on(e, v.note, 0.9, v.id, Math.max(0, v.f - o)); else x.pa_note_off(e, v.id);
        }
        x.pa_render(e, n);
        L.set(new Float32Array(x.memory.buffer, x.pa_out_ptr(e, 0), n), o);
        R.set(new Float32Array(x.memory.buffer, x.pa_out_ptr(e, 1), n), o);
      }
      ms += performance.now() - t0; rendered += total;
      x.pa_destroy(e);
      let bad = false; for (let i = 0; i < total; i++) if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) { bad = true; break; }
      if (bad) throw new Error(`non-finite output in ${p.id}`);
      ls.push(L); rs.push(R);
    }
    const peak = writeWav(join(OUT, `synth-${cat}.wav`), concat(ls), concat(rs));
    console.log(`synth-${cat}.wav  ${list.length} presets  peak ${peak.toFixed(2)}`);
  }
  console.log(`synth: ${(rendered / SR).toFixed(1)} s of audio in ${ms.toFixed(0)} ms (wasm) = ${((rendered / SR) / (ms / 1000)).toFixed(1)}x real time`);
}

// ── Slicer ─────────────────────────────────────────────────────────────────
/** Two bars of a synthesised break at 170 BPM: kick, snare, ghost snares, hats. */
function syntheticBreak(bpm = 170): [Float32Array, Float32Array] {
  const spb = (60 / bpm) * SR, n = Math.round(8 * spb);
  const L = new Float32Array(n);
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1;
  const add = (at: number, f: (t: number) => number, dur: number) => {
    const s = Math.round(at * spb), len = Math.min(Math.round(dur * SR), n - s);
    for (let i = 0; i < len; i++) { const t = i / SR; const fade = i > len - 480 ? (len - i) / 480 : 1; L[s + i] += f(t) * fade; }
  };
  const kick = (t: number) => Math.sin(2 * Math.PI * (45 * t + 90 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 9) * 0.9;
  let hp = 0;
  const snare = (g: number) => (t: number) => { const nz = rnd(); hp = nz - hp * 0.2; return (Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 25) * 0.5 + hp * Math.exp(-t * 14) * 0.5) * g; };
  const hat = (t: number) => { const a = rnd(), b = rnd(); return (a - b) * 0.12 * Math.exp(-t * 60); };
  for (const b of [0, 1.5, 2.5, 4, 5.5]) add(b, kick, 0.5);
  for (const b of [1, 3, 5, 7]) add(b, snare(1), 0.3);
  for (const b of [1.75, 3.75, 6.25, 7.5]) add(b, snare(0.35), 0.2);
  for (let b = 0; b < 8; b += 0.5) add(b, hat, 0.1);
  const R = L.slice();
  return [L, R];
}

async function slicerDemos() {
  const mod = await WebAssembly.compile(readFileSync(join(DSP, 'plajah_fx.wasm')));
  const sl = await KlasmaSlicer.create(SR, mod);
  const [bl, br] = syntheticBreak();
  writeWav(join(OUT, 'slicer-source-break.wav'), bl, br);
  const cats = [...new Set(SLICER_PROGRAMS.map((p) => p.category))];
  let rendered = 0, ms = 0;
  for (const cat of cats) {
    const ls: Float32Array[] = [], rs: Float32Array[] = [];
    const list = SLICER_PROGRAMS.filter((p) => p.category === cat);
    for (const p of list) {
      sl.load(bl, br);
      sl.setSourceTempo(170, 2);
      sl.setSlicing({ mode: 'transient', sensitivity: 0.5 });
      const steps = p.length ?? p.steps.length;
      const t0 = performance.now();
      sl.apply(p, p.bpm);
      if (p.category === 'resample') { sl.resample(steps); sl.apply(SLICER_PROGRAMS.find((q) => q.id === 'ra-think-edit')!, p.bpm); }
      const [L, R] = sl.render(steps * 2, 800);
      ms += performance.now() - t0; rendered += L.length;
      for (let i = 0; i < L.length; i++) if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) throw new Error(`non-finite output in ${p.id}`);
      ls.push(L, new Float32Array(SR / 4)); rs.push(R, new Float32Array(SR / 4));
    }
    const peak = writeWav(join(OUT, `slicer-${cat}.wav`), concat(ls), concat(rs));
    console.log(`slicer-${cat}.wav  ${list.length} programs  peak ${peak.toFixed(2)}`);
  }
  console.log(`slicer: ${(rendered / SR).toFixed(1)} s of audio in ${ms.toFixed(0)} ms (wasm, incl. load + analysis) = ${((rendered / SR) / (ms / 1000)).toFixed(1)}x real time`);
  sl.dispose();
}

await synthDemos();
await slicerDemos();
console.log(`demos → ${OUT}`);

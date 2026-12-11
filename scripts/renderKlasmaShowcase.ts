// A ~40 s KLASMA glitch showcase: a 140 BPM half-time loop (synthesised beat + KLASMA wobble bass),
// played straight, then pushed through slicer programs one bar at a time, with a KLASMA riser and
// impact into a drop. Everything is our own render. Writes the WAV and a cue sheet.
//
//   npx tsx scripts/renderKlasmaShowcase.ts [out.wav]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KLASMA_PRESETS } from '../services/melos/instruments/klasma/presets';
import { klasmaEngineParams, newKlasmaPatch } from '../services/melos/instruments/klasma/patch';
import { KlasmaSlicer, type SlicerProgram } from '../services/melos/instruments/klasma/slicer';
import { SLICER_PROGRAMS } from '../services/melos/instruments/klasma/slicerPrograms';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DSP = join(ROOT, 'services', 'melos', 'beats', 'engine', 'dsp');
const OUT = process.argv[2] ?? 'D:/plajah-tmp/klasma-demos/klasma-glitch-showcase.wav';
const SR = 48000, BPM = 140, SPB = (60 / BPM) * SR, BAR = Math.round(4 * SPB);

// ── KLASMA synth ───────────────────────────────────────────────────────────
interface PA {
  memory: WebAssembly.Memory; pa_create(sr: number): number; pa_destroy(e: number): void; pa_out_ptr(e: number, ch: number): number;
  pa_render(e: number, n: number): void; pa_note_on(e: number, n: number, v: number, id: number, off: number): void;
  pa_note_off(e: number, id: number): void; pa_set_param(e: number, id: number, v: number): void; pa_set_tempo(e: number, bps: number): void;
}
const pa = (await WebAssembly.instantiate(await WebAssembly.compile(readFileSync(join(DSP, 'plajah_audio.wasm'))), {})).exports as unknown as PA;

/** notes: [startBeat, lengthBeats, midi, velocity] */
function synth(presetId: string, beats: number, notes: [number, number, number, number?][]): [Float32Array, Float32Array] {
  const preset = KLASMA_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error(presetId);
  const e = pa.pa_create(SR);
  for (const [id, v] of klasmaEngineParams(newKlasmaPatch(preset))) pa.pa_set_param(e, id, v);
  pa.pa_set_tempo(e, BPM / 60);
  const total = Math.round(beats * SPB), L = new Float32Array(total), R = new Float32Array(total);
  const ev = notes.flatMap(([b, len, n, v = 0.9], i) => [{ f: Math.round(b * SPB), on: true, n, v, id: i + 1 }, { f: Math.round((b + len) * SPB), on: false, n, v, id: i + 1 }]).sort((a, b) => a.f - b.f);
  let k = 0;
  for (let o = 0; o < total; o += 128) {
    const n = Math.min(128, total - o);
    while (k < ev.length && ev[k].f < o + n) { const x = ev[k++]; if (x.on) pa.pa_note_on(e, x.n, x.v, x.id, Math.max(0, x.f - o)); else pa.pa_note_off(e, x.id); }
    pa.pa_render(e, n);
    L.set(new Float32Array(pa.memory.buffer, pa.pa_out_ptr(e, 0), n), o);
    R.set(new Float32Array(pa.memory.buffer, pa.pa_out_ptr(e, 1), n), o);
  }
  pa.pa_destroy(e);
  return [L, R];
}

// ── The loop: half-time beat + wobble bass, one bar ──────────────────────
function beat(): Float32Array {
  const out = new Float32Array(BAR);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1;
  const add = (beatPos: number, f: (t: number) => number, dur: number) => {
    const s = Math.round(beatPos * SPB), len = Math.min(Math.round(dur * SR), BAR - s);
    for (let i = 0; i < len; i++) out[s + i] += f(i / SR) * (i > len - 240 ? (len - i) / 240 : 1);
  };
  const kick = (t: number) => Math.sin(2 * Math.PI * (48 * t + 110 * (1 - Math.exp(-t * 28)) / 28)) * Math.exp(-t * 7) * 0.95;
  let hp = 0;
  const snare = (t: number) => { const n = rnd(); hp = n - 0.3 * hp; return (Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 22) * 0.55 + hp * Math.exp(-t * 11) * 0.6); };
  const hat = (g: number) => (t: number) => (rnd() - rnd()) * 0.1 * g * Math.exp(-t * 70);
  add(0, kick, 0.6); add(2.75, kick, 0.4);
  add(2, snare, 0.35);
  for (let b = 0; b < 4; b += 0.5) add(b, hat(b % 1 ? 1 : 0.6), 0.08);
  add(3.75, hat(1.2), 0.05);
  return out;
}
const [bassL, bassR] = synth('wob-classic-18', 4, [[0, 1.75, 31], [2, 0.5, 31], [2.75, 1.25, 34]]);
const drums = beat();
const loopL = new Float32Array(BAR), loopR = new Float32Array(BAR);
for (let i = 0; i < BAR; i++) { loopL[i] = drums[i] * 0.85 + bassL[i] * 0.75; loopR[i] = drums[i] * 0.85 + bassR[i] * 0.75; }

// ── Slicer ───────────────────────────────────────────────────────────────
const sl = await KlasmaSlicer.create(SR, await WebAssembly.compile(readFileSync(join(DSP, 'plajah_fx.wasm'))));
const prog = (id: string) => { const p = SLICER_PROGRAMS.find((x) => x.id === id); if (!p) throw new Error(id); return p; };
const straight: SlicerProgram = { id: 'straight', name: 'The loop, untouched', category: 'stutter', genres: [], description: '', bpm: BPM, steps: Array.from({ length: 16 }, () => ({ act: 'play' as const })) };
function chop(p: SlicerProgram, bars = 1): [Float32Array, Float32Array] {
  sl.load(loopL, loopR);
  sl.setSourceTempo(BPM, 1);
  sl.setSlicing({ mode: 'transient', sensitivity: 0.55 });
  sl.apply(p, BPM);
  return sl.render(16 * bars, 0);
}

const plan: [string, SlicerProgram, number][] = [
  ['The loop, untouched', straight, 2],
  ['Stutter roll 1/16 → 1/64 on the last beat', prog('st-end-roll'), 1],
  ['Bit-crush steps, depth falling 8 → 3 bits', prog('fx-crush-steps'), 1],
  ['1/8-triplet repeats', prog('st-triplet-stab'), 1],
  ['Tape stop on the last beat', prog('tp-stop-beat'), 1],
  ['Ring-mod chatter, a new frequency each step', prog('fx-ring-chatter'), 1],
  ['Reverse-snare suck-ins', prog('ra-reverse-tails'), 1],
  ['Frozen snare cloud', prog('gr-freeze-snare'), 1],
  ['Gated stutter tightening to 1/64', prog('gt-stutter-gate'), 1],
  ['Half-time, then double-time', prog('ts-switch'), 1],
  ['Build: rolls climbing two octaves + KLASMA riser', prog('st-pitch-riser'), 2],
  ['Drop: impact + the loop', straight, 1],
  ['Shuffled slices', prog('ra-shuffle-heavy'), 1],
  ['Chaos stack: crush, shifter, delay throw, reverse', prog('fx-stack-chaos'), 1],
  ['Machine-gun 1/32 bursts', prog('st-sixteenth-machine'), 1],
  ['Full-bar tape power-down', prog('tp-stop-bar'), 1],
];
const bars = plan.reduce((a, [, , b]) => a + b, 0);
const total = bars * BAR + SR * 2;
const L = new Float32Array(total), R = new Float32Array(total);
const mixIn = (src: [Float32Array, Float32Array], at: number, g = 1) => { for (let i = 0; i < src[0].length && at + i < total; i++) { L[at + i] += src[0][i] * g; R[at + i] += src[1][i] * g; } };

const cues: string[] = [];
let at = 0;
const t0 = performance.now();
for (const [label, p, b] of plan) {
  cues.push(`${(at / SR).toFixed(1).padStart(5)} s  ${label}`);
  mixIn(chop(p, b), at, p.id === 'st-pitch-riser' ? 0.42 : 1); // the climbing roll is dense: sit it under the drop
  if (p.id === 'st-pitch-riser') {
    mixIn(synth('fx-riser-2-dnb', 8, [[0, 8, 60, 0.9]]), at, 0.22);
    mixIn(synth('fx-sweep-fast', 4, [[4, 0.1, 60, 0.9]]), at + 4 * Math.round(SPB) - Math.round(SPB / 2), 0.4);
  }
  if (label.startsWith('Drop')) mixIn(synth('fx-impact', 8, [[0, 0.1, 36, 1]]), at, 1.3);
  at += b * BAR;
}
const ms = performance.now() - t0;

let peak = 0; for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 1.5 / peak; // drive into the tanh a little: louder, peaks still soft-limited
const buf = Buffer.alloc(44 + total * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(total * 4, 40);
for (let i = 0; i < total; i++) { buf.writeInt16LE(Math.round(Math.tanh(L[i] * g) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * g) * 32767), 46 + i * 4); }
writeFileSync(OUT, buf);
writeFileSync(OUT.replace(/\.wav$/, '.cues.txt'), `KLASMA glitch showcase — ${BPM} BPM, ${(total / SR).toFixed(1)} s\n\n${cues.join('\n')}\n`);
console.log(cues.join('\n'));
console.log(`${(total / SR).toFixed(1)} s → ${OUT}  (glitch passes rendered in ${ms.toFixed(0)} ms; source peak ${peak.toFixed(2)})`);
sl.dispose();

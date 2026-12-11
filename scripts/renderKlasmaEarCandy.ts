// KLASMA ear-candy demo (~41 s, 140 BPM): glitter + arps + sheen intro, a laser/chirp build, a drop
// with a glitching growl, zaps and data bleeps, then the drop loop through the new computer-glitch
// slicer programs, and an arp outro. Everything is our own render. Writes the WAV and a cue sheet.
//
//   npx tsx scripts/renderKlasmaEarCandy.ts [out.wav]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KLASMA_PRESETS } from '../services/melos/instruments/klasma/presets';
import { klasmaEngineParams, newKlasmaPatch } from '../services/melos/instruments/klasma/patch';
import { KlasmaSlicer, type SlicerProgram } from '../services/melos/instruments/klasma/slicer';
import { SLICER_PROGRAMS } from '../services/melos/instruments/klasma/slicerPrograms';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DSP = join(ROOT, 'services', 'melos', 'beats', 'engine', 'dsp');
const OUT = process.argv[2] ?? 'D:/plajah-tmp/klasma-demos/klasma-ear-candy.wav';
const SR = 48000, BPM = 140, SPB = (60 / BPM) * SR, BAR = Math.round(4 * SPB);
type St = [Float32Array, Float32Array];

interface PA {
  memory: WebAssembly.Memory; pa_create(sr: number): number; pa_destroy(e: number): void; pa_out_ptr(e: number, ch: number): number;
  pa_render(e: number, n: number): void; pa_note_on(e: number, n: number, v: number, id: number, off: number): void;
  pa_note_off(e: number, id: number): void; pa_set_param(e: number, id: number, v: number): void; pa_set_tempo(e: number, bps: number): void;
}
const pa = (await WebAssembly.instantiate(await WebAssembly.compile(readFileSync(join(DSP, 'plajah_audio.wasm'))), {})).exports as unknown as PA;

/** Render a KLASMA preset. notes: [startBeat, lengthBeats, midi, velocity?]. Starts on the song grid at `atBeat`. */
function synth(presetId: string, beats: number, notes: [number, number, number, number?][], tail = 2): St {
  const preset = KLASMA_PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error(presetId);
  const e = pa.pa_create(SR);
  for (const [id, v] of klasmaEngineParams(newKlasmaPatch(preset))) pa.pa_set_param(e, id, v);
  pa.pa_set_tempo(e, BPM / 60);
  const total = Math.round((beats + tail) * SPB), L = new Float32Array(total), R = new Float32Array(total);
  const ev = notes.flatMap(([b, len, n, v = 0.9], i) => [{ f: Math.round(b * SPB), on: true, n, v, id: i + 1 }, { f: Math.round((b + len) * SPB), on: false, n, v, id: i + 1 }]).sort((a, b) => a.f - b.f || (a.on ? 1 : -1));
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

// ── Drums (synthesised) ─────────────────────────────────────────────────────
function drums(bars: number, style: 'half' | 'four' | 'build'): St {
  const n = bars * BAR, L = new Float32Array(n), R = new Float32Array(n);
  let seed = 9; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1;
  const add = (beat: number, f: (t: number) => number, dur: number, pan = 0, g = 1) => {
    const s = Math.round(beat * SPB), len = Math.min(Math.round(dur * SR), n - s);
    for (let i = 0; i < len; i++) { const v = f(i / SR) * g * (i > len - 200 ? (len - i) / 200 : 1); L[s + i] += v * (1 - pan); R[s + i] += v * (1 + pan); }
  };
  const kick = (t: number) => Math.sin(2 * Math.PI * (50 * t + 120 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 6.5) + (t < 0.003 ? (1 - t / 0.003) * 0.3 : 0);
  let hp = 0; const snare = (t: number) => { const x = rnd(); hp = x - 0.35 * hp; return Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 20) * 0.5 + hp * Math.exp(-t * 10) * 0.55; };
  const clap = (t: number) => { const x = rnd(); const bursts = [0, 0.009, 0.018].reduce((a, o) => a + (t >= o ? Math.exp(-(t - o) * 90) : 0), 0); return x * (bursts * 0.35 + Math.exp(-t * 14) * 0.25); };
  const hat = (d: number) => (t: number) => (rnd() - rnd()) * 0.08 * Math.exp(-t * d);
  for (let b = 0; b < bars * 4; b++) {
    const beat = b % 4;
    if (style === 'four') { add(b, kick, 0.5, 0, 0.9); add(b + 0.5, hat(18), 0.15, 0.2); if (beat % 2) add(b, clap, 0.3, 0, 0.9); }
    if (style === 'half') { if (beat === 0) add(b, kick, 0.6); if (beat === 2) { add(b, snare, 0.35); add(b, clap, 0.3, 0, 0.6); } if (beat === 3) add(b + 0.5, kick, 0.4, 0, 0.8); }
    if (style === 'build') { const sub = b < bars * 2 ? 1 : b < bars * 3 ? 2 : 4; for (let k = 0; k < sub; k++) add(b + k / sub, snare, 0.2, 0, 0.35 + 0.5 * (b / (bars * 4))); }
    for (let h = 0; h < 4; h++) if (style !== 'build') add(b + h / 4, hat(60), 0.06, h % 2 ? 0.3 : -0.3, h % 2 ? 1 : 0.6);
  }
  return [L, R];
}

// ── Mix bus ─────────────────────────────────────────────────────────────────
const plan: { label: string; bars: number }[] = [];
const sec = (label: string, bars: number) => { const at = plan.reduce((a, s) => a + s.bars, 0) * BAR; plan.push({ label, bars }); return at; };
const intro = sec('Intro: glitter, trance-pluck arp, supersaw sheen, shimmer bells', 4);
const build = sec('Build: sparkle riser, snare roll, chirps, dive-bomb laser', 2);
const drop = sec('Drop: stutter growl (its own Glitch engine), zaps, laser guns, data bleeps', 4);
const progIds = ['gl-buffer-stutter', 'gl-pitch-blips', 'gl-chirps', 'gl-laser-roll', 'gl-zap-hits', 'gl-bitstream', 'gl-data-mosh', 'gl-chip-shift', 'gl-slice-arp', 'gl-sheen-throw'];
const glitchAt = sec('Slicer: the drop loop through ten computer-glitch programs (one bar each)', progIds.length);
const outro = sec('Outro: hyper chirp arp, broken arp, star dust, shimmer bell', 4);
const total = plan.reduce((a, s) => a + s.bars, 0) * BAR + SR * 3;
const L = new Float32Array(total), R = new Float32Array(total);
const mix = (src: St, at: number, g = 1) => { for (let i = 0; i < src[0].length && at + i < total; i++) { L[at + i] += src[0][i] * g; R[at + i] += src[1][i] * g; } };
const beatsOf = (bars: number) => bars * 4;
const t0 = performance.now();

// Chords: Am – F – C – G (root notes for the arps / chords).
const prog4 = [57, 53, 48, 55];

// Intro
mix(synth('fx-glitter', 16, [[0, 16, 76]]), intro, 0.5);
mix(synth('arp-trance-pluck', 16, prog4.map((n, i) => [i * 4, 4, n + 12] as [number, number, number])), intro, 0.55);
mix(synth('lead-supersaw-sheen', 16, prog4.flatMap((n, i) => [[i * 4, 3.9, n] as [number, number, number], [i * 4, 3.9, n + 7] as [number, number, number]])), intro, 0.22);
mix(synth('lead-shimmer-bell', 16, [[2, 1, 81], [6, 1, 77], [10, 1, 79], [14, 1, 83]]), intro, 0.35);
mix(drums(2, 'four'), intro + 2 * BAR, 0.55);

// Build
mix(synth('fx-sparkle-riser', 8, [[0, 8, 60]]), build, 0.5);
mix(drums(2, 'build'), build, 0.8);
mix(synth('fx-chirp', 8, [3, 3.5, 7, 7.25, 7.5, 7.75].map((b, i) => [b, 0.2, 72 + i * 2] as [number, number, number])), build, 0.45);
mix(synth('fx-laser-dive', 8, [[6, 2, 72]]), build, 0.5);
mix(synth('arp-trance-pluck', 8, [[0, 8, 69]]), build, 0.35);

// Drop (half-time, 4 bars)
const dropDrums = drums(4, 'half');
const bassNotes: [number, number, number][] = [[0, 1.5, 33], [2, 0.5, 33], [2.75, 1, 36], [4, 1.5, 29], [6, 0.5, 29], [6.75, 1, 31], [8, 1.5, 24], [10, 0.5, 24], [10.75, 1, 28], [12, 1.5, 31], [14, 0.5, 31], [14.75, 1.25, 34]];
const bass = synth('glitch-stutter-growl', 16, bassNotes, 1);
mix(dropDrums, drop, 0.9);
mix(bass, drop, 0.6);
mix(synth('fx-impact', 4, [[0, 0.1, 33, 1]]), drop, 0.8);
mix(synth('fx-zap', 16, [1.5, 3.5, 5.5, 7.5, 9.5, 11.5, 13.5].map((b, i) => [b, 0.2, 84 - (i % 3) * 5] as [number, number, number])), drop, 0.45);
mix(synth('fx-laser-gun', 16, [[7, 0.25, 88], [7.25, 0.25, 86], [7.5, 0.25, 84], [7.75, 0.25, 81], [15, 0.25, 88], [15.25, 0.25, 84], [15.5, 0.25, 81], [15.75, 0.25, 76]]), drop, 0.4);
mix(synth('glitch-data-bleeps', 16, [[8, 4, 76]]), drop, 0.45);

// Slicer: one bar of the drop (drums + bass) as the loop
const loopL = new Float32Array(BAR), loopR = new Float32Array(BAR);
for (let i = 0; i < BAR; i++) { loopL[i] = dropDrums[0][i] * 0.9 + bass[0][i] * 0.6; loopR[i] = dropDrums[1][i] * 0.9 + bass[1][i] * 0.6; }
const sl = await KlasmaSlicer.create(SR, await WebAssembly.compile(readFileSync(join(DSP, 'plajah_fx.wasm'))));
progIds.forEach((id, k) => {
  const p = SLICER_PROGRAMS.find((x) => x.id === id) as SlicerProgram;
  sl.load(loopL, loopR); sl.setSourceTempo(BPM, 1); sl.setSlicing({ mode: 'transient', sensitivity: 0.55 }); sl.apply(p, BPM);
  mix(sl.render(16, 0), glitchAt + k * BAR);
});
mix(synth('fx-zap', 4, [[0, 0.2, 84]]), glitchAt + 4 * BAR, 0.4);
mix(synth('fx-robot-bird', 4, [[3, 0.1, 84], [3.25, 0.1, 88], [3.5, 0.1, 91]]), glitchAt + 2 * BAR, 0.4);

// Outro
mix(synth('arp-hyperpop-chirp', 16, prog4.map((n, i) => [i * 4, 4, n + 12] as [number, number, number]), 3), outro, 0.4);
mix(synth('glitch-broken-arp', 16, prog4.map((n, i) => [i * 4, 4, n] as [number, number, number]), 2), outro, 0.3);
mix(synth('fx-star-dust', 16, [[0, 16, 79]], 3), outro, 0.4);
mix(synth('lead-shimmer-bell', 16, [[14, 2, 81]], 4), outro, 0.45);
mix(drums(2, 'four'), outro, 0.45);
const ms = performance.now() - t0;
sl.dispose();

let peak = 0; for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const g = 1.35 / peak;
const buf = Buffer.alloc(44 + total * 4);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(total * 4, 40);
for (let i = 0; i < total; i++) { buf.writeInt16LE(Math.round(Math.tanh(L[i] * g) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * g) * 32767), 46 + i * 4); }
writeFileSync(OUT, buf);
let at = 0; const cues: string[] = [];
for (const s of plan) {
  if (s.label.startsWith('Slicer')) progIds.forEach((id, k) => cues.push(`${((at + k * BAR) / SR).toFixed(1).padStart(5)} s  slicer: ${SLICER_PROGRAMS.find((p) => p.id === id)!.name}`));
  else cues.push(`${(at / SR).toFixed(1).padStart(5)} s  ${s.label}`);
  at += s.bars * BAR;
}
writeFileSync(OUT.replace(/\.wav$/, '.cues.txt'), `KLASMA ear candy — ${BPM} BPM, ${(total / SR).toFixed(1)} s\n\n${cues.join('\n')}\n`);
console.log(cues.join('\n'));
console.log(`${(total / SR).toFixed(1)} s → ${OUT}  (rendered in ${ms.toFixed(0)} ms; source peak ${peak.toFixed(2)})`);

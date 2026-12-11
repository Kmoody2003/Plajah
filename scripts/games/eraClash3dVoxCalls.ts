/**
 * Era Clash 3D: the human voices in the road, fight and boss cues (Kenne 2026-12-11: "use some of the new
 * VOX instrument to add some human phrasing", "more diverse expression and emotions"). renderGroove does not
 * bounce VOX, so each cue's voices are rendered here on the cue's own timeline and written as `<cue>-vox`
 * next to the lab's bounces; buildEraClashAudio.ts score3d mixes them in at the cue's `mix.vox` and puts
 * them on the adaptive `lead` layer.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/games/eraClash3dVoxCalls.ts [3d-explore 3d-combat 3d-boss]
 *
 * The writing (second take, after Kenne asked for something more powerful and low): a low men's chorus,
 * basses (D2) and baritones (D3) in octaves, wordless, no held drone, singing each cue's own theme:
 *  · 3d-explore: the road theme, broad and legato, in the koto theme and the peak.
 *  · 3d-combat: the call theme as a marcato war chant over the strings sections and the tutti.
 *  · 3d-boss: the same, bigger, over the theme and the tutti; hushed in the lament.
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderVoice, VOICE_SR, type VNote, type VoiceParams, type Vowel } from '../../services/melos/instruments/voice/engine';
import { ensembleJobs, mixJob, type Section } from '../../services/melos/instruments/voice/ensemble';
import { room } from '../../services/melos/instruments/voice/room';
import { BOSS, COMBAT, CT1, CT2, EXPLORE, ROAD_T1, score3dTimeline, type Score3dCue } from '../../services/melos/eraClash3dScore';

const CACHE = process.env.ERACLASH_AUDIO_CACHE || 'D:/Plajah Runtime/cache/era-clash-audio';
const BOUNCE = path.join(CACHE, 'bounce');
const OUT_SR = 48000;
const ANCHOR = 0.05; // renderGroove's lead-in before beat 0

const NOTE: Record<string, number> = { C: 0, D: 2, Eb: 3, E: 4, F: 5, G: 7, A: 9, Bb: 10, B: 11 };
/** "D5:1.5 r:1" → cents above D4 (the woman's tonic), length in beats */
function line(src: string): { beat: number; len: number; cents: number | null }[] {
  let b = 0;
  return src.split(/\s+/).filter(Boolean).map((tok) => {
    const [n, l] = tok.split(':');
    const len = Number(l);
    const m = /^([A-G]b?)(\d)$/.exec(n);
    const out = { beat: b, len, cents: m ? (NOTE[m[1]] + 12 * (Number(m[2]) + 1) - 62) * 100 : null };
    b += len;
    return out;
  });
}

/** the cue's timeline with the second body's " (loop)" names folded, so a part lands in both passes (the game loops the second) */
const timeline = (c: Score3dCue) => score3dTimeline(c).map((s) => ({ ...s, name: s.name.replace(/ \(loop\)$/, '') }));
function sectionAt(c: Score3dCue, name: RegExp) {
  return timeline(c).filter((s) => name.test(s.name));
}

function render(id: string, sections: Section[], seconds: number, wet: number) {
  const t0 = Date.now();
  const N = Math.ceil(seconds * VOICE_SR);
  let L = new Float32Array(N), R = new Float32Array(N);
  const jobs = ensembleJobs(sections, 53);
  jobs.forEach((j, i) => { mixJob(j, renderVoice(j.notes, j.params, seconds, j.seed), L, R); process.stdout.write(`\r  ${id}: voice ${i + 1}/${jobs.length}`); });
  [L, R] = room(L, R, wet, 0.82, 0.4);
  const M = Math.floor((N / VOICE_SR) * OUT_SR);
  const cr = (x: Float32Array, p: number) => {
    const i = Math.floor(p), f = p - i, a = x[Math.max(0, i - 1)], b = x[i] ?? 0, c = x[i + 1] ?? 0, d = x[i + 2] ?? 0;
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  };
  const inter = new Float32Array(M * 2);
  let pk = 0, ss = 0, cnt = 0;
  for (let k = 0; k < M; k++) {
    const p = (k * VOICE_SR) / OUT_SR;
    inter[2 * k] = cr(L, p); inter[2 * k + 1] = cr(R, p);
    const m = Math.max(Math.abs(inter[2 * k]), Math.abs(inter[2 * k + 1]));
    pk = Math.max(pk, m);
    if (m > 1e-4) { ss += inter[2 * k] ** 2; cnt++; }
  }
  // level: the RMS while singing to -20 dBFS (a peak target would let one shout set the level); the cue's mix.vox sets the mix
  const rms = Math.sqrt(ss / Math.max(1, cnt));
  const g = Math.min(0.1 / Math.max(1e-6, rms), 0.5 / Math.max(1e-6, pk));
  for (let k = 0; k < inter.length; k++) inter[k] *= g;
  fs.mkdirSync(BOUNCE, { recursive: true });
  fs.writeFileSync(path.join(BOUNCE, `${id}-vox.f32`), Buffer.from(inter.buffer));
  fs.writeFileSync(path.join(BOUNCE, `${id}-vox.json`), JSON.stringify({ name: `${id}-vox`, sampleRate: OUT_SR, channels: 2, frames: M, at: new Date().toISOString(), voices: jobs.length }));
  console.log(`\n${id}-vox: ${jobs.length} voices, ${(M / OUT_SR).toFixed(1)} s, gain ${(20 * Math.log10(g)).toFixed(1)} dB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

const total = (c: Score3dCue) => { const tl = score3dTimeline(c); return tl[tl.length - 1].t1 + 4; };

/* Kenne 2026-12-11 on the first take (a woman's road theme, shouted kakegoe): "the voice sounds realistic but
   it's a weird composition choice; it can be louder, something more powerful and low register". So every cue
   now has a low men's chorus, basses and baritones, singing the cue's own theme in octaves, marcato in the
   fights (a war chant on the taiko's theme), broad and legato on the road, hushed in the boss's lament. */
const LOW: Partial<VoiceParams> = { oq: 0.46, sq: 3.0, tiltHz: 3800, jitter: 0.007, shimmer: 0.045, drift: 6, vibRate: 5.0, vibExt: 12, vibDelay: 0.5, singer: 0.45, aspiration: 0.08, attack: 0.05, release: 0.18, bloom: 0.15, phraseArc: 0.35 };
const BASSES: Partial<VoiceParams> = { ...LOW, tonicHz: 73.42, tract: 0.95 };   // D2
const BARIS: Partial<VoiceParams> = { ...LOW, tonicHz: 146.83, tract: 1.0 };    // D3

/** the theme sung by the men: `drop` semitones under the written line, cents above the section's tonic */
function chant(c: Score3dCue, src: string, at: number, loud: number, marcato: boolean): VNote[] {
  const spb = 60 / c.bpm;
  const ns = line(src).filter((n) => n.cents !== null);
  return ns.map((n, i): VNote => {
    const nextGap = i === ns.length - 1 ? 9 : ns[i + 1].beat - (n.beat + n.len);
    const phraseStart = i === 0 || n.beat % 4 === 0;
    const d = n.len * spb * (nextGap > 0.01 ? 0.8 : marcato ? 0.88 : 0.98);
    const v: Vowel = marcato ? (i % 3 === 2 ? 'o' : 'a') : (i % 4 === 3 ? 'u' : 'o');
    const accent = n.beat % 4 === 0 ? 1 : 0.86;
    return {
      t: ANCHOR + at + n.beat * spb, d, c: n.cents as number, v, // cents from D4; the basses' tonic is D2 and the baritones' D3, so the drop is in the tonic
      a: Math.min(1, loud * accent), glide: marcato ? 0 : 0.08,
      pre: marcato && phraseStart ? 'h' : undefined, style: marcato ? (phraseStart ? 'marcato' : 'accent') : 'legato',
      orn: d > 0.8 ? [{ k: 'scoop', c: 80, d: 0.08 }] : undefined, rough: marcato ? 0.12 : 0.04,
      onset: marcato ? 'hard' : 'soft',
    };
  });
}
function men(notes: () => VNote[], n: number, gain: number): Section[] {
  return [
    { notes: notes(), params: BASSES, voices: n, detune: 11, scatter: 0.025, tractSpread: 0.035, pan: 0.7, gain },
    { notes: notes(), params: BARIS, voices: n, detune: 12, scatter: 0.025, tractSpread: 0.04, pan: 0.8, gain: gain * 0.8 },
  ];
}
const take = (c: Score3dCue, parts: [RegExp, string][], marcato: boolean, loud: number) => () =>
  parts.flatMap(([re, src]) => sectionAt(c, re).flatMap((s) => chant(c, src, s.t0, loud, marcato)));

function explore() {
  const c = EXPLORE;
  render(c.id, men(take(c, [[/^Koto theme$/, ROAD_T1], [/^Peak$/, ROAD_T1]], false, 0.6), 5, 1), total(c), 0.3);
}
function combat() {
  const c = COMBAT;
  render(c.id, men(take(c, [[/^Theme \+ strings$/, CT1], [/^Answer \+ strings$/, CT2], [/^Tutti$/, CT1], [/^Tutti · into the call$/, CT2]], true, 0.8), 6, 1), total(c), 0.22);
}
function boss() {
  const c = BOSS;
  const war = take(c, [[/^Theme$/, CT1], [/^Tutti theme$/, CT1], [/^Tutti answer$/, CT2]], true, 0.85);
  const lament = take(c, [[/^Lament · road theme$/, 'D4:2 A4:4 C5:2  D5:3 Eb5:1 D5:2 C5:2']], false, 0.5);
  render(c.id, [...men(war, 8, 1), ...men(lament, 4, 0.7)], total(c), 0.24);
}

const want = process.argv.slice(2);
const run: Record<string, () => void> = { '3d-explore': explore, '3d-combat': combat, '3d-boss': boss };
for (const [id, f] of Object.entries(run)) if (!want.length || want.includes(id)) f();

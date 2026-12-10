/**
 * Era Clash 3D, 3d-shrine: the VOX choir stem. renderGroove does not bounce VOX yet (render.ts counts it
 * as skipped), so the choir is rendered here, offline, on the cue's own timeline, and written next to
 * the lab's bounces as `3d-shrine-vox` for buildEraClashAudio.ts score3d to mix in.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/games/eraClash3dVox.ts
 *
 * The writing: no words, no held drone. Low men (basses on the strings' moving bass, baritones a
 * fifth or so above) breathe one slow chord tone per bar in legato chains, a hum in the first and last
 * phrase... an "oo" to open, an open "o" in the middle, a hum to close; six women join on a soft "u" for the third phrase, when the
 * strings take the theme. Sung as melody with phrase arcs, breaths and per-singer spread, because VOX
 * reads as a synth when it recites at even timing (Kenne's A/B, 2026-12-10).
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderVoice, VOICE_SR, type VNote, type VoiceParams, type Vowel } from '../../services/melos/instruments/voice/engine';
import { ensembleJobs, mixJob, type Section } from '../../services/melos/instruments/voice/ensemble';
import { room } from '../../services/melos/instruments/voice/room';
import { SHRINE, score3dTimeline } from '../../services/melos/eraClash3dScore';

const CACHE = process.env.ERACLASH_AUDIO_CACHE || 'D:/Plajah Runtime/cache/era-clash-audio';
const BOUNCE = path.join(CACHE, 'bounce');
const OUT_SR = 48000;
/** renderGroove's lead-in before beat 0 (render.ts `anchor`); the stems line up on it. */
const ANCHOR = 0.05;

// Choir voicing (the VOX massive-choir settings: open quotient, tilt, vibrato that waits).
const MALE: Partial<VoiceParams> = { oq: 0.55, sq: 2.5, tiltHz: 3600, jitter: 0.005, shimmer: 0.035, drift: 6, vibRate: 5.0, vibExt: 14, vibDelay: 0.9, singer: 0.25, aspiration: 0.12, attack: 0.45, release: 0.8, bloom: 0.2, phraseArc: 0.4 };
const FEMALE: Partial<VoiceParams> = { ...MALE, tract: 1.17, oq: 0.64, tiltHz: 4000, aspiration: 0.18, vibExt: 16 };

// Cents above each section's tonic (D yo: D 0, E 200, G 500, A 700, B 900), one per bar.
const BASS = [1200, 1200, 900, 700];       // over D2: D3 D3 B2 A2 (the strings' roots move under it)
const BARI = [700, 500, 500, 200];         // over D3: A3 G3 G3 E3
const ALTO = [200, 0, -300, -500];         // over D4: E4 D4 B3 A3

const tl = score3dTimeline(SHRINE);
const total = tl[tl.length - 1].t1 + 4; // the tail rings
const bar = (4 * 60) / SHRINE.bpm;

function line(cents: number[], vowelFor: (key: string) => Vowel | null, loud: number, only?: (key: string) => boolean): VNote[] {
  const out: VNote[] = [];
  for (const s of tl) {
    if (!s.key.startsWith('b') || (only && !only(s.key))) continue;
    const v = vowelFor(s.key);
    if (!v) continue;
    for (let b = 0; b < s.bars; b++) {
      const first = b === 0, last = b === s.bars - 1;
      const t = ANCHOR + s.t0 + b * bar + (first ? 0.25 : 0);
      // a breath at the end of the phrase (bar 4), legato glides inside it
      const d = bar - (first ? 0.25 : 0) - (last ? 0.7 : 0);
      out.push({ t, d, c: cents[b % cents.length], v, a: Math.min(1, loud * (VOWEL_PUSH[v] ?? 1) * (b === 1 || b === 2 ? 1 : 0.85)), glide: first ? 0 : 0.35, onset: first ? 'breathy' : undefined });
    }
  }
  // the tail: one soft hum on D/A
  const tail = tl[tl.length - 1];
  out.push({ t: ANCHOR + tail.t0 + 0.25, d: bar * 2, c: cents[0], v: 'm', a: Math.min(1, loud * 1.1), onset: 'breathy' });
  return out;
}

// "oo" to open, "oh" in the middle, the hum to close: a hum alone measured ~10 dB under the vowels, so it sings harder
const menVowel = (k: string): Vowel => (k === 'b0' ? 'u' : k === 'b3' ? 'm' : 'o');
const VOWEL_PUSH: Partial<Record<Vowel, number>> = { m: 1.55, u: 1.2 };
const sections: Section[] = [
  { notes: line(BASS, menVowel, 0.6), params: { ...MALE, tonicHz: 73.42, tract: 0.96 }, voices: 4, detune: 9, scatter: 0.05, tractSpread: 0.035, pan: 0.55, gain: 1.0 },
  { notes: line(BARI, menVowel, 0.55), params: { ...MALE, tonicHz: 146.83 }, voices: 4, detune: 10, scatter: 0.05, tractSpread: 0.04, pan: 0.8, gain: 0.8 },
  { notes: line(ALTO, () => 'u', 0.45, (k) => k === 'b2').filter((n) => n.v === 'u'), params: { ...FEMALE, tonicHz: 293.66 }, voices: 6, detune: 10, scatter: 0.05, tractSpread: 0.04, pan: 0.9, gain: 0.55 },
];

const t0 = Date.now();
const N = Math.ceil(total * VOICE_SR);
let L = new Float32Array(N), R = new Float32Array(N);
const jobs = ensembleJobs(sections, 31);
jobs.forEach((j, i) => {
  mixJob(j, renderVoice(j.notes, j.params, total, j.seed), L, R);
  process.stdout.write(`\r  singer ${i + 1}/${jobs.length} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
});
[L, R] = room(L, R, 0.3, 0.88, 0.4);

// 44.1 → 48 kHz (Catmull-Rom; the choir has little above 6 kHz)
const M = Math.floor((N / VOICE_SR) * OUT_SR);
const outL = new Float32Array(M), outR = new Float32Array(M);
const cr = (x: Float32Array, p: number) => {
  const i = Math.floor(p), f = p - i, a = x[Math.max(0, i - 1)], b = x[i] ?? 0, c = x[i + 1] ?? 0, d = x[i + 2] ?? 0;
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
};
let pk = 0;
for (let k = 0; k < M; k++) { const p = (k * VOICE_SR) / OUT_SR; outL[k] = cr(L, p); outR[k] = cr(R, p); pk = Math.max(pk, Math.abs(outL[k]), Math.abs(outR[k])); }
// level: peak to -12 dBFS; the build script sets the mix level (SHRINE.mix.vox)
const g = pk > 0 ? 0.25 / pk : 1;
const inter = new Float32Array(M * 2);
for (let k = 0; k < M; k++) { inter[2 * k] = outL[k] * g; inter[2 * k + 1] = outR[k] * g; }
fs.mkdirSync(BOUNCE, { recursive: true });
fs.writeFileSync(path.join(BOUNCE, '3d-shrine-vox.f32'), Buffer.from(inter.buffer));
fs.writeFileSync(path.join(BOUNCE, '3d-shrine-vox.json'), JSON.stringify({ name: '3d-shrine-vox', sampleRate: OUT_SR, channels: 2, frames: M, at: new Date().toISOString(), singers: jobs.length }));
console.log(`\n3d-shrine-vox: ${jobs.length} singers, ${(M / OUT_SR).toFixed(1)} s, source peak ${pk.toFixed(3)}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);

// Audition renders for the MEKA drummer library: every preset performed for a phrase (with its
// fill and the crash after the loop wraps) on its era kit, bounced to WAV, plus one reel per style
// family. Offline and dependency-free: a compact Node version of MEKA's Drum Synth voices (the
// same patch parameters as engine/drumSynthVoice.ts, simplified), the pad's pitch and lowpass, and
// the sampler kits' Bit-8 grit (bit depth + sample-and-hold rate). It's for listening to the
// drummers' feel — the app's own engine is the reference for the sound.
//
//   npx tsx scripts/meka-drummers/renderAuditions.ts [outDir] [--bars 8] [--only hh-trap]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DRUMMER_PRESETS, type DrummerPreset } from '../../services/melos/beats/drummers/library';
import { performDrums, seedOf, type DrumPerformance } from '../../services/melos/beats/drummers/performer';
import { eraKitById, type EraKit, type EraPad } from '../../services/melos/beats/drummers/eraKits';
import { DRUM_ROLES, type DrumRole } from '../../services/melos/beats/drummers/roles';
import { dsParam, newDrumSynth, type DrumSynthPatch } from '../../services/melos/beats/drumSynth';
import { STYLE_FAMILIES } from '../../services/melos/beats/drummers/styles';

const SR = 44100;
const args = process.argv.slice(2);
const outDir = args.find((a) => !a.startsWith('--') && !/^\d+$/.test(a)) ?? 'D:/plajah-tmp/meka-drummer-renders';
const barsArg = Number(args[args.indexOf('--bars') + 1]) || 0;
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : '';

// ── Tiny DSP ──────────────────────────────────────────────────────────────────

function noiseGen(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296) * 2 - 1; };
}
const env = (t: number, decay: number) => Math.exp(-t / Math.max(0.002, decay / 4.6)); // −40 dB at `decay`
const sq = (ph: number) => (ph % 1 < 0.5 ? 1 : -1);

/** One-pole high/low pass helpers over a buffer, in place. */
function onePoleLP(x: Float32Array, hz: number) { const a = Math.exp((-2 * Math.PI * hz) / SR); let y = 0; for (let i = 0; i < x.length; i++) { y = (1 - a) * x[i] + a * y; x[i] = y; } }
function onePoleHP(x: Float32Array, hz: number) { const a = Math.exp((-2 * Math.PI * hz) / SR); let y = 0, px = 0; for (let i = 0; i < x.length; i++) { y = a * (y + x[i] - px); px = x[i]; x[i] = y; } }

/** A drum-synth hit, `ratio` = pitch multiplier (pad pitch), velocity 0..1. */
function synthHit(p: DrumSynthPatch, ratio: number, vel: number, seed: number): Float32Array {
  const P = (id: string) => dsParam(p, id);
  const n = noiseGen(seed);
  const tScale = 1 / ratio; // a pitched-down sample also plays longer
  const level = Math.pow(10, P('level') / 20) * Math.pow(vel, 1.5);
  const lenSec = Math.min(4, (Math.max(P('decay'), p.engine === 'snare' ? P('noiseDecay') : 0) + 0.05) * tScale);
  const out = new Float32Array(Math.ceil(lenSec * SR));
  let ph = 0, ph2 = 0;
  const drive = (p.engine === 'kick' || p.engine === 'snare' ? P('drive') : 0) + (p.model === 'dusty' ? 0.35 : 0);
  for (let i = 0; i < out.length; i++) {
    const t = (i / SR) / tScale;
    let v = 0;
    switch (p.engine) {
      case 'kick': case 'tom': {
        const f0 = P('tune') * ratio, amt = P('pitchAmt'), pd = P('pitchDecay');
        const f = f0 * Math.pow(2, (amt / 12) * Math.exp(-t / Math.max(0.002, pd)));
        ph += f / SR;
        const body = p.model === 'fm' ? Math.sin(2 * Math.PI * ph + P('fm') * 3 * Math.sin(2 * Math.PI * ph * 1.5)) : Math.sin(2 * Math.PI * ph);
        v = body * env(t, P('decay'));
        if (p.engine === 'kick') v += n() * P('click') * env(t, 0.006) * 0.8 + n() * P('noise') * env(t, P('decay') * 0.3) * 0.3;
        else v += n() * P('noise') * env(t, P('decay') * 0.25) * 0.4;
        if (p.model === 'acoustic') v += Math.sin(2 * Math.PI * ph * 1.59) * 0.25 * env(t, P('decay') * 0.4);
        break;
      }
      case 'snare': {
        const f = P('tune') * ratio * Math.pow(2, (P('pitchAmt') / 12) * Math.exp(-t / 0.01));
        ph += f / SR; ph2 += (f * P('detune')) / SR;
        const body = (Math.sin(2 * Math.PI * ph) + 0.6 * Math.sin(2 * Math.PI * ph2)) * env(t, P('decay'));
        const wires = n() * env(t, P('noiseDecay')) * (0.4 + P('tone') * 0.6);
        const snap = n() * env(t, 0.008) * P('snap');
        v = body * (1 - P('mix')) + wires * P('mix') * 1.3 + snap;
        if (p.model === 'metal') v = Math.sin(2 * Math.PI * ph * 2.3) * env(t, P('decay')) + 0.4 * Math.sin(2 * Math.PI * ph * 3.7) * env(t, P('decay') * 0.6) + snap;
        break;
      }
      case 'hat': {
        const base = 40 * Math.pow(2, P('tune') / 12) * ratio;
        const ratios = [2, 3, 4.16, 5.43, 6.79, 8.21];
        let m = 0;
        for (let k = 0; k < 6; k++) m += sq((t * base * ratios[k] * 5.1) + k * 0.17);
        const metal = (m / 6) * (p.model === 'noise' ? 0 : 1);
        const mixN = p.model === 'noise' ? 1 : p.model === 'hybrid' ? P('mix') : P('mix') * 0.5;
        v = (metal * (1 - mixN) + n() * mixN) * env(t, P('decay'));
        break;
      }
      case 'perc': {
        if (p.model === 'shaker') { v = n() * env(t, P('decay')) * Math.min(1, t / 0.004 + 0.1); break; }
        const f = P('tune') * ratio;
        ph += f / SR;
        v = Math.sin(2 * Math.PI * ph + P('fm') * 4 * Math.sin(2 * Math.PI * ph * P('ratio'))) * env(t, P('decay'));
        if (p.model === 'membrane') v = Math.sin(2 * Math.PI * ph) * env(t, P('decay')) + 0.5 * Math.sin(2 * Math.PI * ph * 1.59) * env(t, P('decay') * 0.6);
        break;
      }
      case 'clap': {
        const spread = P('spread'), bursts = Math.round(P('bursts'));
        let e = 0;
        for (let k = 0; k < bursts; k++) { const tk = t - k * spread; if (tk >= 0) e = Math.max(e, env(tk, 0.012)); }
        const tail = t > bursts * spread ? env(t - bursts * spread, P('decay')) * 0.7 : 0;
        v = n() * Math.max(e, tail);
        break;
      }
    }
    if (drive > 0) v = Math.tanh(v * (1 + drive * 4)) / Math.tanh(1 + drive * 4);
    out[i] = v * level * 0.7;
  }
  if (p.engine === 'hat') { onePoleHP(out, 5000 + P('tone') * 3000); onePoleHP(out, 3000); }
  if (p.engine === 'snare') onePoleHP(out, 120);
  if (p.engine === 'clap') { onePoleHP(out, P('tune') * 0.7); onePoleLP(out, P('tune') * 4); }
  if (p.engine === 'perc' && p.model === 'shaker') onePoleHP(out, P('tune') * 2);
  if (p.model === 'bit') for (let i = 0; i < out.length; i++) out[i] = Math.round(out[i] * 16) / 16;
  return out;
}

/** Pad chain: lowpass (2× one-pole) and sampler grit (bit depth + rate). */
function padChain(x: Float32Array, kit: EraKit): Float32Array {
  const g = kit.grit;
  if (!g) return x;
  onePoleLP(x, g.lowpassHz); onePoleLP(x, g.lowpassHz * 1.4);
  const steps = Math.pow(2, g.bits - 1);
  const hold = Math.max(1, Math.round(SR / g.rateHz));
  const mix = (g.mix ?? 100) / 100;
  let held = 0;
  for (let i = 0; i < x.length; i++) {
    if (i % hold === 0) held = Math.round(x[i] * steps) / steps;
    x[i] = x[i] * (1 - mix) + held * mix;
  }
  return x;
}

// ── Render a performance ──────────────────────────────────────────────────────

const PAN: Partial<Record<DrumRole, number>> = { chat: 0.25, ohat: 0.25, phat: 0.2, ride: -0.3, crash: -0.35, tomHi: -0.3, tomLow: 0.3, perc: 0.4, rim: 0.1 };

function renderPerformance(perf: DrumPerformance, kit: EraKit, loops = 1): [Float32Array, Float32Array] {
  const stepSec = 60 / perf.bpm / 4;
  const total = perf.bars * 16 * stepSec;
  const len = Math.ceil((total * loops + 2) * SR);
  const L = new Float32Array(len), R = new Float32Array(len);
  const patch = new Map<DrumRole, { p: DrumSynthPatch; e: EraPad }>();
  for (const r of DRUM_ROLES) { const e = kit.pads[r]; if (e) patch.set(r, { p: newDrumSynth(e.engine, e.model, e.params ?? {}), e }); }
  const events: { at: number; role: DrumRole; vel: number }[] = [];
  for (let l = 0; l < loops; l++) for (const h of perf.hits) events.push({ at: (l * perf.bars * 16 + h.pos) * stepSec, role: h.role, vel: h.vel });
  events.sort((a, b) => a.at - b.at);
  const HATS = new Set<DrumRole>(['chat', 'ohat', 'phat']);
  let seed = 1;
  events.forEach((ev, idx) => {
    const v = patch.get(ev.role);
    if (!v) return;
    const ratio = Math.pow(2, ((v.e.semis ?? 0) + (kit.grit?.semis ?? 0)) / 12);
    let buf = padChain(synthHit(v.p, ratio, ev.vel / 127, seed++), kit);
    // Hat choke: a hat cuts the hat before it.
    if (HATS.has(ev.role)) {
      const next = events.slice(idx + 1).find((e) => HATS.has(e.role));
      if (next) {
        const cut = Math.max(0, Math.floor((next.at - ev.at) * SR));
        if (cut < buf.length) { buf = buf.slice(0, cut + 220); for (let i = 0; i < 220 && cut + i < buf.length; i++) buf[cut + i] *= 1 - i / 220; }
      }
    }
    const gain = Math.pow(10, (v.e.gainDb ?? 0) / 20);
    const pan = v.e.pan ?? PAN[ev.role] ?? 0;
    const gl = Math.cos((pan + 1) * Math.PI / 4) * gain, gr = Math.sin((pan + 1) * Math.PI / 4) * gain;
    const start = Math.round(ev.at * SR);
    for (let i = 0; i < buf.length && start + i < len; i++) { L[start + i] += buf[i] * gl; R[start + i] += buf[i] * gr; }
  });
  // Normalise to −1 dBFS with a soft bus clip.
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const k = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < len; i++) { L[i] = Math.tanh(L[i] * k * 1.2) / Math.tanh(1.2); R[i] = Math.tanh(R[i] * k * 1.2) / Math.tanh(1.2); }
  return [L, R];
}

function wav(ch: [Float32Array, Float32Array]): Buffer {
  const n = ch[0].length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[0][i])) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[1][i])) * 32767), 46 + i * 4);
  }
  return buf;
}

const slug = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function renderPreset(p: DrummerPreset): { file: string; seconds: number; channels: [Float32Array, Float32Array] } {
  const kit = eraKitById(p.kit)!;
  const bars = barsArg || Math.min(8, Math.max(4, p.drummer.fills.every));
  // Phrase with the fill at the end, played twice so the crash on the wrap is heard.
  const perf = performDrums({ groove: p.groove, drummer: p.drummer, bars, seed: seedOf(p.id), fillEvery: Math.min(bars, p.drummer.fills.every) as 4 | 8 | 16 });
  const ch = renderPerformance(perf, kit, 2);
  return { file: `${slug(p.groove.name)}__${slug(p.drummer.name)}__${p.bpm}bpm__${slug(kit.name)}.wav`, seconds: ch[0].length / SR, channels: ch };
}

const manifest: string[] = ['# MEKA drummer auditions', '', `Rendered ${new Date().toISOString()} by scripts/meka-drummers/renderAuditions.ts`, 'Each file: the phrase (fill at the end) played twice, on the style\'s era kit. Reels: every preset in the family, back to back.', ''];
for (const fam of STYLE_FAMILIES) {
  const presets = DRUMMER_PRESETS.filter((p) => p.family.id === fam.id && (!only || p.id.includes(only)));
  if (!presets.length) continue;
  const dir = join(outDir, slug(fam.name));
  mkdirSync(dir, { recursive: true });
  manifest.push(`## ${fam.name}`, '');
  const reel: Float32Array[][] = [];
  for (const p of presets) {
    const r = renderPreset(p);
    writeFileSync(join(dir, r.file), wav(r.channels));
    manifest.push(`- ${fam.name}/${r.file} — ${p.groove.name} played by ${p.drummer.name}, ${p.bpm} BPM (${p.tempo[0]}–${p.tempo[1]}), ${eraKitById(p.kit)!.name}; ${r.seconds.toFixed(1)} s`);
    reel.push([r.channels[0], r.channels[1]]);
    reel.push([new Float32Array(SR / 2), new Float32Array(SR / 2)]);
    console.log(`${fam.id}  ${r.file}`);
  }
  const join2 = (k: 0 | 1) => { const total = reel.reduce((s, c) => s + c[k].length, 0); const o = new Float32Array(total); let at = 0; for (const c of reel) { o.set(c[k], at); at += c[k].length; } return o; };
  writeFileSync(join(outDir, `reel__${slug(fam.name)}.wav`), wav([join2(0), join2(1)]));
  manifest.push('');
}
writeFileSync(join(outDir, 'README.md'), manifest.join('\n'));
console.log(`done → ${outDir}`);

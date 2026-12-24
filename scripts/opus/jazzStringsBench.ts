/**
 * Blue Lantern 8.9 string sections: listening clips and a bench for "does this sound like a section
 * of players". Everything goes through the real renderer with the jazz feel on (mic chain, the
 * style's expression), in stereo.
 *
 *   npx tsx scripts/opus/jazzStringsBench.ts clips <outDir> [--prefix=after-] [--wasm=...] [--only=name,name]
 *   npx tsx scripts/opus/jazzStringsBench.ts measure <outDir> [--wasm=...] [--only=violin1,cello]
 *   npx tsx scripts/opus/jazzStringsBench.ts tuning [--wasm=...] [--lo=72] [--hi=96] [--chair=violin1] [--solo]
 *
 * clips (48 kHz stereo wav, not normalised):
 *   ballad-pad-tenor        an After Hours tune as the channel writes it, the lead moved to the tenor
 *   ballad-pad-strings      the same bars, strings alone
 *   sweet-band              a Broadway chorus: violins on the tune in octaves over violas and cellos
 *   sweet-band-strings      the same bars, strings alone
 *   section-chords          four sections alone: a slow progression with held and moving parts
 *   chair-<id>              one section alone: three held notes, then a slurred line
 *   violin-high             1st violins climbing to C6 and on to E6
 *
 * measure (per section, room off): tuning, vibrato (rate, depth, when it arrives, how periodic the
 * summed pitch is: near 1 = one voice, low = several players), level movement on a held note,
 * left/right likeness, octave-band balance, attack (note-on to 10 % of the steady level, then on to
 * half of it) and release, slur dip. `--solo` measures one player per part.
 */
import fs from 'node:fs';
import path from 'node:path';
import { OpusRendererCore, type SerializedOpusScore } from '../../services/opus/opusRendererCore';
import { JAZZ_HORN_FEEL, type HornFeel } from '../../services/opus/hornExpression';
import type { AcousticVenueId, OpusNoteEvent, OpusRigId } from '../../services/opus/types';
import { composeTune, tuneToOpusScore } from '../../services/jazz/composer';
import { planTune } from '../../services/jazz/plan';
import { harmonicNoise, noteName } from './measureJazzChairs';

const SR = 48000;
const args = process.argv.slice(2);
const mode = args[0];
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
const outDir = args.slice(1).find((a) => !a.startsWith('--'));
const mod = new WebAssembly.Module(fs.readFileSync(flag('wasm') ?? path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm')));
const only = flag('only')?.split(',');
const STRINGS: OpusRigId[] = ['violin1', 'violin2', 'viola', 'cello'];

function render(score: SerializedOpusScore, from: number, dur: number, hallMix: number, venue?: AcousticVenueId, wasm: WebAssembly.Module = mod): { l: Float32Array; r: Float32Array; speed: number } {
  // CPU time of this process, not the clock: other work on the machine does not count against the render
  const c0 = process.cpuUsage();
  const core = new OpusRendererCore(wasm, score, SR, from, { hallMix, roomAir: hallMix > 0, venue });
  const n = Math.round(dur * SR);
  const l = new Float32Array(n), r = new Float32Array(n);
  let o = 0;
  while (o < n) {
    const c = core.renderChunk(Math.min(2, (n - o) / SR + 0.001));
    const k = Math.min(c.frames, n - o);
    l.set(c.left.subarray(0, k), o);
    r.set(c.right.subarray(0, k), o);
    o += k;
    if (c.frames === 0) break;
  }
  core.dispose();
  const cpu = process.cpuUsage(c0);
  return { l, r, speed: dur / ((cpu.user + cpu.system) / 1e6) };
}

/** The renderer plays one player per part when a score lists five chairs or fewer ("chamber"). A
 *  channel tune always lists more (rhythm section, horns), so the bench lists a band too unless
 *  `solo` asks for the one-player case. */
const BAND: OpusRigId[] = ['jzPiano', 'jzBass', 'jzKick', 'jzSnare', 'jzRide', 'jzTenor'] as OpusRigId[];
function handScore(events: OpusNoteEvent[], dur: number, feel: HornFeel | undefined, venue: AcousticVenueId = 'blue-cellar', solo = false): SerializedOpusScore {
  return {
    id: 'strings-bench', seed: 7, venue, durationSec: dur, groove: true, hornFeel: feel,
    movements: [{ index: 0, at: 0, end: dur, rigs: [...new Set([...events.map((e) => e.rig), ...(solo ? [] : BAND)])], bpm: 120, timeSignature: [4, 4], sections: [] } as never], events,
  } as SerializedOpusScore;
}

function wavStereo(file: string, l: Float32Array, r: Float32Array): number {
  const n = l.length;
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  let pk = 0;
  for (let i = 0; i < n; i++) {
    pk = Math.max(pk, Math.abs(l[i]), Math.abs(r[i]));
    b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(l[i] * 32767))), 44 + i * 4);
    b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(r[i] * 32767))), 46 + i * 4);
  }
  fs.writeFileSync(file, b);
  return pk;
}

const ev = (rig: OpusRigId, at: number, note: number, hold: number, vel: number, artic?: OpusNoteEvent['articulation']): OpusNoteEvent =>
  ({ at, rig, note, velocity: vel, holdSec: hold, role: rig === 'violin1' ? 'melody' : 'harmony', articulation: artic, movementIndex: 0 });

/** A slurred line: each note runs into the next. */
function slurred(rig: OpusRigId, at: number, notes: number[], each: number, vel: number): OpusNoteEvent[] {
  return notes.map((n, i) => ev(rig, at + i * each, n, each * (i === notes.length - 1 ? 1.6 : 1.04), vel, 'legato'));
}

const MID: Record<string, number[]> = { violin1: [64, 72, 79], violin2: [59, 67, 74], viola: [53, 60, 67], cello: [40, 48, 55] };
const LINE: Record<string, number[]> = {
  violin1: [69, 71, 72, 76, 74, 72, 77, 76, 72, 69], violin2: [62, 64, 65, 69, 67, 65, 70, 69, 65, 62],
  viola: [55, 57, 58, 62, 60, 58, 63, 62, 58, 55], cello: [43, 45, 46, 50, 48, 46, 51, 50, 46, 43],
};

function chairAlone(id: OpusRigId): { events: OpusNoteEvent[]; dur: number } {
  const events: OpusNoteEvent[] = [];
  let t = 0.4;
  for (const [i, n] of MID[id].entries()) { events.push(ev(id, t, n, 3.2, [0.4, 0.6, 0.5][i])); t += 4.0; }
  events.push(...slurred(id, t, LINE[id], 0.62, 0.58));
  return { events, dur: t + LINE[id].length * 0.62 + 2.6 };
}

/** Four sections alone: Bbmaj7 | Gm7 | Cm9 | F13 | Dm7 G7 | Cm7 F7 | Bb6, a bar each at 60 bpm in 4. */
function sectionChords(): { events: OpusNoteEvent[]; dur: number } {
  const bars: number[][][] = [
    [[46, 57, 62, 65]], [[43, 58, 62, 65]], [[48, 58, 63, 67]], [[41, 57, 63, 69]],
    [[50, 57, 60, 65], [43, 59, 62, 65]], [[48, 58, 60, 63], [41, 57, 60, 63]], [[46, 55, 62, 65]],
  ];
  const events: OpusNoteEvent[] = [];
  const bar = 4.0;
  let t = 0.5;
  const held: (OpusNoteEvent | undefined)[] = [];
  for (const [bi, chords] of bars.entries()) {
    const len = (bi === bars.length - 1 ? bar * 1.5 : bar) / chords.length;
    for (const [ci, c] of chords.entries()) {
      const at = t + ci * len;
      c.forEach((n, k) => {
        const h = held[k];
        if (h && h.note === n && Math.abs(h.at + h.holdSec - at) < 0.1) { h.holdSec += len; return; }
        const e = ev(STRINGS[3 - k], at, n, len + 0.04, [0.5, 0.44, 0.44, 0.52][k] + 0.06 * (bi & 1), 'legato');
        events.push(e);
        held[k] = e;
      });
    }
    t += bi === bars.length - 1 ? bar * 1.5 : bar;
  }
  return { events, dur: t + 2.5 };
}

function violinHigh(): { events: OpusNoteEvent[]; dur: number } {
  const beat = 60 / 66;
  const notes: Array<[number, number, number]> = [[2, 76, 0.56], [2, 79, 0.6], [2, 84, 0.64], [2, 86, 0.66], [2, 87, 0.7], [2, 88, 0.72], [2, 87, 0.62], [2, 84, 0.58], [4, 79, 0.5]];
  const events: OpusNoteEvent[] = [];
  let b = 0;
  for (const [len, n, v] of notes) { events.push(ev('violin1', 0.3 + b * beat, n, len * beat * 0.98, v)); b += len; }
  return { events, dur: 0.3 + b * beat + 2.4 };
}

/** A window of a composed tune where the strings play, as the channel renders it. */
function tuneExcerpt(style: 'after-hours' | 'broadway', seed: number, wantSec: number, opts: { tenorLead?: boolean; stringsOnly?: boolean }): { score: SerializedOpusScore; from: number; dur: number; info: string } {
  const plan = planTune(seed, style, {});
  const composed = composeTune(plan);
  const score = tuneToOpusScore(plan, composed) as unknown as SerializedOpusScore;
  const isStr = (e: OpusNoteEvent) => (STRINGS as string[]).includes(e.rig);
  // the densest window of string playing after the intro
  const str = score.events.filter(isStr);
  let best = 0, from = 0;
  for (let t = 0; t + wantSec < plan.durationSec; t += 2) {
    let on = 0;
    for (const e of str) on += Math.max(0, Math.min(e.at + e.holdSec, t + wantSec) - Math.max(e.at, t));
    const kinds = new Set(str.filter((e) => e.at >= t && e.at < t + wantSec).map((e) => e.rig)).size;
    if (on * (kinds >= 4 ? 1.3 : 1) > best) { best = on * (kinds >= 4 ? 1.3 : 1); from = t; }
  }
  let events = score.events;
  if (opts.tenorLead) {
    const lead = events.filter((e) => e.rig === 'jzVelvet');
    const hi = Math.max(...lead.map((e) => e.note), 0);
    const shift = hi > 75 ? -12 : 0;
    events = events.map((e) => (e.rig === 'jzVelvet' ? { ...e, rig: 'jzTenor' as OpusRigId, note: e.note + shift } : e));
  }
  if (opts.stringsOnly) events = events.filter(isStr);
  return { score: { ...score, events }, from, dur: wantSec, info: `${plan.title} (${style}, ${Math.round(plan.bpm)} bpm, seed ${seed}) from ${from}s` };
}

// ── analysis ────────────────────────────────────────────────────────────────
const db = (v: number) => 20 * Math.log10(Math.max(1e-12, v));
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
const median = (v: number[]) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
const mean = (v: number[]) => (v.length ? v.reduce((s, q) => s + q, 0) / v.length : NaN);
const hzOf = (n: number) => 440 * 2 ** ((n - 69) / 12);

function ncc(x: Float32Array, p: number, W: number, lag: number): number {
  let s = 0, a = 0, b = 0;
  for (let i = 0; i < W; i++) { const u = x[p + i], v = x[p + i + lag]; s += u * v; a += u * u; b += v * v; }
  return s / Math.sqrt(a * b + 1e-30);
}
/** Pitch (cents against refHz) every `hop` seconds over [a, b). */
function pitchTrack(x: Float32Array, a: number, b: number, refHz: number, hop = 0.005): number[] {
  const T = SR / refHz;
  const k = Math.max(1, Math.round((0.012 * SR) / T));
  const W = Math.round(Math.max(0.024 * SR, 3 * T));
  const span = Math.max(2, Math.ceil(k * T * 0.05));
  const out: number[] = [];
  for (let p = a; p + W + k * T + span + 2 < b; p += Math.round(hop * SR)) {
    const l0 = Math.round(k * T);
    let best = -2, bl = l0;
    for (let l = l0 - span; l <= l0 + span; l++) { const v = ncc(x, p, W, l); if (v > best) { best = v; bl = l; } }
    const y0 = ncc(x, p, W, bl - 1), y2 = ncc(x, p, W, bl + 1);
    const off = (y0 - y2) / (2 * (y0 - 2 * best + y2) || 1);
    out.push(best < 0.4 ? NaN : 1200 * Math.log2((k * SR) / (bl + Math.max(-1, Math.min(1, off))) / refHz));
  }
  return out;
}

/** Vibrato of a pitch track (5 ms hop): rate, depth (half peak-to-peak), arrival, periodicity. */
function vibrato(tr: number[], hop = 0.005) {
  let last = 0;
  const ok = tr.map((v) => (Number.isFinite(v) ? (last = v) : last));
  // remove the slow part (250 ms moving mean)
  const w = Math.round(0.25 / hop);
  const fast = ok.map((v, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - w); j <= Math.min(ok.length - 1, i + w); j++) { s += ok[j]; n++; } return v - s / n; });
  const from = Math.round(1.0 / hop);
  const seg = fast.slice(from);
  if (seg.length < 100) return { rate: NaN, depth: NaN, arrive: NaN, periodic: NaN };
  const e = seg.reduce((s, v) => s + v * v, 0);
  let bestR = -1, bestLag = 0;
  for (let lag = Math.round(1 / (8.5 * hop)); lag <= Math.round(1 / (3.5 * hop)); lag++) {
    let s = 0, a = 0, b = 0;
    for (let i = 0; i + lag < seg.length; i++) { s += seg[i] * seg[i + lag]; a += seg[i] * seg[i]; b += seg[i + lag] * seg[i + lag]; }
    const r = s / Math.sqrt(a * b + 1e-30);
    if (r > bestR) { bestR = r; bestLag = lag; }
  }
  const depth = Math.sqrt((2 * e) / seg.length); // amplitude of an equivalent sine
  // arrival: when the running depth (200 ms) first reaches half of the settled depth
  const rw = Math.round(0.2 / hop);
  let arrive = NaN;
  for (let i = 0; i + rw < fast.length; i++) {
    let s = 0;
    for (let j = i; j < i + rw; j++) s += fast[j] * fast[j];
    if (Math.sqrt((2 * s) / rw) >= 0.5 * depth) { arrive = (i + rw / 2) * hop; break; }
  }
  return { rate: 1 / (bestLag * hop), depth, arrive, periodic: bestR };
}

function fft(re: Float64Array, im: Float64Array): void {
  const N = re.length;
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= N; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < N; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2;
        const vr = re[q] * cr - im[q] * ci, vi = re[q] * ci + im[q] * cr;
        re[q] = re[p] - vr; im[q] = im[p] - vi; re[p] += vr; im[p] += vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
const BANDS = [125, 250, 500, 1000, 2000, 4000, 8000];
/** Octave-band levels (dB re the whole 90 Hz–11 kHz band) and the centroid. */
export function octaveBands(x: Float32Array, a: number, b: number): { bands: number[]; centroid: number } {
  const N = 8192;
  const acc = new Float64Array(N / 2);
  for (let p = a; p + N <= b; p += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[p + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    for (let i = 0; i < N / 2; i++) acc[i] += re[i] * re[i] + im[i] * im[i];
  }
  const sums = BANDS.map(() => 0);
  let tot = 0, cs = 0;
  for (let i = 1; i < N / 2; i++) {
    const f = (i * SR) / N;
    if (f < 90 || f > 11300) continue;
    tot += acc[i]; cs += f * acc[i];
    const k = BANDS.findIndex((c) => f >= c / Math.SQRT2 && f < c * Math.SQRT2);
    if (k >= 0) sums[k] += acc[i];
  }
  return { bands: sums.map((s) => 10 * Math.log10(Math.max(1e-30, s) / Math.max(1e-30, tot))), centroid: cs / Math.max(1e-30, tot) };
}

function corr(l: Float32Array, r: Float32Array, a: number, b: number): number {
  let s = 0, p = 0, q = 0;
  for (let i = a; i < b; i++) { s += l[i] * r[i]; p += l[i] * l[i]; q += r[i] * r[i]; }
  return s / Math.sqrt(p * q + 1e-30);
}

function measureChair(id: OpusRigId): string[] {
  const feel = JAZZ_HORN_FEEL['after-hours'];
  const notes = MID[id];
  const events: OpusNoteEvent[] = [];
  const plan: Array<{ at: number; note: number; vel: number; hold: number }> = [];
  let t = 0.4;
  for (const vel of [0.35, 0.65]) for (const n of notes) { plan.push({ at: t, note: n, vel, hold: 3.0 }); events.push(ev(id, t, n, 3.0, vel)); t += 4.4; }
  const lineAt = t;
  const each = 0.6;
  events.push(...slurred(id, lineAt, LINE[id], each, 0.58));
  const dur = lineAt + LINE[id].length * each + 2.5;
  const { l, r, speed } = render(withMaker(handScore(events, dur, feel, 'blue-cellar', args.includes('--solo'))), 0, dur, 0);
  if (outDir && args.includes('--wav')) wavStereo(path.join(outDir, `${id}.wav`), l, r);
  const m = new Float32Array(l.length);
  for (let i = 0; i < m.length; i++) m[i] = 0.5 * (l[i] + r[i]);
  const S = (s: number) => Math.round(s * SR);
  const rows: string[] = [];
  for (const p of plan) {
    const hz = hzOf(p.note);
    const tr = pitchTrack(m, S(p.at + 0.1), S(p.at + p.hold), hz);
    const body = tr.slice(Math.round(tr.length * 0.3)).filter(Number.isFinite);
    const vb = vibrato(tr);
    const steady = rms(m, S(p.at + 1.0), S(p.at + p.hold - 0.1));
    // envelope, 20 ms
    const env: number[] = [];
    for (let q = S(p.at - 0.02); q < S(p.at + p.hold + 1.2); q += S(0.005)) env.push(rms(m, q, q + S(0.02)));
    const tEnv = (i: number) => i * 0.005 - 0.02 + 0.01;
    const i10 = env.findIndex((v) => v >= steady * 0.1), i90 = env.findIndex((v) => v >= steady * 0.5);
    const at = (frac: number) => db(rms(m, S(p.at + p.hold * frac - 0.15), S(p.at + p.hold * frac + 0.15)) / steady);
    const sus = env.slice(Math.round(1.02 / 0.005), Math.round((p.hold - 0.1) / 0.005)).map(db);
    const sm = mean(sus);
    const fl = Math.sqrt(mean(sus.map((v) => (v - sm) ** 2)));
    // release: time after note-off to fall 20 dB below the level just before it
    const offI = Math.round((p.hold + 0.02) / 0.005);
    const ref = env[offI - 4];
    let rel = NaN;
    for (let i = offI; i < env.length; i++) if (env[i] < ref * 0.1) { rel = (i - offI) * 5; break; }
    const ob = octaveBands(m, S(p.at + 0.6), S(p.at + p.hold));
    const hn = harmonicNoise(m, S(p.at + 0.6), S(p.at + p.hold - 0.05), hz * 2 ** ((median(body) || 0) / 1200));
    rows.push([
      id, noteName(p.note), p.vel.toFixed(2), median(body).toFixed(1),
      vb.rate.toFixed(1), vb.depth.toFixed(1), vb.arrive.toFixed(2), vb.periodic.toFixed(2),
      db(steady).toFixed(1), i10 >= 0 ? (tEnv(i10) * 1000).toFixed(0) : '—', i10 >= 0 && i90 >= 0 ? ((i90 - i10) * 5).toFixed(0) : '—',
      `${at(0.15).toFixed(1)}/${at(0.5).toFixed(1)}/${at(0.9).toFixed(1)}`, fl.toFixed(2), Number.isFinite(rel) ? rel.toFixed(0) : '>1200',
      corr(l, r, S(p.at + 1), S(p.at + p.hold)).toFixed(2), ob.centroid.toFixed(0), ob.bands.map((v) => v.toFixed(0)).join(' '), hn.hnr.toFixed(1), hn.hiss.toFixed(1),
    ].join('\t'));
  }
  // the slurred line: dip at each change and the time the pitch takes to move 10 % → 90 % of the step
  const line = rms(m, S(lineAt + 0.2), S(lineAt + LINE[id].length * each));
  const dips: number[] = [], glides: number[] = [];
  for (let i = 1; i < LINE[id].length; i++) {
    const c = lineAt + i * each;
    let lo = Infinity;
    for (let q = S(c - 0.05); q < S(c + 0.15); q += 120) lo = Math.min(lo, rms(m, q, q + 480));
    dips.push(db(lo / line));
    const a = LINE[id][i - 1], b = LINE[id][i];
    const tr = pitchTrack(m, S(c - 0.12), S(c + 0.3), hzOf(a), 0.0025).map((v) => v / (100 * (b - a)));
    const i1 = tr.findIndex((v) => v > 0.1), i9 = tr.findIndex((v) => v > 0.9);
    if (i1 >= 0 && i9 >= i1) glides.push((i9 - i1) * 2.5);
  }
  rows.push(`${id}\tslurred line\tdip ${mean(dips).toFixed(1)} dB (worst ${Math.min(...dips).toFixed(1)})\teach ${dips.map((d) => d.toFixed(0)).join(' ')}\trender ${speed.toFixed(1)}x real time`);
  return rows;
}

/** One violin alone (one player): a slow tune over three strings, then short separate bows. */
function soloViolin(): { events: OpusNoteEvent[]; dur: number } {
  const events: OpusNoteEvent[] = [];
  const tune: [number, number][] = [[62, 1.2], [67, 1.2], [69, 0.6], [71, 0.6], [74, 1.8], [72, 0.6], [71, 0.6], [69, 1.2], [76, 1.2], [79, 1.8], [78, 0.6], [76, 0.6], [74, 1.2], [69, 1.2], [67, 2.4]];
  let t = 0.4;
  for (const [n, d] of tune) { events.push(ev('violin1', t, n, d * 1.03, 0.55, 'legato')); t += d; }
  t += 1.2;
  for (const n of [55, 59, 62, 67, 71, 74, 79, 83]) { events.push(ev('violin1', t, n, 0.32, 0.6)); t += 0.42; }
  events.push(ev('violin1', t + 0.3, 57, 2.6, 0.3));
  return { events, dur: t + 4.4 };
}

/** `--maker=N` (also `--hair=x`, `--symp=x`, 0-1) asks the renderer for one maker's instrument on every string chair (0 = today's body). */
function withMaker(score: SerializedOpusScore): SerializedOpusScore {
  const extra: Record<string, number> = {};
  if (flag('maker') !== undefined) extra.stringMaker = Number(flag('maker'));
  if (flag('hair') !== undefined) extra.stringHair = Number(flag('hair'));
  if (flag('symp') !== undefined) extra.stringSympathetic = Number(flag('symp'));
  return { ...score, ...extra } as SerializedOpusScore;
}

/** `spectrum`: violin1 on A3 A4 E5 A5, soft and loud, each a held note then six separate bows, dry. */
function spectrumNotes(id: OpusRigId): { events: OpusNoteEvent[]; dur: number; marks: Array<{ note: number; vel: number; kind: string; at: number; hold: number }> } {
  const events: OpusNoteEvent[] = [];
  const marks: Array<{ note: number; vel: number; kind: string; at: number; hold: number }> = [];
  const shift = id === 'cello' ? -24 : id === 'viola' ? -7 : 0;
  let t = 0.4;
  for (const vel of [0.3, 0.75]) for (const n0 of [57, 69, 76, 81]) {
    const n = n0 + shift;
    events.push(ev(id, t, n, 3.0, vel)); marks.push({ note: n, vel, kind: 'held', at: t, hold: 3.0 }); t += 3.8;
    marks.push({ note: n, vel, kind: 'detache', at: t, hold: 6 * 0.34 });
    for (let k = 0; k < 6; k++) { events.push(ev(id, t, n, 0.26, vel)); t += 0.34; }
    t += 0.9;
  }
  return { events, dur: t + 1, marks };
}

// ── run ─────────────────────────────────────────────────────────────────────
if (mode === 'clips') {
  if (!outDir) throw new Error('usage: jazzStringsBench.ts clips <outDir>');
  fs.mkdirSync(outDir, { recursive: true });
  const prefix = flag('prefix') ?? '';
  const feel = JAZZ_HORN_FEEL['after-hours'];
  const jobs: Array<{ name: string; make: () => { score: SerializedOpusScore; from: number; dur: number; info?: string; venue?: AcousticVenueId } }> = [
    { name: 'ballad-pad-tenor', make: () => tuneExcerpt('after-hours', 8901, 44, { tenorLead: true }) },
    { name: 'ballad-pad-strings', make: () => tuneExcerpt('after-hours', 8901, 44, { stringsOnly: true }) },
    { name: 'sweet-band', make: () => tuneExcerpt('broadway', 8911, 40, {}) },
    { name: 'sweet-band-strings', make: () => tuneExcerpt('broadway', 8911, 40, { stringsOnly: true }) },
    { name: 'section-chords', make: () => { const c = sectionChords(); return { score: handScore(c.events, c.dur, feel, 'starlight-ballroom'), from: 0, dur: c.dur }; } },
    ...STRINGS.map((id) => ({ name: `chair-${id}`, make: () => { const c = chairAlone(id); return { score: handScore(c.events, c.dur, feel), from: 0, dur: c.dur }; } })),
    { name: 'violin-high', make: () => { const c = violinHigh(); return { score: handScore(c.events, c.dur, feel), from: 0, dur: c.dur }; } },
    { name: 'solo-violin', make: () => { const c = soloViolin(); return { score: withMaker(handScore(c.events, c.dur, feel, 'blue-cellar', true)), from: 0, dur: c.dur }; } },
  ];
  for (const j of jobs) {
    if (only && !only.includes(j.name)) continue;
    const c = j.make();
    const { l, r, speed } = render(withMaker(c.score), c.from, c.dur, 1.0);
    const file = path.join(outDir, `${prefix}${j.name}.wav`);
    const pk = wavStereo(file, l, r);
    const m = new Float32Array(l.length);
    for (let i = 0; i < m.length; i++) m[i] = 0.5 * (l[i] + r[i]);
    console.log(`${file}\t${c.dur.toFixed(1)} s\tpeak ${db(pk).toFixed(1)} dBFS\trms ${db(rms(m, 0, m.length)).toFixed(1)} dB\t${speed.toFixed(1)}x\t${c.info ?? ''}`);
  }
} else if (mode === 'measure') {
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  console.log(['chair', 'note', 'vel', 'cents', 'vib Hz', 'vib ¢', 'vib at s', 'periodic', 'level dB', 'onset ms', 'to -6 dB ms', 'shape 15/50/90 % dB', 'flutter dB', 'release ms', 'L/R', 'centroid', `bands ${BANDS.join(' ')}`, 'HNR', 'hiss'].join('\t'));
  const lines: string[] = [];
  for (const id of STRINGS) {
    if (only && !only.includes(id)) continue;
    const rows = measureChair(id);
    console.log(rows.join('\n'));
    lines.push(...rows);
  }
  if (outDir) { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, 'strings.tsv'), lines.join('\n') + '\n'); }
} else if (mode === 'spectrum') {
  if (!outDir) throw new Error('usage: jazzStringsBench.ts spectrum <outDir> [--solo] [--chair=violin1] [--maker=N] [--room]');
  fs.mkdirSync(outDir, { recursive: true });
  const id = (flag('chair') ?? 'violin1') as OpusRigId;
  const c = spectrumNotes(id);
  const tag = `${id}${args.includes('--solo') ? '-solo' : '-section'}${flag('maker') ? `-maker${flag('maker')}` : ''}${flag('tag') ? `-${flag('tag')}` : ''}`;
  const { l, r, speed } = render(withMaker(handScore(c.events, c.dur, JAZZ_HORN_FEEL['after-hours'], 'blue-cellar', args.includes('--solo'))), 0, c.dur, args.includes('--room') ? 1 : 0);
  wavStereo(path.join(outDir, `${tag}.wav`), l, r);
  fs.writeFileSync(path.join(outDir, `${tag}.json`), JSON.stringify(c.marks));
  console.log(`${tag}\t${speed.toFixed(1)}x real time`);
} else if (mode === 'cost') {
  // Render cost of each string feature: the same passage in every configuration, in turn, several
  // rounds, best CPU time of each (the machine is shared, so single timings are not to be trusted).
  const old = flag('old') ? new WebAssembly.Module(fs.readFileSync(flag('old')!)) : undefined;
  const secs = Number(flag('secs') ?? 14);
  const cfgs: Array<[string, Record<string, number>, WebAssembly.Module?]> = [
    ...(old ? [['old engine, features off', { stringMaker: 0, stringHair: 0, stringSympathetic: 0 }, old] as [string, Record<string, number>, WebAssembly.Module]] : []),
    ['features off', { stringMaker: 0, stringHair: 0, stringSympathetic: 0 }],
    ['makers only', { stringHair: 0, stringSympathetic: 0 }],
    ['hair only', { stringMaker: 0, stringSympathetic: 0 }],
    ['sympathetic only', { stringMaker: 0, stringHair: 0 }],
    ['all on', {}],
  ];
  for (const [name, opt] of [['sweet band, strings only', { stringsOnly: true }], ['sweet band, full', {}], ['ballad with tenor', { tenorLead: true }]] as const) {
    const c = name.startsWith('ballad') ? tuneExcerpt('after-hours', 8901, secs, opt) : tuneExcerpt('broadway', 8911, secs, opt);
    const best = cfgs.map(() => 0);
    for (let round = 0; round < Number(flag('rounds') ?? 3); round++) {
      cfgs.forEach(([, extra, w], i) => { best[i] = Math.max(best[i], render({ ...c.score, ...extra } as SerializedOpusScore, c.from, c.dur, 1.0, undefined, w).speed); });
    }
    console.log(`${name}: ${cfgs.map(([n], i) => `${n} ${best[i].toFixed(2)}x`).join(' | ')}`);
  }
} else if (mode === 'tuning') {
  // one held note per semitone, no vibrato planned by the bench feel: where does the section sit?
  const id = (flag('chair') ?? 'violin1') as OpusRigId;
  const lo = Number(flag('lo') ?? 72), hi = Number(flag('hi') ?? 96);
  const events: OpusNoteEvent[] = [];
  let t = 0.3;
  for (let n = lo; n <= hi; n++) { events.push(ev(id, t, n, 1.6, 0.6)); t += 2.3; }
  const feel = args.includes('--nofeel') ? undefined : { ...JAZZ_HORN_FEEL['after-hours'], bench: true } as HornFeel;
  const { l, r } = render(withMaker(handScore(events, t + 1, feel, 'blue-cellar', args.includes('--solo'))), 0, t + 1, 0);
  const m = new Float32Array(l.length);
  for (let i = 0; i < m.length; i++) m[i] = 0.5 * (l[i] + r[i]);
  const out: string[] = [];
  for (const e of events) {
    const tr = pitchTrack(m, Math.round((e.at + 0.5) * SR), Math.round((e.at + 1.55) * SR), hzOf(e.note), 0.01).filter(Number.isFinite);
    out.push(`${noteName(e.note)} ${median(tr).toFixed(1)}`);
  }
  console.log(`${id}${args.includes('--solo') ? ' (one player)' : ''} cents: ${out.join('  ')}`);
} else {
  console.error('usage: jazzStringsBench.ts clips|measure|tuning ...');
  process.exit(1);
}

// Blue Lantern 8.9 chair bench: each jazz horn, reed and string chair alone through the real
// renderer (mic chain on, room off, horn expression planned but flat), over its range at soft,
// medium and loud, held and short notes. Per note it measures tuning, breath noise and attack.
//
//   npx tsx scripts/opus/measureJazzChairs.ts <outDir> [--only=jzAlto,jzTenor] [--wav] [--step=4]
//   npx tsx scripts/opus/measureJazzChairs.ts --file=<mono-or-stereo.wav> --f0=<Hz>   (a reference recording)
//
// Columns of the summary (one row per chair and dynamic; held notes unless said):
//   cents      median tuning error against the asked note, and the worst single note (note name)
//   drift      pitch at the end of a held note minus its start (cents, mean of |drift|)
//   short¢     tuning of the 160 ms notes (median, worst)
//   HNR        harmonic-to-noise ratio 200 Hz–8 kHz on the steady part (dB): energy at the
//              harmonic peaks against everything between them (scaled to the whole band)
//   hiss       noise 2–8 kHz against the whole harmonic part (dB): what reads as breath
//   onset      note-on to 10 % of the steady level (ms);  rise = 10 % → 90 % (ms)
//   over       loudest 10 ms of the first 150 ms against the steady level (dB)
//   level      steady RMS (dBFS);  cent. = spectral centroid (Hz)
//   breaks     notes that sounded more than 45 cents away (wrong register, squeak) or stayed silent
import fs from 'node:fs';
import path from 'node:path';
import { OpusRendererCore, type SerializedOpusScore } from '../../services/opus/opusRendererCore';
import { OPUS_RIGS } from '../../services/opus/orchestraRigs';
import type { HornFeel } from '../../services/opus/hornExpression';
import type { OpusNoteEvent, OpusRigId } from '../../services/opus/types';

const SR = 48000;
const WASM = path.resolve('services/melos/beats/engine/dsp/plajah_audio.wasm');
const args = process.argv.slice(2);
const flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);

/** Horn expression planned but flat: the instrument alone (the renderer still drives the breath). */
export const BENCH_FEEL: HornFeel = {
  vibCents: 0, vibRateHz: 5, vibDelaySec: 9, terminal: 0, scoopChance: 0, scoopCents: 0,
  fallChance: 0, doitChance: 0, swellDb: 0, wobbleDb: 0, bench: true,
};

export const CHAIRS: OpusRigId[] = [
  'jzAlto', 'jzVelvet', 'jzTenor', 'jzBari', 'jzSoprano', 'jzSaxes', 'jzClarinet',
  'jzCornet', 'jzTrumpet', 'jzHarmon', 'jzTrumpets', 'jzTrombone', 'jzTrombones', 'jzTuba',
  'jzBass', 'jzElecBass', 'jzGuitar', 'jzElecGuitar', 'jzBanjo',
  'violin1', 'violin2', 'viola', 'cello',
] as OpusRigId[];
const DYNAMICS: Array<[string, number]> = [['soft', 0.3], ['med', 0.6], ['loud', 0.9]];
const HELD = 1.3, HELD_GAP = 0.75, SHORT = 0.16, SHORT_GAP = 0.5;

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const noteName = (n: number) => `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
const hzOf = (n: number) => 440 * 2 ** ((n - 69) / 12);

// ── render ──────────────────────────────────────────────────────────────────
export function renderChair(mod: WebAssembly.Module, id: OpusRigId, events: OpusNoteEvent[], dur: number, feel: HornFeel | undefined = BENCH_FEEL, hallMix = 0): Float32Array {
  const score: SerializedOpusScore = {
    id: `bench-${id}`, seed: 7, venue: 'blue-cellar', durationSec: dur, groove: true, hornFeel: feel,
    movements: [{ index: 0, at: 0, end: dur, rigs: [id], bpm: 120, timeSignature: [4, 4], sections: [] } as never], events,
  } as SerializedOpusScore;
  const core = new OpusRendererCore(mod, score, SR, 0, { hallMix, roomAir: hallMix > 0 });
  const parts: Float32Array[] = [];
  let t = 0;
  while (t < dur) {
    const c = core.renderChunk(2);
    const m = new Float32Array(c.frames);
    for (let i = 0; i < c.frames; i++) m[i] = (c.left[i] + c.right[i]) * 0.5;
    parts.push(m);
    t += c.durationSec;
  }
  core.dispose();
  const out = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ── analysis ────────────────────────────────────────────────────────────────
function fftMag2(x: Float32Array, at: number, N: number, win: Float64Array): Float64Array {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (x[at + i] ?? 0) * win[i];
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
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
  const m = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) m[i] = re[i] * re[i] + im[i] * im[i];
  return m;
}
const winCache = new Map<number, Float64Array>();
function bh(N: number): Float64Array {
  let w = winCache.get(N);
  if (!w) {
    w = Float64Array.from({ length: N }, (_, i) => { const a = (2 * Math.PI * i) / (N - 1); return 0.35875 - 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a) - 0.01168 * Math.cos(3 * a); });
    winCache.set(N, w);
  }
  return w;
}
const rms = (x: Float32Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
const db = (v: number) => 20 * Math.log10(Math.max(1e-12, v));
const median = (v: number[]) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
const mean = (v: number[]) => (v.length ? v.reduce((s, q) => s + q, 0) / v.length : NaN);

function ncc(x: Float32Array, p: number, W: number, lag: number): number {
  let s = 0, a = 0, b = 0;
  for (let i = 0; i < W; i++) { const u = x[p + i], v = x[p + i + lag]; s += u * v; a += u * u; b += v * v; }
  return s / Math.sqrt(a * b + 1e-30);
}
/** Wide search (an octave and a half either way): where is the pitch really? */
function coarseF0(x: Float32Array, a: number, b: number, expectHz: number): number {
  const W = Math.min(b - a, Math.round(Math.max(0.03 * SR, (4 * SR) / expectHz)));
  const lo = Math.max(8, Math.floor(SR / (expectHz * 2.9))), hi = Math.ceil(SR / (expectHz / 2.9));
  if (b - a < W + hi) return NaN;
  const p = a + Math.floor((b - a - W - hi) / 2);
  let best = -2, bl = 0;
  const r: number[] = [];
  for (let l = lo; l <= hi; l++) { const v = ncc(x, p, W, l); r.push(v); if (v > best) { best = v; bl = l; } }
  // the shortest lag that is nearly as good as the best one (a sub-multiple wins ties otherwise)
  for (let l = lo + 1; l < hi; l++) {
    const v = r[l - lo];
    if (v > 0.9 * best && v >= r[l - lo - 1] && v >= r[l - lo + 1]) { bl = l; break; }
  }
  return SR / bl;
}
/** Pitch track around `f0` (cents against `refHz`), 20 ms hop, lag of several periods for precision. */
function trackCents(x: Float32Array, a: number, b: number, f0: number, refHz: number): number[] {
  const T = SR / f0;
  const k = Math.max(1, Math.round((0.016 * SR) / T));
  const W = Math.round(Math.max(0.03 * SR, 3 * T));
  const out: number[] = [];
  const span = Math.max(2, Math.ceil(k * T * 0.035));
  for (let p = a; p + W + k * T + span + 2 < b; p += Math.round(0.02 * SR)) {
    const l0 = Math.round(k * T);
    let best = -2, bl = l0;
    for (let l = l0 - span; l <= l0 + span; l++) { const v = ncc(x, p, W, l); if (v > best) { best = v; bl = l; } }
    if (best < 0.5) continue;
    const y0 = ncc(x, p, W, bl - 1), y1 = best, y2 = ncc(x, p, W, bl + 1);
    const off = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
    out.push(1200 * Math.log2((k * SR) / (bl + Math.max(-1, Math.min(1, off))) / refHz));
  }
  return out;
}
/** Harmonics against the noise between them, 200 Hz–8 kHz. */
export function harmonicNoise(x: Float32Array, a: number, b: number, f0: number) {
  let N = 8192;
  while (N < (40 * SR) / f0 && N < 32768) N <<= 1;
  while (N > b - a && N > 2048) N >>= 1;
  const w = bh(N), df = SR / N;
  const acc = new Float64Array(N / 2);
  let frames = 0;
  for (let p = a; p + N <= b; p += N >> 2) { const m = fftMag2(x, p, N, w); for (let i = 0; i < m.length; i++) acc[i] += m[i]; frames++; }
  if (!frames) return { hnr: NaN, hiss: NaN, centroid: NaN };
  let hSum = 0, hBins = 0, nSum = 0, nBins = 0, nHi = 0, nHiBins = 0, hiBins = 0, cs = 0, cw = 0;
  for (let i = 1; i < N / 2; i++) {
    const f = i * df;
    if (f > 60 && f < 12000) { cs += f * acc[i]; cw += acc[i]; }
    if (f < 200 || f > 8000) continue;
    const k = Math.max(1, Math.round(f / f0));
    const half = Math.min(0.3 * f0, Math.max(5 * df, 0.012 * k * f0));
    const hi = f >= 2000;
    if (hi) hiBins++;
    if (Math.abs(f - k * f0) <= half) { hSum += acc[i]; hBins++; }
    else { nSum += acc[i]; nBins++; if (hi) { nHi += acc[i]; nHiBins++; } }
  }
  const nMean = nSum / Math.max(1, nBins);
  const harm = Math.max(1e-30, hSum - nMean * hBins);
  const noise = nMean * (hBins + nBins);
  const noiseHi = (nHi / Math.max(1, nHiBins)) * hiBins;
  return { hnr: 10 * Math.log10(harm / Math.max(1e-30, noise)), hiss: 10 * Math.log10(Math.max(1e-30, noiseHi) / harm), centroid: cs / Math.max(1e-30, cw) };
}

export interface NoteRow {
  note: number; dyn: string; vel: number; kind: 'held' | 'short';
  cents: number; drift: number; sd: number; hnr: number; hiss: number; centroid: number;
  level: number; onsetMs: number; riseMs: number; overDb: number; decayDbPerSec: number; broke: boolean; silent: boolean;
}

export function analyseNote(x: Float32Array, at: number, hold: number, note: number, kind: 'held' | 'short', plucked: boolean): Omit<NoteRow, 'dyn' | 'vel'> {
  const S = (t: number) => Math.max(0, Math.min(x.length, Math.round(t * SR)));
  const hz = hzOf(note);
  const sa = kind === 'held' ? at + 0.35 : at + 0.07;
  const sb = kind === 'held' ? at + hold - 0.05 : at + hold + 0.03;
  const steady = rms(x, S(sa), S(sb));
  // envelope: 10 ms RMS every 2.5 ms from 30 ms before the note
  const H = Math.round(0.0025 * SR), Wn = Math.round(0.01 * SR);
  const env: number[] = [];
  const e0 = S(at - 0.03);
  for (let p = e0; p + Wn < S(at + hold + 0.2); p += H) env.push(rms(x, p, p + Wn));
  const tOf = (i: number) => ((e0 + i * H + Wn / 2) / SR - at) * 1000;
  const ref = plucked ? Math.max(...env) : steady;
  const i10 = env.findIndex((v) => v >= ref * 0.1), i90 = env.findIndex((v) => v >= ref * 0.9);
  const first = env.slice(0, Math.round(0.18 / 0.0025));
  const silent = steady < 1e-5;
  let cents = NaN, drift = NaN, sd = NaN, broke = false, hn = { hnr: NaN, hiss: NaN, centroid: NaN };
  if (!silent) {
    const f0c = coarseF0(x, S(sa), S(sb), hz);
    const off = 1200 * Math.log2(f0c / hz);
    // too few periods in a short low note to say (not a break)
    const tooShort = kind === 'short' && (6 * SR) / hz > (sb - sa) * SR;
    broke = !tooShort && !(Math.abs(off) < 45);
    const tr = trackCents(x, S(kind === 'held' ? at + 0.12 : at + 0.05), S(sb), broke || !Number.isFinite(f0c) ? hz : f0c, hz);
    if (tr.length) {
      const body = kind === 'held' ? tr.slice(Math.round(tr.length * 0.2)) : tr;
      cents = median(body);
      const third = Math.max(1, Math.floor(tr.length / 3));
      drift = median(tr.slice(-third)) - median(tr.slice(0, third));
      const m = mean(body);
      sd = Math.sqrt(mean(body.map((c) => (c - m) ** 2)));
    }
    if (kind === 'held' && Number.isFinite(cents)) hn = harmonicNoise(x, S(sa), S(sb), hz * 2 ** (cents / 1200));
  }
  // decay while held (plucked chairs): dB per second from 150 ms on
  let decay = NaN;
  if (kind === 'held') {
    const a = rms(x, S(at + 0.15), S(at + 0.3)), b = rms(x, S(at + hold - 0.2), S(at + hold - 0.05));
    decay = (db(b) - db(a)) / (hold - 0.35);
  }
  return {
    note, kind, cents, drift, sd, hnr: hn.hnr, hiss: hn.hiss, centroid: hn.centroid, level: db(steady),
    onsetMs: i10 >= 0 ? tOf(i10) : NaN, riseMs: i10 >= 0 && i90 >= 0 ? (i90 - i10) * 2.5 : NaN,
    overDb: db(Math.max(...first) / Math.max(1e-9, steady)), decayDbPerSec: decay, broke, silent,
  };
}

export function wav(file: string, x: Float32Array, norm = true) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  let pk = 1e-9;
  for (const v of x) pk = Math.max(pk, Math.abs(v));
  const g = norm ? 0.89 / pk : 1;
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x[i] * g * 32767))), 44 + i * 2);
  fs.writeFileSync(file, b);
}
function readWav(file: string): { x: Float32Array; sr: number } {
  const b = fs.readFileSync(file);
  let p = 12, fmt = 1, ch = 1, sr = 44100, bits = 16, data: Buffer | null = null;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), len = b.readUInt32LE(p + 4);
    if (id === 'fmt ') { fmt = b.readUInt16LE(p + 8); ch = b.readUInt16LE(p + 10); sr = b.readUInt32LE(p + 12); bits = b.readUInt16LE(p + 22); }
    if (id === 'data') { data = b.subarray(p + 8, Math.min(b.length, p + 8 + len)); break; }
    p += 8 + len + (len & 1);
  }
  if (!data) throw new Error('no data chunk');
  const bytes = bits / 8, n = Math.floor(data.length / (bytes * ch));
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < ch; c++) {
      const o = (i * ch + c) * bytes;
      s += fmt === 3 ? data.readFloatLE(o) : bits === 16 ? data.readInt16LE(o) / 32768 : bits === 24 ? data.readIntLE(o, 3) / 8388608 : data.readInt32LE(o) / 2147483648;
    }
    x[i] = s / ch;
  }
  return { x, sr };
}

// ── run ─────────────────────────────────────────────────────────────────────
/** The ranges the 8.9 arranger writes for the string sections (services/jazz/strings.ts). */
const JAZZ_RANGE: Partial<Record<OpusRigId, [number, number]>> = { cello: [38, 57], viola: [50, 72], violin2: [55, 79], violin1: [60, 88] };
function benchNotes(id: OpusRigId, step: number): number[] {
  const s = OPUS_RIGS[id];
  const [lo, hi] = [Number(flag('lo') ?? JAZZ_RANGE[id]?.[0] ?? s.floor + 1), Number(flag('hi') ?? JAZZ_RANGE[id]?.[1] ?? s.ceiling - 1)];
  const out: number[] = [];
  for (let n = lo; n <= hi; n += step) out.push(n);
  return out;
}

export function measureChair(mod: WebAssembly.Module, id: OpusRigId, step: number, wavDir?: string): { rows: NoteRow[]; legatoDipDb: number; legatoBumpDb: number; speed: number } {
  const spec = OPUS_RIGS[id];
  const notes = benchNotes(id, step);
  const ev: OpusNoteEvent[] = [];
  const plan: Array<{ at: number; hold: number; note: number; dyn: string; vel: number; kind: 'held' | 'short' }> = [];
  let t = 0.3;
  const dyns = flag('dyn')?.split(',');
  for (const [dyn, vel] of DYNAMICS) {
    if (dyns && !dyns.includes(dyn)) continue;
    for (const note of notes) { plan.push({ at: t, hold: HELD, note, dyn, vel, kind: 'held' }); t += HELD + HELD_GAP; }
    for (const note of notes) { plan.push({ at: t, hold: SHORT, note, dyn, vel, kind: 'short' }); t += SHORT + SHORT_GAP; }
  }
  // a slurred line at medium: eight notes back to back
  const mid = Math.round(spec.floor + (spec.ceiling - spec.floor) * 0.45);
  const legAt = t + 0.3;
  const steps = [0, 2, 4, 5, 7, 5, 4, 2];
  steps.forEach((s, i) => ev.push({ at: legAt + i * 0.4, rig: id, note: mid + s, velocity: 0.6, holdSec: 0.4, role: 'melody', movementIndex: 0 }));
  for (const p of plan) ev.push({ at: p.at, rig: id, note: p.note, velocity: p.vel, holdSec: p.hold, role: 'melody', movementIndex: 0 });
  ev.sort((a, b) => a.at - b.at);
  const dur = legAt + steps.length * 0.4 + 1.5;
  const t0 = performance.now();
  const x = renderChair(mod, id, ev, dur);
  const speed = dur / ((performance.now() - t0) / 1000);
  if (wavDir) wav(path.join(wavDir, `${id}.wav`), x);
  const rows = plan.map((p) => ({ ...analyseNote(x, p.at, p.hold, p.note, p.kind, Boolean(spec.plucked)), dyn: p.dyn, vel: p.vel }));
  // legato: the level around each note change against the line's own level
  const S = (s: number) => Math.round(s * SR);
  const line = rms(x, S(legAt + 0.15), S(legAt + steps.length * 0.4 - 0.05));
  let dip = 0, bump = 0;
  for (let i = 1; i < steps.length; i++) {
    const c = legAt + i * 0.4;
    let lo = Infinity, hi = 0;
    for (let p = S(c - 0.03); p < S(c + 0.09); p += 120) { const v = rms(x, p, p + 480); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    dip += db(lo / line); bump += db(hi / line);
  }
  return { rows, legatoDipDb: dip / (steps.length - 1), legatoBumpDb: bump / (steps.length - 1), speed };
}

const f1 = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
export function summarise(id: OpusRigId, r: ReturnType<typeof measureChair>): string[] {
  const lines: string[] = [];
  for (const [dyn] of DYNAMICS) {
    const held = r.rows.filter((q) => q.dyn === dyn && q.kind === 'held');
    if (!held.length) continue;
    const short = r.rows.filter((q) => q.dyn === dyn && q.kind === 'short');
    const ok = held.filter((q) => !q.broke && !q.silent && Number.isFinite(q.cents));
    const okS = short.filter((q) => !q.broke && !q.silent && Number.isFinite(q.cents));
    const worst = (v: NoteRow[]) => v.reduce<NoteRow | null>((w, q) => (!w || Math.abs(q.cents) > Math.abs(w.cents) ? q : w), null);
    const w = worst(ok), ws = worst(okS);
    const bad = [...held, ...short].filter((q) => q.broke || q.silent).map((q) => `${noteName(q.note)}${q.kind === 'short' ? 's' : ''}${q.silent ? '(silent)' : ''}`);
    lines.push([
      id, dyn,
      f1(median(ok.map((q) => q.cents))), w ? `${f1(w.cents)} ${noteName(w.note)}` : '—',
      f1(mean(ok.map((q) => Math.abs(q.drift)))),
      f1(median(okS.map((q) => q.cents))), ws ? `${f1(ws.cents)} ${noteName(ws.note)}` : '—',
      f1(median(ok.map((q) => q.hnr))), f1(median(ok.map((q) => q.hiss))),
      f1(mean(held.map((q) => q.onsetMs)), 0), f1(mean(held.map((q) => q.riseMs)), 0), f1(mean(held.map((q) => q.overDb))),
      f1(mean(held.map((q) => q.level))), f1(mean(ok.map((q) => q.centroid)), 0),
      f1(mean(held.map((q) => q.decayDbPerSec))),
      dyn === 'med' ? `${f1(r.legatoDipDb)}/${f1(r.legatoBumpDb)}` : '',
      bad.join(' '),
    ].join('\t'));
  }
  return lines;
}
export const HEADER = ['chair', 'dyn', 'cents', 'worst', '|drift|', 'short¢', 'worst short', 'HNR dB', 'hiss dB', 'onset ms', 'rise ms', 'over dB', 'level dB', 'cent. Hz', 'decay dB/s', 'legato dip/bump', 'breaks'].join('\t');

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve('scripts/opus/measureJazzChairs.ts');
if (isMain) {
  const file = flag('file');
  if (file) {
    // a reference recording: breath noise of its loudest second (resampling not needed: bins are in Hz)
    const raw = readWav(file);
    let x = raw.x;
    if (raw.sr !== SR) {
      // linear resample to the bench rate (fine below 8 kHz, where the measures look)
      const n = Math.floor((x.length * SR) / raw.sr);
      const y = new Float32Array(n);
      for (let i = 0; i < n; i++) { const q = (i * raw.sr) / SR, j = Math.floor(q), f = q - j; y[i] = x[j] * (1 - f) + (x[j + 1] ?? 0) * f; }
      x = y;
    }
    const f0 = Number(flag('f0'));
    const from = Number(flag('from') ?? 0.3), to = Number(flag('to') ?? Math.min(x.length / SR - 0.1, from + 1.2));
    const tr = trackCents(x, Math.round(from * SR), Math.round(to * SR), f0, f0);
    const c = median(tr);
    const hn = harmonicNoise(x, Math.round(from * SR), Math.round(to * SR), f0 * 2 ** (c / 1200));
    console.log(`${path.basename(file)}\tf0 ${f1(f0 * 2 ** (c / 1200), 2)} Hz (${f1(c)} c from ${f0})\tHNR ${f1(hn.hnr)} dB\thiss ${f1(hn.hiss)} dB\tcentroid ${f1(hn.centroid, 0)} Hz\tlevel ${f1(db(rms(x, Math.round(from * SR), Math.round(to * SR))))} dB`);
  } else {
    const outDir = args.find((a) => !a.startsWith('--'));
    if (!outDir) throw new Error('usage: measureJazzChairs.ts <outDir> [--only=a,b] [--wav] [--step=4]');
    fs.mkdirSync(outDir, { recursive: true });
    const only = flag('only')?.split(',');
    const step = Number(flag('step') ?? 3);
    const mod = new WebAssembly.Module(fs.readFileSync(flag('wasm') ?? WASM));
    const ids = CHAIRS.filter((c) => !only || only.includes(c));
    // --set=1913:0.2,1914:0  try engine params on the chairs being measured (not saved anywhere)
    const sets = flag('set')?.split(',').map((kv) => kv.split(':').map(Number) as [number, number]);
    if (sets) {
      for (const id of ids) {
        const spec = OPUS_RIGS[id];
        const base = spec.buildParams;
        (OPUS_RIGS as Record<string, unknown>)[id] = { ...spec, buildParams: (o: never) => { const m = new Map(base(o)); for (const [k, v] of sets) m.set(k, v); return [...m.entries()]; } };
      }
    }
    console.log(HEADER);
    for (const id of ids) {
      try {
        const r = measureChair(mod, id, step, args.includes('--wav') ? outDir : undefined);
        fs.writeFileSync(path.join(outDir, `${id}.json`), JSON.stringify(r, null, 1));
        const lines = summarise(id, r);
        fs.writeFileSync(path.join(outDir, `${id}.tsv`), lines.join('\n') + '\n');
        console.log(lines.join('\n'));
      } catch (err) {
        console.log(`${id}\tERROR ${(err as Error).message}`);
      }
    }
  }
}

// Pulse 8.3 — the forms an "only yours" moment can take.
//
// Before: every moment was one soloist over a borrowed progression, its melody one of four fixed
// patterns. Now a moment is one of ten musical IDEAS, each written fresh from the moment's seed and
// each changing what the band does underneath:
//
//   solo-story     a solo that tells a story: motif, answer, sequence, climax, resolution
//   key-lift       the same storytelling solo a step (or a fourth) above the song's key
//   hook-echo      the song's own hook, re-voiced: slowed to half speed, restated or inverted,
//                  re-harmonised over the moment's chords
//   call-response  the hook calls, a new voice answers
//   phase          a seven-note cell against itself, the second voice drifting a 16th every two
//                  bars (Reich-style phasing) — hypnotic
//   hemiola        a rolling three-against-four arpeggio that switches to triplets halfway
//   air-pocket     drums and bass fall away: slow swelling chords with suspensions, a rising run out
//   chorale        four-part brass or choir chorale, the soprano walking through the changes
//   glitch-edit    the hook chopped, stuttered and pitched up like a producer's live re-edit
//   bass-lead      the bass player takes the solo over a half-time beat
//
// Every pitch is checked against the bar's chord: strong or long notes land on chord tones, short
// passing notes stay in the scale and never sit a semitone above a chord tone.

import { SCALES } from '../../melos/theory';
import { mulberry32, swungStepBeat, type PulseNoteEvent } from '../algorithms';
import { voiceSmoothClubChord, type ResolvedChord } from '../harmony';

export type MomentFormId =
  | 'solo-story' | 'key-lift' | 'hook-echo' | 'call-response' | 'phase'
  | 'hemiola' | 'air-pocket' | 'chorale' | 'glitch-edit' | 'bass-lead';

/** What the band does under the moment (applied by bandTreatment.ts). */
export type MomentBand = 'full' | 'groove-light' | 'pulse' | 'air' | 'air-half' | 'halftime' | 'stutter';

export interface HookNote { beat: number; midi: number; len: number; vel: number }

export interface MomentCtx {
  startBar: number;
  bars: number;
  /** Chord for a bar of the section (0-based inside the section). */
  chordAt: (b: number) => ResolvedChord;
  keyPc: number;
  scaleId: string;
  lo: number;
  hi: number;
  swing: number;
  seed: number;
  /** The song's hook (lead) as heard before the moment, beats relative to its window start. */
  hook: HookNote[];
  /** Drop 2's last bars: the moment comes back briefly over the full song. */
  callback: boolean;
}

// ── pitch helpers ───────────────────────────────────────────────────────────────────────────────

function scalePcs(keyPc: number, scaleId: string): number[] {
  const iv = (SCALES.find((s) => s.id === scaleId) ?? SCALES.find((s) => s.id === 'minor'))?.intervals ?? [0, 2, 3, 5, 7, 8, 10];
  const seven = iv.length >= 7 ? iv : [0, 2, 3, 5, 7, 8, 10];
  return seven.map((i) => (keyPc + i) % 12);
}

class Pitch {
  readonly scale: number[];
  constructor(readonly ctx: MomentCtx) { this.scale = scalePcs(ctx.keyPc, ctx.scaleId); }
  inScale(m: number) { return this.scale.includes(((m % 12) + 12) % 12); }
  isChordTone(m: number, ch: ResolvedChord) { return ch.pcs.includes(((m % 12) + 12) % 12); }
  /** Nearest scale tone (ties go down). */
  snapScale(m: number): number {
    for (let d = 0; d < 7; d++) { if (this.inScale(m - d)) return m - d; if (this.inScale(m + d)) return m + d; }
    return m;
  }
  /** Nearest chord tone (ties go toward `bias`). */
  chordTone(m: number, ch: ResolvedChord, bias = 0): number {
    for (let d = 0; d < 12; d++) {
      const a = bias >= 0 ? m + d : m - d, b = bias >= 0 ? m - d : m + d;
      if (this.isChordTone(a, ch)) return a;
      if (this.isChordTone(b, ch)) return b;
    }
    return m;
  }
  /** Move k scale steps from a scale tone. */
  step(m: number, k: number): number {
    let x = this.snapScale(m);
    const dir = Math.sign(k);
    for (let i = 0; i < Math.abs(k); i++) { x += dir; while (!this.inScale(x)) x += dir; }
    return x;
  }
  /** A semitone above a chord tone, held: the classic wrong note. */
  isAvoid(m: number, ch: ResolvedChord) { return !this.isChordTone(m, ch) && this.isChordTone(m - 1, ch); }
  /** Fold into the voice's range by octaves. */
  fit(m: number) { const { lo, hi } = this.ctx; let x = m; while (x > hi) x -= 12; while (x < lo) x += 12; return Math.min(hi, Math.max(lo, x)); }
  /** Realise a note: strong/long → chord tone; passing → scale, never an avoid note. */
  realise(m: number, ch: ResolvedChord, strong: boolean, bias = 0): number {
    let x = this.fit(m);
    if (strong) x = this.chordTone(x, ch, bias);
    else { x = this.snapScale(x); if (this.isAvoid(x, ch)) x = this.chordTone(x, ch, -1); }
    return this.fit(x);
  }
  /** Chord tones of a chord inside [lo, hi], ascending. */
  tones(ch: ResolvedChord, lo = this.ctx.lo, hi = this.ctx.hi): number[] {
    const out: number[] = [];
    for (let m = lo; m <= hi; m++) if (this.isChordTone(m, ch)) out.push(m);
    return out;
  }
}

const at = (ctx: MomentCtx, bar: number, beatInBar: number) => {
  const step = beatInBar * 4;
  const swung = Number.isInteger(step) ? swungStepBeat(step, ctx.swing) : beatInBar;
  return (ctx.startBar + bar) * 4 + swung;
};
const note = (beat: number, midi: number, vel: number, len: number, extra: Partial<PulseNoteEvent> = {}): PulseNoteEvent =>
  ({ beat, seat: 'unique', midi, vel: Math.max(0.2, Math.min(0.97, vel)), len: Math.max(0.08, len), ...extra });

// ── the storytelling solo (solo-story, key-lift, call-response answers, bass-lead) ────────────

type Cell = Array<[number, number]>; // [onset beats, length beats] inside one bar

const LEAD_CELLS: Cell[] = [
  [[0, 1.5], [1.5, 0.5], [2, 1.75]],
  [[0.5, 0.5], [1, 1], [2.5, 0.5], [3, 0.9]],
  [[0, 0.75], [0.75, 0.75], [1.5, 2.2]],
  [[0, 0.5], [0.5, 0.5], [1, 0.5], [1.5, 2.2]],
  [[1, 1], [2, 0.5], [2.5, 1.4]],
  [[0, 0.667], [0.667, 0.667], [1.333, 0.667], [2, 1.8]],
  [[0, 0.25], [0.25, 1.25], [2, 0.5], [2.5, 1.4]],
  [[0.75, 0.25], [1, 1.5], [2.75, 0.25], [3, 0.9]],
];
const BASS_CELLS: Cell[] = [
  [[0, 0.75], [0.75, 0.25], [1.5, 0.5], [2, 1], [3.5, 0.5]],
  [[0, 1.5], [1.75, 0.25], [2, 0.75], [3, 0.5], [3.5, 0.5]],
  [[0, 0.5], [0.75, 0.75], [2, 0.5], [2.5, 0.5], [3, 1]],
  [[0, 0.25], [0.25, 1.25], [2, 0.75], [2.75, 1.1]],
];
const CONTOURS: number[][] = [[1, 1, -2], [2, -1, -1], [-1, -1, 3], [3, -1, -1, -1], [0, 1, 2], [-2, 1, 1], [1, 2, -1, -2]];
const CADENCE: Cell = [[0, 0.5], [0.5, 2.9]];

interface SoloOpts { cells: Cell[]; bass?: boolean; fromBar?: number; toBar?: number; velScale?: number }

function writeSolo(ctx: MomentCtx, P: Pitch, o: SoloOpts): PulseNoteEvent[] {
  const r = mulberry32((ctx.seed ^ 0x51a1) >>> 0);
  const out: PulseNoteEvent[] = [];
  const motif = o.cells[Math.floor(r() * o.cells.length)];
  let answer = o.cells[Math.floor(r() * o.cells.length)];
  if (answer === motif) answer = o.cells[(o.cells.indexOf(motif) + 1) % o.cells.length];
  const contour = CONTOURS[Math.floor(r() * CONTOURS.length)];
  const span = ctx.hi - ctx.lo;
  const from = o.fromBar ?? 0, to = o.toBar ?? ctx.bars;
  const units = Math.ceil((to - from) / 4);
  const arc = (u: number) => (units <= 1 ? 0.8 : [0.66, 0.72, 0.84, 0.74][Math.min(3, Math.round((u / Math.max(1, units - 1)) * 3))]);
  let prev = P.fit(ctx.lo + Math.round(span * 0.35));

  const play = (bar: number, cell: Cell, start: number, steps: number[], vel: number, target?: 'third' | 'root') => {
    const ch = ctx.chordAt(bar);
    let p = start;
    cell.forEach(([on, len], i) => {
      if (i > 0) {
        let nx = P.step(p, steps[(i - 1) % steps.length]);
        if (nx > ctx.hi || nx < ctx.lo) nx = P.step(p, -steps[(i - 1) % steps.length]);
        p = nx;
      }
      const last = i === cell.length - 1;
      const strong = on % 2 === 0 || len >= 1 || last;
      let m = P.realise(p, ch, strong, steps[0] ?? 0);
      if (last && target) {
        const want = target === 'root' ? ch.rootPc : ch.pcs[1] ?? ch.rootPc;
        const cands: number[] = [];
        for (let x = ctx.lo; x <= ctx.hi; x++) if (((x % 12) + 12) % 12 === want) cands.push(x);
        const best = cands.sort((a, b) => Math.abs(a - p) - Math.abs(b - p))[0];
        if (best !== undefined) m = best;
      }
      const lenFit = Math.min(len, 4 - on - 0.05);
      const extra: Partial<PulseNoteEvent> = {};
      if (o.bass && i > 0 && len <= 0.5 && Math.abs(m - p) <= 2) extra.slide = true;
      out.push(note(at(ctx, bar, on), m, (vel + (i === 0 ? 0.06 : len < 0.5 ? -0.05 : 0)) * (o.velScale ?? 1), lenFit, extra));
      p = m;
    });
    return p;
  };

  for (let u = 0; u < units; u++) {
    const b0 = from + u * 4;
    const vel = arc(u);
    const climax = units >= 3 && u === units - 2;
    const finalUnit = u === units - 1;
    const lift = Math.round(span * (climax ? 0.62 : finalUnit ? 0.42 : 0.3 + 0.08 * u));
    let start = P.fit(P.snapScale(ctx.lo + lift));
    if (Math.abs(start - prev) > 7) start = P.fit(P.step(prev, Math.sign(start - prev) * 3));
    const bars = Math.min(4, to - b0);
    for (let k = 0; k < bars; k++) {
      const bar = b0 + k;
      if (climax && k < 3) {
        // Climax: the motif breaks into a rising run of 8ths, two steps higher each bar.
        const ch = ctx.chordAt(bar);
        let p = P.step(start, k * 2);
        for (let e = 0; e < 7; e++) {
          const m = P.realise(p, ch, e % 2 === 0);
          out.push(note(at(ctx, bar, e * 0.5), m, vel + 0.04 * k, e === 6 ? 0.9 : 0.42));
          p = P.step(p, e % 3 === 2 ? -1 : 1);
        }
        prev = p;
        continue;
      }
      if (k === 3 || bar === to - 1) { prev = play(bar, CADENCE, prev, [1], vel - 0.04, finalUnit || u % 2 === 1 ? 'root' : 'third'); continue; }
      if (k === 0) prev = play(bar, motif, start, contour, vel);
      else if (k === 1) prev = play(bar, answer, prev, contour.map((s) => -s), vel - 0.02);
      else prev = play(bar, motif, P.step(start, u % 2 === 0 ? 2 : -2), contour, vel + 0.02);
    }
  }
  return out;
}

// ── forms ───────────────────────────────────────────────────────────────────────────────────────

function hookToSection(ctx: MomentCtx, P: Pitch, mode: 'augment' | 'restate' | 'invert'): PulseNoteEvent[] {
  if (!ctx.hook.length) return writeSolo(ctx, P, { cells: LEAD_CELLS });
  const total = ctx.bars * 4;
  const median = [...ctx.hook].map((h) => h.midi).sort((a, b) => a - b)[Math.floor(ctx.hook.length / 2)];
  const centre = Math.round((ctx.lo + ctx.hi) / 2);
  const oct = Math.round((centre - median) / 12) * 12;
  const first = ctx.hook[0].midi;
  // One pass of the hook (slowed to half speed for 'augment'), repeated until the section is full;
  // 'invert' answers every other pass upside down, and the last pass lifts an octave.
  const base = mode === 'augment' ? ctx.hook.map((h) => ({ ...h, beat: h.beat * 2, len: Math.min(3, h.len * 2) })) : ctx.hook;
  const passLen = Math.max(16, Math.ceil((Math.max(...base.map((h) => h.beat)) + 0.01) / 16) * 16);
  const passes = Math.max(1, Math.ceil(total / passLen));
  const src: HookNote[] = [];
  for (let p = 0; p < passes; p++) {
    for (const h of base) {
      let m = h.midi;
      if (mode === 'invert' && p % 2 === 1) m = P.step(first, -scaleSteps(P, first, h.midi));
      src.push({ ...h, beat: h.beat + p * passLen, midi: m + (p === passes - 1 && passes > 1 ? 12 : 0) });
    }
  }
  const out: PulseNoteEvent[] = [];
  for (const h of src) {
    if (h.beat >= total - 1.5) continue;
    const bar = Math.floor(h.beat / 4);
    const inBar = h.beat - bar * 4;
    const strong = inBar % 1 === 0 || h.len >= 1;
    const m = P.realise(h.midi + oct, ctx.chordAt(bar), strong);
    out.push(note((ctx.startBar + bar) * 4 + inBar, m, 0.62 + h.vel * 0.3, Math.min(h.len, total - 1.5 - h.beat)));
  }
  return out;
}

function scaleSteps(P: Pitch, a: number, b: number): number {
  let n = 0, x = P.snapScale(a);
  const t = P.snapScale(b), dir = Math.sign(t - x);
  while (x !== t && Math.abs(n) < 24) { x = P.step(x, dir); n += dir; }
  return n;
}

function callResponse(ctx: MomentCtx, P: Pitch): PulseNoteEvent[] {
  const out: PulseNoteEvent[] = [];
  const hookBars = Math.max(1, Math.ceil((ctx.hook.at(-1)?.beat ?? 0) / 4));
  for (let u = 0; u * 4 < ctx.bars; u++) {
    const b0 = u * 4;
    // Call: two bars of the hook (cycling through it), placed in the voice's range.
    const piece = ctx.hook.length ? (u * 2) % Math.max(2, hookBars) : 0;
    const call = ctx.hook.filter((h) => h.beat >= piece * 4 && h.beat < piece * 4 + 8);
    if (call.length) {
      const med = call.map((h) => h.midi).sort((a, b) => a - b)[Math.floor(call.length / 2)];
      const oct = Math.round((Math.round((ctx.lo + ctx.hi) / 2) - med) / 12) * 12;
      for (const h of call) {
        const rel = h.beat - piece * 4;
        const bar = b0 + Math.floor(rel / 4);
        if (bar >= ctx.bars) continue;
        const inBar = rel % 4;
        out.push(note((ctx.startBar + bar) * 4 + inBar, P.realise(h.midi + oct, ctx.chordAt(bar), inBar % 1 === 0 || h.len >= 1), 0.66 + h.vel * 0.25, Math.min(h.len, 7.8 - rel)));
      }
    }
    // Response: the new voice answers for two bars, ending home.
    out.push(...writeSolo({ ...ctx, seed: ctx.seed + u * 7919 }, P, { cells: LEAD_CELLS, fromBar: b0 + 2, toBar: Math.min(ctx.bars, b0 + 4) }));
  }
  return out;
}

function phase(ctx: MomentCtx, P: Pitch): PulseNoteEvent[] {
  const r = mulberry32((ctx.seed ^ 0xf4a5e) >>> 0);
  const out: PulseNoteEvent[] = [];
  const CELL = 12; // 16ths: three beats against four
  const hits = [0, 2, 3, 5, 7, 9, 10].map((x) => (x + Math.floor(r() * 3)) % CELL).sort((a, b) => a - b).filter((x, i, a) => a.indexOf(x) === i);
  const major = P.inScale(ctx.keyPc + 4);
  const pent = (major ? [0, 2, 4, 7, 9] : [0, 3, 5, 7, 10]).map((i) => (ctx.keyPc + i) % 12);
  const pool: number[] = [];
  const lo = Math.max(ctx.lo, ctx.lo + 2), hi = Math.min(ctx.hi, lo + 17);
  for (let m = lo; m <= hi; m++) if (pent.includes(m % 12)) pool.push(m);
  let idx = Math.floor(pool.length / 2);
  const pitches = hits.map(() => { idx = Math.max(0, Math.min(pool.length - 1, idx + [-2, -1, 1, 2, 1, -1][Math.floor(r() * 6)])); return pool[idx]; });
  const endBeat = ctx.bars * 4 - (ctx.callback ? 0 : 1);
  // offset16(beat) = how many 16ths late this voice runs at that point of the section.
  const voice = (offset16: (pos: number) => number, octave: number, velMul: number, fromBeat: number) => {
    for (let s = 0; ; s++) {
      const cellStart = Math.floor(s / hits.length) * CELL;
      const k = s % hits.length;
      const pos16 = cellStart + hits[k];
      const beat = pos16 / 4 + offset16(pos16 / 4) / 4;
      if (beat >= endBeat) break;
      if (beat < fromBeat) continue;
      const bar = Math.floor(beat / 4);
      const ch = ctx.chordAt(bar);
      let m = pitches[k] + octave;
      if (P.isAvoid(m, ch) || (!P.isChordTone(m, ch) && P.isChordTone(m + 1, ch) && !P.inScale(m))) m = P.chordTone(m, ch);
      const swell = 0.6 + 0.25 * (beat / (ctx.bars * 4));
      out.push(note((ctx.startBar) * 4 + beat, m, (k === 0 ? swell + 0.1 : swell) * velMul, 0.34));
    }
  };
  voice(() => 0, 0, 1, 0);
  if (!ctx.callback && ctx.bars >= 8) {
    // The second voice enters a quarter of the way in, one 16th late, and slips one more 16th
    // every two bars.
    const fromBeat = Math.max(4, Math.floor(ctx.bars / 4)) * 4;
    voice((beat) => 1 + Math.floor(Math.max(0, beat - fromBeat) / 8), 12, 0.72, fromBeat);
  }
  return out;
}

function hemiola(ctx: MomentCtx, P: Pitch): PulseNoteEvent[] {
  const out: PulseNoteEvent[] = [];
  let climb = 0;
  const half = ctx.callback ? ctx.bars : Math.floor(ctx.bars / 2);
  for (let b = 0; b < ctx.bars; b++) {
    const ch = ctx.chordAt(b);
    const tones = P.tones(ch, ctx.lo, Math.min(ctx.hi, ctx.lo + 26));
    if (!tones.length) continue;
    const last = b === ctx.bars - 1 && !ctx.callback;
    const triplets = b >= half && !last;
    const unit = triplets ? 1 / 3 : 0.25;
    const count = last ? 10 : Math.round(4 / unit);
    for (let s = 0; s < count; s++) {
      const group = Math.floor(s / 3), inGroup = s % 3;
      const i = Math.min(tones.length - 1, (((group + climb) % tones.length) + inGroup) % tones.length + (last ? Math.floor(s / 2) : 0));
      const m = tones[Math.min(tones.length - 1, i)];
      const prog = (b + s / count) / ctx.bars;
      out.push(note((ctx.startBar + b) * 4 + s * unit, m, (inGroup === 0 ? 0.74 : 0.58) + 0.16 * prog, unit * 1.4));
    }
    if (last) out.push(note((ctx.startBar + b) * 4 + 2.5, tones[tones.length - 1], 0.86, 1.2));
    climb += 1;
  }
  return out;
}

function airPocket(ctx: MomentCtx, P: Pitch): PulseNoteEvent[] {
  const out: PulseNoteEvent[] = [];
  let prev: number[] | undefined;
  const centre = Math.round((ctx.lo + ctx.hi) / 2);
  const runBars = ctx.callback ? 0 : 2;
  for (let b = 0; b < ctx.bars - runBars; b += 2) {
    const ch = ctx.chordAt(b);
    const v = voiceSmoothClubChord(ch, centre, prev, { voices: 5, spread: true }).map((m) => P.fit(m));
    prev = v;
    const span = Math.min(2, ctx.bars - runBars - b);
    const len = span * 4 - 0.25;
    const swell = 0.48 + 0.24 * (b / ctx.bars);
    const top = Math.max(...v);
    for (const m of v) if (m !== top) out.push(note((ctx.startBar + b) * 4, m, swell, len));
    // The top voice leans on the note above (a suspension) and resolves into the chord.
    const sus = P.step(top, 1);
    if (!P.isChordTone(sus, ch) && sus <= ctx.hi && !ctx.callback) {
      out.push(note((ctx.startBar + b) * 4, sus, swell + 0.06, 2.4));
      out.push(note((ctx.startBar + b) * 4 + 2.5, top, swell + 0.04, len - 2.5));
    } else out.push(note((ctx.startBar + b) * 4, top, swell + 0.04, len));
  }
  if (runBars) {
    // A rising run in 8th-note triplets carries the room into the build.
    const b = ctx.bars - 2;
    let m = P.snapScale(ctx.lo + 2);
    for (let s = 0; s < 21; s++) {
      const ch = ctx.chordAt(b + Math.floor(s / 12));
      out.push(note((ctx.startBar + b) * 4 + s / 3, P.realise(m, ch, s % 3 === 0), 0.5 + 0.4 * (s / 21), 0.4));
      m = P.step(m, 1);
      if (m > ctx.hi) m -= 12;
    }
    out.push(note((ctx.startBar + b + 1) * 4 + 3, P.chordTone(P.fit(m), ctx.chordAt(b + 1)), 0.9, 0.95));
  }
  return out;
}

function chorale(ctx: MomentCtx, P: Pitch): PulseNoteEvent[] {
  const out: PulseNoteEvent[] = [];
  let prev: number[] | undefined;
  const centre = Math.round(ctx.lo + (ctx.hi - ctx.lo) * 0.55);
  for (let b = 0; b < ctx.bars; b++) {
    const ch = ctx.chordAt(b);
    const nx = ctx.chordAt(b + 1);
    const v = voiceSmoothClubChord(ch, centre, prev, { voices: 4 }).map((m) => P.fit(m)).sort((a, c) => a - c);
    prev = v;
    const phraseVel = [0.52, 0.62, 0.72, 0.6][b % 4] + 0.1 * (b / ctx.bars);
    const lastTwo = b >= ctx.bars - 2 && !ctx.callback;
    if (lastTwo && b === ctx.bars - 1) continue; // the final chord was held from the bar before
    const len = lastTwo ? 7.8 : 3.9;
    for (const m of v.slice(0, -1)) out.push(note((ctx.startBar + b) * 4, m, phraseVel - 0.06, len));
    const sop = v[v.length - 1];
    const target = P.chordTone(sop, nx);
    const passing = P.step(sop, Math.sign(target - sop));
    if (!lastTwo && Math.abs(target - sop) >= 3 && Math.abs(target - sop) <= 4 && !P.isAvoid(passing, ch)) {
      out.push(note((ctx.startBar + b) * 4, sop, phraseVel, 2));
      out.push(note((ctx.startBar + b) * 4 + 2, passing, phraseVel - 0.04, 1.9));
    } else out.push(note((ctx.startBar + b) * 4, sop, phraseVel, len));
  }
  return out;
}

function glitchEdit(ctx: MomentCtx, P: Pitch): PulseNoteEvent[] {
  const r = mulberry32((ctx.seed ^ 0x611c4) >>> 0);
  // Source: the densest two bars of the hook, else two bars of a written solo.
  let src: HookNote[] = [];
  if (ctx.hook.length) {
    let best = 0, bestN = -1;
    for (let w = 0; w < 32; w += 4) { const n = ctx.hook.filter((h) => h.beat >= w && h.beat < w + 8).length; if (n > bestN) { bestN = n; best = w; } }
    src = ctx.hook.filter((h) => h.beat >= best && h.beat < best + 8).map((h) => ({ ...h, beat: h.beat - best }));
  }
  if (src.length < 3) src = writeSolo({ ...ctx, startBar: 0, bars: 2 }, new Pitch(ctx), { cells: LEAD_CELLS }).map((n) => ({ beat: n.beat, midi: n.midi, len: n.len, vel: n.vel }));
  const out: PulseNoteEvent[] = [];
  const centre = Math.round((ctx.lo + ctx.hi) / 2);
  const med = src.map((h) => h.midi).sort((a, b) => a - b)[Math.floor(src.length / 2)];
  const oct = Math.round((centre - med) / 12) * 12;
  for (let b = 0; b < ctx.bars; b++) {
    const ch = ctx.chordAt(b);
    const busy = b % 4 === 3 ? 0.5 : b % 4 === 1 ? 0.3 : 0.15;
    const last = b === ctx.bars - 1 && !ctx.callback;
    for (let sl = 0; sl < 8; sl++) {
      const srcBeat = ((b % 2) * 4 + sl * 0.5);
      const inSlice = src.filter((h) => h.beat >= srcBeat && h.beat < srcBeat + 0.5);
      const t = (ctx.startBar + b) * 4 + sl * 0.5;
      const base = inSlice[0] ? P.realise(inSlice[0].midi + oct, ch, sl % 2 === 0) : P.chordTone(centre, ch);
      if (last) {
        const reps = sl < 4 ? 2 : sl < 6 ? 4 : 0;
        for (let k = 0; k < reps; k++) out.push(note(t + k * (0.5 / reps), P.chordTone(base, ch), 0.6 + 0.04 * sl, 0.45 / reps));
        continue;
      }
      const x = r();
      if (x < busy * 0.45) {
        for (let k = 0; k < 4; k++) out.push(note(t + k * 0.125, base, 0.52 + 0.08 * k, 0.1));
      } else if (x < busy * 0.7) {
        const up = base + 12 <= ctx.hi + 7 ? base + 12 : base;
        out.push(note(t, base, 0.66, 0.12), note(t + 0.25, up, 0.7, 0.12), note(t + 0.375, up, 0.62, 0.1));
      } else if (x < busy) {
        continue; // a gap: the edit drops out
      } else {
        for (const h of inSlice) out.push(note(t + (h.beat - srcBeat), P.realise(h.midi + oct, ch, h.len >= 0.5), 0.6 + h.vel * 0.3, Math.min(h.len, 0.5)));
      }
    }
  }
  return out;
}

// ── dispatch ────────────────────────────────────────────────────────────────────────────────────

export function composeMomentForm(form: MomentFormId, ctx: MomentCtx): PulseNoteEvent[] {
  const P = new Pitch(ctx);
  switch (form) {
    case 'hook-echo': {
      const mode = (['augment', 'restate', 'invert'] as const)[ctx.seed % 3];
      return ctx.callback ? hookToSection(ctx, P, 'restate') : hookToSection(ctx, P, mode);
    }
    case 'call-response': return ctx.callback ? writeSolo(ctx, P, { cells: LEAD_CELLS }) : callResponse(ctx, P);
    case 'phase': return phase(ctx, P);
    case 'hemiola': return hemiola(ctx, P);
    case 'air-pocket': return airPocket(ctx, P);
    case 'chorale': return chorale(ctx, P);
    case 'glitch-edit': return glitchEdit(ctx, P);
    case 'bass-lead': return writeSolo(ctx, P, { cells: BASS_CELLS, bass: true });
    case 'key-lift':
    case 'solo-story':
    default: return writeSolo(ctx, P, { cells: LEAD_CELLS, velScale: ctx.callback ? 0.92 : 1 });
  }
}

// Pulse 8.3 — the forms an "only yours" moment can take.
//
// Each "For You" moment is one of ten musical ideas, written fresh from the moment's seed with
// full notational phrasing (`articulation`, `slur`, `hairpin`, `dynamic`, `slide`, grace scoops)
// so Plajah's 3-axis MPE physical instruments perform it like a live studio virtuoso:
//
//   solo-story     a 4-unit storytelling solo: intimate statement, conversational answer, soaring
//                  vocal climax with ONE signature peak (zero scale drills!), tender resolution
//   key-lift       the same storytelling solo a step (or a fourth) above the song's key
//   hook-echo      the song's own hook, re-voiced with expressive slurs, swells & grace scoops
//   call-response  the hook calls, a new voice answers in a cohesive notational phrase
//   phase          a seven-note cell against itself, drifting a 16th every two bars with breathing waves
//   hemiola        a rolling three-against-four arpeggio that breathes on every 4th bar before triplets
//   air-pocket     drums and bass fall away: staggered suspended voicings (9→8 / 4→3) & lyrical turn
//   chorale        four-part brass or choir chorale with staggered breath bloom & passing guide tones
//   glitch-edit    the hook chopped, stuttered and pitched up like a producer's live re-edit
//   bass-lead      the bass player takes an expressive sliding/pocket solo over a half-time beat
//
// Every pitch is checked against the bar's chord: strong or long notes land on chord tones, short
// passing notes stay in the scale and never sit a semitone above a chord tone.

import { SCALES } from '../../melos/theory';
import {
  mulberry32,
  swungStepBeat,
  type DynamicMark,
  type HairpinMark,
  type NoteArticulation,
  type PulseNoteEvent,
  type SlurRole,
} from '../algorithms';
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
  /** Nearest pitch matching one of `pcs` within `[lo, hi]`. */
  nearestPc(target: number, pcs: readonly number[], ch: ResolvedChord, strong: boolean): number {
    let best = this.fit(target);
    let bestD = Infinity;
    for (let m = this.ctx.lo; m <= this.ctx.hi; m++) {
      const pc = ((m % 12) + 12) % 12;
      if (!pcs.includes(pc)) continue;
      if (strong && !this.isChordTone(m, ch)) continue;
      if (!strong && this.isAvoid(m, ch)) continue;
      const d = Math.abs(m - target);
      if (d < bestD || (d === bestD && m < best)) { bestD = d; best = m; }
    }
    return Number.isFinite(bestD) ? best : this.realise(target, ch, strong);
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
  ({ beat, seat: 'unique', midi, vel: Math.max(0.22, Math.min(0.97, vel)), len: Math.max(0.08, len), ...extra });

// ── Notational Storytelling Solo Engine (solo-story, key-lift, call-response answers, bass-lead) ──

type SoloRole = 'root' | 'third' | 'fifth' | 'seventh' | 'ninth' | 'approachUp' | 'approachDown' | 'passing';

interface SoloTone {
  bar: number;      // 0..3 inside the 4-bar storytelling unit
  beat: number;     // onset beat inside the bar (0..3.75)
  len: number;      // length in beats
  role: SoloRole;
  reg: number;      // semitone offset from the unit's tessitura center
  art: NoteArticulation;
  slur?: SlurRole;
  hairpin?: HairpinMark;
  dyn: DynamicMark;
  peak?: boolean;
  grace?: 'lower' | 'blue3';
  slide?: boolean;
}

const DYN_VEL: Record<DynamicMark, number> = { pp: 0.44, p: 0.56, mp: 0.68, mf: 0.79, f: 0.89, ff: 0.96 };

// 6 Expressive 4-Bar Singing Solo Blueprints (Real phrasing, vocal breaths, leaps, sighs & cadences!)
const SOLO_STORY_BLUEPRINTS: ReadonlyArray<readonly SoloTone[]> = [
  // 1. Late-Night Noir Singing Ballad ("Miles / Coltrane Breath")
  [
    { bar: 0, beat: 0.5, len: 1.0, role: 'third', reg: 0, art: 'scoop', slur: 'start', dyn: 'mp', grace: 'lower' },
    { bar: 0, beat: 1.5, len: 0.5, role: 'passing', reg: 2, art: 'legato', slur: 'mid', dyn: 'mf' },
    { bar: 0, beat: 2.0, len: 1.65, role: 'fifth', reg: 5, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
    // Bar 1: Real vocal breath on beat 0 -> tender descending sigh
    { bar: 1, beat: 1.0, len: 0.5, role: 'approachDown', reg: 3, art: 'legato', slur: 'start', dyn: 'mp' },
    { bar: 1, beat: 1.5, len: 1.8, role: 'third', reg: 0, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf', slide: true },
    // Bar 2: Soaring emotional phrase rising to ONE clear peak
    { bar: 2, beat: 0.0, len: 0.5, role: 'fifth', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
    { bar: 2, beat: 0.5, len: 0.5, role: 'approachUp', reg: 7, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
    { bar: 2, beat: 1.0, len: 2.0, role: 'root', reg: 10, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
    // Bar 3: Graceful settling cadence
    { bar: 3, beat: 0.5, len: 0.5, role: 'approachDown', reg: 7, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
    { bar: 3, beat: 1.0, len: 0.5, role: 'fifth', reg: 5, art: 'legato', slur: 'mid', dyn: 'mp' },
    { bar: 3, beat: 1.5, len: 2.1, role: 'third', reg: 1, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
  ],
  // 2. Soulful Gospel / Neo-Soul Singing Testimony
  [
    { bar: 0, beat: 0.0, len: 0.5, role: 'root', reg: -2, art: 'scoop', slur: 'start', dyn: 'mf' },
    { bar: 0, beat: 0.5, len: 0.5, role: 'passing', reg: 0, art: 'legato', slur: 'mid', dyn: 'mf' },
    { bar: 0, beat: 1.0, len: 1.4, role: 'third', reg: 2, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f', grace: 'blue3' },
    { bar: 0, beat: 3.0, len: 0.75, role: 'fifth', reg: 5, art: 'legato', dyn: 'mf' },
    // Bar 1: Spacious conversational sigh
    { bar: 1, beat: 0.5, len: 0.5, role: 'ninth', reg: 3, art: 'legato', slur: 'start', dyn: 'mp' },
    { bar: 1, beat: 1.0, len: 2.0, role: 'root', reg: 0, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    // Bar 2: Syncopated climb echoing Bar 0's pickup into bright crest
    { bar: 2, beat: 0.5, len: 0.5, role: 'third', reg: 3, art: 'legato', slur: 'start', dyn: 'mf', grace: 'blue3' },
    { bar: 2, beat: 1.0, len: 0.5, role: 'fifth', reg: 6, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
    { bar: 2, beat: 1.5, len: 1.75, role: 'third', reg: 10, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
    // Bar 3: Warm step-down turnaround
    { bar: 3, beat: 0.0, len: 0.5, role: 'approachDown', reg: 7, art: 'legato', slur: 'start', dyn: 'mf' },
    { bar: 3, beat: 0.5, len: 0.5, role: 'fifth', reg: 5, art: 'legato', slur: 'mid', dyn: 'mp', slide: true },
    { bar: 3, beat: 1.0, len: 2.4, role: 'root', reg: 0, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
  ],
  // 3. Cinema Horizon Cantabile (Long Expressive Violin / Cello / Flugelhorn Bow)
  [
    { bar: 0, beat: 0.0, len: 1.75, role: 'fifth', reg: 3, art: 'tenuto', slur: 'start', hairpin: 'swell', dyn: 'mf' },
    { bar: 0, beat: 2.0, len: 1.75, role: 'third', reg: 0, art: 'legato', slur: 'end', hairpin: 'dim', dyn: 'mp', slide: true },
    // Bar 1: Tender upward yearning leap + breath
    { bar: 1, beat: 0.5, len: 0.5, role: 'approachUp', reg: 2, art: 'legato', slur: 'start', dyn: 'mp' },
    { bar: 1, beat: 1.0, len: 2.25, role: 'fifth', reg: 5, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
    // Bar 2: Soaring peak over the harmony
    { bar: 2, beat: 0.0, len: 0.75, role: 'seventh', reg: 7, art: 'legato', slur: 'start', hairpin: 'cresc', dyn: 'f' },
    { bar: 2, beat: 0.75, len: 0.75, role: 'approachUp', reg: 9, art: 'legato', slur: 'mid', dyn: 'f', slide: true },
    { bar: 2, beat: 1.5, len: 2.15, role: 'root', reg: 11, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true },
    // Bar 3: Noble descending resolution
    { bar: 3, beat: 0.5, len: 0.75, role: 'fifth', reg: 6, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
    { bar: 3, beat: 1.5, len: 2.15, role: 'third', reg: 2, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
  ],
  // 4. Rhythmic Club / Jazz-House Syncopated Solo ("Groove Pocket")
  [
    { bar: 0, beat: 0.5, len: 0.5, role: 'third', reg: 1, art: 'scoop', slur: 'start', dyn: 'mf', grace: 'blue3' },
    { bar: 0, beat: 1.0, len: 0.5, role: 'fifth', reg: 4, art: 'staccato', dyn: 'f' },
    { bar: 0, beat: 1.75, len: 1.25, role: 'third', reg: 1, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
    // Bar 1: Syncopated offbeat answer + breath on Beats 3–4
    { bar: 1, beat: 0.5, len: 0.5, role: 'approachUp', reg: 3, art: 'legato', slur: 'start', dyn: 'mp' },
    { bar: 1, beat: 1.0, len: 1.25, role: 'fifth', reg: 5, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    // Bar 2: Energetic climb with grace scoop
    { bar: 2, beat: 0.0, len: 0.5, role: 'fifth', reg: 5, art: 'marcato', slur: 'start', dyn: 'f' },
    { bar: 2, beat: 0.75, len: 0.5, role: 'seventh', reg: 8, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
    { bar: 2, beat: 1.5, len: 1.5, role: 'root', reg: 10, art: 'marcato', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
    { bar: 2, beat: 3.25, len: 0.5, role: 'approachDown', reg: 7, art: 'staccato', dyn: 'mf' },
    // Bar 3: Clean pocket close
    { bar: 3, beat: 0.5, len: 0.5, role: 'fifth', reg: 5, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
    { bar: 3, beat: 1.5, len: 1.9, role: 'root', reg: 0, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
  ],
  // 5. Mediterranean / World Lyrical Melisma (Oud / Erhu / Alto Flute / Guitar)
  [
    { bar: 0, beat: 0.0, len: 0.75, role: 'root', reg: 0, art: 'tenuto', slur: 'start', dyn: 'mf' },
    { bar: 0, beat: 0.75, len: 0.5, role: 'passing', reg: 2, art: 'legato', slur: 'mid', dyn: 'mp' },
    { bar: 0, beat: 1.25, len: 0.5, role: 'third', reg: 3, art: 'legato', slur: 'mid', dyn: 'mf', slide: true },
    { bar: 0, beat: 1.75, len: 1.5, role: 'fifth', reg: 6, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
    // Bar 1: Expressive echoing ornament
    { bar: 1, beat: 0.5, len: 0.5, role: 'approachDown', reg: 4, art: 'legato', slur: 'start', dyn: 'mp' },
    { bar: 1, beat: 1.0, len: 0.5, role: 'third', reg: 3, art: 'legato', slur: 'mid', dyn: 'mp', slide: true },
    { bar: 1, beat: 1.5, len: 1.75, role: 'root', reg: 0, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    // Bar 2: Soaring upper-register call
    { bar: 2, beat: 0.5, len: 0.5, role: 'fifth', reg: 6, art: 'scoop', slur: 'start', dyn: 'f', grace: 'lower' },
    { bar: 2, beat: 1.0, len: 1.75, role: 'third', reg: 10, art: 'tenuto', slur: 'mid', hairpin: 'swell', dyn: 'ff', peak: true },
    { bar: 2, beat: 3.0, len: 0.75, role: 'approachDown', reg: 7, art: 'legato', slur: 'end', dyn: 'mf', slide: true },
    // Bar 3: Singing resolve
    { bar: 3, beat: 0.5, len: 0.75, role: 'fifth', reg: 5, art: 'legato', slur: 'start', dyn: 'mf' },
    { bar: 3, beat: 1.5, len: 2.0, role: 'third', reg: 2, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
  ],
  // 6. Intimate Call & Pause ("Less Is More" Studio Virtuoso)
  [
    { bar: 0, beat: 0.0, len: 1.5, role: 'third', reg: 2, art: 'scoop', slur: 'start', hairpin: 'swell', dyn: 'mf', grace: 'lower' },
    { bar: 0, beat: 2.0, len: 1.25, role: 'fifth', reg: 5, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    // Bar 1: Generous 1.5-beat breath, then warm answering turn
    { bar: 1, beat: 1.5, len: 0.5, role: 'ninth', reg: 3, art: 'legato', slur: 'start', dyn: 'mp' },
    { bar: 1, beat: 2.0, len: 1.65, role: 'third', reg: 1, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf', slide: true },
    // Bar 2: Unhurried climactic rise
    { bar: 2, beat: 0.5, len: 0.75, role: 'fifth', reg: 5, art: 'legato', slur: 'start', hairpin: 'cresc', dyn: 'f' },
    { bar: 2, beat: 1.5, len: 2.1, role: 'root', reg: 11, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
    // Bar 3: Tender close
    { bar: 3, beat: 1.0, len: 0.5, role: 'approachDown', reg: 7, art: 'legato', slur: 'start', dyn: 'mf' },
    { bar: 3, beat: 1.5, len: 2.1, role: 'root', reg: 0, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
  ],
];

// 3 Expressive Bass Solo Blueprints (Pino Palladino / Upright Jazz / Fretless Singing Pocket!)
const BASS_SOLO_BLUEPRINTS: ReadonlyArray<readonly SoloTone[]> = [
  [
    { bar: 0, beat: 0.0, len: 1.25, role: 'root', reg: -2, art: 'tenuto', slur: 'start', dyn: 'f' },
    { bar: 0, beat: 1.5, len: 0.5, role: 'third', reg: 1, art: 'legato', slur: 'mid', dyn: 'mf', slide: true },
    { bar: 0, beat: 2.0, len: 1.25, role: 'fifth', reg: 4, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
    { bar: 1, beat: 0.5, len: 0.5, role: 'seventh', reg: 7, art: 'legato', slur: 'start', dyn: 'mf' },
    { bar: 1, beat: 1.0, len: 1.5, role: 'fifth', reg: 4, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf', slide: true },
    { bar: 1, beat: 3.25, len: 0.5, role: 'approachUp', reg: 0, art: 'ghost', dyn: 'mp' },
    { bar: 2, beat: 0.0, len: 0.75, role: 'root', reg: -2, art: 'marcato', slur: 'start', dyn: 'f' },
    { bar: 2, beat: 1.0, len: 0.5, role: 'fifth', reg: 4, art: 'legato', slur: 'mid', dyn: 'f', slide: true },
    { bar: 2, beat: 1.5, len: 1.75, role: 'root', reg: 10, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true },
    { bar: 3, beat: 0.5, len: 0.5, role: 'seventh', reg: 7, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
    { bar: 3, beat: 1.25, len: 0.5, role: 'fifth', reg: 4, art: 'legato', slur: 'mid', dyn: 'mf' },
    { bar: 3, beat: 2.0, len: 1.75, role: 'root', reg: -2, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'f' },
  ],
  [
    { bar: 0, beat: 0.0, len: 0.75, role: 'root', reg: -2, art: 'marcato', dyn: 'f' },
    { bar: 0, beat: 1.25, len: 0.75, role: 'fifth', reg: 4, art: 'legato', dyn: 'mf', slide: true },
    { bar: 0, beat: 2.5, len: 1.25, role: 'third', reg: 1, art: 'tenuto', hairpin: 'swell', dyn: 'f' },
    { bar: 1, beat: 0.0, len: 1.5, role: 'root', reg: -2, art: 'tenuto', hairpin: 'dim', dyn: 'mf' },
    { bar: 1, beat: 2.25, len: 0.5, role: 'fifth', reg: 4, art: 'staccato', dyn: 'mf' },
    { bar: 1, beat: 3.0, len: 0.75, role: 'seventh', reg: 7, art: 'legato', dyn: 'mf', slide: true },
    { bar: 2, beat: 0.0, len: 0.75, role: 'third', reg: 3, art: 'marcato', slur: 'start', dyn: 'f' },
    { bar: 2, beat: 1.0, len: 1.5, role: 'fifth', reg: 8, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, slide: true },
    { bar: 2, beat: 3.0, len: 0.75, role: 'approachDown', reg: 5, art: 'legato', dyn: 'mf' },
    { bar: 3, beat: 0.5, len: 0.75, role: 'third', reg: 2, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
    { bar: 3, beat: 1.5, len: 2.2, role: 'root', reg: -2, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'f' },
  ],
];

function rolePcsForSolo(role: SoloRole, ch: ResolvedChord, P: Pitch): number[] {
  switch (role) {
    case 'root': return [ch.rootPc];
    case 'third': return [ch.pcs[1] ?? ch.rootPc];
    case 'fifth': return [ch.pcs[2] ?? ch.pcs[1] ?? ch.rootPc];
    case 'seventh': return [ch.pcs[3] ?? ch.pcs[2] ?? ch.rootPc];
    case 'ninth': {
      const n = (ch.rootPc + 2) % 12;
      return P.inScale(n) ? [n] : [ch.pcs[1] ?? ch.rootPc];
    }
    default: return P.scale;
  }
}

interface SoloOpts { bass?: boolean; fromBar?: number; toBar?: number; velScale?: number }

function writeSolo(ctx: MomentCtx, P: Pitch, o: SoloOpts = {}): PulseNoteEvent[] {
  const r = mulberry32((ctx.seed ^ 0x51a1) >>> 0);
  const out: PulseNoteEvent[] = [];
  const pool = o.bass ? BASS_SOLO_BLUEPRINTS : SOLO_STORY_BLUEPRINTS;
  const primary = pool[Math.floor(r() * pool.length)];
  const answerBp = pool[(pool.indexOf(primary) + 1 + Math.floor(r() * Math.max(1, pool.length - 1))) % pool.length];
  const from = o.fromBar ?? 0;
  const to = o.toBar ?? ctx.bars;
  const units = Math.ceil((to - from) / 4);
  const span = Math.max(12, ctx.hi - ctx.lo);
  const baseCentre = Math.round(ctx.lo + span * (o.bass ? 0.36 : 0.42));
  const sectionStartBeat = ctx.startBar * 4;

  for (let u = 0; u < units; u++) {
    const b0 = from + u * 4;
    const uBars = Math.min(4, to - b0);
    const climax = units >= 3 && u === units - 2;
    const finalUnit = u === units - 1;
    // Thematic Commitment across the 16-bar solo:
    //   Unit 0: Primary theme (intimate middle register)
    //   Unit 1: Conversational answer (slight lift + fresh rhythm)
    //   Unit 2: Emotional climax (Primary theme lifted +4..+5 semitones with soaring peak!)
    //   Unit 3: Tender return & tonic resolution!
    const bp = u === 1 && units >= 3 ? answerBp : primary;
    const unitLift = climax ? 5 : u === 1 ? 2 : finalUnit ? 1 : 0;
    const unitDynScale = (climax ? 1.08 : u === 0 ? 0.90 : finalUnit ? 0.96 : 1.0) * (o.velScale ?? 1);
    const centre = Math.min(ctx.hi - 6, Math.max(ctx.lo + 5, baseCentre + unitLift));

    // Resolve structural tones first so approach/passing tones voice-lead cleanly!
    const validTones = bp.filter((t) => t.bar < uBars);
    const midis = new Array<number>(validTones.length).fill(centre);
    for (let i = 0; i < validTones.length; i++) {
      const t = validTones[i];
      const bar = b0 + t.bar;
      const ch = ctx.chordAt(bar);
      const isFinalNote = i === validTones.length - 1;
      const isStructural = t.role !== 'approachUp' && t.role !== 'approachDown' && t.role !== 'passing';
      if (isStructural || isFinalNote) {
        const peakExtra = climax && t.peak ? 3 : 0;
        const target = centre + t.reg + peakExtra;
        const pcs = isFinalNote
          ? (finalUnit || u % 2 === 1 ? [ch.rootPc] : [ch.pcs[1] ?? ch.rootPc, ch.pcs[2] ?? ch.rootPc])
          : rolePcsForSolo(t.role, ch, P);
        midis[i] = P.nearestPc(target, pcs, ch, true);
      }
    }
    for (let i = 0; i < validTones.length; i++) {
      const t = validTones[i];
      if (t.role !== 'approachUp' && t.role !== 'approachDown' && t.role !== 'passing') continue;
      if (i === validTones.length - 1) continue;
      const bar = b0 + t.bar;
      const ch = ctx.chordAt(bar);
      const prevM = i > 0 ? midis[i - 1] : centre;
      const nextM = i + 1 < validTones.length ? midis[i + 1] : prevM;
      let cand: number;
      if (t.role === 'approachUp') cand = P.step(nextM, -1);
      else if (t.role === 'approachDown') cand = P.step(nextM, 1);
      else cand = P.step(prevM, nextM >= prevM ? 1 : -1);
      midis[i] = P.realise(cand, ch, t.len >= 0.75);
    }

    for (let i = 0; i < validTones.length; i++) {
      const t = validTones[i];
      const bar = b0 + t.bar;
      const ch = ctx.chordAt(bar);
      const m = midis[i];
      const beat = at(ctx, bar, t.beat);
      const lenFit = Math.min(t.len, 4 - t.beat - 0.04);
      const vel = Math.min(0.97, DYN_VEL[t.dyn] * unitDynScale);

      // Expressive grace-note scoop (strictly inside the section so we never spill across section cuts!)
      if (!o.bass && t.grace && beat - 0.11 >= sectionStartBeat + 0.02) {
        let gMidi: number | null = null;
        if (t.grace === 'blue3' && ((m % 12) + 12) % 12 === (ch.rootPc + 4) % 12 && m - 1 >= ctx.lo) {
          gMidi = m - 1;
        } else {
          const below = P.step(m, -1);
          if (m - below >= 1 && m - below <= 2 && below >= ctx.lo) gMidi = below;
        }
        if (gMidi !== null) {
          out.push(note(beat - 0.10, gMidi, vel * 0.56, 0.09, { articulation: 'ghost', slur: 'start' }));
        }
      }

      const extra: Partial<PulseNoteEvent> = {
        articulation: t.art,
        dynamic: t.dyn,
        ...(t.slur ? { slur: t.slur } : {}),
        ...(t.hairpin ? { hairpin: t.hairpin } : {}),
        ...(t.slide ? { slide: true } : {}),
        ...(t.peak || t.art === 'marcato' ? { accent: true } : {}),
      };
      out.push(note(beat, m, vel, lenFit, extra));
    }
  }
  return out;
}

// ── forms ───────────────────────────────────────────────────────────────────────────────────────

function hookToSection(ctx: MomentCtx, P: Pitch, mode: 'augment' | 'restate' | 'invert'): PulseNoteEvent[] {
  if (!ctx.hook.length) return writeSolo(ctx, P);
  const total = ctx.bars * 4;
  const median = [...ctx.hook].map((h) => h.midi).sort((a, b) => a - b)[Math.floor(ctx.hook.length / 2)];
  const centre = Math.round((ctx.lo + ctx.hi) / 2);
  const oct = Math.round((centre - median) / 12) * 12;
  const first = ctx.hook[0].midi;
  const base = mode === 'augment' ? ctx.hook.map((h) => ({ ...h, beat: h.beat * 2, len: Math.min(3.2, h.len * 2) })) : ctx.hook;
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
  const secStart = ctx.startBar * 4;
  src.forEach((h, idx) => {
    if (h.beat >= total - 1.2) return;
    const bar = Math.floor(h.beat / 4);
    const inBar = h.beat - bar * 4;
    const barIn4 = bar % 4;
    const strong = inBar % 1 === 0 || h.len >= 1;
    const ch = ctx.chordAt(bar);
    const m = P.realise(h.midi + oct, ch, strong);
    const beat = (ctx.startBar + bar) * 4 + inBar;
    const len = Math.min(h.len, total - 1.2 - h.beat);
    const vel = 0.62 + h.vel * 0.28 + (barIn4 === 2 ? 0.06 : 0);
    if (len >= 1.1 && beat - 0.11 >= secStart + 0.02 && idx % 3 === 0) {
      const below = P.step(m, -1);
      if (m - below >= 1 && m - below <= 2 && below >= ctx.lo) {
        out.push(note(beat - 0.10, below, vel * 0.54, 0.09, { articulation: 'ghost', slur: 'start' }));
      }
    }
    out.push(note(beat, m, vel, len, {
      articulation: barIn4 === 3 && len >= 1.0 ? 'fall' : len >= 1.0 ? 'tenuto' : 'legato',
      hairpin: barIn4 === 2 ? 'cresc' : barIn4 === 3 ? 'dim' : 'swell',
      slur: idx === 0 ? 'start' : barIn4 === 3 ? 'end' : 'mid',
    }));
  });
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
    const piece = ctx.hook.length ? (u * 2) % Math.max(2, hookBars) : 0;
    const call = ctx.hook.filter((h) => h.beat >= piece * 4 && h.beat < piece * 4 + 8);
    if (call.length) {
      const med = call.map((h) => h.midi).sort((a, b) => a - b)[Math.floor(call.length / 2)];
      const oct = Math.round((Math.round((ctx.lo + ctx.hi) / 2) - med) / 12) * 12;
      call.forEach((h, i) => {
        const rel = h.beat - piece * 4;
        const bar = b0 + Math.floor(rel / 4);
        if (bar >= ctx.bars) return;
        const inBar = rel % 4;
        const len = Math.min(h.len, 7.8 - rel);
        out.push(note(
          (ctx.startBar + bar) * 4 + inBar,
          P.realise(h.midi + oct, ctx.chordAt(bar), inBar % 1 === 0 || h.len >= 1),
          0.66 + h.vel * 0.25,
          len,
          {
            articulation: len >= 1 ? 'tenuto' : 'legato',
            slur: i === 0 ? 'start' : i === call.length - 1 ? 'end' : 'mid',
            hairpin: len >= 0.9 ? 'swell' : undefined,
          },
        ));
      });
    }
    // Cohesive notational 2-bar answer resolving cleanly to the cadence
    out.push(...writeSolo({ ...ctx, seed: ctx.seed + u * 7919 }, P, { fromBar: b0 + 2, toBar: Math.min(ctx.bars, b0 + 4) }));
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
  const voice = (offset16: (pos: number) => number, octave: number, velMul: number, fromBeat: number) => {
    for (let s = 0; ; s++) {
      const cellStart = Math.floor(s / hits.length) * CELL;
      const k = s % hits.length;
      const pos16 = cellStart + hits[k];
      const beat = pos16 / 4 + offset16(pos16 / 4) / 4;
      if (beat >= endBeat) break;
      if (beat < fromBeat) continue;
      const bar = Math.floor(beat / 4);
      const inBar = beat - bar * 4;
      // Breathe for 1 beat at the end of every 4th bar so phasing feels human & sculptural!
      if (bar % 4 === 3 && inBar >= 3.0) continue;
      const ch = ctx.chordAt(bar);
      let m = pitches[k] + octave;
      if (P.isAvoid(m, ch) || (!P.isChordTone(m, ch) && P.isChordTone(m + 1, ch) && !P.inScale(m))) m = P.chordTone(m, ch);
      const phraseWave = 0.88 + 0.18 * Math.sin(((bar % 4) / 3) * Math.PI);
      const swell = (0.58 + 0.24 * (beat / (ctx.bars * 4))) * phraseWave;
      out.push(note(ctx.startBar * 4 + beat, m, (k === 0 ? swell + 0.1 : swell) * velMul, 0.38, {
        articulation: k === 0 ? 'tenuto' : 'legato',
        hairpin: bar % 4 === 2 ? 'cresc' : bar % 4 === 3 ? 'dim' : 'swell',
      }));
    }
  };
  voice(() => 0, 0, 1, 0);
  if (!ctx.callback && ctx.bars >= 8) {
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
    const barIn4 = b % 4;
    const last = b === ctx.bars - 1 && !ctx.callback;
    const breathBar = barIn4 === 3 && !last;
    const triplets = b >= half && !last;
    const unit = triplets ? 1 / 3 : 0.25;
    // Breathe on beats 3–4 of every 4th bar with a ringing chord-tone hold instead of nonstop 16ths!
    const count = last ? 8 : breathBar ? Math.round(2.5 / unit) : Math.round(4 / unit);
    const phraseWave = [0.92, 0.98, 1.08, 0.94][barIn4];
    for (let s = 0; s < count; s++) {
      const group = Math.floor(s / 3), inGroup = s % 3;
      const i = Math.min(tones.length - 1, (((group + climb) % tones.length) + inGroup) % tones.length + (last ? Math.floor(s / 2) : 0));
      const m = tones[Math.min(tones.length - 1, i)];
      const prog = (b + s / count) / ctx.bars;
      const isHold = (breathBar && s === count - 1);
      out.push(note(
        (ctx.startBar + b) * 4 + s * unit,
        m,
        ((inGroup === 0 ? 0.74 : 0.56) + 0.14 * prog) * phraseWave,
        isHold ? 1.35 : unit * 1.45,
        {
          articulation: isHold ? 'tenuto' : inGroup === 0 ? 'marcato' : 'legato',
          hairpin: barIn4 === 2 ? 'cresc' : barIn4 === 3 ? 'dim' : 'swell',
        },
      ));
    }
    if (last) {
      out.push(note((ctx.startBar + b) * 4 + 2.5, tones[tones.length - 1], 0.88, 1.35, { articulation: 'tenuto', hairpin: 'swell', accent: true }));
    }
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
    const v = voiceSmoothClubChord(ch, centre, prev, { voices: 5, spread: true }).map((m) => P.fit(m)).sort((a, c) => a - c);
    prev = v;
    const span = Math.min(2, ctx.bars - runBars - b);
    const len = span * 4 - 0.18;
    const swell = 0.50 + 0.24 * (b / ctx.bars);
    const top = v[v.length - 1];
    // Staggered cinematic `arpeggiato` entry so choir/pad/strings bloom instead of hitting like a rigid block!
    v.slice(0, -1).forEach((m, idx) => {
      const stagger = idx * 0.032;
      out.push(note((ctx.startBar + b) * 4 + stagger, m, swell * (0.90 + idx * 0.03), len - stagger, {
        articulation: 'arpeggiato',
        hairpin: 'swell',
        slur: 'mid',
      }));
    });
    // Singing prepared suspension on top voice (`9→8` or `4→3`), resolving smoothly mid-bar!
    const sus = P.step(top, 1);
    if (!P.isChordTone(sus, ch) && sus <= ctx.hi && !ctx.callback) {
      const topStag = (v.length - 1) * 0.032;
      out.push(note((ctx.startBar + b) * 4 + topStag, sus, swell + 0.08, 2.55 - topStag, {
        articulation: 'legato',
        slur: 'start',
        hairpin: 'cresc',
      }));
      out.push(note((ctx.startBar + b) * 4 + 2.5, top, swell + 0.04, len - 2.5, {
        articulation: 'tenuto',
        slur: 'end',
        hairpin: 'dim',
        slide: true,
      }));
    } else {
      out.push(note((ctx.startBar + b) * 4 + (v.length - 1) * 0.032, top, swell + 0.05, len, {
        articulation: 'tenuto',
        hairpin: 'swell',
      }));
    }
  }
  if (runBars) {
    // Graceful, lyrical 6-note ascending chord-tone bloom into the build (NEVER a 21-note scale drill!)
    const b = ctx.bars - 2;
    const ch0 = ctx.chordAt(b);
    const ch1 = ctx.chordAt(b + 1);
    const t0 = P.tones(ch0, Math.max(ctx.lo, centre - 5), ctx.hi);
    const t1 = P.tones(ch1, Math.max(ctx.lo, centre - 2), ctx.hi);
    const pick = (arr: number[], idx: number) => arr[Math.min(arr.length - 1, Math.max(0, idx))] ?? centre;
    const turn: Array<[number, number, number, number, NoteArticulation]> = [
      [0.0, pick(t0, 0), 0.62, 1.4, 'tenuto'],
      [1.5, pick(t0, 1), 0.68, 1.0, 'legato'],
      [2.5, pick(t0, 2), 0.74, 1.4, 'legato'],
      [4.0, pick(t1, 1), 0.78, 1.0, 'legato'],
      [5.0, pick(t1, 2), 0.84, 1.2, 'tenuto'],
      [6.5, pick(t1, 3), 0.92, 1.4, 'tenuto'],
    ];
    turn.forEach(([off, m, vel, len, art], i) => {
      out.push(note((ctx.startBar + b) * 4 + off, m, vel, len, {
        articulation: art,
        slur: i === 0 ? 'start' : i === turn.length - 1 ? 'end' : 'mid',
        hairpin: 'cresc',
        slide: i >= 2,
        ...(i === turn.length - 1 ? { accent: true } : {}),
      }));
    });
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
    const barIn4 = b % 4;
    const phraseVel = [0.56, 0.65, 0.78, 0.64][barIn4] + 0.1 * (b / ctx.bars);
    const lastTwo = b >= ctx.bars - 2 && !ctx.callback;
    if (lastTwo && b === ctx.bars - 1) continue;
    const len = lastTwo ? 7.8 : 3.92;
    const hp: HairpinMark = barIn4 === 2 ? 'cresc' : barIn4 === 3 ? 'dim' : 'swell';
    // Gentle micro-staggered ensemble breath entry + inner voice shade!
    v.slice(0, -1).forEach((m, i) => {
      const stag = i * 0.018;
      out.push(note((ctx.startBar + b) * 4 + stag, m, phraseVel * (0.88 + i * 0.04), len - stag, {
        articulation: 'legato',
        hairpin: hp,
        slur: 'mid',
      }));
    });
    const sop = v[v.length - 1];
    const target = P.chordTone(sop, nx);
    const passing = P.step(sop, Math.sign(target - sop));
    if (!lastTwo && Math.abs(target - sop) >= 3 && Math.abs(target - sop) <= 4 && !P.isAvoid(passing, ch)) {
      out.push(note((ctx.startBar + b) * 4 + 0.04, sop, phraseVel + 0.04, 2.02, { articulation: 'tenuto', slur: 'start', hairpin: hp }));
      out.push(note((ctx.startBar + b) * 4 + 2, passing, phraseVel - 0.02, 1.92, { articulation: 'legato', slur: 'end', slide: true }));
    } else {
      out.push(note((ctx.startBar + b) * 4 + 0.04, sop, phraseVel + 0.05, len - 0.04, { articulation: 'tenuto', hairpin: hp }));
    }
  }
  return out;
}

function glitchEdit(ctx: MomentCtx, P: Pitch): PulseNoteEvent[] {
  const r = mulberry32((ctx.seed ^ 0x611c4) >>> 0);
  let src: HookNote[] = [];
  if (ctx.hook.length) {
    let best = 0, bestN = -1;
    for (let w = 0; w < 32; w += 4) { const n = ctx.hook.filter((h) => h.beat >= w && h.beat < w + 8).length; if (n > bestN) { bestN = n; best = w; } }
    src = ctx.hook.filter((h) => h.beat >= best && h.beat < best + 8).map((h) => ({ ...h, beat: h.beat - best }));
  }
  if (src.length < 3) src = writeSolo({ ...ctx, startBar: 0, bars: 2 }, new Pitch(ctx)).map((n) => ({ beat: n.beat, midi: n.midi, len: n.len, vel: n.vel }));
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
        for (let k = 0; k < reps; k++) out.push(note(t + k * (0.5 / reps), P.chordTone(base, ch), 0.6 + 0.04 * sl, 0.45 / reps, { articulation: 'staccato' }));
        continue;
      }
      const x = r();
      if (x < busy * 0.45) {
        for (let k = 0; k < 4; k++) out.push(note(t + k * 0.125, base, 0.52 + 0.08 * k, 0.1, { articulation: 'staccato' }));
      } else if (x < busy * 0.7) {
        const up = base + 12 <= ctx.hi + 7 ? base + 12 : base;
        out.push(note(t, base, 0.66, 0.12, { articulation: 'marcato' }), note(t + 0.25, up, 0.7, 0.12, { articulation: 'staccato' }), note(t + 0.375, up, 0.62, 0.1, { articulation: 'staccato' }));
      } else if (x < busy) {
        continue;
      } else {
        for (const h of inSlice) out.push(note(t + (h.beat - srcBeat), P.realise(h.midi + oct, ch, h.len >= 0.5), 0.6 + h.vel * 0.3, Math.min(h.len, 0.5), { articulation: 'legato' }));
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
    case 'call-response': return ctx.callback ? hookToSection(ctx, P, 'restate') : callResponse(ctx, P);
    case 'phase': return phase(ctx, P);
    case 'hemiola': return hemiola(ctx, P);
    case 'air-pocket': return airPocket(ctx, P);
    case 'chorale': return chorale(ctx, P);
    case 'glitch-edit': return glitchEdit(ctx, P);
    case 'bass-lead': return writeSolo(ctx, P, { bass: true });
    case 'key-lift':
    case 'solo-story':
    default: return writeSolo(ctx, P, { velScale: ctx.callback ? 0.92 : 1 });
  }
}

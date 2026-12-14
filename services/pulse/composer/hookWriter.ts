// Pulse 8.3 — chord-aware hook writer with a critic (docs/pulse/pulse-composition-plan.md §3.2).
//
// How a producer writes a topline, in code:
//   1. A rhythm cell first (1 bar of 16ths), shaped by the genre family's density and syncopation.
//   2. A phrase form over 4 bars (A A' B C, A R A C, call-and-response, riff), twice per 8-bar
//      window: the first phrase ends open (3rd/5th), the second closes (root). Antecedent → consequent.
//   3. Pitches LAST, against the chord that is actually sounding in that bar: chord tones on strong
//      16ths and held notes, scale tones that do not rub on weak ones, and the same contour shape
//      re-fitted to each new chord, so A' is recognisably A (a sequence), never a random re-roll.
//   4. Write many candidates, score each with the critic, keep the best. Deterministic per seed, so
//      every screen on the shared clock hears the same hook.
//
//   5. The critic also scores character (signature leap, leans that resolve, off-beat holds, one
//      clear peak, varied lengths), so the best hook is memorable and not just the safest one.
//   6. One theme for the whole song: `develop` hints at its head in the intro, fragments it in
//      builds and slows it to half speed in breakdowns; drops state it in full.
//
// Self-contained on purpose: no runtime import from ../algorithms (it imports us).

import { hookTasteBonus, type HookTaste } from './councilRoom';
import type { PulseProgression, ResolvedChord } from '../harmony';
import { scalePitchClasses } from '../../melos/theory';

export type HookFamily = 'anthem' | 'melodic' | 'house' | 'acid' | 'razor' | 'flute';

export interface HookEvent {
  /** 16th step inside the bar (0..15); the caller applies swing. */
  step: number;
  /** Length in beats. */
  len: number;
  midi: number;
  vel: number;
  slide?: boolean;
  accent?: boolean;
  /** Short grace note just before this one (flute family). */
  graceMidi?: number;
}

interface FamilyProfile {
  onsets: [number, number];
  lens: [number, number];
  /** 0..1 preference for off-beat 8ths/16ths over downbeats. */
  offbeat: number;
  /** 16ths (odd steps) allowed in the rhythm. */
  sixteenths: boolean;
  lo: number;
  hi: number;
  /** Ideal melodic span in semitones. */
  span: [number, number];
  forms: FormId[];
  legato: number;
}

type CellId = 'A' | 'A2' | 'B' | 'R' | 'C' | 'X';
type FormId = 'AA2BC' | 'ARAC' | 'ABAC' | 'AAAB' | 'call' | 'riff' | 'dialogue';

const FORMS: Record<FormId, CellId[]> = {
  AA2BC: ['A', 'A2', 'B', 'C'],
  ARAC: ['A', 'R', 'A', 'C'],
  ABAC: ['A', 'B', 'A', 'C'],
  AAAB: ['A', 'A', 'A2', 'B'],
  call: ['A', 'R', 'A2', 'X'],
  riff: ['A', 'A2', 'A', 'B'],
  // Call-and-response dialogue: Lead asks on bars 1 & 3, leaves breathing space on bars 2 & 4
  // so Bass, Disco strings, Gospel organ or vocal chops converse cleanly in the gaps.
  dialogue: ['A', 'R', 'A2', 'R'],
};

const PROFILES: Record<HookFamily, FamilyProfile> = {
  anthem: { onsets: [3, 6], lens: [0.5, 1.75], offbeat: 0.45, sixteenths: false, lo: 60, hi: 79, span: [7, 12], forms: ['AA2BC', 'ABAC', 'ARAC'], legato: 0.92 },
  melodic: { onsets: [2, 4], lens: [0.75, 2.5], offbeat: 0.35, sixteenths: false, lo: 57, hi: 76, span: [5, 10], forms: ['ARAC', 'ABAC', 'AA2BC', 'dialogue'], legato: 0.95 },
  house: { onsets: [2, 5], lens: [0.25, 1.1], offbeat: 0.7, sixteenths: true, lo: 57, hi: 76, span: [5, 10], forms: ['AAAB', 'ARAC', 'AA2BC', 'riff', 'dialogue'], legato: 0.7 },
  acid: { onsets: [6, 10], lens: [0.18, 0.45], offbeat: 0.55, sixteenths: true, lo: 45, hi: 63, span: [10, 15], forms: ['riff', 'AAAB'], legato: 0.85 },
  razor: { onsets: [2, 4], lens: [0.22, 0.5], offbeat: 0.55, sixteenths: true, lo: 58, hi: 82, span: [7, 12], forms: ['call', 'AAAB', 'dialogue'], legato: 0.8 },
  flute: { onsets: [3, 5], lens: [0.5, 1.4], offbeat: 0.4, sixteenths: false, lo: 70, hi: 89, span: [7, 12], forms: ['AA2BC', 'ABAC', 'call', 'dialogue'], legato: 0.9 },
};

/** `leap`: this note is the hook's signature leap, so the realiser does not talk it down. */
interface CellNote { step: number; len: number; shape: number; leap?: boolean; }
interface Candidate {
  family: HookFamily;
  form: FormId;
  cells: Record<CellId, CellNote[]>;
  arc: number[];
  centre: number;
  slideProb: number;
  noise: number;
  /** Chance a short note on the beat leans on a neighbour of the chord and resolves by step. */
  lean: number;
}

export interface CriticReport {
  score: number;
  clashes: number;
  heldNotes: number;
  strongChordTonePct: number;
  span: number;
  notesPerBar: number;
  /** Points for character (signature leap, leans, off-beat holds, one clear peak, varied lengths). */
  character: number;
  /** The council room's bonus for this candidate (when a taste was given). */
  councilBonus?: number;
}

/**
 * How a section plays the song's theme (developHook):
 *   hint     — intro: only the head of the hook, once every 4 bars, quiet.
 *   fragment — build: the head motif every bar, twice a bar over the phrase's last 2 bars, rising in level.
 *   augment  — breakdown: the hook at half speed (each bar of the hook spread over two).
 */
export type ThemeTreatment = 'hint' | 'fragment' | 'augment';

export interface WrittenHook {
  family: HookFamily;
  form: FormId;
  /** Notes for an absolute bar of the track (fitted to that bar's chord). */
  notesForBar(bar: number): HookEvent[];
  /** The theme developed for a section, re-fitted to the chord at `bar`. */
  develop(bar: number, treatment: ThemeTreatment, phraseStartBar: number, phraseBars: number): HookEvent[];
  /** Rhythm + interval fingerprint of the first 8-bar window (for freshness checks). */
  fingerprint: string;
  critic: CriticReport;
  candidatesTried: number;
  /** Re-fit the hook to a new chord map (the song's harmony plan); the written theme stays the same. */
  retarget(progression: PulseProgression, barsPerChord: number): void;
}

// ── small helpers ────────────────────────────────────────────────────────────

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pcOf = (m: number) => ((m % 12) + 12) % 12;
const pcDist = (a: number, b: number) => { const d = Math.abs(pcOf(a) - pcOf(b)); return Math.min(d, 12 - d); };
const randInt = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

/** Chord core tones (root, 3rd, 5th, 7th) — the notes a held melody note may land on. */
function coreTones(ch: ResolvedChord): number[] {
  return ch.pcs.slice(0, Math.min(4, ch.pcs.length));
}

/** True when `midi` held over `ch` rubs: a semitone from the bass or the chord's 3rd/5th, or a tritone from the bass. */
export function rubsAgainst(midi: number, ch: ResolvedChord): boolean {
  if (pcDist(midi, ch.bassPc) === 1 || pcDist(midi, ch.bassPc) === 6) return true;
  if (ch.pcs.includes(pcOf(midi))) return false;
  for (const p of ch.pcs.slice(1, 3)) if (pcDist(midi, p) === 1) return true;
  return false;
}

/**
 * Stricter test for held notes: also no tritone against the chord's 3rd or 5th. When the bass is
 * out (intro, build, breakdown) the pad's inversion puts those notes at the bottom, and a held
 * tritone over the lowest note is heard as a clash.
 */
function heldRubs(midi: number, ch: ResolvedChord): boolean {
  if (rubsAgainst(midi, ch)) return true;
  for (const p of ch.pcs.slice(1, 3)) if (pcDist(midi, p) === 6) return true;
  return false;
}

/** Move a held note that rubs onto the nearest chord tone (used by fixed-pattern lead styles). */
export function fitToChord(midi: number, ch: ResolvedChord, held: boolean): number {
  if (!held || !rubsAgainst(midi, ch)) return midi;
  let best = midi;
  let bestD = 99;
  for (const p of coreTones(ch)) {
    for (const o of [-12, 0, 12]) {
      const cand = midi - pcOf(midi) + p + o;
      const d = Math.abs(cand - midi);
      if (d < bestD || (d === bestD && cand < best)) { bestD = d; best = cand; }
    }
  }
  return best;
}

export function hookFamilyFor(leadStyle: string, styleId: string): HookFamily {
  if (leadStyle === 'acid-seq') return 'acid';
  if (leadStyle === 'razor-lead') return 'razor';
  if (leadStyle === 'flute-lead') return 'flute';
  if (leadStyle === 'trance-anthem' || leadStyle === 'vyra-soar' || leadStyle === 'future-arp') return 'anthem';
  if (
    styleId === 'melodic-techno' || styleId === 'liquid-dnb' || styleId === 'jungle' || styleId === 'stutter-house' ||
    styleId === 'organic-house' || styleId === 'afro-house' || styleId === 'tokyo-deep' || styleId === 'sa-3step'
  ) return 'melodic';
  return 'house';
}

// ── rhythm cells ─────────────────────────────────────────────────────────────

function stepWeight(step: number, p: FamilyProfile): number {
  if (step === 0) return 1.1 - p.offbeat * 0.5;
  if (step === 8) return 0.9 - p.offbeat * 0.3;
  if (step % 4 === 0) return 0.7 - p.offbeat * 0.2;
  if (step % 2 === 0) return 0.35 + p.offbeat * 0.9;
  return p.sixteenths ? 0.15 + p.offbeat * 0.5 : 0;
}

function makeRhythm(r: () => number, p: FamilyProfile, count: number, forceEarly: boolean): number[] {
  const chosen = new Set<number>();
  if (forceEarly) chosen.add(r() < 0.6 ? 0 : [2, 3, 4, 6][randInt(r, 0, 3)]);
  let guard = 0;
  while (chosen.size < count && guard++ < 200) {
    let total = 0;
    const w = Array.from({ length: 16 }, (_, s) => (chosen.has(s) ? 0 : stepWeight(s, p)));
    for (const x of w) total += x;
    let pick = r() * total;
    for (let s = 0; s < 16; s++) { pick -= w[s]; if (pick <= 0) { chosen.add(s); break; } }
  }
  return [...chosen].sort((a, b) => a - b);
}

function cellFromSteps(r: () => number, p: FamilyProfile, steps: number[], walk: number): CellNote[] {
  let shape = 0;
  return steps.map((step, i) => {
    const next = steps[i + 1] ?? 16 + (p.lens[1] >= 1.5 ? 4 : 0);
    const gap = (next - step) / 4;
    const len = Math.max(p.lens[0], Math.min(p.lens[1], gap * p.legato));
    if (i > 0) shape += Math.round((r() - 0.5) * walk);
    return { step, len, shape };
  });
}

function buildCandidate(r: () => number, family: HookFamily): Candidate {
  const p = PROFILES[family];
  const form = p.forms[Math.floor(r() * p.forms.length)];
  const nA = randInt(r, p.onsets[0], p.onsets[1]);
  const walk = family === 'acid' ? 10 : family === 'house' ? 5 : 6;
  const A = cellFromSteps(r, p, makeRhythm(r, p, nA, true), walk);

  // A2: same rhythm, last gesture changes (displaced or trimmed) — recognisably A.
  const A2 = A.map((n) => ({ ...n }));
  if (A2.length > 1) {
    const last = A2[A2.length - 1];
    if (r() < 0.5 && last.step <= 12) last.step += 2;
    else last.shape += r() < 0.5 ? 2 : -2;
  }

  // B: contrast — different density, new rhythm.
  const nB = Math.max(p.onsets[0], Math.min(p.onsets[1] + 1, nA + (r() < 0.5 ? -1 : 1)));
  const B = cellFromSteps(r, p, makeRhythm(r, p, nB, false), walk);

  // R: the answer — one or two long tones, or silence for the sparse families.
  const R: CellNote[] =
    family === 'razor' ? (r() < 0.5 ? [] : [{ step: 0, len: 0.4, shape: 0 }])
      : family === 'melodic' && r() < 0.35 ? []
        : r() < 0.55
          ? [{ step: [0, 2][randInt(r, 0, 1)], len: Math.min(p.lens[1] + 0.5, 2.5), shape: -1 }]
          : [{ step: 0, len: Math.min(p.lens[1], 1.25), shape: 1 }, { step: 8, len: Math.min(p.lens[1] + 0.5, 2), shape: -1 }];

  // C: cadence — fewer notes, the last one long and stable.
  const nC = Math.max(1, Math.min(3, nA - 1));
  const cSteps = makeRhythm(r, p, nC, true).filter((s) => s <= 10);
  if (!cSteps.length) cSteps.push(0);
  const C = cellFromSteps(r, p, cSteps, walk);
  C[C.length - 1].len = Math.max(C[C.length - 1].len, Math.min(2.5, (16 - C[C.length - 1].step) / 4 * 0.95));

  // A signature leap: one note of A jumps a 4th–6th and the next falls back part of the way. A
  // recovered leap is what people remember a topline by; built into A, it returns with every A.
  if (A.length >= 3 && family !== 'acid' && r() < 0.6) {
    const i = randInt(r, 1, A.length - 2);
    const up = randInt(r, 5, 8);
    A[i] = { ...A[i], shape: A[i].shape + up, leap: true };
    A[i + 1] = { ...A[i + 1], shape: A[i + 1].shape + Math.round(up * 0.5) };
    A2[i] = { ...A2[i], shape: A[i].shape, leap: true };
    if (A2[i + 1]) A2[i + 1] = { ...A2[i + 1], shape: A2[i + 1].shape + Math.round(up * 0.5) };
  }

  // X: call-and-response closer (razor/flute): a short echo of A's head.
  const X = A.slice(0, Math.max(1, Math.ceil(A.length / 2))).map((n) => ({ ...n, shape: n.shape + 2, leap: false }));

  const arcs = [
    [0, 1, 3, 0],
    [0, 2, 4, 1],
    [1, 0, 3, -1],
    [0, 0, 2, 0],
  ];
  const arc = arcs[Math.floor(r() * arcs.length)];
  const centre = Math.round(p.lo + (p.hi - p.lo) * (0.38 + r() * 0.2));
  return {
    family,
    form,
    cells: { A, A2, B, R, C, X },
    arc,
    centre,
    slideProb: family === 'acid' ? 0.3 : family === 'razor' ? 0.15 : 0,
    noise: 0.35 + r() * 0.4,
    lean: r() < 0.45 ? 0 : 0.2 + r() * 0.25,
  };
}

// ── pitch realisation against the real chords ────────────────────────────────

type ChordAt = (bar: number) => ResolvedChord;

function realiseWindow(c: Candidate, startBar: number, chordAt: ChordAt, keyPc: number, scaleId: string, seed: number): HookEvent[][] {
  const p = PROFILES[c.family];
  const inScale = scalePitchClasses(keyPc, scaleId);
  // Same seed for every window: when the chords repeat, the hook repeats exactly (that is the hook).
  const r = rng(seed);
  const out: HookEvent[][] = [];
  let prev: number | undefined;
  // A lean (appoggiatura) just played: the next note should resolve it by step onto a chord tone.
  let pendingLean: number | undefined;
  for (let b = 0; b < 8; b++) {
    const phrase = b >> 2;
    const barInPhrase = b & 3;
    const cellId = FORMS[c.form][barInPhrase];
    const cell = c.cells[cellId];
    const chord = chordAt(startBar + b);
    const nextChord = chordAt(startBar + b + 1);
    const isCadenceBar = barInPhrase === 3;
    const closed = phrase === 1;
    const centre = c.centre + c.arc[barInPhrase] + (phrase === 1 && barInPhrase === 2 ? 1 : 0);
    const notes: HookEvent[] = [];
    for (let i = 0; i < cell.length; i++) {
      const cn = cell[i];
      const isLast = i === cell.length - 1;
      const strong = cn.step % 4 === 0 || cn.len >= 1;
      const target = centre + cn.shape;
      const cadence = isCadenceBar && isLast && (cellId === 'C' || cellId === 'X' || cellId === 'B');
      // Lean: a short note on the beat takes a scale neighbour of a chord tone (never one that rubs
      // the bass), and the next note steps onto the chord. Only drawn when the candidate leans, so
      // non-leaning candidates realise exactly as before.
      const leans = c.lean > 0 && strong && cn.len < 0.5 && !isLast && !cadence && pendingLean === undefined && r() < c.lean;
      let allowed: number[];
      if (cadence) {
        // Antecedent ends open (3rd or 5th), consequent closes on the root.
        allowed = closed ? [chord.rootPc] : [chord.pcs[1] ?? chord.rootPc, chord.pcs[2] ?? chord.rootPc];
      } else if (leans) {
        allowed = [];
        for (let pc = 0; pc < 12; pc++) {
          if (!inScale[pc] || chord.pcs.includes(pc)) continue;
          if (pcDist(pc, chord.bassPc) === 1 || pcDist(pc, chord.bassPc) === 6) continue;
          if (chord.pcs.slice(0, 3).some((t) => pcDist(pc, t) <= 2)) allowed.push(pc);
        }
        if (!allowed.length) allowed = coreTones(chord);
      } else if (strong) {
        // Held notes sit on the triad; a 7th is colour for short notes only (a held maj7 over its
        // own root rubs a semitone against the bass).
        allowed = cn.len >= 0.5 ? chord.pcs.slice(0, Math.min(3, chord.pcs.length)) : coreTones(chord);
      } else {
        allowed = [];
        for (let pc = 0; pc < 12; pc++) if (inScale[pc]) allowed.push(pc);
      }
      let best = target;
      let bestCost = Infinity;
      for (let m = p.lo; m <= p.hi; m++) {
        if (!allowed.includes(pcOf(m))) continue;
        if (cn.len >= 0.5 && heldRubs(m, chord)) continue;
        // A note held over the barline must also sit with the next bar's chord.
        if (cn.step / 4 + cn.len > 4.05 && nextChord !== chord && heldRubs(m, nextChord)) continue;
        if (!strong && cn.len < 0.5 && pcDist(m, chord.bassPc) === 6) continue;
        const leap = prev === undefined ? 0 : Math.abs(m - prev);
        // The signature leap is meant: only a leap past a 6th still costs.
        let cost = Math.abs(m - target) + (cn.leap ? 0.12 * leap + (leap > 9 ? 3 : 0) : 0.55 * leap + (leap > 7 ? 3 : 0)) + r() * c.noise;
        if (pendingLean !== undefined) {
          const step = Math.abs(m - pendingLean);
          if (!(step >= 1 && step <= 2 && chord.pcs.includes(pcOf(m)))) cost += 5;
        }
        if (cost < bestCost) { bestCost = cost; best = m; }
      }
      if (!Number.isFinite(bestCost)) best = Math.max(p.lo, Math.min(p.hi, target));
      pendingLean = leans && Number.isFinite(bestCost) && !chord.pcs.includes(pcOf(best)) ? best : undefined;
      const vel = (strong ? 0.86 : 0.72) * (barInPhrase === 2 ? 1.04 : barInPhrase === 1 ? 0.95 : 1) + (r() - 0.5) * 0.05;
      const ev: HookEvent = {
        step: cn.step,
        len: cn.len,
        midi: best,
        vel: Math.max(0.3, Math.min(1, vel)),
        accent: strong,
      };
      if (c.slideProb && i > 0 && r() < c.slideProb && cn.step - cell[i - 1].step <= 3) ev.slide = true;
      if (c.family === 'flute' && strong && cn.step >= 1 && r() < 0.5) {
        const g = best - (inScale[pcOf(best - 2)] ? 2 : 1);
        ev.graceMidi = g;
      } else if (
        (c.family === 'house' || c.family === 'melodic' || c.family === 'anthem') &&
        strong && cn.step >= 1 && cn.len >= 0.5 &&
        pcOf(best) === (chord.rootPc + 4) % 12 &&
        r() < 0.28
      ) {
        // Gospel/Soul blue-3rd acciaccatura flick (b3 -> 3) into a major chord's 3rd!
        ev.graceMidi = best - 1;
      }
      notes.push(ev);
      prev = best;
    }
    out.push(notes);
  }
  return out;
}

// ── the critic ───────────────────────────────────────────────────────────────

function critique(c: Candidate, windows: HookEvent[][][], chordAt: ChordAt): CriticReport {
  const p = PROFILES[c.family];
  let held = 0, clashes = 0, strong = 0, strongCt = 0, leapsBig = 0, unrecovered = 0, repeats = 0, count = 0;
  let lo = Infinity, hi = -Infinity;
  let score = 0;
  windows.forEach((win, w) => {
    const flat: Array<{ ev: HookEvent; bar: number }> = [];
    win.forEach((bar, b) => bar.forEach((ev) => flat.push({ ev, bar: w * 8 + b })));
    count += flat.length;
    for (let i = 0; i < flat.length; i++) {
      const { ev, bar } = flat[i];
      const ch = chordAt(bar);
      lo = Math.min(lo, ev.midi); hi = Math.max(hi, ev.midi);
      if (ev.step % 4 === 0) { strong++; if (ch.pcs.includes(pcOf(ev.midi))) strongCt++; }
      if (ev.len >= 0.5) { held++; if (heldRubs(ev.midi, ch)) clashes++; }
      if (i > 0) {
        const iv = ev.midi - flat[i - 1].ev.midi;
        if (Math.abs(iv) > 7) leapsBig++;
        if (Math.abs(iv) >= 5 && i + 1 < flat.length) {
          const nx = flat[i + 1].ev.midi - ev.midi;
          if (Math.sign(nx) === Math.sign(iv) || Math.abs(nx) > 4) unrecovered++;
        }
        if (iv === 0 && i > 1 && flat[i - 1].ev.midi === flat[i - 2].ev.midi) repeats++;
      }
    }
    // Phrase endings: the last note of each window should be a chord root.
    const last = flat[flat.length - 1];
    if (last && pcOf(last.ev.midi) === chordAt(last.bar).rootPc) score += 2;
  });
  const span = Number.isFinite(hi - lo) ? hi - lo : 0;
  const bars = windows.length * 8;
  const perBar = count / Math.max(1, bars);
  const character = characterOf(windows, chordAt, c.family);
  score += character;
  score -= clashes * 10;
  score += strong ? (strongCt / strong) * 6 : 0;
  score -= leapsBig * 1.2 + unrecovered * 0.5 + repeats * 0.6;
  if (span > p.span[1]) score -= (span - p.span[1]) * 0.8;
  if (span < p.span[0]) score -= (p.span[0] - span) * 0.8;
  const densLo = p.onsets[0] * 0.55;
  const densHi = p.onsets[1] * 0.95;
  if (perBar < densLo) score -= (densLo - perBar) * 3;
  if (perBar > densHi) score -= (perBar - densHi) * 3;
  return {
    score,
    clashes,
    heldNotes: held,
    strongChordTonePct: strong ? Math.round((100 * strongCt) / strong) : 100,
    span,
    notesPerBar: Math.round(perBar * 10) / 10,
    character: Math.round(character * 10) / 10,
  };
}

/** Most character points a hook can earn: a clash (−10) always costs more than all of them. */
export const CHARACTER_MAX = 8;

/**
 * What makes a topline memorable rather than merely correct, averaged over the windows:
 *   • a signature leap (a 4th–6th) that recovers by step, once or twice per 4-bar phrase (+1.2 each,
 *     −1 for a window with no leap at all: a hook that only steps is a scale exercise);
 *   • leans: a short off-chord note on the beat that resolves by step onto the chord (+0.7, up to 3);
 *   • off-beat held notes, the push that makes a line groove (+0.5, up to 3);
 *   • one clear peak: the window's highest note sounds at most twice and not in the first bar (+1.5);
 *   • at least three different note lengths (+1);
 *   • vocal breath window: every 4-bar phrase should leave ≥ 0.75 beats of real silence to breathe
 *     (+0.9; breathless walls of non-stop notes lose −1.0 on singing families);
 *   • Whistle-Test rhythmic symmetry: 45–80% step overlap between bar 1 and bar 3 (+0.8).
 */
function characterOf(windows: HookEvent[][][], chordAt: ChordAt, family: HookFamily = 'house'): number {
  let total = 0;
  windows.forEach((win, w) => {
    const flat: Array<{ ev: HookEvent; bar: number }> = [];
    win.forEach((bar, b) => bar.forEach((ev) => flat.push({ ev, bar: w * 8 + b })));
    if (flat.length < 3) return;
    let pts = 0;
    const leapsPerPhrase = [0, 0];
    let leans = 0;
    let pushes = 0;
    for (let i = 1; i < flat.length; i++) {
      const iv = flat[i].ev.midi - flat[i - 1].ev.midi;
      const nx = i + 1 < flat.length ? flat[i + 1].ev.midi - flat[i].ev.midi : 0;
      if (Math.abs(iv) >= 5 && Math.abs(iv) <= 9 && nx !== 0 && Math.sign(nx) !== Math.sign(iv) && Math.abs(nx) <= 4) {
        leapsPerPhrase[(flat[i].bar - w * 8) >> 2]++;
      }
    }
    for (let i = 0; i < flat.length; i++) {
      const { ev, bar } = flat[i];
      const ch = chordAt(bar);
      const next = flat[i + 1];
      if (ev.step % 4 === 0 && ev.len < 0.5 && !ch.pcs.includes(pcOf(ev.midi)) && next) {
        const st = Math.abs(next.ev.midi - ev.midi);
        if (st >= 1 && st <= 2 && chordAt(next.bar).pcs.includes(pcOf(next.ev.midi))) leans++;
      }
      if (ev.step % 4 !== 0 && ev.len >= 0.5) pushes++;
    }
    for (const n of leapsPerPhrase) if (n >= 1 && n <= 2) pts += 1.2 * n;
    if (leapsPerPhrase[0] + leapsPerPhrase[1] === 0) pts -= 1;
    pts += Math.min(3, leans * 0.7);
    pts += Math.min(3, pushes * 0.5);
    const top = Math.max(...flat.map((f) => f.ev.midi));
    const atTop = flat.filter((f) => f.ev.midi === top);
    if (atTop.length <= 2 && atTop.every((f) => f.bar - w * 8 >= 1)) pts += 1.5;
    if (new Set(flat.map((f) => Math.round(f.ev.len * 8))).size >= 3) pts += 1;

    // Vocal breath window (Mind 6 — Vocalist): reward phrases that breathe ≥ 0.75 beats!
    if (family !== 'acid') {
      let maxGap = 0;
      for (let i = 1; i < flat.length; i++) {
        const prevEnd = (flat[i - 1].bar - w * 8) * 4 + flat[i - 1].ev.step / 4 + flat[i - 1].ev.len;
        const curStart = (flat[i].bar - w * 8) * 4 + flat[i].ev.step / 4;
        maxGap = Math.max(maxGap, curStart - prevEnd);
      }
      if (maxGap >= 0.75) pts += 0.9;
      else if (maxGap < 0.25 && flat.length >= 16) pts -= 1.0;
    }

    // Whistle-Test Golden Repetition Band (Mind 5 — Songwriter): bar 0 vs bar 2 rhythmic echo.
    const s0 = new Set((win[0] ?? []).map((e) => e.step));
    const s2 = new Set((win[2] ?? []).map((e) => e.step));
    if (s0.size > 0 && s2.size > 0) {
      let shared = 0;
      for (const s of s0) if (s2.has(s)) shared++;
      const sim = shared / Math.max(s0.size, s2.size);
      if (sim >= 0.45 && sim <= 0.85) pts += 0.8;
    }

    total += pts;
  });
  return Math.max(-2, Math.min(CHARACTER_MAX, total / Math.max(1, windows.length)));
}

/** Move a note onto the chord at a new bar when it would rub there (theme development re-fits). */
function refit(midi: number, ch: ResolvedChord, held: boolean, lo: number, hi: number): number {
  const bad = held ? heldRubs(midi, ch) : pcDist(midi, ch.bassPc) === 1 || pcDist(midi, ch.bassPc) === 6;
  if (!bad) return midi;
  let best = midi;
  let bestD = 99;
  for (const pc of coreTones(ch)) {
    for (const o of [-12, 0, 12]) {
      const m = midi - pcOf(midi) + pc + o;
      if (m < lo - 2 || m > hi + 2) continue;
      if (held && heldRubs(m, ch)) continue;
      const d = Math.abs(m - midi);
      if (d < bestD || (d === bestD && m < best)) { bestD = d; best = m; }
    }
  }
  return best;
}

function fingerprintOf(win: HookEvent[][]): string {
  const flat = win.flatMap((bar, b) => bar.map((ev) => ({ ...ev, b })));
  return flat.map((ev, i) => `${ev.b}.${ev.step}:${i ? ev.midi - flat[i - 1].midi : 0}`).join(',');
}

// ── public entry ─────────────────────────────────────────────────────────────

export function writeHook(opts: {
  family: HookFamily;
  progression: PulseProgression;
  barsPerChord: number;
  keyPc: number;
  scaleId: string;
  seed: number;
  candidates?: number;
  /** Fingerprints to stay away from (freshness store). */
  avoid?: Set<string>;
  /** The council room's taste (councilRoom.ts); adds a capped bonus that never outvotes a clash. */
  taste?: HookTaste;
}): WrittenHook {
  const { progression, barsPerChord, keyPc, scaleId, family } = opts;
  const n = Math.max(1, progression.chords.length);
  let chordAt: ChordAt = (bar) => progression.chords[Math.floor(Math.max(0, bar) / barsPerChord) % n];
  const tries = opts.candidates ?? 48;
  const r = rng(opts.seed ^ 0x68e31da4);
  let best: { c: Candidate; report: CriticReport; win0: HookEvent[][]; seed: number; total: number } | null = null;
  for (let k = 0; k < tries; k++) {
    const c = buildCandidate(r, family);
    const realSeed = (opts.seed + k * 7919) >>> 0;
    const w0 = realiseWindow(c, 0, chordAt, keyPc, scaleId, realSeed);
    const w1 = realiseWindow(c, 8, chordAt, keyPc, scaleId, realSeed);
    const report = critique(c, [w0, w1], chordAt);
    if (opts.avoid?.has(fingerprintOf(w0))) report.score -= 50;
    let total = report.score;
    if (opts.taste) {
      const evs = w0.flat();
      const offbeatFrac = evs.length ? evs.filter((e) => e.step % 4 !== 0).length / evs.length : 0;
      const bonus = hookTasteBonus(opts.taste, { form: c.form, offbeatFrac, notesPerBar: report.notesPerBar, span: report.span, clashes: report.clashes });
      report.councilBonus = Math.round(bonus * 100) / 100;
      total += bonus;
    }
    if (!best || total > best.total) best = { c, report, win0: w0, seed: realSeed, total };
  }
  const chosen = best!;
  const cache = new Map<number, HookEvent[][]>();
  const prof = PROFILES[family];
  // The theme as first stated (window 0) and its head: the opening gesture of the A bar.
  const theme = chosen.win0;
  const headSrc = theme.find((b) => b.length) ?? [];
  const head = headSrc.slice(0, Math.min(3, Math.max(2, Math.ceil(headSrc.length / 2))));
  const headEnd = head.length ? Math.max(...head.map((e) => e.step + e.len * 4)) : 16;
  const placeHead = (bar: number, offset: number, vel: number): HookEvent[] =>
    head
      .filter((e) => e.step - head[0].step + offset < 16)
      .map((e) => {
        const step = e.step - head[0].step + offset;
        const len = Math.min(e.len, (16 - step) / 4 * 0.95);
        return { ...e, step, len, vel, midi: refit(e.midi, chordAt(bar), len >= 0.5, prof.lo, prof.hi), slide: undefined, graceMidi: undefined };
      });
  return {
    family,
    form: chosen.c.form,
    notesForBar(bar: number) {
      const w = Math.floor(Math.max(0, bar) / 8);
      let win = cache.get(w);
      if (!win) {
        win = realiseWindow(chosen.c, w * 8, chordAt, keyPc, scaleId, chosen.seed);
        cache.set(w, win);
      }
      return win[Math.max(0, bar) % 8];
    },
    develop(bar, treatment, phraseStartBar, phraseBars) {
      const k = Math.max(0, bar - phraseStartBar);
      const ch = chordAt(bar);
      if (treatment === 'hint') {
        // The head once every 4 bars, quiet; the phrase's last bar stays empty before what follows.
        if (k % 4 !== 0 || k === phraseBars - 1) return [];
        return placeHead(bar, head[0]?.step ?? 0, 0.52).slice(0, 2);
      }
      if (treatment === 'fragment') {
        // The head motif every bar, rising in level; in the last 2 bars twice a bar (if it fits in
        // half a bar), which is how a build tightens.
        const lift = 0.56 + 0.32 * (k / Math.max(1, phraseBars - 1));
        const tight = k >= phraseBars - 2 && headEnd - (head[0]?.step ?? 0) <= 8;
        return tight ? [...placeHead(bar, 0, lift), ...placeHead(bar, 8, Math.min(1, lift + 0.04))] : placeHead(bar, head[0]?.step ?? 0, lift);
      }
      // augment: bar k plays half of theme bar floor(k/2) at half speed.
      const src = theme[Math.floor(k / 2) % theme.length] ?? [];
      const half = k % 2;
      return src
        .filter((e) => (e.step >= 8) === (half === 1))
        .map((e) => {
          const step = (e.step - half * 8) * 2;
          const len = Math.min(e.len * 2, (16 - step) / 4 * 0.97);
          return { ...e, step, len, vel: Math.min(0.8, e.vel * 0.78), midi: refit(e.midi, ch, len >= 0.5, prof.lo, prof.hi), slide: undefined, graceMidi: undefined };
        });
    },
    fingerprint: fingerprintOf(chosen.win0),
    critic: chosen.report,
    candidatesTried: tries,
    retarget(next: PulseProgression, bpc: number) {
      const m = Math.max(1, next.chords.length);
      chordAt = (bar) => next.chords[Math.floor(Math.max(0, bar) / Math.max(1, bpc)) % m];
      cache.clear();
    },
  };
}

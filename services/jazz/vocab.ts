// Channel 8.9 — the players' vocabulary: how a jazz line is built.
//
// A line is phrases, and a phrase is cells: the small shapes every player of the era had under
// their fingers. These are common property, the grammar of the music, not anyone's solo:
//   · arpeggios from the root or the third (1-3-5-7, 3-5-7-9), the "1-2-3-5" cell
//   · the bebop scales: a dominant scale with a chromatic step between the root and the flat 7th,
//     a major scale with one between 5 and 6, so chord tones fall on the beat as the line descends
//   · enclosures: the note above, the note below, then the target, a chord tone on the beat
//   · guide-tone resolution: across every chord change the line moves by step to the new chord's
//     3rd or 7th (the 7th of ii falls to the 3rd of V; the 7th of V falls to the 3rd of I)
//   · blues cells from the key's blues scale, the flat 3rd bent into the 3rd
//   · motifs: a phrase restated over the next chord (a sequence), call and response in a blues
//   · phrase shape: a breath between phrases, a climb through the chorus, bebop phrases that end
//     short on an offbeat, swing and ballad phrases that end on a long colour tone
// Each dialect (trad, blues, swing, bop, ballad, cool) weights the cells and rhythms its own way.

import { chordPcs, guideTones, pc, type Chord } from './harmony';
import { eighthAccent } from './feel';

export type Dialect = 'trad' | 'blues' | 'swing' | 'bop' | 'ballad' | 'cool' | 'modal' | 'fusion' | 'modern';

export interface LineContext {
  /** Chord sounding at an absolute beat (bar × 4 + beat). */
  chordAt(beat: number): Chord;
  keyPc: number;
  /** The key's blues scale rides over everything (12-bar forms, classic blues). */
  blues: boolean;
  lo: number;
  hi: number;
  centre: number;
  /** 0…1, how hard the band is playing at a beat. */
  energyAt(beat: number): number;
}

export interface LineNote {
  /** Absolute beat. */
  at: number;
  len: number;
  midi: number;
  vel: number;
  /** A grace note just before (a bend up from a half step below, usually). */
  grace?: number;
}

export interface LineMemory {
  prev: number;
  /** The last phrase, for sequences and call-and-response. */
  lastPhrase: LineNote[];
}

// ── degrees ───────────────────────────────────────────────────────────────────────────────────

/** Semitones above the chord root for a degree token, read through the chord's quality. */
export function degree(c: Chord, tok: string): number {
  const q = c.quality;
  const minor = q === 'min' || q === 'm7' || q === 'm6' || q === 'm9' || q === 'm11' || q === 'mMaj7' || q === 'm7b5' || q === 'o7';
  switch (tok) {
    case '1': return 0;
    case 'b9': return 1;
    case '2': case '9': return q === '7b9' || q === '7alt' || q === 'm7b5' ? 1 : 2;
    case '#9': return 3;
    case 'b3': return 3;
    case '3': return q === '7sus4' || q === '13sus4' ? 5 : minor ? 3 : 4;
    case '4': case '11': return q === 'maj7#11' ? 6 : 5;
    case 'b5': case '#11': return 6;
    case '5': return q === 'm7b5' || q === 'o7' ? 6 : q === '+7' || q === '7alt' ? 8 : 7;
    case 'b6': case '#5': return 8;
    case '6': case '13': return q === 'm7b5' || q === '7alt' ? 8 : 9;
    case 'b7': return q === 'o7' ? 9 : 10;
    case 'maj7': return 11;
    case '7':
      if (q === 'maj7' || q === 'maj9' || q === 'maj7#11' || q === 'mMaj7') return 11;
      if (q === '6' || q === 'm6' || q === 'maj' || q === 'o7') return 9;
      return 10;
    default: throw new Error(`bad degree ${tok}`);
  }
}

/** Key-relative blues degrees (the key's blues scale and its neighbours). */
const BLUES_DEG: Record<string, number> = { '1': 0, '2': 2, b3: 3, '3': 4, '4': 5, b5: 6, '5': 7, '6': 9, b7: 10 };

type Family = 'dom' | 'min' | 'maj' | 'half' | 'dim';
function family(c: Chord): Family {
  switch (c.quality) {
    case '7': case '9': case '7b9': case '7#9': case '7alt': case '13': case '7sus4': case '13sus4': case '+7': return 'dom';
    case 'min': case 'm7': case 'm6': case 'm9': case 'm11': case 'mMaj7': return 'min';
    case 'm7b5': return 'half';
    case 'o7': return 'dim';
    default: return 'maj';
  }
}

interface CellDef { toks: string[]; dir: number; /** bebop scales want to start on a downbeat */ onBeat?: boolean; blues?: boolean }

const CELLS: Record<Family, CellDef[]> = {
  dom: [
    { toks: ['1', '3', '5', 'b7'], dir: 1 },
    { toks: ['3', '5', 'b7', 'b9'], dir: 1 },
    { toks: ['3', '5', 'b7', '9'], dir: 1 },
    { toks: ['9', 'b7', '5', '3'], dir: -1 },
    { toks: ['1', '2', '3', '5'], dir: 1 },
    { toks: ['5', 'b5', '4', '3'], dir: -1 },
    { toks: ['1', 'maj7', 'b7', '6', '5', '4', '3', '2'], dir: -1, onBeat: true },
    { toks: ['b7', '6', '5', '4', '3', '2', '1', 'b7'], dir: -1, onBeat: true },
    { toks: ['13', 'b7', '5', '3'], dir: -1 },
    { toks: ['b9', '3', '5', 'b7'], dir: 1 },
    { toks: ['5', '6', 'b7', '1'], dir: 1 },
    { toks: ['1', 'b7', '6', '5'], dir: -1 },
    { toks: ['3', '4', '5', '6'], dir: 1 },
    { toks: ['9', '1', 'b7', '6', '5'], dir: -1 },
    // Post-bop / Altered / Quartal cells
    { toks: ['b9', '#9', '3', 'b6'], dir: 1 },
    { toks: ['1', '4', 'b7', '9'], dir: 1 },
  ],
  min: [
    { toks: ['1', 'b3', '5', '7'], dir: 1 },
    { toks: ['b3', '5', '7', '9'], dir: 1 },
    { toks: ['9', '7', '5', 'b3'], dir: -1 },
    { toks: ['1', '2', 'b3', '5'], dir: 1 },
    { toks: ['5', '4', 'b3', '2'], dir: -1 },
    { toks: ['11', 'b3', '1', 'b7'], dir: -1 },
    { toks: ['b7', '6', '5', '4', 'b3', '2', '1', 'b7'], dir: -1, onBeat: true },
    { toks: ['b3', '4', '5', '6'], dir: 1 },
    { toks: ['1', 'b7', '6', '5'], dir: -1 },
    { toks: ['9', 'b3', '4', '5'], dir: 1 },
    // McCoy Tyner / Coltrane pentatonic & quartal 4th-stack cells!
    { toks: ['1', '4', 'b7', '9'], dir: 1 },
    { toks: ['9', 'b7', '4', '1'], dir: -1 },
    { toks: ['b3', '4', '5', 'b7'], dir: 1 },
    { toks: ['1', '2', '4', '5'], dir: 1 },
  ],
  maj: [
    { toks: ['1', '3', '5', '7'], dir: 1 },
    { toks: ['3', '5', '7', '9'], dir: 1 },
    { toks: ['9', '7', '5', '3'], dir: -1 },
    { toks: ['1', '2', '3', '5'], dir: 1 },
    { toks: ['5', '6', '5', '3'], dir: 0 },
    { toks: ['3', '2', '1', '6'], dir: -1 },
    { toks: ['1', 'maj7', '6', 'b6', '5', '4', '3', '2'], dir: -1, onBeat: true },
    { toks: ['6', '5', '3', '2'], dir: -1 },
    { toks: ['5', '6', '7', '1'], dir: 1 },
    { toks: ['1', '7', '6', '5'], dir: -1 },
    { toks: ['9', '1', '7', '6', '5'], dir: -1 },
    { toks: ['3', '4', '5', '6'], dir: 1 },
    // Lydian & Modern Jazz upper-structure cells
    { toks: ['#11', '5', '7', '9'], dir: 1 },
    { toks: ['9', '7', '5', '#11'], dir: -1 },
  ],
  half: [
    { toks: ['1', 'b3', 'b5', 'b7'], dir: 1 },
    { toks: ['b7', 'b5', 'b3', '1'], dir: -1 },
  ],
  dim: [
    { toks: ['1', 'b3', 'b5', '6'], dir: 1 },
    { toks: ['6', 'b5', 'b3', '1'], dir: -1 },
  ],
};

const BLUES_CELLS: CellDef[] = [
  { toks: ['5', 'b5', '4', 'b3', '1'], dir: -1, blues: true },
  { toks: ['1', 'b3', '4', 'b5', '5'], dir: 1, blues: true },
  { toks: ['b7', '5', 'b3', '1'], dir: -1, blues: true },
  { toks: ['3', '5', '6', '5'], dir: 0, blues: true },
  { toks: ['6', '5', 'b3', '1'], dir: -1, blues: true },
  { toks: ['1', 'b7', '5', 'b5', '4'], dir: -1, blues: true },
  { toks: ['b3', '3', '5', '6', '5', 'b3'], dir: 0, blues: true },
  { toks: ['5', '5', 'b7', '5'], dir: 0, blues: true },
];

// ── rhythm by dialect ─────────────────────────────────────────────────────────────────────────

interface DialectSpec {
  /** Probability a note is an eighth (else a quarter, else a dotted quarter / half). */
  eighth: number;
  quarter: number;
  /** Triplet turns (three in a beat). */
  triplet: number;
  /** Double-time sixteenths, ballads only. */
  double: number;
  /** Phrase length in beats [min, max]. */
  phrase: [number, number];
  /** Breath between phrases in beats [min, max]. */
  rest: [number, number];
  /** Chance a phrase waits for the next beat to start (the rest land anywhere on the eighths). */
  onStart: number;
  /** Chance of an enclosure into a chord change. */
  enclose: number;
  /** Chance a phrase restates the last one over the new chord. */
  sequence: number;
  /** Share of phrases that end on an offbeat. */
  offEnd: number;
  /** Share that end on a held note (1½ beats or more); the rest end short. */
  endLong: number;
  /** Chance an offbeat becomes a chromatic passing or approach note (half steps: 25–32% measured). */
  chroma: number;
  /** Chance a non-chord, non-tension note on beat 1 or 3 is moved onto a chord tone. */
  strict: number;
  blues: number;
}

// Phrase lengths, breaths, where phrases start and how they end are the medians and quartiles
// measured on the Weimar Jazz Database by era (see feel.ts for the credit); the rest is by ear.
const DIALECTS: Record<Dialect, DialectSpec> = {
  trad: { eighth: 0.52, quarter: 0.36, triplet: 0.07, double: 0, phrase: [4.4, 10.1], rest: [0.7, 1.4], onStart: 0.4, enclose: 0.12, sequence: 0.3, offEnd: 0.48, endLong: 0.3, blues: 0.3, chroma: 0.18, strict: 0.8 },
  blues: { eighth: 0.48, quarter: 0.3, triplet: 0.16, double: 0, phrase: [3.4, 6.8], rest: [2.0, 4.0], onStart: 0.15, enclose: 0.08, sequence: 0.55, offEnd: 0.4, endLong: 0.45, blues: 0.75, chroma: 0.12, strict: 0.7 },
  swing: { eighth: 0.62, quarter: 0.27, triplet: 0.08, double: 0, phrase: [3.8, 9.3], rest: [0.7, 1.9], onStart: 0.05, enclose: 0.25, sequence: 0.3, offEnd: 0.44, endLong: 0.22, blues: 0.3, chroma: 0.3, strict: 0.7 },
  bop: { eighth: 0.84, quarter: 0.08, triplet: 0.12, double: 0, phrase: [3.9, 11.1], rest: [0.9, 2.4], onStart: 0, enclose: 0.45, sequence: 0.15, offEnd: 0.51, endLong: 0.15, blues: 0.12, chroma: 0.45, strict: 0.65 },
  cool: { eighth: 0.62, quarter: 0.27, triplet: 0.08, double: 0, phrase: [2.9, 11.0], rest: [1.0, 2.7], onStart: 0.05, enclose: 0.3, sequence: 0.35, offEnd: 0.56, endLong: 0.25, blues: 0.08, chroma: 0.32, strict: 0.65 },
  ballad: { eighth: 0.36, quarter: 0.36, triplet: 0.14, double: 0.12, phrase: [3.0, 8.5], rest: [1.0, 2.7], onStart: 0.1, enclose: 0.2, sequence: 0.3, offEnd: 0.45, endLong: 0.45, blues: 0.08, chroma: 0.25, strict: 0.7 },
  modal: { eighth: 0.68, quarter: 0.2, triplet: 0.18, double: 0.08, phrase: [3.5, 10.5], rest: [1.4, 3.2], onStart: 0.1, enclose: 0.28, sequence: 0.48, offEnd: 0.52, endLong: 0.36, blues: 0.18, chroma: 0.24, strict: 0.6 },
  fusion: { eighth: 0.64, quarter: 0.16, triplet: 0.1, double: 0.28, phrase: [3.2, 8.8], rest: [1.0, 2.6], onStart: 0.15, enclose: 0.22, sequence: 0.42, offEnd: 0.58, endLong: 0.26, blues: 0.38, chroma: 0.28, strict: 0.68 },
  modern: { eighth: 0.52, quarter: 0.26, triplet: 0.16, double: 0.2, phrase: [2.8, 7.6], rest: [1.6, 3.6], onStart: 0.12, enclose: 0.25, sequence: 0.46, offEnd: 0.54, endLong: 0.42, blues: 0.32, chroma: 0.24, strict: 0.64 },
};

// ── the line ──────────────────────────────────────────────────────────────────────────────────

const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length) % xs.length];

/** Place pitch class `p` near `from` in direction `dir` (+1 up, -1 down, 0 nearest), within range. */
function place(p: number, from: number, dir: number, lo: number, hi: number): number {
  let up = from + ((pc(p - from) + 12) % 12);
  if (up === from && dir !== 0) up += 12;
  let down = up - 12;
  if (down === from && dir !== 0) down -= 12;
  let n = dir > 0 ? up : dir < 0 ? down : (up - from <= from - down ? up : down);
  if (n > hi) n -= 12;
  if (n < lo) n += 12;
  if (n > hi) n = from;
  return n;
}

/** The first beat ≥ `from` where the chord changes, before `limit`. */
function nextChange(ctx: LineContext, from: number, limit: number): number | null {
  const c0 = ctx.chordAt(from);
  for (let b = Math.floor(from * 2 + 1) / 2; b < limit; b += 0.5) {
    if (b % 1 !== 0 && b % 2 !== 0) continue;
    const c = ctx.chordAt(b);
    if (c.root !== c0.root || c.quality !== c0.quality) return b;
  }
  return null;
}

/**
 * The tensions players put on strong beats as freely as chord tones (measured: on beats 1 and 3
 * the 9th and 6th turn up about as often as the 3rd; the 11th on minor chords).
 */
export function tensions(c: Chord): number[] {
  const f = family(c);
  if (f === 'dom') return [pc(c.root + (c.quality === '7b9' ? 1 : 2)), pc(c.root + 9)];
  if (f === 'min') return [pc(c.root + 2), pc(c.root + 5)];
  if (f === 'maj') return [pc(c.root + 2), pc(c.root + 9)];
  return [];
}

/** Where a line lands on a downbeat: a chord tone near `from`, a guide tone if `wantGuide`. */
function target(c: Chord, from: number, lo: number, hi: number, wantGuide: boolean): number {
  const g = guideTones(c);
  const tones = chordPcs(c);
  const tens = tensions(c);
  let best = from, bestD = 99;
  for (let m = Math.max(lo, from - 7); m <= Math.min(hi, from + 7); m++) {
    const isTone = tones.includes(pc(m));
    if (!isTone && !tens.includes(pc(m))) continue;
    const d = Math.abs(m - from) + (isTone ? 0 : 0.7) + (wantGuide && !g.includes(pc(m)) ? 0.7 : 0) + (m === from ? 1.5 : 0);
    if (d < bestD) { bestD = d; best = m; }
  }
  return best;
}

function noteLen(r: () => number, d: DialectSpec, atBeat: boolean): number {
  const x = r();
  if (x < d.eighth) return 0.5;
  if (x < d.eighth + d.quarter) return atBeat || r() < 0.5 ? 1 : 0.5;
  return r() < 0.6 ? 1.5 : 2;
}

/**
 * Improvise from beat `from` to `to`. Deterministic for a given `r`. Phrases breathe, climb
 * through the passage, follow the changes, and restate themselves now and then.
 */
export function improvise(ctx: LineContext, from: number, to: number, dialect: Dialect, r: () => number, mem: LineMemory, density = 1): LineNote[] {
  const d = DIALECTS[dialect];
  const out: LineNote[] = [];
  let t = from;
  if (mem.prev < ctx.lo || mem.prev > ctx.hi) mem.prev = ctx.centre;

  while (t < to - 0.5) {
    const progress = (t - from) / Math.max(1, to - from);
    const e = ctx.energyAt(t);
    // the register climbs through the passage; the last third reaches for the top
    const centre = ctx.centre + Math.round(progress * 5 + (progress > 0.7 ? 2 : 0));
    const lo = ctx.lo, hi = ctx.hi;

    // a phrase starts: maybe off the beat
    let start = Math.ceil(t * 2 - 1e-6) / 2;
    if (r() < d.onStart) start = Math.ceil(start - 1e-6);
    if (dialect === 'blues') {
      // blues phrases answer the four-bar lines: start near the top of a line
      const line = Math.ceil((start - 0.01) / 16) * 16;
      if (line - start < 8 && line < to) start = line + (r() < 0.5 ? 0.5 : 0);
    }
    const phraseBeats = Math.min(to - start, d.phrase[0] + r() * (d.phrase[1] - d.phrase[0]) * Math.min(1.2, density));
    const end = start + phraseBeats;
    if (phraseBeats < 1.5) break;

    // sequence: restate the last phrase over this chord (transposed by the root's move)
    if (mem.lastPhrase.length >= 3 && r() < d.sequence) {
      const old = mem.lastPhrase;
      const shift0 = old[0].at;
      const move = ((ctx.chordAt(start).root - ctx.chordAt(shift0).root + 18) % 12) - 6;
      const lift = dialect === 'blues' ? 0 : move;
      const phrase: LineNote[] = [];
      for (const n of old) {
        const at = start + (n.at - shift0);
        if (at + n.len > to) break;
        let m = n.midi + lift;
        const c = ctx.chordAt(at);
        if (at % 2 === 0 && dialect !== 'blues' && !chordPcs(c).includes(pc(m))) m = target(c, m, lo, hi, false);
        if (m < lo) m += 12;
        if (m > hi) m -= 12;
        phrase.push({ ...n, at, midi: m });
      }
      if (phrase.length >= 3) {
        out.push(...phrase);
        mem.prev = phrase[phrase.length - 1].midi;
        mem.lastPhrase = phrase;
        t = phrase[phrase.length - 1].at + phrase[phrase.length - 1].len + d.rest[0] + r() * (d.rest[1] - d.rest[0]);
        continue;
      }
    }

    const phrase: LineNote[] = [];
    let at = start;
    let prev = mem.prev + Math.sign(centre - mem.prev) * Math.min(3, Math.abs(centre - mem.prev));
    let peak = prev;
    while (at < end - 0.25) {
      const c = ctx.chordAt(at);
      const change = nextChange(ctx, at, end);
      // landing on a chord change: enclose it or step to its guide tone
      if (change !== null && change - at <= 1 && change < end) {
        const nc = ctx.chordAt(change);
        const tgt = target(nc, prev, lo, hi, true);
        if (change - at >= 1 && r() < d.enclose) {
          const above = tgt + (r() < 0.6 ? 2 : 1);
          phrase.push({ at, len: 0.5, midi: Math.min(hi, above), vel: 0 });
          phrase.push({ at: at + 0.5, len: 0.5, midi: Math.max(lo, tgt - 1), vel: 0 });
        } else if (change - at >= 0.5) {
          // the approach: a chromatic or scale step into the target
          const ap = tgt + (prev > tgt ? 1 : -1) * (r() < 0.6 ? 1 : 2);
          for (let k = at; k < change - 0.01; k += 0.5) phrase.push({ at: k, len: 0.5, midi: Math.max(lo, Math.min(hi, k + 0.5 >= change ? ap : place(pick(r, chordPcs(c)), prev, 0, lo, hi))), vel: 0 });
        }
        at = change;
        const len = Math.min(end - at, noteLen(r, d, true));
        phrase.push({ at, len, midi: tgt, vel: 0 });
        prev = tgt;
        at += len;
        continue;
      }
      // a triplet turn round the current note
      if (r() < d.triplet && at % 1 === 0 && at + 1 <= end) {
        const tones = chordPcs(c);
        const base = place(pick(r, tones), prev, 0, lo, hi);
        const turn = [base, base + (r() < 0.5 ? 2 : 1), base - 1].map((m) => Math.max(lo, Math.min(hi, m)));
        turn.forEach((m, k) => phrase.push({ at: at + k / 3, len: 1 / 3, midi: m, vel: 0 }));
        prev = turn[2];
        at += 1;
        continue;
      }
      // double time: a sixteenth-note run (ballads)
      if (r() < d.double && at % 1 === 0 && at + 2 <= end) {
        const cell = pick(r, CELLS[family(c)]);
        let m = prev;
        for (let k = 0; k < 8; k++) {
          const tok = cell.toks[k % cell.toks.length];
          m = place(pc(c.root + degree(c, tok)), m, cell.dir || (k % 2 ? 1 : -1), lo, hi);
          phrase.push({ at: at + k * 0.25, len: 0.25, midi: m, vel: 0 });
        }
        prev = m;
        at += 2;
        continue;
      }
      // a cell from the vocabulary
      const bluesy = ctx.blues && r() < d.blues;
      let pool = bluesy ? BLUES_CELLS : CELLS[family(c)];
      if (at % 1 !== 0) pool = pool.filter((x) => !x.onBeat);
      if (!pool.length) pool = CELLS.maj;
      // turn back toward the middle of the register
      const want = prev > centre + 5 ? -1 : prev < centre - 5 ? 1 : 0;
      const fit = want ? pool.filter((x) => x.dir === want || x.dir === 0) : pool;
      const cell = pick(r, fit.length ? fit : pool);
      let m = prev;
      for (let k = 0; k < cell.toks.length && at < end - 0.25; k++) {
        const ch = ctx.chordAt(at);
        if (k > 0 && (ch.root !== c.root || ch.quality !== c.quality)) break; // the chord moved
        const tok = cell.toks[k];
        const p = cell.blues ? pc(ctx.keyPc + BLUES_DEG[tok]) : pc(c.root + degree(c, tok));
        m = place(p, m, k === 0 ? 0 : cell.dir, lo, hi);
        // beats 1 and 3 carry chord tones: a passing note that lands there slips to the nearest one
        if (!cell.blues && at % 2 === 0 && !chordPcs(ch).includes(pc(m)) && !tensions(ch).includes(pc(m)) && r() < d.strict) {
          const tones = chordPcs(ch);
          m = tones.includes(pc(m + cell.dir)) && cell.dir ? m + cell.dir : tones.includes(pc(m - 1)) ? m - 1 : tones.includes(pc(m + 1)) ? m + 1 : m;
        }
        let len = noteLen(r, d, at % 1 === 0);
        if (cell.toks.length >= 8) len = 0.5;
        len = Math.min(len, end - at);
        const grace = cell.blues && tok === '3' && r() < 0.6 ? m - 1 : undefined;
        phrase.push({ at, len, midi: m, vel: 0, grace });
        at += len;
      }
      prev = m;
      peak = Math.max(peak, m);
    }
    if (!phrase.length) { t = end + 1; continue; }

    // chromatic passing and approach notes on the offbeats: between two notes a whole step
    // apart the offbeat takes the half step between; before a leap it approaches the next note
    // from a half step away
    for (let k = 1; k < phrase.length - 1; k++) {
      const a = phrase[k - 1], n = phrase[k], b = phrase[k + 1];
      if (n.at % 1 === 0 || n.len > 0.5 || r() >= d.chroma) continue;
      const gap = b.midi - a.midi;
      if (Math.abs(gap) === 2) n.midi = a.midi + Math.sign(gap);
      else if (Math.abs(b.midi - n.midi) >= 3) n.midi = b.midi + (n.midi > b.midi ? 1 : -1);
    }

    // the phrase ending
    const last = phrase[phrase.length - 1];
    const cEnd = ctx.chordAt(last.at);
    const offEnd = r() < d.offEnd;
    if (offEnd && last.at % 1 === 0 && last.at + 0.5 < to) last.at += 0.5;
    if (!offEnd && last.at % 1 !== 0 && last.at + 0.5 < to) last.at += 0.5;
    const held = r() < d.endLong;
    if (held) {
      // a held colour tone (3rd, 5th, 6th or 9th)
      const colour = family(cEnd) === 'dom' ? ['3', '13', '9', '5'] : family(cEnd) === 'min' ? ['b3', '9', '5', '11'] : ['3', '6', '9', '5'];
      const p = pc(cEnd.root + degree(cEnd, pick(r, colour)));
      last.midi = place(p, last.midi, 0, lo, hi);
      last.len = Math.min(1.5 + r() * 1.5, to - last.at);
    } else {
      // short: an eighth or a quarter, on a chord tone
      last.len = Math.min(r() < 0.55 ? 0.5 : 1, to - last.at);
      last.midi = target(cEnd, last.midi, lo, hi, false);
    }

    // dynamics, the way a player tells it: each phrase has its own level (some said quietly,
    // some leaned on), the line gets louder as it climbs and into its peak, swing eighths lean
    // on the offbeat, inner on-beat notes of a run are ghosted, and the entrance is attacked.
    const top = Math.max(...phrase.map((n) => n.midi));
    const bottom = Math.min(...phrase.map((n) => n.midi));
    const span = Math.max(4, top - bottom);
    const peakK = phrase.findIndex((n) => n.midi === top);
    const said = 0.5 + 0.16 * e + (r() - 0.5) * 0.2;
    phrase.forEach((n, k) => {
      const off = n.at % 1 !== 0 && n.len <= 0.5;
      const mid = k > 0 && k < phrase.length - 1 && n.len <= 0.5;
      const climb = ((n.midi - bottom) / span - 0.5) * 0.12;
      const arc = k <= peakK ? (peakK ? 0.05 * (k / peakK) : 0.05) : 0.05 - 0.09 * ((k - peakK) / Math.max(1, phrase.length - 1 - peakK));
      let v = said + climb + arc + eighthAccent(off, mid, n.midi === top, r());
      // a ghosted note: on the beat, inside a run, below its neighbours
      const lower = mid && n.midi < phrase[k - 1].midi && n.midi <= phrase[k + 1].midi;
      if (lower && !off && r() < 0.5) v -= 0.16;
      if (k === 0 && n.len <= 1) v += 0.05;
      n.vel = Math.max(0.2, Math.min(0.95, v));
    });
    last.vel = Math.min(0.95, last.vel + (held ? -0.02 : 0.08));

    out.push(...phrase);
    mem.prev = last.midi;
    mem.lastPhrase = phrase;
    t = last.at + last.len + d.rest[0] + r() * (d.rest[1] - d.rest[0]) / Math.max(0.6, density);
  }
  // nothing past the end, nothing overlapping
  out.sort((a, b) => a.at - b.at);
  for (let k = 0; k < out.length - 1; k++) out[k].len = Math.min(out[k].len, out[k + 1].at - out[k].at);
  return out.filter((n) => n.at < to && n.len > 0.05).map((n) => ({ ...n, len: Math.min(n.len, to - n.at) }));
}

/** The dialect a player speaks at a stop. */
export function dialectFor(style: string, rig: string, ballad: boolean): Dialect {
  if (ballad) return 'ballad';
  switch (style) {
    case 'nola': return 'trad';
    case 'classic-blues': return 'blues';
    case 'kc': return rig === 'jzPiano' ? 'swing' : 'swing';
    case 'big-band': return 'swing';
    case 'broadway': return 'swing';
    case 'bebop': return 'bop';
    case 'hard-bop': return rig === 'jzOrgan' ? 'blues' : 'bop';
    case 'modal': case 'spiritual': return 'modal';
    case 'bossa': return 'cool';
    case 'fusion': return 'fusion';
    case 'modern-jazz': return 'modern';
    case 'cool': return 'cool';
    case 'after-hours': return 'ballad';
    default: return 'swing';
  }
}

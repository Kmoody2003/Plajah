// Channel 8.9 — chords, progressions and voicings for the jazz band.
//
// Progressions are written as Roman-numeral charts relative to the key ("I6 | VI7 | ii7 V7 | I6"),
// one bar per `|`, one or two chords per bar. They are standard jazz and blues changes (chord
// sequences are common property); the melodies on top are written fresh by the composer.

import type { JazzStyleId } from './styles';

export type ChordQuality =
  | 'maj' | 'min' | '6' | 'maj7' | 'maj9' | 'maj7#11' | '7' | '9' | '7b9' | '7#9' | '7alt' | '13' | '7sus4' | '13sus4'
  | 'm7' | 'm6' | 'm9' | 'm11' | 'mMaj7' | 'm7b5' | 'o7' | '+7';

export interface Chord {
  /** Root as a pitch class (0 = C). */
  root: number;
  quality: ChordQuality;
}

export interface ChordSlot {
  /** Beat inside the bar where the chord starts (0 or 2 in 4/4). */
  beat: number;
  beats: number;
  chord: Chord;
}

export interface ChordBar {
  chords: ChordSlot[];
}

export const INTERVALS: Record<ChordQuality, number[]> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  '6': [0, 4, 7, 9],
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 7, 11, 14],
  'maj7#11': [0, 4, 7, 11, 14, 18],
  '7': [0, 4, 7, 10],
  '9': [0, 4, 7, 10, 14],
  '7b9': [0, 4, 7, 10, 13],
  '7#9': [0, 4, 7, 10, 15],
  '7alt': [0, 4, 8, 10, 13, 15],
  '13': [0, 4, 10, 14, 21],
  '7sus4': [0, 5, 7, 10],
  '13sus4': [0, 5, 7, 10, 14, 21],
  m7: [0, 3, 7, 10],
  m6: [0, 3, 7, 9],
  m9: [0, 3, 7, 10, 14],
  m11: [0, 3, 7, 10, 14, 17],
  mMaj7: [0, 3, 7, 11],
  m7b5: [0, 3, 6, 10],
  o7: [0, 3, 6, 9],
  '+7': [0, 4, 8, 10],
};

const ROMAN: Array<[string, number]> = [
  ['VII', 11], ['VI', 9], ['IV', 5], ['V', 7], ['III', 4], ['II', 2], ['I', 0],
];

export const NOTE_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

export const pc = (n: number) => ((Math.round(n) % 12) + 12) % 12;

/** Parse one Roman chord like "bVI7", "ii7", "#ivo7", "I6", "iv" relative to `keyPc`. */
export function parseRoman(sym: string, keyPc: number): Chord {
  let s = sym.trim();
  let shift = 0;
  while (s[0] === 'b' || s[0] === '#') {
    shift += s[0] === 'b' ? -1 : 1;
    s = s.slice(1);
  }
  const upper = s.toUpperCase();
  let degree = 0;
  let len = 0;
  for (const [r, semis] of ROMAN) {
    if (upper.startsWith(r)) {
      degree = semis;
      len = r.length;
      break;
    }
  }
  if (!len) throw new Error(`bad roman chord "${sym}"`);
  const numeral = s.slice(0, len);
  const minor = numeral === numeral.toLowerCase();
  const suffix = s.slice(len);
  let quality: ChordQuality;
  switch (suffix) {
    case '': quality = minor ? 'min' : 'maj'; break;
    case '7': quality = minor ? 'm7' : '7'; break;
    case '6': quality = minor ? 'm6' : '6'; break;
    case '9': quality = minor ? 'm9' : '9'; break;
    case '11': quality = minor ? 'm11' : '13sus4'; break;
    case 'maj7': quality = 'maj7'; break;
    case 'maj9': quality = 'maj9'; break;
    case 'maj7#11': quality = 'maj7#11'; break;
    case 'm': quality = 'min'; break;
    case 'm6': quality = 'm6'; break;
    case 'm7': quality = 'm7'; break;
    case 'm9': quality = 'm9'; break;
    case 'm11': quality = 'm11'; break;
    case 'mMaj7': quality = 'mMaj7'; break;
    case '7b9': quality = '7b9'; break;
    case '7#9': quality = '7#9'; break;
    case '7alt': quality = '7alt'; break;
    case '13': quality = '13'; break;
    case '7sus4': case 'sus4': quality = '7sus4'; break;
    case '13sus4': quality = '13sus4'; break;
    case 'm7b5': case 'ø': case 'ø7': quality = 'm7b5'; break;
    case '7b5': quality = minor ? 'm7b5' : '7alt'; break;
    case 'o7': case 'o': quality = 'o7'; break;
    case '+7': quality = '+7'; break;
    default: throw new Error(`bad chord suffix "${sym}"`);
  }
  return { root: pc(keyPc + degree + shift), quality };
}

/** Parse a chart ("I6 | VI7 | ii7 V7 | I6") into bars. Two chords in a bar split it 2 + 2 beats. */
export function parseChart(chart: string, keyPc: number, beatsPerBar = 4): ChordBar[] {
  return chart
    .split('|')
    .map((b) => b.trim())
    .filter(Boolean)
    .map((bar) => {
      const syms = bar.split(/\s+/);
      const each = beatsPerBar / syms.length;
      return { chords: syms.map((sym, i) => ({ beat: i * each, beats: each, chord: parseRoman(sym, keyPc) })) };
    });
}

export function chordPcs(c: Chord): number[] {
  return INTERVALS[c.quality].map((i) => pc(c.root + i));
}

export function chordAt(bar: ChordBar, beat: number): Chord {
  let cur = bar.chords[0].chord;
  for (const s of bar.chords) if (beat >= s.beat - 1e-6) cur = s.chord;
  return cur;
}

export function chordName(c: Chord): string {
  const q: Record<ChordQuality, string> = {
    maj: '', min: 'm', '6': '6', maj7: 'maj7', maj9: 'maj9', 'maj7#11': 'maj7♯11',
    '7': '7', '9': '9', '7b9': '7♭9', '7#9': '7♯9', '7alt': '7alt', '13': '13',
    '7sus4': '7sus4', '13sus4': '13sus4',
    m7: 'm7', m6: 'm6', m9: 'm9', m11: 'm11', mMaj7: 'm(maj7)', m7b5: 'm7♭5', o7: '°7', '+7': '+7',
  };
  return NOTE_NAMES[c.root] + q[c.quality];
}

/** The 3rd and 7th (or 6th) of a chord — the notes that say what it is. */
export function guideTones(c: Chord): number[] {
  const iv = INTERVALS[c.quality];
  const third = iv[1];
  const seventh = iv.find((x) => x === 9 || x === 10 || x === 11) ?? iv[2];
  return [pc(c.root + third), pc(c.root + seventh)];
}

/** Scale to play over a chord (pitch classes), era-aware: blues adds the flat 3rd and 5th. */
export function chordScale(c: Chord, keyPc: number, blues: boolean): number[] {
  const r = c.root;
  let iv: number[];
  switch (c.quality) {
    case 'maj': case '6': case 'maj7': case 'maj9': iv = [0, 2, 4, 7, 9, 11]; break;
    case 'maj7#11': iv = [0, 2, 4, 6, 7, 9, 11]; break; // Lydian
    case '7': case '9': case '13': case '7sus4': case '13sus4': iv = [0, 2, 4, 5, 7, 9, 10]; break;
    case '7b9': iv = [0, 1, 4, 5, 7, 8, 10]; break;
    case '7#9': case '7alt': iv = [0, 1, 3, 4, 6, 8, 10]; break; // Altered / Super-Locrian
    case '+7': iv = [0, 2, 4, 6, 8, 10]; break;
    case 'min': case 'm7': case 'm9': case 'm11': iv = [0, 2, 3, 5, 7, 9, 10]; break; // Dorian
    case 'm6': case 'mMaj7': iv = [0, 2, 3, 5, 7, 9, 11]; break; // Melodic minor
    case 'm7b5': iv = [0, 1, 3, 5, 6, 8, 10]; break;
    case 'o7': iv = [0, 2, 3, 5, 6, 8, 9, 11]; break;
  }
  const out = new Set(iv.map((i) => pc(r + i)));
  if (blues) {
    // The blues scale of the KEY rides over every chord of a blues.
    for (const i of [0, 3, 5, 6, 7, 10]) out.add(pc(keyPc + i));
  }
  return [...out];
}

// ── Progressions ──────────────────────────────────────────────────────────────────────────────

export type FormKind =
  | 'blues12' | 'jazzBlues' | 'minorBlues' | 'aaba' | 'rhythm' | 'strain' | 'abac' | 'ballad'
  | 'modal' | 'coltrane' | 'bossa' | 'fusionVamp' | 'modernCycle';

/** Modal Jazz forms (1959–1968): Kind of Blue / Impressions / Maiden Voyage slow harmonic rhythm! */
export const MODAL_CHARTS = [
  // 32-bar AABA Dorian So-What: 16 bars i11, 8 bars up a half-step (bii11), 8 bars home!
  'i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | bii11 | bii11 | bii11 | bii11 | bii11 | bii11 | bii11 | bii11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11',
  // 16-bar Maiden-Voyage suspended modal drift (all 13sus4 chords floating freely!)
  'I13sus4 | I13sus4 | I13sus4 | I13sus4 | bIII13sus4 | bIII13sus4 | bIII13sus4 | bIII13sus4 | bII13sus4 | bII13sus4 | bII13sus4 | bII13sus4 | bVI13sus4 | bVI13sus4 | bV13sus4 | bV13sus4',
  // 16-bar Spiritual Dorian-Lydian meditation
  'i11 | i11 | i11 | i11 | i11 | i11 | i11 | i11 | bIImaj7#11 | bIImaj7#11 | bIImaj7#11 | bIImaj7#11 | i11 | i11 | bVII13sus4 | i11',
];

/** Post-Bop & Spiritual Coltrane major-third symmetric tonic cycles (16 bars). */
export const COLTRANE_CHARTS = [
  'Imaj9 bIII7 | bVImaj9 VII7 | IIImaj9 | ii9 V7alt | bVImaj9 VII7 | IIImaj9 V7 | Imaj9 | iv9 bVII13 | ii9 | V7alt | Imaj9 | iv9 bVII13 | bVImaj9 | ii9 V7alt | Imaj9 | bIII7 V7alt',
  'i11 | bVImaj7#11 | IIImaj9 | V7alt | i11 | bVImaj7#11 | bIImaj7#11 | V7#9 | iv11 | bVII13sus4 | bIIImaj9 | VI7alt | ii9 | V7alt | i11 | bVII13sus4',
];

/** Hard Bop & Organ Trio Blue Note gospel-blues & minor soul-jazz charts (16 bars). */
export const HARD_BOP_CHARTS = [
  'i7 | iv7 | i7 V7#9 | i7 | IV7 | #ivo7 | i7 VI7 | iim7b5 V7alt | i7 | iv7 | i7 V7#9 | i7 | bVI7 | V7#9 | i7 IV7 | i7 V7#9',
  'i9 | i9 | bVII13 | bVII13 | bVI7 | V7#9 | i9 | i9 | iv9 | iv9 | i9 | i9 | bVI7 | V7alt | i9 | V7#9',
];

/** Bossa Nova & Latin Jazz chromatic Jobim forms (16 & 32 bars). */
export const BOSSA_CHARTS = [
  'Imaj9 | Imaj9 | II7 | II7 | ii9 | bII7 | Imaj9 | bII7 | Imaj9 | Imaj9 | II7 | II7 | ii9 | bII7 | Imaj9 | Imaj9 | bIImaj9 | bIImaj9 | bV7 | bV7 | bVImaj9 | bVImaj9 | IV7 | IV7 | iv9 | bVII13 | ii9 | V13sus4 | ii9 | bII7 | Imaj9 | V13sus4',
  'Imaj9 | #io7 | ii9 | V13 | ii9 | bII7 | Imaj9 | V13sus4 | iv9 | bVII13 | bIIImaj9 | VI7alt | ii9 | V7b9 | Imaj9 | V13sus4',
];

/** Jazz-Funk & 70s Fusion static Dorian / Lydian 16th vamps (8 & 16 bars). */
export const FUSION_CHARTS = [
  'i11 | IV13 | i11 | IV13 | bVImaj7#11 | bVII13sus4 | i11 | V7#9',
  'i9 | bVII13 | bVImaj9 | V7#9 | i9 | IV13 | bIImaj7#11 | V7alt | i9 | bVII13 | bVImaj9 | V7#9 | iv11 | bVII13sus4 | i11 | i11',
];

/** 2012–2026 Modern Jazz Renaissance (Glasper / Kamasi / Yussef Dayes / Ezra Collective). */
export const MODERN_JAZZ_CHARTS = [
  'iv11 | bVII13sus4 | bIIImaj9 | bVImaj7#11 | iim7b5 | V7alt | i11 | I13sus4 | iv11 | bVII13sus4 | bIIImaj9 | bVImaj7#11 | ii9 | V7#9 | i11 | bVII13sus4',
  'i11 | bVImaj9 | iv9 | bVII13sus4 | bIIImaj9 | ii9 | bIImaj7#11 | i11',
  'Imaj7#11 | V13sus4 | vi11 | IVmaj9 | ii11 | bVImaj7#11 | V13sus4 | Imaj9',
];

/** 12-bar blues, the 1920s way: dominant 7ths and a turnaround. */
export const BLUES_BASIC = [
  'I7 | IV7 | I7 | I7 | IV7 | IV7 | I7 | I7 | V7 | IV7 | I7 | V7',
  'I7 | I7 | I7 | I7 | IV7 | IV7 | I7 | I7 | V7 | V7 | I7 | I7 V7',
  'I7 | IV7 | I7 | I7 | IV7 | #ivo7 | I7 | I7 | V7 | IV7 | I7 IV7 | I7 V7',
];

/** 12-bar blues as the swing and bebop players played it. */
export const BLUES_JAZZ = [
  'I7 | IV7 | I7 | v7 I7 | IV7 | #ivo7 | I7 | VI7 | ii7 | V7 | I7 VI7 | ii7 V7',
  'I7 | IV7 | I7 | I7 | IV7 | IV7 | I7 | iii7 VI7 | ii7 | V7 | I7 VI7 | ii7 V7',
  'I7 | IV7 | I7 | v7 I7 | IV7 | #ivo7 | iii7 | VI7 | ii7 | V7 | iii7 VI7 | ii7 V7',
];

export const BLUES_MINOR = [
  'i7 | i7 | i7 | i7 | iv7 | iv7 | i7 | i7 | bVI7 | V7 | i7 | V7',
  'i7 | iv7 | i7 | i7 | iv7 | iv7 | i7 | i7 | iim7b5 | V7b9 | i7 | iim7b5 V7b9',
];

/** 8-bar A sections for AABA tunes (the last two bars turn around). */
export const A_SECTIONS = [
  'I6 | vi7 | ii7 | V7 | I6 | vi7 | ii7 | V7',
  'Imaj7 | VI7 | ii7 | V7 | iii7 VI7 | ii7 V7 | I6 | ii7 V7',
  'I6 | I6 | ii7 | V7 | iii7 | VI7 | ii7 V7 | I6',
  'Imaj7 | IV7 | iii7 | VI7 | ii7 | V7 | I6 VI7 | ii7 V7',
  'I6 | #io7 | ii7 | V7 | I6 | IV7 | iii7 VI7 | ii7 V7',
  'Imaj7 | Imaj7 | iim7b5 | V7 | ii7 | V7 | Imaj7 | ii7 V7',
];

/** A sections that close on the tonic (the last A). */
export const A_FINAL = [
  'I6 | vi7 | ii7 | V7 | iii7 VI7 | ii7 V7 | I6 | I6',
  'Imaj7 | VI7 | ii7 | V7 | IV7 | #ivo7 | ii7 V7 | I6',
  'I6 | I6 | ii7 | V7 | iii7 | VI7 | ii7 V7 | I6',
];

export const BRIDGES = [
  'III7 | III7 | VI7 | VI7 | II7 | II7 | V7 | V7', // the "rhythm" bridge
  'Imaj7 | I7 | IVmaj7 | IVmaj7 | ii7 | V7 | iii7 VI7 | ii7 V7',
  'iv7 | bVII7 | Imaj7 | Imaj7 | iv7 | bVII7 | ii7 | V7',
  'ii7 | V7 | Imaj7 | Imaj7 | iim7b5 | V7 | ii7 | V7',
];

/** "Rhythm" A sections for bebop heads (fast I–vi–ii–V motion). */
export const RHYTHM_A = [
  'I6 VI7 | ii7 V7 | I6 VI7 | ii7 V7 | I7 | IV7 #ivo7 | I6 V7 | I6',
  'I6 vi7 | ii7 V7 | iii7 VI7 | ii7 V7 | v7 I7 | IV7 ivm6 | iii7 VI7 | ii7 V7',
];

/** New Orleans 16-bar strains (march and stomp harmony: triads, dominants, a minor iv). */
export const STRAINS = [
  'I | I | I | I | I | I | V7 | V7 | I | I7 | IV | iv | I | V7 | I | I',
  'I | I | V7 | V7 | V7 | V7 | I | I | I | I7 | IV | #ivo7 | I | V7 | I | V7',
  'I | VI7 | II7 | II7 | V7 | V7 | I | V7 | I | VI7 | II7 | II7 | V7 | V7 | I | I',
];

/** 32-bar ABAC show-tune choruses (Broadway). */
export const ABAC = [
  'Imaj7 | Imaj7 | VI7 | VI7 | ii7 | ii7 | V7 | V7 | Imaj7 | Imaj7 | iii7 | VI7 | II7 | II7 | ii7 | V7 | Imaj7 | Imaj7 | VI7 | VI7 | ii7 | ii7 | IV | ivm6 | Imaj7 | VI7 | ii7 | V7 | I6 | VI7 | ii7 V7 | I6',
  'I6 | #io7 | ii7 | V7 | I6 | I7 | IVmaj7 | ivm6 | I6 | VI7 | II7 | II7 | ii7 | ii7 | V7 | V7 | I6 | #io7 | ii7 | V7 | I6 | I7 | IVmaj7 | ivm6 | iii7 | VI7 | ii7 | V7 | I6 | VI7 | ii7 V7 | I6',
];

/** Broadway verses: 8 or 16 bars, gentle, ending on V7 to launch the chorus. */
export const VERSES = [
  'I6 | IVmaj7 | iii7 | vi7 | ii7 | V7 | I6 | V7',
  'vi7 | ii7 | V7 | Imaj7 | IVmaj7 | iim7b5 | III7 | VI7 | ii7 | V7 | I6 | VI7 | ii7 | V7 | ii7 | V7',
];

/** Intros: a turnaround vamp the pianist (or band) sets up before the head. */
export const INTROS = [
  'I6 VI7 | ii7 V7 | I6 VI7 | ii7 V7',
  'ii7 | V7 | ii7 | V7',
  'I6 | #io7 | ii7 | V7',
  'IV7 | #ivo7 | I6 VI7 | II7 V7',
];

export const BLUES_INTROS = ['V7 | IV7 | I7 | V7', 'I7 | IV7 | I7 | V7'];

// ── Voicings ──────────────────────────────────────────────────────────────────────────────────

/** Nearest MIDI note with pitch class `p` at or above `floor`. */
export function atOrAbove(p: number, floor: number): number {
  let n = floor + pc(p - floor);
  return n;
}

/** Nearest MIDI note with pitch class `p` to `target`. */
export function nearest(p: number, target: number): number {
  const up = atOrAbove(p, target);
  const down = up - 12;
  return up - target <= target - down ? up : down;
}

/**
 * A close voicing of the chord's colour tones (3, 5/6, 7, 9) centred near `centre`, root left to
 * the bass. Era decides the colours: triads and 6ths in the 1920s, 7ths and 9ths later.
 */
export function rootlessVoicing(c: Chord, centre: number, modern: boolean, size = 4): number[] {
  const iv = INTERVALS[c.quality];
  let colour: number[];
  const isMinor = iv[1] === 3;
  const sev = iv.find((x) => x === 9 || x === 10 || x === 11);
  if (!modern) {
    colour = iv.filter((x) => x !== 0).map((x) => x % 12);
    if (colour.length < size) colour.unshift(0);
  } else {
    const isSus = c.quality === '7sus4' || c.quality === '13sus4';
    const ninth = c.quality === '7b9' || c.quality === '7alt' ? 1 : c.quality === '7#9' ? 3 : c.quality === 'm7b5' ? 0 : 2;
    const fifth = c.quality === 'm7b5' || c.quality === 'o7' || c.quality === 'maj7#11' ? 6 : c.quality === '+7' || c.quality === '7alt' ? 8 : 7;
    colour = isSus
      ? [5, 10, 2, 9]
      : [isMinor ? 3 : 4, sev ?? (isMinor ? 10 : 9), ninth, fifth];
    if (c.quality === '13') colour = [4, 10, 2, 9];
    if (c.quality === 'm11') colour = [3, 5, 10, 2];
  }
  colour = colour.slice(0, size);
  // stack upward from just below the centre, each tone the next one above
  let n = centre - 7;
  const out: number[] = [];
  const sorted = [...colour].sort((a, b) => pc(c.root + a - n) - pc(c.root + b - n));
  for (const iv2 of sorted) {
    n = atOrAbove(c.root + iv2, n + (out.length ? 1 : 0));
    out.push(n);
  }
  return out;
}

/** Shell voicing for left hand / guitar: root + 3rd + 7th (or root, 3, 6). */
export function shellVoicing(c: Chord, rootFloor: number): number[] {
  const r = atOrAbove(c.root, rootFloor);
  const [g3, g7] = guideTones(c);
  const seven = atOrAbove(g7, r + 1);
  const third = atOrAbove(g3, seven);
  return [r, seven, third].sort((a, b) => a - b);
}

/**
 * Bill Evans "So What" / McCoy Tyner Quartal Voicing: three stacked perfect 4ths + a major 3rd
 * on top (e.g. D–G–C–F–A on Dm11), or open 4ths adapted cleanly to sus4 / Lydian / altered chords!
 */
export function quartalVoicing(c: Chord, centre = 62): number[] {
  const base = nearest(c.root, centre - 8);
  const q = c.quality;
  if (q === 'min' || q === 'm7' || q === 'm9' || q === 'm11' || q === 'm6') {
    // Classic 5-voice "So What" stack: 1 - 4 - b7 - b3 - 5 (+5, +5, +5, +4 semitones)
    return [base, base + 5, base + 10, base + 15, base + 19];
  }
  if (q === '7sus4' || q === '13sus4') {
    // Herbie Hancock Maiden Voyage stack: b7 - 9 - 5 - 1 (or 4 - b7 - 9 - 5 -> 5, 10, 14, 19)
    const b4 = nearest(pc(c.root + 5), centre - 6);
    return [b4, b4 + 5, b4 + 9, b4 + 14];
  }
  if (q === 'maj7#11' || q === 'maj9' || q === 'maj7' || q === '6') {
    // Lydian/Modern quartal upper stack starting on the 3rd: 3 - 6 - 9 - 5 (+5, +5, +5) or 3 - #11 - 7 - 3
    const b3 = nearest(pc(c.root + 4), centre - 6);
    return q === 'maj7#11' ? [b3, b3 + 5, b3 + 10, b3 + 14] : [b3, b3 + 5, b3 + 10, b3 + 15];
  }
  // Dominant / Altered quartal stack starting on b7: b7 - 3 - 13 - 9 (or #9 on altered)
  const b7 = nearest(pc(c.root + 10), centre - 6);
  return q === '7alt' || q === '7#9' ? [b7, b7 + 6, b7 + 10, b7 + 15] : [b7, b7 + 6, b7 + 11, b7 + 16];
}

/** McCoy Tyner left-hand open-5th power anchor (`root + 5th` in the warm low-mid piano register). */
export function tynerFifths(c: Chord, floor = 36): number[] {
  const r = atOrAbove(c.root, floor);
  const fifth = c.quality === 'm7b5' || c.quality === 'o7' ? 6 : 7;
  return [r, r + fifth];
}

/** Robert Glasper / Neo-Soul / Gospel-Jazz close extended voicing with warm 9th/11th rub. */
export function gospelJazzVoicing(c: Chord, centre = 62): number[] {
  const v = rootlessVoicing(c, centre, true, 4);
  const r = atOrAbove(c.root, 43);
  return [r, ...v];
}

/**
 * A 4- or 5-part section voicing harmonising `lead` over chord `c`: the other parts take the next
 * chord tones down (close position), then the second voice from the top drops an octave (drop-2)
 * so the section sounds open, the way swing arrangers wrote for saxes and brass.
 */
export function sectionVoicing(c: Chord, lead: number, parts: number, modern: boolean, drop2 = true): number[] {
  const tones = new Set(chordPcs(c));
  if (modern && c.quality === '7') tones.add(pc(c.root + 2));
  if (modern && (c.quality === '6' || c.quality === 'maj7')) tones.add(pc(c.root + 2));
  const voices = [lead];
  const used = new Set([pc(lead)]);
  let n = lead - 1;
  while (voices.length < parts && n > lead - 24) {
    if (tones.has(pc(n)) && (!used.has(pc(n)) || used.size >= tones.size)) {
      voices.push(n);
      used.add(pc(n));
    }
    n--;
  }
  while (voices.length < parts) voices.push(voices[voices.length - 1] - 12);
  if (drop2 && voices.length >= 4) voices[1] -= 12;
  return voices.sort((a, b) => b - a);
}

// ── The standards: whole choruses on the changes the players actually knew ────────────────────
//
// Chord changes are not protected (only melodies and lyrics are), and jazz has always written
// new tunes on old changes. Each chart below follows the harmonic plan of a well-known song form
// of its era — key-centre moves, bridges, turnarounds — so the band blows over real harmony
// instead of stock four-bar loops. The melodies on top are always written fresh (composer.ts).
// `like` notes the kind of tune for the reader; it's never shown on screen.


export interface StandardChart {
  id: string;
  shape: 'aaba' | 'abac';
  /** Which stops call it. */
  styles: JazzStyleId[];
  ballad?: boolean;
  /** 32 bars, `|` per bar. */
  chart: string;
  like: string;
}

const A = (...bars: string[]) => bars.join(' | ');

export const STANDARDS: StandardChart[] = [
  {
    id: 'circle-of-dominants', shape: 'abac', styles: ['nola', 'kc', 'big-band', 'bebop'],
    like: 'a 1920s dominant-cycle tune (VI7 four bars, II7 four bars, V7, I)',
    chart: A('VI7', 'VI7', 'VI7', 'VI7', 'II7', 'II7', 'II7', 'II7', 'V7', 'V7', 'V7', 'V7', 'I6', 'I6', 'I6', 'I6',
      'VI7', 'VI7', 'VI7', 'VI7', 'II7', 'II7', 'II7', 'II7', 'vi', 'III7', 'vi', 'III7', 'I6', 'VI7', 'II7 V7', 'I6 V7'),
  },
  {
    id: 'major-thirds-down', shape: 'abac', styles: ['big-band', 'broadway', 'cool', 'kc'],
    like: 'an early-30s swing song: I, III7, VI7, ii, with the IV–iv turn near the end',
    chart: A('I6', 'I6', 'III7', 'III7', 'VI7', 'VI7', 'ii7', 'ii7', 'III7', 'III7', 'vi7', 'vi7', 'II7', 'II7', 'ii7', 'V7',
      'I6', 'I6', 'III7', 'III7', 'VI7', 'VI7', 'ii7', 'ii7', 'IV', 'ivm6', 'I6', 'VI7', 'ii7', 'V7', 'I6', 'ii7 V7'),
  },
  {
    id: 'stride-aaba', shape: 'aaba', styles: ['nola', 'classic-blues', 'broadway', 'big-band'],
    like: 'a Harlem stride song: diminished passing chords, IV to minor iv',
    chart: A(
      'I6 #io7', 'ii7 V7', 'I6 I7', 'IV ivm6', 'iii7 VI7', 'ii7 V7', 'I6 VI7', 'ii7 V7',
      'I6 #io7', 'ii7 V7', 'I6 I7', 'IV ivm6', 'iii7 VI7', 'ii7 V7', 'I6', 'I6',
      'vi7', 'II7', 'vi7', 'II7', 'vi7 II7', 'vi7 II7', 'ii7', 'V7',
      'I6 #io7', 'ii7 V7', 'I6 I7', 'IV ivm6', 'iii7 VI7', 'ii7 V7', 'I6', 'I6'),
  },
  {
    id: 'two-five-a', shape: 'aaba', styles: ['kc', 'big-band', 'bebop', 'cool', 'hard-bop'],
    like: 'a 1929 stride-into-swing tune: the A section is ii–V for four bars before the tonic',
    chart: A(
      'ii7 V7', 'ii7 V7', 'ii7 V7', 'ii7 V7', 'I6', 'I6', 'iii7 VI7', 'ii7 V7',
      'ii7 V7', 'ii7 V7', 'ii7 V7', 'ii7 V7', 'I6', 'I6', 'I6', 'I6',
      'I7', 'I7', 'IV6', 'IV6', 'II7', 'II7', 'ii7', 'V7',
      'ii7 V7', 'ii7 V7', 'ii7 V7', 'ii7 V7', 'I6', 'I6', 'I6', 'I6'),
  },
  {
    id: 'flatted-two-train', shape: 'aaba', styles: ['big-band', 'cool', 'kc'],
    like: 'a 1940s band theme: the II7 a whole step up in bar 3, a IV major bridge',
    chart: A(
      'Imaj7', 'Imaj7', 'II7', 'II7', 'ii7', 'V7', 'Imaj7', 'ii7 V7',
      'Imaj7', 'Imaj7', 'II7', 'II7', 'ii7', 'V7', 'Imaj7', 'Imaj7',
      'IVmaj7', 'IVmaj7', 'IVmaj7', 'IVmaj7', 'II7', 'II7', 'ii7', 'V7',
      'Imaj7', 'Imaj7', 'II7', 'II7', 'ii7', 'V7', 'Imaj7', 'ii7 V7'),
  },
  {
    id: 'chained-twofives', shape: 'aaba', styles: ['big-band', 'cool', 'bebop', 'after-hours'],
    like: 'a 1950s ballroom tune built of chained ii–V pairs sliding down by half step',
    chart: A(
      'ii7 V7', 'ii7 V7', 'iii7 VI7', 'iii7 VI7', 'vi7 II7', 'bvi7 bII7', 'I6', 'I6',
      'ii7 V7', 'ii7 V7', 'iii7 VI7', 'iii7 VI7', 'vi7 II7', 'bvi7 bII7', 'I6', 'I6',
      'v7 I7', 'v7 I7', 'IVmaj7', 'IVmaj7', 'vi7 II7', 'vi7 II7', 'ii7', 'V7',
      'ii7 V7', 'ii7 V7', 'iii7 VI7', 'iii7 VI7', 'vi7 II7', 'bvi7 bII7', 'I6', 'ii7 V7'),
  },
  {
    id: 'never-another', shape: 'abac', styles: ['cool', 'bebop', 'broadway', 'after-hours'],
    like: 'a 1940s film-song form: tonic, half-diminished to the relative minor, IV to bVII7',
    chart: A('Imaj7', 'Imaj7', 'viim7b5', 'III7', 'vi7', 'vi7', 'v7', 'I7', 'IVmaj7', 'bVII7', 'Imaj7', 'vi7', 'II7', 'II7', 'ii7', 'V7',
      'Imaj7', 'Imaj7', 'viim7b5', 'III7', 'vi7', 'vi7', 'v7', 'I7', 'IVmaj7', 'bVII7', 'Imaj7', 'vi7', 'iii7 VI7', 'ii7 V7', 'I6', 'ii7 V7'),
  },
  {
    id: 'moon-keys', shape: 'abac', styles: ['bebop', 'big-band', 'cool'],
    like: 'a 1940 key-centre tune: down a whole step every four bars, then home',
    chart: A('Imaj7', 'Imaj7', 'v7', 'I7', 'IVmaj7', 'IVmaj7', 'iv7', 'bVII7', 'bIIImaj7', 'iim7b5 V7', 'Imaj7', 'ii7 V7', 'iii7 VI7', 'ii7 V7', 'Imaj7', 'ii7 V7',
      'Imaj7', 'Imaj7', 'v7', 'I7', 'IVmaj7', 'IVmaj7', 'iv7', 'bVII7', 'bIIImaj7', 'iim7b5 V7', 'iii7 VI7', 'bIIImaj7 bVI7', 'ii7', 'V7', 'I6', 'ii7 V7'),
  },
  {
    id: 'flying-bridge', shape: 'aaba', styles: ['bebop', 'big-band', 'hard-bop'],
    like: 'a fast swing-era AABA with the famous bridge: ii–V–I a half step up, then down by tones',
    chart: A(
      'Imaj7', 'v7 I7', 'IVmaj7', 'bVII7', 'Imaj7', 'VI7', 'ii7 V7', 'Imaj7',
      'Imaj7', 'v7 I7', 'IVmaj7', 'bVII7', 'Imaj7', 'VI7', 'ii7 V7', 'Imaj7',
      'biii7 bVI7', 'bIImaj7', 'bii7 #IV7', 'VIImaj7', 'vii7 III7', 'VImaj7', 'vi7 II7', 'ii7 V7',
      'Imaj7', 'v7 I7', 'IVmaj7', 'bVII7', 'Imaj7', 'VI7', 'ii7 V7', 'Imaj7'),
  },
  {
    id: 'lady-good', shape: 'aaba', styles: ['kc', 'bebop', 'big-band', 'broadway'],
    like: 'a mid-20s show tune: I, IV7, I, VI7, II7, V7 — a favourite jam-session vehicle',
    chart: A(
      'I6', 'IV7', 'I6', 'VI7', 'II7', 'V7', 'I6 VI7', 'ii7 V7',
      'I6', 'IV7', 'I6', 'VI7', 'II7', 'V7', 'I6', 'I6',
      'IV6', 'IV6', 'I6', 'I6', 'II7', 'II7', 'ii7', 'V7',
      'I6', 'IV7', 'I6', 'VI7', 'II7', 'V7', 'I6 VI7', 'ii7 V7'),
  },
  {
    id: 'soul-body', shape: 'aaba', styles: ['cool', 'after-hours', 'big-band'], ballad: true,
    like: 'a 1930 torch ballad: ii–V cells moving through, a bridge a half step up',
    chart: A(
      'ii7 VI7', 'ii7 V7', 'Imaj7 IV7', 'iii7 biiio7', 'ii7 V7', 'Imaj7 IV7', 'iii7 VI7', 'ii7 V7',
      'ii7 VI7', 'ii7 V7', 'Imaj7 IV7', 'iii7 biiio7', 'ii7 V7', 'Imaj7 IV7', 'Imaj7', 'Imaj7',
      '#ii7 #V7', '#Imaj7', '#ii7 #V7', '#Imaj7', 'ii7 V7', 'Imaj7', 'bIII7', 'ii7 V7',
      'ii7 VI7', 'ii7 V7', 'Imaj7 IV7', 'iii7 biiio7', 'ii7 V7', 'Imaj7 IV7', 'Imaj7', 'ii7 V7'),
  },
  {
    id: 'stardust-ballad', shape: 'abac', styles: ['broadway', 'cool', 'after-hours'], ballad: true,
    like: 'a 1929 ballad that opens on IV going to minor iv before reaching home',
    chart: A('IVmaj7', 'iv7 bVII7', 'Imaj7', 'vi7', 'II7', 'II7', 'ii7', 'V7', 'Imaj7', 'iiim7b5 VI7', 'ii7', 'ii7', 'III7', 'III7', 'vi7 II7', 'ii7 V7',
      'IVmaj7', 'iv7 bVII7', 'Imaj7', 'vi7', 'II7', 'II7', 'ii7', 'V7', 'Imaj7', 'iiim7b5 VI7', 'ii7', 'bVII7', 'Imaj7', 'iiim7b5 VI7', 'ii7 V7', 'Imaj7'),
  },
  {
    id: 'falling-leaves', shape: 'abac', styles: ['cool', 'after-hours', 'broadway'], ballad: true,
    like: 'a 1940s French song form: ii–V–I–IV in the major, then ii–V–i in the relative minor',
    chart: A('ii7', 'V7', 'Imaj7', 'IVmaj7', 'viim7b5', 'III7', 'vi7', 'vi7', 'ii7', 'V7', 'Imaj7', 'IVmaj7', 'viim7b5', 'III7', 'vi7', 'vi7',
      'viim7b5', 'III7', 'vi7', 'vi7', 'ii7', 'V7', 'Imaj7', 'Imaj7', 'viim7b5', 'III7', 'vi7 VI7', 'ii7 bII7', 'Imaj7', 'viim7b5 III7', 'vi7', 'ii7 V7'),
  },
  {
    id: 'rhythm-bird', shape: 'aaba', styles: ['bebop'],
    like: 'bebop rhythm changes with the passing iii–VI and a IV–#iv° turn',
    chart: A(
      'I6 vi7', 'ii7 V7', 'iii7 VI7', 'ii7 V7', 'v7 I7', 'IV7 #ivo7', 'iii7 VI7', 'ii7 V7',
      'I6 vi7', 'ii7 V7', 'iii7 VI7', 'ii7 V7', 'v7 I7', 'IV7 #ivo7', 'ii7 V7', 'I6',
      'vii7 III7', 'vii7 III7', 'iii7 VI7', 'iii7 VI7', 'vi7 II7', 'vi7 II7', 'ii7', 'V7',
      'I6 vi7', 'ii7 V7', 'iii7 VI7', 'ii7 V7', 'v7 I7', 'IV7 #ivo7', 'ii7 V7', 'I6'),
  },
];

/** The bebop "Bird blues": descending ii–V pairs through the first eight bars. */
export const BLUES_BIRD = 'Imaj7 | viim7b5 III7 | vi7 II7 | v7 I7 | IV7 | iv7 bVII7 | iii7 VI7 | biii7 bVI7 | ii7 | V7 | I6 VI7 | ii7 V7';

/** Tags: a turnaround the band repeats before the last chord ("three times and out"). */
export const TAGS = ['iii7 VI7 | ii7 V7', 'I6 bIII7 | bVI7 bII7', 'iii7 biii7 | ii7 bII7'];

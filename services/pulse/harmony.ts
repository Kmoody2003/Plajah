// Pulse 8.3 — Harmony, Chora Chord/Progression Library Bridge & Camelot Harmonic Wheel.
//
// Connects Pulse directly to Plajah's existing music-theory and progression repositories:
//   • services/melos/theory.ts          (60+ chord qualities, 90+ scales, 32 PROGRESSIONS, buildChord)
//   • services/melos/progressionRepo.ts (tagged progression catalogue & realiseById)
//   • services/melos/direct/styleKnowledge.ts (27 Electronic StylePacks with Roman numeral charts)
//   • services/melos/beats/council/rulesArranger.ts (smooth voice-leading `voiceChord`)
//
// Pure TypeScript — zero audio/DOM dependencies, fully deterministic and unit-tested.

import {
  CHORDS,
  PROGRESSIONS,
  buildChord,
  chordById,
  diatonicDegrees,
  pcName,
  realiseProgression,
  scaleById,
  scalePitchClasses,
  snapToScale,
} from '../melos/theory';
import { getProgression, progressionsByGenre } from '../melos/progressionRepo';
import { STYLE_PACKS } from '../melos/direct/styleKnowledge';
import { voiceChord } from '../melos/beats/council/rulesArranger';

export interface ResolvedChord {
  /** Root pitch class 0..11 (0 = C). */
  rootPc: number;
  /** Optional slash bass pitch class (defaults to rootPc). */
  bassPc: number;
  /** Chord quality id in `services/melos/theory.ts` CHORDS (e.g. 'min9', 'maj7', 'sus2'). */
  chordId: string;
  /** Pitch classes in the chord, root first. */
  pcs: number[];
  /** Human-readable symbol, e.g. "Fm9", "Dbmaj7". */
  symbol: string;
  /** Roman numeral tag for telemetry / Chora export, e.g. "i9", "bVImaj7". */
  roman: string;
  /** Harmonic tension 0..1 (0 = stable tonic, 0.5 = subdominant, 0.9 = dominant/altered). */
  tension: number;
}

export interface PulseProgression {
  id: string;
  name: string;
  source: 'chora-direct' | 'chora-repo' | 'pulse-club';
  romanDisplay: string;
  /** One chord per bar (typically 4 or 8 bars). */
  chords: ResolvedChord[];
}

// ── Camelot Harmonic Wheel ───────────────────────────────────────────────────
// Standard DJ harmonic mixing map: 1A..12A (minor), 1B..12B (major).
// Compatible mixes: same key, ±1 on the wheel, or relative major/minor (A ↔ B same number).

const MINOR_CAMELOT: Record<number, number> = {
  8: 1,  // Abm / G#m -> 1A
  3: 2,  // Ebm / D#m -> 2A
  10: 3, // Bbm -> 3A
  5: 4,  // Fm -> 4A
  0: 5,  // Cm -> 5A
  7: 6,  // Gm -> 6A
  2: 7,  // Dm -> 7A
  9: 8,  // Am -> 8A
  4: 9,  // Em -> 9A
  11: 10,// Bm -> 10A
  6: 11, // F#m -> 11A
  1: 12, // C#m / Dbm -> 12A
};

const MAJOR_CAMELOT: Record<number, number> = {
  11: 1, // B -> 1B
  6: 2,  // F# -> 2B
  1: 3,  // Db -> 3B
  8: 4,  // Ab -> 4B
  3: 5,  // Eb -> 5B
  10: 6, // Bb -> 6B
  5: 7,  // F -> 7B
  0: 8,  // C -> 8B
  7: 9,  // G -> 9B
  2: 10, // D -> 10B
  9: 11, // A -> 11B
  4: 12, // E -> 12B
};

export interface CamelotKey {
  num: number;          // 1..12
  letter: 'A' | 'B';    // A = minorish, B = majorish
  code: string;         // e.g. '8A'
  tonicPc: number;      // 0..11
  mode: 'major' | 'minor';
}

export function toCamelot(tonicPc: number, scaleId: string): CamelotKey {
  const pc = ((tonicPc % 12) + 12) % 12;
  const def = scaleById(scaleId);
  const isMinor = def.intervals.includes(3) && !def.intervals.includes(4);
  const mode: 'major' | 'minor' = isMinor ? 'minor' : 'major';
  const num = isMinor ? MINOR_CAMELOT[pc] : MAJOR_CAMELOT[pc];
  const letter: 'A' | 'B' = isMinor ? 'A' : 'B';
  return { num, letter, code: `${num}${letter}`, tonicPc: pc, mode };
}

/** Distance on the 12-hour Camelot wheel (0..6). */
export function camelotWheelDelta(a: number, b: number): number {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d);
}

/**
 * Harmonic DJ compatibility score (0..1):
 *   1.00 = exact same key or relative major/minor (e.g. 8A ↔ 8B)
 *   0.92 = adjacent wheel step (±1 same letter: smooth mix)
 *   0.75 = energy-lift modulation (+2 same letter, classic club energy jump)
 *   0.65 = adjacent + relative swap (±1 + letter flip)
 *   0.15 = clashing (drums-only overlap / dropSwap recommended)
 */
export function camelotCompatibility(a: CamelotKey, b: CamelotKey): number {
  const d = camelotWheelDelta(a.num, b.num);
  if (d === 0) return 1.0;
  if (d === 1 && a.letter === b.letter) return 0.92;
  if (d === 2 && a.letter === b.letter) return 0.75;
  if (d === 1 && a.letter !== b.letter) return 0.65;
  return 0.15;
}

/** Pick all pitch classes compatible on the Camelot wheel with `from`. */
export function camelotNeighbors(from: CamelotKey): Array<{ tonicPc: number; mode: 'major' | 'minor'; code: string }> {
  const out: Array<{ tonicPc: number; mode: 'major' | 'minor'; code: string }> = [];
  const nums = [from.num, ((from.num) % 12) + 1, ((from.num + 10) % 12) + 1];
  const revMinor = Object.fromEntries(Object.entries(MINOR_CAMELOT).map(([pc, n]) => [n, Number(pc)]));
  const revMajor = Object.fromEntries(Object.entries(MAJOR_CAMELOT).map(([pc, n]) => [n, Number(pc)]));
  for (const n of nums) {
    out.push({ tonicPc: revMinor[n], mode: 'minor', code: `${n}A` });
    out.push({ tonicPc: revMajor[n], mode: 'major', code: `${n}B` });
  }
  return out;
}

// ── Roman Numeral Parser (reads Chora Direct StylePack charts verbatim) ──────
// Chora Direct spells Roman numerals against the major-scale degree table:
//   I=0, II=2, III=4, IV=5, V=7, VI=9, VII=11, with optional leading `b` or `#`.

const ROMAN_SEMITONES: Record<string, number> = {
  I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11,
};

function tensionForSemitone(semi: number, chordId: string): number {
  if (semi === 0) return 0.12;
  if (semi === 7 || semi === 11 || chordId.includes('dom') || chordId === 'dim' || chordId === 'hdim7') return 0.88;
  if (semi === 1 || semi === 6) return 0.82; // Phrygian bII or tritone
  if (semi === 5 || semi === 2) return 0.50;
  if (semi === 8 || semi === 10) return 0.62;
  return 0.35;
}

/** Written chord suffixes that name one exact quality in the theory library, whatever the colour.
 *  Covers jazz (6/9, altered dominants, minor-major), soul (7sus4, 9sus4, 13sus4), pop/anime
 *  (add11, maj7♯11, sus2/4), rock (power chords) and dark/seductive colours (♭9, ♭13, m♭6). */
const EXACT_SUFFIX: Record<string, { upper: string; lower: string }> = {
  '5': { upper: 'pow', lower: 'pow' },
  '6/9': { upper: 'maj69', lower: 'min69' },
  '69': { upper: 'maj69', lower: 'min69' },
  'm6/9': { upper: 'min69', lower: 'min69' },
  '7sus4': { upper: '7sus4', lower: '7sus4' },
  '7sus2': { upper: '7sus2', lower: '7sus2' },
  '9sus4': { upper: '9sus4', lower: '9sus4' },
  '9sus': { upper: '9sus4', lower: '9sus4' },
  '13sus4': { upper: '13sus4', lower: '13sus4' },
  'sus2/4': { upper: 'sus24', lower: 'sus24' },
  'maj7sus4': { upper: 'maj7sus4', lower: 'maj7sus4' },
  'add11': { upper: 'add11', lower: 'madd11' },
  'add#11': { upper: 'adds11', lower: 'adds11' },
  'add13': { upper: 'add13', lower: 'add13' },
  'maj7#11': { upper: 'maj7s11', lower: 'maj7s11' },
  'mM7': { upper: 'minmaj7', lower: 'minmaj7' },
  'm(maj7)': { upper: 'minmaj7', lower: 'minmaj7' },
  'mM9': { upper: 'minmaj9', lower: 'minmaj9' },
  'ø9': { upper: 'hdim9', lower: 'hdim9' },
  'm9b5': { upper: 'hdim9', lower: 'hdim9' },
  '+7': { upper: 'aug7', lower: 'aug7' },
  'aug7': { upper: 'aug7', lower: 'aug7' },
  '+maj7': { upper: 'augmaj7', lower: 'augmaj7' },
  '7b5': { upper: '7b5', lower: '7b5' },
  '7b9': { upper: '7b9', lower: '7b9' },
  '7#9': { upper: '7s9', lower: '7s9' },
  '7#11': { upper: '7s11', lower: '7s11' },
  '7b13': { upper: '7b13', lower: '7b13' },
  '7alt': { upper: '7s5s9', lower: '7s5s9' },
  '7#5#9': { upper: '7s5s9', lower: '7s5s9' },
  '7b5b9': { upper: '7b5b9', lower: '7b5b9' },
  '7#5b9': { upper: '7s5b9', lower: '7s5b9' },
  'b5': { upper: 'b5', lower: 'b5' },
  'dimM7': { upper: 'dimmaj7', lower: 'dimmaj7' },
};

function suffixToChordId(isLower: boolean, suffix: string, colour: 0 | 1 | 2 | 3): string {
  const s = suffix.trim();
  const exact = EXACT_SUFFIX[s.replace(/♯/g, '#').replace(/♭/g, 'b')];
  if (exact) return isLower ? exact.lower : exact.upper;
  if (s === 'maj9' || s === 'M9') return 'maj9';
  if (s === 'maj7' || s === 'M7') return colour >= 3 ? 'maj9' : 'maj7';
  if (s === 'maj11') return 'maj11';
  if (s === 'maj13') return 'maj13';
  if (s === 'sus2') return 'sus2';
  if (s === 'sus4' || s === 'sus') return 'sus4';
  if (s === 'add9') return isLower ? 'madd9' : 'add9';
  if (s === 'dim7' || s === '°7') return 'dim7';
  if (s === 'dim' || s === '°') return 'dim';
  if (s === 'ø7' || s === 'm7b5') return 'hdim7';
  if (s === 'aug' || s === '+') return 'aug';
  if (s === '13') return isLower ? 'min13' : 'dom13';
  if (s === '11') return isLower ? 'min11' : 'dom11';
  if (s === '9') return isLower ? 'min9' : 'dom9';
  if (s === '7') return isLower ? (colour >= 3 ? 'min9' : 'min7') : 'dom7';
  if (s === '6') return isLower ? 'min6' : 'maj6';
  // Plain triad — lift into tasteful club extensions when colour >= 2
  if (isLower) {
    if (colour >= 3) return 'min9';
    if (colour >= 2) return 'min7';
    if (colour === 1) return 'madd9';
    return 'min';
  }
  if (colour >= 3) return 'maj9';
  if (colour >= 2) return 'maj7';
  if (colour === 1) return 'add9';
  return 'maj';
}

/** Parse one Chora Direct Roman token (e.g. "bVImaj7", "iv9", "i", "V13", "bII") into a ResolvedChord. */
export function parseRomanToken(token: string, keyPc: number, colour: 0 | 1 | 2 | 3 = 1): ResolvedChord | null {
  // Slash chords: "IV/V", "i/bVII", "I/iii". The part after the last "/" that reads as a numeral is the
  // bass; "6/9" and "sus2/4" are qualities, not slashes.
  let body = token.trim();
  let bassRel: number | null = null;
  const slash = body.match(/^(.*\S)\/([b#♭♯]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)$/);
  if (slash) {
    const shiftB = slash[2] === 'b' || slash[2] === '♭' ? -1 : slash[2] === '#' || slash[2] === '♯' ? 1 : 0;
    bassRel = ((ROMAN_SEMITONES[slash[3].toUpperCase()] + shiftB) % 12 + 12) % 12;
    body = slash[1];
  }
  const m = body.match(/^([b#♭♯]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(.*)$/);
  if (!m) return null;
  const acc = m[1];
  const numeral = m[2];
  const suffix = m[3] ?? '';
  const isLower = numeral === numeral.toLowerCase();
  const baseSemi = ROMAN_SEMITONES[numeral.toUpperCase()];
  if (baseSemi === undefined) return null;
  const shift = acc === 'b' || acc === '♭' ? -1 : acc === '#' || acc === '♯' ? 1 : 0;
  const relSemi = ((baseSemi + shift) % 12 + 12) % 12;
  const rootPc = (keyPc + relSemi) % 12;
  const chordId = suffixToChordId(isLower, suffix, colour);
  const def = chordById(chordId);
  const pcs = [...new Set(def.intervals.map((iv) => (rootPc + iv) % 12))];
  const bassPc = bassRel === null ? rootPc : (keyPc + bassRel) % 12;
  return {
    rootPc,
    bassPc,
    chordId,
    pcs,
    symbol: `${pcName(rootPc)}${def.symbol}${bassPc !== rootPc ? `/${pcName(bassPc)}` : ''}`,
    roman: token.trim(),
    tension: tensionForSemitone(relSemi, chordId),
  };
}

/** Parse a bar-delimited Chora Direct progression string (`"i9 | bVImaj7 | bIIImaj7 | bVII"`). */
export function parseDirectProgression(
  chart: string,
  keyPc: number,
  colour: 0 | 1 | 2 | 3 = 2,
  id = 'direct',
  name = 'Direct Chart',
): PulseProgression | null {
  const bars = chart.split('|').map((s) => s.trim()).filter(Boolean);
  if (!bars.length) return null;
  const chords: ResolvedChord[] = [];
  for (const bar of bars) {
    // If a bar has two chords, take the primary chord on beat 1 (bar-level anchor)
    const primary = bar.split(/\s+/)[0];
    const parsed = parseRomanToken(primary, keyPc, colour);
    if (!parsed) return null;
    chords.push(parsed);
  }
  return {
    id,
    name,
    source: 'chora-direct',
    romanDisplay: bars.join(' – '),
    chords,
  };
}

/** Realise a progression from `services/melos/progressionRepo.ts` + `theory.ts` with rich club colour. */
export function realiseRepoProgression(
  progId: string,
  keyPc: number,
  colour: 0 | 1 | 2 | 3 = 2,
): PulseProgression | null {
  const prog = getProgression(progId);
  if (!prog) return null;
  const degrees = realiseProgression(prog, keyPc, colour >= 1);
  const chords: ResolvedChord[] = degrees.map((d) => {
    let chordId = d.chordId;
    // Upgrade basic triads/7ths to lush 9ths/add9s when the style asks for rich harmonic colour
    if (colour >= 3) {
      if (chordId === 'min7' || chordId === 'min') chordId = 'min9';
      else if (chordId === 'maj7' || chordId === 'maj') chordId = 'maj9';
      else if (chordId === 'dom7') chordId = 'dom9';
    } else if (colour === 2) {
      if (chordId === 'min') chordId = 'min7';
      else if (chordId === 'maj') chordId = 'maj7';
    } else if (colour === 1) {
      if (chordId === 'min') chordId = 'madd9';
      else if (chordId === 'maj') chordId = 'add9';
    }
    const def = chordById(chordId);
    const pcs = [...new Set(def.intervals.map((iv) => (d.rootPc + iv) % 12))];
    const relSemi = ((d.rootPc - keyPc) % 12 + 12) % 12;
    return {
      rootPc: d.rootPc,
      bassPc: d.rootPc,
      chordId,
      pcs,
      symbol: `${pcName(d.rootPc)}${def.symbol}`,
      roman: d.roman,
      tension: tensionForSemitone(relSemi, chordId),
    };
  });
  return {
    id: prog.id,
    name: prog.name,
    source: 'chora-repo',
    romanDisplay: degrees.map((d) => d.roman).join(' – '),
    chords,
  };
}

/**
 * Assemble the complete progression pool for a Pulse style by merging:
 *   1. All Roman-numeral progressions from the matching Chora Direct `StylePack`
 *   2. Curated progressions from Plajah's `progressionRepo.ts` / `theory.ts`
 *   3. Optional style-specific club/festival harmonic progressions
 */
export function buildStyleProgressionPool(opts: {
  stylePackId?: string;
  repoIds: string[];
  extraCharts?: Array<{ name: string; chart: string }>;
  keyPc: number;
  colour: 0 | 1 | 2 | 3;
}): PulseProgression[] {
  const pool: PulseProgression[] = [];
  const seen = new Set<string>();

  const pushUnique = (p: PulseProgression | null) => {
    if (!p || !p.chords.length) return;
    const sig = p.chords.map((c) => `${c.rootPc}:${c.chordId}`).join('|');
    if (seen.has(sig)) return;
    seen.add(sig);
    pool.push(p);
  };

  if (opts.stylePackId) {
    const pack = STYLE_PACKS.find((sp) => sp.id === opts.stylePackId);
    if (pack) {
      pack.progressions.forEach((chart, idx) => {
        pushUnique(
          parseDirectProgression(
            chart,
            opts.keyPc,
            opts.colour,
            `${pack.id}-p${idx}`,
            `${pack.label} #${idx + 1}`,
          ),
        );
      });
    }
  }

  for (const repoId of opts.repoIds) {
    pushUnique(realiseRepoProgression(repoId, opts.keyPc, opts.colour));
  }

  for (const extra of opts.extraCharts ?? []) {
    const p = parseDirectProgression(extra.chart, opts.keyPc, opts.colour, `club-${extra.name}`, extra.name);
    if (p) pushUnique({ ...p, source: 'pulse-club' });
  }

  // Guaranteed fallback from Chora's electronic progression repo
  if (!pool.length) {
    for (const p of progressionsByGenre('electronic')) {
      pushUnique(realiseRepoProgression(p.id, opts.keyPc, opts.colour));
    }
  }
  return pool;
}

// ── Smooth Voice-Leading, Jazz Rootless, Quartal & Gospel Voicings ───────────

export type ClubVoicingStyle =
  | 'smooth'
  | 'spread'
  | 'rootless-A'
  | 'rootless-B'
  | 'quartal'
  | 'gospel-drop2';

/**
 * Voice a chord smoothly from `prev` using Chora's `voiceChord` (minimal voice movement),
 * or an idiomatic jazz/gospel/modal voicing:
 *   • `rootless-A`   — Bill Evans Type A (3rd on bottom: 3-5-7-9, roots left to bass)
 *   • `rootless-B`   — Bill Evans Type B (7th on bottom: 7-9-3-5)
 *   • `quartal`      — McCoy Tyner / "So What" stacked 4ths + major 3rd on top
 *   • `gospel-drop2` — open church Drop-2 (bass/10th bottom + close upper-structure triad)
 */
export function voiceSmoothClubChord(
  chord: ResolvedChord,
  centerMidi: number,
  prev: number[] | undefined,
  opts: { voices?: number; spread?: boolean; addOctaveTop?: boolean; voicingStyle?: ClubVoicingStyle } = {},
): number[] {
  const style: ClubVoicingStyle = opts.voicingStyle ?? (opts.spread ? 'spread' : 'smooth');
  const voices = Math.min(opts.voices ?? 4, Math.max(3, chord.pcs.length));
  const rootNear = (target: number) => {
    const base = Math.round((target - 6) / 12) * 12 + chord.rootPc;
    return base < target - 8 ? base + 12 : base > target + 6 ? base - 12 : base;
  };
  const isMinor = chord.pcs.includes((chord.rootPc + 3) % 12) && !chord.pcs.includes((chord.rootPc + 4) % 12);
  const thirdSemi = isMinor ? 3 : 4;
  const fifthSemi = chord.pcs.includes((chord.rootPc + 6) % 12) ? 6 : chord.pcs.includes((chord.rootPc + 8) % 12) ? 8 : 7;
  const seventhSemi = chord.pcs.includes((chord.rootPc + 11) % 12) ? 11 : chord.pcs.includes((chord.rootPc + 10) % 12) ? 10 : chord.pcs.includes((chord.rootPc + 9) % 12) ? 9 : 10;
  const ninthSemi = chord.pcs.includes((chord.rootPc + 1) % 12) ? 1 : chord.pcs.includes((chord.rootPc + 3) % 12) && !isMinor ? 3 : 2;

  if (style === 'rootless-A' || style === 'rootless-B') {
    // Anchor near centerMidi, keeping voice leading close to previous top note when present.
    const anchor = prev?.length ? Math.round((prev[0] + prev[prev.length - 1]) / 2) : centerMidi;
    const r0 = rootNear(anchor - 4);
    const raw = style === 'rootless-A'
      ? [r0 + thirdSemi, r0 + fifthSemi, r0 + seventhSemi, r0 + 12 + ninthSemi]
      : [r0 + seventhSemi - 12, r0 + ninthSemi, r0 + thirdSemi, r0 + fifthSemi];
    // Shift entire block by octave so its median sits close to anchor.
    let v = raw.map((m) => m);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    while (avg(v) < anchor - 6) v = v.map((m) => m + 12);
    while (avg(v) > anchor + 6) v = v.map((m) => m - 12);
    const out = v.slice(0, Math.max(3, voices)).sort((a, b) => a - b);
    if (opts.addOctaveTop && out.length >= 2) out.push(out[0] + 12);
    return [...new Set(out)].sort((a, b) => a - b);
  }

  if (style === 'quartal') {
    // Stacked perfect 4ths + major 3rd on top ("So What" voicing: 0, 5, 10, 15, 19 on minor; 0, 4, 9, 14, 19 on major).
    const r0 = rootNear(centerMidi - 8);
    const offsets = isMinor ? [0, 5, 10, 15, 19] : [0, 4, 9, 14, 19];
    const out = offsets.slice(0, Math.max(4, voices)).map((o) => r0 + o);
    return [...new Set(out)].sort((a, b) => a - b);
  }

  if (style === 'gospel-drop2') {
    // Open church Drop-2: bass/root + 7th/3rd shell low, close upper-structure triad (3rd/5th/9th or 13th) soaring above.
    const r0 = rootNear(centerMidi - 10);
    const bassM = placePcInRange(chord.bassPc, Math.max(40, r0 - 4), Math.min(56, r0 + 8));
    const upper = [
      bassM + ((chord.rootPc + thirdSemi - (bassM % 12) + 12) % 12) + 12,
      bassM + ((chord.rootPc + fifthSemi - (bassM % 12) + 12) % 12) + 12,
      bassM + ((chord.rootPc + seventhSemi - (bassM % 12) + 12) % 12) + 12,
      bassM + ((chord.rootPc + ninthSemi - (bassM % 12) + 12) % 12) + 24,
    ].map((m) => (m > centerMidi + 16 ? m - 12 : m < centerMidi - 4 ? m + 12 : m));
    const merged = [...new Set([bassM, ...upper])].sort((a, b) => a - b);
    return merged.slice(0, Math.max(4, voices + 1));
  }

  if (style === 'spread') {
    const rootMidi = Math.round((centerMidi - 6) / 12) * 12 + chord.rootPc;
    const base = buildChord(rootMidi, chord.chordId, 0, true);
    const trimmed = base.slice(0, voices + 1);
    if (opts.addOctaveTop && trimmed.length >= 2) {
      trimmed.push(trimmed[0] + 12);
    }
    return [...new Set(trimmed)].sort((a, b) => a - b);
  }
  const v = voiceChord(chord.pcs, centerMidi, prev, voices);
  if (opts.addOctaveTop && v.length >= 2) {
    return [...v, v[0] + 12].sort((a, b) => a - b);
  }
  return v;
}

/**
 * Gospel & Jazz passing chord between `cur` and `next`:
 *   • Whole-step rise (e.g. I → ii, IV → V, bVI → bVII): chromatic passing diminished 7th (#i°7 / #iv°7 = rootless V7b9/next)
 *   • Half-step drop or dominant approach: tritone substitution (bII13 → target)
 *   • Otherwise: Gospel 5 chord (IVmaj7/5 = 13sus4 over the dominant of `next`, i.e. smooth warm church pull!)
 */
export function gospelPassingChord(cur: ResolvedChord, next: ResolvedChord, keyPc: number): ResolvedChord {
  const step = ((next.rootPc - cur.rootPc) % 12 + 12) % 12;
  if (step === 2 || step === 1) {
    // Chromatic rising passing diminished 7th one semitone below `next` (e.g. F → F#°7 → G or C/G)
    const dimRoot = (next.rootPc + 11) % 12;
    const pcs = [0, 3, 6, 9].map((iv) => (dimRoot + iv) % 12);
    return {
      rootPc: dimRoot,
      bassPc: dimRoot,
      chordId: 'dim7',
      pcs,
      symbol: `${pcName(dimRoot)}dim7`,
      roman: `${pcName(dimRoot)}°7`,
      tension: 0.9,
    };
  }
  if (step === 10 || step === 11 || step === 5) {
    // Tritone substitution: dominant 9 one semitone above `next` (smooth chromatic descending bass!)
    const subRoot = (next.rootPc + 1) % 12;
    const pcs = [0, 4, 7, 10, 2].map((iv) => (subRoot + iv) % 12);
    return {
      rootPc: subRoot,
      bassPc: subRoot,
      chordId: 'dom9',
      pcs,
      symbol: `${pcName(subRoot)}9`,
      roman: `subV9`,
      tension: 0.88,
    };
  }
  // Gospel 5 chord (13sus4 = IVmaj7 over V of `next`)
  const domRoot = (next.rootPc + 7) % 12;
  const pcs = [0, 5, 7, 10, 2, 9].map((iv) => (domRoot + iv) % 12);
  void keyPc;
  return {
    rootPc: domRoot,
    bassPc: domRoot,
    chordId: '13sus4',
    pcs,
    symbol: `${pcName(domRoot)}13sus4`,
    roman: `V13sus`,
    tension: 0.82,
  };
}

/**
 * 3-part SAT Gospel close-harmony choir voicing (Soprano, Alto, Tenor) stacked in upper-structure
 * close position (roots belong to bass/B3 pedals, so the choir rings on 3rd/5th/7th/9th!).
 */
export function voiceGospelChoirSAT(chord: ResolvedChord, centerMidi = 69, prevTop?: number): number[] {
  const hasMin3 = chord.pcs.includes((chord.rootPc + 3) % 12);
  const hasMaj3 = chord.pcs.includes((chord.rootPc + 4) % 12);
  const hasMaj7 = chord.pcs.includes((chord.rootPc + 11) % 12);
  const hasMin7 = chord.pcs.includes((chord.rootPc + 10) % 12);
  // Kirk Franklin / Richard Smallwood SAT close-position upper-structure triads (span 7..9 st!):
  //   • minor7/9  -> relative major triad (b3, 5, b7), e.g. F-A-C over Dm9
  //   • maj7/maj9 -> iii minor triad (3, 5, 7), e.g. E-G-B over Cmaj9
  //   • dom7/dom9 -> v minor triad (5, b7, 9), e.g. G-Bb-D over C9
  //   • plain triad -> (1, 3, 5) close triad
  const rawPcs = hasMin3 && !hasMaj3
    ? [(chord.rootPc + 3) % 12, (chord.rootPc + 7) % 12, (chord.rootPc + 10) % 12]
    : hasMaj7
      ? [(chord.rootPc + 4) % 12, (chord.rootPc + 7) % 12, (chord.rootPc + 11) % 12]
      : hasMin7
        ? [(chord.rootPc + 7) % 12, (chord.rootPc + 10) % 12, (chord.rootPc + 2) % 12]
        : [chord.rootPc, (chord.rootPc + (hasMin3 ? 3 : 4)) % 12, (chord.rootPc + 7) % 12];
  // Build all 3 close inversions near centerMidi and pick the one whose soprano stays smoothest.
  const targetTop = prevTop ?? centerMidi + 4;
  let best: number[] = [];
  let bestDist = Infinity;
  for (let inv = 0; inv < 3; inv++) {
    const ordered = [rawPcs[inv], rawPcs[(inv + 1) % 3], rawPcs[(inv + 2) % 3]];
    const first = placePcInRange(ordered[0], centerMidi - 7, centerMidi + 4);
    const notes = [first];
    for (let i = 1; i < 3; i++) {
      let m = notes[i - 1] + (((ordered[i] - (notes[i - 1] % 12)) + 12) % 12);
      if (m === notes[i - 1]) m += 12;
      notes.push(m);
    }
    const d = Math.abs(notes[2] - targetTop);
    if (d < bestDist) { bestDist = d; best = notes; }
  }
  return best;
}

/** Blue-3rd grace note MIDI (1 semitone below major 3rd) for authentic Gospel/Soul piano flicks. */
export function gospelBlueGrace(chord: ResolvedChord, voicing: number[]): number | null {
  const maj3Pc = (chord.rootPc + 4) % 12;
  if (!chord.pcs.includes(maj3Pc)) return null;
  const hit = voicing.find((m) => ((m % 12) + 12) % 12 === maj3Pc && m >= 58);
  return hit !== undefined ? hit - 1 : null;
}

/**
 * Modal interchange lift: borrow a dramatic parallel/bVI/bVII/sus4 colour chord for a
 * Listener-Unique section or Drop 2 turnaround, keeping smooth voice leading.
 */
export function createUniqueMomentProgression(
  base: PulseProgression,
  keyPc: number,
  variantSeed: number,
): PulseProgression {
  const templates = [
    { name: 'Private Lift (bVI–bVII–i9–iv9)', chart: 'bVImaj9 | bVII9 | i9 | iv9' },
    { name: 'Lydian Mirror (bVImaj7–bIIImaj9–iv9–v7)', chart: 'bVImaj7 | bIIImaj9 | iv9 | v7' },
    { name: 'Velvet Turnaround (iv9–bVII13–bIIImaj9–bVImaj7)', chart: 'iv9 | bVII13 | bIIImaj9 | bVImaj7' },
    { name: 'Suspended Horizon (i9–sus4–bVImaj9–bVII)', chart: 'i9 | isus4 | bVImaj9 | bVII' },
  ];
  const pick = templates[Math.abs(variantSeed) % templates.length];
  const parsed = parseDirectProgression(pick.chart, keyPc, 3, `unique-${variantSeed >>> 0}`, pick.name);
  return parsed ? { ...parsed, source: 'pulse-club' } : base;
}

/** Nearest MIDI note of pitch class `pc` within `[lo, hi]`. */
export function placePcInRange(pc: number, lo: number, hi: number): number {
  const target = ((pc % 12) + 12) % 12;
  let n = lo + (((target - lo) % 12) + 12) % 12;
  if (n > hi) n -= 12;
  return Math.max(lo - 12, Math.min(hi + 12, n));
}

export { CHORDS, PROGRESSIONS, diatonicDegrees, pcName, scalePitchClasses, snapToScale };

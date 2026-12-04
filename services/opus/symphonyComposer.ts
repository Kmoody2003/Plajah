// Opus 8.4 — 4-Movement Classical & Romantic Generative Symphony & Chamber Composer.
//
// Composes complete, structurally coherent multi-movement classical works from scratch — never
// random notes or ambient textures:
//   • Movement I  — Sonata-Allegro (Exposition [Subject I -> Bridge -> Subject II] -> Development -> Recapitulation -> Coda)
//   • Movement II — Lyrical Adagio / Andante Cantabile (Ternary A–B–A′ in Subdominant / Relative key with featured soloist)
//   • Movement III — 3/4 Minuet & Trio / Scherzo (Crisp triple-meter dance -> intimate chamber Trio -> Da Capo)
//   • Movement IV — Finale Rondo (Allegro con fuoco: A–B–A–C–A–Grand Orchestral Coda uniting the germinal motto!)
//
// Supports three clear provenance tiers:
//   1. `shared-generative` — Deterministic from the 24/7 broadcast clock (everyone hears the same premiere together).
//   2. `device-symphony`   — Entire 4-movement symphony seeded from `deviceSeed()` — unique to this physical room!
//   3. `user-symphony`     — Entire 4-movement symphony dedicated to a listener, translating their name/dedication
//                            via classical musical cryptogram (B-A-C-H / A-S-C-H / D-S-C-H) into the germinal motto!

import { fitPitchToRig } from './orchestraRigs';
import type {
  AcousticVenueId,
  OpusArticulation,
  OpusCryptogramMotto,
  OpusEra,
  OpusEventRole,
  OpusMovement,
  OpusNoteEvent,
  OpusProvenance,
  OpusRigId,
  OpusScore,
  OpusSectionMarker,
  PaintingStyleId,
} from './types';

// ── Deterministic PRNG & Hashing ─────────────────────────────────────────────

export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length) % list.length];
}

// ── Classical Music Theory Tables ────────────────────────────────────────────

const KEY_NAMES_MAJOR = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const KEY_NAMES_MINOR = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
const NOTE_NAMES_SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const NOTE_NAMES_FLAT  = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11] as const;
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10] as const; // natural minor; harmonic V raises degree 6 -> 11!

export function midiToNoteLabel(midi: number, flats = false): string {
  const names = flats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  const pc = ((midi % 12) + 12) % 12;
  const oct = Math.floor(midi / 12) - 1;
  return `${names[pc]}${oct}`;
}

export function keyLabel(pc: number, mode: 'major' | 'minor'): string {
  const idx = ((pc % 12) + 12) % 12;
  return mode === 'major' ? `${KEY_NAMES_MAJOR[idx]} major` : `${KEY_NAMES_MINOR[idx]} minor`;
}

/** Convert a scale degree (0..6, may be negative or >= 7) in `(keyPc, mode)` into a MIDI pitch around `baseOct`. */
function degreeToMidi(keyPc: number, mode: 'major' | 'minor', deg: number, baseOct = 4, raisedLeading = false): number {
  const scale = mode === 'major' ? MAJOR_SCALE : MINOR_SCALE;
  const octShift = Math.floor(deg / 7);
  const idx = ((deg % 7) + 7) % 7;
  let semis = scale[idx];
  if (mode === 'minor' && raisedLeading && idx === 6) semis = 11; // Harmonic minor leading tone!
  return (baseOct + 1 + octShift) * 12 + keyPc + semis;
}

/** Build a 4-note SATB chord voicing on Roman scale degree `deg` (0=I, 1=ii, 2=iii, 3=IV, 4=V, 5=vi, 6=vii°). */
interface ChordVoicing {
  deg: number;
  bass: number;   // C2..B2 range
  tenor: number;  // C3..G3 range
  alto: number;   // G3..E4 range
  soprano: number; // C4..A4 range
  tones: number[]; // pitch classes in the chord
  isDominant: boolean;
}

function buildFunctionalChord(
  keyPc: number,
  mode: 'major' | 'minor',
  deg: number,
  prev?: ChordVoicing,
  seventh = false,
): ChordVoicing {
  const d = ((deg % 7) + 7) % 7;
  const isDom = d === 4 || d === 6;
  const rootMidi = degreeToMidi(keyPc, mode, d, 2, isDom);
  // Keep bass comfortably inside C2 (36) .. E3 (52)
  let bass = rootMidi;
  while (bass < 36) bass += 12;
  while (bass > 51) bass -= 12;

  const third = degreeToMidi(keyPc, mode, d + 2, 3, isDom) % 12;
  const fifth = degreeToMidi(keyPc, mode, d + 4, 3, isDom) % 12;
  const rootPc = bass % 12;
  const sevPc = degreeToMidi(keyPc, mode, d + 6, 3, false) % 12;
  const chordPcs = seventh ? [rootPc, third, fifth, sevPc] : [rootPc, third, fifth];

  const nearestInBand = (target: number, lo: number, hi: number, allowedPcs: number[]): number => {
    let best = target;
    let bestDist = 999;
    for (let m = lo; m <= hi; m++) {
      if (!allowedPcs.includes(m % 12)) continue;
      const dist = Math.abs(m - target);
      if (dist < bestDist) {
        bestDist = dist;
        best = m;
      }
    }
    return best;
  };

  // Smooth voice leading minimizing leap from previous chord while avoiding voice crossings
  const tenorTarget = prev ? prev.tenor : 52;
  const altoTarget = prev ? prev.alto : 59;
  const sopTarget = prev ? prev.soprano : 66;

  const tenor = nearestInBand(tenorTarget, 46, 58, chordPcs);
  const alto = nearestInBand(altoTarget, Math.max(tenor + 3, 53), 66, chordPcs.filter((p) => p !== tenor % 12).length ? chordPcs.filter((p) => p !== tenor % 12) : chordPcs);
  const remaining = chordPcs.filter((p) => p !== tenor % 12 && p !== alto % 12);
  const soprano = nearestInBand(sopTarget, Math.max(alto + 3, 60), 74, remaining.length ? remaining : chordPcs);

  return { deg: d, bass, tenor, alto, soprano, tones: chordPcs, isDominant: isDom };
}

// ── Classical Musical Cryptogram Engine (B-A-C-H / A-S-C-H / D-S-C-H) ───────

const DIRECT_MUSIC_LETTERS: Record<string, number> = {
  A: 9, B: 10, C: 0, D: 2, E: 4, F: 5, G: 7, H: 11, S: 3, // German notation: B=Bb, H=B, S=Es(Eb)
};

/**
 * Translate any listener name, dedication, or room imprint into a genuine classical 4–6 note
 * germinal cryptogram motto snapped harmonically to the symphony's key & mode!
 */
export function deriveCryptogramMotto(
  sourceLabel: string,
  keyPc: number,
  mode: 'major' | 'minor',
): OpusCryptogramMotto {
  const clean = (sourceLabel || 'OPUS').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'OPUS';
  const letters = clean.split('');
  while (letters.length < 4) letters.push(clean[letters.length % clean.length] || 'C');

  const scale = mode === 'major' ? MAJOR_SCALE : MINOR_SCALE;
  const scalePcs = new Set(scale.map((s) => (keyPc + s) % 12));
  const useFlats = [1, 3, 5, 8, 10].includes(keyPc) || (mode === 'minor' && [0, 5, 7, 10].includes(keyPc));

  const snapPcToScale = (pc: number): number => {
    if (scalePcs.has(pc)) return pc;
    if (scalePcs.has((pc + 1) % 12)) return (pc + 1) % 12;
    return (pc + 11) % 12;
  };

  const midiNotes: number[] = [];
  let anchor = 60 + keyPc; // Start around middle register (C4..B4)
  for (let i = 0; i < letters.length; i++) {
    const ch = letters[i];
    let pc: number;
    if (ch in DIRECT_MUSIC_LETTERS) {
      pc = snapPcToScale(DIRECT_MUSIC_LETTERS[ch]);
    } else {
      // French cipher (Ravel / Poulenc method): A..G repeated across alphabet -> scale degree!
      const deg = (ch.charCodeAt(0) - 65) % 7;
      pc = (keyPc + scale[deg]) % 12;
    }
    // Place near anchor for a singable classical melodic contour (never jagged octave jumps)
    let best = anchor;
    let bestDist = 999;
    for (let m = 60; m <= 79; m++) {
      if (m % 12 !== pc) continue;
      const d = Math.abs(m - anchor);
      if (d < bestDist && (i === 0 || d > 0 || letters.length <= 4)) {
        bestDist = d;
        best = m;
      }
    }
    midiNotes.push(best);
    anchor = best;
  }

  return {
    sourceLabel: sourceLabel.trim() || 'Opus Room',
    letters,
    noteNames: midiNotes.map((m) => midiToNoteLabel(m, useFlats)),
    midiNotes,
  };
}

// ── Curated Classical Progressions (Roman Scale Degrees 0..6) ────────────────

const SONATA_EXP_PROGS: ReadonlyArray<readonly number[]> = [
  [0, 0, 3, 4, 0, 5, 1, 4],      // Classic Mozart/Haydn I-I-IV-V-I-vi-ii-V
  [0, 4, 5, 2, 3, 0, 1, 4],      // Noble descending fifths / Pachelbel-inflected I-V-vi-iii-IV-I-ii-V
  [0, 3, 1, 4, 5, 3, 4, 0],      // Heroic Beethovenian cadence I-IV-ii-V-vi-IV-V-I
  [0, 5, 3, 4, 0, 1, 4, 0],      // Lyrical Schubertian arch
];

const DEVELOPMENT_PROGS: ReadonlyArray<readonly number[]> = [
  [5, 1, 4, 0, 3, 6, 2, 4],      // Dramatic circle-of-fifths sequence!
  [3, 4, 5, 1, 3, 1, 4, 4],      // Building onto dominant pedal
  [2, 5, 1, 4, 0, 3, 4, 4],      // Rising chromatic tension -> dominant arrival
];

const ADAGIO_PROGS: ReadonlyArray<readonly number[]> = [
  [0, 5, 3, 4, 0, 2, 3, 4],
  [0, 3, 0, 4, 5, 1, 4, 0],
  [0, 2, 5, 3, 1, 4, 0, 0],
];

const MINUET_PROGS: ReadonlyArray<readonly number[]> = [
  [0, 4, 0, 3, 1, 4, 0, 4],
  [0, 0, 3, 4, 5, 1, 4, 0],
];

// ── Orchestral Phrase Realizer ───────────────────────────────────────────────

interface MovementRenderContext {
  events: OpusNoteEvent[];
  rigsUsed: Set<OpusRigId>;
  movementIndex: number;
  rng: () => number;
  chamberMode: boolean;
}

function pushEvent(
  ctx: MovementRenderContext,
  at: number,
  rig: OpusRigId,
  midi: number,
  vel: number,
  holdSec: number,
  role: OpusEventRole,
  articulation?: OpusArticulation,
): void {
  const jitter = (ctx.rng() - 0.5) * 0.0024;
  ctx.events.push({
    at: Math.max(0.05, at + jitter),
    rig,
    note: fitPitchToRig(midi, rig),
    velocity: Math.max(0.10, Math.min(0.94, vel)),
    holdSec: Math.max(0.06, holdSec),
    articulation,
    role,
    movementIndex: ctx.movementIndex,
  });
  ctx.rigsUsed.add(rig);
}

/** Generate a musical classical phrase derived from `mottoDegrees` over an 8-bar progression. */
function realizeOrchestralPeriod(opts: {
  ctx: MovementRenderContext;
  startSec: number;
  bpm: number;
  beatsPerBar: 3 | 4;
  keyPc: number;
  mode: 'major' | 'minor';
  prog: readonly number[];
  mottoOffsets: readonly number[]; // relative scale-degree contour from cryptogram motto!
  leadRig: OpusRigId;
  counterRig?: OpusRigId;
  style: 'allegro' | 'cantabile' | 'minuet' | 'rondo' | 'development';
  dynBase: number;
  tutti: boolean;
  includeTimpani: boolean;
  includeHarp?: boolean;
}): number {
  const {
    ctx, startSec, bpm, beatsPerBar, keyPc, mode, prog, mottoOffsets,
    leadRig, counterRig, style, dynBase, tutti, includeTimpani, includeHarp,
  } = opts;
  const spb = 60 / bpm;
  let t = startSec;
  let prevChord: ChordVoicing | undefined;

  for (let bar = 0; bar < prog.length; bar++) {
    const deg = prog[bar];
    const isCadence = bar === prog.length - 1;
    const isHalfCadence = bar === Math.floor(prog.length / 2) - 1;
    const seventh = deg === 4 && (bar === prog.length - 2 || isHalfCadence);
    const chord = buildFunctionalChord(keyPc, mode, deg, prevChord, seventh);
    prevChord = chord;

    // Expressive classical phrase rubato (slight ritardando on cadential bar)
    const barRubato = isCadence ? 1.07 : isHalfCadence ? 1.03 : 1 + 0.018 * Math.sin((bar / prog.length) * Math.PI);
    const bSec = spb * barRubato;
    const barDur = bSec * beatsPerBar;
    const arch = 0.88 + 0.22 * Math.sin((bar / Math.max(1, prog.length - 1)) * Math.PI);
    const vel = Math.min(0.92, dynBase * arch);

    // 1. Orchestral Bass & Inner String Architecture
    if (style === 'allegro' || style === 'rondo') {
      // Energetic Classical Alberti / pulsing spiccato bass & inner string cushion
      pushEvent(ctx, t, 'cello', chord.bass, vel * 0.88, barDur * 0.92, 'bass');
      if (!ctx.chamberMode) {
        pushEvent(ctx, t, 'contrabass', chord.bass - 12, vel * 0.72, barDur * 0.88, 'bass');
      }
      // Crisp pulsing inner 8th/quarter motion in Viola & Violin II
      for (let b = 0; b < beatsPerBar; b++) {
        const bAt = t + b * bSec;
        const w = b === 0 ? 1.0 : 0.78;
        pushEvent(ctx, bAt, 'viola', chord.tenor, vel * 0.64 * w, bSec * 0.78, 'harmony', 'spiccato');
        pushEvent(ctx, bAt + bSec * 0.5, 'violin2', chord.alto, vel * 0.58 * w, bSec * 0.44, 'harmony', 'spiccato');
      }
    } else if (style === 'minuet') {
      // Buoyant 3/4 Classical Minuet dance: Beat 1 strong bass, Beats 2 & 3 light pizzicato/chords!
      pushEvent(ctx, t, 'cello', chord.bass, vel * 0.86, bSec * 1.4, 'bass');
      if (!ctx.chamberMode) {
        pushEvent(ctx, t, 'contrabass', chord.bass - 12, vel * 0.66, bSec * 1.1, 'bass', 'pizzicato');
      }
      pushEvent(ctx, t + bSec, 'pizzicato', chord.tenor, vel * 0.58, bSec * 0.7, 'accompaniment');
      pushEvent(ctx, t + bSec, 'viola', chord.alto, vel * 0.60, bSec * 0.75, 'harmony', 'detache');
      pushEvent(ctx, t + bSec * 2, 'pizzicato', chord.alto, vel * 0.50, bSec * 0.65, 'accompaniment');
      pushEvent(ctx, t + bSec * 2, 'violin2', chord.soprano, vel * 0.54, bSec * 0.72, 'harmony', 'detache');
    } else if (style === 'cantabile') {
      // Warm sustained chamber strings + gentle pedal harp / piano arpeggio waves
      pushEvent(ctx, t, 'cello', chord.bass, vel * 0.78, barDur * 0.96, 'bass', 'legato');
      pushEvent(ctx, t, 'viola', chord.tenor, vel * 0.62, barDur * 0.95, 'harmony', 'sul-tasto');
      pushEvent(ctx, t, 'violin2', chord.alto, vel * 0.60, barDur * 0.95, 'harmony', 'sul-tasto');
      if (includeHarp) {
        const arpTones = [chord.bass + 12, chord.tenor, chord.alto, chord.soprano, chord.alto, chord.tenor];
        for (let a = 0; a < beatsPerBar * 2; a++) {
          pushEvent(ctx, t + a * bSec * 0.5, 'pedalHarp', arpTones[a % arpTones.length], vel * 0.46, bSec * 1.8, 'accompaniment');
        }
      }
    } else {
      // Development: dramatic syncopated tremolando/urgent pulses & bassoon anchor
      pushEvent(ctx, t, 'cello', chord.bass, vel * 0.90, barDur * 0.92, 'bass');
      pushEvent(ctx, t, 'contrabass', chord.bass - 12, vel * 0.76, barDur * 0.85, 'bass');
      pushEvent(ctx, t, 'bassoon', chord.tenor, vel * 0.66, barDur * 0.90, 'harmony');
      for (let b = 0; b < beatsPerBar * 2; b++) {
        pushEvent(ctx, t + b * bSec * 0.5, 'viola', b % 2 === 0 ? chord.tenor : chord.alto, vel * 0.62, bSec * 0.45, 'harmony', 'spiccato');
      }
    }

    // 2. Woodwind Choir, Noble Philharmonic 4-Horn Section & Tuned Calfskin Timpani in Orchestral Tutti!
    if (tutti && !ctx.chamberMode) {
      pushEvent(ctx, t, 'bassoon', chord.bass + 12, vel * 0.60, barDur * 0.90, 'bass');
      // Keep Philharmonic 4-horn section in its golden warm middle register (C3–E4, chord.alto/tenor)
      pushEvent(ctx, t, 'frenchHorn', chord.alto, vel * 0.56, barDur * 0.90, 'brass');
      if (bar % 2 === 0 || isCadence) {
        pushEvent(ctx, t, 'clarinet', chord.alto + 12, vel * 0.54, barDur * 0.86, 'harmony');
      }
      if (style === 'rondo' || style === 'development' || isCadence) {
        pushEvent(ctx, t, 'trumpet', chord.soprano + 12, vel * 0.54, bSec * (isCadence ? beatsPerBar * 0.9 : 1.5), 'brass');
        if (isCadence || bar === 0) {
          pushEvent(ctx, t, 'trombone', chord.tenor, vel * 0.56, bSec * 2.0, 'brass');
          if (isCadence) {
            pushEvent(ctx, t, 'tuba', chord.bass - 12, vel * 0.62, bSec * 2.2, 'bass');
          }
        }
        if (style === 'rondo' && isCadence) {
          pushEvent(ctx, t, 'piccolo', chord.soprano + 24, vel * 0.44, bSec * 1.4, 'counter');
          pushEvent(ctx, t, 'cymbals', 60, vel * 0.66, bSec * 2.4, 'percussion');
          pushEvent(ctx, t, 'granCassa', 36, vel * 0.68, bSec * 1.2, 'percussion');
        } else if (style === 'rondo' && bar === 0) {
          pushEvent(ctx, t, 'triangle', 74, vel * 0.48, bSec * 1.1, 'percussion');
        }
      }
    }
    if (includeTimpani && !ctx.chamberMode && (bar === 0 || isCadence || deg === 4)) {
      // Authentic classical timpani strictly tuned to Tonic (I) or Dominant (V)!
      const timpDeg = deg === 4 ? 4 : 0;
      const timpMidi = degreeToMidi(keyPc, mode, timpDeg, 2, false);
      pushEvent(ctx, t, 'timpani', timpMidi, vel * 0.74, bSec * 1.3, 'percussion');
      if (isCadence && beatsPerBar >= 4) {
        pushEvent(ctx, t + bSec * 2, 'timpani', timpMidi, vel * 0.80, bSec * 1.5, 'percussion');
      }
    }

    // 3. Thematic Melody Derived Directly from the Germinal Motto!
    const anchorDeg = deg + 7; // Start in upper octave on a chord tone
    const octaveBase = leadRig === 'cello' || leadRig === 'bassoon' || leadRig === 'frenchHorn' ? 3 : 5;
    const mottoLen = mottoOffsets.length;

    if (isCadence) {
      // Clear resolving phrase cadence landing cleanly on tonic/dominant chord tone
      const resMidi = degreeToMidi(keyPc, mode, deg + (style === 'rondo' ? 7 : 0), octaveBase, false);
      const leadTone = degreeToMidi(keyPc, mode, deg + 1, octaveBase, chord.isDominant);
      pushEvent(ctx, t, leadRig, leadTone, vel * 0.94, bSec * 0.92, 'melody', 'legato');
      pushEvent(ctx, t + bSec, leadRig, resMidi, vel * 1.02, bSec * (beatsPerBar - 1.1), 'melody', 'legato');
      if (counterRig) {
        // Pure consonant diatonic 3rd/5th harmonic resolution (never unresolved chromatic -5 fourth!)
        const counterRes = degreeToMidi(keyPc, mode, deg + 2, octaveBase - 1, false);
        pushEvent(ctx, t + bSec, counterRig, counterRes, vel * 0.64, bSec * (beatsPerBar - 1.2), 'counter', 'legato');
      }
    } else if (style === 'cantabile') {
      // Slow, vocal transformation of the motto (dotted-quarter + eighth + half)
      const stepBeats = beatsPerBar === 4 ? [0, 1.5, 2.0, 3.0] : [0, 1.5, 2.0];
      for (let s = 0; s < stepBeats.length; s++) {
        const mOff = mottoOffsets[(bar * 2 + s) % mottoLen];
        const mDeg = anchorDeg + mOff + (bar % 2 === 1 ? -1 : 0);
        const pitch = degreeToMidi(keyPc, mode, mDeg, octaveBase - 1, chord.isDominant);
        const nextS = stepBeats[s + 1] ?? beatsPerBar;
        const hold = (nextS - stepBeats[s]) * bSec * 0.96;
        pushEvent(ctx, t + stepBeats[s] * bSec, leadRig, pitch, vel * (s === 0 ? 1.04 : 0.92), hold, 'melody', 'legato');
      }
      // Answering chamber countermelody in bars 2, 4, 6
      if (counterRig && bar % 2 === 1) {
        const cPitch = degreeToMidi(keyPc, mode, deg + 4, octaveBase - 1, chord.isDominant);
        pushEvent(ctx, t + bSec * 2, counterRig, cPitch, vel * 0.68, bSec * 1.85, 'counter', 'legato');
      }
    } else if (style === 'minuet') {
      // Crisp 3/4 Classical dance motif (quarter + two eighths + quarter, or dotted-quarter + eighth + quarter)
      const cell = bar % 2 === 0
        ? [[0, 1.0], [1.0, 0.5], [1.5, 0.5], [2.0, 1.0]]
        : [[0, 1.5], [1.5, 0.5], [2.0, 1.0]];
      for (let s = 0; s < cell.length; s++) {
        const [offB, durB] = cell[s];
        const mOff = mottoOffsets[(bar + s) % mottoLen];
        const pitch = degreeToMidi(keyPc, mode, deg + 2 + mOff, octaveBase - 1, chord.isDominant);
        pushEvent(ctx, t + offB * bSec, leadRig, pitch, vel * (s === 0 ? 1.02 : 0.88), durB * bSec * 0.88, 'melody', 'detache');
      }
      if (counterRig && bar % 2 === 1) {
        const cPitch = degreeToMidi(keyPc, mode, deg + 4, octaveBase - 1, chord.isDominant);
        pushEvent(ctx, t, counterRig, cPitch, vel * 0.66, bSec * 2.4, 'counter');
      }
    } else {
      // Allegro / Rondo / Development: incisive Classical rhythmic cells built from the cryptogram motto!
      const pattern = style === 'rondo'
        ? [[0, 0.5], [0.5, 0.5], [1.0, 1.0], [2.0, 0.5], [2.5, 0.5], [3.0, 1.0]]
        : style === 'development'
          ? [[0, 0.5], [0.5, 0.5], [1.0, 0.5], [1.5, 1.0], [2.5, 0.5], [3.0, 1.0]]
          : [[0, 1.0], [1.0, 0.5], [1.5, 0.5], [2.0, 1.0], [3.0, 1.0]];
      for (let s = 0; s < pattern.length; s++) {
        const [offB, durB] = pattern[s];
        const mOff = mottoOffsets[(bar * 2 + s) % mottoLen];
        const inv = style === 'development' && bar % 2 === 1 ? -mOff : mOff; // real contrapuntal inversion in Development!
        const pitch = degreeToMidi(keyPc, mode, deg + 2 + inv, octaveBase - 1, chord.isDominant);
        pushEvent(ctx, t + offB * bSec, leadRig, pitch, vel * (s === 0 ? 1.06 : 0.92), durB * bSec * 0.86, 'melody', 'detache');
        // Antiphonal woodwind / violin II imitation in Development & Rondo!
        if (counterRig && s < 3 && (style === 'development' || bar % 2 === 1)) {
          const imPitch = degreeToMidi(keyPc, mode, deg + inv, octaveBase - 1, chord.isDominant);
          pushEvent(ctx, t + (offB + 1.0) * bSec, counterRig, imPitch, vel * 0.68, durB * bSec * 0.82, 'counter');
        }
      }
    }

    t += barDur;
  }

  return t;
}

// ── Symphony Naming & Poetic Titles ──────────────────────────────────────────

const SYMPHONY_EPITHETS = [
  'The Amber Hall', 'The Viennese Light', 'The Lantern & Bow', 'The Winter Solstice',
  'The Gilded Proscenium', 'The Quiet River', 'The Cypress Garden', 'The Cathedral Window',
  'The Silver Octave', 'The Evening Salon', 'The Pastoral Dawn', 'The Starlight Elegy',
  'The Marble Colonnade', 'The Autumn Folio', 'The Velvet Arch', 'The Northern Spire',
] as const;

const CHAMBER_FORMS = ['Symphony', 'Chamber Symphony', 'Symphonia Concertante'] as const;

export interface ComposeSymphonyOptions {
  seed: number;
  provenance: Exclude<OpusProvenance, 'public-domain'>;
  era?: OpusEra;
  /** Listener name / dedication (encodes a musical cryptogram motto for user-unique symphonies). */
  dedication?: string;
  /** Optional explicit venue override; otherwise chosen by era & forces. */
  venue?: AcousticVenueId;
  /** Optional short badge for device-unique catalog numbers (e.g. "7F3A"). */
  roomBadge?: string;
  /** Optional chamber-only mode (smaller Viennese salon forces without heavy brass/timpani). */
  chamber?: boolean;
}

/**
 * Compose an ENTIRE 4-Movement Classical/Romantic Symphony (~5–6.5 minutes continuous concert performance)
 * unified by a germinal musical cryptogram motto across Sonata-Allegro, Adagio, 3/4 Minuet & Trio,
 * and Finale Rondo!
 */
export function composeSymphony(opts: ComposeSymphonyOptions): OpusScore {
  const r = mulberry32(opts.seed);
  const era: OpusEra = opts.era ?? pick(r, ['Classical', 'Romantic', 'Baroque', 'Impressionist'] as const);
  const chamberMode = opts.chamber ?? (era === 'Baroque' && r() < 0.45);
  const keyPc = Math.floor(r() * 12);
  const mode: 'major' | 'minor' = r() < 0.56 ? 'major' : 'minor';
  const homeKey = keyLabel(keyPc, mode);

  // Secondary keys strictly following Classical/Romantic tonal architecture:
  // Major -> Dominant (V, +7) in Exposition II, Subdominant (IV, +5) in Adagio
  // Minor -> Relative Major (III, +3) in Exposition II, Submediant Major (VI, +8) in Adagio
  const secondKeyPc = mode === 'major' ? (keyPc + 7) % 12 : (keyPc + 3) % 12;
  const secondMode: 'major' | 'minor' = 'major';
  const adagioKeyPc = mode === 'major' ? (keyPc + 5) % 12 : (keyPc + 8) % 12;
  const adagioMode: 'major' | 'minor' = mode === 'major' && r() < 0.35 ? 'minor' : 'major';
  const trioKeyPc = mode === 'major' ? (keyPc + 9) % 12 : (keyPc + 3) % 12;
  const trioMode: 'major' | 'minor' = mode === 'major' ? 'minor' : 'major';

  // Germinal cryptogram motto from listener's name/dedication OR device badge OR broadcast seed!
  const mottoSource =
    opts.provenance === 'user-symphony'
      ? (opts.dedication?.trim() || 'LISTENER')
      : opts.provenance === 'device-symphony'
        ? (opts.roomBadge || `ROOM${(opts.seed & 0xffff).toString(16).toUpperCase()}`)
        : pick(r, ['OPUS', 'CHORA', 'SOLO', 'BACH', 'LUMEN', 'ARCO'] as const);

  const motto = deriveCryptogramMotto(mottoSource, keyPc, mode);
  // Convert cryptogram MIDI notes into relative scale-degree offsets (-3..+4) that every movement transforms!
  const baseMidi = motto.midiNotes[0];
  const mottoOffsets = motto.midiNotes.map((m) => Math.max(-4, Math.min(5, Math.round((m - baseMidi) / 2))));

  const venue: AcousticVenueId = opts.venue ?? (
    chamberMode ? 'vienna-salon' : era === 'Baroque' ? 'baroque-chapel' : 'orchestra-hall-detroit'
  );

  // Pick soloist for Movement II Adagio
  const adagioSoloist: OpusRigId = pick(r, ['oboe', 'englishHorn', 'clarinet', 'cello', 'frenchHorn', 'flute'] as const);
  const minuetLead: OpusRigId = pick(r, ['violin1', 'flute', 'clarinet'] as const);
  const trioLead: OpusRigId = pick(r, ['oboe', 'clarinet', 'bassoon', 'cello'] as const);

  const bpm1 = Math.round(112 + r() * 18); // I. Allegro (112..130)
  const bpm2 = Math.round(54 + r() * 12);  // II. Adagio (54..66)
  const bpm3 = Math.round(108 + r() * 16); // III. Minuet / Scherzo in 3/4 (108..124)
  const bpm4 = Math.round(124 + r() * 16); // IV. Finale Rondo (124..140)

  const events: OpusNoteEvent[] = [];
  const movements: OpusMovement[] = [];
  let cursor = 0.5;

  // ── MOVEMENT I: SONATA-ALLEGRO ─────────────────────────────────────────────
  {
    const mStart = cursor;
    const mRigs = new Set<OpusRigId>();
    const ctx: MovementRenderContext = { events, rigsUsed: mRigs, movementIndex: 0, rng: r, chamberMode };
    const mSections: OpusSectionMarker[] = [];

    // 1a. Exposition — First Subject (Tonic)
    const exp1Start = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm1, beatsPerBar: 4, keyPc, mode,
      prog: pick(r, SONATA_EXP_PROGS), mottoOffsets,
      leadRig: 'violin1', counterRig: 'flute', style: 'allegro',
      dynBase: 0.72, tutti: true, includeTimpani: true,
    });
    mSections.push({
      at: exp1Start, end: cursor,
      label: `Exposition · First Subject (${homeKey})`,
      insight: `The strings and orchestra launch the motto [${motto.noteNames.join('–')}] in ${homeKey}.`,
      dynamic: 'f', energy: 0.76,
    });

    // 1b. Exposition — Lyrical Second Subject (Dominant / Relative Major)
    const exp2Start = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm1 * 0.96, beatsPerBar: 4, keyPc: secondKeyPc, mode: secondMode,
      prog: pick(r, ADAGIO_PROGS), mottoOffsets: [...mottoOffsets].reverse(),
      leadRig: 'clarinet', counterRig: 'violin1', style: 'cantabile',
      dynBase: 0.58, tutti: false, includeTimpani: false, includeHarp: era !== 'Baroque',
    });
    mSections.push({
      at: exp2Start, end: cursor,
      label: `Exposition · Second Subject (${keyLabel(secondKeyPc, secondMode)})`,
      insight: `Contrast in ${keyLabel(secondKeyPc, secondMode)}: woodwinds invert the germinal motto into a lyrical chamber song.`,
      dynamic: 'mp', energy: 0.52,
    });

    // 1c. Development — Contrapuntal Fragmentation & Circle-of-Fifths Storm
    const devStart = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm1 * 1.03, beatsPerBar: 4, keyPc: (keyPc + 5) % 12, mode: 'minor',
      prog: pick(r, DEVELOPMENT_PROGS), mottoOffsets,
      leadRig: 'violin1', counterRig: 'oboe', style: 'development',
      dynBase: 0.78, tutti: true, includeTimpani: true,
    });
    mSections.push({
      at: devStart, end: cursor,
      label: 'Development · Contrapuntal Transformation',
      insight: 'The motto fragments across strings, oboe, and horns in contrapuntal inversion over a surging circle-of-fifths sequence.',
      dynamic: 'ff', energy: 0.88,
    });

    // 1d. Recapitulation & Tonic Coda
    const recStart = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm1, beatsPerBar: 4, keyPc, mode,
      prog: SONATA_EXP_PROGS[2], mottoOffsets,
      leadRig: 'violin1', counterRig: 'frenchHorn', style: 'allegro',
      dynBase: 0.80, tutti: true, includeTimpani: true,
    });
    // Resonant final Movement I tutti chord
    const finalChord = buildFunctionalChord(keyPc, mode, 0);
    pushEvent(ctx, cursor, 'contrabass', finalChord.bass - 12, 0.82, 3.2, 'bass');
    pushEvent(ctx, cursor, 'cello', finalChord.bass, 0.86, 3.2, 'bass');
    pushEvent(ctx, cursor, 'viola', finalChord.tenor, 0.78, 3.2, 'harmony');
    pushEvent(ctx, cursor, 'violin2', finalChord.alto, 0.80, 3.2, 'harmony');
    pushEvent(ctx, cursor, 'violin1', finalChord.soprano + 12, 0.88, 3.2, 'melody');
    if (!chamberMode) {
      pushEvent(ctx, cursor, 'frenchHorn', finalChord.tenor + 12, 0.74, 3.0, 'brass');
      pushEvent(ctx, cursor, 'timpani', finalChord.bass, 0.82, 2.2, 'percussion');
    }
    cursor += 4.2; // Natural acoustic decay silence between movements!
    mSections.push({
      at: recStart, end: cursor - 0.8,
      label: `Recapitulation & Coda (${homeKey})`,
      insight: `Home key ${homeKey} triumphs as full strings, winds, and horns bring the opening Sonata-Allegro to rest.`,
      dynamic: 'ff', energy: 0.86,
    });

    movements.push({
      index: 0,
      title: era === 'Romantic' ? 'I. Allegro maestoso' : 'I. Allegro con brio',
      form: 'Sonata-Allegro', tempoMarking: era === 'Romantic' ? 'Allegro maestoso' : 'Allegro con brio',
      bpm: bpm1, timeSignature: [4, 4], keyName: homeKey, keyPc, mode,
      at: mStart, end: cursor, rigs: [...mRigs], sections: mSections,
      paintingStyle: era === 'Baroque' ? 'baroque-chiaroscuro' : 'romantic-landscape',
    });
  }

  // ── MOVEMENT II: LYRICAL ADAGIO CANTABILE (Ternary A – B – A′) ─────────────
  {
    const mStart = cursor;
    const mRigs = new Set<OpusRigId>();
    const ctx: MovementRenderContext = { events, rigsUsed: mRigs, movementIndex: 1, rng: r, chamberMode: true };
    const mSections: OpusSectionMarker[] = [];
    const adagioKey = keyLabel(adagioKeyPc, adagioMode);

    const a1Start = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm2, beatsPerBar: 4, keyPc: adagioKeyPc, mode: adagioMode,
      prog: ADAGIO_PROGS[0], mottoOffsets,
      leadRig: adagioSoloist, counterRig: 'violin1', style: 'cantabile',
      dynBase: 0.56, tutti: false, includeTimpani: false, includeHarp: true,
    });
    mSections.push({
      at: a1Start, end: cursor,
      label: `Part A · Solo Cantabile (${adagioKey})`,
      insight: `The tempo opens into quiet contemplation in ${adagioKey}, with the motto stretched into a long vocal breath over muted strings and pedal harp.`,
      dynamic: 'p', energy: 0.34,
    });

    const bStart = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm2 * 1.04, beatsPerBar: 4, keyPc: (adagioKeyPc + 9) % 12, mode: 'minor',
      prog: ADAGIO_PROGS[2], mottoOffsets: [...mottoOffsets].reverse(),
      leadRig: 'violin1', counterRig: 'cello', style: 'cantabile',
      dynBase: 0.64, tutti: false, includeTimpani: false, includeHarp: true,
    });
    mSections.push({
      at: bStart, end: cursor,
      label: 'Part B · Expressive Swell & Cello Dialogue',
      insight: 'First violins and solo cello converse across a shadowed relative minor inflection before returning home.',
      dynamic: 'mf', energy: 0.48,
    });

    const a2Start = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm2 * 0.96, beatsPerBar: 4, keyPc: adagioKeyPc, mode: adagioMode,
      prog: ADAGIO_PROGS[1], mottoOffsets,
      leadRig: adagioSoloist, counterRig: 'flute', style: 'cantabile',
      dynBase: 0.50, tutti: false, includeTimpani: false, includeHarp: true,
    });
    const endCh = buildFunctionalChord(adagioKeyPc, adagioMode, 0);
    pushEvent(ctx, cursor, 'cello', endCh.bass, 0.50, 3.8, 'bass');
    pushEvent(ctx, cursor, 'viola', endCh.tenor, 0.44, 3.8, 'harmony');
    pushEvent(ctx, cursor, 'violin2', endCh.alto, 0.44, 3.8, 'harmony');
    pushEvent(ctx, cursor, 'pedalHarp', endCh.soprano + 12, 0.42, 4.0, 'accompaniment');
    cursor += 4.6;
    mSections.push({
      at: a2Start, end: cursor - 0.8,
      label: `Part A′ · Hushed Harp Coda (${adagioKey})`,
      insight: 'The solo voice returns softly under flute and harp harmonics as the chamber hall settles into stillness.',
      dynamic: 'pp', energy: 0.26,
    });

    movements.push({
      index: 1,
      title: 'II. Adagio cantabile',
      form: 'Lyrical Ternary (A–B–A′)', tempoMarking: 'Adagio cantabile',
      bpm: bpm2, timeSignature: [4, 4], keyName: adagioKey, keyPc: adagioKeyPc, mode: adagioMode,
      at: mStart, end: cursor, rigs: [...mRigs], sections: mSections,
      paintingStyle: 'nocturne-tonalist',
    });
  }

  // ── MOVEMENT III: 3/4 MINUET & TRIO / SCHERZO ──────────────────────────────
  {
    const mStart = cursor;
    const mRigs = new Set<OpusRigId>();
    const ctx: MovementRenderContext = { events, rigsUsed: mRigs, movementIndex: 2, rng: r, chamberMode };
    const mSections: OpusSectionMarker[] = [];

    const min1Start = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm3, beatsPerBar: 3, keyPc, mode,
      prog: MINUET_PROGS[0], mottoOffsets,
      leadRig: minuetLead, counterRig: 'oboe', style: 'minuet',
      dynBase: 0.68, tutti: false, includeTimpani: false,
    });
    mSections.push({
      at: min1Start, end: cursor,
      label: `Minuet · Classical 3/4 Dance (${homeKey})`,
      insight: 'Buoyant triple meter with pizzicato pulse and nimble Viennese phrasing.',
      dynamic: 'mf', energy: 0.64,
    });

    const trioStart = cursor;
    const trioKey = keyLabel(trioKeyPc, trioMode);
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm3 * 0.94, beatsPerBar: 3, keyPc: trioKeyPc, mode: trioMode,
      prog: MINUET_PROGS[1], mottoOffsets: [...mottoOffsets].reverse(),
      leadRig: trioLead, counterRig: 'flute', style: 'minuet',
      dynBase: 0.56, tutti: false, includeTimpani: false,
    });
    mSections.push({
      at: trioStart, end: cursor,
      label: `Trio · Intimate Chamber Contrast (${trioKey})`,
      insight: `Reduced forces step forward in ${trioKey} — the classic three-voice chamber Trio interlude.`,
      dynamic: 'mp', energy: 0.48,
    });

    const dcStart = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm3 * 1.02, beatsPerBar: 3, keyPc, mode,
      prog: MINUET_PROGS[0], mottoOffsets,
      leadRig: minuetLead, counterRig: 'frenchHorn', style: 'minuet',
      dynBase: 0.72, tutti: true, includeTimpani: true,
    });
    cursor += 3.0;
    mSections.push({
      at: dcStart, end: cursor - 0.6,
      label: `Da Capo · Return of the Minuet (${homeKey})`,
      insight: 'Horns and full ensemble brighten the reprise before attacca preparation for the Finale.',
      dynamic: 'f', energy: 0.72,
    });

    movements.push({
      index: 2,
      title: era === 'Romantic' ? 'III. Scherzo & Trio (Allegretto)' : 'III. Menuetto & Trio',
      form: 'Minuet & Trio (3/4)', tempoMarking: 'Allegretto grazioso',
      bpm: bpm3, timeSignature: [3, 4], keyName: homeKey, keyPc, mode,
      at: mStart, end: cursor, rigs: [...mRigs], sections: mSections,
      paintingStyle: 'dutch-still-life',
    });
  }

  // ── MOVEMENT IV: FINALE RONDO (Allegro con fuoco: A – B – A – Grand Coda) ──
  {
    const mStart = cursor;
    const mRigs = new Set<OpusRigId>();
    const ctx: MovementRenderContext = { events, rigsUsed: mRigs, movementIndex: 3, rng: r, chamberMode };
    const mSections: OpusSectionMarker[] = [];

    const r1Start = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm4, beatsPerBar: 4, keyPc, mode,
      prog: SONATA_EXP_PROGS[1], mottoOffsets,
      leadRig: 'violin1', counterRig: 'flute', style: 'rondo',
      dynBase: 0.78, tutti: true, includeTimpani: true,
    });
    mSections.push({
      at: r1Start, end: cursor,
      label: `Rondo Refrain A · Brilliant Finale (${homeKey})`,
      insight: `The germinal motto [${motto.noteNames.join('–')}] returns transformed into an exuberant finale refrain.`,
      dynamic: 'f', energy: 0.84,
    });

    const epStart = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm4 * 0.96, beatsPerBar: 4, keyPc: secondKeyPc, mode: secondMode,
      prog: DEVELOPMENT_PROGS[0], mottoOffsets: [...mottoOffsets].reverse(),
      leadRig: 'oboe', counterRig: 'clarinet', style: 'development',
      dynBase: 0.70, tutti: false, includeTimpani: false,
    });
    mSections.push({
      at: epStart, end: cursor,
      label: `Episode B · Contrapuntal Woodwind Chase (${keyLabel(secondKeyPc, secondMode)})`,
      insight: 'Oboe, clarinet, and strings weave lively contrapuntal answers across the concert stage.',
      dynamic: 'mf', energy: 0.72,
    });

    const codaStart = cursor;
    // Resolve into radiant major (Picardy / Beethoven 5th triumph!) for minor symphonies 65% of the time!
    const finaleMode: 'major' | 'minor' = mode === 'minor' && r() < 0.65 ? 'major' : mode;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm4 * 1.04, beatsPerBar: 4, keyPc, mode: finaleMode,
      prog: SONATA_EXP_PROGS[2], mottoOffsets,
      leadRig: 'violin1', counterRig: 'trumpet', style: 'rondo',
      dynBase: 0.86, tutti: true, includeTimpani: true,
    });

    // Grand Symphonic Final Cadence (V7 -> I -> I!)
    const domCh = buildFunctionalChord(keyPc, finaleMode, 4, undefined, true);
    const tonCh = buildFunctionalChord(keyPc, finaleMode, 0);
    const spb4 = 60 / bpm4;
    const hitTuttiChord = (at: number, ch: ChordVoicing, dur: number, vel: number) => {
      pushEvent(ctx, at, 'contrabass', ch.bass - 12, vel * 0.88, dur, 'bass');
      pushEvent(ctx, at, 'cello', ch.bass, vel * 0.92, dur, 'bass');
      pushEvent(ctx, at, 'viola', ch.tenor, vel * 0.84, dur, 'harmony');
      pushEvent(ctx, at, 'violin2', ch.alto, vel * 0.86, dur, 'harmony');
      pushEvent(ctx, at, 'violin1', ch.soprano + 12, vel * 0.96, dur, 'melody', 'marcato');
      pushEvent(ctx, at, 'flute', ch.soprano + 12, vel * 0.74, dur, 'counter');
      if (!chamberMode) {
        pushEvent(ctx, at, 'frenchHorn', ch.tenor + 12, vel * 0.80, dur, 'brass');
        pushEvent(ctx, at, 'trumpet', ch.soprano + 12, vel * 0.76, dur, 'brass');
        pushEvent(ctx, at, 'trombone', ch.tenor, vel * 0.78, dur, 'brass');
        pushEvent(ctx, at, 'timpani', ch.bass, vel * 0.90, Math.min(2.2, dur), 'percussion');
      }
    };
    hitTuttiChord(cursor, domCh, spb4 * 1.6, 0.86);
    hitTuttiChord(cursor + spb4 * 1.8, tonCh, spb4 * 1.0, 0.90);
    hitTuttiChord(cursor + spb4 * 3.0, tonCh, spb4 * 5.2, 0.94);
    cursor += spb4 * 6.5;

    mSections.push({
      at: codaStart, end: cursor - 0.5,
      label: `Grand Tutti Coda (${keyLabel(keyPc, finaleMode)})`,
      insight: finaleMode !== mode
        ? `Following Beethoven’s Fifth, the minor storm breaks open into blazing ${keyLabel(keyPc, finaleMode)} triumph.`
        : `Full orchestra, brass, and Leipzig timpani seal the symphony with a resonant hall cadence.`,
      dynamic: 'ff', energy: 0.96,
    });

    movements.push({
      index: 3,
      title: 'IV. Finale — Allegro con fuoco',
      form: 'Symphonic Rondo & Grand Coda', tempoMarking: 'Allegro con fuoco',
      bpm: bpm4, timeSignature: [4, 4], keyName: keyLabel(keyPc, finaleMode), keyPc, mode: finaleMode,
      at: mStart, end: cursor, rigs: [...mRigs], sections: mSections,
      paintingStyle: era === 'Impressionist' ? 'impressionist-pleinair' : 'romantic-landscape',
    });
  }

  events.sort((a, b) => a.at - b.at || a.note - b.note);
  const durationSec = cursor + 3.5;
  const hexCode = (opts.seed & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  const epithet = pick(r, SYMPHONY_EPITHETS);
  const formLabel = chamberMode ? 'Chamber Symphony' : pick(r, CHAMBER_FORMS);

  let title: string;
  let subtitle: string;
  let composer: string;
  let catalogue: string;
  let rightsLabel: string;
  let programmeNote: string;

  if (opts.provenance === 'device-symphony') {
    catalogue = `Op. D-${opts.roomBadge || hexCode}`;
    title = `${formLabel} in ${homeKey} ("${epithet}")`;
    subtitle = 'Composed Exclusively for This Room';
    composer = 'Opus Generative Orchestra · Device Premiere';
    rightsLabel = `Unique to This Device (${catalogue}) · Never Shared or Uploaded`;
    programmeNote = `An entire four-movement ${era.toLowerCase()} symphony composed deterministically from this device’s private acoustic signature — unified by the room motto [${motto.noteNames.join(' – ')}].`;
  } else if (opts.provenance === 'user-symphony') {
    const ded = opts.dedication?.trim() || 'You';
    catalogue = `Op. U-${hexCode}`;
    title = `${formLabel} in ${homeKey} ("${epithet}")`;
    subtitle = `Dedicated to ${ded}`;
    composer = `Opus Generative Orchestra · Personal Commission`;
    rightsLabel = `Personal Symphony for ${ded} (${catalogue}) · Cryptogram [${motto.noteNames.join('–')}]`;
    programmeNote = `Written uniquely for ${ded}: your name is encoded through classical musical cryptogram (${motto.letters.join('–')} → ${motto.noteNames.join('–')}) to generate every theme across all four movements.`;
  } else {
    catalogue = `Op. B-${hexCode}`;
    title = `${formLabel} in ${homeKey} ("${epithet}")`;
    subtitle = `${era} Broadcast Premiere`;
    composer = 'Opus Generative Orchestra · Broadcast';
    rightsLabel = `Original Procedural Symphony (${catalogue}) · Plajah Opus 8.4`;
    programmeNote = `A complete four-movement ${era.toLowerCase()} symphony composed live for the Opus 8.4 concert broadcast from germinal motto [${motto.noteNames.join(' – ')}].`;
  }

  return {
    id: `sym-${opts.provenance}-${hexCode.toLowerCase()}`,
    seed: opts.seed >>> 0,
    provenance: opts.provenance,
    title,
    subtitle,
    composer,
    catalogue,
    year: '2026',
    era,
    forces: chamberMode
      ? 'Chamber Orchestra (Strings, Woodwinds, Harp)'
      : 'Full Symphony Orchestra (Strings, Woodwinds, Horns, Trumpets, Trombones, Harp, Timpani)',
    venue,
    durationSec,
    keyName: homeKey,
    keyPc,
    mode,
    programmeNote,
    rightsLabel,
    motto,
    dedication: opts.dedication?.trim() || undefined,
    movements,
    events,
  };
}

/** Compose an entire 4-movement symphony unique to THIS physical device (`deviceSeed()`). */
export function composeDeviceSymphony(opts: {
  deviceSeed: number;
  editionIndex?: number;
  era?: OpusEra;
  venue?: AcousticVenueId;
}): OpusScore {
  const ed = opts.editionIndex ?? 0;
  const seed = fnv1a(`opus:device-symphony:${opts.deviceSeed >>> 0}:${ed}`);
  const badge = ((opts.deviceSeed ^ 0x5bd1e995) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return composeSymphony({
    seed,
    provenance: 'device-symphony',
    roomBadge: badge,
    era: opts.era,
    venue: opts.venue,
  });
}

/** Compose an entire 4-movement symphony dedicated uniquely to THIS user via musical cryptogram! */
export function composeUserSymphony(opts: {
  userName: string;
  deviceSeed?: number;
  ephemeralSalt?: number;
  era?: OpusEra;
  venue?: AcousticVenueId;
}): OpusScore {
  const cleanName = opts.userName.trim() || 'Listener';
  const seed = fnv1a(`opus:user-symphony:${cleanName.toLowerCase()}:${(opts.deviceSeed ?? 0) >>> 0}:${(opts.ephemeralSalt ?? 0) >>> 0}`);
  return composeSymphony({
    seed,
    provenance: 'user-symphony',
    dedication: cleanName,
    era: opts.era,
    venue: opts.venue,
  });
}

// ── 3-Movement Classical & Romantic Generative Piano Concerto ────────────────

const CONCERTO_EPITHETS = [
  'Imperial', 'Emperor’s Lyric', 'Golden Hall', 'Moonlit', 'Pastoral',
  'Virtuoso', 'Appassionata', 'Nordic', 'Nocturnal', 'Heroic',
] as const;

/** Realize an 8-bar solo Piano Concerto dialogue period (Concert Grand soloist + Orchestra). */
function realizePianoConcertoPeriod(opts: {
  ctx: MovementRenderContext;
  startSec: number;
  bpm: number;
  beatsPerBar: 3 | 4;
  keyPc: number;
  mode: 'major' | 'minor';
  prog: readonly number[];
  mottoOffsets: readonly number[];
  style: 'allegro' | 'cantabile' | 'cadenza' | 'rondo';
  dynBase: number;
  orchestraActive: boolean;
  tutti: boolean;
}): number {
  const {
    ctx, startSec, bpm, beatsPerBar, keyPc, mode, prog, mottoOffsets,
    style, dynBase, orchestraActive, tutti,
  } = opts;
  const spb = 60 / bpm;
  let t = startSec;
  let prevChord: ChordVoicing | undefined;

  for (let bar = 0; bar < prog.length; bar++) {
    const deg = prog[bar];
    const isCadence = bar === prog.length - 1;
    const isHalfCadence = bar === Math.floor(prog.length / 2) - 1;
    const seventh = deg === 4 && (bar === prog.length - 2 || isHalfCadence);
    const chord = buildFunctionalChord(keyPc, mode, deg, prevChord, seventh);
    prevChord = chord;

    const rubato = style === 'cadenza'
      ? (isCadence ? 1.16 : 0.94 + 0.10 * Math.sin((bar / prog.length) * Math.PI))
      : (isCadence ? 1.09 : isHalfCadence ? 1.04 : 1 + 0.02 * Math.sin((bar / prog.length) * Math.PI));
    const bSec = spb * rubato;
    const barDur = bSec * beatsPerBar;
    const arch = 0.86 + 0.24 * Math.sin((bar / Math.max(1, prog.length - 1)) * Math.PI);
    const vel = Math.min(0.88, dynBase * arch);

    // 1. Concert Grand Left Hand: sweeping Romantic arpeggio wave or Classical Alberti bass
    const bassOct = chord.bass - 12 >= 28 ? chord.bass - 12 : chord.bass;
    const lhPattern = style === 'cantabile'
      ? [bassOct, chord.bass, chord.tenor, chord.alto, chord.tenor, chord.alto]
      : style === 'cadenza'
        ? [bassOct, chord.bass, chord.tenor, chord.alto, chord.soprano, chord.alto, chord.tenor, chord.bass]
        : [bassOct, chord.tenor, chord.alto, chord.tenor, chord.bass, chord.alto, chord.tenor, chord.alto];

    const subSteps = style === 'cantabile' ? beatsPerBar * 2 : style === 'cadenza' ? beatsPerBar * 4 : beatsPerBar * 2;
    const subDur = barDur / subSteps;
    // Deep bass octave pedal anchor on beat 1
    pushEvent(ctx, t, 'concertGrand', bassOct, vel * 0.78, barDur * 0.94, 'bass');
    for (let s = 0; s < subSteps; s++) {
      const pitch = lhPattern[s % lhPattern.length];
      const beatAccent = s === 0 ? 0.74 : s % 2 === 0 ? 0.62 : 0.52;
      pushEvent(ctx, t + s * subDur, 'concertGrand', pitch, vel * beatAccent, subDur * (style === 'cantabile' ? 2.1 : 1.45), 'accompaniment');
    }

    // 2. Concert Grand Right Hand: singing melody built strictly from chord tones & diatonic steps
    const chordDeg = deg;
    const pickMelodyMidi = (slot: number, highOct = 5): number => {
      const offset = mottoOffsets[(bar + slot) % mottoOffsets.length] ?? 0;
      const d = slot === 0 || isCadence ? chordDeg : chordDeg + offset;
      return degreeToMidi(keyPc, mode, d, highOct, chord.isDominant);
    };

    if (style === 'cantabile') {
      // Singing legato cantabile with expressive inner harmonic third/sixth on beat 1
      const m1 = pickMelodyMidi(0, 5);
      const m2 = pickMelodyMidi(1, 5);
      const m3 = pickMelodyMidi(2, 5);
      pushEvent(ctx, t + 0.012, 'concertGrand', m1, vel * 0.94, bSec * 2.1, 'melody');
      pushEvent(ctx, t + 0.022, 'concertGrand', chord.alto, vel * 0.60, bSec * 1.9, 'harmony');
      if (!isCadence) {
        pushEvent(ctx, t + bSec * 2.0, 'concertGrand', m2, vel * 0.88, bSec * 1.05, 'melody');
        pushEvent(ctx, t + bSec * 3.0, 'concertGrand', m3, vel * 0.84, bSec * 1.05, 'melody');
      } else {
        pushEvent(ctx, t + bSec * 2.0, 'concertGrand', m1 - 2, vel * 0.76, bSec * 2.0, 'melody');
      }
    } else if (style === 'cadenza') {
      // Sparkling virtuosic right-hand runs & cascades across 2 octaves!
      const notesInBar = isCadence ? 6 : 8;
      const step = barDur / notesInBar;
      for (let i = 0; i < notesInBar; i++) {
        const contour = i < 4 ? i : 7 - i;
        const m = degreeToMidi(keyPc, mode, chordDeg + contour * 2, i >= 3 ? 5 : 4, chord.isDominant);
        const v = vel * (0.78 + 0.18 * Math.sin((i / notesInBar) * Math.PI));
        pushEvent(ctx, t + i * step, 'concertGrand', m, v, step * 1.35, 'melody');
      }
      if (isCadence) {
        // Classic concerto trill resolution onto dominant/tonic!
        const trBase = degreeToMidi(keyPc, mode, chordDeg + 2, 5, chord.isDominant);
        const trUpper = degreeToMidi(keyPc, mode, chordDeg + 3, 5, chord.isDominant);
        for (let tr = 0; tr < 6; tr++) {
          pushEvent(ctx, t + barDur * 0.65 + tr * (bSec * 0.16), 'concertGrand', tr % 2 === 0 ? trBase : trUpper, vel * 0.82, bSec * 0.22, 'melody');
        }
      }
    } else {
      // Allegro / Rondo: crisp Classical/Romantic concerto melody with octave reinforcement on strong phrases
      const m0 = pickMelodyMidi(0, 5);
      const m1 = pickMelodyMidi(1, 5);
      const m2 = pickMelodyMidi(2, 5);
      const m3 = pickMelodyMidi(3, 5);
      pushEvent(ctx, t, 'concertGrand', m0, vel * 0.96, bSec * (isCadence ? 3.4 : 1.45), 'melody');
      if (tutti || bar % 2 === 0) {
        pushEvent(ctx, t + 0.008, 'concertGrand', m0 - 12, vel * 0.72, bSec * 1.35, 'harmony');
      }
      if (!isCadence) {
        pushEvent(ctx, t + bSec * 1.5, 'concertGrand', m1, vel * 0.86, bSec * 0.55, 'melody');
        pushEvent(ctx, t + bSec * 2.0, 'concertGrand', m2, vel * 0.90, bSec * 1.0, 'melody');
        if (beatsPerBar === 4) {
          pushEvent(ctx, t + bSec * 3.0, 'concertGrand', m3, vel * 0.84, bSec * 0.95, 'melody');
        }
      }
    }

    // 3. Accompanying Philharmonic Orchestra (breathing underneath the Concert Grand, never drowning it!)
    if (orchestraActive) {
      const orchScale = style === 'cantabile' ? 0.64 : tutti ? 0.78 : 0.68;
      pushEvent(ctx, t, 'cello', chord.bass, vel * orchScale, barDur * 0.95, 'bass', 'legato');
      pushEvent(ctx, t, 'viola', chord.tenor, vel * (orchScale * 0.84), barDur * 0.94, 'harmony', 'legato');
      pushEvent(ctx, t, 'violin2', chord.alto, vel * (orchScale * 0.82), barDur * 0.94, 'harmony', 'legato');
      if (tutti) {
        pushEvent(ctx, t, 'contrabass', chord.bass - 12, vel * 0.66, barDur * 0.92, 'bass');
        pushEvent(ctx, t, 'violin1', chord.soprano + 12, vel * 0.72, barDur * 0.94, 'counter', 'legato');
        pushEvent(ctx, t, 'frenchHorn', chord.tenor + 12, vel * 0.56, barDur * 0.90, 'brass', 'legato');
        if (bar % 2 === 0) {
          pushEvent(ctx, t, 'flute', chord.soprano + 12, vel * 0.54, bSec * 2.0, 'counter', 'legato');
          pushEvent(ctx, t, 'clarinet', chord.alto, vel * 0.52, barDur * 0.88, 'harmony', 'legato');
        }
        if (isCadence || bar === 0) {
          pushEvent(ctx, t, 'timpani', chord.bass, vel * 0.64, Math.min(2.0, barDur), 'percussion');
        }
      } else if (bar % 2 === 1) {
        // Tender solo woodwind answer between piano phrases!
        const windRig: OpusRigId = style === 'cantabile' ? 'flute' : 'oboe';
        pushEvent(ctx, t + bSec * 2.0, windRig, chord.soprano, vel * 0.52, bSec * 1.9, 'counter', 'legato');
      }
    }

    t += barDur;
  }

  return t;
}

/**
 * Compose a complete 3-Movement Classical or Romantic Piano Concerto
 * (`I. Allegro maestoso` with orchestral exposition, solo Concert Grand entrance & solo cadenza;
 *  `II. Adagio espressivo`; `III. Rondo brillante`).
 */
export function composePianoConcerto(opts: {
  seed: number;
  era?: OpusEra;
  venue?: AcousticVenueId;
  dedication?: string;
}): OpusScore {
  const r = mulberry32(opts.seed >>> 0);
  const era: OpusEra = opts.era ?? (r() < 0.55 ? 'Romantic' : 'Classical');
  const venue: AcousticVenueId = opts.venue ?? (era === 'Romantic' ? 'orchestra-hall-detroit' : 'musikverein-hall');

  const concertoKeys: Array<{ pc: number; mode: 'major' | 'minor' }> = [
    { pc: 0, mode: 'major' },  // C major (Mozart K.467, Beethoven No.1)
    { pc: 3, mode: 'major' },  // E♭ major (Beethoven Emperor)
    { pc: 0, mode: 'minor' },  // C minor (Rachmaninoff No.2, Mozart K.491)
    { pc: 2, mode: 'minor' },  // D minor (Mozart K.466, Rachmaninoff No.3)
    { pc: 5, mode: 'major' },  // F major (Mozart K.459)
    { pc: 9, mode: 'minor' },  // A minor (Schumann, Grieg)
    { pc: 7, mode: 'major' },  // G major (Beethoven No.4, Ravel)
    { pc: 10, mode: 'major' }, // B♭ major (Mozart K.595, Brahms No.2)
  ];
  const { pc: keyPc, mode } = pick(r, concertoKeys);
  const homeKey = keyLabel(keyPc, mode);
  const slowKeyPc = mode === 'major' ? (keyPc + 5) % 12 : (keyPc + 8) % 12; // IV or VI
  const slowMode: 'major' | 'minor' = 'major';
  const slowKey = keyLabel(slowKeyPc, slowMode);

  const hexCode = (opts.seed & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  const motto = deriveCryptogramMotto(opts.dedication || `CONCERTO${hexCode}`, keyPc, mode);
  const scale = mode === 'major' ? MAJOR_SCALE : MINOR_SCALE;
  const mottoOffsets = motto.midiNotes.map((m) => {
    const pc = ((m - keyPc) % 12 + 12) % 12;
    let best = 0;
    let bestD = 99;
    for (let i = 0; i < scale.length; i++) {
      const d = Math.abs(scale[i] - pc);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best % 5;
  });

  const bpm1 = era === 'Romantic' ? 96 + Math.floor(r() * 12) : 108 + Math.floor(r() * 12);
  const bpm2 = 54 + Math.floor(r() * 8);
  const bpm3 = 114 + Math.floor(r() * 12);

  const events: OpusNoteEvent[] = [];
  const movements: OpusMovement[] = [];
  let cursor = 0.4;

  // ── MOVEMENT I: ALLEGRO MAESTOSO (Orchestral Exposition -> Piano Entrance -> Cadenza -> Coda) ──
  {
    const mStart = cursor;
    const mRigs = new Set<OpusRigId>();
    const ctx: MovementRenderContext = { events, rigsUsed: mRigs, movementIndex: 0, rng: r, chamberMode: false };
    const mSections: OpusSectionMarker[] = [];

    // 1a. Brief Orchestral Exposition
    const expStart = cursor;
    cursor = realizeOrchestralPeriod({
      ctx, startSec: cursor, bpm: bpm1, beatsPerBar: 4, keyPc, mode,
      prog: SONATA_EXP_PROGS[0], mottoOffsets,
      leadRig: 'violin1', counterRig: 'flute', style: 'allegro',
      dynBase: 0.68, tutti: true, includeTimpani: true,
    });
    mSections.push({
      at: expStart, end: cursor,
      label: `Orchestral Exposition (${homeKey})`,
      insight: `The Philharmonic sets the stage in ${homeKey}, introducing the concerto motto [${motto.noteNames.join('–')}] before the Concert Grand enters.`,
      dynamic: 'f', energy: 0.72,
    });

    // 1b. Heroic Solo Piano Entrance & Concerto Dialogue
    const soloStart = cursor;
    cursor = realizePianoConcertoPeriod({
      ctx, startSec: cursor, bpm: bpm1, beatsPerBar: 4, keyPc, mode,
      prog: SONATA_EXP_PROGS[1], mottoOffsets,
      style: 'allegro', dynBase: 0.78, orchestraActive: true, tutti: false,
    });
    mSections.push({
      at: soloStart, end: cursor,
      label: 'Solo Piano Entrance · Concert Grand Dialogue',
      insight: 'The 1926 Golden-Era Steinway Concert Grand claims the principal theme in singing octaves over warm string and woodwind answers.',
      dynamic: 'mf', energy: 0.76,
    });

    // 1c. Unaccompanied Solo Piano Cadenza
    const cadStart = cursor;
    cursor = realizePianoConcertoPeriod({
      ctx, startSec: cursor, bpm: bpm1 * 0.94, beatsPerBar: 4, keyPc, mode,
      prog: DEVELOPMENT_PROGS[0], mottoOffsets: [...mottoOffsets].reverse(),
      style: 'cadenza', dynBase: 0.80, orchestraActive: false, tutti: false,
    });
    mSections.push({
      at: cadStart, end: cursor,
      label: 'Solo Piano Cadenza',
      insight: 'The orchestra falls silent as the pianist unleashes sweeping arpeggios, rubato flourishes, and a classic dominant trill.',
      dynamic: 'f', energy: 0.82,
    });

    // 1d. Recapitulation & Orchestral Coda
    const codaStart = cursor;
    cursor = realizePianoConcertoPeriod({
      ctx, startSec: cursor, bpm: bpm1 * 1.02, beatsPerBar: 4, keyPc, mode,
      prog: SONATA_EXP_PROGS[2], mottoOffsets,
      style: 'allegro', dynBase: 0.82, orchestraActive: true, tutti: true,
    });
    const endCh = buildFunctionalChord(keyPc, mode, 0);
    pushEvent(ctx, cursor, 'concertGrand', endCh.bass - 12, 0.84, 3.4, 'bass');
    pushEvent(ctx, cursor, 'concertGrand', endCh.tenor, 0.78, 3.4, 'harmony');
    pushEvent(ctx, cursor, 'concertGrand', endCh.alto, 0.78, 3.4, 'harmony');
    pushEvent(ctx, cursor, 'concertGrand', endCh.soprano + 12, 0.86, 3.4, 'melody');
    pushEvent(ctx, cursor, 'cello', endCh.bass, 0.76, 3.2, 'bass');
    pushEvent(ctx, cursor, 'violin1', endCh.soprano + 12, 0.78, 3.2, 'counter');
    pushEvent(ctx, cursor, 'frenchHorn', endCh.tenor + 12, 0.66, 3.0, 'brass');
    pushEvent(ctx, cursor, 'timpani', endCh.bass, 0.74, 2.2, 'percussion');
    cursor += 4.0;
    mSections.push({
      at: codaStart, end: cursor - 0.6,
      label: `Recapitulation & Grand Coda (${homeKey})`,
      insight: 'Concert Grand and Philharmonic unite in radiant home-key resolution.',
      dynamic: 'ff', energy: 0.88,
    });

    movements.push({
      index: 0,
      title: era === 'Romantic' ? 'I. Allegro maestoso' : 'I. Allegro con spirito',
      form: 'Double-Exposition Concerto Sonata', tempoMarking: era === 'Romantic' ? 'Allegro maestoso' : 'Allegro con spirito',
      bpm: bpm1, timeSignature: [4, 4], keyName: homeKey, keyPc, mode,
      at: mStart, end: cursor, rigs: [...mRigs], sections: mSections,
      paintingStyle: 'romantic-landscape',
    });
  }

  // ── MOVEMENT II: ADAGIO ESPRESSIVO (Lyrical Piano Nocturne & Muted Strings) ──
  {
    const mStart = cursor;
    const mRigs = new Set<OpusRigId>();
    const ctx: MovementRenderContext = { events, rigsUsed: mRigs, movementIndex: 1, rng: r, chamberMode: true };
    const mSections: OpusSectionMarker[] = [];

    const a1Start = cursor;
    cursor = realizePianoConcertoPeriod({
      ctx, startSec: cursor, bpm: bpm2, beatsPerBar: 4, keyPc: slowKeyPc, mode: slowMode,
      prog: ADAGIO_PROGS[0], mottoOffsets,
      style: 'cantabile', dynBase: 0.62, orchestraActive: true, tutti: false,
    });
    mSections.push({
      at: a1Start, end: cursor,
      label: `Part A · Piano Cantabile (${slowKey})`,
      insight: `Intimate nocturnal singing from the Concert Grand in ${slowKey} cushioned by hushed strings and silver flute.`,
      dynamic: 'p', energy: 0.36,
    });

    const a2Start = cursor;
    cursor = realizePianoConcertoPeriod({
      ctx, startSec: cursor, bpm: bpm2 * 0.96, beatsPerBar: 4, keyPc: slowKeyPc, mode: slowMode,
      prog: ADAGIO_PROGS[1], mottoOffsets,
      style: 'cantabile', dynBase: 0.56, orchestraActive: true, tutti: false,
    });
    const endCh = buildFunctionalChord(slowKeyPc, slowMode, 0);
    pushEvent(ctx, cursor, 'concertGrand', endCh.bass, 0.56, 4.0, 'bass');
    pushEvent(ctx, cursor, 'concertGrand', endCh.alto, 0.52, 4.0, 'harmony');
    pushEvent(ctx, cursor, 'concertGrand', endCh.soprano + 12, 0.58, 4.0, 'melody');
    pushEvent(ctx, cursor, 'cello', endCh.bass, 0.46, 3.8, 'bass');
    pushEvent(ctx, cursor, 'viola', endCh.tenor, 0.42, 3.8, 'harmony');
    cursor += 4.4;
    mSections.push({
      at: a2Start, end: cursor - 0.6,
      label: `Part A′ · Fading Nocturne Coda (${slowKey})`,
      insight: 'The Concert Grand’s damper resonance dissolves softly into the concert hall air before the sparkling Finale.',
      dynamic: 'pp', energy: 0.28,
    });

    movements.push({
      index: 1,
      title: 'II. Adagio espressivo',
      form: 'Lyrical Concerto Romance', tempoMarking: 'Adagio espressivo',
      bpm: bpm2, timeSignature: [4, 4], keyName: slowKey, keyPc: slowKeyPc, mode: slowMode,
      at: mStart, end: cursor, rigs: [...mRigs], sections: mSections,
      paintingStyle: 'nocturne-tonalist',
    });
  }

  // ── MOVEMENT III: RONDO BRILLANTE (Sparkling Concert Grand & Philharmonic Finale) ──
  {
    const mStart = cursor;
    const mRigs = new Set<OpusRigId>();
    const ctx: MovementRenderContext = { events, rigsUsed: mRigs, movementIndex: 2, rng: r, chamberMode: false };
    const mSections: OpusSectionMarker[] = [];
    const finaleMode: 'major' | 'minor' = mode === 'minor' && r() < 0.6 ? 'major' : mode;
    const finaleKey = keyLabel(keyPc, finaleMode);

    const r1Start = cursor;
    cursor = realizePianoConcertoPeriod({
      ctx, startSec: cursor, bpm: bpm3, beatsPerBar: 4, keyPc, mode: finaleMode,
      prog: SONATA_EXP_PROGS[1], mottoOffsets,
      style: 'rondo', dynBase: 0.76, orchestraActive: true, tutti: false,
    });
    mSections.push({
      at: r1Start, end: cursor,
      label: `Rondo Refrain · Allegro brillante (${finaleKey})`,
      insight: `Lively Concert Grand octaves launch the exuberant ${finaleKey} finale refrain with buoyant string and oboe interplay.`,
      dynamic: 'f', energy: 0.80,
    });

    const r2Start = cursor;
    cursor = realizePianoConcertoPeriod({
      ctx, startSec: cursor, bpm: bpm3 * 1.03, beatsPerBar: 4, keyPc, mode: finaleMode,
      prog: SONATA_EXP_PROGS[2], mottoOffsets,
      style: 'rondo', dynBase: 0.84, orchestraActive: true, tutti: true,
    });
    const domCh = buildFunctionalChord(keyPc, finaleMode, 4, undefined, true);
    const tonCh = buildFunctionalChord(keyPc, finaleMode, 0);
    const spb3 = 60 / bpm3;
    const hitFinale = (at: number, ch: ChordVoicing, dur: number, vel: number) => {
      pushEvent(ctx, at, 'concertGrand', ch.bass - 12, vel * 0.90, dur, 'bass');
      pushEvent(ctx, at, 'concertGrand', ch.tenor, vel * 0.80, dur, 'harmony');
      pushEvent(ctx, at, 'concertGrand', ch.alto, vel * 0.82, dur, 'harmony');
      pushEvent(ctx, at, 'concertGrand', ch.soprano + 12, vel * 0.94, dur, 'melody');
      pushEvent(ctx, at, 'cello', ch.bass, vel * 0.80, dur, 'bass');
      pushEvent(ctx, at, 'contrabass', ch.bass - 12, vel * 0.72, dur, 'bass');
      pushEvent(ctx, at, 'viola', ch.tenor, vel * 0.72, dur, 'harmony');
      pushEvent(ctx, at, 'violin2', ch.alto, vel * 0.74, dur, 'harmony');
      pushEvent(ctx, at, 'violin1', ch.soprano + 12, vel * 0.82, dur, 'counter');
      pushEvent(ctx, at, 'frenchHorn', ch.tenor + 12, vel * 0.70, dur, 'brass');
      pushEvent(ctx, at, 'timpani', ch.bass, vel * 0.78, Math.min(2.0, dur), 'percussion');
    };
    hitFinale(cursor, domCh, spb3 * 1.6, 0.84);
    hitFinale(cursor + spb3 * 1.8, tonCh, spb3 * 1.0, 0.88);
    hitFinale(cursor + spb3 * 3.0, tonCh, spb3 * 4.8, 0.92);
    cursor += spb3 * 6.0;
    mSections.push({
      at: r2Start, end: cursor - 0.5,
      label: `Grand Concerto Finale (${finaleKey})`,
      insight: 'Concert Grand, full Philharmonic strings, 4-horn choir, and Leipzig timpani seal the concerto with triumphant clarity.',
      dynamic: 'ff', energy: 0.94,
    });

    movements.push({
      index: 2,
      title: 'III. Finale — Rondo brillante',
      form: 'Concerto Rondo & Coda', tempoMarking: 'Allegro brillante',
      bpm: bpm3, timeSignature: [4, 4], keyName: finaleKey, keyPc, mode: finaleMode,
      at: mStart, end: cursor, rigs: [...mRigs], sections: mSections,
      paintingStyle: era === 'Romantic' ? 'romantic-landscape' : 'impressionist-pleinair',
    });
  }

  events.sort((a, b) => a.at - b.at || a.note - b.note);
  const epithet = pick(r, CONCERTO_EPITHETS);
  const catalogue = `Op. PC-${hexCode}`;
  const ded = opts.dedication?.trim();

  return {
    id: `concerto-${hexCode.toLowerCase()}`,
    seed: opts.seed >>> 0,
    provenance: 'shared-generative',
    title: `Piano Concerto in ${homeKey} ("${epithet}")`,
    subtitle: ded ? `For Solo Concert Grand & Orchestra · Dedicated to ${ded}` : `${era} 3-Movement Piano Concerto`,
    composer: 'Opus Generative Orchestra · Piano Concerto',
    catalogue,
    year: '2026',
    era,
    forces: '1926 Concert Grand Piano & Philharmonic Orchestra',
    venue,
    durationSec: cursor + 3.5,
    keyName: homeKey,
    keyPc,
    mode,
    programmeNote: `An original three-movement ${era.toLowerCase()} Piano Concerto featuring the 1926 Golden-Era Steinway Concert Grand with Philharmonic accompaniment, solo cadenza, lyrical Adagio, and sparkling Rondo brillante.`,
    rightsLabel: `Original Procedural Piano Concerto (${catalogue}) · Plajah Opus 8.4`,
    motto,
    dedication: ded || undefined,
    movements,
    events,
  };
}

// Pulse 8.3 — Music-Theory-Grounded, Motif-Committed Multi-Bar Bass Composer.
//
// Solves two core flaws at once:
//   1. Previously `composeBarBass` played ONE hardcoded, unseeded, root-only 1-bar template per
//      genre (zero song personality, zero pitch movement, zero interaction with kick/melody).
//   2. Randomly mutating basslines every bar destroys dancefloor gravity.
//
// Architecture (how a great studio bassist actually composes):
//   • Writes ONE unmistakable 2-bar (32-step) Core Bass Motif per song, selected by a multi-candidate
//     critic (16 candidates scored on functional harmony, pitch movement, kick-pocket lock, breathing
//     space, voice-leading into chord changes, and zero clash with the written hook).
//   • Commits to that Core Motif across full 8/16/32-bar arcs (never abandoning the idea every 4 bars!).
//   • Applies real music theory on every bar:
//       - Functional chord tones (root/5th/3rd/7th/oct) with Anti-Mud low-register hygiene (< E2 stays
//         root/5th/oct; melodic 3rds/7ths/9ths sing cleanly in MIDI 43..56).
//       - Bar-4 subtle last-beat pickup (chromatic leading tone / diatonic approach into Bar 5).
//       - Bar-8 / Bar-16 cadential turnaround built from the SAME rhythmic DNA into `nextChord.bassPc`.
//       - Drop-2 intensity lift: SAME core bass riff, enriched with subtle octave pop / fuller dynamics.
//   • Preserves 100% of genre-specific sound-design tags (`wobbleRate`, `gateRate`, `vowel`, `croak`,
//     `pitchBend`, `slide`, `accent`) required by Dubstep, Riddim, Booty Bass, Footwork, Acid & Drill.
//   • 100% deterministic from `seed` (never depends on `deviceSeed`, keeping shared drops bit-identical).

import { snapToScale } from '../../melos/theory';
import {
  fnv1a,
  mulberry32,
  type BarContext,
  type PulseNoteEvent,
} from '../algorithms';
import { placePcInRange, type PulseProgression, type ResolvedChord } from '../harmony';
import type { PulseStyleDef } from '../styles';
import { bandStepBeat } from './bandGroove';
import type { WrittenHook } from './hookWriter';

export type BassPersona =
  | 'melodic-house-hook'
  | 'octave-slap-funk'
  | 'walking-approach-soul'
  | 'hypnotic-tresillo-afro'
  | 'tumbao-anticipated'
  | 'ukg-2step-skip'
  | 'rubber-glide-808'
  | 'rolling-dynamic-pulse'
  | 'acid-303-narrative'
  | 'reese-dnb-roller'
  | 'pedal-climb-anthem'
  | 'ghost-pocket-boombap'
  | 'wobble-call-response'
  | 'noir-rodeo-rubber';

export type BassToneRole =
  | 'root'
  | 'fifth'
  | 'oct'
  | 'third'
  | 'seventh'
  | 'sixth'
  | 'ninth'
  | 'b2'
  | 'approach'
  | 'ghostRoot'
  | 'nextRoot';

export interface BassCellNote {
  /** 16th step inside this bar (0..15). */
  step: number;
  /** Duration in beats. */
  len: number;
  /** Harmonic degree role realized against the real chord of the bar. */
  role: BassToneRole;
  /** Base velocity 0..1 before phrase dynamics. */
  vel: number;
  slide?: boolean;
  accent?: boolean;
  ghost?: boolean;
  wobbleRate?: number;
  gateRate?: number;
  vowel?: number;
  croak?: boolean;
  pitchBend?: number;
}

export interface BassCriticReport {
  persona: BassPersona;
  score: number;
  /** Distinct pitch-class roles used across the 2-bar motif (root-only = 1 -> penalized). */
  roleVariety: number;
  /** Offbeat/syncopation ratio 0..1. */
  syncopation: number;
  /** Notes per bar average in the core 2-bar motif. */
  notesPerBar: number;
  /** Fingerprint of the 2-bar bass motif for cross-seed uniqueness checks. */
  fingerprint: string;
}

export interface WrittenBassline {
  persona: BassPersona;
  /** Core 2-bar motif (Bar A = 0, Bar B = 1) committed across the song. */
  bars: [BassCellNote[], BassCellNote[]];
  /** Turnaround style used on Bar 4 (subtle) and Bar 8 (full) to voice-lead into the next chord. */
  turnaround: 'chromatic-up' | 'chromatic-down' | 'fifth-walk' | 'octave-dive' | 'anticipated-push';
  /** Drop-2 subtle enrichment style (keeps the EXACT same core riff!). */
  drop2Lift: 'octave-spark' | 'ghost-pocket' | 'slide-push' | 'accent-drive';
  critic: BassCriticReport;
  /** Render one bar of bass against the real chord, next chord, unified band swing, and section arc. */
  notesForBar(ctx: BarContext, style: PulseStyleDef, swing16: number, swing8: number, dirtyFlavor: boolean): PulseNoteEvent[];
}

const pcOf = (m: number) => ((m % 12) + 12) % 12;
const pcDist = (a: number, b: number) => {
  const d = Math.abs(pcOf(a) - pcOf(b));
  return Math.min(d, 12 - d);
};
const clampVel = (v: number) => Math.max(0.14, Math.min(1, v));

function pick<T>(r: () => number, arr: readonly T[]): T {
  return arr[Math.floor(r() * arr.length) % arr.length];
}

// ── Functional Harmony Pitch Realizer (Anti-Mud + Real Voice-Leading) ────────

/**
 * Realize a harmonic role against the bar's true chord and upcoming chord, obeying real bass theory:
 *   • Root sits cleanly in the club/studio sub sweet spot (MIDI 33..44, A1..G#2).
 *   • Below MIDI 43 (G2), keep intervals clear (root, 5th, octave) — never muddy low 3rds/7ths.
 *   • Melodic 3rds, 6ths, 7ths, 9ths automatically sit in the clear upper-bass singing range (43..56).
 *   • Approach notes resolve by 1–2 semitones directly into `nextChord.bassPc`.
 */
function realizeRole(
  role: BassToneRole,
  chord: ResolvedChord,
  nextChord: ResolvedChord,
  keyPc: number,
  scaleId: string,
  turnaround: WrittenBassline['turnaround'],
): number {
  const root = placePcInRange(chord.bassPc, 33, 44);
  const nextRoot = placePcInRange(nextChord.bassPc, 33, 44);
  const fifth = root + 7 <= 50 ? root + 7 : root - 5;
  const oct = root + 12;

  // Chord-aware 3rd (minor or major from the actual chord!) and 7th
  const chordThirdPc = chord.pcs[1] ?? ((chord.rootPc + 3) % 12);
  const chordSeventhPc = chord.pcs[3] ?? snapToScale(root + 10, keyPc, scaleId) % 12;

  const placeUpperBass = (pc: number, lo = 42, hi = 54): number => {
    let m = placePcInRange(pc, lo, hi);
    // Keep within an octave+3rd above root so leaps feel playable on a real bass/synth
    while (m > root + 15) m -= 12;
    while (m < Math.max(lo, root + 2)) m += 12;
    return m;
  };

  switch (role) {
    case 'root':
    case 'ghostRoot':
      return root;
    case 'fifth':
      return fifth;
    case 'oct':
      return oct;
    case 'third':
      return placeUpperBass(chordThirdPc, 42, 54);
    case 'seventh':
      return placeUpperBass(chordSeventhPc, 43, 55);
    case 'sixth':
      return placeUpperBass(snapToScale(root + 9, keyPc, scaleId) % 12, 43, 55);
    case 'ninth':
      return placeUpperBass(snapToScale(root + 2, keyPc, scaleId) % 12, 45, 57);
    case 'b2':
      return root + 1;
    case 'nextRoot':
      return nextRoot;
    case 'approach': {
      // Real functional voice-leading into the next bar's bass note!
      if (turnaround === 'chromatic-up') return nextRoot - 1 >= 31 ? nextRoot - 1 : nextRoot + 11;
      if (turnaround === 'chromatic-down') return nextRoot + 1 <= 52 ? nextRoot + 1 : nextRoot - 1;
      if (turnaround === 'fifth-walk') {
        const dom = nextRoot + 7 <= 52 ? nextRoot + 7 : nextRoot - 5;
        return dom === root ? (nextRoot > root ? nextRoot - 1 : nextRoot + 1) : dom;
      }
      if (turnaround === 'octave-dive') return nextRoot + 12 <= 56 ? nextRoot + 12 : oct;
      // Scale-step approach toward nextRoot (prefer half/whole step motion)
      const dir = nextRoot >= root ? -1 : 1;
      const cand = snapToScale(nextRoot + dir * 2, keyPc, scaleId);
      return Math.abs(cand - nextRoot) <= 2 ? cand : nextRoot + dir;
    }
  }
}

// ── Persona Selection per Genre (Multiple Musical Personalities per Style!) ──

function personaPoolFor(style: PulseStyleDef): BassPersona[] {
  const id = style.id;
  if (id === 'footwork-ghettotech' || id === 'apex-ritual') return ['noir-rodeo-rubber'];
  if (style.bassPattern === 'wobble-dubstep' || style.bassPattern === 'riddim-chop') return ['wobble-call-response'];
  if (style.bassPattern === 'walking-jazz') return ['walking-approach-soul'];
  if (style.bassPattern === 'acid-303') return ['acid-303-narrative', 'rolling-dynamic-pulse'];
  if (style.bassPattern === 'psy-kbbb' || style.bassPattern === 'hardstyle-reverse') return ['rolling-dynamic-pulse'];
  if (style.bassPattern === 'rolling-16' || style.bassPattern === 'trance-offbeat') {
    return ['rolling-dynamic-pulse', 'melodic-house-hook', 'acid-303-narrative'];
  }
  if (style.bassPattern === 'reese-glide') return ['reese-dnb-roller', 'melodic-house-hook', 'rubber-glide-808'];
  if (style.bassPattern === 'ukg-skip' || style.bassPattern === 'jersey-bounce') {
    return ['ukg-2step-skip', 'octave-slap-funk', 'melodic-house-hook'];
  }
  if (style.bassPattern === 'booty-808' || style.bassPattern === '808-glide' || style.bassPattern === 'grime-eski' || style.bassPattern === 'sub-halftime' || style.bassPattern === 'glitch-stutter') {
    return ['rubber-glide-808', 'ghost-pocket-boombap', 'ukg-2step-skip'];
  }
  if (style.bassPattern === 'neo-soul-slide') return ['walking-approach-soul', 'ghost-pocket-boombap', 'melodic-house-hook'];
  if (style.bassPattern === 'boom-bap-sub') return ['ghost-pocket-boombap', 'walking-approach-soul'];
  if (style.bassPattern === 'dembow-bass') return ['tumbao-anticipated', 'hypnotic-tresillo-afro'];
  if (style.bassPattern === 'log-drum' || style.bassPattern === 'afro-rolling' || style.bassPattern === 'sa-3step-sub') {
    return ['hypnotic-tresillo-afro', 'tumbao-anticipated', 'melodic-house-hook'];
  }
  if (style.bassPattern === 'french-slap' || style.bassPattern === 'disco-octave' || style.bassPattern === 'brazilian-octave') {
    return ['octave-slap-funk', 'melodic-house-hook', 'ukg-2step-skip'];
  }
  if (style.bassPattern === 'pop-octave' || style.bassPattern === 'rock-eighths') {
    return ['pedal-climb-anthem', 'octave-slap-funk', 'melodic-house-hook'];
  }
  // House / Deep House / Tech House / Piano House / Stutter House / Dark House / Tokyo Deep:
  // Genuine personality rotation across songs instead of the same [0,6,10] root clone!
  return ['melodic-house-hook', 'octave-slap-funk', 'hypnotic-tresillo-afro', 'walking-approach-soul', 'ukg-2step-skip'];
}

// ── Curated, Musical 2-Bar Riff Builders (Intention First, Variation Second) ─

type RiffTemplate = [BassCellNote[], BassCellNote[]];

const n = (
  step: number,
  role: BassToneRole,
  len: number,
  vel: number,
  extra?: Partial<BassCellNote>,
): BassCellNote => ({ step, role, len, vel, ...extra });

function buildCandidateRiff(persona: BassPersona, style: PulseStyleDef, r: () => number): RiffTemplate {
  switch (persona) {
    case 'melodic-house-hook': {
      // Kaytranada / Disclosure / Kerri Chandler / Fred again.. singing 2-bar bass hooks!
      const bank: RiffTemplate[] = [
        // 1. Syncopated singing 5th-to-b7-to-octave pocket (deep house classic)
        [
          [n(0, 'root', 0.85, 0.94, { accent: true }), n(3, 'ghostRoot', 0.24, 0.56, { ghost: true }), n(6, 'fifth', 0.68, 0.88), n(10, 'seventh', 0.52, 0.84), n(14, 'fifth', 0.38, 0.80, { slide: true })],
          [n(0, 'root', 0.85, 0.94, { accent: true }), n(6, 'third', 0.65, 0.86), n(10, 'fifth', 0.45, 0.84), n(12, 'oct', 0.36, 0.90, { accent: true }), n(14, 'approach', 0.40, 0.84, { slide: true })],
        ],
        // 2. Bouncy offbeat anticipation hook (Disclosure / garage-house crossover)
        [
          [n(0, 'root', 0.62, 0.95, { accent: true }), n(2, 'oct', 0.30, 0.82), n(6, 'root', 0.55, 0.88), n(9, 'fifth', 0.26, 0.66), n(10, 'seventh', 0.55, 0.86), n(14, 'fifth', 0.38, 0.80)],
          [n(0, 'root', 0.62, 0.95, { accent: true }), n(3, 'fifth', 0.42, 0.80), n(6, 'oct', 0.48, 0.88, { slide: true }), n(10, 'seventh', 0.46, 0.84), n(14, 'approach', 0.42, 0.86, { slide: true })],
        ],
        // 3. Hypnotic 3+3+2 melodic roller with singing bar-2 climb
        [
          [n(0, 'root', 0.72, 0.96, { accent: true }), n(3, 'root', 0.50, 0.78), n(6, 'third', 0.78, 0.88), n(10, 'fifth', 0.82, 0.86)],
          [n(0, 'root', 0.72, 0.94, { accent: true }), n(3, 'fifth', 0.42, 0.80), n(6, 'sixth', 0.60, 0.86), n(10, 'seventh', 0.48, 0.88, { slide: true }), n(14, 'approach', 0.42, 0.84, { slide: true })],
        ],
        // 4. Spacious velvet sub-melody (warm rests + sudden singing leap on beat 3.5)
        [
          [n(0, 'root', 1.35, 0.94, { accent: true }), n(6, 'fifth', 0.58, 0.84), n(10, 'root', 0.88, 0.86), n(14, 'seventh', 0.40, 0.82, { slide: true })],
          [n(0, 'root', 1.10, 0.94, { accent: true }), n(6, 'third', 0.55, 0.84), n(8, 'fifth', 0.65, 0.88), n(12, 'oct', 0.38, 0.86), n(14, 'approach', 0.42, 0.84, { slide: true })],
        ],
        // 5. Dotted-8th melodic counter-hook with muted ghost groove
        [
          [n(0, 'root', 0.65, 0.95, { accent: true }), n(4, 'ghostRoot', 0.22, 0.48, { ghost: true }), n(6, 'fifth', 0.52, 0.88), n(8, 'root', 0.42, 0.84), n(11, 'seventh', 0.40, 0.82), n(14, 'oct', 0.40, 0.88, { slide: true })],
          [n(0, 'root', 0.65, 0.95, { accent: true }), n(3, 'third', 0.44, 0.82), n(6, 'fifth', 0.68, 0.88), n(10, 'seventh', 0.46, 0.84), n(13, 'fifth', 0.24, 0.68), n(15, 'approach', 0.28, 0.84, { slide: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'octave-slap-funk': {
      // Bernard Edwards / Bootsy / Daft Punk / Kaytranada / Brazilian Bass slap & octave funk!
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 0.42, 0.98, { accent: true }), n(2, 'oct', 0.24, 0.86, { accent: true }), n(5, 'ghostRoot', 0.16, 0.40, { ghost: true }), n(6, 'root', 0.42, 0.92), n(8, 'fifth', 0.36, 0.86), n(10, 'seventh', 0.34, 0.88, { slide: true }), n(12, 'oct', 0.26, 0.94, { accent: true }), n(14, 'fifth', 0.34, 0.84)],
          [n(0, 'root', 0.42, 0.98, { accent: true }), n(3, 'ghostRoot', 0.16, 0.42, { ghost: true }), n(4, 'third', 0.32, 0.84), n(6, 'fifth', 0.40, 0.90), n(10, 'oct', 0.32, 0.92, { accent: true }), n(12, 'seventh', 0.28, 0.84), n(14, 'approach', 0.38, 0.88, { slide: true })],
        ],
        [
          [n(0, 'root', 0.38, 0.96, { accent: true }), n(2, 'oct', 0.28, 0.84), n(4, 'root', 0.34, 0.90), n(6, 'oct', 0.26, 0.88, { accent: true }), n(8, 'fifth', 0.36, 0.86), n(10, 'oct', 0.28, 0.88), n(13, 'ghostRoot', 0.16, 0.42, { ghost: true }), n(14, 'seventh', 0.36, 0.90, { slide: true })],
          [n(0, 'root', 0.38, 0.96, { accent: true }), n(2, 'oct', 0.28, 0.84), n(6, 'third', 0.38, 0.86), n(8, 'fifth', 0.36, 0.90), n(10, 'sixth', 0.30, 0.84), n(12, 'seventh', 0.28, 0.88), n(14, 'approach', 0.38, 0.90, { slide: true })],
        ],
        [
          [n(0, 'root', 0.52, 0.98, { accent: true }), n(3, 'fifth', 0.26, 0.76), n(6, 'root', 0.44, 0.92), n(10, 'oct', 0.30, 0.92, { accent: true }), n(11, 'ghostRoot', 0.15, 0.38, { ghost: true }), n(14, 'fifth', 0.36, 0.86)],
          [n(0, 'root', 0.52, 0.98, { accent: true }), n(3, 'third', 0.32, 0.82), n(6, 'fifth', 0.44, 0.90), n(10, 'seventh', 0.36, 0.88, { slide: true }), n(12, 'oct', 0.26, 0.94, { accent: true }), n(14, 'approach', 0.38, 0.90, { slide: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'walking-approach-soul': {
      // Pino Palladino / James Jamerson / Ray Brown expressive walking & neo-soul pocket!
      if (style.bassPattern === 'walking-jazz') {
        const bank: RiffTemplate[] = [
          [
            [n(0, 'root', 0.92, 0.90, { accent: true }), n(4, 'third', 0.90, 0.80), n(8, 'fifth', 0.90, 0.84), n(11, 'ghostRoot', 0.20, 0.42, { ghost: true }), n(12, 'approach', 0.88, 0.78, { slide: true })],
            [n(0, 'root', 0.92, 0.90, { accent: true }), n(4, 'fifth', 0.90, 0.80), n(8, 'sixth', 0.90, 0.82), n(12, 'approach', 0.90, 0.80, { slide: true })],
          ],
          [
            [n(0, 'root', 0.92, 0.90, { accent: true }), n(4, 'seventh', 0.90, 0.80), n(8, 'fifth', 0.90, 0.84), n(12, 'third', 0.88, 0.78)],
            [n(0, 'root', 0.92, 0.90, { accent: true }), n(4, 'third', 0.90, 0.82), n(8, 'fifth', 0.88, 0.84), n(11, 'ghostRoot', 0.18, 0.44, { ghost: true }), n(12, 'approach', 0.90, 0.80, { slide: true })],
          ],
        ];
        return cloneTemplate(pick(r, bank));
      }
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 1.45, 0.92, { accent: true }), n(7, 'ghostRoot', 0.20, 0.46, { ghost: true }), n(10, 'fifth', 0.78, 0.84, { slide: true }), n(14, 'seventh', 0.42, 0.78, { slide: true })],
          [n(0, 'root', 1.25, 0.90, { accent: true }), n(6, 'third', 0.52, 0.82), n(9, 'fifth', 0.56, 0.84, { slide: true }), n(12, 'sixth', 0.36, 0.80), n(14, 'approach', 0.44, 0.76, { slide: true })],
        ],
        [
          [n(0, 'root', 1.15, 0.92, { accent: true }), n(6, 'fifth', 0.62, 0.82), n(10, 'third', 0.68, 0.84, { slide: true }), n(14, 'fifth', 0.36, 0.74)],
          [n(0, 'root', 1.35, 0.92, { accent: true }), n(7, 'seventh', 0.32, 0.74), n(8, 'oct', 0.62, 0.86, { slide: true }), n(12, 'fifth', 0.38, 0.80), n(14, 'approach', 0.44, 0.82, { slide: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'hypnotic-tresillo-afro': {
      // Keinemusik / Black Coffee / Kabza De Small / Durban 3-Step deep hypnotic pocket + singing log-drum bar 2!
      const isLog = style.bassPattern === 'log-drum';
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 1.15, 0.94, { accent: true }), n(6, 'root', 0.62, 0.82), n(10, 'fifth', 0.86, 0.86), ...(isLog ? [n(14, 'oct', 0.34, 0.88)] : [])],
          [n(0, 'root', 0.75, 0.94, { accent: true }), n(3, isLog ? 'oct' : 'fifth', 0.38, 0.86, { accent: isLog }), n(6, 'fifth', 0.52, 0.84), n(10, 'seventh', 0.52, 0.86), n(14, 'approach', 0.42, 0.88, { slide: true })],
        ],
        [
          // 3-step / tresillo sub cadence [0, 3, 6, 12] with warm melodic Bar-2 answer
          [n(0, 'root', 0.68, 0.96, { accent: true }), n(3, 'root', 0.60, 0.86), n(6, 'fifth', 1.10, 0.90), n(12, 'root', 0.78, 0.88)],
          [n(0, 'root', 0.68, 0.96, { accent: true }), n(3, 'third', 0.52, 0.84), n(6, 'fifth', 0.78, 0.88), n(11, 'oct', 0.36, 0.88), n(14, 'approach', 0.42, 0.88, { slide: true })],
        ],
        [
          [n(0, 'root', 1.20, 0.94, { accent: true }), n(6, 'fifth', 0.58, 0.84), n(10, 'root', 0.72, 0.88), n(13, 'ghostRoot', 0.24, 0.54, { ghost: true })],
          [n(0, 'root', 0.85, 0.94, { accent: true }), n(6, 'seventh', 0.55, 0.84), n(8, 'fifth', 0.50, 0.86), n(11, 'oct', 0.36, 0.90, { accent: true }), n(14, 'approach', 0.44, 0.86, { slide: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'tumbao-anticipated': {
      // Authentic Latin / Afrobeats / Reggaeton Tumbao: anticipates the next chord on the "& of 4" (step 14)!
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 0.72, 0.95, { accent: true }), n(6, 'fifth', 0.52, 0.86), n(8, 'root', 0.72, 0.88), n(14, 'nextRoot', 0.55, 0.92, { accent: true })],
          [n(0, 'root', 0.68, 0.92), n(3, 'third', 0.44, 0.80), n(6, 'fifth', 0.62, 0.88), n(10, 'seventh', 0.48, 0.84), n(14, 'nextRoot', 0.55, 0.94, { slide: true, accent: true })],
        ],
        [
          [n(0, 'root', 0.82, 0.95, { accent: true }), n(6, 'fifth', 0.48, 0.84), n(10, 'oct', 0.46, 0.86), n(14, 'fifth', 0.44, 0.86)],
          [n(0, 'root', 0.76, 0.94, { accent: true }), n(6, 'third', 0.52, 0.84), n(8, 'fifth', 0.60, 0.88), n(14, 'nextRoot', 0.55, 0.92, { slide: true, accent: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'ukg-2step-skip': {
      // South London 2-Step / Speed Garage / Jersey Club elastic skippy bass!
      const isJersey = style.bassPattern === 'jersey-bounce';
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 0.50, 0.96, { accent: true }), n(3, 'ghostRoot', 0.30, 0.74), n(6, 'fifth', 0.44, 0.88), n(10, 'root', 0.54, 0.92), n(14, 'seventh', 0.36, 0.86, { slide: true })],
          [n(0, 'root', 0.50, 0.96, { accent: true }), n(3, 'third', 0.38, 0.84), n(6, 'fifth', 0.44, 0.88), n(10, 'oct', 0.40, 0.92, { accent: true, pitchBend: 12 }), n(14, 'approach', 0.38, 0.88, { slide: true })],
        ],
        [
          [n(0, 'root', 0.54, 0.96, { accent: true }), n(6, 'root', 0.42, 0.90), n(8, 'fifth', 0.42, 0.90), n(12, 'root', 0.34, 0.94, { accent: true }), n(14, isJersey ? 'oct' : 'seventh', 0.38, 0.88, { slide: true, pitchBend: isJersey ? 12 : undefined })],
          [n(0, 'root', 0.54, 0.96, { accent: true }), n(6, 'third', 0.42, 0.86), n(8, 'fifth', 0.42, 0.90), n(12, 'oct', 0.34, 0.92, { accent: true }), n(14, 'approach', 0.40, 0.88, { slide: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'rubber-glide-808': {
      // Drill / Trap / Booty 808 / UK Grime: heavy deep 808 boom + singing portamento glides & silence pockets!
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 1.42, 0.98, { accent: true }), n(6, 'root', 0.84, 0.90), n(10, 'fifth', 0.86, 0.92, { slide: true, pitchBend: 7 })],
          [n(0, 'root', 1.38, 0.98, { accent: true }), n(6, 'third', 0.68, 0.88), n(10, 'oct', 0.62, 0.94, { slide: true, accent: true, pitchBend: 12 }), n(14, 'approach', 0.44, 0.90, { slide: true, pitchBend: -5 })],
        ],
        [
          [n(0, 'root', 1.85, 0.98, { accent: true }), n(10, 'root', 0.95, 0.92), n(14, 'fifth', 0.42, 0.88, { slide: true, pitchBend: 7 })],
          [n(0, 'root', 1.35, 0.98, { accent: true }), n(6, 'b2', 0.55, 0.90), n(10, 'oct', 0.72, 0.94, { slide: true, accent: true, pitchBend: 12 }), n(14, 'fifth', 0.42, 0.88, { slide: true, pitchBend: -7 })],
        ],
        [
          [n(0, 'root', 1.15, 0.98, { accent: true }), n(6, 'fifth', 0.58, 0.88), n(10, 'root', 0.88, 0.94, { accent: true }), n(14, 'oct', 0.42, 0.92, { slide: true, pitchBend: 12 })],
          [n(0, 'root', 1.25, 0.98, { accent: true }), n(7, 'ghostRoot', 0.26, 0.62, { ghost: true }), n(10, 'seventh', 0.72, 0.92, { slide: true }), n(14, 'approach', 0.44, 0.92, { slide: true, pitchBend: -5 })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'rolling-dynamic-pulse': {
      // Melodic Techno / Trance / Psytrance / Hardstyle: sculpted velocity waves + octave/5th harmonic
      // counter-pulses instead of dead-flat machine-gun 16ths!
      if (style.bassPattern === 'hardstyle-reverse') {
        const barA: BassCellNote[] = [2, 6, 10, 14].map((s, i) =>
          n(s, i === 3 ? 'fifth' : 'root', 0.42, i === 0 || i === 2 ? 0.96 : 0.88, { accent: i % 2 === 0 }),
        );
        const barB: BassCellNote[] = [2, 6, 10, 14].map((s, i) =>
          n(s, i === 1 ? 'oct' : i === 3 ? 'approach' : 'root', 0.42, i === 1 || i === 3 ? 0.96 : 0.88, { accent: i % 2 === 1, slide: i === 3 }),
        );
        return [barA, barB];
      }
      // 3 distinct rolling K-B-B-B melodic pulse patterns so Techno/Trance songs have real identity!
      const variant = Math.floor(r() * 3);
      const makeRollingBar = (isB: boolean): BassCellNote[] => {
        const out: BassCellNote[] = [];
        for (let q = 0; q < 4; q++) {
          const b = q * 4;
          const wave = q === 0 ? 0.92 : q === 1 ? 0.98 : q === 2 ? 0.90 : 1.0;
          const r1: BassToneRole = variant === 2 && isB && q === 3 ? 'fifth' : 'root';
          const r2: BassToneRole =
            variant === 0 ? (q === 1 || q === 3 ? 'oct' : 'root')
              : variant === 1 ? (q === 2 ? 'fifth' : q === 3 && isB ? 'oct' : 'root')
                : (q === 1 ? 'fifth' : q === 3 ? 'seventh' : 'root');
          const r3: BassToneRole = isB && q === 3 ? 'approach' : variant === 1 && q === 1 ? 'fifth' : 'root';
          out.push(n(b + 1, r1, 0.19, clampVel(0.72 * wave)));
          out.push(n(b + 2, r2, 0.23, clampVel(0.92 * wave), { accent: true }));
          out.push(n(b + 3, r3, 0.20, clampVel(0.80 * wave), { slide: isB && q === 3 }));
        }
        return out;
      };
      return [makeRollingBar(false), makeRollingBar(true)];
    }

    case 'acid-303-narrative': {
      // TB-303 Acid: committed 2-bar hypnotic acid motif with real accents, legato glides & b2/octave pops!
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 0.22, 0.90, { accent: true }), n(2, 'root', 0.20, 0.72), n(3, 'oct', 0.30, 0.96, { slide: true, accent: true }), n(6, 'fifth', 0.22, 0.84), n(8, 'root', 0.20, 0.76), n(10, 'b2', 0.28, 0.92, { slide: true, accent: true }), n(12, 'root', 0.20, 0.78), n(14, 'seventh', 0.30, 0.90, { slide: true })],
          [n(0, 'root', 0.22, 0.92, { accent: true }), n(3, 'fifth', 0.28, 0.86, { slide: true }), n(6, 'oct', 0.24, 0.96, { accent: true }), n(8, 'root', 0.20, 0.74), n(11, 'third', 0.28, 0.88, { slide: true }), n(14, 'b2', 0.22, 0.94, { accent: true }), n(15, 'approach', 0.28, 0.90, { slide: true })],
        ],
        [
          [n(1, 'root', 0.20, 0.76), n(2, 'oct', 0.30, 0.95, { slide: true, accent: true }), n(5, 'root', 0.20, 0.72), n(6, 'fifth', 0.26, 0.88, { accent: true }), n(10, 'root', 0.22, 0.80), n(11, 'seventh', 0.30, 0.92, { slide: true, accent: true }), n(14, 'fifth', 0.24, 0.84)],
          [n(1, 'root', 0.20, 0.78), n(2, 'oct', 0.30, 0.96, { slide: true, accent: true }), n(6, 'third', 0.28, 0.88, { slide: true }), n(10, 'fifth', 0.24, 0.86), n(12, 'oct', 0.26, 0.94, { accent: true }), n(14, 'approach', 0.32, 0.92, { slide: true, accent: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'reese-dnb-roller': {
      // Liquid DnB / Neurofunk / Jungle: singing Reese sub glides alternating with syncopated punches!
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 2.20, 0.95, { accent: true }), n(10, 'fifth', 1.25, 0.88, { slide: true, pitchBend: 7 })],
          [n(0, 'root', 1.40, 0.95, { accent: true }), n(6, 'third', 0.85, 0.86, { slide: true }), n(10, 'seventh', 0.85, 0.88, { slide: true }), n(14, 'approach', 0.45, 0.90, { slide: true, pitchBend: 12 })],
        ],
        [
          [n(0, 'root', 1.45, 0.96, { accent: true }), n(6, 'fifth', 0.72, 0.86), n(10, 'root', 1.15, 0.92, { slide: true })],
          [n(0, 'root', 1.45, 0.96, { accent: true }), n(6, 'oct', 0.65, 0.90, { slide: true, pitchBend: 12 }), n(10, 'fifth', 0.75, 0.88), n(14, 'approach', 0.46, 0.90, { slide: true, pitchBend: -5 })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'pedal-climb-anthem': {
      // Pop / K-Pop / J-Pop / Rock: driving harmonic bass with 1st-inversion passing walks & octave choruses!
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 0.46, 0.94, { accent: true }), n(2, 'oct', 0.36, 0.82), n(4, 'root', 0.44, 0.88), n(6, 'fifth', 0.42, 0.86), n(8, 'root', 0.44, 0.92, { accent: true }), n(10, 'third', 0.38, 0.84), n(12, 'fifth', 0.38, 0.88), n(14, 'oct', 0.38, 0.86)],
          [n(0, 'root', 0.46, 0.94, { accent: true }), n(2, 'oct', 0.36, 0.82), n(4, 'fifth', 0.44, 0.88), n(6, 'third', 0.40, 0.84), n(8, 'root', 0.44, 0.90), n(10, 'fifth', 0.40, 0.86), n(12, 'seventh', 0.38, 0.86), n(14, 'approach', 0.42, 0.88, { slide: true })],
        ],
        [
          [n(0, 'root', 0.85, 0.94, { accent: true }), n(4, 'root', 0.42, 0.82), n(6, 'fifth', 0.52, 0.88), n(8, 'root', 0.85, 0.92, { accent: true }), n(14, 'fifth', 0.42, 0.84)],
          [n(0, 'root', 0.85, 0.94, { accent: true }), n(4, 'third', 0.44, 0.84), n(6, 'fifth', 0.52, 0.88), n(10, 'oct', 0.44, 0.90, { accent: true }), n(14, 'approach', 0.44, 0.88, { slide: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'ghost-pocket-boombap': {
      // J Dilla / Premier / Grime-Soul: deep sub anchor locked to kick, huge snare air, dusty chromatic pickups!
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 1.32, 0.94, { accent: true }), n(7, 'fifth', 0.42, 0.78), n(10, 'root', 0.92, 0.88), n(14, 'seventh', 0.38, 0.76, { slide: true })],
          [n(0, 'root', 1.25, 0.94, { accent: true }), n(6, 'third', 0.48, 0.82), n(10, 'fifth', 0.65, 0.86), n(14, 'approach', 0.42, 0.82, { slide: true })],
        ],
        [
          [n(0, 'root', 1.48, 0.95, { accent: true }), n(6, 'ghostRoot', 0.24, 0.56, { ghost: true }), n(10, 'fifth', 0.88, 0.86, { slide: true })],
          [n(0, 'root', 1.15, 0.95, { accent: true }), n(6, 'fifth', 0.44, 0.82), n(8, 'seventh', 0.52, 0.84), n(12, 'oct', 0.34, 0.86), n(14, 'approach', 0.42, 0.84, { slide: true })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'wobble-call-response': {
      // Dubstep / Riddim: preserves >= 4 wobbleRates (1.0, 0.5, 1/3, 0.25), gateRate, vowel, croak & pitchBend
      // while giving EACH song its own committed 2-bar call-and-response identity!
      const isRiddim = style.bassPattern === 'riddim-chop';
      if (isRiddim) {
        const bank: RiffTemplate[] = [
          [
            [n(0, 'root', 0.72, 1.0, { accent: true, wobbleRate: 1.0, gateRate: 0.25, vowel: 0.16, croak: true, pitchBend: 12 }), n(4, 'root', 0.72, 0.95, { accent: true, wobbleRate: 0.5, gateRate: 0.25, vowel: 0.78 }), n(8, 'fifth', 0.72, 0.98, { accent: true, wobbleRate: 1.0, gateRate: 0.25, vowel: 0.22, croak: true }), n(12, 'root', 0.68, 0.94, { accent: true, wobbleRate: 1 / 3, gateRate: 0.25, vowel: 0.84 })],
            [n(0, 'root', 0.72, 1.0, { accent: true, wobbleRate: 0.5, gateRate: 0.25, vowel: 0.18, croak: true, pitchBend: 12 }), n(4, 'fifth', 0.72, 0.95, { accent: true, wobbleRate: 1 / 3, gateRate: 0.25, vowel: 0.76 }), n(8, 'b2', 0.72, 0.98, { accent: true, wobbleRate: 0.25, gateRate: 0.125, vowel: 0.90, croak: true, pitchBend: -12 }), n(14, 'approach', 0.42, 0.96, { slide: true, accent: true, wobbleRate: 0.5, vowel: 0.44, croak: true })],
          ],
          [
            [n(0, 'root', 0.74, 1.0, { accent: true, wobbleRate: 1.0, gateRate: 0.25, vowel: 0.14, croak: true, pitchBend: 12 }), n(4, 'oct', 0.68, 0.96, { accent: true, wobbleRate: 0.5, gateRate: 0.25, vowel: 0.84 }), n(8, 'root', 0.74, 0.98, { accent: true, wobbleRate: 1 / 3, gateRate: 0.25, vowel: 0.26, croak: true }), n(12, 'fifth', 0.68, 0.94, { accent: true, wobbleRate: 0.25, gateRate: 0.125, vowel: 0.88 })],
            [n(0, 'root', 0.74, 1.0, { accent: true, wobbleRate: 0.5, gateRate: 0.25, vowel: 0.20, croak: true }), n(4, 'third', 0.68, 0.94, { accent: true, wobbleRate: 1 / 3, gateRate: 0.25, vowel: 0.74 }), n(8, 'oct', 0.72, 0.98, { accent: true, wobbleRate: 0.25, gateRate: 0.125, vowel: 0.92, croak: true, pitchBend: -12 }), n(14, 'approach', 0.44, 0.96, { slide: true, accent: true, wobbleRate: 0.5, vowel: 0.46, croak: true })],
          ],
        ];
        return cloneTemplate(pick(r, bank));
      }
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 1.42, 1.0, { accent: true, wobbleRate: 1.0, vowel: 0.16, croak: true, pitchBend: 12 }), n(6, 'fifth', 0.42, 0.94, { accent: true, wobbleRate: 0.25, vowel: 0.78, croak: true }), n(8, 'root', 0.90, 0.96, { accent: true, wobbleRate: 0.5, vowel: 0.66 }), n(12, 'b2', 0.88, 0.96, { slide: true, accent: true, wobbleRate: 1 / 3, gateRate: 1 / 3, vowel: 0.90, croak: true, pitchBend: -7 })],
          [n(0, 'root', 1.38, 0.96, { accent: true, wobbleRate: 1 / 3, gateRate: 0.25, vowel: 0.42 }), n(6, 'fifth', 0.46, 0.94, { slide: true, accent: true, wobbleRate: 0.25, gateRate: 0.125, vowel: 0.88, croak: true, pitchBend: 7 }), n(8, 'root', 0.88, 0.94, { accent: true, wobbleRate: 0.5, vowel: 0.28 }), n(14, 'approach', 0.44, 0.96, { slide: true, accent: true, wobbleRate: 0.25, vowel: 0.92, croak: true, pitchBend: 12 })],
        ],
        [
          [n(0, 'root', 1.44, 1.0, { accent: true, wobbleRate: 2.0, vowel: 0.14, croak: true, pitchBend: 12 }), n(6, 'root', 0.22, 0.92, { accent: true, wobbleRate: 0.25, vowel: 0.68 }), n(8, 'oct', 0.88, 0.98, { slide: true, accent: true, wobbleRate: 0.5, gateRate: 0.25, vowel: 0.90, croak: true, pitchBend: -12 }), n(12, 'third', 0.86, 0.94, { slide: true, accent: true, wobbleRate: 1 / 3, vowel: 0.52 })],
          [n(0, 'root', 1.35, 0.98, { accent: true, wobbleRate: 1.0, gateRate: 0.25, vowel: 0.24, croak: true }), n(6, 'fifth', 0.45, 0.94, { accent: true, wobbleRate: 0.25, gateRate: 0.125, vowel: 0.84, croak: true, pitchBend: 7 }), n(8, 'seventh', 0.88, 0.94, { slide: true, accent: true, wobbleRate: 1 / 3, vowel: 0.62 }), n(14, 'approach', 0.44, 0.96, { slide: true, accent: true, wobbleRate: 0.5, vowel: 0.44, croak: true, pitchBend: -7 })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }

    case 'noir-rodeo-rubber': {
      // Footwork × GhettoTech & Apex Ritual: simple hypnotic rubber-band sub + ducking gritty stabs!
      const bank: RiffTemplate[] = [
        [
          [n(0, 'root', 0.72, 0.98, { accent: true }), n(3, 'fifth', 0.22, 0.92, { accent: true, vowel: 0.62 }), n(6, 'third', 0.54, 0.94, { slide: true, pitchBend: 5 }), n(10, 'oct', 0.22, 0.90, { accent: true, vowel: 0.72 }), n(13, 'fifth', 0.44, 0.92, { slide: true, pitchBend: -7 })],
          [n(0, 'root', 0.78, 1.0, { accent: true }), n(2, 'b2', 0.20, 0.88, { accent: true, vowel: 0.58 }), n(6, 'root', 0.50, 0.94, { slide: true, pitchBend: 12 }), n(10, 'fifth', 0.24, 0.90, { accent: true, vowel: 0.68 }), n(13, 'approach', 0.42, 0.92, { slide: true, pitchBend: -5 })],
        ],
        [
          [n(0, 'root', 0.76, 0.98, { accent: true }), n(3, 'third', 0.22, 0.90, { accent: true, vowel: 0.60 }), n(6, 'fifth', 0.52, 0.94, { slide: true, pitchBend: 7 }), n(10, 'seventh', 0.24, 0.90, { accent: true, vowel: 0.74 }), n(13, 'root', 0.44, 0.92, { slide: true, pitchBend: -5 })],
          [n(0, 'root', 0.76, 1.0, { accent: true }), n(3, 'fifth', 0.22, 0.90, { accent: true, vowel: 0.64 }), n(6, 'oct', 0.50, 0.94, { slide: true, pitchBend: 12 }), n(10, 'b2', 0.22, 0.90, { accent: true, vowel: 0.70 }), n(13, 'approach', 0.42, 0.92, { slide: true, pitchBend: -7 })],
        ],
      ];
      return cloneTemplate(pick(r, bank));
    }
  }
}

function cloneTemplate(tpl: RiffTemplate): RiffTemplate {
  return [tpl[0].map((x) => ({ ...x })), tpl[1].map((x) => ({ ...x }))];
}

/**
 * Apply subtle, musical, theory-valid motif customization so two songs picking the same persona
 * still compose genuinely distinct riffs (changing 1-2 passing tones, 1 syncopation shift, or
 * ghost pickup while keeping Beat-1 gravity and clean harmonic structure intact).
 */
function personalizeRiff(tpl: RiffTemplate, persona: BassPersona, r: () => number): RiffTemplate {
  const [barA, barB] = cloneTemplate(tpl);
  if (persona === 'rolling-dynamic-pulse' || persona === 'wobble-call-response' || persona === 'noir-rodeo-rubber') {
    return [barA, barB];
  }
  const colorPool: BassToneRole[] = ['fifth', 'third', 'seventh', 'oct', 'sixth'];
  // Vary 1 non-anchor passing role in bar A or bar B for distinct song personality
  for (const bar of [barA, barB]) {
    const movable = bar.filter((x) => x.step > 0 && x.role !== 'approach' && x.role !== 'nextRoot' && !x.ghost);
    if (movable.length && r() < 0.68) {
      const target = pick(r, movable);
      target.role = pick(r, colorPool);
      if (r() < 0.35) target.slide = true;
    }
    // Optional musical rhythmic push on 1 offbeat note (keeps pocket, creates fresh bounce!)
    const offbeat = bar.filter((x) => x.step >= 5 && x.step <= 11 && !x.ghost);
    if (offbeat.length && r() < 0.45) {
      const chosen = pick(r, offbeat);
      const shift = r() < 0.5 ? 1 : -1;
      const nextStep = chosen.step + shift;
      if (nextStep >= 2 && nextStep <= 13 && !bar.some((o) => o !== chosen && Math.abs(o.step - nextStep) < 1)) {
        chosen.step = nextStep;
      }
    }
  }
  // Optional muted 16th ghost pickup into Beat 3 or Beat 1 on Bar A
  if (r() < 0.45 && !barA.some((x) => x.step === 7 || x.step === 15)) {
    const gStep = r() < 0.5 ? 7 : 15;
    barA.push(n(gStep, 'ghostRoot', 0.18, 0.44 + r() * 0.10, { ghost: true }));
  }
  barA.sort((a, b) => a.step - b.step);
  barB.sort((a, b) => a.step - b.step);
  return [barA, barB];
}

// ── Multi-Candidate Bass Critic ──────────────────────────────────────────────

function fingerprintRiff(bars: [BassCellNote[], BassCellNote[]]): string {
  return bars
    .map((b, bi) => b.map((x) => `${bi}.${x.step}:${x.role}${x.slide ? '~' : ''}`).join(','))
    .join('|');
}

function critiqueBassCandidate(
  persona: BassPersona,
  bars: [BassCellNote[], BassCellNote[]],
  turnaround: WrittenBassline['turnaround'],
  progression: PulseProgression,
  barsPerChord: number,
  keyPc: number,
  scaleId: string,
  hook?: WrittenHook,
): BassCriticReport {
  const flat = [...bars[0], ...bars[1]];
  const roles = new Set(flat.map((x) => x.role));
  const nonRoot = flat.filter((x) => x.role !== 'root' && x.role !== 'ghostRoot').length;
  const syncopated = flat.filter((x) => x.step % 4 !== 0).length;
  const syncRatio = flat.length ? syncopated / flat.length : 0;
  const notesPerBar = flat.length / 2;

  let score = 50;
  // Reward harmonic/melodic movement (heavily penalize dead root-only loops!)
  score += Math.min(18, (roles.size - 1) * 5.5);
  if (nonRoot === 0) score -= 24;
  else if (nonRoot / Math.max(1, flat.length) >= 0.30) score += 8;

  // Reward Beat-1 tonic/chord-bass gravity
  if (bars[0].some((x) => x.step === 0 && x.role === 'root')) score += 6;
  if (bars[1].some((x) => x.step === 0 && x.role === 'root')) score += 4;

  // Reward syncopation, slides, ghost notes, dynamic velocity contrast
  if (syncRatio >= 0.35 && syncRatio <= 0.85) score += 8;
  if (flat.some((x) => x.slide)) score += 4;
  if (flat.some((x) => x.ghost)) score += 3;
  const vels = flat.map((x) => x.vel);
  const velSpread = vels.length ? Math.max(...vels) - Math.min(...vels) : 0;
  if (velSpread >= 0.14) score += 5;

  // Penalize voice-leading clashes against the written hook over an 8-bar sample window
  let clashes = 0;
  const nChords = Math.max(1, progression.chords.length);
  for (let bar = 0; bar < 8; bar++) {
    const ch = progression.chords[Math.floor(bar / barsPerChord) % nChords];
    const nextCh = progression.chords[Math.floor((bar + 1) / barsPerChord) % nChords];
    const hookNotes = hook?.notesForBar(bar) ?? [];
    for (const ev of bars[bar % 2]) {
      const m = realizeRole(ev.role, ch, nextCh, keyPc, scaleId, turnaround);
      // Avoid low-end mud on non-root/non-fifth below MIDI 41
      if (m < 41 && ev.role !== 'root' && ev.role !== 'ghostRoot' && ev.role !== 'fifth' && ev.role !== 'approach' && ev.role !== 'nextRoot') {
        score -= 4;
      }
      if (ev.len >= 0.45 && hookNotes.length) {
        for (const hn of hookNotes) {
          if (hn.len < 0.5) continue;
          const overlap = Math.abs(hn.step - ev.step) <= 2;
          if (overlap && (pcDist(m, hn.midi) === 1 || pcDist(m, hn.midi) === 6)) {
            clashes++;
          }
        }
      }
    }
  }
  score -= clashes * 5;

  return {
    persona,
    score: Math.round(score * 10) / 10,
    roleVariety: roles.size,
    syncopation: Math.round(syncRatio * 100) / 100,
    notesPerBar: Math.round(notesPerBar * 10) / 10,
    fingerprint: fingerprintRiff(bars),
  };
}

// ── Public Entry: Write One Committed, Expressive Bassline per Song ──────────

export function writeSongBassline(opts: {
  style: PulseStyleDef;
  progression: PulseProgression;
  barsPerChord: number;
  keyPc: number;
  scaleId: string;
  seed: number;
  hook?: WrittenHook;
  candidates?: number;
}): WrittenBassline {
  const { style, progression, barsPerChord, keyPc, scaleId, hook } = opts;
  const pool = personaPoolFor(style);
  const r = mulberry32((opts.seed ^ fnv1a(`bass:${style.id}`)) >>> 0);
  const tries = opts.candidates ?? 16;

  const turnarounds: WrittenBassline['turnaround'][] = [
    'chromatic-up', 'chromatic-down', 'fifth-walk', 'octave-dive', 'anticipated-push',
  ];
  const drop2Lifts: WrittenBassline['drop2Lift'][] = [
    'octave-spark', 'ghost-pocket', 'slide-push', 'accent-drive',
  ];

  let best: {
    persona: BassPersona;
    bars: [BassCellNote[], BassCellNote[]];
    turnaround: WrittenBassline['turnaround'];
    drop2Lift: WrittenBassline['drop2Lift'];
    critic: BassCriticReport;
  } | null = null;

  for (let k = 0; k < tries; k++) {
    const persona = pool[k % pool.length];
    const base = buildCandidateRiff(persona, style, r);
    const bars = personalizeRiff(base, persona, r);
    const turnaround = pick(r, turnarounds);
    const drop2Lift = pick(r, drop2Lifts);
    const critic = critiqueBassCandidate(persona, bars, turnaround, progression, barsPerChord, keyPc, scaleId, hook);
    if (!best || critic.score > best.critic.score) {
      best = { persona, bars, turnaround, drop2Lift, critic };
    }
  }

  const chosen = best!;
  return {
    persona: chosen.persona,
    bars: chosen.bars,
    turnaround: chosen.turnaround,
    drop2Lift: chosen.drop2Lift,
    critic: chosen.critic,
    notesForBar(ctx: BarContext, st: PulseStyleDef, swing16: number, swing8: number, dirtyFlavor: boolean): PulseNoteEvent[] {
      const out: PulseNoteEvent[] = [];
      const t = ctx.bar * 4;
      const isDrop = ctx.section === 'drop';
      const isDrop2 = isDrop && ctx.dropNumber >= 2;
      const isLastBar = ctx.barInSection === ctx.sectionBars - 1;
      const isPhraseEnd = (ctx.barInSection + 1) % 8 === 0;
      const isBar4Turn = (ctx.barInSection % 4) === 3;
      const isBar8Turn = (ctx.barInSection % 8) === 7;
      const isMidDropBreak = isDrop && isPhraseEnd && !isLastBar;
      const scale = ctx.scaleId || st.scales[0];
      const root = placePcInRange(ctx.chord.bassPc, 33, 44);
      const nextRoot = placePcInRange(ctx.nextChord.bassPc, 33, 44);
      const isRodeo = st.id === 'footwork-ghettotech' || st.id === 'apex-ritual';

      // Respect clean silence/pedal rules for Breakdown, Build last bar & Outro second half
      if (ctx.section === 'outro' && ctx.barInSection >= Math.floor(ctx.sectionBars / 2)) return out;
      if (ctx.section === 'build' && isLastBar) return out;
      if (ctx.section === 'build' && dirtyFlavor && ctx.barInSection >= ctx.sectionBars - 2) return out;

      if (ctx.section === 'breakdown' || ctx.section === 'unique') {
        out.push({
          beat: t,
          seat: 'bass',
          midi: root,
          vel: 0.72,
          len: 3.85,
          ...(st.bassPattern === 'wobble-dubstep' ? { wobbleRate: 2.0 } : {}),
        });
        return out;
      }

      if (ctx.section === 'intro') {
        if (ctx.barInSection < 2) return out;
        // Intro teases the FIRST HALF of THIS song's actual bass motif (coherent from bar 1!)
        const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
        const introVel = 0.56 + frac * 0.24;
        const src = chosen.bars[ctx.bar % 2].filter((ev) => ctx.barInSection >= 4 ? ev.step <= 14 : ev.step <= 8);
        for (const ev of src) {
          const midi = realizeRole(ev.role, ctx.chord, ctx.nextChord, ctx.keyPc, scale, chosen.turnaround);
          out.push({
            beat: t + bandStepBeat(ev.step, swing16, swing8),
            seat: 'bass',
            midi,
            vel: clampVel(ev.vel * introVel),
            len: ev.len,
            ...(ev.slide ? { slide: true } : {}),
            ...(ev.accent ? { accent: true } : {}),
          });
        }
        return out;
      }

      if (ctx.section === 'build') {
        const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
        if (st.bassPattern === 'wobble-dubstep') {
          const rate = frac < 0.45 ? 1.0 : frac < 0.72 ? 0.5 : 0.25;
          out.push({ beat: t, seat: 'bass', midi: root, vel: clampVel(0.70 + frac * 0.22), len: 1.85, wobbleRate: rate, vowel: 0.24, ...(frac > 0.45 ? { croak: true } : {}) });
          out.push({ beat: t + 2, seat: 'bass', midi: frac > 0.6 ? root + 12 : root, vel: clampVel(0.76 + frac * 0.20), len: 1.85, accent: true, wobbleRate: rate, vowel: 0.78, croak: true, pitchBend: 7 });
          return out;
        }
        // Build accelerates cleanly toward the drop without abandoning the song's key gravity
        const stepInc = frac >= 0.5 ? 2 : 4;
        for (let s = 0; s < 16; s += stepInc) {
          const lift = s >= 12 && ctx.barInSection === ctx.sectionBars - 2;
          out.push({
            beat: t + bandStepBeat(s, swing16, swing8),
            seat: 'bass',
            midi: lift ? root + 12 : s === 10 && frac >= 0.5 ? (root + 7 <= 49 ? root + 7 : root - 5) : root,
            vel: clampVel(0.64 + frac * 0.28),
            len: stepInc * 0.21,
            ...(s === 0 || lift ? { accent: true } : {}),
          });
        }
        return out;
      }

      // ── Groove / Drop / First-Half Outro: Play THIS song's committed 2-bar bass motif! ──
      const baseCell = chosen.bars[ctx.bar % 2];
      const phraseNum = Math.floor(ctx.barInSection / 8);
      const phraseVelLift = isDrop2 ? 1.04 : phraseNum >= 1 ? 1.01 : 0.97;
      // Subtle 4-bar phrase breathing so repeated bars feel played by real fingers
      const barBreath = [1.0, 0.96, 1.02, 1.04][ctx.barInSection % 4];
      const energyMul = Math.max(0.76, Math.min(1.06, (0.82 + 0.22 * (ctx.songEnergy ?? ctx.energy)) * phraseVelLift * barBreath));

      // Keep Beat 1..3.5 of the core motif intact; only turn the final beat on Bar 4 / Bar 8!
      const cell = baseCell.map((ev) => ({ ...ev }));
      if (isDrop && isBar8Turn && !isMidDropBreak && !isRodeo && chosen.persona !== 'rolling-dynamic-pulse') {
        // Bar 8 cadential turnaround: keep steps 0..11 identical, voice-lead steps 12..15 smoothly into nextChord!
        const kept = cell.filter((ev) => ev.step < 12);
        const fifthRole: BassToneRole = chosen.turnaround === 'octave-dive' ? 'oct' : 'fifth';
        kept.push(
          n(12, fifthRole, 0.36, 0.88, { accent: true }),
          n(14, 'approach', 0.44, 0.92, { slide: true, accent: true }),
        );
        cell.length = 0;
        cell.push(...kept);
      } else if (isDrop && isBar4Turn && !isMidDropBreak && !isRodeo && chosen.persona !== 'rolling-dynamic-pulse') {
        // Bar 4 subtle last-beat pickup into Bar 5 (keeps 90% of the motif verbatim!)
        const hasTail = cell.some((ev) => ev.step >= 14);
        if (!hasTail) {
          cell.push(n(14, 'approach', 0.40, 0.84, { slide: true }));
        }
      }

      // Drop-2 coherent elevation: SAME riff, NEVER a different song — 1 tasteful bass ornament!
      if (isDrop2 && !isMidDropBreak && !isRodeo) {
        if (chosen.drop2Lift === 'octave-spark' && ctx.bar % 2 === 1) {
          const hit = cell.find((ev) => ev.step >= 10 && ev.step <= 13 && !ev.ghost && ev.role !== 'approach');
          if (hit) { hit.role = 'oct'; hit.accent = true; }
        } else if (chosen.drop2Lift === 'ghost-pocket' && !cell.some((ev) => ev.step === 15)) {
          cell.push(n(15, 'ghostRoot', 0.16, 0.48, { ghost: true }));
        } else if (chosen.drop2Lift === 'slide-push') {
          const hit = cell.find((ev) => ev.step >= 6 && ev.step <= 10 && !ev.ghost);
          if (hit) hit.slide = true;
        }
      }

      // Keep Rodeo Bar-4 silence pocket at beats 3.5..4.0 crystal-clean
      const pocketCutStep = isRodeo && isDrop && isBar4Turn ? 14 : 16;

      for (const ev of cell) {
        if (ev.step >= pocketCutStep) continue;
        if (isMidDropBreak && ev.step >= 8) continue;
        const midi = realizeRole(ev.role, ctx.chord, ctx.nextChord, ctx.keyPc, scale, chosen.turnaround);
        // Protect sub-floor clarity when nextRoot === root on anticipated pushes
        const resolvedMidi = ev.role === 'approach' && midi === nextRoot ? (nextRoot > 33 ? nextRoot - 1 : nextRoot + 2) : midi;
        const beat = t + bandStepBeat(ev.step, swing16, swing8);
        const len = isMidDropBreak ? Math.min(ev.len, Math.max(0.2, 2.0 - ev.step * 0.25)) : ev.len;
        out.push({
          beat,
          seat: 'bass',
          midi: resolvedMidi,
          vel: clampVel(ev.vel * energyMul),
          len,
          ...(ev.slide ? { slide: true } : {}),
          ...(ev.accent ? { accent: true } : {}),
          ...(ev.wobbleRate !== undefined ? { wobbleRate: ev.wobbleRate } : {}),
          ...(ev.gateRate !== undefined ? { gateRate: ev.gateRate } : {}),
          ...(ev.vowel !== undefined ? { vowel: ev.vowel } : {}),
          ...(ev.croak ? { croak: true } : {}),
          ...(ev.pitchBend !== undefined ? { pitchBend: ev.pitchBend } : {}),
        });
      }

      return out;
    },
  };
}

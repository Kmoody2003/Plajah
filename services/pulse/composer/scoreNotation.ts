// Pulse 8.3 — Musical Notation & Expressive Score Realization Engine.
//
// Bridges music-notation thinking (phrasing slurs, breath marks, dynamic hairpins `p < mf < f > mp`,
// articulations `legato / tenuto / staccato / marcato / scoop / fall / arpeggiato`, functional
// harmonic melody degrees, prepared inner-voice suspensions `4→3` / `9→8`, and idiomatic instrument
// writing) directly into Pulse's MIDI & 3-axis MPE stream (`PulseNoteEvent`).
//
// Why this exists:
//   Random-walk pitch selection + repeated static block chords always sound mechanical, even on
//   world-class physical instruments. Writing phrases FIRST as intentional musical notation —
//   with chord-functional singing lines, breath rests, voice-led suspensions, dynamic hairpins,
//   and idiomatic keyboard/string/guitar/horn articulations — produces cohesive, human, Suno-grade
//   musicality with zero random-note drift and 100% deterministic shared drops!

import { scalePitchClasses } from '../../melos/theory';
import type {
  DynamicMark,
  HairpinMark,
  NoteArticulation,
  PulseNoteEvent,
  PulseSeatId,
  PulseSectionKind,
  SlurRole,
} from '../algorithms';
import type { PulseProgression, ResolvedChord } from '../harmony';
import type { SeatRecipe } from '../styles';
import type { HookEvent, HookFamily } from './hookWriter';

export type HarmonicPitchRole =
  | 'chord1'      // chord root
  | 'chord3'      // chord 3rd (warmest expressive tone)
  | 'chord5'      // chord 5th (open soaring tone)
  | 'chord7'      // chord 7th (soulful colour — short/moving notes)
  | 'chord9'      // scale 9th (yearning lyrical colour)
  | 'sus4'        // suspended 4th resolving down by step to 3rd
  | 'approachUp'  // diatonic lower approach note resolving UP by step into next note
  | 'approachDown'// diatonic upper approach note resolving DOWN by step into next note
  | 'passing'     // diatonic passing tone bridging previous and next chord tones
  | 'neighborUp'; // diatonic upper neighbor stepping back down to anchor

export interface ScoreMelodyTone {
  /** Bar index 0..3 inside the 4-bar phrase sentence. */
  bar: number;
  /** 16th-note step 0..15 inside the bar. */
  step: number;
  /** Notated duration in beats. */
  len: number;
  /** Functional pitch role resolved against the bar's live chord & scale (ZERO random pitch noise!). */
  role: HarmonicPitchRole;
  /** Relative register offset in semitones around the phrase center (-5..+9). */
  reg?: number;
  /** Explicit musical articulation. */
  art: NoteArticulation;
  /** Explicit phrasing slur position. */
  slur?: SlurRole;
  /** Explicit dynamic hairpin. */
  hairpin?: HairpinMark;
  /** Dynamic marking. */
  dyn: DynamicMark;
  /** True when this note is the phrase's intentional signature leap / climax. */
  peak?: boolean;
  /** Optional grace-note scoop/flick before this note (diatonic lower neighbor or blue 3rd). */
  grace?: 'lower' | 'blue3';
  /** Legato portamento slide into this note. */
  slide?: boolean;
}

export interface SongwriterPhraseBlueprint {
  id: string;
  label: string;
  families: HookFamily[];
  /** 4-bar antecedent sentence; bars 4–7 are realized as a musically linked consequent with climax & tonic cadence! */
  notes: readonly ScoreMelodyTone[];
  /** Optional bar-6 climax lift in semitones (default +2..+3). */
  consequentPeakLift: number;
}

export const DYNAMIC_VEL: Record<DynamicMark, number> = {
  pp: 0.40,
  p: 0.54,
  mp: 0.67,
  mf: 0.79,
  f: 0.89,
  ff: 0.96,
};

// ── Curated 4-Bar Songwriter Melodic Sentences (Real Phrasing, Slurs, Breaths & Cadences) ────────
// Each blueprint encodes a complete, emotionally coherent 4-bar musical sentence:
//   • Bar 0: Recognizable singing Call motif with slur arc & pickup/downbeat anchor
//   • Bar 1: Natural breath rest + gentle answering sigh on the chord's guide tones
//   • Bar 2: Related thematic sequence climbing to ONE clear emotional peak (`peak: true`, `<`)
//   • Bar 3: Stepwise vocal cadence resolving open on 3rd/5th (Phrase 1) and closed on Tonic (Phrase 2)

export const SONGWRITER_PHRASES: readonly SongwriterPhraseBlueprint[] = [
  // 1. Soaring Pop / House Vocal Anthem ("Yearning Arch")
  {
    id: 'vocal-yearning-arch',
    label: 'Yearning Vocal Arch',
    families: ['anthem', 'melodic', 'house'],
    consequentPeakLift: 3,
    notes: [
      // Bar 0: Pickup scoop -> singing 3rd -> warm step up to 5th (slurred) -> breath!
      { bar: 0, step: 0, len: 0.75, role: 'chord3', reg: 0, art: 'scoop', slur: 'start', dyn: 'mf', grace: 'lower' },
      { bar: 0, step: 3, len: 0.50, role: 'approachUp', reg: 2, art: 'legato', slur: 'mid', dyn: 'mp' },
      { bar: 0, step: 6, len: 1.50, role: 'chord5', reg: 4, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
      // Bar 1: Breath on Beat 1 -> soulful descending sigh (5 -> 4 -> 3)
      { bar: 1, step: 4, len: 0.50, role: 'chord5', reg: 3, art: 'legato', slur: 'start', dyn: 'mp' },
      { bar: 1, step: 6, len: 0.50, role: 'approachDown', reg: 2, art: 'legato', slur: 'mid', dyn: 'mp' },
      { bar: 1, step: 8, len: 1.50, role: 'chord3', reg: 0, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
      // Bar 2: Same opening rhythm, soaring signature leap to emotional climax!
      { bar: 2, step: 0, len: 0.75, role: 'chord5', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 2, step: 3, len: 0.50, role: 'approachUp', reg: 6, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 6, len: 1.75, role: 'chord1', reg: 9, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Tender stepwise vocal descent to cadence
      { bar: 3, step: 2, len: 0.50, role: 'approachDown', reg: 6, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 4, len: 0.50, role: 'chord5', reg: 4, art: 'legato', slur: 'mid', dyn: 'mp', slide: true },
      { bar: 3, step: 8, len: 1.75, role: 'chord3', reg: 1, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 2. Deep House / Neo-Soul Syncopated Groove Hook ("Velvet Push")
  {
    id: 'house-velvet-push',
    label: 'Velvet Syncopated Push',
    families: ['house', 'melodic'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 2, len: 0.50, role: 'chord3', reg: 0, art: 'scoop', slur: 'start', dyn: 'mf', grace: 'blue3' },
      { bar: 0, step: 6, len: 1.00, role: 'chord5', reg: 4, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
      { bar: 0, step: 14, len: 0.50, role: 'approachUp', reg: 2, art: 'legato', slur: 'start', dyn: 'mp' },
      // Bar 1: Lands on anticipated chord tone, breathes cleanly on Beats 3–4
      { bar: 1, step: 0, len: 1.25, role: 'chord3', reg: 1, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
      { bar: 1, step: 6, len: 0.75, role: 'chord1', reg: -2, art: 'staccato', dyn: 'mp' },
      // Bar 2: Syncopated climb echoing Bar 0's hook rhythm
      { bar: 2, step: 2, len: 0.50, role: 'chord5', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 2, step: 6, len: 1.25, role: 'chord3', reg: 8, art: 'tenuto', slur: 'mid', hairpin: 'cresc', dyn: 'ff', peak: true, grace: 'lower' },
      { bar: 2, step: 12, len: 0.75, role: 'approachDown', reg: 6, art: 'legato', slur: 'end', dyn: 'mf', slide: true },
      // Bar 3: Warm resolving turnaround
      { bar: 3, step: 0, len: 0.50, role: 'chord5', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 6, len: 1.75, role: 'chord3', reg: 0, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 3. Afterlife / Melodic Techno Hypnotic Horizon ("Cathedral Horizon")
  {
    id: 'melodic-cathedral-horizon',
    label: 'Cathedral Horizon Arc',
    families: ['melodic', 'anthem'],
    consequentPeakLift: 3,
    notes: [
      { bar: 0, step: 0, len: 1.50, role: 'chord1', reg: 0, art: 'tenuto', slur: 'start', hairpin: 'swell', dyn: 'mf' },
      { bar: 0, step: 6, len: 1.25, role: 'chord5', reg: 6, art: 'tenuto', slur: 'end', hairpin: 'cresc', dyn: 'f', slide: true },
      // Bar 1: Spacious breath -> poignant suspended upper tone resolving down
      { bar: 1, step: 4, len: 0.75, role: 'sus4', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 1, step: 8, len: 1.75, role: 'chord3', reg: 2, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mp', slide: true },
      // Bar 2: Echoes Bar 0's signature interval higher toward the horizon
      { bar: 2, step: 0, len: 1.25, role: 'chord3', reg: 3, art: 'tenuto', slur: 'start', dyn: 'mf' },
      { bar: 2, step: 6, len: 2.00, role: 'chord5', reg: 9, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true },
      // Bar 3: Long noble stepwise resolution
      { bar: 3, step: 4, len: 0.75, role: 'approachDown', reg: 6, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
      { bar: 3, step: 8, len: 2.00, role: 'chord1', reg: 0, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 4. Soulful R&B / Gospel Call-and-Response ("Midnight Confession")
  {
    id: 'soul-midnight-confession',
    label: 'Midnight Call & Confession',
    families: ['house', 'melodic', 'flute'],
    consequentPeakLift: 2,
    notes: [
      // Bar 0: Intimate 3-note soulful pickup into sustained 3rd
      { bar: 0, step: 0, len: 0.45, role: 'chord1', reg: -2, art: 'scoop', slur: 'start', dyn: 'mp' },
      { bar: 0, step: 2, len: 0.45, role: 'passing', reg: 0, art: 'legato', slur: 'mid', dyn: 'mf' },
      { bar: 0, step: 4, len: 1.25, role: 'chord3', reg: 2, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f', grace: 'blue3' },
      { bar: 0, step: 12, len: 0.75, role: 'chord5', reg: 5, art: 'legato', dyn: 'mf' },
      // Bar 1: Gentle breath space (lets Rhodes/B3/strings answer!) + closing sigh
      { bar: 1, step: 6, len: 1.50, role: 'chord3', reg: 2, art: 'fall', hairpin: 'dim', dyn: 'mp' },
      // Bar 2: Emotional lift using Bar 0's signature 3-note pickup
      { bar: 2, step: 0, len: 0.45, role: 'chord3', reg: 2, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 2, step: 2, len: 0.45, role: 'chord5', reg: 5, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 4, len: 1.75, role: 'chord1', reg: 9, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Warm step-down cadence
      { bar: 3, step: 0, len: 0.50, role: 'approachDown', reg: 6, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 3, len: 0.50, role: 'chord5', reg: 4, art: 'legato', slur: 'mid', dyn: 'mp', slide: true },
      { bar: 3, step: 6, len: 2.00, role: 'chord3', reg: 1, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 5. Euphoric Mainstage / Piano-House / Trance Hook ("Hands-Up Skyward")
  {
    id: 'anthem-hands-up-skyward',
    label: 'Hands-Up Skyward Anthem',
    families: ['anthem', 'house'],
    consequentPeakLift: 3,
    notes: [
      { bar: 0, step: 0, len: 0.75, role: 'chord5', reg: 4, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 0, step: 3, len: 0.50, role: 'chord3', reg: 1, art: 'legato', slur: 'mid', dyn: 'mf' },
      { bar: 0, step: 6, len: 1.00, role: 'chord5', reg: 4, art: 'tenuto', slur: 'end', dyn: 'f' },
      { bar: 0, step: 12, len: 0.75, role: 'approachUp', reg: 6, art: 'legato', dyn: 'mf' },
      // Bar 1: Resolves upward on Beat 1, rings bright
      { bar: 1, step: 0, len: 1.50, role: 'chord1', reg: 8, art: 'tenuto', hairpin: 'swell', dyn: 'f' },
      { bar: 1, step: 8, len: 0.75, role: 'chord5', reg: 4, art: 'legato', dyn: 'mf' },
      { bar: 1, step: 12, len: 0.75, role: 'chord3', reg: 1, art: 'staccato', dyn: 'mp' },
      // Bar 2: Climbs higher with the EXACT anthem syncopation!
      { bar: 2, step: 0, len: 0.75, role: 'chord5', reg: 5, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 3, len: 0.50, role: 'approachUp', reg: 7, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 6, len: 1.75, role: 'chord3', reg: 10, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true },
      // Bar 3: Clean stepwise landing
      { bar: 3, step: 0, len: 0.75, role: 'chord1', reg: 8, art: 'legato', slur: 'start', dyn: 'f' },
      { bar: 3, step: 4, len: 0.50, role: 'approachDown', reg: 6, art: 'legato', slur: 'mid', dyn: 'mf' },
      { bar: 3, step: 8, len: 2.00, role: 'chord5', reg: 4, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 6. Disco / Funk / French-House Horn & Synth Riff ("Paris Strut")
  {
    id: 'house-paris-strut',
    label: 'Paris Funk Strut',
    families: ['house', 'anthem'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 0, len: 0.40, role: 'chord1', reg: 0, art: 'staccato', dyn: 'f' },
      { bar: 0, step: 3, len: 0.40, role: 'chord3', reg: 3, art: 'marcato', dyn: 'f', grace: 'blue3' },
      { bar: 0, step: 6, len: 0.85, role: 'chord5', reg: 6, art: 'tenuto', hairpin: 'swell', dyn: 'f' },
      { bar: 0, step: 14, len: 0.35, role: 'approachUp', reg: 4, art: 'ghost', dyn: 'mp' },
      // Bar 1: Crisp funk pocket + breathing space on Beats 3–4
      { bar: 1, step: 0, len: 0.50, role: 'chord5', reg: 5, art: 'marcato', dyn: 'f' },
      { bar: 1, step: 4, len: 0.90, role: 'chord3', reg: 2, art: 'tenuto', hairpin: 'dim', dyn: 'mf' },
      // Bar 2: Strut climbs to the bright octave/9th punch
      { bar: 2, step: 0, len: 0.40, role: 'chord3', reg: 3, art: 'staccato', dyn: 'f' },
      { bar: 2, step: 3, len: 0.40, role: 'chord5', reg: 6, art: 'marcato', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 6, len: 1.15, role: 'chord1', reg: 10, art: 'marcato', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      { bar: 2, step: 12, len: 0.50, role: 'chord5', reg: 6, art: 'staccato', dyn: 'mf' },
      // Bar 3: Tight pocket cadence
      { bar: 3, step: 2, len: 0.50, role: 'approachDown', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 6, len: 1.50, role: 'chord3', reg: 2, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 7. Expressive Flute / Sax / World Singing Line ("Silk Breath")
  {
    id: 'flute-silk-breath',
    label: 'Silk Breath Cantabile',
    families: ['flute', 'melodic'],
    consequentPeakLift: 3,
    notes: [
      { bar: 0, step: 0, len: 0.75, role: 'chord5', reg: 3, art: 'scoop', slur: 'start', dyn: 'mf', grace: 'lower' },
      { bar: 0, step: 4, len: 0.50, role: 'neighborUp', reg: 5, art: 'legato', slur: 'mid', dyn: 'mp' },
      { bar: 0, step: 6, len: 1.50, role: 'chord5', reg: 3, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
      // Bar 1: Breathing sigh down to chord 3rd
      { bar: 1, step: 2, len: 0.50, role: 'approachDown', reg: 2, art: 'legato', slur: 'start', dyn: 'mp' },
      { bar: 1, step: 6, len: 1.75, role: 'chord3', reg: 0, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
      // Bar 2: Expressive leap upward with grace ornament
      { bar: 2, step: 0, len: 0.75, role: 'chord3', reg: 1, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 2, step: 4, len: 1.75, role: 'chord1', reg: 9, art: 'tenuto', slur: 'mid', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      { bar: 2, step: 12, len: 0.75, role: 'approachDown', reg: 7, art: 'legato', slur: 'end', dyn: 'mf', slide: true },
      // Bar 3: Graceful stepwise cadence
      { bar: 3, step: 0, len: 0.50, role: 'chord5', reg: 5, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 4, len: 0.50, role: 'approachDown', reg: 3, art: 'legato', slur: 'mid', dyn: 'mp', slide: true },
      { bar: 3, step: 8, len: 1.75, role: 'chord1', reg: 0, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 8. Dark Club / Razor / Noir Rodeo Punch ("Shadow Call")
  {
    id: 'razor-shadow-call',
    label: 'Shadow Call & Answer',
    families: ['razor', 'house'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 0, len: 0.45, role: 'chord1', reg: 0, art: 'marcato', dyn: 'f' },
      { bar: 0, step: 6, len: 0.75, role: 'chord3', reg: 3, art: 'tenuto', dyn: 'f', slide: true },
      { bar: 0, step: 14, len: 0.35, role: 'chord5', reg: 6, art: 'staccato', dyn: 'mf' },
      // Bar 1: Dramatic space for drums/bass to slam!
      { bar: 1, step: 6, len: 0.65, role: 'chord1', reg: 0, art: 'marcato', dyn: 'mf' },
      // Bar 2: Urgent rising answer with climax stab
      { bar: 2, step: 0, len: 0.45, role: 'chord3', reg: 3, art: 'marcato', dyn: 'f' },
      { bar: 2, step: 6, len: 0.90, role: 'chord5', reg: 8, art: 'marcato', hairpin: 'cresc', dyn: 'ff', peak: true, grace: 'lower' },
      { bar: 2, step: 14, len: 0.35, role: 'approachDown', reg: 6, art: 'staccato', dyn: 'mf' },
      // Bar 3: Clean dark resolution
      { bar: 3, step: 0, len: 0.45, role: 'chord3', reg: 3, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 6, len: 1.25, role: 'chord1', reg: 0, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'f' },
    ],
  },
  // 9. Hypnotic 303 Acid / Electro Groove Riff ("Warehouse 303")
  {
    id: 'acid-warehouse-groove',
    label: 'Warehouse 303 Sequence',
    families: ['acid'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 0, len: 0.28, role: 'chord1', reg: -3, art: 'marcato', dyn: 'f' },
      { bar: 0, step: 3, len: 0.26, role: 'chord1', reg: 9, art: 'legato', dyn: 'mf', slide: true },
      { bar: 0, step: 6, len: 0.28, role: 'chord3', reg: 0, art: 'staccato', dyn: 'mp' },
      { bar: 0, step: 8, len: 0.28, role: 'chord5', reg: 4, art: 'marcato', dyn: 'f' },
      { bar: 0, step: 11, len: 0.26, role: 'chord7', reg: 7, art: 'legato', dyn: 'mf', slide: true },
      { bar: 0, step: 14, len: 0.28, role: 'chord5', reg: 4, art: 'staccato', dyn: 'mp' },
      // Bar 1: Answers with hypnotic octave dip
      { bar: 1, step: 0, len: 0.28, role: 'chord1', reg: -3, art: 'marcato', dyn: 'f' },
      { bar: 1, step: 3, len: 0.26, role: 'chord3', reg: 0, art: 'staccato', dyn: 'mp' },
      { bar: 1, step: 6, len: 0.38, role: 'chord5', reg: 4, art: 'marcato', dyn: 'f', slide: true },
      { bar: 1, step: 10, len: 0.26, role: 'approachDown', reg: 2, art: 'ghost', dyn: 'mp' },
      { bar: 1, step: 12, len: 0.34, role: 'chord1', reg: -3, art: 'marcato', dyn: 'f' },
      // Bar 2: Filter-opening peak sequence
      { bar: 2, step: 0, len: 0.28, role: 'chord1', reg: -3, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 3, len: 0.26, role: 'chord5', reg: 4, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f', slide: true },
      { bar: 2, step: 6, len: 0.34, role: 'chord1', reg: 10, art: 'marcato', slur: 'end', hairpin: 'cresc', dyn: 'ff', peak: true },
      { bar: 2, step: 10, len: 0.26, role: 'chord7', reg: 7, art: 'legato', dyn: 'mf', slide: true },
      { bar: 2, step: 12, len: 0.28, role: 'chord5', reg: 4, art: 'staccato', dyn: 'mf' },
      { bar: 2, step: 14, len: 0.28, role: 'chord3', reg: 0, art: 'staccato', dyn: 'mp' },
      // Bar 3: Turnaround back to root
      { bar: 3, step: 0, len: 0.28, role: 'chord1', reg: -3, art: 'marcato', dyn: 'f' },
      { bar: 3, step: 4, len: 0.28, role: 'chord5', reg: 4, art: 'staccato', dyn: 'mf' },
      { bar: 3, step: 8, len: 0.42, role: 'chord3', reg: 0, art: 'marcato', dyn: 'f', slide: true },
      { bar: 3, step: 14, len: 0.28, role: 'approachUp', reg: -1, art: 'ghost', dyn: 'mp' },
    ],
  },
  // 10. Intimate Emotional Piano/Synth Ballad Line ("Golden Hour")
  {
    id: 'melodic-golden-hour',
    label: 'Golden Hour Cantabile',
    families: ['melodic', 'anthem', 'flute'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 0, len: 1.25, role: 'chord3', reg: 0, art: 'tenuto', slur: 'start', hairpin: 'swell', dyn: 'mf' },
      { bar: 0, step: 6, len: 0.50, role: 'passing', reg: 2, art: 'legato', slur: 'mid', dyn: 'mp' },
      { bar: 0, step: 8, len: 1.50, role: 'chord5', reg: 4, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
      // Bar 1: Echoes down a step with tender breath
      { bar: 1, step: 0, len: 0.75, role: 'chord9', reg: 2, art: 'legato', slur: 'start', dyn: 'mp' },
      { bar: 1, step: 4, len: 1.75, role: 'chord1', reg: 0, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
      // Bar 2: Soaring heartfelt climb
      { bar: 2, step: 0, len: 0.75, role: 'chord5', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 2, step: 4, len: 0.50, role: 'approachUp', reg: 6, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 6, len: 2.00, role: 'chord3', reg: 9, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Lingering resolution
      { bar: 3, step: 2, len: 0.75, role: 'chord1', reg: 7, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
      { bar: 3, step: 6, len: 2.00, role: 'chord5', reg: 4, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 11. Festival Euphoric Dotted-8th Pluck Anthem ("Ibiza Sunrise")
  {
    id: 'anthem-ibiza-sunrise',
    label: 'Ibiza Sunrise Dotted Anthem',
    families: ['anthem', 'house'],
    consequentPeakLift: 3,
    notes: [
      { bar: 0, step: 0, len: 0.65, role: 'chord1', reg: 0, art: 'marcato', dyn: 'f' },
      { bar: 0, step: 4, len: 0.65, role: 'chord3', reg: 3, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 0, step: 10, len: 1.25, role: 'chord5', reg: 6, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
      // Bar 1: Dotted-8th answer suspended into breath
      { bar: 1, step: 2, len: 0.65, role: 'chord9', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 1, step: 8, len: 1.50, role: 'chord3', reg: 2, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mp' },
      // Bar 2: Signature soaring leap over dotted rhythm
      { bar: 2, step: 0, len: 0.65, role: 'chord3', reg: 4, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 4, len: 0.65, role: 'chord5', reg: 7, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 10, len: 1.50, role: 'chord1', reg: 11, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true },
      // Bar 3: Crisp vocal step-down
      { bar: 3, step: 2, len: 0.50, role: 'approachDown', reg: 8, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 6, len: 0.50, role: 'chord5', reg: 5, art: 'legato', slur: 'mid', dyn: 'mf' },
      { bar: 3, step: 10, len: 1.50, role: 'chord3', reg: 2, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 12. Driving Uplifting Trance Counter-Ascent ("Starlight Climb")
  {
    id: 'anthem-starlight-climb',
    label: 'Starlight Ascending Hook',
    families: ['anthem', 'melodic'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 2, len: 0.50, role: 'chord5', reg: 2, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 0, step: 6, len: 0.75, role: 'chord1', reg: 5, art: 'tenuto', slur: 'mid', dyn: 'f' },
      { bar: 0, step: 10, len: 1.00, role: 'chord3', reg: 7, art: 'tenuto', slur: 'end', hairpin: 'cresc', dyn: 'f' },
      // Bar 1: Gentle pullback breath
      { bar: 1, step: 0, len: 1.00, role: 'approachDown', reg: 5, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 1, step: 6, len: 1.50, role: 'chord5', reg: 3, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mp' },
      // Bar 2: Climactic soaring crest
      { bar: 2, step: 2, len: 0.50, role: 'chord1', reg: 6, art: 'legato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 6, len: 0.75, role: 'chord3', reg: 8, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 10, len: 1.50, role: 'chord5', reg: 11, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Radiant resolution
      { bar: 3, step: 4, len: 0.50, role: 'chord3', reg: 7, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
      { bar: 3, step: 8, len: 1.75, role: 'chord1', reg: 4, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 13. Cinematic Vocal-Chop / Future-Bass Emotional Surge ("Neon Halo")
  {
    id: 'anthem-neon-halo',
    label: 'Neon Halo Surge',
    families: ['anthem', 'house', 'melodic'],
    consequentPeakLift: 3,
    notes: [
      { bar: 0, step: 0, len: 1.00, role: 'chord5', reg: 4, art: 'scoop', slur: 'start', dyn: 'f', grace: 'lower' },
      { bar: 0, step: 6, len: 0.50, role: 'chord3', reg: 1, art: 'staccato', dyn: 'mf' },
      { bar: 0, step: 12, len: 0.75, role: 'chord1', reg: -1, art: 'legato', slur: 'end', dyn: 'mp' },
      // Bar 1: Syncopated lift answering Bar 0
      { bar: 1, step: 2, len: 0.75, role: 'chord3', reg: 2, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 1, step: 6, len: 1.50, role: 'chord5', reg: 5, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
      // Bar 2: Emotional peak burst
      { bar: 2, step: 0, len: 1.25, role: 'chord1', reg: 10, art: 'tenuto', slur: 'start', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      { bar: 2, step: 8, len: 0.50, role: 'approachDown', reg: 8, art: 'legato', slur: 'mid', dyn: 'f' },
      { bar: 2, step: 12, len: 0.75, role: 'chord5', reg: 5, art: 'legato', slur: 'end', dyn: 'mf' },
      // Bar 3: Clean breathing close
      { bar: 3, step: 2, len: 0.50, role: 'approachDown', reg: 3, art: 'legato', slur: 'start', dyn: 'mp' },
      { bar: 3, step: 6, len: 2.00, role: 'chord3', reg: 1, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 14. Neo-Soul / Jazz Conversational 9th Turn ("Velvet Turn")
  {
    id: 'neosoul-velvet-turn',
    label: 'Neo-Soul Velvet 9th Turn',
    families: ['house', 'melodic', 'flute'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 2, len: 0.50, role: 'chord9', reg: 2, art: 'scoop', slur: 'start', dyn: 'mp', grace: 'blue3' },
      { bar: 0, step: 4, len: 1.25, role: 'chord3', reg: 0, art: 'tenuto', slur: 'mid', hairpin: 'swell', dyn: 'mf' },
      { bar: 0, step: 10, len: 0.75, role: 'chord5', reg: 4, art: 'legato', slur: 'end', dyn: 'mf', slide: true },
      // Bar 1: Conversational breath on Beats 1 & 4 -> warm vocal sigh
      { bar: 1, step: 2, len: 0.50, role: 'approachDown', reg: 2, art: 'legato', slur: 'start', dyn: 'mp' },
      { bar: 1, step: 4, len: 1.50, role: 'chord1', reg: -1, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
      // Bar 2: Syncopated lift to soulful crest
      { bar: 2, step: 2, len: 0.50, role: 'chord3', reg: 2, art: 'legato', slur: 'start', dyn: 'mf', grace: 'lower' },
      { bar: 2, step: 6, len: 0.50, role: 'chord5', reg: 5, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 8, len: 1.75, role: 'chord1', reg: 9, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Tender gospel-jazz settling cadence
      { bar: 3, step: 2, len: 0.50, role: 'approachDown', reg: 6, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
      { bar: 3, step: 4, len: 0.50, role: 'chord5', reg: 4, art: 'legato', slur: 'mid', dyn: 'mp' },
      { bar: 3, step: 8, len: 1.75, role: 'chord3', reg: 1, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 15. Afro / Organic / Latin Hypnotic Sway ("Sunset Call")
  {
    id: 'afro-sunset-call',
    label: 'Afro Sunset Dotted Sway',
    families: ['house', 'melodic', 'flute'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 0, len: 0.70, role: 'chord5', reg: 4, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 0, step: 6, len: 0.70, role: 'chord3', reg: 1, art: 'legato', slur: 'mid', dyn: 'mf' },
      { bar: 0, step: 12, len: 0.90, role: 'chord5', reg: 4, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
      // Bar 1: Hypnotic open air on Beat 1 -> playful answer
      { bar: 1, step: 2, len: 0.50, role: 'passing', reg: 2, art: 'legato', slur: 'start', dyn: 'mp' },
      { bar: 1, step: 4, len: 1.40, role: 'chord1', reg: -1, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
      // Bar 2: Dotted-8th ecstatic ascent
      { bar: 2, step: 0, len: 0.70, role: 'chord3', reg: 3, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 6, len: 0.70, role: 'chord5', reg: 6, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 10, len: 1.50, role: 'chord1', reg: 10, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Warm resolving landing
      { bar: 3, step: 6, len: 0.50, role: 'approachDown', reg: 6, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 8, len: 1.80, role: 'chord5', reg: 4, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 16. Dark Club / Cinema Noir Brooding Hook ("Midnight Ritual")
  {
    id: 'cinema-noir-hook',
    label: 'Midnight Ritual Noir Call',
    families: ['razor', 'melodic'],
    consequentPeakLift: 3,
    notes: [
      { bar: 0, step: 0, len: 1.25, role: 'chord1', reg: 0, art: 'marcato', slur: 'start', hairpin: 'swell', dyn: 'f' },
      { bar: 0, step: 6, len: 0.50, role: 'chord3', reg: 3, art: 'legato', slur: 'mid', dyn: 'mf', slide: true },
      { bar: 0, step: 8, len: 1.50, role: 'chord5', reg: 6, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'f' },
      // Bar 1: Dramatic open pocket for drums/bass, single haunting echo!
      { bar: 1, step: 6, len: 1.25, role: 'chord3', reg: 3, art: 'fall', hairpin: 'dim', dyn: 'mp' },
      // Bar 2: Urgent dark leap to signature climax
      { bar: 2, step: 0, len: 0.75, role: 'chord5', reg: 6, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 4, len: 2.00, role: 'chord1', reg: 11, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Ominous stepwise fall home
      { bar: 3, step: 2, len: 0.50, role: 'approachDown', reg: 8, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
      { bar: 3, step: 6, len: 1.75, role: 'chord1', reg: 0, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'f' },
    ],
  },
  // 17. Funk / Disco / UKG Infectious Brass & Synth Hook ("Velvet Strut")
  {
    id: 'disco-brass-strut',
    label: 'Velvet Funk-Disco Strut',
    families: ['house', 'anthem'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 2, len: 0.40, role: 'chord5', reg: 4, art: 'staccato', dyn: 'f' },
      { bar: 0, step: 4, len: 0.50, role: 'chord3', reg: 1, art: 'marcato', dyn: 'f', grace: 'blue3' },
      { bar: 0, step: 8, len: 0.85, role: 'chord5', reg: 4, art: 'tenuto', hairpin: 'swell', dyn: 'f' },
      { bar: 0, step: 14, len: 0.35, role: 'approachUp', reg: 6, art: 'ghost', dyn: 'mp' },
      // Bar 1: Lands bright on Beat 1, breathes on Beats 3–4
      { bar: 1, step: 0, len: 1.25, role: 'chord1', reg: 8, art: 'tenuto', hairpin: 'dim', dyn: 'f' },
      { bar: 1, step: 6, len: 0.50, role: 'chord5', reg: 4, art: 'staccato', dyn: 'mf' },
      // Bar 2: High disco crest
      { bar: 2, step: 2, len: 0.40, role: 'chord3', reg: 3, art: 'staccato', dyn: 'f' },
      { bar: 2, step: 4, len: 0.50, role: 'chord5', reg: 6, art: 'marcato', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 8, len: 1.35, role: 'chord3', reg: 11, art: 'marcato', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Funky horn fall close
      { bar: 3, step: 2, len: 0.50, role: 'chord1', reg: 8, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 3, step: 6, len: 1.50, role: 'chord5', reg: 4, art: 'fall', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 18. Euphoric Future-Bass / Pop Emotional Lift ("Skyline Crest")
  {
    id: 'future-euphoric-lift',
    label: 'Skyline Emotional Crest',
    families: ['anthem', 'melodic'],
    consequentPeakLift: 3,
    notes: [
      { bar: 0, step: 0, len: 0.75, role: 'chord3', reg: 1, art: 'scoop', slur: 'start', dyn: 'mf', grace: 'lower' },
      { bar: 0, step: 2, len: 0.50, role: 'passing', reg: 3, art: 'legato', slur: 'mid', dyn: 'mf' },
      { bar: 0, step: 4, len: 1.50, role: 'chord5', reg: 5, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'f' },
      // Bar 1: Tender suspended 4 -> 3 sigh
      { bar: 1, step: 2, len: 0.75, role: 'sus4', reg: 4, art: 'legato', slur: 'start', dyn: 'mf' },
      { bar: 1, step: 6, len: 1.50, role: 'chord3', reg: 1, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mp', slide: true },
      // Bar 2: Unforgettable soaring chorus crest
      { bar: 2, step: 0, len: 0.75, role: 'chord5', reg: 5, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 2, len: 0.50, role: 'approachUp', reg: 8, art: 'legato', slur: 'mid', hairpin: 'cresc', dyn: 'f' },
      { bar: 2, step: 4, len: 2.00, role: 'chord1', reg: 11, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Radiant cadence
      { bar: 3, step: 6, len: 0.50, role: 'approachDown', reg: 7, art: 'legato', slur: 'start', dyn: 'mf', slide: true },
      { bar: 3, step: 8, len: 1.75, role: 'chord5', reg: 5, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'mf' },
    ],
  },
  // 19. Bass-Music / Dubstep Siren Anthem ("Voltage Siren")
  {
    id: 'razor-siren-anthem',
    label: 'Voltage Siren Bass-Music Call',
    families: ['razor', 'anthem'],
    consequentPeakLift: 3,
    notes: [
      { bar: 0, step: 0, len: 1.00, role: 'chord5', reg: 5, art: 'marcato', slur: 'start', hairpin: 'swell', dyn: 'ff' },
      { bar: 0, step: 6, len: 0.50, role: 'chord3', reg: 2, art: 'staccato', slur: 'mid', dyn: 'f' },
      { bar: 0, step: 10, len: 1.10, role: 'chord1', reg: 0, art: 'tenuto', slur: 'end', hairpin: 'dim', dyn: 'f', slide: true },
      // Bar 1: Wide half-time breathing space for bass growls, single razor answer
      { bar: 1, step: 8, len: 1.25, role: 'chord5', reg: 5, art: 'fall', hairpin: 'dim', dyn: 'mf' },
      // Bar 2: Syncopated climb to high voltage crest
      { bar: 2, step: 2, len: 0.50, role: 'chord3', reg: 4, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 6, len: 0.50, role: 'chord5', reg: 7, art: 'marcato', slur: 'mid', hairpin: 'cresc', dyn: 'ff' },
      { bar: 2, step: 8, len: 1.75, role: 'chord1', reg: 12, art: 'tenuto', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Clean drop-pocket cadence
      { bar: 3, step: 6, len: 0.50, role: 'approachDown', reg: 8, art: 'staccato', dyn: 'f' },
      { bar: 3, step: 8, len: 1.50, role: 'chord5', reg: 5, art: 'fall', hairpin: 'dim', dyn: 'f' },
    ],
  },
  // 20. UK Bass / Grime Syncopated Razor Cut ("Subway Knife")
  {
    id: 'razor-uk-grime-cut',
    label: 'UK Bass Syncopated Razor Cut',
    families: ['razor', 'house'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 2, len: 0.50, role: 'chord1', reg: 0, art: 'staccato', dyn: 'f' },
      { bar: 0, step: 6, len: 0.65, role: 'chord3', reg: 3, art: 'marcato', dyn: 'f', slide: true },
      { bar: 0, step: 12, len: 0.80, role: 'chord5', reg: 6, art: 'tenuto', hairpin: 'dim', dyn: 'mf' },
      // Bar 1: Heavy half-time pocket -> stinging upbeat stab
      { bar: 1, step: 4, len: 0.50, role: 'chord3', reg: 3, art: 'staccato', dyn: 'mf' },
      { bar: 1, step: 10, len: 1.15, role: 'chord1', reg: 0, art: 'fall', hairpin: 'dim', dyn: 'f' },
      // Bar 2: Dotted-8th adrenaline sprint to crest
      { bar: 2, step: 0, len: 0.50, role: 'chord5', reg: 6, art: 'marcato', slur: 'start', dyn: 'f' },
      { bar: 2, step: 6, len: 1.50, role: 'chord3', reg: 10, art: 'marcato', slur: 'end', hairpin: 'swell', dyn: 'ff', peak: true, grace: 'lower' },
      // Bar 3: Sharp resolving hook landing
      { bar: 3, step: 2, len: 0.50, role: 'chord1', reg: 7, art: 'staccato', dyn: 'mf' },
      { bar: 3, step: 8, len: 1.50, role: 'chord5', reg: 4, art: 'tenuto', hairpin: 'dim', dyn: 'f' },
    ],
  },
  // 21. Hypnotic Acid / Razor Resonance Spiral ("303 Spiral")
  {
    id: 'acid-hypnotic-spiral',
    label: 'Hypnotic Acid Resonance Spiral',
    families: ['acid', 'razor'],
    consequentPeakLift: 2,
    notes: [
      { bar: 0, step: 0, len: 0.40, role: 'chord1', reg: 0, art: 'marcato', dyn: 'f' },
      { bar: 0, step: 3, len: 0.40, role: 'chord3', reg: 3, art: 'legato', dyn: 'mf', slide: true },
      { bar: 0, step: 6, len: 0.55, role: 'chord5', reg: 6, art: 'marcato', dyn: 'f' },
      { bar: 0, step: 12, len: 0.65, role: 'chord1', reg: 0, art: 'staccato', dyn: 'mf' },
      // Bar 1: Hypnotic off-beat slide echo
      { bar: 1, step: 2, len: 0.45, role: 'chord5', reg: 6, art: 'legato', dyn: 'mf', slide: true },
      { bar: 1, step: 8, len: 1.00, role: 'chord3', reg: 3, art: 'tenuto', hairpin: 'dim', dyn: 'f' },
      // Bar 2: Resonant octave peak
      { bar: 2, step: 0, len: 0.45, role: 'chord1', reg: 0, art: 'marcato', dyn: 'f' },
      { bar: 2, step: 4, len: 0.50, role: 'chord5', reg: 6, art: 'legato', hairpin: 'cresc', dyn: 'f', slide: true },
      { bar: 2, step: 8, len: 1.35, role: 'chord1', reg: 12, art: 'marcato', hairpin: 'swell', dyn: 'ff', peak: true },
      // Bar 3: Clean acid drop-back
      { bar: 3, step: 2, len: 0.45, role: 'chord5', reg: 6, art: 'staccato', dyn: 'mf' },
      { bar: 3, step: 8, len: 1.30, role: 'chord1', reg: 0, art: 'tenuto', hairpin: 'dim', dyn: 'f' },
    ],
  },
];

// ── Pitch-Class & Chord-Tone Functional Resolver (Zero Clashes, Zero Random Drift!) ──────────────

const pcOf = (m: number) => ((m % 12) + 12) % 12;
const pcDist = (a: number, b: number) => {
  const d = Math.abs(pcOf(a) - pcOf(b));
  return Math.min(d, 12 - d);
};

function heldClash(midi: number, ch: ResolvedChord): boolean {
  if (pcDist(midi, ch.bassPc) === 1 || pcDist(midi, ch.bassPc) === 6) return true;
  if (ch.pcs.includes(pcOf(midi))) return false;
  for (const p of ch.pcs.slice(1, 3)) {
    if (pcDist(midi, p) === 1 || pcDist(midi, p) === 6) return true;
  }
  return false;
}

function nearestPitchForPcs(
  target: number,
  pcs: readonly number[],
  lo: number,
  hi: number,
  chord: ResolvedChord,
  held: boolean,
  nextChord?: ResolvedChord,
  crossesBar = false,
): number {
  let best = Math.max(lo, Math.min(hi, Math.round(target)));
  let bestDist = Infinity;
  for (let m = lo; m <= hi; m++) {
    if (!pcs.includes(pcOf(m))) continue;
    if (held && heldClash(m, chord)) continue;
    if (crossesBar && nextChord && nextChord !== chord && heldClash(m, nextChord)) continue;
    const d = Math.abs(m - target);
    if (d < bestDist || (d === bestDist && m < best)) {
      bestDist = d;
      best = m;
    }
  }
  if (Number.isFinite(bestDist)) return best;
  // Safe chord-triad fallback (never landing a semitone/tritone off the bass!)
  const triad = chord.pcs.slice(0, Math.min(3, chord.pcs.length));
  for (let m = lo; m <= hi; m++) {
    if (!triad.includes(pcOf(m))) continue;
    if (pcDist(m, chord.bassPc) === 1 || pcDist(m, chord.bassPc) === 6) continue;
    const d = Math.abs(m - target);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  return best;
}

function stepInScale(fromMidi: number, dir: 1 | -1, inScale: readonly boolean[], lo: number, hi: number): number {
  for (let step = 1; step <= 3; step++) {
    const cand = fromMidi + dir * step;
    if (cand >= lo && cand <= hi && inScale[pcOf(cand)]) return cand;
  }
  return Math.max(lo, Math.min(hi, fromMidi + dir * 2));
}

function rolePcs(role: HarmonicPitchRole, ch: ResolvedChord, inScale: readonly boolean[], closedCadence: boolean, isFinalNote: boolean): number[] {
  if (isFinalNote) {
    // True Antecedent (open 3rd/5th) -> Consequent (closed Tonic root) musical grammar!
    return closedCadence ? [ch.rootPc] : [ch.pcs[1] ?? ch.rootPc, ch.pcs[2] ?? ch.rootPc];
  }
  const scalePcs: number[] = [];
  for (let pc = 0; pc < 12; pc++) if (inScale[pc]) scalePcs.push(pc);
  switch (role) {
    case 'chord1':
      return [ch.rootPc];
    case 'chord3':
      return [ch.pcs[1] ?? ch.rootPc];
    case 'chord5':
      return [ch.pcs[2] ?? ch.pcs[1] ?? ch.rootPc];
    case 'chord7':
      return [ch.pcs[3] ?? ch.pcs[2] ?? ch.rootPc];
    case 'chord9': {
      const ninth = (ch.rootPc + 2) % 12;
      return inScale[ninth] && pcDist(ninth, ch.bassPc) !== 1 ? [ninth] : [ch.pcs[1] ?? ch.rootPc];
    }
    case 'sus4': {
      const fourth = (ch.rootPc + 5) % 12;
      return inScale[fourth] && pcDist(fourth, ch.bassPc) !== 6 ? [fourth] : [ch.pcs[2] ?? ch.rootPc];
    }
    default:
      return scalePcs.length ? scalePcs : ch.pcs;
  }
}

/**
 * Realize a 4-bar `SongwriterPhraseBlueprint` into a complete 8-bar Antecedent -> Consequent
 * melody (`HookEvent[][]`, 8 bars) against the track's live chord progression and scale.
 * Zero random pitch noise: every note is harmonically functional, voice-led, and notated!
 */
export function realiseSongwriterPhrase(opts: {
  blueprint: SongwriterPhraseBlueprint;
  startBar: number;
  chordAt: (bar: number) => ResolvedChord;
  keyPc: number;
  scaleId: string;
  centre: number;
  lo: number;
  hi: number;
  /** Optional subtle transposition offset (-3..+4 semitones) for candidate variety without losing contour. */
  registerBias?: number;
  /** Optional musical variation index (0..11): rotates chord-tone voicing & tasteful syncopation. */
  variant?: number;
}): HookEvent[][] {
  const { blueprint, startBar, chordAt, keyPc, scaleId, lo, hi } = opts;
  const inScale = scalePitchClasses(keyPc, scaleId);
  const centre = opts.centre + (opts.registerBias ?? 0);
  const rawVar = ((opts.variant ?? 0) % 12 + 12) % 12;
  const variant = rawVar % 6;
  const syncMode = Math.floor(rawVar / 6); // 0 = base rhythm, 1 = subtle bar-0/bar-2 pickup anticipation
  // Musical chord-tone rotation (preserves exact contour shape while unlocking fresh melodies per seed!)
  const rotateRole = (role: HarmonicPitchRole, isStrong: boolean): HarmonicPitchRole => {
    if (variant === 0) return role;
    if (variant === 1) return role === 'chord1' ? 'chord3' : role === 'chord3' ? 'chord5' : role === 'chord5' ? 'chord1' : role;
    if (variant === 2) return role === 'chord1' ? 'chord5' : role === 'chord5' ? 'chord3' : role === 'chord3' ? 'chord1' : role;
    if (variant === 3) return role === 'chord3' ? (isStrong ? 'chord7' : 'chord9') : role === 'chord5' ? 'chord3' : role;
    if (variant === 4) return role === 'chord5' ? 'chord1' : role === 'chord1' ? 'chord3' : role;
    return role === 'chord3' ? 'chord5' : role === 'chord5' ? (isStrong ? 'chord1' : 'chord9') : role;
  };
  const isNonChordRole = (r: HarmonicPitchRole) =>
    r === 'passing' || r === 'approachUp' || r === 'approachDown' || r === 'neighborUp' || r === 'sus4';
  const stepShiftOf = (bar: number, step: number, role: HarmonicPitchRole): number => {
    let shifted = step;
    if (bar % 2 === 1 && step >= 2 && step <= 10 && (variant === 2 || variant === 5)) shifted = Math.min(12, step + 2);
    else if (syncMode === 1 && (bar === 0 || bar === 2) && step === 0) shifted = 2;
    else if (syncMode === 1 && bar === 3 && step >= 6 && step <= 10) shifted = step - 2;
    // Never push a passing/approach/suspension ornament onto a strong downbeat (step % 4 === 0)
    if (isNonChordRole(role) && shifted % 4 === 0) return step;
    return shifted;
  };
  const out: HookEvent[][] = Array.from({ length: 8 }, () => []);

  for (let phrase = 0; phrase < 2; phrase++) {
    const closed = phrase === 1;
    const raw = blueprint.notes;

    // Pass 1: Resolve all structural chord tones first so approach/passing/neighbor tones can
    // target the EXACT resolved next/prev pitch cleanly!
    const midis = new Array<number>(raw.length).fill(centre);
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i];
      const absBar = startBar + phrase * 4 + t.bar;
      const ch = chordAt(absBar);
      const nextCh = chordAt(absBar + 1);
      const isFinal = i === raw.length - 1;
      const peakLift = closed && t.peak ? blueprint.consequentPeakLift : closed && t.bar === 2 ? 1 : 0;
      const target = centre + (t.reg ?? 0) + peakLift;
      const held = t.len >= 0.5;
      const effStep = stepShiftOf(t.bar, t.step, t.role);
      const crosses = effStep / 4 + t.len > 4.05;
      if (
        t.role === 'chord1' ||
        t.role === 'chord3' ||
        t.role === 'chord5' ||
        t.role === 'chord7' ||
        t.role === 'chord9' ||
        t.role === 'sus4' ||
        isFinal
      ) {
        const effRole = isFinal ? t.role : rotateRole(t.role, effStep % 4 === 0);
        const pcs = rolePcs(effRole, ch, inScale, closed, isFinal);
        midis[i] = nearestPitchForPcs(target, pcs, lo, hi, ch, held, nextCh, crosses);
      }
    }

    // Pass 2: Resolve approach, passing, and neighbor tones by REAL stepwise voice-leading!
    for (let i = 0; i < raw.length; i++) {
      if (i === raw.length - 1) continue; // final cadence note already locked in Pass 1
      const t = raw[i];
      if (
        t.role !== 'approachUp' &&
        t.role !== 'approachDown' &&
        t.role !== 'passing' &&
        t.role !== 'neighborUp'
      ) {
        continue;
      }
      const absBar = startBar + phrase * 4 + t.bar;
      const ch = chordAt(absBar);
      const prevMidi = i > 0 ? midis[i - 1] : centre;
      const nextMidi = i + 1 < raw.length ? midis[i + 1] : prevMidi;
      let cand: number;
      if (t.role === 'approachUp') {
        cand = stepInScale(nextMidi, -1, inScale, lo, hi);
      } else if (t.role === 'approachDown') {
        cand = stepInScale(nextMidi, 1, inScale, lo, hi);
      } else if (t.role === 'neighborUp') {
        cand = stepInScale(prevMidi, 1, inScale, lo, hi);
      } else {
        // Exact diatonic passing tone between prevMidi and nextMidi
        const midTarget = Math.round((prevMidi + nextMidi) * 0.5);
        const dir: 1 | -1 = nextMidi >= prevMidi ? 1 : -1;
        cand = stepInScale(prevMidi, dir, inScale, lo, hi);
        if (Math.abs(cand - midTarget) > 3) cand = nearestPitchForPcs(midTarget, ch.pcs, lo, hi, ch, t.len >= 0.5);
      }
      if ((t.len >= 0.35 && heldClash(cand, ch)) || pcDist(cand, ch.bassPc) === 1 || pcDist(cand, ch.bassPc) === 6) {
        cand = nearestPitchForPcs(cand, ch.pcs.slice(0, 3), lo, hi, ch, true);
      }
      midis[i] = Math.max(lo, Math.min(hi, cand));
    }

    // Emit fully notated HookEvents into bars [phrase*4 .. phrase*4 + 3]
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i];
      const barSlot = phrase * 4 + t.bar;
      const absBar = startBar + barSlot;
      const ch = chordAt(absBar);
      const midi = midis[i];
      const effStep = stepShiftOf(t.bar, t.step, t.role);
      let graceMidi: number | undefined;
      if (effStep >= 1 && t.grace === 'blue3' && pcOf(midi) === (ch.rootPc + 4) % 12 && midi - 1 >= lo) {
        graceMidi = midi - 1;
      } else if (effStep >= 1 && t.grace === 'lower') {
        const g = stepInScale(midi, -1, inScale, lo, hi);
        if (midi - g >= 1 && midi - g <= 2) graceMidi = g;
      }
      const consequentVelLift = closed && (t.bar === 2 || t.peak) ? 1.05 : 1.0;
      const ev: HookEvent = {
        step: effStep,
        len: t.len,
        midi,
        vel: Math.max(0.32, Math.min(1.0, DYNAMIC_VEL[t.dyn] * consequentVelLift)),
        accent: t.art === 'marcato' || Boolean(t.peak) || t.dyn === 'ff',
        ...(t.slide ? { slide: true } : {}),
        ...(graceMidi !== undefined ? { graceMidi } : {}),
        articulation: t.art,
        dynamic: t.dyn,
        ...(t.slur ? { slur: t.slur } : {}),
        ...(t.hairpin ? { hairpin: t.hairpin } : {}),
      };
      out[barSlot].push(ev);
    }
  }

  return out;
}

// ── Idiomatic Instrument Harmony & Voice-Leading Enrichment Pass ─────────────────────────────────

export type HarmonyInstrumentKind = 'piano' | 'ep' | 'strings' | 'guitar' | 'brass' | 'synth';

export function classifyHarmonyInstrument(recipe?: SeatRecipe): HarmonyInstrumentKind {
  if (!recipe) return 'synth';
  const tag = `${recipe.engine} ${recipe.preset} ${recipe.credit}`.toLowerCase();
  if (recipe.engine === 'clavis' || /grand|fazioli|bosendorfer|upright|celesta|piano/.test(tag)) return 'piano';
  if (recipe.engine === 'elektra' || /rhodes|wurli|clavinet|cp70|cp80|tine|suitcase|organ|b3/.test(tag)) return 'ep';
  if (recipe.engine === 'arco' || /string|violin|cello|solina|choir|vox-humana/.test(tag)) return 'strings';
  if (recipe.engine === 'fulgur' || /guitar|nylon|strat|tele|archtop|oud|kora|guzheng|sitar|santoor/.test(tag)) return 'guitar';
  if (recipe.engine === 'cornu' || /brass|horn|braam|trumpet|trombone/.test(tag)) return 'brass';
  return 'synth';
}

export interface ScoreNotationSection {
  section: PulseSectionKind;
  startBar: number;
  bars: number;
  isUnique?: boolean;
}

export interface ScoreNotationReport {
  suspensionsAdded: number;
  guideConnectorsAdded: number;
  rolledChords: number;
  legatoStringLinks: number;
  hairpinNotes: number;
}

function chordClusterKey(beat: number): number {
  return Math.round(beat * 12); // ~0.083 beat window groups rolled chord voices together
}

/**
 * Elevate the entire track's harmony, keys, pad & melodic notation in place:
 *   1. Piano / Rhodes (`clavis`/`elektra`): adds realistic thumb-to-pinky `arpeggiato` chord rolls,
 *      left-hand warmth vs right-hand singing top voice, prepared inner-voice `9→8` / `4→3`
 *      suspensions on sustained bars, and Bar-4 stepwise guide-tone connectors into the next chord!
 *   2. Strings / Choir (`arco`, Solina, choir pads): connects chord changes with smooth overlapping
 *      `legato` bow transitions + orchestral `swell` messa-di-voce hairpins!
 *   3. Guitar (`fulgur`, nylon, world plucks): crisp `staccato` vs ringing `tenuto` strum dynamics!
 *   4. All harmony/keys/pad bars: 4-bar musical dynamic hairpins (`mf -> mp < f > mp`) instead of
 *      flat robotic MIDI velocities!
 *
 * 100% deterministic and section-local so shared Drop 1 & Drop 2 remain bit-identical across devices.
 */
export function applyScoreNotationPass(opts: {
  notes: PulseNoteEvent[];
  sections: ScoreNotationSection[];
  seats: Partial<Record<PulseSeatId, SeatRecipe>>;
  progression: PulseProgression;
  /** Optional listener-only progression so "For You" beds also receive idiomatic notation & suspensions! */
  uniqueProgression?: PulseProgression;
  barsPerChord: number;
  keyPc: number;
  scaleId: string;
}): ScoreNotationReport {
  const { notes, sections, seats, progression, uniqueProgression, keyPc, scaleId } = opts;
  const bpc = Math.max(1, opts.barsPerChord);
  const inScale = scalePitchClasses(keyPc, scaleId);
  const rep: ScoreNotationReport = {
    suspensionsAdded: 0,
    guideConnectorsAdded: 0,
    rolledChords: 0,
    legatoStringLinks: 0,
    hairpinNotes: 0,
  };

  if (!sections.length || !progression.chords.length) return rep;

  const sectionForBar = new Map<number, { sec: ScoreNotationSection; barInSec: number }>();
  for (const sec of sections) {
    for (let k = 0; k < sec.bars; k++) {
      sectionForBar.set(sec.startBar + k, { sec, barInSec: k });
    }
  }
  const chordAt = (bar: number): ResolvedChord => {
    const info = sectionForBar.get(bar);
    if (info?.sec.isUnique && uniqueProgression?.chords.length) {
      const cs = uniqueProgression.chords;
      return cs[((bar % cs.length) + cs.length) % cs.length];
    }
    return progression.chords[Math.floor(Math.max(0, bar) / bpc) % progression.chords.length];
  };
  const sectionEdgeBeats = new Set(sections.map((s) => s.startBar * 4));
  const nearSectionEdge = (beat: number) => {
    for (const edge of sectionEdgeBeats) {
      if (beat > edge - 0.6 && beat < edge + 0.05) return true;
    }
    return false;
  };

  // Track shared `lead` activity separately from device-only `unique` activity so shared drops
  // stay 100% bit-identical across devices while "For You" sections converse cleanly with their soloist!
  const leadBusyHalfBeat = new Set<number>();
  const uniqueBusyHalfBeat = new Set<number>();
  for (const n of notes) {
    if (n.seat !== 'lead' && n.seat !== 'unique') continue;
    const targetSet = n.seat === 'lead' ? leadBusyHalfBeat : uniqueBusyHalfBeat;
    const s0 = Math.floor(n.beat * 2);
    const s1 = Math.floor((n.beat + Math.max(0.25, n.len)) * 2);
    for (let s = s0; s <= s1; s++) targetSet.add(s);
  }
  const soloistBusyAt = (isUnique: boolean, halfBeat: number) =>
    isUnique ? uniqueBusyHalfBeat.has(halfBeat) : leadBusyHalfBeat.has(halfBeat);

  const extraNotes: PulseNoteEvent[] = [];

  for (const seatId of ['harmony', 'keys', 'pad'] as const) {
    const kind = classifyHarmonyInstrument(seats[seatId]);
    const seatNotes = notes.filter((n) => n.seat === seatId);
    if (!seatNotes.length) continue;

    // Group notes by (bar, cluster) to identify real chord voicings vs single-note lines
    const byBar = new Map<number, PulseNoteEvent[]>();
    for (const n of seatNotes) {
      const bar = Math.floor(n.beat / 4 + 1e-6);
      let arr = byBar.get(bar);
      if (!arr) byBar.set(bar, (arr = []));
      arr.push(n);
    }

    for (const [bar, barNotes] of byBar) {
      const info = sectionForBar.get(bar);
      if (!info) continue;
      const isUnique = Boolean(info.sec.isUnique);
      const barIn4 = info.barInSec % 4;
      const barIn8 = info.barInSec % 8;
      const barStart = bar * 4;

      // 4-bar musical phrase dynamic arc (Bar 0 anchor, Bar 1 breath, Bar 2 bloom <, Bar 3 settle >)
      const phraseHairpin: HairpinMark = barIn4 === 2 ? 'cresc' : barIn4 === 3 ? 'dim' : 'swell';
      const phraseDynMul = barIn4 === 2 ? 1.05 : barIn4 === 1 ? 0.94 : barIn4 === 3 ? 0.97 : 1.0;

      // Group simultaneous chord hits inside this bar
      const clusters = new Map<number, PulseNoteEvent[]>();
      for (const n of barNotes) {
        const k = chordClusterKey(n.beat);
        let c = clusters.get(k);
        if (!c) clusters.set(k, (c = []));
        c.push(n);
      }

      for (const chordVoices of clusters.values()) {
        chordVoices.sort((a, b) => a.midi - b.midi);
        const count = chordVoices.length;

        // 1. Apply 4-bar hairpin + voice balance (warm left-hand anchor, singing top voice)
        for (let i = 0; i < count; i++) {
          const v = chordVoices[i];
          const isBottom = i === 0 && count >= 3;
          const isTop = i === count - 1 && count >= 3;
          let voiceMul = phraseDynMul;
          if (kind === 'piano' || kind === 'ep') {
            if (isBottom) voiceMul *= 0.90;
            else if (isTop) voiceMul *= 1.07;
          } else if (kind === 'strings') {
            if (isTop) voiceMul *= 1.06;
          }
          v.vel = Math.max(0.12, Math.min(0.98, v.vel * voiceMul));
          if (!v.hairpin) {
            v.hairpin = kind === 'strings' ? 'swell' : phraseHairpin;
            rep.hairpinNotes++;
          }
          if (!v.articulation) {
            if (kind === 'strings') v.articulation = 'legato';
            else if (v.len <= 0.24) v.articulation = 'staccato';
            else if (v.accent) v.articulation = 'marcato';
            else if (v.len >= 1.2) v.articulation = 'tenuto';
          }
        }

        // 2. Piano / Rhodes expressive `arpeggiato` roll on downbeat / held chords (>= 3 voices)
        if ((kind === 'piano' || kind === 'ep') && count >= 3 && chordVoices[0].len >= 0.45) {
          const alreadyRolled = chordVoices[count - 1].beat - chordVoices[0].beat >= 0.015;
          if (!alreadyRolled && !nearSectionEdge(chordVoices[0].beat)) {
            const rollStep = kind === 'ep' ? 0.014 : 0.011;
            const anchorBeat = chordVoices[0].beat;
            for (let i = 0; i < count; i++) {
              chordVoices[i].beat = Math.min(barStart + 3.92, anchorBeat + i * rollStep);
              chordVoices[i].articulation = 'arpeggiato';
            }
            rep.rolledChords++;
          }
          // Natural piano damper sustain on left-hand bass voice
          if (chordVoices[0].len >= 0.35 && chordVoices[0].len < 1.2) {
            chordVoices[0].len = Math.min(1.5, chordVoices[0].len * 1.18);
          }
        }

        // 3. Strings / Choir smooth overlapping legato bow link across barlines
        if (kind === 'strings' && seatId !== 'keys' && chordVoices[0].len >= 1.8 && !nearSectionEdge(barStart + 4)) {
          for (const v of chordVoices) {
            const endBeat = v.beat + v.len;
            if (endBeat >= barStart + 3.55 && endBeat < barStart + 4.04) {
              v.len = barStart + 4.06 - v.beat;
              v.slur = barIn4 === 3 ? 'end' : 'mid';
              rep.legatoStringLinks++;
            }
          }
        }
      }

      // 4. Prepared Inner-Voice Suspension (`9→8` or `4→3`) on sustained piano/Rhodes/string bars
      //    (Bar 1 or Bar 3 of a 4-bar phrase, only when the top voice has >= 1.5 beats sustain
      //    and doesn't collide with a lead singing note on beat 1!).
      if (
        (kind === 'piano' || kind === 'ep' || kind === 'strings') &&
        seatId !== 'pad' &&
        (barIn4 === 1 || barIn4 === 3) &&
        info.sec.section !== 'build'
      ) {
        const downbeatChord = barNotes
          .filter((n) => n.beat - barStart <= 0.12 && n.len >= 1.5)
          .sort((a, b) => a.midi - b.midi);
        const top = downbeatChord[downbeatChord.length - 1];
        if (top && !soloistBusyAt(isUnique, Math.floor(barStart * 2))) {
          const ch = chordAt(bar);
          const susMidi = stepInScale(top.midi, 1, inScale, 52, 86);
          const stepUp = susMidi - top.midi;
          const safeSus =
            stepUp >= 1 &&
            stepUp <= 2 &&
            pcDist(susMidi, ch.bassPc) !== 1 &&
            pcDist(susMidi, ch.bassPc) !== 6 &&
            !downbeatChord.some((v) => v !== top && pcDist(susMidi, v.midi) === 1);
          if (safeSus) {
            const origMidi = top.midi;
            const origLen = top.len;
            const resDelay = origLen >= 2.5 ? 1.0 : 0.5;
            // Turn the top voice's onset into a lyrical suspension resolving smoothly down by step!
            top.midi = susMidi;
            top.len = resDelay + 0.04;
            top.slur = 'start';
            top.articulation = 'legato';
            extraNotes.push({
              beat: top.beat + resDelay,
              seat: seatId,
              midi: origMidi,
              vel: Math.max(0.18, top.vel * 0.88),
              len: Math.max(0.45, origLen - resDelay),
              articulation: 'tenuto',
              slur: 'end',
              hairpin: 'dim',
            });
            rep.suspensionsAdded++;
          }
        }
      }

      // 4b. Upper-Color Shimmer Bloom on sustained `pad` voicings in bars 4–7 of 8-bar drops &
      //     breakdowns/unique sections (adds a gentle singing 9th/5th octave halo so pads evolve!)
      if (
        seatId === 'pad' &&
        barIn8 >= 4 &&
        (info.sec.section === 'drop' || info.sec.section === 'breakdown' || isUnique) &&
        barIn4 % 2 === 0
      ) {
        const downbeatPad = barNotes
          .filter((n) => n.beat - barStart <= 0.12 && n.len >= 2.0)
          .sort((a, b) => a.midi - b.midi);
        const topPad = downbeatPad[downbeatPad.length - 1];
        if (topPad && topPad.midi <= 72) {
          const ch = chordAt(bar);
          const ninthPc = (ch.rootPc + 2) % 12;
          const fifthPc = ch.pcs[2] ?? ch.rootPc;
          const wantPcs = inScale[ninthPc] && pcDist(ninthPc, ch.bassPc) !== 1 && pcDist(ninthPc, ch.bassPc) !== 6
            ? [ninthPc, fifthPc]
            : [fifthPc];
          const haloMidi = nearestPitchForPcs(topPad.midi + 7, wantPcs, topPad.midi + 3, 82, ch, true);
          if (haloMidi > topPad.midi && !downbeatPad.some((v) => pcDist(haloMidi, v.midi) === 1)) {
            extraNotes.push({
              beat: barStart + 0.08,
              seat: 'pad',
              midi: haloMidi,
              vel: Math.max(0.18, Math.min(0.62, topPad.vel * 0.72)),
              len: Math.max(1.8, topPad.len - 0.12),
              articulation: 'legato',
              hairpin: 'swell',
              slur: 'mid',
            });
          }
        }
      }

      // 5. Bar-4 Voice-Led Guide-Tone Connector into next bar's chord (piano/Rhodes only, in clean air!)
      if (
        (kind === 'piano' || kind === 'ep') &&
        (seatId === 'harmony' || seatId === 'keys') &&
        barIn4 === 3 &&
        info.barInSec + 1 < info.sec.bars &&
        !nearSectionEdge(barStart + 4) &&
        !soloistBusyAt(isUnique, Math.floor((barStart + 3.5) * 2))
      ) {
        const nextBarNotes = byBar.get(bar + 1);
        if (nextBarNotes?.length) {
          const nextTop = Math.max(...nextBarNotes.map((n) => n.midi));
          const curTop = Math.max(...barNotes.map((n) => n.midi));
          const chNow = chordAt(bar);
          const chNext = chordAt(bar + 1);
          if (chNext.rootPc !== chNow.rootPc && Math.abs(nextTop - curTop) <= 7) {
            const dir: 1 | -1 = nextTop >= curTop ? -1 : 1;
            const connMidi = stepInScale(nextTop, dir, inScale, 54, 84);
            if (
              connMidi !== nextTop &&
              pcDist(connMidi, chNow.bassPc) !== 1 &&
              pcDist(connMidi, chNow.bassPc) !== 6
            ) {
              const avgVel = barNotes.reduce((a, x) => a + x.vel, 0) / barNotes.length;
              extraNotes.push({
                beat: barStart + 3.5,
                seat: 'harmony',
                midi: connMidi,
                vel: Math.max(0.24, Math.min(0.76, avgVel * 0.78)),
                len: 0.46,
                articulation: 'legato',
                slur: 'start',
                hairpin: 'cresc',
              });
              rep.guideConnectorsAdded++;
            }
          }
        }
      }
    }
  }

  if (extraNotes.length) {
    notes.push(...extraNotes);
  }
  return rep;
}

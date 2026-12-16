// Pulse 8.3 — Cutting-Edge Procedural EDM Composition & MIDI Algorithms.
//
// Pure, deterministic, seeded composition primitives designed to give every generated Pulse track
// the groove, tension, melodic hooks, bass movement, and macro-dynamics of a top club/festival
// production:
//   • Bjorklund Euclidean rhythm generator (polyrhythms, Afro/Amapiano shakers, stabs, techno perc)
//   • Groove micro-timing & swing engine (MPC/909 swing, laid-back claps, ghost-snare pockets)
//   • Antecedent-consequent melodic motif & counter-melody composer (snapped via theory.ts)
//   • 8 genre-authentic bassline generators (303 acid slide/accent, Afterlife 16ths, Reese glide,
//     Amapiano pitched log-drum, UKG 2-step bounce, Trance KBBB, Future Bass 808, House bounce)
//   • 7 chord/harmony compers using smooth voice-leading + Drop-2 open voicings
//   • 6 genre drum groove generators + phrase-end fills + pre-drop breath fakeouts
//   • Frame-accurate filter/resonance/send/master-DJ-filter automation lane builder

import { SCALES, snapToScale } from '../melos/theory';
import { placePcInRange, voiceSmoothClubChord, type ClubVoicingStyle, type ResolvedChord } from './harmony';
import { BUILD_ROLL_SEMIS, type PulseDrumVoice } from './pulseKit';
import type { PulseStyleDef } from './styles';
import { fitToChord, type WrittenHook } from './composer/hookWriter';
import type { WrittenBassline } from './composer/bassComposer';
import { bandStepBeat } from './composer/bandGroove';

/** 'guest' = a Chora Session Band player sitting in (services/pulse/composer/influences.ts). */
export type PulseSeatId = 'bass' | 'harmony' | 'lead' | 'pad' | 'unique' | 'guest' | 'keys';

export type PulseSectionKind =
  | 'intro'
  | 'groove'
  | 'build'
  | 'drop'
  | 'breakdown'
  | 'unique'
  | 'outro';

export interface PulseDrumHit {
  /** Absolute beat in the track (micro-timed). */
  beat: number;
  drum: PulseDrumVoice;
  /** Velocity 0..1. */
  vel: number;
  /** Optional pitch shift in semitones (build snare rolls, tuned log-drum/tom fills). */
  semis?: number;
  /** Optional pan offset from the voice's own pan (-1..1), e.g. left/right hands in a roll. */
  pan?: number;
}

export type NoteArticulation =
  | 'legato'
  | 'tenuto'
  | 'staccato'
  | 'marcato'
  | 'ghost'
  | 'scoop'
  | 'fall'
  | 'arpeggiato';

export type DynamicMark = 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff';
export type SlurRole = 'start' | 'mid' | 'end';
export type HairpinMark = 'cresc' | 'dim' | 'swell';

export interface PulseNoteEvent {
  /** Absolute beat in the track. */
  beat: number;
  seat: PulseSeatId;
  /** MIDI pitch 0..127. */
  midi: number;
  /** Velocity 0..1. */
  vel: number;
  /** Duration in beats. */
  len: number;
  /** Optional acid/legato slide hint (causes overlapping legato trigger). */
  slide?: boolean;
  /** Optional accent flag (boosts filter envelope / punch). */
  accent?: boolean;
  /** Optional musical notation articulation realised into timing, gate & 3-axis MPE. */
  articulation?: NoteArticulation;
  /** Optional classical/studio dynamic marking (`pp`..`ff`). */
  dynamic?: DynamicMark;
  /** Optional phrasing slur arc (`start` -> `mid` -> `end`) controlling legato breath continuity. */
  slur?: SlurRole;
  /** Optional dynamic hairpin wedge (`cresc`, `dim`, `swell` messa di voce). */
  hairpin?: HairpinMark;
  /** Optional BPM-synced LFO wobble rate in beats per cycle (e.g. 1=1/4, 0.5=1/8, 1/3=1/8T, 0.25=1/16). */
  wobbleRate?: number;
  /** Optional BPM-synced rhythmic gate chop rate in beats per cycle (e.g. 0.25=1/16 gate, 1/3=triplet chop). */
  gateRate?: number;
  /** Optional vocal formant vowel position 0..1 (A -> E -> I -> O -> U) for talking growl/wobble synths. */
  vowel?: number;
  /** Optional FM Frog-Croak formant bend articulation (layers wet amphibian FM formant bend over sub!). */
  croak?: boolean;
  /** Optional elastic pitch slide in semitones (e.g. +12, -12, +7) bending cleanly across the note! */
  pitchBend?: number;
}

export type PulseAutoTarget =
  | 'cutoff'
  | 'resonance'
  | 'drive'
  | 'masterHp'
  | 'masterLp'
  | 'verbSend'
  | 'delaySend'
  | 'width';

export interface PulseAutoPoint {
  beat: number;
  /** Target seat, or 'master' for global DJ filter / bus automation. */
  seat: PulseSeatId | 'master';
  target: PulseAutoTarget;
  /** Normalized 0..1 value. */
  value: number;
}

export type PulseFxKind =
  | 'riser'
  | 'downlifter'
  | 'subImpact'
  | 'reverseCrash'
  | 'delayThrow'
  | 'tapeStop'
  | 'stutterFade'
  | 'flangerSweep'
  | 'reverseCroak'
  | 'tinyCroak'
  | 'sparseMarimba'
  | 'reverseMoan'
  | 'throatDrone'
  | 'hornBraam';

export interface PulseFxEvent {
  kind: PulseFxKind;
  beat: number;
  /** Duration in beats. */
  len: number;
  /** Intensity 0..1. */
  intensity: number;
  /** Optional fundamental Hz for tuned sub-impacts, reverse croaks & sparse marimba notes. */
  hz?: number;
  /** Optional stereo pan (-1..1) for scattered ear candy (tiny croaks, sparse marimba, reverse croaks). */
  pan?: number;
}

// ── Deterministic Hash & PRNG ────────────────────────────────────────────────

export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Bjorklund Euclidean Rhythm Generator ─────────────────────────────────────

/**
 * Generates an optimal maximally-even Euclidean rhythm `E(pulses, steps)` rotated by `rotation`.
 * Classic club/world rhythms:
 *   E(3, 8)  = tresillo [1,0,0,1,0,0,1,0] (house/afro/reggaeton backbone)
 *   E(5, 16) = cinquillo / bossa / afro-house syncopation
 *   E(7, 16) = driving techno / amapiano shaker polyrhythm
 *   E(5, 8)  = Cuban / house stab accent pattern
 */
export function euclidean(pulses: number, steps: number, rotation = 0): boolean[] {
  const n = Math.max(1, Math.floor(steps));
  const k = Math.max(0, Math.min(n, Math.floor(pulses)));
  if (k === 0) return new Array<boolean>(n).fill(false);
  if (k === n) return new Array<boolean>(n).fill(true);

  let groups: boolean[][] = [];
  for (let i = 0; i < n; i++) groups.push([i < k]);

  let left = k;
  let right = n - k;
  while (right > 1) {
    const move = Math.min(left, right);
    const next: boolean[][] = [];
    for (let i = 0; i < move; i++) {
      next.push([...groups[i], ...groups[groups.length - 1 - i]]);
    }
    const remStart = move;
    const remEnd = groups.length - move;
    for (let i = remStart; i < remEnd; i++) next.push(groups[i]);
    groups = next;
    if (left <= right) {
      right = right - left;
    } else {
      const oldLeft = left;
      left = right;
      right = oldLeft - right;
    }
  }

  const flat = groups.flat();
  const rot = ((rotation % n) + n) % n;
  return flat.map((_, i) => flat[(i - rot + n) % n]);
}

// ── Groove & Micro-Timing Engine ─────────────────────────────────────────────

/**
 * Convert a 16th-note index `step` (0..15) inside a bar into an exact beat offset with swing
 * and subtle human/pocket micro-timing.
 */
/**
 * 16th-note swing in real MPC terms: the off 16th moves late by `swing × SWING16_BEATS` beats.
 * 0.15 ≈ 55 %, 0.26 ≈ 58 %, 0.3 ≈ 60 % (house / garage), 0.52 = full triplet. Was ×0.11 (barely
 * audible: 0.26 ≈ 55.7 %) until 2026-12-04.
 */
export const SWING16_BEATS = 0.16;

export function swungStepBeat(step16: number, swing: number, pocketBeats = 0): number {
  const base = step16 * 0.25;
  const off16 = step16 % 2 === 1 ? swing * SWING16_BEATS : 0;
  return Math.max(0, base + off16 + pocketBeats);
}

const clampVel = (v: number): number => Math.max(0.08, Math.min(1.0, v));

// ── Scale-Degree Melodic Helper ──────────────────────────────────────────────

/** Map a 7-note diatonic scale degree (`0=root .. 4=5th .. 7=octave`) cleanly to MIDI in the song's key! */
export function scaleDegreeToMidi(
  keyPc: number,
  scaleId: string,
  anchorRootMidi: number,
  degree: number,
): number {
  const def = SCALES.find((s) => s.id === scaleId) ?? SCALES.find((s) => s.id === 'minor');
  const iv = def && def.intervals.length >= 7 ? def.intervals : [0, 2, 3, 5, 7, 8, 10];
  const n = iv.length;
  const octShift = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return anchorRootMidi + octShift * 12 + iv[idx];
}

// ── Motif & Real 4-Bar Song Hook Composer ────────────────────────────────────

export interface HookNote {
  /** 16th-note step inside this bar (0..15). */
  step: number;
  /** Diatonic scale degree in the song's key (0=root, 2=3rd, 4=5th, 7=octave). */
  degree: number;
  /** Note length in beats. */
  len: number;
  /** Velocity emphasis 0..1. */
  vel: number;
  slide?: boolean;
  accent?: boolean;
}

export interface MotifAtom {
  /** 16th-note step inside a 1-bar (16-step) primary hook cell (0..15). */
  step: number;
  /** Chord-tone slot index (0=root, 1=3rd, 2=5th, 3=7th/oct, 4=9th) or passing offset. */
  chordToneIdx: number;
  /** Optional chromatic/diatonic passing step offset (-2..+2) on weak offbeats. */
  passingOffset: number;
  /** Duration in 16th steps. */
  lenSteps: number;
  /** Velocity emphasis 0..1. */
  vel: number;
  /** Optional slide / accent (for 303 acid & soaring leads). */
  slide?: boolean;
  accent?: boolean;
}

export type IntroArchetype =
  | 'atmospheric-pad'
  | 'bass-tease'
  | 'chord-hook'
  | 'arp-bloom'
  | 'perc-groove';

export type OctaveJourney =
  | 'rise-mid-drop'
  | 'drop-then-soar'
  | 'classic-peak';

export type EmotionalJourney =
  | 'hypnotic-nocturne'
  | 'euphoric-sunrise'
  | 'tension-and-release'
  | 'soulful-conversation';

export interface ProducerArc {
  /** Cohesive DJ / Generative-Model emotional thesis governing restraint, space & payoff across 80 bars! */
  journey: EmotionalJourney;
  /** Harmonic rhythm: 2 bars per chord for hypnotic club gravity, 1 bar for uplifting anthem flow. */
  barsPerChord: 1 | 2;
  /** Strict orchestration budget for the Lead seat so Drops NEVER become cluttered arcade soup! */
  leadDiscipline: 'second-half-sparse' | 'call-and-response' | 'anthem-hook';
  /** Intentional crowd-hook intro design (restricted strictly to breakbeat/bass genres!). */
  rollingIntro: boolean;
  /** Mid-drop twist: clean DJ kick-dropout on House/Techno; bass-disappears break on Bass/Jungle! */
  midDropTwist: 'bass-disappears-break' | 'jungle-switch' | 'stutter-fakeout';
  /** Drop 2 climax evolution: emotional callback on House/Melodic; frantic edits strictly on Bass/Jungle! */
  finalSwitchUp: 'frantic-jungle-edits' | 'doubletime-stutter-croak' | 'octave-anthem-climax';
  /** Enables dirty FM frog-croak formant bends & elastic pitch slides (strictly bass/underground genres!). */
  dirtyBassFlavor: boolean;
  /** Enables organic counter-accents: wooden clicks & shaker bursts (strictly tribal/dirty genres!). */
  organicEarCandy: boolean;
}

export interface TrackMotif {
  /** Core 1-bar summary atoms (derived from Bar 0 of the 4-bar hook). */
  atoms: MotifAtom[];
  /** Complete, singable 4-bar song hook (Bar 0 Call -> Bar 1 Answer/Breath -> Bar 2 Lift -> Bar 3 Resolve)! */
  hookBars: HookNote[][];
  contour: 'arch' | 'rising' | 'syncopated' | 'anthem' | 'acid';
  /** Song's signature intro identity (5 distinct opening stories so every song feels unique!). */
  introStyle: IntroArchetype;
  /** Emotional octave arc (subtle chest-vs-head register lift — NEVER shrill arcade +12 jumps!). */
  octaveJourney: OctaveJourney;
  /** Deliberate producer arrangement thesis & audience reaction blueprint! */
  producerArc: ProducerArc;
  /** Multi-bar drum sequence pattern family (0..4) so consecutive tracks have genuinely different beats! */
  drumPatternIdx: number;
  /** Macro drum phrase length (4, 8, 12, or 16 measures) driving evolving syncopations & switch-ups! */
  drumCycleLen: 4 | 8 | 12 | 16;
  /** Natural MPC / drummer groove swing amount (0.05..0.26) — eliminates robotic grid stiffness! */
  grooveSwing: number;
  /** Drummer micro-timing humanization intensity (0.5..1.0) for organic pocket feel. */
  humanizeAmt: number;
  /** Euclidean pattern driving secondary percussion. */
  euclidPerc: boolean[];
  /** Musical club chord-stab pattern (16 steps, locked to groove — never random Euclidean noise!). */
  stabGrid: boolean[];
  /** 16-step TB-303 / rolling acid accent mask. */
  acidAccent: boolean[];
  acidSlide: boolean[];
  /**
   * Chord-aware hook written against this track's real progression and picked by the critic
   * (`composer/hookWriter.ts`). Set by `generatePulseTrack` once the progression is known; when
   * present it replaces the fixed `hookBars` library for every lead style.
   */
  hook?: WrittenHook;
  /**
   * Music-theory-grounded, motif-committed 2-bar bassline written against this track's chords and
   * hook (`composer/bassComposer.ts`). Replaces hardcoded 1-bar bass templates in written mode.
   */
  bass?: WrittenBassline;
}

type RawHookNote = readonly [step: number, deg: number, len: number, slide?: boolean];
type RawFourBarHook = readonly [RawHookNote[], RawHookNote[], RawHookNote[], RawHookNote[]];

/**
 * Real Record-Producer 4-bar spacious call-and-response motifs (Kerri Chandler, Rufus Du Sol,
 * Black Coffee, Fred again.., Anyma, Daft Punk, Disclosure, Bicep, Keinemusik).
 * Built around LONG SINGING TONES, REAL SILENCE, and ZERO busy video-game / arcade riffs —
 * mirroring the exact emotional breathing space that makes the Private Room breakdowns shine!
 */
const FOUR_BAR_HOOK_LIBRARY: Record<'anthem' | 'melodic' | 'house' | 'acid', RawFourBarHook[]> = {
  anthem: [
    // 1. Bicep / Rufus Du Sol Emotional Suspension (spacious 2-note call + long breathing sustain!)
    [
      [[0, 4, 1.45], [8, 2, 1.35]],
      [[0, 1, 2.20]],
      [[0, 6, 1.45], [8, 4, 1.35]],
      [[0, 2, 1.25], [8, 0, 1.95]],
    ],
    // 2. Fred again.. / Prydz Yearning Call & Breath (holds space instead of racing!)
    [
      [[0, 0, 1.15], [6, 4, 1.65]],
      [[2, 2, 2.10]],
      [[0, 4, 1.15], [6, 6, 1.65]],
      [[2, 4, 1.10], [8, 0, 1.85]],
    ],
    // 3. Classic Euphoric Sunset Anthem (clean, vocal, deeply human cadence)
    [
      [[0, 4, 1.35], [6, 2, 0.95], [12, 0, 1.15]],
      [[0, 1, 2.15]],
      [[0, 6, 1.35], [6, 4, 0.95], [12, 2, 1.15]],
      [[0, 4, 1.45], [8, 0, 1.75]],
    ],
  ],
  melodic: [
    // 1. Anyma / Keinemusik Dark Horizon (hypnotic 1–2 long tones per bar, huge delay bloom!)
    [
      [[0, 0, 1.65], [8, 4, 1.75]],
      [[2, 2, 2.25]],
      [[0, 4, 1.55], [8, 6, 1.65]],
      [[2, 2, 2.15]],
    ],
    // 2. Black Coffee / Balearic Sunset Breath (warm minor-7th sigh + silence)
    [
      [[0, 2, 1.25], [6, 4, 1.65]],
      [],
      [[0, 4, 1.25], [6, 6, 1.65]],
      [[2, 2, 1.15], [8, 0, 1.75]],
    ],
    // 3. Soichi Terada / Liquid Soul Call (pure understated elegance)
    [
      [[2, 4, 1.35], [10, 2, 1.15]],
      [[0, 0, 1.95]],
      [[2, 6, 1.35], [10, 4, 1.15]],
      [[0, 2, 1.25], [8, 0, 1.65]],
    ],
  ],
  house: [
    // 1. Kerri Chandler / Disclosure Minimal Whisper Hook (1–2 soulful tones, whole bars of silence!)
    [
      [[6, 4, 1.15]],
      [[2, 2, 1.45]],
      [[6, 6, 1.15], [14, 4, 0.75]],
      [[2, 0, 1.65]],
    ],
    // 2. Daft Punk / Stardust Filtered Riff (short iconic pocket figure + big breath)
    [
      [[0, 2, 0.65], [6, 4, 1.15]],
      [],
      [[0, 4, 0.65], [6, 6, 1.15]],
      [[2, 2, 0.85], [8, 0, 1.35]],
    ],
    // 3. Peggy Gou / Larry Heard Late-Night Pocket (minimal, smoky, zero clutter!)
    [
      [[3, 2, 0.75], [8, 4, 1.10]],
      [[2, 0, 1.55]],
      [[3, 4, 0.75], [8, 6, 1.10]],
      [],
    ],
  ],
  acid: [
    // 1. 1987 Chicago / Berghain Hypnotic 303 Ostinato (focused dark root + resonant slide!)
    [
      [[0, 0, 0.24], [6, 6, 0.34, true], [10, 0, 0.24], [14, 2, 0.28]],
      [[0, 0, 0.24], [6, 4, 0.30], [12, 0, 0.42]],
      [[0, 0, 0.24], [6, 7, 0.34, true], [10, 6, 0.26], [14, 4, 0.28]],
      [[0, 2, 0.24], [6, 1, 0.34, true], [10, 0, 0.42]],
    ],
    // 2. Dark Warehouse Minimal 303 Lock
    [
      [[0, 0, 0.26], [6, 4, 0.30], [14, 6, 0.34, true]],
      [[0, 0, 0.26], [10, 0, 0.44]],
      [[0, 0, 0.26], [6, 6, 0.30], [14, 7, 0.34, true]],
      [[0, 4, 0.26], [10, 1, 0.34, true], [14, 0, 0.32]],
    ],
  ],
};

/**
 * Generate a cohesive, human-feeling, non-cartoonish 4-bar song blueprint anchored to the track's
 * key/scale, harmonic pace (`barsPerChord`), DJ spotlight discipline & emotional journey!
 */
export function generateTrackMotif(style: PulseStyleDef, seed: number): TrackMotif {
  const r = mulberry32(seed ^ 0x517cc1b7);
  const contour: TrackMotif['contour'] =
    style.leadStyle === 'acid-seq' ? 'acid'
      : style.leadStyle === 'trance-anthem' || style.leadStyle === 'vyra-soar' || style.leadStyle === 'future-arp' ? 'anthem'
        : style.leadStyle === 'melodic-hook' || style.leadStyle === 'flute-lead' ? 'arch'
          : 'syncopated';

  const family: keyof typeof FOUR_BAR_HOOK_LIBRARY =
    contour === 'acid' ? 'acid'
      : contour === 'anthem' ? 'anthem'
        : style.id === 'melodic-techno' ||
          style.id === 'liquid-dnb' ||
          style.id === 'organic-house' ||
          style.id === 'afro-house' ||
          style.id === 'tokyo-deep' ||
          style.id === 'sa-3step'
          ? 'melodic'
          : 'house';

  const bank = FOUR_BAR_HOOK_LIBRARY[family];
  const rawHook = bank[Math.floor(r() * bank.length)];

  const liftChoice = r() < 0.30 ? 2 : 0;

  const hookBars: HookNote[][] = rawHook.map((barNotes, barIdx) =>
    barNotes.map(([step, deg, len, slide], idx) => {
      const isStrong = step === 0 || step === 6 || step === 8 || step === 12;
      const isFinalResolve = barIdx === 3 && idx === barNotes.length - 1;
      const degree = isFinalResolve ? deg : deg + (barIdx < 2 ? liftChoice : 0);
      return {
        step,
        degree,
        len,
        vel: clampVel((isStrong ? 0.86 : 0.70) + (r() - 0.5) * 0.06),
        ...(slide ? { slide: true } : {}),
        accent: isStrong || Boolean(slide),
      };
    }),
  );

  // Backward-compatible Bar-0 atom summary
  const atoms: MotifAtom[] = (hookBars[0].length ? hookBars[0] : hookBars[2] ?? []).map((hn) => ({
    step: hn.step,
    chordToneIdx: Math.max(0, Math.min(4, hn.degree % 5)),
    passingOffset: 0,
    lenSteps: Math.max(1, hn.len * 4),
    vel: hn.vel,
    ...(hn.slide ? { slide: true } : {}),
    ...(hn.accent ? { accent: true } : {}),
  }));

  const percPulses =
    style.id === 'amapiano' || style.id === 'afro-house' || style.id === 'latin-house' || style.id === 'booty-bass' ? 5
      : style.id === 'uk-garage' || style.id === 'sa-3step' || style.id === 'dubstep-wobble' ? 5
        : 3;

  // Tasteful spacious club chord-stab grids (2-3 breathing hits per bar, NEVER frantic 6-hit spam!)
  const stabPatterns: number[][] =
    style.harmonyStyle === 'acid-stabs'
      ? [[0, 6], [2, 10], [6, 14]]
      : [[0, 6, 14], [0, 6, 11], [3, 10, 14]];
  const chosenStabSteps = stabPatterns[Math.floor(r() * stabPatterns.length)];
  const stabGrid = new Array<boolean>(16).fill(false);
  for (const s of chosenStabSteps) stabGrid[s] = true;

  const introStyles: IntroArchetype[] =
    style.id === 'melodic-techno' || style.id === 'trance' || style.id === 'vyra-melodic' || style.id === 'future-bass' || style.id === 'organic-house'
      ? ['atmospheric-pad', 'chord-hook', 'arp-bloom']
      : style.id === 'deep-house' || style.id === 'tokyo-deep' || style.id === 'piano-house' || style.id === 'french-house' || style.id === 'amapiano' || style.id === 'liquid-dnb'
        ? ['chord-hook', 'atmospheric-pad', 'perc-groove']
        : ['perc-groove', 'bass-tease', 'atmospheric-pad'];
  const introStyle = introStyles[Math.floor(r() * introStyles.length)];

  const octaveJourneys: OctaveJourney[] = ['rise-mid-drop', 'drop-then-soar', 'classic-peak'];
  const octaveJourney = octaveJourneys[Math.floor(r() * octaveJourneys.length)];

  const cyclePool: Array<4 | 8 | 12 | 16> = [8, 12, 16, 16, 8];
  const drumCycleLen = cyclePool[Math.floor(r() * cyclePool.length)];
  const drumPatternIdx = Math.floor(r() * 5);
  const baseSwingFloor =
    style.id === 'uk-garage' || style.id === 'chicago-acid' ? 0.21
      : style.id === 'amapiano' || style.id === 'sa-3step' ? 0.17
        : style.id === 'deep-house' || style.id === 'tech-house' || style.id === 'afro-house' || style.id === 'french-house' || style.id === 'organic-house' || style.id === 'latin-house' || style.id === 'tokyo-deep' ? 0.13
          : style.id === 'booty-bass' ? 0.11
            : 0.05;
  const grooveSwing = Math.max(style.swing, baseSwingFloor) + r() * 0.03;
  const humanizeAmt = 0.72 + r() * 0.28;

  // Strict Genre Purity & Intentional Emotional Journey:
  //   • Dirty bass croaks & jungle breakbeat edits stay 100% inside bass/underground styles
  //     (dubstep-wobble, riddim, uk-grime, glitchcore, Jump-Up liquid-dnb).
  //   • Every Global House, Techno, Trance & Soulful genre stays 100% pure, warm, focused & record-grade!
  const dirtyBassFlavor =
    style.id === 'dubstep-wobble' ||
    style.id === 'riddim' ||
    style.id === 'glitchcore' ||
    style.id === 'uk-grime' ||
    (style.id === 'liquid-dnb' && r() < 0.35);
  const rollingIntro =
    style.id === 'dubstep-wobble' ||
    style.id === 'riddim' ||
    style.id === 'liquid-dnb' ||
    style.id === 'uk-grime' ||
    style.id === 'glitchcore';

  const isHypnoticTwoBar =
    style.id === 'deep-house' ||
    style.id === 'tech-house' ||
    style.id === 'afro-house' ||
    style.id === 'brazilian-bass' ||
    style.id === 'organic-house' ||
    style.id === 'chicago-acid' ||
    style.id === 'sa-3step' ||
    style.id === 'amapiano' ||
    style.id === 'melodic-techno' ||
    style.id === 'peak-techno' ||
    style.id === 'dubstep-wobble' ||
    style.id === 'riddim' ||
    style.id === 'uk-grime';

  const isAnthemLead =
    style.id === 'trance' ||
    style.id === 'future-bass' ||
    style.id === 'hardstyle' ||
    style.id === 'vyra-melodic' ||
    style.id === 'melodic-techno' ||
    style.id === 'trap-festival' ||
    style.id === 'booty-bass';

  const isGroovePocketFirst =
    style.id === 'deep-house' ||
    style.id === 'tech-house' ||
    style.id === 'afro-house' ||
    style.id === 'french-house' ||
    style.id === 'brazilian-bass' ||
    style.id === 'organic-house' ||
    style.id === 'chicago-acid' ||
    style.id === 'tokyo-deep' ||
    style.id === 'sa-3step' ||
    style.id === 'amapiano' ||
    style.id === 'uk-garage' ||
    style.id === 'liquid-dnb' ||
    style.id === 'peak-techno';

  const journey: EmotionalJourney =
    style.id === 'piano-house' || style.id === 'trance' || style.id === 'organic-house' || style.id === 'future-bass' || style.id === 'vyra-melodic'
      ? 'euphoric-sunrise'
      : style.id === 'deep-house' || style.id === 'tokyo-deep' || style.id === 'latin-house' || style.id === 'french-house' || style.id === 'amapiano' || style.id === 'liquid-dnb'
        ? 'soulful-conversation'
        : style.id === 'peak-techno' || style.id === 'chicago-acid' || style.id === 'dubstep-wobble' || style.id === 'riddim' || style.id === 'uk-grime' || style.id === 'hardstyle'
          ? 'tension-and-release'
          : 'hypnotic-nocturne';

  const leadDiscipline: ProducerArc['leadDiscipline'] = isGroovePocketFirst
    ? 'second-half-sparse'
    : isAnthemLead
      ? 'anthem-hook'
      : 'call-and-response';

  const producerArc: ProducerArc = {
    journey,
    barsPerChord: isHypnoticTwoBar ? 2 : 1,
    leadDiscipline,
    rollingIntro,
    midDropTwist: dirtyBassFlavor
      ? (r() < 0.70 ? 'bass-disappears-break' : 'jungle-switch')
      : 'stutter-fakeout',
    finalSwitchUp: dirtyBassFlavor
      ? (r() < 0.55 ? 'frantic-jungle-edits' : 'doubletime-stutter-croak')
      : 'octave-anthem-climax',
    dirtyBassFlavor,
    organicEarCandy:
      dirtyBassFlavor ||
      style.id === 'afro-house' ||
      style.id === 'organic-house' ||
      style.id === 'sa-3step' ||
      style.id === 'amapiano',
  };

  return {
    atoms,
    hookBars,
    contour,
    introStyle,
    octaveJourney,
    producerArc,
    drumPatternIdx,
    drumCycleLen,
    grooveSwing,
    humanizeAmt,
    euclidPerc: euclidean(percPulses, 16, Math.floor(r() * 4)),
    stabGrid,
    acidAccent: euclidean(5, 16, Math.floor(r() * 4)),
    acidSlide: euclidean(4, 16, Math.floor(r() * 5) + 2),
  };
}

// ── Genre-Authentic Multi-Bar Drum Groove, Swing & Humanization Engine ───────

export interface BarContext {
  bar: number;
  barInSection: number;
  sectionBars: number;
  section: PulseSectionKind;
  dropNumber: number; // 1 = Drop 1, 2 = Drop 2 (bigger!)
  energy: number;
  /** The section's real energy when `energy` is lifted for drop-style writing (song verses). */
  songEnergy?: number;
  chord: ResolvedChord;
  nextChord: ResolvedChord;
  keyPc: number;
  scaleId: string;
  /** Unified band 16th swing (overrides `style.swing` so bass/chords/lead lock to drums). */
  swing?: number;
  /** Unified band 8th-note groove bounce / triplet swing (0..1). */
  swing8?: number;
}

export function composeBarDrums(
  style: PulseStyleDef,
  motif: TrackMotif,
  ctx: BarContext,
  r: () => number,
): { hits: PulseDrumHit[]; kicks: number[] } {
  const hits: PulseDrumHit[] = [];
  const kicks: number[] = [];
  const t = ctx.bar * 4;

  // Natural MPC/drummer swing + organic human timing & wrist-velocity feel!
  const sw = Math.max(ctx.swing ?? style.swing, motif.grooveSwing ?? 0.075);
  const sw8 = ctx.swing8 ?? 0;
  const hum = motif.humanizeAmt ?? 0.8;
  const pat = (motif.drumPatternIdx ?? 0) % 5;
  const cycleLen = motif.drumCycleLen ?? 16;

  // 4-, 8-, 12-, and 16-measure evolving phrase indices!
  const barInCycle = ctx.barInSection % cycleLen;
  const bar4 = ctx.barInSection % 4;
  const bar8 = ctx.barInSection % 8;
  const bar16 = ctx.barInSection % 16;
  const isBar4Turn = bar4 === 3;
  const isBar8Turn = bar8 === 7;
  const isBar12Turn = (ctx.barInSection + 1) % 12 === 0;
  const isBar16Turn = bar16 === 15;
  const isBPhase = barInCycle >= Math.floor(cycleLen * 0.5) && barInCycle < Math.floor(cycleLen * 0.75);
  const isClimaxPhase = cycleLen >= 12 && barInCycle >= Math.floor(cycleLen * 0.75);
  const isLastBar = ctx.barInSection === ctx.sectionBars - 1;
  const isPhraseEnd = (ctx.barInSection + 1) % 8 === 0;
  const isHalfPhraseEnd = (ctx.barInSection + 1) % 4 === 0;

  const velJitter = (base: number, spread = 0.10) => clampVel(base + (r() - 0.5) * spread * hum);
  const humanMicro = (drum: PulseDrumVoice, step16: number, pocket: number): number => {
    // Keep Beat 1 / 4-on-floor anchor kicks phase-tight; humanize pickups, snares, hats & perc!
    if (drum === 'kick' || drum === 'subKick') {
      const isPickup = step16 % 4 !== 0;
      return isPickup ? pocket + (r() - 0.5) * 0.008 * hum : 0;
    }
    if (drum === 'snare' || drum === 'clap') {
      // Laid-back head-nod pocket drag (+3..6 ms) + organic stick drift!
      return pocket + (0.004 + (r() - 0.35) * 0.009) * hum;
    }
    if (drum === 'hatC' || drum === 'hatO' || drum === 'shaker') {
      // Slightly eager forward club push + natural drummer wrist feel!
      return pocket + (-0.003 + (r() - 0.5) * 0.011) * hum;
    }
    return pocket + (r() - 0.5) * 0.012 * hum;
  };

  const pushHit = (step16: number, drum: PulseDrumVoice, vel: number, pocket = 0, semis?: number) => {
    // Syncopated pickup kicks also catch groove swing so broken beats bounce with the band!
    const drumSw = drum === 'kick' || drum === 'subKick' ? (step16 % 2 === 1 ? sw * 0.65 : 0) : sw;
    const drumSw8 = (drum === 'kick' || drum === 'subKick') && step16 % 4 === 0 ? 0 : sw8;
    const micro = humanMicro(drum, step16, pocket);
    const beat = t + bandStepBeat(step16, drumSw, drumSw8, micro);
    hits.push({ beat, drum, vel: clampVel(vel), ...(semis !== undefined ? { semis } : {}) });
    if (drum === 'kick') kicks.push(beat);
  };
  const pushExact = (beatOffset: number, drum: PulseDrumVoice, vel: number, semis?: number) => {
    const jitter = drum === 'kick' ? 0 : (r() - 0.5) * 0.006 * hum;
    const beat = t + Math.max(0, beatOffset + jitter);
    hits.push({ beat, drum, vel: clampVel(vel), ...(semis !== undefined ? { semis } : {}) });
    if (drum === 'kick') kicks.push(beat);
  };

  // Helper: aggressive humanized 32nd-note / triplet pitch-dropping hi-hat ratchet!
  const pushHatRatchet = (startBeat: number, count: 3 | 4 | 6, mode: '32nd' | 'triplet', startVel = 0.58) => {
    const stepBeat = mode === 'triplet' ? 1 / 6 : 0.125;
    const dropStep = count >= 4 ? -2 : -3;
    for (let k = 0; k < count; k++) {
      const semi = k === 0 ? 1 : k * dropStep;
      pushExact(startBeat + k * stepBeat, 'hatC', clampVel(startVel + k * 0.09), semi);
    }
  };

  // Helper: crisp 32nd-note crescendo Shaker Burst (authentic underground Dubstep/Jungle ear candy!)
  const pushShakerBurst = (startBeat: number, count: 3 | 4 = 4, peakVel = 0.72) => {
    for (let k = 0; k < count; k++) {
      const frac = (k + 1) / count;
      pushExact(startBeat + k * 0.125, 'shaker', clampVel(peakVel * (0.35 + 0.65 * frac)));
    }
  };

  // Helper: chopped Amen/Think Jungle Snare Edit (rapid pitched 32nd snare stutters + ghost pocket!)
  const pushJungleSnareEdit = (variant: 0 | 1 | 2, intensity = 0.85) => {
    if (variant === 0) {
      // Pre-Beat-3 rapid 32nd Amen stutter + ghost scatter
      pushExact(1.625, 'ghostSnare', 0.44 * intensity, -1);
      pushExact(1.75, 'snare', 0.66 * intensity, 2);
      pushExact(1.875, 'snare', 0.78 * intensity, 4);
      pushHit(11, 'ghostSnare', 0.48 * intensity, 0.005);
      pushHit(15, 'ghostSnare', 0.56 * intensity, 0.004);
    } else if (variant === 1) {
      // End-of-bar chopped jungle roller edit (steps 13..15.5 pitched snare chop!)
      pushHit(11, 'ghostSnare', 0.46 * intensity, 0.005);
      pushHit(13, 'snare', 0.74 * intensity, 0.003, -2);
      pushExact(3.5, 'snare', 0.84 * intensity, 0);
      pushExact(3.625, 'snare', 0.78 * intensity, 3);
      pushExact(3.75, 'snare', 0.90 * intensity, 5);
      pushExact(3.875, 'ghostSnare', 0.64 * intensity, 2);
    } else {
      // Double-time frantic jungle breakbeat chop (scattered snares + open-hat choke!)
      pushHit(3, 'ghostSnare', 0.48 * intensity, 0.004);
      pushHit(6, 'snare', 0.76 * intensity, 0.004, 1);
      pushExact(1.75, 'snare', 0.68 * intensity, 3);
      pushHit(11, 'snare', 0.80 * intensity, 0.004, -1);
      pushExact(3.375, 'snare', 0.72 * intensity, 2);
      pushExact(3.625, 'snare', 0.86 * intensity, 4);
      pushExact(3.875, 'snare', 0.92 * intensity, 6);
    }
  };

  // Breakdown / Unique Moment: intimate drums (no heavy club kick — let harmony & soloist soar)
  if (ctx.section === 'breakdown' || ctx.section === 'unique') {
    if (ctx.barInSection === 0) {
      pushHit(0, 'crash', 0.62);
    }
    if (ctx.barInSection >= Math.floor(ctx.sectionBars / 2)) {
      for (let s = 0; s < 16; s += 2) {
        const dyn = s % 4 === 2 ? 0.44 : 0.24;
        pushHit(s, 'shaker', velJitter(dyn + 0.16 * (ctx.barInSection / ctx.sectionBars)), -0.004);
      }
      if (ctx.section === 'unique' && style.id === 'amapiano') {
        for (let s = 0; s < 16; s++) {
          if (motif.euclidPerc[s]) pushHit(s, 'perc', velJitter(0.38), 0.003);
        }
      }
    }
    if (isLastBar) {
      for (const s of [8, 10, 12, 13, 14, 15]) {
        pushHit(s, 'snareRoll', 0.34 + (s - 8) * 0.09, 0, s >= 14 ? 3 : 0);
      }
      pushExact(3.625, 'snareRoll', 0.82, 5);
      pushExact(3.875, 'snareRoll', 0.92, 7);
    }
    return { hits, kicks };
  }

  // Intense 3-Stage Build Section: driving Stage 1 -> 8th-kick gallop Stage 2 -> 32nd supersonic rush
  // + dramatic 1–2 beat Pre-Drop Silence / Tape-Stop Fakeout!
  if (ctx.section === 'build') {
    const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
    const isHeavyBuild =
      style.id === 'booty-bass' ||
      style.id === 'dubstep-wobble' ||
      style.id === 'future-bass' ||
      style.id === 'peak-techno' ||
      style.id === 'vyra-melodic';
    const preDropSilence = isLastBar;

    if (ctx.barInSection === 0) {
      pushHit(0, 'crash', 0.74);
    }

    if (!preDropSilence) {
      if (frac < 0.50) {
        const kickSteps =
          style.drumGroove === 'halftime-trap' || style.drumGroove === 'dubstep-heavy'
            ? [0, 8]
            : style.drumGroove === 'booty-808'
              ? [0, 6, 10]
              : [0, 4, 8, 12];
        for (const s of kickSteps) pushHit(s, 'kick', velJitter(0.88 - frac * 0.10));
      } else if (frac < 0.78 || !isHeavyBuild) {
        for (let s = 0; s < 16; s += 2) {
          pushHit(s, 'kick', velJitter(0.74 + (s / 16) * 0.22));
        }
      } else {
        for (let s = 0; s < 8; s++) {
          pushHit(s, 'kick', velJitter(0.68 + s * 0.035));
        }
      }
    }

    // 3-stage pitch-stepped aggressive snare build roll (+0 -> +3 -> +7 -> +12 st)
    const stepInc = frac < 0.42 ? 2 : frac < 0.74 ? 1 : 0.5;
    const semiIdx = Math.min(BUILD_ROLL_SEMIS.length - 1, Math.floor(frac * BUILD_ROLL_SEMIS.length));
    const semis = BUILD_ROLL_SEMIS[semiIdx];
    const cutStep = preDropSilence ? (isHeavyBuild ? 8 : 12) : 16;
    for (let s = 0; s < cutStep; s += stepInc) {
      const progress = (ctx.barInSection + s / 16) / Math.max(1, ctx.sectionBars);
      const climbSemi =
        preDropSilence && s >= cutStep - 4
          ? 12
          : frac >= 0.74 && s >= 8
            ? BUILD_ROLL_SEMIS[Math.min(BUILD_ROLL_SEMIS.length - 1, semiIdx + 1)]
            : semis;
      pushExact(s * 0.25, 'snareRoll', 0.36 + 0.64 * progress, climbSemi);
    }

    if (!preDropSilence) {
      for (const s of [2, 6, 10, 14]) {
        pushHit(s, 'hatO', velJitter(0.44 + frac * 0.38), -0.003);
      }
      if (frac >= 0.50) {
        for (const s of [4, 12]) pushHit(s, 'clap', velJitter(0.70 + frac * 0.26), 0.005);
      }
      if (style.drumGroove === 'booty-808' && frac >= 0.35) {
        for (const s of [0, 3, 6, 10, 14]) pushHit(s, 'cowbell', velJitter(0.52 + frac * 0.36));
      }
    }

    if (preDropSilence) {
      pushHit(cutStep, 'clap', 0.98, 0);
      pushHit(cutStep, 'snare', 0.96, 0.006);
      if (isHeavyBuild) {
        pushExact(3.5, 'snare', 0.76, -2);
        pushExact(3.75, 'tom', 0.92, 0);
      }
    }
    return { hits, kicks };
  }

  // Active sections: intro, groove, drop (1 & 2), outro
  const isDrop = ctx.section === 'drop';
  const isDrop2 = isDrop && ctx.dropNumber >= 2;
  const isIntro = ctx.section === 'intro';
  const isOutro = ctx.section === 'outro';
  const secondHalfOutro = isOutro && ctx.barInSection >= Math.floor(ctx.sectionBars / 2);
  const secondHalfDrop = isDrop && ctx.barInSection >= 8;
  const isMidDropBreak = isDrop && isPhraseEnd && !isLastBar;
  const allowBeat34Kick = !isMidDropBreak && !(isDrop && isLastBar);

  // Shimmering stereo crash cymbal at every major 8-bar / 16-bar entrance!
  if (isDrop && (ctx.barInSection === 0 || ctx.barInSection % 8 === 0)) {
    pushHit(0, 'crash', isDrop2 ? 0.96 : 0.88);
  }

  // ── 1. Multi-Pattern Genre-Specific Kick, Snare & Aggressive Hat Architecture ──
  if (style.drumGroove === 'booty-808') {
    // 3+ distinct Miami / Detroit / Atlanta 808 trunk grooves across 4/8/12/16-bar arcs!
    const kickBank: number[][] = [
      [0, 6, 10],
      [0, 3, 6, 10],
      [0, 6, 10, 14],
      [0, 3, 10, 13],
      [0, 6, 9, 10],
    ];
    const barKicks = isBPhase ? kickBank[(pat + 2) % kickBank.length] : kickBank[pat % kickBank.length];
    for (const s of barKicks) {
      if (s >= 8 && (secondHalfOutro || !allowBeat34Kick)) continue;
      pushHit(s, 'kick', velJitter(s === 0 ? 1.0 : 0.90, 0.06));
      if (isDrop && (s === 0 || s === 10)) pushHit(s, 'subKick', s === 0 ? 0.84 : 0.72);
    }
    if ((isBar4Turn || isClimaxPhase) && allowBeat34Kick && !isIntro) {
      pushHit(14, 'kick', velJitter(0.86, 0.06));
    }

    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(4, 'snare', velJitter(0.95), 0.005);
      pushHit(4, 'clap', velJitter(0.88), 0.009);
      if (!isMidDropBreak) {
        pushHit(12, 'snare', velJitter(0.98), 0.005);
        pushHit(12, 'clap', velJitter(0.92), 0.010);
      }
      if (isDrop) {
        pushHit(7, 'ghostSnare', velJitter(0.46), 0.006);
        if (isBPhase || isClimaxPhase) pushHit(11, 'ghostSnare', velJitter(0.42), 0.005);
        if (allowBeat34Kick) pushHit(15, 'ghostSnare', velJitter(0.52), 0.005);
      }
    }

    if ((ctx.section === 'groove' || isDrop) && !isMidDropBreak) {
      const cowSteps = isDrop2 || isClimaxPhase ? [0, 3, 6, 8, 10, 14] : [0, 3, 6, 10, 14];
      for (const s of cowSteps) {
        pushHit(s, 'cowbell', velJitter(s === 0 || s === 6 || s === 10 ? 0.86 : 0.58, 0.12), 0.002);
      }
    }

    // Sizzling aggressive 808 hats with human wrist dynamics + 32nd & triplet ratchets!
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
      const dynVel = s % 4 === 2 ? 0.84 : s % 4 === 0 ? 0.56 : s % 4 === 3 ? 0.34 : 0.44;
      pushHit(s, 'hatC', velJitter(dynVel, 0.11), -0.003);
    }
    if (!isIntro || ctx.barInSection >= 4) {
      const openSteps = isBPhase ? [2, 6, 10, 14] : [2, 10, 14];
      for (const s of openSteps) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'hatO', velJitter(isDrop ? 0.78 : 0.58), -0.002);
      }
    }
    if (isDrop && !isMidDropBreak) {
      if (bar4 === 1 || isClimaxPhase) pushHatRatchet(2.75, 4, '32nd', 0.58);
      if (isBar4Turn || isBPhase) pushHatRatchet(1.5, 3, 'triplet', 0.64);
      if (isBar12Turn || isBar16Turn) pushHatRatchet(3.25, 6, '32nd', 0.56);
      if (isDrop2) {
        for (let s = 0; s < 16; s++) {
          if (motif.euclidPerc[s] && s % 4 !== 0) pushHit(s, 'rim', velJitter(0.56), 0.004);
        }
      }
    }
  } else if (style.drumGroove === 'dubstep-heavy') {
    // 5 Aggressive Half-Time / Riddim / Breakstep / Drill-Trap Dubstep Groove Patterns!
    const dubKickBank: number[][] = [
      [0, 10],                // 0: Classic Brixton Nuclear Half-Time
      [0, 3, 10],             // 1: Skrillex / Riddim Syncopated Stomp
      [0, 6, 10],             // 2: Heavy Driving Double-Push
      [0, 3, 11, 14],         // 3: Drill / Broken Grime Bounce
      [0, 6, 10, 14],         // 4: Relentless Breakstep Crusher
    ];
    const kSteps = isBPhase ? dubKickBank[(pat + 1) % dubKickBank.length] : dubKickBank[pat];
    for (const s of kSteps) {
      if (s >= 8 && (secondHalfOutro || !allowBeat34Kick)) continue;
      pushHit(s, 'kick', velJitter(s === 0 ? 1.0 : 0.90, 0.06));
      if (isDrop && s === 0) pushHit(0, 'subKick', 0.82);
    }
    if (isBar4Turn && allowBeat34Kick && !isIntro) pushHit(14, 'kick', velJitter(0.86));

    // NUCLEAR Beat-3 Snare + Wide Clap + Evolving 4/8/12/16-bar Snare Switch-ups!
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(8, 'snare', velJitter(1.0, 0.03), 0.004);
      pushHit(8, 'clap', velJitter(0.96, 0.04), 0.009);
      // Aggressive syncopated second snare hit on Bar 4 / B-phase / Climax!
      if (isDrop && !isMidDropBreak) {
        pushHit(5, 'ghostSnare', velJitter(0.42), 0.005);
        pushHit(15, 'ghostSnare', velJitter(0.54), 0.004);
        if (isBar4Turn || pat === 1 || isClimaxPhase) {
          pushHit(14, 'snare', velJitter(0.84), 0.003);
        }
        if (isBPhase && bar4 === 2) {
          // Unexpected double-snare fakeout accent on step 11!
          pushHit(11, 'snare', velJitter(0.72), 0.004, 2);
        }
      }
    }

    // Aggressive Metallic Hats: alternate 8th / driving 16th / triplet-burst across 16-bar arc!
    const hatStride = isClimaxPhase || pat === 2 || pat === 3 ? 1 : 2;
    for (let s = 0; s < 16; s += hatStride) {
      if (isIntro && ctx.barInSection < 4 && s % 4 !== 2) continue;
      const dyn = s % 4 === 2 ? 0.84 : s % 2 === 0 ? 0.56 : 0.34;
      pushHit(s, 'hatC', velJitter(dyn, 0.11), -0.003);
    }
    if (isDrop && !isMidDropBreak) {
      for (const s of [2, 6, 10, 14]) {
        pushHit(s, 'hatO', velJitter(s === 6 || s === 14 ? 0.78 : 0.58), -0.002);
      }
      for (const s of [3, 7, 11]) {
        if (motif.euclidPerc[s]) pushHit(s, 'perc', velJitter(0.62), 0.003);
      }
      if (bar4 === 1 || isBPhase) pushHatRatchet(1.5, 4, '32nd', 0.56);
      if (isBar4Turn || isClimaxPhase) pushHatRatchet(3.5, 4, '32nd', 0.62);
      if (pat === 3 && bar4 === 2) pushHatRatchet(2.5, 3, 'triplet', 0.64);
      if (isDrop2 || secondHalfDrop || isBPhase) {
        for (const s of [0, 4, 8, 12]) pushHit(s, 'ride', velJitter(s === 8 ? 0.82 : 0.64));
      }
    }
  } else if (style.drumGroove === 'dnb-roller') {
    // 5 Diverse Aggressive 174 BPM DnB / Jungle / Neurofunk / Drumstep-Switch Patterns!
    const isDrumstepSwitch = isDrop && pat === 3 && isBPhase; // Bars 9–12 flip into crushing half-time!
    if (isDrumstepSwitch) {
      pushHit(0, 'kick', velJitter(1.0));
      if (allowBeat34Kick) pushHit(10, 'kick', velJitter(0.92));
      pushHit(8, 'snare', velJitter(1.0), 0.004);
      pushHit(8, 'clap', velJitter(0.90), 0.008);
      pushHit(14, 'ghostSnare', velJitter(0.56), 0.005);
      for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) pushHit(s, 'hatC', velJitter(s % 4 === 2 ? 0.82 : 0.54));
      for (const s of [2, 10]) pushHit(s, 'hatO', velJitter(0.76));
    } else {
      const dnbKicks: number[][] = [
        [0, 10],         // 0: Classic Two-Step Amen
        [0, 10, 14],     // 1: Neurofunk Rolling Punch
        [0, 3, 10],      // 2: Jungle Apache Bounce
        [0, 6, 10],      // 3: Tech-Step Slam
        [0, 10],         // 4: Soulful Ghost-Heavy Liquid
      ];
      for (const s of dnbKicks[pat]) {
        if (s >= 8 && (secondHalfOutro || !allowBeat34Kick)) continue;
        pushHit(s, 'kick', velJitter(s === 0 ? 1.0 : 0.90, 0.06));
      }
      if (!isIntro || ctx.barInSection >= 4) {
        pushHit(4, 'snare', velJitter(0.96), 0.005);
        // Neurofunk / Jungle snare switch-up on Bar 4 / Bar 12: move snare 2 to step 14!
        const snare2Step = (pat === 1 || pat === 2) && (isBar4Turn || isBar12Turn) ? 14 : 12;
        if (!isMidDropBreak) pushHit(snare2Step, 'snare', velJitter(0.98), 0.005);
        if (isDrop) pushHit(4, 'clap', velJitter(0.68), 0.009);
        pushHit(7, 'ghostSnare', velJitter(0.54), 0.006);
        pushHit(9, 'ghostSnare', velJitter(0.44), 0.004);
        if (!isMidDropBreak) pushHit(15, 'ghostSnare', velJitter(0.58), 0.005);
        if (pat === 2 || isClimaxPhase) pushHit(11, 'ghostSnare', velJitter(0.48), 0.005);
      }
      for (let s = 0; s < 16; s++) {
        if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
        const accent = s % 4 === 2 ? 0.84 : s % 2 === 0 ? 0.56 : 0.34;
        pushHit(s, 'hatC', velJitter(accent, 0.11), -0.004);
        if (isDrop) pushHit(s, 'shaker', velJitter(s % 2 === 0 ? 0.50 : 0.26), 0.002);
      }
      if (isDrop && !isMidDropBreak) {
        pushHit(2, 'hatO', velJitter(0.66));
        pushHit(10, 'hatO', velJitter(0.70));
        if (isBar4Turn || isClimaxPhase) pushHatRatchet(3.5, 4, '32nd', 0.60);
      }
      if (isDrop2 || secondHalfDrop || isBPhase) {
        for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) pushHit(s, 'ride', velJitter(s % 4 === 0 ? 0.72 : 0.44));
      }
    }
  } else if (style.drumGroove === 'halftime-trap') {
    // 5 Aggressive Trap / Festival Future Bass Patterns with Ratchet Rolls & Swung Pockets!
    const trapKicks: number[][] = [
      [0, 10],
      [0, 6, 10],
      [0, 3, 10, 14],
      [0, 6, 11],
      [0, 3, 6, 10],
    ];
    const kSteps = isBPhase ? trapKicks[(pat + 2) % trapKicks.length] : trapKicks[pat];
    for (const s of kSteps) {
      if (s >= 8 && (secondHalfOutro || !allowBeat34Kick)) continue;
      pushHit(s, 'kick', velJitter(s === 0 ? 1.0 : 0.90, 0.06));
      if (isDrop && s === 0) pushHit(0, 'subKick', 0.86);
    }
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(8, 'snare', velJitter(0.98), 0.005);
      pushHit(8, 'clap', velJitter(0.92), 0.010);
      if (isDrop && !isMidDropBreak) {
        pushHit(3, 'rim', velJitter(0.54), 0.004);
        if (isBar4Turn || isClimaxPhase) pushHit(14, 'snare', velJitter(0.78), 0.004);
        if (isBPhase) pushHit(15, 'ghostSnare', velJitter(0.48), 0.005);
      }
    }
    const stride = isClimaxPhase || pat >= 2 ? 1 : 2;
    for (let s = 0; s < 16; s += stride) {
      const accent = s % 4 === 0 ? 0.76 : s % 4 === 2 ? 0.64 : 0.34;
      pushHit(s, 'hatC', velJitter(accent, 0.12), -0.003);
    }
    if (isDrop && !isMidDropBreak) {
      pushHit(6, 'hatO', velJitter(0.74));
      pushHit(14, 'hatO', velJitter(0.78));
      if (bar4 === 1 || isBPhase) pushHatRatchet(1.25, 3, 'triplet', 0.60);
      if (isBar4Turn || isClimaxPhase) pushHatRatchet(3.25, 4, '32nd', 0.62);
      if (isBar8Turn || isBar12Turn) pushHatRatchet(2.5, 6, '32nd', 0.56);
      if (secondHalfDrop || isDrop2) {
        for (const s of [0, 4, 8, 12]) pushHit(s, 'ride', velJitter(0.62));
      }
    }
  } else if (style.drumGroove === 'ukg-2step') {
    // 5 Swung South London 2-Step / Speed Garage / Grimey Skipper Patterns!
    const ukgKicks: number[][] = [
      [0, 10],            // 0: Classic 2-Step
      [0, 4, 8, 12],      // 1: 4x4 Speed Garage / Bassline (drops to 2-step on Bar 4/8!)
      [0, 3, 10, 14],     // 2: Dark Grimey Skipper
      [0, 6, 10],         // 3: Bouncy Broken UKG
      [0, 10, 14],        // 4: Syncopated Shuffle Step
    ];
    const use4x4 = pat === 1 && !isBar4Turn && !isMidDropBreak;
    const kSteps = use4x4 ? ukgKicks[1] : isBPhase ? ukgKicks[(pat + 2) % ukgKicks.length] : ukgKicks[pat === 1 ? 0 : pat];
    for (const s of kSteps) {
      if (s >= 8 && (secondHalfOutro || !allowBeat34Kick)) continue;
      pushHit(s, 'kick', velJitter(s === 0 ? 0.98 : 0.88, 0.06));
    }
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(4, 'snare', velJitter(0.92), 0.007);
      pushHit(4, 'clap', velJitter(0.78), 0.011);
      if (!isMidDropBreak) {
        pushHit(12, 'snare', velJitter(0.94), 0.007);
        pushHit(12, 'clap', velJitter(0.82), 0.011);
      }
      pushHit(7, 'rim', velJitter(0.68), 0.005);
      if (isBPhase || pat === 2) pushHit(2, 'rim', velJitter(0.58), 0.004);
      pushHit(15, 'ghostSnare', velJitter(0.52), 0.006);
    }
    for (let s = 0; s < 16; s++) {
      if (s === 0 || s === 4 || s === 8 || s === 12) continue;
      if (s % 2 === 1 || s % 4 === 2) {
        pushHit(s, 'hatC', velJitter(s % 4 === 2 ? 0.82 : 0.44, 0.12), -0.002);
      }
    }
    if (isDrop && !isMidDropBreak) {
      for (const s of isBPhase ? [2, 6, 10, 14] : [2, 10]) pushHit(s, 'hatO', velJitter(0.72));
      if (isBar4Turn || isClimaxPhase) pushHatRatchet(3.5, 3, 'triplet', 0.62);
      for (let s = 0; s < 16; s++) if (motif.euclidPerc[s]) pushHit(s, 'shaker', velJitter(0.54));
    }
  } else if (style.drumGroove === 'amapiano-log') {
    // 4 Swung Joburg Amapiano / Afro-Tech Groove Patterns!
    const amaKicks = pat % 2 === 0 || !isBPhase ? [0, 4, 8, 12] : [0, 4, 8, 12, 15];
    for (const s of amaKicks) {
      if (s >= 8 && !allowBeat34Kick) continue;
      pushHit(s, 'kick', velJitter(s === 0 ? 0.96 : s === 15 ? 0.72 : 0.88));
    }
    if (!isIntro || ctx.barInSection >= 4) {
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(0.88), 0.009);
      if (isDrop) {
        pushHit(4, 'rim', velJitter(0.76), 0.005);
        if (isBPhase || isClimaxPhase) pushHit(12, 'snare', velJitter(0.70), 0.006);
      }
      pushHit(6, 'rim', velJitter(0.58), 0.004);
      pushHit(14, 'rim', velJitter(0.64), 0.004);
    }
    for (let s = 0; s < 16; s++) {
      const shVel = s % 4 === 2 ? 0.78 : s % 4 === 3 ? 0.58 : s % 4 === 1 ? 0.40 : 0.28;
      pushHit(s, 'shaker', velJitter(shVel, 0.11), 0.002);
      if (isDrop && s % 4 === 2) pushHit(s, 'hatC', velJitter(0.62, 0.10), -0.003);
    }
    for (let s = 0; s < 16; s++) {
      if (motif.euclidPerc[s] && s % 4 !== 0) pushHit(s, 'perc', velJitter(0.60));
    }
    if (isDrop && (bar4 === 1 || bar4 === 3)) {
      pushHit(11, 'tom', velJitter(0.84), 0, 0);
      pushHit(14, 'tom', velJitter(0.90), 0, -5);
    }
  } else if (style.drumGroove === 'riddim-stomp') {
    // Riddim / Trench Bass: hypnotic swung quarter-note kick stomp + nuclear Beat-3 clap/snare!
    const ridKicks = isBPhase || pat % 2 === 1 ? [0, 4, 8, 12, 14] : [0, 4, 8, 12];
    for (const s of ridKicks) {
      if (s >= 8 && (secondHalfOutro || !allowBeat34Kick)) continue;
      pushHit(s, 'kick', velJitter(s === 0 || s === 8 ? 1.0 : 0.90, 0.05));
    }
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(8, 'snare', velJitter(1.0, 0.02), 0.004);
      pushHit(8, 'clap', velJitter(0.98, 0.03), 0.009);
      if (isDrop && !isMidDropBreak) {
        pushHit(4, 'clap', velJitter(0.68), 0.007);
        pushHit(12, 'clap', velJitter(0.72), 0.007);
        if (isBar4Turn || isClimaxPhase) pushHit(14, 'snare', velJitter(0.86), 0.003);
      }
    }
    for (const s of [2, 6, 10, 14]) {
      if (s >= 10 && isMidDropBreak) continue;
      pushHit(s, 'hatC', velJitter(0.86, 0.09), -0.003);
      if (isDrop) pushHit(s, 'hatO', velJitter(s === 6 || s === 14 ? 0.78 : 0.56), -0.002);
    }
    if (isDrop && !isMidDropBreak && (isBar4Turn || isBPhase)) {
      pushHatRatchet(3.5, 4, '32nd', 0.62);
    }
    if (isDrop2 || secondHalfDrop) {
      for (const s of [0, 4, 8, 12]) pushHit(s, 'ride', velJitter(s === 8 ? 0.80 : 0.62));
    }
  } else if (style.drumGroove === 'grime-eski') {
    // East London 140 BPM UK Grime / Eskibeat: skippy broken 808 kicks, razor rims & laser trap hats!
    const grimeKickBank: number[][] = [
      [0, 3, 10],
      [0, 6, 10, 14],
      [0, 3, 6, 10],
      [0, 10, 13],
      [0, 3, 10, 14],
    ];
    const gKicks = isBPhase ? grimeKickBank[(pat + 2) % grimeKickBank.length] : grimeKickBank[pat];
    for (const s of gKicks) {
      if (s >= 8 && (secondHalfOutro || !allowBeat34Kick)) continue;
      pushHit(s, 'kick', velJitter(s === 0 ? 1.0 : 0.90, 0.06));
      if (isDrop && s === 0) pushHit(0, 'subKick', 0.80);
    }
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(8, 'snare', velJitter(0.98), 0.004);
      pushHit(8, 'clap', velJitter(0.92), 0.008);
      if (isDrop && !isMidDropBreak) {
        // Signature East London offbeat rimshots & Grime step-14 snare stab!
        pushHit(2, 'rim', velJitter(0.70), 0.004);
        pushHit(7, 'rim', velJitter(0.64), 0.004);
        pushHit(11, 'rim', velJitter(0.68), 0.004);
        pushHit(15, 'ghostSnare', velJitter(0.54), 0.005);
        if (bar4 % 2 === 1 || isClimaxPhase) pushHit(14, 'snare', velJitter(0.84), 0.003);
      }
    }
    for (let s = 0; s < 16; s += isClimaxPhase ? 1 : 2) {
      const dyn = s % 4 === 2 ? 0.82 : s % 4 === 0 ? 0.56 : 0.36;
      pushHit(s, 'hatC', velJitter(dyn, 0.11), -0.003);
    }
    if (isDrop && !isMidDropBreak) {
      pushHit(6, 'hatO', velJitter(0.72));
      pushHit(14, 'hatO', velJitter(0.76));
      if (bar4 === 1 || isBPhase) pushHatRatchet(1.5, 3, 'triplet', 0.62);
      if (isBar4Turn || isClimaxPhase) pushHatRatchet(3.25, 4, '32nd', 0.64);
    }
  } else if (style.drumGroove === 'glitch-break') {
    // Glitchcore / Hyperclub: shattered chopped breakbeats, hyper snare stutters & scattered hats!
    const glKicks = pat % 2 === 0 ? [0, 3, 6, 10] : [0, 6, 10, 13];
    for (const s of glKicks) {
      if (s >= 8 && (secondHalfOutro || !allowBeat34Kick)) continue;
      pushHit(s, 'kick', velJitter(s === 0 ? 1.0 : 0.90, 0.07));
    }
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(4, 'snare', velJitter(0.94), 0.004);
      pushHit(4, 'clap', velJitter(0.84), 0.008);
      if (!isMidDropBreak) {
        pushHit(12, 'snare', velJitter(0.98), 0.004);
        pushHit(12, 'clap', velJitter(0.88), 0.008);
        pushHit(7, 'ghostSnare', velJitter(0.56), 0.005, 2);
        pushHit(15, 'ghostSnare', velJitter(0.62), 0.004, 4);
      }
    }
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
      const dyn = s % 4 === 2 ? 0.84 : s % 2 === 0 ? 0.52 : 0.36;
      pushHit(s, 'hatC', velJitter(dyn, 0.14), -0.003, s === 15 ? -3 : undefined);
    }
    if (isDrop && !isMidDropBreak) {
      pushHit(2, 'hatO', velJitter(0.74));
      pushHit(10, 'hatO', velJitter(0.78));
      if (bar4 === 1) pushJungleSnareEdit(0, 0.88);
      if (bar4 === 3) pushHatRatchet(3.25, 6, '32nd', 0.64);
      if (isBPhase || isClimaxPhase) pushJungleSnareEdit(2, 0.92);
    }
  } else if (style.drumGroove === 'hardstyle-tok') {
    // 150 BPM Hardstyle / Raw Euphoric: PITCHED TOK-KICK following the chord progression on Drops!
    let kickSemi = 0;
    if (isDrop) {
      let diff = (ctx.chord.rootPc - ctx.keyPc + 12) % 12;
      if (diff > 6) diff -= 12; // keep pitched tok-kick punchy within -5..+6 semitones!
      kickSemi = diff;
    }
    for (const s of allowBeat34Kick ? [0, 4, 8, 12] : [0, 4]) {
      pushHit(s, 'kick', velJitter(1.0, 0.02), 0, isDrop ? kickSemi : 0);
    }
    // Iconic 150 BPM Hardstyle Bar-4 / Bar-8 rapid Tok-Kick roll!
    if (isDrop && isBar4Turn && !isMidDropBreak) {
      pushExact(3.25, 'kick', 0.86, kickSemi);
      pushExact(3.50, 'kick', 0.92, kickSemi + 2);
      pushExact(3.75, 'kick', 0.98, kickSemi + 4);
    }
    if (!isIntro && !secondHalfOutro) {
      pushHit(4, 'clap', velJitter(0.96), 0.004);
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(0.98), 0.004);
      if (isDrop) {
        pushHit(4, 'snare', velJitter(0.84), 0.003);
        if (!isMidDropBreak) pushHit(12, 'snare', velJitter(0.88), 0.003);
      }
    }
    for (const s of [2, 6, 10, 14]) {
      if (s >= 10 && isMidDropBreak) continue;
      pushHit(s, 'hatO', velJitter(isDrop ? 0.84 : 0.62), -0.002);
      pushHit(s, 'hatC', velJitter(0.76), -0.003);
    }
    if (isDrop2 || secondHalfDrop) {
      for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) pushHit(s, 'ride', velJitter(s % 4 === 2 ? 0.72 : 0.44));
    }
  } else if (style.drumGroove === 'afro-tribal') {
    // Authentic Afro House / Organic House (Keinemusik, Black Coffee, Tulum): warm deep 4x4 kick,
    // lush continuous dynamic shakers, sparse wooden rims & hypnotic tuned conga toms — ZERO trap clutter!
    const kickSteps = allowBeat34Kick ? [0, 4, 8, 12] : [0, 4];
    for (const s of kickSteps) pushHit(s, 'kick', velJitter(s === 0 ? 0.98 : 0.90, 0.05));
    if (!isIntro && !secondHalfOutro) {
      pushHit(4, 'clap', velJitter(isDrop ? 0.72 : 0.56), 0.008);
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(isDrop ? 0.76 : 0.60), 0.008);
    }
    // Signature hypnotic dynamic 16th Afro shakers (gentle pulse from Bar 0, blooming in Drop!)
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 2 && s % 2 === 1) continue;
      const dyn = s % 4 === 2 ? 0.76 : s % 4 === 3 ? 0.46 : s % 4 === 1 ? 0.34 : 0.24;
      pushHit(s, 'shaker', velJitter(dyn * (isDrop ? 1.0 : 0.78), 0.10), -0.003);
    }
    if (ctx.section === 'groove' || isDrop) {
      for (const s of [2, 6, 10, 14]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'hatO', velJitter(isDrop ? 0.64 : 0.46), -0.002);
      }
      // Tresillo wooden rim accents (clean, warm, never random!)
      for (const s of bar4 % 2 === 0 ? [3, 6, 14] : [3, 10]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'rim', velJitter(isDrop ? 0.58 : 0.44), 0.005);
      }
      // Subtle tuned conga-tom polyrhythm on odd bars of Drops!
      if (isDrop && !isMidDropBreak && bar4 % 2 === 1) {
        pushHit(6, 'tom', velJitter(0.68), 0.003, 5);
        pushHit(11, 'tom', velJitter(0.64), 0.004, 2);
        pushHit(14, 'tom', velJitter(0.74), 0.003, -2);
      }
    }
  } else if (style.drumGroove === 'latin-clave') {
    // Authentic Latin / Tropical House (Louie Vega / Masters at Work / Ibiza): 4x4 club kick +
    // iconic 3-2 Son Clave wooden rims [0, 3, 6, 10, 12], warm cowbell & rolling congas!
    const kickSteps = allowBeat34Kick ? [0, 4, 8, 12] : [0, 4];
    for (const s of kickSteps) pushHit(s, 'kick', velJitter(s === 0 ? 0.98 : 0.92, 0.05));
    if (!isIntro && !secondHalfOutro) {
      pushHit(4, 'clap', velJitter(isDrop ? 0.84 : 0.68), 0.006);
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(isDrop ? 0.88 : 0.72), 0.006);
    }
    // Authentic 3-2 Clave across 2-bar phrasing (Bar A: 3-side [0, 6, 12]; Bar B: 2-side [4, 10])!
    const claveSteps = ctx.bar % 2 === 0 ? [0, 6, 12] : [4, 10];
    for (const s of claveSteps) {
      if (s >= 10 && isMidDropBreak) continue;
      pushHit(s, 'rim', velJitter(isDrop ? 0.76 : 0.58), 0.004);
    }
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
      pushHit(s, 'shaker', velJitter(s % 4 === 2 ? 0.72 : s % 2 === 0 ? 0.42 : 0.28, 0.09), -0.003);
    }
    if (ctx.section === 'groove' || isDrop) {
      for (const s of [2, 6, 10, 14]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'hatO', velJitter(isDrop ? 0.70 : 0.52), -0.002);
      }
      // Rolling Latin tumbao conga toms!
      if (isDrop && !isMidDropBreak) {
        pushHit(3, 'tom', velJitter(0.62), 0.004, 5);
        pushHit(7, 'tom', velJitter(0.70), 0.004, 2);
        pushHit(14, 'tom', velJitter(0.76), 0.004, -3);
        if (secondHalfDrop || isDrop2) {
          for (const s of [0, 6, 10, 14]) pushHit(s, 'cowbell', velJitter(s === 0 || s === 10 ? 0.58 : 0.42), 0.003);
        }
      }
    }
  } else if (style.drumGroove === 'french-disco' || style.drumGroove === 'piano-909') {
    // Classic Paris French Touch (Daft Punk / Stardust) & 90s Hacienda Piano House / Chicago Jackin':
    // Pumping 909 kick, crisp layered clap+snare, bright sizzling offbeat 909 open hats & swung 16ths!
    const isFrench = style.drumGroove === 'french-disco';
    const kickSteps = allowBeat34Kick ? [0, 4, 8, 12] : [0, 4];
    for (const s of kickSteps) pushHit(s, 'kick', velJitter(s === 0 ? 1.0 : 0.94, 0.04));
    if (!isIntro && !secondHalfOutro) {
      pushHit(4, 'clap', velJitter(isDrop ? 0.94 : 0.78), 0.006);
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(isDrop ? 0.96 : 0.80), 0.006);
      if (isDrop || !isFrench) {
        pushHit(4, 'snare', velJitter(isDrop ? 0.82 : 0.62), 0.004);
        if (!isMidDropBreak) pushHit(12, 'snare', velJitter(isDrop ? 0.86 : 0.66), 0.004);
      }
    }
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
      const dyn = s % 4 === 2 ? 0.84 : s % 4 === 3 ? 0.46 : s % 4 === 0 ? 0.30 : 0.36;
      pushHit(s, 'hatC', velJitter(dyn, 0.09), -0.003);
    }
    if (ctx.section === 'groove' || isDrop || (isOutro && !secondHalfOutro)) {
      for (const s of [2, 6, 10, 14]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'hatO', velJitter(isDrop ? 0.82 : 0.62), -0.002);
      }
    }
    if (isDrop && (secondHalfDrop || isDrop2) && !isMidDropBreak) {
      for (const s of [2, 6, 10, 14]) pushHit(s, 'ride', velJitter(isFrench ? 0.66 : 0.60));
    }
  } else if (style.drumGroove === 'sa-3step') {
    // Authentic South African 3-Step / Gqom (Durban & Johannesburg): hypnotic dotted-eighth 3-step
    // kick pulse [0, 3, 6, 8, 11, 14] / [0, 3, 6, 12] + dark cavernous wooden perc & rolling shakers!
    const threeStepSteps =
      !allowBeat34Kick
        ? [0, 3, 6]
        : bar4 % 2 === 0
          ? [0, 3, 6, 12]
          : [0, 3, 6, 8, 11, 14];
    for (const s of threeStepSteps) {
      pushHit(s, 'kick', velJitter(s === 0 || s === 8 ? 1.0 : 0.88, 0.05));
    }
    if (!isIntro && !secondHalfOutro) {
      pushHit(4, 'clap', velJitter(isDrop ? 0.80 : 0.62), 0.007);
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(isDrop ? 0.84 : 0.66), 0.007);
    }
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 2 && s % 2 === 1) continue;
      pushHit(s, 'shaker', velJitter(s % 4 === 2 ? 0.74 : s % 4 === 3 ? 0.44 : 0.28, 0.09), -0.003);
    }
    if (ctx.section === 'groove' || isDrop) {
      for (const s of [2, 6, 10, 14]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'hatO', velJitter(isDrop ? 0.62 : 0.46), -0.002);
      }
      for (const s of [3, 6, 11, 14]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'perc', velJitter(isDrop ? 0.66 : 0.48), 0.004);
      }
    }
  } else {
    // Four-on-the-Floor Deep House / Tech House / Brazilian Bass / Tokyo Deep / Techno / Trance / VYRA:
    // Clean, cohesive club pocket — ZERO cheesy trap hi-hat ratchets or chaotic random fills!
    const isTechno = style.drumGroove === 'techno-drive';
    const isWarmHouse =
      style.id === 'deep-house' ||
      style.id === 'tokyo-deep' ||
      style.id === 'brazilian-bass' ||
      style.id === 'tech-house';
    const kickSteps = allowBeat34Kick ? [0, 4, 8, 12] : [0, 4];

    for (const s of kickSteps) {
      pushHit(s, 'kick', velJitter(s === 0 ? 1.0 : 0.94, 0.04));
    }
    // Subtle Bar-4 / Bar-8 ghost-kick bounce pickup ONLY on Bar 3 of a 4-bar phrase!
    if (isDrop && allowBeat34Kick && isBar4Turn && !isBar8Turn && pat % 2 === 0) {
      pushHit(14, 'kick', velJitter(0.68, 0.05));
    }

    // Crisp, tasteful club Clap & Snare backbeats (clean & deep — never loud cartoon snare spam!)
    if (!isIntro && !secondHalfOutro) {
      pushHit(4, 'clap', velJitter(isDrop ? 0.90 : 0.74), 0.006);
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(isDrop ? 0.92 : 0.76), 0.006);
    }
    if (isDrop && !isWarmHouse) {
      const snVel = isTechno ? 0.78 : 0.84;
      pushHit(4, 'snare', velJitter(snVel), 0.004);
      if (!isMidDropBreak) pushHit(12, 'snare', velJitter(snVel + 0.04), 0.004);
    } else if (isDrop && isWarmHouse && !isMidDropBreak && (pat === 1 || isDrop2)) {
      // Subtle tucked snare layer on Deep/Tech House Drop 2 only for warm pocket lift
      pushHit(4, 'snare', velJitter(0.56), 0.005);
      pushHit(12, 'snare', velJitter(0.60), 0.005);
    }

    // Clean, Humanized 909 / Club Hi-Hat Pocket (no chaotic 32nd trap ratchets in House/Techno!)
    const hatGrooveShape = pat % 3;
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
      const baseVel =
        hatGrooveShape === 0
          ? (s % 4 === 2 ? 0.82 : s % 4 === 0 ? 0.28 : s % 4 === 3 ? 0.48 : 0.34)
          : hatGrooveShape === 1
            ? (s % 4 === 2 ? 0.80 : s % 4 === 1 ? 0.46 : s % 4 === 3 ? 0.42 : 0.24)
            : (s % 2 === 0 ? 0.64 : 0.36);
      pushHit(s, 'hatC', velJitter(baseVel, 0.09), -0.003);
    }

    // Sizzling 909 offbeat Open Hats!
    if (ctx.section === 'groove' || isDrop || (isOutro && !secondHalfOutro)) {
      for (const s of [2, 6, 10, 14]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'hatO', velJitter(isDrop ? 0.78 : 0.56), -0.002);
      }
    }

    if (isDrop && !isMidDropBreak) {
      // Subtle shaker pulse in Drop second half / Drop 2
      if (secondHalfDrop || isDrop2) {
        for (const s of [1, 5, 9, 13]) pushHit(s, 'shaker', velJitter(0.36), 0.002);
      }
      // Clean sparse rim/perc accent on Bar B only (NEVER busy random Euclidean noise every bar!)
      if (ctx.bar % 2 === 1) {
        pushHit(isTechno ? 11 : 14, isTechno ? 'perc' : 'rim', velJitter(0.48), 0.004);
      }
    }
    if (isDrop2 || secondHalfDrop) {
      for (const s of [2, 6, 10, 14]) pushHit(s, 'ride', velJitter(isDrop2 ? 0.62 : 0.46));
    }
  }

  // ── 2. Authentic Genre-True Turnarounds (DJ Kick-Dropouts for House/Techno; Heavy Fills for Bass/DnB!) ──
  const isHouseOrClub =
    style.drumGroove === 'four-floor' ||
    style.drumGroove === 'afro-tribal' ||
    style.drumGroove === 'latin-clave' ||
    style.drumGroove === 'french-disco' ||
    style.drumGroove === 'piano-909' ||
    style.drumGroove === 'sa-3step' ||
    style.drumGroove === 'amapiano-log';

  // Major 8- and 16-bar phrase turnarounds
  if ((ctx.section === 'groove' || isDrop) && (isBar8Turn || isBar16Turn || (isDrop && isLastBar))) {
    const bigClimaxFill = isBar16Turn || (isDrop && isLastBar);
    if (isHouseOrClub) {
      // Real House DJ turnaround: subtle single clap/snare pickup + open-hat lift into Bar 1 (ZERO cartoon tom-fill soup!)
      pushHit(12, 'clap', 0.84, 0.004);
      pushHit(14, 'hatO', 0.78, -0.002);
      if (bigClimaxFill) pushHit(15, 'snare', 0.76, 0.003);
    } else if (style.drumGroove === 'dubstep-heavy' || style.drumGroove === 'riddim-stomp') {
      pushHit(10, 'snare', 0.84, 0);
      pushHit(12, 'tom', 0.88, 0, 5);
      pushHit(13, 'tom', 0.92, 0, 0);
      pushHit(14, 'snare', 0.98, 0);
      if (bigClimaxFill) {
        pushExact(3.625, 'snare', 0.94, 2);
        pushExact(3.75, 'snare', 0.98, 4);
        pushExact(3.875, 'clap', 0.98);
      } else {
        pushExact(3.75, 'snare', 0.96, 2);
        pushExact(3.875, 'clap', 0.94);
      }
    } else if (style.drumGroove === 'booty-808' || style.drumGroove === 'grime-eski') {
      pushHit(9, 'cowbell', 0.86);
      pushHit(12, 'tom', 0.88, 0, 2);
      pushHit(14, 'snare', 0.96);
      pushExact(3.75, 'clap', 0.96);
    } else if (style.drumGroove === 'dnb-roller' || style.drumGroove === 'glitch-break') {
      for (const s of [10, 11, 13, 14, 15]) pushHit(s, 'snare', 0.66 + (s - 10) * 0.07);
      if (bigClimaxFill) pushExact(3.625, 'snare', 0.88, 2);
      pushExact(3.875, 'snare', 0.98, 3);
    } else if (style.drumGroove === 'techno-drive') {
      pushHit(12, 'clap', 0.92, 0);
      pushHit(14, 'tom', 0.82, 0, 3);
      pushHit(15, 'clap', 0.96, 0);
    } else {
      pushHit(12, 'snare', 0.88);
      pushHit(14, 'clap', 0.86);
      if (bigClimaxFill) pushExact(3.875, 'snare', 0.94, 2);
    }
  }

  // ── 3. Strictly Genre-Gated Breakbeat / Dirty Bass Layer (NEVER bleeds into House/Techno/Trance!) ──
  const arc = motif.producerArc;
  const isFranticFinal = isDrop2 && ctx.barInSection >= Math.max(8, ctx.sectionBars - 8);
  const isJungleHybrid =
    style.drumGroove === 'dubstep-heavy' ||
    style.drumGroove === 'riddim-stomp' ||
    style.drumGroove === 'dnb-roller' ||
    style.drumGroove === 'glitch-break' ||
    style.drumGroove === 'grime-eski' ||
    arc.dirtyBassFlavor;

  // Rolling Intro (strictly Bass/Jungle/Breakbeat genres!)
  if (isIntro && arc.rollingIntro && isJungleHybrid) {
    pushHit(7, 'ghostSnare', velJitter(0.42), 0.005);
    pushHit(15, 'ghostSnare', velJitter(0.48), 0.004);
    if (ctx.barInSection >= 2) {
      pushHit(3, 'rim', velJitter(0.54), 0.004);
      if (bar4 % 2 === 1) pushShakerBurst(2.5, 4, 0.62);
      if (isBar4Turn) pushJungleSnareEdit(0, 0.70);
    }
  }

  // Dirty Dubstep × Jungle Crossover: chopped Amen snare edits & scattered jungle hats (strictly isJungleHybrid!)
  if (isDrop && isJungleHybrid && !isMidDropBreak) {
    if (bar4 === 1 && (secondHalfDrop || isDrop2 || style.drumGroove === 'dubstep-heavy')) {
      pushJungleSnareEdit(0, 0.80);
    }
    if (isBar4Turn && !isBar8Turn) {
      pushJungleSnareEdit(1, 0.86);
    }
    if (bar4 === 2 && (isBPhase || isDrop2)) {
      pushHit(5, 'hatO', velJitter(0.68), -0.002);
      pushHit(13, 'hatO', velJitter(0.72), -0.002);
    }
    if (arc.dirtyBassFlavor && bar4 === 3) {
      pushShakerBurst(3.375, 4, 0.72);
    }
  }

  // Mid-Drop Breakbeat Solo & Frantic Final Switch-Up — STRICTLY for Jungle/Bass genres!
  if (isJungleHybrid && isMidDropBreak && (arc.midDropTwist === 'bass-disappears-break' || arc.midDropTwist === 'jungle-switch')) {
    pushJungleSnareEdit(1, 0.94);
    pushShakerBurst(2.0, 4, 0.78);
    pushHit(9, 'rim', velJitter(0.66), 0.003);
    pushHit(11, 'hatO', velJitter(0.74), -0.002);
  }
  if (isJungleHybrid && isFranticFinal && !isLastBar && (arc.finalSwitchUp === 'frantic-jungle-edits' || arc.finalSwitchUp === 'doubletime-stutter-croak')) {
    pushJungleSnareEdit((bar4 % 3) as 0 | 1 | 2, 0.96);
    if (bar4 % 2 === 0) pushShakerBurst(1.5, 4, 0.78);
    else pushHatRatchet(2.5, 4, '32nd', 0.66);
    pushHit(5, 'rim', velJitter(0.62), 0.003);
    pushHit(14, 'hatO', velJitter(0.78), -0.002);
  }

  return { hits, kicks };
}

// ── Genre-Authentic Bassline Synthesizer (MIDI) ──────────────────────────────

export function composeBarBass(
  style: PulseStyleDef,
  motif: TrackMotif,
  ctx: BarContext,
  r: () => number,
): PulseNoteEvent[] {
  const out: PulseNoteEvent[] = [];
  const t = ctx.bar * 4;
  const sw = ctx.swing ?? style.swing;
  const sw8 = ctx.swing8 ?? 0;
  if (motif.bass) {
    return motif.bass.notesForBar(ctx, style, sw, sw8, motif.producerArc.dirtyBassFlavor);
  }
  const isDrop = ctx.section === 'drop';
  const isDrop2 = isDrop && ctx.dropNumber >= 2;
  const isLastBar = ctx.barInSection === ctx.sectionBars - 1;
  const isPhraseEnd = (ctx.barInSection + 1) % 8 === 0;
  const arc = motif.producerArc;
  const isFranticFinal = isDrop2 && ctx.barInSection >= Math.max(8, ctx.sectionBars - 8);
  // Mid-drop "Bass Disappears Beneath Breakbeat" (Bar 7): cut bass clean so the chopped breakbeat
  // & reverse croaks race solo right before the massive Bar-8 drop return!
  const isMidDropBreak = isDrop && isPhraseEnd && !isLastBar;
  const fullBarBassDrop = isMidDropBreak && arc.midDropTwist === 'bass-disappears-break';

  // Outro second half, Build pre-drop bass disappearance & full-bar bass-dropout cut bass clean!
  if (ctx.section === 'outro' && ctx.barInSection >= Math.floor(ctx.sectionBars / 2)) return out;
  if (ctx.section === 'build' && isLastBar) return out;
  if (ctx.section === 'build' && arc.dirtyBassFlavor && ctx.barInSection >= ctx.sectionBars - 2) return out;
  if (fullBarBassDrop) return out;

  // Root placed cleanly in the club sub sweet spot: MIDI 33 (A1 = 55 Hz) .. 44 (G#2 = 103.8 Hz)
  const root = placePcInRange(ctx.chord.bassPc, 33, 44);
  const fifth = root + 7 <= 49 ? root + 7 : root - 5;
  const minor3 = snapToScale(root + 3, ctx.keyPc, ctx.scaleId || style.scales[0]);
  const phrygianB2 = root + 1;
  const oct = root + 12;
  const nextRoot = placePcInRange(ctx.nextChord.bassPc, 33, 44);
  const approach = snapToScale(nextRoot > root ? nextRoot - 1 : nextRoot + 1, ctx.keyPc, ctx.scaleId || style.scales[0]);

  // Expressive Intro Bass Archetypes (keeps Bars 0-1 DJ-clean, then builds real musical anticipation!)
  if (ctx.section === 'intro') {
    if (ctx.barInSection < 2) return out;
    if (motif.introStyle === 'atmospheric-pad' || motif.introStyle === 'arp-bloom') {
      // Warm sustained low pedal swell entering Bar 4 (cinema tension!)
      if (ctx.barInSection >= 4) {
        out.push({ beat: t, seat: 'bass', midi: root, vel: 0.56 + (ctx.barInSection - 4) * 0.05, len: 3.85 });
      }
      return out;
    }
    if (motif.introStyle !== 'bass-tease' && ctx.barInSection < Math.floor(ctx.sectionBars * 0.5)) {
      return out;
    }
    // Filtered bass tease groove (Bars 2–7 on 'bass-tease', Bars 4–7 on others): warm syncopated tease!
    const introVel = 0.52 + (ctx.barInSection / Math.max(1, ctx.sectionBars)) * 0.24;
    out.push({ beat: t, seat: 'bass', midi: root, vel: clampVel(introVel), len: 0.55 });
    out.push({ beat: t + swungStepBeat(6, sw), seat: 'bass', midi: root, vel: clampVel(introVel * 0.92), len: 0.45 });
    if (ctx.barInSection >= 4) {
      out.push({ beat: t + swungStepBeat(10, sw), seat: 'bass', midi: ctx.bar % 2 === 1 ? fifth : root, vel: clampVel(introVel), len: 0.55 });
      if (ctx.bar % 4 === 3) {
        out.push({ beat: t + swungStepBeat(14, sw), seat: 'bass', midi: oct, vel: clampVel(introVel * 0.96), len: 0.42, slide: true, ...(arc.dirtyBassFlavor ? { croak: true, pitchBend: 12 } : {}) });
      }
    }
    return out;
  }

  const push = (
    step16: number,
    midi: number,
    lenBeats: number,
    vel: number,
    slide = false,
    accent = false,
    wobbleRate?: number,
    gateRate?: number,
    vowel?: number,
    croak = false,
    pitchBend?: number,
  ) => {
    if (isMidDropBreak && step16 >= 8) return;
    out.push({
      beat: t + swungStepBeat(step16, sw),
      seat: 'bass',
      midi,
      vel: clampVel(vel),
      len: isMidDropBreak ? Math.min(lenBeats, Math.max(0.2, 2.0 - step16 * 0.25)) : lenBeats,
      ...(slide ? { slide } : {}),
      ...(accent ? { accent } : {}),
      ...(wobbleRate !== undefined ? { wobbleRate } : {}),
      ...(gateRate !== undefined ? { gateRate } : {}),
      ...(vowel !== undefined ? { vowel } : {}),
      ...(croak ? { croak } : {}),
      ...(pitchBend !== undefined ? { pitchBend } : {}),
    });
  };

  // Breakdown / Unique: deep warm sustained foundation roots
  if (ctx.section === 'breakdown' || ctx.section === 'unique') {
    push(0, root, 3.85, 0.72, false, false, style.bassPattern === 'wobble-dubstep' ? 2.0 : undefined);
    return out;
  }

  // Build: rising staccato pulse or accelerating wobble tease before bass disappears under breakbeat!
  if (ctx.section === 'build') {
    const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
    if (style.bassPattern === 'wobble-dubstep') {
      const rate = frac < 0.45 ? 1.0 : frac < 0.72 ? 0.5 : 0.25;
      push(0, root, 1.85, 0.70 + frac * 0.22, false, frac > 0.5, rate, undefined, 0.24, frac > 0.45);
      push(8, frac > 0.6 ? oct : root, 1.85, 0.76 + frac * 0.20, false, true, rate, undefined, 0.78, true, 7);
      return out;
    }
    const stepInc = frac >= 0.5 ? 2 : 4;
    for (let s = 0; s < 16; s += stepInc) {
      push(s, s >= 12 && ctx.barInSection === ctx.sectionBars - 2 ? oct : root, stepInc * 0.2, 0.65 + frac * 0.26);
    }
    return out;
  }

  switch (style.bassPattern) {
    case 'walking-jazz': {
      // Upright walking bass, four to the bar: root, a chord tone, a passing or chord tone, then a
      // chromatic or scale step into the next chord's root. A ghosted triplet skip now and then.
      const lo = 28, hi = 50;
      const fit = (m: number) => { let x = m; while (x > hi) x -= 12; while (x < lo) x += 12; return x; };
      const r0 = placePcInRange(ctx.chord.bassPc, 31, 43);
      const tones = ctx.chord.pcs.map((pc) => fit(r0 + (((pc - ctx.chord.rootPc) % 12) + 12) % 12));
      const third = tones[1] ?? r0 + 4;
      const fifthT = tones[2] ?? r0 + 7;
      const nr = placePcInRange(ctx.nextChord.bassPc, 31, 43);
      const up = r() < 0.5;
      const two = up ? fit(third) : fit(fifthT - 12 >= lo ? fifthT - 12 : fifthT);
      const three = up ? fit(fifthT) : fit(snapToScale(two - 2, ctx.keyPc, ctx.scaleId || style.scales[0]));
      const four = fit(r() < 0.6 ? (nr > three ? nr - 1 : nr + 1) : snapToScale(nr + (nr > three ? -2 : 2), ctx.keyPc, ctx.scaleId || style.scales[0]));
      const line = [fit(r0), two, three, four];
      for (let q = 0; q < 4; q++) {
        out.push({ beat: t + q, seat: 'bass', midi: line[q], vel: clampVel((q === 0 ? 0.86 : q === 2 ? 0.8 : 0.74) + (r() - 0.5) * 0.08), len: 0.92 });
      }
      if (r() < 0.16) out.push({ beat: t + 2.667, seat: 'bass', midi: line[2], vel: 0.42, len: 0.25 });
      break;
    }
    case 'rock-eighths': {
      // Picked eighths on the root, accents on the beat; the last bar of four walks up to the change.
      const barIn4 = ctx.bar % 4;
      for (let e = 0; e < 8; e++) {
        let m = root;
        if (barIn4 === 3 && e >= 6) m = e === 6 ? fifth : approach;
        push(e * 2, m, 0.4, (e % 2 === 0 ? 0.9 : 0.74) + (r() - 0.5) * 0.06, false, e === 0);
      }
      break;
    }
    case 'boom-bap-sub': {
      // Sits with the kick and leaves the snare alone: a long root, a pickup, a late answer.
      const barIn2 = ctx.bar % 2;
      push(0, root, 1.3, 0.92, false, true);
      push(7, barIn2 ? fifth : root, 0.45, 0.8);
      push(10, root, 0.9, 0.86);
      if (barIn2 && r() < 0.5) push(14, approach, 0.35, 0.72, true);
      break;
    }
    case '808-glide': {
      // UK/NY Drill & Modern Trap tuned 808 glides: deep sustained sub + crisp octave (+12) &
      // fifth (+7) portamento slides at bar turnarounds!
      const barIn4 = ctx.bar % 4;
      push(0, root, 2.3, 0.96, false, true);
      if (barIn4 % 2 === 0) {
        push(10, root, 1.15, 0.86);
        if (isDrop && barIn4 === 2) push(14, fifth, 0.42, 0.84, true, false, undefined, undefined, undefined, false, 7);
      } else {
        push(10, barIn4 === 3 ? approach : oct, 1.05, 0.90, true, false, undefined, undefined, undefined, false, barIn4 === 3 ? -5 : 12);
        if (isDrop) push(14, barIn4 === 3 ? root + 12 : fifth, 0.44, 0.84, true, false, undefined, undefined, undefined, false, barIn4 === 3 ? 12 : -7);
      }
      break;
    }
    case 'psy-kbbb': {
      // Psytrance laser-tight phase-locked 16th K-B-B-B rolling bass (zero overlap with kick on 0/4/8/12!)
      for (let q = 0; q < 4; q++) {
        const b = q * 4;
        const lift = isDrop && ctx.bar % 4 === 3 && q === 3;
        push(b + 1, lift ? fifth : root, 0.21, 0.82, false, false);
        push(b + 2, lift ? oct : root, 0.21, 0.92, false, true);
        push(b + 3, lift ? phrygianB2 : root, 0.21, 0.86, false, false);
      }
      break;
    }
    case 'disco-octave': {
      // Giorgio Moroder / Chic / Nu-Disco driving root-to-octave syncopated bounce with chromatic walk-up!
      for (let e = 0; e < 8; e++) {
        const isLast = e === 7 && ctx.bar % 2 === 1;
        const pitch = isLast ? approach : e % 2 === 0 ? root : oct;
        push(e * 2, pitch, 0.38, e % 2 === 0 ? 0.94 : 0.84, isLast, e === 0 || e === 4);
      }
      break;
    }
    case 'jersey-bounce': {
      // Jersey Club signature 5-kick syncopated sub bounce (1, 2&, 3, 4, 4&) + playful octave jump!
      push(0, root, 0.55, 0.96, false, true);
      push(6, root, 0.45, 0.90);
      push(8, ctx.bar % 2 ? fifth : root, 0.42, 0.92);
      push(12, root, 0.35, 0.94, false, true);
      push(14, ctx.bar % 2 ? oct : root, 0.38, 0.90, ctx.bar % 2 === 1, false, undefined, undefined, undefined, false, ctx.bar % 2 ? 12 : undefined);
      break;
    }
    case 'dembow-bass': {
      // Reggaeton: the bass breathes with the dembow, 3+3+2.
      push(0, root, 0.7, 0.94, false, true);
      push(6, root, 0.45, 0.82);
      push(8, ctx.bar % 2 ? fifth : root, 0.7, 0.88);
      push(14, ctx.bar % 4 === 3 ? approach : root, 0.4, 0.78, ctx.bar % 4 === 3);
      break;
    }
    case 'pop-octave': {
      // J-pop / K-pop: eighths bouncing root to octave in the chorus, held roots with pickups elsewhere.
      if ((ctx.songEnergy ?? ctx.energy) >= 0.85) {
        for (let e = 0; e < 8; e++) push(e * 2, e % 2 ? oct : root, 0.38, e % 2 ? 0.8 : 0.92, false, e === 0);
      } else {
        push(0, root, 1.4, 0.86, false, true);
        push(6, root, 0.4, 0.74);
        push(8, ctx.bar % 2 ? fifth : root, 1.2, 0.82);
        if (ctx.bar % 4 === 3) push(14, approach, 0.4, 0.76, true);
      }
      break;
    }
    case 'neo-soul-slide': {
      // Lazy and behind the beat: a long root, a slide into the fifth, a ghost on the "and" of four.
      const late = 0.03;
      out.push({ beat: t + late, seat: 'bass', midi: root, vel: 0.88, len: 1.5 });
      out.push({ beat: t + 2.5 + late, seat: 'bass', midi: fifth - 1, vel: 0.6, len: 0.2 });
      out.push({ beat: t + 2.75 + late, seat: 'bass', midi: fifth, vel: 0.82, len: 0.9, slide: true });
      if (r() < 0.6) out.push({ beat: t + 3.5 + late, seat: 'bass', midi: approach, vel: 0.58, len: 0.4, slide: true });
      break;
    }
    case 'booty-808': {
      // Trunk-rattling Detroit / Miami Booty Bass 808: deep sustained sub booms + elastic octave pitch slides!
      const barIn4 = ctx.bar % 4;
      push(0, root, 1.38, 0.98, false, true, undefined, undefined, undefined, isDrop && barIn4 === 0 && arc.dirtyBassFlavor);
      push(6, root, 0.90, 0.92);
      push(10, barIn4 === 2 && isDrop ? phrygianB2 : root, 0.92, 0.96, false, true);
      if (isDrop) {
        if (barIn4 === 1) {
          push(14, oct, 0.48, 0.90, true, true, undefined, undefined, undefined, false, 12);
        } else if (barIn4 === 2) {
          push(14, fifth, 0.44, 0.88, true, false, undefined, undefined, undefined, arc.dirtyBassFlavor, -7);
        } else if (barIn4 === 3) {
          push(12, oct, 0.42, 0.92, true, true, undefined, undefined, undefined, true, 12);
          push(14, approach, 0.46, 0.94, true, true, undefined, undefined, undefined, false, -5);
        } else if (isDrop2) {
          push(14, oct, 0.42, 0.88, true, false, undefined, undefined, undefined, isFranticFinal, 12);
        }
      }
      break;
    }
    case 'wobble-dubstep': {
      // Dirty Dubstep × Jungle Multi-Articulation Bass Engine:
      //   • Deep sub pressure + filthy talking vowel sweeps (0..1)
      //   • Frog-like formant bends & wet FM croaks (`croak: true`)
      //   • Elastic pitch slides (`pitchBend: +12 / -12 / +7`)
      //   • Wobble bursts (1/8 -> 1/8T -> 1/16) & staccato 1/16th bass stutters!
      //   • Frantic Final Switch-Up in Drop 2's final 8 bars!
      const barIn4 = ctx.bar % 4;
      const secondHalf = isDrop && ctx.barInSection >= 8;
      if (!isDrop) {
        // Groove tease: deep sub pressure with restrained talking wubs & single frog tease on Bar 4
        push(0, root, 1.85, 0.86, false, false, 1.0, undefined, 0.25);
        push(8, root, 1.40, 0.82, false, false, 0.5, undefined, 0.62, barIn4 === 3);
        break;
      }
      if (isFranticFinal) {
        // FRANTIC FINAL SWITCH-UP: wild bass stutters, rapid FM frog croaks & elastic octave bends!
        push(0, root, 0.65, 1.0, false, true, 0.5, undefined, 0.16, true, 12);
        push(3, phrygianB2, 0.16, 0.94, false, true, 0.25, undefined, 0.86, true); // bass stutter 1
        push(4, root, 0.16, 0.92, false, true, 0.25, undefined, 0.32);             // bass stutter 2
        push(6, oct, 0.42, 0.98, true, true, 1 / 3, 0.25, 0.92, true, -12);       // elastic dive croak!
        push(8, root, 0.45, 0.96, false, true, 1 / 3, undefined, 0.24, true);
        push(10, fifth, 0.16, 0.94, false, true, 0.25, undefined, 0.74);          // stutter chop
        push(11, oct, 0.16, 0.96, false, true, 0.25, undefined, 0.94, true);      // stutter croak!
        push(12, minor3, 0.45, 0.96, true, true, 1 / 6, 0.125, 0.60, true, 7);
        push(14, approach, 0.42, 0.98, true, true, 0.25, undefined, 0.88, true, -12);
        break;
      }
      if (barIn4 === 0) {
        // Bar 1 (MASSIVE CROAK DROP): Deep sub pressure + wet FM Frog Croak + elastic Phrygian wobble burst!
        push(0, root, 1.45, 1.0, false, true, isDrop2 ? 0.5 : 1.0, undefined, 0.16, true, 12);
        push(6, root, 0.42, 0.94, false, true, 0.25, undefined, 0.78, true);
        push(8, root, 0.92, 0.96, false, true, 0.5, undefined, 0.68);
        push(12, phrygianB2, 0.92, 0.96, true, true, 1 / 3, 1 / 3, 0.90, true, -7);
      } else if (barIn4 === 1) {
        // Bar 2 (Wobble Bursts + Elastic Pitch Slide + Open Pocket for Sparse Marimba / Flute / Tiny Croaks!)
        push(0, root, 1.38, 0.96, false, true, secondHalf || isDrop2 ? 1 / 3 : 0.5, 0.25, 0.44);
        push(6, fifth, 0.46, 0.94, true, true, 0.25, 0.125, 0.88, true, 7);
        push(8, root, 0.90, 0.94, false, true, 1 / 3, secondHalf ? 0.25 : undefined, 0.28);
        // Beats 3.25..4.0 left cleanly open in Drop 1 so Sparse Marimba, Flute & Tiny Croaks breathe!
        if (isDrop2) push(14, oct, 0.46, 0.96, true, true, 0.25, 0.125, 0.95, true, 12);
      } else if (barIn4 === 2) {
        // Bar 3 (Filthy Talking Sub -> Crisp 1/16th Bass Stutters -> Elastic Octave Croak!)
        push(0, root, 1.45, 1.0, false, true, 2.0, undefined, 0.12);
        push(6, root, 0.16, 0.92, false, true, 0.25, undefined, 0.62); // stutter 1
        push(7, root, 0.16, 0.96, false, true, 0.25, undefined, 0.84, true); // stutter 2 croak!
        push(8, oct, 0.88, 0.98, true, true, isDrop2 ? 0.25 : 0.5, 0.25, 0.90, true, -12);
        push(12, minor3, 0.92, 0.94, true, true, 1 / 3, undefined, 0.52);
      } else {
        // Bar 4 (Turnaround Fury): elastic glide + bass stutter bursts + FM croak slam!
        push(0, root, 0.92, 0.96, false, true, 0.5, undefined, 0.26, true);
        push(4, minor3, 0.88, 0.94, true, true, 1 / 3, 1 / 3, 0.68, false, 7);
        push(8, oct, 0.42, 1.0, false, true, 0.25, 0.25, 0.94, true, -12);
        push(10, root, 0.16, 0.92, false, true, 0.25, undefined, 0.42); // stutter burst
        push(11, fifth, 0.16, 0.94, false, true, 0.25, undefined, 0.80, true);
        push(12, approach, 0.88, 0.96, true, true, 0.5, 0.125, 0.40, true, 12);
      }
      break;
    }
    case 'rolling-16': {
      // Afterlife / Melodic Techno / VYRA: surgical K-B-B-B 16th rolling bass (clear beat 0 for kick!)
      for (let q = 0; q < 4; q++) {
        const base = q * 4;
        push(base + 1, root, 0.20, 0.76);
        push(base + 2, isDrop2 && q % 2 === 1 ? oct : root, 0.22, 0.90, false, true);
        push(base + 3, q === 3 && (ctx.bar % 4 === 3) ? approach : root, 0.20, 0.80, q === 3 && ctx.bar % 4 === 3);
      }
      break;
    }
    case 'trance-offbeat': {
      // Uplifting Trance: rolling 16th K-B-B-B with octave jump on the "and" of 2 & 4
      for (let q = 0; q < 4; q++) {
        const base = q * 4;
        push(base + 1, root, 0.21, 0.74);
        push(base + 2, q === 1 || q === 3 ? oct : root, 0.23, 0.92, false, true);
        push(base + 3, q === 3 ? fifth : root, 0.21, 0.80);
      }
      break;
    }
    case 'acid-303': {
      // Classic TB-303 Warehouse Acid: accents, legato slides, octave pops, Phrygian b2 tension!
      const phrygianFlat2 = root + 1;
      const minor3 = snapToScale(root + 3, ctx.keyPc, ctx.scaleId || style.scales[0]);
      for (let s = 0; s < 16; s++) {
        if (s % 4 === 0 && !isDrop) continue; // leave kick pocket open in groove
        if (s % 4 === 0 && r() < 0.55) continue;
        const acc = motif.acidAccent[s];
        const sld = motif.acidSlide[s];
        let note = root;
        if (acc && s % 8 === 6) note = oct;
        else if (s === 14 || s === 15) note = ctx.bar % 2 === 1 ? phrygianFlat2 : minor3;
        else if (acc && r() < 0.35) note = fifth;
        push(s, note, sld ? 0.32 : 0.19, acc ? 0.96 : 0.74, sld, acc, undefined, undefined, undefined, arc.dirtyBassFlavor && isFranticFinal && acc && s === 6);
      }
      break;
    }
    case 'reese-glide': {
      // Liquid / Neuro DnB: deep sub pressure + elastic Reese pitch bends + Jump-Up FM frog croak fills!
      const barIn4 = ctx.bar % 4;
      if (isFranticFinal && arc.dirtyBassFlavor) {
        // Frantic Jump-Up / Neuro Final Switch-Up: frog croaks + elastic slides + bass stutters!
        push(0, root, 1.25, 0.96, false, true, 0.5, undefined, 0.22, true, 12);
        push(6, fifth, 0.18, 0.92, false, true, undefined, undefined, 0.80, true);
        push(7, root, 0.18, 0.90, false, true);
        push(10, oct, 0.85, 0.94, true, true, 1 / 3, undefined, 0.88, true, -12);
        push(14, approach, 0.45, 0.92, true, true, undefined, undefined, undefined, true, 7);
      } else {
        push(0, root, 2.35, 0.94, false, true, undefined, undefined, undefined, isDrop && barIn4 === 0 && arc.dirtyBassFlavor);
        push(10, ctx.bar % 2 === 1 ? fifth : root, 1.32, 0.86, true, false, undefined, undefined, undefined, isDrop && barIn4 === 2 && arc.dirtyBassFlavor, ctx.bar % 2 === 1 ? 7 : undefined);
        if (barIn4 === 3 && isDrop) {
          push(14, approach, 0.46, 0.88, true, true, undefined, undefined, undefined, arc.dirtyBassFlavor, 12);
        }
      }
      break;
    }
    case 'sub-halftime': {
      // Future Bass 808: locked to half-time kick hits with sustained boom & elastic octave slide turnaround
      push(0, root, 1.85, 0.96, false, true);
      push(10, root, 1.25, 0.90);
      if (isDrop && ctx.bar % 2 === 1) {
        push(6, fifth, 0.45, 0.78);
        push(14, oct, 0.45, 0.84, true, false, undefined, undefined, undefined, false, 12);
      }
      break;
    }
    case 'ukg-skip': {
      // UK Garage 2-step organ/reese bounce: syncopated skips on 0, 3, 6, 10, 14
      const barIn4 = ctx.bar % 4;
      push(0, root, 0.45, 0.96, false, true);
      push(3, root, 0.42, 0.84);
      push(6, fifth, 0.38, 0.86);
      push(10, root, 0.52, 0.92);
      if (isDrop) {
        push(14, ctx.bar % 2 === 1 ? oct : approach, 0.38, 0.86, true, true, undefined, undefined, undefined, false, barIn4 === 3 ? 12 : undefined);
      }
      break;
    }
    case 'riddim-chop': {
      // Riddim / Trench Bass: hypnotic swung quarter-note metallic vowel chops + wet FM frog croaks!
      const barIn4 = ctx.bar % 4;
      if (!isDrop) {
        push(0, root, 0.85, 0.88, false, true, 1.0, undefined, 0.24);
        push(8, root, 0.85, 0.86, false, true, 0.5, undefined, 0.72, barIn4 === 3);
        break;
      }
      if (isFranticFinal) {
        // Frantic double-time trench switch-up: rapid 1/8th & 1/16th metallic vowel stutters + croaks!
        for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) {
          const isCroak = s === 0 || s === 6 || s === 12;
          const note = s === 14 ? phrygianB2 : s === 6 || s === 12 ? oct : root;
          push(s, note, 0.34, 0.98, s === 14, true, 0.25, 0.25, s % 4 === 0 ? 0.18 : 0.88, isCroak, isCroak ? (s === 12 ? -12 : 12) : undefined);
        }
        break;
      }
      // Classic hypnotic quarter-note trench stomp (0, 4, 8, 12) with offbeat Bar-4 turnaround chop!
      push(0, root, 0.72, 1.0, false, true, 1.0, 0.25, 0.16, true, 12);
      push(4, root, 0.72, 0.96, false, true, 0.5, 0.25, 0.78);
      push(8, barIn4 === 2 ? phrygianB2 : root, 0.72, 0.98, false, true, 1.0, 0.25, 0.22, barIn4 % 2 === 0);
      if (barIn4 === 3) {
        push(12, oct, 0.32, 0.98, false, true, 0.25, 0.125, 0.90, true, -12);
        push(14, approach, 0.36, 0.96, true, true, 0.5, undefined, 0.44, true);
      } else {
        push(12, barIn4 === 1 ? fifth : root, 0.68, 0.94, false, true, 0.5, 0.25, 0.84, barIn4 === 2);
      }
      break;
    }
    case 'grime-eski': {
      // East London 140 BPM UK Grime / Eskibeat: sparse heavy 808 pressure + elastic Drill/Grime slides!
      const barIn4 = ctx.bar % 4;
      push(0, root, 1.32, 1.0, false, true, undefined, undefined, undefined, isDrop && barIn4 === 0);
      if (barIn4 === 1 || barIn4 === 3) {
        push(6, root, 0.72, 0.92);
      }
      push(10, barIn4 === 2 ? phrygianB2 : root, 0.86, 0.96, false, true);
      if (isDrop) {
        if (barIn4 === 1) {
          push(14, oct, 0.46, 0.94, true, true, undefined, undefined, undefined, true, 12);
        } else if (barIn4 === 3) {
          push(12, fifth, 0.36, 0.92, true, true, undefined, undefined, undefined, false, 7);
          push(14, oct, 0.46, 0.96, true, true, undefined, undefined, undefined, true, -12);
        } else if (isFranticFinal) {
          push(3, minor3, 0.32, 0.90, true, false, undefined, undefined, undefined, false, 7);
          push(14, approach, 0.42, 0.94, true, true, undefined, undefined, undefined, true, 12);
        }
      }
      break;
    }
    case 'glitch-stutter': {
      // Glitchcore / Hyperclub: kinetic 1/16th bass stutters + wild +12/-12 elastic jumps + croaks!
      const barIn4 = ctx.bar % 4;
      push(0, root, 0.58, 0.98, false, true, undefined, undefined, undefined, isDrop && barIn4 % 2 === 0, 12);
      push(3, root, 0.16, 0.90, false, true); // bass stutter 1
      push(4, oct, 0.16, 0.94, false, true, undefined, undefined, undefined, isDrop, -12); // stutter 2
      push(6, fifth, 0.52, 0.92, true, false);
      push(10, barIn4 === 2 ? phrygianB2 : root, 0.42, 0.96, false, true);
      if (isDrop) {
        push(12, oct, 0.16, 0.94, false, true, undefined, undefined, undefined, true);
        push(13, root, 0.16, 0.90, false, true);
        push(14, approach, 0.44, 0.96, true, true, undefined, undefined, undefined, barIn4 === 3, 12);
      }
      break;
    }
    case 'hardstyle-reverse': {
      // Iconic 150 BPM Hardstyle Reverse-Bass: huge offbeat saw-sub pumping cleanly between every Tok-Kick!
      for (const q of [0, 1, 2, 3]) {
        const offStep = q * 4 + 2;
        const note = isDrop2 && (q === 1 || q === 3) ? oct : q === 3 && ctx.bar % 4 === 3 ? fifth : root;
        push(offStep, note, 0.42, 0.94, false, true);
      }
      break;
    }
    case 'log-drum': {
      // Amapiano pitched log-drum bass: calm deep anchor on bars 1-2, signature bouncy melody on bars 3-4!
      const barIn4 = ctx.bar % 4;
      push(0, root, 0.75, 0.84);
      if (!isDrop || barIn4 < 2) {
        push(6, root, 0.45, 0.78);
        push(10, fifth, 0.50, 0.80);
      } else {
        // Classic Joburg log-drum syncopated bounce riff!
        push(3, oct, 0.28, 0.92, false, true);
        push(6, fifth, 0.32, 0.88);
        push(8, root, 0.30, 0.94, false, true);
        push(11, oct - 2, 0.28, 0.90);
        push(13, fifth, 0.26, 0.88);
        push(14, barIn4 === 3 ? approach : root, 0.42, 0.96, false, true);
      }
      break;
    }
    case 'afro-rolling': {
      // Authentic Afro House / Organic House / Latin House: deep warm 2-bar hypnotic sub pocket!
      // Bar A: spacious warm anchor; Bar B: gentle rolling pickup into next phrase (ZERO arcade bounce!)
      const barIn4 = ctx.bar % 4;
      push(0, root, 1.35, 0.90, false, true);
      push(6, root, 0.65, 0.80);
      if (isDrop) {
        if (barIn4 % 2 === 0) {
          push(10, root, 1.05, 0.86);
        } else {
          push(10, fifth, 0.65, 0.80);
          if (barIn4 === 3) push(14, approach, 0.45, 0.82, true);
        }
      }
      break;
    }
    case 'french-slap': {
      // Authentic Paris French Touch / Filter Disco Slap Bass (Daft Punk / Stardust / Cassius):
      // Tight pumping sub groove with signature octave disco pop ONLY on Bar B / Turnaround!
      const barIn4 = ctx.bar % 4;
      push(0, root, 0.55, 0.94, false, true);
      push(6, root, 0.55, 0.88, false, true);
      push(10, barIn4 % 2 === 1 ? fifth : root, 0.55, 0.86);
      if (isDrop) {
        if (barIn4 === 1) {
          push(14, oct, 0.36, 0.92, true, true);
        } else if (barIn4 === 3) {
          push(12, fifth, 0.32, 0.86);
          push(14, oct, 0.38, 0.94, true, true);
        } else {
          push(3, root, 0.30, 0.72);
        }
      }
      break;
    }
    case 'brazilian-octave': {
      // Iconic São Paulo / Rio Brazilian Bass (Alok / Vintage Culture): dark minimalist sub +
      // signature tight octave-jumping slap pocket with crisp space between hits!
      const barIn4 = ctx.bar % 4;
      push(0, root, 0.38, 0.98, false, true);
      push(2, oct, 0.24, 0.88, false, true);
      push(6, root, 0.42, 0.92, false, true);
      push(8, root, 0.36, 0.94, false, true);
      if (isDrop) {
        push(10, oct, 0.28, 0.90, false, true);
        push(14, barIn4 === 3 ? approach : fifth, 0.38, 0.88, barIn4 === 3);
      }
      break;
    }
    case 'sa-3step-sub': {
      // Authentic Durban & Johannesburg 3-Step / Gqom: menacing sustained dark sub pressure locked
      // directly onto the dotted-eighth 3-step kick cadence [0, 3, 6, 12]!
      const barIn4 = ctx.bar % 4;
      push(0, root, 0.68, 0.98, false, true);
      push(3, root, 0.64, 0.90);
      push(6, root, 1.25, 0.94, false, true);
      if (isDrop) {
        push(12, barIn4 === 3 ? approach : barIn4 === 2 ? phrygianB2 : root, 0.88, 0.94, barIn4 === 3, true);
      }
      break;
    }
    case 'footwork-rubber': {
      // Deep rubber-band sub melody with quick portamento slides + gritty bass stabs that duck
      // cleanly around the kick. Stays hypnotically simple (2-bar hook) while drums go ridiculous!
      const barIn2 = ctx.bar % 2;
      const barIn4 = ctx.bar % 4;
      const pocketTurn = isDrop && barIn4 === 3;
      if (barIn2 === 0) {
        push(0, root, 0.72, 0.98, false, true);
        // Gritty bass stab ducking between kicks (step 3)
        push(3, fifth, 0.22, 0.92, false, true, undefined, undefined, 0.62);
        // Quick rubber-band portamento slide up on offbeat step 6
        push(6, minor3, 0.54, 0.94, true, false, undefined, undefined, undefined, false, 5);
        // Gritty offbeat stab ducking after beat-3 kick (step 10)
        push(10, oct, 0.22, 0.90, false, true, undefined, undefined, 0.72);
        // Snappy downward portamento rubber-band pull back to root
        push(13, fifth, 0.44, 0.92, true, false, undefined, undefined, undefined, false, -7);
      } else {
        push(0, root, 0.78, 1.0, false, true);
        // Gritty offbeat Phrygian stab ducking beat-1 kick
        push(2, phrygianB2, 0.20, 0.88, false, true, undefined, undefined, 0.58);
        // Elastic octave rubber-band sub bounce
        push(6, root, 0.50, 0.94, true, false, undefined, undefined, undefined, false, 12);
        // Second gritty ducking stab on step 10
        push(10, fifth, 0.24, 0.90, false, true, undefined, undefined, 0.68);
        if (!pocketTurn) {
          push(13, approach, 0.42, 0.92, true, false, undefined, undefined, undefined, false, -5);
        }
      }
      break;
    }
    case 'house-bounce':
    default: {
      // Authentic Deep House / Tech House / Piano House / Tokyo Deep (Kerri Chandler / Disclosure /
      // Larry Heard): deep hypnotic 2-bar sub pocket — warm rests, ZERO cartoonish every-bar octave hops!
      const barIn4 = ctx.bar % 4;
      push(0, root, 0.95, 0.92, false, true);
      push(6, root, 0.65, 0.84);
      if (barIn4 % 2 === 0) {
        push(10, root, 0.90, 0.88);
      } else {
        push(3, root, 0.42, 0.74);
        push(10, barIn4 === 3 ? fifth : root, 0.72, 0.86);
        if (isDrop && barIn4 === 3) {
          push(14, approach, 0.42, 0.84, true);
        }
      }
      break;
    }
  }

  return out;
}

// ── Genre-Authentic Harmony / Chords / Plucks Comper ─────────────────────────

export function composeBarHarmony(
  style: PulseStyleDef,
  motif: TrackMotif,
  ctx: BarContext,
  prevVoicing: number[] | undefined,
  prevPad: number[] | undefined,
): { notes: PulseNoteEvent[]; voicing: number[]; padVoicing: number[] } {
  const notes: PulseNoteEvent[] = [];
  const t = ctx.bar * 4;
  const sw = ctx.swing ?? style.swing;
  const sw8 = ctx.swing8 ?? 0;
  const isDrop = ctx.section === 'drop';
  const isDrop2 = isDrop && ctx.dropNumber >= 2;
  const isIntro = ctx.section === 'intro';
  const isOutro = ctx.section === 'outro';
  const isBreakdown = ctx.section === 'breakdown';
  const isBuild = ctx.section === 'build';
  const isLastBar = ctx.barInSection === ctx.sectionBars - 1;

  const spread = style.harmonyStyle === 'supersaw-swell' || style.harmonyStyle === 'rhodes-wash';
  // Jazz Voicing Rule #1: Rootless Bill Evans A/B voicings assume a bassist is actively covering the root
  // (never omit the root on bass-less intros/outros or over exposed maj7/maj9 chords where the melody sings root!).
  const isMaj7 = ctx.chord.pcs.includes((ctx.chord.rootPc + 11) % 12);
  const isMinorChord = ctx.chord.pcs.includes((ctx.chord.rootPc + 3) % 12) && !ctx.chord.pcs.includes((ctx.chord.rootPc + 4) % 12);
  const bassActive = isDrop && !isOutro && !isIntro && !isBreakdown;
  const voicingStyle: ClubVoicingStyle =
    (style.id === 'jazz-club' || style.id === 'neo-soul' || style.id === 'trap-soul' || style.id === 'amapiano' || style.id === 'tokyo-deep') && bassActive && !isMaj7
      ? (ctx.bar % 2 === 0 ? 'rootless-A' : 'rootless-B')
      : (style.id === 'deep-house' || style.id === 'organic-house' || style.id === 'liquid-dnb' || style.id === 'jungle') && bassActive && isMinorChord && ctx.bar % 4 === 2
        ? 'quartal'
        : style.id === 'piano-house' || style.id === 'stutter-house' || style.id === 'uk-garage' || style.id === 'deep-house' || style.id === 'neo-soul'
          ? 'gospel-drop2'
          : spread
            ? 'spread'
            : 'smooth';
  const voicing = voiceSmoothClubChord(ctx.chord, 62, prevVoicing, {
    voices: style.colour >= 2 ? 4 : 3,
    spread,
    voicingStyle,
    addOctaveTop: isDrop2 && style.harmonyStyle === 'supersaw-swell',
  });
  const padVoicing = voiceSmoothClubChord(ctx.chord, 56, prevPad, {
    voices: 4,
    spread: true,
  });

  // ── Pad seat (VELA / AURA / ONDA / VOLTA): voice-led inner suspensions (4->3 / 9->8) in Breakdown,
  // Build, Drop-1 Half-2 Lift, Drop 2 & Outro (Plajah Music Council Virtuoso orchestration rule!) ──
  const isDrop1Lift = isDrop && !isDrop2 && ctx.barInSection >= 8;
  const isPhraseEnd = (ctx.barInSection + 1) % 8 === 0;
  const isMidDropBreak = isDrop && isPhraseEnd && !isLastBar;
  if (
    isBreakdown ||
    isBuild ||
    isDrop2 ||
    isDrop1Lift ||
    (isOutro && ctx.barInSection < Math.floor(ctx.sectionBars * 0.75))
  ) {
    if (!(isBuild && isLastBar) && !isMidDropBreak) {
      const padVel = isBreakdown
        ? 0.66
        : isBuild
          ? 0.52 + 0.28 * (ctx.barInSection / ctx.sectionBars)
          : isDrop1Lift
            ? 0.34
            : 0.44;
      for (let idx = 0; idx < padVoicing.length; idx++) {
        const p = padVoicing[idx];
        // On the top voice during Breakdown / Drop 2 even bars, a 9->8 suspension resolving halfway
        // through the bar — only when that voice is the chord root. (Raising a 3rd or 5th by a step
        // made sus/augmented colours that rubbed against the hook.)
        if (
          (isBreakdown || isDrop2) &&
          idx === padVoicing.length - 1 &&
          ctx.bar % 2 === 0 &&
          ((p % 12) + 12) % 12 === ctx.chord.rootPc
        ) {
          const suspMidi = snapToScale(p + 2, ctx.keyPc, ctx.scaleId || style.scales[0]);
          notes.push({ beat: t, seat: 'pad', midi: suspMidi, vel: padVel * 0.92, len: 1.95 });
          notes.push({ beat: t + 2.0, seat: 'pad', midi: p, vel: padVel, len: 1.85 });
        } else {
          notes.push({ beat: t, seat: 'pad', midi: p, vel: padVel, len: 3.85 });
        }
      }
    }
  }

  // ── Captivating 5-Archetype Song Intros (Bar 0..7): every track opens with real identity! ──
  if (isIntro) {
    const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
    const introVel = clampVel(0.42 + frac * 0.34);
    if (motif.introStyle === 'atmospheric-pad') {
      // Wide lush cinematic pad from Bar 0 + shimmering chord pluck enters Bar 4!
      for (const p of padVoicing) {
        notes.push({ beat: t, seat: 'pad', midi: p, vel: clampVel(0.42 + frac * 0.24), len: 3.85 });
      }
      if (ctx.barInSection >= 4) {
        for (const s of [0, 6, 12]) {
          for (const n of voicing) {
            notes.push({ beat: t + swungStepBeat(s, sw), seat: 'harmony', midi: n, vel: introVel * 0.85, len: 0.42 });
          }
        }
      }
      return { notes, voicing, padVoicing };
    }
    if (motif.introStyle === 'arp-bloom') {
      // Hypnotic rising harmonic 8th-note arpeggio from Bar 0 + lush pad swell entering Bar 4!
      const arp = [...voicing, voicing[0] + 12, ...voicing.slice(1).reverse()];
      for (let e = 0; e < 8; e++) {
        if (ctx.barInSection < 2 && e >= 6) continue;
        notes.push({
          beat: t + e * 0.5,
          seat: 'harmony',
          midi: arp[e % arp.length],
          vel: clampVel(0.42 + frac * 0.32 + (e % 4 === 0 ? 0.08 : 0)),
          len: 0.44,
        });
      }
      if (ctx.barInSection >= 4) {
        for (const p of padVoicing) {
          notes.push({ beat: t, seat: 'pad', midi: p, vel: clampVel(0.36 + frac * 0.20), len: 3.85 });
        }
      }
      return { notes, voicing, padVoicing };
    }
    if (motif.introStyle === 'chord-hook') {
      // Immediate warm rhythmic chord hook from Bar 0 (Calvin Harris / Avicii / Fred again.. pull!)
      const steps = ctx.barInSection < 4 ? [0, 6, 12] : [0, 3, 6, 11, 14];
      for (const s of steps) {
        for (const n of voicing) {
          notes.push({
            beat: t + swungStepBeat(s, sw),
            seat: 'harmony',
            midi: n,
            vel: clampVel(introVel * (s === 0 || s === 6 ? 1.0 : 0.78)),
            len: ctx.barInSection < 4 ? 0.75 : 0.38,
          });
        }
      }
      return { notes, voicing, padVoicing };
    }
    // 'bass-tease' or 'perc-groove': subtle warm pad atmosphere from Bar 0 + syncopated chord answers Bar 4+
    for (const p of padVoicing) {
      notes.push({ beat: t, seat: 'pad', midi: p, vel: clampVel(0.30 + frac * 0.20), len: 3.85 });
    }
    if (ctx.barInSection < Math.floor(ctx.sectionBars / 2)) {
      return { notes, voicing, padVoicing };
    }
  }
  if (isOutro && ctx.barInSection >= Math.floor(ctx.sectionBars / 2)) {
    return { notes, voicing, padVoicing };
  }
  if (ctx.section === 'unique') {
    // Soft supportive pad bed underneath the device's private soloist!
    for (const p of padVoicing) {
      notes.push({ beat: t, seat: 'pad', midi: p, vel: 0.42, len: 3.85 });
    }
    return { notes, voicing, padVoicing };
  }

  // Build chords / razor climb / haunting flute trills: rising urgency, cutting clean before pre-drop silence!
  if (isBuild) {
    const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
    if (style.harmonyStyle === 'flute-counter') {
      // Haunting climbing flute tension calls & high trills over the build!
      const fluteBase = placePcInRange(ctx.chord.rootPc, 72, 83);
      const liftOct = frac >= 0.5 ? 12 : 0;
      const trillSteps = isLastBar ? [0, 2, 4, 6] : frac < 0.5 ? [0, 6, 10, 14] : [0, 2, 4, 6, 8, 10, 12, 14];
      for (let i = 0; i < trillSteps.length; i++) {
        const s = trillSteps[i];
        const offset = i % 2 === 0 ? 0 : frac >= 0.5 ? 3 : 7;
        const midi = Math.min(93, snapToScale(fluteBase + offset + liftOct, ctx.keyPc, ctx.scaleId || style.scales[0]));
        notes.push({
          beat: t + s * 0.25,
          seat: 'harmony',
          midi,
          vel: clampVel(0.56 + frac * 0.36),
          len: frac >= 0.5 ? 0.34 : 0.65,
        });
      }
      return { notes, voicing, padVoicing };
    }
    if (style.harmonyStyle === 'razor-stabs') {
      // Pitch-climbing razor synth stabs locking into the snare rush!
      const climbSemis = frac < 0.35 ? 0 : frac < 0.65 ? 5 : frac < 0.85 ? 7 : 12;
      const hits = isLastBar ? [0, 2, 4, 6] : frac < 0.5 ? [0, 3, 6, 11, 14] : [0, 2, 4, 6, 8, 10, 12, 14];
      for (const s of hits) {
        for (const n of voicing.slice(0, 3)) {
          notes.push({
            beat: t + s * 0.25,
            seat: 'harmony',
            midi: Math.min(90, n + climbSemis),
            vel: clampVel(0.56 + frac * 0.38),
            len: 0.22,
            accent: true,
          });
        }
      }
      return { notes, voicing, padVoicing };
    }
    const hits = isLastBar ? [0, 4, 8] : frac < 0.5 ? [0, 6, 12] : [0, 4, 8, 12];
    for (const s of hits) {
      for (const n of voicing) {
        notes.push({ beat: t + s * 0.25, seat: 'harmony', midi: n, vel: clampVel(0.48 + frac * 0.36), len: 0.42 });
      }
    }
    return { notes, voicing, padVoicing };
  }

  // Breakdown: delicate chord arpeggio, warm Rhodes pulse, or haunting solo flute melody!
  if (isBreakdown) {
    if (style.harmonyStyle === 'flute-counter') {
      const fluteRoot = placePcInRange(ctx.chord.rootPc, 72, 83);
      const phrase = ctx.bar % 2 === 0
        ? [[0, 0, 1.4], [6, 3, 0.8], [10, 7, 1.1], [14, 5, 0.45]]
        : [[0, 7, 1.2], [5, 8, 0.35], [6, 7, 0.85], [10, 3, 1.1], [14, 1, 0.45]];
      for (const [s, deg, len] of phrase) {
        const midi = Math.min(93, snapToScale(fluteRoot + deg, ctx.keyPc, ctx.scaleId || style.scales[0]));
        notes.push({
          beat: t + s * 0.25,
          seat: 'harmony',
          midi,
          vel: clampVel(0.62 + 0.22 * (ctx.barInSection / ctx.sectionBars)),
          len,
        });
      }
      return { notes, voicing, padVoicing };
    }
    if (style.harmonyStyle === 'rhodes-wash' || style.harmonyStyle === 'amapiano-keys') {
      for (const n of voicing) {
        notes.push({ beat: t, seat: 'harmony', midi: n, vel: 0.62, len: 3.5 });
      }
    } else {
      // Shimmering 8th-note harmonic pluck cascade through the breakdown
      const arp = [...voicing, voicing[0] + 12, ...voicing.slice(1).reverse()];
      for (let e = 0; e < 8; e++) {
        notes.push({
          beat: t + e * 0.5,
          seat: 'harmony',
          midi: arp[e % arp.length],
          vel: clampVel(0.54 + 0.20 * (ctx.barInSection / ctx.sectionBars)),
          len: 0.42,
        });
      }
    }
    return { notes, voicing, padVoicing };
  }

  // Groove / Drop / First-half Outro: genre-authentic human-strummed harmonic comping!
  const velBase = isDrop ? 0.78 : isIntro ? 0.44 : 0.62;
  const barIn2 = ctx.bar % 2;
  const barIn4 = ctx.bar % 4;
  // Helper: human hand chord micro-strumming (6–14 ms upward roll + singing top-voice velocity contour!)
  // Eliminates robotic simultaneous quantized MIDI chord blocks across ALL House/Soul/Acoustic styles!
  const pushStrummedChord = (
    step16: number,
    chordNotes: number[],
    vel: number,
    len: number,
    strumPerVoiceBeats = 0.014,
    accent = false,
  ) => {
    const baseBeat = t + bandStepBeat(step16, sw, sw8);
    const nCount = Math.max(1, chordNotes.length);
    for (let i = 0; i < chordNotes.length; i++) {
      // Natural human hand roll: thumb warm, 7th/9th top voice sings slightly brighter!
      const voiceMul = 0.86 + (i / Math.max(1, nCount - 1)) * 0.18;
      notes.push({
        beat: baseBeat + i * strumPerVoiceBeats,
        seat: 'harmony',
        midi: chordNotes[i],
        vel: clampVel(vel * voiceMul),
        len: Math.max(0.14, len - i * strumPerVoiceBeats * 0.4),
        ...(accent ? { accent: true } : {}),
      });
    }
  };

  switch (style.harmonyStyle) {
    case 'jazz-comp': {
      // Rootless voicings (the bass has the root), comped on the swing triplet grid: Charleston,
      // off-beat pushes and anticipations, short and conversational, never the same two bars running.
      const rootless = voicing.length > 3 ? voicing.slice(1) : voicing;
      const pats: Array<Array<[number, number]>> = [
        [[0, 0.5], [1.667, 0.9]],
        [[0.667, 0.4], [2.667, 0.6]],
        [[1.667, 0.5], [3.667, 0.3]],
        [[0, 1.6], [2.667, 0.4]],
        [[0.667, 0.3], [1.667, 0.3], [3.0, 0.6]],
      ];
      const pat = pats[(ctx.bar * 7 + (motif.hook ? 3 : 0)) % pats.length];
      for (const [b, len] of pat) {
        for (let i = 0; i < rootless.length; i++) {
          notes.push({ beat: t + b + i * 0.006, seat: 'harmony', midi: rootless[i], vel: clampVel(velBase * (0.66 + (b % 1 === 0 ? 0.1 : 0.16))), len });
        }
      }
      break;
    }
    case 'rock-power': {
      // Power chords: palm-muted eighths in the verses, open ringing strums in the chorus.
      const r0 = placePcInRange(ctx.chord.rootPc, 40, 51);
      const pow = [r0, r0 + 7, r0 + 12];
      if ((ctx.songEnergy ?? ctx.energy) >= 0.85) {
        pushStrummedChord(0, pow, velBase * 0.98, 1.9, 0.01, true);
        pushStrummedChord(8, pow, velBase * 0.9, 1.4, 0.01);
        pushStrummedChord(14, pow, velBase * 0.84, 0.45, 0.008);
      } else {
        for (let e = 0; e < 8; e++) pushStrummedChord(e * 2, pow.slice(0, 2), velBase * (e % 2 ? 0.66 : 0.8), 0.22, 0.004, e === 0);
      }
      break;
    }
    case 'soul-keys': {
      // Neo-soul / R&B keys: lush chord laid back, a re-hit on the "a" of two, and the next chord
      // anticipated on the "and" of four, with a grace slide into the top voice.
      const late = 0.03;
      const top = voicing[voicing.length - 1];
      notes.push({ beat: t + late, seat: 'harmony', midi: top - 1, vel: clampVel(velBase * 0.5), len: 0.08 });
      for (let i = 0; i < voicing.length; i++) notes.push({ beat: t + late + 0.02 + i * 0.012, seat: 'harmony', midi: voicing[i], vel: clampVel(velBase * (0.78 + i * 0.04)), len: 1.55 });
      for (let i = 0; i < voicing.length; i++) notes.push({ beat: t + 1.75 + late + i * 0.01, seat: 'harmony', midi: voicing[i], vel: clampVel(velBase * 0.58), len: 0.5 });
      if (ctx.bar % 2 === 1) for (let i = 0; i < voicing.length; i++) notes.push({ beat: t + 3.5 + late + i * 0.012, seat: 'harmony', midi: voicing[i], vel: clampVel(velBase * 0.7), len: 0.45 });
      break;
    }
    case 'pop-piano-drive': {
      // J-pop / K-pop piano: busy eighths in the chorus with 3-3-2 accents and a top-octave sparkle,
      // half-note chords with a syncopated push in the verses.
      const sparkle = [...voicing, Math.min(88, (voicing[voicing.length - 1] ?? 72) + 12)];
      if ((ctx.songEnergy ?? ctx.energy) >= 0.85) {
        for (let e = 0; e < 8; e++) {
          const acc = e === 0 || e === 3 || e === 6;
          pushStrummedChord(e * 2, acc ? sparkle : voicing, velBase * (acc ? 0.96 : 0.7), acc ? 0.45 : 0.3, 0.006, acc);
        }
      } else {
        pushStrummedChord(0, voicing, velBase * 0.86, 1.8, 0.01, true);
        pushStrummedChord(6, voicing, velBase * 0.7, 0.4, 0.008);
        pushStrummedChord(8, voicing, velBase * 0.8, 1.6, 0.01);
      }
      break;
    }
    case 'boom-bap-chop': {
      // A chopped sample loop: the chord hit and held, then re-triggered short off the beat.
      pushStrummedChord(0, voicing, velBase * 0.9, 1.4, 0.004, true);
      pushStrummedChord(11, voicing, velBase * 0.72, 0.35, 0.004);
      pushStrummedChord(14, voicing, velBase * 0.78, 0.4, 0.004);
      break;
    }
    case 'dembow-plucks': {
      // Reggaeton plucks on the dembow's off-beats, the second bar answering the first.
      const steps = ctx.bar % 2 === 0 ? [3, 6, 11, 14] : [3, 8, 11];
      for (const st of steps) pushStrummedChord(st, voicing, velBase * (st === 3 || st === 11 ? 0.88 : 0.72), 0.3, 0.012, st === 3);
      break;
    }
    case 'braam-stabs': {
      // Huge cinematic underground horns braams section: colossal low-mid brass blasts on phrase
      // downbeats, sharp syncopated brass answers on bar 3, negative space for sub & drums!
      const rLow = placePcInRange(ctx.chord.rootPc, 40, 51);
      const braamStack = [rLow, rLow + 7, rLow + 12, ...voicing.slice(0, 2)];
      if (barIn4 === 0) {
        pushStrummedChord(0, braamStack, Math.min(1, velBase * 1.15), 1.95, 0.008, true);
      } else if (barIn4 === 2) {
        pushStrummedChord(6, braamStack.slice(1), velBase * 0.94, 0.36, 0.006, true);
        pushStrummedChord(11, braamStack, velBase * 0.98, 0.44, 0.008, true);
      } else if (barIn4 === 3) {
        // Short tension answer before the 3.5..4.0 silence pocket!
        pushStrummedChord(10, braamStack.slice(0, 4), velBase * 0.92, 0.34, 0.006, true);
      }
      break;
    }
    case 'flute-counter': {
      // Dubstep Haunting Flute Call-and-Response: leaves Bars 0 & 2 clean for the Colossus Wobble
      // & Razor Stabs, then swoops into Bars 1 & 3 response pockets with a key-anchored singing motif!
      const fluteRoot = placePcInRange(ctx.keyPc, 72, 83);
      const scaleId = ctx.scaleId || style.scales[0];
      const addFlute = (step: number, deg: number, len: number, velMul = 1.0) => {
        let midi = scaleDegreeToMidi(ctx.keyPc, scaleId, fluteRoot, deg) + (isDrop2 ? 12 : 0);
        while (midi > 93) midi -= 12;
        notes.push({
          beat: t + step * 0.25,
          seat: 'harmony',
          midi: Math.max(70, midi),
          vel: clampVel(velBase * velMul),
          len,
        });
      };

      if (barIn4 === 1) {
        addFlute(10, 4, 0.45, 0.94);
        addFlute(12, 5, 0.35, 0.90);
        addFlute(14, 4, 0.55, 0.96);
      } else if (barIn4 === 2 && isDrop2) {
        addFlute(0, 7, 1.50, 0.84);
      } else if (barIn4 === 3) {
        addFlute(8, 7, 0.48, 0.88);
        addFlute(10, 5, 0.45, 0.86);
        addFlute(12, 4, 0.45, 0.92);
        addFlute(14, 2, 0.52, 0.94);
      }
      break;
    }
    case 'razor-stabs': {
      // Detroit / Miami Booty Bass & Riddim Razor Stabs: focused syncopated punctuation (never spam!)
      const stabSteps = barIn2 === 0 ? [0, 6, 14] : [3, 10];
      const powerChord = [voicing[0], voicing[0] + 7, voicing[1] ?? voicing[0] + 3];
      for (const s of stabSteps) {
        const acc = s === 0 || s === 6 || s === 14;
        pushStrummedChord(s, powerChord, velBase * (acc ? 0.98 : 0.78), acc ? 0.28 : 0.20, 0.004, acc);
      }
      break;
    }
    case 'deadmau-pluck': {
      // Progressive Deadmau5 / Melodic Techno: hypnotic 3+3+2 chord-pluck groove with breathing dynamics!
      const pattern = barIn2 === 0 ? [0, 3, 6, 10, 14] : [0, 3, 6, 12];
      for (const s of pattern) {
        const acc = s === 0 || s === 6 || s === 14;
        pushStrummedChord(s, voicing, velBase * (acc ? 0.96 : 0.72), 0.26, 0.006, acc);
      }
      break;
    }
    case 'supersaw-swell': {
      // Trance / Future Bass / VYRA: massive sidechained supersaw chord walls
      const hits = style.id === 'future-bass'
        ? [[0, 1.55], [6, 0.95], [10, 1.35]]
        : [[0, 1.90], [8, 1.85]];
      for (const [s, len] of hits) {
        pushStrummedChord(s, voicing, velBase * 0.94, len, 0.007);
      }
      break;
    }
    case 'piano-riff': {
      // Authentic 90s Italo / UK Hacienda Piano House: uplifting micro-strummed grand piano bounce!
      // Bar A: iconic syncopated [0, 3, 6, 11, 14]; Bar B: breathes with sustained euphoria [0, 6, 10]!
      const topSparkle = [...voicing, Math.min(84, (voicing[0] ?? 60) + 12)];
      if (barIn2 === 0) {
        pushStrummedChord(0, topSparkle, velBase * 0.98, 0.58, 0.012, true);
        pushStrummedChord(3, voicing, velBase * 0.76, 0.42, 0.010);
        pushStrummedChord(6, topSparkle, velBase * 0.94, 0.75, 0.012, true);
        pushStrummedChord(11, voicing, velBase * 0.74, 0.44, 0.010);
        if (isDrop) pushStrummedChord(14, topSparkle, velBase * 0.88, 0.48, 0.012);
      } else {
        pushStrummedChord(0, topSparkle, velBase * 0.96, 1.25, 0.014, true);
        pushStrummedChord(6, voicing, velBase * 0.84, 0.85, 0.012);
        if (isDrop) pushStrummedChord(10, topSparkle, velBase * 0.90, 1.15, 0.014);
      }
      break;
    }
    case 'latin-montuno': {
      // Authentic Latin / Tropical House: offbeat Spanish nylon guitar & montuno piano comping!
      if (barIn2 === 0) {
        pushStrummedChord(0, voicing, velBase * 0.92, 0.55, 0.018, true);
        pushStrummedChord(6, voicing, velBase * 0.86, 0.65, 0.020);
        pushStrummedChord(10, voicing, velBase * 0.80, 0.55, 0.018);
        if (isDrop) pushStrummedChord(14, voicing, velBase * 0.88, 0.46, 0.016);
      } else {
        pushStrummedChord(2, voicing, velBase * 0.84, 0.52, 0.020);
        pushStrummedChord(6, voicing, velBase * 0.90, 0.95, 0.022, true);
        pushStrummedChord(12, voicing, velBase * 0.78, 0.65, 0.018);
      }
      break;
    }
    case 'french-funk': {
      // Authentic Paris French Touch / Chicago Jackin': crisp Nile funk guitar / Clavinet chops
      // alternating with lush sidechained disco swells — HUGE breathing groove space!
      const funkTriad = voicing.slice(0, 3);
      if (barIn2 === 0) {
        pushStrummedChord(0, voicing, velBase * 0.94, 0.95, 0.015, true);
        pushStrummedChord(6, funkTriad, velBase * 0.82, 0.24, 0.012);
        if (isDrop) pushStrummedChord(14, funkTriad, velBase * 0.88, 0.26, 0.012, true);
      } else {
        pushStrummedChord(2, funkTriad, velBase * 0.78, 0.22, 0.012);
        pushStrummedChord(6, voicing, velBase * 0.92, 1.15, 0.016, true);
        if (isDrop && barIn4 === 3) pushStrummedChord(14, funkTriad, velBase * 0.84, 0.24, 0.012);
      }
      break;
    }
    case 'rhodes-wash':
    case 'amapiano-keys': {
      // Authentic Deep House / Organic / Afro / Tokyo Deep / SA 3-Step / Amapiano / Liquid DnB:
      // Lush human micro-strummed 9th/13th chords that SUSTAIN & BREATHE across 2 full bars!
      if (barIn2 === 0) {
        pushStrummedChord(0, voicing, velBase * 0.92, 3.25, 0.020, true);
        if (isDrop) {
          pushStrummedChord(14, voicing, velBase * 0.66, 0.55, 0.016);
        }
      } else {
        // Bar B: warm delayed echo comp on Beat 2.5 — leaves huge velvet pocket for drums & bass!
        pushStrummedChord(6, voicing, velBase * 0.80, 2.15, 0.022);
      }
      break;
    }
    case 'ukg-organ': {
      // Swung South London UKG 2-step staccato organ chords with genuine 2-bar breath!
      const steps = barIn2 === 0 ? [0, 6, 14] : [3, 10];
      for (const s of steps) {
        pushStrummedChord(s, voicing, velBase * (s === 0 || s === 6 ? 0.94 : 0.74), 0.26, 0.008, s === 0 || s === 6);
      }
      break;
    }
    case 'acid-stabs': {
      // Warehouse Techno sparse stab punctuation (hits 1-2x per bar, lets cavernous dub reverb ring!)
      const steps = barIn2 === 0 ? [0, 6] : [10];
      const stabNotes = voicing.slice(0, 3);
      for (const s of steps) {
        pushStrummedChord(s, stabNotes, velBase * 0.90, 0.24, 0.006, true);
      }
      break;
    }
    case 'house-stabs':
    default: {
      // Classic House / Tech House / Brazilian Bass: spacious 2-bar chord stab pocket!
      // Bar A: crisp stab + syncopated answer; Bar B: subtle reverb-soaked tail hit!
      const steps = barIn2 === 0 ? [0, 6] : (isDrop ? [10, 14] : [10]);
      for (const s of steps) {
        pushStrummedChord(s, voicing, velBase * (s === 0 || s === 6 ? 0.92 : 0.74), 0.30, 0.012, s === 0 || s === 6);
      }
      break;
    }
  }

  // On Bar 7 Mid-Drop Pocket Break (beats 3–4), filter harmony notes on beats 2..4 so the drum fill slams!
  if (isMidDropBreak) {
    const kept = notes.filter((n) => n.beat < t + 2.0 - 1e-4).map((n) => ({
      ...n,
      len: Math.min(n.len, Math.max(0.18, t + 2.0 - n.beat)),
    }));
    return { notes: kept, voicing, padVoicing };
  }

  return { notes, voicing, padVoicing };
}

// ── Antecedent–Consequent Lead Hook & Counter-Melody Composer ────────────────

export function composeBarLead(
  style: PulseStyleDef,
  motif: TrackMotif,
  ctx: BarContext,
  voicing: number[],
): PulseNoteEvent[] {
  const out: PulseNoteEvent[] = [];
  const t = ctx.bar * 4;
  const sw = ctx.swing ?? style.swing;
  const sw8 = ctx.swing8 ?? 0;
  const isDrop = ctx.section === 'drop';
  const isDrop2 = isDrop && ctx.dropNumber >= 2;
  const isGroove = ctx.section === 'groove';
  const isBreakdown = ctx.section === 'breakdown';
  const isBuild = ctx.section === 'build';
  const isLastBar = ctx.barInSection === ctx.sectionBars - 1;
  const isPhraseEnd = (ctx.barInSection + 1) % 8 === 0;
  const isMidDropBreak = isDrop && isPhraseEnd && !isLastBar;

  const arc = motif.producerArc;
  const keyAnchorMidi = placePcInRange(ctx.keyPc, style.leadStyle === 'acid-seq' ? 48 : 57, style.leadStyle === 'acid-seq' ? 59 : 68);
  const scaleId = ctx.scaleId || style.scales[0];
  const barIn4 = ctx.bar % 4;

  // Outro & Unique ALWAYS yield 100% of the spotlight to DJ mixing & the Private Room soloist!
  if (ctx.section === 'outro' || ctx.section === 'unique') {
    return out;
  }

  // STRICT DJ ORCHESTRATION BUDGET (Eliminates "Arcade Song" Clutter Forever!):
  //   • Intro: ZERO constant lead! Only 2-3 cohesive elements (drums/pad/chords) build atmosphere.
  //   • Groove: ZERO lead! Let Kick + Bass + Chords lock a real hypnotic dancefloor pocket.
  //   • Build: Only anthem/acid/flute genres tease their hook cleanly; Deep/Global House builds via
  //     filter sweeps & drums alone — NEVER random lead noodling!
  if (ctx.section === 'intro' || isGroove) {
    return out;
  }

  if (isBuild) {
    if (arc.leadDiscipline === 'second-half-sparse' && style.leadStyle !== 'acid-seq') {
      return out; // Clean Deep/Global House filter-sweep build with ZERO arcade synth chatter!
    }
    if (!isLastBar) {
      const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
      if (style.leadStyle === 'razor-lead' || style.leadStyle === 'flute-lead') {
        const anchor = placePcInRange(ctx.keyPc, style.leadStyle === 'flute-lead' ? 72 : 64, 79);
        const steps = frac < 0.5 ? [0, 6] : [0, 4, 8, 12];
        const degs = [0, 2, 4, 7];
        for (let i = 0; i < steps.length; i++) {
          const midi = fitToChord(
            Math.min(88, scaleDegreeToMidi(ctx.keyPc, scaleId, anchor, degs[i % degs.length])),
            ctx.chord,
            style.leadStyle === 'flute-lead',
          );
          out.push({
            beat: t + steps[i] * 0.25,
            seat: 'lead',
            midi,
            vel: clampVel(0.46 + frac * 0.34),
            len: style.leadStyle === 'flute-lead' ? 0.65 : 0.26,
            accent: style.leadStyle === 'razor-lead',
          });
        }
      } else if (ctx.barInSection >= Math.floor(ctx.sectionBars * 0.5) && motif.hook) {
        // Tease the real hook (fitted to this bar's chord) in the second half of the build.
        for (const ev of motif.hook.notesForBar(ctx.bar)) {
          out.push({
            beat: t + swungStepBeat(ev.step, sw),
            seat: 'lead',
            midi: ev.midi,
            vel: clampVel(ev.vel * (0.44 + frac * 0.36)),
            len: Math.max(0.22, ev.len * 0.9),
            ...(ev.slide ? { slide: true } : {}),
            ...(ev.accent ? { accent: true } : {}),
            ...(ev.articulation ? { articulation: ev.articulation } : {}),
            ...(ev.dynamic ? { dynamic: ev.dynamic } : {}),
            ...(ev.slur ? { slur: ev.slur } : {}),
            ...(ev.hairpin ? { hairpin: ev.hairpin } : {}),
          });
        }
      } else if (ctx.barInSection >= Math.floor(ctx.sectionBars * 0.5)) {
        // Only tease the motif in the second half of an Anthem/Acid build!
        const barHook = motif.hookBars[barIn4 % 2] ?? [];
        for (const hn of barHook) {
          const midi = Math.max(48, Math.min(79, scaleDegreeToMidi(ctx.keyPc, scaleId, keyAnchorMidi, hn.degree)));
          out.push({
            beat: t + swungStepBeat(hn.step, sw),
            seat: 'lead',
            midi,
            vel: clampVel(hn.vel * (0.44 + frac * 0.36)),
            len: Math.max(0.22, hn.len * 0.90),
            ...(hn.slide ? { slide: true } : {}),
            ...(hn.accent ? { accent: true } : {}),
          });
        }
      }
    }
    return out;
  }

  // Drop 1 & Drop 2 Spotlight Restraint:
  //   • `second-half-sparse` (Deep/Tech/Afro/French/Brazilian/Organic/Tokyo/SA-3Step/Amapiano/UKG/DnB/Acid):
  //     Drop 1 Bars 0–7 = ZERO lead! (Groove + Bass + Chords own the floor like a real record!)
  //     Drop 1 Bars 8–15 & Drop 2 = Lead whispers ONLY on even bars (`barIn4 === 0 || barIn4 === 2`),
  //     leaving odd bars 100% open for reverb/delay air!
  //   • `anthem-hook` & `call-and-response`: Drop 1 Bars 0–3 lock the bass+chord pocket first, then
  //     the spacious singing hook enters at Bar 4!
  if (isDrop) {
    if (arc.leadDiscipline === 'second-half-sparse') {
      // Never silence an entire short 8-bar Drop 1! Lock groove for first half, then sing!
      const enterBar = ctx.sectionBars >= 16 ? 8 : Math.min(4, Math.floor(ctx.sectionBars / 2));
      if (!isDrop2 && ctx.barInSection < enterBar) return out;
      // Legacy hooks breathe every other bar; the written hook has its own answer/rest bars.
      if (!motif.hook && style.leadStyle !== 'acid-seq' && barIn4 % 2 === 1) return out;
    } else if (!isDrop2 && ctx.barInSection < 4) {
      return out; // Bars 0-3 of Drop 1 ALWAYS lock the drums + bass + chord pocket first!
    }
  }

  // ── Written hook: chord-aware topline chosen by the critic (every lead style) ──
  if (motif.hook) {
    if (style.leadStyle === 'razor-lead' && isBreakdown) return out;
    const velScale =
      (isBreakdown ? 0.64 : isDrop2 ? 0.88 : 0.82) *
      (style.leadStyle === 'razor-lead' ? 1.04 : 1);
    const octaveUp = style.leadStyle === 'acid-seq' && isDrop2 && ctx.barInSection >= 8 ? 12 : 0;
    for (const ev of motif.hook.notesForBar(ctx.bar)) {
      if (isMidDropBreak && ev.step >= 8) continue;
      const beat = t + bandStepBeat(ev.step, sw, sw8);
      if (ev.graceMidi !== undefined && (isDrop || isBreakdown)) {
        out.push({ beat: beat - 0.12, seat: 'lead', midi: ev.graceMidi, vel: clampVel(0.5 * velScale), len: 0.11 });
      }
      out.push({
        beat,
        seat: 'lead',
        midi: ev.midi + octaveUp,
        vel: clampVel(ev.vel * velScale),
        len: isMidDropBreak ? Math.min(ev.len, Math.max(0.2, 2.0 - ev.step * 0.25)) : ev.len,
        ...(ev.slide ? { slide: true } : {}),
        ...(ev.accent ? { accent: true } : {}),
        ...(ev.articulation ? { articulation: ev.articulation } : {}),
        ...(ev.dynamic ? { dynamic: ev.dynamic } : {}),
        ...(ev.slur ? { slur: ev.slur } : {}),
        ...(ev.hairpin ? { hairpin: ev.hairpin } : {}),
      });
    }
    return out;
  }

  // ── Expressive Haunting Flute Hook (Booty Bass / 808) ─────────────────────
  if (style.leadStyle === 'flute-lead') {
    const secondHalf = isDrop && ctx.barInSection >= 8;
    const fluteAnchor = placePcInRange(ctx.keyPc, 70, 81);
    const velScale = isBreakdown ? 0.64 : isDrop2 ? 0.88 : 0.82;
    const patterns: Array<Array<[number, number, number, boolean?]>> = [
      [[0, 0, 0.85, false], [3, 2, 0.55, true], [6, 4, 1.35, false]],
      [[0, 3, 0.75, true], [4, 2, 1.05, false], [12, 0, 0.85, false]],
      [[0, 4, 0.80, true], [6, 7, 1.30, true], [12, 4, 0.75, false]],
      [[0, 4, 0.70, false], [6, 2, 0.85, true], [10, 0, 1.35, false]],
    ];
    const phrase = patterns[barIn4];
    for (const [step, deg, len, grace] of phrase) {
      if (isMidDropBreak && step >= 8) continue;
      const targetMidi = Math.max(60, Math.min(89, scaleDegreeToMidi(ctx.keyPc, scaleId, fluteAnchor, deg)));
      if (grace && (isDrop || isBreakdown) && step >= 1) {
        const graceMidi = Math.max(60, Math.min(89, scaleDegreeToMidi(ctx.keyPc, scaleId, fluteAnchor, Math.max(0, deg - 1))));
        out.push({
          beat: t + swungStepBeat(step, sw) - 0.12,
          seat: 'lead',
          midi: graceMidi,
          vel: clampVel(0.50 * velScale),
          len: 0.11,
        });
      }
      out.push({
        beat: t + swungStepBeat(step, sw),
        seat: 'lead',
        midi: targetMidi,
        vel: clampVel((step === 0 || step === 6 ? 0.90 : 0.76) * velScale),
        len: isMidDropBreak ? Math.min(len, Math.max(0.2, 2.0 - step * 0.25)) : len,
      });
    }
    if ((isDrop2 || secondHalf) && barIn4 === 3 && !isMidDropBreak) {
      for (let k = 0; k < 3; k++) {
        const flutterMidi = Math.min(90, scaleDegreeToMidi(ctx.keyPc, scaleId, fluteAnchor, 4 + k));
        out.push({ beat: t + 3.25 + k * 0.22, seat: 'lead', midi: flutterMidi, vel: 0.66 + k * 0.05, len: 0.18 });
      }
    }
    return out;
  }

  // ── Razor-Sharp Call-and-Response Synth Lead (Dubstep / Riddim / Grime) ───
  if (style.leadStyle === 'razor-lead') {
    if (isBreakdown) return out;
    const anchor = placePcInRange(ctx.keyPc, 60, 71);
    const velScale = isDrop2 ? 0.88 : 0.80;
    const slashes: Array<Array<[number, number, number, boolean]>> = [
      [[4, 4, 0.30, false], [6, 5, 0.26, true], [14, 7, 0.44, true]],
      [[4, 7, 0.28, false]],
      [[4, 7, 0.32, false], [6, 5, 0.26, false], [14, 7, 0.46, true]],
      [[0, 7, 0.30, false], [4, 5, 0.28, false]],
    ];
    for (const [step, deg, len, slide] of slashes[barIn4]) {
      if (isMidDropBreak && step >= 8) continue;
      const midi = Math.max(58, Math.min(82, scaleDegreeToMidi(ctx.keyPc, scaleId, anchor, deg)));
      out.push({
        beat: t + step * 0.25,
        seat: 'lead',
        midi,
        vel: clampVel(0.86 * velScale),
        len,
        accent: true,
        ...(slide ? { slide: true } : {}),
      });
    }
    return out;
  }

  // ── Cohesive Warm-Register Singing 4-Bar Motif (ZERO Shrill +12 Arcade Jumps!) ──
  const barHook = motif.hookBars[barIn4] ?? [];
  if (!barHook.length) return out;
  const phraseDyn = barIn4 === 2 ? 1.04 : barIn4 === 3 ? 0.92 : barIn4 === 1 ? 0.96 : 1.0;

  // Keep every melodic hook firmly inside the lush warm vocal/instrument register (MIDI 52–77)!
  // Never blast +12 semitones up into shrill video-game treble on Drop 2!
  const registerOffset =
    style.leadStyle === 'acid-seq'
      ? (isDrop2 && ctx.barInSection >= 8 ? 12 : 0)
      : isBreakdown
        ? 0
        : isDrop2 && arc.leadDiscipline === 'anthem-hook'
          ? 0
          : 0;

  const velScale = (isBreakdown ? 0.62 : isDrop2 ? 0.86 : 0.80) * phraseDyn;

  for (const hn of barHook) {
    if (isMidDropBreak && hn.step >= 8) continue;
    let midi = scaleDegreeToMidi(ctx.keyPc, scaleId, keyAnchorMidi, hn.degree) + registerOffset;
    while (midi > 77 && style.leadStyle !== 'acid-seq') midi -= 12;
    while (midi < 50 && style.leadStyle !== 'acid-seq') midi += 12;
    const clampedMidi = Math.max(46, Math.min(79, midi));

    out.push({
      beat: t + swungStepBeat(hn.step, sw),
      seat: 'lead',
      midi: clampedMidi,
      vel: clampVel(hn.vel * velScale),
      len: isMidDropBreak ? Math.min(hn.len, Math.max(0.20, 2.0 - hn.step * 0.25)) : hn.len,
      ...(hn.slide ? { slide: true } : {}),
      ...(hn.accent ? { accent: true } : {}),
    });
  }

  return out;
}

// ── Macro Automation & Morphing FX Lanes Builder ─────────────────────────────

export function composeSectionAutomationAndFx(
  style: PulseStyleDef,
  section: PulseSectionKind,
  startBar: number,
  bars: number,
  dropNumber: number,
  kickHz: number,
): { automation: PulseAutoPoint[]; fx: PulseFxEvent[] } {
  const automation: PulseAutoPoint[] = [];
  const fx: PulseFxEvent[] = [];
  const b0 = startBar * 4;
  const lenBeats = bars * 4;

  const pushAuto = (beat: number, seat: PulseSeatId | 'master', target: PulseAutoTarget, value: number) => {
    automation.push({ beat, seat, target, value: Math.max(0, Math.min(1, value)) });
  };

  // Key-locked dark rosewood marimba notes derived from track fundamental `kickHz` (minor pentatonic + 9th!)
  const marimbaRootHz = (() => {
    let f = Math.max(36, kickHz) * 8;
    while (f > 560) f *= 0.5;
    while (f < 260) f *= 2;
    return f;
  })();
  const pentRatios = [1.0, 1.1892, 1.3348, 1.4983, 1.7818, 2.0, 2.2449]; // 1, b3, 4, 5, b7, 8, 9
  const pushSparseMarimba = (beat: number, degIdx: number, pan: number, intensity = 0.72) => {
    const hz = marimbaRootHz * pentRatios[((degIdx % pentRatios.length) + pentRatios.length) % pentRatios.length];
    fx.push({ kind: 'sparseMarimba', beat, len: 0.75, intensity, hz, pan });
  };
  const isDirtyHybrid =
    style.id === 'dubstep-wobble' ||
    style.id === 'riddim' ||
    style.id === 'uk-grime' ||
    style.id === 'glitchcore';
  const isRodeo = style.id === 'footwork-ghettotech' || style.id === 'apex-ritual';
  const isHeavyBuild =
    style.id === 'booty-bass' ||
    style.id === 'footwork-ghettotech' ||
    style.id === 'apex-ritual' ||
    style.id === 'dubstep-wobble' ||
    style.id === 'riddim' ||
    style.id === 'uk-grime' ||
    style.id === 'glitchcore' ||
    style.id === 'trap-festival' ||
    style.id === 'hardstyle' ||
    style.id === 'future-bass' ||
    style.id === 'peak-techno' ||
    style.id === 'vyra-melodic' ||
    style.id === 'trance';
  const allowFlanger =
    style.id === 'french-house' ||
    style.id === 'chicago-acid' ||
    style.id === 'peak-techno' ||
    style.id === 'trance' ||
    isHeavyBuild;

  if (section === 'intro') {
    // Deep, warm, restrained DJ intro: dark underwater filter opening smoothly — ZERO random marimba spam!
    pushAuto(b0, 'harmony', 'cutoff', 0.16);
    pushAuto(b0 + lenBeats * 0.5, 'harmony', 'cutoff', 0.42);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.64);
    pushAuto(b0, 'lead', 'cutoff', 0.28);
    pushAuto(b0 + lenBeats, 'lead', 'cutoff', 0.62);
    pushAuto(b0, 'bass', 'cutoff', 0.28);
    pushAuto(b0 + lenBeats, 'bass', 'cutoff', 0.58);
    pushAuto(b0, 'master', 'masterHp', 0.18);
    pushAuto(b0 + lenBeats * 0.5, 'master', 'masterHp', 0.0);
    pushAuto(b0, 'master', 'verbSend', 0.78);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.40);
    pushAuto(b0, 'master', 'delaySend', 0.58);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.34);
    pushAuto(b0, 'master', 'width', 0.52);
    pushAuto(b0 + lenBeats, 'master', 'width', 0.74);
    if (isDirtyHybrid && lenBeats >= 16) {
      pushSparseMarimba(b0 + 7.25, 0, -0.54, 0.70);
      pushSparseMarimba(b0 + 14.5, 3, 0.58, 0.72);
      fx.push({ kind: 'tinyCroak', beat: b0 + 15.25, len: 0.4, intensity: 0.68, hz: kickHz * 2, pan: -0.55 });
      fx.push({ kind: 'reverseCroak', beat: b0 + lenBeats - 1.25, len: 1.25, intensity: 0.76, hz: kickHz * 2, pan: 0.25 });
    }
    if (isRodeo) {
      // Primal throat-singing sustain + eerie reversed sultry moan opening the underground rodeo!
      fx.push({ kind: 'throatDrone', beat: b0 + 2, len: Math.min(12, Math.max(6, lenBeats - 4)), intensity: 0.68, hz: kickHz * 2, pan: 0 });
      fx.push({ kind: 'hornBraam', beat: b0, len: 3.5, intensity: 0.78, hz: kickHz });
      if (lenBeats >= 16) {
        fx.push({ kind: 'reverseMoan', beat: b0 + lenBeats - 2.25, len: 2.0, intensity: 0.80, hz: kickHz * 3, pan: -0.28 });
      }
    }
  } else if (section === 'groove') {
    // Hypnotic club pocket: warm dark-to-open chord filter movement, clean dub throw only at section end!
    pushAuto(b0, 'harmony', 'cutoff', 0.44);
    pushAuto(b0 + lenBeats * 0.5, 'harmony', 'cutoff', 0.68);
    pushAuto(b0 + lenBeats * 0.75, 'harmony', 'cutoff', 0.54);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.74);
    pushAuto(b0, 'bass', 'cutoff', 0.50);
    pushAuto(b0 + lenBeats, 'bass', 'cutoff', 0.68);
    pushAuto(b0, 'master', 'verbSend', 0.38);
    pushAuto(b0 + lenBeats - 4, 'master', 'verbSend', 0.42);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.64);
    pushAuto(b0, 'master', 'delaySend', 0.32);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.56);
    pushAuto(b0, 'master', 'width', 0.72);
    pushAuto(b0 + lenBeats, 'master', 'width', 0.80);
    if (isDirtyHybrid && lenBeats >= 16) {
      pushSparseMarimba(b0 + 6.75, 3, 0.58, 0.66);
      fx.push({ kind: 'tinyCroak', beat: b0 + 7.5, len: 0.35, intensity: 0.72, hz: kickHz * 2.2, pan: -0.62 });
      fx.push({ kind: 'reverseCroak', beat: b0 + lenBeats - 1.25, len: 1.25, intensity: 0.80, hz: kickHz * 2, pan: -0.2 });
    }
    if (style.id === 'french-house') {
      fx.push({ kind: 'flangerSweep', beat: b0 + Math.max(0, lenBeats - 8), len: Math.min(8, lenBeats), intensity: 0.52 });
    }
    fx.push({ kind: 'delayThrow', beat: b0 + lenBeats - 4, len: 4, intensity: 0.76 });
    fx.push({ kind: 'reverseCrash', beat: b0 + lenBeats - 4, len: 4, intensity: 0.58 });
  } else if (section === 'build') {
    // Intentional musical filter sweep & tension rise — heavy stutters/tapeStops ONLY on festival/bass builds!
    pushAuto(b0, 'harmony', 'cutoff', 0.30);
    pushAuto(b0 + lenBeats - 2, 'harmony', 'cutoff', 0.96);
    pushAuto(b0, 'harmony', 'resonance', 0.22);
    pushAuto(b0 + lenBeats - 2, 'harmony', 'resonance', isHeavyBuild ? 0.72 : 0.52);
    pushAuto(b0, 'lead', 'cutoff', 0.38);
    pushAuto(b0 + lenBeats - 2, 'lead', 'cutoff', 0.96);
    pushAuto(b0, 'bass', 'cutoff', 0.36);
    pushAuto(b0 + lenBeats - 4, 'bass', 'cutoff', 0.84);
    pushAuto(b0, 'master', 'masterHp', 0.04);
    pushAuto(b0 + lenBeats - 2, 'master', 'masterHp', isHeavyBuild ? 0.60 : 0.42);
    pushAuto(b0 + lenBeats, 'master', 'masterHp', 0.0);
    pushAuto(b0, 'master', 'verbSend', 0.42);
    pushAuto(b0 + lenBeats - 2, 'master', 'verbSend', 0.88);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.30);
    pushAuto(b0, 'master', 'delaySend', 0.38);
    pushAuto(b0 + lenBeats - 2, 'master', 'delaySend', 0.84);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.28);
    pushAuto(b0, 'master', 'width', 0.64);
    pushAuto(b0 + lenBeats - 2, 'master', 'width', 0.32);
    pushAuto(b0 + lenBeats, 'master', 'width', 1.0);
    fx.push({
      kind: 'riser',
      beat: b0,
      len: Math.max(8, lenBeats - (isHeavyBuild ? 1.5 : 1)),
      intensity: isHeavyBuild ? 0.90 : 0.64,
      hz: kickHz,
    });
    if (allowFlanger) {
      fx.push({ kind: 'flangerSweep', beat: b0 + Math.max(0, lenBeats * 0.45), len: Math.max(4, lenBeats * 0.50), intensity: isHeavyBuild ? 0.86 : 0.62 });
    }
    if (isHeavyBuild) {
      fx.push({ kind: 'stutterFade', beat: b0 + Math.max(0, lenBeats - 4), len: 2.5, intensity: 0.90 });
    }
    if (isDirtyHybrid) {
      fx.push({ kind: 'reverseCroak', beat: b0 + lenBeats - 1.5, len: 1.5, intensity: 0.95, hz: kickHz * 2, pan: 0 });
    }
    if (isRodeo) {
      fx.push({ kind: 'reverseMoan', beat: b0 + Math.max(0, lenBeats - 2.25), len: 1.75, intensity: 0.90, hz: kickHz * 3, pan: 0.18 });
    }
    if (isHeavyBuild && lenBeats >= 8) {
      fx.push({ kind: 'tapeStop', beat: b0 + lenBeats - 2, len: 1.5, intensity: 0.88, hz: kickHz });
    }
    fx.push({ kind: 'delayThrow', beat: b0 + lenBeats - 4, len: 4, intensity: 0.86 });
  } else if (section === 'drop') {
    // Deep, cohesive, living Drop: warm breathing filter arc (0.68 -> 0.86), clean sub impact, ZERO arcade gimmicks!
    const isHeavy = style.id === 'booty-bass' || style.id === 'footwork-ghettotech' || style.id === 'dubstep-wobble' || style.id === 'riddim';
    fx.push({ kind: 'subImpact', beat: b0, len: 5, intensity: isHeavy || dropNumber >= 2 ? 0.94 : 0.78, hz: kickHz });
    fx.push({ kind: 'downlifter', beat: b0, len: 10, intensity: isHeavy ? 0.78 : 0.54 });
    if (isRodeo) {
      // Huge horns braam on Drop downbeat & groove switches, reverse moans sucking into silence pockets,
      // and primal throat-singing sustain anchoring the full-force Drop 2 collision!
      fx.push({ kind: 'hornBraam', beat: b0, len: 3.5, intensity: dropNumber >= 2 ? 1.0 : 0.92, hz: kickHz });
      for (let barOff = 4; barOff < bars; barOff += 4) {
        const swBeat = b0 + barOff * 4;
        if (barOff % 8 === 0) {
          fx.push({ kind: 'hornBraam', beat: swBeat, len: 3.0, intensity: 0.90, hz: kickHz });
        }
        fx.push({
          kind: 'reverseMoan',
          beat: swBeat - 1.75,
          len: 1.25,
          intensity: 0.80,
          hz: kickHz * (barOff % 8 === 0 ? 3 : 2.5),
          pan: barOff % 8 === 0 ? -0.36 : 0.36,
        });
      }
      if (dropNumber >= 2) {
        fx.push({ kind: 'throatDrone', beat: b0 + 4, len: Math.min(24, Math.max(8, lenBeats - 8)), intensity: 0.74, hz: kickHz * 2, pan: 0 });
      }
    }
    pushAuto(b0, 'master', 'masterHp', 0.0);
    pushAuto(b0, 'master', 'masterLp', 1.0);
    pushAuto(b0, 'master', 'width', dropNumber >= 2 ? 0.98 : 0.92);
    pushAuto(b0, 'master', 'verbSend', 0.30);
    pushAuto(b0, 'master', 'delaySend', 0.30);
    // Warm, organic chord & lead breathing across the 16-bar drop (closes slightly mid-drop, blooms on Bar 8!)
    pushAuto(b0, 'harmony', 'cutoff', dropNumber >= 2 ? 0.86 : 0.72);
    pushAuto(b0 + 16, 'harmony', 'cutoff', 0.62);
    pushAuto(b0 + 32, 'harmony', 'cutoff', dropNumber >= 2 ? 0.92 : 0.84);
    pushAuto(b0, 'harmony', 'resonance', style.harmonyStyle === 'razor-stabs' ? 0.36 : 0.20);
    pushAuto(b0 + 28, 'harmony', 'resonance', 0.34);
    pushAuto(b0, 'lead', 'cutoff', 0.78);
    pushAuto(b0 + 32, 'lead', 'cutoff', 0.90);
    pushAuto(b0, 'bass', 'cutoff', style.bassPattern === 'acid-303' ? 0.66 : 0.82);

    // Dirty Dubstep / Riddim / Grime / Glitchcore ONLY: Sparse Marimba & Tiny Percussive Croaks!
    if (isDirtyHybrid) {
      for (let barOff = 0; barOff < bars; barOff += 4) {
        const pStart = b0 + barOff * 4;
        if (pStart + 7.5 < b0 + lenBeats) {
          pushSparseMarimba(pStart + 7.25, (barOff + dropNumber) % 6, barOff % 8 === 0 ? -0.60 : 0.60, 0.76);
          fx.push({
            kind: 'tinyCroak',
            beat: pStart + 7.75,
            len: 0.35,
            intensity: 0.82,
            hz: kickHz * (barOff % 8 === 0 ? 2.2 : 2.8),
            pan: barOff % 8 === 0 ? 0.66 : -0.66,
          });
        }
        if (pStart + 15.25 < b0 + lenBeats) {
          fx.push({
            kind: 'tinyCroak',
            beat: pStart + 15.25,
            len: 0.35,
            intensity: 0.84,
            hz: kickHz * 2.5,
            pan: barOff % 8 === 0 ? -0.58 : 0.58,
          });
        }
      }
    }

    // Mid-drop Bar-7 Turnaround -> Bar-8 Lift (clean dub echo & filter bloom on House; heavy reverseCroak/stutter on Bass!)
    if (bars >= 16) {
      const midB = b0 + lenBeats * 0.5;
      pushAuto(midB - 4, 'master', 'verbSend', 0.66);
      pushAuto(midB - 4, 'master', 'delaySend', 0.68);
      pushAuto(midB, 'master', 'verbSend', 0.34);
      pushAuto(midB, 'master', 'delaySend', 0.34);
      pushAuto(midB, 'master', 'width', 0.98);
      pushAuto(midB, 'bass', 'cutoff', style.bassPattern === 'acid-303' ? 0.90 : 0.90);
      pushAuto(midB, 'lead', 'cutoff', 0.92);
      fx.push({ kind: 'delayThrow', beat: midB - 3, len: 3, intensity: 0.84 });
      fx.push({ kind: 'reverseCrash', beat: midB - 4, len: 4, intensity: 0.64 });
      if (isHeavyBuild) {
        fx.push({ kind: 'stutterFade', beat: midB - 2, len: 2, intensity: 0.84 });
      }
      if (allowFlanger && style.id === 'french-house') {
        fx.push({ kind: 'flangerSweep', beat: midB - 6, len: 6, intensity: 0.64 });
      }
      if (isDirtyHybrid) {
        fx.push({ kind: 'reverseCroak', beat: midB - 1.25, len: 1.25, intensity: 0.92, hz: kickHz * 2, pan: 0 });
      }
      fx.push({ kind: 'subImpact', beat: midB, len: 4, intensity: isHeavy ? 0.86 : 0.72, hz: kickHz });
    }
    fx.push({ kind: 'delayThrow', beat: b0 + lenBeats - 3, len: 3, intensity: 0.84 });
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.66);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.52);
  } else if (section === 'breakdown') {
    // Lush, warm, intimate breakdown — ZERO gimmicky flanger/marimba clutter on soulful tracks!
    fx.push({ kind: 'downlifter', beat: b0, len: 8, intensity: 0.48 });
    fx.push({ kind: 'delayThrow', beat: b0 + Math.max(0, lenBeats - 4), len: 4, intensity: 0.78 });
    if (isDirtyHybrid && lenBeats >= 16) {
      pushSparseMarimba(b0 + 4.5, 0, -0.54, 0.74);
      pushSparseMarimba(b0 + 18.5, 4, -0.48, 0.72);
    }
    if (isRodeo) {
      // Abrupt stripped-back breakdown: dark horn braam hit, primal throat-singing drone & reversed sultry moan!
      fx.push({ kind: 'hornBraam', beat: b0, len: 4.0, intensity: 0.86, hz: kickHz });
      fx.push({ kind: 'throatDrone', beat: b0 + 2, len: Math.min(20, Math.max(6, lenBeats - 4)), intensity: 0.76, hz: kickHz * 2, pan: 0 });
      fx.push({ kind: 'reverseMoan', beat: b0 + Math.max(2, lenBeats - 2.5), len: 2.2, intensity: 0.86, hz: kickHz * 3, pan: -0.25 });
    }
    pushAuto(b0, 'harmony', 'cutoff', 0.42);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.74);
    pushAuto(b0, 'pad', 'cutoff', 0.46);
    pushAuto(b0 + lenBeats, 'pad', 'cutoff', 0.84);
    pushAuto(b0, 'master', 'verbSend', 0.82);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.62);
    pushAuto(b0, 'master', 'delaySend', 0.64);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.50);
    pushAuto(b0, 'master', 'width', 0.80);
    pushAuto(b0 + lenBeats, 'master', 'width', 0.66);
  } else if (section === 'unique') {
    // Listener-Unique Private Room Section: keep 100% of its beloved intimate warmth & emotional bloom!
    fx.push({ kind: 'downlifter', beat: b0, len: 6, intensity: 0.48 });
    pushAuto(b0, 'unique', 'cutoff', 0.64);
    pushAuto(b0 + lenBeats * 0.65, 'unique', 'cutoff', 0.94);
    pushAuto(b0 + lenBeats, 'unique', 'cutoff', 0.78);
    pushAuto(b0, 'pad', 'cutoff', 0.48);
    pushAuto(b0 + lenBeats, 'pad', 'cutoff', 0.82);
    pushAuto(b0, 'master', 'verbSend', 0.80);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.58);
    pushAuto(b0, 'master', 'delaySend', 0.64);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.48);
    pushAuto(b0, 'master', 'width', 0.84);
    fx.push({ kind: 'riser', beat: b0 + lenBeats - 8, len: 8, intensity: 0.64 });
  } else if (section === 'outro') {
    // Clean DJ-friendly filtered outro (warm filter closing down + gentle dub echo — ZERO stutter clutter on House!)
    pushAuto(b0, 'harmony', 'cutoff', 0.64);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.20);
    pushAuto(b0 + lenBeats * 0.5, 'master', 'masterHp', 0.0);
    pushAuto(b0 + lenBeats, 'master', 'masterHp', 0.30);
    pushAuto(b0, 'master', 'verbSend', 0.44);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.80);
    pushAuto(b0, 'master', 'delaySend', 0.38);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.72);
    pushAuto(b0, 'master', 'width', 0.76);
    pushAuto(b0 + lenBeats, 'master', 'width', 0.54);
    if (isHeavyBuild) {
      fx.push({ kind: 'stutterFade', beat: b0 + Math.max(0, lenBeats - 4), len: 3, intensity: 0.80 });
    }
    fx.push({ kind: 'delayThrow', beat: b0 + lenBeats - 8, len: 8, intensity: 0.80 });
  }

  return { automation, fx };
}

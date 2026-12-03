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
import { placePcInRange, voiceSmoothClubChord, type ResolvedChord } from './harmony';
import { BUILD_ROLL_SEMIS, type PulseDrumVoice } from './pulseKit';
import type { PulseStyleDef } from './styles';

export type PulseSeatId = 'bass' | 'harmony' | 'lead' | 'pad' | 'unique';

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
}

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
  /** Optional BPM-synced LFO wobble rate in beats per cycle (e.g. 1=1/4, 0.5=1/8, 1/3=1/8T, 0.25=1/16). */
  wobbleRate?: number;
  /** Optional BPM-synced rhythmic gate chop rate in beats per cycle (e.g. 0.25=1/16 gate, 1/3=triplet chop). */
  gateRate?: number;
  /** Optional vocal formant vowel position 0..1 (A -> E -> I -> O -> U) for talking growl/wobble synths. */
  vowel?: number;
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
  | 'tapeStop';

export interface PulseFxEvent {
  kind: PulseFxKind;
  beat: number;
  /** Duration in beats. */
  len: number;
  /** Intensity 0..1. */
  intensity: number;
  /** Optional fundamental Hz for tuned sub-impacts. */
  hz?: number;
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
export function swungStepBeat(step16: number, swing: number, pocketBeats = 0): number {
  const base = step16 * 0.25;
  const off16 = step16 % 2 === 1 ? swing * 0.11 : 0;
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

export interface TrackMotif {
  /** Core 1-bar summary atoms (derived from Bar 0 of the 4-bar hook). */
  atoms: MotifAtom[];
  /** Complete, singable 4-bar song hook (Bar 0 Call -> Bar 1 Answer -> Bar 2 Lift -> Bar 3 Resolve)! */
  hookBars: HookNote[][];
  contour: 'arch' | 'rising' | 'syncopated' | 'anthem' | 'acid';
  /** Song's signature intro identity (5 distinct opening stories so every song feels unique!). */
  introStyle: IntroArchetype;
  /** Emotional octave arc (when the hook drops -12st for intimacy or rises +12st for euphoria!). */
  octaveJourney: OctaveJourney;
  /** Euclidean pattern driving secondary percussion. */
  euclidPerc: boolean[];
  /** Musical club chord-stab pattern (16 steps, locked to groove — never random Euclidean noise!). */
  stabGrid: boolean[];
  /** 16-step TB-303 / rolling acid accent mask. */
  acidAccent: boolean[];
  acidSlide: boolean[];
}

type RawHookNote = readonly [step: number, deg: number, len: number, slide?: boolean];
type RawFourBarHook = readonly [RawHookNote[], RawHookNote[], RawHookNote[], RawHookNote[]];

/**
 * Producer-crafted 4-bar chart EDM hook library spanning 5 decades (Avicii, Deadmau5, Robert Miles,
 * SHM, Daft Punk, Disclosure, Anyma, Calvin Harris, Fred again.., Peggy Gou, Berlin 303).
 * Every hook uses stepwise vocal motion, a single iconic leap, repetition, and breathing rests.
 */
const FOUR_BAR_HOOK_LIBRARY: Record<'anthem' | 'melodic' | 'house' | 'acid', RawFourBarHook[]> = {
  anthem: [
    // 1. Euphoric Arch (Avicii / SHM singalong: 5-5-6-5-3 | 3-4-5-3 | 8-8-7-6-5 | 4-5-3-1)
    [
      [[0, 4, 0.68], [3, 4, 0.44], [6, 5, 0.46], [8, 4, 0.68], [12, 2, 0.85]],
      [[0, 2, 0.68], [3, 3, 0.44], [6, 4, 0.88], [10, 2, 0.92]],
      [[0, 7, 0.70], [3, 7, 0.44], [6, 6, 0.46], [8, 5, 0.68], [12, 4, 0.85]],
      [[0, 3, 0.66], [3, 4, 0.46], [6, 2, 0.90], [10, 0, 1.30]],
    ],
    // 2. Festival Call & Lift (Ibiza uplifting hands-up anthem)
    [
      [[0, 0, 0.64], [3, 2, 0.44], [6, 4, 0.88], [11, 5, 0.44], [14, 4, 0.46]],
      [[0, 2, 0.88], [4, 3, 0.64], [8, 2, 0.72], [12, 0, 0.88]],
      [[0, 4, 0.64], [3, 5, 0.44], [6, 7, 0.88], [11, 6, 0.44], [14, 5, 0.46]],
      [[0, 4, 0.84], [4, 2, 0.66], [8, 1, 0.64], [12, 0, 0.95]],
    ],
    // 3. Trance Skyward Hook (Armin / Tiesto soaring octave call)
    [
      [[0, 4, 0.44], [2, 4, 0.44], [6, 7, 0.68, true], [10, 6, 0.44], [12, 5, 0.84]],
      [[0, 4, 0.44], [2, 4, 0.44], [6, 5, 0.68], [10, 4, 0.92]],
      [[0, 2, 0.44], [2, 3, 0.44], [6, 4, 0.68], [10, 5, 0.44], [12, 7, 0.88, true]],
      [[0, 6, 0.64], [4, 5, 0.64], [8, 4, 1.38]],
    ],
  ],
  melodic: [
    // 1. Afterlife Hypnotic (Anyma / Tale Of Us dark emotional synth theme)
    [
      [[0, 0, 0.68], [3, 2, 0.64], [6, 4, 0.92], [12, 3, 0.72]],
      [[0, 2, 1.25], [6, 1, 0.66], [10, 0, 1.18]],
      [[0, 4, 0.68], [3, 5, 0.64], [6, 7, 0.92, true], [12, 5, 0.72]],
      [[0, 4, 0.88], [4, 3, 0.66], [8, 2, 0.70], [12, 0, 0.92]],
    ],
    // 2. Liquid Horizon (Sub Focus / Fred again.. soaring lyrical lead)
    [
      [[0, 4, 0.90], [4, 5, 0.44], [6, 4, 0.88], [12, 2, 0.84]],
      [[0, 3, 0.90], [4, 2, 0.86], [10, 0, 1.22]],
      [[0, 7, 0.90], [4, 6, 0.44], [6, 5, 0.88], [12, 4, 0.84]],
      [[0, 2, 0.90], [4, 3, 0.66], [8, 4, 1.38]],
    ],
    // 3. Strobe Pulse (Deadmau5 / Eric Prydz hypnotic singing pluck line)
    [
      [[0, 2, 0.44], [3, 4, 0.44], [6, 7, 0.66], [10, 4, 0.66], [14, 2, 0.44]],
      [[0, 4, 0.90], [6, 3, 0.66], [10, 2, 1.15]],
      [[0, 2, 0.44], [3, 4, 0.44], [6, 8, 0.66], [10, 7, 0.66], [14, 5, 0.44]],
      [[0, 4, 0.90], [6, 2, 0.66], [10, 0, 1.22]],
    ],
  ],
  house: [
    // 1. Club Vocal Hook (Disclosure / Peggy Gou catchy 4-bar club melody)
    [
      [[0, 0, 0.44], [3, 2, 0.44], [6, 4, 0.66], [10, 2, 0.44], [12, 0, 0.72]],
      [[2, 2, 0.44], [6, 3, 0.66], [10, 2, 0.92]],
      [[0, 4, 0.44], [3, 5, 0.44], [6, 7, 0.66], [10, 5, 0.44], [12, 4, 0.72]],
      [[2, 3, 0.44], [6, 2, 0.66], [10, 0, 1.15]],
    ],
    // 2. French Touch Bounce (Daft Punk / Calvin Harris funky riff)
    [
      [[2, 4, 0.44], [6, 4, 0.44], [8, 5, 0.44], [11, 4, 0.64], [14, 2, 0.44]],
      [[2, 0, 0.66], [6, 2, 0.66], [11, 4, 0.92]],
      [[2, 7, 0.44], [6, 7, 0.44], [8, 6, 0.44], [11, 5, 0.64], [14, 4, 0.44]],
      [[2, 2, 0.66], [6, 1, 0.44], [8, 0, 1.32]],
    ],
    // 3. South London 2-Step Hook (UKG / Amapiano bouncy offbeat hook)
    [
      [[0, 4, 0.42], [3, 2, 0.42], [6, 0, 0.64], [11, 2, 0.42], [14, 4, 0.44]],
      [[0, 5, 0.64], [6, 4, 0.44], [10, 2, 0.88]],
      [[0, 7, 0.42], [3, 5, 0.42], [6, 4, 0.64], [11, 5, 0.42], [14, 7, 0.44]],
      [[0, 4, 0.64], [6, 2, 0.44], [10, 0, 1.10]],
    ],
  ],
  acid: [
    // 1. Warehouse 303 Lock (Berlin driving hypnotic acid riff with octave slides!)
    [
      [[0, 0, 0.22], [2, 0, 0.22], [3, 7, 0.28, true], [6, 0, 0.22], [8, 2, 0.24], [10, 0, 0.22], [12, 4, 0.30, true], [14, 2, 0.24]],
      [[0, 0, 0.22], [2, 0, 0.22], [3, 7, 0.28, true], [6, 0, 0.22], [8, 3, 0.24], [10, 2, 0.22], [12, 0, 0.42]],
      [[0, 0, 0.22], [2, 0, 0.22], [3, 7, 0.28, true], [6, 5, 0.24], [8, 4, 0.24], [10, 2, 0.22], [12, 7, 0.30, true], [14, 5, 0.24]],
      [[0, 4, 0.22], [3, 2, 0.24], [6, 1, 0.28, true], [8, 0, 0.24], [10, 0, 0.22], [12, 4, 0.32, true], [14, 2, 0.24]],
    ],
    // 2. Berlin Hypnotic Pulse
    [
      [[0, 0, 0.24], [3, 4, 0.24], [6, 2, 0.24], [8, 0, 0.24], [11, 7, 0.28, true], [14, 4, 0.24]],
      [[0, 0, 0.24], [3, 4, 0.24], [6, 3, 0.24], [8, 2, 0.24], [11, 0, 0.42]],
      [[0, 0, 0.24], [3, 5, 0.24], [6, 4, 0.24], [8, 2, 0.24], [11, 7, 0.28, true], [14, 5, 0.24]],
      [[0, 4, 0.24], [3, 2, 0.24], [6, 1, 0.24], [8, 0, 0.36], [14, 4, 0.28, true]],
    ],
  ],
};

/**
 * Generate a cohesive, human-feeling, memorable 4-bar song hook anchored to the track's key/scale
 * (Bar 0 Call -> Bar 1 Answer/Breath -> Bar 2 Lift -> Bar 3 Resolve) plus locked club stab groove.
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
        : style.id === 'melodic-techno' || style.id === 'liquid-dnb' ? 'melodic'
          : 'house';

  const bank = FOUR_BAR_HOOK_LIBRARY[family];
  const rawHook = bank[Math.floor(r() * bank.length)];

  // Subtle deterministic variation per seed: either original key degree or transposed up a 3rd (+2)
  // on the Call/Answer while keeping cadence resolution anchored home (ZERO random note jumping!).
  const liftChoice = r() < 0.35 ? 2 : 0;

  const hookBars: HookNote[][] = rawHook.map((barNotes, barIdx) =>
    barNotes.map(([step, deg, len, slide], idx) => {
      const isStrong = step === 0 || step === 6 || step === 8 || step === 12;
      // Keep final resolve note of Bar 3 firmly anchored on tonic/5th!
      const isFinalResolve = barIdx === 3 && idx === barNotes.length - 1;
      const degree = isFinalResolve ? deg : deg + (barIdx < 2 ? liftChoice : 0);
      return {
        step,
        degree,
        len,
        vel: clampVel((isStrong ? 0.92 : 0.72) + (r() - 0.5) * 0.06),
        ...(slide ? { slide: true } : {}),
        accent: isStrong || Boolean(slide),
      };
    }),
  );

  // Backward-compatible Bar-0 atom summary
  const atoms: MotifAtom[] = hookBars[0].map((hn) => ({
    step: hn.step,
    chordToneIdx: Math.max(0, Math.min(4, hn.degree % 5)),
    passingOffset: 0,
    lenSteps: Math.max(1, hn.len * 4),
    vel: hn.vel,
    ...(hn.slide ? { slide: true } : {}),
    ...(hn.accent ? { accent: true } : {}),
  }));

  const percPulses =
    style.id === 'amapiano' || style.id === 'booty-bass' ? 7
      : style.id === 'uk-garage' || style.id === 'dubstep-wobble' ? 6
        : 5;

  // Real musical club chord-stab grids (replaces random Euclidean chord hits!)
  const stabPatterns: number[][] =
    style.harmonyStyle === 'acid-stabs'
      ? [[0, 6, 12], [2, 6, 10, 14], [0, 3, 10]]
      : [[0, 3, 6, 11, 14], [0, 3, 6, 10, 14], [2, 6, 10, 14]];
  const chosenStabSteps = stabPatterns[Math.floor(r() * stabPatterns.length)];
  const stabGrid = new Array<boolean>(16).fill(false);
  for (const s of chosenStabSteps) stabGrid[s] = true;

  const introStyles: IntroArchetype[] =
    style.id === 'melodic-techno' || style.id === 'trance' || style.id === 'vyra-melodic' || style.id === 'future-bass'
      ? ['atmospheric-pad', 'arp-bloom', 'chord-hook', 'bass-tease']
      : style.id === 'deep-house' || style.id === 'amapiano' || style.id === 'liquid-dnb'
        ? ['chord-hook', 'atmospheric-pad', 'perc-groove', 'bass-tease']
        : ['bass-tease', 'perc-groove', 'arp-bloom', 'atmospheric-pad'];
  const introStyle = introStyles[Math.floor(r() * introStyles.length)];

  const octaveJourneys: OctaveJourney[] = ['rise-mid-drop', 'drop-then-soar', 'classic-peak'];
  const octaveJourney = octaveJourneys[Math.floor(r() * octaveJourneys.length)];

  return {
    atoms,
    hookBars,
    contour,
    introStyle,
    octaveJourney,
    euclidPerc: euclidean(percPulses, 16, Math.floor(r() * 4)),
    stabGrid,
    acidAccent: euclidean(5, 16, Math.floor(r() * 4)),
    acidSlide: euclidean(4, 16, Math.floor(r() * 5) + 2),
  };
}

// ── Genre-Authentic Drum Groove Engine ───────────────────────────────────────

export interface BarContext {
  bar: number;
  barInSection: number;
  sectionBars: number;
  section: PulseSectionKind;
  dropNumber: number; // 1 = Drop 1, 2 = Drop 2 (bigger!)
  energy: number;
  chord: ResolvedChord;
  nextChord: ResolvedChord;
  keyPc: number;
  scaleId: string;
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
  const sw = style.swing;
  const isLastBar = ctx.barInSection === ctx.sectionBars - 1;
  const isPhraseEnd = (ctx.barInSection + 1) % 8 === 0;
  const isHalfPhraseEnd = (ctx.barInSection + 1) % 4 === 0;
  const velJitter = (base: number, spread = 0.08) => clampVel(base + (r() - 0.5) * spread);

  const pushHit = (step16: number, drum: PulseDrumVoice, vel: number, pocket = 0, semis?: number) => {
    const beat = t + swungStepBeat(step16, drum === 'kick' || drum === 'subKick' ? 0 : sw, pocket);
    hits.push({ beat, drum, vel: clampVel(vel), ...(semis !== undefined ? { semis } : {}) });
    if (drum === 'kick') kicks.push(beat);
  };
  const pushExact = (beatOffset: number, drum: PulseDrumVoice, vel: number, semis?: number) => {
    const beat = t + Math.max(0, beatOffset);
    hits.push({ beat, drum, vel: clampVel(vel), ...(semis !== undefined ? { semis } : {}) });
    if (drum === 'kick') kicks.push(beat);
  };

  // Breakdown / Unique Moment: intimate drums (no heavy club kick — let harmony & soloist soar)
  if (ctx.section === 'breakdown' || ctx.section === 'unique') {
    if (ctx.barInSection === 0) {
      pushHit(0, 'crash', 0.56);
    }
    // Subtle organic shaker + distant rim/cowbell pulse in second half so the DJ clock stays palpable
    if (ctx.barInSection >= Math.floor(ctx.sectionBars / 2)) {
      for (let s = 0; s < 16; s += 2) {
        const dyn = s % 4 === 2 ? 0.34 : 0.18;
        pushHit(s, 'shaker', velJitter(dyn + 0.14 * (ctx.barInSection / ctx.sectionBars)), -0.004);
      }
      if (ctx.section === 'unique' && style.id === 'amapiano') {
        for (let s = 0; s < 16; s++) {
          if (motif.euclidPerc[s]) pushHit(s, 'perc', velJitter(0.32), 0.003);
        }
      }
    }
    if (isLastBar) {
      // Crisp escalating transition snare + tom pickup into the Build
      for (const s of [8, 10, 12, 13, 14, 15]) {
        pushHit(s, 'snareRoll', 0.24 + (s - 8) * 0.08, 0, s >= 14 ? 3 : 0);
      }
      pushExact(3.625, 'snareRoll', 0.72, 5);
      pushExact(3.875, 'snareRoll', 0.80, 7);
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
      pushHit(0, 'crash', 0.68);
    }

    // Stage 1 (0–50%): grounded club/half-time kick; Stage 2 (50–78%): festival 8th-note kick gallop!
    // Final bar cuts kick completely so the sub vanishes right before the Drop slams!
    if (!preDropSilence) {
      if (frac < 0.50) {
        const kickSteps =
          style.drumGroove === 'halftime-trap' || style.drumGroove === 'dubstep-heavy'
            ? [0, 8]
            : style.drumGroove === 'booty-808'
              ? [0, 6, 10]
              : [0, 4, 8, 12];
        for (const s of kickSteps) pushHit(s, 'kick', velJitter(0.84 - frac * 0.12));
      } else if (frac < 0.78 || !isHeavyBuild) {
        // Stage 2: 8th-note accelerating kick gallop!
        for (let s = 0; s < 16; s += 2) {
          pushHit(s, 'kick', velJitter(0.68 + (s / 16) * 0.22));
        }
      } else {
        // Stage 3 penultimate bar: double-time 16th-kick pulse on first half, then pure snare rush!
        for (let s = 0; s < 8; s++) {
          pushHit(s, 'kick', velJitter(0.62 + s * 0.03));
        }
      }
    }

    // Spec §3.6 + 3-stage pitch-stepped snare build roll (+0 -> +3 -> +7 -> +12 st)
    const stepInc = frac < 0.42 ? 2 : frac < 0.74 ? 1 : 0.5;
    const semiIdx = Math.min(BUILD_ROLL_SEMIS.length - 1, Math.floor(frac * BUILD_ROLL_SEMIS.length));
    const semis = BUILD_ROLL_SEMIS[semiIdx];
    // Heavy styles cut dead at beat 2.0 (step 8) for a massive 2-beat silence + tapeStop fakeout!
    const cutStep = preDropSilence ? (isHeavyBuild ? 8 : 12) : 16;
    for (let s = 0; s < cutStep; s += stepInc) {
      const progress = (ctx.barInSection + s / 16) / Math.max(1, ctx.sectionBars);
      const climbSemi =
        preDropSilence && s >= cutStep - 4
          ? 12
          : frac >= 0.74 && s >= 8
            ? BUILD_ROLL_SEMIS[Math.min(BUILD_ROLL_SEMIS.length - 1, semiIdx + 1)]
            : semis;
      pushExact(s * 0.25, 'snareRoll', 0.30 + 0.68 * progress, climbSemi);
    }

    // Layered tension percussion: rising offbeat open hats + Stage 2/3 syncopated claps/cowbell
    if (!preDropSilence) {
      for (const s of [2, 6, 10, 14]) {
        pushHit(s, 'hatO', velJitter(0.32 + frac * 0.32), -0.003);
      }
      if (frac >= 0.50) {
        for (const s of [4, 12]) pushHit(s, 'clap', velJitter(0.62 + frac * 0.28), 0.005);
      }
      if (style.drumGroove === 'booty-808' && frac >= 0.35) {
        for (const s of [0, 3, 6, 10, 14]) pushHit(s, 'cowbell', velJitter(0.45 + frac * 0.35));
      }
    }

    // Dramatic pre-drop fakeout punctuation right where the rush cuts out!
    if (preDropSilence) {
      pushHit(cutStep, 'clap', 0.96, 0);
      pushHit(cutStep, 'snare', 0.92, 0.006);
      if (isHeavyBuild) {
        // Quick dramatic double-snare flam right before beat 4.0 launch into Drop Beat 1
        pushExact(3.5, 'snare', 0.68, -2);
        pushExact(3.75, 'tom', 0.86, 0);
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
  // Mid-drop 2-beat pocket break on bar 7 (right before bar 8 crash lift!)
  const isMidDropBreak = isDrop && isPhraseEnd && !isLastBar;
  const allowBeat34Kick = !isMidDropBreak && !(isDrop && isLastBar);

  // Shimmering stereo crash cymbal at every major 8-bar Drop entrance!
  if (isDrop && (ctx.barInSection === 0 || ctx.barInSection % 8 === 0)) {
    pushHit(0, 'crash', isDrop2 ? 0.95 : 0.86);
  }

  // ── 1. Genre-Specific Kick & Backbeat Architecture ─────────────────────────
  if (style.drumGroove === 'booty-808') {
    // Deep Miami / Detroit Booty Bass 808 Groove: trunk-rattling broken kicks, TR-808 cowbell,
    // crisp 808 snare/clap & supersonic 32nd/triplet pitch-drop hi-hat rolls!
    pushHit(0, 'kick', velJitter(1.0, 0.03));
    if (isDrop) pushHit(0, 'subKick', 0.82);
    if (!secondHalfOutro) {
      pushHit(6, 'kick', velJitter(0.92, 0.05));
      if (allowBeat34Kick) {
        pushHit(10, 'kick', velJitter(0.96, 0.04));
        if (isDrop) pushHit(10, 'subKick', 0.72);
        if ((ctx.bar % 2 === 1 || isDrop2) && !isIntro) {
          pushHit(14, 'kick', velJitter(0.84, 0.06));
        }
      }
    }

    if (!isIntro || ctx.barInSection >= 4) {
      // Crisp TR-808 backbeat snare + clap stack on beats 2 & 4 + ghost pocket taps
      pushHit(4, 'snare', velJitter(0.92), 0.004);
      pushHit(4, 'clap', velJitter(0.84), 0.008);
      if (!isMidDropBreak) {
        pushHit(12, 'snare', velJitter(0.96), 0.004);
        pushHit(12, 'clap', velJitter(0.88), 0.009);
      }
      if (isDrop) {
        pushHit(7, 'ghostSnare', velJitter(0.36), 0.006);
        if (allowBeat34Kick) pushHit(15, 'ghostSnare', velJitter(0.42), 0.005);
      }
    }

    // Iconic TR-808 Miami/Detroit Cowbell syncopation!
    if ((ctx.section === 'groove' || isDrop) && !isMidDropBreak) {
      const cowSteps = isDrop2 || secondHalfDrop ? [0, 3, 6, 8, 10, 14] : [0, 3, 6, 10, 14];
      for (const s of cowSteps) {
        const accent = s === 0 || s === 6 || s === 10 ? 0.82 : 0.54;
        pushHit(s, 'cowbell', velJitter(accent, 0.10), 0.002);
      }
    }

    // High-dynamics sizzling 808 hi-hats with dramatic velocity accents + 32nd & triplet pitch drops!
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
      // Sculpt wide contrast between accented offbeats and delicate ghost 16ths
      const dynVel = s % 4 === 2 ? 0.74 : s % 4 === 0 ? 0.42 : s % 4 === 3 ? 0.24 : 0.34;
      pushHit(s, 'hatC', velJitter(dynVel, 0.08), -0.003);
    }
    if (!isIntro || ctx.barInSection >= 4) {
      for (const s of [2, 10, 14]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'hatO', velJitter(isDrop ? 0.66 : 0.48), -0.002);
      }
    }
    // Signature rapid 32nd-note pitch-dropping 808 hat rolls & 16th-triplet bursts!
    if (isDrop && !isMidDropBreak) {
      if (ctx.bar % 2 === 1) {
        // 32nd-note downward pitch-step roll into beat 4!
        const rollSemis = [0, -2, -4, -6];
        for (let k = 0; k < 4; k++) {
          pushExact(2.75 + k * 0.125, 'hatC', 0.48 + k * 0.10, rollSemis[k]);
        }
      }
      if (isHalfPhraseEnd || secondHalfDrop) {
        // Crisp 16th-triplet stutter burst on beat 2.5!
        for (let k = 0; k < 3; k++) {
          pushExact(1.5 + k * (1 / 6), 'hatC', 0.56 + k * 0.08, -k * 2);
        }
      }
      if (isDrop2) {
        for (let s = 0; s < 16; s++) {
          if (motif.euclidPerc[s] && s % 4 !== 0) pushHit(s, 'rim', velJitter(0.46), 0.004);
        }
      }
    }
  } else if (style.drumGroove === 'dubstep-heavy') {
    // Heavy Festival / Brixton Dubstep Groove: nuclear half-time beat-3 snare, sub-punch kick,
    // aggressive metallic hats, 32nd trap/dubstep ratchets & call-and-response dynamics!
    pushHit(0, 'kick', velJitter(1.0, 0.02));
    if (isDrop) pushHit(0, 'subKick', 0.78);
    if (!secondHalfOutro && allowBeat34Kick) {
      pushHit(10, 'kick', velJitter(0.92, 0.04));
      if (isDrop && ctx.bar % 2 === 1) pushHit(6, 'kick', velJitter(0.80, 0.05));
      if (isDrop2 && ctx.bar % 4 === 2) pushHit(14, 'kick', velJitter(0.86, 0.05));
    }

    // MASSIVE Beat-3 Nuclear Snare + Wide Room Clap stack (step 8)
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(8, 'snare', velJitter(1.0, 0.02), 0.003);
      pushHit(8, 'clap', velJitter(0.94, 0.03), 0.008);
      // Syncopated ghost snares for heavy rolling swing
      if (isDrop && !isMidDropBreak) {
        pushHit(5, 'ghostSnare', velJitter(0.32), 0.005);
        pushHit(15, 'ghostSnare', velJitter(0.46), 0.004);
        if (ctx.bar % 4 === 3) pushHit(14, 'snare', velJitter(0.68), 0.003);
      }
    }

    // Crisp offbeat metallic hats + pulsing open hats + Drop 2 crash-ride shimmer
    for (let s = 0; s < 16; s += 2) {
      if (isIntro && ctx.barInSection < 4 && s % 4 !== 2) continue;
      const dyn = s % 4 === 2 ? 0.70 : 0.34;
      pushHit(s, 'hatC', velJitter(dyn, 0.08), -0.002);
    }
    if (isDrop && !isMidDropBreak) {
      for (const s of [2, 6, 10, 14]) {
        pushHit(s, 'hatO', velJitter(s === 6 || s === 14 ? 0.64 : 0.44), -0.002);
      }
      // Industrial metallic perc accents locked to Euclidean mask
      for (const s of [3, 11]) {
        if (motif.euclidPerc[s]) pushHit(s, 'perc', velJitter(0.50), 0.003);
      }
      // 32nd-note dubstep hat ratchets with pitch dive on alternating bars!
      if (ctx.bar % 2 === 1) {
        for (let k = 0; k < 4; k++) {
          pushExact(1.5 + k * 0.125, 'hatC', 0.46 + k * 0.11, -k * 2);
        }
      }
      if (isHalfPhraseEnd) {
        for (let k = 0; k < 4; k++) {
          pushExact(3.5 + k * 0.125, 'hatC', 0.52 + k * 0.10, -k * 2);
        }
      }
      if (isDrop2 || secondHalfDrop) {
        // Relentless metallic ride pulse lifting the second half / Drop 2!
        for (const s of [0, 4, 8, 12]) pushHit(s, 'ride', velJitter(s === 8 ? 0.72 : 0.54));
      }
    }
  } else if (style.drumGroove === 'dnb-roller') {
    // Classic 174 BPM Liquid / Amen two-step roller: kick on 0 and 10, cracking snare on 4 and 12
    pushHit(0, 'kick', velJitter(0.96));
    if (!secondHalfOutro && allowBeat34Kick) pushHit(10, 'kick', velJitter(0.88));
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(4, 'snare', velJitter(0.92), 0.004);
      if (!isMidDropBreak) pushHit(12, 'snare', velJitter(0.95), 0.004);
      // Signature DnB ghost snares tucked into the shuffle!
      pushHit(7, 'ghostSnare', velJitter(0.40), 0.006);
      pushHit(9, 'ghostSnare', velJitter(0.32), 0.004);
      if (!isMidDropBreak) pushHit(15, 'ghostSnare', velJitter(0.44), 0.005);
    }
    // Silky continuous 16th hats with sculpted dynamics + shaker glide
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
      const accent = s % 4 === 2 ? 0.68 : s % 2 === 0 ? 0.42 : 0.22;
      pushHit(s, 'hatC', velJitter(accent), -0.004);
      if (isDrop) pushHit(s, 'shaker', velJitter(s % 2 === 0 ? 0.38 : 0.18), 0.002);
    }
    if (isDrop2 || secondHalfDrop) {
      for (const s of [0, 2, 4, 6, 8, 10, 12, 14]) pushHit(s, 'ride', velJitter(s % 4 === 0 ? 0.58 : 0.34));
    }
  } else if (style.drumGroove === 'halftime-trap') {
    // Future Bass / Melodic Bass half-time (142-156 BPM): booming kick + huge snare/clap on beat 3 (step 8)
    pushHit(0, 'kick', velJitter(0.98));
    if (isDrop) pushHit(0, 'subKick', 0.85);
    if (!secondHalfOutro && allowBeat34Kick) {
      pushHit(10, 'kick', velJitter(0.86));
      if (ctx.bar % 2 === 1 && isDrop) pushHit(6, 'kick', velJitter(0.76));
    }
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(8, 'snare', velJitter(0.96), 0.005);
      pushHit(8, 'clap', velJitter(0.88), 0.009);
    }
    // Crisp trap/future-bass hat subdivisions with 32nd pitch-drop ratchets!
    for (let s = 0; s < 16; s += 2) {
      pushHit(s, 'hatC', velJitter(s % 4 === 0 ? 0.60 : 0.32), -0.003);
    }
    if (isDrop && !isMidDropBreak) {
      pushHit(6, 'hatO', velJitter(0.58));
      pushHit(14, 'hatO', velJitter(0.64));
      if (isHalfPhraseEnd) {
        for (let k = 0; k < 4; k++) {
          pushExact(3.25 + k * 0.125, 'hatC', 0.44 + k * 0.12, -k * 2);
        }
      }
      if (secondHalfDrop || isDrop2) {
        for (const s of [0, 4, 8, 12]) pushHit(s, 'ride', velJitter(0.48));
      }
    }
  } else if (style.drumGroove === 'ukg-2step') {
    // Authentic South London 2-step skippy kick (0 and 10, optional 14) + heavy swung rim/hats
    pushHit(0, 'kick', velJitter(0.96));
    if (!secondHalfOutro && allowBeat34Kick) {
      pushHit(10, 'kick', velJitter(0.86));
      if (ctx.bar % 2 === 1 && isDrop) pushHit(14, 'kick', velJitter(0.72));
    }
    if (!isIntro || ctx.barInSection >= 4) {
      pushHit(4, 'snare', velJitter(0.84), 0.006);
      if (!isMidDropBreak) pushHit(12, 'snare', velJitter(0.88), 0.006);
      pushHit(4, 'clap', velJitter(0.68), 0.010);
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(0.74), 0.010);
      pushHit(7, 'rim', velJitter(0.56), 0.004);
      pushHit(15, 'ghostSnare', velJitter(0.38), 0.006);
    }
    for (let s = 0; s < 16; s++) {
      if (s === 0 || s === 4 || s === 8 || s === 12) continue;
      if (s % 2 === 1 || s % 4 === 2) {
        pushHit(s, 'hatC', velJitter(s % 4 === 2 ? 0.68 : 0.30), -0.002);
      }
    }
    if (isDrop) {
      for (const s of [2, 10]) pushHit(s, 'hatO', velJitter(0.54));
      for (let s = 0; s < 16; s++) if (motif.euclidPerc[s]) pushHit(s, 'shaker', velJitter(0.42));
    }
  } else if (style.drumGroove === 'amapiano-log') {
    // Amapiano / Afro House: warm 4-on-floor, continuous swung shaker engine, late rim/clap & log toms
    for (const s of allowBeat34Kick ? [0, 4, 8, 12] : [0, 4]) {
      pushHit(s, 'kick', velJitter(s === 0 ? 0.94 : 0.86));
    }
    if (!isIntro || ctx.barInSection >= 4) {
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(0.78), 0.008);
      if (isDrop) pushHit(4, 'rim', velJitter(0.64), 0.005);
      pushHit(6, 'rim', velJitter(0.46), 0.004);
      pushHit(14, 'rim', velJitter(0.52), 0.004);
    }
    for (let s = 0; s < 16; s++) {
      const shVel = s % 4 === 2 ? 0.66 : s % 4 === 3 ? 0.48 : s % 4 === 1 ? 0.30 : 0.20;
      pushHit(s, 'shaker', velJitter(shVel), 0.002);
    }
    for (let s = 0; s < 16; s++) {
      if (motif.euclidPerc[s] && s % 4 !== 0) pushHit(s, 'perc', velJitter(0.48));
    }
    if (isDrop && ctx.bar % 2 === 1) {
      pushHit(11, 'tom', velJitter(0.74), 0, 0);
      pushHit(14, 'tom', velJitter(0.82), 0, -5);
    }
  } else {
    // Four-on-the-floor (House, Tech House, Melodic Techno, Peak Techno, Trance, VYRA)
    const isTechno = style.drumGroove === 'techno-drive';
    for (const s of allowBeat34Kick ? [0, 4, 8, 12] : [0, 4]) {
      pushHit(s, 'kick', velJitter(s === 0 ? 0.98 : 0.94));
    }
    if (!isIntro && !secondHalfOutro) {
      pushHit(4, 'clap', velJitter(isDrop ? 0.88 : 0.72), 0.006);
      if (!isMidDropBreak) pushHit(12, 'clap', velJitter(isDrop ? 0.92 : 0.76), 0.006);
    }
    if (isDrop) {
      pushHit(4, 'snare', velJitter(isTechno ? 0.54 : 0.64), 0.003);
      if (!isMidDropBreak) pushHit(12, 'snare', velJitter(isTechno ? 0.58 : 0.68), 0.003);
    }
    // Hats: wide-dynamics 16ths with crisp offbeat push + 909 open hats
    for (let s = 0; s < 16; s++) {
      if (isIntro && ctx.barInSection < 4 && s % 2 === 1) continue;
      const baseVel = s % 4 === 2 ? 0.70 : s % 4 === 0 ? 0.24 : s % 4 === 3 ? 0.42 : 0.28;
      pushHit(s, 'hatC', velJitter(baseVel), -0.004);
    }
    if (ctx.section === 'groove' || isDrop || (isOutro && !secondHalfOutro)) {
      for (const s of [2, 6, 10, 14]) {
        if (s >= 10 && isMidDropBreak) continue;
        pushHit(s, 'hatO', velJitter(isDrop ? 0.66 : 0.48), -0.002);
      }
    }
    if (isDrop) {
      for (let s = 0; s < 16; s++) {
        if (s % 4 === 1 || s % 4 === 3) pushHit(s, 'shaker', velJitter(secondHalfDrop ? 0.44 : 0.30), 0.002);
        if (motif.euclidPerc[s] && s % 4 !== 0) {
          pushHit(s, isTechno ? 'perc' : 'rim', velJitter(secondHalfDrop ? 0.52 : 0.40), 0.004);
        }
      }
      // Subtle 32nd-note hat sparkle turnaround every 4 bars
      if (isHalfPhraseEnd && !isMidDropBreak) {
        pushExact(3.625, 'hatC', 0.52, -1);
        pushExact(3.75, 'hatC', 0.62, -2);
        pushExact(3.875, 'hatC', 0.70, 0);
      }
    }
    if (isDrop2 || secondHalfDrop) {
      // Shimmering 909 ride lift on Drop second half & Drop 2!
      for (const s of [2, 6, 10, 14]) pushHit(s, 'ride', velJitter(isDrop2 ? 0.58 : 0.42));
    }
  }

  // ── 2. Producer Mid-Drop Pocket Breaks & Phrase-End Drum Fills (every 8 bars!) ──
  if ((ctx.section === 'groove' || isDrop) && (isPhraseEnd || (isDrop && isLastBar))) {
    if (style.drumGroove === 'dubstep-heavy') {
      // Heavy half-time snare + descending tom smash slamming straight back into the bar-8 crash!
      pushHit(10, 'snare', 0.78, 0);
      pushHit(12, 'tom', 0.84, 0, 4);
      pushHit(13, 'tom', 0.88, 0, 0);
      pushHit(14, 'snare', 0.94, 0);
      pushExact(3.75, 'snare', 0.98, 2);
      pushExact(3.875, 'clap', 0.92);
    } else if (style.drumGroove === 'booty-808') {
      // Miami 808 snare flam + cowbell + descending tom + 32nd hat roll!
      pushHit(9, 'cowbell', 0.86);
      pushHit(11, 'tom', 0.82, 0, 5);
      pushHit(12, 'tom', 0.86, 0, 2);
      pushHit(13, 'tom', 0.90, 0, -2);
      pushHit(14, 'snare', 0.92);
      pushExact(3.75, 'clap', 0.95);
      pushExact(3.875, 'snare', 0.96);
    } else if (style.drumGroove === 'dnb-roller') {
      for (const s of [10, 11, 13, 14, 15]) pushHit(s, 'snare', 0.58 + (s - 10) * 0.08);
      pushExact(3.875, 'snare', 0.92);
    } else if (style.drumGroove === 'techno-drive') {
      pushHit(10, 'tom', 0.74, 0, 7);
      pushHit(11, 'tom', 0.78, 0, 5);
      pushHit(13, 'tom', 0.84, 0, 2);
      pushHit(14, 'tom', 0.88, 0, 0);
      pushHit(15, 'clap', 0.94, 0);
    } else {
      pushHit(10, 'tom', 0.72, 0, 4);
      pushHit(12, 'snare', 0.76);
      for (const s of [13, 14, 15]) pushHit(s, 'clap', 0.68 + (s - 13) * 0.12);
      pushHit(14, 'snare', 0.78);
      pushHit(15, 'tom', 0.84, 0, -2);
    }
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
  const sw = style.swing;
  const isDrop = ctx.section === 'drop';
  const isDrop2 = isDrop && ctx.dropNumber >= 2;
  const isLastBar = ctx.barInSection === ctx.sectionBars - 1;
  const isPhraseEnd = (ctx.barInSection + 1) % 8 === 0;
  // Mid-drop 2-beat pocket break (bar 7): cut bass on beats 3-4 so the drum fill explodes back in!
  const isMidDropBreak = isDrop && isPhraseEnd && !isLastBar;

  // Outro second half & Build pre-drop breath cut bass clean
  if (ctx.section === 'outro' && ctx.barInSection >= Math.floor(ctx.sectionBars / 2)) return out;
  if (ctx.section === 'build' && isLastBar) return out; // Pre-drop breath!

  // Root placed cleanly in the club sub sweet spot: MIDI 33 (A1 = 55 Hz) .. 44 (G#2 = 103.8 Hz)
  const root = placePcInRange(ctx.chord.bassPc, 33, 44);
  const fifth = root + 7 <= 49 ? root + 7 : root - 5;
  const minor3 = snapToScale(root + 3, ctx.keyPc, style.scales[0]);
  const phrygianB2 = root + 1;
  const oct = root + 12;
  const nextRoot = placePcInRange(ctx.nextChord.bassPc, 33, 44);
  const approach = snapToScale(nextRoot > root ? nextRoot - 1 : nextRoot + 1, ctx.keyPc, style.scales[0]);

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
        out.push({ beat: t + swungStepBeat(14, sw), seat: 'bass', midi: oct, vel: clampVel(introVel * 0.96), len: 0.42, slide: true });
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
    });
  };

  // Breakdown / Unique: deep warm sustained foundation roots
  if (ctx.section === 'breakdown' || ctx.section === 'unique') {
    push(0, root, 3.85, 0.72, false, false, style.bassPattern === 'wobble-dubstep' ? 2.0 : undefined);
    return out;
  }

  // Build: rising staccato pulse or accelerating wobble tease before cutting dead on final bar!
  if (ctx.section === 'build') {
    const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
    if (style.bassPattern === 'wobble-dubstep') {
      const rate = frac < 0.45 ? 1.0 : frac < 0.72 ? 0.5 : 0.25;
      push(0, root, 1.85, 0.70 + frac * 0.22, false, frac > 0.5, rate);
      push(8, frac > 0.6 ? oct : root, 1.85, 0.76 + frac * 0.20, false, true, rate);
      return out;
    }
    const stepInc = frac >= 0.5 ? 2 : 4;
    for (let s = 0; s < 16; s += stepInc) {
      push(s, s >= 12 && ctx.barInSection === ctx.sectionBars - 2 ? oct : root, stepInc * 0.2, 0.65 + frac * 0.26);
    }
    return out;
  }

  switch (style.bassPattern) {
    case 'booty-808': {
      // Trunk-rattling Detroit / Miami Booty Bass 808: deep sustained sub booms locked to broken
      // 808 kicks + dramatic octave-up glide slides & Phrygian b2 bounce turnarounds!
      const barIn4 = ctx.bar % 4;
      push(0, root, 1.38, 0.98, false, true);
      push(6, root, 0.90, 0.92);
      push(10, barIn4 === 2 && isDrop ? phrygianB2 : root, 0.92, 0.96, false, true);
      if (isDrop) {
        if (barIn4 === 1) {
          push(14, oct, 0.48, 0.90, true, true);
        } else if (barIn4 === 2) {
          push(14, fifth, 0.44, 0.88, true);
        } else if (barIn4 === 3) {
          // Classic Miami/Atlanta double-octave 808 glide turnaround!
          push(12, oct, 0.42, 0.92, true, true);
          push(14, approach, 0.46, 0.94, true, true);
        } else if (isDrop2) {
          push(14, oct, 0.42, 0.88, true);
        }
      }
      break;
    }
    case 'wobble-dubstep': {
      // Heavy Brixton / Festival Dubstep Wobble + Formant Growl + Rhythmic Ghost-Gate Chop!
      // Cycles 1/2-note slow growl (2.0), 1/4 heavy wub (1.0), 1/8 classic wobble (0.5),
      // filthy 1/8T triplets (1/3), supersonic 1/16 razor bursts (0.25), vocal vowel morphs (0..1),
      // and hard 1/16 / 1/8T Ghost-Gate rhythmic chops on response bars & Drop 2 switch-ups!
      const barIn4 = ctx.bar % 4;
      const secondHalf = isDrop && ctx.barInSection >= 8;
      if (!isDrop) {
        // Groove tease: clean sub weight with restrained 1/4 & 1/8 talking wubs
        push(0, root, 1.85, 0.86, false, false, 1.0, undefined, 0.25);
        push(8, root, 1.40, 0.82, false, false, 0.5, undefined, 0.62);
        break;
      }
      if (barIn4 === 0) {
        // Bar 1 (Call): heavy foundational talking wub -> 1/8 smash -> filthy 1/8T triplet Phrygian bite
        push(0, root, 1.92, 0.98, false, true, isDrop2 ? 0.5 : 1.0, isDrop2 ? 0.25 : undefined, 0.18);
        push(8, root, 0.96, 0.94, false, true, 0.5, undefined, 0.72);
        push(12, phrygianB2, 0.96, 0.96, true, true, 1 / 3, 1 / 3, 0.90);
      } else if (barIn4 === 1) {
        // Bar 2 (Gated Response + Flute pocket!): Ghost-Gate chopped wubs on beats 1–3, open at 3.5 for Flute!
        push(0, root, 1.45, 0.96, false, true, secondHalf || isDrop2 ? 1 / 3 : 0.5, 0.25, 0.48);
        push(6, fifth, 0.48, 0.94, false, true, 0.25, 0.125, 0.86);
        push(8, root, 0.92, 0.94, false, true, 1 / 3, secondHalf ? 0.25 : undefined, 0.30);
        // Beat 3.5..4.0 intentionally open in Drop 1 so LYRA Silver Alto Flute answers cleanly!
        if (isDrop2) push(14, oct, 0.48, 0.96, true, true, 0.25, 0.125, 0.95);
      } else if (barIn4 === 2) {
        // Bar 3 (Colossus Formant Growl + Gated Octave Screech): massive talking mouth sweep -> chopped octave!
        push(0, root, 1.92, 1.0, false, true, 2.0, undefined, 0.12);
        push(8, oct, 0.96, 0.98, false, true, isDrop2 ? 0.25 : 0.5, 0.25, 0.88);
        push(12, minor3, 0.96, 0.94, true, true, 1 / 3, undefined, 0.55);
      } else {
        // Bar 4 (Turnaround Fury): escalating 1/8 -> 1/8T -> gated 1/16 razor wobble machine gun!
        push(0, root, 0.96, 0.96, false, true, 0.5, undefined, 0.28);
        push(4, minor3, 0.96, 0.94, false, true, 1 / 3, 1 / 3, 0.65);
        push(8, oct, 0.96, 1.0, false, true, isDrop2 ? 1 / 6 : 0.25, 0.25, 0.94);
        push(12, approach, 0.92, 0.96, true, true, 0.5, 0.125, 0.42);
      }
      break;
    }
    case 'rolling-16': {
      // Afterlife / Melodic Techno / VYRA: surgical K-B-B-B 16th rolling bass (clear beat 0 for kick!)
      for (let q = 0; q < 4; q++) {
        const base = q * 4;
        push(base + 1, root, 0.20, 0.76);
        push(base + 2, isDrop2 && q % 2 === 1 ? oct : root, 0.22, 0.90, false, true);
        push(base + 3, q === 3 && (ctx.bar % 4 === 3) ? approach : root, 0.20, 0.80);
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
      const minor3 = snapToScale(root + 3, ctx.keyPc, style.scales[0]);
      for (let s = 0; s < 16; s++) {
        if (s % 4 === 0 && !isDrop) continue; // leave kick pocket open in groove
        if (s % 4 === 0 && r() < 0.55) continue;
        const acc = motif.acidAccent[s];
        const sld = motif.acidSlide[s];
        let note = root;
        if (acc && s % 8 === 6) note = oct;
        else if (s === 14 || s === 15) note = ctx.bar % 2 === 1 ? phrygianFlat2 : minor3;
        else if (acc && r() < 0.35) note = fifth;
        push(s, note, sld ? 0.32 : 0.19, acc ? 0.96 : 0.74, sld, acc);
      }
      break;
    }
    case 'reese-glide': {
      // Liquid DnB: long warm gliding Reese/sub notes with breathing space and bar-4 chromatic lift
      push(0, root, 2.4, 0.92, false, true);
      push(10, ctx.bar % 2 === 1 ? fifth : root, 1.35, 0.84, true);
      if (ctx.bar % 4 === 3 && isDrop) {
        push(14, approach, 0.48, 0.80, true);
      }
      break;
    }
    case 'sub-halftime': {
      // Future Bass 808: locked to half-time kick hits with sustained boom & octave slide turnaround
      push(0, root, 1.85, 0.96, false, true);
      push(10, root, 1.25, 0.90);
      if (isDrop && ctx.bar % 2 === 1) {
        push(6, fifth, 0.45, 0.78);
        push(14, oct, 0.45, 0.82, true);
      }
      break;
    }
    case 'ukg-skip': {
      // UK Garage 2-step organ/reese bounce: syncopated skips on 0, 3, 6, 10, 14
      push(0, root, 0.45, 0.94, false, true);
      push(3, root, 0.42, 0.82);
      push(6, fifth, 0.38, 0.84);
      push(10, root, 0.52, 0.90);
      if (isDrop) push(14, ctx.bar % 2 === 1 ? oct : approach, 0.38, 0.80);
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
    case 'house-bounce':
    default: {
      // Classic Deep / Tech House syncopated rolling pocket with bar-end octave walkups
      push(0, root, 0.40, 0.84);
      push(3, root, 0.36, 0.82);
      push(6, root, 0.44, 0.90, false, true);
      push(10, ctx.bar % 2 === 1 ? fifth : root, 0.44, 0.86);
      if (isDrop) {
        push(14, ctx.bar % 4 === 3 ? approach : oct, 0.34, 0.82);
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
  const sw = style.swing;
  const isDrop = ctx.section === 'drop';
  const isDrop2 = isDrop && ctx.dropNumber >= 2;
  const isIntro = ctx.section === 'intro';
  const isOutro = ctx.section === 'outro';
  const isBreakdown = ctx.section === 'breakdown';
  const isBuild = ctx.section === 'build';
  const isLastBar = ctx.barInSection === ctx.sectionBars - 1;

  const spread = style.harmonyStyle === 'supersaw-swell' || style.harmonyStyle === 'rhodes-wash';
  const voicing = voiceSmoothClubChord(ctx.chord, 62, prevVoicing, {
    voices: style.colour >= 2 ? 4 : 3,
    spread,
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
        // On the top inner voice during Breakdown / Drop 2 even bars, weave a human 4->3 or 9->8
        // suspension resolving smoothly halfway through the bar!
        if ((isBreakdown || isDrop2) && idx === padVoicing.length - 1 && ctx.bar % 2 === 0) {
          const suspMidi = snapToScale(p + 2, ctx.keyPc, style.scales[0]);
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
        const midi = Math.min(93, snapToScale(fluteBase + offset + liftOct, ctx.keyPc, style.scales[0]));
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
        const midi = Math.min(93, snapToScale(fluteRoot + deg, ctx.keyPc, style.scales[0]));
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

  // Groove / Drop / First-half Outro: genre-authentic harmonic comping
  const velBase = isDrop ? 0.78 : isIntro ? 0.44 : 0.62;

  switch (style.harmonyStyle) {
    case 'flute-counter': {
      // Dubstep Haunting Flute Call-and-Response: leaves Bars 0 & 2 clean for the Colossus Wobble
      // & Razor Stabs, then swoops into Bars 1 & 3 response pockets with a key-anchored singing motif!
      const barIn4 = ctx.bar % 4;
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
        // Response pocket (beats 3–4): Flute answers the Wobble cleanly!
        addFlute(10, 4, 0.45, 0.94);
        addFlute(12, 5, 0.35, 0.90);
        addFlute(14, 4, 0.55, 0.96);
      } else if (barIn4 === 2 && isDrop2) {
        // Soaring emotional octave hold floating above Drop 2's half-note growl
        addFlute(0, 7, 1.50, 0.84);
      } else if (barIn4 === 3) {
        // Memorable singing turnaround back into Bar 1!
        addFlute(8, 7, 0.48, 0.88);
        addFlute(10, 5, 0.45, 0.86);
        addFlute(12, 4, 0.45, 0.92);
        addFlute(14, 2, 0.52, 0.94);
      }
      break;
    }
    case 'razor-stabs': {
      // Detroit / Miami Booty Bass Razor Hoover Stabs: biting syncopated rave stabs slicing cleanly
      // between the trunk-rattling 808 sub hits!
      const secondHalf = isDrop && ctx.barInSection >= 8;
      const stabSteps = isDrop2 || secondHalf ? [0, 3, 6, 10, 13, 14] : [0, 3, 6, 11, 14];
      const powerChord = [voicing[0], voicing[0] + 7, voicing[1] ?? voicing[0] + 3];
      for (const s of stabSteps) {
        const acc = s === 0 || s === 6 || s === 14;
        for (const n of powerChord) {
          notes.push({
            beat: t + swungStepBeat(s, sw),
            seat: 'harmony',
            midi: isDrop2 && s === 14 ? Math.min(90, n + 12) : n,
            vel: clampVel(velBase * (acc ? 1.0 : 0.76)),
            len: acc ? 0.26 : 0.18,
            accent: acc,
          });
        }
      }
      break;
    }
    case 'deadmau-pluck': {
      // Progressive Deadmau5 / Melodic Techno: hypnotic 8th/16th chord-pluck groove (3+3+2 accents!)
      const pattern = [0, 3, 6, 8, 11, 14];
      for (const s of pattern) {
        const acc = s === 0 || s === 6 || s === 14;
        for (const n of voicing) {
          notes.push({
            beat: t + swungStepBeat(s, sw),
            seat: 'harmony',
            midi: n,
            vel: clampVel(velBase * (acc ? 1.0 : 0.76)),
            len: 0.24,
          });
        }
      }
      break;
    }
    case 'supersaw-swell': {
      // Trance / Future Bass / VYRA: massive sidechained supersaw chord walls + syncopated pump hits
      const hits = style.id === 'future-bass'
        ? [[0, 1.35], [6, 0.85], [10, 1.25]] // lush future-bass syncopated swells
        : [[0, 1.75], [8, 1.75]];            // massive anthem wall (sidechain does the pumping!)
      for (const [s, len] of hits) {
        for (const n of voicing) {
          notes.push({
            beat: t + s * 0.25,
            seat: 'harmony',
            midi: n,
            vel: clampVel(velBase * 0.94),
            len,
          });
        }
      }
      break;
    }
    case 'rhodes-wash':
    case 'amapiano-keys': {
      // Soulful House / Liquid DnB / Amapiano: warm extended 9th Rhodes with anticipatory bounce
      for (const n of voicing) {
        notes.push({ beat: t, seat: 'harmony', midi: n, vel: clampVel(velBase * 0.90), len: 1.75 });
        notes.push({ beat: t + swungStepBeat(7, sw), seat: 'harmony', midi: n, vel: clampVel(velBase * 0.68), len: 0.65 });
        if (isDrop) {
          notes.push({ beat: t + swungStepBeat(10, sw), seat: 'harmony', midi: n, vel: clampVel(velBase * 0.76), len: 1.15 });
        }
      }
      break;
    }
    case 'ukg-organ': {
      // Swung UKG 2-step staccato organ chords
      for (const s of [0, 3, 6, 11, 14]) {
        for (const n of voicing) {
          notes.push({
            beat: t + swungStepBeat(s, sw),
            seat: 'harmony',
            midi: n,
            vel: clampVel(velBase * (s === 0 || s === 6 ? 0.96 : 0.72)),
            len: 0.22,
          });
        }
      }
      break;
    }
    case 'acid-stabs': {
      // Warehouse Techno sparse stab punctuation on Euclidean steps
      for (let s = 0; s < 16; s++) {
        if (!motif.stabGrid[s]) continue;
        const stabNotes = voicing.slice(0, 3);
        for (const n of stabNotes) {
          notes.push({
            beat: t + s * 0.25,
            seat: 'harmony',
            midi: n,
            vel: clampVel(velBase * (s % 4 === 2 ? 0.95 : 0.74)),
            len: 0.18,
          });
        }
      }
      break;
    }
    case 'house-stabs':
    default: {
      // Classic House / Tech House syncopated Euclidean stabs
      for (let s = 0; s < 16; s++) {
        if (!motif.stabGrid[s]) continue;
        for (const n of voicing) {
          notes.push({
            beat: t + swungStepBeat(s, sw),
            seat: 'harmony',
            midi: n,
            vel: clampVel(velBase * (s === 0 || s === 6 ? 0.94 : 0.76)),
            len: 0.24,
          });
        }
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
  const sw = style.swing;
  const isDrop = ctx.section === 'drop';
  const isDrop2 = isDrop && ctx.dropNumber >= 2;
  const isGroove = ctx.section === 'groove';
  const isBreakdown = ctx.section === 'breakdown';
  const isBuild = ctx.section === 'build';
  const isLastBar = ctx.barInSection === ctx.sectionBars - 1;
  const isPhraseEnd = (ctx.barInSection + 1) % 8 === 0;
  const isMidDropBreak = isDrop && isPhraseEnd && !isLastBar;

  const keyAnchorMidi = placePcInRange(ctx.keyPc, style.leadStyle === 'acid-seq' ? 48 : 60, style.leadStyle === 'acid-seq' ? 59 : 71);
  const scaleId = ctx.scaleId || style.scales[0];
  const barIn4 = ctx.bar % 4;

  // Build hype tease: thread the song's OWN hook motif rising into the drop, cutting clean on pre-drop breath!
  if (isBuild) {
    if (!isLastBar) {
      const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
      if (style.leadStyle === 'razor-lead' || style.leadStyle === 'flute-lead') {
        const anchor = placePcInRange(ctx.keyPc, style.leadStyle === 'flute-lead' ? 72 : 66, 83);
        const steps = frac < 0.5 ? [0, 6, 12] : [0, 4, 8, 12];
        const degs = [0, 2, 4, 7];
        for (let i = 0; i < steps.length; i++) {
          const midi = Math.min(91, scaleDegreeToMidi(ctx.keyPc, scaleId, anchor, degs[i % degs.length]));
          out.push({
            beat: t + steps[i] * 0.25,
            seat: 'lead',
            midi,
            vel: clampVel(0.50 + frac * 0.38),
            len: style.leadStyle === 'flute-lead' ? 0.50 : 0.24,
            accent: style.leadStyle === 'razor-lead',
          });
        }
      } else {
        // Tease the song's real hook Bar 0/1 melody rising smoothly through the build filter sweep!
        const barHook = motif.hookBars[barIn4 % 2];
        for (const hn of barHook) {
          const midi = Math.max(50, Math.min(90, scaleDegreeToMidi(ctx.keyPc, scaleId, keyAnchorMidi, hn.degree)));
          out.push({
            beat: t + swungStepBeat(hn.step, sw),
            seat: 'lead',
            midi,
            vel: clampVel(hn.vel * (0.48 + frac * 0.40)),
            len: Math.max(0.18, hn.len * 0.85),
            ...(hn.slide ? { slide: true } : {}),
            ...(hn.accent ? { accent: true } : {}),
          });
        }
      }
    }
    return out;
  }

  // Outro & Unique leave space for DJ mixing and the personal soloist
  if (ctx.section === 'outro' || ctx.section === 'unique') {
    return out;
  }
  // Intro hook identity: 'atmospheric-pad' & 'perc-groove' echo the hook gently from Bar 2;
  // other intro archetypes tease it cleanly from Bar 4 so every track establishes its signature early!
  const isIntroTease = ctx.section === 'intro';
  const introStartBar =
    motif.introStyle === 'atmospheric-pad' || motif.introStyle === 'perc-groove' ? 2 : 4;
  if (isIntroTease && ctx.barInSection < introStartBar) return out;
  if (isGroove && ctx.barInSection < Math.floor(ctx.sectionBars / 2)) return out;

  // ── Expressive Haunting Flute Hook (Booty Bass / 808) ─────────────────────
  if (style.leadStyle === 'flute-lead') {
    const secondHalf = isDrop && ctx.barInSection >= 8;
    const fluteAnchor = placePcInRange(ctx.keyPc, 72, 83); // key-anchored singing C5..B5 (no chord-inversion jumping!)
    const velScale = isIntroTease ? 0.50 : isBreakdown ? 0.64 : isGroove ? 0.72 : isDrop2 ? 0.94 : 0.88;
    const octShift = isIntroTease ? -12 : isDrop2 && (barIn4 === 2 || barIn4 === 3) ? 12 : 0;

    // 4-bar hypnotic Miami/Atlanta dark flute song hook in scale degrees!
    const patterns: Array<Array<[number, number, number, boolean?]>> = [
      [[0, 0, 0.75, false], [3, 2, 0.50, true], [6, 4, 1.15, false], [11, 5, 0.22, false], [12, 4, 0.75, false]],
      [[0, 3, 0.65, true], [4, 2, 0.85, false], [10, 1, 0.55, false], [14, 0, 0.52, false]],
      [[0, 4, 0.70, true], [3, 5, 0.55, false], [6, 7, 1.10, true], [12, 5, 0.45, false], [14, 4, 0.48, false]],
      [[0, 4, 0.60, false], [4, 3, 0.45, false], [6, 2, 0.75, true], [10, 0, 1.15, false]],
    ];

    const phrase = patterns[barIn4];
    for (const [step, deg, len, grace] of phrase) {
      if (isMidDropBreak && step >= 8) continue;
      const targetMidi = Math.max(60, Math.min(93, scaleDegreeToMidi(ctx.keyPc, scaleId, fluteAnchor, deg) + octShift));
      if (grace && (isDrop || isBreakdown) && step >= 1) {
        const graceMidi = Math.max(60, Math.min(93, scaleDegreeToMidi(ctx.keyPc, scaleId, fluteAnchor, Math.max(0, deg - 1)) + octShift));
        out.push({
          beat: t + swungStepBeat(step, sw) - 0.12,
          seat: 'lead',
          midi: graceMidi,
          vel: clampVel(0.54 * velScale),
          len: 0.11,
        });
      }
      out.push({
        beat: t + swungStepBeat(step, sw),
        seat: 'lead',
        midi: targetMidi,
        vel: clampVel((step === 0 || step === 6 ? 0.94 : 0.78) * velScale),
        len: isMidDropBreak ? Math.min(len, Math.max(0.2, 2.0 - step * 0.25)) : len,
      });
    }
    if ((isDrop2 || secondHalf) && barIn4 === 3 && !isMidDropBreak) {
      for (let k = 0; k < 3; k++) {
        const flutterMidi = Math.min(94, scaleDegreeToMidi(ctx.keyPc, scaleId, fluteAnchor, 4 + k));
        out.push({ beat: t + 3.25 + k * 0.22, seat: 'lead', midi: flutterMidi, vel: 0.70 + k * 0.05, len: 0.18 });
      }
    }
    return out;
  }

  // ── Razor-Sharp Call-and-Response Synth Lead (Dubstep / Wobble) ───────────
  // Clean DJ spotlight discipline: Razor stabs punctuate Bars 0 & 2 cleanly while Silver Flute
  // answers in Bars 1 & 3 — NEVER piling dense arps on top of wobble + flute!
  if (style.leadStyle === 'razor-lead') {
    if (isIntroTease || isBreakdown) return out; // let atmospheric pad & haunting flute breathe!
    const anchor = placePcInRange(ctx.keyPc, 64, 75);
    const velScale = isGroove ? 0.62 : isDrop2 ? 0.92 : 0.84;

    // Sparse, punchy call punctuation trading the floor cleanly with Talking Wobble & Silver Flute
    const slashes: Array<Array<[number, number, number, boolean]>> = [
      [[4, 4, 0.28, false], [6, 5, 0.24, true], [14, 7, 0.42, true]],       // Bar 0: razor stab accents
      [[4, 7, 0.26, false]],                                                 // Bar 1: leaves beats 2.5-4.0 wide open for Flute!
      [[4, 7, 0.30, false], [6, 5, 0.24, false], [14, 7, 0.44, true]],      // Bar 2: octave call response
      [[0, 7, 0.28, false], [4, 5, 0.26, false]],                            // Bar 3: leaves turnaround open for Flute!
    ];

    for (const [step, deg, len, slide] of slashes[barIn4]) {
      if (isMidDropBreak && step >= 8) continue;
      const midi = Math.max(60, Math.min(90, scaleDegreeToMidi(ctx.keyPc, scaleId, anchor, deg) + (isDrop2 ? 12 : 0)));
      out.push({
        beat: t + step * 0.25,
        seat: 'lead',
        midi,
        vel: clampVel(0.90 * velScale),
        len,
        accent: true,
        ...(slide ? { slide: true } : {}),
      });
    }
    return out;
  }

  // ── Cohesive Key-Anchored 4-Bar Song Hook + Expressive Octave Drops & Rises! ──
  // Uses `motif.hookBars[barIn4]` + `motif.octaveJourney` so the track moves emotionally across
  // registers: intimate -12st octave drops for deep hypnotic pockets & exhilarating +12st rises!
  const barHook = motif.hookBars[barIn4] ?? motif.hookBars[0];
  const phraseDyn = barIn4 === 2 ? 1.05 : barIn4 === 3 ? 0.94 : barIn4 === 1 ? 0.97 : 1.0;

  let octaveShift = 0;
  if (style.leadStyle !== 'acid-seq') {
    if (isIntroTease) {
      // Intros start warmly either in main register or an intimate octave down!
      octaveShift = motif.introStyle === 'atmospheric-pad' ? 0 : -12;
    } else if (isGroove) {
      octaveShift = -12; // Deep warm chest-register groove lock before the drop lifts!
    } else if (isBreakdown) {
      octaveShift = ctx.barInSection >= Math.floor(ctx.sectionBars / 2) ? 0 : -12;
    } else if (isDrop && !isDrop2) {
      if (motif.octaveJourney === 'rise-mid-drop') {
        octaveShift = ctx.barInSection >= 8 ? 12 : 0; // Bar-8 euphoric +1 octave rise!
      } else if (motif.octaveJourney === 'drop-then-soar') {
        octaveShift = ctx.barInSection < 4 ? -12 : ctx.barInSection >= 12 ? 12 : 0; // Deep drop -> soar!
      } else {
        octaveShift = ctx.barInSection >= 12 ? -12 : 0; // Bar-12 intimate groove octave drop into Break!
      }
    } else if (isDrop2) {
      // Drop 2 climaxes high (+12st), with a cool Bar 12–15 octave drop before final hands-up lift!
      octaveShift = ctx.barInSection >= 12 && ctx.barInSection < 16 ? 0 : 12;
    }
  } else if (isDrop2 && ctx.barInSection >= 8) {
    octaveShift = 12; // Acid 303 screams +1 octave on Drop 2 peak!
  }

  const velScale =
    (isIntroTease ? 0.48 : isBreakdown ? 0.64 : isGroove ? 0.74 : isDrop2 ? 0.94 : 0.88) * phraseDyn;

  for (const hn of barHook) {
    if (isMidDropBreak && hn.step >= 8) continue;
    // Early intro bars whisper only the iconic opening Call notes
    if (isIntroTease && ctx.barInSection < 4 && hn.step >= 8) continue;

    let midi = scaleDegreeToMidi(ctx.keyPc, scaleId, keyAnchorMidi, hn.degree) + octaveShift;
    while (midi > 89 && style.leadStyle !== 'acid-seq') midi -= 12;
    while (midi < 48 && style.leadStyle !== 'acid-seq') midi += 12;
    const clampedMidi = Math.max(46, Math.min(90, midi));

    out.push({
      beat: t + swungStepBeat(hn.step, sw),
      seat: 'lead',
      midi: clampedMidi,
      vel: clampVel(hn.vel * velScale),
      len: isMidDropBreak ? Math.min(hn.len, Math.max(0.18, 2.0 - hn.step * 0.25)) : hn.len,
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

  if (section === 'intro') {
    // Cinematic evolving intro: filter blooms open, spacious hall tightens into the groove, stereo widens!
    pushAuto(b0, 'harmony', 'cutoff', 0.24);
    pushAuto(b0 + lenBeats * 0.5, 'harmony', 'cutoff', 0.52);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.74);
    pushAuto(b0, 'lead', 'cutoff', 0.34);
    pushAuto(b0 + lenBeats, 'lead', 'cutoff', 0.72);
    pushAuto(b0, 'bass', 'cutoff', 0.32);
    pushAuto(b0 + lenBeats, 'bass', 'cutoff', 0.66);
    pushAuto(b0, 'master', 'masterHp', 0.20);
    pushAuto(b0 + lenBeats * 0.5, 'master', 'masterHp', 0.0);
    pushAuto(b0, 'master', 'verbSend', 0.86);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.42);
    pushAuto(b0, 'master', 'delaySend', 0.68);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.36);
    pushAuto(b0, 'master', 'width', 0.52);
    pushAuto(b0 + lenBeats, 'master', 'width', 0.76);
  } else if (section === 'groove') {
    // Dancefloor 4-bar breathing filter & FX movement (NEVER static flat intensity!)
    pushAuto(b0, 'harmony', 'cutoff', 0.54);
    pushAuto(b0 + lenBeats * 0.5, 'harmony', 'cutoff', 0.76);
    pushAuto(b0 + lenBeats * 0.75, 'harmony', 'cutoff', 0.62);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.82);
    pushAuto(b0, 'bass', 'cutoff', 0.54);
    pushAuto(b0 + lenBeats, 'bass', 'cutoff', 0.74);
    pushAuto(b0, 'master', 'verbSend', 0.36);
    pushAuto(b0 + lenBeats - 4, 'master', 'verbSend', 0.42);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.70);
    pushAuto(b0, 'master', 'delaySend', 0.32);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.64);
    pushAuto(b0, 'master', 'width', 0.74);
    pushAuto(b0 + lenBeats, 'master', 'width', 0.82);
    fx.push({ kind: 'reverseCrash', beat: b0 + lenBeats - 4, len: 4, intensity: 0.65 });
  } else if (section === 'build') {
    // High-drama tension build: filters & resonance climb, verb/delay wash swells huge, width pulls
    // slightly inward so Drop Beat 1 physically EXPLODES wide around the listener!
    const isHeavyBuild =
      style.id === 'booty-bass' ||
      style.id === 'dubstep-wobble' ||
      style.id === 'future-bass' ||
      style.id === 'peak-techno' ||
      style.id === 'vyra-melodic' ||
      style.id === 'trance';
    pushAuto(b0, 'harmony', 'cutoff', 0.38);
    pushAuto(b0 + lenBeats - 2, 'harmony', 'cutoff', 1.0);
    pushAuto(b0, 'harmony', 'resonance', 0.22);
    pushAuto(b0 + lenBeats - 2, 'harmony', 'resonance', isHeavyBuild ? 0.72 : 0.60);
    pushAuto(b0, 'lead', 'cutoff', 0.44);
    pushAuto(b0 + lenBeats - 2, 'lead', 'cutoff', 1.0);
    pushAuto(b0, 'bass', 'cutoff', 0.38);
    pushAuto(b0 + lenBeats - 4, 'bass', 'cutoff', 0.88);
    pushAuto(b0, 'master', 'masterHp', 0.04);
    pushAuto(b0 + lenBeats - 2, 'master', 'masterHp', isHeavyBuild ? 0.62 : 0.48);
    pushAuto(b0 + lenBeats, 'master', 'masterHp', 0.0);
    pushAuto(b0, 'master', 'verbSend', 0.42);
    pushAuto(b0 + lenBeats - 2, 'master', 'verbSend', 0.94);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.28); // Snap dry on Drop Beat 1!
    pushAuto(b0, 'master', 'delaySend', 0.40);
    pushAuto(b0 + lenBeats - 2, 'master', 'delaySend', 0.92);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.26);
    pushAuto(b0, 'master', 'width', 0.64);
    pushAuto(b0 + lenBeats - 2, 'master', 'width', 0.28); // Narrow tension focus...
    pushAuto(b0 + lenBeats, 'master', 'width', 1.0);      // ...EXPLODE wide on Drop Beat 1!
    fx.push({
      kind: 'riser',
      beat: b0,
      len: Math.max(8, lenBeats - (isHeavyBuild ? 1.5 : 1)),
      intensity: isHeavyBuild || dropNumber >= 1 ? 0.92 : 0.80,
      hz: kickHz,
    });
    if (isHeavyBuild && lenBeats >= 8) {
      fx.push({ kind: 'tapeStop', beat: b0 + lenBeats - 2, len: 1.5, intensity: 0.90, hz: kickHz });
    }
    fx.push({ kind: 'delayThrow', beat: b0 + lenBeats - 4, len: 4, intensity: 0.88 });
  } else if (section === 'drop') {
    // Drop Impact: DRY-SNAP punch + FULL PANORAMIC STEREO WIDTH + 4-bar breathing filter/FX morphing!
    const isHeavy = style.id === 'booty-bass' || style.id === 'dubstep-wobble';
    fx.push({ kind: 'subImpact', beat: b0, len: 6, intensity: isHeavy || dropNumber >= 2 ? 0.96 : 0.84, hz: kickHz });
    fx.push({ kind: 'downlifter', beat: b0, len: 12, intensity: dropNumber >= 2 ? 0.88 : 0.76 });
    pushAuto(b0, 'master', 'masterHp', 0.0);
    pushAuto(b0, 'master', 'masterLp', 1.0);
    pushAuto(b0, 'master', 'width', dropNumber >= 2 ? 1.0 : 0.94);
    pushAuto(b0, 'master', 'verbSend', 0.28);
    pushAuto(b0, 'master', 'delaySend', 0.28);
    // Gentle 4-bar breathing cutoff & resonance wave so synths feel ALIVE & morphing!
    pushAuto(b0, 'harmony', 'cutoff', dropNumber >= 2 ? 0.94 : 0.84);
    pushAuto(b0 + 16, 'harmony', 'cutoff', 0.76);
    pushAuto(b0 + 28, 'harmony', 'cutoff', 0.96);
    pushAuto(b0, 'harmony', 'resonance', style.harmonyStyle === 'razor-stabs' ? 0.36 : 0.22);
    pushAuto(b0 + 28, 'harmony', 'resonance', 0.42);
    pushAuto(b0, 'lead', 'cutoff', 0.86);
    pushAuto(b0, 'bass', 'cutoff', style.bassPattern === 'acid-303' ? 0.66 : 0.84);
    // Mid-drop Bar-7 FX swell -> Bar-8 dry-snap octave switch-up!
    if (bars >= 16) {
      const midB = b0 + lenBeats * 0.5;
      pushAuto(midB - 4, 'master', 'verbSend', 0.74);
      pushAuto(midB - 4, 'master', 'delaySend', 0.72);
      pushAuto(midB, 'master', 'verbSend', 0.34);
      pushAuto(midB, 'master', 'delaySend', 0.34);
      pushAuto(midB, 'master', 'width', 1.0);
      pushAuto(midB, 'bass', 'cutoff', style.bassPattern === 'acid-303' ? 0.90 : 0.94);
      pushAuto(midB, 'lead', 'cutoff', 0.98);
      pushAuto(midB, 'harmony', 'resonance', 0.24);
      fx.push({ kind: 'reverseCrash', beat: midB - 4, len: 4, intensity: 0.74 });
      fx.push({ kind: 'riser', beat: midB - 4, len: 3.5, intensity: 0.56, hz: kickHz });
      fx.push({ kind: 'subImpact', beat: midB, len: 4, intensity: 0.74, hz: kickHz });
    }
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.74);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.54);
  } else if (section === 'breakdown') {
    // Lush, emotional wide hall bloom & dreamy slow filter swell!
    fx.push({ kind: 'downlifter', beat: b0, len: 8, intensity: 0.56 });
    pushAuto(b0, 'harmony', 'cutoff', 0.36);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.72);
    pushAuto(b0, 'pad', 'cutoff', 0.44);
    pushAuto(b0 + lenBeats, 'pad', 'cutoff', 0.86);
    pushAuto(b0, 'master', 'verbSend', 0.84);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.62);
    pushAuto(b0, 'master', 'delaySend', 0.68);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.54);
    pushAuto(b0, 'master', 'width', 0.78);
    pushAuto(b0 + lenBeats, 'master', 'width', 0.64);
  } else if (section === 'unique') {
    // Listener-Unique Section: warm intimate open bloom for the personal soloist!
    fx.push({ kind: 'downlifter', beat: b0, len: 6, intensity: 0.52 });
    pushAuto(b0, 'unique', 'cutoff', 0.58);
    pushAuto(b0 + lenBeats * 0.65, 'unique', 'cutoff', 0.94);
    pushAuto(b0 + lenBeats, 'unique', 'cutoff', 0.74);
    pushAuto(b0, 'pad', 'cutoff', 0.50);
    pushAuto(b0 + lenBeats, 'pad', 'cutoff', 0.84);
    pushAuto(b0, 'master', 'verbSend', 0.80);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.58);
    pushAuto(b0, 'master', 'delaySend', 0.66);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.48);
    pushAuto(b0, 'master', 'width', 0.84);
    fx.push({ kind: 'riser', beat: b0 + lenBeats - 8, len: 8, intensity: 0.72 });
  } else if (section === 'outro') {
    // DJ-friendly outro filter sweep + spacious delay/verb fadeout
    pushAuto(b0, 'harmony', 'cutoff', 0.68);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.24);
    pushAuto(b0 + lenBeats * 0.5, 'master', 'masterHp', 0.0);
    pushAuto(b0 + lenBeats, 'master', 'masterHp', 0.34);
    pushAuto(b0, 'master', 'verbSend', 0.44);
    pushAuto(b0 + lenBeats, 'master', 'verbSend', 0.86);
    pushAuto(b0, 'master', 'delaySend', 0.40);
    pushAuto(b0 + lenBeats, 'master', 'delaySend', 0.80);
    pushAuto(b0, 'master', 'width', 0.76);
    pushAuto(b0 + lenBeats, 'master', 'width', 0.54);
    fx.push({ kind: 'delayThrow', beat: b0 + lenBeats - 8, len: 8, intensity: 0.74 });
  }

  return { automation, fx };
}

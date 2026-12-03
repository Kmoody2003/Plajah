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

import { snapToScale } from '../melos/theory';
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
  | 'delaySend';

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

// ── Motif & Melodic Hook Composer ────────────────────────────────────────────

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

export interface TrackMotif {
  /** Core 1-bar hook cell repeated & developed across 4 bars in human A -> A' -> B -> Resolve form! */
  atoms: MotifAtom[];
  contour: 'arch' | 'rising' | 'syncopated' | 'anthem' | 'acid';
  /** Euclidean pattern driving secondary percussion / rhythmic plucks. */
  euclidPerc: boolean[];
  /** Syncopated stab pattern (16 steps). */
  stabGrid: boolean[];
  /** 16-step TB-303 / rolling acid accent mask. */
  acidAccent: boolean[];
  acidSlide: boolean[];
}

/**
 * Generate a cohesive, human-feeling, memorable 1-bar rhythmic/melodic hook cell developed across
 * 4 bars in classic Antecedent–Consequent (A -> A' -> B -> Resolve) hit-record grammar.
 * Strong beats lock to real chord tones of `ctx.chord`; weak offbeats weave stepwise passing tones.
 */
export function generateTrackMotif(style: PulseStyleDef, seed: number): TrackMotif {
  const r = mulberry32(seed ^ 0x517cc1b7);
  const contours: TrackMotif['contour'][] = ['arch', 'rising', 'syncopated', 'anthem', 'acid'];
  const contour: TrackMotif['contour'] =
    style.leadStyle === 'acid-seq' ? 'acid'
      : style.leadStyle === 'trance-anthem' || style.leadStyle === 'vyra-soar' ? 'anthem'
        : style.leadStyle === 'flute-lead' ? 'arch'
          : style.leadStyle === 'razor-lead' ? 'syncopated'
            : contours[Math.floor(r() * 3)];

  // Producer-crafted 1-bar EDM rhythmic hook cells (real syncopation & breathing space!)
  const templates: Record<TrackMotif['contour'], number[][]> = {
    anthem: [
      [0, 3, 6, 8, 12],          // Iconic 3+3+2 festival anthem syncopation (leaves beat 4.5 open)
      [0, 3, 6, 10, 14],         // Euphoric soaring pickup into next bar
      [0, 4, 6, 9, 12],          // Uplifting trance call
    ],
    arch: [
      [0, 3, 6, 10, 12],         // Hypnotic melodic techno / house arch
      [2, 6, 8, 11, 14],         // Anticipation bounce
      [0, 6, 9, 12],             // Singing lyrical liquid phrase
    ],
    rising: [
      [0, 2, 6, 8, 11],          // Rising emotional build phrase
      [0, 3, 6, 8, 11, 14],      // Driving synthwave/melodic hook
    ],
    syncopated: [
      [2, 5, 8, 11, 14],         // Classic UKG / Disclosure offbeat anticipation
      [0, 3, 6, 11, 14],         // Funky club bounce
      [0, 4, 7, 10, 14],         // Aggressive syncopated stab hook
    ],
    acid: [
      [0, 2, 3, 6, 8, 10, 11, 14],
      [0, 3, 4, 6, 9, 10, 12, 14],
    ],
  };

  const bank = templates[contour];
  const steps = bank[Math.floor(r() * bank.length)];

  // Musical chord-tone contours (0=root, 1=3rd, 2=5th, 3=7th/oct, 4=9th)
  const toneShapes: Record<TrackMotif['contour'], number[][]> = {
    anthem:     [[2, 3, 2, 1, 0, 2], [0, 2, 3, 4, 3, 2]],
    arch:       [[0, 1, 2, 3, 1, 0], [2, 3, 4, 2, 1, 0]],
    rising:     [[0, 1, 2, 2, 3, 4], [1, 2, 3, 2, 3, 4]],
    syncopated: [[0, 2, 1, 3, 2, 0], [2, 1, 0, 2, 3, 1]],
    acid:       [[0, 0, 3, 0, 1, 0, 2, 1], [0, 3, 0, 2, 0, 1, 3, 2]],
  };
  const shapeBank = toneShapes[contour];
  const shape = shapeBank[Math.floor(r() * shapeBank.length)];

  const atoms: MotifAtom[] = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const nextS = i + 1 < steps.length ? steps[i + 1] : 16;
    const gap = Math.max(1, nextS - s);
    const isStrong = s === 0 || s === 6 || s === 8 || s === 12;
    const chordToneIdx = shape[i % shape.length];
    // Weak offbeats get smooth stepwise passing motion; strong beats ALWAYS lock to real chord tones!
    const passingOffset = isStrong ? 0 : r() < 0.32 ? (r() < 0.5 ? 2 : -2) : 0;
    const accent = isStrong || (contour === 'acid' && i % 3 === 1);
    const slide = (contour === 'acid' && gap <= 2 && r() < 0.45) || (contour === 'anthem' && s === 6 && r() < 0.35);
    const lenSteps =
      contour === 'anthem'
        ? Math.min(gap - 0.15, Math.max(1.5, gap * 0.88))
        : contour === 'acid'
          ? (slide ? gap + 0.4 : Math.min(gap, 1.25))
          : Math.min(gap - 0.15, Math.max(1.1, gap * 0.78));

    atoms.push({
      step: s,
      chordToneIdx,
      passingOffset,
      lenSteps,
      vel: clampVel((isStrong ? 0.90 : 0.66) + (r() - 0.5) * 0.10),
      slide,
      accent,
    });
  }

  const percPulses =
    style.id === 'amapiano' || style.id === 'booty-bass' ? 7
      : style.id === 'uk-garage' || style.id === 'dubstep-wobble' ? 6
        : 5;
  const stabPulses =
    style.harmonyStyle === 'house-stabs' || style.harmonyStyle === 'razor-stabs' ? 5
      : style.harmonyStyle === 'ukg-organ' ? 4
        : 3;

  return {
    atoms,
    contour,
    euclidPerc: euclidean(percPulses, 16, Math.floor(r() * 4)),
    stabGrid: euclidean(stabPulses, 16, Math.floor(r() * 3) + 1),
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

  // Hard DJ rule (spec §3.2): Intro & second half of Outro keep bass clean/silent for beatmatching
  if (ctx.section === 'intro' && ctx.barInSection < Math.floor(ctx.sectionBars * 0.75)) return out;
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

  // ── Pad seat (VELA / AURA / ONDA / VOLTA): blooms in Breakdown, Build, Drop-1 Half-2 Lift, Drop 2 & Outro ──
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
        ? 0.68
        : isBuild
          ? 0.54 + 0.28 * (ctx.barInSection / ctx.sectionBars)
          : isDrop1Lift
            ? 0.36
            : 0.46;
      for (const p of padVoicing) {
        notes.push({ beat: t, seat: 'pad', midi: p, vel: padVel, len: 3.85 });
      }
    }
  }

  // Intro stays clean (DJ-friendly edges, spec §3.2) except warm soft harmonic tease on second half
  if (isIntro && ctx.barInSection < Math.floor(ctx.sectionBars / 2)) {
    return { notes, voicing, padVoicing };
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
      // Dubstep Haunting Flute Counter-Melody: lyrical single-line breathy flute weaving cleanly
      // in the call-and-response pockets above the wobble bass (never muddying the sub!)
      const barIn4 = ctx.bar % 4;
      const secondHalf = isDrop && ctx.barInSection >= 8;
      const fluteRoot = placePcInRange(ctx.chord.rootPc, 74, 85);
      const lift = isDrop2 ? 12 : 0;
      const addFlute = (step: number, deg: number, len: number, velMul = 1.0) => {
        const midi = Math.max(70, Math.min(95, snapToScale(fluteRoot + deg + lift, ctx.keyPc, style.scales[0])));
        notes.push({
          beat: t + step * 0.25,
          seat: 'harmony',
          midi,
          vel: clampVel(velBase * velMul),
          len,
        });
      };

      if (barIn4 === 0) {
        // Long haunting call floating over beat 1, then leaves room for Beat 3 snare + wobble
        addFlute(0, 7, 1.35, 0.92);
        if (secondHalf || isDrop2) {
          addFlute(6, 8, 0.22, 0.72); // Phrygian ornament flutter
          addFlute(7, 7, 0.48, 0.84);
        }
      } else if (barIn4 === 1) {
        // Response pocket! Flute swoops cleanly through beats 3–4 right where the wobble breathes!
        addFlute(10, 7, 0.45, 0.96);
        addFlute(12, 10, 0.35, 0.92);
        addFlute(13, 8, 0.22, 0.78);
        addFlute(14, 7, 0.55, 0.98);
      } else if (barIn4 === 2) {
        // High emotional sustain floating over the Colossus half-note growl
        addFlute(0, 12, 1.65, 0.94);
        if (secondHalf || isDrop2) addFlute(10, 10, 0.90, 0.86);
      } else {
        // Dramatic Phrygian turnaround cascade back into Bar 1!
        addFlute(2, 12, 0.60, 0.88);
        addFlute(6, 10, 0.45, 0.84);
        addFlute(11, 8, 0.22, 0.76);
        addFlute(12, 7, 0.45, 0.92);
        addFlute(14, 3, 0.50, 0.96);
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

  // Build hype tease for Razor Lead & Flute Lead (cuts cleanly before the pre-drop silence!)
  if (isBuild) {
    if ((style.leadStyle === 'razor-lead' || style.leadStyle === 'flute-lead') && !isLastBar) {
      const frac = ctx.barInSection / Math.max(1, ctx.sectionBars);
      const anchor = placePcInRange(ctx.chord.rootPc, style.leadStyle === 'flute-lead' ? 74 : 68, 84);
      const steps = frac < 0.5 ? [0, 6, 12] : [0, 2, 4, 6, 8, 10, 12, 14];
      const climb = Math.round(frac * 12);
      for (let i = 0; i < steps.length; i++) {
        const midi = Math.min(95, snapToScale(anchor + climb + (i % 2 === 1 ? 3 : 0), ctx.keyPc, style.scales[0]));
        out.push({
          beat: t + steps[i] * 0.25,
          seat: 'lead',
          midi,
          vel: clampVel(0.52 + frac * 0.40),
          len: style.leadStyle === 'flute-lead' ? 0.42 : 0.20,
          accent: style.leadStyle === 'razor-lead',
        });
      }
    }
    return out;
  }

  // Lead enters in Groove (second half tease), Full Drop 1, Soaring Drop 2 (+octave/counter), and Breakdown whisper
  if (ctx.section === 'intro' || ctx.section === 'outro' || ctx.section === 'unique') {
    return out;
  }
  if (isGroove && ctx.barInSection < Math.floor(ctx.sectionBars / 2)) return out;

  // ── Expressive Haunting Flute Hook (Booty Bass / 808) ─────────────────────
  if (style.leadStyle === 'flute-lead') {
    const barIn4 = ctx.bar % 4;
    const secondHalf = isDrop && ctx.barInSection >= 8;
    const fluteAnchor = placePcInRange(ctx.chord.rootPc, 74, 85); // bright singing C#5..C6
    const velScale = isBreakdown ? 0.62 : isGroove ? 0.72 : isDrop2 ? 0.96 : 0.88;
    const octShift = isDrop2 && (barIn4 === 2 || barIn4 === 3) ? 12 : 0;

    // 4-bar hypnotic Miami/Atlanta dark flute phrase with 16th ornament grace-note pickups!
    const patterns: Array<Array<[number, number, number, boolean?]>> = [
      // [step16, scaleOffset, lenBeats, graceNote?]
      [[0, 0, 0.75, false], [3, 3, 0.50, true], [6, 7, 1.15, false], [11, 8, 0.22, false], [12, 7, 0.75, false]],
      [[0, 5, 0.65, true], [4, 3, 0.85, false], [10, 1, 0.55, false], [14, 0, 0.48, false]],
      [[0, 7, 0.70, true], [3, 10, 0.55, false], [6, 12, 1.10, true], [12, 10, 0.45, false], [14, 8, 0.48, false]],
      [[0, 7, 0.60, false], [4, 5, 0.45, false], [6, 3, 0.65, true], [10, 1, 0.45, false], [12, 3, 0.35, false], [14, 7, 0.50, false]],
    ];

    const phrase = patterns[barIn4];
    for (const [step, deg, len, grace] of phrase) {
      if (isMidDropBreak && step >= 8) continue;
      const targetMidi = Math.max(70, Math.min(95, snapToScale(fluteAnchor + deg + octShift, ctx.keyPc, style.scales[0])));
      if (grace && (isDrop || isBreakdown) && step >= 1) {
        const graceMidi = Math.max(70, Math.min(95, snapToScale(targetMidi - 2, ctx.keyPc, style.scales[0])));
        out.push({
          beat: t + swungStepBeat(step, sw) - 0.12,
          seat: 'lead',
          midi: graceMidi,
          vel: clampVel(0.58 * velScale),
          len: 0.11,
        });
      }
      out.push({
        beat: t + swungStepBeat(step, sw),
        seat: 'lead',
        midi: targetMidi,
        vel: clampVel((step === 0 || step === 6 ? 0.96 : 0.80) * velScale),
        len: isMidDropBreak ? Math.min(len, Math.max(0.2, 2.0 - step * 0.25)) : len,
      });
    }
    // Drop 2 / second-half flute flutter ornament burst on bar 4 turnaround!
    if ((isDrop2 || secondHalf) && barIn4 === 3 && !isMidDropBreak) {
      for (let k = 0; k < 4; k++) {
        const flutterMidi = Math.min(96, snapToScale(fluteAnchor + 7 + k * 2, ctx.keyPc, style.scales[0]));
        out.push({ beat: t + 3.25 + k * 0.18, seat: 'lead', midi: flutterMidi, vel: 0.72 + k * 0.05, len: 0.16 });
      }
    }
    return out;
  }

  // ── Razor-Sharp Glitch / Screaming Synth Lead (Dubstep / Wobble) ──────────
  if (style.leadStyle === 'razor-lead') {
    const barIn4 = ctx.bar % 4;
    const secondHalf = isDrop && ctx.barInSection >= 8;
    const anchor = placePcInRange(ctx.chord.rootPc, 66, 77);
    const velScale = isBreakdown ? 0.52 : isGroove ? 0.68 : isDrop2 ? 0.98 : 0.88;

    // Piercing call-and-response razor synth stabs & octave screeches trading punches with the wobble bass!
    const slashes: Array<Array<[number, number, number, boolean]>> = [
      // [step16, offset, lenBeats, slide]
      [[4, 12, 0.24, false], [6, 13, 0.22, true], [14, 15, 0.42, true]],
      [[2, 12, 0.22, false], [6, 19, 0.36, true], [12, 12, 0.20, false]],
      [[4, 15, 0.28, false], [6, 12, 0.22, false], [10, 19, 0.34, true], [14, 24, 0.44, true]],
      [[0, 12, 0.24, false], [4, 15, 0.24, false], [8, 19, 0.30, true], [11, 22, 0.20, false], [14, 24, 0.42, true]],
    ];

    for (const [step, deg, len, slide] of slashes[barIn4]) {
      if (isMidDropBreak && step >= 8) continue;
      const midi = Math.max(60, Math.min(96, snapToScale(anchor + deg + (isDrop2 ? 12 : 0), ctx.keyPc, style.scales[0])));
      out.push({
        beat: t + step * 0.25,
        seat: 'lead',
        midi,
        vel: clampVel(0.94 * velScale),
        len,
        accent: true,
        ...(slide ? { slide: true } : {}),
      });
    }

    // Drop 2 / second-half aggressive 16th-note razor arpeggio blitz!
    if ((isDrop2 || secondHalf) && !isMidDropBreak) {
      const arpOffsets = [0, 3, 7, 12, 15, 12, 7, 1];
      for (let s = 0; s < 16; s += 2) {
        if (s === 0 || s === 8) continue; // leave kick & nuclear beat-3 snare slam totally clean!
        const midi = Math.min(96, snapToScale(anchor + 12 + arpOffsets[(s / 2 + ctx.bar) % arpOffsets.length], ctx.keyPc, style.scales[0]));
        out.push({
          beat: t + s * 0.25,
          seat: 'lead',
          midi,
          vel: clampVel((s % 4 === 2 ? 0.72 : 0.56) * velScale),
          len: 0.16,
          accent: s % 4 === 2,
        });
      }
    }
    return out;
  }

  // ── Producer Staggered Arrangement Layering ───────────────────────────────
  // Don't dump every layer flat on bar 0 of Drop 1! On groove/anthem/club styles, bars 0–3 of
  // Drop 1 let the Bass + Kick + Chords SLAM cleanly, then the main melodic Lead enters on Bar 4
  // (lifting the room!). Drop 2 hits BIG right away!
  if (isDrop && !isDrop2 && ctx.barInSection < 4 && style.leadStyle !== 'acid-seq') {
    // Only whisper a short 2-beat pickup tease at bar 3 beats 3–4 launching into Bar 4's hook!
    if (ctx.barInSection !== 3) return out;
  }
  if (isGroove && ctx.barInSection < Math.max(4, ctx.sectionBars - 2)) return out;

  // ── Classic 4-Bar Antecedent–Consequent (A -> A' -> B -> Resolve) Chord-Tone Hook Grammar ──
  // Builds an ordered pitch ladder directly from `voicing` (real chord tones + octave extensions!)
  // so every strong beat sings in harmony with the progression rather than wandering randomly.
  const barIn4 = ctx.bar % 4; // 0=A (Statement), 1=A' (Echo/Answer), 2=B (Peak Lift), 3=C (Resolve + Breath)
  const isDrop1TeaseBar = isDrop && !isDrop2 && ctx.barInSection === 3;
  const registerBase = style.leadStyle === 'acid-seq' ? 54 : 66;
  const sortedChord = [...voicing].sort((a, b) => a - b);
  const rootLift = placePcInRange(ctx.chord.rootPc, registerBase, registerBase + 11);
  // Shift voicing cleanly into the lead's singing register
  const octOffset = Math.round((rootLift - (sortedChord[0] ?? 60)) / 12) * 12;
  const baseTones = sortedChord.map((n) => n + octOffset);
  const ladder = [
    ...baseTones,
    ...baseTones.map((n) => n + 12),
    (baseTones[0] ?? rootLift) + 24,
  ];

  // Expressive phrase dynamic arc across 4 bars (builds into Bar 2 peak, resolves smoothly on Bar 3)
  const phraseDyn = barIn4 === 2 ? 1.06 : barIn4 === 3 ? 0.94 : barIn4 === 1 ? 0.98 : 1.0;

  for (let i = 0; i < motif.atoms.length; i++) {
    const atom = motif.atoms[i];
    const localStep = atom.step;
    if (isMidDropBreak && localStep >= 8) continue;
    // Drop 1 Bar 3 tease plays ONLY the pickup tail launching straight into Bar 4!
    if (isDrop1TeaseBar && localStep < 10) continue;
    // Bar 3 (Resolve) drops the last syncopated pickup so the 4-bar hook BREATHES cleanly!
    if (barIn4 === 3 && i === motif.atoms.length - 1 && localStep >= 12) continue;

    // A -> A' -> B -> Resolve melodic transformation:
    //   • Bar 0 (A): core statement
    //   • Bar 1 (A'): same rhythm, tail lifts +1 chord tone for open question!
    //   • Bar 2 (B): emotional peak climbs +1 to +2 chord tones!
    //   • Bar 3 (C): resolves downward smoothly to Root/5th anchor!
    let toneSlot = atom.chordToneIdx;
    if (barIn4 === 1 && localStep >= 8) toneSlot += 1;
    else if (barIn4 === 2) toneSlot += localStep >= 6 ? 2 : 1;
    else if (barIn4 === 3) toneSlot = localStep >= 8 ? 0 : Math.max(0, toneSlot - 1);

    const chordMidi = ladder[Math.max(0, Math.min(ladder.length - 1, toneSlot))] ?? rootLift;
    const octaveLift = isDrop2 && style.leadStyle !== 'acid-seq' ? 12 : 0;
    const rawMidi = chordMidi + atom.passingOffset + octaveLift;
    const snapped = atom.passingOffset !== 0 ? snapToScale(rawMidi, ctx.keyPc, style.scales[0]) : rawMidi;
    const clampedMidi = Math.max(48, Math.min(96, snapped));

    const velScale = (isBreakdown ? 0.56 : isGroove || isDrop1TeaseBar ? 0.68 : isDrop2 ? 0.95 : 0.86) * phraseDyn;
    out.push({
      beat: t + swungStepBeat(localStep, sw),
      seat: 'lead',
      midi: clampedMidi,
      vel: clampVel(atom.vel * velScale),
      len: Math.max(0.16, atom.lenSteps * 0.25),
      ...(atom.slide ? { slide: true } : {}),
      ...(atom.accent ? { accent: true } : {}),
    });
  }

  // Drop 2 (and Drop 1 second-half bars 8–15) sparkling 16th-note counter-arpeggio weave!
  const secondHalfDrop = isDrop && ctx.barInSection >= 8;
  if (
    (isDrop2 || secondHalfDrop) &&
    !isMidDropBreak &&
    (style.leadStyle === 'trance-anthem' || style.leadStyle === 'future-arp' || style.leadStyle === 'vyra-soar' || style.leadStyle === 'melodic-hook')
  ) {
    const arpTones = [...baseTones.map((n) => n + 12), (baseTones[0] ?? rootLift) + 24];
    for (let s = 0; s < 16; s += 2) {
      if (s % 4 === 0) continue; // leave primary motif downbeats uncluttered
      const midi = Math.min(98, arpTones[(s / 2 + ctx.bar) % arpTones.length]);
      out.push({
        beat: t + swungStepBeat(s, sw),
        seat: 'lead',
        midi,
        vel: isDrop2 ? 0.50 : 0.36,
        len: 0.18,
      });
    }
  }

  return out;
}

// ── Macro Automation & Ear-Candy FX Builder ──────────────────────────────────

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
    // Classic DJ filter intro: master low-pass & harmony filter sweep open smoothly
    pushAuto(b0, 'harmony', 'cutoff', 0.28);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.68);
    pushAuto(b0, 'master', 'masterHp', 0.22);
    pushAuto(b0 + lenBeats * 0.5, 'master', 'masterHp', 0.0);
  } else if (section === 'groove') {
    pushAuto(b0, 'harmony', 'cutoff', 0.62);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.78);
    pushAuto(b0, 'bass', 'cutoff', 0.58);
    pushAuto(b0 + lenBeats, 'bass', 'cutoff', 0.72);
    // Reverse crash into the upcoming build
    fx.push({ kind: 'reverseCrash', beat: b0 + lenBeats - 4, len: 4, intensity: 0.65 });
  } else if (section === 'build') {
    // High-octane 3-stage tension build: screaming cutoff & resonance climb, deep master HP wash,
    // 2-octave harmonic siren riser + dramatic pre-drop tape-stop dive!
    const isHeavyBuild =
      style.id === 'booty-bass' ||
      style.id === 'dubstep-wobble' ||
      style.id === 'future-bass' ||
      style.id === 'peak-techno' ||
      style.id === 'vyra-melodic' ||
      style.id === 'trance';
    pushAuto(b0, 'harmony', 'cutoff', 0.36);
    pushAuto(b0 + lenBeats - 2, 'harmony', 'cutoff', 1.0);
    pushAuto(b0, 'harmony', 'resonance', 0.22);
    pushAuto(b0 + lenBeats - 2, 'harmony', 'resonance', isHeavyBuild ? 0.78 : 0.66);
    pushAuto(b0, 'lead', 'cutoff', 0.42);
    pushAuto(b0 + lenBeats - 2, 'lead', 'cutoff', 1.0);
    pushAuto(b0, 'bass', 'cutoff', 0.38);
    pushAuto(b0 + lenBeats - 4, 'bass', 'cutoff', 0.90);
    pushAuto(b0, 'master', 'masterHp', 0.04);
    pushAuto(b0 + lenBeats - 2, 'master', 'masterHp', isHeavyBuild ? 0.66 : 0.52);
    pushAuto(b0 + lenBeats, 'master', 'masterHp', 0.0); // Slam full sub back in on Drop beat 1!
    fx.push({
      kind: 'riser',
      beat: b0,
      len: Math.max(8, lenBeats - (isHeavyBuild ? 1.5 : 1)),
      intensity: isHeavyBuild || dropNumber >= 1 ? 1.0 : 0.85,
      hz: kickHz,
    });
    if (isHeavyBuild && lenBeats >= 8) {
      // Dramatic DJ tape-brake dive inside the 2-beat silence pocket right before the Drop!
      fx.push({ kind: 'tapeStop', beat: b0 + lenBeats - 2, len: 1.5, intensity: 0.95, hz: kickHz });
    }
    fx.push({ kind: 'delayThrow', beat: b0 + lenBeats - 4, len: 4, intensity: 0.92 });
  } else if (section === 'drop') {
    // Festival Drop Impact on Beat 1: Sub-Drop Boom + White-Noise Downlifter + Wide Open Filters!
    const isHeavy = style.id === 'booty-bass' || style.id === 'dubstep-wobble';
    fx.push({ kind: 'subImpact', beat: b0, len: 6, intensity: isHeavy || dropNumber >= 2 ? 1.0 : 0.88, hz: kickHz });
    fx.push({ kind: 'downlifter', beat: b0, len: 12, intensity: dropNumber >= 2 ? 0.96 : 0.84 });
    pushAuto(b0, 'master', 'masterHp', 0.0);
    pushAuto(b0, 'master', 'masterLp', 1.0);
    pushAuto(b0, 'harmony', 'cutoff', dropNumber >= 2 ? 0.96 : 0.88);
    pushAuto(b0, 'harmony', 'resonance', style.harmonyStyle === 'razor-stabs' ? 0.42 : 0.26);
    pushAuto(b0, 'lead', 'cutoff', 0.90);
    pushAuto(b0, 'bass', 'cutoff', style.bassPattern === 'acid-303' ? 0.68 : 0.86);
    // Mid-drop movement & Bar-8 adrenaline switch-up!
    if (bars >= 16) {
      pushAuto(b0 + lenBeats * 0.5, 'bass', 'cutoff', style.bassPattern === 'acid-303' ? 0.92 : 0.94);
      pushAuto(b0 + lenBeats * 0.5, 'lead', 'cutoff', 0.98);
      fx.push({ kind: 'reverseCrash', beat: b0 + lenBeats * 0.5 - 4, len: 4, intensity: 0.78 });
      fx.push({ kind: 'riser', beat: b0 + lenBeats * 0.5 - 4, len: 3.5, intensity: 0.62, hz: kickHz });
      fx.push({ kind: 'subImpact', beat: b0 + lenBeats * 0.5, len: 4, intensity: 0.78, hz: kickHz });
    }
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.74);
  } else if (section === 'breakdown') {
    fx.push({ kind: 'downlifter', beat: b0, len: 8, intensity: 0.62 });
    pushAuto(b0, 'harmony', 'cutoff', 0.38);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.64);
    pushAuto(b0, 'pad', 'cutoff', 0.46);
    pushAuto(b0 + lenBeats, 'pad', 'cutoff', 0.82);
  } else if (section === 'unique') {
    // Listener-Unique Section: warm intimate open bloom for the personal soloist!
    fx.push({ kind: 'downlifter', beat: b0, len: 6, intensity: 0.55 });
    pushAuto(b0, 'unique', 'cutoff', 0.58);
    pushAuto(b0 + lenBeats * 0.65, 'unique', 'cutoff', 0.92);
    pushAuto(b0 + lenBeats, 'unique', 'cutoff', 0.72);
    pushAuto(b0, 'pad', 'cutoff', 0.52);
    pushAuto(b0 + lenBeats, 'pad', 'cutoff', 0.80);
    // Build softly in final 2 bars to hand back to the shared broadcast seamlessly!
    fx.push({ kind: 'riser', beat: b0 + lenBeats - 8, len: 8, intensity: 0.75 });
  } else if (section === 'outro') {
    // DJ-friendly outro filter sweep + echoOut delay throw
    pushAuto(b0, 'harmony', 'cutoff', 0.68);
    pushAuto(b0 + lenBeats, 'harmony', 'cutoff', 0.24);
    pushAuto(b0 + lenBeats * 0.5, 'master', 'masterHp', 0.0);
    pushAuto(b0 + lenBeats, 'master', 'masterHp', 0.34);
    fx.push({ kind: 'delayThrow', beat: b0 + lenBeats - 8, len: 8, intensity: 0.75 });
  }

  return { automation, fx };
}

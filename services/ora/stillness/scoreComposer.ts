// Endless Hour Procedural Sound-Healing & Meditative Trance/Organic-House Score Composer.
//
// Composes long-form, deeply introspective, never-repeating scores for Plajah's Chora DSP & WASM
// stack (`sanctuaryBowls.ts` + `channelInstruments.ts`):
//   • Sound-Healing Core: Frosted Quartz Crystal Singing Bowls, Hand-Hammered Himalayan Bronze
//     Singing Bowls, and a 6-breaths/minute Breath-Paced Harmonic Drone anchor every session in
//     genuine contemplative stillness and nervous-system down-regulation.
//   • Low-BPM Meditative Trance & Organic Deep House (74–88 BPM): Hypnotic tempo-synced AURA
//     Gated Pads, sparkling ONDA/VOLTA dotted-eighth silk arpeggios, deep BAJO warm rolling sub,
//     velvety Tine Rhodes chords, and a pillowy low Organic Felt Heartbeat Pulse — woven with
//     beatless Sound-Bath & Sul-Tasto Cello interludes (and 100% beatless in `deepNight`/`sleep`).
//   • Spaciousness ("Ma") — NOT a busy lullaby: Every harmonic pool holds for 8–20 seconds (1–2
//     full breaths), while sparse 2–4 note Nordic Felt Piano, Pedal Harp, and Nylon Guitar
//     droplets breathe across wide silences in the 5-second AetherHall cathedral.
//   • Pure Consonant Healing Harmony: Strictly open 5ths, Add9, Maj7(#11) Lydian, Minor-9 Dorian,
//     Japanese Hirajoshi & Yo pentatonic voicings — zero solo violin, zero pitchy/clashing notes.

import type { ArcPhase, SessionState } from './emotionalEngine';
import type { Intention } from './autonomousProducer';
import type { GenerativeForm } from '../../fast/generativeChannel';
import { MODES, type ModeName, type Phrase, type Tune } from './hymnal';
import type { TalkLine } from './hymnBand';
import { CHANNEL_RIGS, type ChannelRigId } from './channelInstruments';
import { pickStem, runKindForMode, stemSungSec, VOCAL_STEM_BY_ID, type StemKind } from './vocalStems';
import { pcName, scalePitchClasses } from '../../melos/theory';
import { critiqueComposition, type Composition, type ComposedPart } from '../../melos/beats/council/composeCouncil';
import { repairComposition } from '../../melos/beats/council/councilRepair';
import type { ComposeContext, PartRole } from '../../melos/beats/council/composeContext';

export type Daypart = GenerativeForm['daypart'];

export type MovementArchetype =
  | 'sound_bath'
  | 'gated_horizon'
  | 'organic_house'
  | 'celestial_arp'
  | 'sacred_chorale'
  | 'transcendent_lift'
  // Elevated states (2026-12-05): a sultry groove lift, and the Transcendence Session that climbs
  // in tempo steps and comes back down. Both are eased into, never switched on.
  | 'velvet_groove'
  | 'transcendence'
  // Retained aliases for backward compatibility with external callers/tests
  | 'sanctuary_piano'
  | 'nocturne_bed';

export type EventRole = 'melody' | 'counter' | 'harmony' | 'arp' | 'pad' | 'bass' | 'percussion';

export interface ScoreEvent {
  /** Absolute seconds from the start of the session arc. */
  at: number;
  rig: ChannelRigId;
  /** MIDI pitch (always strictly clamped inside rig's [floor, ceiling]). */
  note: number;
  /** 0.05..0.95 velocity. */
  velocity: number;
  /** Note hold duration in seconds. */
  holdSec: number;
  /** Stereo pan (-1..1). */
  pan: number;
  role: EventRole;
  /** vocalStem events: the stem id to play (vocalStems.ts), its ±1 semitone repitch, and the
   *  CANTUS rig that sings the event instead when the stem isn't loaded (none = rest). */
  stem?: string;
  stemSemis?: number;
  fallback?: ChannelRigId;
}

export interface ScoreMovement {
  id: string;
  index: number;
  at: number;
  end: number;
  archetype: MovementArchetype;
  title: string;
  mode: ModeName;
  tonicPc: number;
  bpm: number;
  rigs: ChannelRigId[];
  /** Per-movement AURA gate parameters synced to `bpm`. */
  gateDepth: number;
  gateRate: number;
  /** Per-movement filter warmth / brightness bias (0..1). */
  brightness: number;
  /** Target AetherHall RT60 (seconds). */
  reverbRt60: number;
  /** Short human label for Now Playing chrome. */
  label: string;
  /** True when the movement was freshly generated from the seed. */
  originalTheme: boolean;
  /** For the elevated movements: which step of the climb this is. */
  stage?: GrooveStage;
}

/** The steps of an elevated state. `velvet` is the shorter groove lift; the rest are the
 *  Transcendence Session: kindle (the pulse arrives) → groove → transcend (peak) → descend. */
export type GrooveStage = 'velvet' | 'kindle' | 'groove' | 'transcend' | 'descend';

export interface EndlessScore {
  seed: number;
  daypart: Daypart;
  durationSec: number;
  tonicPc: number;
  baseMode: ModeName;
  movements: ScoreMovement[];
  events: ScoreEvent[];
  talk: TalkLine[];
  movementAt(t: number): ScoreMovement | null;
  rigsAround(t: number, aheadSec: number): Set<ChannelRigId>;
}

export interface ComposeScoreOptions {
  seed: number;
  durationSec: number;
  stateAt: (t: number) => SessionState;
  daypart?: Daypart;
  intention?: Intention;
  inflection?: {
    strength?: number;
    song?: { key: number; mode?: string; energy: number; brightness: number };
  } | null;
  /** Sing the monk chant and Turn runs with the recorded vocal stems (default on; each stem event
   *  still carries the CANTUS fallback for when its file isn't loaded). */
  vocalStems?: boolean;
  isEphemeral?: boolean;
}

// ── Deterministic PRNG (Mulberry32) ──────────────────────────────────────────

function mulberry32(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

// ── Pure Consonant Sound-Healing Scales & Voicings ───────────────────────────
// Every scale below avoids harsh tritone / minor-2nd rubs on sparse melody & bowl drops!

interface HealingScale {
  mode: ModeName;
  /** Semitone offsets from tonic for singing bowls & sparse droplets (strictly consonant!). */
  bowlSemis: readonly number[];
  /** Warm 4-chord hypnotic meditative progressions: [rootSemi, chordToneOffsetsFromTonic[]]. */
  progressions: ReadonlyArray<ReadonlyArray<{ root: number; tones: readonly number[] }>>;
}

const HEALING_SCALES: Record<string, HealingScale> = {
  dorian: {
    mode: 'dorian',
    bowlSemis: [0, 2, 3, 7, 9, 10], // rich warm Dorian minor-9 + 6th, ZERO harsh rub
    progressions: [
      // i9 -> IVadd9 -> bVIImaj9 -> i9 (iconic Anjunadeep / Kyoto twilight hypnosis!)
      [
        { root: 0, tones: [0, 3, 7, 10, 14] },
        { root: 5, tones: [5, 7, 9, 12, 14] },
        { root: 10, tones: [10, 14, 17, 21, 24] },
        { root: 0, tones: [0, 2, 7, 10, 15] },
      ],
      // i(sus2) -> bIII(maj9) -> IV6 -> i9
      [
        { root: 0, tones: [0, 2, 7, 10, 15] },
        { root: 3, tones: [3, 7, 10, 14, 17] },
        { root: 5, tones: [5, 9, 12, 14, 17] },
        { root: 0, tones: [0, 3, 7, 10, 14] },
      ],
    ],
  },
  aeolian: {
    mode: 'aeolian',
    bowlSemis: [0, 2, 3, 7, 10], // pure minor pentatonic + 9th — 100% unbreakable consonance!
    progressions: [
      // i9 -> bVImaj7 -> bIIImaj9 -> bVIIadd9 (deep organic house / midnight trance river)
      [
        { root: 0, tones: [0, 3, 7, 10, 14] },
        { root: 8, tones: [8, 12, 15, 19, 22] },
        { root: 3, tones: [3, 7, 10, 14, 17] },
        { root: 10, tones: [10, 14, 17, 19, 22] },
      ],
      // i(sus2) -> iv9 -> bVImaj9 -> v7
      [
        { root: 0, tones: [0, 2, 7, 10, 15] },
        { root: 5, tones: [5, 8, 12, 15, 19] },
        { root: 8, tones: [8, 12, 15, 19, 24] },
        { root: 7, tones: [7, 10, 14, 17, 19] },
      ],
    ],
  },
  lydian: {
    mode: 'lydian',
    bowlSemis: [0, 2, 4, 7, 9, 11], // luminous floating major pentatonic + maj7
    progressions: [
      // Imaj9 -> II(add9)/I -> Vadd9 -> Imaj9 (radiant sunrise / Jon Hopkins open transcendence)
      [
        { root: 0, tones: [0, 4, 7, 11, 14] },
        { root: 2, tones: [2, 6, 9, 14, 16] },
        { root: 7, tones: [7, 11, 14, 16, 19] },
        { root: 0, tones: [0, 2, 7, 11, 16] },
      ],
      // Imaj9 -> vi9 -> IV(maj7) -> V(sus4)
      [
        { root: 0, tones: [0, 4, 7, 11, 14] },
        { root: 9, tones: [9, 12, 16, 19, 23] },
        { root: 2, tones: [2, 6, 9, 11, 16] },
        { root: 7, tones: [7, 12, 14, 16, 19] },
      ],
    ],
  },
  ionian: {
    mode: 'ionian',
    bowlSemis: [0, 2, 4, 7, 9], // pure open Yo pentatonic — serene, warm, never nursery-rhyme!
    progressions: [
      // Iadd9 -> IVmaj9 -> vi9 -> V(sus2)
      [
        { root: 0, tones: [0, 2, 7, 11, 16] },
        { root: 5, tones: [5, 9, 12, 16, 19] },
        { root: 9, tones: [9, 12, 16, 19, 23] },
        { root: 7, tones: [7, 9, 14, 16, 19] },
      ],
      // I(sus2) -> iii7 -> IVmaj9 -> I(sus2)
      [
        { root: 0, tones: [0, 2, 7, 12, 16] },
        { root: 4, tones: [4, 7, 11, 14, 16] },
        { root: 5, tones: [5, 9, 12, 16, 19] },
        { root: 0, tones: [0, 4, 7, 11, 14] },
      ],
    ],
  },
  mixolydian: {
    mode: 'mixolydian',
    bowlSemis: [0, 2, 4, 7, 9, 10], // open sacred Himalayan / floating fifths
    progressions: [
      // Isus2 -> bVIImaj9 -> IVadd9 -> Isus2 (open breathing modal trance)
      [
        { root: 0, tones: [0, 2, 7, 10, 16] },
        { root: 10, tones: [10, 14, 17, 21, 22] },
        { root: 5, tones: [5, 7, 9, 12, 17] },
        { root: 0, tones: [0, 4, 7, 10, 14] },
      ],
    ],
  },
};

function healingScaleFor(mode: ModeName): HealingScale {
  return HEALING_SCALES[mode] ?? HEALING_SCALES.dorian;
}

// ── Poetic Titles for Freshly Composed Sound-Healing & Meditative Trance Movements ──

const ADJECTIVES = [
  'Still', 'Luminous', 'Amber', 'Velvet', 'Quiet', 'Hollow', 'Silver',
  'Misty', 'Sacred', 'Floating', 'Soft', 'Deep', 'Open', 'Translucent',
  'Warm', 'Silent', 'Distant', 'Breathing', 'Weightless', 'Kyoto',
] as const;

const NOUNS = [
  'Resonance', 'Quartz', 'Exhale', 'Horizon', 'Temple', 'Lantern', 'Mist',
  'Pulse', 'Current', 'Sanctuary', 'Lotus', 'Breeze', 'Courtyard', 'Drift',
  'Stillness', 'Tide', 'Bloom', 'Garden', 'Threshold', 'Light',
] as const;

const ARCHETYPE_LABEL: Record<MovementArchetype, string> = {
  sound_bath: 'Sound Healing Bath',
  gated_horizon: 'Meditative Trance',
  organic_house: 'Organic Deep House',
  celestial_arp: 'Crystal Arp & Bowls',
  sacred_chorale: 'Deep Cello & Bowls',
  transcendent_lift: 'Lydian Dawn Trance',
  velvet_groove: 'Velvet Groove',
  transcendence: 'Transcendence Session',
  sanctuary_piano: 'Sound Healing Bath',
  nocturne_bed: 'Sound Healing Bath',
};

/**
 * Generates an original contemplative pentatonic/modal 4-phrase motif (kept exported for tests &
 * callers). Uses spacious rhythmic breathing and pure consonant leaps.
 */
export function composeOriginalTheme(seed: number, mode: ModeName, bpm: number): Tune {
  const rng = mulberry32(seed ^ 0x51a7c0de);
  const title = `${pick(rng, ADJECTIVES)} ${pick(rng, NOUNS)}`;
  const id = `orig-${(seed >>> 0).toString(36)}`;
  const cells: readonly number[][] = [
    [2.0, 2.0, 4.0],
    [3.0, 1.0, 4.0],
    [2.0, 3.0, 3.0],
    [4.0, 4.0],
  ];
  const pentDegs = [0, 1, 2, 4, 5, 7];
  const makePhrase = (cadence: Phrase['cadence']): Phrase => {
    const cell = pick(rng, cells);
    const notes: [number, number][] = cell.map((dur, i) => [
      i === cell.length - 1 ? (cadence === 'home' ? 0 : 4) : pick(rng, pentDegs),
      dur,
    ]);
    return { notes, cadence, breath: 2.0 };
  };
  return {
    id,
    title,
    mode,
    bpm,
    phrases: [makePhrase('open'), makePhrase('half'), makePhrase('open'), makePhrase('home')],
  };
}

// ── Pitch Register Helpers ───────────────────────────────────────────────────

function clampMidiToRig(midi: number, rigId: ChannelRigId): number {
  const spec = CHANNEL_RIGS[rigId];
  let n = Math.round(midi);
  while (n > spec.ceiling) n -= 12;
  while (n < spec.floor) n += 12;
  return Math.max(spec.floor, Math.min(spec.ceiling, n));
}

function closestPitchInRange(pc: number, target: number, floor: number, ceiling: number): number {
  const norm = ((pc % 12) + 12) % 12;
  let best = Math.round(target / 12) * 12 + norm;
  while (best - target > 6) best -= 12;
  while (target - best > 6) best += 12;
  while (best > ceiling) best -= 12;
  while (best < floor) best += 12;
  return best;
}

// ── Daypart & Archetype Planning ─────────────────────────────────────────────

interface DaypartProfile {
  modes: readonly ModeName[];
  archetypes: readonly MovementArchetype[];
  /** Base BPM for pulsed hypnotic trance / organic house movements. */
  pulseBpmRange: [number, number];
  /** Base BPM for beatless sound-healing bath / cello movements. */
  stillBpmRange: [number, number];
  brightness: number;
  reverbRt60: number;
  allowPulse: boolean;
}

const DAYPART_PROFILES: Record<Daypart, DaypartProfile> = {
  deepNight: {
    modes: ['dorian', 'aeolian', 'mixolydian'],
    archetypes: ['sound_bath', 'sacred_chorale', 'celestial_arp', 'sound_bath'],
    pulseBpmRange: [64, 70],
    stillBpmRange: [44, 50],
    brightness: 0.24,
    reverbRt60: 5.2,
    allowPulse: false, // strictly ZERO drums or kicks at deep night!
  },
  dawn: {
    modes: ['lydian', 'dorian', 'ionian'],
    archetypes: ['sound_bath', 'celestial_arp', 'transcendent_lift', 'gated_horizon', 'sound_bath'],
    pulseBpmRange: [74, 82],
    stillBpmRange: [46, 52],
    brightness: 0.42,
    reverbRt60: 4.8,
    allowPulse: true,
  },
  day: {
    modes: ['dorian', 'lydian', 'ionian', 'mixolydian'],
    archetypes: ['gated_horizon', 'organic_house', 'sound_bath', 'transcendent_lift', 'celestial_arp', 'organic_house'],
    pulseBpmRange: [78, 86],
    stillBpmRange: [48, 54],
    brightness: 0.46,
    reverbRt60: 4.5,
    allowPulse: true,
  },
  dusk: {
    modes: ['dorian', 'aeolian', 'lydian'],
    archetypes: ['organic_house', 'sound_bath', 'gated_horizon', 'sacred_chorale', 'celestial_arp', 'sound_bath'],
    pulseBpmRange: [74, 82],
    stillBpmRange: [46, 52],
    brightness: 0.36,
    reverbRt60: 4.9,
    allowPulse: true,
  },
};

function isPulsedArchetype(arch: MovementArchetype): boolean {
  return arch === 'gated_horizon' || arch === 'organic_house' || arch === 'transcendent_lift';
}

// ── Rig Lineups (Zero Solo Violin, Lean Max 2-3 WASM Rigs + Unlimited Ultra-Fast Bowls/Drone!) ──

function rigsForArchetype(
  arch: MovementArchetype,
  allowPulse: boolean,
  rng: () => number,
): ChannelRigId[] {
  switch (arch) {
    case 'sound_bath':
    case 'sanctuary_piano':
    case 'nocturne_bed':
      return [
        'crystalBowl',
        'tibetanBowl',
        'breathDrone',
        rng() < 0.40 ? 'electricGlaze' : (rng() < 0.65 ? 'feltPiano' : 'harp'),
        'velvetPad',
        // Monk tones on the exhale in most sound baths (CANTUS throat singing, a voice not a bell).
        ...(rng() < 0.7 ? [(rng() < 0.6 ? 'monkChant' : 'overtoneChant') as ChannelRigId] : []),
      ];
    case 'gated_horizon':
      return [
        'gatedPad',
        'crystalBowl',
        'crystalArp',
        'warmSub',
        rng() < 0.72 ? 'electricGlaze' : 'feltPiano',
        ...(allowPulse ? (['somaHeartbeat', 'frameDrum'] as ChannelRigId[]) : []),
      ];
    case 'organic_house':
      return [
        'velvetPad',
        'tibetanBowl',
        'warmSub',
        rng() < 0.72 ? 'electricGlaze' : 'tineRhodes',
        ...(allowPulse ? (['somaHeartbeat', 'somaUdu', 'softPulse'] as ChannelRigId[]) : []),
      ];
    case 'celestial_arp':
      return [
        'crystalBowl',
        'breathDrone',
        'crystalArp',
        rng() < 0.45 ? 'electricGlaze' : 'harp',
        'velvetPad',
      ];
    case 'sacred_chorale':
      return [
        'tibetanBowl',
        'breathDrone',
        'cello',
        'velvetPad',
        'crystalBowl',
        'monkChant',
      ];
    case 'transcendent_lift':
      return [
        'crystalBowl',
        'gatedPad',
        rng() < 0.65 ? 'electricGlaze' : 'feltPiano',
        'warmSub',
        ...(allowPulse ? (['somaHeartbeat', 'somaUdu'] as ChannelRigId[]) : []),
      ];
    case 'velvet_groove':
    case 'transcendence':
      return [...GROOVE_RIGS.velvet];   // the planner sets the stage's own lineup
  }
}

// ── Sound-Healing & Meditative Trance/House Movement Generator ─────────────────

function renderMovement(
  mov: ScoreMovement,
  allowPulse: boolean,
  rng: () => number,
  stateAt: (t: number) => SessionState,
  out: ScoreEvent[],
): void {
  const scale = healingScaleFor(mov.mode);
  const prog = pick(rng, scale.progressions);
  const beatSec = 60 / mov.bpm;
  const barSec = beatSec * 4;
  const pulsed = isPulsedArchetype(mov.archetype) && allowPulse;
  const hasRig = (r: ChannelRigId) => mov.rigs.includes(r);

  // Harmonic rhythm:
  //   • Beatless Sound Bath / Cello: 1 chord every 14–20 s (1.5–2 full breaths!)
  //   • Low-BPM Meditative Trance / Organic House: 1 chord every 4 bars (~11–13 s at 78–86 BPM!)
  const chordBars = pulsed ? 4 : 3;
  const chordDur = barSec * chordBars;
  const totalDur = mov.end - mov.at;
  const numChords = Math.max(4, Math.floor((totalDur - 2.0) / chordDur));

  // Choose an idiosyncratic hypnotic arp pattern for this movement (unique per seed!)
  const arpPatterns: readonly number[][] = [
    [0, 2, 4, 2, 1, 3, 2, 4],
    [0, 1, 2, 4, 3, 2, 1, 2],
    [4, 2, 1, 0, 2, 4, 3, 1],
    [0, 2, 3, 4, 2, 0, 1, 3],
  ];
  const arpPat = pick(rng, arpPatterns);
  const arpStepSec = pulsed ? beatSec * 0.75 : beatSec * 1.5; // dotted-eighth hypnosis in trance/house!

  for (let ci = 0; ci < numChords; ci++) {
    const t0 = mov.at + ci * chordDur;
    if (t0 >= mov.end - 1.5) break;
    const u = ci / Math.max(1, numChords - 1); // 0..1 position across movement arc
    const st = stateAt(t0);
    const chord = prog[ci % prog.length];

    // Natural 5-stage meditative dynamic curve:
    //   Intro (0..0.16) -> Settling Groove (0.16..0.42) -> Peak Bloom (0.42..0.76) -> Dissolve/Coda (0.76..1.0)
    const isIntro = ci === 0;
    const isCoda = ci >= numChords - 1;
    const grooveOn = pulsed && !isIntro && !isCoda && st.phase !== 'depth';
    const arcLift = isIntro ? 0.68 : isCoda ? 0.62 : 0.84 + Math.sin(u * Math.PI) * 0.16;

    const rootPc = (mov.tonicPc + chord.root) % 12;
    const chordPcs = chord.tones.map((s) => (mov.tonicPc + s) % 12);

    // 1. BREATH-PACED HARMONIC DRONE (entrains 6-breaths/min inhale/exhale!)
    if (hasRig('breathDrone')) {
      const droneNote = closestPitchInRange(rootPc, 45, 38, 53);
      out.push({
        at: t0,
        rig: 'breathDrone',
        note: clampMidiToRig(droneNote, 'breathDrone'),
        velocity: 0.44 * arcLift,
        holdSec: chordDur + 2.8,
        pan: 0,
        role: 'pad',
      });
    }

    // 2. DEEP WARM SUB BASS (grounding chest foundation on root)
    if (hasRig('warmSub')) {
      const subNote = closestPitchInRange(rootPc, 38, 33, 45);
      if (grooveOn && mov.archetype === 'organic_house') {
        // Gentle breathing organic-house bass pulse (two warm long swells per bar, never frantic!)
        for (let b = 0; b < chordBars; b++) {
          const bt = t0 + b * barSec;
          out.push({
            at: bt,
            rig: 'warmSub',
            note: clampMidiToRig(subNote, 'warmSub'),
            velocity: 0.52 * arcLift,
            holdSec: beatSec * 2.3,
            pan: 0,
            role: 'bass',
          });
          if (rng() < 0.72) {
            const subAlt = b % 2 === 1 ? closestPitchInRange((rootPc + 7) % 12, 40, 34, 46) : subNote;
            out.push({
              at: bt + beatSec * 2.5,
              rig: 'warmSub',
              note: clampMidiToRig(subAlt, 'warmSub'),
              velocity: 0.42 * arcLift,
              holdSec: beatSec * 1.4,
              pan: 0,
              role: 'bass',
            });
          }
        }
      } else {
        // Long sustained warm sub foundation (breathes across 2 bars)
        const subSegs = pulsed ? 2 : 1;
        const segDur = chordDur / subSegs;
        for (let s = 0; s < subSegs; s++) {
          out.push({
            at: t0 + s * segDur,
            rig: 'warmSub',
            note: clampMidiToRig(subNote, 'warmSub'),
            velocity: 0.48 * arcLift,
            holdSec: segDur + 0.6,
            pan: 0,
            role: 'bass',
          });
        }
      }
    }

    // 3. AURA GATED PAD / VELVET PAD / MELLOW TINE RHODES HARMONIC CUSHION
    //    Always voiced cleanly in open wide intervals (root + 5th + 9th/3rd, zero muddy clusters!)
    const padNotes = [
      closestPitchInRange(chordPcs[0], 50, 46, 56),
      closestPitchInRange(chordPcs[2] ?? chordPcs[1], 57, 53, 63),
      closestPitchInRange(chordPcs[1], 62, 58, 67),
      ...(chordPcs[3] !== undefined ? [closestPitchInRange(chordPcs[3], 66, 60, 70)] : []),
    ];

    if (hasRig('gatedPad')) {
      for (let i = 0; i < padNotes.length; i++) {
        out.push({
          at: t0 + i * 0.04,
          rig: 'gatedPad',
          note: clampMidiToRig(padNotes[i], 'gatedPad'),
          velocity: (i === 0 ? 0.56 : 0.48) * arcLift,
          holdSec: chordDur + 0.9,
          pan: (i % 2 === 0 ? -0.18 : 0.18),
          role: 'pad',
        });
      }
    }

    if (hasRig('velvetPad')) {
      for (let i = 0; i < Math.min(3, padNotes.length); i++) {
        out.push({
          at: t0 + i * 0.08,
          rig: 'velvetPad',
          note: clampMidiToRig(padNotes[i], 'velvetPad'),
          velocity: (hasRig('breathDrone') ? 0.34 : 0.44) * arcLift,
          holdSec: chordDur + 1.6,
          pan: (i - 1) * 0.22,
          role: 'pad',
        });
      }
    }

    if (hasRig('tineRhodes')) {
      // Silky deep-house Rhodes chord stabs blooming softly on bar 1 & bar 3!
      const rhodesHits = grooveOn ? [0, barSec * 2] : [0];
      for (const off of rhodesHits) {
        if (t0 + off >= mov.end - 2.0) break;
        for (let i = 0; i < Math.min(3, padNotes.length); i++) {
          out.push({
            at: t0 + off + i * 0.055, // warm rolled Rhodes voicing
            rig: 'tineRhodes',
            note: clampMidiToRig(padNotes[i] + (i === 2 ? 0 : 0), 'tineRhodes'),
            velocity: (0.44 - i * 0.03) * arcLift,
            holdSec: barSec * 1.8,
            pan: -0.22 + i * 0.22,
            role: 'harmony',
          });
        }
      }
    }

    // 4. SOUND-HEALING SINGING BOWLS (Quartz Crystal & Himalayan Bronze!)
    //    Spacious, resonant strikes every ~5–10 seconds aligned with the breath!
    if (hasRig('crystalBowl')) {
      const numBowls = mov.archetype === 'sound_bath' ? 2 : 1;
      for (let b = 0; b < numBowls; b++) {
        const bt = t0 + b * (chordDur * 0.52) + (b === 0 ? 0.15 : rng() * 0.8);
        if (bt >= mov.end - 2.5) break;
        const bowlPc = b === 0 ? chordPcs[0] : pick(rng, chordPcs.slice(0, 4));
        const bowlNote = closestPitchInRange(bowlPc, b === 0 ? 60 : 67, 53, 72);
        out.push({
          at: bt,
          rig: 'crystalBowl',
          note: clampMidiToRig(bowlNote, 'crystalBowl'),
          velocity: (mov.archetype === 'sound_bath' ? 0.56 : 0.44) * arcLift,
          holdSec: Math.min(12.5, chordDur * 0.95),
          pan: (b % 2 === 0 ? -0.34 : 0.34) + (rng() - 0.5) * 0.2,
          role: 'melody',
        });
      }
    }

    if (hasRig('tibetanBowl')) {
      const tbTime = t0 + (hasRig('crystalBowl') ? chordDur * 0.28 : 0.2);
      if (tbTime < mov.end - 2.5) {
        const tbPc = ci % 2 === 0 ? rootPc : (chordPcs[2] ?? rootPc);
        const tbNote = closestPitchInRange(tbPc, 52, 45, 62);
        out.push({
          at: tbTime,
          rig: 'tibetanBowl',
          note: clampMidiToRig(tbNote, 'tibetanBowl'),
          velocity: (mov.archetype === 'sound_bath' || mov.archetype === 'sacred_chorale' ? 0.58 : 0.46) * arcLift,
          holdSec: Math.min(11.5, chordDur * 0.92),
          pan: (ci % 2 === 0 ? 0.26 : -0.26),
          role: 'counter',
        });
      }
    }

    // 5. HYPNOTIC MEDITATIVE TRANCE / CRYSTAL ARP (ONDA / VOLTA dotted-eighth silk ripples!)
    //    Breathes in and out gracefully (never relentless 16th-note fatigue!)
    const arpRig: ChannelRigId | null = hasRig('crystalArp')
      ? 'crystalArp'
      : hasRig('voltaSeq')
        ? 'voltaSeq'
        : null;
    if (arpRig && !isCoda) {
      const arpPool = [
        closestPitchInRange(chordPcs[0], 60, 55, 68),
        closestPitchInRange(chordPcs[1], 63, 57, 71),
        closestPitchInRange(chordPcs[2] ?? chordPcs[0], 67, 60, 74),
        closestPitchInRange(chordPcs[3] ?? chordPcs[1], 70, 62, 74),
        closestPitchInRange(chordPcs[0], 72, 64, 74),
      ].sort((a, b) => a - b);

      const arpSteps = Math.floor((chordDur - 0.4) / arpStepSec);
      const startStep = isIntro ? Math.floor(arpSteps * 0.5) : 0;
      for (let s = startStep; s < arpSteps; s++) {
        const stAt = t0 + s * arpStepSec;
        if (stAt >= mov.end - 1.5) break;
        // Breathing negative space: skip ~25% of steps in trance, ~50% in celestial_arp so echoes shine!
        const breathWave = 0.5 + 0.5 * Math.sin(((stAt - t0) / chordDur) * Math.PI * 2 - Math.PI * 0.5);
        const skipChance = pulsed ? 0.22 : 0.48;
        if (rng() < skipChance * (1.2 - breathWave * 0.6)) continue;
        const idx = arpPat[s % arpPat.length] % arpPool.length;
        const note = clampMidiToRig(arpPool[idx], arpRig);
        out.push({
          at: stAt,
          rig: arpRig,
          note,
          velocity: (0.28 + breathWave * 0.16) * arcLift,
          holdSec: Math.min(1.4, arpStepSec * 1.15),
          pan: Math.sin(s * 0.65) * 0.42,
          role: 'arp',
        });
      }
    }

    // 6. SPARSE INTROSPECTIVE DROPLETS — Nordic Felt Piano / Salzedo Harp / Torres Guitar
    //    NEVER a busy lullaby melody! Just 2–4 deeply felt, spacious notes floating over a whole
    //    12–16 second chord pool with generous contemplative silence ("Ma") between drops!
    const dropRig: ChannelRigId | null = hasRig('feltPiano')
      ? 'feltPiano'
      : hasRig('harp')
        ? 'harp'
        : hasRig('nylonGuitar')
          ? 'nylonGuitar'
          : null;
    if (dropRig && (ci > 0 || mov.archetype === 'sound_bath')) {
      // Decide 2 to 4 sparse breath-spaced drops across this entire 12–18 s chord pool
      const dropCount = isCoda ? 2 : (mov.archetype === 'sound_bath' ? 2 + (ci % 2) : 3 + (ci % 2));
      const dropPool = [
        closestPitchInRange(chordPcs[0], 62, 55, 72),
        closestPitchInRange(chordPcs[1], 65, 57, 72),
        closestPitchInRange(chordPcs[2] ?? chordPcs[0], 67, 58, 74),
        closestPitchInRange(chordPcs[3] ?? chordPcs[1], 71, 60, 74),
      ];
      let cursor = t0 + beatSec * (1.0 + rng() * 1.5);
      for (let d = 0; d < dropCount; d++) {
        if (cursor >= t0 + chordDur - 1.6 || cursor >= mov.end - 1.8) break;
        const pitch = clampMidiToRig(dropPool[(ci + d * 2 + (rng() < 0.35 ? 1 : 0)) % dropPool.length], dropRig);
        const hold = Math.min(4.8, beatSec * (2.5 + rng() * 2.2));
        out.push({
          at: cursor,
          rig: dropRig,
          note: pitch,
          velocity: (0.34 + rng() * 0.14) * arcLift,
          holdSec: hold,
          pan: (d % 2 === 0 ? -0.24 : 0.24) + (rng() - 0.5) * 0.16,
          role: 'melody',
        });
        // Generous 2.4–5.5 second contemplative silence before the next droplet!
        cursor += beatSec * (2.6 + rng() * 2.8);
      }
    }

    // 6b. CONTEMPLATIVE ELECTRIC GUITAR GLAZE (Ambient clean neck-pickup swells & open-5th dyads)
    //     Long liquid chords & lingering single-note glazes swimming in stereo chorus & 5s echo!
    if (hasRig('electricGlaze') && (ci > 0 || mov.archetype === 'organic_house' || mov.archetype === 'gated_horizon')) {
      const glazeRoot = closestPitchInRange(chordPcs[0], 57, 50, 64);
      const glazeFifth = closestPitchInRange(chordPcs[2] ?? chordPcs[1], 64, 57, 70);
      const glazeTop = closestPitchInRange(chordPcs[3] ?? chordPcs[1], 69, 62, 74);

      // Slow glowing open-5th / add9 harmonic wash early in the chord pool
      const swellAt = t0 + beatSec * (1.5 + rng() * 1.0);
      if (swellAt < mov.end - 3.0) {
        out.push({
          at: swellAt,
          rig: 'electricGlaze',
          note: clampMidiToRig(glazeRoot, 'electricGlaze'),
          velocity: 0.42 * arcLift,
          holdSec: Math.min(6.2, chordDur * 0.52),
          pan: -0.24,
          role: 'counter',
        });
        out.push({
          at: swellAt + 0.14, // gentle arpeggiated roll into glassy harmonic fifth
          rig: 'electricGlaze',
          note: clampMidiToRig(glazeFifth, 'electricGlaze'),
          velocity: 0.38 * arcLift,
          holdSec: Math.min(6.0, chordDur * 0.50),
          pan: 0.28,
          role: 'counter',
        });
      }

      // Contemplative lingering high-string shimmer answer on the exhale half of the chord pool
      const answerAt = t0 + chordDur * 0.56 + rng() * beatSec * 0.8;
      if (!isCoda && answerAt < mov.end - 2.6) {
        out.push({
          at: answerAt,
          rig: 'electricGlaze',
          note: clampMidiToRig(glazeTop, 'electricGlaze'),
          velocity: 0.44 * arcLift,
          holdSec: Math.min(5.2, chordDur * 0.40),
          pan: 0.32,
          role: 'melody',
        });
        // Occasional tender descending resolution 1.5–2 beats later
        if (rng() < 0.62 && answerAt + beatSec * 2.0 < mov.end - 2.2) {
          out.push({
            at: answerAt + beatSec * 2.0,
            rig: 'electricGlaze',
            note: clampMidiToRig(glazeFifth, 'electricGlaze'),
            velocity: 0.34 * arcLift,
            holdSec: Math.min(4.6, chordDur * 0.32),
            pan: -0.18,
            role: 'melody',
          });
        }
      }
    }

    // 7. WARM SUL TASTO SOLO CELLO (Pure deep resonant sighs, NEVER busy, NEVER wobbly!)
    if (hasRig('cello') && !isIntro) {
      const cNote1 = closestPitchInRange(chordPcs[0], 48, 38, 57);
      const cNote2 = closestPitchInRange(chordPcs[2] ?? chordPcs[1], 52, 41, 59);
      out.push({
        at: t0 + 0.5,
        rig: 'cello',
        note: clampMidiToRig(cNote1, 'cello'),
        velocity: 0.44 * arcLift,
        holdSec: chordDur * 0.52,
        pan: -0.18,
        role: 'melody',
      });
      if (!isCoda && chordDur >= 8.0) {
        out.push({
          at: t0 + chordDur * 0.54,
          rig: 'cello',
          note: clampMidiToRig(cNote2, 'cello'),
          velocity: 0.40 * arcLift,
          holdSec: chordDur * 0.44,
          pan: -0.14,
          role: 'melody',
        });
      }
    }

    // 8. SOMA PHYSICAL-MODELING MEDITATIVE PERCUSSION & LOW-BPM ORGANIC HEARTBEAT
    //    Driven by real SOMA membrane physics (`somaHeartbeat` Shamanic Cedar Drum, `somaUdu` Clay
    //    Udu Vessel, `frameDrum` Brushed Ritual Frame) + optional warm `softPulse` sub-cushion.
    //    Strictly ZERO percussion in `deepNight`, `sleep`, and beatless Sound-Bath movements!
    const somaPitch = closestPitchInRange(rootPc, 40, 36, 47); // tuned right to the tonic key!
    if (grooveOn && (hasRig('somaHeartbeat') || hasRig('softPulse'))) {
      const totalBeats = chordBars * 4;
      for (let b = 0; b < totalBeats; b++) {
        const bt = t0 + b * beatSec;
        if (bt >= mov.end - 1.2) break;
        const playHit = mov.archetype === 'organic_house'
          ? true
          : (b % 2 === 0 || (u > 0.35 && u < 0.78));
        if (!playHit) continue;
        const accent = b % 4 === 0 ? 1.0 : 0.76;
        if (hasRig('somaHeartbeat')) {
          out.push({
            at: bt,
            rig: 'somaHeartbeat',
            note: somaPitch,
            velocity: (mov.archetype === 'organic_house' ? 0.52 : 0.46) * accent * arcLift,
            holdSec: 0.42,
            pan: 0,
            role: 'percussion',
          });
        }
        if (hasRig('softPulse')) {
          out.push({
            at: bt,
            rig: 'softPulse',
            note: 40,
            velocity: 0.38 * accent * arcLift, // warm sub-chest layer under the SOMA buckskin drum
            holdSec: 0.30,
            pan: 0,
            role: 'percussion',
          });
        }
      }
    }

    if (grooveOn && hasRig('somaUdu')) {
      // Watery Igbo Clay Udu Vessel: syncopated organic hand-percussion breathing across stereo space!
      const uduHi = closestPitchInRange((rootPc + 7) % 12, 54, 48, 60);
      const uduLo = closestPitchInRange(rootPc, 47, 42, 53);
      for (let bar = 0; bar < chordBars; bar++) {
        const bt = t0 + bar * barSec;
        if (bt + beatSec * 3.5 >= mov.end - 1.2) break;
        // Soft clay "bloop" on the offbeat of beat 2
        out.push({
          at: bt + beatSec * 1.5,
          rig: 'somaUdu',
          note: uduHi,
          velocity: 0.34 * arcLift,
          holdSec: 0.36,
          pan: 0.28,
          role: 'percussion',
        });
        // Deeper clay vessel breath on beat 4-and every bar (organic house flow!)
        if (bar % 2 === 0 || rng() < 0.65) {
          out.push({
            at: bt + beatSec * 3.5,
            rig: 'somaUdu',
            note: uduLo,
            velocity: 0.30 * arcLift,
            holdSec: 0.40,
            pan: -0.26,
            role: 'percussion',
          });
        }
      }
    }

    if (grooveOn && hasRig('frameDrum')) {
      // Whisper-soft brushed ritual vellum shimmer on meditative offbeats
      for (let bar = 0; bar < chordBars; bar++) {
        const bt = t0 + bar * barSec;
        if (bt + beatSec * 3.5 >= mov.end - 1.2) break;
        out.push({
          at: bt + beatSec * 1.5,
          rig: 'frameDrum',
          note: 48,
          velocity: 0.26 * arcLift,
          holdSec: 0.45,
          pan: 0.24,
          role: 'percussion',
        });
        if (bar % 2 === 1) {
          out.push({
            at: bt + beatSec * 3.5,
            rig: 'frameDrum',
            note: 52,
            velocity: 0.22 * arcLift,
            holdSec: 0.45,
            pan: -0.24,
            role: 'percussion',
          });
        }
      }
    }
  }
}

// ── Elevated states: the Velvet Groove and the Transcendence Session (2026-12-05) ──────────────
//
// Rhythmic, sultry, never EDM: no four-on-the-floor kick, no risers, no drops. The pulse is a felt
// SOMA heartbeat ("lub-dub"), the motion comes from a singing fretless line and syncopated clay
// udu, the colour from Rhodes and the analog pads, and the passion from the physical SaxCore tenor
// breathing short phrases with long held notes. The Transcendence Session is a chain of movements
// whose tempo steps up and back down (kindle → groove → transcend → descend), so every gated synth
// and echo re-syncs at each step and the climb is eased into rather than switched on.

const GROOVE_RIGS: Record<GrooveStage, ChannelRigId[]> = {
  // The Rhodes carries the harmony in the groove; an AURA pad under it doubled the cost for little.
  velvet:    ['tineRhodes', 'fretlessBass', 'somaHeartbeat', 'somaUdu', 'velvetSax', 'tibetanBowl'],
  kindle:    ['velvetPad', 'solinaStrings', 'warmSub', 'somaHeartbeat', 'crystalBowl', 'electricGlaze'],
  groove:    ['tineRhodes', 'fretlessBass', 'somaHeartbeat', 'somaUdu', 'velvetSax', 'crystalBowl'],
  transcend: ['gatedPad', 'voltaSeq', 'fretlessBass', 'somaHeartbeat', 'somaUdu', 'velvetSax', 'softPulse'],
  descend:   ['velvetPad', 'quartet', 'fretlessBass', 'somaHeartbeat', 'tibetanBowl', 'electricGlaze'],
};

const STAGE_LABEL: Record<GrooveStage, string> = {
  velvet: 'Velvet Groove', kindle: 'Kindling', groove: 'Finding the Groove', transcend: 'Transcendence', descend: 'Descent',
};

/** Bass bar patterns: [beat, tone, beats long, accent]. 'app' is a chromatic approach into the next
 *  chord's root (only on the last bar of a chord); elsewhere it plays the fifth. */
type BassTone = 'r' | '5' | '8' | 'b7' | 'app';
const BASS_PATTERNS: ReadonlyArray<ReadonlyArray<[number, BassTone, number, number]>> = [
  [[0, 'r', 1.5, 1], [1.5, '5', 0.5, 0.7], [2.5, 'r', 1, 0.8], [3.5, 'app', 0.5, 0.6]],
  [[0, 'r', 0.75, 1], [0.75, 'r', 0.25, 0.45], [2, 'b7', 1, 0.75], [3, '5', 0.75, 0.7], [3.75, 'app', 0.25, 0.5]],
  [[0, 'r', 2.5, 1], [2.5, '5', 0.5, 0.65], [3, '8', 1, 0.7]],
];

/** Sax phrase rhythms over two bars: [beat, beats long]. Space first, a long note to finish. */
const SAX_RHYTHMS: ReadonlyArray<ReadonlyArray<[number, number]>> = [
  [[0.5, 0.5], [1, 0.5], [1.5, 1.5], [3.5, 0.5], [4, 3]],
  [[0, 1.5], [1.5, 0.5], [2, 0.5], [2.5, 1.5], [4.5, 2.5]],
  [[1, 0.75], [1.75, 0.25], [2, 2], [5, 2]],
  [[0, 3], [3.5, 0.5], [4, 0.5], [4.5, 2.5]],
];

/** Returns the chord pitch classes bar by bar (the chart the composer council reads). */
function renderGroove(mov: ScoreMovement, rng: () => number, out: ScoreEvent[]): number[][] {
  const stage = mov.stage ?? 'velvet';
  const scale = healingScaleFor(mov.mode);
  const prog = pick(rng, scale.progressions);
  const beat = 60 / mov.bpm;
  const bar = beat * 4;
  const chordBars = stage === 'kindle' || stage === 'descend' ? 4 : 2;
  const chordDur = bar * chordBars;
  const total = mov.end - mov.at;
  const numChords = Math.max(2, Math.floor((total - 1.0) / chordDur));
  const has = (r: ChannelRigId) => mov.rigs.includes(r);
  const bassPat = pick(rng, BASS_PATTERNS);
  const minor = mov.mode === 'dorian' || mov.mode === 'aeolian' || mov.mode === 'phrygian';
  const pent = minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
  const push = (e: ScoreEvent) => { if (e.at < mov.end - 0.6) out.push(e); };
  let saxIdx = 2;                                  // walk position on the pentatonic, tenor middle
  const chart: number[][] = [];

  for (let ci = 0; ci < numChords; ci++) {
    const t0 = mov.at + ci * chordDur;
    if (t0 >= mov.end - 1.5) break;
    const u = ci / Math.max(1, numChords - 1);
    const chord = prog[ci % prog.length];
    const next = prog[(ci + 1) % prog.length];
    const rootPc = (mov.tonicPc + chord.root) % 12;
    const nextRootPc = (mov.tonicPc + next.root) % 12;
    // Voicing: drop a major 7th above the root — over the singing bass it sits a semitone off the
    // root (the composer council flags it as a rub on every strong beat). 9ths, 6ths and minor 7ths
    // stay: that is the sultry colour.
    const pcs = [...new Set(chord.tones.map((s) => (mov.tonicPc + s) % 12))].filter((pc) => (pc - rootPc + 12) % 12 !== 11);
    for (let b = 0; b < chordBars; b++) chart.push(pcs);
    const last = ci === numChords - 1;
    // Each step has its own swell: the climb rises inside a stage, the descent falls.
    const lift = stage === 'kindle' ? 0.62 + u * 0.22
      : stage === 'descend' ? 0.86 - u * 0.3
      : stage === 'transcend' ? 0.9 + Math.sin(u * Math.PI) * 0.1
      : 0.8 + Math.sin(u * Math.PI) * 0.1;

    const padNotes = [
      closestPitchInRange(pcs[0], 50, 46, 56),
      closestPitchInRange(pcs[2] ?? pcs[1], 57, 53, 63),
      closestPitchInRange(pcs[1], 62, 58, 67),
      ...(pcs[3] !== undefined ? [closestPitchInRange(pcs[3], 66, 60, 70)] : []),
    ];

    // Harmony beds
    if (has('velvetPad')) padNotes.slice(0, 3).forEach((n, i) => push({ at: t0 + i * 0.08, rig: 'velvetPad', note: clampMidiToRig(n, 'velvetPad'), velocity: 0.4 * lift, holdSec: chordDur - 0.15, pan: (i - 1) * 0.22, role: 'pad' }));
    if (has('gatedPad')) padNotes.forEach((n, i) => push({ at: t0 + i * 0.04, rig: 'gatedPad', note: clampMidiToRig(n, 'gatedPad'), velocity: (i === 0 ? 0.52 : 0.44) * lift, holdSec: chordDur - 0.1, pan: i % 2 ? 0.18 : -0.18, role: 'pad' }));
    if (has('solinaStrings') && u > 0.4) padNotes.slice(1, 3).forEach((n, i) => push({ at: t0 + 0.3 + i * 0.1, rig: 'solinaStrings', note: clampMidiToRig(n + 12, 'solinaStrings'), velocity: 0.3 * lift, holdSec: chordDur * 0.9, pan: i ? 0.3 : -0.3, role: 'pad' }));
    if (has('quartet')) padNotes.slice(0, 3).forEach((n, i) => push({ at: t0 + 0.2 + i * 0.05, rig: 'quartet', note: clampMidiToRig(n, 'quartet'), velocity: 0.32 * lift, holdSec: chordDur * 0.95, pan: [-0.2, 0.1, 0.25][i], role: 'harmony' }));

    // Rhodes comp: the chord on the one, and a soft anticipation on the "4-and" of the second bar.
    if (has('tineRhodes')) {
      for (let b = 0; b < chordBars; b += 2) {
        const at = t0 + b * bar;
        padNotes.slice(0, 3).forEach((n, i) => push({ at: at + i * 0.05, rig: 'tineRhodes', note: clampMidiToRig(n + (i === 2 ? 12 : 0), 'tineRhodes'), velocity: (0.42 - i * 0.03) * lift, holdSec: bar * 1.4, pan: -0.2 + i * 0.2, role: 'harmony' }));
        if (rng() < 0.7) padNotes.slice(1, 3).forEach((n, i) => push({ at: at + bar + beat * 3.5 + i * 0.03, rig: 'tineRhodes', note: clampMidiToRig(n, 'tineRhodes'), velocity: 0.3 * lift, holdSec: beat * 0.9, pan: 0.1 * (i ? 1 : -1), role: 'harmony' }));
      }
    }

    // Bass: long roots while kindling, the singing fretless line once the groove is in.
    if (has('warmSub')) push({ at: t0, rig: 'warmSub', note: clampMidiToRig(closestPitchInRange(rootPc, 38, 33, 45), 'warmSub'), velocity: 0.46 * lift, holdSec: chordDur - 0.1, pan: 0, role: 'bass' });
    if (has('fretlessBass')) {
      const root = closestPitchInRange(rootPc, 38, 33, 45);
      const sparse = stage === 'descend' && u > 0.5;
      for (let b = 0; b < chordBars; b++) {
        const bt = t0 + b * bar;
        for (const [off, tone, len, acc] of bassPat) {
          if (sparse && off > 0) continue;
          let n = root;
          if (tone === '5') n = closestPitchInRange((rootPc + 7) % 12, root + 7, 33, 50);
          else if (tone === '8') n = root + 12 <= 52 ? root + 12 : root;
          else if (tone === 'b7') n = closestPitchInRange((rootPc + (minor ? 10 : 10)) % 12, root + 10, 33, 50);
          else if (tone === 'app') n = b === chordBars - 1 ? closestPitchInRange((nextRootPc + 11) % 12, root, 32, 50) : closestPitchInRange((rootPc + 7) % 12, root + 7, 33, 50);
          push({ at: bt + off * beat, rig: 'fretlessBass', note: clampMidiToRig(n, 'fretlessBass'), velocity: 0.5 * acc * lift, holdSec: len * beat * 0.92, pan: 0, role: 'bass' });
        }
      }
    }

    // The heartbeat. "Lub-dub" (a hit and a softer one just after) is the pulse; how often it beats
    // is the climb: once a bar → twice → every beat at the peak → back down.
    if (has('somaHeartbeat')) {
      const heartPitch = closestPitchInRange(rootPc, 40, 36, 47);
      const beatsOn: number[] =
        stage === 'kindle' ? (u < 0.5 ? [0] : [0, 2])
        : stage === 'transcend' ? [0, 1, 2, 3]
        : stage === 'descend' ? (last ? [] : u < 0.5 ? [0, 2] : [0])
        : [0, 2];
      for (let b = 0; b < chordBars; b++) {
        for (const k of beatsOn) {
          const at = t0 + b * bar + k * beat;
          const strong = k === 0 || k === 2;
          push({ at, rig: 'somaHeartbeat', note: heartPitch, velocity: (strong ? 0.5 : 0.34) * lift, holdSec: 0.4, pan: 0, role: 'percussion' });
          if (strong) push({ at: at + beat * 0.3, rig: 'somaHeartbeat', note: heartPitch, velocity: 0.28 * lift, holdSec: 0.3, pan: 0, role: 'percussion' });
          if (strong && has('softPulse')) push({ at, rig: 'softPulse', note: 40, velocity: 0.32 * lift, holdSec: 0.28, pan: 0, role: 'percussion' });
        }
      }
    }

    // Clay udu: the syncopation that makes it sway.
    if (has('somaUdu') && !(stage === 'velvet' && ci === 0)) {
      const hi = closestPitchInRange((rootPc + 7) % 12, 54, 48, 60);
      const lo = closestPitchInRange(rootPc, 47, 42, 53);
      for (let b = 0; b < chordBars; b++) {
        const bt = t0 + b * bar;
        push({ at: bt + beat * 1.5, rig: 'somaUdu', note: hi, velocity: 0.32 * lift, holdSec: 0.36, pan: 0.28, role: 'percussion' });
        if (b % 2 === 1 || rng() < 0.55) push({ at: bt + beat * 3.5, rig: 'somaUdu', note: lo, velocity: 0.28 * lift, holdSec: 0.4, pan: -0.26, role: 'percussion' });
        if (stage === 'transcend' && rng() < 0.5) push({ at: bt + beat * 2.75, rig: 'somaUdu', note: hi, velocity: 0.2 * lift, holdSec: 0.3, pan: 0.32, role: 'percussion' });
      }
    }

    // VOLTA sequence at the peak: dotted-eighth chord tones, breathing (a quarter of steps rest).
    if (has('voltaSeq') && !last) {
      const pool = [closestPitchInRange(pcs[0], 60, 55, 66), closestPitchInRange(pcs[1], 63, 57, 69), closestPitchInRange(pcs[2] ?? pcs[0], 67, 60, 72), closestPitchInRange(pcs[3] ?? pcs[1], 70, 62, 74)].sort((a, b) => a - b);
      const pat = [0, 2, 1, 3, 2, 0, 3, 1];
      const step = beat * 0.75;
      const steps = Math.floor((chordDur - 0.3) / step);
      for (let s = 0; s < steps; s++) {
        if (rng() < 0.28) continue;
        const wave = 0.5 + 0.5 * Math.sin((s / steps) * Math.PI * 2 - Math.PI / 2);
        push({ at: t0 + s * step, rig: 'voltaSeq', note: clampMidiToRig(pool[pat[s % pat.length]], 'voltaSeq'), velocity: (0.26 + wave * 0.14) * lift, holdSec: step * 0.9, pan: Math.sin(s * 0.7) * 0.4, role: 'arp' });
      }
    }

    // Kindling and the descent: a bowl to mark the chord, a guitar glaze swelling in the air.
    if (has('crystalBowl')) push({ at: t0 + 0.15, rig: 'crystalBowl', note: clampMidiToRig(closestPitchInRange(pcs[0], 60, 53, 72), 'crystalBowl'), velocity: 0.42 * lift, holdSec: Math.min(12, chordDur * 0.9), pan: ci % 2 ? 0.3 : -0.3, role: 'counter' });
    if (has('tibetanBowl')) push({ at: t0 + 0.2, rig: 'tibetanBowl', note: clampMidiToRig(closestPitchInRange(rootPc, 52, 45, 62), 'tibetanBowl'), velocity: 0.46 * lift, holdSec: Math.min(11, chordDur * 0.9), pan: ci % 2 ? -0.26 : 0.26, role: 'counter' });
    if (has('electricGlaze')) {
      const g1 = closestPitchInRange(pcs[0], 57, 50, 64), g2 = closestPitchInRange(pcs[2] ?? pcs[1], 64, 57, 70);
      const at = t0 + beat * (1.5 + rng());
      push({ at, rig: 'electricGlaze', note: clampMidiToRig(g1, 'electricGlaze'), velocity: 0.38 * lift, holdSec: Math.min(6, chordDur * 0.5), pan: -0.24, role: 'counter' });
      push({ at: at + 0.14, rig: 'electricGlaze', note: clampMidiToRig(g2, 'electricGlaze'), velocity: 0.34 * lift, holdSec: Math.min(6, chordDur * 0.48), pan: 0.28, role: 'counter' });
    }

    // The sax: call and space. Plays every other two-bar phrase in the groove, more at the peak,
    // a couple of long sighs on the way down; every phrase lands on a chord tone and holds it.
    if (has('velvetSax') && ci > 0) {
      for (let ph = 0; ph < chordBars; ph += 2) {
        const play = stage === 'transcend' ? rng() < 0.85 : stage === 'descend' ? (u < 0.5 && ph === 0 && rng() < 0.6) : (ci + ph / 2) % 2 === 1 || rng() < 0.25;
        if (!play) continue;
        const rhythm = stage === 'descend' ? [[0, 2], [2.5, 5]] as const : pick(rng, SAX_RHYTHMS);
        const p0 = t0 + ph * bar;
        const climb = stage === 'transcend' ? 1 : 0;
        rhythm.forEach(([off, len], i) => {
          const isLast = i === rhythm.length - 1;
          saxIdx = Math.max(0, Math.min(9, saxIdx + (rng() < 0.5 + climb * 0.08 ? 1 : -1) * (rng() < 0.3 ? 2 : 1)));
          const deg = pent[saxIdx % 5] + 12 * Math.floor(saxIdx / 5);
          // Tenor chest voice, G3–A#4: low enough to be warm, inside the council's melody range.
          let n = 48 + mov.tonicPc + deg;
          if (isLast) n = closestPitchInRange(pcs[saxIdx % 2 === 0 ? 0 : (pcs[2] !== undefined ? 2 : 1)], n, 55, 70);
          while (n > 70) n -= 12;
          while (n < 55) n += 12;
          const accent = isLast ? 0.92 : 0.8 + rng() * 0.1;
          // A physical reed: below ~0.6 the SaxCore is under-blown and the tone wavers like a player out of
          // breath (measured 7% level wobble at 0.4 vs 2.5% at 0.62). Phrase shape rides on top of a full blow.
          push({ at: p0 + off * beat + (rng() - 0.5) * 0.03, rig: 'velvetSax', note: clampMidiToRig(n, 'velvetSax'), velocity: 0.6 + 0.16 * accent * lift, holdSec: len * beat * (isLast ? 0.98 : 0.9), pan: 0.12, role: 'melody' });
        });
      }
    }
  }
  return chart;
}

/**
 * Monk tones for the deep movements: a kargyraa (or overtone) voice on the tonic, sung on the
 * EXHALE and held through it — chanting on the out-breath is how chant-based practice lengthens the
 * exhale. One breath sung, two or three left silent, so it never becomes a drone.
 */
function renderMonkChant(mov: ScoreMovement, rng: () => number, stateAt: (t: number) => SessionState, out: ScoreEvent[]): void {
  const rig: ChannelRigId = mov.rigs.includes('overtoneChant') ? 'overtoneChant' : 'monkChant';
  if (!mov.rigs.includes(rig)) return;
  const note = clampMidiToRig(closestPitchInRange(mov.tonicPc, 38, 33, 43), rig);
  let t = mov.at + 12;
  while (t < mov.end - 12) {
    const s = stateAt(t);
    const B = Math.max(5, s.breathRate);
    const toExhale = ((0.4 - s.breathPhase + 1) % 1) * B;   // next exhale start (inhale = first 40%)
    const at = t + toExhale;
    if (at >= mov.end - 10) break;
    out.push({ at, rig, note, velocity: 0.42 + rng() * 0.06, holdSec: B * 0.6 * 0.92, pan: 0, role: 'pad' });
    // Now and then the fifth answers on the next exhale, as a second monk would.
    if (rng() < 0.3 && at + B < mov.end - 10) out.push({ at: at + B, rig, note: clampMidiToRig(note + 7, rig), velocity: 0.34, holdSec: B * 0.55, pan: 0.1, role: 'pad' });
    t = at + B * (2.4 + rng() * 1.2);
  }
}

/**
 * Vocal stems (docs/endless-hour/vocal-stems.md): the monk chant placed above is sung by the Plajah
 * singer's recorded stems (om / hum / ah) instead of CANTUS, which stays on each event as the
 * fallback; overtone movements keep CANTUS. In the Turn, now and then, one wordless run.
 * Uses its own seeded RNG so the rest of the score is exactly what it was without stems.
 */
function placeVocalStems(mov: ScoreMovement, seed: number, stateAt: (t: number) => SessionState, out: ScoreEvent[], turnBowlAt: number | null, budget: { runs: number }): void {
  const rng = mulberry32((seed ^ 0x5717e) + mov.index * 0x9e37);
  const mine = out.filter((e) => e.rig === 'monkChant' && e.at >= mov.at && e.at < mov.end).sort((a, b) => a.at - b.at);
  const chorale = mov.archetype === 'sacred_chorale';
  mine.forEach((e, i) => {
    const kind: StemKind = chorale ? (rng() < 0.55 ? 'ah' : 'om') : (rng() < 0.5 ? 'om' : rng() < 0.6 ? 'hum' : 'ah');
    const B = Math.max(5, stateAt(e.at).breathRate);
    const next = mine[i + 1];
    // the schola holds a whole deep breath now and then (nothing else sung over it)
    const hold = e.velocity > 0.4 && B >= 10.5 && (!next || next.at > e.at + 12.5) && rng() < 0.2;
    const pick = pickStem(kind, e.note % 12, hold ? 2 : 1, rng);
    e.rig = 'vocalStem';
    e.fallback = 'monkChant';
    e.stem = pick.id;
    e.stemSemis = pick.semis;
    e.note = pick.midi;
    if (hold) e.holdSec = Math.min(11.4, B * 0.95);
  });
  if (mine.length && !mov.rigs.includes('vocalStem')) mov.rigs.push('vocalStem');

  // A wordless run in the Turn: at most one per movement (two per score), on an exhale, clear of the struck bowl.
  const lo = mov.at + 10, hi = mov.end - 16;
  if (budget.runs <= 0 || hi <= lo || rng() >= 0.35) return;
  let t = lo + rng() * (hi - lo);
  const s = stateAt(t);
  if (s.phase !== 'turn') return;
  const B = Math.max(5, s.breathRate);
  t += ((0.4 - s.breathPhase + 1) % 1) * B;   // next exhale
  if (t >= hi) return;
  if (turnBowlAt !== null && Math.abs(t - turnBowlAt) < 15) return;
  if (out.some((e) => (e.rig === 'vocalStem' || e.rig === 'monkChant' || e.rig === 'overtoneChant') && Math.abs(e.at - t) < 10)) return;
  const pick = pickStem(runKindForMode(mov.mode), mov.tonicPc, B >= 10.5 && rng() < 0.4 ? 2 : 1, rng);
  const def = VOCAL_STEM_BY_ID.get(pick.id)!;
  out.push({ at: t, rig: 'vocalStem', note: pick.midi, velocity: 0.4, holdSec: stemSungSec(def) + 0.2, pan: 0.08, role: 'melody', stem: pick.id, stemSemis: pick.semis });
  budget.runs--;
  if (!mov.rigs.includes('vocalStem')) mov.rigs.push('vocalStem');
}

/**
 * The composer council on an elevated movement's written parts (sax melody, fretless bass, Rhodes
 * comp, VOLTA line): the same critique + repair the Chora band uses — out-of-mode notes, range,
 * rubs against the other parts — then its findings go into the talk feed.
 */
function councilPass(mov: ScoreMovement, chart: number[][], events: ScoreEvent[], talk: TalkLine[]): void {
  const beat = 60 / mov.bpm;
  const SEAT: Partial<Record<ChannelRigId, PartRole>> = { velvetSax: 'melody', fretlessBass: 'bass', tineRhodes: 'harmony', voltaSeq: 'counter-melody' };
  const mine = events.filter((e) => e.at >= mov.at && e.at < mov.end);
  const byRig = new Map<ChannelRigId, ScoreEvent[]>();
  for (const e of mine) if (SEAT[e.rig]) { const l = byRig.get(e.rig) ?? []; l.push(e); byRig.set(e.rig, l); }
  if (!byRig.size) return;
  for (const l of byRig.values()) l.sort((a, b) => a.at - b.at);
  const toBeat = (sec: number) => (sec - mov.at) / beat;
  const scaleId = mov.mode === 'ionian' ? 'major' : mov.mode === 'aeolian' ? 'minor' : mov.mode;
  const scale = scalePitchClasses(mov.tonicPc, scaleId);
  const totalBars = Math.max(1, Math.ceil(toBeat(mov.end) / 4));
  const ctx = {
    song: { title: mov.title, key: `${pcName(mov.tonicPc)} ${mov.mode}`, scaleTones: scale.map((on: boolean, pc: number) => (on ? pcName(pc) : '')).filter(Boolean).join(' '), keyPc: mov.tonicPc, scaleId, tempo: String(mov.bpm), meter: '4/4', sections: [], totalBars },
    region: { startBar: 1, endBar: totalBars, beats: totalBars * 4, seconds: mov.end - mov.at },
    bars: Array.from({ length: totalBars }, (_, k) => ({ bar: k + 1, at: k * 4, beats: 4, sig: '4/4', inRegion: true, chordPcs: chart[Math.min(k, chart.length - 1)] ?? [mov.tonicPc] })),
    tracks: mine.filter((e) => !SEAT[e.rig] && e.role !== 'percussion').length
      ? [{ id: 'composer:beds', name: 'the pads', kind: 'instrument' as const, notes: mine.filter((e) => !SEAT[e.rig] && e.role !== 'percussion').map((e) => [toBeat(e.at), e.holdSec / beat, e.note, Math.round(e.velocity * 127)]) }]
      : [],
    lyrics: [],
    request: { description: '', startBeats: 0, endBeats: totalBars * 4, targets: [], targetLabels: [] },
  } as unknown as ComposeContext;
  const parts: ComposedPart[] = [...byRig].map(([rig, list]) => ({
    target: rig, name: CHANNEL_RIGS[rig].name, role: SEAT[rig]!, instrument: 'onda', intent: '',
    notes: list.map((e) => ({ start: toBeat(e.at), length: e.holdSec / beat, pitch: e.note, velocity: Math.round(e.velocity * 127) })),
  }));
  const comp: Composition = { brief: '', lyricReading: '', parts, critique: '' };
  let issues: Array<{ target: string; message: string }> = [];
  let fixes: Array<{ target: string; message: string }> = [];
  try {
    issues = critiqueComposition(comp, ctx).filter((i) => !/only spans/.test(i.message));
    const repaired = repairComposition(comp, ctx);
    fixes = repaired.fixes;
    // Write the repaired pitches back (the council only moves pitches, never times).
    for (const p of repaired.composition.parts) {
      const list = byRig.get(p.target as ChannelRigId);
      if (!list || list.length !== p.notes.length) continue;
      [...p.notes].sort((a, b) => a.start - b.start).forEach((n, i) => { list[i].note = clampMidiToRig(Math.round(n.pitch), list[i].rig); });
    }
  } catch (err) { if (process?.env?.EH_DEBUG) console.warn("[council]", mov.stage, err); return; /* the council is advisory; the score stands */ }
  const name = (rig: string) => CHANNEL_RIGS[rig as ChannelRigId]?.performer.split(' ')[0] ?? rig;
  talk.push({
    at: mov.at + 1.5, kind: 'council', who: 'Composer council',
    text: !issues.length && !fixes.length
      ? `${STAGE_LABEL[mov.stage ?? 'velvet']}: clean take — in ${mov.mode}, in range, no rubs.`
      : [issues.length ? `Heard ${issues.slice(0, 2).map((i) => `${name(i.target)}: ${i.message}`).join(' ')}` : '', fixes.length ? `Fixed: ${fixes.slice(0, 2).map((f) => `${name(f.target)} — ${f.message}`).join('; ')}.` : ''].filter(Boolean).join(' '),
  });
}

// ── Agentic Composer Council Audit (Guarantees Zero Clashes, Zero Shrill Highs!) ──

function auditAndPolishScore(events: ScoreEvent[], movements: ScoreMovement[], talk: TalkLine[]): void {
  let clampedHighs = 0;
  let repairedRubs = 0;
  let duckedComp = 0;

  // 1. Strict instrument register & global E5 (MIDI 76) ceiling enforcement
  for (const e of events) {
    if (e.role === 'percussion') continue;
    const spec = CHANNEL_RIGS[e.rig];
    const ceil = Math.min(76, spec.ceiling);
    if (e.note > ceil || e.note < spec.floor) {
      let n = e.note;
      while (n > ceil) n -= 12;
      while (n < spec.floor) n += 12;
      e.note = n;
      clampedHighs++;
    }
  }

  // 2. Zero minor-2nd rubs between singing bowls/melody droplets and simultaneous pads/arps
  // The elevated movements' written parts went through the composer council's critique + repair
  // (councilPass); a blind semitone nudge here would push their chords out of the mode.
  const elevated = movements.filter((m) => m.stage);
  const inElevated = (t: number) => elevated.some((m) => t >= m.at && t < m.end);
  const melodies = events.filter((e) => (e.role === 'melody' || e.rig === 'crystalBowl' || e.rig === 'tibetanBowl') && !inElevated(e.at));
  for (const m of melodies) {
    const mPc = ((m.note % 12) + 12) % 12;
    for (const other of events) {
      if (other === m || other.role === 'percussion' || other.role === 'bass') continue;
      if (other.at > m.at + 0.35 || other.at + other.holdSec < m.at - 0.15) continue;
      const oPc = ((other.note % 12) + 12) % 12;
      const diff = Math.min((oPc - mPc + 12) % 12, (mPc - oPc + 12) % 12);
      if (diff === 1 && other.role !== 'melody' && other.rig === 'vocalStem') {
        // A sung stem moves by repitching the sample, never more than two semitones from its take.
        const semis = (other.stemSemis ?? 0) - 1;
        if (semis >= -2 && other.note - 1 >= CHANNEL_RIGS.vocalStem.floor) { other.stemSemis = semis; other.note -= 1; repairedRubs++; }
      } else if (diff === 1 && other.role !== 'melody') {
        // Resolve minor-2nd clash cleanly by shifting the accompanying voice to the open 5th or unison!
        other.note = clampMidiToRig(other.note - 1, other.rig);
        repairedRubs++;
      } else if (Math.abs(other.at - m.at) < 0.08 && other.role === 'arp') {
        other.velocity *= 0.85;
        duckedComp++;
      }
    }
  }

  const notes: string[] = [];
  if (clampedHighs > 0) notes.push(`folded ${clampedHighs} notes cleanly inside warm register ceilings`);
  if (repairedRubs > 0) notes.push(`resolved ${repairedRubs} minor-2nd harmonic rubs to pure open resonance`);
  if (duckedComp > 0) notes.push(`softened ${duckedComp} arp notes under bowl blooms`);
  if (notes.length > 0 && movements.length > 0) {
    talk.push({
      at: movements[0].at + 2.0,
      kind: 'council',
      who: 'Composer council',
      text: notes.join('; ') + '.',
    });
  }
}

// ── Public Entry Point: Compose Complete Long-Form Score ─────────────────────

export function composeEndlessScore(opts: ComposeScoreOptions): EndlessScore {
  const { seed, durationSec, stateAt, intention, inflection } = opts;
  const rng = mulberry32(seed ^ 0x9e3779b9);

  const daypart: Daypart = opts.daypart ?? 'day';
  const profile = DAYPART_PROFILES[daypart];
  // Strictly ZERO percussion/pulse during deepNight or sleep intention!
  const allowPulse = profile.allowPulse && intention !== 'sleep';

  // Pick home key (honour Inflection Point song key when strong)
  const infStrong = (inflection?.strength ?? 0) > 0.25 && inflection?.song;
  const warmTonics = [0, 2, 5, 7, 9, 10]; // C, D, F, G, A, Bb — resonant singing-bowl keys!
  let tonicPc = infStrong ? ((inflection!.song!.key % 12) + 12) % 12 : pick(rng, warmTonics);
  const baseMode: ModeName = pick(rng, profile.modes);

  const movements: ScoreMovement[] = [];
  const events: ScoreEvent[] = [];
  const talk: TalkLine[] = [];

  // ── The plan ──
  // Most of the hour is the baseline score: connected ~3.3-minute movements. Two windows are carved
  // out for the elevated states, both only where a pulse is allowed (never deep night or sleep):
  //   • a Velvet Groove lift at the end of Settling (two steps, ~78 → ~88 BPM), and
  //   • the Transcendence Session over the Turn: kindle → groove → transcend → descend, its tempo
  //     stepping from just above the still pace up to the peak and back down, the key held through.
  interface Seg { at: number; end: number; arch?: MovementArchetype; stage?: GrooveStage; bpm?: number; mode?: ModeName; tonic?: number }
  const elevated: Seg[] = [];
  const sk = Math.max(0.45, Math.min(1, durationSec / 3600));
  const firstAt = (ph: ArcPhase): number | null => { for (let t = 0; t < durationSec; t += 5) if (stateAt(t).phase === ph) return t; return null; };
  const depthAt = firstAt('depth');
  const turnAt = firstAt('turn');
  // The Turn's single struck bowl: no wordless run shares its moment.
  const runBudget = { runs: 2 };
  let turnBowlAt: number | null = null;
  if (turnAt !== null) for (let t = turnAt; t < durationSec; t += 2) if (stateAt(t).turned) { turnBowlAt = t; break; }
  const groovyMode = (m: ModeName): ModeName => (m === 'aeolian' ? 'aeolian' : 'dorian');
  const liftMode: ModeName = intention === 'release' ? groovyMode(baseMode) : 'mixolydian';
  const peakBpm = profile.pulseBpmRange[1] + 12;
  const stillTop = profile.stillBpmRange[1];
  if (allowPulse && durationSec >= 900 && depthAt !== null) {
    const len = 95 * sk;
    const end = depthAt + 20 * sk;                       // eases over the threshold into Depth
    const at = end - 2 * len;
    if (at > durationSec * 0.12) {
      const mode = groovyMode(baseMode);
      const tonic = (tonicPc + 5) % 12;
      elevated.push({ at, end: at + len, arch: 'velvet_groove', stage: 'velvet', bpm: profile.pulseBpmRange[0] + 2, mode, tonic });
      elevated.push({ at: at + len, end, arch: 'velvet_groove', stage: 'velvet', bpm: profile.pulseBpmRange[1] + 4, mode, tonic });
    }
  }
  if (allowPulse && durationSec >= 900 && turnAt !== null) {
    const steps: Array<[GrooveStage, number, number]> = [   // stage, seconds (for a 60-min hour), bpm
      ['kindle', 80, stillTop + 10], ['kindle', 80, stillTop + 18],
      ['groove', 95, Math.round((stillTop + 18 + peakBpm) / 2) - 4], ['groove', 95, peakBpm - 8],
      ['transcend', 100, peakBpm - 2], ['transcend', 100, peakBpm],
      ['descend', 70, peakBpm - 14], ['descend', 70, stillTop + 14],
    ];
    const lead = (80 + 80 + 95 + 95) * sk;               // the peak arrives as the Turn does
    let at = Math.max(durationSec * 0.35, turnAt - lead);
    const tonic = tonicPc;
    steps.forEach(([stage, sec, bpm], k) => {
      const end = Math.min(durationSec - 30, at + sec * sk);
      if (end - at < 20) return;
      const mode = stage === 'transcend' && k === 5 ? liftMode : stage === 'descend' ? liftMode : groovyMode(baseMode);
      elevated.push({ at, end, arch: 'transcendence', stage, bpm, mode, tonic });
      at = end;
    });
  }
  // Fill the gaps around the elevated windows with baseline movements.
  const segs: Seg[] = [];
  const fill = (from: number, to: number) => {
    const gap = to - from;
    if (gap < 30) { if (segs.length && gap > 0) segs[segs.length - 1].end = to; return; }
    const n = Math.max(1, Math.round(gap / (durationSec <= 420 ? Math.max(90, durationSec / 2) : 200)));
    for (let k = 0; k < n; k++) segs.push({ at: from + (gap * k) / n, end: from + (gap * (k + 1)) / n });
  };
  let cursor = 0;
  for (const e of elevated) { fill(cursor, e.at); segs.push(e); cursor = e.end; }
  fill(cursor, durationSec);

  // Circle-of-fifths gentle key drift between movements (keeps long hours deeply fresh!)
  const keyShifts = [0, 7, 5, 0, 10, 5, 7];
  let baselineIdx = 0;

  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const at = i === 0 ? 0.25 : seg.at;
    const end = Math.min(durationSec, seg.end);
    const midState = stateAt((at + end) * 0.5);
    const phase: ArcPhase = midState.phase;

    let arch: MovementArchetype;
    if (seg.arch) {
      arch = seg.arch;
    } else if (!allowPulse) {
      arch = profile.archetypes[baselineIdx % profile.archetypes.length];
    } else if (phase === 'turn') {
      arch = 'transcendent_lift';
    } else if (phase === 'depth') {
      arch = baselineIdx % 2 === 0 ? 'sound_bath' : 'sacred_chorale';
    } else if (phase === 'return') {
      arch = 'sound_bath';
    } else {
      arch = profile.archetypes[baselineIdx % profile.archetypes.length];
    }

    const movMode: ModeName = seg.mode ?? (arch === 'transcendent_lift'
      ? 'lydian'
      : arch === 'sacred_chorale'
        ? (rng() < 0.6 ? 'dorian' : 'aeolian')
        : profile.modes[(i + Math.floor(rng() * profile.modes.length)) % profile.modes.length]);

    const movTonic = seg.tonic ?? (tonicPc + keyShifts[baselineIdx % keyShifts.length]) % 12;
    const pulsed = (isPulsedArchetype(arch) && allowPulse) || !!seg.stage;
    const [bMin, bMax] = pulsed ? profile.pulseBpmRange : profile.stillBpmRange;
    const bpm = seg.bpm ?? Math.round(bMin + rng() * (bMax - bMin));

    const rigs = seg.stage ? [...GROOVE_RIGS[seg.stage]] : rigsForArchetype(arch, allowPulse, rng);
    const title = `${pick(rng, ADJECTIVES)} ${pick(rng, NOUNS)}`;
    const gateDepth = seg.stage === 'transcend'
      ? 0.74 + (bpm >= peakBpm ? 0.1 : 0.04)
      : arch === 'gated_horizon'
        ? 0.80 + rng() * 0.08
        : arch === 'transcendent_lift'
          ? 0.72 + rng() * 0.10
          : 0.0;
    const gateRate = arch === 'gated_horizon' ? 0.50 : 0.46;
    const brightness = Math.max(
      0.18,
      Math.min(0.68, profile.brightness + (arch === 'transcendent_lift' || seg.stage === 'transcend' ? 0.12 : arch === 'sound_bath' ? -0.06 : seg.stage ? 0.04 : 0)),
    );
    const reverbRt60 = Math.max(4.0, Math.min(5.8, profile.reverbRt60 + (seg.stage ? -0.6 : pulsed ? -0.3 : 0.5)));

    const label = seg.stage
      ? `${ARCHETYPE_LABEL[arch]} · ${STAGE_LABEL[seg.stage]} · ${pcName(movTonic)} ${movMode} · ${bpm} BPM`
      : `${ARCHETYPE_LABEL[arch]} · ${title} · ${pcName(movTonic)} ${movMode}`;

    const mov: ScoreMovement = {
      id: `mov-${i}-${(seed >>> 0).toString(36)}`,
      index: i,
      at,
      end,
      archetype: arch,
      title: seg.stage ? STAGE_LABEL[seg.stage] : title,
      mode: movMode,
      tonicPc: movTonic,
      bpm,
      rigs,
      gateDepth,
      gateRate,
      brightness,
      reverbRt60,
      label,
      originalTheme: true,
      ...(seg.stage ? { stage: seg.stage } : {}),
    };
    movements.push(mov);
    if (!seg.stage) baselineIdx++;

    const rigNames = rigs.map((r) => CHANNEL_RIGS[r].name).join(', ');
    talk.push({
      at,
      kind: 'composer',
      who: 'Composer',
      text: seg.stage
        ? `${ARCHETYPE_LABEL[arch]} — ${STAGE_LABEL[seg.stage]} in ${pcName(movTonic)} ${movMode} at ${bpm} BPM. Scored for ${rigNames}.`
        : `${ARCHETYPE_LABEL[arch]} · "${title}" in ${pcName(movTonic)} ${movMode} (${bpm} BPM${pulsed ? ', soft meditative pulse' : ', beatless sound healing'}). Scored for ${rigNames}.`,
    });

    if (seg.stage) {
      const chart = renderGroove(mov, rng, events);
      councilPass(mov, chart, events, talk);
    } else {
      renderMovement(mov, allowPulse, rng, stateAt, events);
      renderMonkChant(mov, rng, stateAt, events);
    }
    if (opts.vocalStems !== false) placeVocalStems(mov, seed, stateAt, events, turnBowlAt, runBudget);
  }

  // Sort chronologically for deterministic chunk scheduling
  events.sort((a, b) => a.at - b.at);
  auditAndPolishScore(events, movements, talk);

  return {
    seed,
    daypart,
    durationSec,
    tonicPc,
    baseMode,
    movements,
    events,
    talk,
    movementAt(t: number): ScoreMovement | null {
      if (movements.length === 0) return null;
      if (t < movements[0].at) return movements[0];
      for (let i = 0; i < movements.length; i++) {
        if (t >= movements[i].at && t < movements[i].end) return movements[i];
      }
      return movements[movements.length - 1];
    },
    rigsAround(t: number, aheadSec: number): Set<ChannelRigId> {
      const set = new Set<ChannelRigId>();
      const hi = t + aheadSec;
      for (const e of events) {
        if (e.at > hi) break;
        if (e.at + e.holdSec >= t - 2) set.add(e.rig);
      }
      return set;
    },
  };
}

// Pulse 8.3 — MEKA Pulse Drum Kit (docs/pulse/pulse-channel-spec.md §3.6 + Deep 808 & Dubstep Kits).
//
// Every drum on Pulse is a parametric MEKA Drum Synth patch (`services/melos/beats/drumSynth.ts`).
// Kicks and 808 sub-booms are tuned to the track's key root in the D1–C#2 octave (36.7–69.3 Hz,
// or +1 octave for DnB so they punch cleanly above a Reese sub).

import { newDrumSynth, type DrumSynthPatch } from '../melos/beats/drumSynth';

export type PulseKickArchetype =
  | 'club'
  | 'rumble'
  | 'anthem'
  | 'dnb'
  | 'deep'
  | 'sub'
  | '808-booty'
  | 'dubstep-heavy'
  | 'hardstyle-tok'
  /** Played bass drum: rock, jazz, soul. */
  | 'acoustic'
  /** Dusty sampled kick of boom-bap hip-hop. */
  | 'boom-bap';

/** 'acoustic': a played snare (rock, jazz, soul, J-pop); 'brush': brushes on a jazz snare. */
export type PulseSnareArchetype = 'crack' | 'tight' | 'anthem' | 'garage' | 'dubstep' | '808-snap' | 'acoustic' | 'brush';
export type PulseClapArchetype = 'club' | 'wide' | '808-crisp';

export type PulseDrumVoice =
  | 'kick'
  | 'subKick'
  | 'snare'
  | 'ghostSnare'
  | 'clap'
  | 'hatC'
  | 'hatO'
  | 'ride'
  | 'crash'
  | 'shaker'
  | 'rim'
  | 'cowbell'
  | 'perc'
  | 'tom'
  | 'snareRoll';

export interface PulseKitVoice {
  patch: DrumSynthPatch;
  /** Nominal bus gain (0..1.2); tuned so vel=1.0 hits hard without clipping. */
  level: number;
  /** Stereo pan (-1..1). Low end is always 0 (dead mono). */
  pan: number;
  /** Reverb send amount (0..1). */
  verbSend: number;
  /** Ping-pong delay send amount (0..1). */
  delaySend: number;
  /** Techno low-passed rumble send (kicks only, 0..1). */
  rumbleSend?: number;
}

export type PulseKit = Record<PulseDrumVoice, PulseKitVoice>;

const midiHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/**
 * Key-tuned kick fundamental (spec §3.6): maps pitch class (0=C..11=B) into the D1–C#2 octave
 * (MIDI 26..37 → 36.71 Hz .. 69.30 Hz). When `octaveUp` is true (DnB / breaks), lifts one octave
 * into D2–C#3 (73.4–138.6 Hz) so the kick punches cleanly above the Reese sub.
 */
export function kickTuneHzForPc(rootPc: number, octaveUp = false): number {
  const pc = ((rootPc % 12) + 12) % 12;
  const midi = 26 + ((pc - 2 + 12) % 12) + (octaveUp ? 12 : 0);
  return midiHz(midi);
}

/** Build a key-tuned MEKA kick patch for any of the eight Pulse kick archetypes. */
export function makePulseKick(archetype: PulseKickArchetype, rootPc: number): DrumSynthPatch {
  const tune = kickTuneHzForPc(rootPc, archetype === 'dnb');
  switch (archetype) {
    case 'club':
      return newDrumSynth('kick', 'analog', {
        tune, decay: 0.42, pitchAmt: 26, pitchDecay: 0.030,
        click: 0.45, drive: 0.22, tone: 0.55, noise: 0, fm: 0.10,
      });
    case 'rumble':
      return newDrumSynth('kick', 'analog', {
        tune, decay: 0.62, pitchAmt: 30, pitchDecay: 0.022,
        click: 0.55, drive: 0.36, tone: 0.44, noise: 0, fm: 0.16,
      });
    case 'anthem':
      return newDrumSynth('kick', 'analog', {
        tune, decay: 0.54, pitchAmt: 34, pitchDecay: 0.026,
        click: 0.60, drive: 0.42, tone: 0.62, noise: 0.05, fm: 0.22,
      });
    case 'dnb':
      return newDrumSynth('kick', 'analog', {
        tune, decay: 0.26, pitchAmt: 36, pitchDecay: 0.018,
        click: 0.70, drive: 0.28, tone: 0.70, noise: 0, fm: 0.10,
      });
    case 'deep':
      return newDrumSynth('kick', 'dusty', {
        tune, decay: 0.48, pitchAmt: 18, pitchDecay: 0.040,
        click: 0.25, drive: 0.20, tone: 0.40, noise: 0.08, fm: 0.05,
      });
    case 'sub':
      return newDrumSynth('kick', 'sub', {
        tune: kickTuneHzForPc(rootPc, false), decay: 1.15, pitchAmt: 12, pitchDecay: 0.058,
        click: 0.18, drive: 0.14, tone: 0.48, noise: 0, fm: 0,
      });
    case '808-booty':
      // Iconic Miami 808 trunk boom on MEKA sub-kick patch (`decay: 1.48`) while clubDrums.ts
      // tightens regular `kick` hits to 0.36s with warm 95-135 Hz chest punch and reserves 0.92s
      // strictly for dedicated `subKick` drops!
      return newDrumSynth('kick', 'sub', {
        tune: kickTuneHzForPc(rootPc, false), decay: 1.48, pitchAmt: 22, pitchDecay: 0.036,
        click: 0.42, drive: 0.34, tone: 0.56, noise: 0, fm: 0.12,
      });
    case 'dubstep-heavy':
      // Tight, ultra-punchy festival dubstep kick engineered to slam through heavy wobble sub
      return newDrumSynth('kick', 'analog', {
        tune: kickTuneHzForPc(rootPc, false), decay: 0.34, pitchAmt: 38, pitchDecay: 0.020,
        click: 0.80, drive: 0.48, tone: 0.68, noise: 0.04, fm: 0.24,
      });
    case 'hardstyle-tok':
      // Iconic 150 BPM Hardstyle Tok-Kick: crisp resonant TOK transient + crunchy mid-tail over mono sub
      return newDrumSynth('kick', 'analog', {
        tune: kickTuneHzForPc(rootPc, false), decay: 0.48, pitchAmt: 42, pitchDecay: 0.018,
        click: 0.92, drive: 0.65, tone: 0.72, noise: 0.02, fm: 0.32,
      });
    case 'acoustic':
      return newDrumSynth('kick', 'acoustic', {
        tune: Math.max(48, Math.min(74, tune)), decay: 0.30, pitchAmt: 8, pitchDecay: 0.018,
        click: 0.30, drive: 0.06, tone: 0.42, noise: 0.10, fm: 0,
      });
    case 'boom-bap':
      return newDrumSynth('kick', 'dusty', {
        tune: Math.max(48, Math.min(74, tune)), decay: 0.38, pitchAmt: 12, pitchDecay: 0.03,
        click: 0.28, drive: 0.34, tone: 0.36, noise: 0.12, fm: 0,
      });
  }
}

export function makePulseSnare(archetype: PulseSnareArchetype): DrumSynthPatch {
  switch (archetype) {
    case 'crack':
      return newDrumSynth('snare', 'analog', {
        tune: 210, decay: 0.14, noiseDecay: 0.20, mix: 0.65,
        tone: 0.68, snap: 0.75, pitchAmt: 8, detune: 1.62, drive: 0.25,
      });
    case 'tight':
      return newDrumSynth('snare', 'analog', {
        tune: 230, decay: 0.09, noiseDecay: 0.12, mix: 0.55,
        tone: 0.60, snap: 0.60, pitchAmt: 4, detune: 1.55, drive: 0.10,
      });
    case 'anthem':
      return newDrumSynth('snare', 'analog', {
        tune: 190, decay: 0.20, noiseDecay: 0.44, mix: 0.75,
        tone: 0.52, snap: 0.52, pitchAmt: 6, detune: 1.62, drive: 0.28,
      });
    case 'garage':
      return newDrumSynth('snare', 'bit', {
        tune: 240, decay: 0.12, noiseDecay: 0.16, mix: 0.50,
        tone: 0.65, snap: 0.55, pitchAmt: 5, detune: 1.48, drive: 0.20,
      });
    case 'dubstep':
      // Nuclear beat-3 chest-thump dubstep snare: 195 Hz fundamental punch + bright 340ms snap tail
      return newDrumSynth('snare', 'analog', {
        tune: 196, decay: 0.22, noiseDecay: 0.36, mix: 0.78,
        tone: 0.74, snap: 0.88, pitchAmt: 11, detune: 1.66, drive: 0.42,
      });
    case '808-snap':
      // Crisp TR-808 booty-bass snare: punchy mid snap + airy sizzle
      return newDrumSynth('snare', 'analog', {
        tune: 205, decay: 0.12, noiseDecay: 0.24, mix: 0.72,
        tone: 0.78, snap: 0.74, pitchAmt: 6, detune: 1.52, drive: 0.24,
      });
    case 'acoustic':
      return newDrumSynth('snare', 'acoustic', {
        tune: 200, decay: 0.16, noiseDecay: 0.22, mix: 0.62,
        tone: 0.62, snap: 0.62, pitchAmt: 4, detune: 1.59, drive: 0.08,
      });
    case 'brush':
      // Brushes: almost no shell, a long soft wire wash.
      return newDrumSynth('snare', 'acoustic', {
        tune: 210, decay: 0.06, noiseDecay: 0.34, mix: 0.86,
        tone: 0.40, snap: 0.18, pitchAmt: 1, detune: 1.5, drive: 0,
      });
  }
}

export function makePulseClap(archetype: PulseClapArchetype): DrumSynthPatch {
  if (archetype === 'wide') {
    return newDrumSynth('clap', 'room', {
      tune: 1250, decay: 0.45, spread: 0.016, bursts: 4, q: 0.40,
    });
  }
  if (archetype === '808-crisp') {
    return newDrumSynth('clap', 'analog', {
      tune: 1750, decay: 0.24, spread: 0.010, bursts: 4, q: 0.68,
    });
  }
  return newDrumSynth('clap', 'analog', {
    tune: 1500, decay: 0.28, spread: 0.012, bursts: 3, q: 0.55,
  });
}

export interface PulseKitSpec {
  kick: PulseKickArchetype;
  snare: PulseSnareArchetype;
  clap: PulseClapArchetype;
  /** Low-passed kick rumble return (peak & melodic techno). */
  rumble?: number;
  /** Hat character: '909' (crisp metallic) | 'tight' (digital noise) | 'dusty' (warm hybrid) | '808' (sizzling trap/booty). */
  hatStyle?: '909' | 'tight' | 'dusty' | '808';
  /** Tuned tom / perc colour for Afro/Amapiano/Techno/Booty fills. */
  percStyle?: 'fm' | 'membrane' | 'log';
}

/** Build a complete 15-voice key-tuned MEKA Pulse kit for a track. */
export function buildPulseKit(rootPc: number, spec: PulseKitSpec): PulseKit {
  const rootHz = kickTuneHzForPc(rootPc, false);
  const tomHz = Math.min(260, Math.max(70, rootHz * 2));
  const percHz = Math.min(900, Math.max(160, rootHz * 4));
  const hatModel =
    spec.hatStyle === 'tight' ? 'noise'
      : spec.hatStyle === 'dusty' ? 'hybrid'
        : 'metal';

  return {
    kick: {
      patch: makePulseKick(spec.kick, rootPc),
      level: spec.kick === '808-booty' || spec.kick === 'dubstep-heavy' ? 1.0 : 0.96,
      pan: 0,
      verbSend: 0,
      delaySend: 0,
      rumbleSend: spec.rumble ?? 0,
    },
    subKick: {
      patch: makePulseKick(spec.kick === '808-booty' ? 'club' : 'sub', rootPc),
      level: 0.72,
      pan: 0,
      verbSend: 0,
      delaySend: 0,
    },
    snare: {
      patch: makePulseSnare(spec.snare),
      level: spec.snare === 'dubstep' ? 0.98 : spec.snare === 'crack' || spec.snare === 'anthem' || spec.snare === '808-snap' ? 0.90 : 0.80,
      pan: 0,
      verbSend: spec.snare === 'dubstep' || spec.snare === 'anthem' ? 0.38 : 0.24,
      delaySend: 0.14,
    },
    ghostSnare: {
      patch: newDrumSynth('snare', 'analog', {
        tune: 245, decay: 0.07, noiseDecay: 0.09, mix: 0.62,
        tone: 0.65, snap: 0.45, pitchAmt: 2, detune: 1.5, drive: 0.06,
      }),
      level: 0.52,
      pan: -0.14,
      verbSend: 0.16,
      delaySend: 0.08,
    },
    clap: {
      patch: makePulseClap(spec.clap),
      level: 0.84,
      pan: 0.04,
      // Apex 3-Plane Front-Dry Discipline: crisp front-plane group claps cut cleanly in front of wide strings/brass
      verbSend: spec.clap === 'wide' ? 0.16 : 0.09,
      delaySend: 0.10,
    },
    hatC: {
      patch: newDrumSynth('hat', hatModel, {
        tune: spec.hatStyle === '808' ? 4 : 0,
        decay: spec.hatStyle === 'tight' || spec.hatStyle === '808' ? 0.030 : 0.044,
        tone: spec.hatStyle === 'dusty' ? 0.58 : 0.78,
        ring: spec.hatStyle === '808' ? 0.45 : 0.24,
        mix: spec.hatStyle === 'tight' ? 0.85 : 0.52,
      }),
      level: 0.56,
      pan: 0.36,
      verbSend: 0.08,
      delaySend: 0.10,
    },
    hatO: {
      patch: newDrumSynth('hat', 'metal', {
        decay: spec.hatStyle === '808' ? 0.38 : spec.hatStyle === 'tight' ? 0.22 : 0.30,
        tone: 0.70,
        ring: 0.40,
        mix: 0.45,
      }),
      level: 0.52,
      pan: -0.40,
      verbSend: 0.18,
      delaySend: 0.20,
    },
    ride: {
      patch: newDrumSynth('hat', 'metal', {
        tune: 5,
        decay: 0.48,
        tone: 0.76,
        ring: 0.55,
        mix: 0.25,
      }),
      level: 0.22,
      pan: 0.48,
      verbSend: 0.22,
      delaySend: 0.10,
    },
    crash: {
      patch: newDrumSynth('hat', 'hybrid', {
        tune: -3,
        decay: 1.35,
        tone: 0.82,
        ring: 0.62,
        mix: 0.70,
      }),
      level: 0.34,
      pan: -0.44,
      verbSend: 0.48,
      delaySend: 0.18,
    },
    shaker: {
      patch: newDrumSynth('perc', 'shaker', {
        decay: 0.070,
        tone: 0.68,
      }),
      level: 0.25,
      pan: -0.52,
      verbSend: 0.08,
      delaySend: 0.08,
    },
    rim: {
      patch: newDrumSynth('snare', 'metal', {
        tune: 420, decay: 0.05, noiseDecay: 0.04, mix: 0.22,
        tone: 0.78, snap: 0.75, pitchAmt: 2, detune: 1.8, drive: 0.12,
      }),
      level: 0.50,
      pan: -0.32,
      // Razor-dry laughing front-plane rimshot (Apex Elohim / Rodeo study: < 8% verb!)
      verbSend: 0.05,
      delaySend: 0.10,
    },
    cowbell: {
      // Classic TR-808 Miami / Detroit booty-bass metallic cowbell (540 Hz + 800 Hz ratio 1.48!)
      patch: newDrumSynth('perc', 'fm', {
        tune: 540, decay: 0.22, ratio: 1.48, fm: 0.58, tone: 0.76, pitchAmt: 0,
      }),
      level: 0.40,
      pan: 0.42,
      verbSend: 0.08,
      delaySend: 0.12,
    },
    perc: {
      patch: spec.percStyle === 'membrane'
        ? newDrumSynth('perc', 'membrane', { tune: percHz * 0.65, decay: 0.22, ratio: 1.42, fm: 0.2, tone: 0.55, pitchAmt: 4 })
        : newDrumSynth('perc', 'fm', { tune: percHz, decay: 0.14, ratio: 1.5, fm: 0.45, tone: 0.62, pitchAmt: 3 }),
      level: 0.38,
      pan: 0.54,
      // Dead-dry front-plane congas/bongos/darbukka contrasting against reverberant rear cinema brass & strings!
      verbSend: 0.06,
      delaySend: 0.10,
    },
    tom: {
      patch: spec.percStyle === 'log'
        ? newDrumSynth('tom', 'analog', { tune: rootHz * 1.5, decay: 0.34, pitchAmt: 9, pitchDecay: 0.045, noise: 0.05, tone: 0.42, fm: 0.24 })
        : newDrumSynth('tom', 'analog', { tune: tomHz, decay: 0.30, pitchAmt: 8, pitchDecay: 0.052, noise: 0.14, tone: 0.56, fm: 0.14 }),
      level: 0.62,
      pan: -0.26,
      verbSend: 0.10,
      delaySend: 0.08,
    },
    snareRoll: {
      patch: newDrumSynth('snare', 'analog', {
        tune: 225, decay: 0.09, noiseDecay: 0.14, mix: 0.72,
        tone: 0.68, snap: 0.62, pitchAmt: 4, detune: 1.60, drive: 0.22,
      }),
      level: 0.50,
      pan: 0,
      verbSend: 0.38,
      delaySend: 0.16,
    },
  };
}

/** Build-roll pitch quantization steps (spec §3.6): keeps cache bounded to 4 pitches × vel buckets. */
export const BUILD_ROLL_SEMIS = [0, 3, 7, 12] as const;

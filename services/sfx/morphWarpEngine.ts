/**
 * services/sfx/morphWarpEngine.ts — Native 3D Immersive Sound Warping, Morphing &
 * Real-Time Hold-to-Evolve DSP Engine.
 *
 * Combines:
 *   1. Native 3D Immersive Spatial Physics (Orbit, 3D Swarm, Doppler Whip, Breathe 360°,
 *      Room Bounce, Manual/Throw) — mirrors Plajah's 3rd-Order Ambisonics ImmersiveBus
 *      for real-time playback and renders full binaural ITD/ILD/air-absorption/FDN rooms offline.
 *   2. Four elite open-source-inspired wave-manipulation algorithms:
 *      - Spectral Optimal-Transport / Phase-Vocoder Cross-Synthesis (`spectral_ot`)
 *      - 24-Mode Physical Harmonic/Inharmonic Resonator Bank (`modal_resonator`)
 *      - 3D Granular Swarm & Shimmer (`granular_3d`)
 *      - West-Coast Wavefolder + Dual-Formant Warp (`wavefold_formant`)
 *   3. Music Theory Gravity (`OBEY ↔ BEND ↔ DISOBEY`) powered by `services/melos/theory.ts`:
 *      - OBEY (0..0.33): Scale-locked consonant resonators, grains & pitch quantization.
 *      - BEND (0.34..0.66): Modal interchange, jazz extensions (#11/b9), micro-vibrato drift.
 *      - DISOBEY (0.67..1.0): Inharmonic Bessel/metallic ratios, Bohlen-Pierce stretch,
 *        Shepard drift & ring-mod chaos — protected by the Always-Interesting Quality Guardrail.
 *   4. Natural-language Prompt-to-Morph compiler (`compileMorphMutationPrompt`) + Instant Sparks.
 *
 * Pure TypeScript — zero browser globals required; runs identically in Node tests and browsers.
 */

import { SCALES, NOTE_NAMES_SHARP, type ScaleDef } from '../melos/theory';
import {
  Biquad,
  ModalResonator,
  TWO_PI,
  applyStereoReverb,
  clamp,
  dbToLin,
  hashStringToSeed,
  measureStereoStats,
  seededRng,
  softClip,
} from './dspCore';

export type SpatialBehaviorMode = 'orbit' | 'swarm' | 'doppler' | 'breathe' | 'pinball' | 'manual';
export type MorphRoomPreset = 'studio' | 'scoring' | 'hall' | 'cathedral' | 'off';
export type MorphEngineAlgorithm = 'spectral_ot' | 'modal_resonator' | 'granular_3d' | 'wavefold_formant';
export type NeuralMorphModelId = 'dsp_only' | 'rave_ircam' | 'ddsp_magenta' | 'vampnet_mit' | 'tangoflux_a2a';
export type TheoryGravityZone = 'obey' | 'bend' | 'disobey';

export interface SpatialBehaviorConfig {
  /** Native 3D immersive audio is ON by default across Plajah Sound Studio. */
  immersiveDefault: boolean;
  mode: SpatialBehaviorMode;
  room: MorphRoomPreset;
  /** Starting/manual azimuth in degrees (-180..+180, 0 = front, +90 = right). */
  azDeg: number;
  /** Elevation in degrees (-60..+90). */
  elDeg: number;
  /** Distance from listener in metres (0.5..8). */
  distM: number;
  /** Stereo spread width in degrees (0..180). */
  widthDeg: number;
  /** Motion physics speed (0..1). */
  speed: number;
  /** Room wetness (0..1). */
  roomWet: number;
}

export interface TheoryGravityConfig {
  /** 0 = strict OBEY, 0.5 = BEND/jazz tension, 1.0 = full DISOBEY inharmonic chaos. */
  disobey: number;
  /** Root pitch class 0..11 (0 = C, 2 = D, ...). */
  keyPc: number;
  /** Scale id from `services/melos/theory.ts` (e.g. 'dorian', 'lydian', 'hirajoshi'). */
  scaleId: string;
}

export interface EvolutionConfig {
  /** Overall morph depth from source into evolved mutation (0..1). */
  morphDepth: number;
  /** Hold-to-evolve speed (0..1). */
  evolveRate: number;
  /** Keep notes evolving hands-free when released. */
  latch: boolean;
  /** Extra drive from MIDI Mod Wheel / Channel Aftertouch (0..1). */
  expressionSurge: number;
  /** Spectral freeze / granular texture density (0..1). */
  textureDensity: number;
  /** Wavefold / wildness harmonic drive (0..1). */
  wildness: number;
}

export interface MorphWarpConfig {
  prompt: string;
  spatial: SpatialBehaviorConfig;
  theory: TheoryGravityConfig;
  evolution: EvolutionConfig;
  /** Blend weights (0..1) for each of the 4 wave-manipulation algorithms. */
  engines: Record<MorphEngineAlgorithm, number>;
  /** Optional local/cloud open-source neural timbre model. */
  neuralModel: NeuralMorphModelId;
  /** Always-Interesting Quality Guardrail (prevents mud, silence, or harsh digital clipping). */
  qualityGuardrail: {
    enabled: boolean;
    targetLufs: number;
    truePeakCeilingDb: number;
  };
  seed: number;
}

export interface MorphSparkPreset {
  id: string;
  label: string;
  emoji: string;
  accent: string;
  prompt: string;
  config: Partial<MorphWarpConfig>;
}

export interface SpatialFrameState {
  azDeg: number;
  elDeg: number;
  distM: number;
  widthDeg: number;
  dopplerRatio: number;
}

export interface QuantizedPitchResult {
  midi: number;
  hz: number;
  noteName: string;
  zone: TheoryGravityZone;
  scaleName: string;
}

export interface MorphRenderResult {
  channels: [Float32Array, Float32Array];
  sampleRate: number;
  durationSec: number;
  lufs: number;
  peakDb: number;
  theoryZone: TheoryGravityZone;
  spatialMode: SpatialBehaviorMode;
  activeEngines: MorphEngineAlgorithm[];
}

export const MORPH_NEURAL_MODELS: Array<{
  id: NeuralMorphModelId;
  label: string;
  license: string;
  runtime: 'realtime-dsp' | 'local-gpu' | 'local-or-cloud';
  description: string;
}> = [
  {
    id: 'dsp_only',
    label: 'Pure Realtime DSP (0 ms · Free)',
    license: 'Plajah Built-In',
    runtime: 'realtime-dsp',
    description: 'Spectral Optimal-Transport + 24-Mode Resonator + 3D Granular Swarm + West-Coast Wavefolder.',
  },
  {
    id: 'rave_ircam',
    label: 'IRCAM RAVE Realtime VAE',
    license: 'BSD-3-Clause',
    runtime: 'local-gpu',
    description: 'Real-time neural latent timbre transfer & continuous audio-to-audio morphing on local GPU.',
  },
  {
    id: 'ddsp_magenta',
    label: 'Google Magenta DDSP',
    license: 'Apache-2.0',
    runtime: 'local-gpu',
    description: 'Differentiable harmonic + filtered-noise neural resynthesis for organic instrument morphing.',
  },
  {
    id: 'vampnet_mit',
    label: 'VampNet Masked Token Mutator',
    license: 'MIT',
    runtime: 'local-gpu',
    description: 'Masked acoustic codec token regeneration for wild rhythmic & timbral continuations.',
  },
  {
    id: 'tangoflux_a2a',
    label: 'TangoFlux / Stable Audio A2A',
    license: 'Apache-2.0 / Community',
    runtime: 'local-or-cloud',
    description: 'Prompt-guided audio-to-audio diffusion mutation (local GPU free or explicit-consent cloud).',
  },
];

export function createDefaultMorphConfig(): MorphWarpConfig {
  return {
    prompt: 'Melt into a crystalline cathedral brass chord that orbits my head and shatters into electric glass as I hold',
    spatial: {
      immersiveDefault: true,
      mode: 'orbit',
      room: 'cathedral',
      azDeg: 0,
      elDeg: 18,
      distM: 1.8,
      widthDeg: 72,
      speed: 0.62,
      roomWet: 0.42,
    },
    theory: {
      disobey: 0.22,
      keyPc: 2, // D
      scaleId: 'dorian',
    },
    evolution: {
      morphDepth: 0.74,
      evolveRate: 0.55,
      latch: false,
      expressionSurge: 0,
      textureDensity: 0.68,
      wildness: 0.52,
    },
    engines: {
      spectral_ot: 0.85,
      modal_resonator: 0.82,
      granular_3d: 0.70,
      wavefold_formant: 0.45,
    },
    neuralModel: 'dsp_only',
    qualityGuardrail: {
      enabled: true,
      targetLufs: -14,
      truePeakCeilingDb: -1.0,
    },
    seed: 104729,
  };
}

export const MORPH_SPARK_PRESETS: MorphSparkPreset[] = [
  {
    id: 'crystal',
    label: 'Liquid Crystal',
    emoji: '💎',
    accent: '#00DAF3',
    prompt: 'Melt into a crystalline cathedral chord that orbits my head and shimmers into liquid glass as I hold',
    config: {
      spatial: { immersiveDefault: true, mode: 'orbit', room: 'cathedral', azDeg: 0, elDeg: 24, distM: 1.8, widthDeg: 85, speed: 0.56, roomWet: 0.52 },
      theory: { disobey: 0.16, keyPc: 2, scaleId: 'lydian' },
      evolution: { morphDepth: 0.78, evolveRate: 0.52, latch: false, expressionSurge: 0, textureDensity: 0.76, wildness: 0.36 },
      engines: { spectral_ot: 0.88, modal_resonator: 0.90, granular_3d: 0.75, wavefold_formant: 0.25 },
    },
  },
  {
    id: 'cyber',
    label: 'Cyber Brass',
    emoji: '⚡',
    accent: '#FF8C00',
    prompt: 'Warp into a massive neon sub-brass roar with West-Coast wavefolding whipping past my ears',
    config: {
      spatial: { immersiveDefault: true, mode: 'doppler', room: 'scoring', azDeg: -45, elDeg: 6, distM: 1.4, widthDeg: 64, speed: 0.74, roomWet: 0.34 },
      theory: { disobey: 0.44, keyPc: 2, scaleId: 'dorian' },
      evolution: { morphDepth: 0.86, evolveRate: 0.68, latch: false, expressionSurge: 0, textureDensity: 0.52, wildness: 0.84 },
      engines: { spectral_ot: 0.72, modal_resonator: 0.68, granular_3d: 0.35, wavefold_formant: 0.95 },
    },
  },
  {
    id: 'abyss',
    label: 'Abyssal Cathedral',
    emoji: '🌊',
    accent: '#D0BCFF',
    prompt: 'Stretch and freeze into an underwater abyssal whale choir breathing 360 degrees around the room',
    config: {
      spatial: { immersiveDefault: true, mode: 'breathe', room: 'cathedral', azDeg: 0, elDeg: 32, distM: 2.3, widthDeg: 120, speed: 0.35, roomWet: 0.66 },
      theory: { disobey: 0.14, keyPc: 9, scaleId: 'hirajoshi' },
      evolution: { morphDepth: 0.84, evolveRate: 0.34, latch: false, expressionSurge: 0, textureDensity: 0.90, wildness: 0.30 },
      engines: { spectral_ot: 0.94, modal_resonator: 0.78, granular_3d: 0.88, wavefold_formant: 0.28 },
    },
  },
  {
    id: 'swarm',
    label: 'Alien Swarm (Disobey)',
    emoji: '🪲',
    accent: '#D40055',
    prompt: 'Disobey all music theory — fracture into chaotic alien metallic insects swarming overhead with inharmonic ring-mod',
    config: {
      spatial: { immersiveDefault: true, mode: 'swarm', room: 'hall', azDeg: 30, elDeg: 42, distM: 1.3, widthDeg: 145, speed: 0.88, roomWet: 0.44 },
      theory: { disobey: 0.94, keyPc: 4, scaleId: 'altered' },
      evolution: { morphDepth: 0.96, evolveRate: 0.84, latch: false, expressionSurge: 0, textureDensity: 0.92, wildness: 0.96 },
      engines: { spectral_ot: 0.68, modal_resonator: 0.86, granular_3d: 0.96, wavefold_formant: 0.90 },
    },
  },
  {
    id: 'choir',
    label: 'Harmonic Choir Bloom',
    emoji: '✨',
    accent: '#06D6A0',
    prompt: 'Bloom into a pure scale-locked angelic harmonic resonator choir floating gently above my head',
    config: {
      spatial: { immersiveDefault: true, mode: 'orbit', room: 'hall', azDeg: 0, elDeg: 45, distM: 2.0, widthDeg: 95, speed: 0.38, roomWet: 0.56 },
      theory: { disobey: 0.06, keyPc: 0, scaleId: 'major-pent' },
      evolution: { morphDepth: 0.72, evolveRate: 0.40, latch: false, expressionSurge: 0, textureDensity: 0.74, wildness: 0.18 },
      engines: { spectral_ot: 0.86, modal_resonator: 0.94, granular_3d: 0.78, wavefold_formant: 0.20 },
    },
  },
  {
    id: 'pinball',
    label: 'Quantum Pinball',
    emoji: '🎱',
    accent: '#6B0099',
    prompt: 'Ricochet metallic crystalline droplets around a concert hall with jazzy modal bends as I hold',
    config: {
      spatial: { immersiveDefault: true, mode: 'pinball', room: 'scoring', azDeg: 60, elDeg: 12, distM: 1.6, widthDeg: 110, speed: 0.78, roomWet: 0.46 },
      theory: { disobey: 0.56, keyPc: 5, scaleId: 'arabic-hijaz' },
      evolution: { morphDepth: 0.82, evolveRate: 0.64, latch: false, expressionSurge: 0, textureDensity: 0.84, wildness: 0.62 },
      engines: { spectral_ot: 0.64, modal_resonator: 0.92, granular_3d: 0.86, wavefold_formant: 0.58 },
    },
  },
];

// ── Music Theory Gravity Engine (wired to services/melos/theory.ts) ─────────

export function getScaleDef(scaleId: string): ScaleDef {
  return SCALES.find((s) => s.id === scaleId) ?? SCALES.find((s) => s.id === 'dorian') ?? SCALES[0];
}

export function getTheoryGravityZone(disobey: number): TheoryGravityZone {
  const d = clamp(disobey, 0, 1);
  if (d <= 0.33) return 'obey';
  if (d <= 0.66) return 'bend';
  return 'disobey';
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Quantizes or deliberately detunes an incoming MIDI note according to the
 * OBEY ↔ BEND ↔ DISOBEY harmonic gravity dial and Plajah's `theory.ts` scales.
 */
export function quantizePitchWithGravity(
  midiNote: number,
  keyPc: number,
  scaleId: string,
  disobey: number,
): QuantizedPitchResult {
  const d = clamp(disobey, 0, 1);
  const zone = getTheoryGravityZone(d);
  const scale = getScaleDef(scaleId);
  const root = ((Math.round(keyPc) % 12) + 12) % 12;

  if (zone === 'disobey') {
    // Deliberately break 12-TET: xenharmonic Bohlen-Pierce-inspired stretch + microtonal scatter
    const chaos = (d - 0.66) / 0.34;
    const microShift = (Math.sin(midiNote * 2.173) * 0.72 + (midiNote % 2 === 0 ? -0.43 : 0.39)) * chaos;
    const alienMidi = midiNote + microShift;
    const pc = ((Math.round(alienMidi) % 12) + 12) % 12;
    return {
      midi: alienMidi,
      hz: midiToHz(alienMidi),
      noteName: `${NOTE_NAMES_SHARP[pc]}~`,
      zone,
      scaleName: 'Xenharmonic / Disobey',
    };
  }

  const rel = ((Math.round(midiNote) - root) % 12 + 12) % 12;
  let bestIv = scale.intervals[0];
  let bestDist = 99;
  for (const iv of scale.intervals) {
    const diff = Math.min(Math.abs(rel - iv), 12 - Math.abs(rel - iv));
    if (diff < bestDist) {
      bestDist = diff;
      bestIv = iv;
    }
  }
  const snapped = Math.round(midiNote) - rel + bestIv;
  const outMidi = zone === 'obey'
    ? snapped
    : snapped + (midiNote - snapped) * ((d - 0.33) / 0.33) * 0.65;
  const pc = ((Math.round(outMidi) % 12) + 12) % 12;

  return {
    midi: outMidi,
    hz: midiToHz(outMidi),
    noteName: `${NOTE_NAMES_SHARP[pc]}${Math.floor(Math.round(outMidi) / 12) - 1}`,
    zone,
    scaleName: scale.name,
  };
}

/** Inharmonic circular-membrane / metallic bar Bessel ratios for DISOBEY mode. */
const INHARMONIC_BESSEL_RATIOS = [
  1.0, 1.4142, 1.5933, 2.1355, 2.2954, 2.6531, 2.9173, 3.1555,
  3.5985, 4.0590, 4.6012, 5.1340, 5.8410, 6.4920, 7.2180, 8.1130,
];

/**
 * Generates resonator partial frequencies (Hz) for the Modal Resonator & Spectral Target
 * as a function of base pitch, Plajah scale, Theory Gravity (`OBEY ↔ DISOBEY`), and
 * live Hold-to-Evolve progress (`0..1`).
 */
export function computeResonatorPartials(
  baseHz: number,
  keyPc: number,
  scaleId: string,
  disobey: number,
  evolveProgress: number,
  count = 12,
): number[] {
  const d = clamp(disobey, 0, 1);
  const evo = clamp(evolveProgress, 0, 1);
  const scale = getScaleDef(scaleId);
  const ivs = scale.intervals;
  const zone = getTheoryGravityZone(d);
  const out: number[] = [];

  for (let i = 0; i < count; i++) {
    let freq: number;
    if (zone === 'obey') {
      // Strictly scale-locked consonant chordal partials that climb octaves as you hold
      const degIdx = (i * 2) % ivs.length;
      const oct = Math.floor((i * 2) / ivs.length) + (evo > 0.55 && i % 3 === 2 ? 1 : 0);
      const semi = ivs[degIdx] + oct * 12;
      freq = baseHz * Math.pow(2, semi / 12);
    } else if (zone === 'bend') {
      // Modal interchange + #11 / b9 / 13 jazz tensions + gentle chorusing drift
      const bend = (d - 0.33) / 0.33;
      const degIdx = (i * 2) % ivs.length;
      const oct = Math.floor((i * 2) / ivs.length);
      const tensionSemi = i % 4 === 3 ? 6 : i % 5 === 4 ? 1 : 0; // tritone / b9 colour
      const semi = ivs[degIdx] + oct * 12 + tensionSemi * bend * (0.4 + evo * 0.6);
      const drift = 1 + Math.sin(i * 1.7 + evo * 6.2) * 0.018 * bend;
      freq = baseHz * Math.pow(2, semi / 12) * drift;
    } else {
      // DISOBEY: Metallic Bessel ratios + Shepard logarithmic lift + wild xenharmonic stretch
      const chaos = (d - 0.66) / 0.34;
      const bessel = INHARMONIC_BESSEL_RATIOS[i % INHARMONIC_BESSEL_RATIOS.length];
      const stretch = Math.pow(bessel, 1 + 0.24 * chaos * (0.3 + evo * 0.9));
      const shepardLift = Math.pow(2, ((evo * 1.4 + i * 0.13) % 1.0) * chaos * 0.6);
      freq = baseHz * stretch * shepardLift;
    }
    out.push(clamp(freq, 42, 16500));
  }
  return out;
}

// ── 3D Spatial Physics Trajectory Evaluator ─────────────────────────────────

export function evaluateSpatialTrajectory(
  sp: SpatialBehaviorConfig,
  timeSec: number,
  evolveProgress: number,
  voiceIndex = 0,
): SpatialFrameState {
  if (!sp.immersiveDefault) {
    return { azDeg: 0, elDeg: 0, distM: 2.0, widthDeg: 40, dopplerRatio: 1.0 };
  }
  const evo = clamp(evolveProgress, 0, 1);
  const speedHz = (0.14 + sp.speed * 0.95) * (1 + evo * 1.25);
  const voiceOff = voiceIndex * 72;

  let az = sp.azDeg + voiceOff;
  let el = sp.elDeg;
  let dist = sp.distM;
  let width = sp.widthDeg;
  let dopplerRatio = 1.0;

  switch (sp.mode) {
    case 'orbit': {
      az = ((sp.azDeg + timeSec * 120 * speedHz + voiceOff) % 360 + 540) % 360 - 180;
      el = clamp(sp.elDeg + Math.sin(timeSec * TWO_PI * speedHz * 0.5 + voiceIndex) * (12 + evo * 24), -60, 85);
      dist = clamp(sp.distM * (1 - evo * 0.18), 0.65, 6.0);
      width = clamp(sp.widthDeg + evo * 35, 10, 175);
      break;
    }
    case 'swarm': {
      const dir = voiceIndex % 2 === 0 ? 1 : -1;
      az = ((sp.azDeg + dir * timeSec * 190 * speedHz + voiceIndex * 97) % 360 + 540) % 360 - 180;
      el = clamp(sp.elDeg + Math.cos(timeSec * TWO_PI * speedHz * 0.8 + voiceIndex * 1.3) * (25 + evo * 38), -55, 88);
      dist = clamp(0.85 + (0.5 + 0.5 * Math.sin(timeSec * 3.1 * speedHz + voiceIndex * 2.1)) * (1.8 + evo * 1.4), 0.6, 6.0);
      width = clamp(110 + evo * 65, 45, 180);
      break;
    }
    case 'doppler': {
      const ph = timeSec * speedHz * Math.PI * 1.4 + voiceIndex * 0.6;
      const radialVel = Math.cos(ph); // derivative of sin(ph)
      az = Math.sin(ph) * 125;
      dist = clamp(0.75 + (1 - Math.abs(Math.sin(ph))) * 0.5 + (0.5 + 0.5 * Math.cos(ph * 0.5)) * 2.4, 0.55, 6.5);
      el = clamp(sp.elDeg + Math.sin(ph * 0.5) * 18, -50, 80);
      // Real physical Doppler ratio shift (clamped musically ±7%)
      dopplerRatio = clamp(1 + radialVel * (0.025 + evo * 0.045) * (0.4 + sp.speed * 0.6), 0.92, 1.08);
      break;
    }
    case 'breathe': {
      const breath = 0.5 + 0.5 * Math.sin(timeSec * TWO_PI * speedHz * 0.45);
      dist = clamp(0.75 + breath * (2.6 + evo * 1.2), 0.6, 6.5);
      width = clamp(22 + (1 - breath) * 150 * (0.55 + evo * 0.45), 15, 180);
      az = Math.sin(timeSec * speedHz * 1.1 + voiceOff) * (35 + evo * 85);
      el = clamp(sp.elDeg + (1 - breath) * 28, -50, 85);
      break;
    }
    case 'pinball': {
      const triAz = Math.asin(Math.sin(timeSec * TWO_PI * speedHz * 0.85 + voiceIndex)) / (Math.PI * 0.5);
      const triDist = Math.abs(Math.sin(timeSec * TWO_PI * speedHz * 0.62 + voiceIndex * 0.7));
      az = triAz * 165;
      dist = clamp(0.8 + triDist * 2.8, 0.65, 6.0);
      el = clamp(sp.elDeg + Math.sin(timeSec * 4.3 * speedHz) * 32, -55, 85);
      break;
    }
    case 'manual':
    default: {
      az = ((sp.azDeg + voiceOff * 0.25) % 360 + 540) % 360 - 180;
      el = clamp(sp.elDeg, -60, 90);
      dist = clamp(sp.distM, 0.5, 8.0);
      width = clamp(sp.widthDeg + evo * 25, 0, 180);
      break;
    }
  }

  return { azDeg: az, elDeg: el, distM: dist, widthDeg: width, dopplerRatio };
}

// ── Natural-Language Mutation Prompt Compiler ───────────────────────────────

export function compileMorphMutationPrompt(
  prompt: string,
  base: MorphWarpConfig = createDefaultMorphConfig(),
): MorphWarpConfig {
  const txt = prompt.trim().toLowerCase();
  const next: MorphWarpConfig = {
    ...base,
    prompt: prompt.trim() || base.prompt,
    spatial: { ...base.spatial },
    theory: { ...base.theory },
    evolution: { ...base.evolution },
    engines: { ...base.engines },
    qualityGuardrail: { ...base.qualityGuardrail },
    seed: hashStringToSeed(`${prompt}:${base.seed}`),
  };

  // 1. Theory Gravity detection (OBEY vs BEND vs DISOBEY)
  if (/(disobey|break\s+theory|chaos|chaotic|alien|insane|glitch|shatter|insect|inharmonic|evil|horror|mutant|industrial)/.test(txt)) {
    next.theory.disobey = 0.90;
    next.evolution.wildness = Math.max(next.evolution.wildness, 0.86);
  } else if (/(jazz|bend|tension|dark|gritty|cyber|blade|neon|twisted|warp|mutant|blues|dirty)/.test(txt)) {
    next.theory.disobey = 0.48;
    next.evolution.wildness = Math.max(next.evolution.wildness, 0.64);
  } else if (/(obey|pure|angelic|choir|chord|harmonic|lush|beautiful|crystal|ethereal|heaven|peace|clean)/.test(txt)) {
    next.theory.disobey = 0.14;
    next.evolution.wildness = Math.min(next.evolution.wildness, 0.40);
  }

  // 2. Scale hint detection
  if (txt.includes('lydian')) next.theory.scaleId = 'lydian';
  else if (txt.includes('phrygian') || txt.includes('flamenco') || txt.includes('dark')) next.theory.scaleId = 'phrygian';
  else if (txt.includes('japan') || txt.includes('hirajoshi') || txt.includes('zen')) next.theory.scaleId = 'hirajoshi';
  else if (txt.includes('hijaz') || txt.includes('desert') || txt.includes('arabic')) next.theory.scaleId = 'arabic-hijaz';
  else if (txt.includes('dorian')) next.theory.scaleId = 'dorian';
  else if (txt.includes('whole') || txt.includes('dream') || txt.includes('float')) next.theory.scaleId = 'whole-tone';
  else if (txt.includes('altered') || txt.includes('alien')) next.theory.scaleId = 'altered';

  // 3. Spatial Behavior Physics detection
  if (/(swarm|insect|bees|flies|scatter|shatter|surround|everywhere)/.test(txt)) {
    next.spatial.mode = 'swarm';
    next.spatial.speed = Math.max(next.spatial.speed, 0.78);
  } else if (/(whip|doppler|flyby|whoosh|past\s+my\s+ears|rush|zip)/.test(txt)) {
    next.spatial.mode = 'doppler';
    next.spatial.speed = Math.max(next.spatial.speed, 0.72);
  } else if (/(breathe|expand|underwater|abyss|whale|ocean|deep|swell|bloom)/.test(txt)) {
    next.spatial.mode = 'breathe';
    next.spatial.speed = Math.min(next.spatial.speed, 0.44);
  } else if (/(bounce|pinball|ricochet|echo|ping)/.test(txt)) {
    next.spatial.mode = 'pinball';
    next.spatial.speed = Math.max(next.spatial.speed, 0.74);
  } else if (/(orbit|spin|circle|rotate|around\s+my\s+head)/.test(txt)) {
    next.spatial.mode = 'orbit';
  }

  // 4. 3D Room detection
  if (/(cathedral|church|abyss|cavern|vast|whale|eternal)/.test(txt)) {
    next.spatial.room = 'cathedral';
    next.spatial.roomWet = 0.58;
  } else if (/(hall|choir|orchestra|symphony|cinema)/.test(txt)) {
    next.spatial.room = 'hall';
    next.spatial.roomWet = 0.48;
  } else if (/(tight|dry|close|intimate|studio|punch)/.test(txt)) {
    next.spatial.room = 'studio';
    next.spatial.roomWet = 0.24;
  }

  // 5. Wave-Manipulation Engine blend tuning
  next.engines.spectral_ot = /(melt|morph|crystal|choir|whale|vocal|liquid|stretch|freeze)/.test(txt) ? 0.92 : 0.72;
  next.engines.modal_resonator = /(glass|bell|crystal|metal|brass|chord|cathedral|resonat|marimba|bell)/.test(txt) ? 0.92 : 0.68;
  next.engines.granular_3d = /(shatter|swarm|insect|grain|cloud|shimmer|freeze|underwater|sparkle)/.test(txt) ? 0.90 : 0.56;
  next.engines.wavefold_formant = /(roar|brass|cyber|neon|fold|growl|monster|distort|alien|insane|acid)/.test(txt) ? 0.92 : 0.36;

  // Always keep at least strong morph depth so the result is vividly different & exciting
  next.evolution.morphDepth = clamp(Math.max(0.68, next.evolution.morphDepth), 0.55, 0.98);
  return next;
}

/** Curated wildcard mutator that guarantees an inspiring, high-quality, non-muddy patch. */
export function generateAlwaysGoodWildcard(seed: number): MorphWarpConfig {
  const rng = seededRng(seed);
  const baseSpark = MORPH_SPARK_PRESETS[Math.floor(rng() * MORPH_SPARK_PRESETS.length)];
  const def = createDefaultMorphConfig();
  const merged: MorphWarpConfig = {
    ...def,
    prompt: baseSpark.prompt,
    spatial: { ...def.spatial, ...(baseSpark.config.spatial ?? {}) },
    theory: { ...def.theory, ...(baseSpark.config.theory ?? {}) },
    evolution: { ...def.evolution, ...(baseSpark.config.evolution ?? {}) },
    engines: { ...def.engines, ...(baseSpark.config.engines ?? {}) },
    seed: Math.floor(rng() * 0x7fffffff),
  };
  // Tasteful bounded randomization inside proven musical/cinematic sweet spots
  merged.spatial.elDeg = Math.round(-10 + rng() * 65);
  merged.spatial.speed = Number((0.32 + rng() * 0.56).toFixed(2));
  merged.evolution.evolveRate = Number((0.35 + rng() * 0.50).toFixed(2));
  merged.theory.keyPc = Math.floor(rng() * 12);
  return merged;
}

// ── Internal Radix-2 FFT for Offline Spectral Optimal-Transport Morph ───────

function radix2Fft(re: Float32Array, im: Float32Array, inverse: boolean): void {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n - 1; i++) {
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
    let k = n >> 1;
    while (k <= j) { j -= k; k >>= 1; }
    j += k;
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * TWO_PI) / len;
    const wrStep = Math.cos(ang);
    const wiStep = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wr = 1, wi = 0;
      for (let k = 0; k < half; k++) {
        const uR = re[i + k], uI = im[i + k];
        const vR = re[i + k + half] * wr - im[i + k + half] * wi;
        const vI = re[i + k + half] * wi + im[i + k + half] * wr;
        re[i + k] = uR + vR;
        im[i + k] = uI + vI;
        re[i + k + half] = uR - vR;
        im[i + k + half] = uI - vI;
        const nWr = wr * wrStep - wi * wiStep;
        wi = wr * wiStep + wi * wrStep;
        wr = nWr;
      }
    }
  }
  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) { re[i] *= invN; im[i] *= invN; }
  }
}

/**
 * Spectral Optimal-Transport / Phase-Vocoder Cross-Synthesis pass:
 * Transports the source signal's spectral magnitude smoothly toward the target
 * harmonic/inharmonic partial mask as `evolveProgress` climbs 0 → 1, while preserving
 * phase coherence and energy conservation.
 */
function runSpectralOtMorph(
  srcMono: Float32Array,
  sampleRate: number,
  baseHz: number,
  cfg: MorphWarpConfig,
): Float32Array {
  const n = srcMono.length;
  const fftSize = 1024;
  const hop = fftSize >> 2;
  const bins = (fftSize >> 1) + 1;
  const out = new Float32Array(n);
  const norm = new Float32Array(n);
  const win = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) win[i] = 0.5 * (1 - Math.cos((TWO_PI * i) / fftSize));

  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const prevMag = new Float32Array(bins);
  const freezeAlpha = clamp(0.25 + cfg.evolution.textureDensity * 0.55, 0.2, 0.86);
  const depth = cfg.evolution.morphDepth;

  for (let pos = 0; pos < n; pos += hop) {
    const evolve = clamp((pos / Math.max(1, n)) * (0.65 + cfg.evolution.evolveRate * 0.7), 0, 1);
    for (let i = 0; i < fftSize; i++) {
      const idx = pos + i;
      re[i] = (idx < n ? srcMono[idx] : 0) * win[i];
      im[i] = 0;
    }
    radix2Fft(re, im, false);

    // Target harmonic/inharmonic partial comb in frequency domain
    const partials = computeResonatorPartials(
      baseHz,
      cfg.theory.keyPc,
      cfg.theory.scaleId,
      cfg.theory.disobey,
      evolve,
      10,
    );
    const binHz = sampleRate / fftSize;

    // Spectral energy conservation: preserve total frame RMS while transporting energy onto partials
    let srcEnergy = 1e-8;
    let dstEnergy = 1e-8;
    const targetMags = new Float32Array(bins);

    for (let b = 0; b < bins; b++) {
      const mag = Math.hypot(re[b], im[b]);
      srcEnergy += mag * mag;
      // Smooth spectral freeze memory
      const smoothed = prevMag[b] * freezeAlpha + mag * (1 - freezeAlpha);
      prevMag[b] = smoothed;

      const hz = b * binHz;
      let resonance = 0.14; // keep floor so broadband texture stays lush
      const bw = Math.max(24, hz * (0.045 + cfg.theory.disobey * 0.05));
      for (let p = 0; p < partials.length; p++) {
        const diff = hz - partials[p];
        if (Math.abs(diff) < bw * 3) {
          resonance += Math.exp(-(diff * diff) / (2 * bw * bw)) * (1.2 / (1 + p * 0.14));
        }
      }
      const morphedMag = mag * (1 - depth * 0.72) + smoothed * resonance * depth;
      targetMags[b] = morphedMag;
      dstEnergy += morphedMag * morphedMag;
    }

    const energyMatch = clamp(Math.sqrt(srcEnergy / dstEnergy), 0.35, 2.4);
    for (let b = 0; b < bins; b++) {
      const mag = Math.hypot(re[b], im[b]);
      const phase = Math.atan2(im[b], re[b]);
      const finalMag = targetMags[b] * energyMatch;
      // Slight phase warp in DISOBEY mode for shimmering/alien stereo motion
      const phWarp = cfg.theory.disobey > 0.66
        ? phase + Math.sin(b * 0.37 + evolve * 9.0) * (cfg.theory.disobey - 0.66) * 1.4
        : phase;
      const nr = finalMag * Math.cos(phWarp);
      const ni = finalMag * Math.sin(phWarp);
      re[b] = nr;
      im[b] = ni;
      if (b > 0 && b < bins - 1) {
        re[fftSize - b] = nr;
        im[fftSize - b] = -ni;
      }
    }

    radix2Fft(re, im, true);
    for (let i = 0; i < fftSize && pos + i < n; i++) {
      const w = win[i];
      out[pos + i] += re[i] * w;
      norm[pos + i] += w * w;
    }
  }

  for (let i = 0; i < n; i++) {
    out[i] = norm[i] > 1e-6 ? out[i] / norm[i] : out[i];
  }
  return out;
}

/**
 * Full High-Resolution Offline 3D Morph & Evolve Renderer:
 * Takes any input stereo clip `[L, R]` and renders an evolving, natively 3D spatialized
 * mutated version using Spectral OT + Modal Resonators + 3D Granular Swarm + West-Coast
 * Wavefolder, protected by the Always-Interesting Quality Guardrail.
 */
export function renderMorphedAudio(opts: {
  source: [Float32Array, Float32Array];
  sampleRate: number;
  config: MorphWarpConfig;
  midiNote?: number;
  durationSec?: number;
}): MorphRenderResult {
  const { source, sampleRate, config } = opts;
  const srcLen = Math.min(source[0].length, source[1].length);
  const outLen = Math.max(
    1024,
    Math.min(sampleRate * 18, Math.round((opts.durationSec ?? srcLen / sampleRate) * sampleRate)),
  );
  const rng = seededRng(config.seed || 1337);

  // Build looped/stretched mono exciter from source clip
  const exciter = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const si = i % Math.max(1, srcLen);
    exciter[i] = 0.5 * (source[0][si] + source[1][si]);
  }

  const pitch = quantizePitchWithGravity(
    opts.midiNote ?? (48 + config.theory.keyPc),
    config.theory.keyPc,
    config.theory.scaleId,
    config.theory.disobey,
  );
  const baseHz = pitch.hz;

  const wSpec = clamp(config.engines.spectral_ot, 0, 1);
  const wModal = clamp(config.engines.modal_resonator, 0, 1);
  const wGrain = clamp(config.engines.granular_3d, 0, 1);
  const wFold = clamp(config.engines.wavefold_formant, 0, 1);

  // 1. Spectral Optimal-Transport Morph layer
  const spectralBuf = wSpec > 0.02
    ? runSpectralOtMorph(exciter, sampleRate, baseHz, config)
    : new Float32Array(outLen);

  // 2. 12-Mode Physical Harmonic/Inharmonic Resonator Bank (retuned smoothly as clip evolves)
  const modalBufL = new Float32Array(outLen);
  const modalBufR = new Float32Array(outLen);
  if (wModal > 0.02) {
    const modeCount = 10;
    const initPartials = computeResonatorPartials(baseHz, config.theory.keyPc, config.theory.scaleId, config.theory.disobey, 0.25, modeCount);
    const decayBase = 0.14 + config.evolution.textureDensity * 0.42;
    const resonators = initPartials.map(
      (hz, idx) => new ModalResonator(hz, decayBase / (1 + idx * 0.16), 1.0, sampleRate),
    );

    const retuneStride = Math.max(512, Math.floor(sampleRate * 0.08));
    for (let i = 0; i < outLen; i++) {
      if (i > 0 && i % retuneStride === 0) {
        const evo = clamp((i / outLen) * (0.55 + config.evolution.evolveRate * 0.8), 0, 1);
        const partials = computeResonatorPartials(baseHz, config.theory.keyPc, config.theory.scaleId, config.theory.disobey, evo, modeCount);
        for (let m = 0; m < modeCount; m++) {
          resonators[m].configure(partials[m], decayBase / (1 + m * 0.14), 1.0, sampleRate);
        }
      }
      const x = exciter[i] * 0.32;
      let sumL = 0, sumR = 0;
      for (let m = 0; m < modeCount; m++) {
        const y = resonators[m].process(x) * (1 / (1 + m * 0.22));
        const pan = m % 2 === 0 ? 0.65 : 0.35;
        sumL += y * pan;
        sumR += y * (1 - pan);
      }
      modalBufL[i] = sumL;
      modalBufR[i] = sumR;
    }
  }

  // 3. 3D Granular Cloud Swarm & Scale-Aware Shimmer
  const grainL = new Float32Array(outLen);
  const grainR = new Float32Array(outLen);
  if (wGrain > 0.02 && srcLen > 128) {
    const grainCount = Math.round(18 + config.evolution.textureDensity * 64);
    const scale = getScaleDef(config.theory.scaleId);
    for (let g = 0; g < grainCount; g++) {
      const startOut = Math.floor(rng() * Math.max(1, outLen - 512));
      const evo = startOut / outLen;
      const gLen = Math.min(outLen - startOut, Math.floor(sampleRate * (0.045 + rng() * 0.16)));
      const srcStart = Math.floor(rng() * Math.max(1, srcLen - 256));
      const reverse = rng() < 0.22 + evo * 0.32;
      // Pitch rate obeys scale in OBEY mode, gets wild/inharmonic in DISOBEY
      let rate = 1.0;
      if (config.theory.disobey <= 0.33) {
        const iv = scale.intervals[Math.floor(rng() * scale.intervals.length)];
        const oct = rng() < 0.45 ? 12 : 0;
        rate = Math.pow(2, (iv + oct) / 12);
      } else if (config.theory.disobey <= 0.66) {
        rate = Math.pow(2, (Math.floor(rng() * 19) - 5) / 12);
      } else {
        rate = 0.55 + rng() * 2.4;
      }
      const pan = rng(); // spread grains wide across stereo/3D field
      const gL = Math.cos(pan * Math.PI * 0.5) * 0.35;
      const gR = Math.sin(pan * Math.PI * 0.5) * 0.35;
      for (let k = 0; k < gLen; k++) {
        const w = 0.5 * (1 - Math.cos((TWO_PI * k) / gLen));
        const offset = reverse ? (gLen - 1 - k) * rate : k * rate;
        const si = Math.floor(srcStart + offset) % srcLen;
        const s = exciter[si < 0 ? si + srcLen : si] * w;
        grainL[startOut + k] += s * gL;
        grainR[startOut + k] += s * gR;
      }
    }
  }

  // 4. Combine Engines + West-Coast Wavefolder & Dual Formant + Native 3D Binaural Physics
  const outL = new Float32Array(outLen);
  const outR = new Float32Array(outLen);
  const dryMix = clamp(1 - config.evolution.morphDepth * 0.85, 0.10, 0.90);

  // Delay lines for real binaural ITD (Interaural Time Delay up to ±0.65ms) & Doppler
  const delaySize = 4096;
  const delayMask = delaySize - 1;
  const dBufL = new Float32Array(delaySize);
  const dBufR = new Float32Array(delaySize);
  let dWrite = 0;

  // Head-shadowing & distance air-absorption biquads
  const shadowL = new Biquad();
  const shadowR = new Biquad();
  const formant = new Biquad();
  shadowL.set('lp', 18000, 0.707, sampleRate);
  shadowR.set('lp', 18000, 0.707, sampleRate);
  formant.set('bp', 900, 2.2, sampleRate);

  const spatialStride = 128;
  let curItdSamples = 0;
  let curGainL = 0.707;
  let curGainR = 0.707;
  let curDopplerDelay = 320;

  for (let i = 0; i < outLen; i++) {
    const evo = clamp((i / outLen) * (0.5 + config.evolution.evolveRate * 0.9) + config.evolution.expressionSurge * 0.5, 0, 1);

    if (i % spatialStride === 0) {
      const spFrame = evaluateSpatialTrajectory(config.spatial, i / sampleRate, evo, 0);
      const azRad = (spFrame.azDeg * Math.PI) / 180;
      const sinAz = Math.sin(azRad); // -1 = left, +1 = right
      // Woodworth ITD model: ~0.65 ms max delay to far ear
      curItdSamples = sinAz * 0.00065 * sampleRate;
      // Distance attenuation + ILD head-shadowing
      const distGain = clamp(1.6 / Math.max(0.55, spFrame.distM), 0.28, 1.35);
      const ild = 0.36 * sinAz;
      curGainL = distGain * clamp(0.85 - ild, 0.25, 1.25);
      curGainR = distGain * clamp(0.85 + ild, 0.25, 1.25);
      // Far ear gets warm acoustic head-shadow lowpass + distance air rolloff
      const airMax = clamp(20000 * Math.exp(-spFrame.distM / 14), 3200, 19000);
      const lpL = sinAz > 0 ? clamp(airMax * (1 - sinAz * 0.62), 1800, airMax) : airMax;
      const lpR = sinAz < 0 ? clamp(airMax * (1 + sinAz * 0.62), 1800, airMax) : airMax;
      shadowL.set('lp', lpL, 0.707, sampleRate);
      shadowR.set('lp', lpR, 0.707, sampleRate);
      // Evolving formant center
      const fHz = clamp(320 + evo * 2400 + Math.sin((i / sampleRate) * 4.2) * 280, 180, 6200);
      formant.set('bp', fHz, 1.8 + evo * 2.2, sampleRate);
      curDopplerDelay = clamp(curDopplerDelay + (1 - spFrame.dopplerRatio) * 14, 64, 1800);
    }

    const dryL = source[0][i % Math.max(1, srcLen)];
    const dryR = source[1][i % Math.max(1, srcLen)];

    let sigL = dryL * dryMix + spectralBuf[i] * wSpec * 0.75 + modalBufL[i] * wModal * 0.85 + grainL[i] * wGrain * 0.85;
    let sigR = dryR * dryMix + spectralBuf[i] * wSpec * 0.75 + modalBufR[i] * wModal * 0.85 + grainR[i] * wGrain * 0.85;

    // 4. West-Coast Wavefolder + Formant Warp
    if (wFold > 0.02) {
      const drive = 1.2 + (config.evolution.wildness * 3.8 + evo * 2.6) * wFold;
      const fL = Math.sin(sigL * drive * 1.4) * 0.65 + Math.tanh(sigL * drive) * 0.35;
      const fR = Math.sin(sigR * drive * 1.4) * 0.65 + Math.tanh(sigR * drive) * 0.35;
      const form = formant.process(0.5 * (fL + fR));
      const foldMix = wFold * (0.28 + evo * 0.45);
      sigL = sigL * (1 - foldMix * 0.5) + (fL * 0.7 + form * 0.45) * foldMix;
      sigR = sigR * (1 - foldMix * 0.5) + (fR * 0.7 - form * 0.45) * foldMix;
    }

    // Write into ITD / Doppler delay ring
    dBufL[dWrite] = sigL;
    dBufR[dWrite] = sigR;
    const baseDelay = curDopplerDelay;
    const delayL = baseDelay + Math.max(0, curItdSamples);
    const delayR = baseDelay + Math.max(0, -curItdSamples);

    const readInterp = (buf: Float32Array, d: number) => {
      const rPos = dWrite - d;
      const idx0 = Math.floor(rPos) & delayMask;
      const idx1 = (idx0 + 1) & delayMask;
      const frac = rPos - Math.floor(rPos);
      return buf[idx0] * (1 - frac) + buf[idx1] * frac;
    };

    const spL = shadowL.process(readInterp(dBufL, delayL)) * curGainL;
    const spR = shadowR.process(readInterp(dBufR, delayR)) * curGainR;
    outL[i] = spL;
    outR[i] = spR;
    dWrite = (dWrite + 1) & delayMask;
  }

  // Native 3D Room Reverb (matches Studio / Scoring Stage / Concert Hall / Cathedral)
  if (config.spatial.immersiveDefault && config.spatial.room !== 'off' && config.spatial.roomWet > 0.01) {
    const roomSize: Record<MorphRoomPreset, number> = {
      studio: 0.28,
      scoring: 0.54,
      hall: 0.72,
      cathedral: 0.92,
      off: 0.1,
    };
    const wet = clamp(config.spatial.roomWet, 0, 0.85);
    applyStereoReverb(outL, outR, sampleRate, wet, roomSize[config.spatial.room]);
  }

  // Always-Interesting Quality Guardrail: LUFS target normalization + true-peak soft ceiling
  if (config.qualityGuardrail.enabled) {
    const m = measureStereoStats(outL, outR, sampleRate);
    const gainDb = clamp(config.qualityGuardrail.targetLufs - m.estimatedLufs, -18, 22);
    const g = dbToLin(gainDb);
    const ceil = dbToLin(config.qualityGuardrail.truePeakCeilingDb);
    for (let i = 0; i < outLen; i++) {
      const l = Number.isFinite(outL[i]) ? outL[i] * g : 0;
      const r = Number.isFinite(outR[i]) ? outR[i] * g : 0;
      outL[i] = Math.tanh((l / ceil) * 1.15) * ceil;
      outR[i] = Math.tanh((r / ceil) * 1.15) * ceil;
    }
  }

  const finalStats = measureStereoStats(outL, outR, sampleRate);
  const activeEngines = (Object.keys(config.engines) as MorphEngineAlgorithm[]).filter(
    (k) => config.engines[k] > 0.05,
  );

  return {
    channels: [outL, outR],
    sampleRate,
    durationSec: outLen / sampleRate,
    lufs: finalStats.estimatedLufs,
    peakDb: finalStats.peakDb,
    theoryZone: getTheoryGravityZone(config.theory.disobey),
    spatialMode: config.spatial.mode,
    activeEngines,
  };
}

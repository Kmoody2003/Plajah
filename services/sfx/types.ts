/**
 * services/sfx/types.ts — Canonical data contracts for Plajah Sound FX Studio.
 *
 * Shared across:
 *   - Plajah Forge (`PlajahForgeWorkspace`)
 *   - Fabula Post-Production (`AUDIO → SOUND DESIGN`, matching FABULA_SOUND_DESIGN_SPEC.md)
 *   - Chora DAW & KERA Sampler (`TimelineView`, `BeatsRoom`, `KeraPanel`)
 *   - Server API routes (`routes/sfxStudio.ts`, `services/genCloud/*`)
 *
 * Pure TypeScript module — safe in Node, Web Workers, and browsers.
 */

export type UcsCategoryId =
  | 'AMB'
  | 'ROOM'
  | 'CROWD'
  | 'FGHT'
  | 'EXPL'
  | 'FOLEY'
  | 'WSH'
  | 'WEAP'
  | 'MECH'
  | 'WETH'
  | 'WATR'
  | 'FIRE'
  | 'CREA'
  | 'SCIFI'
  | 'UI'
  | 'CINE';

export type SfxLicenseType =
  | 'owned'
  | 'CC0'
  | 'PD'
  | 'CC-BY'
  | 'partner'
  | 'user-attested'
  | 'ai-generated'
  | 'unknown';

export interface RightsManifest {
  sourceProvider:
    | 'plajah-essentials'
    | 'wikimedia'
    | 'internet-archive'
    | 'openverse'
    | 'freesound'
    | 'user'
    | 'local-ai'
    | 'plajah-cloud'
    | 'elevenlabs-byok'
    | 'kera-clone'
    | string;
  sourceAssetId?: string;
  sourceUrl?: string;
  creator?: string;
  licenseType: SfxLicenseType;
  licenseVersion?: string;
  licenseSnapshotUrl?: string;
  acquiredAt: string;
  redistributionAllowed: boolean;
  commercialUse: 'allowed' | 'restricted' | 'unknown';
  attribution?: { required: boolean; text?: string };
  aiTraining: 'allowed' | 'prohibited' | 'unknown';
  receiptId?: string;
  /** Honest user-facing provenance note (never hides unknown/user-supplied status). */
  notice?: string;
}

export interface GenerationProvenance {
  runtime: 'procedural' | 'code' | 'kera-clone' | 'local-gpu' | 'plajah-cloud' | 'byok';
  engineId: string;
  modelName?: string;
  prompt: string;
  seed?: number;
  durationSec?: number;
  payer?: 'free-local' | 'plajah-credits' | 'user-api-key';
  creditsCharged?: number;
  requestId?: string;
  generatedAt: string;
}

export type ProceduralEngineId =
  | 'impact_punch'
  | 'explosion_debris'
  | 'room_tone'
  | 'crowd_walla'
  | 'rain_weather'
  | 'wind_air'
  | 'water_liquid'
  | 'fire_crackle'
  | 'footstep_foley'
  | 'whoosh_passby'
  | 'mechanical_door'
  | 'creature_nature'
  | 'scifi_energy'
  | 'cinema_ui';

export interface ProceduralRecipe {
  engine: ProceduralEngineId;
  /** Sub-variant or material character (e.g. 'wet_bone', 'subway_tile', 'tin_roof', 'gravel'). */
  variant: string;
  /** Fundamental / center frequency in Hz (engine-dependent). */
  baseFreqHz: number;
  /** Brightness / spectral tilt 0..1. */
  brightness: number;
  /** Material hardness / transient sharpness 0..1. */
  hardness: number;
  /** Weight / low-end body 0..1. */
  weight: number;
  /** Event density / crowd size / droplet rate 0..1. */
  density: number;
  /** Distance / room wetness 0..1. */
  distance: number;
  /** Natural randomness / organic drift 0..1. */
  chaos: number;
  /** Stereo decorrelation / width 0..1. */
  width: number;
  /** Seamless loopable texture flag (ideal for ambiences, room tones, crowds). */
  seamlessLoop?: boolean;
  /** Optional extra numeric parameters for specialized engines. */
  extras?: Record<string, number>;
}

export interface CodeDspRecipe {
  /** Safe DSP expression language or structured node graph source code. */
  code: string;
  /** Optional named user parameters exposed to the XY pad and sliders. */
  params?: Record<string, number>;
}

export interface AcousticMode {
  freqHz: number;
  amp: number;
  decaySec: number;
}

export type AcousticArchetype =
  | 'impact'
  | 'ambience'
  | 'crowd'
  | 'whoosh'
  | 'tonal'
  | 'texture';

export interface AcousticDna {
  id: string;
  sourceName: string;
  sampleRate: number;
  durationSec: number;
  channels: number;
  archetype: AcousticArchetype;
  /** 24 log-spaced spectral energy bands (40 Hz .. 16 kHz), normalized 0..1. */
  spectralBands: number[];
  /** Band center frequencies in Hz matching `spectralBands`. */
  bandCentersHz: number[];
  /** Top damped resonant modes extracted from the signal. */
  modes: AcousticMode[];
  /** 64-point normalized amplitude envelope (0..1). */
  ampEnvelope: number[];
  attackSec: number;
  decaySec: number;
  rmsDb: number;
  peakDb: number;
  crestDb: number;
  /** 0 = strongly tonal, 1 = broadband noise/texture. */
  spectralFlatness: number;
  zeroCrossingRate: number;
  /** Dominant temporal envelope modulation frequency in Hz (e.g. 3–6 Hz for crowd speech). */
  modRateHz: number;
  modDepth: number;
  /** Stereo decorrelation width 0 = mono, 1 = wide decorrelated stereo. */
  stereoWidth: number;
  /** Dominant pitch/sub body frequency in Hz (for punches/impacts/tonals). */
  fundamentalHz: number;
  /** High-frequency transient snap energy ratio 0..1. */
  transientRatio: number;
}

export type CloneSynthMode = 'seamless_texture' | 'modal_impact' | 'granular_hybrid';

export interface KeraCloneRecipe {
  mode: CloneSynthMode;
  dna: AcousticDna;
  /** Source audio reference key (OPFS/in-memory id) for granular_hybrid; optional for pure resynth. */
  sourceAudioKey?: string;
  /** Generative variation amount 0..1 (0 = faithful clone, 1 = wild new evolution). */
  variation: number;
  /** Pitch / physical size shift in semitones (-24..+24). */
  sizeSemitones: number;
  /** Low-end body / weight boost 0..1. */
  weight: number;
  /** Attack crispness & high-mode hardness 0..1. */
  hardness: number;
  /** Grain / event density 0..1. */
  density: number;
  /** Space / room distance 0..1. */
  distance: number;
  /** Generate seamlessly loopable output. */
  seamlessLoop: boolean;
  /** Number of round-robin variations to compile when exporting to KERA Sampler. */
  roundRobins: number;
}

export type SfxLayerSourceKind =
  | 'procedural'
  | 'code'
  | 'clone'
  | 'sample'
  | 'library'
  | 'ai';

export interface SfxLayer {
  id: string;
  name: string;
  role: 'transient' | 'body' | 'texture' | 'tail' | 'layer';
  color: string;
  sourceKind: SfxLayerSourceKind;
  /** Reference to a catalog asset or user sample when sourceKind is 'sample' | 'library' | 'ai'. */
  assetId?: string;
  audioUrl?: string;
  procedural?: ProceduralRecipe;
  codeDsp?: CodeDspRecipe;
  clone?: KeraCloneRecipe;
  enabled: boolean;
  muted: boolean;
  solo: boolean;
  /** Start offset inside the cue timeline in seconds. */
  offsetSec: number;
  /** Trim in/out relative to the layer's own audio in seconds. */
  trimStartSec: number;
  trimEndSec?: number;
  fadeInSec: number;
  fadeOutSec: number;
  /** Gain in dB (-36..+12). */
  gainDb: number;
  /** Stereo pan (-1..+1). */
  pan: number;
  /** Pitch shift in semitones (-24..+24). */
  pitchSemis: number;
  /** Playback rate multiplier (0.25..4). */
  rate: number;
  reverse: boolean;
  loop: boolean;
  /** Per-layer filter cutoffs in Hz (0 = off). */
  hpfHz: number;
  lpfHz: number;
  /** How strongly XY pad X (-1..+1) and Y (-1..+1) modulate this layer's level/tone. */
  xyWeightX?: number;
  xyWeightY?: number;
}

export interface MasterSoundChain {
  /** Output gain in dB (-24..+12). */
  outputGainDb: number;
  /** 3-band mastering EQ in dB (-12..+12): low (120Hz), mid (1.2kHz), high (6.5kHz). */
  eqLowDb: number;
  eqMidDb: number;
  eqHighDb: number;
  /** Transient punch shaper (-1 soften .. +1 slam). */
  transientPunch: number;
  /** Analog tape / soft-clip warmth saturation (0..1). */
  saturation: number;
  /** Algorithmic stereo room / hall reverb wet mix (0..1). */
  reverbMix: number;
  /** Room size / decay (0..1, 0.1 = tight booth, 0.9 = cathedral/canyon). */
  reverbSize: number;
  /** True-peak brickwall limiter ceiling in dBFS (default -1.0). */
  limiterCeilingDb: number;
  /** Target integrated loudness normalization when normalize=true (e.g. -14 LUFS). */
  normalize: boolean;
  targetLufs: number;
  /** Crossfade window in seconds for making rendered textures seamlessly loopable (0 = off). */
  seamlessLoopSec: number;
}

export interface SfxXyPerformance {
  /** Normalized X coordinate 0..1 (typically Material / Size / Space). */
  x: number;
  /** Normalized Y coordinate 0..1 (typically Intensity / Energy / Density). */
  y: number;
  xLabel: string;
  yLabel: string;
  /** Trigger style: 'oneshot' for hits/punches/doors, 'continuous' for ambiences/crowds/wind/whooshes. */
  mode: 'oneshot' | 'continuous';
}

export interface SfxDesign {
  id: string;
  name: string;
  prompt?: string;
  category: UcsCategoryId;
  subcategory: string;
  tags: string[];
  projectId?: string;
  shotId?: string;
  cueTimeSec: number;
  durationSec: number;
  version: number;
  sampleRate: number;
  channels: 1 | 2;
  seed: number;
  xy: SfxXyPerformance;
  layers: SfxLayer[];
  master: MasterSoundChain;
  rights: RightsManifest;
  generation?: GenerationProvenance;
  createdAt: string;
  updatedAt: string;
}

export interface SfxRenderReceipt {
  id: string;
  soundDesignId: string;
  designVersion: number;
  sampleRate: number;
  bitDepth: 16 | 24;
  channels: 1 | 2;
  durationSec: number;
  peakDb: number;
  rmsDb: number;
  estimatedLufs: number;
  checksum: string;
  renderedAt: string;
  timelineClipId?: string;
}

export interface SfxLibraryAsset {
  id: string;
  title: string;
  description: string;
  category: UcsCategoryId;
  subcategory: string;
  tags: string[];
  durationSec: number;
  sampleRate: number;
  channels: 1 | 2;
  format: 'procedural' | 'wav' | 'mp3' | 'ogg' | 'flac' | 'aiff' | 'm4a';
  /** Present for Plajah Essentials procedural presets — renders immediately with zero downloads. */
  presetDesign?: Omit<SfxDesign, 'id' | 'version' | 'createdAt' | 'updatedAt' | 'cueTimeSec'>;
  /** Present for remote Open-Source or User-Imported audio files. */
  previewUrl?: string;
  downloadUrl?: string;
  localKey?: string;
  waveformPeaks?: number[];
  checksum?: string;
  favorite?: boolean;
  rights: RightsManifest;
  generation?: GenerationProvenance;
}

export const DEFAULT_MASTER_CHAIN: MasterSoundChain = {
  outputGainDb: 0,
  eqLowDb: 0,
  eqMidDb: 0,
  eqHighDb: 0,
  transientPunch: 0,
  saturation: 0.08,
  reverbMix: 0.12,
  reverbSize: 0.35,
  limiterCeilingDb: -1.0,
  normalize: true,
  targetLufs: -14,
  seamlessLoopSec: 0,
};

export const LAYER_COLORS = [
  '#00DAF3', // Layer A — Transient (Cyan)
  '#FF8C00', // Layer B — Body (Amber)
  '#B84DFF', // Layer C — Texture (Violet)
  '#06D6A0', // Layer D — Tail / Space (Emerald)
  '#FF2E88',
  '#FFC24B',
  '#57E389',
  '#38BDF8',
];

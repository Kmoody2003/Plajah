/**
 * cinemaPipeline.ts — Plajah Render Cinema (`plajah.cinema/1`) Unified Frame Graph & Planner.
 *
 * Unifies:
 *   • Playkit / Plajah Render real-time WebGPU engine (hybrid GI, CSM, GSR upscale, crowds)
 *   • Argilla 3D & Character Rigger animation shots (Blender/Cinema 4D depth, everyday simplicity)
 *   • Fabula HyperRender & Pixels video/VFX pipelines (GOP chunking, bitstream passthrough, LUTs)
 *
 * Strictly obeys `docs/PLAJAH_RENDERER.md` Rule 1 (zero Three.js / DOM imports) and Rule 4
 * (deterministic seed + rational time so games, multi-device render farms, and video masters
 * generate bit-identical frames).
 */

export const PLAJAH_CINEMA_SCHEMA = 'plajah.cinema/1' as const;

export type CinemaPresetId = 'instant-preview' | 'filmic-24' | 'filmic-30' | 'master-4k' | 'broadcast-60';

export type CinemaSourceFormat = '3d-scene' | 'character-turntable' | 'fabula-timeline' | 'pixels-vfx' | 'hybrid-3d-video';

export type CinemaToneMapper = 'agx-filmic' | 'aces-filmic' | 'neutral-hdr' | 'kodak-2383';

export type CinemaGiMode = 'none' | 'sh-probes' | 'restir-hybrid' | 'neural-radiance-cache';

export interface CinemaLookConfig {
  toneMapper: CinemaToneMapper;
  exposure: number;
  /** Physical shutter angle in degrees (180° = classic 1/48s cinema motion blur at 24 fps). */
  shutterAngleDeg: number;
  motionBlurStrength: number; // 0..1
  /** Depth-of-field bokeh intensity (0 = deep focus, 1 = cinematic f/1.4 shallow focus). */
  bokehDofStrength: number;
  focusDistanceM: number;
  /** Subtle warm film halation bloom around bright speculars & practical lights. */
  halationStrength: number; // 0..1
  /** Deterministic organic 35mm film grain amount (0..0.18). */
  filmGrainAmount: number;
  /** Global illumination quality tier. */
  giMode: CinemaGiMode;
  /** Sparse GI / bounce sample count before NPU/wavelet denoising (1..8). */
  giSamplesPerPixel: number;
  /** Edge-aware G-buffer neural/À-Trous denoiser enabled. */
  neuralDenoise: boolean;
  /** Snapdragon GSR / temporal filmic super-resolution enabled. */
  superResolution: boolean;
  /** Volumetric atmosphere / godrays / froxel fog pass enabled. */
  volumetrics: boolean;
}

export interface CinemaPredictiveConfig {
  /** Enable motion-vector predictive intermediate frame synthesis (2×–3× speed boost!). */
  enabled: boolean;
  /** Maximum frame stride between full shaded keyframes (1 = off, 2 = 2× boost, 3 = 3× boost). */
  maxKeyframeStride: 1 | 2 | 3;
  /** Automatically force stride = 1 on scene cuts, rapid whip-pans, or strobe flashes. */
  cutSafeGuard: boolean;
  /** Angular velocity threshold (deg/frame) above which stride steps down toward 1. */
  panThresholdDegPerFrame: number;
  /** Use analytical 3D camera/object motion vectors + forward/backward occlusion check. */
  use3dMotionVectors: boolean;
}

export interface CinemaRenderPreset {
  id: CinemaPresetId;
  label: string;
  tagline: string;
  defaultWidth: number;
  defaultHeight: number;
  defaultFps: 24 | 30 | 60;
  internalRenderScale: number; // 0.5..1.0 (upscaled via GSR / temporal SR)
  look: CinemaLookConfig;
  predictive: CinemaPredictiveConfig;
  /** Bitrate in bps at 1080p baseline (scales linearly with pixel count & fps). */
  baselineBitrate1080p: number;
}

export const CINEMA_RENDER_PRESETS: Record<CinemaPresetId, CinemaRenderPreset> = {
  'instant-preview': {
    id: 'instant-preview',
    label: 'Instant Draft',
    tagline: 'Ultra-fast 3× predictive layout & lighting review on any phone or laptop.',
    defaultWidth: 1280,
    defaultHeight: 720,
    defaultFps: 24,
    internalRenderScale: 0.65,
    look: {
      toneMapper: 'agx-filmic',
      exposure: 1.04,
      shutterAngleDeg: 180,
      motionBlurStrength: 0.35,
      bokehDofStrength: 0.15,
      focusDistanceM: 4.5,
      halationStrength: 0.12,
      filmGrainAmount: 0.012,
      giMode: 'sh-probes',
      giSamplesPerPixel: 1,
      neuralDenoise: true,
      superResolution: true,
      volumetrics: false,
    },
    predictive: {
      enabled: true,
      maxKeyframeStride: 3,
      cutSafeGuard: true,
      panThresholdDegPerFrame: 4.5,
      use3dMotionVectors: true,
    },
    baselineBitrate1080p: 8_000_000,
  },
  'filmic-24': {
    id: 'filmic-24',
    label: 'Filmic 24 fps',
    tagline: 'True cinema cadence (180° shutter), ReSTIR GI, AgX grade, GSR upscale & 2× predictive boost.',
    defaultWidth: 1920,
    defaultHeight: 1080,
    defaultFps: 24,
    internalRenderScale: 0.75,
    look: {
      toneMapper: 'agx-filmic',
      exposure: 1.06,
      shutterAngleDeg: 180,
      motionBlurStrength: 0.72,
      bokehDofStrength: 0.42,
      focusDistanceM: 4.2,
      halationStrength: 0.28,
      filmGrainAmount: 0.022,
      giMode: 'restir-hybrid',
      giSamplesPerPixel: 2,
      neuralDenoise: true,
      superResolution: true,
      volumetrics: true,
    },
    predictive: {
      enabled: true,
      maxKeyframeStride: 2,
      cutSafeGuard: true,
      panThresholdDegPerFrame: 3.5,
      use3dMotionVectors: true,
    },
    baselineBitrate1080p: 16_000_000,
  },
  'filmic-30': {
    id: 'filmic-30',
    label: 'Filmic 30 fps',
    tagline: 'Crisp streaming & broadcast animation with hybrid GI, bokeh DOF & 2× predictive boost.',
    defaultWidth: 1920,
    defaultHeight: 1080,
    defaultFps: 30,
    internalRenderScale: 0.75,
    look: {
      toneMapper: 'aces-filmic',
      exposure: 1.05,
      shutterAngleDeg: 180,
      motionBlurStrength: 0.65,
      bokehDofStrength: 0.36,
      focusDistanceM: 4.5,
      halationStrength: 0.22,
      filmGrainAmount: 0.018,
      giMode: 'restir-hybrid',
      giSamplesPerPixel: 2,
      neuralDenoise: true,
      superResolution: true,
      volumetrics: true,
    },
    predictive: {
      enabled: true,
      maxKeyframeStride: 2,
      cutSafeGuard: true,
      panThresholdDegPerFrame: 3.2,
      use3dMotionVectors: true,
    },
    baselineBitrate1080p: 18_000_000,
  },
  'master-4k': {
    id: 'master-4k',
    label: 'Master 4K Cinema',
    tagline: 'Full-keyframe 4K mastering with Neural Radiance Cache GI, 10-bit HEVC/ProRes, and farm burst.',
    defaultWidth: 3840,
    defaultHeight: 2160,
    defaultFps: 24,
    internalRenderScale: 0.85,
    look: {
      toneMapper: 'agx-filmic',
      exposure: 1.06,
      shutterAngleDeg: 180,
      motionBlurStrength: 0.82,
      bokehDofStrength: 0.48,
      focusDistanceM: 4.2,
      halationStrength: 0.32,
      filmGrainAmount: 0.02,
      giMode: 'neural-radiance-cache',
      giSamplesPerPixel: 4,
      neuralDenoise: true,
      superResolution: true,
      volumetrics: true,
    },
    predictive: {
      enabled: false,
      maxKeyframeStride: 1,
      cutSafeGuard: true,
      panThresholdDegPerFrame: 2.0,
      use3dMotionVectors: true,
    },
    baselineBitrate1080p: 24_000_000,
  },
  'broadcast-60': {
    id: 'broadcast-60',
    label: 'Smooth 60 fps',
    tagline: 'Game-engine fluid 60 fps trailers & motion graphics with 3× predictive frame synthesis.',
    defaultWidth: 1920,
    defaultHeight: 1080,
    defaultFps: 60,
    internalRenderScale: 0.72,
    look: {
      toneMapper: 'aces-filmic',
      exposure: 1.05,
      shutterAngleDeg: 144,
      motionBlurStrength: 0.42,
      bokehDofStrength: 0.22,
      focusDistanceM: 5.0,
      halationStrength: 0.18,
      filmGrainAmount: 0.01,
      giMode: 'restir-hybrid',
      giSamplesPerPixel: 1,
      neuralDenoise: true,
      superResolution: true,
      volumetrics: true,
    },
    predictive: {
      enabled: true,
      maxKeyframeStride: 3,
      cutSafeGuard: true,
      panThresholdDegPerFrame: 2.8,
      use3dMotionVectors: true,
    },
    baselineBitrate1080p: 22_000_000,
  },
};

export interface CinemaPassNode {
  id: string;
  label: string;
  processor: 'cpu' | 'gpu' | 'npu' | 'media-engine';
  stageOffsetFrames: 1 | 0 | -1; // +1 = CPU lookahead, 0 = GPU frame N, -1 = NPU/Encode frame N-1
  enabled: boolean;
  estimatedMs: number;
  note: string;
}

export interface PlajahRenderJobSpec {
  schema: typeof PLAJAH_CINEMA_SCHEMA;
  jobId: string;
  title: string;
  sourceFormat: CinemaSourceFormat;
  presetId: CinemaPresetId;
  seed: number;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  totalFrames: number;
  internalWidth: number;
  internalHeight: number;
  internalScale: number;
  look: CinemaLookConfig;
  predictive: CinemaPredictiveConfig;
  /** Video delivery format shared with Fabula HyperRender & Pixels. */
  codec: 'h264' | 'h265' | 'av1' | 'vp9' | 'prores';
  bitrateBps: number;
  /** GOP chunk size (frames) for multi-device render farm & lossless splicing. */
  gopFrames: number;
  /** Optional audio stem presence (mixed via Fabula OfflineAudio / MediaCodec). */
  hasAudio: boolean;
  /** Allow multi-device LAN / account Render Farm workers. */
  allowLocalFarm: boolean;
  /** Opt-in Plajah Cloud GPU burst (strictly gated by explicit user consent!). */
  cloudBurst: {
    enabled: boolean;
    consentGranted: boolean;
    maxCloudWorkers: number;
  };
}

export interface CinemaFrameGraphPlan {
  job: PlajahRenderJobSpec;
  passes: CinemaPassNode[];
  /** Number of GOP chunks created for parallel multi-silicon & multi-device distribution. */
  chunkCount: number;
  /** Estimated shaded keyframes vs synthesized predictive frames. */
  estimatedKeyframes: number;
  estimatedSynthesizedFrames: number;
  effectiveSpeedupFactor: number;
  /** Estimated wall-clock total render time (seconds) on the active silicon/farm. */
  estimatedWallSec: number;
  estimatedRealtimeMultiplier: number;
}

export function roundEven(v: number): number {
  return Math.max(2, Math.round(v / 2) * 2);
}

/**
 * Compile a canonical `PlajahRenderJobSpec` from everyday preset + optional pro overrides.
 * Works identically for Argilla 3D shots, Character Rigger turntables, Fabula timelines, and Pixels VFX.
 */
export function createCinemaRenderJob(opts: {
  jobId?: string;
  title: string;
  sourceFormat: CinemaSourceFormat;
  presetId?: CinemaPresetId;
  width?: number;
  height?: number;
  fps?: number;
  durationSec: number;
  seed?: number;
  internalScale?: number;
  look?: Partial<CinemaLookConfig>;
  predictive?: Partial<CinemaPredictiveConfig>;
  codec?: PlajahRenderJobSpec['codec'];
  hasAudio?: boolean;
  allowLocalFarm?: boolean;
  cloudBurst?: Partial<PlajahRenderJobSpec['cloudBurst']>;
}): PlajahRenderJobSpec {
  const presetId = opts.presetId ?? 'filmic-24';
  const preset = CINEMA_RENDER_PRESETS[presetId];
  const width = roundEven(opts.width ?? preset.defaultWidth);
  const height = roundEven(opts.height ?? preset.defaultHeight);
  const fps = Math.max(12, Math.min(120, opts.fps ?? preset.defaultFps));
  const durationSec = Math.max(0.25, opts.durationSec);
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const internalScale = Math.max(0.45, Math.min(1.0, opts.internalScale ?? preset.internalRenderScale));
  const internalWidth = roundEven(width * internalScale);
  const internalHeight = roundEven(height * internalScale);

  const pixelRatio = (width * height) / (1920 * 1080);
  const fpsRatio = fps / Math.max(24, preset.defaultFps);
  const bitrateBps = Math.round(preset.baselineBitrate1080p * Math.pow(pixelRatio, 0.78) * Math.pow(fpsRatio, 0.65));
  const gopFrames = Math.max(12, Math.round(fps * 2)); // 2-second GOP chunks for seamless farm splicing

  return {
    schema: PLAJAH_CINEMA_SCHEMA,
    jobId: opts.jobId ?? `cinema-${Date.now().toString(36)}-${Math.abs((opts.seed ?? 2026) | 0).toString(36)}`,
    title: opts.title || 'Plajah Cinema Shot',
    sourceFormat: opts.sourceFormat,
    presetId,
    seed: (opts.seed ?? 20260417) >>> 0,
    width,
    height,
    fps,
    durationSec,
    totalFrames,
    internalWidth,
    internalHeight,
    internalScale,
    look: { ...preset.look, ...opts.look },
    predictive: { ...preset.predictive, ...opts.predictive },
    codec: opts.codec ?? (width >= 3840 ? 'h265' : 'h264'),
    bitrateBps,
    gopFrames,
    hasAudio: Boolean(opts.hasAudio),
    allowLocalFarm: opts.allowLocalFarm ?? true,
    cloudBurst: {
      enabled: Boolean(opts.cloudBurst?.enabled),
      consentGranted: Boolean(opts.cloudBurst?.consentGranted),
      maxCloudWorkers: Math.max(1, Math.min(16, opts.cloudBurst?.maxCloudWorkers ?? 4)),
    },
  };
}

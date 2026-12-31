// playkit/camera/sensorModel.ts
//
// Physical Camera Sensor & Shutter Model for the Plajah Camera Engine (Step 7 & 8).
// Shared across all Playkit games AND platform photo, video (Fabula/Crossover), and stage tools.
//
// Models:
//   - Sensor formats (Full Frame 36x24mm, Super 35, Large Format 65mm, Micro Four Thirds, Mobile 1")
//   - Exact vertical/horizontal FOV from focal length & sensor dimensions
//   - Physical shutter-angle exposure time & EV100 exposure coupling (aperture + shutter + ISO)
//   - Luminance-dependent photon shot noise, electronic read noise floor, and organic film grain scaling
//   - Rolling shutter sensor readout duration (for video / camera motion modeling)

export type SensorFormatId =
  | 'full-frame'
  | 'super35'
  | 'large-format-65'
  | 'micro-four-thirds'
  | 'mobile-1inch';

export interface SensorSpec {
  readonly id: SensorFormatId;
  readonly label: string;
  /** Active sensor width in mm. */
  readonly widthMm: number;
  /** Active sensor height in mm. */
  readonly heightMm: number;
  /** Native base ISO where SNR peaks. */
  readonly nativeIso: number;
  /** Maximum clean usable ISO before read/shot noise climbs noticeably. */
  readonly maxCleanIso: number;
  /** Usable photographic dynamic range in stops. */
  readonly dynamicRangeStops: number;
  /** Typical sensor rolling-shutter readout time in ms (0 = global shutter). */
  readonly readoutMs: number;
  /** Relative noise floor multiplier (smaller on Large Format 65mm, larger on small mobile sensors). */
  readonly noiseFloorScale: number;
  /** Default subtle film halation strength (warm crimson highlight bleed). */
  readonly halationDefault: number;
  /** Default organic grain scale. */
  readonly grainScale: number;
}

export const SENSOR_FORMATS: Record<SensorFormatId, SensorSpec> = {
  'full-frame': {
    id: 'full-frame',
    label: 'Full Frame (36 × 24 mm)',
    widthMm: 36.0,
    heightMm: 24.0,
    nativeIso: 800,
    maxCleanIso: 6400,
    dynamicRangeStops: 14.5,
    readoutMs: 8.5,
    noiseFloorScale: 1.0,
    halationDefault: 0.14,
    grainScale: 1.0,
  },
  super35: {
    id: 'super35',
    label: 'Super 35 Cinema (24.89 × 18.66 mm)',
    widthMm: 24.89,
    heightMm: 18.66,
    nativeIso: 800,
    maxCleanIso: 3200,
    dynamicRangeStops: 14.0,
    readoutMs: 7.2,
    noiseFloorScale: 1.28,
    halationDefault: 0.22,
    grainScale: 1.22,
  },
  'large-format-65': {
    id: 'large-format-65',
    label: 'Large Format 65 mm (54.12 × 25.58 mm)',
    widthMm: 54.12,
    heightMm: 25.58,
    nativeIso: 400,
    maxCleanIso: 6400,
    dynamicRangeStops: 16.0,
    readoutMs: 5.0,
    noiseFloorScale: 0.62,
    halationDefault: 0.18,
    grainScale: 0.68,
  },
  'micro-four-thirds': {
    id: 'micro-four-thirds',
    label: 'Micro Four Thirds (17.3 × 13.0 mm)',
    widthMm: 17.3,
    heightMm: 13.0,
    nativeIso: 400,
    maxCleanIso: 1600,
    dynamicRangeStops: 12.8,
    readoutMs: 11.0,
    noiseFloorScale: 1.55,
    halationDefault: 0.10,
    grainScale: 1.35,
  },
  'mobile-1inch': {
    id: 'mobile-1inch',
    label: 'Mobile 1-Inch Type (13.2 × 8.8 mm)',
    widthMm: 13.2,
    heightMm: 8.8,
    nativeIso: 100,
    maxCleanIso: 800,
    dynamicRangeStops: 11.5,
    readoutMs: 14.5,
    noiseFloorScale: 1.95,
    halationDefault: 0.06,
    grainScale: 1.45,
  },
};

export function sensorDiagonalMm(sensor: SensorSpec): number {
  return Math.hypot(sensor.widthMm, sensor.heightMm);
}

/** Exact vertical field-of-view (degrees) for a given focal length (mm) and sensor height (mm). */
export function computeVerticalFovDeg(focalLengthMm: number, sensorHeightMm: number): number {
  const f = Math.max(4, focalLengthMm);
  return 2 * Math.atan(sensorHeightMm / (2 * f)) * (180 / Math.PI);
}

/** Exact horizontal field-of-view (degrees), honoring anamorphic de-squeeze factor (`squeeze >= 1`). */
export function computeHorizontalFovDeg(focalLengthMm: number, sensorWidthMm: number, squeeze = 1): number {
  const f = Math.max(4, focalLengthMm);
  const effW = sensorWidthMm * Math.max(1, squeeze);
  return 2 * Math.atan(effW / (2 * f)) * (180 / Math.PI);
}

/** Physical shutter open duration in seconds from cinema shutter angle (e.g. 180° at 60 fps = 1/120 s). */
export function computeShutterExposureSec(shutterAngleDeg: number, frameRate = 60): number {
  const angle = Math.max(1, Math.min(360, shutterAngleDeg));
  const fps = Math.max(1, frameRate);
  return (angle / 360) / fps;
}

/**
 * Physical EV100 computed from aperture f-stop (N), shutter exposure seconds (t), and ISO (S).
 * Standard photography equation: EV100 = log2(N^2 / t) - log2(S / 100).
 */
export function computeCameraEv100(apertureFStop: number, shutterSec: number, iso: number): number {
  const n = Math.max(0.7, apertureFStop);
  const t = Math.max(1 / 16000, shutterSec);
  const s = Math.max(25, iso);
  return Math.log2((n * n) / t) - Math.log2(s / 100);
}

/**
 * Compute linear exposure compensation relative to a reference nominal camera setting (f/4, 180° @ 60fps, ISO 400)
 * plus explicit user `evComp` stops. Keeps real-time games cleanly auto-exposed by Step 2 PhysicalSky while
 * letting camera/photo mode dial real stops up or down!
 */
export function computeManualExposureMultiplier(opts: {
  apertureFStop: number;
  shutterAngleDeg: number;
  frameRate?: number;
  iso: number;
  evComp?: number;
  referenceEv100?: number;
}): number {
  const shutterSec = computeShutterExposureSec(opts.shutterAngleDeg, opts.frameRate ?? 60);
  const ev = computeCameraEv100(opts.apertureFStop, shutterSec, opts.iso);
  const refEv = opts.referenceEv100 ?? computeCameraEv100(4.0, computeShutterExposureSec(180, 60), 400);
  const deltaStops = (refEv - ev) + (opts.evComp ?? 0);
  return Math.pow(2, Math.max(-6, Math.min(6, deltaStops)));
}

export interface SensorNoiseParams {
  /** Photon shot-noise amplitude (scales with sqrt(luminance)). */
  shotNoise: number;
  /** Electronic read-noise floor (most visible in deep night shadows at high ISO). */
  readNoise: number;
  /** Fine aesthetic grain amplitude (balanced for real-time TRAA output). */
  grainAmount: number;
}

/** Physical photon shot noise + electronic read noise as a function of ISO & sensor format. */
export function computeSensorNoise(iso: number, sensor: SensorSpec, userGrainScale = 1): SensorNoiseParams {
  const isoRatio = Math.max(0.25, iso / Math.max(50, sensor.nativeIso));
  const gain = Math.sqrt(isoRatio) * sensor.noiseFloorScale;
  const gScale = Math.max(0, Math.min(3, userGrainScale));
  return {
    shotNoise: Math.min(0.045, 0.0042 * gain * gScale),
    readNoise: Math.min(0.032, 0.0020 * isoRatio * sensor.noiseFloorScale * gScale),
    grainAmount: Math.min(0.040, 0.0055 * sensor.grainScale * Math.pow(isoRatio, 0.35) * gScale),
  };
}

// playkit/camera/lensModel.ts
//
// Physical Optical Lens Model & Plajah Original Lens Catalog (Step 7 of docs/PLAYKIT_LIGHT_AND_CAMERA.md).
// Shared across all Playkit games AND platform photo, video, and stage tools.
//
// All lens looks use Plajah's own original names (zero third-party camera/lens manufacturer trademarks).
// Models:
//   - Focal length, aperture f-stop, aperture blade count (starburst diffraction), anamorphic squeeze
//   - Thin-lens Circle of Confusion (CoC), hyperfocal distance, and near/far DoF bounds
//   - Physical cos^4(theta) optical + mechanical corner vignetting
//   - Brown-Conrady radial distortion (k1, k2) & subtle lateral chromatic aberration
//   - Hullin-inspired multi-ghost optical flare & anamorphic horizontal streak parameters

import { sensorDiagonalMm, type SensorSpec } from './sensorModel';

export type LensPresetId =
  | 'plajah-prime-35'
  | 'plajah-anamorphic-50'
  | 'plajah-wide-24'
  | 'plajah-tele-85'
  | 'plajah-large-format-65'
  | 'plajah-broadcast-zoom';

export interface LensSpec {
  readonly id: LensPresetId;
  readonly label: string;
  readonly description: string;
  /** Physical focal length in mm. */
  readonly focalLengthMm: number;
  /** Widest aperture (lowest f-number / T-stop). */
  readonly minFStop: number;
  /** Default aperture f-number for this lens preset. */
  readonly defaultFStop: number;
  /** Number of diaphragm blades (6, 7, 8, 9; odd blades yield 2N starburst rays, even yield N rays). */
  readonly apertureBlades: number;
  /** Horizontal anamorphic squeeze ratio (1.0 = spherical, 1.8 / 2.0 = cinema anamorphic). */
  readonly squeeze: number;
  /** Brown-Conrady barrel/pincushion radial distortion coefficient k1 (subtle: -0.04..+0.04). */
  readonly distortionK1: number;
  /** Natural optical + mechanical corner vignetting weight (0..1). */
  readonly vignetteStrength: number;
  /** Lateral chromatic aberration strength (0..1, subtle optical glass dispersion at corners). */
  readonly chromaticAberration: number;
  /** Optical multi-element ghost flare intensity (0..1). */
  readonly flareIntensity: number;
  /** Aperture blade diffraction starburst intensity (0..1). */
  readonly starburstStrength: number;
  /** Horizontal anamorphic streak flare strength (0 for spherical, 0.6..1.0 for anamorphic). */
  readonly anamorphicStreak: number;
  /** Film / optical halation warm highlight scatter (0..1). */
  readonly halation: number;
}

export const PLAJAH_LENSES: Record<LensPresetId, LensSpec> = {
  'plajah-prime-35': {
    id: 'plajah-prime-35',
    label: 'Plajah Prime 35mm f/1.4',
    description: 'Signature all-purpose cinema prime: crisp corner resolution, clean natural cos^4 falloff, subtle 8-blade starburst.',
    focalLengthMm: 35,
    minFStop: 1.4,
    defaultFStop: 2.8,
    apertureBlades: 8,
    squeeze: 1.0,
    distortionK1: -0.008,
    vignetteStrength: 0.24,
    chromaticAberration: 0.14,
    flareIntensity: 0.28,
    starburstStrength: 0.26,
    anamorphicStreak: 0.0,
    halation: 0.14,
  },
  'plajah-anamorphic-50': {
    id: 'plajah-anamorphic-50',
    label: 'Plajah Anamorphic 50mm T2.0',
    description: '2x cinema anamorphic glass: iconic horizontal blue-gold optical streaks, oval bokeh character, gentle barrel curvature, rich corner falloff.',
    focalLengthMm: 50,
    minFStop: 2.0,
    defaultFStop: 2.8,
    apertureBlades: 7,
    squeeze: 2.0,
    distortionK1: -0.024,
    vignetteStrength: 0.38,
    chromaticAberration: 0.28,
    flareIntensity: 0.56,
    starburstStrength: 0.28,
    anamorphicStreak: 0.85,
    halation: 0.26,
  },
  'plajah-wide-24': {
    id: 'plajah-wide-24',
    label: 'Plajah Wide 24mm f/2.0',
    description: 'Expansive architectural and motorsport wide prime with strong perspective drama and crisp 6-blade sun stars.',
    focalLengthMm: 24,
    minFStop: 2.0,
    defaultFStop: 4.0,
    apertureBlades: 6,
    squeeze: 1.0,
    distortionK1: -0.018,
    vignetteStrength: 0.32,
    chromaticAberration: 0.20,
    flareIntensity: 0.42,
    starburstStrength: 0.44,
    anamorphicStreak: 0.0,
    halation: 0.12,
  },
  'plajah-tele-85': {
    id: 'plajah-tele-85',
    label: 'Plajah Tele 85mm f/1.8',
    description: 'Trackside and portrait telephoto prime with creamy shallow depth of field, tight spatial compression, and 9-blade diffraction stars.',
    focalLengthMm: 85,
    minFStop: 1.8,
    defaultFStop: 2.0,
    apertureBlades: 9,
    squeeze: 1.0,
    distortionK1: 0.006,
    vignetteStrength: 0.22,
    chromaticAberration: 0.10,
    flareIntensity: 0.28,
    starburstStrength: 0.34,
    anamorphicStreak: 0.0,
    halation: 0.18,
  },
  'plajah-large-format-65': {
    id: 'plajah-large-format-65',
    label: 'Plajah Large Format 65mm T1.4',
    description: 'Large-format 65mm cinema glass: expansive field with shallow-focus separation, ultra-clean edges, silky highlight halation.',
    focalLengthMm: 65,
    minFStop: 1.4,
    defaultFStop: 2.0,
    apertureBlades: 9,
    squeeze: 1.0,
    distortionK1: -0.004,
    vignetteStrength: 0.20,
    chromaticAberration: 0.08,
    flareIntensity: 0.30,
    starburstStrength: 0.26,
    anamorphicStreak: 0.0,
    halation: 0.24,
  },
  'plajah-broadcast-zoom': {
    id: 'plajah-broadcast-zoom',
    label: 'Plajah Broadcast Zoom 28-70mm f/2.8',
    description: 'Multi-coated television & motorsport broadcast zoom with minimal flare, neutral corners, and razor-clean optical geometry.',
    focalLengthMm: 45,
    minFStop: 2.8,
    defaultFStop: 5.6,
    apertureBlades: 8,
    squeeze: 1.0,
    distortionK1: 0.0,
    vignetteStrength: 0.12,
    chromaticAberration: 0.05,
    flareIntensity: 0.14,
    starburstStrength: 0.14,
    anamorphicStreak: 0.0,
    halation: 0.04,
  },
};

/**
 * Exact thin-lens Circle of Confusion diameter on the sensor (mm).
 *   CoC = |S - P| / S * (f^2 / (N * (P - f)))
 * where P = focus distance (m), S = subject distance (m), f = focal length (mm), N = f-stop.
 */
export function computeCircleOfConfusionMm(
  subjectDistanceM: number,
  focusDistanceM: number,
  focalLengthMm: number,
  apertureFStop: number,
): number {
  const fM = Math.max(0.004, focalLengthMm / 1000);
  const P = Math.max(fM * 2, focusDistanceM);
  const S = Math.max(fM * 1.1, subjectDistanceM);
  const N = Math.max(0.7, apertureFStop);
  const cocM = (Math.abs(S - P) / S) * ((fM * fM) / (N * Math.max(0.001, P - fM)));
  return cocM * 1000;
}

/** Hyperfocal distance (metres) for a given focal length (mm), f-stop, and acceptable CoC limit (mm). */
export function computeHyperfocalDistanceM(
  focalLengthMm: number,
  apertureFStop: number,
  cocLimitMm = 0.03,
): number {
  const f = Math.max(4, focalLengthMm);
  const N = Math.max(0.7, apertureFStop);
  const c = Math.max(0.005, cocLimitMm);
  return ((f * f) / (N * c) + f) / 1000;
}

/** Near & far sharp focus limits (metres) for thin-lens Depth of Field. */
export function computeDofBoundsM(
  focusDistanceM: number,
  focalLengthMm: number,
  apertureFStop: number,
  cocLimitMm = 0.03,
): { nearM: number; farM: number; hyperfocalM: number } {
  const H = computeHyperfocalDistanceM(focalLengthMm, apertureFStop, cocLimitMm);
  const P = Math.max(0.15, focusDistanceM);
  const fM = focalLengthMm / 1000;
  const nearM = (H * P) / Math.max(0.001, H + (P - fM));
  const farM = P >= H ? Infinity : (H * P) / Math.max(0.001, H - (P - fM));
  return { nearM, farM, hyperfocalM: H };
}

/**
 * Physical natural cos^4(theta) optical vignetting factor [0..1] at normalized screen radius r (0 center, 1 corner).
 * Combines real wide-angle optical irradiance falloff `cos^4(atan(r * diag / (2 * f)))` with mechanical barrel shading.
 */
export function computeCos4Vignette(
  normalizedRadius: number,
  focalLengthMm: number,
  sensor: SensorSpec,
  mechanicalWeight = 0.25,
): number {
  const r = Math.max(0, Math.min(1.5, normalizedRadius));
  const halfDiag = 0.5 * sensorDiagonalMm(sensor);
  const tanTheta = (r * halfDiag) / Math.max(8, focalLengthMm);
  const cosTheta = 1 / Math.sqrt(1 + tanTheta * tanTheta);
  const cos4 = Math.pow(cosTheta, 4);
  const opticalWeight = Math.max(0, Math.min(1, mechanicalWeight));
  return Math.max(0.15, 1 - (1 - cos4) * (0.45 + opticalWeight * 1.15));
}

/** Effective diffraction starburst ray count: even blade counts produce N rays; odd blade counts produce 2*N rays! */
export function starburstRayCount(apertureBlades: number): number {
  const b = Math.max(4, Math.round(apertureBlades));
  return b % 2 === 0 ? b : b * 2;
}

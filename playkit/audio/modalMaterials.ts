// playkit/audio/modalMaterials.ts
//
// Universal, game-agnostic physical modal acoustics and ground-surface acoustic profiles
// for all Playkit games. Pure deterministic DSP math (zero DOM/Three/game dependencies):
//  - Material modal banks (metal car door, wood door, garage gate, sheet metal, steel barrier,
//    concrete wall, glass, carbon fiber, gravel stone, water splash, rubber tire)
//  - Automatic door shut/open/latch synthesis parameters
//  - Material-pair collision impact and continuous stick-slip scrape synthesis parameters
//  - Automatic ground-surface rolling acoustics (dry/wet asphalt, bridge concrete, kerb rumble,
//    gravel/dirt, grass/mud, cobblestone, metal grate) and wet-damped tire screech acoustics.

export type AcousticMaterialId =
  | 'metal-car-door'
  | 'wood-door'
  | 'heavy-gate'
  | 'sheet-metal'
  | 'steel-barrier'
  | 'concrete-wall'
  | 'glass'
  | 'carbon-fiber'
  | 'gravel-stone'
  | 'water-splash'
  | 'rubber-tire';

export type DoorAcousticKind = 'car-door' | 'wood-door' | 'garage-door' | 'heavy-gate';
export type DoorAcousticAction = 'shut' | 'open' | 'latch';

export type SurfaceAcousticId =
  | 'asphalt-dry'
  | 'asphalt-wet'
  | 'concrete-bridge'
  | 'kerb-rumble'
  | 'gravel-dirt'
  | 'grass-mud'
  | 'cobble-brick'
  | 'metal-grate';

export interface ResonantMode {
  /** Center modal frequency (Hz). */
  freqHz: number;
  /** Exponential amplitude decay constant (seconds to -60 dB / ~e^-6.9). */
  decaySec: number;
  /** Relative modal excitation weight (0..1). */
  gain: number;
  /** Resonator quality factor Q. */
  q: number;
}

export interface MaterialAcousticProfile {
  id: AcousticMaterialId;
  /** Modal partials derived from material stiffness, density, and geometry. */
  modes: readonly ResonantMode[];
  /** Low-frequency structural/cavity thump fundamental (Hz). */
  cavityHz: number;
  /** Cavity decay time (seconds). */
  cavityDecaySec: number;
  /** High-frequency impact/transient brightness (0..1). */
  brightness: number;
  /** Broadband crunch/fracture noise ratio (0..1). */
  crunchNoise: number;
  /** Stick-slip kinetic scrape roughness (0..1). */
  scrapeRoughness: number;
}

export interface SurfaceAcousticProfile {
  id: SurfaceAcousticId;
  /** Low-end tire carcass rolling resonance (Hz). */
  rollingBaseHz: number;
  /** High-frequency texture grit cutoff at highway speed (Hz). */
  gritCutoffHz: number;
  /** Rolling road-roar gain scalar (0..1.5). */
  roarGain: number;
  /** Periodic surface feature spacing (m): expansion joints, kerbs, cobbles, grates; 0 = continuous. */
  ribSpacingM: number;
  /** Strength of periodic rib thump/rumble (0..1). */
  ribGain: number;
  /** Loose particle (gravel/stone/debris) ping intensity (0..1). */
  loosePingGain: number;
  /** Wet hydro-spray hiss floor (0..1, boosted by dynamic wetness). */
  wetSprayBase: number;
  /** Multiplier on tire stick-slip screech (1 = dry tarmac, < 0.45 = wet/loose damped). */
  screechScale: number;
  /** Multiplier on tire screech pitch (lower on wet/concrete). */
  screechPitchScale: number;
}

export interface ModalImpactPlan {
  intensity: number;
  cavityHz: number;
  cavityEndHz: number;
  cavityGain: number;
  cavityDecaySec: number;
  crunchCutoffHz: number;
  crunchEndHz: number;
  crunchGain: number;
  crunchDecaySec: number;
  modes: ReadonlyArray<{ freqHz: number; decaySec: number; gain: number; q: number }>;
}

export interface DoorAcousticPlan {
  force: number;
  /** Initial mechanical handle/latch click before cavity closure. */
  latchClickHz: number;
  latchClickDelaySec: number;
  latchClickGain: number;
  /** Air-seal compression & frame cavity thump. */
  thumpHz: number;
  thumpEndHz: number;
  thumpGain: number;
  thumpDecaySec: number;
  /** Secondary mechanical latch catch / roller track tail. */
  tailNoiseHz: number;
  tailNoiseDurSec: number;
  tailNoiseGain: number;
  modes: ReadonlyArray<{ freqHz: number; decaySec: number; gain: number; q: number }>;
}

export interface SurfaceRollingPlan {
  /** Tire carcass low rolling roar gain (0..1) and cutoff (Hz). */
  roarGain: number;
  roarHz: number;
  /** High-frequency grit/texture noise gain (0..1) and band center (Hz). */
  gritGain: number;
  gritHz: number;
  /** Periodic rib/kerb/bridge expansion-joint pulse frequency (Hz) and amplitude (0..1). */
  ribHz: number;
  ribGain: number;
  /** Hydro-hiss & wet tire spray gain (0..1) and center frequency (Hz). */
  wetSprayGain: number;
  wetSprayHz: number;
  /** Loose gravel/stone ping rate (events/s) and intensity (0..1). */
  loosePingRate: number;
  loosePingGain: number;
  /** Stick-slip tire screech fundamental (Hz), gain (0..1), and wobble depth (Hz). */
  screechHz: number;
  screechGain: number;
  screechWobbleHz: number;
}

export const MATERIAL_ACOUSTICS: Record<AcousticMaterialId, MaterialAcousticProfile> = {
  'metal-car-door': {
    id: 'metal-car-door',
    modes: [
      { freqHz: 118, decaySec: 0.14, gain: 0.85, q: 4.5 },
      { freqHz: 265, decaySec: 0.11, gain: 0.55, q: 6.0 },
      { freqHz: 780, decaySec: 0.055, gain: 0.34, q: 9.0 },
      { freqHz: 1940, decaySec: 0.035, gain: 0.22, q: 12.0 },
    ],
    cavityHz: 72,
    cavityDecaySec: 0.13,
    brightness: 0.38,
    crunchNoise: 0.22,
    scrapeRoughness: 0.45,
  },
  'wood-door': {
    id: 'wood-door',
    modes: [
      { freqHz: 135, decaySec: 0.15, gain: 0.90, q: 3.8 },
      { freqHz: 310, decaySec: 0.10, gain: 0.62, q: 4.6 },
      { freqHz: 620, decaySec: 0.065, gain: 0.36, q: 5.5 },
      { freqHz: 1280, decaySec: 0.038, gain: 0.18, q: 6.2 },
    ],
    cavityHz: 86,
    cavityDecaySec: 0.14,
    brightness: 0.30,
    crunchNoise: 0.28,
    scrapeRoughness: 0.52,
  },
  'heavy-gate': {
    id: 'heavy-gate',
    modes: [
      { freqHz: 94, decaySec: 0.28, gain: 0.88, q: 7.5 },
      { freqHz: 218, decaySec: 0.24, gain: 0.66, q: 10.5 },
      { freqHz: 540, decaySec: 0.19, gain: 0.48, q: 14.0 },
      { freqHz: 1360, decaySec: 0.14, gain: 0.32, q: 18.0 },
    ],
    cavityHz: 62,
    cavityDecaySec: 0.22,
    brightness: 0.56,
    crunchNoise: 0.44,
    scrapeRoughness: 0.82,
  },
  'sheet-metal': {
    id: 'sheet-metal',
    modes: [
      { freqHz: 245, decaySec: 0.22, gain: 0.82, q: 9.0 },
      { freqHz: 590, decaySec: 0.18, gain: 0.64, q: 12.0 },
      { freqHz: 1340, decaySec: 0.13, gain: 0.48, q: 15.0 },
      { freqHz: 2740, decaySec: 0.085, gain: 0.30, q: 18.0 },
    ],
    cavityHz: 108,
    cavityDecaySec: 0.19,
    brightness: 0.72,
    crunchNoise: 0.78,
    scrapeRoughness: 0.86,
  },
  'steel-barrier': {
    id: 'steel-barrier',
    modes: [
      { freqHz: 192, decaySec: 0.30, gain: 0.84, q: 11.0 },
      { freqHz: 465, decaySec: 0.25, gain: 0.70, q: 14.5 },
      { freqHz: 1185, decaySec: 0.20, gain: 0.54, q: 18.0 },
      { freqHz: 2460, decaySec: 0.14, gain: 0.38, q: 22.0 },
    ],
    cavityHz: 88,
    cavityDecaySec: 0.22,
    brightness: 0.80,
    crunchNoise: 0.66,
    scrapeRoughness: 0.94,
  },
  'concrete-wall': {
    id: 'concrete-wall',
    modes: [
      { freqHz: 142, decaySec: 0.12, gain: 0.92, q: 3.2 },
      { freqHz: 320, decaySec: 0.095, gain: 0.54, q: 3.8 },
      { freqHz: 710, decaySec: 0.065, gain: 0.32, q: 4.5 },
      { freqHz: 1540, decaySec: 0.040, gain: 0.18, q: 5.0 },
    ],
    cavityHz: 76,
    cavityDecaySec: 0.18,
    brightness: 0.42,
    crunchNoise: 0.88,
    scrapeRoughness: 0.74,
  },
  glass: {
    id: 'glass',
    modes: [
      { freqHz: 1880, decaySec: 0.19, gain: 0.76, q: 24.0 },
      { freqHz: 3420, decaySec: 0.15, gain: 0.84, q: 28.0 },
      { freqHz: 5180, decaySec: 0.11, gain: 0.66, q: 32.0 },
      { freqHz: 7400, decaySec: 0.075, gain: 0.44, q: 36.0 },
    ],
    cavityHz: 420,
    cavityDecaySec: 0.05,
    brightness: 0.98,
    crunchNoise: 0.92,
    scrapeRoughness: 0.60,
  },
  'carbon-fiber': {
    id: 'carbon-fiber',
    modes: [
      { freqHz: 360, decaySec: 0.09, gain: 0.80, q: 7.5 },
      { freqHz: 890, decaySec: 0.075, gain: 0.68, q: 9.5 },
      { freqHz: 2120, decaySec: 0.055, gain: 0.52, q: 11.0 },
      { freqHz: 4180, decaySec: 0.035, gain: 0.30, q: 13.0 },
    ],
    cavityHz: 138,
    cavityDecaySec: 0.10,
    brightness: 0.76,
    crunchNoise: 0.82,
    scrapeRoughness: 0.68,
  },
  'gravel-stone': {
    id: 'gravel-stone',
    modes: [
      { freqHz: 940, decaySec: 0.045, gain: 0.65, q: 6.5 },
      { freqHz: 2240, decaySec: 0.032, gain: 0.78, q: 8.5 },
      { freqHz: 4320, decaySec: 0.022, gain: 0.54, q: 10.0 },
    ],
    cavityHz: 210,
    cavityDecaySec: 0.05,
    brightness: 0.84,
    crunchNoise: 0.72,
    scrapeRoughness: 0.70,
  },
  'water-splash': {
    id: 'water-splash',
    modes: [
      { freqHz: 280, decaySec: 0.14, gain: 0.55, q: 2.2 },
      { freqHz: 780, decaySec: 0.12, gain: 0.65, q: 2.6 },
      { freqHz: 1950, decaySec: 0.10, gain: 0.52, q: 2.8 },
    ],
    cavityHz: 120,
    cavityDecaySec: 0.15,
    brightness: 0.62,
    crunchNoise: 0.95,
    scrapeRoughness: 0.15,
  },
  'rubber-tire': {
    id: 'rubber-tire',
    modes: [
      { freqHz: 88, decaySec: 0.14, gain: 0.92, q: 2.8 },
      { freqHz: 195, decaySec: 0.09, gain: 0.52, q: 3.4 },
      { freqHz: 440, decaySec: 0.05, gain: 0.20, q: 4.0 },
    ],
    cavityHz: 68,
    cavityDecaySec: 0.14,
    brightness: 0.20,
    crunchNoise: 0.30,
    scrapeRoughness: 0.35,
  },
};

export const SURFACE_ACOUSTICS: Record<SurfaceAcousticId, SurfaceAcousticProfile> = {
  'asphalt-dry': {
    id: 'asphalt-dry',
    rollingBaseHz: 135,
    gritCutoffHz: 980,
    roarGain: 0.72,
    ribSpacingM: 0,
    ribGain: 0,
    loosePingGain: 0.02,
    wetSprayBase: 0,
    screechScale: 1.0,
    screechPitchScale: 1.0,
  },
  'asphalt-wet': {
    id: 'asphalt-wet',
    rollingBaseHz: 150,
    gritCutoffHz: 2800,
    roarGain: 0.80,
    ribSpacingM: 0,
    ribGain: 0,
    loosePingGain: 0.04,
    wetSprayBase: 0.78,
    screechScale: 0.42,
    screechPitchScale: 0.82,
  },
  'concrete-bridge': {
    id: 'concrete-bridge',
    rollingBaseHz: 175,
    gritCutoffHz: 1450,
    roarGain: 0.95,
    ribSpacingM: 12.0, // authentic bridge expansion joint "ba-dum ... ba-dum"
    ribGain: 0.65,
    loosePingGain: 0.01,
    wetSprayBase: 0,
    screechScale: 0.92,
    screechPitchScale: 1.08,
  },
  'kerb-rumble': {
    id: 'kerb-rumble',
    rollingBaseHz: 118,
    gritCutoffHz: 1200,
    roarGain: 1.15,
    ribSpacingM: 0.55, // authentic FIA/race serrated kerb buzz: speedMps / 0.55 Hz (e.g. 25 m/s -> 45 Hz rumble!)
    ribGain: 0.98,
    loosePingGain: 0.05,
    wetSprayBase: 0,
    screechScale: 0.72,
    screechPitchScale: 0.94,
  },
  'gravel-dirt': {
    id: 'gravel-dirt',
    rollingBaseHz: 108,
    gritCutoffHz: 2450,
    roarGain: 0.92,
    ribSpacingM: 0,
    ribGain: 0,
    loosePingGain: 0.94, // sharp stone pings hitting wheel arches + granular crunch
    wetSprayBase: 0.06,
    screechScale: 0.14,
    screechPitchScale: 0.74,
  },
  'grass-mud': {
    id: 'grass-mud',
    rollingBaseHz: 94,
    gritCutoffHz: 1650,
    roarGain: 0.68,
    ribSpacingM: 0,
    ribGain: 0,
    loosePingGain: 0.22,
    wetSprayBase: 0.24,
    screechScale: 0.06,
    screechPitchScale: 0.68,
  },
  'cobble-brick': {
    id: 'cobble-brick',
    rollingBaseHz: 128,
    gritCutoffHz: 1580,
    roarGain: 1.02,
    ribSpacingM: 0.24, // rapid cobblestone chatter
    ribGain: 0.74,
    loosePingGain: 0.10,
    wetSprayBase: 0,
    screechScale: 0.68,
    screechPitchScale: 0.92,
  },
  'metal-grate': {
    id: 'metal-grate',
    rollingBaseHz: 265,
    gritCutoffHz: 3200,
    roarGain: 1.08,
    ribSpacingM: 0.14, // unmistakable singing drawbridge steel grate hum
    ribGain: 0.88,
    loosePingGain: 0,
    wetSprayBase: 0,
    screechScale: 0.50,
    screechPitchScale: 1.16,
  },
};

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/**
 * Compute physical modal impact parameters for any pair of colliding materials.
 * Uses kinetic energy scaling (mass & velocity) and blends the resonant mode spectra of both bodies.
 */
export function computeModalImpact(
  materialA: AcousticMaterialId,
  materialB: AcousticMaterialId,
  velocityMps: number,
  massKg = 1400,
): ModalImpactPlan {
  const a = MATERIAL_ACOUSTICS[materialA];
  const b = MATERIAL_ACOUSTICS[materialB];
  const v = Math.max(0, Number.isFinite(velocityMps) ? velocityMps : 0);
  const mScale = Math.max(0.45, Math.min(1.45, Math.pow(Math.max(10, massKg) / 1400, 0.22)));
  const intensity = clamp01(Math.pow(v / 22, 0.72) * mScale);
  const bright = (a.brightness + b.brightness) * 0.5;
  const crunch = (a.crunchNoise + b.crunchNoise) * 0.5;

  // Pitch shifts slightly down for heavier masses and slightly up for sharper high-velocity hits
  const massPitch = Math.max(0.76, Math.min(1.28, Math.pow(1400 / Math.max(10, massKg), 0.14)));
  const velPitch = 0.94 + intensity * 0.16;

  const modes: Array<{ freqHz: number; decaySec: number; gain: number; q: number }> = [];
  const takeA = a.modes.slice(0, 3);
  const takeB = b.modes.slice(0, 2);
  for (const m of takeA) {
    modes.push({
      freqHz: Math.min(11000, m.freqHz * massPitch * velPitch),
      decaySec: m.decaySec * (0.72 + intensity * 0.55),
      gain: m.gain * 0.58 * intensity,
      q: m.q,
    });
  }
  for (const m of takeB) {
    modes.push({
      freqHz: Math.min(11000, m.freqHz * velPitch),
      decaySec: m.decaySec * (0.68 + intensity * 0.52),
      gain: m.gain * 0.44 * intensity,
      q: m.q,
    });
  }

  const cavityHz = ((a.cavityHz + b.cavityHz) * 0.5) * massPitch * (0.9 + intensity * 0.28);
  return {
    intensity,
    cavityHz,
    cavityEndHz: Math.max(24, cavityHz * 0.34),
    cavityGain: 0.46 * intensity,
    cavityDecaySec: ((a.cavityDecaySec + b.cavityDecaySec) * 0.5) * (0.85 + intensity * 0.45),
    crunchCutoffHz: 540 + bright * 2100 + intensity * 950,
    crunchEndHz: 180 + bright * 420,
    crunchGain: 0.48 * crunch * intensity,
    crunchDecaySec: 0.11 + intensity * 0.18,
    modes,
  };
}

/**
 * Compute physically modeled acoustics for a door shutting, opening, or latching.
 * Models the two-stage real-world mechanism: mechanical latch click + sealed air-cavity thump + panel modal decay.
 */
export function computeDoorAcoustics(
  kind: DoorAcousticKind,
  action: DoorAcousticAction = 'shut',
  force01 = 0.72,
): DoorAcousticPlan {
  const f = Math.max(0.18, clamp01(force01));
  const matId: AcousticMaterialId =
    kind === 'car-door' ? 'metal-car-door'
      : kind === 'wood-door' ? 'wood-door'
      : 'heavy-gate';
  const prof = MATERIAL_ACOUSTICS[matId];

  if (action === 'open') {
    const isGarage = kind === 'garage-door' || kind === 'heavy-gate';
    return {
      force: f,
      latchClickHz: kind === 'car-door' ? 2450 : kind === 'wood-door' ? 1680 : 940,
      latchClickDelaySec: 0,
      latchClickGain: 0.24 * f,
      thumpHz: isGarage ? 68 : 112,
      thumpEndHz: isGarage ? 42 : 66,
      thumpGain: (isGarage ? 0.24 : 0.12) * f,
      thumpDecaySec: isGarage ? 0.32 : 0.085,
      tailNoiseHz: isGarage ? 460 : 1250,
      tailNoiseDurSec: isGarage ? 0.65 : 0.095,
      tailNoiseGain: (isGarage ? 0.22 : 0.08) * f,
      modes: prof.modes.slice(0, 3).map((m) => ({
        freqHz: m.freqHz * 1.05,
        decaySec: m.decaySec * 0.65,
        gain: m.gain * 0.24 * f,
        q: m.q,
      })),
    };
  }

  if (action === 'latch') {
    return {
      force: f,
      latchClickHz: kind === 'car-door' ? 2950 : 1900,
      latchClickDelaySec: 0,
      latchClickGain: 0.32 * f,
      thumpHz: prof.cavityHz * 1.35,
      thumpEndHz: prof.cavityHz * 0.85,
      thumpGain: 0.14 * f,
      thumpDecaySec: 0.055,
      tailNoiseHz: 2400,
      tailNoiseDurSec: 0.04,
      tailNoiseGain: 0.10 * f,
      modes: prof.modes.slice(0, 2).map((m) => ({
        freqHz: m.freqHz * 1.15,
        decaySec: m.decaySec * 0.45,
        gain: m.gain * 0.22 * f,
        q: m.q,
      })),
    };
  }

  // 'shut' — unmistakable double-stage seal compression + latch snap + damped panel modes!
  const isCar = kind === 'car-door';
  const isGarage = kind === 'garage-door';
  return {
    force: f,
    latchClickHz: isCar ? 2680 : kind === 'wood-door' ? 1420 : 1120,
    latchClickDelaySec: isCar ? 0.014 : isGarage ? 0.032 : 0.018,
    latchClickGain: (isCar ? 0.36 : 0.28) * f,
    thumpHz: (isCar ? 82 : isGarage ? 64 : 96) * (0.92 + f * 0.18),
    thumpEndHz: isCar ? 32 : isGarage ? 26 : 38,
    thumpGain: (isCar ? 0.56 : isGarage ? 0.52 : 0.44) * f,
    thumpDecaySec: isCar ? 0.125 : isGarage ? 0.24 : 0.145,
    tailNoiseHz: isCar ? 880 : isGarage ? 520 : 680,
    tailNoiseDurSec: isCar ? 0.075 : isGarage ? 0.26 : 0.10,
    tailNoiseGain: (isCar ? 0.24 : 0.30) * f,
    modes: prof.modes.map((m) => ({
      freqHz: m.freqHz * (0.95 + f * 0.10),
      decaySec: m.decaySec * (0.8 + f * 0.35),
      gain: m.gain * (isCar ? 0.42 : 0.48) * f,
      q: m.q,
    })),
  };
}

/**
 * Compute real-time rolling surface acoustics, wet spray hiss, kerb/bridge rib pulse frequency,
 * gravel ping rate, and stick-slip tire screech from vehicle speed, surface, wetness, slip, and load.
 */
export function computeSurfaceRollingParams(
  surface: SurfaceAcousticId,
  speedMps: number,
  wetness01: number,
  slip01: number,
  load01 = 0.65,
  isAirborne = false,
  isBraking = false,
): SurfaceRollingPlan {
  if (isAirborne) {
    return {
      roarGain: 0,
      roarHz: 110,
      gritGain: 0,
      gritHz: 800,
      ribHz: 0,
      ribGain: 0,
      wetSprayGain: 0,
      wetSprayHz: 2200,
      loosePingRate: 0,
      loosePingGain: 0,
      screechHz: 900,
      screechGain: 0,
      screechWobbleHz: 0,
    };
  }
  const wet = clamp01(wetness01);
  // Automatically switch dry asphalt to wet asphalt behavior as surface wetness climbs
  const effSurface: SurfaceAcousticId = surface === 'asphalt-dry' && wet > 0.32 ? 'asphalt-wet' : surface;
  const p = SURFACE_ACOUSTICS[effSurface];
  const spd = Math.max(0, Number.isFinite(speedMps) ? speedMps : 0);
  const slip = clamp01(slip01);
  const load = Math.max(0.2, Math.min(1.5, Number.isFinite(load01) ? load01 : 0.65));

  const spdNorm = Math.min(1.25, spd / 45);
  const rollingGate = Math.min(1, Math.max(0, (spd - 1.2) / 9));

  const roarGain = clamp01(p.roarGain * rollingGate * (0.28 + 0.72 * Math.pow(Math.min(1, spd / 55), 1.35)) * (0.75 + 0.25 * load));
  const roarHz = p.rollingBaseHz + spdNorm * 240 + slip * 85;

  const gritGain = clamp01(rollingGate * (0.14 + 0.55 * Math.min(1, spd / 40) + 0.32 * slip) * (effSurface === 'gravel-dirt' ? 1.0 : effSurface === 'grass-mud' ? 0.72 : 0.45));
  const gritHz = Math.min(4800, p.gritCutoffHz * (0.58 + 0.52 * Math.min(1.2, spdNorm)));

  // Periodic feature frequency = v / spacing (capped cleanly to 8..220 Hz)
  const ribHz = p.ribSpacingM > 0 && spd > 1.5 ? Math.max(4, Math.min(220, spd / p.ribSpacingM)) : 0;
  const ribGain = ribHz > 0 ? clamp01(p.ribGain * rollingGate * (0.55 + 0.45 * Math.min(1, spd / 32))) : 0;

  // Wet tire spray & hydro-hiss grows quadratically with speed × wetness
  const effWet = Math.max(p.wetSprayBase * (effSurface === 'asphalt-wet' ? Math.max(0.35, wet) : 1), wet * 0.92);
  const wetSprayGain = clamp01(effWet * Math.pow(Math.min(1, spd / 34), 1.45) * (0.75 + 0.35 * slip));
  const wetSprayHz = 1450 + Math.min(2600, spd * 42) + wet * 480;

  // Loose gravel/stone pings inside wheel wells
  const loosePingRate = p.loosePingGain > 0.05 && spd > 2.5 ? Math.min(45, (spd * 0.65 + slip * 18) * p.loosePingGain) : 0;
  const loosePingGain = clamp01(p.loosePingGain * rollingGate * (0.45 + 0.55 * slip));

  // Physical stick-slip tire screech: damped & pitch-lowered on wet/loose surfaces, drops pitch under brake lock-up
  const wetScreechMul = 1 - wet * 0.56;
  const slipOnset = clamp01((slip - 0.075) / 0.68);
  const screechGain = clamp01(Math.pow(slipOnset, 0.72) * p.screechScale * wetScreechMul * Math.max(rollingGate, slip > 0.35 ? 0.85 : 0) * (0.72 + 0.35 * load));
  const brakeDrop = isBraking ? 0.84 : 1.0;
  const screechHz = (680 + slip * 410 + Math.min(240, spd * 4.5)) * p.screechPitchScale * (1 - wet * 0.14) * brakeDrop;
  const screechWobbleHz = (18 + 68 * screechGain) * (0.8 + 0.3 * load);

  return {
    roarGain,
    roarHz,
    gritGain,
    gritHz,
    ribHz,
    ribGain,
    wetSprayGain,
    wetSprayHz,
    loosePingRate,
    loosePingGain,
    screechHz,
    screechGain,
    screechWobbleHz,
  };
}

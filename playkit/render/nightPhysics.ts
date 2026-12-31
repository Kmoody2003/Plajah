// playkit/render/nightPhysics.ts
//
// Playkit Step 5 Night Physics (docs/PLAYKIT_LIGHT_AND_CAMERA.md):
//   1. Spectral lamp type registry: High-Pressure Sodium (~2050 K amber-orange),
//      Warm LED (~3000 K ivory-gold), Neutral LED (~4200 K), Cool LED (~5200 K),
//      Metal Halide (~5800 K cyan-white), Tungsten Heritage (~2400 K), and Headlamp types.
//   2. True ECE R112 / SAE J579 asymmetric low-beam headlamp photometry helper
//      (mirrored 1-to-1 in playkit/world/radiance/nightField.ts, nightRadiance.ts, and airVolume.ts).
//   3. Kyba et al. (2011) overcast cloud-glow ground fill: uses Step 4's
//      `computeCloudNightSkyFactor` so urban overcast cloud decks visibly light the ground,
//      facades, cars, and wet streets in warm diffused urban-amber while clear nights stay crisp dark blue.
//   4. Off switch: `NightPhysicsState.enabled = false` (or `?nightphys=0`) reverts cleanly for live A/B.
//
// Pure Playkit platform module — zero game-specific code or imports.

import { computeCloudNightSkyFactor } from './volumetricClouds';

export type LampTypeId =
  | 'hps_sodium'
  | 'tungsten_heritage'
  | 'warm_led'
  | 'neutral_led'
  | 'cool_led'
  | 'metal_halide'
  | 'halogen_headlamp'
  | 'led_headlamp';

export interface LampSpectralSpec {
  readonly id: LampTypeId;
  readonly label: string;
  /** Correlated Colour Temperature (Kelvin). */
  readonly cctK: number;
  /** Linear sRGB chromaticity tint normalized around luminance ~1.0 (energy-balanced across lamp types). */
  readonly rgb: readonly [number, number, number];
  /** Relative efficacy / road luminance multiplier (HPS & LED road fixtures). */
  readonly fluxScale: number;
  /** Typical effective pole/beam radius multiplier. */
  readonly rangeScale: number;
  /** Optical fixture downward spread exponent hint (0 = wide globe, 1 = focused modern cobra-head LED). */
  readonly cutoffTightness: number;
}

/**
 * Physical lamp spectral palette for streets, highways, plazas, industrial yards, and vehicles.
 * Linear RGB tints derived from real blackbody / narrow-band sodium & phosphor LED spectra so
 * historic sodium streets glow deep orange-amber next to crisp white modern LED boulevards.
 */
export const LAMP_SPECS: Record<LampTypeId, LampSpectralSpec> = {
  hps_sodium: {
    id: 'hps_sodium',
    label: 'High-Pressure Sodium (2050 K)',
    cctK: 2050,
    rgb: [1.46, 0.58, 0.12],
    fluxScale: 1.08,
    rangeScale: 1.06,
    cutoffTightness: 0.45,
  },
  tungsten_heritage: {
    id: 'tungsten_heritage',
    label: 'Warm Heritage Globe (2400 K)',
    cctK: 2400,
    rgb: [1.36, 0.72, 0.28],
    fluxScale: 0.88,
    rangeScale: 0.92,
    cutoffTightness: 0.22,
  },
  warm_led: {
    id: 'warm_led',
    label: 'Warm Street LED (3000 K)',
    cctK: 3000,
    rgb: [1.20, 0.90, 0.56],
    fluxScale: 1.04,
    rangeScale: 1.02,
    cutoffTightness: 0.75,
  },
  neutral_led: {
    id: 'neutral_led',
    label: 'Neutral Arterial LED (4200 K)',
    cctK: 4200,
    rgb: [1.03, 1.00, 0.92],
    fluxScale: 1.12,
    rangeScale: 1.08,
    cutoffTightness: 0.88,
  },
  cool_led: {
    id: 'cool_led',
    label: 'Cool Expressway LED (5200 K)',
    cctK: 5200,
    rgb: [0.92, 0.99, 1.14],
    fluxScale: 1.15,
    rangeScale: 1.12,
    cutoffTightness: 0.92,
  },
  metal_halide: {
    id: 'metal_halide',
    label: 'Industrial Metal Halide (5800 K)',
    cctK: 5800,
    rgb: [0.84, 1.01, 1.18],
    fluxScale: 1.18,
    rangeScale: 1.16,
    cutoffTightness: 0.65,
  },
  halogen_headlamp: {
    id: 'halogen_headlamp',
    label: 'Halogen Headlamp (3300 K)',
    cctK: 3300,
    rgb: [1.14, 0.92, 0.68],
    fluxScale: 0.85,
    rangeScale: 0.92,
    cutoffTightness: 0.90,
  },
  led_headlamp: {
    id: 'led_headlamp',
    label: 'Projector LED Headlamp (5600 K)',
    cctK: 5600,
    rgb: [0.95, 0.99, 1.09],
    fluxScale: 1.12,
    rangeScale: 1.08,
    cutoffTightness: 0.98,
  },
};

export interface NightCloudGroundFillInput {
  /** 0..1 local urban light-pollution density (0 = rural dark sky, 1 = dense city center). */
  cityLight: number;
  /** 0..1 cloud deck coverage (0 = clear stars, 0.85+ = solid overcast). */
  coverage: number;
  /** 0..1 storm/rain cloud thickness darkening. */
  darkness: number;
  /** 0..1 night blend factor (0 = daylight, 1 = full night). */
  night: number;
  /** 0..1 road/surface wetness (wet asphalt mirrors bright overcast urban sky more strongly). */
  wet?: number;
  /** Base clear-sky hemisphere upper colour (linear RGB). */
  clearSkyRgb: readonly [number, number, number];
  /** Base clear-sky hemisphere ground bounce colour (linear RGB). */
  clearGroundRgb: readonly [number, number, number];
  /** Base clear-sky hemisphere intensity. */
  baseHemiIntensity: number;
  /** Base clear-sky environment intensity. */
  baseEnvIntensity: number;
}

export interface NightCloudGroundFillOutput {
  /** Linear Kyba night-sky luminance amplification factor (1.0 clear, ~3x rural overcast, ~7-10x urban overcast). */
  skyAmplification: number;
  /** Resulting hemisphere sky colour (linear RGB), shifted warm urban-amber under city overcast. */
  skyRgb: [number, number, number];
  /** Resulting hemisphere ground bounce colour (linear RGB). */
  groundRgb: [number, number, number];
  /** Resulting hemisphere intensity lighting ground, roofs, facades, and vehicles. */
  hemiIntensity: number;
  /** Resulting environment reflection intensity (wet roads & car clearcoat mirror the glowing overcast deck!). */
  envIntensity: number;
  /** Subtle ambient sky-bounce RGB added into the Playkit night bounce field. */
  bounceFillRgb: [number, number, number];
}

/**
 * Pure physics solver (Kyba et al. 2011): converts Step 4's glowing overcast night cloud deck
 * into real ground/facade ambient illumination and wet-road sky reflections.
 *
 * - Clear night (`coverage ~ 0`): returns the base cool starlight/moonlight fill untouched (`amp = 1.0`).
 * - Rural overcast (`cityLight = 0, coverage = 0.9`): lifts sky luminance ~3x in soft neutral-cool grey.
 * - Urban overcast (`cityLight = 0.9, coverage = 0.9`): lifts sky luminance ~7-9x in warm urban sodium/LED
 *   amber (`[0.54, 0.34, 0.21]`), perceptually compressed (`sqrt(amp)`) for physically balanced scene exposure.
 */
export function computeNightCloudGroundFill(input: NightCloudGroundFillInput): NightCloudGroundFillOutput {
  const n = Math.max(0, Math.min(1, input.night));
  const city = Math.max(0, Math.min(1, input.cityLight));
  const cov = Math.max(0, Math.min(1, input.coverage));
  const dark = Math.max(0, Math.min(1, input.darkness));
  const wet = Math.max(0, Math.min(1, input.wet ?? 0));

  const amp = computeCloudNightSkyFactor(city, cov, dark, n);
  if (n <= 0.01 || amp <= 1.015) {
    return {
      skyAmplification: 1,
      skyRgb: [input.clearSkyRgb[0], input.clearSkyRgb[1], input.clearSkyRgb[2]],
      groundRgb: [input.clearGroundRgb[0], input.clearGroundRgb[1], input.clearGroundRgb[2]],
      hemiIntensity: input.baseHemiIntensity,
      envIntensity: input.baseEnvIntensity,
      bounceFillRgb: [0, 0, 0],
    };
  }

  // Perceptual radiance lift: 9x sky luminance raises ground ambient fill ~2.35x (keeps streetlamp pools dominant!)
  const extra = Math.max(0, amp - 1);
  const skyBoost = 1 + Math.min(1.65, Math.sqrt(extra) * (0.42 + 0.14 * city));
  const envBoost = 1 + Math.min(2.1, Math.sqrt(extra) * (0.48 + 0.22 * wet));

  // Urban overcast reflects mixed sodium+LED amber; rural overcast reflects muted cool slate-warm skyglow
  const urbanTint: [number, number, number] = [0.58, 0.34, 0.19];
  const ruralTint: [number, number, number] = [0.22, 0.26, 0.34];
  const deckTint: [number, number, number] = [
    ruralTint[0] + (urbanTint[0] - ruralTint[0]) * city,
    ruralTint[1] + (urbanTint[1] - ruralTint[1]) * city,
    ruralTint[2] + (urbanTint[2] - ruralTint[2]) * city,
  ];

  // Blend clear navy starlight toward the glowing overcast deck tint
  const tintMix = Math.min(0.86, (1 - 1 / amp) * (0.62 + 0.32 * city)) * n;
  const skyRgb: [number, number, number] = [
    input.clearSkyRgb[0] + (deckTint[0] - input.clearSkyRgb[0]) * tintMix,
    input.clearSkyRgb[1] + (deckTint[1] - input.clearSkyRgb[1]) * tintMix,
    input.clearSkyRgb[2] + (deckTint[2] - input.clearSkyRgb[2]) * tintMix,
  ];
  const groundRgb: [number, number, number] = [
    input.clearGroundRgb[0] + (deckTint[0] * 0.48 - input.clearGroundRgb[0]) * tintMix,
    input.clearGroundRgb[1] + (deckTint[1] * 0.48 - input.clearGroundRgb[1]) * tintMix,
    input.clearGroundRgb[2] + (deckTint[2] * 0.48 - input.clearGroundRgb[2]) * tintMix,
  ];

  // Subtle upward urban overcast bounce contribution for NightField grid
  const bMag = Math.min(0.18, extra * 0.018 * (0.35 + 0.65 * city)) * n;
  const bounceFillRgb: [number, number, number] = [
    deckTint[0] * bMag,
    deckTint[1] * bMag,
    deckTint[2] * bMag,
  ];

  return {
    skyAmplification: amp,
    skyRgb,
    groundRgb,
    hemiIntensity: input.baseHemiIntensity * (1 + (skyBoost - 1) * n),
    envIntensity: input.baseEnvIntensity * (1 + (envBoost - 1) * n),
    bounceFillRgb,
  };
}

/**
 * Pure reference evaluator of the ECE R112 asymmetric low-beam headlamp photometry.
 * Mirrors `lampPattern()` in `nightField.ts`, `WGSL_NIGHT`, and `nightRadiance.ts` bit-for-bit:
 *   - `f`: forward cosine along lamp heading (0..1)
 *   - `h`: horizontal sine (`h > 0` = kerb side / right in RHT, `h < 0` = oncoming traffic / left)
 *   - `v`: vertical sine (`v < 0` = downward onto asphalt, `v > 0` = above horizon)
 */
export function evaluateEceLowBeam(f: number, h: number, v: number): number {
  if (f <= 0) return 0;
  // Left oncoming side cuts sharply at -0.7 deg (-0.012); right kerb kicks up at +15 deg (tan 15° = 0.268) up to +4.7 deg!
  const kerbKick = Math.min(0.082, Math.max(0, h) * 0.268);
  const cutV = -0.012 + kerbKick;
  const tCut = Math.max(0, Math.min(1, (cutV - v) / 0.013));
  const cutoff = tCut * tCut * (3 - 2 * tCut);

  // Projector hot-spot concentrated just below the razor cutoff line, biased slightly right of centre
  const dvHot = (v - (cutV - 0.020)) / 0.032;
  const dhHot = (h - 0.04) / 0.16;
  const hotSpot = Math.exp(-(dvHot * dvHot)) * Math.exp(-(dhHot * dhHot)) * 1.15;

  // Wide near-to-mid road & shoulder spread + natural foreground dropoff
  const wide = Math.exp(-((h / 0.48) ** 2)) * 0.62 + Math.exp(-((h / 0.16) ** 2)) * 0.55;
  const downDecay = Math.exp(-Math.max(0, -v - 0.025) * 2.8);

  // Tiny sign-reflector spill above cutoff so overhead gantry signs catch realistic glint without glare
  const signT = Math.max(0, Math.min(1, (f - 0.35) / 0.5));
  const signSpill = 0.022 * signT * signT * (3 - 2 * signT);

  return f * ((wide + hotSpot) * cutoff * downDecay + signSpill);
}

/** Runtime off-switch & telemetry state for Step 5 Night Physics (exposed as `window.nightPhysics`). */
export interface NightPhysicsController {
  enabled: boolean;
  /** Toggle spectral lamp types (sodium orange vs white LED). */
  lampTypes: boolean;
  /** Toggle true ECE R112 asymmetric low-beam headlight cutoff. */
  eceHeadlamps: boolean;
  /** Toggle Kyba overcast cloud glow lighting the ground & wet reflections. */
  cloudGroundGlow: boolean;
  readonly telemetry: {
    skyAmplification: number;
    activeLampCounts: Record<LampTypeId, number>;
  };
}

export function createNightPhysicsController(initialEnabled = true): NightPhysicsController {
  return {
    enabled: initialEnabled,
    lampTypes: true,
    eceHeadlamps: true,
    cloudGroundGlow: true,
    telemetry: {
      skyAmplification: 1,
      activeLampCounts: {
        hps_sodium: 0,
        tungsten_heritage: 0,
        warm_led: 0,
        neutral_led: 0,
        cool_led: 0,
        metal_halide: 0,
        halogen_headlamp: 0,
        led_headlamp: 0,
      },
    },
  };
}

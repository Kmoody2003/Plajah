// playkit/render/physicalUnits.ts
//
// Real photometric units and exposure math shared by Radiance (steps 2-6) and the Camera Engine (steps 7-8).
//
// Radiance computes light in real SI units:
//   - illuminance on a surface: lux (lm/m^2)  — e.g. clear noon sun ~100,000 lux, open sky ~16,000 lux, full moon ~0.25 lux
//   - luminance of the sky / lamps: nits (cd/m^2) — e.g. clear zenith ~3,000-5,000 nits, horizon ~10,000-18,000 nits
//
// Games render into 16-bit half-float buffers (max 65,504) alongside pre-calibrated emissive assets, so a single
// pre-exposure reference illuminance (`preExposureLux`) maps physical SI units into half-float-safe scene linear units
// without overflowing highlights or crushing twilight/night. `exposure` carries the remaining camera EV offset.

/** Standard extra-terrestrial solar illuminance at 1 AU (lux, ASTM E490 / CIE). */
export const SOLAR_CONSTANT_LUX = 127_500;

/** Extra-terrestrial solar chromaticity adapted to D65 display white (clear zenith sun+sky averages to neutral D65 white). */
export const SOLAR_OUTER_RGB: readonly [number, number, number] = [1.0, 1.015, 1.055];

/** Full moon direct illuminance at zenith (lux) and cool lunar chromaticity. */
export const FULL_MOON_LUX = 0.25;
export const MOON_RGB: readonly [number, number, number] = [0.78, 0.88, 1.0];

/** Incident light meter calibration constant C (lux*s) for flat-disc / Sunny 16 metering (ISO 2720: 250). */
export const INCIDENT_METER_C = 250;

/** Reflected light meter calibration constant K (cd*s/m^2) for 18% grey metering (ISO 2720: 12.5). */
export const REFLECTED_METER_K = 12.5;

/**
 * Physical EV100 from incident illuminance (lux):
 *   EV100 = log2(E / C), where C = 250 lux -> 100,000 lux midday yields ~8.64? Wait:
 *   Standard ISO 2720 incident metering: EV100 = log2(E * S / C) with S=100, C=250 -> log2(E / 2.5).
 *   Check:
 *     - Clear noon sun (~100,000 lux): log2(100000 / 2.5) = 15.29 (Sunny 16: f/16 @ 1/125s ISO 100 = EV 15!)
 *     - Golden hour (~20,000 lux):     log2(20000 / 2.5)  = 12.97 (EV 13)
 *     - Heavy overcast (~6,000 lux):   log2(6000 / 2.5)   = 11.23 (EV 11.2)
 *     - Civil twilight (~400 lux):     log2(400 / 2.5)    = 7.32  (EV 7.3)
 *     - City street night (~20 lux):   log2(20 / 2.5)     = 3.00  (EV 3)
 *     - Full moon (~0.25 lux):         log2(0.25 / 2.5)   = -3.32 (EV -3.3)
 */
export function luxToEv100(lux: number): number {
  return Math.log2(Math.max(1e-5, lux) / (INCIDENT_METER_C / 100));
}

/** Inverse of `luxToEv100`: incident illuminance (lux) corresponding to EV100. */
export function ev100ToLux(ev100: number): number {
  return (INCIDENT_METER_C / 100) * Math.pow(2, ev100);
}

/** Physical EV100 from scene luminance in nits (cd/m^2): EV100 = log2(L * 100 / K) = log2(L * 8). */
export function nitsToEv100(nits: number): number {
  return Math.log2(Math.max(1e-5, nits) * (100 / REFLECTED_METER_K));
}

/**
 * Standard camera exposure multiplier from EV100 (Lagarde / Frostbite 2014):
 *   H_max = (78 / (100 * 0.65)) * 2^EV100 = 1.2 * 2^EV100
 *   exposure = 1 / H_max
 * Maps an 18% grey diffuse reflector lit at EV100 to ~0.18 linear before tone mapping.
 */
export function ev100ToExposure(ev100: number): number {
  return 1 / (1.2 * Math.pow(2, ev100));
}

/**
 * Pre-exposure reference illuminance (lux) for half-float-safe scene-referred rendering.
 *
 * Maps physical illuminance (lux) into scene linear intensities (`lux / preExposureLux`) and sky luminance
 * (nits) into scene sky radiance (`nits / (preExposureLux / PI)`).
 *
 * A pure auto-exposure meter would normalize golden hour, overcast, and midnight to the exact same screen
 * brightness (making dusk look like noon). Instead, `scenePreExposureLux` applies a gentle photographic
 * adaptation curve (`adapt` in 0..1, default 0.72) relative to a reference sunny day (`refEv100 = 14.8`):
 *   - Midday clear (~105,000 lux, EV 15.3) stays crisp and sun-driven (`sun.intensity ~ 4.1`, `hemi ~ 0.72`)
 *   - Golden hour (~25,000 lux, EV 13.3) opens ~1.4 stops so warm sunlight glows richly without washing out
 *   - Overcast (~10,000 lux, EV 12.0) opens ~2.0 stops so soft cloud light reads naturally
 *   - Dusk/twilight (~400 lux, EV 7.3) dims gracefully toward night instead of over-brightening the twilight sky
 */
export function scenePreExposureLux(
  sceneLux: number,
  opts?: { refEv100?: number; adapt?: number; minLux?: number; maxLux?: number; sceneUnitsAtRef?: number },
): {
  ev100: number;
  adaptedEv100: number;
  preExposureLux: number;
  cameraExposure: number;
} {
  const refEv = opts?.refEv100 ?? 14.8;
  const adapt = opts?.adapt ?? 0.64;
  const minLux = opts?.minLux ?? 2_800;
  const maxLux = opts?.maxLux ?? 34_000;
  // At refEv (clear sun ~75k..105k lux), target scene sun intensity ~4.0-4.4 -> divisor ~24,000 lux
  const sceneUnitsAtRef = opts?.sceneUnitsAtRef ?? 3.55;
  const ev100 = luxToEv100(sceneLux);
  // Partial adaptation preserves natural brightness mood across midday -> golden -> overcast -> twilight -> night
  const adaptedEv100 = refEv + (ev100 - refEv) * adapt;
  const rawPre = ev100ToLux(adaptedEv100) / sceneUnitsAtRef;
  const preExposureLux = Math.max(minLux, Math.min(maxLux, rawPre));
  // Fine photographic exposure trim (~0.98 noon -> ~1.12 overcast/twilight)
  const residualStops = Math.max(-0.18, Math.min(0.36, (refEv - ev100) * 0.055));
  const cameraExposure = Math.pow(2, residualStops * 0.55);
  return { ev100, adaptedEv100, preExposureLux, cameraExposure };
}

/** Convert physical illuminance (lux) to Three.js / PJWorld linear light intensity at `preExposureLux`. */
export function luxToScene(lux: number, preExposureLux: number): number {
  return lux / Math.max(1e-3, preExposureLux);
}

/** Convert physical sky/surface luminance (nits = cd/m^2) to scene linear radiance at `preExposureLux`. */
export function nitsToScene(nits: number, preExposureLux: number): number {
  return (nits * Math.PI) / Math.max(1e-3, preExposureLux);
}

/** Rec. 709 linear RGB luminance. */
export function linearLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

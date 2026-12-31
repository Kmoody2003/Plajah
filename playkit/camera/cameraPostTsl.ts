// playkit/camera/cameraPostTsl.ts
//
// Zero-Extra-Pass WebGPU/TSL Camera Engine Post Stage (Step 7 & 8 of docs/PLAYKIT_LIGHT_AND_CAMERA.md).
// Folds directly into `playkit/render/unifiedPost.ts` with ZERO new render targets or render passes:
//   Stage A — Scene-Linear HDR Optics (pre-TRAA):
//     - Hullin-inspired multi-element chromatic lens flare ghosts along the optical axis
//     - N-blade aperture diffraction starburst on primary sun & bright night lamps
//     - Anamorphic 2x horizontal optical streak (when using an anamorphic lens preset)
//     - Subtle crimson-orange film halation around extreme HDR highlights
//   Stage B — Resolved Sensor & Plajah Color Science Display Render (post-TRAA / upscale):
//     - Physical cos^4(theta) natural optical corner falloff
//     - Wide-gamut Plajah Color Science Picture Render (inset -> C^2 sigmoid -> outset -> display OETF)
//     - Luminance-adaptive sensor shot noise + electronic read noise + fine organic film grain
//   VR safety: `uVrMode > 0.5` bypasses flare, starburst, streak, halation, vignette, and grain on player eyes
//   while preserving Color Science & Exposure cleanly.
//   Off switch: `uEnabled < 0.5` returns the legacy path bit-for-bit (`0` visual change).

import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  clamp,
  cos,
  dot,
  exp,
  float,
  fract,
  length,
  luminance,
  max,
  mix,
  pow,
  sin,
  smoothstep,
  sqrt,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import {
  applyPlajahColorScienceTsl,
  createColorScienceUniforms,
  type ColorScienceTslUniforms,
} from './colorScienceTsl';
import type { PlajahLookId } from '../../services/color/colorScience';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export interface CameraPostUniforms {
  readonly color: ColorScienceTslUniforms;
  /** Master camera engine enable (0 = off switch -> bit-exact legacy path, 1 = active). */
  readonly uEnabled: N;
  /** 1 in VR headset player eyes -> skips lens flare, vignette, halation, and grain automatically! */
  readonly uVrMode: N;
  /** Aspect ratio (width / height). */
  readonly uAspect: N;
  /** Frame time for animated organic sensor grain. */
  readonly uTime: N;
  /** Primary bright source in screen UV: (u, v, intensity, anamorphicStreakStrength). */
  readonly uFlare0: N;
  /** Primary bright source linear RGB tint. */
  readonly uFlare0Col: N;
  /** Secondary bright source in screen UV (brightest night lamp / headlight): (u, v, intensity, streak). */
  readonly uFlare1: N;
  /** Secondary bright source linear RGB tint. */
  readonly uFlare1Col: N;
  /** Depth-occlusion thresholds for lens flares: (src0NdcZ, src1NdcZ, reversedDepthFlag 0|1). */
  readonly uFlareDepths: N;
  /** Global optical ghost flare intensity (0..1). */
  readonly uFlareGain: N;
  /** Aperture diffraction starburst strength (0..1). */
  readonly uStarGain: N;
  /** Diffraction starburst ray count (N for even blades, 2N for odd blades). */
  readonly uStarRays: N;
  /** Film halation scatter strength (0..0.5). */
  readonly uHalation: N;
  /** Optical cos^4(theta) corner falloff strength (0..1) and tanHalfDiag = halfDiag / focalLength. */
  readonly uCos4Params: N;
  /** Sensor noise & grain pack: (shotNoise, readNoise, grainAmount, caStrength). */
  readonly uSensorParams: N;
}

export function createCameraPostUniforms(initialLook: PlajahLookId = 'plajah-filmic'): CameraPostUniforms {
  return {
    color: createColorScienceUniforms(initialLook),
    uEnabled: uniform(1),
    uVrMode: uniform(0),
    uAspect: uniform(16 / 9),
    uTime: uniform(0),
    uFlare0: uniform(new THREE.Vector4(0.5, 0.5, 0, 0)),
    uFlare0Col: uniform(new THREE.Vector3(1.0, 0.94, 0.84)),
    uFlare1: uniform(new THREE.Vector4(0.5, 0.5, 0, 0)),
    uFlare1Col: uniform(new THREE.Vector3(1.0, 0.78, 0.48)),
    uFlareDepths: uniform(new THREE.Vector3(1.0, 1.0, 0.0)),
    uFlareGain: uniform(0.28),
    uStarGain: uniform(0.30),
    uStarRays: uniform(8),
    uHalation: uniform(0.14),
    uCos4Params: uniform(new THREE.Vector2(0.24, 0.62)),
    uSensorParams: uniform(new THREE.Vector4(0.004, 0.002, 0.005, 0.12)),
  };
}

/** Sample scene depth buffer around projected light UV to compute real geometric occlusion (0 = hidden behind tower, 1 = visible). */
function evalSourceVisibility(depthTex: N, lightUv: N, targetNdcZ: N, revFlag: N, isPrimary: boolean): N {
  if (!depthTex) return float(1.0);
  const testTap = (tapUv: N): N => {
    const z: N = depthTex.sample((clamp as N)(tapUv, vec2(0.004, 0.004), vec2(0.996, 0.996))).r;
    // Standard WebGPU depth [0 near .. 1 far]: light is visible when scene depth >= light depth - bias
    // Reversed depth [1 near .. 0 far]: light is visible when scene depth <= light depth + bias
    const visStd: N = smoothstep(targetNdcZ.sub(0.0012), targetNdcZ.sub(0.0002), z);
    const visRev: N = float(1.0).sub(smoothstep(targetNdcZ.add(0.0002), targetNdcZ.add(0.0012), z));
    return revFlag.greaterThan(0.5).select(visRev, visStd);
  };
  if (isPrimary) {
    // 5-tap angular disc around the sun / primary light gives silky partial occlusion as it peeks past skyscraper corners!
    const r = float(0.008);
    const v0 = testTap(lightUv);
    const v1 = testTap(lightUv.add(vec2(r, float(0))));
    const v2 = testTap(lightUv.sub(vec2(r, float(0))));
    const v3 = testTap(lightUv.add(vec2(float(0), r)));
    const v4 = testTap(lightUv.sub(vec2(float(0), r)));
    return v0.mul(0.36).add(v1.add(v2).add(v3).add(v4).mul(0.16));
  }
  return testTap(lightUv);
}

/** Evaluate optical ghosts, diffraction starburst, and anamorphic streak for one projected bright source. */
function evalSingleSourceOptics(
  uvNode: N,
  depthTex: N,
  srcVec4: N,
  srcCol: N,
  srcNdcZ: N,
  u: CameraPostUniforms,
  isPrimary: boolean,
): N {
  const lightUv = srcVec4.xy;
  const vis = evalSourceVisibility(depthTex, lightUv, srcNdcZ, u.uFlareDepths.z, isPrimary);
  const power = srcVec4.z.mul(vis);
  const streakGain = srcVec4.w;
  const aspectVec = vec2(u.uAspect, float(1.0));

  // Vector from bright source to pixel (aspect-corrected for circular starburst & rings!)
  const dSrc = uvNode.sub(lightUv).mul(aspectVec);
  const distSrc = length(dSrc);

  // 1. Tight optical veiling glow right around the light source (keeps dark shadows deep and contrasty)
  const veil = exp(distSrc.mul(-9.5)).mul(0.14).add(exp(distSrc.mul(-24.0)).mul(0.28));

  // 2. N-blade aperture diffraction starburst (crisp angular spikes around bright point sources)
  const angle: N = atan(dSrc.y, dSrc.x);
  const rayWave: N = (pow as N)(abs(cos(angle.mul(u.uStarRays.mul(0.5)))), float(32.0));
  const starFalloff = exp(distSrc.mul(-9.2)).mul(smoothstep(float(0.005), float(0.038), distSrc));
  const star = rayWave.mul(starFalloff).mul(u.uStarGain).mul(0.76);

  // 3. Cinema 2x Anamorphic horizontal streak (razor-thin blue-coated core + subtle localized halo)
  const dy = abs(uvNode.y.sub(lightUv.y));
  const dx = abs(uvNode.x.sub(lightUv.x));
  const streakCore: N = exp(dy.mul(-290.0)).mul(exp(dx.mul(-3.2))).mul(0.76);
  const streakHalo: N = exp(dy.mul(-95.0)).mul(exp(dx.mul(-5.2))).mul(0.16);
  const streakBand: N = streakCore.add(streakHalo).mul(streakGain);
  const anamorphicCol: N = (mix as N)(srcCol, vec3(0.36, 0.72, 1.24), float(0.64)).mul(streakBand);

  // 4. Hullin-inspired optical ghost reflections along the optical axis through screen center (0.5, 0.5)
  const center = vec2(0.5, 0.5);
  const axis = center.sub(lightUv);
  let ghosts: N = vec3(0.0);
  if (isPrimary) {
    // 4 multi-coated glass reflections with chromatic ring dispersion
    const g1Pos = lightUv.add(axis.mul(0.62));
    const g1R = length(uvNode.sub(g1Pos).mul(aspectVec));
    const g1 = exp(pow(g1R.div(0.048), float(2.0)).negate()).mul(vec3(1.05, 0.92, 0.72)).mul(0.18);

    const g2Pos = lightUv.add(axis.mul(1.38));
    const g2R = length(uvNode.sub(g2Pos).mul(aspectVec));
    const g2Ring = exp(pow(g2R.sub(0.068).div(0.016), float(2.0)).negate()).mul(vec3(0.55, 0.92, 1.15)).mul(0.15);

    const g3Pos = lightUv.add(axis.mul(1.85));
    const g3R = length(uvNode.sub(g3Pos).mul(aspectVec));
    const g3 = exp(pow(g3R.div(0.032), float(2.0)).negate()).mul(vec3(1.12, 0.62, 0.85)).mul(0.14);

    const g4Pos = lightUv.add(axis.mul(2.35));
    const g4R = length(uvNode.sub(g4Pos).mul(aspectVec));
    const g4Ring = exp(pow(g4R.sub(0.11).div(0.022), float(2.0)).negate()).mul(vec3(0.82, 0.98, 0.68)).mul(0.10);

    ghosts = g1.add(g2Ring).add(g3).add(g4Ring).mul(srcCol).mul(u.uFlareGain);
  } else {
    // Compact single ghost + starburst + streak for secondary night lamp / headlight
    const gPos = lightUv.add(axis.mul(1.45));
    const gR = length(uvNode.sub(gPos).mul(aspectVec));
    ghosts = exp(pow(gR.div(0.038), float(2.0)).negate()).mul(srcCol).mul(u.uFlareGain).mul(0.12);
  }

  return srcCol.mul(veil.mul(u.uFlareGain).add(star)).add(anamorphicCol).add(ghosts).mul(power);
}

/**
 * Stage A (Scene-Linear HDR, pre-TRAA):
 * Adds depth-occluded optical lens flare ghosts, N-blade aperture starburst, anamorphic horizontal streaks,
 * and subtle crimson-orange film halation around extreme highlights. Zero extra render passes!
 */
export function applyCameraOpticsHdrTsl(hdrRgb: N, depthTex: N, uvNode: N, u: CameraPostUniforms): N {
  const opticsActive = u.uEnabled.mul(float(1.0).sub(u.uVrMode));

  const f0 = evalSingleSourceOptics(uvNode, depthTex, u.uFlare0, u.uFlare0Col, u.uFlareDepths.x, u, true);
  const f1 = evalSingleSourceOptics(uvNode, depthTex, u.uFlare1, u.uFlare1Col, u.uFlareDepths.y, u, false);

  // Subtle film halation: extreme HDR highlights (> 1.4 linear radiance) bleed warm red-amber from emulsion backing
  const l = luminance(hdrRgb);
  const hiExcess = max(l.sub(1.35), float(0.0));
  const halation = vec3(0.95, 0.24, 0.06).mul(smoothstep(float(0.0), float(2.8), hiExcess)).mul(u.uHalation).mul(0.28);

  return hdrRgb.add(f0.add(f1).add(halation).mul(opticsActive));
}

/**
 * Stage B (Post-TRAA / Display Output, ZERO extra render passes!):
 * Applies physical cos^4(theta) optical vignetting, Plajah Wide-Gamut Color Science Picture Render,
 * and luminance-adaptive sensor shot+read noise & fine organic grain.
 * When `uEnabled < 0.5`, returns `legacyDisplayRgb` bit-for-bit!
 */
export function applyCameraDisplayAndSensorTsl(
  resolvedHdrRgb: N,
  legacyDisplayRgb: N,
  uvNode: N,
  u: CameraPostUniforms,
): N {
  const opticsActive = float(1.0).sub(u.uVrMode);

  // 1. Physical cos^4(theta) natural optical + mechanical corner vignetting (in scene-linear space!)
  const centered = uvNode.sub(vec2(0.5, 0.5)).mul(2.0);
  const rNorm = length(vec2(centered.x.mul(u.uAspect.div(1.7778)), centered.y));
  const tanTheta: N = rNorm.mul(u.uCos4Params.y);
  const cosTheta: N = float(1.0).div((sqrt as N)(float(1.0).add(tanTheta.mul(tanTheta))));
  const cos4: N = (pow as N)(cosTheta, float(4.0));
  const vigFactor = clamp(float(1.0).sub(float(1.0).sub(cos4).mul(u.uCos4Params.x.mul(1.15).add(0.25))), float(0.28), float(1.0));
  const vignettedHdr = resolvedHdrRgb.mul(mix(float(1.0), vigFactor, opticsActive));

  // 2. Plajah Wide-Gamut Color Science Picture Render (HDR scene-linear -> display sRGB / P3)
  const displayRgb = applyPlajahColorScienceTsl(vignettedHdr, u.color);

  // 3. Luminance-adaptive sensor shot noise + electronic read noise + organic film grain (bypassed in VR!)
  const nHash = fract(sin(dot(uvNode.mul(1237.0).add(vec2(u.uTime.mul(17.3), u.uTime.mul(31.7))), vec2(12.9898, 78.233))).mul(43758.5453));
  const nHash2 = fract(sin(dot(uvNode.mul(911.0).add(vec2(u.uTime.mul(23.1), u.uTime.mul(11.9))), vec2(39.346, 11.135))).mul(43758.5453));
  const triNoise = nHash.add(nHash2).sub(1.0); // triangular PDF [-1..1] -> cleaner film-like grain than harsh uniform noise!
  const dl = luminance(displayRgb);
  const shadowRead = u.uSensorParams.y.mul(float(1.0).sub(smoothstep(float(0.0), float(0.32), dl)));
  const midShot = u.uSensorParams.x.mul(sqrt(max(dl, float(0.01)))).mul(float(1.0).sub(smoothstep(float(0.65), float(1.0), dl)));
  const grainAmp = shadowRead.add(midShot).add(u.uSensorParams.z.mul(float(1.0).sub(dl.mul(0.55)))).mul(opticsActive);
  const finished: N = (clamp as N)(displayRgb.add(vec3(triNoise.mul(grainAmp))), vec3(0.0), vec3(1.0));

  return u.uEnabled.greaterThan(0.5).select(finished, legacyDisplayRgb);
}

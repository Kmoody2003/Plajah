// playkit/render/physicalSkyTsl.ts
//
// WebGPU / TSL bridge for Playkit's Hillaire (2020) PhysicalSky LUTs.
// Creates a single 64x32 RGBA Float32 DataTexture backed by `PhysicalSky.skyViewData`, uploads only when
// `skyVersion` increments (0 uploads on steady frames), and provides a 1-tap TSL sampler shared by sky domes
// and `aerialPerspective.ts` so horizon haze and sky always agree pixel-for-pixel.

import * as THREE from 'three/webgpu';
import { abs, asin, atan, clamp, dot, float, fract, length, max, sign, sqrt, vec2 } from 'three/tsl';
import { SKYVIEW_H, SKYVIEW_W, type PhysicalSky } from './physicalSky';

const INV_2PI = 1 / (Math.PI * 2);
const INV_HALF_PI = 2 / Math.PI;
const V_MIN = 0.5 / SKYVIEW_H;
const V_MAX = 1 - 0.5 / SKYVIEW_H;

/** Pack Float32Array into Uint16Array IEEE-754 float16 so WebGPU rgba16float is linearly filterable on 100% of devices. */
function packFloat32ToHalf(src: Float32Array, dst: Uint16Array): void {
  for (let i = 0; i < src.length; i++) dst[i] = THREE.DataUtils.toHalfFloat(Math.min(65504, Math.max(0, src[i])));
}

export interface PhysicalSkyTextureHandle {
  readonly texture: THREE.DataTexture;
  /** Upload `sky.skyViewData` to GPU only when `sky.skyVersion` has changed. Returns true if uploaded. */
  sync(sky: PhysicalSky): boolean;
  dispose(): void;
}

/** Create a reusable GPU HalfFloat texture (`rgba16float`, 16 KB, guaranteed filterable on all WebGPU GPUs). */
export function createPhysicalSkyTexture(sky: PhysicalSky): PhysicalSkyTextureHandle {
  const half = new Uint16Array(sky.skyViewData.length);
  packFloat32ToHalf(sky.skyViewData, half);
  const tex = new THREE.DataTexture(half, SKYVIEW_W, SKYVIEW_H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.name = 'playkit-physical-sky-lut';
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  let lastVer = sky.skyVersion;

  return {
    texture: tex,
    sync(s: PhysicalSky): boolean {
      if (s.skyVersion === lastVer) return false;
      lastVer = s.skyVersion;
      packFloat32ToHalf(s.skyViewData, half);
      tex.needsUpdate = true;
      return true;
    },
    dispose(): void {
      tex.dispose();
    },
  };
}

/**
 * Compute Hillaire (2020) §5.3 horizon-concentrated Sky-View LUT UVs in TSL for any unit view direction `dir`
 * relative to `sunDir`. Shared by sky domes and physical aerial perspective so they match with zero horizon seam.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function skyViewUvTsl(dir: any, sunDir: any): any {
  const sunH = vec2(sunDir.x, sunDir.z);
  const sunHLen = length(sunH);
  const sunUnit = sunHLen.greaterThan(1e-4).select(sunH.div(max(sunHLen, float(1e-4))), vec2(1, 0));

  const dirH = vec2(dir.x, dir.z);
  const dirHLen = length(dirH);
  const dirUnit = dirHLen.greaterThan(1e-4).select(dirH.div(max(dirHLen, float(1e-4))), sunUnit);

  const cosA = clamp(dot(dirUnit, sunUnit), -1, 1);
  const sinA = dirUnit.x.mul(sunUnit.y).sub(dirUnit.y.mul(sunUnit.x));
  const u = fract(atan(sinA, cosA).mul(INV_2PI).add(1.0));

  const elev = asin(clamp(dir.y, -1, 1));
  const vRaw = float(0.5).add(sign(elev).mul(0.5).mul(sqrt(clamp(abs(elev).mul(INV_HALF_PI), 0, 1))));
  const v = clamp(vRaw, V_MIN, V_MAX);
  return vec2(u, v);
}

/**
 * Sample Playkit's PhysicalSky 64x32 Sky-View LUT in TSL with 1 hardware bilinear tap.
 * Returns pre-exposed linear scene radiance RGB.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function samplePhysicalSkyTsl(skyTexNode: any, dir: any, sunDir: any): any {
  return skyTexNode.sample(skyViewUvTsl(dir, sunDir)).rgb;
}

// playkit/render/airVolume.ts
//
// Playkit Shared 3D Froxel Air Volume (Step 3 of docs/PLAYKIT_LIGHT_AND_CAMERA.md).
//
// One frustum-aligned 3D volume in front of the camera holds air density and in-scattered light from every
// light source in the world, updated in two WebGPU compute passes (1 command encoder, 1 queue.submit):
//   1. Inject + Temporal Reproject (`inject`):
//      - Height-stratified mist + drifting 3D world-space fog banks (smooth FBM) + optional local emitters.
//      - Direct sun (or moon) with Henyey-Greenstein Mie forward scatter × live sun shadow map (CSM near + far
//        cascades or single shadow map) × moving 3D cloud shade (`pkCloudShade`).
//      - Every live lamp, headlight (with real low-beam cutoff), brake/tail lamp, car occluder, and street bounce
//        straight from `NightRadianceLight.gpuBuffer(device)` (`WGSL_NIGHT`).
//      - Ambient sky/horizon fill from Step 2 `PhysicalSky`.
//      - Frostbite-style temporal reprojection (80% previous frame + 20% Halton-jittered current frame) into
//        ping-pong `rgba16float` 3D textures to eliminate shadow/beam aliasing at low froxel counts (~0.35 ms GPU).
//   2. Accumulate (`accumulate`):
//      - Energy-conserving front-to-back Beer-Lambert integration writing `(inScatter.rgb, transmittance)` directly
//        into Three.js's `Storage3DTexture` (`rgba16float`, hardware trilinear filtered).
//
// Any pass or material can sample the exact same volume in 1 hardware 3D texture fetch (`apply` in `unifiedPost.ts`
// for surfaces, `sampleWorld` for glass, rain, smoke, and Step 6 particles).
// Off switch: `airVolume.enabled = false` (or `?airvol=0`) skips compute dispatches (0 ms) and composite cleanly.

import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  clamp,
  float,
  getViewPosition,
  log,
  max,
  mix,
  smoothstep,
  texture3D,
  uniform,
  uv,
  vec3,
  vec4,
} from 'three/tsl';
import { CLOUD_NOISE_WGSL, CLOUD_SHADE_WGSL, packCloudShade, type CloudShadeState } from './cloudShade';
import { NIGHT_BUFFER_FLOATS, WGSL_NIGHT } from '../world/radiance/nightField';
import type { NightRadianceLight } from './nightRadiance';
import { FROXEL_TIER_CONFIGS, type FroxelGridConfig } from './froxelFog';

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyObj = Record<string, any>;

export type AirVolumeTier = 'low' | 'medium' | 'high' | 'ultra';

export interface AirVolumeConfig {
  width: number;
  height: number;
  depth: number;
  near: number;
  far: number;
}

/** Device-scaled 3D froxel grids (budget: ~0.15 ms low/mobile, ~0.35 ms browser high, ~0.7 ms desktop ultra). */
export const AIR_VOLUME_TIERS: Record<AirVolumeTier, AirVolumeConfig> = {
  low: { width: 64, height: 36, depth: 32, near: 0.6, far: 120 },
  medium: { width: 80, height: 45, depth: 40, near: 0.6, far: 155 },
  high: { width: 96, height: 54, depth: 48, near: 0.6, far: 185 },
  ultra: { width: 128, height: 72, depth: 64, near: 0.5, far: 240 },
};

/** Optional local fog/glow sphere emitter injected directly into the froxel volume (Step 6 smoke/fire/magic). */
export interface AirEmitter {
  x: number;
  y: number;
  z: number;
  radius: number;
  /** Emissive/scattered RGB radiance added inside this volume. */
  r: number;
  g: number;
  b: number;
  /** Extra extinction density (1/m) added inside this volume (0 for pure glow, >0 for smoke/fog bank). */
  density: number;
}

export const MAX_AIR_EMITTERS = 16;

export interface AirVolumeUpdateParams {
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  /** Unit vector pointing toward the sun (for Mie phase + cloud shade). */
  sunDir: THREE.Vector3;
  /** Direct sun colour × intensity (scene linear). */
  sunColor: THREE.Color;
  sunIntensity: number;
  /** Ambient sky/horizon fill scattered inside shadowed air (scene linear). */
  ambientColor: THREE.Color;
  ambientIntensity: number;
  /** Base sea-level air density (1/m) at y = baseY (e.g. 0.0012 clear day, 0.0045 dusk/mist, 0.018 fog). */
  baseDensity: number;
  /** Exponential height falloff (1/m, e.g. 1/45 = ground mist, 1/180 = tall city air). */
  heightFalloff: number;
  /** Base ground height in world Y (m) where density peaks. */
  baseY?: number;
  /** Drifting 3D fog-bank modulation strength (0 = uniform height fog, 0.0..0.025 = extra billowing fog banks). */
  fogBankDensity?: number;
  /** Horizontal wind offset in metres (for drifting 3D fog banks). */
  windX?: number;
  windZ?: number;
  /** Henyey-Greenstein Mie forward anisotropy g (0.5..0.88; ~0.76 for sun shafts & headlight cones). */
  anisotropyG?: number;
  /** Live NightRadianceLight for streetlamps, headlights, tail lamps, car casters & bounced street glow. */
  nightLight?: NightRadianceLight | null;
  /** Step 1 moving cloud shade state (casts 3D volumetric cloud shafts through the air!). */
  cloudShade?: CloudShadeState | null;
  /** 0 = day, 1 = night (lifts lamp/headlight scattering slightly in crisp night air without over-fogging day). */
  nightAmount?: number;
  /** 0..1 wetness/rain mist multiplier (makes headlight beams & streetlamp halos bloom richly in rain!). */
  rainMist?: number;
  /** 0..1 tunnel/interior factor (suppresses outdoor sun shafts underground while keeping car headlight beams!). */
  tunnel?: number;
  /** Master volumetric strength multiplier (default 1; 0 disables contribution cleanly). */
  strength?: number;
  /** True on a camera teleport/replay cut so temporal history resets cleanly without ghosting. */
  cut?: boolean;
  /** Optional local smoke/fire/spell emitters (up to 8). */
  emitters?: readonly AirEmitter[];
}

/** Pure math: exponential depth-to-slice UV coordinate `t` in [0..1] (mirrors WGSL + TSL exactly). */
export function airDepthToSliceT(depthM: number, near: number, far: number): number {
  if (depthM <= near) return 0;
  if (depthM >= far) return 1;
  return Math.log(depthM / near) / Math.log(far / near);
}

/** Pure math: world distance (m) of slice coordinate `t` in [0..1]. */
export function airSliceTToDepth(t: number, near: number, far: number): number {
  const c = Math.max(0, Math.min(1, t));
  return near * Math.pow(far / Math.max(0.01, near), c);
}

/** Pure math: pick froxel grid dimensions for a legacy FroxelGridConfig or AirVolumeTier. */
export function airConfigForTier(tier: AirVolumeTier): AirVolumeConfig {
  return AIR_VOLUME_TIERS[tier];
}

// Uniform buffer layout (std140-aligned floats = 112 floats = 448 bytes):
//   0..15:  prevViewProj (mat4x4f)
//  16..31:  shadowMatrix0 (mat4x4f)
//  32..47:  shadowMatrix1 (mat4x4f)
//  48..51:  camPos (xyz), near (w)
//  52..55:  camRight (xyz), far (w)
//  56..59:  camUp (xyz), tanHalfFovX (w)
//  60..63:  camFwd (xyz), tanHalfFovY (w)
//  64..67:  prevCamPos (xyz), historyAlpha (w)   [1.0 = no history / cut, 0.22 = steady temporal blend]
//  68..71:  prevCamFwd (xyz), jitterZ (w)
//  72..75:  dims (u32->f32 xyz), emitterCount (w)
//  76..79:  sunDir (xyz), sunShadowOn (w: 0=none, 1=single, 2=csm2)
//  80..83:  sunColor (rgb), anisotropyG (w)
//  84..87:  ambientColor (rgb), baseDensity (w)
//  88..91:  heightFalloff (x), baseY (y), fogBankDensity (z), shadowBias0 (w)
//  92..95:  windX (x), windZ (y), lampBoost (z), shadowBias1 (w)
//  96..99:  cloud0 (vec4f)
// 100..103: cloud1 (vec4f)
// 104..107: tunnel (x), rainMist (y), reversedDepth (z), nightAmount (w)
// 108..111: csmSplitNear (x), csmSplitFar (y), strength (z), pad (w)
// 112..239: emitters[16] * 2 vec4f (xyz, radius | rgb, density) -> 128 floats
const UNIFORM_FLOATS = 240;

export const AIR_INJECT_WGSL = /* wgsl */ `
struct AirUniforms {
  prevViewProj: mat4x4f,
  shadowMat0: mat4x4f,
  shadowMat1: mat4x4f,
  camPos: vec4f,      // xyz, near
  camRight: vec4f,    // xyz, far
  camUp: vec4f,       // xyz, tanHalfFovX
  camFwd: vec4f,      // xyz, tanHalfFovY
  prevCamPos: vec4f,  // xyz, historyAlpha
  prevCamFwd: vec4f,  // xyz, jitterZ
  dims: vec4f,        // W, H, D, emitterCount
  sunDir: vec4f,      // xyz, shadowMode (0=none, 1=map0, 2=map0+map1)
  sunCol: vec4f,      // rgb, g
  ambCol: vec4f,      // rgb, baseDensity
  fogP: vec4f,        // heightFalloff, baseY, fogBankDensity, bias0
  miscP: vec4f,       // windX, windZ, lampBoost, bias1
  cloud0: vec4f,
  cloud1: vec4f,
  envP: vec4f,        // tunnel, rainMist, reversedDepth, nightAmount
  csmP: vec4f,        // splitNear, splitFar, strength, pad
  emitters: array<vec4f, ${MAX_AIR_EMITTERS * 2}>,
};

@group(0) @binding(0) var<uniform> U: AirUniforms;
@group(0) @binding(1) var prevScatter: texture_3d<f32>;
@group(0) @binding(2) var prevSamp: sampler;
@group(0) @binding(3) var outScatter: texture_storage_3d<rgba16float, write>;
@group(0) @binding(4) var shadowMap0: texture_depth_2d;
@group(0) @binding(5) var shadowMap1: texture_depth_2d;
@group(0) @binding(6) var shadowSamp: sampler_comparison;
@group(0) @binding(7) var<storage, read> night: Night;

const PI = 3.141592653589793;
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }

${CLOUD_NOISE_WGSL}
${CLOUD_SHADE_WGSL}
${WGSL_NIGHT}

fn hgPhase(cosTheta: f32, g: f32) -> f32 {
  let g2 = g * g;
  let d = max(0.035, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / (4.0 * PI * d * sqrt(d));
}

// Smooth 3D value noise for drifting fog banks (cheap, zero grid artifacts)
fn hash3(p: vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn noise3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3f(1, 0, 0)), u.x), mix(hash3(i + vec3f(0, 1, 0)), hash3(i + vec3f(1, 1, 0)), u.x), u.y),
    mix(mix(hash3(i + vec3f(0, 0, 1)), hash3(i + vec3f(1, 0, 1)), u.x), mix(hash3(i + vec3f(0, 1, 1)), hash3(i + vec3f(1, 1, 1)), u.x), u.y),
    u.z,
  );
}

fn sampleShadowCascade(map: texture_depth_2d, m: mat4x4f, bias: f32, world: vec3f) -> f32 {
  let q = m * vec4f(world, 1.0);
  let uv = vec2f(q.x, 1.0 - q.y);
  let z = q.z + bias;
  let inside = all(uv >= vec2f(0.002)) && all(uv <= vec2f(0.998)) && z >= 0.0 && z <= 1.0;
  let vis = textureSampleCompareLevel(map, shadowSamp, clamp(uv, vec2f(0.0), vec2f(1.0)), clamp(z, 0.0, 1.0));
  return select(1.0, vis, inside);
}

fn sunShadowAt(world: vec3f, linearZ: f32) -> f32 {
  let mode = U.sunDir.w;
  if (mode < 0.5) { return 1.0; }
  if (mode < 1.5) { return sampleShadowCascade(shadowMap0, U.shadowMat0, U.fogP.w, world); }
  // CSM 2 cascades: use near map where inside its frustum, smoothly hand off to far map for city towers & bridges!
  let q0 = U.shadowMat0 * vec4f(world, 1.0);
  let uv0 = vec2f(q0.x, 1.0 - q0.y);
  let in0 = all(uv0 >= vec2f(0.02)) && all(uv0 <= vec2f(0.98)) && q0.z >= 0.0 && q0.z <= 1.0 && linearZ < U.csmP.x;
  let v0 = sampleShadowCascade(shadowMap0, U.shadowMat0, U.fogP.w, world);
  let v1 = sampleShadowCascade(shadowMap1, U.shadowMat1, U.miscP.w, world);
  return select(v1, v0, in0);
}

// Volumetric evaluation of one NightField light (omnidirectional air volume: no surface normal N dot L!)
fn nightVolumetric(i: u32, p: vec3f, viewDir: vec3f, gLamp: f32) -> vec3f {
  let a = night.source[i * 3u];
  let to = a.xyz - p;
  let d2 = max(dot(to, to), 0.16);
  if (d2 >= a.w * a.w) { return vec3f(0.0); }
  let d = sqrt(d2);
  let L = to / d;
  let b = night.source[i * 3u + 1u];
  let q = d2 / (a.w * a.w);
  let w = 1.0 - q * q;
  let srcDir = night.source[i * 3u + 2u];
  let pat = nightPattern(b.w, -L, srcDir.xy, srcDir.z);
  let soft = select(0.35, ${/* headlamp softening */ 14.0}, b.w > 1.5);
  var radiance = b.xyz * pat * w * w / (d2 + soft);
  if (max(radiance.x, max(radiance.y, radiance.z)) < 0.0015) { return vec3f(0.0); }

  // Car body ellipsoid occlusion keeps headlight beams from shining backward through the car itself
  for (var j = 0u; j < u32(night.casters); j++) {
    let k = night.caster[j * 2u];
    let h = night.caster[j * 2u + 1u];
    let r0 = p - k.xyz;
    if (dot(r0, r0) > 220.0) { continue; }
    let e = vec3f(r0.x * h.w - r0.z * k.w, r0.y, r0.x * k.w + r0.z * h.w) / h.xyz;
    let r = vec3f(to.x * h.w - to.z * k.w, to.y, to.x * k.w + to.z * h.w) / h.xyz;
    let t = clamp(-dot(e, r) / max(dot(r, r), 1e-4), 0.0, 1.0);
    radiance *= mix(smoothstep(0.65, 1.10, length(e + r * t)), 1.0, 1.0 - smoothstep(1.05, 1.25, length(e)));
  }

  // Dual-lobe Mie phase: sharp forward glare on oncoming lamps + back-scatter/multiple-scatter lobe so the player's own headlights cut visible beams through night air, rain & fog!
  let cosV = dot(viewDir, L);
  let isHead = b.w > 1.5;
  let isLamp = b.w > 0.5 && b.w <= 1.5;
  let headPhase = hgPhase(cosV, gLamp) * 0.58 + hgPhase(-cosV, 0.52) * 0.52 + 0.14;
  let lampPhase = mix(0.24, hgPhase(cosV, 0.42), 0.48);
  let phase = select(lampPhase, headPhase, isHead);
  // Headlight beams cut crisply ahead of every car; overhead streetlamps cast warm volumetric halos; tail/brake lamps cast soft red mist
  let scale = select(select(0.95, 0.85, isLamp), 0.58, isHead);
  return radiance * phase * scale * night.on;
}

@compute @workgroup_size(4, 4, 4)
fn inject(@builtin(global_invocation_id) gid: vec3u) {
  let W = u32(U.dims.x); let H = u32(U.dims.y); let D = u32(U.dims.z);
  if (gid.x >= W || gid.y >= H || gid.z >= D) { return; }

  let nearP = U.camPos.w;
  let farP = U.camRight.w;
  let ratio = farP / max(0.01, nearP);

  // Per-froxel blue-like spatial hash combined with golden-ratio temporal jitter for smooth reprojected shafts
  let cellHash = fract(sin(dot(vec3f(gid), vec3f(12.9898, 78.233, 37.719))) * 43758.5453);
  let jz = fract(cellHash + U.prevCamFwd.w);
  let tSlice = (f32(gid.z) + mix(0.5, jz, select(0.0, 0.85, U.prevCamPos.w < 0.99))) / f32(D);
  let linearZ = nearP * pow(ratio, tSlice);

  let u = (f32(gid.x) + 0.5) / f32(W);
  let v = (f32(gid.y) + 0.5) / f32(H);
  let ndcX = u * 2.0 - 1.0;
  let ndcY = 1.0 - v * 2.0;

  let viewOffset = U.camRight.xyz * (ndcX * U.camUp.w * linearZ) + U.camUp.xyz * (ndcY * U.camFwd.w * linearZ);
  let rayVec = U.camFwd.xyz * linearZ + viewOffset;
  let rayLen = max(length(rayVec), 0.01);
  let viewDir = rayVec / rayLen;
  let worldP = U.camPos.xyz + rayVec;

  // 1. Air density: height-stratified mist + drifting 3D billowing fog banks
  let hAbove = max(0.0, worldP.y - U.fogP.y);
  var density = U.ambCol.w * exp(-hAbove * U.fogP.x);
  if (U.fogP.z > 1e-5) {
    let fp = vec3f((worldP.x - U.miscP.x) * 0.018, worldP.y * 0.045, (worldP.z - U.miscP.y) * 0.018);
    let bank = noise3(fp) * 0.65 + noise3(fp * 2.3 + vec3f(7.1, 2.3, 13.7)) * 0.35;
    let lowBand = exp(-hAbove * max(U.fogP.x * 1.4, 0.025));
    density += U.fogP.z * smoothstep(0.36, 0.78, bank) * lowBand;
  }

  // Optional local volume emitters (smoke, fog pockets, glowing spells)
  var emitLight = vec3f(0.0);
  let emitN = u32(U.dims.w);
  for (var e = 0u; e < emitN; e++) {
    let ea = U.emitters[e * 2u];
    let eb = U.emitters[e * 2u + 1u];
    let dd = distance(worldP, ea.xyz) / max(ea.w, 0.1);
    if (dd < 1.0) {
      let fall = (1.0 - dd * dd);
      let wE = fall * fall;
      density += eb.w * wE;
      emitLight += eb.rgb * wE;
    }
  }

  // Keep clean, physically bounded scattering medium around headlights & streetlamps (smoke emitters thicken localAir directly!)
  let localAir = max(density * 0.85, 0.00095 + U.envP.y * 0.0018);

  // 2. Direct Sun (shadow-mapped + cloud-shaded volumetric shafts!)
  var scatter = vec3f(0.0);
  let outdoor = 1.0 - U.envP.x;
  let sunLum = U.sunCol.x + U.sunCol.y + U.sunCol.z;
  if (sunLum > 0.002 && outdoor > 0.01 && density > 1e-5) {
    let shVis = sunShadowAt(worldP, linearZ);
    let clVis = pkCloudShade(worldP, U.sunDir.xyz, U.cloud0, U.cloud1);
    let cosSun = dot(viewDir, U.sunDir.xyz);
    // Crisp shadow-carved directional Mie lobe + soft side-scatter so diagonal canyon shafts pop cleanly without feeling harsh
    let sunPhase = mix(0.060, hgPhase(cosSun, U.sunCol.w), 0.84);
    let shaftBoost = mix(1.0, 1.32, shVis);
    scatter += U.sunCol.rgb * (shVis * clVis * sunPhase * outdoor * 1.06 * shaftBoost) * density;
  }

  // 3. Ambient Sky / Horizon fill in the air (suppressed at clear night so dark skyline blacks stay deep and crisp while lamps light the air!)
  let nightAmbKeep = 1.0 - U.envP.w * (1.0 - sat(U.fogP.z * 60.0 + U.envP.y * 0.6)) * 0.78;
  scatter += U.ambCol.rgb * (0.062 * outdoor * nightAmbKeep + 0.020 * U.envP.x) * density;

  // 4. All live lamps, headlights & tail lamps (NightRadianceLight)
  if (night.on > 0.005 && u32(night.count) > 0u) {
    var lampSum = vec3f(0.0);
    let nSrc = u32(night.count);
    for (var i = 0u; i < nSrc; i++) {
      lampSum += nightVolumetric(i, worldP, viewDir, min(0.84, U.sunCol.w + 0.05));
    }
    // Add soft bounced street glow into low urban air at night (n = -Y captures upward street bounce)
    let bnc = nightBounce(worldP, vec3f(0.0, -1.0, 0.0));
    var lampScat = (lampSum * U.miscP.z + bnc * 0.045) * localAir;
    // Keep volumetric headlight beams silky & translucent even in pouring rain (never blind the driver!)
    let lLum = dot(lampScat, vec3f(0.2126, 0.7152, 0.0722));
    if (lLum > 0.016) {
      lampScat *= (0.016 + (lLum - 0.016) / (1.0 + (lLum - 0.016) * 28.0)) / lLum;
    }
    scatter += lampScat;
  }

  scatter += emitLight;

  // Soft-knee compress extreme near-sun hot spots so golden shafts stay rich, balanced, and translucent
  let scLum = dot(scatter, vec3f(0.2126, 0.7152, 0.0722));
  if (scLum > 0.036) {
    scatter *= (0.036 + (scLum - 0.036) / (1.0 + (scLum - 0.036) * 9.5)) / scLum;
  }
  var cur = vec4f(min(scatter * U.csmP.z, vec3f(24.0)), clamp(density * U.csmP.z, 0.0, 0.35));

  // 5. Temporal reprojection against previous frame's scatter volume (kills shadow-edge & beam flicker!)
  let alpha = U.prevCamPos.w;
  if (alpha < 0.99) {
    // Reproject un-jittered center of this froxel so stationary world fog locks with zero crawl
    let centerT = (f32(gid.z) + 0.5) / f32(D);
    let centerZ = nearP * pow(ratio, centerT);
    let centerP = U.camPos.xyz + (U.camFwd.xyz + U.camRight.xyz * (ndcX * U.camUp.w) + U.camUp.xyz * (ndcY * U.camFwd.w)) * centerZ;
    let prevClip = U.prevViewProj * vec4f(centerP, 1.0);
    if (prevClip.w > 0.01) {
      let prevNdc = prevClip.xy / prevClip.w;
      let pu = prevNdc.x * 0.5 + 0.5;
      let pv = 0.5 - prevNdc.y * 0.5;
      let prevZ = dot(centerP - U.prevCamPos.xyz, U.prevCamFwd.xyz);
      if (pu > 0.005 && pu < 0.995 && pv > 0.005 && pv < 0.995 && prevZ > nearP && prevZ < farP) {
        let pt = log(prevZ / nearP) / log(ratio);
        let hist = textureSampleLevel(prevScatter, prevSamp, vec3f(pu, pv, pt), 0.0);
        cur = mix(hist, cur, alpha);
      }
    }
  }

  textureStore(outScatter, vec3i(gid), cur);
}
`;

export const AIR_ACCUMULATE_WGSL = /* wgsl */ `
struct AccumUniforms {
  dims: vec4f,      // W, H, D, pad
  planes: vec4f,    // near, far, pad, pad
};
@group(0) @binding(0) var<uniform> A: AccumUniforms;
@group(0) @binding(1) var scatterIn: texture_3d<f32>;
@group(0) @binding(2) var accumOut: texture_storage_3d<rgba16float, write>;

@compute @workgroup_size(8, 8, 1)
fn accumulate(@builtin(global_invocation_id) gid: vec3u) {
  let W = u32(A.dims.x); let H = u32(A.dims.y); let D = u32(A.dims.z);
  if (gid.x >= W || gid.y >= H) { return; }
  let nearP = A.planes.x;
  let farP = A.planes.y;
  let ratio = farP / max(0.01, nearP);

  var accumLight = vec3f(0.0);
  var transmittance = 1.0;

  for (var z = 0u; z < D; z++) {
    let t0 = f32(z) / f32(D);
    let t1 = f32(z + 1u) / f32(D);
    let d0 = nearP * pow(ratio, t0);
    let d1 = nearP * pow(ratio, t1);
    let thickness = max(0.01, d1 - d0);

    let s = textureLoad(scatterIn, vec3i(i32(gid.x), i32(gid.y), i32(z)), 0);
    let sigmaT = max(0.0, s.a);
    let sliceTrans = exp(-sigmaT * thickness);
    // Exact energy-conserving analytical integration across slice thickness (Hillaire 2015 eq. 5)
    let intFactor = select(thickness, (1.0 - sliceTrans) / sigmaT, sigmaT > 1e-4);
    accumLight += transmittance * s.rgb * intFactor;
    transmittance *= sliceTrans;
    textureStore(accumOut, vec3i(i32(gid.x), i32(gid.y), i32(z)), vec4f(accumLight, transmittance));
  }
}
`;

export class AirVolume {
  /** Off switch (per docs/PLAYKIT_LIGHT_AND_CAMERA.md): false skips compute (0 ms) and composite cleanly. */
  enabled = true;
  readonly config: AirVolumeConfig;
  /** Three.js Storage3DTexture (`rgba16float`) written by compute and sampled via `texture3D(...)` anywhere. */
  readonly accumTexture: THREE.Storage3DTexture;
  readonly stats = { dispatches: 0, width: 0, height: 0, depth: 0, active: false };

  private readonly renderer: THREE.WebGPURenderer;
  private readonly device: GPUDevice;
  private readonly reversed: boolean;

  private readonly uniformData = new Float32Array(UNIFORM_FLOATS);
  private readonly uniformBuf: GPUBuffer;
  private readonly accumUniformData = new Float32Array(8);
  private readonly accumUniformBuf: GPUBuffer;
  private readonly scatterTex: [GPUTexture, GPUTexture];
  private readonly scatterView: [GPUTextureView, GPUTextureView];
  private accumGpuTex: GPUTexture | null = null;
  private accumGpuView: GPUTextureView | null = null;

  private readonly linearSamp: GPUSampler;
  private readonly shadowSamp: GPUSampler;
  private readonly dummyShadow: GPUTexture;
  private readonly dummyShadowView: GPUTextureView;
  private readonly dummyNightBuf: GPUBuffer;

  private readonly injectPipe: GPUComputePipeline;
  private readonly accumPipe: GPUComputePipeline;
  private readonly injectLayout: GPUBindGroupLayout;
  private readonly accumLayout: GPUBindGroupLayout;

  private ping = 0;
  private frameIdx = 0;
  private havePrev = false;
  private readonly prevViewProj = new THREE.Matrix4();
  private readonly curViewProj = new THREE.Matrix4();
  private readonly prevCamPos = new THREE.Vector3();
  private readonly prevCamFwd = new THREE.Vector3();
  private readonly curCamPos = new THREE.Vector3();
  private readonly curCamRight = new THREE.Vector3();
  private readonly curCamUp = new THREE.Vector3();
  private readonly curCamFwd = new THREE.Vector3();
  private readonly cloudPack = new Float32Array(8);

  // Cached bind groups per ping slot (zero per-frame allocations once shadow maps & night buffer settle)
  private injectGroups: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];
  private shadowView0: GPUTextureView | null = null;
  private shadowView1: GPUTextureView | null = null;
  private accumGroup: [GPUBindGroup | null, GPUBindGroup | null] = [null, null];

  // Shared TSL composite uniforms (uOn starts at 0 until the first compute dispatch populates accumTexture)
  private readonly uOn = uniform(0);
  private readonly uNear = uniform(0.6);
  private readonly uFar = uniform(185);
  private readonly uInvLogRatio = uniform(1 / Math.log(185 / 0.6));
  private readonly uSkyFade = uniform(0.42);

  constructor(renderer: THREE.WebGPURenderer, tier: AirVolumeTier = 'high') {
    this.renderer = renderer;
    const backend = (renderer as unknown as AnyObj).backend as AnyObj;
    if (!backend?.isWebGPUBackend || !backend.device) {
      throw new Error('AirVolume requires an initialised WebGPURenderer');
    }
    this.device = backend.device as GPUDevice;
    this.reversed = !!(renderer as unknown as AnyObj).reversedDepthBuffer;
    this.config = { ...AIR_VOLUME_TIERS[tier] };
    this.stats.width = this.config.width;
    this.stats.height = this.config.height;
    this.stats.depth = this.config.depth;

    const { width, height, depth, near, far } = this.config;
    this.uNear.value = near;
    this.uFar.value = far;
    this.uInvLogRatio.value = 1 / Math.log(far / Math.max(0.01, near));

    // Output accumulated 3D texture owned by Three.js so `texture3D(this.accumTexture, uvw)` works natively in TSL
    const accum = new THREE.Storage3DTexture(width, height, depth);
    accum.name = 'playkit-air-volume-accum';
    accum.type = THREE.HalfFloatType;
    accum.format = THREE.RGBAFormat;
    accum.minFilter = THREE.LinearFilter;
    accum.magFilter = THREE.LinearFilter;
    accum.wrapS = THREE.ClampToEdgeWrapping;
    accum.wrapT = THREE.ClampToEdgeWrapping;
    accum.wrapR = THREE.ClampToEdgeWrapping;
    accum.generateMipmaps = false;
    this.accumTexture = accum;

    const d = this.device;
    const texDesc: GPUTextureDescriptor = {
      label: 'playkit-air-scatter',
      size: { width, height, depthOrArrayLayers: depth },
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    };
    const s0 = d.createTexture(texDesc);
    const s1 = d.createTexture(texDesc);
    this.scatterTex = [s0, s1];
    this.scatterView = [s0.createView({ dimension: '3d' }), s1.createView({ dimension: '3d' })];

    this.uniformBuf = d.createBuffer({
      label: 'playkit-air-uniforms',
      size: UNIFORM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.accumUniformBuf = d.createBuffer({
      label: 'playkit-air-accum-uniforms',
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.accumUniformData.set([width, height, depth, 0, near, far, 0, 0]);
    d.queue.writeBuffer(this.accumUniformBuf, 0, this.accumUniformData);

    this.linearSamp = d.createSampler({ minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
    this.shadowSamp = d.createSampler({ compare: this.reversed ? 'greater-equal' : 'less-equal', magFilter: 'linear', minFilter: 'linear' });

    this.dummyShadow = d.createTexture({
      label: 'playkit-air-no-shadow',
      size: [1, 1],
      format: 'depth32float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.dummyShadowView = this.dummyShadow.createView();
    this.dummyNightBuf = d.createBuffer({
      label: 'playkit-air-no-night',
      size: NIGHT_BUFFER_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

    const injectMod = d.createShaderModule({ label: 'playkit-air-inject', code: AIR_INJECT_WGSL });
    const accumMod = d.createShaderModule({ label: 'playkit-air-accum', code: AIR_ACCUMULATE_WGSL });
    this.injectPipe = d.createComputePipeline({ label: 'playkit-air-inject-pipe', layout: 'auto', compute: { module: injectMod, entryPoint: 'inject' } });
    this.accumPipe = d.createComputePipeline({ label: 'playkit-air-accum-pipe', layout: 'auto', compute: { module: accumMod, entryPoint: 'accumulate' } });
    this.injectLayout = this.injectPipe.getBindGroupLayout(0);
    this.accumLayout = this.accumPipe.getBindGroupLayout(0);
  }

  /** Lazily obtain the Three.js-allocated GPUTexture backing `accumTexture`. */
  private ensureAccumGpu(): GPUTextureView | null {
    if (this.accumGpuView) return this.accumGpuView;
    const backend = (this.renderer as unknown as AnyObj).backend as AnyObj;
    let tex = backend.get(this.accumTexture)?.texture as GPUTexture | undefined;
    if (!tex) {
      this.renderer.initTexture(this.accumTexture);
      tex = backend.get(this.accumTexture)?.texture as GPUTexture | undefined;
    }
    if (!tex) return null;
    this.accumGpuTex = tex;
    this.accumGpuView = tex.createView({ dimension: '3d' });
    this.accumGroup = [null, null];
    return this.accumGpuView;
  }

  /** Reset temporal history cleanly (on teleports / replay cuts / re-enable). */
  cut(): void {
    this.havePrev = false;
  }

  /** Step 6 GPU hook: expose accumulated 3D air volume texture view & linear sampler so GPU particles read the ONE air volume directly. */
  getAccumView(): GPUTextureView | null {
    return this.enabled && this.stats.active ? this.accumGpuView : null;
  }

  getSampler(): GPUSampler {
    return this.linearSamp;
  }

  getBounds(): { near: number; far: number; active: boolean } {
    return { near: this.config.near, far: this.config.far, active: this.enabled && this.stats.active };
  }

  /** Run the two GPU froxel compute passes (1 command encoder, 1 queue.submit) for the current frame. */
  update(p: AirVolumeUpdateParams): void {
    const strength = p.strength ?? 1;
    if (!this.enabled || strength <= 0.001) {
      this.uOn.value = 0;
      this.stats.active = false;
      this.havePrev = false;
      return;
    }
    const accumView = this.ensureAccumGpu();
    if (!accumView) {
      this.uOn.value = 0;
      this.stats.active = false;
      return;
    }

    this.uOn.value = 1;
    this.stats.active = true;
    const { width, height, depth, near, far } = this.config;
    const cam = p.camera;
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements;
    this.curCamPos.set(e[12], e[13], e[14]);
    this.curCamRight.set(e[0], e[1], e[2]).normalize();
    this.curCamUp.set(e[4], e[5], e[6]).normalize();
    this.curCamFwd.set(-e[8], -e[9], -e[10]).normalize();

    // Unjittered projection for stable froxel reprojection (matches pjworld/threeHost.ts)
    const proj = cam.projectionMatrix.elements;
    const tanHalfFovY = 1 / Math.max(0.05, proj[5]);
    const tanHalfFovX = 1 / Math.max(0.05, proj[0]);
    this.curViewProj.copy(cam.projectionMatrix);
    this.curViewProj.elements[8] = 0;
    this.curViewProj.elements[9] = 0;
    this.curViewProj.multiply(cam.matrixWorldInverse);

    const movedFar = !this.havePrev || !!p.cut
      || this.curCamPos.distanceToSquared(this.prevCamPos) > 16 * 16
      || this.curCamFwd.dot(this.prevCamFwd) < 0.80;
    const historyAlpha = movedFar ? 1.0 : 0.22;
    const jitterZ = ((this.frameIdx++) * 0.61803398875) % 1;

    // Inspect sun shadow maps (CSM cascade 0+1 or single directional shadow map)
    const backend = (this.renderer as unknown as AnyObj).backend as AnyObj;
    const sh = p.sun.shadow as unknown as AnyObj;
    const shadowOn = p.sun.castShadow && this.renderer.shadowMap.enabled;
    const depthTexOf = (s: AnyObj | undefined): GPUTexture | undefined =>
      shadowOn && s?.map?.depthTexture ? (backend.get(s.map.depthTexture)?.texture as GPUTexture | undefined) : undefined;
    const csm = sh?.shadowNode as AnyObj | undefined;
    const c0 = csm?.lights?.[0]?.shadow as AnyObj | undefined;
    const c1 = csm?.lights?.[1]?.shadow as AnyObj | undefined;
    const m0 = depthTexOf(c0);
    const m1 = depthTexOf(c1);
    const singleMap = depthTexOf(sh);
    const hasCsm2 = Boolean(m0 && m1 && csm?.camera && csm?._cascades?.length >= 2);
    const shadowMode = hasCsm2 ? 2 : singleMap ? 1 : 0;
    const sTex0 = hasCsm2 ? m0! : (singleMap ?? this.dummyShadow);
    const sTex1 = hasCsm2 ? m1! : this.dummyShadow;
    const side = this.reversed ? -1 : 1;

    const u = this.uniformData;
    u.set(movedFar ? this.curViewProj.elements : this.prevViewProj.elements, 0);
    if (shadowMode === 2) {
      u.set(c0!.matrix.elements, 16);
      u.set(c1!.matrix.elements, 32);
    } else if (shadowMode === 1) {
      u.set(sh.matrix.elements, 16);
    }

    u[48] = this.curCamPos.x; u[49] = this.curCamPos.y; u[50] = this.curCamPos.z; u[51] = near;
    u[52] = this.curCamRight.x; u[53] = this.curCamRight.y; u[54] = this.curCamRight.z; u[55] = far;
    u[56] = this.curCamUp.x; u[57] = this.curCamUp.y; u[58] = this.curCamUp.z; u[59] = tanHalfFovX;
    u[60] = this.curCamFwd.x; u[61] = this.curCamFwd.y; u[62] = this.curCamFwd.z; u[63] = tanHalfFovY;
    u[64] = this.prevCamPos.x; u[65] = this.prevCamPos.y; u[66] = this.prevCamPos.z; u[67] = historyAlpha;
    u[68] = this.prevCamFwd.x; u[69] = this.prevCamFwd.y; u[70] = this.prevCamFwd.z; u[71] = jitterZ;

    const emitters = p.emitters;
    const emitN = emitters ? Math.min(MAX_AIR_EMITTERS, emitters.length) : 0;
    u[72] = width; u[73] = height; u[74] = depth; u[75] = emitN;

    u[76] = p.sunDir.x; u[77] = p.sunDir.y; u[78] = p.sunDir.z; u[79] = shadowMode;
    u[80] = p.sunColor.r * p.sunIntensity; u[81] = p.sunColor.g * p.sunIntensity; u[82] = p.sunColor.b * p.sunIntensity; u[83] = Math.max(0.15, Math.min(0.88, p.anisotropyG ?? 0.76));
    u[84] = p.ambientColor.r * p.ambientIntensity; u[85] = p.ambientColor.g * p.ambientIntensity; u[86] = p.ambientColor.b * p.ambientIntensity; u[87] = Math.max(0, p.baseDensity);
    const bias0 = (hasCsm2 ? (c0!.bias ?? 0) : (sh?.bias ?? 0)) * side;
    const bias1 = (hasCsm2 ? (c1!.bias ?? 0) : 0) * side;
    u[88] = Math.max(1e-4, p.heightFalloff); u[89] = p.baseY ?? 0; u[90] = Math.max(0, p.fogBankDensity ?? 0); u[91] = bias0;
    const rainMist = Math.max(0, Math.min(1, p.rainMist ?? 0));
    const nightAmt = Math.max(0, Math.min(1, p.nightAmount ?? 0));
    const fogAmt = Math.max(0, Math.min(1, ((p.baseDensity - 0.0004) / 0.012) + (p.fogBankDensity ?? 0) * 35));
    this.uSkyFade.value = 0.28 + 0.64 * Math.max(fogAmt, rainMist * 0.55);
    const lampBoost = 0.85 + nightAmt * 0.55 + rainMist * 0.65;
    u[92] = p.windX ?? 0; u[93] = p.windZ ?? 0; u[94] = lampBoost; u[95] = bias1;

    if (p.cloudShade && p.cloudShade.depth > 0) {
      packCloudShade(p.cloudShade, this.cloudPack, 0);
      u.set(this.cloudPack, 96);
    } else {
      u[99] = 0; // cloud0.w = 0 -> no cloud shade cost
    }

    u[104] = Math.max(0, Math.min(1, p.tunnel ?? 0));
    u[105] = rainMist;
    u[106] = this.reversed ? 1 : 0;
    u[107] = nightAmt;
    // Near CSM cascade split in world metres
    const csmDepth = hasCsm2 ? Math.min(csm!.maxFar ?? 300, csm!.camera.far ?? 300) : 70;
    const splitNear = hasCsm2 ? (csm!._cascades[0].y ?? 0.28) * csmDepth : 70;
    u[108] = splitNear; u[109] = csmDepth; u[110] = strength; u[111] = 0;

    for (let i = 0; i < emitN; i++) {
      const em = emitters![i];
      const o = 112 + i * 8;
      u[o] = em.x; u[o + 1] = em.y; u[o + 2] = em.z; u[o + 3] = em.radius;
      u[o + 4] = em.r; u[o + 5] = em.g; u[o + 6] = em.b; u[o + 7] = em.density;
    }

    const d = this.device;
    d.queue.writeBuffer(this.uniformBuf, 0, u);

    const nightBuf = p.nightLight ? p.nightLight.gpuBuffer(d) : this.dummyNightBuf;
    const readIdx = this.ping;
    const writeIdx = 1 - this.ping;

    // Invalidate both ping bind-group slots only if shadow texture or night buffer pointer actually changed
    if (this.lastShadow0 !== sTex0 || this.lastShadow1 !== sTex1 || this.lastNight !== nightBuf) {
      this.lastShadow0 = sTex0;
      this.lastShadow1 = sTex1;
      this.lastNight = nightBuf;
      this.shadowView0 = sTex0 === this.dummyShadow ? this.dummyShadowView : sTex0.createView();
      this.shadowView1 = sTex1 === this.dummyShadow ? this.dummyShadowView : sTex1.createView();
      this.injectGroups = [null, null];
    }
    let iGroup = this.injectGroups[writeIdx];
    if (!iGroup) {
      iGroup = d.createBindGroup({
        layout: this.injectLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuf } },
          { binding: 1, resource: this.scatterView[readIdx] },
          { binding: 2, resource: this.linearSamp },
          { binding: 3, resource: this.scatterView[writeIdx] },
          { binding: 4, resource: this.shadowView0! },
          { binding: 5, resource: this.shadowView1! },
          { binding: 6, resource: this.shadowSamp },
          { binding: 7, resource: { buffer: nightBuf } },
        ],
      });
      this.injectGroups[writeIdx] = iGroup;
    }
    let aGroup = this.accumGroup[writeIdx];
    if (!aGroup) {
      aGroup = d.createBindGroup({
        layout: this.accumLayout,
        entries: [
          { binding: 0, resource: { buffer: this.accumUniformBuf } },
          { binding: 1, resource: this.scatterView[writeIdx] },
          { binding: 2, resource: accumView },
        ],
      });
      this.accumGroup[writeIdx] = aGroup;
    }

    // One encoder + one submit for BOTH froxel inject and front-to-back Beer-Lambert accumulate!
    const enc = d.createCommandEncoder({ label: 'playkit-air-volume' });
    const cp = enc.beginComputePass({ label: 'playkit-air-pass' });
    cp.setPipeline(this.injectPipe);
    cp.setBindGroup(0, iGroup);
    cp.dispatchWorkgroups(Math.ceil(width / 4), Math.ceil(height / 4), Math.ceil(depth / 4));

    cp.setPipeline(this.accumPipe);
    cp.setBindGroup(0, aGroup);
    cp.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8), 1);
    cp.end();
    d.queue.submit([enc.finish()]);

    this.ping = writeIdx;
    this.prevViewProj.copy(this.curViewProj);
    this.prevCamPos.copy(this.curCamPos);
    this.prevCamFwd.copy(this.curCamFwd);
    this.havePrev = true;
    this.stats.dispatches++;
  }

  private lastShadow0: GPUTexture | null = null;
  private lastShadow1: GPUTexture | null = null;
  private lastNight: GPUBuffer | null = null;

  /**
   * Composite the accumulated 3D air volume over `color` inside `unifiedPost.ts` in 1 trilinear 3D tap!
   * Zero extra render passes; sky pixels softly sample the far slice so sun shafts & fog banks reach across silhouettes.
   */
  apply(color: AnyObj, depthTex: AnyObj, camera: THREE.Camera): AnyObj {
    const uProjInv = uniform(new THREE.Matrix4()).onRenderUpdate(() => camera.projectionMatrixInverse);
    const volTexNode = texture3D(this.accumTexture);
    const uOn = this.uOn, uNear = this.uNear, uFar = this.uFar, uInvLog = this.uInvLogRatio, uSkyFade = this.uSkyFade;

    const isRev = this.reversed;
    return Fn(() => {
      const out = color.toVar();
      If(uOn.greaterThan(0.5), () => {
        const st = uv();
        const d = depthTex.sample(st).r;
        const isSky = isRev ? d.lessThanEqual(0.0000001) : d.greaterThanEqual(0.9999999);
        const vp = getViewPosition(st, d, uProjInv);
        const linearZ = isSky.select(uFar, max(float(0.0), vp.z.negate()));
        const sliceT = clamp(log(max(linearZ, uNear).div(uNear)).mul(uInvLog), 0.0, 1.0);
        const vol = volTexNode.sample(vec3(st.x, st.y, sliceT));
        // Fade cleanly inside `near` (cockpit dash) and keep distant clear sky gently modulated so shafts cross silhouettes without washing sky blue
        const nearW = smoothstep(float(0.0), uNear, linearZ);
        const w = isSky.select(uSkyFade, nearW);
        const trans = mix(float(1.0), vol.a, w);
        const scatter = vol.rgb.mul(w);
        out.assign(out.mul(trans).add(scatter));
      });
      return out;
    })();
  }

  /**
   * Shared TSL helper: sample accumulated air volume `(inScatter.rgb, transmittance)` at any 3D world point!
   * Used by transparent glass, rain, smoke, and Step 6 volumetric particles so everything reads the ONE air volume.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sampleAtWorld(worldPos: any, camera: THREE.Camera): any {
    const tmpVP = new THREE.Matrix4();
    const tmpPos = new THREE.Vector3();
    const tmpFwd = new THREE.Vector3();
    const uVP = uniform(new THREE.Matrix4()).onRenderUpdate(() =>
      tmpVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const uCamPos = uniform(new THREE.Vector3()).onRenderUpdate(() => camera.getWorldPosition(tmpPos));
    const uCamFwd = uniform(new THREE.Vector3()).onRenderUpdate(() => camera.getWorldDirection(tmpFwd));
    const volTexNode = texture3D(this.accumTexture);
    const uOn = this.uOn, uNear = this.uNear, uInvLog = this.uInvLogRatio;

    return Fn(() => {
      const clip = uVP.mul(vec4(worldPos, 1.0));
      const ndc = clip.xy.div(max(clip.w, float(1e-4)));
      const u = clamp(ndc.x.mul(0.5).add(0.5), 0.0, 1.0);
      const v = clamp(float(0.5).sub(ndc.y.mul(0.5)), 0.0, 1.0);
      const linZ = max(float(0.0), worldPos.sub(uCamPos).dot(uCamFwd));
      const sliceT = clamp(log(max(linZ, uNear).div(uNear)).mul(uInvLog), 0.0, 1.0);
      const vol = volTexNode.sample(vec3(u, v, sliceT));
      return mix(vec4(0.0, 0.0, 0.0, 1.0), vol, uOn.mul(smoothstep(float(0.0), uNear, linZ)));
    })();
  }

  dispose(): void {
    this.scatterTex[0].destroy();
    this.scatterTex[1].destroy();
    this.uniformBuf.destroy();
    this.accumUniformBuf.destroy();
    this.dummyShadow.destroy();
    this.dummyNightBuf.destroy();
    this.accumTexture.dispose();
    this.accumGpuTex = null;
    this.accumGpuView = null;
    this.shadowView0 = null;
    this.shadowView1 = null;
    this.injectGroups = [null, null];
    this.accumGroup = [null, null];
  }
}

export { FROXEL_TIER_CONFIGS, type FroxelGridConfig };

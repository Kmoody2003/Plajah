// playkit/render/gpuParticles.ts
//
// Playkit Step 6 — Unified GPU Particle System (docs/PLAYKIT_LIGHT_AND_CAMERA.md).
//
// ONE GPU-simulated, world-lit particle system shared across all Playkit games (racing tyre smoke,
// wet road spray, gravel dust, crash sparks, exhaust backfire flames, campfire/torch smoke,
// and fantasy magic spells/embers):
//   - GPU Compute Simulation (`PARTICLE_SIM_WGSL`): moves all particles in parallel on the GPU
//     (gravity/buoyancy, quadratic/linear wind drag, turbulent plume curl, ground floor bounce,
//     spin, life decay, size expansion, frustum & overdraw culling, indirect draw compaction).
//     Zero JS per-particle update loops!
//   - Full World Radiance Lighting: every live particle samples live Direct Sun × Step 1 CloudShade
//     with Henyey-Greenstein Mie forward scatter (silver-lined backlit plumes), Step 2 PhysicalSky
//     ambient fill, ALL live Step 5 NightRadianceLight sources (sodium/LED streetlamps, ECE R112
//     asymmetric headlights, red brake/tail lamps, car occluders & street bounce), active glowing
//     fire/spark/spell clusters, AND Step 3 AirVolume 3D transmittance + in-scatter!
//   - Two-Way AirVolume Coupling: smoke & dust plumes automatically thicken `AirVolume` (so sun
//     shafts, headlights & streetlamps cut volumetric beams through smoke!), while glowing sparks,
//     flames, and magic spells emit real colored light into `AirVolume` and onto nearby smoke.
//   - Zero Dark-Rectangle Blending: ONE indirect draw call using Premultiplied Alpha
//     (`One, OneMinusSrcAlpha`), seamlessly uniting opaque/translucent scattering plumes with
//     pure HDR emissive sparks, fire, and magic in the same buffer without dark halo edges.
//   - Device-Scaled Tiers (`low` mobile 2048 -> `medium` iGPU 4096 -> `high` 8192 -> `ultra` 16384)
//     and instant off-switch (`enabled = false` or `?gpuparticles=0`).
//
// Pure Playkit platform module — zero game-specific imports or names.

import * as THREE from 'three/webgpu';
import {
  Fn,
  abs,
  attribute,
  cameraViewMatrix,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  length,
  max,
  mix,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { CLOUD_NOISE_WGSL, CLOUD_SHADE_WGSL, packCloudShade, type CloudShadeState } from './cloudShade';
import { NIGHT_BUFFER_FLOATS, WGSL_NIGHT } from '../world/radiance/nightField';
import type { NightRadianceLight } from './nightRadiance';
import { MAX_AIR_EMITTERS, type AirEmitter, type AirVolume } from './airVolume';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

export type GpuParticleTier = 'low' | 'medium' | 'high' | 'ultra';

/** Particle optical & behavioral kind (packed into one unified GPU pool & single draw call). */
export const enum ParticleKind {
  /** Billowing tyre smoke, exhaust, steam, fire smoke — scatters sun/lamp/tail light & thickens air. */
  Smoke = 0,
  /** Gravel/dirt/sand impact & tyre dust — earthy dense scattering & thickens air. */
  Dust = 1,
  /** Water droplets (velocity-stretched with specular glint) & fine vapour mist wake. */
  Spray = 2,
  /** Metal scrape/crash sparks & hot embers — blackbody cooling HDR streaks that light the air. */
  Spark = 3,
  /** Emissive fire, exhaust flame, plasma, or magic spell bursts — glows any RGB & lights smoke + air. */
  Glow = 4,
}

export interface GpuParticleTierConfig {
  readonly capacity: number;
  readonly spawnRateScale: number;
  readonly maxDrawDist: number;
}

/** Device-scaled pool capacities (browser, desktop, Android/iOS mobile TBDR, and VR headsets). */
export const GPU_PARTICLE_TIERS: Record<GpuParticleTier, GpuParticleTierConfig> = {
  low: { capacity: 2048, spawnRateScale: 0.45, maxDrawDist: 110 },
  medium: { capacity: 4096, spawnRateScale: 0.72, maxDrawDist: 155 },
  high: { capacity: 8192, spawnRateScale: 1.0, maxDrawDist: 210 },
  ultra: { capacity: 16384, spawnRateScale: 1.35, maxDrawDist: 260 },
};

export interface GpuParticleSpawn {
  kind: ParticleKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Initial billboard radius in metres. */
  size: number;
  /** Fractional size growth over lifetime (`size * (1 + progress * sizeGrow)`). */
  sizeGrow?: number;
  /** Peak opacity (0..1 for smoke/dust/spray; intensity weight for sparks/glow). */
  alpha: number;
  /** Lifetime in seconds. */
  life: number;
  /** Gravity in m/s² (positive falls, negative rises buoyantly like hot smoke/fire). */
  gravity?: number;
  /** Air drag coefficient (1/s). */
  drag?: number;
  /** Local ground floor Y in metres (for dust glide or spark bounce). */
  floorY?: number;
  /** Floor bounce restitution (0 = glide/stop, 0.35 = bouncing spark). */
  bounce?: number;
  /** Initial rotation angle (rad). */
  rot?: number;
  /** Angular spin speed (rad/s). */
  rotV?: number;
  /** Linear albedo (smoke/dust/spray) or linear HDR base color (spark/glow). */
  r: number;
  g: number;
  b: number;
  /** Self-luminous HDR intensity (> 0 for sparks, flames, magic; 0 for lit smoke/dust/spray). */
  emissive?: number;
  /** Velocity streak multiplier (0 = spherical puff, > 0 = velocity-stretched droplet/spark). */
  stretch?: number;
  /** Per-particle turbulence/seed value (0..1). */
  seed?: number;
}

export interface GpuParticleUpdateParams {
  dt: number;
  camera: THREE.PerspectiveCamera;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  ambientColor: THREE.Color;
  ambientIntensity: number;
  windX?: number;
  windZ?: number;
  /** Live Step 1 moving cloud shade state. */
  cloudShade?: CloudShadeState | null;
  /** Live Step 5 NightRadianceLight (all streetlamps, ECE headlights, red tail lamps & bounce). */
  nightLight?: NightRadianceLight | null;
  /** Live Step 3 shared 3D AirVolume (particles sample exact fog transmittance + in-scatter). */
  airVolume?: AirVolume | null;
  /** Optional chase-camera focal target (e.g. player vehicle) for subtle smoke sightline clearing. */
  focusPos?: THREE.Vector3 | null;
  /** Shutter motion blur scale from Step 7 Camera Engine (`shutterAngle / 180`, default 1.0). */
  shutterScale?: number;
  /** 0..1 night darkness blend (softens ambient & boosts lamp scattering cleanly). */
  nightAmount?: number;
}

export interface GpuParticleStats {
  enabled: boolean;
  tier: GpuParticleTier;
  capacity: number;
  spawnsThisFrame: number;
  totalSpawned: number;
  activeAirEmitters: number;
  activeSmokeClusters: number;
  activeGlowClusters: number;
  dispatches: number;
}

/** Max newly spawned particles uploaded per frame (24 floats * 512 = 48 KB transient slice). */
export const MAX_SPAWNS_PER_FRAME = 512;
/** Floats per persistent GPU particle (`6 * vec4f = 24 floats = 96 bytes`, std430 aligned). */
export const PARTICLE_FLOATS = 24;
/** Max glowing particle clusters (sparks/fire/magic) illuminating nearby smoke/dust particles on GPU. */
export const MAX_GLOW_CLUSTERS = 8;

// SimUniforms layout (std140 16-byte aligned = 72 floats = 288 bytes):
//   0..15:  viewProj (mat4x4f)
//  16..19:  camPos (xyz), dt (w)
//  20..23:  camFwd (xyz), time (w)
//  24..27:  camVel (xyz), shutterScale (w)
//  28..31:  wind (x, z), capacity (f32 z), spawnCount (f32 w)
//  32..35:  sunDir (xyz), spawnHead (f32 w)
//  36..39:  sunCol (rgb), maxDrawDist (w)
//  40..43:  ambCol (rgb), nightAmount (w)
//  44..47:  cloud0 (vec4f)
//  48..51:  cloud1 (vec4f)
//  52..55:  focusPos (xyz), focusOn (w)
//  56..59:  airBounds (near, far, invLogRatio, airActive)
//  60..63:  glowCount (x), pad (yzw)
//  64..127: glowLights[8] * 2 vec4f (xyz, radius | rgb, pad) -> 64 floats
// Total = 128 floats = 512 bytes
const SIM_UNIFORM_FLOATS = 128;

/** Pure math: compute physical blackbody cooling color for a metal spark or hot ember (`lifeLeft` 1 fresh .. 0 dead). */
export function evaluateSparkCoolingRgb(lifeLeft: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, lifeLeft));
  const bright = Math.min(1, t * 1.75);
  return [
    3.6 * bright,
    (0.42 + 2.25 * t) * bright,
    (0.08 + 1.35 * t * t) * bright,
  ];
}

/** Pure math: pack particle `kind` (0..4) and rotation angle `rot` (rad) into one float for GPU handoff. */
export function packParticleKindRot(kind: number, rotRad: number): number {
  const twoPi = Math.PI * 2;
  const wrapped = ((rotRad % twoPi) + twoPi) % twoPi;
  return Math.floor(kind) * 10 + wrapped;
}

/** Pure math: unpack `kind` and `rot` from packed float. */
export function unpackParticleKindRot(packed: number): { kind: number; rot: number } {
  const kind = Math.floor(packed / 10);
  return { kind, rot: packed - kind * 10 };
}

/** Pure math: compute tier-scaled particle capacity & spawn multiplier. */
export function particleTierConfig(tier: GpuParticleTier): GpuParticleTierConfig {
  return GPU_PARTICLE_TIERS[tier];
}

// ---------- Dynamic AirEmitter & Glow Cluster Aggregator (zero heap allocations per frame!) ----------

interface DynamicCluster {
  active: boolean;
  isGlow: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  density: number;
  life: number;
  maxLife: number;
}

/**
 * Pure CPU spatial cluster aggregator (tested independently in Node + run live every frame):
 * Turns dense bursts of smoke/dust into volumetric `AirEmitter` density spheres (so sun shafts,
 * headlights, and streetlamps cast rays through smoke!) and turns sparks/flames/magic spells into
 * luminous `AirEmitter` + particle-lighting spheres!
 */
export class ParticleAirCoupler {
  private readonly clusters: DynamicCluster[];
  private readonly maxClusters: number;

  constructor(maxClusters = MAX_AIR_EMITTERS) {
    this.maxClusters = Math.max(4, Math.min(MAX_AIR_EMITTERS, maxClusters));
    this.clusters = Array.from({ length: this.maxClusters }, () => ({
      active: false,
      isGlow: false,
      x: 0, y: 0, z: 0, vx: 0, vz: 0,
      radius: 1, r: 0, g: 0, b: 0, density: 0, life: 0, maxLife: 1,
    }));
  }

  /** Register a smoke or dust plume volume so `AirVolume` thickens along its path without fogging the whole street. */
  addSmoke(x: number, y: number, z: number, radius: number, density: number, life = 1.4, vx = 0, vz = 0): void {
    const rClamp = Math.max(1.2, Math.min(5.5, radius));
    const dClamp = Math.max(0.002, Math.min(0.032, density));
    let slot: DynamicCluster | null = null;
    let oldest: DynamicCluster | null = null;
    let bestD2 = (rClamp * 1.45) * (rClamp * 1.45);
    for (let i = 0; i < this.maxClusters; i++) {
      const c = this.clusters[i];
      if (!c.active) {
        if (!slot) slot = c;
        continue;
      }
      if (!c.isGlow) {
        const dx = c.x - x, dy = c.y - y, dz = c.z - z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD2) {
          // Merge into nearby active smoke cluster smoothly (no popping!)
          c.x = c.x * 0.72 + x * 0.28;
          c.y = c.y * 0.72 + y * 0.28;
          c.z = c.z * 0.72 + z * 0.28;
          c.vx = c.vx * 0.7 + vx * 0.3;
          c.vz = c.vz * 0.7 + vz * 0.3;
          c.radius = Math.min(6.2, Math.max(c.radius, rClamp) + 0.08);
          c.density = Math.min(0.038, c.density + dClamp * 0.22);
          c.life = Math.max(c.life, life);
          c.maxLife = Math.max(c.maxLife, life);
          return;
        }
        if (!oldest || c.life < oldest.life) oldest = c;
      }
    }
    const target = slot ?? oldest ?? this.clusters[0];
    target.active = true;
    target.isGlow = false;
    target.x = x; target.y = y; target.z = z;
    target.vx = vx; target.vz = vz;
    target.radius = rClamp;
    target.r = 0; target.g = 0; target.b = 0;
    target.density = dClamp;
    target.life = life;
    target.maxLife = life;
  }

  /** Register a glowing spark burst, exhaust flame, fire, or magic spell light into `AirVolume` & nearby smoke. */
  addGlow(x: number, y: number, z: number, radius: number, r: number, g: number, b: number, life = 0.45): void {
    const rClamp = Math.max(1.5, Math.min(18, radius));
    let slot: DynamicCluster | null = null;
    let oldestGlow: DynamicCluster | null = null;
    let oldestAny: DynamicCluster | null = null;
    const mergeD2 = (rClamp * 0.85) * (rClamp * 0.85);
    for (let i = 0; i < this.maxClusters; i++) {
      const c = this.clusters[i];
      if (!c.active) {
        if (!slot) slot = c;
        continue;
      }
      if (c.isGlow) {
        const dx = c.x - x, dy = c.y - y, dz = c.z - z;
        if (dx * dx + dy * dy + dz * dz < mergeD2) {
          c.x = c.x * 0.65 + x * 0.35;
          c.y = c.y * 0.65 + y * 0.35;
          c.z = c.z * 0.65 + z * 0.35;
          c.radius = Math.max(c.radius, rClamp);
          c.r = Math.min(6, Math.max(c.r, r) + r * 0.25);
          c.g = Math.min(6, Math.max(c.g, g) + g * 0.25);
          c.b = Math.min(6, Math.max(c.b, b) + b * 0.25);
          c.life = Math.max(c.life, life);
          c.maxLife = Math.max(c.maxLife, life);
          return;
        }
        if (!oldestGlow || c.life < oldestGlow.life) oldestGlow = c;
      }
      if (!oldestAny || c.life < oldestAny.life) oldestAny = c;
    }
    const target = slot ?? oldestGlow ?? oldestAny ?? this.clusters[0];
    target.active = true;
    target.isGlow = true;
    target.x = x; target.y = y; target.z = z;
    target.vx = 0; target.vz = 0;
    target.radius = rClamp;
    target.r = r; target.g = g; target.b = b;
    target.density = 0;
    target.life = life;
    target.maxLife = life;
  }

  /** Step cluster advection & exponential fade once per frame. */
  step(dt: number, windX = 0, windZ = 0): void {
    const s = Math.max(0, Math.min(0.1, dt));
    for (let i = 0; i < this.maxClusters; i++) {
      const c = this.clusters[i];
      if (!c.active) continue;
      c.life -= s;
      if (c.life <= 0) {
        c.active = false;
        continue;
      }
      if (!c.isGlow) {
        c.vx += (windX * 0.5 - c.vx) * s * 0.6;
        c.vz += (windZ * 0.5 - c.vz) * s * 0.6;
        c.x += c.vx * s;
        c.y += 0.30 * s;
        c.z += c.vz * s;
        c.radius = Math.min(6.8, c.radius + s * 0.35);
      }
    }
  }

  /** Write active clusters into a caller-owned `AirEmitter[]` (zero allocations) and return counts. */
  fillAirEmitters(out: AirEmitter[]): { total: number; smoke: number; glow: number } {
    out.length = 0;
    let smoke = 0;
    let glow = 0;
    for (let i = 0; i < this.maxClusters; i++) {
      const c = this.clusters[i];
      if (!c.active) continue;
      const t = Math.max(0, Math.min(1, c.life / Math.max(0.05, c.maxLife)));
      const fade = t * t * (3 - 2 * t);
      if (c.isGlow) {
        glow++;
        out.push({
          x: c.x,
          y: c.y,
          z: c.z,
          radius: c.radius,
          // AirVolume scatters this directly into froxel radiance (calibrated for 3x night exposure -> vivid localized colored halos without washing out the skyline!)
          r: c.r * fade * 0.014,
          g: c.g * fade * 0.014,
          b: c.b * fade * 0.014,
          density: 0,
        });
      } else {
        smoke++;
        out.push({
          x: c.x,
          y: c.y,
          z: c.z,
          radius: c.radius,
          r: 0,
          g: 0,
          b: 0,
          density: c.density * fade,
        });
      }
    }
    return { total: out.length, smoke, glow };
  }

  /** Pack active glow clusters directly into the particle compute shader uniform buffer (for glowing fire/magic lighting smoke!). */
  packGlowLights(buf: Float32Array, offsetFloats: number): number {
    let n = 0;
    for (let i = 0; i < this.maxClusters && n < MAX_GLOW_CLUSTERS; i++) {
      const c = this.clusters[i];
      if (!c.active || !c.isGlow) continue;
      const t = Math.max(0, Math.min(1, c.life / Math.max(0.05, c.maxLife)));
      const fade = t * t * (3 - 2 * t);
      const o = offsetFloats + n * 8;
      buf[o] = c.x; buf[o + 1] = c.y; buf[o + 2] = c.z; buf[o + 3] = c.radius;
      buf[o + 4] = c.r * fade; buf[o + 5] = c.g * fade; buf[o + 6] = c.b * fade; buf[o + 7] = 0;
      n++;
    }
    return n;
  }

  clear(): void {
    for (let i = 0; i < this.maxClusters; i++) this.clusters[i].active = false;
  }
}

// ---------- WebGPU Compute Shaders (Spawn Injection + Parallel Sim & World Radiance Lighting) ----------

export const GPU_PARTICLE_WGSL = /* wgsl */ `
struct Particle {
  p0: vec4f, // x, y, z, age
  p1: vec4f, // vx, vy, vz, life
  p2: vec4f, // size0, sizeGrow, alpha0, rot
  p3: vec4f, // rotV, grav, drag, floorY
  p4: vec4f, // r, g, b, emissive
  p5: vec4f, // kind, bounce, stretch, seed
};

struct DrawArgs {
  indexCount: u32,
  instanceCount: atomic<u32>,
  firstIndex: u32,
  baseVertex: u32,
  firstInstance: u32,
};

struct SimUniforms {
  viewProj: mat4x4f,
  camPos: vec4f,     // xyz, dt
  camFwd: vec4f,     // xyz, time
  camVel: vec4f,     // xyz, shutterScale
  windP: vec4f,      // windX, windZ, capacity, spawnCount
  sunDirP: vec4f,    // sunDir.xyz, spawnHead
  sunColP: vec4f,    // sunCol.rgb, maxDrawDist
  ambColP: vec4f,    // ambCol.rgb, nightAmount
  cloud0: vec4f,
  cloud1: vec4f,
  focusP: vec4f,     // focusPos.xyz, focusOn
  airP: vec4f,       // near, far, invLogRatio, airActive
  glowP: vec4f,      // glowCount, pad, pad, pad
  glowLights: array<vec4f, ${MAX_GLOW_CLUSTERS * 2}>,
};

@group(0) @binding(0) var<uniform> U: SimUniforms;
@group(0) @binding(1) var<storage, read_write> pool: array<Particle>;
@group(0) @binding(2) var<storage, read_write> drawArgs: DrawArgs;
@group(0) @binding(3) var<storage, read_write> outGeom: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> outColor: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> outMotion: array<vec4f>;
@group(0) @binding(6) var<storage, read> night: Night;
@group(0) @binding(7) var airAccum: texture_3d<f32>;
@group(0) @binding(8) var airSamp: sampler;

const PI = 3.141592653589793;
const TWO_PI = 6.283185307179586;

fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }

${CLOUD_NOISE_WGSL}
${CLOUD_SHADE_WGSL}
${WGSL_NIGHT}

fn hgPhase(cosTheta: f32, g: f32) -> f32 {
  let g2 = g * g;
  let d = max(0.05, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / (4.0 * PI * d * sqrt(d));
}

// Omnidirectional Radiance lighting from all live streetlamps, ECE headlights & red tail lamps at world position p
fn evalParticleNightLight(p: vec3f, viewDir: vec3f) -> vec3f {
  if (night.on <= 0.005 || u32(night.count) == 0u) { return vec3f(0.0); }
  var sum = vec3f(0.0);
  let nSrc = u32(night.count);
  for (var i = 0u; i < nSrc; i++) {
    let a = night.source[i * 3u];
    let to = a.xyz - p;
    let d2 = max(dot(to, to), 0.14);
    if (d2 >= a.w * a.w) { continue; }
    let d = sqrt(d2);
    let L = to / d;
    let b = night.source[i * 3u + 1u];
    let q = d2 / (a.w * a.w);
    let w = 1.0 - q * q;
    let srcDir = night.source[i * 3u + 2u];
    let pat = nightPattern(b.w, -L, srcDir.xy, srcDir.z);
    let isHead = b.w > 1.5;
    let isTail = b.w < 0.5;
    let soft = select(select(0.45, 0.25, isTail), 10.0, isHead);
    var rad = b.xyz * pat * w * w / (d2 + soft);
    if (max(rad.x, max(rad.y, rad.z)) < 0.001) { continue; }
    // Subtle forward/back Mie scatter so headlights & red brake lamps illuminate billowing tyre smoke richly!
    let cosV = dot(viewDir, L);
    let phase = select(mix(0.55, hgPhase(cosV, 0.45) * 2.2, 0.42), mix(0.62, hgPhase(cosV, 0.62) * 1.9 + hgPhase(-cosV, 0.45), 0.55), isHead);
    let tailBoost = select(1.0, 5.5, isTail);
    sum += rad * phase * tailBoost;
  }
  // Soft-knee compress direct lamp scatter so headlight-lit smoke keeps visible billowing curls instead of clipping solid white!
  let sLum = dot(sum, vec3f(0.2126, 0.7152, 0.0722));
  if (sLum > 1.2) {
    sum *= (1.2 + (sLum - 1.2) / (1.0 + (sLum - 1.2) * 1.4)) / sLum;
  }
  // Add bounced street light from nearby illuminated road & walls
  let bnc = nightBounce(p, vec3f(0.0, 1.0, 0.0)) * 0.35 + nightBounce(p, vec3f(0.0, -1.0, 0.0)) * 0.45;
  return (sum * 0.42 + bnc * 0.32) * night.on;
}

// Local dynamic glowing particle clusters (sparks, exhaust flames, fire, magic spells lighting nearby smoke!)
fn evalParticleGlowLights(p: vec3f) -> vec3f {
  let n = u32(U.glowP.x);
  if (n == 0u) { return vec3f(0.0); }
  var sum = vec3f(0.0);
  for (var i = 0u; i < n; i++) {
    let ga = U.glowLights[i * 2u];
    let gb = U.glowLights[i * 2u + 1u];
    let d = distance(p, ga.xyz);
    if (d < ga.w) {
      let q = 1.0 - d / max(ga.w, 0.2);
      sum += gb.rgb * (q * q * 0.42) / (1.0 + d * d * 0.35);
    }
  }
  return sum;
}

@compute @workgroup_size(64)
fn simulateAndLight(@builtin(global_invocation_id) gid: vec3u) {
  let idx = gid.x;
  if (idx == 0u) { drawArgs.indexCount = 6u; }
  let cap = u32(U.windP.z);
  if (idx >= cap) { return; }

  var pt = pool[idx];
  let life = pt.p1.w;
  if (life <= 0.0 || pt.p0.w >= life) { return; }

  let dt = U.camPos.w;
  let age = pt.p0.w + dt;
  if (age >= life) {
    pt.p0.w = life;
    pool[idx] = pt;
    return;
  }

  let kind = floor(pt.p5.x + 0.5);
  var pos = pt.p0.xyz;
  var vel = pt.p1.xyz;
  let grav = pt.p3.y;
  let drag = pt.p3.z;
  let floorY = pt.p3.w;
  let bounce = pt.p5.y;
  let seed = pt.p5.w;
  let progress = sat(age / life);
  let left = 1.0 - progress;

  // 1. Physics integration on GPU (gravity/buoyancy, wind drag, swirling plume curl, ground floor interaction)
  vel.y -= grav * dt;
  let dragK = exp(-max(0.0, drag) * dt);
  if (kind < 2.5) {
    // Smoke, Dust & Spray mist drift smoothly with the world wind + organic curl swirl!
    let windWeight = select(0.75, 0.16, kind > 1.5 && grav > 2.0);
    vel.x = mix(U.windP.x * windWeight, vel.x, dragK);
    vel.z = mix(U.windP.y * windWeight, vel.z, dragK);
    if (kind < 1.5) {
      let tSwirl = U.camFwd.w * 1.6 + seed * 19.3;
      let swirlAmp = select(0.65, 0.95, kind < 0.5) * (0.35 + 0.65 * progress);
      vel.x += sin(tSwirl + pos.y * 0.9) * swirlAmp * dt;
      vel.z += cos(tSwirl * 1.13 + pos.x * 0.5) * swirlAmp * dt;
      vel.y *= exp(-dt * 0.72);
    }
  } else {
    vel.x *= dragK;
    vel.z *= dragK;
    if (kind > 3.5) {
      let tSwirl = U.camFwd.w * 3.1 + seed * 27.1;
      vel.x += sin(tSwirl) * 0.8 * dt;
      vel.z += cos(tSwirl * 1.17) * 0.8 * dt;
    }
  }

  pos += vel * dt;
  let curSize = pt.p2.x * (1.0 + progress * pt.p2.y);

  // Ground plane glide (smoke/dust) or physical bounce (sparks/droplets)
  let minFloor = floorY + select(0.025, curSize * 0.28, kind < 1.5);
  if (pos.y < minFloor) {
    pos.y = minFloor;
    if (vel.y < 0.0) {
      if (bounce > 0.01) {
        vel.y = -vel.y * bounce;
        vel.x *= 0.72;
        vel.z *= 0.72;
      } else {
        vel.y = 0.0;
      }
    }
  }

  let rot = pt.p2.w + pt.p3.x * dt;
  pt.p0 = vec4f(pos, age);
  pt.p1 = vec4f(vel, life);
  pt.p2.w = rot;
  pool[idx] = pt;

  // 2. Frustum & distance cull + overdraw guard
  let toP = pos - U.camPos.xyz;
  let dist = length(toP);
  if (dist < 0.35 || dist > U.sunColP.w) { return; }

  let clip = U.viewProj * vec4f(pos, 1.0);
  if (clip.w <= 0.12) { return; }
  let ndc = clip.xy / clip.w;
  if (abs(ndc.x) > 1.45 || abs(ndc.y) > 1.45) { return; }

  let viewDir = toP / max(dist, 0.001);
  let linZ = max(0.1, dot(toP, U.camFwd.xyz));

  // Lifecycle alpha envelope (fast bloom on spawn, smooth thinning fade on exit)
  var alpha = pt.p2.z * smoothstep(0.0, 0.11, progress) * pow(left, select(0.75, 1.25, kind < 1.5));
  // Near-camera soft fade + overdraw size cap
  let nearFade = smoothstep(0.65, select(2.1, 3.4, kind < 1.5), linZ);
  alpha *= nearFade;
  let clampedSize = min(curSize, linZ * 0.44);

  // Subtle chase-camera car sightline carve on billowing smoke so the driver always reads the vehicle cleanly
  if (U.focusP.w > 0.5 && kind < 1.5 && clampedSize > 0.25) {
    let seg = U.focusP.xyz - U.camPos.xyz;
    let l2 = max(0.01, dot(seg, seg));
    let tS = clamp(dot(toP, seg) / l2, 0.0, 1.0);
    if (tS > 0.04 && tS < 1.05) {
      let perp = length(toP - seg * tS);
      let mid = smoothstep(0.04, 0.22, tS) * (1.0 - smoothstep(0.90, 1.05, tS));
      let hole = mix(0.22, 1.0, smoothstep(0.80, 2.45, perp));
      alpha *= mix(1.0, hole, mid);
    }
  }
  if (alpha <= 0.0025 || clampedSize <= 0.002) { return; }

  // 3. Unified World Radiance Lighting (Sun × CloudShade + PhysicalSky + NightRadiance + Glow Clusters)
  let baseRgb = pt.p4.xyz;
  let emissive = pt.p4.w;
  var litRgb = vec3f(0.0);

  if (kind < 2.5) {
    // Scattering particles (Smoke, Dust, Spray): lit by EVERY real light in the world!
    let clVis = pkCloudShade(pos, U.sunDirP.xyz, U.cloud0, U.cloud1);
    let cosSun = dot(viewDir, U.sunDirP.xyz);
    let gMie = select(select(0.54, 0.36, kind > 0.5), 0.62, kind > 1.5);
    // Strong forward silver-lining glow toward sun + generous wrap bounce so shaded plumes stay volumetric
    let sunPhase = mix(0.30, hgPhase(cosSun, gMie) * 2.1, 0.65);
    let sunLit = U.sunColP.rgb * (clVis * sunPhase);
    let ambLit = U.ambColP.rgb * mix(0.72, 0.38, U.ambColP.w);
    let nightLit = evalParticleNightLight(pos, viewDir);
    let glowLit = evalParticleGlowLights(pos);
    litRgb = baseRgb * (sunLit + ambLit + nightLit + glowLit);
    if (emissive > 0.001) {
      litRgb += baseRgb * emissive * left;
    }
  } else if (kind < 3.5) {
    // Hot metal sparks / embers: physical blackbody cooling from incandescent white-yellow -> orange -> deep crimson
    let b = min(1.0, left * 1.75);
    let cool = vec3f(3.6 * b, (0.42 + 2.25 * left) * b, (0.08 + 1.35 * left * left) * b);
    litRgb = baseRgb * cool * max(1.0, emissive);
  } else {
    // Fire, exhaust flame, plasma & magic spells: rich saturated HDR core (exposure-safe at night!) + soft ambient tail
    let nightAtten = mix(1.0, 0.42, U.ambColP.w);
    litRgb = baseRgb * max(0.8, emissive) * nightAtten * (0.40 + 0.72 * left) + baseRgb * U.ambColP.rgb * 0.22;
  }

  // 4. Sample shared 3D AirVolume (Step 3) so distant smoke, dust & sparks sit seamlessly INSIDE volumetric fog & sun shafts!
  var airTrans = 1.0;
  var airInScatter = vec3f(0.0);
  if (U.airP.w > 0.5 && linZ > U.airP.x) {
    let u = clamp(ndc.x * 0.5 + 0.5, 0.0, 1.0);
    let v = clamp(0.5 - ndc.y * 0.5, 0.0, 1.0);
    let sliceT = clamp(log(max(linZ, U.airP.x) / max(0.01, U.airP.x)) * U.airP.z, 0.0, 1.0);
    let vol = textureSampleLevel(airAccum, airSamp, vec3f(u, v, sliceT), 0.0);
    let airW = smoothstep(U.airP.x, U.airP.x * 2.2, linZ);
    airTrans = mix(1.0, vol.a, airW);
    airInScatter = vol.rgb * airW;
  }

  // 5. Premultiplied Alpha output (eliminates dark-rectangle blending between glowing & smoky particles!)
  //    - Smoke/Dust/Spray: opacityWeight = 1.0 (occludes background & scatters world light + air volume)
  //    - Sparks: opacityWeight = 0.0 (pure HDR additive glow in the exact same draw call!)
  //    - Glow/Fire/Magic: opacityWeight = 0.28 * progress (bright core -> soft smoky tail)
  let opacityWeight = select(select(1.0, 0.0, kind > 2.5 && kind < 3.5), 0.28 * progress, kind > 3.5);
  let finalRgb = (litRgb * airTrans + airInScatter * opacityWeight) * alpha;
  let finalAlpha = alpha * opacityWeight;

  // Compact into dense live indirect draw slot!
  let slot = atomicAdd(&drawArgs.instanceCount, 1u);
  if (slot >= cap) { return; }

  let relVel = vel - U.camVel.xyz;
  let stretchScale = pt.p5.z * U.camVel.w;
  let wrappedRot = rot - floor(rot / TWO_PI) * TWO_PI;
  let packedKindRot = kind * 10.0 + wrappedRot;

  outGeom[slot] = vec4f(pos, clampedSize);
  outColor[slot] = vec4f(finalRgb, finalAlpha);
  outMotion[slot] = vec4f(relVel * stretchScale, packedKindRot);
}
`;

export const GPU_PARTICLE_SPAWN_WGSL = /* wgsl */ `
struct Particle {
  p0: vec4f,
  p1: vec4f,
  p2: vec4f,
  p3: vec4f,
  p4: vec4f,
  p5: vec4f,
};

struct SpawnMeta {
  capacity: u32,
  spawnHead: u32,
  spawnCount: u32,
  pad: u32,
};

@group(0) @binding(0) var<uniform> M: SpawnMeta;
@group(0) @binding(1) var<storage, read> spawns: array<Particle>;
@group(0) @binding(2) var<storage, read_write> pool: array<Particle>;

@compute @workgroup_size(64)
fn injectSpawns(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= M.spawnCount) { return; }
  let dst = (M.spawnHead + i) % M.capacity;
  pool[dst] = spawns[i];
}
`;

/** Procedural 128x128 multi-octave cumulus/vapor plume texture shared by all Playkit GPU particles. */
let _sharedPlumeTex: THREE.CanvasTexture | null = null;
function getPlaykitPlumeTexture(): THREE.CanvasTexture {
  if (_sharedPlumeTex) return _sharedPlumeTex;
  const S = 64;
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) {
    const dt = new THREE.DataTexture(new Uint8Array([255, 255, 255, 190]), 1, 1);
    dt.needsUpdate = true;
    _sharedPlumeTex = dt as unknown as THREE.CanvasTexture;
    return _sharedPlumeTex;
  }
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const hash = (ix: number, iy: number): number => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const vnoise = (x: number, y: number): number => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), cc = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (cc - a) * uy + (a - b - cc + d) * ux * uy;
  };
  const fbm = (x: number, y: number): number => {
    let v = 0, amp = 0.54, freq = 1;
    for (let o = 0; o < 3; o++) {
      v += amp * vnoise(x * freq, y * freq);
      freq *= 2.04;
      amp *= 0.48;
    }
    return v;
  };
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const px = ((i + 0.5) / S) * 2 - 1;
      const py = ((j + 0.5) / S) * 2 - 1;
      const dist = Math.hypot(px, py);
      const n = fbm(px * 2.15 + 3.7, py * 2.15 + 1.9);
      const wisp = fbm(px * 3.85 + n * 1.35 + 8.1, py * 3.85 - n * 1.15 + 2.3);
      // Feathered cumulus envelope with soft edge roll-off (0 at border -> zero hard quad edges!)
      const env = 1 - Math.min(1, Math.max(0, (dist - 0.12) / 0.88));
      const a = Math.max(0, Math.min(1, env * env * (0.48 + 0.88 * (0.55 * n + 0.45 * wisp)) - (1 - env) * 0.10));
      const shade = Math.max(0.56, Math.min(1.0, 0.78 - py * 0.22 + (n - 0.5) * 0.28));
      const o = (j * S + i) * 4;
      const rgb = Math.round(shade * 255);
      img.data[o] = rgb;
      img.data[o + 1] = rgb;
      img.data[o + 2] = rgb;
      img.data[o + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  _sharedPlumeTex = tex;
  return tex;
}

/**
 * Playkit Unified GPU Particle System (Step 6).
 * Create once on any WebGPURenderer, add `system.mesh` to the scene, emit smoke/dust/spray/sparks/fire/magic
 * from any gameplay or VFX module, pass `system.collectAirEmitters(...)` to `AirVolume.update(...)`,
 * and call `system.update(...)` once per frame!
 */
export class GpuParticleSystem {
  readonly mesh: THREE.Mesh;
  readonly capacity: number;
  readonly tier: GpuParticleTier;
  readonly rateScale: number;
  readonly coupler: ParticleAirCoupler;
  readonly stats: GpuParticleStats;

  /** Master off switch (`?gpuparticles=0` or `gpuParticles.enabled = false` -> 0 ms compute & draw). */
  enabled = true;

  private readonly renderer: THREE.WebGPURenderer;
  private readonly device: GPUDevice;
  private readonly maxDrawDist: number;

  // GPU Compute buffers & pipelines
  private readonly poolBuf: GPUBuffer;
  private readonly spawnBuf: GPUBuffer;
  private readonly spawnMetaBuf: GPUBuffer;
  private readonly simUniformBuf: GPUBuffer;
  private readonly dummyNightBuf: GPUBuffer;
  private readonly dummyAirTex: GPUTexture;
  private readonly dummyAirView: GPUTextureView;
  private readonly dummyAirSamp: GPUSampler;

  private spawnPipe: GPUComputePipeline | null = null;
  private simPipe: GPUComputePipeline | null = null;
  private pipesReady = false;
  private compileStarted = false;
  private disposed = false;
  private readonly spawnLayout: GPUBindGroupLayout;
  private readonly simLayout: GPUBindGroupLayout;
  private readonly spawnGroup: GPUBindGroup;
  private simGroup: GPUBindGroup | null = null;
  private lastNightBuf: GPUBuffer | null = null;
  private lastAirView: GPUTextureView | null = null;
  private liveUntil = -1;
  private indCleared = false;

  // Indirect draw & compacted per-instance GPU attributes (owned by Three.js WebGPU backend)
  private readonly indirectAttr: THREE.IndirectStorageBufferAttribute;
  private readonly geomAttr: THREE.StorageInstancedBufferAttribute;
  private readonly colorAttr: THREE.StorageInstancedBufferAttribute;
  private readonly motionAttr: THREE.StorageInstancedBufferAttribute;

  // CPU transient staging (ONLY newly spawned particles this frame -> zero full-pool uploads!)
  private readonly spawnData = new Float32Array(MAX_SPAWNS_PER_FRAME * PARTICLE_FLOATS);
  private readonly spawnMetaData = new Uint32Array(4);
  private readonly simUniformData = new Float32Array(SIM_UNIFORM_FLOATS);
  private readonly cloudPack = new Float32Array(8);
  private readonly tmpVP = new THREE.Matrix4();
  private readonly camPos = new THREE.Vector3();
  private readonly camFwd = new THREE.Vector3();
  private readonly prevCamPos = new THREE.Vector3();
  private readonly camVel = new THREE.Vector3();
  private hasCam = false;
  private spawnCount = 0;
  private spawnHead = 0;
  private elapsed = 0;
  private readonly airEmitterOut: AirEmitter[] = [];

  constructor(renderer: THREE.WebGPURenderer, tier: GpuParticleTier = 'high') {
    this.renderer = renderer;
    const backend = (renderer as unknown as N).backend as N;
    if (!backend?.isWebGPUBackend || !backend.device) {
      throw new Error('GpuParticleSystem requires an initialised WebGPURenderer');
    }
    this.device = backend.device as GPUDevice;
    this.tier = tier;
    const cfg = GPU_PARTICLE_TIERS[tier];
    this.capacity = cfg.capacity;
    this.rateScale = cfg.spawnRateScale;
    this.maxDrawDist = cfg.maxDrawDist;
    this.coupler = new ParticleAirCoupler(MAX_AIR_EMITTERS);
    this.stats = {
      enabled: true,
      tier,
      capacity: this.capacity,
      spawnsThisFrame: 0,
      totalSpawned: 0,
      activeAirEmitters: 0,
      activeSmokeClusters: 0,
      activeGlowClusters: 0,
      dispatches: 0,
    };

    const d = this.device;

    // 1. Persistent particle state pool & spawn staging ring
    this.poolBuf = d.createBuffer({
      label: 'playkit-particles-pool',
      size: this.capacity * PARTICLE_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.spawnBuf = d.createBuffer({
      label: 'playkit-particles-spawns',
      size: MAX_SPAWNS_PER_FRAME * PARTICLE_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.spawnMetaBuf = d.createBuffer({
      label: 'playkit-particles-spawn-meta',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.simUniformBuf = d.createBuffer({
      label: 'playkit-particles-sim-uniforms',
      size: SIM_UNIFORM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.dummyNightBuf = d.createBuffer({
      label: 'playkit-particles-dummy-night',
      size: NIGHT_BUFFER_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.dummyAirTex = d.createTexture({
      label: 'playkit-particles-dummy-air',
      size: { width: 1, height: 1, depthOrArrayLayers: 1 },
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    // Half-float (0, 0, 0, 1.0) -> zero in-scatter, 1.0 transmittance
    d.queue.writeTexture(
      { texture: this.dummyAirTex },
      new Uint16Array([0, 0, 0, 0x3c00]),
      { bytesPerRow: 8, rowsPerImage: 1 },
      { width: 1, height: 1, depthOrArrayLayers: 1 },
    );
    this.dummyAirView = this.dummyAirTex.createView({ dimension: '3d' });
    this.dummyAirSamp = d.createSampler({ magFilter: 'linear', minFilter: 'linear' });

    // 2. Three.js WebGPU Indirect Draw Geometry + Compacted Storage Attributes (ONE single indirect draw call!)
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const geom = new THREE.InstancedBufferGeometry();
    geom.index = baseQuad.index;
    geom.setAttribute('position', baseQuad.getAttribute('position'));
    geom.setAttribute('uv', baseQuad.getAttribute('uv'));

    const indArr = new Uint32Array([6, 0, 0, 0, 0]);
    this.indirectAttr = new THREE.IndirectStorageBufferAttribute(indArr, 5);
    this.geomAttr = new THREE.StorageInstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    this.colorAttr = new THREE.StorageInstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    this.motionAttr = new THREE.StorageInstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);

    backend.createIndirectStorageAttribute(this.indirectAttr);
    backend.createStorageAttribute(this.geomAttr);
    backend.createStorageAttribute(this.colorAttr);
    backend.createStorageAttribute(this.motionAttr);

    geom.setAttribute('aGeom', this.geomAttr);
    geom.setAttribute('aColor', this.colorAttr);
    geom.setAttribute('aMotion', this.motionAttr);
    geom.instanceCount = 1;
    (geom as N).setIndirect(this.indirectAttr);

    // 3. Premultiplied-Alpha Unified TSL Particle Material (eliminates dark-rectangle blending at its source!)
    const plumeTex = getPlaykitPlumeTexture();
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false,
    });
    mat.premultipliedAlpha = false;
    mat.blending = THREE.CustomBlending;
    mat.blendEquation = THREE.AddEquation;
    mat.blendSrc = THREE.OneFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;

    const aGeom: N = attribute('aGeom', 'vec4');
    const aColor: N = attribute('aColor', 'vec4');
    const aMotion: N = attribute('aMotion', 'vec4');
    const quadPos: N = positionLocal; // (-0.5..0.5, -0.5..0.5, 0)
    const packedKR: N = aMotion.w;
    const pKind: N = floor(packedKR.div(10.0));
    const pRot: N = packedKR.sub(pKind.mul(10.0));

    // World-space camera-facing billboard + velocity-aligned screen stretch (automatically VR stereo & TRAA-jitter exact!)
    mat.positionNode = Fn(() => {
      const cv: N = cameraViewMatrix;
      const c0: N = cv.element(0);
      const c1: N = cv.element(1);
      const c2: N = cv.element(2);
      const camRight: N = vec3(c0.x, c1.x, c2.x);
      const camUp: N = vec3(c0.y, c1.y, c2.y);

      const size: N = aGeom.w;
      const vx: N = dot(aMotion.xyz, camRight);
      const vy: N = dot(aMotion.xyz, camUp);
      const vView: N = vec2(vx, vy);
      const vLen: N = length(vView);

      const isSpark: N = smoothstep(2.5, 2.8, pKind).mul(float(1.0).sub(smoothstep(3.2, 3.5, pKind)));
      const isSprayDrop: N = smoothstep(1.5, 1.8, pKind).mul(float(1.0).sub(smoothstep(2.2, 2.5, pKind)))
        .mul(float(1.0).sub(smoothstep(0.06, 0.22, size)));
      const streakMask: N = max(isSpark, isSprayDrop);

      const safeDir: N = vLen.greaterThan(0.001).select(normalize(vView), vec2(0.0, 1.0));
      const perpDir: N = vec2(safeDir.y.negate(), safeDir.x);

      // Sparks stretch sharply along velocity; droplets stretch moderately; smoke/dust/glow stay round billboards!
      const streakLen: N = clamp(vLen.mul(selectScalar(isSpark, 0.028, 0.015)), size.mul(1.8), selectScalar(isSpark, 0.85, 0.42));
      const halfW: N = size.mul(mix(float(1.0), float(0.45), isSpark));
      const halfH: N = mix(size, streakLen.mul(0.5).add(size), streakMask);

      const bill2: N = vec2(quadPos.x.mul(size.mul(2.0)), quadPos.y.mul(size.mul(2.0)));
      const streak2: N = perpDir.mul(quadPos.x.mul(halfW.mul(2.0))).add(safeDir.mul(quadPos.y.mul(halfH.mul(2.0))));
      const off2: N = mix(bill2, streak2, streakMask);

      return aGeom.xyz.add(camRight.mul(off2.x)).add(camUp.mul(off2.y));
    })();

    // Fragment shaping per particle kind (all premultiplied-alpha!)
    const fragOut: N = Fn(() => {
      const u0: N = uv().sub(vec2(0.5, 0.5));
      const cs: N = cos(pRot), sn: N = sin(pRot);
      const ruv: N = vec2(u0.x.mul(cs).sub(u0.y.mul(sn)), u0.x.mul(sn).add(u0.y.mul(cs))).add(vec2(0.5, 0.5));
      const pl: N = texture(plumeTex, ruv);
      const d: N = length(u0).mul(2.0);
      const size: N = aGeom.w;

      // Kind weights
      const isSpray: N = smoothstep(1.5, 1.8, pKind).mul(float(1.0).sub(smoothstep(2.2, 2.5, pKind)));
      const isSpark: N = smoothstep(2.5, 2.8, pKind).mul(float(1.0).sub(smoothstep(3.2, 3.5, pKind)));
      const isGlow: N = smoothstep(3.5, 3.8, pKind);
      const isPlume: N = float(1.0).sub(max(isSpray, max(isSpark, isGlow)));

      // 1. Smoke & Dust: wispy swirling fBM cumulus curl with gentle top-to-bottom dome self-shading
      const plumeA: N = pl.a;
      const plumeShade: N = mix(float(0.76), float(1.06), pl.r);

      // 2. Spray: crisp water bead with specular glint when small, swirling mist vapour when large
      const dropK: N = float(1.0).sub(smoothstep(0.06, 0.24, size));
      const beadA: N = float(1.0).sub(smoothstep(0.32, 0.98, d));
      const sprayA: N = mix(pl.a, beadA, dropK);
      const glint: N = (pow as N)(max(float(0.0), float(1.0).sub(length(uv().sub(vec2(0.36, 0.64))).mul(3.4))), float(3.2));
      const sprayShade: N = mix(plumeShade, float(0.82).add(float(1.0).sub(d).mul(0.28)).add(glint.mul(0.85)), dropK);

      // 3. Spark / Ember: crisp hot filament core with smooth tapered ends
      const sparkCore: N = exp(u0.x.mul(u0.x).mul(-38.0).sub(u0.y.mul(u0.y).mul(7.5)));
      const sparkA: N = sparkCore.mul(float(1.0).sub(smoothstep(0.42, 0.50, abs(u0.y))));

      // 4. Glow / Fire / Magic: bright radiant core + turbulent plasma/flame corona
      const radialCore: N = exp(d.mul(d).mul(-3.2));
      const glowA: N = clamp(radialCore.mul(0.82).add(pl.a.mul(0.55)), 0.0, 1.0).mul(float(1.0).sub(smoothstep(0.82, 1.0, d)));
      const glowShade: N = float(0.85).add(radialCore.mul(0.75));

      const shapeA: N = plumeA.mul(isPlume).add(sprayA.mul(isSpray)).add(sparkA.mul(isSpark)).add(glowA.mul(isGlow));
      const shade: N = plumeShade.mul(isPlume).add(sprayShade.mul(isSpray)).add(float(1.0).mul(isSpark)).add(glowShade.mul(isGlow));

      return vec4(aColor.rgb.mul(shade).mul(shapeA), clamp(aColor.a.mul(shapeA), 0.0, 1.0));
    })();

    mat.colorNode = fragOut.rgb;
    mat.opacityNode = fragOut.a;

    this.mesh = new THREE.Mesh(geom, mat);
    this.mesh.name = 'playkit-gpu-particles';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 8;
    this.mesh.raycast = () => { /* particles do not intercept pointer raycasts */ };

    // 4. Prepare WebGPU compute layouts; defer async shader compilation until first active update() so boot pays 0 ms!
    this.spawnLayout = d.createBindGroupLayout({
      label: 'playkit-particles-spawn-layout',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.spawnGroup = d.createBindGroup({
      layout: this.spawnLayout,
      entries: [
        { binding: 0, resource: { buffer: this.spawnMetaBuf } },
        { binding: 1, resource: { buffer: this.spawnBuf } },
        { binding: 2, resource: { buffer: this.poolBuf } },
      ],
    });

    this.simLayout = d.createBindGroupLayout({
      label: 'playkit-particles-sim-layout',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, texture: { viewDimension: '3d', sampleType: 'float' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, sampler: { type: 'filtering' } },
      ],
    });
  }

  private startCompile(): void {
    if (this.compileStarted || this.disposed) return;
    this.compileStarted = true;
    const d = this.device;
    const spawnMod = d.createShaderModule({ label: 'playkit-particles-spawn-wgsl', code: GPU_PARTICLE_SPAWN_WGSL });
    const simMod = d.createShaderModule({ label: 'playkit-particles-sim-wgsl', code: GPU_PARTICLE_WGSL });
    void Promise.all([
      d.createComputePipelineAsync({
        label: 'playkit-particles-spawn-pipe',
        layout: d.createPipelineLayout({ bindGroupLayouts: [this.spawnLayout] }),
        compute: { module: spawnMod, entryPoint: 'injectSpawns' },
      }),
      d.createComputePipelineAsync({
        label: 'playkit-particles-sim-pipe',
        layout: d.createPipelineLayout({ bindGroupLayouts: [this.simLayout] }),
        compute: { module: simMod, entryPoint: 'simulateAndLight' },
      }),
    ]).then(([sp, sim]) => {
      if (this.disposed) return;
      this.spawnPipe = sp;
      this.simPipe = sim;
      this.pipesReady = true;
    }).catch((err) => {
      console.warn('[playkit-gpu-particles] async compute compile failed:', err);
    });
  }

  /** Queue one particle into the transient GPU spawn staging buffer (zero heap allocations). */
  emit(p: GpuParticleSpawn): void {
    if (!this.enabled || this.spawnCount >= MAX_SPAWNS_PER_FRAME) return;
    const o = this.spawnCount * PARTICLE_FLOATS;
    const d = this.spawnData;
    d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z; d[o + 3] = 0; // age = 0
    d[o + 4] = p.vx; d[o + 5] = p.vy; d[o + 6] = p.vz; d[o + 7] = Math.max(0.04, p.life);
    d[o + 8] = Math.max(0.004, p.size);
    d[o + 9] = p.sizeGrow ?? (p.kind === ParticleKind.Smoke || p.kind === ParticleKind.Dust ? 2.4 : 0.35);
    d[o + 10] = Math.max(0, Math.min(1, p.alpha));
    d[o + 11] = p.rot ?? Math.random() * Math.PI * 2;
    d[o + 12] = p.rotV ?? (Math.random() - 0.5) * (p.kind <= ParticleKind.Dust ? 0.7 : 0.4);
    d[o + 13] = p.gravity ?? (p.kind === ParticleKind.Smoke ? -0.15 : p.kind === ParticleKind.Dust ? 0.08 : 9.81);
    d[o + 14] = p.drag ?? (p.kind <= ParticleKind.Dust ? 0.95 : 1.4);
    d[o + 15] = p.floorY ?? (p.y - 0.15);
    d[o + 16] = p.r; d[o + 17] = p.g; d[o + 18] = p.b; d[o + 19] = p.emissive ?? 0;
    d[o + 20] = p.kind;
    d[o + 21] = p.bounce ?? (p.kind === ParticleKind.Spark ? 0.34 : 0);
    d[o + 22] = p.stretch ?? (p.kind === ParticleKind.Spark ? 1.0 : p.kind === ParticleKind.Spray ? 0.65 : 0);
    d[o + 23] = p.seed ?? Math.random();
    this.spawnCount++;
    this.stats.totalSpawned++;
    this.liveUntil = Math.max(this.liveUntil, this.elapsed + Math.max(0.04, p.life) + 0.25);
    this.indCleared = false;
  }

  /** High-level helper: billowing tyre / exhaust / steam / fire smoke (also thickens `AirVolume`!). */
  emitSmoke(
    dt: number, x: number, y: number, z: number,
    vx: number, vz: number, speed: number, heat: number,
    windX = 0, windZ = 0,
    rgb: readonly [number, number, number] = [0.84, 0.85, 0.88],
  ): void {
    if (!this.enabled || heat < 0.05) return;
    const n = heat * (13 + Math.min(26, speed) * 0.58) * dt * this.rateScale;
    let c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    if (c <= 0) return;
    this.coupler.addSmoke(x, y + 0.55, z, 1.6 + heat * 1.1, 0.006 + heat * 0.010, 1.35, vx * 0.12 + windX * 0.4, vz * 0.12 + windZ * 0.4);
    while (c-- > 0) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.34;
      this.emit({
        kind: ParticleKind.Smoke,
        x: x + Math.cos(a) * r,
        y: y + 0.14 + Math.random() * 0.16,
        z: z + Math.sin(a) * r,
        vx: vx * (0.06 + Math.random() * 0.09) + windX * 0.5 + (Math.random() - 0.5) * 1.6,
        vy: 0.38 + Math.random() * 0.72,
        vz: vz * (0.06 + Math.random() * 0.09) + windZ * 0.5 + (Math.random() - 0.5) * 1.6,
        size: 0.48 + Math.random() * 0.48 + Math.min(0.45, heat * 0.32),
        sizeGrow: 2.35,
        alpha: Math.min(0.44, 0.16 + 0.18 * heat),
        life: 1.55 + Math.random() * 1.45,
        gravity: -0.04,
        drag: 0.92,
        floorY: y - 0.05,
        r: rgb[0], g: rgb[1], b: rgb[2],
      });
    }
  }

  /** High-level helper: earthy gravel/dirt/sand dust plume (also thickens `AirVolume`!). */
  emitDustWheel(
    dt: number, x: number, y: number, z: number,
    vx: number, vz: number, speed: number, amount: number, slip: number, big: number,
    windX = 0, windZ = 0,
    rgb: readonly [number, number, number] = [0.64, 0.47, 0.30],
  ): void {
    if (!this.enabled || amount < 0.05 || speed < 2.2) return;
    const k = amount * Math.min(1, (speed - 2.2) / 26) * (1 + 1.5 * Math.min(1.5, slip));
    const n = k * (46 + big * 64) * dt * this.rateScale;
    let c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    if (c <= 0) return;
    const inv = 1 / Math.max(speed, 1), dx = vx * inv, dz = vz * inv;
    this.coupler.addSmoke(x, y + 0.85, z, 2.0 + big * 0.9, 0.005 + k * 0.009, 1.5, -dx * speed * 0.08 + windX * 0.3, -dz * speed * 0.08 + windZ * 0.3);
    while (c-- > 0) {
      const side = (Math.random() - 0.5) * 2.2;
      this.emit({
        kind: ParticleKind.Dust,
        x: x + (Math.random() - 0.5) * 0.42,
        y: y + 0.12,
        z: z + (Math.random() - 0.5) * 0.42,
        vx: -dx * speed * (0.05 + Math.random() * 0.12) - dz * side * 0.6 + windX * 0.3,
        vy: 0.55 + Math.random() * (1.2 + speed * 0.045),
        vz: -dz * speed * (0.05 + Math.random() * 0.12) + dx * side * 0.6 + windZ * 0.3,
        size: 0.68 + Math.random() * 0.85 + big * 0.38,
        sizeGrow: 2.5,
        alpha: Math.min(0.26, 0.075 + 0.12 * k),
        life: 1.85 + Math.random() * 1.9,
        gravity: 0.06,
        drag: 0.88,
        floorY: y - 0.05,
        r: rgb[0], g: rgb[1], b: rgb[2],
      });
    }
  }

  /** High-level helper: single soft puff (crumbling clod, impact dust, exhaust puff). */
  emitPuff(
    x: number, y: number, z: number, vx: number, vz: number, size: number, alpha: number,
    kind: ParticleKind = ParticleKind.Dust,
    rgb: readonly [number, number, number] = [0.64, 0.47, 0.30],
  ): void {
    if (!this.enabled) return;
    this.emit({
      kind,
      x, y: y + 0.06, z,
      vx: vx + (Math.random() - 0.5) * 0.85,
      vy: 0.32 + Math.random() * 0.62,
      vz: vz + (Math.random() - 0.5) * 0.85,
      size,
      sizeGrow: 2.2,
      alpha,
      life: 1.2 + Math.random() * 1.2,
      gravity: kind === ParticleKind.Smoke ? -0.04 : 0.06,
      drag: 0.95,
      floorY: y - 0.05,
      r: rgb[0], g: rgb[1], b: rgb[2],
    });
  }

  /** High-level helper: wet tyre water droplets + wispy road mist wake. */
  emitSprayWheel(
    dt: number, x: number, y: number, z: number,
    vx: number, vz: number, speed: number, wet: number, big: number,
  ): void {
    if (!this.enabled || wet < 0.04 || speed < 5.5) return;
    const k = wet * Math.min(1, (speed - 5.5) / 32);
    const n = k * (125 + big * 185) * dt * this.rateScale;
    let c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    if (c <= 0) return;
    const inv = 1 / Math.max(speed, 1), dx = vx * inv, dz = vz * inv;
    if (speed > 12) {
      this.coupler.addSmoke(x, y + 0.55, z, 1.5 + big * 0.6, 0.003 + k * 0.005, 0.85, vx * 0.2, vz * 0.2);
    }
    while (c-- > 0) {
      const sp = speed * (0.1 + Math.random() * 0.22);
      const up = 1.3 + Math.random() * (2.4 + speed * 0.08 * (0.5 + big));
      const side = (Math.random() - 0.5) * 2.1 * (0.6 + big);
      this.emit({
        kind: ParticleKind.Spray,
        x: x + (Math.random() - 0.5) * 0.24,
        y: y + 0.06,
        z: z + (Math.random() - 0.5) * 0.24,
        vx: vx * (0.24 + Math.random() * 0.2) - dx * sp * 0.3 - dz * side,
        vy: up * (0.7 + big * 0.45),
        vz: vz * (0.24 + Math.random() * 0.2) - dz * sp * 0.3 + dx * side,
        size: 0.012 + Math.random() * Math.random() * 0.028 * (0.6 + big),
        sizeGrow: 0.4,
        alpha: 0.52 + 0.30 * k,
        life: 0.38 + Math.random() * 0.52,
        gravity: 9.2,
        drag: 0.85,
        floorY: y,
        r: 0.86, g: 0.90, b: 0.95,
        stretch: 0.85,
      });
      if (speed > 12 && Math.random() < 0.18 * (0.4 + big)) {
        this.emit({
          kind: ParticleKind.Spray,
          x: x + (Math.random() - 0.5) * 0.28,
          y: y + 0.28 + Math.random() * 0.22,
          z: z + (Math.random() - 0.5) * 0.28,
          vx: vx * 0.28 + (Math.random() - 0.5) * 1.4,
          vy: 0.45 + Math.random() * 0.95,
          vz: vz * 0.28 + (Math.random() - 0.5) * 1.4,
          size: 0.52 + Math.random() * 0.62,
          sizeGrow: 2.3,
          alpha: (0.055 + 0.060 * k) * Math.min(1, (speed - 12) / 18),
          life: 0.9 + Math.random() * 0.85,
          gravity: 0.14,
          drag: 0.95,
          floorY: y,
          r: 0.86, g: 0.90, b: 0.95,
          stretch: 0,
        });
      }
    }
  }

  /** High-level helper: puddle bow-wave splash fan. */
  emitSpraySplash(
    dt: number, x: number, y: number, z: number,
    vx: number, vz: number, speed: number, depth: number,
  ): void {
    if (!this.enabled || depth < 0.08 || speed < 3) return;
    const k = depth * Math.min(1.4, speed / 22);
    const n = k * 210 * dt * this.rateScale;
    let c = Math.floor(n) + (Math.random() < n - Math.floor(n) ? 1 : 0);
    if (c <= 0) return;
    const inv = 1 / Math.max(speed, 1), dx = vx * inv, dz = vz * inv;
    while (c-- > 0) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const out = speed * (0.12 + Math.random() * 0.22) * (0.6 + depth);
      const fwd = speed * (0.35 + Math.random() * 0.45);
      const up = 1.2 + Math.random() * (1.5 + speed * 0.11) * (0.5 + depth);
      this.emit({
        kind: ParticleKind.Spray,
        x: x + (Math.random() - 0.5) * 0.28,
        y: y + 0.05,
        z: z + (Math.random() - 0.5) * 0.28,
        vx: dx * fwd - dz * side * out,
        vy: up,
        vz: dz * fwd + dx * side * out,
        size: Math.random() < 0.25 ? 0.032 + Math.random() * 0.03 : 0.012 + Math.random() * 0.02,
        sizeGrow: 0.35,
        alpha: 0.72 + 0.22 * Math.min(1, k),
        life: 0.35 + Math.random() * 0.42,
        gravity: 9.8,
        drag: 0.85,
        floorY: y,
        r: 0.88, g: 0.92, b: 0.97,
        stretch: 0.95,
      });
    }
  }

  /** High-level helper: bouncing hot metal sparks (also lights up `AirVolume` & surrounding smoke!). */
  emitSparks(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    ox: number, oz: number,
    count: number, heat = 1, floorY = y - 0.4,
  ): void {
    if (!this.enabled || count <= 0) return;
    const sp = Math.hypot(vx, vz);
    const n = Math.max(1, Math.round(count * this.rateScale));
    // Hot sparks inject an intense brief warm-amber flash into AirVolume & nearby smoke!
    this.coupler.addGlow(x, y + 0.25, z, 3.8 + heat * 2.2, 2.8 * heat, 1.45 * heat, 0.42 * heat, 0.32 + 0.18 * heat);
    for (let k = 0; k < n; k++) {
      const drag = 0.42 + Math.random() * 0.42;
      const fan = (1.5 + Math.random() * 4.6) * (0.6 + Math.min(1, sp / 30));
      this.emit({
        kind: ParticleKind.Spark,
        x: x + (Math.random() - 0.5) * 0.24,
        y: y + (Math.random() - 0.3) * 0.20,
        z: z + (Math.random() - 0.5) * 0.24,
        vx: vx * drag + ox * fan + (Math.random() - 0.5) * 3.2,
        vy: 0.9 + Math.random() * 3.4 + vy * 0.25,
        vz: vz * drag + oz * fan + (Math.random() - 0.5) * 3.2,
        size: 0.032 + Math.random() * 0.022,
        sizeGrow: -0.30,
        alpha: 1.0,
        life: (0.48 + Math.random() * 0.62) * (0.75 + 0.45 * heat),
        gravity: 9.81,
        drag: 1.35,
        floorY,
        bounce: 0.38,
        r: 1.0, g: 0.94, b: 0.82,
        emissive: 2.2 + 1.1 * heat,
        stretch: 1.4,
      });
    }
  }

  /**
   * High-level platform helper: glowing fire, exhaust backfire pop, plasma, or magic spell burst!
   * Any RGB color works — it emits HDR particles AND lights both `AirVolume` and nearby smoke identically.
   */
  emitGlowBurst(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    rgb: readonly [number, number, number],
    count: number,
    radius = 0.22,
    intensity = 3.2,
    lightRadius = 5.5,
  ): void {
    if (!this.enabled || count <= 0) return;
    const n = Math.max(1, Math.round(count * this.rateScale));
    this.coupler.addGlow(x, y, z, lightRadius, rgb[0] * intensity, rgb[1] * intensity, rgb[2] * intensity, 0.65);
    for (let i = 0; i < n; i++) {
      this.emit({
        kind: ParticleKind.Glow,
        x: x + (Math.random() - 0.5) * radius * 0.6,
        y: y + (Math.random() - 0.5) * radius * 0.5,
        z: z + (Math.random() - 0.5) * radius * 0.6,
        vx: vx + (Math.random() - 0.5) * 1.4,
        vy: vy + 0.4 + Math.random() * 1.2,
        vz: vz + (Math.random() - 0.5) * 1.4,
        size: radius * (0.8 + Math.random() * 0.75),
        sizeGrow: 1.25,
        alpha: 0.92,
        life: 0.42 + Math.random() * 0.42,
        gravity: -0.6,
        drag: 2.2,
        floorY: y - 0.3,
        r: rgb[0], g: rgb[1], b: rgb[2],
        emissive: intensity,
        stretch: 0,
      });
    }
  }

  /** Step cluster advection & return active `AirEmitter[]` to pass into `airVolume.update({ emitters })`. */
  collectAirEmitters(dt: number, windX = 0, windZ = 0): readonly AirEmitter[] {
    if (!this.enabled) {
      this.airEmitterOut.length = 0;
      this.stats.activeAirEmitters = 0;
      this.stats.activeSmokeClusters = 0;
      this.stats.activeGlowClusters = 0;
      return this.airEmitterOut;
    }
    this.coupler.step(dt, windX, windZ);
    const counts = this.coupler.fillAirEmitters(this.airEmitterOut);
    this.stats.activeAirEmitters = counts.total;
    this.stats.activeSmokeClusters = counts.smoke;
    this.stats.activeGlowClusters = counts.glow;
    return this.airEmitterOut;
  }

  /** Run GPU spawn injection + parallel physics/lighting compute pass & compact live particles for indirect draw! */
  update(p: GpuParticleUpdateParams): void {
    this.stats.enabled = this.enabled;
    const backend = (this.renderer as unknown as N).backend as N;
    const indBuf = backend.get(this.indirectAttr)?.buffer as GPUBuffer | undefined;
    if (!this.enabled) {
      this.mesh.visible = false;
      this.spawnCount = 0;
      this.stats.spawnsThisFrame = 0;
      if (indBuf) {
        const enc = this.device.createCommandEncoder({ label: 'playkit-particles-clear' });
        enc.clearBuffer(indBuf, 4, 4);
        this.device.queue.submit([enc.finish()]);
      }
      return;
    }

    this.startCompile();
    const geomBuf = backend.get(this.geomAttr)?.buffer as GPUBuffer | undefined;
    const colorBuf = backend.get(this.colorAttr)?.buffer as GPUBuffer | undefined;
    const motionBuf = backend.get(this.motionAttr)?.buffer as GPUBuffer | undefined;
    if (!this.pipesReady || !this.spawnPipe || !this.simPipe || !indBuf || !geomBuf || !colorBuf || !motionBuf) {
      this.mesh.visible = false;
      return;
    }

    this.mesh.visible = true;
    const dt = Math.max(0.0001, Math.min(0.05, p.dt));
    this.elapsed += dt;

    // Idle fast-path: when zero particles are alive and none spawned, skip compute dispatch & queue submit (0.00 ms GPU!)
    if (this.spawnCount === 0 && this.elapsed > this.liveUntil) {
      this.stats.spawnsThisFrame = 0;
      if (!this.indCleared) {
        const enc = this.device.createCommandEncoder({ label: 'playkit-particles-idle-clear' });
        enc.clearBuffer(indBuf, 4, 4);
        this.device.queue.submit([enc.finish()]);
        this.indCleared = true;
      }
      return;
    }
    this.indCleared = false;

    const cam = p.camera;
    cam.updateMatrixWorld();
    const ce = cam.matrixWorld.elements;
    this.camPos.set(ce[12], ce[13], ce[14]);
    this.camFwd.set(-ce[8], -ce[9], -ce[10]).normalize();
    if (this.hasCam) {
      this.camVel.subVectors(this.camPos, this.prevCamPos).divideScalar(dt);
      if (this.camVel.lengthSq() > 160 * 160) this.camVel.set(0, 0, 0);
    } else {
      this.camVel.set(0, 0, 0);
      this.hasCam = true;
    }
    this.prevCamPos.copy(this.camPos);

    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    this.tmpVP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

    // Pack compute uniforms (zero allocations)
    const u = this.simUniformData;
    u.set(this.tmpVP.elements, 0);
    u[16] = this.camPos.x; u[17] = this.camPos.y; u[18] = this.camPos.z; u[19] = dt;
    u[20] = this.camFwd.x; u[21] = this.camFwd.y; u[22] = this.camFwd.z; u[23] = this.elapsed;
    u[24] = this.camVel.x; u[25] = this.camVel.y; u[26] = this.camVel.z; u[27] = Math.max(0.25, Math.min(2.5, p.shutterScale ?? 1.0));
    u[28] = p.windX ?? 0; u[29] = p.windZ ?? 0; u[30] = this.capacity; u[31] = this.spawnCount;
    u[32] = p.sunDir.x; u[33] = p.sunDir.y; u[34] = p.sunDir.z; u[35] = this.spawnHead;
    u[36] = p.sunColor.r * p.sunIntensity; u[37] = p.sunColor.g * p.sunIntensity; u[38] = p.sunColor.b * p.sunIntensity; u[39] = this.maxDrawDist;
    u[40] = p.ambientColor.r * p.ambientIntensity; u[41] = p.ambientColor.g * p.ambientIntensity; u[42] = p.ambientColor.b * p.ambientIntensity; u[43] = Math.max(0, Math.min(1, p.nightAmount ?? 0));

    if (p.cloudShade && p.cloudShade.depth > 0) {
      packCloudShade(p.cloudShade, this.cloudPack, 0);
      u.set(this.cloudPack, 44);
    } else {
      u.fill(0, 44, 52);
    }

    if (p.focusPos) {
      u[52] = p.focusPos.x; u[53] = p.focusPos.y + 0.72; u[54] = p.focusPos.z; u[55] = 1;
    } else {
      u[52] = 0; u[53] = 0; u[54] = 0; u[55] = 0;
    }

    const airView = p.airVolume?.getAccumView() ?? null;
    const airBounds = p.airVolume?.getBounds();
    if (airView && airBounds?.active) {
      u[56] = airBounds.near;
      u[57] = airBounds.far;
      u[58] = 1 / Math.log(Math.max(1.01, airBounds.far / Math.max(0.01, airBounds.near)));
      u[59] = 1;
    } else {
      u[56] = 0.6; u[57] = 185; u[58] = 0.17; u[59] = 0;
    }

    const glowCount = this.coupler.packGlowLights(u, 64);
    u[60] = glowCount; u[61] = 0; u[62] = 0; u[63] = 0;

    const q = this.device.queue;
    q.writeBuffer(this.simUniformBuf, 0, u);

    const pendingSpawns = this.spawnCount;
    this.stats.spawnsThisFrame = pendingSpawns;
    if (pendingSpawns > 0) {
      this.spawnMetaData[0] = this.capacity;
      this.spawnMetaData[1] = this.spawnHead;
      this.spawnMetaData[2] = pendingSpawns;
      this.spawnMetaData[3] = 0;
      q.writeBuffer(this.spawnMetaBuf, 0, this.spawnMetaData);
      q.writeBuffer(this.spawnBuf, 0, this.spawnData, 0, pendingSpawns * PARTICLE_FLOATS);
      this.spawnHead = (this.spawnHead + pendingSpawns) % this.capacity;
      this.spawnCount = 0;
    }

    const nightBuf = p.nightLight ? p.nightLight.gpuBuffer(this.device) : this.dummyNightBuf;
    const boundAirView = airView ?? this.dummyAirView;
    const boundAirSamp = airView && p.airVolume ? p.airVolume.getSampler() : this.dummyAirSamp;

    if (!this.simGroup || this.lastNightBuf !== nightBuf || this.lastAirView !== boundAirView) {
      this.lastNightBuf = nightBuf;
      this.lastAirView = boundAirView;
      this.simGroup = this.device.createBindGroup({
        layout: this.simLayout,
        entries: [
          { binding: 0, resource: { buffer: this.simUniformBuf } },
          { binding: 1, resource: { buffer: this.poolBuf } },
          { binding: 2, resource: { buffer: indBuf } },
          { binding: 3, resource: { buffer: geomBuf } },
          { binding: 4, resource: { buffer: colorBuf } },
          { binding: 5, resource: { buffer: motionBuf } },
          { binding: 6, resource: { buffer: nightBuf } },
          { binding: 7, resource: boundAirView },
          { binding: 8, resource: boundAirSamp },
        ],
      });
    }

    // One encoder + one submit: reset indirect count -> inject new spawns -> simulate, world-light & compact!
    const enc = this.device.createCommandEncoder({ label: 'playkit-gpu-particles' });
    enc.clearBuffer(indBuf, 4, 4); // instanceCount = 0
    const cp = enc.beginComputePass({ label: 'playkit-gpu-particles-pass' });
    if (pendingSpawns > 0) {
      cp.setPipeline(this.spawnPipe);
      cp.setBindGroup(0, this.spawnGroup);
      cp.dispatchWorkgroups(Math.ceil(pendingSpawns / 64));
    }
    cp.setPipeline(this.simPipe);
    cp.setBindGroup(0, this.simGroup);
    cp.dispatchWorkgroups(Math.ceil(this.capacity / 64));
    cp.end();
    q.submit([enc.finish()]);
    this.stats.dispatches++;
  }

  /** Instantly clear all live particles & air clusters (on teleports / replay cuts / reset). */
  clear(): void {
    this.spawnCount = 0;
    this.liveUntil = -1;
    this.indCleared = true;
    this.coupler.clear();
    const backend = (this.renderer as unknown as N).backend as N;
    const indBuf = backend.get(this.indirectAttr)?.buffer as GPUBuffer | undefined;
    const enc = this.device.createCommandEncoder({ label: 'playkit-particles-reset' });
    enc.clearBuffer(this.poolBuf, 0, this.poolBuf.size);
    if (indBuf) enc.clearBuffer(indBuf, 4, 4);
    this.device.queue.submit([enc.finish()]);
  }

  dispose(): void {
    this.disposed = true;
    this.pipesReady = false;
    this.poolBuf.destroy();
    this.spawnBuf.destroy();
    this.spawnMetaBuf.destroy();
    this.simUniformBuf.destroy();
    this.dummyNightBuf.destroy();
    this.dummyAirTex.destroy();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.simGroup = null;
  }
}

/** TSL scalar lerp helper for vertex shader streak dimensions. */
function selectScalar(mask: N, whenOne: number, whenZero: number): N {
  return mix(float(whenZero), float(whenOne), mask);
}

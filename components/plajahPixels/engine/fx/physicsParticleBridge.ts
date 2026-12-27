// components/plajahPixels/engine/fx/physicsParticleBridge.ts
//
// Step 3 Video-Effect Link: drives Plajah Pixels / Fabula's `particleburst` effect
// (`phase3ParticleEffects.ts`) on the shared `playkit/physics/core` particle system so games and
// video effects share one particle engine, supporting both Live Mode and seeded Render Mode export.

import {
  PlajahParticleSystem,
  type ParticleColliderBox,
  type ParticleEmitterSpec,
  type ParticleMode,
} from '../../../../playkit/physics/core/particles';
import { PHASE3_PARTICLE_EFFECTS } from './phase3ParticleEffects';

export interface ParticleBurstParams {
  x?: number;
  y?: number;
  speed?: number;
  spread?: number;
  gravity?: number;
  life?: number;
  size?: number;
  color?: number;
}

function hsvHueToRgb24(h: number): number {
  if (h < 0) return 0xffffff;
  const hue = ((h % 1) + 1) % 1;
  const s = 0.8;
  const v = 1.0;
  const i = Math.floor(hue * 6);
  const f = hue * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let r = 1, g = 1, b = 1;
  switch (i % 6) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    default: r = v; g = p; b = q; break;
  }
  return ((Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255)) >>> 0;
}

/** Convert a `particleburst` parameter bag or preset id into a shared `ParticleEmitterSpec`. */
export function particleBurstToEmitterSpec(
  paramsOrPreset: ParticleBurstParams | string,
  count = 96,
): { spec: ParticleEmitterSpec; gravityY: number } {
  const fx = PHASE3_PARTICLE_EFFECTS.find((e) => e.id === 'particleburst');
  const defaults: Required<ParticleBurstParams> = {
    x: 0.5, y: 0.6, speed: 0.6, spread: 60, gravity: 0.8, life: 1.6, size: 3, color: 0.08,
  };
  let p: ParticleBurstParams;
  if (typeof paramsOrPreset === 'string') {
    const preset = fx?.presets?.find((pr) => pr.id === paramsOrPreset);
    p = { ...defaults, ...(preset?.params as ParticleBurstParams | undefined) };
  } else {
    p = { ...defaults, ...paramsOrPreset };
  }

  const worldX = ((p.x ?? defaults.x) - 0.5) * 10;
  const worldY = Math.max(0.1, (1 - (p.y ?? defaults.y)) * 6);
  const baseSpeed = Math.max(0.2, (p.speed ?? defaults.speed) * 6.5);
  const spreadRad = ((p.spread ?? defaults.spread) * Math.PI) / 360;
  const life = Math.max(0.2, p.life ?? defaults.life);
  const size = Math.max(0.015, ((p.size ?? defaults.size) / 60) * 0.4);
  const gravityY = -(p.gravity ?? defaults.gravity) * 9.81;

  return {
    gravityY,
    spec: {
      position: [worldX, worldY, 0],
      normal: [0, 1, 0],
      speedMin: baseSpeed * 0.55,
      speedMax: baseSpeed * 1.25,
      spreadRad,
      count,
      lifeMin: life * 0.65,
      lifeMax: life,
      sizeMin: size * 0.5,
      sizeMax: size * 1.3,
      cue: (p.size ?? 3) > 12 ? 'smoke' : 'spark',
      tintRgb: hsvHueToRgb24(p.color ?? defaults.color),
      bounce: (p.size ?? 3) > 12 ? 0.05 : 0.45,
    },
  };
}

/**
 * Render a deterministic `particleburst` video effect frame via the shared `PlajahParticleSystem`.
 * Live mode scales particle count to device tier; Render mode uses fixed substeps and a seed so
 * video exports reproduce byte-identical frames on the same machine.
 */
export function renderParticleBurstOnSharedCore(opts: {
  presetOrParams: ParticleBurstParams | string;
  timeSec: number;
  width: number;
  height: number;
  seed: number;
  mode?: ParticleMode;
  fps?: number;
  particleCount?: number;
  colliders?: ParticleColliderBox[];
}): { rgba: Uint8ClampedArray; alive: number; hash: number } {
  const count = opts.particleCount ?? (opts.mode === 'live' ? 128 : 96);
  const { spec, gravityY } = particleBurstToEmitterSpec(opts.presetOrParams, count);
  const system = new PlajahParticleSystem({
    maxParticles: Math.max(256, count * 2),
    mode: opts.mode ?? 'render',
    seed: opts.seed,
    gravity: [0, gravityY, 0],
    floorY: 0,
  });
  if (opts.colliders) system.colliders = opts.colliders;
  const rgba = new Uint8ClampedArray(opts.width * opts.height * 4);
  const res = system.renderEffectFrame(spec, opts.timeSec, {
    seed: opts.seed,
    fps: opts.fps ?? 60,
    width: opts.width,
    height: opts.height,
    outRgba: rgba,
  });
  return { rgba, alive: res.alive, hash: res.hash };
}

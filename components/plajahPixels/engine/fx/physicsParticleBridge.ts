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

function hashNodeId(nodeId: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < nodeId.length; i++) {
    h = Math.imul(h ^ nodeId.charCodeAt(i), 16777619) >>> 0;
  }
  return h || 0x51a7a4;
}

/** Map the ordered 8-float FX parameter vector `[x, y, speed, spread, gravity, life, size, color]` to `ParticleBurstParams`. */
export function particleBurstParamsFromArray(params: readonly number[]): ParticleBurstParams {
  return {
    x: params[0],
    y: params[1],
    speed: params[2],
    spread: params[3],
    gravity: params[4],
    life: params[5],
    size: params[6],
    color: params[7],
  };
}

interface NodeParticleState {
  system: PlajahParticleSystem;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  lastTime: number;
  emitAccum: number;
  seed: number;
  mode: ParticleMode;
  tex: WebGLTexture | null;
}

/**
 * Stateful per-node particle controller used inside Pixels Studio & Fabula's `FxRenderer` for
 * `particleburst`.
 *
 * - **Live Mode:** steps forward incrementally from the previous frame with hardware-capped
 *   resolution and resets cleanly on backward scrub or jumps (`> 0.5 s`).
 * - **Render Mode:** evaluates fixed-timestep deterministic seeded frames so video exports and
 *   timeline scrubs reproduce byte-identical frames on every run.
 */
export class SharedParticleFxController {
  private readonly nodes = new Map<string, NodeParticleState>();

  /** Render one frame of `particleburst` into an RGBA buffer backed by `PlajahParticleSystem`. */
  renderNodeRgba(
    nodeId: string,
    params: readonly number[] | ParticleBurstParams,
    w: number,
    h: number,
    timeSec: number,
    opts?: { mode?: ParticleMode; seed?: number; fps?: number; maxSimWidth?: number },
  ): { rgba: Uint8ClampedArray; width: number; height: number; alive: number; hash: number } {
    const mode: ParticleMode = opts?.mode ?? 'live';
    const seed = opts?.seed ?? hashNodeId(nodeId);
    const fps = opts?.fps ?? 60;
    const maxSimW = opts?.maxSimWidth ?? (mode === 'render' ? 640 : 384);
    const scale = w > maxSimW ? maxSimW / w : 1;
    const rw = Math.max(16, Math.round(w * scale));
    const rh = Math.max(16, Math.round(h * scale));

    const pObj = Array.isArray(params) ? particleBurstParamsFromArray(params) : (params as ParticleBurstParams);
    const count = mode === 'live' ? 96 : 128;
    const { spec, gravityY } = particleBurstToEmitterSpec(pObj, count);

    let st = this.nodes.get(nodeId);
    if (!st || st.width !== rw || st.height !== rh || st.mode !== mode || st.seed !== seed) {
      st = {
        system: new PlajahParticleSystem({
          maxParticles: Math.max(512, count * 6),
          mode,
          seed,
          gravity: [0, gravityY, 0],
          floorY: 0,
        }),
        rgba: new Uint8ClampedArray(rw * rh * 4),
        width: rw,
        height: rh,
        lastTime: Number.NaN,
        emitAccum: 0,
        seed,
        mode,
        tex: st?.tex ?? null,
      };
      this.nodes.set(nodeId, st);
    }

    st.system.gravity[1] = gravityY;

    if (mode === 'render') {
      const res = st.system.renderEffectFrame(spec, Math.max(0, timeSec), {
        seed,
        fps,
        width: rw,
        height: rh,
        outRgba: st.rgba,
      });
      st.lastTime = timeSec;
      return { rgba: st.rgba, width: rw, height: rh, alive: res.alive, hash: res.hash };
    }

    // Live Mode: continuous incremental stepping; scrub/jump resets cleanly
    const dt = timeSec - st.lastTime;
    const continuous = Number.isFinite(dt) && dt > 1e-6 && dt < 0.5;
    if (!continuous) {
      st.system.reset(seed);
      st.system.emit(spec);
      st.emitAccum = 0;
      const warmupSteps = Math.min(20, Math.max(1, Math.round((Math.max(0, timeSec) % 1.5) * 24)));
      for (let i = 0; i < warmupSteps; i++) st.system.step(1 / fps);
    } else {
      st.emitAccum += dt;
      const emitPeriod = Math.max(0.15, (pObj.life ?? 1.6) * 0.35);
      if (st.emitAccum >= emitPeriod) {
        st.emitAccum %= emitPeriod;
        st.system.emit({ ...spec, count: Math.max(12, Math.round(count * 0.4)) });
      }
      const subSteps = Math.min(4, Math.max(1, Math.ceil(dt * fps)));
      const subDt = dt / subSteps;
      for (let i = 0; i < subSteps; i++) st.system.step(subDt);
    }
    st.lastTime = timeSec;
    const res = st.system.rasterizeFrame(rw, rh, st.rgba);
    return { rgba: st.rgba, width: rw, height: rh, alive: res.alive, hash: res.hash };
  }

  /** Render & upload one frame of `particleburst` onto a reusable per-node WebGL2 texture. */
  renderToTexture(
    gl: WebGL2RenderingContext,
    nodeId: string,
    params: readonly number[],
    w: number,
    h: number,
    timeSec: number,
    opts?: { mode?: ParticleMode; seed?: number; fps?: number },
  ): WebGLTexture {
    const frame = this.renderNodeRgba(nodeId, params, w, h, timeSec, opts);
    const st = this.nodes.get(nodeId)!;
    if (!st.tex) {
      st.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, st.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, st.tex);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      frame.width,
      frame.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      frame.rgba,
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    return st.tex!;
  }

  reset(gl?: WebGL2RenderingContext | null, nodeId?: string): void {
    const drop = (st: NodeParticleState) => {
      if (gl && st.tex) gl.deleteTexture(st.tex);
      st.tex = null;
    };
    if (nodeId) {
      const st = this.nodes.get(nodeId);
      if (st) {
        drop(st);
        this.nodes.delete(nodeId);
      }
    } else {
      this.nodes.forEach(drop);
      this.nodes.clear();
    }
  }
}

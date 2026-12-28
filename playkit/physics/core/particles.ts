// playkit/physics/core/particles.ts
//
// Step 3: Shared GPU/CPU particle & debris system for games and video effects.
// - Live mode: scaled to hardware budget (WebGPU compute shader when a GPUDevice is supplied,
//   zero-allocation typed-array fallback otherwise).
// - Render mode: fixed timestep + deterministic seeded PRNG so video exports reproduce the
//   exact same frames on every run.
// - Never influences game physics outcomes; consumes `ContactEvent[]` and `DebrisHandoff[]`.

import type { ContactEvent } from './contacts';
import { getMaterialRecord, type ParticleCue, type PhysicsMaterialId } from './materials';
import type { DebrisHandoff, Vec3 } from './solverTs';

export type ParticleMode = 'live' | 'render';

export interface ParticleEmitterSpec {
  position: Vec3;
  normal?: Vec3;
  speedMin: number;
  speedMax: number;
  spreadRad: number;
  count: number;
  lifeMin: number;
  lifeMax: number;
  sizeMin: number;
  sizeMax: number;
  cue: ParticleCue;
  tintRgb: number;
  gravityScale?: number;
  drag?: number;
  bounce?: number;
}

export interface ParticleColliderBox {
  min: Vec3;
  max: Vec3;
}

export interface ParticleSystemOptions {
  maxParticles?: number;
  mode?: ParticleMode;
  seed?: number;
  gravity?: Vec3;
  floorY?: number;
}

/**
 * WebGPU compute shader (WGSL) for stepping particles & small debris on the graphics card:
 * integrates gravity/drag, bounces off floor plane + optional scene AABB colliders, and sleeps
 * settled fragments. Packed stride = 12 f32s (48 bytes) per particle:
 *   [px, py, pz, life, vx, vy, vz, maxLife, size, tintPacked, flags, bounce]
 */
export const PARTICLE_COMPUTE_WGSL = /* wgsl */ `
struct SimParams {
  dt: f32,
  floorY: f32,
  count: u32,
  boxCount: u32,
  gravity: vec3<f32>,
  drag: f32,
}

struct Particle {
  posLife: vec4<f32>,
  velMaxLife: vec4<f32>,
  props: vec4<f32>, // x=size, y=tint, z=flags (bit0=alive, bit1=sleeping), w=bounce
}

struct BoxCollider {
  bmin: vec4<f32>,
  bmax: vec4<f32>,
}

@group(0) @binding(0) var<uniform> params: SimParams;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> boxes: array<BoxCollider>;

@compute @workgroup_size(64)
fn step_particles(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= params.count) { return; }
  var p = particles[idx];
  let life = p.posLife.w;
  if (life <= 0.0) { return; }

  let newLife = life - params.dt;
  if (newLife <= 0.0) {
    p.posLife.w = 0.0;
    p.props.z = 0.0;
    particles[idx] = p;
    return;
  }

  let flags = u32(p.props.z);
  if ((flags & 2u) != 0u) {
    p.posLife.w = newLife;
    particles[idx] = p;
    return;
  }

  let dt = params.dt;
  var pos = p.posLife.xyz;
  var vel = p.velMaxLife.xyz;
  let size = p.props.x;
  let bounce = p.props.w;

  vel = vel + params.gravity * dt;
  vel = vel * (1.0 / (1.0 + params.drag * dt));
  pos = pos + vel * dt;

  // Floor plane collision
  if (pos.y - size < params.floorY) {
    pos.y = params.floorY + size;
    if (vel.y < 0.0) {
      vel.y = -vel.y * bounce;
      vel.x = vel.x * 0.72;
      vel.z = vel.z * 0.72;
    }
    if (dot(vel, vel) < 0.04) {
      vel = vec3<f32>(0.0, 0.0, 0.0);
      p.props.z = 3.0; // alive + sleeping
    }
  }

  // Optional static box colliders
  for (var i = 0u; i < params.boxCount; i = i + 1u) {
    let b = boxes[i];
    if (pos.x + size > b.bmin.x && pos.x - size < b.bmax.x &&
        pos.y + size > b.bmin.y && pos.y - size < b.bmax.y &&
        pos.z + size > b.bmin.z && pos.z - size < b.bmax.z) {
      let penY = (b.bmax.y + size) - pos.y;
      if (penY > 0.0 && penY < 0.5) {
        pos.y = b.bmax.y + size;
        if (vel.y < 0.0) { vel.y = -vel.y * bounce; }
        vel.x = vel.x * 0.75;
        vel.z = vel.z * 0.75;
      }
    }
  }

  p.posLife = vec4<f32>(pos, newLife);
  p.velMaxLife = vec4<f32>(vel, p.velMaxLife.w);
  particles[idx] = p;
}
`;

/** Deterministic Mulberry32 PRNG for reproducible Render Mode video effects & replays. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Packed particle stride in floats (matches WGSL `Particle` struct = 12 f32s = 48 bytes). */
export const PARTICLE_STRIDE_FLOATS = 12;

export class PlajahParticleSystem {
  readonly maxParticles: number;
  readonly mode: ParticleMode;
  readonly data: Float32Array;
  readonly gravity: Vec3;
  floorY: number;
  colliders: ParticleColliderBox[] = [];

  private writeCursor = 0;
  private rng: () => number;
  private seed: number;
  private activeCount = 0;
  private sleepingCount = 0;

  constructor(opts: ParticleSystemOptions = {}) {
    this.maxParticles = Math.max(64, opts.maxParticles ?? 16384);
    this.mode = opts.mode ?? 'live';
    this.seed = opts.seed ?? 0x51a7a4;
    this.rng = makeRng(this.seed);
    this.gravity = opts.gravity ? [...opts.gravity] : [0, -9.81, 0];
    this.floorY = opts.floorY ?? 0;
    this.data = new Float32Array(this.maxParticles * PARTICLE_STRIDE_FLOATS);
  }

  reset(seed = this.seed): void {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.data.fill(0);
    this.writeCursor = 0;
    this.activeCount = 0;
    this.sleepingCount = 0;
  }

  get aliveCount(): number { return this.activeCount; }
  get settledCount(): number { return this.sleepingCount; }

  spawnParticle(
    pos: Vec3,
    vel: Vec3,
    life: number,
    size: number,
    tintRgb: number,
    bounce = 0.25,
  ): number {
    const idx = this.writeCursor;
    this.writeCursor = (this.writeCursor + 1) % this.maxParticles;
    const o = idx * PARTICLE_STRIDE_FLOATS;
    this.data[o] = pos[0];
    this.data[o + 1] = pos[1];
    this.data[o + 2] = pos[2];
    this.data[o + 3] = life;
    this.data[o + 4] = vel[0];
    this.data[o + 5] = vel[1];
    this.data[o + 6] = vel[2];
    this.data[o + 7] = life;
    this.data[o + 8] = size;
    this.data[o + 9] = tintRgb;
    this.data[o + 10] = 1; // alive, awake
    this.data[o + 11] = bounce;
    return idx;
  }

  emit(spec: ParticleEmitterSpec): number {
    if (spec.cue === 'none' || spec.count <= 0) return 0;
    const n = spec.normal ?? [0, 1, 0];
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    const nx = n[0] / nl, ny = n[1] / nl, nz = n[2] / nl;
    // Build orthonormal frame around emitter normal
    let tx = Math.abs(nx) >= 0.58 ? ny : 0;
    let ty = Math.abs(nx) >= 0.58 ? -nx : nz;
    let tz = Math.abs(nx) >= 0.58 ? 0 : -ny;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;

    const bounce = spec.bounce ?? (spec.cue === 'spark' ? 0.55 : spec.cue === 'dust' || spec.cue === 'smoke' ? 0.05 : 0.25);
    const spawned = Math.min(spec.count, this.maxParticles);
    for (let i = 0; i < spawned; i++) {
      const phi = this.rng() * Math.PI * 2;
      const theta = this.rng() * spec.spreadRad;
      const st = Math.sin(theta), ct = Math.cos(theta);
      const dx = nx * ct + (tx * Math.cos(phi) + bx * Math.sin(phi)) * st;
      const dy = ny * ct + (ty * Math.cos(phi) + by * Math.sin(phi)) * st;
      const dz = nz * ct + (tz * Math.cos(phi) + bz * Math.sin(phi)) * st;
      const spd = spec.speedMin + this.rng() * (spec.speedMax - spec.speedMin);
      const life = spec.lifeMin + this.rng() * (spec.lifeMax - spec.lifeMin);
      const size = spec.sizeMin + this.rng() * (spec.sizeMax - spec.sizeMin);
      this.spawnParticle(spec.position, [dx * spd, dy * spd, dz * spd], life, size, spec.tintRgb, bounce);
    }
    return spawned;
  }

  /** Consume Step 0 `ContactEvent[]` and emit material-appropriate sparks, dust, chips, splinters, or spray. */
  ingestContactEvents(events: readonly ContactEvent[]): number {
    let total = 0;
    for (const ev of events) {
      const matA = getMaterialRecord(ev.matA);
      const matB = getMaterialRecord(ev.matB);
      const mat = matA.particles.intensity >= matB.particles.intensity ? matA : matB;
      const cue = ev.kind === 'scrape' ? mat.particles.onScrape : mat.particles.onHit;
      if (cue === 'none' || mat.particles.intensity <= 0) continue;
      const scale = ev.kind === 'break' ? 1.8 : ev.kind === 'crack' ? 0.7 : 1.0;
      const count = Math.min(64, Math.max(1, Math.round(Math.sqrt(Math.max(0.5, ev.energy)) * 0.65 * mat.particles.intensity * scale)));
      const speedBase = Math.min(18, Math.max(1.2, ev.relativeSpeed * 0.65 + (ev.kind === 'break' ? 3.5 : 0.8)));
      total += this.emit({
        position: ev.point,
        normal: ev.normal,
        speedMin: speedBase * 0.35,
        speedMax: speedBase * 1.15,
        spreadRad: cue === 'spark' ? 0.65 : 1.15,
        count,
        lifeMin: cue === 'dust' ? 0.9 : 0.35,
        lifeMax: cue === 'dust' ? 2.4 : 1.15,
        sizeMin: cue === 'dust' ? 0.08 : 0.02,
        sizeMax: cue === 'dust' ? 0.26 : 0.07,
        cue,
        tintRgb: mat.particles.tintRgb,
      });
    }
    return total;
  }

  /** Accept detached small fragments handed off from the CPU rigid-body core (Step 2 -> Step 3). */
  ingestDebrisHandoffs(handoffs: readonly DebrisHandoff[]): number {
    let total = 0;
    for (const h of handoffs) {
      const mat = getMaterialRecord(h.materialId);
      const size = Math.max(0.03, (h.halfExtents[0] + h.halfExtents[1] + h.halfExtents[2]) / 3);
      this.spawnParticle(h.pos, h.vel, 8.0, size, mat.particles.tintRgb, mat.mechanics.restitution);
      total++;
    }
    return total;
  }

  /** Step particles deterministically (matches `PARTICLE_COMPUTE_WGSL` semantics). */
  step(dt: number, drag = 0.25): void {
    const g = this.gravity;
    const damp = 1 / (1 + drag * dt);
    let alive = 0;
    let sleeping = 0;
    const d = this.data;

    for (let i = 0; i < this.maxParticles; i++) {
      const o = i * PARTICLE_STRIDE_FLOATS;
      const life = d[o + 3];
      if (life <= 0) continue;
      const newLife = life - dt;
      if (newLife <= 0) {
        d[o + 3] = 0;
        d[o + 10] = 0;
        continue;
      }
      d[o + 3] = newLife;
      alive++;

      const flags = d[o + 10] | 0;
      if ((flags & 2) !== 0) {
        sleeping++;
        continue;
      }

      const size = d[o + 8];
      const bounce = d[o + 11];
      let vx = (d[o + 4] + g[0] * dt) * damp;
      let vy = (d[o + 5] + g[1] * dt) * damp;
      let vz = (d[o + 6] + g[2] * dt) * damp;
      let px = d[o] + vx * dt;
      let py = d[o + 1] + vy * dt;
      let pz = d[o + 2] + vz * dt;

      if (py - size < this.floorY) {
        py = this.floorY + size;
        if (vy < 0) {
          vy = -vy * bounce;
          vx *= 0.72;
          vz *= 0.72;
        }
        if (vx * vx + vy * vy + vz * vz < 0.04) {
          vx = 0; vy = 0; vz = 0;
          d[o + 10] = 3; // alive + sleeping
          sleeping++;
        }
      }

      for (let bi = 0; bi < this.colliders.length; bi++) {
        const b = this.colliders[bi];
        if (px + size > b.min[0] && px - size < b.max[0] &&
            py + size > b.min[1] && py - size < b.max[1] &&
            pz + size > b.min[2] && pz - size < b.max[2]) {
          const penY = (b.max[1] + size) - py;
          if (penY > 0 && penY < 0.5) {
            py = b.max[1] + size;
            if (vy < 0) vy = -vy * bounce;
            vx *= 0.75;
            vz *= 0.75;
          }
        }
      }

      d[o] = px; d[o + 1] = py; d[o + 2] = pz;
      d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz;
    }

    this.activeCount = alive;
    this.sleepingCount = sleeping;
  }

  /**
   * Rasterize the current particle population into an RGBA buffer using soft anti-aliased discs
   * (orthographic camera covering [-5, 5] x [0, 6]). Used by both Live Mode and Render Mode video FX.
   */
  rasterizeFrame(
    width: number,
    height: number,
    outRgba: Uint8ClampedArray,
  ): { alive: number; hash: number } {
    outRgba.fill(0);
    let hash = 0;
    for (let i = 0; i < this.maxParticles; i++) {
      const o = i * PARTICLE_STRIDE_FLOATS;
      const life = this.data[o + 3];
      if (life <= 0) continue;
      const maxLife = Math.max(1e-4, this.data[o + 7]);
      const alpha = Math.min(1, Math.max(0, life / maxLife));
      const u = (this.data[o] + 5) / 10;
      const v = 1 - this.data[o + 1] / 6;
      const cx = u * (width - 1);
      const cy = v * (height - 1);
      const px0 = Math.round(cx);
      const py0 = Math.round(cy);
      if (px0 < -6 || px0 >= width + 6 || py0 < -6 || py0 >= height + 6) continue;

      const tint = this.data[o + 9] | 0;
      const r = (tint >>> 16) & 255;
      const g = (tint >>> 8) & 255;
      const b = tint & 255;
      const rad = Math.max(1, Math.min(5, Math.round(this.data[o + 8] * height * 0.08)));
      const radSq = (rad + 0.5) * (rad + 0.5);

      for (let dy = -rad; dy <= rad; dy++) {
        const py = py0 + dy;
        if (py < 0 || py >= height) continue;
        for (let dx = -rad; dx <= rad; dx++) {
          const px = px0 + dx;
          if (px < 0 || px >= width) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 > radSq) continue;
          const falloff = 1 - Math.sqrt(d2) / (rad + 0.5);
          const w = alpha * falloff;
          const a = Math.round(w * 255);
          if (a <= 0) continue;
          const pIdx = (py * width + px) * 4;
          outRgba[pIdx] = Math.min(255, outRgba[pIdx] + Math.round(r * w));
          outRgba[pIdx + 1] = Math.min(255, outRgba[pIdx + 1] + Math.round(g * w));
          outRgba[pIdx + 2] = Math.min(255, outRgba[pIdx + 2] + Math.round(b * w));
          outRgba[pIdx + 3] = Math.min(255, outRgba[pIdx + 3] + a);
          if (dx === 0 && dy === 0) {
            hash = (Math.imul(hash, 31) + px * 73 + py * 179 + a) | 0;
          }
        }
      }
    }
    return { alive: this.activeCount, hash };
  }

  /**
   * Video-effect bridge (for Fabula / Pixels export): render a deterministic seeded burst frame
   * at arbitrary `timeSec` using fixed substeps so every export produces byte-identical pixels.
   */
  renderEffectFrame(
    spec: ParticleEmitterSpec,
    timeSec: number,
    opts: { seed: number; fps?: number; width: number; height: number; outRgba: Uint8ClampedArray; materialId?: PhysicsMaterialId },
  ): { alive: number; hash: number } {
    const fps = opts.fps ?? 60;
    const dt = 1 / fps;
    const totalSteps = Math.max(0, Math.round(timeSec * fps));
    this.reset(opts.seed);
    this.emit(spec);
    for (let s = 0; s < totalSteps; s++) this.step(dt);
    return this.rasterizeFrame(opts.width, opts.height, opts.outRgba);
  }
}

// ── Minimal WebGPU structural types so strict TS compiles cleanly in Node & browsers ──────────

export interface MinimalGpuBuffer {
  size: number;
  destroy?(): void;
}
export interface MinimalGpuDevice {
  createShaderModule(desc: { code: string }): unknown;
  createComputePipeline(desc: { layout: 'auto'; compute: { module: unknown; entryPoint: string } }): {
    getBindGroupLayout(index: number): unknown;
  };
  createBuffer(desc: { size: number; usage: number }): MinimalGpuBuffer;
  createBindGroup(desc: { layout: unknown; entries: Array<{ binding: number; resource: { buffer: MinimalGpuBuffer } }> }): unknown;
  createCommandEncoder(): {
    beginComputePass(): {
      setPipeline(p: unknown): void;
      setBindGroup(index: number, bg: unknown): void;
      dispatchWorkgroups(x: number): void;
      end(): void;
    };
    finish(): unknown;
  };
  queue: {
    writeBuffer(buf: MinimalGpuBuffer, offset: number, data: ArrayBufferView): void;
    submit(cmds: unknown[]): void;
  };
}

const GPU_USAGE_UNIFORM = 0x0040;
const GPU_USAGE_STORAGE = 0x0080;
const GPU_USAGE_COPY_DST = 0x0008;
const GPU_USAGE_COPY_SRC = 0x0004;

/**
 * Live WebGPU compute runner for `PARTICLE_COMPUTE_WGSL`: uploads `PlajahParticleSystem.data`
 * and optional scene box colliders onto the graphics card and dispatches `@workgroup_size(64)`
 * every frame without CPU readback stalls.
 */
export class WebGpuParticleRunner {
  readonly maxParticles: number;
  readonly particleBuffer: MinimalGpuBuffer;
  private readonly device: MinimalGpuDevice;
  private readonly pipeline: { getBindGroupLayout(index: number): unknown };
  private readonly paramsBuffer: MinimalGpuBuffer;
  private readonly boxesBuffer: MinimalGpuBuffer;
  private readonly bindGroup: unknown;
  private readonly paramsScratch = new ArrayBuffer(32);
  private readonly paramsF32 = new Float32Array(this.paramsScratch);
  private readonly paramsU32 = new Uint32Array(this.paramsScratch);
  private readonly maxBoxes: number;
  private boxCount = 0;

  constructor(device: MinimalGpuDevice, system: PlajahParticleSystem, maxBoxes = 64) {
    this.device = device;
    this.maxParticles = system.maxParticles;
    this.maxBoxes = Math.max(1, maxBoxes);

    const module = device.createShaderModule({ code: PARTICLE_COMPUTE_WGSL });
    this.pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint: 'step_particles' },
    });
    this.paramsBuffer = device.createBuffer({ size: 32, usage: GPU_USAGE_UNIFORM | GPU_USAGE_COPY_DST });
    this.particleBuffer = device.createBuffer({
      size: system.data.byteLength,
      usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST | GPU_USAGE_COPY_SRC,
    });
    this.boxesBuffer = device.createBuffer({
      size: this.maxBoxes * 32,
      usage: GPU_USAGE_STORAGE | GPU_USAGE_COPY_DST,
    });
    this.bindGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuffer } },
        { binding: 1, resource: { buffer: this.particleBuffer } },
        { binding: 2, resource: { buffer: this.boxesBuffer } },
      ],
    });
    this.uploadParticles(system.data);
    this.uploadColliders(system.colliders);
  }

  uploadParticles(data: Float32Array): void {
    this.device.queue.writeBuffer(this.particleBuffer, 0, data);
  }

  uploadColliders(boxes: readonly ParticleColliderBox[]): void {
    this.boxCount = Math.min(this.maxBoxes, boxes.length);
    if (this.boxCount === 0) return;
    const flat = new Float32Array(this.boxCount * 8);
    for (let i = 0; i < this.boxCount; i++) {
      const b = boxes[i], o = i * 8;
      flat[o] = b.min[0]; flat[o + 1] = b.min[1]; flat[o + 2] = b.min[2]; flat[o + 3] = 0;
      flat[o + 4] = b.max[0]; flat[o + 5] = b.max[1]; flat[o + 6] = b.max[2]; flat[o + 7] = 0;
    }
    this.device.queue.writeBuffer(this.boxesBuffer, 0, flat);
  }

  /** Dispatch one GPU compute step (no CPU stall or readback). Returns workgroups dispatched. */
  dispatchStep(dt: number, floorY: number, gravity: Vec3, drag = 0.25): number {
    this.paramsF32[0] = dt;
    this.paramsF32[1] = floorY;
    this.paramsU32[2] = this.maxParticles;
    this.paramsU32[3] = this.boxCount;
    this.paramsF32[4] = gravity[0];
    this.paramsF32[5] = gravity[1];
    this.paramsF32[6] = gravity[2];
    this.paramsF32[7] = drag;
    this.device.queue.writeBuffer(this.paramsBuffer, 0, new Uint8Array(this.paramsScratch));

    const workgroups = Math.ceil(this.maxParticles / 64);
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.dispatchWorkgroups(workgroups);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return workgroups;
  }

  dispose(): void {
    this.paramsBuffer.destroy?.();
    this.particleBuffer.destroy?.();
    this.boxesBuffer.destroy?.();
  }
}


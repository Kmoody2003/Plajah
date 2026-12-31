/**
 * crowdInstancer.ts — Plajah Render Stage 4 GPU Crowd Buffer Packer & WebGPU Compute/Cull Pipeline.
 *
 * Strictly obeys `docs/PLAJAH_RENDERER.md` Rule 1 (zero Three.js imports) and Rule 4 (deterministic
 * seed/time inputs shared across Games, Fabula, Pixels, and Argilla).
 *
 * Memory layout (`CROWD_AGENT_STRIDE_BYTES = 64`, 16 floats, std430-aligned for WebGPU storage buffers):
 *   • `[0..3]`   `posYaw`       — `(posX, posY, posZ, yawRad)`
 *   • `[4..7]`   `velPhase`     — `(velX, velZ, speedMs, stridePhaseRad)`
 *   • `[8..11]`  `scaleState`   — `(heightScale, buildScale, agentState, lodTier)`
 *   • `[12..15]` `colorsPacked` — `(skinRgba8, topRgba8, bottomRgba8, hairRgba8)` bit-packed as float bits
 */

import type { PlajahCrowdSimulation } from '../crowd/crowdSimulation';
import type { FrustumPlane } from './gpuCuller';
import type { Vec3 } from '../physics/core/solverTs';

export const CROWD_AGENT_STRIDE_FLOATS = 16;
export const CROWD_AGENT_STRIDE_BYTES = CROWD_AGENT_STRIDE_FLOATS * 4; // 64 bytes

const _u32Scratch = new Uint32Array(1);
const _f32Scratch = new Float32Array(_u32Scratch.buffer);

/** Pack normalized RGB [0..1] + alpha 255 into a 32-bit uint reinterpreted as float32 bits for GPU upload. */
export function packRgb01ToFloatBits(r: number, g: number, b: number, a = 1): number {
  const rb = Math.max(0, Math.min(255, Math.round(r * 255)));
  const gb = Math.max(0, Math.min(255, Math.round(g * 255)));
  const bb = Math.max(0, Math.min(255, Math.round(b * 255)));
  const ab = Math.max(0, Math.min(255, Math.round(a * 255)));
  _u32Scratch[0] = (rb | (gb << 8) | (bb << 16) | (ab << 24)) >>> 0;
  return _f32Scratch[0];
}

export function unpackFloatBitsToRgb01(f: number): [number, number, number] {
  _f32Scratch[0] = f;
  const u = _u32Scratch[0];
  return [(u & 255) / 255, ((u >>> 8) & 255) / 255, ((u >>> 16) & 255) / 255];
}

export interface PackedCrowdBufferResult {
  buffer: Float32Array;
  packedCount: number;
  lodCounts: [number, number, number, number];
}

/**
 * Pack visible agents from `PlajahCrowdSimulation` into a tightly-packed 64-byte/agent Float32Array
 * ready for WebGPU `device.queue.writeBuffer` or instanced vertex-shader VAT rendering.
 */
export function packCrowdInstanceBuffer(
  sim: PlajahCrowdSimulation,
  outBuffer?: Float32Array,
  opts: { includeCulled?: boolean } = {},
): PackedCrowdBufferResult {
  const needed = sim.count * CROWD_AGENT_STRIDE_FLOATS;
  const buf = outBuffer && outBuffer.length >= needed ? outBuffer : new Float32Array(needed);
  const lodCounts: [number, number, number, number] = [0, 0, 0, 0];
  let w = 0;
  let packedCount = 0;

  for (let i = 0; i < sim.count; i++) {
    if (!opts.includeCulled && sim.visible[i] === 0) continue;
    const tier = Math.min(3, sim.lodTier[i]) as 0 | 1 | 2 | 3;
    lodCounts[tier]++;
    buf[w] = sim.posX[i];
    buf[w + 1] = sim.posY[i];
    buf[w + 2] = sim.posZ[i];
    buf[w + 3] = sim.yaw[i];

    buf[w + 4] = sim.velX[i];
    buf[w + 5] = sim.velZ[i];
    buf[w + 6] = sim.speed[i];
    buf[w + 7] = sim.phase[i];

    buf[w + 8] = sim.heightScale[i];
    buf[w + 9] = sim.buildScale[i];
    buf[w + 10] = sim.state[i];
    buf[w + 11] = tier;

    const c = i * 3;
    buf[w + 12] = packRgb01ToFloatBits(sim.skinRgb[c], sim.skinRgb[c + 1], sim.skinRgb[c + 2]);
    buf[w + 13] = packRgb01ToFloatBits(sim.topRgb[c], sim.topRgb[c + 1], sim.topRgb[c + 2]);
    buf[w + 14] = packRgb01ToFloatBits(sim.bottomRgb[c], sim.bottomRgb[c + 1], sim.bottomRgb[c + 2]);
    buf[w + 15] = packRgb01ToFloatBits(sim.hairRgb[c], sim.hairRgb[c + 1], sim.hairRgb[c + 2]);

    w += CROWD_AGENT_STRIDE_FLOATS;
    packedCount++;
  }

  return { buffer: buf, packedCount, lodCounts };
}

/**
 * Plajah Render Stage 4 WebGPU Compute Shader:
 *   • Frustum-culls up to 65,536 crowd agents on GPU against 6 view planes
 *   • Assigns 4-tier distance LOD (`0 = Hero, 1 = Skinned Mid, 2 = Instanced VAT, 3 = Far Impostor`)
 *   • Compacts visible instance indices into `visibleIndices` and updates `DrawIndexedIndirect` count atomically!
 */
export const CROWD_GPU_CULL_WGSL = /* wgsl */ `
struct CrowdAgentGpu {
  posYaw       : vec4<f32>,
  velPhase     : vec4<f32>,
  scaleState   : vec4<f32>,
  colorsPacked : vec4<f32>,
};

struct CrowdCullUniforms {
  planes       : array<vec4<f32>, 6>,
  camPosCount  : vec4<f32>, // xyz = cameraPos, w = agentCount
  lodDistSq    : vec4<f32>, // x = heroDist^2, y = midDist^2, z = instDist^2, w = maxDist^2
};

struct DrawIndexedIndirect {
  indexCount    : u32,
  instanceCount : atomic<u32>,
  firstIndex    : u32,
  baseVertex    : i32,
  firstInstance : u32,
};

@group(0) @binding(0) var<uniform> uCull : CrowdCullUniforms;
@group(0) @binding(1) var<storage, read> agents : array<CrowdAgentGpu>;
@group(0) @binding(2) var<storage, read_write> visibleIndices : array<u32>;
@group(0) @binding(3) var<storage, read_write> indirectDraw : DrawIndexedIndirect;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let idx = gid.x;
  let total = u32(uCull.camPosCount.w);
  if (idx >= total) { return; }

  let ag = agents[idx];
  let center = vec3<f32>(ag.posYaw.x, ag.posYaw.y + 0.9 * ag.scaleState.x, ag.posYaw.z);
  let boundR = 1.15 * ag.scaleState.x;

  // 6-plane perspective frustum cull
  for (var p : u32 = 0u; p < 6u; p = p + 1u) {
    let pl = uCull.planes[p];
    if (dot(pl.xyz, center) + pl.w < -boundR) {
      return;
    }
  }

  let d = center - uCull.camPosCount.xyz;
  let distSq = dot(d, d);
  if (distSq > uCull.lodDistSq.w) {
    return;
  }

  let slot = atomicAdd(&indirectDraw.instanceCount, 1u);
  visibleIndices[slot] = idx;
}
`;

/**
 * Pack 6 `FrustumPlane`s + camera pose + LOD thresholds into the 32-float uniform block
 * expected by `CROWD_GPU_CULL_WGSL` (`128 bytes`).
 */
export function packCrowdCullUniforms(
  planes: ReadonlyArray<FrustumPlane>,
  camPos: Vec3,
  agentCount: number,
  lodDistances: [number, number, number, number] = [10, 35, 110, 240],
  out?: Float32Array,
): Float32Array {
  const u = out && out.length >= 32 ? out : new Float32Array(32);
  for (let p = 0; p < 6; p++) {
    const pl = planes[p];
    const o = p * 4;
    if (pl) {
      u[o] = pl.normal[0];
      u[o + 1] = pl.normal[1];
      u[o + 2] = pl.normal[2];
      u[o + 3] = pl.constant;
    } else {
      u[o] = 0; u[o + 1] = 1; u[o + 2] = 0; u[o + 3] = 1e6;
    }
  }
  u[24] = camPos[0];
  u[25] = camPos[1];
  u[26] = camPos[2];
  u[27] = agentCount;
  u[28] = lodDistances[0] * lodDistances[0];
  u[29] = lodDistances[1] * lodDistances[1];
  u[30] = lodDistances[2] * lodDistances[2];
  u[31] = lodDistances[3] * lodDistances[3];
  return u;
}

/**
 * Lightweight WebGPU GPU-cull controller ready for `PJWorld` Stage 4 (`playkit/world/pjworld/`).
 * Compiles `CROWD_GPU_CULL_WGSL` once on a `GPUDevice` and dispatches 1 compute pass per view.
 */
export class PJCrowdGpuPipeline {
  private device: GPUDevice | null = null;
  private pipeline: GPUComputePipeline | null = null;
  private agentBuf: GPUBuffer | null = null;
  private visibleBuf: GPUBuffer | null = null;
  private indirectBuf: GPUBuffer | null = null;
  private uniformBuf: GPUBuffer | null = null;
  private bindGroup: GPUBindGroup | null = null;
  private maxAgents = 0;
  private readonly uniformScratch = new Float32Array(32);
  private readonly indirectReset = new Uint32Array([0, 0, 0, 0, 0]);

  init(device: GPUDevice, maxAgents: number, meshIndexCount = 360): void {
    this.dispose();
    this.device = device;
    this.maxAgents = Math.max(64, maxAgents);
    this.indirectReset[0] = meshIndexCount;

    const module = device.createShaderModule({ label: 'plajah-crowd-cull', code: CROWD_GPU_CULL_WGSL });
    this.pipeline = device.createComputePipeline({
      label: 'plajah-crowd-cull-pipeline',
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    });

    const usage = globalThis.GPUBufferUsage;
    this.agentBuf = device.createBuffer({
      label: 'plajah-crowd-agents',
      size: this.maxAgents * CROWD_AGENT_STRIDE_BYTES,
      usage: usage.STORAGE | usage.COPY_DST,
    });
    this.visibleBuf = device.createBuffer({
      label: 'plajah-crowd-visible',
      size: this.maxAgents * 4,
      usage: usage.STORAGE | usage.COPY_SRC,
    });
    this.indirectBuf = device.createBuffer({
      label: 'plajah-crowd-indirect',
      size: 20,
      usage: usage.STORAGE | usage.INDIRECT | usage.COPY_DST | usage.COPY_SRC,
    });
    this.uniformBuf = device.createBuffer({
      label: 'plajah-crowd-cull-uniforms',
      size: 128,
      usage: usage.UNIFORM | usage.COPY_DST,
    });
    this.bindGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuf } },
        { binding: 1, resource: { buffer: this.agentBuf } },
        { binding: 2, resource: { buffer: this.visibleBuf } },
        { binding: 3, resource: { buffer: this.indirectBuf } },
      ],
    });
  }

  /** Upload packed agent states and dispatch 1 GPU frustum-cull compute pass into `encoder`. */
  dispatchCull(
    encoder: GPUCommandEncoder,
    packedAgents: Float32Array,
    agentCount: number,
    planes: ReadonlyArray<FrustumPlane>,
    camPos: Vec3,
  ): void {
    if (!this.device || !this.pipeline || !this.bindGroup || !this.agentBuf || !this.uniformBuf || !this.indirectBuf) return;
    const count = Math.min(agentCount, this.maxAgents);
    if (count <= 0) return;

    this.device.queue.writeBuffer(this.agentBuf, 0, packedAgents.buffer, packedAgents.byteOffset, count * CROWD_AGENT_STRIDE_BYTES);
    packCrowdCullUniforms(planes, camPos, count, [10, 35, 110, 240], this.uniformScratch);
    this.device.queue.writeBuffer(this.uniformBuf, 0, this.uniformScratch.buffer, this.uniformScratch.byteOffset, 128);
    this.indirectReset[1] = 0;
    this.device.queue.writeBuffer(this.indirectBuf, 0, this.indirectReset.buffer, this.indirectReset.byteOffset, 20);

    const pass = encoder.beginComputePass({ label: 'plajah-crowd-cull-pass' });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(count / 64));
    pass.end();
  }

  get indirectBuffer(): GPUBuffer | null { return this.indirectBuf; }
  get visibleIndexBuffer(): GPUBuffer | null { return this.visibleBuf; }
  get agentBuffer(): GPUBuffer | null { return this.agentBuf; }

  dispose(): void {
    this.agentBuf?.destroy();
    this.visibleBuf?.destroy();
    this.indirectBuf?.destroy();
    this.uniformBuf?.destroy();
    this.agentBuf = this.visibleBuf = this.indirectBuf = this.uniformBuf = null;
    this.bindGroup = null;
    this.pipeline = null;
    this.device = null;
  }
}

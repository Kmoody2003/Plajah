/**
 * characterPhysicsBridge.ts — integrates the Plajah Physics Core (`playkit/physics/core/`)
 * Rust WASM SIMD + deterministic TypeScript soft-physics solvers (`CoreFleshLike`, `CoreHairLike`,
 * `CoreClothLike`) and the calibrated biomechanical NPU/CPU micro-MLP (`PhysicsNpuPredictor`)
 * directly into Plajah's Character Rigger and live game runtimes.
 *
 * Design goals:
 *   • Zero per-frame heap allocations in the hot `step()` loop (pre-allocated TypedArray buffers)
 *   • Seamless WASM SIMD acceleration with automatic 1:1 deterministic TypeScript fallback
 *   • Anatomical 9-region viscoelastic flesh calibration from `SoftTissueBiomechanics`
 *     (cup size, bra support bounce reduction, male pectorals, belly, glutes, thighs, calves)
 *   • Ground-reaction heel-strike shockwave propagation through `CoreFleshLike.injectShockwave()`
 *   • Coupled pose-to-muscle-flesh NPU/MLP prediction gated by honest RMSE & latency benchmark
 *   • Direct integration with `CharacterQualityGovernor` (`full` / `reduced` / `frozen` LOD)
 */

import {
  createCoreClothSim,
  createCoreFleshSystem,
  createCoreHairSim,
  type CapsuleColliderSpec,
  type CoreClothLike,
  type CoreFleshLike,
  type CoreHairLike,
  type SoftLod,
} from '../physics/core/soft';
import {
  initPhysicsWasmSync,
  physicsWasmLive,
  physicsWasmReady,
} from '../physics/core/wasmHost';
import {
  PhysicsNpuPredictor,
  type FleshPosePrediction,
  type NpuExecBackend,
  type PoseFleshFeatures,
} from '../physics/core/npuPredict';
import type { Quat, Vec3 } from '../physics/core/solverTs';
import type { SoftTissueBiomechanics } from './humanPhysiology';

export const FLESH_REGION_NAMES = [
  'chestL',
  'chestR',
  'belly',
  'gluteL',
  'gluteR',
  'thighL',
  'thighR',
  'calfL',
  'calfR',
] as const;

export type FleshRegionName = (typeof FLESH_REGION_NAMES)[number];

/** Anatomical bone-anchor offsets relative to pelvis center (meters, +Y up, +Z forward, +X left). */
const REGION_ANCHOR_OFFSETS: ReadonlyArray<readonly [number, number, number]> = [
  [0.095, 0.36, 0.115],   // chestL
  [-0.095, 0.36, 0.115],  // chestR
  [0.0, 0.12, 0.11],      // belly
  [0.09, -0.04, -0.11],   // gluteL
  [-0.09, -0.04, -0.11],  // gluteR
  [0.10, -0.26, 0.02],    // thighL
  [-0.10, -0.26, 0.02],   // thighR
  [0.095, -0.62, -0.03],  // calfL
  [-0.095, -0.62, -0.03], // calfR
];

export interface CharacterPhysicsBridgeOptions {
  biomechanics?: SoftTissueBiomechanics;
  forceBackend?: 'wasm' | 'ts';
  enableHair?: boolean;
  enableCloth?: boolean;
  hairStrands?: number;
  hairSegsPerStrand?: number;
  clothCols?: number;
  clothRows?: number;
}

export interface CharacterPhysicsStepInput {
  dt: number;
  bodyPos: Vec3;
  headPos: Vec3;
  headRot: Quat;
  camPos: Vec3;
  wind: Vec3;
  /** Optional explicit LOD override from `CharacterQualityGovernor` (cutscene forces `'full'`). */
  forcedLod?: SoftLod;
  /** Live joint flexions for coupled biomechanical NPU/MLP flesh & muscle prediction. */
  poseFeatures?: PoseFleshFeatures;
  /** Optional vertical body velocity/bob offset for realistic inertial excitation. */
  pelvisBobY?: number;
  /** Optional gait phase (rad) for realistic asymmetric limb-anchor motion. */
  gaitPhase?: number;
  /** Optional locomotion intensity (0 idle .. 1 sprint) to excite leg/hip bone anchors. */
  locomotionAmp?: number;
}

export interface CharacterPhysicsTelemetry {
  backend: 'wasm' | 'ts';
  npuBackend: NpuExecBackend;
  npuFleshEnabled: boolean;
  npuGainSummary: string;
  fleshLod: SoftLod;
  hairLod: SoftLod;
  clothLod: SoftLod;
  stepMs: number;
  peakFleshMm: number;
  peakHairSwingMm: number;
  peakClothSwingMm: number;
  /** Interleaved xyz displacements for the 9 anatomical flesh regions (meters). */
  fleshDisplacements: Float32Array;
  predictedMuscles: FleshPosePrediction;
}

const DEFAULT_POSE_FEATURES: PoseFleshFeatures = {
  elbowFlex: 0.12,
  kneeFlex: 0.08,
  hipFlex: 0.08,
  spineTwist: 0.02,
  shoulderLift: 0.06,
  anklePlant: 0.10,
  strideSpeedNorm: 0.0,
  muscleTone: 0.50,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Derive continuous biomechanical joint features for Claude's `PhysicsNpuPredictor`
 * from live locomotion, gait force, physique, and acting tension.
 */
export function derivePoseFleshFeatures(params: {
  motion: 'still' | 'walk' | 'run' | 'jump';
  phase: number;
  gaitForce: number;
  muscleTone: number;
  exertion: number;
  manualFlex?: number;
  actingTension?: number;
}): PoseFleshFeatures {
  const { motion, phase, gaitForce, muscleTone, exertion } = params;
  const manual = clamp01(params.manualFlex ?? 0);
  const act = clamp01(params.actingTension ?? 0);
  const f = Math.max(0.5, Math.min(1.8, gaitForce));
  const s = Math.abs(Math.sin(phase));
  const c = Math.abs(Math.cos(phase));

  if (motion === 'still') {
    return {
      elbowFlex: clamp01(0.10 + manual * 0.78 + act * 0.22),
      kneeFlex: clamp01(0.05 + manual * 0.45 + act * 0.08),
      hipFlex: clamp01(0.06 + manual * 0.40 + act * 0.12),
      spineTwist: clamp01(0.04 + manual * 0.35 + act * 0.30),
      shoulderLift: clamp01(0.06 + manual * 0.72 + act * 0.38),
      anklePlant: clamp01(0.12 + manual * 0.42 + exertion * 0.18),
      strideSpeedNorm: clamp01(exertion * 0.20),
      muscleTone: clamp01(muscleTone),
    };
  }

  const isRun = motion === 'run';
  const isJump = motion === 'jump';
  const baseDrive = isRun ? 0.85 : isJump ? 0.92 : 0.48;

  return {
    elbowFlex: clamp01((isRun ? 0.72 : 0.30) * f + s * 0.18 + manual * 0.35),
    kneeFlex: clamp01((baseDrive * 0.72 + s * 0.28) * Math.min(1.2, f) + manual * 0.20),
    hipFlex: clamp01((baseDrive * 0.74 + c * 0.26) * Math.min(1.2, f) + manual * 0.18),
    spineTwist: clamp01((isRun ? 0.52 : 0.28) * s + act * 0.18),
    shoulderLift: clamp01((isRun ? 0.42 : 0.18) + c * 0.16 + act * 0.22 + manual * 0.32),
    anklePlant: clamp01((baseDrive * 0.78 + c * 0.24) * Math.min(1.2, f)),
    strideSpeedNorm: clamp01(isRun ? 0.92 : isJump ? 0.78 : 0.42),
    muscleTone: clamp01(muscleTone),
  };
}

/** Build rest points for a crown of articulated hair strands in head-local space. */
function buildHairCrownRestPoints(strands: number, segs: number): Float32Array {
  const pts = new Float32Array(strands * segs * 3);
  const skullR = 0.092;
  const strandLen = 0.26;
  for (let s = 0; s < strands; s++) {
    // Distribute around rear & lateral crown (skip face opening)
    const u = strands > 1 ? s / (strands - 1) : 0.5;
    const az = -Math.PI * 0.72 + u * Math.PI * 1.44; // sweeps left -> back -> right
    const rx = Math.sin(az) * skullR;
    const rz = -Math.cos(az) * skullR;
    const ry = 0.055 - Math.abs(u - 0.5) * 0.03;
    for (let j = 0; j < segs; j++) {
      const frac = j / Math.max(1, segs - 1);
      const o = (s * segs + j) * 3;
      const flare = 1 + frac * 0.22;
      pts[o] = rx * flare;
      pts[o + 1] = ry - frac * strandLen;
      pts[o + 2] = rz * flare - frac * 0.025;
    }
  }
  return pts;
}

/** Build a lightweight XPBD hem/cape cloth patch anchored at waist/shoulders for live wind & motion response. */
function buildHemClothGrid(cols: number, rows: number): {
  points: Float32Array;
  pins: Float32Array;
  maxDist: Float32Array;
} {
  const n = cols * rows;
  const points = new Float32Array(n * 3);
  const pins = new Float32Array(n);
  const maxDist = new Float32Array(n);
  const waistR = 0.17;
  const hemDrop = 0.36;
  for (let r = 0; r < rows; r++) {
    const v = r / Math.max(1, rows - 1);
    for (let c = 0; c < cols; c++) {
      const u = c / cols;
      const theta = u * Math.PI * 2;
      const rad = waistR + v * 0.055;
      const idx = r * cols + c;
      points[idx * 3] = Math.sin(theta) * rad;
      points[idx * 3 + 1] = 0.96 - v * hemDrop;
      points[idx * 3 + 2] = Math.cos(theta) * rad;
      pins[idx] = r === 0 ? 1 : 0;
      maxDist[idx] = r === 0 ? 0 : 0.04 + v * 0.18;
    }
  }
  return { points, pins, maxDist };
}

export class CharacterPhysicsBridge {
  private readonly forceBackend?: 'wasm' | 'ts';
  private readonly enableHair: boolean;
  private readonly enableCloth: boolean;
  private readonly hairStrands: number;
  private readonly hairSegs: number;
  private readonly clothCols: number;
  private readonly clothRows: number;

  private biomechanics?: SoftTissueBiomechanics;
  private flesh: CoreFleshLike;
  private hair: CoreHairLike | null = null;
  private cloth: CoreClothLike | null = null;
  private readonly npu = new PhysicsNpuPredictor();
  private npuGainSummary = 'NPU gate pending';
  private initialized = false;

  // Pre-allocated zero-GC buffers
  private readonly bonePositions = new Float32Array(FLESH_REGION_NAMES.length * 3);
  private readonly fleshDisplacements = new Float32Array(FLESH_REGION_NAMES.length * 3);
  private readonly hairPositions: Float32Array;
  private readonly hairRestPoints: Float32Array;
  private readonly clothAnchors: Float32Array;
  private readonly clothPositions: Float32Array;
  private readonly clothRestLocal: Float32Array;
  private readonly virtualCam: Vec3 = [0, 1.5, 1.0];
  private readonly headCapsules: CapsuleColliderSpec[] = [
    { a: [0, 1.62, 0], b: [0, 1.48, 0], radius: 0.095 },
    { a: [-0.14, 1.40, 0], b: [0.14, 1.40, 0], radius: 0.105 },
  ];
  private readonly bodyCapsules: CapsuleColliderSpec[] = [
    { a: [0, 1.02, 0], b: [0, 0.72, 0], radius: 0.145 },
    { a: [0.09, 0.78, 0], b: [0.09, 0.42, 0], radius: 0.085 },
    { a: [-0.09, 0.78, 0], b: [-0.09, 0.42, 0], radius: 0.085 },
  ];

  private lastFleshLod: SoftLod = 'full';
  private lastHairLod: SoftLod = 'full';
  private lastClothLod: SoftLod = 'full';
  private lastStepMs = 0;
  private lastPeakFleshMm = 0;
  private lastPeakHairSwingMm = 0;
  private lastPeakClothSwingMm = 0;
  private lastPredicted: FleshPosePrediction;
  private readonly telemetryView: CharacterPhysicsTelemetry;

  constructor(opts: CharacterPhysicsBridgeOptions = {}) {
    this.forceBackend = opts.forceBackend;
    this.enableHair = opts.enableHair ?? true;
    this.enableCloth = opts.enableCloth ?? true;
    this.hairStrands = Math.max(4, Math.min(24, opts.hairStrands ?? 10));
    this.hairSegs = Math.max(3, Math.min(8, opts.hairSegsPerStrand ?? 5));
    this.clothCols = Math.max(6, Math.min(16, opts.clothCols ?? 8));
    this.clothRows = Math.max(3, Math.min(8, opts.clothRows ?? 4));
    this.biomechanics = opts.biomechanics;

    this.hairRestPoints = buildHairCrownRestPoints(this.hairStrands, this.hairSegs);
    this.hairPositions = new Float32Array(this.hairStrands * this.hairSegs * 3);

    const clothDesc = buildHemClothGrid(this.clothCols, this.clothRows);
    this.clothRestLocal = clothDesc.points;
    this.clothAnchors = new Float32Array(clothDesc.points.length);
    this.clothPositions = new Float32Array(clothDesc.points.length);

    this.flesh = this.buildFlesh(opts.biomechanics);
    if (this.enableHair) this.hair = this.buildHair();
    if (this.enableCloth) this.cloth = this.buildCloth(clothDesc);

    this.lastPredicted = this.npu.predictFleshPoseShape(DEFAULT_POSE_FEATURES);
    this.telemetryView = {
      backend: this.flesh.backend,
      npuBackend: this.npu.activeBackend,
      npuFleshEnabled: this.npu.isFleshModelEnabled,
      npuGainSummary: this.npuGainSummary,
      fleshLod: this.lastFleshLod,
      hairLod: this.lastHairLod,
      clothLod: this.lastClothLod,
      stepMs: 0,
      peakFleshMm: 0,
      peakHairSwingMm: 0,
      peakClothSwingMm: 0,
      fleshDisplacements: this.fleshDisplacements,
      predictedMuscles: this.lastPredicted,
    };
  }

  private buildFlesh(bio?: SoftTissueBiomechanics): CoreFleshLike {
    const sim = createCoreFleshSystem(this.forceBackend);
    const breastHz = bio?.breastFreqHz ?? 4.6;
    const breastZeta = bio?.breastDamping ?? 0.36;
    const breastAmp = bio ? Math.max(0.08, Math.min(1.4, bio.breastAmplitudeScale)) : 0.45;
    const breastMax = bio?.chestMode === 'male_pectoral' ? 0.014 : 0.036;

    const bellyHz = bio?.bellyFreqHz ?? 3.8;
    const bellyZeta = bio?.bellyDamping ?? 0.45;
    const bellyAmp = bio ? Math.max(0.05, Math.min(1.2, bio.bellyAmplitudeScale)) : 0.28;

    const gluteHz = bio?.gluteFreqHz ?? 4.9;
    const gluteZeta = bio?.gluteDamping ?? 0.40;
    const gluteAmp = bio ? Math.max(0.10, Math.min(1.25, bio.gluteAmplitudeScale)) : 0.42;

    const thighHz = bio?.thighFreqHz ?? 5.6;
    const thighZeta = bio?.thighDamping ?? 0.42;
    const thighAmp = bio ? Math.max(0.08, Math.min(1.15, bio.thighAmplitudeScale)) : 0.36;

    const calfHz = bio?.calfFreqHz ?? 7.8;
    const calfZeta = bio?.calfDamping ?? 0.34;
    const calfAmp = bio ? Math.max(0.06, Math.min(1.0, bio.calfAmplitudeScale)) : 0.25;

    // 0: chestL, 1: chestR
    sim.addRegion({ hz: breastHz, zeta: breastZeta, maxSwing: breastMax, amount: breastAmp });
    sim.addRegion({ hz: breastHz * 1.015, zeta: breastZeta, maxSwing: breastMax, amount: breastAmp });
    // 2: belly
    sim.addRegion({ hz: bellyHz, zeta: bellyZeta, maxSwing: 0.028, amount: bellyAmp });
    // 3: gluteL, 4: gluteR
    sim.addRegion({ hz: gluteHz, zeta: gluteZeta, maxSwing: 0.026, amount: gluteAmp });
    sim.addRegion({ hz: gluteHz * 1.01, zeta: gluteZeta, maxSwing: 0.026, amount: gluteAmp });
    // 5: thighL, 6: thighR
    sim.addRegion({ hz: thighHz, zeta: thighZeta, maxSwing: 0.022, amount: thighAmp });
    sim.addRegion({ hz: thighHz * 1.01, zeta: thighZeta, maxSwing: 0.022, amount: thighAmp });
    // 7: calfL, 8: calfR
    sim.addRegion({ hz: calfHz, zeta: calfZeta, maxSwing: 0.015, amount: calfAmp });
    sim.addRegion({ hz: calfHz * 1.01, zeta: calfZeta, maxSwing: 0.015, amount: calfAmp });
    return sim;
  }

  private buildHair(): CoreHairLike {
    const sim = createCoreHairSim(
      {
        strands: this.hairStrands,
        segsPerStrand: this.hairSegs,
        restPoints: this.hairRestPoints,
        stiffness: 0.42,
        damping: 3.6,
        strandRadius: 0.012,
      },
      this.forceBackend,
    );
    sim.setCapsules(this.headCapsules);
    return sim;
  }

  private buildCloth(desc?: { points: Float32Array; pins: Float32Array; maxDist: Float32Array }): CoreClothLike {
    const g = desc ?? buildHemClothGrid(this.clothCols, this.clothRows);
    const sim = createCoreClothSim(
      {
        cols: this.clothCols,
        rows: this.clothRows,
        wrapU: true,
        points: g.points,
        pins: g.pins,
        maxDist: g.maxDist,
        drive: 0.24,
        stretchCompliance: 1e-6,
        bendCompliance: 1e-3,
        damping: 3.0,
        particleRadius: 0.010,
        fullDist: 8,
        reducedDist: 20,
      },
      this.forceBackend,
    );
    sim.setCapsules(this.bodyCapsules);
    return sim;
  }

  private rebuildSimulators(): void {
    this.flesh.dispose();
    this.flesh = this.buildFlesh(this.biomechanics);
    if (this.enableHair) {
      this.hair?.dispose();
      this.hair = this.buildHair();
    }
    if (this.enableCloth) {
      this.cloth?.dispose();
      this.cloth = this.buildCloth();
    }
  }

  /**
   * Browser / async init: awaits `plajah_physics.wasm`, upgrades simulators to WASM SIMD if live,
   * probes WebNN hardware NPU/GPU, and runs the honest RMSE+latency gain gate on the flesh micro-MLP.
   */
  async init(): Promise<{ backend: 'wasm' | 'ts'; npuBackend: NpuExecBackend; npuFleshEnabled: boolean }> {
    const wasmOk = this.forceBackend === 'ts' ? false : await physicsWasmReady;
    if (wasmOk && this.flesh.backend !== 'wasm' && this.forceBackend !== 'ts') {
      this.rebuildSimulators();
    }
    await this.npu.probeBackend();
    const gate = this.npu.evaluateAndGateModels();
    this.npuGainSummary = gate.flesh.enabled
      ? `RMSE ${gate.flesh.modelRmse} vs ${gate.flesh.fallbackRmse} (${gate.flesh.inferUs} µs)`
      : `Fallback (${gate.flesh.modelRmse} vs ${gate.flesh.fallbackRmse})`;
    this.initialized = true;
    return {
      backend: this.flesh.backend,
      npuBackend: this.npu.activeBackend,
      npuFleshEnabled: this.npu.isFleshModelEnabled,
    };
  }

  /** Synchronous Node / worker initializer from raw `plajah_physics.wasm` bytes. */
  initSyncWithWasmBytes(bytes: BufferSource): boolean {
    const ok = this.forceBackend === 'ts' ? false : initPhysicsWasmSync(bytes);
    if ((ok || physicsWasmLive()) && this.flesh.backend !== 'wasm' && this.forceBackend !== 'ts') {
      this.rebuildSimulators();
    }
    const gate = this.npu.evaluateAndGateModels();
    this.npuGainSummary = gate.flesh.enabled
      ? `RMSE ${gate.flesh.modelRmse} vs ${gate.flesh.fallbackRmse} (${gate.flesh.inferUs} µs)`
      : `Fallback (${gate.flesh.modelRmse} vs ${gate.flesh.fallbackRmse})`;
    this.initialized = true;
    return this.flesh.backend === 'wasm';
  }

  /** Re-calibrate all 9 viscoelastic flesh oscillators when body sliders, cup size, or bra type change. */
  applyBiomechanics(bio: SoftTissueBiomechanics): void {
    this.biomechanics = bio;
    this.flesh.dispose();
    this.flesh = this.buildFlesh(bio);
  }

  /** Inject a ground-reaction heel-strike shockwave propagating from calf -> thigh -> glute -> belly -> chest. */
  injectFootStrike(side: 'left' | 'right' | 'both', impactG: number): void {
    const g = Math.max(0.2, Math.min(3.5, impactG));
    const hitLeft = side === 'left' || side === 'both';
    const hitRight = side === 'right' || side === 'both';
    // Upward/downward inertial jolt attenuated naturally up the kinetic chain
    if (hitLeft) {
      this.flesh.injectShockwave(7, [0.02 * g, -0.42 * g, 0.08 * g]); // calfL tremor
      this.flesh.injectShockwave(5, [0.03 * g, -0.34 * g, 0.06 * g]); // thighL
      this.flesh.injectShockwave(3, [0.04 * g, -0.28 * g, -0.10 * g]); // gluteL
      this.flesh.injectShockwave(0, [0.02 * g, -0.22 * g, 0.05 * g]); // chestL
    }
    if (hitRight) {
      this.flesh.injectShockwave(8, [-0.02 * g, -0.42 * g, 0.08 * g]); // calfR tremor
      this.flesh.injectShockwave(6, [-0.03 * g, -0.34 * g, 0.06 * g]); // thighR
      this.flesh.injectShockwave(4, [-0.04 * g, -0.28 * g, -0.10 * g]); // gluteR
      this.flesh.injectShockwave(1, [-0.02 * g, -0.22 * g, 0.05 * g]); // chestR
    }
    this.flesh.injectShockwave(2, [0, -0.20 * g, 0.06 * g]); // belly
  }

  get backend(): 'wasm' | 'ts' { return this.flesh.backend; }
  get isInitialized(): boolean { return this.initialized; }

  private resolveVirtualCam(origin: Vec3, realCam: Vec3, forcedLod?: SoftLod): Vec3 {
    if (!forcedLod) return realCam;
    // Place virtual camera at canonical distance bands matching `soft.ts`:
    // full (< 8m), reduced (14m), frozen (40m)
    const dist = forcedLod === 'full' ? 1.2 : forcedLod === 'reduced' ? 14.0 : 40.0;
    this.virtualCam[0] = origin[0];
    this.virtualCam[1] = origin[1];
    this.virtualCam[2] = origin[2] + dist;
    return this.virtualCam;
  }

  step(input: CharacterPhysicsStepInput): CharacterPhysicsTelemetry {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const dt = Math.max(1 / 240, Math.min(1 / 20, input.dt));
    const bx = input.bodyPos[0], by = input.bodyPos[1] + (input.pelvisBobY ?? 0), bz = input.bodyPos[2];
    const phase = input.gaitPhase ?? 0;
    const amp = input.locomotionAmp ?? 0;

    // 1. Update 9 anatomical flesh bone anchors (zero-GC)
    const swingL = Math.sin(phase) * amp;
    const swingR = -swingL;
    for (let i = 0; i < REGION_ANCHOR_OFFSETS.length; i++) {
      const off = REGION_ANCHOR_OFFSETS[i];
      const o = i * 3;
      const isLeftLeg = i === 3 || i === 5 || i === 7;
      const isRightLeg = i === 4 || i === 6 || i === 8;
      const legDz = isLeftLeg ? swingL * (i === 7 ? 0.16 : 0.08) : isRightLeg ? swingR * (i === 8 ? 0.16 : 0.08) : 0;
      const legDy = (isLeftLeg || isRightLeg) ? Math.abs(isLeftLeg ? swingL : swingR) * 0.03 : 0;
      const torsoTwistX = i <= 2 ? Math.sin(phase) * amp * 0.018 : 0;
      this.bonePositions[o] = bx + off[0] + torsoTwistX;
      this.bonePositions[o + 1] = by + off[1] + legDy;
      this.bonePositions[o + 2] = bz + off[2] + legDz;
    }

    const fleshCam = this.resolveVirtualCam(input.bodyPos, input.camPos, input.forcedLod);
    this.lastFleshLod = this.flesh.updateLodFromCamera(input.bodyPos, fleshCam);
    this.flesh.step(dt, this.bonePositions);
    const fleshN = this.flesh.readDisplacements(this.fleshDisplacements);
    let peakFleshM = 0;
    for (let i = 0; i < fleshN; i++) {
      const o = i * 3;
      const d = Math.hypot(this.fleshDisplacements[o], this.fleshDisplacements[o + 1], this.fleshDisplacements[o + 2]);
      if (d > peakFleshM) peakFleshM = d;
    }
    this.lastPeakFleshMm = peakFleshM * 1000;

    // 2. Step articulated hair strands in WASM/TS
    if (this.hair) {
      const hx = input.headPos[0], hy = input.headPos[1], hz = input.headPos[2];
      this.headCapsules[0].a[0] = hx; this.headCapsules[0].a[1] = hy + 0.02; this.headCapsules[0].a[2] = hz;
      this.headCapsules[0].b[0] = hx; this.headCapsules[0].b[1] = hy - 0.12; this.headCapsules[0].b[2] = hz;
      this.headCapsules[1].a[0] = hx - 0.14; this.headCapsules[1].a[1] = hy - 0.22; this.headCapsules[1].a[2] = hz;
      this.headCapsules[1].b[0] = hx + 0.14; this.headCapsules[1].b[1] = hy - 0.22; this.headCapsules[1].b[2] = hz;
      this.hair.setCapsules(this.headCapsules);
      this.hair.setWind(input.wind);
      const hairCam = this.resolveVirtualCam(input.headPos, input.camPos, input.forcedLod);
      this.lastHairLod = this.hair.updateLodFromCamera(input.headPos, hairCam);
      this.hair.step(dt, input.headPos, input.headRot);
      const hairN = this.hair.readPositions(this.hairPositions);
      let peakHairM = 0;
      for (let s = 0; s < this.hairStrands; s++) {
        const tip = s * this.hairSegs + (this.hairSegs - 1);
        if (tip < hairN) {
          const o = tip * 3;
          const dx = this.hairPositions[o] - (hx + this.hairRestPoints[o]);
          const dy = this.hairPositions[o + 1] - (hy + this.hairRestPoints[o + 1]);
          const dz = this.hairPositions[o + 2] - (hz + this.hairRestPoints[o + 2]);
          const d = Math.hypot(dx, dy, dz);
          if (d > peakHairM) peakHairM = d;
        }
      }
      this.lastPeakHairSwingMm = peakHairM * 1000;
    } else {
      this.lastHairLod = 'frozen';
      this.lastPeakHairSwingMm = 0;
    }

    // 3. Step XPBD garment hem cloth in WASM/TS
    if (this.cloth) {
      const n = this.cloth.particleCount;
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        this.clothAnchors[o] = bx + this.clothRestLocal[o];
        this.clothAnchors[o + 1] = by - 0.96 + this.clothRestLocal[o + 1];
        this.clothAnchors[o + 2] = bz + this.clothRestLocal[o + 2];
      }
      this.bodyCapsules[0].a[0] = bx; this.bodyCapsules[0].a[1] = by + 0.06; this.bodyCapsules[0].a[2] = bz;
      this.bodyCapsules[0].b[0] = bx; this.bodyCapsules[0].b[1] = by - 0.24; this.bodyCapsules[0].b[2] = bz;
      this.bodyCapsules[1].a[0] = bx + 0.09; this.bodyCapsules[1].a[1] = by - 0.18; this.bodyCapsules[1].a[2] = bz + swingL * 0.05;
      this.bodyCapsules[1].b[0] = bx + 0.09; this.bodyCapsules[1].b[1] = by - 0.54; this.bodyCapsules[1].b[2] = bz + swingL * 0.14;
      this.bodyCapsules[2].a[0] = bx - 0.09; this.bodyCapsules[2].a[1] = by - 0.18; this.bodyCapsules[2].a[2] = bz + swingR * 0.05;
      this.bodyCapsules[2].b[0] = bx - 0.09; this.bodyCapsules[2].b[1] = by - 0.54; this.bodyCapsules[2].b[2] = bz + swingR * 0.14;

      this.cloth.setCapsules(this.bodyCapsules);
      this.cloth.setAnchors(this.clothAnchors);
      this.cloth.setWind(input.wind);
      if (input.forcedLod) {
        this.cloth.setLod(input.forcedLod);
        this.lastClothLod = input.forcedLod;
      } else {
        this.lastClothLod = this.cloth.updateLodFromCamera(input.camPos);
      }
      this.cloth.step(dt);
      const clothN = this.cloth.readPositions(this.clothPositions);
      let peakClothM = 0;
      for (let i = 0; i < clothN; i++) {
        const o = i * 3;
        const dx = this.clothPositions[o] - this.clothAnchors[o];
        const dy = this.clothPositions[o + 1] - this.clothAnchors[o + 1];
        const dz = this.clothPositions[o + 2] - this.clothAnchors[o + 2];
        const d = Math.hypot(dx, dy, dz);
        if (d > peakClothM) peakClothM = d;
      }
      this.lastPeakClothSwingMm = peakClothM * 1000;
    } else {
      this.lastClothLod = 'frozen';
      this.lastPeakClothSwingMm = 0;
    }

    // 4. Coupled NPU/CPU biomechanical muscle-flesh micro-MLP prediction
    this.lastPredicted = this.npu.predictFleshPoseShape(input.poseFeatures ?? DEFAULT_POSE_FEATURES);
    this.lastStepMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;

    // Populate zero-allocation telemetry view
    this.telemetryView.backend = this.flesh.backend;
    this.telemetryView.npuBackend = this.npu.activeBackend;
    this.telemetryView.npuFleshEnabled = this.npu.isFleshModelEnabled;
    this.telemetryView.npuGainSummary = this.npuGainSummary;
    this.telemetryView.fleshLod = this.lastFleshLod;
    this.telemetryView.hairLod = this.lastHairLod;
    this.telemetryView.clothLod = this.lastClothLod;
    this.telemetryView.stepMs = this.lastStepMs;
    this.telemetryView.peakFleshMm = this.lastPeakFleshMm;
    this.telemetryView.peakHairSwingMm = this.lastPeakHairSwingMm;
    this.telemetryView.peakClothSwingMm = this.lastPeakClothSwingMm;
    this.telemetryView.predictedMuscles = this.lastPredicted;
    return this.telemetryView;
  }

  getTelemetry(): CharacterPhysicsTelemetry {
    return this.telemetryView;
  }

  dispose(): void {
    this.flesh.dispose();
    this.hair?.dispose();
    this.cloth?.dispose();
  }
}

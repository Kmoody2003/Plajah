import type { XrHardwareProfile } from './hardware';
import type { XrBackendKind } from './renderer';

export interface TunerAdjustmentRecord {
  timeMs: number;
  fromLevel: number;
  toLevel: number;
  reason: string;
  foveation: number;
  cinemaScale: number;
  drawDistanceScale: number;
  recommendedNextSessionScale: number;
}

export interface XrTunerState {
  /** Escalation level 0 (baseline quality) .. 3 (maximum protection). */
  level: 0 | 1 | 2 | 3;
  foveation: number;
  /** Dynamic scale factor for cinema / 180 / 360 offscreen targets (applied live mid-session). */
  cinemaScale: number;
  /** Draw-distance / LOD scale multiplier in [0.72, 1.0]. */
  drawDistanceScale: number;
  /** Recommended WebXR base framebuffer scale for the next session enter (minimum 0.80). */
  recommendedNextSessionScale: number;
  /** Flat-screen pixel ratio multiplier when not presenting in XR. */
  flatPixelRatio: number;
  /** Current Android/device thermal pressure in [0, 1]. */
  thermalPressure: number;
  history: readonly TunerAdjustmentRecord[];
}

export interface XrTunerStepInput {
  nowMs: number;
  frameMs: number;
  targetHz: number;
  isPresenting: boolean;
  /** Optional thermal pressure [0..1] from Android ADPF / `plajah:thermal-change`. */
  thermalPressure?: number;
}

export interface XrTunerActions {
  changed: boolean;
  foveation: number;
  cinemaScale: number;
  drawDistanceScale: number;
  recommendedNextSessionScale: number;
  level: 0 | 1 | 2 | 3;
}

/**
 * Computes a fill-rate-budgeted DPR for regular flat screens on Qualcomm mobile and desktop chips.
 */
export function computeFlatPixelRatio(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number,
  profile: XrHardwareProfile,
  level: 0 | 1 | 2 | 3 = 0,
): number {
  const levelMul = level === 0 ? 1.0 : level === 1 ? 0.9 : level === 2 ? 0.8 : 0.72;
  const maxDpr = Math.max(0.75, profile.budget.maxFlatPixelRatio * levelMul);
  const safeDpr = Math.min(Math.max(0.5, devicePixelRatio || 1), maxDpr);
  const area = Math.max(1, cssWidth * cssHeight);
  const maxPixels = profile.budget.maxFlatRenderPixels * levelMul;
  const byPixels = Math.sqrt(Math.max(160_000, maxPixels) / area);
  const clamped = Math.max(0.65, Math.min(safeDpr, byPixels));
  return Math.round(clamped * 20) / 20;
}

/**
 * Dynamic Qualcomm XR & regular-chip frame governor.
 *
 * Follows PLAJAH_XR.md Section 2 escalation order without ever silently lowering frame rate:
 *   Level 0: chip baseline
 *   Level 1: raise fixed foveation
 *   Level 2: raise foveation further + lower dynamic cinema target scale + tighten draw distance
 *   Level 3: maximum safe foveation + 0.80 cinema scale + 0.75 draw distance + record 0.80–0.85 next-session XR scale
 *
 * Smooth hysteresis prevents oscillation and recovers cleanly when sustained headroom returns.
 */
export class XrPerformanceTuner {
  private readonly profile: XrHardwareProfile;
  private readonly backend: XrBackendKind;

  private level: 0 | 1 | 2 | 3 = 0;
  private emaFrameMs = 0;
  private overBudgetStreak = 0;
  private underBudgetStreak = 0;
  private lastChangeMs = -Infinity;
  private thermalPressure = 0;
  private readonly history: TunerAdjustmentRecord[] = [];

  /** Frames over budget before escalating (~0.6s at 72Hz). */
  private readonly escalateFrames: number;
  /** Frames comfortably under budget before stepping back down (~3.5s at 72Hz). */
  private readonly recoverFrames: number;
  /** Minimum cooldown between adjustments in ms. */
  private readonly cooldownMs: number;

  constructor(options: {
    profile: XrHardwareProfile;
    backend: XrBackendKind;
    escalateFrames?: number;
    recoverFrames?: number;
    cooldownMs?: number;
  }) {
    this.profile = options.profile;
    this.backend = options.backend;
    this.escalateFrames = Math.max(8, options.escalateFrames ?? 45);
    this.recoverFrames = Math.max(30, options.recoverFrames ?? 240);
    this.cooldownMs = Math.max(250, options.cooldownMs ?? 1500);
  }

  private paramsForLevel(lvl: 0 | 1 | 2 | 3): {
    foveation: number;
    cinemaScale: number;
    drawDistanceScale: number;
    recommendedNextSessionScale: number;
  } {
    const baseFov =
      this.backend === 'webgpu'
        ? this.profile.budget.defaultFoveationWebGPU
        : this.profile.budget.defaultFoveationWebGL;
    // Keep WebGPU foveation conservative until Meta removes the experimental flag
    const maxFov = this.backend === 'webgpu' ? 0.5 : 1.0;
    const baseScale = this.profile.budget.defaultRenderScale;
    const minScale = Math.max(0.8, this.profile.budget.minRenderScale);

    if (lvl === 0) {
      return {
        foveation: baseFov,
        cinemaScale: 1.0,
        drawDistanceScale: 1.0,
        recommendedNextSessionScale: baseScale,
      };
    }
    if (lvl === 1) {
      return {
        foveation: Math.min(maxFov, Math.max(baseFov, baseFov + 0.25)),
        cinemaScale: 0.92,
        drawDistanceScale: 0.94,
        recommendedNextSessionScale: baseScale,
      };
    }
    if (lvl === 2) {
      return {
        foveation: Math.min(maxFov, Math.max(baseFov, baseFov + 0.5)),
        cinemaScale: 0.85,
        drawDistanceScale: 0.85,
        recommendedNextSessionScale: Math.max(minScale, Math.min(baseScale, 0.9)),
      };
    }
    return {
      foveation: maxFov,
      cinemaScale: 0.8,
      drawDistanceScale: 0.75,
      recommendedNextSessionScale: minScale,
    };
  }

  setThermalPressure(pressure: number): void {
    if (!Number.isFinite(pressure)) return;
    this.thermalPressure = Math.max(0, Math.min(1, pressure));
  }

  reset(): void {
    this.level = 0;
    this.emaFrameMs = 0;
    this.overBudgetStreak = 0;
    this.underBudgetStreak = 0;
    this.lastChangeMs = -Infinity;
  }

  step(input: XrTunerStepInput): XrTunerActions {
    if (typeof input.thermalPressure === 'number') {
      this.setThermalPressure(input.thermalPressure);
    }

    const targetHz = Math.max(30, input.targetHz || this.profile.budget.xrTargetHz);
    const budgetMs = 1000 / targetHz;
    // Clamp outlier spikes (e.g. tab switch) before EMA update
    const clampedFrameMs = Math.min(budgetMs * 3, Math.max(0.5, input.frameMs));
    this.emaFrameMs =
      this.emaFrameMs === 0
        ? clampedFrameMs
        : this.emaFrameMs * 0.88 + clampedFrameMs * 0.12;

    // A VSync-locked display delivers frames right at `budgetMs` (e.g. 13.89 ms at 72 Hz).
    // Escalate only when frames genuinely exceed VSync (> 1.08x budget), or earlier under high thermal pressure.
    const thermalBias = this.thermalPressure >= 0.75 ? 0.14 : this.thermalPressure >= 0.5 ? 0.06 : 0;
    const overThresholdMs = budgetMs * (1.08 - thermalBias);
    const recoverThresholdMs = budgetMs * 1.02;

    if (this.emaFrameMs > overThresholdMs) {
      this.overBudgetStreak += 1;
      this.underBudgetStreak = 0;
    } else if (this.emaFrameMs < recoverThresholdMs && this.thermalPressure < 0.45) {
      this.underBudgetStreak += 1;
      this.overBudgetStreak = 0;
    } else {
      this.overBudgetStreak = Math.max(0, this.overBudgetStreak - 1);
      this.underBudgetStreak = 0;
    }

    let changed = false;
    const canChange = input.nowMs - this.lastChangeMs >= this.cooldownMs;

    if (
      canChange &&
      this.overBudgetStreak >= this.escalateFrames &&
      this.level < 3
    ) {
      const prev = this.level;
      this.level = (this.level + 1) as 0 | 1 | 2 | 3;
      this.overBudgetStreak = 0;
      this.lastChangeMs = input.nowMs;
      changed = true;
      const p = this.paramsForLevel(this.level);
      this.history.push({
        timeMs: input.nowMs,
        fromLevel: prev,
        toLevel: this.level,
        reason:
          this.thermalPressure >= 0.5
            ? `frame ${this.emaFrameMs.toFixed(1)}ms > ${overThresholdMs.toFixed(1)}ms (thermal ${(this.thermalPressure * 100).toFixed(0)}%)`
            : `frame ${this.emaFrameMs.toFixed(1)}ms > ${overThresholdMs.toFixed(1)}ms`,
        ...p,
      });
    } else if (
      canChange &&
      this.underBudgetStreak >= this.recoverFrames &&
      this.level > 0
    ) {
      const prev = this.level;
      this.level = (this.level - 1) as 0 | 1 | 2 | 3;
      this.underBudgetStreak = 0;
      this.lastChangeMs = input.nowMs;
      changed = true;
      const p = this.paramsForLevel(this.level);
      this.history.push({
        timeMs: input.nowMs,
        fromLevel: prev,
        toLevel: this.level,
        reason: `sustained headroom (${this.emaFrameMs.toFixed(1)}ms < ${recoverThresholdMs.toFixed(1)}ms)`,
        ...p,
      });
    }

    const params = this.paramsForLevel(this.level);
    return {
      changed,
      level: this.level,
      ...params,
    };
  }

  state(cssWidth = 1280, cssHeight = 720, dpr = 1): XrTunerState {
    const p = this.paramsForLevel(this.level);
    return {
      level: this.level,
      ...p,
      flatPixelRatio: computeFlatPixelRatio(
        cssWidth,
        cssHeight,
        dpr,
        this.profile,
        this.level,
      ),
      thermalPressure: this.thermalPressure,
      history: [...this.history],
    };
  }
}

/**
 * characterQualityTier.ts — Dual-Tier Character Performance & Cutscene Quality Governor.
 *
 * Designed for BOTH:
 *   1. High-FPS In-Game play (60–120 FPS on Intel Arc iGPU, RTX 4070, and mobile chips with
 *      10–30 active characters via camera-distance LOD, update-stride throttling, and smooth
 *      shader/physics shedding).
 *   2. Cutscene / Cinema MetaHuman Ultra mode (full DPR, full WASM SIMD soft-body/hair/cloth
 *      substeps, 60 Hz micro-expressions + pupillary dilation + living vascular pulse, full
 *      `skinLightAmount`/`eyeOpticsAmount`/`hairLightAmount` optics, and cinematic 3-point
 *      key/fill/rim studio lighting).
 *
 * Works natively on both WebGL (`avatarDesigner.ts`) and WebGPU (`three/webgpu` games such as
 * Apex, Era Clash 3D, Ravencrest, and Rift Realm) without pulling `three/webgpu` into WebGL bundles.
 */

import type { SoftLod } from '../physics/core/soft';

export type CharacterQualityMode = 'in_game' | 'auto' | 'cutscene';

export type CharacterLodBand =
  | 'cutscene_ultra'
  | 'ingame_hero'
  | 'ingame_mid'
  | 'ingame_crowd'
  | 'distant';

export interface CharacterQualityBudget {
  mode: CharacterQualityMode;
  band: CharacterLodBand;
  label: string;
  /** Target renderer DPR multiplier (`0.65..1.0` of native DPR, capped <= 1.0 in `in_game`). */
  pixelRatioScale: number;
  /** Max DPR cap (`1.0` in `in_game` for high FPS, `2.0` in `cutscene`). */
  maxPixelRatio: number;
  /** Physics Core LOD fed directly into `CoreFleshLike`, `CoreHairLike`, and `CoreClothLike`. */
  physicsLod: SoftLod;
  /** Step soft physics every Nth frame (`1` full rate, `2` half rate, `4` crowd). */
  physicsTickStride: number;
  /** Step facial muscle & expression evaluation every Nth frame. */
  faceUpdateStride: number;
  /** Step cardiovascular / living skin / organ physiology every Nth frame. */
  physiologyUpdateStride: number;
  /** Enable involuntary <180ms micro-expression leakage & fine asymmetry. */
  microExpressionsEnabled: boolean;
  /** Enable real-time autonomic pupil dilation shader updates. */
  pupilDilationEnabled: boolean;
  /** Skin micro-wrinkle & pore normal detail intensity (`0..1`). */
  wrinkleDetailWeight: number;
  /** Subsurface skin scattering / curvature-driven light weight (`0..1` -> `skinLightAmount`). */
  skinSssWeight: number;
  /** Corneal refraction / tear meniscus / wet glint optics weight (`0..1` -> `eyeOpticsAmount`). */
  eyeOpticsWeight: number;
  /** Dual-lobe Marschner hair scatter & rim weight (`0..1` -> `hairLightAmount`). */
  hairScatterWeight: number;
  /** Recommended key shadow map resolution. */
  shadowMapSize: 2048 | 1024 | 512;
  /** Cinematic 3-point hero lighting + subtle portrait camera breathing blend (`0..1`). */
  cinematicLightWeight: number;
  /** Recommended maximum concurrent characters at this LOD band on mid-range iGPU. */
  maxConcurrentBudget: number;
}

export interface CharacterGovernorMetrics {
  mode: CharacterQualityMode;
  fps: number;
  frameMs: number;
  charCpuMs: number;
  autoScale: number;
  frameCount: number;
}

export interface WebGpuFaceLightUniforms {
  skinLightAmount?: { value: number };
  eyeOpticsAmount?: { value: number };
  hairLightAmount?: { value: number };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Push the active quality budget directly into Claude's WebGPU TSL face/eye/hair light uniforms
 * (`playkit/character/{skinLight,eyeOptics,hairLight}.ts`) in Apex / Era Clash / WebGPU runtimes.
 */
export function syncWebGpuFaceLightUniforms(
  budget: CharacterQualityBudget,
  uniforms: WebGpuFaceLightUniforms,
): void {
  if (uniforms.skinLightAmount) uniforms.skinLightAmount.value = budget.skinSssWeight;
  if (uniforms.eyeOpticsAmount) uniforms.eyeOpticsAmount.value = budget.eyeOpticsWeight;
  if (uniforms.hairLightAmount) uniforms.hairLightAmount.value = budget.hairScatterWeight;
}

/**
 * Zero-allocation frame-budget and distance-LOD governor shared by Character Rigger and game engines.
 */
export class CharacterQualityGovernor {
  private mode: CharacterQualityMode;
  private frameMsEma = 16.0;
  private charCpuMsEma = 0.8;
  private autoScale = 1.0;
  private frameCount = 0;

  private readonly budgetView: CharacterQualityBudget = {
    mode: 'auto',
    band: 'ingame_hero',
    label: 'Auto · Hero',
    pixelRatioScale: 1.0,
    maxPixelRatio: 1.5,
    physicsLod: 'full',
    physicsTickStride: 1,
    faceUpdateStride: 1,
    physiologyUpdateStride: 1,
    microExpressionsEnabled: true,
    pupilDilationEnabled: true,
    wrinkleDetailWeight: 0.9,
    skinSssWeight: 0.9,
    eyeOpticsWeight: 0.9,
    hairScatterWeight: 0.85,
    shadowMapSize: 1024,
    cinematicLightWeight: 0.35,
    maxConcurrentBudget: 8,
  };

  constructor(initialMode: CharacterQualityMode = 'auto') {
    this.mode = initialMode;
  }

  getMode(): CharacterQualityMode { return this.mode; }

  setMode(mode: CharacterQualityMode): void {
    this.mode = mode;
    if (mode === 'cutscene') this.autoScale = 1.0;
  }

  /** Map legacy PreviewQuality labels (`'Game' | 'Auto' | 'Cinema'`) cleanly into `CharacterQualityMode`. */
  setModeFromLabel(label: string): CharacterQualityMode {
    const low = label.toLowerCase();
    if (low === 'game' || low === 'in_game' || low === 'in-game') this.setMode('in_game');
    else if (low === 'cinema' || low === 'cutscene' || low === 'ultra') this.setMode('cutscene');
    else this.setMode('auto');
    return this.mode;
  }

  /** Record frame delta (seconds) and optional character CPU time (ms) for smooth auto-scaling. */
  recordFrame(frameDtSec: number, charCpuMs?: number): void {
    this.frameCount++;
    const ms = clamp(frameDtSec * 1000, 4.0, 100.0);
    // Smooth EMA so single GC hiccups don't thrash DPR or LOD
    this.frameMsEma += (ms - this.frameMsEma) * 0.08;
    if (charCpuMs !== undefined && Number.isFinite(charCpuMs)) {
      this.charCpuMsEma += (clamp(charCpuMs, 0, 50) - this.charCpuMsEma) * 0.12;
    }

    if (this.mode === 'auto') {
      // Hold >= 58 FPS target smoothly (17.2ms budget)
      if (this.frameMsEma > 18.8) {
        this.autoScale = clamp(this.autoScale - 0.012, 0.65, 1.0);
      } else if (this.frameMsEma < 14.0) {
        this.autoScale = clamp(this.autoScale + 0.006, 0.65, 1.0);
      }
    } else if (this.mode === 'cutscene') {
      this.autoScale = 1.0;
    } else {
      // In-Game High-FPS mode stays lean and drops resolution slightly under extreme load (< 52 FPS)
      if (this.frameMsEma > 19.5) {
        this.autoScale = clamp(this.autoScale - 0.018, 0.70, 1.0);
      } else if (this.frameMsEma < 15.0) {
        this.autoScale = clamp(this.autoScale + 0.01, 0.70, 1.0);
      }
    }
  }

  /** Helper for stride-throttled systems (`1` runs every frame, `2` every 2nd, `4` every 4th). */
  shouldRunStep(stride: number, entityOffset = 0): boolean {
    if (stride <= 1) return true;
    return ((this.frameCount + entityOffset) % stride) === 0;
  }

  getMetrics(): CharacterGovernorMetrics {
    return {
      mode: this.mode,
      fps: Math.round(1000 / Math.max(4, this.frameMsEma)),
      frameMs: Math.round(this.frameMsEma * 10) / 10,
      charCpuMs: Math.round(this.charCpuMsEma * 100) / 100,
      autoScale: Math.round(this.autoScale * 100) / 100,
      frameCount: this.frameCount,
    };
  }

  /**
   * Compute the exact per-character quality & simulation budget for a given camera distance (meters).
   * Returns a reusable zero-GC view object.
   */
  evaluate(
    cameraDistanceM: number,
    opts?: { isHero?: boolean; isSpeaking?: boolean },
  ): CharacterQualityBudget {
    const dist = Math.max(0.1, Number.isFinite(cameraDistanceM) ? cameraDistanceM : 2.5);
    const isHero = opts?.isHero ?? true;
    const isSpeaking = opts?.isSpeaking ?? false;
    const b = this.budgetView;
    b.mode = this.mode;

    // 1. Cutscene / Cinema Ultra: unlock full MetaHuman fidelity regardless of distance
    if (this.mode === 'cutscene') {
      b.band = 'cutscene_ultra';
      b.label = 'Cutscene · MetaHuman Ultra';
      b.pixelRatioScale = 1.0;
      b.maxPixelRatio = 2.0;
      b.physicsLod = 'full';
      b.physicsTickStride = 1;
      b.faceUpdateStride = 1;
      b.physiologyUpdateStride = 1;
      b.microExpressionsEnabled = true;
      b.pupilDilationEnabled = true;
      b.wrinkleDetailWeight = 1.0;
      b.skinSssWeight = 1.0;
      b.eyeOpticsWeight = 1.0;
      b.hairScatterWeight = 1.0;
      b.shadowMapSize = 2048;
      b.cinematicLightWeight = 1.0;
      b.maxConcurrentBudget = 2;
      return b;
    }

    // Effective distance shifts closer for hero / speaking characters, farther when auto-scaling under load
    const pressurePenalty = this.mode === 'auto' ? (1 - this.autoScale) * 9.0 : 0;
    const heroBonus = isHero ? -1.2 : 0;
    const speakBonus = isSpeaking ? -1.5 : 0;
    const effDist = Math.max(0.2, dist + pressurePenalty + heroBonus + speakBonus);

    const isInGame = this.mode === 'in_game';

    // 2. Close Hero band (< 6.5m in-game, < 8.0m auto)
    if (effDist < (isInGame ? 6.5 : 8.0)) {
      b.band = 'ingame_hero';
      b.label = isInGame ? 'In-Game · High-FPS Hero' : 'Auto · Balanced Hero';
      b.pixelRatioScale = isInGame ? Math.min(1.0, this.autoScale) : this.autoScale;
      b.maxPixelRatio = isInGame ? 1.0 : 1.5;
      b.physicsLod = isInGame && this.frameMsEma > 18.0 ? 'reduced' : 'full';
      b.physicsTickStride = 1;
      b.faceUpdateStride = 1;
      b.physiologyUpdateStride = isInGame ? 2 : 1;
      b.microExpressionsEnabled = !isInGame || dist < 3.2 || isSpeaking;
      b.pupilDilationEnabled = dist < (isInGame ? 3.5 : 5.5);
      b.wrinkleDetailWeight = isInGame ? 0.72 : 0.88;
      b.skinSssWeight = isInGame ? 0.72 : 0.90;
      b.eyeOpticsWeight = isInGame ? 0.78 : 0.92;
      b.hairScatterWeight = isInGame ? 0.65 : 0.84;
      b.shadowMapSize = isInGame ? 1024 : 1024;
      b.cinematicLightWeight = isInGame ? 0.0 : 0.30;
      b.maxConcurrentBudget = isInGame ? 10 : 6;
      return b;
    }

    // 3. Mid-Range Gameplay band (6.5m – 16m)
    if (effDist < 16.0) {
      b.band = 'ingame_mid';
      b.label = isInGame ? 'In-Game · Mid LOD' : 'Auto · Mid LOD';
      b.pixelRatioScale = isInGame ? Math.min(1.0, this.autoScale) : this.autoScale;
      b.maxPixelRatio = isInGame ? 1.0 : 1.35;
      b.physicsLod = 'reduced';
      b.physicsTickStride = 2;
      b.faceUpdateStride = isSpeaking ? 1 : 2;
      b.physiologyUpdateStride = 3;
      b.microExpressionsEnabled = false;
      b.pupilDilationEnabled = false;
      b.wrinkleDetailWeight = 0.35;
      b.skinSssWeight = 0.38;
      b.eyeOpticsWeight = 0.25;
      b.hairScatterWeight = 0.25;
      b.shadowMapSize = 1024;
      b.cinematicLightWeight = 0.0;
      b.maxConcurrentBudget = 24;
      return b;
    }

    // 4. Crowd band (16m – 28m)
    if (effDist < 28.0) {
      b.band = 'ingame_crowd';
      b.label = 'In-Game · Crowd Fast';
      b.pixelRatioScale = Math.min(1.0, this.autoScale);
      b.maxPixelRatio = 1.0;
      b.physicsLod = 'frozen';
      b.physicsTickStride = 4;
      b.faceUpdateStride = 3;
      b.physiologyUpdateStride = 4;
      b.microExpressionsEnabled = false;
      b.pupilDilationEnabled = false;
      b.wrinkleDetailWeight = 0.0;
      b.skinSssWeight = 0.0;
      b.eyeOpticsWeight = 0.0;
      b.hairScatterWeight = 0.0;
      b.shadowMapSize = 512;
      b.cinematicLightWeight = 0.0;
      b.maxConcurrentBudget = 60;
      return b;
    }

    // 5. Distant background band (> 28m)
    b.band = 'distant';
    b.label = 'In-Game · Distant';
    b.pixelRatioScale = Math.min(1.0, this.autoScale);
    b.maxPixelRatio = 1.0;
    b.physicsLod = 'frozen';
    b.physicsTickStride = 6;
    b.faceUpdateStride = 6;
    b.physiologyUpdateStride = 8;
    b.microExpressionsEnabled = false;
    b.pupilDilationEnabled = false;
    b.wrinkleDetailWeight = 0.0;
    b.skinSssWeight = 0.0;
    b.eyeOpticsWeight = 0.0;
    b.hairScatterWeight = 0.0;
    b.shadowMapSize = 512;
    b.cinematicLightWeight = 0.0;
    b.maxConcurrentBudget = 120;
    return b;
  }
}

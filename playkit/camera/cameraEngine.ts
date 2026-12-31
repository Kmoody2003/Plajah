// playkit/camera/cameraEngine.ts
//
// The Plajah Camera Engine (Step 7 & 8 of docs/PLAYKIT_LIGHT_AND_CAMERA.md).
// Clean border between Radiance (physical world light) and Camera (lens, shutter, sensor, colour science, display).
//
// Shared across:
//   - All Playkit games (Apex, Era Clash 3D, Rift Realm, Ravencrest, etc.)
//   - Platform creative tools (Fabula video NLE, Crossover RAW/log, Tela photo, Stage output)
//
// VR Rule: When `vrMode` is true, lens flare, starburst, streak, distortion, vignette, halation, and grain
// are automatically bypassed on player eyes while clean Color Science & Exposure remain active.
// Off Switch: `cameraEngine.enabled = false` (or `?camera=0`) reverts bit-for-bit to legacy display output.

import * as THREE from 'three/webgpu';
import {
  PLAJAH_LENSES,
  computeCos4Vignette,
  computeDofBoundsM,
  starburstRayCount,
  type LensPresetId,
  type LensSpec,
} from './lensModel';
import {
  SENSOR_FORMATS,
  computeManualExposureMultiplier,
  computeSensorNoise,
  computeShutterExposureSec,
  computeVerticalFovDeg,
  sensorDiagonalMm,
  type SensorFormatId,
  type SensorSpec,
} from './sensorModel';
import {
  PLAJAH_LOOKS,
  type DisplayOutputId,
  type PlajahLookId,
} from '../../services/color/colorScience';
import { syncColorScienceUniforms } from './colorScienceTsl';
import { createCameraPostUniforms, type CameraPostUniforms } from './cameraPostTsl';

export interface CameraBrightSource {
  /** World-space position of a bright emitter (lamp, headlight, explosion, spell). */
  x: number;
  y: number;
  z: number;
  /** Linear RGB radiance color. */
  r: number;
  g: number;
  b: number;
  /** Relative optical flare power (0..3). */
  intensity: number;
}

export interface PlajahCameraUpdateInput {
  camera: THREE.PerspectiveCamera;
  dt: number;
  aspect: number;
  /** Base scene exposure from Step 2 PhysicalSky / auto-exposure. */
  baseExposure: number;
  /** Unit vector pointing toward the sun (for optical flare & diffraction star). */
  sunDir?: THREE.Vector3 | null;
  /** Sun linear RGB color. */
  sunColor?: THREE.Color | null;
  /** Sun visibility 0..1 (0 behind overcast/night/tunnel). */
  sunVisibility?: number;
  /** Night blend 0..1. */
  nightK?: number;
  /** Bright world-space point emitters provided by Radiance (streetlamps, oncoming headlights, sparks). */
  brightSources?: readonly CameraBrightSource[];
  /** True when the renderer uses reversed depth buffer (near=1, far=0). */
  reversedDepth?: boolean;
  /** True when rendering to a VR headset's player eyes (disables lens flare/grain/vignette automatically!). */
  vrMode?: boolean;
  /** True indoors / underground tunnels (hides sun flare). */
  indoors?: boolean;
}

export interface PlajahCameraSnapshot {
  enabled: boolean;
  vrMode: boolean;
  lens: LensPresetId;
  sensor: SensorFormatId;
  look: PlajahLookId;
  display: DisplayOutputId;
  focalLengthMm: number;
  apertureFStop: number;
  shutterAngleDeg: number;
  iso: number;
  focusDistanceM: number;
  evComp: number;
  verticalFovDeg: number;
  hyperfocalM: number;
  dofNearM: number;
  dofFarM: number;
  shutterMotionScale: number;
  primaryFlarePower: number;
  secondaryFlarePower: number;
}

export class PlajahCameraEngine {
  /** Master off switch (`?camera=0` or `window.plajahCamera.enabled = false`). */
  enabled = true;
  /** VR headset safety mode (auto-skips optical flare/vignette/halation/grain on player eyes). */
  vrMode = false;
  /** When true, manual aperture/shutter/ISO modify exposure; when false, auto-exposure tracks PhysicalSky cleanly + evComp. */
  manualExposure = false;

  lensId: LensPresetId;
  sensorId: SensorFormatId;
  lookId: PlajahLookId;
  displayId: DisplayOutputId;

  apertureFStop: number;
  shutterAngleDeg = 180;
  iso = 400;
  focusDistanceM = 18;
  evComp = 0;
  flareScale = 1.0;
  halationScale = 1.0;
  grainScale = 1.0;
  contrastOverride?: number;
  saturationOverride?: number;

  readonly uniforms: CameraPostUniforms;
  private elapsed = 0;
  private primaryPower = 0;
  private secondaryPower = 0;

  // Scratch vectors (zero per-frame heap allocations!)
  private readonly _v = new THREE.Vector3();
  private readonly _camPos = new THREE.Vector3();
  private readonly _camDir = new THREE.Vector3();

  constructor(opts: {
    lens?: LensPresetId;
    sensor?: SensorFormatId;
    look?: PlajahLookId;
    display?: DisplayOutputId;
    enabled?: boolean;
  } = {}) {
    this.lensId = opts.lens ?? 'plajah-prime-35';
    this.sensorId = opts.sensor ?? 'full-frame';
    this.lookId = opts.look ?? 'plajah-filmic';
    this.displayId = opts.display ?? 'srgb';
    this.enabled = opts.enabled ?? true;
    this.apertureFStop = PLAJAH_LENSES[this.lensId].defaultFStop;
    this.uniforms = createCameraPostUniforms(this.lookId);
  }

  get lens(): LensSpec {
    return PLAJAH_LENSES[this.lensId];
  }

  get sensor(): SensorSpec {
    return SENSOR_FORMATS[this.sensorId];
  }

  setLens(id: LensPresetId): this {
    if (PLAJAH_LENSES[id]) {
      this.lensId = id;
      this.apertureFStop = PLAJAH_LENSES[id].defaultFStop;
    }
    return this;
  }

  setSensor(id: SensorFormatId): this {
    if (SENSOR_FORMATS[id]) {
      this.sensorId = id;
    }
    return this;
  }

  setLook(id: PlajahLookId): this {
    if (PLAJAH_LOOKS[id]) {
      this.lookId = id;
    }
    return this;
  }

  setDisplay(id: DisplayOutputId): this {
    this.displayId = id;
    return this;
  }

  setAperture(fStop: number): this {
    this.apertureFStop = Math.max(this.lens.minFStop, Math.min(22, fStop));
    return this;
  }

  setShutterAngle(deg: number): this {
    this.shutterAngleDeg = Math.max(15, Math.min(360, deg));
    return this;
  }

  setIso(iso: number): this {
    this.iso = Math.max(50, Math.min(25600, iso));
    return this;
  }

  setFocusDistance(metres: number): this {
    this.focusDistanceM = Math.max(0.4, Math.min(2000, metres));
    return this;
  }

  setEvComp(stops: number): this {
    this.evComp = Math.max(-4, Math.min(4, stops));
    return this;
  }

  /** Motion-blur multiplier derived from physical cinema shutter angle (180° = 1.0, 90° = 0.5, 360° = 2.0). */
  get shutterMotionScale(): number {
    return this.shutterAngleDeg / 180;
  }

  /** Recommended camera exposure multiplier combining Step 2 baseExposure + EV compensation (or full manual EV100). */
  computeExposure(baseExposure: number, frameRate = 60): number {
    if (this.manualExposure) {
      return baseExposure * computeManualExposureMultiplier({
        apertureFStop: this.apertureFStop,
        shutterAngleDeg: this.shutterAngleDeg,
        frameRate,
        iso: this.iso,
        evComp: this.evComp,
      });
    }
    return baseExposure * Math.pow(2, this.evComp);
  }

  /** Compute current lens + sensor optical telemetry snapshot (for HUD, Photo Mode, Fabula, & tests). */
  getState(): PlajahCameraSnapshot {
    const lens = this.lens;
    const sensor = this.sensor;
    const dof = computeDofBoundsM(this.focusDistanceM, lens.focalLengthMm, this.apertureFStop);
    return {
      enabled: this.enabled,
      vrMode: this.vrMode,
      lens: this.lensId,
      sensor: this.sensorId,
      look: this.lookId,
      display: this.displayId,
      focalLengthMm: lens.focalLengthMm,
      apertureFStop: this.apertureFStop,
      shutterAngleDeg: this.shutterAngleDeg,
      iso: this.iso,
      focusDistanceM: this.focusDistanceM,
      evComp: this.evComp,
      verticalFovDeg: +computeVerticalFovDeg(lens.focalLengthMm, sensor.heightMm).toFixed(2),
      hyperfocalM: +dof.hyperfocalM.toFixed(2),
      dofNearM: +dof.nearM.toFixed(2),
      dofFarM: Number.isFinite(dof.farM) ? +dof.farM.toFixed(2) : Infinity,
      shutterMotionScale: +this.shutterMotionScale.toFixed(3),
      primaryFlarePower: +this.primaryPower.toFixed(3),
      secondaryFlarePower: +this.secondaryPower.toFixed(3),
    };
  }

  /**
   * Project world-space sun + brightest Radiance emitters into lens optical space and sync all GPU uniforms.
   * Zero per-frame heap allocations (~0.02 ms CPU).
   */
  update(input: PlajahCameraUpdateInput): void {
    this.elapsed += Math.max(0, Math.min(0.1, input.dt || 0.016));
    if (input.vrMode !== undefined) this.vrMode = input.vrMode;

    const u = this.uniforms;
    u.uEnabled.value = this.enabled ? 1 : 0;
    u.uVrMode.value = this.vrMode ? 1 : 0;
    u.uAspect.value = Math.max(0.3, input.aspect);
    u.uTime.value = this.elapsed;

    const lens = this.lens;
    const sensor = this.sensor;

    // 1. Sync Plajah Wide-Gamut Color Science uniforms (active whenever camera engine is enabled, including VR!)
    // Calibrated 1:1 with Step 2 PhysicalSky exposure so shadows keep deep cinema richness
    const finalExposure = this.computeExposure(input.baseExposure) * 1.02;
    syncColorScienceUniforms(u.color, {
      enabled: this.enabled,
      exposure: finalExposure,
      look: this.lookId,
      display: this.displayId,
      contrastOverride: this.contrastOverride,
      saturationOverride: this.saturationOverride,
    });

    if (!this.enabled || this.vrMode) {
      u.uFlare0.value.set(0.5, 0.5, 0, 0);
      u.uFlare1.value.set(0.5, 0.5, 0, 0);
      this.primaryPower = 0;
      this.secondaryPower = 0;
      return;
    }

    // 2. Optical cos^4(theta) vignetting + sensor noise + halation
    const tanHalfDiag = (0.5 * sensorDiagonalMm(sensor)) / Math.max(8, lens.focalLengthMm);
    u.uCos4Params.value.set(lens.vignetteStrength, tanHalfDiag);
    const noise = computeSensorNoise(this.iso, sensor, this.grainScale);
    u.uSensorParams.value.set(noise.shotNoise, noise.readNoise, noise.grainAmount, lens.chromaticAberration);

    // Stopping aperture down sharpens starburst diffraction spikes (real optics!)
    const stopRatio = Math.max(0, Math.min(1, (this.apertureFStop - lens.minFStop) / 6));
    u.uFlareGain.value = lens.flareIntensity * this.flareScale;
    u.uStarGain.value = lens.starburstStrength * (0.65 + 0.65 * stopRatio) * this.flareScale;
    u.uStarRays.value = starburstRayCount(lens.apertureBlades);
    u.uHalation.value = Math.max(lens.halation, sensor.halationDefault) * this.halationScale;

    // 3. Project primary bright source (Sun during day/golden hour, OR brightest streetlamp/headlight at night)
    const cam = input.camera;
    this._camPos.setFromMatrixPosition(cam.matrixWorld);
    this._camDir.set(0, 0, -1).transformDirection(cam.matrixWorld).normalize();

    const isRev = Boolean(input.reversedDepth);
    const farZ = isRev ? 0.0 : 1.0;
    let p0u = 0.5, p0v = 0.5, p0Pow = 0, p0Streak = 0, p0Z = farZ;
    let p0r = 1, p0g = 0.94, p0b = 0.84;
    let p1u = 0.5, p1v = 0.5, p1Pow = 0, p1Streak = 0, p1Z = farZ;
    let p1r = 1, p1g = 0.82, p1b = 0.56;

    const sunVis = (input.indoors ? 0 : 1) * Math.max(0, Math.min(1, input.sunVisibility ?? 0)) * (1 - (input.nightK ?? 0));
    if (input.sunDir && sunVis > 0.03) {
      const fwdDot = this._camDir.dot(input.sunDir);
      if (fwdDot > 0.12) {
        this._v.copy(this._camPos).addScaledVector(input.sunDir, 5000).project(cam);
        if (this._v.z < 1.0 && Math.abs(this._v.x) < 1.45 && Math.abs(this._v.y) < 1.45) {
          const su = this._v.x * 0.5 + 0.5;
          const sv = 1.0 - (this._v.y * 0.5 + 0.5);
          const edgeFade = Math.max(0, 1 - Math.hypot(this._v.x, this._v.y) / 1.45);
          // Warm low sun produces richer cinema flare than overhead zenith sun
          const lowSunBoost = 0.65 + 0.85 * Math.max(0, Math.min(1, 1 - Math.max(0, input.sunDir.y) * 1.9));
          p0u = su;
          p0v = sv;
          p0Z = farZ;
          p0Pow = Math.min(1.35, sunVis * edgeFade * lowSunBoost * 0.95);
          p0Streak = lens.anamorphicStreak;
          if (input.sunColor) {
            p0r = input.sunColor.r;
            p0g = input.sunColor.g;
            p0b = input.sunColor.b;
          }
        }
      }
    }

    // Rank up to 2 brightest visible Radiance point lights (night streetlamps, headlights, beacons!)
    // Normalize point-source optical flare energy inversely by exposure so night auto-exposure
    // never blows a 15 cm streetlamp bulb up into a blinding sun-sized veiling haze!
    if (input.brightSources && input.brightSources.length > 0) {
      const pointExpNorm = 1 / Math.max(0.85, finalExposure);
      for (let i = 0; i < input.brightSources.length; i++) {
        const s = input.brightSources[i];
        if (s.intensity <= 0.02) continue;
        const dx = s.x - this._camPos.x;
        const dy = s.y - this._camPos.y;
        const dz = s.z - this._camPos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < 4 || distSq > 260 * 260) continue;
        const dist = Math.sqrt(distSq);
        const fwd = (dx * this._camDir.x + dy * this._camDir.y + dz * this._camDir.z) / dist;
        if (fwd < 0.25) continue;

        this._v.set(s.x, s.y, s.z).project(cam);
        if (this._v.z >= 1.0 || Math.abs(this._v.x) > 1.25 || Math.abs(this._v.y) > 1.25) continue;

        const su = this._v.x * 0.5 + 0.5;
        const sv = 1.0 - (this._v.y * 0.5 + 0.5);
        // Convert Three.js OpenGL NDC z [-1..1] -> WebGPU [0..1] depth buffer value
        const srcZ = Math.max(0.0001, Math.min(0.9999, this._v.z * 0.5 + 0.5));
        const edgeFade = Math.max(0, 1 - Math.hypot(this._v.x, this._v.y) / 1.25);
        const distAtten = 1 / (1 + dist * 0.036);
        const score = Math.min(0.28, s.intensity * edgeFade * distAtten * 0.36 * pointExpNorm);
        if (score > p0Pow) {
          p1u = p0u; p1v = p0v; p1Pow = p0Pow; p1Streak = p0Streak; p1Z = p0Z; p1r = p0r; p1g = p0g; p1b = p0b;
          p0u = su; p0v = sv; p0Pow = score; p0Streak = lens.anamorphicStreak * 0.85; p0Z = srcZ; p0r = s.r; p0g = s.g; p0b = s.b;
        } else if (score > p1Pow) {
          p1u = su; p1v = sv; p1Pow = score; p1Streak = lens.anamorphicStreak * 0.68; p1Z = srcZ; p1r = s.r; p1g = s.g; p1b = s.b;
        }
      }
    }

    u.uFlare0.value.set(p0u, p0v, p0Pow, p0Streak);
    u.uFlare0Col.value.set(p0r, p0g, p0b);
    u.uFlare1.value.set(p1u, p1v, p1Pow, p1Streak);
    u.uFlare1Col.value.set(p1r, p1g, p1b);
    u.uFlareDepths.value.set(p0Z, p1Z, isRev ? 1 : 0);
    this.primaryPower = p0Pow;
    this.secondaryPower = p1Pow;
  }

  /** Expose helper for optical vignetting preview in UI/tests. */
  previewCornerVignette(): number {
    return computeCos4Vignette(1.0, this.lens.focalLengthMm, this.sensor, this.lens.vignetteStrength);
  }
}

export { computeShutterExposureSec };

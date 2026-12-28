import {
  Mesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
} from 'three/webgpu';
import type { Camera } from 'three/webgpu';
import {
  clamp,
  color,
  length,
  max,
  smoothstep,
  uniform,
  uv,
  vec2,
} from 'three/tsl';

export type XrVignetteLevel = 'off' | 'light' | 'strong';
export type XrSnapTurnDeg = 0 | 30 | 45;
export type XrHandThrottleMode = 'auto' | 'manual-pinch';
export type XrSteeringMode = 'wheel' | 'stick';

export interface XrComfortSettings {
  /** Off, light (default), or strong. Grows with turning rate, never speed. */
  vignette: XrVignetteLevel;
  /** True (default): softens car pitch/roll toward horizon. False: full vehicle motion. */
  horizonHold: boolean;
  /** Discrete snap turn angle in lobby/standing modes (degrees). */
  snapTurnDeg: XrSnapTurnDeg;
  /** Seated height adjustment in metres [-0.25, +0.25]. */
  seatedHeightOffsetM: number;
  /** Mirror primary hand / controls for left-handed players. */
  leftHanded: boolean;
  /** Hands-only driving throttle: auto (corner-aware) or right-pinch manual. */
  handThrottleMode: XrHandThrottleMode;
  /** Controller steering: grab 3D steering wheel (default) or thumbstick. */
  steeringMode: XrSteeringMode;
  /** Driving dynamics preset ('arcade' forgiving vs 'simulation' purist). */
  drivingModel: 'arcade' | 'simulation';
}

export const DEFAULT_XR_COMFORT: XrComfortSettings = {
  vignette: 'light',
  horizonHold: true,
  snapTurnDeg: 30,
  seatedHeightOffsetM: 0,
  leftHanded: false,
  handThrottleMode: 'auto',
  steeringMode: 'wheel',
  drivingModel: 'arcade',
};

const STORAGE_KEY = 'plajah.xr.comfort.v1';

export function sanitizeComfortSettings(
  raw: Partial<XrComfortSettings> | null | undefined,
): XrComfortSettings {
  const src = raw ?? {};
  const vignette: XrVignetteLevel =
    src.vignette === 'off' || src.vignette === 'light' || src.vignette === 'strong'
      ? src.vignette
      : DEFAULT_XR_COMFORT.vignette;
  const snapTurnDeg: XrSnapTurnDeg =
    src.snapTurnDeg === 0 || src.snapTurnDeg === 30 || src.snapTurnDeg === 45
      ? src.snapTurnDeg
      : DEFAULT_XR_COMFORT.snapTurnDeg;
  const heightRaw = Number(src.seatedHeightOffsetM);
  const seatedHeightOffsetM = Number.isFinite(heightRaw)
    ? Math.max(-0.25, Math.min(0.25, Math.round(heightRaw * 100) / 100))
    : 0;
  const handThrottleMode: XrHandThrottleMode =
    src.handThrottleMode === 'manual-pinch' ? 'manual-pinch' : 'auto';
  const steeringMode: XrSteeringMode =
    src.steeringMode === 'stick' ? 'stick' : 'wheel';
  const drivingModel =
    src.drivingModel === 'simulation' ? 'simulation' : 'arcade';

  return {
    vignette,
    horizonHold:
      typeof src.horizonHold === 'boolean'
        ? src.horizonHold
        : DEFAULT_XR_COMFORT.horizonHold,
    snapTurnDeg,
    seatedHeightOffsetM,
    leftHanded: Boolean(src.leftHanded),
    handThrottleMode,
    steeringMode,
    drivingModel,
  };
}

export function loadComfortSettings(
  storage: Pick<Storage, 'getItem'> | null = safeLocalStorage(),
): XrComfortSettings {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_XR_COMFORT };
    return sanitizeComfortSettings(JSON.parse(raw) as Partial<XrComfortSettings>);
  } catch {
    return { ...DEFAULT_XR_COMFORT };
  }
}

export function saveComfortSettings(
  settings: XrComfortSettings,
  storage: Pick<Storage, 'setItem'> | null = safeLocalStorage(),
): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(sanitizeComfortSettings(settings)));
  } catch {
    // ignore private browsing quota errors
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Computes comfort vignette intensity [0, 1] strictly from angular turning rate (rad/s),
 * NEVER from forward speed (docs/PLAJAH_XR.md Section 5.4).
 */
export function computeTurnVignetteStrength(
  yawRateRadPerSec: number,
  level: XrVignetteLevel,
): number {
  if (level === 'off') return 0;
  const absYaw = Math.abs(yawRateRadPerSec);
  if (absYaw < 0.14) return 0;
  const normalized = Math.max(0, Math.min(1, (absYaw - 0.14) / 1.15));
  const maxIntensity = level === 'strong' ? 0.88 : 0.48;
  return normalized * maxIntensity;
}

export interface XrComfortOverlay {
  readonly mesh: Mesh;
  /** Current combined fade [0..1] (1 = full black). */
  readonly fadeAmount: number;
  /** Current vignette strength [0..1]. */
  readonly vignetteAmount: number;
  /** Update per frame with vehicle turning rate and head-out-of-cabin clip fade [0..1]. */
  update: (
    dtSec: number,
    yawRateRadPerSec: number,
    vignetteLevel: XrVignetteLevel,
    headClipFade01: number,
  ) => void;
  /** Rule 1: smooth fade-to-black cut between lobby and car. Calls `onBlack` at full black. */
  fadeTransition: (onBlack: () => void, durationSec?: number) => void;
  dispose: () => void;
}

/**
 * Single-quad TSL comfort vignette + head-clip / transition fade curtain attached to the camera.
 * Costs 0 draws when fully clear (mesh.visible = false), 1 tiny draw only while turning or fading.
 */
export function createXrComfortOverlay(camera: Camera): XrComfortOverlay {
  const uVignette = uniform(0.0);
  const uFade = uniform(0.0);

  // Radial distance from screen center [0..~0.707]
  const centered = uv().sub(vec2(0.5, 0.5));
  const dist = length(centered).mul(2.0); // 0 at center, 1 at edge, 1.414 at corner

  // Inner clear radius shrinks gently as uVignette rises; never blocks center view
  const innerRadius = clamp(uVignette.mul(-0.42).add(0.88), 0.38, 0.92);
  const outerRadius = innerRadius.add(0.45);
  const vigAlpha = smoothstep(innerRadius, outerRadius, dist).mul(uVignette);
  const totalAlpha = clamp(max(vigAlpha, uFade), 0.0, 1.0);

  const mat = new MeshBasicNodeMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  mat.colorNode = color(0x05040a);
  mat.opacityNode = totalAlpha;
  // Bypass inline tone-mapping on pure black overlay
  mat.userData.bypassOutputTransform = true;

  // Placed at -0.14 m (safely past near=0.1 m) and sized to cover full Quest 3S FOV
  const geo = new PlaneGeometry(0.95, 0.95);
  const mesh = new Mesh(geo, mat);
  mesh.name = 'PlajahXrComfortOverlay';
  mesh.position.set(0, 0, -0.14);
  mesh.renderOrder = 9999;
  mesh.frustumCulled = false;
  mesh.visible = false;
  camera.add(mesh);

  let currentVig = 0;
  let currentClipFade = 0;
  let transState: 'idle' | 'out' | 'in' = 'idle';
  let transAlpha = 0;
  let transSpeed = 5.0;
  let transCallback: (() => void) | null = null;

  return {
    mesh,
    get fadeAmount() {
      return Math.max(currentClipFade, transAlpha);
    },
    get vignetteAmount() {
      return currentVig;
    },
    update(dtSec, yawRateRadPerSec, vignetteLevel, headClipFade01) {
      const dt = Math.min(0.1, Math.max(0, dtSec));
      const targetVig = computeTurnVignetteStrength(yawRateRadPerSec, vignetteLevel);
      const vigRate = targetVig > currentVig ? 9.0 : 4.5;
      currentVig += (targetVig - currentVig) * (1 - Math.exp(-vigRate * dt));

      const targetClip = Math.max(0, Math.min(1, headClipFade01));
      const clipRate = targetClip > currentClipFade ? 14.0 : 8.0;
      currentClipFade += (targetClip - currentClipFade) * (1 - Math.exp(-clipRate * dt));

      if (transState === 'out') {
        transAlpha = Math.min(1, transAlpha + dt * transSpeed);
        if (transAlpha >= 1) {
          const cb = transCallback;
          transCallback = null;
          transState = 'in';
          cb?.();
        }
      } else if (transState === 'in') {
        transAlpha = Math.max(0, transAlpha - dt * transSpeed);
        if (transAlpha <= 0) {
          transState = 'idle';
        }
      }

      const fade = Math.max(currentClipFade, transAlpha);
      uVignette.value = currentVig;
      uFade.value = fade;
      mesh.visible = currentVig > 0.008 || fade > 0.008;
    },
    fadeTransition(onBlack, durationSec = 0.24) {
      transSpeed = 1 / Math.max(0.06, durationSec);
      transCallback = onBlack;
      transState = 'out';
    },
    dispose() {
      camera.remove(mesh);
      geo.dispose();
      mat.dispose();
    },
  };
}

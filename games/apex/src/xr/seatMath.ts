/**
 * Pure seat geometry, cabin head-clip fade, and 1-hand / 2-hand steering wheel grab math.
 * Zero Vite-only imports (`import.meta.glob`), so directly unit-testable in Node (`tsx --test`).
 */

/** Exact driver eye offset in the Apex car frame (docs/PLAJAH_XR.md Section 5.2, region.ts:13774). */
export const DRIVER_EYE_IN_CAR = Object.freeze({ x: 0.4, y: 1.1, z: -0.36 });
/** Apex car faces +Z; WebXR head camera looks down -Z, so the driver rig turns 180 deg. */
export const DRIVER_SEAT_FORWARD_YAW_RAD = Math.PI;
/** Steering wheel center in car frame (matches carKit.ts line 666). */
export const STEERING_WHEEL_CAR_POS = Object.freeze({ x: 0.4, y: 0.82, z: 0.13 });
export const STEERING_WHEEL_RADIUS_M = 0.175;
/** Maximum steering wheel rotation angle (radians): 450 deg (1.25 turns) each side. */
export const MAX_WHEEL_ANGLE_RAD = (450 * Math.PI) / 180;

export interface CabinHeadBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  fadeBandM: number;
}

export const DEFAULT_CABIN_BOUNDS: CabinHeadBounds = {
  minX: -0.62,
  maxX: 0.72,
  minY: 0.62,
  maxY: 1.24,
  minZ: -0.82,
  maxZ: 0.44,
  fadeBandM: 0.11,
};

/**
 * Pure cabin-boundary check: returns fade-to-black amount in [0, 1] when the player's head
 * passes through a door, roof, or windshield (docs/PLAJAH_XR.md Section 5.4 — fade, never push back).
 */
export function computeCabinHeadClipFade(
  headInCar: { x: number; y: number; z: number },
  bounds: CabinHeadBounds = DEFAULT_CABIN_BOUNDS,
): number {
  const overX = Math.max(bounds.minX - headInCar.x, headInCar.x - bounds.maxX, 0);
  const overY = Math.max(bounds.minY - headInCar.y, headInCar.y - bounds.maxY, 0);
  const overZ = Math.max(bounds.minZ - headInCar.z, headInCar.z - bounds.maxZ, 0);
  const excess = Math.max(overX, overY, overZ);
  if (excess <= 0) return 0;
  return Math.max(0, Math.min(1, excess / Math.max(0.02, bounds.fadeBandM)));
}

export interface WheelHandSample {
  /** True while this hand is actively gripping/pinching on the steering wheel. */
  grabbing: boolean;
  /** Hand position in the steering wheel's local XY plane (Z along steering shaft). */
  localX: number;
  localY: number;
  /** True when the hand is within rim grab reach to start a new grab. */
  inReach: boolean;
}

export interface WheelGrabberState {
  /** Unwrapped steering wheel angle in radians (+ = turning left / CCW from driver seat). */
  angleRad: number;
  /** Normalized steering output in [-1 (right), +1 (left)]. */
  steerNorm: number;
  leftGrabbing: boolean;
  rightGrabbing: boolean;
  leftPrevPolar: number | null;
  rightPrevPolar: number | null;
  /** Tracks seconds since hand tracking dropped while gripping (< 0.3s holds last value). */
  lostHoldSec: number;
  wasGrabbing: boolean;
}

export function createWheelGrabberState(): WheelGrabberState {
  return {
    angleRad: 0,
    steerNorm: 0,
    leftGrabbing: false,
    rightGrabbing: false,
    leftPrevPolar: null,
    rightPrevPolar: null,
    lostHoldSec: 0,
    wasGrabbing: false,
  };
}

function shortestDeltaRad(next: number, prev: number): number {
  let d = next - prev;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Pure steering wheel angle integrator supporting ONE hand AND TWO hands,
 * including continuous multi-turn unwrapping past +-360 deg (+-450 deg lock-to-lock).
 */
export function stepSteeringWheelGrab(
  state: WheelGrabberState,
  left: WheelHandSample,
  right: WheelHandSample,
  dtSec: number,
  options?: {
    maxAngleRad?: number;
    trackingLost?: boolean;
    speedMps?: number;
  },
): WheelGrabberState {
  const maxAngle = options?.maxAngleRad ?? MAX_WHEEL_ANGLE_RAD;
  const dt = Math.min(0.1, Math.max(0, dtSec));

  const nextLeft = left.grabbing && (state.leftGrabbing || left.inReach);
  const nextRight = right.grabbing && (state.rightGrabbing || right.inReach);

  let deltaSum = 0;
  let activeCount = 0;

  if (nextLeft) {
    const r = Math.hypot(left.localX, left.localY);
    if (r > 0.03) {
      const polar = Math.atan2(left.localY, left.localX);
      if (state.leftGrabbing && state.leftPrevPolar !== null) {
        deltaSum += -shortestDeltaRad(polar, state.leftPrevPolar);
        activeCount += 1;
      }
      state.leftPrevPolar = polar;
    }
  } else {
    state.leftPrevPolar = null;
  }

  if (nextRight) {
    const r = Math.hypot(right.localX, right.localY);
    if (r > 0.03) {
      const polar = Math.atan2(right.localY, right.localX);
      if (state.rightGrabbing && state.rightPrevPolar !== null) {
        deltaSum += -shortestDeltaRad(polar, state.rightPrevPolar);
        activeCount += 1;
      }
      state.rightPrevPolar = polar;
    }
  } else {
    state.rightPrevPolar = null;
  }

  state.leftGrabbing = nextLeft;
  state.rightGrabbing = nextRight;

  const anyGrabbing = nextLeft || nextRight;

  if (anyGrabbing) {
    state.lostHoldSec = 0;
    state.wasGrabbing = true;
    if (activeCount > 0) {
      const avgDelta = deltaSum / activeCount;
      state.angleRad = Math.max(
        -maxAngle,
        Math.min(maxAngle, state.angleRad + avgDelta),
      );
    }
  } else if (options?.trackingLost && state.wasGrabbing && state.lostHoldSec < 0.3) {
    state.lostHoldSec += dt;
  } else {
    state.wasGrabbing = false;
    state.lostHoldSec = 0;
    const speedFactor = 1 + Math.min(2.2, Math.abs(options?.speedMps ?? 0) / 22);
    const returnRate = 6.5 * speedFactor;
    state.angleRad *= Math.exp(-returnRate * dt);
    if (Math.abs(state.angleRad) < 0.004) state.angleRad = 0;
  }

  const fullLockRad = (240 * Math.PI) / 180;
  state.steerNorm = Math.max(-1, Math.min(1, state.angleRad / fullLockRad));

  return state;
}

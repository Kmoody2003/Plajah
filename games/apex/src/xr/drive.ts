import type { XrComfortSettings } from '../../../../playkit/xr/comfort';
import type { XrInputFrame } from '../../../../playkit/xr/input';
import { createCarState, setWorldBounds, type CarInput, type CarState } from '../physics';
import type { CarSpec } from '../manufacturers';
import { lapsFor } from '../raceLaps';
import { DRIVE_PRESETS, stepCarDynamics } from '../vehicleDynamics';
import type { CourseHeightField, GroundSample } from './course';
import type { WheelGrabberState } from './seatMath';

export interface LapTimingState {
  currentLap: number;
  totalLaps: number;
  lapTimeSec: number;
  lastLapSec: number | null;
  bestLapSec: number | null;
  lapProgress01: number;
  cornerName: string;
  completedLaps: number;
  offTrack: boolean;
  /** True on the single frame a new lap finishes. */
  lapJustCompleted: boolean;
}

/**
 * Pure input mapper: converts VR controllers, hands-only, gamepad, or desktop keyboard
 * into Apex's `CarInput` (docs/PLAJAH_XR.md Section 5.4).
 */
export function computeXrCarInput(options: {
  input: XrInputFrame;
  wheelGrabber: WheelGrabberState;
  comfort: XrComfortSettings;
  speedMps: number;
  lookaheadMaxCurv: number;
  paused: boolean;
}): CarInput {
  if (options.paused) {
    return {
      throttle: 0,
      brake: 0.65,
      steer: 0,
      handbrake: true,
      analogSteer: true,
      analogPedals: true,
    };
  }

  const { input, wheelGrabber, comfort, speedMps, lookaheadMaxCurv } = options;
  const wheelHeld = wheelGrabber.leftGrabbing || wheelGrabber.rightGrabbing;

  // 1. Desktop keyboard input (always works for testing outside VR)
  const kbActive =
    input.desktop.throttle > 0 ||
    input.desktop.brake > 0 ||
    Math.abs(input.desktop.steer) > 0 ||
    input.desktop.handbrake;

  // 2. Standard Bluetooth Xbox / PlayStation Gamepad (NEVER locked out by idle Quest hands/controllers!)
  const gp = input.gamepad;
  const gpActive =
    gp.connected &&
    (gp.rt > 0.04 ||
      gp.lt > 0.04 ||
      Math.abs(gp.leftStickX) > 0.05 ||
      gp.a ||
      gp.b);

  if (gpActive) {
    return {
      throttle: gp.rt,
      brake: gp.lt,
      steer: -gp.leftStickX, // CarInput: +1 = left, -1 = right
      handbrake: gp.a || gp.b,
      analogSteer: true,
      analogPedals: true,
    };
  }

  // 3. VR Controllers (Quest Touch Plus / Android XR controllers)
  // Xbox-style layout by default: RT = gas, LT = brake/reverse, Left Stick = steer, A = handbrake.
  // Triggered whenever EITHER controller is active OR reports non-zero trigger/stick input.
  const hasControllerActive =
    input.activeDevice === 'controllers' ||
    input.left.mode === 'controller' ||
    input.right.mode === 'controller' ||
    input.right.trigger > 0.03 ||
    input.left.trigger > 0.03 ||
    Math.abs(input.left.stickX) > 0.03 ||
    Math.abs(input.right.stickX) > 0.03;

  if (hasControllerActive) {
    const accelHand = comfort.leftHanded ? input.left : input.right;
    const brakeHand = comfort.leftHanded ? input.right : input.left;
    const stickHand = comfort.leftHanded ? input.right : input.left;
    const otherHand = comfort.leftHanded ? input.left : input.right;

    const throttle = Math.max(accelHand.trigger, input.desktop.throttle);
    const brake = Math.max(brakeHand.trigger, input.desktop.brake);
    const handbrake =
      accelHand.buttonPrimary || brakeHand.buttonPrimary || input.desktop.handbrake;

    // Left thumbstick always steers immediately like an Xbox controller; grabbing the 3D wheel rim
    // seamlessly takes over steering while held (unless the player actively pushes the thumbstick).
    // If only one controller is awake (e.g. right-only), fall back to that controller's thumbstick.
    let steer = 0;
    let analogSteer = true;
    if (Math.abs(stickHand.stickX) > 0.02) {
      steer = -stickHand.stickX;
    } else if (stickHand.mode !== 'controller' && Math.abs(otherHand.stickX) > 0.02) {
      steer = -otherHand.stickX;
    } else if (wheelHeld && comfort.steeringMode === 'wheel') {
      steer = wheelGrabber.steerNorm;
    } else if (comfort.steeringMode === 'stick') {
      steer = -stickHand.stickX;
    } else if (wheelGrabber.lostHoldSec > 0 && wheelGrabber.lostHoldSec < 0.3) {
      steer = wheelGrabber.steerNorm;
    } else if (Math.abs(input.desktop.steer) > 0) {
      steer = input.desktop.steer;
      analogSteer = false;
    }

    return {
      throttle,
      brake,
      steer,
      handbrake,
      analogSteer,
      analogPedals: true,
    };
  }

  // 4. Hands-Only Driving (Quest hand tracking & Android XR default!)
  if (input.activeDevice === 'hands') {
    const throttleHand = comfort.leftHanded ? input.left : input.right;
    const brakeHand = comfort.leftHanded ? input.right : input.left;
    const bothLostLong =
      input.left.trackingLostSec >= 0.3 && input.right.trackingLostSec >= 0.3;

    const steer = bothLostLong ? 0 : wheelGrabber.steerNorm;
    const brake = brakeHand.pinchActive && !wheelGrabber.leftGrabbing
      ? Math.max(0.2, brakeHand.pinchStrength)
      : 0;

    let throttle = 0;
    if (bothLostLong) {
      // Section 5.4: losing hand tracking > 0.3 s eases off throttle and centers wheel
      throttle = 0;
    } else if (comfort.handThrottleMode === 'manual-pinch') {
      throttle = throttleHand.pinchStrength;
    } else {
      // Automatic corner-aware throttle that eases naturally for upcoming corners!
      // Safe cornering speed estimate: v = sqrt(a_lat / curv), a_lat ~ 10.5 m/s^2
      const safeCornerMps =
        lookaheadMaxCurv > 0.004
          ? Math.max(14, Math.min(62, Math.sqrt(10.5 / lookaheadMaxCurv)))
          : 64;
      if (brake > 0.1) {
        throttle = 0;
      } else if (wheelHeld || speedMps > 2.5) {
        if (speedMps < safeCornerMps * 0.92) {
          throttle = Math.min(0.88, 0.45 + (safeCornerMps - speedMps) / 28);
        } else if (speedMps < safeCornerMps * 1.06) {
          throttle = 0.24;
        } else {
          throttle = 0;
        }
      }
    }

    return {
      throttle,
      brake,
      steer,
      handbrake: false,
      analogSteer: true,
      analogPedals: true,
    };
  }

  // 5. Desktop keyboard preview fallback
  if (kbActive) {
    return {
      throttle: input.desktop.throttle,
      brake: input.desktop.brake,
      steer: input.desktop.steer,
      handbrake: input.desktop.handbrake,
      analogSteer: false,
      analogPedals: false,
    };
  }

  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    analogSteer: true,
    analogPedals: true,
  };
}

export function formatLapTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return '--:--.---';
  const totalMs = Math.round(sec * 1000);
  const mins = Math.floor(totalMs / 60000);
  const remMs = totalMs % 60000;
  const secs = Math.floor(remMs / 1000);
  const ms = remMs % 1000;
  return `${mins}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export interface ApexVrDriveSession {
  readonly carState: CarState;
  readonly lapState: LapTimingState;
  readonly lastGround: GroundSample;
  readonly lastInput: CarInput;
  /** Place car cleanly on Vintner's Vale start grid. */
  resetToGrid: () => void;
  /** Advance Apex's real vehicle dynamics + barrier containment + lap counter. */
  step: (
    dtSec: number,
    input: XrInputFrame,
    wheelGrabber: WheelGrabberState,
    comfort: XrComfortSettings,
    paused: boolean,
  ) => void;
}

/**
 * Driving physics + lap session controller on Vintner's Vale Circuit.
 * Reuses Apex's `createCarState` (physics.ts), `stepCarDynamics` (vehicleDynamics.ts),
 * and `lapsFor` (raceLaps.ts) directly — zero region.ts dependency!
 */
export function createApexVrDriveSession(
  spec: CarSpec,
  course: CourseHeightField,
): ApexVrDriveSession {
  // Set generous world bounds around the origin-centered circuit
  setWorldBounds(-2400, 2400, -2400, 2400);

  const carState = createCarState(
    course.startPose.x,
    course.startPose.y,
    course.startPose.z,
    course.startPose.yaw,
  );

  const totalLaps = lapsFor('vintners_vale_circuit', {
    lengthM: course.lengthM,
    closed: true,
    oneLap: false,
  });

  const lapState: LapTimingState = {
    currentLap: 1,
    totalLaps,
    lapTimeSec: 0,
    lastLapSec: null,
    bestLapSec: null,
    lapProgress01: 0,
    cornerName: 'Main Straight',
    completedLaps: 0,
    offTrack: false,
    lapJustCompleted: false,
  };

  let lastGround: GroundSample = course.sample(carState.pos.x, carState.pos.z);
  let lastInput: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  let prevTrackS = 0;
  let passedMidpoint = false;

  const resetToGrid = () => {
    const start = course.startPose;
    const g = course.sample(start.x, start.z);
    carState.pos.set(start.x, g.y, start.z);
    carState.vel.set(0, 0, 0);
    carState.verticalVel = 0;
    carState.yaw = start.yaw;
    carState.angularVel = 0;
    carState.steerAngle = 0;
    carState.steerInputSmoothed = 0;
    carState.speedMps = 0;
    carState.forwardSpeed = 0;
    carState.lateralSpeed = 0;
    carState.rpm = spec.engine.idleRpm;
    carState.gear = 1;
    carState.prevGear = 1;
    carState.pitch = 0;
    carState.roll = 0;
    carState.wheelCompression = [0, 0, 0, 0];
    carState.wheelCompVel = [0, 0, 0, 0];
    carState.prevCornerGround = [g.y, g.y, g.y, g.y];
    lastGround = g;
    prevTrackS = g.trackS;
    passedMidpoint = false;
    lapState.lapTimeSec = 0;
    lapState.lapProgress01 = 0;
    lapState.cornerName = 'Main Straight';
    lapState.offTrack = false;
    lapState.lapJustCompleted = false;
  };

  resetToGrid();

  return {
    carState,
    lapState,
    get lastGround() {
      return lastGround;
    },
    get lastInput() {
      return lastInput;
    },
    resetToGrid,
    step(dtSec, input, wheelGrabber, comfort, paused) {
      lapState.lapJustCompleted = false;
      const dt = Number.isFinite(dtSec) ? Math.min(0.05, Math.max(0, dtSec)) : 0;

      lastInput = computeXrCarInput({
        input,
        wheelGrabber,
        comfort,
        speedMps: Number.isFinite(carState.speedMps) ? carState.speedMps : 0,
        lookaheadMaxCurv: Number.isFinite(lastGround.lookaheadMaxCurv)
          ? lastGround.lookaheadMaxCurv
          : 0,
        paused,
      });

      if (paused || dt <= 1e-6) return;

      const assists =
        comfort.drivingModel === 'simulation'
          ? DRIVE_PRESETS.simulation
          : DRIVE_PRESETS.arcade;

      stepCarDynamics(
        carState,
        spec,
        lastInput,
        dt,
        course.heightAt,
        course.surfaceAt,
        [],
        assists,
      );

      // Guard against any non-finite physics state after extreme session transitions
      if (
        !Number.isFinite(carState.pos.x) ||
        !Number.isFinite(carState.pos.y) ||
        !Number.isFinite(carState.pos.z) ||
        !Number.isFinite(carState.yaw)
      ) {
        resetToGrid();
        return;
      }

      // Soft guardrail / concrete wall containment so the car never escapes the estate or falls off the world
      const g = course.sample(carState.pos.x, carState.pos.z);
      const maxLat = g.barrierOffsetM - 1.15;
      if (Math.abs(g.lateralM) > maxLat) {
        const sign = Math.sign(g.lateralM);
        const pen = Math.abs(g.lateralM) - maxLat;
        carState.pos.x -= g.nx * sign * pen;
        carState.pos.z -= g.nz * sign * pen;

        // Kill outward velocity component and apply gentle glancing wall scrape
        const vOut = (carState.vel.x * g.nx + carState.vel.z * g.nz) * sign;
        if (vOut > 0) {
          carState.vel.x -= g.nx * sign * vOut * 1.18;
          carState.vel.z -= g.nz * sign * vOut * 1.18;
          carState.vel.multiplyScalar(0.92);
          carState.suspensionImpact = Math.max(
            carState.suspensionImpact,
            Math.min(1, vOut / 14),
          );
        }
        carState.pos.y = Math.max(carState.pos.y, g.y);
      }

      // Safety floor guard: never fall through the road under any frame hitch
      if (carState.pos.y < g.y - 0.15) {
        carState.pos.y = g.y;
        if (carState.verticalVel < 0) carState.verticalVel = 0;
      }

      lastGround = g;

      // Lap timing & sector progression
      lapState.lapTimeSec += dt;
      lapState.lapProgress01 = g.trackS / Math.max(1, course.lengthM);
      lapState.cornerName = course.nearestCornerName(g.trackS);
      lapState.offTrack = Math.abs(g.lateralM) > course.halfWidthM + 0.8;

      if (g.trackS > course.lengthM * 0.42 && g.trackS < course.lengthM * 0.65) {
        passedMidpoint = true;
      }

      // Crossed start/finish line going forward after completing the loop
      if (
        passedMidpoint &&
        prevTrackS > course.lengthM * 0.85 &&
        g.trackS < course.lengthM * 0.15
      ) {
        lapState.lastLapSec = lapState.lapTimeSec;
        if (
          lapState.bestLapSec === null ||
          lapState.lapTimeSec < lapState.bestLapSec
        ) {
          lapState.bestLapSec = lapState.lapTimeSec;
        }
        lapState.completedLaps += 1;
        lapState.currentLap += 1;
        lapState.lapTimeSec = 0;
        lapState.lapJustCompleted = true;
        passedMidpoint = false;
      }

      prevTrackS = g.trackS;
    },
  };
}

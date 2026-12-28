import {
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  Object3D,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three/webgpu';
import { uniform } from 'three/tsl';

import type { XrHardwareProfile } from '../../../../playkit/xr/hardware';
import type { XrHandInputState, XrHandSide, XrInputFrame } from '../../../../playkit/xr/input';
import type { PlaykitGiUniforms } from '../../../../playkit/render/liveLighting';
import type { CarRig } from '../car';
import type { CarKit, Cockpit } from '../carKit';
import {
  cockpitThemeFor,
  type CockpitTheme,
  type InfotainmentSnapshot,
} from '../cockpitInfotainment';
import { CARS, type CarSpec } from '../manufacturers';
import { loadScanCarById } from '../scancar';
import { upgradeCarRigToWebGPU } from '../tsl/apexWebGpuAdapter';
import { initRegionTslContext } from '../tsl/webgpuRuntime';
import {
  MAX_WHEEL_ANGLE_RAD,
  STEERING_WHEEL_RADIUS_M,
  createWheelGrabberState,
  stepSteeringWheelGrab,
  type WheelGrabberState,
  type WheelHandSample,
} from './seatMath';

export {
  DEFAULT_CABIN_BOUNDS,
  DRIVER_EYE_IN_CAR,
  DRIVER_SEAT_FORWARD_YAW_RAD,
  MAX_WHEEL_ANGLE_RAD,
  STEERING_WHEEL_CAR_POS,
  STEERING_WHEEL_RADIUS_M,
  computeCabinHeadClipFade,
  createWheelGrabberState,
  stepSteeringWheelGrab,
  type CabinHeadBounds,
  type WheelGrabberState,
  type WheelHandSample,
} from './seatMath';

// ── Lightweight WebGPU GI uniforms for standalone XR car loading ──────────────

export function createXrApexGiUniforms(): PlaykitGiUniforms {
  const uGiUpper = uniform(new Color(0x88b4dc));
  const uGiLower = uniform(new Color(0x4a4538));
  const uGiInteriorMix = uniform(0.18);
  const uDetailStrength = uniform(0.55);
  return {
    uGiUpper,
    uGiLower,
    uGiInteriorMix,
    uDetailStrength,
  };
}

export interface CarBudgetReport {
  meshCount: number;
  triangles: number;
  cockpitMeshes: number;
  cockpitTriangles: number;
}

export function measureCarBudget(root: Group): CarBudgetReport {
  let meshCount = 0;
  let triangles = 0;
  let cockpitMeshes = 0;
  let cockpitTriangles = 0;

  root.traverse((obj) => {
    const m = obj as Mesh;
    if (!m.isMesh || !m.geometry) return;
    const idx = m.geometry.index;
    const pos = m.geometry.getAttribute('position');
    const tris = idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0;
    const inCockpit = isInsideCockpit(obj);
    if (inCockpit) {
      cockpitMeshes += 1;
      cockpitTriangles += tris;
    } else {
      meshCount += 1;
      triangles += tris;
    }
  });

  return { meshCount, triangles, cockpitMeshes, cockpitTriangles };
}

function isInsideCockpit(obj: { name?: string; parent?: { name?: string; parent?: unknown } | null }): boolean {
  let cur: { name?: string; parent?: unknown } | null | undefined = obj;
  while (cur) {
    if (cur.name === 'kit-cockpit') return true;
    cur = cur.parent as { name?: string; parent?: unknown } | null | undefined;
  }
  return false;
}

// ── Apex XR Car & Cabin Seat Controller ──────────────────────────────────────

export interface ApexXrCarHandle {
  readonly carId: string;
  readonly spec: CarSpec;
  readonly root: Group;
  readonly rig: CarRig;
  readonly kit: CarKit | null;
  readonly cockpit: Cockpit | null;
  readonly theme: CockpitTheme;
  readonly budget: CarBudgetReport;
  readonly wheelGrabber: WheelGrabberState;
  readonly dashScreenMesh: Mesh | null;
  /** Toggle interior Driver view vs exterior Showroom/Lobby view. */
  setSeatedInside: (inside: boolean) => void;
  /** Update wheel grab, live cockpit dials (20 Hz), infotainment (5 Hz), and suspension/wheels. */
  update: (options: {
    dtSec: number;
    nowMs: number;
    input: XrInputFrame;
    wheelControlEnabled: boolean;
    speedMps: number;
    steerAngleRad: number;
    rpm: number;
    gear: number;
    throttle: number;
    brake: number;
    wheelCompression: readonly number[];
    infoSnapshot?: InfotainmentSnapshot;
  }) => {
    grabbingHand: XrHandSide | 'both' | null;
    leftInReach: boolean;
    rightInReach: boolean;
  };
  /** Test whether either hand touched or ray-clicked the car's center dash screen. */
  checkDashScreenTap: (input: XrInputFrame) => boolean;
  dispose: () => void;
}

const _invCol = new Matrix4();
const _localHand = new Vector3();
const _invDash = new Matrix4();
const _dashLocalTip = new Vector3();
const _dashLocalOrigin = new Vector3();
const _dashLocalDir = new Vector3();
const _wheelScale = new Vector3();
const _wheelQuat = new Quaternion();

/**
 * Loads Apex's real player car (Kestrel Sovereign GT-R by default) with its TSL WebGPU clearcoat,
 * moving suspension, live instrument cluster, center infotainment touchscreen, and grabbable 3D wheel.
 */
export async function loadApexXrCar(options: {
  hardware: XrHardwareProfile;
  carId?: string;
}): Promise<ApexXrCarHandle> {
  const carId = options.carId ?? 'kestrel';
  const spec = carId === 'aurelia' ? CARS.aurelia : CARS.kestrel;

  // Section 5.2 Trap 3: set window.perfTier BEFORE loading a scan car so scancar.ts picks its lean build!
  const tierForCar = options.hardware.isStandaloneHeadset
    ? 'low'
    : options.hardware.perfTier === 'high'
      ? 'medium'
      : 'low';
  if (typeof window !== 'undefined') {
    (window as unknown as { perfTier?: string }).perfTier = tierForCar;
  }

  // Section 5.2 Trap 1: start initRegionTslContext BEFORE loading the car so TSL materials build cleanly!
  const gi = createXrApexGiUniforms();
  initRegionTslContext(gi, 140, true);

  const rig = await loadScanCarById(carId);
  upgradeCarRigToWebGPU(rig, gi, spec.paintHex);

  const root = new Group();
  root.name = `ApexXrCar_${carId}`;
  root.add(rig.group);

  // Ensure car meshes are crisp and don't try to cast expensive high-res shadows on standalone XR
  rig.group.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) {
      m.castShadow = false;
      m.receiveShadow = true;
    }
  });

  const kit = (rig.group.userData.kit as CarKit | undefined) ?? null;
  const cockpit = kit?.cockpit ?? null;
  const theme = cockpit?.theme ?? cockpitThemeFor(carId, spec.accentHex, 'gt');

  if (cockpit) {
    cockpit.configure({
      redlineRpm: spec.engine.redlineRpm,
      maxRpm: Math.ceil((spec.engine.redlineRpm + 800) / 1000) * 1000,
      maxMph: Math.round(spec.topSpeedMps * 2.23694 * 1.15),
      carId,
    });
  }

  // Subtle glowing grab ring on the steering wheel rim (visible only when a hand is in reach or grabbing)
  let grabRing: Mesh | null = null;
  let grabRingMat: MeshBasicNodeMaterial | null = null;
  let dashScreenMesh: Mesh | null = null;

  if (cockpit) {
    grabRingMat = new MeshBasicNodeMaterial({
      color: 0x00daf3,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    grabRingMat.userData.bypassOutputTransform = true;
    grabRing = new Mesh(
      new TorusGeometry(STEERING_WHEEL_RADIUS_M, 0.021, 8, 32),
      grabRingMat,
    );
    grabRing.name = 'XrWheelGrabRing';
    grabRing.visible = false;
    cockpit.steeringWheel.add(grabRing);

    cockpit.group.traverse((o) => {
      if (o.name === 'kit-infotainment-screen' && (o as Mesh).isMesh) {
        dashScreenMesh = o as Mesh;
      }
    });
  }

  const budget = measureCarBudget(root);
  const wheelGrabber = createWheelGrabberState();

  let seatedInside = false;
  let lastDialRedrawMs = 0;
  let lastDashRedrawMs = 0;
  let prevDashTouch = false;

  const setSeatedInside = (inside: boolean) => {
    seatedInside = inside;
    if (cockpit) {
      cockpit.group.visible = inside;
    }
    // Underbody control arms/coilovers are invisible from inside the driver's seat — save draws & tris!
    if (kit?.suspension) {
      kit.suspension.group.visible = !inside;
    }
    // Mirror region.ts:13765 — hide opaque exterior cabin liners when sitting inside so windows are clear!
    rig.group.traverse((o) => {
      if (o.userData?.cabinLiner) {
        o.visible = !inside;
      }
      // On standalone headsets / driving view, prefer LOD1 (~25k tris) over LOD0 (150k tris) for exterior shell
      // so both eyes stay far inside the 750k tri & 200 draw Quest 3S budget while looking crisp over the hood.
      const maybeLod = o as {
        isLOD?: boolean;
        levels?: Array<{ object: Object3D; distance: number }>;
        autoUpdate?: boolean;
      };
      if (maybeLod.isLOD && Array.isArray(maybeLod.levels) && maybeLod.levels.length >= 2) {
        if (inside) {
          maybeLod.autoUpdate = false;
          maybeLod.levels.forEach((lvl, idx) => {
            lvl.object.visible = idx === 1;
          });
        } else {
          maybeLod.autoUpdate = true;
        }
      }
    });
  };

  setSeatedInside(false);

  const sampleHandOnWheel = (
    hand: XrHandInputState,
    invColumnMat: Matrix4,
  ): WheelHandSample => {
    if (!hand.active) {
      return { grabbing: false, localX: 0, localY: 0, inReach: false };
    }
    _localHand.copy(hand.gripPosition).applyMatrix4(invColumnMat);
    const radialDist = Math.abs(Math.hypot(_localHand.x, _localHand.y) - STEERING_WHEEL_RADIUS_M);
    const axialDist = Math.abs(_localHand.z);
    // Generous ergonomic grab zone around the 17.5 cm steering rim
    const inReach = radialDist <= 0.14 && axialDist <= 0.16;
    const grabbing =
      hand.mode === 'hand'
        ? hand.grabActive || hand.pinchActive
        : hand.grabActive;
    return {
      grabbing,
      localX: _localHand.x,
      localY: _localHand.y,
      inReach,
    };
  };

  return {
    carId,
    spec,
    root,
    rig,
    kit,
    cockpit,
    theme,
    budget,
    wheelGrabber,
    dashScreenMesh,
    setSeatedInside,
    update(opts) {
      // 1. Update physical wheel spin, front steer, brake glow, and live suspension
      // CarRig.update signature (car.ts:15): (speed, steer, dt, lights?, brake?, wetNight?, wheelComp?)
      rig.update(
        opts.speedMps,
        opts.steerAngleRad,
        opts.dtSec,
        true, // daytime running / headlights crisp
        opts.brake,
        0,
        opts.wheelCompression as readonly [number, number, number, number],
      );

      let leftInReach = false;
      let rightInReach = false;

      // 2. Grabbable steering wheel in the cockpit
      if (seatedInside && cockpit && cockpit.steeringWheel.parent) {
        const column = cockpit.steeringWheel.parent;
        column.updateMatrixWorld(true);
        _invCol.copy(column.matrixWorld).invert();

        const leftSample = sampleHandOnWheel(opts.input.left, _invCol);
        const rightSample = sampleHandOnWheel(opts.input.right, _invCol);
        leftInReach = leftSample.inReach;
        rightInReach = rightSample.inReach;

        const bothLost =
          !opts.input.left.active &&
          !opts.input.right.active &&
          (opts.input.left.trackingLostSec < 0.3 || opts.input.right.trackingLostSec < 0.3);

        if (opts.wheelControlEnabled) {
          stepSteeringWheelGrab(wheelGrabber, leftSample, rightSample, opts.dtSec, {
            trackingLost: bothLost,
            speedMps: opts.speedMps,
          });
        } else {
          wheelGrabber.leftGrabbing = false;
          wheelGrabber.rightGrabbing = false;
          wheelGrabber.angleRad = opts.steerAngleRad * 6.5;
          wheelGrabber.steerNorm = 0;
        }

        // Visual feedback ring on wheel rim
        if (grabRing && grabRingMat) {
          const grabbing = wheelGrabber.leftGrabbing || wheelGrabber.rightGrabbing;
          const hovering = opts.wheelControlEnabled && (leftInReach || rightInReach);
          grabRing.visible = grabbing || hovering;
          if (grabRing.visible) {
            grabRingMat.color.setHex(grabbing ? 0xff8c00 : 0x00daf3);
            grabRingMat.opacity = grabbing ? 0.55 : 0.32;
          }
        }

        // 3. Throttle cockpit canvas redraws per Section 5.2 (dials 20 Hz, infotainment 5 Hz)
        const dialDue = opts.nowMs - lastDialRedrawMs >= 50; // 20 Hz
        const dashDue = opts.nowMs - lastDashRedrawMs >= 200; // 5 Hz
        if (dialDue) {
          lastDialRedrawMs = opts.nowMs;
          cockpit.update({
            steer: opts.steerAngleRad,
            rpm: opts.rpm,
            speedMps: opts.speedMps,
            gear: opts.gear,
            throttle: opts.throttle,
            brake: opts.brake,
            info: dashDue ? opts.infoSnapshot : undefined,
          });
          if (dashDue) {
            lastDashRedrawMs = opts.nowMs;
          }
        }

        // Apply live grabbed wheel rotation cleanly when hands hold the wheel
        if (opts.wheelControlEnabled && (wheelGrabber.leftGrabbing || wheelGrabber.rightGrabbing)) {
          cockpit.steeringWheel.rotation.z = -Math.max(
            -MAX_WHEEL_ANGLE_RAD,
            Math.min(MAX_WHEEL_ANGLE_RAD, wheelGrabber.angleRad),
          );
        }
      }

      const grabbingHand: XrHandSide | 'both' | null =
        wheelGrabber.leftGrabbing && wheelGrabber.rightGrabbing
          ? 'both'
          : wheelGrabber.leftGrabbing
            ? 'left'
            : wheelGrabber.rightGrabbing
              ? 'right'
              : null;

      return { grabbingHand, leftInReach, rightInReach };
    },
    checkDashScreenTap(input) {
      if (!seatedInside || !dashScreenMesh || !cockpit?.group.visible) {
        prevDashTouch = false;
        return false;
      }
      dashScreenMesh.updateMatrixWorld(true);
      _invDash.copy(dashScreenMesh.matrixWorld).invert();
      const [scrW, scrH] = theme.screenAspect;

      let touchingNow = false;
      for (const hand of [input.left, input.right]) {
        if (!hand.active) continue;
        // Direct fingertip touch on center dash screen
        if (hand.hasTipPose) {
          _dashLocalTip.copy(hand.indexTipPosition).applyMatrix4(_invDash);
          if (
            Math.abs(_dashLocalTip.x) <= scrW * 0.55 &&
            Math.abs(_dashLocalTip.y) <= scrH * 0.55 &&
            _dashLocalTip.z <= 0.035 &&
            _dashLocalTip.z >= -0.06
          ) {
            touchingNow = true;
          }
        }
        // Or pointing ray + pinch directly at dash screen
        if (hand.pinchJustPressed) {
          _dashLocalOrigin.copy(hand.aimOrigin).applyMatrix4(_invDash);
          _dashLocalDir
            .copy(hand.aimDirection)
            .transformDirection(_invDash)
            .normalize();
          if (Math.abs(_dashLocalDir.z) > 1e-4) {
            const t = -_dashLocalOrigin.z / _dashLocalDir.z;
            if (t > 0.05 && t < 1.2) {
              const hx = _dashLocalOrigin.x + _dashLocalDir.x * t;
              const hy = _dashLocalOrigin.y + _dashLocalDir.y * t;
              if (Math.abs(hx) <= scrW * 0.52 && Math.abs(hy) <= scrH * 0.52) {
                return true;
              }
            }
          }
        }
      }

      const fired = touchingNow && !prevDashTouch;
      prevDashTouch = touchingNow;
      return fired;
    },
    dispose() {
      grabRing?.geometry.dispose();
      grabRingMat?.dispose();
    },
  };
}

void _wheelScale;
void _wheelQuat;

import { Euler, Group, MathUtils, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { Camera } from 'three/webgpu';

export type XrRigMode = 'seated' | 'standing' | 'tabletop';

export interface RecenterInput {
  /** Current local head position inside the rig (e.g. camera.position in XR). */
  headLocalPosition: { x: number; y: number; z: number };
  /** Current local head orientation quaternion inside the rig. */
  headLocalQuaternion: { x: number; y: number; z: number; w: number };
  /** Target eye position inside the seat / room frame (metres). */
  seatEyePosition: { x: number; y: number; z: number };
  /** Target forward yaw (radians around +Y; 0 = -Z in WebXR, Math.PI = +Z in car frame). */
  seatForwardYawRad: number;
  /** Optional vertical comfort offset (metres, e.g. from comfort settings). */
  heightOffsetM?: number;
}

export interface RecenterOutput {
  position: { x: number; y: number; z: number };
  /** Pure yaw rotation around +Y (never pitch or roll tilt!). */
  yawRad: number;
}

const _qHead = new Quaternion();
const _fwd = new Vector3();
const _vLocal = new Vector3();
const _qYaw = new Quaternion();
const _eulerSeat = new Euler(0, 0, 0, 'YXZ');
const _qSeat = new Quaternion();
const _qTarget = new Quaternion();
const _qFinal = new Quaternion();
const _posTmp = new Vector3();
const _yAxis = new Vector3(0, 1, 0);

/**
 * Extracts pure horizontal heading (yaw around +Y) of a quaternion whose forward is -Z.
 * Immune to pitch/roll tilt unless looking straight up/down, in which case falls back to up/right projection.
 */
export function extractHeadYawRad(q: { x: number; y: number; z: number; w: number }): number {
  _qHead.set(q.x, q.y, q.z, q.w).normalize();
  // WebXR camera looks down local -Z
  _fwd.set(0, 0, -1).applyQuaternion(_qHead);
  const horizLen = Math.hypot(_fwd.x, _fwd.z);
  if (horizLen < 1e-4) {
    // Looking straight up/down: project local +X right vector onto XZ plane
    _fwd.set(1, 0, 0).applyQuaternion(_qHead);
    // Forward (-Z) is 90 deg CCW from +X in right-handed +Y up: (-right.z, right.x) -> forward = (right.z, -right.x)
    const fx = _fwd.z;
    const fz = -_fwd.x;
    return Math.atan2(-fx, -fz);
  }
  return Math.atan2(-_fwd.x, -_fwd.z);
}

/**
 * Normalizes an angle to [-PI, +PI].
 */
export function wrapAngleRad(angle: number): number {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/**
 * Pure recenter math: computes the rig offset (position + yaw ONLY, never pitch or roll)
 * that places the player's real tracked head cleanly at `seatEyePosition` facing `seatForwardYawRad`.
 *
 * Verification invariant:
 *   rotateY(yawRad) * headLocalPosition + position === seatEyePosition + (0, heightOffsetM, 0)
 *   yawRad + headYaw === seatForwardYawRad  (mod 2*PI)
 */
export function computeRecenterTransform(input: RecenterInput): RecenterOutput {
  const headYaw = extractHeadYawRad(input.headLocalQuaternion);
  const yawRad = wrapAngleRad(input.seatForwardYawRad - headYaw);

  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  // Three.js rotation around +Y: x' = x*cos + z*sin, z' = -x*sin + z*cos
  const rx = input.headLocalPosition.x * cosY + input.headLocalPosition.z * sinY;
  const ry = input.headLocalPosition.y;
  const rz = -input.headLocalPosition.x * sinY + input.headLocalPosition.z * cosY;

  const heightOff = input.heightOffsetM ?? 0;

  return {
    position: {
      x: input.seatEyePosition.x - rx,
      y: input.seatEyePosition.y + heightOff - ry,
      z: input.seatEyePosition.z - rz,
    },
    yawRad,
  };
}

export interface SeatFollowOptions {
  /** World-space position of the vehicle/seat anchor (e.g. car origin). */
  anchorPosition: Vector3;
  /** Vehicle world-space yaw (radians, 0 = +Z in Apex car frame). */
  anchorYawRad: number;
  /** Vehicle pitch (radians). Softened when horizonHold is true. */
  anchorPitchRad?: number;
  /** Vehicle roll (radians). Softened when horizonHold is true. */
  anchorRollRad?: number;
  /** If true (default), softens pitch & roll toward the real horizon for VR comfort. */
  horizonHold?: boolean;
  /** How much pitch/roll to pass through when horizonHold is true (default 0.2). */
  horizonHoldTiltFactor?: number;
  /** Delta seconds for smooth tilt filtering. */
  dtSec?: number;
}

export interface XrRig {
  /** Root anchor positioned at the world/vehicle pose (follows car or stands in lobby). */
  readonly root: Group;
  /** Offset group inside `root` holding recenter position + pure yaw (never tilted!). */
  readonly offset: Group;
  readonly mode: XrRigMode;
  setMode: (mode: XrRigMode) => void;
  /** Attach a camera or controller group into the recentered player space. */
  attach: (obj: Camera | Group) => void;
  /** Recenter the player's tracked head to the named seat eye point (position + yaw only). */
  recenter: (
    camera: Camera,
    seatEyePosition: { x: number; y: number; z: number },
    seatForwardYawRad: number,
    heightOffsetM?: number,
  ) => RecenterOutput;
  /** Reset recenter offset to a clean default pose (useful before first XR pose). */
  setDefaultPose: (
    seatEyePosition: { x: number; y: number; z: number },
    seatForwardYawRad: number,
    standingEyeHeightM?: number,
  ) => void;
  /** Apply discrete comfort snap turn around +Y in lobby/standing modes. */
  snapTurn: (deltaRad: number) => void;
  /** Follow a moving vehicle seat with full position/yaw and optional horizon hold. */
  followSeat: (options: SeatFollowOptions) => void;
  /** Place rig cleanly in a stationary room (lobby / tabletop). */
  setRoomPose: (x: number, y: number, z: number, yawRad?: number) => void;
  /** Current local head position inside the vehicle/root frame (for cabin head-clip check). */
  getHeadInRootFrame: (camera: Camera, out?: Vector3) => Vector3;
}

export function createXrRig(initialMode: XrRigMode = 'seated'): XrRig {
  const root = new Group();
  root.name = 'PlajahXrRigRoot';

  const offset = new Group();
  offset.name = 'PlajahXrRigOffset';
  root.add(offset);

  let mode: XrRigMode = initialMode;
  let smoothedPitch = 0;
  let smoothedRoll = 0;
  const invRoot = new Matrix4();

  const rig: XrRig = {
    root,
    offset,
    get mode() {
      return mode;
    },
    setMode(next) {
      mode = next;
    },
    attach(obj) {
      offset.add(obj);
    },
    setDefaultPose(seatEyePosition, seatForwardYawRad, standingEyeHeightM = 1.6) {
      offset.position.set(
        seatEyePosition.x,
        seatEyePosition.y - standingEyeHeightM,
        seatEyePosition.z,
      );
      offset.rotation.set(0, seatForwardYawRad, 0);
    },
    recenter(camera, seatEyePosition, seatForwardYawRad, heightOffsetM = 0) {
      const result = computeRecenterTransform({
        headLocalPosition: camera.position,
        headLocalQuaternion: camera.quaternion,
        seatEyePosition,
        seatForwardYawRad,
        heightOffsetM,
      });
      offset.position.set(result.position.x, result.position.y, result.position.z);
      offset.rotation.set(0, result.yawRad, 0);
      return result;
    },
    snapTurn(deltaRad) {
      if (!Number.isFinite(deltaRad) || deltaRad === 0) return;
      offset.rotation.y = wrapAngleRad(offset.rotation.y + deltaRad);
    },
    followSeat(opts) {
      const dt = Math.min(0.1, Math.max(0, opts.dtSec ?? 0.016));
      const hold = opts.horizonHold ?? true;
      const factor = hold ? (opts.horizonHoldTiltFactor ?? 0.18) : 1.0;
      const targetPitch = (opts.anchorPitchRad ?? 0) * factor;
      const targetRoll = (opts.anchorRollRad ?? 0) * factor;
      const alpha = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;
      smoothedPitch = MathUtils.lerp(smoothedPitch, targetPitch, alpha);
      smoothedRoll = MathUtils.lerp(smoothedRoll, targetRoll, alpha);

      root.position.copy(opts.anchorPosition);
      _eulerSeat.set(smoothedPitch, opts.anchorYawRad, smoothedRoll, 'YXZ');
      _qSeat.setFromEuler(_eulerSeat);
      root.quaternion.copy(_qSeat);
    },
    setRoomPose(x, y, z, yawRad = 0) {
      smoothedPitch = 0;
      smoothedRoll = 0;
      root.position.set(x, y, z);
      _qYaw.setFromAxisAngle(_yAxis, yawRad);
      root.quaternion.copy(_qYaw);
    },
    getHeadInRootFrame(camera, out = new Vector3()) {
      root.updateMatrixWorld(true);
      camera.getWorldPosition(_posTmp);
      invRoot.copy(root.matrixWorld).invert();
      return out.copy(_posTmp).applyMatrix4(invRoot);
    },
  };

  void _vLocal;
  void _qTarget;
  void _qFinal;

  return rig;
}

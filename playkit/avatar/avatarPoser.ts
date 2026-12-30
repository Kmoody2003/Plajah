/**
 * avatarPoser.ts — procedural poses for any body on the Plajah body contract skeleton (T-pose rest, facing +Z, left +X).
 *
 * Every frame: begin() puts the bones back to rest, then turns and IK are written in the avatar's own frame (root
 * space), so they mean the same thing on every body regardless of how the source rig oriented its bone axes.
 *   walk()  — idle / walk / run / airborne, phase-driven like the old capsule walker
 *   sit()   — a seated driver: pelvis on the seat, hands on the wheel, feet on the pedals (two-bone IK)
 */
import * as THREE from 'three';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion();
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3();

export type GaitStyleId = 'natural' | 'confident_stride' | 'athletic' | 'casual_relaxed' | 'guarded_cautious';
export interface WalkState {
  phase: number;
  amp: number;
  run: boolean;
  air: number;
  speed: number;
  t: number;
  /** Optional body sex slider (`0 = feminine .. 1 = masculine`) for subtle anatomical pelvic & foot-track calibration. */
  sex?: number;
  /** Optional personality-driven movement style derived from character story/traits. */
  gaitStyle?: GaitStyleId;
}
export interface IdleOptions {
  /** Overall expressiveness / breathing & sway scale (default 1.0). */
  energy?: number;
  /** Respiration frequency in rad/s (default 1.45 ≈ 14 breaths/min). */
  breathRate?: number;
  /** Relaxed natural finger curl intensity (0..1, default 0.30). */
  handCurl?: number;
  /** Subtle hip weight-shift amplitude multiplier (default 1.0). */
  weightShift?: number;
  /** Character poise / confidence (`-1` guarded/slouched .. `0` natural .. `+1` tall poised sternum). */
  poise?: number;
  /** Social openness (`-1` closed/guarded shoulders .. `+1` open welcoming chest/arms). */
  openness?: number;
}
export interface SpeechGestureState {
  /** Monotonic animation clock in seconds. */
  t: number;
  /** Live acoustic speech envelope (0..1) driving prosodic beat peaks. */
  level: number;
  /** Conversational engagement envelope (0..1, smoothly stays warm across phrase pauses). */
  talk: number;
  /** Which hand(s) perform open-palm conversational beat gestures ('left' when right holds mic, 'right', or 'both'). */
  side?: 'left' | 'right' | 'both';
  /** Overall gesture amplitude multiplier (default 1.0). */
  intensity?: number;
}
export type EmotionalGestureStyle =
  | 'calm_poised'
  | 'open_expansive'
  | 'emphatic_drive'
  | 'guarded_inward'
  | 'playful_rhythmic'
  | 'sharp_command';

export interface EmotionalBodyDirective {
  gestureStyle: EmotionalGestureStyle;
  valence: number;
  arousal: number;
  dominance: number;
  shoulderTension: number;
  leanForwardRad: number;
  gestureIntensity: number;
  breathDepth: number;
  preBreathAmount?: number;
}
export interface SeatTargets {
  /** where the pelvis sits, and the wrist / ankle targets, all in the avatar's parent frame (e.g. the car's driver group) */
  pelvis: THREE.Vector3; handL: THREE.Vector3; handR: THREE.Vector3; footL: THREE.Vector3; footR: THREE.Vector3;
  /** seat-back recline, radians */
  recline?: number;
  /** where each hand closes (a point on the wheel rim): the hand is aimed into it from the wrist */
  gripL?: THREE.Vector3; gripR?: THREE.Vector3;
}

export interface BodyPostureClearance {
  /** Extra outward shoulder abduction (radians) so arms clear full hips, lats, chest, and thighs. */
  armAbduct: number;
  /** Subtle outward hip abduction (radians) so fuller thighs never clip each other in idle/walk. */
  legStance: number;
  /** Natural forward arm hang bias (radians) so hands clear wide glutes/hips cleanly. */
  armForward: number;
}

/**
 * Derive anatomical posture clearance directly from macro body sliders + body sculpt morphs.
 * Ensures every body type — Petite, Slender, Hourglass, Pear, Athletic, Bodybuilder, Plus-Size, and
 * Heavyweight — stands, breathes, walks, and runs with zero arm-into-hip or thigh-into-thigh clipping!
 */
export function computeBodyPosture(
  sliders?: Record<string, number> | null,
  sculpt?: Record<string, number> | null,
): BodyPostureClearance {
  const mass = sliders?.mass ?? 0.5;
  const muscle = sliders?.muscle ?? 0.5;
  const hips = Math.max(0, sculpt?.hips ?? 0);
  const thighs = Math.max(0, sculpt?.thighs ?? 0);
  const upperArms = Math.max(0, sculpt?.upperArms ?? 0);
  const chest = Math.max(0, sculpt?.chest ?? 0);
  const belly = Math.max(0, sculpt?.belly ?? 0);
  const shoulders = sculpt?.shoulders ?? 0;

  // Heavy mass, muscular lats/arms, or wide hips relative to shoulders demand smooth outward arm clearance
  const hipVsShoulder = Math.max(0, hips - Math.max(0, shoulders) * 0.45);
  const torsoFullness = Math.max(0, mass - 0.45) * 0.22 + Math.max(0, muscle - 0.60) * 0.14 + upperArms * 0.075 + chest * 0.04 + belly * 0.045;
  const armAbduct = Math.max(0, Math.min(0.24, torsoFullness + hipVsShoulder * 0.12));
  const legStance = Math.max(0, Math.min(0.065, Math.max(0, mass - 0.52) * 0.06 + thighs * 0.032 + hips * 0.015));
  const armForward = Math.max(0, Math.min(0.09, hipVsShoulder * 0.06 + Math.max(0, mass - 0.55) * 0.05));
  return { armAbduct, legStance, armForward };
}

/**
 * Adapt a car/cockpit `SeatTargets` layout automatically to any of the 21 body archetypes
 * (Petite, Slender, Hourglass, Athletic, Bodybuilder, Plus-Size, Heavyweight, etc.):
 *   • Slides seat rail forward/up for petite builds so hands & feet reach wheel & pedals cleanly
 *   • Drops & slides seat rail back for tall builds so head clears the cabin roof
 *   • Widens pedal stance & slightly raises seat cushion for fuller thighs/glutes
 */
export function fitSeatTargets(
  base: SeatTargets,
  sliders?: Record<string, number> | null,
  sculpt?: Record<string, number> | null,
): SeatTargets {
  const height = sliders?.height ?? 0.5;
  const mass = sliders?.mass ?? 0.5;
  const thighs = Math.max(0, sculpt?.thighs ?? 0);
  const glutes = Math.max(0, sculpt?.glutes ?? 0);
  const hips = Math.max(0, sculpt?.hips ?? 0);

  const dh = height - 0.5; // -0.5 (petite) .. +0.5 (tall)
  const seatBack = dh * 0.085;
  const seatDrop = dh * 0.045;
  const cushionLift = Math.max(0, mass - 0.5) * 0.022 + glutes * 0.015;
  const footSpread = Math.min(0.045, Math.max(0, mass - 0.52) * 0.032 + thighs * 0.022 + hips * 0.012);
  const extraRecline = Math.max(-0.04, Math.min(0.08, dh * 0.10));

  return {
    pelvis: new THREE.Vector3(base.pelvis.x, base.pelvis.y - seatDrop + cushionLift, base.pelvis.z - seatBack),
    handL: base.handL.clone(),
    handR: base.handR.clone(),
    footL: new THREE.Vector3(base.footL.x + footSpread, base.footL.y, base.footL.z),
    footR: new THREE.Vector3(base.footR.x - footSpread, base.footR.y, base.footR.z),
    recline: (base.recline ?? 0.22) + extraRecline,
    ...(base.gripL ? { gripL: base.gripL.clone() } : {}),
    ...(base.gripR ? { gripR: base.gripR.clone() } : {}),
  };
}

const UPPER_BODY_PREFIX = /^(spine|chest|upperChest|neck|head|leftShoulder|rightShoulder|leftUpperArm|rightUpperArm|leftLowerArm|rightLowerArm|leftHand|rightHand|leftThumb|rightThumb|leftIndex|rightIndex|leftMiddle|rightMiddle|leftRing|rightRing|leftLittle|rightLittle)/;

/**
 * Evaluate a C1-smooth periodic Catmull-Rom spline over normalized gait phase `u ∈ [0, 1)`.
 * Keyframes are sorted `[u, value]` pairs with `keys[0][0] === 0` and `keys[last][0] === 1` (`val[0] === val[last]`).
 */
function sampleCyclicCurve(uIn: number, keys: ReadonlyArray<readonly [number, number]>): number {
  const u = ((uIn % 1) + 1) % 1;
  const n = keys.length - 1; // periodic segment count
  let seg = 0;
  for (let i = 0; i < n; i++) {
    if (u >= keys[i][0] && u <= keys[i + 1][0]) { seg = i; break; }
  }
  const u0 = keys[seg][0], u1 = keys[seg + 1][0];
  const dt = Math.max(1e-5, u1 - u0);
  const t = (u - u0) / dt;
  const iPrev = (seg - 1 + n) % n;
  const iNext = (seg + 2) % n;
  const vPrev = keys[iPrev][1], v0 = keys[seg][1], v1 = keys[seg + 1][1], vNext = keys[iNext][1];
  // Periodic segment durations for non-uniform tangent continuity
  const dtPrev = seg === 0 ? (1 - keys[n - 1][0]) : (u0 - keys[iPrev][0]);
  const dtNext = seg + 1 === n ? keys[1][0] : (keys[seg + 2][0] - u1);
  const m0 = ((v1 - v0) / dt + (v0 - vPrev) / Math.max(1e-5, dtPrev)) * 0.5 * dt;
  const m1 = ((vNext - v1) / Math.max(1e-5, dtNext) + (v1 - v0) / dt) * 0.5 * dt;
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * m1;
}

// Clinical Perry/Winter adult gait kinematics (radians, u = 0 heel-strike -> 0.50 terminal stance -> 0.73 mid-swing -> 1.0 next strike)
const WALK_HIP: ReadonlyArray<readonly [number, number]> = [
  [0.00, 0.40], [0.12, 0.31], [0.30, 0.02], [0.50, -0.22], [0.62, -0.14], [0.76, 0.25], [0.90, 0.44], [1.00, 0.40],
];
const WALK_KNEE: ReadonlyArray<readonly [number, number]> = [
  [0.00, 0.08], [0.14, 0.27], [0.34, 0.07], [0.48, 0.16], [0.60, 0.62], [0.73, 1.05], [0.88, 0.34], [1.00, 0.08],
];
const WALK_ANKLE: ReadonlyArray<readonly [number, number]> = [
  [0.00, -0.09], [0.09, 0.09], [0.38, -0.16], [0.56, 0.26], [0.66, 0.12], [0.80, -0.08], [1.00, -0.09],
];
const WALK_TOES: ReadonlyArray<readonly [number, number]> = [
  [0.00, 0.00], [0.28, 0.00], [0.40, -0.16], [0.52, -0.38], [0.60, -0.44], [0.70, -0.04], [1.00, 0.00],
];
const WALK_ARM: ReadonlyArray<readonly [number, number]> = [
  // Opposite to same-side leg: u=0 (same-side heel strike) -> arm back (-0.23); u=0.50 -> arm forward (+0.34)
  [0.00, -0.23], [0.14, -0.18], [0.32, 0.06], [0.50, 0.34], [0.66, 0.24], [0.84, -0.06], [1.00, -0.23],
];

// Athletic human running kinematics (35% stance + double-float flight phase + high knee drive & compact elbow pump)
const RUN_HIP: ReadonlyArray<readonly [number, number]> = [
  [0.00, 0.50], [0.14, 0.32], [0.32, -0.26], [0.46, -0.32], [0.66, 0.18], [0.84, 0.72], [0.94, 0.62], [1.00, 0.50],
];
const RUN_KNEE: ReadonlyArray<readonly [number, number]> = [
  [0.00, 0.24], [0.14, 0.64], [0.32, 0.24], [0.46, 0.72], [0.66, 1.68], [0.84, 0.70], [1.00, 0.24],
];
const RUN_ANKLE: ReadonlyArray<readonly [number, number]> = [
  [0.00, -0.06], [0.14, -0.24], [0.36, 0.36], [0.52, 0.18], [0.78, -0.14], [1.00, -0.06],
];
const RUN_TOES: ReadonlyArray<readonly [number, number]> = [
  [0.00, 0.00], [0.22, -0.10], [0.36, -0.52], [0.50, -0.06], [1.00, 0.00],
];
const RUN_ARM: ReadonlyArray<readonly [number, number]> = [
  [0.00, -0.46], [0.16, -0.34], [0.34, 0.14], [0.50, 0.58], [0.68, 0.40], [0.84, -0.12], [1.00, -0.46],
];

export class ContractPoser {
  readonly bones = new Map<string, THREE.Bone>();
  private rest = new Map<THREE.Bone, THREE.Quaternion>();
  private blendFrom = new Map<THREE.Bone, THREE.Quaternion>();
  private blendRemain = 0;
  private blendDur = 0.18;
  private restFootY = 0;
  /** Body-type clearance (updated automatically by `setBodyPosture` for zero arm/thigh clipping). */
  posture: BodyPostureClearance = { armAbduct: 0, legStance: 0, armForward: 0 };

  constructor(readonly root: THREE.Object3D) {
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) { this.bones.set(o.name, o as THREE.Bone); this.rest.set(o as THREE.Bone, o.quaternion.clone()); }
    });
    this.recalibrateGround();
  }

  /** Capture current bone rotations as the source of a smooth quaternion cross-fade (`durationSec` s). */
  startTransition(durationSec = 0.18): void {
    this.blendFrom.clear();
    for (const b of this.bones.values()) this.blendFrom.set(b, b.quaternion.clone());
    this.blendDur = Math.max(0.02, durationSec);
    this.blendRemain = this.blendDur;
  }

  /** Advance active pose cross-fade (`slerp` every bone from snapshot into the freshly posed target). */
  applyTransition(dt: number): boolean {
    if (this.blendRemain <= 0 || this.blendFrom.size === 0) return false;
    this.blendRemain = Math.max(0, this.blendRemain - Math.max(0, dt));
    const u = 1 - this.blendRemain / this.blendDur;
    const s = u * u * (3 - 2 * u);
    for (const [b, fromQ] of this.blendFrom) {
      _qb.copy(b.quaternion);
      b.quaternion.copy(fromQ).slerp(_qb, s);
    }
    this.root.updateMatrixWorld(true);
    if (this.blendRemain <= 0) this.blendFrom.clear();
    return true;
  }

  /** Measure resting foot elevation in root space (call after `fitSkeleton` when body height changes). */
  recalibrateGround(): number {
    this.root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const name of ['leftFoot', 'rightFoot', 'leftToes', 'rightToes']) {
      if (this.has(name)) minY = Math.min(minY, this.pos(name, _v).y);
    }
    this.restFootY = Number.isFinite(minY) ? minY : 0;
    return this.restFootY;
  }

  /**
   * Compute root vertical compensation (`deltaY`) keeping the lowest stance foot planted cleanly on
   * `y = 0` across all body heights, breathing sway, and stride cycles (eliminates floating/sinking feet).
   */
  groundOffsetY(): number {
    this.root.updateMatrixWorld(true);
    let minY = Infinity;
    for (const name of ['leftFoot', 'rightFoot', 'leftToes', 'rightToes']) {
      if (this.has(name)) minY = Math.min(minY, this.pos(name, _v).y);
    }
    if (!Number.isFinite(minY)) return 0;
    return Math.max(-0.08, Math.min(0.14, this.restFootY - minY));
  }

  /** Adapt resting arm abduction and thigh stance clearance to this character's body shape & sculpts. */
  setBodyPosture(sliders?: Record<string, number> | null, sculpt?: Record<string, number> | null): BodyPostureClearance {
    this.posture = computeBodyPosture(sliders, sculpt);
    return this.posture;
  }

  has(name: string): boolean { return this.bones.has(name); }

  begin(): void {
    for (const [b, q] of this.rest) b.quaternion.copy(q);
    this.root.updateMatrixWorld(true);
  }

  /** Reset a single bone back to its bind rest quaternion (used before re-curling fingers after IK overrides). */
  resetBone(name: string): void {
    const b = this.bones.get(name);
    const q = b ? this.rest.get(b) : undefined;
    if (b && q) {
      b.quaternion.copy(q);
      b.updateMatrixWorld(true);
    }
  }

  /** world rotation of an object expressed in root space */
  private rootQuat(o: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
    o.matrixWorld.decompose(_v, out, _s);
    this.root.matrixWorld.decompose(_v, _qr, _s);
    return out.premultiply(_qr.invert());
  }

  /** position of a bone's head in root space */
  pos(name: string, out = new THREE.Vector3()): THREE.Vector3 {
    const b = this.bones.get(name);
    if (!b) return out.set(0, 0, 0);
    b.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(b.matrixWorld);
    return this.root.worldToLocal(out);
  }

  /** rotate a bone by `angle` about an axis given in root space (children follow) */
  turn(name: string, axis: THREE.Vector3, angle: number): void {
    const b = this.bones.get(name);
    if (!b || !angle) return;
    _q.setFromAxisAngle(axis, angle);
    this.rotateRoot(b, _q);
  }

  private rotateRoot(b: THREE.Bone, q: THREE.Quaternion): void {
    b.updateWorldMatrix(true, false);
    this.rootQuat(b, _qb).premultiply(q);
    if (b.parent) this.rootQuat(b.parent, _qp); else _qp.identity();
    b.quaternion.copy(_qp.invert().multiply(_qb));
    b.updateMatrixWorld(true);
  }

  /** turn `name` so the head of `child` points at `target` (root space) */
  aim(name: string, child: string, target: THREE.Vector3): void {
    const b = this.bones.get(name);
    if (!b || !this.bones.has(child)) return;
    this.pos(name, _a);
    this.pos(child, _b);
    const from = _b.sub(_a).normalize(), to = target.clone().sub(_a).normalize();
    if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
    const dot = from.dot(to);
    if (dot < -0.999) {
      // Nearly antiparallel: pick a stable orthogonal axis instead of an arbitrary 180° flip
      const axis = Math.abs(from.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
      axis.cross(from).normalize();
      this.rotateRoot(b, _q.setFromAxisAngle(axis, Math.PI));
      return;
    }
    this.rotateRoot(b, _q.setFromUnitVectors(from, to));
  }

  /**
   * Naturally protract and elevate the clavicle (`leftShoulder`/`rightShoulder`) toward an arm IK
   * target so raising arms forward/up (instruments, conducting, drums) rotates the jacket shoulder
   * smoothly instead of crushing or tearing the deltoid seam.
   */
  engageClavicle(side: 'left' | 'right', target: THREE.Vector3): void {
    const shName = `${side}Shoulder`;
    const uaName = `${side}UpperArm`;
    if (!this.has(shName) || !this.has(uaName)) return;
    const ua = this.pos(uaName, _a);
    const dx = target.x - ua.x;
    const dy = target.y - ua.y;
    const dz = target.z - ua.z;
    const sgn = side === 'left' ? 1 : -1;
    // Slight forward roll when hand reaches in front (+Z) and across centerline
    const protract = Math.max(-0.08, Math.min(0.22, dz * 0.36 + Math.max(0, -dx * sgn) * 0.25));
    // Slight shrug elevation when hand reaches near or above shoulder height
    const elevate = Math.max(-0.06, Math.min(0.18, (dy + 0.12) * 0.30));
    if (Math.abs(protract) > 1e-3) this.turn(shName, Y, sgn * protract);
    if (Math.abs(elevate) > 1e-3) this.turn(shName, Z, sgn * elevate);
  }

  /** two-bone IK: upper → lower → end reaches `target` (root space), elbow / knee bending toward `pole` */
  ik(upper: string, lower: string, end: string, target: THREE.Vector3, pole: THREE.Vector3): void {
    if (!this.has(upper) || !this.has(lower) || !this.has(end)) return;
    const s = this.pos(upper), m = this.pos(lower), e = this.pos(end);
    const l1 = s.distanceTo(m), l2 = m.distanceTo(e);
    const d = target.clone().sub(s);
    const minLen = Math.abs(l1 - l2) + 0.015;
    const maxLen = Math.max(minLen + 0.005, l1 + l2 - 0.004);
    const len = Math.max(minLen, Math.min(maxLen, d.length()));
    const dir = d.lengthSq() > 1e-8 ? d.normalize() : new THREE.Vector3(0, -1, 0);
    // elbow/knee: along the reach by the law of cosines, offset toward the pole
    const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const side = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir)));
    if (side.lengthSq() < 1e-4) {
      // Pole is nearly collinear with target direction: fall back to stable orthogonal axis (never collapse/flip)
      const fallback = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(0, 0, -1);
      side.copy(fallback).sub(dir.clone().multiplyScalar(fallback.dot(dir)));
    }
    side.normalize();
    const joint = s.clone().addScaledVector(dir, a).addScaledVector(side, h);
    this.aim(upper, lower, joint);
    this.aim(lower, end, s.clone().addScaledVector(dir, len));
  }

  /** arms hanging relaxed from the T-pose (automatically respects body-type clearance!) */
  relaxArms(drop = 1.22, elbow = 0.18): void {
    const clearDrop = Math.max(0.88, drop - this.posture.armAbduct);
    this.turn('leftUpperArm', Z, -clearDrop);
    this.turn('rightUpperArm', Z, clearDrop);
    if (this.posture.armForward > 0.002) {
      this.turn('leftUpperArm', X, -this.posture.armForward);
      this.turn('rightUpperArm', X, -this.posture.armForward);
    }
    this.turn('leftLowerArm', X, -elbow);
    this.turn('rightLowerArm', X, -elbow);
  }

  /**
   * Anatomical cascading finger relaxation (index least curled → pinky most curled + subtle thumb opposition).
   * Eliminates stiff flat mannequin hands across idle, walk, run, and jump poses.
   */
  relaxHands(curl = 0.30): void {
    if (curl <= 1e-4) return;
    const fingerCascade: ReadonlyArray<[string, number]> = [
      ['Index', 0.62],
      ['Middle', 0.86],
      ['Ring', 1.08],
      ['Little', 1.28],
    ];
    const segScale: ReadonlyArray<[string, number]> = [
      ['Proximal', 0.78],
      ['Intermediate', 1.0],
      ['Distal', 0.72],
    ];
    const axis = new THREE.Vector3();
    for (const side of ['left', 'right'] as const) {
      const hand = this.bones.get(`${side}Hand`);
      if (!hand) continue;
      hand.updateWorldMatrix(true, false);
      axis.copy(Z).applyQuaternion(this.rootQuat(hand, _q)).normalize();
      const sgn = side === 'left' ? -1 : 1;
      for (const [finger, fMul] of fingerCascade) {
        for (const [seg, sMul] of segScale) {
          this.turn(`${side}${finger}${seg}`, axis, sgn * curl * fMul * sMul);
        }
      }
      this.turn(`${side}ThumbMetacarpal`, axis, sgn * curl * 0.32);
      this.turn(`${side}ThumbProximal`, axis, sgn * curl * 0.44);
      this.turn(`${side}ThumbDistal`, axis, sgn * curl * 0.28);
    }
  }

  /**
   * MetaHuman living breathing idle: multi-phase thoracic + clavicle respiration, natural contra-posto
   * hip weight shift with opposing S-curve spinal balance, subtle soft knee micro-bend, relaxed shoulder
   * hang with cascading anatomical finger curl, and gentle head/neck poise stabilization.
   */
  idle(t: number, opts: IdleOptions = {}): void {
    this.begin();
    const energy = opts.energy ?? 1.0;
    const rate = opts.breathRate ?? 1.45;
    const shiftMul = opts.weightShift ?? 1.0;
    const handCurl = opts.handCurl ?? 0.30;
    const poise = Math.max(-1, Math.min(1, opts.poise ?? 0));
    const openness = Math.max(-1, Math.min(1, opts.openness ?? 0));

    // Multi-harmonic natural respiration (smooth inhale, softer prolonged exhale)
    const bRaw = Math.sin(t * rate) + 0.18 * Math.sin(t * rate * 2 - 0.6);
    const breath = bRaw * 0.015 * energy;

    // Non-periodic contra-posto pelvic weight shift (irrational frequency mix avoids robotic loops)
    const sway = (Math.sin(t * 0.37) * 0.022 + Math.sin(t * 0.173 + 1.1) * 0.010 + Math.cos(t * 0.089) * 0.005) * energy * shiftMul;
    const yaw = (Math.sin(t * 0.29 + 0.7) * 0.022 + Math.sin(t * 0.131 + 2.1) * 0.009) * energy * shiftMul;
    this.turn('hips', Z, sway);
    this.turn('hips', Y, yaw);
    // Opposing spinal S-curve keeps ribcage & shoulders poised level over shifting hips
    this.turn('spine', Z, -sway * 0.65);
    this.turn('chest', Z, -sway * 0.35);
    this.turn('spine', Y, -yaw * 0.45);
    this.turn('upperChest', Y, -yaw * 0.35);

    // Ribcage expansion + personality poise (confident lifted sternum vs guarded soft curl) + subtle clavicle inhale lift
    this.turn('spine', X, 0.015 - poise * 0.024 + breath * 0.72);
    this.turn('chest', X, -poise * 0.026 - openness * 0.018 - breath * 0.45);
    this.turn('upperChest', X, -breath * 0.35);
    const clavLift = Math.max(-0.015, breath * 0.95);
    const shRoll = -openness * 0.042; // negative openness rolls shoulders softly inward; positive opens chest
    this.turn('leftShoulder', Z, clavLift - sway * 0.18);
    this.turn('rightShoulder', Z, -clavLift - sway * 0.18);
    if (Math.abs(shRoll) > 1e-4) {
      this.turn('leftShoulder', Y, -shRoll);
      this.turn('rightShoulder', Y, shRoll);
    }

    // Grounded legs: subtle weight-bearing knee softness, body-aware thigh clearance & ankle counter-balance
    const weightL = Math.max(0, sway * 1.4);
    const weightR = Math.max(0, -sway * 1.4);
    const stance = this.posture.legStance;
    this.turn('leftUpperLeg', Z, -sway * 0.65 + stance);
    this.turn('rightUpperLeg', Z, -sway * 0.65 - stance);
    this.turn('leftUpperLeg', X, -0.025 - weightR * 0.9);
    this.turn('leftLowerLeg', X, 0.048 + weightR * 1.65);
    this.turn('leftFoot', Z, -stance);
    this.turn('leftFoot', X, -0.024 - weightR * 0.75);
    this.turn('rightUpperLeg', X, -0.025 - weightL * 0.9);
    this.turn('rightLowerLeg', X, 0.048 + weightL * 1.65);
    this.turn('rightFoot', Z, stance);
    this.turn('rightFoot', X, -0.024 - weightL * 0.75);

    // Natural relaxed arms hanging comfortably by the hips (1.38 rad matches natural standing posture while clearing fuller builds)
    const armBreath = breath * 0.45;
    const armHang = Math.max(0.96, 1.38 - this.posture.armAbduct - armBreath);
    this.turn('leftUpperArm', Z, -armHang);
    this.turn('rightUpperArm', Z, armHang);
    this.turn('leftUpperArm', X, 0.035 - this.posture.armForward + Math.sin(t * 0.42 + 0.5) * 0.014 * energy);
    this.turn('rightUpperArm', X, 0.035 - this.posture.armForward - Math.sin(t * 0.42 + 0.5) * 0.014 * energy);
    this.turn('leftUpperArm', Y, -0.06);
    this.turn('rightUpperArm', Y, 0.06);
    this.turn('leftLowerArm', X, -(0.18 + Math.max(0, breath * 0.7)));
    this.turn('rightLowerArm', X, -(0.18 + Math.max(0, breath * 0.7)));
    this.turn('leftHand', Z, 0.08);
    this.turn('rightHand', Z, -0.08);
    this.relaxHands(handCurl);

    // Subtle neck & head poise micro-drift so the head feels alive even before FaceDriver adds gaze
    const headYaw = Math.sin(t * 0.37 + 1.4) * 0.032 * energy;
    const headPitch = -breath * 0.55 + Math.sin(t * 0.53) * 0.014 * energy;
    const headRoll = Math.sin(t * 0.29 + 2.2) * 0.018 * energy;
    this.turn('neck', Y, headYaw * 0.45);
    this.turn('head', Y, headYaw * 0.55);
    this.turn('neck', X, headPitch * 0.45);
    this.turn('head', X, headPitch * 0.55);
    this.turn('head', Z, headRoll);
  }

  /**
   * Clinical biomechanical human locomotion (`walk` / `run` / `jump`):
   *   • True asymmetric Perry/Winter hip, double-peak knee (loading absorption + mid-swing clearance),
   *     ankle rocker (heel-strike → foot-flat → tibial roll → push-off), and toe-break curves
   *   • Correct-sign right-hand-rule pelvic yaw (forward hip leads forward foot) + stance pelvic list
   *     + opposing thoracic counter-rotation & gaze-stabilized head/neck
   *   • Natural pendulum arm swing (1.34 rad relaxed hang in walk; compact 76° athletic pump in run)
   */
  walk(w: WalkState): void {
    this.begin();
    const back = w.speed < -0.05;
    const moveBlend = Math.min(1, Math.abs(w.speed) / 1.4);
    const ground = 1 - w.air;
    const sex = Math.max(0, Math.min(1, w.sex ?? 0.5));
    const femFactor = Math.max(0, 1 - sex * 1.35);
    const style = w.gaitStyle ?? 'natural';
    const styleArmMul = style === 'guarded_cautious' ? 0.66 : style === 'confident_stride' ? 1.12 : style === 'athletic' ? 1.16 : style === 'casual_relaxed' ? 0.88 : 1.0;
    const styleChestLift = style === 'confident_stride' ? -0.032 : style === 'guarded_cautious' ? 0.034 : style === 'athletic' ? 0.015 : 0;
    // Scale clinical gait curves smoothly by stride vigor (`w.amp` 0..1; 0.55..1.0 covers stroll -> brisk walk/run)
    const vigor = Math.min(1.15, Math.max(0, w.amp * (w.run ? 1.05 : 1.28))) * ground;
    // Left-leg normalized stride phase u ∈ [0, 1): aligned with Plajah phase convention (phase = π/2 → u = 0 left heel-strike, 3π/2 → u = 0.5 right heel-strike)
    const rawU = (((w.phase - Math.PI * 0.5) / (Math.PI * 2)) % 1 + 1) % 1;
    const uBase = back ? (1 - rawU) % 1 : rawU;
    const twoPiU = uBase * Math.PI * 2;
    const cL = Math.cos(twoPiU); // +1 at left heel strike, -1 at right heel strike
    const sL = Math.sin(twoPiU); // +1 at left mid-stance, -1 at right mid-stance
    const breath = Math.sin(w.t * (w.run ? 3.4 : 1.8)) * (w.run ? 0.020 : 0.011);

    // Pelvic yaw & figure-8 stance pelvic list (subtle anatomical calibration for feminine vs masculine gait)
    const hipYaw = -cL * (w.run ? 0.115 : 0.088 + femFactor * 0.016) * vigor;
    const hipList = sL * (w.run ? 0.055 : 0.052 + femFactor * 0.014) * vigor;
    // Gentle anterior pelvic tilt + double-frequency stride cushion dip
    const hipPitch = (w.run ? 0.095 : 0.030) * moveBlend + Math.cos(twoPiU * 2) * (w.run ? 0.025 : 0.012) * vigor;
    this.turn('hips', Y, hipYaw);
    this.turn('hips', Z, hipList);
    this.turn('hips', X, hipPitch);

    // Spine & thorax: natural athletic forward lean + personality poise + opposing counter-list & thoracic twist
    const lean = (w.run ? 0.155 : 0.038 + styleChestLift) * moveBlend;
    this.turn('spine', X, lean * 0.52 + breath);
    this.turn('chest', X, lean * 0.48 + styleChestLift * 0.55 - breath * 0.45);
    this.turn('spine', Z, -hipList * 0.58);
    this.turn('chest', Z, -hipList * 0.42);
    this.turn('spine', Y, -hipYaw * 0.65);
    this.turn('chest', Y, -hipYaw * (0.78 - femFactor * 0.08));
    this.turn('upperChest', Y, -hipYaw * 0.52);

    // Head & neck gaze stabilization keeps eyes smoothly level & forward despite hip/thorax counter-twist
    this.turn('neck', Y, hipYaw * 0.42);
    this.turn('head', Y, hipYaw * 0.36);
    this.turn('neck', X, -lean * 0.48);
    this.turn('head', X, -lean * 0.38 - Math.cos(twoPiU * 2) * 0.012 * vigor);
    this.turn('head', Z, -hipList * 0.18);

    // Relaxed anatomical shoulder drop (zero awkward A-pose flare!) with body-type clearance
    const armDrop = Math.max(0.94, (w.run ? 1.30 : 1.35) - this.posture.armAbduct);
    const hipCurve = w.run ? RUN_HIP : WALK_HIP;
    const kneeCurve = w.run ? RUN_KNEE : WALK_KNEE;
    const ankleCurve = w.run ? RUN_ANKLE : WALK_ANKLE;
    const toesCurve = w.run ? RUN_TOES : WALK_TOES;
    const armCurve = w.run ? RUN_ARM : WALK_ARM;

    for (const [side, k] of [['left', 1], ['right', -1]] as const) {
      const u = (uBase + (side === 'right' ? 0.5 : 0)) % 1;

      // Clinical hip flexion/extension + stance-list compensation & narrow natural human foot track
      const hipFlex = sampleCyclicCurve(u, hipCurve) * vigor + w.air * 0.52;
      const trackAdduct = (w.run ? 0.028 : 0.032 + femFactor * 0.014) * ground - this.posture.legStance * 0.85;
      this.turn(`${side}UpperLeg`, X, -hipFlex);
      this.turn(`${side}UpperLeg`, Z, -hipList * 0.85 - k * trackAdduct);

      // Clinical double-peak knee (5° strike -> 16° loading absorb -> 4° midstance -> 61° walk / 96° run swing clearance!)
      const kneeFlex = sampleCyclicCurve(u, kneeCurve) * vigor + w.air * 0.98;
      this.turn(`${side}LowerLeg`, X, Math.max(0.03, kneeFlex));

      // Clinical ankle rocker & toe-break roll
      const ankle = sampleCyclicCurve(u, ankleCurve) * vigor + w.air * 0.18;
      const toes = sampleCyclicCurve(u, toesCurve) * vigor;
      this.turn(`${side}Foot`, X, ankle);
      this.turn(`${side}Foot`, Z, k * trackAdduct * 0.85);
      if (this.has(`${side}Toes`)) this.turn(`${side}Toes`, X, toes);

      // Natural opposing arm pendulum + subtle clavicle glide + phase-lagged elbow & wrist secondary follow-through!
      const armFwd = sampleCyclicCurve(u, armCurve) * vigor * styleArmMul; // + = arm forward (-X turn), - = arm back (+X turn)
      const armLag = sampleCyclicCurve(u - 0.10, armCurve) * vigor * styleArmMul;
      const wristLag = sampleCyclicCurve(u - 0.18, armCurve) * vigor * styleArmMul;
      // Clavicle glides softly forward (-k about +Y moves left +X clavicle toward +Z!) with arm swing + relaxed shoulder drop
      this.turn(`${side}Shoulder`, Y, -k * armFwd * 0.24 + (style === 'guarded_cautious' ? -k * 0.05 : 0));
      this.turn(`${side}Shoulder`, Z, k * (-0.016 + breath * 0.55 + Math.max(0, armFwd) * 0.05));
      this.turn(`${side}UpperArm`, Z, -k * armDrop);
      // Slight inward natural elbow tracking as arm swings forward (hands stay naturally near hip/rib plane!)
      this.turn(`${side}UpperArm`, X, -armFwd + w.air * -0.45);
      this.turn(`${side}UpperArm`, Y, -k * (0.08 + Math.max(0, armFwd) * (w.run ? 0.34 : 0.22)));

      // Walk: gentle 12°..34° elbow pendulum lag; Run: compact athletic 72°..96° elbow pump!
      const elbowFlex = w.run
        ? Math.max(0.95, 1.32 + armLag * 0.52)
        : Math.max(0.14, 0.26 + Math.max(-0.10, armLag) * 0.65);
      this.turn(`${side}LowerArm`, X, -elbowFlex);
      // Subtle inward forearm convergence toward sternum in run and hips in walk
      this.turn(`${side}LowerArm`, Y, -k * (w.run ? 0.16 : 0.07));
      // Organic wrist inertial follow-through eliminates stiff puppet hands!
      this.turn(`${side}Hand`, X, -(wristLag - armLag) * (w.run ? 0.35 : 0.42));
      this.turn(`${side}Hand`, Z, k * (w.run ? 0.10 : 0.06 + femFactor * 0.03));
      this.turn(`${side}Hand`, Y, -k * (w.run ? 0.14 : 0.05));
    }

    // Natural hand articulation: relaxed soft fingers in walk, compact athletic grip in run
    this.relaxHands(w.run ? 0.62 : 0.28);
  }

  /**
   * Shape whole-body emotional posture (spine, sternum, clavicles, shoulders, neck, breath lift)
   * seamlessly on top of `idle()`, `walk()`, or `run()`.
   * @param locomotionScale `1.0` in idle, `0.65` in walk, `0.40` in run so gait stability stays rock-solid.
   */
  applyEmotionalPosture(dir: EmotionalBodyDirective, t: number, locomotionScale = 1.0): void {
    const k = Math.max(0, Math.min(1.2, locomotionScale)) * (0.55 + 0.45 * Math.max(0, Math.min(1, dir.gestureIntensity)));
    if (k <= 0.01) return;

    const dom = Math.max(0, Math.min(1, dir.dominance));
    const aro = Math.max(0, Math.min(1, dir.arousal));
    const val = Math.max(-1, Math.min(1, dir.valence));
    const tens = Math.max(0, Math.min(1, dir.shoulderTension));
    const preBreath = Math.max(0, Math.min(1, dir.preBreathAmount ?? 0));

    // Dominant / confident opens chest & lifts sternum; vulnerable / guarded softens and curls slightly inward
    const isGuarded = dir.gestureStyle === 'guarded_inward' || (val < -0.35 && dom < 0.45);
    const isCommand = dir.gestureStyle === 'sharp_command' || dir.gestureStyle === 'emphatic_drive';
    const isPlayful = dir.gestureStyle === 'playful_rhythmic' || dir.gestureStyle === 'open_expansive';

    const spineLean = (dir.leanForwardRad + (isGuarded ? 0.045 : isCommand ? 0.035 : -0.018 * dom)) * k;
    const chestOpen = (isGuarded ? 0.055 : -0.042 * dom - preBreath * 0.038) * k;
    const shoulderLift = (tens * 0.072 + preBreath * 0.048 - (isGuarded ? 0.015 : 0)) * k;
    const shoulderRoll = (isGuarded ? 0.075 : -0.045 * dom) * k;
    const rhythmicSway = isPlayful ? Math.sin(t * 1.9) * 0.028 * k : Math.sin(t * 0.9) * 0.010 * aro * k;

    this.turn('spine', X, spineLean * 0.55);
    this.turn('chest', X, spineLean * 0.45 + chestOpen);
    this.turn('upperChest', X, -preBreath * 0.032 * k);
    this.turn('chest', Z, rhythmicSway);
    this.turn('neck', X, isGuarded ? 0.042 * k : -0.018 * dom * k - preBreath * 0.020 * k);

    for (const [side, sgn] of [['left', 1], ['right', -1]] as const) {
      this.turn(`${side}Shoulder`, Z, sgn * shoulderLift);
      this.turn(`${side}Shoulder`, Y, -sgn * shoulderRoll);
      // Slight expressive elbow readiness on sharp command / alert arousal
      if (isCommand && locomotionScale > 0.7) {
        this.turn(`${side}UpperArm`, Z, sgn * 0.045 * k);
      }
    }
  }

  /**
   * Articulated expressive finger & hand acting poses tailored to each emotional gesture archetype.
   */
  expressiveHandPose(style: EmotionalGestureStyle, intensity: number, t: number): void {
    const amp = Math.max(0, Math.min(1, intensity));
    if (amp <= 0.02) return;

    const wave = Math.sin(t * 2.2) * 0.05 * amp;
    // Per-finger target curl [Index, Middle, Ring, Little, Thumb]
    const profile: readonly [number, number, number, number, number] =
      style === 'open_expansive' ? [0.14, 0.18, 0.24, 0.30, 0.12]
        : style === 'sharp_command' ? [0.10, 0.52, 0.64, 0.72, 0.42]
          : style === 'guarded_inward' ? [0.54, 0.62, 0.70, 0.76, 0.46]
            : style === 'emphatic_drive' ? [0.34, 0.44, 0.52, 0.58, 0.38]
              : style === 'playful_rhythmic' ? [0.18 + wave, 0.26 - wave, 0.36 + wave, 0.46, 0.22]
                : [0.24, 0.30, 0.36, 0.42, 0.24];

    for (const [side, sgn] of [['left', 1], ['right', -1]] as const) {
      const hand = this.bones.get(`${side}Hand`);
      if (!hand) continue;
      hand.updateWorldMatrix(true, false);
      const axis = Z.clone().applyQuaternion(this.rootQuat(hand, _q)).normalize();
      const fingers = ['Index', 'Middle', 'Ring', 'Little'] as const;
      for (let fi = 0; fi < fingers.length; fi++) {
        const curl = profile[fi] * (0.45 + 0.55 * amp);
        for (const [seg, sm] of [['Proximal', 0.76], ['Intermediate', 0.94], ['Distal', 0.66]] as const) {
          this.resetBone(`${side}${fingers[fi]}${seg}`);
          this.turn(`${side}${fingers[fi]}${seg}`, axis, -sgn * curl * sm);
        }
      }
      this.resetBone(`${side}ThumbProximal`);
      this.turn(`${side}ThumbProximal`, axis, -sgn * profile[4] * (0.45 + 0.55 * amp) * 0.55);
    }
  }

  /**
   * Layered upper-body animation masking: runs `buildOverlay()` on top of the current full-body pose
   * (e.g., idle or walk), then blends ONLY spine/chest/head/shoulders/arms/hands toward the overlay
   * by smoothstepped `weight` (0..1) while keeping lower-body hips, knees, and foot grounding intact!
   */
  blendUpperBody(weight: number, buildOverlay: () => void): void {
    const w = Math.max(0, Math.min(1, weight));
    if (w <= 1e-4) return;
    const saved = new Map<THREE.Bone, THREE.Quaternion>();
    for (const [name, bone] of this.bones) {
      if (UPPER_BODY_PREFIX.test(name)) saved.set(bone, bone.quaternion.clone());
    }
    buildOverlay();
    if (w < 0.999) {
      const s = w * w * (3 - 2 * w);
      for (const [bone, baseQ] of saved) {
        _qb.copy(bone.quaternion);
        bone.quaternion.copy(baseQ).slerp(_qb, s);
      }
      this.root.updateMatrixWorld(true);
    }
  }

  /**
   * Speech-synced conversational beat gestures & prosodic upper-body phrasing:
   *   • Modulates thoracic/neck emphasis nods and subtle torso turn with live voice energy (`level`)
   *   • Drives natural clavicle-coupled open-palm figure-8 wrist arcs on emphasis peaks (`side`: left / right / both)
   *   • Opens/relaxes fingers smoothly on vocal emphasis instead of holding a frozen static grip
   *   • Respects `this.posture.armAbduct` so all 21 body builds gesture with zero torso/blazer clipping
   */
  speechGesture(g: SpeechGestureState): void {
    const talk = Math.max(0, Math.min(1, g.talk));
    const level = Math.max(0, Math.min(1, g.level));
    const amp = (g.intensity ?? 1.0) * talk;
    if (amp <= 0.01) return;

    const t = g.t;
    const beat = Math.max(0, Math.min(1, level * 1.15));
    const phrase = 0.5 + 0.5 * Math.sin(t * 1.45 + 0.4);
    const emphasis = beat * (0.55 + 0.45 * phrase);

    // Subtle prosodic spine engagement & conversational head nod/tilt phrasing
    this.turn('chest', X, -0.020 * amp * (0.4 + 0.6 * emphasis));
    this.turn('upperChest', Y, Math.sin(t * 0.85) * 0.032 * amp);
    this.turn('neck', X, (Math.sin(t * 3.8) * 0.022 * beat + 0.014 * emphasis) * amp);
    this.turn('head', X, (Math.sin(t * 4.2 + 0.5) * 0.024 * beat + 0.016 * emphasis) * amp);
    this.turn('head', Z, Math.sin(t * 1.65 + 0.8) * 0.026 * amp);

    const sides: ReadonlyArray<'left' | 'right'> =
      g.side === 'left' ? ['left'] : g.side === 'right' ? ['right'] : ['left', 'right'];
    const hips = this.pos('hips', new THREE.Vector3());
    const chest = this.pos('upperChest', new THREE.Vector3());
    const clearX = this.posture.armAbduct * 0.24;

    for (const side of sides) {
      // Natural conversational asymmetry: dominant right hand leads; support left hand joins smoothly on stronger
      // emphasis peaks with organic phrasing lag (real humans rarely wave both hands identically in sync!)
      const isSupportHand = sides.length === 2 && side === 'left';
      const handWeight = isSupportHand ? Math.max(0.32, Math.min(1, (emphasis - 0.12) * 1.35)) : 1.0;
      const sgn = side === 'left' ? 1 : -1;
      const phOff = side === 'left' ? 2.15 : 0;
      const arcX = Math.sin(t * 1.37 + phOff) * 0.044 * amp * handWeight;
      const arcY = (Math.sin(t * 2.23 + phOff) * 0.032 + emphasis * 0.095 * handWeight) * amp;
      const arcZ = (Math.cos(t * 1.71 + phOff) * 0.026 + emphasis * 0.068 * handWeight) * amp;

      const wrist = new THREE.Vector3(
        hips.x + sgn * (0.18 + clearX) + arcX * sgn,
        hips.y + (isSupportHand ? 0.07 : 0.15) + (chest.y - hips.y) * (isSupportHand ? 0.10 : 0.26) + arcY,
        hips.z + (isSupportHand ? 0.14 : 0.23) + arcZ,
      );
      this.engageClavicle(side, wrist);
      this.ik(
        `${side}UpperArm`,
        `${side}LowerArm`,
        `${side}Hand`,
        wrist,
        new THREE.Vector3(sgn * (0.68 + this.posture.armAbduct), -1.0, -0.32),
      );
      // Open conversational palm oriented slightly upward/inward toward the listener
      const palmAim = new THREE.Vector3(
        wrist.x - sgn * (0.045 - 0.03 * emphasis),
        wrist.y + 0.015 + 0.04 * emphasis,
        wrist.z + 0.09,
      );
      this.aim(`${side}Hand`, `${side}MiddleProximal`, palmAim);
      // Gentle forearm supination + open expressive fingers on emphasis peaks
      this.turn(`${side}Hand`, Z, -sgn * (0.14 + 0.16 * emphasis) * amp);
      const hand = this.bones.get(`${side}Hand`);
      if (hand) {
        hand.updateWorldMatrix(true, false);
        const axis = Z.clone().applyQuaternion(this.rootQuat(hand, _q)).normalize();
        // Fingers uncurl slightly during vocal emphasis peaks (0.46 at rest -> 0.20 on open beat)
        const fingerCurl = Math.max(0.16, 0.46 - 0.24 * emphasis);
        for (const [finger, fm] of [['Index', 0.65], ['Middle', 0.88], ['Ring', 1.05], ['Little', 1.20]] as const) {
          for (const [seg, sm] of [['Proximal', 0.78], ['Intermediate', 0.96], ['Distal', 0.68]] as const) {
            this.resetBone(`${side}${finger}${seg}`);
            this.turn(`${side}${finger}${seg}`, axis, -sgn * fingerCurl * fm * sm);
          }
        }
      }
    }
  }

  /** seated at the wheel; returns the root offset to apply (avatar root position inside its parent) */
  sit(t: SeatTargets, rootPos: THREE.Vector3): void {
    this.begin();
    const rec = t.recline ?? 0.22;
    this.turn('hips', X, -rec);
    this.turn('spine', X, rec * 0.35);
    this.turn('neck', X, rec * 0.4);
    this.turn('head', X, rec * 0.3);
    // put the pelvis on the seat
    const hips = this.pos('hips');
    rootPos.copy(t.pelvis).sub(hips);
    const local = (p: THREE.Vector3) => p.clone().sub(rootPos);
    const down = new THREE.Vector3(0, -1, 0);
    const handLLoc = local(t.handL);
    const handRLoc = local(t.handR);
    // Natural clavicle protraction before arm IK preserves deltoid shoulder volume on broad & slender builds alike
    this.engageClavicle('left', handLLoc);
    this.engageClavicle('right', handRLoc);
    // arms: hands to ten and two, elbows down and out (widened gently for athletic/broad builds)
    const elbowOut = 0.6 + this.posture.armAbduct * 1.2;
    this.ik('leftUpperArm', 'leftLowerArm', 'leftHand', handLLoc, down.clone().add(new THREE.Vector3(elbowOut, 0, 0)));
    this.ik('rightUpperArm', 'rightLowerArm', 'rightHand', handRLoc, down.clone().add(new THREE.Vector3(-elbowOut, 0, 0)));
    // hands: into the rim when we know where it is, else roughly level with the forearm
    if (t.gripL) this.aim('leftHand', 'leftMiddleProximal', local(t.gripL)); else this.turn('leftHand', Z, -0.35);
    if (t.gripR) this.aim('rightHand', 'rightMiddleProximal', local(t.gripR)); else this.turn('rightHand', Z, 0.35);
    // legs: knees up, forward, and gently splayed by body thigh clearance so fuller thighs never clip
    const kneeOut = 0.12 + this.posture.legStance * 2.5;
    this.ik('leftUpperLeg', 'leftLowerLeg', 'leftFoot', local(t.footL), new THREE.Vector3(kneeOut, 1, 0.4));
    this.ik('rightUpperLeg', 'rightLowerLeg', 'rightFoot', local(t.footR), new THREE.Vector3(-kneeOut, 1, 0.4));
    this.turn('leftFoot', X, -0.35); this.turn('rightFoot', X, -0.35);
    // fingers curl around the rim: about the hand's own side axis (its T-pose +Z, carried by the IK)
    for (const side of ['left', 'right'] as const) {
      const hand = this.bones.get(`${side}Hand`);
      if (!hand) continue;
      hand.updateWorldMatrix(true, false);
      const axis = Z.clone().applyQuaternion(this.rootQuat(hand, new THREE.Quaternion()));
      for (const f of ['Index', 'Middle', 'Ring', 'Little']) for (const seg of ['Proximal', 'Intermediate', 'Distal'])
        this.turn(`${side}${f}${seg}`, axis, side === 'left' ? -0.85 : 0.85);
      this.turn(`${side}ThumbProximal`, axis, side === 'left' ? -0.4 : 0.4);
    }
  }
}

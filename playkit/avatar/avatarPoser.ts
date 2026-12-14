/**
 * avatarPoser.ts — procedural poses for any body on the Plajah body contract skeleton (T-pose rest, facing +Z, left +X).
 *
 * Every frame: begin() puts the bones back to rest, then turns and IK are written in the avatar's own frame (root
 * space), so they mean the same thing on every body regardless of how the source rig oriented its bone axes.
 *   walk()  — idle / walk / run / airborne, phase-driven like the old capsule walker
 *   sit()   — a seated driver: pelvis on the seat, hands on the wheel, feet on the pedals (two-bone IK)
 */
import * as THREE from 'three';

const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion();
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _s = new THREE.Vector3();

export interface WalkState { phase: number; amp: number; run: boolean; air: number; speed: number; t: number }
export interface SeatTargets {
  /** where the pelvis sits, and the wrist / ankle targets, all in the avatar's parent frame (e.g. the car's driver group) */
  pelvis: THREE.Vector3; handL: THREE.Vector3; handR: THREE.Vector3; footL: THREE.Vector3; footR: THREE.Vector3;
  /** seat-back recline, radians */
  recline?: number;
  /** where each hand closes (a point on the wheel rim): the hand is aimed into it from the wrist */
  gripL?: THREE.Vector3; gripR?: THREE.Vector3;
}

export class ContractPoser {
  readonly bones = new Map<string, THREE.Bone>();
  private rest = new Map<THREE.Bone, THREE.Quaternion>();

  constructor(readonly root: THREE.Object3D) {
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) { this.bones.set(o.name, o as THREE.Bone); this.rest.set(o as THREE.Bone, o.quaternion.clone()); }
    });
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
    if (Math.abs(protract) > 1e-3) this.turn(shName, new THREE.Vector3(0, 1, 0), sgn * protract);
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

  /** arms hanging relaxed from the T-pose */
  relaxArms(drop = 1.22, elbow = 0.18): void {
    this.turn('leftUpperArm', Z, -drop);
    this.turn('rightUpperArm', Z, drop);
    this.turn('leftLowerArm', X, -elbow);
    this.turn('rightLowerArm', X, -elbow);
  }

  walk(w: WalkState): void {
    this.begin();
    const s = Math.sin(w.phase) * Math.sign(w.speed || 1);
    const breath = Math.sin(w.t * 1.6) * 0.012;
    this.turn('spine', X, (w.run ? 0.16 : 0.04) * Math.min(1, Math.abs(w.speed) / 2) + breath);
    this.turn('chest', X, -breath * 0.5);
    // counter-twist of the shoulders against the hips
    this.turn('upperChest', new THREE.Vector3(0, 1, 0), -s * w.amp * 0.12);
    this.relaxArms(1.22, (w.run ? 1.2 : 0.22) * Math.min(1, Math.abs(w.speed) / 2) + 0.15);
    // legs: forward swing is a negative turn about +X; knees bend on the recovery
    for (const [side, k] of [['left', 1], ['right', -1]] as const) {
      const phi = s * k * w.amp * (1 - w.air) + w.air * 0.45;
      this.turn(`${side}UpperLeg`, X, -phi);
      const knee = Math.max(0, Math.sin(w.phase + (side === 'right' ? Math.PI : 0) + 1.2)) * w.amp * 1.3 + w.air * 0.9;
      this.turn(`${side}LowerLeg`, X, knee);
      this.turn(`${side}Foot`, X, -knee * 0.25);
      // arms swing against the leg on their own side
      this.turn(`${side}UpperArm`, X, phi * 0.9 + w.air * -0.5);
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
    // arms: hands to ten and two, elbows down and out
    this.ik('leftUpperArm', 'leftLowerArm', 'leftHand', local(t.handL), down.clone().add(new THREE.Vector3(0.6, 0, 0)));
    this.ik('rightUpperArm', 'rightLowerArm', 'rightHand', local(t.handR), down.clone().add(new THREE.Vector3(-0.6, 0, 0)));
    // hands: into the rim when we know where it is, else roughly level with the forearm
    if (t.gripL) this.aim('leftHand', 'leftMiddleProximal', local(t.gripL)); else this.turn('leftHand', Z, -0.35);
    if (t.gripR) this.aim('rightHand', 'rightMiddleProximal', local(t.gripR)); else this.turn('rightHand', Z, 0.35);
    // legs: knees up and forward, feet on the pedals
    const up = new THREE.Vector3(0, 1, 0.4);
    this.ik('leftUpperLeg', 'leftLowerLeg', 'leftFoot', local(t.footL), up);
    this.ik('rightUpperLeg', 'rightLowerLeg', 'rightFoot', local(t.footR), up);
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

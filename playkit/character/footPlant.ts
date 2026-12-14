// Foot plant and ground fit for any clip-driven humanoid (two-bone leg IK, run after the mixer each frame), shared by the
// Plajah games. It is Era Clash 3D's foot lock (games/era-clash-3d/src/core/character.ts `plant`, the combat-motion pass
// of 12-13: a foot the motion sets down is pinned where it landed while the body turns and sways over it; past a stretch,
// a turn or once the clip lifts it, it lets go and glides back onto the clip) with two things added for open ground:
//   - the floor under each foot is asked for (ground(x, z)), so on a slope or a stair the planted foot stands on its own
//     step, and the hips drop to let the lower leg reach (Apex's hills and stairs);
//   - it reports how far the planted feet slid this frame (the measure the play-tests read).
// The bones are found by name, so it works on the Plajah body (leftUpperLeg…), the contract / Mixamo rigs (LeftUpLeg…).

import * as THREE from 'three';

const NAMES = [
  ['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'],
  ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'],
];
function bone(root: THREE.Object3D, name: string): THREE.Bone | null {
  let hit: THREE.Bone | null = null;
  root.traverse((o) => {
    if (hit || !(o as THREE.Bone).isBone) return;
    const n = o.name.replace(/^mixamorig:?/, '');
    if (n === name) hit = o as THREE.Bone;
  });
  return hit;
}

interface Leg { up: THREE.Bone; knee: THREE.Bone; foot: THREE.Bone; lock: THREE.Vector3; locked: boolean; w: number; yaw: number; last: THREE.Vector3; hasLast: boolean }

export interface FootPlantOpts {
  /** the hips bone, dropped when a foot's floor is lower than the body's */
  hips?: THREE.Object3D | null;
  /** most a foot reaches up or down to its own floor (m) */
  reach?: number;
  /** a planted foot lets go past this stretch (m) or this turn of the body (rad) */
  release?: number; releaseYaw?: number;
}

export class FootPlant {
  readonly legs: Leg[] = [];
  /** foot-bone height over the floor when it is down, learnt while standing */
  private plantH = -1;
  private hips: THREE.Object3D | null;
  private hipsDrop = 0;
  private hips0 = new THREE.Vector3(); private hipsHas = false;
  private reach: number; private release: number; private releaseYaw: number;
  /** cm the planted feet slid this frame (max of the two), and whether each foot is planted */
  slideCm = 0;
  planted: [boolean, boolean] = [false, false];

  constructor(readonly model: THREE.Object3D, opts: FootPlantOpts = {}) {
    for (const set of NAMES) {
      const b = set.map((n) => bone(model, n));
      if (b.every(Boolean)) {
        for (let i = 0; i < 2; i++) this.legs.push({ up: b[i * 3]!, knee: b[i * 3 + 1]!, foot: b[i * 3 + 2]!, lock: new THREE.Vector3(), locked: false, w: 0, yaw: 0, last: new THREE.Vector3(), hasLast: false });
        break;
      }
    }
    this.hips = opts.hips ?? bone(model, 'hips') ?? bone(model, 'Hips');
    this.reach = opts.reach ?? 0.32; this.release = opts.release ?? 0.3; this.releaseYaw = opts.releaseYaw ?? 0.7;
  }
  get ok(): boolean { return this.legs.length === 2; }

  /** forget the locks (a teleport, getting out of a car) */
  reset(): void { for (const l of this.legs) { l.locked = false; l.w = 0; l.hasLast = false; } }

  /**
   * After the mixer: `on` (feet on the ground: not jumping, not seated), `standing` (idle: learn the foot height),
   * `rootY` the floor under the body, `ground(x, z)` the floor anywhere (null: flat at rootY).
   */
  update(dt: number, on: boolean, standing: boolean, rootY: number, ground: ((x: number, z: number) => number) | null): void {
    this.slideCm = 0;
    if (!this.ok) return;
    const model = this.model;
    // hips: the clip's own height each frame, then the drop the floor asks for
    if (this.hips) { if (!this.hipsHas) { this.hips0.copy(this.hips.position); this.hipsHas = true; } }
    model.updateMatrixWorld(true);
    model.getWorldQuaternion(_qw); _e.setFromQuaternion(_qw, 'YXZ');
    const yaw = _e.y;
    const L = this.legs;
    if (on && standing) {
      const h = Math.min(L[0].foot.getWorldPosition(_c).y, L[1].foot.getWorldPosition(_a).y) - rootY;
      if (h > 0.01 && h < 0.25) this.plantH = this.plantH < 0 ? h : this.plantH + (h - this.plantH) * 0.1;
    }
    if (this.plantH < 0) { for (const l of L) l.hasLast = false; return; }
    // the floor under each foot, relative to the body's; the hips sink to the lower one so that leg can reach
    const floor = [0, 0];
    for (let i = 0; i < 2; i++) {
      L[i].foot.getWorldPosition(_c);
      floor[i] = on && ground ? THREE.MathUtils.clamp(ground(_c.x, _c.z) - rootY, -this.reach, this.reach) : 0;
    }
    const dropWant = on ? Math.min(0, floor[0], floor[1]) : 0;
    this.hipsDrop += (dropWant - this.hipsDrop) * (1 - Math.exp(-dt * 12));
    if (this.hips && Math.abs(this.hipsDrop) > 1e-4) {
      // the drop is in world metres; the hips' parent may be scaled (centimetre rigs)
      this.hips.parent!.getWorldScale(_s);
      _c.set(0, this.hipsDrop / Math.max(1e-4, _s.y), 0);
      this.hips.parent!.getWorldQuaternion(_qp); _c.applyQuaternion(_qp.invert());
      this.hips.position.add(_c);
      this.hips.updateMatrixWorld(true);
    }
    for (let i = 0; i < 2; i++) {
      const l = L[i];
      l.foot.getWorldPosition(_c);
      const floorY = rootY + floor[i];
      // the clip's foot, lifted onto its own floor (it was posed for the body's floor, then the hips dropped)
      const liftY = floor[i] - this.hipsDrop;
      const footY = _c.y + liftY;
      const planted = on && footY - floorY < this.plantH + 0.07;
      if (planted && !l.locked && l.w < 0.02) { l.locked = true; l.lock.set(_c.x, floorY + this.plantH, _c.z); l.yaw = yaw; }
      if (l.locked) {
        const dy = Math.abs(Math.atan2(Math.sin(yaw - l.yaw), Math.cos(yaw - l.yaw)));
        if (!planted || Math.hypot(_c.x - l.lock.x, _c.z - l.lock.z) > this.release || dy > this.releaseYaw) l.locked = false;
      }
      l.w = THREE.MathUtils.clamp(l.w + (l.locked ? dt / 0.05 : -dt / 0.12), 0, 1);
      this.planted[i] = l.locked && l.w > 0.5;
      // target: the lock (blended by weight) or the clip's foot on its own floor
      _t.set(_c.x, footY, _c.z);
      if (l.w > 0) { _t.x += (l.lock.x - _t.x) * l.w; _t.z += (l.lock.z - _t.z) * l.w; _t.y += (Math.max(l.lock.y, footY - 0.02) - _t.y) * l.w * 0.5; }
      if (_t.distanceToSquared(_c) > 1e-8) this.solve(l, _t, yaw);
      // slide: how far a planted foot's sole moved over the floor since the last frame
      l.foot.getWorldPosition(_c);
      if (this.planted[i] && l.hasLast) this.slideCm = Math.max(this.slideCm, Math.hypot(_c.x - l.last.x, _c.z - l.last.z) * 100);
      l.last.copy(_c); l.hasLast = true;
    }
  }
  /** undo the hips drop before the next mixer pass (the mixer writes only the tracks it has) */
  restore(): void {
    if (this.hips && this.hipsHas && Math.abs(this.hipsDrop) > 1e-4) this.hips.position.copy(this.hips0);
  }

  private solve(l: Leg, target: THREE.Vector3, yaw: number): void {
    l.foot.getWorldQuaternion(_qf);
    l.up.getWorldPosition(_a); l.knee.getWorldPosition(_b); l.foot.getWorldPosition(_c);
    const a = _a.distanceTo(_b), b = _b.distanceTo(_c);
    _u.copy(target).sub(_a);
    const d = THREE.MathUtils.clamp(_u.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999);
    _u.normalize();
    // the knee keeps the way the motion bent it
    _p.copy(_b).sub(_a); _p.addScaledVector(_u, -_p.dot(_u));
    if (_p.lengthSq() < 1e-6) _p.set(Math.sin(yaw), 0, Math.cos(yaw));
    _p.normalize();
    const cosA = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    _j.copy(_p).multiplyScalar(a * Math.sqrt(1 - cosA * cosA)).addScaledVector(_u, a * cosA).add(_a);
    turnBone(l.up, _v1.copy(_b).sub(_a), _v2.copy(_j).sub(_a));
    l.knee.getWorldPosition(_b); l.foot.getWorldPosition(_c);
    turnBone(l.knee, _v1.copy(_c).sub(_b), _v2.copy(_u).multiplyScalar(d).add(_a).sub(_b));
    // the foot keeps its own world turn (no ankle twist off the IK)
    l.foot.parent!.getWorldQuaternion(_qp);
    l.foot.quaternion.copy(_qp.invert().multiply(_qf));
    l.foot.updateMatrixWorld(true);
  }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3(), _j = new THREE.Vector3();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _s = new THREE.Vector3();
const _qf = new THREE.Quaternion(), _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _e = new THREE.Euler();
function turnBone(b: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
  _q.setFromUnitVectors(from.normalize(), to.normalize());
  b.getWorldQuaternion(_qw); b.parent!.getWorldQuaternion(_qp);
  b.quaternion.copy(_qp.invert().multiply(_q.multiply(_qw)));
  b.updateMatrixWorld(true);
}

/**
 * A walk or run capture made into a clean loop: the span whose last pose best matches its first (legs, arms and hips,
 * pose and motion both), 0.8 to 1.6 s long, from the middle of the take (CMU takes start and end standing).
 * Returns the loop and the frame span, so the caller can measure the stride over the same span.
 */
export function bestLoop(clip: THREE.AnimationClip, fps = 30, minS = 0.8, maxS = 1.6): { clip: THREE.AnimationClip; t0: number; t1: number } {
  const tracks = clip.tracks.filter((t) => t instanceof THREE.QuaternionKeyframeTrack && /(Leg|leg|Thigh|Shin|UpLeg|Foot|foot|Arm|arm)/.test(t.name)) as THREE.QuaternionKeyframeTrack[];
  if (!tracks.length) return { clip, t0: 0, t1: clip.duration };
  const n = tracks[0].times.length;
  const q = (tr: THREE.QuaternionKeyframeTrack, f: number, o: THREE.Quaternion) => o.fromArray(tr.values, f * 4);
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const diff = (f: number, g: number) => {
    let s = 0;
    for (const tr of tracks) { q(tr, f, qa); q(tr, g, qb); s += 1 - Math.abs(qa.dot(qb)); }
    return s;
  };
  let best = Infinity, bs = 0, be = n - 1;
  const lo = Math.floor(n * 0.2), hi = Math.floor(n * 0.8);
  for (let s = lo; s < hi; s++) {
    for (let e = s + Math.round(minS * fps); e <= Math.min(n - 2, s + Math.round(maxS * fps)); e++) {
      const c = diff(s, e) + 0.5 * (diff(s + 1, e + 1));
      if (c < best) { best = c; bs = s; be = e; }
    }
  }
  const t0 = tracks[0].times[bs], t1 = tracks[0].times[be];
  const loop = THREE.AnimationUtils.subclip(clip, clip.name, bs, be, fps);
  return { clip: loop, t0, t1 };
}

// A seated paddler: an ally sat on the tenma's thwart, knees up, leaning into a single-bladed paddle (kai) on her
// outboard side. Laid over whatever clip the actor plays (Mob.postPose), every frame:
//  - legs: thighs swung forward to level, shins hung back down (turns about the body's own left-right axis);
//  - spine: a lean forward that deepens on the pull;
//  - arms: two-bone IK onto the paddle's two grips — the lower hand low on the shaft at the gunwale, the upper hand
//    over the top of it — while the paddle sweeps from the catch (forward) to the finish (by the hip) and lifts
//    clear on the recovery.
// `amp` scales the stroke: 0 when the boat sits still (the paddle rests upright at her side), 1 rowing hard.
// Bones are found by Mixamo contract names (LeftUpLeg, LeftLeg, Spine…, LeftArm/ForeArm/Hand), whatever prefix.
import * as THREE from 'three/webgpu';

/**
 * A talking gesture laid over the seated pose while the actor speaks (the boat cutaways, staged from Kenne's Flow clips):
 *  - point: one arm out toward the bow (Roland's "point me toward the captain's hull");
 *  - pointDown: one arm down over the gunwale at the water (Chen's silver carp);
 *  - palm: one hand turned up and offered (Roland's apology);
 *  - laugh: sat back, shoulders shaking (Roland's "Ha!" and his boast);
 *  - raise: the paddle lifted up across the chest in both hands (Chen "left holding the oar");
 *  - gaze: the head turned away to the sea (the quiet lines), toward gestureHand's side.
 * The one-hand gestures lay the paddle across the knees under the other hand.
 */
export type TalkGesture = 'point' | 'pointDown' | 'palm' | 'laugh' | 'raise' | 'gaze';

export interface SeatedPaddler {
  /** How far to lower the actor's root below the thwart so the hips sit on it. */
  readonly seatDrop: number;
  /** The paddle she holds (back in the boat after dispose). */
  readonly paddle: THREE.Group;
  /** Stroke phase (radians) and strength 0..1, set by the caller each frame. */
  phase: number;
  amp: number;
  /** The gesture she talks with, its hand (+1 her left, -1 her right) and its weight 0..1 (eased by the caller). */
  gesture: TalkGesture | null;
  gestureHand: 1 | -1;
  gestureW: number;
  /** Apply the seated pose (call after the actor's mixer). */
  apply(): void;
  /** Put the bones back as they were and take the paddle away. */
  dispose(): void;
}

// exact-tail match: 'LeftLeg' must not match 'LeftUpLeg'
const bone = (root: THREE.Object3D, tail: string): THREE.Bone | null => {
  let hit: THREE.Bone | null = null;
  root.traverse((o) => {
    if (hit || !(o as THREE.Bone).isBone) return;
    const n = o.name.replace(/^.*[:|]/, '').replace(/^mixamorig/, '');
    if (n === tail) hit = o as THREE.Bone;
  });
  return hit;
};

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/** Rotate bone `b` by `ang` about world axis `ax`, keeping its parent. */
function turn(b: THREE.Bone, ax: THREE.Vector3, ang: number) {
  _q0.setFromAxisAngle(ax, ang).multiply(b.getWorldQuaternion(_q1));
  b.quaternion.copy(b.parent!.getWorldQuaternion(_q2).invert().multiply(_q0));
  b.updateMatrixWorld(true);
}
/** Turn `b` so its child `c` points at `to` (world). */
function aim(b: THREE.Bone, c: THREE.Object3D, to: THREE.Vector3) {
  const bp = b.getWorldPosition(_a), from = c.getWorldPosition(_b).sub(bp).normalize(), dir = _c.copy(to).sub(bp).normalize();
  _q0.setFromUnitVectors(from, dir).multiply(b.getWorldQuaternion(_q1));
  b.quaternion.copy(b.parent!.getWorldQuaternion(_q2).invert().multiply(_q0));
  b.updateMatrixWorld(true);
}

/**
 * A kai (single-bladed paddle): a 1.5 m shaft, a T-grip on top, a blade at the foot. Built up front and left lying in
 * the boat, so the stage-1 shader warm-up (compileEverything skips hidden objects) has its pipelines ready before
 * anyone picks it up.
 */
export function makePaddle(wood: THREE.Material): THREE.Group {
  const paddle = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 1.5, 8), wood); paddle.add(shaft);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.44, 0.018), wood); blade.position.y = -0.92; paddle.add(blade);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.03), wood); grip.position.y = 0.76; paddle.add(grip);
  shaft.castShadow = blade.castShadow = true;
  return paddle;
}

/**
 * Seat `actor` (its root faces +Z, Mixamo left = +X) to paddle on `side` (+1 her left, -1 her right).
 * `paddle` (makePaddle) is taken into the scene while she paddles and handed back to `stow` when she stops.
 */
export function seatedPaddler(actor: THREE.Object3D, scene: THREE.Object3D, side: 1 | -1, paddle: THREE.Group, stow: (p: THREE.Group) => void): SeatedPaddler {
  const B = {
    hips: bone(actor, 'Hips'), spine: bone(actor, 'Spine'), spine1: bone(actor, 'Spine1'),
    neck: bone(actor, 'Neck'), head: bone(actor, 'Head'),
    lUp: bone(actor, 'LeftUpLeg'), lLeg: bone(actor, 'LeftLeg'), rUp: bone(actor, 'RightUpLeg'), rLeg: bone(actor, 'RightLeg'),
  };
  const arm = (s: 'Left' | 'Right') => ({ s: bone(actor, `${s}Arm`), e: bone(actor, `${s}ForeArm`), h: bone(actor, `${s}Hand`), x: s === 'Left' ? 1 : -1 });
  const arms = [arm('Left'), arm('Right')];
  const posed = [B.spine, B.spine1, B.neck, B.head, B.lUp, B.lLeg, B.rUp, B.rLeg, ...arms.flatMap((a) => [a.s, a.e, a.h])].filter(Boolean) as THREE.Bone[];
  // the pose the bones had when she sat (bones the clip doesn't key would otherwise turn a little more every frame)
  const rest = new Map(posed.map((b) => [b, b.quaternion.clone()]));

  // hips above the root, and the thigh's length: drop the root so the hips rest a little above the thwart
  actor.updateMatrixWorld(true);
  const rootY = actor.getWorldPosition(new THREE.Vector3()).y;
  const hipY = B.hips ? B.hips.getWorldPosition(new THREE.Vector3()).y - rootY : 0.95;
  const seatDrop = Math.max(0.3, hipY - 0.08);

  scene.attach(paddle);

  const q = new THREE.Quaternion(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), O = new THREE.Vector3();
  const glo = new THREE.Vector3(), ghi = new THREE.Vector3(), free = new THREE.Vector3(), pq = new THREE.Quaternion();
  const lo = new THREE.Vector3(), hi = new THREE.Vector3(), pole = new THREE.Vector3(), elbow = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  /** A point in the actor's body frame (metres: x her left, y up from the root, z forward) to world. */
  const body = (x: number, y: number, z: number, out: THREE.Vector3) => out.copy(O).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z);

  const self: SeatedPaddler = {
    seatDrop, paddle, phase: 0, amp: 0, gesture: null, gestureHand: side, gestureW: 0,
    apply() {
      for (const [b, r] of rest) b.quaternion.copy(r);
      actor.updateMatrixWorld(true);
      actor.getWorldQuaternion(q); actor.getWorldPosition(O);
      X.set(1, 0, 0).applyQuaternion(q); Y.set(0, 1, 0).applyQuaternion(q); Z.set(0, 0, 1).applyQuaternion(q);
      // legs: the thigh swung forward to level, the shin back down to hang from the knee
      // (about +X, a negative turn carries a down-pointing bone toward +Z)
      for (const [up_, leg] of [[B.lUp, B.lLeg], [B.rUp, B.rLeg]] as const) {
        if (up_) turn(up_, X, -1.42);
        if (leg) turn(leg, X, 1.5);
      }
      const g = this.gestureW > 0.001 ? this.gesture : null, gw = g ? THREE.MathUtils.smootherstep(this.gestureW, 0, 1) : 0;
      const a = this.amp * (g && g !== 'laugh' && g !== 'gaze' ? 1 - gw : 1), ph = this.phase, pull = Math.cos(ph);   // pull: +1 at the catch (reaching forward) … -1 at the finish
      const lift = a * Math.max(0, Math.sin(ph)) * 0.14;           // the recovery half lifts the blade clear
      // spine: leaning in, deeper toward the catch
      // a laugh sits her back and shakes the shoulders; the others lean a touch toward whoever she talks to
      const t = performance.now() / 1000;
      const lean = g === 'laugh' ? gw * (-0.2 + Math.sin(t * 13) * 0.035) : g ? gw * 0.05 : 0;
      if (B.spine) turn(B.spine, X, 0.12 + a * 0.12 * (pull * 0.5 + 0.5) + lean);
      if (B.spine1) turn(B.spine1, X, 0.06 + a * 0.06 * (pull * 0.5 + 0.5) + lean * 0.6);
      if (g === 'laugh' && B.head) turn(B.head, X, -0.22 * gw);
      if (g === 'gaze') {
        // gestureHand: the way she looks (+1 her left)
        if (B.neck) turn(B.neck, Y, this.gestureHand * 0.35 * gw);
        if (B.head) { turn(B.head, Y, this.gestureHand * 0.3 * gw); turn(B.head, X, 0.06 * gw); }
      }
      if (g === 'pointDown' && B.head) turn(B.head, X, 0.3 * gw);   // looking down at the fish
      // the two grips: the lower hand out over the gunwale, the upper hand above it and nearer the body's middle
      const reach = 0.22 + a * 0.3 * pull;
      body(side * 0.36, hipY - seatDrop + 0.28 + lift, reach + 0.12, lo);
      body(side * 0.12, hipY - seatDrop + 0.68 + lift * 0.6, reach - 0.02 - a * 0.08 * pull, hi);
      // the paddle runs from the upper grip down through the lower one into the water
      const dir = _a.copy(lo).sub(hi).normalize();
      paddle.position.copy(hi).addScaledVector(dir, 0.74);
      paddle.quaternion.setFromUnitVectors(up, dir.clone().negate());
      paddle.rotateY(side * 0.35);   // the blade's face turned square to the stroke
      // the gesture's grips: the paddle held up across the chest (raise), or laid across the knees (one-hand gestures)
      const seatY = hipY - seatDrop, oneHand = g === 'point' || g === 'pointDown' || g === 'palm';
      if (g === 'raise') {
        body(side * 0.22, seatY + 0.72, 0.3, glo);
        body(-side * 0.1, seatY + 1.02, 0.22, ghi);
      } else if (oneHand) {
        body(side * 0.5, seatY + 0.22, 0.42, glo);
        body(-side * 0.42, seatY + 0.26, 0.4, ghi);
      }
      if (g === 'raise' || oneHand) {
        lo.lerp(glo, gw); hi.lerp(ghi, gw);
        const gd = _a.copy(glo).sub(ghi).normalize();
        pq.setFromUnitVectors(up, gd.clone().negate());
        if (g === 'raise') paddle.position.lerp(_b.copy(ghi).addScaledVector(gd, 0.36), gw);   // the blade up past the head
        else paddle.position.lerp(_b.copy(ghi).addScaledVector(gd, 0.46), gw);
        paddle.quaternion.slerp(pq, gw);
      }
      // the free hand's target, in the body frame
      const gh = this.gestureHand;
      if (g === 'point') body(gh * 0.3, seatY + 1.25, 0.9, free);
      else if (g === 'pointDown') body(gh * 1.05, seatY + 0.5, 0.55, free);   // over the gunwale, down at the water
      else if (g === 'palm') body(gh * 0.22, seatY + 0.62, 0.48, free);
      // arms onto the grips: her outboard hand takes the low grip
      for (const A of arms) {
        if (!A.s || !A.e || !A.h) continue;
        let target = A.x === side ? lo : hi;
        if (oneHand) {
          // the gesturing hand leaves the paddle; the other rests on it where it lies across her knees
          if (A.x === this.gestureHand) target = _c.copy(target).lerp(free, gw).clone();
          else target = A.x === side ? lo : hi;
        }
        const S = A.s.getWorldPosition(new THREE.Vector3()), E = A.e.getWorldPosition(new THREE.Vector3()), H = A.h.getWorldPosition(new THREE.Vector3());
        const la = S.distanceTo(E), lb = E.distanceTo(H);
        const st = target.clone().sub(S); const d = Math.min(st.length(), la + lb - 1e-3); st.normalize();
        const xx = (la * la - lb * lb + d * d) / (2 * d), h = Math.sqrt(Math.max(0, la * la - xx * xx));
        pole.copy(X).multiplyScalar(A.x * 0.7).addScaledVector(Y, -1).addScaledVector(Z, -0.2);
        pole.addScaledVector(st, -pole.dot(st)).normalize();
        elbow.copy(S).addScaledVector(st, xx).addScaledVector(pole, h);
        aim(A.s, A.e, elbow);
        aim(A.e, A.h, S.clone().addScaledVector(st, d));
      }
    },
    dispose() {
      for (const [b, r] of rest) b.quaternion.copy(r);
      stow(paddle);
    },
  };
  return self;
}

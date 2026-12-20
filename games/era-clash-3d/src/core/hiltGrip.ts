// Two hands on the hilt. A katana is cut with both hands: the right just under the tsuba, the left a fist below it at
// the pommel. Motion capture can't see a sword (or the second hand on it): a one-camera solve puts the hands 20–90 cm
// apart and the CMU swordplay takes are one-handed sabre. While a cut plays, the left arm reaches for the hilt with a
// two-bone IK (shoulder and elbow; the elbow bends in its own plane, so it never flips) laid over the clip by `weight`.
import * as THREE from 'three/webgpu';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _w = new THREE.Quaternion(), _p = new THREE.Quaternion();

/** Turn `bone` by the world rotation `q` (about its own origin). */
function turnWorld(bone: THREE.Object3D, q: THREE.Quaternion) {
  bone.getWorldQuaternion(_w);
  const parent = bone.parent; if (!parent) return;
  parent.getWorldQuaternion(_p);
  bone.quaternion.copy(_p.invert().multiply(q).multiply(_w)).normalize();
  bone.updateMatrixWorld(true);
}

/** The left hand's place on the hilt: `below` metres down the hilt from the guard (base), away from the tip. */
export function hiltPoint(base: THREE.Object3D, tip: THREE.Object3D, below = 0.28, out = new THREE.Vector3()) {
  base.getWorldPosition(out); tip.getWorldPosition(_d);
  return out.addScaledVector(_d.sub(out).normalize(), -below);
}

/** Pull the hand of the chain upper → lower → hand onto `target`, by `weight` (0..1). The skeleton's world matrices
 *  must be current; the bones' local quaternions are changed (the caller restores them before the next mixer pass). */
export function reachTwoBone(upper: THREE.Object3D, lower: THREE.Object3D, hand: THREE.Object3D, target: THREE.Vector3, weight: number) {
  if (weight <= 0.001) return;
  upper.getWorldPosition(_a); lower.getWorldPosition(_b); hand.getWorldPosition(_c);
  const l1 = _a.distanceTo(_b), l2 = _b.distanceTo(_c);
  _t.lerpVectors(_c, target, Math.min(1, weight));
  const d = THREE.MathUtils.clamp(_a.distanceTo(_t), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  // 1. the elbow: open or close it in the arm's own plane to the angle that spans d
  _u.subVectors(_a, _b); _v.subVectors(_c, _b);
  _n.crossVectors(_v, _u);
  if (_n.lengthSq() < 1e-10) _n.set(0, 1, 0).cross(_u);
  _n.normalize();
  const now = _u.angleTo(_v);
  const want = Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
  turnWorld(lower, _q.setFromAxisAngle(_n, now - want));
  // 2. the shoulder: swing the whole arm so the hand lies on the line to the target
  hand.getWorldPosition(_c);
  _u.subVectors(_c, _a).normalize(); _v.subVectors(_t, _a).normalize();
  turnWorld(upper, _q.setFromUnitVectors(_u, _v));
}

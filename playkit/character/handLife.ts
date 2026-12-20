/**
 * handLife.ts: living hands for rigs whose clips carry no finger animation (CMU walk/run mocap, the lender clips).
 *
 * Without it the fingers sit frozen in the bind pose whatever the body does. Real hands are never still: in a walk
 * they hang in a loose cascade (the pinky curls more than the index), in a run they close toward a loose fist, they
 * trail when the arm swings through and reverses, and a sword hand wraps the hilt. This layer adds that on top of the
 * bind pose, in each finger's own hinge frame (worked out once from the rig's bones, so it fits any rig with the
 * contract's finger names). A finger that a clip animates is left alone.
 */
import * as THREE from 'three/webgpu';

export type HandPose = 'relaxed' | 'fist' | 'katana' | 'open';

// degrees per joint (1, 2, 3): the hand's poses, same table as services/argilla/creature/meshRig.ts handGrips
const POSES: Record<HandPose, Record<string, [number, number, number]>> = {
  open: { Thumb: [0, 2, 2], Index: [2, 4, 2], Middle: [3, 5, 3], Ring: [4, 6, 3], Pinky: [5, 7, 4] },
  relaxed: { Thumb: [6, 10, 8], Index: [12, 18, 10], Middle: [16, 22, 12], Ring: [20, 26, 14], Pinky: [24, 30, 16] },
  fist: { Thumb: [26, 44, 38], Index: [86, 96, 62], Middle: [88, 98, 62], Ring: [90, 98, 60], Pinky: [92, 98, 58] },
  katana: { Thumb: [18, 32, 28], Index: [48, 72, 42], Middle: [58, 80, 44], Ring: [64, 84, 44], Pinky: [70, 86, 44] },
};
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;
const D2R = Math.PI / 180;

interface Joint { bone: THREE.Object3D; bind: THREE.Quaternion; axis: THREE.Vector3; last: THREE.Quaternion }
interface Finger { name: string; joints: Joint[]; curl: number; vel: number; freq: number; phase: number }
interface Hand { side: 'Left' | 'Right'; bone: THREE.Object3D; palm: THREE.Vector3; fingers: Finger[]; prev: THREE.Vector3; vel: THREE.Vector3; acc: THREE.Vector3; seen: boolean; pose: HandPose; mix: number }

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Quaternion(), _wq = new THREE.Quaternion();

export class HandLife {
  readonly hands: Hand[] = [];
  private clock = 0;

  constructor(model: THREE.Object3D, find: (name: string) => THREE.Object3D | undefined) {
    model.updateMatrixWorld(true);
    const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
    for (const side of ['Left', 'Right'] as const) {
      const hand = find(`${side}Hand`);
      const idx = find(`${side}HandIndex1`), pky = find(`${side}HandPinky1`), mid = find(`${side}HandMiddle1`);
      if (!hand || !idx || !pky || !mid) continue;
      // palm normal from the hand's own anatomy (index side forward), so it holds in any pose the rig is in
      const across = _a.copy(wp(idx)).sub(wp(pky));
      const along = _b.copy(wp(mid)).sub(wp(hand));
      const n = (side === 'Right' ? _n.crossVectors(across, along) : _n.crossVectors(along, across)).normalize().clone();
      const fingers: Finger[] = [];
      FINGERS.forEach((f, fi) => {
        const js = [1, 2, 3].map((k) => find(`${side}Hand${f}${k}`)).filter((o): o is THREE.Object3D => !!o);
        if (js.length < 2 || !js[0].parent) return;
        const d = _c.copy(wp(js[1])).sub(wp(js[0])).normalize();
        const axisW = new THREE.Vector3().crossVectors(d, n).normalize(); // positive turn = toward the palm
        const joints = js.map((bone) => {
          bone.parent!.getWorldQuaternion(_wq);
          return { bone, bind: bone.quaternion.clone(), axis: axisW.clone().applyQuaternion(_wq.invert()).normalize(), last: bone.quaternion.clone() };
        });
        fingers.push({ name: f, joints, curl: 0, vel: 0, freq: 15 - fi * 1.2, phase: fi * 1.3 + (side === 'Left' ? 0.7 : 0) });
      });
      const palm = n.clone().applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize(); // in the hand's frame
      if (fingers.length) this.hands.push({ side, bone: hand, palm, fingers, prev: wp(hand), vel: new THREE.Vector3(), acc: new THREE.Vector3(), seen: false, pose: 'relaxed', mix: 0 });
    }
  }

  /** What the hand holds: 'katana' wraps the hilt, 'fist' for a punch or a guard, 'relaxed' lets the body drive it. */
  setPose(side: 'Left' | 'Right', pose: HandPose) { const h = this.hands.find((x) => x.side === side); if (h) h.pose = pose; }

  update(dt: number) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 1 / 20);
    this.clock += dt;
    for (const h of this.hands) {
      // the hand's travel: speed closes it toward a loose fist (a runner's hand), its swing makes the fingers trail
      const p = h.bone.getWorldPosition(_a);
      if (h.seen) {
        const v = _b.copy(p).sub(h.prev).divideScalar(dt);
        if (v.lengthSq() > 400) v.set(0, 0, 0); // a teleport, not a swing
        h.acc.lerp(_c.copy(v).sub(h.vel).divideScalar(dt), 1 - Math.exp(-dt * 20));
        h.vel.lerp(v, 1 - Math.exp(-dt * 10));
      }
      h.prev.copy(p); h.seen = true;
      // palm normal now, for the trail: a hand swung toward the palm side leaves its fingers open, and the reverse
      const palmW = _n.copy(h.palm).applyQuaternion(h.bone.getWorldQuaternion(_wq));
      const push = h.acc.dot(palmW);
      const speed = h.vel.length();
      const held = h.pose === 'relaxed' ? 0 : 1;
      h.mix += (held - h.mix) * (1 - Math.exp(-dt * 14));
      const fistK = THREE.MathUtils.clamp((speed - 1.4) / 3.2, 0, 0.42); // walking ~1 m/s at the hand: relaxed; sprint: loose fist
      for (const f of h.fingers) {
        // trail: the swing's acceleration across the fingers, a few degrees of lag, more toward the pinky
        const trail = THREE.MathUtils.clamp(-push * 0.2, -10, 10) * (0.7 + 0.1 * h.fingers.indexOf(f));
        const breathe = Math.sin(this.clock * 0.9 + f.phase) * 1.5;
        const target = trail + breathe; // degrees added to the pose blend below
        // a damped spring per finger (fingers settle at slightly different rates: they never move as one block)
        const k = f.freq * f.freq, c = 2 * 0.55 * f.freq;
        f.vel += (k * (target - f.curl) - c * f.vel) * dt;
        f.curl += f.vel * dt;
        const relaxed = POSES.relaxed[f.name], fist = POSES.fist[f.name], hold = POSES[h.pose][f.name];
        f.joints.forEach((j, ji) => {
          // a clip that animates this finger owns it
          if (j.bone.quaternion.angleTo(j.last) > 1e-3 && j.bone.quaternion.angleTo(j.bind) > 1e-3) { j.last.copy(j.bone.quaternion); return; }
          const base = relaxed[ji] + (fist[ji] - relaxed[ji]) * fistK;
          const deg = base + (hold[ji] - base) * h.mix + f.curl * (ji === 0 ? 1 : 0.6);
          j.bone.quaternion.copy(_q.setFromAxisAngle(j.axis, deg * D2R)).multiply(j.bind);
          j.last.copy(j.bone.quaternion);
        });
      }
    }
  }
}

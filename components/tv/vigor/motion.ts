// Channel 8.8 Vigor — code-driven exercise motion on the Plajah body contract skeleton.
//
// Every pose: reset to rest, turn the torso, put the body where it belongs (the skeleton root moves, since the
// poser only rotates bones), then plant feet and hands with two-bone IK in studio space (y up, floor at 0,
// the presenter facing +Z). An exercise with a recorded clip (services/vigor/mocap.ts) plays that instead.

import * as THREE from 'three';
import type { ContractPoser } from '../../../playkit/avatar/avatarPoser';
import { repDepth, type ExerciseId } from '../../../services/vigor/exercises';
import { F, MOCAP, sampleClip } from '../../../services/vigor/mocap';

type Side = 'left' | 'right';
const SIDES: [Side, number][] = [['left', 1], ['right', -1]];   // left is +X
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mix = THREE.MathUtils.lerp;

export const FLOOR_MOVES: ReadonlySet<ExerciseId> = new Set(['glute-bridge', 'knee-push-up', 'push-up', 'bird-dog', 'plank']);

export interface MotionInput {
  /** reps done as a fraction, e.g. 2.5 is half way through the third rep */
  reps: number;
  /** seconds since the segment began */
  t: number;
}

export class ExerciseMotion {
  private hip: THREE.Vector3;
  private ankle: Record<Side, THREE.Vector3>;
  private toe: Record<Side, THREE.Vector3>;
  private shoulderW: number;
  private ankleToShoulder: number;
  private kneeToShoulder: number;
  private chestToHip: number;
  private thigh: number;
  private shin: number;
  private upperArm: number;
  private armLen: number;
  private R = new THREE.Quaternion();
  private Ri = new THREE.Quaternion();

  constructor(private root: THREE.Object3D, private poser: ContractPoser) {
    poser.begin();
    const p = (n: string) => poser.pos(n).clone();
    this.hip = p('hips');
    this.ankle = { left: p('leftFoot'), right: p('rightFoot') };
    this.toe = { left: p('leftToes'), right: p('rightToes') };
    this.shoulderW = Math.abs(p('leftUpperArm').x);
    this.ankleToShoulder = p('leftUpperArm').y - p('leftFoot').y;
    this.kneeToShoulder = p('leftUpperArm').y - p('leftLowerLeg').y;
    this.chestToHip = p('upperChest').y - this.hip.y;
    this.thigh = p('leftUpperLeg').distanceTo(p('leftLowerLeg'));
    this.shin = p('leftLowerLeg').distanceTo(p('leftFoot'));
    this.upperArm = p('leftUpperArm').distanceTo(p('leftLowerArm'));
    this.armLen = this.upperArm + p('leftLowerArm').distanceTo(p('leftHand'));
  }

  /** seat height and depth for the chair under a chair squat */
  get bench(): { height: number; z: number } {
    return { height: Math.max(0.3, this.hip.y - this.leg * 0.34 - 0.12), z: -0.3 };
  }
  private get leg() { return this.thigh + this.shin; }

  private begin(): void {
    this.poser.begin();
    this.R.identity(); this.Ri.identity();
    this.root.quaternion.identity();
    this.root.position.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
  }

  /** move the whole body so `anchor` (root space) lands at `at` (studio space), tipped by `pitch` about X */
  private place(anchor: THREE.Vector3, at: THREE.Vector3, pitch = 0): void {
    this.R.setFromAxisAngle(X, pitch);
    this.Ri.copy(this.R).invert();
    this.root.quaternion.copy(this.R);
    this.root.position.copy(at).sub(anchor.clone().applyQuaternion(this.R));
    this.root.updateMatrixWorld(true);
  }
  private local(w: THREE.Vector3): THREE.Vector3 { return w.clone().sub(this.root.position).applyQuaternion(this.Ri); }
  private dir(d: THREE.Vector3): THREE.Vector3 { return d.clone().applyQuaternion(this.Ri); }

  /** point one bone segment along a studio-space direction */
  private point(bone: string, child: string, d: THREE.Vector3): void {
    this.poser.aim(bone, child, this.poser.pos(bone).add(this.dir(d).normalize()));
  }
  private arm(side: Side, upper: THREE.Vector3, fore = upper): void {
    this.point(`${side}UpperArm`, `${side}LowerArm`, upper);
    this.point(`${side}LowerArm`, `${side}Hand`, fore);
  }
  private hand(side: Side, target: THREE.Vector3, pole: THREE.Vector3): void {
    this.poser.ik(`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`, this.local(target), this.dir(pole));
  }
  /** ankle to `target`; the foot points from there toward `toeAt` (flat by default) */
  private foot(side: Side, target: THREE.Vector3, pole = v(0, 0, 1), toeAt?: THREE.Vector3): void {
    this.poser.ik(`${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`, this.local(target), this.dir(pole));
    const flat = this.toe[side].clone().sub(this.ankle[side]);
    this.point(`${side}Foot`, `${side}Toes`, toeAt ? toeAt.clone().sub(target) : flat);
  }
  private stance(side: Side, wide = 0, y = 0, z = 0): THREE.Vector3 {
    const a = this.ankle[side];
    return v(a.x + (side === 'left' ? wide : -wide), a.y + y, a.z + z);
  }
  private relaxed(swing = 0): void {
    for (const [side, s] of SIDES) this.arm(side, v(s * 0.16, -1, swing * s), v(s * 0.1, -1, swing * s + 0.18));
  }

  /** standing and talking */
  idle(t: number, talking: boolean): void {
    this.begin();
    this.poser.turn('spine', X, Math.sin(t * 1.6) * 0.012);
    this.relaxed();
    if (talking) {
      const g = Math.sin(t * 2.1) * 0.5 + 0.5;
      this.arm('right', v(-0.22, -1, 0.15), v(-0.15, -0.35 + g * 0.35, 1));
      this.poser.turn('head', X, Math.sin(t * 3.1) * 0.04);
      this.poser.turn('head', Z, Math.sin(t * 1.3) * 0.04);
    }
  }

  /** a frame of recorded motion (services/vigor/mocap.ts) put on this body */
  private recorded(frame: number[]): void {
    const at = (i: number) => v(frame[i], frame[i + 1], frame[i + 2]);
    // distances are in the performer's leg lengths, up from the floor under their ankles
    const floor = this.ankle.left.y;
    const pos = (i: number) => at(i).multiplyScalar(this.leg).add(v(0, floor, 0));
    const torso = at(F.torso);
    this.poser.turn('hips', X, Math.atan2(torso.z, torso.y) * 0.45);
    this.point('spine', 'neck', torso);
    this.point('neck', 'head', at(F.head).lerp(v(0, 1, 0), 0.5));
    // the clip's hip is the point between the two hip joints
    this.place(this.poser.pos('leftUpperLeg').add(this.poser.pos('rightUpperLeg')).multiplyScalar(0.5), pos(F.hip));
    for (const [side, ankleAt, kneeAt, upper, fore] of [
      ['left', F.lAnkle, F.lKnee, F.lUpperArm, F.lForeArm], ['right', F.rAnkle, F.rKnee, F.rUpperArm, F.rForeArm],
    ] as const) {
      const s = side === 'left' ? 1 : -1;
      const ankle = pos(ankleAt);
      // never narrower than this body's own stance
      ankle.x = s * Math.max(s * ankle.x, Math.abs(this.ankle[side].x));
      // a coached knee tracks over the foot, never inside the line to it
      const knee = at(kneeAt);
      const out = THREE.MathUtils.clamp((s * ankle.x - this.shoulderW * 0.5) * 0.6, 0.12, 0.3);
      knee.x = s * Math.max(s * knee.x, out);
      // a foot off the floor points its toes down
      const air = Math.min(1, Math.max(0, (ankle.y - floor) / 0.12));
      const toe = this.toe[side].clone().sub(this.ankle[side]).add(v(0, -0.08 * air, 0));
      this.foot(side, ankle, knee, ankle.clone().add(toe));
      this.arm(side, at(upper), at(fore));
    }
  }

  exercise(id: ExerciseId, m: MotionInput): void {
    this.begin();
    const clip = MOCAP[id];
    if (clip) return this.recorded(sampleClip(clip, m.reps));
    const phase = m.reps % 1, odd = Math.floor(m.reps) % 2;
    const d = repDepth(phase);
    const swing = Math.sin(Math.PI * phase);
    const H = this.hip.y;

    switch (id) {
      case 'march': {
        const up: Side = odd ? 'right' : 'left';
        this.place(this.hip, v(0, H + swing * 0.015, 0));
        for (const [side, s] of SIDES) {
          const lift = side === up ? swing : 0;
          this.foot(side, this.stance(side, 0, lift * 0.32, lift * 0.14), v(0, 0, 1));
          const fwd = (side === up ? -1 : 1) * swing * 0.7;
          this.arm(side, v(s * 0.14, -1, fwd), v(s * 0.08, -0.7, fwd + 0.5));
        }
        return;
      }
      case 'jacks': {
        const spread = (1 - Math.cos(phase * Math.PI * 2)) / 2;
        const hop = Math.abs(Math.sin(phase * Math.PI * 2)) * 0.09;
        this.place(this.hip, v(0, H + hop - 0.02 - spread * 0.04, 0));
        const a = -1.3 + spread * 2.7;
        for (const [side, s] of SIDES) {
          this.foot(side, this.stance(side, spread * 0.26, hop));
          this.arm(side, v(s * Math.cos(a), Math.sin(a), 0.02));
        }
        return;
      }
      case 'arm-circles': {
        this.place(this.hip, v(0, H, 0));
        const a = phase * Math.PI * 2;
        for (const [side, s] of SIDES) {
          this.foot(side, this.stance(side, 0.04));
          this.arm(side, v(s, Math.sin(a) * 0.22, Math.cos(a) * 0.22));
        }
        return;
      }
      case 'squat':
      case 'chair-squat': {
        const chair = id === 'chair-squat';
        const drop = d * this.leg * (chair ? 0.34 : 0.44);
        this.poser.turn('hips', X, d * 0.28);
        this.poser.turn('spine', X, d * (chair ? 0.22 : 0.34));
        this.poser.turn('neck', X, -d * 0.35);
        this.place(this.poser.pos('hips'), v(0, H - drop - 0.01, -d * 0.28));
        const a = d * 1.5;
        for (const [side, s] of SIDES) {
          this.foot(side, this.stance(side, 0.06), v(s * 0.22, 0, 1));
          this.arm(side, v(s * 0.12, -Math.cos(a), Math.sin(a) + 0.05), v(s * 0.02, -Math.cos(a), Math.sin(a) + 0.12));
        }
        return;
      }
      case 'reverse-lunge': {
        const back: Side = odd ? 'left' : 'right';
        this.poser.turn('spine', X, d * 0.1);
        this.place(this.poser.pos('hips'), v(0, H - d * this.leg * 0.4 - 0.01, -d * 0.33));
        for (const [side, s] of SIDES) {
          if (side === back) {
            const at = this.stance(side, 0.03, d * 0.11 + Math.sin(Math.PI * d) * 0.07, -d * 0.75);
            this.foot(side, at, v(0, -0.4, 1), v(at.x, this.ankle[side].y - 0.09, at.z + 0.09 + (1 - d) * 0.12));
          } else this.foot(side, this.stance(side, 0.03), v(s * 0.05, 0, 1));
          this.arm(side, v(s * 0.2, -1, 0.05), v(-s * 0.25, -0.2, 0.9));
        }
        return;
      }
      case 'calf-raise': {
        const rise = d * 0.09;
        this.place(this.hip, v(0, H + rise, rise * 0.4));
        for (const [side] of SIDES) {
          const flatToe = this.toe[side].clone();
          this.foot(side, this.stance(side, 0, rise, rise * 0.4), v(0, 0, 1), flatToe);
        }
        this.relaxed();
        return;
      }
      case 'hip-hinge': {
        const lean = d * 1.15;
        this.poser.turn('hips', X, lean);
        this.poser.turn('neck', X, -d * 0.25);
        this.place(this.poser.pos('hips'), v(0, H - d * 0.07 - 0.01, -d * 0.24));
        for (const [side, s] of SIDES) this.foot(side, this.stance(side, 0.04));
        const chest = this.poser.pos('upperChest');
        const front = v(0, -Math.sin(lean), Math.cos(lean)).multiplyScalar(0.16);
        for (const [side, s] of SIDES) this.poser.ik(`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`, chest.clone().add(front).add(v(s * 0.05, 0, 0)), v(s, -0.6, 0));
        return;
      }
      case 'side-reach': {
        const up: Side = odd ? 'right' : 'left';
        const s0 = up === 'left' ? 1 : -1;
        this.poser.turn('spine', Z, s0 * d * 0.2);
        this.poser.turn('chest', Z, s0 * d * 0.16);
        this.place(this.hip, v(0, H, 0));
        for (const [side, s] of SIDES) {
          this.foot(side, this.stance(side, 0.07));
          if (side === up) this.arm(side, v(s * mix(0.3, -0.35, d), mix(-1, 1, Math.min(1, d * 1.6)), 0.05));
          else this.arm(side, v(s * 0.14, -1, 0.04));
        }
        return;
      }
      case 'forward-fold': {
        const k = THREE.MathUtils.smoothstep(m.t, 0, 4);
        this.poser.turn('hips', X, k * 1.2);
        this.poser.turn('spine', X, k * 0.45);
        this.poser.turn('chest', X, k * 0.35);
        this.poser.turn('neck', X, k * 0.3);
        this.place(this.poser.pos('hips'), v(0, H - k * 0.08 - 0.01, -k * 0.2));
        for (const [side, s] of SIDES) { this.foot(side, this.stance(side, 0.04)); this.arm(side, v(s * 0.08, -1, 0.1)); }
        return;
      }
      case 'glute-bridge': {
        const beta = d * 0.42;
        this.poser.turn('neck', X, beta * 0.8);
        const shoulders = v(0, 0.15, -0.25);
        this.place(this.poser.pos('upperChest'), shoulders, -Math.PI / 2 - beta);
        const hipZ = shoulders.z + this.chestToHip;
        for (const [side, s] of SIDES) {
          const at = v(this.ankle[side].x + s * 0.03, 0.09, hipZ + this.thigh * 0.62);
          this.foot(side, at, v(0, 1, 0), at.clone().add(v(0, -0.07, 0.13)));
          this.arm(side, v(s * 0.2, -0.12, 1), v(s * 0.05, -0.02, 1));
        }
        return;
      }
      case 'push-up':
      case 'knee-push-up':
      case 'plank': {
        const knees = id === 'knee-push-up';
        const plank = id === 'plank';
        const len = knees ? this.kneeToShoulder : this.ankleToShoulder;
        const base = knees ? v(0, 0.08, -len * 0.55) : v(0, 0.13, -len * 0.55);
        const topY = plank ? this.upperArm + 0.06 : this.armLen * 0.96 + 0.05;
        const y = plank ? topY + Math.sin(m.t * 1.7) * 0.004 : mix(topY, 0.2, d);
        const lift = Math.asin(THREE.MathUtils.clamp((y - base.y) / len, 0, 0.9));
        const liftTop = Math.asin(THREE.MathUtils.clamp((topY - base.y) / len, 0, 0.9));
        const anchor = knees ? this.poser.pos('leftLowerLeg').setX(0) : this.poser.pos('leftFoot').setX(0);
        this.poser.turn('neck', X, -0.3);
        this.place(anchor, base, Math.PI / 2 - lift);
        const shoulderZ = base.z + Math.cos(liftTop) * len;
        for (const [side, s] of SIDES) {
          const x = s * (this.shoulderW + (plank ? 0 : 0.06));
          if (plank) {
            this.arm(side, v(0, -1, 0.02), v(-s * 0.05, 0, 1));
          } else {
            this.hand(side, v(x, 0.05, shoulderZ), v(s * 0.55, 0.1, -1));
            this.point(`${side}Hand`, `${side}MiddleProximal`, v(0, -0.05, 1));
          }
          if (knees) this.point(`${side}LowerLeg`, `${side}Foot`, v(0, 0.6, -1));
          else this.point(`${side}Foot`, `${side}Toes`, v(0, -1, 0.15));
        }
        return;
      }
      case 'bird-dog': {
        const armSide: Side = odd ? 'right' : 'left';
        const hips = v(0, this.thigh + 0.08, -0.3);
        this.poser.turn('neck', X, -0.35);
        this.place(this.hip, hips, Math.PI / 2);
        const a = d * Math.PI / 2;
        for (const [side, s] of SIDES) {
          const reachLeg = side !== armSide;
          const k = reachLeg ? d : 0;
          this.point(`${side}UpperLeg`, `${side}LowerLeg`, v(0, -1 + k * 1.02, -k - 0.02));
          this.point(`${side}LowerLeg`, `${side}Foot`, v(0, k * 0.04, -1));
          if (side === armSide && d > 0.02) this.arm(side, v(s * 0.06, -Math.cos(a), Math.sin(a)));
          else {
            const shoulder = this.poser.pos(`${side}UpperArm`).applyQuaternion(this.R).add(this.root.position);
            this.hand(side, v(shoulder.x, 0.06, shoulder.z), v(s * 0.2, 0, -1));
          }
        }
        return;
      }
    }
  }
}

/**
 * faceDriver.ts — runs an avatar's face (three.js side of playkit/head/faceRig.ts).
 *
 * One driver per avatar. Whatever asks the face to do something — an expression, a solved performance, later a
 * camera — sets it here; every frame the driver adds the face's own life (blinks, the eyes' small jumps), puts the
 * request through the rig's rules, and writes the result: blend-shape weights on every mesh that carries the face's
 * shapes, the two eye bones turned to the gaze (about the eyeball's own centre, wherever a likeness has put it),
 * and for a performance the head's own small turns on top of whatever the body is doing.
 */
import * as THREE from 'three';
import { decodePerformance, rigPose, samplePerformance, type FaceSample, type Gaze, type Performance, type PerformanceData } from '../head/faceRig';
import { FaceMuscles } from '../head/faceMuscles';

interface EyeRig { bone: THREE.Bone; rest: THREE.Quaternion; bind: THREE.Quaternion; parentBind: THREE.Quaternion; pivot: THREE.Vector3; mesh: THREE.Mesh | null; moved: THREE.Vector3; expect: THREE.Vector3 }

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();

export class FaceDriver {
  /** the expression asked for (channel → 0…1); the face eases to it */
  expression: Record<string, number> = {};
  /** a point in the world the eyes hold (a camera, a face); null = straight ahead */
  lookAt: THREE.Vector3 | null = null;
  /** blinks and the eyes' small jumps (a performance brings its own) */
  life = true;
  /** seconds into the performance that is playing */
  time = 0;
  /** how fast the performance runs (0 holds it at `time`, for scrubbing) */
  rate = 1;
  /** effort, 0…1: a hard run or a fight brings blood to the face (the game sets it) */
  exertion = 0;
  /** the blood in the face now: −1 pale … +1 flushed */
  flush = 0;

  private eyes: EyeRig[] = [];
  private head: { bone: THREE.Bone; bind: THREE.Quaternion; inverse: THREE.Matrix4; base: THREE.Quaternion; set: THREE.Quaternion } | null = null;
  private want: Record<string, number> = {};
  /** how the face gets from one expression to the next (faceMuscles.ts) */
  readonly muscles = new FaceMuscles(1, Math.random() < 0.5 ? 1 : -1);
  private out: Record<string, number> = {};
  private applied = new Set<string>();
  private gaze: Gaze = { yaw: 0, pitch: 0 };
  private perf: PerformanceData | null = null;
  private loop = true;
  private sample: FaceSample = { channels: {}, head: [0, 0, 0], gaze: { yaw: 0, pitch: 0 } };
  private blinkAt = 1.5 + Math.random() * 2; private blinkT = -1; private blinkAsym = 0.011;
  private jumpAt = 0.6; private jump = { yaw: 0, pitch: 0 }; private jumpTarget = { yaw: 0, pitch: 0 };
  private prevGazeYaw = 0; private clock = 0;

  constructor(root: THREE.Object3D, private meshes: () => THREE.Mesh[]) {
    let skinned: THREE.SkinnedMesh | null = null; const eyeMeshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && !skinned && m.skeleton.bones.some((b) => b.name.toLowerCase() === 'head')) skinned = m;
      if ((o as THREE.Mesh).isMesh && /^Eye/.test(o.name + (o.parent?.name ?? ''))) eyeMeshes.push(o as THREE.Mesh);
    });
    if (!skinned) return;
    const sk = (skinned as THREE.SkinnedMesh).skeleton;
    const bindOf = (b: THREE.Object3D | null): { q: THREE.Quaternion; p: THREE.Vector3; inv: THREE.Matrix4 } | null => {
      const i = b ? sk.bones.indexOf(b as THREE.Bone) : -1;
      if (i < 0) return null;
      const q = new THREE.Quaternion(), p = new THREE.Vector3();
      _m.copy(sk.boneInverses[i]).invert().decompose(p, q, _s);
      return { q, p, inv: sk.boneInverses[i].clone() };
    };
    for (const [name, side] of [['leftEye', 'Left'], ['rightEye', 'Right']] as const) {
      const bone = sk.bones.find((b) => b.name.toLowerCase() === name.toLowerCase()), bind = bindOf(bone ?? null);
      if (!bone || !bind) continue;
      this.eyes.push({ bone, rest: bone.quaternion.clone(), bind: bind.q, parentBind: bindOf(bone.parent)?.q ?? new THREE.Quaternion(), pivot: bind.p,
        mesh: eyeMeshes.find((m) => new RegExp(side).test(m.name + (m.parent?.name ?? ''))) ?? null, moved: new THREE.Vector3(), expect: new THREE.Vector3(NaN, 0, 0) });
    }
    const hb = sk.bones.find((b) => b.name.toLowerCase() === 'head'), hbind = bindOf(hb ?? null);
    if (hb && hbind) this.head = { bone: hb, bind: hbind.q, inverse: hbind.inv, base: hb.quaternion.clone(), set: new THREE.Quaternion(NaN, 0, 0, 1) };
  }

  /** Play a solved performance (null stops it and returns to the expression). */
  play(p: Performance | PerformanceData | null, loop = true): void {
    this.perf = p ? ('w' in p && typeof p.w === 'string' ? decodePerformance(p as Performance) : (p as PerformanceData)) : null;
    this.loop = loop; this.time = 0;
    if (!p) { this.sample.head = [0, 0, 0]; this.sample.gaze = { yaw: 0, pitch: 0 }; }
  }
  get playing(): boolean { return !!this.perf && (this.loop || this.time < this.perf.n / this.perf.fps); }
  get duration(): number { return this.perf ? this.perf.n / this.perf.fps : 0; }

  /** where the likeness has put this eyeball, from the bone's pivot (bind space) */
  private eyeOffset(e: EyeRig, out: THREE.Vector3): THREE.Vector3 {
    const mv = e.mesh?.userData.eyeMove as [number, number, number] | undefined;
    if (mv) out.set(mv[0], mv[1], mv[2]); else out.set(0, 0, 0);
    return out;
  }

  update(dt: number, snap = false): void {
    this.clock += dt;
    const playing = this.playing;
    // what is asked
    let headTurn: [number, number, number] | null = null; const gaze = { yaw: 0, pitch: 0 };
    if (playing) {
      this.time += dt * this.rate;
      samplePerformance(this.perf!, this.time, this.sample, this.loop);
      for (const k of Object.keys(this.want)) if (!(k in this.sample.channels)) delete this.want[k];
      Object.assign(this.want, this.sample.channels);
      headTurn = this.sample.head; gaze.yaw = this.sample.gaze.yaw; gaze.pitch = this.sample.gaze.pitch;
    } else {
      if (snap) { this.muscles.reset(); for (const n in this.want) delete this.want[n]; for (const n in this.expression) if (this.expression[n] > 0.002) this.want[n] = this.expression[n]; }
      else this.muscles.step(this.want, this.expression, dt);
    }
    // the eyes hold a point in the world, as far as eyes turn
    if (this.lookAt && this.head && this.eyes.length) {
      _m.multiplyMatrices(this.head.bone.matrixWorld, this.head.inverse).invert();          // world → the head as it was bound
      _v.copy(this.lookAt).applyMatrix4(_m);
      const mid = _s.set(0, 0, 0); for (const e of this.eyes) mid.addScaledVector(e.pivot, 1 / this.eyes.length);
      _v.sub(mid);
      const yaw = Math.atan2(_v.x, _v.z), pitch = Math.atan2(_v.y, Math.hypot(_v.x, _v.z));
      const hold = THREE.MathUtils.clamp(2.2 - Math.abs(yaw) / 0.45, 0, 1);                    // past what eyes reach they let go
      // Clamp lookAt eye turn to realistic socket range (±19.5° yaw) so sharp camera cuts never swing sclera past the canthus
      gaze.yaw += THREE.MathUtils.clamp(yaw * hold, -0.34, 0.34);
      gaze.pitch += THREE.MathUtils.clamp(pitch * hold, -0.28, 0.24);
    }
    // MetaHuman physiological life: ballistic micro-saccades + gaze-shift reflex blinks + natural 11 ms lid asymmetry + quiet breath micro-life
    const ask: Record<string, number> = { ...this.want };
    if (!playing && !snap && this.muscles.stick > 0.002) ask.mouthClose = Math.min(1, (ask.mouthClose ?? 0) + this.muscles.stick);
    if (this.life && !playing && !snap) {
      // Ballistic fixation saccades (triangle scan between viewer's left eye, right eye, and bridge + subtle fixation drift)
      if (this.clock > this.jumpAt) {
        this.jumpAt = this.clock + 0.45 + Math.random() * 1.9;
        const r = Math.random();
        if (r < 0.36) { this.jumpTarget.yaw = -0.028 + (Math.random() - 0.5) * 0.012; this.jumpTarget.pitch = 0.008 + (Math.random() - 0.5) * 0.012; }
        else if (r < 0.72) { this.jumpTarget.yaw = 0.028 + (Math.random() - 0.5) * 0.012; this.jumpTarget.pitch = 0.008 + (Math.random() - 0.5) * 0.012; }
        else { this.jumpTarget.yaw = (Math.random() - 0.5) * 0.055; this.jumpTarget.pitch = -0.012 + (Math.random() - 0.5) * 0.026; }
      }
      // Saccades snap fast (~45 ms ballistic velocity) with tiny organic ocular micro-drift underneath
      const kSac = 1 - Math.exp(-dt * 42);
      this.jump.yaw += (this.jumpTarget.yaw - this.jump.yaw) * kSac;
      this.jump.pitch += (this.jumpTarget.pitch - this.jump.pitch) * kSac;
      const microDriftYaw = Math.sin(this.clock * 1.13) * 0.0045 + Math.sin(this.clock * 2.71) * 0.0025;
      const microDriftPitch = Math.sin(this.clock * 0.89 + 1.1) * 0.0035;
      gaze.yaw += this.jump.yaw + microDriftYaw;
      gaze.pitch += this.jump.pitch + microDriftPitch;

      // Reflex blink triggered on rapid large gaze shifts (> 0.15 rad) as well as natural periodic blink timer
      const yawShift = Math.abs(gaze.yaw - this.prevGazeYaw);
      this.prevGazeYaw = gaze.yaw;
      if (this.blinkT < 0 && (this.clock > this.blinkAt || (yawShift > 0.15 && this.clock > this.blinkAt - 1.6))) {
        this.blinkT = 0;
        this.blinkAsym = (Math.random() < 0.5 ? 1 : -1) * (0.008 + Math.random() * 0.006);
      }
      if (this.blinkT >= 0) {
        this.blinkT += dt;
        const evalBlink = (t: number) => {
          if (t <= 0) return 0;
          const b = t < 0.065 ? t / 0.065 : t < 0.095 ? 1 : Math.max(0, 1 - (t - 0.095) / 0.155); // fast 65 ms snap shut, smooth 155 ms spring open
          return b * b * (3 - 2 * b);
        };
        const lidL = evalBlink(this.blinkT);
        const lidR = evalBlink(this.blinkT - this.blinkAsym);
        ask.eyeBlinkLeft = Math.max(ask.eyeBlinkLeft ?? 0, lidL);
        ask.eyeBlinkRight = Math.max(ask.eyeBlinkRight ?? 0, lidR);
        // Subtle lower-lid cheek micro-engagement during full blink closure
        const blinkPeak = Math.min(lidL, lidR);
        if (blinkPeak > 0.4) {
          ask.cheekSquintLeft = Math.max(ask.cheekSquintLeft ?? 0, (blinkPeak - 0.4) * 0.12);
          ask.cheekSquintRight = Math.max(ask.cheekSquintRight ?? 0, (blinkPeak - 0.4) * 0.12);
        }
        if (this.blinkT >= 0.27) {
          this.blinkT = -1;
          this.blinkAt = this.clock + (Math.random() < 0.14 ? 0.22 : 2.2 + Math.random() * 3.8);
        }
      }

      // Quiet breathing & facial micro-life: prevents frozen wax-statue stillness between expressions
      const breathPhase = 0.5 + 0.5 * Math.sin(this.clock * 1.45);
      const browMicro = 0.018 * (0.5 + 0.5 * Math.sin(this.clock * 0.52 + 0.8));
      ask.browInnerUp = Math.max(ask.browInnerUp ?? 0, browMicro + breathPhase * 0.012);
      ask.eyeSquintLeft = Math.max(ask.eyeSquintLeft ?? 0, 0.018 * breathPhase);
      ask.eyeSquintRight = Math.max(ask.eyeSquintRight ?? 0, 0.018 * breathPhase);
    }
    const k = snap || playing ? 1 : 1 - Math.exp(-dt * 38);
    this.gaze.yaw += (gaze.yaw - this.gaze.yaw) * k; this.gaze.pitch += (gaze.pitch - this.gaze.pitch) * k;
    const g = rigPose(ask, this.gaze, this.out);

    // blend shapes
    const meshes = this.meshes();
    for (const n of this.applied) if (!(n in this.out)) { this.setShape(meshes, n, 0); this.applied.delete(n); }
    for (const [n, v] of Object.entries(this.out)) { this.setShape(meshes, n, v); this.applied.add(n); }
    // the skin's creases, as deep as their muscles pull (skinMaterial.ts WRINKLES)
    const o = (n: string): number => this.out[n] ?? 0, cl = (v: number): number => Math.min(1, Math.max(0, v));
    // blood: anger and effort bring it to the face, fear takes it away; it comes in a second or two and leaves slower
    const fear = cl(o('browInnerUp') * (o('eyeWideLeft') + o('eyeWideRight')) / 2 * 1.3);
    const anger = cl((o('browDownLeft') + o('browDownRight')) / 2 * (0.4 + 0.6 * Math.max(o('noseSneerLeft'), o('noseSneerRight'), o('mouthPressLeft'), o('mouthPressRight'), o('mouthFrownLeft'))));
    const bloodWant = Math.min(1, Math.max(-1, 0.9 * anger * (1 - fear) - 0.85 * fear + this.exertion));
    this.flush += (bloodWant - this.flush) * (snap ? 1 : 1 - Math.exp(-dt * (Math.abs(bloodWant) > Math.abs(this.flush) ? 1.1 : 0.4)));
    for (const m of meshes) {
      const live = m.userData.living as { wrinkle?: number[]; blood?: number } | undefined;                    // a cast on one shared shader keeps its own numbers (livingCast.ts)
      if (live?.wrinkle) live.blood = this.flush;
      const wr = live?.wrinkle ?? ((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material | undefined)?.userData?.wrinkle?.value as number[] | undefined;
      if (!wr) continue;
      wr[0] = cl(Math.max(o('browInnerUp'), (o('browOuterUpLeft') + o('browOuterUpRight')) / 2));
      wr[1] = cl((o('browDownLeft') + o('browDownRight')) / 2);
      wr[2] = cl(o('eyeSquintLeft') * 0.7 + o('cheekSquintLeft') * 0.6 + o('mouthSmileLeft') * 0.5);
      wr[3] = cl(o('eyeSquintRight') * 0.7 + o('cheekSquintRight') * 0.6 + o('mouthSmileRight') * 0.5);
      wr[4] = cl(o('mouthSmileLeft') * 0.8 + o('noseSneerLeft') * 0.6);
      wr[5] = cl(o('mouthSmileRight') * 0.8 + o('noseSneerRight') * 0.6);
      const blood = (Array.isArray(m.material) ? m.material[0] : m.material).userData.blood as { value: number } | undefined;
      if (blood) blood.value = this.flush;
    }

    // eyes: turned in the head's own frame, about the ball's centre
    _e.set(-g.pitch, g.yaw, 0, 'YXZ'); const turn = _q2.setFromEuler(_e);
    for (const e of this.eyes) {
      e.bone.quaternion.copy(e.rest).multiply(_q.copy(e.bind).invert()).multiply(turn).multiply(e.bind);
      const gz = (e.mesh?.material as THREE.Material | undefined)?.userData?.gaze?.value as THREE.Vector4 | undefined;   // the lids' shade stays with the socket (eyeMaterial)
      const live = e.mesh?.userData.living as { gaze?: number[] } | undefined; if (live?.gaze) turn.toArray(live.gaze);
      if (typeof gz?.set === 'function') gz.set(turn.x, turn.y, turn.z, turn.w);   // a loaded GLB carries it as plain extras numbers, not the live uniform
      const base = e.bone.position.equals(e.expect) ? e.bone.position.sub(e.moved) : e.bone.position;   // someone re-fitted the skeleton: start from where they put it
      this.eyeOffset(e, _v); e.moved.copy(_v).sub(_v.applyQuaternion(turn));                 // o − Q·o: keeps the centre still
      e.moved.applyQuaternion(_q.copy(e.parentBind).invert());
      base.add(e.moved); e.expect.copy(base);
    }
    // the head's own turns in a performance, over the body's pose
    if (this.head) {
      const h = this.head;
      if (!h.bone.quaternion.equals(h.set)) h.base.copy(h.bone.quaternion);                  // the body re-posed the head
      if (headTurn) {
        _e.set(headTurn[1], headTurn[0], headTurn[2], 'YXZ');
        h.bone.quaternion.copy(h.base).multiply(_q.copy(h.bind).invert()).multiply(_q2.setFromEuler(_e)).multiply(h.bind);
      } else h.bone.quaternion.copy(h.base);
      h.set.copy(h.bone.quaternion);
    }
  }

  /** The face as it is being shown (after the rig's rules). */
  get shown(): Readonly<Record<string, number>> { return this.out; }

  private setShape(meshes: THREE.Mesh[], name: string, v: number): void {
    // shut means shut: on a fitted face the lids' shape stops a hair short, and a white line of eyeball showed in every blink
    if (name === 'mouthClose') v = Math.min(1, v * 2);                       // the kit's shape closes half the gap the jaw opens: no M, B or P ever met
    if (name.startsWith('eyeBlink')) v += 0.14 * Math.max(0, Math.min(1, (v - 0.7) / 0.3));
    for (const m of meshes) { const i = m.morphTargetDictionary?.[name]; if (i !== undefined && m.morphTargetInfluences) m.morphTargetInfluences[i] = v; }
  }

  /** Let go of the face and the bones (before the avatar is rebuilt or thrown away). */
  release(): void {
    const meshes = this.meshes();
    for (const n of this.applied) this.setShape(meshes, n, 0);
    this.applied.clear(); this.want = {};
    for (const e of this.eyes) { e.bone.quaternion.copy(e.rest); if (e.bone.position.equals(e.expect)) e.bone.position.sub(e.moved); e.moved.set(0, 0, 0); e.expect.set(NaN, 0, 0); }
    if (this.head && this.head.bone.quaternion.equals(this.head.set)) this.head.bone.quaternion.copy(this.head.base);
  }
}

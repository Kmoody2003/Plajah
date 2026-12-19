/**
 * poseMuscleFlex.ts — Live Pose-Space Muscle Flexing Engine for Plajah bodyContract avatars (WebGL & WebGPU).
 *
 * Mirrors `softBody.ts`'s zero-shader-hack relative morph architecture so BOTH the bare skin mesh AND
 * tight garments cut from the body (`o.userData.src`) bulge harmoniously together with zero poke-through:
 *   • Reads real-time skeleton bone rotations (elbows, shoulders, spine, hips, knees, ankles) against bind pose.
 *   • Computes anatomically coupled flexion activations across 8 bilateral/axial muscle groups:
 *       1. Left Biceps / Brachialis     (left elbow flexion + exertion)
 *       2. Right Biceps / Brachialis    (right elbow flexion + exertion)
 *       3. Deltoids & Upper Trapezius   (shoulder abduction/elevation + exertion)
 *       4. Pectorals & Rectus Abdominis (chest adduction, breath load, core brace)
 *       5. Latissimus Dorsi & Traps     (upper-back athletic engagement & posture pull)
 *       6. Left Quadriceps & Hamstring  (left knee/hip stride load + jump push)
 *       7. Right Quadriceps & Hamstring (right knee/hip stride load + jump push)
 *       8. Gastrocnemius / Calves       (bilateral plantarflexion, toe-off & athletic sprint)
 *   • Smoothly spring-damps muscle contractions every frame and scales amplitude cleanly with the
 *     character's `muscle` slider, `sculpt` definition, locomotion effort, and manual Flex / Exertion dial.
 */

import * as THREE from 'three';
import { REGION, type BodyMap } from './wardrobe/bodyMap';

export interface MuscleFlexTelemetry {
  bicepsL: number;
  bicepsR: number;
  deltoids: number;
  chestCore: number;
  backTraps: number;
  quadsL: number;
  quadsR: number;
  calves: number;
  overallFlex: number;
}

export interface MuscleFlexInput {
  elbowBendL: number; // radians 0..2.3
  elbowBendR: number;
  shoulderLiftL: number; // radians 0..2.2
  shoulderLiftR: number;
  kneeBendL: number; // radians 0..2.2
  kneeBendR: number;
  anklePush: number; // 0..1
  exertion: number; // 0..1
  manualFlex: number; // 0..1
  breathPhase?: number; // 0..1
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const gauss = (d2: number, s: number) => Math.exp(-d2 / (2 * s * s));

/** Pure anatomical joint-angle → muscle contraction solver (unit-testable without DOM/WebGL). */
export function computeMuscleFlexActivations(inp: MuscleFlexInput): MuscleFlexTelemetry {
  const ex = clamp(inp.exertion, 0, 1);
  const mf = clamp(inp.manualFlex, 0, 1);
  const baseTone = ex * 0.42 + mf * 0.78;

  // Biceps peak strongly as elbows flex (25°..135°)
  const bicepsL = clamp((inp.elbowBendL - 0.25) / 1.45 * (0.45 + 0.55 * Math.max(ex, mf, 0.35)) + baseTone * 0.65, 0, 1.25);
  const bicepsR = clamp((inp.elbowBendR - 0.25) / 1.45 * (0.45 + 0.55 * Math.max(ex, mf, 0.35)) + baseTone * 0.65, 0, 1.25);

  // Deltoids activate when arms abduct/raise from the relaxed hang
  const armLift = Math.max(inp.shoulderLiftL, inp.shoulderLiftR);
  const deltoids = clamp((armLift - 0.12) / 1.15 * 0.85 + baseTone * 0.72, 0, 1.25);

  // Pectorals + Rectus Abdominis (core bracing + breath expansion + exertion)
  const breath = (inp.breathPhase ?? 0.5) * 0.14;
  const chestCore = clamp(baseTone * 0.88 + breath + Math.min(inp.elbowBendL, inp.elbowBendR) * 0.16, 0, 1.25);

  // Lats & Trapezius (upper-back tension + arm elevation + effort)
  const backTraps = clamp(armLift * 0.35 + baseTone * 0.80, 0, 1.25);

  // Quadriceps engage during stance flexion, running knee drive & jump crouch
  const quadsL = clamp((inp.kneeBendL - 0.08) / 1.25 * 0.85 + baseTone * 0.72, 0, 1.25);
  const quadsR = clamp((inp.kneeBendR - 0.08) / 1.25 * 0.85 + baseTone * 0.72, 0, 1.25);

  // Calves (gastrocnemius) fire on toe-off plantarflexion, sprint push & exertion
  const calves = clamp(inp.anklePush * 0.85 + Math.max(inp.kneeBendL, inp.kneeBendR) * 0.25 + baseTone * 0.72, 0, 1.25);

  const overallFlex = clamp((bicepsL + bicepsR + deltoids + chestCore + backTraps + quadsL + quadsR + calves) / 8, 0, 1.25);
  return { bicepsL, bicepsR, deltoids, chestCore, backTraps, quadsL, quadsR, calves, overallFlex };
}

interface MuscleGroupDef {
  id: keyof Omit<MuscleFlexTelemetry, 'overallFlex'>;
  maxBulgeM: number;
  mask: (m: BodyMap, i: number) => number;
}

const frontMask = (m: BodyMap, i: number) =>
  clamp((m.pos[i * 3 + 2] - (m.joints.upperChest?.z ?? 0)) / 0.055 + 0.32, 0, 1);
const backMask = (m: BodyMap, i: number) =>
  clamp(((m.joints.upperChest?.z ?? 0) - m.pos[i * 3 + 2]) / 0.055 + 0.28, 0, 1);

const MUSCLE_GROUPS: MuscleGroupDef[] = [
  {
    id: 'bicepsL',
    maxBulgeM: 0.014,
    mask: (m, i) => {
      if (m.region[i] !== REGION.upperArm || m.pos[i * 3] <= 0) return 0;
      const shY = m.joints.leftUpperArm?.y ?? 1.4;
      const topSide = clamp((m.pos[i * 3 + 1] - (shY - 0.02)) / 0.05 + 0.55, 0, 1);
      return topSide * gauss((m.armT[i] - 0.46) ** 2, 0.16);
    },
  },
  {
    id: 'bicepsR',
    maxBulgeM: 0.014,
    mask: (m, i) => {
      if (m.region[i] !== REGION.upperArm || m.pos[i * 3] >= 0) return 0;
      const shY = m.joints.rightUpperArm?.y ?? 1.4;
      const topSide = clamp((m.pos[i * 3 + 1] - (shY - 0.02)) / 0.05 + 0.55, 0, 1);
      return topSide * gauss((m.armT[i] - 0.46) ** 2, 0.16);
    },
  },
  {
    id: 'deltoids',
    maxBulgeM: 0.013,
    mask: (m, i) => {
      if (m.region[i] === REGION.upperArm) {
        return gauss((m.armT[i] - 0.12) ** 2, 0.12);
      }
      if (m.region[i] === REGION.torso) {
        const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
        return gauss((h - 0.88) ** 2 / 0.008 + (ax - 0.16) ** 2 / 0.004, 1);
      }
      return 0;
    },
  },
  {
    id: 'chestCore',
    maxBulgeM: 0.012,
    mask: (m, i) => {
      if (m.region[i] !== REGION.torso) return 0;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      const pec = gauss((h - 0.74) ** 2 / 0.010 + (ax - 0.085) ** 2 / 0.003, 1);
      const abs = gauss((h - 0.44) ** 2 / 0.025 + ax * ax / 0.0035, 1) * 0.72;
      return frontMask(m, i) * Math.max(pec, abs);
    },
  },
  {
    id: 'backTraps',
    maxBulgeM: 0.013,
    mask: (m, i) => {
      if (m.region[i] !== REGION.torso) return 0;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      const traps = gauss((h - 0.88) ** 2 / 0.012 + (ax - 0.075) ** 2 / 0.004, 1);
      const lats = gauss((h - 0.62) ** 2 / 0.018 + (ax - 0.12) ** 2 / 0.004, 1);
      return backMask(m, i) * Math.max(traps, lats);
    },
  },
  {
    id: 'quadsL',
    maxBulgeM: 0.015,
    mask: (m, i) => {
      if (m.region[i] !== REGION.thigh || m.pos[i * 3] <= 0) return 0;
      const frontQuad = clamp((m.pos[i * 3 + 2] - (m.joints.leftUpperLeg?.z ?? 0)) / 0.05 + 0.45, 0, 1);
      return frontQuad * gauss((m.legT[i] - 0.34) ** 2, 0.14);
    },
  },
  {
    id: 'quadsR',
    maxBulgeM: 0.015,
    mask: (m, i) => {
      if (m.region[i] !== REGION.thigh || m.pos[i * 3] >= 0) return 0;
      const frontQuad = clamp((m.pos[i * 3 + 2] - (m.joints.rightUpperLeg?.z ?? 0)) / 0.05 + 0.45, 0, 1);
      return frontQuad * gauss((m.legT[i] - 0.34) ** 2, 0.14);
    },
  },
  {
    id: 'calves',
    maxBulgeM: 0.012,
    mask: (m, i) => {
      if (m.region[i] !== REGION.shin) return 0;
      const backCalf = clamp(((m.joints.leftLowerLeg?.z ?? 0) - m.pos[i * 3 + 2]) / 0.045 + 0.45, 0, 1);
      return backCalf * gauss((m.legT[i] - 0.66) ** 2, 0.09);
    },
  },
];

const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const axis = new THREE.Vector3();
const swung = new THREE.Vector3();
// Isolate joint swing from axial twist using the child segment in bind space.
export function segmentBend(rest:THREE.Quaternion,pose:THREE.Quaternion,offset:THREE.Vector3){
  if(offset.lengthSq()<1e-12)return rest.angleTo(pose);
  axis.copy(offset).normalize();
  swung.copy(axis).applyQuaternion(_q1.copy(rest).invert().multiply(pose));
  return Math.acos(clamp(axis.dot(swung),-1,1));
}
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();

export class PoseMuscleFlex {
  enabled = true;
  /** Overall bulge amplitude multiplier (0..1.5, default 1.0). */
  strength = 1.0;
  /** Manual flex preview (0..1) so creators can inspect muscle definition while standing still. */
  manualFlex = 0;
  /** Current smoothed per-group activation levels (0..1.25). */
  readonly telemetry: MuscleFlexTelemetry = {
    bicepsL: 0, bicepsR: 0, deltoids: 0, chestCore: 0, backTraps: 0, quadsL: 0, quadsR: 0, calves: 0, overallFlex: 0,
  };

  private readonly bones = new Map<string, THREE.Bone>();
  private readonly restLocal = new Map<string, THREE.Quaternion>();
  private readonly slots = new Map<keyof Omit<MuscleFlexTelemetry, 'overallFlex'>, Array<{ mesh: THREE.Mesh; idx: number }>>();
  private readonly muscleScale: number;

  constructor(
    map: BodyMap,
    meshes: Array<{ mesh: THREE.Mesh; src: ArrayLike<number> | null }>,
    sliders: Record<string, number>,
    sculpt?: Record<string, number>,
  ) {
    const mus = sliders.muscle ?? 0.5;
    const mass = sliders.mass ?? 0.5;
    const armSc = Math.max(0, sculpt?.upperArms ?? 0);
    // Athletic / sculpted builds show richer muscle definition; higher body fat softens surface bulge slightly
    this.muscleScale = clamp(0.45 + mus * 0.95 + armSc * 0.25 - Math.max(0, mass - 0.6) * 0.45, 0.30, 1.55);

    const skel = map.body.skeleton;
    for (let bi = 0; bi < skel.bones.length; bi++) {
      const b = skel.bones[bi];
      this.bones.set(b.name, b);
      // Recover bind local rotation from boneInverses (exact rest pose even if skeleton is currently posed!)
      const invW = skel.boneInverses[bi];
      const worldBind = _m.copy(invW).invert();
      const parentIdx = b.parent && (b.parent as THREE.Bone).isBone ? skel.bones.indexOf(b.parent as THREE.Bone) : -1;
      if (parentIdx >= 0) {
        const localBind = new THREE.Matrix4().multiplyMatrices(skel.boneInverses[parentIdx], worldBind);
        localBind.decompose(_v, _q0, _s);
      } else {
        worldBind.decompose(_v, _q0, _s);
      }
      this.restLocal.set(b.name, _q0.clone());
    }

    const bodyNrm = map.body.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const bodyPos = map.pos;

    // Inject the 8 relative pose-space muscle morph targets on body + garments cut from body
    for (const def of MUSCLE_GROUPS) {
      const mask = new Float32Array(map.count);
      let activeCount = 0;
      for (let i = 0; i < map.count; i++) {
        const w = def.mask(map, i);
        if (w > 0.02) { mask[i] = w * def.maxBulgeM * this.muscleScale; activeCount++; }
      }
      if (activeCount < 6) continue;

      const entries: Array<{ mesh: THREE.Mesh; idx: number }> = [];
      for (const { mesh, src } of meshes) {
        const g = mesh.geometry;
        const pos = g.getAttribute('position') as THREE.BufferAttribute;
        if (!pos) continue;
        const n = pos.count;
        const delta = new Float32Array(n * 3);
        const mNrm = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
        let any = false;
        for (let vi = 0; vi < n; vi++) {
          const bi = src ? src[vi] : vi;
          const amp = bi >= 0 && bi < map.count ? mask[bi] : 0;
          if (amp <= 1e-6) continue;
          let nx = 0, ny = 0, nz = 1;
          if (mNrm && vi < mNrm.count) {
            nx = mNrm.getX(vi); ny = mNrm.getY(vi); nz = mNrm.getZ(vi);
          } else if (bodyNrm && bi < bodyNrm.count) {
            nx = bodyNrm.getX(bi); ny = bodyNrm.getY(bi); nz = bodyNrm.getZ(bi);
          } else {
            nx = bodyPos[bi * 3]; ny = 0; nz = bodyPos[bi * 3 + 2];
          }
          const l = Math.hypot(nx, ny, nz) || 1;
          delta[vi * 3] = (nx / l) * amp;
          delta[vi * 3 + 1] = (ny / l) * amp;
          delta[vi * 3 + 2] = (nz / l) * amp;
          any = true;
        }
        if (!any) continue;
        g.morphAttributes.position ??= [];
        const idx = g.morphAttributes.position.length;
        g.morphAttributes.position.push(new THREE.BufferAttribute(delta, 3));
        g.morphTargetsRelative = true;
        mesh.morphTargetDictionary = { ...(mesh.morphTargetDictionary ?? {}), [`muscle_${def.id}`]: idx };
        mesh.morphTargetInfluences = [...(mesh.morphTargetInfluences ?? []), 0];
        entries.push({ mesh, idx });
      }
      if (entries.length) this.slots.set(def.id, entries);
    }

    // Recompile morph textures once for all touched meshes
    for (const { mesh } of meshes) mesh.geometry.dispose();
  }

  private boneDeltaAngle(name: string): number {
    const b = this.bones.get(name);
    const rest = this.restLocal.get(name);
    if (!b || !rest) return 0;
    const child=this.bones.get(name.replace('LowerArm','Hand').replace('LowerLeg','Foot'));
    if(child && child.parent===b)return segmentBend(rest,b.quaternion,child.position);
    return rest.angleTo(b.quaternion);
  }

  /** Evaluate live joint angles and smoothly drive pose-space muscle morph weights. */
  update(dt: number, exertion = 0, breathPhase = 0.5): MuscleFlexTelemetry {
    const smooth = 1 - Math.exp(-Math.max(0, dt) * 10);
    if (!this.enabled) {
      for (const [id, list] of this.slots) {
        this.telemetry[id] *= 1 - smooth;
        for (const { mesh, idx } of list) {
          if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[idx] = 0;
        }
      }
      this.telemetry.overallFlex = 0;
      return this.telemetry;
    }

    const elbowBendL = this.boneDeltaAngle('leftLowerArm');
    const elbowBendR = this.boneDeltaAngle('rightLowerArm');
    // In T-pose rest, relaxed arms drop ~1.22 rad; lifting away from hang reduces delta from T-pose or pitches forward
    const shL = Math.abs(1.22 - this.boneDeltaAngle('leftUpperArm'));
    const shR = Math.abs(1.22 - this.boneDeltaAngle('rightUpperArm'));
    const kneeBendL = this.boneDeltaAngle('leftLowerLeg');
    const kneeBendR = this.boneDeltaAngle('rightLowerLeg');
    const anklePush = clamp((this.boneDeltaAngle('leftFoot') + this.boneDeltaAngle('rightFoot')) * 0.65, 0, 1);

    const target = computeMuscleFlexActivations({
      elbowBendL,
      elbowBendR,
      shoulderLiftL: shL,
      shoulderLiftR: shR,
      kneeBendL,
      kneeBendR,
      anklePush,
      exertion,
      manualFlex: this.manualFlex,
      breathPhase,
    });

    const scale = clamp(this.strength, 0, 1.6);
    for (const def of MUSCLE_GROUPS) {
      const k = def.id;
      const response=1-Math.exp(-Math.max(0,dt)*(target[k]>this.telemetry[k]?16:8));
      this.telemetry[k] += (target[k] - this.telemetry[k]) * response;
      const w = this.telemetry[k] * scale;
      const list = this.slots.get(k);
      if (list) {
        for (const { mesh, idx } of list) {
          if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[idx] = w;
        }
      }
    }
    this.telemetry.overallFlex += (target.overallFlex-this.telemetry.overallFlex)*smooth;
    return this.telemetry;
  }
}

/**
 * rigRuntime.ts — the Character Designer's living-body features, in a game.
 *
 * A character exported for a game (a skinned GLB on any skeleton the game's clips drive) keeps the designer rig's
 * blend shapes and an `extras.plajahRig` block. This brings them to life from the game's own animation each frame,
 * the same maths the designer runs (dress.ts → softBody.ts, poseMuscleFlex.ts, garmentWind.ts, faceDriver.ts):
 *   · soft tissue — a damped spring per region (chest, belly, glutes, thighs, calves, arms) anchored on its bone,
 *     shaken by the bone's own acceleration, written to the soft_<region>_<x|y|z> shapes in the bone's frame;
 *   · pose-space muscles — elbow/shoulder/knee/ankle angles → computeMuscleFlexActivations → muscle_<group> shapes;
 *   · garment wind — the cloth's wind weight (_flutter) displaced in the vertex shader, one wind for the whole world;
 *   · the face — FaceDriver over the ARKit shapes (blinks, gaze, expressions; emotionEngine/FACS feed `face.expression`).
 *
 *   const rig = attachRigRuntime(gltf.scene);   // after the GLB is loaded (and cloned, if it is)
 *   rig?.update(dt, { exertion, wind });          // once a frame, after the mixer
 */
import * as THREE from 'three';
import { computeMuscleFlexActivations, segmentBend, type MuscleFlexTelemetry } from './poseMuscleFlex';
import { FaceDriver } from './faceDriver';

export interface PlajahRigExtras {
  v: number;
  soft: Array<{ name: string; bone: string; hz: number; zeta: number; max: number; anchor: [number, number, number] }>;
  muscles?: boolean;
  wind?: boolean;
  face?: 'arkit';
  /** the skeleton's naming: 'mixamo' (Hips, LeftForeArm…) or 'contract' (hips, leftLowerArm…) */
  bones?: 'mixamo' | 'contract';
}
export interface RigWind { dir: THREE.Vector3; speed: number; gust: number }
/** the wind's shader inputs (anything with a .value: plain objects for WebGL, TSL uniform nodes for WebGPU) */
export interface RigWindUniforms { uWindDir: { value: THREE.Vector3 }; uWindSpeed: { value: number }; uWindTime: { value: number }; uWindGust: { value: number } }
/** puts the wind on one mesh (its geometry has aFlutter): the default is the designer's GLSL hook; a WebGPU game passes a TSL one */
export type RigWindInstaller = (mesh: THREE.Mesh, u: RigWindUniforms) => void;

const STEP = 1 / 240;
type MuscleId = keyof Omit<MuscleFlexTelemetry, 'overallFlex'>;
const MUSCLE_IDS: MuscleId[] = ['bicepsL', 'bicepsR', 'deltoids', 'chestCore', 'backTraps', 'quadsL', 'quadsR', 'calves'];
const MIXAMO: Record<string, string> = {
  leftUpperArm: 'LeftArm', rightUpperArm: 'RightArm', leftLowerArm: 'LeftForeArm', rightLowerArm: 'RightForeArm', leftHand: 'LeftHand', rightHand: 'RightHand',
  leftLowerLeg: 'LeftLeg', rightLowerLeg: 'RightLeg', leftFoot: 'LeftFoot', rightFoot: 'RightFoot',
};
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();

/** a packed GLB stores the cloth's wind weight as normalized integers; shaders read a float */
function floatAttr(a: THREE.BufferAttribute): THREE.BufferAttribute {
  if (a.array instanceof Float32Array) return a;
  const out = new Float32Array(a.count);
  for (let i = 0; i < a.count; i++) out[i] = a.getX(i);   // getX undoes the normalization
  return new THREE.BufferAttribute(out, 1);
}
/** a bone by its rig name: exact, then without a "mixamorig:"-style prefix */
function boneByName(bones: THREE.Bone[], name: string): THREE.Bone | undefined {
  return bones.find((b) => b.name === name) ?? bones.find((b) => b.name.replace(/^.*[:|]/, '') === name);
}

export class RigRuntime {
  readonly face?: FaceDriver;
  /** shapes written by the springs and muscles, per mesh: name → index */
  private readonly meshes: Array<{ mesh: THREE.Mesh; dict: Record<string, number> }> = [];
  private readonly springs: Array<{ name: string; bone: THREE.Bone; anchor: THREE.Vector3; hz: number; zeta: number; max: number; p: THREE.Vector3; pv: THREE.Vector3; acc: THREE.Vector3; x: THREE.Vector3; v: THREE.Vector3; started: boolean }> = [];
  private readonly joints = new Map<string, { bone: THREE.Bone; rest: THREE.Quaternion; child?: THREE.Bone }>();
  private readonly flex: Record<MuscleId, number> = { bicepsL: 0, bicepsR: 0, deltoids: 0, chestCore: 0, backTraps: 0, quadsL: 0, quadsR: 0, calves: 0 };
  private readonly windU: RigWindUniforms = { uWindDir: { value: new THREE.Vector3(1, 0.06, 0) }, uWindSpeed: { value: 0 }, uWindTime: { value: 0 }, uWindGust: { value: 0 } };
  /** 0 = off … 1 as the designer shows it */
  softness = 1;
  muscleStrength = 1;

  constructor(root: THREE.Object3D, cfg: PlajahRigExtras, opts: { wind?: RigWindInstaller } = {}) {
    let skel: THREE.Skeleton | null = null;
    const faceMeshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      // the designer's live-shader handles (an eye's gaze uniform…) come back from glTF extras as plain JSON: drop them
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const ud = mat.userData as Record<string, { value?: { set?: unknown } } | undefined>;
        for (const k of Object.keys(ud)) if (ud[k]?.value !== undefined && typeof ud[k]!.value!.set !== 'function' && typeof ud[k]!.value !== 'number') delete ud[k];
      }
      if (m.isSkinnedMesh && (!skel || m.skeleton.bones.length > skel.bones.length)) skel = m.skeleton;
      const dict = m.morphTargetDictionary;
      if (dict && Object.keys(dict).some((k) => /^(soft|muscle)_/.test(k))) this.meshes.push({ mesh: m, dict });
      if (dict?.eyeBlinkLeft !== undefined) faceMeshes.push(m);
      if (cfg.wind && m.geometry.getAttribute('_flutter')) { m.geometry.setAttribute('aFlutter', floatAttr(m.geometry.getAttribute('_flutter') as THREE.BufferAttribute)); (opts.wind ?? ((mm, u) => this.windOn(mm, u)))(m, this.windU); }
    });
    if (!skel) return;
    const bones = (skel as THREE.Skeleton).bones;
    const nameOf = (contract: string) => (cfg.bones === 'contract' ? contract : MIXAMO[contract] ?? contract);
    for (const s of cfg.soft ?? []) {
      const bone = boneByName(bones, s.bone); if (!bone) continue;
      this.springs.push({ name: s.name, bone, anchor: new THREE.Vector3(...s.anchor), hz: s.hz, zeta: s.zeta, max: s.max, p: new THREE.Vector3(), pv: new THREE.Vector3(), acc: new THREE.Vector3(), x: new THREE.Vector3(), v: new THREE.Vector3(), started: false });
    }
    if (cfg.muscles) {
      // rest local rotations from the bind (boneInverses), as poseMuscleFlex.ts does
      const sk = skel as THREE.Skeleton;
      for (const c of Object.keys(MIXAMO)) {
        const b = boneByName(bones, nameOf(c)); if (!b) continue;
        const bi = bones.indexOf(b), world = _m.copy(sk.boneInverses[bi]).invert();
        const pi = b.parent && (b.parent as THREE.Bone).isBone ? bones.indexOf(b.parent as THREE.Bone) : -1;
        (pi >= 0 ? new THREE.Matrix4().multiplyMatrices(sk.boneInverses[pi], world) : world).decompose(_v, _q, _s);
        const childName = c.replace('LowerArm', 'Hand').replace('LowerLeg', 'Foot');
        const child = childName !== c ? boneByName(bones, nameOf(childName)) : undefined;
        this.joints.set(c, { bone: b, rest: _q.clone(), child: child?.parent === b ? child : undefined });
      }
    }
    if (faceMeshes.length) this.face = new FaceDriver(root, () => faceMeshes);
  }

  private windOn(mesh: THREE.Mesh, u: RigWindUniforms) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const prev = mat.onBeforeCompile;
      mat.onBeforeCompile = (shader, r) => {
        prev?.call(mat, shader, r);
        Object.assign(shader.uniforms, u as unknown as Record<string, THREE.IUniform>);
        // the designer's flutter (garmentWind.ts), verbatim
        shader.vertexShader = `attribute float aFlutter;
          uniform vec3 uWindDir; uniform float uWindSpeed; uniform float uWindTime; uniform float uWindGust;\n${shader.vertexShader}`
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            if (uWindSpeed > 0.05 && aFlutter > 0.005) {
              float wNorm = clamp(uWindSpeed / 14.0, 0.0, 1.45);
              float phase = dot(transformed, uWindDir) * 14.0 + transformed.y * 9.5 - uWindTime * (5.0 + uWindSpeed * 0.85);
              float gustWave = (sin(phase) + sin(phase * 1.93 + transformed.x * 16.0 - uWindTime * 3.1) * 0.45) * (0.55 + uWindGust * 0.75);
              float leeward = max(0.0, dot(objectNormal, uWindDir));
              float pushOut = (0.0038 + 0.0062 * max(0.0, gustWave + 0.35)) * wNorm * aFlutter;
              vec3 drift = uWindDir * (0.0055 * (0.45 + 0.55 * leeward) + 0.0042 * gustWave) * wNorm * aFlutter;
              transformed += objectNormal * pushOut + drift;
            }`);
      };
      const key = mat.customProgramCacheKey?.() ?? '';
      mat.customProgramCacheKey = () => `${key}|plajah-garment-wind-v1`;
      mat.needsUpdate = true;
    }
  }

  private write(name: string, w: number) {
    for (const { mesh, dict } of this.meshes) { const i = dict[name]; if (i !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = w; }
  }

  private bend(c: string): number {
    const j = this.joints.get(c); if (!j) return 0;
    return j.child ? segmentBend(j.rest, j.bone.quaternion, j.child.position) : j.rest.angleTo(j.bone.quaternion);
  }

  /** once a frame, after the animation mixer: springs, muscles, wind, face */
  update(dt: number, o: { exertion?: number; wind?: RigWind; time?: number } = {}) {
    if (dt <= 0) return;
    // soft tissue (softBody.ts update)
    for (const r of this.springs) {
      r.bone.updateWorldMatrix(true, false);
      _a.copy(r.anchor).applyMatrix4(r.bone.matrixWorld);
      if (!r.started) { r.p.copy(_a); r.pv.set(0, 0, 0); r.started = true; continue; }
      const inv = 1 / Math.max(1e-4, dt);
      const vNow = _v.copy(_a).sub(r.p).multiplyScalar(inv);
      const raw = vNow.clone().sub(r.pv).multiplyScalar(inv); if (raw.length() > 120) raw.setLength(120);
      r.acc.lerp(raw, 1 - Math.exp(-dt / 0.032));
      const accel = r.acc.clone().multiplyScalar(0.76 * this.softness);
      r.p.copy(_a); r.pv.copy(vNow);
      const w = Math.PI * 2 * r.hz, z = r.zeta;
      let t = Math.min(dt, 0.1);
      while (t > 1e-6) { const h = Math.min(STEP, t); t -= h; const a = r.x.clone().multiplyScalar(-w * w).addScaledVector(r.v, -2 * z * w).sub(accel); r.v.addScaledVector(a, h); r.x.addScaledVector(r.v, h); if (r.x.length() > r.max) { r.x.setLength(r.max); r.v.multiplyScalar(0.5); } }
      r.bone.matrixWorld.decompose(_v, _q, _s);
      const local = r.x.clone().applyQuaternion(_q.invert());
      this.write(`soft_${r.name}_x`, local.x); this.write(`soft_${r.name}_y`, local.y); this.write(`soft_${r.name}_z`, local.z);
    }
    // pose-space muscles (poseMuscleFlex.ts update)
    if (this.joints.size) {
      const target = computeMuscleFlexActivations({
        elbowBendL: this.bend('leftLowerArm'), elbowBendR: this.bend('rightLowerArm'),
        shoulderLiftL: Math.abs(1.22 - this.bend('leftUpperArm')), shoulderLiftR: Math.abs(1.22 - this.bend('rightUpperArm')),
        kneeBendL: this.bend('leftLowerLeg'), kneeBendR: this.bend('rightLowerLeg'),
        anklePush: Math.min(1, Math.max(0, (this.bend('leftFoot') + this.bend('rightFoot')) * 0.65)),
        exertion: o.exertion ?? 0, manualFlex: 0, breathPhase: 0.5,
      });
      for (const k of MUSCLE_IDS) {
        this.flex[k] += (target[k] - this.flex[k]) * (1 - Math.exp(-dt * (target[k] > this.flex[k] ? 16 : 8)));
        this.write(`muscle_${k}`, this.flex[k] * this.muscleStrength);
      }
    }
    // one wind for the world
    if (o.wind) { this.windU.uWindDir.value.copy(o.wind.dir).normalize(); this.windU.uWindSpeed.value = o.wind.speed; this.windU.uWindGust.value = o.wind.gust; }
    this.windU.uWindTime.value += dt;
    if (this.face) {
      try { this.face.update(dt); }
      catch (e) { console.warn('[rigRuntime] face off:', e); (this as { face?: FaceDriver }).face = undefined; }   // a face fault never stops the game loop
    }
  }
}

/** the runtime for a loaded character, or null when the GLB carries no designer rig */
export function attachRigRuntime(root: THREE.Object3D, opts: { wind?: RigWindInstaller } = {}): RigRuntime | null {
  let cfg: PlajahRigExtras | null = null;
  root.traverse((o) => { if (!cfg && o.userData?.plajahRig) cfg = o.userData.plajahRig as PlajahRigExtras; });
  return cfg ? new RigRuntime(root, cfg, opts) : null;
}

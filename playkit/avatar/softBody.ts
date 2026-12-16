/**
 * softBody.ts — soft-body jiggle for avatars on the Plajah body contract, on WebGL and WebGPU alike.
 *
 * Each soft region (chest, belly, glutes, the backs of the upper arms, thighs) is a smooth mask over the body. Its
 * motion is a damped spring per region on the CPU: the region's anchor rides its bone; the spring feels the anchor's
 * acceleration (stride, landing, a car braking or turning), overshoots and settles at the region's own frequency.
 *
 * The swing reaches the GPU as three morph targets per region — the mask times one unit along each of the bone's own
 * axes — whose weights are the spring's offset in that bone's frame. Morphs are applied before skinning, so the
 * displacement turns with the bone; no shader injection, so every renderer and material takes it. Garments cut from
 * the body get the same morphs (through their source vertices) and move with what's under them.
 */
import * as THREE from 'three';
import { REGION, type BodyMap } from './wardrobe/bodyMap';

export interface SoftRegionDef {
  name: string;
  bone: string;
  /** looseness of body vertex i, 0…1 */
  mask: (map: BodyMap, i: number) => number;
  /** natural frequency (Hz), damping ratio, largest swing (m) */
  hz: number; zeta: number; max: number;
  /** how this region scales with the body (sliders) */
  amount: (s: Softness) => number;
}

/** 0…1 inputs from the body sliders + optional sculpted anatomical overrides */
export interface Softness { mass: number; muscle: number; sex: number; age: number; chestSculpt: number; bellySculpt: number; glutesSculpt: number; thighsSculpt: number; armsSculpt: number }

export function softnessOf(sliders: Record<string, number>, sculpt?: Record<string, number>): Softness {
  return {
    mass: sliders.mass ?? 0.5,
    muscle: sliders.muscle ?? 0.5,
    sex: sliders.sex ?? 0.5,
    age: Math.max(0, Math.min(1, ((sliders.age ?? 28) - 16) / 74)),
    chestSculpt: sculpt?.chest ?? 0,
    bellySculpt: sculpt?.belly ?? 0,
    glutesSculpt: sculpt?.glutes ?? 0,
    thighsSculpt: sculpt?.thighs ?? 0,
    armsSculpt: sculpt?.upperArms ?? 0,
  };
}

const gauss = (d2: number, s: number) => Math.exp(-d2 / (2 * s * s));
const front = (map: BodyMap, i: number) => Math.max(0, Math.min(1, (map.pos[i * 3 + 2] - (map.joints.upperChest?.z ?? 0)) / 0.06 + 0.3));
const back = (map: BodyMap, i: number) => Math.max(0, Math.min(1, ((map.joints.hips?.z ?? 0) - map.pos[i * 3 + 2]) / 0.05 + 0.2));
const soft = (s: Softness) => Math.max(0.08, 0.35 + 0.9 * (s.mass - 0.5) - 0.6 * (s.muscle - 0.5) + 0.35 * s.age);

export const SOFT_REGIONS: SoftRegionDef[] = [
  {
    name: 'chest', bone: 'upperChest', hz: 4.2, zeta: 0.25, max: 0.022,
    mask: (m, i) => {
      if (m.region[i] !== REGION.torso) return 0;
      const h = m.torsoH[i], x = Math.abs(m.pos[i * 3]);
      return front(m, i) * gauss((h - 0.72) ** 2 / 0.012 + (x - 0.085) ** 2 / 0.0025, 1);
    },
    amount: (s) => Math.max(0.05, (0.25 + 1.1 * (1 - s.sex) + 0.45 * Math.max(0, s.chestSculpt)) * (0.6 + 0.6 * soft(s))),
  },
  {
    name: 'belly', bone: 'spine', hz: 3.4, zeta: 0.32, max: 0.018,
    mask: (m, i) => {
      if (m.region[i] !== REGION.torso && m.region[i] !== REGION.pelvis) return 0;
      const h = m.torsoH[i], x = m.pos[i * 3];
      return front(m, i) * gauss((h - 0.42) ** 2 / 0.02 + x * x / 0.006, 1);
    },
    amount: (s) => Math.max(0.05, 0.2 + 1.3 * Math.max(0, s.mass - 0.35) + 0.55 * Math.max(0, s.bellySculpt) + 0.3 * s.age - 0.3 * s.muscle),
  },
  {
    name: 'glutes', bone: 'hips', hz: 4.6, zeta: 0.3, max: 0.016,
    mask: (m, i) => {
      if (m.region[i] !== REGION.pelvis && !(m.region[i] === REGION.thigh && m.legT[i] < 0.15)) return 0;
      const h = m.torsoH[i], x = Math.abs(m.pos[i * 3]);
      return back(m, i) * gauss((h - 0.08) ** 2 / 0.02 + (x - 0.07) ** 2 / 0.004, 1);
    },
    amount: (s) => Math.max(0.05, (0.5 + 0.5 * (1 - s.sex) + 0.45 * Math.max(0, s.glutesSculpt)) * (0.5 + 0.8 * soft(s))),
  },
  ...(['left', 'right'] as const).map((side): SoftRegionDef => ({
    name: `${side}Arm`, bone: `${side}UpperArm`, hz: 6, zeta: 0.32, max: 0.012,
    mask: (m, i) => {
      if (m.region[i] !== REGION.upperArm || Math.sign(m.pos[i * 3]) !== (side === 'left' ? 1 : -1)) return 0;
      const sh = m.joints[`${side}UpperArm`];
      const under = Math.max(0, Math.min(1, (sh.y - m.pos[i * 3 + 1]) / 0.03 + 0.2));     // the underside in the T-pose
      return under * gauss((m.armT[i] - 0.5) ** 2, 0.18);
    },
    amount: (s) => Math.max(0, 0.15 + 1.2 * (s.mass - 0.45) + 0.30 * Math.max(0, s.armsSculpt) * (1 - s.muscle * 0.7) + 0.6 * s.age - 0.8 * (s.muscle - 0.4)),
  })),
  ...(['left', 'right'] as const).map((side): SoftRegionDef => ({
    name: `${side}Thigh`, bone: `${side}UpperLeg`, hz: 5.5, zeta: 0.34, max: 0.01,
    mask: (m, i) => {
      if (m.region[i] !== REGION.thigh || Math.sign(m.pos[i * 3]) !== (side === 'left' ? 1 : -1)) return 0;
      return gauss((m.legT[i] - 0.3) ** 2, 0.14);
    },
    amount: (s) => Math.max(0, 0.15 + 0.9 * (s.mass - 0.4) + 0.3 * (1 - s.sex) + 0.35 * Math.max(0, s.thighsSculpt) * (1 - s.muscle * 0.6) - 0.5 * (s.muscle - 0.4)),
  })),
];

interface Region {
  def: SoftRegionDef;
  bone: THREE.Bone;
  /** anchor (the region's centroid) in the bone's own space */
  anchorLocal: THREE.Vector3;
  anchor: THREE.Vector3; anchorV: THREE.Vector3; accel: THREE.Vector3; started: boolean;
  x: THREE.Vector3; v: THREE.Vector3;
  /** first of this region's three morph indices on each mesh */
  morph: Map<THREE.Mesh, number>;
  local: THREE.Vector3;
}

const STEP = 1 / 120;
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _a = new THREE.Vector3(), _s = new THREE.Vector3();

export class SoftBody {
  private regions: Region[] = [];
  private acc = 0;
  /** extra stiffness for a calm idle (0 = full jiggle) */
  calm = 0;

  /**
   * @param meshes the body (source = itself) and garments cut from it (source = their body vertex per vertex)
   */
  constructor(map: BodyMap, meshes: Array<{ mesh: THREE.Mesh; src: ArrayLike<number> | null }>, sliders: Record<string, number>, sculpt?: Record<string, number>) {
    const s = softnessOf(sliders, sculpt);
    const bones = new Map(map.body.skeleton.bones.map((b, i) => [b.name, i] as const));
    const masks: Array<{ def: SoftRegionDef; mask: Float32Array; boneIndex: number; amt: number }> = [];
    for (const def of SOFT_REGIONS) {
      const bi = bones.get(def.bone);
      const amt = def.amount(s);
      if (bi === undefined || amt <= 0.02) continue;
      const mask = new Float32Array(map.count);
      let any = 0;
      for (let i = 0; i < map.count; i++) { const v = def.mask(map, i); if (v > 0.02) { mask[i] = v * amt; any++; } }
      if (any < 8) continue;
      masks.push({ def, mask, boneIndex: bi, amt });
    }
    // bind-pose bone frames (rotation part of the inverse of the bone inverse)
    const bindRot = (bi: number) => { new THREE.Matrix4().copy(map.body.skeleton.boneInverses[bi]).invert().decompose(_v, _q, _s); return _q.clone(); };
    for (const { def, mask, boneIndex } of masks) {
      const bone = map.body.skeleton.bones[boneIndex];
      const q = bindRot(boneIndex);
      const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((e) => e.applyQuaternion(q));
      // centroid of the region (bind space) → the bone's space
      const c = new THREE.Vector3(); let w = 0;
      for (let i = 0; i < map.count; i++) if (mask[i] > 0) { c.x += map.pos[i * 3] * mask[i]; c.y += map.pos[i * 3 + 1] * mask[i]; c.z += map.pos[i * 3 + 2] * mask[i]; w += mask[i]; }
      c.divideScalar(w || 1);
      const anchorLocal = c.clone().applyMatrix4(map.body.bindMatrix).applyMatrix4(map.body.skeleton.boneInverses[boneIndex]);
      const region: Region = { def, bone, anchorLocal, anchor: new THREE.Vector3(), anchorV: new THREE.Vector3(), accel: new THREE.Vector3(), started: false, x: new THREE.Vector3(), v: new THREE.Vector3(), morph: new Map(), local: new THREE.Vector3() };
      for (const { mesh, src } of meshes) {
        const g = mesh.geometry;
        const n = g.getAttribute('position').count;
        g.morphAttributes.position ??= [];
        const first = g.morphAttributes.position.length;
        let touched = false;
        for (const axis of axes) {
          const arr = new Float32Array(n * 3);
          for (let j = 0; j < n; j++) {
            const bv = src ? src[j] : j;
            const k = bv >= 0 && bv < mask.length ? mask[bv] : 0;
            if (!k) continue;
            touched = true;
            arr[j * 3] = axis.x * k; arr[j * 3 + 1] = axis.y * k; arr[j * 3 + 2] = axis.z * k;
          }
          g.morphAttributes.position.push(new THREE.BufferAttribute(arr, 3));
        }
        g.morphTargetsRelative = true;
        mesh.morphTargetDictionary ??= {};
        ['x', 'y', 'z'].forEach((a, k) => { mesh.morphTargetDictionary![`soft_${def.name}_${a}`] = first + k; });
        const inf = mesh.morphTargetInfluences ?? [];
        while (inf.length < first + 3) inf.push(0);
        mesh.morphTargetInfluences = inf;
        if (touched) region.morph.set(mesh, first);
      }
      this.regions.push(region);
    }
  }

  /** soft regions actually built (for the HUD / tests) */
  get names(): string[] { return this.regions.map((r) => r.def.name); }

  /** a kick (landing, a hit, a bump): velocity in world space, applied to every region */
  impulse(v: THREE.Vector3): void { for (const r of this.regions) r.v.add(v); }

  /** step the springs; call once a frame after the pose is set (bone world matrices current) */
  update(dt: number): void {
    if (!this.regions.length) return;
    for (const r of this.regions) {
      r.bone.updateWorldMatrix(true, false);
      _a.copy(r.anchorLocal).applyMatrix4(r.bone.matrixWorld);
      if (!r.started) { r.anchor.copy(_a); r.anchorV.set(0, 0, 0); r.started = true; continue; }
      const inv = 1 / Math.max(1e-4, dt);
      const vNow = _v.copy(_a).sub(r.anchor).multiplyScalar(inv);
      const raw = vNow.clone().sub(r.anchorV).multiplyScalar(inv);
      if (raw.length() > 120) raw.setLength(120);                           // a teleport or a dropped frame is not a jolt
      // low-pass the anchor's acceleration (finite differences of uneven frames are noisy)
      r.accel.lerp(raw, 1 - Math.exp(-dt / 0.035));
      const accel = r.accel.clone().multiplyScalar(0.7);
      r.anchor.copy(_a); r.anchorV.copy(vNow);
      // integrate the spring at a fixed substep: x'' = −ω²x − 2ζωx' − a_anchor
      const w = Math.PI * 2 * r.def.hz * (1 + this.calm), z = r.def.zeta;
      let t = dt;
      while (t > 1e-6) {
        const h = Math.min(STEP, t); t -= h;
        const a = r.x.clone().multiplyScalar(-w * w).addScaledVector(r.v, -2 * z * w).sub(accel);
        r.v.addScaledVector(a, h);
        r.x.addScaledVector(r.v, h);
        if (r.x.length() > r.def.max) { r.x.setLength(r.def.max); r.v.multiplyScalar(0.5); }
      }
      // world offset → the bone's frame → morph weights
      r.bone.matrixWorld.decompose(_v, _q, _s);
      r.local.copy(r.x).applyQuaternion(_q.invert());
      for (const [mesh, first] of r.morph) {
        const inf = mesh.morphTargetInfluences!;
        inf[first] = r.local.x; inf[first + 1] = r.local.y; inf[first + 2] = r.local.z;
      }
    }
    void this.acc;
  }
}

/** Remove the soft morphs from a mesh (before re-dressing): truncate to `keep` morph targets. */
export function stripSoftMorphs(mesh: THREE.Mesh, keep: number): void {
  const g = mesh.geometry;
  if (!g.morphAttributes.position || g.morphAttributes.position.length <= keep) return;
  g.morphAttributes.position.length = keep;
  if (mesh.morphTargetDictionary) for (const k of Object.keys(mesh.morphTargetDictionary)) if (k.startsWith('soft_')) delete mesh.morphTargetDictionary[k];
  if (mesh.morphTargetInfluences) mesh.morphTargetInfluences.length = keep;
}

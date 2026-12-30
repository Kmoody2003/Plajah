/**
 * softBody.ts — Full-Body Inherent Viscoelastic Flesh & Impact-Tremor Physics (WebGL & WebGPU).
 *
 * Every region reacts inherently to body composition, cup size, bra support type, male pectoral firmness,
 * age, muscle tone, body fat, bone acceleration, AND ground-reaction heel-strike shockwaves:
 *   • Independent `chestL` & `chestR` — left/right breasts (governed by Cup Size + Bra Type) OR male pectorals
 *     (firm muscular snap vs soft adipose chest motion), oscillating independently on torso twist & stride!
 *   • Independent `gluteL` & `gluteR` — left/right buttock bounce & shake responding to each foot strike.
 *   • `leftThigh` & `rightThigh` — thigh flesh wobble on foot plant & swing deceleration.
 *   • `leftCalf` & `rightCalf` — crisp high-frequency gastrocnemius calf tremors triggered on every heel strike!
 *   • `belly` — visceral & subcutaneous abdominal jiggle coupled to body fat & core muscle tone.
 *   • `leftArm` & `rightArm` — upper-arm tricep soft-tissue sway.
 *
 * All displacements apply as relative morph targets BEFORE skinning identically on BOTH body AND tight garments
 * cut from the body (`o.userData.src`), so clothing automatically moves harmoniously with the flesh underneath!
 */
import * as THREE from 'three';
import { REGION, type BodyMap } from './wardrobe/bodyMap';
import type { SoftTissueBiomechanics } from '../character/humanPhysiology';

export interface SoftRegionDef {
  name: string;
  bone: string;
  /** looseness of body vertex i, 0…1 */
  mask: (map: BodyMap, i: number) => number;
  /** base natural frequency (Hz), damping ratio, largest swing (m) */
  hz: number;
  zeta: number;
  max: number;
  /** how this region scales with the body (sliders) */
  amount: (s: Softness) => number;
}

/** 0…1 inputs from the body sliders + optional sculpted anatomical overrides */
export interface Softness {
  mass: number;
  muscle: number;
  sex: number;
  age: number;
  chestSculpt: number;
  bellySculpt: number;
  glutesSculpt: number;
  thighsSculpt: number;
  calvesSculpt: number;
  armsSculpt: number;
}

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
    calvesSculpt: sculpt?.calves ?? 0,
    armsSculpt: sculpt?.upperArms ?? 0,
  };
}

const gauss = (d2: number, s: number) => Math.exp(-d2 / (2 * s * s));
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const front = (map: BodyMap, i: number) => Math.max(0, Math.min(1, (map.pos[i * 3 + 2] - (map.joints.upperChest?.z ?? 0)) / 0.055 + 0.30));
const back = (map: BodyMap, i: number) => Math.max(0, Math.min(1, ((map.joints.hips?.z ?? 0) - map.pos[i * 3 + 2]) / 0.05 + 0.25));
const soft = (s: Softness) => Math.max(0.10, 0.38 + 0.92 * (s.mass - 0.5) - 0.55 * (s.muscle - 0.5) + 0.35 * s.age);

export const SOFT_REGIONS: SoftRegionDef[] = [
  // Independent Left & Right Breast / Male Pectoral oscillators calibrated to TRUE body.glb bust geometry
  // (`h = 0.635, ax = 0.084 m` with inframammary crease gate `h >= 0.545` — matching anatomicalMorphs.ts!)
  ...(['left', 'right'] as const).map((side): SoftRegionDef => ({
    name: side === 'left' ? 'chestL' : 'chestR',
    bone: 'upperChest',
    hz: 4.1,
    zeta: 0.24,
    max: 0.026,
    mask: (m, i) => {
      if (m.region[i] !== REGION.torso) return 0;
      const x = m.pos[i * 3];
      const sgn = side === 'left' ? 1 : -1;
      if (x * sgn < -0.010) return 0;
      const sideBlend = Math.max(0, Math.min(1, (x * sgn + 0.010) / 0.030));
      const h = m.torsoH[i];
      const imfGate = smoothstep(0.542, 0.588, h);
      const dh = h - 0.634;
      const varH = dh > 0 ? 0.0040 : 0.0068;
      const dx = Math.abs(x) - 0.084;
      return sideBlend * imfGate * front(m, i) * gauss((dh * dh) / varH + dx * dx / 0.0024, 1);
    },
    // Active on BOTH women (breasts) AND men (pectoral muscles & soft chest), dynamically scaled via applyBiomechanics()!
    amount: (s) => Math.max(0.28, (0.42 + 0.95 * (1 - s.sex) + 0.42 * Math.max(0, s.chestSculpt)) * (0.65 + 0.55 * soft(s))),
  })),
  {
    name: 'belly',
    bone: 'spine',
    hz: 3.4,
    zeta: 0.30,
    max: 0.022,
    mask: (m, i) => {
      if (m.region[i] !== REGION.torso && m.region[i] !== REGION.pelvis) return 0;
      const h = m.torsoH[i], x = m.pos[i * 3];
      return front(m, i) * gauss((h - 0.41) ** 2 / 0.022 + x * x / 0.0075, 1);
    },
    amount: (s) => Math.max(0.18, 0.25 + 1.25 * Math.max(0, s.mass - 0.32) + 0.55 * Math.max(0, s.bellySculpt) + 0.30 * s.age - 0.28 * s.muscle),
  },
  // Independent Left & Right Glutes (buttock bounce & shake responding asymmetrically to left/right heel strikes!)
  ...(['left', 'right'] as const).map((side): SoftRegionDef => ({
    name: side === 'left' ? 'gluteL' : 'gluteR',
    bone: 'hips',
    hz: 4.5,
    zeta: 0.27,
    max: 0.021,
    mask: (m, i) => {
      if (m.region[i] !== REGION.pelvis && !(m.region[i] === REGION.thigh && m.legT[i] < 0.18)) return 0;
      const x = m.pos[i * 3];
      const sgn = side === 'left' ? 1 : -1;
      if (x * sgn < -0.01) return 0;
      const sideBlend = Math.max(0, Math.min(1, (x * sgn + 0.01) / 0.028));
      const h = m.torsoH[i];
      const dx = Math.abs(x) - 0.075;
      return sideBlend * back(m, i) * gauss((h - 0.08) ** 2 / 0.022 + dx * dx / 0.0048, 1);
    },
    amount: (s) => Math.max(0.32, (0.62 + 0.52 * (1 - s.sex) + 0.48 * Math.max(0, s.glutesSculpt)) * (0.58 + 0.72 * soft(s))),
  })),
  // Left & Right Thigh flesh wobble (posterior + lateral + medial thigh mass)
  ...(['left', 'right'] as const).map((side): SoftRegionDef => ({
    name: `${side}Thigh`,
    bone: `${side}UpperLeg`,
    hz: 5.4,
    zeta: 0.29,
    max: 0.016,
    mask: (m, i) => {
      if (m.region[i] !== REGION.thigh || Math.sign(m.pos[i * 3]) !== (side === 'left' ? 1 : -1)) return 0;
      return gauss((m.legT[i] - 0.32) ** 2, 0.17);
    },
    amount: (s) => Math.max(0.28, 0.35 + 0.95 * (s.mass - 0.38) + 0.32 * (1 - s.sex) + 0.42 * Math.max(0, s.thighsSculpt) - 0.35 * (s.muscle - 0.4)),
  })),
  // Left & Right Calf (Gastrocnemius) impact tremor on every foot strike!
  ...(['left', 'right'] as const).map((side): SoftRegionDef => ({
    name: `${side}Calf`,
    bone: `${side}LowerLeg`,
    hz: 8.6,
    zeta: 0.24,
    max: 0.011,
    mask: (m, i) => {
      if (m.region[i] !== REGION.shin || Math.sign(m.pos[i * 3]) !== (side === 'left' ? 1 : -1)) return 0;
      const knee = m.joints[`${side}LowerLeg`];
      const posterior = knee ? Math.max(0.20, Math.min(1, (knee.z - m.pos[i * 3 + 2]) / 0.045 + 0.35)) : 0.75;
      // Upper-mid gastrocnemius belly (legT ~ 0.62..0.76 along thigh-to-ankle span)
      return posterior * gauss((m.legT[i] - 0.68) ** 2, 0.095);
    },
    amount: (s) => Math.max(0.32, 0.48 + 0.42 * s.mass + 0.25 * s.muscle + 0.35 * Math.max(0, s.calvesSculpt)),
  })),
  // Left & Right Upper Arm soft tissue
  ...(['left', 'right'] as const).map((side): SoftRegionDef => ({
    name: `${side}Arm`,
    bone: `${side}UpperArm`,
    hz: 6.0,
    zeta: 0.30,
    max: 0.013,
    mask: (m, i) => {
      if (m.region[i] !== REGION.upperArm || Math.sign(m.pos[i * 3]) !== (side === 'left' ? 1 : -1)) return 0;
      const sh = m.joints[`${side}UpperArm`];
      const under = Math.max(0, Math.min(1, (sh.y - m.pos[i * 3 + 1]) / 0.03 + 0.2));
      return under * gauss((m.armT[i] - 0.5) ** 2, 0.18);
    },
    amount: (s) => Math.max(0.14, 0.22 + 1.15 * (s.mass - 0.44) + 0.30 * Math.max(0, s.armsSculpt) * (1 - s.muscle * 0.65) + 0.55 * s.age - 0.65 * (s.muscle - 0.4)),
  })),
];

interface Region {
  def: SoftRegionDef;
  hz: number;
  zeta: number;
  max: number;
  gain: number;
  bone: THREE.Bone;
  /** anchor (the region's centroid) in the bone's own space */
  anchorLocal: THREE.Vector3;
  anchor: THREE.Vector3;
  anchorV: THREE.Vector3;
  accel: THREE.Vector3;
  started: boolean;
  x: THREE.Vector3;
  v: THREE.Vector3;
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
  /** When true, `update()` skips duplicate JS spring integration because Rust WASM SIMD (`CharacterPhysicsBridge`) drives the morphs directly. */
  externalDriven = false;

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
      for (let i = 0; i < map.count; i++) {
        const v = def.mask(map, i);
        if (v > 0.02) { mask[i] = v * amt; any++; }
      }
      if (any < 6) continue;
      masks.push({ def, mask, boneIndex: bi, amt });
    }
    const bindRot = (bi: number) => {
      new THREE.Matrix4().copy(map.body.skeleton.boneInverses[bi]).invert().decompose(_v, _q, _s);
      return _q.clone();
    };
    for (const { def, mask, boneIndex } of masks) {
      const bone = map.body.skeleton.bones[boneIndex];
      const q = bindRot(boneIndex);
      const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)].map((e) => e.applyQuaternion(q));
      const c = new THREE.Vector3();
      let w = 0;
      for (let i = 0; i < map.count; i++) {
        if (mask[i] > 0) {
          c.x += map.pos[i * 3] * mask[i];
          c.y += map.pos[i * 3 + 1] * mask[i];
          c.z += map.pos[i * 3 + 2] * mask[i];
          w += mask[i];
        }
      }
      c.divideScalar(w || 1);
      const anchorLocal = c.clone().applyMatrix4(map.body.bindMatrix).applyMatrix4(map.body.skeleton.boneInverses[boneIndex]);
      const region: Region = {
        def,
        hz: def.hz,
        zeta: def.zeta,
        max: def.max,
        gain: 1,
        bone,
        anchorLocal,
        anchor: new THREE.Vector3(),
        anchorV: new THREE.Vector3(),
        accel: new THREE.Vector3(),
        started: false,
        x: new THREE.Vector3(),
        v: new THREE.Vector3(),
        morph: new Map(),
        local: new THREE.Vector3(),
      };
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
            arr[j * 3] = axis.x * k;
            arr[j * 3 + 1] = axis.y * k;
            arr[j * 3 + 2] = axis.z * k;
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

  /** Couple EVERY soft-tissue region's frequency, damping, amplitude & max travel to real biological composition, Cup Size & Bra Type at 60 FPS! */
  applyBiomechanics(b: SoftTissueBiomechanics): void {
    for (const r of this.regions) {
      const n = r.def.name;
      if (n === 'chestL' || n === 'chestR') {
        r.hz = b.breastFreqHz;
        r.zeta = b.breastDamping;
        r.gain = b.breastAmplitudeScale;
        r.max = Math.max(0.004, Math.min(0.042, r.def.max * b.breastAmplitudeScale));
      } else if (n === 'gluteL' || n === 'gluteR') {
        r.hz = b.gluteFreqHz;
        r.zeta = b.gluteDamping;
        r.gain = b.gluteAmplitudeScale;
        r.max = Math.max(0.006, Math.min(0.032, r.def.max * b.gluteAmplitudeScale));
      } else if (n === 'leftThigh' || n === 'rightThigh') {
        r.hz = b.thighFreqHz;
        r.zeta = b.thighDamping;
        r.gain = b.thighAmplitudeScale;
        r.max = Math.max(0.005, Math.min(0.024, r.def.max * b.thighAmplitudeScale));
      } else if (n === 'leftCalf' || n === 'rightCalf') {
        r.hz = b.calfFreqHz;
        r.zeta = b.calfDamping;
        r.gain = b.calfAmplitudeScale;
        r.max = Math.max(0.003, Math.min(0.016, r.def.max * b.calfAmplitudeScale));
      } else if (n === 'belly') {
        r.hz = b.bellyFreqHz;
        r.zeta = b.bellyDamping;
        r.gain = b.bellyAmplitudeScale;
        r.max = Math.max(0.005, Math.min(0.034, r.def.max * b.bellyAmplitudeScale));
      } else if (n === 'leftArm' || n === 'rightArm') {
        r.hz = b.armFreqHz;
        r.zeta = b.armDamping;
        r.gain = b.armAmplitudeScale;
        r.max = Math.max(0.004, Math.min(0.020, r.def.max * b.armAmplitudeScale));
      }
    }
  }

  /** a kick (landing, a hit, a bump): velocity in world space, applied to every region */
  impulse(v: THREE.Vector3): void {
    for (const r of this.regions) r.v.addScaledVector(v, Math.max(0.15, Math.min(2.0, r.gain)));
  }

  /**
   * Propagate an authentic ground-reaction foot-strike kinetic shockwave upward through
   * Calves (crisp tremor) -> Thighs (wobble) -> Glutes L/R (shake) -> Belly -> Breasts/Pecs L/R!
   * @param side Which foot struck the floor (`left`, `right`, or `both` on jump landing)
   * @param impactForce Effective ground-reaction force multiplier (`0.3` light walk .. `1.0` natural .. `2.5` heavy sprint/landing)
   */
  footStrike(side: 'left' | 'right' | 'both', impactForce: number): void {
    const f = Math.max(0.05, Math.min(3.5, impactForce));
    for (const r of this.regions) {
      const n = r.def.name;
      const g = Math.max(0.12, Math.min(2.1, r.gain));
      const hitL = side === 'left' || side === 'both';
      const hitR = side === 'right' || side === 'both';
      if (n === 'leftCalf') {
        const w = hitL ? 1.0 : 0.16;
        r.v.y -= 0.28 * f * w * g;
        r.v.z -= 0.11 * f * w * g; // posterior gastrocnemius tremor kick!
      } else if (n === 'rightCalf') {
        const w = hitR ? 1.0 : 0.16;
        r.v.y -= 0.28 * f * w * g;
        r.v.z -= 0.11 * f * w * g;
      } else if (n === 'leftThigh') {
        const w = hitL ? 1.0 : 0.22;
        r.v.y -= 0.30 * f * w * g;
        r.v.z += 0.08 * f * w * g;
        r.v.x += 0.04 * f * w * g;
      } else if (n === 'rightThigh') {
        const w = hitR ? 1.0 : 0.22;
        r.v.y -= 0.30 * f * w * g;
        r.v.z += 0.08 * f * w * g;
        r.v.x -= 0.04 * f * w * g;
      } else if (n === 'gluteL') {
        const w = hitL ? 1.0 : 0.38;
        r.v.y -= 0.28 * f * w * g;
        r.v.z -= 0.12 * f * w * g;
        r.v.x += 0.05 * f * w * g;
      } else if (n === 'gluteR') {
        const w = hitR ? 1.0 : 0.38;
        r.v.y -= 0.28 * f * w * g;
        r.v.z -= 0.12 * f * w * g;
        r.v.x -= 0.05 * f * w * g;
      } else if (n === 'belly') {
        r.v.y -= 0.22 * f * g;
        r.v.z += 0.09 * f * g;
      } else if (n === 'chestL') {
        // Real figure-8 breast/pec walk inertia: striking foot pulls ipsilateral side stronger + subtle lateral sway
        const w = hitL ? 1.0 : 0.62;
        const lat = side === 'left' ? 0.065 : side === 'right' ? -0.055 : 0.025;
        r.v.y -= 0.26 * f * w * g;
        r.v.x += lat * f * g;
        r.v.z += 0.075 * f * w * g;
      } else if (n === 'chestR') {
        const w = hitR ? 1.0 : 0.62;
        const lat = side === 'right' ? -0.065 : side === 'left' ? 0.055 : -0.025;
        r.v.y -= 0.26 * f * w * g;
        r.v.x += lat * f * g;
        r.v.z += 0.075 * f * w * g;
      } else if (n === 'leftArm' || n === 'rightArm') {
        r.v.y -= 0.14 * f * g;
      }
    }
  }

  /**
   * Apply externally solved Rust WASM SIMD viscoelastic displacements (`FLESH_REGION_NAMES` order:
   * `chestL, chestR, belly, gluteL, gluteR, thighL, thighR, calfL, calfR`) directly onto body &
   * tight-garment morph targets without running redundant JS spring substeps!
   */
  applyExternalDisplacements(displacements: Float32Array): number {
    if (!this.regions.length || displacements.length < 27) return 0;
    const NAME_TO_WASM_IDX: Record<string, number> = {
      chestL: 0, chestR: 1, belly: 2,
      gluteL: 3, gluteR: 4,
      leftThigh: 5, rightThigh: 6,
      leftCalf: 7, rightCalf: 8,
    };
    let applied = 0;
    for (const r of this.regions) {
      const wi = NAME_TO_WASM_IDX[r.def.name];
      if (wi === undefined) continue;
      const o = wi * 3;
      const dx = displacements[o], dy = displacements[o + 1], dz = displacements[o + 2];
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) continue;
      r.x.set(dx, dy, dz);
      if (r.x.length() > r.max) r.x.setLength(r.max);
      r.bone.updateWorldMatrix(true, false);
      r.bone.matrixWorld.decompose(_v, _q, _s);
      r.local.copy(r.x).applyQuaternion(_q.invert());
      for (const [mesh, first] of r.morph) {
        const inf = mesh.morphTargetInfluences!;
        inf[first] = r.local.x;
        inf[first + 1] = r.local.y;
        inf[first + 2] = r.local.z;
      }
      applied++;
    }
    return applied;
  }

  /** step the springs; call once a frame after the pose is set (bone world matrices current).
   *  Optional `breathPhase` (0..1 lung inflation) adds subtle diaphragmatic belly & rib-cage flesh expansion
   *  so soft tissue visibly lives even during quiet standing dialogue! */
  update(dt: number, breathPhase?: number): void {
    if (!this.regions.length || this.externalDriven) return;
    const breathDelta = breathPhase !== undefined ? (breathPhase - 0.5) : 0;
    for (const r of this.regions) {
      r.bone.updateWorldMatrix(true, false);
      _a.copy(r.anchorLocal).applyMatrix4(r.bone.matrixWorld);
      if (!r.started) { r.anchor.copy(_a); r.anchorV.set(0, 0, 0); r.started = true; continue; }
      const inv = 1 / Math.max(1e-4, dt);
      const vNow = _v.copy(_a).sub(r.anchor).multiplyScalar(inv);
      const raw = vNow.clone().sub(r.anchorV).multiplyScalar(inv);
      if (raw.length() > 120) raw.setLength(120);
      r.accel.lerp(raw, 1 - Math.exp(-dt / 0.032));
      const accel = r.accel.clone().multiplyScalar(0.76 * Math.max(0.15, Math.min(2.0, r.gain)));
      r.anchor.copy(_a);
      r.anchorV.copy(vNow);
      // integrate the spring at a fixed substep: x'' = −ω²x − 2ζωx' − a_anchor
      // Use smooth hyperbolic tangent soft-ceiling (`max * tanh(|x|/max)`) so heavy landings cushion organically
      // instead of hitting a sharp wall!
      const w = Math.PI * 2 * r.hz * (1 + this.calm), z = r.zeta;
      let t = dt;
      while (t > 1e-6) {
        const h = Math.min(STEP, t); t -= h;
        const a = r.x.clone().multiplyScalar(-w * w).addScaledVector(r.v, -2 * z * w).sub(accel);
        r.v.addScaledVector(a, h);
        r.x.addScaledVector(r.v, h);
        const len = r.x.length();
        if (len > r.max * 0.72) {
          const softLen = r.max * Math.tanh(len / r.max);
          r.x.multiplyScalar(softLen / len);
          if (len > r.max) r.v.multiplyScalar(0.82);
        }
      }
      r.bone.matrixWorld.decompose(_v, _q, _s);
      r.local.copy(r.x).applyQuaternion(_q.invert());
      // Subtle living respiration coupling on chest & abdomen (zero spring drift — pure equilibrium offset)
      if (breathDelta !== 0) {
        const rn = r.def.name;
        if (rn === 'chestL' || rn === 'chestR') {
          r.local.y += breathDelta * 0.0022;
          r.local.z += breathDelta * 0.0032;
        } else if (rn === 'belly') {
          r.local.z += breathDelta * 0.0045;
        }
      }
      for (const [mesh, first] of r.morph) {
        const inf = mesh.morphTargetInfluences!;
        inf[first] = r.local.x;
        inf[first + 1] = r.local.y;
        inf[first + 2] = r.local.z;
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
  if (mesh.morphTargetDictionary) {
    for (const k of Object.keys(mesh.morphTargetDictionary)) {
      if (k.startsWith('soft_')) delete mesh.morphTargetDictionary[k];
    }
  }
  if (mesh.morphTargetInfluences) mesh.morphTargetInfluences.length = keep;
}

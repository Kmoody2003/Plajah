/**
 * anatomicalMorphs.ts — Procedural Anatomical Body-Shape Morph Engine (WebGL & WebGPU).
 *
 * Injects 10 biologically sculpted relative morph targets directly onto `body` AND every garment cut
 * from `body` (`o.userData.src`) so clothing fits seamlessly over ANY real human silhouette without
 * re-exporting the base GLB:
 *   • Female & Male Chest/Breast Science: `bustSize`, `bustShape` (teardrop/pendulous vs high round),
 *     `bustSpacing`, and `pecMass`.
 *   • Glute & Waist-Hip Ratio Science: `gluteProjection`, `gluteLift` (high athletic vs low full heart),
 *     and `hipFlare` (lateral iliac/trochanteric hourglass shelf).
 *   • Universal Musculature, Fat & Somatotype Science: `deltoidCap`, `visceralFat`, and `limbBuild`
 *     (stringy/wiry ectomorph taper ↔ thick heavy limb girth).
 */

import * as THREE from 'three';
import { REGION, type BodyMap } from './wardrobe/bodyMap';
import { DEFAULT_ANATOMICAL_SHAPES, type AnatomicalShapeControls } from '../character/humanPhysiology';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const gauss = (d2: number, s = 1) => Math.exp(-d2 / (2 * s * s));

/**
 * Broad rounded anatomical dome kernel (super-Gaussian plateau instead of a pointy cone!).
 * Smoothly rounds the upper, medial & lateral breast hemisphere while softening sharp central nipple spikes.
 */
const breastDome = (dh: number, dx: number, sh: number, sx: number) => {
  const r2 = (dh / sh) ** 2 + (dx / sx) ** 2;
  if (r2 >= 4.2) return 0;
  // Slightly fuller rounded plateau (`exp(-0.5 * r2^1.22)`) avoids pointy Gaussian needle tips!
  return Math.exp(-0.5 * Math.pow(r2, 1.22));
};

type ShapeKey = keyof AnatomicalShapeControls;

interface MorphChannelDef {
  key: ShapeKey;
  /** If true, applies ONLY to outer garment meshes cut from body (`src !== null`), e.g. bra cleavage bridging! */
  garmentsOnly?: boolean;
  /** Compute relative vertex displacement [dx, dy, dz] in metres for body vertex `i` at value `+1.0`. */
  deltaAt: (m: BodyMap, i: number, nx: number, ny: number, nz: number) => [number, number, number] | null;
}

const frontOf = (m: BodyMap, i: number) => clamp((m.pos[i * 3 + 2] - (m.joints.upperChest?.z ?? 0)) / 0.045 + 0.25, 0, 1);
const backOf = (m: BodyMap, i: number) => clamp(((m.joints.hips?.z ?? 0) - m.pos[i * 3 + 2]) / 0.045 + 0.25, 0, 1);

const CHANNELS: MorphChannelDef[] = [
  {
    key: 'bustSize',
    deltaAt: (m, i, nx, ny, nz) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], x = m.pos[i * 3], ax = Math.abs(x);
      // Calibrated to TRUE body.glb breast center (`h = 0.635, ax = 0.084 m`) with clean IMF crease (`h >= 0.56`)!
      const imfGate = smoothstep(0.545, 0.595, h);
      const dome = frontOf(m, i) * imfGate * breastDome(h - 0.638, ax - 0.084, 0.070, 0.046);
      // Smooth upper-pole décolletage transition (`h = 0.68..0.77`) prevents a hard shelf above the bust
      const upperSlope = frontOf(m, i) * gauss(((h - 0.715) / 0.055) ** 2 + ((ax - 0.076) / 0.048) ** 2) * 0.42;
      // Clean inframammary ribcage tuck just beneath the lower pole (`h = 0.525..0.575`) preserves natural definition!
      const imfTuck = frontOf(m, i) * gauss(((h - 0.548) / 0.024) ** 2 + ((ax - 0.076) / 0.058) ** 2);
      if (dome < 0.012 && upperSlope < 0.012 && imfTuck < 0.015) return null;
      const sgn = x >= 0 ? 1 : -1;
      // Softly balance medial cleavage & rounded lateral contour (never pulling into sharp wide cones!)
      const medialBias = ax < 0.082 ? -sgn * 0.005 * dome : sgn * 0.007 * dome;
      const dx = nx * 0.008 * dome + medialBias;
      const dy = (ny * 0.006 - 0.003) * dome + 0.004 * upperSlope;
      const dz = (Math.max(0.28, nz) * 0.78 + 0.28) * 0.038 * dome + 0.014 * upperSlope - 0.0055 * imfTuck;
      return [dx, dy, dz];
    },
  },
  {
    key: 'bustShape',
    deltaAt: (m, i) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], x = m.pos[i * 3], ax = Math.abs(x);
      const imfGate = smoothstep(0.540, 0.588, h);
      const dome = frontOf(m, i) * imfGate * breastDome(h - 0.635, ax - 0.086, 0.074, 0.048);
      if (dome < 0.012) return null;
      // +1 = lifted rounded supported upper-pole silhouette; -1 = natural teardrop / mature gravity settle
      const upperPole = clamp((h - 0.625) / 0.095, -1, 1);
      const sgn = x >= 0 ? 1 : -1;
      // Supported lift gently centers wide-set outer tips slightly medial (`-4 mm`) while filling the upper pole smoothly!
      const centerIn = -sgn * 0.0045 * smoothstep(0.080, 0.112, ax) * dome;
      return [centerIn, 0.019 * dome, 0.016 * upperPole * dome];
    },
  },
  {
    key: 'bustSpacing',
    deltaAt: (m, i) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], x = m.pos[i * 3], ax = Math.abs(x);
      const imfGate = smoothstep(0.545, 0.592, h);
      const w = frontOf(m, i) * imfGate * breastDome(h - 0.635, ax - 0.086, 0.070, 0.046);
      if (w < 0.015) return null;
      const sgn = x >= 0 ? 1 : -1;
      return [sgn * 0.020 * w, 0, 0];
    },
  },
  {
    key: 'bustFullness',
    deltaAt: (m, i, nx, ny, nz) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      // Calibrated to TRUE lower pole (`h = 0.595`) vs upper pole (`h = 0.695`)
      const lowerW = frontOf(m, i) * smoothstep(0.542, 0.578, h) * breastDome(h - 0.596, ax - 0.086, 0.046, 0.046);
      const upperW = frontOf(m, i) * breastDome(h - 0.698, ax - 0.082, 0.052, 0.045);
      if (lowerW < 0.015 && upperW < 0.015) return null;
      const dz = (lowerW * 0.020 - upperW * 0.012) * (Math.max(0.25, nz) * 0.72 + 0.28);
      const dy = -lowerW * 0.011 + upperW * 0.006;
      const dx = nx * (lowerW * 0.007 - upperW * 0.003);
      return [dx, dy + ny * 0.003 * lowerW, dz];
    },
  },
  {
    key: 'cleavageBridge',
    garmentsOnly: true,
    deltaAt: (m, i) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      // Centered strictly between the REAL breasts (`h = 0.630`, NOT up at collarbones!) so tees/blazers drape
      // cleanly across a bra while preserving natural bust contour and waist taper!
      const imfGate = smoothstep(0.555, 0.600, h);
      const w = frontOf(m, i) * imfGate * gauss(((h - 0.632) / 0.056) ** 2 + (ax / 0.044) ** 2);
      if (w < 0.02) return null;
      return [0, 0.002 * w, 0.0165 * w];
    },
  },
  {
    key: 'femContour',
    deltaAt: (m, i) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], x = m.pos[i * 3], ax = Math.abs(x);
      const sgn = x >= 0 ? 1 : -1;
      const fr = frontOf(m, i);
      // 1. De-cone MakeHuman's wide-set sharp outer nipple spikes (`ax ~ 0.100, h ~ 0.625`) & pull gently medial
      const outerCone = fr * gauss(((h - 0.625) / 0.036) ** 2 + ((ax - 0.100) / 0.024) ** 2);
      // 2. Natural rounded medial + upper-pole hemisphere fill (`ax = 0.038..0.088, h = 0.610..0.725`),
      //    attenuated right at the sharp outer tip so front-view busts read as smooth rounded hemispheres!
      const imfGate = smoothstep(0.550, 0.596, h);
      const roundFill = fr * imfGate * breastDome(h - 0.650, ax - 0.072, 0.068, 0.042) * (1 - 0.55 * outerCone);
      // 3. Clean anatomical inframammary crease & slender waist/ribcage taper beneath the bust (`h = 0.42..0.575`)
      const ribTuckFront = fr * gauss(((h - 0.542) / 0.036) ** 2 + (ax / 0.095) ** 2);
      const waistTaperSide = smoothstep(0.065, 0.112, ax) * gauss(((h - 0.455) / 0.095) ** 2);
      if (outerCone < 0.01 && roundFill < 0.01 && ribTuckFront < 0.01 && waistTaperSide < 0.01) return null;
      const dx = -sgn * 0.0110 * outerCone - sgn * 0.0095 * waistTaperSide;
      const dy = 0.0072 * roundFill + 0.0030 * outerCone;
      const dz = 0.0130 * roundFill - 0.0080 * outerCone - 0.0080 * ribTuckFront;
      return [dx, dy, dz];
    },
  },
  {
    key: 'gluteProjection',
    deltaAt: (m, i, nx, ny, nz) => {
      if (m.region[i] !== REGION.pelvis && !(m.region[i] === REGION.thigh && m.legT[i] < 0.20) && !(m.region[i] === REGION.torso && m.torsoH[i] < 0.24)) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      const w = backOf(m, i) * gauss((h - 0.08) ** 2 / 0.018 + (ax - 0.075) ** 2 / 0.0055);
      if (w < 0.015) return null;
      return [nx * 0.016 * w, (ny * 0.25 + 0.12) * 0.018 * w, (Math.min(-0.25, nz) - 0.35) * 0.044 * w];
    },
  },
  {
    key: 'gluteLift',
    deltaAt: (m, i) => {
      if (m.region[i] !== REGION.pelvis && !(m.region[i] === REGION.thigh && m.legT[i] < 0.22) && !(m.region[i] === REGION.torso && m.torsoH[i] < 0.25)) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      const w = backOf(m, i) * gauss((h - 0.08) ** 2 / 0.020 + (ax - 0.075) ** 2 / 0.006);
      if (w < 0.015) return null;
      // +1 = lifted athletic upper-glute shelf; -1 = lower fuller heart/pear drop
      const shelf = clamp((h - 0.07) / 0.12, -1, 1);
      return [0, 0.028 * w, -0.022 * shelf * w];
    },
  },
  {
    key: 'hipFlare',
    deltaAt: (m, i) => {
      const r = m.region[i];
      if (r !== REGION.pelvis && !(r === REGION.torso && m.torsoH[i] < 0.42) && !(r === REGION.thigh && m.legT[i] < 0.32)) return null;
      const h = m.torsoH[i], x = m.pos[i * 3], ax = Math.abs(x);
      const lat = clamp((ax - 0.06) / 0.08, 0, 1);
      const w = lat * gauss((h - 0.14) ** 2 / 0.026);
      if (w < 0.015) return null;
      const sgn = x >= 0 ? 1 : -1;
      // Simultaneous subtle iliac flare + natural waist-taper contrast
      return [sgn * 0.038 * w, 0, 0];
    },
  },
  {
    key: 'pecMass',
    deltaAt: (m, i, nx, ny, nz) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      const w = frontOf(m, i) * gauss((h - 0.78) ** 2 / 0.0075 + (ax - 0.082) ** 2 / 0.0042);
      if (w < 0.015) return null;
      return [nx * 0.014 * w, (ny * 0.15 + 0.18) * 0.014 * w, (Math.max(0.3, nz) + 0.25) * 0.032 * w];
    },
  },
  {
    key: 'chestSoftness',
    deltaAt: (m, i, nx, ny, nz) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      // +1 = softer fuller lower-pec/chest adipose contour; -1 = sharper squared athletic pec cut
      const w = frontOf(m, i) * gauss((h - 0.69) ** 2 / 0.0070 + (ax - 0.085) ** 2 / 0.0040);
      if (w < 0.015) return null;
      return [nx * 0.010 * w, (-0.014 + ny * 0.004) * w, (Math.max(0.25, nz) + 0.15) * 0.018 * w];
    },
  },
  {
    key: 'deltoidCap',
    deltaAt: (m, i, nx, ny, nz) => {
      const r = m.region[i];
      if (r !== REGION.upperArm && r !== REGION.torso) return null;
      // Continuous Euclidean deltoid envelope centered at the outer shoulder joint so torso & upper-arm sleeve seams
      // move together with zero discontinuity or shoulder poke-through!
      const shL = m.joints.leftUpperArm;
      const shR = m.joints.rightUpperArm;
      const px = m.pos[i * 3], py = m.pos[i * 3 + 1], pz = m.pos[i * 3 + 2];
      const sh = px >= 0 ? shL : shR;
      if (!sh) return null;
      const sgn = px >= 0 ? 1 : -1;
      const dxS = (px - (sh.x + sgn * 0.025)) / 0.065;
      const dyS = (py - (sh.y - 0.020)) / 0.072;
      const dzS = (pz - sh.z) / 0.068;
      const w = gauss(dxS * dxS + dyS * dyS + dzS * dzS, 1.0) * smoothstep(0.08, 0.145, Math.abs(px));
      if (w < 0.015) return null;
      return [(nx * 0.65 + sgn * 0.35) * 0.020 * w, (ny * 0.35 + 0.16) * 0.012 * w, nz * 0.015 * w];
    },
  },
  {
    key: 'visceralFat',
    deltaAt: (m, i, nx, ny, nz) => {
      if (m.region[i] !== REGION.torso && m.region[i] !== REGION.pelvis) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      const bellyW = frontOf(m, i) * gauss((h - 0.40) ** 2 / 0.026 + ax * ax / 0.014);
      const flankW = clamp((ax - 0.08) / 0.08, 0, 1) * gauss((h - 0.36) ** 2 / 0.022) * 0.62;
      const w = Math.max(bellyW, flankW);
      if (w < 0.015) return null;
      return [nx * 0.028 * w, (ny * 0.15 - 0.18) * 0.014 * w, Math.max(-0.1, nz) * 0.044 * w];
    },
  },
  {
    key: 'limbBuild',
    deltaAt: (m, i, nx, ny, nz) => {
      const r = m.region[i];
      if (r !== REGION.upperArm && r !== REGION.forearm && r !== REGION.thigh && r !== REGION.shin) return null;
      // Taper cleanly near shoulders, wrists, hips & ankles so joints stay seamless
      const endFade = r === REGION.upperArm || r === REGION.forearm
        ? Math.sin(clamp(m.armT[i], 0.04, 0.96) * Math.PI)
        : Math.sin(clamp(m.legT[i], 0.04, 0.96) * Math.PI);
      const w = clamp(endFade * 1.15, 0, 1);
      if (w < 0.05) return null;
      const amp = r === REGION.thigh ? 0.020 : r === REGION.upperArm ? 0.014 : 0.011;
      return [nx * amp * w, ny * amp * w, nz * amp * w];
    },
  },
];

export class AnatomicalShapeMorphs {
  private readonly slots = new Map<ShapeKey, Array<{ mesh: THREE.Mesh; idx: number }>>();
  readonly values: AnatomicalShapeControls = { ...DEFAULT_ANATOMICAL_SHAPES };

  constructor(
    map: BodyMap,
    meshes: Array<{ mesh: THREE.Mesh; src: ArrayLike<number> | null }>,
    initial?: Partial<AnatomicalShapeControls>,
  ) {
    if (initial) Object.assign(this.values, initial);
    const bodyNrm = map.body.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;

    for (const def of CHANNELS) {
      const bodyDeltas = new Float32Array(map.count * 3);
      let activeCount = 0;
      for (let i = 0; i < map.count; i++) {
        let nx = 0, ny = 0, nz = 1;
        if (bodyNrm && i < bodyNrm.count) {
          nx = bodyNrm.getX(i); ny = bodyNrm.getY(i); nz = bodyNrm.getZ(i);
        }
        const nl = Math.hypot(nx, ny, nz) || 1;
        const d = def.deltaAt(map, i, nx / nl, ny / nl, nz / nl);
        if (!d) continue;
        bodyDeltas[i * 3] = d[0];
        bodyDeltas[i * 3 + 1] = d[1];
        bodyDeltas[i * 3 + 2] = d[2];
        activeCount++;
      }
      if (activeCount < 6) continue;

      const entries: Array<{ mesh: THREE.Mesh; idx: number }> = [];
      for (const { mesh, src } of meshes) {
        if (def.garmentsOnly && !src) continue;
        const g = mesh.geometry;
        const pos = g.getAttribute('position') as THREE.BufferAttribute;
        if (!pos) continue;
        const n = pos.count;
        const delta = new Float32Array(n * 3);
        let any = false;
        for (let vi = 0; vi < n; vi++) {
          const bi = src ? src[vi] : vi;
          if (bi < 0 || bi >= map.count) continue;
          const dx = bodyDeltas[bi * 3], dy = bodyDeltas[bi * 3 + 1], dz = bodyDeltas[bi * 3 + 2];
          if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 1e-6) continue;
          delta[vi * 3] = dx;
          delta[vi * 3 + 1] = dy;
          delta[vi * 3 + 2] = dz;
          any = true;
        }
        if (!any) continue;
        g.morphAttributes.position ??= [];
        const idx = g.morphAttributes.position.length;
        g.morphAttributes.position.push(new THREE.BufferAttribute(delta, 3));
        g.morphTargetsRelative = true;
        mesh.morphTargetDictionary = { ...(mesh.morphTargetDictionary ?? {}), [`anat_${def.key}`]: idx };
        mesh.morphTargetInfluences = [...(mesh.morphTargetInfluences ?? []), 0];
        entries.push({ mesh, idx });
      }
      if (entries.length) this.slots.set(def.key, entries);
    }

    for (const { mesh } of meshes) mesh.geometry.dispose();
    this.apply(this.values);
  }

  /** Apply all anatomical body shape weights live (zero geometry rebuild, instant 60 FPS slider response!). */
  apply(next: Partial<AnatomicalShapeControls>): void {
    Object.assign(this.values, next);
    for (const [k, list] of this.slots) {
      const v = clamp(this.values[k], -1.15, 1.30);
      for (const { mesh, idx } of list) {
        if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[idx] = v;
      }
    }
  }
}

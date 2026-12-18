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
const gauss = (d2: number, s = 1) => Math.exp(-d2 / (2 * s * s));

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
      const w = frontOf(m, i) * gauss((h - 0.70) ** 2 / 0.0085 + (ax - 0.088) ** 2 / 0.0030);
      if (w < 0.015) return null;
      // Full natural anterior + mild lateral/inferior mammary volume expansion
      const sgn = x >= 0 ? 1 : -1;
      return [(nx * 0.28 + sgn * 0.14) * 0.036 * w, (ny * 0.18 - 0.18) * 0.030 * w, (Math.max(0.25, nz) * 0.85 + 0.35) * 0.042 * w];
    },
  },
  {
    key: 'bustShape',
    deltaAt: (m, i) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      const w = frontOf(m, i) * gauss((h - 0.69) ** 2 / 0.010 + (ax - 0.088) ** 2 / 0.0034);
      if (w < 0.015) return null;
      // +1 = high round lifted athletic upper pole; -1 = natural teardrop / mature gravity settle
      const upperPole = clamp((h - 0.68) / 0.10, -1, 1);
      return [0, 0.026 * w, 0.016 * upperPole * w];
    },
  },
  {
    key: 'bustSpacing',
    deltaAt: (m, i) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], x = m.pos[i * 3], ax = Math.abs(x);
      const w = frontOf(m, i) * gauss((h - 0.70) ** 2 / 0.0085 + (ax - 0.085) ** 2 / 0.0032);
      if (w < 0.015) return null;
      const sgn = x >= 0 ? 1 : -1;
      return [sgn * 0.022 * w, 0, 0];
    },
  },
  {
    key: 'bustFullness',
    deltaAt: (m, i, nx, ny, nz) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      // +1 = full heavy lower teardrop pole; -1 = high firm upper athletic pole
      const lowerW = frontOf(m, i) * gauss((h - 0.625) ** 2 / 0.0055 + (ax - 0.088) ** 2 / 0.0034);
      const upperW = frontOf(m, i) * gauss((h - 0.775) ** 2 / 0.0050 + (ax - 0.086) ** 2 / 0.0032);
      if (lowerW < 0.015 && upperW < 0.015) return null;
      const dz = (lowerW * 0.024 - upperW * 0.014) * (Math.max(0.25, nz) * 0.7 + 0.3);
      const dy = -lowerW * 0.018 + upperW * 0.006;
      const dx = nx * (lowerW * 0.010 - upperW * 0.004);
      return [dx, dy + ny * 0.004 * lowerW, dz];
    },
  },
  {
    key: 'cleavageBridge',
    garmentsOnly: true,
    deltaAt: (m, i) => {
      if (m.region[i] !== REGION.torso) return null;
      const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
      // Smooth sternum fabric bridge between breasts so shirts/sweaters/blazers drape across a bra naturally!
      const w = frontOf(m, i) * gauss((h - 0.695) ** 2 / 0.0075 + ax * ax / 0.0024);
      if (w < 0.02) return null;
      return [0, 0.004 * w, 0.024 * w];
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
      let w = 0;
      if (r === REGION.upperArm) w = gauss((m.armT[i] - 0.12) ** 2, 0.12);
      else if (r === REGION.torso) {
        const h = m.torsoH[i], ax = Math.abs(m.pos[i * 3]);
        w = gauss((h - 0.90) ** 2 / 0.007 + (ax - 0.155) ** 2 / 0.0045);
      }
      if (w < 0.015) return null;
      const sgn = m.pos[i * 3] >= 0 ? 1 : -1;
      return [(nx * 0.65 + sgn * 0.45) * 0.024 * w, (ny * 0.45 + 0.35) * 0.018 * w, nz * 0.018 * w];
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

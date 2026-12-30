/**
 * dress.ts — put an outfit on a body: garments (cut from the body), hair, beard, brows and gear, built for the body as
 * it is shaped now; skin hidden where opaque clothes cover it (no poke-through); skin, lips, teeth and tongue painted.
 * Call apply() again after the body shape changes.
 */
import * as THREE from 'three';
import { seatTongue } from '../mouthSeat';
import { buildBodyMap, REGION, type BodyMap } from './bodyMap';
import { garmentSteps, coverMask, TEMPLATES } from './garments';
import { buildShoes } from './shoes';
import { headRefineOf } from '../headRefine';
import { restNormals, wearNormalSteps } from '../ownNormals';
import { spreadToAppended, upsampleOnBody } from '../../head/refineBody';
import { buildHair, buildBeard, buildBrows, buildLashes, buildTearLine, decodeHairShape, HAIR_STYLES, BEARD_STYLES, BROW_STYLES, type HairShape } from './hair';
import { buildAccessory } from './accessories';
import { buildArgillaHair, argillaHandles } from './argillaHair';
import { SpringBones, type CapsuleSpec, type SpringChainSpec } from '../../character/springBones';
import { ClothSim, type ClothSimSpec } from '../../character/clothSim';
import { rigHangingHair } from './hairSprings';
import { SoftBody, stripSoftMorphs } from '../softBody';
import { PoseMuscleFlex } from '../poseMuscleFlex';
import { AnatomicalShapeMorphs } from '../anatomicalMorphs';
import { InternalAnatomyRig } from '../internalAnatomy';
import { buildAnatomicalBrows } from '../anatomicalBrows';
import { buildEyelashes } from '../eyelashes';
import { GarmentWindRig, DEFAULT_WIND_ENV, type WindEnvironment } from '../garmentWind';
import type { AnatomicalShapeControls, SoftTissueBiomechanics } from '../../character/humanPhysiology';
import { GARMENT_BY_ID, ACCESSORY_BY_ID, type OutfitSelection } from './catalog';

/** base layers added for modesty (not in the catalogue) */
const TEMPLATES_EXTRA = {
  briefs: { id: 'briefs', slot: 'bottom', offset: 0.002, cut: { torso: [-1, 0.2] as [number, number], legs: [0, 0.07] as [number, number] } },
  bra: { id: 'bra', slot: 'top', offset: 0.002, cut: { torso: [0.6, 0.86] as [number, number], neckline: { kind: 'scoop' as const, depth: 0.1 } } },
} satisfies Record<string, import('./garments').GarmentTemplate>;

/** a photo-placed eyeball's size against the kit's (15.7 mm radius → 12.6 mm, a real eye) */
export const EYE_FIT = 0.8;

export class AvatarDresser {
  readonly body: THREE.SkinnedMesh;
  private fullIndex: THREE.BufferAttribute;
  private items: THREE.Object3D[] = [];
  private addedBones: THREE.Bone[] = [];
  /** hair (ponytails, long hair) on spring bones: step it with update(dt) */
  springs: SpringBones | null = null;
  /** soft-body jiggle (chest, belly, glutes, arms, thighs) */
  soft: SoftBody | null = null;
  /** live pose-space muscle flexing (biceps, deltoids, pectorals/core, back/traps, quads, calves) */
  muscles: PoseMuscleFlex | null = null;
  /** procedural anatomical body shape morphs (bust, glutes, hip flare, pecs, delts, visceral fat, limb build) */
  anatomical: AnatomicalShapeMorphs | null = null;
  /** persisted anatomical shape slider values applied identically to body + garments on every apply() */
  anatomicalShapes: Partial<AnatomicalShapeControls> = {};
  /** real 3D skeleton-parented internal organs (heart, lungs, diaphragm, liver, stomach, kidneys, GI, ribcage) */
  readonly organs = new InternalAnatomyRig();
  /** real-time directional wind & fabric flutter bound onto all worn garments */
  garmentWind: GarmentWindRig | null = null;
  /** live wind tunnel environment (speed m/s, direction deg, gustiness) shared across garments, XPBD cloth & hair */
  windEnv: WindEnvironment = { ...DEFAULT_WIND_ENV };
  /** 0..0.90 X-Ray anatomy cutaway visibility (0 = opaque skin & hidden organs; >0 = translucent glass + live organs) */
  private xrayAmount = 0;
  /** optional multi-view projected garment textures keyed by slot (preserved across redress) */
  projectedGarmentMaps: Partial<Record<'full' | 'top' | 'outer' | 'bottom', THREE.Texture>> = {};
  private wornBySlot: Partial<Record<import('./garments').Slot, THREE.SkinnedMesh[]>> = {};
  private baseMorphs = 0;
  private likenessIndex = 0;
  private eyes: Array<{ mesh: THREE.Mesh; idx: number }> = [];
  /** the reference's measured hair volume, worn when the outfit's hairstyle is the one it was measured with */
  hairShape: HairShape | null = null;
  /** the hairstyle that is already in the head's own picture (a turntable head): worn without growing hair on the scalp */
  paintedHair: string | null = null;

  /**
   * The teeth and tongue are seated against the fitted lips. The likeness moves the lips (a fit is made of the face's
   * surface) but not the kit's teeth inside them, and the kit itself keeps them deep (15 mm behind the lip's front,
   * the upper edge above the lip line), so an open mouth showed no upper teeth at all. Measured on the fitted mouth's
   * midline: the upper incisors' edge 1.5 mm below the upper lip's edge, the lower teeth's top 1 mm under the lower
   * lip's, their fronts 11 mm behind the lips' front (a real lip's thickness). The tongue moves with the lower arch.
   */
  private teethFollowMouth(d: Float32Array): void {
    const g = this.body.geometry, reg = (g.getAttribute('_region') ?? g.getAttribute('_REGION')) as THREE.BufferAttribute | undefined;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    if (!reg) return;
    const at = (i: number, c: number) => (c === 0 ? pos.getX(i) : c === 1 ? pos.getY(i) : pos.getZ(i)) + d[i * 3 + c];
    const teeth: number[] = [], tongue: number[] = [];
    for (let i = 0; i < pos.count; i++) { const r = reg.getX(i); if (r === REGION.teeth) teeth.push(i); else if (r === REGION.tongue) tongue.push(i); }
    if (teeth.length < 16) return;
    // the two arches are separate pieces of the mesh (they overlap in height in a closed bite)
    const par = new Map<number, number>(teeth.map((i) => [i, i]));
    const find = (a: number): number => { let r = a; while (par.get(r) !== r) r = par.get(r)!; par.set(a, r); return r; };
    const index = g.getIndex();
    if (!index) return;
    for (let t = 0; t + 2 < index.count; t += 3) {
      const a = index.getX(t), b = index.getX(t + 1), c = index.getX(t + 2);
      if (par.has(a) && par.has(b) && par.has(c)) { par.set(find(a), find(b)); par.set(find(b), find(c)); }
    }
    const pieces = new Map<number, number[]>();
    for (const i of teeth) { const r = find(i); if (!pieces.has(r)) pieces.set(r, []); pieces.get(r)!.push(i); }
    const arches = [...pieces.values()].filter((m) => m.length > 8).sort((a, b) => b.reduce((s, i) => s + pos.getY(i), 0) / b.length - a.reduce((s, i) => s + pos.getY(i), 0) / a.length);
    if (arches.length < 2) return;
    const upper = arches[0], cx = upper.reduce((s, i) => s + pos.getX(i), 0) / upper.length;
    const uEdge = upper.reduce((m, i) => Math.min(m, at(i, 1)), Infinity), front = teeth.reduce((m, i) => Math.max(m, at(i, 2)), -Infinity);
    // the lip line on the fitted midline: where the lips meet, the mouth's seam holds the most vertices
    const lip: number[] = [];
    for (let i = 0; i < pos.count; i++) if (reg.getX(i) === REGION.lips && Math.abs(pos.getX(i) - cx) < 0.004) lip.push(i);
    if (lip.length < 6) return;
    const bins = new Map<number, number[]>();
    for (const i of lip) { const k = Math.round(at(i, 1) / 0.0005); if (!bins.has(k)) bins.set(k, []); bins.get(k)!.push(i); }
    let best = 0, yLine = 0;
    for (const [k, ids] of bins) if (ids.length > best) { best = ids.length; yLine = k * 0.0005; }
    const baseFront = teeth.reduce((m, i) => Math.max(m, pos.getZ(i)), -Infinity);
    const lipFront = lip.reduce((m, i) => Math.max(m, at(i, 2)), -Infinity);
    const baseLipFront = lip.reduce((m, i) => Math.max(m, pos.getZ(i)), -Infinity);
    // Preserve at least the neutral anatomical lip-over-teeth clearance (~14.5 mm+) so teeth can retract with
    // recessed lips, adjust subtly vertically, and NEVER shoot forward out through closed lips or smiles!
    const targetClearance = Math.max(0.0145, baseLipFront - baseFront);
    const rawDy = yLine - 0.0015 - uEdge;
    const rawDz = lipFront - targetClearance - front;
    const dy = Math.max(-0.006, Math.min(0.0035, rawDy));
    const dz = Math.max(-0.010, Math.min(0.0015, rawDz));
    this.body.userData.teethSeat = { dy, dz, rawDy, rawDz, yLine, uEdge, front, lipFront };   // what was measured (debug)
    if (Math.abs(rawDy) > 0.015 || Math.abs(rawDz) > 0.018) return;                  // a mouth this far off is not a lip line: leave it
    for (const i of [...teeth, ...tongue]) { d[i * 3 + 1] += dy; d[i * 3 + 2] += dz; }
  }

  /** Wear a fitted face (lookFitter Likeness: body vertex ids + deltas in 0.25 mm units), or none. Call before apply(). */
  setLikeness(l: { v: number[]; d: string; eye?: { L: [number, number, number]; R: [number, number, number]; zOffsetM?: number } } | null | undefined): void {
    const attr = this.body.geometry.morphAttributes.position![this.likenessIndex] as THREE.BufferAttribute;
    (attr.array as Float32Array).fill(0);
    if (l) {
      const bin = atob(l.d);
      l.v.forEach((vi, k) => {
        for (let c = 0; c < 3; c++) { let b = bin.charCodeAt(k * 3 + c); if (b > 127) b -= 256; attr.array[vi * 3 + c] = b * 0.00025; }
      });
    }
    // on a refined head (headRefine.ts) a fit stored per cage vertex is brought up to the level it is worn at; one
    // made on the refined head itself (the face brushes) already names the appended vertices
    const plan = headRefineOf(this.body.geometry);
    if (l && plan && !l.v.some((vi) => vi >= plan.bodyCount)) upsampleOnBody(plan, attr.array as Float32Array, 3);
    if (l) this.teethFollowMouth(attr.array as Float32Array);
    this.body.morphTargetInfluences![this.likenessIndex] = l ? 1 : 0;
    // eyeballs: compute both sockets first, enforce tight bilateral Z symmetry (<= 0.25 mm) so left & right
    // corneas never sit at noticeably different depths in 3/4 or side-profile views!
    const bp = this.body.geometry.getAttribute('position') as THREE.BufferAttribute;
    const eyePlans: Array<{ e: { mesh: THREE.Mesh; idx: number }; c: THREE.Vector3; r: number; k0: number; m: THREE.Vector3; cnt: number; at?: [number, number, number] }> = [];
    for (const e of this.eyes) {
      const ea = e.mesh.geometry.morphAttributes.position![e.idx] as THREE.BufferAttribute;
      (ea.array as Float32Array).fill(0);
      if (l) {
        const ep = e.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
        const c = new THREE.Vector3(); for (let k = 0; k < ep.count; k++) c.add(new THREE.Vector3().fromBufferAttribute(ep, k)); c.divideScalar(ep.count);
        let r = 0; for (let k = 0; k < ep.count; k++) r = Math.max(r, c.distanceTo(new THREE.Vector3().fromBufferAttribute(ep, k)));
        const m = new THREE.Vector3(); let cnt = 0;
        const lowerRimZs: number[] = [];
        const upperRimZs: number[] = [];
        const baseLowerRimZs: number[] = [];
        const baseUpperRimZs: number[] = [];
        let lidLowerY = Infinity, lidUpperY = -Infinity;
        for (let vi = 0; vi < bp.count; vi++) {
          const rx = bp.getX(vi) - c.x, ry = bp.getY(vi) - c.y, rz = bp.getZ(vi) - c.z;
          const dd = Math.hypot(rx, ry, rz);
          if (dd < r * 0.95 || dd > r * 1.45 || rz < 0) continue;
          const dx = attr.array[vi * 3], dy = attr.array[vi * 3 + 1], dz = attr.array[vi * 3 + 2];
          m.x += dx; m.y += dy; m.z += dz; cnt++;
          const bz = bp.getZ(vi);
          const fz = bz + dz;
          const fy = bp.getY(vi) + dy;
          if (Math.abs(rx) < r * 0.44 && dd < r * 1.32) {
            if (ry < -r * 0.10 && ry > -r * 1.15) { lowerRimZs.push(fz); baseLowerRimZs.push(bz); }
            else if (ry > r * 0.10 && ry < r * 1.15) { upperRimZs.push(fz); baseUpperRimZs.push(bz); }
          }
          if (fy < lidLowerY) lidLowerY = fy;
          if (fy > lidUpperY) lidUpperY = fy;
        }
        if (cnt) m.divideScalar(cnt);
        const sockAvgX = m.x, sockAvgY = m.y;
        const side = /Left/.test(e.mesh.name + (e.mesh.parent?.name ?? '')) || (c.x > 0 && !/Right/.test(e.mesh.name + (e.mesh.parent?.name ?? ''))) ? 'L' : 'R';
        const at = l.eye?.[side];
        const otherAt = l.eye?.[side === 'L' ? 'R' : 'L'];
        if (at) {
          let az = at[2];
          if (otherAt && Math.abs(at[2] - otherAt[2]) > 0.00025) {
            az = (at[2] + otherAt[2]) * 0.5 + Math.sign(at[2] - otherAt[2]) * 0.000125;
          }
          m.set(at[0], at[1], az);
        }
        const k0 = at ? EYE_FIT : 1;
        const zUserOff = l.eye?.zOffsetM ?? 0;
        if (at) m.z += r * (1 - k0) + zUserOff;
        // Clamp lateral/vertical eyeball center drift relative to the fitted orbital socket so eyeballs NEVER
        // escape sideways through the canthus or drop down onto the cheek!
        if (cnt > 6) {
          m.x = Math.max(sockAvgX - 0.0042, Math.min(sockAvgX + 0.0042, m.x));
          m.y = Math.max(sockAvgY - 0.0048, Math.min(sockAvgY + 0.0038, m.y));
        }
        const pctZ = (arr: number[], q: number) => {
          if (!arr.length) return NaN;
          const s = arr.slice().sort((a, b) => a - b);
          return s[Math.min(s.length - 1, Math.floor(s.length * q))];
        };
        const loApex = pctZ(lowerRimZs, 0.72);
        const upApex = pctZ(upperRimZs, 0.72);
        const baseLoApex = pctZ(baseLowerRimZs, 0.72);
        const baseUpApex = pctZ(baseUpperRimZs, 0.72);
        const fittedApexZ = Number.isFinite(loApex) && Number.isFinite(upApex)
          ? (loApex * 0.55 + upApex * 0.45)
          : (Number.isFinite(loApex) ? loApex : upApex);
        const baseApexZ = Number.isFinite(baseLoApex) && Number.isFinite(baseUpApex)
          ? (baseLoApex * 0.55 + baseUpApex * 0.45)
          : (Number.isFinite(baseLoApex) ? baseLoApex : baseUpApex);
        // Preserve the neutral anatomical eyelid-over-cornea overhang (~3.5–4.5 mm on body.glb) instead of
        // clamping the cornea flush with the outer orbital rim — prevents bulging eyeballs poking past eyelids!
        if (Number.isFinite(fittedApexZ) && Number.isFinite(baseApexZ)) {
          const lidDeltaZ = fittedApexZ - baseApexZ;
          // Scaled 12.6 mm cornea nests cleanly behind the eyelid margin (preserve real orbital overhang; never bulge!)
          const targetCenterZ = c.z + lidDeltaZ + r * (1 - k0) * 0.45 + zUserOff;
          const minCenterZ = targetCenterZ - 0.0022;
          const maxCenterZ = targetCenterZ + 0.0004;
          if (c.z + m.z < minCenterZ) m.z = minCenterZ - c.z;
          else if (c.z + m.z > maxCenterZ) m.z = maxCenterZ - c.z;
        }
        const lidMidY = (lidLowerY + lidUpperY) * 0.5;
        if (cnt > 6 && Number.isFinite(lidMidY) && c.y + m.y < lidMidY - 0.0016) {
          m.y = lidMidY - 0.0016 - c.y;
        }
        eyePlans.push({ e, c, r, k0, m, cnt, at });
      } else {
        delete e.mesh.userData.eyeMove; delete e.mesh.userData.eyeScale;
        ea.needsUpdate = true;
        e.mesh.morphTargetInfluences![e.idx] = 0;
        e.mesh.geometry.dispose();
      }
    }
    // Post-clamp bilateral cornea Z-symmetry (<= 0.25 mm) and Y-symmetry (<= 0.8 mm)
    if (eyePlans.length === 2) {
      const z0 = eyePlans[0].c.z + eyePlans[0].m.z + eyePlans[0].r * eyePlans[0].k0;
      const z1 = eyePlans[1].c.z + eyePlans[1].m.z + eyePlans[1].r * eyePlans[1].k0;
      const diff = z0 - z1;
      if (Math.abs(diff) > 0.00025) {
        const midZ = (z0 + z1) * 0.5;
        const halfCap = Math.sign(diff) * 0.000125;
        eyePlans[0].m.z = (midZ + halfCap) - eyePlans[0].c.z - eyePlans[0].r * eyePlans[0].k0;
        eyePlans[1].m.z = (midZ - halfCap) - eyePlans[1].c.z - eyePlans[1].r * eyePlans[1].k0;
      }
      const y0 = eyePlans[0].c.y + eyePlans[0].m.y;
      const y1 = eyePlans[1].c.y + eyePlans[1].m.y;
      const yDiff = y0 - y1;
      if (Math.abs(yDiff) > 0.0008) {
        const midY = (y0 + y1) * 0.5;
        const halfY = Math.sign(yDiff) * 0.0004;
        eyePlans[0].m.y = (midY + halfY) - eyePlans[0].c.y;
        eyePlans[1].m.y = (midY - halfY) - eyePlans[1].c.y;
      }
    }
    const bn = this.body.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    for (const { e, c, r, k0, m, cnt, at } of eyePlans) {
      const ea = e.mesh.geometry.morphAttributes.position![e.idx] as THREE.BufferAttribute;
      const ep = e.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      if (cnt || at) for (let k = 0; k < ep.count; k++) ea.setXYZ(k, m.x + (k0 - 1) * (ep.getX(k) - c.x), m.y + (k0 - 1) * (ep.getY(k) - c.y), m.z + (k0 - 1) * (ep.getZ(k) - c.z));
      if (bn && (cnt || at)) for (let vi = 0; vi < bp.count; vi++) {
        const x = bp.getX(vi) - c.x, y = bp.getY(vi) - c.y, z = bp.getZ(vi) - c.z, dd = Math.hypot(x, y, z);
        if (dd > r * 1.6 || bn.getX(vi) * x + bn.getY(vi) * y + bn.getZ(vi) * z > -0.35 * dd) continue;
        const kc = k0 * 1.08 - 1;
        attr.array[vi * 3] = m.x + kc * x; attr.array[vi * 3 + 1] = m.y + kc * y; attr.array[vi * 3 + 2] = m.z + kc * z;
      }
      e.mesh.userData.eyeMove = [m.x, m.y, m.z]; e.mesh.userData.eyeScale = k0;
      ea.needsUpdate = true;
      e.mesh.morphTargetInfluences![e.idx] = 1;
      e.mesh.geometry.dispose();
    }
    attr.needsUpdate = true;
    this.body.geometry.dispose();                     // morph textures are rebuilt from the new values
  }
  /** the body's shape is set before apply() and never changes after (a cast avatar that bakes its shape): garments
   *  then carry one summed body shape (body_static), which makes dressing several times faster */
  staticShape = false;
  /** set false for cast/musician avatars that don't run per-frame soft-body jiggle morphs */
  enableSoftBody = true;
  /** set false to disable pose-space muscle flexing morphs */
  enableMuscleFlex = true;
  /** set false to skip building internal 3D organs (zero cost when hidden regardless) */
  enableInternalOrgans = true;
  /** live anatomical shape slider update (60 FPS morph weights on both body and garments, zero redress) */
  setAnatomicalShapes(shapes: Partial<AnatomicalShapeControls>): void {
    this.anatomicalShapes = { ...this.anatomicalShapes, ...shapes };
    this.anatomical?.apply(this.anatomicalShapes);
  }
  /** couple soft-tissue viscoelastic spring frequency & damping to real human body composition & age */
  applySoftTissueBiomechanics(b: SoftTissueBiomechanics): void {
    this.soft?.applyBiomechanics(b);
  }
  /**
   * Toggle translucent X-Ray Anatomy Cutaway (`0` = opaque skin/garments, organs hidden;
   * `0.05..0.90` = glass shell revealing the beating Heart, breathing Lungs, Diaphragm, Liver, Stomach & Ribcage).
   */
  setXRayCutaway(amount: number): void {
    const amt = Math.max(0, Math.min(0.90, amount));
    this.xrayAmount = amt;
    const on = amt > 0.02;
    this.organs.setVisible(on);
    const shellOpacity = on ? Math.max(0.14, 1 - amt * 0.86) : 1;
    const applyShellMat = (mat: THREE.Material | THREE.Material[] | null | undefined, isHairOrGear = false) => {
      if (!mat) return;
      const mats = Array.isArray(mat) ? mat : [mat];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if (!('opacity' in std)) continue;
        if (on) {
          if (std.userData._preXray === undefined) {
            std.userData._preXray = { transparent: std.transparent, opacity: std.opacity, depthWrite: std.depthWrite, side: std.side };
          }
          std.transparent = true;
          std.opacity = isHairOrGear ? Math.max(0.08, shellOpacity * 0.42) : Math.max(0.18, shellOpacity);
          std.depthWrite = false;
          std.side = THREE.FrontSide;
        } else if (std.userData._preXray) {
          const prev = std.userData._preXray as { transparent: boolean; opacity: number; depthWrite: boolean; side: THREE.Side };
          std.transparent = prev.transparent;
          std.opacity = prev.opacity;
          std.depthWrite = prev.depthWrite;
          std.side = prev.side;
          delete std.userData._preXray;
        }
        std.needsUpdate = true;
      }
    };
    applyShellMat(this.body.material, false);
    this.body.renderOrder = on ? 2 : 0;
    for (const it of this.items) {
      it.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const isGarment = !!m.userData.src;
        applyShellMat(m.material, !isGarment);
        m.renderOrder = on ? (isGarment ? 3 : 2) : 0;
      });
    }
  }
  get xrayCutaway(): number { return this.xrayAmount; }
  /** live garment mesh lookup by slot (for Multi-View Garment Texture Projection) */
  getGarmentMeshesBySlot(): Partial<Record<import('./garments').Slot, THREE.SkinnedMesh[]>> { return this.wornBySlot; }
  /** bind projected turnaround textures onto currently worn garments without losing fabric normal/roughness weave */
  applyProjectedGarmentMaps(maps: Partial<Record<'full' | 'top' | 'outer' | 'bottom', THREE.Texture>>): number {
    this.projectedGarmentMaps = { ...this.projectedGarmentMaps, ...maps };
    let applied = 0;
    for (const slot of ['full', 'outer', 'top', 'bottom'] as const) {
      const tex = this.projectedGarmentMaps[slot];
      const meshes = this.wornBySlot[slot];
      if (!tex || !meshes?.length) continue;
      for (const m of meshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (!mat || !('map' in mat)) continue;
        mat.map = tex;
        mat.color.set(0xffffff);
        mat.needsUpdate = true;
        applied++;
      }
    }
    return applied;
  }
  clearProjectedGarmentMaps(): void {
    for (const tex of Object.values(this.projectedGarmentMaps)) tex?.dispose();
    this.projectedGarmentMaps = {};
  }
  /** skirts as simulated cloth */
  cloth: ClothSim | null = null;
  map: BodyMap | null = null;

  constructor(readonly scene: THREE.Object3D) {
    let body: THREE.SkinnedMesh | null = null;
    scene.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && (m.geometry.getAttribute('_region') || m.geometry.getAttribute('_REGION'))) body = m;
    });
    if (!body) throw new Error('AvatarDresser: no body with body regions (re-export the kit body)');
    this.body = body;
    // its own geometry: clones of one avatar share geometry, and dressing rewrites the index (hidden skin) and colours
    this.body.geometry = this.body.geometry.clone();
    this.fullIndex = (this.body.geometry.getIndex() as THREE.BufferAttribute).clone();
    seatTongue(this.body.geometry, REGION.teeth, REGION.tongue);
    this.body.geometry.userData.wholeIndex = this.fullIndex.array;      // the skin's shape is worked out over all of it, also what clothes hide
    // the likeness slot: a face fitted to a reference photo, as one more relative blend shape (expressions stack on it)
    const g = this.body.geometry, n = g.getAttribute('position').count;
    g.morphAttributes.position ??= [];
    this.likenessIndex = g.morphAttributes.position.length;
    g.morphAttributes.position.push(new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.morphTargetsRelative = true;
    this.body.morphTargetDictionary = { ...(this.body.morphTargetDictionary ?? {}), likeness: this.likenessIndex };
    this.body.morphTargetInfluences = [...(this.body.morphTargetInfluences ?? []), 0];
    // the eyeballs get a likeness slot too: they follow their socket
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m === this.body || !/^Eye/.test(m.name + (m.parent?.name ?? ''))) return;
      const eg = m.geometry = m.geometry.clone(), en = eg.getAttribute('position').count;
      eg.morphAttributes.position ??= [];
      const idx = eg.morphAttributes.position.length;
      eg.morphAttributes.position.push(new THREE.BufferAttribute(new Float32Array(en * 3), 3));
      eg.morphTargetsRelative = true;
      m.morphTargetDictionary = { ...(m.morphTargetDictionary ?? {}), likeness: idx };
      m.morphTargetInfluences = [...(m.morphTargetInfluences ?? []), 0];
      this.eyes.push({ mesh: m, idx });
    });
    this.baseMorphs = this.body.geometry.morphAttributes.position?.length ?? 0;
  }

  /** every mesh carrying body_* blend shapes (body + garments), for applyBodyShape */
  morphMeshes(): THREE.Mesh[] {
    // the body, the eyeballs (they carry the body shapes too) and every garment
    const out: THREE.Mesh[] = [];
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.morphTargetDictionary && Object.keys(m.morphTargetDictionary).some((k) => k.startsWith('body_'))) out.push(m);
    });
    return out;
  }

  clear(): void {
    for (const it of this.items) {
      it.removeFromParent();
      it.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); } });
    }
    this.items = [];
    for (const b of this.addedBones) b.removeFromParent();
    this.addedBones = [];
    this.springs = null;
    this.cloth = null;                         // its render mesh sits beside the skirt, so it left with the garment
    this.soft = null;
    this.muscles = null;
    this.anatomical = null;
    this.garmentWind = null;
    this.organs.dispose();
    this.wornBySlot = {};
    stripSoftMorphs(this.body, this.baseMorphs);
    if (this.body.morphTargetDictionary) {
      for (const k of Object.keys(this.body.morphTargetDictionary)) {
        if (k.startsWith('muscle_') || k.startsWith('anat_')) delete this.body.morphTargetDictionary[k];
      }
    }
    this.body.geometry.setIndex(this.fullIndex.clone());
  }

  /** step the simulations (pose-space muscles, soft-body jiggle/tremors, universal cloth wind, spring-bone hair, XPBD cloth); call once a frame after pose */
  update(dt: number, exertion = 0, breathPhase = 0.5, clockSec = 0): void {
    const windVec = this.garmentWind ? this.garmentWind.update(dt, this.windEnv, clockSec) : null;
    if (windVec && this.cloth) {
      this.cloth.wind.copy(windVec);
    }
    this.muscles?.update(dt, exertion, breathPhase);
    this.soft?.update(dt, breathPhase);
    this.springs?.update(dt);
    this.cloth?.update(dt);
  }

  /**
   * Universal post-morph anatomical eyeball seating:
   * MakeHuman's base eyeballs are oversized (15.85 mm radius vs. real human 12.0–12.5 mm), so narrow/female/
   * low-mass/aged or face-sculpted orbital rims can let the lower globe punch straight through the lower eyelid.
   * After `buildBodyMap(this.body)` has evaluated all active `body_*`, `sculpt_*`, and `likeness` morphs, this
   * scales oversized globes to an anatomical radius (`<= 0.84`) and measures the actual morphed lower/upper lid
   * skin around BOTH eyes, retracting both eyeballs symmetrically along `-Z` whenever any lower/outer eyelid
   * vertex has `< 0.8 mm` clearance behind the skin.
   */
  private seatEyesAnatomically(map: BodyMap): void {
    if (!this.eyes.length) return;
    const nBody = map.count;
    const faceSkin: Array<{ x: number; y: number; z: number }> = [];
    const headYMin = map.head.eyeL.y - 0.05;
    const headYMax = map.head.eyeL.y + 0.05;
    const headZMin = map.head.eyeL.z - 0.04;
    for (let vi = 0; vi < nBody; vi++) {
      if (map.region[vi] !== REGION.skin) continue;
      const y = map.pos[vi * 3 + 1], z = map.pos[vi * 3 + 2];
      if (y < headYMin || y > headYMax || z < headZMin) continue;
      if (map.normal[vi * 3 + 2] < 0.28) continue;
      faceSkin.push({ x: map.pos[vi * 3], y, z });
    }
    if (faceSkin.length < 24) return;

    type EyeEval = {
      e: { mesh: THREE.Mesh; idx: number };
      baseC: THREE.Vector3;
      baseR: number;
      curC: THREE.Vector3;
      curR: number;
      prevMove: [number, number, number];
      prevScale: number;
      targetScale: number;
      needBackZ: number;
    };
    const evals: EyeEval[] = [];

    for (const e of this.eyes) {
      const ep = e.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const ea = e.mesh.geometry.morphAttributes.position![e.idx] as THREE.BufferAttribute;
      const baseC = new THREE.Vector3();
      for (let k = 0; k < ep.count; k++) baseC.add(new THREE.Vector3().fromBufferAttribute(ep, k));
      baseC.divideScalar(ep.count);
      let baseR = 0;
      for (let k = 0; k < ep.count; k++) baseR = Math.max(baseR, baseC.distanceTo(new THREE.Vector3().fromBufferAttribute(ep, k)));

      const prevMove = (e.mesh.userData.eyeMove as [number, number, number] | undefined) ?? [0, 0, 0];
      const prevScale = (e.mesh.userData.eyeScale as number | undefined) ?? 1;
      // Scale MakeHuman's 15.85 mm globe down to a real anatomical ~13.0 mm radius on non-likeness looks too!
      const targetScale = prevScale < 0.9 ? prevScale : 0.84;

      // Evaluate current morphed eye vertices (all body_* + sculpt_* + current likeness morphs)
      const mp = e.mesh.geometry.morphAttributes.position ?? [];
      const inf = e.mesh.morphTargetInfluences ?? [];
      const curC = new THREE.Vector3();
      const vTmp = new THREE.Vector3();
      const pts: Array<{ x: number; y: number; z: number }> = [];
      for (let k = 0; k < ep.count; k++) {
        vTmp.fromBufferAttribute(ep, k);
        for (let m = 0; m < mp.length; m++) {
          const w = inf[m];
          if (!w) continue;
          const a = mp[m] as THREE.BufferAttribute;
          vTmp.x += a.getX(k) * w;
          vTmp.y += a.getY(k) * w;
          vTmp.z += a.getZ(k) * w;
        }
        curC.add(vTmp);
        pts.push({ x: vTmp.x, y: vTmp.y, z: vTmp.z });
      }
      curC.divideScalar(ep.count);
      let curR = 0;
      for (const pt of pts) curR = Math.max(curR, Math.hypot(pt.x - curC.x, pt.y - curC.y, pt.z - curC.z));

      // Apply the scale reduction ratio to measure exact post-scale globe surface vs actual morphed eyelid skin!
      const scaleRatio = targetScale / Math.max(0.5, prevScale);
      const effR = curR * scaleRatio;
      let maxPoke = 0;
      // Check ONLY anterior eyelid skin (s.z > curC.z + 0.15*effR) — ignore the inner eye-socket back wall!
      for (const s of faceSkin) {
        if (s.z <= curC.z + effR * 0.15) continue;
        const dx = s.x - curC.x;
        const dy = s.y - curC.y;
        const dxy2 = dx * dx + dy * dy;
        if (dxy2 >= effR * effR * 0.96) continue;
        // Focus on lower lid & upper lid margins (`|dy| > 0.28 * effR`, i.e., skin that MUST cover the globe!)
        if (dy > -effR * 0.24 && dy < effR * 0.34) continue;
        const globeZAtSkin = curC.z + Math.sqrt(Math.max(0, effR * effR - dxy2));
        // Require at least 0.8 mm of eyelid skin thickness in front of the scaled eyeball
        const poke = globeZAtSkin - (s.z - 0.0008);
        if (poke > maxPoke) maxPoke = poke;
      }
      evals.push({ e, baseC, baseR, curC, curR, prevMove, prevScale, targetScale, needBackZ: Math.min(0.0045, maxPoke) });
      void ea;
    }

    // Apply symmetric worst-case retraction across BOTH eyes so left & right corneas stay 100% level!
    const symBackZ = evals.reduce((m, x) => Math.max(m, x.needBackZ), 0);
    for (const ev of evals) {
      const scaleChanged = Math.abs(ev.targetScale - ev.prevScale) > 1e-4;
      if (!scaleChanged && symBackZ <= 1e-5) continue;
      // When shrinking from 1.0 -> 0.84 without a likeness, keep the cornea recessed slightly cleanly inside lids
      const shrinkCompZ = scaleChanged ? ev.baseR * (1 - ev.targetScale) * 0.38 : 0;
      const newMx = ev.prevMove[0];
      const newMy = ev.prevMove[1];
      const newMz = ev.prevMove[2] + shrinkCompZ - symBackZ;
      const ea = ev.e.mesh.geometry.morphAttributes.position![ev.e.idx] as THREE.BufferAttribute;
      const ep = ev.e.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const k0 = ev.targetScale;
      for (let k = 0; k < ep.count; k++) {
        ea.setXYZ(
          k,
          newMx + (k0 - 1) * (ep.getX(k) - ev.baseC.x),
          newMy + (k0 - 1) * (ep.getY(k) - ev.baseC.y),
          newMz + (k0 - 1) * (ep.getZ(k) - ev.baseC.z),
        );
      }
      ev.e.mesh.userData.eyeMove = [newMx, newMy, newMz];
      ev.e.mesh.userData.eyeScale = k0;
      ea.needsUpdate = true;
      ev.e.mesh.morphTargetInfluences![ev.e.idx] = 1;
      ev.e.mesh.geometry.dispose();
    }
  }

  apply(sel: OutfitSelection, skin: string, sliders: Record<string, number> = {}, sculpt?: Record<string, number>): void {
    const steps = this.applySteps(sel, skin, sliders, sculpt);
    while (!steps.next().done);
  }

  /** the same, a garment at a time: `rest` is awaited between the steps once `budgetMs` is spent, so a game that is running keeps its frames (in one go it is 1-3 s of
   *  its thread). The body is half dressed meanwhile: keep it out of sight. */
  async applyPaced(rest: () => Promise<void>, budgetMs: number, sel: OutfitSelection, skin: string, sliders: Record<string, number> = {}, sculpt?: Record<string, number>): Promise<void> {
    const steps = this.applySteps(sel, skin, sliders, sculpt);
    for (let from = performance.now(); !steps.next().done;) if (performance.now() - from >= budgetMs) { await rest(); from = performance.now(); }
  }

  private *applySteps(sel: OutfitSelection, skin: string, sliders: Record<string, number>, sculpt?: Record<string, number>): Generator<void, void> {
    this.clear();
    restNormals(this.body);
    const map = this.map = buildBodyMap(this.body);
    this.seatEyesAnatomically(map);
    yield;
    const parent = this.body.parent ?? this.scene;
    const hide = new Uint8Array(map.count);
    const opaqueMasks: Uint8Array[] = [];
    const wornBySlot: Partial<Record<import('./garments').Slot, THREE.SkinnedMesh[]>> = {};
    this.wornBySlot = wornBySlot;
    const recordSlot = (slot: import('./garments').Slot, mesh: THREE.SkinnedMesh) => {
      (wornBySlot[slot] ??= []).push(mesh);
    };
    const wearItem = function* (this: AvatarDresser, item: { fabric: import('./fabrics').FabricSpec }, t: import('./garments').GarmentTemplate): Generator<void, void> {
      const mesh = yield* garmentSteps(map, t, item.fabric, this.staticShape);
      parent.add(mesh); this.items.push(mesh);
      recordSlot(t.slot, mesh);
      const m = mesh.userData.mask as Uint8Array;
      if (m) opaqueMasks.push(m);
    };
    const wear = function* (this: AvatarDresser, id: string | undefined, slotKey?: 'full' | 'top' | 'outer' | 'bottom' | 'feet' | 'hands'): Generator<void, void> {
      if (!id) return;
      const item = GARMENT_BY_ID.get(id);
      const t = item && TEMPLATES[item.template];
      if (!item || !t) return;
      const ov = slotKey ? sel.garmentOverrides?.[slotKey] : undefined;
      const fabric = ov
        ? {
            ...item.fabric,
            color: ov.color,
            ...(ov.color2 ? { color2: ov.color2 } : {}),
            ...(ov.trimColor ? { trimColor: ov.trimColor } : {}),
            ...(ov.pattern ? { pattern: ov.pattern } : {}),
          }
        : item.fabric;
      const mesh = t.slot === 'feet' ? buildShoes(map, t, fabric) : yield* garmentSteps(map, t, fabric, this.staticShape);
      parent.add(mesh); this.items.push(mesh);
      if (mesh instanceof THREE.SkinnedMesh) recordSlot(t.slot, mesh);
      if (t.id !== 'sandal' && t.id !== 'heel' && t.id !== 'loafer' && t.id !== 'sportsBra') {
        const m = (mesh.userData.mask as Uint8Array | undefined) ?? coverMask(map, t.cut);
        opaqueMasks.push(m);
      }
    };
    // modesty: plain underwear under any outfit that leaves it bare (the skin textures are real skin)
    if (!sel.full && !sel.bottom) yield* wearItem.call(this, { fabric: { color: '#2a2a2e', pattern: 'knit' } }, TEMPLATES_EXTRA.briefs);
    if (!sel.full && !sel.top && (sliders.sex ?? 0.5) < 0.5) yield* wearItem.call(this, { fabric: { color: '#2a2a2e', pattern: 'knit' } }, TEMPLATES_EXTRA.bra);
    yield;
    if (sel.full) yield* wear.call(this, sel.full, 'full'); else { yield* wear.call(this, sel.top, 'top'); yield; yield* wear.call(this, sel.bottom, 'bottom'); }
    yield; yield* wear.call(this, sel.outer, 'outer'); yield; yield* wear.call(this, sel.feet, 'feet'); yield; yield* wear.call(this, sel.hands, 'hands'); yield;

    // Cull inner garment triangles completely hidden underneath outer layers (e.g. dress shirt
    // sleeves/torso under a blazer, or tucked shirt hem inside trousers) so tight arm/torso IK
    // poses never let inner fabric poke or tear through outer garments!
    const erodeCover = (cover: Uint8Array, rings = 1): Uint8Array => {
      let cur = Uint8Array.from(cover);
      const bIdx = map.index;
      for (let r = 0; r < rings; r++) {
        const next = Uint8Array.from(cur);
        for (let k = 0; k < bIdx.length; k += 3) {
          const a = bIdx[k], b = bIdx[k + 1], c = bIdx[k + 2];
          if (!(cur[a] && cur[b] && cur[c])) {
            next[a] = 0; next[b] = 0; next[c] = 0;
          }
        }
        cur = next;
      }
      return cur;
    };
    const cullGarmentUnder = (inner: THREE.SkinnedMesh, interiorMask: Uint8Array): void => {
      const src = inner.userData.src as Int32Array | undefined;
      const gIdx = inner.geometry.getIndex();
      if (!src || !gIdx) return;
      const arr = gIdx.array;
      const kept: number[] = [];
      for (let k = 0; k < arr.length; k += 3) {
        const a = arr[k], b = arr[k + 1], c = arr[k + 2];
        if (interiorMask[src[a]] && interiorMask[src[b]] && interiorMask[src[c]]) continue;
        kept.push(a, b, c);
      }
      if (kept.length !== arr.length) inner.geometry.setIndex(kept);
    };
    const outerMeshes = wornBySlot.outer ?? [];
    const bottomMeshes = wornBySlot.bottom ?? [];
    const topMeshes = wornBySlot.top ?? [];
    if (topMeshes.length && (outerMeshes.length || bottomMeshes.length)) {
      const coverTop = new Uint8Array(map.count);
      for (const om of outerMeshes) {
        const m = om.userData.mask as Uint8Array | undefined;
        if (m) {
          const inner = erodeCover(m, 2);
          for (let i = 0; i < map.count; i++) if (inner[i]) coverTop[i] = 1;
        }
      }
      for (const bm of bottomMeshes) {
        const m = bm.userData.mask as Uint8Array | undefined;
        if (m) {
          const inner = erodeCover(m, 2);
          for (let i = 0; i < map.count; i++) if (inner[i]) coverTop[i] = 1;
        }
      }
      for (const tm of topMeshes) cullGarmentUnder(tm, coverTop);
    }
    if (bottomMeshes.length && outerMeshes.length) {
      const coverBot = new Uint8Array(map.count);
      for (const om of outerMeshes) {
        const m = om.userData.mask as Uint8Array | undefined;
        if (m) {
          const inner = erodeCover(m, 2);
          for (let i = 0; i < map.count; i++) if (inner[i]) coverBot[i] = 1;
        }
      }
      for (const bm of bottomMeshes) cullGarmentUnder(bm, coverBot);
    }

    yield;
    // Hide body skin ONLY deep inside a SINGLE opaque garment's 2-ring eroded interior (never across
    // cross-garment boundaries, sleeve cuffs, armholes, lapels, or necklines!). Eliminates all missing
    // arm/body chunks & seam holes completely while preventing inner skin pokethrough.
    const gloves = wornBySlot.hands?.[0]?.userData.mask as Uint8Array | undefined;      // a hand is hidden by a glove, and by nothing else
    const opaqueInteriors = opaqueMasks.map((m) => {
      const im = erodeCover(m, 2);
      let overNeck = 0; for (let i = 0; i < map.count; i++) if (m[i] && map.region[i] === REGION.neck) overNeck++;      // closed over the neck, its shoulders have no edge near: hide the skin there too
      for (let i = 0; i < map.count; i++) {
        const r = map.region[i];
        if (
          r === REGION.neck || r === REGION.skin || r === REGION.scalp
          || ((r === REGION.hand || r === REGION.nails) && m !== gloves)
          || (r === REGION.torso && map.torsoH[i] >= 0.90 && overNeck < 20)
        ) {
          im[i] = 0;
        }
      }
      return im;
    });
    void hide;
    // the foot inside a closed shoe is not drawn (toes came through the front of every boot as he walked)
    const shoe = GARMENT_BY_ID.get(sel.feet ?? ''), kind_ = shoe ? TEMPLATES[shoe.template] : undefined;
    if (kind_ && !/^(loafer|heel|sandal)$/.test(kind_.id)) {
      const inShoe = new Uint8Array(map.count);
      for (let i = 0; i < map.count; i++) { const r = map.region[i], ankle = map.joints[map.pos[i * 3] > 0 ? 'leftFoot' : 'rightFoot']; if ((r === REGION.foot || (r === REGION.nails && map.legT[i] > 0.9)) && map.pos[i * 3 + 1] < ankle.y - (kind_.cut.shaft !== undefined ? 0.01 : 0.03)) inShoe[i] = 1; }
      opaqueInteriors.push(inShoe);
    }
    const idx = this.fullIndex.array;
    const keep: number[] = [];
    for (let k = 0; k < idx.length; k += 3) {
      const a = idx[k], b = idx[k + 1], c = idx[k + 2];
      let hidden = false;
      for (let gi = 0; gi < opaqueInteriors.length; gi++) {
        const im = opaqueInteriors[gi];
        if (im[a] && im[b] && im[c]) { hidden = true; break; }
      }
      if (hidden) continue;
      keep.push(a, b, c);
    }
    this.body.geometry.setIndex(keep);

    // head: hair (flattened under hats / gone under a helmet), beard, brows, gear
    yield;
    const gear = sel.gear.map((g) => ACCESSORY_BY_ID.get(g)).filter((g): g is NonNullable<typeof g> => !!g);
    const hat = gear.find((g) => g.slot === 'head');
    const style = HAIR_STYLES.find((h) => h.id === sel.hair) ?? HAIR_STYLES[0];
    const springs: SpringChainSpec[] = [];
    if (hat?.kind !== 'helmet') {
      // Universal standard: EVERY non-bald hairstyle automatically builds through Plajah's MetaHuman AAA Groom Engine
      // (curved cards + Marschner dual-scattering + smooth 20-chain dual-blended spring physics, or real 3D locs/braids).
      const painted = this.paintedHair === style.id;                       // the scalp's hair is in the head's own picture
      const kind = argillaHandles(style);
      const argilla = (!painted || style.overPhoto || !!style.ponytail || !!style.bun) && kind ? buildArgillaHair(map, style, sel.hairColor, sel.hairProfile, painted) : null;
      yield;
      const shape = this.hairShape && this.hairShape.hair === style.id ? decodeHairShape(this.hairShape) : null;
      const plan = headRefineOf(this.body.geometry);
      if (shape && plan) spreadToAppended(plan, (v) => shape.get(v), (x, y) => (x + y) / 2, (v, x) => { if (!shape.has(v)) shape.set(v, x); });
      const skipShell = painted || (kind === 'cards' && !!argilla);
      const hair = buildHair(map, argilla ? { ...style, strands: undefined, ponytail: undefined, bun: undefined } : style, sel.hairColor, skipShell ? null : shape, skipShell);
      yield;
      if (argilla) {
        for (const m of argilla.meshes) hair.add(m);                       // braids, locs, ponytails and long hair hang below hats
        // Hanging locks, ponytails, locs and braids rig onto smooth 20-chain dual-blended spring chains
        // (keep scalp tint & hair-tie rigidly locked to `head`!)
        const hanging = argilla.meshes.filter((m) => m.name !== 'hair:scalp_tint' && !m.name.startsWith('hair:tie') && (m as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
        const rigOpts = style.ponytail
          ? {
              attachY: style.ponytail.at === 'crown' ? map.head.crown - 0.015 : map.head.eyeL.y - 0.025,
              ponytailZ: map.head.centre.z - map.head.radius * 0.55,
            }
          : {};
        const rig = rigHangingHair(
          map,
          hanging,
          style.strands?.kind === 'loc' ? 0.65 : style.strands?.kind === 'braid' || style.id === 'cornrows' ? 0.55 : style.ponytail ? 0.24 : 0.28,
          rigOpts,
        );
        if (rig) { this.addedBones.push(...rig.bones); springs.push(...rig.springs); }
        this.addedBones.push(...argilla.bones);
        springs.push(...argilla.springs);
      }
      // under a hat only hanging hair shows (and a ponytail through the back of a cap)
      if (hat) for (const c of hair.children) if (c.name === 'hair:shell' || c.name === 'hair:bun') c.visible = false;
      parent.add(hair); this.items.push(hair);
    }
    yield;
    const beard = buildBeard(map, BEARD_STYLES.find((b) => b.id === sel.beard) ?? BEARD_STYLES[0], sel.hairColor);
    parent.add(beard); this.items.push(beard);
    // Eye-socket-anchored anatomical eyebrows (golden-ratio glabella alignment directly over each eye!)
    const browStyle = BROW_STYLES.find((b) => b.id === sel.brows) ?? BROW_STYLES[0];
    const brows = buildAnatomicalBrows(map, browStyle, sel.hairColor, this.eyes, sliders.sex ?? 0.5);
    parent.add(brows); this.items.push(brows);
    void buildBrows;
    yield;
    // single hairs on the lid's own edge (the older strip of painted lashes is a speckled band close up: only for a body whose lids have no edge to find)
    const lashes = buildEyelashes(map, sel.hairColor, sliders.sex ?? 0.5) ?? (this.paintedHair ? null : buildLashes(map));
    if (lashes) { parent.add(lashes); this.items.push(lashes); }
    yield;
    const tearLine = buildTearLine(map);
    if (tearLine) { parent.add(tearLine); this.items.push(tearLine); }
    for (const g of gear) { yield; const a = buildAccessory(map, g); parent.add(a); this.items.push(a); }
    yield;

    // Re-apply any multi-view projected garment textures cleanly onto the newly cut garment meshes
    if (Object.keys(this.projectedGarmentMaps).length) {
      this.applyProjectedGarmentMaps(this.projectedGarmentMaps);
    }

    // Bind real-time directional wind & fabric flutter onto ALL worn garment layers (scaled by fabric weight!)
    const gw = new GarmentWindRig();
    for (const slot of ['full', 'outer', 'top', 'bottom'] as const) {
      const meshes = wornBySlot[slot];
      if (!meshes?.length) continue;
      const gId = sel[slot];
      const pat = sel.garmentOverrides?.[slot]?.pattern ?? (gId ? GARMENT_BY_ID.get(gId)?.fabric.pattern : undefined);
      for (const m of meshes) gw.attach(m, map, slot, pat);
    }
    this.garmentWind = gw;
    yield;
    this.paintSkin(map, skin);
    yield;
    // Collect body + tight garments cut from body so BOTH SoftBody jiggle & PoseMuscleFlex deform harmoniously!
    const bodyAndGarments: Array<{ mesh: THREE.Mesh; src: ArrayLike<number> | null }> = [{ mesh: this.body, src: null }];
    for (const it of this.items) it.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.src) bodyAndGarments.push({ mesh: o as THREE.Mesh, src: o.userData.src as Int32Array }); });
    if (this.enableSoftBody) {
      try { this.soft = new SoftBody(map, bodyAndGarments, sliders, sculpt); } catch (e) { console.warn('[wardrobe] soft body unavailable:', e); }
    }
    yield;
    if (this.enableMuscleFlex) {
      try { this.muscles = new PoseMuscleFlex(map, bodyAndGarments, sliders, sculpt); } catch (e) { console.warn('[wardrobe] pose muscle flex unavailable:', e); }
    }
    yield;
    try {
      this.anatomical = new AnatomicalShapeMorphs(map, bodyAndGarments, this.anatomicalShapes);
    } catch (e) {
      console.warn('[wardrobe] anatomical morphs unavailable:', e);
    }
    if (this.enableInternalOrgans) {
      try { this.organs.buildForHuman(map); } catch (e) { console.warn('[wardrobe] internal anatomy unavailable:', e); }
    }
    if (this.xrayAmount > 0.02) {
      this.setXRayCutaway(this.xrayAmount);
    }
    yield;
    const caps = this.capsules(map, sliders, sculpt);
    if (springs.length) this.springs = new SpringBones(this.scene, springs, caps);
    const cloth: ClothSimSpec[] = [];
    for (const it of this.items) it.traverse((o) => { if (o.userData.cloth) cloth.push(o.userData.cloth as ClothSimSpec); });
    if (cloth.length) {
      try { this.cloth = new ClothSim(this.scene, cloth, [...caps, ...this.legCapsules(map, sliders, sculpt)]); }
      catch (e) { console.warn('[wardrobe] cloth sim unavailable:', e); }
    }
    // last, once nothing more is built on the plain body: skin and clothes are lit by the shape they have
    yield;
    const lit: THREE.Mesh[] = [this.body]; for (const list of Object.values(wornBySlot)) lit.push(...list);
    for (const m of lit) { yield* wearNormalSteps(m); yield; }
  }

  /** hips and thighs, scaled dynamically to this body type (petite -> curvy -> heavyweight), for skirts */
  private legCapsules(map: BodyMap, sliders: Record<string, number> = {}, sculpt?: Record<string, number>): CapsuleSpec[] {
    const bones = new Map(this.body.skeleton.bones.map((b) => [b.name, b] as const));
    const local = (bone: string, p: THREE.Vector3): [number, number, number] => {
      const b = bones.get(bone)!; b.updateMatrixWorld(true);
      const v = b.worldToLocal(this.body.localToWorld(p.clone())); return [v.x, v.y, v.z];
    };
    const mass = sliders.mass ?? 0.5;
    const hipScale = 1 + (mass - 0.5) * 0.36 + (sculpt?.hips ?? 0) * 0.22 + (sculpt?.glutes ?? 0) * 0.10;
    const thighScale = 1 + (mass - 0.5) * 0.34 + (sculpt?.thighs ?? 0) * 0.24;
    const J = map.joints, out: CapsuleSpec[] = [];
    if (bones.get('hips')) out.push({ bone: 'hips', a: local('hips', J.leftUpperLeg.clone().setX(J.leftUpperLeg.x * 0.6)), b: local('hips', J.rightUpperLeg.clone().setX(J.rightUpperLeg.x * 0.6)), r: Math.max(0.09, Math.min(0.20, 0.13 * hipScale)) });
    for (const s of ['left', 'right']) if (bones.get(`${s}UpperLeg`)) out.push({ bone: `${s}UpperLeg`, a: local(`${s}UpperLeg`, J[`${s}UpperLeg`]), b: local(`${s}UpperLeg`, J[`${s}LowerLeg`]), r: Math.max(0.055, Math.min(0.125, 0.075 * thighScale)) });
    return out;
  }

  /** collision capsules for hair and cloth: head, neck, shoulders — scaled cleanly to this body type */
  private capsules(map: BodyMap, sliders: Record<string, number> = {}, sculpt?: Record<string, number>): CapsuleSpec[] {
    const bones = new Map(this.body.skeleton.bones.map((b) => [b.name, b] as const));
    const out: CapsuleSpec[] = [];
    const local = (bone: string, p: THREE.Vector3): [number, number, number] => {
      const b = bones.get(bone)!; b.updateMatrixWorld(true);
      const v = b.worldToLocal(this.body.localToWorld(p.clone())); return [v.x, v.y, v.z];
    };
    const mass = sliders.mass ?? 0.5, muscle = sliders.muscle ?? 0.5;
    const neckScale = 1 + (mass - 0.5) * 0.22 + (sculpt?.neckWidth ?? 0) * 0.18;
    const torsoScale = 1 + (mass - 0.5) * 0.28 + (muscle - 0.5) * 0.14 + (sculpt?.chest ?? 0) * 0.16;
    const armScale = 1 + (mass - 0.5) * 0.26 + (muscle - 0.5) * 0.18 + (sculpt?.upperArms ?? 0) * 0.22;
    const H = map.head, J = map.joints;
    if (bones.get('head')) out.push({ bone: 'head', a: local('head', H.centre.clone().add(new THREE.Vector3(0, 0.02, 0))), b: local('head', H.centre.clone().add(new THREE.Vector3(0, -0.04, 0.01))), r: H.radius * 0.86 });
    if (bones.get('neck')) out.push({ bone: 'neck', a: local('neck', J.neck), b: local('neck', J.head), r: Math.max(0.038, Math.min(0.068, 0.048 * neckScale)) });
    if (bones.get('upperChest')) {
      out.push({ bone: 'upperChest', a: local('upperChest', J.leftUpperArm.clone().setY(J.neck.y - 0.05)), b: local('upperChest', J.rightUpperArm.clone().setY(J.neck.y - 0.05)), r: Math.max(0.062, Math.min(0.115, 0.078 * torsoScale)) });
      // Clavicle & trapezius ridge capsules so shoulder-grazing hair glides smoothly across collarbones on every build
      out.push({ bone: 'upperChest', a: local('upperChest', J.neck.clone().add(new THREE.Vector3(0, -0.02, 0.01))), b: local('upperChest', J.leftUpperArm.clone().add(new THREE.Vector3(0, 0.01, -0.005))), r: Math.max(0.044, Math.min(0.078, 0.054 * torsoScale)) });
      out.push({ bone: 'upperChest', a: local('upperChest', J.neck.clone().add(new THREE.Vector3(0, -0.02, 0.01))), b: local('upperChest', J.rightUpperArm.clone().add(new THREE.Vector3(0, 0.01, -0.005))), r: Math.max(0.044, Math.min(0.078, 0.054 * torsoScale)) });
    }
    for (const s of ['left', 'right'] as const) {
      const bName = `${s}UpperArm`;
      if (bones.get(bName)) {
        const ua = J[bName], la = J[`${s}LowerArm`];
        const mid = ua.clone().lerp(la, 0.35);
        out.push({ bone: bName, a: local(bName, ua), b: local(bName, mid), r: Math.max(0.042, Math.min(0.082, 0.054 * armScale)) });
      }
    }
    return out;
  }

  /** skin tone with natural lips, nails, teeth and tongue (vertex colours on the body) */
  paintSkin(map: BodyMap, skin: string): void {
    const g = this.body.geometry;
    const base = new THREE.Color(skin);
    const lips = base.clone().lerp(new THREE.Color('#9a4a4a'), 0.35).multiplyScalar(0.92);
    const nails = base.clone().lerp(new THREE.Color('#f2d6cc'), 0.45);
    const teeth = new THREE.Color('#e9e3d2'), tongue = new THREE.Color('#b0505a');
    const scalp = base.clone().multiplyScalar(0.93);
    const col = new Float32Array(map.count * 3);
    for (let i = 0; i < map.count; i++) {
      const r = map.region[i];
      const c = r === REGION.lips ? lips : r === REGION.nails ? nails : r === REGION.teeth ? teeth : r === REGION.tongue ? tongue : r === REGION.scalp ? scalp : base;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = this.body.material as THREE.MeshPhysicalMaterial;
    if (!mat.vertexColors || !mat.color.equals(new THREE.Color(1, 1, 1))) {
      mat.vertexColors = true; mat.color.set(0xffffff);
      if ('sheenColor' in mat) mat.sheenColor.set(skin).offsetHSL(0, 0.1, 0.12);
      mat.needsUpdate = true;
    }
  }
}

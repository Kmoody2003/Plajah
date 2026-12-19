/**
 * agenticInspector.ts — Automatic, Rigorous, Recursive & Self-Learning Character Rig Inspector.
 *
 * Inspects EVERY rigged character across both live 3D geometry AND multi-angle rendered views
 * (`front`, `threeQuarter`, `profile`, `back`, `headFront`, `headThreeQuarter`, `headProfile`),
 * catching the exact real-world failures a human character artist spots immediately:
 *   1. Floating hair roots / scalp detachment (`hair_scalp_gap`)
 *   2. Oversized floating crown / beehive or collapsed crown (`hair_crown_too_tall` / `hair_crown_too_flat`)
 *   3. Hair cards occluding exposed ears vs reference sheet (`hair_ear_occlusion`)
 *   4. Recessed/sunken or protruding eyeballs in side profile (`eye_recessed` / `eye_protruding` / `eye_asymmetry`)
 *   5. Unnatural forehead/brow side-profile curvature bumps (`profile_forehead_bump`)
 *   6. Face-to-neck skin tone seam ΔE (`skin_neck_seam`)
 *   7. Signed 32-slice Front + Profile body proportion errors (shoulders, waist, hips, thighs, depth)
 *   8. Multi-view Silhouette IoU, Masked SSIM, and CIE Lab Color ΔE (via `accuracyGate.ts`)
 *
 * Runs recursively (up to 4 passes): diagnoses defects → synthesizes targeted damped repairs →
 * re-applies to the live 3D rig → re-renders → verifies monotonic improvement (auto-rolling back any
 * regressive step!) → records verified outcomes into `RigLessonStore` so future characters start better!
 */

import * as THREE from 'three';
import type { PlajahCharacterDoc } from '../../playkit/character/holisticRig';
import type { BodyMap } from '../../playkit/avatar/wardrobe/bodyMap';
import { REGION } from '../../playkit/avatar/wardrobe/bodyMap';
import type { HairSheetProfile } from '../../playkit/avatar/wardrobe/hairEngine';
import {preservesLikeness} from './identityGuard';
import type { RgbaBuffer } from './pipelineClient';
import {
  deltaE76,
  extractCleanForegroundMask,
  hexToRgb,
  isSkinPixel,
  measureMaskBbox,
  measureSilhouetteProfile32,
  rgbToHex,
  rgbToLab,
  type MultiViewCharacterMeasurement,
  type SheetPanel,
  type SheetViewRole,
} from './sheetAnalyzer';
import {
  ACCURACY_TARGET_PCT,
  evaluateCharacterAccuracy,
  type CharacterAccuracyReport,
} from './accuracyGate';
import {
  buildCharacterContextTags,
  findMatchingLessons,
  recordLessonOutcome,
  type RigDefectCode,
  type RigLearnedLesson,
  type RigLessonStore,
} from './rigLessonMemory';

export interface Rig3DGeometryTelemetry {
  hairCardCount: number;
  /** Signed root-to-scalp gap in mm (<= 0 means cleanly planted inside skull; > 3 mm means floating!). */
  hairRootMeanGapMm: number;
  hairRootMaxGapMm: number;
  /** Highest hair card loft above actual morphed skull crown (`H.crown`) in mm. */
  hairCrownMaxLiftMm: number;
  /** Count of hair card vertices invading the 3D ear pinna corridor when ears should be exposed. */
  hairEarIntrusionCount: number;
  /** Signed cornea front pole minus central eyelid apex in mm (ideal: +0.2 .. +1.8 mm). */
  eyeCorneaVsCentralLidMm: number | null;
  /** Left vs right eyeball Z-depth asymmetry in mm (ideal: < 0.8 mm). */
  eyeBilateralZDiffMm: number | null;
  /** Max 2nd-derivative curvature spike along the mid-sagittal forehead profile in mm (ideal: < 2.2 mm). */
  foreheadProfileBumpMm: number;
}

export interface AgenticDefect {
  code: RigDefectCode;
  severity: 'blocker' | 'warning';
  metricLabel: string;
  observed: number;
  expected: number;
  /** Signed error (`observed - expected`) used to drive directional auto-repairs. */
  signedDelta: number;
  /** Optional closed-loop target hex for color/albedo repair actions. */
  targetHex?: string;
  message: string;
  suggestedAction: string;
}

export interface AgenticRepairPatch {
  hairProfile?: Partial<HairSheetProfile>;
  eyeZOffsetDeltaM?: number;
  sliderDeltas?: Record<string, number>;
  sculptDeltas?: Record<string, number>;
  skinHex?: string;
  hairColor?: string;
  garmentColors?: Partial<Record<'top' | 'outer' | 'bottom', string>>;
  reasons: Array<{ defectCode: RigDefectCode; actionKey: string; deltaValue: number; note: string }>;
}

export interface AgenticInspectionSnapshot {
  iteration: number;
  rigQualityPct: number;
  accuracy: CharacterAccuracyReport;
  telemetry: Rig3DGeometryTelemetry | null;
  defects: AgenticDefect[];
  blockerCount: number;
  warningCount: number;
  actionTaken: string;
  kept: boolean;
}

export interface RecursiveAgenticReport {
  initialQualityPct: number;
  finalQualityPct: number;
  converged: boolean;
  iterations: AgenticInspectionSnapshot[];
  finalAccuracy: CharacterAccuracyReport;
  finalTelemetry: Rig3DGeometryTelemetry | null;
  finalDefects: AgenticDefect[];
  appliedPriorIds: string[];
  learnedLessonIds: string[];
  summary: string;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * Inspect the live morphed Three.js 3D rig geometry directly (no raster approximation!) for
 * floating hair roots, crown beehive height, ear intrusion, eyeball corneal depth, and forehead smoothness.
 */
export function collectRig3DGeometryTelemetry(
  map: BodyMap | null,
  root: THREE.Object3D | null,
  eyeMeshes: readonly THREE.Mesh[],
): Rig3DGeometryTelemetry | null {
  if (!map || !root) return null;
  const H = map.head;
  const cx = H.centre.x, cy = H.centre.y, cz = H.centre.z;

  // Gather morphed scalp vertices for exact root-to-scalp gap measurement
  const scalpIdx: number[] = [];
  for (let i = 0; i < map.count; i++) {
    const r = map.region[i];
    if (r === REGION.scalp || (r === REGION.skin && map.pos[i * 3 + 1] >= H.eyeL.y + 0.005)) {
      scalpIdx.push(i);
    }
  }

  let hairCardCount = 0;
  let rootGapSum = 0, rootGapCnt = 0, rootGapMax = -999;
  let maxHairY = H.crown;
  let earIntrusion = 0;

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !/^hair:(cards|flyaways)$/.test(m.name)) return;
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    const uv = m.geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (!pos) return;
    // Estimate card count from index/vertex topology (3 verts across x ~14 rows ≈ 42 verts/card)
    hairCardCount += Math.max(1, Math.round(pos.count / 42));

    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      if (py > maxHairY) maxHairY = py;

      // Ear pinna intrusion box (exact measured body.glb projecting outer ear pinna: yRelEye [-38mm, +1mm], zRelCenter [-13mm, +12mm])
      const dx = Math.abs(px - cx);
      if (
        dx > H.radius * 0.88
        && py >= H.eyeL.y - 0.038
        && py <= H.eyeL.y + 0.001
        && pz >= cz - 0.013
        && pz <= cz + 0.012
      ) {
        earIntrusion++;
      }

      // Measure root-to-scalp signed outward gap on root vertices (`uv.y <= 0.015`, center ridge every 3rd vert)
      if (uv && uv.getY(i) <= 0.015 && i % 3 === 1 && scalpIdx.length) {
        let bestD2 = Infinity, bestV = -1;
        for (let si = 0; si < scalpIdx.length; si++) {
          const vi = scalpIdx[si];
          const ex = px - map.pos[vi * 3], ey = py - map.pos[vi * 3 + 1], ez = pz - map.pos[vi * 3 + 2];
          const d2 = ex * ex + ey * ey + ez * ez;
          if (d2 < bestD2) { bestD2 = d2; bestV = vi; }
        }
        if (bestV >= 0) {
          const nx = map.normal[bestV * 3], ny = map.normal[bestV * 3 + 1], nz = map.normal[bestV * 3 + 2];
          const nl = Math.hypot(nx, ny, nz) || 1;
          const signedMm = ((px - map.pos[bestV * 3]) * nx + (py - map.pos[bestV * 3 + 1]) * ny + (pz - map.pos[bestV * 3 + 2]) * nz) / nl * 1000;
          rootGapSum += Math.max(0, signedMm);
          if (signedMm > rootGapMax) rootGapMax = signedMm;
          rootGapCnt++;
        }
      }
    }
  });

  // Measure actual fitted eyeball corneal apex Z vs central eyelid margin Z on BOTH eyes
  const corneaDeltasMm: number[] = [];
  const corneaZs: number[] = [];
  for (const em of eyeMeshes) {
    const ep = em.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!ep) continue;
    const infl = em.morphTargetInfluences ?? [];
    const morphs = em.geometry.morphAttributes.position ?? [];
    let exSum = 0, eySum = 0, ezSum = 0, maxZ = -Infinity;
    for (let k = 0; k < ep.count; k++) {
      let x = ep.getX(k), y = ep.getY(k), z = ep.getZ(k);
      for (let mi = 0; mi < morphs.length; mi++) {
        const w = infl[mi] ?? 0;
        if (Math.abs(w) < 1e-4) continue;
        const ma = morphs[mi] as THREE.BufferAttribute;
        x += ma.getX(k) * w; y += ma.getY(k) * w; z += ma.getZ(k) * w;
      }
      exSum += x; eySum += y; ezSum += z;
      if (z > maxZ) maxZ = z;
    }
    const ecx = exSum / Math.max(1, ep.count);
    const ecy = eySum / Math.max(1, ep.count);
    const ecz = ezSum / Math.max(1, ep.count);
    const eR = Math.max(0.008, maxZ - ecz);
    corneaZs.push(maxZ);

    // Find central anterior eyelid margin vertices on the morphed head (`map.pos`)
    const lidZs: number[] = [];
    for (let vi = 0; vi < map.count; vi++) {
      if (map.region[vi] !== REGION.skin) continue;
      const rx = map.pos[vi * 3] - ecx, ry = map.pos[vi * 3 + 1] - ecy, rz = map.pos[vi * 3 + 2] - ecz;
      const dd = Math.hypot(rx, ry, rz);
      if (dd >= eR * 0.92 && dd <= eR * 1.55 && rz > 0 && Math.abs(rx) < eR * 0.48 && Math.abs(ry) > eR * 0.10) {
        lidZs.push(map.pos[vi * 3 + 2]);
      }
    }
    if (lidZs.length >= 6) {
      lidZs.sort((a, b) => a - b);
      const centralLidZ = lidZs[Math.min(lidZs.length - 1, Math.floor(lidZs.length * 0.72))];
      corneaDeltasMm.push((maxZ - centralLidZ) * 1000);
    }
  }

  // Measure mid-sagittal forehead profile smoothness (`|x - cx| < 1 cm`, `y in [brow, +5 cm]`)
  const foreheadPts: Array<[number, number]> = [];
  for (let vi = 0; vi < map.count; vi++) {
    if (map.region[vi] !== REGION.skin) continue;
    const x = map.pos[vi * 3], y = map.pos[vi * 3 + 1], z = map.pos[vi * 3 + 2];
    if (Math.abs(x - cx) < 0.009 && z > cz + 0.04 && y >= H.eyeL.y + 0.014 && y <= H.eyeL.y + 0.064) {
      foreheadPts.push([y, z]);
    }
  }
  foreheadPts.sort((a, b) => a[0] - b[0]);
  // Bin into 8 vertical slices along the forehead and check 2nd-difference curvature bumps
  let maxBumpMm = 0;
  if (foreheadPts.length >= 12) {
    const bins = 8;
    const y0 = foreheadPts[0][0], y1 = foreheadPts[foreheadPts.length - 1][0];
    const zMax = new Float32Array(bins).fill(-999);
    for (const [y, z] of foreheadPts) {
      const b = clamp(Math.floor(((y - y0) / Math.max(1e-5, y1 - y0)) * bins), 0, bins - 1);
      if (z > zMax[b]) zMax[b] = z;
    }
    const valid: number[] = [];
    for (let b = 0; b < bins; b++) if (zMax[b] > -900) valid.push(zMax[b]);
    for (let i = 1; i < valid.length - 1; i++) {
      const expectedMid = (valid[i - 1] + valid[i + 1]) * 0.5;
      const bumpMm = Math.abs(valid[i] - expectedMid) * 1000;
      if (bumpMm > maxBumpMm) maxBumpMm = bumpMm;
    }
  }

  return {
    hairCardCount,
    hairRootMeanGapMm: rootGapCnt ? round2(rootGapSum / rootGapCnt) : 0,
    hairRootMaxGapMm: rootGapCnt ? round2(Math.max(0, rootGapMax)) : 0,
    hairCrownMaxLiftMm: round1(Math.max(0, (maxHairY - H.crown) * 1000)),
    hairEarIntrusionCount: earIntrusion,
    eyeCorneaVsCentralLidMm: corneaDeltasMm.length
      ? round2(corneaDeltasMm.reduce((s, x) => s + x, 0) / corneaDeltasMm.length)
      : null,
    eyeBilateralZDiffMm: corneaZs.length >= 2 ? round2(Math.abs(corneaZs[0] - corneaZs[1]) * 1000) : null,
    foreheadProfileBumpMm: round2(maxBumpMm),
  };
}

/** Measure skin ratio inside the anatomical ear region of a side-profile head image. */
function measureProfileEarSkinRatio(rgba: RgbaBuffer, mask: Uint8Array): number {
  const { width: W, height: H, data } = rgba;
  const m = measureMaskBbox(mask, W, H);
  const subW = Math.max(1, m.maxX - m.minX + 1);
  const subH = Math.max(1, m.maxY - m.minY + 1);
  const midX = Math.floor((m.minX + m.maxX) * 0.5);
  let leftSkin = 0, rightSkin = 0;
  let headMinX = W, headMaxX = -1;
  const fy0 = clamp(Math.floor(m.minY + subH * 0.18), 0, H - 1);
  const fy1 = clamp(Math.floor(m.minY + subH * 0.54), fy0, H - 1);
  for (let y = fy0; y <= fy1; y++) {
    for (let x = m.minX; x <= m.maxX; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      if (x < headMinX) headMinX = x;
      if (x > headMaxX) headMaxX = x;
      const o = idx * 4;
      if (isSkinPixel(data[o], data[o + 1], data[o + 2])) {
        if (x < midX) leftSkin++; else rightSkin++;
      }
    }
  }
  const headW = Math.max(10, headMaxX - headMinX + 1);
  const facingRight = rightSkin >= leftSkin;
  const x0 = facingRight ? clamp(Math.floor(headMaxX - headW * 0.60), 0, W - 1) : clamp(Math.floor(headMinX + headW * 0.38), 0, W - 1);
  const x1 = facingRight ? clamp(Math.floor(headMaxX - headW * 0.38), x0, W - 1) : clamp(Math.floor(headMinX + headW * 0.60), x0, W - 1);
  const y0 = clamp(Math.floor(m.minY + subH * 0.25), 0, H - 1);
  const y1 = clamp(Math.floor(m.minY + subH * 0.45), y0, H - 1);
  let skin = 0, fg = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      fg++;
      const o = idx * 4;
      if (isSkinPixel(data[o], data[o + 1], data[o + 2])) skin++;
    }
  }
  return skin / Math.max(1, fg);
}

/** Measure skin-to-neck CIE Lab ΔE inside a rendered front head image (catches pale/dark neck seams!). */
function measureFaceNeckSeam(rgba: RgbaBuffer, mask: Uint8Array): { deltaE: number; cheekRgb: [number, number, number]; neckRgb: [number, number, number] } | null {
  const { width: W, height: H, data } = rgba;
  const m = measureMaskBbox(mask, W, H);
  const subW = Math.max(1, m.maxX - m.minX + 1);
  const subH = Math.max(1, m.maxY - m.minY + 1);
  const sampleSkinRgb = (v0: number, v1: number, u0: number, u1: number): [number, number, number] | null => {
    let rs = 0, gs = 0, bs = 0, n = 0;
    const y0 = clamp(Math.floor(m.minY + v0 * subH), 0, H - 1);
    const y1 = clamp(Math.floor(m.minY + v1 * subH), y0, H - 1);
    const x0 = clamp(Math.floor(m.minX + u0 * subW), 0, W - 1);
    const x1 = clamp(Math.floor(m.minX + u1 * subW), x0, W - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = y * W + x;
        if (!mask[idx]) continue;
        const o = idx * 4;
        if (!isSkinPixel(data[o], data[o + 1], data[o + 2])) continue;
        rs += data[o]; gs += data[o + 1]; bs += data[o + 2]; n++;
      }
    }
    return n >= 12 ? [rs / n, gs / n, bs / n] : null;
  };
  const cheekRgb = sampleSkinRgb(0.32, 0.46, 0.36, 0.64);
  const neckRgb = sampleSkinRgb(0.58, 0.72, 0.42, 0.58);
  if (!cheekRgb || !neckRgb) return null;
  return {
    deltaE: round1(deltaE76(rgbToLab(...cheekRgb), rgbToLab(...neckRgb))),
    cheekRgb,
    neckRgb,
  };
}

/** Sample mean foreground RGB inside a normalized subject sub-box, optionally filtering skin vs non-skin. */
function sampleRegionMeanRgb(
  rgba: RgbaBuffer,
  mask: Uint8Array,
  v0: number,
  v1: number,
  u0: number,
  u1: number,
  filter: 'all' | 'skin' | 'nonSkin',
): [number, number, number] | null {
  const { width: W, height: H, data } = rgba;
  const m = measureMaskBbox(mask, W, H);
  const subW = Math.max(1, m.maxX - m.minX + 1);
  const subH = Math.max(1, m.maxY - m.minY + 1);
  const y0 = clamp(Math.floor(m.minY + v0 * subH), 0, H - 1);
  const y1 = clamp(Math.floor(m.minY + v1 * subH), y0, H - 1);
  const x0 = clamp(Math.floor(m.minX + u0 * subW), 0, W - 1);
  const x1 = clamp(Math.floor(m.minX + u1 * subW), x0, W - 1);
  let rs = 0, gs = 0, bs = 0, n = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      const o = idx * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const skin = isSkinPixel(r, g, b);
      if (filter === 'skin' && !skin) continue;
      if (filter === 'nonSkin' && skin) continue;
      rs += r; gs += g; bs += b; n++;
    }
  }
  return n >= 10 ? [rs / n, gs / n, bs / n] : null;
}

/**
 * Closed-loop lighting-compensated albedo nudge: given the current input hex, the reference image's
 * observed RGB, and the rendered rig's observed RGB under live studio tone-mapping, shift the input
 * albedo gently in the exact direction that brings rendered pixels toward the reference sheet!
 */
export function computeCompensatedAlbedoHex(
  curHex: string,
  refRgb: readonly [number, number, number],
  renRgb: readonly [number, number, number],
  damp = 0.55,
): string {
  const cur = hexToRgb(curHex);
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const ratio = cur[c] / Math.max(24, renRgb[c]);
    const rawStep = (refRgb[c] - renRgb[c]) * clamp(ratio, 0.45, 1.85) * damp;
    out[c] = clamp(cur[c] + clamp(rawStep, -36, 36), 12, 246);
  }
  return rgbToHex(out[0], out[1], out[2]);
}

/**
 * Perform a rigorous multi-view 3D + visual audit of the rigged character against its source sheets.
 * Every obvious defect (floating hair, occluded ear, sunken/bulging eye, forehead bump, neck seam,
 * wrong body band proportions) produces a concrete signed `AgenticDefect` driving recursive repair.
 */
export function inspectRigComprehensively(input: {
  doc: PlajahCharacterDoc;
  referencePanels: SheetPanel[];
  renderedViews: Partial<Record<SheetViewRole, RgbaBuffer>>;
  measurement: MultiViewCharacterMeasurement;
  telemetry: Rig3DGeometryTelemetry | null;
  hasProjectedHeadTexture: boolean;
  hairProfile?: HairSheetProfile | null;
  targetPct?: number;
}): {
  rigQualityPct: number;
  accuracy: CharacterAccuracyReport;
  defects: AgenticDefect[];
} {
  const accuracy = evaluateCharacterAccuracy({
    doc: input.doc,
    referencePanels: input.referencePanels,
    measurement: input.measurement,
    renderedViews: input.renderedViews,
    hasProjectedHeadTexture: input.hasProjectedHeadTexture,
    targetPct: input.targetPct ?? ACCURACY_TARGET_PCT,
  });

  const defects: AgenticDefect[] = [];
  const t = input.telemetry;
  // Always compare live 3D crown/ear telemetry against the REFERENCE SHEET measurement (not the current possibly-broken state!)
  const refHairProf = input.measurement.hairProfile;
  const prof = input.hairProfile ?? refHairProf;

  // 1. 3D Hair Root Seating (catches floating hair immediately!)
  if (t && t.hairCardCount > 0) {
    if (t.hairRootMeanGapMm > 3.2 || t.hairRootMaxGapMm > 8.5) {
      defects.push({
        code: 'hair_scalp_gap',
        severity: 'blocker',
        metricLabel: 'Hair Root Scalp Gap',
        observed: t.hairRootMeanGapMm,
        expected: 0.5,
        signedDelta: round2(t.hairRootMeanGapMm - 0.5),
        message: `Hair roots float ${t.hairRootMeanGapMm.toFixed(1)} mm (max ${t.hairRootMaxGapMm.toFixed(1)} mm) off the skull mesh.`,
        suggestedAction: 'Tighten crown loft profile and re-snap roots -2 mm into the morphed skull surface.',
      });
    }

    // 2. Crown Loft vs Sheet Reference
    const expectedCrownMm = clamp(
      refHairProf.crownProfileMm ? refHairProf.crownProfileMm[1] : refHairProf.crownLiftM * 1000,
      7.5,
      20.0,
    );
    if (t.hairCrownMaxLiftMm > Math.max(24, expectedCrownMm * 1.48 + 4)) {
      defects.push({
        code: 'hair_crown_too_tall',
        severity: 'blocker',
        metricLabel: 'Crown Loft Height',
        observed: t.hairCrownMaxLiftMm,
        expected: expectedCrownMm,
        signedDelta: round1(t.hairCrownMaxLiftMm - expectedCrownMm),
        message: `Hair crown towers ${t.hairCrownMaxLiftMm.toFixed(1)} mm above skull (sheet expects ~${expectedCrownMm.toFixed(1)} mm).`,
        suggestedAction: 'Scale down crownProfileMm & crownLiftM to eliminate beehive lift.',
      });
    } else if (t.hairCrownMaxLiftMm < expectedCrownMm * 0.45 && expectedCrownMm > 7) {
      defects.push({
        code: 'hair_crown_too_flat',
        severity: 'warning',
        metricLabel: 'Crown Loft Height',
        observed: t.hairCrownMaxLiftMm,
        expected: expectedCrownMm,
        signedDelta: round1(t.hairCrownMaxLiftMm - expectedCrownMm),
        message: `Hair crown is flatter (${t.hairCrownMaxLiftMm.toFixed(1)} mm) than reference (~${expectedCrownMm.toFixed(1)} mm).`,
        suggestedAction: 'Increase crownProfileMm gently toward sheet measurement.',
      });
    }

    // 3. Ear Exposure vs Reference Sheet (BOTH 3D ear corridor AND rendered profile skin check!)
    const refHeadProf = input.referencePanels.find((p) => p.role === 'headProfile');
    const renHeadProf = input.renderedViews.headProfile;
    const refEarSkin = refHeadProf ? measureProfileEarSkinRatio(refHeadProf.rgba, refHeadProf.mask) : (prof.earExposed ? 0.18 : 0.02);
    const renEarSkin = renHeadProf ? measureProfileEarSkinRatio(renHeadProf, extractCleanForegroundMask(renHeadProf)) : null;
    const shouldExposeEar = prof.earExposed || refEarSkin >= 0.09;
    if (shouldExposeEar && (t.hairEarIntrusionCount > 18 || (renEarSkin != null && renEarSkin < refEarSkin * 0.42))) {
      defects.push({
        code: 'hair_ear_occlusion',
        severity: 'blocker',
        metricLabel: 'Profile Ear Visibility',
        observed: t.hairEarIntrusionCount,
        expected: 0,
        signedDelta: t.hairEarIntrusionCount,
        message: `Hair covers exposed ears (${t.hairEarIntrusionCount} ear-box vertices${renEarSkin != null ? `; rendered ear skin ${(renEarSkin * 100).toFixed(0)}% vs ref ${(refEarSkin * 100).toFixed(0)}%` : ''}).`,
        suggestedAction: 'Enforce earExposed=true, route temple sweeps above ear helix, and push back cascade behind ±116°.',
      });
    }

    // 4. Side-Profile Eyeball Seating Depth & Symmetry
    if (t.eyeCorneaVsCentralLidMm != null) {
      if (t.eyeCorneaVsCentralLidMm < -0.5) {
        defects.push({
          code: 'eye_recessed',
          severity: 'blocker',
          metricLabel: 'Cornea Depth vs Eyelid',
          observed: t.eyeCorneaVsCentralLidMm,
          expected: 0.9,
          signedDelta: round2(t.eyeCorneaVsCentralLidMm - 0.9),
          message: `Eyeballs are recessed ${Math.abs(t.eyeCorneaVsCentralLidMm).toFixed(1)} mm behind the central eyelid margin (sunken in side profile).`,
          suggestedAction: 'Advance eyeball zOffsetM forward so cornea dome sits ~+0.8 mm proud of the central lid opening.',
        });
      } else if (t.eyeCorneaVsCentralLidMm > 2.6) {
        defects.push({
          code: 'eye_protruding',
          severity: 'blocker',
          metricLabel: 'Cornea Depth vs Eyelid',
          observed: t.eyeCorneaVsCentralLidMm,
          expected: 1.0,
          signedDelta: round2(t.eyeCorneaVsCentralLidMm - 1.0),
          message: `Eyeballs protrude +${t.eyeCorneaVsCentralLidMm.toFixed(1)} mm past the central eyelid rim.`,
          suggestedAction: 'Pull eyeball zOffsetM backward slightly inside the eyelid margin.',
        });
      }
    }
    if (t.eyeBilateralZDiffMm != null && t.eyeBilateralZDiffMm > 1.2) {
      defects.push({
        code: 'eye_asymmetry',
        severity: 'warning',
        metricLabel: 'Bilateral Eye Depth Diff',
        observed: t.eyeBilateralZDiffMm,
        expected: 0.3,
        signedDelta: round2(t.eyeBilateralZDiffMm - 0.3),
        message: `Left/right eyeballs differ by ${t.eyeBilateralZDiffMm.toFixed(1)} mm in depth.`,
        suggestedAction: 'Equalize bilateral eyeball depth symmetry.',
      });
    }

    // 5. Mid-Sagittal Forehead Smoothness
    if (t.foreheadProfileBumpMm > 3.2) {
      defects.push({
        code: 'profile_forehead_bump',
        severity: 'warning',
        metricLabel: 'Forehead Profile Curvature',
        observed: t.foreheadProfileBumpMm,
        expected: 1.5,
        signedDelta: round2(t.foreheadProfileBumpMm - 1.5),
        message: `Side-profile forehead shows a ${t.foreheadProfileBumpMm.toFixed(1)} mm curvature step.`,
        suggestedAction: 'Increase Laplacian head stiffness slightly or dampen upper-forehead landmark Z weight.',
      });
    }
  }

  // 6. Face-to-Neck Skin Seam ΔE & Rendered Cheek Tone / Hair Color Audit (from rendered headFront)
  const renHeadFront = input.renderedViews.headFront;
  const refHeadFront = input.referencePanels.find((p) => p.role === 'headFront') ?? input.referencePanels.find((p) => p.role === 'front');
  if (renHeadFront) {
    const renHeadMask = extractCleanForegroundMask(renHeadFront);
    const seam = measureFaceNeckSeam(renHeadFront, renHeadMask);
    if (seam && seam.deltaE > 10.5) {
      const nextSkin = computeCompensatedAlbedoHex(input.doc.anatomy.skin, seam.cheekRgb, seam.neckRgb, 0.55);
      defects.push({
        code: 'skin_neck_seam',
        severity: 'warning',
        metricLabel: 'Face-to-Neck Seam ΔE',
        observed: seam.deltaE,
        expected: 4.0,
        signedDelta: round1(seam.deltaE - 4.0),
        targetHex: nextSkin,
        message: `Visible tone seam between face texture and neck skin (ΔE ${seam.deltaE.toFixed(1)}).`,
        suggestedAction: `Shift base neck skin hex toward lit cheek sample (${nextSkin}).`,
      });
    } else if (refHeadFront && !input.hasProjectedHeadTexture) {
      const refSkinRgb = sampleRegionMeanRgb(refHeadFront.rgba, refHeadFront.mask, 0.28, 0.48, 0.36, 0.64, 'skin');
      const renSkinRgb = sampleRegionMeanRgb(renHeadFront, renHeadMask, 0.28, 0.48, 0.36, 0.64, 'skin');
      if (refSkinRgb && renSkinRgb) {
        const skinDe = round1(deltaE76(rgbToLab(...refSkinRgb), rgbToLab(...renSkinRgb)));
        if (skinDe > 10.0) {
          const nextSkin = computeCompensatedAlbedoHex(input.doc.anatomy.skin, refSkinRgb, renSkinRgb, 0.50);
          defects.push({
            code: 'skin_tone_mismatch',
            severity: skinDe > 18 ? 'blocker' : 'warning',
            metricLabel: 'Rendered Skin Tone ΔE',
            observed: skinDe,
            expected: 4.5,
            signedDelta: round1(skinDe - 4.5),
            targetHex: nextSkin,
            message: `Rendered skin tone diverges from reference portrait by ΔE ${skinDe.toFixed(1)}.`,
            suggestedAction: `Compensate base skin albedo toward ${nextSkin}.`,
          });
        }
      }
      const refHairRgb = sampleRegionMeanRgb(refHeadFront.rgba, refHeadFront.mask, 0.02, 0.16, 0.28, 0.72, 'nonSkin');
      const renHairRgb = sampleRegionMeanRgb(renHeadFront, renHeadMask, 0.02, 0.16, 0.28, 0.72, 'nonSkin');
      if (refHairRgb && renHairRgb) {
        const hairDe = round1(deltaE76(rgbToLab(...refHairRgb), rgbToLab(...renHairRgb)));
        if (hairDe > 12.0) {
          const nextHair = computeCompensatedAlbedoHex(input.doc.hair.color, refHairRgb, renHairRgb, 0.50);
          defects.push({
            code: 'hair_color_mismatch',
            severity: 'warning',
            metricLabel: 'Rendered Hair Color ΔE',
            observed: hairDe,
            expected: 5.0,
            signedDelta: round1(hairDe - 5.0),
            targetHex: nextHair,
            message: `Rendered crown hair diverges from reference sheet by ΔE ${hairDe.toFixed(1)}.`,
            suggestedAction: `Compensate hair albedo toward ${nextHair}.`,
          });
        }
      }
    }
  }

  // 7. Signed 32-Slice Body Proportion Band Audits & Garment Color Lab ΔE (Front + Profile renders vs Reference!)
  const refFront = input.referencePanels.find((p) => p.role === 'front' && !p.isHeadCloseUp);
  const renFront = input.renderedViews.front;
  if (refFront && renFront) {
    const refP = measureSilhouetteProfile32(refFront.mask, refFront.rgba.width, refFront.rgba.height).profile;
    const renMask = extractCleanForegroundMask(renFront);
    const renP = measureSilhouetteProfile32(renMask, renFront.width, renFront.height).profile;

    // 7a. Rendered Garment Lab ΔE (Outer Torso + Bottom Trousers/Skirt) with lighting-compensated albedo targets
    const refOuterL = sampleRegionMeanRgb(refFront.rgba, refFront.mask, 0.22, 0.42, 0.16, 0.36, 'nonSkin');
    const refOuterR = sampleRegionMeanRgb(refFront.rgba, refFront.mask, 0.22, 0.42, 0.64, 0.84, 'nonSkin');
    const renOuterL = sampleRegionMeanRgb(renFront, renMask, 0.22, 0.42, 0.16, 0.36, 'nonSkin');
    const renOuterR = sampleRegionMeanRgb(renFront, renMask, 0.22, 0.42, 0.64, 0.84, 'nonSkin');
    const avgRgb = (a: [number, number, number] | null, b: [number, number, number] | null): [number, number, number] | null =>
      a && b ? [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5] : (a ?? b);
    const refOuterRgb = avgRgb(refOuterL, refOuterR);
    const renOuterRgb = avgRgb(renOuterL, renOuterR);
    if (refOuterRgb && renOuterRgb) {
      const outerDe = round1(deltaE76(rgbToLab(...refOuterRgb), rgbToLab(...renOuterRgb)));
      if (outerDe > 10.0) {
        const curOuterHex = input.doc.wardrobe.avatarOutfit?.garmentOverrides?.outer?.color
          ?? input.doc.wardrobe.garments.find((g) => g.slot === 'outer')?.colour
          ?? input.measurement.garmentReading.outerHex;
        const nextOuter = computeCompensatedAlbedoHex(curOuterHex, refOuterRgb, renOuterRgb, 0.55);
        defects.push({
          code: 'garment_outer_color_mismatch',
          severity: outerDe > 20 ? 'blocker' : 'warning',
          metricLabel: 'Outer Garment Lab ΔE',
          observed: outerDe,
          expected: 5.0,
          signedDelta: round1(outerDe - 5.0),
          targetHex: nextOuter,
          message: `Rendered outer garment differs from sheet by ΔE ${outerDe.toFixed(1)}.`,
          suggestedAction: `Refine outer garment albedo override toward ${nextOuter}.`,
        });
      }
    }

    const refLegRgb = sampleRegionMeanRgb(refFront.rgba, refFront.mask, 0.60, 0.85, 0.18, 0.82, 'nonSkin');
    const renLegRgb = sampleRegionMeanRgb(renFront, renMask, 0.60, 0.85, 0.18, 0.82, 'nonSkin');
    if (refLegRgb && renLegRgb) {
      const legDe = round1(deltaE76(rgbToLab(...refLegRgb), rgbToLab(...renLegRgb)));
      if (legDe > 10.0) {
        const curBotHex = input.doc.wardrobe.avatarOutfit?.garmentOverrides?.bottom?.color
          ?? input.doc.wardrobe.garments.find((g) => g.slot === 'bottom')?.colour
          ?? input.measurement.garmentReading.bottomHex;
        const nextBot = computeCompensatedAlbedoHex(curBotHex, refLegRgb, renLegRgb, 0.55);
        defects.push({
          code: 'garment_bottom_color_mismatch',
          severity: legDe > 20 ? 'blocker' : 'warning',
          metricLabel: 'Bottom Garment Lab ΔE',
          observed: legDe,
          expected: 5.0,
          signedDelta: round1(legDe - 5.0),
          targetHex: nextBot,
          message: `Rendered trousers/skirt differs from sheet by ΔE ${legDe.toFixed(1)}.`,
          suggestedAction: `Refine bottom garment albedo override toward ${nextBot}.`,
        });
      }
    }
    const bandAvg = (p: number[], a: number, b: number) => {
      let s = 0, c = 0;
      for (let i = a; i <= b; i++) { s += p[i]; c++; }
      return c ? s / c : 0;
    };
    const checks: Array<{ code: RigDefectCode; label: string; a: number; b: number; tol: number; action: string }> = [
      { code: 'body_shoulders_mismatch', label: 'Shoulder Width Band', a: 6, b: 7, tol: 0.026, action: 'Adjust shoulders sculpt toward reference front band.' },
      { code: 'body_hips_mismatch', label: 'Hip/Pelvis Width Band', a: 15, b: 18, tol: 0.028, action: 'Adjust hips sculpt toward reference front band.' },
      { code: 'body_thighs_mismatch', label: 'Thigh Width Band', a: 20, b: 22, tol: 0.024, action: 'Adjust thighs sculpt & mass toward reference front band.' },
    ];
    for (const ck of checks) {
      const refV = bandAvg(refP, ck.a, ck.b);
      const renV = bandAvg(renP, ck.a, ck.b);
      const delta = round2(renV - refV);
      if (Math.abs(delta) > ck.tol) {
        defects.push({
          code: ck.code,
          severity: Math.abs(delta) > ck.tol * 1.9 ? 'blocker' : 'warning',
          metricLabel: ck.label,
          observed: round2(renV),
          expected: round2(refV),
          signedDelta: delta,
          message: `${ck.label} is ${delta > 0 ? 'wider' : 'narrower'} than reference (${renV.toFixed(3)} vs ${refV.toFixed(3)}).`,
          suggestedAction: ck.action,
        });
      }
    }
  }

  const refProf = input.referencePanels.find((p) => p.role === 'profile' && !p.isHeadCloseUp);
  const renProf = input.renderedViews.profile;
  if (refProf && renProf) {
    const refP = measureSilhouetteProfile32(refProf.mask, refProf.rgba.width, refProf.rgba.height).profile;
    const renMask = extractCleanForegroundMask(renProf);
    const renP = measureSilhouetteProfile32(renMask, renProf.width, renProf.height).profile;
    const bandAvg = (p: number[], a: number, b: number) => {
      let s = 0, c = 0;
      for (let i = a; i <= b; i++) { s += p[i]; c++; }
      return c ? s / c : 0;
    };
    const refWaistD = bandAvg(refP, 11, 12);
    const renWaistD = bandAvg(renP, 11, 12);
    const waistDelta = round2(renWaistD - refWaistD);
    if (Math.abs(waistDelta) > 0.022) {
      defects.push({
        code: 'body_waist_mismatch',
        severity: Math.abs(waistDelta) > 0.045 ? 'blocker' : 'warning',
        metricLabel: 'Profile Waist Depth',
        observed: round2(renWaistD),
        expected: round2(refWaistD),
        signedDelta: waistDelta,
        message: `Side-profile waist depth is ${waistDelta > 0 ? 'thicker' : 'slimmer'} than reference (${renWaistD.toFixed(3)} vs ${refWaistD.toFixed(3)}).`,
        suggestedAction: 'Adjust waist & belly sculpts + mass to match side-profile waist depth.',
      });
    }
  }

  // Strict quality score: base accuracy minus explicit physical defect penalties so glaring mistakes NEVER pass!
  let penalty = 0;
  for (const d of defects) penalty += d.severity === 'blocker' ? 6.5 : 1.8;
  const rigQualityPct = round1(clamp(accuracy.overallPct - penalty, 0, 100));

  return { rigQualityPct, accuracy, defects };
}

/** Synthesize a damped, concrete repair patch from diagnosed defects. */
export function synthesizeRepairsFromDefects(
  defects: readonly AgenticDefect[],
  current: {
    hairProfile: HairSheetProfile;
    eyeZOffsetM: number;
    sliders: Record<string, number>;
    sculpt: Record<string, number>;
  },
): AgenticRepairPatch | null {
  if (!defects.length) return null;
  const hairPatch: Partial<HairSheetProfile> = {};
  const sliderDeltas: Record<string, number> = {};
  const sculptDeltas: Record<string, number> = {};
  const garmentColors: Partial<Record<'top' | 'outer' | 'bottom', string>> = {};
  let skinHex: string | undefined;
  let hairColor: string | undefined;
  let eyeZOffsetDeltaM = 0;
  const reasons: AgenticRepairPatch['reasons'] = [];

  for (const d of defects) {
    switch (d.code) {
      case 'hair_scalp_gap':
      case 'hair_crown_too_tall': {
        const curProf = current.hairProfile.crownProfileMm ?? [5, 12, 13, 9];
        const ratio = clamp(d.expected / Math.max(8, d.observed), 0.50, 0.88);
        hairPatch.crownLiftM = round3(clamp(current.hairProfile.crownLiftM * ratio, 0.008, 0.018));
        hairPatch.crownProfileMm = [
          round1(clamp(curProf[0] * ratio, 3.8, 7.0)),
          round1(clamp(curProf[1] * ratio, 7.5, 16.0)),
          round1(clamp(curProf[2] * ratio, 8.5, 17.5)),
          round1(clamp(curProf[3] * ratio, 6.0, 13.0)),
        ];
        reasons.push({
          defectCode: d.code,
          actionKey: 'hair.crownScale',
          deltaValue: round2(ratio),
          note: `Scaled crown loft by ${ratio.toFixed(2)}x to seat hair tightly to skull dome.`,
        });
        break;
      }
      case 'hair_crown_too_flat': {
        const curProf = current.hairProfile.crownProfileMm ?? [4.5, 9, 10, 8];
        hairPatch.crownLiftM = round3(clamp(current.hairProfile.crownLiftM * 1.18, 0.009, 0.020));
        hairPatch.crownProfileMm = [
          round1(clamp(curProf[0] * 1.12, 4.2, 8.0)),
          round1(clamp(curProf[1] * 1.18, 9.0, 18.0)),
          round1(clamp(curProf[2] * 1.15, 10.0, 19.0)),
          round1(clamp(curProf[3] * 1.12, 7.0, 14.0)),
        ];
        reasons.push({
          defectCode: d.code,
          actionKey: 'hair.crownScale',
          deltaValue: 1.18,
          note: 'Lifted crown slightly toward reference profile loft.',
        });
        break;
      }
      case 'hair_ear_occlusion': {
        hairPatch.earExposed = true;
        hairPatch.halfUpGather = true;
        hairPatch.templeVolumeM = Math.min(current.hairProfile.templeVolumeM, 0.006);
        reasons.push({
          defectCode: d.code,
          actionKey: 'hair.earExposed',
          deltaValue: 1,
          note: 'Locked earExposed=true & tight over-ear temple sweep to uncover ears.',
        });
        break;
      }
      case 'eye_recessed': {
        const stepM = clamp((-d.signedDelta) * 0.0007, 0.0005, 0.0022);
        eyeZOffsetDeltaM += stepM;
        reasons.push({
          defectCode: d.code,
          actionKey: 'eye.zOffsetM',
          deltaValue: stepM,
          note: `Advanced cornea seating +${(stepM * 1000).toFixed(2)} mm toward central eyelid apex.`,
        });
        break;
      }
      case 'eye_protruding': {
        const stepM = -clamp(d.signedDelta * 0.0007, 0.0005, 0.0022);
        eyeZOffsetDeltaM += stepM;
        reasons.push({
          defectCode: d.code,
          actionKey: 'eye.zOffsetM',
          deltaValue: stepM,
          note: `Recessed cornea seating ${(stepM * 1000).toFixed(2)} mm inside eyelid rim.`,
        });
        break;
      }
      case 'body_shoulders_mismatch': {
        const dv = round2(clamp(-d.signedDelta * 2.2, -0.18, 0.18));
        sculptDeltas.shoulders = (sculptDeltas.shoulders ?? 0) + dv;
        reasons.push({
          defectCode: d.code,
          actionKey: 'body.shouldersDelta',
          deltaValue: dv,
          note: `Nudged shoulders sculpt ${dv > 0 ? '+' : ''}${dv} toward front reference band.`,
        });
        break;
      }
      case 'body_waist_mismatch': {
        const dv = round2(clamp(-d.signedDelta * 3.0, -0.22, 0.22));
        sculptDeltas.waist = (sculptDeltas.waist ?? 0) + dv;
        sculptDeltas.belly = (sculptDeltas.belly ?? 0) + round2(dv * 0.65);
        sliderDeltas.mass = (sliderDeltas.mass ?? 0) + round2(clamp(dv * 0.28, -0.06, 0.06));
        reasons.push({
          defectCode: d.code,
          actionKey: 'body.waistDelta',
          deltaValue: dv,
          note: `Adjusted waist/belly sculpt (${dv > 0 ? '+' : ''}${dv}) to match side-profile waist depth.`,
        });
        break;
      }
      case 'body_hips_mismatch': {
        const dv = round2(clamp(-d.signedDelta * 2.4, -0.20, 0.20));
        sculptDeltas.hips = (sculptDeltas.hips ?? 0) + dv;
        reasons.push({
          defectCode: d.code,
          actionKey: 'body.hipsDelta',
          deltaValue: dv,
          note: `Adjusted hips sculpt (${dv > 0 ? '+' : ''}${dv}) toward reference pelvis width.`,
        });
        break;
      }
      case 'body_thighs_mismatch': {
        const dv = round2(clamp(-d.signedDelta * 2.6, -0.18, 0.18));
        sculptDeltas.thighs = (sculptDeltas.thighs ?? 0) + dv;
        reasons.push({
          defectCode: d.code,
          actionKey: 'body.thighsDelta',
          deltaValue: dv,
          note: `Adjusted thighs sculpt (${dv > 0 ? '+' : ''}${dv}) toward reference leg silhouette.`,
        });
        break;
      }
      case 'skin_neck_seam':
      case 'skin_tone_mismatch': {
        if (d.targetHex) {
          skinHex = d.targetHex;
          reasons.push({
            defectCode: d.code,
            actionKey: 'skin.albedoHex',
            deltaValue: round1(d.observed),
            note: `Adjusted base skin albedo toward ${d.targetHex} to close ΔE ${d.observed.toFixed(1)}.`,
          });
        }
        break;
      }
      case 'hair_color_mismatch': {
        if (d.targetHex) {
          hairColor = d.targetHex;
          hairPatch.midHex = d.targetHex;
          reasons.push({
            defectCode: d.code,
            actionKey: 'hair.albedoHex',
            deltaValue: round1(d.observed),
            note: `Compensated hair albedo toward ${d.targetHex} to match sheet ΔE.`,
          });
        }
        break;
      }
      case 'garment_outer_color_mismatch': {
        if (d.targetHex) {
          garmentColors.outer = d.targetHex;
          reasons.push({
            defectCode: d.code,
            actionKey: 'wardrobe.outerHex',
            deltaValue: round1(d.observed),
            note: `Compensated outer garment albedo toward ${d.targetHex} (ΔE ${d.observed.toFixed(1)}).`,
          });
        }
        break;
      }
      case 'garment_bottom_color_mismatch': {
        if (d.targetHex) {
          garmentColors.bottom = d.targetHex;
          reasons.push({
            defectCode: d.code,
            actionKey: 'wardrobe.bottomHex',
            deltaValue: round1(d.observed),
            note: `Compensated bottom garment albedo toward ${d.targetHex} (ΔE ${d.observed.toFixed(1)}).`,
          });
        }
        break;
      }
      default:
        break;
    }
  }

  if (!reasons.length) return null;
  return {
    ...(Object.keys(hairPatch).length ? { hairProfile: hairPatch } : {}),
    ...(Math.abs(eyeZOffsetDeltaM) > 1e-5 ? { eyeZOffsetDeltaM } : {}),
    ...(Object.keys(sliderDeltas).length ? { sliderDeltas } : {}),
    ...(Object.keys(sculptDeltas).length ? { sculptDeltas } : {}),
    ...(skinHex ? { skinHex } : {}),
    ...(hairColor ? { hairColor } : {}),
    ...(Object.keys(garmentColors).length ? { garmentColors } : {}),
    reasons,
  };
}

export interface AgenticRigLoopState {
  hairProfile: HairSheetProfile;
  eyeZOffsetM: number;
  sliders: Record<string, number>;
  sculpt: Record<string, number>;
  skinHex?: string;
  hairColor?: string;
  garmentColors?: Partial<Record<'top' | 'outer' | 'bottom', string>>;
}

export interface RecursiveAgenticLoopAdapter {
  getDoc: () => PlajahCharacterDoc;
  getState: () => AgenticRigLoopState;
  applyState: (next: AgenticRigLoopState) => Promise<void> | void;
  captureViews: (roles: SheetViewRole[]) => Promise<Partial<Record<SheetViewRole, RgbaBuffer>>>;
  collectTelemetry: () => Rig3DGeometryTelemetry | null;
  onProgress?: (msg: string) => void;
}

function applyLearnedLessonToState(state: AgenticRigLoopState, lesson: RigLearnedLesson): AgenticRigLoopState {
  const next: AgenticRigLoopState = {
    hairProfile: { ...state.hairProfile, ...(state.hairProfile.crownProfileMm ? { crownProfileMm: [...state.hairProfile.crownProfileMm] as [number, number, number, number] } : {}) },
    eyeZOffsetM: state.eyeZOffsetM,
    sliders: { ...state.sliders },
    sculpt: { ...state.sculpt },
    ...(state.skinHex ? { skinHex: state.skinHex } : {}),
    ...(state.hairColor ? { hairColor: state.hairColor } : {}),
    ...(state.garmentColors ? { garmentColors: { ...state.garmentColors } } : {}),
  };
  if (lesson.actionKey === 'hair.earExposed' && lesson.deltaValue >= 0.5) {
    next.hairProfile.earExposed = true;
  } else if (lesson.actionKey === 'hair.crownScale' && lesson.deltaValue > 0.5 && lesson.deltaValue < 1.0 && next.hairProfile.crownLiftM > 0.017) {
    next.hairProfile.crownLiftM = round3(clamp(next.hairProfile.crownLiftM * lesson.deltaValue, 0.009, 0.018));
    if (next.hairProfile.crownProfileMm) {
      next.hairProfile.crownProfileMm = next.hairProfile.crownProfileMm.map((v) => round1(clamp(v * lesson.deltaValue, 4.0, 17.0))) as [number, number, number, number];
    }
  } else if (lesson.actionKey === 'eye.zOffsetM') {
    next.eyeZOffsetM = clamp(next.eyeZOffsetM + lesson.deltaValue * 0.5, -0.0025, 0.0025);
  } else if (lesson.actionKey === 'body.waistDelta') {
    next.sculpt.waist = round2(clamp((next.sculpt.waist ?? 0) + lesson.deltaValue, -0.55, 0.55));
  }
  return next;
}

function applyRepairPatchToState(state: AgenticRigLoopState, patch: AgenticRepairPatch): AgenticRigLoopState {
  const next: AgenticRigLoopState = {
    hairProfile: { ...state.hairProfile, ...(patch.hairProfile ?? {}) },
    eyeZOffsetM: clamp(state.eyeZOffsetM + (patch.eyeZOffsetDeltaM ?? 0), -0.0035, 0.0035),
    sliders: { ...state.sliders },
    sculpt: { ...state.sculpt },
    ...(patch.skinHex ?? state.skinHex ? { skinHex: patch.skinHex ?? state.skinHex } : {}),
    ...(patch.hairColor ?? state.hairColor ? { hairColor: patch.hairColor ?? state.hairColor } : {}),
    ...(state.garmentColors || patch.garmentColors
      ? { garmentColors: { ...(state.garmentColors ?? {}), ...(patch.garmentColors ?? {}) } }
      : {}),
  };
  if (patch.sliderDeltas) {
    for (const [k, dv] of Object.entries(patch.sliderDeltas)) {
      next.sliders[k] = round2(clamp((next.sliders[k] ?? 0.5) + dv, 0.04, 0.96));
    }
  }
  if (patch.sculptDeltas) {
    for (const [k, dv] of Object.entries(patch.sculptDeltas)) {
      next.sculpt[k] = round2(clamp((next.sculpt[k] ?? 0) + dv, -0.65, 0.65));
    }
  }
  return next;
}

/**
 * Automatic, Recursive, Self-Learning Agentic Rig Verification & Auto-Repair Loop.
 * Applies high-confidence learned priors on Pass 0, then iteratively inspects 3D geometry + multi-angle
 * renders, diagnoses obvious defects, repairs them, verifies monotonic improvement (rolling back any regression),
 * and updates `lessonStore` so future character extractions get progressively stronger!
 */
export async function runRecursiveAgenticRigLoop(params: {
  adapter: RecursiveAgenticLoopAdapter;
  referencePanels: SheetPanel[];
  measurement: MultiViewCharacterMeasurement;
  hasProjectedHeadTexture: boolean;
  lessonStore: RigLessonStore;
  maxIterations?: number;
  targetPct?: number;
}): Promise<RecursiveAgenticReport> {
  const maxIter = clamp(params.maxIterations ?? 4, 0, 6);
  const targetPct = params.targetPct ?? ACCURACY_TARGET_PCT;
  const allRoles = [...new Set(params.referencePanels.map((p) => p.role).filter((r) => r !== 'unknown' && r !== 'flatLay'))];
  // In fast verification mode (maxIter === 0), skip expression panels (smile/frown/surprise) to save ~3x WebGL readbacks
  const roles = maxIter === 0
    ? allRoles.filter((r) => !r.startsWith('expr'))
    : allRoles;
  const initState = params.adapter.getState();

  const contextTags = buildCharacterContextTags({
    hairStyleId: params.measurement.hairStyleId,
    earExposed: initState.hairProfile.earExposed,
    halfUpGather: initState.hairProfile.halfUpGather,
    hasOuterLayer: params.measurement.garmentReading.hasOuterLayer,
    sex: initState.sliders.sex,
  });

  // Pass 0: Proactively apply high-confidence learned lessons matching this character archetype
  // (Skip extra slow redress pass in maxIter === 0 fast extraction mode when defaults are already calibrated!)
  const matchingPriors = maxIter > 0 ? findMatchingLessons(params.lessonStore, contextTags, 0.70) : [];
  const appliedPriorIds: string[] = [];

  const iterations: AgenticInspectionSnapshot[] = [];
  const learnedLessonIds = new Set<string>();

  params.adapter.onProgress?.(`Agentic Self-Check Pass 0: inspecting 3D geometry & ${roles.length} views…`);
  let views = await params.adapter.captureViews(roles);
  let telemetry = params.adapter.collectTelemetry();
  let curState = params.adapter.getState();
  let evalRes = inspectRigComprehensively({
    doc: params.adapter.getDoc(),
    referencePanels: params.referencePanels,
    renderedViews: views,
    measurement: params.measurement,
    telemetry,
    hasProjectedHeadTexture: params.hasProjectedHeadTexture,
    hairProfile: curState.hairProfile,
    targetPct,
  });

  const initialQualityPct = evalRes.rigQualityPct;
  const baseline=evalRes.accuracy;
  if(matchingPriors.length){
    let accept=false;
    try{
      let candidate=initState;
      for(const prior of matchingPriors)candidate=applyLearnedLessonToState(candidate,prior);
      await params.adapter.applyState(candidate);
      const renderedViews=await params.adapter.captureViews(roles);
      const stats=params.adapter.collectTelemetry();
      const trial=inspectRigComprehensively({
        doc:params.adapter.getDoc(),referencePanels:params.referencePanels,renderedViews,
        measurement:params.measurement,telemetry:stats,hasProjectedHeadTexture:params.hasProjectedHeadTexture,
        hairProfile:candidate.hairProfile,targetPct,
      });
      if(trial.rigQualityPct>=initialQualityPct&&preservesLikeness(baseline,trial.accuracy)&&
        trial.defects.filter(d=>d.severity==='blocker').length<=evalRes.defects.filter(d=>d.severity==='blocker').length){
        curState=candidate;views=renderedViews;telemetry=stats;evalRes=trial;
        appliedPriorIds.push(...matchingPriors.map(p=>p.id));
        accept=true;
      }
    }finally{if(!accept)await params.adapter.applyState(initState)}
  }
  iterations.push({
    iteration: 0,
    rigQualityPct: evalRes.rigQualityPct,
    accuracy: evalRes.accuracy,
    telemetry,
    defects: evalRes.defects,
    blockerCount: evalRes.defects.filter((d) => d.severity === 'blocker').length,
    warningCount: evalRes.defects.filter((d) => d.severity === 'warning').length,
    actionTaken: appliedPriorIds.length ? `Applied ${appliedPriorIds.length} learned prior(s)` : 'Baseline inspection',
    kept: true,
  });

  let converged = iterations[0].blockerCount === 0 && evalRes.rigQualityPct >= targetPct;

  for (let iter = 1; iter <= maxIter && !converged; iter++) {
    const patch = synthesizeRepairsFromDefects(evalRes.defects, curState);
    if (!patch) break;

    const prevState = curState;
    const prevEval = evalRes;
    const prevBlockers = prevEval.defects.filter((d) => d.severity === 'blocker').length;
    const actionDesc = patch.reasons.map((r) => `${r.defectCode}→${r.actionKey}`).join(', ');
    params.adapter.onProgress?.(`Agentic Repair Pass ${iter}/${maxIter}: fixing ${actionDesc}…`);

    const nextState = applyRepairPatchToState(prevState, patch);
    const nextViews = await (async()=>{
      try{
        await params.adapter.applyState(nextState);
        return await params.adapter.captureViews(roles);
      }catch(error){await params.adapter.applyState(prevState);throw error}
    })();
    const nextTelemetry = params.adapter.collectTelemetry();
    const nextEval = inspectRigComprehensively({
      doc: params.adapter.getDoc(),
      referencePanels: params.referencePanels,
      renderedViews: nextViews,
      measurement: params.measurement,
      telemetry: nextTelemetry,
      hasProjectedHeadTexture: params.hasProjectedHeadTexture,
      hairProfile: nextState.hairProfile,
      targetPct,
    });

    const nextBlockers = nextEval.defects.filter((d) => d.severity === 'blocker').length;
    const scoreGain = round1(nextEval.rigQualityPct - prevEval.rigQualityPct);
    const blockersReduced = prevBlockers - nextBlockers;
    const improved = blockersReduced >= 0 && scoreGain >= 0 &&
      (blockersReduced > 0 || scoreGain >= 0.2) &&
      preservesLikeness(baseline,nextEval.accuracy) &&
      preservesLikeness(prevEval.accuracy,nextEval.accuracy);

    if (improved) {
      curState = nextState;
      views = nextViews;
      telemetry = nextTelemetry;
      evalRes = nextEval;
      for (const r of patch.reasons) {
        const lesson = recordLessonOutcome(params.lessonStore, {
          defectCode: r.defectCode,
          contextTags,
          actionKey: r.actionKey,
          deltaValue: r.deltaValue,
          scoreGain,
          blockersReduced,
          rolledBack: false,
          note: r.note,
        });
        learnedLessonIds.add(lesson.id);
      }
      iterations.push({
        iteration: iter,
        rigQualityPct: nextEval.rigQualityPct,
        accuracy: nextEval.accuracy,
        telemetry: nextTelemetry,
        defects: nextEval.defects,
        blockerCount: nextBlockers,
        warningCount: nextEval.defects.filter((d) => d.severity === 'warning').length,
        actionTaken: `${actionDesc} (${scoreGain >= 0 ? '+' : ''}${scoreGain.toFixed(1)}%, blockers ${prevBlockers}→${nextBlockers})`,
        kept: true,
      });
      if (nextBlockers === 0 && nextEval.rigQualityPct >= targetPct) {
        converged = true;
      }
    } else {
      // Strict monotonic rollback: never degrade the character rig, and record the lesson penalty!
      await params.adapter.applyState(prevState);
      for (const r of patch.reasons) {
        const lesson = recordLessonOutcome(params.lessonStore, {
          defectCode: r.defectCode,
          contextTags,
          actionKey: r.actionKey,
          deltaValue: r.deltaValue,
          scoreGain,
          blockersReduced,
          rolledBack: true,
          note: r.note,
        });
        learnedLessonIds.add(lesson.id);
      }
      iterations.push({
        iteration: iter,
        rigQualityPct: nextEval.rigQualityPct,
        accuracy: nextEval.accuracy,
        telemetry: nextTelemetry,
        defects: nextEval.defects,
        blockerCount: nextBlockers,
        warningCount: nextEval.defects.filter((d) => d.severity === 'warning').length,
        actionTaken: `Rolled back ${actionDesc} (Δ${scoreGain.toFixed(1)}%)`,
        kept: false,
      });
      break;
    }
  }

  params.lessonStore.totalRuns += 1;

  const finalQualityPct = evalRes.rigQualityPct;
  const finalBlockers = evalRes.defects.filter((d) => d.severity === 'blocker').length;
  const summary = `Agentic Self-Check (${iterations.length - 1} repair pass${iterations.length - 1 === 1 ? '' : 'es'}): ${initialQualityPct.toFixed(1)}% → ${finalQualityPct.toFixed(1)}% · ${finalBlockers} blockers · ${params.lessonStore.lessons.length} learned lessons active.`;

  return {
    initialQualityPct,
    finalQualityPct,
    converged,
    iterations,
    finalAccuracy: evalRes.accuracy,
    finalTelemetry: telemetry,
    finalDefects: evalRes.defects,
    appliedPriorIds,
    learnedLessonIds: [...learnedLessonIds],
    summary,
  };
}

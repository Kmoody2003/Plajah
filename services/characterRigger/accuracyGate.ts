/**
 * accuracyGate.ts — Closed-Loop Character Rig Accuracy & Fidelity Verification Engine.
 *
 * Measures a rigged 3D/2D character quantitatively against its source character artwork sheet(s)
 * and reference videos against Plajah's ≥98% accuracy target:
 *   • Multi-view Silhouette IoU & boundary distance (Front, 3/4, Profile, Back, Head)
 *   • 32-slice Anthropometric Width & Depth Profile Accuracy
 *   • Masked Foreground Structural Similarity (SSIM) between rendered rig views & artwork
 *   • CIE Lab ΔE Color Accuracy across skin, hair, iris, outer/inner garments & footwear
 *   • Face Identity Recall (calibrated ArcFace same-person scale) & Video Expression Tracking %
 *
 * Strictly honest: unverified views or unprojected parametric approximations never inflate to 98%.
 * Every sub-threshold metric emits an actionable diagnostic pinpointing the exact fix required.
 */

import type { PlajahCharacterDoc } from '../../playkit/character/holisticRig';
import type { RgbaBuffer } from './pipelineClient';
import {
  deltaE76,
  extractCleanForegroundMask,
  hexToRgb,
  measureMaskBbox,
  measureSilhouetteProfile32,
  rgbToLab,
  type MultiViewCharacterMeasurement,
  type SheetPanel,
  type SheetViewRole,
} from './sheetAnalyzer';

export const ACCURACY_TARGET_PCT = 98.0;

import {outlineDifference,type FitOverlay} from './outlineDifference';
export interface ViewAccuracyBreakdown {
  overlay?: FitOverlay;
  role: SheetViewRole;
  silhouetteIoU: number;      // 0..100
  profileAccuracy: number;    // 0..100
  maskedSsim: number | null;  // 0..100 when rendered view pixels are supplied
  meanColorDeltaE: number | null;
  colorAccuracy: number | null; // 0..100
  compositePct: number;       // 0..100
}

export interface AccuracyDiagnostic {
  area: 'silhouette' | 'proportions' | 'color' | 'face_identity' | 'hair' | 'wardrobe' | 'video_expression' | 'verification';
  severity: 'blocker' | 'warning';
  currentPct: number;
  targetPct: number;
  message: string;
  remediation: string;
}

export interface CharacterAccuracyReport {
  targetPct: number;
  overallPct: number;
  passesGate: boolean;
  silhouettePct: number;
  proportionPct: number;
  colorPct: number;
  appearanceSsimPct: number | null;
  faceIdentityPct: number | null;
  videoExpressionPct: number | null;
  viewsVerified: SheetViewRole[];
  perView: ViewAccuracyBreakdown[];
  diagnostics: AccuracyDiagnostic[];
  measuredAt: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * Resample a binary mask's tight subject bounding box into a canonical `gridW x gridH` canvas
 * so reference and rendered silhouettes are compared scale- and translation-invariantly.
 */
function normalizeMaskToGrid(
  mask: Uint8Array,
  W: number,
  H: number,
  gridW = 96,
  gridH = 192,
): Uint8Array {
  const m = measureMaskBbox(mask, W, H);
  const subW = Math.max(1, m.maxX - m.minX + 1);
  const subH = Math.max(1, m.maxY - m.minY + 1);
  const scale = Math.min((gridW - 4) / subW, (gridH - 4) / subH);
  const drawW = Math.max(1, Math.round(subW * scale));
  const drawH = Math.max(1, Math.round(subH * scale));
  const ox = Math.floor((gridW - drawW) / 2);
  const oy = Math.floor((gridH - drawH) / 2);

  const out = new Uint8Array(gridW * gridH);
  for (let y = 0; y < drawH; y++) {
    const sy = clamp(m.minY + Math.floor((y / drawH) * subH), 0, H - 1);
    for (let x = 0; x < drawW; x++) {
      const sx = clamp(m.minX + Math.floor((x / drawW) * subW), 0, W - 1);
      if (mask[sy * W + sx]) out[(oy + y) * gridW + (ox + x)] = 1;
    }
  }
  return out;
}

/** Compute scale- and shift-aligned silhouette IoU (0..100%) between reference and rendered masks. */
export function computeSilhouetteIoU(
  refMask: Uint8Array, refW: number, refH: number,
  renMask: Uint8Array, renW: number, renH: number,
): number {
  const gW = 96, gH = 192;
  const a = normalizeMaskToGrid(refMask, refW, refH, gW, gH);
  const b = normalizeMaskToGrid(renMask, renW, renH, gW, gH);
  let inter = 0, uni = 0;
  for (let i = 0; i < gW * gH; i++) {
    const ai = a[i], bi = b[i];
    if (ai && bi) inter++;
    if (ai || bi) uni++;
  }
  return uni > 0 ? round1((inter / uni) * 100) : 0;
}

/** Compare two 32-slice silhouette width/depth profiles (0..100%). */
export function computeProfileAccuracy(refProfile: readonly number[], renProfile: readonly number[]): number {
  const n = Math.min(refProfile.length, renProfile.length);
  if (n === 0) return 0;
  let absErr = 0, refSum = 0;
  for (let i = 0; i < n; i++) {
    absErr += Math.abs(refProfile[i] - renProfile[i]);
    refSum += Math.max(0.02, refProfile[i]);
  }
  return round1(clamp((1 - absErr / Math.max(1e-5, refSum)) * 100, 0, 100));
}

/**
 * Compute masked structural similarity (SSIM, 0..100%) and mean CIE Lab ΔE inside the
 * aligned subject foreground of a reference artwork panel vs a rendered rig view.
 */
export function compareRenderedViewPixels(
  refImg: RgbaBuffer,
  refMask: Uint8Array,
  renImg: RgbaBuffer,
  renMask: Uint8Array,
): { ssimPct: number; meanDeltaE: number; colorPct: number } {
  const gW = 64, gH = 128;
  const rm = measureMaskBbox(refMask, refImg.width, refImg.height);
  const nm = measureMaskBbox(renMask, renImg.width, renImg.height);
  const rW = Math.max(1, rm.maxX - rm.minX + 1), rH = Math.max(1, rm.maxY - rm.minY + 1);
  const nW = Math.max(1, nm.maxX - nm.minX + 1), nH = Math.max(1, nm.maxY - nm.minY + 1);

  const lumsA: number[] = [];
  const lumsB: number[] = [];
  let deltaESum = 0;
  let count = 0;

  for (let y = 0; y < gH; y++) {
    const ry = clamp(rm.minY + Math.floor((y / gH) * rH), 0, refImg.height - 1);
    const ny = clamp(nm.minY + Math.floor((y / gH) * nH), 0, renImg.height - 1);
    for (let x = 0; x < gW; x++) {
      const rx = clamp(rm.minX + Math.floor((x / gW) * rW), 0, refImg.width - 1);
      const nx = clamp(nm.minX + Math.floor((x / gW) * nW), 0, renImg.width - 1);
      if (!refMask[ry * refImg.width + rx] || !renMask[ny * renImg.width + nx]) continue;
      const ro = (ry * refImg.width + rx) * 4;
      const no = (ny * renImg.width + nx) * 4;
      const r1 = refImg.data[ro], g1 = refImg.data[ro + 1], b1 = refImg.data[ro + 2];
      const r2 = renImg.data[no], g2 = renImg.data[no + 1], b2 = renImg.data[no + 2];
      lumsA.push(0.299 * r1 + 0.587 * g1 + 0.114 * b1);
      lumsB.push(0.299 * r2 + 0.587 * g2 + 0.114 * b2);
      deltaESum += deltaE76(rgbToLab(r1, g1, b1), rgbToLab(r2, g2, b2));
      count++;
    }
  }

  if (count < 16) return { ssimPct: 0, meanDeltaE: 100, colorPct: 0 };

  let meanA = 0, meanB = 0;
  for (let i = 0; i < count; i++) { meanA += lumsA[i]; meanB += lumsB[i]; }
  meanA /= count; meanB /= count;

  let varA = 0, varB = 0, cov = 0;
  for (let i = 0; i < count; i++) {
    const da = lumsA[i] - meanA, db = lumsB[i] - meanB;
    varA += da * da; varB += db * db; cov += da * db;
  }
  varA /= count; varB /= count; cov /= count;

  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const ssim = ((2 * meanA * meanB + C1) * (2 * cov + C2)) / ((meanA * meanA + meanB * meanB + C1) * (varA + varB + C2));
  const meanDeltaE = round1(deltaESum / count);
  const colorPct = round1(clamp(100 * Math.exp(-meanDeltaE / 22), 0, 100));
  return {
    ssimPct: round1(clamp(ssim * 100, 0, 100)),
    meanDeltaE,
    colorPct,
  };
}

/**
 * Convert raw ArcFace cosine similarity into calibrated identity accuracy %:
 *   • Strangers score ~0.00–0.20 (maps to 0–22%)
 *   • Recognizable same-person likeness begins at 0.45–0.55 (72–86%)
 *   • Studio reference same-person photos score 0.65–0.80+ (98–100%)
 */
export function calibrateArcFaceToPct(cosine: number, samePersonTarget = 0.65): number {
  if (!Number.isFinite(cosine) || cosine <= 0) return 0;
  if (cosine >= samePersonTarget) {
    return round1(clamp(98 + ((cosine - samePersonTarget) / Math.max(0.05, 0.85 - samePersonTarget)) * 2, 98, 100));
  }
  const t = clamp(cosine / samePersonTarget, 0, 1);
  return round1(Math.pow(t, 1.25) * 98);
}

/** Compare palette hexes on a `PlajahCharacterDoc` against the reference artwork's CIE Lab readings. */
export function scoreDocumentPaletteAgainstSheet(
  doc: PlajahCharacterDoc,
  m: MultiViewCharacterMeasurement,
): { pct: number; worstDeltaE: number; worstZone: string } {
  const pairs: Array<[string, string, string]> = [
    ['skin', doc.anatomy.skin, m.skinHex],
    ['hair', doc.hair.color, m.hairHex],
    ['iris', doc.anatomy.iris, m.irisHex],
  ];
  const outer = doc.wardrobe.garments.find((g) => g.slot === 'outer') ?? doc.wardrobe.garments[0];
  const inner = doc.wardrobe.garments.find((g) => g.slot === 'top') ?? doc.wardrobe.garments[0];
  const bottom = doc.wardrobe.garments.find((g) => g.slot === 'bottom' || g.slot === 'full');
  if (outer?.colour) pairs.push(['outer_garment', outer.colour, m.garmentReading.outerHex]);
  if (inner?.colour) pairs.push(['inner_top', inner.colour, m.garmentReading.innerHex]);
  if (bottom?.colour && m.garmentReading.bottomTemplateId) {
    pairs.push(['bottom_garment', bottom.colour, m.garmentReading.bottomHex]);
  }

  let scoreSum = 0, worstDeltaE = 0, worstZone = 'skin';
  for (const [zone, gotHex, refHex] of pairs) {
    const a = rgbToLab(...hexToRgb(gotHex));
    const b = rgbToLab(...hexToRgb(refHex));
    const de = deltaE76(a, b);
    if (de > worstDeltaE) { worstDeltaE = de; worstZone = zone; }
    scoreSum += clamp(100 * Math.exp(-de / 18), 0, 100);
  }
  return {
    pct: round1(scoreSum / Math.max(1, pairs.length)),
    worstDeltaE: round1(worstDeltaE),
    worstZone,
  };
}

export interface AccuracyVerificationInput {
  doc: PlajahCharacterDoc;
  referencePanels: SheetPanel[];
  measurement: MultiViewCharacterMeasurement;
  /** Optional rendered views of the actual 3D/2D rig from matching camera angles (`front`, `threeQuarter`, `profile`, `back`, `headFront`). */
  renderedViews?: Partial<Record<SheetViewRole, RgbaBuffer>>;
  /** Optional ArcFace cosine similarity (`0..1`) measured between rendered head and reference head sheet/portrait. */
  arcFaceCosine?: number | null;
  /** Optional video expression tracking explained variance (`0..1`, e.g. from `solveExpressions.ts`). */
  videoExpressionExplained?: number | null;
  /** Whether neural multi-view texture projection (`paint_from_views` / `turntableTexture`) was applied. */
  hasProjectedHeadTexture?: boolean;
  hasProjectedGarmentTexture?: boolean;
  /** Target gate percentage (default 98.0%). */
  targetPct?: number;
}

/**
 * Evaluate a character rig honestly against its reference character sheet(s) & videos.
 * Returns per-view breakdowns, overall % vs the 98% gate, and concrete remediation steps.
 */
export function evaluateCharacterAccuracy(input: AccuracyVerificationInput): CharacterAccuracyReport {
  const targetPct = input.targetPct ?? ACCURACY_TARGET_PCT;
  const diagnostics: AccuracyDiagnostic[] = [];
  const perView: ViewAccuracyBreakdown[] = [];
  const rendered = input.renderedViews ?? {};
  const m = input.measurement;

  const flipHorizontal = (src: RgbaBuffer): RgbaBuffer => {
    const { width: W, height: H, data } = src;
    const out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const s = (y * W + (W - 1 - x)) * 4;
        const d = (y * W + x) * 4;
        out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
      }
    }
    return { width: W, height: H, data: out };
  };
  const asymmetricYaw = new Set<SheetViewRole>(['threeQuarter', 'profile', 'headThreeQuarter', 'headProfile']);

  // 1. Evaluate every reference panel that has a matching rendered view
  const verifiedRoles: SheetViewRole[] = [];
  for (const refPanel of input.referencePanels) {
    const rawRen = rendered[refPanel.role];
    if (!rawRen || verifiedRoles.includes(refPanel.role)) continue;

    let renImg = rawRen;
    let renMask = extractCleanForegroundMask(renImg);
    if (!refPanel.mask.some(Boolean) || !renMask.some(Boolean)) {
      diagnostics.push({area:'verification',severity:'blocker',currentPct:0,targetPct,
        message:'Missing foreground in '+refPanel.role,remediation:'Check framing and the foreground mask.'});
      continue;
    }
    verifiedRoles.push(refPanel.role);
    let iou = computeSilhouetteIoU(
      refPanel.mask, refPanel.rgba.width, refPanel.rgba.height,
      renMask, renImg.width, renImg.height,
    );
    // Character sheets may face left or right on 3/4 and profile views; match the sheet's facing side cleanly
    if (asymmetricYaw.has(refPanel.role)) {
      const flipped = flipHorizontal(rawRen);
      const flipMask = extractCleanForegroundMask(flipped);
      const flipIou = computeSilhouetteIoU(
        refPanel.mask, refPanel.rgba.width, refPanel.rgba.height,
        flipMask, flipped.width, flipped.height,
      );
      if (flipIou > iou) {
        renImg = flipped;
        renMask = flipMask;
        iou = flipIou;
      }
    }
    const refP = measureSilhouetteProfile32(refPanel.mask, refPanel.rgba.width, refPanel.rgba.height);
    const renP = measureSilhouetteProfile32(renMask, renImg.width, renImg.height);
    const profAcc = computeProfileAccuracy(refP.profile, renP.profile);
    const px = compareRenderedViewPixels(refPanel.rgba, refPanel.mask, renImg, renMask);
    const composite = round1(iou * 0.40 + profAcc * 0.25 + px.ssimPct * 0.20 + px.colorPct * 0.15);
    perView.push({
      role: refPanel.role,
      silhouetteIoU: iou,
      overlay: outlineDifference(
        normalizeMaskToGrid(refPanel.mask,refPanel.rgba.width,refPanel.rgba.height),
        normalizeMaskToGrid(renMask,renImg.width,renImg.height),
      ),
      profileAccuracy: profAcc,
      maskedSsim: px.ssimPct,
      meanColorDeltaE: px.meanDeltaE,
      colorAccuracy: px.colorPct,
      compositePct: composite,
    });
    if (iou < targetPct) {
      diagnostics.push({
        area: 'silhouette',
        severity: iou < 90 ? 'blocker' : 'warning',
        currentPct: iou,
        targetPct,
        message: `${refPanel.role} silhouette IoU is ${iou.toFixed(1)}% (below ${targetPct}%).`,
        remediation: `Run multi-view silhouette carving (art_geometry / fit-body + fit-armour / hair crown volume) against the ${refPanel.role} panel.`,
      });
    }
    if (px.ssimPct < targetPct) {
      diagnostics.push({
        area: 'wardrobe',
        severity: px.ssimPct < 88 ? 'blocker' : 'warning',
        currentPct: px.ssimPct,
        targetPct,
        message: `${refPanel.role} structural appearance SSIM is ${px.ssimPct.toFixed(1)}% (mean ΔE ${px.meanDeltaE}).`,
        remediation: `Project de-lit multi-view artwork textures (paint_from_views + tight face UV atlas) onto fitted garments and head.`,
      });
    }
  }

  // 2. Palette & parametric coverage check (always available even before 3D viewport render verification)
  const palette = scoreDocumentPaletteAgainstSheet(input.doc, m);
  if (palette.pct < targetPct) {
    diagnostics.push({
      area: 'color',
      severity: palette.worstDeltaE > 10 ? 'blocker' : 'warning',
      currentPct: palette.pct,
      targetPct,
      message: `Palette accuracy is ${palette.pct.toFixed(1)}% (worst zone "${palette.worstZone}" ΔE ${palette.worstDeltaE}).`,
      remediation: `Lock ${palette.worstZone} color directly from the reference sheet's de-lit Lab median.`,
    });
  }

  // 3. Face identity & head texture fidelity
  const hasHeadTex = Boolean(input.hasProjectedHeadTexture || input.doc.face.faceLook || input.doc.face.likeness?.v?.length);
  const faceIdentityPct = input.arcFaceCosine != null
    ? calibrateArcFaceToPct(input.arcFaceCosine)
    : null;

  if (faceIdentityPct != null && faceIdentityPct < targetPct) {
    diagnostics.push({
      area: 'face_identity',
      severity: faceIdentityPct < 85 ? 'blocker' : 'warning',
      currentPct: faceIdentityPct,
      targetPct,
      message: `Face identity recall is ${faceIdentityPct.toFixed(1)}% (ArcFace cosine ${input.arcFaceCosine!.toFixed(3)}; target ≥0.65).`,
      remediation: 'Use dedicated tight face UV rect (no empty black atlas waste), seat eyeballs symmetrically to eyelid margins with WebGPU lid AO, and build 3D crown hair volume matching the head sheet.',
    });
  } else if (!hasHeadTex) {
    diagnostics.push({
      area: 'face_identity',
      severity: 'blocker',
      currentPct: 40,
      targetPct,
      message: 'No fitted 3D facial likeness or projected head-sheet texture applied yet.',
      remediation: 'Supply a front portrait / 3×2 head sheet (or turntable video) and run landmark+depth head fitting + UV texture projection.',
    });
  }

  // 4. Video expression tracking
  const videoExpressionPct = input.videoExpressionExplained != null
    ? round1(clamp(input.videoExpressionExplained * 100, 0, 100))
    : null;
  if (videoExpressionPct != null && videoExpressionPct < targetPct) {
    diagnostics.push({
      area: 'video_expression',
      severity: videoExpressionPct < 90 ? 'blocker' : 'warning',
      currentPct: videoExpressionPct,
      targetPct,
      message: `Video expression rig match is ${videoExpressionPct.toFixed(1)}% (below ${targetPct}%).`,
      remediation: 'Run per-character corrective learning (learnCorrectives.ts / expression sheet bottom row) to close remaining brow/lip/lid residuals.',
    });
  }

  // 5. Wardrobe & multi-view coverage checks (prevent false 98% claims without real multi-view verification!)
  const hasGarmentTex = Boolean(input.hasProjectedGarmentTexture || input.doc.wardrobe.garments.some((g) => !!g.delitTextureRef));
  if (!hasGarmentTex && perView.length === 0) {
    diagnostics.push({
      area: 'wardrobe',
      severity: 'blocker',
      currentPct: m.garmentReading.hasOuterLayer ? 68 : 62,
      targetPct,
      message: 'Wardrobe uses parametric base patterns with solid colors — unprojected details (lapels, piping, pins, fabric prints, shoes) are not yet projected from the sheet.',
      remediation: 'Run multi-view artwork projection (/tela3d/paint-views + /tela3d/reshape-views) or SewFormer pattern refinement from the turnaround + flat-lay.',
    });
  }

  const hasMultiView = m.viewsUsed.length >= 2;
  if (!hasMultiView) {
    diagnostics.push({
      area: 'verification',
      severity: 'warning',
      currentPct: 55,
      targetPct,
      message: 'Only a single view was supplied — side depth, back hair length, and rear garment silhouette are unverified.',
      remediation: 'Attach a 2×2 or 1×4 turnaround sheet, 3×2 head sheet, or turntable video so Front/3/4/Profile/Back are all measured.',
    });
  }

  // Compute aggregate scores
  let silhouettePct: number;
  let proportionPct: number;
  let colorPct: number;
  let appearanceSsimPct: number | null = null;

  if (perView.length > 0) {
    silhouettePct = round1(perView.reduce((s, v) => s + v.silhouetteIoU, 0) / perView.length);
    proportionPct = round1(perView.reduce((s, v) => s + v.profileAccuracy, 0) / perView.length);
    const ssims = perView.map((v) => v.maskedSsim).filter((x): x is number => x != null);
    appearanceSsimPct = ssims.length ? round1(ssims.reduce((s, x) => s + x, 0) / ssims.length) : null;
    const vColors = perView.map((v) => v.colorAccuracy).filter((x): x is number => x != null);
    const renderedColorPct = vColors.length ? vColors.reduce((s, x) => s + x, 0) / vColors.length : palette.pct;
    colorPct = round1(renderedColorPct * 0.75 + palette.pct * 0.25);
  } else {
    // Parametric-only estimate before 3D viewport render comparison — strictly capped so unverified rigs never report 98%!
    const viewCoverageCap = hasMultiView ? 76 : 58;
    const textureBonus = (hasHeadTex ? 6 : 0) + (hasGarmentTex ? 8 : 0);
    silhouettePct = round1(Math.min(viewCoverageCap + textureBonus * 0.5, 84));
    proportionPct = round1(hasMultiView ? 82 : 66);
    colorPct = palette.pct;
    diagnostics.push({
      area: 'verification',
      severity: 'blocker',
      currentPct: 0,
      targetPct,
      message: 'No rendered rig views have been compared pixel-for-pixel against the character sheet yet.',
      remediation: 'Capture matching Front/3/4/Profile/Back renders of the rigged character and pass them into evaluateCharacterAccuracy() to verify ≥98% match.',
    });
  }

  // Weighted overall accuracy
  const components: Array<[number, number]> = [
    [silhouettePct, 0.30],
    [proportionPct, 0.20],
    [colorPct, 0.15],
  ];
  if (appearanceSsimPct != null) components.push([appearanceSsimPct, 0.20]);
  if (faceIdentityPct != null) components.push([faceIdentityPct, 0.15]);
  if (videoExpressionPct != null) components.push([videoExpressionPct, 0.10]);

  const wTotal = components.reduce((s, [, w]) => s + w, 0);
  let overallPct = round1(components.reduce((s, [v, w]) => s + v * w, 0) / Math.max(1e-5, wTotal));

  // Hard honesty cap: cannot report >= 98% without rendered view verification + no blockers
  const hasBlockers = diagnostics.some((d) => d.severity === 'blocker');
  if (perView.length === 0) overallPct = Math.min(overallPct, 82.0);
  if (hasBlockers && overallPct >= targetPct) overallPct = round1(targetPct - 0.5);

  const passesGate =
    !hasBlockers
    && perView.length > 0
    && overallPct >= targetPct
    && silhouettePct >= targetPct - 1.0
    && proportionPct >= targetPct - 1.0
    && colorPct >= targetPct - 1.5
    && (appearanceSsimPct == null || appearanceSsimPct >= targetPct - 1.5)
    && (faceIdentityPct == null || faceIdentityPct >= targetPct - 2.0)
    && (videoExpressionPct == null || videoExpressionPct >= targetPct - 2.0);

  return {
    targetPct,
    overallPct,
    passesGate,
    silhouettePct,
    proportionPct,
    colorPct,
    appearanceSsimPct,
    faceIdentityPct,
    videoExpressionPct,
    viewsVerified: verifiedRoles,
    perView,
    diagnostics,
    measuredAt: Date.now(),
  };
}

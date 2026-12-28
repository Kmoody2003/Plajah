/**
 * facialMicroDetail.ts — MetaHuman Close-Up Facial Micro-Detail & Expression Neutralizer.
 *
 * Bridges live ARKit 52 facial performances (`MetaHumanActingDirector` + `FaceDriver`) directly
 * into dynamic skin surface micro-detail without touching Claude's `skinMaterial.ts`:
 *   1. 6-zone Dynamic Expression Wrinkle Solver (`browRaise`, `frown`, `crowLeft`, `crowRight`,
 *      `foldLeft`, `foldRight`) calibrated to real facial biomechanics, biological age baseline,
 *      and `CharacterQualityBudget.wrinkleDetailWeight` (full crisp folds in Cutscene Ultra,
 *      smooth scale-down in In-Game High-FPS, zero on distant crowds).
 *   2. Cutscene Dermal Micro-Sheen Coupling (subtle clearcoat oil/moisture boost on lips/T-zone).
 *   3. Projected Face Expression Neutralizer (`neutralizeProjectedMouthSmile`) — cleans baked
 *      high-contrast teeth/grin highlights inside the mouth UV box during portrait projection so
 *      live 3D expressions (Awe, Sadness, Fierce, Speech) never fight a static painted smile.
 */

import type * as THREE from 'three';

export interface FacialMicroDetailOptions {
  /** Character biological age in years (16..90, default 28). Adds subtle authentic resting creases. */
  age?: number;
  /** `CharacterQualityBudget.wrinkleDetailWeight` (0..1; 1.0 in Cutscene Ultra, 0 on distant crowds). */
  qualityWeight?: number;
  /** Extra wrinkle boost multiplier (default 1.0). */
  intensity?: number;
  /** Cutscene optical clearcoat weight (`0..1`) for moist lips/lids specular polish. */
  cutsceneOpticsWeight?: number;
  /** Live emotional arousal / sweat factor (`0..1`). */
  moisture?: number;
}

export interface MouthNeutralizeResult {
  modifiedPixels: number;
  detectedTeethPixels: number;
  appliedStrength: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Compute the 6 anatomical expression wrinkle channel weights matching `playkit/avatar/skinMaterial.ts`
 * `WRINKLES = ['browRaise', 'frown', 'crowLeft', 'crowRight', 'foldLeft', 'foldRight']`.
 */
export function computeDynamicWrinkleWeights(
  arkit: Readonly<Record<string, number>>,
  opts: FacialMicroDetailOptions = {},
): [number, number, number, number, number, number] {
  const q = clamp01(opts.qualityWeight ?? 1.0);
  if (q <= 0.005) return [0, 0, 0, 0, 0, 0];

  const amp = Math.max(0, Math.min(2.0, opts.intensity ?? 1.0)) * q;
  const age = Math.max(16, Math.min(90, opts.age ?? 28));
  // Subtle natural static lines emerge past age 34 and deepen gracefully into senior years
  const ageNorm = clamp01((age - 34) / 48);
  const ageForehead = ageNorm * 0.28;
  const ageGlabella = ageNorm * 0.20;
  const ageCrow = ageNorm * 0.34;
  const ageFold = ageNorm * 0.38;

  const browInnerUp = arkit.browInnerUp ?? 0;
  const browOuterL = arkit.browOuterUpLeft ?? 0;
  const browOuterR = arkit.browOuterUpRight ?? 0;
  const browDownL = arkit.browDownLeft ?? 0;
  const browDownR = arkit.browDownRight ?? 0;
  const eyeSquintL = arkit.eyeSquintLeft ?? 0;
  const eyeSquintR = arkit.eyeSquintRight ?? 0;
  const cheekSquintL = arkit.cheekSquintLeft ?? 0;
  const cheekSquintR = arkit.cheekSquintRight ?? 0;
  const smileL = arkit.mouthSmileLeft ?? 0;
  const smileR = arkit.mouthSmileRight ?? 0;
  const sneerL = arkit.noseSneerLeft ?? 0;
  const sneerR = arkit.noseSneerRight ?? 0;
  const upperUpL = arkit.mouthUpperUpLeft ?? 0;
  const upperUpR = arkit.mouthUpperUpRight ?? 0;
  const frownL = arkit.mouthFrownLeft ?? 0;
  const frownR = arkit.mouthFrownRight ?? 0;

  // 0: Forehead horizontal frontalis lines
  const browRaise = clamp01((browInnerUp * 0.65 + (browOuterL + browOuterR) * 0.32 + ageForehead) * amp);
  // 1: Glabella vertical corrugator "11" folds between brows
  const frown = clamp01(((browDownL + browDownR) * 0.56 + (sneerL + sneerR) * 0.22 + ageGlabella) * amp);
  // 2 & 3: Periorbital orbicularis crow's-feet (left & right independent for asymmetric smirks/winks!)
  const crowLeft = clamp01((eyeSquintL * 0.62 + cheekSquintL * 0.55 + smileL * 0.24 + ageCrow) * amp);
  const crowRight = clamp01((eyeSquintR * 0.62 + cheekSquintR * 0.55 + smileR * 0.24 + ageCrow) * amp);
  // 4 & 5: Nasolabial folds (nose wing to mouth corner)
  const foldLeft = clamp01((smileL * 0.58 + cheekSquintL * 0.38 + sneerL * 0.50 + upperUpL * 0.28 + frownL * 0.16 + ageFold) * amp);
  const foldRight = clamp01((smileR * 0.58 + cheekSquintR * 0.38 + sneerR * 0.50 + upperUpR * 0.28 + frownR * 0.16 + ageFold) * amp);

  return [browRaise, frown, crowLeft, crowRight, foldLeft, foldRight];
}

/**
 * Push dynamic expression wrinkles & Cutscene dermal micro-sheen directly into the live skin material.
 * Preserves existing `FaceDriver` wrinkle values via smooth blending when `qualityWeight > 0`.
 */
export function applyFacialMicroDetail(
  skinMat: THREE.Material | null | undefined,
  arkit: Readonly<Record<string, number>>,
  opts: FacialMicroDetailOptions = {},
): [number, number, number, number, number, number] {
  const weights = computeDynamicWrinkleWeights(arkit, opts);
  if (!skinMat?.userData) return weights;

  const wrUniform = skinMat.userData.wrinkle as { value: number[] } | undefined;
  if (wrUniform && Array.isArray(wrUniform.value) && wrUniform.value.length >= 6) {
    const q = clamp01(opts.qualityWeight ?? 1.0);
    for (let i = 0; i < 6; i++) {
      // Scale baseline FaceDriver wrinkles by quality tier too so distant crowds drop to 0 cleanly
      const base = (wrUniform.value[i] ?? 0) * q;
      wrUniform.value[i] = Math.max(base, weights[i]);
    }
  }

  // Subtle physical dermal lipid/moisture polish on MeshPhysicalMaterial in Cutscene Ultra
  const phys = skinMat as THREE.MeshPhysicalMaterial;
  if (typeof phys.clearcoat === 'number') {
    const opt = clamp01(opts.cutsceneOpticsWeight ?? 0);
    const moist = clamp01(opts.moisture ?? 0);
    phys.clearcoat = 0.04 + opt * 0.11 + moist * 0.22;
    phys.clearcoatRoughness = Math.max(0.18, 0.52 - opt * 0.16 - moist * 0.24);
  }
  return weights;
}

/**
 * Detect and neutralize baked open-smile teeth / high-contrast mouth-line artifacts inside a projected
 * portrait face texture so the 3D jaw & inner-teeth meshes drive every expression cleanly (Awe,
 * Sadness, Fierce, Speech) without fighting a static painted smile on the lip skin.
 *
 * Operates in-place on an RGBA `Uint8ClampedArray` (works identically in browser Canvas2D and Node tests).
 */
export function neutralizeProjectedMouthSmile(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mouthBoxPx: { x0: number; y0: number; x1: number; y1: number },
  skinRefRgb: readonly [number, number, number],
  strength = 0.82,
): MouthNeutralizeResult {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(mouthBoxPx.x0)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(mouthBoxPx.y0)));
  const x1 = Math.max(x0, Math.min(width - 1, Math.ceil(mouthBoxPx.x1)));
  const y1 = Math.max(y0, Math.min(height - 1, Math.ceil(mouthBoxPx.y1)));
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const rx = Math.max(2, (x1 - x0) * 0.5);
  const ry = Math.max(2, (y1 - y0) * 0.5);

  const skinLum = 0.299 * skinRefRgb[0] + 0.587 * skinRefRgb[1] + 0.114 * skinRefRgb[2];

  // Pass 1: Measure surrounding healthy lip vermilion color from the upper & lower lip rim
  let lipR = 0, lipG = 0, lipB = 0, lipCnt = 0;
  let brightTeethCnt = 0;
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / ry;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const d2 = dx * dx + dy * dy;
      if (d2 > 1.0) continue;
      const o = (y * width + x) * 4;
      if (rgba[o + 3] < 40) continue;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1, Math.max(r, g, b));

      // Detect baked bright low-saturation white teeth pixels in the inner mouth slit
      if (d2 < 0.62 && lum > Math.max(158, skinLum * 1.12) && sat < 0.22) {
        brightTeethCnt++;
      } else if (d2 >= 0.30 && d2 <= 0.92 && r > b * 1.06 && lum > skinLum * 0.38 && lum < skinLum * 1.05) {
        lipR += r; lipG += g; lipB += b; lipCnt++;
      }
    }
  }

  // Only engage smile neutralization if baked white teeth pixels are actually detected!
  // (Closed-mouth neutral portraits stay 100% untouched!)
  const boxArea = Math.max(1, (x1 - x0 + 1) * (y1 - y0 + 1));
  if (brightTeethCnt < Math.max(6, Math.round(boxArea * 0.008))) {
    return { modifiedPixels: 0, detectedTeethPixels: brightTeethCnt, appliedStrength: 0 };
  }

  // Natural closed-lip tone fallback derived from sampled vermilion (or warm muted skin tone)
  const targetLipR = lipCnt >= 12 ? lipR / lipCnt : Math.min(255, skinRefRgb[0] * 0.88 + 14);
  const targetLipG = lipCnt >= 12 ? lipG / lipCnt : skinRefRgb[1] * 0.72;
  const targetLipB = lipCnt >= 12 ? lipB / lipCnt : skinRefRgb[2] * 0.74;
  // Slightly shaded natural closed-lip midline
  const slitR = targetLipR * 0.72;
  const slitG = targetLipG * 0.66;
  const slitB = targetLipB * 0.68;

  const kStr = clamp01(strength);
  let modified = 0;

  // Pass 2: Smoothly replace baked white teeth & harsh dark cavity pixels inside the inner slit
  // with feathered natural closed-lip vermilion so 3D jawOpen reveals real 3D teeth instead!
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / ry;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rx;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.88) continue;
      const o = (y * width + x) * 4;
      if (rgba[o + 3] < 40) continue;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1, Math.max(r, g, b));

      const isToothLike = lum > Math.max(148, skinLum * 1.06) && sat < 0.26;
      const isDarkCavity = d2 < 0.48 && lum < skinLum * 0.34;
      if (!isToothLike && !isDarkCavity) continue;

      const edgeFade = 1 - Math.max(0, Math.min(1, (d2 - 0.35) / 0.53));
      const midline = Math.exp(-dy * dy * 14.0);
      const tr = targetLipR + (slitR - targetLipR) * midline;
      const tg = targetLipG + (slitG - targetLipG) * midline;
      const tb = targetLipB + (slitB - targetLipB) * midline;
      const w = edgeFade * kStr * (isToothLike ? 0.96 : 0.75);

      rgba[o] = Math.round(r + (tr - r) * w);
      rgba[o + 1] = Math.round(g + (tg - g) * w);
      rgba[o + 2] = Math.round(b + (tb - b) * w);
      modified++;
    }
  }

  return { modifiedPixels: modified, detectedTeethPixels: brightTeethCnt, appliedStrength: kStr };
}

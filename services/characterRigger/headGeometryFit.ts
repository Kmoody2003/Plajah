/**
 * headGeometryFit.ts — Live Multi-View 3D Head Geometry Resculpter (Pure TypeScript, Browser & Node).
 *
 * Replaces 2D front-only X/Y Gaussian warping with genuine 3D structural head-cage resculpting using
 * the Plajah Laplacian head fitter (`playkit/head/headFit.ts`) and 468-landmark vertex bindings
 * (`playkit/head/landmarkBinding.json`):
 *
 *   1. Fuses 478 MediaPipe landmarks across `headFront` + `headThreeQuarter` via two-pass weak-perspective
 *      multi-view triangulation to recover true 3D cheekbone, nose-bridge, brow, lip, and chin depth (Z).
 *   2. Extracts bare-skin vs hair silhouette outlines (`OutlineFrame[]`) from `headFront`, `headThreeQuarter`,
 *      and the 90° `headProfile` panel (automatically detecting left/right profile facing, nose tip, brow,
 *      and chin/throat undercut) to carve the 3D forehead, nose, lips, cheekbones, jawline, and chin.
 *   3. Solves curvature-preserving Laplacian cage deformation (`fitCageWithOutlines`) with pinned neck cut,
 *      gentle bilateral depth stabilization (propagating single-sided 3/4 & profile sculpting cleanly to both
 *      cheeks), and fitted 3D eyeball seating (`eye: { L, R }`) so all 52 ARKit expressions keep working.
 */

import { buildHeadLevels, upsample, type HeadCage, type HeadLevel } from '../../playkit/head/headMesh';
import {
  fitCageRobust,
  fitCageWithOutlines,
  similarity,
  type HeadFitResult,
  type LandmarkBinding,
  type OutlineFrame,
} from '../../playkit/head/headFit';
import defaultBinding from '../../playkit/head/landmarkBinding.json';
import type { RgbaBuffer } from './pipelineClient';
import { deltaE76, isSkinPixel, rgbToLab } from './sheetAnalyzer';

export interface MediaPipePoint {
  x: number;
  y: number;
  z?: number;
}

export interface HeadLandmarkView {
  /** Normalized MediaPipe FaceLandmarker points (0..1 in image width/height; z normalized by width). */
  lm: MediaPipePoint[];
  width: number;
  height: number;
  /** Optional RGBA & foreground mask for bare-skin silhouette outline carving. */
  rgba?: RgbaBuffer;
  mask?: Uint8Array;
}

export interface HeadProfileView {
  rgba: RgbaBuffer;
  mask: Uint8Array;
  /** Optional MediaPipe landmarks if detected on a near-profile view. */
  lm?: MediaPipePoint[];
}

export interface EyeSocketReference {
  L: [number, number, number];
  R: [number, number, number];
  radius: number;
}

export interface MultiViewHeadFitOptions {
  /** Laplacian curvature stiffness (lower = hugs reference sheet tightly, higher = preserves base cage). Default 11. */
  stiffness?: number;
  /** Back-of-skull / neck hold weight. Default 0.28. */
  hold?: number;
  /** Outline carving iterations. Default 4. */
  rounds?: number;
  /** Maximum Conjugate Gradient iterations per axis solve. Default 380. */
  iterations?: number;
  /** Per-row silhouette constraint weight. Default 0.40. */
  outlineWeight?: number;
  /** Bilateral symmetry stabilization (0..1) so single-side 3/4 + profile carving transfers cleanly to both cheeks. Default 0.58. */
  symmetryBlend?: number;
  /** Optional body-space eyeball centres & radius so fitted iris/lid offsets (`eye: { L, R }`) are returned. */
  eyeRef?: EyeSocketReference;
  /** Optional measured skin RGB [0..255] & hair RGB [0..255] for precise skin-vs-hair profile edge detection. */
  skinRgb?: [number, number, number];
  hairRgb?: [number, number, number];
  /** Override landmark binding (defaults to playkit/head/landmarkBinding.json). */
  binding?: LandmarkBinding;
  /** Optional prebuilt head levels [L0, L1, L2] for `cage`. */
  levels?: HeadLevel[];
  /** Optional per-landmark 3D closed-loop residual corrections (metres, length 478*3) measured from actual 3D renders vs reference sheet! */
  residualOffsetsM?: Float32Array;
}

export interface FittedLikenessPayload {
  v: number[];
  d: string;
  eye?: { L: [number, number, number]; R: [number, number, number] };
}

export interface MultiViewHeadFitReport {
  likeness: FittedLikenessPayload;
  cageDelta: Float32Array;
  beforeMm: number;
  afterMm: number;
  outlineMm: number[];
  cageMoveMeanMm: number;
  cageMoveMaxMm: number;
  viewsUsed: string[];
  triangulated3Q: boolean;
  profileFacing: -1 | 0 | 1;
  usedLandmarks: number;
  droppedLandmarks: number;
  /** Measured closed-loop 3D render-vs-reference landmark accuracy (0..100%) when render feedback runs. */
  closedLoopGeometryPct?: number;
  closedLoopRmsMm?: number;
}

// Structural landmark groups for weighted anatomical fidelity
// Separate upper forehead (where MediaPipe monocular Z slopes back too steeply) from cheekbones, jaw, and chin!
const UPPER_FOREHEAD_IDS = new Set([
  10, 338, 297, 332, 284, 251, 109, 67, 103, 54, 21, 151, 337, 299, 333, 298, 301, 108, 69, 104, 68, 71,
]);
const JAW_CHEEK_OVAL_IDS = new Set([
  389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162,
]);
const EYE_AND_LID_IDS = new Set([
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
  362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398,
]);
const BROW_IDS = new Set([
  70, 63, 105, 66, 107, 55, 65, 52, 53, 46,
  300, 293, 334, 296, 336, 285, 295, 282, 283, 276,
]);
const NOSE_IDS = new Set([
  168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 327, 129, 358, 49, 279, 64, 294, 48, 278,
  115, 344, 220, 440, 45, 275, 131, 360,
]);
const LIP_IDS = new Set([
  61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291,
  146, 91, 181, 84, 17, 314, 405, 321, 375,
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 95, 88, 178, 87, 14, 317, 402, 318, 324,
]);
const CHEEK_AND_JAW_INNER_IDS = new Set([
  116, 117, 118, 123, 147, 187, 207, 213, 192, 214, 210, 211, 32, 208, 199,
  345, 346, 347, 352, 376, 411, 427, 433, 416, 434, 430, 431, 262, 428,
]);

const R_EYE_RING = [33, 133, 159, 145, 160, 144, 158, 153];
const L_EYE_RING = [362, 263, 386, 374, 385, 380, 387, 373];
const R_EYE_CENTRAL_LID = [159, 158, 145, 153];
const L_EYE_CENTRAL_LID = [386, 385, 374, 380];

const UNIT = 0.00025; // 0.25 mm likeness quantization step (±3.175 cm range)

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Encode cage vertex deltas into the compact base64 Likeness format (bodyVertex ids + int8 × 0.25 mm). */
export function encodeCageLikeness(
  cage: HeadCage,
  cageDelta: Float32Array,
  eye?: { L: [number, number, number]; R: [number, number, number] },
): FittedLikenessPayload {
  const v: number[] = [];
  const bytes: number[] = [];
  for (let i = 0; i < cage.bodyVertex.length; i++) {
    const qx = Math.max(-127, Math.min(127, Math.round(cageDelta[i * 3] / UNIT)));
    const qy = Math.max(-127, Math.min(127, Math.round(cageDelta[i * 3 + 1] / UNIT)));
    const qz = Math.max(-127, Math.min(127, Math.round(cageDelta[i * 3 + 2] / UNIT)));
    if (qx === 0 && qy === 0 && qz === 0) continue;
    v.push(cage.bodyVertex[i]);
    bytes.push((qx + 256) % 256, (qy + 256) % 256, (qz + 256) % 256);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const d = typeof btoa === 'function'
    ? btoa(bin)
    : Buffer.from(bytes).toString('base64');
  return eye ? { v, d, eye } : { v, d };
}

/** Build per-landmark anatomical confidence weights for the 478 MediaPipe landmarks. */
export function buildLandmarkWeights(count = 478): Float32Array {
  const w = new Float32Array(count).fill(0.95);
  for (let k = 0; k < count; k++) {
    if (k >= 468) { w[k] = 0; continue; } // iris points handled separately via eye seating
    if (UPPER_FOREHEAD_IDS.has(k)) w[k] = 0.85;
    else if (JAW_CHEEK_OVAL_IDS.has(k)) w[k] = 2.65;
    else if (NOSE_IDS.has(k)) w[k] = 2.55;
    else if (EYE_AND_LID_IDS.has(k)) w[k] = 2.40;
    else if (LIP_IDS.has(k)) w[k] = 2.25;
    else if (BROW_IDS.has(k)) w[k] = 1.85;
    else if (CHEEK_AND_JAW_INNER_IDS.has(k)) w[k] = 1.65;
  }
  return w;
}

/**
 * Measure exact closed-loop 3D geometric residual corrections (metres) directly between MediaPipe landmarks
 * detected on the ACTUAL rendered 3D head (`frontRenderLm`, optional `qRenderLm`) and the reference artwork
 * (`frontRefLm`, optional `qRefLm`).
 *
 * Aligns both landmark sets by outer-eye span & roll so global camera framing cancels out, then converts every
 * remaining jawline, chin, cheekbone, nose, brow, eye-shape, and lip pixel mismatch into exact 3D corrective
 * deltas (`offsetsM`) plus a calibrated `geometryPct` (100% = zero mm residual; 98% ≈ 0.9 mm weighted RMS).
 */
export function computeRenderResidualCorrections(
  frontRenderLm: Array<{ x: number; y: number }>,
  frontRefLm: Array<{ x: number; y: number }>,
  eyeSpanM: number,
  opts: {
    qRenderLm?: Array<{ x: number; y: number }> | null;
    qRefLm?: Array<{ x: number; y: number }> | null;
    qYawRad?: number;
    gain?: number;
    prevOffsetsM?: Float32Array | null;
  } = {},
): { offsetsM: Float32Array; rmsMm: number; geometryPct: number } {
  const n = Math.min(468, frontRenderLm.length, frontRefLm.length);
  const offsetsM = opts.prevOffsetsM ? Float32Array.from(opts.prevOffsetsM) : new Float32Array(478 * 3);
  if (n < 300) return { offsetsM, rmsMm: 99, geometryPct: 0 };

  const gain = opts.gain ?? 0.78;
  const weights = buildLandmarkWeights(478);

  // Align render landmarks onto reference landmarks via outer-eye similarity (cancels camera framing & roll)
  const align2D = (ren: Array<{ x: number; y: number }>, ref: Array<{ x: number; y: number }>) => {
    const rA = ren[33], rB = ren[263], pA = ref[33], pB = ref[263];
    const rCx = (rA.x + rB.x) * 0.5, rCy = (rA.y + rB.y) * 0.5;
    const pCx = (pA.x + pB.x) * 0.5, pCy = (pA.y + pB.y) * 0.5;
    const rD = Math.hypot(rB.x - rA.x, rB.y - rA.y) || 1;
    const pD = Math.hypot(pB.x - pA.x, pB.y - pA.y) || 1;
    const ang = Math.atan2(rB.y - rA.y, rB.x - rA.x) - Math.atan2(pB.y - pA.y, pB.x - pA.x);
    const sc = rD / pD;
    const cs = Math.cos(ang) * sc, sn = Math.sin(ang) * sc;
    return {
      mPerPx: Math.max(0.04, eyeSpanM) / rD,
      refInRen: (k: number): [number, number] => {
        const dx = ref[k].x - pCx, dy = ref[k].y - pCy;
        return [rCx + dx * cs - dy * sn, rCy + dx * sn + dy * cs];
      },
    };
  };

  const frontA = align2D(frontRenderLm, frontRefLm);
  const hasQ = !!(opts.qRenderLm && opts.qRefLm && opts.qRenderLm.length >= 468 && opts.qRefLm.length >= 468 && Math.abs(Math.sin(opts.qYawRad ?? 0)) >= 0.25);
  const qA = hasQ ? align2D(opts.qRenderLm!, opts.qRefLm!) : null;
  const qSin = hasQ ? Math.sin(opts.qYawRad!) : 0;
  const qCos = hasQ ? Math.cos(opts.qYawRad!) : 1;

  let errSqSum = 0, wSum = 0;
  for (let k = 0; k < n; k++) {
    const wk = weights[k];
    if (wk <= 0.05) continue;
    const [tx, ty] = frontA.refInRen(k);
    const dxM = (tx - frontRenderLm[k].x) * frontA.mPerPx;
    const dyM = -(ty - frontRenderLm[k].y) * frontA.mPerPx;
    errSqSum += wk * (dxM * dxM + dyM * dyM);
    wSum += wk;

    // Accumulate damped 3D residual corrections (clamped so outliers can never fold triangles!)
    const stepX = clamp(dxM * gain, -0.0085, 0.0085);
    const stepY = clamp(dyM * gain, -0.0085, 0.0085);
    offsetsM[k * 3] = clamp(offsetsM[k * 3] + stepX, -0.016, 0.016);
    offsetsM[k * 3 + 1] = clamp(offsetsM[k * 3 + 1] + stepY, -0.016, 0.016);

    if (qA && hasQ) {
      const [qtx] = qA.refInRen(k);
      const qDxM = (qtx - opts.qRenderLm![k].x) * qA.mPerPx;
      // 3/4 horizontal screen shift u ≈ cos(yaw)*ΔX + sin(yaw)*ΔZ  =>  ΔZ ≈ (qDxM - cos(yaw)*dxM) / sin(yaw)
      const dzRaw = (qDxM - qCos * dxM) / qSin;
      const zLim = UPPER_FOREHEAD_IDS.has(k) ? 0.003 : 0.0065;
      const stepZ = clamp(dzRaw * gain * 0.65, -zLim, zLim);
      offsetsM[k * 3 + 2] = clamp(offsetsM[k * 3 + 2] + stepZ, -0.012, 0.012);
    }
  }

  const rmsMm = wSum > 0 ? Math.sqrt(errSqSum / wSum) * 1000 : 99;
  // Calibrated anatomical fidelity score: 0 mm -> 100%, 1.0 mm -> 98.1%, 2.0 mm -> 95.8%, 5.0 mm -> 87.5%
  const geometryPct = +clamp(100 - rmsMm * 1.9 - Math.max(0, rmsMm - 1.2) * 0.65, 0, 100).toFixed(2);
  return { offsetsM, rmsMm: +rmsMm.toFixed(2), geometryPct };
}

/** Solve small N×N linear system A·x = b via Gaussian elimination with partial pivoting. */
function solveLinear(AIn: number[][], bIn: number[]): number[] | null {
  const n = bIn.length;
  const A = AIn.map((r) => [...r]);
  const b = [...bIn];
  for (let col = 0; col < n; col++) {
    let piv = col;
    let best = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(A[r][col]);
      if (v > best) { best = v; piv = r; }
    }
    if (best < 1e-12) return null;
    if (piv !== col) {
      [A[col], A[piv]] = [A[piv], A[col]];
      [b[col], b[piv]] = [b[piv], b[col]];
    }
    const diag = A[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / diag;
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < n; c++) s -= A[r][c] * x[c];
    x[r] = s / A[r][r];
  }
  return x;
}

export interface WeakPerspectiveCamera {
  M: [number[], number[]]; // 2x3: u = M[0]·X + t[0], v = M[1]·X + t[1]
  t: [number, number];
  scalePxPerM: number;
  yawRad: number;
}

/** Fit weak-perspective 3D→2D camera projection `[M, t]` mapping head-space metres `pts3D` onto image pixels `pts2D`. */
export function solveWeakPerspective(
  pts3D: ArrayLike<number>,
  pts2D: Array<{ x: number; y: number }>,
  indices: number[],
  weights: ArrayLike<number>,
): WeakPerspectiveCamera | null {
  const ATA = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const ATu = [0, 0, 0, 0];
  const ATv = [0, 0, 0, 0];
  for (const k of indices) {
    const wk = weights[k] ?? 1;
    if (wk <= 0.05 || !pts2D[k]) continue;
    const x = pts3D[k * 3], y = pts3D[k * 3 + 1], z = pts3D[k * 3 + 2];
    const row = [x, y, z, 1];
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 4; b++) ATA[a][b] += wk * row[a] * row[b];
      ATu[a] += wk * row[a] * pts2D[k].x;
      ATv[a] += wk * row[a] * pts2D[k].y;
    }
  }
  // Tiny ridge stabilizes degenerate flat landmark sets
  for (let a = 0; a < 4; a++) ATA[a][a] += 1e-8;
  const su = solveLinear(ATA, ATu);
  const sv = solveLinear(ATA, ATv);
  if (!su || !sv) return null;
  const m0 = [su[0], su[1], su[2]];
  const m1 = [sv[0], sv[1], sv[2]];
  const s0 = Math.hypot(m0[0], m0[1], m0[2]);
  const s1 = Math.hypot(m1[0], m1[1], m1[2]);
  if (s0 < 10 || s1 < 10) return null;
  const yawRad = Math.atan2(m0[2], m0[0]);
  return { M: [m0, m1], t: [su[3], sv[3]], scalePxPerM: (s0 + s1) * 0.5, yawRad };
}

/**
 * Triangulate true 3D head-space landmarks from `headFront` + optional `headThreeQuarter` views.
 * Returns head-space 3D coordinates (metres, aligned to `L2`) plus fitted weak-perspective cameras for both views.
 */
export function triangulateMultiViewLandmarks(
  L2: HeadLevel,
  binding: LandmarkBinding,
  front: HeadLandmarkView,
  threeQuarter: HeadLandmarkView | null | undefined,
  weights: Float32Array,
): {
  pts3D: Float32Array;
  frontCam: WeakPerspectiveCamera | null;
  threeQuarterCam: WeakPerspectiveCamera | null;
  triangulated3Q: boolean;
} {
  const nLm = Math.min(478, front.lm.length);
  const rawFront = new Float32Array(nLm * 3);
  const frontPx: Array<{ x: number; y: number }> = new Array(nLm);
  for (let k = 0; k < nLm; k++) {
    const p = front.lm[k];
    frontPx[k] = { x: p.x * front.width, y: p.y * front.height };
    rawFront[k * 3] = (p.x - 0.5) * front.width;
    rawFront[k * 3 + 1] = -(p.y - 0.5) * front.height;
    rawFront[k * 3 + 2] = -(p.z ?? 0) * front.width;
  }

  // Align front 3D landmarks into the avatar's head-space metres via weighted Procrustes similarity
  const ks: number[] = [];
  binding.vertex.forEach((v, k) => { if (v >= 0 && k < nLm && weights[k] > 0.05) ks.push(k); });
  const fromArr = new Float32Array(ks.length * 3);
  const curArr = new Float32Array(ks.length * 3);
  const wArr = new Float32Array(ks.length);
  ks.forEach((k, i) => {
    const bv = binding.vertex[k];
    for (let c = 0; c < 3; c++) {
      fromArr[i * 3 + c] = rawFront[k * 3 + c];
      curArr[i * 3 + c] = L2.position[bv * 3 + c];
    }
    wArr[i] = weights[k];
  });
  const simF = similarity(fromArr, curArr, wArr);
  const pts3D = new Float32Array(nLm * 3);
  for (let k = 0; k < nLm; k++) {
    const fx = rawFront[k * 3], fy = rawFront[k * 3 + 1], fz = rawFront[k * 3 + 2];
    for (let a = 0; a < 3; a++) {
      pts3D[k * 3 + a] = simF.s * (simF.R[a][0] * fx + simF.R[a][1] * fy + simF.R[a][2] * fz) + simF.t[a];
    }
  }
  const monocularPrior = pts3D.slice();

  let frontCam = solveWeakPerspective(pts3D, frontPx, ks, weights);
  let threeQuarterCam: WeakPerspectiveCamera | null = null;
  let triangulated3Q = false;

  if (threeQuarter && threeQuarter.lm.length >= 468 && frontCam) {
    const qPx: Array<{ x: number; y: number }> = new Array(nLm);
    for (let k = 0; k < nLm; k++) {
      const p = threeQuarter.lm[k] ?? front.lm[k];
      qPx[k] = { x: p.x * threeQuarter.width, y: p.y * threeQuarter.height };
    }
    threeQuarterCam = solveWeakPerspective(pts3D, qPx, ks, weights);
    if (threeQuarterCam) {
      // Measure angular parallax between Front and 3/4 view horizontal axes
      const a0 = frontCam.M[0], b0 = threeQuarterCam.M[0];
      const la = Math.hypot(a0[0], a0[1], a0[2]) || 1;
      const lb = Math.hypot(b0[0], b0[1], b0[2]) || 1;
      const cx = (a0[1] * b0[2] - a0[2] * b0[1]) / (la * lb);
      const cy = (a0[2] * b0[0] - a0[0] * b0[2]) / (la * lb);
      const cz = (a0[0] * b0[1] - a0[1] * b0[0]) / (la * lb);
      const sinParallax = Math.hypot(cx, cy, cz);

      if (sinParallax >= 0.22) {
        triangulated3Q = true;
        // Two-pass alternating triangulation + camera refinement recovers true 3D depth Z directly from Front + 3/4!
        const yawSign = Math.sign(threeQuarterCam.yawRad) || 1;
        for (let pass = 0; pass < 2; pass++) {
          const fM = frontCam!.M, fT = frontCam!.t;
          const qM = threeQuarterCam!.M, qT = threeQuarterCam!.t;
          const fScale2 = frontCam!.scalePxPerM * frontCam!.scalePxPerM;
          const qScale2 = threeQuarterCam!.scalePxPerM * threeQuarterCam!.scalePxPerM;

          for (let k = 0; k < nLm; k++) {
            const px = monocularPrior[k * 3];
            const py = monocularPrior[k * 3 + 1];
            const pz = monocularPrior[k * 3 + 2];
            // Near cheek & midline landmarks are unobstructed in 3/4; far-side landmarks sit near silhouette
            const isNearOrMid = (px * yawSign <= 0.028);
            const wF = 1.0 / Math.max(1, fScale2);
            const wQ = (isNearOrMid ? 0.90 : 0.45) / Math.max(1, qScale2);
            // Gentle prior keeps occluded far-side landmarks well-conditioned without flattening true 3/4 depth
            const wPrior = isNearOrMid ? 0.06 : 0.22;

            const A = [
              [wPrior, 0, 0],
              [0, wPrior, 0],
              [0, 0, wPrior],
            ];
            const rhs = [wPrior * px, wPrior * py, wPrior * pz];
            const addRow = (m: number[], targetVal: number, w: number) => {
              for (let r = 0; r < 3; r++) {
                rhs[r] += w * m[r] * targetVal;
                for (let c = 0; c < 3; c++) A[r][c] += w * m[r] * m[c];
              }
            };
            addRow(fM[0], frontPx[k].x - fT[0], wF);
            addRow(fM[1], frontPx[k].y - fT[1], wF);
            addRow(qM[0], qPx[k].x - qT[0], wQ);
            addRow(qM[1], qPx[k].y - qT[1], wQ);
            const solved = solveLinear(A, rhs);
            if (solved) {
              // Clamp extreme triangulated depth outliers to ±2.2 cm relative to monocular prior
              pts3D[k * 3] = solved[0];
              pts3D[k * 3 + 1] = solved[1];
              pts3D[k * 3 + 2] = pz + clamp(solved[2] - pz, -0.022, 0.022);
            }
          }
          frontCam = solveWeakPerspective(pts3D, frontPx, ks, weights) ?? frontCam;
          threeQuarterCam = solveWeakPerspective(pts3D, qPx, ks, weights) ?? threeQuarterCam;
        }
      }
    }
  }

  return { pts3D, frontCam, threeQuarterCam, triangulated3Q };
}

/** Classify whether a pixel on a head panel silhouette belongs to bare face/lip/neck skin (vs dark hair). */
function isFaceSurfacePixel(
  r: number,
  g: number,
  b: number,
  skinLab: [number, number, number] | null,
  hairLab: [number, number, number] | null,
): boolean {
  if (isSkinPixel(r, g, b)) {
    if (hairLab && skinLab) {
      const lab = rgbToLab(r, g, b);
      return deltaE76(lab, skinLab) <= deltaE76(lab, hairLab) + 6;
    }
    return true;
  }
  if (!skinLab) return false;
  const lab = rgbToLab(r, g, b);
  const dSkin = deltaE76(lab, skinLab);
  const dHair = hairLab ? deltaE76(lab, hairLab) : 99;
  // Captures shaded jawline, rosy lips on profile edge, and warm tanned/deep skin tones cleanly
  return dSkin < 32 && dSkin + 6 < dHair && lab[0] > 18;
}

/** Sample median cheek skin RGB inside a front landmark view if none was provided. */
function sampleSkinLabFromFront(front: HeadLandmarkView): [number, number, number] | null {
  if (!front.rgba || front.lm.length < 400) return null;
  const { width: W, height: H, data } = front.rgba;
  const cheekIds = [116, 117, 118, 123, 345, 346, 347, 352];
  let rs = 0, gs = 0, bs = 0, n = 0;
  for (const id of cheekIds) {
    const p = front.lm[id];
    if (!p) continue;
    const cx = clamp(Math.round(p.x * W), 2, W - 3);
    const cy = clamp(Math.round(p.y * H), 2, H - 3);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const o = ((cy + dy) * W + (cx + dx)) * 4;
        rs += data[o]; gs += data[o + 1]; bs += data[o + 2]; n++;
      }
    }
  }
  return n ? rgbToLab(rs / n, gs / n, bs / n) : null;
}

/**
 * Extract an `OutlineFrame` from a landmark-calibrated view (`headFront` or `headThreeQuarter`).
 * Restricts rows strictly to the head/jaw/chin vertical span (excluding shoulders/collar below the neck).
 */
export function buildViewOutlineFrame(
  frameIdx: number,
  cam: WeakPerspectiveCamera,
  rgba: RgbaBuffer,
  mask: Uint8Array,
  yMinPx: number,
  yMaxPx: number,
  skinLab: [number, number, number] | null,
  hairLab: [number, number, number] | null,
): OutlineFrame | null {
  const { width: W, height: H, data } = rgba;
  const y0 = clamp(Math.floor(yMinPx), 0, H - 1);
  const y1 = clamp(Math.ceil(yMaxPx), y0, H - 1);
  const rows: Array<[number, number, number, boolean, boolean]> = [];

  for (let y = y0; y <= y1; y += 2) {
    let lx = W, rx = -1;
    const off = y * W;
    for (let x = 0; x < W; x++) {
      if (!mask[off + x]) continue;
      if (x < lx) lx = x;
      if (x > rx) rx = x;
    }
    if (rx <= lx + 4) continue;

    // Sample a 5 px inward strip on each silhouette edge to distinguish bare skin from hair
    let skinL = 0, cntL = 0;
    for (let dx = 1; dx <= 5 && lx + dx <= rx; dx++) {
      const idx = off + lx + dx;
      if (!mask[idx]) continue;
      const o = idx * 4;
      cntL++;
      if (isFaceSurfacePixel(data[o], data[o + 1], data[o + 2], skinLab, hairLab)) skinL++;
    }
    let skinR = 0, cntR = 0;
    for (let dx = 1; dx <= 5 && rx - dx >= lx; dx++) {
      const idx = off + rx - dx;
      if (!mask[idx]) continue;
      const o = idx * 4;
      cntR++;
      if (isFaceSurfacePixel(data[o], data[o + 1], data[o + 2], skinLab, hairLab)) skinR++;
    }
    const isSkinL = cntL > 0 && skinL / cntL >= 0.5;
    const isSkinR = cntR > 0 && skinR / cntR >= 0.5;
    rows.push([y, lx, rx, isSkinL, isSkinR]);
  }
  if (rows.length < 16) return null;
  return { frame: frameIdx, theta: cam.yawRad, M: cam.M, t: cam.t, rows };
}

/**
 * Calibrate and extract a true 90° side-profile `OutlineFrame` from `headProfile` (even when MediaPipe cannot
 * detect 478 landmarks on a pure profile!). Auto-detects facing direction (+1 right / -1 left), nose tip peak,
 * brow/chin anchors, and throat undercut to align exact Z-depth carving along forehead, nose, lips, and chin.
 */
export function buildProfileOutlineFrame(
  frameIdx: number,
  profile: HeadProfileView,
  headAnchors: { noseY: number; noseZ: number; chinY: number; chinZ: number; browY: number; crownY: number },
  frontScalePxPerM: number | null,
  skinLab: [number, number, number] | null,
  hairLab: [number, number, number] | null,
): { frame: OutlineFrame | null; facing: -1 | 0 | 1 } {
  const { width: W, height: H, data } = profile.rgba;
  const mask = profile.mask;

  // Measure foreground vertical bounds
  let minY = H, maxY = -1;
  for (let y = 0; y < H; y++) {
    const off = y * W;
    for (let x = 0; x < W; x++) {
      if (mask[off + x]) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        break;
      }
    }
  }
  if (maxY <= minY + 20) return { frame: null, facing: 0 };
  const subH = maxY - minY + 1;

  // Collect per-row edges + skin classification across the upper 82% of the head panel
  interface ProfRow { y: number; lx: number; rx: number; skinL: boolean; skinR: boolean }
  const scanRows: ProfRow[] = [];
  let leftSkinCount = 0, rightSkinCount = 0;
  const detectY0 = Math.floor(minY + subH * 0.14);
  const detectY1 = Math.floor(minY + subH * 0.68);

  for (let y = minY; y <= Math.min(H - 1, Math.floor(minY + subH * 0.88)); y++) {
    const off = y * W;
    let lx = W, rx = -1;
    for (let x = 0; x < W; x++) {
      if (!mask[off + x]) continue;
      if (x < lx) lx = x;
      if (x > rx) rx = x;
    }
    if (rx <= lx + 6) continue;

    let sL = 0, cL = 0, sR = 0, cR = 0;
    for (let dx = 1; dx <= 5 && lx + dx <= rx; dx++) {
      const idx = off + lx + dx;
      if (!mask[idx]) continue;
      const o = idx * 4;
      cL++;
      if (isFaceSurfacePixel(data[o], data[o + 1], data[o + 2], skinLab, hairLab)) sL++;
    }
    for (let dx = 1; dx <= 5 && rx - dx >= lx; dx++) {
      const idx = off + rx - dx;
      if (!mask[idx]) continue;
      const o = idx * 4;
      cR++;
      if (isFaceSurfacePixel(data[o], data[o + 1], data[o + 2], skinLab, hairLab)) sR++;
    }
    const skinL = cL > 0 && sL / cL >= 0.45;
    const skinR = cR > 0 && sR / cR >= 0.45;
    if (y >= detectY0 && y <= detectY1) {
      if (skinL) leftSkinCount++;
      if (skinR) rightSkinCount++;
    }
    scanRows.push({ y, lx, rx, skinL, skinR });
  }

  if (Math.max(leftSkinCount, rightSkinCount) < 10) return { frame: null, facing: 0 };
  const facing: -1 | 1 = rightSkinCount >= leftSkinCount ? 1 : -1;

  // Locate nose tip: the single most protruding bare-skin point in the central head band
  const noseBand0 = minY + subH * 0.22;
  const noseBand1 = minY + subH * 0.62;
  let noseRow: ProfRow | null = null;
  let bestProtrusion = -Infinity;
  for (const r of scanRows) {
    if (r.y < noseBand0 || r.y > noseBand1) continue;
    const isFrontSkin = facing === 1 ? r.skinR : r.skinL;
    if (!isFrontSkin) continue;
    const prot = facing === 1 ? r.rx : -r.lx;
    if (prot > bestProtrusion) {
      bestProtrusion = prot;
      noseRow = r;
    }
  }
  if (!noseRow) return { frame: null, facing: 0 };
  const yNosePx = noseRow.y;
  const xNosePx = facing === 1 ? noseRow.rx : noseRow.lx;

  // Estimate head pixel scale from crown-to-nose height, cross-checked against front view scale (same sheet zoom!)
  const crownToNoseM = Math.max(0.06, headAnchors.crownY - headAnchors.noseY);
  const noseToChinM = Math.max(0.04, headAnchors.noseY - headAnchors.chinY);
  const estScaleFromCrown = (yNosePx - minY) / crownToNoseM;
  let scale = frontScalePxPerM
    ? clamp(estScaleFromCrown, frontScalePxPerM * 0.84, frontScalePxPerM * 1.18)
    : estScaleFromCrown;

  // Refine scale using chin tip / submental throat undercut below the nose tip!
  const chinSearch0 = yNosePx + noseToChinM * scale * 0.55;
  const chinSearch1 = yNosePx + noseToChinM * scale * 1.32;
  let chinY = yNosePx + noseToChinM * scale;
  let chinBestProt = -Infinity;
  let chinRowFound: ProfRow | null = null;
  for (const r of scanRows) {
    if (r.y < chinSearch0 || r.y > chinSearch1) continue;
    const isFrontSkin = facing === 1 ? r.skinR : r.skinL;
    if (!isFrontSkin) continue;
    const prot = facing === 1 ? r.rx : -r.lx;
    if (prot > chinBestProt) {
      chinBestProt = prot;
      chinRowFound = r;
    }
  }
  if (chinRowFound) {
    // Walk down from chin tip peak until the front silhouette recedes steeply into the throat (> 4% of head scale)
    let yBottomChin = chinRowFound.y;
    const dropThresh = Math.max(3, 0.008 * scale);
    for (const r of scanRows) {
      if (r.y <= chinRowFound.y || r.y > chinRowFound.y + 0.032 * scale) continue;
      const prot = facing === 1 ? r.rx : -r.lx;
      if (chinBestProt - prot >= dropThresh) {
        yBottomChin = r.y;
        break;
      }
    }
    chinY = (chinRowFound.y + yBottomChin) * 0.5;
    const chinScale = (chinY - yNosePx) / noseToChinM;
    if (frontScalePxPerM) {
      const clampedChinScale = clamp(chinScale, frontScalePxPerM * 0.85, frontScalePxPerM * 1.15);
      scale = frontScalePxPerM * 0.45 + clampedChinScale * 0.55;
    } else if (chinScale > estScaleFromCrown * 0.72 && chinScale < estScaleFromCrown * 1.32) {
      scale = estScaleFromCrown * 0.4 + chinScale * 0.6;
    }
  }

  // Build exact 90° profile orthographic projection:
  //   u = facing * scale * Z + tX
  //   v = -scale * Y + tY
  const m0 = [0, 0, facing * scale];
  const m1 = [0, -scale, 0];
  const tX = xNosePx - facing * scale * headAnchors.noseZ;
  const tY = yNosePx + scale * headAnchors.noseY;

  // Keep rows from bare-skin forehead down to just past the chin (skip hair-covered crown above hairline so hair
  // doesn't push the upper forehead skull backward into a brow bump, and stop before throat/blazer!)
  const yBrowPx = tY - scale * headAnchors.browY;
  const rowYMin = Math.max(minY, Math.floor(yBrowPx - 0.042 * scale));
  const rowYMax = Math.min(H - 1, Math.ceil(chinY + 0.010 * scale));
  const outRows: Array<[number, number, number, boolean, boolean]> = [];
  for (let i = 0; i < scanRows.length; i += 2) {
    const r = scanRows[i];
    if (r.y < rowYMin || r.y > rowYMax) continue;
    const isFrontSkin = facing === 1 ? r.skinR : r.skinL;
    // Above the brow, only emit rows where the front edge is actual bare forehead skin (ignore hair overhanging top!)
    if (r.y < yBrowPx && !isFrontSkin) continue;
    // Only mark the FRONT face side as bare skin (back side is hair/occiput -> containment only!)
    const isSkinL = facing === -1 ? r.skinL : false;
    const isSkinR = facing === 1 ? r.skinR : false;
    outRows.push([r.y, r.lx, r.rx, isSkinL, isSkinR]);
  }
  if (outRows.length < 16) return { frame: null, facing };

  return {
    frame: {
      frame: frameIdx,
      theta: facing * (Math.PI / 2),
      M: [m0, m1],
      t: [tX, tY],
      rows: outRows,
    },
    facing,
  };
}

/**
 * Stabilize bilateral symmetry across welded left/right head cage vertex pairs (`(x, y, z) <-> (-x, y, z)`).
 * Propagates single-side 3/4 or profile cheekbone/jaw sculpting cleanly to both sides while preserving
 * natural subtle facial asymmetry.
 */
function applyBilateralSymmetryStabilizer(cage: HeadCage, delta: Float32Array, blend: number): void {
  if (blend <= 0) return;
  const n = cage.position.length / 3;
  // Spatial grid lookup for mirror vertices (-x, y, z) within 3.5 mm
  const cell = 0.004;
  const key = (x: number, y: number, z: number) => `${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`;
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const k = key(cage.position[i * 3], cage.position[i * 3 + 1], cage.position[i * 3 + 2]);
    let arr = buckets.get(k);
    if (!arr) { arr = []; buckets.set(k, arr); }
    arr.push(i);
  }
  const orig = delta.slice();
  const maxD2 = 0.0045 * 0.0045;
  for (let i = 0; i < n; i++) {
    if (cage.pinned[i]) continue;
    const x = cage.position[i * 3], y = cage.position[i * 3 + 1], z = cage.position[i * 3 + 2];
    if (Math.abs(x) < 0.002) {
      delta[i * 3] = orig[i * 3] * (1 - blend);
      continue;
    }
    const mx = -x;
    const cx = Math.round(mx / cell), cy = Math.round(y / cell), cz = Math.round(z / cell);
    let bestJ = -1, bestD2 = maxD2;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const arr = buckets.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!arr) continue;
          for (const j of arr) {
            const d2 = (cage.position[j * 3] - mx) ** 2 + (cage.position[j * 3 + 1] - y) ** 2 + (cage.position[j * 3 + 2] - z) ** 2;
            if (d2 < bestD2) { bestD2 = d2; bestJ = j; }
          }
        }
      }
    }
    if (bestJ >= 0) {
      const symX = (orig[i * 3] - orig[bestJ * 3]) * 0.5;
      const symY = (orig[i * 3 + 1] + orig[bestJ * 3 + 1]) * 0.5;
      const symZ = (orig[i * 3 + 2] + orig[bestJ * 3 + 2]) * 0.5;
      delta[i * 3] = orig[i * 3] * (1 - blend) + symX * blend;
      delta[i * 3 + 1] = orig[i * 3 + 1] * (1 - blend) + symY * blend;
      delta[i * 3 + 2] = orig[i * 3 + 2] * (1 - blend) + symZ * blend;
    }
  }
}

/**
 * Full Multi-View 3D Head Geometry Resculpter:
 * Takes the morphed base head cage + `headFront` + optional `headThreeQuarter` + optional `headProfile`
 * and solves the 3D XYZ Laplacian curvature-preserving cage deformation + fitted eyeball seating.
 */
export function fitHeadGeometryFromMultiView(
  cage: HeadCage,
  front: HeadLandmarkView,
  threeQuarter?: HeadLandmarkView | null,
  profile?: HeadProfileView | null,
  opts: MultiViewHeadFitOptions = {},
): MultiViewHeadFitReport {
  const binding = opts.binding ?? (defaultBinding as LandmarkBinding);
  const levels = opts.levels ?? buildHeadLevels(cage, binding.level);
  const L2 = levels[binding.level];
  const weights = buildLandmarkWeights(Math.max(478, front.lm.length));
  const viewsUsed: string[] = ['headFront'];

  // 1. Reconstruct & triangulate 468+ 3D head-space landmarks across Front + 3/4 views
  const tri = triangulateMultiViewLandmarks(L2, binding, front, threeQuarter, weights);
  if (tri.triangulated3Q) viewsUsed.push('headThreeQuarter');

  // Guard upper-forehead monocular Z against artificial backward slope while preserving full X/Y forehead proportions!
  for (const k of UPPER_FOREHEAD_IDS) {
    const bv = binding.vertex[k];
    if (bv < 0 || k * 3 + 2 >= tri.pts3D.length) continue;
    const baseZ = L2.position[bv * 3 + 2];
    tri.pts3D[k * 3 + 2] = baseZ + clamp(tri.pts3D[k * 3 + 2] - baseZ, -0.006, 0.008);
  }
  // Inject closed-loop render-vs-reference residual corrections (metres) when running feedback pass 2/3!
  if (opts.residualOffsetsM) {
    const len = Math.min(tri.pts3D.length, opts.residualOffsetsM.length);
    for (let i = 0; i < len; i++) tri.pts3D[i] += opts.residualOffsetsM[i];
  }

  const skinLab = opts.skinRgb ? rgbToLab(...opts.skinRgb) : sampleSkinLabFromFront(front);
  const hairLab = opts.hairRgb ? rgbToLab(...opts.hairRgb) : null;

  // 2. Initial robust landmark fit gives accurate 3D anchor positions (nose, chin, brow, crown) for outline alignment
  const stiffness = opts.stiffness ?? 11;
  const hold = opts.hold ?? 0.28;
  const iterations = opts.iterations ?? 380;
  const firstFit = fitCageRobust(cage, levels, binding, tri.pts3D, weights, { stiffness, hold, rounds: 2, iterations });
  const d2First = upsample(L2, firstFit.delta);
  const lmPosAfter = (lmId: number): [number, number, number] => {
    const v = binding.vertex[lmId];
    if (v >= 0) {
      return [
        L2.position[v * 3] + d2First[v * 3],
        L2.position[v * 3 + 1] + d2First[v * 3 + 1],
        L2.position[v * 3 + 2] + d2First[v * 3 + 2],
      ];
    }
    return [tri.pts3D[lmId * 3], tri.pts3D[lmId * 3 + 1], tri.pts3D[lmId * 3 + 2]];
  };

  let crownY = -Infinity;
  for (let i = 0; i < L2.position.length; i += 3) {
    const y = L2.position[i + 1] + d2First[i + 1];
    if (y > crownY) crownY = y;
  }
  const nosePos = lmPosAfter(1);
  const chinPos = lmPosAfter(152);
  const browPos = lmPosAfter(9);
  const headAnchors = {
    noseY: nosePos[1],
    noseZ: nosePos[2],
    chinY: chinPos[1],
    chinZ: chinPos[2],
    browY: browPos[1],
    crownY,
  };

  // 3. Build bare-skin silhouette OutlineFrames across Front, 3/4, and 90° Profile!
  const outlineFrames: OutlineFrame[] = [];
  if (front.rgba && front.mask && tri.frontCam) {
    const yCrownPx = tri.frontCam.M[1][1] * (crownY + 0.012) + tri.frontCam.t[1];
    const yChinPx = tri.frontCam.M[1][1] * (chinPos[1] - 0.010) + tri.frontCam.t[1];
    const fFrame = buildViewOutlineFrame(
      0, tri.frontCam, front.rgba, front.mask,
      Math.min(yCrownPx, yChinPx), Math.max(yCrownPx, yChinPx),
      skinLab, hairLab,
    );
    if (fFrame) outlineFrames.push(fFrame);
  }
  if (threeQuarter?.rgba && threeQuarter.mask && tri.threeQuarterCam) {
    const yCrownPx = tri.threeQuarterCam.M[1][1] * (crownY + 0.012) + tri.threeQuarterCam.t[1];
    const yChinPx = tri.threeQuarterCam.M[1][1] * (chinPos[1] - 0.010) + tri.threeQuarterCam.t[1];
    const qFrame = buildViewOutlineFrame(
      1, tri.threeQuarterCam, threeQuarter.rgba, threeQuarter.mask,
      Math.min(yCrownPx, yChinPx), Math.max(yCrownPx, yChinPx),
      skinLab, hairLab,
    );
    if (qFrame) outlineFrames.push(qFrame);
  }

  let profileFacing: -1 | 0 | 1 = 0;
  if (profile) {
    const profRes = buildProfileOutlineFrame(
      2, profile, headAnchors, tri.frontCam?.scalePxPerM ?? null, skinLab, hairLab,
    );
    profileFacing = profRes.facing;
    if (profRes.frame) {
      outlineFrames.push(profRes.frame);
      viewsUsed.push('headProfile');
    }
  }

  // 4. Solve joint 3D Landmarks + Multi-View Silhouette Carving (`fitCageWithOutlines`, reusing `firstFit` robust weights!)
  let finalFit: HeadFitResult & { dropped: number; outlineMm?: number[] };
  if (outlineFrames.length > 0) {
    finalFit = fitCageWithOutlines(cage, levels, binding, tri.pts3D, weights, outlineFrames, {
      stiffness,
      hold,
      iterations,
      rounds: opts.rounds ?? 4,
      initialFit: firstFit,
      outlineLevel: 1,
      outlineWeight: opts.outlineWeight ?? 0.40,
    });
  } else {
    finalFit = firstFit;
  }

  // 5. Bilateral symmetry stabilization & safe anatomical displacement clamp (±3.175 cm)
  const cageDelta = Float32Array.from(finalFit.delta);
  applyBilateralSymmetryStabilizer(cage, cageDelta, opts.symmetryBlend ?? 0.58);
  const LIM = 127 * UNIT;
  let maxMm = 0, sumMm = 0;
  for (let i = 0; i < cageDelta.length; i += 3) {
    cageDelta[i] = clamp(cageDelta[i], -LIM, LIM);
    cageDelta[i + 1] = clamp(cageDelta[i + 1], -LIM, LIM);
    cageDelta[i + 2] = clamp(cageDelta[i + 2], -LIM, LIM);
    const dMm = Math.hypot(cageDelta[i], cageDelta[i + 1], cageDelta[i + 2]) * 1000;
    if (dMm > maxMm) maxMm = dMm;
    sumMm += dMm;
  }

  // 6. Compute fitted 3D eyeball seating (`eye: { L, R }`) from fitted eyelid margin rings + iris landmarks
  let eyeAt: { L: [number, number, number]; R: [number, number, number] } | undefined;
  if (opts.eyeRef) {
    const d2Final = upsample(L2, cageDelta);
    const ringMean = (ids: number[]): [number, number, number] => {
      const acc: [number, number, number] = [0, 0, 0];
      let n = 0;
      for (const id of ids) {
        const bv = binding.vertex[id];
        if (bv < 0) continue;
        acc[0] += L2.position[bv * 3] + d2Final[bv * 3];
        acc[1] += L2.position[bv * 3 + 1] + d2Final[bv * 3 + 1];
        acc[2] += L2.position[bv * 3 + 2] + d2Final[bv * 3 + 2];
        n++;
      }
      return n ? [acc[0] / n, acc[1] / n, acc[2] / n] : [0, 0, 0];
    };
    const rLid = ringMean(R_EYE_RING);
    const lLid = ringMean(L_EYE_RING);
    // Measure central upper/lower eyelid apex Z separately from the deep outer/inner corners so
    // the cornea dome sits anatomically flush-to-slightly-proud (+0.9 mm) in 90° side profile!
    const rCentral = ringMean(R_EYE_CENTRAL_LID);
    const lCentral = ringMean(L_EYE_CENTRAL_LID);
    const symCentralZ = (rCentral[2] + lCentral[2]) * 0.5;
    const mkMove = (side: 'L' | 'R', irisId: number, lid: [number, number, number], central: [number, number, number]): [number, number, number] => {
      const c = opts.eyeRef![side];
      const hasIris = tri.pts3D.length > irisId * 3 + 2 && front.lm.length > irisId;
      const ix = hasIris ? tri.pts3D[irisId * 3] : lid[0];
      const iy = hasIris ? tri.pts3D[irisId * 3 + 1] : lid[1];
      const targetX = ix * 0.60 + lid[0] * 0.40;
      const targetY = iy * 0.55 + lid[1] * 0.45;
      const targetFrontZ = (central[2] * 0.25 + symCentralZ * 0.75) + 0.0009;
      const mv: [number, number, number] = [
        +(clamp(targetX - c[0], -0.014, 0.014)).toFixed(5),
        +(clamp(targetY - c[1], -0.014, 0.014)).toFixed(5),
        +(clamp(targetFrontZ - (c[2] + opts.eyeRef!.radius), -0.014, 0.016)).toFixed(5),
      ];
      return mv;
    };
    eyeAt = {
      R: mkMove('R', 468, rLid, rCentral),
      L: mkMove('L', 473, lLid, lCentral),
    };
  }

  const likeness = encodeCageLikeness(cage, cageDelta, eyeAt);
  return {
    likeness,
    cageDelta,
    beforeMm: finalFit.beforeMm,
    afterMm: finalFit.afterMm,
    outlineMm: finalFit.outlineMm ?? [],
    cageMoveMeanMm: +(sumMm / Math.max(1, cageDelta.length / 3)).toFixed(2),
    cageMoveMaxMm: +maxMm.toFixed(2),
    viewsUsed,
    triangulated3Q: tri.triangulated3Q,
    profileFacing,
    usedLandmarks: finalFit.used,
    droppedLandmarks: finalFit.dropped,
  };
}

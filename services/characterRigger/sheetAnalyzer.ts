/**
 * sheetAnalyzer.ts — Multi-View Character Sheet Splitter, Video Keyframe Selector &
 * Anthropometric/Appearance Perception Engine (Pure TypeScript, works in Browser & Node).
 *
 * Replaces single-photo 7-band heuristics with true multi-view character-sheet & video analysis:
 *   1. Automatic grid & strip panel detection (`2x2` turnarounds, `3x2` head+expression sheets,
 *      `1x3`/`1x4` turnaround strips, and single photos) with edge-safe divider stripping.
 *   2. Bilinear studio backdrop estimation + largest-component foreground matting (or direct
 *      consumption of OpenVINO BiRefNet / U2Net alpha mattes and MoGe-2 / Depth Anything maps).
 *   3. Character video keyframe selection (canonical front / 3/4 / profile / back + peak expression frames).
 *   4. 32-slice Front + Profile anthropometric measurement (width + depth profiles → sliders + sculpts),
 *      two-layer garment detection (outer blazer/jacket + contrasting inner shell/shirt + trim accents),
 *      back-view-aware hair volume/length analysis, footwear analysis, and foreground-locked 2D rig boxes.
 */

import {
  deriveFoleyProfile,
  slidersToHumanTune,
  type HolisticGarmentPiece,
  type PlajahCharacterDoc,
  type Rig2DLayerSpec,
} from '../../playkit/character/holisticRig';
import type { HairSheetProfile } from '../../playkit/avatar/wardrobe/hairEngine';
import { resampleUint8Mask, type RgbaBuffer } from './pipelineClient';

export type SheetViewRole =
  | 'front'
  | 'threeQuarter'
  | 'profile'
  | 'back'
  | 'headFront'
  | 'headThreeQuarter'
  | 'headProfile'
  | 'exprSmile'
  | 'exprFrown'
  | 'exprSurprise'
  | 'flatLay'
  | 'unknown';

export type SheetLayoutKind = 'single' | 'grid_2x2' | 'grid_3x2' | 'strip_1x4' | 'strip_1x3' | 'strip_1x2' | 'grid_custom';

export interface SheetPanel {
  role: SheetViewRole;
  row: number;
  col: number;
  rect: [number, number, number, number]; // [x, y, w, h] in source image pixels
  rgba: RgbaBuffer;
  mask: Uint8Array;
  subjectBbox: [number, number, number, number]; // normalized [x, y, w, h] inside panel
  foregroundRatio: number;
  isHeadCloseUp: boolean;
}

export interface SplitSheetResult {
  layout: SheetLayoutKind;
  rows: number;
  cols: number;
  panels: SheetPanel[];
}

export interface VideoKeyframeSample {
  timeSec: number;
  rgba: RgbaBuffer;
  yawEstimate?: number; // -1 (left profile) .. 0 (front) .. +1 (right profile)
  skinPresence?: number; // 0..1 skin fraction in head region (low = back view)
  aspectRatio?: number; // subject width / height
}

export interface SelectedVideoViews {
  front?: VideoKeyframeSample;
  threeQuarter?: VideoKeyframeSample;
  profile?: VideoKeyframeSample;
  back?: VideoKeyframeSample;
  expressionFrames: Array<VideoKeyframeSample & { label: string; mouthActivity: number }>;
}

export interface GarmentLayerReading {
  hasOuterLayer: boolean;
  outerHex: string;
  outerFabricId: string;
  outerTemplateId: string;
  innerHex: string;
  innerFabricId: string;
  innerTemplateId: string;
  trimAccentHex: string | null;
  bottomHex: string;
  bottomFabricId: string;
  bottomTemplateId: string | null;
  footwearHex: string;
  footwearKind: 'heel' | 'boot' | 'loafer' | 'sneaker' | 'barefoot';
  isDress: boolean;
  hasLegSplit: boolean;
  outerInnerDeltaE: number;
}

export interface MultiViewCharacterMeasurement {
  viewsUsed: SheetViewRole[];
  widthProfile32: number[];
  depthProfile32: number[] | null;
  subjectBbox: [number, number, number, number];
  shoulderToWaist: number;
  hipToWaist: number;
  chestDepthRatio: number | null;
  waistDepthRatio: number | null;
  headToHeightRatio: number;
  skinHex: string;
  skinLab: [number, number, number];
  hairHex: string;
  hairLab: [number, number, number];
  hairStyleId: string;
  hairCrownLiftRatio: number;
  hairBackLengthRatio: number;
  /** Sheet-measured continuous AAA hair grooming profile (part, crown loft, temples, wave, lengths, melanin gradient). */
  hairProfile: HairSheetProfile;
  irisHex: string;
  garmentReading: GarmentLayerReading;
  inferredSliders: Record<string, number>;
  inferredSculpt: Record<string, number>;
  garments: HolisticGarmentPiece[];
  rig2dLayers: Rig2DLayerSpec[];
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  const n = parseInt(clean.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Convert sRGB (0..255) to CIE Lab (D65) for perceptually accurate color comparison & ΔE. */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    const v = clamp(c, 0, 255) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const rl = lin(r), gl = lin(g), bl = lin(b);
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE76(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rf = r / 255, gf = g / 255, bf = b / 255;
  const max = Math.max(rf, gf, bf), min = Math.min(rf, gf, bf), d = max - min;
  let h = 0;
  if (d > 1e-5) {
    if (max === rf) h = ((gf - bf) / d) % 6;
    else if (max === gf) h = (bf - rf) / d + 2;
    else h = (rf - gf) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max > 1e-5 ? d / max : 0, v: max };
}

/** Check whether an sRGB pixel falls within the natural human skin chromaticity gamut (all skin tones, excluding dark hair). */
export function isSkinPixel(r: number, g: number, b: number): boolean {
  const { h, s, v } = rgbToHsv(r, g, b);
  if (v < 0.23 || v > 0.97) return false;
  if (s < 0.10 || s > 0.75) return false;
  // Warm skin hue arc: 0°..46° or 345°..360°, with warm red-over-blue separation (excludes dark neutral/brown hair)
  const inHue = h <= 46 || h >= 345;
  return inHue && r >= 58 && r >= g * 0.96 && (r - b) >= 22 && r > b * 1.10;
}

/** Apply an external high-res alpha matte (e.g. from OpenVINO BiRefNet) onto an RGBA buffer. */
export function applyExternalAlphaMask(
  img: RgbaBuffer,
  alpha: Uint8Array,
  alphaW: number,
  alphaH: number,
): RgbaBuffer {
  const resampled = alphaW === img.width && alphaH === img.height
    ? alpha
    : resampleUint8Mask(alpha, alphaW, alphaH, img.width, img.height);
  const out = new Uint8ClampedArray(img.data);
  for (let i = 0; i < img.width * img.height; i++) {
    out[i * 4 + 3] = resampled[i];
  }
  return { width: img.width, height: img.height, data: out };
}

/** Crop a sub-rectangle `[x0, y0, w, h]` out of an RGBA image. */
export function cropRgba(img: RgbaBuffer, x0: number, y0: number, w: number, h: number): RgbaBuffer {
  const cx = clamp(Math.floor(x0), 0, Math.max(0, img.width - 1));
  const cy = clamp(Math.floor(y0), 0, Math.max(0, img.height - 1));
  const cw = clamp(Math.floor(w), 1, img.width - cx);
  const ch = clamp(Math.floor(h), 1, img.height - cy);
  const data = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const srcOff = ((cy + y) * img.width + cx) * 4;
    const dstOff = y * cw * 4;
    data.set(img.data.subarray(srcOff, srcOff + cw * 4), dstOff);
  }
  return { width: cw, height: ch, data };
}

function medianOf(arr: number[]): number {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[s.length >> 1];
}

/**
 * Extract a clean foreground mask (`1 = subject, 0 = background`) using:
 *   1. Existing alpha channel when meaningful (> 3% transparent pixels, e.g. BiRefNet or PNG cutout)
 *   2. Bilinear 4-corner studio backdrop interpolation + adaptive MAD threshold + 3x3 despeckle + largest CC
 *      (handles studio lighting vignettes, floor gradients, and neutral grey/white/dark backgrounds cleanly).
 */
export function extractCleanForegroundMask(img: RgbaBuffer): Uint8Array {
  const { width: W, height: H, data } = img;
  const N = W * H;
  const mask = new Uint8Array(N);
  if (W < 4 || H < 4) return mask;

  let transparentCount = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 220) transparentCount++;
  if (transparentCount > N * 0.03) {
    for (let i = 0; i < N; i++) mask[i] = data[i * 4 + 3] >= 115 ? 1 : 0;
    return keepDominantComponents(mask, W, H);
  }

  // Model studio backdrop per-row from left/right outer margin strips (handles studio floor gradients &
  // vignettes without mistaking bottom-edge bust shoulders in close-up head portraits for background).
  const pad = Math.max(1, Math.min(6, Math.floor(Math.min(W, H) * 0.02)));
  const patch = Math.max(2, Math.min(12, Math.floor(Math.min(W, H) * 0.06)));
  const stripW = Math.max(2, Math.min(8, Math.floor(W * 0.03)));
  const cornerMedian = (xStart: number, yStart: number): [number, number, number] => {
    const rs: number[] = [], gs: number[] = [], bs: number[] = [];
    for (let y = yStart; y < Math.min(H, yStart + patch); y++) {
      for (let x = xStart; x < Math.min(W, xStart + patch); x++) {
        const o = (y * W + x) * 4;
        rs.push(data[o]); gs.push(data[o + 1]); bs.push(data[o + 2]);
      }
    }
    return [medianOf(rs), medianOf(gs), medianOf(bs)];
  };

  const tl = cornerMedian(pad, pad);
  const tr = cornerMedian(Math.max(pad, W - pad - patch), pad);
  const chromaDelta = (a: [number, number, number], b: [number, number, number]): number => {
    const am = (a[0] + a[1] + a[2]) / 3;
    const bm = (b[0] + b[1] + b[2]) / 3;
    return Math.hypot((a[0] - am) - (b[0] - bm), (a[1] - am) - (b[1] - bm), (a[2] - am) - (b[2] - bm));
  };
  const lumOf = (c: [number, number, number]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const tlLum = lumOf(tl), trLum = lumOf(tr);

  const rowLRaw = new Float32Array(H * 3);
  const rowRRaw = new Float32Array(H * 3);
  const rowLValid = new Uint8Array(H);
  const rowRValid = new Uint8Array(H);
  let lastL: [number, number, number] = [tl[0], tl[1], tl[2]];
  let lastR: [number, number, number] = [tr[0], tr[1], tr[2]];

  for (let y = 0; y < H; y++) {
    const lrs: number[] = [], lgs: number[] = [], lbs: number[] = [];
    const rrs: number[] = [], rgs: number[] = [], rbs: number[] = [];
    for (let dx = 0; dx < stripW; dx++) {
      const lx = Math.min(W - 1, pad + dx);
      const rx = Math.max(0, W - 1 - pad - dx);
      const lo = (y * W + lx) * 4;
      const ro = (y * W + rx) * 4;
      lrs.push(data[lo]); lgs.push(data[lo + 1]); lbs.push(data[lo + 2]);
      rrs.push(data[ro]); rgs.push(data[ro + 1]); rbs.push(data[ro + 2]);
    }
    const curL: [number, number, number] = [medianOf(lrs), medianOf(lgs), medianOf(lbs)];
    const curR: [number, number, number] = [medianOf(rrs), medianOf(rgs), medianOf(rbs)];
    const lOk = chromaDelta(curL, tl) <= 22 && Math.abs(lumOf(curL) - tlLum) <= 68;
    const rOk = chromaDelta(curR, tr) <= 22 && Math.abs(lumOf(curR) - trLum) <= 68;
    if (lOk) { lastL = curL; rowLValid[y] = 1; }
    if (rOk) { lastR = curR; rowRValid[y] = 1; }
    rowLRaw[y * 3] = lastL[0]; rowLRaw[y * 3 + 1] = lastL[1]; rowLRaw[y * 3 + 2] = lastL[2];
    rowRRaw[y * 3] = lastR[0]; rowRRaw[y * 3 + 1] = lastR[1]; rowRRaw[y * 3 + 2] = lastR[2];
  }

  // Smooth per-row backdrop vertically (9-row window) to suppress border noise
  const rowL = new Float32Array(H * 3);
  const rowR = new Float32Array(H * 3);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - 4), y1 = Math.min(H - 1, y + 4);
    const cnt = y1 - y0 + 1;
    let lr = 0, lg = 0, lb = 0, rr = 0, rg = 0, rb = 0;
    for (let yy = y0; yy <= y1; yy++) {
      lr += rowLRaw[yy * 3]; lg += rowLRaw[yy * 3 + 1]; lb += rowLRaw[yy * 3 + 2];
      rr += rowRRaw[yy * 3]; rg += rowRRaw[yy * 3 + 1]; rb += rowRRaw[yy * 3 + 2];
    }
    rowL[y * 3] = lr / cnt; rowL[y * 3 + 1] = lg / cnt; rowL[y * 3 + 2] = lb / cnt;
    rowR[y * 3] = rr / cnt; rowR[y * 3 + 1] = rg / cnt; rowR[y * 3 + 2] = rb / cnt;
  }

  const bgAtRow = (u: number, y: number): [number, number, number] => {
    const o = y * 3;
    return [
      rowL[o] * (1 - u) + rowR[o] * u,
      rowL[o + 1] * (1 - u) + rowR[o + 1] * u,
      rowL[o + 2] * (1 - u) + rowR[o + 2] * u,
    ];
  };

  // Measure backdrop residual along top & valid side edges for adaptive threshold
  const bgResiduals: number[] = [];
  for (let x = pad; x < W - pad; x += Math.max(1, Math.floor(W / 28))) {
    const u = x / Math.max(1, W - 1);
    const bg = bgAtRow(u, pad);
    const o = (pad * W + x) * 4;
    bgResiduals.push(Math.hypot(data[o] - bg[0], data[o + 1] - bg[1], data[o + 2] - bg[2]));
  }
  for (let y = pad; y < H - pad; y += Math.max(1, Math.floor(H / 28))) {
    if (rowLValid[y]) {
      const bg = bgAtRow(pad / Math.max(1, W - 1), y);
      const o = (y * W + pad) * 4;
      bgResiduals.push(Math.hypot(data[o] - bg[0], data[o + 1] - bg[1], data[o + 2] - bg[2]));
    }
    if (rowRValid[y]) {
      const rx = Math.max(pad, W - 1 - pad);
      const bg = bgAtRow(rx / Math.max(1, W - 1), y);
      const o = (y * W + rx) * 4;
      bgResiduals.push(Math.hypot(data[o] - bg[0], data[o + 1] - bg[1], data[o + 2] - bg[2]));
    }
  }
  const medRes = medianOf(bgResiduals);
  const thresh = clamp(Math.max(22, medRes * 3.0 + 12), 22, 56);

  const raw = new Uint8Array(N);
  const bgDistField = new Float32Array(N);
  const bgChromaField = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / Math.max(1, W - 1);
      const bg = bgAtRow(u, y);
      const idx = y * W + x;
      const o = idx * 4;
      const dr = data[o] - bg[0];
      const dg = data[o + 1] - bg[1];
      const db = data[o + 2] - bg[2];
      // Chroma difference helps separate skin/garments whose luminance matches studio grey
      const bgMean = (bg[0] + bg[1] + bg[2]) / 3;
      const pxMean = (data[o] + data[o + 1] + data[o + 2]) / 3;
      const chromaDiff = Math.hypot((data[o] - pxMean) - (bg[0] - bgMean), (data[o + 1] - pxMean) - (bg[1] - bgMean), (data[o + 2] - pxMean) - (bg[2] - bgMean));
      const dist = Math.hypot(dr, dg, db) + chromaDiff * 0.45;
      bgDistField[idx] = dist;
      bgChromaField[idx] = chromaDiff;
      raw[idx] = dist > thresh ? 1 : 0;
    }
  }

  // Border-seeded smooth studio-vignette flood-fill: absorbs radial cyclorama spotlights and soft floor
  // shadows smoothly connected to the panel edges without crossing sharp clothing/skin silhouettes.
  const isBgFlood = new Uint8Array(N);
  const bgQueue = new Int32Array(N);
  let qHead = 0, qTail = 0;
  const seedBg = (idx: number) => {
    if (isBgFlood[idx]) return;
    if (raw[idx] === 0) {
      isBgFlood[idx] = 1;
      bgQueue[qTail++] = idx;
    }
  };
  for (let x = 0; x < W; x++) {
    seedBg(x);
    seedBg((H - 1) * W + x);
  }
  for (let y = 1; y < H - 1; y++) {
    seedBg(y * W);
    seedBg(y * W + (W - 1));
  }
  const vignetteDistMax = Math.max(thresh + 32, 60);
  while (qHead < qTail) {
    const idx = bgQueue[qHead++];
    const x = idx % W;
    const y = (idx - x) / W;
    const po = idx * 4;
    const pr = data[po], pg = data[po + 1], pb = data[po + 2];
    const tryNeighbor = (nIdx: number) => {
      if (isBgFlood[nIdx]) return;
      if (raw[nIdx] === 0) {
        isBgFlood[nIdx] = 1;
        bgQueue[qTail++] = nIdx;
        return;
      }
      if (bgDistField[nIdx] <= vignetteDistMax && bgChromaField[nIdx] <= 12) {
        const no = nIdx * 4;
        const step = Math.hypot(data[no] - pr, data[no + 1] - pg, data[no + 2] - pb);
        if (step <= 11) {
          isBgFlood[nIdx] = 1;
          raw[nIdx] = 0;
          bgQueue[qTail++] = nIdx;
        }
      }
    };
    if (x > 0) tryNeighbor(idx - 1);
    if (x + 1 < W) tryNeighbor(idx + 1);
    if (y > 0) tryNeighbor(idx - W);
    if (y + 1 < H) tryNeighbor(idx + W);
  }

  // 3x3 majority filter to drop thin divider/text speckles
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const row = (y + dy) * W + x;
        c += raw[row - 1] + raw[row] + raw[row + 1];
      }
      mask[y * W + x] = c >= 5 ? 1 : 0;
    }
  }
  return keepDominantComponents(mask, W, H);
}

/** Retain the main character connected component (plus any nearby component >= 12% of its size, e.g. disconnected shoe/hat). */
function keepDominantComponents(mask: Uint8Array, W: number, H: number): Uint8Array {
  const N = W * H;
  const labels = new Int32Array(N);
  const areas: number[] = [0];
  const queue = new Int32Array(N);
  let nextLabel = 1;

  for (let i = 0; i < N; i++) {
    if (!mask[i] || labels[i]) continue;
    const lbl = nextLabel++;
    let head = 0, tail = 0;
    queue[tail++] = i;
    labels[i] = lbl;
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % W;
      const y = (idx - x) / W;
      if (x > 0 && mask[idx - 1] && !labels[idx - 1]) { labels[idx - 1] = lbl; queue[tail++] = idx - 1; }
      if (x + 1 < W && mask[idx + 1] && !labels[idx + 1]) { labels[idx + 1] = lbl; queue[tail++] = idx + 1; }
      if (y > 0 && mask[idx - W] && !labels[idx - W]) { labels[idx - W] = lbl; queue[tail++] = idx - W; }
      if (y + 1 < H && mask[idx + W] && !labels[idx + W]) { labels[idx + W] = lbl; queue[tail++] = idx + W; }
    }
    areas.push(tail);
  }

  let maxArea = 0;
  for (let l = 1; l < areas.length; l++) if (areas[l] > maxArea) maxArea = areas[l];
  if (maxArea === 0) return mask;

  const out = new Uint8Array(N);
  const keepCut = maxArea * 0.04;
  for (let i = 0; i < N; i++) {
    const l = labels[i];
    if (l > 0 && areas[l] >= keepCut) out[i] = 1;
  }
  return out;
}

/** Measure normalized foreground bounding box `[bx, by, bw, bh]` and foreground ratio from a binary mask. */
export function measureMaskBbox(mask: Uint8Array, W: number, H: number): {
  bbox: [number, number, number, number];
  minX: number; maxX: number; minY: number; maxY: number; fgRatio: number;
} {
  let minX = W, maxX = -1, minY = H, maxY = -1, fg = 0;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (!mask[row + x]) continue;
      fg++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX <= minX || maxY <= minY) {
    return {
      bbox: [0.25, 0.08, 0.5, 0.84],
      minX: Math.floor(W * 0.25), maxX: Math.floor(W * 0.75),
      minY: Math.floor(H * 0.08), maxY: Math.floor(H * 0.92),
      fgRatio: 0,
    };
  }
  return {
    bbox: [minX / W, minY / H, (maxX - minX + 1) / W, (maxY - minY + 1) / H],
    minX, maxX, minY, maxY,
    fgRatio: fg / Math.max(1, W * H),
  };
}

/** Find full-span opaque uniform divider bars (black bars or white gutters) along an axis. */
function findDividerBands(img: RgbaBuffer, axis: 'x' | 'y'): Array<[number, number]> {
  const { width: W, height: H, data } = img;
  const primary = axis === 'x' ? W : H;
  const secondary = axis === 'x' ? H : W;
  const lo = Math.floor(primary * 0.14);
  const hi = Math.ceil(primary * 0.86);
  const step = Math.max(1, Math.floor(secondary / 96));

  // Sample corner backdrop luminance (opaque pixels only) so dark/white studio backdrops never masquerade as dividers
  const cornerLums: number[] = [];
  for (const [cx, cy] of [[4, 4], [W - 5, 4], [4, H - 5], [W - 5, H - 5]]) {
    const x = clamp(cx, 0, W - 1), y = clamp(cy, 0, H - 1);
    const o = (y * W + x) * 4;
    if (data[o + 3] >= 200) cornerLums.push(0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]);
  }
  if (cornerLums.length === 0) return []; // Fully transparent background: no printed sheet divider bars
  const bgLum = medianOf(cornerLums);
  const allowDarkDivider = bgLum > 52;
  const allowWhiteDivider = bgLum < 232;

  const isDivider = new Uint8Array(primary);

  for (let p = lo; p < hi; p++) {
    let darkCnt = 0, whiteCnt = 0, opaqueCnt = 0, total = 0;
    let lSum = 0, lSq = 0;
    for (let s = 0; s < secondary; s += step) {
      const x = axis === 'x' ? p : s;
      const y = axis === 'x' ? s : p;
      const o = (y * W + x) * 4;
      total++;
      if (data[o + 3] < 200) continue;
      opaqueCnt++;
      const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
      if (lum < 34) darkCnt++;
      if (lum > 246) whiteCnt++;
      lSum += lum; lSq += lum * lum;
    }
    if (opaqueCnt / Math.max(1, total) < 0.85) continue;
    const mean = lSum / Math.max(1, opaqueCnt);
    const std = Math.sqrt(Math.max(0, lSq / Math.max(1, opaqueCnt) - mean * mean));
    const darkFrac = darkCnt / Math.max(1, opaqueCnt);
    const whiteFrac = whiteCnt / Math.max(1, opaqueCnt);
    if ((allowDarkDivider && darkFrac >= 0.80 && std < 30) || (allowWhiteDivider && whiteFrac >= 0.88 && std < 14)) {
      isDivider[p] = 1;
    }
  }

  const bands: Array<[number, number]> = [];
  let start = -1;
  for (let p = lo; p < hi; p++) {
    if (isDivider[p] && start < 0) start = p;
    else if (!isDivider[p] && start >= 0) {
      if (p - start <= primary * 0.08) bands.push([start, p - 1]);
      start = -1;
    }
  }
  if (start >= 0 && hi - start <= primary * 0.08) bands.push([start, hi - 1]);

  // Merge bands separated by tiny gaps (< 1.5% of span)
  const merged: Array<[number, number]> = [];
  const gapMax = Math.max(2, Math.floor(primary * 0.015));
  for (const b of bands) {
    if (merged.length && b[0] - merged[merged.length - 1][1] <= gapMax) {
      merged[merged.length - 1][1] = b[1];
    } else {
      merged.push([b[0], b[1]]);
    }
  }
  return merged;
}

/** Detect horizontal multi-figure strip columns when a turnaround sheet has no divider bars. */
function findHorizontalFigureStrips(img: RgbaBuffer): Array<[number, number]> {
  const { width: W, height: H } = img;
  if (W < H * 1.15) return [];
  const mask = extractCleanForegroundMask(img);
  const colCounts = new Int32Array(W);
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = 0; y < H; y++) c += mask[y * W + x];
    colCounts[x] = c;
  }
  const minColH = Math.max(3, Math.floor(H * 0.08));
  const minWidth = Math.max(8, Math.floor(W * 0.07));
  const gapMin = Math.max(3, Math.floor(W * 0.02));
  const rawRuns: Array<[number, number]> = [];
  let x0 = -1;
  for (let x = 0; x < W; x++) {
    if (colCounts[x] >= minColH) {
      if (x0 < 0) x0 = x;
    } else if (x0 >= 0) {
      rawRuns.push([x0, x - 1]);
      x0 = -1;
    }
  }
  if (x0 >= 0) rawRuns.push([x0, W - 1]);

  // Merge runs separated by tiny gaps (arm-to-torso gaps inside a single figure)
  const merged: Array<[number, number]> = [];
  for (const r of rawRuns) {
    if (merged.length && r[0] - merged[merged.length - 1][1] < gapMin) {
      merged[merged.length - 1][1] = r[1];
    } else {
      merged.push([r[0], r[1]]);
    }
  }
  const kept = merged.filter(([a, b]) => b - a + 1 >= minWidth);
  if (kept.length < 2 || kept.length > 5) return [];

  // Convert figure spans into non-overlapping column ranges
  const ranges: Array<[number, number]> = [];
  for (let i = 0; i < kept.length; i++) {
    const left = i === 0 ? 0 : Math.floor((kept[i - 1][1] + kept[i][0]) / 2);
    const right = i === kept.length - 1 ? W - 1 : Math.floor((kept[i][1] + kept[i + 1][0]) / 2);
    ranges.push([left, right]);
  }
  return ranges;
}

/** Detect whether a panel is a close-up head/bust crop vs a full-body standing figure. */
function detectHeadCloseUp(rgba: RgbaBuffer, mask: Uint8Array, minX: number, maxX: number, minY: number, maxY: number): boolean {
  const { width: W, height: H, data } = rgba;
  const subW = Math.max(1, maxX - minX + 1);
  const subH = Math.max(1, maxY - minY + 1);
  // Check bottom 2 rows: a bust/head portrait extends all the way to the bottom edge of the panel
  let bottomSpan = 0;
  const botY = Math.min(H - 1, maxY);
  for (let x = minX; x <= maxX; x++) if (mask[botY * W + x]) bottomSpan++;
  const touchesBottomBroadly = maxY >= H - Math.max(3, Math.floor(H * 0.04)) && bottomSpan / subW > 0.45;

  // Skin fraction in upper-middle half (`v: 0.12..0.58`, `u: 0.28..0.72`) is much larger in head shots than full-body
  let skinCnt = 0, fgCnt = 0;
  const y0 = clamp(Math.floor(minY + subH * 0.14), 0, H - 1);
  const y1 = clamp(Math.floor(minY + subH * 0.56), y0, H - 1);
  const x0 = clamp(Math.floor(minX + subW * 0.28), 0, W - 1);
  const x1 = clamp(Math.floor(minX + subW * 0.72), x0, W - 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      fgCnt++;
      const o = idx * 4;
      if (isSkinPixel(data[o], data[o + 1], data[o + 2])) skinCnt++;
    }
  }
  const skinFrac = skinCnt / Math.max(1, fgCnt);
  const aspect = subH / subW;
  return (touchesBottomBroadly && aspect < 1.65) || (skinFrac > 0.34 && aspect < 1.55);
}

/**
 * Automatically split a character artwork sheet (2×2 turnaround, 3×2 head+expressions sheet,
 * 1×3/1×4 horizontal turnaround strip, or single image) into clean per-view matted panels.
 */
export function splitCharacterSheet(
  img: RgbaBuffer,
  hint: 'auto' | 'turnaround' | 'head_sheet' | 'single' = 'auto',
): SplitSheetResult {
  const { width: W, height: H } = img;
  if (hint === 'single' || W < 32 || H < 32) {
    const mask = extractCleanForegroundMask(img);
    const m = measureMaskBbox(mask, W, H);
    const headClose = detectHeadCloseUp(img, mask, m.minX, m.maxX, m.minY, m.maxY);
    return {
      layout: 'single',
      rows: 1,
      cols: 1,
      panels: [{
        role: headClose ? 'headFront' : 'front',
        row: 0, col: 0, rect: [0, 0, W, H], rgba: img, mask,
        subjectBbox: m.bbox, foregroundRatio: m.fgRatio, isHeadCloseUp: headClose,
      }],
    };
  }

  const colBands = findDividerBands(img, 'x');
  const rowBands = findDividerBands(img, 'y');

  let colRanges: Array<[number, number]> = [];
  let rowRanges: Array<[number, number]> = [];

  if (colBands.length > 0 || rowBands.length > 0) {
    let cur = 0;
    for (const [a, b] of colBands) {
      if (a - cur > W * 0.12) colRanges.push([cur, a - 1]);
      cur = b + 1;
    }
    if (W - cur > W * 0.12) colRanges.push([cur, W - 1]);
    if (!colRanges.length) colRanges = [[0, W - 1]];

    cur = 0;
    for (const [a, b] of rowBands) {
      if (a - cur > H * 0.12) rowRanges.push([cur, a - 1]);
      cur = b + 1;
    }
    if (H - cur > H * 0.12) rowRanges.push([cur, H - 1]);
    if (!rowRanges.length) rowRanges = [[0, H - 1]];
  } else {
    const strips = findHorizontalFigureStrips(img);
    if (strips.length >= 2) {
      colRanges = strips;
      rowRanges = [[0, H - 1]];
    } else if (hint === 'head_sheet' && W > H * 1.25) {
      // Standard 3x2 head turnaround + expression sheet fallback
      const cw = Math.floor(W / 3), ch = Math.floor(H / 2);
      colRanges = [[0, cw - 1], [cw, cw * 2 - 1], [cw * 2, W - 1]];
      rowRanges = [[0, ch - 1], [ch, H - 1]];
    } else if (hint === 'turnaround' && H > W * 1.1) {
      const cw = Math.floor(W / 2), ch = Math.floor(H / 2);
      colRanges = [[0, cw - 1], [cw, W - 1]];
      rowRanges = [[0, ch - 1], [ch, H - 1]];
    } else {
      colRanges = [[0, W - 1]];
      rowRanges = [[0, H - 1]];
    }
  }

  const rows = rowRanges.length;
  const cols = colRanges.length;
  let layout: SheetLayoutKind = 'single';
  if (rows === 2 && cols === 2) layout = 'grid_2x2';
  else if (rows === 2 && cols === 3) layout = 'grid_3x2';
  else if (rows === 1 && cols === 4) layout = 'strip_1x4';
  else if (rows === 1 && cols === 3) layout = 'strip_1x3';
  else if (rows === 1 && cols === 2) layout = 'strip_1x2';
  else if (rows * cols > 1) layout = 'grid_custom';

  const panels: SheetPanel[] = [];
  for (let r = 0; r < rows; r++) {
    const [ry0, ry1] = rowRanges[r];
    for (let c = 0; c < cols; c++) {
      const [cx0, cx1] = colRanges[c];
      const pw = cx1 - cx0 + 1;
      const ph = ry1 - ry0 + 1;
      // Inset slightly past any divider anti-aliasing edge
      const insetX = rows * cols > 1 ? Math.min(6, Math.max(1, Math.floor(pw * 0.012))) : 0;
      const insetY = rows * cols > 1 ? Math.min(6, Math.max(1, Math.floor(ph * 0.012))) : 0;
      const x0 = cx0 + insetX;
      const y0 = ry0 + insetY;
      const w = Math.max(8, pw - insetX * 2);
      const h = Math.max(8, ph - insetY * 2);
      const cropped = cropRgba(img, x0, y0, w, h);
      const mask = extractCleanForegroundMask(cropped);
      const m = measureMaskBbox(mask, cropped.width, cropped.height);
      const isHead = detectHeadCloseUp(cropped, mask, m.minX, m.maxX, m.minY, m.maxY);

      let role: SheetViewRole = 'unknown';
      const idx = r * cols + c;
      if (layout === 'grid_3x2' || (hint === 'head_sheet' && rows === 2 && cols === 3)) {
        role = (['headFront', 'headThreeQuarter', 'headProfile', 'exprSmile', 'exprFrown', 'exprSurprise'] as SheetViewRole[])[idx] ?? 'unknown';
      } else if (layout === 'grid_2x2') {
        role = (['front', 'threeQuarter', 'profile', 'back'] as SheetViewRole[])[idx] ?? 'unknown';
      } else if (layout === 'strip_1x4') {
        role = (['front', 'threeQuarter', 'profile', 'back'] as SheetViewRole[])[c] ?? 'unknown';
      } else if (layout === 'strip_1x3') {
        role = (['front', 'profile', 'back'] as SheetViewRole[])[c] ?? 'unknown';
      } else if (layout === 'strip_1x2') {
        role = c === 0 ? 'front' : 'profile';
      } else if (layout === 'single') {
        role = isHead ? 'headFront' : 'front';
      }

      panels.push({
        role, row: r, col: c, rect: [x0, y0, w, h], rgba: cropped, mask,
        subjectBbox: m.bbox, foregroundRatio: m.fgRatio, isHeadCloseUp: isHead,
      });
    }
  }

  return { layout, rows, cols, panels };
}

/**
 * Select canonical turnaround views (`front`, `threeQuarter`, `profile`, `back`) and peak expression
 * keyframes from a sequence of sampled video frames (pure TS, runs in Browser or Node).
 */
export function selectCanonicalVideoFrames(frames: VideoKeyframeSample[]): SelectedVideoViews {
  if (!frames.length) return { expressionFrames: [] };

  const scored = frames.map((f) => {
    const mask = extractCleanForegroundMask(f.rgba);
    const { width: W, height: H, data } = f.rgba;
    const m = measureMaskBbox(mask, W, H);
    const subW = Math.max(1, m.maxX - m.minX + 1);
    const subH = Math.max(1, m.maxY - m.minY + 1);
    const aspectRatio = subW / subH;

    // Sample skin presence & horizontal symmetry across the full head width (no rounding-asymmetric sub-box)
    const y0 = clamp(Math.floor(m.minY + subH * 0.05), 0, H - 1);
    const y1 = clamp(Math.floor(m.minY + subH * 0.22), y0, H - 1);
    const x0 = m.minX;
    const x1 = m.maxX;
    const midX = (m.minX + m.maxX) * 0.5;
    let skinCnt = 0, headFg = 0, skinXSum = 0;
    let mouthContrast = 0, mouthCnt = 0;
    const my0 = clamp(Math.floor(m.minY + subH * 0.14), 0, H - 1);
    const my1 = clamp(Math.floor(m.minY + subH * 0.20), my0, H - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = y * W + x;
        if (!mask[idx]) continue;
        headFg++;
        const o = idx * 4;
        const r = data[o], g = data[o + 1], b = data[o + 2];
        if (isSkinPixel(r, g, b)) {
          skinCnt++;
          skinXSum += (x - midX) / (subW * 0.5);
        }
        if (y >= my0 && y <= my1 && Math.abs(x - midX) < subW * 0.14) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          mouthContrast += Math.abs(lum - 128);
          mouthCnt++;
        }
      }
    }
    const skinPresence = skinCnt / Math.max(1, headFg);
    const yawEstimate = f.yawEstimate ?? clamp(skinCnt > 6 ? (skinXSum / skinCnt) * 1.8 : 0, -1, 1);
    const mouthActivity = mouthContrast / Math.max(1, mouthCnt * 128);
    return {
      ...f,
      yawEstimate,
      skinPresence,
      aspectRatio,
      mouthActivity,
    };
  });

  // Front: clearly face-visible (capped once skin >= 0.42 so wider shoulders don't lose to narrower 3/4),
  // smallest |yawEstimate|, and broadest frontal aspect ratio.
  const sortedFront = [...scored].sort(
    (a, b) => (Math.min(b.skinPresence, 0.42) * 2.4 - Math.abs(b.yawEstimate) * 1.4 + b.aspectRatio * 1.2)
            - (Math.min(a.skinPresence, 0.42) * 2.4 - Math.abs(a.yawEstimate) * 1.4 + a.aspectRatio * 1.2),
  );
  const front = sortedFront[0];

  // Back: lowest skin presence while still having decent width (not a narrow profile)
  const backCandidates = scored.filter((s) => s !== front && front.skinPresence > 0.08 && s.skinPresence < front.skinPresence * 0.45 && s.aspectRatio >= front.aspectRatio * 0.80 && Math.abs(s.yawEstimate) < 0.35);
  const back = backCandidates.sort((a, b) => a.skinPresence - b.skinPresence)[0];

  // Profile: narrowest silhouette aspect ratio (or largest |yawEstimate|) among remaining frames
  const profileCandidates = scored.filter((s) => s !== front && s !== back &&
    (Math.abs(s.yawEstimate) >= 0.68 || s.aspectRatio <= front.aspectRatio * 0.78));
  const profile = profileCandidates.sort(
    (a, b) => (a.aspectRatio - Math.abs(a.yawEstimate) * 0.45) - (b.aspectRatio - Math.abs(b.yawEstimate) * 0.45),
  )[0];

  // 3/4: intermediate yaw between front and profile with strong skin visibility
  const qCandidates = scored.filter((s) => s !== front && s !== back && s !== profile && s.skinPresence >= front.skinPresence * 0.4 &&
    Math.abs(s.yawEstimate) < 0.68 && (Math.abs(s.yawEstimate) >= 0.23 ||
      (s.aspectRatio < front.aspectRatio * 0.93 && s.aspectRatio > front.aspectRatio * 0.78)));
  const threeQuarter = qCandidates.sort(
    (a, b) => Math.abs(Math.abs(a.yawEstimate) - 0.42) - Math.abs(Math.abs(b.yawEstimate) - 0.42),
  )[0];

  // Expression keyframes: near-frontal frames with highest deviation from neutral front mouth activity
  const expr = scored
    .filter((s) => s !== front && s.skinPresence >= front.skinPresence * 0.65 && Math.abs(s.yawEstimate) < 0.35)
    .sort((a, b) => Math.abs(b.mouthActivity - front.mouthActivity) - Math.abs(a.mouthActivity - front.mouthActivity))
    .slice(0, 3)
    .map((s, idx) => ({
      ...s,
      label: idx === 0 ? 'exprPeakA' : idx === 1 ? 'exprPeakB' : 'exprPeakC',
    }));

  return { front, threeQuarter, profile, back, expressionFrames: expr };
}

/** Browser-only video decoder that samples `maxFrames` evenly spaced RGBA keyframes from a character video file. */
export async function decodeVideoKeyframesInBrowser(
  blob: Blob,
  maxFrames = 16,
  maxSide = 384,
): Promise<VideoKeyframeSample[]> {
  if (typeof document === 'undefined') return [];
  const url = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Failed to decode character video'));
    });
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth || 320, video.videoHeight || 320));
    const w = Math.max(32, Math.round((video.videoWidth || 320) * scale));
    const h = Math.max(32, Math.round((video.videoHeight || 320) * scale));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    const out: VideoKeyframeSample[] = [];
    const n = Math.max(2, Math.min(maxFrames, Math.ceil(dur * 4)));
    for (let i = 0; i < n; i++) {
      const t = (i / Math.max(1, n - 1)) * Math.max(0.05, dur - 0.04);
      video.currentTime = t;
      await new Promise<void>((resolve) => {
        const done = () => { video.removeEventListener('seeked', done); resolve(); };
        video.addEventListener('seeked', done);
      });
      g.drawImage(video, 0, 0, w, h);
      const img = g.getImageData(0, 0, w, h);
      out.push({ timeSec: Math.round(t * 100) / 100, rgba: { width: w, height: h, data: img.data } });
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Measure 32 normalized horizontal silhouette widths along the foreground subject height. */
export function measureSilhouetteProfile32(mask: Uint8Array, W: number, H: number): {
  profile: number[];
  bbox: [number, number, number, number];
  minX: number; maxX: number; minY: number; maxY: number;
} {
  const m = measureMaskBbox(mask, W, H);
  const subH = Math.max(1, m.maxY - m.minY + 1);
  const profile: number[] = [];
  for (let k = 0; k < 32; k++) {
    const v0 = k / 32;
    const v1 = (k + 1) / 32;
    const y0 = clamp(Math.floor(m.minY + v0 * subH), 0, H - 1);
    const y1 = clamp(Math.floor(m.minY + v1 * subH), y0, H - 1);
    let wSum = 0, rows = 0;
    for (let y = y0; y <= y1; y++) {
      let l = W, r = -1;
      for (let x = m.minX; x <= m.maxX; x++) {
        if (!mask[y * W + x]) continue;
        if (x < l) l = x;
        if (x > r) r = x;
      }
      if (r >= l) {
        wSum += (r - l + 1) / subH;
        rows++;
      }
    }
    profile.push(rows ? Math.round((wSum / rows) * 10000) / 10000 : 0);
  }
  return { profile, bbox: m.bbox, minX: m.minX, maxX: m.maxX, minY: m.minY, maxY: m.maxY };
}

/** Infer best Plajah Build KES fabric from sampled RGB & luminance contrast. */
export function inferBuildFabricFromColor(r: number, g: number, b: number, stdDev: number, isBottom: boolean): string {
  const { h, s, v } = rgbToHsv(r, g, b);
  if (v < 0.22 && s < 0.32 && stdDev > 34) return 'leather';
  if (h >= 195 && h <= 245 && s >= 0.22 && v >= 0.16 && v <= 0.62) return 'denim';
  if (s <= 0.28 && v >= 0.58) return 'linen';
  if (s >= 0.45 && stdDev >= 22 && v >= 0.38) return 'silk';
  if (v <= 0.40 && s <= 0.24) return 'wool';
  return isBottom ? 'poplin' : 'jersey';
}

interface BandSample {
  r: number; g: number; b: number;
  stdDev: number;
  count: number;
  avgWidthOfSubW: number;
  splitRatio: number;
  skinR: number; skinG: number; skinB: number; skinCount: number;
  nonSkinR: number; nonSkinG: number; nonSkinB: number; nonSkinCount: number;
}

function sampleRegionStats(
  rgba: RgbaBuffer,
  mask: Uint8Array,
  minX: number, maxX: number, minY: number, maxY: number,
  v0: number, v1: number, u0 = 0.04, u1 = 0.96,
): BandSample {
  const { width: W, height: H, data } = rgba;
  const subW = Math.max(1, maxX - minX + 1);
  const subH = Math.max(1, maxY - minY + 1);
  const y0 = clamp(Math.floor(minY + v0 * subH), 0, H - 1);
  const y1 = clamp(Math.floor(minY + v1 * subH), y0, H - 1);
  const x0 = clamp(Math.floor(minX + u0 * subW), 0, W - 1);
  const x1 = clamp(Math.floor(minX + u1 * subW), x0, W - 1);
  const midX = Math.floor((minX + maxX) * 0.5);

  let rSum = 0, gSum = 0, bSum = 0, lSum = 0, lSq = 0, cnt = 0;
  let sr = 0, sg = 0, sb = 0, scnt = 0;
  let nsr = 0, nsg = 0, nsb = 0, nscnt = 0;
  let widthSum = 0, widthRows = 0, gapRows = 0;

  for (let y = y0; y <= y1; y++) {
    let rMin = W, rMax = -1;
    for (let x = x0; x <= x1; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      if (x < rMin) rMin = x;
      if (x > rMax) rMax = x;
      const o = idx * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      rSum += r; gSum += g; bSum += b;
      lSum += lum; lSq += lum * lum; cnt++;
      if (isSkinPixel(r, g, b)) {
        sr += r; sg += g; sb += b; scnt++;
      } else {
        nsr += r; nsg += g; nsb += b; nscnt++;
      }
    }
    if (rMax > rMin) {
      widthSum += (rMax - rMin + 1) / subW;
      widthRows++;
      const leftHas = mask[y * W + clamp(midX - Math.max(2, Math.floor(subW * 0.11)), 0, W - 1)] === 1;
      const rightHas = mask[y * W + clamp(midX + Math.max(2, Math.floor(subW * 0.11)), 0, W - 1)] === 1;
      const centerEmpty = mask[y * W + clamp(midX, 0, W - 1)] === 0;
      if (leftHas && rightHas && centerEmpty) gapRows++;
    }
  }
  const n = Math.max(1, cnt);
  const meanL = lSum / n;
  return {
    r: rSum / n, g: gSum / n, b: bSum / n,
    stdDev: Math.sqrt(Math.max(0, lSq / n - meanL * meanL)),
    count: cnt,
    avgWidthOfSubW: widthRows ? widthSum / widthRows : 0.4,
    splitRatio: widthRows ? gapRows / widthRows : 0,
    skinR: scnt ? sr / scnt : rSum / n,
    skinG: scnt ? sg / scnt : gSum / n,
    skinB: scnt ? sb / scnt : bSum / n,
    skinCount: scnt,
    nonSkinR: nscnt ? nsr / nscnt : rSum / n,
    nonSkinG: nscnt ? nsg / nscnt : gSum / n,
    nonSkinB: nscnt ? nsb / nscnt : bSum / n,
    nonSkinCount: nscnt,
  };
}

/** Detect a contrasting piping/trim accent colour (e.g. red lapel piping or gold emblem) inside a garment band. */
function detectAccentTrimHex(
  rgba: RgbaBuffer,
  mask: Uint8Array,
  minX: number, maxX: number, minY: number, maxY: number,
  baseLab: [number, number, number],
  innerLab: [number, number, number],
): string | null {
  const { width: W, height: H, data } = rgba;
  const subW = Math.max(1, maxX - minX + 1);
  const subH = Math.max(1, maxY - minY + 1);
  const y0 = clamp(Math.floor(minY + subH * 0.18), 0, H - 1);
  const y1 = clamp(Math.floor(minY + subH * 0.48), y0, H - 1);
  const x0 = clamp(Math.floor(minX + subW * 0.20), 0, W - 1);
  const x1 = clamp(Math.floor(minX + subW * 0.80), x0, W - 1);
  let rSum = 0, gSum = 0, bSum = 0, cnt = 0, fg = 0;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      fg++;
      const o = idx * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const { s, v } = rgbToHsv(r, g, b);
      if (s < 0.28 || v < 0.16) continue;
      if (isSkinPixel(r, g, b)) continue;
      const lab = rgbToLab(r, g, b);
      if (deltaE76(lab, baseLab) > 18 && deltaE76(lab, innerLab) > 18) {
        rSum += r; gSum += g; bSum += b; cnt++;
      }
    }
  }
  if (cnt >= 3 && cnt / Math.max(1, fg) >= 0.001) {
    return rgbToHex(rSum / cnt, gSum / cnt, bSum / cnt);
  }
  return null;
}

export interface HairClassificationInput {
  backLengthRatio: number;
  crownLiftM: number;
  templeVolumeM: number;
  backVolumeM: number;
  bangsCoverage: number;
  earExposed: boolean;
  partPosition: number;
  waveAmplitude: number;
  sex: number;
  neckHairWidthFrac: number;
  neckHairMatchesCrown: boolean;
  crownWidthFrac: number;
  crownNonSkinCount: number;
  crownStdDev: number;
}

/**
 * Multi-style hair classifier mapping measured multi-view sheet geometry & silhouette cues
 * cleanly onto Plajah's full AAA `hairEngine.ts` groom catalog (bald, buzz, fade, crew, sidepart,
 * quiff, curlytop, afro, bun, lowbun, ponytail, pixie, bob, lob, shag, mediumWavy, halfUpWaves,
 * longStraight, longWavy, longCurly).
 */
export function classifyHairStyleFromMetrics(c: HairClassificationInput): string {
  // 1. Long hair (shoulder-blade & below)
  if (c.backLengthRatio >= 0.30) {
    if (c.waveAmplitude >= 0.62) return 'longCurly';
    if (c.waveAmplitude >= 0.28) return 'longWavy';
    return 'longStraight';
  }
  // 2. Medium / shoulder-length (collarbone to shoulder)
  if (c.backLengthRatio >= 0.18) {
    if (c.earExposed && c.bangsCoverage < 0.26) return 'halfUpWaves';
    if (c.bangsCoverage >= 0.30 && c.waveAmplitude >= 0.38) return 'shag';
    if (c.waveAmplitude >= 0.44) return 'mediumWavy';
    return 'lob';
  }
  // 3. Voluminous rounded curly/afro crown halo
  if (c.crownLiftM >= 0.0185 && c.templeVolumeM >= 0.017 && c.waveAmplitude >= 0.30) {
    return 'afro';
  }
  // 4. Sculpted updos (bun / lowbun / ponytail silhouette behind exposed ear)
  if (c.backVolumeM >= 0.019 && c.earExposed && c.sex < 0.48) {
    if (c.backLengthRatio >= 0.15) return 'ponytail';
    return c.crownLiftM >= 0.015 ? 'bun' : 'lowbun';
  }
  // 5. Chin-to-collar framing styles
  if (c.neckHairWidthFrac > 0.38 && c.neckHairMatchesCrown) return 'lob';
  if (c.crownWidthFrac > 0.34 && c.sex < 0.48) return 'bob';
  // 6. Ultra-short / bald / buzz
  if (c.crownNonSkinCount < 10 && c.crownLiftM <= 0.008) return 'bald';
  if (c.crownLiftM <= 0.0082 && c.templeVolumeM <= 0.008) return 'buzz';
  // 7. Textured top / quiff / curly top with tapered sides
  if (c.crownLiftM >= 0.0155 && c.templeVolumeM <= 0.010) {
    return c.crownStdDev > 28 ? 'curlytop' : 'quiff';
  }
  // 8. Clean side-parted or faded short cuts
  if (Math.abs(c.partPosition) >= 0.24 && c.templeVolumeM <= 0.010) return 'sidepart';
  if (c.sex < 0.42) return 'pixie';
  if (c.templeVolumeM <= 0.0085 && c.crownLiftM >= 0.011) return 'lowfade';
  return 'crew';
}

/**
 * Perform full multi-view anthropometric, color, hair, garment-layer, and 2D rig measurement
 * across all available panels (turnaround sheet + head sheet + portrait + flat-lay + video views).
 */
export function measureMultiViewCharacter(
  panels: SheetPanel[],
  baseDoc: PlajahCharacterDoc,
  depthField?: { depth: Float32Array; width: number; height: number } | null,
): MultiViewCharacterMeasurement {
  const fullFront = panels.find((p) => p.role === 'front' && !p.isHeadCloseUp)
    ?? panels.find((p) => p.role === 'front')
    ?? panels.find((p) => !p.isHeadCloseUp)
    ?? panels[0];
  const profilePanel = panels.find((p) => p.role === 'profile' && !p.isHeadCloseUp)
    ?? panels.find((p) => p.role === 'profile');
  const backPanel = panels.find((p) => p.role === 'back' && !p.isHeadCloseUp)
    ?? panels.find((p) => p.role === 'back');
  const headPanel = panels.find((p) => p.role === 'headFront')
    ?? panels.find((p) => p.isHeadCloseUp)
    ?? fullFront;
  const headProfile = panels.find((p) => p.role === 'headProfile');

  const viewsUsed = [...new Set(panels.map((p) => p.role).filter((r) => r !== 'unknown'))];

  const fProf = measureSilhouetteProfile32(fullFront.mask, fullFront.rgba.width, fullFront.rgba.height);
  const pProf = profilePanel
    ? measureSilhouetteProfile32(profilePanel.mask, profilePanel.rgba.width, profilePanel.rgba.height)
    : null;

  const avgSlice = (prof: number[], a: number, b: number) => {
    let s = 0, c = 0;
    for (let i = a; i <= b; i++) if (prof[i] > 0) { s += prof[i]; c++; }
    return c ? s / c : 0.12;
  };

  // Measure center-run torso width so hanging arms beside the waist/hips in natural standing poses
  // do not inflate chestW / waistW / hipW or push slim characters toward mass=0.92.
  const measureCenterRunWidth = (mask: Uint8Array, W: number, H: number, minX: number, maxX: number, minY: number, maxY: number, s0: number, s1: number): number => {
    const subH = Math.max(1, maxY - minY + 1);
    const midX = Math.round((minX + maxX) * 0.5);
    const searchRad = Math.max(2, Math.round((maxX - minX + 1) * 0.08));
    let wSum = 0, rows = 0;
    const y0 = clamp(Math.floor(minY + (s0 / 32) * subH), 0, H - 1);
    const y1 = clamp(Math.floor(minY + ((s1 + 1) / 32) * subH), y0, H - 1);
    for (let y = y0; y <= y1; y++) {
      const row = y * W;
      let seed = -1;
      for (let d = 0; d <= searchRad; d++) {
        if (midX + d <= maxX && mask[row + midX + d]) { seed = midX + d; break; }
        if (midX - d >= minX && mask[row + midX - d]) { seed = midX - d; break; }
      }
      if (seed < 0) continue;
      let l = seed, r = seed;
      while (l > minX && mask[row + l - 1]) l--;
      while (r < maxX && mask[row + r + 1]) r++;
      wSum += (r - l + 1) / subH;
      rows++;
    }
    return rows ? wSum / rows : 0;
  };

  // True anatomical 32-slice map (0 = crown, 31 = soles):
  //   head: 1..3 | neck: 4..5 | shoulders: 6..7 | chest/bust: 8..10
  //   natural waist: 11..13 | pelvis/hips/glutes: 14..17 | thighs: 19..22 | calves: 24..28
  const headW = avgSlice(fProf.profile, 1, 3);
  const shoulderW = avgSlice(fProf.profile, 6, 7);
  const chestW = measureCenterRunWidth(fullFront.mask, fullFront.rgba.width, fullFront.rgba.height, fProf.minX, fProf.maxX, fProf.minY, fProf.maxY, 8, 10)
    || avgSlice(fProf.profile, 8, 10);
  // Check both Front and Back center-runs at natural waist (slices 11..13): back views often expose
  // clean arm-to-waist background gaps even when front blazer fronts/sleeves visually touch!
  const frontWaistRun = measureCenterRunWidth(fullFront.mask, fullFront.rgba.width, fullFront.rgba.height, fProf.minX, fProf.maxX, fProf.minY, fProf.maxY, 11, 13)
    || avgSlice(fProf.profile, 11, 13);
  const bProf = backPanel ? measureSilhouetteProfile32(backPanel.mask, backPanel.rgba.width, backPanel.rgba.height) : null;
  const backWaistRun = backPanel && bProf
    ? measureCenterRunWidth(backPanel.mask, backPanel.rgba.width, backPanel.rgba.height, bProf.minX, bProf.maxX, bProf.minY, bProf.maxY, 11, 13)
    : 0;
  const waistW = backWaistRun > 0.07 ? Math.min(frontWaistRun, backWaistRun) : frontWaistRun;

  const hipCenterF = measureCenterRunWidth(fullFront.mask, fullFront.rgba.width, fullFront.rgba.height, fProf.minX, fProf.maxX, fProf.minY, fProf.maxY, 15, 18);
  const hipCenterB = backPanel && bProf
    ? measureCenterRunWidth(backPanel.mask, backPanel.rgba.width, backPanel.rgba.height, bProf.minX, bProf.maxX, bProf.minY, bProf.maxY, 15, 18)
    : 0;
  const hipCenterW = hipCenterB > 0.08 ? Math.min(hipCenterF || hipCenterB, hipCenterB) : hipCenterF;
  // Below fingertips (slices 19..20, guaranteed clear of hanging hands at slices 16..18) gives true unoccluded hip/upper-thigh breadth
  const lowerHipClearW = avgSlice(fProf.profile, 19, 20);
  const thighTopW = fProf.profile[20] > 0 ? fProf.profile[20] : lowerHipClearW;
  const hipW = hipCenterW > 0.08 && hipCenterW < shoulderW * 0.92
    ? hipCenterW
    : Math.max(0.14, Math.min(avgSlice(fProf.profile, 15, 18), Math.max(thighTopW * 1.08, lowerHipClearW * 0.96)));
  const thighW = avgSlice(fProf.profile, 20, 22);
  const calfW = avgSlice(fProf.profile, 25, 28);

  const shoulderToWaist = shoulderW / Math.max(0.06, waistW);
  const hipToWaist = hipW / Math.max(0.06, waistW);

  // Side profile depths on the true anatomical slices (8..10 bust/chest, 11..12 natural waist, 14..16 pelvis/glutes, 19..22 thighs, 25..28 calves)
  const profChestD = pProf
    ? (measureCenterRunWidth(profilePanel!.mask, profilePanel!.rgba.width, profilePanel!.rgba.height, pProf.minX, pProf.maxX, pProf.minY, pProf.maxY, 8, 10) || avgSlice(pProf.profile, 8, 10))
    : null;
  const profWaistD = pProf
    ? (measureCenterRunWidth(profilePanel!.mask, profilePanel!.rgba.width, profilePanel!.rgba.height, pProf.minX, pProf.maxX, pProf.minY, pProf.maxY, 11, 12) || avgSlice(pProf.profile, 11, 12))
    : null;
  const profHipD = pProf
    ? (measureCenterRunWidth(profilePanel!.mask, profilePanel!.rgba.width, profilePanel!.rgba.height, pProf.minX, pProf.maxX, pProf.minY, pProf.maxY, 14, 16) || avgSlice(pProf.profile, 14, 16))
    : null;
  const profThighD = pProf ? avgSlice(pProf.profile, 19, 22) : null;
  const profCalfD = pProf ? avgSlice(pProf.profile, 25, 28) : null;
  const chestDepthRatio = profChestD != null ? profChestD / Math.max(0.06, chestW) : null;
  const waistDepthRatio = profWaistD != null ? profWaistD / Math.max(0.06, waistW) : null;

  // Estimate head-to-height ratio (standard adult ~0.132 = 7.6 heads tall; stylized ~0.16..0.22).
  // Shoulder-length hair widens raw silhouette slices 4..5, so locate the sharp shoulder-onset jump
  // (where silhouette widens ≥1.24× from neck to deltoids) to recover the true chin/neck line reliably!
  let neckRow = 4.2;
  let minNeckW = Infinity;
  for (let i = 3; i <= 6; i++) {
    if (fProf.profile[i] > 0 && fProf.profile[i] < minNeckW) {
      minNeckW = fProf.profile[i];
      neckRow = i;
    }
  }
  let shoulderOnsetRow = -1;
  for (let i = 4; i <= 7; i++) {
    if (fProf.profile[i - 1] > 0.05 && fProf.profile[i] / fProf.profile[i - 1] >= 1.24 && fProf.profile[i] >= 0.19) {
      shoulderOnsetRow = i;
      break;
    }
  }
  const effectiveNeckRow = shoulderOnsetRow >= 5
    ? Math.max(neckRow, shoulderOnsetRow - 1.75)
    : neckRow;
  const headToHeightRatio = clamp((effectiveNeckRow + 0.35) / 32, 0.105, 0.25);

  // Measure bare-skin neck width (excludes flanking shoulder-length hair so long hair never inflates `neckWidth`!)
  let bareNeckSkinW = minNeckW;
  {
    const { width: fW, height: fH, data: fData } = fullFront.rgba;
    const fSubH = Math.max(1, fProf.maxY - fProf.minY + 1);
    const ny0 = clamp(Math.floor(fProf.minY + 0.135 * fSubH), 0, fH - 1);
    const ny1 = clamp(Math.floor(fProf.minY + 0.175 * fSubH), ny0, fH - 1);
    let swSum = 0, swRows = 0;
    for (let y = ny0; y <= ny1; y++) {
      let lx = fW, rx = -1;
      for (let x = fProf.minX; x <= fProf.maxX; x++) {
        const idx = y * fW + x;
        if (!fullFront.mask[idx]) continue;
        const o = idx * 4;
        if (isSkinPixel(fData[o], fData[o + 1], fData[o + 2])) {
          if (x < lx) lx = x;
          if (x > rx) rx = x;
        }
      }
      if (rx > lx + 2) { swSum += (rx - lx + 1) / fSubH; swRows++; }
    }
    if (swRows >= 2) bareNeckSkinW = swSum / swRows;
  }

  // Detect hanging sleeves bridging across waist/hips in dark outerwear:
  // when waistW is nearly as wide as shoulders while legs/profile are slim, sleeves merged with the torso mask!
  const slimLegs = (profThighD != null ? profThighD < 0.118 : thighW < 0.195) && (profCalfD != null ? profCalfD < 0.095 : calfW < 0.165);
  const sleevesMergedAtWaist = waistW > shoulderW * 0.86 && (slimLegs || (profWaistD != null && profWaistD < 0.175));
  const effWaistW = sleevesMergedAtWaist
    ? clamp(Math.min(thighW * 0.88, (profWaistD ?? 0.15) * 0.96), 0.125, shoulderW * 0.68)
    : slimLegs
      ? Math.min(waistW, thighW * 0.96 + 0.012, shoulderW * 0.78)
      : Math.min(waistW, shoulderW * 0.94);
  const effHipW = sleevesMergedAtWaist
    ? clamp(Math.max(thighW * 1.07, thighTopW * 1.04, (profHipD ?? 0.17) * 1.05), 0.158, shoulderW * 0.88)
    : slimLegs
      ? Math.min(hipW, Math.max(thighW * 1.10, thighTopW * 1.06))
      : hipW;
  const effShoulderToWaist = shoulderW / Math.max(0.06, effWaistW);
  const effHipToWaist = effHipW / Math.max(0.06, effWaistW);

  // Multi-cue continuous body-frame (`sex`: 0 = feminine .. 1 = masculine) fusing BOTH front & profile anatomy:
  //   • Pelvis/glute depth curve over natural waist (`profHipD / profWaistD > 1.07` strongly indicates female pelvis)
  //   • Bust curve over natural waist (`profChestD / profWaistD > 1.02` with slim frame)
  //   • Slender calves/thighs/neck skin relative to height (`profCalfD`, `bareNeckSkinW`)
  //   • Front hip-to-shoulder & shoulder-to-waist taper (using sleeve-corrected `effWaistW` & `effHipW`)
  const waistVsChestDepth = (profWaistD != null && profChestD != null) ? (profWaistD / Math.max(0.06, profChestD)) : null;
  const hipVsWaistDepth = (profHipD != null && profWaistD != null) ? (profHipD / Math.max(0.06, profWaistD)) : null;
  const pelvisCurveFemale = hipVsWaistDepth != null ? clamp((hipVsWaistDepth - 1.03) * 4.2, -0.30, 0.45) : 0;
  const bustCurveFemale = waistVsChestDepth != null ? clamp((0.99 - waistVsChestDepth) * 2.5, -0.20, 0.25) : 0;
  const slenderLimbFemale = profCalfD != null ? clamp((0.095 - profCalfD) * 12.0, -0.25, 0.25) : 0;
  const neckSlenderFemale = clamp((0.072 - bareNeckSkinW) * 6.0, -0.18, 0.18);
  const rawFrameSex = 0.48 + (effShoulderToWaist - effHipToWaist) * 0.42 - (effHipW / Math.max(0.08, shoulderW) - 0.72) * 0.90;
  const sex = clamp(rawFrameSex - pelvisCurveFemale - bustCurveFemale - slenderLimbFemale - neckSlenderFemale, 0.04, 0.96);

  // Calibrated body mass & muscle: gate athletic deltoid/lat muscle by actual shoulder width & limb thickness
  // so slender narrow-waisted builds (`shoulderW ~ 0.25, legSlenderness ~ 0.09`) stay sleek (~0.27) rather than bulky!
  const legSlenderness = profThighD != null ? (profThighD * 0.55 + (profCalfD ?? 0.085) * 0.45) : (thighW * 0.5 + calfW * 0.5) * 0.60;
  const girthSignal = profWaistD != null
    ? (effWaistW * 0.35 + profWaistD * 0.45 + legSlenderness * 1.05)
    : (effWaistW * 0.72 + legSlenderness * 0.85);
  const mass = clamp(0.16 + (girthSignal - 0.175) * 2.4, 0.12, 0.92);
  const broadShoulderBonus = Math.max(0, shoulderW - 0.258) * 4.2;
  const taperMuscleBonus = shoulderW > 0.262
    ? Math.max(0, effShoulderToWaist - 1.38) * 0.42
    : Math.max(0, effShoulderToWaist - 1.56) * 0.18;
  const limbMuscleBonus = Math.max(0, legSlenderness - 0.096) * 3.8;
  const muscle = clamp(0.24 + broadShoulderBonus + taperMuscleBonus + limbMuscleBonus + Math.max(0, (chestDepthRatio ?? 0.65) - 0.68) * 0.45, 0.16, 0.94);
  const height = clamp(0.5 + (0.144 - headToHeightRatio) * 5.0, 0.15, 0.92);
  const proportions = clamp(0.5 + (0.144 - headToHeightRatio) * 3.2, 0.15, 0.95);

  const inferredSliders: Record<string, number> = {
    ...baseDoc.anatomy.sliders,
    sex: Math.round(sex * 100) / 100,
    mass: Math.round(mass * 100) / 100,
    muscle: Math.round(muscle * 100) / 100,
    height: Math.round(height * 100) / 100,
    proportions: Math.round(proportions * 100) / 100,
  };

  // Full anatomical body sculpt channels (MakeHuman bodyContract targets in `playkit/avatar/sculpt.ts`)
  const inferredSculpt: Record<string, number> = {
    ...baseDoc.anatomy.sculpt,
    shoulders: Math.round(clamp((shoulderW - 0.266) * 4.2, -0.55, 0.55) * 100) / 100,
    chest: profChestD != null
      ? Math.round(clamp((profChestD - 0.158) * 3.8, -0.35, 0.45) * 100) / 100
      : Math.round(clamp((chestW - 0.195) * 3.5, -0.35, 0.40) * 100) / 100,
    waist: Math.round(clamp((effWaistW - 0.168) * 5.2, -0.50, 0.50) * 100) / 100,
    hips: Math.round(clamp((effHipW - 0.190) * 4.5, -0.45, 0.50) * 100) / 100,
    vShape: Math.round(clamp((effShoulderToWaist - 1.54) * 0.48, -0.30, 0.40) * 100) / 100,
    belly: waistVsChestDepth != null
      ? Math.round(clamp((waistVsChestDepth - 1.00) * 2.4, -0.32, 0.55) * 100) / 100
      : 0,
    glutes: hipVsWaistDepth != null
      ? Math.round(clamp((hipVsWaistDepth - 1.07) * 1.7, -0.25, 0.40) * 100) / 100
      : 0,
    upperArms: Math.round(clamp((legSlenderness - 0.105) * 5.0, -0.30, 0.35) * 100) / 100,
    thighs: Math.round(clamp(((profThighD != null ? profThighD : thighW * 0.62) - 0.108) * 6.5, -0.40, 0.45) * 100) / 100,
    calves: Math.round(clamp(((profCalfD != null ? profCalfD : calfW * 0.58) - 0.086) * 7.5, -0.35, 0.45) * 100) / 100,
    neckWidth: Number.isFinite(bareNeckSkinW) ? Math.round(clamp((bareNeckSkinW - 0.070) * 6.5, -0.35, 0.35) * 100) / 100 : 0,
  };

  // Sample skin & hair from the highest-detail head panel (preferring headFront when available!)
  const hm = measureMaskBbox(headPanel.mask, headPanel.rgba.width, headPanel.rgba.height);
  const faceBand = headPanel.isHeadCloseUp
    ? sampleRegionStats(headPanel.rgba, headPanel.mask, hm.minX, hm.maxX, hm.minY, hm.maxY, 0.22, 0.50, 0.34, 0.66)
    : sampleRegionStats(headPanel.rgba, headPanel.mask, hm.minX, hm.maxX, hm.minY, hm.maxY, 0.05, 0.13, 0.35, 0.65);
  const hairCrownBand = headPanel.isHeadCloseUp
    ? sampleRegionStats(headPanel.rgba, headPanel.mask, hm.minX, hm.maxX, hm.minY, hm.maxY, 0.02, 0.18, 0.25, 0.75)
    : sampleRegionStats(headPanel.rgba, headPanel.mask, hm.minX, hm.maxX, hm.minY, hm.maxY, 0.00, 0.06, 0.28, 0.72);
  const eyeBand = headPanel.isHeadCloseUp
    ? sampleRegionStats(headPanel.rgba, headPanel.mask, hm.minX, hm.maxX, hm.minY, hm.maxY, 0.27, 0.36, 0.34, 0.66)
    : sampleRegionStats(headPanel.rgba, headPanel.mask, hm.minX, hm.maxX, hm.minY, hm.maxY, 0.06, 0.10, 0.36, 0.64);

  // Sample lit skin tone using the upper-mid luminance band (60th–88th percentile) so dark eye/nose/cheek
  // shadows on studio portraits do not artificially darken the avatar's base skin tone.
  const sampleLitFaceSkin = (): [number, number, number] | null => {
    const { width: W, height: H, data } = headPanel.rgba;
    const subW = Math.max(1, hm.maxX - hm.minX + 1);
    const subH = Math.max(1, hm.maxY - hm.minY + 1);
    const [v0, v1, u0, u1] = headPanel.isHeadCloseUp ? [0.22, 0.52, 0.34, 0.66] : [0.05, 0.13, 0.35, 0.65];
    const y0 = clamp(Math.floor(hm.minY + v0 * subH), 0, H - 1);
    const y1 = clamp(Math.floor(hm.minY + v1 * subH), y0, H - 1);
    const x0 = clamp(Math.floor(hm.minX + u0 * subW), 0, W - 1);
    const x1 = clamp(Math.floor(hm.minX + u1 * subW), x0, W - 1);
    const samples: Array<[number, number, number, number]> = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = y * W + x;
        if (!headPanel.mask[idx]) continue;
        const o = idx * 4;
        const r = data[o], g = data[o + 1], b = data[o + 2];
        if (!isSkinPixel(r, g, b)) continue;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        samples.push([lum, r, g, b]);
      }
    }
    if (samples.length < 12) return null;
    samples.sort((a, b) => a[0] - b[0]);
    const lo = Math.floor(samples.length * 0.60);
    const hi = Math.max(lo + 1, Math.floor(samples.length * 0.88));
    let rs = 0, gs = 0, bs = 0, n = 0;
    for (let i = lo; i < hi; i++) { rs += samples[i][1]; gs += samples[i][2]; bs += samples[i][3]; n++; }
    return [rs / n, gs / n, bs / n];
  };
  const litSkin = sampleLitFaceSkin();
  const skinR = litSkin ? litSkin[0] : (faceBand.skinCount >= 6 ? faceBand.skinR : faceBand.r);
  const skinG = litSkin ? litSkin[1] : (faceBand.skinCount >= 6 ? faceBand.skinG : faceBand.g);
  const skinB = litSkin ? litSkin[2] : (faceBand.skinCount >= 6 ? faceBand.skinB : faceBand.b);
  const skinHex = faceBand.count > 6 ? rgbToHex(skinR, skinG, skinB) : baseDoc.anatomy.skin;
  const skinLab = rgbToLab(skinR, skinG, skinB);

  const hairR = hairCrownBand.nonSkinCount >= 6 ? hairCrownBand.nonSkinR : hairCrownBand.r;
  const hairG = hairCrownBand.nonSkinCount >= 6 ? hairCrownBand.nonSkinG : hairCrownBand.g;
  const hairB = hairCrownBand.nonSkinCount >= 6 ? hairCrownBand.nonSkinB : hairCrownBand.b;
  const hairHex = hairCrownBand.count > 6 ? rgbToHex(hairR, hairG, hairB) : baseDoc.hair.color;
  const hairLab = rgbToLab(hairR, hairG, hairB);

  // Iris color from non-skin darker pixels in the eye band (clamped to realistic iris luminance)
  const irisHex = eyeBand.nonSkinCount >= 4
    ? rgbToHex(clamp(eyeBand.nonSkinR * 0.75, 24, 155), clamp(eyeBand.nonSkinG * 0.72, 18, 145), clamp(eyeBand.nonSkinB * 0.72, 16, 150))
    : baseDoc.anatomy.iris;

  // Two-layer garment analysis (outer jacket/blazer sleeves+shoulders vs inner chest shell/shirt)
  // runs BEFORE back-hair scanning so dark hair over a dark charcoal blazer stops cleanly at the
  // outer garment color boundary. Sample non-face-skin pixels against the character's OWN measured
  // `skinLab` so cream/ivory/beige inner tops (like Rhea's cream knit shell) aren't dropped as skin!
  const sampleGarmentBand = (v0: number, v1: number, u0: number, u1: number, litQuartile = false) => {
    const { width: W, height: H, data } = fullFront.rgba;
    const subW = Math.max(1, fProf.maxX - fProf.minX + 1);
    const subH = Math.max(1, fProf.maxY - fProf.minY + 1);
    const y0 = clamp(Math.floor(fProf.minY + v0 * subH), 0, H - 1);
    const y1 = clamp(Math.floor(fProf.minY + v1 * subH), y0, H - 1);
    const x0 = clamp(Math.floor(fProf.minX + u0 * subW), 0, W - 1);
    const x1 = clamp(Math.floor(fProf.minX + u1 * subW), x0, W - 1);
    let rSum = 0, gSum = 0, bSum = 0, lSum = 0, lSq = 0, cnt = 0;
    const litSamples: Array<[number, number, number, number]> = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = y * W + x;
        if (!fullFront.mask[idx]) continue;
        const o = idx * 4;
        const r = data[o], g = data[o + 1], b = data[o + 2];
        if (deltaE76(rgbToLab(r, g, b), skinLab) < 12) continue;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        rSum += r; gSum += g; bSum += b;
        lSum += lum; lSq += lum * lum; cnt++;
        if (litQuartile) litSamples.push([lum, r, g, b]);
      }
    }
    const n = Math.max(1, cnt);
    const meanL = lSum / n;
    let outR = rSum / n, outG = gSum / n, outB = bSum / n;
    if (litQuartile && litSamples.length >= 10) {
      litSamples.sort((a, b) => a[0] - b[0]);
      const lo = Math.floor(litSamples.length * 0.55);
      const hi = Math.max(lo + 1, Math.floor(litSamples.length * 0.88));
      let lr = 0, lg = 0, lb = 0, ln = 0;
      for (let i = lo; i < hi; i++) { lr += litSamples[i][1]; lg += litSamples[i][2]; lb += litSamples[i][3]; ln++; }
      outR = lr / ln; outG = lg / ln; outB = lb / ln;
    }
    return {
      r: outR, g: outG, b: outB,
      stdDev: Math.sqrt(Math.max(0, lSq / n - meanL * meanL)),
      count: cnt,
    };
  };

  const outerLeft = sampleGarmentBand(0.21, 0.42, 0.12, 0.36);
  const outerRight = sampleGarmentBand(0.21, 0.42, 0.64, 0.88);
  // Narrow upper-chest V-neck opening (`v: 0.21..0.31, u: 0.44..0.56`) with lit-band sampling avoids lapel shadow darkening
  const innerChest = sampleGarmentBand(0.21, 0.31, 0.44, 0.56, true);
  const fullTop = sampleGarmentBand(0.20, 0.42, 0.12, 0.88);
  const legBand = sampleRegionStats(fullFront.rgba, fullFront.mask, fProf.minX, fProf.maxX, fProf.minY, fProf.maxY, 0.60, 0.87, 0.10, 0.90);
  const shoeBand = sampleRegionStats(fullFront.rgba, fullFront.mask, fProf.minX, fProf.maxX, fProf.minY, fProf.maxY, 0.91, 0.99, 0.15, 0.85);

  const outerCount = outerLeft.count + outerRight.count;
  const oR = outerCount > 8 ? (outerLeft.r * outerLeft.count + outerRight.r * outerRight.count) / outerCount : fullTop.r;
  const oG = outerCount > 8 ? (outerLeft.g * outerLeft.count + outerRight.g * outerRight.count) / outerCount : fullTop.g;
  const oB = outerCount > 8 ? (outerLeft.b * outerLeft.count + outerRight.b * outerRight.count) / outerCount : fullTop.b;
  const outerStd = (outerLeft.stdDev + outerRight.stdDev) * 0.5;

  const iR = innerChest.count > 6 ? innerChest.r : fullTop.r;
  const iG = innerChest.count > 6 ? innerChest.g : fullTop.g;
  const iB = innerChest.count > 6 ? innerChest.b : fullTop.b;

  const outerLab = rgbToLab(oR, oG, oB);
  const innerLab = rgbToLab(iR, iG, iB);
  const legLab = rgbToLab(legBand.nonSkinR, legBand.nonSkinG, legBand.nonSkinB);
  const outerInnerDeltaE = Math.round(deltaE76(outerLab, innerLab) * 10) / 10;
  const hasOuterLayer = outerInnerDeltaE >= 16 && innerChest.count >= 6 && outerCount >= 12;

  // Hair volume & length from back + profile + front panels (contiguous from crown, stopping at outer garment!)
  let hairBackLengthRatio = 0.12;
  if (backPanel) {
    const bm = measureMaskBbox(backPanel.mask, backPanel.rgba.width, backPanel.rgba.height);
    // Measure back-crown hair AND mid-back garment on the SAME back panel so lighting matches, and weight
    // chromaticity (a*, b*) over shadow luminance (L*) to separate dark warm brown hair from cool charcoal jackets.
    const backCrown = sampleRegionStats(backPanel.rgba, backPanel.mask, bm.minX, bm.maxX, bm.minY, bm.maxY, 0.03, 0.12, 0.34, 0.66);
    const backTorso = sampleRegionStats(backPanel.rgba, backPanel.mask, bm.minX, bm.maxX, bm.minY, bm.maxY, 0.36, 0.46, 0.32, 0.68);
    const backHairLab = backCrown.count >= 6 ? rgbToLab(backCrown.r, backCrown.g, backCrown.b) : hairLab;
    const backTorsoLab = backTorso.count >= 6 ? rgbToLab(backTorso.r, backTorso.g, backTorso.b) : outerLab;
    const chromaWeightedLabDist = (a: [number, number, number], b: [number, number, number]) =>
      Math.hypot((a[0] - b[0]) * 0.42, (a[1] - b[1]) * 1.6, (a[2] - b[2]) * 1.6);
    const hairVsTorsoW = chromaWeightedLabDist(backHairLab, backTorsoLab);
    let lowestHairV = 0.08;
    let missStreak = 0;
    for (let step = 5; step <= 42; step++) {
      const v = step / 100;
      const bStat = sampleRegionStats(backPanel.rgba, backPanel.mask, bm.minX, bm.maxX, bm.minY, bm.maxY, v, v + 0.02, 0.36, 0.64);
      if (bStat.count > 4) {
        const bLab = rgbToLab(bStat.r, bStat.g, bStat.b);
        const dHairW = chromaWeightedLabDist(bLab, backHairLab);
        const dTorsoW = chromaWeightedLabDist(bLab, backTorsoLab);
        const dHairRaw = deltaE76(bLab, backHairLab);
        const isHairRow = hairVsTorsoW >= 4.0
          ? (dHairRaw < 28 && dHairW < dTorsoW)
          : (dHairRaw < 14);
        if (isHairRow) {
          lowestHairV = v;
          missStreak = 0;
        } else if (v >= 0.14) {
          missStreak++;
          if (missStreak >= 2) break;
        }
      }
    }
    hairBackLengthRatio = Math.round(lowestHairV * 100) / 100;
  }
  const neckHairFront = sampleRegionStats(fullFront.rgba, fullFront.mask, fProf.minX, fProf.maxX, fProf.minY, fProf.maxY, 0.09, 0.18, 0.25, 0.75);
  const hairCrownLiftRatio = headProfile
    ? Math.round(clamp(headProfile.subjectBbox[2] * 0.16, 0.02, 0.14) * 100) / 100
    : Math.round(clamp(hairCrownBand.avgWidthOfSubW * 0.12, 0.02, 0.12) * 100) / 100;

  // ── Continuous Sheet-Driven AAA Hair Grooming Profile (`HairSheetProfile` v2) ──────────────────────────
  // Measure part position, crown loft profile (`crownProfileMm`), ear exposure (`earExposed`), temple volume,
  // back gather volume, left/right/back drop lengths, bangs coverage, wave ripple, and root/mid/tip melanin!
  let partPosition = 0.06;
  let crownLiftM = 0.011;
  let templeVolumeM = 0.009;
  let backVolumeM = 0.014;
  let bangsCoverage = 0.0;
  let leftLengthRatio = hairBackLengthRatio;
  let rightLengthRatio = hairBackLengthRatio;
  let waveAmplitude = 0.36;
  let waveFrequency = 2.5;
  let rootHex = hairHex;
  let midHex = hairHex;
  let tipHex = hairHex;
  let earExposed = false;
  let crownProfileMm: [number, number, number, number] = [4.5, 11.0, 12.5, 8.5];
  let gatherHeightRatio = 0.58;
  let shoulderWidthRatio = 1.05;

  {
    const { width: hW, height: hH, data: hData } = headPanel.rgba;
    const hSubW = Math.max(1, hm.maxX - hm.minX + 1);
    const hSubH = Math.max(1, hm.maxY - hm.minY + 1);
    const faceTopV = headPanel.isHeadCloseUp ? 0.04 : 0.00;
    const faceBotV = headPanel.isHeadCloseUp ? 0.56 : 0.15;
    let skinMinY = hH, skinMinX = hW, skinMaxX = -1;
    const yScan0 = clamp(Math.floor(hm.minY + faceTopV * hSubH), 0, hH - 1);
    const yScan1 = clamp(Math.floor(hm.minY + faceBotV * hSubH), yScan0, hH - 1);
    for (let y = yScan0; y <= yScan1; y++) {
      for (let x = hm.minX; x <= hm.maxX; x++) {
        const idx = y * hW + x;
        if (!headPanel.mask[idx]) continue;
        const o = idx * 4;
        if (isSkinPixel(hData[o], hData[o + 1], hData[o + 2])) {
          if (y < skinMinY) skinMinY = y;
          if (x < skinMinX) skinMinX = x;
          if (x > skinMaxX) skinMaxX = x;
        }
      }
    }
    const faceW = Math.max(8, skinMaxX - skinMinX + 1);
    const faceH = Math.max(8, yScan1 - skinMinY + 1);
    if (skinMinY < hH && skinMaxX > skinMinX) {
      // Crown lift: true hair height sitting directly above top of bare forehead skin, anatomically bounded
      // (a standard sleek hair crown rises ~8-14 mm above the skull dome; voluminous hair 15-22 mm)
      const crownPx = Math.max(0, skinMinY - hm.minY);
      const rawLiftMm = clamp((crownPx / faceH) * 58, 6.5, 22.0);
      crownLiftM = Math.round((rawLiftMm / 1000) * 1000) / 1000;

      // Temple volume: hair extending horizontally outside cheeks strictly at temple/eye height (not shoulders!)
      let templeMinX = hW, templeMaxX = -1;
      const tY0 = clamp(Math.floor(skinMinY + faceH * 0.08), 0, hH - 1);
      const tY1 = clamp(Math.floor(skinMinY + faceH * 0.44), tY0, hH - 1);
      for (let y = tY0; y <= tY1; y++) {
        for (let x = hm.minX; x <= hm.maxX; x++) {
          if (!headPanel.mask[y * hW + x]) continue;
          if (x < templeMinX) templeMinX = x;
          if (x > templeMaxX) templeMaxX = x;
        }
      }
      const templeRowW = templeMaxX > templeMinX ? (templeMaxX - templeMinX + 1) : faceW;
      const templeSpanPx = Math.max(0, (templeRowW - faceW) * 0.5);
      templeVolumeM = Math.round(clamp((templeSpanPx / faceW) * 0.048, 0.006, 0.026) * 1000) / 1000;

      // Bangs coverage: scan the central forehead strip (excluding curved temple corners) below the top hairline
      const bY0 = clamp(Math.floor(skinMinY + faceH * 0.08), 0, hH - 1);
      const bY1 = clamp(Math.floor(skinMinY + faceH * 0.28), bY0, hH - 1);
      const bX0 = clamp(Math.floor(skinMinX + faceW * 0.24), 0, hW - 1);
      const bX1 = clamp(Math.floor(skinMaxX - faceW * 0.24), bX0, hW - 1);
      let hairInBrow = 0, totalInBrow = 0;
      for (let y = bY0; y <= bY1; y++) {
        for (let x = bX0; x <= bX1; x++) {
          const idx = y * hW + x;
          if (!headPanel.mask[idx]) continue;
          totalInBrow++;
          const o = idx * 4;
          if (!isSkinPixel(hData[o], hData[o + 1], hData[o + 2]) && deltaE76(rgbToLab(hData[o], hData[o + 1], hData[o + 2]), hairLab) < 26) {
            hairInBrow++;
          }
        }
      }
      bangsCoverage = Math.round(clamp(hairInBrow / Math.max(1, totalInBrow), 0, 1) * 100) / 100;

      // Part position: find horizontal column along the upper hairline with deepest bright skin notch
      let bestPartU = 0.52, bestSkinHeight = hH;
      const cols = 15;
      for (let c = 0; c < cols; c++) {
        const uFrac = 0.20 + (c / (cols - 1)) * 0.60;
        const x = clamp(Math.floor(skinMinX + uFrac * faceW), 0, hW - 1);
        for (let y = hm.minY; y <= Math.min(hH - 1, skinMinY + Math.floor(faceH * 0.35)); y++) {
          const idx = y * hW + x;
          if (!headPanel.mask[idx]) continue;
          const o = idx * 4;
          if (isSkinPixel(hData[o], hData[o + 1], hData[o + 2])) {
            if (y < bestSkinHeight) { bestSkinHeight = y; bestPartU = uFrac; }
            break;
          }
        }
      }
      partPosition = Math.round(clamp((bestPartU - 0.5) * 1.6, -0.75, 0.75) * 100) / 100;

      // Measure lower-neck shoulder flare width relative to face width (when hair peeks beside lower neck!)
      const neckY0 = clamp(Math.floor(skinMinY + faceH * 0.78), 0, hH - 1);
      const neckY1 = clamp(Math.floor(skinMinY + faceH * 1.10), neckY0, hH - 1);
      let neckMinX = hW, neckMaxX = -1;
      for (let y = neckY0; y <= neckY1; y++) {
        for (let x = hm.minX; x <= hm.maxX; x++) {
          if (!headPanel.mask[y * hW + x]) continue;
          const o = (y * hW + x) * 4;
          if (!isSkinPixel(hData[o], hData[o + 1], hData[o + 2]) && deltaE76(rgbToLab(hData[o], hData[o + 1], hData[o + 2]), hairLab) < 28) {
            if (x < neckMinX) neckMinX = x;
            if (x > neckMaxX) neckMaxX = x;
          }
        }
      }
      if (neckMaxX > neckMinX) {
        shoulderWidthRatio = Math.round(clamp((neckMaxX - neckMinX + 1) / Math.max(1, faceW) * 0.78, 0.88, 1.38) * 100) / 100;
      }
    }

    // Measure ear exposure & exact 4-point crown loft profile directly from `headProfile` (and `headThreeQuarter`)!
    const head3Q = panels.find((p) => p.role === 'headThreeQuarter');
    if (headProfile) {
      const { width: pW, height: pH, data: pData } = headProfile.rgba;
      const pm = measureMaskBbox(headProfile.mask, pW, pH);
      const pSubW = Math.max(1, pm.maxX - pm.minX + 1);
      const pSubH = Math.max(1, pm.maxY - pm.minY + 1);
      const profAspect = pSubW / pSubH;
      backVolumeM = Math.round(clamp(0.011 + Math.max(0, profAspect - 0.62) * 0.026, 0.010, 0.024) * 1000) / 1000;

      // Determine which side is the anterior face vs back of head on `headProfile`
      let leftSkin = 0, rightSkin = 0;
      const midPX = Math.floor((pm.minX + pm.maxX) * 0.5);
      const pFaceY0 = clamp(Math.floor(pm.minY + pSubH * 0.18), 0, pH - 1);
      const pFaceY1 = clamp(Math.floor(pm.minY + pSubH * 0.56), pFaceY0, pH - 1);
      let headMinX = pW, headMaxX = -1, pSkinMinY = pH;
      for (let y = pFaceY0; y <= pFaceY1; y++) {
        for (let x = pm.minX; x <= pm.maxX; x++) {
          const idx = y * pW + x;
          if (!headProfile.mask[idx]) continue;
          if (x < headMinX) headMinX = x;
          if (x > headMaxX) headMaxX = x;
          const o = idx * 4;
          if (isSkinPixel(pData[o], pData[o + 1], pData[o + 2])) {
            if (x < midPX) leftSkin++; else rightSkin++;
            if (y < pSkinMinY) pSkinMinY = y;
          }
        }
      }
      const headSpanW = Math.max(12, headMaxX - headMinX + 1);
      const facingRight = rightSkin >= leftSkin;
      // Anatomical ear box in profile: 40%..62% back from the nose tip edge, vertical 26%..46% of portrait height
      const earX0 = facingRight
        ? clamp(Math.floor(headMaxX - headSpanW * 0.60), 0, pW - 1)
        : clamp(Math.floor(headMinX + headSpanW * 0.38), 0, pW - 1);
      const earX1 = facingRight
        ? clamp(Math.floor(headMaxX - headSpanW * 0.38), earX0, pW - 1)
        : clamp(Math.floor(headMinX + headSpanW * 0.60), earX0, pW - 1);
      const earY0 = clamp(Math.floor(pm.minY + pSubH * 0.25), 0, pH - 1);
      const earY1 = clamp(Math.floor(pm.minY + pSubH * 0.45), earY0, pH - 1);
      let earSkin = 0, earFg = 0;
      for (let y = earY0; y <= earY1; y++) {
        for (let x = earX0; x <= earX1; x++) {
          const idx = y * pW + x;
          if (!headProfile.mask[idx]) continue;
          earFg++;
          const o = idx * 4;
          if (isSkinPixel(pData[o], pData[o + 1], pData[o + 2])) earSkin++;
        }
      }
      const earSkinFrac = earSkin / Math.max(1, earFg);
      earExposed = earSkinFrac >= 0.09;

      // Calibrate exact crown loft above brow/forehead skin directly from profile silhouette
      if (pSkinMinY < pH) {
        const profCrownPx = Math.max(0, pSkinMinY - pm.minY);
        const profFaceH = Math.max(12, pSubH * 0.46);
        const apexMm = clamp((profCrownPx / profFaceH) * 44, 7.5, 19.0);
        crownLiftM = Math.round(((crownLiftM * 1000 * 0.45 + apexMm * 0.55) / 1000) * 1000) / 1000;
      }
    } else if (head3Q) {
      // Fallback ear check on 3/4 view when pure profile is absent
      const { width: qW, height: qH, data: qData } = head3Q.rgba;
      const qm = measureMaskBbox(head3Q.mask, qW, qH);
      const earBand = sampleRegionStats(head3Q.rgba, head3Q.mask, qm.minX, qm.maxX, qm.minY, qm.maxY, 0.26, 0.44, 0.22, 0.42);
      const earBandR = sampleRegionStats(head3Q.rgba, head3Q.mask, qm.minX, qm.maxX, qm.minY, qm.maxY, 0.26, 0.44, 0.58, 0.78);
      void qData;
      earExposed = Math.max(earBand.skinCount / Math.max(1, earBand.count), earBandR.skinCount / Math.max(1, earBandR.count)) >= 0.16;
    }

    const apexMmFinal = Math.round(clamp(crownLiftM * 1000, 7.0, 20.0) * 10) / 10;
    const occiputMmFinal = Math.round(clamp(backVolumeM * 1000, 8.5, 22.0) * 10) / 10;
    crownProfileMm = [
      Math.round(clamp(apexMmFinal * 0.42, 3.8, 8.5) * 10) / 10,
      apexMmFinal,
      occiputMmFinal,
      Math.round(clamp(occiputMmFinal * 0.72, 6.0, 15.0) * 10) / 10,
    ];
    gatherHeightRatio = earExposed ? 0.58 : 0.45;

    // Independent left & right front hair drop length (chroma-weighted so dark hair stops at dark charcoal blazers!)
    const chromaDist = (a: [number, number, number], b: [number, number, number]) =>
      Math.hypot((a[0] - b[0]) * 0.42, (a[1] - b[1]) * 1.6, (a[2] - b[2]) * 1.6);
    const hairVsOuterRaw = deltaE76(hairLab, outerLab);
    const hairVsOuterChroma = chromaDist(hairLab, outerLab);
    const scanFrontSideDrop = (u0: number, u1: number): number => {
      let lowestV = 0.12;
      let miss = 0;
      const maxStep = hairVsOuterRaw < 10 ? Math.min(36, Math.round(hairBackLengthRatio * 100 * 1.12)) : 36;
      for (let step = 6; step <= maxStep; step++) {
        const v = step / 100;
        const st = sampleRegionStats(fullFront.rgba, fullFront.mask, fProf.minX, fProf.maxX, fProf.minY, fProf.maxY, v, v + 0.02, u0, u1);
        if (st.nonSkinCount > 3) {
          const sLab = rgbToLab(st.nonSkinR, st.nonSkinG, st.nonSkinB);
          const dH = deltaE76(sLab, hairLab);
          const dHW = chromaDist(sLab, hairLab);
          const dOW = chromaDist(sLab, outerLab);
          const isHair = hairVsOuterChroma >= 4.0 ? (dH < 24 && dHW < dOW) : (dH < 12);
          if (isHair) {
            lowestV = v;
            miss = 0;
          } else if (v >= 0.14) {
            miss++;
            if (miss >= 2) break;
          }
        }
      }
      return Math.round(Math.max(lowestV, hairBackLengthRatio * 0.85) * 100) / 100;
    };
    leftLengthRatio = scanFrontSideDrop(0.16, 0.38);
    rightLengthRatio = scanFrontSideDrop(0.62, 0.84);

    // Measure wave/curl ripple from back-hair silhouette edge variance (when back panel shows flowing hair)
    if (backPanel && hairBackLengthRatio >= 0.16) {
      const bm = measureMaskBbox(backPanel.mask, backPanel.rgba.width, backPanel.rgba.height);
      const bSubH = Math.max(1, bm.maxY - bm.minY + 1);
      const widths: number[] = [];
      const rowSteps = 12;
      for (let i = 0; i < rowSteps; i++) {
        const v = 0.08 + (i / (rowSteps - 1)) * Math.max(0.08, hairBackLengthRatio - 0.08);
        const y = clamp(Math.floor(bm.minY + v * bSubH), 0, backPanel.rgba.height - 1);
        let l = backPanel.rgba.width, r = -1;
        for (let x = bm.minX; x <= bm.maxX; x++) {
          if (!backPanel.mask[y * backPanel.rgba.width + x]) continue;
          if (x < l) l = x;
          if (x > r) r = x;
        }
        if (r > l) widths.push((r - l) / Math.max(1, bm.maxX - bm.minX + 1));
      }
      if (widths.length >= 6) {
        let diffSum = 0;
        for (let i = 2; i < widths.length; i++) {
          diffSum += Math.abs((widths[i] - widths[i - 1]) - (widths[i - 1] - widths[i - 2]));
        }
        const curvature = diffSum / (widths.length - 2);
        waveAmplitude = Math.round(clamp(0.18 + curvature * 5.2, 0.12, 0.82) * 100) / 100;
        waveFrequency = Math.round(clamp(1.8 + curvature * 18, 1.8, 4.4) * 10) / 10;
      }
    }

    // Root -> mid -> tip multi-tone melanin palette sampled across crown & flowing locks
    const rootStat = sampleRegionStats(headPanel.rgba, headPanel.mask, hm.minX, hm.maxX, hm.minY, hm.maxY, 0.01, 0.08, 0.34, 0.66);
    const tipStat = backPanel
      ? sampleRegionStats(backPanel.rgba, backPanel.mask, 0, backPanel.rgba.width - 1, 0, backPanel.rgba.height - 1,
          Math.max(0.08, hairBackLengthRatio - 0.06), Math.min(0.42, hairBackLengthRatio), 0.34, 0.66)
      : hairCrownBand;
    if (rootStat.nonSkinCount >= 6) {
      rootHex = rgbToHex(rootStat.nonSkinR * 0.82, rootStat.nonSkinG * 0.80, rootStat.nonSkinB * 0.80);
    }
    midHex = hairHex;
    if (tipStat.nonSkinCount >= 6 && deltaE76(rgbToLab(tipStat.nonSkinR, tipStat.nonSkinG, tipStat.nonSkinB), hairLab) < 22) {
      tipHex = rgbToHex(clamp(tipStat.nonSkinR * 1.14, 0, 255), clamp(tipStat.nonSkinG * 1.12, 0, 255), clamp(tipStat.nonSkinB * 1.10, 0, 255));
    } else {
      tipHex = rgbToHex(clamp(hairR * 1.18, 0, 255), clamp(hairG * 1.15, 0, 255), clamp(hairB * 1.10, 0, 255));
    }
  }

  const neckHairMatchesCrown = deltaE76(
    rgbToLab(neckHairFront.nonSkinR, neckHairFront.nonSkinG, neckHairFront.nonSkinB),
    hairLab,
  ) < 28;
  const hairStyleId = classifyHairStyleFromMetrics({
    backLengthRatio: hairBackLengthRatio,
    crownLiftM,
    templeVolumeM,
    backVolumeM,
    bangsCoverage,
    earExposed,
    partPosition,
    waveAmplitude,
    sex,
    neckHairWidthFrac: neckHairFront.avgWidthOfSubW,
    neckHairMatchesCrown,
    crownWidthFrac: hairCrownBand.avgWidthOfSubW,
    crownNonSkinCount: hairCrownBand.nonSkinCount,
    crownStdDev: hairCrownBand.stdDev,
  });

  const isHalfUp = hairStyleId === 'halfUpWaves' || (earExposed && bangsCoverage < 0.26 && hairBackLengthRatio >= 0.18 && hairBackLengthRatio < 0.32);
  const hairProfile: HairSheetProfile = {
    partPosition,
    crownLiftM,
    templeVolumeM,
    backVolumeM,
    leftLengthRatio,
    rightLengthRatio,
    backLengthRatio: hairBackLengthRatio,
    waveAmplitude,
    waveFrequency,
    bangsCoverage,
    halfUpGather: isHalfUp,
    earExposed: earExposed || isHalfUp,
    crownProfileMm,
    gatherHeightRatio,
    shoulderWidthRatio,
    rootHex,
    midHex,
    tipHex,
  };

  const trimAccentHex = detectAccentTrimHex(
    fullFront.rgba, fullFront.mask, fProf.minX, fProf.maxX, fProf.minY, fProf.maxY, outerLab, innerLab,
  );

  const outerHex = rgbToHex(oR, oG, oB);
  const innerHex = hasOuterLayer ? rgbToHex(iR, iG, iB) : outerHex;
  const bottomHex = legBand.count > 10 ? rgbToHex(legBand.nonSkinR, legBand.nonSkinG, legBand.nonSkinB) : '#3b4a62';
  const footwearHex = shoeBand.nonSkinCount > 6 ? rgbToHex(shoeBand.nonSkinR, shoeBand.nonSkinG, shoeBand.nonSkinB) : '#18181b';

  const outerFabricId = inferBuildFabricFromColor(oR, oG, oB, outerStd, false);
  const innerFabricId = inferBuildFabricFromColor(iR, iG, iB, innerChest.stdDev, false);
  const bottomFabricId = inferBuildFabricFromColor(legBand.nonSkinR, legBand.nonSkinG, legBand.nonSkinB, legBand.stdDev, true);

  const hasLegSplit = legBand.splitRatio >= 0.20;
  const isDress = !hasLegSplit && !hasOuterLayer && deltaE76(outerLab, legLab) < 18;
  const isTailoredSuit = hasOuterLayer && deltaE76(outerLab, legLab) < 18 && hasLegSplit;

  const footwearKind: GarmentLayerReading['footwearKind'] =
    shoeBand.skinCount > shoeBand.nonSkinCount * 1.5
      ? 'barefoot'
      : sex < 0.45 && isTailoredSuit
        ? 'heel'
        : shoeBand.avgWidthOfSubW < 0.36
          ? 'loafer'
          : 'boot';

  const garments: HolisticGarmentPiece[] = [];
  let outerTemplateId = 'hoodie';
  let innerTemplateId = 'tee';
  let bottomTemplateId: string | null = 'trousers';

  if (isDress) {
    outerTemplateId = 'dress';
    innerTemplateId = 'dress';
    bottomTemplateId = null;
    garments.push({
      id: 'extracted-dress',
      name: 'Extracted Dress (Plajah Build)',
      slot: 'full',
      origin: 'plajah_build_pattern',
      buildTemplateId: 'dress',
      fabricId: outerFabricId,
      colour: outerHex,
      sim: 'xpbd_cloth',
      layerOrder: 1,
    });
  } else if (hasOuterLayer) {
    outerTemplateId = 'hoodie';
    innerTemplateId = 'tee';
    bottomTemplateId = hasLegSplit ? (hipW < 0.165 ? 'leggings' : 'trousers') : 'skirt';
    garments.push(
      {
        id: 'extracted-inner-top',
        name: isTailoredSuit ? 'Extracted Shell / Dress Shirt (Plajah Build)' : 'Extracted Inner Top (Plajah Build)',
        slot: 'top',
        origin: 'plajah_build_pattern',
        buildTemplateId: innerTemplateId,
        fabricId: innerFabricId,
        colour: innerHex,
        sim: 'xpbd_cloth',
        layerOrder: 1,
      },
      {
        id: isTailoredSuit ? 'extracted-blazer' : 'extracted-outer-jacket',
        name: isTailoredSuit ? 'Extracted Tailored Blazer (Plajah Build)' : 'Extracted Outer Jacket (Plajah Build)',
        slot: 'outer',
        origin: 'plajah_build_pattern',
        buildTemplateId: outerTemplateId,
        buildParams: isTailoredSuit ? { tailored: true, lapelTrim: trimAccentHex ?? '' } : undefined,
        fabricId: outerFabricId,
        colour: outerHex,
        sim: 'xpbd_cloth',
        layerOrder: 2,
      },
      {
        id: `extracted-${bottomTemplateId}`,
        name: `Extracted ${bottomTemplateId[0].toUpperCase()}${bottomTemplateId.slice(1)} (Plajah Build)`,
        slot: 'bottom',
        origin: 'plajah_build_pattern',
        buildTemplateId: bottomTemplateId,
        fabricId: bottomFabricId,
        colour: bottomHex,
        sim: 'xpbd_cloth',
        layerOrder: 1,
      },
    );
  } else {
    outerTemplateId = shoulderW > 0.285 ? 'hoodie' : 'tee';
    innerTemplateId = outerTemplateId;
    bottomTemplateId = hasLegSplit ? (hipW < 0.165 ? 'leggings' : 'trousers') : 'skirt';
    garments.push(
      {
        id: `extracted-${outerTemplateId}`,
        name: outerTemplateId === 'hoodie' ? 'Extracted Hoodie (Plajah Build)' : 'Extracted Tee (Plajah Build)',
        slot: outerTemplateId === 'hoodie' ? 'outer' : 'top',
        origin: 'plajah_build_pattern',
        buildTemplateId: outerTemplateId,
        fabricId: outerFabricId,
        colour: outerHex,
        sim: 'xpbd_cloth',
        layerOrder: outerTemplateId === 'hoodie' ? 2 : 1,
      },
      {
        id: `extracted-${bottomTemplateId}`,
        name: `Extracted ${bottomTemplateId[0].toUpperCase()}${bottomTemplateId.slice(1)} (Plajah Build)`,
        slot: 'bottom',
        origin: 'plajah_build_pattern',
        buildTemplateId: bottomTemplateId,
        fabricId: bottomFabricId,
        colour: bottomHex,
        sim: 'xpbd_cloth',
        layerOrder: 1,
      },
    );
  }

  // Calibrate 2D rig layers directly from foreground bbox + optional OpenVINO metric depth map
  const [bx, by, bw, bh] = fProf.bbox;
  const sampleDepthAt = (nx: number, ny: number, fallback: number): number => {
    if (!depthField || depthField.depth.length === 0) return fallback;
    const x = clamp(Math.round(nx * (depthField.width - 1)), 0, depthField.width - 1);
    const y = clamp(Math.round(ny * (depthField.height - 1)), 0, depthField.height - 1);
    const raw = depthField.depth[y * depthField.width + x];
    if (!Number.isFinite(raw)) return fallback;
    // Normalize relative to subject min/max depth
    let lo = Infinity, hi = -Infinity;
    const stride = Math.max(1, Math.floor(depthField.depth.length / 512));
    for (let i = 0; i < depthField.depth.length; i += stride) {
      const v = depthField.depth[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return clamp((raw - lo) / Math.max(1e-5, hi - lo), 0.1, 0.95);
  };

  const headH = bh * clamp(headToHeightRatio * 1.15, 0.13, 0.24);
  const torsoTop = by + headH * 0.92;
  const torsoH = bh * 0.34;
  const legTop = torsoTop + torsoH * 0.90;
  const legH = Math.max(bh * 0.32, (by + bh) - legTop);

  const rig2dLayers: Rig2DLayerSpec[] = [
    {
      id: 'back_hair', role: 'back_hair', zOrder: 10, bone: 'head',
      bbox: [bx + bw * 0.22, by, bw * 0.56, Math.max(headH * 1.35, bh * (hairBackLengthRatio + 0.06))],
      anchor: [bx + bw * 0.5, by + headH * 0.45],
      pseudoDepth: sampleDepthAt(bx + bw * 0.5, by + headH * 0.2, 0.18),
      spring: { stiffness: 20, damping: 0.32, maxDeg: 20 },
    },
    {
      id: 'legs', role: 'legs', zOrder: 20, bone: 'hips', childBone: 'leftLowerLeg',
      bbox: [bx + bw * 0.18, legTop, bw * 0.64, legH],
      anchor: [bx + bw * 0.5, legTop + legH * 0.06],
      pseudoDepth: sampleDepthAt(bx + bw * 0.5, legTop + legH * 0.4, 0.45),
    },
    {
      id: 'back_arm', role: 'back_arm', zOrder: 25, bone: 'rightUpperArm', childBone: 'rightLowerArm',
      bbox: [bx, torsoTop + torsoH * 0.04, bw * 0.24, torsoH * 1.05],
      anchor: [bx + bw * 0.22, torsoTop + torsoH * 0.10],
      pseudoDepth: sampleDepthAt(bx + bw * 0.14, torsoTop + torsoH * 0.45, 0.40),
    },
    {
      id: 'torso', role: 'torso', zOrder: 30, bone: 'chest',
      bbox: [bx + bw * 0.18, torsoTop, bw * 0.64, torsoH],
      anchor: [bx + bw * 0.5, torsoTop + torsoH * 0.48],
      pseudoDepth: sampleDepthAt(bx + bw * 0.5, torsoTop + torsoH * 0.45, 0.58),
    },
    {
      id: 'head', role: 'head', zOrder: 40, bone: 'head',
      bbox: [bx + bw * 0.28, by + headH * 0.08, bw * 0.44, headH * 0.92],
      anchor: [bx + bw * 0.5, by + headH * 0.92],
      pseudoDepth: sampleDepthAt(bx + bw * 0.5, by + headH * 0.55, 0.78),
    },
    {
      id: 'front_arm', role: 'front_arm', zOrder: 50, bone: 'leftUpperArm', childBone: 'leftLowerArm',
      bbox: [bx + bw * 0.76, torsoTop + torsoH * 0.04, bw * 0.24, torsoH * 1.05],
      anchor: [bx + bw * 0.78, torsoTop + torsoH * 0.10],
      pseudoDepth: sampleDepthAt(bx + bw * 0.86, torsoTop + torsoH * 0.45, 0.72),
    },
    {
      id: 'front_hair', role: 'front_hair', zOrder: 60, bone: 'head',
      bbox: [bx + bw * 0.26, by, bw * 0.48, headH * 0.72],
      anchor: [bx + bw * 0.5, by + headH * 0.22],
      pseudoDepth: sampleDepthAt(bx + bw * 0.5, by + headH * 0.18, 0.90),
      spring: { stiffness: 30, damping: 0.38, maxDeg: 14 },
    },
  ];

  // Ensure tune & foley remain consistent
  void slidersToHumanTune(inferredSliders);
  void deriveFoleyProfile(garments);

  return {
    viewsUsed,
    widthProfile32: fProf.profile,
    depthProfile32: pProf ? pProf.profile : null,
    subjectBbox: fProf.bbox,
    shoulderToWaist: Math.round(shoulderToWaist * 100) / 100,
    hipToWaist: Math.round(hipToWaist * 100) / 100,
    chestDepthRatio: chestDepthRatio != null ? Math.round(chestDepthRatio * 100) / 100 : null,
    waistDepthRatio: waistDepthRatio != null ? Math.round(waistDepthRatio * 100) / 100 : null,
    headToHeightRatio: Math.round(headToHeightRatio * 1000) / 1000,
    skinHex,
    skinLab,
    hairHex,
    hairLab,
    hairStyleId,
    hairCrownLiftRatio,
    hairBackLengthRatio,
    hairProfile,
    irisHex,
    garmentReading: {
      hasOuterLayer,
      outerHex,
      outerFabricId,
      outerTemplateId,
      innerHex,
      innerFabricId,
      innerTemplateId,
      trimAccentHex,
      bottomHex,
      bottomFabricId,
      bottomTemplateId,
      footwearHex,
      footwearKind,
      isDress,
      hasLegSplit,
      outerInnerDeltaE,
    },
    inferredSliders,
    inferredSculpt,
    garments,
    rig2dLayers,
  };
}

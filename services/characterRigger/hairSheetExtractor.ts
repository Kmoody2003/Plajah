/**
 * hairSheetExtractor.ts — Instant Reference-Sheet Cell Detector & Crop-to-3D-Hairstyle Extractor.
 *
 * Lets creators click ANY hairstyle cell on ANY reference sheet (or upload their own hair photo/sheet)
 * and immediately transfer that exact style's silhouette, length, crown lift, side volume, bangs, part,
 * wave/curl pattern, updo/twin/braid structure, and multi-tone color onto the 3D character via Plajah's
 * universal AAA Hair Grooming Engine (`hairEngine.ts`).
 */

import { HAIR_STYLES } from '../../playkit/avatar/wardrobe/hair';
import { defaultProfileForStyle, type HairSheetProfile } from '../../playkit/avatar/wardrobe/hairEngine';
import { findCuratedHairSheet } from './hairSheetCatalog';
import type { RgbaBuffer } from './pipelineClient';
import {
  deltaE76,
  extractCleanForegroundMask,
  isSkinPixel,
  measureMaskBbox,
  rgbToHex,
  rgbToLab,
} from './sheetAnalyzer';

export interface HairSheetCell {
  row: number;
  col: number;
  /** Normalized [x, y, w, h] in 0..1 sheet coordinates. */
  rectNorm: [number, number, number, number];
  /** Optional curated row/style label (e.g. "Style 02: High Loc Bun Updo"). */
  label?: string;
  /** Optional curated 3D hairstyle archetype ID mapped to this row. */
  curatedStyleId?: string;
  /** Optional curated profile overrides for this row. */
  curatedOverrides?: Partial<HairSheetProfile>;
}

export interface HairSheetGrid {
  rows: number;
  cols: number;
  cells: HairSheetCell[];
  curatedSheetId?: string;
}

export interface ExtractedHairStyleResult {
  hairStyleId: string;
  styleName: string;
  hairColor: string;
  hairProfile: HairSheetProfile;
  metrics: {
    crownRatio: number;
    sideWidthRatio: number;
    dropRatio: number;
    bangsCoverage: number;
    partPosition: number;
    waveAmplitude: number;
    hasTwinPeaks: boolean;
    earExposed: boolean;
    curtainSplit: boolean;
  };
  summary: string;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round2 = (x: number) => Math.round(x * 100) / 100;
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * Automatically detect grid rows & columns on a multi-style hairstyle reference sheet.
 * Uses the curated turnaround layout when matching a known Plajah hair sheet, and otherwise
 * strips thin UI frame borders/dashed crop guides via a 3×3 solid-density filter before scanning
 * row & column foreground projection gutters (supporting up to 8×6 multi-angle sheets!).
 */
export function detectHairSheetGrid(rgba: RgbaBuffer, sheetName?: string): HairSheetGrid {
  const curated = findCuratedHairSheet(sheetName);
  if (curated) {
    const [cx0, , cx1] = curated.contentRect;
    const cw = Math.max(0.1, cx1 - cx0);
    const cols = curated.cols;
    const cells: HairSheetCell[] = [];
    curated.rows.forEach((rowSpec, r) => {
      const [ry0, ry1] = rowSpec.yRange;
      const rh = Math.max(0.05, ry1 - ry0);
      for (let c = 0; c < cols; c++) {
        const nx = cx0 + (c / cols) * cw;
        const nw = cw / cols;
        cells.push({
          row: r,
          col: c,
          rectNorm: [nx, ry0, nw, rh],
          label: rowSpec.label,
          curatedStyleId: rowSpec.hairStyleId,
          curatedOverrides: rowSpec.profileOverrides,
        });
      }
    });
    return { rows: curated.rows.length, cols, cells, curatedSheetId: curated.id };
  }

  const { width: W, height: H } = rgba;
  const rawMask = extractCleanForegroundMask(rgba);
  // Vaporize 1-2px decorative viewport frames, dashed crop lines, and tiny text headers using a 3x3 solid filter
  // AND trim outer 3.5% frame border margin so full-sheet UI chrome never collapses gutters!
  const padX0 = Math.floor(W * 0.035), padX1 = Math.ceil(W * 0.965) - 1;
  const padY0 = Math.floor(H * 0.045), padY1 = Math.ceil(H * 0.945) - 1;
  const mask = new Uint8Array(W * H);
  for (let y = Math.max(1, padY0); y < Math.min(H - 1, padY1); y++) {
    for (let x = Math.max(1, padX0); x < Math.min(W - 1, padX1); x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ro = (y + dy) * W;
        for (let dx = -1; dx <= 1; dx++) sum += rawMask[ro + x + dx];
      }
      if (sum >= 6) mask[y * W + x] = 1;
    }
  }
  const bbox = measureMaskBbox(mask, W, H);
  const x0 = bbox.maxX > bbox.minX ? bbox.minX : padX0;
  const x1 = bbox.maxX > bbox.minX ? bbox.maxX : padX1;
  const y0 = bbox.maxY > bbox.minY ? bbox.minY : padY0;
  const y1 = bbox.maxY > bbox.minY ? bbox.maxY : padY1;
  const subW = Math.max(1, x1 - x0 + 1);
  const subH = Math.max(1, y1 - y0 + 1);

  const colOcc = new Float32Array(subW);
  const rowOcc = new Float32Array(subH);
  for (let y = y0; y <= y1; y++) {
    let rc = 0;
    const ro = y * W;
    for (let x = x0; x <= x1; x++) {
      if (mask[ro + x]) {
        rc++;
        colOcc[x - x0]++;
      }
    }
    rowOcc[y - y0] = rc / subW;
  }
  for (let x = 0; x < subW; x++) colOcc[x] /= subH;

  // Find contiguous occupied bands separated by quiet background gutters
  const findBands = (occ: Float32Array, minGapFrac: number, minBandFrac: number): Array<[number, number]> => {
    const n = occ.length;
    const minGap = Math.max(2, Math.floor(n * minGapFrac));
    const minBand = Math.max(8, Math.floor(n * minBandFrac));
    const sorted = Float32Array.from(occ).sort();
    const thresh = Math.max(0.015, Math.min(0.11, sorted[Math.floor(n * 0.18)] * 1.35 + 0.015));

    const bands: Array<[number, number]> = [];
    let inBand = false;
    let start = 0;
    let gapRun = 0;
    for (let i = 0; i < n; i++) {
      const occHere = occ[i] > thresh;
      if (occHere) {
        if (!inBand) { start = i; inBand = true; }
        gapRun = 0;
      } else if (inBand) {
        gapRun++;
        if (gapRun >= minGap) {
          const end = i - gapRun;
          if (end - start + 1 >= minBand) bands.push([start, end]);
          inBand = false;
          gapRun = 0;
        }
      }
    }
    if (inBand && n - 1 - start + 1 >= minBand) bands.push([start, n - 1]);
    return bands;
  };

  let colBands = findBands(colOcc, 0.010, 0.075);
  let rowBands = findBands(rowOcc, 0.012, 0.095);

  // Fallback for tight grid sheets where hair cells touch slightly: infer clean regular grid from aspect ratio
  if (colBands.length <= 1 && rowBands.length <= 1) {
    const aspect = W / Math.max(1, H);
    const estCols = aspect > 1.7 ? 4 : aspect > 1.25 ? 3 : 2;
    const estRows = 2;
    colBands = Array.from({ length: estCols }, (_, c) => [Math.floor((c / estCols) * subW), Math.floor(((c + 1) / estCols) * subW) - 1]);
    rowBands = Array.from({ length: estRows }, (_, r) => [Math.floor((r / estRows) * subH), Math.floor(((r + 1) / estRows) * subH) - 1]);
  }

  // Support up to 8 columns × 6 rows (covers 8-column multi-angle curly/afro sheets too!)
  const cols = clamp(colBands.length, 1, 8);
  const rows = clamp(rowBands.length, 1, 6);
  const cells: HairSheetCell[] = [];
  for (let r = 0; r < rows; r++) {
    const [ry0, ry1] = rowBands[r] ?? [Math.floor((r / rows) * subH), Math.floor(((r + 1) / rows) * subH) - 1];
    for (let c = 0; c < cols; c++) {
      const [cx0, cx1] = colBands[c] ?? [Math.floor((c / cols) * subW), Math.floor(((c + 1) / cols) * subW) - 1];
      const padX = Math.round((cx1 - cx0) * 0.03);
      const padY = Math.round((ry1 - ry0) * 0.03);
      const nx = clamp((x0 + cx0 - padX) / W, 0, 0.98);
      const ny = clamp((y0 + ry0 - padY) / H, 0, 0.98);
      const nw = clamp((cx1 - cx0 + 1 + padX * 2) / W, 0.02, 1 - nx);
      const nh = clamp((ry1 - ry0 + 1 + padY * 2) / H, 0.02, 1 - ny);
      cells.push({ row: r, col: c, rectNorm: [nx, ny, nw, nh] });
    }
  }
  return { rows, cols, cells };
}

/**
 * Extract a complete 3D hairstyle preset + continuous `HairSheetProfile` directly from a cropped
 * hairstyle portrait / sheet cell RGBA image (plus optional reference sheet hint or curated row match).
 */
export function extractHairFromReferenceCrop(
  crop: RgbaBuffer,
  opts: {
    sheetName?: string;
    curatedStyleId?: string;
    curatedLabel?: string;
    curatedOverrides?: Partial<HairSheetProfile>;
  } = {},
): ExtractedHairStyleResult {
  const { width: W, height: H, data } = crop;
  const mask = extractCleanForegroundMask(crop);
  const m = measureMaskBbox(mask, W, H);
  const subW = Math.max(1, m.maxX - m.minX + 1);
  const subH = Math.max(1, m.maxY - m.minY + 1);

  // 1. Locate bare face skin bounding box inside the portrait cell
  //    (Also supports neutral light-gray 3D sculpt / clay bust reference sheets when no warm skin exists!)
  let skinMinX = W, skinMaxX = -1, skinMinY = H, skinMaxY = -1;
  let skinCnt = 0;
  let sR = 0, sG = 0, sB = 0;
  const faceScanY1 = clamp(Math.floor(m.minY + subH * 0.82), m.minY, m.maxY);
  for (let y = m.minY; y <= faceScanY1; y++) {
    const ro = y * W;
    for (let x = m.minX; x <= m.maxX; x++) {
      if (!mask[ro + x]) continue;
      const o = (ro + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (isSkinPixel(r, g, b)) {
        if (x < skinMinX) skinMinX = x;
        if (x > skinMaxX) skinMaxX = x;
        if (y < skinMinY) skinMinY = y;
        if (y > skinMaxY) skinMaxY = y;
        sR += r; sG += g; sB += b; skinCnt++;
      }
    }
  }

  // Also scan for neutral light-gray 3D sculpt / clay mannequin busts (common on dark-studio 3D hair sheets!).
  // IMPORTANT: On a clay bust wearing warm chestnut/brown hair, `isSkinPixel` can fire on the brown hair itself
  // (brown has warm orange hue ~22°), so when a prominent bright neutral clay bust exists on a dark background
  // AND sits lower/brighter than the warm pixels, prefer the clay bust as the face so brown hair is measured as hair!
  let clayBustMode = false;
  let bgLum = 0;
  {
    const corners = [0, W - 1, (H - 1) * W, H * W - 1];
    for (const idx of corners) {
      const o = idx * 4;
      bgLum += 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    }
    bgLum /= 4;
  }
  const isClayFacePx = (r: number, g: number, b: number): boolean => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    return (mx - mn) <= 18 && lum >= 115 && lum <= 232 && Math.abs(lum - bgLum) >= 34;
  };
  let hasFace = skinCnt >= Math.max(24, subW * subH * 0.015) && skinMaxX > skinMinX + 4 && skinMaxY > skinMinY + 6;
  if (bgLum < 115) {
    let cMinX = W, cMaxX = -1, cMinY = H, cMaxY = -1, cCnt = 0;
    let cR = 0, cG = 0, cB = 0;
    const clayScanY0 = clamp(Math.floor(m.minY + subH * 0.16), m.minY, m.maxY);
    const clayScanY1 = clamp(Math.floor(m.minY + subH * 0.92), clayScanY0, m.maxY);
    for (let y = clayScanY0; y <= clayScanY1; y++) {
      const ro = y * W;
      for (let x = m.minX; x <= m.maxX; x++) {
        if (!mask[ro + x]) continue;
        const o = (ro + x) * 4;
        const r = data[o], g = data[o + 1], b = data[o + 2];
        if (isClayFacePx(r, g, b)) {
          if (x < cMinX) cMinX = x;
          if (x > cMaxX) cMaxX = x;
          if (y < cMinY) cMinY = y;
          if (y > cMaxY) cMaxY = y;
          cR += r; cG += g; cB += b; cCnt++;
        }
      }
    }
    const hasClay = cCnt >= Math.max(24, subW * subH * 0.018) && cMaxX > cMinX + 4 && cMaxY > cMinY + 6;
    const skinMeanLum = skinCnt > 0 ? (0.299 * sR + 0.587 * sG + 0.114 * sB) / skinCnt : 0;
    const clayMeanLum = cCnt > 0 ? (0.299 * cR + 0.587 * cG + 0.114 * cB) / cCnt : 0;
    // Prefer clay bust when no real skin was found OR when "skin" matches were actually darker brown hair above the clay bust
    if (hasClay && (!hasFace || (skinMeanLum < 120 && clayMeanLum > skinMeanLum + 28) || (cMinY > skinMinY + subH * 0.08 && cCnt >= skinCnt * 0.45))) {
      clayBustMode = true;
      hasFace = true;
      skinMinX = cMinX; skinMaxX = cMaxX; skinMinY = cMinY; skinMaxY = cMaxY;
      skinCnt = cCnt; sR = cR; sG = cG; sB = cB;
    }
  }
  const isFacePixel = (r: number, g: number, b: number): boolean =>
    clayBustMode ? isClayFacePx(r, g, b) : isSkinPixel(r, g, b);

  // Fallback canonical face box if cell is a back-of-head view or stylized monochrome silhouette
  const fMinX = hasFace ? skinMinX : Math.floor(m.minX + subW * 0.24);
  const fMaxX = hasFace ? skinMaxX : Math.floor(m.maxX - subW * 0.24);
  const fMinY = hasFace ? skinMinY : Math.floor(m.minY + subH * 0.22);
  const rawFMaxY = hasFace ? skinMaxY : Math.floor(m.minY + subH * 0.72);
  const faceW = Math.max(8, fMaxX - fMinX + 1);
  // Clamp face height to human cranial aspect (`<= 1.36 * faceW`) so exposed neck, collarbone, or bust pedestals
  // never inflate `faceH` or shrink `crownRatio` on high buns & afro puffs!
  const faceH = Math.max(10, Math.min(rawFMaxY - fMinY + 1, Math.round(faceW * 1.36)));
  const faceCx = (fMinX + fMaxX) * 0.5;
  const skinLab = skinCnt > 0 ? rgbToLab(sR / skinCnt, sG / skinCnt, sB / skinCnt) : rgbToLab(195, 152, 130);

  // 2. Sample dominant hair color & luminance variance from upper crown band (above bare forehead)
  const crownY0 = m.minY;
  const crownY1 = clamp(Math.max(m.minY + 4, fMinY + Math.floor(faceH * 0.08)), m.minY, m.maxY);
  let hr = 0, hg = 0, hb = 0, hCnt = 0;
  let lumSum = 0, lumSq = 0;
  for (let y = crownY0; y <= crownY1; y++) {
    const ro = y * W;
    for (let x = m.minX; x <= m.maxX; x++) {
      if (!mask[ro + x]) continue;
      const o = (ro + x) * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (isFacePixel(r, g, b)) continue;
      if (hasFace && deltaE76(rgbToLab(r, g, b), skinLab) < 12) continue;
      hr += r; hg += g; hb += b; hCnt++;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      lumSum += l; lumSq += l * l;
    }
  }
  const hairR = hCnt >= 8 ? hr / hCnt : 48;
  const hairG = hCnt >= 8 ? hg / hCnt : 38;
  const hairB = hCnt >= 8 ? hb / hCnt : 34;
  const hairHex = rgbToHex(hairR, hairG, hairB);
  const hairLab = rgbToLab(hairR, hairG, hairB);
  const hairMeanL = hCnt >= 8 ? lumSum / hCnt : 40;
  const hairTexStd = hCnt >= 8 ? Math.sqrt(Math.max(0, lumSq / hCnt - hairMeanL * hairMeanL)) : 18;

  const isHairPx = (x: number, y: number): boolean => {
    const idx = y * W + x;
    if (!mask[idx]) return false;
    const o = idx * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    if (isFacePixel(r, g, b)) return false;
    const dHair = deltaE76(rgbToLab(r, g, b), hairLab);
    return dHair < 34;
  };

  // 3. Measure silhouette & structural cues
  // 3a. Crown loft ratio above bare forehead
  const crownPx = Math.max(0, fMinY - m.minY);
  const crownRatio = clamp(crownPx / faceH, 0.04, 0.95);
  const crownLiftM = round3(clamp(0.006 + crownRatio * 0.044, 0.006, 0.026));

  // 3b. Twin peaks detector (space buns / twin pigtails): compare top-left & top-right crown heights vs center valley
  const scanTopYInRange = (u0: number, u1: number): number => {
    const sx0 = clamp(Math.floor(m.minX + u0 * subW), 0, W - 1);
    const sx1 = clamp(Math.floor(m.minX + u1 * subW), sx0, W - 1);
    for (let y = m.minY; y <= Math.min(m.maxY, fMinY + Math.floor(faceH * 0.25)); y++) {
      let rowHits = 0;
      for (let x = sx0; x <= sx1; x++) if (isHairPx(x, y)) rowHits++;
      if (rowHits >= Math.max(2, Math.floor((sx1 - sx0 + 1) * 0.14))) return y;
    }
    return fMinY;
  };
  const topLeftY = scanTopYInRange(0.04, 0.30);
  const topMidY = scanTopYInRange(0.40, 0.60);
  const topRightY = scanTopYInRange(0.70, 0.96);
  const sideHigherThanMid = ((topMidY - topLeftY) + (topMidY - topRightY)) * 0.5;
  const hasTwinPeaks = sideHigherThanMid > faceH * 0.085 && Math.abs(topLeftY - topRightY) < faceH * 0.18;
  // Center mohawk crest: top crown rises markedly above outer sides AND stays narrow in the upper fin
  const outerLeftY = scanTopYInRange(0.02, 0.24);
  const outerRightY = scanTopYInRange(0.76, 0.98);
  let finMinX = W, finMaxX = -1;
  const finY1 = clamp(m.minY + Math.max(4, Math.floor(crownPx * 0.65)), m.minY, m.maxY);
  for (let y = m.minY; y <= finY1; y++) {
    for (let x = m.minX; x <= m.maxX; x++) {
      if (isHairPx(x, y)) {
        if (x < finMinX) finMinX = x;
        if (x > finMaxX) finMaxX = x;
      }
    }
  }
  const finWidthRatio = finMaxX > finMinX ? (finMaxX - finMinX + 1) / faceW : 1;
  const centerSpikeHigher =
    (((outerLeftY + outerRightY) * 0.5 - topMidY) > faceH * 0.14 && finWidthRatio < 0.68)
    || (crownRatio >= 0.45 && finWidthRatio < 0.56);

  // 3c. Side / temple volume width relative to face width
  const tY0 = clamp(Math.floor(fMinY + faceH * 0.08), 0, H - 1);
  const tY1 = clamp(Math.floor(fMinY + faceH * 0.55), tY0, H - 1);
  let templeMinX = W, templeMaxX = -1;
  for (let y = tY0; y <= tY1; y++) {
    for (let x = m.minX; x <= m.maxX; x++) {
      if (!mask[y * W + x]) continue;
      if (x < templeMinX) templeMinX = x;
      if (x > templeMaxX) templeMaxX = x;
    }
  }
  const sideSpanPx = templeMaxX > templeMinX ? (templeMaxX - templeMinX + 1) : faceW;
  const sideWidthRatio = clamp(sideSpanPx / faceW, 0.95, 2.6);
  const templeVolumeM = round3(clamp((sideWidthRatio - 1.0) * 0.026, 0.005, 0.028));

  // 3d. Continuous hanging drop length on left & right sides (stops on 3 empty rows so dark t-shirts / pedestals below the neck are NEVER counted as hanging hair!)
  const scanSideDropY = (u0: number, u1: number): number => {
    const sx0 = clamp(Math.floor(m.minX + u0 * subW), 0, W - 1);
    const sx1 = clamp(Math.floor(m.minX + u1 * subW), sx0, W - 1);
    let lowestY = fMinY;
    let miss = 0;
    for (let y = Math.max(m.minY, fMinY); y <= m.maxY; y += 2) {
      let hits = 0;
      for (let x = sx0; x <= sx1; x++) if (isHairPx(x, y)) hits++;
      if (hits >= Math.max(2, Math.floor((sx1 - sx0 + 1) * 0.08))) {
        lowestY = y;
        miss = 0;
      } else if (y > fMinY + faceH * 0.28) {
        miss++;
        if (miss >= 3) break;
      }
    }
    return lowestY;
  };
  const leftDropY = scanSideDropY(0.02, 0.42);
  const rightDropY = scanSideDropY(0.58, 0.98);
  const maxDropY = Math.max(leftDropY, rightDropY);
  // Separate upward crown/bun loft from downward hanging drop below the forehead!
  // Otherwise a tall top-knot/high bun inflates `(maxDropY - m.minY)` and mimics a hanging ponytail.
  const hangBelowForeheadRatio = clamp(Math.max(0, maxDropY - fMinY) / faceH, 0, 3.0);
  const hairTotalH = Math.max(faceH * 0.55, maxDropY - m.minY);
  const dropRatio = clamp(hairTotalH / faceH, 0.5, 3.2);
  const backLengthRatio = round2(clamp(((Math.max(faceH * 0.55, maxDropY - fMinY + faceH * 0.25)) / faceH / 7.2) * 1.05, 0.09, 0.44));
  const leftLengthRatio = round2(clamp((((Math.max(0, leftDropY - fMinY) + faceH * 0.25) / faceH) / 7.2) * 1.05, 0.09, 0.44));
  const rightLengthRatio = round2(clamp((((Math.max(0, rightDropY - fMinY) + faceH * 0.25) / faceH) / 7.2) * 1.05, 0.09, 0.44));

  // 3e. Bangs coverage strictly inside the upper forehead above the brows (prevents eyebrows & side temples from triggering false bangs on open foreheads!)
  const bY0 = clamp(Math.floor(fMinY + faceH * 0.02), 0, H - 1);
  const bY1 = clamp(Math.floor(fMinY + faceH * 0.16), bY0, H - 1);
  const measureHairFrac = (xA: number, xB: number): number => {
    let hi = 0, tot = 0;
    for (let y = bY0; y <= bY1; y++) {
      for (let x = xA; x <= xB; x++) {
        if (!mask[y * W + x]) continue;
        tot++;
        if (isHairPx(x, y)) hi++;
      }
    }
    return hi / Math.max(1, tot);
  };
  const bxL0 = clamp(Math.floor(fMinX + faceW * 0.22), 0, W - 1);
  const bxL1 = clamp(Math.floor(fMinX + faceW * 0.40), bxL0, W - 1);
  const bxM0 = clamp(Math.floor(fMinX + faceW * 0.40), 0, W - 1);
  const bxM1 = clamp(Math.floor(fMinX + faceW * 0.60), bxM0, W - 1);
  const bxR0 = clamp(Math.floor(fMinX + faceW * 0.60), 0, W - 1);
  const bxR1 = clamp(Math.floor(fMinX + faceW * 0.78), bxR0, W - 1);
  const bangsL = measureHairFrac(bxL0, bxL1);
  const bangsM = measureHairFrac(bxM0, bxM1);
  const bangsR = measureHairFrac(bxR0, bxR1);
  const rawBangs = bangsL * 0.25 + bangsM * 0.50 + bangsR * 0.25;
  const bangsCoverage = rawBangs < 0.26 && bangsM < 0.22 ? 0 : round2(clamp(rawBangs, 0, 1));
  const curtainSplit = (bangsL > 0.30 && bangsR > 0.30 && bangsM < Math.min(bangsL, bangsR) * 0.65);
  const asymmetricSweep = Math.abs(bangsL - bangsR) > 0.30 && Math.max(bangsL, bangsR) > 0.38;

  let bestPartU = 0.50;
  let bestSkinY = H;
  for (let c = 0; c < 13; c++) {
    const u = 0.22 + (c / 12) * 0.56;
    const x = clamp(Math.floor(fMinX + u * faceW), 0, W - 1);
    for (let y = m.minY; y <= Math.min(H - 1, fMinY + Math.floor(faceH * 0.32)); y++) {
      const o = (y * W + x) * 4;
      if (mask[y * W + x] && isFacePixel(data[o], data[o + 1], data[o + 2])) {
        if (y < bestSkinY) { bestSkinY = y; bestPartU = u; }
        break;
      }
    }
  }
  const partPosition = round2(clamp((bestPartU - 0.5) * 1.6, -0.72, 0.72));

  // 3f. Wave / curl edge curvature along hanging sides
  const widths: number[] = [];
  for (let i = 0; i < 12; i++) {
    const y = clamp(Math.floor(fMinY + (i / 11) * Math.max(8, maxDropY - fMinY)), 0, H - 1);
    let lx = W, rx = -1;
    for (let x = m.minX; x <= m.maxX; x++) {
      if (mask[y * W + x]) { if (x < lx) lx = x; if (x > rx) rx = x; }
    }
    if (rx > lx) widths.push((rx - lx) / subW);
  }
  let diffSum = 0;
  for (let i = 2; i < widths.length; i++) {
    diffSum += Math.abs((widths[i] - widths[i - 1]) - (widths[i - 1] - widths[i - 2]));
  }
  const curvature = widths.length >= 6 ? diffSum / (widths.length - 2) : 0.04;
  const waveAmplitude = round2(clamp(0.14 + curvature * 5.0 + Math.max(0, hairTexStd - 22) * 0.009, 0.08, 0.90));
  const waveFrequency = round2(clamp(1.8 + curvature * 16 + Math.max(0, hairTexStd - 26) * 0.05, 1.6, 4.4));

  // 3g. Ear exposure heuristic (skin visible outside cheek edges at mid-face)
  const earY0 = clamp(Math.floor(fMinY + faceH * 0.35), 0, H - 1);
  const earY1 = clamp(Math.floor(fMinY + faceH * 0.62), earY0, H - 1);
  let earHair = 0, earTot = 0;
  for (let y = earY0; y <= earY1; y++) {
    for (const sx of [Math.max(m.minX, fMinX - Math.round(faceW * 0.14)), Math.min(m.maxX, fMaxX + Math.round(faceW * 0.14))]) {
      if (!mask[y * W + sx]) continue;
      earTot++;
      if (isHairPx(sx, y)) earHair++;
    }
  }
  const earExposed = earTot > 0 ? (earHair / earTot) < 0.38 : (sideWidthRatio < 1.24);
  void faceCx;

  // 4. Fuse reference sheet filename cues + measured silhouette geometry into the exact `HAIR_STYLES` archetype!
  const hint = (opts.sheetName ?? '').toLowerCase();
  const isLocsSheet = /dread|loc/.test(hint);
  const isBraidSheet = /braid|cornrow/.test(hint);
  const isUpdoSheet = /updo|ponytail|bun/.test(hint);
  const isCurlySheet = /curly|afro|coily/.test(hint);
  const isFadeSheet = /fade/.test(hint);
  const isSpikySheet = /spiky|mohawk/.test(hint);
  const isShagSheet = /shag|wolf|layered/.test(hint);
  const isBobSheet = /\bbob\b/.test(hint);
  const isLobSheet = /\blob\b/.test(hint);

  let hairStyleId = opts.curatedStyleId || 'lob';
  if (!opts.curatedStyleId) {
    if (isLocsSheet) {
      // Never trap high loc buns into `locsTied`: detect high bun updo first, then long locs, medium bob locs, tied back!
      if (crownRatio >= 0.38 && hangBelowForeheadRatio < 1.02) hairStyleId = 'braidedUpdo';
      else if (hangBelowForeheadRatio >= 1.28) hairStyleId = 'locsLong';
      else if (earExposed && sideWidthRatio < 1.24 && hangBelowForeheadRatio < 0.92) hairStyleId = 'locsTied';
      else hairStyleId = 'locsShort';
    } else if (isBraidSheet) {
      if (crownRatio >= 0.36 && hangBelowForeheadRatio < 1.05) hairStyleId = 'braidedUpdo';
      else if (hangBelowForeheadRatio < 0.88) hairStyleId = 'cornrows';
      else if (hasTwinPeaks || (Math.abs(leftDropY - rightDropY) < faceH * 0.15 && sideWidthRatio > 1.22 && hangBelowForeheadRatio > 1.25)) hairStyleId = 'twinBraids';
      else if (sideWidthRatio < 1.22) hairStyleId = 'frenchBraid';
      else hairStyleId = 'boxbraids';
    } else if (isUpdoSheet || hasTwinPeaks) {
      if (hasTwinPeaks) hairStyleId = hangBelowForeheadRatio >= 1.15 ? 'twinPigtails' : 'spaceBuns';
      else if (hangBelowForeheadRatio >= 1.25) hairStyleId = waveAmplitude >= 0.44 ? 'highPonyWaves' : 'ponytail';
      else if (hangBelowForeheadRatio >= 0.98) hairStyleId = 'lowpony';
      else hairStyleId = crownRatio >= 0.34 ? 'bun' : 'lowbun';
    } else if (isCurlySheet) {
      if (crownRatio >= 0.44 && earExposed && hangBelowForeheadRatio < 0.95) hairStyleId = 'afropuff';
      else if (hangBelowForeheadRatio >= 1.55) hairStyleId = 'longCurly';
      else if (hangBelowForeheadRatio >= 1.05) hairStyleId = 'curlyBob';
      else if (crownRatio >= 0.40 && sideWidthRatio >= 1.46) hairStyleId = 'afro';
      else if (crownRatio >= 0.34 && sideWidthRatio < 1.32) hairStyleId = 'curlytop';
      else if (sideWidthRatio >= 1.32) hairStyleId = 'curls';
      else hairStyleId = 'twa';
    } else if (isFadeSheet) {
      hairStyleId = crownRatio >= 0.38 ? 'highfade' : crownRatio >= 0.26 ? 'undercut' : 'lowfade';
    } else if (isSpikySheet || centerSpikeHigher) {
      hairStyleId = centerSpikeHigher && sideWidthRatio < 1.24 ? 'mohawk' : 'spiky';
    } else if (isBobSheet) {
      hairStyleId = waveAmplitude >= 0.56 ? 'curlyBob' : 'bob';
    } else if (isLobSheet) {
      hairStyleId = curtainSplit ? 'curtainBangs' : 'lob';
    } else if (isShagSheet) {
      hairStyleId = hangBelowForeheadRatio >= 1.15 ? (curtainSplit ? 'wolfcut' : 'curtainBangs') : 'shag';
    } else {
      // Pure visual classification (works on ANY arbitrary uploaded photo or unnamed sheet!)
      if (hCnt < 12 && crownRatio < 0.08) hairStyleId = 'bald';
      else if (hangBelowForeheadRatio >= 1.60) {
        if (waveAmplitude >= 0.62) hairStyleId = 'longCurly';
        else if (asymmetricSweep) hairStyleId = 'sideSweep';
        else if (waveAmplitude >= 0.32) hairStyleId = 'longWavy';
        else hairStyleId = 'longStraight';
      } else if (hangBelowForeheadRatio >= 1.08) {
        if (earExposed && bangsCoverage < 0.25 && sideWidthRatio < 1.36) hairStyleId = 'halfUpWaves';
        else if (curtainSplit && crownRatio >= 0.26) hairStyleId = 'wolfcut';
        else if (curtainSplit) hairStyleId = 'curtainBangs';
        else if (bangsCoverage >= 0.35) hairStyleId = 'shag';
        else if (waveAmplitude >= 0.58) hairStyleId = 'curlyBob';
        else if (waveAmplitude >= 0.38) hairStyleId = 'mediumWavy';
        else hairStyleId = 'lob';
      } else if (hangBelowForeheadRatio >= 0.85) {
        if (waveAmplitude >= 0.58 && sideWidthRatio >= 1.38) hairStyleId = 'curlyBob';
        else if (sideWidthRatio >= 1.30) hairStyleId = 'bob';
        else if (earExposed && sideWidthRatio < 1.24) hairStyleId = 'mullet';
        else hairStyleId = 'pixie';
      } else {
        if (crownRatio >= 0.42 && sideWidthRatio >= 1.46) hairStyleId = 'afro';
        else if (crownRatio >= 0.36 && sideWidthRatio < 1.26) hairStyleId = hairTexStd > 28 ? 'curlytop' : 'pompadour';
        else if (crownRatio >= 0.28 && sideWidthRatio < 1.22) hairStyleId = 'quiff';
        else if (crownRatio <= 0.14) hairStyleId = 'buzz';
        else if (Math.abs(partPosition) >= 0.24) hairStyleId = 'sidepart';
        else if (earExposed && bangsCoverage < 0.12 && crownRatio >= 0.20) hairStyleId = 'slickback';
        else if (sideWidthRatio < 1.15) hairStyleId = 'lowfade';
        else hairStyleId = 'crew';
      }
    }
  }

  const styleObj = HAIR_STYLES.find((s) => s.id === hairStyleId) ?? HAIR_STYLES[0];
  const baseProf = defaultProfileForStyle(styleObj, hairHex);
  const rootHex = rgbToHex(hairR * 0.80, hairG * 0.78, hairB * 0.78);
  const tipHex = rgbToHex(clamp(hairR * 1.16, 0, 255), clamp(hairG * 1.14, 0, 255), clamp(hairB * 1.10, 0, 255));

  const ov = opts.curatedOverrides ?? {};
  const finalBackLen = ov.backLengthRatio ?? backLengthRatio;
  const finalWave = ov.waveAmplitude ?? waveAmplitude;
  const finalBangs = ov.bangsCoverage ?? bangsCoverage;
  const finalCrownLift = ov.crownLiftM ?? crownLiftM;
  const finalPart = ov.partPosition ?? partPosition;
  const finalEar = ov.earExposed ?? (earExposed || hairStyleId === 'halfUpWaves' || hairStyleId === 'slickback' || hairStyleId === 'pompadour' || hairStyleId === 'mohawk');
  const apexMm = round2(clamp(finalCrownLift * 1000, 7.0, 24.0));

  const hairProfile: HairSheetProfile = {
    ...baseProf,
    partPosition: finalPart,
    crownLiftM: finalCrownLift,
    templeVolumeM,
    backVolumeM: round3(clamp(0.011 + crownRatio * 0.018, 0.010, 0.024)),
    leftLengthRatio: ov.backLengthRatio ?? leftLengthRatio,
    rightLengthRatio: ov.backLengthRatio ?? rightLengthRatio,
    backLengthRatio: finalBackLen,
    waveAmplitude: finalWave,
    waveFrequency,
    bangsCoverage: finalBangs,
    halfUpGather: hairStyleId === 'halfUpWaves',
    earExposed: finalEar,
    crownProfileMm: [round2(clamp(apexMm * 0.42, 3.8, 8.5)), apexMm, round2(clamp(apexMm * 1.05, 8.5, 22.0)), round2(clamp(apexMm * 0.75, 6.0, 15.0))],
    rootHex,
    midHex: hairHex,
    tipHex,
  };

  const displayTitle = opts.curatedLabel ? `${opts.curatedLabel} (${styleObj.name})` : styleObj.name;
  return {
    hairStyleId: styleObj.id,
    styleName: styleObj.name,
    hairColor: hairHex,
    hairProfile,
    metrics: {
      crownRatio: round2(crownRatio),
      sideWidthRatio: round2(sideWidthRatio),
      dropRatio: round2(dropRatio),
      bangsCoverage: finalBangs,
      partPosition: finalPart,
      waveAmplitude: finalWave,
      hasTwinPeaks,
      earExposed: finalEar,
      curtainSplit,
    },
    summary: `${displayTitle} (length ${Math.round(finalBackLen * 100)}%, wave ${Math.round(finalWave * 100)}%, bangs ${Math.round(finalBangs * 100)}%)`,
  };
}

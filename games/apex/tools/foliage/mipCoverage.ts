// games/apex/tools/foliage/mipCoverage.ts
//
// Pure-TypeScript RGBA mipmap coverage preservation, alpha-bleed RGB dilation,
// Sobel normal/roughness derivation, and PNG writing for foliage textures.

import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface MipLevelInfo {
  readonly level: number;
  readonly width: number;
  readonly height: number;
  readonly coverage: number;
  readonly alphaScale: number;
  readonly image: RgbaImage;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function clampByte(v: number): number {
  const r = Math.round(v);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

/** Measure fraction of pixels whose alpha (0..1) meets or exceeds `cutoff`. */
export function measureAlphaCoverage(img: RgbaImage, cutoff = 0.38): number {
  const thr = cutoff * 255;
  const total = img.width * img.height;
  if (total === 0) return 0;
  let pass = 0;
  for (let i = 0; i < total; i++) {
    if (img.data[i * 4 + 3] >= thr) pass++;
  }
  return pass / total;
}

/**
 * Dilate RGB color from opaque texels into adjacent transparent pixels so
 * bilinear filtering and mipmaps never bleed black halos around leaves/needles.
 */
export function dilateRgbIntoAlpha(img: RgbaImage, alphaThreshold = 8, passes = 8): RgbaImage {
  const { width: w, height: h } = img;
  const out = new Uint8ClampedArray(img.data);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = out[i * 4 + 3] >= alphaThreshold ? 1 : 0;

  const nextRgb = new Uint8ClampedArray(w * h * 3);
  const nextMask = new Uint8Array(w * h);

  for (let p = 0; p < passes; p++) {
    nextMask.set(mask);
    let filled = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (mask[idx]) {
          nextRgb[idx * 3] = out[idx * 4];
          nextRgb[idx * 3 + 1] = out[idx * 4 + 1];
          nextRgb[idx * 3 + 2] = out[idx * 4 + 2];
          continue;
        }
        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
            const ni = ny * w + nx;
            if (mask[ni]) {
              r += out[ni * 4];
              g += out[ni * 4 + 1];
              b += out[ni * 4 + 2];
              n++;
            }
          }
        }
        if (n > 0) {
          nextRgb[idx * 3] = Math.round(r / n);
          nextRgb[idx * 3 + 1] = Math.round(g / n);
          nextRgb[idx * 3 + 2] = Math.round(b / n);
          nextMask[idx] = 1;
          filled++;
        } else {
          nextRgb[idx * 3] = out[idx * 4];
          nextRgb[idx * 3 + 1] = out[idx * 4 + 1];
          nextRgb[idx * 3 + 2] = out[idx * 4 + 2];
        }
      }
    }
    for (let i = 0; i < w * h; i++) {
      out[i * 4] = nextRgb[i * 3];
      out[i * 4 + 1] = nextRgb[i * 3 + 1];
      out[i * 4 + 2] = nextRgb[i * 3 + 2];
    }
    mask.set(nextMask);
    if (filled === 0) break;
  }
  return { width: w, height: h, data: out };
}

/**
 * Downsample an RGBA image 2× using alpha-weighted RGB filtering so transparent
 * background texels never darken leaf silhouettes, then binary-search an alpha
 * multiplier so the mip level preserves mip-0 alpha-test coverage.
 */
export function buildCoveragePreservingMipChain(
  base: RgbaImage,
  alphaCutoff = 0.38,
  maxLevels = 7,
): MipLevelInfo[] {
  const targetCov = measureAlphaCoverage(base, alphaCutoff);
  const chain: MipLevelInfo[] = [{
    level: 0,
    width: base.width,
    height: base.height,
    coverage: targetCov,
    alphaScale: 1.0,
    image: base,
  }];

  let prev = base;
  for (let level = 1; level <= maxLevels; level++) {
    const w = Math.max(1, prev.width >> 1);
    const h = Math.max(1, prev.height >> 1);
    if (w < 4 || h < 4) break;
    const out = new Uint8ClampedArray(w * h * 4);
    const rawAlpha = new Float32Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let rW = 0, gW = 0, bW = 0, aSum = 0, wSum = 0;
        let rAll = 0, gAll = 0, bAll = 0;
        for (let dy = 0; dy < 2; dy++) {
          const sy = Math.min(prev.height - 1, y * 2 + dy);
          for (let dx = 0; dx < 2; dx++) {
            const sx = Math.min(prev.width - 1, x * 2 + dx);
            const si = (sy * prev.width + sx) * 4;
            const a = prev.data[si + 3] / 255;
            rAll += prev.data[si];
            gAll += prev.data[si + 1];
            bAll += prev.data[si + 2];
            rW += prev.data[si] * a;
            gW += prev.data[si + 1] * a;
            bW += prev.data[si + 2] * a;
            wSum += a;
            aSum += a;
          }
        }
        const di = y * w + x;
        if (wSum > 1e-4) {
          out[di * 4] = clampByte(rW / wSum);
          out[di * 4 + 1] = clampByte(gW / wSum);
          out[di * 4 + 2] = clampByte(bW / wSum);
        } else {
          out[di * 4] = clampByte(rAll * 0.25);
          out[di * 4 + 1] = clampByte(gAll * 0.25);
          out[di * 4 + 2] = clampByte(bAll * 0.25);
        }
        rawAlpha[di] = aSum * 0.25;
      }
    }

    // Binary search alpha scale factor `k` in [0.5, 4.0] to match mip-0 alpha-test coverage.
    let lo = 0.5, hi = 4.0, bestScale = 1.0, bestErr = Infinity;
    for (let it = 0; it < 18; it++) {
      const mid = (lo + hi) * 0.5;
      let pass = 0;
      for (let i = 0; i < w * h; i++) {
        if (Math.min(1, rawAlpha[i] * mid) >= alphaCutoff) pass++;
      }
      const cov = pass / (w * h);
      const err = Math.abs(cov - targetCov);
      if (err < bestErr) { bestErr = err; bestScale = mid; }
      if (cov < targetCov) lo = mid; else hi = mid;
    }

    for (let i = 0; i < w * h; i++) {
      out[i * 4 + 3] = clampByte(clamp01(rawAlpha[i] * bestScale) * 255);
    }
    const mipImg: RgbaImage = { width: w, height: h, data: out };
    chain.push({
      level,
      width: w,
      height: h,
      coverage: measureAlphaCoverage(mipImg, alphaCutoff),
      alphaScale: Number(bestScale.toFixed(4)),
      image: mipImg,
    });
    prev = mipImg;
  }
  return chain;
}

/**
 * Derive an OpenGL +Y-up tangent-space normal map from a heightfield.
 * Set `wrap = true` for seamless tiling bark textures.
 */
export function heightToNormalMap(
  height: Float32Array,
  w: number,
  h: number,
  strength: number,
  wrap = false,
): RgbaImage {
  const out = new Uint8ClampedArray(w * h * 4);
  const at = (x: number, y: number): number => {
    const cx = wrap ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const cy = wrap ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return height[cy * w + cx];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = at(x - 1, y - 1), tc = at(x, y - 1), tr = at(x + 1, y - 1);
      const ml = at(x - 1, y), mr = at(x + 1, y);
      const bl = at(x - 1, y + 1), bc = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      const nx = -dx * strength;
      const ny = dy * strength;
      const nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const o = (y * w + x) * 4;
      out[o] = clampByte((nx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = clampByte((ny * inv * 0.5 + 0.5) * 255);
      out[o + 2] = clampByte((nz * inv * 0.5 + 0.5) * 255);
      out[o + 3] = 255;
    }
  }
  return { width: w, height: h, data: out };
}

/** Write an RGBA buffer to disk as a PNG file. */
export function writePngRgba(filePath: string, img: RgbaImage): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const png = new PNG({ width: img.width, height: img.height, filterType: 4 });
  png.data.set(img.data);
  const buf = PNG.sync.write(png);
  fs.writeFileSync(filePath, buf);
}

/** Read a PNG file into an RGBA buffer. */
export function readPngRgba(filePath: string): RgbaImage {
  const buf = fs.readFileSync(filePath);
  const png = PNG.sync.read(buf);
  return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
}

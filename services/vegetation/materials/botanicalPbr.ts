// services/vegetation/materials/botanicalPbr.ts
//
// Platform-wide Botanical PBR Texture Pipeline for Plajah Vegetation.
// Given any scanned botanical leaf/bough albedo PNG with alpha (e.g. pine_color.png, oak_color.png,
// ash_color.png, aspen_color.png, Poly Haven / ambientCG scans), derives paired WebGPU-safe PBR maps
// once on load into fixed-size canvases (zero .dispose() or .source swaps):
//   1. `albedoMap`    — alpha-dilated RGB (bleeds leaf color 4px into transparent border so mipmaps
//                       never develop dark/white alpha fringes at 40-200 m distance)
//   2. `normalMap`    — 3x3 Sobel tangent-space normal (midrib/veins/needles + curved edge bevel)
//   3. `roughnessMap` — waxy botanical cuticle roughness (smooth lamina ~0.38-0.48, veins/twigs ~0.72-0.86)

import * as THREE from 'three/webgpu';

export interface BotanicalLeafPbrSet {
  albedoMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  ready: Promise<void>;
}

const pbrCache = new Map<string, BotanicalLeafPbrSet>();

function makeSolidCanvas(size: number, r: number, g: number, b: number, a = 255): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
  ctx.fillRect(0, 0, size, size);
  return c;
}

/**
 * Dilate opaque leaf RGB pixels outward into transparent padding (4-pass morphological bleed)
 * so linear filtering & mipmapping never average transparent black/white into leaf edges.
 */
function dilateAlphaRgb(px: Uint8ClampedArray, w: number, h: number, passes = 4): Uint8ClampedArray {
  let cur = new Uint8ClampedArray(px);
  let nxt = new Uint8ClampedArray(px);
  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];

  // Track which pixels currently hold valid color data (alpha > 20 or filled by previous pass)
  let valid = new Uint8Array(w * h);
  let nextValid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (cur[i * 4 + 3] > 24) valid[i] = 1;
  }

  for (let p = 0; p < passes; p++) {
    nxt.set(cur);
    nextValid.set(valid);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (valid[idx]) continue;
        let sr = 0, sg = 0, sb = 0, cnt = 0;
        for (let d = 0; d < dirs.length; d++) {
          const nx = x + dirs[d][0];
          const ny = y + dirs[d][1];
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (!valid[nIdx]) continue;
          const o = nIdx * 4;
          sr += cur[o];
          sg += cur[o + 1];
          sb += cur[o + 2];
          cnt++;
        }
        if (cnt > 0) {
          const o = idx * 4;
          nxt[o] = Math.round(sr / cnt);
          nxt[o + 1] = Math.round(sg / cnt);
          nxt[o + 2] = Math.round(sb / cnt);
          // Preserve original alpha untouched!
          nextValid[idx] = 1;
        }
      }
    }
    const tmpC = cur; cur = nxt; nxt = tmpC;
    const tmpV = valid; valid = nextValid; nextValid = tmpV;
  }
  return cur;
}

function buildPbrBuffers(
  img: CanvasImageSource,
  size: number,
  normalStrength: number,
): {
  albData: ImageData;
  nrmData: ImageData;
  rghData: ImageData;
} {
  const srcC = document.createElement('canvas');
  srcC.width = srcC.height = size;
  const sCtx = srcC.getContext('2d', { willReadFrequently: true })!;
  sCtx.clearRect(0, 0, size, size);
  sCtx.drawImage(img, 0, 0, size, size);
  const raw = sCtx.getImageData(0, 0, size, size);
  const dilated = dilateAlphaRgb(raw.data, size, size, 4);

  const albData = new ImageData(new Uint8ClampedArray(dilated), size, size);
  const nrmData = new ImageData(size, size);
  const rghData = new ImageData(size, size);
  const nd = nrmData.data;
  const rd = rghData.data;

  // Height proxy for botanical relief: healthy green lamina rises gently over darker veins/twigs,
  // while alpha bevel rounds leaf and needle edges cleanly.
  const ht = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    const r = dilated[o] / 255;
    const g = dilated[o + 1] / 255;
    const b = dilated[o + 2] / 255;
    const a = dilated[o + 3] / 255;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    ht[i] = (lum * 0.68 + g * 0.32) * Math.min(1, a * 1.15);
  }

  const at = (x: number, y: number) => {
    const cx = x < 0 ? 0 : x >= size ? size - 1 : x;
    const cy = y < 0 ? 0 : y >= size ? size - 1 : y;
    return ht[cy * size + cx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const tl = at(x - 1, y - 1), tc = at(x, y - 1), tr = at(x + 1, y - 1);
      const ml = at(x - 1, y),                        mr = at(x + 1, y);
      const bl = at(x - 1, y + 1), bc = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      const nx = -dx * normalStrength;
      const ny = dy * normalStrength;
      const nz = 1.0;
      const invL = 1 / Math.hypot(nx, ny, nz);
      const o = idx * 4;
      nd[o] = Math.round((nx * invL * 0.5 + 0.5) * 255);
      nd[o + 1] = Math.round((ny * invL * 0.5 + 0.5) * 255);
      nd[o + 2] = Math.round((nz * invL * 0.5 + 0.5) * 255);
      nd[o + 3] = 255;

      // Waxy botanical cuticle roughness: smooth lamina (~0.38-0.50), rougher stems/veins (~0.70-0.86)
      const gradMag = Math.min(1, Math.hypot(dx, dy) * 2.4);
      const rough = Math.max(0.34, Math.min(0.88, 0.42 + gradMag * 0.34 + (1 - ht[idx]) * 0.14));
      const rb = Math.round(rough * 255);
      rd[o] = rb;
      rd[o + 1] = rb;
      rd[o + 2] = rb;
      rd[o + 3] = 255;
    }
  }

  return { albData, nrmData, rghData };
}

/**
 * Load a scanned leaf/bough sheet and synthesize paired alpha-dilated Albedo + Tangent Normal +
 * Waxy Cuticle Roughness textures in fixed-size GPU-safe canvases.
 */
export function getBotanicalLeafPbrMaps(
  albedoUrl: string,
  opts: { size?: number; normalStrength?: number } = {},
): BotanicalLeafPbrSet {
  const size = opts.size ?? 512;
  const normalStrength = opts.normalStrength ?? 2.7;
  const key = `${albedoUrl}|${size}|${normalStrength.toFixed(2)}`;
  const cached = pbrCache.get(key);
  if (cached) return cached;

  // SSR / Node test safety
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    const empty = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    empty.needsUpdate = true;
    const stub: BotanicalLeafPbrSet = {
      albedoMap: empty as unknown as THREE.CanvasTexture,
      normalMap: empty as unknown as THREE.CanvasTexture,
      roughnessMap: empty as unknown as THREE.CanvasTexture,
      ready: Promise.resolve(),
    };
    pbrCache.set(key, stub);
    return stub;
  }

  const albC = makeSolidCanvas(size, 74, 108, 52, 0);
  const nrmC = makeSolidCanvas(size, 128, 128, 255, 255);
  const rghC = makeSolidCanvas(size, 148, 148, 148, 255);

  const albedoMap = new THREE.CanvasTexture(albC);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.anisotropy = 8;
  albedoMap.generateMipmaps = true;
  albedoMap.minFilter = THREE.LinearMipmapLinearFilter;
  albedoMap.needsUpdate = true;

  const normalMap = new THREE.CanvasTexture(nrmC);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.anisotropy = 4;
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rghC);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = 4;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.needsUpdate = true;

  const ready = new Promise<void>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const { albData, nrmData, rghData } = buildPbrBuffers(img, size, normalStrength);
        albC.getContext('2d')!.putImageData(albData, 0, 0);
        nrmC.getContext('2d')!.putImageData(nrmData, 0, 0);
        rghC.getContext('2d')!.putImageData(rghData, 0, 0);
        albedoMap.needsUpdate = true;
        normalMap.needsUpdate = true;
        roughnessMap.needsUpdate = true;
      } catch {
        // Keep safe neutral fallbacks if image taint prevents pixel readback
      }
      resolve();
    };
    img.onerror = () => resolve();
    img.src = albedoUrl;
  });

  const set: BotanicalLeafPbrSet = { albedoMap, normalMap, roughnessMap, ready };
  pbrCache.set(key, set);
  return set;
}

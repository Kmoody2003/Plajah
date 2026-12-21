// games/apex/tools/foliage/proceduralTextures.ts
//
// 100% original Plajah procedural PBR botanical textures (CC0 / first-party owned):
//   - Conifer Douglas-fir needle spray RGBA (512x512) + normal + roughness + thickness
//   - Deciduous White-Oak lobed-leaf twig spray RGBA (512x512) + normal + roughness + thickness
//   - Seamless conifer furrowed bark (512x512) + normal + roughness
//   - Seamless deciduous white-oak blocky bark (512x512) + normal + roughness
//
// Features:
//   - Open botanical gaps inside each spray (~40-50% alpha coverage, zero solid blobs).
//   - RGB dilation into transparent background to eliminate dark mipmap fringes.
//   - Verified mip-coverage preservation across levels 0..6.

import path from 'node:path';
import {
  buildCoveragePreservingMipChain,
  clamp01,
  clampByte,
  dilateRgbIntoAlpha,
  heightToNormalMap,
  writePngRgba,
  type MipLevelInfo,
  type RgbaImage,
} from './mipCoverage';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic periodic 2D hash for seamless bark tiling. */
function hash2Periodic(ix: number, iy: number, px: number, py: number, seed: number): number {
  const x = ((ix % px) + px) % px;
  const y = ((iy % py) + py) % py;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicValueNoise(x: number, y: number, px: number, py: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2Periodic(ix, iy, px, py, seed);
  const b = hash2Periodic(ix + 1, iy, px, py, seed);
  const c = hash2Periodic(ix, iy + 1, px, py, seed);
  const d = hash2Periodic(ix + 1, iy + 1, px, py, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function periodicFbm(u: number, v: number, baseX: number, baseY: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    const px = baseX << o, py = baseY << o;
    sum += amp * periodicValueNoise(u * px, v * py, px, py, seed + o * 97);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function makeCanvasBuffers(size: number) {
  return {
    col: new Uint8ClampedArray(size * size * 4),
    ht: new Float32Array(size * size),
    rgh: new Float32Array(size * size).fill(0.55),
    thick: new Float32Array(size * size).fill(0.0),
  };
}

function blendPixel(
  buf: ReturnType<typeof makeCanvasBuffers>,
  size: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a: number,
  height: number,
  rough: number,
  thickness: number,
): void {
  if (x < 0 || x >= size || y < 0 || y >= size || a <= 0.004) return;
  const i = y * size + x;
  const o = i * 4;
  const dstA = buf.col[o + 3] / 255;
  const outA = a + dstA * (1 - a);
  if (outA < 1e-4) return;
  const wSrc = a / outA;
  buf.col[o] = clampByte(r * wSrc + buf.col[o] * (1 - wSrc));
  buf.col[o + 1] = clampByte(g * wSrc + buf.col[o + 1] * (1 - wSrc));
  buf.col[o + 2] = clampByte(b * wSrc + buf.col[o + 2] * (1 - wSrc));
  buf.col[o + 3] = clampByte(outA * 255);
  buf.ht[i] = Math.max(buf.ht[i], height);
  buf.rgh[i] = rough * wSrc + buf.rgh[i] * (1 - wSrc);
  buf.thick[i] = thickness * wSrc + buf.thick[i] * (1 - wSrc);
}

/** Rasterize a tapered rounded segment (woody twigs & stems). */
function drawTwig(
  buf: ReturnType<typeof makeCanvasBuffers>,
  size: number,
  x0: number, y0: number, x1: number, y1: number,
  r0: number, r1: number,
  c0: [number, number, number], c1: [number, number, number],
  baseHeight: number,
): void {
  const minX = Math.max(0, Math.floor(Math.min(x0, x1) - Math.max(r0, r1) - 2));
  const maxX = Math.min(size - 1, Math.ceil(Math.max(x0, x1) + Math.max(r0, r1) + 2));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1) - Math.max(r0, r1) - 2));
  const maxY = Math.min(size - 1, Math.ceil(Math.max(y0, y1) + Math.max(r0, r1) + 2));
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const t = clamp01(((x - x0) * dx + (y - y0) * dy) / len2);
      const px = x0 + dx * t, py = y0 + dy * t;
      const rad = r0 + (r1 - r0) * t;
      const d = Math.hypot(x - px, y - py);
      if (d > rad + 1) continue;
      const aa = clamp01(rad + 0.5 - d);
      const arch = Math.sqrt(Math.max(0, 1 - Math.min(1, d / Math.max(0.5, rad)) ** 2));
      const shade = 0.72 + 0.34 * arch;
      blendPixel(
        buf, size, x, y,
        (c0[0] + (c1[0] - c0[0]) * t) * shade,
        (c0[1] + (c1[1] - c0[1]) * t) * shade,
        (c0[2] + (c1[2] - c0[2]) * t) * shade,
        aa,
        baseHeight + arch * 0.25,
        0.84 - arch * 0.08,
        0.08,
      );
    }
  }
}

/** Rasterize one individual tapered conifer needle with curved profile & waxy highlight. */
function drawNeedle(
  buf: ReturnType<typeof makeCanvasBuffers>,
  size: number,
  bx: number, by: number, ang: number, len: number, width: number, curve: number,
  tint: number, tipBright: number, layerH: number,
): void {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const nx = -sa, ny = ca;
  const steps = Math.ceil(len * 1.5);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const bend = Math.sin(t * Math.PI * 0.85) * curve * len;
    const cx = bx + ca * (t * len) + nx * bend;
    const cy = by + sa * (t * len) + ny * bend;
    // Needle tapers cleanly to a fine sharp point
    const halfW = width * Math.pow(1 - t * 0.88, 0.75);
    const span = Math.ceil(halfW + 1);
    for (let k = -span; k <= span; k++) {
      const px = Math.round(cx + nx * k);
      const py = Math.round(cy + ny * k);
      const dist = Math.abs(k);
      const aa = clamp01(halfW + 0.45 - dist);
      if (aa <= 0) continue;
      const ridge = clamp01(1 - dist / Math.max(0.5, halfW));
      // Deep conifer emerald base -> slightly warmer olive sunlit new-growth tip
      const r = (24 + 42 * t * tipBright + 12 * ridge) * tint;
      const g = (48 + 74 * t * tipBright + 16 * ridge) * tint;
      const b = (22 + 20 * t * tipBright + 8 * ridge) * tint;
      const rough = 0.48 - ridge * 0.10 + (1 - t) * 0.08;
      const thick = 0.34 + 0.62 * t; // thin translucent needle tip
      blendPixel(buf, size, px, py, r, g, b, aa, layerH + ridge * 0.14 + t * 0.04, rough, thick);
    }
  }
}

/** Generate 512x512 Douglas-fir needle branchlet spray PBR maps. */
export function generateConiferSprayMaps(size = 512): {
  col: RgbaImage; nrm: RgbaImage; rgh: RgbaImage; thick: RgbaImage; mips: MipLevelInfo[];
} {
  const buf = makeCanvasBuffers(size);
  const R = mulberry32(4109);

  // Build hierarchical branchlet skeleton: main rachis + 5 pairs of asymmetric lateral shoots.
  const shoots: { x0: number; y0: number; x1: number; y1: number; r0: number; r1: number; depth: number }[] = [];
  const mainPts: [number, number][] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const x = size * 0.5 + Math.sin(t * 3.1) * 14 * (1 - t * 0.3);
    const y = size * (0.97 - t * 0.80);
    mainPts.push([x, y]);
    if (i > 0) {
      shoots.push({
        x0: mainPts[i - 1][0], y0: mainPts[i - 1][1], x1: x, y1: y,
        r0: 5.2 * (1 - (i - 1) / 7), r1: 5.2 * (1 - i / 7) + 1.0, depth: 0,
      });
    }
  }

  for (let i = 1; i < mainPts.length; i++) {
    const t = i / (mainPts.length - 1);
    const [ox, oy] = mainPts[i];
    for (const side of [-1, 1] as const) {
      if (t < 0.18 && R() < 0.25) continue;
      const shootLen = size * (0.39 - t * 0.20) * (0.78 + R() * 0.38);
      const ang = -Math.PI * 0.5 + side * (0.78 + (1 - t) * 0.26 + (R() - 0.5) * 0.16);
      const mx = ox + Math.cos(ang) * shootLen * 0.52;
      const my = oy + Math.sin(ang) * shootLen * 0.52;
      const tx = mx + Math.cos(ang - side * 0.16) * shootLen * 0.48;
      const ty = my + Math.sin(ang - side * 0.16) * shootLen * 0.48;
      shoots.push({ x0: ox, y0: oy, x1: mx, y1: my, r0: 3.1 * (1 - t * 0.5), r1: 2.2 * (1 - t * 0.5), depth: 1 });
      shoots.push({ x0: mx, y0: my, x1: tx, y1: ty, r0: 2.2 * (1 - t * 0.5), r1: 1.0, depth: 1 });

      // Tertiary sub-twiglet for lush open feathering
      if (t < 0.72) {
        for (const subSide of [-1, 1] as const) {
          if (R() < 0.28) continue;
          const sAng = ang + subSide * (0.58 + R() * 0.22);
          const sLen = shootLen * (0.42 + R() * 0.16);
          shoots.push({
            x0: mx, y0: my,
            x1: mx + Math.cos(sAng) * sLen, y1: my + Math.sin(sAng) * sLen,
            r0: 1.6, r1: 0.7, depth: 2,
          });
        }
      }
    }
  }

  // Pass 1: Back darker needle layer for dense interior shading
  for (const s of shoots) {
    const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
    const sAng = Math.atan2(s.y1 - s.y0, s.x1 - s.x0);
    const count = Math.max(8, Math.round(len * (s.depth === 0 ? 0.34 : 0.38)));
    for (let i = 0; i < count; i++) {
      const f = i / Math.max(1, count - 1);
      const bx = s.x0 + (s.x1 - s.x0) * f;
      const by = s.y0 + (s.y1 - s.y0) * f;
      for (const side of [-1, 1] as const) {
        if (R() < 0.08) continue;
        const nAng = sAng + side * (0.62 + R() * 0.44);
        const nLen = (18 + R() * 22) * (1 - f * 0.26) * (s.depth === 2 ? 0.78 : 1.0);
        drawNeedle(buf, size, bx, by, nAng, nLen, 2.3 + R() * 0.7, side * (R() - 0.3) * 0.08, 0.72 + R() * 0.22, 0.78, 0.22 + f * 0.12);
      }
    }
  }

  // Pass 2: Woody branchlet stems
  for (const s of shoots) {
    drawTwig(buf, size, s.x0, s.y0, s.x1, s.y1, s.r0, s.r1, [74, 48, 32], [92, 64, 38], 0.38);
  }

  // Pass 3: Sunlit outer needles catching light
  for (const s of shoots) {
    const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
    const sAng = Math.atan2(s.y1 - s.y0, s.x1 - s.x0);
    const count = Math.max(6, Math.round(len * (s.depth === 0 ? 0.28 : 0.34)));
    for (let i = 0; i < count; i++) {
      const f = i / Math.max(1, count - 1);
      const bx = s.x0 + (s.x1 - s.x0) * f;
      const by = s.y0 + (s.y1 - s.y0) * f;
      for (const side of [-1, 1] as const) {
        if (R() < 0.14) continue;
        const nAng = sAng + side * (0.48 + R() * 0.42);
        const nLen = (16 + R() * 20) * (1 - f * 0.24) * (s.depth === 2 ? 0.80 : 1.0);
        drawNeedle(buf, size, bx, by, nAng, nLen, 2.1 + R() * 0.6, side * (R() - 0.35) * 0.1, 0.94 + R() * 0.24, 1.08 + f * 0.18, 0.56 + f * 0.16);
      }
    }
  }

  const rawCol: RgbaImage = { width: size, height: size, data: buf.col };
  const dilated = dilateRgbIntoAlpha(rawCol, 16, 10);
  const mips = buildCoveragePreservingMipChain(dilated, 0.38, 6);
  const nrm = heightToNormalMap(buf.ht, size, size, 5.2, false);
  const rgh = scalarToGrayscaleRgba(buf.rgh, size, size);
  const thick = scalarToGrayscaleRgba(buf.thick, size, size);
  return { col: dilated, nrm, rgh, thick, mips };
}

/** Rasterize one lobed white-oak leaf with serrated-rounded sinuses and central/lateral veins. */
function drawOakLeaf(
  buf: ReturnType<typeof makeCanvasBuffers>,
  size: number,
  bx: number, by: number, ang: number, len: number, maxHalfW: number,
  colorBase: [number, number, number], layerH: number, randSeed: number,
): void {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const nx = -sa, ny = ca;
  const cx = bx + ca * len * 0.5;
  const cy = by + sa * len * 0.5;
  const pad = Math.ceil(Math.max(len * 0.65, maxHalfW * 1.4) + 3);
  const xMin = Math.max(0, Math.floor(cx - pad));
  const xMax = Math.min(size - 1, Math.ceil(cx + pad));
  const yMin = Math.max(0, Math.floor(cy - pad));
  const yMax = Math.min(size - 1, Math.ceil(cy + pad));

  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) {
      const dx = x - bx, dy = y - by;
      const along = dx * ca + dy * sa;
      if (along < -2 || along > len + 2) continue;
      const u = clamp01(along / len);
      const lat = dx * nx + dy * ny;
      const absLat = Math.abs(lat);
      // Classic obovate lobed oak profile: 4 rounded lateral lobes tapering to base petiole.
      const envelope = Math.sin(Math.pow(u, 0.72) * Math.PI) * (0.48 + 0.62 * Math.pow(u, 0.45));
      const lobeMod = 0.72 + 0.34 * Math.sin(u * Math.PI * 6.5 - 0.8 + randSeed * 0.25);
      const localW = maxHalfW * envelope * lobeMod;
      if (absLat > localW + 1.0) continue;
      const aa = clamp01(localW + 0.5 - absLat);
      if (aa <= 0) continue;

      const vFrac = localW > 0.5 ? absLat / localW : 0;
      const midrib = Math.exp(-Math.pow(absLat / Math.max(1.2, 2.2 * (1 - u * 0.6)), 2));
      const veinPattern = Math.pow(Math.abs(Math.sin((u * 5.2 - vFrac * 1.35) * Math.PI)), 16);
      const cup = Math.sin(vFrac * Math.PI) * 0.22;
      // Organic chlorophyll mottling & subtle insect/sun speckling breaks up flat vector color
      const mottle = periodicValueNoise(x * 0.06, y * 0.06, 64, 64, 307 + Math.round(randSeed * 50));
      const micro = periodicValueNoise(x * 0.22, y * 0.22, 128, 128, 911);
      const shade = 0.72 + 0.24 * u + 0.14 * cup - 0.10 * midrib + (mottle - 0.5) * 0.26 + (micro - 0.5) * 0.12;
      const veinMix = Math.max(midrib * 0.62, veinPattern * 0.30 * (1 - vFrac * 0.5));
      const r = (colorBase[0] * shade) * (1 - veinMix) + (colorBase[0] + 30) * veinMix;
      const g = (colorBase[1] * shade) * (1 - veinMix) + (colorBase[1] + 34) * veinMix;
      const b = (colorBase[2] * shade) * (1 - veinMix) + (colorBase[2] + 14) * veinMix;
      const h = layerH + cup * 0.18 - midrib * 0.05 + veinPattern * 0.03 + (micro - 0.5) * 0.04;
      const rough = 0.38 + veinMix * 0.32 + vFrac * 0.08 + (mottle - 0.5) * 0.12;
      // Thin leaf lamina toward outer lobe rims transmits sunlit subsurface glow!
      const thick = clamp01(0.30 + 0.64 * vFrac - midrib * 0.34 + u * 0.10);
      blendPixel(buf, size, x, y, r, g, b, aa, h, rough, thick);
    }
  }
}

/** Generate 512x512 White-Oak deciduous leaf twig spray PBR maps. */
export function generateDeciduousSprayMaps(size = 512): {
  col: RgbaImage; nrm: RgbaImage; rgh: RgbaImage; thick: RgbaImage; mips: MipLevelInfo[];
} {
  const buf = makeCanvasBuffers(size);
  const R = mulberry32(9327);

  // Forking woody twiglet scaffolding (slender crooked outer tips)
  const twigs: [number, number, number, number, number, number][] = [
    [size * 0.50, size * 0.94, size * 0.48, size * 0.64, 4.4, 3.0],
    [size * 0.48, size * 0.64, size * 0.52, size * 0.28, 3.0, 1.5],
    [size * 0.48, size * 0.64, size * 0.24, size * 0.45, 2.7, 1.3],
    [size * 0.48, size * 0.64, size * 0.75, size * 0.47, 2.6, 1.3],
    [size * 0.52, size * 0.38, size * 0.31, size * 0.20, 1.8, 0.9],
    [size * 0.52, size * 0.36, size * 0.70, size * 0.21, 1.8, 0.9],
    [size * 0.36, size * 0.54, size * 0.20, size * 0.64, 1.9, 0.9],
    [size * 0.62, size * 0.55, size * 0.80, size * 0.65, 1.9, 0.9],
  ];

  // Anchor leaves with realistic fullness (~35-42% coverage) & open negative-space bays
  const leafAnchors: { x: number; y: number; ang: number; len: number; wid: number; depth: number }[] = [];
  for (let ti = 0; ti < twigs.length; ti++) {
    const [x0, y0, x1, y1] = twigs[ti];
    const tAng = Math.atan2(y1 - y0, x1 - x0);
    const count = ti === 0 ? 3 : 5;
    for (let k = 0; k < count; k++) {
      const f = ti === 0 ? 0.45 + k * 0.28 : 0.22 + (k / Math.max(1, count - 1)) * 0.76;
      const side = k % 2 === 0 ? -1 : 1;
      leafAnchors.push({
        x: x0 + (x1 - x0) * f + (R() - 0.5) * 14,
        y: y0 + (y1 - y0) * f + (R() - 0.5) * 14,
        ang: tAng + side * (0.58 + R() * 0.62),
        len: 80 + R() * 42,
        wid: 29 + R() * 14,
        depth: R(),
      });
    }
    if (ti > 0) {
      leafAnchors.push({ x: x1, y: y1, ang: tAng + (R() - 0.5) * 0.42, len: 86 + R() * 32, wid: 30 + R() * 13, depth: 0.92 });
      leafAnchors.push({ x: x1, y: y1, ang: tAng + (R() < 0.5 ? -0.65 : 0.65), len: 74 + R() * 28, wid: 26 + R() * 12, depth: 0.35 });
    }
  }

  const backLeaves = leafAnchors.filter((l) => l.depth < 0.46);
  const frontLeaves = leafAnchors.filter((l) => l.depth >= 0.46);

  for (const l of backLeaves) {
    // Muted Great Lakes summer forest olive-green (less neon/cartoon saturation!)
    const c: [number, number, number] = [38 + R() * 18, 60 + R() * 20, 24 + R() * 10];
    drawOakLeaf(buf, size, l.x, l.y, l.ang, l.len, l.wid, c, 0.24 + l.depth * 0.2, R());
  }

  for (const [x0, y0, x1, y1, r0, r1] of twigs) {
    drawTwig(buf, size, x0, y0, x1, y1, r0, r1, [68, 54, 38], [86, 68, 46], 0.42);
  }

  for (const l of frontLeaves) {
    const warm = R() > 0.72 ? 16 : 0;
    const c: [number, number, number] = [56 + warm + R() * 22, 86 + R() * 24, 30 + R() * 12];
    drawOakLeaf(buf, size, l.x, l.y, l.ang, l.len, l.wid, c, 0.56 + (l.depth - 0.46) * 0.35, R());
  }

  const rawCol: RgbaImage = { width: size, height: size, data: buf.col };
  const dilated = dilateRgbIntoAlpha(rawCol, 16, 10);
  const mips = buildCoveragePreservingMipChain(dilated, 0.38, 6);
  const nrm = heightToNormalMap(buf.ht, size, size, 4.4, false);
  const rgh = scalarToGrayscaleRgba(buf.rgh, size, size);
  const thick = scalarToGrayscaleRgba(buf.thick, size, size);
  return { col: dilated, nrm, rgh, thick, mips };
}

/** Periodic anisotropic Worley cell crack distance for crisp flaky bark plates. */
function periodicBarkPlates(u: number, v: number, cellsX: number, cellsY: number, seed: number): { edge: number; cellVal: number } {
  const gx = u * cellsX, gy = v * cellsY;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  let d1 = 9, d2 = 9, bestVal = 0.5;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy;
      const fx = cx + 0.18 + 0.64 * hash2Periodic(cx, cy, cellsX, cellsY, seed);
      const fy = cy + 0.18 + 0.64 * hash2Periodic(cx, cy, cellsX, cellsY, seed + 53);
      const dist = Math.hypot((gx - fx) * 1.15, (gy - fy) * 0.85);
      if (dist < d1) {
        d2 = d1; d1 = dist;
        bestVal = hash2Periodic(cx, cy, cellsX, cellsY, seed + 193);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return { edge: clamp01((d2 - d1) * 2.1), cellVal: bestVal };
}

/** Seamless 512x512 crisp furrowed bark PBR set (domain-warped flaky plates + deep cracks + grit + lichen). */
export function generateSeamlessBarkMaps(
  kind: 'conifer' | 'deciduous',
  size = 512,
): { col: RgbaImage; nrm: RgbaImage; rgh: RgbaImage } {
  const seed = kind === 'conifer' ? 701 : 1217;
  const col = new Uint8ClampedArray(size * size * 4);
  const ht = new Float32Array(size * size);
  const rgh = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Domain warp breaks vertical regularity completely!
      const warpX = (periodicFbm(u, v, 8, 4, 3, seed + 19) - 0.5) * 0.08;
      const warpY = (periodicFbm(u, v, 6, 6, 2, seed + 47) - 0.5) * 0.05;
      const uw = u + warpX, vw = v + warpY;

      const major = periodicBarkPlates(uw, vw, kind === 'conifer' ? 14 : 12, kind === 'conifer' ? 3 : 3, seed);
      const minor = periodicBarkPlates(uw + 0.37, vw + 0.19, kind === 'conifer' ? 32 : 28, kind === 'conifer' ? 7 : 8, seed + 313);
      const ridge = periodicFbm(uw, vw * 0.45, 28, 4, 4, seed + 89);
      const grit = periodicFbm(u, v, 64, 64, 2, seed + 173);
      const fine = hash2Periodic(x, y, size, size, seed + 409) * 0.14;

      // Sharp vertical fibrous fissures + elongated flaky plates (not rounded cobblestones!)
      const crackMask = Math.pow(clamp01(major.edge * 1.18), kind === 'conifer' ? 0.56 : 0.48);
      const subCrack = Math.pow(clamp01(minor.edge * 1.32), 0.72);
      const plateau = (0.56 + major.cellVal * 0.32) * crackMask * (0.72 + 0.28 * subCrack);
      const h = clamp01(plateau * 0.54 + ridge * 0.32 + grit * 0.16 + fine * 0.08 - 0.10);

      const crevice = clamp01(1 - crackMask * 1.25);
      const moss = clamp01((periodicFbm(u, v, 8, 6, 3, seed + 131) - 0.56) * 3.8) * (0.35 + crevice * 0.65);
      const lichen = kind === 'deciduous'
        ? clamp01((periodicFbm(u + 0.2, v, 14, 14, 2, seed + 577) - 0.72) * 5.0) * crackMask
        : 0;

      const i = y * size + x;
      ht[i] = h;
      let r: number, g: number, b: number;
      if (kind === 'conifer') {
        // Rich flaky Douglas-fir reddish cinnamon plates over charcoal-umber crevices
        const warmFlake = major.cellVal * 26;
        r = 24 + h * 78 + warmFlake + (grit - 0.5) * 26 + fine * 14;
        g = 17 + h * 46 + warmFlake * 0.52 + (grit - 0.5) * 18 + fine * 10;
        b = 13 + h * 30 + warmFlake * 0.28 + (grit - 0.5) * 12 + fine * 8;
      } else {
        // Craggy weathered white-oak ash-brown ridges over deep sepia fissures
        const flake = major.cellVal * 24;
        r = 26 + h * 78 + flake + (grit - 0.5) * 24 + fine * 14;
        g = 24 + h * 70 + flake * 0.90 + (grit - 0.5) * 22 + fine * 12;
        b = 20 + h * 56 + flake * 0.76 + (grit - 0.5) * 18 + fine * 10;
      }
      // Subtle forest moss tucked into damp deep bark fissures
      r = r * (1 - moss * 0.58) + 38 * (moss * 0.58);
      g = g * (1 - moss * 0.58) + 58 * (moss * 0.58);
      b = b * (1 - moss * 0.58) + 28 * (moss * 0.58);
      // Pale crusty lichen flecks on mature oak bark ridges
      r = r * (1 - lichen * 0.45) + 128 * (lichen * 0.45);
      g = g * (1 - lichen * 0.45) + 136 * (lichen * 0.45);
      b = b * (1 - lichen * 0.45) + 114 * (lichen * 0.45);

      const o = i * 4;
      col[o] = clampByte(r);
      col[o + 1] = clampByte(g);
      col[o + 2] = clampByte(b);
      col[o + 3] = 255;
      rgh[i] = clamp01(0.95 - h * 0.20 + crevice * 0.08 + (grit - 0.5) * 0.08);
    }
  }
  return {
    col: { width: size, height: size, data: col },
    nrm: heightToNormalMap(ht, size, size, kind === 'conifer' ? 8.2 : 7.4, true),
    rgh: scalarToGrayscaleRgba(rgh, size, size),
  };
}

function scalarToGrayscaleRgba(buf: Float32Array, w: number, h: number): RgbaImage {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = clampByte(clamp01(buf[i]) * 255);
    const o = i * 4;
    out[o] = v; out[o + 1] = v; out[o + 2] = v; out[o + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

export interface GeneratedTextureReport {
  readonly files: Record<string, { width: number; height: number; file: string }>;
  readonly mipCoverage: Record<string, { level: number; width: number; height: number; coverage: number; alphaScale: number }[]>;
}

/** Generate and write all foliage PBR PNG sets into `outDir`. */
export function writeAllFoliageTextures(outDir: string): GeneratedTextureReport {
  const conSpray = generateConiferSprayMaps(512);
  const decSpray = generateDeciduousSprayMaps(512);
  const conBark = generateSeamlessBarkMaps('conifer', 512);
  const decBark = generateSeamlessBarkMaps('deciduous', 512);

  const writes: [string, RgbaImage][] = [
    ['conifer_spray_col.png', conSpray.col],
    ['conifer_spray_nrm.png', conSpray.nrm],
    ['conifer_spray_rgh.png', conSpray.rgh],
    ['conifer_spray_thick.png', conSpray.thick],
    ['deciduous_spray_col.png', decSpray.col],
    ['deciduous_spray_nrm.png', decSpray.nrm],
    ['deciduous_spray_rgh.png', decSpray.rgh],
    ['deciduous_spray_thick.png', decSpray.thick],
    ['conifer_bark_col.png', conBark.col],
    ['conifer_bark_nrm.png', conBark.nrm],
    ['conifer_bark_rgh.png', conBark.rgh],
    ['deciduous_bark_col.png', decBark.col],
    ['deciduous_bark_nrm.png', decBark.nrm],
    ['deciduous_bark_rgh.png', decBark.rgh],
  ];
  const files: Record<string, { width: number; height: number; file: string }> = {};
  for (const [name, img] of writes) {
    writePngRgba(path.join(outDir, name), img);
    files[name] = { width: img.width, height: img.height, file: `textures/${name}` };
  }
  const summarize = (mips: MipLevelInfo[]) => mips.map((m) => ({
    level: m.level,
    width: m.width,
    height: m.height,
    coverage: Number(m.coverage.toFixed(4)),
    alphaScale: m.alphaScale,
  }));
  return {
    files,
    mipCoverage: {
      conifer_spray: summarize(conSpray.mips),
      deciduous_spray: summarize(decSpray.mips),
    },
  };
}

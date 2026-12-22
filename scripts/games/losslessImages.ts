// scripts/games/losslessImages.ts
//
// Pixel-identical image shrinking for stream packs: PNG -> lossless WebP, kept only when
//   - the PNG is 8-bit and has no colour-management chunks (iCCP / gAMA / cHRM), so every browser decodes
//     both files to the same RGBA, and
//   - decoding both with libvips gives exactly the same RGBA bytes (checked here, every file, every build), and
//   - the WebP is at least 5 % smaller.
// The game keeps asking for "x.png"; browsers detect image formats from the bytes, and the runtime sends the right
// Content-Type (sniffMime). Nothing about the texture the GPU receives changes.
//
// Results are cached by source hash on the D: drive (dev-on-D rule), so rebuilds only encode new or changed PNGs.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const CACHE_DIR = process.env.PJPK_IMAGE_CACHE ?? 'D:/plajah-tmp/pjpk-image-cache';

export interface LosslessResult { bytes: Uint8Array; from: 'png'; savedBytes: number }

/** Reads PNG chunk types; null when the bytes are not a PNG. */
export function pngInfo(b: Uint8Array): { bitDepth: number; colorType: number; chunks: Set<string> } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 33 || sig.some((v, i) => b[i] !== v)) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const chunks = new Set<string>();
  let o = 8, bitDepth = 0, colorType = 0;
  while (o + 8 <= b.length) {
    const len = dv.getUint32(o);
    const type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
    chunks.add(type);
    if (type === 'IHDR') { bitDepth = b[o + 16]; colorType = b[o + 17]; }
    if (type === 'IEND') break;
    o += 12 + len;
  }
  return { bitDepth, colorType, chunks };
}

export function pngSafeToTranscode(b: Uint8Array): boolean {
  const info = pngInfo(b);
  if (!info || info.bitDepth !== 8) return false;
  for (const c of ['iCCP', 'gAMA', 'cHRM', 'acTL']) if (info.chunks.has(c)) return false; // colour-managed or animated
  return true;
}

async function rgba(sharp: typeof import('sharp'), b: Uint8Array): Promise<Buffer> {
  return sharp(Buffer.from(b), { limitInputPixels: false }).ensureAlpha().raw().toBuffer();
}

/** Lossless WebP twin of a PNG, or null when it would not be pixel-identical or not smaller. */
export async function losslessWebp(png: Uint8Array): Promise<LosslessResult | null> {
  if (!pngSafeToTranscode(png)) return null;
  const key = createHash('sha256').update(png).digest('hex');
  mkdirSync(CACHE_DIR, { recursive: true });
  const hit = join(CACHE_DIR, `${key}.webp`), miss = join(CACHE_DIR, `${key}.skip`);
  if (existsSync(miss)) return null;
  if (existsSync(hit)) {
    const w = new Uint8Array(readFileSync(hit));
    return { bytes: w, from: 'png', savedBytes: png.byteLength - w.byteLength };
  }
  const sharp = (await import('sharp')).default;
  const webp = new Uint8Array(await sharp(Buffer.from(png), { limitInputPixels: false })
    .webp({ lossless: true, effort: 6, exact: true } as Parameters<ReturnType<typeof sharp>['webp']>[0]).toBuffer());
  const ok = webp.byteLength < png.byteLength * 0.95
    && Buffer.compare(await rgba(sharp, png), await rgba(sharp, webp)) === 0;
  if (!ok) { writeFileSync(miss, ''); return null; }
  writeFileSync(hit, webp);
  return { bytes: webp, from: 'png', savedBytes: png.byteLength - webp.byteLength };
}

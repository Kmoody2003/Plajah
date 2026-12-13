// playkit/materials — photo-scanned sets. A code-made material (texgen.ts) can be replaced by a CC0 photo scan
// (Poly Haven), ingested into our own map format by scripts/materials-ingest-scans.mjs: albedo, OpenGL normal and
// ORM (+ macro alpha) WebP files in ./scans, with each set's real-world size in ./scans/index.json. The library
// (library.ts) asks for the scan first and falls back to the generator. Everything downstream (tsl.ts, parts,
// blocks) sees the same MaterialMaps either way.
import type { MaterialId, MaterialMaps } from './texgen';
import INDEX from './scans/index.json';

export interface ScanInfo {
  asset: string; name: string; tile: [number, number]; size: number; authors: string[]; license: 'CC0'; source: string;
  /** Cut-out set (leaves): the coverage is its own <id>.mask.webp, so the albedo's transparent areas keep their colour. */
  alpha?: boolean;
}
export const SCANS = INDEX as unknown as Partial<Record<MaterialId, ScanInfo>>;

// vite serves the files; in node (tests) there are no URLs and every material stays code-made
const URLS: Record<string, string> = (() => {
  try { return import.meta.glob('./scans/*.webp', { query: '?url', import: 'default', eager: true }) as Record<string, string>; }
  catch { return {}; }
})();
const urlOf = (id: MaterialId, map: 'albedo' | 'normal' | 'orm' | 'mask') => URLS[`./scans/${id}.${map}.webp`];

export const hasScan = (id: MaterialId): boolean =>
  !!SCANS[id] && typeof createImageBitmap !== 'undefined' && !!urlOf(id, 'albedo') && !!urlOf(id, 'normal') && !!urlOf(id, 'orm') && (!SCANS[id]!.alpha || !!urlOf(id, 'mask'));

/** Texel edge for a scan at a tier: ~512 px/m at high (capped at the stored size), half at low. */
export function scanRes(id: MaterialId, tier: 'low' | 'high'): number {
  const s = SCANS[id]!;
  if (s.alpha) return tier === 'high' ? s.size : s.size >> 1;      // an atlas of cut-outs, not a tile: keep its full size
  let r = 256;
  while (r < 512 * s.tile[0] && r < s.size) r *= 2;
  return tier === 'high' ? r : Math.max(256, r >> 1);
}

async function pixels(url: string, res: number): Promise<Uint8ClampedArray> {
  const blob = await (await fetch(url)).blob();
  // raw values: no colour-space conversion, no premultiply (the ORM alpha is data, not coverage)
  const bmp = await createImageBitmap(blob, { resizeWidth: res, resizeHeight: res, resizeQuality: 'high', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(res, res) : Object.assign(document.createElement('canvas'), { width: res, height: res });
  const g = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  g.clearRect(0, 0, res, res);
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return g.getImageData(0, 0, res, res).data;
}

/** Load a scanned set as MaterialMaps (rows flipped so row 0 is v = 0, the texgen layout). */
export async function scanMaterial(id: MaterialId, res: number): Promise<MaterialMaps> {
  const t0 = performance.now(), s = SCANS[id]!;
  const [albedo, normal, orm, mask] = await Promise.all((['albedo', 'normal', 'orm', ...(s.alpha ? ['mask'] as const : [])] as const).map((m) => pixels(urlOf(id, m), res)));
  for (const a of [albedo, normal, orm, mask]) if (a) flipRows(a, res);
  for (let i = 3; i < albedo.length; i += 4) albedo[i] = mask ? mask[i - 3] : 255;
  return { id, size: res, tile: s.tile, albedo, normal, orm, density: res / s.tile[0], ms: Math.round(performance.now() - t0) };
}

function flipRows(a: Uint8ClampedArray, res: number) {
  const row = res * 4, tmp = new Uint8ClampedArray(row);
  for (let y = 0; y < res >> 1; y++) {
    const top = y * row, bot = (res - 1 - y) * row;
    tmp.set(a.subarray(top, top + row)); a.copyWithin(top, bot, bot + row); a.set(tmp, bot);
  }
}

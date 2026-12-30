// playkit/world/ground/tiles.ts
//
// Baked ground tiles as a file: heights in 16 bits (each stored as the change from its neighbour, so it packs small) and tone in 8, gzipped.
// scripts/games/bakeGround.ts writes them ahead of time; a game reads them in a few milliseconds instead of working them out for seconds.
import { LARGE, SMALL, TILE_TEXELS, type BakedGround, type BakedScale } from './bake';

const MAGIC = 0x31474b50, N = TILE_TEXELS * TILE_TEXELS;                        // "PKG1"
export function packGrounds(list: BakedGround[]): Uint8Array {
  const out = new Uint8Array(8 + list.length * 2 * (8 + N * 3)), v = new DataView(out.buffer); v.setUint32(0, MAGIC, true); v.setUint32(4, list.length, true); let at = 8;
  for (const g of list) for (const s of [g.large, g.small]) {
    v.setFloat32(at, s.half, true); v.setFloat32(at + 4, s.steep, true); at += 8; let last = 0;
    for (let i = 0; i < N; i++) { const h = Math.round((s.height[i] / s.half) * 32767), d = (h - last) & 0xffff; last = h; out[at + i] = d & 255; out[at + N + i] = d >> 8; out[at + N * 2 + i] = Math.round(s.tone[i] * 127) & 255; }
    at += N * 3;
  }
  return out;
}
export function unpackGrounds(b: Uint8Array): BakedGround[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b.length < 8 || v.getUint32(0, true) !== MAGIC) throw new Error('not a ground tile file'); const count = v.getUint32(4, true); let at = 8;
  if (b.length !== 8 + count * 2 * (8 + N * 3)) throw new Error('ground tile file cut short');
  const scale = (metres: number): BakedScale => {
    const half = v.getFloat32(at, true), steep = v.getFloat32(at + 4, true), height = new Float32Array(N), tone = new Float32Array(N); at += 8; let last = 0;
    for (let i = 0; i < N; i++) { last = ((last + (b[at + i] | (b[at + N + i] << 8))) << 16) >> 16; height[i] = last / 32767 * half; tone[i] = ((b[at + N * 2 + i] << 24) >> 24) / 127; } at += N * 3;
    return { height, tone, metres, half, steep };
  };
  return Array.from({ length: count }, () => { const large = scale(LARGE); return { large, small: scale(SMALL) }; });
}
/** the tiles of some grounds, one file each: `<folder>/<key>.bin` */
export const loadTiles = async (folder: string, keys: readonly string[]): Promise<BakedGround[]> => (await Promise.all(keys.map((k) => loadGrounds(`${folder}/${k}.bin`)))).flat();
export async function loadGrounds(url: string): Promise<BakedGround[]> {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); let b = new Uint8Array(await r.arrayBuffer());
  if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());   // some servers unpack it on the way
  return unpackGrounds(b);
}

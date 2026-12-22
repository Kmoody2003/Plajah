import { BufferAttribute, BufferGeometry } from 'three';

export interface GridInput {
  width: number; height: number; mpp: number; ox: number; oz: number;
  heights: Float32Array; exag: number;
}

export async function terrainGrid(meta: GridInput, yieldBoot?: () => Promise<unknown>) {
  const { heights, exag } = meta;
  const stride = 2;
  const nx = Math.floor((meta.width - 1) / stride) + 1;
  const ny = Math.floor((meta.height - 1) / stride) + 1;
  const pos = new Float32Array(nx * ny * 3);
  const uv = new Float32Array(nx * ny * 2);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const px = Math.min(i * stride, meta.width - 1);
      const py = Math.min(j * stride, meta.height - 1);
      const k = j * nx + i;
      pos[k * 3] = (px - meta.width / 2) * meta.mpp + meta.ox;
      pos[k * 3 + 1] = heights[py * meta.width + px] * exag;
      pos[k * 3 + 2] = (py - meta.height / 2) * meta.mpp + meta.oz;
      uv[k * 2] = px / (meta.width - 1);
      uv[k * 2 + 1] = 1 - py / (meta.height - 1);
    }
    if ((j & 255) === 255) await yieldBoot?.();
  }
  await yieldBoot?.();
  const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let t = 0;
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx[t++] = a; idx[t++] = c; idx[t++] = b;
      idx[t++] = b; idx[t++] = c; idx[t++] = d;
    }
    if ((j & 255) === 255) await yieldBoot?.();
  }
  await yieldBoot?.();
  const tmpGeo = new BufferGeometry();
  tmpGeo.setAttribute('position', new BufferAttribute(pos, 3));
  tmpGeo.setIndex(new BufferAttribute(idx, 1));
  tmpGeo.computeVertexNormals();
  const nor = tmpGeo.getAttribute('normal').array as Float32Array;
  tmpGeo.dispose();
  await yieldBoot?.();

  return { nx, ny, pos, uv, nor };
}
export type TerrainGrid = Awaited<ReturnType<typeof terrainGrid>> & { baked?: boolean };

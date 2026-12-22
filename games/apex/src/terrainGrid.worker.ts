import { readGrid } from './bakedGrid';
import { terrainGrid, type GridInput } from './terrainGrid';

self.onmessage = async ({ data }: MessageEvent<GridInput & { useBake?: boolean }>) => {
  try {
    const cached = data.useBake ? await readGrid(data).catch(() => null) : null;
    const grid = cached ?? await terrainGrid(data);
    self.postMessage(grid, { transfer: Array.from(new Set([grid.pos.buffer, grid.uv.buffer, grid.nor.buffer])) });
  } catch { self.postMessage(null); }
};

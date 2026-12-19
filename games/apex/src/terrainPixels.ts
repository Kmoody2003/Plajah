export interface TerrainPixels { w: number; h: number; d: Uint8ClampedArray }

// Grass and vegetation read the same immutable albedo, including across region rebuilds.
const maps = new Map<string, Promise<TerrainPixels>>();

async function decode(url: string): Promise<TerrainPixels> {
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      const worker = new Worker(new URL('./terrainPixels.worker.ts', import.meta.url), { type: 'module' });
      try {
        return await new Promise<TerrainPixels>((resolve, reject) => {
          worker.onmessage = ({ data }) => data?.d ? resolve(data) : reject(new Error(data?.error));
          worker.onerror = worker.onmessageerror = () => reject(new Error('Terrain worker failed'));
          worker.postMessage(url);
        });
      } finally { worker.terminate(); }
    } catch (error) { console.warn('Using canvas terrain decode', url, error); }
  }
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  const w = canvas.width = img.naturalWidth, h = canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return { w, h, d: ctx.getImageData(0, 0, w, h).data };
}

export function terrainPixels(path: string): Promise<TerrainPixels> {
  const url = new URL(path, document.baseURI).href;
  let pending = maps.get(url);
  if (!pending) {
    pending = decode(url).catch(error => { maps.delete(url); throw error; });
    maps.set(url, pending);
  }
  return pending;
}

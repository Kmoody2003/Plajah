export interface TerrainPixels { w: number; h: number; d: Uint8ClampedArray }

// Grass and vegetation read the same immutable albedo, including across region rebuilds.
const maps = new Map<string, Promise<TerrainPixels>>();

async function decode(url: string, maxDim = 0): Promise<TerrainPixels> {
  if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      const worker = new Worker(new URL('./terrainPixels.worker.ts', import.meta.url), { type: 'module' });
      try {
        return await new Promise<TerrainPixels>((resolve, reject) => {
          worker.onmessage = ({ data }) => data?.d ? resolve(data) : reject(new Error(data?.error));
          worker.onerror = worker.onmessageerror = () => reject(new Error('Terrain worker failed'));
          worker.postMessage({ url, maxDim });
        });
      } finally { worker.terminate(); }
    } catch (error) { console.warn('Using canvas terrain decode', url, error); }
  }
  const img = new Image();
  img.src = url;
  await img.decode();
  const scale = maxDim > 0 ? Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight)) : 1;
  const canvas = document.createElement('canvas');
  const w = canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return { w, h, d: ctx.getImageData(0, 0, w, h).data };
}

export function terrainPixels(path: string, maxDim = 0): Promise<TerrainPixels> {
  const url = new URL(path, document.baseURI).href;
  const key = maxDim > 0 ? `${url}#max=${maxDim}` : url;
  let pending = maps.get(key);
  if (!pending) {
    pending = decode(url, maxDim).catch(error => { maps.delete(key); throw error; });
    maps.set(key, pending);
  }
  return pending;
}

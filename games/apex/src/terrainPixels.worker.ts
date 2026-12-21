export {};
self.onmessage = async ({ data }) => {
  try {
    const url = typeof data === 'string' ? data : data.url;
    const maxDim = typeof data === 'object' && data && typeof data.maxDim === 'number' ? data.maxDim : 0;
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const bitmap = await createImageBitmap(await response.blob());
    const scale = maxDim > 0 ? Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height)) : 1;
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const d = ctx.getImageData(0, 0, w, h).data;
    self.postMessage({ w, h, d }, { transfer: [d.buffer] });
  } catch (error) { self.postMessage({ error: String(error) }); }
};

export {};
self.onmessage = async ({ data: url }) => {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));
    const bitmap = await createImageBitmap(await response.blob());
    const { width: w, height: h } = bitmap;
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const d = ctx.getImageData(0, 0, w, h).data;
    self.postMessage({ w, h, d }, { transfer: [d.buffer] });
  } catch (error) { self.postMessage({ error: String(error) }); }
};

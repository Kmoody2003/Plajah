// Reads a point cloud off the main thread: first its size and heights, then one slice as a picture.
import { openCloud, sliceCloud, surveyCloud, type CloudInfo } from './cloud';
let cloud: Awaited<ReturnType<typeof openCloud>> | null = null, info: CloudInfo | null = null;
self.onmessage = async (e: MessageEvent) => {
  const d = e.data, tick = (progress: number) => self.postMessage({ progress });
  try {
    if (d.file) { cloud = await openCloud(d.file, d.file.name); info = await surveyCloud(cloud, tick); self.postMessage({ info }); }
    if (d.slice && cloud && info) {
      const s = await sliceCloud(cloud, info, d.slice.z, d.slice.thick, tick), px = new Uint8ClampedArray(s.w * s.h * 4);
      for (let i = 0; i < s.ink.length; i++) { const v = 255 - s.ink[i]; px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v; px[i * 4 + 3] = 255; }
      const c = new OffscreenCanvas(s.w, s.h); c.getContext('2d')!.putImageData(new ImageData(px, s.w, s.h), 0, 0);
      self.postMessage({ picture: await c.convertToBlob({ type: 'image/png' }), w: s.w, h: s.h, per: s.per, used: s.used });
    }
  } catch (x) { self.postMessage({ failed: x instanceof Error ? x.message : 'This file could not be read.' }); }
};

// Opens a full-resolution scan off the page's thread, then draws whatever window of it is on screen.
import { readTiff, shrink, windowInk, type Sheet } from './tiff';
let sheet: Sheet | null = null;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
self.onmessage = async (e: MessageEvent) => {
  const d = e.data;
  try {
    if (d.open) {
      const r = await fetch(d.open, { signal: AbortSignal.timeout(60_000) }); if (!r.ok) throw new Error('The archive did not send the full scan.');
      if (Number(r.headers.get('content-length')) > 60_000_000) throw new Error('This scan is too large to open here.');
      const total = Number(r.headers.get('content-length')) || 0, parts: Uint8Array[] = []; let n = 0;
      for (const reader = r.body!.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; if (n > 60_000_000) throw new Error('This scan is too large to open here.'); if (total) post({ progress: n / total }); }
      const all = new Uint8Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
      sheet = readTiff(all); shrink(sheet); post({ ready: { w: sheet.w, h: sheet.h, dpi: sheet.dpi } });
    } else if (d.draw && sheet) {
      const { x, y, w, h, outW, outH, ink } = d.draw as { x: number; y: number; w: number; h: number; outW: number; outH: number; ink: [number, number, number] };
      const a = windowInk(sheet, x, y, w, h, outW, outH), px = new Uint8ClampedArray(outW * outH * 4);
      for (let i = 0, j = 0; i < a.length; i++, j += 4) { px[j] = ink[0]; px[j + 1] = ink[1]; px[j + 2] = ink[2]; px[j + 3] = a[i]; }
      const bmp = await createImageBitmap(new ImageData(px, outW, outH)); post({ drawn: bmp, n: d.n, at: { x, y, w, h } }, [bmp]);
    }
  } catch (err) { post({ failed: err instanceof Error && err.name !== 'TypeError' && err.name !== 'TimeoutError' ? err.message : 'The archive did not send the full scan.' }); }
};

// Reads walls and parts off a sheet without holding up the page.
import { readTiff, shrink, type Sheet } from './tiff';
import { heightsIn, inkOf, partFrom, viewIn, wallsIn, type Box, type PartAsk, type ViewName } from './build3d';
import type { Seen } from './place';
let sheet: Sheet | null = null; const views: Partial<Record<ViewName, Seen>> = {};
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
self.onmessage = async (e: MessageEvent) => {
  const d = e.data;
  try {
    if (d.open) {
      const r = await fetch(d.open, { signal: AbortSignal.timeout(60_000) }).catch(() => null); if (!r?.ok) throw new Error('The sheet could not be fetched. Check your connection and try again.');
      const blob = await r.blob(); if (blob.size > 60_000_000) throw new Error('This sheet is too large to read here.');
      const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      if ((head[0] === 73 && head[1] === 73) || (head[0] === 77 && head[1] === 77)) { sheet = readTiff(new Uint8Array(await blob.arrayBuffer())); }
      else { const bmp = await createImageBitmap(blob), k = Math.min(1, Math.sqrt(40e6 / (bmp.width * bmp.height))), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k), g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!; g.drawImage(bmp, 0, 0, w, h); bmp.close(); sheet = inkOf(g.getImageData(0, 0, w, h).data, w, h); }
      shrink(sheet); post({ ready: { w: sheet.w, h: sheet.h } }); return;
    }
    if (!sheet) throw new Error('The sheet is still opening.');
    if (d.walls) post({ walls: wallsIn(sheet, d.walls.box as Box, d.walls.mm, d.walls.turn), n: d.n });
    if (d.heights) post({ heights: heightsIn(sheet, d.heights.box as Box, d.heights.mm, d.heights.turn), n: d.n });
    if (d.view) {
      const name = d.view.name as ViewName, v = viewIn(sheet, d.view.box as Box); if (!v) { delete views[name]; post({ view: null, name, n: d.n }); return; } views[name] = v;
      const { body, label, box, rooms } = v.view, { w, h } = body; post({ view: { w, h, per: v.cut.per, body: body.on.slice(), label: label.slice(), rooms, box, hollows: v.hidden.hollows, section: v.hidden.section }, name, n: d.n });
    }
    if (d.drop) delete views[d.drop as ViewName];
    if (d.part) { const a = d.part as PartAsk, use = a.way === 'views' ? views : { front: views.front }; post({ part: partFrom(use, a), n: d.n }); }
  } catch (err) { post({ failed: err instanceof Error ? err.message : 'That could not be read.', n: d.n }); }
};

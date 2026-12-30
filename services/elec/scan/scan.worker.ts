// Reads a picture of a circuit diagram without holding up the page. Nothing leaves the device.
import { readTiff, shrink, type Sheet } from '../../drawings/tiff';
import { cutBox, inkOf } from '../../drawings/build3d';
import { readCircuit } from './read';
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
self.onmessage = async (e: MessageEvent<{ file: Blob }>) => {
  try {
    const { file } = e.data; if (file.size > 60_000_000) throw new Error('This picture is too large. Try one under 60 MB.'); const head = new Uint8Array(await file.slice(0, 2).arrayBuffer()); let sheet: Sheet;
    if ((head[0] === 73 && head[1] === 73) || (head[0] === 77 && head[1] === 77)) sheet = readTiff(new Uint8Array(await file.arrayBuffer()));
    else { const bmp = await createImageBitmap(file).catch(() => { throw new Error('This file is not a picture that can be read. Use a JPEG, PNG, WebP or TIFF.'); }), k = Math.min(1, Math.sqrt(24e6 / (bmp.width * bmp.height))), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k)), g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h); bmp.close(); sheet = inkOf(g.getImageData(0, 0, w, h).data, w, h); }
    shrink(sheet); const ink = cutBox(sheet, [0, 0, sheet.w, sheet.h], Math.max(1, Math.max(sheet.w, sheet.h) / 2600)).ink, scan = readCircuit(ink); post({ scan, ink: scan.ink.on, w: scan.w, h: scan.h }, []);
  } catch (err) { post({ failed: err instanceof Error ? err.message : 'That picture could not be read.' }); }
};

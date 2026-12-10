/**
 * PDF → page pictures for the Tela canvas.
 *
 * Importing a PDF into an open canvas used to keep only its text, so a scanned or image-based PDF
 * arrived as a blank page and a designed PDF lost its layout. Each page is now drawn with pdf.js
 * exactly as it looks (text, images, vector art, form appearance) and lands as its own Tela page.
 * Turning a PDF into editable text is still available as a separate import.
 */
import { loadPdfjs } from '../pdf/client';
import { pdfAssetOptions } from '../../pdfjsAssets';
import { CANVAS_BRAND } from '../telaBrand';

export interface PdfPagePicture {
  index: number;
  /** Page size in CSS pixels (PDF points × 96/72), so a US Letter page is 816 × 1056. */
  width: number;
  height: number;
  png: Blob;
}

const PT_TO_PX = 96 / 72;
/** Pixel density of the picture relative to the page size: sharp when zoomed in, still small. */
const DENSITY = 2;
const MAX_SIDE = 4096;
export const MAX_PDF_PAGES = 300;

export async function pdfPageCount(bytes: Uint8Array): Promise<number> {
  const pdfjs = await loadPdfjs();
  const pdf = await pdfjs.getDocument({ ...pdfAssetOptions(), data: bytes.slice() }).promise;
  try { return pdf.numPages; } finally { try { await pdf.destroy(); } catch { /* */ } }
}

/** Draw every page of a PDF. `onPage` fires after each page so the caller can show progress. */
export async function renderPdfPages(
  bytes: Uint8Array,
  onPage?: (done: number, total: number) => void,
): Promise<PdfPagePicture[]> {
  const pdfjs = await loadPdfjs();
  // pdf.js takes ownership of (detaches) the buffer it is given, so hand it a copy.
  const pdf = await pdfjs.getDocument({ ...pdfAssetOptions(), data: bytes.slice() }).promise;
  try {
    const total = pdf.numPages;
    if (total > MAX_PDF_PAGES) throw new Error(`This PDF has ${total} pages. ${CANVAS_BRAND} imports up to ${MAX_PDF_PAGES} at a time — open it in the PDF reader, or split it and import the parts.`);
    const out: PdfPagePicture[] = [];
    for (let i = 1; i <= total; i++) {
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: PT_TO_PX });
      const scale = PT_TO_PX * Math.min(DENSITY, MAX_SIDE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('This device could not draw the PDF page.');
      // PDFs assume white paper; a transparent page would show the canvas through it.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not save the PDF page picture.'))), 'image/png'));
      out.push({ index: i - 1, width: Math.round(base.width), height: Math.round(base.height), png });
      canvas.width = canvas.height = 0; // free the bitmap now, not at GC time
      try { page.cleanup(); } catch { /* */ }
      onPage?.(i, total);
    }
    return out;
  } finally {
    try { await pdf.destroy(); } catch { /* */ }
  }
}

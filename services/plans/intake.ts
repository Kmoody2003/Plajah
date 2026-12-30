// Everything someone drops in, turned into sheets, models and site heights. It all happens on this device.
import { pdfAssetOptions } from '../pdfjsAssets';
import { detectCadFormat, importCadFile, isCadFileName } from '../cad/importer';
import { flatten2D, paths2DBounds } from '../cad/dxf';
import { MM_PER_UNIT, type CadModel } from '../cad/model';
import type { Sheet as Ink } from '../drawings/tiff';
import { strokesFrom, wordsFrom } from './pdf';
import { page as letterPage } from './example';
import { identify, tradeOf } from './readSheet';
import { readLandXml, readPoints, siteFromCad, type Ask, type LengthUnit, type Order } from './site/read';
import type { Discipline, PlanSheet, Site, Stroke, Word } from './types';

export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,.dxf,.dwg,.ifc,.ifczip,.docx,.txt,.md,.csv,.pnt,.xml,.landxml';
export interface SiteFile { file: string; site?: Site; why: string[]; warnings: string[]; /** what has to be answered before it can be read */ ask?: Ask[]; text?: string; kind: 'points' | 'landxml' | 'cad' }
export interface TradeModel { file: string; trade: Discipline; model: CadModel }
export interface Taken { sheets: PlanSheet[]; models: TradeModel[]; sites: SiteFile[]; skipped: Array<{ file: string; say: string }> }
export type Tick = (say: string, share?: number) => void;
const MOST = 400, slug = (s: string) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };
export const sheetId = (file: File | { name: string; size: number }, page: number) => `${slug(`${file.name}|${file.size}`)}-${page}`;

let pdfjs: Promise<any> | null = null;
const loadPdf = () => (pdfjs ??= import('../tela/pdf/client').then(m => m.loadPdfjs()));
const open = new Map<string, Promise<any>>();
/** An open PDF is kept, so turning pages is quick. */
const pdfOf = (f: File) => { const k = `${f.name}|${f.size}`; let p = open.get(k); if (!p) { p = (async () => (await loadPdf()).getDocument({ ...pdfAssetOptions(), data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise)(); open.set(k, p); p.catch(() => open.delete(k)); if (open.size > 6) { const [old, was] = open.entries().next().value!; open.delete(old); void was.then(d => d.destroy()).catch(() => {}); } } return p; };

async function canvasOf(f: File, page: number, scale: number, most = 6000): Promise<{ c: HTMLCanvasElement; k: number; paper: [number, number] }> {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
  if (/\.pdf$/i.test(f.name)) { const p = await (await pdfOf(f)).getPage(page), one = p.getViewport({ scale: 1 }), k = Math.min(scale, most / Math.max(one.width, one.height)), v = p.getViewport({ scale: k }); c.width = Math.ceil(v.width); c.height = Math.ceil(v.height); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await p.render({ canvasContext: g, viewport: v, intent: 'print' }).promise; return { c, k, paper: [one.width, one.height] }; }
  if (/\.tiff?$/i.test(f.name)) { const { readTiff, windowInk } = await import('../drawings/tiff'), t = readTiff(new Uint8Array(await f.arrayBuffer())), dpi = t.dpi && t.dpi > 60 ? t.dpi : 200, paper: [number, number] = [t.w * 72 / dpi, t.h * 72 / dpi], k = Math.min(scale, most / Math.max(...paper)), w = Math.round(paper[0] * k), h = Math.round(paper[1] * k), ink = windowInk(t, 0, 0, t.w, t.h, w, h), im = g.createImageData(c.width = w, c.height = h); for (let i = 0; i < w * h; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255 - ink[i]; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); return { c, k, paper }; }
  const b = await createImageBitmap(f), wide = Math.max(b.width, b.height), dpi = wide > 5000 ? wide / 36 : wide > 2400 ? 200 : wide / 11, paper: [number, number] = [b.width * 72 / dpi, b.height * 72 / dpi], k = Math.min(scale, most / Math.max(...paper)); c.width = Math.round(paper[0] * k); c.height = Math.round(paper[1] * k); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height); b.close(); return { c, k, paper };
}
/** A picture of a sheet for the screen, about `wide` pixels across. Sheets that are only lines are drawn. */
export async function pictureOf(s: PlanSheet, files: File[], wide = 1800): Promise<HTMLCanvasElement> {
  const f = files.find(x => x.name === s.file); if (f && /\.(pdf|png|jpe?g|webp|tiff?)$/i.test(f.name)) return (await canvasOf(f, s.page, wide / s.paper[0])).c;
  const k = Math.min(3, wide / s.paper[0]), c = document.createElement('canvas'); c.width = Math.ceil(s.paper[0] * k); c.height = Math.ceil(s.paper[1] * k); const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = g.fillStyle = '#1b1b22'; g.lineCap = 'round';
  for (const [x1, y1, x2, y2, w = 0.5] of s.strokes ?? []) { g.lineWidth = Math.max(0.7, w * k); g.beginPath(); g.moveTo(x1 * k, y1 * k); g.lineTo(x2 * k, y2 * k); g.stroke(); }
  g.textBaseline = 'middle'; for (const w of s.words) { const up = w.turn === 270 || w.turn === 90, h = up ? w.w : w.h, l = up ? w.h : w.w; g.save(); g.translate((w.x + w.w / 2) * k, (w.y + w.h / 2) * k); if (w.turn) g.rotate(w.turn * Math.PI / 180); g.font = `${h * k * 1.3}px Inter, sans-serif`; g.textAlign = 'center'; g.fillText(w.t, 0, 0, l * k * 1.05); g.restore(); } return c;
}
/** One-bit ink of a scanned sheet, for finding walls. */
export async function scanInk(s: PlanSheet, files: File[]): Promise<{ ink: Ink; q: number } | null> { const f = files.find(x => x.name === s.file); if (!f) return null; const { inkOf } = await import('../drawings/build3d'), { c, k } = await canvasOf(f, s.page, 2.4), g = c.getContext('2d')!; return { ink: inkOf(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height), q: k }; }

/** Reads printed words off a picture, on this device. Turned words are read in a second pass. */
async function readPicture(c: HTMLCanvasElement, k: number, tick?: (share: number) => void): Promise<Word[]> {
  const [{ withOcrWorker }, { PSM }] = await Promise.all([import('../worksheetLocalVision'), import('tesseract.js')]), side = document.createElement('canvas'); side.width = c.height; side.height = c.width; const g = side.getContext('2d')!; g.translate(c.height, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); // turned clockwise, so words that read upward stand level
  return withOcrWorker(async w => { await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: String(Math.round(72 * k)) }); const out: Word[] = [];
    for (const [img, turned] of [[c, false], [side, true]] as const) { const r = await w.recognize(img, {}, { blocks: true }); for (const b of r.data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const o of l.words) { const t = o.text.trim(); if (!t || o.confidence < (turned ? 70 : 55) || (turned && t.length < 3)) continue; const x = o.bbox.x0 / k, y = o.bbox.y0 / k, W = (o.bbox.x1 - o.bbox.x0) / k, H = (o.bbox.y1 - o.bbox.y0) / k, at: Word = turned ? { t, x: y, y: c.height / k - x - W, w: H, h: W, turn: 270, sure: o.confidence / 100 } : { t, x, y, w: W, h: H, sure: o.confidence / 100 }; if (!turned || !out.some(q => Math.min(q.x + q.w, at.x + at.w) - Math.max(q.x, at.x) > Math.min(q.w, at.w) * 0.4 && Math.min(q.y + q.h, at.y + at.h) - Math.max(q.y, at.y) > Math.min(q.h, at.h) * 0.4)) out.push(at); } }
    return out; }, tick);
}
/** A CAD drawing laid on paper, so it can be read and shown like any other sheet. */
export function sheetFromCad(m: CadModel, file: string, id: string): PlanSheet | null {
  const f = flatten2D(m); if (f.paths.length < 3) return null; const { min: [x0, y0], max: [x1, y1] } = paths2DBounds(f), k = 2400 / Math.max(x1 - x0, y1 - y0, 1e-6), at = (x: number, y: number): [number, number] => [(x - x0) * k + 40, (y1 - y) * k + 40], strokes: Stroke[] = [], words: Word[] = [];
  for (const p of f.paths) for (let i = 0; i + 1 < p.pts.length + (p.closed ? 1 : 0) && strokes.length < 80_000; i++) strokes.push([...at(...p.pts[i]), ...at(...p.pts[(i + 1) % p.pts.length]), 0.6]);
  for (const t of f.texts) { const h = t.height * k, each = h * 0.6, turn = ((Math.round(-t.rotation) % 360) + 360) % 360, up = turn === 270 || turn === 90, [ax, ay] = at(...t.at), all = t.text.length * each; let i = t.align === 'center' ? -all / 2 : t.align === 'right' ? -all : 0; for (const w of t.text.split(/(\s+)/)) { const l = w.length * each; if (w.trim()) words.push(up ? { t: w, x: ax - h, y: ay - i - l, w: h, h: l, turn: 270 } : { t: w, x: ax + i, y: ay - h, w: l, h }); i += l; } }
  const s = identify(words, [(x1 - x0) * k + 80, (y1 - y0) * k + 80], { file, page: 1, id, how: 'file', strokes, kind: 'drawing' }), mm = MM_PER_UNIT[m.units]; if (m.units !== 'unitless') s.scales = [{ label: 'Drawn at full size', ratio: mm / k / (25.4 / 72), at: [0, 0, 0, 0] }]; if (!s.views.length) s.views = ['plan']; return s;
}
const tradeFor = (name: string, m: CadModel): Discipline => { const n = tradeOf(name.replace(/.*[-_ ]([A-Z]{1,2}[-_ ]?\d{2,}).*/i, '$1')) ?? ([[/struct|\bstr\b/i, 'structure'], [/mech|hvac|\bmep\b/i, 'mechanical'], [/plumb|pipe/i, 'plumbing'], [/elec/i, 'electrical'], [/fire|sprink/i, 'fire'], [/civil|site/i, 'civil'], [/arch/i, 'architecture']] as Array<[RegExp, Discipline]>).find(([r]) => r.test(name))?.[1]; if (n) return n; const c = m.elements.map(e => e.cls.toUpperCase()).join(' '); return /DUCT|AIRTERMINAL/.test(c) ? 'mechanical' : /PIPE|SANITARY/.test(c) ? 'plumbing' : /CABLE|LIGHTFIXTURE/.test(c) ? 'electrical' : /BEAM|COLUMN|REINFORC/.test(c) && !/DOOR|WINDOW/.test(c) ? 'structure' : 'architecture'; };

export const readSiteText = (file: string, text: string, kind: 'points' | 'landxml', o: { units?: LengthUnit; order?: Order } = {}): SiteFile => { if (kind === 'landxml') { const r = readLandXml(text, o); return 'data' in r ? { file, kind, text, site: r.data.site, why: r.why, warnings: r.warnings } : { file, kind, text, why: [], warnings: r.error ? [r.error] : [], ask: r.ask }; } const r = readPoints(text, o); return 'data' in r ? { file, kind, text, site: r.data, why: r.why, warnings: r.warnings } : { file, kind, text, why: [], warnings: r.error ? [r.error] : [], ask: r.ask }; };

export async function takeIn(files: File[], tick: Tick = () => {}, stop?: AbortSignal): Promise<Taken> {
  const out: Taken = { sheets: [], models: [], sites: [], skipped: [] };
  for (const f of files) { stop?.throwIfAborted(); const skip = (say: string) => out.skipped.push({ file: f.name, say }); tick(`Opening ${f.name}`);
    try {
      if (f.size > 400e6) { skip('This file is over 400 MB, which is more than a browser can open safely.'); continue; }
      if (/\.pdf$/i.test(f.name)) {
        const doc = await pdfOf(f), OPS = (await loadPdf()).OPS, n = Math.min(doc.numPages, MOST - out.sheets.length); if (n < doc.numPages) skip(`Only the first ${n} of ${doc.numPages} pages were read.`);
        for (let p = 1; p <= n; p++) { stop?.throwIfAborted(); tick(`Reading ${f.name}, page ${p} of ${n}`, (p - 1) / n); const pg = await doc.getPage(p), v = pg.getViewport({ scale: 1 }), text = await pg.getTextContent({ disableCombineTextItems: false }); let words = wordsFrom(text.items, v.transform), how: PlanSheet['how'] = 'file', strokes: Stroke[] = []; try { strokes = strokesFrom(await pg.getOperatorList(), OPS, v.transform); } catch { /* the words still count */ }
          if (words.length < 4) { tick(`Reading the picture on ${f.name}, page ${p} of ${n}`, (p - 1) / n); const { c, k } = await canvasOf(f, p, 200 / 72); words = await readPicture(c, k); how = words.length ? 'picture' : 'none'; c.width = c.height = 0; }
          out.sheets.push(identify(words, [v.width, v.height], { file: f.name, page: p, id: sheetId(f, p), how, ...(strokes.length > 20 ? { strokes } : {}) })); pg.cleanup(); }
      } else if (/\.(png|jpe?g|webp|tiff?)$/i.test(f.name)) { tick(`Reading the picture ${f.name}`); const { c, k, paper } = await canvasOf(f, 1, 200 / 72), words = await readPicture(c, k, s => tick(`Reading the picture ${f.name}`, s)); out.sheets.push(identify(words, paper, { file: f.name, page: 1, id: sheetId(f, 1), how: words.length ? 'picture' : 'none', kind: Math.max(...paper) > 1000 ? undefined : 'drawing' })); }
      else if (/\.(xml|landxml)$/i.test(f.name)) out.sites.push(readSiteText(f.name, await f.text(), 'landxml'));
      else if (/\.(csv|pnt)$/i.test(f.name) || (/\.txt$/i.test(f.name) && /^\s*[\w.-]+\s*[,\t ]\s*-?\d+\.\d+\s*[,\t ]\s*-?\d+\.\d+\s*[,\t ]\s*-?\d+/.test(await f.slice(0, 400).text()))) out.sites.push(readSiteText(f.name, await f.text(), 'points'));
      else if (isCadFileName(f.name)) { const bytes = new Uint8Array(await f.arrayBuffer()), { browserEngines } = await import('../cad/engines'); if (detectCadFormat(f.name, bytes) === 'dwg' && !browserEngines.dwg) { skip('DWG opens in the Plajah app for Windows. Here, save it as DXF or PDF first.'); continue; } const m = await importCadFile(f.name, bytes, browserEngines); if (m.is2D) { const s = sheetFromCad(m, f.name, sheetId(f, 1)); if (s) out.sheets.push(s); const r = siteFromCad(m); if ('data' in r && (r.data.points.length + r.data.lines.length > 5)) out.sites.push({ file: f.name, kind: 'cad', site: r.data, why: r.why, warnings: r.warnings }); if (!s) skip('No lines were found in this drawing.'); } else out.models.push({ file: f.name, trade: tradeFor(f.name, m), model: m }); }
      else if (/\.(docx|txt|md)$/i.test(f.name)) { const { extractDocument } = await import('../documentImport'), text = (await extractDocument(f)).plainText, lines = text.split('\n').flatMap(l => l.match(/.{1,95}(?:\s|$)|\S{95,}/g) ?? ['']), each = 46; for (let p = 0; p * each < lines.length && out.sheets.length < MOST; p++) out.sheets.push(identify(letterPage(lines.slice(p * each, (p + 1) * each).join('\n')).words, [612, 792], { file: f.name, page: p + 1, id: sheetId(f, p + 1), how: 'file' })); }
      else skip('This kind of file is not read yet.');
    } catch (e: any) { if (stop?.aborted) throw e; skip(/password/i.test(String(e?.message)) ? 'This file has a password. Remove it and add the file again.' : `This file could not be opened. ${String(e?.message ?? '').slice(0, 140)}`); } }
  return out;
}

// Drawings on paper at true scale: a sheet with its title, scale bars, north arrow and credits, as PDF and SVG.
// Sheet sizes, line weights, paired scale bars and the title strip follow the National Park Service's guide to
// HABS measured drawings (nps.gov/subjects/heritagedocumentation). The survey's own title block may not be copied
// or altered, so ours is plainly ours, and a submission to the survey still needs theirs.
import { MM_PER_UNIT, type CadModel } from './model';
import { flatten2D, paths2DBounds } from './dxf';
import { levelsOf, levelView } from './levels';
import { SCALES } from './underlay';

type P = [number, number];
/** Paper in millimetres, landscape. */
export const PAPERS = [
  { id: 'habs19', label: '19 × 24 in, HABS', w: 609.6, h: 482.6, imperial: true }, { id: 'archD', label: '24 × 36 in, HABS and Arch D', w: 914.4, h: 609.6, imperial: true }, { id: 'ansiE', label: '34 × 44 in, HABS and ANSI E', w: 1117.6, h: 863.6, imperial: true },
  { id: 'letter', label: 'Letter', w: 279.4, h: 215.9, imperial: true }, { id: 'tabloid', label: 'Tabloid, 11 × 17 in', w: 431.8, h: 279.4, imperial: true },
  { id: 'a4', label: 'A4', w: 297, h: 210, imperial: false }, { id: 'a3', label: 'A3', w: 420, h: 297, imperial: false }, { id: 'a2', label: 'A2', w: 594, h: 420, imperial: false }, { id: 'a1', label: 'A1', w: 841, h: 594, imperial: false }, { id: 'a0', label: 'A0', w: 1189, h: 841, imperial: false },
] as const;
export type PaperId = typeof PAPERS[number]['id'];
export interface SheetInfo { paper: PaperId; /** Real size over paper size. */ ratio: number; project: string; address: string; title: string; drawnBy: string; date: string; number: string; /** Degrees clockwise from straight up. */ north: number; revisions: Array<{ mark: string; date: string; note: string }> }

export type Mark = { t: 'line'; pts: P[]; w: number; closed?: boolean } | { t: 'fill'; pts: P[]; grey: number } | { t: 'text'; at: P; h: number; text: string; bold?: boolean; align?: 'left' | 'center' | 'right'; turn?: number };
/** Paper millimetres from the top-left corner. */
export interface Page { w: number; h: number; name: string; marks: Mark[]; fits: boolean; /** The smallest reduction that fits. */ suggest: number }

/** Line weight in millimetres. What the plan cuts through is heaviest. */
export function weightOf(layer: string): number { const l = layer.toUpperCase(); return /WALL|COLS|S-/.test(l) ? 0.5 : /ROOF|OTLN|SITE|PROP/.test(l) ? 0.4 : /DOOR|GLAZ|STAIR|FLOR/.test(l) ? 0.25 : /DIMS|ANNO|HATCH|PATT/.test(l) ? 0.15 : /FURN|EQPM|FIXT|PLNT/.test(l) ? 0.18 : 0.25; }
export const scaleLabel = (ratio: number, imperial: boolean) => SCALES.find(s => s.ratio === ratio && (s.kind === 'Metric') !== imperial)?.label ?? SCALES.find(s => s.ratio === ratio)?.label ?? `1:${+ratio.toPrecision(4)}`;
/** Standard scales a sheet of this kind would use, largest drawing first. */
export const scalesFor = (imperial: boolean) => SCALES.filter(s => (s.kind === 'Metric') !== imperial).sort((a, b) => a.ratio - b.ratio);

const layout = (paper: PaperId) => { const p = PAPERS.find(x => x.id === paper)!, big = p.w > 500, m = big ? 13 : 7, strip = big ? Math.min(95, p.w * 0.13) : p.w * 0.2; return { p, m, strip, big, area: { x: m + 6, y: m + 6, w: p.w - 2 * m - strip - 12, h: p.h - 2 * m - (big ? 44 : 26) } }; };
const span = (m: CadModel) => { const f = flatten2D(m), b = paths2DBounds(f), k = MM_PER_UNIT[m.units]; return { f, b, w: Math.max(1e-6, (b.max[0] - b.min[0]) * k), h: Math.max(1e-6, (b.max[1] - b.min[1]) * k), k }; };
/** The largest standard scale at which every floor fits this paper. */
export function bestScale(m: CadModel, paper: PaperId): number {
  const { p, area } = layout(paper), all = levelsOf(m).map(l => span(levelView(m, l.id))), need = Math.max(...all.map(s => Math.max(s.w / area.w, s.h / area.h)));
  return scalesFor(p.imperial).find(s => s.ratio >= need)?.ratio ?? Math.ceil(need);
}

/** One floor on one sheet. `m` holds only that floor. */
export function drawPage(m: CadModel, info: SheetInfo, name: string, credits: string[], number: string): Page {
  const { p, m: edge, strip, big, area } = layout(info.paper), s = span(m), out: Mark[] = [], k = s.k / info.ratio, W = s.w / info.ratio, H = s.h / info.ratio, small = big ? 2.4 : 1.7, body = big ? 3.2 : 2.2;
  const ox = area.x + (area.w - W) / 2, oy = area.y + (area.h - H) / 2, at = (q: readonly number[]): P => [ox + (q[0] - s.b.min[0]) * k, oy + (s.b.max[1] - q[1]) * k];
  const rect = (x: number, y: number, w: number, h: number, wt: number) => out.push({ t: 'line', pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], w: wt, closed: true }), text = (x: number, y: number, h: number, t: string, o: Partial<Extract<Mark, { t: 'text' }>> = {}) => { if (t) out.push({ t: 'text', at: [x, y], h, text: t, ...o }); };
  for (const q of s.f.paths) { const pts = q.pts.map(at); if (q.fill) out.push({ t: 'fill', pts, grey: 0.72 }); else if (pts.length === 1) out.push({ t: 'fill', pts: [[pts[0][0] - 0.3, pts[0][1] - 0.3], [pts[0][0] + 0.3, pts[0][1] - 0.3], [pts[0][0] + 0.3, pts[0][1] + 0.3], [pts[0][0] - 0.3, pts[0][1] + 0.3]], grey: 0 }); else out.push({ t: 'line', pts, w: weightOf(q.layer) * (big ? 1 : 0.6), closed: q.closed }); }
  for (const t of s.f.texts) t.text.split('\n').forEach((line, i) => text(at([t.at[0], t.at[1] - i * t.height * 1.4])[0], at([t.at[0], t.at[1] - i * t.height * 1.4])[1], t.height * k, line, { align: t.align, turn: t.rotation }));
  // Border, and a title strip down the right-hand side.
  rect(edge, edge, p.w - 2 * edge, p.h - 2 * edge, big ? 0.7 : 0.4); const sx = p.w - edge - strip; out.push({ t: 'line', pts: [[sx, edge], [sx, p.h - edge]], w: 0.4 });
  const pad = big ? 5 : 3, wrap = (t: string, h: number, bold = false) => { const max = Math.max(6, Math.floor((strip - 2 * pad) / (h * (bold ? 0.64 : 0.56)))), rows: string[] = []; for (const w of t.split(/\s+/)) { const last = rows[rows.length - 1]; if (last !== undefined && `${last} ${w}`.length <= max) rows[rows.length - 1] = `${last} ${w}`; else rows.push(w.slice(0, max)); } return rows; };
  let y = edge + pad; const para = (label: string, value: string, h: number, bold = false) => { if (!value) return; if (label) { y += small; text(sx + pad, y, small * 0.9, label); y += small * 0.5; } for (const r of wrap(value, h, bold)) { y += h * 1.2; text(sx + pad, y, h, r, { bold }); } y += h * 1.1; };
  para('', info.project || m.name.replace(/\.[^.]+$/, ''), big ? 7 : 4, true); para('', info.address, body); para('Drawn by', info.drawnBy, body); para('Date', info.date, body);
  if (credits.length) para('Traced from', credits.join('; '), small); if (info.revisions.length) { y += small; text(sx + pad, y, small * 0.9, 'Revisions'); y += small; for (const r of info.revisions.slice(-8)) for (const [i, row] of wrap(`${r.mark}  ${r.date}  ${r.note}`, small).entries()) { y += small * 1.35; text(sx + pad + (i ? small * 2 : 0), y, small, row); } }
  text(sx + strip / 2, p.h - edge - pad, big ? 16 : 8, number, { bold: true, align: 'center' }); text(sx + strip / 2, p.h - edge - pad - (big ? 21 : 11), small * 0.9, 'Sheet', { align: 'center' });
  // Under the drawing: its name, its scale, a pair of bars that stay true if the paper is shrunk, and north.
  const by = p.h - edge - (big ? 14 : 8), label = scaleLabel(info.ratio, p.imperial); text(area.x, by - body * 0.4, big ? 6 : 3.6, name, { bold: true }); text(area.x, by + body * 1.4, body, `Scale ${label}`);
  const bar = (x: number, yy: number, unitMm: number, unit: string) => { const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000], room = Math.min(area.w * 0.2, 120), one = steps.filter(n => n * 4 * unitMm / info.ratio <= room).pop() ?? 1, len = one * unitMm / info.ratio, h = big ? 1.8 : 1.1; for (let i = 0; i < 4; i++) { const a = x + i * len; if (i % 2 === 0) out.push({ t: 'fill', pts: [[a, yy], [a + len, yy], [a + len, yy + h], [a, yy + h]], grey: 0 }); out.push({ t: 'line', pts: [[a, yy], [a + len, yy], [a + len, yy + h], [a, yy + h]], w: 0.15, closed: true }); if (i % 2 === 0) text(a, yy - small * 0.35, small, String(i * one), { align: 'center' }); } text(x + 4 * len, yy - small * 0.35, small, `${4 * one} ${unit}`, { align: 'center' }); return 4 * len; };
  const x1 = area.x + area.w * 0.42; bar(x1, by - (big ? 6 : 4), 304.8, 'ft'); bar(x1, by + (big ? 4 : 2), 1000, 'm');
  const nx = sx - (big ? 18 : 10), ny = by - (big ? 6 : 3), R = big ? 9 : 5, a = info.north * Math.PI / 180, d = (r: number, t: number): P => [nx + r * Math.sin(a + t), ny - r * Math.cos(a + t)]; out.push({ t: 'fill', pts: [d(R, 0), d(R * 0.7, 2.6), d(R * 0.3, Math.PI)], grey: 0 }); out.push({ t: 'line', pts: [d(R, 0), d(R * 0.7, 2.6), d(R * 0.3, Math.PI), d(R * 0.7, -2.6)], w: 0.2, closed: true }); const np = d(R * 1.35, 0); text(np[0], np[1] + body * 0.35, body, 'N', { align: 'center', bold: true });
  return { w: p.w, h: p.h, name, marks: out, fits: W <= area.w + 0.01 && H <= area.h + 0.01, suggest: bestScale(m, info.paper) };
}
/** Every floor, each on its own sheet, numbered on from the first. */
export function drawSheets(m: CadModel, info: SheetInfo): Page[] {
  const levels = levelsOf(m), credits = [...new Set((m.underlays ?? []).filter(u => !u.own).map(u => u.credit).filter(Boolean))], next = (n: string, i: number) => (i ? n.replace(/(\d+)(?!.*\d)/, x => String(+x + i).padStart(x.length, '0')) : n);
  return levels.map((l, i) => drawPage({ ...levelView(m, l.id), levels: undefined }, info, levels.length > 1 ? `${info.title || 'Plan'}, ${l.name}` : info.title || 'Plan', credits, next(info.number || 'A-101', i)));
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), n = (x: number) => +x.toFixed(3);
export function pageToSvg(g: Page): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${g.w}mm" height="${g.h}mm" viewBox="0 0 ${g.w} ${g.h}"><rect width="100%" height="100%" fill="#fff"/>${g.marks.map(m => m.t === 'text'
    ? `<text x="${n(m.at[0])}" y="${n(m.at[1])}" font-size="${n(m.h * 1.35)}" font-family="Helvetica, Arial, sans-serif"${m.bold ? ' font-weight="700"' : ''}${m.align && m.align !== 'left' ? ` text-anchor="${m.align === 'center' ? 'middle' : 'end'}"` : ''}${m.turn ? ` transform="rotate(${n(-m.turn)} ${n(m.at[0])} ${n(m.at[1])})"` : ''}>${esc(m.text)}</text>`
    : `<path d="M${m.pts.map(p => `${n(p[0])} ${n(p[1])}`).join('L')}${m.t === 'fill' || m.closed ? 'Z' : ''}" ${m.t === 'fill' ? `fill="${`#${Math.round(m.grey * 255).toString(16).padStart(2, '0').repeat(3)}`}"` : `fill="none" stroke="#000" stroke-width="${m.w}" stroke-linejoin="round" stroke-linecap="round"`}/>`).join('')}</svg>`;
}
/** True-size PDF: vector lines, one page for each sheet. */
export async function pagesToPdf(pages: Page[], title: string): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, degrees, LineCapStyle } = await import('pdf-lib'), doc = await PDFDocument.create(), K = 72 / 25.4, plain = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold), black = rgb(0, 0, 0);
  doc.setTitle(title); doc.setCreator('Plajah Build');
  // The PDF's built-in letters cover Western European text; anything else is shown as "?" rather than failing.
  const known = new Set(plain.getCharacterSet()), safe = (s: string) => [...s.replace(/[\u2032]/g, "'").replace(/[\u2033]/g, '"').replace(/[\r\n\t]/g, ' ')].map(c => (known.has(c.codePointAt(0)!) ? c : '?')).join('');
  for (const g of pages) {
    const page = doc.addPage([g.w * K, g.h * K]), X = (x: number) => x * K, Y = (y: number) => (g.h - y) * K;
    for (const m of g.marks) {
      if (m.t === 'text') { const f = m.bold ? bold : plain, t = safe(m.text), size = m.h * 1.35 * K, w = f.widthOfTextAtSize(t, size), back = m.align === 'center' ? w / 2 : m.align === 'right' ? w : 0, a = (m.turn ?? 0) * Math.PI / 180; page.drawText(t, { x: X(m.at[0]) - back * Math.cos(a), y: Y(m.at[1]) - back * Math.sin(a), size, font: f, color: black, rotate: degrees(m.turn ?? 0) }); }
      else { const d = `M${m.pts.map(p => `${n(p[0] * K)} ${n(p[1] * K)}`).join('L')}${m.t === 'fill' || m.closed ? 'Z' : ''}`; page.drawSvgPath(d, { x: 0, y: g.h * K, ...(m.t === 'fill' ? { color: rgb(m.grey, m.grey, m.grey) } : { borderColor: black, borderWidth: m.w * K, borderLineCap: LineCapStyle.Round }) }); }
    }
  }
  return doc.save();
}

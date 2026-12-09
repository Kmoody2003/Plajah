// formats/odt — OpenDocument Text (.odt, LibreOffice / OpenOffice / Collabora, also what many
// governments and schools require) ⇄ WriterDocument.
//
// Import reads automatic and common styles (text, paragraph, table-cell properties, outline
// levels), headings, nested lists, tables with spans, pictures, links, footnotes/endnotes, soft
// page breaks and the page layout. Export writes a valid ODF 1.3 package (mimetype stored first).

import { type CharAttrs, type ParaAttrs, type Paragraph, type Run, type TableBlock, type TableCell, type TableRow, type TextStory, newId } from '../model';
import type { WriterDocument, WriterMedia, WriterNote } from '../document/types';
import { createWriterDocument, newSection, pageSetup } from '../document/defaults';
import { PAGE_SIZES } from '../document/types';
import { type XmlElement, XML_HEAD, escapeXml, find, isEl, kid, kids, parseXml, textOf, x } from './xml';
import { readZip, writeZip } from './zip';
import {
  type ExportOptions, type ImportResult, LSEP, OBJ, clean, cssColor, extForMime, imageRun, isEmptyObj, lengthToPx, mediaBytes, mimeForExt, newMedia,
  noteNumberRun, noteRefRun, objectKind, para, round2, story,
} from './common';
import { CANVAS_BRAND } from '../../tela/telaBrand';

// ── Import ────────────────────────────────────────────────────────────────────────────────────

interface OStyle { family: string; parent?: string; char: CharAttrs; para: ParaAttrs; cell?: { shading?: string }; outline?: number; display?: string; listStyle?: string }
interface Ctx {
  zip: ReturnType<typeof readZip>;
  styles: Record<string, OStyle>;
  listStyles: Record<string, { bullet: boolean[] }>;
  media: Record<string, WriterMedia>;
  notes: Record<string, WriterNote>;
  warnings: Set<string>;
}

function readStyleEl(s: XmlElement): OStyle {
  const tp = kid(s, 'style:text-properties');
  const pp = kid(s, 'style:paragraph-properties');
  const cp = kid(s, 'style:table-cell-properties');
  const char: CharAttrs = {};
  if (tp) {
    const a = tp.attrs;
    if (a['fo:font-weight']) char.fontWeight = a['fo:font-weight'] === 'bold' ? 700 : a['fo:font-weight'] === 'normal' ? 400 : +a['fo:font-weight'] || undefined;
    if (a['fo:font-style']) char.fontStyle = a['fo:font-style'] === 'italic' || a['fo:font-style'] === 'oblique' ? 'italic' : 'normal';
    if (a['style:text-underline-style']) char.underline = a['style:text-underline-style'] !== 'none' ? (a['style:text-underline-type'] === 'double' ? { style: 'double' } : true) : false;
    if (a['style:text-line-through-style']) char.strike = a['style:text-line-through-style'] !== 'none';
    const col = cssColor(a['fo:color']); if (col) char.color = col;
    const bg = cssColor(a['fo:background-color']); if (bg && a['fo:background-color'] !== 'transparent') char.highlight = bg;
    const fs = lengthToPx(a['fo:font-size']); if (fs) char.fontSize = round2(fs);
    const ff = a['style:font-name'] || a['fo:font-family']; if (ff) char.fontFamily = ff.replace(/^['"]|['"]$/g, '');
    const pos = a['style:text-position']; if (pos) { if (/^super|^\d/.test(pos) && !/^-/.test(pos) && !/^0%/.test(pos)) char.position = 'super'; else if (/^sub|^-/.test(pos)) char.position = 'sub'; }
    if (a['fo:font-variant'] === 'small-caps') char.caps = 'small-caps';
    if (a['fo:text-transform'] === 'uppercase') char.caps = 'all-caps';
    if (a['text:display'] === 'none') (char as any)._hidden = true;
  }
  const p: ParaAttrs = {};
  if (pp) {
    const a = pp.attrs;
    const ta = a['fo:text-align'];
    if (ta) p.align = ta === 'center' ? 'center' : ta === 'end' || ta === 'right' ? 'right' : ta === 'justify' ? 'justify' : 'left';
    const ml = lengthToPx(a['fo:margin-left']); if (ml) p.indentStart = round2(ml);
    const mr = lengthToPx(a['fo:margin-right']); if (mr) p.indentEnd = round2(mr);
    const ti = lengthToPx(a['fo:text-indent']); if (ti) p.indentFirst = round2(ti);
    const mt = lengthToPx(a['fo:margin-top']); if (mt !== undefined) p.spaceBefore = round2(mt);
    const mb = lengthToPx(a['fo:margin-bottom']); if (mb !== undefined) p.spaceAfter = round2(mb);
    const lh = a['fo:line-height'];
    if (lh) { if (/%$/.test(lh)) p.leading = { kind: 'multiple', value: parseFloat(lh) / 100 }; else { const v = lengthToPx(lh); if (v) p.leading = { kind: 'fixed', value: round2(v) }; } }
    if (a['fo:break-before'] === 'page') p.startOn = 'next-frame';
    if (a['fo:break-before'] === 'column') p.startOn = 'next-column';
    if (a['fo:keep-with-next'] === 'always') p.keepWithNext = true;
    const bg = cssColor(a['fo:background-color']); if (bg && a['fo:background-color'] !== 'transparent') p.shading = { color: bg, padding: 2 };
  }
  const cell = cp ? { shading: cssColor(cp.attrs['fo:background-color']) } : undefined;
  return clean({ family: s.attrs['style:family'] || '', parent: s.attrs['style:parent-style-name'], char, para: p, cell, outline: s.attrs['style:default-outline-level'] ? +s.attrs['style:default-outline-level'] : undefined, display: s.attrs['style:display-name'], listStyle: s.attrs['style:list-style-name'] });
}

function resolveStyle(ctx: Ctx, name: string | undefined): OStyle | undefined {
  if (!name) return undefined;
  const seen = new Set<string>();
  let cur = ctx.styles[name];
  const chain: OStyle[] = [];
  while (cur && !seen.has(name)) { chain.unshift(cur); seen.add(name); name = cur.parent; cur = name ? ctx.styles[name] : undefined as any; }
  if (!chain.length) return undefined;
  return chain.reduce<OStyle>((acc, s) => ({ ...acc, ...s, char: { ...acc.char, ...s.char }, para: { ...acc.para, ...s.para }, outline: s.outline ?? acc.outline, display: s.display ?? acc.display }), { family: '', char: {}, para: {} });
}

export function importOdt(bytes: Uint8Array, opts: { title?: string } = {}): ImportResult {
  const zip = readZip(bytes);
  const content = zip.text('content.xml');
  if (!content) {
    if (zip.has('index.xml') || zip.names.some(n => n.endsWith('.iwa'))) throw new Error('This is an Apple Pages file. In Pages choose File → Export To → Word (.docx), then import that file.');
    throw new Error('This OpenDocument file has no content. It may be damaged.');
  }
  const ctx: Ctx = { zip, styles: {}, listStyles: {}, media: {}, notes: {}, warnings: new Set() };
  const stylesXml = zip.text('styles.xml');
  const stylesRoot = stylesXml ? parseXml(stylesXml) : undefined;
  const root = parseXml(content);
  for (const r of [stylesRoot, root]) {
    if (!r) continue;
    for (const s of find(r, 'style:style')) ctx.styles[s.attrs['style:name']] = readStyleEl(s);
    for (const l of find(r, 'text:list-style')) ctx.listStyles[l.attrs['style:name']] = { bullet: Array.from({ length: 10 }, (_x, i) => !!kids(l).find(k => (k.attrs['text:level'] === String(i + 1)) && k.name === 'text:list-level-style-bullet')) };
  }
  // Page layout from the first master page.
  let setup = pageSetup();
  if (stylesRoot) {
    const master = find(stylesRoot, 'style:master-page')[0];
    const layoutName = master?.attrs['style:page-layout-name'];
    const layout = find(stylesRoot, 'style:page-layout').find(l => l.attrs['style:name'] === layoutName) || find(stylesRoot, 'style:page-layout')[0];
    const lp = kid(layout, 'style:page-layout-properties');
    if (lp) {
      const w = lengthToPx(lp.attrs['fo:page-width']), h = lengthToPx(lp.attrs['fo:page-height']);
      const m = (k: string, d: number) => round2(lengthToPx(lp.attrs[k]) ?? d);
      if (w && h) {
        setup = pageSetup('custom', lp.attrs['style:print-orientation'] === 'landscape' || w > h ? 'landscape' : 'portrait', {
          width: round2(w), height: round2(h), size: sizeName(w, h),
          margins: { top: m('fo:margin-top', 96), bottom: m('fo:margin-bottom', 96), left: m('fo:margin-left', 96), right: m('fo:margin-right', 96), header: 48, footer: 48, gutter: 0 },
        });
      }
      const cols = kid(lp, 'style:columns');
      if (cols && +cols.attrs['fo:column-count'] > 1) setup.columns = { count: +cols.attrs['fo:column-count'], gap: round2(lengthToPx(cols.attrs['fo:column-gap']) ?? 48) };
    }
  }
  const body = find(root, 'office:text')[0];
  if (!body) throw new Error('This OpenDocument file is not a text document (it may be a spreadsheet or presentation).');
  const paragraphs = readBlocks(ctx, body, { listLevel: 0 });
  const meta = zip.text('meta.xml');
  const title = (meta ? textOf(find(parseXml(meta), 'dc:title')[0]).trim() : '') || opts.title;
  const doc = createWriterDocument(story(paragraphs), { media: ctx.media, notes: ctx.notes, sections: [newSection(setup)], ...(title ? { properties: { title } } : {}) });
  return { format: 'odt', doc, warnings: [...ctx.warnings] };
}

function sizeName(w: number, h: number) {
  const [a, b] = [Math.min(w, h), Math.max(w, h)];
  for (const [name, s] of Object.entries(PAGE_SIZES)) if (Math.abs(s.width - a) < 3 && Math.abs(s.height - b) < 3) return name as keyof typeof PAGE_SIZES;
  return 'custom' as const;
}

interface BCtx { listLevel: number; listKind?: 'bullet' | 'number'; listStyle?: string; li?: { used: boolean } }

function readBlocks(ctx: Ctx, el: XmlElement, b: BCtx): Paragraph[] {
  const out: Paragraph[] = [];
  for (const c of kids(el)) {
    switch (c.name) {
      case 'text:p': case 'text:h': out.push(...readPara(ctx, c, b)); break;
      case 'text:list': {
        const styleName = c.attrs['text:style-name'] || b.listStyle;
        const lvl = b.listLevel + 1;
        const ls = styleName ? ctx.listStyles[styleName] : undefined;
        const kind: 'bullet' | 'number' = ls ? (ls.bullet[lvl - 1] ? 'bullet' : 'number') : 'bullet';
        for (const item of kids(c)) {
          if (item.name !== 'text:list-item' && item.name !== 'text:list-header') continue;
          out.push(...readBlocks(ctx, item, { listLevel: lvl, listKind: item.name === 'text:list-header' ? undefined : kind, listStyle: styleName, li: { used: false } }));
        }
        break;
      }
      case 'table:table': out.push(readTable(ctx, c)); break;
      case 'text:section': case 'text:index-body': case 'text:table-of-content': case 'text:illustration-index': case 'text:alphabetical-index': out.push(...readBlocks(ctx, kid(c, 'text:index-body') || c, b)); break;
      case 'text:soft-page-break': break;
      default: break;
    }
  }
  return out;
}

function readPara(ctx: Ctx, p: XmlElement, b: BCtx): Paragraph[] {
  const st = resolveStyle(ctx, p.attrs['text:style-name']);
  const attrs: ParaAttrs = { ...(st?.para || {}) };
  let styleId: string | undefined;
  if (p.name === 'text:h') {
    const lvl = +(p.attrs['text:outline-level'] || st?.outline || 1);
    styleId = `h${Math.min(6, Math.max(1, lvl))}`;
  } else {
    const dn = (st?.display || p.attrs['text:style-name'] || '').toLowerCase();
    if (dn === 'title') styleId = 'title';
    else if (dn === 'subtitle') styleId = 'subtitle';
    else if (dn === 'quotations' || dn === 'quote') styleId = 'quote';
    else if (/preformatted/.test(dn)) styleId = 'code';
    else if (/^heading[ _]?(\d)/.test(dn)) styleId = `h${dn.match(/(\d)/)![1]}`;
  }
  if (b.listKind && b.li) {
    if (!b.li.used) { attrs.list = { kind: b.listKind, level: b.listLevel, listId: b.listKind === 'bullet' ? 'bullets' : 'numbers' }; b.li.used = true; attrs.indentStart = undefined; attrs.indentFirst = undefined; }
    else attrs.indentStart = 24 * (b.listLevel + 1);
  }
  const segs: Run[][] = [[]];
  const breaks: ParaAttrs['startOn'][] = [];
  readInline(ctx, p, segs, breaks, st?.char || {});
  return segs.map((runs, i) => {
    const a = { ...attrs };
    if (i > 0) { a.startOn = breaks[i - 1]; delete a.list; }
    return para(runs, clean({ styleId, attrs: isEmptyObj(clean(a)) ? undefined : clean(a) }));
  });
}

function readInline(ctx: Ctx, el: XmlElement, segs: Run[][], breaks: ParaAttrs['startOn'][], inherited: CharAttrs) {
  const push = (text: string, a: CharAttrs) => { if (text && !(a as any)._hidden) segs[segs.length - 1].push(clean({ text, attrs: isEmptyObj(a) ? undefined : { ...a } })); };
  for (const c of el.children) {
    if (typeof c === 'string') { push(c.replace(/[\n\r\t ]+/g, ' '), inherited); continue; }
    switch (c.name) {
      case 'text:span': { const st = resolveStyle(ctx, c.attrs['text:style-name']); readInline(ctx, c, segs, breaks, { ...inherited, ...(st?.char || {}) }); break; }
      case 'text:a': readInline(ctx, c, segs, breaks, { ...inherited, href: c.attrs['xlink:href'] }); break;
      case 'text:s': push(' '.repeat(+(c.attrs['text:c'] || 1)), inherited); break;
      case 'text:tab': push('\t', inherited); break;
      case 'text:line-break': push(LSEP, inherited); break;
      case 'text:soft-page-break': break;
      case 'text:note': {
        const kind = c.attrs['text:note-class'] === 'endnote' ? 'endnote' : 'footnote';
        const id = newId(kind === 'footnote' ? 'fn' : 'en');
        const nb = kid(c, 'text:note-body');
        const ps = nb ? readBlocks(ctx, nb, { listLevel: 0 }) : [];
        if (!ps.length) ps.push(para([]));
        ps.forEach(p => { if (!p.styleId) p.styleId = kind; });
        ps[0].runs = [noteNumberRun(id, kind), ...ps[0].runs.map((r, i) => (i === 0 ? { ...r, text: ' ' + r.text.replace(/^\s+/, '') } : r))];
        ctx.notes[id] = { id, kind, story: story(ps) };
        segs[segs.length - 1].push(noteRefRun(id, kind));
        break;
      }
      case 'draw:frame': {
        const img = kid(c, 'draw:image');
        const w = lengthToPx(c.attrs['svg:width']) ?? 200, h = lengthToPx(c.attrs['svg:height']) ?? 150;
        const href = img?.attrs['xlink:href'];
        if (img && href && !/^https?:/.test(href)) {
          const bytes = ctx.zip.bytes(href.replace(/^\.\//, ''));
          if (bytes) {
            const m = newMedia(bytes, mimeForExt(href.split('.').pop() || 'png'), w, h, textOf(kid(c, 'svg:title')) || textOf(kid(c, 'svg:desc')) || undefined);
            if (/wmf|emf|svm/.test(m.mime || '') || /\.svm$/i.test(href)) ctx.warnings.add('Some pictures are metafiles; re-insert them as PNG or JPEG.');
            ctx.media[m.id] = m;
            segs[segs.length - 1].push(imageRun(m.id, w, h, inherited.href ? { href: inherited.href } : {}));
          }
        } else {
          const tb = kid(c, 'draw:text-box');
          if (tb) { for (const p of kids(tb, 'text:p')) readInline(ctx, p, segs, breaks, inherited); ctx.warnings.add('Text frames come in as inline text.'); }
        }
        break;
      }
      case 'text:bookmark': case 'text:bookmark-start': case 'text:bookmark-end': case 'office:annotation': case 'office:annotation-end': case 'text:sequence-decls': break;
      case 'text:page-number': segs[segs.length - 1].push({ text: OBJ, attrs: { field: { kind: 'page' }, object: { id: 'field', width: 8, ascent: 10, descent: 2 } } }); break;
      case 'text:page-count': segs[segs.length - 1].push({ text: OBJ, attrs: { field: { kind: 'pages' }, object: { id: 'field', width: 8, ascent: 10, descent: 2 } } }); break;
      default: readInline(ctx, c, segs, breaks, inherited); break;
    }
  }
}

function readTable(ctx: Ctx, t: XmlElement): Paragraph {
  const colEls: XmlElement[] = [];
  const collectCols = (el: XmlElement) => { for (const c of kids(el)) { if (c.name === 'table:table-column') colEls.push(c); else if (c.name === 'table:table-columns' || c.name === 'table:table-header-columns') collectCols(c); } };
  collectCols(t);
  const widths: number[] = [];
  for (const c of colEls) {
    const rep = Math.min(100, +(c.attrs['table:number-columns-repeated'] || 1));
    const st = ctx.styles[c.attrs['table:style-name'] || ''];
    void st;
    for (let i = 0; i < rep; i++) widths.push(0);
  }
  const rowEls: { el: XmlElement; header: boolean }[] = [];
  const collectRows = (el: XmlElement, header: boolean) => { for (const c of kids(el)) { if (c.name === 'table:table-row') rowEls.push({ el: c, header }); else if (c.name === 'table:table-header-rows') collectRows(c, true); else if (c.name === 'table:table-rows') collectRows(c, header); } };
  collectRows(t, false);
  const rows: TableRow[] = [];
  let cols = widths.length;
  for (const { el, header } of rowEls) {
    const cells: TableCell[] = [];
    for (const c of kids(el)) {
      if (c.name === 'table:covered-table-cell') { cells.push({ id: newId('c'), story: story([para([], { styleId: 'table-text' })]), vMerged: true }); continue; }
      if (c.name !== 'table:table-cell') continue;
      const st = resolveStyle(ctx, c.attrs['table:style-name']);
      const ps = readBlocks(ctx, c, { listLevel: 0 });
      cells.push(clean({
        id: newId('c'), story: story(ps.length ? ps.map(p => ({ ...p, styleId: p.styleId ?? 'table-text' })) : [para([], { styleId: 'table-text' })]),
        colSpan: +(c.attrs['table:number-columns-spanned'] || 1) > 1 ? +c.attrs['table:number-columns-spanned'] : undefined,
        rowSpan: +(c.attrs['table:number-rows-spanned'] || 1) > 1 ? +c.attrs['table:number-rows-spanned'] : undefined,
        shading: st?.cell?.shading && st.cell.shading !== '#ffffff' ? st.cell.shading : undefined,
      }));
    }
    // ODF writes a covered cell for every column a colspan covers; the model counts the span instead.
    const merged: TableCell[] = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      merged.push(c);
      if ((c.colSpan || 1) > 1) i += (c.colSpan || 1) - 1;
    }
    // A covered cell under a row-spanning cell gets the owner's colSpan (fixed below).
    cols = Math.max(cols, merged.reduce((s, c) => s + (c.colSpan || 1), 0));
    rows.push(clean({ id: newId('r'), cells: merged, header: header || undefined }));
  }
  // Pad rows to the grid.
  for (const r of rows) { let n = r.cells.reduce((s, c) => s + (c.colSpan || 1), 0); while (n++ < cols) r.cells.push({ id: newId('c'), story: story([para([], { styleId: 'table-text' })]) }); }
  const w = round2(624 / Math.max(1, cols));
  const line = { width: 0.75, color: '#000000', style: 'single' as const };
  const table: TableBlock = { id: newId('t'), columns: Array(cols).fill(w), rows, borders: { top: line, bottom: line, left: line, right: line, insideH: line, insideV: line } };
  return { id: newId(), runs: [{ text: '' }], table };
}

// ── Export ────────────────────────────────────────────────────────────────────────────────────

const NS_ATTRS = {
  'xmlns:office': 'urn:oasis:names:tc:opendocument:xmlns:office:1.0', 'xmlns:style': 'urn:oasis:names:tc:opendocument:xmlns:style:1.0',
  'xmlns:text': 'urn:oasis:names:tc:opendocument:xmlns:text:1.0', 'xmlns:table': 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  'xmlns:draw': 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0', 'xmlns:fo': 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0',
  'xmlns:xlink': 'http://www.w3.org/1999/xlink', 'xmlns:dc': 'http://purl.org/dc/elements/1.1/', 'xmlns:meta': 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0',
  'xmlns:svg': 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0', 'xmlns:loext': 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0', 'office:version': '1.3',
};
const cm = (px: number) => `${round2((px * 2.54) / 96)}cm`;
const pt = (px: number) => `${round2((px * 72) / 96)}pt`;

export async function exportOdt(doc: WriterDocument, opts: ExportOptions = {}): Promise<Uint8Array> {
  const auto: Map<string, string> = new Map(); // props xml → style name
  const autoStyles: string[] = [];
  const pics: { path: string; bytes: Uint8Array; mime: string }[] = [];
  const picPath = new Map<string, string>();
  for (const m of Object.values(doc.media || {})) {
    const b = await mediaBytes(m, opts);
    if (!b) continue;
    const path = `Pictures/${m.id}.${extForMime(b.mime)}`;
    pics.push({ path, bytes: b.bytes, mime: b.mime });
    picPath.set(m.id, path);
  }
  const textStyle = (a: CharAttrs): string | undefined => {
    const p: Record<string, string | undefined> = {};
    if (a.fontFamily) { p['style:font-name'] = a.fontFamily; p['fo:font-family'] = a.fontFamily; }
    if (a.fontSize) p['fo:font-size'] = pt(a.fontSize);
    if (a.fontWeight !== undefined) p['fo:font-weight'] = a.fontWeight >= 600 ? 'bold' : 'normal';
    if (a.fontStyle) p['fo:font-style'] = a.fontStyle;
    if (a.underline) { p['style:text-underline-style'] = 'solid'; p['style:text-underline-width'] = 'auto'; p['style:text-underline-color'] = 'font-color'; }
    if (a.strike) p['style:text-line-through-style'] = 'solid';
    if (a.color) p['fo:color'] = a.color;
    if (a.highlight) p['fo:background-color'] = a.highlight;
    if (a.position === 'super' || a.position === 'superior') p['style:text-position'] = 'super 58%';
    if (a.position === 'sub' || a.position === 'inferior') p['style:text-position'] = 'sub 58%';
    if (a.caps === 'small-caps') p['fo:font-variant'] = 'small-caps';
    if (a.caps === 'all-caps') p['fo:text-transform'] = 'uppercase';
    if (isEmptyObj(clean(p))) return undefined;
    const props = x('style:text-properties', p);
    const key = `T|${props}`;
    if (!auto.has(key)) { const name = `T${auto.size + 1}`; auto.set(key, name); autoStyles.push(x('style:style', { 'style:name': name, 'style:family': 'text' }, props)); }
    return auto.get(key);
  };
  const paraStyle = (a: ParaAttrs, parent: string, ch?: CharAttrs): string => {
    const p: Record<string, string | undefined> = {};
    if (a.align) p['fo:text-align'] = a.align === 'center' ? 'center' : a.align === 'right' || a.align === 'end' ? 'end' : a.align.startsWith('justify') ? 'justify' : 'start';
    if (a.indentStart && !a.list) p['fo:margin-left'] = cm(a.indentStart);
    if (a.indentEnd) p['fo:margin-right'] = cm(a.indentEnd);
    if (a.indentFirst && !a.list) p['fo:text-indent'] = cm(a.indentFirst);
    if (a.spaceBefore !== undefined) p['fo:margin-top'] = cm(a.spaceBefore);
    if (a.spaceAfter !== undefined) p['fo:margin-bottom'] = cm(a.spaceAfter);
    if (a.leading?.kind === 'multiple') p['fo:line-height'] = `${Math.round(a.leading.value * 100)}%`;
    if (a.leading?.kind === 'fixed') p['fo:line-height'] = cm(a.leading.value);
    if (a.startOn === 'next-frame') p['fo:break-before'] = 'page';
    if (a.startOn === 'next-column') p['fo:break-before'] = 'column';
    if (a.keepWithNext) p['fo:keep-with-next'] = 'always';
    if (a.shading?.color) p['fo:background-color'] = a.shading.color;
    const tp = ch ? x('style:text-properties', clean({ 'fo:font-size': ch.fontSize ? pt(ch.fontSize) : undefined, 'style:font-name': ch.fontFamily, 'fo:font-family': ch.fontFamily, 'fo:font-weight': ch.fontWeight !== undefined ? (ch.fontWeight >= 600 ? 'bold' : 'normal') : undefined, 'fo:font-style': ch.fontStyle, 'fo:color': ch.color })) : '';
    const props = (isEmptyObj(clean(p)) ? '' : x('style:paragraph-properties', p)) + (tp && tp !== '<style:text-properties/>' ? tp : '');
    if (!props) return parent;
    const key = `P|${parent}|${props}`;
    if (!auto.has(key)) { const name = `P${auto.size + 1}`; auto.set(key, name); autoStyles.push(x('style:style', { 'style:name': name, 'style:family': 'paragraph', 'style:parent-style-name': parent }, props)); }
    return auto.get(key)!;
  };
  const odfStyleName = (id?: string) => (!id || id === 'body' ? 'Standard' : /^h([1-6])$/.test(id) ? `Heading_20_${id[1]}` : id === 'title' ? 'Title' : id === 'subtitle' ? 'Subtitle' : id === 'quote' ? 'Quotations' : id === 'code' ? 'Preformatted_20_Text' : id === 'table-text' ? 'Table_20_Contents' : id === 'footnote' ? 'Footnote' : id === 'endnote' ? 'Endnote' : 'Standard');

  let noteN = 0;
  const runsXml = (runs: Run[]): string => runs.map(r => {
    const a = r.attrs || {};
    if (a.del) return '';
    const kind = objectKind(r);
    if (kind === 'image') {
      const path = picPath.get(a.object!.id);
      if (!path) return '';
      return x('draw:frame', { 'draw:name': a.object!.id, 'text:anchor-type': 'as-char', 'svg:width': cm(a.object!.width), 'svg:height': cm(a.object!.ascent + a.object!.descent), 'draw:z-index': 0 },
        x('draw:image', { 'xlink:href': path, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' }));
    }
    if (kind === 'field') {
      const f = a.field!;
      if (f.kind === 'noteRef') {
        const n = doc.notes[f.id];
        if (!n) return '';
        noteN++;
        return x('text:note', { 'text:id': `ftn${noteN}`, 'text:note-class': n.kind }, x('text:note-citation', null, String(noteN)),
          x('text:note-body', null, storyXml({ ...n.story, paragraphs: n.story.paragraphs.map(p => ({ ...p, runs: p.runs.filter(rr => rr.attrs?.field?.kind !== 'noteNumber') })) })));
      }
      if (f.kind === 'page') return x('text:page-number', { 'text:select-page': 'current' }, '1');
      if (f.kind === 'pages') return x('text:page-count', null, '1');
      return escapeXml(f.result || '');
    }
    const ch = { ...(r.styleId ? doc.styles.character[r.styleId]?.char : {}), ...a };
    let body = '';
    let buf = '';
    const flush = () => { if (buf) { body += escapeXml(buf).replace(/ {2,}/g, m => ` <text:s text:c="${m.length - 1}"/>`); buf = ''; } };
    for (const c of r.text) {
      if (c === '\t') { flush(); body += '<text:tab/>'; }
      else if (c === LSEP || c === '\n') { flush(); body += '<text:line-break/>'; }
      else if (c !== OBJ) buf += c;
    }
    flush();
    if (!body) return '';
    const name = textStyle(ch);
    let out = name ? x('text:span', { 'text:style-name': name }, body) : body;
    if (a.href) out = x('text:a', { 'xlink:type': 'simple', 'xlink:href': a.href }, out);
    return out;
  }).join('');

  const paraXml = (p: Paragraph): string => {
    const parent = odfStyleName(p.styleId);
    const name = paraStyle(p.attrs || {}, parent);
    const h = /^h([1-6])$/.exec(p.styleId || '');
    return h ? x('text:h', { 'text:style-name': name, 'text:outline-level': h[1] }, runsXml(p.runs)) : x('text:p', { 'text:style-name': name }, runsXml(p.runs));
  };
  const tableXml = (t: TableBlock): string => {
    const tname = `Table${auto.size + 1}`;
    auto.set(`TBL|${tname}`, tname);
    autoStyles.push(x('style:style', { 'style:name': tname, 'style:family': 'table' }, x('style:table-properties', { 'style:width': cm(t.columns.reduce((s, c) => s + c, 0)), 'table:align': t.align === 'center' ? 'center' : 'margins' })));
    const cols = t.columns.map((c, i) => { const cn = `${tname}.C${i + 1}`; autoStyles.push(x('style:style', { 'style:name': cn, 'style:family': 'table-column' }, x('style:table-column-properties', { 'style:column-width': cm(c) }))); return x('table:table-column', { 'table:style-name': cn }); }).join('');
    const cellStyle = (shade?: string) => {
      const key = `C|${shade || ''}`;
      if (!auto.has(key)) { const name = `${tname}.Cell${auto.size + 1}`; auto.set(key, name); autoStyles.push(x('style:style', { 'style:name': name, 'style:family': 'table-cell' }, x('style:table-cell-properties', { 'fo:border': '0.5pt solid #000000', 'fo:padding': '0.1cm', 'fo:background-color': shade }))); }
      return auto.get(key)!;
    };
    const rowXml = (r: TableRow) => x('table:table-row', null, r.cells.map(c => {
      const cells: string[] = [];
      if (c.vMerged) cells.push(x('table:covered-table-cell'));
      else cells.push(x('table:table-cell', { 'table:style-name': cellStyle(c.shading), 'office:value-type': 'string', 'table:number-columns-spanned': (c.colSpan || 1) > 1 ? c.colSpan : undefined, 'table:number-rows-spanned': (c.rowSpan || 1) > 1 ? c.rowSpan : undefined }, storyXml(c.story)));
      for (let k = 1; k < (c.colSpan || 1); k++) cells.push(x('table:covered-table-cell'));
      return cells.join('');
    }));
    const head = t.rows.filter(r => r.header), rest = t.rows.filter(r => !r.header);
    return x('table:table', { 'table:name': tname, 'table:style-name': tname }, cols, head.length && x('table:table-header-rows', null, head.map(rowXml)), rest.map(rowXml));
  };
  function storyXml(s: TextStory): string {
    let out = '';
    const stack: string[] = [];
    for (const p of s.paragraphs) {
      if (p.rev?.del) continue;
      const list = p.attrs?.list ?? (p.styleId ? doc.styles.paragraph[p.styleId]?.para?.list : undefined);
      const lvl = list ? Math.max(1, list.level ?? 1) : 0;
      while (stack.length > lvl) { out += '</text:list-item></text:list>'; stack.pop(); }
      if (list) {
        const ls = list.kind === 'number' ? 'LNum' : 'LBul';
        if (stack.length === lvl && stack[lvl - 1] !== ls) { out += '</text:list-item></text:list>'; stack.pop(); }
        if (stack.length === lvl) out += '</text:list-item><text:list-item>';
        while (stack.length < lvl) { out += `<text:list${stack.length === 0 ? ` text:style-name="${ls}"` : ''}><text:list-item>`; stack.push(ls); }
      }
      out += p.table ? tableXml(p.table) : paraXml(p);
    }
    while (stack.length) { out += '</text:list-item></text:list>'; stack.pop(); }
    return out || x('text:p', { 'text:style-name': 'Standard' });
  }

  const body = storyXml(doc.story);
  const setup = doc.sections[0]?.setup;
  const bodyChar = doc.styles.paragraph.body?.char || {};
  const listStyles = x('text:list-style', { 'style:name': 'LBul' }, Array.from({ length: 9 }, (_x, i) => x('text:list-level-style-bullet', { 'text:level': i + 1, 'text:bullet-char': ['•', '◦', '▪'][i % 3] },
    x('style:list-level-properties', { 'text:list-level-position-and-space-mode': 'label-alignment' }, x('style:list-level-label-alignment', { 'text:label-followed-by': 'listtab', 'fo:text-indent': '-0.635cm', 'fo:margin-left': `${round2(1.27 + i * 0.635)}cm` })))))
    + x('text:list-style', { 'style:name': 'LNum' }, Array.from({ length: 9 }, (_x, i) => x('text:list-level-style-number', { 'text:level': i + 1, 'style:num-suffix': '.', 'style:num-format': ['1', 'a', 'i'][i % 3] },
      x('style:list-level-properties', { 'text:list-level-position-and-space-mode': 'label-alignment' }, x('style:list-level-label-alignment', { 'text:label-followed-by': 'listtab', 'fo:text-indent': '-0.635cm', 'fo:margin-left': `${round2(1.27 + i * 0.635)}cm` })))));
  const content = XML_HEAD + x('office:document-content', NS_ATTRS,
    x('office:automatic-styles', null, autoStyles, listStyles),
    x('office:body', null, x('office:text', null, body)));
  const common = (id: string, name: string, display: string, family = 'paragraph') => {
    const st = doc.styles.paragraph[id];
    const ch = st?.char || {};
    const pp = st?.para || {};
    return x('style:style', { 'style:name': name, 'style:display-name': display, 'style:family': family, 'style:parent-style-name': name === 'Standard' ? undefined : 'Standard', 'style:default-outline-level': /^Heading_20_(\d)$/.exec(name)?.[1] },
      x('style:paragraph-properties', clean({ 'fo:margin-top': pp.spaceBefore !== undefined ? cm(pp.spaceBefore) : undefined, 'fo:margin-bottom': pp.spaceAfter !== undefined ? cm(pp.spaceAfter) : undefined, 'fo:keep-with-next': pp.keepWithNext ? 'always' : undefined, 'fo:text-align': pp.align === 'center' ? 'center' : undefined, 'fo:margin-left': pp.indentStart ? cm(pp.indentStart) : undefined })),
      x('style:text-properties', clean({ 'style:font-name': ch.fontFamily, 'fo:font-family': ch.fontFamily, 'fo:font-size': ch.fontSize ? pt(ch.fontSize) : undefined, 'fo:font-weight': ch.fontWeight !== undefined ? (ch.fontWeight >= 600 ? 'bold' : 'normal') : undefined, 'fo:font-style': ch.fontStyle, 'fo:color': ch.color })));
  };
  const fonts = new Set<string>();
  for (const s of Object.values(doc.styles.paragraph)) if (s.char?.fontFamily) fonts.add(s.char.fontFamily);
  for (const k of auto.keys()) { const m = k.match(/style:font-name="([^"]+)"/); if (m) fonts.add(m[1]); }
  const styles = XML_HEAD + x('office:document-styles', NS_ATTRS,
    x('office:font-face-decls', null, [...fonts].map(f => x('style:font-face', { 'style:name': f, 'svg:font-family': `'${f}'` }))),
    x('office:styles', null,
      x('style:default-style', { 'style:family': 'paragraph' }, x('style:text-properties', clean({ 'style:font-name': bodyChar.fontFamily, 'fo:font-size': bodyChar.fontSize ? pt(bodyChar.fontSize) : '12pt', 'fo:language': (doc.settings?.language || 'en-US').split('-')[0], 'fo:country': (doc.settings?.language || 'en-US').split('-')[1] || 'US' }))),
      common('body', 'Standard', 'Default Paragraph Style'),
      ...[1, 2, 3, 4, 5, 6].map(i => common(`h${i}`, `Heading_20_${i}`, `Heading ${i}`)),
      common('title', 'Title', 'Title'), common('subtitle', 'Subtitle', 'Subtitle'), common('quote', 'Quotations', 'Quotations'),
      common('code', 'Preformatted_20_Text', 'Preformatted Text'), common('table-text', 'Table_20_Contents', 'Table Contents'),
      common('footnote', 'Footnote', 'Footnote'), common('endnote', 'Endnote', 'Endnote')),
    x('office:automatic-styles', null, x('style:page-layout', { 'style:name': 'pm1' }, x('style:page-layout-properties', setup ? {
      'fo:page-width': cm(setup.width), 'fo:page-height': cm(setup.height), 'style:print-orientation': setup.orientation,
      'fo:margin-top': cm(setup.margins.top), 'fo:margin-bottom': cm(setup.margins.bottom), 'fo:margin-left': cm(setup.margins.left), 'fo:margin-right': cm(setup.margins.right),
    } : null, setup && setup.columns?.count > 1 && x('style:columns', { 'fo:column-count': setup.columns.count, 'fo:column-gap': cm(setup.columns.gap) })))),
    x('office:master-styles', null, x('style:master-page', { 'style:name': 'Standard', 'style:page-layout-name': 'pm1' })));
  const meta = XML_HEAD + x('office:document-meta', NS_ATTRS, x('office:meta', null, x('meta:generator', null, `Plajah ${CANVAS_BRAND}`), doc.properties?.title && x('dc:title', null, escapeXml(doc.properties.title)), doc.properties?.creator && x('dc:creator', null, escapeXml(doc.properties.creator))));
  const manifest = XML_HEAD + x('manifest:manifest', { 'xmlns:manifest': 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0', 'manifest:version': '1.3' },
    x('manifest:file-entry', { 'manifest:full-path': '/', 'manifest:version': '1.3', 'manifest:media-type': 'application/vnd.oasis.opendocument.text' }),
    x('manifest:file-entry', { 'manifest:full-path': 'content.xml', 'manifest:media-type': 'text/xml' }),
    x('manifest:file-entry', { 'manifest:full-path': 'styles.xml', 'manifest:media-type': 'text/xml' }),
    x('manifest:file-entry', { 'manifest:full-path': 'meta.xml', 'manifest:media-type': 'text/xml' }),
    pics.map(p => x('manifest:file-entry', { 'manifest:full-path': p.path, 'manifest:media-type': p.mime })));
  return writeZip([
    { name: 'mimetype', data: 'application/vnd.oasis.opendocument.text', store: true },
    { name: 'content.xml', data: content },
    { name: 'styles.xml', data: styles },
    { name: 'meta.xml', data: meta },
    ...pics.map(p => ({ name: p.path, data: p.bytes, store: true })),
    { name: 'META-INF/manifest.xml', data: manifest },
  ]);
}

export { isEl };

// formats/docxWrite — WriterDocument → Word (.docx).
//
// Writes a package Word, Google Docs, Pages and LibreOffice open without repair: real named
// styles (Heading 1… so outlines and TOCs work), multilevel numbering, tables with spans and
// merges, inline and floating pictures, hyperlinks, bookmarks, comments, tracked changes,
// footnotes/endnotes, PAGE/NUMPAGES fields, sections with their own page setup, headers and
// footers, and document properties.

import { type CharAttrs, type ParaAttrs, type Paragraph, type Run, type StyleSheet, type TableBlock, type TableBorders, type TextStory, type BorderSpec } from '../model';
import type { DocSection, ListDefinition, WriterDocument, WriterMedia } from '../document/types';
import { XML_HEAD, escapeXml, x, type XChild } from './xml';
import { writeZip, type ZipEntry } from './zip';
import { type ExportOptions, LSEP, OBJ, extForMime, mediaBytes, nearestHighlight, pxToEmu, pxToHalfPt, pxToTwip, objectKind } from './common';
import { CANVAS_BRAND } from '../../tela/telaBrand';

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
};
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const t = (s: string) => escapeXml(s);

/** Model style id → Word styleId (built-ins keep Word's own ids so Word treats them as built-in). */
const WORD_ID: Record<string, [string, string]> = {
  body: ['Normal', 'Normal'], title: ['Title', 'Title'], subtitle: ['Subtitle', 'Subtitle'], quote: ['Quote', 'Quote'],
  'intense-quote': ['IntenseQuote', 'Intense Quote'], caption: ['Caption', 'caption'], 'list-paragraph': ['ListParagraph', 'List Paragraph'],
  'no-spacing': ['NoSpacing', 'No Spacing'], header: ['Header', 'header'], footer: ['Footer', 'footer'], footnote: ['FootnoteText', 'footnote text'],
  endnote: ['EndnoteText', 'endnote text'], 'toc-heading': ['TOCHeading', 'TOC Heading'], toc1: ['TOC1', 'toc 1'], toc2: ['TOC2', 'toc 2'], toc3: ['TOC3', 'toc 3'],
  list: ['ListBullet', 'List Bullet'], 'list-number': ['ListNumber', 'List Number'], code: ['Code', 'Code'],
  h1: ['Heading1', 'heading 1'], h2: ['Heading2', 'heading 2'], h3: ['Heading3', 'heading 3'], h4: ['Heading4', 'heading 4'], h5: ['Heading5', 'heading 5'], h6: ['Heading6', 'heading 6'],
};
const WORD_CHAR_ID: Record<string, [string, string]> = {
  strong: ['Strong', 'Strong'], emphasis: ['Emphasis', 'Emphasis'], link: ['Hyperlink', 'Hyperlink'], 'note-ref': ['FootnoteReference', 'footnote reference'],
  'subtle-emphasis': ['SubtleEmphasis', 'Subtle Emphasis'], 'intense-emphasis': ['IntenseEmphasis', 'Intense Emphasis'], code: ['CodeChar', 'Code Char'], smallcaps: ['SmallCaps', 'Small Caps'],
};
const safeId = (id: string) => id.replace(/^w-/, '').replace(/[^A-Za-z0-9]/g, '') || 'Style';
const pStyleId = (id: string) => WORD_ID[id]?.[0] ?? safeId(id);
const cStyleId = (id: string) => WORD_CHAR_ID[id]?.[0] ?? `${safeId(id)}Char`;

interface W {
  doc: WriterDocument;
  opts: ExportOptions;
  rels: { id: string; type: string; target: string; external?: boolean }[];
  media: { name: string; bytes: Uint8Array; ext: string }[];
  mediaRel: Map<string, { rid: string; m: WriterMedia; svgRid?: string }>;
  numIds: Map<string, number>;
  bookmarkIds: Map<string, number>;
  commentIds: Map<string, number>;
  noteIds: Map<string, number>;
  revId: number;
  drawingId: number;
  floatsByPara: Map<string, string[]>;
  /** Which comments/bookmarks are currently open while writing a story. */
  open: { comments: Set<string>; bookmarks: Set<string> };
  partRels: { id: string; type: string; target: string; external?: boolean }[] | null;
}

export async function exportDocx(doc: WriterDocument, opts: ExportOptions = {}): Promise<Uint8Array> {
  const w: W = {
    doc, opts, rels: [], media: [], mediaRel: new Map(), numIds: new Map(), bookmarkIds: new Map(), commentIds: new Map(), noteIds: new Map(),
    revId: 1, drawingId: 1, floatsByPara: new Map(), open: { comments: new Set(), bookmarks: new Set() }, partRels: null,
  };
  for (const f of Object.values(doc.floats || {})) { const a = w.floatsByPara.get(f.anchorParagraphId) || []; a.push(f.id); w.floatsByPara.set(f.anchorParagraphId, a); }
  // Media first so relationship ids are known while writing.
  let n = 1;
  for (const m of Object.values(doc.media || {})) {
    const got = await mediaBytes(m, opts);
    if (!got) continue;
    if (got.mime === 'image/svg+xml') {
      // Word shows the SVG (Office 2016+) and keeps a PNG for older readers, as Word itself writes it.
      const png = (opts.rasterize ? await opts.rasterize(got.bytes, m.width, m.height).catch(() => null) : null) || TRANSPARENT_PNG;
      const k = n++;
      w.media.push({ name: `image${k}.png`, bytes: png, ext: 'png' }, { name: `image${k}.svg`, bytes: got.bytes, ext: 'svg' });
      w.rels.push({ id: `rIdImg${k}`, type: `${REL}/image`, target: `media/image${k}.png` }, { id: `rIdSvg${k}`, type: `${REL}/image`, target: `media/image${k}.svg` });
      w.mediaRel.set(m.id, { rid: `rIdImg${k}`, svgRid: `rIdSvg${k}`, m });
      continue;
    }
    const ext = extForMime(got.mime);
    const name = `image${n++}.${ext}`;
    w.media.push({ name, bytes: got.bytes, ext });
    const rid = `rIdImg${n}`;
    w.rels.push({ id: rid, type: `${REL}/image`, target: `media/${name}` });
    w.mediaRel.set(m.id, { rid, m });
  }
  // Numbering ids for every list used.
  const usedLists = new Set<string>();
  const visit = (s: TextStory) => { for (const p of s.paragraphs) { const l = p.attrs?.list ?? doc.styles.paragraph[p.styleId || '']?.para?.list; if (l) usedLists.add(listKey(l)); if (p.table) for (const r of p.table.rows) for (const c of r.cells) visit(c.story); } };
  visit(doc.story);
  for (const s of Object.values(doc.headerFooters || {})) visit(s);
  for (const nt of Object.values(doc.notes || {})) visit(nt.story);
  for (const st of Object.values(doc.styles.paragraph)) if (st.para?.list) usedLists.add(listKey(st.para.list));
  [...usedLists].forEach((k, i) => w.numIds.set(k, i + 1));
  Object.keys(doc.comments || {}).forEach((id, i) => w.commentIds.set(id, i));
  let fn = 1, en = 1;
  for (const nt of Object.values(doc.notes || {})) w.noteIds.set(nt.id, nt.kind === 'footnote' ? fn++ : en++);

  // Headers/footers: one part each.
  const hfParts: ZipEntry[] = [];
  const hfRid = new Map<string, string>();
  let hfN = 1;
  const hfKinds = new Map<string, 'header' | 'footer'>();
  for (const s of doc.sections) {
    for (const id of Object.values(s.headers || {})) if (id) hfKinds.set(id, 'header');
    for (const id of Object.values(s.footers || {})) if (id) hfKinds.set(id, 'footer');
  }
  for (const [id, kind] of hfKinds) {
    const st = doc.headerFooters[id];
    if (!st) continue;
    const name = `${kind}${hfN++}.xml`;
    const rid = `rIdHf${hfN}`;
    w.rels.push({ id: rid, type: `${REL}/${kind}`, target: name });
    hfRid.set(id, rid);
    const tag = kind === 'header' ? 'w:hdr' : 'w:ftr';
    hfParts.push(...partWithRels(w, `word/${name}`, () => XML_HEAD + x(tag, nsAttrs(), storyXml(w, st))));
  }

  const body = bodyXml(w, hfRid);
  const hasComments = w.commentIds.size > 0;
  const notes = Object.values(doc.notes || {});
  w.rels.push(
    { id: 'rIdStyles', type: `${REL}/styles`, target: 'styles.xml' },
    { id: 'rIdNumbering', type: `${REL}/numbering`, target: 'numbering.xml' },
    { id: 'rIdSettings', type: `${REL}/settings`, target: 'settings.xml' },
    { id: 'rIdFootnotes', type: `${REL}/footnotes`, target: 'footnotes.xml' },
    { id: 'rIdEndnotes', type: `${REL}/endnotes`, target: 'endnotes.xml' },
    { id: 'rIdFontTable', type: `${REL}/fontTable`, target: 'fontTable.xml' },
  );
  if (hasComments) w.rels.push({ id: 'rIdComments', type: `${REL}/comments`, target: 'comments.xml' });

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: contentTypes(w, hfParts, hasComments) },
    { name: '_rels/.rels', data: XML_HEAD + x('Relationships', { xmlns: 'http://schemas.openxmlformats.org/package/2006/relationships' },
      x('Relationship', { Id: 'rId1', Type: `${REL}/officeDocument`, Target: 'word/document.xml' }),
      x('Relationship', { Id: 'rId2', Type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', Target: 'docProps/core.xml' }),
      x('Relationship', { Id: 'rId3', Type: `${REL}/extended-properties`, Target: 'docProps/app.xml' })) },
    { name: 'word/document.xml', data: XML_HEAD + x('w:document', nsAttrs(), x('w:body', null, body)) },
    { name: 'word/styles.xml', data: stylesXml(doc.styles) },
    { name: 'word/numbering.xml', data: numberingXml(w) },
    { name: 'word/settings.xml', data: settingsXml(doc) },
    { name: 'word/fontTable.xml', data: XML_HEAD + x('w:fonts', { 'xmlns:w': NS.w }, [...fontsUsed(doc)].map(f => x('w:font', { 'w:name': f }))) },
    ...partWithRels(w, 'word/footnotes.xml', () => notesXml(w, notes.filter(n => n.kind === 'footnote'), 'footnote')),
    ...partWithRels(w, 'word/endnotes.xml', () => notesXml(w, notes.filter(n => n.kind === 'endnote'), 'endnote')),
    ...(hasComments ? [{ name: 'word/comments.xml', data: commentsXml(w) }] : []),
    ...hfParts,
    { name: 'word/_rels/document.xml.rels', data: relsXml(w.rels) },
    { name: 'docProps/core.xml', data: coreXml(doc, opts) },
    { name: 'docProps/app.xml', data: XML_HEAD + x('Properties', { xmlns: 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties' }, x('Application', null, `Plajah ${CANVAS_BRAND}`)) },
    ...w.media.map(m => ({ name: `word/media/${m.name}`, data: m.bytes, store: true })),
  ];
  return writeZip(entries);
}

/** A part other than document.xml keeps its own relationships (links, pictures). */
function partWithRels(w: W, name: string, build: () => string): ZipEntry[] {
  w.partRels = [];
  const data = build();
  const rels = w.partRels;
  w.partRels = null;
  const out: ZipEntry[] = [{ name, data }];
  if (rels.length) out.push({ name: name.replace(/^word\//, 'word/_rels/') + '.rels', data: relsXml(rels) });
  return out;
}

/** Relationship id for a picture in the part being written. */
function imageRid(w: W, mediaId: string): { rid: string; m: WriterMedia; svgRid?: string } | undefined {
  const ref = w.mediaRel.get(mediaId);
  if (!ref || !w.partRels) return ref;
  const local = (rid: string | undefined) => {
    const target = rid ? w.rels.find(r => r.id === rid)?.target : undefined;
    if (!target) return undefined;
    let r = w.partRels!.find(x => x.target === target);
    if (!r) { r = { id: `rIdP${w.partRels!.length + 1}`, type: `${REL}/image`, target }; w.partRels!.push(r); }
    return r.id;
  };
  const rid = local(ref.rid);
  return rid ? { rid, m: ref.m, svgRid: local(ref.svgRid) } : undefined;
}

function nsAttrs() {
  return { 'xmlns:w': NS.w, 'xmlns:r': NS.r, 'xmlns:wp': NS.wp, 'xmlns:a': NS.a, 'xmlns:pic': NS.pic };
}

function relsXml(rels: W['rels']): string {
  return XML_HEAD + x('Relationships', { xmlns: 'http://schemas.openxmlformats.org/package/2006/relationships' },
    rels.map(r => x('Relationship', { Id: r.id, Type: r.type, Target: r.target, TargetMode: r.external ? 'External' : undefined })));
}

function contentTypes(w: W, hf: ZipEntry[], comments: boolean): string {
  const exts = new Set(w.media.map(m => m.ext));
  const mime: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', emf: 'image/x-emf', wmf: 'image/x-wmf', tif: 'image/tiff', ico: 'image/x-icon', avif: 'image/avif' };
  const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  return XML_HEAD + x('Types', { xmlns: 'http://schemas.openxmlformats.org/package/2006/content-types' },
    x('Default', { Extension: 'rels', ContentType: 'application/vnd.openxmlformats-package.relationships+xml' }),
    x('Default', { Extension: 'xml', ContentType: 'application/xml' }),
    [...exts].map(e => x('Default', { Extension: e, ContentType: mime[e] || 'application/octet-stream' })),
    x('Override', { PartName: '/word/document.xml', ContentType: `${WML}.document.main+xml` }),
    x('Override', { PartName: '/word/styles.xml', ContentType: `${WML}.styles+xml` }),
    x('Override', { PartName: '/word/numbering.xml', ContentType: `${WML}.numbering+xml` }),
    x('Override', { PartName: '/word/settings.xml', ContentType: `${WML}.settings+xml` }),
    x('Override', { PartName: '/word/fontTable.xml', ContentType: `${WML}.fontTable+xml` }),
    x('Override', { PartName: '/word/footnotes.xml', ContentType: `${WML}.footnotes+xml` }),
    x('Override', { PartName: '/word/endnotes.xml', ContentType: `${WML}.endnotes+xml` }),
    comments && x('Override', { PartName: '/word/comments.xml', ContentType: `${WML}.comments+xml` }),
    hf.map(p => x('Override', { PartName: `/${p.name}`, ContentType: `${WML}.${p.name.includes('header') ? 'header' : 'footer'}+xml` })),
    x('Override', { PartName: '/docProps/core.xml', ContentType: 'application/vnd.openxmlformats-package.core-properties+xml' }),
    x('Override', { PartName: '/docProps/app.xml', ContentType: 'application/vnd.openxmlformats-officedocument.extended-properties+xml' }));
}

function coreXml(doc: WriterDocument, opts: ExportOptions): string {
  const p = doc.properties || {};
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return XML_HEAD + x('cp:coreProperties', {
    'xmlns:cp': 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties', 'xmlns:dc': 'http://purl.org/dc/elements/1.1/',
    'xmlns:dcterms': 'http://purl.org/dc/terms/', 'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
  },
  p.title && x('dc:title', null, t(p.title)), p.subject && x('dc:subject', null, t(p.subject)),
  x('dc:creator', null, t(p.creator || opts.author || `Plajah ${CANVAS_BRAND}`)), p.description && x('dc:description', null, t(p.description)),
  p.keywords && x('cp:keywords', null, t(p.keywords)),
  x('dcterms:created', { 'xsi:type': 'dcterms:W3CDTF' }, now), x('dcterms:modified', { 'xsi:type': 'dcterms:W3CDTF' }, now));
}

function settingsXml(doc: WriterDocument): string {
  return XML_HEAD + x('w:settings', { 'xmlns:w': NS.w },
    doc.settings?.trackChanges && x('w:trackRevisions'),
    x('w:defaultTabStop', { 'w:val': 720 }),
    doc.settings?.oddEvenHeaders && x('w:evenAndOddHeaders'),
    x('w:characterSpacingControl', { 'w:val': 'doNotCompress' }),
    x('w:footnotePr', null, x('w:footnote', { 'w:id': -1 }), x('w:footnote', { 'w:id': 0 })),
    x('w:endnotePr', null, x('w:endnote', { 'w:id': -1 }), x('w:endnote', { 'w:id': 0 })),
    x('w:compat', null, x('w:compatSetting', { 'w:name': 'compatibilityMode', 'w:uri': 'http://schemas.microsoft.com/office/word', 'w:val': 15 })));
}

function fontsUsed(doc: WriterDocument): Set<string> {
  const out = new Set<string>();
  for (const s of Object.values(doc.styles.paragraph)) if (s.char?.fontFamily) out.add(s.char.fontFamily);
  const visit = (st: TextStory) => { for (const p of st.paragraphs) { for (const r of p.runs) if (r.attrs?.fontFamily) out.add(r.attrs.fontFamily); if (p.table) for (const row of p.table.rows) for (const c of row.cells) visit(c.story); } };
  visit(doc.story);
  return out;
}

// ── Styles ────────────────────────────────────────────────────────────────────────────────────

function stylesXml(sheet: StyleSheet): string {
  const body = sheet.paragraph[sheet.defaultParagraph] ?? sheet.paragraph.body;
  const styles: string[] = [];
  for (const s of Object.values(sheet.paragraph)) {
    const [id, name] = WORD_ID[s.id] ?? [pStyleId(s.id), s.name];
    const isDefault = s.id === sheet.defaultParagraph;
    const level = /^h([1-6])$/.exec(s.id);
    styles.push(x('w:style', { 'w:type': 'paragraph', 'w:styleId': id, 'w:default': isDefault ? 1 : undefined, 'w:customStyle': WORD_ID[s.id] ? undefined : 1 },
      x('w:name', { 'w:val': name }),
      !isDefault && x('w:basedOn', { 'w:val': pStyleId(s.basedOn || sheet.defaultParagraph) }),
      s.next && sheet.paragraph[s.next] && x('w:next', { 'w:val': pStyleId(s.next) }),
      x('w:qFormat'),
      pPrXml(null, { ...(s.para || {}) }, level ? +level[1] - 1 : undefined, true),
      rPrXml(s.char || {}, null)));
  }
  for (const s of Object.values(sheet.character)) {
    const [id, name] = WORD_CHAR_ID[s.id] ?? [cStyleId(s.id), s.name];
    styles.push(x('w:style', { 'w:type': 'character', 'w:styleId': id, 'w:customStyle': WORD_CHAR_ID[s.id] ? undefined : 1 },
      x('w:name', { 'w:val': name }), s.basedOn && sheet.character[s.basedOn] && x('w:basedOn', { 'w:val': cStyleId(s.basedOn) }), rPrXml(s.char || {}, null)));
  }
  styles.push(x('w:style', { 'w:type': 'table', 'w:default': 1, 'w:styleId': 'TableNormal' }, x('w:name', { 'w:val': 'Normal Table' }),
    x('w:tblPr', null, x('w:tblInd', { 'w:w': 0, 'w:type': 'dxa' }), x('w:tblCellMar', null, x('w:top', { 'w:w': 0, 'w:type': 'dxa' }), x('w:left', { 'w:w': 108, 'w:type': 'dxa' }), x('w:bottom', { 'w:w': 0, 'w:type': 'dxa' }), x('w:right', { 'w:w': 108, 'w:type': 'dxa' })))));
  return XML_HEAD + x('w:styles', { 'xmlns:w': NS.w },
    x('w:docDefaults', null,
      x('w:rPrDefault', null, rPrXml({ fontFamily: body?.char?.fontFamily, fontSize: body?.char?.fontSize, language: 'en-US' }, null)),
      x('w:pPrDefault', null, x('w:pPr', null, x('w:spacing', { 'w:after': 0, 'w:line': 240, 'w:lineRule': 'auto' })))),
    styles);
}

// ── Numbering ─────────────────────────────────────────────────────────────────────────────────

type ListAttr = NonNullable<ParaAttrs['list']>;
const listKey = (l: ListAttr) => l.listId ?? (l.kind === 'bullet' ? 'bullets' : 'numbers');
const WFMT: Record<string, string> = { decimal: 'decimal', 'lower-alpha': 'lowerLetter', 'upper-alpha': 'upperLetter', 'lower-roman': 'lowerRoman', 'upper-roman': 'upperRoman', bullet: 'bullet', none: 'none' };

function numberingXml(w: W): string {
  const abs: string[] = [], nums: string[] = [];
  for (const [key, numId] of w.numIds) {
    const def: ListDefinition | undefined = w.doc.lists?.[key] ?? w.doc.lists?.[key.replace(/-\d+$/, '')];
    const bullet = key === 'bullets' || (def?.levels[0]?.format === 'bullet');
    const levels = Array.from({ length: 9 }, (_, i) => {
      const lv = def?.levels[i];
      const fmt = lv?.format ?? (bullet ? 'bullet' : (['decimal', 'lower-alpha', 'lower-roman'] as const)[i % 3]);
      const text = fmt === 'bullet' ? (lv?.bullet ?? ['•', '◦', '▪'][i % 3]) : fmt === 'none' ? '' : (lv?.template ?? `%${i + 1}.`);
      const indent = lv?.indent ?? 24 * (i + 1) + 24;
      const hanging = lv?.hanging ?? 24;
      return x('w:lvl', { 'w:ilvl': i },
        x('w:start', { 'w:val': lv?.start ?? 1 }), x('w:numFmt', { 'w:val': WFMT[fmt] || 'decimal' }), x('w:lvlText', { 'w:val': text }), x('w:lvlJc', { 'w:val': 'left' }),
        x('w:pPr', null, x('w:ind', { 'w:left': pxToTwip(indent), 'w:hanging': pxToTwip(hanging) })),
        fmt === 'bullet' && x('w:rPr', null, x('w:rFonts', { 'w:ascii': 'Arial', 'w:hAnsi': 'Arial', 'w:hint': 'default' })));
    });
    abs.push(x('w:abstractNum', { 'w:abstractNumId': numId }, x('w:multiLevelType', { 'w:val': 'hybridMultilevel' }), levels));
    nums.push(x('w:num', { 'w:numId': numId }, x('w:abstractNumId', { 'w:val': numId })));
  }
  return XML_HEAD + x('w:numbering', { 'xmlns:w': NS.w }, abs, nums);
}

// ── Properties ────────────────────────────────────────────────────────────────────────────────

function pPrXml(w: W | null, a: ParaAttrs, outline?: number, inStyle = false, extra: XChild[] = [], styleId?: string, sectPr?: string): string {
  const out: XChild[] = [];
  if (styleId) out.push(x('w:pStyle', { 'w:val': pStyleId(styleId) }));
  if (a.keepWithNext) out.push(x('w:keepNext'));
  if (a.keepTogether) out.push(x('w:keepLines'));
  if (a.startOn === 'next-frame') out.push(x('w:pageBreakBefore'));
  if (a.widows !== undefined || a.orphans !== undefined) out.push(x('w:widowControl', { 'w:val': (a.widows ?? 2) > 1 ? undefined : 0 }));
  if (a.list && w) out.push(x('w:numPr', null, x('w:ilvl', { 'w:val': Math.max(0, (a.list.level ?? 1) - 1) }), x('w:numId', { 'w:val': w.numIds.get(listKey(a.list)) ?? 0 })));
  if (a.border) { const b = { 'w:val': 'single', 'w:sz': Math.max(2, Math.round((a.border.width ?? 1) * 6)), 'w:space': Math.round((a.border.padding ?? 4) * 0.75), 'w:color': hex(a.border.color) }; out.push(x('w:pBdr', null, x('w:top', b), x('w:left', b), x('w:bottom', b), x('w:right', b))); }
  if (a.shading?.color) out.push(x('w:shd', { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': hex(a.shading.color) }));
  if (a.tabs?.length) out.push(x('w:tabs', null, a.tabs.map(tb => x('w:tab', { 'w:val': tb.align === 'right' ? 'right' : tb.align || 'left', 'w:leader': tb.leader === '.' ? 'dot' : tb.leader === '-' ? 'hyphen' : tb.leader === '_' ? 'underscore' : undefined, 'w:pos': pxToTwip(tb.position) }))));
  if (a.spaceBefore !== undefined || a.spaceAfter !== undefined || a.leading) {
    const lead = a.leading;
    out.push(x('w:spacing', {
      'w:before': a.spaceBefore !== undefined ? pxToTwip(a.spaceBefore) : undefined,
      'w:after': a.spaceAfter !== undefined ? pxToTwip(a.spaceAfter) : undefined,
      'w:line': lead ? (lead.kind === 'fixed' ? pxToTwip(lead.value) : Math.round((lead.kind === 'multiple' ? lead.value : (lead.factor ?? 1.2) / 1.17) * 240)) : undefined,
      'w:lineRule': lead ? (lead.kind === 'fixed' ? 'exact' : 'auto') : undefined,
    }));
  }
  if (a.indentStart !== undefined || a.indentEnd !== undefined || a.indentFirst !== undefined) {
    out.push(x('w:ind', {
      'w:left': a.indentStart !== undefined ? pxToTwip(a.indentStart) : undefined,
      'w:right': a.indentEnd !== undefined ? pxToTwip(a.indentEnd) : undefined,
      'w:firstLine': a.indentFirst !== undefined && a.indentFirst > 0 ? pxToTwip(a.indentFirst) : undefined,
      'w:hanging': a.indentFirst !== undefined && a.indentFirst < 0 ? pxToTwip(-a.indentFirst) : undefined,
    }));
  }
  if (a.direction === 'rtl') out.push(x('w:bidi'));
  const jc = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', justify: 'both', 'justify-all': 'distribute', 'justify-center': 'both', 'justify-end': 'both' }[a.align || ''];
  if (jc) out.push(x('w:jc', { 'w:val': jc }));
  if (outline !== undefined) out.push(x('w:outlineLvl', { 'w:val': outline }));
  out.push(...extra);
  if (sectPr) out.push(sectPr);
  void inStyle;
  const body = out.filter(Boolean).join('');
  return body ? `<w:pPr>${body}</w:pPr>` : '';
}

const hex = (c?: string) => (c || '#000000').replace(/^#/, '').slice(0, 6).toUpperCase().padEnd(6, '0');

function rPrXml(a: CharAttrs, styleId: string | null | undefined): string {
  const o: XChild[] = [];
  if (styleId) o.push(x('w:rStyle', { 'w:val': cStyleId(styleId) }));
  if (a.fontFamily) o.push(x('w:rFonts', { 'w:ascii': a.fontFamily, 'w:hAnsi': a.fontFamily, 'w:cs': a.fontFamily, 'w:eastAsia': a.fontFamily }));
  if (a.fontWeight !== undefined) o.push(a.fontWeight >= 600 ? x('w:b') : x('w:b', { 'w:val': 0 }));
  if (a.fontStyle !== undefined) o.push(a.fontStyle === 'italic' ? x('w:i') : x('w:i', { 'w:val': 0 }));
  if (a.caps === 'all-caps') o.push(x('w:caps'));
  if (a.caps === 'small-caps' || a.caps === 'all-small-caps') o.push(x('w:smallCaps'));
  if (a.strike !== undefined) o.push(a.strike ? (typeof a.strike === 'object' && a.strike.style === 'double' ? x('w:dstrike') : x('w:strike')) : x('w:strike', { 'w:val': 0 }));
  if (a.color) o.push(x('w:color', { 'w:val': hex(a.color) }));
  if (a.tracking && a.fontSize) o.push(x('w:spacing', { 'w:val': pxToTwip((a.tracking / 1000) * a.fontSize) }));
  if (a.baselineShift) o.push(x('w:position', { 'w:val': pxToHalfPt(a.baselineShift) * Math.sign(a.baselineShift) }));
  if (a.fontSize) o.push(x('w:sz', { 'w:val': pxToHalfPt(a.fontSize) }), x('w:szCs', { 'w:val': pxToHalfPt(a.fontSize) }));
  if (a.highlight) {
    const name = nearestHighlight(a.highlight);
    const exact = { yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF' } as Record<string, string>;
    if (exact[name] === hex(a.highlight)) o.push(x('w:highlight', { 'w:val': name }));
    else o.push(x('w:shd', { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': hex(a.highlight) }));
  }
  if (a.underline !== undefined) {
    const u = a.underline;
    const style = typeof u === 'object' ? u.style : undefined;
    o.push(x('w:u', { 'w:val': !u ? 'none' : style === 'double' ? 'double' : style === 'dotted' ? 'dotted' : style === 'dashed' ? 'dash' : style === 'wavy' ? 'wave' : 'single', 'w:color': typeof u === 'object' && u.color ? hex(u.color) : undefined }));
  }
  if (a.position === 'super' || a.position === 'superior' || a.position === 'ordinal') o.push(x('w:vertAlign', { 'w:val': 'superscript' }));
  if (a.position === 'sub' || a.position === 'inferior') o.push(x('w:vertAlign', { 'w:val': 'subscript' }));
  if (a.language) o.push(x('w:lang', { 'w:val': a.language }));
  const body = o.filter(Boolean).join('');
  return body ? `<w:rPr>${body}</w:rPr>` : '';
}

// ── Body ──────────────────────────────────────────────────────────────────────────────────────

function sectPrXml(w: W, s: DocSection, hfRid: Map<string, string>): string {
  const st = s.setup;
  const m = st.margins;
  const refs: string[] = [];
  for (const [k, id] of Object.entries(s.headers || {})) if (id && hfRid.get(id)) refs.push(x('w:headerReference', { 'w:type': k, 'r:id': hfRid.get(id) }));
  for (const [k, id] of Object.entries(s.footers || {})) if (id && hfRid.get(id)) refs.push(x('w:footerReference', { 'w:type': k, 'r:id': hfRid.get(id) }));
  const fmt = st.pageNumbers?.format ? WFMT[st.pageNumbers.format] : undefined;
  return x('w:sectPr', null, refs,
    s.break !== 'nextPage' && x('w:type', { 'w:val': s.break }),
    x('w:pgSz', { 'w:w': pxToTwip(st.width), 'w:h': pxToTwip(st.height), 'w:orient': st.orientation === 'landscape' ? 'landscape' : undefined }),
    x('w:pgMar', { 'w:top': pxToTwip(m.top), 'w:right': pxToTwip(m.right), 'w:bottom': pxToTwip(m.bottom), 'w:left': pxToTwip(m.left), 'w:header': pxToTwip(m.header), 'w:footer': pxToTwip(m.footer), 'w:gutter': pxToTwip(m.gutter || 0) }),
    (st.pageNumbers?.start !== undefined || fmt) && x('w:pgNumType', { 'w:start': st.pageNumbers?.start, 'w:fmt': fmt }),
    x('w:cols', { 'w:num': st.columns?.count > 1 ? st.columns.count : undefined, 'w:space': pxToTwip(st.columns?.gap ?? 48), 'w:sep': st.columns?.separator ? 1 : undefined }),
    st.vAlign && st.vAlign !== 'top' && x('w:vAlign', { 'w:val': st.vAlign }),
    st.titlePage && x('w:titlePg'));
}

function bodyXml(w: W, hfRid: Map<string, string>): string {
  const doc = w.doc;
  const sections = doc.sections.length ? doc.sections : [];
  // Section k ends on the paragraph before section k+1 starts.
  const endsAt = new Map<string, DocSection>();
  const ps = doc.story.paragraphs;
  for (let i = 1; i < sections.length; i++) {
    const idx = ps.findIndex(p => p.id === sections[i].startParagraphId);
    if (idx > 0) endsAt.set(ps[idx - 1].id, sections[i - 1]);
  }
  const parts: string[] = [];
  for (const [i, p] of ps.entries()) {
    const sec = endsAt.get(p.id);
    if (p.table) {
      parts.push(tableXml(w, p.table));
      // A section can't end on a table in Word: close it on an empty paragraph.
      if (sec) parts.push(x('w:p', null, pPrXml(w, {}, undefined, false, [], undefined, sectPrXml(w, sec, hfRid))));
      continue;
    }
    parts.push(paragraphXml(w, p, sec ? sectPrXml(w, sec, hfRid) : undefined, i === ps.length - 1));
  }
  if (ps.length && ps[ps.length - 1].table) parts.push(`<w:p>${closeAll(w)}</w:p>`);
  const last = sections[sections.length - 1];
  parts.push(last ? sectPrXml(w, last, hfRid) : '');
  return parts.join('');
}

function storyXml(w: W, s: TextStory): string {
  const out: string[] = [];
  const saved = w.open;
  w.open = { comments: new Set(), bookmarks: new Set() };
  s.paragraphs.forEach((p, i) => out.push(p.table ? tableXml(w, p.table) : paragraphXml(w, p, undefined, i === s.paragraphs.length - 1)));
  // Cells, notes, headers must end with a paragraph.
  if (!s.paragraphs.length || s.paragraphs[s.paragraphs.length - 1].table) out.push(`<w:p>${closeAll(w)}</w:p>`);
  w.open = saved;
  return out.join('');
}

/** End every comment range / bookmark still open (at the end of a story). */
function closeAll(w: W): string {
  let out = '';
  for (const id of w.open.comments) out += commentEnd(w, id);
  for (const id of w.open.bookmarks) out += `<w:bookmarkEnd w:id="${w.bookmarkIds.get(id)}"/>`;
  w.open.comments.clear(); w.open.bookmarks.clear();
  return out;
}

function paragraphXml(w: W, p: Paragraph, sectPr?: string, last = false): string {
  const a = { ...(p.attrs || {}) };
  const level = /^h([1-6])$/.exec(p.styleId || '');
  const markRev: string[] = [];
  if (p.rev?.ins) markRev.push(x('w:rPr', null, x('w:ins', { 'w:id': w.revId++, 'w:author': p.rev.ins.author, 'w:date': iso(p.rev.ins.date) })));
  else if (p.rev?.del) markRev.push(x('w:rPr', null, x('w:del', { 'w:id': w.revId++, 'w:author': p.rev.del.author, 'w:date': iso(p.rev.del.date) })));
  const pPr = pPrXml(w, a, undefined, false, markRev, p.styleId && p.styleId !== w.doc.styles.defaultParagraph ? p.styleId : undefined, sectPr);
  void level;
  const runs = runsXml(w, p.runs);
  const floats = (w.floatsByPara.get(p.id) || []).map(id => floatXml(w, id)).join('');
  // Column break at the start of the paragraph.
  const colBreak = a.startOn === 'next-column' ? '<w:r><w:br w:type="column"/></w:r>' : '';
  return `<w:p>${pPr}${colBreak}${floats}${runs}${last ? closeAll(w) : ''}</w:p>`;
}
const iso = (d: number) => new Date(d || Date.now()).toISOString().replace(/\.\d+Z$/, 'Z');

function runsXml(w: W, runs: Run[]): string {
  let out = '';
  let linkOpen: string | null = null;
  const closeLink = () => { if (linkOpen !== null) { out += '</w:hyperlink>'; linkOpen = null; } };
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    const a = r.attrs || {};
    // Comments and bookmarks: open/close by set difference with the previous run.
    const cm = new Set(a.comments || []), bm = new Set(a.bookmarks || []);
    for (const id of [...w.open.comments]) if (!cm.has(id)) { closeLink(); out += commentEnd(w, id); w.open.comments.delete(id); }
    for (const id of [...w.open.bookmarks]) if (!bm.has(id)) { closeLink(); out += `<w:bookmarkEnd w:id="${w.bookmarkIds.get(id)}"/>`; w.open.bookmarks.delete(id); }
    for (const id of cm) if (!w.open.comments.has(id) && w.commentIds.has(id)) { closeLink(); out += `<w:commentRangeStart w:id="${w.commentIds.get(id)}"/>`; w.open.comments.add(id); }
    for (const id of bm) if (!w.open.bookmarks.has(id)) { closeLink(); if (!w.bookmarkIds.has(id)) w.bookmarkIds.set(id, w.bookmarkIds.size + 1); out += `<w:bookmarkStart w:id="${w.bookmarkIds.get(id)}" w:name="${t(id.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40))}"/>`; w.open.bookmarks.add(id); }
    // Hyperlinks wrap runs.
    const href = a.href || null;
    if (href !== linkOpen) {
      closeLink();
      if (href) {
        if (href.startsWith('#')) out += `<w:hyperlink w:anchor="${t(href.slice(1).replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40))}" w:history="1">`;
        else { const list = w.partRels ?? w.rels; const rid = `rIdLink${list.length + 1}`; list.push({ id: rid, type: `${REL}/hyperlink`, target: href, external: true }); out += `<w:hyperlink r:id="${rid}" w:history="1">`; }
        linkOpen = href;
      }
    }
    let run = runXml(w, r);
    if (a.ins) run = `<w:ins w:id="${w.revId++}" w:author="${t(a.ins.author)}" w:date="${iso(a.ins.date)}">${run}</w:ins>`;
    else if (a.del) run = `<w:del w:id="${w.revId++}" w:author="${t(a.del.author)}" w:date="${iso(a.del.date)}">${run.replace(/<w:t\b/g, '<w:delText').replace(/<\/w:t>/g, '</w:delText>')}</w:del>`;
    out += run;
  }
  closeLink();
  // Close anything still open at the paragraph end only if the next paragraph won't continue it:
  // ranges in the model are per run, so a range across paragraphs continues; leave them open.
  return out;
}

function commentEnd(w: W, id: string): string {
  const n = w.commentIds.get(id);
  return `<w:commentRangeEnd w:id="${n}"/><w:r><w:commentReference w:id="${n}"/></w:r>`;
}

function runXml(w: W, r: Run): string {
  const a: CharAttrs = { ...(r.attrs || {}) };
  const kind = objectKind(r);
  const clean: CharAttrs = { ...a };
  delete clean.href; delete clean.comments; delete clean.bookmarks; delete clean.ins; delete clean.del; delete clean.fmt; delete clean.object; delete clean.field;
  const rPr = rPrXml(clean, r.styleId);
  if (kind === 'image') return `<w:r>${rPr}${inlineImageXml(w, a.object!.id, a.object!.width, a.object!.ascent + a.object!.descent)}</w:r>`;
  if (kind === 'field') {
    const f = a.field!;
    if (f.kind === 'noteRef') {
      const id = w.noteIds.get(f.id);
      if (id === undefined) return '';
      const tag = f.note === 'footnote' ? 'w:footnoteReference' : 'w:endnoteReference';
      return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><${tag} w:id="${id}"/></w:r>`;
    }
    if (f.kind === 'noteNumber') return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:${f.note}Ref/></w:r>`;
    const instr = f.kind === 'page' ? 'PAGE' : f.kind === 'pages' ? 'NUMPAGES' : f.kind === 'sectionPages' ? 'SECTIONPAGES'
      : f.kind === 'pageRef' ? `PAGEREF ${f.target.replace(/[^A-Za-z0-9_]/g, '_')} \\h` : f.kind === 'date' ? `DATE${f.format ? ` \\@ "${f.format}"` : ''}` : '';
    if (!instr) return f.result ? `<w:r>${rPr}<w:t xml:space="preserve">${t(f.result)}</w:t></w:r>` : '';
    return `<w:r>${rPr}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr}<w:instrText xml:space="preserve"> ${t(instr)} </w:instrText></w:r><w:r>${rPr}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr}<w:t>${t(f.result || (f.kind === 'page' ? '1' : ''))}</w:t></w:r><w:r>${rPr}<w:fldChar w:fldCharType="end"/></w:r>`;
  }
  // Plain text: split on tabs, line breaks, special hyphens.
  let inner = '';
  let buf = '';
  const flush = () => { if (buf) { inner += `<w:t xml:space="preserve">${t(buf)}</w:t>`; buf = ''; } };
  for (const ch of r.text) {
    if (ch === '\t') { flush(); inner += '<w:tab/>'; }
    else if (ch === LSEP || ch === '\n') { flush(); inner += '<w:br/>'; }
    else if (ch === '\u00ad') { flush(); inner += '<w:softHyphen/>'; }
    else if (ch === '\u2011') { flush(); inner += '<w:noBreakHyphen/>'; }
    else if (ch === OBJ) continue;
    else buf += ch;
  }
  flush();
  return inner ? `<w:r>${rPr}${inner}</w:r>` : '';
}

const TRANSPARENT_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));

function picXml(w: W, rid: string, m: WriterMedia, cx: number, cy: number, id: number, svgRid?: string): string {
  const blip = svgRid
    ? `<a:blip r:embed="${rid}"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRid}"/></a:ext></a:extLst></a:blip>`
    : `<a:blip r:embed="${rid}"/>`;
  return `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${t(m.alt || `Picture ${id}`)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
}

function inlineImageXml(w: W, mediaId: string, width: number, height: number): string {
  const ref = imageRid(w, mediaId);
  if (!ref) return '';
  const id = w.drawingId++;
  const cx = pxToEmu(width || ref.m.width), cy = pxToEmu(height || ref.m.height);
  return `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"${ref.m.alt ? ` descr="${t(ref.m.alt)}"` : ''}/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>${picXml(w, ref.rid, ref.m, cx, cy, id, ref.svgRid)}</wp:inline></w:drawing>`;
}

function floatXml(w: W, floatId: string): string {
  const f = w.doc.floats[floatId];
  const ref = f ? imageRid(w, f.mediaId) : undefined;
  if (!f || !ref) return '';
  const id = w.drawingId++;
  const cx = pxToEmu(f.width), cy = pxToEmu(f.height);
  const rel = f.relativeTo === 'page' ? 'page' : 'margin';
  const d = pxToEmu(f.distance ?? 9);
  const wrap = f.wrap === 'topBottom' ? '<wp:wrapTopAndBottom/>' : f.wrap === 'behind' || f.wrap === 'front' ? '<wp:wrapNone/>' : f.wrap === 'tight' ? '<wp:wrapTight wrapText="bothSides"><wp:wrapPolygon edited="0"><wp:start x="0" y="0"/><wp:lineTo x="0" y="21600"/><wp:lineTo x="21600" y="21600"/><wp:lineTo x="21600" y="0"/><wp:lineTo x="0" y="0"/></wp:wrapPolygon></wp:wrapTight>' : '<wp:wrapSquare wrapText="bothSides"/>';
  return `<w:r><w:drawing><wp:anchor distT="${d}" distB="${d}" distL="${d}" distR="${d}" simplePos="0" relativeHeight="${251658240 + id}" behindDoc="${f.wrap === 'behind' ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="${rel}"><wp:posOffset>${pxToEmu(f.x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${rel === 'page' ? 'page' : 'paragraph'}"><wp:posOffset>${pxToEmu(f.y)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${wrap}<wp:docPr id="${id}" name="Picture ${id}"/><wp:cNvGraphicFramePr/>${picXml(w, ref.rid, ref.m, cx, cy, id, ref.svgRid)}</wp:anchor></w:drawing></w:r>`;
}

// ── Tables ────────────────────────────────────────────────────────────────────────────────────

function bordersXml(tag: string, b: TableBorders | undefined): string {
  if (!b) return '';
  const one = (n: string, s?: BorderSpec) => s ? x(n, { 'w:val': s.style === 'none' ? 'nil' : s.style === 'dashed' ? 'dashed' : s.style === 'dotted' ? 'dotted' : s.style === 'double' ? 'double' : 'single', 'w:sz': Math.max(2, Math.round(s.width * 6)), 'w:space': 0, 'w:color': hex(s.color) }) : '';
  const body = one('w:top', b.top) + one('w:left', b.left) + one('w:bottom', b.bottom) + one('w:right', b.right) + one('w:insideH', b.insideH) + one('w:insideV', b.insideV);
  return body ? `<${tag}>${body}</${tag}>` : '';
}

function tableXml(w: W, tb: TableBlock): string {
  const total = tb.columns.reduce((s, c) => s + c, 0);
  const tblPr = x('w:tblPr', null,
    x('w:tblW', { 'w:w': pxToTwip(total), 'w:type': 'dxa' }),
    tb.align && tb.align !== 'left' && x('w:jc', { 'w:val': tb.align }),
    tb.indent && x('w:tblInd', { 'w:w': pxToTwip(tb.indent), 'w:type': 'dxa' }),
    bordersXml('w:tblBorders', tb.borders),
    x('w:tblLayout', { 'w:type': 'fixed' }),
    tb.cellPadding !== undefined && x('w:tblCellMar', null, x('w:left', { 'w:w': pxToTwip(tb.cellPadding), 'w:type': 'dxa' }), x('w:right', { 'w:w': pxToTwip(tb.cellPadding), 'w:type': 'dxa' })),
    x('w:tblLook', { 'w:val': '04A0', 'w:firstRow': 1, 'w:lastRow': 0, 'w:firstColumn': 1, 'w:lastColumn': 0, 'w:noHBand': 0, 'w:noVBand': 1 }));
  const grid = x('w:tblGrid', null, tb.columns.map(c => x('w:gridCol', { 'w:w': pxToTwip(c) })));
  // Grid positions for each cell so vertical merges can be written.
  const rows = tb.rows.map(row => {
    let col = 0;
    const cells = row.cells.map(c => {
      const span = c.colSpan || 1;
      const width = tb.columns.slice(col, col + span).reduce((s, v) => s + v, 0);
      col += span;
      const vm = c.vMerged ? x('w:vMerge') : (c.rowSpan || 1) > 1 ? x('w:vMerge', { 'w:val': 'restart' }) : '';
      const tcPr = x('w:tcPr', null,
        x('w:tcW', { 'w:w': pxToTwip(width), 'w:type': 'dxa' }),
        span > 1 && x('w:gridSpan', { 'w:val': span }),
        vm,
        bordersXml('w:tcBorders', c.borders),
        c.shading && x('w:shd', { 'w:val': 'clear', 'w:color': 'auto', 'w:fill': hex(c.shading) }),
        c.vAlign && c.vAlign !== 'top' && x('w:vAlign', { 'w:val': c.vAlign }));
      return `<w:tc>${tcPr}${c.vMerged ? '<w:p/>' : storyXml(w, c.story)}</w:tc>`;
    });
    const trPr = x('w:trPr', null,
      row.cantSplit && x('w:cantSplit'),
      row.height && x('w:trHeight', { 'w:val': pxToTwip(row.height), 'w:hRule': row.heightRule && row.heightRule !== 'auto' ? row.heightRule : 'atLeast' }),
      row.header && x('w:tblHeader'));
    return `<w:tr>${trPr}${cells.join('')}</w:tr>`;
  });
  return `<w:tbl>${tblPr}${grid}${rows.join('')}</w:tbl>`;
}

// ── Notes & comments ──────────────────────────────────────────────────────────────────────────

function notesXml(w: W, notes: WriterDocument['notes'][string][], kind: 'footnote' | 'endnote'): string {
  const tag = `w:${kind}`;
  const sep = x(tag, { 'w:type': 'separator', 'w:id': -1 }, x('w:p', null, x('w:pPr', null, x('w:spacing', { 'w:after': 0, 'w:line': 240, 'w:lineRule': 'auto' })), x('w:r', null, x('w:separator'))));
  const cont = x(tag, { 'w:type': 'continuationSeparator', 'w:id': 0 }, x('w:p', null, x('w:pPr', null, x('w:spacing', { 'w:after': 0, 'w:line': 240, 'w:lineRule': 'auto' })), x('w:r', null, x('w:continuationSeparator'))));
  const body = notes.map(n => {
    const st = { ...n.story, paragraphs: n.story.paragraphs.map(p => ({ ...p, styleId: p.styleId === kind ? kind : p.styleId })) };
    return x(tag, { 'w:id': w.noteIds.get(n.id) }, storyXml(w, st));
  });
  return XML_HEAD + x(`w:${kind}s`, nsAttrs(), sep, cont, body);
}

function commentsXml(w: W): string {
  return XML_HEAD + x('w:comments', nsAttrs(), Object.values(w.doc.comments).map(c => {
    const lines = [c.text, ...c.replies.map(r => `${r.author}: ${r.text}`)];
    return x('w:comment', { 'w:id': w.commentIds.get(c.id), 'w:author': c.author || 'Plajah', 'w:date': iso(c.date), 'w:initials': (c.author || 'P').slice(0, 2).toUpperCase() },
      lines.map(l => x('w:p', null, x('w:r', null, x('w:t', { 'xml:space': 'preserve' }, t(l))))));
  }));
}

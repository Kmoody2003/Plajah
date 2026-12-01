// formats/docxRead — Word (.docx / .docm / .dotx) → WriterDocument.
//
// Reads the parts a word processor needs to look like Word: styles (with docDefaults and theme
// fonts), direct paragraph and run formatting, multilevel numbering, tables (grid, spans,
// vertical merges, borders, shading, header rows), inline and floating pictures, hyperlinks,
// bookmarks, page/column/section breaks with per-section page setup, headers and footers,
// footnotes and endnotes, comments, tracked insertions/deletions, simple fields (PAGE,
// NUMPAGES, DATE) and document properties. Anything else keeps its text, so nothing a reader
// can see is lost; what was approximated is listed in `warnings`.

import {
  type CharAttrs, type CharacterStyle, type ParaAttrs, type Paragraph, type ParagraphStyle, type Run, type StyleSheet,
  type TabStopAttrs, type TableBlock, type TableBorders, type TableCell, type TableRow, type TextStory, type BorderSpec, newId,
} from '../model';
import type { DocSection, ListDefinition, ListLevel, NumberFormat, PageSetup, WriterComment, WriterDocument, WriterFloat, WriterMedia, WriterNote } from '../document/types';
import { PAGE_SIZES } from '../document/types';
import { documentParts, writerStyleSheet, newSection } from '../document/defaults';
import { type XmlElement, escapeXml, find, isEl, kid, kids, local, parseXml, textOf } from './xml';
import { type ZipPackage, readZip } from './zip';
import { type ThemeColors, chartToSvg, readThemeColors, shapesToSvg, smartArtShapes, smartArtText } from './officeChart';
import {
  type ImportResult, LSEP, OBJ, WORD_HIGHLIGHT, clean, emuToPx, fieldRun, halfPtToPx, imageRun, isEmptyObj, mimeForExt, newMedia,
  noteNumberRun, noteRefRun, normHex, para, round2, story, twipToPx,
} from './common';

// ── Small readers ─────────────────────────────────────────────────────────────────────────────
const val = (el: XmlElement | undefined, a = 'w:val') => el?.attrs[a];
const num = (s: string | undefined) => { if (s == null) return undefined; const n = parseFloat(s); return Number.isFinite(n) ? n : undefined; };
/** Word toggle property: present = on unless val is 0/false/off. */
const onOff = (el: XmlElement | undefined): boolean | undefined => {
  if (!el) return undefined;
  const v = el.attrs['w:val'];
  return !(v === '0' || v === 'false' || v === 'off' || v === 'none');
};

/** Built-in Word style ids/names → the model's style ids. */
const BUILTIN: Record<string, string> = {
  normal: 'body', title: 'title', subtitle: 'subtitle', quote: 'quote', intensequote: 'intense-quote', caption: 'caption',
  listparagraph: 'list-paragraph', nospacing: 'no-spacing', header: 'header', footer: 'footer', footnotetext: 'footnote',
  endnotetext: 'endnote', tocheading: 'toc-heading', toc1: 'toc1', toc2: 'toc2', toc3: 'toc3', listbullet: 'list', listnumber: 'list-number',
  heading1: 'h1', heading2: 'h2', heading3: 'h3', heading4: 'h4', heading5: 'h5', heading6: 'h6',
  // character styles
  strong: 'strong', emphasis: 'emphasis', hyperlink: 'link', footnotereference: 'note-ref', endnotereference: 'note-ref',
  subtleemphasis: 'subtle-emphasis', intenseemphasis: 'intense-emphasis',
};
const keyOf = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');

interface Ctx {
  zip: ZipPackage;
  partDir: string;
  rels: Record<string, { target: string; type: string; external: boolean }>;
  styleMap: Record<string, string>;        // docx paragraph/char style id → model id
  paraStyleNum: Record<string, { numId: string; ilvl: number }>;
  tableStyleBorders: Record<string, TableBorders>;
  themeFonts: { major?: string; minor?: string };
  themeColors?: ThemeColors;
  nums: Record<string, { listId: string; levels: ListLevel[] }>;
  media: Record<string, WriterMedia>;
  floats: Record<string, WriterFloat>;
  mediaByTarget: Record<string, WriterMedia>;
  warnings: Set<string>;
  sections: DocSection[];
  pendingSectionStart: boolean;
  /** Open comment ranges / bookmarks while walking runs. */
  openComments: Set<string>;
  openBookmarks: Map<string, string>;
  /** Complex field state (fldChar begin/separate/end). */
  field: { depth: number; instr: string; showResult: boolean; href?: string; emitted?: boolean } | null;
  rev: { ins?: CharAttrs['ins']; del?: CharAttrs['del'] };
  revIds: number;
}

// ── Entry ─────────────────────────────────────────────────────────────────────────────────────

export function importDocx(bytes: Uint8Array): ImportResult {
  const zip = readZip(bytes);
  const mainPath = findMainPart(zip);
  const xml = zip.text(mainPath);
  if (!xml) throw new Error('This Word file has no document body. It may be damaged; try re-saving it from Word or Google Docs.');
  const partDir = mainPath.includes('/') ? mainPath.slice(0, mainPath.lastIndexOf('/') + 1) : '';
  const ctx: Ctx = {
    zip, partDir, rels: readRels(zip, mainPath), styleMap: {}, paraStyleNum: {}, tableStyleBorders: {}, themeFonts: readThemeFonts(zip, partDir),
    nums: {}, media: {}, floats: {}, mediaByTarget: {}, warnings: new Set(), sections: [], pendingSectionStart: false,
    openComments: new Set(), openBookmarks: new Map(), field: null, rev: {}, revIds: 0,
  };

  const styles = readStyles(ctx);
  const lists = readNumbering(ctx);
  const root = parseXml(xml);
  const body = find(root, 'w:body')[0];
  if (!body) throw new Error('This Word file has no document body.');

  const paragraphs = readBlocks(ctx, body, true);
  // The body's own sectPr is the LAST section.
  const finalSect = kid(body, 'w:sectPr');
  const last = readSection(ctx, finalSect);
  const sections = finaliseSections(ctx, paragraphs, last);

  const notes = { ...readNotes(ctx, 'footnote'), ...readNotes(ctx, 'endnote') };
  const comments = readComments(ctx);
  const settingsXml = zip.text(`${partDir}settings.xml`);
  const oddEven = settingsXml ? /<w:evenAndOddHeaders\b(?![^>]*w:val="(?:0|false)")/.test(settingsXml) : false;
  const headerFooters: Record<string, TextStory> = {};
  for (const s of sections) {
    for (const kind of ['headers', 'footers'] as const) {
      const refs = (s as any)[`_${kind}`] as Record<string, string> | undefined;
      if (!refs) continue;
      const out: Partial<Record<'default' | 'first' | 'even', string>> = {};
      for (const [type, rid] of Object.entries(refs)) {
        const st = readHeaderFooter(ctx, rid);
        if (!st) continue;
        headerFooters[st.id] = st;
        out[type as 'default'] = st.id;
      }
      if (!isEmptyObj(out)) s[kind] = out;
      delete (s as any)[`_${kind}`];
    }
  }

  const doc: WriterDocument = {
    ...documentParts({
      styles,
      sections,
      headerFooters,
      notes,
      comments,
      media: ctx.media,
      floats: ctx.floats,
      lists: { ...documentParts().lists, ...lists },
      settings: { markup: 'all', spellcheck: true, language: 'en-US', ...(oddEven ? { oddEvenHeaders: true } : {}) },
      properties: readCore(zip),
    }),
    story: story(paragraphs),
  };
  return { format: 'docx', doc, warnings: [...ctx.warnings] };
}

function findMainPart(zip: ZipPackage): string {
  const rels = zip.text('_rels/.rels');
  if (rels) {
    for (const r of kids(parseXml(rels), 'Relationship')) {
      if (/officeDocument$/.test(r.attrs.Type || '') && r.attrs.Target) return r.attrs.Target.replace(/^\//, '');
    }
  }
  return zip.has('word/document.xml') ? 'word/document.xml' : (zip.names.find(n => /document\.xml$/i.test(n)) || 'word/document.xml');
}

function readRels(zip: ZipPackage, partPath: string): Ctx['rels'] {
  const dir = partPath.includes('/') ? partPath.slice(0, partPath.lastIndexOf('/') + 1) : '';
  const file = partPath.slice(dir.length);
  const xml = zip.text(`${dir}_rels/${file}.rels`);
  const out: Ctx['rels'] = {};
  if (!xml) return out;
  for (const r of kids(parseXml(xml), 'Relationship')) {
    const external = r.attrs.TargetMode === 'External';
    let target = r.attrs.Target || '';
    if (!external) target = resolvePath(dir, target);
    out[r.attrs.Id] = { target, type: r.attrs.Type || '', external };
  }
  return out;
}
function resolvePath(dir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = (dir + target).split('/');
  const out: string[] = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); }
  return out.join('/');
}

function readThemeFonts(zip: ZipPackage, dir: string): Ctx['themeFonts'] {
  const name = zip.names.find(n => n.toLowerCase().startsWith(`${dir}theme/`.toLowerCase()) && n.endsWith('.xml'));
  const xml = name ? zip.text(name) : null;
  if (!xml) return {};
  const t = parseXml(xml);
  const major = find(t, 'a:majorFont')[0], minor = find(t, 'a:minorFont')[0];
  return { major: kid(major, 'a:latin')?.attrs.typeface || undefined, minor: kid(minor, 'a:latin')?.attrs.typeface || undefined };
}

function readCore(zip: ZipPackage): WriterDocument['properties'] {
  const xml = zip.text('docProps/core.xml');
  if (!xml) return undefined;
  const c = parseXml(xml);
  const get = (n: string) => textOf(find(c, n)[0]).trim() || undefined;
  const p = clean({ title: get('dc:title'), subject: get('dc:subject'), creator: get('dc:creator'), description: get('dc:description'), keywords: get('cp:keywords') });
  return isEmptyObj(p) ? undefined : p;
}

// ── Styles ────────────────────────────────────────────────────────────────────────────────────

function readStyles(ctx: Ctx): StyleSheet {
  const sheet = writerStyleSheet();
  const xml = ctx.zip.text(`${ctx.partDir}styles.xml`);
  if (!xml) return sheet;
  const root = parseXml(xml);
  const defaults = kid(root, 'w:docDefaults');
  const defChar = readRunProps(ctx, kid(kid(defaults, 'w:rPrDefault'), 'w:rPr'));
  const defPara = readParaProps(ctx, kid(kid(defaults, 'w:pPrDefault'), 'w:pPr')).attrs;
  // Word's implicit defaults when docDefaults say nothing: 10pt, single, 0 after, Times New Roman.
  const baseChar: CharAttrs = { fontFamily: ctx.themeFonts.minor || 'Times New Roman', fontSize: halfPtToPx(20), color: '#000000', ...defChar };
  const basePara: ParaAttrs = { spaceBefore: 0, spaceAfter: 0, leading: { kind: 'multiple', value: 1 }, widows: 2, orphans: 2, hyphenation: { enabled: false }, ...defPara };

  const all = kids(root, 'w:style');
  // First pass: ids.
  const used = new Set(Object.keys(sheet.paragraph).concat(Object.keys(sheet.character)));
  for (const s of all) {
    const type = s.attrs['w:type'];
    if (type !== 'paragraph' && type !== 'character') continue;
    const sid = s.attrs['w:styleId'];
    if (!sid) continue;
    const name = val(kid(s, 'w:name')) || sid;
    const builtin = BUILTIN[keyOf(sid)] ?? BUILTIN[keyOf(name)];
    const hm = keyOf(name).match(/^heading(\d)$/);
    let id = builtin ?? (hm ? `h${Math.min(6, +hm[1])}` : undefined);
    if (!id || (type === 'character' && !(id in sheet.character) && id !== 'note-ref' && id !== 'link')) id = `w-${sid}`;
    if (type === 'paragraph' && id in sheet.character && !(id in sheet.paragraph)) id = `w-${sid}`;
    ctx.styleMap[`${type}:${sid}`] = id;
    used.add(id);
  }
  // Second pass: content.
  for (const s of all) {
    const type = s.attrs['w:type'];
    const sid = s.attrs['w:styleId'];
    if (type === 'table' && sid) {
      const b = readBorders(kid(kid(s, 'w:tblPr'), 'w:tblBorders'));
      if (b) ctx.tableStyleBorders[sid] = b;
      continue;
    }
    if ((type !== 'paragraph' && type !== 'character') || !sid) continue;
    const id = ctx.styleMap[`${type}:${sid}`];
    const name = val(kid(s, 'w:name')) || sid;
    const basedOnRaw = val(kid(s, 'w:basedOn'));
    const basedOn = basedOnRaw ? ctx.styleMap[`${type}:${basedOnRaw}`] : undefined;
    const char = readRunProps(ctx, kid(s, 'w:rPr'));
    if (type === 'character') {
      sheet.character[id] = { id, name: prettyName(name), basedOn, char } as CharacterStyle;
      continue;
    }
    const pp = readParaProps(ctx, kid(s, 'w:pPr'));
    if (pp.num) ctx.paraStyleNum[sid] = pp.num;
    const nextRaw = val(kid(s, 'w:next'));
    const isDefault = s.attrs['w:default'] === '1' || id === 'body';
    const style: ParagraphStyle = {
      id, name: prettyName(name),
      basedOn: isDefault ? undefined : (basedOn ?? 'body'),
      next: nextRaw ? ctx.styleMap[`paragraph:${nextRaw}`] : undefined,
      para: isDefault ? { ...basePara, ...pp.attrs } : pp.attrs,
      char: isDefault ? { ...baseChar, ...char } : char,
    };
    if (isDefault && id !== 'body') {
      // A non-"Normal" default style: alias body to it.
      sheet.paragraph.body = { ...style, id: 'body' };
      ctx.styleMap[`paragraph:${sid}`] = 'body';
      continue;
    }
    sheet.paragraph[id] = clean(style);
  }
  // If the file had no Normal style the body still needs Word's base formatting.
  if (!Object.keys(ctx.styleMap).some(k => ctx.styleMap[k] === 'body')) {
    sheet.paragraph.body = { ...sheet.paragraph.body, para: basePara, char: baseChar };
  }
  // Built-in model styles Word didn't define should inherit Word's body look, not Tela's fonts.
  for (const st of Object.values(sheet.paragraph)) {
    if (st.id === 'body' || Object.values(ctx.styleMap).includes(st.id)) continue;
    if (st.char?.fontFamily && st.char.fontFamily !== 'JetBrains Mono' && st.char.fontFamily !== 'Courier Prime') st.char = { ...st.char, fontFamily: undefined };
  }
  return sheet;
}
const prettyName = (n: string) => n.replace(/^heading (\d)$/i, 'Heading $1').replace(/^toc (\d)$/i, 'TOC $1').replace(/^\w/, c => c.toUpperCase());

// ── Numbering ─────────────────────────────────────────────────────────────────────────────────

const NUMFMT: Record<string, NumberFormat | 'bullet' | 'none'> = {
  decimal: 'decimal', decimalZero: 'decimal', lowerLetter: 'lower-alpha', upperLetter: 'upper-alpha', lowerRoman: 'lower-roman',
  upperRoman: 'upper-roman', bullet: 'bullet', none: 'none', ordinal: 'decimal', cardinalText: 'decimal', ordinalText: 'decimal',
};

function readNumbering(ctx: Ctx): Record<string, ListDefinition> {
  const xml = ctx.zip.text(`${ctx.partDir}numbering.xml`);
  const out: Record<string, ListDefinition> = {};
  if (!xml) return out;
  const root = parseXml(xml);
  const abstract: Record<string, ListLevel[]> = {};
  for (const a of kids(root, 'w:abstractNum')) {
    const levels: ListLevel[] = [];
    for (const l of kids(a, 'w:lvl')) {
      const i = +(l.attrs['w:ilvl'] || 0);
      levels[i] = readLevel(ctx, l, i);
    }
    abstract[a.attrs['w:abstractNumId']] = fillLevels(levels);
  }
  for (const n of kids(root, 'w:num')) {
    const numId = n.attrs['w:numId'];
    const base = abstract[val(kid(n, 'w:abstractNumId')) || ''] || fillLevels([]);
    const levels = base.map(l => ({ ...l }));
    for (const o of kids(n, 'w:lvlOverride')) {
      const i = +(o.attrs['w:ilvl'] || 0);
      const start = num(val(kid(o, 'w:startOverride')));
      const lvl = kid(o, 'w:lvl');
      if (lvl) levels[i] = readLevel(ctx, lvl, i);
      if (start !== undefined && levels[i]) levels[i].start = start;
    }
    const listId = `docx-${numId}`;
    out[listId] = { id: listId, name: `Word list ${numId}`, levels };
    ctx.nums[numId] = { listId, levels };
  }
  return out;
}
function readLevel(ctx: Ctx, l: XmlElement, i: number): ListLevel {
  const fmt = NUMFMT[val(kid(l, 'w:numFmt')) || 'decimal'] ?? 'decimal';
  const text = val(kid(l, 'w:lvlText')) ?? '';
  const ind = kid(kid(l, 'w:pPr'), 'w:ind');
  const left = num(ind?.attrs['w:left'] ?? ind?.attrs['w:start']);
  const hanging = num(ind?.attrs['w:hanging']);
  const start = num(val(kid(l, 'w:start')));
  const lvl: ListLevel = {
    format: fmt,
    indent: left !== undefined ? round2(twipToPx(left)) : 24 + i * 24,
    hanging: hanging !== undefined ? round2(twipToPx(hanging)) : 24,
  };
  if (fmt === 'bullet') lvl.bullet = bulletChar(text, kid(kid(l, 'w:rPr'), 'w:rFonts')?.attrs['w:ascii']);
  else if (fmt !== 'none') lvl.template = text.replace(/%(\d)/g, '%$1');
  if (start !== undefined) lvl.start = start;
  void ctx;
  return clean(lvl);
}
/** Symbol/Wingdings bullets are private-use code points; map them to real characters. */
function bulletChar(text: string, font?: string): string {
  const c = text.codePointAt(0) ?? 0x2022;
  const f = (font || '').toLowerCase();
  const sym: Record<number, string> = { 0xf0b7: '•', 0xb7: '•', 0xf0a7: '▪', 0xa7: '▪', 0xf06f: '◦', 0x6f: f.includes('courier') ? '◦' : 'o', 0xf0d8: '➢', 0xf0fc: '✓', 0xf076: '❖', 0xf0a8: '◆', 0xf0e0: '➔', 0xf02d: '–', 0x2d: '–' };
  if (sym[c] && (c >= 0xf000 || f.includes('symbol') || f.includes('wingdings') || c === 0x2d)) return sym[c];
  if (c >= 0xf000 && c <= 0xf0ff) return '•';
  return text || '•';
}
function fillLevels(levels: ListLevel[]): ListLevel[] {
  const out: ListLevel[] = [];
  for (let i = 0; i < 9; i++) out[i] = levels[i] ?? { format: 'decimal', template: `%${i + 1}.`, indent: 24 + i * 24, hanging: 24 };
  return out;
}

// ── Properties ────────────────────────────────────────────────────────────────────────────────

const UNDERLINE: Record<string, CharAttrs['underline']> = {
  single: true, words: true, double: { style: 'double' }, thick: { thickness: 2 }, dotted: { style: 'dotted' }, dottedHeavy: { style: 'dotted' },
  dash: { style: 'dashed' }, dashLong: { style: 'dashed' }, dashedHeavy: { style: 'dashed' }, dotDash: { style: 'dashed' }, dotDotDash: { style: 'dashed' },
  wave: { style: 'wavy' }, wavyHeavy: { style: 'wavy' }, wavyDouble: { style: 'wavy' },
};

function readRunProps(ctx: Ctx, rPr: XmlElement | undefined): CharAttrs {
  const a: CharAttrs = {};
  if (!rPr) return a;
  for (const p of kids(rPr)) {
    switch (p.name) {
      case 'w:b': { const o = onOff(p); if (o !== undefined) a.fontWeight = o ? 700 : 400; break; }
      case 'w:i': { const o = onOff(p); if (o !== undefined) a.fontStyle = o ? 'italic' : 'normal'; break; }
      case 'w:u': { const v = p.attrs['w:val'] || 'single'; const col = normHex(p.attrs['w:color']); if (v === 'none') a.underline = false; else { const u = UNDERLINE[v] ?? true; a.underline = col ? { ...(typeof u === 'object' ? u : {}), color: col } : u; } break; }
      case 'w:strike': case 'w:dstrike': { const o = onOff(p); if (o !== undefined) a.strike = o ? (p.name === 'w:dstrike' ? { style: 'double' } : true) : false; break; }
      case 'w:color': { const c = p.attrs['w:val']; const h = normHex(c); if (h) a.color = h; else if (c === 'auto') a.color = '#000000'; break; }
      case 'w:sz': { const v = num(p.attrs['w:val']); if (v) a.fontSize = round2(halfPtToPx(v)); break; }
      case 'w:rFonts': { const f = fontOf(ctx, p); if (f) a.fontFamily = f; break; }
      case 'w:highlight': { const h = WORD_HIGHLIGHT[p.attrs['w:val'] || '']; if (h) a.highlight = h; break; }
      case 'w:shd': { const h = normHex(p.attrs['w:fill']); if (h && h !== '#ffffff' && !a.highlight) a.highlight = h; break; }
      case 'w:vertAlign': { const v = p.attrs['w:val']; if (v === 'superscript') a.position = 'super'; else if (v === 'subscript') a.position = 'sub'; break; }
      case 'w:caps': if (onOff(p)) a.caps = 'all-caps'; break;
      case 'w:smallCaps': if (onOff(p)) a.caps = 'small-caps'; break;
      case 'w:spacing': { const v = num(p.attrs['w:val']); if (v) a.tracking = round2((twipToPx(v) / 16) * 1000); break; }
      case 'w:position': { const v = num(p.attrs['w:val']); if (v) a.baselineShift = round2(halfPtToPx(v)); break; }
      case 'w:lang': { const v = p.attrs['w:val']; if (v) a.language = v; break; }
      case 'w:kern': break;
      case 'w:rStyle': break;
      case 'w:vanish': if (onOff(p)) (a as any)._hidden = true; break;
      case 'w:emboss': case 'w:imprint': case 'w:outline': case 'w:shadow': ctx.warnings.add('Text effects (emboss, outline, shadow) show as plain text.'); break;
      default: break;
    }
  }
  return a;
}
function fontOf(ctx: Ctx, f: XmlElement): string | undefined {
  const theme = f.attrs['w:asciiTheme'] || f.attrs['w:hAnsiTheme'];
  if (theme) return theme.startsWith('major') ? ctx.themeFonts.major : ctx.themeFonts.minor;
  return f.attrs['w:ascii'] || f.attrs['w:hAnsi'] || f.attrs['w:cs'] || f.attrs['w:eastAsia'] || undefined;
}

const JC: Record<string, ParaAttrs['align']> = { left: 'left', start: 'start', center: 'center', right: 'right', end: 'end', both: 'justify', distribute: 'justify-all', justify: 'justify' };

function readParaProps(ctx: Ctx, pPr: XmlElement | undefined): { attrs: ParaAttrs; styleId?: string; num?: { numId: string; ilvl: number }; pageBreakBefore?: boolean; sectPr?: XmlElement; markRun?: CharAttrs } {
  const a: ParaAttrs = {};
  const out: ReturnType<typeof readParaProps> = { attrs: a };
  if (!pPr) return out;
  for (const p of kids(pPr)) {
    switch (p.name) {
      case 'w:pStyle': out.styleId = p.attrs['w:val']; break;
      case 'w:jc': { const v = JC[p.attrs['w:val'] || '']; if (v) a.align = v; break; }
      case 'w:ind': {
        const l = num(p.attrs['w:left'] ?? p.attrs['w:start']), r = num(p.attrs['w:right'] ?? p.attrs['w:end']);
        const fl = num(p.attrs['w:firstLine']), h = num(p.attrs['w:hanging']);
        if (l !== undefined) a.indentStart = round2(twipToPx(l));
        if (r !== undefined) a.indentEnd = round2(twipToPx(r));
        if (h !== undefined) a.indentFirst = -round2(twipToPx(h));
        else if (fl !== undefined) a.indentFirst = round2(twipToPx(fl));
        break;
      }
      case 'w:spacing': {
        const b = num(p.attrs['w:before']), af = num(p.attrs['w:after']), line = num(p.attrs['w:line']);
        if (b !== undefined && p.attrs['w:beforeAutospacing'] !== '1') a.spaceBefore = round2(twipToPx(b));
        if (af !== undefined && p.attrs['w:afterAutospacing'] !== '1') a.spaceAfter = round2(twipToPx(af));
        if (p.attrs['w:beforeAutospacing'] === '1') a.spaceBefore = 18.67;
        if (p.attrs['w:afterAutospacing'] === '1') a.spaceAfter = 18.67;
        if (line !== undefined) {
          const rule = p.attrs['w:lineRule'] || 'auto';
          a.leading = rule === 'auto' ? { kind: 'multiple', value: round2(line / 240) } : { kind: 'fixed', value: round2(twipToPx(line)) };
        }
        break;
      }
      case 'w:keepNext': { const o = onOff(p); if (o !== undefined) a.keepWithNext = o; break; }
      case 'w:keepLines': { const o = onOff(p); if (o !== undefined) a.keepTogether = o; break; }
      case 'w:widowControl': { const o = onOff(p); if (o !== undefined) { a.widows = o ? 2 : 1; a.orphans = o ? 2 : 1; } break; }
      case 'w:pageBreakBefore': if (onOff(p)) out.pageBreakBefore = true; break;
      case 'w:bidi': if (onOff(p)) a.direction = 'rtl'; break;
      case 'w:numPr': {
        const numId = val(kid(p, 'w:numId'));
        const ilvl = +(val(kid(p, 'w:ilvl')) || 0);
        if (numId !== undefined) out.num = { numId, ilvl };
        break;
      }
      case 'w:tabs': {
        const tabs: TabStopAttrs[] = [];
        for (const t of kids(p, 'w:tab')) {
          const v = t.attrs['w:val'];
          if (v === 'clear' || v === 'bar') continue;
          const pos = num(t.attrs['w:pos']);
          if (pos === undefined) continue;
          const leader = { dot: '.', hyphen: '-', underscore: '_', middleDot: '·', heavy: '_' }[t.attrs['w:leader'] || ''] as string | undefined;
          tabs.push(clean({ position: round2(twipToPx(pos)), align: (v === 'right' || v === 'end' ? 'right' : v === 'center' ? 'center' : v === 'decimal' ? 'decimal' : 'left') as TabStopAttrs['align'], leader }));
        }
        if (tabs.length) a.tabs = tabs;
        break;
      }
      case 'w:shd': { const h = normHex(p.attrs['w:fill']); if (h && h !== '#ffffff') a.shading = { color: h, padding: 2 }; break; }
      case 'w:pBdr': {
        const side = kid(p, 'w:top') || kid(p, 'w:left') || kid(p, 'w:bottom') || kid(p, 'w:right');
        const b = side ? borderOf(side) : undefined;
        if (b && b.style !== 'none') a.border = { color: b.color, width: b.width, padding: num(side!.attrs['w:space']) ? round2((num(side!.attrs['w:space'])! * 96) / 72) : 4 };
        break;
      }
      case 'w:sectPr': out.sectPr = p; break;
      case 'w:rPr': out.markRun = readRunProps(ctx, p); break;
      default: break;
    }
  }
  return out;
}

function borderOf(b: XmlElement): BorderSpec | undefined {
  const v = b.attrs['w:val'];
  if (!v) return undefined;
  if (v === 'nil' || v === 'none') return { width: 0, color: '#000000', style: 'none' };
  const sz = num(b.attrs['w:sz']) ?? 4; // eighths of a point
  const color = normHex(b.attrs['w:color']) ?? '#000000';
  const style: BorderSpec['style'] = v === 'double' ? 'double' : v.includes('dash') ? 'dashed' : v.includes('dot') ? 'dotted' : 'single';
  return { width: round2(Math.max(0.5, (sz / 8) * 96 / 72)), color, style };
}
function readBorders(el: XmlElement | undefined): TableBorders | undefined {
  if (!el) return undefined;
  const out: TableBorders = {};
  const map: [string, keyof TableBorders][] = [['w:top', 'top'], ['w:bottom', 'bottom'], ['w:left', 'left'], ['w:start', 'left'], ['w:right', 'right'], ['w:end', 'right'], ['w:insideH', 'insideH'], ['w:insideV', 'insideV']];
  for (const [n, k] of map) { const b = kid(el, n); const s = b ? borderOf(b) : undefined; if (s) out[k] = s; }
  return isEmptyObj(out) ? undefined : out;
}

// ── Body ──────────────────────────────────────────────────────────────────────────────────────

function readBlocks(ctx: Ctx, container: XmlElement, isBody: boolean): Paragraph[] {
  const out: Paragraph[] = [];
  for (const c of kids(container)) {
    switch (c.name) {
      case 'w:p': out.push(...readParagraph(ctx, c, isBody)); break;
      case 'w:tbl': {
        const t = readTable(ctx, c);
        if (isBody && ctx.pendingSectionStart) { (ctx.sections[ctx.sections.length - 1] as any)._nextStart = t.id; ctx.pendingSectionStart = false; }
        out.push(t);
        break;
      }
      case 'w:sdt': out.push(...readBlocks(ctx, kid(c, 'w:sdtContent') || c, isBody)); break;
      case 'w:customXml': case 'w:ins': case 'w:moveTo': out.push(...readBlocks(ctx, c, isBody)); break;
      case 'w:altChunk': ctx.warnings.add('An embedded document chunk (altChunk) was skipped.'); break;
      default: break;
    }
  }
  return out;
}

function readParagraph(ctx: Ctx, p: XmlElement, isBody: boolean): Paragraph[] {
  const pp = readParaProps(ctx, kid(p, 'w:pPr'));
  const styleId = pp.styleId ? ctx.styleMap[`paragraph:${pp.styleId}`] : undefined;
  const attrs: ParaAttrs = { ...pp.attrs };
  const numRef = pp.num ?? (pp.styleId ? ctx.paraStyleNum[pp.styleId] : undefined);
  if (numRef && numRef.numId !== '0' && ctx.nums[numRef.numId]) {
    const n = ctx.nums[numRef.numId];
    const lvl = n.levels[numRef.ilvl] ?? n.levels[0];
    attrs.list = { kind: lvl.format === 'bullet' ? 'bullet' : 'number', level: numRef.ilvl + 1, listId: n.listId };
    // The list level's indents are the paragraph's unless the paragraph sets its own.
    if (attrs.indentStart === undefined) attrs.indentStart = lvl.indent;
    if (attrs.indentFirst === undefined) attrs.indentFirst = -lvl.hanging;
  } else if (numRef && numRef.numId === '0') {
    attrs.list = undefined;
  }

  // Runs; a page/column break inside the paragraph splits it (the model breaks between paragraphs).
  const segments: { runs: Run[]; startOn?: ParaAttrs['startOn'] }[] = [{ runs: [] }];
  readInline(ctx, p, segments, {});

  const out: Paragraph[] = [];
  segments.forEach((seg, i) => {
    const a: ParaAttrs = { ...attrs };
    if (i === 0 && pp.pageBreakBefore) a.startOn = 'next-frame';
    if (seg.startOn) a.startOn = seg.startOn;
    // Drop a trailing empty segment produced by a break at the very end of the paragraph
    // (Word puts "page break" + empty text there): keep the break, lose nothing visible.
    if (i > 0 && seg.runs.every(r => !r.text) && i === segments.length - 1 && !seg.startOn) return;
    out.push(para(seg.runs, clean({ styleId: styleId === 'body' ? undefined : styleId, attrs: isEmptyObj(clean(a)) ? undefined : clean(a) })));
  });

  if (isBody && pp.sectPr) {
    // This paragraph ends a section; the next paragraph begins the next one.
    const s = readSection(ctx, pp.sectPr);
    ctx.sections.push(s);
    ctx.pendingSectionStart = true;
  } else if (isBody && ctx.pendingSectionStart && out.length) {
    const prev = ctx.sections[ctx.sections.length - 1];
    (prev as any)._nextStart = out[0].id;
    ctx.pendingSectionStart = false;
  }
  return out;
}

type Seg = { runs: Run[]; startOn?: ParaAttrs['startOn'] };

function pushRun(ctx: Ctx, segs: Seg[], text: string, attrs: CharAttrs, styleId?: string) {
  if (!text) return;
  if ((attrs as any)._hidden) return;
  const a: CharAttrs = { ...attrs };
  if (ctx.openComments.size) a.comments = [...ctx.openComments];
  if (ctx.openBookmarks.size) a.bookmarks = [...ctx.openBookmarks.values()];
  if (ctx.rev.ins) a.ins = ctx.rev.ins;
  if (ctx.rev.del) a.del = ctx.rev.del;
  if (ctx.field?.href && !a.href) a.href = ctx.field.href;
  segs[segs.length - 1].runs.push(clean({ text, styleId, attrs: isEmptyObj(a) ? undefined : a }));
}

function readInline(ctx: Ctx, el: XmlElement, segs: Seg[], inherited: CharAttrs) {
  for (const c of kids(el)) {
    switch (c.name) {
      case 'w:r': readRun(ctx, c, segs, inherited); break;
      case 'w:hyperlink': {
        const rid = c.attrs['r:id'];
        const anchor = c.attrs['w:anchor'];
        const href = rid && ctx.rels[rid] ? ctx.rels[rid].target : anchor ? `#${anchor}` : undefined;
        readInline(ctx, c, segs, href ? { ...inherited, href } : inherited);
        break;
      }
      case 'w:ins': case 'w:moveTo': {
        const prev = ctx.rev.ins;
        ctx.rev.ins = revMark(ctx, c);
        readInline(ctx, c, segs, inherited);
        ctx.rev.ins = prev;
        break;
      }
      case 'w:del': case 'w:moveFrom': {
        const prev = ctx.rev.del;
        ctx.rev.del = revMark(ctx, c);
        readInline(ctx, c, segs, inherited);
        ctx.rev.del = prev;
        break;
      }
      case 'w:smartTag': case 'w:customXml': case 'w:dir': case 'w:bdo': readInline(ctx, c, segs, inherited); break;
      case 'w:sdt': readInline(ctx, kid(c, 'w:sdtContent') || c, segs, inherited); break;
      case 'w:fldSimple': {
        const instr = (c.attrs['w:instr'] || '').trim();
        const f = simpleField(instr);
        if (f) segs[segs.length - 1].runs.push(fieldRun(f, inherited));
        else {
          const hm = instr.match(/^HYPERLINK\s+"([^"]+)"/i);
          readInline(ctx, c, segs, hm ? { ...inherited, href: hm[1] } : inherited);
        }
        break;
      }
      case 'w:commentRangeStart': { const id = c.attrs['w:id']; if (id) ctx.openComments.add(`cm-${id}`); break; }
      case 'w:commentRangeEnd': { const id = c.attrs['w:id']; if (id) ctx.openComments.delete(`cm-${id}`); break; }
      case 'w:bookmarkStart': { const n = c.attrs['w:name']; if (n && n !== '_GoBack') ctx.openBookmarks.set(c.attrs['w:id'] || n, n); break; }
      case 'w:bookmarkEnd': ctx.openBookmarks.delete(c.attrs['w:id'] || ''); break;
      case 'm:oMath': case 'm:oMathPara': {
        // Equations keep their text; the layout has no math typesetting in body text yet.
        const t = find(c, 'm:t').map(textOf).join('');
        if (t) { pushRun(ctx, segs, t, { ...inherited, fontStyle: 'italic' }); ctx.warnings.add('Equations come in as plain text.'); }
        break;
      }
      default: break;
    }
  }
}

function revMark(ctx: Ctx, el: XmlElement): NonNullable<CharAttrs['ins']> {
  const d = Date.parse(el.attrs['w:date'] || '');
  return { id: `rev-${el.attrs['w:id'] || ++ctx.revIds}`, author: el.attrs['w:author'] || 'Unknown', date: Number.isFinite(d) ? d : 0 };
}

function simpleField(instr: string): NonNullable<CharAttrs['field']> | null {
  const word = instr.trim().split(/\s+/)[0]?.toUpperCase();
  if (word === 'PAGE') return { kind: 'page' };
  if (word === 'NUMPAGES') return { kind: 'pages' };
  if (word === 'SECTIONPAGES') return { kind: 'sectionPages' };
  if (word === 'PAGEREF') { const t = instr.split(/\s+/)[1]; return t ? { kind: 'pageRef', target: t } : null; }
  if (word === 'DATE' || word === 'TIME' || word === 'CREATEDATE' || word === 'SAVEDATE') { const fm = instr.match(/\\@\s*"([^"]+)"/); return { kind: 'date', ...(fm ? { format: fm[1] } : {}) }; }
  return null;
}

function readRun(ctx: Ctx, r: XmlElement, segs: Seg[], inherited: CharAttrs) {
  const rPr = kid(r, 'w:rPr');
  const rs = val(kid(rPr, 'w:rStyle'));
  const styleId = rs ? ctx.styleMap[`character:${rs}`] : undefined;
  const attrs: CharAttrs = { ...inherited, ...readRunProps(ctx, rPr) };
  for (const c of kids(r)) {
    switch (c.name) {
      case 'w:t': case 'w:delText': {
        if (ctx.field && !ctx.field.showResult) break;
        if (ctx.field?.emitted) break;
        pushRun(ctx, segs, textOf(c), attrs, styleId);
        break;
      }
      case 'w:instrText': if (ctx.field && !ctx.field.showResult) ctx.field.instr += textOf(c); break;
      case 'w:fldChar': {
        const t = c.attrs['w:fldCharType'];
        if (t === 'begin') ctx.field = { depth: (ctx.field?.depth ?? 0) + 1, instr: '', showResult: false };
        else if (t === 'separate' && ctx.field) {
          const instr = ctx.field.instr.trim();
          const f = simpleField(instr);
          ctx.field.showResult = true;
          const hm = instr.match(/^HYPERLINK\s+(?:\\l\s+)?"([^"]+)"/i);
          if (hm) ctx.field.href = /\\l/.test(instr) ? `#${hm[1]}` : hm[1];
          if (f) { segs[segs.length - 1].runs.push(fieldRun(f, attrs)); ctx.field.emitted = true; }
        } else if (t === 'end') ctx.field = null;
        break;
      }
      case 'w:tab': case 'w:ptab': pushRun(ctx, segs, '\t', attrs, styleId); break;
      case 'w:br': case 'w:cr': {
        const type = c.attrs['w:type'];
        if (type === 'page' || type === 'column') segs.push({ runs: [], startOn: type === 'page' ? 'next-frame' : 'next-column' });
        else pushRun(ctx, segs, LSEP, attrs, styleId);
        break;
      }
      case 'w:noBreakHyphen': pushRun(ctx, segs, '\u2011', attrs, styleId); break;
      case 'w:softHyphen': pushRun(ctx, segs, '\u00ad', attrs, styleId); break;
      case 'w:sym': {
        const code = parseInt(c.attrs['w:char'] || '', 16);
        if (Number.isFinite(code)) pushRun(ctx, segs, bulletChar(String.fromCodePoint(code), c.attrs['w:font']), attrs, styleId);
        break;
      }
      case 'w:footnoteReference': case 'w:endnoteReference': {
        const kind = c.name === 'w:footnoteReference' ? 'footnote' : 'endnote';
        segs[segs.length - 1].runs.push(noteRefRun(`${kind === 'footnote' ? 'fn' : 'en'}-${c.attrs['w:id']}`, kind));
        break;
      }
      case 'w:footnoteRef': case 'w:endnoteRef': break; // handled when reading the note
      case 'w:drawing': readDrawing(ctx, c, segs, attrs); break;
      case 'w:pict': case 'w:object': readVml(ctx, c, segs, attrs); break;
      case 'mc:AlternateContent': {
        const choice = kid(c, 'mc:Choice'), fallback = kid(c, 'mc:Fallback');
        const pick = choice && find(choice, 'w:drawing').length ? choice : fallback || choice;
        if (pick) readRun(ctx, { ...r, children: pick.children }, segs, inherited);
        break;
      }
      case 'w:lastRenderedPageBreak': case 'w:rPr': case 'w:commentReference': case 'w:annotationRef': break;
      default: break;
    }
  }
}

// ── Pictures ──────────────────────────────────────────────────────────────────────────────────

function mediaFor(ctx: Ctx, rid: string | undefined, w: number, h: number, alt?: string): WriterMedia | null {
  if (!rid) return null;
  const rel = ctx.rels[rid];
  if (!rel) return null;
  if (rel.external) { ctx.warnings.add('Linked (not embedded) pictures were skipped; embed them in Word to bring them in.'); return null; }
  const hit = ctx.mediaByTarget[rel.target];
  if (hit) return hit;
  const bytes = ctx.zip.bytes(rel.target);
  if (!bytes) return null;
  const ext = rel.target.split('.').pop() || 'png';
  const m = newMedia(bytes, mimeForExt(ext), w, h, alt);
  if (m.mime === 'image/emf' || m.mime === 'image/wmf' || m.mime === 'image/tiff') ctx.warnings.add('Some pictures are Windows metafiles or TIFF; browsers cannot draw them, so they keep their space but may show empty. Re-insert them as PNG/JPEG.');
  ctx.media[m.id] = m;
  ctx.mediaByTarget[rel.target] = m;
  return m;
}

/** A chart or SmartArt in a drawing → an SVG picture made from its saved data. */
function drawnGraphic(ctx: Ctx, holder: XmlElement, w: number, h: number, alt?: string): WriterMedia | null {
  const gd = find(holder, 'a:graphicData')[0];
  const uri = gd?.attrs.uri || '';
  const theme = ctx.themeColors ??= readThemeColors(themeXml(ctx.zip, ctx.partDir));
  const width = w || 480, height = h || 288;
  let svg: string | null = null;
  let origin: WriterMedia['origin'];
  if (/\/chart$/.test(uri)) {
    origin = { kind: 'chart' };
    const rid = find(gd, 'c:chart')[0]?.attrs['r:id'];
    const path = rid ? ctx.rels[rid]?.target : undefined;
    const xml = path ? ctx.zip.text(path) : null;
    svg = xml ? chartToSvg(xml, width, height, theme) : null;
    if (!svg) ctx.warnings.add('A chart had no saved values and could not be drawn.');
  } else if (/\/diagram$/.test(uri)) {
    const ids = find(gd, 'dgm:relIds')[0];
    const dataPath = ids?.attrs['r:dm'] ? ctx.rels[ids.attrs['r:dm']]?.target : undefined;
    const dataXml = dataPath ? ctx.zip.text(dataPath) : null;
    const drawingRel = dataXml?.match(/dataModelExt[^>]*relId="([^"]+)"/)?.[1];
    const drawingPath = (drawingRel && ctx.rels[drawingRel]?.target) || Object.values(ctx.rels).find(r => /diagramDrawing$/.test(r.type))?.target;
    const drawingXml = drawingPath ? ctx.zip.text(drawingPath) : null;
    // SmartArt keeps its shapes so Tela can rebuild it as editable shapes on a layer.
    const shapes = drawingXml ? smartArtShapes(drawingXml, width, height, theme) : [];
    svg = shapes.length ? shapesToSvg(shapes, width, height) : null;
    origin = { kind: 'smartart', ...(shapes.length ? { shapes } : {}) };
    if (!svg && dataXml) {
      const items = smartArtText(dataXml);
      if (items.length) {
        const lh = Math.min(28, height / items.length);
        svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Calibri, Arial, sans-serif">${items.map((t, i) => `<rect x="4" y="${4 + i * lh}" width="${width - 8}" height="${lh - 4}" rx="4" fill="#${theme.accent1}"/><text x="${width / 2}" y="${4 + i * lh + lh / 2 + 3}" text-anchor="middle" font-size="${Math.max(9, lh * 0.45)}" fill="#ffffff">${escapeXml(t)}</text>`).join('')}</svg>`;
      }
    }
  }
  if (!svg) return null;
  const m: WriterMedia = { ...newMedia(new TextEncoder().encode(svg), 'image/svg+xml', width, height, alt), origin };
  ctx.media[m.id] = m;
  return m;
}

function themeXml(zip: ZipPackage, dir: string): string | null {
  const name = zip.names.find(n => n.toLowerCase().startsWith(`${dir}theme/`.toLowerCase()) && n.endsWith('.xml'));
  return name ? zip.text(name) : null;
}

function readDrawing(ctx: Ctx, d: XmlElement, segs: Seg[], attrs: CharAttrs) {
  const holder = kid(d, 'wp:inline') || kid(d, 'wp:anchor');
  if (!holder) return;
  const ext = kid(holder, 'wp:extent');
  const w = emuToPx(num(ext?.attrs.cx) ?? 0), h = emuToPx(num(ext?.attrs.cy) ?? 0);
  const docPr = kid(holder, 'wp:docPr');
  const alt = docPr?.attrs.descr || docPr?.attrs.title || undefined;
  const blip = find(holder, 'a:blip')[0];
  // Word keeps an SVG beside a PNG fallback (asvg:svgBlip); the SVG stays sharp at any size.
  const svgRid = blip ? find(blip, 'asvg:svgBlip')[0]?.attrs['r:embed'] : undefined;
  const rid = (svgRid && ctx.rels[svgRid] ? svgRid : undefined) ?? blip?.attrs['r:embed'];
  let m: WriterMedia | null = null;
  if (rid) m = mediaFor(ctx, rid, w, h, alt);
  else {
    // Charts and SmartArt are drawn from the data Word saved with them; text boxes keep their text.
    m = drawnGraphic(ctx, holder, w, h, alt);
    if (!m) {
      const txt = find(holder, 'w:txbxContent')[0];
      if (txt) { for (const p of kids(txt, 'w:p')) readInline(ctx, p, segs, attrs); ctx.warnings.add('Text boxes come in as inline text.'); }
      else ctx.warnings.add('Some drawn shapes (not pictures, charts or SmartArt) were not imported.');
      return;
    }
  }
  if (!m) return;
  if (holder.name === 'wp:inline') { segs[segs.length - 1].runs.push(imageRun(m.id, w || m.width, h || m.height, linkOnly(attrs))); return; }
  // Floating picture: anchor to the paragraph being built.
  const posH = kid(holder, 'wp:positionH'), posV = kid(holder, 'wp:positionV');
  const ox = emuToPx(num(textOf(kid(posH, 'wp:posOffset'))) ?? 0), oy = emuToPx(num(textOf(kid(posV, 'wp:posOffset'))) ?? 0);
  const relTo: WriterFloat['relativeTo'] = (posH?.attrs.relativeFrom || '').includes('page') ? 'page' : 'margin';
  const wrapEl = kids(holder).find(k => k.name.startsWith('wp:wrap'));
  const wrap: WriterFloat['wrap'] = holder.attrs.behindDoc === '1' ? 'behind'
    : wrapEl?.name === 'wp:wrapTight' || wrapEl?.name === 'wp:wrapThrough' ? 'tight'
    : wrapEl?.name === 'wp:wrapTopAndBottom' ? 'topBottom'
    : wrapEl?.name === 'wp:wrapNone' ? 'front' : 'square';
  const id = newId('fl');
  // The anchor paragraph id is set after the paragraph exists (placeholder run carries it).
  // A placeholder object marks the anchor paragraph (removed again in finaliseSections).
  segs[segs.length - 1].runs.push({ text: OBJ, attrs: { object: { id: `float:${id}`, width: 0, ascent: 0, descent: 0 } } } as Run);
  ctx.floats[id] = { id, mediaId: m.id, anchorParagraphId: '', relativeTo: relTo, x: round2(ox), y: round2(oy), width: round2(w), height: round2(h), wrap, distance: 9 };
}
const linkOnly = (a: CharAttrs): CharAttrs => (a.href ? { href: a.href } : {});

function readVml(ctx: Ctx, el: XmlElement, segs: Seg[], attrs: CharAttrs) {
  const img = find(el, 'v:imagedata')[0];
  const shape = find(el, 'v:shape')[0];
  if (!img) { ctx.warnings.add('Legacy drawing objects (VML shapes, OLE objects) are not imported.'); return; }
  const style = shape?.attrs.style || '';
  const len = (k: string) => { const m = style.match(new RegExp(`${k}:\\s*([\\d.]+)(pt|in|px)?`)); if (!m) return 0; const n = +m[1]; return m[2] === 'in' ? n * 96 : m[2] === 'px' ? n : n * 96 / 72; };
  const m = mediaFor(ctx, img.attrs['r:id'], len('width'), len('height'));
  if (m) segs[segs.length - 1].runs.push(imageRun(m.id, len('width') || 200, len('height') || 150, linkOnly(attrs)));
}

// ── Tables ────────────────────────────────────────────────────────────────────────────────────

function readTable(ctx: Ctx, t: XmlElement): Paragraph {
  const tblPr = kid(t, 'w:tblPr');
  const grid = kids(kid(t, 'w:tblGrid'), 'w:gridCol').map(g => round2(twipToPx(num(g.attrs['w:w']) ?? 1440)));
  const styleRaw = val(kid(tblPr, 'w:tblStyle'));
  const borders = readBorders(kid(tblPr, 'w:tblBorders')) ?? (styleRaw ? ctx.tableStyleBorders[styleRaw] : undefined);
  const jc = val(kid(tblPr, 'w:jc'));
  const indent = num(kid(tblPr, 'w:tblInd')?.attrs['w:w']);
  const mar = kid(tblPr, 'w:tblCellMar');
  const padL = num(kid(mar, 'w:left')?.attrs['w:w'] ?? kid(mar, 'w:start')?.attrs['w:w']);

  type Raw = { cell: TableCell; col: number; span: number; vm?: 'restart' | 'continue' };
  const rawRows: { row: TableRow; cells: Raw[] }[] = [];
  for (const tr of kids(t, 'w:tr')) {
    const trPr = kid(tr, 'w:trPr');
    const hEl = kid(trPr, 'w:trHeight');
    const row: TableRow = clean({
      id: newId('r'), cells: [],
      height: hEl ? round2(twipToPx(num(hEl.attrs['w:val']) ?? 0)) || undefined : undefined,
      heightRule: hEl ? ((hEl.attrs['w:hRule'] || 'atLeast') as TableRow['heightRule']) : undefined,
      header: onOff(kid(trPr, 'w:tblHeader')) || undefined,
      cantSplit: onOff(kid(trPr, 'w:cantSplit')) || undefined,
    });
    let col = +(val(kid(trPr, 'w:gridBefore')) || 0);
    const cells: Raw[] = [];
    const cellEls = kids(tr).flatMap(k => (k.name === 'w:tc' ? [k] : k.name === 'w:sdt' ? kids(kid(k, 'w:sdtContent'), 'w:tc') : k.name === 'w:customXml' ? kids(k, 'w:tc') : []));
    for (const tc of cellEls) {
      const tcPr = kid(tc, 'w:tcPr');
      const span = Math.max(1, +(val(kid(tcPr, 'w:gridSpan')) || 1));
      const vmEl = kid(tcPr, 'w:vMerge');
      const vm = vmEl ? (vmEl.attrs['w:val'] === 'restart' ? 'restart' : 'continue') : undefined;
      const shade = normHex(kid(tcPr, 'w:shd')?.attrs['w:fill']);
      const va = val(kid(tcPr, 'w:vAlign'));
      const paras = readBlocks(ctx, tc, false);
      const cell: TableCell = clean({
        id: newId('c'), story: story(paras.length ? paras : [para([], { styleId: 'table-text' })]),
        colSpan: span > 1 ? span : undefined, shading: shade && shade !== '#ffffff' ? shade : undefined,
        borders: readBorders(kid(tcPr, 'w:tcBorders')),
        vAlign: va === 'center' ? 'center' : va === 'bottom' ? 'bottom' : undefined,
        vMerged: vm === 'continue' ? true : undefined,
      });
      cells.push({ cell, col, span, vm });
      col += span;
    }
    rawRows.push({ row, cells });
  }
  // Grid: make sure it covers the widest row.
  const cols = Math.max(grid.length, ...rawRows.map(r => r.cells.reduce((n, c) => Math.max(n, c.col + c.span), 0)));
  while (grid.length < cols) grid.push(grid.length ? grid[grid.length - 1] : 96);
  // Row spans: a restart cell spans every continue cell directly below it in the same grid column.
  rawRows.forEach((rr, ri) => {
    for (const c of rr.cells) {
      if (c.vm !== 'restart') continue;
      let n = 1;
      for (let k = ri + 1; k < rawRows.length; k++) {
        const below = rawRows[k].cells.find(x => x.col === c.col);
        if (below?.vm === 'continue') n++; else break;
      }
      if (n > 1) c.cell.rowSpan = n;
    }
  });
  // Rows must cover the grid exactly: pad short rows (gridBefore/gridAfter) with empty cells.
  for (const rr of rawRows) {
    const out: TableCell[] = [];
    let at = 0;
    for (const c of rr.cells) {
      while (at < c.col) { out.push({ id: newId('c'), story: story([para([], { styleId: 'table-text' })]) }); at++; }
      out.push(c.cell); at += c.span;
    }
    while (at < cols) { out.push({ id: newId('c'), story: story([para([], { styleId: 'table-text' })]) }); at++; }
    rr.row.cells = out;
  }
  const table: TableBlock = clean({
    id: newId('t'), columns: grid.slice(0, cols), rows: rawRows.map(r => r.row),
    borders: borders ?? (styleRaw && /grid/i.test(styleRaw) ? gridBorders() : undefined),
    align: jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : undefined,
    indent: indent ? round2(twipToPx(indent)) : undefined,
    cellPadding: padL !== undefined ? round2(twipToPx(padL)) : undefined,
    styleName: styleRaw,
  });
  return { id: newId(), runs: [{ text: '' }], table };
}
function gridBorders(): TableBorders {
  const b: BorderSpec = { width: 0.67, color: '#000000', style: 'single' };
  return { top: b, bottom: b, left: b, right: b, insideH: b, insideV: b };
}

// ── Sections ──────────────────────────────────────────────────────────────────────────────────

function readSection(ctx: Ctx, sectPr: XmlElement | undefined): DocSection {
  const s = newSection();
  if (!sectPr) return s;
  const pgSz = kid(sectPr, 'w:pgSz');
  const w = num(pgSz?.attrs['w:w']), h = num(pgSz?.attrs['w:h']);
  const orient = pgSz?.attrs['w:orient'] === 'landscape' || (w && h && w > h) ? 'landscape' : 'portrait';
  const width = w ? round2(twipToPx(w)) : s.setup.width, height = h ? round2(twipToPx(h)) : s.setup.height;
  const mar = kid(sectPr, 'w:pgMar');
  const m = (k: string, d: number) => { const v = num(mar?.attrs[k]); return v !== undefined ? round2(Math.abs(twipToPx(v))) : d; };
  const colsEl = kid(sectPr, 'w:cols');
  const count = Math.max(1, +(colsEl?.attrs['w:num'] || 1));
  const pn = kid(sectPr, 'w:pgNumType');
  const fmtRaw = pn?.attrs['w:fmt'];
  const setup: PageSetup = clean({
    width, height, size: sizeName(width, height), orientation: orient,
    margins: { top: m('w:top', 96), right: m('w:right', 96), bottom: m('w:bottom', 96), left: m('w:left', 96), header: m('w:header', 48), footer: m('w:footer', 48), gutter: m('w:gutter', 0) },
    columns: clean({ count, gap: colsEl?.attrs['w:space'] ? round2(twipToPx(+colsEl.attrs['w:space'])) : 48, separator: colsEl?.attrs['w:sep'] === '1' || undefined }),
    titlePage: onOff(kid(sectPr, 'w:titlePg')) || undefined,
    pageNumbers: pn && (pn.attrs['w:start'] || fmtRaw) ? clean({ start: num(pn.attrs['w:start']), format: fmtRaw ? (NUMFMT[fmtRaw] as NumberFormat) : undefined }) : undefined,
    vAlign: (val(kid(sectPr, 'w:vAlign')) as PageSetup['vAlign']) === 'center' ? 'center' : val(kid(sectPr, 'w:vAlign')) === 'bottom' ? 'bottom' : undefined,
  });
  const type = val(kid(sectPr, 'w:type'));
  s.setup = setup;
  s.break = type === 'continuous' ? 'continuous' : type === 'evenPage' ? 'evenPage' : type === 'oddPage' ? 'oddPage' : 'nextPage';
  const hdr: Record<string, string> = {}, ftr: Record<string, string> = {};
  for (const r of kids(sectPr, 'w:headerReference')) hdr[r.attrs['w:type'] || 'default'] = r.attrs['r:id'];
  for (const r of kids(sectPr, 'w:footerReference')) ftr[r.attrs['w:type'] || 'default'] = r.attrs['r:id'];
  if (!isEmptyObj(hdr)) (s as any)._headers = hdr;
  if (!isEmptyObj(ftr)) (s as any)._footers = ftr;
  void ctx;
  return s;
}
function sizeName(w: number, h: number): PageSetup['size'] {
  const [a, b] = [Math.min(w, h), Math.max(w, h)];
  for (const [name, s] of Object.entries(PAGE_SIZES)) if (Math.abs(s.width - a) < 3 && Math.abs(s.height - b) < 3) return name as PageSetup['size'];
  return 'custom';
}

function finaliseSections(ctx: Ctx, paragraphs: Paragraph[], last: DocSection): DocSection[] {
  // Each section closed inside the body applies to the paragraphs BEFORE its sectPr. In the
  // model a section starts at a paragraph, so section k starts where section k-1 ended.
  const closed = ctx.sections;
  const out: DocSection[] = [];
  let start: string | undefined;
  for (const s of closed) {
    const next = (s as any)._nextStart as string | undefined;
    delete (s as any)._nextStart;
    out.push({ ...s, startParagraphId: start });
    start = next;
  }
  out.push({ ...last, startParagraphId: start });
  // Floats: anchor to the paragraph holding their placeholder run, then drop the placeholder.
  const visit = (ps: Paragraph[]) => {
    for (const p of ps) {
      if (p.table) { for (const r of p.table.rows) for (const c of r.cells) visit(c.story.paragraphs); continue; }
      if (!p.runs.some(r => r.attrs?.object?.id?.startsWith('float:'))) continue;
      for (const r of p.runs) {
        const id = r.attrs?.object?.id;
        if (id?.startsWith('float:')) { const f = ctx.floats[id.slice(6)]; if (f) f.anchorParagraphId = p.id; }
      }
      p.runs = p.runs.filter(r => !r.attrs?.object?.id?.startsWith('float:'));
      if (!p.runs.length) p.runs = [{ text: '' }];
    }
  };
  visit(paragraphs);
  for (const [id, f] of Object.entries(ctx.floats)) if (!f.anchorParagraphId) delete ctx.floats[id];
  // A section that starts at a paragraph the body doesn't have (empty trailing section) merges away.
  const ids = new Set(paragraphs.map(p => p.id));
  return out.filter((s, i) => i === 0 || (s.startParagraphId && ids.has(s.startParagraphId))).map((s, i) => (i === 0 ? { ...s, startParagraphId: undefined } : s));
}

// ── Notes, comments, headers ──────────────────────────────────────────────────────────────────

function partByRelType(ctx: Ctx, suffix: string): string | null {
  for (const r of Object.values(ctx.rels)) if (r.type.endsWith(suffix)) return r.target;
  return null;
}

function readNotes(ctx: Ctx, kind: 'footnote' | 'endnote'): Record<string, WriterNote> {
  const path = partByRelType(ctx, `/${kind}s`) ?? `${ctx.partDir}${kind}s.xml`;
  const xml = ctx.zip.text(path);
  const out: Record<string, WriterNote> = {};
  if (!xml) return out;
  const saveRels = ctx.rels;
  ctx.rels = { ...saveRels, ...readRels(ctx.zip, path) };
  for (const n of kids(parseXml(xml), `w:${kind}`)) {
    const t = n.attrs['w:type'];
    if (t === 'separator' || t === 'continuationSeparator' || t === 'continuationNotice') continue;
    const id = `${kind === 'footnote' ? 'fn' : 'en'}-${n.attrs['w:id']}`;
    const paras = readBlocks(ctx, n, false);
    if (!paras.length) paras.push(para([]));
    const first = paras[0];
    const style = kind === 'footnote' ? 'footnote' : 'endnote';
    paras.forEach(p => { if (!p.styleId || p.styleId === 'body') p.styleId = style; });
    first.runs = [noteNumberRun(id, kind), ...first.runs.filter(r => r.text !== '').map((r, i) => (i === 0 ? { ...r, text: r.text.replace(/^\s*/, ' ') } : r))];
    out[id] = { id, kind, story: story(paras) };
  }
  ctx.rels = saveRels;
  return out;
}

function readComments(ctx: Ctx): Record<string, WriterComment> {
  const path = partByRelType(ctx, '/comments') ?? `${ctx.partDir}comments.xml`;
  const xml = ctx.zip.text(path);
  const out: Record<string, WriterComment> = {};
  if (!xml) return out;
  for (const c of kids(parseXml(xml), 'w:comment')) {
    const id = `cm-${c.attrs['w:id']}`;
    const d = Date.parse(c.attrs['w:date'] || '');
    const text = kids(c, 'w:p').map(p => find(p, 'w:t').map(textOf).join('')).join('\n').trim();
    out[id] = { id, author: c.attrs['w:author'] || 'Unknown', date: Number.isFinite(d) ? d : 0, text, replies: [] };
  }
  return out;
}

function readHeaderFooter(ctx: Ctx, rid: string): TextStory | null {
  const rel = ctx.rels[rid];
  if (!rel) return null;
  const xml = ctx.zip.text(rel.target);
  if (!xml) return null;
  const saveRels = ctx.rels;
  ctx.rels = { ...saveRels, ...readRels(ctx.zip, rel.target) };
  const root = parseXml(xml);
  const paras = readBlocks(ctx, root, false);
  ctx.rels = saveRels;
  return story(paras);
}

export const __test = { readParaProps, bulletChar, sizeName, isEl, local };

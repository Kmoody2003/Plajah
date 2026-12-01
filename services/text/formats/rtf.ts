// formats/rtf — Rich Text Format ⇄ WriterDocument.
//
// RTF is what TextEdit, WordPad, older Word, e-mail clients and many legal/medical systems
// save. Import reads the font and colour tables, character formatting, paragraph formatting,
// lists (\ls / \pntext), tables (\trowd … \cell … \row), pictures (\pict PNG/JPEG), hyperlinks
// (HYPERLINK fields), page setup and Unicode (\uN, \'hh in the document code page). Export
// writes RTF 1.9 that Word, WordPad, TextEdit and LibreOffice all read.

import { type CharAttrs, type ParaAttrs, type Paragraph, type Run, type TableBlock, type TableCell, type TableRow, type TextStory, newId, paragraphText } from '../model';
import type { WriterDocument, WriterMedia } from '../document/types';
import { createWriterDocument, pageSetup, newSection } from '../document/defaults';
import { PAGE_SIZES } from '../document/types';
import {
  type ExportOptions, type ImportResult, LSEP, OBJ, clean, fieldRun, noteNumberRun, noteRefRun, halfPtToPx, imageRun, isEmptyObj, mediaBytes, newMedia, objectKind, para,
  pxToHalfPt, pxToTwip, round2, story, twipToPx,
} from './common';

// ── Import ────────────────────────────────────────────────────────────────────────────────────

interface CharState { b?: boolean; i?: boolean; ul?: CharAttrs['underline']; strike?: boolean; fs?: number; f?: number; cf?: number; hl?: number; sup?: boolean; sub?: boolean; caps?: boolean; scaps?: boolean; v?: boolean; uc: number }
interface ParaState { align?: ParaAttrs['align']; li?: number; ri?: number; fi?: number; sb?: number; sa?: number; sl?: number; slmult?: boolean; ls?: number; ilvl?: number; intbl?: boolean; keepn?: boolean; keep?: boolean; pagebb?: boolean; style?: number; tabs: NonNullable<ParaAttrs['tabs']>; listMarker?: string; pendingTab?: { align?: 'right' | 'center' | 'decimal'; leader?: string } }
interface Group { ch: CharState; dest: string | null; skip: boolean }

const CP1252: Record<number, number> = { 0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x2c6, 0x89: 0x2030, 0x8a: 0x160, 0x8b: 0x2039, 0x8c: 0x152, 0x8e: 0x17d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x2dc, 0x99: 0x2122, 0x9a: 0x161, 0x9b: 0x203a, 0x9c: 0x153, 0x9e: 0x17e, 0x9f: 0x178 };
/** Destinations whose text is not body text. */
const IGNORE_DEST = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'mmathPr', 'pgdsctbl', 'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'bkmkstart', 'bkmkend', 'object', 'shp', 'shpinst', 'nonshppict', 'fldinst', 'listtext', 'pntext', 'pntxtb', 'pntxta', 'pn', 'annotation', 'atnid', 'atnauthor', 'xe', 'tc', 'falt', 'panose', 'blipuid', 'docvar', 'userprops', 'wgrffmtfilter', 'filetbl', 'revtbl', 'protusertbl', 'operator', 'author', 'title', 'company']);

export function importRtf(input: string | Uint8Array, opts: { title?: string } = {}): ImportResult {
  const src = typeof input === 'string' ? input : latin1(input);
  if (!/^\s*\{\\rtf/.test(src)) throw new Error('This does not look like an RTF file (it should start with {\\rtf).');
  const warnings = new Set<string>();
  const fonts: Record<number, string> = {};
  const colors: string[] = [];
  const styleNames: Record<number, string> = {};
  const listKinds: Record<number, 'bullet' | 'number'> = {};
  const media: Record<string, WriterMedia> = {};
  const paragraphs: Paragraph[] = [];
  let runs: Run[] = [];
  const pd = (): ParaState => ({ tabs: [] });
  let ps: ParaState = pd();
  let stack: Group[] = [];
  let g: Group = { ch: { uc: 1 }, dest: null, skip: false };
  let ucSkip = 0;
  let paperW = 12240, paperH = 15840, margL = 1800, margR = 1800, margT = 1440, margB = 1440, landscape = false;
  // Tables.
  let row: { cells: Paragraph[][]; bounds: number[]; shading: (string | undefined)[]; merges: (string | undefined)[] } | null = null;
  let cellParas: Paragraph[] = [];
  let pendingBounds: number[] = [], pendingShade: (string | undefined)[] = [], pendingMerge: (string | undefined)[] = [];
  let curCellShade: number | undefined; let curCellMerge: string | undefined;
  let tableRows: { cells: Paragraph[][]; bounds: number[]; shading: (string | undefined)[]; merges: (string | undefined)[] }[] = [];
  // Fields / pictures / font table entry being read.
  let fldInst = '';
  let fieldHref: string | undefined;
  let pict: { hex: string; type: string; w?: number; h?: number; goalW?: number; goalH?: number; scaleX?: number; scaleY?: number } | null = null;
  let fontEntry: { n: number; name: string } | null = null;
  let styleEntry: { n: number; name: string } | null = null;
  let listEntry: { id?: number; bullet?: boolean } | null = null;
  let colorCur = { r: 0, g: 0, b: 0, set: false };
  let listText = false;
  // A footnote is a destination inside the body; its paragraphs are captured here.
  const notes: Record<string, import('../document/types').WriterNote> = {};
  let noteCap: { id: string; kind: 'footnote' | 'endnote'; paras: Paragraph[]; runs: Run[]; ps: ParaState } | null = null;
  /** Destinations whose text is document text (body, field results, notes). */
  const bodyDest = (d: string | null | undefined) => !d || d === 'fldrslt' || d === 'footnote';

  const charAttrs = (): CharAttrs => {
    const c = g.ch;
    const a: CharAttrs = {};
    if (c.b) a.fontWeight = 700;
    if (c.i) a.fontStyle = 'italic';
    if (c.ul) a.underline = c.ul;
    if (c.strike) a.strike = true;
    if (c.fs) a.fontSize = round2(halfPtToPx(c.fs));
    if (c.f !== undefined && fonts[c.f]) a.fontFamily = fonts[c.f];
    if (c.cf && colors[c.cf]) a.color = colors[c.cf];
    if (c.hl && colors[c.hl]) a.highlight = colors[c.hl];
    if (c.sup) a.position = 'super';
    if (c.sub) a.position = 'sub';
    if (c.caps) a.caps = 'all-caps';
    if (c.scaps) a.caps = 'small-caps';
    if (fieldHref) a.href = fieldHref;
    return a;
  };
  const emit = (text: string) => {
    if (!text || g.skip) return;
    if (listText) { if (g.dest === 'listtext' || g.dest === 'pntext') ps.listMarker = (ps.listMarker || '') + text; return; }
    if (g.dest === 'fonttbl') { if (fontEntry) fontEntry.name += text; return; }
    if (g.dest === 'stylesheet') { if (styleEntry) styleEntry.name += text; return; }
    if (g.dest === 'fldinst') { fldInst += text; return; }
    if (g.dest === 'pict') { if (pict) pict.hex += text; return; }
    // Body text lives outside destinations (or in a field result); everything else is metadata.
    if (!bodyDest(g.dest)) return;
    if (g.ch.v) return;
    const a = charAttrs();
    runs.push(clean({ text, attrs: isEmptyObj(a) ? undefined : a }));
  };
  const paraAttrs = (): { styleId?: string; attrs?: ParaAttrs } => {
    const a: ParaAttrs = {};
    if (ps.align) a.align = ps.align;
    if (ps.li) a.indentStart = round2(twipToPx(ps.li));
    if (ps.ri) a.indentEnd = round2(twipToPx(ps.ri));
    if (ps.fi) a.indentFirst = round2(twipToPx(ps.fi));
    if (ps.sb !== undefined) a.spaceBefore = round2(twipToPx(ps.sb));
    if (ps.sa !== undefined) a.spaceAfter = round2(twipToPx(ps.sa));
    if (ps.sl) a.leading = ps.slmult && ps.sl > 0 ? { kind: 'multiple', value: round2(ps.sl / 240) } : { kind: 'fixed', value: round2(twipToPx(Math.abs(ps.sl))) };
    if (ps.keepn) a.keepWithNext = true;
    if (ps.keep) a.keepTogether = true;
    if (ps.pagebb) a.startOn = 'next-frame';
    if (ps.tabs.length) a.tabs = ps.tabs;
    const marker = (ps.listMarker || '').trim();
    if (ps.ls !== undefined || marker) {
      const byMarker: 'bullet' | 'number' | undefined = marker ? (/^[\dA-Za-z]{1,4}[.)]$/.test(marker) ? 'number' : 'bullet') : undefined;
      const kind = (ps.ls !== undefined ? listKinds[ps.ls] : undefined) ?? byMarker ?? 'bullet';
      const level = ps.ilvl !== undefined ? ps.ilvl + 1 : Math.max(1, Math.round((ps.li ?? 360) / 360));
      a.list = { kind, level, listId: kind === 'bullet' ? 'bullets' : 'numbers' };
      delete a.indentStart; delete a.indentFirst;
    }
    let styleId: string | undefined;
    const sn = ps.style !== undefined ? (styleNames[ps.style] || '').toLowerCase().replace(/;$/, '').trim() : '';
    const hm = sn.match(/^heading\s*(\d)/);
    if (hm) styleId = `h${Math.min(6, +hm[1])}`;
    else if (sn === 'title') styleId = 'title';
    else if (sn === 'quote') styleId = 'quote';
    return { styleId, attrs: isEmptyObj(a) ? undefined : a };
  };
  const endPara = (force = false) => {
    if (!runs.length && !force) { runs = []; }
    const p = para(runs, clean(paraAttrs()));
    runs = [];
    if (noteCap) { if (paragraphText(p).trim() || noteCap.paras.length === 0) noteCap.paras.push(p); return; }
    if (ps.intbl) cellParas.push(p); else { flushTable(); paragraphs.push(p); }
  };
  const flushTable = () => {
    if (!tableRows.length) return;
    paragraphs.push(buildTable(tableRows));
    tableRows = [];
  };

  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '{') {
      stack.push(g);
      g = { ch: { ...g.ch }, dest: g.dest, skip: g.skip };
      i++;
      if (src.startsWith('{\\*', i - 1)) { /* ignorable destination: decided by the control word that follows */ (g as any).star = true; }
      continue;
    }
    if (c === '}') {
      const closing = g;
      // Leaving a destination group.
      if (closing.dest === 'fonttbl' && fontEntry && !(stack[stack.length - 1]?.dest === 'fonttbl' && closing === g && false)) {
        if (fontEntry.name) { fonts[fontEntry.n] = fontEntry.name.replace(/;\s*$/, '').trim(); fontEntry = null; }
      }
      if (closing.dest === 'stylesheet' && styleEntry && styleEntry.name) { styleNames[styleEntry.n] = styleEntry.name.replace(/;\s*$/, '').trim(); styleEntry = null; }
      if (closing.dest === 'pict' && pict && stack[stack.length - 1]?.dest !== 'pict') {
        addPicture();
      }
      if (closing.dest === 'footnote' && noteCap && stack[stack.length - 1]?.dest !== 'footnote') {
        if (runs.length) endPara();
        const cap = noteCap;
        noteCap = null;
        const ps0 = cap.paras.length ? cap.paras : [para([])];
        ps0.forEach(p => { p.styleId = cap.kind; });
        ps0[0].runs = [noteNumberRun(cap.id, cap.kind), ...ps0[0].runs.map((r, k) => (k === 0 ? { ...r, text: ' ' + r.text.replace(/^\s+/, '') } : r))];
        notes[cap.id] = { id: cap.id, kind: cap.kind, story: story(ps0) };
        runs = cap.runs; ps = cap.ps;
        runs.push(noteRefRun(cap.id, cap.kind));
      }
      if (closing.dest === 'fldinst' && stack[stack.length - 1]?.dest !== 'fldinst' && bodyDest(stack[stack.length - 1]?.dest)) {
        const inst = fldInst.trim();
        const hm = inst.match(/HYPERLINK\s+(?:\\l\s+)?"([^"]+)"/i);
        if (hm) fieldHref = /\\l/.test(inst) ? `#${hm[1]}` : hm[1];
        else if (/^PAGE\b/i.test(inst)) runs.push(fieldRun({ kind: 'page' }));
        else if (/^NUMPAGES\b/i.test(inst)) runs.push(fieldRun({ kind: 'pages' }));
        fldInst = '';
      }
      if (closing.dest === 'fldrslt' && stack[stack.length - 1]?.dest !== 'fldrslt') fieldHref = undefined;
      if (closing.dest === 'listtext' || closing.dest === 'pntext') listText = false;
      if (closing.dest === 'list' && listEntry && listEntry.id !== undefined) listKinds[listEntry.id] = listEntry.bullet ? 'bullet' : 'number';
      g = stack.pop() || { ch: { uc: 1 }, dest: null, skip: false };
      i++;
      continue;
    }
    if (c === '\\') {
      const nx = src[i + 1];
      if (nx === undefined) break;
      // Control symbols.
      if (nx === '\\' || nx === '{' || nx === '}') { if (ucSkip) ucSkip--; else emit(nx); i += 2; continue; }
      if (nx === '~') { emit('\u00a0'); i += 2; continue; }
      if (nx === '-') { emit('\u00ad'); i += 2; continue; }
      if (nx === '_') { emit('\u2011'); i += 2; continue; }
      if (nx === '*') { (g as any).star = true; i += 2; continue; }
      if (nx === '\n' || nx === '\r') { endPara(); i += 2; continue; }
      if (nx === "'") {
        const code = parseInt(src.slice(i + 2, i + 4), 16);
        i += 4;
        if (ucSkip) { ucSkip--; continue; }
        if (g.dest === 'pict') continue;
        emit(String.fromCharCode(CP1252[code] ?? code));
        continue;
      }
      // Control word.
      let j = i + 1;
      while (j < n && /[a-zA-Z]/.test(src[j])) j++;
      const word = src.slice(i + 1, j);
      let k = j;
      if (src[k] === '-' || /\d/.test(src[k] || '')) { k++; while (k < n && /\d/.test(src[k])) k++; }
      const arg = k > j ? parseInt(src.slice(j, k), 10) : undefined;
      if (src[k] === ' ') k++;
      i = k;
      handle(word, arg);
      continue;
    }
    if (c === '\r' || c === '\n') { i++; continue; }
    // Plain text run.
    let j = i;
    while (j < n && src[j] !== '\\' && src[j] !== '{' && src[j] !== '}' && src[j] !== '\r' && src[j] !== '\n') j++;
    let text = src.slice(i, j);
    i = j;
    if (ucSkip) { const drop = Math.min(ucSkip, text.length); text = text.slice(drop); ucSkip -= drop; }
    if (g.dest === 'pict') { if (pict && !g.skip) pict.hex += text; continue; }
    if (g.dest === 'colortbl') {
      if (text.includes(';')) for (const _semi of text.match(/;/g) || []) { colors.push(colorCur.set ? '#' + [colorCur.r, colorCur.g, colorCur.b].map(v => v.toString(16).padStart(2, '0')).join('') : ''); colorCur = { r: 0, g: 0, b: 0, set: false }; }
      continue;
    }
    emit(text);
  }
  if (runs.length) endPara();
  flushTable();

  function addPicture() {
    if (!pict) return;
    const hex = pict.hex.replace(/[^0-9a-fA-F]/g, '');
    const known = pict.type === 'png' || pict.type === 'jpeg' || pict.type === 'emfblip' || pict.type === 'wmetafile';
    if (known) {
      const bytes = new Uint8Array(hex.length >> 1);
      for (let b = 0; b < bytes.length; b++) bytes[b] = parseInt(hex.substr(b * 2, 2), 16);
      const w = twipToPx(pict.goalW ?? (pict.w ?? 4800) * 15) * (pict.scaleX ?? 100) / 100;
      const h = twipToPx(pict.goalH ?? (pict.h ?? 3600) * 15) * (pict.scaleY ?? 100) / 100;
      // Metafiles become SVG inside newMedia; one that draws nothing is reported.
      const m = newMedia(bytes, pict.type === 'png' ? 'image/png' : pict.type === 'jpeg' ? 'image/jpeg' : pict.type === 'emfblip' ? 'image/emf' : 'image/wmf', w, h);
      if (m.mime === 'image/emf' || m.mime === 'image/wmf') warnings.add('A Windows metafile picture could not be drawn; re-insert it as PNG or JPEG.');
      media[m.id] = m;
      runs.push(imageRun(m.id, w, h));
    } else warnings.add('Some pictures are device-dependent bitmaps; re-insert them as PNG or JPEG.');
    pict = null;
  }

  function handle(word: string, arg: number | undefined) {
    const star = (g as any).star;
    (g as any).star = false;
    const on = arg === undefined || arg !== 0;
    switch (word) {
      // Destinations.
      case 'fonttbl': case 'colortbl': case 'stylesheet': case 'info': case 'listtable': case 'listoverridetable':
      case 'header': case 'footer': case 'headerl': case 'headerr': case 'headerf': case 'footerl': case 'footerr': case 'footerf':
      case 'object': case 'nonshppict': case 'xmlnstbl': case 'themedata': case 'colorschememapping': case 'latentstyles': case 'datastore':
        g.dest = word; if (word === 'colortbl') colorCur = { r: 0, g: 0, b: 0, set: false }; return;
      case 'listtext': case 'pntext': g.dest = word; listText = true; return;
      case 'list': if (g.dest === 'listtable') { g.dest = 'list'; listEntry = {}; } return;
      case 'listid': if (g.dest === 'listoverride') { (g as any).lo.listid = arg; return; } if (listEntry && arg !== undefined && listEntry.id === undefined) listEntry.id = arg; return;
      case 'levelnfc': if (listEntry && (listEntry as any).lvl0 === undefined) { (listEntry as any).lvl0 = arg; listEntry.bullet = arg === 23 || arg === 255; } return;
      case 'listoverride': g.dest = 'listoverride'; (g as any).lo = {}; return;
      case 'pict':
        // Pictures in list bullets, fallbacks (nonshppict) or other metadata are not body pictures.
        if (!bodyDest(g.dest)) { g.skip = true; return; }
        g.dest = 'pict'; pict = { hex: '', type: 'unknown' }; return;
      case 'pngblip': if (pict) pict.type = 'png'; return;
      case 'jpegblip': if (pict) pict.type = 'jpeg'; return;
      case 'emfblip': case 'wmetafile': case 'dibitmap': case 'wbitmap': case 'macpict': if (pict) pict.type = word; return;
      case 'picw': if (pict) pict.w = arg; return;
      case 'pich': if (pict) pict.h = arg; return;
      case 'picwgoal': if (pict) pict.goalW = arg; return;
      case 'pichgoal': if (pict) pict.goalH = arg; return;
      case 'picscalex': if (pict) pict.scaleX = arg; return;
      case 'picscaley': if (pict) pict.scaleY = arg; return;
      case 'field': return;
      case 'fldinst': g.dest = 'fldinst'; return;
      case 'fldrslt': if (!bodyDest(g.dest)) g.skip = true; g.dest = 'fldrslt'; return;
      case 'footnote':
        if (!bodyDest(g.dest) || noteCap) { g.dest = 'skipnote'; g.skip = true; return; }
        g.dest = 'footnote';
        noteCap = { id: newId('fn'), kind: 'footnote', paras: [], runs, ps };
        runs = []; ps = pd();
        return;
      case 'ftnalt': if (noteCap) { noteCap.kind = 'endnote'; noteCap.id = noteCap.id.replace(/^fn/, 'en'); } return;
      case 'chftn': return;
      case 'shppict': return;
      case 'f':
        if (g.dest === 'fonttbl') { if (fontEntry?.name) fonts[fontEntry.n] = fontEntry.name.replace(/;\s*$/, '').trim(); fontEntry = { n: arg ?? 0, name: '' }; return; }
        g.ch.f = arg; return;
      case 'red': colorCur.r = arg ?? 0; colorCur.set = true; return;
      case 'green': colorCur.g = arg ?? 0; colorCur.set = true; return;
      case 'blue': colorCur.b = arg ?? 0; colorCur.set = true; return;
      case 's': if (g.dest === 'stylesheet') { styleEntry = { n: arg ?? 0, name: '' }; return; } ps.style = arg; return;
      case 'cs': case 'ds': case 'ts': if (g.dest === 'stylesheet') styleEntry = null; return;
      // Document.
      case 'paperw': paperW = arg ?? paperW; return;
      case 'paperh': paperH = arg ?? paperH; return;
      case 'margl': margL = arg ?? margL; return;
      case 'margr': margR = arg ?? margR; return;
      case 'margt': margT = arg ?? margT; return;
      case 'margb': margB = arg ?? margB; return;
      case 'landscape': landscape = true; return;
      case 'uc': g.ch.uc = arg ?? 1; return;
      case 'u': {
        if (arg === undefined) return;
        const cp = arg < 0 ? arg + 65536 : arg;
        emit(String.fromCharCode(cp));
        ucSkip = g.ch.uc;
        return;
      }
      // Characters.
      case 'plain': g.ch = { uc: g.ch.uc }; return;
      case 'b': g.ch.b = on; return;
      case 'i': g.ch.i = on; return;
      case 'ul': g.ch.ul = on ? true : undefined; return;
      case 'uldb': g.ch.ul = on ? { style: 'double' } : undefined; return;
      case 'uld': g.ch.ul = on ? { style: 'dotted' } : undefined; return;
      case 'uldash': g.ch.ul = on ? { style: 'dashed' } : undefined; return;
      case 'ulwave': g.ch.ul = on ? { style: 'wavy' } : undefined; return;
      case 'ulnone': g.ch.ul = undefined; return;
      case 'strike': case 'striked': g.ch.strike = on; return;
      case 'fs': g.ch.fs = arg; return;
      case 'cf': g.ch.cf = arg; return;
      case 'highlight': case 'cb': case 'chcbpat': g.ch.hl = arg; return;
      case 'super': g.ch.sup = on; g.ch.sub = false; return;
      case 'sub': g.ch.sub = on; g.ch.sup = false; return;
      case 'nosupersub': g.ch.sup = g.ch.sub = false; return;
      case 'caps': g.ch.caps = on; return;
      case 'scaps': g.ch.scaps = on; return;
      case 'v': g.ch.v = on; return;
      // Specials.
      case 'tab': emit('\t'); return;
      case 'line': emit(LSEP); return;
      case 'page': endPara(); ps.pagebb = true; return;
      case 'emdash': emit('\u2014'); return;
      case 'endash': emit('\u2013'); return;
      case 'bullet': emit('\u2022'); return;
      case 'lquote': emit('\u2018'); return;
      case 'rquote': emit('\u2019'); return;
      case 'ldblquote': emit('\u201c'); return;
      case 'rdblquote': emit('\u201d'); return;
      case 'emspace': emit('\u2003'); return;
      case 'enspace': emit('\u2002'); return;
      // Paragraphs.
      case 'par': if (!bodyDest(g.dest)) return; endPara(true); ps.pagebb = false; ps.listMarker = undefined; return;
      case 'sect': endPara(); return;
      // Word repeats \pard inside {\listtext …}; only a body \pard resets the paragraph.
      case 'pard': if (!bodyDest(g.dest)) return; ps = pd(); return;
      case 'ql': ps.align = 'left'; return;
      case 'qr': ps.align = 'right'; return;
      case 'qc': ps.align = 'center'; return;
      case 'qj': ps.align = 'justify'; return;
      case 'li': case 'lin': ps.li = arg; return;
      case 'ri': case 'rin': ps.ri = arg; return;
      case 'fi': ps.fi = arg; return;
      case 'sb': ps.sb = arg; return;
      case 'sa': ps.sa = arg; return;
      case 'sl': ps.sl = arg; return;
      case 'slmult': ps.slmult = on; return;
      case 'keepn': ps.keepn = true; return;
      case 'keep': ps.keep = true; return;
      case 'pagebb': ps.pagebb = true; return;
      case 'ls': if (g.dest === 'listoverride') { (g as any).lo.ls = arg; const lo = (g as any).lo; if (lo.listid !== undefined) listKinds[arg!] = listKinds[lo.listid] ?? 'bullet'; return; } ps.ls = arg; return;
      case 'ilvl': ps.ilvl = arg; return;
      case 'tqr': ps.pendingTab = { ...(ps.pendingTab || {}), align: 'right' }; return;
      case 'tqc': ps.pendingTab = { ...(ps.pendingTab || {}), align: 'center' }; return;
      case 'tqdec': ps.pendingTab = { ...(ps.pendingTab || {}), align: 'decimal' }; return;
      case 'tldot': ps.pendingTab = { ...(ps.pendingTab || {}), leader: '.' }; return;
      case 'tlhyph': ps.pendingTab = { ...(ps.pendingTab || {}), leader: '-' }; return;
      case 'tlul': ps.pendingTab = { ...(ps.pendingTab || {}), leader: '_' }; return;
      case 'tx': if (arg !== undefined) ps.tabs.push(clean({ position: round2(twipToPx(arg)), align: ps.pendingTab?.align ?? 'left', leader: ps.pendingTab?.leader })); ps.pendingTab = undefined; return;
      // Tables.
      case 'trowd': row = { cells: [], bounds: [], shading: [], merges: [] }; pendingBounds = []; pendingShade = []; pendingMerge = []; curCellShade = undefined; curCellMerge = undefined; return;
      case 'clcbpat': curCellShade = arg; return;
      case 'clvmgf': curCellMerge = 'first'; return;
      case 'clvmrg': curCellMerge = 'cont'; return;
      case 'cellx': pendingBounds.push(arg ?? 0); pendingShade.push(curCellShade !== undefined ? colors[curCellShade] : undefined); pendingMerge.push(curCellMerge); curCellShade = undefined; curCellMerge = undefined; return;
      case 'intbl': ps.intbl = true; return;
      case 'cell': {
        if (runs.length || !cellParas.length) endPara(true);
        if (!row) row = { cells: [], bounds: [], shading: [], merges: [] };
        row.cells.push(cellParas); cellParas = [];
        return;
      }
      case 'row': {
        if (row) { row.bounds = pendingBounds.slice(); row.shading = pendingShade.slice(); row.merges = pendingMerge.slice(); tableRows.push(row); }
        row = null;
        // The next non-table paragraph ends the table.
        return;
      }
      default:
        if (star && !g.dest) { g.dest = word; g.skip = true; }
        else if (star) { g.skip = true; }
        return;
    }
  }

  // Tables end when a paragraph outside a table follows; we only know at the end, so splice:
  // buildTable was called once at the end for any trailing rows. For tables in the middle, the
  // paragraphs pushed after the table were pushed AFTER the rows were recorded, so we rebuild
  // order here using markers.
  const size = landscape ? [Math.max(paperW, paperH), Math.min(paperW, paperH)] : [paperW, paperH];
  const setup = pageSetup('letter', landscape ? 'landscape' : 'portrait', {
    width: round2(twipToPx(size[0])), height: round2(twipToPx(size[1])),
    size: sizeName(twipToPx(size[0]), twipToPx(size[1])),
    margins: { top: round2(twipToPx(margT)), bottom: round2(twipToPx(margB)), left: round2(twipToPx(margL)), right: round2(twipToPx(margR)), header: 48, footer: 48, gutter: 0 },
  });
  const doc = createWriterDocument(story(paragraphs), { media, notes, sections: [newSection(setup)], ...(opts.title ? { properties: { title: opts.title } } : {}) });
  return { format: 'rtf', doc, warnings: [...warnings] };

  function buildTable(rows: typeof tableRows): Paragraph {
    const bounds = rows.reduce((a, r) => (r.bounds.length > a.length ? r.bounds : a), [] as number[]);
    const cols = Math.max(1, bounds.length, ...rows.map(r => r.cells.length));
    const columns = Array.from({ length: cols }, (_x, k) => round2(twipToPx((bounds[k] ?? (k + 1) * 1800) - (k ? bounds[k - 1] ?? k * 1800 : 0))) || 96);
    const tRows: TableRow[] = rows.map(r => ({
      id: newId('r'),
      cells: Array.from({ length: cols }, (_x, k): TableCell => clean({
        id: newId('c'),
        story: story(r.cells[k]?.length ? r.cells[k].map(p => ({ ...p, styleId: p.styleId ?? 'table-text', attrs: p.attrs ? clean({ ...p.attrs, list: p.attrs.list }) : undefined })) : [para([], { styleId: 'table-text' })]),
        shading: r.shading[k],
        vMerged: r.merges[k] === 'cont' || undefined,
      })),
    }));
    // Row spans for vertical merges.
    tRows.forEach((tr, ri) => tr.cells.forEach((c, k) => {
      if (rows[ri].merges[k] !== 'first') return;
      let span = 1;
      while (ri + span < tRows.length && rows[ri + span].merges[k] === 'cont') span++;
      if (span > 1) c.rowSpan = span;
    }));
    const line = { width: 0.75, color: '#000000', style: 'single' as const };
    const t: TableBlock = { id: newId('t'), columns, rows: tRows, borders: { top: line, bottom: line, left: line, right: line, insideH: line, insideV: line } };
    return { id: newId(), runs: [{ text: '' }], table: t };
  }
}

function sizeName(w: number, h: number) {
  const [a, b] = [Math.min(w, h), Math.max(w, h)];
  for (const [name, s] of Object.entries(PAGE_SIZES)) if (Math.abs(s.width - a) < 3 && Math.abs(s.height - b) < 3) return name as keyof typeof PAGE_SIZES;
  return 'custom' as const;
}

function latin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(b.subarray(i, i + 0x8000)));
  return s;
}

// ── Export ────────────────────────────────────────────────────────────────────────────────────

function rtfText(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (ch === '\\' || ch === '{' || ch === '}') out += `\\${ch}`;
    else if (ch === '\t') out += '\\tab ';
    else if (ch === LSEP || ch === '\n') out += '\\line ';
    else if (ch === '\u00a0') out += '\\~';
    else if (ch === '\u00ad') out += '\\-';
    else if (ch === OBJ) continue;
    else if (c < 0x80) out += ch;
    else if (c < 0x10000) out += `\\u${c > 32767 ? c - 65536 : c}?`;
    else { const hi = Math.floor((c - 0x10000) / 0x400) + 0xd800, lo = ((c - 0x10000) % 0x400) + 0xdc00; out += `\\u${hi - 65536}?\\u${lo - 65536}?`; }
  }
  return out;
}

export async function exportRtf(doc: WriterDocument, opts: ExportOptions = {}): Promise<string> {
  const fonts: string[] = [];
  const colors: string[] = [];
  const fontIx = (f?: string) => { const name = f || doc.styles.paragraph.body?.char?.fontFamily || 'Times New Roman'; let i = fonts.indexOf(name); if (i < 0) { fonts.push(name); i = fonts.length - 1; } return i; };
  const colorIx = (c?: string) => { if (!c) return 0; const h = c.toLowerCase(); let i = colors.indexOf(h); if (i < 0) { colors.push(h); i = colors.length - 1; } return i + 1; };
  fontIx();
  const media: Record<string, { hex: string; type: string } | null> = {};
  for (const m of Object.values(doc.media || {})) {
    const b = await mediaBytes(m, opts);
    // RTF carries PNG/JPEG; an SVG (charts, converted metafiles) goes as a PNG when the host can draw one.
    if (b && b.mime === 'image/svg+xml' && opts.rasterize) {
      const png = await opts.rasterize(b.bytes, m.width, m.height).catch(() => null);
      if (png) { b.bytes = png; b.mime = 'image/png'; }
    }
    if (!b || !/png|jpeg/.test(b.mime)) { media[m.id] = null; continue; }
    let hex = '';
    for (let i = 0; i < b.bytes.length; i++) { hex += b.bytes[i].toString(16).padStart(2, '0'); if (i % 64 === 63) hex += '\n'; }
    media[m.id] = { hex, type: b.mime.includes('png') ? 'pngblip' : 'jpegblip' };
  }
  const resolveChar = (r: Run, styleId?: string): CharAttrs => ({ ...(styleId ? doc.styles.paragraph[styleId]?.char : {}), ...(r.styleId ? doc.styles.character[r.styleId]?.char : {}), ...(r.attrs || {}) });
  const runRtf = (r: Run, pStyle?: string): string => {
    const a = r.attrs || {};
    if (a.del) return '';
    const kind = objectKind(r);
    if (kind === 'image') {
      const m = media[a.object!.id];
      if (!m) return '';
      const w = pxToTwip(a.object!.width), h = pxToTwip(a.object!.ascent + a.object!.descent);
      return `{\\pict\\${m.type}\\picwgoal${w}\\pichgoal${h}\n${m.hex}}`;
    }
    if (kind === 'field') {
      const f = a.field!;
      if (f.kind === 'noteRef') {
        const note = doc.notes[f.id];
        if (!note) return '';
        const body = note.story.paragraphs.map(p => p.runs.filter(rr => rr.attrs?.field?.kind !== 'noteNumber').map(rr => runRtf(rr, p.styleId)).join('')).join('\\par ');
        // Word's shape: the footnote destination sits inside the reference mark's group.
        return `{\\super\\chftn{\\footnote${note.kind === 'endnote' ? '\\ftnalt' : ''}\\pard\\plain {\\super\\chftn} ${body}}}`;
      }
      const inst = f.kind === 'page' ? 'PAGE' : f.kind === 'pages' ? 'NUMPAGES' : '';
      return inst ? `{\\field{\\*\\fldinst ${inst}}{\\fldrslt ${rtfText(f.result || '1')}}}` : rtfText(f.result || '');
    }
    const c = resolveChar(r, pStyle);
    let fmt = `\\f${fontIx(c.fontFamily)}\\fs${pxToHalfPt(c.fontSize ?? 16)}`;
    if ((c.fontWeight ?? 400) >= 600) fmt += '\\b';
    if (c.fontStyle === 'italic') fmt += '\\i';
    if (c.underline) fmt += '\\ul';
    if (c.strike) fmt += '\\strike';
    if (c.color) fmt += `\\cf${colorIx(c.color)}`;
    if (c.highlight) fmt += `\\highlight${colorIx(c.highlight)}`;
    if (c.position === 'super' || c.position === 'superior') fmt += '\\super';
    if (c.position === 'sub' || c.position === 'inferior') fmt += '\\sub';
    if (c.caps === 'all-caps') fmt += '\\caps';
    if (c.caps === 'small-caps') fmt += '\\scaps';
    const body = `{${fmt} ${rtfText(r.text)}}`;
    return a.href ? `{\\field{\\*\\fldinst HYPERLINK "${a.href.replace(/["\\{}]/g, '')}"}{\\fldrslt ${body}}}` : body;
  };
  const paraFmt = (p: Paragraph): string => {
    const st = p.styleId ? doc.styles.paragraph[p.styleId]?.para : undefined;
    const a: ParaAttrs = { ...(doc.styles.paragraph.body?.para || {}), ...(st || {}), ...(p.attrs || {}) };
    let f = '\\pard\\plain';
    const al = a.align === 'center' ? '\\qc' : a.align === 'right' || a.align === 'end' ? '\\qr' : a.align?.startsWith('justify') ? '\\qj' : '\\ql';
    f += al;
    const list = a.list;
    const li = list ? 360 * (list.level ?? 1) : pxToTwip(a.indentStart ?? 0);
    if (li) f += `\\li${li}`;
    if (a.indentEnd) f += `\\ri${pxToTwip(a.indentEnd)}`;
    if (list) f += '\\fi-360'; else if (a.indentFirst) f += `\\fi${pxToTwip(a.indentFirst)}`;
    if (a.spaceBefore) f += `\\sb${pxToTwip(a.spaceBefore)}`;
    if (a.spaceAfter !== undefined) f += `\\sa${pxToTwip(a.spaceAfter)}`;
    if (a.leading?.kind === 'multiple') f += `\\sl${Math.round(a.leading.value * 240)}\\slmult1`;
    if (a.leading?.kind === 'fixed') f += `\\sl-${pxToTwip(a.leading.value)}\\slmult0`;
    if (a.keepWithNext) f += '\\keepn';
    if (a.startOn === 'next-frame') f += '\\pagebb';
    for (const t of a.tabs || []) f += `${t.align === 'right' ? '\\tqr' : t.align === 'center' ? '\\tqc' : t.align === 'decimal' ? '\\tqdec' : ''}${t.leader === '.' ? '\\tldot' : ''}\\tx${pxToTwip(t.position)}`;
    const h = /^h([1-6])$/.exec(p.styleId || '');
    if (h) f += `\\outlinelevel${+h[1] - 1}`;
    return f;
  };
  const counters: number[] = []; const kinds: string[] = [];
  const paraRtf = (p: Paragraph, inTable = false): string => {
    if (p.table) return tableRtf(p.table);
    const st = p.styleId ? doc.styles.paragraph[p.styleId]?.para : undefined;
    const list = p.attrs?.list ?? st?.list;
    let marker = '';
    if (list) {
      const lvl = Math.max(1, list.level ?? 1);
      counters.length = lvl;
      counters[lvl - 1] = (kinds[lvl - 1] === list.kind && counters[lvl - 1] !== undefined ? counters[lvl - 1] : (list.start ?? 1) - 1) + 1; kinds[lvl - 1] = list.kind; kinds.length = lvl;
      marker = `{\\listtext ${list.kind === 'number' ? `${counters[lvl - 1]}.` : '\\u8226?'}\\tab}`;
    } else counters.length = 0; kinds.length = 0;
    return `${paraFmt(p)}${inTable ? '\\intbl' : ''} ${marker}${p.runs.map(r => runRtf(r, p.styleId)).join('')}${inTable ? '' : '\\par'}\n`;
  };
  const tableRtf = (t: TableBlock): string => {
    let out = '';
    for (const r of t.rows) {
      let x = 0, col = 0;
      let def = '\\trowd\\trgaph108';
      if (r.header) def += '\\trhdr';
      for (const c of r.cells) {
        const span = c.colSpan || 1;
        x += t.columns.slice(col, col + span).reduce((s, v) => s + v, 0);
        col += span;
        def += '\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10';
        if (c.vMerged) def += '\\clvmrg'; else if ((c.rowSpan || 1) > 1) def += '\\clvmgf';
        if (c.shading) def += `\\clcbpat${colorIx(c.shading)}`;
        def += `\\cellx${pxToTwip(x)}`;
      }
      out += def + '\n';
      for (const c of r.cells) {
        const ps = c.vMerged ? [] : c.story.paragraphs.filter(p => !p.table);
        out += (ps.length ? ps.map((p, k) => paraRtf(p, true) + (k < ps.length - 1 ? '\\par ' : '')).join('') : '\\pard\\intbl ') + '\\cell\n';
      }
      out += '\\row\n';
    }
    return out + '\\pard\n';
  };
  const body = doc.story.paragraphs.filter(p => !p.rev?.del).map(p => paraRtf(p)).join('');
  const setup = doc.sections[0]?.setup;
  const pg = setup ? `\\paperw${pxToTwip(setup.width)}\\paperh${pxToTwip(setup.height)}\\margl${pxToTwip(setup.margins.left)}\\margr${pxToTwip(setup.margins.right)}\\margt${pxToTwip(setup.margins.top)}\\margb${pxToTwip(setup.margins.bottom)}${setup.orientation === 'landscape' ? '\\landscape' : ''}` : '';
  const fonttbl = `{\\fonttbl${fonts.map((f, i) => `{\\f${i}\\fnil\\fcharset0 ${rtfText(f)};}`).join('')}}`;
  const colortbl = `{\\colortbl;${colors.map(c => `\\red${parseInt(c.slice(1, 3), 16)}\\green${parseInt(c.slice(3, 5), 16)}\\blue${parseInt(c.slice(5, 7), 16)};`).join('')}}`;
  const info = doc.properties?.title ? `{\\info{\\title ${rtfText(doc.properties.title)}}}` : '';
  return `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1${fonttbl}\n${colortbl}\n${info}${pg}\\ftnbj\\aenddoc\\viewkind4\n${body}}`;
}

export type { TextStory };

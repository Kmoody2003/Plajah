// formats/html — HTML ⇄ WriterDocument.
//
// Import understands the HTML documents people actually have: Google Docs "Download → Web page"
// (formatting in <style> class rules, lst-kix list classes), Word "Save as Web Page" (MsoNormal,
// mso-list markers), CMS/blog exports, e-mail, and Markdown rendered to HTML. Export writes one
// self-contained, semantic page (headings, real lists, tables, pictures inlined) that opens the
// same everywhere and re-imports losslessly for everything HTML can say.

import { type CharAttrs, type ParaAttrs, type Paragraph, type Run, type TableBlock, type TableCell, type TableRow, type TextStory, newId, paragraphText } from '../model';
import type { WriterDocument, WriterMedia, WriterNote } from '../document/types';
import { createWriterDocument, documentParts, HEADING_LEVEL } from '../document/defaults';
import { type XmlElement, isEl, kids, parseHtml, textOf, escapeXml } from './xml';
import {
  type ExportOptions, type ImportResult, LSEP, clean, cssColor, imageRun, imageSize, isEmptyObj, lengthToPx, mediaBytes, noteNumberRun, noteRefRun, objectKind, para,
  parseDataUrl, round2, story,
} from './common';
import { CANVAS_BRAND } from '../../tela/telaBrand';

// ── CSS ───────────────────────────────────────────────────────────────────────────────────────
type Decls = Record<string, string>;
function parseDecls(s: string | undefined): Decls {
  const out: Decls = {};
  if (!s) return out;
  for (const part of s.split(';')) {
    const c = part.indexOf(':');
    if (c < 0) continue;
    const k = part.slice(0, c).trim().toLowerCase();
    const v = part.slice(c + 1).trim().replace(/\s*!important$/i, '');
    if (k) out[k] = v;
  }
  return out;
}
/** Simple selectors only (tag, .class, tag.class, comma lists): enough for Google Docs and Word. */
function parseStyleSheet(css: string): { sel: string; decls: Decls }[] {
  const out: { sel: string; decls: Decls }[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{([\s\S]*?\})\s*\}/g, '');
  const re = /([^{}]+)\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) {
    const decls = parseDecls(m[2]);
    for (const sel of m[1].split(',')) { const s = sel.trim(); if (/^[a-z0-9]*(\.[\w-]+)?$/i.test(s) && s) out.push({ sel: s.toLowerCase(), decls }); }
  }
  return out;
}

interface Ctx {
  rules: { sel: string; decls: Decls }[];
  media: Record<string, WriterMedia>;
  paragraphs: Paragraph[];
  cur: { runs: Run[]; styleId?: string; attrs: ParaAttrs } | null;
  warnings: Set<string>;
  title?: string;
  notes: Record<string, WriterNote>;
  /** Reference anchors that become note references, and elements already consumed (note bodies). */
  noteRefs: Map<XmlElement, { id: string; kind: 'footnote' | 'endnote' }>;
  skip: Set<XmlElement>;
  /** Characters of a list marker still to drop from the text that follows (Word filtered HTML). */
  stripNext: number;
}

function declsFor(ctx: Ctx, el: XmlElement): Decls {
  const classes = (el.attrs.class || '').toLowerCase().split(/\s+/).filter(Boolean);
  let d: Decls = {};
  for (const r of ctx.rules) {
    const [tag, cls] = r.sel.split('.');
    if (tag && tag !== el.name) continue;
    if (cls && !classes.includes(cls)) continue;
    if (!tag && !cls) continue;
    d = { ...d, ...r.decls };
  }
  return { ...d, ...parseDecls(el.attrs.style) };
}

function charFromCss(d: Decls, base: CharAttrs): CharAttrs {
  const a: CharAttrs = { ...base };
  const fw = d['font-weight'];
  if (fw) a.fontWeight = fw === 'bold' || fw === 'bolder' ? 700 : fw === 'normal' || fw === 'lighter' ? 400 : Number.isFinite(+fw) ? +fw : a.fontWeight;
  if (d['font-style']) a.fontStyle = /italic|oblique/.test(d['font-style']) ? 'italic' : 'normal';
  const deco = d['text-decoration'] || d['text-decoration-line'];
  if (deco) {
    if (/underline/.test(deco)) a.underline = true; else if (/none/.test(deco)) a.underline = undefined;
    if (/line-through/.test(deco)) a.strike = true;
  }
  const col = cssColor(d.color); if (col) a.color = col;
  const bg = cssColor(d['background-color'] || d.background);
  if (bg && bg !== '#ffffff' && bg !== '#000000' || (bg === '#000000' && d['background-color'])) a.highlight = bg;
  const fs = d['font-size'];
  if (fs) { const px = lengthToPx(fs, base.fontSize ?? 16); if (px && px > 2 && px < 400) a.fontSize = round2(px); }
  if (d['font-family']) { const f = d['font-family'].split(',')[0].trim().replace(/^["']|["']$/g, ''); if (f && !/^(inherit|initial)$/.test(f)) a.fontFamily = f; }
  const va = d['vertical-align'];
  if (va === 'super') a.position = 'super'; else if (va === 'sub') a.position = 'sub';
  if (d['text-transform'] === 'uppercase') a.caps = 'all-caps';
  if (/small-caps/.test(d['font-variant'] || '')) a.caps = 'small-caps';
  if (d['letter-spacing'] && a.fontSize) { const px = lengthToPx(d['letter-spacing']); if (px) a.tracking = round2((px / a.fontSize) * 1000); }
  return a;
}

function paraFromCss(d: Decls, base: ParaAttrs): ParaAttrs {
  const a: ParaAttrs = { ...base };
  const ta = d['text-align'];
  if (ta) a.align = ta === 'justify' ? 'justify' : ta === 'center' ? 'center' : ta === 'right' || ta === 'end' ? 'right' : 'left';
  const ml = lengthToPx(d['margin-left'] ?? d['padding-left'] ?? d['margin-inline-start']); if (ml !== undefined && ml > 0 && ml < 600) a.indentStart = round2(ml);
  const ti = lengthToPx(d['text-indent']); if (ti !== undefined && Math.abs(ti) < 400 && ti !== 0) a.indentFirst = round2(ti);
  const mt = lengthToPx(d['margin-top'] ?? d['padding-top']); if (mt !== undefined && mt >= 0 && mt < 200) a.spaceBefore = round2(mt);
  const mb = lengthToPx(d['margin-bottom'] ?? d['padding-bottom']); if (mb !== undefined && mb >= 0 && mb < 200) a.spaceAfter = round2(mb);
  const lh = d['line-height'];
  if (lh) { if (/^[\d.]+$/.test(lh)) a.leading = { kind: 'multiple', value: +lh }; else if (/%$/.test(lh)) a.leading = { kind: 'multiple', value: parseFloat(lh) / 100 }; else { const px = lengthToPx(lh); if (px) a.leading = { kind: 'fixed', value: round2(px) }; } }
  if (d['page-break-before'] === 'always' || d['break-before'] === 'page') a.startOn = 'next-frame';
  if (d.direction === 'rtl') a.direction = 'rtl';
  return a;
}

// ── Import ────────────────────────────────────────────────────────────────────────────────────

const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'table', 'ul', 'ol', 'dl', 'dt', 'dd', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'address', 'hr', 'center', 'body', 'html', 'form', 'fieldset', 'details', 'summary']);
const SKIP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'noscript', 'template', 'iframe', 'object', 'svg', 'math', 'button', 'select', 'input', 'textarea', 'canvas', 'video', 'audio']);

interface Walk { char: CharAttrs; para: ParaAttrs; styleId?: string; lists: { kind: 'bullet' | 'number'; start?: number; format?: NonNullable<ParaAttrs['list']>['format']; level?: number }[]; pre: boolean; /** The list item whose marker the next paragraph takes (later paragraphs in the item only indent). */ li?: { list: NonNullable<ParaAttrs['list']>; used: boolean } }

export function importHtml(html: string, opts: { title?: string } = {}): ImportResult {
  const root = parseHtml(html);
  const styleText = findAll(root, 'style').map(textOf).join('\n');
  const ctx: Ctx = { rules: parseStyleSheet(styleText), media: {}, paragraphs: [], cur: null, warnings: new Set(), notes: {}, noteRefs: new Map(), skip: new Set(), stripNext: 0 };
  const titleEl = findAll(root, 'title')[0];
  const bodyEl = findAll(root, 'body')[0] || root;
  collectNotes(ctx, bodyEl);
  walkChildren(ctx, bodyEl, { char: {}, para: {}, lists: [], pre: false });
  endPara(ctx);
  // Trim leading/trailing empty paragraphs (HTML whitespace noise).
  const ps = ctx.paragraphs;
  while (ps.length > 1 && !ps[0].table && !paragraphText(ps[0]).trim() && !ps[0].runs.some(r => r.attrs?.object)) ps.shift();
  while (ps.length > 1 && !ps[ps.length - 1].table && !paragraphText(ps[ps.length - 1]).trim() && !ps[ps.length - 1].runs.some(r => r.attrs?.object)) ps.pop();
  const title = (titleEl ? textOf(titleEl).trim() : '') || opts.title;
  const doc = createWriterDocument(story(ps), { media: ctx.media, notes: ctx.notes, ...(title ? { properties: { title } } : {}) });
  return { format: 'html', doc, warnings: [...ctx.warnings] };
}

/**
 * Footnotes and endnotes as HTML writes them (Word "Web Page", Google Docs download): a
 * reference link `<a href="#ftn1" name="ftnref1">[1]</a>` and a note at the end that links back
 * (`<a href="#ftnref1" name="ftn1">`). Each back-linked pair becomes a real note; the note text
 * leaves the body.
 */
function collectNotes(ctx: Ctx, body: XmlElement) {
  const parent = new Map<XmlElement, XmlElement>();
  const byKey = new Map<string, XmlElement>();
  const anchors: XmlElement[] = [];
  const index = (el: XmlElement) => {
    for (const c of el.children) {
      if (!isEl(c)) continue;
      parent.set(c, el);
      if (c.attrs.id) byKey.set(c.attrs.id, c);
      if (c.name === 'a') { if (c.attrs.name) byKey.set(c.attrs.name, c); if ((c.attrs.href || '').startsWith('#')) anchors.push(c); }
      index(c);
    }
  };
  index(body);
  const keyOf = (a: XmlElement) => [a.attrs.id, a.attrs.name].filter(Boolean) as string[];
  const containers = new Set<XmlElement>();
  const used = new Set<XmlElement>();
  const contains = (outer: XmlElement, inner: XmlElement) => { for (let p: XmlElement | undefined = inner; p; p = parent.get(p)) if (p === outer) return true; return false; };
  let n = 0;
  for (const ref of anchors) {
    if (used.has(ref)) continue;
    // Comment anchors link both ways too; they are review marks, handled elsewhere.
    if (/msocom/i.test(`${ref.attrs.href} ${ref.attrs.class || ''}`)) continue;
    const target = byKey.get(ref.attrs.href!.slice(1));
    if (!target || target === ref || ctx.skip.has(ref) || containers.has(target)) continue;
    // The target links back to the reference (or sits inside an element that does).
    const back = target.name === 'a' ? target : findAll(target, 'a').find(a => (a.attrs.href || '').startsWith('#'));
    if (!back || !keyOf(ref).includes((back.attrs.href || '').slice(1))) continue;
    // The note's own paragraph(s): the nearest div/li holding the back link, else its paragraph.
    let box: XmlElement | undefined = back;
    let para: XmlElement | undefined;
    while (box && box !== body) {
      if (!para && (box.name === 'p' || box.name === 'li')) para = box;
      if (box.name === 'div' || box.name === 'li') break;
      box = parent.get(box);
    }
    const container = box && box !== body ? box : para;
    // The note must not contain its own reference (that would be the body, not a note).
    if (!container || contains(container, ref)) continue;
    used.add(ref); used.add(back);
    const kind: 'footnote' | 'endnote' = /edn|endnote/i.test(ref.attrs.href || '') ? 'endnote' : 'footnote';
    const id = `${kind === 'footnote' ? 'fn' : 'en'}-h${++n}`;
    const sub: Ctx = { ...ctx, paragraphs: [], cur: null, skip: new Set([...ctx.skip, back]) };
    walkChildren(sub, container, { char: {}, para: {}, lists: [], pre: false, styleId: kind });
    endPara(sub);
    const ps = sub.paragraphs.filter(p => paragraphText(p).trim() || p.runs.some(r => r.attrs?.object));
    if (!ps.length) continue;
    ps[0].runs = [noteNumberRun(id, kind), ...ps[0].runs.map((r, i) => (i === 0 ? { ...r, text: ' ' + r.text.replace(/^[\s\u00a0]+/, '') } : r))];
    ctx.notes[id] = { id, kind, story: story(ps) };
    ctx.noteRefs.set(ref, { id, kind });
    containers.add(container);
    ctx.skip.add(container);
  }
  // The list that held the notes (rule, line break and note boxes) leaves with them.
  for (const c of containers) {
    const p = parent.get(c);
    if (p && p !== body && kids(p).every(k => containers.has(k) || k.name === 'hr' || k.name === 'br' || (k.name === 'p' && !textOf(k).trim()))) ctx.skip.add(p);
  }
}

function findAll(el: XmlElement, name: string, out: XmlElement[] = []): XmlElement[] {
  for (const c of el.children) if (isEl(c)) { if (c.name === name) out.push(c); findAll(c, name, out); }
  return out;
}

function startPara(ctx: Ctx, w: Walk) {
  endPara(ctx);
  const attrs: ParaAttrs = { ...w.para };
  if (w.li && !w.li.used) { attrs.list = w.li.list; w.li.used = true; }
  else if (w.li) attrs.indentStart = 24 * ((w.li.list.level ?? 1) + 1);
  ctx.cur = { runs: [], styleId: w.styleId, attrs };
}
function endPara(ctx: Ctx) {
  const c = ctx.cur;
  if (!c) return;
  ctx.cur = null;
  // Collapse HTML whitespace: runs were added with collapsed spaces; trim the paragraph ends.
  const runs = c.runs;
  if (runs.length) {
    runs[0] = { ...runs[0], text: runs[0].text.replace(/^[ \n]+/, '') };
    const l = runs.length - 1;
    runs[l] = { ...runs[l], text: runs[l].text.replace(/[ \n]+$/, '') };
  }
  const hasContent = runs.some(r => r.text.replace(/\s/g, '').length || r.attrs?.object);
  if (!hasContent && !c.styleId && !c.attrs.list) {
    // An empty <p> is an intentional blank line in most editors (Google Docs, Word): keep one.
    const prev = ctx.paragraphs[ctx.paragraphs.length - 1];
    if (!prev || paragraphText(prev).trim() || prev.table) ctx.paragraphs.push(para([], clean({ attrs: isEmptyObj(clean({ ...c.attrs })) ? undefined : c.attrs })));
    return;
  }
  ctx.paragraphs.push(para(runs, clean({ styleId: c.styleId, attrs: isEmptyObj(clean({ ...c.attrs })) ? undefined : clean({ ...c.attrs }) })));
}
function addText(ctx: Ctx, w: Walk, text: string) {
  if (!text) return;
  let s = text;
  if (ctx.stripNext > 0) { const cut = Math.min(ctx.stripNext, s.length); s = s.slice(cut); ctx.stripNext -= cut; if (!s) return; }
  if (!w.pre) {
    s = s.replace(/[\t\n\r ]+/g, ' ');
    if (!ctx.cur && !s.trim()) return;
  } else s = s.replace(/\r\n?/g, '\n').replace(/\n/g, LSEP);
  if (!ctx.cur) startPara(ctx, w);
  const runs = ctx.cur!.runs;
  // Don't double spaces across run boundaries.
  if (!w.pre && s.startsWith(' ') && (runs.length === 0 || /[ \u2028]$/.test(runs[runs.length - 1].text))) s = s.slice(1);
  if (!s) return;
  runs.push(clean({ text: s, attrs: isEmptyObj(w.char) ? undefined : { ...w.char } }));
}

function walkChildren(ctx: Ctx, el: XmlElement, w: Walk) {
  for (const c of el.children) {
    if (typeof c === 'string') addText(ctx, w, c);
    else walkEl(ctx, c, w);
  }
}

function walkEl(ctx: Ctx, el: XmlElement, w0: Walk) {
  const name = el.name;
  if (SKIP.has(name) || ctx.skip.has(el)) return;
  const note = ctx.noteRefs.get(el);
  if (note) { if (!ctx.cur) startPara(ctx, w0); ctx.cur!.runs.push(noteRefRun(note.id, note.kind)); return; }
  const d = declsFor(ctx, el);
  if (d.display === 'none' || /mso-list:\s*ignore/i.test(el.attrs.style || '')) return;
  if (el.attrs.hidden !== undefined) return;
  // Word's comment anchors ("[KM1]") and comment list are review marks, not document text.
  if (/\bmsocom(anchor|off|txt|reference)\b/i.test(el.attrs.class || '') || /mso-element:\s*comment/i.test(el.attrs.style || '')) return;
  let w: Walk = { ...w0, char: charFromCss(d, w0.char) };

  switch (name) {
    case 'b': case 'strong': w.char = { ...w.char, fontWeight: 700 }; break;
    case 'i': case 'em': case 'cite': case 'dfn': case 'var': w.char = { ...w.char, fontStyle: 'italic' }; break;
    case 'u': case 'ins': w.char = { ...w.char, underline: true }; break;
    case 's': case 'strike': case 'del': w.char = { ...w.char, strike: true }; break;
    case 'sup': w.char = { ...w.char, position: 'super' }; break;
    case 'sub': w.char = { ...w.char, position: 'sub' }; break;
    case 'mark': w.char = { ...w.char, highlight: w.char.highlight || '#ffff00' }; break;
    case 'small': w.char = { ...w.char, fontSize: round2((w.char.fontSize ?? 16) * 0.83) }; break;
    case 'code': case 'kbd': case 'samp': case 'tt': w.char = { ...w.char, fontFamily: 'JetBrains Mono' }; break;
    case 'font': {
      const col = cssColor(el.attrs.color); if (col) w.char = { ...w.char, color: col };
      if (el.attrs.face) w.char = { ...w.char, fontFamily: el.attrs.face.split(',')[0].trim() };
      const sz = +el.attrs.size; if (sz >= 1 && sz <= 7) w.char = { ...w.char, fontSize: [0, 13, 16, 18, 21, 24, 32, 48][sz] };
      break;
    }
    case 'a': {
      const href = el.attrs.href;
      if (href && !/^javascript:/i.test(href)) w.char = { ...w.char, href };
      break;
    }
    case 'br': if (!ctx.cur) startPara(ctx, w); ctx.cur!.runs.push({ text: LSEP, attrs: isEmptyObj(w.char) ? undefined : { ...w.char } }); return;
    case 'img': { addImage(ctx, el, d, w); return; }
    case 'hr': endPara(ctx); ctx.paragraphs.push(para([], { attrs: { border: { color: '#999999', width: 0.75, padding: 0 }, spaceAfter: 8 } })); return;
    case 'table': endPara(ctx); ctx.paragraphs.push(readTable(ctx, el, w)); return;
    default: break;
  }

  if (!BLOCK.has(name)) { walkChildren(ctx, el, w); return; }

  // Block element.
  let styleId = w0.styleId;
  let pAttrs: ParaAttrs = { ...w0.para };
  if (/^h[1-6]$/.test(name)) styleId = name;
  else if (name === 'blockquote') styleId = 'quote';
  else if (name === 'pre') { styleId = 'code'; w = { ...w, pre: true }; }
  else if (name === 'figcaption') styleId = 'caption';
  else if (name === 'center') pAttrs.align = 'center';
  // Word: class MsoTitle / MsoHeading / MsoQuote; Google Docs: class "title"/"subtitle".
  const cls = (el.attrs.class || '').toLowerCase();
  if (/\bmsotitle\b|\btitle\b/.test(cls) && name !== 'span') styleId = 'title';
  else if (/\bmsosubtitle\b|\bsubtitle\b/.test(cls)) styleId = 'subtitle';
  else if (/\bmsoquote\b/.test(cls)) styleId = 'quote';
  pAttrs = paraFromCss(d, name === 'div' || name === 'section' || name === 'article' || name === 'body' || name === 'html' ? {} : pAttrs);
  if (el.attrs.align) pAttrs.align = el.attrs.align === 'center' ? 'center' : el.attrs.align === 'right' ? 'right' : el.attrs.align === 'justify' ? 'justify' : 'left';

  if (name === 'ul' || name === 'ol') {
    endPara(ctx);
    const type = el.attrs.type || d['list-style-type'] || '';
    const format: NonNullable<ParaAttrs['list']>['format'] = /^(a|lower-alpha|lower-latin)$/.test(type) ? 'lower-alpha' : /^(A|upper-alpha|upper-latin)$/.test(type) ? 'upper-alpha' : /^(i|lower-roman)$/.test(type) ? 'lower-roman' : /^(I|upper-roman)$/.test(type) ? 'upper-roman' : undefined;
    // Google Docs flattens nesting: every level is its own <ul class="lst-kix_<id>-<level>">.
    const kix = cls.match(/lst-kix_[\w]+-(\d+)/);
    const lists = [...w0.lists, { kind: (name === 'ol' ? 'number' : 'bullet') as 'number' | 'bullet', start: el.attrs.start ? +el.attrs.start : undefined, format, level: kix ? +kix[1] + 1 : undefined }];
    walkChildren(ctx, el, { ...w, lists, para: {}, styleId: undefined, li: undefined });
    endPara(ctx);
    return;
  }

  let list: ParaAttrs['list'] | undefined;
  if (name === 'li' && w0.lists.length) {
    // Google Docs flattens nesting into classes "lst-kix_<id>-<level>".
    const g = cls.match(/lst-kix_[\w]+-(\d+)/);
    const top = w0.lists[w0.lists.length - 1];
    const level = g ? +g[1] + 1 : top.level ?? w0.lists.length;
    list = clean({ kind: top.kind, level, format: top.format, start: top.start, listId: top.kind === 'bullet' ? 'bullets' : 'numbers' });
    pAttrs = { ...pAttrs, indentStart: undefined };
  }
  // Word HTML lists: <p style="mso-list:l0 level2 lfo1">.
  const mso = (el.attrs.style || '').match(/mso-list:\s*l\d+\s+level(\d)/i);
  if (mso) {
    const marker = findAll(el, 'span').find(s => /mso-list:\s*ignore/i.test(s.attrs.style || ''));
    const mt = marker ? textOf(marker).trim() : '';
    list = { kind: /^[\da-z]{1,4}[.)]/i.test(mt) ? 'number' : 'bullet', level: +mso[1] };
    pAttrs = { ...pAttrs, indentStart: undefined, indentFirst: undefined };
  } else if (/\bmsolist/.test(cls) && name === 'p') {
    // Word "Web Page, Filtered": the marker is plain text ("·", "1.", "a)") followed by spaces.
    const raw = textOf(el);
    const m = raw.match(/^[\s]*([·•o§▪●–—➢-]|\d{1,3}[.)]|[a-zA-Z][.)]|[ivxlIVXL]{1,5}[.)])[\s\u00a0]+/);
    if (m) {
      const ml = lengthToPx(d['margin-left']) ?? 48;
      list = { kind: /^[\da-zA-Z]/.test(m[1]) && m[1].length > 1 ? 'number' : 'bullet', level: Math.max(1, Math.round(ml / 48)) };
      pAttrs = { ...pAttrs, indentStart: undefined, indentFirst: undefined };
      ctx.stripNext = m[0].length;
    }
  }

  if (list) {
    // The item's first paragraph (its own text or a nested <p>) carries the marker.
    endPara(ctx);
    const li = { list, used: false };
    walkChildren(ctx, el, { ...w, styleId, para: pAttrs, li });
    if (!li.used) { startPara(ctx, { ...w, styleId, para: pAttrs, li }); }
    endPara(ctx);
    return;
  }
  const nextW: Walk = { ...w, styleId, para: pAttrs };
  // Wrappers (div, section, body…) start a paragraph only when text arrives, so nesting never
  // produces blank lines; real paragraphs (p, h1, pre…) exist even when empty.
  const wrapper = /^(div|section|article|body|html|main|header|footer|aside|nav|figure|form|fieldset|details|dl|center|address)$/.test(name);
  endPara(ctx);
  if (!wrapper) startPara(ctx, nextW);
  walkChildren(ctx, el, nextW);
  endPara(ctx);
}

function addImage(ctx: Ctx, el: XmlElement, d: Decls, w: Walk) {
  const src = el.attrs.src || '';
  if (!src) return;
  let width = lengthToPx(el.attrs.width) ?? lengthToPx(d.width);
  let height = lengthToPx(el.attrs.height) ?? lengthToPx(d.height);
  const data = src.startsWith('data:') ? parseDataUrl(src) : null;
  if (data && (!width || !height)) {
    const sz = imageSize(data.bytes);
    if (sz) { if (!width && !height) { width = sz.width; height = sz.height; } else if (!height) height = (width! * sz.height) / sz.width; else width = (height * sz.width) / sz.height; }
  }
  width = width || 320; height = height || 240;
  if (width > 624) { height = (height * 624) / width; width = 624; }
  if (!data && !/^https?:/i.test(src) && !src.startsWith('blob:')) { ctx.warnings.add('Pictures with relative paths could not be found; save the page as a single file (MHTML/"complete") or import a .docx.'); return; }
  const id = newId('m');
  ctx.media[id] = clean({ id, src, width: round2(width), height: round2(height), alt: el.attrs.alt || undefined, mime: data?.mime });
  if (!ctx.cur) startPara(ctx, w);
  ctx.cur!.runs.push(imageRun(id, width, height, w.char.href ? { href: w.char.href } : {}));
}

function readTable(ctx: Ctx, t: XmlElement, w: Walk): Paragraph {
  const trs: XmlElement[] = [];
  const collect = (el: XmlElement) => { for (const c of kids(el)) { if (c.name === 'tr') trs.push(c); else if (c.name === 'thead' || c.name === 'tbody' || c.name === 'tfoot') collect(c); } };
  collect(t);
  const headerRows = new Set(kids(t).filter(c => c.name === 'thead').flatMap(h => kids(h, 'tr')));
  // Occupancy grid for rowspan/colspan.
  const occ: boolean[][] = [];
  type Placed = { r: number; c: number; cs: number; rs: number; el: XmlElement };
  const placed: Placed[] = [];
  trs.forEach((tr, r) => {
    occ[r] = occ[r] || [];
    let c = 0;
    for (const td of kids(tr).filter(x => x.name === 'td' || x.name === 'th')) {
      while (occ[r][c]) c++;
      const cs = Math.max(1, Math.min(50, +(td.attrs.colspan || 1) || 1));
      const rs = Math.max(1, Math.min(500, +(td.attrs.rowspan || 1) || 1));
      for (let i = 0; i < rs; i++) { occ[r + i] = occ[r + i] || []; for (let k = 0; k < cs; k++) occ[r + i][c + k] = true; }
      placed.push({ r, c, cs, rs: Math.min(rs, trs.length - r), el: td });
      c += cs;
    }
  });
  const cols = Math.max(1, ...occ.map(row => row.length));
  // Column widths: <col width>, first row cell widths, else even over 6.5in.
  const total = Math.min(624, lengthToPx(t.attrs.width) ?? lengthToPx(parseDecls(t.attrs.style).width) ?? 624);
  const widths: (number | undefined)[] = Array(cols).fill(undefined);
  for (const p of placed.filter(p => p.r === 0 && p.cs === 1)) widths[p.c] = lengthToPx(p.el.attrs.width) ?? lengthToPx(parseDecls(p.el.attrs.style).width);
  const known = widths.reduce<number>((s, v) => s + (v || 0), 0);
  const unknown = widths.filter(v => !v).length;
  const rest = unknown ? Math.max(40 * unknown, total - known) / unknown : 0;
  let columns = widths.map(v => round2(v || rest));
  const sum = columns.reduce((s, v) => s + v, 0);
  if (sum > 624) columns = columns.map(v => round2((v * 624) / sum));

  const rows: TableRow[] = trs.map((tr, r) => {
    const cells: TableCell[] = [];
    let c = 0;
    while (c < cols) {
      const p = placed.find(x => x.r === r && x.c === c);
      if (p) {
        const sub: Ctx = { ...ctx, paragraphs: [], cur: null };
        const isTh = p.el.name === 'th';
        walkChildren(sub, p.el, { char: isTh ? { ...w.char, fontWeight: 700 } : { ...w.char }, para: {}, lists: [], pre: false, styleId: 'table-text' });
        endPara(sub);
        const dd = declsFor(ctx, p.el);
        const bg = cssColor(dd['background-color'] || dd.background || p.el.attrs.bgcolor);
        const va = dd['vertical-align'] || p.el.attrs.valign;
        cells.push(clean({
          id: newId('c'), story: story(sub.paragraphs.length ? sub.paragraphs : [para([], { styleId: 'table-text' })]),
          colSpan: p.cs > 1 ? p.cs : undefined, rowSpan: p.rs > 1 ? p.rs : undefined,
          shading: bg && bg !== '#ffffff' ? bg : undefined,
          vAlign: va === 'middle' || va === 'center' ? 'center' : va === 'bottom' ? 'bottom' : undefined,
        }) as TableCell);
        c += p.cs;
        continue;
      }
      // Covered by a rowspan from above (or a ragged row): a merged/empty cell keeps the grid exact.
      const owner = placed.find(x => x.r < r && x.r + x.rs > r && x.c === c);
      if (owner) { cells.push(clean({ id: newId('c'), story: story([para([], { styleId: 'table-text' })]), colSpan: owner.cs > 1 ? owner.cs : undefined, vMerged: true }) as TableCell); c += owner.cs; }
      else { cells.push({ id: newId('c'), story: story([para([], { styleId: 'table-text' })]) }); c++; }
    }
    return clean({ id: newId('r'), cells, header: headerRows.has(tr) || (r === 0 && kids(tr).every(x => x.name === 'th')) || undefined }) as TableRow;
  });
  const bordered = t.attrs.border && t.attrs.border !== '0';
  const line = { width: 0.75, color: '#000000', style: 'single' as const };
  const table: TableBlock = clean({
    id: newId('t'), columns, rows,
    borders: bordered || /border/i.test(t.attrs.style || '') || /border/.test(JSON.stringify(ctx.rules.filter(r => r.sel.startsWith('td') || r.sel.startsWith('table')))) ? { top: line, bottom: line, left: line, right: line, insideH: line, insideV: line } : undefined,
    align: t.attrs.align === 'center' ? 'center' : t.attrs.align === 'right' ? 'right' : undefined,
  });
  return { id: newId(), runs: [{ text: '' }], table };
}

// ── Export ────────────────────────────────────────────────────────────────────────────────────

const esc = (s: string) => escapeXml(s).replace(/\u2028/g, '<br>').replace(/\u00a0/g, '&nbsp;');

export async function exportHtml(doc: WriterDocument, opts: ExportOptions & { title?: string; fragment?: boolean } = {}): Promise<string> {
  const media: Record<string, string> = {};
  for (const m of Object.values(doc.media || {})) {
    if (m.src.startsWith('data:') || /^https?:/.test(m.src)) { media[m.id] = m.src; continue; }
    const b = await mediaBytes(m, opts);
    if (b) { const { dataUrl } = await import('./common'); media[m.id] = dataUrl(b.bytes, b.mime); }
  }
  const noteOrder: string[] = [];
  const body = storyHtml(doc, doc.story, media, noteOrder);
  const notes = noteOrder.length
    ? `<section class="notes"><hr>${noteOrder.map((id, i) => { const n = doc.notes[id]; return n ? `<div id="note-${i + 1}" class="note"><sup>${i + 1}</sup> ${storyHtml(doc, { ...n.story, paragraphs: n.story.paragraphs.map(p => ({ ...p, runs: p.runs.filter(r => r.attrs?.field?.kind !== 'noteNumber') })) }, media, [], true)}</div>` : ''; }).join('')}</section>`
    : '';
  if (opts.fragment) return body + notes;
  const title = opts.title || doc.properties?.title || 'Document';
  const setup = doc.sections[0]?.setup;
  const css = [
    `body{font-family:${cssFont(doc.styles.paragraph.body?.char?.fontFamily || 'Georgia')},serif;font-size:${px(doc.styles.paragraph.body?.char?.fontSize ?? 16)};color:#1a1a1a;line-height:1.5;max-width:${setup ? px(setup.width - setup.margins.left - setup.margins.right) : '720px'};margin:2rem auto;padding:0 1rem}`,
    'table{border-collapse:collapse;margin:0.5em 0}td,th{padding:4px 8px;vertical-align:top}img{max-width:100%;height:auto}',
    '.notes{font-size:0.85em;margin-top:2em}pre{white-space:pre-wrap}',
    '@media print{body{margin:0;max-width:none}}',
  ].join('\n');
  return `<!DOCTYPE html>\n<html lang="${escapeXml(doc.settings?.language || 'en')}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="generator" content="Plajah ${CANVAS_BRAND}">\n<title>${escapeXml(title)}</title>\n<style>\n${css}\n</style>\n</head>\n<body>\n${body}${notes}\n</body>\n</html>\n`;
}

const px = (n: number) => `${round2(n)}px`;
const cssFont = (f: string) => (/\s/.test(f) ? `'${f.replace(/'/g, '')}'` : f);

function tagFor(styleId: string | undefined): string {
  if (!styleId) return 'p';
  if (/^h[1-6]$/.test(styleId)) return styleId;
  if (styleId === 'title') return 'h1';
  if (styleId === 'quote' || styleId === 'intense-quote') return 'blockquote';
  if (styleId === 'code') return 'pre';
  return 'p';
}

function paraCss(a: ParaAttrs | undefined): string {
  if (!a) return '';
  const s: string[] = [];
  if (a.align && a.align !== 'start' && a.align !== 'left') s.push(`text-align:${a.align === 'end' ? 'right' : a.align.startsWith('justify') ? 'justify' : a.align}`);
  if (a.indentStart && !a.list) s.push(`margin-left:${px(a.indentStart)}`);
  if (a.indentFirst && !a.list) s.push(`text-indent:${px(a.indentFirst)}`);
  if (a.spaceBefore !== undefined) s.push(`margin-top:${px(a.spaceBefore)}`);
  if (a.spaceAfter !== undefined) s.push(`margin-bottom:${px(a.spaceAfter)}`);
  if (a.leading?.kind === 'multiple') s.push(`line-height:${a.leading.value}`);
  if (a.leading?.kind === 'fixed') s.push(`line-height:${px(a.leading.value)}`);
  if (a.shading?.color) s.push(`background:${a.shading.color}`);
  if (a.border) s.push(`border:${px(a.border.width ?? 1)} solid ${a.border.color ?? '#000'};padding:${px(a.border.padding ?? 4)}`);
  if (a.startOn === 'next-frame') s.push('break-before:page');
  if (a.direction === 'rtl') s.push('direction:rtl');
  return s.join(';');
}

function charCss(a: CharAttrs): string {
  const s: string[] = [];
  if (a.fontFamily) s.push(`font-family:${cssFont(a.fontFamily)}`);
  if (a.fontSize) s.push(`font-size:${px(a.fontSize)}`);
  if (a.color) s.push(`color:${a.color}`);
  if (a.highlight) s.push(`background-color:${a.highlight}`);
  if (a.caps === 'small-caps' || a.caps === 'all-small-caps') s.push('font-variant:small-caps');
  if (a.caps === 'all-caps') s.push('text-transform:uppercase');
  if (a.fontWeight && a.fontWeight !== 700 && a.fontWeight !== 400) s.push(`font-weight:${a.fontWeight}`);
  return s.join(';');
}

function runsHtml(doc: WriterDocument, runs: Run[], media: Record<string, string>, noteOrder: string[]): string {
  let out = '';
  for (const r of runs) {
    const a = r.attrs || {};
    if (a.del) continue; // export the document as it reads with changes accepted
    const kind = objectKind(r);
    let h: string;
    if (kind === 'image') {
      const m = doc.media[a.object!.id];
      const src = m ? media[m.id] : undefined;
      h = src ? `<img src="${escapeXml(src)}" width="${Math.round(a.object!.width)}" height="${Math.round(a.object!.ascent + a.object!.descent)}" alt="${escapeXml(m?.alt || '')}">` : '';
    } else if (kind === 'field') {
      const f = a.field!;
      if (f.kind === 'noteRef') { noteOrder.push(f.id); const n = noteOrder.length; h = `<sup><a href="#note-${n}">${n}</a></sup>`; }
      else h = esc(f.result || '');
    } else h = esc(r.text.replace(/\uFFFC/g, ''));
    if (!h) continue;
    const sty = { ...(r.styleId ? doc.styles.character[r.styleId]?.char : {}), ...a };
    const css = charCss(sty);
    if (css) h = `<span style="${css}">${h}</span>`;
    if (sty.position === 'super' || sty.position === 'superior') h = `<sup>${h}</sup>`;
    if (sty.position === 'sub' || sty.position === 'inferior') h = `<sub>${h}</sub>`;
    if (sty.strike) h = `<s>${h}</s>`;
    if (sty.underline && !a.href) h = `<u>${h}</u>`;
    if (sty.fontStyle === 'italic') h = `<em>${h}</em>`;
    if ((sty.fontWeight ?? 400) >= 600) h = `<strong>${h}</strong>`;
    if (a.href) h = `<a href="${escapeXml(a.href)}">${h}</a>`;
    out += h;
  }
  return out;
}

function storyHtml(doc: WriterDocument, s: TextStory, media: Record<string, string>, noteOrder: string[], inline = false): string {
  let out = '';
  const listStack: { tag: string; level: number }[] = [];
  const closeLists = (to: number) => { while (listStack.length > to) out += `</li></${listStack.pop()!.tag}>`; };
  for (const p of s.paragraphs) {
    if (p.rev?.del) continue;
    if (p.table) { closeLists(0); out += tableHtml(doc, p.table, media, noteOrder); continue; }
    const st = p.styleId ? doc.styles.paragraph[p.styleId] : undefined;
    const list = p.attrs?.list ?? st?.para?.list;
    const inner = runsHtml(doc, p.runs, media, noteOrder);
    if (list) {
      const lvl = Math.max(1, list.level ?? 1);
      const tag = list.kind === 'number' ? 'ol' : 'ul';
      while (listStack.length > lvl) out += `</li></${listStack.pop()!.tag}>`;
      if (listStack.length === lvl && listStack[lvl - 1].tag !== tag) out += `</li></${listStack.pop()!.tag}>`;
      if (listStack.length === lvl) out += '</li>';
      while (listStack.length < lvl) {
        const type = list.format === 'lower-alpha' ? ' type="a"' : list.format === 'upper-alpha' ? ' type="A"' : list.format === 'lower-roman' ? ' type="i"' : list.format === 'upper-roman' ? ' type="I"' : '';
        out += `<${tag}${tag === 'ol' ? type : ''}${tag === 'ol' && list.start && list.start !== 1 ? ` start="${list.start}"` : ''}>`;
        listStack.push({ tag, level: listStack.length + 1 });
      }
      const css = paraCss(p.attrs);
      out += `<li${css ? ` style="${css}"` : ''}>${inner || '<br>'}`;
      continue;
    }
    closeLists(0);
    if (inline) { out += inner + ' '; continue; }
    const tag = tagFor(p.styleId);
    const css = paraCss(p.attrs);
    const cls = p.styleId && tag === 'p' ? ` class="${escapeXml(p.styleId)}"` : '';
    out += `<${tag}${cls}${css ? ` style="${css}"` : ''}>${inner || (tag === 'p' ? '<br>' : '')}</${tag}>\n`;
  }
  closeLists(0);
  return out;
}

function tableHtml(doc: WriterDocument, t: TableBlock, media: Record<string, string>, noteOrder: string[]): string {
  const border = (b?: { width: number; color: string; style?: string }) => (b && b.style !== 'none' ? `${px(Math.max(0.5, b.width))} ${b.style === 'double' ? 'double' : b.style === 'dashed' ? 'dashed' : b.style === 'dotted' ? 'dotted' : 'solid'} ${b.color}` : '');
  const cellBorder = border(t.borders?.insideH || t.borders?.top);
  let out = `<table${t.align === 'center' ? ' style="margin-left:auto;margin-right:auto"' : ''}>\n<colgroup>${t.columns.map(c => `<col style="width:${px(c)}">`).join('')}</colgroup>\n`;
  const head = t.rows.filter(r => r.header);
  const bodyRows = t.rows.filter(r => !r.header);
  const row = (r: TableRow, th: boolean) => `<tr>${r.cells.filter(c => !c.vMerged).map(c => {
    const tag = th ? 'th' : 'td';
    const css = [cellBorder && `border:${cellBorder}`, c.shading && `background:${c.shading}`, c.vAlign && c.vAlign !== 'top' && `vertical-align:${c.vAlign === 'center' ? 'middle' : 'bottom'}`].filter(Boolean).join(';');
    return `<${tag}${(c.colSpan || 1) > 1 ? ` colspan="${c.colSpan}"` : ''}${(c.rowSpan || 1) > 1 ? ` rowspan="${c.rowSpan}"` : ''}${css ? ` style="${css}"` : ''}>${storyHtml(doc, c.story, media, noteOrder).trim()}</${tag}>`;
  }).join('')}</tr>\n`;
  if (head.length) out += `<thead>\n${head.map(r => row(r, true)).join('')}</thead>\n`;
  out += `<tbody>\n${bodyRows.map(r => row(r, false)).join('')}</tbody>\n</table>\n`;
  return out;
}

export { HEADING_LEVEL, documentParts };

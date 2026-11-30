// documentPages — the bridge between one WriterDocument (what every format reads and writes,
// services/text/formats) and Tela's page model (one PAPER frame per page, one Writer device each).
//
//  • splitDocumentIntoPages: an imported document → page-sized documents. Page breaks, section
//    breaks (each section keeps its own page size/orientation) and the paginator's page map when
//    the host has one; otherwise a measured estimate. Each page keeps only the pictures, notes and
//    headers it uses, so a 40-page file doesn't store its pictures 40 times.
//  • joinPagesIntoDocument: Tela's Writer pages → one document for export, in reading order.

import type { TelaDoc, TelaFrame, TelaWriterDevice } from '../../../types';
import type { Paragraph, TextStory } from '../../../services/text/model';
import { paragraphText } from '../../../services/text/model';
import type { DocSection, WriterDocument } from '../../../services/text/document/types';
import { documentParts, newSection } from '../../../services/text/document/defaults';
import { writerDocumentOf } from '../writer/writerModel';

const PT = 96 / 72;

/** Rough height of a paragraph on a measure (px) — used when no paginator page map is given. */
function estimateHeight(p: Paragraph, doc: WriterDocument, measure: number): number {
  const st = p.styleId ? doc.styles.paragraph[p.styleId] : undefined;
  const body = doc.styles.paragraph[doc.styles.defaultParagraph];
  const size = p.runs.find(r => r.attrs?.fontSize)?.attrs?.fontSize ?? st?.char?.fontSize ?? body?.char?.fontSize ?? 12 * PT;
  const lead = (p.attrs?.leading ?? st?.para?.leading ?? body?.para?.leading);
  const lineH = lead?.kind === 'fixed' ? lead.value : size * 1.2 * (lead?.kind === 'multiple' ? lead.value : 1);
  const before = p.attrs?.spaceBefore ?? st?.para?.spaceBefore ?? body?.para?.spaceBefore ?? 0;
  const after = p.attrs?.spaceAfter ?? st?.para?.spaceAfter ?? body?.para?.spaceAfter ?? 0;
  if (p.table) {
    const t = p.table;
    let h = 0;
    for (const r of t.rows) {
      let rowH = r.height ?? 0;
      r.cells.forEach((c, i) => {
        const w = t.columns.slice(i, i + (c.colSpan || 1)).reduce((s, v) => s + v, 0) || measure / Math.max(1, t.columns.length);
        rowH = Math.max(rowH, c.story.paragraphs.reduce((s, cp) => s + estimateHeight(cp, doc, Math.max(40, w - 12)), 0) + 6);
      });
      h += rowH;
    }
    return h + before + after;
  }
  let img = 0;
  for (const r of p.runs) if (r.attrs?.object && !r.attrs.field) img = Math.max(img, r.attrs.object.ascent + r.attrs.object.descent);
  const text = paragraphText(p);
  const hardLines = text.split(' ');
  const charsPerLine = Math.max(10, measure / (size * 0.5));
  const lines = hardLines.reduce((n, l) => n + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
  return Math.max(lines * lineH, img) + before + after;
}

/** Paragraph ids that each section owns (sections start at startParagraphId). */
function sectionOf(doc: WriterDocument): Map<string, DocSection> {
  const out = new Map<string, DocSection>();
  let cur = doc.sections[0] ?? newSection();
  const starts = new Map(doc.sections.filter(s => s.startParagraphId).map(s => [s.startParagraphId!, s]));
  for (const p of doc.story.paragraphs) { const s = starts.get(p.id); if (s) cur = s; out.set(p.id, cur); }
  return out;
}

/** References a story makes (pictures, notes) — so each page keeps only its own. */
function refsOf(paragraphs: Paragraph[], media = new Set<string>(), notes = new Set<string>()) {
  for (const p of paragraphs) {
    if (p.table) { for (const r of p.table.rows) for (const c of r.cells) refsOf(c.story.paragraphs, media, notes); continue; }
    for (const r of p.runs) {
      const o = r.attrs?.object, f = r.attrs?.field;
      if (f?.kind === 'noteRef') notes.add(f.id);
      else if (o && o.id !== 'field') media.add(o.id);
    }
  }
  return { media, notes };
}

export function splitDocumentIntoPages(doc: WriterDocument, pageOf?: Map<string, number>): WriterDocument[] {
  const sec = sectionOf(doc);
  const groups: { section: DocSection; paragraphs: Paragraph[] }[] = [];
  let used = 0, lastPage = -1;
  for (const p of doc.story.paragraphs) {
    const s = sec.get(p.id)!;
    const setup = s.setup;
    const content = setup.height - setup.margins.top - setup.margins.bottom;
    const measure = (setup.width - setup.margins.left - setup.margins.right - (setup.margins.gutter || 0)) / Math.max(1, setup.columns?.count || 1);
    const h = estimateHeight(p, doc, measure) / Math.max(1, setup.columns?.count || 1);
    const cur = groups[groups.length - 1];
    let fresh = !cur || cur.section !== s || p.attrs?.startOn === 'next-frame';
    if (!fresh && pageOf?.has(p.id)) fresh = pageOf.get(p.id)! !== lastPage;
    else if (!fresh && !pageOf) fresh = used + h > content && cur.paragraphs.length > 0;
    if (fresh) { groups.push({ section: s, paragraphs: [] }); used = 0; }
    groups[groups.length - 1].paragraphs.push(p);
    used += h;
    if (pageOf?.has(p.id)) lastPage = pageOf.get(p.id)!;
  }
  if (!groups.length) groups.push({ section: doc.sections[0] ?? newSection(), paragraphs: [] });
  const { story: _s, ...parts } = doc;
  return groups.map((g, i): WriterDocument => {
    const { media, notes } = refsOf(g.paragraphs);
    const ids = new Set(g.paragraphs.map(p => p.id));
    const floats = Object.fromEntries(Object.entries(doc.floats).filter(([, f]) => ids.has(f.anchorParagraphId)));
    for (const f of Object.values(floats)) media.add(f.mediaId);
    const noteParts = Object.fromEntries(Object.entries(doc.notes).filter(([id]) => notes.has(id)));
    for (const n of Object.values(noteParts)) refsOf(n.story.paragraphs, media);
    const hfIds = new Set([...Object.values(g.section.headers || {}), ...Object.values(g.section.footers || {})].filter(Boolean) as string[]);
    const headerFooters = Object.fromEntries(Object.entries(doc.headerFooters).filter(([id]) => hfIds.has(id)));
    for (const h of Object.values(headerFooters)) refsOf(h.paragraphs, media);
    // A page after the first starts its own section (same setup), with page numbers continuing.
    const section: DocSection = { ...g.section, startParagraphId: undefined, setup: { ...g.section.setup, pageNumbers: { ...(g.section.setup.pageNumbers || {}), start: (g.section.setup.pageNumbers?.start ?? 1) + i } } };
    const story: TextStory = { id: `${doc.story.id}_p${i + 1}`, paragraphs: g.paragraphs.length ? g.paragraphs : [{ id: `p_empty_${i}`, runs: [{ text: '' }] }] };
    return {
      ...parts,
      sections: [section],
      media: Object.fromEntries(Object.entries(doc.media).filter(([id]) => media.has(id))),
      notes: noteParts, floats, headerFooters,
      story,
    };
  });
}

/** Tela's Writer pages (PAPER frames, reading order) → one document for export. */
export function joinPagesIntoDocument(tela: TelaDoc, onlyFrameIds?: string[]): WriterDocument | null {
  const frames: TelaFrame[] = tela.frames
    .filter(f => (!onlyFrameIds || onlyFrameIds.includes(f.id)) && f.deviceIds.some(id => tela.devices[id]?.type === 'WRITER'))
    .sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));
  if (!frames.length) return null;
  const docs = frames.flatMap(f => f.deviceIds.map(id => tela.devices[id]).filter((d): d is TelaWriterDevice => d?.type === 'WRITER').map(d => writerDocumentOf(d)));
  const first = docs[0];
  const out: WriterDocument = { ...documentParts(), ...first, story: { id: first.story.id, paragraphs: [] }, sections: [], media: {}, notes: {}, floats: {}, headerFooters: {}, comments: {}, lists: { ...first.lists } };
  let prevSetupKey = '';
  docs.forEach((d, i) => {
    const setup = d.sections[0]?.setup;
    const key = setup ? `${Math.round(setup.width)}x${Math.round(setup.height)}` : '';
    const ps = d.story.paragraphs;
    const startsSection = i === 0 || key !== prevSetupKey;
    // A new page size starts a section (landscape pages, mixed sizes); its section break is the page break.
    if (startsSection) out.sections.push({ ...(d.sections[0] ?? newSection()), startParagraphId: i === 0 ? undefined : ps[0]?.id, setup: { ...(d.sections[0]?.setup ?? newSection().setup), pageNumbers: undefined } });
    prevSetupKey = key;
    // Otherwise each Tela page starts a new page in the export too.
    const first = ps[0];
    out.story.paragraphs.push(...(!startsSection && first && !first.table ? [{ ...first, attrs: { ...(first.attrs || {}), startOn: 'next-frame' as const } }, ...ps.slice(1)] : ps));
    Object.assign(out.media, d.media); Object.assign(out.notes, d.notes); Object.assign(out.floats, d.floats);
    Object.assign(out.headerFooters, d.headerFooters); Object.assign(out.comments, d.comments);
    for (const [k, v] of Object.entries(d.lists)) if (!out.lists[k]) out.lists[k] = v;
    for (const [k, v] of Object.entries(d.styles.paragraph)) if (!out.styles.paragraph[k]) out.styles.paragraph[k] = v;
  });
  out.properties = { ...(first.properties || {}), title: tela.title || first.properties?.title };
  delete out.source; delete out.theme; delete out.blocksHash;
  return out;
}

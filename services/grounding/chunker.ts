// Structure-aware chunking: headings and pages are hard boundaries, paragraphs/sentences are soft ones.
// ~300–500 tokens per chunk with ~15% overlap. Deterministic: the same text always gives the same ids.
import { hashText, sentences, type Span } from './text';
import type { Chunk, PageSpan, SourceDoc } from './types';

export interface ChunkOptions {
  /** Target chunk size in characters (≈4 chars per token). */
  target?: number;
  max?: number;
  /** Fraction of the target repeated at the start of the next chunk. */
  overlap?: number;
}

interface Section { start: number; end: number; heading?: string; page?: number }

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;

/** Split on markdown headings and page spans. Offsets are into `text`. */
function sections(text: string, pages?: PageSpan[]): Section[] {
  const cuts = new Map<number, { heading?: string; level?: number }>([[0, {}]]);
  let at = 0;
  for (const line of text.split('\n')) {
    const h = HEADING.exec(line.replace(/\r$/, ''));
    if (h) cuts.set(at, { heading: h[2], level: h[1].length });
    at += line.length + 1;
  }
  for (const p of pages ?? []) if (!cuts.has(p.start)) cuts.set(p.start, {});

  const starts = [...cuts.keys()].filter(s => s < text.length).sort((a, b) => a - b);
  const trail: { level: number; heading: string }[] = [];
  return starts.map((start, i) => {
    const cut = cuts.get(start)!;
    if (cut.heading) {
      while (trail.length && trail[trail.length - 1].level >= cut.level!) trail.pop();
      trail.push({ level: cut.level!, heading: cut.heading });
    }
    return {
      start,
      end: i + 1 < starts.length ? starts[i + 1] : text.length,
      heading: trail.map(t => t.heading).join(' › ') || undefined,
      page: pages?.find(p => start >= p.start && start < p.end)?.page,
    };
  });
}

/** Sentences of a section; anything longer than `max` (tables, unpunctuated text) is hard-split. */
function units(text: string, s: Section, max: number): Span[] {
  const out: Span[] = [];
  for (const u of sentences(text.slice(s.start, s.end), s.start)) {
    let from = u.start;
    while (u.end - from > max) {
      let to = text.lastIndexOf(' ', from + max);
      if (to <= from + max / 2) to = from + max;
      out.push({ text: text.slice(from, to), start: from, end: to });
      from = text[to] === ' ' ? to + 1 : to;
    }
    if (u.end > from) out.push({ text: text.slice(from, u.end), start: from, end: u.end });
  }
  return out;
}

export function chunkSource(doc: SourceDoc, options: ChunkOptions = {}): Chunk[] {
  const target = options.target ?? 1600;
  const max = Math.max(options.max ?? 2000, target);
  const overlap = Math.round(target * (options.overlap ?? 0.15));
  const { text, source } = doc;
  const chunks: Chunk[] = [];

  for (const section of sections(text, doc.pages)) {
    // The heading line travels as `chunk.heading`, never inside the passage, so it can't be quoted
    // as part of the sentence under it. A section that is only a heading carries no passage.
    const newline = text.indexOf('\n', section.start);
    const lineEnd = newline < 0 || newline >= section.end ? section.end : newline;
    const body = HEADING.test(text.slice(section.start, lineEnd)) ? { ...section, start: lineEnd } : section;
    const parts = units(text, body, max);
    if (!parts.length) continue;
    let i = 0;
    while (i < parts.length) {
      let j = i;
      while (j + 1 < parts.length && parts[j + 1].end - parts[i].start <= target) j++;
      // Don't leave a tiny tail: absorb it if it still fits under the hard maximum.
      if (j + 1 < parts.length && parts[parts.length - 1].end - parts[i].start <= max) j = parts.length - 1;
      const start = parts[i].start;
      const end = parts[j].end;
      chunks.push({
        id: `ch_${hashText(`${source.id}|${source.contentHash}|${start}|${end}`)}`,
        sourceId: source.id,
        text: text.slice(start, end),
        start, end,
        ...(section.page !== undefined ? { page: section.page } : {}),
        ...(section.heading ? { heading: section.heading } : {}),
        embedModel: '',
      });
      if (j === parts.length - 1) break;
      // Step back whole sentences for the overlap, always moving forward by at least one.
      let next = j + 1;
      while (next - 1 > i && end - parts[next - 1].start <= overlap) next--;
      i = next;
    }
  }
  return chunks;
}

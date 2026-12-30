// Finds a published work by its title or its DOI, with everything a citation needs. Crossref first, then DataCite for data and theses.
import { findDoi } from './refCheck';
import type { Ref, RefType } from './refs';

const TYPE: Record<string, RefType> = { 'journal-article': 'JOURNAL', 'proceedings-article': 'CONFERENCE', book: 'BOOK', monograph: 'BOOK', 'edited-book': 'BOOK', 'reference-book': 'BOOK', 'book-chapter': 'BOOK', 'posted-content': 'PREPRINT', dissertation: 'THESIS', dataset: 'DATASET' };
const clean = (s?: string) => (s ?? '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const keyOf = (r: Omit<Ref, 'key'>) => `${(r.authors[0]?.split(',')[0] ?? r.title.split(' ')[0]).normalize('NFKD').replace(/[^A-Za-z]/g, '').toLowerCase() || 'ref'}${r.year ?? ''}`;
const tidy = (r: Ref): Ref => { for (const k of Object.keys(r) as (keyof Ref)[]) if (r[k] === undefined || r[k] === '') delete r[k]; return r; };
/** Older records shout: WATSON is Watson, O'BRIEN is O'Brien. */
const calm = (n: string) => (/\p{L}{4}/u.test(n) && n === n.toUpperCase() ? n.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : n);
export function fromCrossref(w: any): Ref {
  const b = { type: TYPE[w.type] ?? 'OTHER', title: clean([w.title?.[0], w.subtitle?.[0]].filter(Boolean).join(': ')), authors: (w.author ?? w.editor ?? []).map((a: any) => clean(a.family ? `${a.given ? calm(a.family) : a.family}${a.given ? `, ${a.given}` : ''}` : a.name)).filter(Boolean), year: (w.issued ?? w.published)?.['date-parts']?.[0]?.[0] || undefined, journal: clean(w['container-title']?.[0]) || undefined, journalShort: w['short-container-title']?.[0] && w['short-container-title'][0] !== w['container-title']?.[0] ? clean(w['short-container-title'][0]) : undefined, volume: w.volume, issue: w.issue, pages: w.page ?? w['article-number'], doi: w.DOI, publisher: w.type === 'journal-article' ? undefined : clean(w.institution?.[0]?.name || w.publisher) || undefined };
  return tidy({ key: keyOf(b), ...b });
}
export function fromDatacite(d: any): Ref { const a = d.attributes ?? {}, kind = `${a.types?.resourceTypeGeneral} ${a.types?.resourceType}`, arxiv = /10\.48550\/arxiv\.(.+)/i.exec(a.doi ?? '')?.[1], b = { type: (/dissert|thesis/i.test(kind) ? 'THESIS' : /dataset/i.test(kind) ? 'DATASET' : arxiv || /preprint/i.test(kind) ? 'PREPRINT' : 'OTHER') as RefType, title: clean(a.titles?.[0]?.title), authors: (a.creators ?? []).map((c: any) => clean(c.familyName ? `${c.familyName}${c.givenName ? `, ${c.givenName}` : ''}` : c.name)).filter(Boolean), year: Number(a.publicationYear) || undefined, doi: a.doi, arxivId: arxiv, publisher: clean(typeof a.publisher === 'string' ? a.publisher : a.publisher?.name) || undefined }; return tidy({ key: keyOf(b), ...b }); }

/** Up to six works. An empty list means nothing matched; a thrown error means the index could not be reached. */
export async function lookUp(q: string, signal?: AbortSignal): Promise<Ref[]> {
  const get = async (u: string, byDoi = true) => { const r = await fetch(u, { signal }); if (byDoi && (r.status === 404 || r.status === 400)) return null; if (!r.ok) throw new Error('The paper index did not answer. Try again in a moment.'); return r.json(); };
  const ax = /(?:arxiv[:/.\s]*(?:abs\/)?)?(\d{4}\.\d{4,5})(?:v\d+)?$/i.exec(q.trim())?.[1], doi = ax ? `10.48550/arXiv.${ax}` : findDoi(q);
  if (doi) { const c = ax ? null : await get(`https://api.crossref.org/works/${encodeURIComponent(doi)}`); if (c?.message) return [fromCrossref(c.message)]; const d = await get(`https://api.datacite.org/dois/${encodeURIComponent(doi)}`); return d?.data ? [fromDatacite(d.data)] : []; }
  const r = await get(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(q.slice(0, 300))}&rows=6&select=DOI,title,subtitle,author,editor,issued,published,container-title,short-container-title,volume,issue,page,article-number,type,publisher`, false); return (r?.message?.items ?? []).map(fromCrossref).filter((x: Ref) => x.title).sort((a: Ref, b: Ref) => Number(!a.authors.length) - Number(!b.authors.length));
}

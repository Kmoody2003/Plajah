// The citation styles this page has open. A style is fetched once, read by services/museion/csl.ts and kept here by its id ("csl:nature").
import { Csl, type CslItem } from './csl';
import type { Ref } from './refs';
import type { StyleCard, StyleFile } from './styleShelf';

const open = new Map<string, Csl>(), coming = new Map<string, Promise<Csl>>();
export const isJournal = (id?: string) => !!id?.startsWith('csl:');
export const openStyle = (id?: string): Csl | undefined => open.get(id ?? '');
const ask = async <T>(path: string): Promise<T> => { let r: Response; try { r = await fetch(`/api/museion${path}`); } catch { throw new Error('The style library could not be reached. Check your connection.'); } const d = await r.json().catch(() => null); if (!r.ok || !d) throw new Error(d?.error ?? 'The style library did not answer. Try again in a moment.'); return d as T; };
export const findStyles = (q: string) => ask<{ styles: StyleCard[] }>(`/styles?q=${encodeURIComponent(q)}`).then(r => r.styles);
/** Gets a style ready. A style someone brought themselves comes with the document. */
export function loadStyle(id: string, own?: string): Promise<Csl> {
  const have = open.get(id); if (have) return Promise.resolve(have); let p = coming.get(id); if (p) return p;
  p = (async () => { let c: Csl; if (own) { const l = await ask<{ locales: string[] }>(`/styles/apa`); c = new Csl(own, l.locales); } else { const f = await ask<StyleFile>(`/styles/${encodeURIComponent(id.slice(4))}`); c = new Csl(f.xml, f.locales, f.lang, f.title); } open.set(id, c); return c; })().finally(() => coming.delete(id)); coming.set(id, p); return p;
}
export const putStyle = (id: string, c: Csl) => { open.set(id, c); };

const TYPE: Record<Ref['type'], string> = { JOURNAL: 'article-journal', CONFERENCE: 'paper-conference', BOOK: 'book', PREPRINT: 'article', THESIS: 'thesis', DATASET: 'dataset', WEBSITE: 'webpage', OTHER: 'document' } as Record<Ref['type'], string>;
const PARTICLE = /^((?:(?:van|von|der|den|de|del|della|di|da|dos|du|la|le|ten|ter|zu|zur|zum|af|av|el|al|bin|ibn)\s+)+|d['’]|al-)(?=\S)/;
/** One of our sources in the words the styles use. */
export function toCsl(r: Ref): CslItem {
  const chapter = r.type === 'BOOK' && !!r.journal, name = (a: string) => { const [last, first = '', jr = ''] = a.split(',').map(x => x.trim()); if (!first) return /\s/.test(last) ? { literal: last } : { family: last }; const m = PARTICLE.exec(last); return { family: m ? last.slice(m[0].length) : last, given: first, ...(m ? { 'non-dropping-particle': m[1].trim() } : {}), ...(jr ? { suffix: jr } : {}) }; };
  const o: Record<string, unknown> = { id: r.key, type: chapter ? 'chapter' : TYPE[r.type] ?? 'document', title: r.title, author: r.authors.map(name), issued: r.year ? { 'date-parts': [[r.year]] } : undefined, 'container-title': r.journal, 'container-title-short': r.journal && r.journalShort, volume: r.volume, issue: r.issue, page: r.pages, DOI: r.doi, URL: r.url ?? (r.arxivId ? `https://arxiv.org/abs/${r.arxivId}` : undefined), publisher: r.publisher ?? (r.type === 'PREPRINT' && r.arxivId ? 'arXiv' : undefined), number: r.arxivId ? `arXiv:${r.arxivId}` : undefined, genre: r.type === 'THESIS' ? 'Thesis' : undefined };
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === '') delete o[k]; if (!(o.author as unknown[]).length) delete o.author; return o as CslItem;
}

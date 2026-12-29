// Reference checker. Looks every reference up in Crossref (journals, books, proceedings, plus Retraction Watch
// records) and DataCite (arXiv, datasets, theses) and says what the registries hold. "Not found" never means
// "fake": plenty of real books, reports and older papers are in neither registry. Only the reference text is sent.

export type RefStatus = 'found' | 'details-differ' | 'wrong-paper' | 'doi-unregistered' | 'not-found' | 'unchecked';
export interface RefRecord { title: string; authors: string[]; year?: number; venue?: string; doi: string; abstract?: string }
export interface RefNotice { kind: 'retraction' | 'concern' | 'correction' | 'withdrawal'; doi?: string; date?: string }
export interface RefResult { raw: string; status: RefStatus; record?: RefRecord; notices: RefNotice[]; note: string }
type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<any> }>;

// ── Splitting a reference list ───────────────────────────────────────────────
const NUMBERED = /^\s*(?:\[\d{1,4}\]|\(?\d{1,4}[.)])\s+/;
export function splitReferences(text: string): string[] {
  let t = text.replace(/\r/g, '').trim();
  if (!t) return [];
  if (/^\s*@\w+\s*\{/m.test(t)) return t.split(/(?=^\s*@\w+\s*\{)/m).map(fromBibtex).filter(Boolean);
  // From a whole paper, keep only what follows the last "References" heading.
  const heads = [...t.matchAll(/^\s*(?:\d+\.?\s*)?(references|bibliography|works cited|literature cited)\s*:?\s*$/gim)];
  if (heads.length) { const h = heads[heads.length - 1]; t = t.slice(h.index! + h[0].length).trim(); }
  // Text pulled out of a PDF often runs "[1] … [2] …" together on one line.
  if ((t.match(/(?:^|\s)\[\d{1,4}\]\s/g)?.length ?? 0) >= 3) t = t.replace(/\s+(?=\[\d{1,4}\]\s)/g, '\n');
  const lines = t.split('\n');
  const numbered = lines.filter(l => NUMBERED.test(l)).length;
  let parts: string[];
  if (numbered >= 2 || (numbered === 1 && NUMBERED.test(lines[0]))) {
    parts = [];
    for (const l of lines) { if (NUMBERED.test(l) || !parts.length) parts.push(l.replace(NUMBERED, '')); else parts[parts.length - 1] += ` ${l}`; }
  } else if (/\n\s*\n/.test(t)) parts = t.split(/\n\s*\n/);
  else parts = lines;
  return parts.map(s => s.replace(/(\w)-\s+(?=[a-z])/g, '$1').replace(/\s+/g, ' ').trim()).filter(s => s.length > 8);
}
function fromBibtex(entry: string): string {
  const f = (k: string) => new RegExp(`\\b${k}\\s*=\\s*(?:\\{((?:[^{}]|\\{[^{}]*\\})*)\\}|"([^"]*)"|(\\d+))`, 'i').exec(entry)?.slice(1).find(Boolean)?.replace(/[{}]/g, '').trim();
  const title = f('title');
  if (!title && !f('doi')) return '';
  const doi = f('doi'), arxiv = f('eprint');
  return [f('author')?.replace(/\s+and\s+/g, '; '), f('year') && `(${f('year')})`, title && `${title}.`, f('journal') || f('booktitle'), doi && `https://doi.org/${doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, '')}`, !doi && arxiv && `arXiv:${arxiv}`].filter(Boolean).join(' ');
}

// ── Identifiers and text matching ────────────────────────────────────────────
export function findDoi(raw: string): string | null {
  const arx = /arxiv[:\s./]*(?:org\/(?:abs|pdf)\/)?\s*(\d{4}\.\d{4,5})/i.exec(raw);
  let d = /10\.\d{4,9}\/[^\s"<>]+/.exec(raw)?.[0].replace(/[.,;\]]+$/, '');
  if (d && d.endsWith(')') && (d.match(/\(/g)?.length ?? 0) < (d.match(/\)/g)?.length ?? 0)) d = d.slice(0, -1);
  return d ? d.toLowerCase() : arx ? `10.48550/arxiv.${arx[1]}` : null;
}
// Letters that Unicode does not split into a base letter and an accent.
const PLAIN: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i' };
const fold = (s: string) => s.replace(/<[^>]+>/g, ' ').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[øłđðþßæœı]/g, c => PLAIN[c]);
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'for', 'to', 'with', 'by', 'from', 'is', 'at', 'as', 'retracted', 'article']);
const tokens = (s: string) => fold(s).replace(/[^a-z0-9\u0370-\uffff]+/g, ' ').split(' ').filter(w => w && !STOP.has(w));
/** Share of the record's title words that appear, in order, in the reference. */
export function titleCoverage(title: string, raw: string): number {
  const a = tokens(title), b = tokens(raw);
  if (!a.length) return 0;
  let prev = new Array(b.length + 1).fill(0);
  for (const w of a) { const cur = [0]; for (let j = 0; j < b.length; j++) cur.push(w === b[j] ? prev[j] + 1 : Math.max(prev[j + 1], cur[j])); prev = cur; }
  return prev[b.length] / a.length;
}
function agreement(rec: RefRecord, raw: string) {
  const f = fold(raw).replace(/https?:\S+|10\.\d{4,9}\/\S+/g, ' ');
  const fam = rec.authors.map(a => fold(a.split(',')[0]).trim()).filter(Boolean);
  const years = (f.match(/\b(1[5-9]|20)\d\d\b/g) || []).map(Number);
  return {
    author: fam.length ? fam.slice(0, 3).some(n => f.includes(n)) : null,
    year: rec.year && years.length ? years.some(y => Math.abs(y - rec.year!) <= 1) : null,
  };
}

// ── Registry records ─────────────────────────────────────────────────────────
const NOTICE: Record<string, RefNotice['kind']> = { retraction: 'retraction', partial_retraction: 'retraction', removal: 'withdrawal', withdrawal: 'withdrawal', expression_of_concern: 'concern', correction: 'correction', corrigendum: 'correction', erratum: 'correction' };
const KEEP = ['retraction', 'withdrawal', 'concern', 'correction'];
function crossrefRecord(w: any): { record: RefRecord; notices: RefNotice[] } {
  const title = String(w.title?.[0] || '').replace(/<[^>]+>/g, '');
  const notices: RefNotice[] = (w['updated-by'] || []).map((u: any) => ({ kind: NOTICE[String(u.type).toLowerCase().replace(/[\s-]/g, '_')], doi: u.DOI, date: u.updated?.['date-time']?.slice(0, 10) })).filter((n: RefNotice) => n.kind);
  if (/^\W*(retracted|withdrawn)\b/i.test(title) && !notices.some(n => n.kind === 'retraction' || n.kind === 'withdrawal')) notices.push({ kind: 'retraction' });
  notices.sort((a, b) => KEEP.indexOf(a.kind) - KEEP.indexOf(b.kind));
  return {
    record: {
      title, doi: String(w.DOI || '').toLowerCase(), year: w.issued?.['date-parts']?.[0]?.[0] ?? undefined, venue: w['container-title']?.[0],
      authors: (w.author || []).map((a: any) => [a.family || a.name, a.given].filter(Boolean).join(', ')),
      abstract: w.abstract ? String(w.abstract).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : undefined,
    },
    notices,
  };
}
function dataciteRecord(d: any): RefRecord {
  const a = d.attributes || {};
  return {
    title: a.titles?.[0]?.title || '', doi: String(a.doi || d.id).toLowerCase(), year: a.publicationYear, venue: typeof a.publisher === 'string' ? a.publisher : a.publisher?.name,
    authors: (a.creators || []).map((c: any) => (c.familyName ? `${c.familyName}, ${c.givenName || ''}` : c.name)),
    abstract: a.descriptions?.find((x: any) => x.descriptionType === 'Abstract')?.description,
  };
}

class Unavailable extends Error {}
async function getJson(f: Fetch, url: string): Promise<any | null> {
  for (let i = 0; ; i++) {
    let r;
    try { r = await f(url); } catch { r = null; }
    if (r?.ok) return r.json();
    if (r?.status === 404 || r?.status === 400) return null;
    if (i >= 2) throw new Unavailable();
    await new Promise(z => setTimeout(z, 600 * 2 ** i));
  }
}
const CR = 'https://api.crossref.org/works';

async function byDoi(f: Fetch, doi: string): Promise<{ record?: RefRecord; notices: RefNotice[]; elsewhere?: string } | null> {
  const cr = await getJson(f, `${CR}/${encodeURIComponent(doi)}`);
  if (cr) return crossrefRecord(cr.message);
  const dc = await getJson(f, `https://api.datacite.org/dois/${encodeURIComponent(doi)}`);
  if (dc?.data) return { record: dataciteRecord(dc.data), notices: [] };
  // Smaller agencies (mEDRA, JaLC…) are not in either index; doi.org knows who, if anyone, registered it.
  const ra = await getJson(f, `https://doi.org/doiRA/${encodeURIComponent(doi)}`);
  if (Array.isArray(ra) && ra[0]?.RA) return { notices: [], elsewhere: String(ra[0].RA) };
  return null;
}
async function bySearch(f: Fetch, raw: string) {
  const q = raw.replace(/https?:\S+/g, ' ').slice(0, 400);
  const r = await getJson(f, `${CR}?query.bibliographic=${encodeURIComponent(q)}&rows=5`);
  const scored = (r?.message?.items || []).map((w: any) => {
    const c = crossrefRecord(w), cover = titleCoverage(c.record.title, raw), a = agreement(c.record, raw);
    // Very short titles match by accident, so they need the author and year to agree too.
    const short = tokens(c.record.title).length < 4;
    return { ...c, cover, a, score: cover + (a.author ? 0.3 : 0) + (a.year ? 0.15 : 0), ok: cover >= 0.85 && (short ? !!a.author && !!a.year : a.author !== false || a.year !== false) };
  }).sort((x: any, y: any) => y.score - x.score);
  return scored[0] as (ReturnType<typeof crossrefRecord> & { cover: number; a: ReturnType<typeof agreement>; ok: boolean }) | undefined;
}

export async function checkReference(raw: string, f: Fetch = u => fetch(u)): Promise<RefResult> {
  const doi = findDoi(raw);
  const base = { raw, notices: [] as RefNotice[] };
  try {
    if (doi) {
      const hit = await byDoi(f, doi);
      if (hit?.elsewhere) return { ...base, status: 'unchecked', note: `This DOI is registered with ${hit.elsewhere}, which we can't read. Open it to confirm.`, record: undefined };
      if (hit?.record) {
        const known = { record: hit.record, notices: hit.notices };
        const rest = raw.replace(/https?:\S+|10\.\d{4,9}\/\S+|doi:?|arxiv:?\s*\S*/gi, ' ').trim();
        if (tokens(rest).length < 4) return { ...base, status: 'found', ...known, note: 'The identifier is registered.' };
        const cover = titleCoverage(known.record.title, rest), a = agreement(known.record, raw);
        if (cover < 0.5) return { ...base, status: 'wrong-paper', ...known, note: 'The DOI is real, but it belongs to a different work.' };
        return differs(raw, known, a, cover);
      }
    }
    const s = await bySearch(f, raw);
    if (s?.ok) {
      if (doi) return { ...base, status: 'doi-unregistered', record: s.record, notices: s.notices, note: 'This DOI is not registered, but a work with this title exists. Its real DOI is shown.' };
      return differs(raw, s, s.a, s.cover);
    }
    if (doi) return { ...base, status: 'doi-unregistered', note: 'This DOI is not registered anywhere, and no work with this title was found.' };
    return { ...base, status: 'not-found', note: 'No match in Crossref. Real books, reports, websites and older papers are often missing, so check this one by hand.' };
  } catch (e) {
    if (e instanceof Unavailable) return { ...base, status: 'unchecked', note: 'The registry did not answer. Try again in a minute.' };
    throw e;
  }
}
function differs(raw: string, hit: { record: RefRecord; notices: RefNotice[] }, a: { author: boolean | null; year: boolean | null }, cover: number): RefResult {
  const off = [cover < 0.8 && 'title', a.author === false && 'authors', a.year === false && 'year'].filter(Boolean);
  return { raw, record: hit.record, notices: hit.notices, status: off.length ? 'details-differ' : 'found', note: off.length ? `The work exists, but the ${off.join(' and ')} here ${off.length > 1 || off[0] === 'authors' ? "don't" : "doesn't"} match the registry.` : 'Matches the registry.' };
}

/** Check a list, a few at a time so the free registries are not hammered. */
export async function checkReferences(refs: string[], onResult: (i: number, r: RefResult) => void, opts: { fetch?: Fetch; signal?: AbortSignal } = {}): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < refs.length && !opts.signal?.aborted) { const i = next++; const r = await checkReference(refs[i], opts.fetch); if (!opts.signal?.aborted) onResult(i, r); }
  }));
}

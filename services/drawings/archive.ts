// One search over open archives of drawings: measured drawings from the Library of Congress (HABS, HAER, HALS),
// patent and technical drawings on Wikimedia Commons, 3D scans from the Smithsonian, and NASA's technical reports.
// The first three let any browser ask them directly, so each reader uses their own allowance rather than sharing
// our server's. NASA does not, so it goes through /api/museum/reports. Every record keeps the archive's own words
// on rights and its page, and both travel with the drawing into Build and Tutto.

export type DrawingSource = 'loc' | 'commons' | 'smithsonian' | 'nasa';
export interface Drawing {
  id: string; source: DrawingSource; kind: 'sheet' | 'scan3d' | 'report';
  title: string; /** The building, bridge or machine it shows. */ subject: string;
  by?: string; year?: string; rights: string; rightsUrl?: string; pageUrl: string; credit: string;
  thumb?: string; /** About 1,000 pixels wide. */ image?: string; /** The largest copy: a TIFF scan or a big picture. */ full?: string;
  /** Survey id, shared by every sheet of one building. */ set?: string; survey?: 'HABS' | 'HAER' | 'HALS';
  /** Paper size in inches, when the archive gives it. */ paper?: [number, number];
  /** Pixel size of `full`, when known. */ size?: [number, number]; model?: string; about?: string;
}
export interface Found { drawings: Drawing[]; total: number; more: boolean }

export const SOURCES: Record<DrawingSource, { name: string; what: string; home: string }> = {
  loc: { name: 'Library of Congress', what: 'Measured drawings of American buildings, bridges, machines and landscapes', home: 'https://www.loc.gov/pictures/collection/hh/' },
  commons: { name: 'Wikimedia Commons', what: 'Patent and technical drawings from archives around the world', home: 'https://commons.wikimedia.org/wiki/Category:Technical_drawings' },
  smithsonian: { name: 'Smithsonian 3D', what: 'Objects scanned in three dimensions', home: 'https://3d.si.edu/' },
  nasa: { name: 'NASA reports', what: 'Engineering reports with their drawings', home: 'https://ntrs.nasa.gov/' },
};

const clean = (s: unknown, max = 300) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** Only links to the archive itself ever reach the page. */
export const from = (u: unknown, ...hosts: string[]): string | undefined => {
  try { const x = new URL(String(u)); return x.protocol === 'https:' && hosts.some(h => x.hostname === h || x.hostname.endsWith(`.${h}`)) ? x.href : undefined; } catch { return undefined; }
};

const kept = new Map<string, { at: number; v: Promise<any> }>();
/** Ask once, keep the answer for the visit, and give up after 20 seconds. */
function ask(url: string): Promise<any> {
  const hit = kept.get(url); if (hit && Date.now() - hit.at < 3_600_000) return hit.v;
  const v = fetch(url, { signal: AbortSignal.timeout(20_000) }).then(r => { if (r.status === 429) throw new Error('This archive is asking everyone to slow down. Wait a few minutes, then try again.'); if (!r.ok) throw new Error('This archive is not answering right now. Try again in a moment.'); return r.json(); })
    .catch(e => { kept.delete(url); throw e instanceof TypeError || e?.name === 'TimeoutError' || e instanceof SyntaxError ? new Error('This archive is not answering right now. Try again in a moment.') : e; });
  if (kept.size > 200) kept.delete(kept.keys().next().value!);
  kept.set(url, { at: Date.now(), v }); return v;
}

// ── Library of Congress ─────────────────────────────────────────────────────
const LOC = 'https://www.loc.gov/pictures/', LOC_RIGHTS = 'https://www.loc.gov/rr/print/res/114_habs.html', PER = 72;
/** One search result from the prints catalogue, if it is a drawing. */
export function fromLoc(r: any): Drawing | null {
  const m = /^([a-z]{2}\d{4})\.sheet\.([0-9a-z]+)$/i.exec(String(r?.pk ?? '')), image = from(r?.image?.full, 'loc.gov'); if (!m || !image) return null;
  const all = clean(r.title, 600), cut = all.lastIndexOf(' - '), subject = cut > 0 ? all.slice(cut + 3) : all;
  // "HABS PA,25-ERI,5- (sheet 1 of 2)" is a shelf number, not a title.
  const own = (cut > 0 ? all.slice(0, cut) : '').replace(/^\d+(-\d+)?\.\s*/, ''), shelf = /^(HABS|HAER|HALS)\b.*\(sheet (\d+) of (\d+)\)/i.exec(own);
  const paper = /([\d.]+) x ([\d.]+) in/.exec(String(r.medium ?? '')), dir = image.replace('/service/', '/master/').replace(/[^/]+$/, '');
  return {
    id: `loc:${r.pk}`, source: 'loc', kind: 'sheet', title: shelf ? `Sheet ${shelf[2]} of ${shelf[3]}` : own || 'Measured drawing', subject,
    by: clean(r.creator, 120) || undefined, year: /\d{4}/.exec(String(r.created_published_date ?? ''))?.[0], survey: /^(HABS|HAER|HALS)/.exec(String(r.call_number ?? ''))?.[1] as Drawing['survey'],
    rights: 'No known restrictions on drawings made by the U.S. Government. Images copied from other sources may be restricted.', rightsUrl: LOC_RIGHTS,
    pageUrl: `${LOC}collection/hh/item/${m[0]}/`, credit: `Library of Congress, Prints & Photographs Division, ${clean(r.reproduction_number || r.call_number, 80)}`,
    thumb: from(r.image.thumb, 'loc.gov'), image: image.replace(/r\.jpg$/, 'v.jpg'), full: `${dir}${m[2]}.tif`, set: m[1], paper: paper ? [+paper[1], +paper[2]] : undefined,
  };
}
async function loc(q: string, page: number): Promise<Found> {
  // Every drawing's record gives its paper size, "(D size)", and no photograph's does.
  const d = await ask(`${LOC}search/?${new URLSearchParams({ q: `${q} size`, co: 'hh', fo: 'json', c: String(PER), sp: String(page) })}`);
  return { drawings: (d.results ?? []).map(fromLoc).filter(Boolean), total: Number(d.search?.hits) || 0, more: !!d.pages?.next };
}
/** Every drawn sheet of one building or bridge, in order. */
export async function sheetsOf(set: string): Promise<Drawing[]> {
  if (!/^[a-z]{2}\d{4}$/i.test(set)) return [];
  const d = await ask(`${LOC}search/?${new URLSearchParams({ q: `${set} size`, co: 'hh', fo: 'json', c: '100' })}`);
  return (d.results ?? []).map(fromLoc).filter((x: Drawing | null): x is Drawing => x?.set === set).sort((a: Drawing, b: Drawing) => a.id.localeCompare(b.id));
}

/** A sheet from our own hand-checked list (data/blueprintArchive.ts), opened the same way. */
export function fromBlueprint(b: { title: string; locUrl: string; location: string; delineator?: string; surveyDate?: string; sheetLabel?: string; callNumber?: string }): Drawing | null {
  const m = /\/((([a-z]{2})(\d{2})\d{2})\.sheet\.(\d{5})([a-z]))\//.exec(b.locUrl); if (!m) return null;
  const dir = (kind: string) => `https://tile.loc.gov/storage-services/${kind}/pnp/habshaer/${m[3]}/${m[3]}${m[4]}00/${m[2]}/sheet/${m[5]}`;
  return { id: `loc:${m[1]}`, source: 'loc', kind: 'sheet', title: b.sheetLabel ?? b.title, subject: `${b.title}, ${b.location}`, by: b.delineator, year: /\d{4}/.exec(b.surveyDate ?? '')?.[0], rights: 'No known restrictions on drawings made by the U.S. Government. Images copied from other sources may be restricted.', rightsUrl: LOC_RIGHTS, pageUrl: b.locUrl,
    credit: `Library of Congress, Prints & Photographs Division, ${b.callNumber ?? m[2].toUpperCase()}`, thumb: `${dir('service')}_150px.jpg`, image: `${dir('service')}v.jpg`, full: `${dir('master')}${m[6]}.tif`, set: m[2] };
}

// ── Wikimedia Commons ───────────────────────────────────────────────────────
export function fromCommons(p: any): Drawing | null {
  const i = p?.imageinfo?.[0], thumb = from(i?.thumburl, 'wikimedia.org'), page = from(i?.descriptionurl, 'wikimedia.org'), licence = clean(i?.extmetadata?.LicenseShortName?.value, 80);
  if (!thumb || !page || !licence || !/^image\/(jpeg|png|webp|svg\+xml|tiff)$/.test(i.mime) || i.width < 700) return null;
  const name = clean(p.title).replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' ').replace(/ - (DPLA|NARA) - \w+$/, ''), by = clean(i.extmetadata?.Artist?.value, 120);
  const at = (w: number) => (i.width > w || !/jpeg|png/.test(i.mime) ? thumb.replace(/\/\d+px-/, `/${w}px-`) : from(i.url, 'wikimedia.org'));
  return { id: `commons:${p.pageid}`, source: 'commons', kind: 'sheet', title: name, subject: clean(i.extmetadata?.ImageDescription?.value, 160) || name, by: by || undefined, year: /\b1[5-9]\d\d|\b20\d\d/.exec(clean(i.extmetadata?.DateTimeOriginal?.value))?.[0],
    rights: licence, rightsUrl: from(i.extmetadata?.LicenseUrl?.value, 'creativecommons.org', 'wikimedia.org'), pageUrl: page, credit: `${by ? `${by}, ` : ''}${licence}, via Wikimedia Commons`, thumb, image: at(1280), full: at(3840), size: [i.width, i.height] };
}
async function commons(q: string, page: number): Promise<Found> {
  const one = (search: string) => ask(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: search, gsrnamespace: '6', gsrlimit: '20', gsroffset: String((page - 1) * 20), prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '330', iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|DateTimeOriginal|ImageDescription' })}`);
  const got = await Promise.allSettled([one(`${q} intitle:"patent drawing"`), one(`${q} deepcat:"Technical drawings"`)]);
  if (got.every(g => g.status === 'rejected')) throw (got[0] as PromiseRejectedResult).reason;
  const pages = got.flatMap(g => (g.status === 'fulfilled' ? Object.values<any>(g.value.query?.pages ?? {}).sort((a, b) => a.index - b.index) : []));
  const drawings = [...new Map(pages.map(fromCommons).filter((x): x is Drawing => !!x).map(x => [x.id, x])).values()];
  return { drawings, total: drawings.length, more: got.some(g => g.status === 'fulfilled' && !!g.value.continue) };
}

// ── Smithsonian 3D ──────────────────────────────────────────────────────────
/** One entry per object. `model` is set only when there is a plain GLB that Build can open. */
export function fromSmithsonian(rows: any[]): Drawing[] {
  const by = new Map<string, Drawing>();
  for (const r of rows ?? []) {
    const c = r?.content ?? {}, id = /^3d_package:[0-9a-f-]{36}$/.exec(String(c.model_url ?? ''))?.[0], uri = from(c.uri, 'si.edu'); if (!id || !uri) continue;
    const d: Drawing = by.get(id) ?? { id: `smithsonian:${id}`, source: 'smithsonian', kind: 'scan3d', title: clean(r.title, 160), subject: 'Scanned from the real object', rights: 'Rights differ by object. Read the object’s page before you reuse it.', rightsUrl: 'https://www.si.edu/termsofuse', pageUrl: `https://3d-api.si.edu/voyager/${id}`, credit: 'Smithsonian Institution, 3D Digitization' };
    if (/\.jpe?g$|\.png$/i.test(uri)) { if (c.quality === 'Medium' || !d.image) d.image = uri; if (c.quality === 'Low' || !d.thumb) d.thumb = uri; }
    else if (!d.model && c.usage === 'Download3D' && /^glb$/i.test(c.file_type ?? '') && !/draco/i.test(uri)) d.model = uri;
    by.set(id, d);
  }
  return [...by.values()].filter(d => d.thumb);
}
async function smithsonian(q: string, page: number): Promise<Found> {
  const d = await ask(`https://3d-api.si.edu/api/v1.0/content/file/search?${new URLSearchParams({ q, rows: '1000', start: String((page - 1) * 1000) })}`), drawings = fromSmithsonian(d.rows);
  return { drawings, total: drawings.length, more: Number(d.rowCount) > page * 1000 };
}

// ── NASA, through our server ────────────────────────────────────────────────
/** Only reports NASA marks as free to use, public, and outside export control. */
export function fromNasa(r: any): Drawing | null {
  const e = r?.exportControl ?? {}, pdf = (r?.downloads ?? []).map((x: any) => x?.links?.pdf ?? x?.links?.original).find((x: unknown) => typeof x === 'string' && x.startsWith('/api/citations/'));
  if (r?.distribution !== 'PUBLIC' || r?.copyright?.determinationType !== 'GOV_PUBLIC_USE_PERMITTED' || e.isExportControl !== 'NO' || e.ear !== 'NO' || e.itar !== 'NO' || !/^\d+$/.test(String(r.id))) return null;
  return { id: `nasa:${r.id}`, source: 'nasa', kind: 'report', title: clean(r.title), subject: clean(r.center?.name, 120) || 'NASA', by: clean((r.authorAffiliations ?? []).slice(0, 3).map((a: any) => a?.meta?.author?.name).filter(Boolean).join(', '), 160) || undefined, year: /\d{4}/.exec(String(r.publications?.[0]?.publicationDate ?? r.submittedDate ?? ''))?.[0],
    rights: 'Work of the U.S. Government. Public use permitted.', rightsUrl: 'https://sti.nasa.gov/disclaimers/', pageUrl: `https://ntrs.nasa.gov/citations/${r.id}`, credit: `NASA Technical Reports Server, document ${r.id}`, about: clean(r.abstract, 320) || undefined, full: pdf ? `https://ntrs.nasa.gov${encodeURI(decodeURI(pdf))}` : undefined };
}
async function nasa(q: string, page: number): Promise<Found> { return ask(`/api/museum/reports?${new URLSearchParams({ q, page: String(page) })}`); }

const ASK: Record<DrawingSource, (q: string, page: number) => Promise<Found>> = { loc, commons, smithsonian, nasa };
export async function findDrawings(source: DrawingSource, q: string, page = 1): Promise<Found> {
  const words = q.replace(/["<>\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return words ? ASK[source](words, page) : { drawings: [], total: 0, more: false };
}

/** What each field might look for first. */
export const FIRST_LOOK: Record<string, string[]> = {
  architecture: ['courthouse', 'Frank Lloyd Wright', 'church plan', 'lighthouse', 'Detroit'], engineering: ['truss bridge', 'steam engine', 'dam', 'covered bridge', 'blast furnace'],
  physics: ['wind tunnel', 'observatory', 'laboratory'], astronomy: ['observatory', 'telescope', 'launch complex'], history: ['fort', 'plantation', 'railroad station'], archaeology: ['mission church', 'pueblo', 'mound'],
  earth: ['dam', 'canal', 'mine'], botany: ['greenhouse', 'garden', 'arboretum'], default: ['bridge', 'lighthouse', 'mill', 'observatory', 'Detroit'],
};

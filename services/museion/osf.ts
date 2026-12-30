// Reads a project from the Open Science Framework (OSF). It runs in the researcher's browser, so a key to a private OSF project
// goes from them to OSF and never to Plajah. OSF refuses web pages without a key, so public projects are read through routes/museionOsf.ts.
// The server itself uses only `checkOsf`, to confirm who a public project lists.
// OSF projects become read-only on 19 February 2027. Reading public ones keeps working.
const API = 'https://api.osf.io/v2', MAX_FILE = 1024 ** 3;
/** OSF answers about 100 requests an hour from one place without a key, and everyone on Plajah without a key shares one place. */
const SHARE = 60;

export interface OsfPerson { id?: string; name: string; orcid?: string; /** in the citation */ cited: boolean; role: 'admin' | 'write' | 'read' }
export interface OsfPart { id: string; title: string; about: string; parent?: string; public: boolean; created: number; modified: number; license?: string; people: string[]; elsewhere: string[] }
export interface OsfFile { part: string; path: string; size: number; at: number; sha256?: string; get?: string; page?: string }
export interface OsfWiki { part: string; name: string; at: number; text: string }
export interface OsfEvent { at: number; who: string; did: string; what?: string; part: string }
export interface OsfPlan { id: string; title: string; at: number; doi?: string }
export interface OsfHead { id: string; title: string; about: string; created: number; modified: number; public: boolean; doi?: string; license?: string; tags: string[]; people: OsfPerson[] }
export interface OsfCopy extends OsfHead { parts: OsfPart[]; files: OsfFile[]; wikis: OsfWiki[]; events: OsfEvent[]; plans: OsfPlan[]; /** what could not be brought, in words */ notes: string[] }
/** What a project keeps about where it came from. Never edited afterwards. */
export interface Origin {
  from: 'OSF'; id: string; url: string; at: number; by: string; title: string; doi?: string; license?: string; public: boolean; created: number; modified: number;
  people: OsfPerson[]; plans: OsfPlan[]; count: { parts: number; files: number; bytes: number; wikis: number; events: number }; notes: string[];
  /** fingerprints of the full copy, in order */ pieces: string[]; /** when our server saw the same title and people on OSF itself */ checked?: number; copied?: { at: number; by: string; files: number; bytes: number; missed: number };
}
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export class OsfProblem extends Error { constructor(message: string, public needsKey = false) { super(message); } }

export function osfId(s: string): string | null {
  const t = s.trim(), m = /^(?:https?:\/\/)?(?:www\.)?osf\.io\/(?:project\/)?([a-z0-9]{5})(?:[/?#]|$)/i.exec(t) ?? /^(?:https?:\/\/)?(?:dx\.)?(?:doi\.org\/)?10\.17605\/osf\.io\/([a-z0-9]{5})$/i.exec(t) ?? /^([a-z0-9]{5})$/i.exec(t);
  return m ? m[1].toLowerCase() : null;
}
const clean = (v: unknown) => String(v ?? '').replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"' } as Record<string, string>)[e] ?? "'").trim();
const time = (v: unknown) => { const s = String(v ?? ''), t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`); return Number.isFinite(t) ? t : 0; };
const orcidOf = (u: any) => { const o = u?.external_identity?.ORCID; return o?.status === 'VERIFIED' && /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(o.id) ? o.id as string : undefined; };
const more = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

function reader(f: Fetch, key?: string, signal?: AbortSignal) {
  const auth: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {};
  /** The key only ever goes to OSF, even if an answer names another address. */
  const mine = (u: string) => { const h = new URL(u); return h.protocol === 'https:' && (h.hostname === 'osf.io' || h.hostname.endsWith('.osf.io')); };
  let asked = 0, roomy = !!key;
  const get = async (path: string, plain = false): Promise<any> => {
    if (++asked > SHARE && !roomy) throw new OsfProblem('This project is too large to read without an OSF key. Making one is free and takes a minute. Add it below.', true);
    const url = path.startsWith('http') ? path : API + path; if (!mine(url)) throw new OsfProblem('OSF sent an address that is not its own, so reading stopped.');
    for (let i = 0; ; i++) {
      let r: Response; try { r = await f(url, { headers: { Accept: plain ? '*/*' : 'application/vnd.api+json', ...auth }, signal }); } catch (e: any) { if (signal?.aborted) throw e; if (i < 2) { await new Promise(z => setTimeout(z, 600 * (i + 1))); continue; } throw new OsfProblem(e instanceof TypeError || !e?.message ? 'Could not reach OSF. Check your connection and try again.' : e.message); }
      if (r.headers.get('X-Osf-Room')) roomy = true;
      if (r.ok) return plain ? r.text() : r.json();
      if (r.status >= 500 && i < 2) { await new Promise(z => setTimeout(z, 800 * (i + 1))); continue; }
      if (r.status === 429) throw new OsfProblem(key ? 'OSF says it has had too many requests. Wait an hour and try again.' : 'OSF limits how much it gives without a key. Add your OSF key below, or try again in an hour.', !key);
      if (r.status === 401 || r.status === 403) throw new OsfProblem(key ? 'That OSF key does not open this project. Check the key, and that your OSF account can see the project.' : 'This project is private. Add your OSF key below to bring it in.', true);
      if (r.status === 404 || r.status === 410) throw new OsfProblem('OSF has no project at that address. It may be a file, a preprint or a registration, or it was deleted.');
      throw new OsfProblem(`OSF is not answering properly right now (${r.status}). Try again later.`);
    }
  };
  const pages = async (first: any, max: number, on?: (n: number) => void) => { const out = [...(first?.data ?? [])]; let next = first?.links?.next, n = 1; while (next && n < max) { const p = await get(next); out.push(...(p.data ?? [])); next = p.links?.next; n++; on?.(out.length); } return { rows: out, cut: !!next }; };
  return { get, pages, auth };
}
type Reader = ReturnType<typeof reader>;
const person = (c: any): OsfPerson | null => { const u = c?.embeds?.users?.data?.attributes, name = clean(c?.attributes?.unregistered_contributor || u?.full_name).slice(0, 120); return name ? more({ id: c.relationships?.users?.data?.id, name, orcid: orcidOf(u), cited: !!c.attributes?.bibliographic, role: ['admin', 'write'].includes(c.attributes?.permission) ? c.attributes.permission : 'read' }) as OsfPerson : null; };
const head = (d: any, people: OsfPerson[]): OsfHead => { const a = d.attributes, e = d.embeds ?? {}, doi = (e.identifiers?.data ?? []).find((x: any) => x.attributes?.category === 'doi')?.attributes.value; return more({ id: d.id, title: clean(a.title).slice(0, 200) || 'OSF project', about: clean(a.description), created: time(a.date_created), modified: time(a.date_modified), public: !!a.public, doi, license: clean(e.license?.data?.attributes?.name) || undefined, tags: (a.tags ?? []).map(clean).slice(0, 40), people }); };
const WITH = 'embed=contributors&embed=license&embed=identifiers';

/** Title, dates and people, as OSF itself shows them to anyone. Null when it is private or OSF is not answering. */
export async function checkOsf(id: string, f: Fetch = fetch, key?: string): Promise<OsfHead | null> {
  try { const r = reader(f, key, AbortSignal.timeout(15_000)), d = (await r.get(`/nodes/${id}/?${WITH}`)).data; if (!d?.attributes?.public) return null; const c = await r.pages(d.embeds?.contributors, 60); return c.cut ? null : head(d, c.rows.map(person).filter((x): x is OsfPerson => !!x)); } catch { return null; }
}

/** Works through a list a few at a time. */
async function each<T>(list: readonly T[], n: number, go: (x: T) => Promise<void>) { const left = [...list], run = async () => { for (let x = left.shift(); x !== undefined; x = left.shift()) await go(x); }; await Promise.all(Array.from({ length: n }, () => run().catch(e => { left.length = 0; throw e; }))); }

export async function readOsf(id: string, o: { key?: string; fetch?: Fetch; signal?: AbortSignal; say?: (s: string) => void } = {}): Promise<OsfCopy> {
  const r = reader(o.fetch ?? ((u, i) => fetch(u, i)), o.key?.trim() || undefined, o.signal), say = o.say ?? (() => {}), notes: string[] = []; say('Opening the project…');
  const first = (await r.get(`/nodes/${id}/?${WITH}&embed=files`)).data, root = first.relationships?.root?.data?.id ?? id;
  // First only names and parents, which is quick. OSF needs a minute or more to describe a hundred components at once, so those come in small groups.
  let nodes = [first]; if (first.relationships?.children) { const all = await r.pages(await r.get(`/nodes/?filter[root]=${root}&page[size]=100&fields[nodes]=title,parent`), 10, n => say(`Found ${n} components…`)); if (all.cut) notes.push('This project has over 1,000 components. Only the first 1,000 were read.');
    // Everything under the one asked for, which may itself be a component.
    const kids = new Map<string, string[]>(); for (const n of all.rows) { const p = n.relationships?.parent?.data?.id; if (p) kids.set(p, [...(kids.get(p) ?? []), n.id]); } const under = (id: string): string[] => (kids.get(id) ?? []).flatMap(k => [k, ...under(k)]), want = under(id), groups: string[][] = []; for (let i = 0; i < want.length; i += 20) groups.push(want.slice(i, i + 20));
    const got = new Map<string, any>(); await each(groups, 3, async g => { for (const n of (await r.pages(await r.get(`/nodes/?filter[id]=${g.join(',')}&page[size]=20&${WITH}&embed=files`), 3)).rows) got.set(n.id, n); say(`Reading ${got.size} of ${want.length} components…`); });
    nodes = [first, ...want.flatMap(k => got.get(k) ?? [])]; if (nodes.length <= want.length) notes.push(`${want.length + 1 - nodes.length} components could not be opened.`); }
  const known = new Map<string, OsfPerson>(), listed = new Map<string, OsfPerson[]>(), rank = { admin: 2, write: 1, read: 0 };
  for (const n of nodes) { const c = await r.pages(n.embeds?.contributors, 100, k => say(`Reading ${k} people…`)); if (c.cut) notes.push(`Not everyone listed on “${clean(n.attributes.title)}” could be read.`); const l = c.rows.map(person).filter((x): x is OsfPerson => !!x); listed.set(n.id, l); for (const p of l) { const k = p.id ?? p.name, was = known.get(k); known.set(k, was ? { ...was, cited: was.cited || p.cited, role: rank[p.role] > rank[was.role] ? p.role : was.role } : p); } }
  const parts: OsfPart[] = nodes.map(n => { const h = head(n, []); return more({ id: n.id, title: h.title, about: h.about.slice(0, 4000), parent: n === first ? undefined : n.relationships?.parent?.data?.id, public: h.public, created: h.created, modified: h.modified, license: h.license, people: listed.get(n.id)!.map(p => p.name), elsewhere: (n.embeds?.files?.data ?? []).map((x: any) => String(x.attributes?.provider ?? '')).filter((x: string) => x && x !== 'osfstorage') }) as OsfPart; });
  const files: OsfFile[] = [], wikis: OsfWiki[] = [], events: OsfEvent[] = [], seen = new Set<string>();
  /** One part of the project failing should not lose the rest. A limit or a bad key stops everything, so nobody mistakes half for all. */
  const some = async (what: string, go: () => Promise<void>) => { try { await go(); } catch (e: any) { if (o.signal?.aborted || (e instanceof OsfProblem && (e.needsKey || /too many/.test(e.message)))) throw e; notes.push(`${what} could not be read: ${e.message}`); } };
  let at = 0; await each(nodes.map((n, i) => [i, n] as const), 4, async ([i, n]) => {
    const name = parts[i].title, of = nodes.length > 1 ? ` (${++at} of ${nodes.length})` : ''; say(`Listing files in ${name}${of}…`);
    await some(`Files in “${name}”`, async () => { let k = 0; for (let wave = [`/nodes/${n.id}/files/osfstorage/?page[size]=100`]; wave.length;) { const queue: string[] = []; if ((k += wave.length) > 5000) { notes.push(`“${name}” has too many folders. Some files are not listed.`); break; } await each(wave, 3, async u => { const l = await r.pages(await r.get(u), 200);
      for (const x of l.rows) { const a = x.attributes; if (a.kind === 'folder') { const f = x.relationships?.files?.links?.related?.href; if (f) queue.push(`${f}${f.includes('?') ? '&' : '?'}page[size]=100`); } else files.push(more({ part: n.id, path: clean(a.materialized_path || a.name).replace(/^\/+/, ''), size: Number(a.size) || 0, at: time(a.date_modified), sha256: a.extra?.hashes?.sha256, get: x.links?.upload, page: x.links?.html })); } }); wave = queue; } });
    if (n.attributes.wiki_enabled !== false) await some(`Wiki pages in “${name}”`, async () => { for (const w of (await r.pages(await r.get(`/nodes/${n.id}/wikis/?page[size]=100`), 10)).rows) if (w.links?.download) { const text = await r.get(w.links.download, true); if (text.trim()) wikis.push({ part: n.id, name: clean(w.attributes?.name) === 'home' ? 'Home' : clean(w.attributes?.name), at: time(w.attributes?.date_modified), text: text.slice(0, 200_000) }); } });
    say(`Reading the history of ${name}${of}…`);
    await some(`The history of “${name}”`, async () => { const l = await r.pages(await r.get(`/nodes/${n.id}/logs/?page[size]=100&embed=user`), 50, k => say(`Reading the history of ${name}${of}, ${k} entries…`)); if (l.cut) notes.push(`“${name}” has over 5,000 history entries. The newest 5,000 were read.`);
      for (const x of l.rows) { if (seen.has(x.id)) continue; seen.add(x.id); const a = x.attributes, p = a.params ?? {}, what = clean(p.path ? String(p.path).replace(/^\/+/, '') : p.page || p.title_new || p.tag || p.identifiers?.doi || '').slice(0, 200) || (Array.isArray(p.contributors) ? p.contributors : []).map((c: any) => clean(c.full_name || c.unregistered_name)).filter(Boolean).slice(0, 5).join(', '); events.push(more({ at: time(a.date), who: clean(x.embeds?.user?.data?.attributes?.full_name) || 'Someone', did: String(a.action), what, part: x.relationships?.original_node?.data?.id ?? n.id })); } });
  });
  // Read side by side, so put back in the project's own order.
  const order = new Map(parts.map((p, i) => [p.id, i])), place = (x: { part: string }) => order.get(x.part)!; files.sort((a, b) => place(a) - place(b) || (a.path < b.path ? -1 : 1)); wikis.sort((a, b) => place(a) - place(b));
  const plans: OsfPlan[] = []; say('Looking for registered plans…'); await some('Registered plans', async () => { for (const x of (await r.pages(await r.get(`/nodes/${id}/registrations/?page[size]=50&embed=identifiers`), 4)).rows) if (!x.attributes?.withdrawn) plans.push(more({ id: x.id, title: clean(x.attributes?.title).slice(0, 200), at: time(x.attributes?.date_registered), doi: (x.embeds?.identifiers?.data ?? []).find((y: any) => y.attributes?.category === 'doi')?.attributes.value })); });
  for (const p of parts) for (const e of p.elsewhere) notes.push(`“${p.title}” also links files kept in ${e}. Those stay there and are not listed.`);
  return { ...head(first, [...known.values()]), parts, files, wikis, events: events.sort((a, b) => a.at - b.at), plans, notes };
}

/** The whole copy as pieces of text small enough to store, each with its own fingerprint in the project's record. */
export const PIECE = 200_000;
export function toPieces(c: OsfCopy): string[] { const s = JSON.stringify(c), out: string[] = []; for (let i = 0; i < s.length;) { let end = Math.min(i + PIECE, s.length); if (end < s.length && /[\uD800-\uDBFF]/.test(s[end - 1])) end--; out.push(s.slice(i, end)); i = end; } return out; }
export const fromPieces = (p: string[]) => JSON.parse(p.join('')) as OsfCopy;

const DID: Record<string, string> = { project_created: 'started the project', project_created_from_draft_reg: 'started the project from a registration', embargo_initiated: 'asked to keep a registration private for now', embargo_approved: 'agreed to keep a registration private for now', embargo_terminated: 'made a registration public', registration_approved: 'approved a registration', view_only_link_added: 'made a view-only link', view_only_link_removed: 'removed a view-only link', affiliated_institution_added: 'added an institution', pointer_created: 'linked another project', node_forked: 'copied the project', updated_fields: 'changed the details', node_created: 'added the component', node_removed: 'removed a component', wiki_updated: 'edited the wiki page', wiki_deleted: 'deleted the wiki page', contributor_added: 'added', contributor_removed: 'removed', made_public: 'made it public', made_private: 'made it private', osf_storage_file_added: 'added', osf_storage_file_updated: 'updated', osf_storage_file_removed: 'removed the file', osf_storage_folder_created: 'made the folder', edit_title: 'changed the title to', edit_description: 'changed the description', tag_added: 'added the tag', tag_removed: 'removed the tag', permissions_updated: 'changed who can edit', project_registered: 'registered a plan', registration_initiated: 'started a registration', license_changed: 'changed the licence', external_ids_added: 'got a DOI', addon_file_moved: 'moved a file', addon_file_copied: 'copied a file', addon_file_renamed: 'renamed a file', checked_out: 'locked a file', checked_in: 'unlocked a file' };
export const eventText = (e: OsfEvent) => `${DID[e.did] ?? e.did.replaceAll('_', ' ')}${e.what ? ` ${e.what}` : ''}`;
export const sizeText = (n: number) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${(n / 1e3).toFixed(0)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`);

// ── Copying the files themselves ─────────────────────────────────────────────
/** Just what is needed of Plajah Drive (services/drive/client.ts). */
export interface Shelf { room: () => Promise<number>; folder: (name: string, parent: string | null) => Promise<string>; put: (file: File, parent: string, signal: AbortSignal) => Promise<unknown> }
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || 'Untitled';
/** Copies every file into a folder per component, and keeps only those that match OSF's own fingerprint. */
export async function copyFiles(c: OsfCopy, shelf: Shelf, o: { key?: string; fetch?: Fetch; signal: AbortSignal; say?: (s: string) => void; hash: (b: ArrayBuffer) => Promise<string> }): Promise<{ files: number; bytes: number; missed: { path: string; why: string }[] }> {
  const f = o.fetch ?? ((u, i) => fetch(u, i)), total = c.files.reduce((n, x) => n + x.size, 0), room = await shelf.room(); if (total > room) throw new OsfProblem(`These files need ${sizeText(total)} and your Drive has ${sizeText(Math.max(0, room))} free.`);
  const top = await shelf.folder(safe(`${c.title} (from OSF)`), null), made = new Map<string, Promise<string>>(), names = new Map(c.parts.map(p => [p.id, p.title])), missed: { path: string; why: string }[] = []; let files = 0, bytes = 0, at = 0;
  const twice = new Map<string, number>(); for (const p of c.parts) twice.set(p.title, (twice.get(p.title) ?? 0) + 1);
  const into = (part: string, dirs: string[]): Promise<string> => { const k = [part, ...dirs].join('/'); let g = made.get(k); if (!g) { g = dirs.length ? into(part, dirs.slice(0, -1)).then(p => shelf.folder(safe(dirs[dirs.length - 1]), p)) : c.parts.length > 1 ? shelf.folder(safe((twice.get(names.get(part)!) ?? 0) > 1 ? `${names.get(part)} (${part})` : names.get(part)!), top) : Promise.resolve(top); made.set(k, g); } return g; };
  const one = async (x: OsfFile) => { const dirs = x.path.split('/'), name = dirs.pop()!; try {
    if (!x.get || !/^https:\/\/files\.osf\.io\//.test(x.get)) throw new Error('OSF gave no way to download it'); if (x.size > MAX_FILE) throw new Error('it is over 1 GB, so download it from OSF yourself');
    const r = await f(x.get, { headers: o.key ? { Authorization: `Bearer ${o.key}` } : {}, signal: o.signal }); if (!r.ok) throw new Error(`OSF answered ${r.status}`); const b = await r.arrayBuffer(); if (x.sha256 && (await o.hash(b)) !== x.sha256) throw new Error('it did not match OSF’s own fingerprint');
    await shelf.put(new File([b], safe(name), { type: r.headers.get('content-type') || 'application/octet-stream' }), await into(x.part, dirs), o.signal); files++; bytes += b.byteLength;
  } catch (e: any) { if (o.signal.aborted) throw e; missed.push({ path: `${names.get(x.part)}/${x.path}`, why: e?.message || 'unknown reason' }); } };
  const work = [...c.files], run = async () => { for (let x = work.shift(); x; x = work.shift()) { o.say?.(`Copying ${++at} of ${c.files.length}: ${x.path}`); await one(x); } }; await Promise.all([run(), run(), run()]);
  return { files, bytes, missed };
}

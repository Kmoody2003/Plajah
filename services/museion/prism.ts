// Moving papers here from OpenAI Prism (or Overleaf, or any LaTeX folder) before it closes. Everything is read on this device.
// OpenAI sends one archive with all of a person's ChatGPT data; only its Prism folder is opened, never the chats beside it.
import { listZip, ZipProblem, type ZipItem } from './zipRead';
import { readBib, type Ref } from './refs';
import { mainFile, readTex, type TexPaper } from './tex';
import { sizeText, type Shelf } from './osf';

/** Requests close on this day, and OpenAI deletes what is left a month later. */
export const PRISM_ASK_BY = Date.UTC(2027, 0, 1), PRISM_GONE = Date.UTC(2027, 1, 1);
export type PrismFile = ZipItem;
export interface PrismProject { name: string; files: PrismFile[]; /** talks with the assistant, kept out unless asked for */ chats: PrismFile[]; bytes: number }
export interface PrismPaper extends TexPaper { main: string; refs: Ref[]; /** pictures that could not be found or drawn */ blank: string[] }
export class PrismProblem extends Error {}
const MOST = 5000, ROOM = 2 * 1024 ** 3, isTex = (p: string) => /\.(tex|ltx)$/i.test(p), isChat = (p: string) => /\.json$/i.test(p) && /(conversation|chat|message|thread|assistant)/i.test(p.split('/').pop()!), base = (p: string) => p.split('/').pop()!, dot = (p: string) => p.replace(/\.zip$/i, '');

const project = (name: string, files: PrismFile[]): PrismProject => {
  const own = files.filter(f => !isChat(f.path)), bytes = own.reduce((n, f) => n + f.size, 0);
  if (files.length > MOST) throw new PrismProblem(`“${name}” has over ${MOST.toLocaleString()} files, which is too many to bring in at once.`); if (bytes > ROOM) throw new PrismProblem(`“${name}” is ${sizeText(bytes)}. This page takes projects up to 2 GB.`);
  return { name, files: own.sort((a, b) => (a.path < b.path ? -1 : 1)), chats: files.filter(f => isChat(f.path)), bytes };
};
/** Drops folders that hold everything else, so "My paper/main.tex" is just "main.tex". */
const bare = (files: PrismFile[]): PrismFile[] => { let f = files; for (;;) { const top = f[0]?.path.split('/')[0]; if (!top || !f.every(x => x.path.startsWith(`${top}/`))) return f; f = f.map(x => ({ ...x, path: x.path.slice(top.length + 1) })); } };
const inside = async (z: PrismFile): Promise<PrismFile[]> => bare(await listZip(await z.open()));

async function sort(all: PrismFile[], name: string): Promise<PrismProject[]> {
  const under = (f: PrismFile) => { const s = f.path.split('/'), i = s.findIndex(x => /^prism(\.zip)?$/i.test(x)); return i >= 0 && i < s.length - 1 ? s.slice(i + 1).join('/') : null; };
  const packed = all.find(f => /(^|\/)prism[^/]*\.zip$/i.test(f.path) && !all.some(x => under(x) !== null)); if (packed) return sort((await listZip(await packed.open())).map(f => ({ ...f, path: under(f) ?? f.path })).map(f => ({ ...f, path: `Prism/${f.path}` })), name);
  const prism = all.flatMap(f => { const p = under(f); return p === null ? [] : [{ ...f, path: p }]; });
  if (!prism.length && !all.some(f => isTex(f.path))) { if (all.some(f => /(^|\/)(conversations[^/]*\.json|chat\.html)$/i.test(f.path))) throw new PrismProblem('This is your ChatGPT data, but it has no Prism folder. Prism projects belong to the account that made them, so check you asked from that account.'); const zips = all.filter(f => /\.zip$/i.test(f.path)); if (!zips.length) throw new PrismProblem('There is no LaTeX paper in here.'); return groups(zips, name); }
  return groups(prism.length ? prism : all, name, !prism.length);
}
async function groups(files: PrismFile[], name: string, loose = false): Promise<PrismProject[]> {
  const out: PrismProject[] = [], by = new Map<string, PrismFile[]>(), root: PrismFile[] = [];
  for (const f of files) { const i = f.path.indexOf('/'); if (i < 0) root.push(f); else { const k = f.path.slice(0, i); (by.get(k) ?? by.set(k, []).get(k)!).push({ ...f, path: f.path.slice(i + 1) }); } }
  // A paper at the top means its folders are its own chapters and figures, not other projects.
  if (root.some(f => isTex(f.path)) || (loose && by.size === 1)) { const f = bare(files); return [project(files.length && by.size === 1 && !root.length ? [...by.keys()][0] : name, f)]; }
  for (const [k, f] of by) { const zip = f.length === 1 && /\.zip$/i.test(f[0].path) ? f[0] : null; out.push(project(k, zip ? await inside(zip) : bare(f))); } for (const z of root.filter(f => /\.zip$/i.test(f.path))) out.push(project(dot(base(z.path)), await inside(z)));
  return out.filter(p => p.files.length).sort((a, b) => a.name.localeCompare(b.name));
}
/** One zip, or the files of a chosen folder. */
export async function readPrism(from: File | File[]): Promise<PrismProject[]> {
  try {
    if (!Array.isArray(from)) { const h = new Uint8Array(await from.slice(0, 4).arrayBuffer()); if (h[0] !== 0x50 || h[1] !== 0x4b) { if (isTex(from.name)) return [project(from.name.replace(/\.\w+$/, ''), [{ path: from.name, size: from.size, at: from.lastModified, open: async () => from }])]; throw new PrismProblem('Choose the zip you were sent, or the folder if you already unpacked it.'); } const all = await sort(await listZip(from), dot(from.name)); if (!all.length) throw new PrismProblem('The Prism folder in here is empty.'); return all; }
    const files = from.map(f => ({ path: (f as any).webkitRelativePath || f.name, size: f.size, at: f.lastModified, open: async () => f as Blob })).filter(f => !/(^|\/)(\.git|__MACOSX|\.DS_Store|Thumbs\.db)(\/|$)/.test(f.path)); if (!files.length) throw new PrismProblem('That folder is empty.');
    const all = await sort(files, files[0].path.split('/')[0]); if (!all.length) throw new PrismProblem('The Prism folder in here is empty.'); return all;
  } catch (e) { throw e instanceof ZipProblem ? new PrismProblem(e.message) : e; }
}

const TEXT = /\.(tex|ltx|bib|bbl|sty|cls|def)$/i, SHOW = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'pdf'];
/** Text of a file saved by any editor: UTF-8 first, then the older Western encoding. */
const words = async (b: Blob) => { const a = await b.arrayBuffer(); try { return new TextDecoder('utf-8', { fatal: true }).decode(a); } catch { return new TextDecoder('windows-1252').decode(a); } };
/** Reads the paper itself. `draw` turns a picture file into something Tutto can show, or null. */
export async function readPaper(p: PrismProject, draw: (f: PrismFile) => Promise<string | null> = async () => null, say: (s: string) => void = () => {}): Promise<PrismPaper | null> {
  const files = new Map<string, string>(); for (const f of p.files) if (TEXT.test(f.path) && f.size < 20e6) files.set(f.path, await words(await f.open()));
  const main = mainFile(files); if (!main) return null; const refs = [...files].filter(([k]) => /\.bib$/i.test(k)).flatMap(([, t]) => readBib(t)), bbl = files.get(main.replace(/\.\w+$/, '.bbl')) ?? [...files].find(([k]) => /\.bbl$/i.test(k))?.[1];
  // No .bib, but LaTeX's own finished list is here: use that.
  if (!refs.length && bbl && /thebibliography/.test(bbl)) files.set(main, files.get(main)!.replace(/\\bibliography\s*\{[^}]*\}/, () => bbl));
  const first = readTex(main, files, refs), all = [...files.values()].join('\n'), dirs = ['', main.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : '', ...[...(/\\graphicspath\s*\{((?:\s*\{[^}]*\})+)\s*\}/.exec(all)?.[1] ?? '').matchAll(/\{([^}]*)\}/g)].map(m => m[1])];
  const tidy = (s: string) => { const o: string[] = []; for (const x of s.split('/')) if (x === '..') o.pop(); else if (x && x !== '.') o.push(x); return o.join('/').toLowerCase(); }, at = new Map(p.files.map(f => [f.path.toLowerCase(), f])), find = (n: string) => { for (const d of dirs) { for (const e of ['', ...SHOW.map(x => `.${x}`)]) { const f = at.get(tidy(`${d}/${n}${e}`)); if (f) return f; } } const b = base(n).toLowerCase(); return p.files.find(f => { const x = base(f.path).toLowerCase(); return x === b || SHOW.some(e => x === `${b}.${e}`); }); };
  const made = new Map<string, string>(), blank: string[] = []; for (const [i, n] of first.pictures.entries()) { say(`Drawing picture ${i + 1} of ${first.pictures.length}…`); const f = find(n); let src: string | null = null; if (f && f.size < 60e6) try { src = await draw(f); } catch { /* listed below */ } if (src) made.set(n, src); else blank.push(n); }
  return { ...(made.size ? readTex(main, files, refs, n => (made.has(n) ? { src: made.get(n)! } : null)) : first), main, refs, blank };
}

/** What a person can check later: every file with its own fingerprint, and the authors as the paper names them. */
export interface Manifest { from: string; project: string; title: string; authors: string[]; files: { path: string; bytes: number; sha256: string; changed: number }[] }
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || 'Untitled';
export async function copyPrism(p: PrismProject, who: { title: string; authors: string[] }, shelf: Shelf, o: { chats?: boolean; signal: AbortSignal; say?: (s: string) => void; hash: (b: ArrayBuffer) => Promise<string> }): Promise<{ manifest: Manifest; seal: string; missed: { path: string; why: string }[] }> {
  const list = o.chats ? [...p.files, ...p.chats] : p.files, need = list.reduce((n, f) => n + f.size, 0), room = await shelf.room(); if (need > room) throw new PrismProblem(`These files need ${sizeText(need)} and your Drive has ${sizeText(Math.max(0, room))} free.`);
  const top = await shelf.folder(safe(`${who.title} (from Prism)`), null), made = new Map<string, Promise<string>>(), into = (dirs: string[]): Promise<string> => { if (!dirs.length) return Promise.resolve(top); const k = dirs.join('/'); let g = made.get(k); if (!g) made.set(k, (g = into(dirs.slice(0, -1)).then(x => shelf.folder(safe(dirs[dirs.length - 1]), x)))); return g; };
  const files: Manifest['files'] = [], missed: { path: string; why: string }[] = []; let at = 0;
  const work = [...list], run = async () => { for (let f = work.shift(); f; f = work.shift()) { o.signal.throwIfAborted(); o.say?.(`Copying ${++at} of ${list.length}: ${f.path}`); const dirs = f.path.split('/'), name = dirs.pop()!; try { const b = await (await f.open()).arrayBuffer(), sha256 = await o.hash(b); await shelf.put(new File([b], safe(name), { lastModified: f.at || undefined }), await into(dirs), o.signal); files.push({ path: f.path, bytes: b.byteLength, sha256, changed: f.at }); } catch (e: any) { if (o.signal.aborted) throw e; missed.push({ path: f.path, why: e?.message || 'unknown reason' }); } } }; await Promise.all([run(), run(), run()]);
  if (!files.length && list.length) throw new PrismProblem(`None of the files could be copied: ${missed[0].why}`); files.sort((a, b) => (a.path < b.path ? -1 : 1)); const manifest: Manifest = { from: 'OpenAI Prism', project: p.name, title: who.title, authors: who.authors, files }, text = new TextEncoder().encode(JSON.stringify(manifest, null, 1));
  await shelf.put(new File([text], 'Files and fingerprints.json', { type: 'application/json' }), top, o.signal); return { manifest, seal: await o.hash(text.buffer as ArrayBuffer), missed };
}
/** The entry sealed in the project's log, so everyone named on the paper stays named here. */
export const prismEntry = (m: Manifest, seal: string, missed = 0) => `Brought in from ${m.from}: “${m.title}”.\nAuthors on the paper: ${m.authors.length ? m.authors.join(', ') : 'none written in the source'}.\n${m.files.length} ${m.files.length === 1 ? 'file' : 'files'}, ${sizeText(m.files.reduce((n, f) => n + f.bytes, 0))}${missed ? `, and ${missed} that could not be copied` : ''}. List of files and fingerprints: ${seal}`.slice(0, 4000);

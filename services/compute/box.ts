// Talks to the sealed frame that runs Python and R. What comes back is checked before it is shown: the code inside is not trusted.
import type { Around, Output } from './run';
import { PICTURE, type Lang, type Shelf } from './langs';

export interface BoxFile { name: string; sha256: string; data: ArrayBuffer }
export interface BoxDone { why?: string; shared?: Shelf; versions?: Record<string, string> }
const START = 240_000, RUN = 300_000;
/** Files each language already holds, so a big one is not copied on every run. */
const sent = new Set<string>();
let frame: HTMLIFrameElement | null = null, port: MessagePort | null = null, opening: Promise<MessagePort> | null = null;

function close() { port?.close(); frame?.remove(); frame = null; port = null; opening = null; sent.clear(); }
function open(): Promise<MessagePort> {
  if (opening) return opening;
  return (opening = import('./boxPage').then(({ boxPage }) => new Promise<MessagePort>(ok => {
    const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1; f.title = 'Python and R'; f.style.cssText = 'position:fixed;width:1px;height:1px;left:-9px;top:-9px;border:0;visibility:hidden';
    f.onload = () => { const c = new MessageChannel(); f.contentWindow!.postMessage('open', '*', [c.port2]); port = c.port1; ok(c.port1); }; frame = f; f.srcdoc = boxPage(); document.body.append(f);
  })));
}

const say = (v: unknown, n = 20_000) => String(v ?? '').slice(0, n);
/** Only the shapes a cell may give, and only pictures that are part of the document. */
export function clean(raw: unknown): Output[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 200).flatMap((o: any): Output[] => {
    if (o?.kind === 'text') return [{ kind: 'text', text: say(o.text).replace(/\n+$/, '') }];
    if (o?.kind === 'error') return [{ kind: 'error', text: say(o.text, 2000), line: Math.max(1, Math.floor(Number(o.line)) || 1) }];
    if (o?.kind === 'picture') return typeof o.src === 'string' && o.src.length < 3_000_000 && PICTURE.test(o.src) ? [{ kind: 'picture', src: o.src, alt: say(o.alt, 400) }] : [{ kind: 'text', text: 'This picture is too large to show here.' }];
    if (o?.kind === 'table' && Array.isArray(o.head) && Array.isArray(o.rows)) return [{ kind: 'table', head: o.head.slice(0, 21).map((x: unknown) => say(x, 200)), rows: o.rows.slice(0, 50).map((r: unknown) => (Array.isArray(r) ? r.slice(0, 21).map(x => say(x, 200)) : [])), more: Math.max(0, Number(o.more) || 0), wide: Math.max(0, Number(o.wide) || 0) }];
    return [];
  });
}
function shelf(raw: any): Shelf {
  const out: Shelf = {}; for (const [k, v] of Object.entries<any>(raw && typeof raw === 'object' ? raw : {})) { if (typeof v === 'string') out[k] = v; else if (v && Array.isArray(v.d) && v.r * v.c === v.d.length) out[k] = { r: v.r, c: v.c, d: v.d.map((x: unknown) => (typeof x === 'string' ? Number(x.replace(/^(-?)inf$/i, '$1Infinity')) : Number(x))) }; } return out;
}
/** A sheet as comma-separated text, for R. */
export function sheetCsv(cells: Record<string, string | number>): string {
  const at = new Map<string, string>(); let R = 0, C = 0; for (const [k, v] of Object.entries(cells)) { const m = /^([A-Z]+)(\d+)$/.exec(k); if (!m || v === '') continue; const c = [...m[1]].reduce((x, ch) => x * 26 + ch.charCodeAt(0) - 64, 0); R = Math.max(R, +m[2]); C = Math.max(C, c); at.set(`${m[2]},${c}`, String(v)); }
  return Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => { const v = at.get(`${r + 1},${c + 1}`) ?? '', n = v.replace(/[$,\s]/g, ''); return n && Number.isFinite(Number(n)) ? n : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\n');
}

const out = (_: string, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v);
/** Runs cells of one language. Returns a way to stop, which also closes the frame. */
export function runInBox(lang: Lang, cells: { id: string; text: string }[], around: Around, files: BoxFile[], on: { cell: (id: string, out: Output[], ms: number) => void; status: (s: string) => void; done: (d: BoxDone) => void }, more = false): () => void {
  let over = false, t: ReturnType<typeof setTimeout>; const nice = lang === 'r' ? 'R' : 'Python';
  const end = (d: BoxDone, shut = false) => { if (over) return; over = true; clearTimeout(t); if (shut) close(); on.done(d); }, wait = (ms: number, why: string) => { clearTimeout(t); t = setTimeout(() => end({ why }, true), ms); };
  wait(START, `${nice} took too long to load. Check your connection and try again.`);
  void open().then(p => { if (over) return;
    p.onmessage = ({ data: m }) => { if (over || !m) return;
      if (m.status) { on.status(say(m.status, 200)); wait(START, `${nice} took too long to load. Check your connection and try again.`); }
      else if (m.ready) { on.status(''); wait(RUN, 'Stopped after 5 minutes. Look for a loop that never ends, or work on less data.'); }
      else if (m.cell && cells.some(c => c.id === m.cell)) { on.cell(m.cell, clean(m.out), Number(m.ms) || 0); wait(RUN, 'Stopped after 5 minutes. Look for a loop that never ends, or work on less data.'); }
      else if (m.done) end({ ...(m.why ? { why: say(m.why, 500) } : {}), shared: shelf(m.shared), versions: Object.fromEntries(Object.entries(m.versions ?? {}).slice(0, 40).map(([k, v]) => [say(k, 60), say(v, 40)])) }, !!m.why); };
    const tag = (f: BoxFile) => `${lang}/${f.name}`, fresh = files.filter(f => !sent.has(`${tag(f)}/${f.sha256}`)); for (const f of fresh) { for (const s of [...sent]) if (s.startsWith(`${tag(f)}/`)) sent.delete(s); sent.add(`${tag(f)}/${f.sha256}`); }
    p.postMessage({ lang, cells, files: fresh.map(({ name, data }) => ({ name, data })), more, given: JSON.stringify({ shared: around.shared ?? {}, data: around.data, sheets: lang === 'r' ? {} : around.sheets, csv: lang === 'r' ? Object.fromEntries(Object.entries(around.sheets).map(([k, v]) => [k, sheetCsv(v)])) : {} }, out) });
  }, () => end({ why: `${nice} could not start in this browser.` }, true));
  return () => end({ why: 'Stopped.' }, true);
}

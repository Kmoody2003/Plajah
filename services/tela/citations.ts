// Citations that stay right. The document carries its own source list, and every in-text citation and list line is worked out from it again after a change.
// Words someone edited by hand are never overwritten.
import type { TelaDoc, TelaWriterDevice } from '../../types';
import type { TelaOp } from '../../components/tela/telaOps';
import { citeAll, plainBits, type Cited } from '../museion/cite';
import { mergeRefs, type Ref } from '../museion/refs';
import { insertText, newId, normalizeRuns, paragraphIndex, paragraphText, type CharAttrs, type Paragraph, type Position, type Run, type TextStory } from '../text/model';
import { storyDiff } from '../text/document/ops';

export interface DocSources { style: string; refs: Ref[] }
export const sourcesOf = (d: TelaDoc | null | undefined): DocSources => d?.sources ?? { style: 'apa', refs: [] };
type StoryOf = (d: TelaWriterDevice) => TextStory;
const EMPTY = 'Sources you cite will be listed here.';

const writers = (d: TelaDoc): TelaWriterDevice[] => { const seen = new Set<string>(), out: TelaWriterDevice[] = []; for (const f of d.frames) for (const id of f.deviceIds) { const x = d.devices[id]; if (x?.type === 'WRITER' && !seen.has(id)) { seen.add(id); out.push(x); } } return out; };
function eachRun(ps: Paragraph[], f: (r: Run) => void) { for (const p of ps) { if (p.table) for (const row of p.table.rows) for (const c of row.cells) eachRun(c.story.paragraphs, f); else p.runs.forEach(f); } }
const mapParas = (ps: Paragraph[], f: (r: Run) => Run): Paragraph[] => { let any = false; const out = ps.map(p => { if (p.table) { let t = false; const rows = p.table.rows.map(row => ({ ...row, cells: row.cells.map(c => { const q = mapParas(c.story.paragraphs, f); if (q === c.story.paragraphs) return c; t = true; return { ...c, story: { ...c.story, paragraphs: q } }; }) })); if (!t) return p; any = true; return { ...p, table: { ...p.table, rows } }; } let hit = false; const runs = p.runs.map(r => { const n = f(r); if (n !== r) hit = true; return n; }); if (!hit) return p; any = true; return { ...p, runs: normalizeRuns(runs) }; }); return any ? out : ps; };

function restyle(r: Run, c: Cited): Run {
  const m = r.attrs?.cite; if (!m || r.text !== m.text) return r; const text = c.text(m.keys), { position: _p, ...rest } = r.attrs!, attrs: CharAttrs = { ...rest, cite: { keys: m.keys, text }, ...(c.raised ? { position: 'super' as const } : {}) };
  return text === r.text && (r.attrs!.position === 'super') === c.raised ? r : { ...r, text, attrs };
}
const itemOf = (p: Paragraph) => p.runs.find(r => r.attrs?.refItem)?.attrs?.refItem;
function lines(stories: TextStory[], c: Cited): TextStory[] {
  let at = -1, spot = 0; const old = new Map<string, Paragraph>();
  stories.forEach((s, i) => s.paragraphs.forEach((p, j) => { const m = itemOf(p); if (!m) return; if (at < 0) { at = i; spot = j; } if (!old.has(m.key)) old.set(m.key, p); })); if (at < 0) return stories;
  const like = [...old.values()][0], build = (key: string, bits: Array<{ t: string; i?: boolean; b?: boolean }>): Paragraph => {
    const was = old.get(key), text = bits.map(b => b.t).join(''), m = was && itemOf(was); if (was && m && paragraphText(was) !== m.text) return was; // edited by hand
    if (was && m?.text === text) return was; return { id: was?.id ?? newId(), styleId: (was ?? like).styleId, attrs: (was ?? like).attrs, runs: normalizeRuns(bits.map(b => ({ text: b.t, attrs: { refItem: { key, text }, ...(b.i ? { fontStyle: 'italic' as const } : {}), ...(b.b ? { fontWeight: 700 } : {}) } }))) };
  };
  const list = c.list.length ? c.list.map(l => build(l.key, l.bits)) : [build('', [{ t: EMPTY }])];
  return stories.map((s, i) => { if (!s.paragraphs.some(itemOf)) return s; const kept = s.paragraphs.filter(p => !itemOf(p)); if (i !== at) return kept.length ? { ...s, paragraphs: kept } : { ...s, paragraphs: [{ id: newId(), runs: [{ text: '' }] }] }; const before = s.paragraphs.slice(0, spot).filter(p => !itemOf(p)).length, next = [...kept.slice(0, before), ...list, ...kept.slice(before)]; return next.length === s.paragraphs.length && next.every((p, k) => p === s.paragraphs[k]) ? s : { ...s, paragraphs: next }; });
}
/** Keys in the order a reader meets them. */
export function usedKeys(stories: TextStory[]): string[] { const out: string[] = []; for (const s of stories) eachRun(s.paragraphs, r => { if (!r.attrs?.del) for (const k of r.attrs?.cite?.keys ?? []) if (!out.includes(k)) out.push(k); }); return out; }
export function refresh(stories: TextStory[], src: DocSources): TextStory[] { const c = citeAll(src.refs, usedKeys(stories), src.style); return lines(stories.map(s => { const paragraphs = mapParas(s.paragraphs, r => restyle(r, c)); return paragraphs === s.paragraphs ? s : { ...s, paragraphs }; }), c); }

/** Adds a source at the caret, or to the citation the caret is touching. `cut` removes what was typed to find it. */
export function putCite(s: TextStory, at: Position, keys: string[], cut = 0): { story: TextStory; caret: Position } {
  let i = paragraphIndex(s, at.paragraphId), pos = at.offset, story = s;
  if (cut) { const p = s.paragraphs[i]; let n = 0; const from = pos - cut, runs = p.runs.map(r => { const a = n, b = n + r.text.length; n = b; const lo = Math.max(a, from), hi = Math.min(b, pos); return hi > lo ? { ...r, text: r.text.slice(0, lo - a) + r.text.slice(hi - a) } : r; }); story = { ...s, paragraphs: s.paragraphs.map((x, k) => (k === i ? { ...p, runs: normalizeRuns(runs) } : x)) }; pos = from; }
  i = paragraphIndex(story, at.paragraphId); const p = story.paragraphs[i]; let n = 0;
  for (let k = 0; k < p.runs.length; k++) { const r = p.runs[k], a = n; n += r.text.length; const m = r.attrs?.cite; if (!m || m.text !== r.text || pos <= a || pos > n) continue; const next: Run = { ...r, attrs: { ...r.attrs, cite: { ...m, keys: [...new Set([...m.keys, ...keys])] } } }; return { story: { ...story, paragraphs: story.paragraphs.map((x, y) => (y === i ? { ...p, runs: p.runs.map((z, w) => (w === k ? next : z)) } : x)) }, caret: { paragraphId: p.id, offset: n } }; }
  // Named styles read as a word, so they want a space before them; raised numbers sit against the word.
  const text = '(cite)'; return insertText(story, { paragraphId: p.id, offset: pos }, text, { attrs: { cite: { keys, text } } });
}
/** Where a caret after a citation belongs once the citation has its real words. */
function after(s: TextStory, id: string, nth: number): number | null { const p = s.paragraphs.find(x => x.id === id); if (!p) return null; let n = 0, k = 0; for (const r of p.runs) { n += r.text.length; if (r.attrs?.cite && k++ === nth) return n; } return null; }

const patch = (d: TelaDoc, before: TextStory[], next: TextStory[], extra: TelaOp[] = []): TelaOp | null => { const w = writers(d), ops: TelaOp[] = [...extra]; w.forEach((x, i) => { const o = storyDiff({ kind: 'body' }, before[i], next[i]); if (o.length) ops.push({ type: 'WRITER_EDIT', deviceId: x.id, ops: o, label: 'Citation' } as TelaOp); }); return ops.length ? ({ type: 'BATCH', ops, label: 'Citation' } as TelaOp) : null; };
export interface Change { op: TelaOp | null; caret?: Position; deviceId?: string }

export function cite(d: TelaDoc, of: StoryOf, add: Ref[], where: { deviceId: string; at: Position; cut?: number }): Change {
  const w = writers(d), before = w.map(of), i = w.findIndex(x => x.id === where.deviceId); if (i < 0) return { op: null }; const src = sourcesOf(d), merged = mergeRefs(src.refs, add).all as Ref[], same = (a: Ref, b: Ref) => a.key === b.key || (!!a.doi && a.doi.toLowerCase() === b.doi?.toLowerCase()) || a.title.toLowerCase() === b.title.toLowerCase();
  const keys = add.map(a => (merged.find(m => m.key === a.key && same(m, a) && m.title === a.title) ?? merged.find(m => same(m, a)) ?? a).key), next: DocSources = { style: src.style, refs: merged }, put = putCite(before[i], where.at, keys, where.cut), mid = before.map((s, k) => (k === i ? put.story : s));
  let nth = -1, n = 0; for (const r of put.story.paragraphs[paragraphIndex(put.story, put.caret.paragraphId)].runs) { if (n >= put.caret.offset) break; n += r.text.length; if (r.attrs?.cite) nth++; }
  const done = refresh(mid, next), offset = after(done[i], put.caret.paragraphId, nth) ?? put.caret.offset;
  return { op: patch(d, before, done, [{ type: 'SET_SOURCES', sources: next } as TelaOp]), caret: { paragraphId: put.caret.paragraphId, offset }, deviceId: where.deviceId };
}
export function setStyle(d: TelaDoc, of: StoryOf, style: string): Change { const before = writers(d).map(of), next = { ...sourcesOf(d), style }; return { op: patch(d, before, refresh(before, next), [{ type: 'SET_SOURCES', sources: next } as TelaOp]) }; }
export function setRefs(d: TelaDoc, of: StoryOf, refs: Ref[]): Change { const before = writers(d).map(of), next = { ...sourcesOf(d), refs }; return { op: patch(d, before, refresh(before, next), [{ type: 'SET_SOURCES', sources: next } as TelaOp]) }; }
/** Numbers follow the text after paragraphs move or go. Returns nothing when all is right already. */
export function tidy(d: TelaDoc, of: StoryOf): Change { if (!d.sources) return { op: null }; const before = writers(d).map(of); return { op: patch(d, before, refresh(before, d.sources)) }; }
export const hasList = (d: TelaDoc, of: StoryOf) => writers(d).some(w => of(w).paragraphs.some(itemOf));
/** Puts the reference list at the end of the last written page. */
export function addList(d: TelaDoc, of: StoryOf): Change {
  const w = writers(d), before = w.map(of); if (!w.length || before.some(s => s.paragraphs.some(itemOf))) return { op: null }; const i = w.length - 1, s = before[i], tail = s.paragraphs.at(-1), titled = s.paragraphs.some(p => /^(references|bibliography|works cited|literature cited)$/i.test(paragraphText(p).trim())), keep = tail && !tail.table && !paragraphText(tail).trim() && s.paragraphs.length > 1 ? s.paragraphs.slice(0, -1) : s.paragraphs;
  const mid = before.map((x, k) => (k === i ? { ...x, paragraphs: [...keep, ...(titled ? [] : [{ id: newId(), styleId: 'h2', runs: [{ text: 'References' }] }]), { id: newId(), attrs: { indentStart: 28, indentFirst: -28, spaceAfter: 6 }, runs: [{ text: EMPTY, attrs: { refItem: { key: '', text: EMPTY } } }] }] } : x)), src = sourcesOf(d);
  return { op: patch(d, before, refresh(mid, src), d.sources ? [] : [{ type: 'SET_SOURCES', sources: src } as TelaOp]) };
}
export const listText = (d: TelaDoc, of: StoryOf) => { const s = sourcesOf(d); return citeAll(s.refs, usedKeys(writers(d).map(of)), s.style).list.map(l => plainBits(l.bits)); };

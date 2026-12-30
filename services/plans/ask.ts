// Answers from the sheets in their own words. Drawings speak in short notes and tables, so each note, sentence and
// schedule row is weighed on its own, with the heading above it as a hint. Nothing is made up and nothing is sent out.
import { nameOf, phrases, tablesOf } from './readSheet';
import { placeOf } from './crossCheck';
import type { PlanSheet, Where } from './types';

export interface Found { text: string; sheet: string; where: Where; score: number }
const COMMON = new Set('a an and are as at be been by call called can code do does drawing drawings for from go goes have how i in into is it its me much of on or our set sheet should show tell that the their there this to use used was we what when where which who why will with you your'.split(' '));
const stem = (w: string) => w.replace(/'s$/, '').replace(/(sses|shes|ches|xes)$/, m => m.slice(0, -2)).replace(/([^su])s$/, '$1').replace(/ies$/, 'y');
/** Words people ask with, and what a drawing prints. */
const ALSO: Record<string, string[]> = { wide: ['width'], width: ['wide'], tall: ['height'], high: ['height'], strength: ['psi', 'mpa'], thick: ['thickness', 'gauge'], insulation: ['r'], deep: ['depth'], depth: ['deep'], ceiling: ['clg', 'attic'], roof: ['roofing', 'rafter', 'truss'], floor: ['flr', 'ffe'], concrete: ['conc', 'psi'], foundation: ['footing', 'fdn'], footing: ['ftg', 'foundation'], wood: ['lumber', 'stud'], steel: ['astm'], heating: ['furnace', 'hvac', 'btu'], outlet: ['receptacle'], receptacle: ['outlet'], date: ['dated'], bolt: ['anchor'], cost: ['allowance'], paint: ['finish'], stud: ['2x4', '2x6'], frost: ['depth'] };
const words = (t: string) => (t.toLowerCase().replace(/[’`]/g, "'").match(/[a-z]+\d+[a-z]?|\d+x\d+|[a-z']{2,}|\br(?=-?\d)/g) ?? []).map(stem);
interface Unit { text: string; own: Set<string>; near: Set<string>; s: PlanSheet; box?: [number, number, number, number] }
function units(s: PlanSheet): Unit[] {
  const out: Unit[] = [], title = words(`${s.title ?? ''} ${s.kind === 'spec' ? 'specification' : ''}`), add = (text: string, head: string, box?: Unit['box']) => { const own = new Set(words(text)); if (own.size) out.push({ text, own, near: new Set([...words(head), ...title]), s, box }); }, rows = new Set<string>();
  for (const t of tablesOf(s)) for (const r of t.rows) { rows.add(r.cells[0]); const kind = /DOOR/i.test(t.title) ? 'Door ' : /WINDOW/i.test(t.title) ? 'Window ' : ''; add(`${kind}${r.cells[0]}: ${r.cells.slice(1).map((c, i) => (c ? `${(t.cols[i + 1] ?? '').toLowerCase()} ${c}` : '')).filter(Boolean).join(', ')}`, t.title, placeOf(s, r.cells[0])); }
  let head = ''; if (s.paper[0] < 900) { let run = ''; const flush = () => { if (run.trim()) add(run.trim(), head, placeOf(s, run.trim().split(' ').slice(0, 5).join(' '))); run = ''; }; for (const l of s.text.split('\n')) { const t = l.trim(); if (!t) { flush(); continue; } if (t.length < 70 && t === t.toUpperCase() && /[A-Z]{3}/.test(t)) { flush(); head = /^PART\b/.test(t) ? `${head}` : t; continue; } if (/^\d+(\.\d+)*[.)]?\s/.test(t)) flush(); run += ` ${t}`; if (/[.;:]$/.test(t) && run.length > 60) flush(); } flush(); return out; }
  for (const p of phrases(s.words, 1.6)) { if (!/[A-Za-z]{2}/.test(p.t) || rows.has(p.t)) continue; if (/^[A-Z][A-Z .&/-]{3,40}$/.test(p.t) && p.h > 9.5) { head = p.t; continue; } add(p.t, head, [p.x, p.y, p.w, p.h]); } return out;
}
const kept = new WeakMap<PlanSheet[], Unit[]>();
export function askSheets(question: string, sheets: PlanSheet[], most = 6): Found[] {
  let all = kept.get(sheets); if (!all) kept.set(sheets, all = sheets.flatMap(units)); const q = [...new Set(words(question).filter(w => !COMMON.has(w)))]; if (!q.length || !all.length) return [];
  const seen = new Map<string, number>(); for (const u of all) for (const w of u.own) seen.set(w, (seen.get(w) ?? 0) + 1); const rare = (w: string) => Math.log(1 + all!.length / (1 + (seen.get(w) ?? 0))), total = q.reduce((n, w) => n + rare(w), 0), number = /\b(how|what)\b.*\b(wide|tall|high|deep|thick|big|size|strength|load|speed|value|many|much|depth|height|width|scale)\b/i.test(question);
  const got = all.flatMap(u => { let n = 0, own = 0; for (const w of q) { const alt = ALSO[w] ?? []; if (u.own.has(w)) { n += rare(w); own++; } else if (alt.some(a => u.own.has(a))) { n += rare(w) * 0.7; own++; } else if (u.near.has(w) || alt.some(a => u.near.has(a))) n += rare(w) * 0.4; } const marks = q.filter(w => /^[a-z]+\d+[a-z]?$/.test(w)); if (!own || marks.some(m => !u.own.has(m))) return []; const score = n / total * (number && !/\d/.test(u.text.replace(/^\d+(\.\d+)*[.)]?\s/, '')) ? 0.5 : 1) * (u.text.length > 260 ? 0.85 : 1); return score >= 0.42 ? [{ text: u.text, sheet: nameOf(u.s), where: { sheet: u.s.id, words: u.text, ...(u.box ? { box: u.box } : {}) }, score }] : []; }).sort((a, b) => b.score - a.score);
  const best = got[0]?.score ?? 0, said = new Set<string>(); return got.filter(g => { const k = `${g.sheet}|${g.text.toLowerCase()}`; if (g.score < best * 0.62 || said.has(k)) return false; said.add(k); return true; }).slice(0, most);
}

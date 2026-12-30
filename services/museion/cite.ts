// Citations the way journals ask for them: in the sentence, and in the list at the end. Pure text with italics and bold marked.
import type { Csl } from './csl';
import type { Ref } from './refs';
import { isJournal, openStyle, toCsl } from './styles';

export interface Bit { t: string; i?: boolean; b?: boolean }
export interface CiteStyle { id: string; name: string; used: string; /** numbered in order of first use */ numbers?: 'round' | 'square' | 'raised'; /** two or more names: how the in-text form joins and shortens them */ and?: string; etAl?: number; comma?: string; noYear?: boolean; line: (r: Ref, year: string) => Bit[] }

interface Name { last: string; first: string }
const names = (r: Ref): Name[] => r.authors.map(a => { const i = a.indexOf(','); if (i >= 0) return { last: a.slice(0, i).trim(), first: a.slice(i + 1).trim() }; return { last: a.trim(), first: '' }; }).filter(n => n.last);
/** "Mary-Jane Ann" to "M.-J. A." with the chosen dots and gaps. */
const initials = (f: string, dot = '.', gap = ' ') => f.split(/\s+/).filter(Boolean).map(w => (/^\p{Lu}\.?(\p{Lu}\.?)+$/u.test(w) ? [...w.replace(/\./g, '')].map(c => c + dot).join(gap) : w.split('-').filter(Boolean).map(p => [...p][0].toUpperCase() + dot).join('-'))).join(gap);
const list = (a: string[], last: string, sep = ', ', two = last) => (a.length < 2 ? a.join('') : a.length === 2 ? a.join(two) : `${a.slice(0, -1).join(sep)}${last}${a.at(-1)}`);
const end = (s: string) => s.replace(/[\s.]+$/, ''), stop = (s: string) => (/[.?!]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const link = (r: Ref) => (r.doi ? `https://doi.org/${r.doi}` : r.arxivId ? `https://arxiv.org/abs/${r.arxivId}` : r.url ?? '');
const dash = (p?: string) => p?.replace(/\s*(?:--?|–|—)\s*/g, '–');
const some = (...b: (Bit | false | '' | undefined)[]) => b.filter((x): x is Bit => !!x && !!x.t);
const T = (t: string | false | undefined): Bit | false => (t ? { t } : false), I = (t?: string): Bit | false => (t ? { t, i: true } : false), B = (t?: string): Bit | false => (t ? { t, b: true } : false);
const pages = (p?: string) => (/[–]/.test(dash(p) ?? '') ? 'pp.' : 'p.');
const whole = (r: Ref) => r.type === 'BOOK' || r.type === 'THESIS' || (!r.journal && r.type !== 'PREPRINT');
const house = (r: Ref) => (r.type === 'PREPRINT' && !r.journal ? r.publisher ?? (r.arxivId ? 'arXiv' : '') : r.publisher ?? '');

const apaNames = (r: Ref) => { const n = names(r).map(x => (x.first ? `${x.last}, ${initials(x.first)}` : x.last)); return n.length > 20 ? `${n.slice(0, 19).join(', ')}, … ${n.at(-1)}` : list(n, ', & ', ', ', ', & '); };
const surnameFirst = (r: Ref, dot: string, gap: string, sep: string) => names(r).map(x => (x.first ? `${x.last}${sep}${initials(x.first, dot, gap)}` : x.last));
const short = (a: string[], most: number, keep: number, last: string, sep = ', ', two = last) => (a.length > most ? `${a.slice(0, keep).join(sep)}${keep === 1 && sep === ', ' ? '' : ','} et al.` : list(a, last, sep, two));
/** Vancouver and AMA write names the same way and differ in how many they keep. */
const medical = (r: Ref, most: number, keep: number) => { const n = surnameFirst(r, '', '', ' '); return n.length > most ? `${n.slice(0, keep).join(', ')}, et al` : n.join(', '); };

export const STYLES: CiteStyle[] = [
  { id: 'apa', name: 'APA 7', used: 'Psychology, education, social science', and: ' & ', etAl: 3, comma: ',', line: (r, y) => some(T(names(r).length ? `${apaNames(r)} (${y}). ` : false), whole(r) ? I(end(r.title)) : T(end(r.title)), T(names(r).length ? '. ' : `. (${y}). `), I(r.journal), T(r.journal && r.volume ? ', ' : false), I(r.journal && r.volume), T(r.journal && r.issue && `(${r.issue})`), T(r.journal && r.pages && `, ${dash(r.pages)}`), T(r.journal ? '. ' : false), T(!r.journal && house(r) ? `${stop(house(r))} ` : false), T(link(r))) },
  { id: 'harvard', name: 'Harvard', used: 'Many universities in Britain and Australia', and: ' and ', etAl: 4, comma: ',', line: (r, y) => some(T(names(r).length ? `${short(surnameFirst(r, '.', '', ', '), 3, 1, ' and ')} (${y}) ` : false), whole(r) ? I(end(r.title)) : T(`‘${end(r.title)}’`), T(names(r).length ? (r.journal ? ', ' : '. ') : ` (${y})${r.journal ? ', ' : '. '}`), I(r.journal), T(r.journal && r.volume && `, ${r.volume}`), T(r.journal && r.issue && `(${r.issue})`), T(r.journal && r.pages && `, ${pages(r.pages)} ${dash(r.pages)}`), T(r.journal ? '. ' : false), T(!r.journal && house(r) ? `${stop(house(r))} ` : false), T(link(r) && `Available at: ${link(r)}`)) },
  { id: 'chicago', name: 'Chicago (author and date)', used: 'History, social science', and: ' and ', etAl: 4, comma: '', line: (r, y) => { const n = names(r), a = n.map((x, i) => (!x.first ? x.last : i ? `${x.first} ${x.last}` : `${x.last}, ${x.first}`)); return some(T(n.length ? `${stop(a.length > 10 ? `${a.slice(0, 7).join(', ')}, et al.` : list(a, ', and ', ', ', ', and '))} ${y}. ` : false), whole(r) ? I(end(r.title)) : T(`“${stop(r.title)}”`), T(whole(r) ? '. ' : ' '), T(!n.length && `${y}. `), I(r.journal), T(r.journal && r.volume && ` ${r.volume}`), T(r.journal && r.issue && ` (${r.issue})`), T(r.journal && r.pages && `: ${dash(r.pages)}`), T(r.journal ? '. ' : false), T(!r.journal && house(r) ? `${stop(house(r))} ` : false), T(link(r) && stop(link(r)))); } },
  { id: 'mla', name: 'MLA 9', used: 'Literature, languages, arts', and: ' and ', etAl: 3, noYear: true, line: (r, y) => { const n = names(r), a = n.map((x, i) => (!x.first ? x.last : i ? `${x.first} ${x.last}` : `${x.last}, ${x.first}`)); return some(T(n.length ? `${stop(a.length > 2 ? `${a[0]}, et al.` : list(a, ', and ', ', ', ', and '))} ` : false), whole(r) ? I(end(r.title)) : T(`“${stop(r.title)}”`), T(whole(r) ? '. ' : ' '), I(r.journal), T(r.journal && r.volume && `, vol. ${r.volume}`), T(r.journal && r.issue && `, no. ${r.issue}`), T(!r.journal && house(r)), T(r.journal || house(r) ? `, ${y}` : y), T(r.journal && r.pages && `, ${pages(r.pages)} ${dash(r.pages)}`), T('. '), T(link(r) && stop(link(r)))); } },
  { id: 'vancouver', name: 'Vancouver', used: 'Medicine and nursing', numbers: 'round', line: (r, y) => some(T(names(r).length ? `${medical(r, 6, 6)}. ` : false), T(`${stop(r.title)} `), T(r.journal && `${end(r.journal)}. `), T(!r.journal && house(r) && `${house(r)}; `), T(y), T(r.journal && r.volume && `;${r.volume}`), T(r.journal && r.issue && `(${r.issue})`), T(r.journal && r.pages && `:${dash(r.pages)}`), T('. '), T(link(r))) },
  { id: 'ama', name: 'AMA 11', used: 'JAMA and many medical journals', numbers: 'raised', line: (r, y) => some(T(names(r).length ? `${medical(r, 6, 3)}. ` : false), whole(r) ? I(end(r.title)) : T(end(r.title)), T('. '), I(r.journal && `${end(r.journal)}.`), T(r.journal && ' '), T(!r.journal && house(r) && `${house(r)}; `), T(y), T(r.journal && r.volume && `;${r.volume}`), T(r.journal && r.issue && `(${r.issue})`), T(r.journal && r.pages && `:${dash(r.pages)}`), T('. '), T(r.doi ? `doi:${r.doi}` : link(r))) },
  { id: 'ieee', name: 'IEEE', used: 'Engineering and computing', numbers: 'square', line: (r, y) => { const a = names(r).map(x => (x.first ? `${initials(x.first)} ${x.last}` : x.last)); return some(T(a.length ? `${a.length > 6 ? `${a[0]} et al.` : list(a, ', and ', ', ', ' and ')}, ` : false), whole(r) ? I(end(r.title)) : T(`“${end(r.title)},”`), T(whole(r) ? '. ' : ' '), I(r.journal), T(r.journal && r.volume && `, vol. ${r.volume}`), T(r.journal && r.issue && `, no. ${r.issue}`), T(r.journal && r.pages && `, ${pages(r.pages)} ${dash(r.pages)}`), T(!r.journal && house(r)), T(r.journal || house(r) ? `, ${y}` : y), T(r.doi ? `, doi: ${r.doi}.` : link(r) ? `. [Online]. Available: ${link(r)}` : '.')); } },
  { id: 'nature', name: 'Nature', used: 'Nature and its sister journals', numbers: 'raised', line: (r, y) => some(T(names(r).length ? `${stop(short(surnameFirst(r, '.', ' ', ', '), 5, 1, ' & '))} ` : false), whole(r) ? I(end(r.title)) : T(end(r.title)), T(whole(r) ? ' ' : '. '), I(r.journal), T(r.journal && r.volume && ' '), B(r.journal && r.volume), T(r.journal && r.pages && `, ${dash(r.pages)}`), T(!r.journal && house(r) ? `(${house(r)}, ${y}).` : `${r.journal ? ' ' : ''}(${y}).`), T(link(r) && ` ${link(r)}`)) },
  { id: 'science', name: 'Science', used: 'Science and its sister journals', numbers: 'round', line: (r, y) => { const a = names(r).map(x => (x.first ? `${initials(x.first)} ${x.last}` : x.last)); return some(T(a.length ? `${a.length > 10 ? `${a[0]} et al.` : a.join(', ')}, ` : false), whole(r) ? I(end(r.title)) : T(end(r.title)), T(whole(r) ? ' ' : '. '), I(r.journal), T(r.journal && r.volume && ' '), B(r.journal && r.volume), T(r.journal && r.pages && `, ${dash(r.pages)}`), T(!r.journal && house(r) ? `(${house(r)}, ${y}).` : `${r.journal ? ' ' : ''}(${y}).`), T(link(r) && ` ${link(r)}`)); } },
  { id: 'acs', name: 'ACS', used: 'Chemistry', numbers: 'raised', line: (r, y) => some(T(names(r).length ? `${stop(surnameFirst(r, '.', ' ', ', ').join('; '))} ` : false), whole(r) ? I(end(r.title)) : T(end(r.title)), T(whole(r) ? '; ' : '. '), I(r.journal), T(r.journal && ' '), T(!r.journal && house(r) && `${house(r)}, `), r.journal ? B(y) : T(y), T(r.journal && r.volume && ', '), I(r.journal && r.volume), T(r.journal && r.issue && ` (${r.issue})`), T(r.journal && r.pages && `, ${dash(r.pages)}`), T('. '), T(link(r) && stop(link(r)))) },
];
export const STYLE: Record<string, CiteStyle> = Object.fromEntries(STYLES.map(s => [s.id, s]));
export const styleOf = (id?: string): CiteStyle => STYLE[id ?? ''] ?? STYLES[0];

/** "n.d." at the end of a sentence already has its full stop. */
const oneStop = (b: Bit[]) => { let last = ''; return b.map(x => { const t = `${last === '.' && x.t.startsWith('.') ? x.t.slice(1) : x.t}`.replace(/\.\.(?!\.)/g, '.'); if (t) last = t.at(-1)!; return { ...x, t }; }).filter(x => x.t); };
const sortName = (r: Ref) => `${names(r).map(n => `${n.last} ${n.first}`).join(' ') || r.title}`.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const who = (r: Ref, s: CiteStyle) => { const n = names(r).map(x => x.last); return !n.length ? (r.title.length > 40 ? `${r.title.slice(0, 40).replace(/\s+\S*$/, '')}…` : r.title) : n.length >= (s.etAl ?? 3) ? `${n[0]} et al.` : list(n, `,${s.and}`, ', ', s.and); };
/** 1,2,3,7 to "1–3,7". */
export const runsOf = (n: number[]) => { const a = [...new Set(n)].sort((x, y) => x - y), out: string[] = []; for (let i = 0; i < a.length;) { let j = i; while (a[j + 1] === a[j] + 1) j++; out.push(j - i > 1 ? `${a[i]}–${a[j]}` : a.slice(i, j + 1).join(',')); i = j + 1; } return out.join(','); };

export interface Cited { /** the words in the sentence */ text: (keys: string[]) => string; raised: boolean; /** the list at the end, in the style's own order */ list: { key: string; bits: Bit[] }[] }
/** The same, laid out by a journal's own style file. */
function byJournal(c: Csl, refs: Ref[], used: string[]): Cited {
  const by = new Map(refs.map(r => [r.key, r])), doc = c.document([...new Set(used)].filter(k => by.has(k)).map(k => toCsl(by.get(k)!)));
  return { raised: c.raised, text: keys => doc.cluster(keys.filter(k => by.has(k)).map(id => ({ id }))).map(x => x.t).join('') || '(?)', list: doc.list().filter(l => l.s.length).map(l => ({ key: l.id, bits: l.s.map(x => ({ t: x.t, ...(x.i ? { i: true } : {}), ...(x.b ? { b: true } : {}) })) })) };
}
/** Works out every citation in a document at once: numbers follow first use, and two works that would read the same get a and b. */
export function citeAll(refs: Ref[], used: string[], styleId?: string): Cited {
  if (isJournal(styleId)) { const c = openStyle(styleId); if (c) return byJournal(c, refs, used); }
  const s = styleOf(styleId), by = new Map(refs.map(r => [r.key, r])), keys = [...new Set(used)].filter(k => by.has(k)), year = (r: Ref) => (r.year ? String(r.year) : 'n.d.'), suffix = new Map<string, string>();
  if (s.numbers) { const no = new Map(keys.map((k, i) => [k, i + 1])), wrap = (t: string) => (s.numbers === 'square' ? `[${t}]` : s.numbers === 'round' ? `(${t})` : t); return { raised: s.numbers === 'raised', text: k => wrap(runsOf(k.flatMap(x => no.get(x) ?? [])) || '?'), list: keys.map((key, i) => ({ key, bits: [{ t: s.numbers === 'square' ? `[${i + 1}] ` : `${i + 1}. ` }, ...oneStop(s.line(by.get(key)!, year(by.get(key)!)))] })) }; }
  const order = [...keys].sort((a, b) => { const x = by.get(a)!, y = by.get(b)!; return sortName(x).localeCompare(sortName(y)) || (x.year ?? 9999) - (y.year ?? 9999) || x.title.localeCompare(y.title); }), alike = new Map<string, string[]>();
  for (const k of order) { const r = by.get(k)!, id = `${who(r, s)}|${s.noYear ? '' : year(r)}`; alike.set(id, [...(alike.get(id) ?? []), k]); }
  if (!s.noYear) for (const g of alike.values()) if (g.length > 1) g.forEach((k, i) => suffix.set(k, String.fromCharCode(97 + (i % 26)))); const y = (k: string) => { const r = by.get(k)!, x = suffix.get(k); return !x ? year(r) : r.year ? `${r.year}${x}` : `n.d.-${x}`; };
  const one = (k: string) => { const r = by.get(k)!, name = who(r, s); if (s.noYear) return (alike.get(`${name}|`)?.length ?? 0) > 1 && names(r).length ? `${name}, “${r.title.split(/\s+/).slice(0, 4).join(' ').replace(/[,:;.]$/, '')}”` : name; return `${name}${s.comma ?? ''} ${y(k)}`; };
  return { raised: false, text: k => { const have = order.filter(x => k.includes(x)); return have.length ? `(${have.map(one).join('; ')})` : '(?)'; }, list: order.map(key => ({ key, bits: oneStop(s.line(by.get(key)!, y(key))) })) };
}
export const plainBits = (b: Bit[]) => b.map(x => x.t).join('');

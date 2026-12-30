// Reads CSL, the open format thousands of journals' citation styles are written in (citationstyles.org), and lays out citations by it.
// Our own reader. The styles are the community's (CC BY-SA 3.0), fetched when someone picks one: see services/museion/styles.ts.
import { kid, kids, readXml, type Xml } from '../cad/xml';

export interface Seg { t: string; i?: boolean; b?: boolean; sup?: boolean; sub?: boolean; sc?: boolean; u?: boolean }
export interface CslName { family?: string; given?: string; suffix?: string; literal?: string; 'dropping-particle'?: string; 'non-dropping-particle'?: string; 'comma-suffix'?: unknown; 'static-ordering'?: unknown }
export interface CslDate { 'date-parts'?: (number | string)[][]; season?: number | string; circa?: unknown; literal?: string; raw?: string }
/** A work in CSL's own JSON. */
export type CslItem = { id: string; type: string } & Record<string, unknown>;
/** One work inside a citation. */
export interface CiteItem { id: string; locator?: string; label?: string; prefix?: string; suffix?: string; 'suppress-author'?: boolean }
type At = Record<string, string>;
type Term = { one: string; many: string };
interface Locale { terms: Map<string, Term>; dates: Record<string, Xml>; inQuote: boolean; firstDayOnly: boolean; lang: string }
interface Dis { names: number; /** how far the first name is written out, by place in the list: 1 initials, 2 in full */ given: Record<number, number>; cond: boolean; suffix: string }
const NO_DIS: Dis = { names: 0, given: {}, cond: false, suffix: '' };

const NAMES = new Set('author chair collection-editor compiler composer container-author contributor curator director editor editor-translator editorial-director executive-producer guest host illustrator interviewer narrator organizer original-author performer producer recipient reviewed-author script-writer series-creator translator'.split(' '));
const DATES = new Set('accessed available-date event-date issued original-date submitted'.split(' '));
const NUMBERS = new Set('chapter-number citation-number collection-number edition first-reference-note-number issue locator number number-of-pages number-of-volumes page page-first part-number printing-number section supplement-number version volume'.split(' '));
const NAME_KEYS = ['and', 'delimiter-precedes-et-al', 'delimiter-precedes-last', 'et-al-min', 'et-al-use-first', 'et-al-use-last', 'et-al-subsequent-min', 'et-al-subsequent-use-first', 'initialize', 'initialize-with', 'initialize-with-hyphen', 'name-as-sort-order', 'sort-separator'];
const MANY = /[-–—&,]|\band\b/;
const numeric = (v: string) => /^\s*[A-Za-z]{0,4}\d+[A-Za-z]{0,4}(\s*(?:[-–—,&]|\band\b)\s*[A-Za-z]{0,4}\d+[A-Za-z]{0,4})*\s*$/.test(v);

// ── words with style on them ──
const text = (s: Seg[]) => s.map(x => x.t).join('');
const TAG = /<(\/?)(i|b|sup|sub|sc|span)([^>]*)>/g;
/** Titles may carry <i> and friends. */
function rich(v: string): Seg[] {
  if (!v.includes('<')) return v ? [{ t: v }] : []; const out: Seg[] = [], open: Seg[] = [{ t: '' }], push = (t: string) => { if (t) out.push({ ...open[open.length - 1], t }); }; let at = 0;
  for (const m of v.matchAll(TAG)) { push(v.slice(at, m.index)); at = m.index! + m[0].length; if (m[1]) { if (open.length > 1) open.pop(); } else { const n = { ...open[open.length - 1] }; if (m[2] === 'span') { if (/small-caps/.test(m[3])) n.sc = !n.sc; } else (n as any)[m[2]] = !(n as any)[m[2]]; open.push(n); } }
  push(v.slice(at)); return out;
}
/** Changes letters while keeping which words are italic. */
function over(s: Seg[], f: (t: string) => string): Seg[] { const t = text(s), n = f(t); if (n.length !== t.length) return s.length === 1 ? [{ ...s[0], t: n }] : s.map(x => ({ ...x, t: f(x.t) })); let i = 0; return s.map(x => ({ ...x, t: n.slice(i, i += x.t.length) })); }
const SMALL = new Set("a about above across afore after against al along alongside amid amidst among amongst an and anenst apropos apud around as aside astride at athwart atop barring before behind below beneath beside besides between beyond but by c circa contre d de des despite down due during et except for forenenst from given in inside into lest like modulo near next nor notwithstanding of off on onto or out over per plus pro qua regarding sans since so the though through throughout thru thruout till to toward towards under underneath until unto up upon v van versus via von vs with within without yet".split(' '));
const cap = (w: string) => w.replace(/^([^\p{L}\d]*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());
function titled(t: string): string {
  const shout = t === t.toUpperCase() && (t.match(/\p{Lu}{2,}/gu)?.length ?? 0) > 1, w = (shout ? t.toLowerCase() : t).split(/(\s+|[-–—/](?=\p{L}))/u); let first = true;
  return w.map((x, i) => { if (i % 2 || !x) return x; const bare = x.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ''), start = first || /[:?!.—]["'”’)]*$/.test(w[i - 2] ?? '') || /^["“‘'(]/.test(x) && first; if (bare) first = false; const last = i === w.length - 1; if (/\p{Lu}/u.test(x)) return x; const joined = /^[-–—]$/.test(w[i + 1] ?? ''); if (last && i && /^\p{L}$/u.test(bare) && /[-–—]/.test(w[i - 1])) return x; return !start && !last && !joined && SMALL.has(bare.toLowerCase()) ? x : cap(x); }).join('');
}
function caseOf(s: Seg[], kind: string | undefined, english: boolean): Seg[] {
  switch (kind) {
    case 'lowercase': return over(s, t => t.toLowerCase()); case 'uppercase': return over(s, t => t.toUpperCase());
    case 'capitalize-first': return over(s, t => cap(t)); case 'capitalize-all': return over(s, t => t.split(/(\s+)/).map(cap).join(''));
    case 'sentence': return over(s, t => (t === t.toUpperCase() ? cap(t.toLowerCase()) : cap(t))); case 'title': return english ? over(s, titled) : s; default: return s;
  }
}
/** Ends that must not meet: "?." is "?", ".." is ".", ",," is ",". Commas and stops go inside quotes where the language does that. */
function neat(s: Seg[], inQuote: boolean, close: string[]): Seg[] {
  const out: Seg[] = []; const last = () => { for (let i = out.length - 1; i >= 0; i--) if (out[i].t) return out[i]; return undefined; };
  for (const x of s) {
    let t = x.t; if (!t) continue; let l = last();
    if (l) {
      if (inQuote && /^[.,]/.test(t)) { const tail = l.t.match(new RegExp(`[${close.map(c => c.replace(/[\]\\^-]/g, '\\$&')).join('')}]+$`))?.[0]; if (tail && l.t !== t) { const head = l.t.slice(0, -tail.length), before = head.slice(-1) || out.filter(o => o !== l && o.t).at(-1)?.t.slice(-1) || ''; l.t = (before === t[0] || (t[0] === '.' && /[?!]/.test(before)) ? head : head + t[0]) + tail; t = t.slice(1); if (!t) continue; l = last()!; } }
      const e = l.t.slice(-1); if (/[.?!,;:]/.test(e) && /^[.,;:?!]/.test(t)) { const c = t[0]; if (c === e || (c === '.' && /[?!,;:]/.test(e) && !/[,;:]/.test(e)) || (c === '.' && e === ':') || (/[;:]/.test(c) && e === ',') ) t = t.slice(1); else if ((c === '.' && /[,;]/.test(e)) || (c === ':' && /[;!?]/.test(e))) t = t.slice(1); }
      if (/\s$/.test(l.t) && /^\s/.test(t)) t = t.replace(/^\s+/, ''); if (/\s$/.test(l.t) && /^[.,;:](?=\s|$)/.test(t)) l.t = l.t.replace(/\s+$/, '');
    }
    if (!t) continue; out.push({ ...x, t });
  }
  const merged: Seg[] = []; for (const x of out) { const p = merged[merged.length - 1]; if (p && !!p.i === !!x.i && !!p.b === !!x.b && !!p.sup === !!x.sup && !!p.sub === !!x.sub && !!p.sc === !!x.sc && !!p.u === !!x.u) p.t += x.t; else merged.push({ ...x }); }
  for (const x of merged) x.t = x.t.replace(/([^.])\.\.(?!\.)/g, '$1.').replace(/,,/g, ',').replace(/ {2,}/g, ' '); return merged;
}

// ── language ──
function readLocale(files: (Xml | undefined)[], style: Xml, lang: string): Locale {
  const L: Locale = { terms: new Map(), dates: {}, inQuote: false, firstDayOnly: false, lang };
  const take = (x: Xml | undefined) => { if (!x) return; const o = kid(x, 'style-options')?.attrs; if (o?.['punctuation-in-quote']) L.inQuote = o['punctuation-in-quote'] === 'true'; if (o?.['limit-day-ordinals-to-day-1']) L.firstDayOnly = o['limit-day-ordinals-to-day-1'] === 'true';
    const ts = kids(kid(x, 'terms'), 'term'); if (ts.some(t => /^ordinal(-\d\d)?$/.test(t.attrs.name))) for (const k of [...L.terms.keys()]) if (/^ordinal/.test(k)) L.terms.delete(k);
    for (const t of ts) { const one = kid(t, 'single')?.text ?? t.text, many = kid(t, 'multiple')?.text ?? one; L.terms.set(`${t.attrs.name}|${t.attrs.form ?? 'long'}${t.attrs['gender-form'] ? `|${t.attrs['gender-form']}` : ''}`, { one, many }); if (t.attrs.match) L.terms.set(`${t.attrs.name}|match`, { one: t.attrs.match, many: '' }); }
    for (const d of kids(x, 'date')) L.dates[d.attrs.form] = d; };
  files.forEach(take); const own = kids(style, 'locale'), base = lang.split('-')[0]; own.filter(l => !l.attrs.lang).forEach(take); own.filter(l => l.attrs.lang === base && lang !== base).forEach(take); own.filter(l => l.attrs.lang === lang).forEach(take); return L;
}
const FALL: Record<string, string[]> = { 'verb-short': ['verb-short', 'verb', 'long'], verb: ['verb', 'long'], symbol: ['symbol', 'short', 'long'], short: ['short', 'long'], long: ['long'] };
const term = (L: Locale, name: string, form = 'long', many = false): string | undefined => { for (const f of FALL[form] ?? ['long']) { const t = L.terms.get(`${name}|${f}`); if (t) return many ? t.many : t.one; } return undefined; };
function ordinal(L: Locale, n: number): string { const end = (k: string, how: string) => { const m = L.terms.get(`${k}|match`)?.one ?? how; return m; }, two = String(n % 100).padStart(2, '0'), one = `0${n % 10}`; const t = L.terms.get(`ordinal-${two}|long`), wh = end(`ordinal-${two}`, n % 100 < 10 ? 'last-digit' : 'last-two-digits'); if (t && (wh !== 'whole-number' || n < 100)) return n + t.one; const u = L.terms.get(`ordinal-${one}|long`); if (u && end(`ordinal-${one}`, 'last-digit') === 'last-digit') return n + u.one; return n + (term(L, 'ordinal') ?? ''); }
const roman = (n: number) => { let o = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as [number, string][]) while (n >= v) { o += r; n -= v; } return o; };

/** 737-738 the way the style shortens page ranges. */
export function pageRange(v: string, how: string | undefined, dash = '–'): string {
  return v.replace(/\s*(?:--+|[–—])\s*/g, '-').replace(/([A-Za-z]*)(\d+)([A-Za-z]*)\s*-\s*([A-Za-z]*)(\d+)([A-Za-z]*)/g, (all, p, a, x, q, b, y) => {
    if (p && !q && how === 'expanded') return `${p}${a}${x}-${b}${y}`; if (!how || p !== q && q || x || y) return `${p}${a}${x}${dash}${q}${b}${y}`; const full = b.length < a.length ? a.slice(0, a.length - b.length) + b : b; if (full.length !== a.length || how === 'expanded') return `${p}${a}${dash}${how === 'expanded' && p ? p : q}${full}`;
    let i = 0; while (i < full.length - 1 && full[i] === a[i]) i++; const least = (n: number) => full.slice(Math.min(i, Math.max(0, full.length - n)));
    if (how === 'minimal') return `${p}${a}${dash}${full.slice(i)}`; if (how === 'minimal-two') return `${p}${a}${dash}${least(2)}`;
    const n = Number(a); if (/^chicago/.test(how)) { if (n < 100 || n % 100 === 0) return `${p}${a}${dash}${full}`; if (n % 100 < 10) return `${p}${a}${dash}${full.slice(i)}`; if (how !== 'chicago-16' && a.length === 4 && full.length - i > 2) return `${p}${a}${dash}${full}`; return `${p}${a}${dash}${least(2)}`; } return all;
  });
}

interface Ctx { it: CslItem; at: 'citation' | 'bibliography'; cite?: CiteItem; pos: string; num: number; dis: Dis; sort?: boolean; /** what the names in front came to */ who?: string; hideWho?: boolean; gone: Set<string>; called: number; got: number; year?: boolean; suffixed?: boolean; label?: At; nameEl?: Xml; etal?: Xml; sortNames?: At; subFor?: string; noteOf?: number }
const val = (c: Ctx, v: string): string => {
  if (c.gone.has(v)) return ''; const g = (k: string) => { const x = c.it[k]; return x === undefined || x === null || typeof x === 'object' ? '' : String(x).replace(/\\-/g, '\u2010'); };
  switch (v) { case 'citation-number': return c.num ? String(c.num) : ''; case 'locator': return String(c.cite?.locator ?? ''); case 'page-first': return g('page-first') || (/^\s*([^-–—,\s]+)/.exec(g('page'))?.[1] ?? ''); case 'first-reference-note-number': return c.noteOf ? String(c.noteOf) : ''; case 'container-title-short': return g('container-title-short') || g('journalAbbreviation'); case 'title-short': return g('title-short') || g('shortTitle'); default: return g(v); }
};
const namesOf = (c: Ctx, v: string): CslName[] => (c.gone.has(v) ? [] : ((c.it[v] as CslName[] | undefined) ?? []));
const dateOf = (c: Ctx, v: string): CslDate | undefined => { if (c.gone.has(v)) return undefined; const x = c.it[v] as CslDate | string | undefined, d = typeof x === 'string' ? { raw: x } as CslDate : x; if (!d) return undefined; if (d.raw && !d['date-parts']) { const m = d.raw.split('/').map(p => /^\s*(-?\d{1,4})(?:-(\d\d?)(?:-(\d\d?))?)?\s*$/.exec(p)); return m.every(Boolean) ? { ...d, 'date-parts': m.map(x => x!.slice(1).filter(Boolean).map(Number)) } : { literal: d.raw }; } return d['date-parts']?.[0]?.[0] || d.literal ? d : undefined; };

export class Csl {
  readonly style: Xml; readonly title: string; readonly note: boolean; readonly numbers: boolean; /** the number is raised above the line */ readonly raised: boolean; readonly parent?: string; private L: Locale; private macros = new Map<string, Xml>(); private english: boolean; private close: string[];
  constructor(xml: string | Xml, locales: (string | Xml)[] = [], lang?: string, name?: string) {
    const s = typeof xml === 'string' ? readXml(xml) : xml; if (s.name !== 'style') throw new Error('This is not a citation style file.'); this.style = s; const info = kid(s, 'info'); this.title = name || kid(info, 'title')?.text.trim() || 'Citation style'; this.note = s.attrs.class === 'note';
    this.parent = kids(info, 'link').find(l => l.attrs.rel === 'independent-parent')?.attrs.href; if (!kid(s, 'citation') && !this.parent) throw new Error('This style file has no citation layout.');
    this.L = readLocale(locales.map(l => (typeof l === 'string' ? readXml(l) : l)), s, lang ?? s.attrs['default-locale'] ?? 'en-US'); this.english = /^en/.test(this.L.lang); for (const m of kids(s, 'macro')) this.macros.set(m.attrs.name, m);
    this.close = [term(this.L, 'close-quote') ?? '”', term(this.L, 'close-inner-quote') ?? '’']; this.numbers = this.uses(kid(s, 'citation'), 'citation-number'); const up = (x: Xml | undefined, on: boolean, deep = 0): boolean => { if (!x || deep > 12) return false; const o = on || x.attrs['vertical-align'] === 'sup'; return (x.attrs.variable === 'citation-number' && x.name !== 'key' && o) || (!!x.attrs.macro && up(this.macros.get(x.attrs.macro), o, deep + 1)) || x.kids.some(k => up(k, o, deep + 1)); }; this.raised = up(kid(kid(s, 'citation'), 'layout'), false);
  }
  private uses(x: Xml | undefined, v: string, seen = new Set<string>()): boolean { if (!x) return false; if (x.attrs.variable?.split(' ').includes(v) && x.name !== 'if' && x.name !== 'else-if') return true; const m = x.attrs.macro; if (m && !seen.has(m)) { seen.add(m); if (this.uses(this.macros.get(m), v, seen)) return true; } return x.kids.some(k => this.uses(k, v, seen)); }

  // ── drawing one element ──
  private wrap(s: Seg[], a: At, c?: Ctx): Seg[] {
    if (!s.length || !text(s)) return []; let r = s; if (a['strip-periods'] === 'true') r = r.map(x => ({ ...x, t: x.t.replace(/\./g, '') })); r = caseOf(r, a['text-case'], this.english && !(c?.it.language && !/^en/i.test(String(c.it.language))));
    const f = a['font-style'], w = a['font-weight'], v = a['vertical-align'], sc = a['font-variant'], u = a['text-decoration'];
    if (f || w || v || sc || u) r = r.map(x => ({ ...x, ...(f ? { i: f === 'normal' ? false : !x.i } : {}), ...(w ? { b: w === 'bold' ? !x.b : false } : {}), ...(v === 'sup' ? { sup: true } : v === 'sub' ? { sub: true } : {}), ...(sc === 'small-caps' ? { sc: !x.sc } : {}), ...(u === 'underline' ? { u: true } : {}) }));
    if (a.quotes === 'true') { const q = (k: string, d: string) => term(this.L, k) ?? d, oi = q('open-inner-quote', '‘'), ci = q('close-inner-quote', '’'); r = [{ t: q('open-quote', '“') }, ...r.map(x => ({ ...x, t: x.t.replace(/“/g, oi).replace(/”/g, ci) })), { t: q('close-quote', '”') }]; }
    return [...(a.prefix ? rich(this.smart(a.prefix)) : []), ...r, ...(a.suffix ? rich(this.smart(a.suffix)) : [])];
  }
  /** A layout's own brackets take its type too: a raised (1) is raised whole. */
  private around(s: Seg[], a: At): Seg[] { if (!text(s)) return []; return this.wrap([...(a.prefix ? rich(a.prefix) : []), ...s, ...(a.suffix ? rich(a.suffix) : [])], { ...a, prefix: '', suffix: '' }); }
  private smart(v: string): string { if (!/["']/.test(v)) return v; const q = (k: string, d: string) => term(this.L, k) ?? d; return v.replace(/(^|[\s([{—–-])"(?=\S)/g, `$1${q('open-quote', '“')}`).replace(/"/g, q('close-quote', '”')).replace(/(\S)'(?=[\p{L}\d\s.,;:)?!]|$)/gu, '$1’').replace(/(^|[\s(])'(?=\S)/g, '$1‘'); }
  private all(xs: Xml[], c: Ctx, delim = ''): Seg[] { const out: Seg[] = []; for (const x of xs) { const r = x.name === 'choose' ? this.choose(x, c, delim) : this.el(x, c); if (!r.length) continue; if (out.length && delim) out.push({ t: delim }); out.push(...r); } return out; }
  private el(x: Xml, c: Ctx): Seg[] {
    const a = x.attrs;
    switch (x.name) {
      case 'text': {
        if (a.macro) { const m = this.macros.get(a.macro); return m ? this.wrap(this.all(m.kids, c), a, c) : []; } if (a.value !== undefined) return this.wrap(rich(a.value), a, c);
        if (a.term === 'no date') { c.called++; c.got++; } if (a.term) return this.wrap(rich(term(this.L, a.term, a.form, a.plural === 'true') ?? ''), a, c); if (!a.variable) return [];
        const k = a.variable; if (k !== 'year-suffix' || c.dis.suffix) c.called++; let v = a.form === 'short' && !k.endsWith('-short') ? val(c, `${k}-short`) || val(c, k) : val(c, k); if (k === 'year-suffix') { v = c.dis.suffix; if (v) c.suffixed = true; } if (!v) return []; c.got++; if (c.subFor) c.gone.add(k);
        if (k === 'page' || (k === 'locator' && (c.cite?.label ?? 'page') === 'page')) v = pageRange(v, this.style.attrs['page-range-format'], term(this.L, 'page-range-delimiter') ?? '–'); else if (NUMBERS.has(k) && numeric(v)) v = v.replace(/\s*[-–]+\s*/g, '–');
        if (c.sort) return [{ t: k === 'citation-number' ? v.padStart(5, '0') : v.replace(TAG, '') }]; return this.wrap(rich(this.smart(v)), a, c);
      }
      case 'number': { c.called++; let v = val(c, a.variable); if (!v) return []; c.got++; if (c.subFor) c.gone.add(a.variable); if (c.sort && numeric(v)) return [{ t: v.replace(/\d+/g, d => d.padStart(8, '0')) }]; if (numeric(v)) { v = v.replace(/\s*[-–]+\s*/g, '–').replace(/\s*&\s*/g, ' & ').replace(/\s*,\s*/g, ', '); const each = (f: (n: number) => string) => v.replace(/\d+/g, d => f(Number(d))); if (a.form === 'ordinal') v = /^\d+$|^[\d\s,&–-]+$/.test(v) ? each(n => ordinal(this.L, n)) : v; else if (a.form === 'long-ordinal') v = each(n => (n <= 10 ? term(this.L, `long-ordinal-${String(n).padStart(2, '0')}`) : undefined) ?? ordinal(this.L, n)); else if (a.form === 'roman') v = each(n => (n < 4000 ? roman(n) : String(n))); } return this.wrap(rich(this.smart(v)), a, c); }
      case 'label': { const k = a.variable; if (!k) return []; const v = val(c, k), name = k === 'locator' ? (c.cite?.label ?? 'page') : k; if (!v) return []; const many = a.plural === 'always' || (a.plural !== 'never' && (/^number-of-/.test(k) ? Number(v) !== 1 : /\d\s*(?:[-–—,&]|\band\b)(?:\s*(?:&|and\b))?\s*[A-Za-z]{0,3}\d/.test(v))); return this.wrap(rich(term(this.L, name, a.form, many) ?? ''), a, c); }
      case 'group': { const was = [c.called, c.got] as const; c.called = 0; c.got = 0; const r = this.all(x.kids, c, a.delimiter), empty = c.called > 0 && !c.got; c.called = was[0] + (c.called ? 1 : 0); c.got = was[1] + (empty ? 0 : c.got); return empty ? [] : this.wrap(r, a, c); }
      case 'choose': return this.choose(x, c, '');
      case 'date': return this.date(x, c);
      case 'names': return this.names(x, c);
      default: return [];
    }
  }
  /** Separators around an if/else also go between what is inside it. */
  private choose(x: Xml, c: Ctx, delim: string): Seg[] { for (const b of x.kids) if (b.name === 'else' || this.test(b.attrs, c)) return this.all(b.kids, c, delim); return []; }
  private test(a: At, c: Ctx): boolean {
    const hits: boolean[] = [], each = (v: string | undefined, f: (x: string) => boolean) => { if (v !== undefined) for (const w of v.split(/\s+/).filter(Boolean)) hits.push(f(w)); };
    each(a.type, t => c.it.type === t); each(a.variable, v => (NAMES.has(v) ? namesOf(c, v).length > 0 : DATES.has(v) ? !!dateOf(c, v) : v === 'year-suffix' ? !!c.dis.suffix : !!val(c, v))); each(a['is-numeric'], v => numeric(val(c, v))); each(a['is-uncertain-date'], v => !!dateOf(c, v)?.circa); each(a.locator, l => !!c.cite?.locator && (c.cite.label ?? 'page') === l.replace('sub-verbo', 'sub verbo') || !!c.cite?.locator && c.cite.label === l);
    each(a.position, p => c.at === 'citation' && (p === c.pos || (p === 'subsequent' && c.pos !== 'first') || (p === 'ibid' && c.pos === 'ibid-with-locator'))); if (a.disambiguate) hits.push(c.dis.cond === (a.disambiguate === 'true'));
    return a.match === 'any' ? hits.some(Boolean) : a.match === 'none' ? !hits.some(Boolean) : hits.every(Boolean);
  }

  // ── dates ──
  private date(x: Xml, c: Ctx): Seg[] {
    const a = x.attrs, k = a.variable; c.called++; const d = dateOf(c, k); if (!d) return []; if (d.literal && !d['date-parts']) { c.got++; if (c.subFor) c.gone.add(k); return this.wrap(rich(d.literal), a, c); }
    const [p, q] = (d['date-parts'] ?? []).map(r => r.map(Number)); if (!p?.length) return []; const want = (a['date-parts'] ?? 'year-month-day').split('-'), base = a.form ? this.L.dates[a.form] : undefined, own = kids(x, 'date-part');
    if (c.sort) { c.got++; const y = (n: number[]) => `${n[0] < 0 ? `-${String(-n[0]).padStart(5, '0')}` : `0${String(n[0]).padStart(5, '0')}`}${want.includes('month') || !a.form && own.some(o => o.attrs.name === 'month') ? String(n[1] || 0).padStart(2, '0') : ''}${want.includes('day') || !a.form && own.some(o => o.attrs.name === 'day') ? String(n[2] || 0).padStart(2, '0') : ''}`; return [{ t: y(p) + (q?.[0] ? `/${y(q)}` : '') }]; }
    let parts = base ? kids(base, 'date-part').filter(o => want.includes(o.attrs.name)).map(o => ({ ...o, attrs: { ...o.attrs, ...Object.fromEntries(Object.entries(own.find(w => w.attrs.name === o.attrs.name)?.attrs ?? {}).filter(([n]) => !/^(prefix|suffix)$/.test(n))) } })) : own; const has = (n: string, v: number[]) => (n === 'year' ? v[0] !== undefined : n === 'month' ? !!v[1] || (v === p && !!d.season && !v[1]) : !!v[2]);
    parts = parts.filter(o => has(o.attrs.name, p) || (q && has(o.attrs.name, q))); const delim = a.delimiter ?? base?.attrs.delimiter ?? '';
    const one = (o: Xml, v: number[]): Seg[] => { const n = o.attrs.name, f = o.attrs.form; if (!has(n, v)) return []; let t = '';
      if (n === 'year') { const y = v[0]; t = f === 'short' ? String(Math.abs(y)).slice(-2).padStart(2, '0') : String(Math.abs(y)); if (y < 0) t += term(this.L, 'bc') ?? 'BC'; else if (y < 1000 && f !== 'short') t += term(this.L, 'ad') ?? 'AD'; }
      else if (n === 'month') { const m = v[1] || 0, s = !m ? Number(d.season) : m > 12 ? ((m - 13) % 4) + 1 : 0; if (s) t = term(this.L, `season-0${s}`) ?? ''; else if (!m) t = String(d.season ?? ''); else t = f === 'numeric' ? String(m) : f === 'numeric-leading-zeros' ? String(m).padStart(2, '0') : term(this.L, `month-${String(m).padStart(2, '0')}`, f === 'short' ? 'short' : 'long') ?? String(m); }
      else t = f === 'numeric-leading-zeros' ? String(v[2]).padStart(2, '0') : f === 'ordinal' && (!this.L.firstDayOnly || v[2] === 1) ? ordinal(this.L, v[2]) : String(v[2]);
      if (n === 'year' && k === 'issued' && v === p) { c.year = true; } return this.wrap([{ t }], o.attrs, c); };
    const row = (ps: Xml[], v: number[], trimEnd = false) => { const out: Seg[] = []; ps.forEach((o, i) => { const r = one(trimEnd && i === ps.length - 1 ? { ...o, attrs: { ...o.attrs, suffix: '' } } : o, v); if (!r.length) return; if (out.length && delim) out.push({ t: delim }); out.push(...r); }); return out; };
    let r: Seg[]; if (q?.[0] || (d['date-parts']?.length ?? 0) > 1) {
      if (!q?.[0]) r = [...row(parts, p, true), { t: '–' }]; else { const ord = ['year', 'month', 'day'], big = ord.findIndex((n, i) => (p[i] || 0) !== (q[i] || 0) && parts.some(o => o.attrs.name === n)); if (big < 0) r = row(parts, p); else { const moving = new Set(ord.slice(big)), lo = parts.findIndex(o => moving.has(o.attrs.name)), hi = parts.length - 1 - [...parts].reverse().findIndex(o => moving.has(o.attrs.name)), dash = parts.find(o => o.attrs.name === ord[big])?.attrs['range-delimiter'] ?? '–', head = row(parts.slice(0, lo), p), mid1 = row(parts.slice(lo, hi + 1), p, true), mid2 = row(parts.slice(lo, hi + 1), q), tail = row(parts.slice(hi + 1), p); r = [...head, ...(head.length && delim ? [{ t: delim }] : []), ...mid1, { t: dash }, ...mid2, ...(tail.length && delim ? [{ t: delim }] : []), ...tail]; } }
    } else r = row(parts, p);
    if (!r.length) return []; c.got++; if (c.subFor) c.gone.add(k);
    if (k === 'issued' && c.year && c.dis.suffix && !c.suffixed && !this.ownSuffix(c.at)) { c.suffixed = true; const y = String(Math.abs(p[0])), i = r.findIndex(s => s.t.includes(y)); if (i >= 0) r[i] = { ...r[i], t: r[i].t.replace(y, y + c.dis.suffix) }; }
    return this.wrap(r, base ? { ...base.attrs, ...a, prefix: a.prefix ?? '', suffix: a.suffix ?? '' } : a, c);
  }
  private own = new Map<string, boolean>(); private ownSuffix(at: string): boolean { let v = this.own.get(at); if (v === undefined) this.own.set(at, v = this.uses(kid(this.style, at), 'year-suffix')); return v; }

  // ── people ──
  private opts(c: Ctx, el: Xml | undefined): At { const top = kid(this.style, c.at)?.attrs ?? {}, s = this.style.attrs, a = el?.attrs ?? {}, o: At = {}; for (const k of NAME_KEYS) { const v = a[k] ?? top[k] ?? s[k]; if (v !== undefined) o[k] = v; } o.form = a.form ?? top['name-form'] ?? s['name-form'] ?? 'long'; o.delimiter = a.delimiter ?? top['name-delimiter'] ?? s['name-delimiter'] ?? ', '; return { ...o, ...(c.sortNames ?? {}) }; }
  private initials(g: string, w: string, hyphen: boolean, keepFull = false): string {
    const dot = w.trimEnd(), gap = w.slice(dot.length); let r = '', was = ''; const add = (x: string, kind: string) => { r += (r ? (kind === 'i' && was === 'i' ? gap : ' ') : '') + x; was = kind; };
    for (const word of g.replace(/\.(?=[^\s.–-])/g, '. ').split(/\s+/).filter(Boolean)) {
      if (/^\p{Ll}/u.test(word)) { add(word, 'w'); continue; } const bits = word.split(/[-–]/).filter(z => /\p{L}/u.test(z));
      // "Ph." and "Ts." are already short; "JA" is two initials run together.
      const short = (z: string) => { const m = z.replace(/\.$/, ''), run = /^\p{Lu}{2,3}$/u.test(m); return run && !z.endsWith('.') ? [...m].map(x => x + dot).join(gap) : z.endsWith('.') && m.length < 4 ? m + dot : [...m][0].toUpperCase() + dot; };
      if (keepFull && !/^\p{Lu}\.?$/u.test(word) && !word.endsWith('.')) { add(word, 'w'); continue; }
      add(keepFull ? word.replace(/\.$/, '') + dot : bits.filter(z => !/^\p{Ll}/u.test(z) || bits.length < 2).map(short).join(hyphen ? '-' : gap), 'i');
    }
    return r.trim();
  }
  private person(n0: CslName, i: number, o: At, el: Xml | undefined, c: Ctx, given: number): Seg[] {
    const jr = !n0.suffix && /^(.*?),\s*(!?)\s*(.+)$/.exec(n0.given ?? ''), n: CslName = jr ? { ...n0, given: jr[1], suffix: jr[3], 'comma-suffix': !!jr[2] } : n0; const part = (k: string) => kids(el, 'name-part').find(p => p.attrs.name === k)?.attrs ?? {}, demote = this.style.attrs['demote-non-dropping-particle'] ?? 'display-and-sort'; if (n.literal) return this.wrap(rich(n.literal), part('family'), c); if (!n.family) return this.wrap(rich(n.given ?? ''), part('family'), c);
    const np = n['non-dropping-particle'] ?? '', dp = n['dropping-particle'] ?? '', join = (a: string, b: string) => (a && b ? a + (/['’-]$/.test(a) ? '' : ' ') + b : a + b), fam = n.family, roman_ = !/[\u0400-\u04ff\u0370-\u03ff]/.test(fam) && /\p{Script=Latin}/u.test(fam);
    let g = n.given ?? ''; const init = o['initialize-with'], full = o.initialize === 'false'; if (init !== undefined && g && (o.form !== 'short' || given) && given < 2) { g = this.initials(g, init, o['initialize-with-hyphen'] !== 'false', full); }
    const F = (t: string) => this.wrap(rich(this.smart(t)), part('family'), c), G = (t: string) => this.wrap(rich(this.smart(t)), part('given'), c), sp: Seg = { t: ' ' };
    if (!roman_ && !/[\u0370-\u04ff]/.test(fam)) return o.form === 'short' && !given ? F(fam) : [...F(fam), ...G(g)];
    if (o.form === 'short' && !given && !c.sort) return F(join(np, fam)); const inv = o['name-as-sort-order'] === 'all' || (o['name-as-sort-order'] === 'first' && i === 0) || n['static-ordering'];
    if (inv || c.sort) { const down = demote === 'display-and-sort' || (c.sort && demote === 'sort-only'), sep = c.sort ? ' ' : o['sort-separator'] ?? ', ', rest = [g, dp, down ? np : ''].reduce(join, ''), r = [...F(down ? fam : join(np, fam))]; if (rest) r.push({ t: sep }, ...G(rest)); if (n.suffix) r.push({ t: sep }, { t: n.suffix }); return r; }
    const r: Seg[] = []; if (g) r.push(...G(g)); if (dp) { if (r.length) r.push(sp); r.push(...G(dp)); } if (r.length && !/['’-]$/.test(dp)) r.push(sp); r.push(...F(join(np, fam))); if (n.suffix) r.push({ t: n['comma-suffix'] ? ', ' : ' ' }, { t: n.suffix }); return r;
  }
  private names(x: Xml, c: Ctx): Seg[] {
    const a = x.attrs, el = kid(x, 'name') ?? c.nameEl, etal = kid(x, 'et-al') ?? c.etal, labels = x.kids.findIndex(k => k.name === 'label'), label = x.kids[labels]?.attrs ?? c.label, before = labels >= 0 && labels < x.kids.findIndex(k => k.name === 'name'), o = this.opts(c, el), top = kid(this.style, c.at)?.attrs ?? {}; let vars = (a.variable ?? '').split(/\s+/).filter(Boolean), as = '';
    c.called++; if (vars.length === 2 && vars.includes('editor') && vars.includes('translator')) { const e = namesOf(c, 'editor'), t = namesOf(c, 'translator'); if (e.length && JSON.stringify(e) === JSON.stringify(t) && (this.L.terms.has('editortranslator|long') || this.L.terms.has('editor-translator|long'))) { vars = [vars[0]]; as = this.L.terms.has('editortranslator|long') ? 'editortranslator' : 'editor-translator'; } }
    const sub = c.pos !== 'first' && c.at === 'citation', min = Number((sub && o['et-al-subsequent-min']) || o['et-al-min'] || 0), use = Number((sub && o['et-al-subsequent-use-first']) || o['et-al-use-first'] || 1) + c.dis.names, groups: Seg[][] = [], names: string[] = []; let count = 0;
    for (const v of vars) {
      const list = namesOf(c, v); if (!list.length) continue; const cut = min > 0 && list.length >= min && use < list.length, shown = cut ? list.slice(0, use) : list, last = cut && o['et-al-use-last'] === 'true' && use <= list.length - 2; if (o.form === 'count') { count += shown.length; continue; }
      const P = shown.map((n, i) => this.person(n, i, o, el, c, c.dis.given[i] ?? 0)).filter(p => p.length), out: Seg[] = [], inv = (i: number) => o['name-as-sort-order'] === 'all' || (o['name-as-sort-order'] === 'first' && i === 0), D = o.delimiter;
      const pre = (how: string | undefined, n: number, i: number) => how === 'always' || (how === 'after-inverted-name' ? inv(i) : how !== 'never' && n >= 2);
      const and = c.sort ? '' : o.and === 'symbol' ? '&' : o.and === 'text' ? term(this.L, 'and') ?? 'and' : ''; P.forEach((p, i) => { if (i) { if (!cut && and && i === P.length - 1) out.push({ t: pre(o['delimiter-precedes-last'], i, i - 1) ? `${D.trimEnd()} ` : ' ' }, { t: `${and} ` }); else out.push({ t: c.sort ? ' ' : D }); } out.push(...p); });
      if (cut && (!c.sort || last)) { if (last) out.push({ t: c.sort ? ' ' : `${D}… ` }, ...this.person(list[list.length - 1], 99, o, el, c, 0)); else { const e = this.wrap(rich(term(this.L, etal?.attrs.term ?? 'et-al') ?? ''), etal?.attrs ?? {}, c); if (e.length) { out.push({ t: pre(o['delimiter-precedes-et-al'], P.length, P.length - 1) ? D : ' ' }, ...e); } } }
      let g = this.wrap(out, el?.attrs ? { ...el.attrs, delimiter: '' } : {}, c); if (g.length) names.push(text(g)); if (label && !c.sort && g.length) { const many = label.plural === 'always' || (label.plural !== 'never' && list.length > 1), l = this.wrap(rich(term(this.L, as || v, label.form, many) ?? ''), label, c); g = before ? [...l, ...g] : [...g, ...l]; } if (g.length) groups.push(g); if (c.subFor) c.gone.add(v);
    }
    if (o.form === 'count') { if (!count) return []; c.got++; return c.sort ? [{ t: String(count).padStart(6, '0') }] : this.wrap([{ t: String(count) }], a, c); }
    if (groups.length) { c.got++; const D = a.delimiter ?? top['names-delimiter'] ?? this.style.attrs['names-delimiter'] ?? '', r = this.wrap(groups.flatMap((g, i) => (i && D ? [{ t: D }, ...g] : g)), a, c); if (c.who === undefined) { c.who = names.length > 1 ? text(groups.flatMap((g, i) => (i && D ? [{ t: D }, ...g] : g))) : names[0]; if (c.hideWho) { c.hideWho = false; return []; } } return r; }
    const s = kid(x, 'substitute'); if (s) { const was = [c.nameEl, c.etal, c.label, c.subFor] as const; c.nameEl = el; c.etal = etal; c.label = label; c.subFor = 'names'; let r: Seg[] = []; for (const k of s.kids) { r = this.el(k, c); if (r.length) break; } [c.nameEl, c.etal, c.label, c.subFor] = was; if (r.length) { r = this.wrap(r, { ...a, 'text-case': '' }, c); if (c.who === undefined) { c.who = text(r); if (c.hideWho) { c.hideWho = false; return []; } } } return r; }
    return [];
  }

  // ── a whole document ──
  private ctx(it: CslItem, at: Ctx['at'], num: number, dis: Dis, extra: Partial<Ctx> = {}): Ctx { return { it, at, num, dis, pos: 'first', gone: new Set(), called: 0, got: 0, ...extra }; }
  private keysFor(part: 'citation' | 'bibliography', it: CslItem, num: number, dis = NO_DIS): { v: string; down: boolean }[] {
    return kids(kid(kid(this.style, part), 'sort'), 'key').map(k => { const a = k.attrs, sortNames: At = { 'name-as-sort-order': 'all', ...(a['names-min'] ? { 'et-al-min': a['names-min'] } : {}), ...(a['names-use-first'] ? { 'et-al-use-first': a['names-use-first'] } : {}), ...(a['names-use-last'] ? { 'et-al-use-last': a['names-use-last'] } : {}) }, c = this.ctx(it, part, num, { ...dis, suffix: '' }, { sort: true, sortNames }); const v = a.variable;
      const s = a.macro ? this.all(this.macros.get(a.macro)?.kids ?? [], c) : !v ? [] : NAMES.has(v) ? this.names({ name: 'names', attrs: { variable: v }, kids: [], text: '' }, { ...c, sortNames: { ...sortNames, form: 'long' } }) : DATES.has(v) ? this.date({ name: 'date', attrs: { variable: v }, kids: ['year', 'month', 'day'].map(name => ({ name: 'date-part', attrs: { name }, kids: [], text: '' })), text: '' }, c) : this.el({ name: 'text', attrs: { variable: v }, kids: [], text: '' }, c);
      return { v: text(s).replace(/[“”"‘’'[\](),]/g, '').replace(/^[\s.,]+/, '').trim().toLowerCase(), down: a.sort === 'descending' }; });
  }
  private order<T extends { k: { v: string; down: boolean }[] }>(xs: T[]): T[] { const col = new Intl.Collator(this.L.lang, { sensitivity: 'base', numeric: false }); return xs.map((x, i) => ({ x, i })).sort((a, b) => { for (let j = 0; j < a.x.k.length; j++) { const p = a.x.k[j], q = b.x.k[j]; if (p.v === q.v) continue; if (!p.v) return 1; if (!q.v) return -1; const r = /^-?\d+$/.test(p.v) && /^-?\d+$/.test(q.v) ? Number(p.v) - Number(q.v) : col.compare(p.v, q.v); if (r) return p.down ? -r : r; } return a.i - b.i; }).map(o => o.x); }

  /** Works out every citation and the list for these works, given in the order they are first cited. */
  document(items: CslItem[]) {
    const by = new Map(items.map(i => [i.id, i])), bib = kid(this.style, 'bibliography'), cit = kid(this.style, 'citation')!, ca = cit.attrs, layout = kid(cit, 'layout')!, num = new Map(items.map((x, i) => [x.id, i + 1])), dis = new Map<string, Dis>(items.map(i => [i.id, { ...NO_DIS, given: {} }])); let sorted = items;
    const sortKeys = (at: 'citation' | 'bibliography', i: CslItem) => this.keysFor(at, i, num.get(i.id)!, dis.get(i.id)!); if (bib && kid(bib, 'sort')) { sorted = this.order(items.map(i => ({ i, k: sortKeys('bibliography', i) }))).map(x => x.i); const down = kids(kid(bib, 'sort'), 'key').some(k => (k.attrs.variable === 'citation-number' || k.attrs.macro && this.uses(this.macros.get(k.attrs.macro), 'citation-number')) && k.attrs.sort === 'descending'); if (!down) sorted.forEach((x, i) => num.set(x.id, i + 1)); }
    const cite = (id: string, extra: Partial<Ctx> = {}) => { const c = this.ctx(by.get(id)!, 'citation', num.get(id)!, dis.get(id)!, extra); return { s: this.all(layout.kids, c), c }; }, plain = (id: string) => text(cite(id, {}).s);
    // Two works that would read the same: more names, then first names, then what the style itself asks, then a and b.
    const alike = (ids: string[]) => { const g = new Map<string, string[]>(); for (const id of ids) { const t = plain(id); g.set(t, [...(g.get(t) ?? []), id]); } return [...g.values()].filter(x => x.length > 1); }, ids = sorted.map(i => i.id), most = Math.max(1, ...items.map(i => (Array.isArray(i.author) ? i.author.length : 1)));
    if (!this.numbers) {
      const rule = ca['givenname-disambiguation-rule'] ?? 'by-cite'; if (ca['disambiguate-add-givenname'] === 'true' && rule !== 'by-cite') { const same = new Map<string, { id: string; at: number; g: string }[]>(), all = /^all/.test(rule), ini = (g: string) => this.initials(g, '.', true);
        for (const i of items) ((i.author ?? i.editor ?? []) as CslName[]).slice(0, all ? 99 : 1).forEach((n, at) => { if (n.family) { const k = `${n['non-dropping-particle'] ?? ''} ${n.family}`; same.set(k, [...(same.get(k) ?? []), { id: i.id, at, g: n.given ?? '' }]); } });
        for (const g of same.values()) for (const x of g) { const others = g.filter(y => y.g !== x.g); if (others.length) dis.get(x.id)!.given[x.at] = !/initials$/.test(rule) && others.some(y => ini(y.g) === ini(x.g)) ? 2 : 1; } }
      for (const g of alike(ids)) {
        let left = [g]; const copy = (id: string): Dis => ({ ...dis.get(id)!, given: { ...dis.get(id)!.given } }), kinds = (x: string[]) => new Set(x.map(plain)).size, split = () => { left = left.flatMap(x => alike(x)); }, addNames = ca['disambiguate-add-names'] === 'true', addGiven = ca['disambiguate-add-givenname'] === 'true', suffixes = ca['disambiguate-add-year-suffix'] === 'true';
        /** Tries a change on works that read the same and keeps it only if it tells them apart. */
        const step = (on: string[], set: (d: Dis) => void) => { const was = on.map(copy), n = kinds(on); on.forEach(id => set(dis.get(id)!)); if (kinds(on) > n) return true; on.forEach((id, i) => dis.set(id, was[i])); return false; };
        if (addNames) { for (let n = 1; n < most && left.length; n++) { for (const x of left) step(x, d => { d.names = n; }); split(); } }
        if (addGiven) for (let again = 0; again < most && left.length; again++) { let moved = false; for (const x of left) { found: for (let n = dis.get(x[0])!.names; n < (addNames ? most : dis.get(x[0])!.names + 1); n++) for (let at = 0; at < most; at++) for (const lv of [1, 2]) if (step(x, d => { d.names = Math.max(d.names, n); d.given[at] = Math.max(d.given[at] ?? 0, lv); })) { moved = true; break found; } } split(); if (!moved) break; }
        for (const x of left) step(x, d => { d.cond = true; }); split();
        if (suffixes) for (const x of left) ids.filter(id => x.includes(id)).forEach((id, i) => { dis.get(id)!.suffix = (i > 25 ? String.fromCharCode(96 + Math.floor(i / 26)) : '') + String.fromCharCode(97 + (i % 26)); });
      }
      if (bib && kid(bib, 'sort')) { sorted = this.order(sorted.map(i => ({ i, k: sortKeys('bibliography', i) }))).map(x => x.i); }
    }
    const seen = new Map<string, number>(); let before: CiteItem[] = [], notes = 0;
    /** One citation. Call once for each, in reading order: some styles shorten a work cited before. */
    const cluster = (list: CiteItem[]): Seg[] => {
      notes++; let xs = list.filter(x => by.has(x.id)).map((x, i, all) => { const prev = i ? all[i - 1] : before.length === 1 ? before[0] : undefined, first = !seen.has(x.id), same = prev?.id === x.id, pos = first ? 'first' : same ? (x.locator === prev!.locator && x.label === prev!.label ? 'ibid' : x.locator ? 'ibid-with-locator' : prev!.locator ? 'subsequent' : 'ibid') : 'subsequent', noteOf = seen.get(x.id); if (first) seen.set(x.id, notes); return { x, pos, noteOf }; }); before = list;
      if (!xs.length) return []; if (kid(cit, 'sort')) xs = this.order(xs.map(o => ({ ...o, k: sortKeys('citation', by.get(o.x.id)!) })));
      const D = layout.attrs.delimiter ?? '', how = ca.collapse; const made = xs.map(o => { const r = cite(o.x.id, { cite: o.x, pos: o.pos, noteOf: o.noteOf, hideWho: o.x['suppress-author'] }); let s = r.s; if (o.x.prefix) s = [...rich(o.x.prefix), ...(/\s$/.test(o.x.prefix) ? [] : [{ t: ' ' }]), ...s]; if (o.x.suffix) s = [...s, ...(/^[\s,;.)]/.test(o.x.suffix) ? [] : [{ t: ' ' }]), ...rich(o.x.suffix)]; return { ...o, s, who: r.c.who ?? '', num: num.get(o.x.id)!, suffix: r.c.dis.suffix }; });
      const out: Seg[] = [], add = (s: Seg[], d: string) => { if (!s.length) return; if (out.length) out.push({ t: d }); out.push(...s); };
      if (how === 'citation-number') { for (let i = 0; i < made.length;) { let j = i; while (made[j + 1] && made[j + 1].num === made[j].num + 1 && !made[j + 1].x.prefix && !made[j].x.suffix && !made[j].x.locator && !made[j + 1].x.locator && !made[j + 1].x.suffix) j++; if (j - i > 1) { add(made[i].s, i ? ca['after-collapse-delimiter'] ?? D : D); out.push({ t: '–' }, ...made[j].s); } else for (let k = i; k <= j; k++) add(made[k].s, D); i = j + 1; } }
      else if (how || ca['cite-group-delimiter'] !== undefined) {
        const gd = ca['cite-group-delimiter'] ?? D, groups: (typeof made)[] = []; for (const m of made) { const g = m.who ? groups.find(h => h[0].who === m.who) : undefined; if (g) g.push(m); else groups.push([m]); }
        for (const [gi, g] of groups.entries()) g.forEach((m, i) => { if (!i) return add(m.s, gi && groups[gi - 1].length > 1 ? ca['after-collapse-delimiter'] ?? D : D); if (!/^year/.test(how ?? '') || m.x.prefix) return add(m.s, gd); const p = g[i - 1], bare = cite(m.x.id, { cite: m.x, pos: m.pos, hideWho: true }).s, base = (z: typeof m) => { const t = text(cite(z.x.id, { cite: undefined, pos: z.pos, hideWho: true }).s); return z.suffix ? t.replace(new RegExp(`${z.suffix}(?=\\W*$)`), '') : t; }; if (/^year-suffix/.test(how!) && m.suffix && p.suffix && !m.x.locator && !p.x.locator && base(m) === base(p)) { const sd = ca['year-suffix-delimiter'] ?? ca['cite-group-delimiter'] ?? D; if (how === 'year-suffix-ranged') { let e = i; while (g[e + 1]?.suffix && base(g[e + 1]) === base(m) && g[e + 1].suffix.charCodeAt(0) === g[e].suffix.charCodeAt(0) + 1) e++; let b = i - 1; while (b > 0 && g[b - 1].suffix && base(g[b - 1]) === base(m) && g[b - 1].suffix.charCodeAt(0) === g[b].suffix.charCodeAt(0) - 1) b--; if (g[i - 1].suffix.charCodeAt(0) === m.suffix.charCodeAt(0) - 1 && e - b > 1) { if (i === e) out.push({ t: '–' }, { t: m.suffix }); return; } } return add([{ t: m.suffix }], sd); } return add(bare, m.x.locator || p.x.locator ? ca['after-collapse-delimiter'] ?? D : gd); });
      } else for (const m of made) add(m.s, D);
      const done = neat(this.around(out, layout.attrs), this.L.inQuote, this.close); if (this.note && /^ibid/i.test(done[0]?.t ?? '')) done[0].t = cap(done[0].t); return done;
    };
    const list = (): { id: string; s: Seg[] }[] => { if (!bib) return []; const lay = kid(bib, 'layout')!, sub = bib.attrs['subsequent-author-substitute']; let prev: string | undefined;
      return sorted.map(i => { const c = this.ctx(i, 'bibliography', num.get(i.id)!, dis.get(i.id)!), first = bib.attrs['second-field-align'], kidsOf = lay.kids; let s: Seg[] = []; const D = lay.attrs.delimiter ?? '';
        kidsOf.forEach((k, n) => { let r = this.el(k, c); if (!r.length) return; if (sub !== undefined && c.who && c.who === prev) { const t = text(r), at = t.indexOf(c.who); if (at >= 0) { r = [{ t: t.slice(0, at) + sub }, ...cutFrom(r, at + c.who.length)]; prev = `${c.who}\u0000done`; } } if (s.length && D) s.push({ t: D }); s.push(...r); if ((first && n === 0) || k.attrs.display === 'left-margin') { if (!/\s$/.test(text(s))) s.push({ t: ' ' }); } }); prev = c.who;
        return { id: i.id, s: neat(this.around(s, lay.attrs), this.L.inQuote, this.close) }; }); };
    return { cluster, list };
  }
}
function cutFrom(s: Seg[], n: number): Seg[] { const out: Seg[] = []; let i = 0; for (const x of s) { const a = Math.max(0, n - i); if (a < x.t.length) out.push({ ...x, t: x.t.slice(a) }); i += x.t.length; } return out; }

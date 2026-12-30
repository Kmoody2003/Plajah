// Finds what is printed on a sheet and where: sizes, heights, slopes, marks, tolerances, parts and short forms.
// Pure functions. Every item keeps the box it was read from, and anything that could be an ordinary word is left alone.
import type { Box, PlanSheet, ScaleNote, Word } from '../types';
import { bare, ownList, shortForm, suits } from './lexicon';

export type ItemKind = 'scale' | 'dimension' | 'angle' | 'bearing' | 'level' | 'contour' | 'slope' | 'tolerance' | 'fit' | 'gdt' | 'datum' | 'thread' | 'hole' | 'radius' | 'finish' | 'member' | 'rvalue' | 'grid' | 'reference' | 'mark' | 'room' | 'north' | 'stair' | 'revision' | 'note' | 'part' | 'value' | 'net' | 'abbreviation' | 'line';
export interface Item {
  id: string; kind: ItemKind; /** as printed */ text: string; at: Box; /** dictionary entry */ entry?: string; /** other meanings of the same letters */ others?: string[];
  /** The number: mm for lengths and heights, rise over run for slopes, ohms, farads, henries or volts for parts, degrees for angles. */ n?: number;
  more?: Record<string, string | number | boolean>; turn?: number; /** The whole line it sits in. */ line?: string;
}
export type Units = 'ft' | 'mm' | 'in' | undefined;
export interface Run { t: string; at: Box; turn: 0 | 90 | 180 | 270; size: number; parts: Array<{ w: Word; from: number; to: number }> }
const FRAC: Record<string, string> = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
/** One spelling for the marks files and scans write many ways. */
export const clean = (t: string) => t.replace(/[’‘′`]/g, "'").replace(/[”“″]|''/g, '"').replace(/[–—−]/g, '-').replace(/[⌀∅]/g, 'Ø').replace(/×/g, 'x').replace(/(\d?)([½¼¾⅛⅜⅝⅞])/g, (_, d, f) => `${d ? `${d} ` : ''}${FRAC[f]}`);
const join = (bs: Box[]): Box => { const x = Math.min(...bs.map(b => b[0])), y = Math.min(...bs.map(b => b[1])); return [x, y, Math.max(...bs.map(b => b[0] + b[2])) - x, Math.max(...bs.map(b => b[1] + b[3])) - y]; };
export const unionBox = join;
export const middle = (b: Box): [number, number] => [b[0] + b[2] / 2, b[1] + b[3] / 2];
/** Clear distance between two boxes, in points. */
export const apart = (a: Box, b: Box) => Math.hypot(Math.max(0, a[0] - b[0] - b[2], b[0] - a[0] - a[2]), Math.max(0, a[1] - b[1] - b[3], b[1] - a[1] - a[3]));

/** Words joined into the lines a person would read, for each way the text is turned. */
export function runsOf(sheet: Pick<PlanSheet, 'words'>): Run[] {
  const out: Run[] = [];
  for (const turn of [0, 90, 180, 270] as const) {
    const up = turn === 0 || turn === 180, ws = sheet.words.filter(w => w.t.trim() && (Math.round((((w.turn ?? 0) % 360) + 360) % 360 / 90) % 4) * 90 === turn).map(w => {
      const size = up ? w.h : w.w, len = up ? w.w : w.h, u = turn === 0 ? w.x : turn === 180 ? -(w.x + w.w) : turn === 90 ? w.y : -(w.y + w.h), v = turn === 0 ? w.y + w.h / 2 : turn === 180 ? -(w.y + w.h / 2) : turn === 90 ? -(w.x + w.w / 2) : w.x + w.w / 2; return { w, t: clean(w.t.trim()), size, len, u, v };
    }).sort((a, b) => a.v - b.v);
    type L = (typeof ws)[number]; const rows: L[][] = [];
    for (const w of ws) { let row: L[] | undefined; for (let i = rows.length - 1; i >= 0 && i > rows.length - 6; i--) if (Math.abs(rows[i][0].v - w.v) < 0.42 * Math.min(rows[i][0].size, w.size)) { row = rows[i]; break; } if (row) row.push(w); else rows.push([w]); }
    const flush = (g: L[]) => { let t = ''; const parts = g.map(x => { if (t) t += ' '; const from = t.length; t += x.t; return { w: x.w, from, to: t.length }; }); out.push({ t, turn, size: g[0].size, parts, at: join(g.map(x => [x.w.x, x.w.y, x.w.w, x.w.h])) }); };
    for (const row of rows) { row.sort((a, b) => a.u - b.u); let g: L[] = []; for (const w of row) { const p = g[g.length - 1]; if (p && (w.u - p.u - p.len > 1.5 * Math.max(p.size, w.size) || Math.max(p.size, w.size) > 1.7 * Math.min(p.size, w.size))) { flush(g); g = []; } g.push(w); } if (g.length) flush(g); }
  }
  return out;
}
/** Where some letters of a run sit on the sheet. */
export function boxIn(r: Run, from: number, to: number): Box {
  return join(r.parts.filter(p => p.from < to && p.to > from).map(({ w, from: f, to: t }) => {
    const n = t - f, a = Math.max(0, from - f) / n, b = Math.min(n, to - f) / n; if (a <= 0 && b >= 1) return [w.x, w.y, w.w, w.h] as Box;
    return r.turn === 0 ? [w.x + w.w * a, w.y, w.w * (b - a), w.h] : r.turn === 180 ? [w.x + w.w * (1 - b), w.y, w.w * (b - a), w.h] : r.turn === 90 ? [w.x, w.y + w.h * a, w.w, w.h * (b - a)] : [w.x, w.y + w.h * (1 - b), w.w, w.h * (b - a)] as Box;
  }));
}

const frac = (s?: string) => { if (!s) return 0; const [a, b] = s.split('/').map(Number); return b ? a / b : a; };
/** "1 1/2", "3/4", "2.5" as a number. */
const mixed = (s: string) => s.trim().split(/[\s-]+/).reduce((t, p) => t + frac(p), 0);
/** Feet and inches, or a metric size with its unit, in mm. */
export function sizeMm(t: string): number | undefined {
  const s = clean(t).trim(); let m = /^(\d+(?:\.\d+)?)\s?'(?:\s?-?\s?(\d+(?:\.\d+)?(?:[\s-]\d+\/\d+)?|\d+\/\d+)\s?")?$/.exec(s); if (m) return (Number(m[1]) * 12 + (m[2] ? mixed(m[2]) : 0)) * 25.4;
  m = /^(\d+(?:\.\d+)?(?:[\s-]\d+\/\d+)?|\d+\/\d+)\s?"$/.exec(s); if (m) return mixed(m[1]) * 25.4;
  m = /^(\d+(?:[.,]\d+)?)\s?(mm|cm|m)$/i.exec(s); return m ? Number(m[1].replace(',', '.')) * ({ mm: 1, cm: 10, m: 1000 } as Record<string, number>)[m[2].toLowerCase()] : undefined;
}
/** Which units a sheet is written in, from its scales and sizes. */
export function unitsOf(sheet: PlanSheet): Units {
  const t = clean(sheet.text || sheet.words.map(w => w.t).join(' '));
  if (sheet.discipline === 'electronics') return undefined;
  if (/\b(IN|ARE)\s+(MM|MILLIMET(ER|RE)S)\b|\bMILLIMET(ER|RE)S\b|\bUNITS?:?\s*MM\b/i.test(t)) return 'mm';
  if (/\b(IN|ARE)\s+INCHES\b|\bUNITS?:?\s*IN(CHES)?\b/i.test(t) && sheet.discipline === 'product') return 'in';
  if (sheet.scales.some(s => /['"]/.test(clean(s.label))) || /\d'-\d/.test(t)) return 'ft';
  if (sheet.discipline === 'product') return /\bM\d+\s?x\s?\d|\bISO 2768|\d\s?mm\b/.test(t) ? 'mm' : /\bUN[CF]\b|\d"/.test(t) ? 'in' : undefined;
  return sheet.scales.some(s => /^\s*1\s?:\s?\d+/.test(s.label)) || /\d\s?mm\b/i.test(t) ? 'mm' : undefined;
}

// Drawn lines, sorted so that the ones near a word can be found quickly.
interface Side { at: number; a: number; b: number; w: number } interface Lines { h: Side[]; v: Side[]; k: { h: number[]; v: number[] } }
const lineCache = new WeakMap<object, Lines>();
export function linesOf(sheet: PlanSheet): Lines {
  const s = sheet.strokes ?? [], had = lineCache.get(s); if (had && sheet.strokes) return had;
  const h: Side[] = [], v: Side[] = [];
  for (const [x1, y1, x2, y2, w = 0.5] of s) { const dx = Math.abs(x2 - x1), dy = Math.abs(y2 - y1); if (dx + dy < 0.5) continue; if (dy <= dx * 0.01 + 0.05) h.push({ at: (y1 + y2) / 2, a: Math.min(x1, x2), b: Math.max(x1, x2), w }); else if (dx <= dy * 0.01 + 0.05) v.push({ at: (x1 + x2) / 2, a: Math.min(y1, y2), b: Math.max(y1, y2), w }); }
  h.sort((p, q) => p.at - q.at || p.a - q.a); v.sort((p, q) => p.at - q.at || p.a - q.a); const out = { h, v, k: { h: h.map(l => l.at), v: v.map(l => l.at) } }; if (sheet.strokes) lineCache.set(s, out); return out;
}
function near(l: Lines, dir: 'h' | 'v', at: number, reach: number): Side[] { const k = l.k[dir]; let lo = 0, hi = k.length; while (lo < hi) { const m = (lo + hi) >> 1; if (k[m] < at - reach) lo = m + 1; else hi = m; } const out: Side[] = []; for (let i = lo; i < k.length && k[i] <= at + reach; i++) out.push(l[dir][i]); return out; }

/** The scale that covers a place on the sheet: the only one, or the nearest title below or beside it. */
export function scaleAt(sheet: PlanSheet, at: Box): ScaleNote | undefined {
  const s = sheet.scales.filter(x => x.ratio > 0); if (s.length < 2) return s[0]; const [x, y] = middle(at);
  const d = (n: ScaleNote) => { const [sx, sy] = middle(n.at); return Math.hypot(sx - x, (sy - y) * (sy >= y ? 0.8 : 2.2)); }; return s.reduce((a, b) => (d(b) < d(a) ? b : a));
}
export interface Span { dir: 'h' | 'v'; /** where the line sits across its length */ at: number; a: number; b: number; /** what the line measures on paper at the sheet's scale, in mm */ drawn?: number; /** the written size and the drawn line agree within 2 in 100 */ agrees?: boolean }
/** The dimension line a written size belongs to. */
const spans = new WeakMap<Item, { s: PlanSheet; v?: Span }>();
export function spanOf(item: Item, sheet: PlanSheet): Span | undefined { const had = spans.get(item); if (had?.s === sheet) return had.v; const v = findSpan(item, sheet); spans.set(item, { s: sheet, v }); return v; }
function findSpan(item: Item, sheet: PlanSheet): Span | undefined {
  const l = linesOf(sheet), dir = item.turn === 90 || item.turn === 270 ? 'v' : 'h', [cx, cy] = middle(item.at), c = dir === 'h' ? cx : cy, at = dir === 'h' ? cy : cx, size = dir === 'h' ? item.at[3] : item.at[2], half = (dir === 'h' ? item.at[2] : item.at[3]) / 2, ratio = scaleAt(sheet, item.at)?.ratio, all: Span[] = [];
  const close = near(l, dir, at, size * 1.7 + 1); for (const s of close) if (s.a <= c && s.b >= c && s.b - s.a > 3) all.push({ dir, at: s.at, a: s.a, b: s.b });
  const reach = half * 1.6 + 6, after = close.filter(q => q.a >= c && q.a - c < reach); for (const p of close) if (p.b <= c && c - p.b < reach) for (const q of after) if (Math.abs(q.at - p.at) < 0.8) all.push({ dir, at: p.at, a: p.a, b: q.b });
  if (!all.length) return undefined;
  if (ratio && item.n) for (const s of all) { s.drawn = (s.b - s.a) / 72 * 25.4 * ratio; s.agrees = Math.abs(s.drawn - item.n) <= item.n * 0.02 + 1.5 / 72 * 25.4 * ratio; }
  const fair = ratio && item.n ? all.filter(s => s.agrees || (s.drawn! < item.n! * 1.5 && s.drawn! > item.n! * 0.6)) : all;
  return fair.sort((p, q) => Number(!!q.agrees) - Number(!!p.agrees) || Math.abs(p.at - at) - Math.abs(q.at - at) || (p.b - p.a) - (q.b - q.a))[0];
}
export interface DimString { parts: Item[]; overall: Item; sum: number; /** sum less overall, in mm */ off: number }
const rowsOf = new WeakMap<Item[], { s: PlanSheet; v: DimString[] }>();
/** Rows of small sizes with one overall size beside them, and whether they add up. */
export function dimStrings(sheet: PlanSheet, items: Item[]): DimString[] { const had = rowsOf.get(items); if (had?.s === sheet) return had.v; const v = addRows(sheet, items); rowsOf.set(items, { s: sheet, v }); return v; }
function addRows(sheet: PlanSheet, items: Item[]): DimString[] {
  const ds = items.filter(i => i.kind === 'dimension' && i.n && !i.more?.spacing).map(i => ({ i, s: spanOf(i, sheet) })).filter((d): d is { i: Item; s: Span } => !!d.s), out: DimString[] = [];
  for (const dir of ['h', 'v'] as const) {
    const left = ds.filter(d => d.s.dir === dir).sort((p, q) => p.s.at - q.s.at || p.s.a - q.s.a), used = new Set<Item>();
    for (const first of left) {
      if (used.has(first.i)) continue; const chain = [first]; used.add(first.i);
      for (;;) { const end = chain[chain.length - 1], next = left.find(d => !used.has(d.i) && Math.abs(d.s.at - end.s.at) < 1.5 && Math.abs(d.s.a - end.s.b) < 2.5); if (!next) break; chain.push(next); used.add(next.i); }
      if (chain.length < 2) continue; const a = chain[0].s.a, b = chain[chain.length - 1].s.b;
      const over = left.filter(d => !chain.includes(d) && Math.abs(d.s.a - a) < 3 && Math.abs(d.s.b - b) < 3 && Math.abs(d.s.at - first.s.at) > 4).sort((p, q) => Math.abs(p.s.at - first.s.at) - Math.abs(q.s.at - first.s.at))[0];
      if (over) { const sum = chain.reduce((t, d) => t + d.i.n!, 0); out.push({ parts: chain.map(d => d.i), overall: over.i, sum, off: Math.abs(sum - over.i.n!) < 0.01 ? 0 : sum - over.i.n! }); }
    }
  }
  return out;
}

const SIGNS: Record<string, string> = { '⏤': 'straightness', '⏥': 'flatness', '○': 'circularity', '⌭': 'cylindricity', '⌒': 'line-profile', '⌓': 'surface-profile', '∠': 'angularity', '⊥': 'perpendicularity', '⟂': 'perpendicularity', '∥': 'parallelism', '⫽': 'parallelism', '⌖': 'position', '◎': 'concentricity', '⌯': 'symmetry', '↗': 'runout', '⌰': 'total-runout' };
const NAMED: Record<string, string> = { STRAIGHTNESS: 'straightness', FLATNESS: 'flatness', CIRCULARITY: 'circularity', CYLINDRICITY: 'cylindricity', ANGULARITY: 'angularity', PERPENDICULARITY: 'perpendicularity', PARALLELISM: 'parallelism', 'TRUE POSITION': 'position', POSITION: 'position', CONCENTRICITY: 'concentricity', SYMMETRY: 'symmetry', 'TOTAL RUNOUT': 'total-runout', RUNOUT: 'runout', PROFILE: 'surface-profile' };
const ROOM = /^(?:(?:MASTER|PRIMARY|MAIN|GUEST|FRONT|REAR|UPPER|LOWER|MEN'?S|WOMEN'?S|UNISEX|ACCESSIBLE|HALF|FULL|WALK-IN|COVERED|LIVING|DINING|FAMILY|GREAT|LAUNDRY|UTILITY|MECHANICAL|ELECTRICAL|CONFERENCE|MEETING|BREAK|WAITING|MUD|POWDER|SITTING|STORAGE|SERVER|MACHINE|EQUIPMENT|EXAM|SUN)\s)*(?:BED\s?ROOM|BATH(?:ROOM)?|KITCHEN(?:ETTE)?|LIVING|DINING|ROOM|HALL(?:WAY)?|ENTRY|FOYER|LOBBY|CLOSET|PANTRY|LAUNDRY|OFFICE|STUDY|DEN|LIBRARY|GARAGE|PORCH|DECK|PATIO|BALCONY|TERRACE|STAIRS?|STAIRWELL|CORRIDOR|RESTROOM|TOILET|SHOWER|STORAGE|MECHANICAL|ELECTRICAL|UTILITY|JANITOR|VESTIBULE|RECEPTION|CONFERENCE|CLASSROOM|STUDIO|WORKSHOP|LOFT|ATTIC|BASEMENT|CELLAR|NURSERY|GYM|CAFE|RETAIL|SALES|NAVE|SANCTUARY|CHAPEL|ELEVATOR|SHAFT)(?:\s(?:ROOM|AREA|HALL|BATH|\d{1,4}[A-Z]?))?$/i;
const NET = /^(?:[ADPS]?GND|EARTH|VCC|VDD|VSS|VEE|VIN|VOUT|VBAT|VBUS|VREF|AVCC|AVDD|AREF|SDA|SCL|MOSI|MISO|SCK|SCLK|TXD?|RXD?|N?RESET|NRST|RST|[+-]\d{1,2}(?:\.\d+)?V\d?|\d{1,2}V\d?)$/i;
const PART: Array<[RegExp, string]> = [[/^R\d/, 'el:resistor'], [/^C\d/, 'el:capacitor'], [/^L\d/, 'el:inductor'], [/^LED\d/, 'el:led'], [/^D\d/, 'el:diode'], [/^Q\d/, 'el:npn'], [/^(?:RV|VR)\d/, 'el:potentiometer'], [/^(?:SW|S)\d/, 'el:switch'], [/^F\d/, 'el:fuse'], [/^BT\d/, 'el:battery'], [/^T\d/, 'el:transformer'], [/^LS\d/, 'el:speaker']];
const MULT: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, R: 1, k: 1e3, K: 1e3, M: 1e6 };
const LEVEL_WHAT = "F\\.?F\\.?[EL]?|FGE|FG|EG|NG|RIM|INV(?:ERT)?|I\\.?E|TOC|TOW|TOS|TOB|TOF|BOF|BOS|TW|BW|TC|BC|TG|HP|LP|WSE|TBM|BM|ELEV(?:ATION)?|EL", FTIN = "\\d{1,4}\\s?'(?:\\s?-?\\s?\\d{1,2}(?:[\\s-]\\d+\\/\\d+)?\\s?\")?";
export const ROOMS = ROOM;

export function find(sheet: PlanSheet): Item[] {
  const out: Item[] = [], runs = runsOf(sheet), units = unitsOf(sheet), d = sheet.discipline, product = d === 'product' || sheet.views.includes('part'), elec = d === 'electronics' || (sheet.views.includes('schematic') && d !== 'electrical' && d !== 'plumbing' && d !== 'mechanical'), civil = d === 'civil' || d === 'survey' || d === 'landscape', building = !product && !elec, own = ownList(sheet), lines = linesOf(sheet);
  const planLike = sheet.views.some(v => /plan/.test(v)), lone: Array<{ r: Run; t: string }> = [], masks = new Map<Run, Uint8Array>();
  const add = (r: Run, from: number, to: number, kind: ItemKind, x: Partial<Item> = {}) => { const m = masks.get(r)!; for (let i = from; i < to; i++) if (m[i]) return; m.fill(1, from, to); const at = boxIn(r, from, to), it: Item = { id: `${kind}:${Math.round(at[0])}:${Math.round(at[1])}`, kind, text: r.t.slice(from, to).trim(), at, line: r.t, ...(r.turn && { turn: r.turn }), ...x }; while (out.some(o => o.id === it.id)) it.id += '+'; out.push(it); return it; };
  const each = (r: Run, re: RegExp, f: (m: RegExpExecArray) => void) => { for (const m of r.t.matchAll(re)) f(m as RegExpExecArray); };
  const len = (s: string, feet = units === 'ft') => { const v = sizeMm(s); if (v != null) return v; const n = Number(s.replace(/[^\d.+-]/g, '')); return n * (feet ? 304.8 : /\./.test(s) ? 1000 : 1); };
  const paired = new Set<string>(); for (const r of runs) each(r, /\bSECTION\s([A-Z])\s?-\s?\1\b/gi, m => paired.add(m[1].toUpperCase()));

  for (const r of runs) {
    masks.set(r, new Uint8Array(r.t.length)); const t = r.t, go = (m: RegExpExecArray, kind: ItemKind, x: Partial<Item> = {}) => add(r, m.index, m.index + m[0].length, kind, x);
    // Scale notes come first, since they hold sizes and ratios of their own.
    each(r, /(\d+(?:[\s-]\d+\/\d+)?|\d+\/\d+)\s?"\s?=\s?(\d+)\s?'(?:\s?-?\s?(\d+)\s?")?/g, m => go(m, 'scale', { n: (Number(m[2]) * 12 + Number(m[3] ?? 0)) / mixed(m[1]), entry: mixed(m[1]) === 1 && Number(m[2]) >= 10 ? 'scale:eng' : 'scale:arch' }));
    each(r, /\b(\d{1,3})\s?:\s?(\d{1,5})\b/g, m => { const q = Number(m[2]) / Number(m[1]); if (!/SLOPE|RAMP|PITCH|FALL|GRADE/i.test(t) && (/SCALE/i.test(t) || sheet.scales.some(s => Math.abs(s.ratio - q) < 1e-6 && apart(s.at, boxIn(r, m.index, m.index + m[0].length)) < 4))) go(m, 'scale', { n: q, entry: 'scale:ratio' }); });
    each(r, /\bN\.?T\.?S\.?(?![A-Z])|\bNOT TO SCALE\b/g, m => go(m, 'scale', { entry: 'scale:nts' }));
    each(r, /\b[NS]\s?\d{1,2}\s?°\s?(?:\d{1,2}\s?'\s?)?(?:\d{1,2}(?:\.\d+)?\s?"\s?)?[EW]\b/g, m => go(m, 'bearing', { entry: 'line:property' }));
    each(r, /(\d{1,3}(?:\.\d+)?)\s?°/g, m => go(m, 'angle', { n: Number(m[1]) }));

    if (elec) {
      each(r, /(?<![A-Z0-9])((?:IC|SW|LED|TP|BT|RV|VR|FB|LS|TR|CN|ZD|JP|[RCLDQUJPKFXYTS])\d{1,4}[A-Z]?)(?![A-Z0-9.])/g, m => go(m, 'part', { entry: PART.find(p => p[0].test(m[1]))?.[1], more: { name: m[1], ...(r.parts.length > 3 && { mention: true }) } }));
      each(r, /(?<![A-Z0-9.])(\d+(?:\.\d+)?)\s?([pnuµμmkKMR]?)(\d*)\s?(F|H|Ω|OHMS?|HZ|A|W)?(?![A-Z0-9])/gi, m => {
        const [, a, p, b, u0] = m, u = (u0 ?? '').toUpperCase(); if (!p && !u) return; if (/[a-z]/i.test(p) && !(p in MULT)) return; const n = Number(b ? `${a}.${b}` : a) * (p ? MULT[p] : 1), of = u === 'F' || (!u && /[pnuµμ]/.test(p)) ? 'F' : u === 'H' ? 'H' : u === 'HZ' ? 'Hz' : u === 'A' ? 'A' : u === 'W' ? 'W' : /[kKMR]/.test(p) || /^(Ω|OHM)/.test(u) ? 'Ω' : ''; if (!of || (p === 'm' && of === 'Ω')) return; go(m, 'value', { n, more: { of }, entry: 'el:value' });
      });
      each(r, /(?<![A-Z0-9])[+-]?[A-Z0-9][A-Z0-9.]*(?![A-Z0-9])/gi, m => { if (NET.test(m[0])) { const v = /^([+-]?\d{1,2}(?:\.\d+)?)V(\d?)$/i.exec(m[0]); go(m, 'net', { entry: /GND|VSS|EARTH/i.test(m[0]) ? 'el:ground' : v || /^V(CC|DD|IN|BAT|BUS)|^AV/i.test(m[0]) ? 'el:rail' : 'el:net', ...(v && { n: Number(v[2] ? `${v[1]}.${v[2]}` : v[1]) }) }); } });
    }
    // Frames, fits, holes and threads.
    each(r, /([⏤⏥○⌭⌒⌓∠⊥⟂∥⫽⌖◎⌯↗⌰])[\s|]*(Ø?)\s?(\d*\.?\d+)\s?([ⓂⓁ]?)[\s|]*((?:[A-Z](?![A-Z0-9])\s?[ⓂⓁ]?[\s|]*){0,3})/g, m => go(m, 'gdt', { entry: `gdt:${SIGNS[m[1]]}`, n: Number(m[3]) * (units === 'in' ? 25.4 : 1), more: { amount: m[3], round: !!m[2], mark: m[4] ?? '', datums: (m[5].match(/[A-Z]/g) ?? []).join(' ') } }));
    if (product) {
      each(r, /\b(TRUE POSITION|POSITION|FLATNESS|STRAIGHTNESS|CIRCULARITY|CYLINDRICITY|ANGULARITY|PERPENDICULARITY|PARALLELISM|CONCENTRICITY|SYMMETRY|TOTAL RUNOUT|RUNOUT|PROFILE)\s+(Ø?)(\d*\.\d+)((?:\s[A-F](?![A-Z0-9]))*)/g, m => go(m, 'gdt', { entry: `gdt:${NAMED[m[1]]}`, n: Number(m[3]) * (units === 'in' ? 25.4 : 1), more: { amount: m[3], round: !!m[2], mark: '', datums: m[4].trim() } }));
      each(r, /(?:(\d{1,2})\s?X\s)?(?:Ø\s?)?(\d{1,4}(?:\.\d+)?)\s?(?:(A|B|C|D|E|F|G|H|JS|K|M|N|P|R|S)(\d{1,2})(?:\/(a|b|c|d|e|f|g|h|js|k|m|n|p|r|s|t|u)(\d{1,2}))?|(f|g|h|js|k|m|n|p|r|s|u)(\d{1,2}))(?![A-Za-z0-9])/g, m => go(m, 'fit', { entry: 'tol:fit', n: Number(m[2]), more: { hole: m[3] ? `${m[3]}${m[4]}` : '', shaft: m[5] ? `${m[5]}${m[6]}` : m[7] ? `${m[7]}${m[8]}` : '', ...(m[1] && { times: Number(m[1]) }) } }));
    }
    each(r, /(?:(\d{1,2})\s?X\s)?(?<![A-Z0-9])M(\d{1,2}(?:\.\d)?)(?:\s?x\s?(\d(?:\.\d+)?))?(?:\s?-\s?(\d[A-Hg-h]))?(?![A-Z0-9])/gi, m => { if (!elec && (product || (m[3] && Number(m[3]) < 7)) && m[0].includes('M')) go(m, 'thread', { entry: 'call:thread', n: Number(m[2]), more: { metric: true, ...(m[3] && { pitch: Number(m[3]) }), ...(m[1] && { times: Number(m[1]) }), ...(m[4] && { grade: m[4] }) } }); });
    each(r, /(?:(\d{1,2})\s?X\s)?(#\d{1,2}|\d{1,2}(?:\/\d{1,2})?)\s?-\s?(\d{1,2})\s?(UNC|UNF|UNEF|NC|NF|NPT)\b(?:\s?-\s?(\d[AB]))?/g, m => { const no = m[2][0] === '#' ? 0.06 + 0.013 * Number(m[2].slice(1)) : mixed(m[2]); go(m, 'thread', { entry: m[4] === 'NPT' ? shortForm('NPT', d)[0]?.id : 'call:thread', n: no * 25.4, more: { metric: false, count: Number(m[3]), series: m[4], ...(m[1] && { times: Number(m[1]) }) } }); });
    if (!elec) each(r, /(?:(\d{1,2})\s?X\s)?(⌴\s?|⌵\s?|CBORE\s|CSK\s)?(?:Ø|\bDIA\.?\s)\s?(\d+\/\d+|\d*\.?\d+)\s?("?)(?:\s?(THRU|DEEP|(?:↧|DEPTH|DP)\s?(\d*\.?\d+)))?/g, m => { const v = m[3].includes('/') ? mixed(m[3]) : Number(m[3]); go(m, 'hole', { entry: /⌴|CBORE/.test(m[2] ?? '') ? 'call:counterbore' : /⌵|CSK/.test(m[2] ?? '') ? 'call:countersink' : 'call:diameter', n: v * (m[4] || units === 'in' || units === 'ft' ? 25.4 : 1), more: { ...(m[1] && { times: Number(m[1]) }), through: m[5] === 'THRU', ...(m[6] && { depth: Number(m[6]) }) } }); });
    if (product) each(r, /(?:(\d{1,2})\s?X\s)?(?<![A-Z0-9])R\s?(\d*\.?\d+)(?![A-Z0-9])/g, m => go(m, 'radius', { entry: 'call:radius', n: Number(m[2]) * (units === 'in' ? 25.4 : 1), more: m[1] ? { times: Number(m[1]) } : {} }));
    each(r, /\bR[az]\s?(\d+(?:\.\d+)?)/g, m => go(m, 'finish', { entry: 'mark:finish', n: Number(m[1]) }));
    each(r, /(\d*\.?\d+)?\s?±\s?(\d*\.?\d+)\s?(°?)/g, m => { if (Number(m[2]) === 0 && building) go(m, 'level', { n: 0, entry: 'mark:level', more: { what: 'zero' } }); else go(m, 'tolerance', { entry: /TOLERANCE|UNLESS|GENERAL/i.test(t) ? 'tol:general' : 'tol:pm', n: Number(m[2]), more: { plus: Number(m[2]), minus: Number(m[2]), degrees: !!m[3], general: /TOLERANCE|UNLESS|GENERAL/i.test(t), ...(m[1] && { size: Number(m[1]) }) } }); });
    if (product) each(r, /(\d*\.?\d+)?\s?\+\s?(\d*\.?\d+)\s?\/?\s?-\s?(\d*\.?\d+)/g, m => go(m, 'tolerance', { entry: 'tol:pm', n: Number(m[2]), more: { plus: Number(m[2]), minus: Number(m[3]), general: false, ...(m[1] && { size: Number(m[1]) }) } }));

    if (building) {
      // Slopes.
      each(r, /(\d+(?:[\s-]\d+\/\d+)?|\d+\/\d+|\d*\.\d+)\s?"\s?(?:PER\s|\/\s?|:\s?|IN\s)(?:1\s?'(?:\s?-\s?0")?|FT\b\.?|FOOT\b|12\s?"?)/g, m => go(m, 'slope', { n: mixed(m[1]) / 12, entry: 'mark:slope' }));
      each(r, /(\d{1,2}(?:\.\d{1,2})?)\s?%/g, m => { const rest = t.slice(m.index + m[0].length); if (Number(m[1]) <= 35 && !/^\s?(COMP|OF|MAX\.? DRY|RH|OPEN|DENS|MOIST|SUBM|AIR|TINT|COVER|DESIGN|CD\b|DD\b|TRANS)/i.test(rest) && (r.parts.length < 6 || /SLOPE|GRADE|FALL|PITCH|RAMP|DRAIN/i.test(t))) go(m, 'slope', { n: Number(m[1]) / 100, entry: 'mark:slope' }); });
      each(r, /\b(\d{1,2}(?:\.\d+)?)\s?:\s?12\b|\b1\s?:\s?(\d{1,3})\b|\b(\d(?:\.\d+)?)\s?H?\s?:\s?1\s?V?\b/g, m => { if (m[1] ? /SCALE/i.test(t) : m[2] ? !/SLOPE|RAMP|FALL|GRADE|PITCH/i.test(t) : !/SLOPE|H\s?:\s?1\s?V/i.test(t)) return; go(m, 'slope', { n: m[1] ? Number(m[1]) / 12 : m[2] ? 1 / Number(m[2]) : 1 / Number(m[3]), entry: 'mark:slope' }); });
      // Heights with a name before or after them.
      each(r, new RegExp(`((?:(?:T|B)\\.?\\s?O\\.?\\s?[A-Z]{2,9}\\.?|TOP OF [A-Z]+|${LEVEL_WHAT})\\.?(?:\\s(?:ELEV|EL)\\.?)?)\\s?[:=]?\\s?((?:[+-]\\s?)?(?:${FTIN}|\\d{1,5}\\.\\d{1,3}|[+-]\\s?\\d{3,5}))(?!\\d)`, 'g'), m => { const i = m.index; if (i && /[A-Z0-9]/.test(t[i - 1])) return; const what = m[1].replace(/\.?\s(ELEV|EL)\.?$/, '').trim(), e = shortForm(what, civil ? 'civil' : d)[0]; add(r, i, i + m[0].length, 'level', { n: len(m[2]), entry: e?.id ?? 'mark:level', more: { what: what.split(/\s/).map(bare).join(' '), said: m[2].trim() } }); });
      each(r, new RegExp(`(\\d{1,4}\\.\\d{1,2})\\s?(${LEVEL_WHAT})(?![A-Z0-9])`, 'g'), m => go(m, 'level', { n: len(m[1]), entry: shortForm(m[2], 'civil')[0]?.id ?? 'mark:level', more: { what: bare(m[2]), said: m[1] } }));
      if (units === 'mm') each(r, /(?<![\d.])[+-]\s?\d{1,3}\.\d{2,3}(?!\d)/g, m => go(m, 'level', { n: Number(m[0].replace(/\s/g, '')) * 1000, entry: 'mark:level', more: { what: 'EL', said: m[0] } }));
      // Rows of equal parts, steel, bars.
      const every = '(?:\\s(?:[A-Z.]+\\s){0,4}?@\\s?(\\d{1,3}(?:\\.\\d+)?)\\s?("?)\\s?(?:O\\.?\\s?C\\.?|C\\/C)?)?';
      each(r, new RegExp(`(?:\\((\\d)\\)\\s?)?(?<![\\dA-Z'"/.-])([1-8])\\s?[xX]\\s?(2|3|4|6|8|10|12|14|16)(?![\\d'"/.])${every}`, 'g'), m => go(m, 'member', { entry: 'call:lumber', n: m[4] ? Number(m[4]) * (m[5] || units === 'ft' ? 25.4 : 1) : undefined, more: { what: 'lumber', thick: Number(m[2]), deep: Number(m[3]), ...(m[1] && { times: Number(m[1]) }), use: /JOIST|RAFTER|STUD|HEADER|HDR|TRUSS|PLATE|BEAM/.exec(t)?.[0] ?? '' } }));
      each(r, new RegExp(`#\\s?(\\d{1,2})(?=\\s?(?:BAR|REBAR|@|DOWEL|E\\.?W|TIES|HOOP|STIRRUP|CONT|T&B|VERT|HORIZ))${every}`, 'g'), m => { if (Number(m[1]) >= 2 && Number(m[1]) <= 18) go(m, 'member', { entry: 'call:rebar', n: m[2] ? Number(m[2]) * 25.4 : undefined, more: { what: 'rebar', bar: Number(m[1]) } }); });
      each(r, /(?<![A-Z0-9])(W|HP|S|C|MC|WT)\s?(\d{1,2})\s?[xX]\s?(\d{1,3}(?:\.\d)?)(?![\d/])|(?<![A-Z0-9])(HSS|L)\s?(\d[\d/\s-]*[xX][\d/\s-]*\d(?:[xX][\d/]+)?)/g, m => go(m, 'member', { entry: 'call:steel', more: { what: 'steel', shape: m[1] ?? m[4], ...(m[2] && { deep: Number(m[2]), weight: Number(m[3]) }) } }));
      each(r, /\bR\s?-\s?(\d{1,2}(?:\.\d)?)\b/g, m => go(m, 'rvalue', { entry: 'call:rvalue', n: Number(m[1]) }));
    }
    // References to other drawings.
    if (!elec) {
      each(r, /(?:\b(?:SEE|REFER TO)\s)?(?:\b(DETAIL|SECTION|DET\.?|SECT\.?|ELEVATION)\s)?(?<![A-Z0-9.])([A-Z]|\d{1,2}[A-Z]?)\s?\/\s?([A-Z]{1,2}-?\d{1,3}(?:\.\d{1,2})?)(?![A-Z0-9])/g, m => { if (!product) go(m, 'reference', { entry: /SECT/.test(m[1] ?? '') ? 'mark:section' : /ELEV/.test(m[1] ?? '') ? 'mark:elevation' : 'mark:detail', more: { drawing: m[2], sheet: m[3] } }); });
      each(r, /\bSECTION\s([A-Z])\s?-\s?\1\b/g, m => go(m, 'reference', { entry: 'mark:section', more: { drawing: m[1], here: true } }));
      each(r, /\b(?:SHEET|SHT\.?|DWG\.?|SEE)\s([A-Z]{1,2}-?\d{1,3}(?:\.\d{1,2})?)(?![A-Z0-9])/g, m => { if (m[1] !== sheet.number) go(m, 'reference', { entry: 'scale:sheet', more: { sheet: m[1] } }); });
    }
    each(r, /\bREV(?:ISION)?\.?\s?[:#]?\s?([A-Z]|\d{1,2})(?![A-Z0-9])/g, m => go(m, 'revision', { entry: 'scale:revision', more: { rev: m[1] } }));
    each(r, /[△▲]\s?(\d{1,2})/g, m => go(m, 'revision', { entry: 'mark:revision', more: { rev: m[1] } }));

    // Written sizes.
    if (!elec) {
      each(r, /(@\s?)?(\d{1,4}(?:\.\d+)?\s?'(?:\s?-?\s?(?:\d{1,2}(?:\.\d+)?(?:[\s-]\d{1,2}\/\d{1,2})?|\d{1,2}\/\d{1,2})\s?")?|(?:\d{1,3}(?:\.\d+)?(?:[\s-]\d{1,2}\/\d{1,2})?|\d{1,2}\/\d{1,2}|\.\d+)\s?")(?!\w)/g, m => { const n = sizeMm(m[2].replace(/^\./, '0.')); if (n) add(r, m.index + (m[1]?.length ?? 0), m.index + m[0].length, 'dimension', { n, entry: 'line:dimension', more: m[1] ? { spacing: true } : {} }); });
      each(r, /(?<![\d.])(\d+(?:[.,]\d+)?)\s?(mm|cm|m)(?![A-Za-z0-9²³])/g, m => go(m, 'dimension', { n: sizeMm(m[0]), entry: 'line:dimension', more: /@\s?$/.test(t.slice(0, m.index)) ? { spacing: true } : {} }));
      const bareNo = /^\(?(\d{1,5}(?:\.\d{1,4})?|\.\d{1,4})\)?$/.exec(t);
      if (bareNo && (units === 'mm' || units === 'in') && !civil) { const n = Number(bareNo[1]) * (units === 'in' ? 25.4 : 1), it: Item = { id: 'x', kind: 'dimension', text: t, at: r.at, n, turn: r.turn }; const s = lines.h.length + lines.v.length ? spanOf(it, sheet) : undefined, ok = s ? (s.agrees || !sheet.scales.length) : !sheet.strokes?.length && (product ? /\./.test(t) : n >= 300 && n <= 60000 && n % 5 === 0); if (ok) add(r, 0, t.length, 'dimension', { n, entry: 'line:dimension', more: t[0] === '(' ? { reference: true } : {} }); }
    }
    // Rooms, stairs, marks, north.
    if (building && planLike && !civil && ROOM.test(t.trim())) add(r, 0, t.length, 'room', { entry: 'mark:room' });
    if (building && planLike) each(r, /^(UP|DN|DOWN)\.?(?:\s(\d{1,2})\s?R(?:ISERS)?)?$/g, m => go(m, 'stair', { entry: 'mark:stair', more: { way: m[1] === 'UP' ? 'up' : 'down', ...(m[2] && { risers: Number(m[2]) }) } }));
    if (building && !civil) each(r, /^([DW])-?(\d{1,3}[A-Z]?)$/g, m => go(m, 'mark', { entry: m[1] === 'D' ? 'mark:door' : 'mark:window', more: { of: m[1] === 'D' ? 'door' : 'window' } }));
    each(r, /\b(?:(TRUE|PLAN|PROJECT)\s)?NORTH(?=\s?(?:ARROW)?$)/g, m => { if (!/ELEV|WALL|SIDE|FACE/.test(t) && r.parts.length < 3) go(m, 'north', { entry: 'mark:north', more: { true: m[1] === 'TRUE' } }); });
    if (/^([A-Z]{1,2}|\d{1,3}(?:\.\d)?)$/.test(t) && !masks.get(r)![0]) lone.push({ r, t });
  }

  // Grid bubbles: letters or numbers in order along a line, each at the end of a long line.
  if (building) for (const side of [0, 1] as const) for (const re of [/^[A-HJ-Z]{1,2}$/, /^\d{1,2}(\.\d)?$/]) {
    const c = lone.filter(l => re.test(l.t) && !masks.get(l.r)![0]).map(l => ({ ...l, m: middle(l.r.at) })).sort((a, b) => a.m[1 - side] - b.m[1 - side] || a.m[side] - b.m[side]);
    for (let i = 0; i < c.length;) { let j = i + 1; while (j < c.length && Math.abs(c[j].m[1 - side] - c[i].m[1 - side]) < 6) j++; const row = c.slice(i, j).sort((a, b) => a.m[side] - b.m[side]); i = j; if (row.length < 2) continue;
      const v = row.map(x => /\d/.test(x.t) ? Number(x.t) : [...x.t].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)), up = v.every((n, k) => !k || n > v[k - 1]), down = v.every((n, k) => !k || n < v[k - 1]); if (!up && !down) continue;
      const tied = row.filter(x => near(lines, side ? 'h' : 'v', x.m[side], 2.5).some(l => l.b - l.a > 60 && Math.min(Math.abs(l.a - x.m[1 - side]), Math.abs(l.b - x.m[1 - side])) < x.r.size * 3.5)); if (sheet.strokes?.length ? tied.length < 2 : row.length < 3 || Math.abs(v[v.length - 1] - v[0]) > row.length + 1) continue;
      for (const x of sheet.strokes?.length ? tied : row) add(x.r, 0, x.t.length, 'grid', { entry: 'mark:grid', more: { across: side === 0 } }); }
  }
  // Cut marks that match a section title, and a lone N by an arrow.
  for (const l of lone) if (!masks.get(l.r)![0]) {
    if (paired.has(l.t)) add(l.r, 0, l.t.length, 'reference', { entry: 'mark:section', more: { drawing: l.t, here: false } });
    else if (l.t === 'N' && (planLike || civil) && !out.some(o => o.kind === 'north')) add(l.r, 0, 1, 'north', { entry: 'mark:north' });
    else if (product && /^[A-F]$/.test(l.t)) add(l.r, 0, 1, 'datum', { entry: 'gdt:datum' });
  }
  // A number over a sheet number, as in a detail bubble.
  if (building) for (const l of runs) { const m = /^([A-Z]{1,2}-?\d{1,3}(?:\.\d{1,2})?)$/.exec(l.t); if (!m || m[1] === sheet.number || masks.get(l)![0]) continue; const [x, y] = middle(l.at), top = lone.find(o => !masks.get(o.r)![0] && /^\d{1,2}$|^[A-Z]$/.test(o.t) && Math.abs(middle(o.r.at)[0] - x) < l.size * 1.2 && y - middle(o.r.at)[1] > 0 && y - middle(o.r.at)[1] < l.size * 2.6); if (top) { masks.get(top.r)!.fill(1); const it = add(l, 0, l.t.length, 'reference', { entry: 'mark:detail', more: { drawing: top.t, sheet: m[1] } }); if (it) { it.at = join([top.r.at, l.at]); it.text = `${top.t}/${m[1]}`; } } }
  // Contour heights: several whole numbers standing alone, a step apart.
  if (civil) { const c = lone.filter(l => /^\d{2,4}$/.test(l.t) && !masks.get(l.r)![0]), v = [...new Set(c.map(l => Number(l.t)))].sort((a, b) => a - b), step = v.length > 2 ? Math.min(...v.slice(1).map((n, i) => n - v[i])) : 0; if (step && [1, 2, 5, 10, 20].includes(step) && v[v.length - 1] - v[0] <= step * 40) for (const l of c) add(l.r, 0, l.t.length, 'contour', { n: Number(l.t) * (units === 'ft' ? 304.8 : 1000), entry: 'line:contour-existing', more: { step } }); }
  // Numbered notes.
  const numbered = runs.filter(r => r.turn === 0).flatMap(r => { const m = /^(\d{1,2})[.)](?:\s+(.*))?$/.exec(r.t); if (!m) return []; const rest = m[2] ? r : runs.find(o => o !== r && o.turn === 0 && Math.abs(middle(o.at)[1] - middle(r.at)[1]) < r.size * 0.5 && o.at[0] > r.at[0] && o.at[0] - r.at[0] - r.at[2] < r.size * 6); const t = m[2] ?? rest?.t; return t && t.length > 8 && /[A-Za-z]{3}/.test(t) ? [{ n: Number(m[1]), t, at: rest && rest !== r ? join([r.at, rest.at]) : r.at, x: (rest ?? r).at[0], size: r.size }] : []; });
  // A note may run on for several lines, which line up under its first word or its number.
  if (numbered.length > 1) for (const n of numbered) for (let k = 0; k < 8; k++) { const next = runs.find(r => r.turn === 0 && !/^\d{1,2}[.)]/.test(r.t) && !/^[A-Z ]{3,30}NOTES:?$/.test(r.t) && Math.abs(r.size - n.size) < 0.6 && r.at[1] > n.at[1] + n.at[3] - 1 && r.at[1] - n.at[1] - n.at[3] < n.size * 1.6 && r.at[0] >= n.at[0] - 1 && r.at[0] < n.x + n.size * 3.2 && r.parts.length > 1); if (!next) break; n.t += ` ${next.t}`; n.at = join([n.at, next.at]); }
  if (numbered.length > 1) for (const n of numbered) { const it: Item = { id: `note:${Math.round(n.at[0])}:${Math.round(n.at[1])}`, kind: 'note', text: n.t, at: n.at, entry: 'mark:note', n: n.n, line: n.t }; out.push(it); }

  // Short forms last, from letters nothing else has claimed.
  for (const r of runs) {
    const t = r.t, m = masks.get(r)!; if (/^\s*\d+\s+[\w .]+\b(ST|AVE|RD|DR|LN|CT|BLVD|HWY|PL|WAY|STREET|ROAD)\b/.test(t) && building && !/\d['"]/.test(t) && !/@/.test(t) || /\b[A-Z]{2}\.?\s+\d{5}(-\d{4})?\b/.test(t) || /ABBREVIATION/i.test(t)) continue;
    for (const k of t.matchAll(/(?<![A-Za-z0-9.-])(?:(?:[A-Z]\.){2,5}(?:[A-Z](?![A-Za-z]))?|[A-Z]\/[A-Z]?(?![A-Z])|[A-Z]&[A-Z]{1,2}|[A-Z]{2,7})\.?(?![A-Za-z0-9-])/g)) {
      const from = k.index!, to = from + k[0].length; if (m.subarray(from, to).some(Boolean)) continue; const b = bare(k[0]), mine = own.get(b), es = shortForm(b, d), dotted = /^[A-Z]\.[A-Z]/.test(k[0]); if (!es.length && !mine) continue;
      let e = es[0]; if (e?.word) { if (b === 'NO' && /^\s?\d/.test(t.slice(to)) && k[0].endsWith('.')) e = es.find(x => x.full === 'number')!; else if (b === 'IN' && /\d\s?$/.test(t.slice(0, from)) && !m[Math.max(0, from - 2)]) { /* inches */ } else if (!dotted) continue; else e = es.find(x => x.full !== 'number') ?? e; }
      if (!mine && e && suits(e, d) === 0) continue; const alike = mine && es.find(x => x.full && (mine.includes(x.full) || x.full.includes(mine))); if (alike) e = alike;
      // A size before MAX or MIN still leaves the word to be read.
      add(r, from, to, 'abbreviation', { entry: e?.id, others: es.filter(x => x !== e).map(x => x.id), more: { short: b, ...(mine && { own: mine }) } });
    }
  }
  if (elec) for (const p of out.filter(o => o.kind === 'part' && !o.more!.mention)) { if (/^D/.test(p.text) && runs.some(r => /\bLED\b/.test(r.t) && r.parts.length < 4 && apart(r.at, p.at) < 24)) p.entry = 'el:led'; if (/^(U|IC)/.test(p.text)) { const n = runs.find(r => r.parts.length === 1 && /^(?=.*\d)(?=.*[A-Z])[A-Z0-9-]{4,}$/.test(r.t) && apart(r.at, p.at) < 40); if (n) { p.more = { ...p.more, model: n.t }; if (/555/.test(n.t)) p.entry = 'el:ne555'; else if (/7805/.test(n.t)) p.entry = 'el:reg7805'; } } const want = /^R|^V/.test(p.text) ? 'Ω' : /^C/.test(p.text) ? 'F' : /^L\d/.test(p.text) ? 'H' : /^F/.test(p.text) ? 'A' : ''; const v = want && out.filter(o => o.kind === 'value' && o.more!.of === want && !o.more!.for).sort((a, b) => apart(a.at, p.at) - apart(b.at, p.at))[0]; if (v && apart(v.at, p.at) < 34) { p.n = v.n; p.more = { ...p.more, value: v.text }; v.more!.for = p.text; } }
  return [...out, ...lineTypes(sheet)];
}

/** Dashed and broken lines, told apart by the lengths of their pieces. The longest of each kind is returned. */
export function lineTypes(sheet: PlanSheet): Item[] {
  const l = linesOf(sheet), best = new Map<string, { at: Box; len: number }>(), civil = sheet.discipline === 'civil' || sheet.discipline === 'survey';
  for (const dir of ['h', 'v'] as const) { const s = l[dir]; for (let i = 0; i < s.length;) {
    let j = i + 1; const same = (p: Side, q: Side) => Math.abs(q.at - p.at) < 0.3 && Math.abs(q.w - p.w) < 0.05; while (j < s.length && same(s[i], s[j])) j++;
    const row = s.slice(i, j).sort((a, b) => a.a - b.a); i = j; let g: Side[] = [];
    const done = () => { if (g.length > 4) { const ls = g.slice(1, -1).map(p => p.b - p.a), max = Math.max(...ls), min = Math.min(...ls); let kind = ''; if (max / min < 1.35 && max < 24) kind = 'line:hidden'; else if (max / min > 1.8) { const c = ls.map(x => (x > (max + min) / 2 ? 'L' : 's')).join(''); if (!/LL|ss/.test(c)) kind = 'line:centre'; else if (!/LL|sss/.test(c) && /LssL/.test(c)) kind = civil ? 'line:property' : 'line:phantom'; } const len = g[g.length - 1].b - g[0].a; if (kind && len > (best.get(kind)?.len ?? 30)) best.set(kind, { len, at: dir === 'h' ? [g[0].a, g[0].at - 3, len, 6] : [g[0].at - 3, g[0].a, 6, len] }); } g = []; };
    for (const p of row) { const q = g[g.length - 1]; if (q && (p.a - q.b < 0.6 || p.a - q.b > 14)) done(); g.push(p); } done();
  } }
  return [...best].map(([entry, b]) => ({ id: `line:${entry}`, kind: 'line' as const, text: '', at: b.at, entry }));
}

/** What is under a point, smallest first, then the nearest within reach. */
export const itemsAt = (items: Item[], x: number, y: number, reach = 6): Item[] => items.map(i => [apart(i.at, [x, y, 0, 0]), i] as const).filter(p => p[0] <= reach).sort((a, b) => a[0] - b[0] || a[1].at[2] * a[1].at[3] - b[1].at[2] * b[1].at[3]).map(p => p[1]);
export const itemsIn = (items: Item[], b: Box): Item[] => items.filter(i => apart(i.at, b) === 0);

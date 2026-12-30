// Plain ways to say a size, and questions whose answers come from the open sheet and can be checked.
import { feelLength } from '../../cad/guide/sizeSense';
import type { Box, PlanSheet } from '../types';
import { entry, shortForm, type Entry } from './lexicon';
import { apart, clean, dimStrings, middle, scaleAt, sizeMm, spanOf, unitsOf, type DimString, type Item, type Units } from './find';

const SMALL: Array<[number, string]> = [[0.1, 'a sheet of paper is thick'], [0.8, 'a bank card is thick'], [3, 'two stacked pennies'], [7, 'a pencil is thick'], [21, 'a US nickel is wide'], [43, 'a golf ball is wide'], [86, 'a bank card is long']];
/** What a length feels like, down to the thickness of paper. */
export function feel(mm: number): string { const m = Math.abs(mm); if (!m) return ''; if (m > 115) return feelLength(m); const [r, what] = SMALL.reduce((a, b) => (Math.abs(Math.log(b[0] / m)) < Math.abs(Math.log(a[0] / m)) ? b : a)); return m < 0.06 ? 'thinner than a sheet of paper' : m / r > 1.3 ? `a bit more than ${what}` : m / r < 0.75 ? `a bit less than ${what}` : `about what ${what}`; }
const num = (n: number, p = 2) => String(+n.toFixed(p));
/** Feet and inches to the nearest sixteenth. */
export function feetInches(mm: number): string { let s = Math.round(Math.abs(mm) / 25.4 * 16); const f = Math.floor(s / 192); s -= f * 192; const i = Math.floor(s / 16); let n = s % 16, d = 16; while (n && n % 2 === 0) { n /= 2; d /= 2; } const inch = `${i || !n ? i : ''}${n ? `${i ? ' ' : ''}${n}/${d}` : ''}`; return `${mm < 0 ? '-' : ''}${f ? `${f}'-${n && !i ? '0 ' : ''}${inch}"` : `${inch}"`}`; }
/** A length in the sheet's own units, with the other system after it. */
export function sayLength(mm: number, units: Units, both = true): string {
  const metric = Math.abs(mm) >= 1000 ? `${num(mm / 1000)} m` : `${num(mm, 2)} mm`; if (units === 'ft') return feetInches(mm) + (both ? ` (${metric})` : ''); if (units === 'in') return `${num(mm / 25.4, 4)} in${both ? ` (${metric})` : ''}`;
  return Math.abs(mm) >= 1000 ? `${num(mm, 1)} mm${both ? `, which is ${num(mm / 1000)} m` : ''}` : metric;
}
export const sayHeight = (mm: number, units: Units) => units === 'ft' ? `${num(mm / 304.8)} ft` : `${num(mm / 1000, 3)} m`;

export type Answer = { kind: 'number'; value: number; within: number; /** 'length' takes feet and inches or metric; the value is in mm */ of: 'length' | 'count' | 'plain'; unit: string } | { kind: 'choice'; options: string[]; right: number } | { kind: 'words'; any: string[] } | { kind: 'point'; boxes: Box[]; reach: number };
export interface Question { id: string; /** 1 find it, 2 read it, 3 measure it, 4 work it out, 5 check it, 6 compare the views */ level: 1 | 2 | 3 | 4 | 5 | 6; ask: string; hint: string; answer: Answer; /** shown after an answer */ because: string; /** where to look, shown after an answer */ at: Box[] }
export interface Marked { right: boolean; say: string }
const flat = (s: string) => clean(s).toLowerCase().replace(/[^a-z0-9/.]+/g, '');
/** Mark an answer: words or a number as typed, an option number, or a point on the sheet. */
export function check(q: Question, given: string | number | [number, number]): Marked {
  const a = q.answer, ok = (right: boolean, close = ''): Marked => ({ right, say: right ? `Yes. ${q.because}` : `${close || 'Not that one.'} ${q.hint}` });
  if (a.kind === 'point') return Array.isArray(given) ? ok(a.boxes.some(b => apart(b, [given[0], given[1], 0, 0]) <= a.reach)) : { right: false, say: 'Point to it on the drawing.' };
  if (a.kind === 'choice') return ok(Number(given) === a.right);
  const s = String(given).trim(); if (!s) return { right: false, say: 'Type an answer first.' };
  if (a.kind === 'words') return ok(a.any.some(w => flat(w) === flat(s)));
  const plain = Number(s.replace(/,/g, '').replace(/\s*(ft|feet|foot|mm|m|in|inches|inch|%|percent|hz|ma|ohms?|times)\.?$/i, '')); let v: number;
  if (a.of === 'length') { const per: Record<string, number> = { feet: 304.8, inches: 25.4, mm: 1, m: 1000 }, w = /\s*(feet|foot|ft|inches|inch|in|mm|cm|m)\.?$/i.exec(s)?.[1]?.toLowerCase(), k = w ? (/^f/.test(w) ? 304.8 : /^i/.test(w) ? 25.4 : { mm: 1, cm: 10, m: 1000 }[w]!) : per[a.unit]; v = sizeMm(s) ?? (/^\d+\s*(ft|feet)\.?\s+\d/i.test(s) ? sizeMm(s.replace(/\s*(ft|feet)\.?\s*/i, "'-").replace(/\s*(inches|inch|in)\.?\s*$/i, '') + '"') : undefined) ?? Number(s.replace(/[a-z.]+$/i, '').trim()) * k; }
  else v = plain;
  if (!Number.isFinite(v)) return { right: false, say: 'That does not read as a number. Try again.' };
  const off = Math.abs(v - a.value); return ok(off <= a.within + 1e-9, off < Math.abs(a.value) * 0.12 ? 'Close, but not quite.' : 'Not that number.');
}

/** A steady shuffle, so a question looks the same each time the sheet is opened. */
const mix = <T,>(list: T[], seed: string): T[] => { let h = 7; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return list.map(x => { h = (h * 1103515245 + 12345) >>> 0; return [h, x] as const; }).sort((a, b) => a[0] - b[0]).map(p => p[1]); };
export const choice = (right: string, wrong: string[], seed: string): Answer => { const options = mix([right, ...[...new Set(wrong)].filter(w => w !== right).slice(0, 3)], seed); return { kind: 'choice', options, right: options.indexOf(right) }; };
const within = (u: Units) => (u === 'mm' ? { unit: 'mm', k: 1 } : u === 'in' ? { unit: 'inches', k: 25.4 } : { unit: 'feet', k: 304.8 });

export function askNumber(s: PlanSheet): Question | undefined { if (!s.number) return undefined; const w = s.words.filter(x => x.t.trim() === s.number).sort((a, b) => b.h - a.h)[0]; return { id: 'number', level: 1, ask: 'What is the number of this sheet?', hint: 'Look in the bottom right corner for the largest letters.', answer: { kind: 'words', any: [s.number, s.number.replace('-', '')] }, because: `It is ${s.number}. Say it when you ask anyone about this drawing.`, at: w ? [[w.x, w.y, w.w, w.h]] : [] }; }
export function askScale(s: PlanSheet): Question | undefined {
  const c = s.scales.find(x => x.ratio > 0); if (!c) return undefined; const u = unitsOf(s), { unit, k } = within(u);
  if (u === 'ft') { const real = c.ratio / 12 * 2; return { id: 'scale', level: 2, ask: `The scale is ${c.label}. A line is 2 inches long on the full-size paper. How many feet is it really?`, hint: `One inch of paper stands for ${num(c.ratio / 12)} feet here.`, answer: { kind: 'number', of: 'length', value: real * 304.8, within: 20, unit }, because: `Each inch of paper stands for ${num(c.ratio / 12)} feet, and 2 x ${num(c.ratio / 12)} is ${num(real)}.`, at: [c.at] }; }
  const paper = 30, real = paper * c.ratio * (u === 'in' ? 25.4 : 1); return { id: 'scale', level: 2, ask: `The scale is ${c.label}. A line is ${paper} ${u === 'in' ? 'inches' : 'mm'} long on the full-size paper. How long is it really, in ${unit}?`, hint: c.ratio < 1 ? 'This is drawn bigger than life, so the real thing is smaller.' : `Multiply by ${num(c.ratio)}.`, answer: { kind: 'number', of: 'length', value: real, within: k * 0.01 + real * 0.005, unit }, because: `${paper} x ${num(c.ratio, 3)} is ${num(paper * c.ratio)}.`, at: [c.at] };
}
export function askCount(s: PlanSheet, items: Item[], kind: 'door' | 'window' | 'grid' | 'part'): Question | undefined {
  const of = items.filter(i => kind === 'grid' ? i.kind === 'grid' : kind === 'part' ? i.kind === 'part' && !i.more?.mention && i.entry === 'el:resistor' : i.kind === 'mark' && i.more?.of === kind); if (of.length < 2 || of.length > 24) return undefined;
  const what = kind === 'grid' ? 'grid bubbles' : kind === 'part' ? 'resistors' : `${kind} marks`; return { id: `count-${kind}`, level: 1, ask: `How many ${what} are on this sheet?`, hint: kind === 'part' ? 'Resistors are named R and a number.' : kind === 'grid' ? 'Look for circles at the ends of long thin lines.' : `Look for ${kind === 'door' ? 'D' : 'W'} and a number.`, answer: { kind: 'number', of: 'count', value: of.length, within: 0, unit: '' }, because: `There are ${of.length}: ${of.map(i => i.text).join(', ')}.`, at: of.map(i => i.at) };
}
const POINTS: Array<[string, (i: Item) => boolean, string, string, string]> = [
  ['north', i => i.kind === 'north', 'Find the north arrow.', 'Look for a single N near the drawing title.', 'Now you know where the sun is at noon: opposite, if you are in the northern half of the world.'],
  ['door', i => i.kind === 'mark' && i.more?.of === 'door', 'Find a door mark.', 'It is a D and a number beside a quarter circle.', 'The mark leads to the door table, where the size and lock are.'],
  ['level', i => i.kind === 'level', 'Find a place where a height is written.', 'Look for EL, FF or a number with a level mark.', 'That height is measured from the zero point everyone on the job shares.'],
  ['cut', i => i.kind === 'reference', 'Find a mark that sends you to another drawing.', 'Look for a circle or a pair of letters.', 'Reading a set means following these marks from sheet to sheet.'],
  ['slope', i => i.kind === 'slope', 'Find where a slope is written.', 'Look for a percent sign, or two numbers with a colon.', 'The slope tells you which way water will go.'],
  ['datum', i => i.kind === 'datum', 'Find a datum letter.', 'It is one capital letter in a small box.', 'Everything in the tolerance frames is measured from these faces.'],
  ['frame', i => i.kind === 'gdt', 'Find a tolerance frame.', 'It is a long thin box split into parts.', 'Read it left to right: the sign, the amount, the datums.'],
  ['ground', i => i.kind === 'net' && i.entry === 'el:ground', 'Find a ground connection.', 'Look for GND or three lines getting shorter.', 'Every ground on the sheet is the same connection.'],
  ['rail', i => i.kind === 'net' && i.entry === 'el:rail', 'Find where the power comes in.', 'Look for a voltage such as +5V.', 'Follow it to see which parts are fed.'],
];
export function askPoints(items: Item[]): Question[] { return POINTS.flatMap(([id, is, ask, hint, because]) => { const at = items.filter(is).map(i => i.at); return at.length ? [{ id: `find-${id}`, level: 1 as const, ask, hint, because, at, answer: { kind: 'point' as const, boxes: at, reach: 16 } }] : []; }); }
export function askMeaning(s: PlanSheet, items: Item[], limit = 3): Question[] {
  const seen = new Set<string>(), all = items.filter(i => i.kind === 'abbreviation' && i.entry && !i.more?.own && !seen.has(i.entry) && seen.add(i.entry)); const e = all.map(i => ({ i, e: entry(i.entry!)! })).sort((a, b) => Number(!!b.i.others?.length) - Number(!!a.i.others?.length)).slice(0, limit), pool = ['floor drain', 'on center', 'finished floor', 'not to scale', 'top of wall', 'cleanout', 'existing', 'typical', 'stainless steel', 'center line'];
  return e.map(({ i, e: x }) => ({ id: `means-${x.term}`, level: 2 as const, ask: `On this sheet, what does ${i.text.replace(/^([A-Z&/]+)\.$/, '$1')} stand for?`, hint: `Read the words around it: "${(i.line ?? i.text).slice(0, 80)}".`, answer: choice(x.full!, [...shortForm(x.term, s.discipline).slice(1).map(o => o.full!), ...mix(pool, x.term)].filter(o => o !== x.full), x.term), because: x.what, at: [i.at] }));
}
export function askString(d: DimString, u: Units): Question { const { unit } = within(u), over = d.overall; return { id: `string-${over.id}`, level: 4, ask: `Add up this row of sizes: ${d.parts.map(p => p.text).join(', ')}. What is the total${u === 'ft' ? ', in feet and inches' : ` in ${unit}`}?`, hint: u === 'ft' ? 'Add the feet, add the inches, then turn every 12 inches into a foot.' : 'Add them one at a time.', answer: { kind: 'number', of: 'length', value: d.sum, within: u === 'mm' ? 0.01 : 1.6, unit }, because: `The row adds up to ${sayLength(d.sum, u, false)}. The overall size printed is ${over.text}, ${d.off ? `so they disagree by ${sayLength(Math.abs(d.off), u, false)}. Someone should be asked` : 'so they agree'}.`, at: [...d.parts.map(p => p.at), over.at] }; }
/** Does the printed total match its parts? */
export function askAgree(d: DimString, u: Units): Question { return { id: `agree-${d.overall.id}`, level: 5, ask: `Do these sizes agree with the overall size of ${d.overall.text}? ${d.parts.map(p => p.text).join(' + ')}`, hint: 'Add the row, then set it beside the overall size.', answer: { kind: 'choice', options: ['Yes, they agree', 'No, they do not'], right: d.off ? 1 : 0 }, because: d.off ? `The row adds up to ${sayLength(d.sum, u, false)}, which is ${sayLength(Math.abs(d.off), u, false)} ${d.off < 0 ? 'less' : 'more'} than the overall size. On a real job you would write and ask, and not guess which is right.` : `Both come to ${sayLength(d.sum, u, false)}.`, at: [...d.parts.map(p => p.at), d.overall.at] }; }
export function askMeasure(s: PlanSheet, items: Item[]): Question | undefined {
  const u = unitsOf(s), c = items.filter(i => i.kind === 'dimension' && i.n).map(i => ({ i, p: spanOf(i, s) })).filter(x => x.p?.agrees && x.p.b - x.p.a > 60).sort((a, b) => b.i.n! - a.i.n!)[0]; if (!c) return undefined; const r = scaleAt(s, c.i.at)!, paper = (c.p!.b - c.p!.a) / 72 * (u === 'mm' ? 25.4 : 1), { unit } = within(u);
  return { id: `measure-${c.i.id}`, level: 3, ask: `The line for ${c.i.text} is ${num(paper)} ${u === 'mm' ? 'mm' : num(paper) === '1' ? 'inch' : 'inches'} long on the full-size paper. Using ${r.label}, how long should the real thing be${u === 'ft' ? ' in feet' : ` in ${unit}`}?`, hint: u === 'ft' ? `Each inch of paper is ${num(r.ratio / 12)} feet.` : `Multiply by ${num(r.ratio, 3)}.`, answer: { kind: 'number', of: 'length', value: c.i.n!, within: c.i.n! * 0.02 + (u === 'ft' ? 26 : 0), unit }, because: `The drawing and the written size agree. If they ever do not, trust the written size and ask.`, at: [c.i.at] };
}
export function askLevels(s: PlanSheet, items: Item[]): Question | undefined {
  const u = unitsOf(s), l = items.filter(i => i.kind === 'level' && i.n != null && /^(T|B|EL|FF|FFE|FFL|RIM|INV|TOP)/.test(String(i.more?.what))).sort((a, b) => a.n! - b.n!); if (l.length < 2) return undefined; const a = l[0], b = l.find(x => x.n! - a.n! > 30); if (!b) return undefined; const diff = b.n! - a.n!, { unit } = u === 'ft' ? { unit: 'feet' } : { unit: 'm' };
  return { id: `levels-${a.id}-${b.id}`, level: 4, ask: `How far is it from ${a.text} up to ${b.text}, in ${u === 'ft' ? 'feet' : 'meters'}?`, hint: 'Take the lower height from the higher one.', answer: { kind: 'number', of: 'length', value: diff, within: Math.max(3, diff * 0.004), unit }, because: `It is ${sayLength(diff, u === 'ft' ? 'ft' : 'mm')}, ${feel(diff)}.`, at: [a.at, b.at] };
}
export function askSpacing(items: Item[]): Question | undefined { const m = items.find(i => i.kind === 'member' && i.n); if (!m) return undefined; const inch = Math.round(m.n! / 25.4), feet = [inch, inch * 2, inch / 2].map(Math.round); return { id: `spacing-${m.id}`, level: 2, ask: `Read this callout: ${m.text.replace(/\.$/, "")}. What is the ${inch}" measured between?`, hint: 'O.C. is short for on center.', answer: choice('The middle of one to the middle of the next', ['The gap between them', 'The width of each one', 'The length of each one'], `${feet}`), because: 'Middles stay put even when the wood is a little thick or thin, so every gap comes out equal.', at: [m.at] }; }
/** Where the title of the sheet sits. */
export function titleBox(s: PlanSheet): Box { const [w, h] = s.paper, n = s.words.filter(x => x.t.trim() === s.number && x.x > w * 0.5).sort((a, b) => b.h - a.h)[0], c: [number, number] = n ? [n.x + n.w / 2, n.y + n.h / 2] : [w * 0.9, h * 0.9], ws = s.words.filter(x => { const [a, b] = middle([x.x, x.y, x.w, x.h]); return Math.abs(a - c[0]) < w * 0.12 && b > c[1] - h * 0.36; }); if (!ws.length) return [w * 0.8, h * 0.75, w * 0.18, h * 0.22]; const x = Math.min(...ws.map(q => q.x)), y = Math.min(...ws.map(q => q.y)); return [x, y, Math.max(...ws.map(q => q.x + q.w)) - x, Math.max(...ws.map(q => q.y + q.h)) - y]; }
export const strings = dimStrings;
export type { Entry };

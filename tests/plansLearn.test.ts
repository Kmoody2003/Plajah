// Reading a drawing: the dictionary, finding what is on a sheet, saying what it means, reasons and practice.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Discipline, PlanSheet, Stroke, ViewKind, Word } from '../services/plans/types';
import { LEXICON, entry, search, shortForm } from '../services/plans/learn/lexicon';
import { boxIn, dimStrings, find, itemsAt, runsOf, sizeMm, spanOf, unitsOf, type ItemKind } from '../services/plans/learn/find';
import { explain, limits, lookOf, reasonLabel, reasons, tour } from '../services/plans/learn/explain';
import { SAMPLES, check, lessonsFor, type Question } from '../services/plans/learn/practice';
import { feetInches } from '../services/plans/learn/ask';
import { PHILOSOPHIES, philosophiesFor } from '../services/plans/learn/philosophies';
import { PROGRESS_KEY, clearProgress, markDone, readProgress, saveWords } from '../services/plans/learn/progress';

type Put = [text: string, x: number, y: number, turn?: number];
/** A sheet with each word placed on its own, as a file or a scan gives them. */
function made(put: Put[], o: Partial<PlanSheet> & { discipline?: Discipline; views?: ViewKind[] } = {}, strokes?: Stroke[], whole = false): PlanSheet {
  const words: Word[] = []; for (const [t, x, y, turn] of put) { let u = 0; for (const w of whole ? [t] : t.split(' ')) { const n = w.length * 5; words.push(turn === 270 ? { t: w, x, y: y - u - n, w: 8, h: n, turn } : turn === 90 ? { t: w, x, y: y + u, w: 8, h: n, turn } : { t: w, x: x + u, y, w: n, h: 8 }); u += n + 4; } }
  return { id: 's', file: 'f', page: 1, kind: 'drawing', paper: [1224, 792], discipline: 'architecture', views: ['plan'], scales: [], words, strokes, text: put.map(p => p[0]).join('\n'), how: 'file', ...o };
}
const kinds = (s: PlanSheet, k: ItemKind) => find(s).filter(i => i.kind === k);
const QUARTER = { label: `1/4" = 1'-0"`, ratio: 48, at: [100, 700, 60, 8] as [number, number, number, number] };

test('the dictionary is whole: unique ids, every part filled in, all kinds present', () => {
  const ids = new Set(LEXICON.map(e => e.id)); assert.equal(ids.size, LEXICON.length);
  for (const e of LEXICON) { assert.ok(e.what && e.why && e.look, e.id); assert.ok(e.trades === 'any' || e.trades.length, e.id); assert.ok(!/—|undefined/.test(e.what + e.why + e.look + (e.varies ?? '')), e.id); }
  assert.ok(LEXICON.filter(e => e.kind === 'abbreviation').length > 400); assert.equal(LEXICON.filter(e => e.id.startsWith('gdt:') && !/frame|datum|basic|mmc|lmc/.test(e.id)).length, 14);
  for (const id of ['line:hidden', 'line:phantom', 'mark:weld', 'hatch:concrete', 'proj:first', 'tol:fit', 'el:resistor']) assert.ok(entry(id), id);
});

test('the same letters mean different things to different trades', () => {
  const first = (t: string, d: Discipline) => shortForm(t, d)[0].full; assert.equal(first('CB', 'civil'), 'catch basin'); assert.equal(first('CB', 'electrical'), 'circuit breaker'); assert.equal(first('CT', 'architecture'), 'ceramic tile'); assert.equal(first('CT', 'electrical'), 'current transformer');
  assert.equal(first('RCP', 'civil'), 'reinforced concrete pipe'); assert.equal(first('R.C.P.', 'architecture'), 'reflected ceiling plan'); assert.equal(first('PT', 'structure'), 'pressure treated'); assert.equal(first('FD', 'mechanical'), 'fire damper'); assert.equal(first('FD', 'plumbing'), 'floor drain');
  assert.equal(search('aff')[0].full, 'above finished floor'); assert.equal(search('⌖')[0].id, 'gdt:position'); assert.ok(search('counterbore').some(e => e.id === 'call:counterbore'));
});

test('sizes read in feet, inches, fractions and metric', () => {
  const near = (t: string, mm: number) => assert.ok(Math.abs(sizeMm(t)! - mm) < 0.01, `${t} ${sizeMm(t)}`); near(`12'-6"`, 3810); near(`12' - 6 1/2"`, 3822.7); near(`12’-6½”`, 3822.7); near(`3/4"`, 19.05); near(`8'`, 2438.4); near(`1 1/2"`, 38.1); near('3.6 m', 3600); near('450mm', 450); assert.equal(sizeMm('hello'), undefined);
  assert.equal(feetInches(3822.7), `12'-6 1/2"`); assert.equal(feetInches(38.1), `1 1/2"`); assert.equal(feetInches(3048), `10'-0"`); assert.equal(feetInches(12 * 25.4 - 0.1), `1'-0"`);
});

test('words join into lines, whichever way they are turned, and each piece keeps its place', () => {
  const s = made([[`T.O. SLAB EL. 100'-0"`, 100, 100], [`12'-6"`, 40, 300, 270], ['ONE WAY', 500, 100, 90]]), r = runsOf(s); assert.deepEqual(r.map(x => x.t).sort(), [`12'-6"`, 'ONE WAY', `T.O. SLAB EL. 100'-0"`]);
  const level = r.find(x => x.t.startsWith('T.O'))!, at = boxIn(level, 14, 21); assert.ok(at[0] > 160 && at[2] < 40);
  // Some files give a whole line as one word.
  const one = find(made([[`T.O. SLAB EL. 100'-0"`, 100, 100]], {}, undefined, true)).filter(i => i.kind === 'level'); assert.equal(one.length, 1); assert.ok(Math.abs(one[0].n! - 30480) < 0.01);
});

test('ordinary words are left alone', () => {
  const s = made([['AS NOTED TO MATCH IN NO CASE CUT', 100, 100], ['LOCATED ON OR NEAR TOP OF THE WALL', 100, 130], ['123 OAK ST SUITE 4', 900, 600], ['DETROIT, MI 48226', 900, 620], ['BY OTHERS IF SO', 100, 160], ['95% COMPACTION', 100, 190], ['SECTION 1:50 PM', 100, 220]]);
  assert.deepEqual(find(s).filter(i => i.kind === 'abbreviation' || i.kind === 'slope' || i.kind === 'scale').map(i => i.text), []);
  const t = made([['SEE NO. 4 T.O. WALL', 100, 100], ['PANEL N.O. CONTACT', 100, 130], ['TYP. U.N.O.', 100, 160]], { discipline: 'electrical' }), got = find(t).filter(i => i.kind === 'abbreviation').map(i => entry(i.entry!)!.full); assert.ok(got.includes('number')); assert.ok(got.includes('top of')); assert.ok(got.includes('normally open')); assert.ok(got.includes('typical')); assert.ok(got.includes('unless noted otherwise'));
});

test('a list on the sheet beats the dictionary', () => {
  const s = made([['ABBREVIATIONS', 600, 100], ['CB = CHALK BOARD', 600, 120], ['CB', 100, 300], ['LAKE CABIN', 600, 160]]); s.discipline = 'civil'; const i = find(s).find(x => x.text === 'CB' && x.at[0] < 200)!; assert.equal(i.more!.own, 'chalk board'); assert.match(explain(i, s).title, /chalk board/); assert.ok(!find(s).some(x => x.text === 'LAKE'));
});

test('heights, slopes, framing, steel, bars and references', () => {
  const s = made([[`F.F. EL. 100'-0"`, 100, 100], [`SLOPE 1/4" PER FOOT`, 100, 130], ['2X10 JOISTS @ 16" O.C.', 100, 160], ['W12X26', 100, 190], ['#4 BARS @ 12" O.C.', 100, 220], ['SEE DETAIL 3/A-501', 100, 250], ['RAMP 1:12 MAX.', 100, 280], ['R-19 BATT INSUL.', 100, 310], ['HSS6X6X1/4', 100, 340]], { scales: [QUARTER] });
  const f = find(s), one = (k: ItemKind) => f.filter(i => i.kind === k); assert.equal(one('level').length, 1); const sl = one('slope').map(i => i.n!); assert.ok(sl.some(n => Math.abs(n - 1 / 48) < 1e-9) && sl.some(n => Math.abs(n - 1 / 12) < 1e-9)); assert.equal(one('scale').length, 0);
  const lumber = one('member').find(i => i.more!.what === 'lumber')!; assert.ok(Math.abs(lumber.n! - 406.4) < 0.01); assert.match(explain(lumber, s).plain, /1 1\/2" by 9 1\/4"/); assert.match(explain(lumber, s).plain, /16 inches/);
  assert.match(explain(one('member').find(i => i.more!.what === 'rebar')!, s).plain, /1\/2"/); assert.match(explain(one('member').find(i => i.text === 'W12X26')!, s).plain, /26 pounds/); assert.deepEqual([one('reference')[0].more!.drawing, one('reference')[0].more!.sheet], ['3', 'A-501']); assert.equal(one('rvalue')[0].n, 19);
  assert.match(explain(one('slope').find(i => i.n! > 0.08)!, s).plain, /wheelchair/);
});

test('metric plans: bare numbers count as sizes only on a line that fits', () => {
  // 3600 mm at 1:50 is 204.1 points. 2014 has no line of its own.
  const w = 3600 / 50 / 25.4 * 72, s = made([['3600', 100 + w / 2 - 10, 90], ['2014', 700, 500], ['+3.600', 600, 200], ['±0.000', 600, 230]], { scales: [{ label: '1:50', ratio: 50, at: [100, 700, 20, 8] }] }, [[100, 101, 100 + w, 101, 0.3], [600, 400, 900, 400, 1]]);
  assert.equal(unitsOf(s), 'mm'); const d = kinds(s, 'dimension'); assert.deepEqual(d.map(i => i.text), ['3600']); assert.ok(spanOf(d[0], s)!.agrees); assert.match(explain(d[0], s).worked!, /agrees/); const l = kinds(s, 'level'); assert.deepEqual(l.map(i => i.n).sort((a, b) => a! - b!), [0, 3600]);
});

test('a row of sizes is matched to its overall size, and a mistake shows', () => {
  const row = (last: string) => made([[`4'-0"`, 124, 90], [`6'-0"`, 214, 90], [last, 286, 90], [`12'-0"`, 195, 60]], { scales: [QUARTER] }, [[100, 101, 172, 101, 0.3], [172, 101, 280, 101, 0.3], [280, 101, 316, 101, 0.3], [100, 71, 316, 71, 0.3]]);
  const good = row(`2'-0"`), g = dimStrings(good, find(good)); assert.equal(g.length, 1); assert.equal(g[0].parts.length, 3); assert.equal(g[0].off, 0);
  const bad = row(`1'-6"`), b = dimStrings(bad, find(bad)); assert.equal(b.length, 1); assert.ok(Math.abs(b[0].off + 152.4) < 0.01);
});

test('grid bubbles need order and a line; a lone letter is not one', () => {
  const lines: Stroke[] = [[104, 120, 104, 500], [304, 120, 304, 500], [504, 120, 504, 500]], s = made([['1', 101, 100], ['2', 301, 100], ['3', 501, 100], ['7', 800, 300], ['C', 900, 640]], {}, lines); assert.deepEqual(kinds(s, 'grid').map(i => i.text), ['1', '2', '3']); assert.ok(reasons(s).some(r => r.id === 'bays' && r.seen));
});

test('product sheets: frames, fits, threads, holes and tolerances', () => {
  const s = made([['⌖ Ø0.2 Ⓜ A B C', 100, 100], ['⏥ 0.05', 100, 130], ['Ø20 H7/g6', 100, 160], ['4X M6x1.0 - 6H', 100, 190], ['1/4-20 UNC-2B', 100, 220], ['2X Ø6.6 THRU', 100, 250], ['⌴ Ø11 ↧ 6', 100, 280], ['25.0 ±0.1', 100, 310], ['ALL SIZES ARE IN MM', 100, 340], ['Ra 0.8', 100, 370], ['20 +0.05/-0.02', 100, 400]], { discipline: 'product', views: ['part'] }), f = find(s), g = f.filter(i => i.kind === 'gdt');
  assert.deepEqual(g.map(i => i.entry), ['gdt:position', 'gdt:flatness']); assert.equal(g[0].more!.datums, 'A B C'); assert.match(explain(g[0], s).worked!, /0\.1 from/); assert.match(explain(g[0], s).pro, /maximum material/);
  const fit = f.find(i => i.kind === 'fit')!; assert.deepEqual([fit.more!.hole, fit.more!.shaft], ['H7', 'g6']); assert.match(explain(fit, s).worked!, /20 to 20\.021.*19\.98 to 19\.993.*0\.007 to 0\.041/);
  const th = f.filter(i => i.kind === 'thread'); assert.equal(th.length, 2); assert.equal(th.find(i => i.more!.metric)!.more!.times, 4); assert.ok(Math.abs(th.find(i => !i.more!.metric)!.n! - 6.35) < 0.01); assert.match(explain(th.find(i => i.more!.metric)!, s).worked!, /5 mm/);
  const h = f.filter(i => i.kind === 'hole'); assert.equal(h.find(i => i.entry === 'call:counterbore')!.more!.depth, 6); assert.ok(h.find(i => i.more!.through)); const t = f.filter(i => i.kind === 'tolerance'); assert.equal(t.length, 2); assert.match(explain(t[0], s).worked!, /24\.9, largest 25\.1/); assert.equal(f.find(i => i.kind === 'finish')!.n, 0.8);
});

test('fit limits match the ISO 286 tables', () => { assert.deepEqual(limits(20, 'H7'), [20, 20.021]); assert.deepEqual(limits(20, 'g6'), [19.98, 19.993]); assert.deepEqual(limits(50, 'H7'), [50, 50.025]); assert.deepEqual(limits(50, 'f7'), [49.95, 49.975]); assert.deepEqual(limits(10, 'h6'), [9.991, 10]); assert.deepEqual(limits(25, 'p6'), [25.022, 25.035]); assert.equal(limits(200, 'H7'), undefined); });

test('schematics: parts take the value beside them, and names in notes are not counted twice', () => {
  const s = made([['R1', 100, 100], ['4k7', 100, 112], ['C1', 200, 100], ['100nF', 200, 112], ['+3V3', 300, 60], ['GND', 300, 300], ['SDA', 400, 100], ['1. R1 SETS THE SPEED OF THE LINE', 100, 500], ['2. KEEP C1 CLOSE TO THE CHIP', 100, 520]], { discipline: 'electronics', views: ['schematic'] }), f = find(s), r1 = f.find(i => i.kind === 'part' && i.text === 'R1' && !i.more!.mention)!; assert.equal(r1.n, 4700); assert.ok(Math.abs(f.find(i => i.text === 'C1')!.n! - 1e-7) < 1e-12); assert.equal(f.find(i => i.text === '+3V3')!.n, 3.3); assert.equal(f.filter(i => i.kind === 'part' && !i.more!.mention).length, 2); assert.equal(lookOf(s), 'circuit');
});

test('line types are told apart by their dashes', () => {
  const dash = (y: number, p: number[]): Stroke[] => { const out: Stroke[] = []; let x = 100; for (let i = 0; i < 24; i++) { const n = p[i % p.length]; if (i % 2 === 0) out.push([x, y, x + n, y, 0.5]); x += n; } return out; };
  const f = find(made([], {}, [...dash(100, [6, 3]), ...dash(200, [18, 3, 5, 3]), ...dash(300, [18, 3, 4, 3, 4, 3]), [100, 400, 600, 400, 1]])).filter(i => i.kind === 'line').map(i => i.entry).sort(); assert.deepEqual(f, ['line:centre', 'line:hidden', 'line:phantom']);
});

test('every built-in sheet reads fully: a tour, reasons and lessons with sound answers', () => {
  for (const x of SAMPLES) {
    const s = x.make(), items = find(s), steps = tour(s, items), why = reasons(s, items), lessons = lessonsFor(s, items); assert.ok(steps.length >= 6, x.id); assert.equal(steps[0].id, 'title'); assert.equal(steps[steps.length - 1].id, 'notes'); assert.ok(why.some(r => r.seen && r.at.length), x.id); assert.ok(lessons.length >= 4, x.id);
    for (const i of items) { const e = explain(i, s); assert.ok(e.title && e.plain && e.pro, `${x.id} ${i.kind} ${i.text}`); assert.ok(!/undefined|NaN|—/.test(Object.values(e).join(' ')), `${x.id} ${i.text} ${JSON.stringify(e)}`); }
    for (const w of s.words) assert.ok(w.x >= 0 && w.y >= 0 && w.x + w.w <= 1224 - 18 && w.y + w.h <= 792, `${x.id} ${w.t} runs off`);
    const ids = new Set<string>(); for (const l of lessons) for (const q of l.questions) { assert.ok(!ids.has(q.id), q.id); ids.add(q.id); assert.ok(q.because && q.hint && !/undefined|NaN/.test(q.ask + q.hint + q.because), q.ask); assert.ok(check(q, right(q)).right, `${x.id} ${q.ask}`); if (q.answer.kind !== 'choice' || q.answer.right !== 9) assert.ok(!check(q, wrong(q)).right, q.ask); }
  }
});
const right = (q: Question): string | number | [number, number] => { const a = q.answer; return a.kind === 'choice' ? a.right : a.kind === 'words' ? a.any[0] : a.kind === 'point' ? [a.boxes[0][0] + 1, a.boxes[0][1] + 1] : a.of === 'length' ? `${a.value} mm` : String(a.value); };
const wrong = (q: Question): string | number | [number, number] => { const a = q.answer; return a.kind === 'choice' ? a.right + 1 : a.kind === 'words' ? 'zebra' : a.kind === 'point' ? [5, 5] : a.of === 'length' ? `${a.value * 1.5 + 900} mm` : String(a.value + 1000); };

test('answers can be typed the way people write them', () => {
  const q: Question = { id: 'q', level: 4, ask: '', hint: 'h', because: 'b', at: [], answer: { kind: 'number', of: 'length', value: 3810, within: 1.6, unit: 'feet' } }; for (const t of [`12'-6"`, `12' 6"`, '12.5', '12.5 ft', '12.5 feet', '3.81 m', '3810 mm', '12 ft 6 in', '150 in']) assert.ok(check(q, t).right, t); for (const t of ['12', '', 'twelve', `12'-8"`]) assert.ok(!check(q, t).right, t); assert.match(check(q, '12.2').say, /^Close/);
});

test('planted mistakes are found, and the good cabin has none', () => {
  const s = SAMPLES.find(x => x.id === 'sample-cabin-mistakes')!.make(), d = dimStrings(s, find(s)); assert.ok(d.some(r => Math.abs(r.off + 152.4) < 0.01)); const g = SAMPLES[0].make(); assert.ok(dimStrings(g, find(g)).every(r => r.off === 0)); const bad = find(s).find(i => i.text === `3'-6"`)!; assert.match(explain(bad, s).worked!, /does not match/);
});

test('reasons never claim more than the sheet shows', () => {
  const s = made([['BEDROOM', 100, 100], ['BATH', 500, 100], ['EXIT', 300, 400], ['F.F. EL 102.50', 600, 300]], { scales: [QUARTER] }), r = reasons(s); assert.equal(r.find(x => x.id === 'exit')!.seen, false); assert.equal(reasonLabel(r.find(x => x.id === 'exit')!), 'Usual reason, not confirmed on this sheet'); assert.ok(!r.some(x => x.id === 'zero')); assert.ok(r.every(x => !/designer (wanted|thought|meant)/i.test(x.says + x.why)));
  // Joists 16 inches apart at a quarter inch to the foot are 24 points apart.
  const j: Stroke[] = Array.from({ length: 12 }, (_, i) => [100 + i * 24, 100, 100 + i * 24, 280, 0.5]), f = made([['2X10 JOISTS @ 16" O.C.', 160, 180]], { views: ['framing plan'], scales: [QUARTER] }, j); assert.ok(reasons(f).some(x => x.id === 'span' && x.seen && /short way/.test(x.title)));
  const wet = made([['FF 100.00', 300, 300], ['FG 100.40', 200, 300], ['FG 99.50', 420, 300]], { discipline: 'civil', views: ['grading plan'] }); assert.match(reasons(wet).find(x => x.id === 'floor')!.title, /as high as/);
});

test('design ideas are complete and the word that brought one up is shown', () => {
  assert.ok(PHILOSOPHIES.length >= 26); assert.equal(new Set(PHILOSOPHIES.map(p => p.id)).size, PHILOSOPHIES.length); for (const p of PHILOSOPHIES) { assert.ok(p.from && p.rules.length > 2 && p.see.length > 1 && p.gives && p.examples.length, p.id); assert.ok(!/—/.test(JSON.stringify(p)), p.id); }
  assert.equal(philosophiesFor(made([['TATAMI ROOM', 1, 1]]))[0].idea.id, 'japanese'); assert.equal(philosophiesFor(SAMPLES[3].make())[0].idea.field, 'electronics');
});

test('progress is kept, and survives a store that is broken or full', () => {
  const m = new Map<string, string>(), s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; markDone('a', 'q1', 5, s); markDone('a', 'q1', 9, s); saveWords('pro', s); assert.deepEqual(readProgress(s), { done: { a: { q1: 5 } }, words: 'pro' }); m.set(PROGRESS_KEY, '{broken'); assert.deepEqual(readProgress(s), { done: {} }); clearProgress(s); assert.equal(m.size, 0); assert.doesNotThrow(() => markDone('a', 'b', 1, { ...s, setItem: () => { throw new Error('full'); } }));
});

test('a very large sheet reads quickly', () => {
  const strokes: Stroke[] = Array.from({ length: 120_000 }, (_, i) => [(i * 37) % 1200, (i * 53) % 780, (i * 37) % 1200 + 5 + i % 40, (i * 53) % 780, 0.3]), put: Put[] = Array.from({ length: 5000 }, (_, i) => [['TYP.', `${1 + i % 20}'-6"`, 'CONC WALL', 'EL. 100.50'][i % 4], (i * 91) % 1100, (i * 47) % 760]); const s = made(put, { scales: [QUARTER] }, strokes), t = performance.now(), f = find(s); tour(s, f); reasons(s, f); lessonsFor(s, f); const ms = performance.now() - t; assert.ok(ms < 15_000, `${ms} ms`); console.log(`large sheet: ${f.length} items in ${Math.round(ms)} ms`);
});

test('a tap finds what is under it', () => { const s = SAMPLES[0].make(), f = find(s), d = f.find(i => i.text === 'D1')!; assert.equal(itemsAt(f, d.at[0] + 2, d.at[1] + 2)[0].text, 'D1'); assert.equal(itemsAt(f, 2, 2).length, 0); });

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIELDS } from '../data/museion/fields';
import { TEMPLATES, templatesOf } from '../data/museion/templates';
import { readCard, setInput } from '../services/compute/controls';
import { calibrate, crossDate, dayNumber, fromDay, inOrder, loadCurves, middle, rangeText, ranges } from '../services/compute/dating';
import { Session } from '../services/compute/run';
import { Mat } from '../services/compute/values';

await loadCurves(() => import('../services/compute/curves'));
// TEMPLATES_PART=2/4 checks the second quarter of the inputs, so parts can run side by side.
const [part, parts] = (process.env.TEMPLATES_PART ?? '1/1').split('/').map(Number);
const value = (s: Session, n: string) => { const v = s.vars.get(n.replace(/\(1\)$/, '')); return v instanceof Mat ? v.d[0] : NaN; };
const fails: string[] = [];
test('every template runs, and matches its known answer', () => {
  for (const t of TEMPLATES) { const s = new Session(), t0 = performance.now(), out = s.run(t.code), bad = out.find(o => o.kind === 'error') as any; if (bad) { fails.push(`${t.title}: line ${bad.line}: ${bad.text}`); continue; }
    const ms = performance.now() - t0; if (ms > 2500) fails.push(`${t.title}: took ${Math.round(ms)} ms`);
    if (!t.known.length) fails.push(`${t.title}: no known answer`); for (const [n, v, tol] of t.known) { const g = value(s, n); if (!(Math.abs(g - v) <= Math.max(Math.abs(v) * Math.max(tol, 0.1) / 100, 1e-9))) fails.push(`${t.title}: ${n} is ${g}, expected ${v}`); } }
  assert.equal(fails.length, 0, `\n${fails.join('\n')}`);
});
test('every template has a form, and still runs at both ends of every input', () => {
  const bad: string[] = [];
  for (const t of TEMPLATES.filter((_, i) => i % parts === part - 1)) { const c = readCard(t.code); if (!c || !c.title || (!c.inputs.length && !/Change the counts/.test(t.code)) || !Object.keys(c.answers).length && !/fprintf/.test(t.code)) { bad.push(`${t.title}: no form`); continue; }
    for (const i of c.inputs) for (const v of i.kind === 'number' ? [i.min, i.max] : i.kind === 'choice' ? i.options : []) { const code = setInput(t.code, i, String(v)); if (i.kind === 'number' && !(i.value >= i.min && i.value <= i.max)) bad.push(`${t.title}: ${i.name} starts outside its range`); if (code === t.code && String(v) !== String(i.value)) bad.push(`${t.title}: ${i.name}=${v} not set`); const t0 = performance.now(), e = new Session().run(code).find(o => o.kind === 'error') as any; if (e) bad.push(`${t.title}: ${i.name}=${v}: ${e.text}`); else if (performance.now() - t0 > 6000) bad.push(`${t.title}: ${i.name}=${v}: slow ${Math.round(performance.now() - t0)} ms`); } }
  assert.equal(bad.length, 0, `\n${bad.join('\n')}`);
});
test('all sixteen fields have common and advanced templates', () => {
  assert.equal(new Set(TEMPLATES.map(t => t.id)).size, TEMPLATES.length); const ids = new Set(FIELDS.map(f => f.id as string)); for (const t of TEMPLATES) for (const f of t.fields) assert.ok(ids.has(f), `${t.title}: ${f}`);
  for (const f of FIELDS) { const l = templatesOf(f.id); assert.ok(l.length >= 8, `${f.id}: ${l.length}`); assert.ok(l.some(t => t.level === 'common') && l.some(t => t.level === 'advanced'), f.id); }
});
test('calibration gives the same years as a separate calculation on the raw curve files', () => {
  // Worked out apart from this code, year by year, from intcal20.14c, shcal20.14c and marine20.14c.
  const want: [number, number, string, [number, number][]][] = [[4200, 30, 'northern', [[4843, 4793], [4762, 4688], [4686, 4621]]], [3000, 30, 'northern', [[3329, 3294], [3253, 3102], [3100, 3074]]], [2450, 30, 'northern', [[2702, 2631], [2617, 2579], [2574, 2559], [2542, 2361]]], [1000, 25, 'southern', [[924, 877], [872, 798]]], [12500, 50, 'northern', [[15033, 14778], [14738, 14342]]], [8000, 40, 'marine', [[8432, 8143]]], [40000, 500, 'northern', [[44172, 42633]]]];
  for (const [a, e, c, r] of want) assert.deepEqual(ranges(calibrate(a, e, c), 95.4).map(x => [x[0], x[1]]), r, `${a}`);
  assert.match(rangeText(calibrate(3000, 30), 95.4), /^1380 to 1345 BCE/); assert.throws(() => calibrate(60000, 100), /older than the curve/); assert.throws(() => calibrate(-300, 30), /younger/);
});
test('knowing the order narrows dates and keeps them in order', () => {
  const alone = calibrate(3000, 40), s = inOrder([3000, 3000], [40, 40]), wide = (x: any) => ranges(x, 95.4).reduce((n, r) => n + r[0] - r[1], 0);
  assert.ok(middle(s[0]) > middle(alone) && middle(s[1]) < middle(alone)); assert.ok(wide(s[0]) < wide(alone)); assert.throws(() => inOrder([1000, 9000], [20, 20]), /order/);
});
test('calendars agree on known days, and go both ways', () => {
  assert.equal(dayNumber(2000, 1, 1), 2451545); assert.equal(dayNumber(1582, 10, 15), dayNumber(1582, 10, 4, 'julian') + 1); assert.deepEqual(fromDay(dayNumber(622, 7, 16, 'julian'), 'islamic'), [1, 1, 1]); assert.equal(dayNumber(-3113, 8, 11), 584283);
  for (let j = 600000; j < 2700000; j += 7919) for (const c of ['gregorian', 'julian', 'islamic']) if (c !== 'islamic' || j > 1950000) assert.equal(dayNumber(...fromDay(j, c), c), j, `${c} ${j}`);
});
test('a ring pattern is found where it was cut from', () => { let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, m = Array.from({ length: 200 }, () => 0.5 + r()); const f = crossDate(m.slice(63, 123), m); assert.equal(f.start, 64); assert.ok(f.r > 0.95); });
test('an input can’t be used to slip in code', () => {
  const t = "m = 1; %? M | kg | 0 to 9\nw = 'a'; %? W | text\nl = [1 2]; %? L | m | list", c = readCard(t)!;
  assert.equal(setInput(t, c.inputs[0], '2; x = 3'), t); assert.equal(setInput(t, c.inputs[2], '1; disp(2)'), t); assert.match(setInput(t, c.inputs[1], "it's %"), /w = 'it''s +'; %\?/);
});

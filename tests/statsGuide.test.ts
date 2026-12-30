// The guided side: reading tables, picking the test, and saying it right.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, f, guess, pText, readTable, report, toNumber, type Ask } from '../services/stats/guide';
import { SAMPLES } from '../services/stats/samples';
const { d } = JSON.parse(fs.readFileSync(new URL('./fixtures/stats-r.json', import.meta.url), 'utf8')), sample = (id: string) => SAMPLES.find(s => s.id === id)!, run = (id: string, more = {}, o = {}) => { const s = sample(id), t = readTable(s.text); return report(s.ask, t, { ...guess(t).roles[s.ask], ...more }, o); };
test('tables from spreadsheets, CSV, semicolons and decimal commas', () => {
  assert.deepEqual(readTable('a\tb\n1\t2\n').rows, [['1', '2']]); assert.deepEqual(readTable('"x, y",z\n"1,204.5",3').head, ['x, y', 'z']); assert.equal(toNumber('1,204.5'), 1204.5); assert.equal(toNumber('−3'), -3); assert.ok(Number.isNaN(toNumber('12 mg')));
  assert.deepEqual(readTable('dose;y\n0,5;1,25\n1,5;2,5\n').rows, [['0.5', '1.25'], ['1.5', '2.5']]); assert.deepEqual(readTable('1,2\n3,4').head, ['Column 1', 'Column 2']); assert.deepEqual(readTable('a b\n1 2\n3 4').rows[1], ['3', '4']); assert.deepEqual(readTable('a,a\n1,2').head, ['a', 'a (2)']); assert.throws(() => readTable('a,b'), /two rows/);
});
test('every sample is the public data it says it is, and lands on the right question', () => {
  const col = (id: string, i: number) => readTable(sample(id).text).rows.map(r => Number(r[i])); assert.deepEqual(col('plants', 1), d.pg.v); assert.deepEqual([col('cars', 0), col('cars', 1)], [d.mt.wt, d.mt.mpg]); assert.deepEqual([col('enzyme', 0).slice(0, 12), col('enzyme', 1).slice(0, 12)], [d.pu.x, d.pu.y]); assert.deepEqual(col('elisa', 1), d.dn.y); col('elisa', 0).forEach((v, i) => assert.ok(Math.abs(v - d.dn.x[i]) < 1e-3));
  for (const s of SAMPLES.filter(x => x.ask !== 'together')) assert.equal(guess(readTable(s.text)).ask, s.ask, s.id); for (const s of SAMPLES) assert.ok(run(s.id).answer.length > 20);
});
test('groups: the default test, choices and words', () => {
  const r = run('plants'); assert.equal(r.title, 'Welch’s ANOVA'); assert.match(r.answer, /differ by more than chance alone usually gives \(p = 0\.02\)/); assert.match(r.methods, /Games-Howell/); assert.match(r.methods, /Control: n = 10; /); assert.equal(r.tables[2].rows.length, 3); assert.equal(run('plants', {}, { equal: true }).title, 'One-way ANOVA'); assert.equal(run('plants', {}, { way: 'ranks' }).title, 'Kruskal-Wallis test');
  const w = readTable('before,after\n10,12\n11,14\n9,10\n12,15\n10,13\n11,12\n8,11'), p = report('groups', w, { wide: [0, 1], paired: true }, { way: 'means' }); assert.equal(p.title, 'Paired t test'); assert.match(p.answer, /after was higher than before by 2\.29/); assert.equal((p.fig as any).lines.length, 7);
  const same = report('groups', readTable('g,v\na,5\na,6\na,7\nb,5\nb,6.5\nb,6.4'), { group: 0, value: 1 }); assert.match(same.answer, /no clear difference/); assert.match(same.more[0], /does not prove they are the same/); assert.throws(() => report('groups', w, {}), /Choose the column with your measurements/);
  const skew = report('groups', readTable('g,v\n' + ['a 1', 'a 1.2', 'a 1.1', 'a 1.3', 'a 90', 'b 2', 'b 2.2', 'b 2.1', 'b 2.4', 'b 2.3', 'b 200'].map(x => x.replace(' ', ',')).join('\n')), { group: 0, value: 1 }); assert.equal(skew.title, 'Mann-Whitney test'); assert.match(skew.why, /by rank because/);
});
test('curves: finds the S-curve, reports ranges, and compares sets', () => {
  const e = run('elisa'); assert.match(e.title, /^Dose and response/); assert.match(run('enzyme').title, /Enzyme/); const m = run('elisa', {}, { model: 'dose4' }); assert.match(m.answer, /^EC50 is 4\.5\d*, with a 95% range of/); const z = run('enzyme', {}, { model: 'mm' }); assert.match(z.answer, /treated: Km 0\.0641/); assert.match(z.answer, /One shared curve does not fit all of them/); const h = run('elisa', {}, { model: 'dose4', fix: { Bottom: 0 } }); assert.match(h.methods, /Bottom fixed at 0/);
});
test('survival: the leukaemia data give the published answer', () => { const r = run('aml'); assert.match(r.answer, /p = 0\.07/); assert.match(r.answer, /31 weeks \(kept going\) and 23 weeks \(stopped\)/); assert.match(r.tables[0].note!, /3\.4/); const c = run('aml', { factors: [2] }); assert.equal(c.tables[1].rows[0][1], '2.5'); });
test('counts: Fisher’s tea', () => { const r = run('tea'); assert.equal(r.title, 'Fisher’s exact test'); assert.match(r.answer, /p = 0\.49/); });
test('words for numbers', () => { assert.equal(f(1234567), '1.23 × 10⁶'); assert.equal(f(0.000012), '1.2 × 10⁻⁵'); assert.equal(f(-0.5), '−0.5'); assert.equal(pText(0.0004), 'p < 0.001'); assert.equal(pText(0.0496), 'p = 0.050'); assert.equal(describe(readTable('a,b\n1,\n2,x'))[1].blanks, 1); });
test('text from a table cannot break out of the R code', () => { const t = readTable('g,v\n"a""); system(""x""); c(""",1\n"a""); system(""x""); c(""",2\nb,3\nb,4'), r = report('groups', t, { group: 0, value: 1 }); assert.ok(!/[^\\]"\); system/.test(r.r)); void ('' as Ask); });

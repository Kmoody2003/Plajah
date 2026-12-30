// Every method is held against R 4.6 on public data. The numbers in fixtures/stats-r.json came from R, not from this code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { evenSpread, pTukey, qTukey, shapiro } from '../services/stats/core';
import { MODEL, fitAll } from './statsHelp';
import { fitCurve, rankCurves, sameCurve, worthIt } from '../services/stats/fit';
import { MODELS } from '../services/stats/models';
import { anova, counts, rankTest, related, repeated, repeatedRanks, tTest, twoWay, type Row } from '../services/stats/groups';
import { cox, curves, logRank, type Life } from '../services/stats/survival';
const { o, d } = JSON.parse(fs.readFileSync(new URL('./fixtures/stats-r.json', import.meta.url), 'utf8'));
const near = (a: number, b: number, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol * Math.max(1e-3, Math.abs(b)), `${what} got ${a}, R says ${b}`);
const same = (a: number[], b: number[], tol = 1e-6, what = '') => { assert.equal(a.length, b.length, what); a.forEach((v, i) => near(v, b[i], tol, `${what}[${i}]`)); };
const pg: Row[] = d.pg.v.map((value: number, i: number) => ({ value, group: d.pg.g[i] })), two: Row[] = [...d.x.map((value: number, i: number) => ({ value, group: 'a', subject: String(i) })), ...d.y.map((value: number, i: number) => ({ value, group: 'b', subject: String(i) }))];
const rowsOf = (...g: number[][]): Row[] => g.flatMap((v, k) => v.map((value, i) => ({ value, group: 'abcd'[k], subject: String(i) })));

test('one-way ANOVA, Welch, Tukey and Kruskal-Wallis agree with R', () => {
  const a = anova(pg, true); same([a.main[0].value, a.main[0].p], [o.anova['F value'] ?? o.anova[0]?.['F value'], o.anova['Pr(>F)'] ?? o.anova[0]?.['Pr(>F)']], 1e-6, 'anova');
  for (const [i, r] of o.tukey.entries()) same([a.pairs[i].diff, a.pairs[i].low!, a.pairs[i].high!, a.pairs[i].p], r, 2e-4, `tukey ${i}`);
  const w = anova(pg); same([w.main[0].value, w.main[0].p], [o.welchF[0], o.welchF[3]], 1e-6, 'welch'); const k = rankTest(pg); same([k.main[0].value, k.main[0].p], o.kw, 1e-6, 'kw');
});
test('two groups agree with R', () => {
  for (const [r, ref] of [[tTest(two), o.welch], [tTest(two, true), o.student], [repeated(two), o.paired]] as const) { near(r.main[0].value, ref[0]); near(r.main[0].p, ref[2]); same([r.pairs[0].low!, r.pairs[0].high!], ref.slice(3), 1e-5); }
  for (const [r, ref] of [[rankTest(two), o.mw], [rankTest(rowsOf([0.5, 1.5, 2.5, 2.7], [1.1, 2.2, 3.3, 4.4, 9])), o.mwx], [repeatedRanks(two), o.wsr], [repeatedRanks(rowsOf([1, 4, 2, 1, 3, 1], [5, 3, 8, 9, 12, 1.5])), o.wsrx]] as const) same([r.main[0].value, r.main[0].p], ref as number[]);
});
test('checks and distributions agree with R', () => {
  const m = new Map<string, number>(); for (const g of ['ctrl', 'trt1', 'trt2']) { const v = pg.filter(r => r.group === g).map(r => r.value); m.set(g, v.reduce((a, b) => a + b) / v.length); } const s = (v: number[]) => { const r = shapiro(v)!; return [r.w, r.p]; };
  same(s(pg.map(r => r.value - m.get(r.group)!)), o.sw, 2e-4); same(s([1, 2, 4, 8, 9]), o.sw5, 2e-4); same(s([1, 2, 4]), o.sw3, 2e-4); same(s([1, 2, 4, 8, 9, 12, 30, 31, 90]), o.sw9, 5e-4);
  const e = evenSpread(['ctrl', 'trt1', 'trt2'].map(g => pg.filter(r => r.group === g).map(r => r.value)))!; same([e.f, e.p], o.bf);
  same([pTukey(3.5, 3, 20), pTukey(3.5, 3, 2), pTukey(5, 6, 5), pTukey(1, 4, 100), pTukey(12, 10, 8)], o.ptukey, 1e-3); near(qTukey(0.05, 4, 12), o.qtukey, 1e-5);
});
test('two-way ANOVA agrees with R, with even and uneven groups', () => {
  const t: Row[] = d.tg.v.map((value: number, i: number) => ({ value, group: d.tg.s[i], group2: d.tg.d[i] })); twoWay(t, ['supp', 'dose']).main.forEach((m, i) => same([m.value, m.p], o.two[i], 1e-6)); twoWay(t.filter((_, i) => ![0, 1, 2, 30, 44].includes(i)), ['supp', 'dose']).main.forEach((m, i) => same([m.value, m.p], o.two2[i], 1e-6));
});
test('repeated measures and Friedman agree with R', () => {
  const M = [[30, 28, 16, 34], [14, 18, 10, 22], [24, 20, 18, 30], [38, 34, 20, 44], [26, 28, 14, 30]], r = rowsOf(...[0, 1, 2, 3].map(j => M.map(x => x[j]))); const a = repeated(r); near(a.main[0].value, o.rm[0]); near(a.main[0].p, o.rm[2], 1e-5); const f = repeatedRanks(r); same([f.main[0].value, f.main[0].p], o.fr);
});
test('correlation and counts agree with R', () => {
  const c = related(d.mt.mpg, d.mt.wt); same([c.r, c.low, c.high, c.p], o.cor, 1e-6); const list = (T: number[][]) => T.flatMap((r, i) => r.flatMap((n, j) => Array.from({ length: n }, () => ({ a: `r${i}`, b: `c${j}` })))); near(counts(list([[3, 1], [1, 3]])).p, o.fisher); const h = counts(list(d.hair)); same([h.x, h.p], o.chi);
});
const against = (f: ReturnType<typeof fitCurve>, ref: { p: number[]; se: number[]; sse: number; ci: number[][] | null; aicc: number }, order = ref.p.map((_, i) => i), aicc = true) => { near(f.sse, ref.sse, 1e-6, 'sse'); if (aicc) near(f.aicc, ref.aicc, 1e-5, 'aicc'); order.forEach((k, i) => { near(f.parts[k].value, ref.p[i], 2e-5, f.parts[k].name); near(f.parts[k].se!, ref.se[i], 1e-3, `${f.parts[k].name} se`); if (Array.isArray(ref.ci)) same([f.parts[k].low!, f.parts[k].high!], ref.ci[i], 3e-3, `${f.parts[k].name} range`); }); };
test('curve fits agree with R, ranges included', () => {
  against(fitCurve(MODEL.mm, d.pu.x, d.pu.y), o.mm); against(fitCurve(MODEL.mm, d.pu.x, d.pu.y, { weigh: 'y2' }), o.mmw, undefined, false); against(fitCurve(MODEL.dose4, d.dn.x, d.dn.y), o.dose); against(fitCurve(MODEL.decay2, d.ind.x, d.ind.y), o.theo); against(fitCurve(MODEL.gauss, d.gx, d.gy), o.gauss);
});
test('the NIST Misra1a answers come back to six figures', () => { const f = fitCurve({ ...MODEL.rise, parts: [{ name: 'b1', says: '' }, { name: 'b2', says: '', pos: true }], f: (x, p) => p[0] * (1 - Math.exp(-p[1] * x)), guess: () => [500, 0.0001] }, d.mis.x, d.mis.y); near(f.parts[0].value, 238.94212918, 1e-6); near(f.parts[1].value, 5.5015643181e-4, 1e-6); near(f.sse, 0.12455138894, 1e-8); });
test('every curve finds its own numbers again', () => fitAll(MODELS));
test('the curve ranking and the extra-part test behave', () => {
  const x = Array.from({ length: 14 }, (_, i) => i), y = x.map((v, i) => 10 * Math.exp(-0.4 * v) + [0.1, -0.1, 0.05][i % 3]); assert.match(rankCurves([MODEL.line, MODEL.quadratic, MODEL.decay0], x, y)[0].model.id, /decay0/); const w = worthIt(fitCurve(MODEL.line, x, y), fitCurve(MODEL.quadratic, x, y))!; assert.ok(w.p < 0.01);
  assert.ok(sameCurve(MODEL.decay0, [{ x, y }, { x, y: y.map((v, i) => v + (i % 2 ? 0.02 : -0.02)) }]).p > 0.5); assert.ok(sameCurve(MODEL.decay0, [{ x, y }, { x, y: y.map(v => v * 2) }]).p < 1e-6);
});
test('survival agrees with R', () => {
  const L: Life[] = d.lung.time.map((time: number, i: number) => ({ time, event: d.lung.event[i], group: String(d.lung.sex[i]), x: [d.lung.sex[i], d.lung.age[i], d.lung.ecog[i]] })), c = curves(L).sort((a, b) => a.name.localeCompare(b.name));
  c.forEach((k, i) => { same([k.n, k.events, k.median!, k.low!, k.high!], o.km[i]); const s = k.steps.filter(q => q.t <= 300).at(-1)!; same([s.s, s.low, s.high], o.km300[i]); }); const r = logRank(L); same([r.x, r.p], o.lr.slice(0, 2)); r.seen.sort((a, b) => a.name.localeCompare(b.name)).forEach((s, i) => near(s.expected, o.lr[2 + i])); const r3 = logRank(L.filter(q => q.x![2] < 3).map(q => ({ ...q, group: String(q.x![2]) }))); same([r3.x, r3.p], o.lr3);
  const m = cox(L, ['sex', 'age', 'ecog']); m.parts.forEach((p, i) => same([p.b, p.se], o.cox[i].slice(0, 2), 1e-6, p.name)); near(m.lr.x, o.coxg[1]); near(m.concordance, o.coxg[2], 1e-6);
});
test('mistakes get a plain sentence, not a wrong answer', () => {
  assert.throws(() => anova([{ group: 'a', value: 1 }, { group: 'b', value: 2 }, { group: 'c', value: 3 }]), /only one value/); assert.throws(() => fitCurve(MODEL.dose4, [1, 2, 3], [1, 2, 3]), /at least 4 different X/); assert.throws(() => logRank([{ time: 1, event: false, group: 'a' }, { time: 2, event: false, group: 'b' }]), /Nothing happened/);
  assert.throws(() => cox([1, 2, 3, 4, 5, 6].map(t => ({ time: t, event: t < 4, group: '', x: [t < 4 ? 1 : 0] })), ['g']), /splits the events perfectly/); const f = fitCurve(MODEL.dose4, [0.01, 0.1, 1, 10, 100, 1000], [1, 1.1, 0.9, 1, 1.2, 3]); assert.ok(f.parts.some(p => p.low === null || p.high === null), 'an open-ended range is shown as open');
});

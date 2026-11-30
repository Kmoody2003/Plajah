import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  costReport, lineFringe, lineSubtotal, sampleProduction, sampleSpend, spendImpact, topSheet, CONTINGENCY,
  filmSpendEntry, spendFromJournals, commitmentsToSpend, FILM_GL_CHART,
  type BudgetLine, type FringeSet, type Production, type FilmCommitment,
} from '../services/film';
import { DEFAULT_CHART, isBalanced, reversalOf } from '../services/acctPosting';
import type { AcctJournal } from '../types';

const sets: FringeSet[] = [{ id: 'f', name: 'f', parts: [{ name: 'FICA', pct: 7.65 }, { name: 'FUTA', pct: 0.6, capCents: 7_000_00 }] }];
const line = (o: Partial<BudgetLine>): BudgetLine => ({ id: 'l', acct: '2700', desc: '', qty: 1, unit: 'flat', rateCents: 0, x: 1, phase: 'SHOOT', ...o });

describe('budget math', () => {
  it('line subtotal = qty × rate × x, globals drive qty', () => {
    assert.equal(lineSubtotal(line({ qty: 5, rateCents: 2_000_00, x: 3 })), 30_000_00);
    assert.equal(lineSubtotal(line({ qty: 1, qtyGlobal: 'shootDays', rateCents: 100_00 }), { shootDays: 24 }), 2_400_00);
  });
  it('fringes respect per-line wage-base caps', () => {
    const l = line({ rateCents: 10_000_00, fringeSetId: 'f' });
    // FICA on 10,000 = 765; FUTA capped at 7,000 → 42
    assert.equal(lineFringe(l, sets), 765_00 + 42_00);
    assert.equal(lineFringe(line({ rateCents: 10_000_00 }), sets), 0);
  });
  it('top sheet: contingency on BTL, grand = direct + contingency + bond, distribution outside', () => {
    const p = sampleProduction();
    const t = topSheet(p.budget, p.chart);
    assert.equal(t.direct, t.atl + t.btl);
    assert.equal(t.contingency, Math.round(t.btl * 0.10));
    assert.equal(t.grand, t.direct + t.contingency + t.bond);
    assert.ok(t.distribution > 0);
    const phaseSum = Object.values(t.byPhase).reduce((a, b) => a + b, 0);
    assert.equal(phaseSum, t.direct + t.distribution);
    assert.ok(t.grand > 1_000_000_00 && t.grand < 1_600_000_00, `sample grand ${t.grand}`);
  });
  it('changing a global re-prices the budget', () => {
    const p = sampleProduction();
    const before = topSheet(p.budget, p.chart).direct;
    p.budget.globals.shootDays = 25;
    const after = topSheet(p.budget, p.chart).direct;
    assert.equal(after - before, 1_200_00 + 75_00 + 1_400_00 + 1_650_00);
  });
});

describe('cost report', () => {
  const p: Production = sampleProduction();
  const { spend, transfers, etc } = sampleSpend();
  const rep = costReport({ production: p, spend, transfers, etc, period: { from: '2026-09-14', to: '2026-09-20' } });
  const row = (a: string) => rep.rows.find(r => r.acct === a)!;

  it('committed = open PO remainder; invoices relieve it', () => {
    assert.equal(row('2700').committed, 47_500_00 - 19_000_00);
    assert.equal(row('2700').actualToDate, 19_000_00 + 21_800_00);
    assert.equal(row('2700').costToDate, row('2700').actualToDate + row('2700').committed);
  });
  it('over-PO invoice warns and leaves nothing committed', () => {
    assert.equal(row('2300').committed, 0);
    assert.ok(rep.warnings.some(w => w.includes('PO-103')));
  });
  it('transfers move budget out of contingency', () => {
    assert.equal(row('2300').transfers, 2_400_00);
    assert.equal(row(CONTINGENCY).transfers, -2_400_00);
    assert.equal(row('2300').revised, row('2300').budget + 2_400_00);
  });
  it('auto ETC = what is left; manual ETC overrides; EFC and variance follow', () => {
    const r = row('2800');
    assert.equal(r.etcAuto, true);
    assert.equal(r.efc, Math.max(r.revised, r.costToDate));
    const loc = row('2900');
    assert.equal(loc.etcAuto, false);
    assert.equal(loc.etc, 12_000_00);
    assert.equal(loc.efc, loc.costToDate + 12_000_00);
    assert.equal(loc.variance, loc.revised - loc.efc);
  });
  it('period column only counts the reporting week', () => {
    assert.equal(row('2940').actualPeriod, 19_800_00);
    assert.equal(row('1100').actualPeriod, 0);
  });
  it('rollups: negative cost budget = top sheet grand total; transfers net to zero', () => {
    const t = topSheet(p.budget, p.chart);
    assert.equal(rep.negativeCost.budget, t.grand);
    assert.equal(rep.negativeCost.transfers, 0);
    assert.equal(rep.distribution.budget, t.distribution);
    assert.equal(rep.negativeCost.costToDate, rep.rows.filter(r => r.series !== 5000).reduce((s, r) => s + r.costToDate, 0));
  });
  it('as-of date excludes later spend', () => {
    const early = costReport({ production: p, spend, asOf: '2026-08-31' });
    assert.equal(early.rows.find(r => r.acct === '2700')!.actualToDate, 0);
    assert.equal(early.rows.find(r => r.acct === '2700')!.committed, 47_500_00);
  });
  it('spend impact shows an approver the account after the spend', () => {
    const r = row('2400');
    const big = spendImpact(rep, '2400', r.revised + 100_00);
    assert.equal(big.overBudget, true);
    assert.equal(big.variance, -100_00);
    assert.equal(spendImpact(rep, '2400', 100_00).overBudget, false);
  });
});

describe('ledger bridge (F2)', () => {
  const sys = { orgId: 'org1', productionId: 'fp_1', costing: 'CAPITALIZE' as const };
  const mk = (id: string, filmAcct: string, amountCents: number, extra: Partial<Parameters<typeof filmSpendEntry>[0]> = {}) =>
    filmSpendEntry({ ...sys, id, date: '2026-09-18', filmAcct, phase: 'SHOOT', amountCents, creditAccountId: 'a_org1_1000', ...extra });
  const asJournal = (d: ReturnType<typeof mk>, id: string): AcctJournal => ({ ...d, id, orgId: 'org1', status: 'POSTED', createdBy: 'u', createdAt: 1 });

  it('spend entry is balanced, tagged and idempotent', () => {
    const d = mk('s1', '2700', 1_234_56, { poId: 'PO-101', vendor: 'Camera house' });
    assert.equal(isBalanced(d.lines), true);
    assert.equal(d.key, 'film:fp_1:s1');
    assert.equal(d.lines[0].accountId, 'a_org1_1400');
    assert.equal(d.lines[0].debit, 1234.56);
    assert.deepEqual([d.lines[0].projectId, d.lines[0].filmAcct, d.lines[0].filmPhase, d.lines[0].filmPoId], ['fp_1', '2700', 'SHOOT', 'PO-101']);
    assert.equal(d.lines[1].filmAcct, undefined, 'the cash side carries no film account');
    assert.equal(mk('s2', '2700', 100, { costing: 'EXPENSE' }).lines[0].accountId, 'a_org1_6200');
    assert.throws(() => mk('s3', '27', 100));
    assert.throws(() => mk('s4', '2700', 0));
  });
  it('journals → cost-report actuals; reversals and other productions net out', () => {
    const j1 = asJournal(mk('s1', '2700', 50_000_00, { poId: 'PO-101' }), 'j1');
    const j2 = asJournal(mk('s2', '2940', 9_000_00), 'j2');
    const rev = asJournal(reversalOf(j2, '2026-09-19') as any, 'j3');
    const other = asJournal(filmSpendEntry({ ...sys, productionId: 'fp_other', id: 'x', date: '2026-09-18', filmAcct: '2700', phase: 'SHOOT', amountCents: 7_00, creditAccountId: 'c' }), 'j4');
    const spend = spendFromJournals([j1, j2, rev, other], 'fp_1');
    assert.equal(spend.filter(s => s.acct === '2940').reduce((a, s) => a + s.amountCents, 0), 0);
    assert.equal(spend.filter(s => s.acct === '2700').length, 1);
    const pos: FilmCommitment[] = [{ id: 'c1', orgId: 'org1', productionId: 'fp_1', number: 'PO-101', acct: '2700', phase: 'SHOOT', vendor: 'Camera house', amountCents: 60_000_00, date: '2026-09-01', status: 'OPEN', createdBy: 'u', createdAt: 1 }];
    const rep = costReport({ production: sampleProduction(), spend: [...spend, ...commitmentsToSpend(pos)] });
    const cam = rep.rows.find(r => r.acct === '2700')!;
    assert.equal(cam.actualToDate, 50_000_00);
    assert.equal(cam.committed, 10_000_00);
    assert.equal(rep.rows.find(r => r.acct === '2940')!.actualToDate, 0);
    pos[0].status = 'CLOSED';
    assert.equal(costReport({ production: sampleProduction(), spend: [...spend, ...commitmentsToSpend(pos)] }).rows.find(r => r.acct === '2700')!.committed, 0);
  });
  it('film GL codes never collide with the default org chart', () => {
    const base = new Set(DEFAULT_CHART.map(a => a.code));
    for (const a of FILM_GL_CHART) assert.equal(base.has(a.code), false, a.code);
  });
});

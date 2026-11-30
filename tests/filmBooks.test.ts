import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  costReport, lineFringe, lineSubtotal, sampleProduction, sampleSpend, spendImpact, topSheet, CONTINGENCY,
  type BudgetLine, type FringeSet, type Production,
} from '../services/film';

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

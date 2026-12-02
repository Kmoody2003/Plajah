import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  costReport, lineFringe, lineSubtotal, sampleProduction, sampleSpend, spendImpact, topSheet, CONTINGENCY,
  filmSpendEntry, spendFromBooks, commitmentsToSpend, newFilmLedger, payFromOptions, sealFilmEntry, filmReversal, booksOf,
  type BudgetLine, type FringeSet, type Production, type FilmCommitment, type FilmLedgerMeta,
} from '../services/film';
import { TEMPLATE_LABELS, booksFromTemplate, findAccount, postNew, verifyChain, type JournalEntry } from '../services/books';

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

describe('production ledger (Tela Books format, no org)', () => {
  const post = (meta: FilmLedgerMeta, entries: JournalEntry[], draft: JournalEntry, t = 1_700_000_000_000) => {
    const r = sealFilmEntry(meta, draft, 'u1', t);
    if (!r.ok) throw new Error(r.error);
    return { meta: { ...meta, head: r.value.head }, entries: [...entries, r.value.entry] };
  };
  const spend = (meta: FilmLedgerMeta, id: string, filmAcct: string, amountCents: number, extra: Partial<Parameters<typeof filmSpendEntry>[1]> = {}) =>
    filmSpendEntry(meta, { id, costing: 'CAPITALIZE', date: '2026-09-18', filmAcct, phase: 'SHOOT', amountCents, creditAccountId: 'a1000', ...extra }, 'u1');

  it('film template: own chart, film-cost accounts, pay-from choices', () => {
    const m = newFilmLedger('Northbound');
    const nums = m.accounts.map(a => a.number);
    for (const n of ['1000', '1400', '1410', '2000', '3000', '6200']) assert.ok(nums.includes(n), n);
    assert.equal(TEMPLATE_LABELS.film, 'Film production');
    const pay = payFromOptions(m);
    assert.ok(pay.some(p => p.id === 'a1000') && pay.some(p => p.bill) && pay.some(p => p.id === 'a1410'));
    assert.equal(pay.some(p => p.id === 'a1400'), false, 'film costs is never a pay-from account');
  });
  it('spend entry: balanced, tagged on the cost side only, stable id', () => {
    const m = newFilmLedger('x');
    const d = spend(m, 's1', '2700', 1_234_56, { poId: 'PO-101', vendor: 'Camera house' });
    assert.equal(d.id, 'je_s1');
    assert.equal(d.lines[0].account, 'a1400');
    assert.equal(d.lines[0].debit, 1_234_56);
    assert.deepEqual(d.lines[0].film, { acct: '2700', phase: 'SHOOT', po: 'PO-101' });
    assert.equal(d.lines[1].film, undefined);
    assert.equal(spend(m, 's2', '2700', 100, { costing: 'EXPENSE' }).lines[0].account, 'a6200');
    assert.throws(() => spend(m, 's3', '27', 100));
    assert.throws(() => spend(m, 's4', '2700', 0));
    assert.throws(() => spend(m, 's5', '2700', 100, { creditAccountId: 'nope' }));
  });
  it('sealing chains entries; reversals net out; the chain verifies and catches edits', () => {
    let lb = { meta: newFilmLedger('Northbound'), entries: [] as JournalEntry[] };
    lb = post(lb.meta, lb.entries, spend(lb.meta, 's1', '2700', 50_000_00, { poId: 'PO-101' }));
    lb = post(lb.meta, lb.entries, spend(lb.meta, 's2', '2940', 9_000_00), 1_700_000_001_000);
    lb = post(lb.meta, lb.entries, filmReversal(lb.entries[1], '2026-09-19', 'u1'), 1_700_000_002_000);
    assert.deepEqual(lb.entries.map(e => e.seq), [1, 2, 3]);
    assert.equal(lb.meta.head.hash, lb.entries[2].hash);
    const books = booksOf('Northbound', lb.meta, lb.entries);
    assert.equal(verifyChain(books).ok, true);
    const tampered = { ...books, entries: books.entries.map((e, i) => (i === 0 ? { ...e, lines: e.lines.map(l => (l.film ? { ...l, film: { ...l.film, acct: '2800' } } : l)) } : e)) };
    assert.equal(verifyChain(tampered).ok, false, 'changing a film tag breaks the seal');
    const actual = spendFromBooks(lb.entries);
    assert.equal(actual.filter(x => x.acct === '2940').reduce((a, x) => a + x.amountCents, 0), 0);
    const pos: FilmCommitment[] = [{ id: 'c1', number: 'PO-101', acct: '2700', phase: 'SHOOT', vendor: 'Camera house', amountCents: 60_000_00, date: '2026-09-01', status: 'OPEN', createdBy: 'u', createdAt: 1 }];
    const rep = costReport({ production: sampleProduction(), spend: [...actual, ...commitmentsToSpend(pos)] });
    assert.equal(rep.rows.find(r => r.acct === '2700')!.actualToDate, 50_000_00);
    assert.equal(rep.rows.find(r => r.acct === '2700')!.committed, 10_000_00);
    pos[0].status = 'CLOSED';
    assert.equal(costReport({ production: sampleProduction(), spend: [...actual, ...commitmentsToSpend(pos)] }).rows.find(r => r.acct === '2700')!.committed, 0);
  });
  it('closed periods refuse posting; untagged older seals still verify', () => {
    const m = { ...newFilmLedger('x'), closes: [{ id: 'c', through: '2026-09-30', at: 1 }] };
    const r = sealFilmEntry(m, spend(m, 's1', '2700', 100), 'u1');
    assert.equal(r.ok, false);
    assert.match(r.error!, /closed through 2026-09-30/);
    // A workbook ledger entry with no film tag hashes exactly as before film tags existed.
    let b = booksFromTemplate('business', 'Shop');
    const res = postNew(b, { date: '2026-01-02', memo: 'Sale', lines: [{ id: 'l1', account: 'a1000', debit: 500, credit: 0 }, { id: 'l2', account: findAccount(b, '4000')!.id, debit: 0, credit: 500 }] }, 'u', 1);
    assert.equal(res.ok, true); b = res.value!;
    assert.equal(verifyChain(b).ok, true);
  });
});

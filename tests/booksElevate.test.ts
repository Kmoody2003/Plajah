import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { booksFromElevate, statementOfActivities, trialBalance, balanceSheet, type ElevateAccount, type ElevateJournal } from '../services/books';
import { createWorkbook, setCellInputs, Money } from '../services/tela/sheet';
import { engineFor, registerOrgBooksSource, refreshLinkedBooks, releaseEngine } from '../components/tela/grid/runtime';

// Shaped like Elevate's acctAccounts / acctJournals (dollars to the cent; restriction by giving fund).
const A = (id: string, code: string, name: string, type: ElevateAccount['type'], extra: Partial<ElevateAccount> = {}): ElevateAccount => ({ id, code, name, type, active: true, ...extra });
const accounts: ElevateAccount[] = [
  A('cash', '1000', 'Operating Checking', 'ASSET', { systemKey: 'CASH_OPERATING', subtype: 'cash' }),
  A('stripe', '1050', 'Stripe Clearing', 'ASSET', { systemKey: 'STRIPE_CLEARING', subtype: 'clearing' }),
  A('na_w', '3000', 'Net Assets — Without Donor Restrictions', 'NET_ASSET', { subtype: 'unrestricted' }),
  A('na_r', '3100', 'Net Assets — With Donor Restrictions', 'NET_ASSET', { subtype: 'restricted' }),
  A('contrib', '4000', 'Contributions', 'REVENUE', { systemKey: 'CONTRIBUTIONS', subtype: 'giving' }),
  A('fees', '5900', 'Online Giving Fees', 'EXPENSE', { systemKey: 'ONLINE_GIVING_FEES' }),
  A('missions', '5500', 'Missions Giving', 'EXPENSE'),
];
const funds = [{ id: 'general', name: 'General' }, { id: 'missions', name: 'Missions', restricted: true }];
const J = (id: string, date: string, memo: string, lines: ElevateJournal['lines'], extra: Partial<ElevateJournal> = {}): ElevateJournal => ({ id, date, memo, lines, status: 'POSTED', createdAt: Date.parse(date), createdBy: 'webhook', ...extra });
const journals: ElevateJournal[] = [
  J('j1', '2026-01-01', 'Opening balance', [{ accountId: 'cash', debit: 10000, credit: 0 }, { accountId: 'na_w', debit: 0, credit: 10000 }], { source: { kind: 'OPENING' } }),
  J('j2', '2026-02-02', 'Online gift', [{ accountId: 'stripe', debit: 250.75, credit: 0 }, { accountId: 'contrib', debit: 0, credit: 250.75, fundId: 'general' }], { source: { kind: 'CONTRIBUTION', id: 'g1' } }),
  J('j3', '2026-02-02', 'Stripe fee', [{ accountId: 'fees', debit: 7.57, credit: 0 }, { accountId: 'stripe', debit: 0, credit: 7.57 }], { source: { kind: 'FEE', id: 'g1' } }),
  J('j4', '2026-02-05', 'Missions gift', [{ accountId: 'stripe', debit: 500, credit: 0 }, { accountId: 'contrib', debit: 0, credit: 500, fundId: 'missions' }], { source: { kind: 'CONTRIBUTION', id: 'g2' } }),
  J('j5', '2026-02-09', 'Stripe payout', [{ accountId: 'cash', debit: 743.18, credit: 0 }, { accountId: 'stripe', debit: 0, credit: 743.18 }], { source: { kind: 'PAYOUT', id: 'po1' } }),
  J('j6', '2026-03-01', 'Missions trip', [{ accountId: 'missions', debit: 300, credit: 0, fundId: 'missions' }, { accountId: 'cash', debit: 0, credit: 300 }], { source: { kind: 'EXPENSE' } }),
  // A gift posted then reversed (refund): both journals stay, and net to zero.
  J('j7', '2026-03-03', 'Gift', [{ accountId: 'stripe', debit: 40, credit: 0 }, { accountId: 'contrib', debit: 0, credit: 40, fundId: 'general' }], { status: 'REVERSED', reversedBy: 'j8' } as Partial<ElevateJournal>),
  J('j8', '2026-03-04', 'Reversal: Gift', [{ accountId: 'contrib', debit: 40, credit: 0, fundId: 'general' }, { accountId: 'stripe', debit: 0, credit: 40 }], { reversalOf: 'j7', source: { kind: 'REVERSAL' } }),
];
const org = { id: 'org1', name: 'Grace Fellowship', kind: 'church' as const, funds, fiscalYearStartMonth: 1 };

describe('Elevate Books through Tela statements', () => {
  const b = booksFromElevate({ accounts, journals, loadedAt: 1 }, org);

  it('maps dollars to exact cents and balances', () => {
    const tb = trialBalance(b);
    assert.ok(tb.balanced);
    assert.equal(tb.rows.find(r => r.account.number === '1050'), undefined, 'Stripe clearing empties after the payout (zero rows are left out)');
    const cash = tb.rows.find(r => r.account.number === '1000')!;
    assert.equal(cash.debit, 1_000_000 + 74_318 - 30_000);
  });

  it('splits giving by the gift fund and releases restricted spending, like Elevate', () => {
    const s = statementOfActivities(b, { from: '2026-01-01', to: '2026-12-31' });
    const contrib = s.revenue.find(r => r.account?.number === '4000')!;
    assert.equal(contrib.without, 25_075);
    assert.equal(contrib.with, 50_000);
    assert.equal(s.released, 30_000);
    assert.equal(s.totals.ending.with, 20_000);
    assert.ok(balanceSheet(b, '2026-12-31').balanced);
  });

  it('is read-only books with a fingerprint of what they were computed from', () => {
    assert.equal(b.source?.kind, 'elevate');
    assert.equal(b.source?.journals, 8);
    assert.match(b.source!.fingerprint, /^[0-9a-f]{64}$/);
    const changed = booksFromElevate({ accounts, journals: journals.map(j => (j.id === 'j3' ? { ...j, lines: j.lines.map(l => ({ ...l, debit: l.debit ? 7.58 : 0, credit: l.credit ? 7.58 : 0 })) } : j)), loadedAt: 1 }, org);
    assert.notEqual(changed.source!.fingerprint, b.source!.fingerprint);
  });
});

describe('a Grid linked to an organization', () => {
  it('loads the org books through the registered source and recalculates', async () => {
    let calls = 0;
    registerOrgBooksSource({
      listOrgs: async () => [{ id: 'org1', name: 'Grace Fellowship' }],
      load: async id => { calls++; assert.equal(id, 'org1'); return booksFromElevate({ accounts, journals, loadedAt: Date.now() }, org); },
    });
    let wb = createWorkbook();
    wb = setCellInputs(wb, wb.sheets[0].id, [['A1', '=ACCT.BALANCE("1000")'], ['A2', '=BOOKS.VERIFY()']]).workbook;
    wb = { ...wb, booksLink: { kind: 'elevate', orgId: 'org1', orgName: 'Grace Fellowship' } };
    const dev = { id: 'linked_grid', rows: 10, cols: 5, cells: {}, workbook: wb };
    const e = engineFor(dev);
    await refreshLinkedBooks('org1');
    const cash = e.getValue(0, 0, 0);
    assert.ok(cash instanceof Money, String(cash));
    assert.equal((cash as Money).minor, 1_000_000 + 74_318 - 30_000);
    assert.match(String(e.getValue(0, 1, 0)), /^Live from Grace Fellowship's Elevate Books: 8 journals/);
    assert.ok(calls >= 1);
    assert.equal(JSON.stringify(wb).includes('Opening balance'), false, 'no ledger data stored in the workbook');
    releaseEngine('linked_grid');
    registerOrgBooksSource(null);
  });

  it('shows a clear error when the viewer has no access', async () => {
    registerOrgBooksSource({ listOrgs: async () => [], load: async () => { throw new Error('You don’t have access to Grace Fellowship’s books.'); } });
    let wb = createWorkbook();
    wb = setCellInputs(wb, wb.sheets[0].id, [['A1', '=TRIAL.BALANCE()']]).workbook;
    wb = { ...wb, booksLink: { kind: 'elevate', orgId: 'org2' } };
    const e = engineFor({ id: 'denied_grid', rows: 5, cols: 5, cells: {}, workbook: wb });
    await refreshLinkedBooks('org2');
    assert.equal(String(e.getValue(0, 0, 0)), '#N/A');
    releaseEngine('denied_grid');
    registerOrgBooksSource(null);
  });
});

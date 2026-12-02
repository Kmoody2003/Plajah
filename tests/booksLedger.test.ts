import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  amortization, balanceSheet, booksFromTemplate, cashFlow, closePeriod, depreciation, findAccount, incomeStatement, newBooksId, postEntry,
  postNew, reopenLastPeriod, reverseEntry, saveDraft, sha256Hex, statementOfActivities, trialBalance, verifyChain, type Books, type JournalLine,
} from '../services/books';
import { SheetEngine, createWorkbook, setCellInputs, Money, type Scalar } from '../services/tela/sheet';

const must = <T>(r: { ok: boolean; value?: T; error?: string }): T => { if (!r.ok) throw new Error(r.error); return r.value as T; };
const L = (b: Books, acct: string, debit: number, credit: number, extra: Partial<JournalLine> = {}): JournalLine => ({ id: newBooksId('jl'), account: findAccount(b, acct)!.id, debit, credit, ...extra });

/** A small church's year: opening balance, giving every month, payroll, utilities, a building-fund project. */
function churchYear(): Books {
  let b = booksFromTemplate('church', 'Grace Fellowship', 'USD');
  let t = 1_700_000_000_000;
  const post = (date: string, memo: string, lines: JournalLine[]) => { b = must(postNew(b, { date, memo, lines }, 'treasurer', t += 1000)); };
  post('2026-01-01', 'Opening balance', [L(b, '1000', 2_500_000, 0), L(b, '3000', 0, 2_500_000)]);
  for (let m = 1; m <= 12; m++) {
    const d = `2026-${String(m).padStart(2, '0')}`;
    post(`${d}-07`, 'Sunday tithes and offerings', [L(b, '1000', 1_800_000, 0), L(b, '4000', 0, 1_800_000)]);
    post(`${d}-14`, 'Building fund gifts', [L(b, '1010', 300_000, 0), L(b, '4200', 0, 300_000)]);
    post(`${d}-15`, 'Pastor salary and housing', [L(b, '5000', 450_000, 0), L(b, '5005', 250_000, 0), L(b, '1000', 0, 700_000)]);
    post(`${d}-20`, 'Utilities', [L(b, '5300', 120_000, 0), L(b, '1000', 0, 120_000)]);
  }
  // Roof repair paid from the building fund: spending restricted money releases it.
  post('2026-09-30', 'Roof repair (building fund)', [L(b, '5350', 1_000_000, 0, { restricted: true }), L(b, '1010', 0, 1_000_000)]);
  // Sound board bought with general funds.
  post('2026-06-01', 'Sound board', [L(b, '1500', 400_000, 0), L(b, '1000', 0, 400_000)]);
  return b;
}

describe('sha256', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.equal(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'), '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
    assert.equal(sha256Hex('é✓'), sha256Hex('é✓'));
  });
});

describe('Books: a church year', () => {
  const b = churchYear();

  it('the trial balance balances', () => {
    const tb = trialBalance(b, '2026-12-31');
    assert.ok(tb.balanced);
    assert.equal(tb.debit, tb.credit);
  });

  it('the statement of activities splits giving by donor restriction and releases what was spent', () => {
    const s = statementOfActivities(b, { from: '2026-01-01', to: '2026-12-31' });
    const tithes = s.revenue.find(r => r.account?.number === '4000')!;
    const building = s.revenue.find(r => r.account?.number === '4200')!;
    assert.equal(tithes.without, 21_600_000); assert.equal(tithes.with, 0);
    assert.equal(building.with, 3_600_000); assert.equal(building.without, 0);
    assert.equal(s.released, 1_000_000);
    // Expenses: salaries 5.4M + housing 3M + utilities 1.44M + roof 1M = 10.84M
    assert.equal(s.totals.expenses.without, 10_840_000);
    assert.equal(s.totals.change.without, 21_600_000 + 1_000_000 - 10_840_000);
    assert.equal(s.totals.change.with, 3_600_000 - 1_000_000);
    assert.equal(s.totals.beginning.without, 0, 'opening balance posted on day one counts in the year');
    assert.equal(s.totals.other.without, 2_500_000, 'the opening balance posted in the year shows as its own line');
    assert.equal(s.totals.ending.without + s.totals.ending.with, 2_500_000 + 21_600_000 + 3_600_000 - 10_840_000);
    const bs = balanceSheet(b, '2026-12-31');
    assert.equal(s.totals.ending.without + s.totals.ending.with, bs.totalEquity, 'ties to the balance sheet');
  });

  it('the balance sheet balances, with net assets by class', () => {
    const bs = balanceSheet(b, '2026-12-31');
    assert.ok(bs.balanced, JSON.stringify({ a: bs.totalAssets, l: bs.totalLiabilities, e: bs.totalEquity }));
    const withR = bs.equity.find(r => r.label.includes('with donor'))!;
    assert.equal(withR.amount, 2_600_000);
  });

  it('cash flow ties to the cash accounts', () => {
    const cf = cashFlow(b, { from: '2026-01-01', to: '2026-12-31' });
    assert.equal(cf.totals.investing, -400_000);
    const cash = trialBalance(b, '2026-12-31').rows.filter(r => r.account.subtype === 'cash').reduce((s, r) => s + r.debit - r.credit, 0);
    assert.equal(cf.ending, cash);
  });

  it('the audit chain verifies, and any tampering shows', () => {
    const r = verifyChain(b);
    assert.ok(r.ok); assert.equal(r.posted, 51); // opening + 48 monthly + roof + sound board
    const target = b.entries.find(e => e.memo === 'Utilities')!;
    const tampered: Books = { ...b, entries: b.entries.map(e => (e.id === target.id ? { ...e, lines: e.lines.map(l => (l.debit ? { ...l, debit: 12_000 } : { ...l, credit: 12_000 })) } : e)) };
    const t = verifyChain(tampered);
    assert.ok(!t.ok); assert.deepEqual(t.altered, [target.id]);
    const removed: Books = { ...b, entries: b.entries.filter(e => e.seq !== 10) };
    assert.ok(verifyChain(removed).broken.length > 0);
  });
});

describe('Books: rules', () => {
  it('refuses unbalanced entries and edits to posted ones', () => {
    let b = booksFromTemplate('business', 'Shop');
    const id = newBooksId('je');
    b = must(saveDraft(b, { id, date: '2026-03-01', memo: 'Bad', status: 'draft', lines: [L(b, '1000', 100, 0), L(b, '4000', 0, 90)] }));
    const r = postEntry(b, id);
    assert.ok(!r.ok && /must be equal/.test(r.error));
    b = must(postNew(b, { date: '2026-03-02', memo: 'Sale', lines: [L(b, '1000', 5_000, 0), L(b, '4000', 0, 5_000)] }));
    const posted = b.entries.find(e => e.memo === 'Sale')!;
    assert.ok(!saveDraft(b, { ...posted, memo: 'changed' }).ok);
  });

  it('corrects posted entries by reversal', () => {
    let b = booksFromTemplate('business', 'Shop');
    b = must(postNew(b, { date: '2026-03-02', memo: 'Sale', lines: [L(b, '1000', 5_000, 0), L(b, '4000', 0, 5_000)] }));
    const id = b.entries[0].id;
    b = must(reverseEntry(b, id, '2026-03-03'));
    assert.equal(incomeStatement(b).net, 0);
    assert.ok(!reverseEntry(b, id, '2026-03-04').ok, 'only once');
    assert.ok(verifyChain(b).ok);
  });

  it('closed periods take no new entries until reopened', () => {
    let b = booksFromTemplate('nonprofit', 'Food bank');
    b = must(closePeriod(b, '2026-06-30', 'board'));
    const late = postNew(b, { date: '2026-06-15', memo: 'Late gift', lines: [L(b, '1000', 1_000, 0), L(b, '4000', 0, 1_000)] });
    assert.ok(!late.ok && /closed through 2026-06-30/.test(late.error));
    b = must(reopenLastPeriod(b));
    assert.ok(postNew(b, { date: '2026-06-15', memo: 'Late gift', lines: [L(b, '1000', 1_000, 0), L(b, '4000', 0, 1_000)] }).ok);
  });
});

describe('schedules', () => {
  it('MACRS 5-year follows IRS Pub 946 Table A-1', () => {
    const rows = depreciation(1_000_000, 0, 5, 'MACRS');
    assert.ok(Array.isArray(rows));
    assert.deepEqual(rows.map(r => r.expense), [200_000, 320_000, 192_000, 115_200, 115_200, 57_600]);
  });
  it('straight-line and double-declining land exactly on salvage', () => {
    for (const m of ['SL', 'DDB', 'SYD'] as const) {
      const rows = depreciation(1_000_000, 100_000, 5, m);
      assert.ok(Array.isArray(rows));
      assert.equal(rows[rows.length - 1].bookValue, 100_000, m);
    }
  });
  it('a $200,000 30-year mortgage at 6% pays $1,199.10 a month and ends at zero', () => {
    const rows = amortization(20_000_000, 0.06, 360);
    assert.ok(Array.isArray(rows));
    assert.equal(rows[0].payment, 119_910);
    assert.equal(rows[0].interest, 100_000);
    assert.equal(rows[rows.length - 1].balance, 0);
  });
});

describe('statements in cells', () => {
  it('spill from the workbook Books and refresh when the ledger changes', () => {
    const books = churchYear();
    let wb = createWorkbook();
    wb = setCellInputs(wb, wb.sheets[0].id, [['A1', '=TRIAL.BALANCE("2026-12-31")'], ['H1', '=ACCT.BALANCE("4200")'], ['H2', '=BOOKS.VERIFY()'], ['H3', '=ACCT.BALANCE(1000)']]).workbook;
    wb = { ...wb, books };
    const e = new SheetEngine(wb);
    assert.equal(e.getValue(0, 0, 1), 'Account');
    assert.equal((e.getValue(0, 0, 7) as Money).text(), '$36,000.00');
    assert.match(String(e.getValue(0, 1, 7)), /^Verified: 51 posted entries/);
    const before = (e.getValue(0, 2, 7) as Money).minor;
    const more = must(postNew(books, { date: '2026-12-28', memo: 'Christmas offering', lines: [L(books, '1000', 500_000, 0), L(books, '4000', 0, 500_000)] }));
    e.update({ ...wb, books: more });
    assert.equal((e.getValue(0, 2, 7) as Money).minor, before + 500_000);
    const v: Scalar = e.getValue(0, 0, 0);
    assert.equal(v, 'Number');
  });
  it('schedules spill as money when given money', () => {
    let wb = createWorkbook();
    wb = setCellInputs(wb, wb.sheets[0].id, [['A1', '=DEPR.SCHEDULE(MONEY(10000,"USD"),0,5,"MACRS")']]).workbook;
    const e = new SheetEngine(wb);
    assert.equal((e.getValue(0, 1, 1) as Money).text(), '$2,000.00');
    assert.equal((e.getValue(0, 6, 3) as Money).text(), '$0.00');
  });
});

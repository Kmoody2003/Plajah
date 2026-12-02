// books functions — statements and schedules as spill formulas over the workbook's Books ledger
// (services/books). Amounts come back as Money in the books' currency.
//
//   =TRIAL.BALANCE([as_of])                 =BALANCE.SHEET([as_of])
//   =INCOME.STATEMENT([from], [to])         =STATEMENT.ACTIVITIES([from], [to])   (nonprofits, churches)
//   =CASH.FLOW([from], [to])                =GL(account, [from], [to])
//   =ACCT.BALANCE(account, [as_of])         =BOOKS.VERIFY()
//   =DEPR.SCHEDULE(cost, salvage, life, [method])   =AMORT.SCHEDULE(principal, rate, periods, [per_year])
//   =LEASE.SCHEDULE(payment, periods, rate, [per_year])
//
// Dates are sheet dates or "yyyy-mm-dd" text. Accounts are numbers ("4000") or names.

import {
  amortization, balanceSheet, balances, cashFlow, depreciation, findAccount, generalLedger, incomeStatement, operatingLease,
  statementOfActivities, trialBalance, verifyChain, type Books, type DeprMethod,
} from '../../../books';
import { serialToYMD } from '../dates';
import { Money, minorDigits } from '../rich';
import { CellError, ERR, Matrix, type Scalar, type Value, isErr } from '../values';
import type { Frame } from '../coerce';
import { toNum } from '../coerce';
import { def } from './registry';
import { N, NO, S, SC, omitted } from './helpers';

const NO_BOOKS = new CellError('#N/A', 'No Books yet: set them up or link your organization from the Books button. Linked books load with your own access.');

function booksOf(f: Frame): Books | CellError { return f.e.books() ?? NO_BOOKS; }

/** Sheet date (serial) or ISO text → yyyy-mm-dd; omitted → undefined. */
function isoArg(v: Value | undefined, f: Frame): string | undefined | CellError {
  if (omitted(v)) return undefined;
  const s = SC(v as Value, f);
  if (s instanceof CellError) return s;
  if (s === null || s === '') return undefined;
  if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.trim())) return s.trim();
  const n = toNum(s); if (isErr(n)) return n;
  const { y, m, d } = serialToYMD(Math.floor(n));
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const todayIso = (f: Frame) => { const { y, m, d } = serialToYMD(Math.floor(f.e.now())); return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; };

const money = (b: Books) => (minor: number): Scalar => new Money(minor, b.entity.currency);
const grid = (rows: Scalar[][]) => {
  const w = Math.max(...rows.map(r => r.length));
  return new Matrix(rows.map(r => (r.length < w ? [...r, ...new Array(w - r.length).fill('')] : r)));
};

def('TRIAL.BALANCE', 'financial', 0, 1, '[as_of]', 'Trial balance of the workbook’s Books: every account with a balance, debits and credits.', (a, f) => {
  const b = booksOf(f); if (b instanceof CellError) return b;
  const asOf = isoArg(a[0], f); if (asOf instanceof CellError) return asOf;
  const tb = trialBalance(b, asOf); const $ = money(b);
  return grid([
    ['Number', 'Account', 'Debit', 'Credit'],
    ...tb.rows.map(r => [r.account.number, r.account.name, r.debit ? $(r.debit) : '', r.credit ? $(r.credit) : ''] as Scalar[]),
    ['', tb.balanced ? 'Total' : 'Total — OUT OF BALANCE', $(tb.debit), $(tb.credit)],
  ]);
}, { usesBooks: true });

def('INCOME.STATEMENT', 'financial', 0, 2, '[from], [to]', 'Income statement (profit and loss) from the workbook’s Books.', (a, f) => {
  const b = booksOf(f); if (b instanceof CellError) return b;
  const from = isoArg(a[0], f), to = isoArg(a[1], f); if (from instanceof CellError) return from; if (to instanceof CellError) return to;
  const s = incomeStatement(b, { from, to }); const $ = money(b);
  return grid([
    ['Income', ''], ...s.income.map(r => [`  ${r.account!.number} ${r.label}`, $(r.amount)]),
    ['Total income', $(s.totalIncome)],
    ['Expenses', ''], ...s.expenses.map(r => [`  ${r.account!.number} ${r.label}`, $(r.amount)]),
    ['Total expenses', $(s.totalExpenses)],
    [b.entity.kind === 'nonprofit' || b.entity.kind === 'church' ? 'Change in net assets' : 'Net income', $(s.net)],
  ]);
}, { usesBooks: true });

def('BALANCE.SHEET', 'financial', 0, 1, '[as_of]', 'Balance sheet (statement of financial position) from the workbook’s Books.', (a, f) => {
  const b = booksOf(f); if (b instanceof CellError) return b;
  const asOf = isoArg(a[0], f); if (asOf instanceof CellError) return asOf;
  const s = balanceSheet(b, asOf ?? todayIso(f)); const $ = money(b);
  const np = b.entity.kind === 'nonprofit' || b.entity.kind === 'church';
  return grid([
    ['Assets', ''], ...s.assets.map(r => [`  ${r.account!.number} ${r.label}`, $(r.amount)]),
    ['Total assets', $(s.totalAssets)],
    ['Liabilities', ''], ...s.liabilities.map(r => [`  ${r.account!.number} ${r.label}`, $(r.amount)]),
    ['Total liabilities', $(s.totalLiabilities)],
    [np ? 'Net assets' : 'Equity', ''], ...s.equity.map(r => [`  ${r.account ? `${r.account.number} ` : ''}${r.label}`, $(r.amount)]),
    [np ? 'Total net assets' : 'Total equity', $(s.totalEquity)],
    [np ? 'Total liabilities and net assets' : 'Total liabilities and equity', $(s.totalLiabilities + s.totalEquity)],
    ...(s.balanced ? [] : [['OUT OF BALANCE: check the entries', '']]),
  ]);
}, { usesBooks: true });

def('STATEMENT.ACTIVITIES', 'financial', 0, 2, '[from], [to]', 'Statement of activities for a nonprofit or church: revenue, expenses and net assets with and without donor restrictions.', (a, f) => {
  const b = booksOf(f); if (b instanceof CellError) return b;
  const from = isoArg(a[0], f), to = isoArg(a[1], f); if (from instanceof CellError) return from; if (to instanceof CellError) return to;
  const s = statementOfActivities(b, { from, to }); const $ = money(b);
  const row = (label: string, w: number, wd: number): Scalar[] => [label, $(w), $(wd), $(w + wd)];
  return grid([
    ['', 'Without donor restrictions', 'With donor restrictions', 'Total'],
    ['Revenue and support', '', '', ''],
    ...s.revenue.map(r => row(`  ${r.account!.number} ${r.label}`, r.without, r.with)),
    row('  Net assets released from restrictions', s.released, -s.released),
    row('Total revenue, support and releases', s.totals.revenue.without + s.released, s.totals.revenue.with - s.released),
    ['Expenses', '', '', ''],
    ...s.expenses.map(r => row(`  ${r.account!.number} ${r.label}`, r.without, r.with)),
    row('Total expenses', s.totals.expenses.without, 0),
    row('Change in net assets', s.totals.change.without, s.totals.change.with),
    ...(s.totals.other.without || s.totals.other.with ? [row('Opening balances and other changes', s.totals.other.without, s.totals.other.with)] : []),
    row('Net assets, beginning', s.totals.beginning.without, s.totals.beginning.with),
    row('Net assets, end', s.totals.ending.without, s.totals.ending.with),
  ]);
}, { usesBooks: true });

def('CASH.FLOW', 'financial', 0, 2, '[from], [to]', 'Statement of cash flows (direct method) from the workbook’s Books.', (a, f) => {
  const b = booksOf(f); if (b instanceof CellError) return b;
  const from = isoArg(a[0], f), to = isoArg(a[1], f); if (from instanceof CellError) return from; if (to instanceof CellError) return to;
  const s = cashFlow(b, { from, to }); const $ = money(b);
  const sec = (title: string, k: 'operating' | 'investing' | 'financing') => [[title, ''], ...s.sections[k].map(r => [`  ${r.label}`, $(r.amount)]), [`Net cash from ${k} activities`, $(s.totals[k])]];
  return grid([
    ...sec('Operating activities', 'operating') as Scalar[][],
    ...sec('Investing activities', 'investing') as Scalar[][],
    ...sec('Financing activities', 'financing') as Scalar[][],
    ['Net change in cash', $(s.net)], ['Cash, beginning', $(s.beginning)], ['Cash, end', $(s.ending)],
  ]);
}, { usesBooks: true });

def('GL', 'financial', 1, 3, 'account, [from], [to]', 'General ledger detail for one account: every posted line with a running balance.', (a, f) => {
  const b = booksOf(f); if (b instanceof CellError) return b;
  const ref = S(a[0], f); if (isErr(ref)) return ref;
  const acct = findAccount(b, ref); if (!acct) return new CellError('#N/A', `No account “${ref}”.`);
  const from = isoArg(a[1], f), to = isoArg(a[2], f); if (from instanceof CellError) return from; if (to instanceof CellError) return to;
  const g = generalLedger(b, acct.id, { from, to }); const $ = money(b);
  return grid([
    ['Date', 'Memo', 'Ref', 'Debit', 'Credit', 'Balance'],
    ['', 'Opening balance', '', '', '', $(g.opening)],
    ...g.lines.map(x => [x.entry.date, x.line.memo || x.entry.memo, x.entry.ref ?? '', x.line.debit ? $(x.line.debit) : '', x.line.credit ? $(x.line.credit) : '', $(x.balance)] as Scalar[]),
    ['', 'Closing balance', '', '', '', $(g.closing)],
  ]);
}, { usesBooks: true });

def('ACCT.BALANCE', 'financial', 1, 2, 'account, [as_of]', 'Balance of one account in the workbook’s Books.', (a, f) => {
  const b = booksOf(f); if (b instanceof CellError) return b;
  const ref = S(a[0], f); if (isErr(ref)) return ref;
  const acct = findAccount(b, ref); if (!acct) return new CellError('#N/A', `No account “${ref}”.`);
  const asOf = isoArg(a[1], f); if (asOf instanceof CellError) return asOf;
  return new Money(balances(b, { to: asOf }).get(acct.id) ?? 0, b.entity.currency);
}, { usesBooks: true, lift: [0, 1] });

def('BOOKS.VERIFY', 'financial', 0, 0, '', 'Checks the Books’ audit seal: every posted entry still matches its SHA-256 hash and chain link.', (_a, f) => {
  const b = booksOf(f); if (b instanceof CellError) return b;
  // Linked organization books: Elevate keeps them append-only with its own audit log; report what
  // these statements were computed from, so the figures can be confirmed later.
  if (b.source?.kind === 'elevate') return `Live from ${b.source.orgName}'s Elevate Books: ${b.source.journals} journals · fingerprint ${b.source.fingerprint.slice(0, 16)}`;
  // Film production books carry their own seal chain (services/film), so check it like workbook books.
  const r = verifyChain(b);
  if (r.ok && b.source?.kind === 'film') return `Verified ${b.source.title}: ${r.posted} posted entr${r.posted === 1 ? 'y' : 'ies'}, chain intact`;
  if (r.ok) return `Verified: ${r.posted} posted entr${r.posted === 1 ? 'y' : 'ies'}, chain intact${r.concurrent.length ? ` (${r.concurrent.length} posted at the same moment)` : ''}`;
  return `NOT VERIFIED: ${r.altered.length} altered, ${r.broken.length} broken link${r.broken.length === 1 ? '' : 's'}`;
}, { usesBooks: true });

// ── Schedules ────────────────────────────────────────────────────────────────

/** An amount argument in minor units: Money keeps its own; a plain number assumes the default 2 decimals. */
function minorArg(v: Value, f: Frame): { minor: number; cur?: string } | CellError {
  const s = SC(v, f);
  if (s instanceof Money) return { minor: s.minor, cur: s.cur };
  const n = N(v, f); if (isErr(n)) return n;
  return { minor: Math.round(n * 100) };
}
const out = (cur: string | undefined) => (minor: number): Scalar => (cur ? new Money(minor, cur) : minor / 100);
const scaleFor = (cur?: string) => (cur ? 10 ** minorDigits(cur) : 100);

def('DEPR.SCHEDULE', 'financial', 3, 4, 'cost, salvage, life, [method]', 'Depreciation schedule by year. Method "SL" (default), "DDB", "SYD" or "MACRS" (IRS Pub 946, half-year).', (a, f) => {
  const c = minorArg(a[0], f); if (c instanceof CellError) return c;
  const s = minorArg(a[1], f); if (s instanceof CellError) return s;
  const life = N(a[2], f); if (isErr(life)) return life;
  const m = omitted(a[3]) ? 'SL' : S(a[3], f); if (isErr(m)) return m;
  const method = m.toUpperCase() as DeprMethod;
  if (!['SL', 'DDB', 'SYD', 'MACRS'].includes(method)) return ERR.VALUE;
  const sc = scaleFor(c.cur) / 100;
  const rows = depreciation(c.minor, Math.round(s.minor * (c.cur && !s.cur ? sc : 1)), life, method);
  if (typeof rows === 'string') return new CellError('#NUM!', rows);
  const $ = out(c.cur);
  return grid([['Year', 'Depreciation', 'Accumulated', 'Book value'], ...rows.map(r => [r.year, $(r.expense), $(r.accumulated), $(r.bookValue)])]);
});

def('AMORT.SCHEDULE', 'financial', 3, 4, 'principal, annual_rate, periods, [per_year]', 'Loan amortization schedule: payment, interest, principal and balance for every period.', (a, f) => {
  const p = minorArg(a[0], f); if (p instanceof CellError) return p;
  const rate = N(a[1], f); if (isErr(rate)) return rate;
  const n = N(a[2], f); if (isErr(n)) return n;
  const per = NO(a[3], 12, f); if (isErr(per)) return per;
  const rows = amortization(p.minor, rate, n, per);
  if (typeof rows === 'string') return new CellError('#NUM!', rows);
  const $ = out(p.cur);
  return grid([['Period', 'Payment', 'Interest', 'Principal', 'Balance'], ...rows.map(r => [r.period, $(r.payment), $(r.interest), $(r.principal), $(r.balance)])]);
});

def('LEASE.SCHEDULE', 'financial', 3, 4, 'payment, periods, annual_rate, [per_year]', 'Operating lease schedule (ASC 842): liability, interest, straight-line cost and right-of-use asset.', (a, f) => {
  const p = minorArg(a[0], f); if (p instanceof CellError) return p;
  const n = N(a[1], f); if (isErr(n)) return n;
  const rate = N(a[2], f); if (isErr(rate)) return rate;
  const per = NO(a[3], 12, f); if (isErr(per)) return per;
  const r = operatingLease(p.minor, n, rate, per);
  if (typeof r === 'string') return new CellError('#NUM!', r);
  const $ = out(p.cur);
  return grid([['Period', 'Payment', 'Interest', 'Lease liability', 'Lease cost', 'ROU amortization', 'ROU asset'], ...r.rows.map(x => [x.period, $(x.payment), $(x.interest), $(x.liability), $(x.expense), $(x.rouAmortization), $(x.rouAsset)])]);
});

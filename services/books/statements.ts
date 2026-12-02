// statements — what the Books report: trial balance, income statement, balance sheet, statement
// of activities (nonprofits and churches, with and without donor restrictions), cash flow and the
// general ledger. All amounts are integer minor units; only posted entries count.

import type { Account, AccountType, Books, JournalEntry, JournalLine } from './model';

export interface Range { from?: string; to?: string }
const inRange = (d: string, r: Range) => (!r.from || d >= r.from) && (!r.to || d <= r.to);
const posted = (b: Books) => b.entries.filter(e => e.status === 'posted');

/** Debit-normal accounts grow with debits; the rest grow with credits. */
export const debitNormal = (t: AccountType) => t === 'asset' || t === 'expense';
export const natural = (a: Account, l: Pick<JournalLine, 'debit' | 'credit'>) => (debitNormal(a.type) ? l.debit - l.credit : l.credit - l.debit);

export const isNonprofit = (b: Books) => b.entity.kind === 'nonprofit' || b.entity.kind === 'church';
const restrictedLine = (a: Account, l: JournalLine) => l.restricted ?? a.restricted ?? false;

export function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** First day of the fiscal year containing `iso`. */
export function fiscalYearStart(b: Books, iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  const sm = b.entity.fiscalYearStartMonth || 1;
  const year = m >= sm ? y : y - 1;
  return `${year}-${String(sm).padStart(2, '0')}-01`;
}

/** Balance of every account over a range, in each account's natural sign. */
export function balances(b: Books, r: Range = {}): Map<string, number> {
  const byId = new Map(b.accounts.map(a => [a.id, a]));
  const out = new Map<string, number>();
  for (const e of posted(b)) {
    if (!inRange(e.date, r)) continue;
    for (const l of e.lines) {
      const a = byId.get(l.account); if (!a) continue;
      out.set(a.id, (out.get(a.id) ?? 0) + natural(a, l));
    }
  }
  return out;
}

export interface Row { account?: Account; label: string; amount: number; indent?: number; total?: boolean }

// ── Trial balance ────────────────────────────────────────────────────────────

export interface TrialBalance { rows: { account: Account; debit: number; credit: number }[]; debit: number; credit: number; balanced: boolean }
export function trialBalance(b: Books, asOf?: string): TrialBalance {
  const bal = balances(b, { to: asOf });
  const rows: TrialBalance['rows'] = [];
  let debit = 0, credit = 0;
  for (const a of b.accounts) {
    const n = bal.get(a.id) ?? 0; if (!n) continue;
    const dr = debitNormal(a.type) ? n : -n; // debit-positive
    rows.push({ account: a, debit: dr > 0 ? dr : 0, credit: dr < 0 ? -dr : 0 });
    if (dr > 0) debit += dr; else credit -= dr;
  }
  return { rows, debit, credit, balanced: debit === credit };
}

// ── Income statement ─────────────────────────────────────────────────────────

export interface IncomeStatement { income: Row[]; expenses: Row[]; totalIncome: number; totalExpenses: number; net: number }
export function incomeStatement(b: Books, r: Range = {}): IncomeStatement {
  const bal = balances(b, r);
  const income: Row[] = [], expenses: Row[] = [];
  let ti = 0, te = 0;
  for (const a of b.accounts) {
    const n = bal.get(a.id) ?? 0; if (!n) continue;
    if (a.type === 'income') { income.push({ account: a, label: a.name, amount: n }); ti += n; }
    if (a.type === 'expense') { expenses.push({ account: a, label: a.name, amount: n }); te += n; }
  }
  return { income, expenses, totalIncome: ti, totalExpenses: te, net: ti - te };
}

// ── Balance sheet ────────────────────────────────────────────────────────────

export interface BalanceSheet {
  assets: Row[]; liabilities: Row[]; equity: Row[];
  totalAssets: number; totalLiabilities: number; totalEquity: number;
  balanced: boolean;
}
export function balanceSheet(b: Books, asOf: string): BalanceSheet {
  const bal = balances(b, { to: asOf });
  const assets: Row[] = [], liabilities: Row[] = [], equity: Row[] = [];
  let ta = 0, tl = 0, tq = 0;
  for (const a of b.accounts) {
    const n = bal.get(a.id) ?? 0; if (!n) continue;
    if (a.type === 'asset') { assets.push({ account: a, label: a.name, amount: n }); ta += n; }
    if (a.type === 'liability') { liabilities.push({ account: a, label: a.name, amount: n }); tl += n; }
    if (a.type === 'equity' && !isNonprofit(b)) { equity.push({ account: a, label: a.name, amount: n }); tq += n; }
  }
  if (isNonprofit(b)) {
    // Net assets by donor restriction: net-asset accounts plus every year's surplus, by class.
    const na = netAssetsByClass(b, { to: asOf });
    equity.push({ label: 'Net assets without donor restrictions', amount: na.without }, { label: 'Net assets with donor restrictions', amount: na.with });
    tq = na.without + na.with;
  } else {
    const fy = fiscalYearStart(b, asOf);
    const prior = incomeStatement(b, { to: dayBefore(fy) }).net;
    const current = incomeStatement(b, { from: fy, to: asOf }).net;
    if (prior) { equity.push({ label: 'Retained earnings', amount: prior }); tq += prior; }
    if (current) { equity.push({ label: 'Net income (this fiscal year)', amount: current }); tq += current; }
  }
  return { assets, liabilities, equity, totalAssets: ta, totalLiabilities: tl, totalEquity: tq, balanced: ta === tl + tq };
}

// ── Statement of activities (nonprofits, churches) ───────────────────────────

export interface ActivityRow { account?: Account; label: string; without: number; with: number; total?: boolean }
export interface StatementOfActivities {
  revenue: ActivityRow[];
  released: number;
  expenses: ActivityRow[];
  totals: { revenue: ActivityRow; expenses: ActivityRow; change: ActivityRow; other: ActivityRow; beginning: ActivityRow; ending: ActivityRow };
}

/** Net assets in each class over a range: net-asset (equity) accounts + revenue − expenses, with releases moved across. */
export function netAssetsByClass(b: Books, r: Range): { without: number; with: number } {
  const byId = new Map(b.accounts.map(a => [a.id, a]));
  let w = 0, wd = 0;
  for (const e of posted(b)) {
    if (!inRange(e.date, r)) continue;
    for (const l of e.lines) {
      const a = byId.get(l.account); if (!a) continue;
      const n = natural(a, l);
      if (a.type === 'equity' || a.type === 'income') { if (restrictedLine(a, l)) wd += n; else w += n; }
      if (a.type === 'expense') { w -= n; if (restrictedLine(a, l)) { wd -= n; w += n; } } // spending restricted money releases it
    }
  }
  return { without: w, with: wd };
}

export function statementOfActivities(b: Books, r: Range): StatementOfActivities {
  const byId = new Map(b.accounts.map(a => [a.id, a]));
  const rev = new Map<string, ActivityRow>(), exp = new Map<string, ActivityRow>();
  let released = 0;
  // Postings straight to net-asset accounts (opening balances, prior-period corrections).
  const other = { w: 0, wd: 0 };
  for (const e of posted(b)) {
    if (!inRange(e.date, r)) continue;
    for (const l of e.lines) {
      const a = byId.get(l.account); if (!a) continue;
      const n = natural(a, l);
      if (a.type === 'equity') { if (restrictedLine(a, l)) other.wd += n; else other.w += n; }
      if (a.type === 'income') {
        const row = rev.get(a.id) ?? { account: a, label: a.name, without: 0, with: 0 };
        if (restrictedLine(a, l)) row.with += n; else row.without += n;
        rev.set(a.id, row);
      }
      if (a.type === 'expense') {
        const row = exp.get(a.id) ?? { account: a, label: a.name, without: 0, with: 0 };
        row.without += n;
        exp.set(a.id, row);
        if (restrictedLine(a, l)) released += n;
      }
    }
  }
  const order = (m: Map<string, ActivityRow>) => b.accounts.filter(a => m.has(a.id)).map(a => m.get(a.id)!);
  const revenue = order(rev), expenses = order(exp);
  const sum = (rows: ActivityRow[]) => rows.reduce((s, x) => ({ w: s.w + x.without, wd: s.wd + x.with }), { w: 0, wd: 0 });
  const rs = sum(revenue), es = sum(expenses);
  const change = { w: rs.w + released - es.w, wd: rs.wd - released };
  const begin = r.from ? netAssetsByClass(b, { to: dayBefore(r.from) }) : { without: 0, with: 0 };
  const t = (label: string, w: number, wd: number): ActivityRow => ({ label, without: w, with: wd, total: true });
  return {
    revenue, released, expenses,
    totals: {
      revenue: t('Total revenue and support', rs.w, rs.wd),
      expenses: t('Total expenses', es.w, 0),
      change: t('Change in net assets', change.w, change.wd),
      other: t('Opening balances and other changes in net assets', other.w, other.wd),
      beginning: t('Net assets, beginning of period', begin.without, begin.with),
      ending: t('Net assets, end of period', begin.without + change.w + other.w, begin.with + change.wd + other.wd),
    },
  };
}

// ── Cash flow (direct method) ────────────────────────────────────────────────

export type CashSection = 'operating' | 'investing' | 'financing';
export function cashSection(a: Account): CashSection {
  if (a.type === 'income' || a.type === 'expense') return 'operating';
  if (a.subtype === 'fixed_asset' || a.subtype === 'accumulated_depreciation' || a.subtype === 'other_asset') return 'investing';
  if (a.subtype === 'long_term_liability' || a.type === 'equity') return 'financing';
  return 'operating';
}
export const isCash = (a: Account) => a.subtype === 'cash';

export interface CashFlow { sections: Record<CashSection, Row[]>; totals: Record<CashSection, number>; net: number; beginning: number; ending: number }
export function cashFlow(b: Books, r: Range): CashFlow {
  const byId = new Map(b.accounts.map(a => [a.id, a]));
  const acc: Record<CashSection, Map<string, number>> = { operating: new Map(), investing: new Map(), financing: new Map() };
  for (const e of posted(b)) {
    if (!inRange(e.date, r)) continue;
    const cash = e.lines.filter(l => { const a = byId.get(l.account); return a && isCash(a); });
    if (!cash.length) continue;
    const cashDelta = cash.reduce((s, l) => s + l.debit - l.credit, 0);
    if (!cashDelta) continue; // transfer between cash accounts
    const others = e.lines.filter(l => !cash.includes(l));
    const weight = others.reduce((s, l) => s + l.debit + l.credit, 0);
    let left = cashDelta;
    others.forEach((l, i) => {
      const a = byId.get(l.account); if (!a) return;
      const share = i === others.length - 1 ? left : Math.round(cashDelta * (l.debit + l.credit) / (weight || 1));
      left -= share;
      const m = acc[cashSection(a)];
      m.set(a.id, (m.get(a.id) ?? 0) + share);
    });
  }
  const sections = { operating: [], investing: [], financing: [] } as Record<CashSection, Row[]>;
  const totals = { operating: 0, investing: 0, financing: 0 } as Record<CashSection, number>;
  for (const s of ['operating', 'investing', 'financing'] as CashSection[]) {
    for (const a of b.accounts) { const n = acc[s].get(a.id); if (n) { sections[s].push({ account: a, label: a.name, amount: n }); totals[s] += n; } }
  }
  const cashBal = (to?: string) => { const bal = balances(b, { to }); return b.accounts.filter(isCash).reduce((s, a) => s + (bal.get(a.id) ?? 0), 0); };
  const beginning = r.from ? cashBal(dayBefore(r.from)) : 0;
  const net = totals.operating + totals.investing + totals.financing;
  return { sections, totals, net, beginning, ending: beginning + net };
}

// ── General ledger ───────────────────────────────────────────────────────────

export interface LedgerLine { entry: JournalEntry; line: JournalLine; balance: number }
export function generalLedger(b: Books, accountId: string, r: Range = {}): { opening: number; lines: LedgerLine[]; closing: number } {
  const a = b.accounts.find(x => x.id === accountId);
  if (!a) return { opening: 0, lines: [], closing: 0 };
  const opening = r.from ? balances(b, { to: dayBefore(r.from) }).get(a.id) ?? 0 : 0;
  let bal = opening;
  const lines: LedgerLine[] = [];
  const list = posted(b).filter(e => inRange(e.date, r)).sort((x, y) => x.date.localeCompare(y.date) || (x.seq ?? 0) - (y.seq ?? 0));
  for (const e of list) for (const l of e.lines) {
    if (l.account !== a.id) continue;
    bal += natural(a, l);
    lines.push({ entry: e, line: l, balance: bal });
  }
  return { opening, lines, closing: bal };
}

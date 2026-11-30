// Film ↔ Elevate Books bridge (spec §6.1). PURE: no Firebase/React, so server, client, lab and tests share it.
//
//  • GL stays the org's chart. The film template adds a few GL accounts (codes picked to miss DEFAULT_CHART).
//  • Cost-report coding rides on each journal line as dimensions: projectId = production id, filmAcct, filmPhase,
//    filmPoId. Reversals mirror lines (acctPosting.reversalOf), so a reversed entry nets to zero in the cost report.
//  • Purchase orders are commitments, not ledger entries: they live in filmCommitments and only feed "Committed".
//
//   spend (capitalised)  Dr 1400 Film Costs — In Production  [filmAcct, phase]   Cr Cash / AP / Petty Cash Floats
//   spend (expensed)     Dr 6200 Film Production Costs        [filmAcct, phase]   Cr Cash / AP / Petty Cash Floats

import type { AcctAccount, AcctJournal, AcctJournalLine } from '../../types';
import { accountDocId, cents, dollars, periodOf, type DraftJournal } from '../acctPosting';
import type { Phase, SpendEntry } from './model';

export type FilmCosting = 'CAPITALIZE' | 'EXPENSE';
type Seed = Omit<AcctAccount, 'id' | 'orgId' | 'createdAt'>;
const A = (code: string, name: string, type: AcctAccount['type'], extra: Partial<Seed> = {}): Seed => ({ code, name, type, active: true, ...extra });

export const FILM_GL = {
  creditReceivable: '1150', filmCosts: '1400', floats: '1410', deposits: '1420',
  payrollClearing: '2150', loans: '2300', presaleDeposits: '2400', equity: '3200',
  revenue: '4500', financing: '6100', expensed: '6200',
} as const;

export const FILM_GL_CHART: Seed[] = [
  A(FILM_GL.creditReceivable, 'Tax Credit Receivable', 'ASSET', { subtype: 'receivable' }),
  A(FILM_GL.filmCosts, 'Film Costs — In Production', 'ASSET', { subtype: 'film' }),
  A(FILM_GL.floats, 'Petty Cash Floats', 'ASSET', { subtype: 'cash' }),
  A(FILM_GL.deposits, 'Deposits', 'ASSET'),
  A(FILM_GL.payrollClearing, 'Payroll Clearing', 'LIABILITY'),
  A(FILM_GL.loans, 'Loans Payable', 'LIABILITY'),
  A(FILM_GL.presaleDeposits, 'Pre-sale Deposits', 'LIABILITY'),
  A(FILM_GL.equity, 'Investor Equity', 'NET_ASSET', { subtype: 'equity' }),
  A(FILM_GL.revenue, 'Film Revenue', 'REVENUE'),
  A(FILM_GL.financing, 'Financing Costs', 'EXPENSE', { functionalClass: 'MANAGEMENT' }),
  A(FILM_GL.expensed, 'Film Production Costs', 'EXPENSE', { functionalClass: 'PROGRAM' }),
];

export const filmCostAccountId = (orgId: string, costing: FilmCosting) => accountDocId(orgId, costing === 'CAPITALIZE' ? FILM_GL.filmCosts : FILM_GL.expensed);

export interface FilmSpendInput {
  orgId: string; productionId: string; costing: FilmCosting;
  /** Stable id of the spend (expense id, receipt id…) → idempotent journal key. */
  id: string; date: string; filmAcct: string; phase: Phase; amountCents: number;
  /** What paid: cash/bank account, Accounts Payable (bill) or Petty Cash Floats. */
  creditAccountId: string; isBill?: boolean;
  vendor?: string; memo?: string; poId?: string;
}

export function filmSpendEntry(s: FilmSpendInput): DraftJournal {
  if (!(s.amountCents > 0)) throw new Error('Amount must be more than zero.');
  if (!/^\d{4}$/.test(s.filmAcct)) throw new Error(`Film account must be a 4-digit code, got "${s.filmAcct}".`);
  const amount = dollars(s.amountCents);
  const tag: Partial<AcctJournalLine> = { projectId: s.productionId, filmAcct: s.filmAcct, filmPhase: s.phase, ...(s.poId ? { filmPoId: s.poId } : {}) };
  const memo = `${s.filmAcct} ${s.vendor || s.memo || 'Production spend'}${s.poId ? ` (${s.poId})` : ''}`;
  const lines: AcctJournalLine[] = [
    { accountId: filmCostAccountId(s.orgId, s.costing), debit: amount, credit: 0, memo: s.memo, ...tag },
    { accountId: s.creditAccountId, debit: 0, credit: amount, projectId: s.productionId },
  ];
  return { date: s.date, period: periodOf(s.date), memo, lines, source: { kind: s.isBill ? 'BILL' : 'EXPENSE', id: s.id }, key: `film:${s.productionId}:${s.id}` };
}

/** Cost-report actuals from the ledger: every line tagged to this production with a film account.
 *  Debit − credit, so reversals and credits (refunds, returns) net out. */
export function spendFromJournals(journals: Pick<AcctJournal, 'id' | 'date' | 'memo' | 'lines'>[], productionId: string): SpendEntry[] {
  const out: SpendEntry[] = [];
  for (const j of journals) j.lines.forEach((l, i) => {
    if (l.projectId !== productionId || !l.filmAcct) return;
    const amt = cents(l.debit) - cents(l.credit);
    if (!amt) return;
    out.push({ id: `${j.id}#${i}`, date: j.date, acct: l.filmAcct, phase: l.filmPhase || 'SHOOT', amountCents: amt, kind: 'ACTUAL', memo: j.memo, poId: l.filmPoId, journalId: j.id });
  });
  return out;
}

/** A purchase order: a commitment, not a ledger entry (filmCommitments collection). */
export interface FilmCommitment {
  id: string; orgId: string; productionId: string;
  number: string; acct: string; phase: Phase; vendor: string; amountCents: number; date: string; memo?: string;
  status: 'OPEN' | 'CLOSED';
  createdBy: string; createdAt: number; closedAt?: number;
}
export const commitmentsToSpend = (c: FilmCommitment[]): SpendEntry[] =>
  c.map(p => ({ id: p.number, date: p.date, acct: p.acct, phase: p.phase, amountCents: p.amountCents, kind: 'PO', vendor: p.vendor, memo: p.memo, poClosed: p.status === 'CLOSED' }));

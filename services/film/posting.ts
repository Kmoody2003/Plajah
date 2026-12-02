// Film production ledger (spec §6.1). PURE: no Firebase/React, so server, client, lab and tests share it.
//
//  • A production keeps its OWN books in the Tela Books format (services/books): film chart template,
//    integer cents, balanced entries, period close, SHA-256 seal chain. No Elevate org is involved; the
//    production is owned by a person or a business (store.ts).
//  • Cost-report coding rides on each line's `film` tag ({ acct, phase, po }). Reversals copy the tag, so a
//    reversed entry nets to zero in the cost report.
//  • Purchase orders are commitments, not ledger entries: they only feed "Committed".
//  • Plajah records money; it never holds or moves it.
//
//   spend (capitalised)  Dr 1400 Film costs — in production  [film tag]   Cr bank / AP / petty cash floats / card
//   spend (expensed)     Dr 6200 Film production costs       [film tag]   Cr …

import type { Account, Books, JournalEntry, JournalLine } from '../books/model';
import { closedThrough, entryHash, newBooksId, validateEntry, type Result } from '../books/ledger';
import { booksFromTemplate } from '../books/templates';
import type { Phase, SpendEntry } from './model';

export type FilmCosting = 'CAPITALIZE' | 'EXPENSE';
export const FILM_GL = { bank: '1000', pettyCash: '1020', filmCosts: '1400', floats: '1410', payable: '2000', card: '2300', expensed: '6200' } as const;

/** The production's ledger as stored: everything except the entries (those are separate docs). */
export interface FilmLedgerMeta {
  currency: string; fiscalYearStartMonth: number;
  accounts: Account[]; closes: Books['closes'];
  /** Seal chain head: the last posted entry's seq + hash. Advanced in the same transaction as each post. */
  head: { seq: number; hash: string };
}
export function newFilmLedger(title: string, currency = 'USD', fiscalYearStartMonth = 1): FilmLedgerMeta {
  const b = booksFromTemplate('film', title, currency, fiscalYearStartMonth);
  return { currency: b.entity.currency, fiscalYearStartMonth, accounts: b.accounts, closes: [], head: { seq: 0, hash: '' } };
}
export const booksOf = (title: string, meta: FilmLedgerMeta, entries: JournalEntry[]): Books => ({
  version: 1, entity: { name: title, kind: 'film', currency: meta.currency, fiscalYearStartMonth: meta.fiscalYearStartMonth },
  accounts: meta.accounts, closes: meta.closes, entries: [...entries].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)),
});
const acctId = (meta: Pick<FilmLedgerMeta, 'accounts'>, number: string) => meta.accounts.find(a => a.number === number)?.id;

/** Where spend can be paid from: cash accounts, card, payable, petty cash floats (never the film-cost accounts). */
export function payFromOptions(meta: Pick<FilmLedgerMeta, 'accounts'>): { id: string; label: string; bill?: boolean }[] {
  const out: { id: string; label: string; bill?: boolean }[] = [];
  for (const a of meta.accounts) {
    if (a.inactive) continue;
    if (a.subtype === 'cash') out.push({ id: a.id, label: `${a.number} ${a.name} (paid now)` });
    else if (a.number === FILM_GL.card) out.push({ id: a.id, label: `${a.number} ${a.name}` });
    else if (a.subtype === 'payable') out.push({ id: a.id, label: `${a.number} ${a.name} (bill — pay later)`, bill: true });
    else if (a.number === FILM_GL.floats) out.push({ id: a.id, label: `${a.number} ${a.name} (crew receipt)` });
  }
  return out;
}

export interface FilmSpendInput {
  costing: FilmCosting;
  /** Stable id (receipt, invoice…) → entry id, so posting the same spend twice is caught. */
  id?: string; date: string; filmAcct: string; phase: Phase; amountCents: number;
  /** Account that paid (an id from payFromOptions). */
  creditAccountId: string;
  vendor?: string; memo?: string; poId?: string; ref?: string;
}

/** A draft entry for production spend (not yet sealed). */
export function filmSpendEntry(meta: Pick<FilmLedgerMeta, 'accounts'>, s: FilmSpendInput, by?: string, now = Date.now()): JournalEntry {
  if (!(s.amountCents > 0) || !Number.isInteger(s.amountCents)) throw new Error('Amount must be more than zero (whole cents).');
  if (!/^\d{4}$/.test(s.filmAcct)) throw new Error(`Film account must be a 4-digit code, got "${s.filmAcct}".`);
  const cost = acctId(meta, s.costing === 'CAPITALIZE' ? FILM_GL.filmCosts : FILM_GL.expensed);
  if (!cost) throw new Error('This production’s chart is missing its film-cost account.');
  if (!meta.accounts.some(a => a.id === s.creditAccountId)) throw new Error('Choose what paid for it.');
  const film = { acct: s.filmAcct, phase: s.phase, ...(s.poId ? { po: s.poId } : {}) };
  const memo = `${s.filmAcct} ${s.vendor || s.memo || 'Production spend'}${s.poId ? ` (${s.poId})` : ''}`;
  const lines: JournalLine[] = [
    { id: newBooksId('jl'), account: cost, debit: s.amountCents, credit: 0, film, ...(s.memo ? { memo: s.memo } : {}) },
    { id: newBooksId('jl'), account: s.creditAccountId, debit: 0, credit: s.amountCents },
  ];
  return { id: s.id ? `je_${s.id}` : newBooksId('je'), date: s.date, memo, ...(s.ref ? { ref: s.ref } : {}), lines, status: 'draft', source: { kind: 'film-spend', id: s.id || '' }, createdAt: now, ...(by ? { createdBy: by } : {}) };
}

/** The equal-and-opposite entry for a posted one (the only way to correct posted books). Film tags carry over. */
export function filmReversal(e: JournalEntry, date: string, by?: string, now = Date.now()): JournalEntry {
  if (e.status !== 'posted') throw new Error('Only a posted entry can be reversed.');
  return {
    id: `je_rev_${e.id}`, date, memo: `Reversal of: ${e.memo}`, ...(e.ref ? { ref: e.ref } : {}), reverses: e.id, status: 'draft', createdAt: now, ...(by ? { createdBy: by } : {}),
    lines: e.lines.map(l => ({ ...l, id: newBooksId('jl'), debit: l.credit, credit: l.debit })),
  };
}

/** Validate a draft against the ledger (accounts, closed periods, balance) and seal it after `head`.
 *  The store runs this inside a transaction that also advances the head, so two people can't fork the chain. */
export function sealFilmEntry(meta: FilmLedgerMeta, draft: JournalEntry, by?: string, now = Date.now()): Result<{ entry: JournalEntry; head: FilmLedgerMeta['head'] }> {
  const shell: Books = { version: 1, entity: { name: '', kind: 'film', currency: meta.currency, fiscalYearStartMonth: meta.fiscalYearStartMonth }, accounts: meta.accounts, closes: meta.closes, entries: [] };
  const errs = validateEntry(shell, draft);
  if (errs.length) return { ok: false, error: errs.join(' ') };
  const sealed: JournalEntry = { ...draft, status: 'posted', seq: meta.head.seq + 1, postedAt: now, prevHash: meta.head.hash, ...(by ? { postedBy: by } : {}) };
  sealed.hash = entryHash(sealed);
  return { ok: true, value: { entry: sealed, head: { seq: sealed.seq!, hash: sealed.hash } } };
}
export const filmClosedThrough = (meta: FilmLedgerMeta) => closedThrough({ closes: meta.closes } as Books);

/** Cost-report actuals from the ledger: every posted line with a film tag. Debit − credit, so reversals and
 *  refunds net out. */
export function spendFromBooks(entries: JournalEntry[]): SpendEntry[] {
  const out: SpendEntry[] = [];
  for (const e of entries) {
    if (e.status !== 'posted') continue;
    e.lines.forEach((l, i) => {
      if (!l.film) return;
      const amt = l.debit - l.credit;
      if (!amt) return;
      out.push({ id: `${e.id}#${i}`, date: e.date, acct: l.film.acct, phase: l.film.phase, amountCents: amt, kind: 'ACTUAL', memo: e.memo, poId: l.film.po, journalId: e.id });
    });
  }
  return out;
}

/** A purchase order: a commitment, not a ledger entry (filmProductions/{id}/pos). */
export interface FilmCommitment {
  id: string; number: string; acct: string; phase: Phase; vendor: string; amountCents: number; date: string; memo?: string;
  status: 'OPEN' | 'CLOSED';
  createdBy: string; createdAt: number; closedAt?: number;
}
export const commitmentsToSpend = (c: FilmCommitment[]): SpendEntry[] =>
  c.map(p => ({ id: p.number, date: p.date, acct: p.acct, phase: p.phase, amountCents: p.amountCents, kind: 'PO', vendor: p.vendor, memo: p.memo, poClosed: p.status === 'CLOSED' }));

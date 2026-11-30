// ledger — the rules of the Books: validation, posting with a hash seal, reversals, period close.
// Pure functions: each takes Books and returns new Books (or an error), so the Grid can commit
// the result as one undoable, co-editable workbook change.

import type { Account, Books, BooksKind, JournalEntry, JournalLine } from './model';
import { canonicalJson, sha256Hex } from './sha256';

// Both branches name both fields so callers can read `error` without strict null narrowing.
export type Result<T> = { ok: true; value: T; error?: undefined } | { ok: false; error: string; value?: undefined };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

let idc = 0;
export const newBooksId = (p: string) => `${p}_${Date.now().toString(36)}${(++idc % 1e6).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function emptyBooks(name: string, kind: BooksKind, currency = 'USD', fiscalYearStartMonth = 1): Books {
  return { version: 1, entity: { name, kind, currency: currency.toUpperCase(), fiscalYearStartMonth }, accounts: [], entries: [], closes: [] };
}

// ── Accounts ─────────────────────────────────────────────────────────────────

export function findAccount(b: Books, ref: string): Account | undefined {
  const r = ref.trim().toLowerCase();
  return b.accounts.find(a => a.id === ref) ?? b.accounts.find(a => a.number.toLowerCase() === r) ?? b.accounts.find(a => a.name.toLowerCase() === r);
}

export function addAccount(b: Books, a: Omit<Account, 'id'> & { id?: string }): Result<Books> {
  if (!a.number.trim() || !a.name.trim()) return fail('An account needs a number and a name.');
  if (b.accounts.some(x => x.number === a.number.trim())) return fail(`Account number ${a.number} is already used.`);
  const acct: Account = { ...a, id: a.id ?? newBooksId('acct'), number: a.number.trim(), name: a.name.trim() };
  return ok({ ...b, accounts: [...b.accounts, acct].sort((x, y) => x.number.localeCompare(y.number, undefined, { numeric: true })) });
}

export function updateAccount(b: Books, id: string, patch: Partial<Omit<Account, 'id'>>): Result<Books> {
  const cur = b.accounts.find(a => a.id === id); if (!cur) return fail('No such account.');
  const used = b.entries.some(e => e.status === 'posted' && e.lines.some(l => l.account === id));
  if (used && patch.type && patch.type !== cur.type) return fail('This account has posted entries, so its type can’t change. Create a new account and move the balance with an entry.');
  if (patch.number && patch.number !== cur.number && b.accounts.some(a => a.number === patch.number)) return fail(`Account number ${patch.number} is already used.`);
  return ok({ ...b, accounts: b.accounts.map(a => (a.id === id ? { ...a, ...patch } : a)) });
}

// ── Entries ──────────────────────────────────────────────────────────────────

export function closedThrough(b: Books): string | null {
  return b.closes.reduce<string | null>((m, c) => (!m || c.through > m ? c.through : m), null);
}

/** Every reason an entry can't be posted (empty = it can). */
export function validateEntry(b: Books, e: JournalEntry): string[] {
  const errs: string[] = [];
  if (!ISO_DATE.test(e.date)) errs.push('Enter a date (yyyy-mm-dd).');
  const closed = closedThrough(b);
  if (closed && e.date <= closed) errs.push(`The books are closed through ${closed}. Date the entry after that, or reopen the period.`);
  if (e.lines.length < 2) errs.push('An entry needs at least two lines.');
  let dr = 0, cr = 0;
  e.lines.forEach((l, i) => {
    const a = b.accounts.find(x => x.id === l.account);
    if (!a) errs.push(`Line ${i + 1}: choose an account.`);
    else if (a.inactive) errs.push(`Line ${i + 1}: ${a.number} ${a.name} is inactive.`);
    if (!Number.isSafeInteger(l.debit) || !Number.isSafeInteger(l.credit) || l.debit < 0 || l.credit < 0) errs.push(`Line ${i + 1}: amounts must be positive.`);
    else if ((l.debit > 0) === (l.credit > 0)) errs.push(`Line ${i + 1}: enter a debit or a credit, not both or neither.`);
    dr += l.debit; cr += l.credit;
  });
  if (dr !== cr) errs.push(`Debits (${dr}) and credits (${cr}) must be equal.`);
  return errs;
}

export function entryTotals(e: JournalEntry): { debit: number; credit: number } {
  let debit = 0, credit = 0;
  for (const l of e.lines) { debit += l.debit; credit += l.credit; }
  return { debit, credit };
}

/** Add or replace a draft. Posted entries can't be changed. */
export function saveDraft(b: Books, e: JournalEntry): Result<Books> {
  const cur = b.entries.find(x => x.id === e.id);
  if (cur?.status === 'posted') return fail('Posted entries can’t be edited. Reverse it and post a corrected entry.');
  const draft: JournalEntry = { ...e, status: 'draft' };
  delete draft.seq; delete draft.hash; delete draft.prevHash; delete draft.postedAt; delete draft.postedBy;
  return ok({ ...b, entries: cur ? b.entries.map(x => (x.id === e.id ? draft : x)) : [...b.entries, draft] });
}

export function deleteDraft(b: Books, id: string): Result<Books> {
  const cur = b.entries.find(x => x.id === id);
  if (!cur) return fail('No such entry.');
  if (cur.status === 'posted') return fail('Posted entries are permanent. Reverse it instead.');
  return ok({ ...b, entries: b.entries.filter(x => x.id !== id) });
}

/** The sealed content of a posted entry (what its hash covers). */
function sealContent(e: JournalEntry) {
  return {
    id: e.id, date: e.date, memo: e.memo, ref: e.ref ?? null, reverses: e.reverses ?? null, source: e.source ?? null,
    // `film` is only added when present, so seals made before film tags existed still verify.
    lines: e.lines.map(l => ({ id: l.id, account: l.account, debit: l.debit, credit: l.credit, memo: l.memo ?? null, restricted: l.restricted ?? null, fund: l.fund ?? null, ...(l.film ? { film: { acct: l.film.acct, phase: l.film.phase, po: l.film.po ?? null } } : {}) })),
    seq: e.seq, postedAt: e.postedAt, postedBy: e.postedBy ?? null, prevHash: e.prevHash ?? '',
  };
}
export const entryHash = (e: JournalEntry) => sha256Hex(canonicalJson(sealContent(e)));

function chainHead(b: Books): { seq: number; hash: string } {
  let best: JournalEntry | null = null;
  for (const e of b.entries) if (e.status === 'posted' && e.seq !== undefined && (!best || e.seq > best.seq! || (e.seq === best.seq && (e.postedAt ?? 0) > (best.postedAt ?? 0)))) best = e;
  return best ? { seq: best.seq!, hash: best.hash ?? '' } : { seq: 0, hash: '' };
}

/** Post a draft: validate, then seal it onto the chain. */
export function postEntry(b: Books, id: string, by?: string, now = Date.now()): Result<Books> {
  const e = b.entries.find(x => x.id === id);
  if (!e) return fail('No such entry.');
  if (e.status === 'posted') return fail('Already posted.');
  const errs = validateEntry(b, e);
  if (errs.length) return fail(errs.join(' '));
  const head = chainHead(b);
  const sealed: JournalEntry = { ...e, status: 'posted', seq: head.seq + 1, postedAt: now, prevHash: head.hash, ...(by ? { postedBy: by } : {}) };
  sealed.hash = entryHash(sealed);
  return ok({ ...b, entries: b.entries.map(x => (x.id === id ? sealed : x)) });
}

/** Create and post an entry in one step (feeds, schedules, reversals). */
export function postNew(b: Books, e: Omit<JournalEntry, 'id' | 'status'> & { id?: string }, by?: string, now = Date.now()): Result<Books> {
  const id = e.id ?? newBooksId('je');
  const s = saveDraft(b, { ...e, id, status: 'draft', createdAt: e.createdAt ?? now, ...(by ? { createdBy: by } : {}) } as JournalEntry);
  if (!s.ok) return s;
  return postEntry(s.value, id, by, now);
}

/** Reverse a posted entry with an equal and opposite one (the only way to correct posted books). */
export function reverseEntry(b: Books, id: string, date: string, by?: string, now = Date.now()): Result<Books> {
  const e = b.entries.find(x => x.id === id);
  if (!e || e.status !== 'posted') return fail('Only a posted entry can be reversed.');
  if (b.entries.some(x => x.reverses === id && x.status === 'posted')) return fail('This entry is already reversed.');
  const lines: JournalLine[] = e.lines.map(l => ({ ...l, id: newBooksId('jl'), debit: l.credit, credit: l.debit }));
  return postNew(b, { date, memo: `Reversal of: ${e.memo}`, ref: e.ref, lines, reverses: id }, by, now);
}

// ── Period close ─────────────────────────────────────────────────────────────

export function closePeriod(b: Books, through: string, by?: string, now = Date.now()): Result<Books> {
  if (!ISO_DATE.test(through)) return fail('Enter the last day of the period (yyyy-mm-dd).');
  const cur = closedThrough(b);
  if (cur && through <= cur) return fail(`Already closed through ${cur}.`);
  const drafts = b.entries.filter(e => e.status === 'draft' && e.date <= through);
  if (drafts.length) return fail(`${drafts.length} draft entr${drafts.length === 1 ? 'y is' : 'ies are'} dated in that period. Post or delete ${drafts.length === 1 ? 'it' : 'them'} first.`);
  return ok({ ...b, closes: [...b.closes, { id: newBooksId('close'), through, at: now, ...(by ? { by } : {}) }] });
}

/** Reopen the most recent close (an owner's decision; the reopening itself is visible in history). */
export function reopenLastPeriod(b: Books): Result<Books> {
  if (!b.closes.length) return fail('No closed periods.');
  const last = b.closes.reduce((m, c) => (c.through > m.through ? c : m));
  return ok({ ...b, closes: b.closes.filter(c => c.id !== last.id) });
}

// ── Audit ────────────────────────────────────────────────────────────────────

export interface ChainReport {
  ok: boolean;
  posted: number;
  /** Entries whose content no longer matches their seal. */
  altered: string[];
  /** Entries whose link to the previous seal is broken (removed or reordered entries). */
  broken: string[];
  /** Entries posted at the same moment by two people (both valid; noted, not an error). */
  concurrent: string[];
  head: string;
}

export function verifyChain(b: Books): ChainReport {
  const posted = b.entries.filter(e => e.status === 'posted').sort((x, y) => (x.seq ?? 0) - (y.seq ?? 0) || (x.postedAt ?? 0) - (y.postedAt ?? 0) || x.id.localeCompare(y.id));
  const altered: string[] = [], broken: string[] = [], concurrent: string[] = [];
  const hashesAtSeq = new Map<number, string[]>();
  for (const e of posted) {
    if (!e.hash || entryHash(e) !== e.hash) altered.push(e.id);
    const list = hashesAtSeq.get(e.seq ?? 0) ?? []; list.push(e.hash ?? ''); hashesAtSeq.set(e.seq ?? 0, list);
  }
  for (const e of posted) {
    const seq = e.seq ?? 0;
    if ((hashesAtSeq.get(seq)?.length ?? 0) > 1) concurrent.push(e.id);
    if (seq <= 1) { if ((e.prevHash ?? '') !== '' && seq === 1) broken.push(e.id); continue; }
    const prev = hashesAtSeq.get(seq - 1);
    if (!prev || !prev.includes(e.prevHash ?? '')) broken.push(e.id);
  }
  return { ok: !altered.length && !broken.length, posted: posted.length, altered, broken, concurrent, head: posted.length ? posted[posted.length - 1].hash ?? '' : '' };
}

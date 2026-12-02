// elevateAdapter — Elevate Books (an organization's real ledger: services/acctService.ts) seen
// through the Tela statement engine. Pure: takes the loaded snapshot, returns read-only Books.
//
// An organization keeps ONE set of books, in Elevate: Stripe gifts, fees, refunds and payouts post
// there automatically, bank lines are matched there, budgets and spending approvals live there.
// A Tela Grid linked to the org reads those journals live, so its statements (TRIAL.BALANCE,
// STATEMENT.ACTIVITIES, …) report the org's actual books, never a copy that could drift.
//
// Elevate amounts are dollars to the cent; Books uses integer minor units. Donor restriction comes
// from the line's giving fund (as in Elevate's own reports); net-asset accounts carry their class.

/** The fields of Elevate's records this adapter reads (types.ts AcctAccount, AcctJournal, GivingFund). */
export interface ElevateAccount {
  id: string; code: string; name: string; type: 'ASSET' | 'LIABILITY' | 'NET_ASSET' | 'REVENUE' | 'EXPENSE';
  subtype?: string; systemKey?: string; parentId?: string; active?: boolean;
}
export interface ElevateJournal {
  id: string; date: string; memo: string; status?: string; reversalOf?: string;
  lines: { accountId: string; debit: number; credit: number; fundId?: string; memo?: string }[];
  source?: { kind: string; id?: string }; createdBy?: string; createdAt?: number;
}
export interface ElevateFund { id: string; name: string; restricted?: boolean }
import type { Account, AccountSubtype, AccountType, Books, BooksKind, JournalEntry } from './model';
import { canonicalJson, sha256Hex } from './sha256';

export interface ElevateSnapshot {
  accounts: ElevateAccount[];
  journals: ElevateJournal[];
  loadedAt: number;
  errors?: string[];
}

export interface ElevateOrgInfo {
  id: string;
  name: string;
  kind?: BooksKind;
  funds?: ElevateFund[];
  fiscalYearStartMonth?: number;
  currency?: string;
}

const TYPE: Record<ElevateAccount['type'], AccountType> = { ASSET: 'asset', LIABILITY: 'liability', NET_ASSET: 'equity', REVENUE: 'income', EXPENSE: 'expense' };

function subtypeOf(a: ElevateAccount): AccountSubtype | undefined {
  const s = (a.subtype || '').toLowerCase();
  if (a.type === 'ASSET') {
    if (s === 'cash' || a.systemKey === 'CASH_OPERATING') return 'cash';
    if (s === 'receivable' || a.systemKey === 'ACCOUNTS_RECEIVABLE') return 'receivable';
    if (s === 'fixed') return 'fixed_asset';
    if (s.includes('depreciation')) return 'accumulated_depreciation';
    return 'current_asset'; // Stripe clearing, undeposited funds, prepaid…
  }
  if (a.type === 'LIABILITY') {
    if (a.systemKey === 'ACCOUNTS_PAYABLE') return 'payable';
    return /mortgage|loan|long/.test(s + a.name.toLowerCase()) ? 'long_term_liability' : 'current_liability';
  }
  if (a.type === 'NET_ASSET') return 'net_assets';
  if (a.type === 'REVENUE') return s === 'giving' || a.systemKey === 'CONTRIBUTIONS' ? 'contributions' : 'revenue';
  if (/depreciation/i.test(a.name)) return 'depreciation_expense';
  return 'expense';
}

const cents = (dollars: number) => Math.round((Number(dollars) || 0) * 100);

/** Read-only Books over an organization's Elevate ledger. */
export function booksFromElevate(snap: ElevateSnapshot, org: ElevateOrgInfo): Books {
  const restrictedFunds = new Set((org.funds ?? []).filter(f => f.restricted).map(f => f.id));
  const fundName = new Map((org.funds ?? []).map(f => [f.id, f.name]));
  const accounts: Account[] = snap.accounts.map(a => ({
    id: a.id, number: a.code, name: a.name, type: TYPE[a.type] ?? 'asset', subtype: subtypeOf(a),
    ...(a.parentId ? { parent: a.parentId } : {}),
    ...(a.type === 'NET_ASSET' && (a.subtype || '').toLowerCase() === 'restricted' ? { restricted: true } : {}),
    ...(a.active === false ? { inactive: true } : {}),
  })).sort((x, y) => x.number.localeCompare(y.number, undefined, { numeric: true }));

  // Reversed journals stay in: their reversal is its own posted journal, so the pair nets to zero
  // exactly as in Elevate's reports.
  const entries: JournalEntry[] = snap.journals.map((j, i) => ({
    id: j.id, date: j.date, memo: j.memo, status: 'posted',
    lines: j.lines.map((l, k) => ({
      id: `${j.id}:${k}`, account: l.accountId, debit: cents(l.debit), credit: cents(l.credit),
      ...(l.memo ? { memo: l.memo } : {}),
      ...(l.fundId ? { fund: fundName.get(l.fundId) ?? l.fundId, restricted: restrictedFunds.has(l.fundId) } : {}),
    })),
    ...(j.reversalOf ? { reverses: j.reversalOf } : {}),
    source: { kind: j.source?.kind ?? 'MANUAL', id: j.source?.id ?? j.id },
    createdAt: j.createdAt, postedAt: j.createdAt, postedBy: j.createdBy, seq: i + 1,
  }));

  // A fingerprint of exactly what these statements were computed from: quote it with a report and
  // anyone with access can confirm later that the books said the same thing.
  const fingerprint = sha256Hex(canonicalJson(snap.journals.map(j => ({ id: j.id, date: j.date, status: j.status, lines: j.lines.map(l => [l.accountId, l.debit, l.credit, l.fundId ?? null]) }))));

  return {
    version: 1,
    entity: { name: org.name, kind: org.kind ?? 'church', currency: (org.currency ?? 'USD').toUpperCase(), fiscalYearStartMonth: org.fiscalYearStartMonth || 1 },
    accounts, entries, closes: [],
    source: { kind: 'elevate', orgId: org.id, orgName: org.name, loadedAt: snap.loadedAt, journals: snap.journals.length, fingerprint, ...(snap.errors?.length ? { errors: snap.errors } : {}) },
  };
}

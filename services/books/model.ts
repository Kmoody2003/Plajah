// Books — the accounting ledger a Tela Grid workbook can carry (Workbook.books).
//
// Plain JSON, Firestore-safe (no arrays inside arrays). Amounts are integer minor units (cents) of
// the books' currency, so totals never drift. Accounts and entries are id-keyed lists, so two
// people adding entries at once both keep them when co-editing merges.
//
// Rules the ledger enforces (ledger.ts): every entry balances (debits = credits) before it can be
// posted; posted entries are never edited (a correction is a reversing entry); nothing posts into a
// closed period; every posted entry is sealed into a SHA-256 chain so later tampering shows.
// Ledgers record money; they never hold or move it.

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';

/** Finer grouping for statements (cash flow, current vs long-term). */
export type AccountSubtype =
  | 'cash' | 'receivable' | 'current_asset' | 'fixed_asset' | 'accumulated_depreciation' | 'other_asset'
  | 'payable' | 'current_liability' | 'long_term_liability'
  | 'equity' | 'net_assets'
  | 'revenue' | 'contributions' | 'other_income'
  | 'cost_of_sales' | 'expense' | 'payroll' | 'depreciation_expense' | 'other_expense';

export interface Account {
  id: string;
  /** Chart number ("1000"), unique. */
  number: string;
  name: string;
  type: AccountType;
  subtype?: AccountSubtype;
  /** Roll-up parent account id. */
  parent?: string;
  /**
   * Nonprofits: money in this account carries a donor restriction by default (building fund,
   * designated gifts), and for net-asset accounts, which class it is.
   */
  restricted?: boolean;
  /** Tax-form line this account maps to (e.g. "990:Part VIII 1e"), for preparation reports. */
  taxLine?: string;
  inactive?: boolean;
  description?: string;
}

export interface JournalLine {
  id: string;
  account: string;
  /** Minor units; exactly one of debit/credit is > 0. */
  debit: number;
  credit: number;
  memo?: string;
  /** Overrides the account's donor-restriction default (nonprofits). */
  restricted?: boolean;
  /** Fund, class or department tag for reports. */
  fund?: string;
  /** Film production books (services/film): the cost-report account ("2700"), phase and purchase order.
   *  A reporting dimension on top of the chart, never an account itself. Sealed with the line when set. */
  film?: { acct: string; phase: 'DEV' | 'PREP' | 'SHOOT' | 'POST' | 'DIST'; po?: string };
}

export type EntryStatus = 'draft' | 'posted';

export interface JournalEntry {
  id: string;
  /** ISO date (yyyy-mm-dd). */
  date: string;
  memo: string;
  /** Check number, receipt id, invoice… */
  ref?: string;
  lines: JournalLine[];
  status: EntryStatus;
  /** When this entry reverses another, that entry's id. */
  reverses?: string;
  /** Where it came from when a platform feed wrote it (Store order, payout, gift…). */
  source?: { kind: string; id: string };
  createdBy?: string;
  createdAt?: number;
  // Seal (set on posting):
  seq?: number;
  postedAt?: number;
  postedBy?: string;
  prevHash?: string;
  hash?: string;
}

export interface PeriodClose {
  id: string;
  /** Everything dated on or before this ISO date is closed. */
  through: string;
  by?: string;
  at: number;
}

export type BooksKind = 'business' | 'nonprofit' | 'church' | 'creator' | 'film';

export interface Books {
  version: 1;
  entity: {
    name: string;
    kind: BooksKind;
    /** ISO 4217 code; all amounts are minor units of this currency. */
    currency: string;
    /** Month (1-12) the fiscal year starts. */
    fiscalYearStartMonth: number;
  };
  accounts: Account[];
  entries: JournalEntry[];
  closes: PeriodClose[];
  /**
   * Present when these Books are a live, read-only view of an organization's Elevate ledger
   * (elevateAdapter.ts). Never stored in a workbook: the workbook keeps only Workbook.booksLink.
   */
  source?: { kind: 'elevate'; orgId: string; orgName: string; loadedAt: number; journals: number; fingerprint: string; errors?: string[] }
    | { kind: 'film'; productionId: string; title: string; loadedAt: number; journals: number; fingerprint: string; errors?: string[] };
}

/** A workbook's link to books kept elsewhere (no figures are stored in the document): an organization's
 *  Elevate Books, or a film production's books (services/film). */
export type BooksLink = { kind: 'elevate'; orgId: string; orgName?: string } | { kind: 'film'; productionId: string; title?: string };
/** Registry key for a link: an org id as before, or "film:<productionId>". */
export const booksLinkKey = (l: BooksLink): string => (l.kind === 'film' ? `film:${l.productionId}` : l.orgId);
export const booksLinkName = (l: BooksLink): string | undefined => (l.kind === 'film' ? l.title : l.orgName);

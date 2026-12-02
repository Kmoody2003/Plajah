// Film Production Books — pure types (docs/film-production-books.md §8).
// All money is integer CENTS. No Firebase/React imports: server, client, lab and tests share this.

export type Phase = 'DEV' | 'PREP' | 'SHOOT' | 'POST' | 'DIST';
export const PHASES: { id: Phase; label: string }[] = [
  { id: 'DEV', label: 'Development' }, { id: 'PREP', label: 'Pre-production' }, { id: 'SHOOT', label: 'Production' },
  { id: 'POST', label: 'Post-production' }, { id: 'DIST', label: 'Distribution' },
];

export type Series = 1000 | 2000 | 3000 | 4000 | 5000;
export const SERIES: { id: Series; label: string; short: string; atl: boolean }[] = [
  { id: 1000, label: 'Above-the-line', short: 'ATL', atl: true },
  { id: 2000, label: 'Production', short: 'Production', atl: false },
  { id: 3000, label: 'Post-production', short: 'Post', atl: false },
  { id: 4000, label: 'Other', short: 'Other', atl: false },
  { id: 5000, label: 'Distribution & marketing', short: 'Distribution', atl: false },
];

export interface FilmAccount {
  code: string;            // "2700"
  name: string;
  series: Series;
  /** Counts toward a state incentive's qualified spend by default (F5 estimator). */
  qualifies?: boolean;
  /** Labour account: lines here normally carry a fringe set. */
  labour?: boolean;
}

export interface FringePart { name: string; pct: number; /** Wage base per line (one line = one person/role). */ capCents?: number }
export interface FringeSet { id: string; name: string; parts: FringePart[] }

export type Unit = 'day' | 'week' | 'flat' | 'allow' | 'hour' | 'month';
export interface BudgetLine {
  id: string; acct: string; desc: string;
  qty: number; unit: Unit; rateCents: number; x: number;
  fringeSetId?: string; phase: Phase; dept?: string; notes?: string;
  /** Qty driven by a global (e.g. "shootDays"); when set, qty = globals[qtyGlobal]. */
  qtyGlobal?: string;
}

export interface BudgetVersion {
  id: string; name: string; status: 'DRAFT' | 'LOCKED';
  lines: BudgetLine[]; fringeSets: FringeSet[];
  contingencyPct: number;  /** Base for contingency: below-the-line (2000–4000, default) or all direct cost. */
  contingencyBase: 'BTL' | 'DIRECT';
  bondPct: number;
  globals: Record<string, number>;
}

export interface Production {
  id: string; title: string; format: 'FEATURE' | 'SHORT' | 'DOC' | 'EPISODIC' | 'COMMERCIAL';
  state?: string; currency: 'USD';
  chart: FilmAccount[];
  budget: BudgetVersion;   // the locked/current version the cost report compares against
}

/** A cost the cost report sees. In the app these are derived from tagged journal lines + POs; in the lab they are entered. */
export interface SpendEntry {
  id: string; date: string; acct: string; phase: Phase; amountCents: number;
  kind: 'ACTUAL' | 'PO';
  vendor?: string; memo?: string;
  /** ACTUAL: the PO this invoice is applied against (relieves the commitment). */
  poId?: string;
  /** PO: closed POs release their unspent remainder. */
  poClosed?: boolean;
  journalId?: string;
}

/** Logged budget move (e.g. contingency → account). Never a silent edit of the locked budget. */
export interface BudgetTransfer { id: string; date: string; from: string; to: string; amountCents: number; memo?: string }

export interface CostReportRow {
  acct: string; name: string; series: Series | 'FEE';
  budget: number;          // original locked budget (incl. fringes)
  transfers: number;       // net transfers in/out
  revised: number;         // budget + transfers
  actualPeriod: number; actualToDate: number; committed: number; costToDate: number;
  etc: number; etcAuto: boolean; efc: number; variance: number; pctSpent: number;
}

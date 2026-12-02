// Cost report (spec §3): budget vs actual vs committed vs estimate-to-complete, per account,
// rolled up to series and the negative-cost total. Pure: recompute on every change.

import type { BudgetTransfer, CostReportRow, Production, Series, SpendEntry } from './model';
import { SERIES } from './model';
import { accountTotals, topSheet } from './budget';

export const CONTINGENCY = 'CONT';
export const BOND = 'BOND';

export interface CostReportInput {
  production: Production;
  spend: SpendEntry[];
  transfers?: BudgetTransfer[];
  /** Accountant-entered ETC per account (cents). Missing = auto (max(0, revised − cost to date)). */
  etc?: Record<string, number>;
  /** Reporting period for the "this period" column (inclusive ISO dates). */
  period?: { from: string; to: string };
  /** Only spend dated on or before this day counts (cost report "as of"). */
  asOf?: string;
}

export interface CostReportTotals extends Omit<CostReportRow, 'acct' | 'name' | 'series' | 'etcAuto'> { label: string }
export interface CostReport {
  rows: CostReportRow[];
  series: (CostReportTotals & { id: Series })[];
  fees: CostReportTotals;        // contingency + bond
  negativeCost: CostReportTotals;  // 1000–4000 + fees
  distribution: CostReportTotals;  // 5000
  /** Open POs with what is still committed on each. */
  openPOs: { id: string; acct: string; vendor?: string; amount: number; applied: number; open: number }[];
  warnings: string[];
}

const pct = (part: number, whole: number) => (whole > 0 ? part / whole : part > 0 ? Infinity : 0);

function finish(r: Omit<CostReportRow, 'costToDate' | 'efc' | 'variance' | 'pctSpent' | 'etc' | 'etcAuto' | 'revised'>, etcOverride?: number): CostReportRow {
  const revised = r.budget + r.transfers;
  const costToDate = r.actualToDate + r.committed;
  const etcAuto = etcOverride == null;
  const etc = etcAuto ? Math.max(0, revised - costToDate) : Math.max(0, Math.round(etcOverride));
  const efc = costToDate + etc;
  return { ...r, revised, costToDate, etc, etcAuto, efc, variance: revised - efc, pctSpent: pct(costToDate, revised) };
}

function rollup(label: string, rows: CostReportRow[]): CostReportTotals {
  const s = (k: keyof CostReportRow) => rows.reduce((x, r) => x + (r[k] as number), 0);
  const revised = s('revised'), costToDate = s('costToDate');
  return {
    label, budget: s('budget'), transfers: s('transfers'), revised, actualPeriod: s('actualPeriod'), actualToDate: s('actualToDate'),
    committed: s('committed'), costToDate, etc: s('etc'), efc: s('efc'), variance: s('variance'), pctSpent: pct(costToDate, revised),
  };
}

export function costReport(input: CostReportInput): CostReport {
  const { production: p, transfers = [], etc = {}, period, asOf } = input;
  const spend = asOf ? input.spend.filter(e => e.date <= asOf) : input.spend;
  const warnings: string[] = [];
  const known = new Set(p.chart.map(a => a.code));
  const budgetBy = new Map(accountTotals(p.budget, p.chart).map(t => [t.acct, t]));
  const top = topSheet(p.budget, p.chart);

  const tIn = new Map<string, number>();
  for (const t of transfers) {
    tIn.set(t.from, (tIn.get(t.from) || 0) - t.amountCents);
    tIn.set(t.to, (tIn.get(t.to) || 0) + t.amountCents);
  }

  const pos = spend.filter(e => e.kind === 'PO');
  const applied = new Map<string, number>();
  const actualTo = new Map<string, number>(), actualPer = new Map<string, number>();
  for (const e of spend) {
    if (e.kind !== 'ACTUAL') continue;
    if (!known.has(e.acct)) warnings.push(`Spend ${e.id} is coded to unknown account ${e.acct}.`);
    actualTo.set(e.acct, (actualTo.get(e.acct) || 0) + e.amountCents);
    if (period && e.date >= period.from && e.date <= period.to) actualPer.set(e.acct, (actualPer.get(e.acct) || 0) + e.amountCents);
    if (e.poId) applied.set(e.poId, (applied.get(e.poId) || 0) + e.amountCents);
  }
  const committedBy = new Map<string, number>();
  const openPOs: CostReport['openPOs'] = [];
  for (const po of pos) {
    const used = applied.get(po.id) || 0;
    if (used > po.amountCents) warnings.push(`PO ${po.id}${po.vendor ? ' (' + po.vendor + ')' : ''} is over by $${((used - po.amountCents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} — needs re-approval.`);
    const open = po.poClosed ? 0 : Math.max(0, po.amountCents - used);
    if (open > 0) { committedBy.set(po.acct, (committedBy.get(po.acct) || 0) + open); openPOs.push({ id: po.id, acct: po.acct, vendor: po.vendor, amount: po.amountCents, applied: used, open }); }
  }

  const codes = new Set<string>([...budgetBy.keys()].filter(c => (budgetBy.get(c)!.total > 0)));
  for (const m of [actualTo, committedBy, tIn]) for (const c of m.keys()) if (c !== CONTINGENCY && c !== BOND) codes.add(c);
  for (const c of Object.keys(etc)) if (c !== CONTINGENCY && c !== BOND) codes.add(c);

  const rows: CostReportRow[] = [...codes].sort().map(code => {
    const b = budgetBy.get(code);
    const a = p.chart.find(x => x.code === code);
    return finish({
      acct: code, name: a?.name || b?.name || `Unmapped ${code}`, series: a?.series || b?.series || 4000,
      budget: b?.total || 0, transfers: tIn.get(code) || 0,
      actualPeriod: actualPer.get(code) || 0, actualToDate: actualTo.get(code) || 0, committed: committedBy.get(code) || 0,
    }, etc[code]);
  });

  // Contingency + bond are fee rows: no direct spend, only transfers out. Their ETC defaults to what is left.
  const fee = (acct: string, name: string, budget: number) => finish({ acct, name, series: 'FEE', budget, transfers: tIn.get(acct) || 0, actualPeriod: 0, actualToDate: 0, committed: 0 }, etc[acct]);
  const feeRows = [fee(CONTINGENCY, `Contingency (${p.budget.contingencyPct}% of ${p.budget.contingencyBase === 'DIRECT' ? 'direct cost' : 'below-the-line'})`, top.contingency)];
  if (top.bond > 0 || tIn.get(BOND)) feeRows.push(fee(BOND, `Completion bond (${p.budget.bondPct}%)`, top.bond));
  const fr = feeRows.find(r => r.acct === CONTINGENCY)!;
  if (fr.revised < 0) warnings.push('Contingency is overdrawn by transfers.');

  const series = SERIES.map(s => ({ id: s.id, ...rollup(s.label, rows.filter(r => r.series === s.id)) }));
  const negRows = [...rows.filter(r => r.series !== 5000), ...feeRows];
  return {
    rows: [...rows, ...feeRows], series, fees: rollup('Contingency & fees', feeRows),
    negativeCost: rollup('Total negative cost', negRows), distribution: rollup('Distribution & marketing', rows.filter(r => r.series === 5000)),
    openPOs, warnings,
  };
}

/** What an approver sees: the account after this spend (spec §4.5). */
export function spendImpact(report: CostReport, acct: string, amountCents: number) {
  const r = report.rows.find(x => x.acct === acct);
  const revised = r?.revised || 0, ctd = (r?.costToDate || 0) + amountCents;
  const etc = r && !r.etcAuto ? Math.max(0, r.etc - amountCents) : Math.max(0, revised - ctd);
  const efc = ctd + etc;
  return { revised, costToDate: ctd, efc, variance: revised - efc, overBudget: efc > revised };
}

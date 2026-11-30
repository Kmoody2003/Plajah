// Budget math: line totals, fringes (with per-line wage-base caps), account totals, top sheet.
// Integer cents throughout; every rounding happens once per line/part so totals are reproducible.

import type { BudgetLine, BudgetVersion, FilmAccount, FringeSet, Phase, Series } from './model';
import { SERIES } from './model';

export const pctOf = (cents: number, pct: number) => Math.round(cents * pct / 100);

export function lineQty(l: BudgetLine, globals: Record<string, number>): number {
  return l.qtyGlobal && Number.isFinite(globals[l.qtyGlobal]) ? globals[l.qtyGlobal] : l.qty;
}
export function lineSubtotal(l: BudgetLine, globals: Record<string, number> = {}): number {
  return Math.round(lineQty(l, globals) * l.rateCents * (l.x || 0));
}
export function lineFringe(l: BudgetLine, sets: FringeSet[], globals: Record<string, number> = {}): number {
  const set = l.fringeSetId ? sets.find(s => s.id === l.fringeSetId) : undefined;
  if (!set) return 0;
  const base = lineSubtotal(l, globals);
  return set.parts.reduce((s, p) => s + pctOf(p.capCents != null ? Math.min(base, p.capCents) : base, p.pct), 0);
}
export const lineTotal = (l: BudgetLine, sets: FringeSet[], g: Record<string, number> = {}) => lineSubtotal(l, g) + lineFringe(l, sets, g);

export interface AccountTotal { acct: string; name: string; series: Series; subtotal: number; fringe: number; total: number; lines: number }

export function accountTotals(b: BudgetVersion, chart: FilmAccount[]): AccountTotal[] {
  const by = new Map<string, AccountTotal>();
  for (const a of chart) by.set(a.code, { acct: a.code, name: a.name, series: a.series, subtotal: 0, fringe: 0, total: 0, lines: 0 });
  for (const l of b.lines) {
    let t = by.get(l.acct);
    if (!t) { t = { acct: l.acct, name: `Unmapped ${l.acct}`, series: (Math.floor(Number(l.acct) / 1000) * 1000 || 4000) as Series, subtotal: 0, fringe: 0, total: 0, lines: 0 }; by.set(l.acct, t); }
    const sub = lineSubtotal(l, b.globals), fr = lineFringe(l, b.fringeSets, b.globals);
    t.subtotal += sub; t.fringe += fr; t.total += sub + fr; t.lines++;
  }
  return [...by.values()].sort((a, c) => a.acct.localeCompare(c.acct));
}

export interface TopSheet {
  series: { id: Series; label: string; total: number; fringe: number }[];
  atl: number; btl: number; direct: number;
  contingencyBase: number; contingency: number; bond: number; grand: number;
  distribution: number;
  byPhase: Record<Phase, number>;
  fringeTotal: number;
}

export function topSheet(b: BudgetVersion, chart: FilmAccount[]): TopSheet {
  const totals = accountTotals(b, chart);
  const series = SERIES.map(s => {
    const rows = totals.filter(t => t.series === s.id);
    return { id: s.id, label: s.label, total: rows.reduce((x, r) => x + r.total, 0), fringe: rows.reduce((x, r) => x + r.fringe, 0) };
  });
  const sum = (ids: Series[]) => series.filter(s => ids.includes(s.id)).reduce((x, s) => x + s.total, 0);
  const atl = sum([1000]), btl = sum([2000, 3000, 4000]), direct = atl + btl;
  const contingencyBase = b.contingencyBase === 'DIRECT' ? direct : btl;
  const contingency = pctOf(contingencyBase, b.contingencyPct || 0);
  const bond = pctOf(direct, b.bondPct || 0);
  const byPhase = { DEV: 0, PREP: 0, SHOOT: 0, POST: 0, DIST: 0 } as Record<Phase, number>;
  for (const l of b.lines) byPhase[l.phase] += lineTotal(l, b.fringeSets, b.globals);
  return {
    series, atl, btl, direct, contingencyBase, contingency, bond, grand: direct + contingency + bond,
    distribution: sum([5000]), byPhase, fringeTotal: series.reduce((x, s) => x + s.fringe, 0),
  };
}

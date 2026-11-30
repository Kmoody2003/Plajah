// Example data for the lab and tests: a fictional ~$1.2M independent feature, 24 shoot days.
// Not a real production; amounts are illustrative only.

import type { BudgetLine, BudgetTransfer, Phase, Production, SpendEntry, Unit } from './model';
import { PLAJAH_FEATURE_CHART, SUGGESTED_FRINGES } from './chart';

let n = 0;
const L = (acct: string, desc: string, qty: number, unit: Unit, rate: number, phase: Phase, extra: Partial<BudgetLine> = {}): BudgetLine =>
  ({ id: `bl${++n}`, acct, desc, qty, unit, rateCents: Math.round(rate * 100), x: 1, phase, ...extra });
const crew = (acct: string, desc: string, weeks: number, rate: number, phase: Phase = 'SHOOT', extra: Partial<BudgetLine> = {}) =>
  L(acct, desc, weeks, 'week', rate, phase, { fringeSetId: 'nonunion', ...extra });

export function sampleProduction(): Production {
  n = 0;
  const lines: BudgetLine[] = [
    L('1100', 'Screenplay rights option + purchase', 1, 'flat', 25_000, 'DEV'),
    L('1200', 'Writer — rewrite + polish', 1, 'flat', 30_000, 'DEV', { fringeSetId: 'loanout' }),
    L('1300', 'Producer fee', 1, 'flat', 45_000, 'PREP', { fringeSetId: 'loanout' }),
    L('1300', 'Line producer', 14, 'week', 2_500, 'PREP', { fringeSetId: 'nonunion' }),
    L('1400', 'Director fee', 1, 'flat', 60_000, 'PREP', { fringeSetId: 'loanout' }),
    L('1500', 'Lead — "Mara"', 1, 'flat', 75_000, 'SHOOT', { fringeSetId: 'cast' }),
    L('1500', 'Lead — "Eli"', 1, 'flat', 50_000, 'SHOOT', { fringeSetId: 'cast' }),
    L('1600', 'Supporting cast (6)', 6, 'week', 3_200, 'SHOOT', { fringeSetId: 'cast', x: 2 }),
    L('1600', 'Day players', 18, 'day', 1_100, 'SHOOT', { fringeSetId: 'cast' }),
    L('1800', 'Cast travel + housing', 1, 'allow', 18_000, 'SHOOT'),
    crew('2000', '1st AD', 6, 3_000), crew('2000', '2nd AD', 5, 2_000), crew('2000', 'Production coordinator', 9, 1_600, 'PREP'),
    crew('2000', 'Production assistants (4)', 5, 900, 'SHOOT', { x: 4 }),
    L('2100', 'Background', 24, 'day', 1_200, 'SHOOT', { qtyGlobal: 'shootDays' }),
    crew('2200', 'Production designer', 9, 2_400, 'PREP'), crew('2200', 'Art director', 7, 1_800, 'PREP'),
    L('2300', 'Builds — cabin interior + diner', 1, 'allow', 38_000, 'PREP'),
    L('2350', 'Dressing purchases + rentals', 1, 'allow', 16_000, 'SHOOT'),
    L('2400', 'Props', 1, 'allow', 9_000, 'SHOOT'),
    crew('2500', 'Costume designer', 7, 1_900, 'PREP'), L('2500', 'Wardrobe purchases + rentals', 1, 'allow', 14_000, 'SHOOT'),
    crew('2550', 'Key hair + makeup', 5, 1_800), L('2550', 'Kit rentals + supplies', 24, 'day', 75, 'SHOOT', { qtyGlobal: 'shootDays' }),
    L('2650', 'Picture vehicles', 1, 'allow', 7_500, 'SHOOT'),
    crew('2700', 'Director of photography', 6, 4_500), crew('2700', '1st AC', 5, 2_400), crew('2700', '2nd AC', 5, 1_800),
    L('2700', 'Camera package', 5, 'week', 9_500, 'SHOOT'),
    crew('2750', 'Sound mixer', 5, 2_600), L('2750', 'Sound package', 5, 'week', 1_500, 'SHOOT'),
    crew('2800', 'Gaffer + electric crew (3)', 5, 2_200, 'SHOOT', { x: 3 }), L('2800', 'Lighting package + generator', 5, 'week', 7_000, 'SHOOT'),
    crew('2850', 'Key grip + grip crew (3)', 5, 2_100, 'SHOOT', { x: 3 }), L('2850', 'Grip package', 5, 'week', 4_200, 'SHOOT'),
    L('2900', 'Location fees', 24, 'day', 1_400, 'SHOOT', { qtyGlobal: 'shootDays' }), crew('2900', 'Location manager', 8, 1_900, 'PREP'),
    L('2920', 'Vans, trucks, fuel', 5, 'week', 6_000, 'SHOOT'),
    L('2940', 'Catering (60 people)', 24, 'day', 1_650, 'SHOOT', { qtyGlobal: 'shootDays' }),
    L('2970', 'Crew housing (out-of-town)', 1, 'allow', 22_000, 'SHOOT'),
    crew('2980', 'DIT / data wrangler', 5, 2_000), L('2980', 'Drives + LTO', 1, 'allow', 4_500, 'SHOOT'),
    crew('3100', 'Editor', 16, 2_800, 'POST'), crew('3100', 'Assistant editor', 14, 1_400, 'POST'),
    L('3200', 'Edit suite + storage', 4, 'month', 2_200, 'POST'),
    L('3300', 'Composer package', 1, 'flat', 28_000, 'POST'), L('3300', 'Licensed songs (3)', 3, 'flat', 4_000, 'POST'),
    L('3400', 'Sound design + mix', 1, 'flat', 42_000, 'POST'),
    L('3500', 'VFX (cleanup, 40 shots)', 40, 'flat', 600, 'POST'),
    L('3600', 'Titles + credits', 1, 'flat', 6_000, 'POST'),
    L('3700', 'Color grade + conform', 1, 'flat', 24_000, 'POST'),
    L('3800', 'DCP + masters + QC', 1, 'flat', 12_000, 'POST'),
    L('4100', 'Production package + E&O', 1, 'flat', 24_000, 'PREP'),
    L('4200', 'Production counsel', 1, 'flat', 20_000, 'DEV'),
    L('4300', 'Production accountant + audit', 1, 'flat', 18_000, 'POST'),
    L('4400', 'Unit stills + EPK', 1, 'flat', 6_000, 'SHOOT'),
    L('4600', 'Permits, office, misc.', 1, 'allow', 9_000, 'PREP'),
    L('5100', 'Festival fees + travel', 1, 'allow', 15_000, 'DIST'),
    L('5200', 'Distributor deliverables', 1, 'allow', 18_000, 'DIST'),
  ];
  return {
    id: 'prodNorthbound', title: 'Northbound', format: 'FEATURE', state: 'MI', currency: 'USD',
    chart: PLAJAH_FEATURE_CHART,
    budget: {
      id: 'v1', name: 'Locked budget v1', status: 'LOCKED', lines, fringeSets: SUGGESTED_FRINGES.map(s => ({ ...s, parts: s.parts.map(p => ({ ...p })) })),
      contingencyPct: 10, contingencyBase: 'BTL', bondPct: 0, globals: { shootDays: 24, prepWeeks: 8, postWeeks: 16 },
    },
  };
}

/** Spend through the end of shoot week 2: actuals, open POs, one invoice over its PO. */
export function sampleSpend(): { spend: SpendEntry[]; transfers: BudgetTransfer[]; etc: Record<string, number> } {
  let k = 0;
  const A = (date: string, acct: string, amt: number, phase: Phase, vendor?: string, poId?: string): SpendEntry =>
    ({ id: `sp${++k}`, date, acct, phase, amountCents: Math.round(amt * 100), kind: 'ACTUAL', vendor, poId });
  const PO = (id: string, date: string, acct: string, amt: number, vendor: string, phase: Phase = 'SHOOT'): SpendEntry =>
    ({ id, date, acct, phase, amountCents: Math.round(amt * 100), kind: 'PO', vendor });
  const spend: SpendEntry[] = [
    A('2026-06-02', '1100', 25_000, 'DEV', 'Rights holder'),
    A('2026-06-20', '1200', 30_000, 'DEV', 'Writer loan-out'),
    A('2026-07-01', '4200', 12_500, 'DEV', 'Production counsel'),
    A('2026-08-03', '1300', 22_500, 'PREP', 'Producer loan-out'),
    A('2026-08-03', '1400', 30_000, 'PREP', 'Director loan-out'),
    A('2026-08-15', '4100', 24_000, 'PREP', 'Insurance broker'),
    PO('PO-101', '2026-08-20', '2700', 47_500, 'Camera rental house'),
    PO('PO-102', '2026-08-20', '2800', 35_000, 'Lighting rental house'),
    PO('PO-103', '2026-08-22', '2300', 38_000, 'Scenic shop', 'PREP'),
    PO('PO-104', '2026-08-25', '2940', 39_600, 'Caterer'),
    A('2026-09-05', '2300', 21_000, 'PREP', 'Scenic shop', 'PO-103'),
    A('2026-09-12', '2300', 19_400, 'PREP', 'Scenic shop', 'PO-103'),   // over PO by 2,400
    A('2026-09-18', '2700', 19_000, 'SHOOT', 'Camera rental house', 'PO-101'),
    A('2026-09-18', '2800', 14_000, 'SHOOT', 'Lighting rental house', 'PO-102'),
    A('2026-09-19', '2940', 19_800, 'SHOOT', 'Caterer', 'PO-104'),
    A('2026-09-19', '2000', 31_420, 'SHOOT', 'Payroll register wk 1–2'),
    A('2026-09-19', '2700', 21_800, 'SHOOT', 'Payroll register wk 1–2'),
    A('2026-09-19', '2900', 24_500, 'SHOOT', 'Location fees'),
    A('2026-09-19', '2970', 14_600, 'SHOOT', 'Crew housing'),
  ];
  const transfers: BudgetTransfer[] = [{ id: 'bt1', date: '2026-09-13', from: 'CONT', to: '2300', amountCents: 2_400_00, memo: 'Diner build overage' }];
  return { spend, transfers, etc: { '2900': 12_000_00 } };
}

// Plajah Feature Chart — Plajah's own chart, numbered in the common industry thousand-series convention
// (1000 above-the-line · 2000 production · 3000 post · 4000 other · 5000 distribution). Generic names only;
// productions coming from another budgeting app map their numbers onto these (spec §2.6).

import type { FilmAccount, FringeSet, Series } from './model';

const A = (code: string, name: string, extra: Partial<FilmAccount> = {}): FilmAccount =>
  ({ code, name, series: (Math.floor(Number(code) / 1000) * 1000) as Series, qualifies: true, ...extra });

export const PLAJAH_FEATURE_CHART: FilmAccount[] = [
  // 1000 — Above-the-line
  A('1100', 'Story & Rights', { qualifies: false }),
  A('1200', 'Writers', { labour: true }),
  A('1300', 'Producers', { labour: true }),
  A('1400', 'Director', { labour: true }),
  A('1500', 'Principal Cast', { labour: true }),
  A('1600', 'Supporting Cast & Day Players', { labour: true }),
  A('1700', 'Stunts (ATL)', { labour: true }),
  A('1800', 'ATL Travel & Living'),
  A('1900', 'ATL Fringes & Payroll Fees', { labour: true }),
  // 2000 — Production
  A('2000', 'Production Staff', { labour: true }),
  A('2100', 'Extras & Stand-ins', { labour: true }),
  A('2200', 'Art Department', { labour: true }),
  A('2300', 'Set Construction'),
  A('2350', 'Set Dressing'),
  A('2400', 'Property'),
  A('2500', 'Wardrobe'),
  A('2550', 'Hair & Makeup'),
  A('2600', 'Special Effects (Practical)'),
  A('2650', 'Picture Vehicles & Animals'),
  A('2700', 'Camera'),
  A('2750', 'Production Sound'),
  A('2800', 'Electric'),
  A('2850', 'Grip'),
  A('2900', 'Locations'),
  A('2920', 'Transportation'),
  A('2940', 'Catering & Craft Service'),
  A('2960', 'Studio & Stage Facilities'),
  A('2970', 'Production Travel & Living'),
  A('2980', 'Media & Data Management'),
  A('2990', 'Production Fringes & Payroll Fees', { labour: true }),
  // 3000 — Post-production
  A('3100', 'Editorial', { labour: true }),
  A('3200', 'Post-production Facilities'),
  A('3300', 'Music'),
  A('3400', 'Post-production Sound'),
  A('3500', 'Visual Effects'),
  A('3600', 'Titles & Graphics'),
  A('3700', 'Color & Picture Finishing'),
  A('3800', 'Deliverables & Masters'),
  A('3900', 'Post Fringes & Payroll Fees', { labour: true }),
  // 4000 — Other
  A('4100', 'Insurance', { qualifies: false }),
  A('4200', 'Legal', { qualifies: false }),
  A('4300', 'Accounting & Audit'),
  A('4400', 'Publicity & Stills'),
  A('4500', 'Financing Costs', { qualifies: false }),
  A('4600', 'General Expense'),
  A('4700', 'Office & Communications'),
  // 5000 — Distribution & marketing (outside negative cost)
  A('5100', 'Festivals & Markets', { qualifies: false }),
  A('5200', 'Sales & Distribution Deliverables', { qualifies: false }),
  A('5300', 'Marketing & Advertising', { qualifies: false }),
  A('5400', 'Distribution Fees & Expenses', { qualifies: false }),
];

/** Suggested fringe sets. Labelled as suggestions in the UI; productions enter their own state/union rates. */
export const SUGGESTED_FRINGES: FringeSet[] = [
  {
    id: 'nonunion', name: 'Non-union crew', parts: [
      { name: 'Employer FICA', pct: 7.65 },
      { name: 'FUTA', pct: 0.6, capCents: 7_000_00 },
      { name: 'State unemployment (enter your rate)', pct: 2.7, capCents: 9_500_00 },
      { name: "Workers' comp + payroll fee (enter)", pct: 4.0 },
    ],
  },
  {
    id: 'cast', name: 'Cast (enter union P&H)', parts: [
      { name: 'Employer FICA', pct: 7.65 },
      { name: 'FUTA', pct: 0.6, capCents: 7_000_00 },
      { name: 'Union pension & health (from your agreement)', pct: 0 },
      { name: "Workers' comp + payroll fee (enter)", pct: 4.0 },
    ],
  },
  { id: 'loanout', name: 'Loan-out / contractor (no fringe)', parts: [] },
];

export const accountOf = (chart: FilmAccount[], code: string) => chart.find(a => a.code === code);

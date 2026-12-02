// duesCore — membership dues for synagogues, masjids, temples and any congregation that bills members.
//
// Three models congregations actually use:
//  - FIXED: tiers by household type (Family, Individual, Young adult, Senior …);
//  - FAIR_SHARE: a percentage of household income with a floor and a cap (common in Reform/Conservative shuls);
//  - VOLUNTARY: "sustaining" or pay-what-you-can, with a suggested amount (the fastest-growing model).
// Every assignment can be reduced on request; the reason is never stored on the member-readable record.
// Payments are ordinary gifts to the dues fund, matched to the household for that dues year, so the
// ledger stays the single source of truth (no separate billing balance to drift).

export type DuesModel = 'FIXED' | 'FAIR_SHARE' | 'VOLUNTARY';
export type DuesSchedule = 'ANNUAL' | 'SEMIANNUAL' | 'QUARTERLY' | 'MONTHLY';

export interface DuesTier { key: string; label: string; amount: number }
export interface DuesPlan {
  model: DuesModel;
  /** Fund that dues are paid into (name must match a giving fund). */
  fundName: string;
  /** Month the dues year starts (1-12); synagogues often use July. */
  yearStartMonth: number;
  tiers?: DuesTier[];                   // FIXED
  fairSharePct?: number;                // FAIR_SHARE, e.g. 1.5 (= 1.5% of income)
  fairShareFloor?: number; fairShareCap?: number;
  suggested?: number;                   // VOLUNTARY
  schedules: DuesSchedule[];            // which schedules members may pick
  /** Extra line items billed with dues (security fee, building assessment, cemetery …). */
  addOns?: { key: string; label: string; amount: number; optional?: boolean }[];
}

/** One household's dues for one dues year (stored in chmsDues, ops DB). */
export interface DuesAssignment {
  id: string; orgId: string;
  householdId?: string; personId?: string;
  name: string;                         // household display name
  /** Plajah uids allowed to read this record (the household's linked members). */
  linkedUids?: string[];
  duesYear: number;                     // the calendar year the dues year starts in
  model: DuesModel;
  tierKey?: string;
  amount: number;                       // the household's commitment for the year
  addOns?: { key: string; label: string; amount: number }[];
  schedule: DuesSchedule;
  reduced?: boolean;                    // a confidential reduction was granted (no reason stored here)
  status: 'ACTIVE' | 'WAIVED' | 'CANCELLED';
  createdAt: number; updatedAt: number; updatedBy?: string;
}

export const SCHEDULE_LABEL: Record<DuesSchedule, string> = { ANNUAL: 'Once a year', SEMIANNUAL: 'Twice a year', QUARTERLY: 'Quarterly', MONTHLY: 'Monthly' };
const PER_YEAR: Record<DuesSchedule, number> = { ANNUAL: 1, SEMIANNUAL: 2, QUARTERLY: 4, MONTHLY: 12 };

export const round2 = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');

/** The dues year a date falls in (the calendar year the dues year started in). */
export function duesYearOf(iso: string, startMonth: number): number {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
  return m >= startMonth ? y : y - 1;
}
export function duesYearRange(duesYear: number, startMonth: number): { from: string; to: string; label: string } {
  const from = `${duesYear}-${pad(startMonth)}-01`;
  const end = new Date(Date.UTC(duesYear + 1, startMonth - 1, 0));
  const to = `${end.getUTCFullYear()}-${pad(end.getUTCMonth() + 1)}-${pad(end.getUTCDate())}`;
  return { from, to, label: startMonth === 1 ? String(duesYear) : `${duesYear}–${String(duesYear + 1).slice(2)}` };
}

/** Suggested commitment under the plan. `income` only for FAIR_SHARE; `tierKey` only for FIXED. */
export function suggestedDues(plan: DuesPlan, o: { tierKey?: string; income?: number }): number | null {
  if (plan.model === 'FIXED') return plan.tiers?.find(t => t.key === o.tierKey)?.amount ?? null;
  if (plan.model === 'VOLUNTARY') return plan.suggested ?? null;
  if (!plan.fairSharePct || !(o.income && o.income > 0)) return null;
  let v = (o.income * plan.fairSharePct) / 100;
  if (plan.fairShareFloor) v = Math.max(v, plan.fairShareFloor);
  if (plan.fairShareCap) v = Math.min(v, plan.fairShareCap);
  return Math.round(v);
}

export const assignmentTotal = (a: Pick<DuesAssignment, 'amount' | 'addOns'>): number =>
  round2(a.amount + (a.addOns || []).reduce((s, x) => s + x.amount, 0));

export interface Installment { n: number; due: string; amount: number }

/** Installments for the year; the last one absorbs rounding so they sum to the total exactly. */
export function installments(a: Pick<DuesAssignment, 'amount' | 'addOns' | 'schedule' | 'duesYear'>, startMonth: number): Installment[] {
  const total = assignmentTotal(a);
  const k = PER_YEAR[a.schedule];
  const each = Math.floor((total / k) * 100) / 100;
  const out: Installment[] = [];
  for (let i = 0; i < k; i++) {
    const monthIdx = startMonth - 1 + Math.round((12 / k) * i);
    const y = a.duesYear + Math.floor(monthIdx / 12), m = (monthIdx % 12) + 1;
    out.push({ n: i + 1, due: `${y}-${pad(m)}-01`, amount: i === k - 1 ? round2(total - each * (k - 1)) : each });
  }
  return out;
}

export interface DuesGift { householdId?: string; personId?: string; fundName: string; amount: number; date: string; status?: string }

export interface DuesStatus {
  total: number;          // commitment incl. add-ons
  paid: number;
  balance: number;        // never negative; overpayment shows in `credit`
  credit: number;
  dueToDate: number;      // what installments due by today add up to
  pastDue: number;        // dueToDate − paid, if positive
  nextDue?: Installment;
  state: 'PAID' | 'CURRENT' | 'PAST_DUE' | 'WAIVED';
}

/** Where a household stands, from its gifts to the dues fund inside the dues year. */
export function duesStatus(a: DuesAssignment, gifts: DuesGift[], plan: Pick<DuesPlan, 'fundName' | 'yearStartMonth'>, today: string): DuesStatus {
  const total = assignmentTotal(a);
  if (a.status === 'WAIVED') return { total, paid: 0, balance: 0, credit: 0, dueToDate: 0, pastDue: 0, state: 'WAIVED' };
  const r = duesYearRange(a.duesYear, plan.yearStartMonth);
  const fund = plan.fundName.trim().toLowerCase();
  const mine = gifts.filter(g => g.status !== 'VOID' && g.fundName.trim().toLowerCase() === fund && g.date >= r.from && g.date <= r.to &&
    ((a.householdId && g.householdId === a.householdId) || (a.personId && g.personId === a.personId)));
  const paid = round2(mine.reduce((s, g) => s + g.amount, 0));
  const inst = installments(a, plan.yearStartMonth);
  const dueToDate = round2(inst.filter(i => i.due <= today).reduce((s, i) => s + i.amount, 0));
  let cum = 0;
  const nextDue = inst.find(i => { cum = round2(cum + i.amount); return cum > paid; });
  const balance = round2(Math.max(0, total - paid));
  const pastDue = round2(Math.max(0, dueToDate - paid));
  return { total, paid, balance, credit: round2(Math.max(0, paid - total)), dueToDate, pastDue, nextDue, state: balance === 0 ? 'PAID' : pastDue > 0 ? 'PAST_DUE' : 'CURRENT' };
}

export interface DuesRollup { households: number; committed: number; paid: number; outstanding: number; pastDue: number; pastDueHouseholds: number; reduced: number; collectionRate: number }
export function duesRollup(rows: { a: DuesAssignment; s: DuesStatus }[]): DuesRollup {
  const act = rows.filter(r => r.a.status === 'ACTIVE');
  const committed = round2(act.reduce((s, r) => s + r.s.total, 0));
  const paid = round2(act.reduce((s, r) => s + Math.min(r.s.paid, r.s.total), 0));
  return {
    households: act.length, committed, paid, outstanding: round2(committed - paid),
    pastDue: round2(act.reduce((s, r) => s + r.s.pastDue, 0)), pastDueHouseholds: act.filter(r => r.s.state === 'PAST_DUE').length,
    reduced: act.filter(r => r.a.reduced).length, collectionRate: committed ? paid / committed : 0,
  };
}

export const DEFAULT_PLANS: Record<'synagogue' | 'masjid' | 'temple', DuesPlan> = {
  synagogue: { model: 'FAIR_SHARE', fundName: 'Annual Dues', yearStartMonth: 7, fairSharePct: 1.5, fairShareFloor: 360, fairShareCap: 5400, schedules: ['ANNUAL', 'QUARTERLY', 'MONTHLY'], tiers: [{ key: 'family', label: 'Family', amount: 2200 }, { key: 'individual', label: 'Individual', amount: 1200 }, { key: 'young', label: 'Under 35', amount: 360 }], addOns: [{ key: 'security', label: 'Security fee', amount: 180 }] },
  masjid: { model: 'FIXED', fundName: 'Masjid Operations (Sadaqah)', yearStartMonth: 1, tiers: [{ key: 'family', label: 'Family', amount: 360 }, { key: 'individual', label: 'Individual', amount: 180 }, { key: 'student', label: 'Student', amount: 60 }], schedules: ['ANNUAL', 'MONTHLY'] },
  temple: { model: 'VOLUNTARY', fundName: 'General Donation', yearStartMonth: 1, suggested: 501, schedules: ['ANNUAL', 'MONTHLY'] },
};

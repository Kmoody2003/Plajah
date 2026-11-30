// donorRetentionCore — Giver Care / Donor Retention: the numbers, the people behind them, and what to do next.
//
// What existing stacks get wrong, and what this engine does instead:
//  - Retention lives in a $100+/mo add-on or a consultant's spreadsheet  → it is computed from the ledger you
//    already keep, every time the page opens, with the formulas shown.
//  - Giving, attendance and serving sit in three tools that never line up → one engine reads all three, so a
//    family that stopped coming shows up BEFORE their giving stops (congregations' biggest blind spot).
//  - LYBUNT/SYBUNT are lists, not work                                    → every number turns into a move with
//    a reason, an owner and a one-tap "done", and done moves stay quiet for 60 days.
//  - Pastors see either every dollar or nothing                           → the care view carries no amounts at all.
//  - First gifts get a receipt, not a relationship                        → the 90-day second-gift window is tracked.
//  - Monthly gifts that fail just disappear                               → a missed monthly gift is flagged in days.
//
// Definitions follow the Fundraising Effectiveness Project (FEP), on rolling 12-month windows ending `asOf`:
//   retention = givers in the prior window who also gave in the current window ÷ givers in the prior window
//   new-giver retention = the same, for givers whose first-ever gift was in the prior window
//   recapture = givers who gave this window, not last window, but at some point before ÷ that lapsed pool
//   growth in giving = prior $ + upgrades − downgrades − lost + new + recaptured = current $
// Pure: no Firebase, no clock unless you pass one. Safe in the browser, on the server and in tests.

export type RetentionMode = 'faith' | 'nonprofit';
export type RetentionUnit = 'household' | 'person';

export interface RetentionGift {
  personId?: string; householdId?: string;
  /** Used when there is no personId (imported by name). Anonymous gifts are ignored (no one to retain). */
  giverName?: string; anonymous?: boolean;
  amount: number; date: string; // YYYY-MM-DD
  recurring?: boolean;          // part of a monthly/recurring schedule
  status?: string;              // 'VOID' gifts are ignored
}
export interface RetentionPerson { id: string; householdId?: string; name: string; status?: string; linkedUid?: string }
export interface RetentionAttendance { personId?: string; householdId?: string; date: string }
/** Last time a care move was completed for a giver key or person id, so done work stays quiet. */
export type RecentTouches = Record<string, number>;

export interface RetentionInput {
  gifts: RetentionGift[];
  asOf: string;
  unit?: RetentionUnit;
  mode?: RetentionMode;
  people?: RetentionPerson[];
  householdNames?: Record<string, string>;
  attendance?: RetentionAttendance[];
  /** Person ids currently serving / volunteering or in a group. */
  engagedPersonIds?: string[];
  /** Annual giving at or above this is "major" (default: the top 5% of givers, at least $1,000). */
  majorGift?: number;
  touches?: RecentTouches;
  /** ms epoch for "now" when checking touches (defaults to asOf at noon UTC). */
  nowMs?: number;
}

export type Segment =
  | 'FIRST_GIFT'        // first gift in the last 90 days, no second gift yet
  | 'NEW_RETAINED'      // first gift in the last 90 days and already gave again
  | 'RECURRING'         // monthly giver, on schedule
  | 'RECURRING_MISSED'  // monthly giver whose gift hasn't come for 40+ days
  | 'AT_RISK'           // active, but well past their own rhythm, or stopped attending
  | 'UPGRADED' | 'DOWNGRADED'
  | 'RECAPTURED'        // came back this year after a gap
  | 'LOYAL'             // gave in each of the last three 12-month windows
  | 'ACTIVE'
  | 'LAPSED'            // last gift 13–24 months ago
  | 'LOST';             // last gift over 24 months ago

export interface GiverProfile {
  key: string; personId?: string; householdId?: string; name: string; linkedUid?: string;
  first: string; last: string; count: number; lifetime: number;
  cur12: number; prior12: number; prior24: number; // windows: (asOf-365, asOf], (asOf-730, asOf-365], (asOf-1095, asOf-730]
  giftsCur12: number;
  medianInterval: number | null; daysSinceLast: number; overdueRatio: number | null;
  recurring: boolean; lastRecurring?: string;
  attendLast4: number; attendPrev8: number; engaged: boolean;
  attendanceDrop: boolean;
  segment: Segment;
  major: boolean;
  annualValue: number; // what a year of this giver is worth (current window, else prior)
  health: number;      // 0-100
  firstGiftAnniversary?: { years: number; date: string };
}

export type MoveKind =
  | 'THANK_FIRST' | 'SECOND_STEP' | 'RECURRING_RESCUE' | 'CHECK_IN' | 'OVERDUE_TOUCH'
  | 'WIN_BACK' | 'RECURRING_INVITE' | 'UPGRADE_INVITE' | 'MILESTONE' | 'MAJOR_STEWARD';

export interface Move {
  id: string; kind: MoveKind; key: string; personId?: string; name: string;
  title: string; why: string; how: string;
  owner: 'care' | 'finance' | 'development';
  /** Visible to pastors/care: true when the move makes sense without any money context. */
  pastoral: boolean;
  urgency: number;      // 0-1, time sensitivity
  valueAtStake: number; // finance view only
  score: number;        // sort key
  dueBy?: string;
}

export interface Waterfall { prior: number; upgrades: number; downgrades: number; lost: number; newGivers: number; recaptured: number; current: number }
export interface CohortRow { year: number; size: number; pct: (number | null)[] } // pct[k] = share giving in year+k (k=0 is 100%)

export interface RetentionReport {
  asOf: string; mode: RetentionMode; unit: RetentionUnit;
  givers: { prior: number; current: number; retained: number; lost: number; newGivers: number; recaptured: number; lapsedPool: number };
  retention: number | null; newRetention: number | null; repeatRetention: number | null; recaptureRate: number | null;
  priorRetention: number | null; // the same rate one year earlier, to show the trend
  waterfall: Waterfall;
  secondGift: { eligible: number; converted: number; rate: number | null; medianDays: number | null };
  recurring: { active: number; missed: number; monthly: number; share: number };
  atRisk: { givers: number; value: number };
  lapsedValue: number;
  calendar: { year: number; lybunt: number; sybunt: number; lybuntValue: number };
  cohorts: CohortRow[];
  segments: Record<Segment, number>;
  profiles: GiverProfile[];
  moves: Move[];
  story: string[];
  majorThreshold: number;
}

/** FEP benchmarks (approximate, US nonprofits, 2023). There is no published equivalent for congregations. */
export const FEP_BENCHMARK = { retention: 0.43, newRetention: 0.19, repeatRetention: 0.69, label: 'Fundraising Effectiveness Project, US nonprofits, 2023 (approximate)' };

export const SEGMENT_LABEL: Record<RetentionMode, Record<Segment, string>> = {
  faith: { FIRST_GIFT: 'First-time givers', NEW_RETAINED: 'Gave a second time', RECURRING: 'Giving monthly', RECURRING_MISSED: 'Monthly gift missed', AT_RISK: 'Need a check-in', UPGRADED: 'Growing in generosity', DOWNGRADED: 'Giving less', RECAPTURED: 'Came back', LOYAL: 'Faithful 3+ years', ACTIVE: 'Active', LAPSED: 'Stepped away (1–2 yrs)', LOST: 'Inactive 2+ yrs' },
  nonprofit: { FIRST_GIFT: 'New donors', NEW_RETAINED: 'Second gift made', RECURRING: 'Monthly donors', RECURRING_MISSED: 'Monthly gift failed', AT_RISK: 'At risk', UPGRADED: 'Upgraded', DOWNGRADED: 'Downgraded', RECAPTURED: 'Recaptured', LOYAL: 'Loyal 3+ years', ACTIVE: 'Active', LAPSED: 'Lapsed (LYBUNT)', LOST: 'Long lapsed (SYBUNT)' },
};

// ── date helpers (UTC, day precision) ──
const DAY = 86400000;
const ms = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDaysIso = (d: string, n: number) => iso(ms(d) + n * DAY);
export const daysBetweenIso = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const rate = (num: number, den: number) => (den ? num / den : null);

export function giverKeyFor(g: Pick<RetentionGift, 'personId' | 'householdId' | 'giverName' | 'anonymous'>, unit: RetentionUnit, hhOf?: (personId: string) => string | undefined): string | null {
  if (g.anonymous) return null;
  if (unit === 'household') { const hh = g.householdId || (g.personId && hhOf?.(g.personId)); if (hh) return `h:${hh}`; }
  if (g.personId) return `p:${g.personId}`;
  if (g.giverName && g.giverName.trim()) return `n:${g.giverName.trim().toLowerCase()}`;
  return null;
}

export function analyzeRetention(input: RetentionInput): RetentionReport {
  const unit = input.unit || 'household';
  const mode = input.mode || 'nonprofit';
  const asOf = input.asOf;
  const nowMs = input.nowMs ?? ms(asOf) + DAY / 2;
  const people = new Map((input.people || []).map(p => [p.id, p]));
  const hhOf = (pid: string) => people.get(pid)?.householdId;
  const w1 = addDaysIso(asOf, -365), w2 = addDaysIso(asOf, -730), w3 = addDaysIso(asOf, -1095);
  const inCur = (d: string) => d > w1 && d <= asOf, inPrior = (d: string) => d > w2 && d <= w1, inPrior2 = (d: string) => d > w3 && d <= w2;

  // ── group gifts by giver ──
  type Acc = { key: string; personId?: string; householdId?: string; name?: string; gifts: RetentionGift[] };
  const by = new Map<string, Acc>();
  for (const g of input.gifts) {
    if (g.status === 'VOID' || !(g.amount > 0) || !g.date || g.date > asOf) continue;
    const key = giverKeyFor(g, unit, hhOf);
    if (!key) continue;
    let a = by.get(key);
    if (!a) { a = { key, personId: g.personId, householdId: g.householdId || (g.personId ? hhOf(g.personId) : undefined), name: g.giverName, gifts: [] }; by.set(key, a); }
    if (!a.personId && g.personId) a.personId = g.personId;
    a.gifts.push(g);
  }

  // ── attendance by giver key ──
  const attend = new Map<string, string[]>();
  for (const a of input.attendance || []) {
    if (!a.date || a.date > asOf) continue;
    const key = giverKeyFor({ personId: a.personId, householdId: a.householdId }, unit, hhOf);
    if (!key) continue;
    const arr = attend.get(key) || []; arr.push(a.date); attend.set(key, arr);
  }
  const engagedKeys = new Set((input.engagedPersonIds || []).map(pid => giverKeyFor({ personId: pid }, unit, hhOf)).filter(Boolean) as string[]);

  const nameFor = (a: Acc): string => {
    if (a.key.startsWith('h:')) { const hh = a.key.slice(2); const n = input.householdNames?.[hh]; if (n) return n; }
    if (a.personId && people.get(a.personId)) return people.get(a.personId)!.name;
    return a.name || 'Unknown giver';
  };

  // ── profiles ──
  const profiles: GiverProfile[] = [];
  for (const a of by.values()) {
    const gs = a.gifts.sort((x, y) => x.date.localeCompare(y.date));
    const dates = [...new Set(gs.map(g => g.date))];
    const sumIf = (f: (d: string) => boolean) => r2(gs.filter(g => f(g.date)).reduce((s, g) => s + g.amount, 0));
    const intervals: number[] = [];
    for (let i = 1; i < dates.length; i++) intervals.push(daysBetweenIso(dates[i - 1], dates[i]));
    const recent = intervals.slice(-8);
    const medianInterval = dates.length >= 3 ? median(recent) : null;
    const first = dates[0], last = dates[dates.length - 1];
    const daysSinceLast = daysBetweenIso(last, asOf);
    const rec = gs.filter(g => g.recurring);
    const lastRecurring = rec.length ? rec[rec.length - 1].date : undefined;
    const recurringActive = !!lastRecurring && daysBetweenIso(lastRecurring, asOf) <= 40;
    const recurringMissed = !!lastRecurring && !recurringActive && rec.filter(g => g.date > addDaysIso(lastRecurring, -120)).length >= 2 && daysBetweenIso(lastRecurring, asOf) <= 180;
    const ad = attend.get(a.key) || [];
    const attendLast4 = new Set(ad.filter(d => d > addDaysIso(asOf, -28))).size;
    const attendPrev8 = new Set(ad.filter(d => d <= addDaysIso(asOf, -28) && d > addDaysIso(asOf, -84))).size;
    const attendanceDrop = attendPrev8 >= 4 && attendLast4 === 0;
    const cur12 = sumIf(inCur), prior12 = sumIf(inPrior), prior24 = sumIf(inPrior2);
    const overdueRatio = medianInterval ? daysSinceLast / Math.max(7, medianInterval) : null;

    let segment: Segment;
    const firstAge = daysBetweenIso(first, asOf);
    if (daysSinceLast > 730) segment = 'LOST';
    else if (daysSinceLast > 365) segment = 'LAPSED';
    else if (firstAge <= 90) segment = dates.length >= 2 ? 'NEW_RETAINED' : 'FIRST_GIFT';
    else if (recurringMissed) segment = 'RECURRING_MISSED';
    else if (recurringActive) segment = 'RECURRING';
    else if ((overdueRatio !== null && overdueRatio >= 1.75 && daysSinceLast >= 45) || (attendanceDrop && mode === 'faith')) segment = 'AT_RISK';
    else if (prior12 === 0 && cur12 > 0 && gs.some(g => g.date <= w2)) segment = 'RECAPTURED';
    else if (prior12 > 0 && cur12 >= prior12 * 1.25) segment = 'UPGRADED';
    else if (prior12 > 0 && cur12 > 0 && cur12 <= prior12 * 0.6) segment = 'DOWNGRADED';
    else if (cur12 > 0 && prior12 > 0 && prior24 > 0) segment = 'LOYAL';
    else segment = 'ACTIVE';

    // Health: recency 35, frequency 20, trend 20, engagement 25.
    const recency = daysSinceLast > 365 ? 0 : overdueRatio !== null ? 35 * Math.max(0, Math.min(1, 1.6 - overdueRatio * 0.6)) : 35 * Math.max(0, 1 - daysSinceLast / 365);
    const giftsCur12 = gs.filter(g => inCur(g.date)).length;
    const frequency = 20 * Math.min(1, giftsCur12 / 12);
    const trend = prior12 > 0 ? 20 * Math.max(0, Math.min(1, 0.5 + (cur12 - prior12) / (2 * prior12))) : cur12 > 0 ? 12 : 0;
    const engaged = engagedKeys.has(a.key);
    const engagement = mode === 'faith'
      ? Math.min(25, attendLast4 * 4 + (engaged ? 9 : 0)) - (attendanceDrop ? 10 : 0)
      : Math.min(25, (recurringActive ? 15 : 0) + Math.min(10, (daysBetweenIso(first, asOf) / 365) * 3.5) + (engaged ? 5 : 0));
    const health = Math.round(Math.max(0, Math.min(100, recency + frequency + trend + engagement)));

    // Upcoming anniversary of the first gift (next 21 days), for 2+ year givers.
    let firstGiftAnniversary: GiverProfile['firstGiftAnniversary'];
    const yrs = Math.floor(firstAge / 365.25);
    for (const k of [yrs, yrs + 1]) {
      if (k < 2) continue;
      const ann = `${Number(first.slice(0, 4)) + k}${first.slice(4)}`;
      const dd = daysBetweenIso(asOf, ann);
      if (dd >= 0 && dd <= 21 && daysSinceLast <= 365) { firstGiftAnniversary = { years: k, date: ann }; break; }
    }

    const p = a.personId ? people.get(a.personId) : undefined;
    profiles.push({
      key: a.key, personId: a.personId, householdId: a.householdId, name: nameFor(a), linkedUid: p?.linkedUid,
      first, last, count: gs.length, lifetime: r2(gs.reduce((s, g) => s + g.amount, 0)),
      cur12, prior12, prior24, giftsCur12, medianInterval, daysSinceLast, overdueRatio,
      recurring: recurringActive, lastRecurring, attendLast4, attendPrev8, engaged, attendanceDrop,
      segment, major: false, annualValue: cur12 || prior12, health, firstGiftAnniversary,
    });
  }

  // Major threshold: top 5% by annual value, at least $1,000.
  const vals = profiles.map(p => p.annualValue).filter(v => v > 0).sort((a, b) => b - a);
  const majorThreshold = input.majorGift ?? Math.max(1000, vals.length ? vals[Math.max(0, Math.ceil(vals.length * 0.05) - 1)] : 1000);
  for (const p of profiles) p.major = p.annualValue >= majorThreshold;

  // ── FEP metrics ──
  const gaveIn = (p: GiverProfile, w: 'cur' | 'prior' | 'prior2') => (w === 'cur' ? p.cur12 : w === 'prior' ? p.prior12 : p.prior24) > 0;
  const priorGivers = profiles.filter(p => gaveIn(p, 'prior'));
  const retainedP = priorGivers.filter(p => gaveIn(p, 'cur'));
  const newPrior = priorGivers.filter(p => p.first > w2);
  const repeatPrior = priorGivers.filter(p => p.first <= w2);
  const curGivers = profiles.filter(p => gaveIn(p, 'cur'));
  const newCur = curGivers.filter(p => p.first > w1);
  const lapsedPool = profiles.filter(p => !gaveIn(p, 'prior') && p.first <= w2);
  const recapturedP = lapsedPool.filter(p => gaveIn(p, 'cur'));
  const prior2Givers = profiles.filter(p => gaveIn(p, 'prior2'));
  const priorRetention = rate(prior2Givers.filter(p => gaveIn(p, 'prior')).length, prior2Givers.length);

  let upgrades = 0, downgrades = 0;
  for (const p of retainedP) { const dlt = p.cur12 - p.prior12; if (dlt > 0) upgrades += dlt; else downgrades += -dlt; }
  const waterfall: Waterfall = {
    prior: r2(priorGivers.reduce((s, p) => s + p.prior12, 0)),
    upgrades: r2(upgrades), downgrades: r2(downgrades),
    lost: r2(priorGivers.filter(p => !gaveIn(p, 'cur')).reduce((s, p) => s + p.prior12, 0)),
    newGivers: r2(newCur.reduce((s, p) => s + p.cur12, 0)),
    recaptured: r2(recapturedP.reduce((s, p) => s + p.cur12, 0)),
    current: r2(curGivers.reduce((s, p) => s + p.cur12, 0)),
  };

  // Second-gift window: first gift 91–455 days ago → did a second gift come within 90 days?
  const secondEligible = profiles.filter(p => { const age = daysBetweenIso(p.first, asOf); return age > 90 && age <= 455; });
  const toSecond: number[] = [];
  let converted = 0;
  for (const p of secondEligible) {
    const gs = by.get(p.key)!.gifts.map(g => g.date).filter(d => d > p.first).sort();
    if (gs.length) { const dd = daysBetweenIso(p.first, gs[0]); toSecond.push(dd); if (dd <= 90) converted++; }
  }

  // Recurring
  const recurringActive = profiles.filter(p => p.recurring);
  const monthly = r2(recurringActive.reduce((s, p) => {
    const recent = by.get(p.key)!.gifts.filter(g => g.recurring && g.date > addDaysIso(asOf, -90));
    return s + recent.reduce((t, g) => t + g.amount, 0) / 3;
  }, 0));

  // Calendar-year LYBUNT/SYBUNT (the lists people already know)
  const year = Number(asOf.slice(0, 4));
  const yearOf = (p: GiverProfile) => by.get(p.key)!.gifts.map(g => Number(g.date.slice(0, 4)));
  let lybunt = 0, sybunt = 0, lybuntValue = 0;
  for (const p of profiles) {
    const ys = new Set(yearOf(p));
    if (ys.has(year)) continue;
    if (ys.has(year - 1)) { lybunt++; lybuntValue += by.get(p.key)!.gifts.filter(g => g.date.startsWith(String(year - 1))).reduce((s, g) => s + g.amount, 0); }
    else if ([...ys].some(y => y < year - 1)) sybunt++;
  }

  // Cohorts by first-gift calendar year (last 5 years)
  const cohorts: CohortRow[] = [];
  for (let y = year - 4; y <= year; y++) {
    const members = profiles.filter(p => Number(p.first.slice(0, 4)) === y);
    if (!members.length) { cohorts.push({ year: y, size: 0, pct: [] }); continue; }
    const pct: (number | null)[] = [];
    for (let k = 0; y + k <= year; k++) {
      const yy = y + k;
      const n = members.filter(p => yearOf(p).includes(yy)).length;
      pct.push(n / members.length); // the current year is partial; the UI marks it
    }
    cohorts.push({ year: y, size: members.length, pct });
  }

  const segments = Object.fromEntries((Object.keys(SEGMENT_LABEL.faith) as Segment[]).map(s => [s, 0])) as Record<Segment, number>;
  for (const p of profiles) segments[p.segment]++;
  const atRiskP = profiles.filter(p => p.segment === 'AT_RISK' || p.segment === 'RECURRING_MISSED');

  const report: RetentionReport = {
    asOf, mode, unit,
    givers: { prior: priorGivers.length, current: curGivers.length, retained: retainedP.length, lost: priorGivers.length - retainedP.length, newGivers: newCur.length, recaptured: recapturedP.length, lapsedPool: lapsedPool.length },
    retention: rate(retainedP.length, priorGivers.length),
    newRetention: rate(newPrior.filter(p => gaveIn(p, 'cur')).length, newPrior.length),
    repeatRetention: rate(repeatPrior.filter(p => gaveIn(p, 'cur')).length, repeatPrior.length),
    recaptureRate: rate(recapturedP.length, lapsedPool.length),
    priorRetention,
    waterfall,
    secondGift: { eligible: secondEligible.length, converted, rate: rate(converted, secondEligible.length), medianDays: median(toSecond) },
    recurring: { active: recurringActive.length, missed: segments.RECURRING_MISSED, monthly, share: curGivers.length ? recurringActive.length / curGivers.length : 0 },
    atRisk: { givers: atRiskP.length, value: r2(atRiskP.reduce((s, p) => s + p.annualValue, 0)) },
    lapsedValue: r2(profiles.filter(p => p.segment === 'LAPSED').reduce((s, p) => s + p.prior12, 0)),
    calendar: { year, lybunt, sybunt, lybuntValue: r2(lybuntValue) },
    cohorts, segments, profiles, moves: [], story: [], majorThreshold,
  };
  report.moves = buildMoves(report, input.touches || {}, nowMs);
  report.story = tellStory(report);
  return report;
}

// ── Moves: the next best action per giver ───────────────────────────────────────
const W = (mode: RetentionMode) => mode === 'faith';
function buildMoves(r: RetentionReport, touches: RecentTouches, nowMs: number): Move[] {
  const faith = W(r.mode);
  const out: Move[] = [];
  const quiet = (p: GiverProfile, kind: MoveKind) => {
    const t = Math.max(touches[`${kind}:${p.key}`] || 0, p.personId ? touches[`${kind}:p:${p.personId}`] || 0 : 0, touches[p.key] || 0);
    return t > 0 && nowMs - t < 60 * DAY;
  };
  const push = (p: GiverProfile, m: Omit<Move, 'id' | 'key' | 'personId' | 'name' | 'score'>) => {
    if (quiet(p, m.kind)) return;
    const valueW = Math.log10(10 + m.valueAtStake) / 4; // $0 → 0.25, $1k → 0.75, $10k → 1.0
    out.push({ ...m, id: `${m.kind}:${p.key}`, key: p.key, personId: p.personId, name: p.name, score: Math.round((m.urgency * 0.6 + valueW * 0.4) * 1000) / 1000 });
  };
  const word = faith ? 'giver' : 'donor';

  for (const p of r.profiles) {
    const age = daysBetweenIso(p.first, r.asOf);
    if (p.segment === 'FIRST_GIFT' && age <= 14) {
      push(p, { kind: 'THANK_FIRST', owner: faith ? 'care' : 'development', pastoral: true, urgency: age <= 2 ? 1 : 0.85, valueAtStake: p.cur12 * 2,
        title: faith ? `Welcome ${p.name}` : `Thank ${p.name} for their first gift`,
        why: `First gift ${age === 0 ? 'today' : `${age} day${age === 1 ? '' : 's'} ago`}. A personal thank-you in the first 48 hours is the strongest single predictor of a second gift.`,
        how: faith ? 'A short call or handwritten note from a pastor or the care team. Invite them to the next gathering, not to give again.' : 'A call or personal email from a real person, within 48 hours. Tell them what their gift will do.',
        dueBy: addDaysIso(p.first, 2) });
    } else if (p.segment === 'FIRST_GIFT' && age > 14) {
      push(p, { kind: 'SECOND_STEP', owner: faith ? 'care' : 'development', pastoral: true, urgency: 0.55 + Math.min(0.35, (age - 14) / 200), valueAtStake: p.cur12 * 2,
        title: faith ? `Invite ${p.name} to a next step` : `Show ${p.name} what their gift did`,
        why: `First gift ${age} days ago and no second gift yet. Most first-time ${word}s never give again; the window closes around day 90.`,
        how: faith ? 'Invite them to serve, join a group or come to a class. Belonging comes before generosity.' : 'Send a short impact story or photo, then a gentle invitation to give again or join monthly giving.',
        dueBy: addDaysIso(p.first, 90) });
    }
    if (p.segment === 'RECURRING_MISSED') {
      push(p, { kind: 'RECURRING_RESCUE', owner: 'finance', pastoral: false, urgency: 0.95, valueAtStake: p.annualValue,
        title: `${p.name}'s monthly gift stopped`, why: `Their last monthly gift was ${daysBetweenIso(p.lastRecurring!, r.asOf)} days ago. Most stopped monthly gifts are an expired or replaced card, not a decision.`,
        how: 'Send a friendly note with the link to update their card. Don\'t ask why; make it easy.' });
    }
    if (p.attendanceDrop && r.mode === 'faith' && p.segment !== 'LAPSED' && p.segment !== 'LOST') {
      push(p, { kind: 'CHECK_IN', owner: 'care', pastoral: true, urgency: 0.9, valueAtStake: p.annualValue,
        title: `We've missed ${p.name}`, why: `Came ${p.attendPrev8} times in the two months before, and not in the last four weeks. Attendance usually drops before giving does.`,
        how: 'A caring call or text from someone they know. No mention of giving.' });
    } else if (p.segment === 'AT_RISK') {
      push(p, { kind: 'OVERDUE_TOUCH', owner: faith ? 'care' : 'development', pastoral: true, urgency: Math.min(0.9, 0.45 + (p.overdueRatio || 0) * 0.12), valueAtStake: p.annualValue,
        title: faith ? `Check in with ${p.name}` : `${p.name} is overdue`, why: `Usually gives about every ${Math.round(p.medianInterval || 0)} days; it's been ${p.daysSinceLast}.`,
        how: faith ? 'A personal check-in. Life changes (a move, a job, an illness) come first.' : 'A personal update on the work they fund, and a thank-you for their past support.' });
    }
    if (p.segment === 'LAPSED' && p.prior12 > 0) {
      push(p, { kind: 'WIN_BACK', owner: faith ? 'care' : 'development', pastoral: true, urgency: Math.max(0.3, 0.7 - (p.daysSinceLast - 365) / 1000), valueAtStake: p.prior12,
        title: faith ? `Reach out to ${p.name}` : `Win back ${p.name}`, why: `Gave last year, nothing in the last ${Math.round(p.daysSinceLast / 30)} months.`,
        how: faith ? 'A "we miss you" note from a pastor, with what\'s happening now.' : 'A "we miss you" letter with one concrete result from last year and an easy way back.' });
    }
    if (!p.recurring && p.giftsCur12 >= 4 && p.segment !== 'RECURRING_MISSED' && p.daysSinceLast <= 60) {
      push(p, { kind: 'RECURRING_INVITE', owner: faith ? 'finance' : 'development', pastoral: false, urgency: 0.4, valueAtStake: p.annualValue,
        title: `Invite ${p.name} to give monthly`, why: `${p.giftsCur12} separate gifts this year. Monthly givers stay far longer than one-time givers.`,
        how: 'Offer recurring giving as a convenience: same amount, no checks or apps to remember.' });
    }
    if (p.segment === 'LOYAL' && !p.recurring && p.cur12 >= p.prior12 && !faith) {
      push(p, { kind: 'UPGRADE_INVITE', owner: 'development', pastoral: false, urgency: 0.3, valueAtStake: p.annualValue * 0.25,
        title: `Invite ${p.name} to do more`, why: 'Three straight years of steady giving.', how: 'Share a specific, bigger need and invite a step up. Thank them first.' });
    }
    if (p.firstGiftAnniversary) {
      push(p, { kind: 'MILESTONE', owner: faith ? 'care' : 'development', pastoral: true, urgency: 0.5, valueAtStake: p.annualValue * 0.1, dueBy: p.firstGiftAnniversary.date,
        title: `${p.name}: ${p.firstGiftAnniversary.years} years of giving`, why: `Their first gift was ${p.firstGiftAnniversary.years} years ago on ${p.firstGiftAnniversary.date.slice(5)}.`,
        how: 'A thank-you note for their faithfulness. No ask.' });
    }
    if (p.major && p.daysSinceLast <= 365 && p.segment !== 'AT_RISK') {
      push(p, { kind: 'MAJOR_STEWARD', owner: faith ? 'finance' : 'development', pastoral: false, urgency: 0.35, valueAtStake: p.annualValue * 0.2,
        title: `Quarterly touch: ${p.name}`, why: 'One of your most generous households. A personal touch each quarter keeps them close.', how: 'Coffee, a call or a site visit. Report back what their giving made possible.' });
    }
  }
  // One move per giver (highest score), then by score.
  const best = new Map<string, Move>();
  for (const m of out) { const b = best.get(m.key); if (!b || m.score > b.score) best.set(m.key, m); }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

/** The care view: moves that make sense without money, with every amount removed. */
export function pastoralMoves(moves: Move[]): Move[] {
  return moves.filter(m => m.pastoral).map(m => ({ ...m, valueAtStake: 0, why: m.why.replace(/\$[\d,.]+/g, '').replace(/\s{2,}/g, ' ') }));
}

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const money = (x: number) => `$${Math.round(x).toLocaleString('en-US')}`;

/** Plain-language summary, deterministic (no AI), in the org's own words. */
export function tellStory(r: RetentionReport): string[] {
  const w = r.mode === 'faith' ? { one: 'giver', many: 'givers', unit: r.unit === 'household' ? 'households' : 'people' } : { one: 'donor', many: 'donors', unit: r.unit === 'household' ? 'households' : 'donors' };
  const s: string[] = [];
  if (r.givers.prior) s.push(`You kept ${r.givers.retained} of ${r.givers.prior} ${w.unit} who gave the year before (${pct(r.retention)}).${r.priorRetention !== null ? ` A year earlier it was ${pct(r.priorRetention)}.` : ''}`);
  else if (r.givers.current) s.push(`${r.givers.current} ${w.unit} gave in the last 12 months. Retention appears once you have two years of giving.`);
  if (r.givers.newGivers || r.givers.recaptured) s.push(`${r.givers.newGivers} new ${w.many} came in and ${r.givers.recaptured} came back after a gap.`);
  const net = r.waterfall.current - r.waterfall.prior;
  if (r.waterfall.prior) s.push(`Giving ${net >= 0 ? 'grew' : 'fell'} ${money(Math.abs(net))}: ${money(r.waterfall.lost)} left with ${w.many} who stopped, and ${money(r.waterfall.downgrades)} with ${w.many} who gave less.`);
  if (r.atRisk.givers) s.push(`${r.atRisk.givers} ${r.atRisk.givers === 1 ? w.one : w.many} need${r.atRisk.givers === 1 ? 's' : ''} a check-in now (${money(r.atRisk.value)} a year).`);
  if (r.secondGift.eligible) s.push(`${pct(r.secondGift.rate)} of first-time ${w.many} gave again within 90 days.`);
  return s;
}

// ── Adapter from the Finance Hub ledger ─────────────────────────────────────────
export function giftsFromLedger(rows: { personId?: string; householdId?: string; giverName?: string; anonymous?: boolean; amount: number; date: string; status?: string; recurringKey?: string; stripeSubscriptionId?: string }[]): RetentionGift[] {
  return rows.map(r => ({ personId: r.personId, householdId: r.householdId, giverName: r.giverName, anonymous: r.anonymous, amount: r.amount, date: r.date, status: r.status, recurring: !!(r.recurringKey || r.stripeSubscriptionId) }));
}

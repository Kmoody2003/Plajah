// services/payments/planGrants.ts — what a paid catalog subscription turns on. Pure (no Stripe, no Firebase).
//
// A Stripe subscription bought from the Plajah store (metadata.type = 'plan_catalog') grants into ONE record:
//   org / business plan + extra locations + org storage pools → orgDrive/{orgId}   { plan, planSku, extraLocations, poolSkus }
//   personal storage add-ons + Film                           → driveAccounts/{uid} { plan, addOnSkus }
//   Film's AI credits                                          → genCloudAccounts/{uid} { plan }
//   district seats                                             → academiaDistricts/{orgId} { students, active }
//
// Each record keeps `subs: { [subscriptionId]: SubEntry }` and the fields it had before any store purchase in
// `base`, so the visible fields are always recomputed from base + every live subscription. That makes every
// webhook delivery safe to repeat, in any order, and a cancelled subscription simply stops counting.
import { catalogItem, itemForLookupKey, type Interval } from './planCatalog';

export const LIVE_STATUSES = ['active', 'trialing', 'past_due'];

export interface GrantLine { sku: string; quantity: number }
export interface SubEntry { status: string; lines: GrantLine[]; interval?: Interval; customer?: string; cancelAtPeriodEnd?: boolean; currentPeriodEnd?: number; updatedAt: number }

export type GrantTarget = 'orgDrive' | 'driveAccounts' | 'genCloudAccounts' | 'academiaDistricts';

/** The subset of a Stripe subscription this module reads. */
export interface StripeSubLike {
  id: string;
  status: string;
  customer?: string | { id?: string } | null;
  cancel_at_period_end?: boolean | null;
  current_period_end?: number | null;
  items?: { data?: { quantity?: number | null; current_period_end?: number | null; price?: { lookup_key?: string | null; recurring?: { interval?: string } | null } | null }[] };
}

/** Catalog lines on a subscription (prices with unknown lookup keys are ignored). */
export function linesOf(sub: StripeSubLike): GrantLine[] {
  const out: GrantLine[] = [];
  for (const it of sub.items?.data ?? []) {
    const hit = itemForLookupKey(it.price?.lookup_key ?? undefined);
    if (hit) out.push({ sku: hit.item.sku, quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)) });
  }
  return out;
}

export function entryOf(sub: StripeSubLike, now: number): SubEntry {
  const first = sub.items?.data?.[0];
  const interval = first?.price?.recurring?.interval;
  const customer = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id;
  // Newer Stripe API versions moved the period end onto the item.
  const periodEnd = Number(sub.current_period_end || first?.current_period_end || 0);
  return {
    status: String(sub.status || ''), lines: linesOf(sub),
    ...(interval === 'year' || interval === 'month' ? { interval } : {}),
    ...(customer ? { customer } : {}),
    cancelAtPeriodEnd: !!sub.cancel_at_period_end,
    ...(periodEnd ? { currentPeriodEnd: periodEnd * 1000 } : {}),
    updatedAt: now,
  };
}

/** Which records a set of lines writes to. */
export function targetsFor(lines: GrantLine[]): GrantTarget[] {
  const t = new Set<GrantTarget>();
  for (const l of lines) {
    const item = catalogItem(l.sku);
    if (!item) continue;
    if (item.kind === 'org_plan' || item.kind === 'org_location') t.add('orgDrive');
    else if (item.kind === 'storage_addon') t.add(l.sku.startsWith('pool_') ? 'orgDrive' : 'driveAccounts');
    else if (item.kind === 'film') { t.add('driveAccounts'); t.add('genCloudAccounts'); }
    else if (item.kind === 'district') t.add('academiaDistricts');
  }
  return [...t];
}

type Doc = Record<string, any>;
const liveLines = (subs: Record<string, SubEntry>): GrantLine[] =>
  Object.values(subs).filter(e => LIVE_STATUSES.includes(e.status)).flatMap(e => e.lines || []);
const repeat = (sku: string, n: number) => Array.from({ length: n }, () => sku);

const BASE_FIELDS: Record<GrantTarget, string[]> = {
  orgDrive: ['plan', 'planSku', 'extraLocations', 'poolSkus'],
  driveAccounts: ['plan', 'addOnSkus'],
  genCloudAccounts: ['plan'],
  academiaDistricts: ['students', 'active'],
};

/** Visible fields of a record from its base + live subscription lines. */
export function derive(target: GrantTarget, base: Doc, lines: GrantLine[]): Doc {
  const kindOf = (sku: string) => catalogItem(sku)?.kind;
  if (target === 'orgDrive') {
    const plan = lines.find(l => kindOf(l.sku) === 'org_plan');
    const locations = lines.filter(l => kindOf(l.sku) === 'org_location').reduce((t, l) => t + l.quantity, 0);
    const pools = lines.filter(l => l.sku.startsWith('pool_')).flatMap(l => repeat(l.sku, l.quantity));
    return {
      plan: plan ? 'org' : (base.plan ?? null),
      planSku: plan ? plan.sku : (base.planSku ?? null),
      extraLocations: plan ? locations : Math.max(0, Number(base.extraLocations) || 0),
      poolSkus: [...(Array.isArray(base.poolSkus) ? base.poolSkus : []), ...pools],
    };
  }
  if (target === 'driveAccounts') {
    const film = lines.some(l => kindOf(l.sku) === 'film');
    const addOns = lines.filter(l => l.sku.startsWith('drive_')).flatMap(l => repeat(l.sku, l.quantity));
    return { plan: film ? 'film' : (base.plan ?? null), addOnSkus: [...(Array.isArray(base.addOnSkus) ? base.addOnSkus : []), ...addOns] };
  }
  if (target === 'genCloudAccounts') {
    return { plan: lines.some(l => kindOf(l.sku) === 'film') ? 'film' : (base.plan ?? null) };
  }
  const students = lines.filter(l => kindOf(l.sku) === 'district').reduce((t, l) => t + l.quantity, 0);
  return students ? { students, active: true } : { students: Number(base.students) || 0, active: base.active === true };
}

/**
 * The patch for one record after a subscription changed. `doc` is the record as stored (null if missing).
 * The first store purchase copies the record's own fields into `base`, so admin-set plans survive.
 */
export function applySubscription(target: GrantTarget, doc: Doc | null, subId: string, entry: SubEntry): Doc {
  const d = doc ?? {};
  const base: Doc = d.base && typeof d.base === 'object' ? d.base
    : Object.fromEntries(BASE_FIELDS[target].filter(k => d[k] !== undefined && d[k] !== null).map(k => [k, d[k]]));
  const subs: Record<string, SubEntry> = { ...(d.subs && typeof d.subs === 'object' ? d.subs : {}), [subId]: entry };
  return { base, subs, ...derive(target, base, liveLines(subs)), updatedAt: entry.updatedAt };
}

/** True when the record already has a live subscription with a line of this kind (e.g. an org plan), other than `exceptSubId`. */
export function hasLiveKind(doc: Doc | null, kinds: string[], exceptSubId?: string): boolean {
  const all: Record<string, SubEntry> = doc?.subs && typeof doc.subs === 'object' ? doc.subs : {};
  const subs = exceptSubId ? Object.fromEntries(Object.entries(all).filter(([id]) => id !== exceptSubId)) : all;
  return liveLines(subs).some(l => kinds.includes(String(catalogItem(l.sku)?.kind)));
}

/** Live store subscriptions on a record, for "Your plans" and Manage billing. */
export function liveEntries(doc: Doc | null): ({ subscriptionId: string } & SubEntry)[] {
  const subs: Record<string, SubEntry> = doc?.subs && typeof doc.subs === 'object' ? doc.subs : {};
  return Object.entries(subs).filter(([, e]) => LIVE_STATUSES.includes(e.status)).map(([subscriptionId, e]) => ({ subscriptionId, ...e }));
}

// ── One-time: extra send downloads ─────────────────────────────────────────────────────────────────

export const TB = 1024 ** 4;

/** Usage-doc patch adding a downloads top-up, keyed by checkout session so a resent webhook adds it once. */
export function addTopup(usage: Doc | null, sessionId: string, tb: number): Doc {
  const topups: Record<string, number> = { ...(usage?.topups && typeof usage.topups === 'object' ? usage.topups : {}) };
  topups[sessionId] = Math.max(0, Math.floor(tb)) * TB;
  return { topups, topupBytes: Object.values(topups).reduce((t, b) => t + (Number(b) || 0), 0) };
}

/** Usage-doc patch taking a refunded/disputed top-up back out. */
export function removeTopup(usage: Doc | null, sessionId: string): Doc {
  const topups: Record<string, number> = { ...(usage?.topups && typeof usage.topups === 'object' ? usage.topups : {}) };
  delete topups[sessionId];
  return { topups, topupBytes: Object.values(topups).reduce((t, b) => t + (Number(b) || 0), 0) };
}

// ── Checkout rules ─────────────────────────────────────────────────────────────────────────────────

/** Store kinds that check out through /api/store/plans/checkout. Plajah+ plans, Plajah+ for orgs and credit packs keep their own routes. */
export const STORE_CHECKOUT_KINDS = ['org_plan', 'film', 'district', 'storage_addon', 'downloads_topup'] as const;

/**
 * Not for sale yet. Owner 2026-11-30: cloud GPU shows as Coming soon. District: nothing reads the district record
 * yet (seats, admin console, rostering), so selling it would take money for nothing — invoice setup comes first.
 */
export const COMING_SOON_KINDS = ['gpu_hours', 'district'];

export const MAX_EXTRA_LOCATIONS = 50;
export const DISTRICT_MIN_STUDENTS = 200;   // $5 × 200 = the $1,000 minimum
export const DISTRICT_MAX_STUDENTS = 200_000;
export const MAX_TOPUP_TB = 10;

export interface CheckoutAsk { sku: string; interval?: Interval; orgId?: string; quantity?: number; extraLocations?: number }
export type CheckoutPlan =
  | { ok: true; buyer: 'org' | 'user'; mode: 'subscription' | 'payment'; lines: { sku: string; interval?: Interval; quantity: number }[] }
  | { ok: false; status: number; error: string };

/** Validate a store checkout request into Stripe line items (by sku; the server resolves lookup keys). */
export function planCheckout(ask: CheckoutAsk): CheckoutPlan {
  const item = catalogItem(ask.sku);
  if (!item) return { ok: false, status: 400, error: 'Pick a plan.' };
  if (COMING_SOON_KINDS.includes(item.kind)) return { ok: false, status: 403, error: `${item.name} is coming soon.` };
  if (!(STORE_CHECKOUT_KINDS as readonly string[]).includes(item.kind)) return { ok: false, status: 400, error: 'This plan checks out somewhere else.' };
  const interval: Interval = ask.interval === 'year' ? 'year' : 'month';
  const needsOrg = item.kind === 'org_plan' || item.kind === 'district' || (item.kind === 'storage_addon' && item.sku.startsWith('pool_'));
  if (needsOrg && !ask.orgId) return { ok: false, status: 400, error: 'Pick the organization this is for.' };
  const buyer = needsOrg ? 'org' : 'user';

  if (item.kind === 'org_plan') {
    const extra = Math.floor(Number(ask.extraLocations) || 0);
    if (extra < 0 || extra > MAX_EXTRA_LOCATIONS) return { ok: false, status: 400, error: `Extra locations must be 0–${MAX_EXTRA_LOCATIONS}.` };
    const locSku = item.sku === 'business' ? 'business_location' : 'org_location';
    return { ok: true, buyer, mode: 'subscription', lines: [{ sku: item.sku, interval, quantity: 1 }, ...(extra ? [{ sku: locSku, interval, quantity: extra }] : [])] };
  }
  if (item.kind === 'film') return { ok: true, buyer, mode: 'subscription', lines: [{ sku: item.sku, interval, quantity: 1 }] };
  if (item.kind === 'district') {
    const n = Math.floor(Number(ask.quantity) || 0);
    if (n < DISTRICT_MIN_STUDENTS || n > DISTRICT_MAX_STUDENTS) return { ok: false, status: 400, error: `Districts start at ${DISTRICT_MIN_STUDENTS} students ($1,000 a year).` };
    return { ok: true, buyer, mode: 'subscription', lines: [{ sku: item.sku, interval: 'year', quantity: n }] };
  }
  if (item.kind === 'storage_addon') return { ok: true, buyer, mode: 'subscription', lines: [{ sku: item.sku, interval: 'month', quantity: 1 }] };
  // downloads_topup
  const tb = Math.floor(Number(ask.quantity) || 1);
  if (tb < 1 || tb > MAX_TOPUP_TB) return { ok: false, status: 400, error: `Buy 1–${MAX_TOPUP_TB} TB at a time.` };
  return { ok: true, buyer, mode: 'payment', lines: [{ sku: item.sku, quantity: tb }] };
}

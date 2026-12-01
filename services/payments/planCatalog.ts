// services/payments/planCatalog.ts — every price Plajah sells, in one place. Pure (no Stripe, no Firebase).
//
// Owner decisions 2026-11-29/30 (checkout mockups + P&L review):
//   • Spark $5.99, Glow $9.99, Nova $15.99 — creator shares stay $2.99 / $5.99 / $9.99. Current Spark ($4.99)
//     and Nova ($14.99) subscribers keep their price: their old Stripe prices stay valid (LEGACY_PRICE_ENV).
//   • All Access $29.99, Studio Max $99.99. Studio Team / Production House retired (no per-seat plans).
//   • Non-Profits, Arts & Culture & Faith Institutions $97 + $27 per extra location; Business $119 + $29.
//   • Plajah+ for an organization or business (0% Plajah sales fee) $19.99/month.
//   • Film (whole crew, no seats): $149 release anywhere · $119 release on Plajah · $99 release on Plajah + cut in Fabula.
//   • Schools & Districts: free for students, teachers, families; districts $5 per student per year, $1,000 minimum.
//   • Yearly billing on every recurring plan = 2 months free (10 × monthly).
//   • Every price passes the worst-case ≥20% rule (see the internal cost sheet on the mockups canvas).
//
// Stripe products/prices are found by `lookupKey` (scripts/stripeSyncCatalog.ts creates them), so no price id
// lives in env vars any more. Bump the `_v2` suffix to change a price: Stripe prices are immutable.

export type Interval = 'month' | 'year';
export type CatalogKind =
  | 'plus_plan'      // Plajah+ personal plans (creator support built in)
  | 'org_plan'       // Non-profit / arts / faith and Business base plans
  | 'org_location'   // each extra location on an org plan
  | 'entity_plus'    // Plajah+ for an org or business (0% sales fee)
  | 'film'           // Plajah Film flat plans
  | 'district'       // per student per year, invoiced
  | 'storage_addon'  // monthly storage add-ons (personal + org pools)
  | 'downloads_topup'// one-time: more send downloads this month, per TB
  | 'gpu_hours';     // one-time: cloud GPU, per hour

export interface CatalogPrice {
  lookupKey: string;
  unitAmountCents: number;
  /** Recurring interval; absent = one-time. */
  interval?: Interval;
  /** Quantity unit shown at checkout, e.g. "student", "hour", "TB". */
  unit?: string;
}

export interface CatalogItem {
  sku: string;
  name: string;
  kind: CatalogKind;
  /** Plan id used by Drive (services/drive/plans.ts) and Plajah Cloud (services/genCloud/tiers.ts). */
  planId?: string;
  /** Plajah+ tier 1/2/3 for plans the existing Plajah+ code keys by tier. */
  tier?: 1 | 2 | 3;
  /** Creator support per month in cents (paid straight to the creators the member picks). */
  creatorCents?: number;
  /** How many creators the member may split support across. */
  maxCreators?: number;
  prices: CatalogPrice[];
}

const monthlyYearly = (sku: string, monthlyCents: number): CatalogPrice[] => [
  { lookupKey: `plajah_${sku}_monthly_v2`, unitAmountCents: monthlyCents, interval: 'month' },
  { lookupKey: `plajah_${sku}_yearly_v2`, unitAmountCents: monthlyCents * 10, interval: 'year' },
];

export const CATALOG: CatalogItem[] = [
  // ── Plajah+ personal plans ──────────────────────────────────────────────────────────────────────
  { sku: 'spark', name: 'Plajah+ Spark', kind: 'plus_plan', planId: 'spark', tier: 1, creatorCents: 299, maxCreators: 1, prices: monthlyYearly('spark', 599) },
  { sku: 'glow', name: 'Plajah+ Glow', kind: 'plus_plan', planId: 'glow', tier: 2, creatorCents: 599, maxCreators: 2, prices: monthlyYearly('glow', 999) },
  { sku: 'nova', name: 'Plajah+ Nova', kind: 'plus_plan', planId: 'nova', tier: 3, creatorCents: 999, maxCreators: 3, prices: monthlyYearly('nova', 1599) },
  { sku: 'all_access', name: 'Plajah All Access', kind: 'plus_plan', planId: 'all_access', creatorCents: 999, maxCreators: 3, prices: monthlyYearly('all_access', 2999) },
  { sku: 'studio_max', name: 'Plajah Studio Max', kind: 'plus_plan', planId: 'studio_max', creatorCents: 2000, maxCreators: 5, prices: monthlyYearly('studio_max', 9999) },

  // ── Organizations and businesses ───────────────────────────────────────────────────────────────
  { sku: 'org', name: 'Plajah for Non-Profits, Arts & Culture & Faith Institutions', kind: 'org_plan', planId: 'org', prices: monthlyYearly('org', 9700) },
  { sku: 'org_location', name: 'Extra location — Non-Profits, Arts & Culture & Faith', kind: 'org_location', planId: 'org', prices: monthlyYearly('org_location', 2700) },
  { sku: 'business', name: 'Plajah for Business', kind: 'org_plan', planId: 'org', prices: monthlyYearly('business', 11900) },
  { sku: 'business_location', name: 'Extra location — Business', kind: 'org_location', planId: 'org', prices: monthlyYearly('business_location', 2900) },
  { sku: 'entity_plus', name: 'Plajah+ for your organization or business', kind: 'entity_plus', prices: monthlyYearly('entity_plus', 1999) },

  // ── Film (no seats) ─────────────────────────────────────────────────────────────────────────────
  { sku: 'film_anywhere', name: 'Plajah Film — release anywhere', kind: 'film', planId: 'film', prices: monthlyYearly('film_anywhere', 14900) },
  { sku: 'film_plajah', name: 'Plajah Film — release on Plajah', kind: 'film', planId: 'film', prices: monthlyYearly('film_plajah', 11900) },
  { sku: 'film_fabula', name: 'Plajah Film — release on Plajah + cut in Fabula', kind: 'film', planId: 'film', prices: monthlyYearly('film_fabula', 9900) },

  // ── Schools & districts (students, teachers and families are free) ─────────────────────────────
  { sku: 'district', name: 'Plajah Academia — District', kind: 'district', prices: [{ lookupKey: 'plajah_district_student_yearly_v2', unitAmountCents: 500, interval: 'year', unit: 'student' }] },

  // ── Storage add-ons (sized so a full add-on still clears 20%) ───────────────────────────────────
  ...([['drive_250g', '250 GB extra storage', 349], ['drive_1t', '1 TB extra storage', 1299], ['drive_2t', '2 TB extra storage', 2499], ['drive_5t', '5 TB extra storage', 6199],
       ['pool_1t', '1 TB org storage pool', 1299], ['pool_5t', '5 TB org storage pool', 6199], ['pool_10t', '10 TB org storage pool', 12199], ['pool_25t', '25 TB org storage pool', 30999]] as const)
    .map(([sku, name, cents]): CatalogItem => ({ sku, name, kind: 'storage_addon', prices: [{ lookupKey: `plajah_${sku}_monthly_v2`, unitAmountCents: cents, interval: 'month' }] })),

  // ── One-time top-ups ────────────────────────────────────────────────────────────────────────────
  { sku: 'downloads_tb', name: 'Extra send downloads (this month)', kind: 'downloads_topup', prices: [{ lookupKey: 'plajah_downloads_tb_v2', unitAmountCents: 1299, unit: 'TB' }] },
  { sku: 'gpu_standard', name: 'Cloud GPU — Standard', kind: 'gpu_hours', prices: [{ lookupKey: 'plajah_gpu_standard_hour_v2', unitAmountCents: 129, unit: 'hour' }] },
  { sku: 'gpu_pro', name: 'Cloud GPU — Pro', kind: 'gpu_hours', prices: [{ lookupKey: 'plajah_gpu_pro_hour_v2', unitAmountCents: 249, unit: 'hour' }] },
  { sku: 'gpu_max', name: 'Cloud GPU — Max', kind: 'gpu_hours', prices: [{ lookupKey: 'plajah_gpu_max_hour_v2', unitAmountCents: 399, unit: 'hour' }] },
];

/** District minimum per year, in cents. */
export const DISTRICT_MIN_CENTS = 100_000;

/**
 * Prices that existing subscribers keep. Spark $4.99 / Glow $9.99 / Nova $14.99 live under these env vars;
 * their Stripe prices are never archived, and the webhook still maps them to tiers 1/2/3.
 */
export const LEGACY_PRICE_ENV: Record<1 | 2 | 3, string> = { 1: 'STRIPE_PRICE_TIER1', 2: 'STRIPE_PRICE_TIER2', 3: 'STRIPE_PRICE_TIER3' };

export const catalogItem = (sku: unknown): CatalogItem | undefined => CATALOG.find(i => i.sku === sku);

export function catalogPrice(sku: unknown, interval?: Interval): CatalogPrice | undefined {
  const item = catalogItem(sku);
  if (!item) return undefined;
  return item.prices.find(p => (interval ? p.interval === interval : true)) ?? (interval ? undefined : item.prices[0]);
}

/** Find the catalog entry behind a Stripe price's lookup key (webhooks use this to grant the plan). */
export function itemForLookupKey(lookupKey: unknown): { item: CatalogItem; price: CatalogPrice } | undefined {
  if (typeof lookupKey !== 'string') return undefined;
  for (const item of CATALOG) {
    const price = item.prices.find(p => p.lookupKey === lookupKey);
    if (price) return { item, price };
  }
  return undefined;
}

/** Plajah+ tier for a subscription price: new catalog prices by lookup key, legacy prices by env id. */
export function tierForPrice(price: { id?: string; lookup_key?: string | null }, env: Record<string, string | undefined>): 1 | 2 | 3 | undefined {
  const hit = itemForLookupKey(price.lookup_key ?? undefined);
  if (hit?.item.tier) return hit.item.tier;
  for (const t of [1, 2, 3] as const) if (price.id && env[LEGACY_PRICE_ENV[t]] === price.id) return t;
  return undefined;
}

/** Display helper: "$5.99" / "$119". */
export const formatCents = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;

// services/payments/catalogStripe.ts — server-side bridge from planCatalog.ts to Stripe price ids.
// Prices are found by lookup_key (created by scripts/stripeSyncCatalog.ts) and cached for 10 minutes.
import type Stripe from 'stripe';
import { catalogItem, catalogPrice, LEGACY_PRICE_ENV, type Interval } from './planCatalog';

const cache = new Map<string, { id: string; unitAmount: number; at: number }>();
const TTL = 10 * 60_000;

export async function priceForLookupKey(stripe: Stripe, lookupKey: string): Promise<{ id: string; unitAmount: number } | null> {
  const hit = cache.get(lookupKey);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const list = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  const p = list.data[0];
  if (!p) return null;
  const v = { id: p.id, unitAmount: Number(p.unit_amount) || 0, at: Date.now() };
  cache.set(lookupKey, v);
  return v;
}

/**
 * The Stripe price a NEW subscriber of `sku` pays. Falls back to the legacy env price for tiers 1–3 only when the
 * catalog price hasn't been created in this Stripe account yet, so checkout never breaks mid-rollout.
 */
export async function checkoutPriceFor(stripe: Stripe, sku: string, interval: Interval = 'month', env: Record<string, string | undefined> = process.env):
  Promise<{ id: string; unitAmount: number; source: 'catalog' | 'legacy' } | null> {
  const p = catalogPrice(sku, interval);
  if (p) {
    const found = await priceForLookupKey(stripe, p.lookupKey).catch(() => null);
    if (found) return { ...found, source: 'catalog' };
  }
  const tier = catalogItem(sku)?.tier;
  if (tier && interval === 'month') {
    const legacy = env[LEGACY_PRICE_ENV[tier]];
    if (legacy && legacy.startsWith('price_') && !legacy.startsWith('price_YOUR')) {
      const pr = await stripe.prices.retrieve(legacy).catch(() => null);
      if (pr) return { id: pr.id, unitAmount: Number(pr.unit_amount) || 0, source: 'legacy' };
    }
  }
  return null;
}

/**
 * Creator share for one billing period of a Plajah+ plan. Owner 2026-11-30: yearly billing is 2 months free and the
 * discount is shared — creators get 10 months of support, the same proportion of the price as monthly.
 */
export function creatorCentsFor(sku: string, interval: Interval): number {
  const c = catalogItem(sku)?.creatorCents ?? 0;
  return interval === 'year' ? c * 10 : c;
}

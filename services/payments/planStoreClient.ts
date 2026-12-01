// services/payments/planStoreClient.ts — browser calls behind the Plajah store's Plans section.
// Non-throwing: every call resolves to { ok, ... } so the store shows a message instead of breaking.
import { auth } from '../firebase';
import type { Interval } from './planCatalog';

export type Res<T> = ({ ok: true } & T) | { ok: false; error: string; status: number };

async function call<T>(method: string, url: string, body?: object): Promise<Res<T>> {
  try {
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    if (!token) return { ok: false, error: 'Sign in to buy a plan.', status: 401 };
    const res = await fetch(url, {
      method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json?.error || `Request failed (${res.status})`, status: res.status };
    return { ok: true, ...(json as T) };
  } catch {
    return { ok: false, error: 'Connection lost. Try again.', status: 0 };
  }
}

export interface StoreSub { subscriptionId: string; status: string; lines: { sku: string; quantity: number }[]; interval: Interval | null; cancelAtPeriodEnd: boolean; currentPeriodEnd: number }
export interface MyPlans {
  plus: { planId: string | null; tier: number; interval: string; cancelAtPeriodEnd: boolean; currentPeriodEnd: number; subscriptionId?: string; creators?: { uid: string; name: string }[] }[];
  personal: { plan: string | null; addOnSkus: string[]; subscriptions: StoreSub[] };
  downloadsTopupBytes: number;
  org: null | { orgId: string; plan: string | null; planSku: string | null; extraLocations: number; poolSkus: string[]; subscriptions: StoreSub[]; students: number };
}

const go = (r: Res<{ url: string }>): Res<{ url: string }> => {
  if (r.ok && r.url) window.location.href = r.url;
  return r;
};

/** sku → the billing periods ('month' | 'year' | 'once') that can really be bought now, at the catalog price. */
export type OnSale = Record<string, string[]>;

/** Public (works signed out). null = couldn't check: the store then shows every plan and checkout is the backstop. */
export async function plansOnSale(): Promise<OnSale | null> {
  try {
    const res = await fetch('/api/store/plan-prices');
    if (!res.ok) return null;
    const json: any = await res.json();
    return json && typeof json.onSale === 'object' ? json.onSale as OnSale : null;
  } catch { return null; }
}

/** Can this card be bought for this billing period? Unknown (null) means yes: the server still refuses bad prices. */
/** How a card is billed: one time, yearly only (district), monthly only (storage add-ons), or the Monthly/Yearly toggle. */
export type SalePeriod = 'once' | 'yearOnly' | 'monthOnly' | 'recurring';

export function cardOnSale(onSale: OnSale | null, sku: string, interval: Interval, period: SalePeriod): boolean {
  if (!onSale) return true;
  const ivs = onSale[sku] || [];
  return ivs.includes(period === 'once' ? 'once' : period === 'yearOnly' ? 'year' : period === 'monthOnly' ? 'month' : interval);
}

export const planStore = {
  onSale: plansOnSale,
  mine: (orgId?: string) => call<MyPlans>('GET', `/api/store/plans/mine${orgId ? `?orgId=${encodeURIComponent(orgId)}` : ''}`),
  /** Org/Business, Film, District, storage add-ons, downloads top-up. */
  checkout: async (b: { sku: string; interval?: Interval; orgId?: string; quantity?: number; extraLocations?: number }) =>
    go(await call<{ url: string }>('POST', '/api/store/plans/checkout', b)),
  portal: async (orgId?: string) => go(await call<{ url: string }>('POST', '/api/store/plans/portal', orgId ? { orgId } : {})),
  /** Plajah+ personal plans (existing route). creatorIds split the creator share evenly; none = it stays with Plajah. */
  plus: async (b: { sku: string; interval: Interval; creatorIds?: string[] }) =>
    go(await call<{ url: string }>('POST', '/api/stripe/create-checkout-session', { ...b, isMorph: false })),
  /** Plajah+ for an organization or business (existing route). */
  entityPlus: async (entityId: string, interval: Interval) =>
    go(await call<{ url: string }>('POST', `/api/plus/entity/${encodeURIComponent(entityId)}/checkout`, { interval })),
  /** Credit packs (existing route). */
  creditPack: async (packId: string) => go(await call<{ url: string }>('POST', '/api/gen-cloud/packs/checkout', { packId })),
  /**
   * Change the creators a Plajah+ plan backs. Free changes apply at once ({ changed }); one that removes a creator who
   * still gets paid sends you to a $2.99 checkout first (redirects).
   */
  changeCreators: async (subscriptionId: string, creatorIds: string[]) => {
    const r = await call<{ changed?: boolean; url?: string; feeCents?: number }>('POST', '/api/stripe/plus/creators', { subscriptionId, creatorIds });
    if (r.ok && r.url) window.location.href = r.url;
    return r;
  },
  /** Plajah+ billing portal (existing route). */
  plusPortal: async () => go(await call<{ url: string }>('POST', '/api/stripe/create-portal-session', {})),
};

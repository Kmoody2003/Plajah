// Shopper lab + tests: the real routes/shopperAccount.ts router on an in-memory store with sample purchases.
// Loaded by shopper-lab.vite.config.mjs (ssrLoadModule) and by tests/shopperAccount.test.ts.
import express from 'express';
import { createShopperRouter, createSharedListRouter, type ShopperDeps } from '../../routes/shopperAccount';
import { memoryCasStore, type CasStore } from '../../services/casCore';
import { fromCheckoutSession, fromInvoice, fromLicense, fromMerchOrder, fromStoreOrder, fromTicket } from '../../services/store/shopperCore';

const DAY = 86_400_000;

export function memoryStore() {
  const docs = new Map<string, Record<string, any>>();
  return {
    docs,
    get: async (path: string) => (docs.has(path) ? { ...docs.get(path)! } : null),
    patch: async (path: string, data: Record<string, unknown>) => { docs.set(path, { ...(docs.get(path) || {}), ...data }); return true; },
  };
}

/** Sample purchases from every source, as Plajah's records and Stripe would return them. */
export function samplePurchases(now: number) {
  const tok = 'a'.repeat(48);
  return {
    shop: [fromStoreOrder('so_1', { buyerId: 'lab_user', status: 'OUT_FOR_DELIVERY', subtotalCents: 4800, shippingCents: 599, taxCents: 0, fulfillment: 'SHIP', shopName: 'Sheri Sings Shop', items: JSON.stringify([{ title: 'Tour hoodie', qty: 1, unitAmount: 3800 }, { title: 'Signed poster', qty: 1, unitAmount: 1000 }]), createdAt: now - 3 * DAY, stripeSessionId: 'cs_shop1', statusToken: tok }),
      fromStoreOrder('so_2', { buyerId: 'lab_user', status: 'CONFIRMED', subtotalCents: 2500, shippingCents: 0, refundedCents: 1000, partiallyRefunded: true, fulfillment: 'PICKUP', shopName: 'Grace Café', items: JSON.stringify([{ title: 'Coffee beans', qty: 2, unitAmount: 1250 }]), createdAt: now - 12 * DAY })],
    merch: [fromMerchOrder('mo_1', { buyerUid: 'lab_user', status: 'fulfillment_submitted', title: 'Moody Studio tee', totalUsd: 29, createdAt: now - 20 * DAY, stripeSessionId: 'cs_merch1' })],
    tickets: [fromTicket('tkt_1', { holderUid: 'lab_user', eventTitle: 'Detroit Worship Night', tierName: 'General', quantity: 2, totalPriceCents: 5000, status: 'VALID', orderNumber: 'PLJ-8F2K1', createdAt: now - 6 * DAY })],
    content: [fromLicense('album_a1', { workKind: 'album', title: 'Morning Psalms (Deluxe)', creatorName: 'Sheri Sings', priceCents: 999, currency: 'usd', issuedAt: now - 30 * DAY }, now),
      fromLicense('film_f1', { workKind: 'film', title: 'The Long Road', grant: 'RENTAL', priceCents: 399, issuedAt: now - 40 * DAY, revokedAt: now - 39 * DAY, revokeReason: 'refund' }, now)],
    stripe: [
      fromCheckoutSession({ id: 'cs_shop1', status: 'complete', payment_status: 'paid', mode: 'payment', amount_total: 5399, currency: 'usd', created: Math.floor((now - 3 * DAY) / 1000), metadata: { type: 'store_order', uid: 'lab_user' }, payment_intent: { id: 'pi_shop1', latest_charge: { amount_refunded: 0, receipt_url: 'https://pay.stripe.com/receipts/lab_shop1' } } }),
      fromCheckoutSession({ id: 'cs_pack1', status: 'complete', payment_status: 'paid', mode: 'payment', amount_total: 2000, currency: 'usd', created: Math.floor((now - 8 * DAY) / 1000), metadata: { type: 'gencloud_pack', uid: 'lab_user', title: 'Creator credit pack' }, payment_intent: { id: 'pi_pack1', latest_charge: { amount_refunded: 0, receipt_url: 'https://pay.stripe.com/receipts/lab_pack1' } } }),
      fromCheckoutSession({ id: 'cs_top1', status: 'complete', payment_status: 'paid', mode: 'payment', amount_total: 1000, currency: 'usd', created: Math.floor((now - 2 * DAY) / 1000), metadata: { type: 'plan_catalog', sku: 'downloads_tb', quantity: '1', uid: 'lab_user' }, payment_intent: { id: 'pi_top1', latest_charge: { amount_refunded: 0, receipt_url: 'https://pay.stripe.com/receipts/lab_top1' } } }),
      fromCheckoutSession({ id: 'cs_sub1', status: 'complete', payment_status: 'paid', mode: 'subscription', subscription: 'sub_drive', amount_total: 499, currency: 'usd', created: Math.floor((now - 40 * DAY) / 1000), metadata: { type: 'plan_catalog', sku: 'drive_1t', uid: 'lab_user' } }),
      fromInvoice({ id: 'in_1', status: 'paid', amount_paid: 499, currency: 'usd', billing_reason: 'subscription_cycle', created: Math.floor((now - 10 * DAY) / 1000), subscription: 'sub_drive', subscription_details: { metadata: { type: 'plan_catalog', sku: 'drive_1t' } }, lines: { data: [{ description: '1 × Extra storage 1 TB (at $4.99 / month)' }] }, hosted_invoice_url: 'https://invoice.stripe.com/i/lab_in1', invoice_pdf: 'https://pay.stripe.com/invoice/lab_in1/pdf' })!,
      fromInvoice({ id: 'in_2', status: 'paid', amount_paid: 2000, currency: 'usd', billing_reason: 'subscription_cycle', created: Math.floor((now - 9 * DAY) / 1000), subscription: 'sub_plus', subscription_details: { metadata: { type: 'plajahplus' } }, lines: { data: [{ description: '1 × Plajah+ All Access (at $20.00 / month)' }] }, hosted_invoice_url: 'https://invoice.stripe.com/i/lab_in2' })!,
    ],
  };
}

/** The real router with in-memory storage and a header-based fake sign-in (x-lab-uid). */
export function labApp(opts: { now?: () => number; store?: ReturnType<typeof memoryStore>; failSource?: string; failWrites?: () => boolean; stripePurchases?: ShopperDeps['stripePurchases'] } = {}) {
  const store = opts.store || memoryStore();
  // Account docs behind compare-and-swap; get() yields, so parallel requests really race (like two Cloud Run instances).
  const cas = memoryCasStore();
  const accounts: CasStore = { get: k => cas.get(k), put: (k, p, v) => (opts.failWrites?.() ? Promise.resolve('error' as const) : cas.put(k, p, v)) };
  const now = opts.now || (() => Date.now());
  let n = 0;
  const deps: ShopperDeps = {
    store,
    accounts,
    records: {
      shop: async () => samplePurchases(now()).shop,
      merch: async () => samplePurchases(now()).merch,
      tickets: async () => { if (opts.failSource === 'tickets') throw new Error('lab: tickets down'); return samplePurchases(now()).tickets; },
      content: async () => samplePurchases(now()).content,
    },
    stripePurchases: opts.stripePurchases || (async () => samplePurchases(now()).stripe),
    displayName: async () => 'Lab Owner',
    token: () => (++n).toString(16).padStart(40, 'c'),
    listId: () => `l_lab${(++n).toString(36).padStart(4, '0')}`,
    now,
  };
  const app = express();
  app.use(express.json());
  const fakeAuth = (req: any, res: any, next: any) => {
    const uid = String(req.headers['x-lab-uid'] || '');
    if (!uid) return res.status(401).json({ error: 'Sign in.' });
    req.uid = uid; req.email = 'lab@example.test'; req.emailVerified = req.headers['x-lab-unverified'] !== '1';
    next();
  };
  app.use('/api/store/me', fakeAuth, createShopperRouter(deps));
  app.use('/api/store/shared-lists', createSharedListRouter({ store, accounts, displayName: deps.displayName, now }));
  return { app, store, cas, deps };
}

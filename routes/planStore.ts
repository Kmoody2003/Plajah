// routes/planStore.ts — the Plajah store's plan checkout (mounted at /api/store/plans behind authMiddleware).
//
//   POST /checkout { sku, interval?, orgId?, quantity?, extraLocations? } → { url }   Stripe Checkout
//   GET  /mine?orgId=                                                        → what the caller (and that org) has
//   POST /portal { orgId? }                                                  → { url } Stripe billing portal
//
// Covers org / Business plans (+ locations), Film, District, storage add-ons and the downloads top-up.
// Plajah+ personal plans, Plajah+ for orgs and credit packs keep their own routes; cloud GPU is Coming soon.
// Prices come from services/payments/planCatalog.ts by lookup key — nothing here sets an amount.
// Grants happen in the Stripe webhook (onPlanCatalogCheckout / onPlanCatalogSubscription), never on redirect.
import { Router } from 'express';
import type Stripe from 'stripe';
import { catalogItem, catalogPrice } from '../services/payments/planCatalog';
import {
  addTopup, applySubscription, entryOf, hasLiveKind, liveEntries, planCheckout, targetsFor,
  type GrantTarget, type StripeSubLike,
} from '../services/payments/planGrants';
import { usageMonth } from '../services/drive/transfers';

export interface PlanStoreDeps {
  stripe: () => Stripe;
  priceId: (lookupKey: string) => Promise<{ id: string; unitAmount: number } | null>;
  store: { get: (path: string) => Promise<Record<string, any> | null>; patch: (path: string, data: Record<string, unknown>) => Promise<boolean> };
  /** Finance access to an org (owner, IT admin, finance staff, Plajah admin). */
  canBillOrg: (uid: string, orgId: string) => Promise<{ ok: true; name?: string } | { ok: false; status: number; error: string }>;
  /** Plajah+ rows for the caller (for "Your plans"). */
  plusRows?: (uid: string) => Promise<Record<string, any>[]>;
  origin: (req: any) => string;
  now: () => number;
}

const ID_RE = /^[A-Za-z0-9_-]{4,128}$/;
const pathFor = (target: GrantTarget, key: string) => `${target}/${key}`;

export function createPlanStoreRouter(deps: PlanStoreDeps): Router {
  const r = Router();

  r.post('/checkout', async (req: any, res) => {
    try {
      const uid = String(req.uid || '');
      if (!uid || req.isAnonymous) return res.status(401).json({ error: 'Sign in to buy a plan.' });
      const body = req.body || {};
      const orgId = typeof body.orgId === 'string' && ID_RE.test(body.orgId) ? body.orgId : undefined;
      const plan = planCheckout({ sku: String(body.sku || ''), interval: body.interval, orgId, quantity: body.quantity, extraLocations: body.extraLocations });
      if (plan.ok === false) return res.status(plan.status).json({ error: plan.error });
      const item = catalogItem(body.sku)!;

      if (plan.buyer === 'org') {
        const who = await deps.canBillOrg(uid, orgId!);
        if (who.ok === false) return res.status(who.status).json({ error: who.status === 403 ? 'Only the organization’s owner or finance team can buy plans for it.' : who.error });
      }

      // One base plan per buyer: more locations or a different plan go through Manage billing.
      if (item.kind === 'org_plan' && hasLiveKind(await deps.store.get(pathFor('orgDrive', orgId!)), ['org_plan']))
        return res.status(409).json({ error: 'This organization already has a plan. Use Manage billing to add locations or switch.' });
      if (item.kind === 'film' && hasLiveKind(await deps.store.get(pathFor('driveAccounts', uid)), ['film']))
        return res.status(409).json({ error: 'You already have Plajah Film. Use Manage billing to switch.' });
      if (item.kind === 'district' && hasLiveKind(await deps.store.get(pathFor('academiaDistricts', orgId!)), ['district']))
        return res.status(409).json({ error: 'This district already has a plan. Use Manage billing to change seats.' });

      const lineItems: { price: string; quantity: number }[] = [];
      for (const l of plan.lines) {
        const p = catalogPrice(l.sku, l.interval);
        const found = p ? await deps.priceId(p.lookupKey).catch(() => null) : null;
        if (!found) return res.status(503).json({ error: `${catalogItem(l.sku)?.name || 'This plan'} isn’t on sale yet. Try again soon.` });
        lineItems.push({ price: found.id, quantity: l.quantity });
      }

      const interval = plan.lines[0].interval || '';
      const meta: Record<string, string> = {
        type: 'plan_catalog', sku: item.sku, kind: item.kind, buyer: plan.buyer, uid,
        ...(orgId && plan.buyer === 'org' ? { orgId } : {}),
        ...(interval ? { interval } : {}),
        quantity: String(plan.lines.reduce((t, l) => (l.sku === item.sku ? l.quantity : t), 1)),
      };
      const origin = deps.origin(req);
      const session = await deps.stripe().checkout.sessions.create({
        mode: plan.mode,
        payment_method_types: ['card'],
        line_items: lineItems,
        ...(req.email ? { customer_email: String(req.email) } : {}),
        success_url: `${origin}/?view=store&store=plans&checkout=success&sku=${encodeURIComponent(item.sku)}`,
        cancel_url: `${origin}/?view=store&store=plans&checkout=cancelled`,
        metadata: meta,
        ...(plan.mode === 'subscription' ? { subscription_data: { metadata: meta } } : { payment_intent_data: { metadata: meta } }),
      } as any);
      res.json({ url: session.url });
    } catch (e: any) {
      console.error('[planStore] checkout failed:', e?.message || e);
      res.status(500).json({ error: 'Could not start checkout. Try again.' });
    }
  });

  r.get('/mine', async (req: any, res) => {
    try {
      const uid = String(req.uid || '');
      if (!uid) return res.status(401).json({ error: 'Sign in.' });
      const orgId = typeof req.query.orgId === 'string' && ID_RE.test(req.query.orgId) ? req.query.orgId : '';
      const [drive, plus, top] = await Promise.all([
        deps.store.get(pathFor('driveAccounts', uid)),
        deps.plusRows ? deps.plusRows(uid).catch(() => []) : Promise.resolve([]),
        deps.store.get(`driveSendTopups/${uid}_${usageMonth(deps.now())}`),
      ]);
      let org: Record<string, unknown> | null = null;
      if (orgId) {
        const who = await deps.canBillOrg(uid, orgId);
        if (who.ok) {
          const [od, ad] = await Promise.all([deps.store.get(pathFor('orgDrive', orgId)), deps.store.get(pathFor('academiaDistricts', orgId))]);
          org = { orgId, plan: od?.plan ?? null, planSku: od?.planSku ?? null, extraLocations: Number(od?.extraLocations) || 0, poolSkus: od?.poolSkus || [],
            subscriptions: [...liveEntries(od), ...liveEntries(ad)].map(strip), students: Number(ad?.students) || 0 };
        }
      }
      const livePlus = plus.filter(p => ['active', 'trialing', 'past_due'].includes(String(p.status)));
      res.set('Cache-Control', 'private, no-store').json({
        plus: livePlus.map(p => ({ planId: p.planId || null, tier: Number(p.tier) || 0, interval: p.billingInterval || 'month', cancelAtPeriodEnd: !!p.cancelAtPeriodEnd, currentPeriodEnd: Number(p.currentPeriodEnd) || 0 })),
        personal: { plan: drive?.plan ?? null, addOnSkus: drive?.addOnSkus || [], subscriptions: liveEntries(drive).map(strip) },
        downloadsTopupBytes: Number(top?.topupBytes) || 0,
        org,
      });
    } catch (e: any) {
      console.error('[planStore] mine failed:', e?.message || e);
      res.status(500).json({ error: 'Could not load your plans.' });
    }
  });

  r.post('/portal', async (req: any, res) => {
    try {
      const uid = String(req.uid || '');
      if (!uid) return res.status(401).json({ error: 'Sign in.' });
      const orgId = typeof req.body?.orgId === 'string' && ID_RE.test(req.body.orgId) ? req.body.orgId : '';
      let docs: (Record<string, any> | null)[];
      if (orgId) {
        const who = await deps.canBillOrg(uid, orgId);
        if (who.ok === false) return res.status(who.status).json({ error: who.error });
        docs = await Promise.all([deps.store.get(pathFor('orgDrive', orgId)), deps.store.get(pathFor('academiaDistricts', orgId))]);
      } else {
        docs = [await deps.store.get(pathFor('driveAccounts', uid))];
      }
      const customer = docs.flatMap(d => liveEntries(d)).map(e => e.customer).find(Boolean);
      if (!customer) return res.status(404).json({ error: 'No store billing found.' });
      const s = await deps.stripe().billingPortal.sessions.create({ customer, return_url: `${deps.origin(req)}/?view=store&store=plans` });
      res.json({ url: s.url });
    } catch (e: any) {
      console.error('[planStore] portal failed:', e?.message || e);
      res.status(500).json({ error: 'Could not open billing. Try again.' });
    }
  });

  return r;
}

const strip = (e: { subscriptionId: string; lines: { sku: string; quantity: number }[]; interval?: string; cancelAtPeriodEnd?: boolean; currentPeriodEnd?: number; status: string }) =>
  ({ subscriptionId: e.subscriptionId, status: e.status, lines: e.lines, interval: e.interval || null, cancelAtPeriodEnd: !!e.cancelAtPeriodEnd, currentPeriodEnd: e.currentPeriodEnd || 0 });

// ── Webhook side (called from server.ts /api/stripe/webhook) ───────────────────────────────────────

export interface PlanWebhookDeps {
  store: PlanStoreDeps['store'];
  retrieveSubscription: (id: string) => Promise<StripeSubLike & { metadata?: Record<string, string> }>;
  /** Fresh checkout session (pinned API version) when a webhook payload lacks fields. */
  retrieveSession?: (id: string) => Promise<Record<string, any>>;
  now: () => number;
}

/**
 * customer.subscription.created/updated/deleted (and checkout completion): recompute every record the
 * subscription grants into. Safe to repeat. Throws when a write fails so Stripe redelivers.
 */
export async function onPlanCatalogSubscription(event: StripeSubLike & { metadata?: Record<string, string> | null }, deps: PlanWebhookDeps, fresh = false): Promise<'skip' | 'applied'> {
  if ((event.metadata || {}).type !== 'plan_catalog') return 'skip';
  // Events can arrive out of order (a late "active" after "canceled"), so grant from Stripe's current state.
  const sub = fresh ? event : await deps.retrieveSubscription(event.id);
  const meta = sub.metadata || event.metadata || {};
  const entry = entryOf(sub, deps.now());
  for (const target of targetsFor(entry.lines)) {
    const key = target === 'orgDrive' || target === 'academiaDistricts' ? meta.orgId : meta.uid;
    if (!key || !ID_RE.test(key)) throw new Error(`plan_catalog ${sub.id}: missing ${target} owner`);
    const path = pathFor(target, key);
    const doc = await deps.store.get(path);
    if (!(await deps.store.patch(path, applySubscription(target, doc, sub.id, entry)))) throw new Error(`plan_catalog ${sub.id}: write ${path} failed`);
  }
  return 'applied';
}

/** checkout.session.completed with metadata.type = 'plan_catalog'. */
export async function onPlanCatalogCheckout(session: any, deps: PlanWebhookDeps): Promise<'skip' | 'applied'> {
  const meta = session?.metadata || {};
  if (meta.type !== 'plan_catalog') return 'skip';
  if (session.mode === 'subscription') {
    const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
    if (!subId) throw new Error(`plan_catalog ${session.id}: no subscription`);
    return onPlanCatalogSubscription(await deps.retrieveSubscription(subId), deps, true);
  }
  // One-time: extra send downloads. Credited to the month the buyer paid in, keyed by session.
  if (meta.sku !== 'downloads_tb') return 'skip';
  // Events rendered at an old API version (the Stripe CLI uses 2019-09-09) have no payment_status: ask Stripe.
  if (session.payment_status === undefined && deps.retrieveSession) session = { ...session, ...(await deps.retrieveSession(String(session.id))) };
  if (session.payment_status !== 'paid') {
    console.warn('[planStore] downloads top-up not paid yet', session.id, session.payment_status);
    return 'skip';
  }
  const tb = Math.floor(Number(meta.quantity) || 0);
  const expected = (catalogPrice('downloads_tb')?.unitAmountCents || 0) * tb;
  if (!tb || Number(session.amount_total) !== expected) {
    console.warn('[planStore] downloads top-up amount mismatch', session.id, session.amount_total, expected);
    return 'skip';
  }
  if (!meta.uid || !ID_RE.test(meta.uid)) throw new Error(`plan_catalog ${session.id}: no buyer`);
  const paidAt = Number(session.created) ? Number(session.created) * 1000 : deps.now();
  const path = `driveSendTopups/${meta.uid}_${usageMonth(paidAt)}`;
  const doc = await deps.store.get(path);
  if (!(await deps.store.patch(path, { uid: meta.uid, month: usageMonth(paidAt), ...addTopup(doc, String(session.id), tb), updatedAt: deps.now() })))
    throw new Error(`plan_catalog ${session.id}: write ${path} failed`);
  return 'applied';
}

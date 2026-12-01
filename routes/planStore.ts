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
  addTopup, removeTopup, applySubscription, entryOf, hasLiveKind, liveEntries, planCheckout, targetsFor, LIVE_STATUSES,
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
  /** Create a Stripe customer (an org's own billing customer, so it is never a staff member's personal one). */
  createCustomer?: (p: { name?: string; email?: string; metadata: Record<string, string> }) => Promise<string>;
  /** A creator's public display name (for "Your plans": who your Plajah+ backs). */
  userName?: (uid: string) => Promise<string>;
  /** End a subscription at the end of the paid period (no more charges, nothing refunded). */
  endSubscription?: (subId: string) => Promise<void>;
  /** End the org's Plajah+ (0% sales fee) subscriptions too, when the org is deleted. Returns how many. */
  endEntityPlus?: (orgId: string) => Promise<number>;
  /** Stripe billing-portal configuration for store plans (cancel + card only), so buyers can't switch to arbitrary prices. */
  portalConfiguration?: string | (() => Promise<string | undefined>);
  origin: (req: any) => string;
  now: () => number;
}

const ID_RE = /^[A-Za-z0-9_-]{4,128}$/;

/** The Stripe customer behind any store subscription (live or ended) on these records. */
function customerIn(docs: (Record<string, any> | null)[]): string | undefined {
  for (const d of docs) for (const e of Object.values((d?.subs && typeof d.subs === 'object' ? d.subs : {}) as Record<string, any>))
    if (typeof e?.customer === 'string' && e.customer.startsWith('cus_')) return e.customer;
  return undefined;
}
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

      let orgName = '';
      if (plan.buyer === 'org') {
        const who = await deps.canBillOrg(uid, orgId!);
        if (who.ok === false) return res.status(who.status).json({ error: who.status === 403 ? 'Only the organization’s owner or finance team can buy plans for it.' : who.error });
        orgName = who.name || '';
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
        // Never charge a price other than the one the store shows (a stale or hand-made Stripe price under this key).
        if (!found || found.unitAmount !== p!.unitAmountCents) {
          if (found) console.error('[planStore] ALERT price mismatch', p!.lookupKey, found.unitAmount, p!.unitAmountCents);
          return res.status(503).json({ error: `${catalogItem(l.sku)?.name || 'This plan'} isn’t on sale yet. Try again soon.` });
        }
        lineItems.push({ price: found.id, quantity: l.quantity });
      }

      // One Stripe customer per buyer, so Manage billing shows every store subscription together. Org purchases reuse
      // the org's own customer only (never the purchaser's personal one: other finance staff open that portal).
      let customer: string | undefined;
      if (plan.buyer === 'org') {
        const od = await deps.store.get(pathFor('orgDrive', orgId!));
        customer = (typeof od?.stripeCustomerId === 'string' && od.stripeCustomerId.startsWith('cus_') ? od.stripeCustomerId : undefined)
          || customerIn([od, await deps.store.get(pathFor('academiaDistricts', orgId!))]);
        if (!customer && deps.createCustomer) {
          // The org's own customer: named for the org, receipts to the purchaser for now (they can change it in billing).
          customer = await deps.createCustomer({ name: orgName || undefined, email: req.email ? String(req.email) : undefined, metadata: { orgId: orgId!, plajah: 'org_billing' } });
          await deps.store.patch(pathFor('orgDrive', orgId!), { stripeCustomerId: customer });
        }
      } else {
        customer = customerIn([await deps.store.get(pathFor('driveAccounts', uid))])
          || (deps.plusRows ? (await deps.plusRows(uid).catch(() => [])).map(r => String(r.stripeCustomerId || '')).find(c => c.startsWith('cus_')) : undefined);
      }

      const interval = plan.lines[0].interval || '';
      const meta: Record<string, string> = {
        type: 'plan_catalog', sku: item.sku, kind: item.kind, buyer: plan.buyer, uid,
        ...(orgId && plan.buyer === 'org' ? { orgId } : {}),
        ...(interval ? { interval } : {}),
        quantity: String(plan.lines.reduce((t, l) => (l.sku === item.sku ? l.quantity : t), 1)),
      };
      const origin = deps.origin(req);
      const create = (cust?: string) => deps.stripe().checkout.sessions.create({
        mode: plan.mode,
        payment_method_types: ['card'],
        line_items: lineItems,
        ...(cust ? { customer: cust } : req.email ? { customer_email: String(req.email) } : {}),
        success_url: `${origin}/?view=store&store=plans&checkout=success&sku=${encodeURIComponent(item.sku)}`,
        cancel_url: `${origin}/?view=store&store=plans&checkout=cancelled`,
        metadata: meta,
        ...(plan.mode === 'subscription' ? { subscription_data: { metadata: meta } } : { payment_intent_data: { metadata: meta } }),
      } as any);
      // A stored customer from another Stripe mode/account (test-mode residue) or one deleted in Stripe: start fresh.
      const session = await create(customer).catch((e: any) => {
        if (customer && (e?.code === 'resource_missing' || /no such customer/i.test(String(e?.message)))) return create(undefined);
        throw e;
      });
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
        // No catch: if Plajah+ can't be read, say so rather than show a paying member as having none.
        deps.plusRows ? deps.plusRows(uid) : Promise.resolve([]),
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
        plus: await Promise.all(livePlus.map(async p => {
          const ids: string[] = p.isMorph === true ? [] : (Array.isArray(p.creatorIds) && p.creatorIds.length ? p.creatorIds : p.boundCreatorId ? [p.boundCreatorId] : []).map(String).slice(0, 5);
          const creators = await Promise.all(ids.map(async uid => ({ uid, name: deps.userName ? await deps.userName(uid).catch(() => 'Creator') : 'Creator' })));
          return { planId: p.planId || null, tier: Number(p.tier) || 0, interval: p.billingInterval || 'month', cancelAtPeriodEnd: !!p.cancelAtPeriodEnd,
            currentPeriodEnd: Number(p.currentPeriodEnd) || 0, subscriptionId: String(p.stripeSubscriptionId || ''), creators };
        })),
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
      const own = orgId && typeof docs[0]?.stripeCustomerId === 'string' && docs[0].stripeCustomerId.startsWith('cus_') ? docs[0].stripeCustomerId : undefined;
      const customer = own || docs.flatMap(d => liveEntries(d)).map(e => e.customer).find(Boolean);
      if (!customer) return res.status(404).json({ error: 'No store billing found.' });
      const configuration = typeof deps.portalConfiguration === 'function' ? await deps.portalConfiguration() : deps.portalConfiguration;
      const s = await deps.stripe().billingPortal.sessions.create({ customer, ...(configuration ? { configuration } : {}), return_url: `${deps.origin(req)}/?view=store&store=plans` });
      res.json({ url: s.url });
    } catch (e: any) {
      console.error('[planStore] portal failed:', e?.message || e);
      res.status(500).json({ error: 'Could not open billing. Try again.' });
    }
  });

  /**
   * The org is being deleted (the browser calls this first): end every store plan and Plajah+ it pays for at the end of
   * the paid period, so a deleted org is never billed again. Deletion stops if this fails.
   */
  r.post('/close-org', async (req: any, res) => {
    try {
      const uid = String(req.uid || '');
      const orgId = typeof req.body?.orgId === 'string' && ID_RE.test(req.body.orgId) ? req.body.orgId : '';
      if (!uid || !orgId) return res.status(400).json({ error: 'Pick the organization.' });
      const who = await deps.canBillOrg(uid, orgId);
      if (who.ok === false) return res.status(who.status).json({ error: who.error });
      if (!deps.endSubscription) return res.status(503).json({ error: 'Billing can’t be stopped right now. Try again.' });
      const docs = await Promise.all([deps.store.get(pathFor('orgDrive', orgId)), deps.store.get(pathFor('academiaDistricts', orgId))]);
      const live = docs.flatMap(d => liveEntries(d)).filter(e => !e.cancelAtPeriodEnd);
      for (const e of live) await deps.endSubscription(e.subscriptionId);
      const plus = deps.endEntityPlus ? await deps.endEntityPlus(orgId) : 0;
      res.json({ ended: live.length + plus });
    } catch (e: any) {
      console.error('[planStore] close-org failed:', e?.message || e);
      res.status(500).json({ error: 'Couldn’t stop this organization’s billing. Nothing was deleted. Try again.' });
    }
  });

  return r;
}

const strip = (e: { subscriptionId: string; lines: { sku: string; quantity: number }[]; interval?: string; cancelAtPeriodEnd?: boolean; currentPeriodEnd?: number; status: string }) =>
  ({ subscriptionId: e.subscriptionId, status: e.status, lines: e.lines, interval: e.interval || null, cancelAtPeriodEnd: !!e.cancelAtPeriodEnd, currentPeriodEnd: e.currentPeriodEnd || 0 });

// ── Admin: store alerts (mounted at /api/admin/store-alerts behind authMiddleware + requireVerifiedAdmin) ─

export interface PlanAlertsDeps {
  list: () => Promise<{ id: string; data: Record<string, any> }[]>;
  get: (path: string) => Promise<Record<string, any> | null>;
  patch: (path: string, data: Record<string, unknown>) => Promise<boolean>;
  now: () => number;
}

/** GET / → open alerts first, newest first (resolved ones after). POST /:id/resolve { note } marks one handled. */
export function createPlanAlertsRouter(deps: PlanAlertsDeps): Router {
  const r = Router();
  r.get('/', async (_req, res) => {
    try {
      const rows = (await deps.list()).map(d => ({ id: d.id, ...d.data }));
      rows.sort((a: any, b: any) => (Number(!!a.resolved) - Number(!!b.resolved)) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
      res.set('Cache-Control', 'private, no-store').json({ alerts: rows.slice(0, 300) });
    } catch (e: any) {
      console.error('[planStore] alerts list failed:', e?.message || e);
      res.status(500).json({ error: 'Could not load store alerts.' });
    }
  });
  r.post('/:id/resolve', async (req: any, res) => {
    const id = String(req.params.id || '');
    if (!/^[A-Za-z0-9_-]{4,200}$/.test(id)) return res.status(400).json({ error: 'Unknown alert.' });
    if (!(await deps.get(`planStoreAlerts/${id}`))) return res.status(404).json({ error: 'Unknown alert.' });
    const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 500) : '';
    const ok = await deps.patch(`planStoreAlerts/${id}`, { resolved: true, resolvedAt: deps.now(), resolvedBy: String(req.uid || ''), note });
    if (!ok) return res.status(503).json({ error: 'Could not save. Try again.' });
    res.json({ ok: true });
  });
  return r;
}

// ── Webhook side (called from server.ts /api/stripe/webhook) ───────────────────────────────────────

type Doc = Record<string, any>;
type Mutate = (doc: Doc | null) => Record<string, unknown> | null;

export interface PlanWebhookDeps {
  store: PlanStoreDeps['store'];
  /** Compare-and-set update (see makeCasUpdate). mutate returns the patch, or null to leave the doc alone. */
  update?: (path: string, mutate: Mutate) => Promise<boolean>;
  retrieveSubscription: (id: string) => Promise<StripeSubLike & { metadata?: Record<string, string> }>;
  /** Fresh checkout session (pinned API version) when a webhook payload lacks fields. */
  retrieveSession?: (id: string) => Promise<Record<string, any>>;
  /** Cancel a duplicate base-plan subscription now and refund what it charged. */
  cancelDuplicate?: (subId: string) => Promise<void>;
  /** The checkout session that took a payment intent (top-up refunds/disputes). */
  sessionForPaymentIntent?: (paymentIntentId: string) => Promise<Record<string, any> | null>;
  /** The subscription a charge paid for (via its invoice). */
  subscriptionForCharge?: (chargeId: string) => Promise<string | null>;
  cancelSubscription?: (subId: string) => Promise<void>;
  /** Something a person must look at (charged but not granted, duplicate refunded). Server-only collection. */
  alert?: (id: string, data: Record<string, unknown>) => Promise<void>;
  /** Safety net: does the org still exist? A plan renewing for a deleted org is set to end. */
  orgExists?: (orgId: string) => Promise<boolean>;
  endSubscription?: (subId: string) => Promise<void>;
  now: () => number;
}

/**
 * Compare-and-set on one doc: read with its updateTime, write only if nobody wrote since, retry on conflict.
 * Two webhooks for the same org or person (two add-ons cancelled at once) can no longer overwrite each other.
 */
export function makeCasUpdate(io: {
  getVersioned: (path: string) => Promise<{ data: Doc; updateTime: string } | null>;
  commit: (w: { path: string; data: Record<string, unknown>; mask: string[]; updateTime?: string; mustNotExist?: boolean }) => Promise<{ ok: boolean; conflict: boolean }>;
}, tries = 6) {
  return async (path: string, mutate: Mutate): Promise<boolean> => {
    for (let i = 0; i < tries; i++) {
      const cur = await io.getVersioned(path);
      const patch = mutate(cur?.data ?? null);
      if (!patch) return true;
      const r = await io.commit({ path, data: patch, mask: Object.keys(patch), ...(cur ? { updateTime: cur.updateTime } : { mustNotExist: true }) });
      if (r.ok) return true;
      if (!r.conflict) return false;
    }
    return false;
  };
}

async function updateDoc(deps: PlanWebhookDeps, path: string, mutate: Mutate): Promise<boolean> {
  if (deps.update) return deps.update(path, mutate);
  const doc = await deps.store.get(path);
  const patch = mutate(doc);
  return patch ? deps.store.patch(path, patch) : true;
}

/** One base plan per owner: a second live org plan or Film plan is a duplicate purchase. */
const DUP_KIND: Partial<Record<GrantTarget, string>> = { orgDrive: 'org_plan', driveAccounts: 'film' };
const idOf = (x: any): string => (typeof x === 'string' ? x : x?.id ? String(x.id) : '');

/**
 * customer.subscription.updated/deleted (and checkout completion): recompute every record the subscription
 * grants into, including records it USED to grant into (a portal switch from Film to storage must take Film's
 * credits back). Safe to repeat, in any order. Throws when a write fails so Stripe redelivers.
 */
export async function onPlanCatalogSubscription(event: StripeSubLike & { metadata?: Record<string, string> | null }, deps: PlanWebhookDeps, fresh = false): Promise<'skip' | 'applied' | 'duplicate'> {
  if ((event.metadata || {}).type !== 'plan_catalog') return 'skip';
  // Events can arrive out of order (a late "active" after "canceled"), so grant from Stripe's current state.
  const sub = fresh ? event : await deps.retrieveSubscription(event.id);
  const meta = sub.metadata || event.metadata || {};
  const entry = entryOf(sub, deps.now());
  const wanted = new Set(targetsFor(entry.lines));
  const owners: [GrantTarget, string | undefined][] = [
    ['driveAccounts', meta.uid], ['genCloudAccounts', meta.uid], ['orgDrive', meta.orgId], ['academiaDistricts', meta.orgId],
  ];
  for (const t of wanted) {
    const key = owners.find(o => o[0] === t)?.[1];
    if (!key || !ID_RE.test(key)) throw new Error(`plan_catalog ${sub.id}: missing ${t} owner`);
  }
  const live = LIVE_STATUSES.includes(entry.status);
  let duplicate = false;
  for (const [target, key] of owners) {
    if (!key || !ID_RE.test(key)) continue;
    const path = pathFor(target, key);
    const ok = await updateDoc(deps, path, doc => {
      const known = !!(doc?.subs && typeof doc.subs === 'object' && doc.subs[sub.id]);
      if (!wanted.has(target) && !known) return null;
      const kind = DUP_KIND[target];
      if (live && kind && entry.lines.some(l => catalogItem(l.sku)?.kind === kind) && hasLiveKind(doc, [kind], sub.id)) duplicate = true;
      return applySubscription(target, doc, sub.id, duplicate ? { ...entry, status: 'duplicate' } : entry);
    });
    if (!ok) throw new Error(`plan_catalog ${sub.id}: write ${path} failed`);
  }
  if (live && !entry.cancelAtPeriodEnd && meta.orgId && ID_RE.test(meta.orgId) && deps.orgExists && deps.endSubscription
    && !(await deps.orgExists(meta.orgId).catch(() => true))) {
    // The org was deleted without closing its billing (or before close-org existed): stop charging it.
    await deps.endSubscription(sub.id);
    await deps.alert?.(`orphan_${sub.id}`, { kind: 'deleted_org_plan_ended', subscriptionId: sub.id, orgId: meta.orgId });
  }
  if (duplicate) {
    // Billed twice for the same base plan (two tabs, two finance staff): cancel this one and refund it.
    await deps.alert?.(`duplicate_${sub.id}`, { kind: 'duplicate_plan', subscriptionId: sub.id, uid: meta.uid || '', orgId: meta.orgId || '', sku: meta.sku || '' });
    if (deps.cancelDuplicate) await deps.cancelDuplicate(sub.id);
    return 'duplicate';
  }
  return 'applied';
}

/** checkout.session.completed with metadata.type = 'plan_catalog'. */
export async function onPlanCatalogCheckout(session: any, deps: PlanWebhookDeps): Promise<'skip' | 'applied' | 'duplicate'> {
  const meta = session?.metadata || {};
  if (meta.type !== 'plan_catalog') return 'skip';
  if (session.mode === 'subscription') {
    const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
    if (!subId) throw new Error(`plan_catalog ${session.id}: no subscription`);
    return onPlanCatalogSubscription(await deps.retrieveSubscription(subId), deps, true);
  }
  // One-time: extra send downloads. Credited to the month the webhook lands in (about when it was paid), keyed by session.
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
    // Charged, but not the amount the catalog says (price drift, tax, discount): never drop it silently.
    console.error('[planStore] ALERT downloads top-up amount mismatch', session.id, session.amount_total, expected);
    await deps.alert?.(`topup_${session.id}`, { kind: 'topup_amount_mismatch', sessionId: String(session.id), uid: meta.uid || '', paidCents: Number(session.amount_total) || 0, expectedCents: expected, tb });
    return 'skip';
  }
  if (!meta.uid || !ID_RE.test(meta.uid)) throw new Error(`plan_catalog ${session.id}: no buyer`);
  const paidAt = deps.now();
  const path = `driveSendTopups/${meta.uid}_${usageMonth(paidAt)}`;
  const ok = await updateDoc(deps, path, doc => ({ uid: meta.uid, month: usageMonth(paidAt), ...addTopup(doc, String(session.id), tb), updatedAt: deps.now() }));
  if (!ok) throw new Error(`plan_catalog ${session.id}: write ${path} failed`);
  return 'applied';
}

/**
 * charge.refunded / charge.dispute.created. A fully refunded or disputed downloads top-up is taken back. A disputed
 * store subscription payment cancels the subscription (its grants end through the deleted webhook). Partial refunds
 * on subscriptions (prorations) change nothing.
 */
export async function onPlanCatalogRefund(charge: any, deps: PlanWebhookDeps, disputed = false): Promise<'skip' | 'revoked' | 'cancelled'> {
  const pi = idOf(charge?.payment_intent);
  if (pi && deps.sessionForPaymentIntent) {
    const s = await deps.sessionForPaymentIntent(pi);
    if (s?.metadata?.type === 'plan_catalog' && s.metadata.sku === 'downloads_tb') {
      const full = disputed || Number(charge.amount_refunded) >= Number(charge.amount);
      const uid = String(s.metadata.uid || '');
      if (!full || !ID_RE.test(uid)) return 'skip';
      const months = new Set([usageMonth(Number(s.created) * 1000 || deps.now()), usageMonth(deps.now())]);
      for (const m of months) {
        const path = `driveSendTopups/${uid}_${m}`;
        const ok = await updateDoc(deps, path, doc => (doc?.topups && doc.topups[String(s.id)] !== undefined
          ? { ...removeTopup(doc, String(s.id)), updatedAt: deps.now() } : null));
        if (!ok) throw new Error(`plan_catalog refund ${s.id}: write ${path} failed`);
      }
      return 'revoked';
    }
  }
  if (disputed && deps.subscriptionForCharge && deps.cancelSubscription && charge?.id) {
    const subId = await deps.subscriptionForCharge(String(charge.id));
    if (subId) {
      const sub = await deps.retrieveSubscription(subId);
      if (sub.metadata?.type === 'plan_catalog' && LIVE_STATUSES.includes(String(sub.status))) {
        await deps.cancelSubscription(subId);
        await deps.alert?.(`dispute_${subId}`, { kind: 'disputed_plan_cancelled', subscriptionId: subId, chargeId: String(charge.id) });
        return 'cancelled';
      }
    }
  }
  return 'skip';
}

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { applySubscription, planCheckout, targetsFor, addTopup, hasLiveKind, entryOf, liveEntries, TB } from '../services/payments/planGrants';
import { createPlanStoreRouter, createPlanAlertsRouter, onPlanCatalogCheckout, onPlanCatalogSubscription, onPlanCatalogRefund, makeCasUpdate, type PlanStoreDeps } from '../routes/planStore';
import { planBaseBytes } from '../services/drive/allocation';
import { storeSections, creditsInOutputs, cardFor } from '../services/payments/planStoreCopy';
import { catalogItem, catalogPrice, itemForLookupKey } from '../services/payments/planCatalog';
import { orgPoolBytes, personalAllowance } from '../services/drive/allocation';
import { INCLUDED_BYTES, ORG_LOCATION_BYTES, TiB } from '../services/drive/plans';
import { monthlyCreditsFor } from '../services/genCloud/tiers';

const sub = (id: string, status: string, items: [string, number][], metadata: Record<string, string> = {}) => ({
  id, status, customer: 'cus_1', current_period_end: 1_900_000_000, cancel_at_period_end: false, metadata,
  items: { data: items.map(([sku, quantity]) => ({ quantity, price: { lookup_key: catalogPrice(sku, sku === 'district' ? 'year' : 'month')!.lookupKey, recurring: { interval: 'month' } } })) },
});

// ── Checkout rules ──────────────────────────────────────────────────────────────────────────────────

test('planCheckout: org plan with locations, business uses its own location price', () => {
  const r = planCheckout({ sku: 'org', interval: 'year', orgId: 'org_1', extraLocations: 2 });
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.lines, [{ sku: 'org', interval: 'year', quantity: 1 }, { sku: 'org_location', interval: 'year', quantity: 2 }]);
  const b = planCheckout({ sku: 'business', orgId: 'org_1', extraLocations: 1 });
  assert.equal(b.ok && b.lines[1].sku, 'business_location');
  assert.equal(planCheckout({ sku: 'org' }).ok, false, 'needs an org');
  assert.equal(planCheckout({ sku: 'org', orgId: 'o', extraLocations: 99 }).ok, false);
});

test('planCheckout: GPU is coming soon, Plajah+ and unknown skus are refused here', () => {
  const g = planCheckout({ sku: 'gpu_pro' });
  assert.equal(g.ok, false);
  assert.equal(!g.ok && g.status, 403);
  assert.equal(planCheckout({ sku: 'spark' }).ok, false);
  assert.equal(planCheckout({ sku: 'nope' }).ok, false);
});

test('planCheckout: district is not for sale yet, downloads top-up is one-time, storage is monthly', () => {
  const d = planCheckout({ sku: 'district', orgId: 'o', quantity: 300 });
  assert.equal(d.ok === false ? d.status : 0, 403, 'nothing reads a district record yet, so it must not take money');
  const t = planCheckout({ sku: 'downloads_tb', quantity: 3 });
  assert.equal(t.ok && t.mode, 'payment');
  assert.equal(planCheckout({ sku: 'downloads_tb', quantity: 11 }).ok, false);
  const s = planCheckout({ sku: 'drive_1t', interval: 'year' });
  assert.deepEqual(s.ok && s.lines, [{ sku: 'drive_1t', interval: 'month', quantity: 1 }]);
  assert.equal(planCheckout({ sku: 'pool_5t' }).ok, false, 'org pools need an org');
});

// ── Grants ──────────────────────────────────────────────────────────────────────────────────────────

test('grants: org plan + locations + pool size the org storage and credits; cancel reverts to base', () => {
  const existing = { plan: null, poolSkus: ['pool_1t'], departmentCaps: {}, memberCaps: {} };
  const s1 = sub('sub_a', 'active', [['org', 1], ['org_location', 2]]);
  const s2 = sub('sub_b', 'active', [['pool_5t', 1]]);
  assert.deepEqual(targetsFor(entryOf(s1, 1).lines), ['orgDrive']);
  let d: any = { ...existing, ...applySubscription('orgDrive', existing, 'sub_a', entryOf(s1, 1)) };
  d = { ...d, ...applySubscription('orgDrive', d, 'sub_b', entryOf(s2, 2)) };
  assert.equal(d.plan, 'org');
  assert.equal(d.planSku, 'org');
  assert.equal(d.extraLocations, 2);
  assert.deepEqual(d.poolSkus, ['pool_1t', 'pool_5t'], 'admin-set pool kept');
  assert.equal(orgPoolBytes({ ...d, departmentCaps: {}, memberCaps: {} }), INCLUDED_BYTES.org + 2 * ORG_LOCATION_BYTES + 6 * TiB);
  assert.equal(monthlyCreditsFor('org', d.extraLocations), 2500 + 2 * 500);
  assert.ok(hasLiveKind(d, ['org_plan']));

  // Repeating the same event changes nothing.
  const again = { ...d, ...applySubscription('orgDrive', d, 'sub_a', entryOf(s1, 1)) };
  assert.deepEqual({ ...again, updatedAt: 0 }, { ...d, updatedAt: 0 });

  const cancelled = { ...d, ...applySubscription('orgDrive', d, 'sub_a', entryOf({ ...s1, status: 'canceled' }, 3)) };
  assert.equal(cancelled.plan, null);
  assert.equal(cancelled.extraLocations, 0);
  assert.deepEqual(cancelled.poolSkus, ['pool_1t', 'pool_5t'], 'other subscription still counts');
  assert.ok(!hasLiveKind(cancelled, ['org_plan']));
  assert.equal(liveEntries(cancelled).length, 1);
});

test('grants: Film sets the drive + credit plan; personal add-ons stack by quantity', () => {
  const film = sub('sub_f', 'active', [['film_plajah', 1]]);
  assert.deepEqual(targetsFor(entryOf(film, 1).lines).sort(), ['driveAccounts', 'genCloudAccounts']);
  const drive = applySubscription('driveAccounts', { plan: 'nova', addOnSkus: [] }, 'sub_f', entryOf(film, 1));
  assert.equal(drive.plan, 'film');
  const store = applySubscription('driveAccounts', drive, 'sub_s', entryOf(sub('sub_s', 'trialing', [['drive_1t', 2]]), 2));
  assert.equal(personalAllowance({ plan: store.plan, addOnSkus: store.addOnSkus }), 5 * TiB + 2 * TiB);
  const gone = applySubscription('driveAccounts', store, 'sub_f', entryOf({ ...film, status: 'canceled' }, 3));
  assert.equal(gone.plan, 'nova', 'back to the admin-set plan');
  assert.equal(applySubscription('genCloudAccounts', null, 'sub_f', entryOf(film, 1)).plan, 'film');
});

test('grants: downloads top-up is keyed by session (repeat-safe)', () => {
  const a = addTopup(null, 'cs_1', 2);
  const b = addTopup(a, 'cs_1', 2);
  const c = addTopup(b, 'cs_2', 1);
  assert.equal(b.topupBytes, 2 * TB);
  assert.equal(c.topupBytes, 3 * TB);
});

// ── Webhook handlers ────────────────────────────────────────────────────────────────────────────────

function memStore() {
  const docs = new Map<string, any>();
  return { docs, get: async (p: string) => docs.get(p) ?? null, patch: async (p: string, d: any) => { docs.set(p, { ...(docs.get(p) || {}), ...d }); return true; } };
}

test('webhook: checkout completion grants from the live subscription; out-of-order update re-reads Stripe', async () => {
  const store = memStore();
  let live: any = sub('sub_o', 'active', [['business', 1], ['business_location', 1]], { type: 'plan_catalog', orgId: 'org_1', uid: 'u_1' });
  const deps = { store, retrieveSubscription: async () => live, now: () => 5 };
  assert.equal(await onPlanCatalogCheckout({ id: 'cs_x', mode: 'subscription', subscription: 'sub_o', metadata: { type: 'plan_catalog' } }, deps), 'applied');
  assert.equal(store.docs.get('orgDrive/org_1').planSku, 'business');
  assert.equal(store.docs.get('orgDrive/org_1').extraLocations, 1);

  // Stripe cancelled it, then a stale "active" update arrives: the grant follows Stripe's current state.
  live = { ...live, status: 'canceled' };
  await onPlanCatalogSubscription({ ...live, status: 'active' }, deps);
  assert.equal(store.docs.get('orgDrive/org_1').plan, null);

  assert.equal(await onPlanCatalogSubscription({ id: 'sub_z', status: 'active', metadata: { type: 'plajahplus' } }, deps), 'skip');
});

test('webhook: downloads top-up checks the paid amount', async () => {
  const store = memStore();
  const deps = { store, retrieveSubscription: async () => { throw new Error('no'); }, now: () => Date.UTC(2026, 10, 30) };
  const created = Date.UTC(2026, 10, 30) / 1000;
  const bad = await onPlanCatalogCheckout({ id: 'cs_b', mode: 'payment', payment_status: 'paid', amount_total: 100, created, metadata: { type: 'plan_catalog', sku: 'downloads_tb', quantity: '2', uid: 'uid_1' } }, deps);
  assert.equal(bad, 'skip');
  const ok = await onPlanCatalogCheckout({ id: 'cs_g', mode: 'payment', payment_status: 'paid', amount_total: 2598, created, metadata: { type: 'plan_catalog', sku: 'downloads_tb', quantity: '2', uid: 'uid_1' } }, deps);
  assert.equal(ok, 'applied');
  assert.equal(store.docs.get('driveSendTopups/uid_1_202611').topupBytes, 2 * TB);
});

test('webhook: old-API-version payload without payment_status asks Stripe for the session', async () => {
  const store = memStore();
  const created = Date.UTC(2026, 10, 30) / 1000;
  const old = { id: 'cs_old', mode: 'payment', amount_total: 1299, created, metadata: { type: 'plan_catalog', sku: 'downloads_tb', quantity: '1', uid: 'uid_1' } };
  const noFetch = { store, retrieveSubscription: async () => { throw new Error('no'); }, now: () => Date.UTC(2026, 10, 30) };
  assert.equal(await onPlanCatalogCheckout(old, noFetch), 'skip', 'without a fetcher it never assumes paid');
  const r = await onPlanCatalogCheckout(old, { ...noFetch, retrieveSession: async () => ({ payment_status: 'paid' }) });
  assert.equal(r, 'applied');
  assert.equal(store.docs.get('driveSendTopups/uid_1_202611').topupBytes, TB);
});

// ── Route ───────────────────────────────────────────────────────────────────────────────────────────

async function withRouter(deps: Partial<PlanStoreDeps>, run: (call: (path: string, body?: any, method?: string) => Promise<{ status: number; json: any }>) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => { req.uid = 'u_1'; req.email = 'buyer@example.com'; next(); });
  const sessions: any[] = [];
  app.use('/p', createPlanStoreRouter({
    stripe: () => ({ checkout: { sessions: { create: async (s: any) => { sessions.push(s); return { url: 'https://checkout.example/s' }; } } }, billingPortal: { sessions: { create: async () => ({ url: 'https://portal.example' }) } } }) as any,
    priceId: async key => ({ id: `price_${key}`, unitAmount: itemForLookupKey(key)?.price.unitAmountCents ?? 0 }),  // Stripe price = catalog price
    store: memStore(),
    canBillOrg: async (_u, orgId) => (orgId === 'org_ok' ? { ok: true } : { ok: false, status: 403, error: 'Finance access required' }),
    origin: () => 'https://plajah.test',
    now: () => 1,
    ...deps,
  }));
  const server = app.listen(0);
  try {
    await run(async (path, body, method = 'POST') => {
      const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/p${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    });
  } finally { server.close(); }
  (withRouter as any).sessions = sessions;
}

test('route: org checkout needs finance access, sends lookup-key prices and metadata', async () => {
  await withRouter({}, async call => {
    assert.equal((await call('/checkout', { sku: 'org', orgId: 'org_no' })).status, 403);
    const r = await call('/checkout', { sku: 'org', orgId: 'org_ok', interval: 'year', extraLocations: 1 });
    assert.equal(r.status, 200);
    assert.equal(r.json.url, 'https://checkout.example/s');
    assert.equal((await call('/checkout', { sku: 'gpu_max' })).status, 403);
  });
  const s = (withRouter as any).sessions[0];
  assert.equal(s.mode, 'subscription');
  assert.deepEqual(s.line_items, [{ price: 'price_plajah_org_yearly_v2', quantity: 1 }, { price: 'price_plajah_org_location_yearly_v2', quantity: 1 }]);
  assert.equal(s.subscription_data.metadata.type, 'plan_catalog');
  assert.equal(s.subscription_data.metadata.orgId, 'org_ok');
  assert.match(s.success_url, /view=store&store=plans&checkout=success/);
});

test('route: refuses a second org plan and a price missing from Stripe', async () => {
  const store = memStore();
  store.docs.set('orgDrive/org_ok', applySubscription('orgDrive', null, 'sub_1', entryOf(sub('sub_1', 'active', [['org', 1]]), 1)));
  await withRouter({ store }, async call => {
    assert.equal((await call('/checkout', { sku: 'business', orgId: 'org_ok' })).status, 409);
    const portal = await call('/portal', { orgId: 'org_ok' });
    assert.equal(portal.json.url, 'https://portal.example');
  });
  await withRouter({ priceId: async () => null }, async call => {
    const r = await call('/checkout', { sku: 'film_fabula' });
    assert.equal(r.status, 503);
    assert.match(r.json.error, /isn’t on sale yet/);
  });
});

test('route: reuses the buyer’s Stripe customer, and starts fresh when Stripe doesn’t know it', async () => {
  const store = memStore();
  store.docs.set('driveAccounts/u_1', applySubscription('driveAccounts', null, 'sub_old', entryOf(sub('sub_old', 'canceled', [['drive_250g', 1]]), 1)));
  const made: any[] = [];
  let failFirst = true;
  const stripe = () => ({ checkout: { sessions: { create: async (s: any) => {
    made.push(s);
    if (s.customer && failFirst) { failFirst = false; const e: any = new Error('No such customer: cus_1'); e.code = 'resource_missing'; throw e; }
    return { url: 'https://checkout.example/s' };
  } } } }) as any;
  await withRouter({ store, stripe }, async call => {
    const r = await call('/checkout', { sku: 'drive_1t' });
    assert.equal(r.status, 200);
  });
  assert.equal(made[0].customer, 'cus_1', 'reused the customer from the earlier store subscription');
  assert.equal(made[1].customer, undefined);
  assert.equal(made[1].customer_email, 'buyer@example.com', 'fell back to a fresh customer');
});

// ── Store copy ──────────────────────────────────────────────────────────────────────────────────────

test('copy: every store card is priced, GPU shows Coming soon, credits read as real outputs', () => {
  const cards = storeSections().flatMap(s => s.cards);
  for (const c of cards) assert.ok((c.monthlyCents ?? c.yearlyCents ?? c.oneTimeCents) !== undefined, c.sku);
  assert.ok(cards.filter(c => c.kind === 'gpu_hours' || c.kind === 'district').every(c => c.comingSoon));
  assert.ok(cards.filter(c => c.kind !== 'gpu_hours' && c.kind !== 'district').every(c => !c.comingSoon));
  assert.equal(creditsInOutputs(800), '800 credits ≈ 200 quick images, or about 61 seconds of 720p video. Not both.');
  assert.ok(cardFor(catalogItem('film_anywhere')!).includes.some(l => l.startsWith('5 TB storage')));
  assert.ok(cardFor(catalogItem('org')!).includes.some(l => l.includes('2,500 credits')));
  for (const sku of ['film_anywhere', 'film_plajah', 'film_fabula']) {
    const c = cardFor(catalogItem(sku)!);
    assert.equal(c.badge, 'Early access');
    assert.match(c.notice || '', /early, heavy development.*storage and AI credits work right away.*active beta/);
  }
  assert.ok(!cardFor(catalogItem('org')!).notice, 'only Film carries the early-access notice');
});

// ── Hardening (review 2026-11-30) ─────────────────────────────────────────────────────────────────

/** In-memory store with updateTime versions, for compare-and-set tests. */
function versionedStore() {
  const docs = new Map<string, { data: any; v: number }>();
  let conflictsToInject = 0;
  return {
    docs,
    injectConflicts: (n: number) => { conflictsToInject = n; },
    getVersioned: async (p: string) => { const d = docs.get(p); return d ? { data: structuredClone(d.data), updateTime: String(d.v) } : null; },
    commit: async (w: { path: string; data: any; mask: string[]; updateTime?: string; mustNotExist?: boolean }) => {
      const cur = docs.get(w.path);
      if (conflictsToInject > 0) { conflictsToInject--; docs.set(w.path, { data: cur?.data ?? {}, v: (cur?.v ?? 0) + 1 }); return { ok: false, conflict: true }; }
      if (w.mustNotExist ? !!cur : String(cur?.v) !== w.updateTime) return { ok: false, conflict: true };
      docs.set(w.path, { data: { ...(cur?.data || {}), ...w.data }, v: (cur?.v ?? 0) + 1 });
      return { ok: true, conflict: false };
    },
  };
}

test('hardening: compare-and-set retries after a concurrent write instead of overwriting it', async () => {
  const vs = versionedStore();
  const update = makeCasUpdate(vs);
  await update('orgDrive/org_1', doc => applySubscription('orgDrive', doc, 'sub_a', entryOf(sub('sub_a', 'active', [['pool_1t', 1]]), 1)));
  vs.injectConflicts(2);
  const ok = await update('orgDrive/org_1', doc => applySubscription('orgDrive', doc, 'sub_b', entryOf(sub('sub_b', 'active', [['pool_5t', 1]]), 2)));
  assert.ok(ok);
  assert.deepEqual(Object.keys(vs.docs.get('orgDrive/org_1')!.data.subs).sort(), ['sub_a', 'sub_b'], 'both subscriptions kept');
});

test('hardening: a portal switch from Film to storage takes Film credits back', async () => {
  const store = memStore();
  let live: any = sub('sub_f', 'active', [['film_plajah', 1]], { type: 'plan_catalog', uid: 'uid_1' });
  const deps = { store, retrieveSubscription: async () => live, now: () => 1 };
  await onPlanCatalogSubscription(live, deps);
  assert.equal(store.docs.get('genCloudAccounts/uid_1').plan, 'film');
  live = sub('sub_f', 'active', [['drive_1t', 1]], { type: 'plan_catalog', uid: 'uid_1' });
  await onPlanCatalogSubscription(live, deps);
  assert.equal(store.docs.get('genCloudAccounts/uid_1').plan, null, 'Film credits removed');
  assert.equal(store.docs.get('driveAccounts/uid_1').plan, null);
  assert.deepEqual(store.docs.get('driveAccounts/uid_1').addOnSkus, ['drive_1t']);
});

test('hardening: a second org plan is a duplicate: not granted, cancelled and refunded', async () => {
  const store = memStore();
  const subs: Record<string, any> = {
    sub_1: sub('sub_1', 'active', [['org', 1]], { type: 'plan_catalog', orgId: 'org_1', uid: 'uid_1' }),
    sub_2: sub('sub_2', 'active', [['business', 1], ['business_location', 3]], { type: 'plan_catalog', orgId: 'org_1', uid: 'uid_2' }),
  };
  const cancelled: string[] = [], alerts: string[] = [];
  const deps = { store, retrieveSubscription: async (id: string) => subs[id], cancelDuplicate: async (id: string) => { cancelled.push(id); }, alert: async (id: string) => { alerts.push(id); }, now: () => 1 };
  assert.equal(await onPlanCatalogSubscription(subs.sub_1, deps), 'applied');
  assert.equal(await onPlanCatalogSubscription(subs.sub_2, deps), 'duplicate');
  const d = store.docs.get('orgDrive/org_1');
  assert.equal(d.planSku, 'org', 'the first plan stays');
  assert.equal(d.extraLocations, 0, 'the duplicate locations are not granted');
  assert.deepEqual(cancelled, ['sub_2']);
  assert.deepEqual(alerts, ['duplicate_sub_2']);
  assert.equal(await onPlanCatalogSubscription(subs.sub_1, deps), 'applied', 'repeating the first plan never flags it');
});

test('hardening: a refunded or disputed top-up is taken back; a partial refund is not', async () => {
  const store = memStore();
  const now = Date.UTC(2026, 11, 2);
  store.docs.set('driveSendTopups/uid_1_202612', { ...addTopup(null, 'cs_t', 2) });
  const session = { id: 'cs_t', created: now / 1000, metadata: { type: 'plan_catalog', sku: 'downloads_tb', uid: 'uid_1' } };
  const deps = { store, retrieveSubscription: async () => { throw new Error('n/a'); }, sessionForPaymentIntent: async () => session, now: () => now };
  assert.equal(await onPlanCatalogRefund({ payment_intent: 'pi_1', amount: 2598, amount_refunded: 1000 }, deps), 'skip');
  assert.equal(store.docs.get('driveSendTopups/uid_1_202612').topupBytes, 2 * TB);
  assert.equal(await onPlanCatalogRefund({ payment_intent: 'pi_1', amount: 2598, amount_refunded: 2598 }, deps), 'revoked');
  assert.equal(store.docs.get('driveSendTopups/uid_1_202612').topupBytes, 0);
});

test('hardening: a disputed store subscription payment cancels the plan', async () => {
  const cancelled: string[] = [];
  const deps = {
    store: memStore(), now: () => 1,
    retrieveSubscription: async () => sub('sub_d', 'active', [['drive_5t', 1]], { type: 'plan_catalog', uid: 'uid_1' }),
    sessionForPaymentIntent: async () => null,
    subscriptionForCharge: async () => 'sub_d',
    cancelSubscription: async (id: string) => { cancelled.push(id); },
  };
  assert.equal(await onPlanCatalogRefund({ id: 'ch_1', payment_intent: 'pi_9', amount: 6199, amount_refunded: 0 }, deps, true), 'cancelled');
  assert.deepEqual(cancelled, ['sub_d']);
  assert.equal(await onPlanCatalogRefund({ id: 'ch_1', payment_intent: 'pi_9', amount: 6199, amount_refunded: 0 }, deps, false), 'skip', 'a refund alone does not cancel');
});

test('hardening: a top-up charged at the wrong amount raises an alert instead of vanishing', async () => {
  const alerts: any[] = [];
  const deps = { store: memStore(), retrieveSubscription: async () => { throw new Error('n/a'); }, alert: async (id: string, d: any) => { alerts.push({ id, ...d }); }, now: () => 1 };
  await onPlanCatalogCheckout({ id: 'cs_x', mode: 'payment', payment_status: 'paid', amount_total: 1500, metadata: { type: 'plan_catalog', sku: 'downloads_tb', quantity: '1', uid: 'uid_1' } }, deps);
  assert.equal(alerts[0].id, 'topup_cs_x');
  assert.equal(alerts[0].paidCents, 1500);
});

test('hardening: org purchases get the org own Stripe customer, created once', async () => {
  const store = memStore();
  const made: any[] = []; const customers: any[] = [];
  const stripe = () => ({ checkout: { sessions: { create: async (s: any) => { made.push(s); return { url: 'u' }; } } } }) as any;
  await withRouter({ store, stripe, canBillOrg: async () => ({ ok: true, name: 'Grace Church' }), createCustomer: async (p: any) => { customers.push(p); return 'cus_org'; } }, async call => {
    assert.equal((await call('/checkout', { sku: 'pool_1t', orgId: 'org_ok' })).status, 200);
    assert.equal((await call('/checkout', { sku: 'pool_5t', orgId: 'org_ok' })).status, 200);
  });
  assert.equal(customers.length, 1);
  assert.equal(customers[0].name, 'Grace Church');
  assert.equal(customers[0].metadata.orgId, 'org_ok');
  assert.equal(store.docs.get('orgDrive/org_ok').stripeCustomerId, 'cus_org');
  assert.deepEqual(made.map(s => s.customer), ['cus_org', 'cus_org']);
});

test('hardening: Content HQ counts plan storage (org 1 TB + locations, Film 5 TB, All Access 250 GB)', () => {
  assert.equal(planBaseBytes('org', 2), INCLUDED_BYTES.org + 2 * ORG_LOCATION_BYTES);
  assert.equal(planBaseBytes('film'), 5 * TiB);
  assert.equal(planBaseBytes('all_access'), INCLUDED_BYTES.all_access);
  assert.equal(planBaseBytes('nope'), 0);
});

test('hardening: copy states splits as built, never crew sharing, and states Film price conditions', () => {
  const lines = storeSections().flatMap(s => [s.blurb, ...s.cards.flatMap(c => [c.tagline, ...c.includes, c.notice || ''])]).join(' | ');
  assert.match(cardFor(catalogItem('studio_max')!).includes[0], /split evenly across up to 5/);
  assert.match(cardFor(catalogItem('spark')!).includes[0], /the creator you pick$/);
  assert.doesNotMatch(lines, /Unlimited people/i);
  assert.match(cardFor(catalogItem('film_plajah')!).includes.join(' '), /released on Plajah within 12 months of wrap/);
  assert.match(cardFor(catalogItem('film_fabula')!).includes.join(' '), /edited in Fabula/);
});

// ── Open items (2026-11-30): deleted orgs, billing access, admin alerts ───────────────────────────

test('open items: deleting an org ends its store plans and Plajah+ at period end', async () => {
  const store = memStore();
  store.docs.set('orgDrive/org_ok', applySubscription('orgDrive', null, 'sub_o', entryOf(sub('sub_o', 'active', [['org', 1]]), 1)));
  store.docs.set('academiaDistricts/org_ok', null as any);
  const ended: string[] = [];
  await withRouter({ store, endSubscription: async id => { ended.push(id); }, endEntityPlus: async () => 1 }, async call => {
    const r = await call('/close-org', { orgId: 'org_ok' });
    assert.equal(r.status, 200);
    assert.equal(r.json.ended, 2);
    assert.equal((await call('/close-org', { orgId: 'org_no' })).status, 403, 'only the owner or finance team');
  });
  assert.deepEqual(ended, ['sub_o']);
  await withRouter({ store }, async call => {
    assert.equal((await call('/close-org', { orgId: 'org_ok' })).status, 503, 'without a way to stop billing, refuse (so nothing is deleted)');
  });
});

test('open items: a plan renewing for a deleted org is set to end, with an alert', async () => {
  const store = memStore();
  const s = sub('sub_x', 'active', [['org', 1]], { type: 'plan_catalog', orgId: 'org_gone', uid: 'uid_1' });
  const ended: string[] = [], alerts: string[] = [];
  const deps = { store, retrieveSubscription: async () => s, orgExists: async () => false, endSubscription: async (id: string) => { ended.push(id); }, alert: async (id: string) => { alerts.push(id); }, now: () => 1 };
  await onPlanCatalogSubscription(s, deps);
  assert.deepEqual(ended, ['sub_x']);
  assert.deepEqual(alerts, ['orphan_sub_x']);
  ended.length = 0;
  await onPlanCatalogSubscription(s, { ...deps, orgExists: async () => true });
  assert.deepEqual(ended, [], 'a living org is never touched');
});

test('open items: admin alerts list open first and can be resolved', async () => {
  const docs = new Map<string, any>([
    ['planStoreAlerts/a_old', { kind: 'duplicate_plan', createdAt: 1, resolved: true }],
    ['planStoreAlerts/a_new', { kind: 'topup_amount_mismatch', createdAt: 3 }],
    ['planStoreAlerts/a_mid', { kind: 'disputed_plan_cancelled', createdAt: 2 }],
  ]);
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => { req.uid = 'admin_1'; next(); });
  app.use('/a', createPlanAlertsRouter({
    list: async () => [...docs.entries()].map(([k, v]) => ({ id: k.split('/')[1], data: v })),
    get: async p => docs.get(p) ?? null,
    patch: async (p, d) => { docs.set(p, { ...docs.get(p), ...d }); return true; },
    now: () => 9,
  }));
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/a`;
    const list = await (await fetch(base)).json();
    assert.deepEqual(list.alerts.map((a: any) => a.id), ['a_new', 'a_mid', 'a_old']);
    const r = await fetch(`${base}/a_new/resolve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: 'refunded' }) });
    assert.equal(r.status, 200);
    assert.equal(docs.get('planStoreAlerts/a_new').resolved, true);
    assert.equal(docs.get('planStoreAlerts/a_new').resolvedBy, 'admin_1');
    assert.equal((await fetch(`${base}/nope_x/resolve`, { method: 'POST' })).status, 404);
  } finally { server.close(); }
});

// ── Creator splits (Plajah+ share across several creators) ───────────────────────────────────────
test('splits: the creator share divides evenly to the cent and adds up exactly', async () => {
  const { splitEvenly, cleanCreatorPicks, plajahPlusBreakdown } = await import('../services/payments/saleFees');
  assert.deepEqual(splitEvenly(599, 2), [300, 299]);
  assert.deepEqual(splitEvenly(999, 3), [333, 333, 333]);
  assert.deepEqual(splitEvenly(2000, 5), [400, 400, 400, 400, 400]);
  assert.deepEqual(splitEvenly(9990, 3), [3330, 3330, 3330], 'yearly Nova: 10 months of support');
  for (const [t, n] of [[599, 2], [1001, 3], [7, 5]] as const) assert.equal(splitEvenly(t, n).reduce((a, b) => a + b, 0), t);
  // Each creator part: Plajah keeps gross part − share; together the parts equal the single-creator breakdown.
  const parts = splitEvenly(1599, 3).map((g, i) => plajahPlusBreakdown(g, 3, splitEvenly(999, 3)[i]));
  assert.equal(parts.reduce((t, p) => t + p.sellerCents, 0), 999);
  assert.equal(parts.reduce((t, p) => t + p.platformFeeCents, 0), 1599 - 999);
  assert.deepEqual(cleanCreatorPicks(['creatorA1', 'creatorA1', 'me_uid_1', 'bad id', 'creatorB2', 'creatorC3'], 2, 'me_uid_1'), ['creatorA1', 'creatorB2']);
  assert.deepEqual(cleanCreatorPicks('creatorA1,creatorB2', 1), ['creatorA1']);
});

// ── Changing split creators ─────────────────────────────────────────────────────────────────────────
test('creator change: adding to empty spots is free; removing a payable creator costs $2.99; unpayable is free', async () => {
  const { planCreatorChange, currentCreators, creatorMetadata, CHANGE_FEE_CENTS } = await import('../services/payments/creatorPicks');
  const payable = (u: string) => u !== 'gone_creator';
  const add = planCreatorChange(['creatorA1'], ['creatorA1', 'creatorB2'], 3, 'me_uid_1', payable);
  assert.equal(add.feeCents, 0);
  assert.deepEqual(add.added, ['creatorB2']);
  const swap = planCreatorChange(['creatorA1', 'creatorB2'], ['creatorA1', 'creatorC3'], 3, 'me_uid_1', payable);
  assert.equal(swap.feeCents, CHANGE_FEE_CENTS);
  assert.deepEqual(swap.chargeableRemovals, ['creatorB2']);
  const gone = planCreatorChange(['gone_creator'], ['creatorC3'], 1, 'me_uid_1', payable);
  assert.equal(gone.feeCents, 0, 'replacing a creator who can no longer be paid is free (published promise)');
  assert.ok(planCreatorChange(['creatorA1'], ['creatorA1'], 1, 'me_uid_1', payable).unchanged);
  assert.deepEqual(planCreatorChange([], ['creatorA1', 'creatorB2', 'creatorC3'], 2, 'me_uid_1', payable).next, ['creatorA1', 'creatorB2'], 'plan limit');
  assert.deepEqual(currentCreators({ creatorIds: ['x1x1x1', 'y2y2y2'] }), ['x1x1x1', 'y2y2y2']);
  assert.deepEqual(currentCreators({ boundCreatorId: 'z3z3z3' }), ['z3z3z3']);
  assert.deepEqual(creatorMetadata(['a1a1a1'], true), { boundCreatorId: 'a1a1a1', creatorIds: '', isMorph: 'false', route: 'direct' });
  assert.deepEqual(creatorMetadata(['a1a1a1', 'b2b2b2'], true), { boundCreatorId: 'a1a1a1', creatorIds: 'a1a1a1,b2b2b2', isMorph: 'false', route: '' }, 'several = ledger split');
  assert.deepEqual(creatorMetadata([], false), { boundCreatorId: '', creatorIds: '', isMorph: 'false', route: '' });
});

// ── Support with Plajah+ (creator pages and shops) ─────────────────────────────────────────────────
test('support links: ?support=<uid> is read safely and built back', async () => {
  const { supportFromUrl, plusSupportUrl } = await import('../services/payments/plusSupport');
  assert.equal(supportFromUrl('?view=store&store=plans&support=creatorA1'), 'creatorA1');
  assert.equal(supportFromUrl('?support=<script>'), null);
  assert.equal(supportFromUrl('?support=ab'), null, 'too short to be an account id');
  assert.equal(supportFromUrl(''), null);
  assert.equal(plusSupportUrl('creatorA1', 'https://plajah.com'), 'https://plajah.com/?view=store&store=plans&support=creatorA1');
});

test('route: a Stripe price that differs from the catalog is never charged', async () => {
  await withRouter({ priceId: async key => ({ id: `price_${key}`, unitAmount: (itemForLookupKey(key)?.price.unitAmountCents ?? 0) + 100 }) }, async call => {
    const r = await call('/checkout', { sku: 'drive_1t' });
    assert.equal(r.status, 503);
    assert.match(r.json.error, /isn’t on sale yet/);
  });
});

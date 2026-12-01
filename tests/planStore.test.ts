import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { applySubscription, planCheckout, targetsFor, addTopup, hasLiveKind, entryOf, liveEntries, TB } from '../services/payments/planGrants';
import { createPlanStoreRouter, onPlanCatalogCheckout, onPlanCatalogSubscription, type PlanStoreDeps } from '../routes/planStore';
import { storeSections, creditsInOutputs, cardFor } from '../services/payments/planStoreCopy';
import { catalogItem, catalogPrice } from '../services/payments/planCatalog';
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

test('planCheckout: district minimum, downloads top-up is one-time, storage is monthly', () => {
  assert.equal(planCheckout({ sku: 'district', orgId: 'o', quantity: 199 }).ok, false);
  const d = planCheckout({ sku: 'district', orgId: 'o', quantity: 300, interval: 'month' });
  assert.deepEqual(d.ok && d.lines, [{ sku: 'district', interval: 'year', quantity: 300 }]);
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
  const noFetch = { store, retrieveSubscription: async () => { throw new Error('no'); }, now: () => 1 };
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
    priceId: async key => ({ id: `price_${key}`, unitAmount: 1 }),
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

// ── Store copy ──────────────────────────────────────────────────────────────────────────────────────

test('copy: every store card is priced, GPU shows Coming soon, credits read as real outputs', () => {
  const cards = storeSections().flatMap(s => s.cards);
  for (const c of cards) assert.ok((c.monthlyCents ?? c.yearlyCents ?? c.oneTimeCents) !== undefined, c.sku);
  assert.ok(cards.filter(c => c.kind === 'gpu_hours').every(c => c.comingSoon));
  assert.ok(cards.filter(c => c.kind !== 'gpu_hours').every(c => !c.comingSoon));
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

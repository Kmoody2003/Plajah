// tests/storeHardening.test.ts — the 2026-11-30 store pre-ship pass: what the Plans store may sell, purchase-history
// privacy and load, the shared billing-portal setup, and Orders surviving bad data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { cardOnSale } from '../services/payments/planStoreClient';
import { money } from '../services/store/shopperCore';
import { createPlanStoreRouter } from '../routes/planStore';
import { labApp } from '../labs/shopper/fixtures';

test('cardOnSale: only periods with a live, matching price can be bought', () => {
  const onSale = { spark: ['month'], drive_1t: ['month'], district: ['year'], downloads_tb: ['once'] };
  assert.equal(cardOnSale(onSale, 'spark', 'month', 'recurring'), true);
  assert.equal(cardOnSale(onSale, 'spark', 'year', 'recurring'), false, 'yearly price not live yet');
  assert.equal(cardOnSale(onSale, 'drive_1t', 'year', 'monthOnly'), true, 'monthly-only add-ons ignore the Yearly toggle');
  assert.equal(cardOnSale(onSale, 'district', 'month', 'yearOnly'), true);
  assert.equal(cardOnSale(onSale, 'downloads_tb', 'month', 'once'), true);
  assert.equal(cardOnSale(onSale, 'film_anywhere', 'month', 'recurring'), false, 'no price at all = Coming soon');
  assert.equal(cardOnSale(null, 'film_anywhere', 'month', 'recurring'), true, 'unknown: the server still refuses bad prices');
});

test('money: a bad stored currency code falls back to USD instead of breaking Orders', () => {
  assert.equal(money(1299, 'usd'), '$12.99');
  assert.equal(money(1299, 'not-a-currency'), '$12.99');
  assert.equal(money(500, ''), '$5.00');
});

async function serveShopper(stripePurchases: (uid: string, email: string) => Promise<any[]>) {
  const lab = labApp({ now: () => Date.now(), stripePurchases });
  const server = lab.app.listen(0);
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = async (path: string, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, { headers: { 'x-lab-uid': 'u_1', ...headers } });
    return { status: res.status, json: await res.json() as any };
  };
  return { get, close: () => new Promise(r => server.close(r)) };
}

test('purchases: Stripe email matching only for a verified email', async () => {
  const seen: string[] = [];
  const s = await serveShopper(async (_uid, email) => { seen.push(email); return []; });
  try {
    await s.get('/api/store/me/purchases?fresh=1', { 'x-lab-unverified': '1' });
    await s.get('/api/store/me/purchases?fresh=1');
    assert.deepEqual(seen, ['', 'lab@example.test'], 'unverified sign-up gets no email matches');
  } finally { await s.close(); }
});

test('purchases: a reload loop reuses the last answer instead of hitting Stripe again', async () => {
  let calls = 0;
  const s = await serveShopper(async () => { calls++; return []; });
  try {
    for (let i = 0; i < 5; i++) assert.equal((await s.get('/api/store/me/purchases')).status, 200);
    assert.equal(calls, 1, 'five loads, one Stripe lookup');
    await s.get('/api/store/me/purchases?fresh=1');
    assert.equal(calls, 2, '?fresh=1 (back from checkout) skips the cache');
  } finally { await s.close(); }
});

test('purchases: a failed Stripe lookup is not cached', async () => {
  let calls = 0;
  const s = await serveShopper(async () => { calls++; throw new Error('stripe down'); });
  try {
    assert.equal((await s.get('/api/store/me/purchases')).json.sources.stripe, 'failed');
    await s.get('/api/store/me/purchases');
    assert.equal(calls, 2, 'retried on the next load');
  } finally { await s.close(); }
});

test('portal: the shared locked-down setup is passed to Stripe (lazy lookup)', async () => {
  const portalCalls: any[] = [];
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => { req.uid = 'u_1'; next(); });
  app.use('/p', createPlanStoreRouter({
    stripe: () => ({ billingPortal: { sessions: { create: async (p: any) => { portalCalls.push(p); return { url: 'https://portal.example' }; } } } }) as any,
    priceId: async () => null,
    store: { get: async (path: string) => (path === 'driveAccounts/u_1' ? { subs: { sub_1: { status: 'active', customer: 'cus_me', lines: [{ sku: 'drive_1t', quantity: 1 }] } } } : null), patch: async () => true },
    canBillOrg: async () => ({ ok: true }),
    portalConfiguration: async () => 'bpc_locked',
    origin: () => 'https://plajah.test',
    now: () => Date.now(),
  }));
  const server = app.listen(0);
  await new Promise(r => server.once('listening', r));
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/p/portal`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 200);
    assert.equal(portalCalls[0]?.configuration, 'bpc_locked');
    assert.equal(portalCalls[0]?.customer, 'cus_me');
  } finally { await new Promise(r => server.close(r)); }
});

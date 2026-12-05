import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createPpvRouter, fulfilPpvCheckout, ppvPriceCents, revokePpvOnRefund, type PpvRouterDeps } from '../routes/ppv';
import { fixedCutBreakdown, saleMeta } from '../services/payments/directRoute';

function world(events: Record<string, any>, opts: { payable?: boolean } = {}) {
  const purchases: Record<string, any> = {};
  const checkouts: any[] = [];
  const deps: PpvRouterDeps = {
    getEvent: async id => events[id] ?? null,
    addBuyer: async (id, uid) => {
      if (!events[id]) return false;
      events[id].purchasedBy = [...new Set([...(events[id].purchasedBy || []), uid])];
      return true;
    },
    removeBuyer: async (id, uid) => { events[id].purchasedBy = (events[id].purchasedBy || []).filter((u: string) => u !== uid); return true; },
    getPurchase: async id => purchases[id] ?? null,
    savePurchase: async (id, f) => { purchases[id] = { ...purchases[id], ...f }; return true; },
    purchasesFor: async (eventId, uid) => Object.values(purchases).filter((p: any) => p.eventId === eventId && p.uid === uid),
    now: () => 1000,
    prepareSale: async (_owner, cents) => {
      if (opts.payable === false) return { ok: false, error: 'no payouts' };
      const route = { route: 'direct' as const, destination: 'acct_seller' }, fees = fixedCutBreakdown(cents, 5);
      return { ok: true, route, fees, meta: saleMeta(route, fees) };
    },
    createCheckout: async p => { checkouts.push(p); return { url: 'https://checkout.stripe.test/s' }; },
    origin: () => 'http://localhost:3000',
    authMiddleware: (req: any, res, next) => {
      const uid = req.headers['x-uid'];
      if (!uid) return void res.status(401).json({ error: 'Unauthorized' });
      req.uid = String(uid); req.isAnonymous = !!req.headers['x-anon']; next();
    },
    requireRegisteredUser: (req: any, res, next) => (req.isAnonymous ? void res.status(403).json({ error: 'guest' }) : next()),
  };
  return { events, purchases, checkouts, deps };
}

async function ask(deps: PpvRouterDeps, eventId: string, headers: Record<string, string> = { 'x-uid': 'buyer' }, body?: unknown) {
  const app = express();
  app.use(express.json());
  app.use('/api/ppv', createPpvRouter(deps));
  const server = app.listen(0);
  try {
    const { port } = server.address() as any;
    const r = await fetch(`http://127.0.0.1:${port}/api/ppv/${eventId}/access`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() as any };
  } finally { server.close(); }
}

const ev = (over: Record<string, any> = {}) => ({ ownerId: 'host', title: 'Seminar', price: 12.5, status: 'UPCOMING', purchasedBy: [] as string[], ...over });
const paid = (over: Record<string, any> = {}) => ({ id: 'cs_1', mode: 'payment', payment_status: 'paid', payment_intent: 'pi_1', amount_total: 1250, metadata: { type: 'ppv_ticket', uid: 'buyer', eventId: 'e', creatorUid: 'host' }, ...over });

test('a paid event gives nothing but a checkout, priced and routed by the server', async () => {
  const w = world({ e: ev() });
  const r = await ask(w.deps, 'e', { 'x-uid': 'buyer' }, { price: 0.01, uid: 'someone-else', creatorUid: 'buyer' });
  assert.equal(r.status, 200);
  assert.ok(r.body.url);
  assert.equal(r.body.granted, undefined);
  assert.deepEqual(w.events.e.purchasedBy, []);
  const c = w.checkouts[0];
  assert.equal(c.line_items[0].price_data.unit_amount, 1250);
  assert.equal(c.metadata.uid, 'buyer');
  assert.equal(c.metadata.creatorUid, 'host');
  assert.equal(c.payment_intent_data.transfer_data.destination, 'acct_seller');
  assert.equal(c.payment_intent_data.application_fee_amount, 63);
  assert.equal(c.payment_intent_data.metadata.type, 'ppv_ticket');
});

test('signed-out and guest requests grant nothing', async () => {
  const w = world({ e: ev({ price: 0 }) });
  assert.equal((await ask(w.deps, 'e', {})).status, 401);
  assert.equal((await ask(w.deps, 'e', { 'x-uid': 'g', 'x-anon': '1' })).status, 403);
  assert.deepEqual(w.events.e.purchasedBy, []);
});

test('a free event is granted to the caller only', async () => {
  const w = world({ e: ev({ price: 0 }) });
  const r = await ask(w.deps, 'e', { 'x-uid': 'buyer' }, { uid: 'friend' });
  assert.deepEqual(r.body, { granted: true, reason: 'free' });
  assert.deepEqual(w.events.e.purchasedBy, ['buyer']);
  assert.equal(w.checkouts.length, 0);
});

test('a missing or broken price is never treated as free', async () => {
  for (const price of [undefined, null, '0', -1, NaN, 0.001, 0.49]) {
    const w = world({ e: ev({ price }) });
    assert.equal((await ask(w.deps, 'e')).status, 400, String(price));
    assert.deepEqual(w.events.e.purchasedBy, []);
    assert.equal(w.checkouts.length, 0);
  }
  assert.equal(ppvPriceCents(0), 0);
  assert.equal(ppvPriceCents(0.5), 50);
  assert.equal(ppvPriceCents(19.99), 1999);
});

test('owner and existing ticket holder are not charged; ended and unpayable events are not sold', async () => {
  assert.equal((await ask(world({ e: ev() }).deps, 'e', { 'x-uid': 'host' })).body.reason, 'owner');
  assert.equal((await ask(world({ e: ev({ purchasedBy: ['buyer'] }) }).deps, 'e')).body.reason, 'already');
  const ended = world({ e: ev({ status: 'ENDED' }) });
  assert.equal((await ask(ended.deps, 'e')).status, 400);
  const unpayable = world({ e: ev() }, { payable: false });
  assert.equal((await ask(unpayable.deps, 'e')).status, 400);
  assert.equal(ended.checkouts.length + unpayable.checkouts.length, 0);
  assert.equal((await ask(world({}).deps, 'nope')).status, 404);
});

test('the webhook grants only a paid ppv checkout, and is safe to repeat', async () => {
  const w = world({ e: ev() });
  for (const s of [paid({ payment_status: 'unpaid' }), paid({ mode: 'subscription' }), paid({ metadata: { type: 'content_purchase', uid: 'buyer', eventId: 'e' } })]) {
    assert.equal(await fulfilPpvCheckout(s, w.deps), true);
  }
  assert.deepEqual(w.events.e.purchasedBy, []);
  assert.equal(await fulfilPpvCheckout(paid(), w.deps), true);
  assert.equal(await fulfilPpvCheckout(paid(), w.deps), true);
  assert.deepEqual(w.events.e.purchasedBy, ['buyer']);
  assert.equal(w.purchases.pi_1.amountCents, 1250);
});

test('a failed write asks Stripe to send the event again', async () => {
  const w = world({ e: ev() });
  assert.equal(await fulfilPpvCheckout(paid(), { ...w.deps, savePurchase: async () => false }), false);
  assert.deepEqual(w.events.e.purchasedBy, []);
  assert.equal(await fulfilPpvCheckout(paid(), { ...w.deps, addBuyer: async () => false }), false);
});

test('a full refund takes the ticket back; a partial one or a second payment does not', async () => {
  const w = world({ e: ev() });
  const meta = { type: 'ppv_ticket', uid: 'buyer', eventId: 'e' };
  const charge = (pi: string, refunded = 1250) => ({ payment_intent: pi, amount: 1250, amount_refunded: refunded, refunded: refunded === 1250 });
  await fulfilPpvCheckout(paid(), w.deps);
  await revokePpvOnRefund(charge('pi_1', 100), meta, w.deps);
  assert.deepEqual(w.events.e.purchasedBy, ['buyer']);
  await fulfilPpvCheckout(paid({ id: 'cs_2', payment_intent: 'pi_2' }), w.deps);
  await revokePpvOnRefund(charge('pi_2'), meta, w.deps);
  assert.deepEqual(w.events.e.purchasedBy, ['buyer']);
  await revokePpvOnRefund(charge('pi_1'), meta, w.deps);
  assert.deepEqual(w.events.e.purchasedBy, []);
  // a late or repeated checkout event cannot bring it back
  await fulfilPpvCheckout(paid(), w.deps);
  assert.deepEqual(w.events.e.purchasedBy, []);
});

test('a refund that arrives before the checkout event still wins', async () => {
  const w = world({ e: ev() });
  await revokePpvOnRefund({ payment_intent: 'pi_1', amount: 1250, amount_refunded: 1250, refunded: true }, { type: 'ppv_ticket', uid: 'buyer', eventId: 'e' }, w.deps);
  await fulfilPpvCheckout(paid(), w.deps);
  assert.deepEqual(w.events.e.purchasedBy, []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import {
  addToList, addToWishlist, cartByShop, createList, emptyShopper, fromCheckoutSession, fromInvoice, fromLicense, fromStoreOrder,
  filterPurchases, mergeLocal, mergePurchases, normalizeCartLine, normalizeSaved, parseShopper, publicList, removeFromWishlist,
  replaceCartScope, savedKey, serializeShopper, setListShare, LIMITS, type CartLine,
} from '../services/store/shopperCore';
import { labApp, memoryStore, samplePurchases } from '../labs/shopper/fixtures';

const NOW = 1_800_000_000_000;
const item = (refId: string, extra: Record<string, unknown> = {}) => normalizeSaved({ kind: 'product', refId, title: `Item ${refId}`, sellerId: 'shop_a', priceCents: 1500, ...extra }, NOW)!;
const line = (productId: string, sellerId: string, quantity = 1): CartLine => normalizeCartLine({ productId, sellerId, sellerName: sellerId, title: productId, priceCents: 1000, quantity }, NOW)!;

// ── Saved items ─────────────────────────────────────────────────────────────────────────────────────

test('normalizeSaved: keeps real items, drops unsafe links and junk', () => {
  const i = normalizeSaved({ kind: 'plan', refId: 'all_access', title: '  Plajah+ All Access ', priceCents: 2000, image: 'javascript:alert(1)', href: '//evil.example' }, NOW)!;
  assert.equal(i.title, 'Plajah+ All Access');
  assert.equal(i.image, undefined, 'only https images');
  assert.equal(i.href, undefined, 'only in-app links');
  assert.equal(normalizeSaved({ kind: 'product', refId: 'x' }, NOW), null, 'needs a title');
  assert.equal(normalizeSaved({ kind: 'car', refId: 'x', title: 't' }, NOW), null, 'known kinds only');
  assert.equal(normalizeSaved({ kind: 'product', refId: 'a b/c', title: 't' }, NOW), null, 'safe ids only');
  assert.equal(normalizeSaved({ kind: 'product', refId: 'p1', title: 't', href: '/?view=store' }, NOW)!.href, '/?view=store');
});

test('wishlist: newest first, one row per item/variant, remove by key, cap', () => {
  let d = addToWishlist(emptyShopper(), item('p1'), NOW);
  d = addToWishlist(d, item('p2'), NOW + 1);
  d = addToWishlist(d, item('p1'), NOW + 2);
  assert.deepEqual(d.wishlist.map(i => i.refId), ['p1', 'p2']);
  d = addToWishlist(d, item('p1', { variantId: 'v_m' }), NOW + 3);
  assert.equal(d.wishlist.length, 3, 'a variant is its own row');
  d = removeFromWishlist(d, savedKey(item('p2')), NOW + 4);
  assert.deepEqual(d.wishlist.map(savedKey), ['product:p1:v_m', 'product:p1:']);
  const full = { ...emptyShopper(), wishlist: Array.from({ length: LIMITS.wishlist }, (_, k) => item(`f${k}`)) };
  assert.throws(() => addToWishlist(full, item('one_more'), NOW), /holds 500/);
});

test('lists: create, add, share snapshot hides notes, unknown list is a 404', () => {
  let d = createList(emptyShopper(), 'Birthday ideas', 'l_abcd', NOW);
  d = addToList(d, 'l_abcd', item('p1', { note: 'for mom' }), NOW);
  d = setListShare(d, 'l_abcd', 'f'.repeat(40), NOW);
  assert.equal(d.lists[0].shareToken, 'f'.repeat(40));
  const pub = publicList(d.lists[0], 'Kenne');
  assert.equal((pub.items[0] as any).note, undefined, 'private notes stay private');
  assert.equal((pub as any).uid, undefined);
  d = setListShare(d, 'l_abcd', undefined, NOW);
  assert.equal(d.lists[0].shareToken, undefined);
  assert.throws(() => addToList(d, 'l_nope', item('p2'), NOW), (e: any) => e.status === 404);
  assert.throws(() => createList(d, '   ', 'l_x1234', NOW), /name/);
});

test('cart: a shop page replaces only its own lines; other shops stay', () => {
  let d = replaceCartScope(emptyShopper(), [line('a1', 'shop_a'), line('b1', 'shop_b', 2)], null, NOW);
  d = replaceCartScope(d, [line('a2', 'shop_a', 3)], ['a1', 'a2', 'a3'], NOW);
  assert.deepEqual(d.cart.map(l => l.productId).sort(), ['a2', 'b1']);
  const groups = cartByShop(d.cart);
  assert.deepEqual(groups.map(g => [g.sellerId, g.count, g.subtotalCents]).sort(), [['shop_a', 3, 3000], ['shop_b', 2, 2000]]);
  assert.equal(normalizeCartLine({ productId: 'p', sellerId: 's', title: 't', priceCents: 100, quantity: 500 }, NOW)!.quantity, 99);
  assert.equal(normalizeCartLine({ productId: 'p', sellerId: 's', title: 't', priceCents: -1, quantity: 1 }, NOW), null);
});

test('mergeLocal: signed-out saves join the account; account rows win', () => {
  const acct = addToWishlist(emptyShopper(), item('p1'), NOW);
  const merged = mergeLocal(acct, { wishlist: [item('p1', { title: 'Older copy' }), item('p9')], cart: [line('c1', 'shop_c')] }, NOW);
  assert.deepEqual(merged.wishlist.map(i => i.refId), ['p1', 'p9']);
  assert.equal(merged.wishlist[0].title, 'Item p1');
  assert.equal(merged.cart.length, 1);
  assert.equal(mergeLocal(merged, { wishlist: [item('p9')] }, NOW), merged, 'nothing new = no write');
});

test('parseShopper: round-trips and survives a corrupt doc', () => {
  const d = addToList(createList(addToWishlist(emptyShopper(), item('p1'), NOW), 'L', 'l_abcd', NOW), 'l_abcd', item('p2'), NOW);
  assert.deepEqual(parseShopper({ json: serializeShopper(d) }, NOW), d);
  assert.deepEqual(parseShopper({ json: '{oops' }, NOW), emptyShopper());
  assert.equal(parseShopper({ json: JSON.stringify({ wishlist: [{ kind: 'x' }, item('ok')] }) }, NOW).wishlist.length, 1);
});

// ── Purchase history ────────────────────────────────────────────────────────────────────────────────

test('purchases: store order status, partial refund and order link', () => {
  const p = fromStoreOrder('so_9', { status: 'CONFIRMED', subtotalCents: 2000, shippingCents: 599, refundedCents: 500, items: '[{"title":"Mug","qty":2}]', statusToken: 'b'.repeat(48), createdAt: NOW });
  assert.equal(p.status, 'partially_refunded');
  assert.equal(p.amountCents, 2599);
  assert.equal(p.orderUrl, `/o/${'b'.repeat(48)}`);
  assert.equal(fromStoreOrder('x', { status: 'PENDING_PAYMENT' }).status, 'pending');
  assert.equal(fromStoreOrder('x', { status: 'REFUNDED' }).status, 'refunded');
  assert.equal(fromStoreOrder('x', { statusToken: 'javascript:1' }).orderUrl, undefined);
});

test('purchases: Stripe session fills receipts and refunds; refunded rental license', () => {
  const s = fromCheckoutSession({ id: 'cs_1', status: 'complete', payment_status: 'paid', amount_total: 1000, created: 1_700_000_000, metadata: { type: 'gencloud_pack' }, payment_intent: { id: 'pi_1', latest_charge: { amount_refunded: 1000, refunded: true, receipt_url: 'https://pay.stripe.com/r/1' } } });
  assert.equal(s.kind, 'credits');
  assert.equal(s.status, 'refunded');
  assert.equal(s.receiptUrl, 'https://pay.stripe.com/r/1');
  assert.equal(s.at, 1_700_000_000_000, 'seconds become ms');
  assert.equal(fromCheckoutSession({ id: 'cs_2', metadata: { type: 'plan_catalog', sku: 'downloads_tb' }, payment_status: 'paid' }).kind, 'topup');
  const lic = fromLicense('film_f1', { workKind: 'film', grant: 'RENTAL', priceCents: 399, revokedAt: 1, revokeReason: 'refund', issuedAt: NOW }, NOW);
  assert.equal(lic.status, 'refunded');
  assert.equal(lic.refundedCents, 399);
  assert.equal(fromInvoice({ id: 'in_d', status: 'draft' }), null);
});

test('mergePurchases: records win status, Stripe adds the receipt, first subscription checkout folds into invoices', () => {
  const all = samplePurchases(NOW);
  const merged = mergePurchases([...all.shop, ...all.merch, ...all.tickets, ...all.content], all.stripe);
  const shop = merged.find(p => p.id === 'so:so_1')!;
  assert.equal(shop.receiptUrl, 'https://pay.stripe.com/receipts/lab_shop1', 'receipt joined by session id');
  assert.equal(shop.fulfillment, 'On the way');
  assert.equal(merged.filter(p => p.refs.sessionId === 'cs_shop1').length, 1, 'no duplicate for the same checkout');
  assert.ok(!merged.some(p => p.id === 'cs:cs_sub1'), 'subscription first checkout dropped when its invoices are listed');
  assert.ok(merged.some(p => p.id === 'in:in_1' && p.invoicePdf));
  assert.deepEqual(merged.map(p => p.at), [...merged.map(p => p.at)].sort((a, b) => b - a), 'newest first');
  assert.ok(merged.some(p => p.kind === 'credits') && merged.some(p => p.kind === 'topup') && merged.some(p => p.kind === 'plus') && merged.some(p => p.kind === 'ticket'));
  assert.equal(filterPurchases(merged, { kind: 'ticket' }).length, 1);
  assert.equal(filterPurchases(merged, { q: 'hoodie' }).length, 1);
});

// ── Router over HTTP (the same app the lab runs) ────────────────────────────────────────────────────

async function serve(opts: Parameters<typeof labApp>[0] = {}) {
  const lab = labApp({ now: () => NOW, ...opts });
  const server = lab.app.listen(0);
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown, uid: string | null = 'u_1') => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(uid ? { 'x-lab-uid': uid } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() as any };
  };
  return { ...lab, call, close: () => new Promise(r => server.close(r)) };
}

test('router: needs sign-in; wishlist and cart persist to the account doc', async () => {
  const s = await serve();
  try {
    assert.equal((await s.call('GET', '/api/store/me', undefined, null)).status, 401);
    const add = await s.call('POST', '/api/store/me/wishlist', { item: { kind: 'merch', refId: 'm_tee', title: 'Tee', sellerId: 'shop_m', priceCents: 2900 } });
    assert.equal(add.status, 200);
    assert.equal(add.json.wishlist.length, 1);
    assert.equal((await s.call('POST', '/api/store/me/wishlist', { item: { kind: 'merch', title: 'no id' } })).status, 400);
    await s.call('PUT', '/api/store/me/cart', { lines: [line('a1', 'shop_a'), line('b1', 'shop_b')], scope: null });
    const scoped = await s.call('PUT', '/api/store/me/cart', { lines: [], scope: ['a1'] });
    assert.deepEqual(scoped.json.cart.map((l: any) => l.productId), ['b1']);
    const again = await s.call('GET', '/api/store/me');
    assert.equal(again.json.wishlist[0].refId, 'm_tee', 'another device sees the same wishlist');
    assert.ok(s.cas.docs.get('u_1')?.data.json, 'stored as one JSON string');
    assert.equal((await s.call('GET', '/api/store/me', undefined, 'u_2')).json.wishlist.length, 0, 'accounts are separate');
    const del = await s.call('DELETE', `/api/store/me/wishlist/${encodeURIComponent('merch:m_tee:')}`);
    assert.equal(del.json.wishlist.length, 0);
  } finally { await s.close(); }
});

test('router: shared list link is public, current, and dies when sharing stops', async () => {
  const s = await serve();
  try {
    const made = await s.call('POST', '/api/store/me/lists', { name: 'Supply run' });
    const id = made.json.lists[0].id;
    await s.call('POST', `/api/store/me/lists/${id}/items`, { item: { kind: 'product', refId: 'p_cups', title: 'Cups', note: 'secret', priceCents: 500 } });
    const shared = await s.call('POST', `/api/store/me/lists/${id}/share`, { on: true });
    const token = shared.json.lists[0].shareToken;
    assert.match(token, /^[a-f0-9]{40}$/);
    const pub = await s.call('GET', `/api/store/shared-lists/${token}`, undefined, null);
    assert.equal(pub.status, 200);
    assert.equal(pub.json.list.name, 'Supply run');
    assert.equal(pub.json.list.ownerName, 'Lab Owner');
    assert.equal(pub.json.list.items[0].note, undefined);
    assert.ok(!JSON.stringify(pub.json).includes('u_1'), 'no owner id in the public view');
    await s.call('POST', `/api/store/me/lists/${id}/items`, { item: { kind: 'product', refId: 'p_plates', title: 'Plates' } });
    assert.equal((await s.call('GET', `/api/store/shared-lists/${token}`, undefined, null)).json.list.items.length, 2, 'snapshot stays current');
    await s.call('POST', `/api/store/me/lists/${id}/share`, { on: false });
    assert.equal((await s.call('GET', `/api/store/shared-lists/${token}`, undefined, null)).status, 404);
    assert.equal((await s.call('GET', '/api/store/shared-lists/not-a-token', undefined, null)).status, 404);
    // Deleting a shared list retires its link too.
    const again = await s.call('POST', `/api/store/me/lists/${id}/share`, { on: true });
    const t2 = again.json.lists[0].shareToken;
    assert.notEqual(t2, token, 'a fresh link each time');
    await s.call('DELETE', `/api/store/me/lists/${id}`);
    assert.equal((await s.call('GET', `/api/store/shared-lists/${t2}`, undefined, null)).status, 404);
  } finally { await s.close(); }
});

test('router: purchases merge every source and report a failed one instead of hiding it', async () => {
  const s = await serve({ failSource: 'tickets' });
  try {
    const r = await s.call('GET', '/api/store/me/purchases');
    assert.equal(r.status, 200);
    assert.equal(r.json.sources.tickets, 'failed');
    assert.equal(r.json.sources.stripe, 'ok');
    assert.ok(r.json.purchases.length >= 8);
    assert.ok(!r.json.purchases.some((p: any) => p.kind === 'ticket'));
  } finally { await s.close(); }
});

test('rules: shopper collections are server-only (no client rule matches them, so Firestore denies)', () => {
  const rules = readFileSync('firestore.rules', 'utf8');
  for (const c of ['shopperAccounts', 'shopperListShares']) assert.ok(!rules.includes(`/${c}/`), `${c} must not be opened to clients`);
  // A catch-all allow would expose them anyway.
  assert.ok(!/match \/\{document=\*\*\}\s*\{\s*allow (read|write)/.test(rules), 'no global allow');
  const store = memoryStore();
  assert.equal(store.docs.size, 0);
});

// ── Browser client sync (two devices, one account) ─────────────────────────────────────────────────

test('client: a delete on one device is not undone by another device’s cache; sign-out drops the cache', async () => {
  const { createShopperClient } = await import('../services/store/shopperClient');
  const s = await serve();
  // One localStorage per device.
  const device = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
  const g = globalThis as any;
  const make = (ls: any, signedIn: { v: boolean }) => { g.localStorage = ls; return createShopperClient({
    token: async () => (signedIn.v ? 'tok' : null),
    fetch: async (u, init) => { const r = await s.call(String(init.method || 'GET'), u, init.body ? JSON.parse(String(init.body)) : undefined, signedIn.v ? 'u_dev' : null); return new Response(JSON.stringify(r.json), { status: r.status }); },
  }); };
  try {
    const lsA = device(), lsB = device(), inA = { v: true }, inB = { v: true };
    const a = make(lsA, inA); await a.refresh();
    await a.save({ kind: 'product', refId: 'p1', title: 'Hoodie', sellerId: 'shop_a' });
    g.localStorage = lsB; const b = make(lsB, inB); await b.refresh();
    assert.equal(b.getState().doc.wishlist.length, 1, 'device B sees device A’s save');
    await b.unsave('product:p1:');
    g.localStorage = lsA; const a2 = make(lsA, inA); await a2.refresh();   // device A reloads with a stale cache
    assert.equal(a2.getState().doc.wishlist.length, 0, 'the stale cache must not bring it back');
    // Signed-out saves DO join the account at sign-in.
    inA.v = false; const a3 = make(lsA, inA); await a3.refresh();
    assert.equal(a3.getState().doc.wishlist.length, 0, 'signed out: the account copy is gone from this device');
    await a3.save({ kind: 'merch', refId: 'm1', title: 'Tee', sellerId: 'shop_m' });
    inA.v = true; await a3.refresh();
    assert.deepEqual(a3.getState().doc.wishlist.map(i => i.refId), ['m1']);
    assert.equal(a3.getState().signedIn, true);
  } finally { delete g.localStorage; await s.close(); }
});

// ── Stress, failure and abuse cases ────────────────────────────────────────────────────────────────

const deviceStorage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
async function clientFor(s: Awaited<ReturnType<typeof serve>>, uid: string | null, ls = deviceStorage()) {
  const { createShopperClient } = await import('../services/store/shopperClient');
  (globalThis as any).localStorage = ls;
  return createShopperClient({
    token: async () => (uid ? 'tok' : null),
    fetch: async (u, init) => { const r = await s.call(String(init.method || 'GET'), u, init.body ? JSON.parse(String(init.body)) : undefined, uid); return new Response(JSON.stringify(r.json), { status: r.status }); },
  });
}

test('stress: 30 parallel saves all land (compare-and-swap, no lost writes); mixed list edits at once', async () => {
  const s = await serve();
  try {
    const res = await Promise.all(Array.from({ length: 30 }, (_, k) =>
      s.call('POST', '/api/store/me/wishlist', { item: { kind: 'product', refId: `p${k}`, title: `P${k}` } })));
    assert.deepEqual([...new Set(res.map(x => x.status))], [200], 'no tap is refused');
    const r = await s.call('GET', '/api/store/me');
    assert.equal(r.json.wishlist.length, 30);
    const id = (await s.call('POST', '/api/store/me/lists', { name: 'Run' })).json.lists[0].id;
    await Promise.all([
      s.call('PATCH', `/api/store/me/lists/${id}`, { name: 'Supply run' }),
      ...Array.from({ length: 10 }, (_, k) => s.call('POST', `/api/store/me/lists/${id}/items`, { item: { kind: 'product', refId: `i${k}`, title: `I${k}` } })),
      s.call('POST', `/api/store/me/lists/${id}/share`, { on: true }),
    ]);
    const l = (await s.call('GET', '/api/store/me')).json.lists[0];
    assert.equal(l.name, 'Supply run');
    assert.equal(l.items.length, 10);
    assert.ok(l.shareToken);
    assert.equal((await s.call('GET', `/api/store/shared-lists/${l.shareToken}`, undefined, null)).json.list.items.length, 10, 'public view matches');
  } finally { await s.close(); }
});

test('client: rapid taps without waiting are all saved, in order, and the screen matches the account', async () => {
  const s = await serve();
  try {
    const c = await clientFor(s, 'u_tap');
    const boot = c.refresh();
    // Taps before the first load finishes must not be lost or sent early.
    const taps = Array.from({ length: 12 }, (_, k) => c.save({ kind: 'merch', refId: `m${k}`, title: `M${k}` }));
    taps.push(c.unsave('merch:m3:'));
    taps.push(c.toggleSave({ kind: 'merch', refId: 'm5', title: 'M5' }));   // un-hearts m5
    await Promise.all([boot, ...taps]);
    const server = (await s.call('GET', '/api/store/me', undefined, 'u_tap')).json.wishlist.map((i: any) => i.refId).sort();
    const screen = c.getState().doc.wishlist.map(i => i.refId).sort();
    assert.equal(server.length, 10);
    assert.ok(!server.includes('m3') && !server.includes('m5'));
    assert.deepEqual(screen, server, 'what you see is what is saved');
  } finally { delete (globalThis as any).localStorage; await s.close(); }
});

test('client: a failed save says so and the screen goes back to what is really saved', async () => {
  let fail = false;
  const s = await serve({ failWrites: () => fail });
  try {
    const c = await clientFor(s, 'u_fail');
    await c.refresh();
    await c.save({ kind: 'merch', refId: 'keep', title: 'Keep' });
    fail = true;
    const r = await c.save({ kind: 'merch', refId: 'lost', title: 'Lost' });
    fail = false;
    assert.equal(r.ok, false);
    assert.match(c.getState().error, /Could not save/);
    assert.deepEqual(c.getState().doc.wishlist.map(i => i.refId), ['keep'], 'the unsaved heart is not left showing');
    assert.equal((await s.call('GET', '/api/store/me', undefined, 'u_fail')).json.wishlist.length, 1);
  } finally { delete (globalThis as any).localStorage; await s.close(); }
});

test('client: two devices editing different cart items at once keep both', async () => {
  const s = await serve();
  try {
    const a = await clientFor(s, 'u_cart'); await a.refresh();
    await a.addLine(line('shirt', 'shop_a'));
    const b = await clientFor(s, 'u_cart'); await b.refresh();
    // A still shows only the shirt when B adds a mug; then A changes the shirt quantity.
    await b.addLine(line('mug', 'shop_b'));
    await a.setQty('shirt|', 3);
    const cart = (await s.call('GET', '/api/store/me', undefined, 'u_cart')).json.cart;
    assert.deepEqual(cart.map((l: any) => [l.productId, l.quantity]).sort(), [['mug', 1], ['shirt', 3]], 'A’s edit must not wipe B’s mug');
    await a.removeLine('shirt|');
    assert.deepEqual((await s.call('GET', '/api/store/me', undefined, 'u_cart')).json.cart.map((l: any) => l.productId), ['mug']);
  } finally { delete (globalThis as any).localStorage; await s.close(); }
});

test('client: createList with other taps in flight returns the real list id', async () => {
  const s = await serve();
  try {
    const c = await clientFor(s, 'u_list'); await c.refresh();
    const tap = c.save({ kind: 'merch', refId: 'x', title: 'X' });
    const made = await c.createList('Gifts');
    const tap2 = c.save({ kind: 'merch', refId: 'y', title: 'Y' });
    assert.equal(made.ok, true);
    const add = await c.addToList((made as any).id, { kind: 'merch', refId: 'x', title: 'X' });
    await Promise.all([tap, tap2]);
    assert.equal(add.ok, true);
    const lists = (await s.call('GET', '/api/store/me', undefined, 'u_list')).json.lists;
    assert.equal(lists[0].items.length, 1);
  } finally { delete (globalThis as any).localStorage; await s.close(); }
});

test('abuse: other accounts can’t touch my lists; a stopped link stays dead even if retiring the pointer failed', async () => {
  const s = await serve();
  try {
    const id = (await s.call('POST', '/api/store/me/lists', { name: 'Mine' })).json.lists[0].id;
    const token = (await s.call('POST', `/api/store/me/lists/${id}/share`, { on: true })).json.lists[0].shareToken;
    assert.equal((await s.call('DELETE', `/api/store/me/lists/${id}`, undefined, 'intruder')).status, 200, 'deleting a list you do not have is a no-op');
    assert.equal((await s.call('POST', `/api/store/me/lists/${id}/items`, { item: { kind: 'product', refId: 'p', title: 'p' } }, 'intruder')).status, 404);
    assert.equal((await s.call('GET', '/api/store/me', undefined, 'u_1')).json.lists.length, 1, 'still there');
    // Break pointer writes, then stop sharing: the link must still die (the page re-checks the live list).
    const realPatch = s.store.patch;
    (s.store as any).patch = async () => false;
    await s.call('POST', `/api/store/me/lists/${id}/share`, { on: false });
    (s.store as any).patch = realPatch;
    assert.equal(s.store.docs.get(`shopperListShares/${token}`)?.revoked, false, 'pointer write failed as simulated');
    assert.equal((await s.call('GET', `/api/store/shared-lists/${token}`, undefined, null)).status, 404);
    // A forged pointer to someone's list without the matching token on that list is refused.
    await s.store.patch('shopperListShares/' + 'd'.repeat(40), { uid: 'u_1', listId: id, revoked: false });
    assert.equal((await s.call('GET', `/api/store/shared-lists/${'d'.repeat(40)}`, undefined, null)).status, 404);
  } finally { await s.close(); }
});

test('abuse: junk input never crashes and never saves junk', async () => {
  const s = await serve();
  try {
    for (const body of [{}, { item: null }, { item: 'x' }, { item: { kind: 'product', refId: '../../etc', title: 't' } }, { item: { kind: 'product', refId: 'p', title: 'x'.repeat(5000), image: 'data:text/html,<script>' } }]) {
      const r = await s.call('POST', '/api/store/me/wishlist', body);
      assert.ok(r.status === 400 || r.status === 200, `status ${r.status}`);
      if (r.status === 200) { assert.ok(r.json.wishlist[0].title.length <= 160); assert.equal(r.json.wishlist[0].image, undefined); }
    }
    assert.equal((await s.call('PATCH', '/api/store/me/lists/not_a_list', { name: 'x' })).status, 404);
    assert.equal((await s.call('PUT', '/api/store/me/cart', { lines: 'nope', scope: 5 })).status, 200);
    assert.equal((await s.call('PUT', '/api/store/me/cart', { lines: [{ productId: 'p', sellerId: 's', title: 't', priceCents: 'free', quantity: 1 }], scope: null })).json.cart.length, 0);
    const tooMany = Array.from({ length: 150 }, (_, k) => line(`c${k}`, 'shop'));
    assert.equal((await s.call('PUT', '/api/store/me/cart', { lines: tooMany, scope: null })).status, 400);
    assert.equal((await s.call('GET', '/api/store/shared-lists/' + 'z'.repeat(40), undefined, null)).status, 404);
  } finally { await s.close(); }
});

test('purchases: Stripe down still shows Plajah’s own records and says what failed', async () => {
  const s = await serve();
  try {
    s.deps.stripePurchases = async () => { throw new Error('stripe 500'); };
    const r = await s.call('GET', '/api/store/me/purchases');
    assert.equal(r.status, 200);
    assert.equal(r.json.sources.stripe, 'failed');
    assert.ok(r.json.purchases.some((p: any) => p.kind === 'shop'));
    assert.ok(r.json.purchases.every((p: any) => !p.receiptUrl || p.receiptUrl.startsWith('https://')));
  } finally { await s.close(); }
});

test('purchases: walked-away checkouts never show as purchases; a fresh unpaid one shows for a day', () => {
  const expired = fromCheckoutSession({ id: 'cs_x', status: 'expired', payment_status: 'unpaid', amount_total: 11900, created: (NOW - 3600_000) / 1000, metadata: {} });
  const freshPending = fromStoreOrder('so_p', { status: 'PENDING_PAYMENT', subtotalCents: 500, createdAt: NOW - 600_000 });
  const oldPending = fromStoreOrder('so_o', { status: 'PENDING_PAYMENT', subtotalCents: 500, createdAt: NOW - 3 * 86_400_000 });
  const expiredOrder = fromStoreOrder('so_e', { status: 'EXPIRED', subtotalCents: 500, createdAt: NOW - 600_000 });
  const out = mergePurchases([freshPending, oldPending, expiredOrder], [expired], NOW);
  assert.deepEqual(out.map(p => p.id), ['so:so_p']);
});

test('store checkout fees: 5% on goods + shipping (never tax), 0% with Plajah+, processing passed through', async () => {
  const { storeOrderFees } = await import('../services/payments/saleFees');
  const f = storeOrderFees({ merchandiseCents: 4800, shippingCents: 599, totalCents: 4800 + 599 + 400 }, false);
  assert.equal(f.platformFeeCents, Math.round((4800 + 599) * 0.05));
  assert.equal(f.processingCents, Math.ceil(5799 * 0.029) + 30);
  assert.equal(f.sellerCents + f.applicationFeeCents, 5799, 'every cent accounted for');
  const plus = storeOrderFees({ merchandiseCents: 4800, shippingCents: 0, totalCents: 4800 }, true);
  assert.equal(plus.platformFeeCents, 0);
  assert.equal(storeOrderFees({ merchandiseCents: 0, shippingCents: 0, totalCents: 0 }, false).applicationFeeCents, 0);
});

// ── Independent review findings (each was a real bug; these pin the fixes) ──────────────────────────

test('review #1: org purchases never show in a staff member’s personal history', async () => {
  const { isOrgPurchase, ownCheckoutSession } = await import('../services/store/shopperCore');
  const org = { metadata: { type: 'plan_catalog', sku: 'org', buyer: 'org', orgId: 'org_1', uid: 'staff' }, customer: 'cus_org' };
  assert.equal(ownCheckoutSession(org, 'staff', 'staff@example.test'), false);
  assert.equal(ownCheckoutSession({ metadata: { type: 'plajahplus_entity', entityId: 'org_1', subscriberKey: 'org_1', uid: 'staff' } }, 'staff', ''), false);
  assert.equal(ownCheckoutSession({ metadata: { type: 'plan_catalog', sku: 'drive_1t', buyer: 'person', uid: 'staff' } }, 'staff', ''), true);
  assert.equal(ownCheckoutSession({ metadata: { uid: 'someone_else' } }, 'staff', ''), false);
  assert.equal(ownCheckoutSession({ metadata: {}, customer_email: 'Staff@Example.test' }, 'staff', 'staff@example.test'), true);
  assert.equal(isOrgPurchase({ type: 'plajahplus', uid: 'u', subscriberKey: 'u' }), false, 'personal Plajah+ is personal');
});

test('review #4: saved links can’t leave the site (backslash and protocol-relative tricks)', () => {
  for (const bad of ['/\\evil.com', '//evil.com', '/\\/evil.com', '/ok\\..\\x', 'https://evil.com', 'javascript:alert(1)', '/a b'])
    assert.equal(normalizeSaved({ kind: 'product', refId: 'p', title: 't', href: bad }, NOW)!.href, undefined, bad);
  assert.equal(normalizeSaved({ kind: 'product', refId: 'p', title: 't', href: '/?view=store&store=plans' }, NOW)!.href, '/?view=store&store=plans');
});

test('review #5 #8: merch orders get their date and item name; tickets never show a raw id', async () => {
  const { fromMerchOrder, fromTicket } = await import('../services/store/shopperCore');
  const m = fromMerchOrder('mo_1', { status: 'paid', timestamp: NOW - 1000, subtotalUsd: 25, itemsJson: JSON.stringify([{ name: 'Studio tee' }, { name: 'Cap' }]) });
  assert.equal(m.at, NOW - 1000);
  assert.equal(m.title, 'Studio tee + 1 more');
  const stale = fromMerchOrder('mo_2', { status: 'pending_payment', timestamp: NOW - 3 * 86_400_000, subtotalUsd: 25 });
  assert.equal(mergePurchases([stale], [], NOW).length, 0, 'an abandoned merch checkout drops out');
  assert.equal(fromTicket('t', { eventId: 'evt_9Kq2LmZx81', eventTitle: 'evt_9Kq2LmZx81', status: 'VALID' }).title, 'Event ticket');
  assert.equal(fromTicket('t', { eventId: 'e1', eventTitle: 'Detroit Worship Night', status: 'VALID' }).title, 'Detroit Worship Night');
});

test('review #7: a refund made in the Stripe dashboard shows on the subscription invoice', () => {
  const p = fromInvoice({ id: 'in_r', status: 'paid', amount_paid: 499, currency: 'usd', created: 1_700_000_000, charge: { amount_refunded: 499, refunded: true }, lines: { data: [{ description: 'Extra storage' }] } })!;
  assert.equal(p.status, 'refunded');
  assert.equal(p.refundedCents, 499);
  const part = fromInvoice({ id: 'in_p', status: 'paid', amount_paid: 499, currency: 'usd', created: 1_700_000_000, charge: { amount_refunded: 200 }, lines: { data: [] } })!;
  assert.equal(part.status, 'partially_refunded');
});

test('review #10: a full account gets a clear message instead of a vague save failure', async () => {
  const s = await serve();
  try {
    const big = 'https://cdn.example.test/' + 'x'.repeat(1900);
    let res: any;
    for (let k = 0; k < 500; k++) {
      res = await s.call('POST', '/api/store/me/wishlist', { item: { kind: 'product', refId: `p${k}`, title: 'T'.repeat(160), image: big, note: 'n'.repeat(280), sellerName: 's'.repeat(120) } });
      if (res.status !== 200) break;
    }
    assert.equal(res.status, 400);
    assert.match(res.json.error, /saved items are full/);
  } finally { await s.close(); }
});

test('review #2: a failed first load keeps signed-out saves, merges them later, and never leaks to the next person', async () => {
  let down = true;
  const s = await serve({ failWrites: () => false });
  const { createShopperClient } = await import('../services/store/shopperClient');
  const ls = deviceStorage();
  (globalThis as any).localStorage = ls;
  const signed = { uid: null as string | null };
  const mk = () => createShopperClient({
    token: async () => signed.uid,
    fetch: async (u, init) => {
      if (down && u.startsWith('/api/store/me')) return new Response(JSON.stringify({ error: 'down' }), { status: 500 });
      const r = await s.call(String(init.method || 'GET'), u, init.body ? JSON.parse(String(init.body)) : undefined, signed.uid);
      return new Response(JSON.stringify(r.json), { status: r.status });
    },
  });
  try {
    // Signed out, a guest saves something on this device.
    const guest = mk(); await guest.refresh();
    await guest.save({ kind: 'merch', refId: 'guest_pick', title: 'Guest pick' });
    // A signs in while the server is failing.
    signed.uid = 'u_A';
    const a = mk(); await a.refresh();
    assert.ok(a.getState().error, 'the failure is shown');
    assert.deepEqual(a.getState().doc.wishlist.map(i => i.refId), ['guest_pick'], 'signed-out save kept');
    // Server recovers; A's next tap retries the load first, so the guest pick is merged, not dropped.
    down = false;
    await a.save({ kind: 'merch', refId: 'a_pick', title: 'A pick' });
    assert.deepEqual((await s.call('GET', '/api/store/me', undefined, 'u_A')).json.wishlist.map((i: any) => i.refId).sort(), ['a_pick', 'guest_pick']);
    // A signs out: nothing of A's stays on the device for the next person.
    signed.uid = null; await a.refresh();
    assert.equal(a.getState().doc.wishlist.length, 0);
    signed.uid = 'u_B'; const b = mk(); await b.refresh();
    assert.equal((await s.call('GET', '/api/store/me', undefined, 'u_B')).json.wishlist.length, 0, 'B’s account got none of A’s saves');
  } finally { delete (globalThis as any).localStorage; await s.close(); }
});

test('review #9: signing out during a slow first load can’t bring the account back', async () => {
  const s = await serve();
  const { createShopperClient } = await import('../services/store/shopperClient');
  (globalThis as any).localStorage = deviceStorage();
  await s.call('POST', '/api/store/me/wishlist', { item: { kind: 'merch', refId: 'secret', title: 'Secret' } }, 'u_slow');
  let uid: string | null = 'u_slow';
  let release!: () => void; const gate = new Promise<void>(r => { release = r; });
  const c = createShopperClient({
    token: async () => uid,
    fetch: async (u, init) => { if (uid) await gate; const r = await s.call(String(init.method || 'GET'), u, undefined, 'u_slow'); return new Response(JSON.stringify(r.json), { status: r.status }); },
  });
  try {
    const first = c.refresh();               // slow load for the signed-in user: its request is now in flight
    await new Promise(r => setTimeout(r, 15));
    uid = null; const out = c.refresh();     // signs out meanwhile
    await out; release(); await first;
    assert.equal(c.getState().signedIn, false);
    assert.equal(c.getState().doc.wishlist.length, 0, 'the late answer is ignored');
  } finally { delete (globalThis as any).localStorage; await s.close(); }
});

test('review #6: a shop’s lines leave the cart only when the buyer comes back paid', async () => {
  const s = await serve();
  const g = globalThis as any;
  const sess = deviceStorage();
  g.sessionStorage = sess;
  try {
    const c = await clientFor(s, 'u_pay'); await c.refresh();
    await c.addLine(line('shirt', 'shop_a')); await c.addLine(line('mug', 'shop_b'));
    c.markCheckout([{ productId: 'shirt' }]);
    // Cancelled: back with ?order=cancelled → nothing removed.
    g.window = { location: { search: '?order=cancelled' } };
    const back1 = await clientFor(s, 'u_pay'); await back1.refresh();
    assert.equal((await s.call('GET', '/api/store/me', undefined, 'u_pay')).json.cart.length, 2);
    // Paid: back with ?order=success → only that shop's checked-out lines go.
    c.markCheckout([{ productId: 'shirt' }]);
    g.window = { location: { search: '?order=success' } };
    const back2 = await clientFor(s, 'u_pay'); await back2.refresh();
    await new Promise(r => setTimeout(r, 30));
    assert.deepEqual((await s.call('GET', '/api/store/me', undefined, 'u_pay')).json.cart.map((l: any) => l.productId), ['mug']);
  } finally { delete g.window; delete g.sessionStorage; delete g.localStorage; await s.close(); }
});

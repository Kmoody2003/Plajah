import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createApexPlacesRouter } from '../routes/apexPlaces';
import { audienceOf, current, emptyStreet, HOLD_MS, hold, parseStreet, SLOTS, type Street } from '../services/apexPlaces/core';
import { realPlaces } from '../games/apex/src/places/access';

const NOW = Date.UTC(2026, 11, 30, 12);
const CHECKS = { real: true, represents: true, allowed: true };

function world() {
  const w = {
    now: NOW, on: true, street: emptyStreet() as Street, v: 0, clash: 0, loads: 0, audits: [] as string[],
    docs: {
      'businessPages/cafe': { ownerId: 'ann', businessName: 'Ann Cafe', logoUrl: 'https://x.test/a.png', isVerified: false },
      'businessPages/shop2': { ownerId: 'ann', businessName: 'Second' }, 'businessPages/shop3': { ownerId: 'ann', businessName: 'Third' },
      'businessPages/bob': { ownerId: 'bob', businessName: 'Bob Bikes', isVerified: true },
      'businessPages/boss': { ownerId: 'admin', businessName: 'Boss Co' },
      'organizations/church': { creatorId: 'cy', admins: ['dee'], name: 'Grace Church' },
      'storeProducts/mug': { sellerId: 'ann' }, 'storeProducts/wine': { sellerId: 'ann', ageRestricted: 21 }, 'storeProducts/bell': { sellerId: 'bob' },
    } as Record<string, Record<string, unknown>>,
    users: {
      grown: { birthYear: 1990 }, kid: { isChild: true, birthYear: 1990 }, teen: { birthYear: 2010 }, pupil: { accountType: 'STUDENT', birthYear: 1990 }, noage: { displayName: 'x' },
    } as Record<string, Record<string, unknown>>,
  };
  const app = express();
  const who = (q: express.Request) => String(q.headers.authorization ?? '').replace('Bearer ', '') || null;
  app.use(createApexPlacesRouter({
    authMiddleware: (q: any, s, n) => { q.uid = who(q); if (q.uid) n(); else s.status(401).end(); },
    requireAdmin: (q: any, s, n) => { if (/^admin/.test(q.uid)) n(); else s.status(403).json({ error: 'no' }); },
    enabled: () => w.on, now: () => w.now, uidOf: async (q) => who(q), user: async (u) => w.users[u] ?? null, get: async (p) => w.docs[p] ?? null,
    load: async () => { w.loads++; return { street: parseStreet(JSON.stringify(w.street)), version: String(w.v) }; },
    save: async (s, v) => { if (w.clash > 0) { w.clash--; w.v++; return false; } if (v !== String(w.v)) return false; w.street = s; w.v++; return true; },
    audit: async (by, what, slot) => { w.audits.push(`${by} ${what} ${slot}`); },
  }));
  const server = app.listen(0), base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (as: string | null, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { ...(as ? { Authorization: `Bearer ${as}` } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) as any };
  };
  const claim = (as: string, what: string, slot: string, id = 'cafe', kind = 'business', look?: unknown) => call(as, '/api/apex/places/claim', { do: what, slot, owner: { kind, id }, look });
  const admin = (as: string, slot: string, body: unknown) => call(as, `/api/admin/apex/places/${slot}`, body);
  const askedKey = async (slot: string) => (await call('admin2', '/api/admin/apex/places')).body.places.find((p: any) => p.slot === slot)?.askedKey;
  const seen = async (as: string | null) => (await call(as, '/api/apex/places')).body.places as any[];
  const golive = async () => { await claim('ann', 'hold', SLOTS[0]); await claim('ann', 'submit', SLOTS[0], 'cafe', 'business', { sign: 'gilt', productIds: ['mug'] }); return admin('admin2', SLOTS[0], { do: 'approve', checks: CHECKS, look: await askedKey(SLOTS[0]) }); };
  return { w, base, call, claim, admin, askedKey, seen, golive, close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }) };
}

test('only a known adult is an adult', () => {
  const day = (y: number, m: number, d: number) => Date.UTC(y, m, d);
  assert.equal(audienceOf(null, NOW), 'unknown');
  assert.equal(audienceOf({}, NOW), 'unknown');
  assert.equal(audienceOf({ birthYear: 1990 }, NOW), 'adult');
  assert.equal(audienceOf({ birthYear: 2008 }, NOW), 'restricted', 'turning 18 this year may still be 17');
  assert.equal(audienceOf({ dateOfBirth: day(2008, 11, 30) }, NOW), 'adult', '18 today');
  assert.equal(audienceOf({ dateOfBirth: day(2008, 11, 31) }, NOW), 'restricted', '18 tomorrow');
  for (const p of [{ isChild: true }, { accountType: 'child' }, { accountType: 'TEACHER' }, { isStudent: true }, { guardianUid: 'g' }, { childState: 'SCHOOL_PROVISIONED' }, { provisionedByTeacherUid: 't' }]) assert.equal(audienceOf({ birthYear: 1980, ...p }, NOW), 'restricted', JSON.stringify(p));
});

test('a claim goes from hold to live, and only known adults see it', async () => {
  const t = world();
  assert.equal((await t.claim('ann', 'hold', SLOTS[0])).status, 200);
  assert.deepEqual(await t.seen('grown'), []);
  assert.equal((await t.claim('ann', 'submit', SLOTS[0], 'cafe', 'business', { sign: 'gilt', awning: 'navy', productIds: ['mug'] })).status, 200);
  assert.deepEqual(await t.seen('grown'), [], 'waiting is not live');
  assert.equal((await t.admin('admin2', SLOTS[0], { do: 'approve', checks: CHECKS, look: await t.askedKey(SLOTS[0]) })).status, 200);
  const got = await t.seen('grown');
  assert.deepEqual(got, [{ slot: SLOTS[0], kind: 'business', pageId: 'cafe', name: 'Ann Cafe', logoUrl: 'https://x.test/a.png', sign: 'gilt', awning: 'navy', productIds: ['mug'] }], 'and nothing about who asked');
  for (const who of ['kid', 'teen', 'pupil', 'noage', 'nobody', null]) assert.deepEqual(await t.seen(who), [], String(who));
  assert.deepEqual(t.w.audits, [`admin2 apexPlaces.approve ${SLOTS[0]}`]);
  await t.close();
});

test('people who do not run the page cannot claim, and nobody approves their own', async () => {
  const t = world();
  assert.equal((await t.claim('bob', 'hold', SLOTS[0], 'cafe')).status, 403);
  assert.equal((await t.claim('ann', 'hold', SLOTS[0], 'missing')).status, 403);
  assert.equal((await t.claim('eve', 'hold', SLOTS[0], 'church', 'organization')).status, 403);
  assert.equal((await t.claim('dee', 'hold', SLOTS[1], 'church', 'organization')).status, 200);
  assert.equal((await t.claim('ann', 'hold', SLOTS[0], '../users/ann')).status, 400);
  assert.equal((await t.call(null, '/api/apex/places/claim', { do: 'hold' })).status, 401);
  await t.claim('admin', 'hold', SLOTS[2], 'boss'); await t.claim('admin', 'submit', SLOTS[2], 'boss', 'business', {});
  const look = await t.askedKey(SLOTS[2]);
  assert.equal((await t.admin('admin', SLOTS[2], { do: 'approve', checks: CHECKS, look })).status, 403);
  assert.equal((await t.admin('ann', SLOTS[2], { do: 'approve', checks: CHECKS, look })).status, 403);
  assert.equal((await t.admin('admin2', SLOTS[2], { do: 'approve', checks: { real: true, allowed: true }, look })).status, 400, 'all three checks');
  assert.equal((await t.admin('admin2', SLOTS[2], { do: 'approve', checks: CHECKS, look })).status, 200);
  await t.close();
});

test('one storefront a page, two a person, and nobody takes a taken one', async () => {
  const t = world();
  await t.claim('ann', 'hold', SLOTS[0]);
  assert.equal((await t.claim('ann', 'hold', SLOTS[1])).status, 409);
  assert.equal((await t.claim('bob', 'hold', SLOTS[0], 'bob')).status, 409);
  assert.equal((await t.claim('ann', 'hold', SLOTS[1], 'shop2')).status, 200);
  assert.equal((await t.claim('ann', 'hold', SLOTS[2], 'shop3')).status, 409);
  assert.equal((await t.claim('bob', 'hold', 'labrosse-99', 'bob')).status, 400);
  assert.equal((await t.claim('bob', 'release', SLOTS[0], 'bob')).status, 404, 'only your own');
  t.w.now += HOLD_MS;
  assert.equal((await t.claim('bob', 'hold', SLOTS[0], 'bob')).status, 200, 'a hold runs out');
  await t.close();
});

test('two people at once: one gets it, and a lost race is tried again', async () => {
  const t = world();
  const r = await Promise.all([t.claim('ann', 'hold', SLOTS[0]), t.claim('bob', 'hold', SLOTS[0], 'bob')]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  t.w.clash = 2; assert.equal((await t.claim('dee', 'hold', SLOTS[3], 'church', 'organization')).status, 200);
  t.w.clash = 9; assert.equal((await t.claim('ann', 'hold', SLOTS[4], 'shop2')).status, 409);
  await t.close();
});

test('products must be the store\'s own and not age-restricted', async () => {
  const t = world(); await t.claim('ann', 'hold', SLOTS[0]);
  const ask = async (look: unknown) => (await t.claim('ann', 'submit', SLOTS[0], 'cafe', 'business', look)).status;
  assert.equal(await ask({ productIds: ['bell'] }), 400); assert.equal(await ask({ productIds: ['wine'] }), 400);
  assert.equal(await ask({ productIds: ['none'] }), 400); assert.equal(await ask({ productIds: Array(7).fill('mug') }), 400);
  assert.equal(await ask({ sign: 'blinking' }), 400); assert.equal(await ask({ productIds: ['mug'] }), 200);
  await t.close();
});

test('a changed name or look waits, and the admin approves exactly what they saw', async () => {
  const t = world(); await t.golive();
  t.w.docs['businessPages/cafe'].businessName = 'Something Rude'; t.w.now += 60_000;
  assert.equal((await t.seen('grown'))[0].name, 'Ann Cafe', 'editing the page does not change the sign');
  const old = await (async () => { await t.claim('ann', 'submit', SLOTS[0], 'cafe', 'business', { sign: 'neon' }); return t.askedKey(SLOTS[0]); })();
  assert.equal((await t.seen('grown'))[0].sign, 'gilt');
  await t.claim('ann', 'submit', SLOTS[0], 'cafe', 'business', { sign: 'deco' });
  assert.equal((await t.admin('admin2', SLOTS[0], { do: 'approve', checks: CHECKS, look: old })).status, 409);
  assert.equal((await t.admin('admin2', SLOTS[0], { do: 'decline' })).status, 400, 'a reason is needed');
  assert.equal((await t.admin('admin2', SLOTS[0], { do: 'decline', reason: 'the name' })).status, 200);
  assert.equal((await t.seen('grown'))[0].name, 'Ann Cafe', 'declining a change keeps the approved shop');
  assert.equal((await t.call('ann', '/api/apex/places/mine')).body.places[0].decision.reason, 'the name');
  await t.close();
});

test('taken down: gone at once, and not back until it is lifted', async () => {
  const t = world(); await t.golive(); assert.equal((await t.seen('grown')).length, 1);
  assert.equal((await t.admin('admin2', SLOTS[0], { do: 'takedown', reason: 'closed' })).status, 200);
  assert.deepEqual(await t.seen('grown'), []);
  assert.equal((await t.claim('ann', 'hold', SLOTS[0])).status, 403);
  assert.equal((await t.call('admin2', '/api/admin/apex/places-lift', { owner: { kind: 'business', id: 'cafe' } })).status, 200);
  assert.equal((await t.claim('ann', 'hold', SLOTS[0])).status, 200);
  await t.close();
});

test('a page that is deleted, hidden or sold drops off the street', async () => {
  for (const spoil of [(d: any) => { delete d['businessPages/cafe']; }, (d: any) => { d['businessPages/cafe'].isPublic = false; }, (d: any) => { d['businessPages/cafe'].ownerId = 'bob'; }]) {
    const t = world(); await t.golive(); assert.equal((await t.seen('grown')).length, 1);
    spoil(t.w.docs); t.w.now += 31_000; assert.deepEqual(await t.seen('grown'), []); await t.close();
  }
});

test('switched off: players get an empty list and nothing can be claimed', async () => {
  const t = world(); await t.golive(); t.w.on = false;
  assert.deepEqual(await t.seen('grown'), []); assert.equal((await t.claim('ann', 'hold', SLOTS[1], 'shop2')).status, 404);
  assert.equal((await t.call('admin2', '/api/admin/apex/places')).status, 404); await t.close();
});

test('a damaged record is an error, never an empty street', () => {
  assert.throws(() => parseStreet('{')); assert.throws(() => parseStreet('{"places":{}}')); assert.deepEqual(parseStreet(undefined), emptyStreet());
  const h = hold(emptyStreet(), { slot: SLOTS[0], owner: { kind: 'business', id: 'a' }, uid: 'u', now: NOW });
  assert.ok(h.ok && Object.keys(current(h.value, NOW + HOLD_MS).places).length === 0);
});

test('the game: every failure is an empty street', async () => {
  const reply = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;
  const good = { slot: SLOTS[0], kind: 'business', pageId: 'cafe', name: 'Ann Cafe', logoUrl: 'javascript:x', sign: 'gilt', awning: 'none', productIds: ['mug', 4] };
  const token = async () => 't';
  const got = await realPlaces({ token, fetch: reply({ places: [good, { slot: 'x' }, null] }) });
  assert.equal(got.size, 1); assert.equal(got.get(SLOTS[0])!.logoUrl, ''); assert.deepEqual(got.get(SLOTS[0])!.productIds, ['mug']);
  let asked = false;
  assert.equal((await realPlaces({ token: async () => null, fetch: (async () => { asked = true; }) as any })).size, 0); assert.equal(asked, false, 'signed out: never asks');
  assert.equal((await realPlaces({ token, fetch: reply({ places: [good] }, false) })).size, 0);
  assert.equal((await realPlaces({ token, fetch: reply('nonsense') })).size, 0);
  assert.equal((await realPlaces({ token, fetch: (async () => { throw new Error('offline'); }) as any })).size, 0);
  assert.equal((await realPlaces({ token, fetch: (() => new Promise(() => {})) as any, timeoutMs: 30 })).size, 0);
  assert.equal((await realPlaces({ token: () => new Promise(() => {}), timeoutMs: 30 })).size, 0);
});

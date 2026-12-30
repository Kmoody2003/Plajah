// Run: npx tsx --test tests/accountDeletionRoutes.test.ts      Fake stores and a fake network only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';
import { createAccountDeletionRouter, deletionOn, runDeletionTimer, signedInAt } from '../routes/accountDeletion';
import { createDeletionJob, WAIT_MS } from '../services/accountDeletion/job';
import { firestoreStore, stripePlans } from '../services/accountDeletion/live';
import { RECORDS } from '../services/accountDeletion/records';
import { fakeWorld } from './accountDeletionFake';

const ANA = 'anaUid000000000000000000001', BEN = 'benUid000000000000000000002';
const token = (uid: string, ago = 0, clock = 0) => `${uid}.${Buffer.from(JSON.stringify({ auth_time: Math.floor((clock - ago) / 1000) })).toString('base64url')}.x`;

async function app(env: Record<string, string>, open: string[] = [], prod: Record<string, any> = {}) {
  const w = fakeWorld({ prod: { [`users/${ANA}`]: { displayName: 'Ana' }, 'posts/p': { authorId: ANA }, ...prod } }), job = createDeletionJob(w.deps);
  w.world.signIns.add(ANA);
  const auth: express.RequestHandler = (req: any, res, next) => { const t = String(req.headers.authorization || '').slice(7); if (!t) { res.status(401).json({}); return; } req.uid = t.split('.')[0]; req.email = 'ana@example.com'; req.emailVerified = true; next(); };
  const due = async () => [...w.world.requests.values()].map(r => ({ uid: r.data.uid, status: r.data.status }));
  const d = { auth, registered: ((_q, _s, n) => n()) as express.RequestHandler, staff: ((q: any, s, n) => { if (q.uid === BEN) n(); else s.status(403).json({}); }) as express.RequestHandler, job, requests: w.deps.requests, due, needStaff: async () => [], now: () => w.world.clock, env, open };
  const a = express(); a.use(express.json(), createAccountDeletionRouter(d));
  const s = a.listen(0); await new Promise(r => s.once('listening', r));
  const call = async (method: string, path: string, body?: unknown, uid = ANA, ago = 0) => { const r = await fetch(`http://127.0.0.1:${(s.address() as any).port}${path}`, { method, headers: { Authorization: `Bearer ${token(uid, ago, w.world.clock)}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() as any }; };
  return { ...w, d, job, call, close: () => s.close() };
}

test('it is off unless switched on, and stays off while any record is unsettled', () => {
  assert.equal(deletionOn(ANA, {}, []), false);
  assert.equal(deletionOn(ANA, { ACCOUNT_DELETION_LIVE: '1' }, []), true);
  assert.equal(deletionOn(ANA, { ACCOUNT_DELETION_LIVE: '1' }, ['newThing']), false);
  assert.equal(deletionOn(ANA, { ACCOUNT_DELETION_TEST_UIDS: `x, ${ANA}` }, ['newThing']), true);
  assert.equal(deletionOn('', { ACCOUNT_DELETION_TEST_UIDS: ',' }, []), false);
  assert.equal(signedInAt('Bearer nonsense'), 0);
});

test('switched off, nobody can ask and nothing changes', async () => {
  const x = await app({}); try {
    assert.deepEqual((await x.call('GET', '/')).body, { enabled: false, request: null });
    assert.deepEqual((await x.call('GET', '/on')).body, { enabled: false, request: null });
    assert.equal((await x.call('POST', '/', { confirm: 'DELETE' })).body.code, 'OFF');
    assert.ok(x.world.requests.size === 0 && x.world.dbs.prod.has('posts/p'));
  } finally { x.close(); }
});

test('asking needs the word, a fresh sign-in and nothing to hand over; then it can be cancelled', async () => {
  const x = await app({ ACCOUNT_DELETION_LIVE: '1' }); try {
    assert.equal((await x.call('POST', '/', {})).status, 400);
    assert.equal((await x.call('POST', '/', { confirm: 'DELETE' }, ANA, 11 * 60_000)).body.code, 'SIGN_IN_AGAIN');
    const r = await x.call('POST', '/', { confirm: 'DELETE' });
    assert.deepEqual(r.body.request, { status: 'WAITING', askedAt: x.world.clock, runAt: x.world.clock + WAIT_MS });
    assert.equal((await x.call('GET', '/', undefined, BEN)).body.request, null, 'nobody else sees it');
    assert.equal((await x.call('POST', '/cancel')).status, 200);
    for (let i = 0; i < 20 && x.world.requests.size; i++) await runDeletionTimer(x.d);
    assert.ok(x.world.requests.size === 0 && x.world.dbs.prod.has('posts/p'));
  } finally { x.close(); }
  const y = await app({ ACCOUNT_DELETION_LIVE: '1' }, [], { 'organizations/o': { creatorId: ANA, name: 'Grace' } }); try {
    const r = await y.call('POST', '/', { confirm: 'DELETE' });
    assert.deepEqual([r.status, r.body.code, r.body.blockers[0].names], [409, 'BLOCKED', ['Grace']]);
  } finally { y.close(); }
});

test('switching it off stops deletion but never stops someone keeping their account', async () => {
  const x = await app({ ACCOUNT_DELETION_LIVE: '1' }); try {
    await x.call('POST', '/', { confirm: 'DELETE' }); await runDeletionTimer(x.d);
    x.world.clock += WAIT_MS;
    assert.deepEqual(await runDeletionTimer({ ...x.d, env: {} }), { OFF: 1 });
    assert.ok(x.world.dbs.prod.has(`users/${ANA}`));
    x.d.env = {};
    assert.equal(await x.job.cancel(ANA), true);
    for (let i = 0; i < 20 && x.world.requests.size; i++) await runDeletionTimer({ ...x.d, env: {} });
    assert.ok(x.world.dbs.prod.has('posts/p'));
  } finally { x.close(); }
});

test('only staff can count or restart, and a restart picks up where it stopped', async () => {
  const x = await app({ ACCOUNT_DELETION_LIVE: '1' }); try {
    assert.equal((await x.call('POST', '/staff/count', { uid: ANA })).status, 403);
    const c = await x.call('POST', '/staff/count', { uid: ANA }, BEN);
    assert.equal(c.body.would['delete posts'], 1);
    assert.ok(x.world.dbs.prod.has('posts/p'));
    assert.equal((await x.call('POST', '/staff/retry', { uid: ANA }, BEN)).status, 404);
    await x.call('POST', '/', { confirm: 'DELETE' }); await runDeletionTimer(x.d);
    x.world.clock += WAIT_MS; x.world.dbs.prod.set('mystery/1', { uid: ANA }); await runDeletionTimer(x.d);
    assert.equal(x.world.requests.get(ANA)!.data.status, 'NEEDS_STAFF');
    x.world.dbs.prod.delete('mystery/1');
    assert.equal((await x.call('POST', '/staff/retry', { uid: ANA }, BEN)).status, 200);
    for (let i = 0; i < 40 && x.world.requests.size; i++) { x.world.clock += 600_000; await runDeletionTimer(x.d); }
    assert.ok(x.world.receipts.size === 1 && !x.world.dbs.prod.has('accountHeld_posts/p'));
  } finally { x.close(); }
});

// ── The real database adapter, against a fake network ──
function net(answer: (method: string, url: string, body: any) => { status?: number; json?: any }) {
  const calls: Array<{ method: string; url: string; body: any }> = [];
  const f = (async (url: any, o: any) => { const body = o.body ? JSON.parse(o.body) : undefined; calls.push({ method: o.method, url: String(url), body }); const a = answer(o.method, String(url), body); return new Response(JSON.stringify(a.json ?? {}), { status: a.status ?? 200 }); }) as typeof fetch;
  return { calls, s: firestoreStore('p', ['prod', 'ops'], async () => 't', f).store };
}
const D = 'projects/p/databases/prod/documents';

test('a failed read throws, and only a real "not there" is empty', async () => {
  for (const status of [400, 403]) { const { s } = net(() => ({ status })); await assert.rejects(s.find('prod', 'posts', { field: 'uid', op: 'is', value: 'a' }, null, 5), /HTTP/); await assert.rejects(s.get('prod', 'posts/a')); await assert.rejects(s.roots('prod')); await assert.rejects(s.remove('prod', 'posts/a')); }
  const { s } = net(() => ({ status: 404 }));
  assert.equal(await s.get('prod', 'posts/a'), null);
  await s.remove('prod', 'posts/a');
  await assert.rejects(s.find('prod', 'posts', { field: 'uid', op: 'is', value: 'a' }, null, 5));
});

test('searches page by id and read every value type', async () => {
  const { s, calls } = net(() => ({ json: [{ readTime: 'x' }, { document: { name: `${D}/posts/a/comments/c`, fields: { n: { integerValue: '3' }, l: { arrayValue: { values: [{ stringValue: 'x' }] } }, m: { mapValue: { fields: { z: { nullValue: null } } } }, e: { arrayValue: {} } } } }] }));
  const [r] = await s.findGroup('prod', 'comments', 'uid', 'ana', 'posts/a/comments/b', 5);
  assert.deepEqual(r, { path: 'posts/a/comments/c', id: 'c', data: { n: 3, l: ['x'], m: { z: null }, e: [] } });
  const q = calls[0].body.structuredQuery;
  assert.deepEqual([q.from, q.startAt], [[{ collectionId: 'comments', allDescendants: true }], { values: [{ referenceValue: `${D}/posts/a/comments/b` }], before: false }]);
});

test('a move is one step, keeps every value as stored and never overwrites', async () => {
  const fields = { at: { timestampValue: '2026-01-01T00:00:00.000001Z' } };
  const { s, calls } = net(m => ({ json: m === 'GET' ? { fields, updateTime: 'v1' } : {} }));
  await s.move('prod', 'posts/a', 'accountHeld_posts/a');
  assert.deepEqual(calls[1].body.writes, [{ update: { name: `${D}/accountHeld_posts/a`, fields }, currentDocument: { exists: false } }, { delete: `${D}/posts/a`, currentDocument: { updateTime: 'v1' } }]);
});

test('a shared record is rewritten only over the version that was read, and read again if someone else wrote', async () => {
  let reads = 0, writes = 0;
  const { s, calls } = net((m, url) => m === 'GET' ? { json: { fields: { lines: { arrayValue: { values: [{ stringValue: `r${++reads}` }] } }, at: { timestampValue: 'T' }, old: { stringValue: 'x' } }, updateTime: `v${reads}` } }
    : ++writes === 1 ? { status: 400, json: { error: { status: 'FAILED_PRECONDITION' } } } : { json: {} });
  await s.rewrite('prod', 'gamerChat/a', x => ({ lines: [...x.lines, 'new'], at: x.at }));
  const [w] = calls[calls.length - 1].body.writes;
  assert.ok(reads === 2 && writes === 2);
  assert.deepEqual(w.currentDocument, { updateTime: 'v2' });
  assert.deepEqual(Object.keys(w.update.fields), ['lines'], 'untouched fields are not sent');
  assert.deepEqual(w.updateMask.fieldPaths, ['`lines`', '`old`']);
});

test('long lists go on from where the last page ended, folders without a record included', async () => {
  const { s, calls } = net((_m, url) => ({ json: url.includes('pageToken=T1') ? { documents: [{ name: `${D}/users/a/x/3` }] } : { documents: [{ name: `${D}/users/a/x/1` }, { name: `${D}/users/a/x/2` }], nextPageToken: 'T1' } }));
  assert.deepEqual((await s.list('prod', 'users/a/x', 2)).map(x => x.id), ['1', '2']);
  assert.deepEqual((await s.list('prod', 'users/a/x', 2, '2')).map(x => x.id), ['3']);
  assert.deepEqual(await s.list('prod', 'users/a/x', 2, '3'), []);
  assert.ok(calls.length === 2 && calls.every(c => c.url.includes('showMissing=true')));
});

test('changing a row that has gone does not bring it back', async () => {
  const { s, calls } = net(() => ({ status: 400, json: { error: { status: 'FAILED_PRECONDITION' } } }));
  await s.patch('prod', 'posts/a', { x: 1 }, [['members', 'odd.id']]);
  assert.deepEqual(calls[0].body.writes[0].updateMask.fieldPaths, ['`x`', '`members`.`odd.id`']);
  assert.deepEqual(calls[0].body.writes[0].currentDocument, { exists: true });
});

test('plans: charging pauses and comes back, a fan’s own cancel is left alone, a shared plan goes on', async () => {
  const w = fakeWorld({ prod: {
    'plajahPlusSubscriptions/a': { subscriberId: ANA, creatorIds: ['z'], stripeSubscriptionId: 'sub_mine' },
    'plajahPlusSubscriptions/b': { subscriberId: BEN, creatorIds: [ANA], stripeSubscriptionId: 'sub_fan' },
    'plajahPlusSubscriptions/c': { subscriberId: BEN, creatorIds: [ANA, 'z'], stripeSubscriptionId: 'sub_shared' },
    'donations/d': { fromId: ANA, stripeSubscriptionId: 'sub_gift' }, [`driveAccounts/${ANA}`]: { subs: { sub_drive: { status: 'active' } } },
  } });
  const subs: Record<string, any> = Object.fromEntries(['mine', 'fan', 'shared', 'gift', 'drive'].map(k => [`sub_${k}`, { status: 'active', metadata: {}, cancel_at_period_end: false, pause_collection: null }]));
  const p = stripePlans(w.deps.store, () => ({ subscriptions: {
    retrieve: async (id: string) => structuredClone(subs[id]),
    update: async (id: string, x: any) => { const { metadata, ...rest } = x; Object.assign(subs[id], rest); if (rest.pause_collection === '') subs[id].pause_collection = null; Object.assign(subs[id].metadata, metadata); },
    cancel: async (id: string) => { subs[id].status = 'canceled'; },
  } }));
  const ids = await p.pause(ANA);
  assert.deepEqual(ids.sort(), ['sub_drive', 'sub_fan', 'sub_gift', 'sub_mine']);
  assert.deepEqual((await p.pause(ANA)).sort(), ids, 'running twice remembers the first run');
  subs.sub_fan.cancel_at_period_end = true;
  await p.resume(ANA, ids);
  assert.deepEqual([subs.sub_mine.pause_collection, subs.sub_fan.pause_collection, subs.sub_fan.cancel_at_period_end, subs.sub_shared.pause_collection], [null, null, true, null]);
  assert.equal(await p.end(ANA), 3);
  assert.deepEqual([await p.active(ANA), subs.sub_fan.status, subs.sub_shared.cancel_at_period_end], [0, 'active', false]);
});

test('no rule lets a phone or browser read the hidden copies, requests or receipts', () => {
  for (const f of ['firestore.rules', 'firestore.ops.rules']) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/accountHeld_|accountDeletion/.test(t), f);
    assert.ok(!/^ {4}match \/\{/m.test(t), `${f} has a rule that covers every collection`);
  }
  assert.ok(RECORDS.filter(r => r.hide).every(r => r.action === 'DELETE'));
});

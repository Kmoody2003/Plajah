import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';

import { createPointsAwardsRouter, firestoreRestIO, type CommitResult, type DocRead } from '../routes/pointsAwards';
import { AWARDS, AWARD_FRESH_MS, checkPostContent, decideAward, parseAwardRequest } from '../services/pointsAwardsCore';

// ── In-memory Firestore stand-in with real commit semantics ─────────────────
// Every precondition in a commit is checked first; then every write applies, or none does.
function decodeVal(v: any): any {
  if ('integerValue' in v) return Number(v.integerValue);
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('doubleValue' in v) return v.doubleValue;
  if ('nullValue' in v) return null;
  return v;
}
function makeStore(seed: Record<string, Record<string, any>>) {
  const docs = new Map<string, { data: Record<string, any>; updateTime: string }>();
  let clock = 0;
  const stamp = () => `t${++clock}`;
  for (const [p, d] of Object.entries(seed)) docs.set(p, { data: { ...d }, updateTime: stamp() });
  const commits: any[][] = [];
  let failNext: CommitResult | null = null;
  const pathOf = (name: string) => name.split('/documents/')[1];
  // Random I/O latency so concurrent requests genuinely interleave (read → decide → commit races).
  const jitter = () => new Promise(r => setTimeout(r, Math.random() * 4));

  async function commit(writes: any[]): Promise<CommitResult> {
    await jitter();
    commits.push(writes);
    if (failNext) { const r = failNext; failNext = null; return r; }
    for (const w of writes) {
      const cur = docs.get(pathOf(w.update.name));
      const pre = w.currentDocument;
      if (pre?.exists === false && cur) return 'conflict';
      if (pre?.exists === true && !cur) return 'conflict';
      if (pre?.updateTime && cur?.updateTime !== pre.updateTime) return 'conflict';
    }
    for (const w of writes) {
      const p = pathOf(w.update.name);
      const fields: Record<string, any> = {};
      for (const [k, v] of Object.entries(w.update.fields || {})) fields[k] = decodeVal(v);
      const base = w.updateMask ? { ...(docs.get(p)?.data ?? {}) } : {};
      if (w.updateMask) for (const k of w.updateMask.fieldPaths) base[k] = fields[k];
      else Object.assign(base, fields);
      for (const t of w.updateTransforms || []) base[t.fieldPath] = (Number(base[t.fieldPath]) || 0) + Number(t.increment.integerValue);
      docs.set(p, { data: base, updateTime: stamp() });
    }
    return 'ok';
  }
  async function get(path: string): Promise<DocRead | null> {
    await jitter();
    const d = docs.get(path);
    return d ? { data: { ...d.data }, updateTime: d.updateTime } : null;
  }
  return { docs, commits, commit, get, failNextCommit: (r: CommitResult) => { failNext = r; }, data: (p: string) => docs.get(p)?.data };
}

const NOW = Date.now();
function seed() {
  return {
    'users/alice': { displayName: 'Alice', totalPoints: 7 },
    'users/bob': { displayName: 'Bob', totalPoints: 0 },
    'users/carol': { displayName: 'Carol' },
    'users/legacy': { welcomeAchievementShown: true, totalPoints: 100 },
    'debates/d1': { challengerId: 'alice', defenderId: 'bob', status: 'ACTIVE', createdAt: NOW - 1000, acceptedAt: NOW - 500 },
    'debates/old': { challengerId: 'alice', defenderId: 'bob', status: 'ACTIVE', createdAt: NOW - AWARD_FRESH_MS - 1, acceptedAt: NOW - AWARD_FRESH_MS - 1 },
    'debates/pending': { challengerId: 'alice', defenderId: 'bob', status: 'PENDING', createdAt: NOW - 1000 },
    'debates/d1/posts/p1': { authorId: 'alice', text: 'A fair point, well made.', timestamp: NOW - 100, isDisqualified: false },
    'debates/d1/posts/rude': { authorId: 'alice', text: 'you idiot', timestamp: NOW - 100, isDisqualified: false },
    'debates/d1/posts/dq': { authorId: 'alice', text: 'fine', timestamp: NOW - 100, isDisqualified: true },
    'debates/d1/posts/fan': { authorId: 'carol', text: 'go alice, you idiot', timestamp: NOW - 100 },
  };
}

async function withRouter(run: (base: string, store: ReturnType<typeof makeStore>) => Promise<void>, extraSeed: Record<string, any> = {}) {
  const store = makeStore({ ...seed(), ...extraSeed });
  const app = express();
  app.use(createPointsAwardsRouter({
    // Test auth: "Bearer <uid>"; "anon-*" stands for an anonymous account.
    authMiddleware: (req: any, res: any, next: any) => {
      const h = String(req.headers.authorization || '');
      if (!h.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
      req.uid = h.slice(7); req.isAnonymous = req.uid.startsWith('anon-'); next();
    },
    requireRegisteredUser: (req: any, res: any, next: any) => (req.isAnonymous ? res.status(403).json({ error: 'registered only' }) : next()),
    limiter: (_req: any, _res: any, next: any) => next(),
    get: store.get,
    commit: store.commit,
  }));
  const server = app.listen(0);
  try { await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, store); } finally { server.close(); }
}
const award = (base: string, uid: string | null, kind: string, body: unknown = {}) => fetch(`${base}/api/points/award/${kind}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(uid ? { Authorization: `Bearer ${uid}` } : {}) },
  body: JSON.stringify(body),
});
const pts = (store: ReturnType<typeof makeStore>, uid: string) => store.data(`users/${uid}`)?.totalPoints ?? 0;

// ── Pure ────────────────────────────────────────────────────────────────────

test('pure: request parsing rejects missing or malformed ids', () => {
  assert.equal(parseAwardRequest('welcome', undefined).ok, true);
  assert.equal(parseAwardRequest('debateChallenge', {}).ok, false);
  assert.equal(parseAwardRequest('debateChallenge', { debateId: 'a/b' }).ok, false);
  assert.equal(parseAwardRequest('debatePost', { debateId: 'd1' }).ok, false);
  assert.deepEqual(parseAwardRequest('debatePost', { debateId: 'd1', postId: 'p1', extra: 1 }), { ok: true, req: { debateId: 'd1', postId: 'p1' } });
});

test('pure: civility check still flags the clearest violations', () => {
  assert.equal(checkPostContent('A fair point.').ok, true);
  assert.equal(checkPostContent('shut up').ok, false);
});

test('pure: decisions check the triggering fact', () => {
  const d = { challengerId: 'a', defenderId: 'b', status: 'ACTIVE', createdAt: NOW, acceptedAt: NOW };
  assert.equal(decideAward('debateChallenge', 'a', { debateId: 'x' }, { debate: d }, NOW).ok, true);
  assert.equal(decideAward('debateChallenge', 'b', { debateId: 'x' }, { debate: d }, NOW).ok, false);
  assert.equal(decideAward('debateChallenge', 'a', { debateId: 'x' }, { debate: { ...d, createdAt: NOW + 3_600_000 } }, NOW).ok, false, 'future timestamps are refused');
  assert.equal(decideAward('debateAccepted', 'b', { debateId: 'x' }, { debate: d }, NOW).ok, true);
  assert.equal(decideAward('debateAccepted', 'a', { debateId: 'x' }, { debate: d }, NOW).ok, false);
});

// ── Router ──────────────────────────────────────────────────────────────────

test('router: needs a signed-in, registered account and a known award', async () => {
  await withRouter(async (base, store) => {
    assert.equal((await award(base, null, 'welcome')).status, 401);
    assert.equal((await award(base, 'anon-1', 'welcome')).status, 403);
    assert.equal((await award(base, 'alice', 'jackpot')).status, 404);
    assert.equal((await award(base, 'alice', 'debatePost', { debateId: 'd1' })).status, 400);
    assert.equal(store.commits.length, 0);
  });
});

test('router: welcome pays 100 exactly once, in one commit with the claim and the profile flag', async () => {
  await withRouter(async (base, store) => {
    const [a, b] = await Promise.all([award(base, 'alice', 'welcome'), award(base, 'alice', 'welcome')]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(pts(store, 'alice'), 7 + AWARDS.welcome.points);
    assert.equal(store.data('users/alice')?.welcomeAchievementShown, true);
    assert.equal(store.data('users/alice')?.displayName, 'Alice', 'the rest of the profile is untouched');
    assert.ok(store.data('pointsClaims/welcome_alice'));

    const paid = store.commits.find(c => c.length === 2)!;
    assert.equal(paid[0].update.name.endsWith('/documents/pointsClaims/welcome_alice'), true);
    assert.deepEqual(paid[0].currentDocument, { exists: false });
    assert.equal(paid[1].update.name.endsWith('/documents/users/alice'), true);
    assert.deepEqual(paid[1].updateMask.fieldPaths, ['welcomeAchievementShown']);
    assert.deepEqual(paid[1].updateTransforms, [{ fieldPath: 'totalPoints', increment: { integerValue: '100' } }]);

    const again: any = await (await award(base, 'alice', 'welcome')).json();
    assert.equal(again.alreadyAwarded, true);
    assert.equal(pts(store, 'alice'), 107);

    // A profile that never had totalPoints starts from 0.
    await award(base, 'carol', 'welcome');
    assert.equal(pts(store, 'carol'), 100);
  });
});

test('router: welcome is not paid again to accounts paid before this endpoint, or without a profile', async () => {
  await withRouter(async (base, store) => {
    const r: any = await (await award(base, 'legacy', 'welcome')).json();
    assert.equal(r.awarded, false);
    assert.equal(r.alreadyAwarded, true);
    assert.equal(pts(store, 'legacy'), 100);
    assert.equal((await award(base, 'ghost', 'welcome')).status, 404);
    assert.equal(store.commits.length, 0);
  });
});

test('router: debateChallenge pays only the challenger, only for a fresh debate, once per debate', async () => {
  await withRouter(async (base, store) => {
    assert.equal((await award(base, 'bob', 'debateChallenge', { debateId: 'd1' })).status, 403);
    assert.equal((await award(base, 'alice', 'debateChallenge', { debateId: 'old' })).status, 409);
    assert.equal((await award(base, 'alice', 'debateChallenge', { debateId: 'nope' })).status, 404);
    assert.equal(store.commits.length, 0);

    assert.equal((await award(base, 'alice', 'debateChallenge', { debateId: 'd1' })).status, 200);
    assert.equal((await (await award(base, 'alice', 'debateChallenge', { debateId: 'd1' })).json() as any).alreadyAwarded, true);
    assert.equal(pts(store, 'alice'), 7 + 10);
    const day = new Date().toISOString().slice(0, 10);
    assert.equal(store.data(`pointsDaily/alice_debateChallenge_${day}`)?.n, 1);
  });
});

test('router: the daily cap holds, even when claims race', async () => {
  const extra: Record<string, any> = {};
  for (let i = 0; i < 6; i++) extra[`debates/c${i}`] = { challengerId: 'alice', defenderId: 'bob', status: 'PENDING', createdAt: NOW - 10 };
  await withRouter(async (base, store) => {
    const rs = await Promise.all([0, 1, 2, 3, 4, 5].map(i => award(base, 'alice', 'debateChallenge', { debateId: `c${i}` })));
    const paid = rs.filter(r => r.status === 200).length;
    assert.equal(paid, AWARDS.debateChallenge.dailyCap);
    assert.ok(rs.every(r => r.status === 200 || r.status === 429 || r.status === 409));
    assert.equal(pts(store, 'alice'), 7 + 10 * AWARDS.debateChallenge.dailyCap!);
  }, extra);
});

test('router: debateAccepted pays only the defender of an accepted debate', async () => {
  await withRouter(async (base, store) => {
    assert.equal((await award(base, 'alice', 'debateAccepted', { debateId: 'd1' })).status, 403);
    assert.equal((await award(base, 'bob', 'debateAccepted', { debateId: 'pending' })).status, 409);
    assert.equal((await award(base, 'bob', 'debateAccepted', { debateId: 'old' })).status, 409);
    assert.equal((await award(base, 'bob', 'debateAccepted', { debateId: 'd1' })).status, 200);
    await award(base, 'bob', 'debateAccepted', { debateId: 'd1' });
    assert.equal(pts(store, 'bob'), 20);
  });
});

test('router: debatePost pays the author of a clean post once; disqualified or uncivil participant posts earn nothing', async () => {
  await withRouter(async (base, store) => {
    assert.equal((await award(base, 'bob', 'debatePost', { debateId: 'd1', postId: 'p1' })).status, 403);
    assert.equal((await award(base, 'alice', 'debatePost', { debateId: 'd1', postId: 'dq' })).status, 409);
    assert.equal((await award(base, 'alice', 'debatePost', { debateId: 'd1', postId: 'rude' })).status, 409, 'the server re-runs the civility check');
    assert.equal((await award(base, 'alice', 'debatePost', { debateId: 'd1', postId: 'missing' })).status, 404);
    assert.equal((await award(base, 'alice', 'debatePost', { debateId: 'd1', postId: 'p1' })).status, 200);
    await award(base, 'alice', 'debatePost', { debateId: 'd1', postId: 'p1' });
    assert.equal(pts(store, 'alice'), 7 + 5);
    // Supporters are exempt from the participant civility rule (same as the client).
    assert.equal((await award(base, 'carol', 'debatePost', { debateId: 'd1', postId: 'fan' })).status, 200);
    assert.equal(pts(store, 'carol'), 5);
  });
});

test('router: a failed commit pays nothing and leaves no claim behind', async () => {
  await withRouter(async (base, store) => {
    store.failNextCommit('error');
    assert.equal((await award(base, 'alice', 'welcome')).status, 500);
    assert.equal(pts(store, 'alice'), 7);
    assert.equal(store.data('pointsClaims/welcome_alice'), undefined);
    // and a later retry succeeds
    assert.equal((await award(base, 'alice', 'welcome')).status, 200);
    assert.equal(pts(store, 'alice'), 107);
  });
});

test('rest io: commit maps precondition failures to conflict, other failures to error; get decodes fields', async () => {
  const realFetch = globalThis.fetch;
  const sent: Array<{ url: string; init: any }> = [];
  let next: Response = new Response('{}');
  globalThis.fetch = (async (url: any, init?: any) => { sent.push({ url: String(url), init }); return next; }) as any;
  try {
    const io = firestoreRestIO(async () => ({ Authorization: 'Bearer svc' }));
    next = new Response('{}', { status: 200 });
    assert.equal(await io.commit([{ x: 1 }]), 'ok');
    assert.ok(sent[0].url.endsWith('/documents:commit'));
    assert.deepEqual(JSON.parse(sent[0].init.body), { writes: [{ x: 1 }] });
    assert.equal(sent[0].init.headers.Authorization, 'Bearer svc');
    next = new Response('{"error":{"status":"FAILED_PRECONDITION"}}', { status: 400 });
    assert.equal(await io.commit([]), 'conflict');
    next = new Response('{"error":{"status":"ALREADY_EXISTS"}}', { status: 409 });
    assert.equal(await io.commit([]), 'conflict');
    next = new Response('{"error":{"status":"NOT_FOUND"}}', { status: 404 });
    assert.equal(await io.commit([]), 'error');
    next = new Response('boom', { status: 500 });
    assert.equal(await io.commit([]), 'error');

    next = new Response(JSON.stringify({ updateTime: 'T1', fields: { n: { integerValue: '3' }, ok: { booleanValue: true }, s: { stringValue: 'x' } } }), { status: 200 });
    assert.deepEqual(await io.get('debates/d1/posts/p1'), { data: { n: 3, ok: true, s: 'x' }, updateTime: 'T1' });
    assert.ok(sent.at(-1)!.url.endsWith('/documents/debates/d1/posts/p1'));
    next = new Response('{}', { status: 404 });
    assert.equal(await io.get('users/nobody'), null);
  } finally { globalThis.fetch = realFetch; }
});

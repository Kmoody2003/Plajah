import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';

import { createFirstWeekRouter } from '../routes/firstWeek';
import { allQuestsComplete, isClientReportedQuest } from '../services/firstWeekQuests';

// ── In-memory Firestore stand-in ────────────────────────────────────────────
function makeHarness(opts: { follows?: number; clubActive?: boolean; posts?: number } = {}) {
  const docs = new Map<string, Record<string, any>>();
  docs.set('users/u1', { totalPoints: 10 });
  let points = 10;
  const deps = {
    authMiddleware: (req: any, _res: any, next: any) => { req.uid = 'u1'; next(); },
    requireRegisteredUser: (_req: any, _res: any, next: any) => next(),
    limiter: (_req: any, _res: any, next: any) => next(),
    firestoreAuthHeaders: async () => ({}),
    read: async (c: string, id: string) => docs.get(`${c}/${id}`) ?? null,
    patch: async (c: string, id: string, f: Record<string, any>) => { docs.set(`${c}/${id}`, { ...(docs.get(`${c}/${id}`) ?? {}), ...f }); return true; },
    query: async (c: string) => {
      if (c === 'follows') return Array.from({ length: opts.follows ?? 0 }, (_, i) => ({ id: `f${i}`, data: {} }));
      if (c === 'clubMemberships') return opts.clubActive ? [{ id: 'm', data: { status: 'ACTIVE' } }] : [];
      if (c === 'posts') return Array.from({ length: opts.posts ?? 0 }, (_, i) => ({ id: `p${i}`, data: {} }));
      return [];
    },
  };
  // The claim's atomic commit goes straight to Firestore REST: emulate exists:false + increment.
  const realFetch = globalThis.fetch;
  let commits = 0;
  const fakeFetch = async (url: any, init?: any) => {
    if (String(url).includes('documents:commit')) {
      commits++;
      const body = JSON.parse(init.body);
      const claimPath = body.writes[0].update.name.split('/documents/')[1];
      if (docs.has(claimPath)) return new Response('{}', { status: 409 });
      docs.set(claimPath, { claimed: true });
      points += Number(body.writes[1].transform.fieldTransforms[0].increment.integerValue);
      return new Response('{}', { status: 200 });
    }
    return realFetch(url, init);
  };
  const app = express();
  app.use(createFirstWeekRouter(deps as any));
  return { app, docs, fakeFetch, realFetch, getPoints: () => points, getCommits: () => commits };
}

async function withServer(h: ReturnType<typeof makeHarness>, fn: (base: string) => Promise<void>) {
  const server = h.app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  globalThis.fetch = h.fakeFetch as any;
  try { await fn(base); } finally { globalThis.fetch = h.realFetch; server.close(); }
}
const post = (h: any, url: string, body?: any) =>
  h.realFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });

test('pure: only listen/watch/explore are client-reported; completion needs all six', () => {
  assert.equal(isClientReportedQuest('listen'), true);
  assert.equal(isClientReportedQuest('post'), false);
  assert.equal(isClientReportedQuest('follow'), false);
  const marks = { listen: 1, watch: 1, explore: 1 };
  assert.equal(allQuestsComplete(marks, { follow: true, club: true, post: true }), true);
  assert.equal(allQuestsComplete(marks, { follow: true, club: true, post: false }), false);
  assert.equal(allQuestsComplete({ listen: 1, watch: 1 }, { follow: true, club: true, post: true }), false);
});

test('mark refuses server-verified quests and stores browser ones on the account', async () => {
  const h = makeHarness();
  await withServer(h, async base => {
    assert.equal((await post(h, `${base}/api/first-week/mark`, { quest: 'post' })).status, 400);
    assert.equal((await post(h, `${base}/api/first-week/mark`, { quest: 'follow' })).status, 400);
    assert.equal((await post(h, `${base}/api/first-week/mark`, { quest: 'listen' })).status, 200);
    assert.ok(h.docs.get('firstWeekProgress/u1')?.marks?.listen > 0);
    const state = await (await h.realFetch(`${base}/api/first-week`)).json();
    assert.ok(state.marks.listen > 0);
    assert.equal(state.rewarded, false);
  });
});

test('claim is refused until the server can verify every quest', async () => {
  const h = makeHarness({ follows: 4, clubActive: true, posts: 1 });
  await withServer(h, async base => {
    for (const quest of ['listen', 'watch', 'explore']) await post(h, `${base}/api/first-week/mark`, { quest });
    const r = await post(h, `${base}/api/first-week/claim`);
    assert.equal(r.status, 409);
    assert.equal(h.getPoints(), 10);
    assert.equal(h.getCommits(), 0);
  });
});

test('claim pays exactly once, even when two claims race', async () => {
  const h = makeHarness({ follows: 5, clubActive: true, posts: 1 });
  await withServer(h, async base => {
    for (const quest of ['listen', 'watch', 'explore']) await post(h, `${base}/api/first-week/mark`, { quest });
    const [a, b] = await Promise.all([post(h, `${base}/api/first-week/claim`), post(h, `${base}/api/first-week/claim`)]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(h.getPoints(), 260);
    const again = await (await post(h, `${base}/api/first-week/claim`)).json();
    assert.equal(again.alreadyClaimed, true);
    assert.equal(h.getPoints(), 260);
  });
});

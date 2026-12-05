import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';
import { createTrainersRouter, type TrainersRouterDeps } from '../routes/trainers';
import {
  MAX_CHECKS, TERMS_VERSION, ageOn, identityFromSession, parseDraft, type StripeSession, type TrainerProfile,
} from '../services/trainers/profile';

const NOW = Date.UTC(2026, 11, 4);

function world(opts: { enabled?: boolean; minors?: string[]; dob?: { year: number; month: number; day: number } | null } = {}) {
  const docs: Record<string, { data: TrainerProfile; version: number }> = {};
  const sessions: Record<string, StripeSession> = {};
  let created = 0;
  const deps: TrainersRouterDeps = {
    enabled: () => opts.enabled !== false,
    store: {
      load: async uid => (docs[uid] ? { data: structuredClone(docs[uid].data), version: String(docs[uid].version) } : null),
      save: async (uid, data, version) => {
        const have = docs[uid] ? String(docs[uid].version) : null;
        if (have !== version) return false;
        docs[uid] = { data: structuredClone(data), version: (docs[uid]?.version ?? 0) + 1 };
        return true;
      },
      listPublished: async () => Object.values(docs).map(d => d.data).filter(d => d.published),
    },
    identity: {
      create: async uid => {
        const id = `vs_${++created}`;
        sessions[id] = { id, status: 'requires_input', url: `https://verify.stripe.test/${id}`, metadata: { uid } };
        return sessions[id];
      },
      retrieve: async id => sessions[id],
    },
    isMinor: async uid => (opts.minors ?? []).includes(uid),
    isAdmin: async req => req.uid === 'boss',
    origin: () => 'http://localhost:3000',
    now: () => NOW,
    authMiddleware: (req: any, res: any, next: any) => {
      const uid = req.headers['x-uid'];
      if (!uid) return void res.status(401).json({ error: 'Unauthorized' });
      req.uid = String(uid); req.isAnonymous = !!req.headers['x-anon']; next();
    },
    requireRegisteredUser: (req: any, res: any, next: any) => (req.isAnonymous ? void res.status(403).json({ error: 'guest' }) : next()),
  };
  const pass = (id: string) => {
    const dob = opts.dob === undefined ? { year: 1990, month: 5, day: 1 } : opts.dob;
    sessions[id] = { ...sessions[id], status: 'verified', url: null, verified_outputs: { first_name: 'Jordan', last_name: 'Reyes', ...(dob ? { dob } : {}) } };
  };
  return { docs, sessions, deps, pass, created: () => created };
}

async function call(deps: TrainersRouterDeps, method: string, path: string, uid?: string, body?: unknown, extra: Record<string, string> = {}) {
  const app = express();
  app.use(express.json());
  app.use('/api/trainers', createTrainersRouter(deps));
  const server = app.listen(0);
  try {
    const { port } = server.address() as any;
    const r = await fetch(`http://127.0.0.1:${port}/api/trainers${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(uid ? { 'x-uid': uid } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json() as any };
  } finally { server.close(); }
}

const draft = {
  displayName: 'Jordan R', headline: 'Strength for beginners', bio: 'I help people who are new to lifting build a steady habit.',
  specialties: ['Strength', 'Made up'], languages: ['English'], online: true, faithTracks: ['orthodox', 'other'],
  certificates: [{ issuer: 'NASM', title: 'CPT', number: '12345' }],
};

test('nothing answers until it is switched on', async () => {
  const w = world({ enabled: false });
  for (const [m, p] of [['GET', '/'], ['GET', '/me'], ['POST', '/me/identity']]) {
    assert.equal((await call(w.deps, m, p, 'a')).status, 404);
  }
  assert.equal(w.created(), 0);
});

test('guests, signed-out people and minors cannot start a paid check', async () => {
  const w = world({ minors: ['kid'] });
  assert.equal((await call(w.deps, 'POST', '/me/identity')).status, 401);
  assert.equal((await call(w.deps, 'POST', '/me/identity', 'a', undefined, { 'x-anon': '1' })).status, 403);
  assert.equal((await call(w.deps, 'POST', '/me/identity', 'kid')).status, 403);
  assert.equal((await call(w.deps, 'PUT', '/me', 'kid', { draft })).status, 403);
  assert.equal(w.created(), 0);
  assert.deepEqual(w.docs, {});
});

test('a browser cannot declare itself verified or published', async () => {
  const w = world();
  const r = await call(w.deps, 'PUT', '/me', 'a', {
    agree: true, publish: true,
    draft: { ...draft, published: true, identity: { status: 'verified', checkedName: 'Anyone' }, uid: 'someone-else' },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.profile.published, false);
  assert.equal(r.body.profile.identity.status, 'none');
  assert.equal(r.body.profile.uid, 'a');
  assert.deepEqual(r.body.profile.specialties, ['Strength']);
  assert.deepEqual(r.body.profile.faithTracks, ['orthodox']);
  assert.ok(r.body.missing.some((m: string) => /identity/i.test(m)));
  assert.deepEqual((await call(w.deps, 'GET', '/')).body.trainers, []);
});

test('check passes, profile publishes, and the public sees no private details', async () => {
  const w = world();
  await call(w.deps, 'PUT', '/me', 'a', { draft, agree: true });
  const start = await call(w.deps, 'POST', '/me/identity', 'a');
  assert.match(start.body.url, /verify\.stripe\.test/);
  w.pass('vs_1');
  const me = await call(w.deps, 'GET', '/me', 'a');
  assert.equal(me.body.profile.identity.status, 'verified');
  assert.equal(me.body.profile.identity.checkedName, 'Jordan R.');
  assert.equal(me.body.profile.identity.sessionId, undefined);
  assert.equal((await call(w.deps, 'PUT', '/me', 'a', { draft, publish: true })).body.profile.published, true);

  const [listed] = (await call(w.deps, 'GET', '/')).body.trainers;
  assert.equal(listed.idChecked, 'Jordan R.');
  assert.deepEqual(listed.certificates, [{ issuer: 'NASM', title: 'CPT' }]);
  assert.doesNotMatch(JSON.stringify(listed), /12345|vs_1|attempts|Reyes/);

  assert.equal((await call(w.deps, 'POST', '/me/identity', 'a')).status, 409);
  assert.equal(w.created(), 1);
});

test('an edit that empties a required field takes the profile out of the directory', async () => {
  const w = world();
  await call(w.deps, 'PUT', '/me', 'a', { draft, agree: true });
  await call(w.deps, 'POST', '/me/identity', 'a');
  w.pass('vs_1');
  await call(w.deps, 'GET', '/me', 'a');
  await call(w.deps, 'PUT', '/me', 'a', { draft, publish: true });
  const r = await call(w.deps, 'PUT', '/me', 'a', { draft: { ...draft, headline: '' } });
  assert.equal(r.body.profile.published, false);
});

test('under 18 never publishes and cannot buy another check, even after deleting', async () => {
  const w = world({ dob: { year: 2010, month: 1, day: 1 } });
  await call(w.deps, 'POST', '/me/identity', 'a');
  w.pass('vs_1');
  assert.equal((await call(w.deps, 'GET', '/me', 'a')).body.profile.identity.status, 'underage');
  await call(w.deps, 'DELETE', '/me', 'a');
  assert.equal((await call(w.deps, 'POST', '/me/identity', 'a')).status, 403);
  assert.equal(w.created(), 1);
});

test('when the birth date cannot be read the check does not count', async () => {
  const w = world({ dob: null });
  await call(w.deps, 'PUT', '/me', 'a', { draft, agree: true });
  await call(w.deps, 'POST', '/me/identity', 'a');
  w.pass('vs_1');
  const me = await call(w.deps, 'GET', '/me', 'a');
  assert.equal(me.body.profile.identity.status, 'age_unconfirmed');
  assert.equal((await call(w.deps, 'PUT', '/me', 'a', { draft, publish: true })).body.profile.published, false);
  assert.equal((await call(w.deps, 'POST', '/me/identity', 'a')).status, 409);
  assert.equal(w.created(), 1);
});

test('an open check is reused, and new paid checks are capped even across deletes', async () => {
  const w = world();
  const first = await call(w.deps, 'POST', '/me/identity', 'a');
  assert.equal((await call(w.deps, 'POST', '/me/identity', 'a')).body.url, first.body.url);
  assert.equal(w.created(), 1);
  for (let i = 0; i < 5; i++) {
    await call(w.deps, 'DELETE', '/me', 'a');
    await call(w.deps, 'POST', '/me/identity', 'a');
  }
  assert.equal(w.created(), MAX_CHECKS);
  assert.equal((await call(w.deps, 'POST', '/me/identity', 'a')).status, 429);
});

test("someone else's passed session does not verify me", async () => {
  const w = world();
  await call(w.deps, 'POST', '/me/identity', 'a');
  w.pass('vs_1');
  w.sessions.vs_1.metadata = { uid: 'other' };
  assert.equal((await call(w.deps, 'GET', '/me', 'a')).body.profile.identity.status, 'started');
});

test('only an admin takes a profile down, and it stays down through edits and delete', async () => {
  const w = world();
  await call(w.deps, 'PUT', '/me', 'a', { draft, agree: true });
  await call(w.deps, 'POST', '/me/identity', 'a');
  w.pass('vs_1');
  await call(w.deps, 'GET', '/me', 'a');
  await call(w.deps, 'PUT', '/me', 'a', { draft, publish: true });
  assert.equal((await call(w.deps, 'POST', '/a/suspend', 'a')).status, 403);
  assert.equal((await call(w.deps, 'POST', '/a/suspend', 'boss')).status, 200);
  assert.deepEqual((await call(w.deps, 'GET', '/')).body.trainers, []);
  assert.equal((await call(w.deps, 'PUT', '/me', 'a', { draft, publish: true })).body.profile.published, false);
  await call(w.deps, 'DELETE', '/me', 'a');
  assert.equal(w.docs.a.data.suspended, true);
});

test('draft cleaning, ages and Stripe states', () => {
  const d = parseDraft({ displayName: '  <b>Sam</b>\u0007  ', certificates: [{ issuer: 'ACE' }, null], online: 'yes' });
  assert.equal(d.displayName, 'bSam/b');
  assert.deepEqual(d.certificates, []);
  assert.equal(d.online, false);
  assert.equal(ageOn({ year: 2008, month: 12, day: 4 }, NOW), 18);
  assert.equal(ageOn({ year: 2008, month: 12, day: 5 }, NOW), 17);
  const prior = { status: 'started' as const };
  assert.equal(identityFromSession({ id: 'v', status: 'requires_input' }, prior, NOW).status, 'started');
  assert.equal(identityFromSession({ id: 'v', status: 'requires_input', last_error: { reason: 'Blurry' } }, prior, NOW).status, 'failed');
  assert.equal(identityFromSession({ id: 'v', status: 'processing' }, prior, NOW).status, 'processing');
  assert.equal(TERMS_VERSION.length, 10);
});

test('no Firestore rule opens the trainer collection to browsers', () => {
  const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.doesNotMatch(rules, /match \/trainerProfiles|match \/\{document=\*\*\}|match \/\{collection\}\/\{/);
});

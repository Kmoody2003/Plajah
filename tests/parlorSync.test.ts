// Parlor style account sync: merge rules (progress only grows, newest choice wins, junk dropped), the
// shared-device rule (another account's progress is never inherited) and the /api/gamer/parlor route.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { memoryGamerStore } from '../services/gamerNet/store';
import { createGamerRouter } from '../routes/gamerNet';
import { adoptAccount, cleanStyle, localFor, mergeStyle, MAX_GROOVE, MAX_XP, type DeviceStyle } from '../services/gamerNet/cosmetics/sync';

const blank = (): DeviceStyle & { ledgerXp: number } => ({ skin: 'parlor', venue: 'grand-parlor', xp: 0, skinWins: {}, chosenAt: 0, owner: '', ledgerXp: 0, groove: {} });

test('merge: XP and per-deck wins take the larger value from each side', () => {
  const m = mergeStyle(
    { xp: 400, skinWins: { 'neon-noir': 9, botanica: 2 }, skin: 'parlor', venue: 'grand-parlor', chosenAt: 1 },
    { xp: 250, skinWins: { 'neon-noir': 3, aurora: 5 }, skin: 'parlor', venue: 'grand-parlor', chosenAt: 1 },
  );
  assert.equal(m.xp, 400);
  assert.deepEqual(m.skinWins, { botanica: 2, 'neon-noir': 9, aurora: 5 });
});

test('merge: the deck and table chosen most recently win, as a pair', () => {
  const phone = { skin: 'neon-noir', venue: 'midnight-express', chosenAt: 2000, xp: 10, skinWins: {} };
  const pc = { skin: 'botanica', venue: 'rooftop-dusk', chosenAt: 1000, xp: 99, skinWins: {} };
  for (const m of [mergeStyle(phone, pc), mergeStyle(pc, phone)]) {
    assert.equal(m.skin, 'neon-noir'); assert.equal(m.venue, 'midnight-express'); assert.equal(m.chosenAt, 2000); assert.equal(m.xp, 99);
  }
});

test('clean: unknown decks/tables, negative or huge numbers and extra fields are dropped', () => {
  const c = cleanStyle({ skin: 'hacked', venue: '<script>', xp: 1e12, skinWins: { aurora: -4, 'neon-noir': 2.7, fake: 50 }, chosenAt: 'x', admin: true });
  assert.deepEqual(c, { skin: 'parlor', venue: 'grand-parlor', xp: MAX_XP, skinWins: { 'neon-noir': 2 }, chosenAt: 0, groove: {} });
  assert.deepEqual(cleanStyle(null), cleanStyle({}));
});

test('Rhythm Checkers bests: higher score per tempo wins; unknown tempos and junk are dropped', () => {
  const m = mergeStyle({ groove: { chill: 1200, groove: 9000 } }, { groove: { groove: 4000, hype: 15000 } });
  assert.deepEqual(m.groove, { chill: 1200, groove: 9000, hype: 15000 });
  const c = cleanStyle({ groove: { groove: 1e12, hype: -5, chill: 'x', turbo: 99 } });
  assert.deepEqual(c.groove, { groove: MAX_GROOVE });
  // Old saves (before Rhythm Checkers) clean to an empty record.
  assert.deepEqual(cleanStyle({ xp: 10 }).groove, {});
});

test('shared device: signed-out progress is claimed; another account’s progress is not inherited', () => {
  const anon = { ...blank(), xp: 300, skinWins: { botanica: 4 } };
  assert.equal(localFor('alice', anon, blank()).xp, 300);
  assert.equal(localFor('alice', anon, blank()).owner, 'alice');
  const alices = { ...blank(), owner: 'alice', xp: 900, ledgerXp: 700 };
  const forBob = localFor('bob', alices, blank());
  assert.equal(forBob.xp, 0); assert.equal(forBob.ledgerXp, 0); assert.equal(forBob.owner, 'bob');
  const back = adoptAccount(forBob, { xp: 120, skin: 'blue-lantern', venue: 'grand-parlor', chosenAt: 5, skinWins: {} });
  assert.equal(back.xp, 120); assert.equal(back.skin, 'blue-lantern'); assert.equal(back.owner, 'bob');
});

async function harness() {
  const store = memoryGamerStore();
  const app = express(); app.use(express.json());
  app.use('/api/gamer', createGamerRouter({ store, verify: async t => (t.startsWith('tok-') ? t.slice(4) : null), userCard: async uid => ({ name: uid }) }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/gamer`;
  const call = async (uid: string | null, method: string, path: string, body?: object) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(uid ? { Authorization: `Bearer tok-${uid}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() as any };
  };
  return { call, close: () => server.close() };
}

test('route: sign-in required; two devices converge on one account; accounts stay separate', async () => {
  const h = await harness();
  try {
    assert.equal((await h.call(null, 'GET', '/parlor')).status, 401);
    assert.equal((await h.call(null, 'PUT', '/parlor', { style: { xp: 5 } })).status, 401);

    const fresh = await h.call('alice', 'GET', '/parlor');
    assert.equal(fresh.status, 200);
    assert.deepEqual(fresh.json.style, { skin: 'parlor', venue: 'grand-parlor', xp: 0, skinWins: {}, chosenAt: 0, groove: {} });

    // Phone: plays a lot with Neon Noir. PC: older choice, less XP but some Botanica wins.
    await h.call('alice', 'PUT', '/parlor', { style: { skin: 'neon-noir', venue: 'midnight-express', chosenAt: 2000, xp: 800, skinWins: { 'neon-noir': 12 } } });
    const pc = await h.call('alice', 'PUT', '/parlor', { style: { skin: 'botanica', venue: 'rooftop-dusk', chosenAt: 1000, xp: 150, skinWins: { botanica: 3 } } });
    assert.deepEqual(pc.json.style, { skin: 'neon-noir', venue: 'midnight-express', xp: 800, skinWins: { botanica: 3, 'neon-noir': 12 }, chosenAt: 2000, groove: {} });

    // Rhythm Checkers: a best set on the phone shows on the PC; a lower score from the PC never replaces it.
    await h.call('alice', 'PUT', '/parlor', { style: { groove: { hype: 12400 } } });
    const both = await h.call('alice', 'PUT', '/parlor', { style: { groove: { hype: 3000, chill: 800 } } });
    assert.deepEqual(both.json.style.groove, { chill: 800, hype: 12400 });

    // A stale or tampered device can never lower saved progress.
    await h.call('alice', 'PUT', '/parlor', { style: { xp: -50, skinWins: { 'neon-noir': 0 } } });
    const after = (await h.call('alice', 'GET', '/parlor')).json.style;
    assert.equal(after.xp, 800); assert.equal(after.skinWins['neon-noir'], 12); assert.equal(after.groove.hype, 12400);

    assert.equal((await h.call('bob', 'GET', '/parlor')).json.style.xp, 0);
  } finally { h.close(); }
});

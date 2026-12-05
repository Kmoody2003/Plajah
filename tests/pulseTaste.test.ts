// Pulse 8.3 thumbs up / down: the learning model, the daily snapshot chain and the vote route.
// Run: npx tsx --test tests/pulseTaste.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  TASTE_MAX, TASTE_MIN, makeTaste, rollTaste, shiftDay, songFeatures, tallyFromDoc, tasteDayOf, voteDelta, weightFor,
  type PulseTasteSnapshot,
} from '../services/pulse/taste';
import { planSet } from '../services/pulse/schedule';
import { generatePulseTrack } from '../services/pulse/trackGenerator';
import { createPulseTasteRouter, loadTasteSnapshot, type PulseTasteIo } from '../routes/pulseTaste';

const HOUR = Date.UTC(2026, 11, 4, 20);
const PLAN = planSet(HOUR).tracks[1];
const START = HOUR + Math.round(PLAN.startSec * 1000);

/** An in-memory Firestore with the same semantics the route relies on. */
function memIo(): PulseTasteIo & { docs: Map<string, Record<string, any>> } {
  const docs = new Map<string, Record<string, any>>();
  const setPath = (o: Record<string, any>, path: string, by: number) => {
    const parts = path.split('.').map((p) => p.replace(/`/g, ''));
    let cur = o;
    for (const p of parts.slice(0, -1)) cur = cur[p] ?? (cur[p] = {});
    cur[parts[parts.length - 1]] = (cur[parts[parts.length - 1]] ?? 0) + by;
  };
  return {
    docs,
    get: async (p) => (docs.has(p) ? structuredClone(docs.get(p)!) : null),
    set: async (p, d) => { docs.set(p, structuredClone(d)); return true; },
    createOnce: async (c, id, d) => { const p = `${c}/${id}`; if (docs.has(p)) return 'exists'; docs.set(p, structuredClone(d)); return 'created'; },
    increment: async (p, set, inc) => {
      const doc = docs.get(p) ?? {};
      Object.assign(doc, set);
      for (const [k, by] of Object.entries(inc)) setPath(doc, k, by);
      docs.set(p, doc);
      return true;
    },
  };
}

test('weights: no votes is neutral, one vote barely moves, many agreeing votes move a lot, bounded', () => {
  assert.equal(weightFor(undefined), 1);
  assert.ok(Math.abs(weightFor({ u: 1, d: 0 }) - 1) < 0.08);
  assert.ok(weightFor({ u: 80, d: 10 }) > 1.5);
  assert.ok(weightFor({ u: 5, d: 90 }) < 0.6);
  assert.ok(weightFor({ u: 1e6, d: 0 }) <= TASTE_MAX && weightFor({ u: 0, d: 1e6 }) >= TASTE_MIN);
});

test('it learns recursively: each day stands on the last, and old votes fade', () => {
  let snap: PulseTasteSnapshot | null = null;
  snap = rollTaste(snap, { counts: { 'dare:stutter': { u: 40, d: 0 } }, votes: 40 }, '20261201');
  const day1 = snap.counts['dare:stutter'].u;
  snap = rollTaste(snap, { counts: {}, votes: 0 }, '20261202');
  assert.ok(snap.counts['dare:stutter'].u < day1 && snap.counts['dare:stutter'].u > day1 * 0.9);
  for (let i = 0; i < 21; i++) snap = rollTaste(snap, { counts: {}, votes: 0 }, shiftDay('20261203', i));
  assert.ok(Math.abs(snap.counts['dare:stutter'].u - day1 / 2) < 1.5, 'half-life about three weeks');
});

test('liked wild songs push the edge up, liked polite ones pull it down', () => {
  const wild = makeTaste({ day: '20261204', votes: 100, counts: { 'edge:high': { u: 60, d: 5 }, 'edge:low': { u: 5, d: 40 } } });
  const calm = makeTaste({ day: '20261204', votes: 100, counts: { 'edge:low': { u: 60, d: 5 }, 'edge:high': { u: 5, d: 40 } } });
  assert.ok(wild.edgeShift > 0.1 && calm.edgeShift < -0.1);
});

test('taste changes what the room picks, and no taste changes nothing', () => {
  const plain = generatePulseTrack(PLAN);
  assert.equal(JSON.stringify(generatePulseTrack(PLAN, { taste: null }).notes), JSON.stringify(plain.notes));
  const neutral = generatePulseTrack(PLAN, { taste: makeTaste({ day: tasteDayOf(HOUR), votes: 0, counts: {} }) });
  assert.equal(JSON.stringify(neutral.notes), JSON.stringify(plain.notes), 'an empty snapshot is the same song');
  assert.equal(neutral.tasteDay, tasteDayOf(HOUR));
  // Listeners loved one dare and hated the rest: across many songs that dare shows up far more.
  const counts: Record<string, { u: number; d: number }> = {};
  for (const d of ['modulate', 'beatSwitch', 'stutter', 'fakeDrop', 'retrograde', 'polymeter', 'diveBomb', 'cluster', 'deadStop', 'tapeStop', 'bite']) {
    counts[`dare:${d}`] = d === 'polymeter' ? { u: 200, d: 0 } : { u: 0, d: 200 };
  }
  const taste = makeTaste({ day: '20261204', votes: 400, counts });
  let base = 0, learned = 0;
  for (let i = 0; i < 40; i++) {
    const plan = planSet(HOUR + i * 3_600_000).tracks[0];
    if (generatePulseTrack(plan).character.dares.some((d) => d.id === 'polymeter')) base++;
    if (generatePulseTrack(plan, { taste }).character.dares.some((d) => d.id === 'polymeter')) learned++;
  }
  assert.ok(learned > base + 8, `polymeter ${base} → ${learned} of 40`);
});

test('features are the shared choices only, in the key format', () => {
  const f = songFeatures(generatePulseTrack(PLAN, { deviceSeed: 7, enableUniqueSection: true, ephemeralSalt: 3 }));
  assert.deepEqual(f, songFeatures(generatePulseTrack(PLAN)), 'the listener’s own section never changes what a vote counts for');
  assert.ok(f.some((k) => k.startsWith('style:')) && f.some((k) => k.startsWith('lead:')) && f.some((k) => k.startsWith('dare:')));
  assert.ok(f.every((k) => /^[a-z]+:[A-Za-z0-9-]+$/.test(k)), f.join(' '));
});

test('changing a vote moves the counts, taking it back removes it', () => {
  const f = ['lead:juno-ratchett', 'dare:stutter'];
  assert.deepEqual(voteDelta(0, 1, f), { 'c.`lead:juno-ratchett`.u': 1, 'c.`dare:stutter`.u': 1, votes: 1 });
  assert.deepEqual(voteDelta(1, -1, f), { 'c.`lead:juno-ratchett`.u': -1, 'c.`lead:juno-ratchett`.d': 1, 'c.`dare:stutter`.u': -1, 'c.`dare:stutter`.d': 1 });
  assert.deepEqual(voteDelta(-1, 0, f), { 'c.`lead:juno-ratchett`.d': -1, 'c.`dare:stutter`.d': -1, votes: -1 });
  assert.deepEqual(voteDelta(1, 1, f), {});
});

test('snapshots freeze once, chain back over missing days, and refuse days too far ahead', async () => {
  const io = memIo();
  const now = Date.UTC(2026, 11, 10, 12);
  io.docs.set('pulseTasteDays/20261207', { day: '20261207', votes: 3, c: { 'lead:kip-marrow': { u: 3, d: 0 } } });
  const snap = await loadTasteSnapshot('20261210', io, now);
  assert.ok(snap && snap.counts['lead:kip-marrow']?.u > 2.8, 'day − 2 tally... carried forward');
  assert.ok(io.docs.has('pulseTaste/20261209') && io.docs.has('pulseTaste/20261210'));
  // Votes that arrive later never rewrite a frozen day.
  io.docs.set('pulseTasteDays/20261208', { votes: 50, c: { 'lead:kip-marrow': { u: 0, d: 50 } } });
  assert.deepEqual((await loadTasteSnapshot('20261210', memIoFrom(io), now))?.counts, snap!.counts);
  assert.ok(await loadTasteSnapshot('20261211', io, now), 'tomorrow is allowed');
  assert.equal(await loadTasteSnapshot('20261212', io, now), null);
});

function memIoFrom(io: ReturnType<typeof memIo>) { const n = memIo(); for (const [k, v] of io.docs) n.docs.set(k, v); return n; }

test('the vote route: signed-in only, one vote per song, counted on today’s tally', async () => {
  const io = memIo();
  let now = START + 60_000;
  const auth = (req: any, _res: any, next: any) => { req.uid = req.headers['x-uid']; req.isAnonymous = req.headers['x-anon'] === '1'; next(); };
  const app = express();
  app.use('/api/pulse', express.json(), createPulseTasteRouter({ authMiddleware: auth, io, now: () => now }));
  const srv = app.listen(0);
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/pulse/vote`;
  const post = (body: any, uid = 'u1', anon = '0') => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-uid': uid, 'x-anon': anon }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ hourMs: HOUR, index: 1, vote: 1 }, '')).status, 401);
    assert.equal((await post({ hourMs: HOUR, index: 1, vote: 1 }, 'g', '1')).status, 403);
    assert.equal((await post({ hourMs: HOUR, index: 1, vote: 5 })).status, 400);
    assert.equal((await post({ hourMs: HOUR, index: 1, vote: 1 })).status, 200);
    assert.equal((await post({ hourMs: HOUR, index: 1, vote: 1 })).status, 200, 'voting twice is fine');
    const tally = tallyFromDoc(io.docs.get(`pulseTasteDays/${tasteDayOf(now)}`)!);
    assert.equal(tally.votes, 1, 'one account, one vote');
    const lead = Object.keys(tally.counts).find((k) => k.startsWith('lead:'))!;
    assert.deepEqual(tally.counts[lead], { u: 1, d: 0 });
    assert.equal((await post({ hourMs: HOUR, index: 1, vote: -1 })).status, 200);
    assert.deepEqual(tallyFromDoc(io.docs.get(`pulseTasteDays/${tasteDayOf(now)}`)!).counts[lead], { u: 0, d: 1 });
    // A wrong taste day for the song is refused.
    assert.equal((await post({ hourMs: HOUR, index: 1, vote: 1, tasteDay: '20200101' })).status, 400);
    now = START + 6 * 3_600_000;
    assert.equal((await post({ hourMs: HOUR, index: 1, vote: 1 })).status, 410);
  } finally {
    srv.close();
  }
});

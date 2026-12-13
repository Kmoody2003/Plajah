// First-party game telemetry: validation, rollups, retention, the admin summary, and that every playthrough
// script's step ids are in the catalog (otherwise the tutorial funnel silently drops them).
//   npx tsx --test tests/gameTelemetry.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { parseBatch, rollupBumps, summarize, shardOf, rollupId, dayKey, TELEMETRY_VERSION } from '../services/gameTelemetry/core';
import { TELEMETRY_GAMES, catalogFor } from '../services/gameTelemetry/catalog';
import { createGameTelemetryRouter, memoryTelemetryStore, DAILY } from '../routes/gameTelemetry';
import { PLAYTHROUGH_SCRIPTS } from '../playkit/playthrough/scripts';
import { PLAY_ONLY_GAMES } from '../services/gamerNet/registry';

const NOW = Date.UTC(2026, 10, 28, 15);
const INSTALL = 'inst_abcdef123456';
const batch = (events: any[], extra: Record<string, unknown> = {}) => ({
  v: TELEMETRY_VERSION, game: 'rift-realm', build: '1.0', install: INSTALL, session: 'sess_0000000001', sent: NOW, device: 'desktop', events, ...extra,
});

test('parseBatch accepts a good batch and drops unknown events', () => {
  const r = parseBatch(batch([{ n: 'session_start', t: 0 }, { n: 'made_up_event', t: 5 }, { n: 'enemy_killed', t: 9, p: { by: 'shot', boss: false, '../x': 1 } }]), NOW);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.dropped, 1);
  assert.equal(r.batch.events.length, 2);
  assert.deepEqual(r.batch.events[1].p, { by: 'shot', boss: false });
});

test('parseBatch rejects unknown games, bad ids, stale clocks, oversize batches; accepts sendBeacon text', () => {
  assert.equal(parseBatch(batch([{ n: 'session_start', t: 0 }], { game: 'nope' }), NOW).ok, false);
  assert.equal(parseBatch(batch([{ n: 'session_start', t: 0 }], { install: 'x' }), NOW).ok, false);
  assert.equal(parseBatch(batch([{ n: 'session_start', t: 0 }], { sent: NOW - 5 * 86400_000 }), NOW).ok, false);
  assert.equal(parseBatch(batch(Array.from({ length: 201 }, () => ({ n: 'pause', t: 0 }))), NOW).ok, false);
  assert.equal(parseBatch(JSON.stringify(batch([{ n: 'pause', t: 1 }])), NOW).ok, true);
});

test('error floods are capped per batch', () => {
  const r = parseBatch(batch(Array.from({ length: 20 }, (_, i) => ({ n: 'error', t: i, p: { msg: 'boom ' + i } }))), NOW);
  assert.ok(r.ok && r.batch.events.length === 5);
});

test('rollupBumps: sessions, tutorial funnel, deaths, perf buckets, dims, bounded keys', () => {
  const r = parseBatch(batch([
    { n: 'session_start', t: 0, p: { mode: 'campaign' } },
    { n: 'tutorial_start', t: 1 },
    { n: 'tutorial_step', t: 2, p: { step: 'move', phase: 'shown' } },
    { n: 'tutorial_step', t: 3, p: { step: 'move', phase: 'done', ms: 4200 } },
    { n: 'tutorial_step', t: 4, p: { step: 'hacker_step', phase: 'done' } },
    { n: 'death', t: 5, p: { cause: 'lava' } },
    { n: 'death', t: 6, p: { cause: 'weird new thing' } },
    { n: 'perf', t: 7, p: { fps50: 58, tier: 'intel', backend: 'webgl2-fallback' } },
    { n: 'enemy_killed', t: 8, p: { by: 'melee', boss: true } },
    { n: 'session_end', t: 9, p: { sec: 600 } },
  ]), NOW);
  assert.ok(r.ok);
  if (!r.ok) return;
  const b = rollupBumps(r.batch);
  assert.equal(b.sessions, 1);
  assert.equal(b['mode.campaign'], 1);
  assert.equal(b['tut.move.shown'], 1);
  assert.equal(b['tut.move.done'], 1);
  assert.equal(b['tutms.move'], 4200);
  assert.equal(b['tut.hacker_step.done'], undefined);
  assert.equal(b['death.lava'], 1);
  assert.equal(b['death.other'], 1);
  assert.equal(b['fps.f55_up'], 1);
  assert.equal(b['tier.intel'], 1);
  assert.equal(b['backend.webgl2_fallback'], 1);
  assert.equal(b['dim.enemy_killed.boss.true'], 1);
  assert.equal(b.playSec, 600);
  for (const k of Object.keys(b)) for (const seg of k.split('.')) assert.match(seg, /^[a-zA-Z][a-zA-Z0-9_]*$/, `field path segment ${seg} in ${k}`);
});

async function server(store = memoryTelemetryStore(), now = () => NOW) {
  const app = express();
  app.use('/t', express.json(), express.text({ type: 'text/plain' }), createGameTelemetryRouter({
    store, now,
    adminGate: [(req, res, next) => (req.headers.authorization === 'Bearer admin' ? next() : res.status(403).json({ error: 'no' }))],
  }));
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/t`;
  return { store, base, close: () => srv.close() };
}
const settle = () => new Promise(r => setTimeout(r, 30));

test('POST stores raw + rollup; players counted once per day; D1 retention credited to the first day', async () => {
  let now = NOW;
  const s = await server(memoryTelemetryStore(), () => now);
  try {
    const post = (body: unknown, type = 'application/json') => fetch(s.base, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });
    assert.equal((await post(batch([{ n: 'session_start', t: 0 }]))).status, 204);
    assert.equal((await post(batch([{ n: 'session_start', t: 0 }]), 'text/plain')).status, 204);
    await settle();
    const day0 = dayKey(NOW), shard = shardOf(INSTALL);
    const d0 = s.store.docs.get(`${DAILY}/${rollupId('rift-realm', day0, shard)}`)!;
    assert.equal(d0.sessions, 2);
    assert.equal(d0.players, 1);
    assert.equal(d0.newPlayers, 1);
    assert.equal(s.store.raw.length, 2);
    assert.equal(s.store.raw[0].install, INSTALL);
    assert.equal('uid' in s.store.raw[0], false);

    now = NOW + 86400_000;
    await post(batch([{ n: 'session_start', t: 0 }], { sent: now }));
    await settle();
    const d0b = s.store.docs.get(`${DAILY}/${rollupId('rift-realm', day0, shard)}`)!;
    assert.equal(d0b.ret.d1, 1);

    assert.equal((await post({ v: 1, game: 'rift-realm' })).status, 400);
  } finally { s.close(); }
});

test('summary is admin-only and folds shards into a funnel', async () => {
  const s = await server();
  try {
    await fetch(s.base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(batch([
      { n: 'session_start', t: 0 }, { n: 'tutorial_start', t: 1 },
      { n: 'tutorial_step', t: 2, p: { step: 'move', phase: 'shown' } }, { n: 'tutorial_step', t: 3, p: { step: 'move', phase: 'done', ms: 3000 } },
      { n: 'tutorial_step', t: 4, p: { step: 'look', phase: 'shown' } },
      { n: 'tutorial_done', t: 5, p: { skipped: true, ms: 9000 } },
      { n: 'session_end', t: 6, p: { sec: 120 } },
    ])) });
    await settle();
    assert.equal((await fetch(`${s.base}/summary?game=rift-realm`)).status, 403);
    const res = await fetch(`${s.base}/summary?game=rift-realm&days=7`, { headers: { authorization: 'Bearer admin' } });
    const sum = await res.json() as ReturnType<typeof summarize>;
    assert.equal(sum.series.length, 7);
    assert.equal(sum.totals.players, 1);
    assert.equal(sum.totals.tutSkipped, 1);
    assert.equal(sum.funnel[0].step, 'move');
    assert.equal(sum.funnel[0].done, 1);
    assert.equal(sum.funnel[0].avgSec, 3);
    assert.equal(sum.funnel[1].shown, 1);
    assert.equal(sum.funnel[1].dropOff, 0);
    assert.equal((await fetch(`${s.base}/catalog`)).status, 200);
  } finally { s.close(); }
});

test('every game in the catalog can also log play history, and every script step is in its catalog', () => {
  for (const g of TELEMETRY_GAMES) assert.ok(PLAY_ONLY_GAMES.has(g.id), `${g.id} missing from PLAY_ONLY_GAMES`);
  for (const script of Object.values(PLAYTHROUGH_SCRIPTS)) {
    const cat = catalogFor(script.game);
    assert.ok(cat, `no catalog for ${script.game}`);
    assert.deepEqual(script.steps.map(s => s.id), [...cat!.tutorialSteps], `${script.game} steps must match its catalog tutorialSteps (same order)`);
    for (const s of script.steps) assert.match(s.id, /^[a-z][a-z0-9_]*$/);
  }
});

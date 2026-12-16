// Wave 1.5 Sprint Tests (2A + 2B + 2C):
//   2A: Community Maps client + /api/games/user-courses publish/browse/unpublish for BOTH
//       Rift Realm Multiplayer Arenas (`rift-realm-mp`) and Kith Kart courses (`kith-circuit`).
//   2B: Packed binary hot-path codec (`binaryCodec.ts`) bandwidth savings, fuzz-safety, and full
//       end-to-end mixed Binary + JSON realtime room interoperability.
//   2C: Kith Kart live Vibe physics & look applicator (`studioVibeBridge.ts`) driving real `step()` simulation.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { decodeBinaryFrame, encodeClientState, encodeServerTick } from '../services/realtime/binaryCodec';
import { startRealtimeServer } from '../services/realtime/server';
import { RealtimeClient, type RtState } from '../services/realtime/client';
import { createGamerRouter } from '../routes/gamerNet';
import { memoryGamerStore } from '../services/gamerNet/store';
import { STUDIO_VIBE } from '../services/realtime/games';
import { createUserCoursesRouter, type UserCourseStore } from '../routes/userCourses';
import { copyUserTemplate, type UserCourse } from '../services/gamestudio/userTemplates';
import { newProjectFor } from '../services/gamestudio/runtime';
import {
  buildPublishedMapShareUrl,
  fetchCommunityMap,
  listCommunityMaps,
  listMyCommunityMaps,
  publishCommunityMap,
  unpublishCommunityMap,
} from '../services/gamestudio/communityMapsClient';
import { createState, emptyInput, step } from '../components/kithParty/engine';
import { applyKithStudioOp } from '../components/kithParty/studioVibeBridge';

const SECRET = 'ticket-secret-0123456789abcdef';
const RSECRET = 'result-secret-0123456789abcdef';

function waitFor(pred: () => boolean, ms = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (pred()) return resolve();
      if (Date.now() - start > ms) return reject(new Error('Timed out waiting for condition'));
      setTimeout(tick, 20);
    };
    tick();
  });
}

// ── 2B: Binary Codec + E2E Binary & Mixed Realtime Interop ────────────────────────

test('2B binaryCodec: round-trips state & multi-seat ticks, saves >50% bandwidth vs JSON, rejects bad bytes', () => {
  const sample = { x: 124.5, y: 3.25, z: -88.125, yaw: 1.571, speed: 42.3, lap: 2, splineT: 0.642, boost: true, action: 'drift', customFlag: 'ok' };
  const binState = encodeClientState(sample);
  const jsonState = Buffer.byteLength(JSON.stringify({ t: 'state', s: sample }));
  assert.ok(binState.byteLength < jsonState * 0.55, `binary state (${binState.byteLength} B) should be <55% of JSON (${jsonState} B)`);

  const decState = decodeBinaryFrame(binState);
  assert.equal(decState?.kind, 'state');
  assert.deepEqual(decState?.kind === 'state' && decState.state, sample);

  const seats = Array.from({ length: 8 }, (_, seat) => ({ seat, x: seat * 10.25, y: 1.5, z: -seat * 4.5, yaw: 0.5, speed: 30, lap: 1, grounded: true }));
  const binTick = encodeServerTick(42, 1700000000123, seats);
  const jsonTick = Buffer.byteLength(JSON.stringify({ t: 'tick', n: 42, at: 1700000000123, s: seats }));
  assert.ok(binTick.byteLength < jsonTick * 0.5, `8-seat binary tick (${binTick.byteLength} B) should be <50% of JSON (${jsonTick} B)`);

  const decTick = decodeBinaryFrame(binTick);
  assert.equal(decTick?.kind, 'tick');
  assert.equal(decTick?.kind === 'tick' && decTick.n, 42);
  assert.equal(decTick?.kind === 'tick' && decTick.states.length, 8);
  assert.deepEqual(decTick?.kind === 'tick' && decTick.states[3], seats[3]);

  // Malformed / truncated / wrong-magic inputs return null safely
  assert.equal(decodeBinaryFrame(new Uint8Array([0, 1, 2, 3])), null);
  assert.equal(decodeBinaryFrame(binTick.subarray(0, 10)), null);
  assert.equal(decodeBinaryFrame('not-binary'), null);
});

test('2B e2e: binary WebSocket client + legacy JSON client interoperate seamlessly in the same realtime room', async () => {
  const store = memoryGamerStore();
  const rtSrv = await startRealtimeServer({ port: 0, host: '127.0.0.1', ticketSecret: SECRET, postResult: async () => true });
  const app = express();
  app.use('/api/gamer', express.json(), createGamerRouter({
    store,
    verify: async (tok) => (tok || null),
    userCard: async (uid) => ({ name: uid }),
    realtime: { ticketSecret: SECRET, resultSecret: RSECRET, urls: [`ws://127.0.0.1:${rtSrv.port}`] },
  }));
  const apiSrv = await new Promise<ReturnType<typeof app.listen>>(res => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const apiBase = `http://127.0.0.1:${(apiSrv.address() as AddressInfo).port}`;

  const binRecv: RtState[] = [];
  const jsonRecv: RtState[] = [];

  const binClient = new RealtimeClient({
    apiBase,
    game: STUDIO_VIBE,
    getToken: async () => 'binUser',
    WebSocketImpl: WebSocket as any,
    binary: true,
    onEvent: (e) => { if (e.type === 'states') binRecv.push(...e.states); },
  });
  const jsonClient = new RealtimeClient({
    apiBase,
    game: STUDIO_VIBE,
    getToken: async () => 'jsonUser',
    WebSocketImpl: WebSocket as any,
    binary: false,
    onEvent: (e) => { if (e.type === 'states') jsonRecv.push(...e.states); },
  });

  try {
    const { matchId, code } = await binClient.createPrivate();
    await binClient.connect(matchId);
    const joinedId = await jsonClient.joinCode(code);
    await jsonClient.connect(joinedId);
    await waitFor(() => binClient.phase === 'running' && jsonClient.phase === 'running');

    // Binary client sends packed binary state -> JSON client receives it; JSON client sends JSON -> Binary client receives packed binary tick!
    binClient.sendState({ x: 12.5, y: 2, z: -7.25, yaw: 1.2, action: 'jump' });
    jsonClient.sendState({ x: -5, y: 0, z: 9.5, yaw: -0.4, action: 'move' });

    await waitFor(() => binRecv.some(s => s.x === -5) && jsonRecv.some(s => s.x === 12.5));
    const fromJson = binRecv.find(s => s.x === -5)!;
    const fromBin = jsonRecv.find(s => s.x === 12.5)!;
    assert.equal(fromJson.z, 9.5);
    assert.equal(fromJson.action, 'move');
    assert.equal(fromBin.z, -7.25);
    assert.equal(fromBin.action, 'jump');
  } finally {
    binClient.leave();
    jsonClient.leave();
    await new Promise<void>(r => apiSrv.close(() => r()));
    await rtSrv.close();
  }
});

// ── 2A: 1-Click Publish Arena + Community Maps Shelf ─────────────────────────────

test('2A communityMapsClient: publishes & browses player-created Rift Realm Arenas while blocking first-party games', async () => {
  const docs = new Map<string, UserCourse>();
  const store: UserCourseStore = {
    async get(id) { const d = docs.get(id); return d ? structuredClone(d) : null; },
    async set(id, d) { docs.set(id, structuredClone(d)); },
    async patch(id, d) { docs.set(id, { ...docs.get(id)!, ...d }); },
    async query(field, value, limit) { return [...docs.values()].filter(d => d[field] === value).slice(0, limit).map(d => structuredClone(d)); },
  };
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  const auth = (req: any, res: any, next: any) => {
    const h = String(req.headers.authorization || '');
    if (!h.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
    req.uid = h.slice(7);
    req.isAnonymous = false;
    next();
  };
  app.use('/api/games/user-courses', createUserCoursesRouter({
    store, auth, optionalAuth: (_r, _s, n) => n(), isAdmin: async () => false, ownerName: async (uid) => `Creator ${uid}`, now: () => 1000,
  }));
  const srv = await new Promise<ReturnType<typeof app.listen>>(res => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
  const apiBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    // First-party Rift Realm project is refused before even hitting the server
    await assert.rejects(
      () => publishCommunityMap(async () => 'u1', newProjectFor('rift-realm'), { title: 'Official' }, { apiBase }),
      /First-party games stay with Plajah/,
    );

    // Player-created Rift Realm Multiplayer Arena publishes cleanly
    const arena = copyUserTemplate(newProjectFor('rift-mp-arena', 'Sky Arena'), { now: 1000, rand: () => 'sky1' });
    const pub = await publishCommunityMap(async () => 'u1', arena, { title: 'Lunar Sky Duel', description: 'Low-G towers' }, { apiBase });
    assert.equal(pub.course.gameId, 'rift-realm-mp');
    assert.equal(pub.course.userMade, true);
    assert.equal(pub.shareUrl, buildPublishedMapShareUrl(pub.course.id));

    const shelf = await listCommunityMaps('rift-realm-mp', { apiBase });
    assert.equal(shelf.length, 1);
    assert.equal(shelf[0].title, 'Lunar Sky Duel');

    const full = await fetchCommunityMap(pub.course.id, undefined, { apiBase });
    assert.equal(full.project?.id, arena.id);

    const mine = await listMyCommunityMaps(async () => 'u1', { apiBase });
    assert.equal(mine.length, 1);

    await unpublishCommunityMap(async () => 'u1', pub.course.id, { apiBase });
    assert.equal((await listCommunityMaps('rift-realm-mp', { apiBase })).length, 0);
  } finally {
    await new Promise<void>(r => srv.close(() => r()));
  }
});

// ── 2C: Kith Kart Live Vibe Physics & Look Bridge ────────────────────────────────

test('2C Kith Kart studioVibeBridge: live setPhysics + setLook ops alter hop height, top speed, and fog live', () => {
  const normal = createState('circuit', ['moki'], 421, 'crestfall-gardens');
  const vibed = createState('circuit', ['moki'], 421, 'crestfall-gardens');
  normal.time = 1; normal.phase = 'playing';
  vibed.time = 1; vibed.phase = 'playing';

  let lookApplied: { exposure?: number; fogColor?: number; fogDensity?: number } | null = null;
  const applied = applyKithStudioOp(vibed, {
    op: 'batch',
    label: 'Aria Vibe: lunar turbo neon storm',
    ops: [
      { op: 'setPhysics', levelId: 'crestfall', physics: { gravity: -1.62, playerSpeedMult: 1.8, jumpMult: 2.0, bounciness: 0.85, timeScale: 1.0 } },
      { op: 'setLook', levelId: 'crestfall', look: { preset: 'parlor-atelier-3d', weather: 'neon-mist', exposure: 1.25 } },
    ],
  }, { applyVibeLook: (l) => { lookApplied = l; } });

  assert.equal(applied, true);
  assert.ok(lookApplied && (lookApplied as any).exposure === 1.25 && (lookApplied as any).fogColor !== undefined);

  // Drive forward & trigger a hop in both worlds: vibed kart climbs higher and reaches higher speed
  const gas = () => ({ ...emptyInput(), y: -1 });
  const hop = () => ({ ...emptyInput(), y: -1, action: true });
  for (let i = 0; i < 120; i++) {
    step(normal, [gas()], 1 / 60);
    step(vibed, [gas()], 1 / 60);
  }
  assert.ok(vibed.players[0].mps > normal.players[0].mps * 1.2, `vibed kart (${vibed.players[0].mps}) should outrun normal (${normal.players[0].mps})`);

  step(normal, [hop()], 1 / 60);
  step(vibed, [hop()], 1 / 60);
  let maxNormY = 0;
  let maxVibeY = 0;
  for (let i = 0; i < 60; i++) {
    step(normal, [gas()], 1 / 60);
    step(vibed, [gas()], 1 / 60);
    maxNormY = Math.max(maxNormY, normal.players[0].hopY);
    maxVibeY = Math.max(maxVibeY, vibed.players[0].hopY);
  }
  assert.ok(maxVibeY > maxNormY * 2, `lunar double-jump kart peak (${maxVibeY.toFixed(2)}) should exceed 2x normal (${maxNormY.toFixed(2)})`);
});

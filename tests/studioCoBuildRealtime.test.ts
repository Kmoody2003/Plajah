// Wave 1 End-to-End Multiplayer Co-Build Realtime Tests ('studio-vibe'):
//   - Host creates private room -> 6-char code + invite URL + LiveTalk voiceRoomId
//   - Host pushes initial GameProject snapshot; co-builder joins and receives snapshot
//   - Co-builder broadcasts live Aria Vibe Op -> Host receives it with authoritative seq; sender deduplicates own echo
//   - Host demotes peer to 'player' -> peer edit rejected with studioDenied
//   - Late-joining 3rd peer receives base snapshot + full sequenced Op log immediately on welcome

import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createGamerRouter } from '../routes/gamerNet';
import { memoryGamerStore } from '../services/gamerNet/store';
import { startRealtimeServer } from '../services/realtime/server';
import { REALTIME_GAMES, STUDIO_VIBE } from '../services/realtime/games';
import { StudioCoBuildClient, buildVibeInviteUrl, coBuildVoiceRoomId } from '../services/gamestudio/coBuildClient';
import { newProjectFor } from '../services/gamestudio/runtime';
import { applyOp, type Op } from '../services/gamestudio/ops';
import type { GameProject } from '../services/gamestudio/schema';

const SECRET = 'ticket-secret-0123456789abcdef';
const RSECRET = 'result-secret-0123456789abcdef';

function waitFor(pred: () => boolean, ms = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (pred()) return resolve();
      if (Date.now() - start > ms) return reject(new Error('Timed out waiting for realtime condition'));
      setTimeout(tick, 20);
    };
    tick();
  });
}

test('studio-vibe realtime definition & invite helpers', () => {
  const def = REALTIME_GAMES[STUDIO_VIBE];
  assert.ok(def);
  assert.equal(def.dropIn, true);
  assert.equal(def.coBuild, true);
  assert.equal(def.maxPlayers, 16);
  assert.equal(buildVibeInviteUrl('abc123', 'https://plajah.com/studio'), 'https://plajah.com/studio?vibeCode=ABC123');
  assert.equal(coBuildVoiceRoomId('room-42'), 'plajah-studio-vibe-room-42');
});

test('e2e: host + co-builder + late joiner sync live GameProject snapshot, ops, and role demotion', async () => {
  const store = memoryGamerStore();
  const rtSrv = await startRealtimeServer({
    port: 0,
    host: '127.0.0.1',
    ticketSecret: SECRET,
    postResult: async () => true,
  });
  const app = express();
  app.use('/api/gamer', express.json(), createGamerRouter({
    store,
    verify: async (tok) => (tok || null),
    userCard: async (uid) => ({ name: uid.toUpperCase() }),
    realtime: {
      ticketSecret: SECRET,
      resultSecret: RSECRET,
      urls: [`ws://127.0.0.1:${rtSrv.port}`],
    },
  }));
  const apiSrv = await new Promise<ReturnType<typeof app.listen>>(res => {
    const s = app.listen(0, '127.0.0.1', () => res(s));
  });
  const apiBase = `http://127.0.0.1:${(apiSrv.address() as AddressInfo).port}`;

  const baseProject = newProjectFor('kith-circuit', 'Friday Night Kart Track');
  const hostReceivedOps: Array<{ seq: number; op: Op }> = [];
  const builderReceivedOps: Array<{ seq: number; op: Op }> = [];
  let builderSnap: GameProject | null = null;
  let builderDenied = '';
  let lateSnap: GameProject | null = null;
  let lateOpCount = 0;

  const host = new StudioCoBuildClient(
    { apiBase, getToken: async () => 'alice', WebSocketImpl: WebSocket as any },
    { onRemoteOp: (op, entry) => hostReceivedOps.push({ seq: entry.seq, op }) },
  );
  const builder = new StudioCoBuildClient(
    { apiBase, getToken: async () => 'bob', WebSocketImpl: WebSocket as any },
    {
      onSnapshot: (p) => { builderSnap = p; },
      onRemoteOp: (op, entry) => builderReceivedOps.push({ seq: entry.seq, op }),
      onNotice: (m) => { if (m.includes('co-builders')) builderDenied = m; },
    },
  );
  const lateJoiner = new StudioCoBuildClient(
    { apiBase, getToken: async () => 'carol', WebSocketImpl: WebSocket as any },
    {
      onSnapshot: (p, ops) => {
        lateSnap = p;
        lateOpCount = ops.length;
      },
    },
  );

  try {
    // 1. Alice hosts room and pushes base snapshot
    const hosted = await host.hostRoom(baseProject, 'builder');
    assert.ok(hosted.code.length >= 4);
    assert.equal(host.snapshot.voiceRoomId, `plajah-studio-vibe-${hosted.matchId}`);
    await waitFor(() => host.snapshot.connected && host.snapshot.role === 'host');

    // 2. Bob joins by invite code and immediately gets Alice's project snapshot
    await builder.joinByCode(hosted.code);
    await waitFor(() => builderSnap !== null && builder.snapshot.role === 'builder');
    assert.equal(builderSnap!.name, 'Friday Night Kart Track');

    // 3. Bob broadcasts a live physics op -> Alice receives it; Bob deduplicates his own echo
    const lunarOp: Op = { op: 'setPhysics', levelId: baseProject.startLevel, physics: { gravity: -1.62, jumpMult: 2.0 } };
    builder.broadcastOp(lunarOp);
    await waitFor(() => hostReceivedOps.length === 1);
    assert.deepEqual(hostReceivedOps[0].op, lunarOp);
    assert.equal(builderReceivedOps.length, 0, 'sender deduplicates its own echoed op via clientOpId');

    // Apply on host copy and verify valid state
    const updated = applyOp(baseProject, hostReceivedOps[0].op).project;
    assert.equal(updated.levels[0].physics?.gravity, -1.62);

    // 4. Host demotes Bob to 'player' -> Bob's edit is refused by server
    builderDenied = '';
    host.setPeerRole(builder.snapshot.seat, 'player');
    await waitFor(() => builder.snapshot.role === 'player');
    // Force raw op via internal rt to prove server-side enforcement even if client bypassed UI checks
    (builder as any).rt.sendStudioOp({ op: 'setProjectName', name: 'Hacked' }, 'bad_op');
    await waitFor(() => builderDenied.length > 0);
    assert.match(builderDenied, /co-builders/i);

    // 5. Carol joins late -> gets base snapshot + the 1 accepted lunarOp in welcome!
    await lateJoiner.joinByCode(hosted.code);
    await waitFor(() => lateSnap !== null);
    assert.equal(lateSnap!.name, 'Friday Night Kart Track');
    assert.equal(lateOpCount, 1, 'late joiner received accepted op log alongside base snapshot');
  } finally {
    host.disconnect();
    builder.disconnect();
    lateJoiner.disconnect();
    await new Promise<void>(r => apiSrv.close(() => r()));
    await rtSrv.close();
  }
});

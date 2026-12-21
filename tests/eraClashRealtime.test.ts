/* Era Clash online duels on Plajah Realtime: the room relays signaling/input text between the two seats, and the duel referee settles
 * only on a result both players agree on (or a forfeit when one leaves). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TicketPayload } from '../services/realtime/ticket';
import { DuelReferee } from '../services/realtime/referee';
import { RelayRoom, type Peer, type RoomResult } from '../services/realtime/room';
import { REALTIME_GAMES, ERA_CLASH } from '../services/realtime/games';

const T0 = Date.UTC(2026, 11, 21, 12, 0, 0);
const ticket = (o: Partial<TicketPayload> = {}): TicketPayload => ({ k: 'join', room: 'e1', game: ERA_CLASH, uid: 'alice', seat: 0, name: 'Alice', min: 2, rated: true, iat: T0, exp: T0 + 60_000, ...o });
function fakePeer() {
  const sent: any[] = [];
  const p: Peer & { sent: any[]; all(t: string): any[] } = { sent, send: m => { sent.push(m); }, close: () => {}, all: t => sent.filter(m => m.t === t) };
  return p;
}

test('duel referee: settles only when both players report the same winner', () => {
  const r = new DuelReferee();
  r.start([0, 1], T0);
  r.onState(0, { w: 1 }, T0 + 1000);
  assert.equal(r.done(T0 + 1000), false, 'one claim is not a result');
  r.onState(1, { w: 0 }, T0 + 1000);
  assert.equal(r.done(T0 + 1000), false, 'disagreeing claims are not a result');
  r.onState(1, { w: 1 }, T0 + 1100);
  assert.equal(r.done(T0 + 1100), true);
  const s = r.standings();
  assert.equal(s.find(x => x.seat === 1)!.place, 1);
  assert.equal(s.find(x => x.seat === 0)!.place, 2);
});

test('duel referee: a winner seat outside the duel is ignored; leaving forfeits; the clock caps a stuck match', () => {
  const r = new DuelReferee(60_000);
  r.start([0, 1], T0);
  r.onState(0, { w: 7 }, T0); r.onState(1, { w: 7 }, T0);
  assert.equal(r.done(T0), false);
  r.dnf(0);
  assert.equal(r.done(T0 + 5), true);
  const s = r.standings();
  assert.equal(s.find(x => x.seat === 1)!.place, 1);
  assert.equal(s.find(x => x.seat === 0)!.dnf, true);
  const r2 = new DuelReferee(60_000); r2.start([0, 1], T0);
  assert.equal(r2.done(T0 + 61_000), true);
});

test('room: era-clash relays text to the other seat only, capped in size, and settles from agreed results', () => {
  const def = REALTIME_GAMES[ERA_CLASH];
  assert.ok(def.relay);
  let now = T0; const results: RoomResult[] = [];
  const room = new RelayRoom({ id: 'e1', def, min: 2, rated: true, now: () => now, onResult: x => results.push(x) });
  const a = fakePeer(), b = fakePeer();
  assert.deepEqual(room.join(ticket(), a), { ok: true });
  assert.deepEqual(room.join(ticket({ uid: 'bob', seat: 1, name: 'Bob' }), b), { ok: true });
  room.message(0, a, { t: 'relay', d: 'S{"sdp":1}' });
  assert.deepEqual(b.all('relay').at(-1), { t: 'relay', from: 0, d: 'S{"sdp":1}' });
  assert.equal(a.all('relay').length, 0, 'not echoed to the sender');
  room.message(1, b, { t: 'relay', d: 'x'.repeat(20_000) });
  assert.equal(a.all('relay').length, 0, 'oversized relay dropped');
  room.message(0, a, { t: 'ready', ready: true }); room.message(1, b, { t: 'ready', ready: true });
  for (let i = 0; i < 4; i++){ now += 100; room.tick(); }
  assert.equal(room.phase, 'running');
  room.message(0, a, { t: 'state', s: { w: 0 } }); room.message(1, b, { t: 'state', s: { w: 0 } });
  for (let i = 0; i < 4; i++){ now += 100; room.tick(); }
  assert.equal(results.length, 1);
  assert.equal(results[0].standings.find(x => x.seat === 0)!.place, 1);
});

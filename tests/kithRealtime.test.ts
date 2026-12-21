/* Kith Party online room on Plajah Realtime: 2–4 seats, relay on, settled by the agreed finishing order. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlacingReferee } from '../services/realtime/referee';
import { REALTIME_GAMES, KITH_PARTY } from '../services/realtime/games';

test('kith-party is a 2–4 player relay game', () => {
  const d = REALTIME_GAMES[KITH_PARTY];
  assert.ok(d); assert.equal(d.minPlayers, 2); assert.equal(d.maxPlayers, 4); assert.equal(d.relay, true);
});

test('placing referee settles only when every player reports the same order', () => {
  const r = new PlacingReferee();
  r.start([0, 1, 2], 1000);
  r.onState(0, { o: '2,0,1' }, 2000);
  r.onState(1, { o: '2,0,1' }, 2000);
  assert.equal(r.done(2000), false);
  r.onState(2, { o: '0,2,1' }, 2000);
  assert.equal(r.done(2000), false, 'disagreement does not settle');
  r.onState(2, { o: '2,0,1' }, 2000);
  assert.equal(r.done(2000), true);
  assert.deepEqual(r.standings().map(s => [s.seat, s.place, s.dnf]), [[0, 2, false], [1, 3, false], [2, 1, false]]);
});

test('a player who leaves is placed last; the last one standing wins', () => {
  const r = new PlacingReferee();
  r.start([0, 1], 0);
  r.dnf(1, 'left');
  assert.equal(r.done(10), true);
  const st = r.standings();
  assert.deepEqual(st.find(s => s.seat === 0), { seat: 0, place: 1, timeMs: null, dnf: false, progress: 1 });
  assert.equal(st.find(s => s.seat === 1)!.place, 2);
  assert.equal(st.find(s => s.seat === 1)!.dnf, true);
});

test('remaining players settle without the one who left', () => {
  const r = new PlacingReferee();
  r.start([0, 1, 2], 0);
  r.dnf(2, 'left');
  r.onState(0, { o: '1,2,0' }, 5); r.onState(1, { o: '1,2,0' }, 5);
  assert.equal(r.done(5), true);
  assert.deepEqual(r.standings().map(s => s.place), [2, 1, 3]);
});

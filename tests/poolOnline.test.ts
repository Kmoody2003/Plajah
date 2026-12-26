// Pool between two people: the referee on the server, the clock, invites with house rules, and the live room that shows the other cue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { RANKED, onlineRules, openTable, poolOptions, runOut, sameTable, step, type OnlinePool } from '../services/gamerNet/games/poolOnline';
import { play } from '../services/gamerNet/games/pool';
import { poolMove, poolPlayer } from '../services/gamerNet/games/poolBot';
import { GAMES } from '../services/gamerNet/registry';
import { memoryGamerStore } from '../services/gamerNet/store';
import { createGamerRouter } from '../routes/gamerNet';
import { startRealtimeServer } from '../services/realtime/server';
import { RealtimeClient, type RtEvent } from '../services/realtime/client';

const BREAK = { t: 'shot', shot: { ax: 1000000, ay: 0, speed: 8000, side: 0, top: 0, raise: 0 } } as const;
const SECRET = 'pool-test-ticket-secret-123', RESULT = 'pool-test-result-secret-123';
async function lab(urls: string[] = []) {
  let t = 1_800_000_000_000; const store = memoryGamerStore(), app = express();
  app.use('/api/gamer', express.json(), createGamerRouter({ store, verify: async (k) => (k.startsWith('tok-') ? k.slice(4) : null), userCard: async (u) => ({ name: u }), now: () => (urls.length ? Date.now() : t), realtime: { ticketSecret: SECRET, resultSecret: RESULT, urls } }));
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r)); const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = async (who: string, method: string, path: string, body?: object): Promise<any> => { const r = await fetch(`${base}/api/gamer${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer tok-${who}` }, body: body ? JSON.stringify(body) : undefined }); return { http: r.status, ...(await r.json()) }; };
  return { base, call, store, wait: (ms: number) => { t += ms; }, now: () => t, close: () => new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); }) };
}
const state = (v: { match: { state: string } }): OnlinePool => JSON.parse(v.match.state);

test('both games are in the registry, with clean options', () => {
  assert.ok(GAMES.pool8 && GAMES.pool9); assert.deepEqual(poolOptions({ race: 99, calls: 'x', extra: 1 }), RANKED); assert.deepEqual(poolOptions({ race: 5, calls: 'every' }), { race: 5, calls: 'every' }); assert.deepEqual(poolOptions('junk'), RANKED);
});

test('the coin toss decides who breaks, about evenly', () => { let n = 0; for (let i = 0; i < 400; i++) n += openTable('eight', undefined, Math.imul(i + 1, 0x9e3779b1)).s.breaker; assert.ok(n > 150 && n < 250, String(n)); });

test('a shot carries what the other screen needs to roll it, and rolls the same there', () => {
  let o = openTable('nine', { race: 1 }, 5); for (let i = 0; i < 6 && o.s.phase !== 'over'; i++) { const seat = o.s.turn, m = i ? poolMove(o.s, poolPlayer('otis')).move : BREAK, next = JSON.parse(JSON.stringify(step(o, seat, m))) as OnlinePool; assert.ok(next.prev); const again = play(next.prev!, next.by, next.move)!; assert.ok(sameTable(again.state, next.s), `move ${i}`); if (next.move!.t === 'shot') assert.ok(next.roll > 300); assert.equal(next.n, i + 1); o = next; }
});

test('nonsense and out-of-turn moves are refused', () => {
  const o = openTable('eight', undefined, 9), me = o.s.turn, you = me ? 0 : 1; assert.equal(step(o, you, BREAK), null);
  for (const bad of [null, 5, {}, { t: 'next' }, { t: 'pick', pick: 'play' }, { t: 'shot' }, { t: 'shot', shot: { ax: 1, ay: 0, speed: 'fast', side: 0, top: 0, raise: 0 } }, { t: 'shot', shot: { ax: 1.5, ay: 0, speed: 900, side: 0, top: 0, raise: 0 } }, { t: 'shot', shot: { ax: 1, ay: 0, speed: 900, side: 0, top: 0 } }, { ...BREAK, at: [0, 0] }, { ...BREAK, at: 'here' }]) assert.equal(step(o, me, bad), null, JSON.stringify(bad));
  assert.ok(!('extra' in step(o, me, { ...BREAK, extra: 'x'.repeat(9999) })!.move!));
});

test('the clock: a lost turn, then the match', () => {
  let o = openTable('eight', undefined, 9); const a = o.s.turn, b = a ? 0 : 1; o = runOut(o)!; assert.equal(o.s.turn, b); assert.equal(o.s.phase, 'break'); assert.equal(o.s.breaker, b); assert.equal(o.slow, a);
  o = step(o, b, BREAK)!; while (o.s.turn !== a) o = o.s.phase === 'ask' ? step(o, b, { t: 'pick', pick: 'play' })! : step(o, b, { t: 'shot', shot: { ax: 1, ay: 0, speed: 60, side: 0, top: 0, raise: 0 }, ...(o.s.hand !== 'none' ? { at: [-635000, 0] } : {}) })!;
  assert.equal(runOut(o), null, 'twice running'); const mid = { ...o, late: [0, 0] as [number, number] }, lost = runOut(mid)!; if (mid.s.phase === 'shot') { assert.equal(lost.s.hand, 'any'); assert.equal(lost.s.turn, b); }
  const r = onlineRules('eight'); assert.ok(r.settleMs!(JSON.stringify(openTable('eight'))) > 20_000);
});

test('a whole friendly match through the server, with the host’s rules; the ledger has it', async () => {
  const L = await lab(); try {
    const inv = await L.call('ann', 'POST', '/private', { game: 'pool9', options: { race: 3, calls: 'every' } }); assert.equal(inv.code.length, 6); const j = await L.call('bea', 'POST', '/join', { code: inv.code }); assert.equal(j.game, 'pool9');
    let v = await L.call('ann', 'GET', `/match/${inv.matchId}`); assert.equal(state(v).s.race, 3); assert.equal(v.match.rated, false); assert.ok(v.match.moveDeadline - L.now() > 60_000);
    const who = ['ann', 'bea'], pro = poolPlayer('deacon'); let n = 0, rackEnds = 0;
    while (v.match.status === 'active' && n++ < 250) { const o = state(v), seat = o.s.turn; if (n === 3) assert.equal((await L.call(who[seat ? 0 : 1], 'POST', `/match/${inv.matchId}/move`, { move: BREAK, v: v.match.v })).http, 409); const m = o.s.phase === 'break' ? BREAK : poolMove(o.s, pro).move; v = await L.call(who[seat], 'POST', `/match/${inv.matchId}/move`, { move: m, v: v.match.v }); assert.equal(v.http, 200, JSON.stringify(v)); if (state(v).ended) { rackEnds++; assert.equal(state(v).s.phase, 'break'); } L.wait(20_000); }
    assert.equal(v.match.status, 'done'); const o = state(v); assert.equal(Math.max(...o.s.score), 3); assert.equal(v.match.winnerSeat, o.s.winner); assert.equal(rackEnds, o.s.score[0] + o.s.score[1] - 1);
    const p = await L.call(who[o.s.winner!], 'GET', '/me'); assert.equal(p.profile.games.pool9.wins, 1); assert.equal(p.profile.games.pool9.rating, 1200, 'friendly: no rating change');
    await L.call('ann', 'POST', `/match/${inv.matchId}/rematch`); const re = await L.call('bea', 'POST', `/match/${inv.matchId}/rematch`); const v2 = await L.call('ann', 'GET', `/match/${re.match.nextMatchId}`); assert.equal(state(v2).s.race, 3, 'a rematch keeps the rules');
  } finally { await L.close(); }
});

test('ranked: paired, played on ranked terms, and leaving moves the ratings', async () => {
  const L = await lab(); try {
    await L.call('ann', 'POST', '/queue', { game: 'pool8', options: { race: 7 } }); const q = await L.call('bea', 'POST', '/queue', { game: 'pool8' }); assert.equal(q.status, 'matched'); const v = await L.call('ann', 'GET', `/match/${q.matchId}`); assert.equal(state(v).s.race, RANKED.race); assert.equal(v.match.rated, true);
    const r = await L.call('ann', 'POST', `/match/${q.matchId}/resign`); assert.equal(r.match.status, 'done'); assert.equal((await L.call('ann', 'GET', '/me')).profile.games.pool8.rating, 1180); assert.equal((await L.call('bea', 'GET', '/me')).profile.games.pool8.rating, 1220);
  } finally { await L.close(); }
});

test('the server’s clock: one lost turn, then a forfeit; a late shot does not count', async () => {
  const L = await lab(); try {
    const inv = await L.call('ann', 'POST', '/private', { game: 'pool8' }); await L.call('bea', 'POST', '/join', { code: inv.code }); let v = await L.call('ann', 'GET', `/match/${inv.matchId}`); const who = ['ann', 'bea'], slow = state(v).s.turn;
    L.wait(90_000); v = await L.call(who[slow], 'POST', `/match/${inv.matchId}/move`, { move: BREAK, v: v.match.v }); assert.equal(state(v).slow, slow); assert.equal(v.match.status, 'active'); assert.equal(state(v).s.turn, slow ? 0 : 1);
    L.wait(90_000); v = await L.call('ann', 'GET', `/match/${inv.matchId}`); assert.equal(v.match.status, 'active'); assert.equal(state(v).s.turn, slow); L.wait(90_000); v = await L.call('ann', 'GET', `/match/${inv.matchId}`); assert.equal(v.match.status, 'done'); assert.equal(v.match.endReason, 'timeout'); assert.equal(v.match.winnerSeat, slow ? 0 : 1);
  } finally { await L.close(); }
});

test('the live room: seats from the match, the other cue arrives, strangers stay out, and it can be left and joined again', async () => {
  const rt = await startRealtimeServer({ port: 0, host: '127.0.0.1', ticketSecret: SECRET, postResult: async () => true }), L = await lab([`ws://127.0.0.1:${rt.port}`]); const all: RealtimeClient[] = [];
  try {
    const inv = await L.call('ann', 'POST', '/private', { game: 'pool8' }); assert.equal((await L.call('ann', 'POST', '/rt/table', { matchId: inv.matchId })).http, 409, 'not before both are seated'); await L.call('bea', 'POST', '/join', { code: inv.code }); assert.equal((await L.call('cat', 'POST', '/rt/table', { matchId: inv.matchId })).http, 404);
    assert.ok(!(await L.call('ann', 'GET', '/rt/config')).games.some((g: { id: string }) => g.id === 'pool-table')); assert.equal((await L.call('ann', 'POST', '/rt/queue', { game: 'pool-table' })).http, 400);
    const seen: RtEvent[] = [], open = async (who: string, on: (e: RtEvent) => void): Promise<RealtimeClient> => { const c = new RealtimeClient({ apiBase: L.base, getToken: async () => `tok-${who}`, game: 'pool-table', binary: false, onEvent: on }); all.push(c); await c.connectTable(inv.matchId); return c; }, until = async (f: () => boolean, what: string): Promise<void> => { for (let i = 0; i < 100; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 25)); } assert.fail(what); };
    const a = await open('ann', () => 0), b = await open('bea', (e) => seen.push(e)); await until(() => a.phase === 'running' && b.phase === 'running', 'both in'); assert.deepEqual([a.seat, b.seat], [0, 1]);
    a.sendState({ n: 0, a: 1234567, p: 400, x: -635000, y: 1200 }); await until(() => seen.some((e) => e.type === 'states' && e.states[0]?.a === 1234567 && e.states[0].x === -635000), 'the cue'); a.relay('{"k":"go"}'); await until(() => seen.some((e) => e.type === 'relay' && e.from === 0), 'the nudge');
    a.leave(); await until(() => seen.some((e) => e.type === 'left'), 'gone'); const a2 = await open('ann', () => 0); await until(() => a2.phase === 'running' && b.players.filter((p) => p.connected).length === 2, 'back');
  } finally { for (const c of all) c.leave(); await rt.close(); await L.close(); }
});

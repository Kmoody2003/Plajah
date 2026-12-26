import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TABLE as T, canPlace, groupOf, mustCall, newPool, onTable, picks, play, poolRules, report, targets, type PoolMove, type PoolState } from '../services/gamerNet/games/pool';
import { cleanShot, type BallState } from '../playkit/physics/billiards';

const R = T.R, D = 2 * R;
/** a table in mid-rack: only these balls are still up */
const mid = (game: 'eight' | 'nine', up: Record<number, [number, number]>, more: Partial<PoolState> = {}): PoolState => { const s = newPool({ game, seed: 7 }); return { ...s, phase: 'shot', hand: 'none', balls: s.balls.map((b): BallState => (up[b.id] ? { id: b.id, x: up[b.id][0], y: up[b.id][1], pocket: -1 } : { ...b, pocket: 0 })), ...more }; };
const hit = (dx: number, dy: number, speed = 2500, more: Partial<Extract<PoolMove, { t: 'shot' }>> = {}, spin = {}): PoolMove => ({ t: 'shot', shot: cleanShot({ ax: dx * 1e5, ay: dy * 1e5, speed, ...spin }), ...more });
const go = (s: PoolState, m: PoolMove): PoolState => { const r = play(s, s.turn, m); assert.ok(r, 'the move was refused'); return r.state; };
// a ball in front of the top side pocket (5), the cue ball straight below it: a stop shot
const SIDE = T.pockets.findIndex((p) => p.side && p.y > 0), hang: [number, number] = [0, 0.45], under: [number, number] = [0, 0.1], far: [number, number] = [0.8, -0.3], up = (speed = 1800, more = {}) => hit(0, 1, speed, more, { top: -80 });

test('the rack, the break and who may move', () => {
  const s = newPool({ game: 'eight', seed: 1 }); assert.equal(s.phase, 'break'); assert.equal(play(s, 1, hit(1, 0)), null); assert.equal(play(s, 0, { t: 'next' }), null); assert.equal(play(s, 0, null), null); assert.equal(play(s, 0, { t: 'shot', shot: { ax: NaN, ay: 0, speed: 1 } }), null);
  assert.ok(!canPlace(s, 0, 0)); assert.ok(canPlace(s, -0.9, 0.3)); assert.equal(play(s, 0, hit(1, 0, 8000, { at: [100000, 0] })), null, 'the break is from behind the line');
  const b = go(s, hit(1, 0.002, 8200, { at: [-700000, 0] })); assert.equal(b.shots, 1); assert.ok(b.last!.breakShot); assert.notEqual(b.last!.foul, 'badBreak');
});
test('a soft break in 8-ball is the other player’s choice', () => {
  const s = go(newPool({ game: 'eight', seed: 1 }), hit(1, 0, 700)); assert.equal(s.last!.foul, 'badBreak'); assert.equal(s.turn, 1); assert.deepEqual(picks(s), ['play', 'rebreak', 'youBreak']);
  const a = go(s, { t: 'pick', pick: 'play' }); assert.deepEqual([a.turn, a.phase, a.hand], [1, 'shot', 'none']); const b = go(s, { t: 'pick', pick: 'rebreak' }); assert.deepEqual([b.turn, b.phase, b.breaker], [1, 'break', 1]); const c = go(s, { t: 'pick', pick: 'youBreak' }); assert.deepEqual([c.turn, c.phase], [0, 'break']); assert.equal(play(s, 1, hit(1, 0)), null); assert.equal(play(s, 1, { t: 'pick', pick: 'pass' }), null);
});
test('8-ball: the first ball called and made decides the groups', () => {
  const s = mid('eight', { 0: under, 10: hang, 3: far, 8: [0.9, 0.3] }); assert.ok(mustCall(s)); assert.deepEqual(targets(s), [3, 10]);
  const a = go(s, up(1800, { call: { ball: 10, pocket: SIDE } })); assert.deepEqual([a.last!.foul, a.last!.group, a.turn, a.solids, a.last!.again], [null, 'stripe', 0, 1, true]); assert.deepEqual(targets(a), [8], 'no stripes are left, so the 8 is next');
  const b = go(s, up(1800, { call: { ball: 10, pocket: 0 } })); assert.deepEqual([b.last!.missedCall, b.solids, b.turn], [true, null, 1], 'wrong pocket: the turn passes and the table stays open');
  const c = go(s, up(1800, { call: { ball: 10, pocket: SIDE }, safe: true })); assert.deepEqual([c.turn, c.solids, c.last!.foul], [1, null, null], 'a called safety passes the turn');
  const h = go({ ...s, calls: 'house' }, up()); assert.deepEqual([h.solids, h.turn], [1, 0], 'house rules: no call needed');
});
test('8-ball: your own balls first', () => {
  const s = mid('eight', { 0: under, 10: hang, 3: far, 8: [0.9, 0.3] }, { solids: 0 }), a = go(s, up(1800, { call: { ball: 10, pocket: SIDE } })); assert.deepEqual([a.last!.foul, a.turn, a.hand], ['wrongBall', 1, 'any']); assert.ok(!onTable(a.balls.find((b) => b.id === 10)!), 'it stays down');
  assert.equal(go(mid('eight', { 0: under, 8: hang, 3: far, 10: [0.9, 0.3] }), up(500)).last!.foul, 'wrongBall', 'the 8 may not be touched first on an open table');
});
test('8-ball: winning and losing on the 8', () => {
  const won = mid('eight', { 0: under, 8: hang, 10: far }, { solids: 0, race: 2 }), a = go(won, up(1800, { call: { ball: 8, pocket: SIDE } })); assert.deepEqual([a.last!.won, a.last!.how, a.phase, a.score[0]], [0, 'eight', 'rack', 1]);
  const n = go(a, { t: 'next' }); assert.deepEqual([n.phase, n.breaker, n.turn, n.rackNo, n.solids], ['break', 1, 1, 2, null]); assert.equal(n.balls.filter(onTable).length, 16);
  assert.equal(go({ ...won, race: 1 }, up(1800, { call: { ball: 8, pocket: SIDE } })).phase, 'over');
  const lost = (s: PoolState, m: PoolMove) => { const r = go(s, m).last!; return [r.won, r.how]; }; assert.deepEqual(lost(won, up(1800, { call: { ball: 8, pocket: 1 } })), [1, 'wrongPocket']); assert.deepEqual(lost(won, up()), [1, 'wrongPocket'], 'the 8 is always called');
  assert.deepEqual(lost(mid('eight', { 0: [0, -0.3], 8: hang, 3: [0, 0.38] }, { solids: 0 }), up(3000, { call: { ball: 3, pocket: SIDE } })), [1, 'earlyEight']);
  const follow = go(won, hit(0, 1, 3200, { call: { ball: 8, pocket: SIDE } }, { top: 420 })); assert.deepEqual([follow.last!.won, follow.last!.how], [1, 'eightFoul'], 'the cue ball followed it in');
});
test('fouls: scratch, no touch, no rail', () => {
  const s = mid('eight', { 0: [0, 0.3], 3: [0.8, -0.2], 10: [0.9, 0.3], 8: [-0.9, 0.4] }, { solids: 0 }), a = go(s, hit(0, 1, 1500)); assert.deepEqual([a.last!.foul, a.hand, a.turn], ['scratch', 'any', 1]); assert.equal(play(a, 1, hit(1, 0)), null, 'the cue ball has to be placed'); assert.ok(play(a, 1, hit(1, 0, 2000, { at: [-500000, 100000] })));
  assert.equal(go(s, hit(-1, 0, 700)).last!.foul, 'noTouch'); assert.equal(go(mid('eight', { 0: [0, 0], 3: [0.2, 0], 8: far }, { solids: 0 }), hit(1, 0, 350)).last!.foul, 'noRail'); assert.equal(go(mid('eight', { 0: [0.5, 0], 3: [0.7, 0], 8: far }, { solids: 0 }), hit(1, 0, 1500)).last!.foul, null);
});
test('a ball already on the cushion has to leave it to count', () => {
  const y = T.hy - R - 1e-5, s = mid('eight', { 0: [0.5, y - 0.2], 3: [0.5, y], 8: far }, { solids: 0 }); assert.equal(go(s, hit(0, 1, 260)).last!.foul, 'noRail'); assert.equal(go(s, hit(0, 1, 2600)).last!.foul, null, 'hard enough to cross the table');
});
test('behind the line after a foul on the break', () => {
  const s = mid('eight', { 0: [0, 0], 3: [-0.9, 0.2], 10: [0.5, 0.2], 8: far }, { hand: 'kitchen' }); assert.equal(play(s, 0, hit(1, 0, 2000, { at: [0, 0] })), null);
  assert.equal(go(s, hit(0, 1, 1500, { at: [-900000, -200000] })).last!.foul, 'kitchen'); const c = go(s, hit(1.2, 0.4, 2200, { at: [-700000, -200000] })); assert.equal(c.last!.foul, null);
});
test('9-ball: lowest first, any ball counts, the 9 wins', () => {
  const s = mid('nine', { 0: under, 2: hang, 5: far, 9: [0.9, 0.3] }, { race: 1 }); assert.deepEqual(targets(s), [2]); assert.ok(!mustCall(s)); const a = go(s, up()); assert.deepEqual([a.turn, a.last!.again, a.last!.foul], [0, true, null]);
  const combo = go(mid('nine', { 0: [0, -0.3], 2: [0, 0.38], 9: hang, 5: far }, { race: 1 }), up(2600)); assert.deepEqual([combo.phase, combo.winner, combo.last!.how], ['over', 0, 'nine']);
  const wrong = go(mid('nine', { 0: under, 9: hang, 2: far }), up()); assert.deepEqual([wrong.last!.foul, wrong.last!.spotted, wrong.turn], ['wrongBall', [9], 1]); assert.ok(onTable(wrong.balls.find((b) => b.id === 9)!));
});
test('9-ball: push out, and handing it back', () => {
  const s = mid('nine', { 0: [0, 0], 1: [0.9, 0.4], 9: far }, { canPush: true }), a = go(s, hit(0, 1, 300, { push: true })); assert.deepEqual([a.last!.foul, a.ask, a.turn, a.phase], [null, 'pushed', 1, 'ask']); assert.equal(go(a, { t: 'pick', pick: 'pass' }).turn, 0); assert.equal(go(a, { t: 'pick', pick: 'play' }).turn, 1); assert.ok(!go(a, { t: 'pick', pick: 'play' }).canPush);
  assert.equal(play({ ...s, canPush: false }, 0, hit(0, 1, 300, { push: true })), null); assert.equal(go(s, hit(0, 1, 300)).last!.foul, 'noTouch');
});
test('9-ball: three fouls in a row lose the rack, a fair shot clears them', () => {
  const s = mid('nine', { 0: [0, 0], 1: [0.7, 0], 9: far }, { fouls: [1, 0] }), a = go(s, hit(-1, 0, 600)); assert.deepEqual([a.last!.warned, a.fouls], [true, [2, 0]]); const b = go({ ...s, fouls: [2, 0] }, hit(-1, 0, 600)); assert.deepEqual([b.last!.won, b.last!.how], [1, 'threeFouls']); assert.deepEqual(go(s, hit(1, 0, 2500)).fouls, [0, 0]);
});
test('a rack that goes nowhere is started again', () => { const s = go(mid('eight', { 0: [0.5, 0], 3: [0.7, 0.1], 8: far }, { solids: 0, quiet: 39 }), hit(1, 0, 900)); assert.deepEqual([s.last!.stale, s.phase, s.balls.filter(onTable).length], [true, 'break', 16]); });
test('random play never breaks the book-keeping, and a match always replays the same', () => {
  let n = 11; const rnd = () => ((n = (n * 48271) % 2147483647) / 2147483647); let over = 0;
  for (let k = 0; k < 24; k++) {
    let s = newPool({ game: k % 2 ? 'nine' : 'eight', race: 1, seed: k }); const log: Array<[0 | 1, PoolMove]> = [], first = JSON.stringify(s);
    for (let i = 0; i < 260 && s.phase !== 'over'; i++) {
      let m: PoolMove; if (s.phase === 'ask') m = { t: 'pick', pick: picks(s)[Math.floor(rnd() * picks(s).length)] }; else { let at: [number, number] | undefined; if (s.hand !== 'none') for (let j = 0; j < 200 && !at; j++) { const x = Math.round((rnd() * 2 - 1) * 1.2e6), y = Math.round((rnd() * 2 - 1) * 0.6e6); if (canPlace(s, x / 1e6, y / 1e6)) at = [x, y]; } const id = targets(s)[Math.floor(rnd() * targets(s).length)], b = s.balls.find((q) => q.id === id)!, c = at ? { x: at[0] / 1e6, y: at[1] / 1e6 } : s.balls[0]; m = hit(b.x - c.x + (rnd() - 0.5) * 0.05, b.y - c.y + (rnd() - 0.5) * 0.05, s.phase === 'break' ? 8000 : 1500 + rnd() * 3000, { at, call: { ball: id, pocket: Math.floor(rnd() * 6) }, safe: rnd() < 0.05, push: s.canPush && rnd() < 0.3 }); }
      const seat = s.turn, before = s, r = play(s, seat, m, true); assert.ok(r); log.push([seat, m]); s = r.state; const l = s.last!; if (m.t !== 'shot') continue; const lost = l.won !== undefined;
      assert.ok(!l.foul || lost || s.phase === 'ask' || l.stale || s.turn !== seat, 'a foul never keeps the turn'); if (s.phase === 'shot') { const c = s.balls[0]; assert.ok(onTable(c) || s.hand !== 'none'); if (s.game === 'nine') assert.ok(onTable(s.balls.find((b) => b.id === 9)!)); if (s.game === 'eight') assert.ok(onTable(s.balls.find((b) => b.id === 8)!)); assert.ok(targets(s).length); } if (l.group) assert.ok(before.solids === null && l.down.some((d) => groupOf(d) === l.group));
    }
    if (s.phase === 'over') over++; let again = JSON.parse(first) as PoolState; for (const [seat, m] of log) again = play(again, seat, JSON.parse(JSON.stringify(m)))!.state; assert.equal(JSON.stringify(again), JSON.stringify(s));
  } assert.ok(over > 8, `${over} racks finished`);
});
test('the refereed-game shape', () => { const g = poolRules('nine', 1), s = g.initial(); assert.equal(g.seatToMove(s), 0); assert.equal(g.apply(s, 1, hit(1, 0)), null); assert.ok(g.apply(s, 0, hit(1, 0, 8000))); assert.equal(g.outcome(s), null); assert.equal(g.apply('nonsense', 0, hit(1, 0)), null); });
test('the report names the first ball and what went where', () => { const s = mid('eight', { 0: under, 10: hang, 8: far }), p = play(s, 0, up())!, r = report(p.from, p.sim!.contacts, p.sim!.balls); assert.deepEqual([r.first, r.down, r.where.get(10)], [10, [10], SIDE]); assert.ok(D > 0); });

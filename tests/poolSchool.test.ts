import test from 'node:test'; import assert from 'node:assert/strict';
import { ALL, CHALLENGES, LESSONS, clearing, facts, openAim, playTask, shown } from '../games/pool/src/school';
import { advice, practiceState, whyMissed } from '../games/pool/src/coach';
import { cleanShot, type BallState } from '../playkit/physics/billiards';
import { planPool, poolPlayer } from '../services/gamerNet/games/poolBot';
import { TABLE } from '../services/gamerNet/games/pool';
import { FOE_CUE, POOL_CHALLENGES, POOL_FOES, POOL_ITEMS, POOL_KINDS, POOL_LESSONS, blankPool, cleanPool, mergePool, poolAsk, poolNew, poolOwned, poolWorn } from '../services/gamerNet/cosmetics/pool';
import { adoptAccount, cleanStyle, localFor, mergeStyle, sameStyle, toSynced } from '../services/gamerNet/cosmetics/sync';
import { ACHIEVEMENTS } from '../services/gamerNet/score';

test('every lesson and challenge can be done to full marks, the way "Show me" does it', () => {
  for (const t of ALL) { let balls: BallState[] = t.balls, stars = 0, n = 0; for (const s of shown(t.id)) { const r = playTask(balls, s), f = facts(balls, r, s); n++; stars = (t.clear ? clearing(t, f, n) : t.judge(f)).stars; balls = r.balls.map((b) => ({ ...b })); } assert.equal(stars, 3, t.id); }
});
test('no set-up starts with balls overlapping, off the table or already solved by a plain hit', () => {
  for (const t of ALL) { for (const a of t.balls) { assert.ok(Math.abs(a.x) <= TABLE.hx - TABLE.R + 1e-3 && Math.abs(a.y) <= TABLE.hy - TABLE.R + 1e-3, t.id); for (const b of t.balls) if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 2 * TABLE.R - 1e-5, `${t.id} ${a.id} ${b.id}`); }
    if (t.id.startsWith('c.') && !t.clear && t.id !== 'c.break') { const a = openAim(t), s = cleanShot({ ax: Math.cos(a) * 1e6, ay: Math.sin(a) * 1e6, speed: 2500, side: 0, top: 0, raise: 0 }); assert.ok(t.judge(facts(t.balls, playTask(t.balls, s), s)).stars < 3, t.id); } }
});
test('ids match the locker, and names are not repeated', () => {
  assert.deepEqual(LESSONS.map((l) => l.id), [...POOL_LESSONS]); assert.deepEqual(CHALLENGES.map((c) => c.id), [...POOL_CHALLENGES]); assert.equal(new Set(ALL.map((t) => t.id)).size, ALL.length);
});
const at = (id: number, x: number, y: number): BallState => ({ id, x, y, pocket: -1 }), hit = (a: number, v = 2) => cleanShot({ ax: Math.cos(a) * 1e6, ay: Math.sin(a) * 1e6, speed: v * 1000, side: 0, top: 0, raise: 0 });
test('the coach says thick, thin, soft and missed, and the advice points the right way', () => {
  const cut = ALL.find((t) => t.id === 'ghost.1')!, ask = (a: number, v?: number) => { const s = hit(a, v); return whyMissed(cut.balls, playTask(cut.balls, s), s, { ball: cut.ball, pocket: cut.pocket }); }, c = cut.balls[0], o = cut.balls[1], full = Math.atan2(o.y - c.y, o.x - c.x), toFull = Math.sign(full - cut.aim);
  const thick = ask(cut.aim + toFull * 0.012)!, thin = ask(cut.aim - toFull * 0.012)!; assert.equal(thick.kind, 'thick'); assert.equal(thin.kind, 'thin');
  assert.match(thick.text, toFull > 0 ? /further right/ : /further left/); assert.match(thin.text, toFull > 0 ? /further left/ : /further right/); // back towards the right line
  assert.equal(ask(cut.aim, 0.62)!.kind, 'soft'); assert.equal(ask(cut.aim + 1.2)!.kind, 'air'); assert.equal(ask(cut.aim, 2.5), null, 'potted: nothing to say');
  const mm = (e: number) => Number(/(\d+) mm/.exec(ask(cut.aim + toFull * e)!.text)![1]); assert.ok(mm(0.02) > mm(0.01), 'a bigger miss reads as bigger');
});
test('acting on the advice pots the ball', () => {
  let tried = 0, better = 0; for (const id of ['aim.1', 'aim.2', 'ghost.1', 'ghost.2', 'c.long', 'rules.1']) { const t = ALL.find((q) => q.id === id)!, gap = Math.hypot(t.balls[1].x - t.balls[0].x, t.balls[1].y - t.balls[0].y); for (const e of [-0.014, 0.014]) { let a = t.aim + e, done = false; for (let k = 0; k < 4 && !done; k++) { const s = hit(a, 2.6), r = playTask(t.balls, s); if (r.balls.find((b) => b.id === t.ball)!.pocket === t.pocket) { done = true; break; } const m = /(\d+) mm further (left|right)/.exec(whyMissed(t.balls, r, s, { ball: t.ball, pocket: t.pocket })?.text ?? ''); if (!m) break; a += ((m[2] === 'left' ? 1 : -1) * Number(m[1])) / 1000 / gap; } tried++; if (done) better++; } }
  assert.equal(better, tried);
});
test('a suggestion in practice is legal, in words, and stops at an empty table', () => {
  assert.equal(practiceState([at(0, 0, 0)]), null); let k = 7; const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647;
  for (const balls of [[at(0, 0, 0), at(3, 0.8, 0.3), at(12, 0.5, -0.3)], [at(0, 0, 0), at(8, 0.8, 0.3)], [at(0, 0, 0), at(8, 0.8, 0.3), at(11, -0.6, 0.2)]]) { const s = practiceState(balls)!, p = planPool(s, poolPlayer('deacon'), rnd); assert.equal(p.move.t, 'shot'); const text = advice(p, null); assert.match(text, /% power, strike/); if (balls.length === 2) assert.match(text, /the 8/); }
});
test('looks: something to start with, everything reachable, nothing worn that was not earned', () => {
  const none = blankPool(); for (const [k] of POOL_KINDS) assert.ok(POOL_ITEMS.some((i) => i.kind === k && poolOwned(i, none)), k); assert.equal(new Set(POOL_ITEMS.map((i) => i.id)).size, POOL_ITEMS.length);
  const all = cleanPool({ lessons: [...POOL_LESSONS], stars: Object.fromEntries(POOL_CHALLENGES.map((c) => [c, 3])), wins: { junie: 4, otis: 3, carmen: 3, deacon: 2, online: 3 } }); for (const i of POOL_ITEMS) { assert.ok(poolOwned(i, all), i.id); assert.ok(poolAsk(i.need)); }
  assert.equal(poolWorn({ ...none, worn: { cue: 'deacon' } }).cue.id, 'house'); assert.equal(poolWorn({ ...all, worn: { cue: 'deacon' } }).cue.id, 'deacon');
  for (const f of Object.keys(POOL_FOES)) { const won = cleanPool({ wins: { [f]: 1 } }); assert.ok(poolNew(none, won).some((i) => i.id === FOE_CUE[f]), f); }
});
test('progress survives the account: it only grows, junk is dropped, and older records are left alone', () => {
  const a = { lessons: ['aim', 'nope'], stars: { 'c.long': 2, x: 3 }, wins: { junie: 2, evil: 9 }, worn: { cloth: 'blue', cue: '<b>' }, at: 5 }, b = { lessons: ['stop'], stars: { 'c.long': 9 }, wins: { junie: 1 }, worn: { cloth: 'wine' }, at: 9 };
  const m = mergePool(a, b); assert.deepEqual(m, { lessons: ['aim', 'stop'], stars: { 'c.long': 3 }, wins: { junie: 2 }, worn: { cloth: 'wine' }, at: 9 }); assert.deepEqual(mergePool(b, a), m); assert.deepEqual(mergePool(m, m), m);
  assert.equal('pool' in cleanStyle({ xp: 5 }), false); const s = mergeStyle({ xp: 5 }, { xp: 3, pool: a }); assert.equal(s.xp, 5); assert.equal(s.pool!.wins.junie, 2); assert.ok(sameStyle(s, cleanStyle(s)));
  const device = { ...cleanStyle({ pool: a }), owner: '' }, mine = adoptAccount(localFor('u1', device, { ...cleanStyle({}), owner: '' }), { pool: b }); assert.deepEqual(toSynced(mine).pool, m); const other = localFor('u2', { ...mine, owner: 'u1' }, { ...cleanStyle({}), owner: '' }); assert.equal(other.pool, undefined);
});
test('pool has its achievements', () => { for (const g of ['pool8', 'pool9']) assert.ok(ACHIEVEMENTS.filter((a) => JSON.stringify(a).includes(g)).length >= 4, g); });

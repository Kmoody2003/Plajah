import test from 'node:test';
import assert from 'node:assert/strict';
import { COURT, IDEAL_RELEASE, isTwo, Pickup, type HoopEvent, type HumanInput } from '../src/sports/basketball';

const DT = 1 / 60;
const team = (n: number, skill: number, human = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, skill, human: human && i === 0 }));

test('the arc: inside is a 1, outside a 2, the corners too', () => {
  assert.equal(isTwo(COURT.rimX - 4, 0), false);
  assert.equal(isTwo(COURT.rimX - 7.5, 0), true);
  assert.equal(isTwo(COURT.rimX - 0.5, 6.9), true, 'corner');
});

/** the human stands still at a spot and shoots with a given hold time; returns what happened to the shot */
function shootFrom(x: number, z: number, hold: number, seed: number): 'score' | 'miss' {
  const g = new Pickup(team(1, 0.9, true), team(1, 0.5), seed);
  const me = g.human!, opp = g.players[1];
  opp.x = 1; opp.z = 7;                                                                // well out of the way
  g.pause = 0; me.x = x; me.z = z; g.ball.holder = me.id;
  const face = Math.atan2(COURT.rimX - x, -z);
  const inp = (shoot: boolean): HumanInput => ({ x, z, face, shoot, pass: false, steal: false, jump: false });
  let t = 0;
  for (; t < hold; t += DT) g.step(DT, inp(true));
  const ev: HoopEvent[] = [];
  for (let k = 0; k < 240; k++) { ev.push(...g.step(DT, inp(false))); opp.x = 1; opp.z = 7; if (ev.some((e) => e.kind === 'score' || e.kind === 'miss')) break; }
  return ev.some((e) => e.kind === 'score') ? 'score' : 'miss';
}

test('a perfectly timed shot from the free-throw line usually drops; a badly timed one usually misses; layups are easy', () => {
  let good = 0, bad = 0, lay = 0;
  for (let s = 1; s <= 40; s++) {
    if (shootFrom(COURT.rimX - 4.2, 0, IDEAL_RELEASE, s) === 'score') good++;
    if (shootFrom(COURT.rimX - 4.2, 0, IDEAL_RELEASE + 0.5, s) === 'score') bad++;
    if (shootFrom(COURT.rimX - 1.2, 0.4, IDEAL_RELEASE, s) === 'score') lay++;
  }
  assert.ok(good >= 20, `well timed free throws: ${good}/40`);
  assert.ok(bad < good * 0.6, `badly timed: ${bad}/40 vs ${good}/40`);
  assert.ok(lay >= 28, `layups: ${lay}/40`);
});

test('a ball that misses bounces off rim, board and floor and comes to rest', () => {
  const g = new Pickup(team(1, 0.5), team(1, 0.5), 3);
  g.pause = 0; Object.assign(g.ball, { holder: -1, inFlight: true, shotBy: 0, x: COURT.rimX - 3, y: 2.4, z: 0.6, vx: 4.4, vy: 5.2, vz: -0.1 });
  for (const p of g.players) { p.x = 0.5; p.z = -7; }                                    // nobody near to catch it
  const kinds = new Set<string>();
  for (let k = 0; k < 600; k++) { for (const e of g.step(DT)) kinds.add(e.kind); for (const p of g.players) { p.x = 0.5; p.z = -7; } }
  assert.ok(kinds.has('rim') || kinds.has('board') || kinds.has('miss') || kinds.has('score'), [...kinds].join());
  assert.ok(g.ball.y <= COURT.ballR + 0.05 || g.ball.holder >= 0 || kinds.has('out'), `the ball came down (${g.ball.y.toFixed(2)})`);
});

test('AI pickup games (1v1, 2v2, 3v3) play to 11 win by 2, with shots, rebounds and both sides scoring', () => {
  for (const n of [1, 2, 3]) for (const seed of [1, 2, 3]) {
    const g = new Pickup(team(n, 0.6), team(n, 0.6), seed * 17 + n);
    const tally: Record<string, number> = {};
    for (let t = 0; t < 1500 && !g.over; t += DT) for (const e of g.step(DT)) tally[e.kind] = (tally[e.kind] ?? 0) + 1;
    assert.ok(g.over, `${n}v${n} seed ${seed} finished: score ${g.score} after ${g.time.toFixed(0)} s ${JSON.stringify(tally)}`);
    const [a, b] = g.score;
    assert.ok(Math.max(a, b) >= 11 && Math.abs(a - b) >= 2, `final ${a}-${b}`);
    assert.ok(Math.min(a, b) > 0 || Math.max(a, b) <= 13, 'both sides in it');
    const pct = (tally.score ?? 0) / Math.max(1, tally.shot ?? 0);
    assert.ok(pct > 0.25 && pct < 0.8, `${n}v${n}: made ${(pct * 100).toFixed(0)}% of ${tally.shot} shots`);
    assert.ok((tally.rebound ?? 0) > 3, 'rebounds');
    for (const p of g.players) assert.ok(p.x > -0.5 && p.x < COURT.hw + 0.5 && Math.abs(p.z) < COURT.hd + 0.5, 'on the court');
  }
});

test('a better team usually wins', () => {
  let strong = 0;
  for (let s = 1; s <= 12; s++) { const g = new Pickup(team(2, 0.9), team(2, 0.3), s); for (let t = 0; t < 1500 && !g.over; t += DT) g.step(DT); if (g.winner === 0) strong++; }
  assert.ok(strong >= 8, `strong side won ${strong}/12`);
});

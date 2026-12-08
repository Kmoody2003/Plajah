// Hearts on the Gamer Network: passing, first-trick rules, broken hearts, scoring, the moon, hidden views, full games.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../services/gamerNet/games/hearts';
import { GAMES } from '../services/gamerNet/registry';

const st = (s: string) => JSON.parse(s) as H.HeartsState;

test('registry: Hearts is a table game with a hidden view', () => {
  assert.ok(GAMES.hearts?.viewFor);
});

test('deal: 13 each, first hand passes left, seeded deals repeat', () => {
  const a = st(H.initial(42)), b = st(H.initial(42));
  assert.deepEqual(a.hands, b.hands);
  assert.equal(a.pass, 'left'); assert.equal(a.phase, 'pass');
  assert.ok(a.hands.every(h => h.length === 13));
  assert.equal(new Set(a.hands.flat()).size, 52);
});

test('passing: 3 distinct own cards; cards move the right way; 2♣ holder leads', () => {
  let s = H.initial(7);
  const t0 = st(s);
  assert.equal(H.apply(s, 0, { pass: t0.hands[0].slice(0, 2) }), null, 'needs 3');
  assert.equal(H.apply(s, 0, { pass: [t0.hands[0][0], t0.hands[0][0], t0.hands[0][1]] }), null, 'distinct');
  assert.equal(H.apply(s, 0, { pass: t0.hands[1].slice(0, 3) }), null, 'own cards');
  assert.equal(H.apply(s, 1, { pass: t0.hands[1].slice(0, 3) }), null, 'not your turn');
  const mine = t0.hands[0].slice(0, 3);
  s = H.apply(s, 0, { pass: mine })!;
  s = H.apply(s, 1, { pass: st(s).hands[1].slice(0, 3) })!;
  const t = st(s);
  assert.equal(t.phase, 'play');
  for (const c of mine) assert.ok(t.hands[1].includes(c), 'left of position 0 is position 1');
  assert.ok(t.hands.every(h => h.length === 13));
  assert.ok(t.trick.length > 0 ? t.trick[0].c === '2C' : t.hands[t.turn].includes('2C'));
});

test('pass direction rotates left, right, across, hold', () => {
  assert.deepEqual(['left', 'right', 'across', 'hold'].map(d => H.passTarget(0, d as H.PassDir)), [1, 3, 2, 0]);
});

test('legal cards: 2♣ opens, no points on the first trick, hearts must be broken to lead', () => {
  assert.deepEqual(H.legalCards(['2C', '9C', 'AH'], [], true, false), ['2C']);
  assert.deepEqual(H.legalCards(['QS', 'AH', 'JD'], [{ p: 0, c: '2C' }], true, false), ['JD']);
  assert.deepEqual(H.legalCards(['QS', 'AH'], [{ p: 0, c: '2C' }], true, false).sort(), ['AH', 'QS'], 'only points left');
  assert.deepEqual(H.legalCards(['2H', '5C'], [], false, false), ['5C']);
  assert.deepEqual(H.legalCards(['2H', '5H'], [], false, false).sort(), ['2H', '5H'], 'only hearts');
  assert.deepEqual(H.legalCards(['2H', '5C'], [], false, true).sort(), ['2H', '5C']);
  assert.deepEqual(H.legalCards(['2D', '5C', 'KD'], [{ p: 0, c: '9D' }], false, false).sort(), ['2D', 'KD']);
});

test('scoring and shooting the moon', () => {
  assert.equal(H.trickPoints(['QS', '2H', '3H', '4C']), 15);
  const t = st(H.initial(3));
  const base: H.HeartsState = { ...t, phase: 'play', hands: [['AS'], ['2S'], ['3S'], ['4S']], trick: [], turn: 0, trickNo: 12, taken: [25, 0, 0, 0], broken: true };
  // Position 0 wins the last trick holding 25 points already: +1 heart? none in trick, so no moon (25).
  const last = (x: H.HeartsState, c0: string, c1: string) => H.apply(H.apply(JSON.stringify(x), 0, { play: c0 })!, 1, { play: c1 })!;
  let n = last(base, 'AS', '2S');
  assert.deepEqual(st(n).lastHand?.points, [25, 0, 0, 0]);
  const moon: H.HeartsState = { ...base, hands: [['AH'], ['2S'], ['3S'], ['4S']], taken: [25, 0, 0, 0] };
  n = last({ ...moon, hands: [['AH'], ['2H'], ['3S'], ['4S']], taken: [24, 0, 0, 0] }, 'AH', '2H');
  assert.equal(st(n).lastHand?.moon, 0);
  assert.deepEqual(st(n).lastHand?.points, [0, 26, 26, 26]);
});

test('game ends at 100: the lower human wins, equal is a draw', () => {
  const t = st(H.initial(9));
  const end = (scores: number[]) => { const s: H.HeartsState = { ...t, phase: 'play', hands: [['AS'], ['2S'], ['3S'], ['4S']], trick: [], turn: 0, trickNo: 12, taken: [0, 0, 0, 0], scores, broken: true }; return H.outcome(H.apply(H.apply(JSON.stringify(s), 0, { play: 'AS' })!, 1, { play: '2S' })!); };
  assert.deepEqual(end([40, 90, 100, 10]), { winnerSeat: 0, draw: false, detail: { scores: [40, 90, 100, 10] } });
  assert.equal(end([90, 40, 100, 10])?.winnerSeat, 1);
  assert.equal(end([50, 50, 100, 10])?.draw, true);
  assert.equal(end([50, 40, 60, 10]), null, 'nobody at 100 yet');
});

test('viewFor hides the seed, other hands, and other players\' passes', () => {
  const s = H.initial(11);
  const v = JSON.parse(H.viewFor(s, 0));
  assert.equal(v.rs, undefined);
  assert.equal(v.hands[1].length, 0); assert.equal(v.counts[1], 13);
  assert.equal(v.hands[0].length, 13);
});

test('CPU-vs-CPU games always finish, every move legal, points conserved per hand', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let s = H.initial(seed), moves = 0;
    while (!H.outcome(s) && moves < 3000) {
      const seat = H.seatToMove(s);
      const n = H.apply(s, seat, H.botMove(H.viewFor(s, seat), seat));
      assert.ok(n, `seed ${seed}: bot move legal`); s = n!; moves++;
      const t = st(s);
      if (t.lastHand && t.lastHand.moon === null) assert.equal(t.lastHand.points.reduce((a, b) => a + b, 0), 26);
    }
    const o = H.outcome(s);
    assert.ok(o, `seed ${seed} finished`);
    assert.ok(st(s).scores.some(x => x >= 100));
  }
});

test('coach tips in passing and play', () => {
  const s = H.initial(5);
  assert.match(H.coachTip(H.viewFor(s, 0), 0), /Pass/);
});

// Gamer Network: Tunk and heads-up Texas Hold'em — rules, hidden views, scoring, the hand evaluator, coach tips
// and full CPU-vs-CPU games.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as tunk from '../services/gamerNet/games/tunk';
import * as holdem from '../services/gamerNet/games/holdem';
import { tableGame } from '../services/gamerNet/games/table';
import { GAMES } from '../services/gamerNet/registry';

type TS = tunk.TunkState;
type HS = holdem.HoldemState;
const J = (s: string) => JSON.parse(s);

/** A hand-built Tunk spot: seat 0 to move in `phase`, everything else overridable. */
function tunkSpot(over: Partial<TS>): string {
  const base = J(tunk.initial(7)) as TS;
  const t: TS = { ...base, log: [], turn: 0, phase: 'start', drewDiscard: null, tunker: null, locked: [false, false], spreads: [], scores: [0, 0], ...over };
  return JSON.stringify(t);
}

// ── registry ─────────────────────────────────────────────────────────────────────────
test('registry: Tunk and Texas Hold\'em are table games with hidden views', () => {
  const tk = tableGame('tunk')!, he = tableGame('holdem')!;
  assert.equal(tk.title, 'Tunk'); assert.equal(tk.blurb, 'Draw, spread, hit, tunk · first to 100'); assert.equal(tk.partnered, false);
  assert.equal(he.title, "Texas Hold'em"); assert.equal(he.blurb, 'Heads-up no-limit · play chips only'); assert.equal(he.partnered, false);
  assert.ok(GAMES.tunk?.viewFor && GAMES.holdem?.viewFor);
});

// ── Tunk ─────────────────────────────────────────────────────────────────────────────
test('tunk: deal is 7 + 7 + 1 up + 37 stock; non-dealer opens; values', () => {
  const t = J(tunk.initial(3)) as TS;
  assert.equal(t.hands[0].length, 7); assert.equal(t.hands[1].length, 7);
  assert.equal(t.discard.length, 1); assert.equal(t.stock.length, 37);
  assert.equal(new Set([...t.hands.flat(), ...t.discard, ...t.stock]).size, 52);
  assert.equal(t.turn, 1 - t.dealer);
  assert.equal(tunk.cardValue('AS'), 1); assert.equal(tunk.cardValue('7H'), 7); assert.equal(tunk.cardValue('TD'), 10); assert.equal(tunk.cardValue('KC'), 10);
});

test('tunk: illegal moves are rejected (wrong seat, wrong phase, bad cards)', () => {
  const s = tunkSpot({ hands: [['2H', '3H', '4H', '9C', 'KD', 'KS', '5C'], ['AS', 'AD', '7C', '8C', 'QH', 'JH', '6D']] });
  assert.equal(tunk.apply(s, 1, { draw: 'stock' }), null, 'not your turn');
  assert.equal(tunk.apply(s, 0, { discard: '9C' }), null, 'must draw first');
  assert.equal(tunk.apply(s, 0, { spread: ['2H', '3H', '4H'] }), null, 'cannot spread before drawing');
  assert.equal(tunk.apply(s, 0, { draw: 'nowhere' }), null);
  assert.equal(tunk.apply(s, 0, 'junk'), null);
  const m = tunk.apply(s, 0, { draw: 'stock' })!; assert.ok(m);
  assert.equal(tunk.apply(m, 0, { draw: 'stock' }), null, 'one draw per turn');
  assert.equal(tunk.apply(m, 0, { tunk: true }), null, 'tunk only at the start');
  assert.equal(tunk.apply(m, 0, { discard: 'AS' }), null, 'not in your hand');
  assert.equal(tunk.apply(m, 0, { spread: ['KD', 'KS'] }), null, 'two cards is not a spread');
  assert.equal(tunk.apply(m, 0, { spread: ['2H', '3H', '9C'] }), null, 'not a run');
  assert.equal(tunk.apply(m, 0, { spread: ['2H', '3H', '5C'] }), null, 'mixed suits');
  assert.equal(tunk.apply(m, 0, { hit: { card: '9C', spread: 0 } }), null, 'no such spread');
});

test('tunk: spreads and hits — sets, runs, ace low only', () => {
  assert.equal(tunk.spreadKind(['AS', '2S', '3S']), 'run', 'A-2-3');
  assert.equal(tunk.spreadKind(['QS', 'KS', 'AS']), null, 'Q-K-A wraps — not allowed');
  assert.equal(tunk.spreadKind(['7S', '7H', '7D']), 'set');
  assert.equal(tunk.spreadKind(['7S', '7H']), null);
  assert.equal(tunk.spreadKind(['5D', '6D', '8D']), null, 'gap');
  assert.equal(tunk.spreadKind(['TD', 'JD', 'QD', 'KD']), 'run');
  const run: tunk.Spread = { owner: 0, kind: 'run', cards: ['2C', '3C', '4C'] };
  assert.ok(tunk.canHit(run, 'AC')); assert.ok(tunk.canHit(run, '5C'));
  assert.ok(!tunk.canHit(run, '6C')); assert.ok(!tunk.canHit(run, '5H'));
  const top: tunk.Spread = { owner: 0, kind: 'run', cards: ['JC', 'QC', 'KC'] };
  assert.ok(!tunk.canHit(top, 'AC'), 'no ace above the king');
  const set: tunk.Spread = { owner: 1, kind: 'set', cards: ['9S', '9H', '9D'] };
  assert.ok(tunk.canHit(set, '9C')); assert.ok(!tunk.canHit(set, '8C'));

  // Through apply: spread, hit an opponent spread (locks them), discard.
  let s = tunkSpot({
    hands: [['AH', '2H', '3H', '9C', 'KD', 'QS', '5C'], ['7S', '7D', '8C', 'JH', 'TH', '6D', '4S']],
    spreads: [{ owner: 1, kind: 'set', cards: ['9S', '9H', '9D'] }],
    stock: ['2D', '3D', '4D', '5D', '6S'], discard: ['8H'],
  });
  s = tunk.apply(s, 0, { draw: 'stock' })!;
  s = tunk.apply(s, 0, { spread: ['3H', 'AH', '2H'] })!; assert.ok(s);
  let t = J(s) as TS;
  assert.deepEqual(t.spreads[1], { owner: 0, kind: 'run', cards: ['AH', '2H', '3H'] }, 'sorted run');
  assert.equal(tunk.apply(s, 0, { hit: { card: '5C', spread: 0 } }), null, '5♣ does not fit 9s');
  s = tunk.apply(s, 0, { hit: { card: '9C', spread: 0 } })!; assert.ok(s);
  t = J(s) as TS;
  assert.deepEqual(t.locked, [false, true], 'hitting their spread locks them');
  s = tunk.apply(s, 0, { discard: 'KD' })!;
  t = J(s) as TS;
  assert.equal(t.turn, 1); assert.equal(t.phase, 'start');
  assert.equal(tunk.apply(s, 1, { tunk: true }), null, 'locked: cannot tunk');
  s = tunk.apply(s, 1, { draw: 'discard' })!;
  t = J(s) as TS; assert.equal(t.drewDiscard, 'KD');
  assert.equal(tunk.apply(s, 1, { discard: 'KD' }), null, 'cannot throw back the card you took');
  s = tunk.apply(s, 1, { discard: 'JH' })!;
  t = J(s) as TS;
  assert.deepEqual(t.locked, [false, false], 'the lock lasts one turn');
});

test('tunk: the taken discard may be thrown back when it is your only card', () => {
  let s = tunkSpot({ phase: 'main', hands: [['KD'], ['2C', '3C', '9H']], drewDiscard: 'KD', discard: ['5S'] });
  const before = J(s) as TS;
  s = tunk.apply(s, 0, { discard: 'KD' })!;
  assert.ok(s);
  const t = J(s) as TS;
  assert.equal(t.lastRound!.why, 'out'); assert.equal(t.lastRound!.winner, 0);
  assert.equal(t.lastRound!.points, 14 * 2, 'going out doubles the loser\'s total');
  assert.equal(t.scores[0], 28); assert.equal(t.roundNo, before.roundNo + 1, 'next round dealt');
  assert.equal(t.dealer, 1 - before.dealer, 'deal alternates');
});

test('tunk: going out by spreading scores double at once', () => {
  const s = tunkSpot({ phase: 'main', hands: [['4S', '5S', '6S'], ['KC', 'QC', '3D']] });
  const t = J(tunk.apply(s, 0, { spread: ['4S', '5S', '6S'] })!) as TS;
  assert.equal(t.lastRound!.why, 'out'); assert.equal(t.lastRound!.double, true);
  assert.equal(t.scores[0], 23 * 2);
  assert.deepEqual(t.lastRound!.hands[1], ['KC', 'QC', '3D'], 'both hands shown');
});

test('tunk: tunk resolution — lowest wins, ties go to the non-tunker, the other player gets one last turn', () => {
  // Seat 0 tunks with 4 against 20; seat 1 draws a card and discards — still higher.
  let s = tunkSpot({ hands: [['AS', '3D'], ['KC', 'QC']], stock: ['9H', '8D', '2C'], discard: ['5S'] });
  s = tunk.apply(s, 0, { tunk: true })!; assert.ok(s);
  let t = J(s) as TS;
  assert.equal(t.tunker, 0); assert.equal(t.turn, 1);
  assert.equal(tunk.apply(s, 1, { tunk: true }), null, 'only one tunk');
  s = tunk.apply(s, 1, { draw: 'stock' })!;
  s = tunk.apply(s, 1, { discard: 'KC' })!;
  t = J(s) as TS;
  assert.equal(t.lastRound!.why, 'tunk'); assert.equal(t.lastRound!.winner, 0);
  assert.deepEqual(t.lastRound!.totals, [4, 19]);
  assert.equal(t.scores[0], 19, 'tunker scores the other hand, single points');

  // The other player can still win on the last turn by getting lower than the tunker.
  s = tunkSpot({ hands: [['5S', '4D'], ['AC', '2C', 'KD']], stock: ['3H'], discard: ['9S'] });
  s = tunk.apply(s, 0, { tunk: true })!;
  s = tunk.apply(s, 1, { draw: 'stock' })!;
  s = tunk.apply(s, 1, { discard: 'KD' })!;
  t = J(s) as TS;
  assert.deepEqual(t.lastRound!.totals, [9, 6]);
  assert.equal(t.lastRound!.winner, 1); assert.equal(t.lastRound!.points, 9);
});

test('tunk: a tied tunk goes to the non-tunker', () => {
  // Tunker 0 holds 5. Seat 1 holds 4♣ A♣ (5) after its last turn: draw the 9♥, discard it.
  let s = tunkSpot({ hands: [['2S', '3D'], ['4C', 'AC']], stock: ['9H'], discard: ['5S'] });
  s = tunk.apply(s, 0, { tunk: true })!;
  s = tunk.apply(s, 1, { draw: 'stock' })!;
  s = tunk.apply(s, 1, { discard: '9H' })!;
  const t = J(s) as TS;
  assert.deepEqual(t.lastRound!.totals, [5, 5]);
  assert.equal(t.lastRound!.winner, 1, 'tie → non-tunker');
  assert.equal(t.lastRound!.points, 5);
  assert.equal(t.scores[1], 5);
});

test('tunk: locked player cannot tunk; can tunk again the turn after', () => {
  const s = tunkSpot({ hands: [['AS', '2D'], ['KC', 'QC', 'JD']], locked: [true, false] });
  assert.equal(tunk.apply(s, 0, { tunk: true }), null);
  const ok = tunkSpot({ hands: [['AS', '2D'], ['KC', 'QC', 'JD']], locked: [false, true] });
  assert.ok(tunk.apply(ok, 0, { tunk: true }));
});

test('tunk: the stock running out ends the round — lower hand wins, a tie scores nothing', () => {
  let s = tunkSpot({ hands: [['AS', '2D', '9C'], ['KC', 'QC', 'JD']], stock: [], discard: ['5S'] });
  let t = J(tunk.apply(s, 0, { draw: 'stock' })!) as TS;
  assert.equal(t.lastRound!.why, 'stock'); assert.equal(t.lastRound!.winner, 0); assert.equal(t.scores[0], 30);
  s = tunkSpot({ hands: [['AS', '2D', '9C'], ['AC', '2H', '9D']], stock: [], discard: ['5S'], scores: [10, 20] });
  t = J(tunk.apply(s, 0, { draw: 'stock' })!) as TS;
  assert.equal(t.lastRound!.winner, null); assert.deepEqual(t.scores, [10, 20]);
});

test('tunk: first to 100 wins the match', () => {
  const s = tunkSpot({ phase: 'main', hands: [['4S', '5S', '6S'], ['KC', 'QC', '3D']], scores: [60, 90] });
  const n = tunk.apply(s, 0, { spread: ['4S', '5S', '6S'] })!;
  assert.deepEqual(tunk.outcome(n), { winnerSeat: 0, draw: false, detail: { scores: [106, 90] } });
  assert.equal(tunk.apply(n, 1, { draw: 'stock' }), null, 'match over');
});

test('tunk: viewFor hides the other hand, the stock and the seed', () => {
  const s = tunk.initial(11);
  const v = J(tunk.viewFor(s, 0));
  assert.equal(v.rs, undefined); assert.deepEqual(v.stock, []); assert.equal(v.stockCount, 37);
  assert.equal(v.hands[0].length, 7); assert.deepEqual(v.hands[1], []); assert.deepEqual(v.counts, [7, 7]);
  const sp = J(tunk.viewFor(s, -1)); assert.ok(sp.hands.every((h: string[]) => h.length === 0));
});

test('tunk: coach tips read the spot', () => {
  const low = tunkSpot({ hands: [['AS', '2D', '3C'], ['KC', 'QC', 'JD']] });
  assert.match(tunk.coachTip(tunk.viewFor(low, 0), 0), /only 6 — that's low enough to tunk/);
  const take = tunkSpot({ hands: [['7S', '7D', 'KC', 'QH', '9C', '2D', '4S'], ['KS']], discard: ['7H'] });
  assert.match(tunk.coachTip(tunk.viewFor(take, 0), 0), /7♥ on the discard pile completes your 7s — take it/);
  const dump = tunkSpot({ phase: 'main', hands: [['KS', '2D', '3C', '7H'], ['KC']], discard: ['9H'] });
  assert.match(tunk.coachTip(tunk.viewFor(dump, 0), 0), /Discard your K♠: it's 10 points and doesn't fit a spread/);
  const locked = tunkSpot({ hands: [['AS', '2D', '3C'], ['KC']], locked: [true, false] });
  assert.match(tunk.coachTip(tunk.viewFor(locked, 0), 0), /locked/);
});

test('tunk: CPU-vs-CPU games finish with a winner, every bot move is legal', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let s = tunk.initial(seed); let guard = 0;
    while (!tunk.outcome(s) && guard++ < 5000) {
      const seat = tunk.seatToMove(s);
      assert.equal(tunk.apply(s, (1 - seat) as 0 | 1, tunk.botMove(tunk.viewFor(s, 1 - seat), 1 - seat)), null, 'out of turn');
      const n = tunk.apply(s, seat, tunk.botMove(tunk.viewFor(s, seat), seat));
      assert.ok(n, `legal move at ${guard}: ${JSON.stringify(tunk.botMove(tunk.viewFor(s, seat), seat))}`); s = n!;
      assert.ok(tunk.coachTip(tunk.viewFor(s, 0), 0).length > 0);
    }
    const o = tunk.outcome(s); assert.ok(o, `seed ${seed} finished`);
    assert.ok(o!.winnerSeat === 0 || o!.winnerSeat === 1);
    const t = J(s) as TS; assert.ok(Math.max(...t.scores) >= 100);
  }
});

// ── Hold'em: evaluator ───────────────────────────────────────────────────────────────
test('holdem: every hand rank, wheel, royal, best five of seven', () => {
  const cases: [string[], number, string][] = [
    [['AS', 'KD', '9C', '7H', '4S', '3D', '2C'], 0, 'High card'],
    [['AS', 'AD', '9C', '7H', '4S', '3D', 'JC'], 1, 'Pair'],
    [['AS', 'AD', '9C', '9H', '4S', '3D', 'JC'], 2, 'Two pair'],
    [['AS', 'AD', 'AC', '9H', '4S', '3D', 'JC'], 3, 'Three of a kind'],
    [['5S', '6D', '7C', '8H', '9S', 'KD', 'KC'], 4, 'Straight'],
    [['AS', '2D', '3C', '4H', '5S', 'KD', 'QC'], 4, 'Straight'],
    [['AH', '9H', '7H', '4H', '2H', 'KD', 'KC'], 5, 'Flush'],
    [['AS', 'AD', 'AC', '9H', '9S', '3D', 'JC'], 6, 'Full house'],
    [['AS', 'AD', 'AC', 'AH', '9S', '3D', 'JC'], 7, 'Four of a kind'],
    [['5H', '6H', '7H', '8H', '9H', 'KD', 'KC'], 8, 'Straight flush'],
    [['TS', 'JS', 'QS', 'KS', 'AS', '2D', '3C'], 8, 'Royal flush'],
  ];
  for (const [cs, rank, name] of cases) {
    const h = holdem.bestHand(cs);
    assert.equal(h.rank, rank, cs.join(' ')); assert.equal(h.name, name); assert.equal(h.cards.length, 5);
  }
  const wheel = holdem.bestHand(['AS', '2D', '3C', '4H', '5S', 'KD', 'QC']);
  assert.deepEqual(wheel.score, [4, 5], 'wheel is five-high');
  assert.ok(holdem.compareHands(['2S', '3D', '4C', '5H', '6S'], wheel) > 0, '6-high straight beats the wheel');
  assert.ok(holdem.compareHands(['TS', 'JD', 'QC', 'KH', 'AS'], ['9S', 'TD', 'JC', 'QH', 'KS']) > 0, 'broadway beats king-high');
  const sfw = holdem.bestHand(['AH', '2H', '3H', '4H', '5H', 'KD', 'QC']);
  assert.equal(sfw.name, 'Straight flush'); assert.deepEqual(sfw.score, [8, 5]);
  // Seven-card: a flush hidden among a straight picks the flush.
  assert.equal(holdem.bestHand(['4H', '5H', '6C', '7H', '8D', 'KH', '2H']).rank, 5);
});

test('holdem: kickers and ties', () => {
  // Same pair, better kicker.
  assert.ok(holdem.compareHands(['AS', 'AD', 'KC', '7H', '4S'], ['AH', 'AC', 'QC', '7D', '4D']) > 0);
  // Same two pair, kicker decides.
  assert.ok(holdem.compareHands(['KS', 'KD', '5C', '5H', 'QS'], ['KH', 'KC', '5D', '5S', 'JS']) > 0);
  // Higher two pair beats lower regardless of kicker.
  assert.ok(holdem.compareHands(['KS', 'KD', '6C', '6H', '2S'], ['KH', 'KC', '5D', '5S', 'AS']) > 0);
  // Full house: trips first.
  assert.ok(holdem.compareHands(['3S', '3D', '3C', '2H', '2S'], ['2D', '2C', '2S', 'AH', 'AS']) > 0);
  // Flush compares card by card.
  assert.ok(holdem.compareHands(['AH', 'JH', '9H', '4H', '2H'], ['AD', 'JD', '8D', '7D', '6D']) > 0);
  // Quads kicker.
  assert.ok(holdem.compareHands(['9S', '9D', '9C', '9H', 'KS'], ['9S', '9D', '9C', '9H', 'QS']) > 0);
  // Board plays: a tie.
  const board = ['AS', 'KS', 'QD', 'JC', 'TH'];
  assert.equal(holdem.compareHands([...board, '2C', '3D'], [...board, '4C', '5D']), 0);
  // High card down to the fifth card.
  assert.ok(holdem.compareHands(['AS', 'KD', '9C', '7H', '4S'], ['AH', 'KC', '9D', '7S', '3S']) > 0);
});

// ── Hold'em: table ───────────────────────────────────────────────────────────────────
function holdemSpot(over: Partial<HS>): string {
  const base = J(holdem.initial(5)) as HS;
  return JSON.stringify({ ...base, log: [], ...over });
}

test('holdem: blinds posted, button acts first pre-flop, chips only', () => {
  const t = J(holdem.initial(9)) as HS;
  assert.equal(t.button, 0); assert.equal(t.turn, 0);
  assert.deepEqual(t.bets, [10, 20]); assert.deepEqual(t.stacks, [990, 980]);
  assert.equal(t.hands[0].length, 2); assert.equal(t.deck.length, 48);
  assert.deepEqual(holdem.blindsFor(1), { level: 0, sb: 10, bb: 20 });
  assert.deepEqual(holdem.blindsFor(11), { level: 1, sb: 20, bb: 40 });
  assert.deepEqual(holdem.blindsFor(21), { level: 2, sb: 40, bb: 80 });
  assert.equal(holdem.handsUntilRaise(1), 10); assert.equal(holdem.handsUntilRaise(10), 1);
});

test('holdem: illegal actions and raise sizes are rejected', () => {
  const s = holdem.initial(9); // button 0 (SB 10) to act, BB 20
  assert.equal(holdem.apply(s, 1, { act: 'call' }), null, 'wrong seat');
  assert.equal(holdem.apply(s, 0, { act: 'check' }), null, 'cannot check facing the big blind');
  assert.equal(holdem.apply(s, 0, { act: 'bet', to: 60 }), null, 'there is already a bet: raise, not bet');
  assert.equal(holdem.apply(s, 0, { act: 'raise', to: 30 }), null, 'min raise is to 40');
  assert.equal(holdem.apply(s, 0, { act: 'raise', to: 1001 }), null, 'more than the stack');
  assert.equal(holdem.apply(s, 0, { act: 'raise', to: 45.5 }), null, 'whole chips');
  assert.equal(holdem.apply(s, 0, { act: 'shove' }), null);
  let n = holdem.apply(s, 0, { act: 'raise', to: 40 })!; assert.ok(n, 'min raise ok');
  // BB re-raise must be at least another 20 (to 60).
  assert.equal(holdem.apply(n, 1, { act: 'raise', to: 50 }), null);
  n = holdem.apply(n, 1, { act: 'raise', to: 100 })!; assert.ok(n);
  // Raise increment is now 60: next min-raise is to 160.
  assert.equal(holdem.apply(n, 0, { act: 'raise', to: 150 }), null);
  assert.ok(holdem.apply(n, 0, { act: 'raise', to: 160 }));
  // Post-flop: min bet is the big blind.
  let f = holdem.apply(n, 0, { act: 'call' })!;
  const ft = J(f) as HS;
  assert.equal(ft.street, 'flop'); assert.equal(ft.board.length, 3); assert.equal(ft.turn, 1, 'big blind acts first after the flop');
  assert.equal(holdem.apply(f, 1, { act: 'raise', to: 40 }), null, 'nothing to raise');
  assert.equal(holdem.apply(f, 1, { act: 'bet', to: 10 }), null, 'below the big blind');
  f = holdem.apply(f, 1, { act: 'bet', to: 20 })!; assert.ok(f);
});

test('holdem: limp, big blind option, checks through to showdown', () => {
  let s = holdem.initial(21);
  s = holdem.apply(s, 0, { act: 'call' })!;
  let t = J(s) as HS; assert.equal(t.street, 'pre'); assert.equal(t.turn, 1, 'BB gets the option');
  s = holdem.apply(s, 1, { act: 'check' })!;
  t = J(s) as HS; assert.equal(t.street, 'flop');
  for (const st of ['flop', 'turn', 'river']) {
    t = J(s) as HS; assert.equal(t.street, st);
    s = holdem.apply(s, 1, { act: 'check' })!; s = holdem.apply(s, 0, { act: 'check' })!;
  }
  t = J(s) as HS;
  assert.equal(t.handNo, 2); assert.equal(t.button, 1, 'button moves');
  const lh = t.lastHand!;
  assert.equal(lh.ended, 'showdown'); assert.equal(lh.pot, 40); assert.equal(lh.board.length, 5);
  assert.ok(lh.hands && lh.names);
  assert.equal(lh.won[0] + lh.won[1], 40);
});

test('holdem: fold gives the pot; all-in and call runs the board out; uncalled chips come back', () => {
  let s = holdem.initial(31);
  let t = J(holdem.apply(s, 0, { act: 'fold' })!) as HS;
  assert.deepEqual(t.lastHand!.winners, [1]); assert.equal(t.lastHand!.pot, 30); assert.equal(t.lastHand!.hands, null);
  assert.equal(t.stacks[0] + t.stacks[1] + t.contrib[0] + t.contrib[1], 2000, 'chips are conserved');

  // Uneven stacks: seat 0 shoves 1500, seat 1 has 500 and calls all-in — 1000 goes back.
  s = holdemSpot({ stacks: [1490, 480], bets: [10, 20], contrib: [10, 20], turn: 0, button: 0, street: 'pre', board: [], acted: [false, false], lastRaise: 20 });
  s = holdem.apply(s, 0, { act: 'allin' })!;
  t = J(s) as HS; assert.equal(t.bets[0], 1500);
  s = holdem.apply(s, 1, { act: 'call' })!;
  t = J(s) as HS;
  assert.equal(t.lastHand!.ended, 'showdown'); assert.equal(t.lastHand!.board.length, 5);
  assert.equal(t.lastHand!.pot, 1000, 'only matched chips play');
  assert.equal(t.stacks[0] + t.stacks[1] + t.contrib[0] + t.contrib[1], 2000);
});

test('holdem: an all-in below the minimum raise is allowed', () => {
  // Seat 0 raised to 60 (increment 40). Seat 1 has 15 behind its 20 blind: all-in to 35 is below a call even.
  const s = holdemSpot({ stacks: [940, 15], bets: [60, 20], contrib: [60, 20], turn: 1, button: 0, street: 'pre', board: [], acted: [true, false], lastRaise: 40 });
  assert.equal(holdem.apply(s, 1, { act: 'raise', to: 35 }), null, 'not a legal raise size');
  const n = holdem.apply(s, 1, { act: 'allin' })!; assert.ok(n, 'all-in for less is fine');
  const t = J(n) as HS;
  assert.equal(t.lastHand?.ended, 'showdown', 'an all-in call for less ends the betting');
});

test('holdem: split pots, odd chip to the out-of-position player', () => {
  const board = ['AS', 'KS', 'QD', 'JC', 'TH'];
  // River, button 0, both check → board plays. Pot 41 (odd).
  const s = holdemSpot({ hands: [['2C', '3D'], ['4C', '5D']], board, deck: ['9C'], street: 'river', button: 0, turn: 1, stacks: [979, 980], bets: [0, 0], contrib: [21, 20], acted: [false, false] });
  let n = holdem.apply(s, 1, { act: 'check' })!;
  n = holdem.apply(n, 0, { act: 'check' })!;
  const t = J(n) as HS;
  assert.deepEqual(t.lastHand!.winners, [0, 1]);
  assert.equal(t.lastHand!.won[1], 21, 'big blind (out of position) gets the odd chip');
  assert.equal(t.lastHand!.won[0], 20);
});

test('holdem: viewFor hides the other hole cards, deck and seed; showdown reveals in lastHand', () => {
  const s = holdem.initial(41);
  const v = J(holdem.viewFor(s, 1));
  assert.equal(v.rs, undefined); assert.deepEqual(v.deck, []); assert.deepEqual(v.hands[0], []); assert.equal(v.hands[1].length, 2);
  let x = s;
  x = holdem.apply(x, 0, { act: 'call' })!; x = holdem.apply(x, 1, { act: 'check' })!;
  for (let i = 0; i < 3; i++) { x = holdem.apply(x, 1, { act: 'check' })!; x = holdem.apply(x, 0, { act: 'check' })!; }
  const vv = J(holdem.viewFor(x, 0));
  assert.equal(vv.lastHand.hands[1].length, 2, 'showdown hands are public');
  assert.deepEqual(vv.hands[1], [], 'the new hand stays hidden');
});

test('holdem: coach tips', () => {
  const ak = holdemSpot({ hands: [['AS', 'KS'], ['2C', '7D']], turn: 0, button: 0, street: 'pre', bets: [10, 20], contrib: [10, 20], stacks: [990, 980] });
  assert.match(holdem.coachTip(holdem.viewFor(ak, 0), 0), /Ace-King suited is a strong starting hand: raise/);
  const odds = holdemSpot({ hands: [['2C', '7D'], ['AS', 'KS']], board: ['9H', '4S', 'JD'], street: 'flop', turn: 0, button: 0, bets: [0, 40], contrib: [40, 80], stacks: [960, 920], acted: [false, true] });
  assert.match(holdem.coachTip(holdem.viewFor(odds, 0), 0), /To call 40 into a pot of 120 you need to win 25% of the time/);
  const top = holdemSpot({ hands: [['KH', '9C'], ['2C', '3D']], board: ['KD', '7S', '2H'], street: 'flop', turn: 0, button: 1, bets: [0, 0], contrib: [40, 40], stacks: [960, 960], acted: [false, false] });
  assert.match(holdem.coachTip(holdem.viewFor(top, 0), 0), /top pair — a bet of about half the pot/);
});

test('holdem: CPU-vs-CPU matches end with one player holding every chip', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let s = holdem.initial(seed); let guard = 0;
    while (!holdem.outcome(s) && guard++ < 8000) {
      const seat = holdem.seatToMove(s);
      const mv = holdem.botMove(holdem.viewFor(s, seat), seat);
      const n = holdem.apply(s, seat, mv);
      assert.ok(n, `legal move at ${guard}: ${JSON.stringify(mv)} in ${holdem.viewFor(s, seat)}`); s = n!;
      const t = J(s) as HS;
      assert.equal(t.stacks[0] + t.stacks[1] + t.contrib[0] + t.contrib[1], 2000, 'chips conserved');
      assert.ok(holdem.coachTip(holdem.viewFor(s, 0), 0).length > 0);
    }
    const o = holdem.outcome(s); assert.ok(o, `seed ${seed} finished in ${guard} moves`);
    const t = J(s) as HS; assert.equal(t.stacks[o!.winnerSeat!], 2000);
  }
});

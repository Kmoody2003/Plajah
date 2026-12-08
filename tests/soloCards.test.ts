// Solo card games: Klondike Solitaire and Blackjack — pure rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../services/gamerNet/games/solo/klondike';
import * as B from '../services/gamerNet/games/solo/blackjack';

// ── Klondike ─────────────────────────────────────────────────────────────────────────
const blank = (): K.KlondikeState => ({
  tableau: Array.from({ length: 7 }, () => ({ down: [], up: [] })),
  stock: [], waste: [], foundations: [[], [], [], []], drawCount: 1, moves: 0, seed: 0,
});
const mv = (from: string, to: string, count = 1): K.KMove => ({ kind: 'move', from, to, count });
const same = (a: K.KMove, b: K.KMove) => JSON.stringify(a) === JSON.stringify(b);

test('klondike: deal layout and reproducibility', () => {
  const s = K.deal(42, 1);
  assert.equal(s.tableau.reduce((n, p) => n + p.down.length + p.up.length, 0), 28);
  assert.equal(s.stock.length, 24);
  assert.equal(s.waste.length, 0);
  s.tableau.forEach((p, i) => { assert.equal(p.down.length, i); assert.equal(p.up.length, 1); });
  assert.ok(K.isValidState(s));
  assert.deepEqual(K.deal(42, 1), s);
  assert.notDeepEqual(K.deal(43, 1).tableau, s.tableau);
});

test('klondike: illegal moves are rejected', () => {
  const s = blank();
  s.tableau[0].up = ['8S'];
  s.tableau[1].up = ['7C'];   // same colour as 8♠
  s.tableau[2].up = ['6H'];   // wrong rank for 8♠
  s.tableau[3].up = ['QD'];   // not a King
  s.tableau[4].up = ['7H'];   // legal on 8♠
  s.waste = ['2S'];           // foundation ♠ empty: needs the Ace first
  s.stock = ['AS'];
  assert.equal(K.applyMove(s, mv('T1', 'T0')), null, 'same colour');
  assert.equal(K.applyMove(s, mv('T2', 'T0')), null, 'wrong rank');
  assert.equal(K.applyMove(s, mv('T3', 'T5')), null, 'non-King to empty');
  assert.equal(K.applyMove(s, mv('W', 'F0')), null, 'foundation out of order');
  assert.equal(K.applyMove(s, mv('T4', 'F1')), null, 'wrong suit / rank for foundation');
  assert.equal(K.applyMove(s, mv('T0', 'T0')), null, 'onto itself');
  assert.equal(K.applyMove(s, mv('T0', 'T4', 2)), null, 'more cards than face up');
  const ok = K.applyMove(s, mv('T4', 'T0'));
  assert.ok(ok);
  assert.deepEqual(ok!.tableau[0].up, ['8S', '7H']);
  // A King run fills an empty column; the uncovered card flips.
  const k = blank();
  k.tableau[0] = { down: ['2D'], up: ['KC', 'QH'] };
  const n = K.applyMove(k, mv('T0', 'T1', 2))!;
  assert.deepEqual(n.tableau[1].up, ['KC', 'QH']);
  assert.deepEqual(n.tableau[0], { down: [], up: ['2D'] });
});

test('klondike: applyMove never mutates its input', () => {
  const s = K.deal(7, 3);
  const snap = JSON.stringify(s);
  for (const m of K.legalMoves(s)) { K.applyMove(s, m); }
  K.applyMove(s, { kind: 'draw' });
  assert.equal(JSON.stringify(s), snap);
});

test('klondike: draw 3 cycling and redeal', () => {
  let s = K.deal(99, 3);
  const stock0 = [...s.stock];
  s = K.applyMove(s, { kind: 'draw' })!;
  assert.equal(s.waste.length, 3);
  assert.equal(s.stock.length, 21);
  assert.equal(s.waste[2], stock0[21], 'third card turned is on top');
  for (let i = 0; i < 7; i++) s = K.applyMove(s, { kind: 'draw' })!;
  assert.equal(s.stock.length, 0);
  assert.equal(s.waste.length, 24);
  s = K.applyMove(s, { kind: 'draw' })!; // redeal
  assert.equal(s.waste.length, 0);
  assert.deepEqual(s.stock, stock0, 'redeal restores the original order');
  // Draw 1 with a short stock, and nothing to draw at all.
  const e = blank();
  assert.equal(K.applyMove(e, { kind: 'draw' }), null);
  e.stock = ['AS', '2S'];
  e.drawCount = 3;
  const d = K.applyMove(e, { kind: 'draw' })!;
  assert.deepEqual(d.waste, ['2S', 'AS']);
});

test('klondike: hint returns legal moves with reasons and prefers foundations', () => {
  const s = blank();
  s.tableau[0].up = ['AH'];
  s.tableau[1] = { down: ['3C'], up: ['9D'] };
  s.tableau[2].up = ['TS'];
  s.stock = ['5C'];
  const h = K.hint(s)!;
  assert.ok(same(h.move, mv('T0', 'F1')));
  assert.ok(h.why.length > 10);
  const s2 = K.applyMove(s, h.move)!;
  const h2 = K.hint(s2)!;
  assert.ok(same(h2.move, mv('T1', 'T2')), 'reveals a face-down card next');
  for (const seed of [1, 2, 3]) {
    const d = K.deal(seed, 1);
    const x = K.hint(d)!;
    assert.ok(K.legalMoves(d).some(m => same(m, x.move)));
  }
});

test('klondike: following hints on many seeds never makes an illegal state', () => {
  for (const seed of [11, 22, 33, 44, 55, 66, 77, 88]) {
    for (const dc of [1, 3] as const) {
      let s = K.deal(seed, dc);
      for (let i = 0; i < 400; i++) {
        const h = K.hint(s);
        if (!h) break;
        assert.ok(K.legalMoves(s).some(m => same(m, h.move)), `seed ${seed}: hint is legal`);
        const n = K.applyMove(s, h.move);
        assert.ok(n, `seed ${seed}: hint applies`);
        assert.ok(K.isValidState(n!), `seed ${seed}: valid state`);
        s = n!;
        // Mix in tap-to-move on the waste every so often.
        if (i % 5 === 0 && s.waste.length) { const t = K.autoTarget(s, 'W'); if (t) { s = K.applyMove(s, t)!; assert.ok(K.isValidState(s)); } }
        if (K.isWon(s)) break;
      }
    }
  }
});

test('klondike: autoTarget prefers the foundation, then a tableau pile', () => {
  const s = blank();
  s.foundations[0] = ['AS'];
  s.tableau[0].up = ['2S'];
  s.tableau[1].up = ['3H'];
  assert.ok(same(K.autoTarget(s, 'T0')!, mv('T0', 'F0')));
  s.tableau[2].up = ['KC'];
  assert.equal(K.autoTarget(s, 'T2'), null, 'lone King has nowhere useful');
  s.waste = ['QD'];
  assert.ok(same(K.autoTarget(s, 'W')!, mv('W', 'T2')));
});

test('klondike: a near-won position auto-finishes', () => {
  const s = blank();
  const run = (suit: string, n: number) => K.SOL_RANKS.slice(0, n).split('').map(r => r + suit);
  s.foundations = [run('S', 11), run('H', 11), run('D', 10), run('C', 10)];
  s.tableau[0].up = ['KS', 'QD', 'JC'];
  s.tableau[1].up = ['KH', 'QC', 'JD'];
  s.tableau[2].up = ['KD'];
  s.tableau[3].up = ['QS'];
  s.tableau[4].up = ['QH'];
  s.tableau[5].up = ['KC'];
  assert.ok(K.isValidState(s));
  assert.ok(K.canAutoFinish(s));
  let cur = s, steps = 0;
  for (let m = K.autoFinishMove(cur); m; m = K.autoFinishMove(cur)) { cur = K.applyMove(cur, m)!; steps++; }
  assert.equal(steps, 10);
  assert.ok(K.isWon(cur));
  assert.equal(K.canAutoFinish(cur), false);
  const withStock = { ...s, stock: ['AS'] };
  assert.equal(K.canAutoFinish(withStock), false);
});

// ── Blackjack ────────────────────────────────────────────────────────────────────────
/** A table whose shoe deals exactly these cards in order: player, dealer(up), player, dealer(hole), then hits. */
const rig = (cards: string[], chips = 1000): B.BJState => ({ ...B.newShoe(1, chips), shoe: [...cards, ...Array(300).fill('2C')], pos: 0 });

test('blackjack: handValue soft/hard, aces, blackjack vs 21', () => {
  assert.deepEqual(B.handValue(['AS', '6H']), { total: 17, soft: true, blackjack: false, bust: false });
  assert.deepEqual(B.handValue(['AS', '6H', 'TD']), { total: 17, soft: false, blackjack: false, bust: false });
  assert.deepEqual(B.handValue(['AS', 'AH']), { total: 12, soft: true, blackjack: false, bust: false });
  assert.deepEqual(B.handValue(['AS', 'AH', 'AD', 'AC']), { total: 14, soft: true, blackjack: false, bust: false });
  assert.deepEqual(B.handValue(['AS', 'KH']), { total: 21, soft: true, blackjack: true, bust: false });
  assert.equal(B.handValue(['7S', '7H', '7D']).blackjack, false);
  assert.equal(B.handValue(['7S', '7H', '7D']).total, 21);
  assert.equal(B.handValue(['TS', '9H', '5D']).bust, true);
  assert.equal(B.totalLabel(['AS', '6H']), 'Soft 17');
  assert.equal(B.totalLabel(['AS', 'KH'], true), '21');
});

test('blackjack: 3:2 blackjack, dealer peek, both blackjack push', () => {
  let s = B.startRound(rig(['AS', '9C', 'KD', '7H']), 100)!;
  assert.equal(s.phase, 'done');
  assert.equal(s.hands[0].result, 'blackjack');
  assert.equal(s.net, 150);
  assert.equal(s.chips, 1150);
  assert.equal(s.dealer.length, 2, 'dealer does not draw against a blackjack');
  s = B.startRound(rig(['9S', 'AH', '9D', 'KC']), 100)!;
  assert.equal(s.phase, 'done', 'peek ends the round');
  assert.equal(s.hands[0].result, 'lose');
  assert.equal(s.chips, 900);
  s = B.startRound(rig(['AS', 'AH', 'KD', 'KC']), 100)!;
  assert.equal(s.hands[0].result, 'push');
  assert.equal(s.chips, 1000);
  assert.equal(B.roundOutcome(s), 'draw');
});

test('blackjack: dealer stands on soft 17 and hits 16', () => {
  let s = B.startRound(rig(['TS', 'AH', '8D', '6C', '5S']), 50)!;
  s = B.act(s, 'stand')!;
  assert.deepEqual(s.dealer, ['AH', '6C'], 'stands on soft 17');
  assert.equal(s.hands[0].result, 'win');
  assert.equal(s.chips, 1050);
  s = B.startRound(rig(['TS', 'TH', '9D', '6C', '5S']), 50)!;
  s = B.act(s, 'stand')!;
  assert.deepEqual(s.dealer, ['TH', '6C', '5S']);
  assert.equal(s.hands[0].result, 'lose');
  assert.equal(B.roundOutcome(s), 'loss');
  s = B.startRound(rig(['TS', 'TH', '7D', '7C']), 50)!;
  s = B.act(s, 'stand')!;
  assert.equal(s.hands[0].result, 'push');
  assert.equal(s.chips, 1000);
});

test('blackjack: double takes one card and doubles the bet', () => {
  let s = B.startRound(rig(['6S', '9H', '5D', '7C', 'TS', '9C']), 100)!;
  s = B.act(s, 'double')!;
  assert.equal(s.phase, 'done');
  assert.equal(s.hands[0].cards.length, 3);
  assert.equal(s.hands[0].bet, 200);
  assert.equal(s.hands[0].result, 'win');
  assert.equal(s.net, 200);
  assert.equal(s.chips, 1200);
  assert.equal(B.roundOutcome(s), 'win');
});

test('blackjack: split pairs and split aces (one card, 21 is not a blackjack)', () => {
  let s = B.startRound(rig(['8S', 'TH', '8D', '7C', '3S', 'TD']), 100)!;
  assert.ok(B.legalActions(s).includes('split'));
  s = B.act(s, 'split')!;
  assert.equal(s.hands.length, 2);
  assert.deepEqual(s.hands[0].cards, ['8S', '3S']);
  assert.deepEqual(s.hands[1].cards, ['8D', 'TD']);
  assert.equal(s.chips, 800);
  assert.ok(!B.legalActions(s).includes('split'), 'once per round');
  s = B.act(s, 'stand')!;
  s = B.act(s, 'stand')!;
  assert.equal(s.phase, 'done');
  assert.deepEqual(s.hands.map(h => h.result), ['lose', 'win']);
  assert.equal(s.net, 0);
  assert.equal(s.chips, 1000);

  let a = B.startRound(rig(['AS', '9H', 'AD', '7C', 'KS', '5D', 'TC']), 100)!;
  a = B.act(a, 'split')!;
  assert.equal(a.phase, 'done', 'split aces get one card each and the round ends');
  assert.deepEqual(a.hands.map(h => h.cards.length), [2, 2]);
  assert.equal(a.hands[0].result, 'win');
  assert.equal(a.hands[0].net, 100, '21 on split aces pays even money, not 3:2');
  assert.equal(a.hands[1].result, 'win', 'dealer 16 drew a 10 and busted');
  assert.equal(a.chips, 1200);
});

test('blackjack: legalActions and bet limits', () => {
  const s = B.startRound(rig(['8S', 'TH', '8D', '7C', '2S']), 100)!;
  assert.deepEqual(B.legalActions(s), ['hit', 'stand', 'double', 'split']);
  const h = B.act(s, 'hit')!;
  assert.deepEqual(B.legalActions(h), ['hit', 'stand']);
  const poor = B.startRound(rig(['8S', 'TH', '8D', '7C'], 100), 100)!;
  assert.deepEqual(B.legalActions(poor), ['hit', 'stand'], 'no chips left to double or split');
  const t = rig(['8S', 'TH', '8D', '7C']);
  assert.equal(B.startRound(t, 5), null);
  assert.equal(B.startRound(t, 600), null);
  assert.equal(B.startRound(rig([], 50), 100), null);
  assert.equal(B.startRound(s, 100), null, 'no new bet mid-round');
  assert.equal(B.act(t, 'hit'), null, 'no actions before a deal');
  assert.deepEqual(B.legalActions(B.act(s, 'stand')!), []);
  assert.equal(B.refill({ ...t, chips: 0 }).chips, 1000);
});

test('blackjack: shoe reshuffles at 75% dealt', () => {
  const s = B.newShoe(5);
  assert.equal(s.shoe.length, 312);
  assert.equal(B.needsShuffle({ ...s, pos: 233 }), false);
  assert.equal(B.needsShuffle({ ...s, pos: 234 }), true);
  const a = B.startRound({ ...s, pos: 100 }, 10)!;
  assert.equal(a.shuffled, false);
  assert.equal(a.pos, 104);
  const b = B.startRound({ ...s, pos: 234 }, 10)!;
  assert.equal(b.shuffled, true);
  assert.equal(b.pos, 4);
  assert.equal(b.shoe.length, 312);
  assert.deepEqual(B.newShoe(5).shoe, s.shoe, 'same seed, same shoe');
});

test('blackjack: basic strategy spot checks (6 decks, S17, DAS)', () => {
  const bs = (p: string[], up: string, cd = true, cs = true) => B.basicStrategy(p, up, cd, cs).action;
  assert.equal(bs(['TS', '6H'], 'KD'), 'hit', '16 vs 10');
  assert.equal(bs(['TS', '2H'], '4D'), 'stand', '12 vs 4');
  assert.equal(bs(['TS', '2H'], '3D'), 'hit', '12 vs 3');
  assert.equal(bs(['6S', '5H'], '6D'), 'double', '11 vs 6');
  assert.equal(bs(['6S', '5H'], 'AD'), 'hit', '11 vs A (S17)');
  assert.equal(bs(['6S', '5H'], '6D', false), 'hit', '11 vs 6 when you cannot double');
  assert.equal(bs(['AS', '7H'], '9D'), 'hit', 'A,7 vs 9');
  assert.equal(bs(['AS', '7H'], '2D'), 'stand', 'A,7 vs 2');
  assert.equal(bs(['AS', '7H'], '5D'), 'double', 'A,7 vs 5');
  assert.equal(bs(['AS', '7H'], '5D', false), 'stand', 'A,7 vs 5 without double');
  assert.equal(bs(['AS', '8H'], '6D'), 'stand', 'A,8 vs 6 (S17)');
  assert.equal(bs(['8S', '8H'], 'TD'), 'split', '8,8');
  assert.equal(bs(['8S', '8H'], 'TD', true, false), 'hit', '8,8 without split = hard 16');
  assert.equal(bs(['TS', 'KH'], '6D'), 'stand', '10,10');
  assert.equal(bs(['AS', 'AH'], 'TD'), 'split', 'A,A');
  assert.equal(bs(['9S', '9H'], '7D'), 'stand', '9,9 vs 7');
  assert.equal(bs(['9S', '9H'], '8D'), 'split', '9,9 vs 8');
  assert.equal(bs(['5S', '5H'], '9D'), 'double', '5,5 plays as 10');
  assert.equal(bs(['4S', '4H'], '5D'), 'split', '4,4 vs 5 (DAS)');
  assert.equal(bs(['TS', '3H'], '2D'), 'stand', '13 vs 2');
  assert.equal(bs(['4S', '5H'], '3D'), 'double', '9 vs 3');
  assert.equal(bs(['4S', '4H', '2D'], '3D', false, false), 'hit', '10 vs 3 with three cards');
  const w = B.basicStrategy(['TS', '3H'], '6D', true, false);
  assert.equal(w.why, 'Stand: dealer shows 6, a weak card that busts often.');
});

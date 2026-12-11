// Parlor sounds (which sound a state change makes) and Rhythm Checkers (note paths, judging, scoring).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as CK from '../services/gamerNet/games/checkers';
import { tableGame } from '../services/gamerNet/games/table';
import { tableSfx, solitaireSfx, blackjackSfx } from '../services/gamerNet/sfx/tableSfx';
import {
  colAt, notePos, noteCellAt, planNote, randomNote, judgeLanding, scoreMove, blankScore, multiplier, toCell, WINDOWS,
} from '../services/gamerNet/rhythm/checkersGroove';

// ── table sounds ────────────────────────────────────────────────────────────────
const play = (id: string, s: string, n = 1) => {
  const g = tableGame(id)!;
  let st = s;
  for (let i = 0; i < n; i++) { const seat = g.seatToMove(st); st = g.apply(st, seat, g.botMove(st, seat))!; }
  return st;
};

test('checkers: a quiet move knocks wood, a capture clacks once per piece, a crowning chimes', () => {
  const s0 = JSON.stringify(CK.initialState());
  const s1 = play('checkers', s0);
  assert.deepEqual(tableSfx('checkers', s0, s1), ['wood']);
  // hand-built capture: black man on 45 jumps red on 36 to 27
  const b = '.'.repeat(64).split('');
  b[45] = 'b'; b[36] = 'r'; b[10] = 'r';
  const before: CK.CheckersState = { b: b.join(''), t: 0, q: 0, plies: 4 };
  const after = CK.play(before, [45, 27])!;
  assert.deepEqual(tableSfx('checkers', JSON.stringify(before), JSON.stringify(after)), ['capture']);
  // crowning: black man on 10... use a lone black man one step from row 0
  const c = '.'.repeat(64).split(''); c[9] = 'b'; c[55] = 'r';
  const cb: CK.CheckersState = { b: c.join(''), t: 0, q: 0, plies: 6 };
  const mv = CK.legalMoves(cb).find(m => m[1] < 8)!;
  const ca = CK.play(cb, mv)!;
  assert.deepEqual(tableSfx('checkers', JSON.stringify(cb), JSON.stringify(ca)), ['wood', 'crown']);
});

test('chess: moves knock, captures clack, checks ring', () => {
  const g = tableGame('chess')!;
  let s = g.initial();
  const step = (mv: unknown) => { const seat = g.seatToMove(s); const n = g.apply(s, seat, mv)!; assert.ok(n, JSON.stringify(mv)); const r = tableSfx('chess', s, n); s = n; return r; };
  assert.deepEqual(step({ from: 'e2', to: 'e4' }), ['wood']);
  assert.deepEqual(step({ from: 'd7', to: 'd5' }), ['wood']);
  assert.deepEqual(step({ from: 'e4', to: 'd5' }), ['capture']);
  assert.deepEqual(step({ from: 'e7', to: 'e6' }), ['wood']);
  assert.deepEqual(step({ from: 'f1', to: 'b5' }), ['wood', 'check']);
});

test('dominoes and card tables make sounds as the state moves', () => {
  for (const id of ['dominoes', 'spades', 'hearts', 'tunk', 'holdem', 'euchre', 'bidwhist']) {
    const g = tableGame(id)!;
    let s = g.initial(), sounded = 0;
    for (let i = 0; i < 12 && !g.outcome(s); i++) {
      const seat = g.seatToMove(s);
      const n = g.apply(s, seat, g.botMove(g.viewFor ? g.viewFor(s, seat) : s, seat));
      if (!n) break;
      if (tableSfx(id, s, n).length) sounded++;
      s = n;
    }
    assert.ok(sounded >= 6, `${id}: only ${sounded} of 12 moves made a sound`);
  }
});

test('solo games: deal, play, chips', () => {
  const k = { seed: 1, moves: 0, foundations: [[], [], [], []], stock: ['AS'], waste: [] };
  assert.deepEqual(solitaireSfx(k, { ...k, seed: 2 }), ['shuffle', 'deal']);
  assert.deepEqual(solitaireSfx(k, { ...k, moves: 1, foundations: [['AS'], [], [], []] }), ['card', 'tick']);
  const bj = { round: 1, shuffled: false, chips: 1000, dealer: ['AS', 'KD'], hands: [{ cards: ['2C', '3C'] }] };
  assert.deepEqual(blackjackSfx(bj, { ...bj, hands: [{ cards: ['2C', '3C', '4C'] }] }), ['card']);
  assert.deepEqual(blackjackSfx(bj, { ...bj, round: 2, shuffled: true, chips: 990 }), ['shuffle', 'chips', 'deal']);
});

// ── rhythm checkers ─────────────────────────────────────────────────────────────
test('notes always sit on dark squares and bounce off the rails', () => {
  for (let col0 = 1; col0 < 8; col0 += 2) for (const dir of [1, -1] as const) {
    for (let k = 0; k < 8; k++) {
      const c = colAt({ col0, dir }, k);
      assert.ok(c >= 0 && c <= 7, `col ${c}`);
      assert.equal((k + c) % 2, 1, `row ${k} col ${c} is light`);
    }
  }
  assert.equal(colAt({ col0: 7, dir: 1 }, 1), 6);
});

test('planNote lands on any dark square exactly `lead` beats after spawning', () => {
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const n = planNote(1, { row, col }, 10, 5, () => 0.4);
    if ((row + col) % 2 === 0) { assert.equal(n, null); continue; }
    assert.ok(n, `${row},${col}`);
    assert.deepEqual(noteCellAt(n!, 15), { row, col });
    const p = notePos(n!, 15);
    assert.equal(p.row, row); assert.equal(p.col, col);
  }
});

test('judging: on the note and on time is a hit; on time without a note is BEAT; late is MISS', () => {
  const beatSec = 0.6;
  const n = planNote(1, { row: 4, col: 3 }, 0, 6)!;
  const hitBeat = n.entry + 4;
  assert.equal(judgeLanding([n], { row: 4, col: 3 }, hitBeat + 0.05, beatSec).quality, 'PERFECT'); // 30 ms
  assert.equal(judgeLanding([n], { row: 4, col: 3 }, hitBeat - 0.25, beatSec).quality, 'GOOD');   // 150 ms
  assert.equal(judgeLanding([n], { row: 4, col: 5 }, hitBeat, beatSec).quality, 'BEAT');
  assert.equal(judgeLanding([n], { row: 4, col: 3 }, hitBeat + 0.45, beatSec).quality, 'MISS');   // 270 ms
  assert.ok(WINDOWS.goodMs < beatSec * 500);
  const done = { ...n, hit: 'PERFECT' as const };
  assert.equal(judgeLanding([done], { row: 4, col: 3 }, hitBeat, beatSec).quality, 'BEAT', 'a note is only hit once');
});

test('scoring: combo multiplier, capture bonus, misses reset', () => {
  let s = blankScore();
  for (let i = 0; i < 3; i++) s = scoreMove(s, 'PERFECT', 0).next;
  assert.equal(s.combo, 3); assert.equal(multiplier(s.combo), 2);
  const r = scoreMove(s, 'GOOD', 2);
  assert.equal(r.gained, (150 + 200) * 2);
  s = scoreMove(r.next, 'BEAT', 0).next; assert.equal(s.combo, 4);
  s = scoreMove(s, 'MISS', 3).next; assert.equal(s.combo, 0); assert.equal(s.best, 4);
  assert.equal(s.moves, 6); assert.equal(s.hits, 4); assert.equal(s.perfects, 3);
});

test('display cells follow the seat', () => {
  assert.deepEqual(toCell(0, 0), { row: 0, col: 0 });
  assert.deepEqual(toCell(0, 1), { row: 7, col: 7 });
  const r = randomNote(1, 3, () => 0.99);
  assert.equal(r.col0 % 2, 1);
});

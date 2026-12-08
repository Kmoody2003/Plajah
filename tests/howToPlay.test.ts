// How to Play: every card/board game has rules + lessons, every lesson is answerable, and the lessons teach the
// same rules the referee enforces (checked against the real rules modules).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { HOW_TO, howTo, coachTip, type Step, type Visual } from '../services/gamerNet/howto';
import { isCard, legalPlays, trickWinner, type Play } from '../services/gamerNet/games/cards';
import * as SP from '../services/gamerNet/games/spades';
import * as EU from '../services/gamerNet/games/euchre';
import * as BW from '../services/gamerNet/games/bidWhist';
import * as CK from '../services/gamerNet/games/checkers';
import * as DO from '../services/gamerNet/games/dominoes';
import * as T from '../services/gamerNet/games/ticTacToe';
import * as HT from '../services/gamerNet/games/hearts';
import { TABLE_GAMES } from '../services/gamerNet/games/table';

const allSteps = () => Object.values(HOW_TO).flatMap(h => h.lessons.flatMap(l => l.steps.map(s => ({ h, l, s }))));
const step = (id: string): Step => { const f = allSteps().find(x => (x.s as any).id === id); assert.ok(f, `step ${id}`); return f!.s; };
const ids = (v: Visual): string[] => {
  switch (v.kind) {
    case 'cards': return v.cards;
    case 'groups': return v.groups.flatMap(g => g.cards);
    case 'trick': return v.plays.map(p => p.c);
    case 'tiles': return v.tiles;
    case 'ttt': return [...v.board].map((_, i) => String(i));
    case 'checkers': return [...v.board].map((_, i) => String(i));
    case 'chess': return 'abcdefgh'.split('').flatMap(f => '12345678'.split('').map(r => f + r));
  }
};
const cardsIn = (v: Visual): string[] => (v.kind === 'cards' || v.kind === 'groups' || v.kind === 'trick' ? ids(v) : []);
const plays = (v: Visual): Play[] => (v.kind === 'trick' ? v.plays.map((p, i) => ({ p: i, c: p.c })) : []);

test('every table game, Tic Tac Toe, and the four new card games have How to Play', () => {
  for (const g of TABLE_GAMES) assert.ok(howTo(g.id), g.id);
  for (const id of ['ttt', 'cyber-ttt', 'tunk', 'holdem', 'blackjack', 'solitaire']) assert.ok(howTo(id), id);
});

test('every How to Play is complete and every step is answerable', () => {
  for (const h of Object.values(HOW_TO)) {
    assert.ok(h.goal && h.setup.length && h.sections.length && h.tips.length && h.lessons.length >= 1, h.id);
    const lessonIds = new Set<string>();
    for (const l of h.lessons) {
      assert.ok(!lessonIds.has(l.id), `${h.id}/${l.id} unique`); lessonIds.add(l.id);
      assert.ok(l.steps.some(s => s.kind !== 'read'), `${h.id}/${l.id} has something to do`);
      for (const s of l.steps) {
        for (const v of [s.visual, s.kind === 'pick' ? s.choices : undefined]) if (v) for (const c of cardsIn(v)) assert.ok(isCard(c), `${h.id}/${l.id}: card ${c}`);
        if (s.kind === 'choice') { assert.ok(s.answer >= 0 && s.answer < s.options.length, `${h.id}/${l.id}: choice answer`); assert.equal(new Set(s.options).size, s.options.length); }
        if (s.kind === 'pick') {
          const all = new Set(ids(s.choices));
          assert.ok(s.answer.length, `${h.id}/${l.id}: pick has answers`);
          for (const a of s.answer) assert.ok(all.has(a), `${h.id}/${l.id}: answer ${a} is tappable`);
          if (s.choices.kind === 'cards') assert.ok(s.answer.length < s.choices.cards.length, `${h.id}/${l.id}: not every card is right`);
        }
      }
    }
  }
});

test('chess lessons: every answer is a legal move from the piece, mates are mates, stalemate is stalemate', () => {
  for (const { h, l, s } of allSteps()) {
    if (s.kind !== 'pick' || s.choices.kind !== 'chess' || !s.from) continue;
    const c = new Chess(s.choices.fen);
    const dests = c.moves({ square: s.from as any, verbose: true }).map(m => m.to);
    for (const a of s.answer) assert.ok(dests.includes(a as any), `${h.id}/${l.id}: ${s.from}-${a} is legal`);
    // "Tap any square it can reach" lessons must accept every legal square.
    if (s.answer.length > 1) assert.deepEqual([...s.answer].sort(), [...new Set(dests)].sort(), `${h.id}/${l.id}: every legal destination`);
    if (s.mate) for (const a of s.answer) { const d = new Chess(s.choices.fen); d.move({ from: s.from, to: a }); assert.ok(d.isCheckmate(), `${a} mates`); }
  }
  const st = step('stalemate'); assert.ok(st.kind === 'choice' && st.visual?.kind === 'chess');
  const c = new Chess((st.visual as any).fen); assert.ok(c.isStalemate());
});

test('checkers lessons: answers are exactly the landing squares the referee allows', () => {
  for (const { h, l, s } of allSteps()) {
    if (s.kind !== 'pick' || s.choices.kind !== 'checkers' || !s.from) continue;
    const moves = CK.legalMoves({ b: s.choices.board, t: 0, q: 0, plies: 0 });
    const ends = moves.filter(m => String(m[0]) === s.from).map(m => String(m[m.length - 1]));
    assert.deepEqual([...s.answer].sort(), [...new Set(ends)].sort(), `${h.id}/${l.id}`);
  }
  // The forced-jump lesson: the jump is the only legal move on the board.
  const f = step('forced'); assert.ok(f.kind === 'pick' && f.choices.kind === 'checkers');
  assert.ok(CK.legalMoves({ b: f.choices.board, t: 0, q: 0, plies: 0 }).every(m => Math.abs(m[1] - m[0]) > 9));
});

test('trick lessons agree with Spades, Euchre and Bid Whist rules', () => {
  const tr = step('sp-trick'); assert.ok(tr.kind === 'choice' && tr.visual);
  assert.equal(trickWinner(plays(tr.visual!), SP.R), tr.answer);
  const fo = step('sp-follow'); assert.ok(fo.kind === 'pick');
  assert.deepEqual(legalPlays(ids(fo.choices), plays(fo.visual!), SP.R).sort(), [...fo.answer].sort());
  const le = step('sp-lead'); assert.ok(le.kind === 'pick');
  assert.deepEqual(legalPlays(ids(le.choices), [], SP.R, c => c[1] !== 'S').sort(), [...le.answer].sort());
  const bid = step('sp-bid'); assert.ok(bid.kind === 'choice' && bid.visual);
  assert.ok([5, 6].includes(SP.botBid(ids(bid.visual!))), 'CPU estimate agrees with the lesson');

  const R = EU.rulesFor('H');
  for (const id of ['eu-right', 'eu-left']) {
    const s = step(id); assert.ok(s.kind === 'pick');
    const top = [...ids(s.choices)].sort((a, b) => R.power(b) - R.power(a))[0];
    assert.deepEqual(s.answer, [top], id);
  }
  const ef = step('eu-follow'); assert.ok(ef.kind === 'pick');
  assert.deepEqual(legalPlays(ids(ef.choices), plays(ef.visual!), R), ef.answer);

  const dn = step('bw-down'); assert.ok(dn.kind === 'choice');
  assert.equal(trickWinner(plays(dn.visual!), BW.rulesFor('down', 'S')), dn.answer);
  const jk = step('bw-joker'); assert.ok(jk.kind === 'pick');
  const RU = BW.rulesFor('up', 'H');
  assert.deepEqual(jk.answer, [[...ids(jk.choices)].sort((a, b) => RU.power(b) - RU.power(a))[0]]);
});

test('hearts lessons agree with the rules', () => {
  const p = step('ht-points'); assert.ok(p.kind === 'choice' && p.visual?.kind === 'trick');
  const pl = plays(p.visual!);
  assert.equal(pl[trickWinner(pl, HT.R)].c, 'AS');
  assert.equal(String(HT.trickPoints(pl.map(x => x.c))), p.options[p.answer]);
  const f = step('ht-first'); assert.ok(f.kind === 'pick');
  assert.deepEqual(HT.legalCards(ids(f.choices), plays(f.visual!), true, false), f.answer);
  const d = step('ht-duck'); assert.ok(d.kind === 'pick');
  assert.deepEqual([HT.botCard(ids(d.choices), plays(d.visual!), false, false)], d.answer, 'the CPU ducks the same way');
  const l = step('ht-lead'); assert.ok(l.kind === 'pick');
  assert.deepEqual(HT.legalCards(ids(l.choices), [], false, false).sort(), [...l.answer].sort());
  const ps = step('ht-pass'); assert.ok(ps.kind === 'pick');
  assert.ok(HT.botPass(ids(ps.choices)).includes('QS'));
});

test('dominoes and tic tac toe lessons agree with the rules', () => {
  const m = step('dom-match'); assert.ok(m.kind === 'pick' && m.visual?.kind === 'tiles');
  const line = (m.visual as any).tiles.map(DO.tileOf);
  assert.deepEqual(ids(m.choices).filter(t => DO.playableEnds(line, t).length).sort(), [...m.answer].sort());
  const sc = step('dom-score'); assert.ok(sc.kind === 'choice');
  assert.equal(String(ids(sc.visual!).reduce((n, t) => n + DO.pips(t), 0)), sc.options[sc.answer]);

  const w = step('ttt-win'); assert.ok(w.kind === 'pick' && w.choices.kind === 'ttt');
  const b = w.choices.board;
  assert.equal(T.turnOf(b), 'X');
  for (const a of w.answer) assert.equal(T.outcome(T.play(b, Number(a), 'X')!)?.kind, 'win');
  const bl = step('ttt-block'); assert.ok(bl.kind === 'pick' && bl.choices.kind === 'ttt');
  assert.equal(T.turnOf(bl.choices.board), 'X');
  const b2 = [...bl.choices.board]; b2[Number(bl.answer[0])] = 'O';
  assert.equal(T.outcome(b2.join(''))?.kind, 'win', 'O would have won there');
});

test('coach: gives a tip in every phase of a real vs-CPU game', () => {
  for (const g of TABLE_GAMES.filter(x => ['chess', 'checkers', 'dominoes', 'spades', 'euchre', 'bidwhist', 'hearts'].includes(x.id))) {
    let s = g.initial(); let tips = 0, turns = 0;
    const plies = g.id === 'chess' ? 6 : g.id === 'checkers' ? 16 : 60; // the chess/checkers CPUs search deep and are slow in tests
    for (let k = 0; k < plies && !g.outcome(s); k++) {
      const seat = g.seatToMove(s);
      const view = g.viewFor ? g.viewFor(s, seat) : s;
      if (seat === 0) { turns++; if (coachTip(g.id, view, 0)) tips++; }
      const n = g.apply(s, seat, g.botMove(view, seat)); if (!n) break; s = n;
    }
    assert.ok(turns > 0 && tips / turns > 0.9, `${g.id}: tips on ${tips}/${turns} turns`);
  }
  assert.match(coachTip('chess', JSON.stringify({ fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', moves: Array(20).fill('a2a3') }), 0), /checkmate in one/i);
  assert.match(coachTip('ttt', 'XX-OO----', 0), /top-right/);
});

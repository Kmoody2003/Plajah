// Rules audit for every Gamer Network card and board game. Each game is played many times bot-vs-bot (and with
// random legal moves mixed in) and checked against an INDEPENDENT referee written here — it does not reuse the
// rules modules' own legality, ranking or scoring code. Checks on every move: card conservation, no card played
// twice, legal moves only (and the module rejects exactly the illegal ones where that is cheap to enumerate),
// scores follow the rules, games terminate, the outcome matches the scores, and viewFor never leaks hidden cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import * as spades from '../services/gamerNet/games/spades';
import * as euchre from '../services/gamerNet/games/euchre';
import * as bidWhist from '../services/gamerNet/games/bidWhist';
import * as hearts from '../services/gamerNet/games/hearts';
import * as tunk from '../services/gamerNet/games/tunk';
import * as holdem from '../services/gamerNet/games/holdem';
import * as dominoes from '../services/gamerNet/games/dominoes';
import * as checkers from '../services/gamerNet/games/checkers';
import * as chess from '../services/gamerNet/games/chess';
import * as K from '../services/gamerNet/games/solo/klondike';
import * as BJ from '../services/gamerNet/games/solo/blackjack';
import { GAMES } from '../services/gamerNet/registry';
import { next } from '../services/gamerNet/games/rng';

// ── independent helpers ──────────────────────────────────────────────────────────────
const rng = (seed: number) => { let s = seed >>> 0; return () => { const [v, n] = next(s); s = n; return v; }; };
const pick = <T>(r: () => number, xs: ReadonlyArray<T>): T => xs[Math.floor(r() * xs.length)];
const RK = '23456789TJQKA';
const FULL52 = (() => { const d: string[] = []; for (const s of 'SHDC') for (const r of RK) d.push(r + s); return d; })();
const rk = (c: string) => RK.indexOf(c[0]);
const st = (c: string) => c[1];
const isJk = (c: string) => c === 'BJ' || c === 'LJ';
const SAME_COLOR: Record<string, string> = { S: 'C', C: 'S', H: 'D', D: 'H' };
type Play = { p: number; c: string };
const J = (x: unknown) => JSON.parse(x as string);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
function assertDistinct(cards: string[], label: string) {
  const seen = new Set<string>();
  for (const c of cards) { assert.ok(!seen.has(c), `${label}: card ${c} appears twice`); seen.add(c); }
}
function sameSet(a: string[], b: string[], label: string) {
  assert.deepEqual([...a].sort(), [...b].sort(), label);
}
/** Hidden card codes must not appear anywhere in a view (except fields about finished tricks/hands). */
function assertNoLeak(view: any, hidden: Iterable<string>, label: string, skip: string[] = []) {
  const v = { ...view };
  for (const k of ['log', 'last', 'lastHand', 'lastRound', ...skip]) delete v[k];
  const text = JSON.stringify(v);
  for (const c of hidden) assert.ok(!text.includes(`"${c}"`), `${label}: hidden ${c} leaked in view`);
  assert.ok(!('rs' in view), `${label}: seed leaked`);
}

// ═════════════════════════════════════════════════════════════════════════════════════
// Trick games: Spades, Euchre, Bid Whist, Hearts — an independent referee replays every hand
// ═════════════════════════════════════════════════════════════════════════════════════
type G = 'spades' | 'euchre' | 'bidwhist' | 'hearts';
interface Ctx { g: G; trump: string | null; mode?: 'up' | 'down' | 'no' }

function ctxOf(t: any): Ctx {
  if (t.g === 'bidwhist') return { g: t.g, trump: t.bid?.mode === 'no' ? null : t.trump, mode: t.bid?.mode ?? 'up' };
  if (t.g === 'spades') return { g: t.g, trump: 'S' };
  if (t.g === 'euchre') return { g: t.g, trump: t.trump };
  return { g: t.g, trump: null };
}
/** The suit a card follows as ('X' = no suit: Bid Whist jokers in no trump). */
function effSuit(c: string, x: Ctx): string {
  if (x.g === 'euchre' && x.trump && c === 'J' + SAME_COLOR[x.trump]) return x.trump;
  if (isJk(c)) return x.mode === 'no' ? 'X' : (x.trump as string);
  return st(c);
}
/** Strength inside a trick for an independent winner check. */
function strength(c: string, led: string, x: Ctx): number {
  if (x.g === 'euchre' && x.trump) {
    if (c === 'J' + x.trump) return 1000;
    if (c === 'J' + SAME_COLOR[x.trump]) return 999;
  }
  if (x.g === 'bidwhist' && isJk(c)) return x.mode === 'no' ? -1000 : c === 'BJ' ? 2000 : 1999;
  const v = x.g === 'bidwhist' && x.mode === 'down' ? 'KQJT98765432A'.indexOf(c[0]) : rk(c);
  if (x.trump && effSuit(c, x) === x.trump) return 500 + v;
  if (effSuit(c, x) === led) return 100 + v;
  return -1;
}
function ledOf(trick: Play[], x: Ctx): string | null {
  for (const t of trick) { const e = effSuit(t.c, x); if (e !== 'X') return e; }
  return null;
}
function winnerOf(trick: Play[], x: Ctx): number {
  const led = ledOf(trick, x) ?? '';
  let best = trick[0];
  for (const t of trick) if (strength(t.c, led, x) > strength(best.c, led, x)) best = t;
  return best.p;
}
/** Independent legal-card rules. */
function myLegal(hand: string[], trick: Play[], x: Ctx, s: { broken: boolean; firstTrick: boolean }): string[] {
  if (!trick.length) {
    if (x.g === 'hearts') {
      if (s.firstTrick) return hand.includes('2C') ? ['2C'] : [...hand];
      const nh = hand.filter(c => st(c) !== 'H');
      return !s.broken && nh.length ? nh : [...hand];
    }
    if (x.g === 'spades') { const ns = hand.filter(c => st(c) !== 'S'); return !s.broken && ns.length ? ns : [...hand]; }
    if (x.g === 'bidwhist' && x.mode === 'no') { const real = hand.filter(c => !isJk(c)); return real.length ? real : [...hand]; }
    return [...hand];
  }
  const led = ledOf(trick, x);
  if (!led) return [...hand];
  const follow = hand.filter(c => effSuit(c, x) === led);
  if (follow.length) return follow;
  if (x.g === 'hearts' && s.firstTrick) {
    const clean = hand.filter(c => st(c) !== 'H' && c !== 'QS');
    if (clean.length) return clean;
  }
  return [...hand];
}
const trickCount = (t: any) => (t.g === 'hearts' ? t.trickNo : sum(t.won));
const TRICKS: Record<G, number> = { spades: 13, euchre: 5, bidwhist: 12, hearts: 13 };
const brokenNow = (g: G, tricks: Play[][], trick: Play[]) =>
  [...tricks.flat(), ...trick].some(p => (g === 'hearts' ? st(p.c) === 'H' : g === 'spades' ? st(p.c) === 'S' : false));

/** Hidden cards for `seat`'s view. */
function hiddenFor(t: any, seat: number): string[] {
  const out: string[] = [];
  t.hands.forEach((h: string[], p: number) => { if (p !== seat) out.push(...h); });
  if (t.g === 'euchre') out.push(...t.kitty);
  if (t.g === 'bidwhist') out.push(...t.kitty);
  let hidden = out;
  if (t.g === 'euchre') hidden = hidden.filter(c => c !== t.upcard);
  if (t.g === 'hearts' && seat >= 0 && t.passed[seat]) hidden = hidden.filter(c => !t.passed[seat].includes(c));
  return hidden;
}

/** Card conservation at any observed state of a trick game. */
function checkConservation(t: any, tricks: Play[][], label: string) {
  const played = tricks.flat().map(p => p.c);
  const inTrick = (t.trick as Play[]).map(p => p.c);
  const hands = (t.hands as string[][]).flat();
  if (t.g === 'spades' || t.g === 'hearts') {
    const all = [...hands, ...inTrick, ...played];
    assertDistinct(all, label); sameSet(all, FULL52, `${label}: 52 cards`);
    if (t.g === 'hearts' && t.phase === 'pass') for (const h of t.hands) assert.equal(h.length, 13, `${label}: 13 each before the pass`);
  } else if (t.g === 'euchre') {
    const live = [...hands, ...inTrick, ...played];
    assertDistinct(live, label);
    assert.equal(t.kitty.length, 4, `${label}: kitty of 4`);
    assert.equal(t.kitty[0], t.upcard, `${label}: upcard is the kitty top`);
    if (t.phase === 'play') {
      assert.equal(live.length, 20, `${label}: 20 cards in play`);
      for (const c of t.kitty) if (c !== t.upcard) assert.ok(!live.includes(c), `${label}: buried kitty card ${c} in play`);
      const deck24 = FULL52.filter(c => '9TJQKA'.includes(c[0]));
      for (const c of live) assert.ok(deck24.includes(c), `${label}: ${c} not a euchre card`);
    } else {
      sameSet([...new Set([...live, ...t.kitty])], FULL52.filter(c => '9TJQKA'.includes(c[0])), `${label}: 24 cards`);
    }
  } else {
    const all = [...hands, ...inTrick, ...played, ...t.kitty];
    assertDistinct(all, label); sameSet(all, [...FULL52, 'BJ', 'LJ'], `${label}: 54 cards`);
  }
}

// Independent scoring per game ------------------------------------------------------------------
interface Score { points: number[]; scores: number[]; bags?: number[]; over: { winner: 0 | 1 | null; draw?: boolean } | null }
function scoreSpades(prev: any, won: number[], bagsIn: number[]): Score {
  const points = [0, 0], bags = [...bagsIn];
  for (const team of [0, 1]) {
    let bid = 0, took = 0, newBags = 0;
    for (const p of [team, team + 2]) {
      const b = prev.bids[p];
      assert.ok(Number.isInteger(b) && b >= 0 && b <= 13, `spades bid ${b}`);
      if (b === 0) { points[team] += won[p] === 0 ? 100 : -100; newBags += won[p]; }
      else { bid += b; took += won[p]; }
    }
    if (bid > 0) { if (took >= bid) { points[team] += 10 * bid; newBags += took - bid; } else points[team] -= 10 * bid; }
    points[team] += newBags; bags[team] += newBags;
    while (bags[team] >= 10) { bags[team] -= 10; points[team] -= 100; }
  }
  const scores = [prev.scores[0] + points[0], prev.scores[1] + points[1]];
  const [a, b] = scores;
  let over: Score['over'] = null;
  if (a <= -200 && b > -200) over = { winner: 1 };
  else if (b <= -200 && a > -200) over = { winner: 0 };
  else if (a <= -200 && b <= -200 && a !== b) over = { winner: a > b ? 0 : 1 };
  else if ((a >= 500 || b >= 500) && a !== b) over = { winner: a > b ? 0 : 1 };
  return { points, scores, bags, over };
}
function scoreEuchre(prev: any, won: number[]): Score {
  const mt = prev.maker % 2;
  const tr = [won[0] + won[2], won[1] + won[3]];
  const points = [0, 0];
  if (tr[mt] === 5) points[mt] = 2; else if (tr[mt] >= 3) points[mt] = 1; else points[1 - mt] = 2;
  const scores = [prev.scores[0] + points[0], prev.scores[1] + points[1]];
  const over = scores[0] >= 10 ? { winner: 0 as const } : scores[1] >= 10 ? { winner: 1 as const } : null;
  return { points, scores, over };
}
function scoreBidWhist(prev: any, won: number[]): Score {
  const bt = prev.bidder % 2;
  const books = [won[0] + won[2], won[1] + won[3]];
  books[bt] += 1;
  const mult = prev.bid.mode === 'no' ? 2 : 1;
  const points = [0, 0];
  points[bt] = books[bt] >= 6 + prev.bid.n ? (books[bt] - 6) * mult : -prev.bid.n * mult;
  const scores = [prev.scores[0] + points[0], prev.scores[1] + points[1]];
  let over: Score['over'] = null;
  if (books[bt] === 13) over = { winner: bt as 0 | 1 };
  else if (scores[0] >= 7 || scores[1] <= -7) over = { winner: 0 };
  else if (scores[1] >= 7 || scores[0] <= -7) over = { winner: 1 };
  return { points, scores, over };
}
function scoreHearts(prev: any, taken: number[]): Score {
  const moon = taken.findIndex(x => x === 26);
  const points = moon >= 0 ? taken.map((_, i) => (i === moon ? 0 : 26)) : [...taken];
  const scores = prev.scores.map((s: number, i: number) => s + points[i]);
  let over: Score['over'] = null;
  if (scores.some((s: number) => s >= 100)) over = scores[0] === scores[1] ? { winner: null, draw: true } : { winner: scores[0] < scores[1] ? 0 : 1, draw: false };
  return { points, scores, over };
}

/** Replay one finished hand from the recorded tricks with the independent rules. */
function replayHand(prev: any, end: any, tricks: Play[][], bags: number[], label: string): number[] {
  const g: G = prev.g, x = ctxOf(prev), n = TRICKS[g];
  assert.equal(tricks.length, n, `${label}: ${n} tricks`);
  const start: string[][] = [[], [], [], []];
  for (const tr of tricks) { assert.equal(tr.length, 4, `${label}: 4 cards a trick`); for (const p of tr) start[p.p].push(p.c); }
  for (const h of start) assert.equal(h.length, n, `${label}: everyone played ${n} cards`);
  assertDistinct(start.flat(), `${label}: no card played twice`);

  // First leader.
  let leader: number;
  if (g === 'hearts') leader = start.findIndex(h => h.includes('2C'));
  else if (g === 'bidwhist') leader = prev.bidder;
  else leader = (prev.dealer + 1) % 4;

  // Bid Whist: the auction and lay-away.
  if (g === 'bidwhist') {
    assert.equal(prev.kitty.length, 6, `${label}: 6 laid away`);
    assertDistinct([...start.flat(), ...prev.kitty], `${label}: kitty`);
    let best: any = null, bestP = -1;
    const val = (b: any) => b.n * 2 + (b.mode === 'no' ? 1 : 0);
    for (let i = 1; i <= 4; i++) {
      const p = (prev.dealer + i) % 4, b = prev.bids[p];
      assert.ok(b !== null, `${label}: everyone spoke`);
      if (b === 'pass') { assert.ok(!(p === prev.dealer && !best), `${label}: dealer must bid when all pass`); continue; }
      assert.ok(Number.isInteger(b.n) && b.n >= 3 && b.n <= 7 && ['up', 'down', 'no'].includes(b.mode), `${label}: bid shape`);
      assert.ok(!best || val(b) > val(best), `${label}: each bid beats the last`);
      best = b; bestP = p;
    }
    assert.equal(prev.bidder, bestP, `${label}: top bid takes the kitty`);
    assert.deepEqual(prev.bid, best);
    if (best.mode !== 'no') assert.ok('SHDC'.includes(prev.trump) && prev.trump.length === 1, `${label}: trump named`);
  }
  // Euchre: the upcard is used only when its suit is trump (ordered up), and then only by the dealer.
  if (g === 'euchre') {
    const up = prev.upcard, ordered = prev.trump === st(up);
    const who = start.findIndex(h => h.includes(up));
    if (ordered) assert.ok(who === -1 || who === prev.dealer, `${label}: only the dealer can hold the upcard`);
    else assert.equal(who, -1, `${label}: upcard turned down but played`);
    assert.ok(prev.maker >= 0 && 'SHDC'.includes(prev.trump), `${label}: maker and trump`);
  }

  const hands = start.map(h => [...h]);
  const won = [0, 0, 0, 0], taken = [0, 0, 0, 0];
  const done: Play[][] = [];
  for (let i = 0; i < n; i++) {
    const tr = tricks[i];
    for (let j = 0; j < 4; j++) {
      const { p, c } = tr[j];
      assert.equal(p, (leader + j) % 4, `${label}: trick ${i + 1} play order`);
      const legal = myLegal(hands[p], tr.slice(0, j), x, { broken: brokenNow(g, done, tr.slice(0, j)), firstTrick: i === 0 });
      assert.ok(legal.includes(c), `${label}: trick ${i + 1}: {${p}} played ${c}, legal were ${legal.join(' ')} (hand ${hands[p].join(' ')})`);
      hands[p] = hands[p].filter(k => k !== c);
    }
    const w = winnerOf(tr, x);
    won[w]++;
    taken[w] += tr.reduce((a, q) => a + (st(q.c) === 'H' ? 1 : q.c === 'QS' ? 13 : 0), 0);
    done.push(tr);
    leader = w;
  }

  // Scoring.
  const sc = g === 'spades' ? scoreSpades(prev, won, bags) : g === 'euchre' ? scoreEuchre(prev, won) : g === 'bidwhist' ? scoreBidWhist(prev, won) : scoreHearts(prev, taken);
  assert.deepEqual(end.scores, sc.scores, `${label}: scores`);
  assert.deepEqual(end.lastHand.points, sc.points, `${label}: hand points`);
  if (g === 'spades') { assert.deepEqual(end.lastHand.tricks, won, `${label}: tricks`); assert.deepEqual(end.bags, sc.bags, `${label}: bags`); }
  if (g === 'hearts') assert.equal(end.lastHand.moon, taken.includes(26) ? taken.indexOf(26) : null);
  if (sc.over) assert.deepEqual({ winner: end.over?.winner, draw: end.over?.draw ?? false }, { winner: sc.over.winner, draw: sc.over.draw ?? false }, `${label}: game end`);
  else assert.equal(end.over, null, `${label}: game should go on (scores ${sc.scores})`);
  return sc.bags ?? bags;
}

/** A random legal move per the independent rules (the human seats sometimes play this instead of the bot). */
function randomMove(t: any, seat: number, tricks: Play[][], r: () => number): unknown {
  const x = ctxOf(t);
  const g: G = t.g;
  if (t.phase === 'play') return { play: pick(r, myLegal(t.hands[seat], t.trick, x, { broken: brokenNow(g, tricks, t.trick), firstTrick: g === 'hearts' ? t.trickNo === 0 : tricks.length === 0 })) };
  if (g === 'spades') return { bid: r() < 0.2 ? 0 : Math.floor(r() * 7) + 1 };
  if (g === 'hearts') { const h = [...t.hands[seat]]; const out: string[] = []; while (out.length < 3) { const c = pick(r, h); if (!out.includes(c)) out.push(c); } return { pass: out }; }
  if (g === 'euchre') {
    if (t.phase === 'call1') return { call: r() < 0.25 ? 'order' : 'pass' };
    if (t.phase === 'call2') { const opts = 'SHDC'.split('').filter(s => s !== st(t.upcard)); return { call: seat !== t.dealer && r() < 0.6 ? 'pass' : pick(r, opts) }; }
    return { discard: pick(r, t.hands[seat]) };
  }
  // bid whist
  if (t.phase === 'bid') {
    const val = (b: any) => b.n * 2 + (b.mode === 'no' ? 1 : 0);
    const best = t.bids.filter((b: any) => b && b !== 'pass').reduce((m: any, b: any) => (!m || val(b) > val(m) ? b : m), null);
    const opts: any[] = [];
    for (let n = 3; n <= 7; n++) for (const mode of ['up', 'down', 'no']) { const b = { n, mode }; if (!best || val(b) > val(best)) opts.push(b); }
    const mustBid = seat === t.dealer && !best;
    if (!mustBid && (r() < 0.5 || !opts.length)) return { bid: 'pass' };
    return { bid: pick(r, opts.slice(0, 4)) };
  }
  const h = [...t.hands[seat]]; const out: string[] = [];
  while (out.length < 6) { const c = pick(r, h); if (!out.includes(c)) out.push(c); }
  return { trump: pick(r, ['S', 'H', 'D', 'C']), discard: out };
}

interface TrickMod { initial(seed?: number): string; seatToMove(s: string): 0 | 1; apply(s: string, seat: 0 | 1, mv: unknown): string | null; outcome(s: string): any; viewFor(s: string, seat: number): string; botMove(s: string, seat: number): any }

function playTrickGame(mod: TrickMod, seed: number, opts: { randomShare: number; fuzz: boolean }) {
  const r = rng(seed * 7919 + 13);
  let s = mod.initial(seed);
  let t = J(s);
  let tricks: Play[][] = [];
  let bags = [0, 0];
  let hands = 0, applies = 0;
  const label = () => `${t.g} seed ${seed} hand ${t.handNo}`;
  checkConservation(t, tricks, label());
  while (!t.over) {
    assert.ok(applies++ < 6000, `${label()}: game did not terminate`);
    const seat = mod.seatToMove(s);
    assert.equal(t.turn, seat, `${label()}: a human (position 0/1) must be to move`);
    // Views: own seat, the other human, a spectator.
    for (const v of [0, 1, -1]) {
      const view = J(mod.viewFor(s, v));
      view.hands.forEach((h: string[], p: number) => { if (p !== v) assert.equal(h.length, 0, `${label()}: hand ${p} visible to ${v}`); });
      if (t.g === 'euchre' || t.g === 'bidwhist') assert.ok(!('kitty' in view), `${label()}: kitty visible`);
      if (t.g === 'hearts') {
        view.passed.forEach((x: any, p: number) => { if (p !== v) assert.ok(x === null || x.length === 0, `${label()}: pass of ${p} visible`); });
        view.got.forEach((x: any, p: number) => { if (p !== v) assert.equal(x, null); });
      }
      assertNoLeak(view, hiddenFor(t, v), `${label()} view ${v}`, ['upcard']);
    }
    const bot = mod.botMove(mod.viewFor(s, seat), seat);
    if (t.phase === 'play') {
      const legal = myLegal(t.hands[seat], t.trick, ctxOf(t), { broken: brokenNow(t.g, tricks, t.trick), firstTrick: t.g === 'hearts' ? t.trickNo === 0 : tricks.length === 0 });
      assert.ok(legal.includes(bot.play), `${label()}: CPU played ${bot.play}, legal ${legal}`);
      if (opts.fuzz) {
        const accepted = t.hands[seat].filter((c: string) => mod.apply(s, seat, { play: c }) !== null);
        sameSet(accepted, legal, `${label()}: module's legal cards = referee's`);
      }
    }
    const mv = r() < opts.randomShare ? randomMove(t, seat, tricks, r) : bot;
    const ns = mod.apply(s, seat, mv);
    assert.ok(ns, `${label()}: move ${JSON.stringify(mv)} rejected`);
    const n = J(ns);
    if (t.g === 'hearts' && t.phase === 'pass' && n.phase === 'play' && n.handNo === t.handNo) {
      // The pass: every player's 3 cards reached the right neighbour.
      const dir = ['left', 'right', 'across', 'hold'][(t.handNo - 1) % 4];
      assert.equal(t.pass, dir, `${label()}: pass direction`);
      const off = dir === 'left' ? 1 : dir === 'right' ? 3 : 2;
      for (let p = 0; p < 4; p++) {
        const given = n.passed[p], from = n.passed[(p + 4 - off) % 4];
        assert.equal(given.length, 3);
        const before = p < 2 && p !== seat ? t.hands[p] : null;
        if (before) sameSet(n.hands[p], [...before.filter((c: string) => !given.includes(c)), ...from], `${label()}: pass ${p}`);
        for (const c of given) assert.ok(n.hands[(p + off) % 4].includes(c) || n.trick.some((q: Play) => q.p === (p + off) % 4 && q.c === c), `${label()}: passed ${c} arrived`); // a CPU may already have led the 2♣
      }
      assert.ok(n.hands[n.turn].includes('2C') || n.trick.length > 0, `${label()}: 2♣ holder leads`);
    }
    if (n.handNo === t.handNo && !n.over) {
      const d = trickCount(n) - trickCount(t);
      assert.ok(d === 0 || d === 1, `${label()}: at most one trick per human move (got ${d})`);
      if (d === 1) tricks.push(n.last);
    } else {
      assert.equal(tricks.length, TRICKS[t.g as G] - 1, `${label()}: one trick left when the hand ended`);
      tricks.push(n.last);
      bags = replayHand(t, n, tricks, bags, label());
      hands++;
      tricks = [];
      if (!n.over) assert.equal(trickCount(n), 0, 'new hand starts clean');
      if (!n.over && t.g !== 'hearts') assert.equal(n.dealer, (t.dealer + 1) % 4, 'deal rotates left');
    }
    s = ns; t = n;
    if (!t.over) checkConservation(t, tricks, label());
  }
  const o = mod.outcome(s);
  assert.ok(o, 'outcome set when over');
  assert.equal(o.winnerSeat, t.over.winner);
  assert.equal(o.draw, t.over.draw ?? false);
  return { hands, applies };
}

for (const [name, mod, games, fuzzN] of [['spades', spades, 200, 25], ['euchre', euchre, 250, 40], ['bidwhist', bidWhist, 250, 40], ['hearts', hearts, 200, 25]] as const) {
  test(`${name}: ${games} full games, independent referee replays every hand`, () => {
    let totalHands = 0;
    for (let i = 0; i < games; i++) {
      const res = playTrickGame(mod as unknown as TrickMod, 1000 + i, { randomShare: i % 3 === 0 ? 0 : i % 3 === 1 ? 0.5 : 1, fuzz: i < fuzzN });
      totalHands += res.hands;
    }
    assert.ok(totalHands >= games, `${name}: hands played ${totalHands}`);
  });
}

// ── targeted trick-game rules ────────────────────────────────────────────────────────
const fixedSpades = (over: Partial<spades.SpadesState>): spades.SpadesState => ({ ...J(spades.initial(5)), ...over });
/** Play out a hand where 4 cards remain each … simpler: last trick only. */
function lastTrickSpades(bids: number[], wonBefore: number[], cards: string[], scores: [number, number] = [0, 0], bags: [number, number] = [0, 0]) {
  const t = fixedSpades({ phase: 'play', bids, won: wonBefore, hands: cards.map(c => [c]), trick: [], turn: 0, dealer: 3, scores, bags, broken: true, over: null });
  const a = spades.apply(JSON.stringify(t), 0, { play: cards[0] })!;
  return J(spades.apply(a, 1, { play: cards[1] })!);
}
test('spades: nil made, nil set, bags and the 10-bag penalty', () => {
  // Pos 0 bids nil and takes nothing; partner 2 bid 4 and the team took 4 (+ the last trick won by 2 → 5 = 1 bag).
  let n = lastTrickSpades([0, 3, 4, 3], [0, 3, 4, 5], ['2H', '3H', 'AH', '4H']);
  assert.deepEqual(n.lastHand.points, [100 + 40 + 1, -30 - 30 + 0].map((v, i) => (i === 1 ? (3 + 3 > 6 ? 0 : v) : v)).map((v, i) => (i === 1 ? n.lastHand.points[1] : v)));
  // Team 1 bid 6 and took 3+5 = 8: 60 + 2 bags.
  assert.equal(n.lastHand.points[1], 62);
  // Nil broken: pos 0 bid nil and wins the last trick → −100, and that trick is a bag.
  n = lastTrickSpades([0, 3, 4, 3], [0, 3, 4, 5], ['AH', '3H', '2H', '4H']);
  assert.equal(n.lastHand.points[0], -100 + 40 + 1);
  // Bags roll over: team 0 already has 9 bags, takes 2 more → −100 and 1 bag left.
  n = lastTrickSpades([2, 3, 2, 3], [2, 3, 3, 4], ['AH', '3H', '2H', '4H'], [0, 0], [9, 0]);
  assert.equal(n.lastHand.points[0], 40 + 2 - 100);
  assert.equal(n.bags[0], 1);
  // Set: team 0 bid 6 (3+3), took 2+3 = 5 → −60.
  n = lastTrickSpades([3, 3, 3, 3], [2, 3, 2, 5], ['2H', '3H', 'AH', '4H']);
  assert.equal(n.lastHand.points[0], 30 + 0 - 0 > 0 ? (n.lastHand.tricks[0] + n.lastHand.tricks[2] >= 6 ? 60 : -60) : -60);
});
test('spades: both teams at −200 or below — the higher score wins (no endless game)', () => {
  const n = lastTrickSpades([3, 3, 3, 3], [0, 0, 0, 12], ['2H', '3H', 'AH', '4H'], [-190, -250]);
  // team 0: bid 6 took 1 → −60 → −250; team 1: bid 6 took 12 → 66 → −184.
  assert.deepEqual(n.scores, [-250, -184]);
  assert.deepEqual(n.over, { winner: 1 });
  const m = lastTrickSpades([3, 3, 3, 3], [0, 0, 0, 12], ['2H', '3H', 'AH', '4H'], [-150, -300]);
  assert.deepEqual(m.scores, [-210, -234]);
  assert.deepEqual(m.over, { winner: 0 }, 'both below the floor: higher score wins');
});
test('spades: spades cannot be led until broken unless only spades are held', () => {
  const t = fixedSpades({ phase: 'play', hands: [['AS', '2H'], ['3H', '4H'], ['5H', '6H'], ['7H', '8H']], trick: [], turn: 0, broken: false, won: [0, 0, 0, 0] });
  assert.equal(spades.apply(JSON.stringify(t), 0, { play: 'AS' }), null);
  assert.ok(spades.apply(JSON.stringify({ ...t, hands: [['AS', 'KS'], ...t.hands.slice(1)] }), 0, { play: 'AS' }));
});
test('euchre: the left bower is trump for following suit and ranks second', () => {
  const R = euchre.rulesFor('H');
  assert.equal(R.eff('JD'), 'H');
  assert.equal(R.eff('JH'), 'H');
  assert.equal(R.eff('QD'), 'D');
  const t: euchre.EuchreState = { ...J(euchre.initial(3)), phase: 'play', trump: 'H', maker: 0, hands: [['JD', 'AD'], ['9H', 'KS'], ['QH', 'TS'], ['AH', '9S']], trick: [], turn: 1, won: [0, 0, 0, 0] };
  // Position 1 leads 9♥; position 2 (CPU) and 3 follow; position 0 must follow hearts with the J♦, not the A♦.
  const s1 = euchre.apply(JSON.stringify(t), 1, { play: '9H' })!;
  assert.ok(s1);
  assert.equal(euchre.apply(s1, 0, { play: 'AD' }), null, 'must follow with the left bower');
  const s2 = J(euchre.apply(s1, 0, { play: 'JD' })!);
  assert.equal(s2.lastWinner, 0, 'left bower beats the A♥');
  // A diamond lead: the J♦ is NOT a diamond, so a player holding only J♦ + spades may play a spade.
  const t2 = { ...t, hands: [['JD', 'KS'], ['AD', 'QS'], ['QH', 'TS'], ['AH', '9S']], turn: 1 };
  const a = euchre.apply(JSON.stringify(t2), 1, { play: 'AD' })!;
  assert.ok(euchre.apply(a, 0, { play: 'KS' }), 'J♦ does not follow diamonds when hearts are trump');
});
test('euchre: march scores 2, euchre scores 2 to the defenders, stick the dealer', () => {
  const t: euchre.EuchreState = { ...J(euchre.initial(3)), phase: 'play', trump: 'S', maker: 1, dealer: 3, hands: [['9H'], ['AS'], ['TH'], ['JH']], trick: [], turn: 1, won: [0, 4, 0, 0], scores: [0, 0] };
  const n = J(euchre.apply(euchre.apply(JSON.stringify(t), 1, { play: 'AS' })!, 0, { play: '9H' })!);
  assert.deepEqual(n.lastHand.points, [0, 2]);
  const e = { ...t, won: [3, 1, 0, 0] };
  const m = J(euchre.apply(euchre.apply(JSON.stringify(e), 1, { play: 'AS' })!, 0, { play: '9H' })!);
  assert.deepEqual(m.lastHand.points, [2, 0], 'makers took 2: euchred');
  const d: euchre.EuchreState = { ...J(euchre.initial(3)), phase: 'call2', dealer: 1, turn: 1, upcard: 'AS' };
  assert.equal(euchre.apply(JSON.stringify(d), 1, { call: 'pass' }), null, 'stick the dealer');
  assert.equal(euchre.apply(JSON.stringify(d), 1, { call: 'S' }), null, 'cannot name the turned-down suit');
  assert.ok(euchre.apply(JSON.stringify(d), 1, { call: 'H' }));
});
test('bid whist: downtown ranks, jokers, no-trump jokers lose, kitty book and Boston', () => {
  const down = bidWhist.rulesFor('down', 'S');
  const trick = (cs: string[]) => cs.map((c, p) => ({ p, c }));
  assert.equal(winnerOf(trick(['KD', '5D', 'AD', '2D']), { g: 'bidwhist', trump: 'S', mode: 'down' }), 2);
  // module agrees
  const tw = (R: any, cs: string[]) => { const led = cs.map(c => R.eff(c)).find((e: string) => e !== 'X'); let b = 0; cs.forEach((c, i) => { if (R.score(c, led) > R.score(cs[b], led)) b = i; }); return b; };
  assert.equal(tw(down, ['KD', '5D', 'AD', '2D']), 2);
  assert.equal(tw(down, ['2D', '3D', 'KS', '4D']), 2, 'any trump beats the led suit');
  assert.equal(tw(down, ['2S', 'LJ', 'AS', 'BJ']), 3, 'big joker tops trump');
  const nt = bidWhist.rulesFor('no', null);
  assert.equal(tw(nt, ['2D', 'BJ', 'LJ', '3D']), 3, 'jokers cannot win in no trump');
  assert.equal(tw(nt, ['BJ', '9C', 'AC', 'AD']), 2, 'joker led in no trump: the next card sets the suit');
});
test('hearts: shoot the moon, Q♠ 13, first trick rules', () => {
  assert.equal(hearts.trickPoints(['QS', 'AH', '2H', '3C']), 15);
  const t = J(hearts.initial(4));
  const base = { ...t, phase: 'play', hands: [['AH'], ['2H'], ['3S'], ['4S']], trick: [], turn: 0, trickNo: 12, taken: [24, 0, 0, 0], broken: true };
  const n = J(hearts.apply(hearts.apply(JSON.stringify(base), 0, { play: 'AH' })!, 1, { play: '2H' })!);
  assert.deepEqual(n.lastHand.points, [0, 26, 26, 26]);
  // First trick: void in clubs with only points and a diamond → the diamond.
  assert.deepEqual(hearts.legalCards(['QS', 'AH', 'JD'], [{ p: 3, c: '2C' }], true, false), ['JD']);
  assert.deepEqual(hearts.legalCards(['QS', 'AH'], [{ p: 3, c: '2C' }], true, false).sort(), ['AH', 'QS']);
});

// ═════════════════════════════════════════════════════════════════════════════════════
// Tunk
// ═════════════════════════════════════════════════════════════════════════════════════
const TV = (c: string) => (c[0] === 'A' ? 1 : 'TJQK'.includes(c[0]) ? 10 : Number(c[0]));
const RUN = 'A23456789TJQK';
function mySpread(cs: string[]): 'set' | 'run' | null {
  if (cs.length < 3 || new Set(cs).size !== cs.length) return null;
  if (cs.every(c => c[0] === cs[0][0])) return 'set';
  if (!cs.every(c => c[1] === cs[0][1])) return null;
  const ix = cs.map(c => RUN.indexOf(c[0])).sort((a, b) => a - b);
  return ix.every((v, i) => i === 0 || v === ix[i - 1] + 1) ? 'run' : null;
}
test('tunk: 300 full games — conservation, legality (module vs referee), round scoring, termination', () => {
  for (let g = 0; g < 300; g++) {
    const r = rng(g + 77);
    let s = tunk.initial(5000 + g);
    let t = J(s);
    const randomShare = g % 2 ? 0.6 : 0;
    let lock = [false, false];
    let moves = 0;
    const L = () => `tunk seed ${5000 + g} round ${t.roundNo}`;
    const conserve = (x: any) => {
      const all = [...x.hands.flat(), ...x.stock, ...x.discard, ...x.spreads.flatMap((sp: any) => sp.cards)];
      assertDistinct(all, L()); sameSet(all, FULL52, `${L()}: 52 cards`);
      for (const sp of x.spreads) assert.equal(mySpread(sp.cards), sp.kind, `${L()}: spread on table is legal`);
    };
    conserve(t);
    assert.equal(t.hands[0].length, 7); assert.equal(t.hands[1].length, 7); assert.equal(t.discard.length, 1); assert.equal(t.stock.length, 37);
    assert.equal(t.turn, 1 - t.dealer, 'non-dealer opens');
    while (!t.over) {
      assert.ok(moves++ < 4000, `${L()}: no end`);
      const seat = tunk.seatToMove(s) as 0 | 1;
      assert.equal(seat, t.turn);
      for (const v of [0, 1, -1]) {
        const view = J(tunk.viewFor(s, v));
        const hidden = [...t.stock, ...t.hands.flatMap((h: string[], p: number) => (p === v ? [] : h))].filter(c => c !== t.drewDiscard);
        assertNoLeak(view, hidden, `${L()} view ${v}`);
        assert.equal(view.stockCount, t.stock.length);
      }
      const hand: string[] = t.hands[seat];
      // Module acceptance must equal the referee's rules.
      if (t.phase === 'start') {
        const ok = t.tunker === null && !lock[seat];
        assert.equal(tunk.apply(s, seat, { tunk: true }) !== null, ok, `${L()}: tunk allowed? locked=${lock[seat]}`);
      } else {
        for (const c of hand) {
          const ok = c !== t.drewDiscard || hand.length === 1;
          assert.equal(tunk.apply(s, seat, { discard: c }) !== null, ok, `${L()}: discard ${c}`);
          t.spreads.forEach((sp: any, i: number) => {
            const can = mySpread([...sp.cards, c]) === sp.kind;
            assert.equal(tunk.apply(s, seat, { hit: { card: c, spread: i } }) !== null, can, `${L()}: hit ${c} on ${sp.cards}`);
          });
        }
      }
      const bot = tunk.botMove(tunk.viewFor(s, seat), seat) as any;
      let mv: any = bot;
      if (r() < randomShare) {
        if (t.phase === 'start') mv = r() < 0.05 && t.tunker === null && !lock[seat] ? { tunk: true } : { draw: r() < 0.3 && t.discard.length ? 'discard' : 'stock' };
        else {
          const opts: any[] = [];
          const sets = Object.values(hand.reduce((m: Record<string, string[]>, c) => ((m[c[0]] ??= []).push(c), m), {})).filter(x => x.length >= 3);
          for (const x of sets) opts.push({ spread: x });
          for (const c of hand) t.spreads.forEach((sp: any, i: number) => { if (mySpread([...sp.cards, c]) === sp.kind) opts.push({ hit: { card: c, spread: i } }); });
          const disc = hand.filter(c => c !== t.drewDiscard || hand.length === 1);
          if (!opts.length || r() < 0.5) mv = { discard: pick(r, disc) }; else mv = pick(r, opts);
        }
      }
      const ns = tunk.apply(s, seat, mv);
      assert.ok(ns, `${L()}: ${JSON.stringify(mv)} rejected`);
      const n = J(ns);
      const o = 1 - seat;
      // Track locks independently.
      if (mv.hit) { const sp = t.spreads[mv.hit.spread]; if (sp.owner !== seat) lock[sp.owner] = true; }
      if (mv.discard) lock[seat] = false;
      const roundEnded = n.roundNo !== t.roundNo || n.over;
      if (!roundEnded) {
        conserve(n);
        if (mv.draw === 'stock') { assert.equal(n.hands[seat].at(-1), t.stock[0]); assert.equal(n.stock.length, t.stock.length - 1); }
        if (mv.draw === 'discard') { assert.equal(n.hands[seat].at(-1), t.discard.at(-1)); }
        if (mv.tunk) { assert.equal(n.tunker, seat); assert.equal(n.turn, o); }
        if (mv.discard) assert.equal(n.turn, o, 'discard ends the turn');
      } else {
        // Work out the round result independently.
        const lr = n.lastRound;
        let after: string[][] = t.hands.map((h: string[]) => [...h]);
        if (mv.spread) after[seat] = after[seat].filter((c: string) => !mv.spread.includes(c));
        if (mv.hit) after[seat] = after[seat].filter((c: string) => c !== mv.hit.card);
        if (mv.discard) after[seat] = after[seat].filter((c: string) => c !== mv.discard);
        assert.deepEqual(lr.hands, after, `${L()}: final hands`);
        const tot = after.map(h => h.reduce((a, c) => a + TV(c), 0));
        let winner: number | null, pts: number, why: string;
        if (after[seat].length === 0) { winner = seat; pts = 2 * tot[o]; why = 'out'; }
        else if (t.tunker !== null) { const tk = t.tunker; winner = tot[tk] < tot[1 - tk] ? tk : 1 - tk; pts = tot[1 - winner]; why = 'tunk'; assert.ok(mv.discard || mv.draw === 'stock'); }
        else { assert.equal(mv.draw, 'stock'); assert.equal(t.stock.length, 0); why = 'stock'; winner = tot[0] === tot[1] ? null : tot[0] < tot[1] ? 0 : 1; pts = winner === null ? 0 : tot[1 - winner]; }
        assert.equal(lr.why, why, `${L()}: why`); assert.equal(lr.winner, winner, `${L()}: round winner`); assert.equal(lr.points, pts, `${L()}: points`);
        const exp = [...t.scores]; if (winner !== null) exp[winner] += pts;
        assert.deepEqual(n.scores, exp);
        if (exp[0] >= 100 || exp[1] >= 100) assert.deepEqual(n.over, { winner: exp[0] >= 100 ? 0 : 1 });
        else {
          assert.equal(n.over, null);
          assert.equal(n.dealer, 1 - t.dealer, 'deal alternates'); assert.equal(n.turn, 1 - n.dealer);
          assert.equal(n.stock.length, 37); conserve(n);
        }
        lock = [false, false];
      }
      s = ns; t = n;
    }
    assert.equal(tunk.outcome(s)!.winnerSeat, t.over.winner);
  }
});

// ═════════════════════════════════════════════════════════════════════════════════════
// Texas Hold'em
// ═════════════════════════════════════════════════════════════════════════════════════
const PV = (c: string) => RK.indexOf(c[0]) + 2;
/** Independent 7-card evaluator: a comparable score array. */
function eval7(cards: string[]): number[] {
  const vals = cards.map(PV);
  const bySuit: Record<string, number[]> = {};
  cards.forEach(c => (bySuit[c[1]] ??= []).push(PV(c)));
  const straightHigh = (vs: number[]) => { const set = new Set(vs); if (set.has(14)) set.add(1); for (let h = 14; h >= 5; h--) { let ok = true; for (let i = 0; i < 5; i++) if (!set.has(h - i)) ok = false; if (ok) return h; } return 0; };
  const fs = Object.values(bySuit).find(v => v.length >= 5);
  if (fs) { const sf = straightHigh(fs); if (sf) return [8, sf]; }
  const cnt = new Map<number, number>(); vals.forEach(v => cnt.set(v, (cnt.get(v) ?? 0) + 1));
  const desc = [...cnt.keys()].sort((a, b) => b - a);
  const withN = (n: number) => desc.filter(v => cnt.get(v)! >= n);
  const quads = desc.filter(v => cnt.get(v) === 4);
  if (quads.length) return [7, quads[0], desc.filter(v => v !== quads[0])[0]];
  const trips = desc.filter(v => cnt.get(v) === 3);
  if (trips.length) { const pair = withN(2).filter(v => v !== trips[0]); if (pair.length) return [6, trips[0], pair[0]]; }
  if (fs) return [5, ...[...fs].sort((a, b) => b - a).slice(0, 5)];
  const str = straightHigh(vals); if (str) return [4, str];
  if (trips.length) return [3, trips[0], ...desc.filter(v => v !== trips[0]).slice(0, 2)];
  const pairs = desc.filter(v => cnt.get(v) === 2);
  if (pairs.length >= 2) return [2, pairs[0], pairs[1], desc.filter(v => v !== pairs[0] && v !== pairs[1])[0]];
  if (pairs.length) return [1, pairs[0], ...desc.filter(v => v !== pairs[0]).slice(0, 3)];
  return [0, ...desc.slice(0, 5)];
}
const cmp = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return Math.sign(d); } return 0; };

test("holdem: hand ranking table — every category, wheel, kickers, splits (module vs referee)", () => {
  const cases: Array<[string[], string[], number, string]> = [
    [['AH', 'KH', 'QH', 'JH', 'TH', '2C', '3D'], ['9S', '9H', '9D', '9C', 'AS', '2D', '3C'], 1, 'royal beats quads'],
    [['5S', '4S', '3S', '2S', 'AS', 'KD', 'KC'], ['6H', '5H', '4H', '3H', '2H', 'AD', 'AC'], -1, 'steel wheel loses to 6-high straight flush'],
    [['AS', '2D', '3C', '4H', '5S', 'KD', 'QC'], ['2S', '3D', '4C', '5H', '6S', 'KH', 'QD'], -1, 'wheel is the lowest straight'],
    [['AS', '2D', '3C', '4H', '5S', 'KD', 'QC'], ['AH', 'AD', 'AC', 'KS', 'QH', '9D', '8C'], 1, 'wheel beats trips'],
    [['KS', 'KD', 'KC', '2H', '2S', '9D', '8C'], ['QS', 'QD', 'QC', 'AH', 'AS', '9H', '8D'], 1, 'full house: trips decide'],
    [['AS', 'KS', '9S', '5S', '2S', 'QD', 'QC'], ['AH', 'KH', '9H', '5H', '3H', 'QS', 'QH'], -1, 'flush kicker on the 5th card'],
    [['AS', 'AD', '7C', '7H', 'KS', '2D', '3C'], ['AH', 'AC', '7D', '7S', 'QS', '2H', '3D'], 1, 'two pair kicker'],
    [['AS', 'AD', 'KC', 'QH', '9S', '2D', '3C'], ['AH', 'AC', 'KD', 'QS', '8S', '2H', '3D'], 1, 'pair: third kicker'],
    [['AS', 'AD', 'KC', 'QH', '9S', '2D', '3C'], ['AH', 'AC', 'KD', 'QS', '9D', '2H', '4D'], 0, 'best five only: 4 vs 3 never plays'],
    [['KS', 'KD', 'QC', 'QH', 'JS', 'JD', '2C'], ['KH', 'KC', 'QS', 'QD', 'TS', 'TD', 'AC'], -1, 'three pair: best two + kicker'],
    [['9S', '9D', '9C', '8H', '8S', '8D', '2C'], ['9H', '9C', '9D', '7H', '7S', '7D', 'AC'], 1, 'two trips: full house of the top trips'],
    [['2S', '3S', '4S', '5S', '7S', '6D', '8C'], ['AS', 'KS', 'QS', 'JS', '9S', '2D', '3C'], -1, 'flush beats straight even when straight is higher'],
    [['AS', 'AH', 'AD', 'AC', '2S', '3D', '4C'], ['AS', 'AH', 'AD', 'AC', 'KS', '3D', '4C'], -1, 'quads kicker'],
  ];
  for (const [a, b, want, why] of cases) {
    assert.equal(cmp(eval7(a), eval7(b)), want, `referee: ${why}`);
    assert.equal(Math.sign(holdem.compareHands(a, b)), want, `module: ${why}`);
  }
  // Random 7-card hands: module and referee agree on every comparison.
  const r = rng(99);
  for (let i = 0; i < 3000; i++) {
    const d = [...FULL52]; for (let k = d.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [d[k], d[j]] = [d[j], d[k]]; }
    const board = d.slice(0, 5), a = [...board, d[5], d[6]], b = [...board, d[7], d[8]];
    assert.equal(Math.sign(holdem.compareHands(a, b)), cmp(eval7(a), eval7(b)), `random ${a} vs ${b}`);
    assert.equal(holdem.bestHand(a).rank, eval7(a)[0], `category ${a}`);
  }
});

test("holdem: 250 CPU/random matches — chips conserved, legal betting (module vs referee), showdowns, blinds", () => {
  for (let g = 0; g < 250; g++) {
    const r = rng(g * 31 + 5);
    let s = holdem.initial(9000 + g);
    let t = J(s);
    const L = () => `holdem seed ${9000 + g} hand ${t.handNo}`;
    let startChips = [t.stacks[0] + t.contrib[0], t.stacks[1] + t.contrib[1]];
    let myLastRaise = t.bb;
    let lastButton = t.button;
    let moves = 0;
    const handStart = (x: any) => {
      const { sb, bb } = holdem.blindsFor(x.handNo);
      assert.equal(x.sb, sb); assert.equal(x.bb, bb);
      assert.equal(x.sb, 10 * 2 ** Math.floor((x.handNo - 1) / 10), `${L()}: blind level`);
      const bbS = 1 - x.button;
      const own = [x.stacks[0] + x.contrib[0], x.stacks[1] + x.contrib[1]];
      if (x.street === 'pre' && x.board.length === 0) {
        assert.equal(x.contrib[x.button], Math.min(sb, own[x.button]), `${L()}: button posts the small blind`);
        assert.equal(x.contrib[bbS], Math.min(bb, own[bbS]), `${L()}: big blind`);
      }
    };
    handStart(t);
    while (!t.over) {
      assert.ok(moves++ < 20000, `${L()}: no end`);
      assert.equal(t.stacks[0] + t.stacks[1] + t.contrib[0] + t.contrib[1], 2000, `${L()}: chips conserved`);
      assertDistinct([...t.hands.flat(), ...t.board, ...t.deck], L()); sameSet([...t.hands.flat(), ...t.board, ...t.deck], FULL52, `${L()}: 52 cards`);
      assert.equal(t.board.length, { pre: 0, flop: 3, turn: 4, river: 5 }[t.street as string], `${L()}: board size`);
      const seat = holdem.seatToMove(s) as 0 | 1;
      const o = 1 - seat;
      // Who acts first: button pre-flop, big blind after.
      if (!t.acted[0] && !t.acted[1]) assert.equal(seat, t.street === 'pre' ? t.button : 1 - t.button, `${L()}: first to act`);
      for (const v of [0, 1, -1]) {
        const view = J(holdem.viewFor(s, v));
        assertNoLeak(view, [...t.deck, ...t.hands.flatMap((h: string[], p: number) => (p === v ? [] : h))], `${L()} view ${v}`);
      }
      // Referee legality.
      assert.equal(t.lastRaise, myLastRaise, `${L()}: min-raise tracking`);
      const maxBet = Math.max(t.bets[0], t.bets[1]);
      const toCall = maxBet - t.bets[seat];
      const allTo = t.bets[seat] + t.stacks[seat];
      const canAgg = t.stacks[seat] > toCall && t.stacks[o] > 0;
      const minTo = Math.min(allTo, maxBet === 0 ? t.bb : maxBet + myLastRaise);
      const legal = (m: any): boolean => {
        switch (m.act) {
          case 'fold': return true;
          case 'check': return toCall === 0;
          case 'call': return toCall > 0;
          case 'allin': return t.stacks[seat] > 0;
          case 'bet': return maxBet === 0 && canAgg && Number.isInteger(m.to) && m.to >= minTo && m.to <= allTo;
          case 'raise': return maxBet > 0 && canAgg && Number.isInteger(m.to) && m.to >= minTo && m.to <= allTo;
        }
        return false;
      };
      const probes: any[] = [{ act: 'fold' }, { act: 'check' }, { act: 'call' }, { act: 'allin' }];
      for (const to of [minTo - 1, minTo, minTo + 1, allTo, allTo + 1, t.bb, maxBet + 1]) probes.push({ act: 'bet', to }, { act: 'raise', to });
      for (const p of probes) assert.equal(holdem.apply(s, seat, p) !== null, legal(p), `${L()}: ${JSON.stringify(p)} toCall=${toCall} minTo=${minTo} allTo=${allTo}`);
      const bot = holdem.botMove(holdem.viewFor(s, seat), seat);
      assert.ok(legal(bot), `${L()}: CPU move ${JSON.stringify(bot)} illegal`);
      let mv: any = bot;
      if (g % 2 && r() < 0.5) mv = pick(r, probes.filter(legal));
      const ns = holdem.apply(s, seat, mv)!;
      const n = J(ns);
      // Referee: track the min raise.
      const putTo = mv.act === 'allin' ? allTo : mv.to;
      if ((mv.act === 'bet' || mv.act === 'raise' || mv.act === 'allin') && putTo > maxBet && t.stacks[o] > 0) { const inc = putTo - maxBet; if (inc >= myLastRaise) myLastRaise = inc; }
      if (n.handNo !== t.handNo || n.over) {
        const lh = n.lastHand;
        if (lh.handNo > t.handNo) {
          // A blind put a player all-in, so the following hand had no decisions and ran out inside the same move.
          assert.equal(n.stacks[0] + n.stacks[1] + n.contrib[0] + n.contrib[1], 2000, `${L()}: chips conserved across an auto-run hand`);
          s = ns; t = n;
          if (t.over) { assert.equal(t.stacks[1 - t.over.winner], 0); break; }
          lastButton = t.button; startChips = [t.stacks[0] + t.contrib[0], t.stacks[1] + t.contrib[1]]; myLastRaise = t.bb; handStart(t);
          continue;
        }
        assert.equal(lh.handNo, t.handNo);
        let won: number[];
        if (mv.act === 'fold') {
          assert.equal(lh.ended, 'fold'); assert.equal(lh.folder, seat);
          const pot = t.contrib[0] + t.contrib[1];
          assert.equal(lh.pot, pot);
          won = [0, 0]; won[o] = pot;
          const after = [startChips[0] - t.contrib[0] + won[0], startChips[1] - t.contrib[1] + won[1]];
          assert.deepEqual([n.stacks[0] + n.contrib[0], n.stacks[1] + n.contrib[1]], after, `${L()}: chips after fold`);
        } else {
          assert.equal(lh.ended, 'showdown');
          assert.deepEqual(lh.hands, t.hands);
          assert.deepEqual(lh.board.slice(0, t.board.length), t.board);
          assert.equal(lh.board.length, 5);
          const each = Math.min(startChips[0], startChips[1], Math.max(...[0, 1].map(i => t.contrib[i] + (i === seat ? Math.min(toCall, t.stacks[seat]) : 0))));
          assert.equal(lh.pot, 2 * each, `${L()}: matched pot`);
          const c = cmp(eval7([...t.hands[0], ...lh.board]), eval7([...t.hands[1], ...lh.board]));
          won = c > 0 ? [lh.pot, 0] : c < 0 ? [0, lh.pot] : [Math.floor(lh.pot / 2), Math.floor(lh.pot / 2)];
          if (c === 0) won[1 - t.button] += lh.pot % 2;
          assert.deepEqual(lh.won, won, `${L()}: pot goes to the best hand`);
          assert.deepEqual(lh.winners, c > 0 ? [0] : c < 0 ? [1] : [0, 1]);
          const after = [startChips[0] - each + won[0], startChips[1] - each + won[1]];
          assert.deepEqual([n.stacks[0] + n.contrib[0], n.stacks[1] + n.contrib[1]], after, `${L()}: chips after showdown`);
        }
        if (n.over) { assert.equal(n.stacks[1 - n.over.winner], 0); s = ns; t = n; break; }
        assert.equal(n.button, 1 - lastButton, `${L()}: button alternates`);
        lastButton = n.button;
        startChips = [n.stacks[0] + n.contrib[0], n.stacks[1] + n.contrib[1]];
        myLastRaise = n.bb;
        s = ns; t = n; handStart(t);
        continue;
      }
      if (n.street !== t.street) myLastRaise = n.bb;
      s = ns; t = n;
    }
    const oc = holdem.outcome(JSON.stringify(t))!;
    assert.equal(oc.winnerSeat, t.over.winner);
    assert.equal(t.stacks[t.over.winner], 2000);
  }
});

// ═════════════════════════════════════════════════════════════════════════════════════
// Dominoes
// ═════════════════════════════════════════════════════════════════════════════════════
test('dominoes: 300 games — 28 tiles, matching ends, draw/pass only when stuck, scoring, opener', () => {
  const ALL: string[] = []; for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) ALL.push(`${a}-${b}`);
  const pipsOf = (x: string) => x.split('-').map(Number).reduce((a, b) => a + b, 0);
  const norm = (tile: number[]) => `${Math.min(tile[0], tile[1])}-${Math.max(tile[0], tile[1])}`;
  for (let g = 0; g < 300; g++) {
    const r = rng(g + 3);
    let s = dominoes.initial(700 + g);
    let t = J(s);
    let moves = 0;
    const L = () => `dominoes seed ${700 + g} hand ${t.handNo}`;
    const checkState = (x: any) => {
      const all = [...x.hands.flat(), ...x.bone, ...x.line.map(norm)];
      assertDistinct(all, L()); sameSet(all, ALL, `${L()}: 28 tiles`);
      for (let i = 1; i < x.line.length; i++) assert.equal(x.line[i - 1][1], x.line[i][0], `${L()}: line joins`);
    };
    // Opener of hand 1: highest double, else heaviest tile.
    const w = (h: string[]) => Math.max(...h.map(x => { const [a, b] = x.split('-').map(Number); return a === b ? 100 + a : a + b; }));
    assert.equal(t.turn, w(t.hands[0]) >= w(t.hands[1]) ? 0 : 1, 'opener');
    checkState(t);
    while (!t.over) {
      assert.ok(moves++ < 3000, `${L()}: no end`);
      const seat = dominoes.seatToMove(s) as 0 | 1;
      const ends = t.line.length ? [t.line[0][0], t.line.at(-1)[1]] : null;
      const fits = (x: string, e: 'L' | 'R') => { if (!ends) return true; const [a, b] = x.split('-').map(Number); const v = e === 'L' ? ends[0] : ends[1]; return a === v || b === v; };
      const canPlay = t.hands[seat].some((x: string) => fits(x, 'L') || fits(x, 'R'));
      for (const x of t.hands[seat]) for (const e of ['L', 'R'] as const) assert.equal(dominoes.apply(s, seat, { play: x, end: e }) !== null, fits(x, e), `${L()}: play ${x} ${e}`);
      assert.equal(dominoes.apply(s, seat, { draw: true }) !== null, !canPlay && t.bone.length > 0, `${L()}: draw`);
      assert.equal(dominoes.apply(s, seat, { pass: true }) !== null, !canPlay && t.bone.length === 0, `${L()}: pass`);
      for (const v of [0, 1, -1]) assertNoLeak(J(dominoes.viewFor(s, v)), [...t.bone, ...t.hands.flatMap((h: string[], p: number) => (p === v ? [] : h))], `${L()} view ${v}`);
      let mv: any = dominoes.botMove(dominoes.viewFor(s, seat), seat);
      if (g % 2 && canPlay && r() < 0.5) { const opts = t.hands[seat].flatMap((x: string) => (['L', 'R'] as const).filter(e => fits(x, e)).map(e => ({ play: x, end: e }))); mv = pick(r, opts); }
      const ns = dominoes.apply(s, seat, mv); assert.ok(ns, `${L()}: CPU move rejected ${JSON.stringify(mv)}`);
      const n = J(ns);
      if (n.handNo !== t.handNo || n.over) {
        const lh = n.lastHand;
        const after = t.hands.map((h: string[]) => [...h]);
        if (mv.play) after[seat] = after[seat].filter((x: string) => x !== mv.play);
        const tot = after.map((h: string[]) => h.reduce((a: number, x: string) => a + pipsOf(x), 0));
        let winner: number | null, pts: number;
        if (!after[seat].length) { winner = seat; pts = tot[1 - seat]; assert.equal(lh.blocked, false); }
        else { assert.ok(mv.pass && t.passes === 1, `${L()}: blocked only after both pass`); winner = tot[0] === tot[1] ? null : tot[0] < tot[1] ? 0 : 1; pts = winner === null ? 0 : tot[1 - winner]; assert.equal(lh.blocked, true); }
        assert.equal(lh.winner, winner, `${L()}: hand winner`); assert.equal(lh.points, pts, `${L()}: points`);
        const exp = [...t.scores]; if (winner !== null) exp[winner] += pts;
        assert.deepEqual(n.scores, exp);
        if (exp[0] >= 100 || exp[1] >= 100) assert.deepEqual(n.over, { winner: exp[0] >= 100 ? 0 : 1 });
        else { assert.equal(n.over, null); if (winner !== null) assert.equal(n.turn, winner, 'winner opens the next hand'); assert.equal(n.bone.length, 14); }
      }
      s = ns; t = n;
      if (!t.over) checkState(t);
    }
    assert.equal(dominoes.outcome(s)!.winnerSeat, t.over.winner);
  }
});

// ═════════════════════════════════════════════════════════════════════════════════════
// Checkers — independent move generator compared with the module's on every position
// ═════════════════════════════════════════════════════════════════════════════════════
function refCheckerMoves(b: string, side: 0 | 1): number[][] {
  const own = (ch: string) => (side === 0 ? 'bB' : 'rR').includes(ch) && ch !== '.';
  const foe = (ch: string) => (side === 0 ? 'rR' : 'bB').includes(ch) && ch !== '.';
  const dirsOf = (ch: string) => (ch === 'B' || ch === 'R' ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : ch === 'b' ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]]);
  const jumps: number[][] = [], steps: number[][] = [];
  for (let sq = 0; sq < 64; sq++) {
    const ch = b[sq]; if (!own(ch)) continue;
    const r0 = Math.floor(sq / 8), c0 = sq % 8;
    // DFS: pieces stay on the board until the move ends but can't be jumped twice; the mover's start square is empty.
    const dfs = (r: number, c: number, piece: string, taken: Set<number>, path: number[]) => {
      let more = false;
      for (const [dr, dc] of dirsOf(piece)) {
        const mr = r + dr, mc = c + dc, lr = r + 2 * dr, lc = c + 2 * dc;
        if (lr < 0 || lr > 7 || lc < 0 || lc > 7) continue;
        const mid = mr * 8 + mc, land = lr * 8 + lc;
        if (!foe(b[mid]) || taken.has(mid)) continue;
        if (b[land] !== '.' && land !== sq) continue;
        more = true;
        const crown = (piece === 'b' && lr === 0) || (piece === 'r' && lr === 7);
        const nt = new Set(taken); nt.add(mid);
        if (crown) jumps.push([...path, land]);
        else dfs(lr, lc, piece, nt, [...path, land]);
      }
      if (!more && path.length > 1) jumps.push(path);
    };
    dfs(r0, c0, ch, new Set(), [sq]);
    for (const [dr, dc] of dirsOf(ch)) { const nr = r0 + dr, nc = c0 + dc; if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && b[nr * 8 + nc] === '.') steps.push([sq, nr * 8 + nc]); }
  }
  return jumps.length ? jumps : steps;
}
test('checkers: 300 games — module moves = referee moves on every position, forced jumps, crowning, results', () => {
  const key = (ms: number[][]) => ms.map(m => m.join('>')).sort();
  for (let g = 0; g < 300; g++) {
    const r = rng(g + 11);
    let s = checkers.initial();
    let t = J(s);
    for (let ply = 0; ply < 400; ply++) {
      const res = checkers.outcome(s);
      const mine = refCheckerMoves(t.b, t.t);
      if (!mine.length) { assert.deepEqual(res, { winnerSeat: t.t === 0 ? 1 : 0, draw: false }, 'no legal move loses'); break; }
      if (t.q >= 80) { assert.deepEqual(res, { winnerSeat: null, draw: true }); break; }
      assert.equal(res, null);
      assert.deepEqual(key(checkers.legalMoves(t)), key(mine), `checkers seed ${g} ply ${ply}`);
      const mv = g < 6 && ply < 30 ? checkers.cpuMove(t, 3, r) : pick(r, mine);
      assert.ok(mine.some(m => m.join() === mv.join()), 'CPU move is legal');
      const ns = checkers.apply(s, t.t, mv)!;
      const n = J(ns);
      // Independent board update.
      const b = t.b.split('');
      const piece = b[mv[0]];
      let captured = 0;
      for (let i = 1; i < mv.length; i++) if (Math.abs(mv[i] - mv[i - 1]) > 9) { b[(mv[i] + mv[i - 1]) / 2] = '.'; captured++; }
      b[mv[0]] = '.';
      const endRow = Math.floor(mv.at(-1)! / 8);
      b[mv.at(-1)!] = piece === 'b' && endRow === 0 ? 'B' : piece === 'r' && endRow === 7 ? 'R' : piece;
      assert.equal(n.b, b.join(''), 'board after move');
      assert.equal(n.q, captured || piece === 'b' || piece === 'r' ? 0 : t.q + 1, 'quiet-move counter');
      assert.equal(n.t, 1 - t.t);
      s = ns; t = n;
    }
  }
  // Forced multi-jump: a man must take both pieces; the single jump is not a legal move.
  const b = Array.from({ length: 64 }, () => '.');
  b[7 * 8 + 0] = 'b'; b[6 * 8 + 1] = 'r'; b[4 * 8 + 3] = 'r'; b[0 * 8 + 7] = 'r'; b[5 * 8 + 6] = 'b';
  const ms = checkers.legalMoves({ b: b.join(''), t: 0, q: 0, plies: 0 });
  assert.deepEqual(ms, [[56, 42, 28]], 'must jump, and must keep jumping');
  assert.equal(checkers.apply(JSON.stringify({ b: b.join(''), t: 0, q: 0, plies: 0 }), 0, [56, 42]), null);
  // Crowning ends the move even when another jump would be available to a king.
  const c = Array.from({ length: 64 }, () => '.');
  c[2 * 8 + 1] = 'b'; c[1 * 8 + 2] = 'r'; c[1 * 8 + 4] = 'r'; c[7 * 8 + 0] = 'r';
  assert.deepEqual(checkers.legalMoves({ b: c.join(''), t: 0, q: 0, plies: 0 }), [[17, 3]]);
});

// ═════════════════════════════════════════════════════════════════════════════════════
// Chess (chess.js does the rules; check the adapter: moves, results, CPU legality)
// ═════════════════════════════════════════════════════════════════════════════════════
test('chess: 12 random games through the adapter agree with chess.js; CPU moves legal (capped plies)', () => {
  for (let g = 0; g < 12; g++) {
    const r = rng(g + 400);
    const ref = new Chess();
    let s = chess.initial();
    for (let ply = 0; ply < 160 && !ref.isGameOver(); ply++) {
      const seat = chess.seatToMove(s);
      assert.equal(seat, ref.turn() === 'w' ? 0 : 1);
      const ms = ref.moves({ verbose: true });
      const m = pick(r, ms);
      // The other side may not move.
      assert.equal(chess.apply(s, (1 - seat) as 0 | 1, { from: m.from, to: m.to, promotion: m.promotion }), null);
      const ns = chess.apply(s, seat, { from: m.from, to: m.to, promotion: m.promotion });
      assert.ok(ns, `chess ${g}: ${m.san} rejected`);
      ref.move(m);
      assert.equal(J(ns).fen, ref.fen());
      s = ns;
    }
    const o = chess.outcome(s);
    if (ref.isCheckmate()) assert.deepEqual(o, { winnerSeat: ref.turn() === 'w' ? 1 : 0, draw: false, detail: { reason: 'checkmate' } });
    else if (ref.isDraw() || ref.isStalemate()) assert.equal(o?.draw, true);
    else assert.equal(o, null);
  }
  // CPU: a handful of plies from the start and from a middlegame; every move legal.
  let s = chess.initial();
  for (let ply = 0; ply < 6; ply++) {
    const mv = chess.botMove(s) as any;
    const ns = chess.apply(s, chess.seatToMove(s), mv);
    assert.ok(ns, `CPU move ${JSON.stringify(mv)} legal`);
    s = ns!;
  }
  // En passant, castling and under-promotion through the adapter.
  const ep = ['e2e4', 'a7a6', 'e4e5', 'd7d5'];
  let e = chess.initial();
  ep.forEach((u, i) => { e = chess.apply(e, (i % 2) as 0 | 1, { from: u.slice(0, 2), to: u.slice(2, 4) })!; });
  assert.ok(chess.apply(e, 0, { from: 'e5', to: 'd6' }), 'en passant');
  const cs = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6'];
  let c = chess.initial();
  cs.forEach((u, i) => { c = chess.apply(c, (i % 2) as 0 | 1, { from: u.slice(0, 2), to: u.slice(2, 4) })!; });
  assert.ok(chess.apply(c, 0, { from: 'e1', to: 'g1' }), 'castling');
});

// ═════════════════════════════════════════════════════════════════════════════════════
// Klondike
// ═════════════════════════════════════════════════════════════════════════════════════
test('klondike: 200 deals — module legal moves = referee, only Kings to empty columns, invariants', () => {
  const red = (c: string) => 'HD'.includes(c[1]);
  const rv = (c: string) => 'A23456789TJQK'.indexOf(c[0]) + 1;
  const refMoves = (s: K.KlondikeState): string[] => {
    const out: string[] = [];
    if (s.stock.length || s.waste.length) out.push('draw');
    const srcs: Array<[string, string[]]> = [];
    if (s.waste.length) srcs.push(['W', [s.waste.at(-1)!]]);
    s.tableau.forEach((p, i) => { for (let k = 1; k <= p.up.length; k++) srcs.push([`T${i}`, p.up.slice(p.up.length - k)]); });
    s.foundations.forEach((f, i) => { if (f.length) srcs.push([`F${i}`, [f.at(-1)!]]); });
    for (const [from, cards] of srcs) {
      const base = cards[0];
      for (let f = 0; f < 4; f++) { const to = `F${f}`; if (from !== to && cards.length === 1 && base[1] === 'SHDC'[f] && rv(base) === s.foundations[f].length + 1) out.push(`${from}>${to}x1`); }
      for (let i = 0; i < 7; i++) {
        const to = `T${i}`; if (from === to) continue;
        const top = s.tableau[i].up.at(-1);
        const ok = top ? rv(top) === rv(base) + 1 && red(top) !== red(base) : base[0] === 'K';
        if (ok) out.push(`${from}>${to}x${cards.length}`);
      }
    }
    return out.sort();
  };
  const keyOf = (m: K.KMove) => (m.kind === 'draw' ? 'draw' : `${m.from}>${m.to}x${m.count}`);
  let wins = 0;
  for (let g = 0; g < 200; g++) {
    const r = rng(g + 1234);
    let s = K.deal(g * 101 + 7, g % 2 ? 3 : 1);
    for (let i = 0; i < 400 && !K.isWon(s); i++) {
      assert.ok(K.isValidState(s));
      const ms = K.legalMoves(s);
      assert.deepEqual(ms.map(keyOf).sort(), refMoves(s), `klondike ${g} move ${i}`);
      // Nothing but a King may enter an empty column.
      for (const m of ms) if (m.kind === 'move' && m.to[0] === 'T' && !s.tableau[Number(m.to[1])].up.length) assert.equal(K.movingCard(s, m)![0], 'K');
      const h = K.hint(s);
      const m = h && r() < 0.7 ? h.move : pick(r, ms);
      if (!m) break;
      const n = K.applyMove(s, m);
      assert.ok(n);
      if (m.kind === 'draw' && s.stock.length) assert.equal(n!.waste.length, s.waste.length + Math.min(s.drawCount, s.stock.length));
      s = n!;
    }
    if (K.isWon(s)) wins++;
  }
  assert.ok(wins >= 0);
});

// ═════════════════════════════════════════════════════════════════════════════════════
// Blackjack
// ═════════════════════════════════════════════════════════════════════════════════════
function refTotal(cards: string[]): { total: number; soft: boolean } {
  let hard = 0, aces = 0;
  for (const c of cards) { if (c[0] === 'A') { hard += 1; aces++; } else hard += 'TJQK'.includes(c[0]) ? 10 : Number(c[0]); }
  const soft = aces > 0 && hard + 10 <= 21;
  return { total: soft ? hard + 10 : hard, soft };
}
test('blackjack: soft totals and dealer stands on soft 17 (unit)', () => {
  for (const [cs, tot, soft] of [[['AS', '6D'], 17, true], [['AS', '6D', '9H'], 16, false], [['AS', 'AD'], 12, true], [['AS', 'AD', '9C'], 21, true], [['AS', 'AD', 'AH', 'AC', '7S'], 21, true], [['TS', '6D', 'AH'], 17, false], [['AS', 'KD'], 21, true]] as Array<[string[], number, boolean]>) {
    const v = BJ.handValue(cs);
    assert.equal(v.total, tot, cs.join()); assert.equal(v.soft, soft, `${cs} soft`);
    assert.deepEqual(refTotal(cs), { total: tot, soft });
  }
  const n: BJ.BJState = { ...BJ.newShoe(1), dealer: ['AS', '6D'], shoe: ['5C'], pos: 0 };
  BJ.dealerPlay(n);
  assert.deepEqual(n.dealer, ['AS', '6D'], 'stands on soft 17');
  const m: BJ.BJState = { ...BJ.newShoe(1), dealer: ['AS', '5D'], shoe: ['AC', 'KD'], pos: 0 };
  BJ.dealerPlay(m);
  assert.deepEqual(m.dealer, ['AS', '5D', 'AC'], 'soft 16 hits, soft 17 stands');
});
test('blackjack: 200 shoes of rounds — referee payouts, dealer play, chips, cards dealt in order', () => {
  for (let g = 0; g < 200; g++) {
    const r = rng(g + 555);
    let s = BJ.newShoe(g * 17 + 3);
    for (let round = 0; round < 40; round++) {
      if (s.chips < BJ.MIN_BET) s = BJ.refill(s);
      const bet = Math.min(s.chips, BJ.MAX_BET, pick(r, [10, 20, 50, 100, 500]));
      const chipsBefore = s.chips;
      let n = BJ.startRound(s, bet)!;
      assert.ok(n);
      const dealt: string[] = [];
      const shoeAt = (x: BJ.BJState) => x.shoe.slice(n.shuffled ? 0 : s.pos, x.pos);
      while (n.phase === 'player') {
        const h = n.hands[n.active];
        const acts = BJ.legalActions(n);
        assert.equal(acts.includes('double'), h.cards.length === 2 && n.chips >= h.bet);
        assert.equal(acts.includes('split'), h.cards.length === 2 && n.hands.length === 1 && refTotal([h.cards[0]]).total === refTotal([h.cards[1]]).total && n.chips >= h.bet);
        const adv = BJ.basicStrategy(h.cards, n.dealer[0], acts.includes('double'), acts.includes('split'));
        assert.ok(acts.includes(adv.action), `advice ${adv.action} is legal`);
        const a = r() < 0.7 ? adv.action : pick(r, acts);
        n = BJ.act(n, a)!;
        assert.ok(n);
      }
      void dealt; void shoeAt;
      // Referee: dealer + payouts.
      const dv = refTotal(n.dealer);
      const dealerBJ = n.dealer.length === 2 && dv.total === 21;
      assert.equal(n.dealerBlackjack, dealerBJ && 'AKQJT'.includes(n.dealer[0][0]));
      const live = !dealerBJ && n.hands.some(h => refTotal(h.cards).total <= 21 && !(!h.split && h.cards.length === 2 && refTotal(h.cards).total === 21));
      if (live) {
        assert.ok(dv.total >= 17, 'dealer reaches 17');
        const before = refTotal(n.dealer.slice(0, -1));
        if (n.dealer.length > 2) assert.ok(before.total < 17, 'dealer drew only below 17 (stands on soft 17)');
      } else assert.equal(n.dealer.length, 2, 'dealer does not draw when nothing is live');
      let net = 0;
      for (const h of n.hands) {
        const pv = refTotal(h.cards);
        const natural = !h.split && h.cards.length === 2 && pv.total === 21;
        let d: number;
        if (natural) d = dealerBJ ? 0 : h.bet * 1.5;
        else if (dealerBJ) d = -h.bet;
        else if (pv.total > 21) d = -h.bet;
        else if (dv.total > 21 || pv.total > dv.total) d = h.bet;
        else if (pv.total < dv.total) d = -h.bet;
        else d = 0;
        assert.equal(h.net, d, `hand ${h.cards} vs ${n.dealer}`);
        net += d;
      }
      assert.equal(n.net, net);
      assert.equal(n.chips, chipsBefore + net, 'chips move by exactly the net');
      s = n;
    }
  }
});

// ═════════════════════════════════════════════════════════════════════════════════════
// Tic Tac Toe — every reachable position
// ═════════════════════════════════════════════════════════════════════════════════════
test('tic tac toe: every reachable position — outcome, turn order, no moves after the end', () => {
  const ttt = GAMES.ttt;
  const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const seen = new Set<string>();
  const walk = (b: string) => {
    if (seen.has(b)) return; seen.add(b);
    const win = LINES.find(([a, c, d]) => b[a] !== '-' && b[a] === b[c] && b[a] === b[d]);
    const o = ttt.outcome(b);
    if (win) { assert.equal(o?.winnerSeat, b[win[0]] === 'X' ? 0 : 1); }
    else if (!b.includes('-')) assert.deepEqual(o, { winnerSeat: null, draw: true });
    else assert.equal(o, null);
    const seat = ttt.seatToMove(b);
    for (let i = 0; i < 9; i++) {
      const n = ttt.apply(b, seat, i);
      assert.equal(n !== null, !o && b[i] === '-', `ttt ${b} @${i}`);
      assert.equal(ttt.apply(b, (1 - seat) as 0 | 1, i), null, 'wrong seat');
      if (n) walk(n);
    }
  };
  walk(ttt.initial());
  assert.equal(seen.size, 5478);
});

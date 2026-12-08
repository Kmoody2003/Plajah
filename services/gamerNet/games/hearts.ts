// Hearts — four players, every player for themselves, pure rules + CPU. Shared by client and server.
//
// House rules: 52 cards, 13 each, aces high, no trump. Before each hand everyone passes 3 cards — to the left, then
// right, then across, then a hold hand with no pass, repeating. Whoever holds the 2♣ leads it to the first trick.
// Follow suit if you can. On the first trick nobody may play a heart or the Q♠ unless they hold nothing else.
// Hearts can't be led until one has been played ("broken"), unless you hold only hearts. Each heart taken is
// 1 point and the Q♠ is 13. Taking all 13 hearts and the Q♠ "shoots the moon": you score 0 and everyone else
// scores 26. When anyone reaches 100 at the end of a hand the game ends; the lowest score wins.
//
// On the Gamer Network the two humans sit at positions 0 and 1 (left of each other); positions 2 and 3 are CPUs
// whose turns run inside apply(). The match winner is the human with the lower final score (equal = a draw).

import { deck52, deal, nextPos, isBotPos, rankIdx, suitOf, pushLog, isCard, ledSuit, trickWinner, type Play, type TrickRules } from './cards';
import { newSeed, parse } from './rng';

export const ID = 'hearts';
export const TARGET = 100;
export const MOON = 26;
export type PassDir = 'left' | 'right' | 'across' | 'hold';
export const PASS_ORDER: PassDir[] = ['left', 'right', 'across', 'hold'];
export const QS = 'QS';
export const TWO_CLUBS = '2C';

export interface HeartsState {
  g: 'hearts';
  rs: number;
  dealer: number;
  handNo: number;
  hands: string[][];
  phase: 'pass' | 'play';
  pass: PassDir;
  passed: (string[] | null)[];
  /** The 3 cards each player received in this hand's pass (shown to their owner only). */
  got: (string[] | null)[];
  turn: number;
  trick: Play[];
  trickNo: number;
  broken: boolean;
  /** Points taken so far this hand, per position. */
  taken: number[];
  scores: number[];
  last: Play[] | null;
  lastWinner: number;
  lastHand: { points: number[]; moon: number | null } | null;
  log: string[];
  over: { winner: 0 | 1 | null; draw: boolean } | null;
}

export const R: TrickRules = {
  trump: null,
  eff: c => suitOf(c),
  score: (c, led) => (suitOf(c) === led ? 100 + rankIdx(c) : rankIdx(c) - 100),
  power: c => rankIdx(c) + 1,
};

export const pointsOf = (c: string) => (suitOf(c) === 'H' ? 1 : c === QS ? 13 : 0);
export const trickPoints = (cs: ReadonlyArray<string>) => cs.reduce((n, c) => n + pointsOf(c), 0);
export const passTarget = (p: number, dir: PassDir) => (dir === 'left' ? (p + 1) % 4 : dir === 'right' ? (p + 3) % 4 : dir === 'across' ? (p + 2) % 4 : p);

/** Cards position-holder may play now. */
export function legalCards(hand: ReadonlyArray<string>, trick: ReadonlyArray<Play>, firstTrick: boolean, broken: boolean): string[] {
  if (firstTrick && !trick.length && hand.includes(TWO_CLUBS)) return [TWO_CLUBS];
  const led = ledSuit(trick, R);
  if (led) {
    const follow = hand.filter(c => suitOf(c) === led);
    if (follow.length) return follow;
    if (firstTrick) { const clean = hand.filter(c => !pointsOf(c)); if (clean.length) return clean; }
    return [...hand];
  }
  if (!broken) { const nonHearts = hand.filter(c => suitOf(c) !== 'H'); if (nonHearts.length) return nonHearts; }
  return [...hand];
}

const sortCards = (cs: string[]) => [...cs].sort((a, b) => 'SHCD'.indexOf(suitOf(a)) - 'SHCD'.indexOf(suitOf(b)) || rankIdx(b) - rankIdx(a));

function newHand(t: HeartsState): HeartsState {
  const dealer = nextPos(t.dealer);
  const d = deal(deck52(), 13, t.rs, nextPos(dealer));
  const pass = PASS_ORDER[t.handNo % 4];
  const n: HeartsState = {
    ...t, rs: d.rs, dealer, handNo: t.handNo + 1, hands: d.hands.map(sortCards), pass, passed: [null, null, null, null], got: [null, null, null, null],
    phase: pass === 'hold' ? 'play' : 'pass', turn: 0, trick: [], trickNo: 0, broken: false, taken: [0, 0, 0, 0],
  };
  if (pass === 'hold') { n.turn = n.hands.findIndex(h => h.includes(TWO_CLUBS)); pushLog(n, `Hand ${n.handNo}: hold — no pass`); }
  return n;
}

export function initialState(seed = newSeed()): HeartsState {
  return newHand({
    g: 'hearts', rs: seed >>> 0, dealer: 3, handNo: 0, hands: [[], [], [], []], phase: 'pass', pass: 'left', passed: [null, null, null, null], got: [null, null, null, null],
    turn: 0, trick: [], trickNo: 0, broken: false, taken: [0, 0, 0, 0], scores: [0, 0, 0, 0], last: null, lastWinner: -1, lastHand: null, log: [], over: null,
  });
}

function doPass(t: HeartsState, p: number, cards: unknown): HeartsState | null {
  if (t.phase !== 'pass' || t.turn !== p || t.passed[p] || !Array.isArray(cards) || cards.length !== 3) return null;
  const set = [...new Set(cards)];
  if (set.length !== 3 || !set.every(c => isCard(c) && t.hands[p].includes(c as string))) return null;
  const passed = [...t.passed]; passed[p] = set as string[];
  let n: HeartsState = { ...t, passed, turn: nextPos(p) };
  if (passed.every(Boolean)) {
    const hands = t.hands.map((h, i) => h.filter(c => !passed[i]!.includes(c)));
    const got: string[][] = [[], [], [], []];
    for (let i = 0; i < 4; i++) { const to = passTarget(i, t.pass); hands[to].push(...passed[i]!); got[to] = passed[i]!; }
    n = { ...n, hands: hands.map(sortCards), got, phase: 'play', turn: hands.findIndex(h => h.includes(TWO_CLUBS)) };
    pushLog(n, `Passed 3 cards ${t.pass}`);
  }
  return n;
}

function scoreHand(t: HeartsState): HeartsState {
  const moon = t.taken.findIndex(x => x === MOON);
  const points = moon >= 0 ? t.taken.map((_, i) => (i === moon ? 0 : MOON)) : [...t.taken];
  const scores = t.scores.map((s, i) => s + points[i]);
  const done: HeartsState = { ...t, scores, lastHand: { points, moon: moon >= 0 ? moon : null } };
  pushLog(done, moon >= 0 ? `{${moon}} shot the moon!` : `Hand ${t.handNo} scored`);
  if (scores.some(s => s >= TARGET)) {
    const [a, b] = [scores[0], scores[1]];
    return { ...done, over: a === b ? { winner: null, draw: true } : { winner: a < b ? 0 : 1, draw: false } };
  }
  return newHand(done);
}

function playCard(t: HeartsState, p: number, c: string): HeartsState | null {
  if (t.phase !== 'play' || t.turn !== p || !t.hands[p].includes(c)) return null;
  if (!legalCards(t.hands[p], t.trick, t.trickNo === 0, t.broken).includes(c)) return null;
  const hands = t.hands.map((h, i) => (i === p ? h.filter(x => x !== c) : h));
  const trick = [...t.trick, { p, c }];
  let n: HeartsState = { ...t, hands, trick, broken: t.broken || suitOf(c) === 'H', turn: nextPos(p) };
  if (trick.length === 4) {
    const w = trickWinner(trick, R);
    const taken = [...n.taken]; taken[w] += trickPoints(trick.map(x => x.c));
    n = { ...n, taken, last: trick, lastWinner: w, trick: [], turn: w, trickNo: t.trickNo + 1 };
    if (n.hands.every(h => h.length === 0)) n = scoreHand(n);
  }
  return n;
}

// ───────────── CPU
/** Pass the Q♠ (unless well guarded), the A♠/K♠, then the highest hearts and the highest other cards. */
export function botPass(hand: ReadonlyArray<string>): string[] {
  const spades = hand.filter(c => suitOf(c) === 'S');
  const guarded = spades.filter(c => rankIdx(c) < rankIdx(QS)).length >= 4;
  const danger = (c: string) => {
    if (c === QS) return guarded ? 5 : 100;
    if (suitOf(c) === 'S' && rankIdx(c) > rankIdx(QS)) return guarded ? 6 : 90;
    return (suitOf(c) === 'H' ? 20 : 0) + rankIdx(c);
  };
  return [...hand].sort((a, b) => danger(b) - danger(a)).slice(0, 3);
}

export function botCard(hand: ReadonlyArray<string>, trick: ReadonlyArray<Play>, firstTrick: boolean, broken: boolean): string {
  const legal = legalCards(hand, trick, firstTrick, broken);
  if (legal.length === 1) return legal[0];
  const hi = (cs: string[]) => [...cs].sort((a, b) => rankIdx(b) - rankIdx(a))[0];
  const lo = (cs: string[]) => [...cs].sort((a, b) => rankIdx(a) - rankIdx(b))[0];
  const led = ledSuit(trick, R);
  if (!led) {
    // Lead low from the suit with the most cards, avoiding hearts and spades above the queen.
    const safe = legal.filter(c => suitOf(c) !== 'H' && !(suitOf(c) === 'S' && rankIdx(c) >= rankIdx(QS)));
    const pool = safe.length ? safe : legal;
    return lo(pool);
  }
  const following = legal.every(c => suitOf(c) === led);
  if (following) {
    // No points can fall on the first trick, so it's a free chance to shed the highest card of the suit.
    if (firstTrick) return hi(legal);
    const best = trick.filter(x => suitOf(x.c) === led).reduce((m, x) => Math.max(m, rankIdx(x.c)), -1);
    const under = legal.filter(c => rankIdx(c) < best);
    // Duck under the winner with the highest card that still loses; the Q♠ goes under a higher spade.
    if (led === 'S' && legal.includes(QS) && best > rankIdx(QS)) return QS;
    if (under.length) return hi(under.filter(c => c !== QS).length ? under.filter(c => c !== QS) : under);
    // Must win: last to play with no points — win high; otherwise take it as cheaply as possible.
    const pts = trickPoints(trick.map(x => x.c));
    const noQ = legal.filter(c => c !== QS);
    return trick.length === 3 && pts === 0 ? hi(noQ.length ? noQ : legal) : lo(noQ.length ? noQ : legal);
  }
  // Void: dump the Q♠, then high spades, then the highest heart, then the highest card.
  if (legal.includes(QS)) return QS;
  const bigSpades = legal.filter(c => suitOf(c) === 'S' && rankIdx(c) > rankIdx(QS));
  if (bigSpades.length) return hi(bigSpades);
  const hearts = legal.filter(c => suitOf(c) === 'H');
  return hi(hearts.length ? hearts : legal);
}

export function botMoveFor(t: Pick<HeartsState, 'phase' | 'hands' | 'trick' | 'trickNo' | 'broken'>, p: number): { pass: string[] } | { play: string } {
  if (t.phase === 'pass') return { pass: botPass(t.hands[p]) };
  return { play: botCard(t.hands[p], t.trick, t.trickNo === 0, t.broken) };
}

const label = (c: string) => `${c[0] === 'T' ? '10' : c[0]}${({ S: '♠', H: '♥', D: '♦', C: '♣' } as Record<string, string>)[c[1]]}`;

/** One short tip for the player at `seat` (their view). */
export function coachTip(viewJson: string, seat: number): string {
  const t = parse<HeartsState>(viewJson); if (!t) return '';
  const hand = t.hands[seat] ?? []; if (!hand.length) return '';
  if (t.phase === 'pass') {
    const pick = botPass(hand).map(label).join(', ');
    return `Pass ${t.pass === 'across' ? 'across' : `to the ${t.pass}`}: get rid of danger cards — the Q♠, A♠, K♠ and high hearts. Try ${pick}.`;
  }
  const first = t.trickNo === 0;
  const legal = legalCards(hand, t.trick, first, t.broken);
  const pick = botCard(hand, t.trick, first, t.broken);
  if (first && !t.trick.length) return 'You hold the 2♣ — it must lead the first trick.';
  const led = ledSuit(t.trick, R);
  if (!led) return !t.broken && legal.length < hand.length ? `Hearts aren't broken yet, so lead another suit. A low card like the ${label(pick)} is safe.` : `Lead low so someone else takes the trick: try the ${label(pick)}.`;
  const pts = trickPoints(t.trick.map(x => x.c));
  if (first && legal.every(c => suitOf(c) === led)) return `No points can be played on the first trick — shed your highest club, the ${label(pick)}.`;
  if (legal.every(c => suitOf(c) === led)) return pts ? `This trick has ${pts} point${pts > 1 ? 's' : ''} in it — play under the winning card if you can (${label(pick)}).` : `Follow ${({ S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' } as Record<string, string>)[led]}. The ${label(pick)} keeps you safe.`;
  if (first) return `You're out of clubs, but no points may be played on the first trick. Throw the ${label(pick)}.`;
  return pick === QS ? 'You\'re out of the suit led — dump the Q♠ on someone else!' : `You can't follow suit — a perfect chance to dump the ${label(pick)}.`;
}

function step(t: HeartsState, p: number, move: any): HeartsState | null {
  if (!move || typeof move !== 'object') return null;
  if ('pass' in move) return doPass(t, p, move.pass);
  if (isCard(move.play)) return playCard(t, p, move.play);
  return null;
}

function runBots(t: HeartsState): HeartsState {
  let n = t, guard = 0;
  while (!n.over && isBotPos(n.turn) && guard++ < 400) n = step(n, n.turn, botMoveFor(n, n.turn)) ?? n;
  return n;
}

// ── GameRules adapter (string state) ──────────────────────────────────────────────
export const initial = (seed?: number) => JSON.stringify(runBots(initialState(seed)));
export const seatToMove = (s: string): 0 | 1 => ((parse<HeartsState>(s)?.turn ?? 0) % 2) as 0 | 1;
export function apply(s: string, seat: 0 | 1, move: unknown): string | null {
  const t = parse<HeartsState>(s); if (!t || t.over || t.turn !== seat) return null;
  const n = step(t, seat, move); return n ? JSON.stringify(runBots(n)) : null;
}
export const outcome = (s: string) => { const t = parse<HeartsState>(s); return t?.over ? { winnerSeat: t.over.winner, draw: t.over.draw, detail: { scores: t.scores } } : null; };
/** Hide the seed, other hands, what others passed, and what others received. */
export function viewFor(s: string, seat: number): string {
  const t = parse<HeartsState>(s); if (!t) return s;
  const out: Record<string, unknown> = {
    ...t, hands: t.hands.map((h, i) => (i === seat ? h : [])), counts: t.hands.map(h => h.length),
    passed: t.passed.map((x, i) => (i === seat ? x : x ? [] : null)), got: t.got.map((x, i) => (i === seat ? x : null)),
  };
  delete out.rs;
  return JSON.stringify(out);
}
export const botMove = (s: string, seat: number) => botMoveFor(parse<HeartsState>(s)!, seat);

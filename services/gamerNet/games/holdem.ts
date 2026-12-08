// Texas Hold'em, heads-up no-limit — PLAY CHIPS ONLY (no real money, nothing to buy). Pure rules + evaluator +
// CPU + coach, shared by client and server.
//
// House rules: each player starts with 1,000 chips. Blinds 10/20, doubling every 10 hands. Heads-up: the button
// posts the small blind and acts first pre-flop; the big blind acts first on the flop, turn and river. The button
// alternates every hand. Streets: 2 hole cards → pre-flop → flop (3) → turn (1) → river (1) → showdown.
// No-limit: the minimum bet is the big blind; a raise must be at least the size of the previous bet/raise on that
// street; anyone may go all-in for whatever they have (an all-in below the minimum is allowed). Once a player is
// all-in and called, the rest of the board is dealt out. Uncalled chips go back. A tie splits the pot, the odd chip
// to the out-of-position player (the big blind). The match ends when one player has every chip.
//
// Moves: {act:'fold'} | {act:'check'} | {act:'call'} | {act:'bet', to} | {act:'raise', to} | {act:'allin'}.
// `to` is the player's TOTAL bet on this street.

import { deck52, RANKS, SUIT_GLYPH, pushLog } from './cards';
import { shuffle, newSeed, parse } from './rng';

export const ID = 'holdem';
export const START_STACK = 1000;
export const SMALL_BLIND = 10;
export const BIG_BLIND = 20;
export const HANDS_PER_LEVEL = 10;

export type Street = 'pre' | 'flop' | 'turn' | 'river';
export interface HoldemHand {
  handNo: number;
  ended: 'fold' | 'showdown';
  board: string[];
  /** Both hole hands, only when the hand went to showdown. */
  hands: [string[], string[]] | null;
  /** Hand names at showdown (null after a fold). */
  names: [string, string] | null;
  winners: (0 | 1)[];
  pot: number;
  /** Chips each seat took from the pot. */
  won: [number, number];
  folder: 0 | 1 | null;
  text: string;
}
export interface HoldemState {
  g: 'holdem';
  rs: number;
  handNo: number;
  button: 0 | 1;
  level: number;
  sb: number;
  bb: number;
  hands: string[][];
  deck: string[];
  board: string[];
  street: Street;
  stacks: [number, number];
  /** Chips each seat has put in on this street. */
  bets: [number, number];
  /** Chips each seat has put in this hand (the pot is their sum). */
  contrib: [number, number];
  turn: 0 | 1;
  /** Size of the last full bet/raise on this street — the minimum raise increment. */
  lastRaise: number;
  acted: [boolean, boolean];
  log: string[];
  lastHand: HoldemHand | null;
  over: { winner: 0 | 1 } | null;
}
export type HoldemMove = { act: 'fold' } | { act: 'check' } | { act: 'call' } | { act: 'bet'; to: number } | { act: 'raise'; to: number } | { act: 'allin' };

// ── hand evaluator ──────────────────────────────────────────────────────────────────
export const HAND_NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'] as const;
export interface HandResult { rank: number; name: string; cards: string[]; score: number[] }

/** Card value 2..14 (ace high). */
export const val = (c: string) => RANKS.indexOf(c[0]) + 2;
export const cardLabel = (c: string) => `${c[0] === 'T' ? '10' : c[0]}${SUIT_GLYPH[c[1]] ?? ''}`;

function eval5(cs: string[]): HandResult {
  const vs = cs.map(val);
  const counts = new Map<number, number>();
  for (const v of vs) counts.set(v, (counts.get(v) ?? 0) + 1);
  // Groups ordered by size then value: the tie-break order.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = cs.every(c => c[1] === cs[0][1]);
  const uniq = [...new Set(vs)].sort((a, b) => b - a);
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
    else if (uniq[0] === 14 && uniq[1] === 5) straightHigh = 5; // A-2-3-4-5 wheel
  }
  const byGroups = () => [...cs].sort((a, b) => (counts.get(val(b))! - counts.get(val(a))!) || val(b) - val(a));
  const byStraight = () => [...cs].sort((a, b) => { const x = val(a) === 14 && straightHigh === 5 ? 1 : val(a), y = val(b) === 14 && straightHigh === 5 ? 1 : val(b); return y - x; });
  const mk = (rank: number, score: number[], cards: string[], name: string = HAND_NAMES[rank]): HandResult => ({ rank, name, cards, score: [rank, ...score] });
  if (straightHigh && flush) return mk(8, [straightHigh], byStraight(), straightHigh === 14 ? 'Royal flush' : 'Straight flush');
  if (groups[0][1] === 4) return mk(7, [groups[0][0], groups[1][0]], byGroups());
  if (groups[0][1] === 3 && groups[1][1] === 2) return mk(6, [groups[0][0], groups[1][0]], byGroups());
  if (flush) return mk(5, [...vs].sort((a, b) => b - a), byGroups());
  if (straightHigh) return mk(4, [straightHigh], byStraight());
  if (groups[0][1] === 3) return mk(3, groups.map(g => g[0]), byGroups());
  if (groups[0][1] === 2 && groups[1][1] === 2) return mk(2, groups.map(g => g[0]), byGroups());
  if (groups[0][1] === 2) return mk(1, groups.map(g => g[0]), byGroups());
  return mk(0, groups.map(g => g[0]), byGroups());
}

const cmpScore = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };

/** The best 5-card hand from 5–7 cards (fewer cards: evaluated as they are, for live "You have:" hints). */
export function bestHand(cards: string[]): HandResult {
  if (cards.length < 5) return partialHand(cards);
  let best: HandResult | null = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const h = eval5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
    if (!best || cmpScore(h.score, best.score) > 0) best = h;
  }
  return best!;
}

/** Pairs/trips/quads only, for fewer than five cards (e.g. just the hole cards). */
function partialHand(cards: string[]): HandResult {
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(val(c), (counts.get(val(c)) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const top = groups[0]?.[1] ?? 0;
  const rank = top === 4 ? 7 : top === 3 ? 3 : top === 2 ? (groups[1]?.[1] === 2 ? 2 : 1) : 0;
  const cs = [...cards].sort((a, b) => (counts.get(val(b))! - counts.get(val(a))!) || val(b) - val(a));
  return { rank, name: HAND_NAMES[rank], cards: cs, score: [rank, ...groups.map(g => g[0])] };
}

/** > 0 when `a` beats `b`, < 0 when it loses, 0 for a tie. Takes results or raw card lists. */
export function compareHands(a: HandResult | string[], b: HandResult | string[]): number {
  const x = Array.isArray(a) ? bestHand(a) : a, y = Array.isArray(b) ? bestHand(b) : b;
  return cmpScore(x.score, y.score);
}

// ── table flow ──────────────────────────────────────────────────────────────────────
export const blindsFor = (handNo: number) => { const level = Math.floor(Math.max(0, handNo - 1) / HANDS_PER_LEVEL); return { level, sb: SMALL_BLIND * 2 ** level, bb: BIG_BLIND * 2 ** level }; };
export const handsUntilRaise = (handNo: number) => HANDS_PER_LEVEL - ((Math.max(1, handNo) - 1) % HANDS_PER_LEVEL);
export const potOf = (t: Pick<HoldemState, 'contrib'>) => t.contrib[0] + t.contrib[1];

function newHand(t: HoldemState, button: 0 | 1): HoldemState {
  const handNo = t.handNo + 1;
  const { level, sb, bb } = blindsFor(handNo);
  const [d, rs] = shuffle(deck52(), t.rs);
  const hands = [[d[0], d[2]], [d[1], d[3]]];
  const bbS = (1 - button) as 0 | 1;
  const stacks: [number, number] = [...t.stacks] as [number, number];
  const bets: [number, number] = [0, 0];
  bets[button] = Math.min(sb, stacks[button]); stacks[button] -= bets[button];
  bets[bbS] = Math.min(bb, stacks[bbS]); stacks[bbS] -= bets[bbS];
  let n: HoldemState = {
    ...t, rs, handNo, button, level, sb, bb, hands, deck: d.slice(4), board: [], street: 'pre', stacks, bets, contrib: [...bets] as [number, number],
    turn: button, lastRaise: bb, acted: [false, false],
  };
  pushLog(n, `Hand ${handNo} · blinds ${sb}/${bb} · {${button}} has the button`);
  // Blinds that put someone all-in: nothing left to decide when the button is all-in or already covers the big blind.
  if (stacks[button] === 0 || (stacks[bbS] === 0 && bets[button] >= bets[bbS])) n = closeStreet(n);
  return n;
}

export function initialState(seed = newSeed()): HoldemState {
  const t: HoldemState = {
    g: 'holdem', rs: seed >>> 0, handNo: 0, button: 1, level: 0, sb: SMALL_BLIND, bb: BIG_BLIND, hands: [[], []], deck: [], board: [], street: 'pre',
    stacks: [START_STACK, START_STACK], bets: [0, 0], contrib: [0, 0], turn: 0, lastRaise: BIG_BLIND, acted: [false, false], log: [], lastHand: null, over: null,
  };
  return newHand(t, 0);
}

function finishHand(t: HoldemState, lastHand: HoldemHand): HoldemState {
  const done: HoldemState = { ...t, lastHand, bets: [0, 0], contrib: [0, 0] };
  pushLog(done, lastHand.text);
  if (done.stacks[0] === 0 || done.stacks[1] === 0) return { ...done, over: { winner: done.stacks[0] === 0 ? 1 : 0 } };
  return newHand(done, (1 - t.button) as 0 | 1);
}

function showdown(t: HoldemState): HoldemState {
  const need = 5 - t.board.length;
  const board = [...t.board, ...t.deck.slice(0, need)];
  const deck = t.deck.slice(need);
  const h0 = bestHand([...t.hands[0], ...board]), h1 = bestHand([...t.hands[1], ...board]);
  const c = compareHands(h0, h1);
  const pot = potOf(t);
  const won: [number, number] = [0, 0];
  let winners: (0 | 1)[];
  if (c > 0) { winners = [0]; won[0] = pot; }
  else if (c < 0) { winners = [1]; won[1] = pot; }
  else {
    winners = [0, 1];
    const half = Math.floor(pot / 2);
    won[0] = won[1] = half;
    won[(1 - t.button) as 0 | 1] += pot - half * 2; // odd chip out of position
  }
  const stacks: [number, number] = [t.stacks[0] + won[0], t.stacks[1] + won[1]];
  const text = winners.length === 2 ? `Split pot of ${pot} · both had ${h0.name.toLowerCase()}` : `{${winners[0]}} won ${pot} with ${(winners[0] === 0 ? h0 : h1).name.toLowerCase()}`;
  return finishHand({ ...t, board, deck, stacks, street: 'river' }, {
    handNo: t.handNo, ended: 'showdown', board, hands: [[...t.hands[0]], [...t.hands[1]]], names: [h0.name, h1.name], winners, pot, won, folder: null, text,
  });
}

/** Betting on this street is done: return uncalled chips, then deal the next street or run it out. */
function closeStreet(t: HoldemState): HoldemState {
  const bets: [number, number] = [...t.bets] as [number, number];
  const stacks: [number, number] = [...t.stacks] as [number, number];
  const contrib: [number, number] = [...t.contrib] as [number, number];
  const hi = bets[0] > bets[1] ? 0 : 1, lo = 1 - hi;
  const extra = bets[hi] - bets[lo];
  if (extra > 0) { bets[hi] -= extra; stacks[hi] += extra; contrib[hi] -= extra; }
  let n: HoldemState = { ...t, bets, stacks, contrib };
  if (stacks[0] === 0 || stacks[1] === 0 || t.street === 'river') return showdown(n);
  const nextStreet: Street = t.street === 'pre' ? 'flop' : t.street === 'flop' ? 'turn' : 'river';
  const k = nextStreet === 'flop' ? 3 : 1;
  n = { ...n, street: nextStreet, board: [...t.board, ...t.deck.slice(0, k)], deck: t.deck.slice(k), bets: [0, 0], acted: [false, false], lastRaise: t.bb, turn: (1 - t.button) as 0 | 1 };
  pushLog(n, `${nextStreet[0].toUpperCase()}${nextStreet.slice(1)}: ${n.board.map(cardLabel).join(' ')}`);
  return n;
}

export interface Legal {
  toCall: number; callAmt: number; canCheck: boolean; canCall: boolean;
  canBet: boolean; canRaise: boolean; minTo: number; maxTo: number; pot: number;
}

/** What `seat` may do right now (works on the redacted view too). */
export function legalFor(t: Pick<HoldemState, 'bets' | 'stacks' | 'lastRaise' | 'bb' | 'contrib'>, seat: number): Legal {
  const o = 1 - seat;
  const toCall = Math.max(0, t.bets[o] - t.bets[seat]);
  const stack = t.stacks[seat];
  const maxTo = t.bets[seat] + stack;
  const opening = Math.max(t.bets[0], t.bets[1]) === 0;
  const canAggress = stack > toCall && t.stacks[o] > 0;
  const minTo = Math.min(maxTo, opening ? t.bb : Math.max(t.bets[0], t.bets[1]) + t.lastRaise);
  return {
    toCall, callAmt: Math.min(toCall, stack), canCheck: toCall === 0, canCall: toCall > 0,
    canBet: canAggress && opening, canRaise: canAggress && !opening, minTo, maxTo, pot: potOf(t),
  };
}

function step(t: HoldemState, seat: 0 | 1, mv: any): HoldemState | null {
  if (t.over || t.turn !== seat || !mv || typeof mv !== 'object') return null;
  const o = (1 - seat) as 0 | 1;
  const L = legalFor(t, seat);
  const bets: [number, number] = [...t.bets] as [number, number];
  const stacks: [number, number] = [...t.stacks] as [number, number];
  const contrib: [number, number] = [...t.contrib] as [number, number];
  const acted: [boolean, boolean] = [...t.acted] as [boolean, boolean];
  let lastRaise = t.lastRaise;
  const put = (to: number) => { const add = to - bets[seat]; bets[seat] = to; stacks[seat] -= add; contrib[seat] += add; };
  let line = '';

  let act = mv.act;
  let to = Number(mv.to);
  if (act === 'allin') {
    if (stacks[seat] <= 0) return null;
    to = L.maxTo;
    if (to <= bets[o] || stacks[o] === 0) act = 'call';
    else act = L.canBet ? 'bet' : 'raise';
    if (act !== 'call') {
      const inc = to - Math.max(bets[0], bets[1]);
      if (inc >= lastRaise) lastRaise = inc;
      put(to); acted[o] = false; line = `{${seat}} went all-in (${to})`;
    }
  } else if (act === 'bet' || act === 'raise') {
    if (act === 'bet' ? !L.canBet : !L.canRaise) return null;
    if (!Number.isInteger(to) || to < L.minTo || to > L.maxTo) return null;
    const inc = to - Math.max(bets[0], bets[1]);
    if (inc >= lastRaise) lastRaise = inc;
    put(to); acted[o] = false;
    line = to === L.maxTo ? `{${seat}} went all-in (${to})` : `{${seat}} ${act === 'bet' ? 'bet' : 'raised to'} ${to}`;
  }

  if (act === 'fold') {
    const pot = potOf(t);
    const won: [number, number] = [0, 0]; won[o] = pot;
    stacks[o] += pot;
    return finishHand({ ...t, stacks, contrib }, {
      handNo: t.handNo, ended: 'fold', board: [...t.board], hands: null, names: null, winners: [o], pot, won, folder: seat, text: `{${seat}} folded · {${o}} won ${pot}`,
    });
  }
  if (act === 'check') { if (!L.canCheck) return null; line = `{${seat}} checked`; }
  else if (act === 'call') {
    if (!L.canCall) return null;
    put(bets[seat] + L.callAmt);
    line = stacks[seat] === 0 ? `{${seat}} called all-in (${L.callAmt})` : `{${seat}} called ${L.callAmt}`;
  } else if (!line) return null;

  acted[seat] = true;
  let n: HoldemState = { ...t, bets, stacks, contrib, acted, lastRaise, turn: o };
  pushLog(n, line);
  const level = bets[0] === bets[1];
  const done = (level && acted[0] && acted[1])
    || (level && act === 'call' && stacks[o] === 0)
    || (stacks[seat] === 0 && bets[seat] <= bets[o] && act === 'call');
  if (done) n = closeStreet(n);
  return n;
}

// ── CPU ─────────────────────────────────────────────────────────────────────────────
/** Deterministic 0..1 noise from the visible spot (the bot never sees the seed). */
function noise(t: HoldemState, seat: number, salt = 0): number {
  const s = `${t.handNo}|${t.street}|${(t.hands[seat] ?? []).join('')}|${t.board.join('')}|${t.bets.join(',')}|${salt}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

/** Chen-style starting-hand points (roughly -1..20). */
export function preflopScore(hole: string[]): number {
  if (hole.length < 2) return 0;
  const [a, b] = [...hole].sort((x, y) => val(y) - val(x));
  const hi = val(a), lo = val(b);
  const pts = (v: number) => (v === 14 ? 10 : v === 13 ? 8 : v === 12 ? 7 : v === 11 ? 6 : v / 2);
  if (hi === lo) return Math.max(5, pts(hi) * 2);
  let s = pts(hi);
  if (a[1] === b[1]) s += 2;
  const gap = hi - lo - 1;
  s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && hi < 12) s += 1;
  return s;
}

export interface Draws { flush: boolean; straight: boolean; outs: number }
export function drawsFor(hole: string[], board: string[]): Draws {
  const all = [...hole, ...board];
  let flush = false;
  for (const s of 'SHDC') { const n = all.filter(c => c[1] === s).length; if (n === 4 && hole.some(c => c[1] === s)) flush = true; }
  const vs = new Set(all.map(val)); if (vs.has(14)) vs.add(1);
  let straight = false;
  for (let lo = 1; lo <= 10; lo++) {
    const win = [0, 1, 2, 3, 4].map(i => lo + i);
    const have = win.filter(v => vs.has(v)).length;
    if (have === 4 && hole.some(c => win.includes(val(c)) || (val(c) === 14 && win.includes(1)))) straight = true;
  }
  const outs = (flush ? 9 : 0) + (straight ? (flush ? 6 : 8) : 0);
  return { flush, straight, outs };
}

/** 0 nothing, 1 weak pair, 2 top pair / overpair / two pair, 3 trips or better (that uses your cards). */
export function madeStrength(hole: string[], board: string[]): { level: number; hand: HandResult; topPair: boolean; overpair: boolean } {
  const hand = bestHand([...hole, ...board]);
  const hv = hole.map(val);
  const sc = hand.score;
  const topBoard = Math.max(0, ...board.map(val));
  let level = 0, topPair = false, overpair = false;
  switch (hand.rank) {
    case 0: break;
    case 1: // the pair must use one of your cards
      if (hv.includes(sc[1])) { overpair = sc[1] > topBoard && hv[0] === hv[1]; topPair = sc[1] >= topBoard; level = topPair ? 2 : 1; }
      break;
    case 2: if (hv.includes(sc[1]) || hv.includes(sc[2])) level = 2; break;
    case 3: case 7: if (hv.includes(sc[1])) level = 3; break;
    default: // straight, flush, full house, straight flush: better than the board alone
      level = board.length < 5 || compareHands(hand, bestHand(board)) > 0 ? 3 : 0;
  }
  return { level, hand, topPair, overpair };
}

function sized(t: HoldemState, seat: number, L: Legal, to: number): HoldemMove {
  const target = Math.round(Math.max(L.minTo, Math.min(L.maxTo, to)));
  if (target >= L.maxTo || L.maxTo - target < t.bb) return { act: 'allin' };
  return L.canBet ? { act: 'bet', to: target } : { act: 'raise', to: target };
}

export function botMoveFor(t: HoldemState, seat: number): HoldemMove {
  const L = legalFor(t, seat);
  const hole = t.hands[seat] ?? [];
  const o = 1 - seat;
  const aggr = L.canBet || L.canRaise;
  const passive = (): HoldemMove => (L.canCheck ? { act: 'check' } : { act: 'fold' });
  const r = noise(t, seat);
  const pot = L.pot;
  const facing = Math.max(t.bets[0], t.bets[1]);
  const odds = L.toCall / (pot + L.toCall || 1);

  if (t.street === 'pre') {
    const s = preflopScore(hole);
    const shortStack = t.stacks[seat] + t.bets[seat] <= 10 * t.bb;
    if (shortStack && s >= 8 && aggr) return { act: 'allin' };
    if (s >= 10) {
      if (aggr && facing < 8 * t.bb) return sized(t, seat, L, Math.max(3 * t.bb, facing * 3));
      if (s >= 12 && aggr) return { act: 'allin' };
      return L.canCall ? { act: 'call' } : { act: 'check' };
    }
    if (s >= 7) {
      if (L.canCheck) return aggr && r < 0.4 ? sized(t, seat, L, 3 * t.bb) : { act: 'check' };
      if (L.toCall <= 4 * t.bb || odds < 0.3) return { act: 'call' };
      return { act: 'fold' };
    }
    if (s >= 5) {
      if (L.canCheck) return { act: 'check' };
      return L.toCall <= t.bb ? { act: 'call' } : { act: 'fold' };
    }
    if (L.canCheck) return aggr && r < 0.08 ? sized(t, seat, L, 3 * t.bb) : { act: 'check' };
    return L.toCall <= t.sb && r < 0.5 ? { act: 'call' } : { act: 'fold' };
  }

  const { level } = madeStrength(hole, t.board);
  const d = t.street === 'river' ? { flush: false, straight: false, outs: 0 } : drawsFor(hole, t.board);
  const frac = 0.5 + r * 0.25; // ½ to ¾ pot
  if (L.canCall) {
    if (level >= 3) return aggr && r < 0.7 ? sized(t, seat, L, t.bets[o] + (pot + L.toCall) * frac) : { act: 'call' };
    if (level === 2) return aggr && r < 0.2 ? sized(t, seat, L, t.bets[o] + (pot + L.toCall) * frac) : odds < 0.45 ? { act: 'call' } : r < 0.5 ? { act: 'call' } : { act: 'fold' };
    if (level === 1) return odds < 0.3 ? { act: 'call' } : { act: 'fold' };
    if (d.outs) return odds < (t.street === 'flop' ? 0.34 : 0.22) ? { act: 'call' } : { act: 'fold' };
    if (aggr && r < 0.04) return sized(t, seat, L, t.bets[o] + (pot + L.toCall) * 0.75);
    return { act: 'fold' };
  }
  // Nobody has bet yet (or it's checked to us).
  if (!aggr) return passive();
  if (level >= 2) return sized(t, seat, L, t.bets[seat] + pot * frac);
  if (level === 1) return r < 0.5 ? sized(t, seat, L, t.bets[seat] + pot * 0.5) : { act: 'check' };
  if (d.outs) return r < 0.35 ? sized(t, seat, L, t.bets[seat] + pot * 0.5) : { act: 'check' };
  return r < 0.15 ? sized(t, seat, L, t.bets[seat] + pot * 0.5) : { act: 'check' };
}

// ── coach ───────────────────────────────────────────────────────────────────────────
const VNAME: Record<number, string> = { 14: 'Ace', 13: 'King', 12: 'Queen', 11: 'Jack', 10: 'Ten' };
const vName = (v: number) => VNAME[v] ?? String(v);
const plural = (v: number) => (v === 6 ? 'Sixes' : `${vName(v)}s`);

/** One short sentence of advice for the spot `seat` is in (works on the redacted view). */
export function coachTip(viewJson: string, seat: number): string {
  const t = parse<HoldemState>(viewJson);
  if (!t) return 'Deal a hand to get started — play chips only.';
  if (t.over) return t.over.winner === seat ? 'You won every chip — well played!' : 'Out of chips — start a rematch and pick your spots.';
  const hole = t.hands[seat] ?? [];
  if (t.turn !== seat) return 'Watch how your opponent bets — big bets usually mean strong hands.';
  const L = legalFor(t, seat);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  if (t.street === 'pre') {
    const [a, b] = [...hole].sort((x, y) => val(y) - val(x));
    if (!a || !b) return 'Wait for your cards.';
    const s = preflopScore(hole);
    const suited = a[1] === b[1];
    const nm = val(a) === val(b) ? `A pair of ${plural(val(a)).toLowerCase()}` : `${vName(val(a))}-${vName(val(b))}${suited ? ' suited' : ' offsuit'}`;
    if (s >= 10) return `${nm} is a strong starting hand: raise.`;
    if (s >= 7) return L.canCheck ? `${nm} is playable — check or put in a small raise.` : `${nm} is playable — calling a normal raise is fine.`;
    if (s >= 5) return L.canCheck ? `${nm} is marginal — check and see a free flop.` : `${nm} is marginal — only call if it's cheap.`;
    return L.canCheck ? `${nm} is weak — check, it's free.` : `${nm} is weak — folding is fine here.`;
  }
  const { level, hand, topPair, overpair } = madeStrength(hole, t.board);
  const d = t.street === 'river' ? { flush: false, straight: false, outs: 0 } : drawsFor(hole, t.board);
  if (L.canCall) {
    if (level >= 3) return `You have ${hand.name.toLowerCase()} — strong enough to raise.`;
    const need = L.toCall / (L.pot + L.toCall);
    if (level === 0 && d.outs) {
      const odds = Math.min(0.99, d.outs * (t.street === 'flop' ? 4 : 2) / 100);
      return `You have a ${d.flush ? 'flush' : 'straight'} draw (~${pct(odds)}); to call ${L.toCall} into ${L.pot} you need ${pct(need)}.`;
    }
    return `To call ${L.toCall} into a pot of ${L.pot} you need to win ${pct(need)} of the time.`;
  }
  if (level >= 3) return `You have ${hand.name.toLowerCase()} — bet about ¾ of the pot to build it.`;
  if (level === 2) return `You have ${overpair ? 'an overpair' : topPair && hand.rank === 1 ? 'top pair' : hand.name.toLowerCase()} — a bet of about half the pot is solid.`;
  if (level === 1) return 'You have a small pair — checking keeps the pot under control.';
  if (d.outs) return `You have a ${d.flush ? 'flush' : 'straight'} draw with ${d.outs} outs — a small bet or a free card both work.`;
  return 'Nothing yet — checking is fine; bluff only now and then.';
}

// ── GameRules adapter (string state) ──────────────────────────────────────────────
export const initial = (seed?: number) => JSON.stringify(initialState(seed));
export const seatToMove = (s: string): 0 | 1 => parse<HoldemState>(s)?.turn ?? 0;
export function apply(s: string, seat: 0 | 1, move: unknown): string | null {
  const t = parse<HoldemState>(s); if (!t) return null;
  const n = step(t, seat, move); return n ? JSON.stringify(n) : null;
}
export const outcome = (s: string) => { const t = parse<HoldemState>(s); return t?.over ? { winnerSeat: t.over.winner, draw: false, detail: { stacks: t.stacks, hands: t.handNo } } : null; };
export function viewFor(s: string, seat: number): string {
  const t = parse<HoldemState>(s); if (!t) return s;
  const out: Record<string, unknown> = { ...t, hands: t.hands.map((h, i) => (i === seat ? h : [])), counts: t.hands.map(h => h.length), deck: [] };
  delete out.rs;
  return JSON.stringify(out);
}
export const botMove = (s: string, seat: number) => botMoveFor(parse<HoldemState>(s)!, seat);

// Blackjack — pure rules for Plajah's solo table. Play chips only: no real money, nothing to buy.
//
// House rules (the lessons teach exactly these):
//   6-deck shoe, reshuffled once 75% has been dealt. Bets 10..500. Start with 1,000 chips.
//   Blackjack pays 3 to 2. Dealer peeks when showing an Ace or a 10-value card; dealer blackjack beats
//   everything except a player blackjack (push). Dealer stands on all 17s (soft 17 too), hits 16 or less.
//   Double on any first two cards (also after a split). Split one pair of same-value cards, once per round;
//   split Aces get one card each, and 21 on a split hand is not a blackjack. No insurance, no surrender.
//
// Cards use the shared codes ('AS', 'TH', '9C'). The shoe is a fixed array; `pos` is the next card to deal.

import { shuffle } from '../rng';
import { deck52 } from '../cards';

export const DECKS = 6;
export const START_CHIPS = 1000;
export const MIN_BET = 10;
export const MAX_BET = 500;
export const CHIP_VALUES = [10, 25, 100, 500] as const;
export const RESHUFFLE_AT = 0.75;

export type Action = 'hit' | 'stand' | 'double' | 'split';
export type HandResult = 'win' | 'lose' | 'push' | 'blackjack';

export interface BJHand {
  cards: string[];
  bet: number;
  doubled: boolean;
  /** This hand came from a split (21 here is not a blackjack). */
  split: boolean;
  /** Split Aces: one card each, no more actions. */
  splitAces: boolean;
  done: boolean;
  result: HandResult | null;
  /** Chips won (+) or lost (−) on this hand once settled. */
  net: number;
}

export interface BJState {
  shoe: string[];
  pos: number;
  rs: number;
  chips: number;
  phase: 'bet' | 'player' | 'done';
  dealer: string[];
  hands: BJHand[];
  active: number;
  lastBet: number;
  round: number;
  /** The shoe was reshuffled at the start of this round. */
  shuffled: boolean;
  dealerBlackjack: boolean;
  /** Net chips for the round (settled rounds only). */
  net: number;
}

export interface HandValue { total: number; soft: boolean; blackjack: boolean; bust: boolean }

export const cardValue = (c: string) => (c[0] === 'A' ? 11 : 'TJQK'.includes(c[0]) ? 10 : Number(c[0]));

/** Best total for a hand. `soft` = an Ace still counts as 11. `blackjack` = exactly two cards making 21
 *  (callers that know the hand came from a split must not treat that as a blackjack). */
export function handValue(cards: ReadonlyArray<string>): HandValue {
  let total = 0, aces = 0;
  for (const c of cards) { const v = cardValue(c); total += v; if (v === 11) aces++; }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0, blackjack: cards.length === 2 && total === 21, bust: total > 21 };
}

/** "Soft 17", "Hard 12", "Blackjack", "Bust 24". */
export function totalLabel(cards: ReadonlyArray<string>, fromSplit = false): string {
  const v = handValue(cards);
  if (v.blackjack && !fromSplit) return 'Blackjack';
  if (v.bust) return `Bust ${v.total}`;
  return v.soft && v.total < 21 ? `Soft ${v.total}` : `${v.total}`;
}

function freshShoe(rs: number): [string[], number] {
  const cards: string[] = [];
  for (let d = 0; d < DECKS; d++) cards.push(...deck52());
  return shuffle(cards, rs);
}

/** A new table: shuffled 6-deck shoe and a full stack of play chips. */
export function newShoe(seed: number, chips = START_CHIPS): BJState {
  const [shoe, rs] = freshShoe(seed >>> 0);
  return { shoe, pos: 0, rs, chips, phase: 'bet', dealer: [], hands: [], active: 0, lastBet: 0, round: 0, shuffled: false, dealerBlackjack: false, net: 0 };
}

/** True when 75% of the shoe has been dealt; the next round starts with a reshuffle. */
export const needsShuffle = (s: BJState) => s.pos >= s.shoe.length * RESHUFFLE_AT;

/** Back to a full stack of play chips (only between rounds). */
export function refill(s: BJState): BJState {
  return s.phase === 'player' ? s : { ...s, chips: START_CHIPS };
}

function clone(s: BJState): BJState {
  return { ...s, dealer: [...s.dealer], hands: s.hands.map(h => ({ ...h, cards: [...h.cards] })) };
}

function draw(n: BJState): string {
  if (n.pos >= n.shoe.length) { const [shoe, rs] = freshShoe(n.rs); n.shoe = shoe; n.rs = rs; n.pos = 0; n.shuffled = true; }
  return n.shoe[n.pos++];
}

const newHand = (cards: string[], bet: number, split = false, splitAces = false): BJHand =>
  ({ cards, bet, doubled: false, split, splitAces, done: false, result: null, net: 0 });

const isNatural = (h: BJHand) => !h.split && handValue(h.cards).blackjack;

/** Place a bet and deal. Null if the bet is outside 10..500, more than your chips, or a round is in play. */
export function startRound(s: BJState, bet: number): BJState | null {
  if (s.phase === 'player') return null;
  if (!Number.isInteger(bet) || bet < MIN_BET || bet > MAX_BET || bet > s.chips) return null;
  const n = clone(s);
  n.shuffled = false;
  if (needsShuffle(n)) { const [shoe, rs] = freshShoe(n.rs); n.shoe = shoe; n.rs = rs; n.pos = 0; n.shuffled = true; }
  n.chips -= bet; n.round++; n.lastBet = bet; n.net = 0; n.dealerBlackjack = false; n.active = 0;
  const p1 = draw(n), d1 = draw(n), p2 = draw(n), d2 = draw(n);
  n.hands = [newHand([p1, p2], bet)];
  n.dealer = [d1, d2]; // dealer[0] is the up card, dealer[1] the hole card
  n.phase = 'player';
  // Peek: only an Ace or 10-value up card can hide a blackjack.
  n.dealerBlackjack = cardValue(d1) >= 10 && handValue(n.dealer).blackjack;
  if (n.dealerBlackjack || isNatural(n.hands[0])) { n.hands[0].done = true; return finish(n); }
  return n;
}

/** What the active hand may do right now. */
export function legalActions(s: BJState): Action[] {
  if (s.phase !== 'player') return [];
  const h = s.hands[s.active];
  if (!h || h.done) return [];
  const out: Action[] = ['hit', 'stand'];
  if (h.cards.length === 2 && s.chips >= h.bet) out.push('double');
  if (h.cards.length === 2 && s.hands.length === 1 && cardValue(h.cards[0]) === cardValue(h.cards[1]) && s.chips >= h.bet) out.push('split');
  return out;
}

/** Take an action on the active hand. Null if illegal. When the last hand finishes the dealer plays and
 *  the round settles (phase 'done'). */
export function act(s: BJState, a: Action): BJState | null {
  if (!legalActions(s).includes(a)) return null;
  const n = clone(s);
  const h = n.hands[n.active];
  if (a === 'hit') {
    h.cards.push(draw(n));
    if (handValue(h.cards).total >= 21) h.done = true;
  } else if (a === 'stand') {
    h.done = true;
  } else if (a === 'double') {
    n.chips -= h.bet; h.bet *= 2; h.doubled = true;
    h.cards.push(draw(n));
    h.done = true;
  } else {
    n.chips -= h.bet;
    const [c1, c2] = h.cards;
    const aces = c1[0] === 'A';
    const h1 = newHand([c1, draw(n)], h.bet, true, aces);
    const h2 = newHand([c2, draw(n)], h.bet, true, aces);
    for (const x of [h1, h2]) if (aces || handValue(x.cards).total >= 21) x.done = true;
    n.hands = [h1, h2];
  }
  while (n.active < n.hands.length && n.hands[n.active].done) n.active++;
  if (n.active >= n.hands.length) return finish(n);
  return n;
}

/** Dealer draws to 17 or more (stands on soft 17). Mutates the working copy. */
export function dealerPlay(n: BJState): BJState {
  while (handValue(n.dealer).total < 17) n.dealer.push(draw(n));
  return n;
}

/** Score every hand, pay out, end the round. Mutates the working copy. */
export function settle(n: BJState): BJState {
  const dv = handValue(n.dealer);
  let net = 0;
  for (const h of n.hands) {
    const pv = handValue(h.cards);
    let r: HandResult, d: number;
    if (isNatural(h)) { if (n.dealerBlackjack) { r = 'push'; d = 0; } else { r = 'blackjack'; d = h.bet * 1.5; } }
    else if (n.dealerBlackjack) { r = 'lose'; d = -h.bet; }
    else if (pv.bust) { r = 'lose'; d = -h.bet; }
    else if (dv.bust || pv.total > dv.total) { r = 'win'; d = h.bet; }
    else if (pv.total < dv.total) { r = 'lose'; d = -h.bet; }
    else { r = 'push'; d = 0; }
    h.result = r; h.net = d; h.done = true;
    n.chips += h.bet + d;
    net += d;
  }
  n.net = net;
  n.phase = 'done';
  n.active = n.hands.length;
  return n;
}

function finish(n: BJState): BJState {
  // The dealer only draws if some hand is still live and isn't a natural blackjack.
  const live = !n.dealerBlackjack && n.hands.some(h => !handValue(h.cards).bust && !isNatural(h));
  if (live) dealerPlay(n);
  return settle(n);
}

/** 'win' | 'loss' | 'draw' for a settled round, from its net chips. */
export const roundOutcome = (s: BJState): 'win' | 'loss' | 'draw' => (s.net > 0 ? 'win' : s.net < 0 ? 'loss' : 'draw');

// ── Basic strategy: 6 decks, dealer stands on soft 17, double after split, no surrender ──────────────
export interface Advice { action: Action; why: string }

const upName = (d: number) => (d === 11 ? 'an Ace' : d === 10 ? 'a 10' : d === 8 ? 'an 8' : `a ${d}`);

/** The correct basic-strategy play and why. `canDouble`/`canSplit` say whether those are allowed now;
 *  when they aren't, you get the best fallback (e.g. soft 18 vs 5 stands instead of doubling). */
export function basicStrategy(playerCards: ReadonlyArray<string>, dealerUp: string, canDouble: boolean, canSplit: boolean): Advice {
  const d = cardValue(dealerUp);
  const up = upName(d);
  const weak = d >= 2 && d <= 6;
  const v = handValue(playerCards);
  const dbl = (why: string, fallback: Action, fbWhy: string): Advice =>
    canDouble ? { action: 'double', why } : { action: fallback, why: fbWhy };

  if (v.bust) return { action: 'stand', why: 'This hand is already over 21.' };
  if (v.total === 21) return { action: 'stand', why: 'Stand: you have 21 — nothing beats it.' };

  // Pairs
  if (canSplit && playerCards.length === 2 && cardValue(playerCards[0]) === cardValue(playerCards[1])) {
    const p = cardValue(playerCards[0]);
    const split = (why: string): Advice => ({ action: 'split', why });
    if (p === 11) return split('Split Aces: two hands starting at 11 are far better than one soft 12.');
    if (p === 8) return split('Split 8s: 16 is the worst hand in blackjack; two hands starting at 8 do much better.');
    if (p === 10) return { action: 'stand', why: 'Stand: 20 is a great hand — never split tens.' };
    if (p === 9) {
      if (d === 7) return { action: 'stand', why: 'Stand on 18: the dealer shows a 7 and most likely ends on 17, which 18 beats.' };
      if (d === 10 || d === 11) return { action: 'stand', why: `Stand on 18: splitting 9s into ${up} loses more than keeping 18.` };
      return split(`Split 9s: against ${up} two hands starting at 9 win more than one 18.`);
    }
    if (p === 7 && d <= 7) return split(`Split 7s: 14 is a weak total, and ${up} gives each 7 a fair chance.`);
    if (p === 6 && d <= 6) return split(`Split 6s: the dealer shows ${up}, a weak card that busts often, so put more chips out.`);
    if (p === 4 && (d === 5 || d === 6)) return split(`Split 4s: the dealer shows ${up}, the weakest up cards — two hands starting at 4 earn more.`);
    if ((p === 2 || p === 3) && d <= 7) return split(`Split ${p}s: against ${up} two small hands beat one weak ${p * 2}.`);
    // 5s and the rest fall through to the total.
  }

  // Soft totals
  if (v.soft) {
    const t = v.total;
    if (t >= 19) return { action: 'stand', why: `Stand on soft ${t}: it's already a strong hand.` };
    if (t === 18) {
      if (d >= 3 && d <= 6) return dbl(`Double soft 18: the dealer shows ${up}, a weak card, and you can't bust with one card.`, 'stand', `Stand on soft 18: the dealer shows ${up}, a weak card that busts often.`);
      if (d === 2 || d === 7 || d === 8) return { action: 'stand', why: `Stand on soft 18: against ${up} 18 is a winning or tying total.` };
      return { action: 'hit', why: `Hit soft 18: the dealer shows ${up}, likely to make 19 or more, and the Ace means you can't bust.` };
    }
    const lo = t === 17 ? 3 : t >= 15 ? 4 : 5;
    if (canDouble && d >= lo && d <= 6) return { action: 'double', why: `Double soft ${t}: the dealer shows ${up}, a weak card, and one more card can't bust you.` };
    return { action: 'hit', why: `Hit soft ${t}: it can't win as it stands, and the Ace means one card can't bust you.` };
  }

  // Hard totals
  const t = v.total;
  if (t >= 17) return { action: 'stand', why: `Stand on ${t}: too many cards would bust you.` };
  if (t >= 13) {
    if (weak) return { action: 'stand', why: `Stand: dealer shows ${d}, a weak card that busts often.` };
    return { action: 'hit', why: `Hit ${t}: the dealer shows ${up} and will usually reach 17 or more, so ${t} loses if you stand.` };
  }
  if (t === 12) {
    if (d >= 4 && d <= 6) return { action: 'stand', why: `Stand on 12: the dealer shows ${up}, a weak card that busts often.` };
    return { action: 'hit', why: `Hit 12: only a 10-value card busts you, and against ${up} standing on 12 loses too often.` };
  }
  if (t === 11) {
    if (d <= 10) return dbl(`Double 11: one card makes 21 often, and the dealer shows ${up}.`, 'hit', 'Hit 11: you cannot bust and a 10-value card makes 21.');
    return { action: 'hit', why: 'Hit 11: the dealer shows an Ace, too strong to double into.' };
  }
  if (t === 10) {
    if (d <= 9) return dbl(`Double 10: the dealer shows ${up}, weaker than your 10, and a 10-value card makes 20.`, 'hit', 'Hit 10: you cannot bust.');
    return { action: 'hit', why: `Hit 10: the dealer shows ${up}, too strong to double into.` };
  }
  if (t === 9) {
    if (d >= 3 && d <= 6) return dbl(`Double 9: the dealer shows ${up}, a weak card that busts often.`, 'hit', 'Hit 9: you cannot bust.');
    return { action: 'hit', why: 'Hit 9: you cannot bust, and doubling here is not worth it.' };
  }
  return { action: 'hit', why: `Hit ${t}: you cannot bust with one card.` };
}

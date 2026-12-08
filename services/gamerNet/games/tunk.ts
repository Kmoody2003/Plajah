// Tunk — two-player draw-and-spread rummy. Pure rules + CPU + coach, shared by client and server.
//
// House rules (taught by the How to Play lessons): 52 cards, 7 each, the rest is the stock, one card flipped to
// start the discard pile. The non-dealer goes first; the deal alternates each round. Ace = 1, 2–10 face value,
// J/Q/K = 10. Spreads: a set (3+ of one rank) or a run (3+ in a row of one suit, ace low only: A-2-3 yes, Q-K-A no).
// A turn: 'start' — draw (stock or the top discard) or TUNK; 'main' — lay down spreads, hit any spread on the table,
// then discard one card (never the card you just took from the discard pile, unless it is your only card).
// Empty your hand (by spreading, hitting or the last discard) and you win the round at once: double points.
// Tunk: the other player gets one last full turn, then the lower hand wins; the tunker must be strictly lower
// (a tie goes to the other player). Locked: if your opponent hit one of your spreads, you can't tunk on your next
// turn. Stock out: drawing from an empty stock ends the round — lower hand wins, a tie scores nothing (redeal).
// The round winner scores the loser's hand total (double for going out). First to 100 wins.

import { deck52, SUIT_GLYPH, isCard, pushLog } from './cards';
import { shuffle, newSeed, parse } from './rng';

export const ID = 'tunk';
export const TARGET = 100;
export const HAND_SIZE = 7;
/** Rank order for runs: ace is low only. */
export const RUN_ORDER = 'A23456789TJQK';

export interface Spread { owner: 0 | 1; kind: 'set' | 'run'; cards: string[] }
export interface TunkRound {
  winner: 0 | 1 | null;
  points: number;
  /** 'out' = emptied a hand (double), 'tunk' = a tunk showdown, 'stock' = the stock ran out. */
  why: 'out' | 'tunk' | 'stock';
  tunker: 0 | 1 | null;
  double: boolean;
  hands: [string[], string[]];
  totals: [number, number];
  text: string;
}
export interface TunkState {
  g: 'tunk';
  rs: number;
  dealer: 0 | 1;
  roundNo: number;
  hands: string[][];
  stock: string[];
  /** The discard pile; the last card is the top. */
  discard: string[];
  spreads: Spread[];
  turn: 0 | 1;
  phase: 'start' | 'main';
  /** The card taken from the discard pile this turn (it can't be thrown straight back). */
  drewDiscard: string | null;
  tunker: 0 | 1 | null;
  /** locked[s]: s's spread was hit by the opponent, so s can't tunk on their next turn. */
  locked: [boolean, boolean];
  scores: [number, number];
  log: string[];
  lastRound: TunkRound | null;
  over: { winner: 0 | 1 } | null;
}

export type TunkMove =
  | { tunk: true }
  | { draw: 'stock' | 'discard' }
  | { spread: string[] }
  | { hit: { card: string; spread: number } }
  | { discard: string };

// ── cards ───────────────────────────────────────────────────────────────────────────
export const cardValue = (c: string): number => (c[0] === 'A' ? 1 : 'TJQK'.includes(c[0]) ? 10 : Number(c[0]));
export const handTotal = (h: ReadonlyArray<string>): number => h.reduce((n, c) => n + cardValue(c), 0);
export const runIdx = (c: string): number => RUN_ORDER.indexOf(c[0]);
export const cardLabel = (c: string) => `${c[0] === 'T' ? '10' : c[0]}${SUIT_GLYPH[c[1]] ?? ''}`;
const RANK_WORD: Record<string, string> = { A: 'aces', T: '10s', J: 'jacks', Q: 'queens', K: 'kings' };
const rankWord = (r: string) => RANK_WORD[r] ?? `${r}s`;

/** 'set', 'run' or null when the cards don't make a legal spread. */
export function spreadKind(cards: ReadonlyArray<string>): 'set' | 'run' | null {
  if (cards.length < 3 || new Set(cards).size !== cards.length || !cards.every(isCard)) return null;
  if (cards.every(c => c[0] === cards[0][0])) return 'set';
  if (!cards.every(c => c[1] === cards[0][1])) return null;
  const idx = cards.map(runIdx).sort((a, b) => a - b);
  for (let i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1] + 1) return null;
  return 'run';
}
const sortSpread = (cards: string[], kind: 'set' | 'run') => [...cards].sort((a, b) => (kind === 'run' ? runIdx(a) - runIdx(b) : 'SHDC'.indexOf(a[1]) - 'SHDC'.indexOf(b[1])));

/** Can `card` legally extend this spread? */
export function canHit(sp: Spread, card: string): boolean {
  if (sp.cards.includes(card)) return false;
  return spreadKind([...sp.cards, card]) === sp.kind;
}

/** Every set (rank group of 3+) and every maximal run (3+) that can be made from a hand. */
export function spreadsIn(hand: ReadonlyArray<string>): string[][] {
  const out: string[][] = [];
  const byRank: Record<string, string[]> = {};
  for (const c of hand) (byRank[c[0]] ??= []).push(c);
  for (const g of Object.values(byRank)) if (g.length >= 3) out.push(g);
  for (const s of 'SHDC') {
    const cs = hand.filter(c => c[1] === s).sort((a, b) => runIdx(a) - runIdx(b));
    let cur: string[] = [];
    for (const c of cs) {
      if (cur.length && runIdx(c) === runIdx(cur[cur.length - 1]) + 1) cur.push(c);
      else { if (cur.length >= 3) out.push(cur); cur = [c]; }
    }
    if (cur.length >= 3) out.push(cur);
  }
  return out.sort((a, b) => b.length - a.length || handTotal(b) - handTotal(a));
}

/** The first hand card that can hit a spread on the table. */
export function findHit(hand: ReadonlyArray<string>, spreads: ReadonlyArray<Spread>): { card: string; spread: number } | null {
  const order = [...hand].sort((a, b) => cardValue(b) - cardValue(a));
  for (const card of order) for (let i = 0; i < spreads.length; i++) if (canHit(spreads[i], card)) return { card, spread: i };
  return null;
}

/** A card that already pairs up with another hand card toward a spread (same rank, or same suit within 2). */
const nearSpread = (c: string, hand: ReadonlyArray<string>) =>
  hand.some(x => x !== c && (x[0] === c[0] || (x[1] === c[1] && Math.abs(runIdx(x) - runIdx(c)) <= 2)));

// ── round flow ──────────────────────────────────────────────────────────────────────
function dealRound(t: TunkState, dealer: 0 | 1): TunkState {
  const [d, rs] = shuffle(deck52(), t.rs);
  const nd = (1 - dealer) as 0 | 1;
  const hands: string[][] = [[], []];
  hands[nd] = d.slice(0, HAND_SIZE);
  hands[dealer] = d.slice(HAND_SIZE, HAND_SIZE * 2);
  const n: TunkState = {
    ...t, rs, dealer, roundNo: t.roundNo + 1, hands, discard: [d[HAND_SIZE * 2]], stock: d.slice(HAND_SIZE * 2 + 1),
    spreads: [], turn: nd, phase: 'start', drewDiscard: null, tunker: null, locked: [false, false],
  };
  pushLog(n, `Round ${n.roundNo} dealt · {${nd}} goes first`);
  return n;
}

export function initialState(seed = newSeed()): TunkState {
  // Dealer 1 for round one, so seat 0 (the non-dealer) opens.
  return dealRound({
    g: 'tunk', rs: seed >>> 0, dealer: 0, roundNo: 0, hands: [[], []], stock: [], discard: [], spreads: [], turn: 0, phase: 'start',
    drewDiscard: null, tunker: null, locked: [false, false], scores: [0, 0], log: [], lastRound: null, over: null,
  }, 1);
}

function endRound(t: TunkState, winner: 0 | 1 | null, why: TunkRound['why'], text: string): TunkState {
  const totals: [number, number] = [handTotal(t.hands[0]), handTotal(t.hands[1])];
  const double = why === 'out';
  const points = winner === null ? 0 : totals[1 - winner] * (double ? 2 : 1);
  const scores: [number, number] = [...t.scores] as [number, number];
  if (winner !== null) scores[winner] += points;
  const lastRound: TunkRound = { winner, points, why, tunker: t.tunker, double, hands: [[...t.hands[0]], [...t.hands[1]]], totals, text };
  const over = scores[0] >= TARGET ? { winner: 0 as const } : scores[1] >= TARGET ? { winner: 1 as const } : null;
  const done: TunkState = { ...t, scores, lastRound, over };
  pushLog(done, winner === null ? `Round ${t.roundNo}: ${text}` : `{${winner}} won round ${t.roundNo} (+${points}) · ${text}`);
  return over ? done : dealRound(done, (1 - t.dealer) as 0 | 1);
}

function goneOut(t: TunkState, seat: 0 | 1): TunkState {
  return endRound(t, seat, 'out', `{${seat}} went out — double points`);
}

function resolveTunk(t: TunkState): TunkState {
  const tk = t.tunker!;
  const o = (1 - tk) as 0 | 1;
  const a = handTotal(t.hands[tk]), b = handTotal(t.hands[o]);
  return a < b
    ? endRound(t, tk, 'tunk', `{${tk}} tunked with ${a} against ${b}`)
    : endRound(t, o, 'tunk', `{${tk}} tunked with ${a} but {${o}} had ${b}${a === b ? ' — a tie goes to the other player' : ''}`);
}

function stockOut(t: TunkState): TunkState {
  if (t.tunker !== null) return resolveTunk(t);
  const a = handTotal(t.hands[0]), b = handTotal(t.hands[1]);
  if (a === b) return endRound(t, null, 'stock', `the stock ran out with hands tied at ${a} — no score, redeal`);
  const w = (a < b ? 0 : 1) as 0 | 1;
  return endRound(t, w, 'stock', `the stock ran out · ${Math.min(a, b)} beats ${Math.max(a, b)}`);
}

function step(t: TunkState, seat: 0 | 1, mv: any): TunkState | null {
  if (t.over || t.turn !== seat || !mv || typeof mv !== 'object') return null;
  const o = (1 - seat) as 0 | 1;
  const hand = t.hands[seat];
  const withHand = (h: string[]) => t.hands.map((x, i) => (i === seat ? h : x));

  if (t.phase === 'start') {
    if (mv.tunk === true) {
      if (t.tunker !== null || t.locked[seat]) return null;
      const n: TunkState = { ...t, tunker: seat, turn: o, phase: 'start', drewDiscard: null };
      pushLog(n, `{${seat}} tunked with ${handTotal(hand)} · {${o}} gets one last turn`);
      return n;
    }
    if (mv.draw === 'stock') {
      if (!t.stock.length) return stockOut(t);
      const n: TunkState = { ...t, hands: withHand([...hand, t.stock[0]]), stock: t.stock.slice(1), phase: 'main', drewDiscard: null };
      pushLog(n, `{${seat}} drew from the stock`);
      return n;
    }
    if (mv.draw === 'discard') {
      if (!t.discard.length) return null;
      const top = t.discard[t.discard.length - 1];
      const n: TunkState = { ...t, hands: withHand([...hand, top]), discard: t.discard.slice(0, -1), phase: 'main', drewDiscard: top };
      pushLog(n, `{${seat}} took the ${cardLabel(top)}`);
      return n;
    }
    return null;
  }

  // main phase
  if (Array.isArray(mv.spread)) {
    const cards = mv.spread as unknown[];
    if (!cards.every(isCard) || !cards.every(c => hand.includes(c as string))) return null;
    const kind = spreadKind(cards as string[]);
    if (!kind) return null;
    const rest = hand.filter(c => !cards.includes(c));
    const n: TunkState = { ...t, hands: withHand(rest), spreads: [...t.spreads, { owner: seat, kind, cards: sortSpread(cards as string[], kind) }] };
    pushLog(n, `{${seat}} spread ${sortSpread(cards as string[], kind).map(cardLabel).join(' ')}`);
    return rest.length ? n : goneOut(n, seat);
  }
  if (mv.hit && typeof mv.hit === 'object') {
    const card = mv.hit.card, i = mv.hit.spread;
    if (!isCard(card) || !hand.includes(card) || !Number.isInteger(i) || i < 0 || i >= t.spreads.length) return null;
    const sp = t.spreads[i];
    if (!canHit(sp, card)) return null;
    const spreads = t.spreads.map((x, k) => (k === i ? { ...x, cards: sortSpread([...x.cards, card], x.kind) } : x));
    const locked: [boolean, boolean] = [...t.locked] as [boolean, boolean];
    if (sp.owner !== seat) locked[sp.owner] = true;
    const rest = hand.filter(c => c !== card);
    const n: TunkState = { ...t, hands: withHand(rest), spreads, locked };
    pushLog(n, `{${seat}} hit ${sp.owner === seat ? 'their' : `{${sp.owner}}'s`} spread with the ${cardLabel(card)}`);
    return rest.length ? n : goneOut(n, seat);
  }
  if (isCard(mv.discard)) {
    const c = mv.discard;
    if (!hand.includes(c) || (c === t.drewDiscard && hand.length > 1)) return null;
    const rest = hand.filter(x => x !== c);
    const locked: [boolean, boolean] = [...t.locked] as [boolean, boolean];
    locked[seat] = false;
    const n: TunkState = { ...t, hands: withHand(rest), discard: [...t.discard, c], locked, drewDiscard: null };
    pushLog(n, `{${seat}} discarded the ${cardLabel(c)}`);
    if (!rest.length) return goneOut(n, seat);
    if (t.tunker !== null) return resolveTunk(n);
    return { ...n, turn: o, phase: 'start' };
  }
  return null;
}

// ── CPU ─────────────────────────────────────────────────────────────────────────────
type View = TunkState & { stockCount?: number };
const stockLeft = (t: View) => t.stockCount ?? t.stock.length;

/** Would `card` make a new spread with this hand, or hit one on the table? */
function cardHelps(hand: ReadonlyArray<string>, spreads: ReadonlyArray<Spread>, card: string): 'spread' | 'hit' | null {
  if (spreadsIn([...hand, card]).some(s => s.includes(card))) return 'spread';
  if (spreads.some(sp => canHit(sp, card))) return 'hit';
  return null;
}

function pickDiscard(hand: ReadonlyArray<string>, drew: string | null): string {
  const pool = hand.length > 1 ? hand.filter(c => c !== drew) : [...hand];
  const loose = pool.filter(c => !nearSpread(c, hand));
  const from = loose.length ? loose : pool;
  return [...from].sort((a, b) => cardValue(b) - cardValue(a) || runIdx(b) - runIdx(a))[0];
}

export function botMoveFor(t: View, seat: number): TunkMove {
  const hand = t.hands[seat] ?? [];
  if (t.phase === 'start') {
    const total = handTotal(hand);
    if (t.tunker === null && !t.locked[seat] && (total <= 5 || (total <= 10 && stockLeft(t) <= 10))) return { tunk: true };
    if (!stockLeft(t)) return { draw: 'stock' };
    const top = t.discard[t.discard.length - 1];
    if (top && cardHelps(hand, t.spreads, top)) return { draw: 'discard' };
    return { draw: 'stock' };
  }
  const sp = spreadsIn(hand)[0];
  if (sp) return { spread: sp };
  const hit = findHit(hand, t.spreads);
  if (hit) return { hit };
  return { discard: pickDiscard(hand, t.drewDiscard) };
}

// ── coach ───────────────────────────────────────────────────────────────────────────
/** One short, friendly sentence of advice for the spot `seat` is in (works on the redacted view). */
export function coachTip(viewJson: string, seat: number): string {
  const t = parse<View>(viewJson);
  if (!t) return 'Deal a hand to get started.';
  if (t.over) return t.over.winner === seat ? 'You won the match — nice tunking!' : 'Good game — start a rematch and try tunking earlier.';
  const hand = t.hands[seat] ?? [];
  const total = handTotal(hand);
  if (t.turn !== seat) {
    return t.tunker === seat
      ? `You tunked with ${total} — your opponent gets one last turn to beat it.`
      : 'Watch what your opponent takes from the discard pile — it tells you what they are building.';
  }
  if (t.phase === 'start') {
    const top = t.discard[t.discard.length - 1];
    if (t.tunker !== null) return 'They tunked — this is your last turn, so take what lowers your hand and dump your highest card.';
    if (total <= 6 && t.locked[seat]) return `Your hand is only ${total}, but you're locked this turn — your opponent hit your spread.`;
    if (total <= 6) return `Your hand is only ${total} — that's low enough to tunk now.`;
    if (total <= 10 && stockLeft(t) <= 10 && !t.locked[seat]) return `Only ${stockLeft(t)} cards left in the stock and your hand is ${total} — tunking is a good bet.`;
    if (top) {
      const helps = cardHelps(hand, t.spreads, top);
      if (helps === 'spread') {
        const s = spreadsIn([...hand, top]).find(x => x.includes(top))!;
        const kind = spreadKind(s);
        return kind === 'set'
          ? `The ${cardLabel(top)} on the discard pile completes your ${rankWord(top[0])} — take it.`
          : `The ${cardLabel(top)} on the discard pile finishes a run for you — take it.`;
      }
      if (helps === 'hit') return `The ${cardLabel(top)} on the discard pile fits a spread on the table — take it and hit.`;
    }
    if (t.locked[seat]) return "You're locked this turn (your spread was hit), so you can't tunk — draw a card.";
    return 'Nothing on the discard pile helps you — draw from the stock.';
  }
  const sp = spreadsIn(hand)[0];
  if (sp) return `Lay down ${sp.map(cardLabel).join(' ')} — spreading cuts ${handTotal(sp)} points from your hand.`;
  const hit = findHit(hand, t.spreads);
  if (hit) return `Hit with your ${cardLabel(hit.card)} — it fits a spread on the table${hand.length === 1 ? ' and takes you out' : ''}.`;
  const d = pickDiscard(hand, t.drewDiscard);
  if (hand.length === 1) return `Discard your ${cardLabel(d)} to go out — that's double points!`;
  return nearSpread(d, hand)
    ? `Discard your ${cardLabel(d)}: it's your highest card at ${cardValue(d)} points.`
    : `Discard your ${cardLabel(d)}: it's ${cardValue(d)} point${cardValue(d) === 1 ? '' : 's'} and doesn't fit a spread.`;
}

// ── GameRules adapter (string state) ──────────────────────────────────────────────
export const initial = (seed?: number) => JSON.stringify(initialState(seed));
export const seatToMove = (s: string): 0 | 1 => parse<TunkState>(s)?.turn ?? 0;
export function apply(s: string, seat: 0 | 1, move: unknown): string | null {
  const t = parse<TunkState>(s); if (!t) return null;
  const n = step(t, seat, move); return n ? JSON.stringify(n) : null;
}
export const outcome = (s: string) => { const t = parse<TunkState>(s); return t?.over ? { winnerSeat: t.over.winner, draw: false, detail: { scores: t.scores } } : null; };
export function viewFor(s: string, seat: number): string {
  const t = parse<TunkState>(s); if (!t) return s;
  const out: Record<string, unknown> = { ...t, hands: t.hands.map((h, i) => (i === seat ? h : [])), counts: t.hands.map(h => h.length), stock: [], stockCount: t.stock.length };
  delete out.rs;
  return JSON.stringify(out);
}
export const botMove = (s: string, seat: number) => botMoveFor(parse<View>(s)!, seat);

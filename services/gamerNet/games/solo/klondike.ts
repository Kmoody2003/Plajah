// Klondike Solitaire — pure rules. No React, no IO. Deals are reproducible from a seed (rng.ts).
//
// Cards use the shared codes ('AS', 'TH', '9C'). Locations are short strings:
//   'W'        the waste (top card only)
//   'T0'..'T6' the seven tableau piles
//   'F0'..'F3' the four foundations; F0 ♠, F1 ♥, F2 ♦, F3 ♣ (each foundation holds one suit)
// Stock and waste keep their top card LAST. A tableau pile is { down, up }: face-down cards, then the face-up run.

import { shuffle } from '../rng';
import { deck52, SUIT_GLYPH, SUIT_NAME } from '../cards';

export const SOL_RANKS = 'A23456789TJQK';
export const FOUNDATION_SUITS = ['S', 'H', 'D', 'C'] as const;

export interface Pile { down: string[]; up: string[] }
export interface KlondikeState {
  tableau: Pile[];
  stock: string[];
  waste: string[];
  foundations: string[][];
  drawCount: 1 | 3;
  moves: number;
  seed: number;
}

export type KMove = { kind: 'draw' } | { kind: 'move'; from: string; to: string; count: number };
export interface Hint { move: KMove; why: string }

export const rankOf = (c: string) => SOL_RANKS.indexOf(c[0]) + 1;
export const isRed = (c: string) => c[1] === 'H' || c[1] === 'D';
const RANK_NAME: Record<string, string> = { A: 'Ace', T: '10', J: 'Jack', Q: 'Queen', K: 'King' };
export const cardName = (c: string) => `${RANK_NAME[c[0]] ?? c[0]} of ${SUIT_NAME[c[1]]}`;
export const shortName = (c: string) => `${c[0] === 'T' ? '10' : c[0]}${SUIT_GLYPH[c[1]]}`;

/** A fresh deal: piles of 1..7 with the top card face up, 24 cards in the stock. */
export function deal(seed: number, drawCount: 1 | 3 = 1): KlondikeState {
  const [cards] = shuffle(deck52(), seed >>> 0);
  let k = 0;
  const tableau: Pile[] = [];
  for (let i = 0; i < 7; i++) {
    const pile = cards.slice(k, k + i + 1); k += i + 1;
    tableau.push({ down: pile.slice(0, i), up: [pile[i]] });
  }
  return { tableau, stock: cards.slice(k), waste: [], foundations: [[], [], [], []], drawCount, moves: 0, seed: seed >>> 0 };
}

function clone(s: KlondikeState): KlondikeState {
  return {
    ...s,
    tableau: s.tableau.map(p => ({ down: [...p.down], up: [...p.up] })),
    stock: [...s.stock],
    waste: [...s.waste],
    foundations: s.foundations.map(f => [...f]),
  };
}

const top = <T>(a: ReadonlyArray<T>): T | undefined => a[a.length - 1];
const idx = (loc: string) => Number(loc.slice(1));
const validLoc = (loc: string) => loc === 'W' || (/^T[0-6]$/.test(loc)) || (/^F[0-3]$/.test(loc));

/** The cards a move would lift from `from`, or null when there aren't that many movable cards. */
function lift(s: KlondikeState, from: string, count: number): string[] | null {
  if (!validLoc(from) || !Number.isInteger(count) || count < 1) return null;
  if (from === 'W') return count === 1 && s.waste.length ? [top(s.waste)!] : null;
  if (from[0] === 'F') { const f = s.foundations[idx(from)]; return count === 1 && f.length ? [top(f)!] : null; }
  const p = s.tableau[idx(from)];
  return count <= p.up.length ? p.up.slice(p.up.length - count) : null;
}

/** May `card` (the base of a lifted run) land on tableau pile `p`? */
function fitsTableau(p: Pile, card: string): boolean {
  const t = top(p.up);
  if (!t) return p.down.length === 0 && card[0] === 'K';
  return rankOf(t) === rankOf(card) + 1 && isRed(t) !== isRed(card);
}

function fitsFoundation(s: KlondikeState, f: number, card: string): boolean {
  const pile = s.foundations[f];
  return card[1] === FOUNDATION_SUITS[f] && rankOf(card) === pile.length + 1;
}

function isLegal(s: KlondikeState, m: KMove): boolean {
  if (m.kind === 'draw') return s.stock.length > 0 || s.waste.length > 0;
  if (m.kind !== 'move' || m.from === m.to || !validLoc(m.to) || m.to === 'W') return false;
  const cards = lift(s, m.from, m.count);
  if (!cards) return false;
  if (m.to[0] === 'F') return cards.length === 1 && fitsFoundation(s, idx(m.to), cards[0]);
  return fitsTableau(s.tableau[idx(m.to)], cards[0]);
}

/** Apply a move. Returns a NEW state (the input is never mutated), or null if the move is illegal. */
export function applyMove(s: KlondikeState, m: KMove): KlondikeState | null {
  if (!m || !isLegal(s, m)) return null;
  const n = clone(s);
  n.moves++;
  if (m.kind === 'draw') {
    if (n.stock.length) {
      const k = Math.min(n.drawCount, n.stock.length);
      for (let i = 0; i < k; i++) n.waste.push(n.stock.pop()!);
    } else {
      n.stock = [...n.waste].reverse(); // redeal: the first card drawn comes up first again
      n.waste = [];
    }
    return n;
  }
  let cards: string[];
  if (m.from === 'W') cards = [n.waste.pop()!];
  else if (m.from[0] === 'F') cards = [n.foundations[idx(m.from)].pop()!];
  else { const p = n.tableau[idx(m.from)]; cards = p.up.splice(p.up.length - m.count, m.count); }
  if (m.to[0] === 'F') n.foundations[idx(m.to)].push(cards[0]);
  else n.tableau[idx(m.to)].up.push(...cards);
  // Uncovered face-down cards turn over on their own.
  for (const p of n.tableau) if (!p.up.length && p.down.length) p.up.push(p.down.pop()!);
  return n;
}

const LOCS_TO = ['F0', 'F1', 'F2', 'F3', 'T0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6'];

/** Every legal move, draw first. Includes foundation → tableau moves. */
export function legalMoves(s: KlondikeState): KMove[] {
  const out: KMove[] = [];
  if (isLegal(s, { kind: 'draw' })) out.push({ kind: 'draw' });
  const sources: Array<[string, number]> = [['W', 1]];
  s.tableau.forEach((p, i) => { for (let c = 1; c <= p.up.length; c++) sources.push([`T${i}`, c]); });
  s.foundations.forEach((_, i) => sources.push([`F${i}`, 1]));
  for (const [from, count] of sources) for (const to of LOCS_TO) {
    const m: KMove = { kind: 'move', from, to, count };
    if (isLegal(s, m)) out.push(m);
  }
  return out;
}

export const isWon = (s: KlondikeState) => s.foundations.every(f => f.length === 13);

/** Nothing hidden and nothing left to draw: every card can be played up to the foundations. */
export const canAutoFinish = (s: KlondikeState) =>
  !isWon(s) && s.stock.length === 0 && s.waste.length === 0 && s.tableau.every(p => p.down.length === 0);

/** The next foundation move while auto-finishing (lowest card first), or null. */
export function autoFinishMove(s: KlondikeState): KMove | null {
  let best: KMove | null = null, bestRank = 99;
  const tops: Array<[string, string | undefined]> = [['W', top(s.waste)], ...s.tableau.map((p, i) => [`T${i}`, top(p.up)] as [string, string | undefined])];
  for (const [from, c] of tops) {
    if (!c) continue;
    const f = FOUNDATION_SUITS.indexOf(c[1] as typeof FOUNDATION_SUITS[number]);
    if (fitsFoundation(s, f, c) && rankOf(c) < bestRank) { best = { kind: 'move', from, to: `F${f}`, count: 1 }; bestRank = rankOf(c); }
  }
  return best;
}

/** The card at the base of a move's lifted run (for highlighting and coach text). */
export function movingCard(s: KlondikeState, m: KMove): string | null {
  if (m.kind !== 'move') return null;
  const c = lift(s, m.from, m.count);
  return c ? c[0] : null;
}

function destText(s: KlondikeState, to: string): string {
  if (to[0] === 'F') return 'its foundation';
  const t = top(s.tableau[idx(to)].up);
  return t ? `the ${cardName(t)}` : 'the empty column';
}

/** A suggested next move with a plain reason. Preference: foundation, reveal a face-down card,
 *  free a King to an empty column, play the waste card, then draw. Null when nothing at all is possible. */
export function hint(s: KlondikeState): Hint | null {
  if (isWon(s)) return null;
  const ms = legalMoves(s).filter((m): m is Extract<KMove, { kind: 'move' }> => m.kind === 'move');
  // 1) Up to a foundation. Tableau first when it turns over a card.
  const toF = ms.filter(m => m.to[0] === 'F' && m.from[0] !== 'F');
  toF.sort((a, b) => score(b) - score(a));
  function score(m: { from: string }) {
    if (m.from[0] !== 'T') return 0;
    const p = s.tableau[idx(m.from)];
    return p.up.length === 1 && p.down.length ? 2 : 1;
  }
  if (toF.length) {
    const m = toF[0], c = movingCard(s, m)!;
    const reveals = score(m) === 2;
    return { move: m, why: `Move the ${cardName(c)} up to its foundation${reveals ? ' — that also turns over a hidden card' : ''}. Building the foundations is how you win.` };
  }
  // 2) Move a whole face-up run to uncover a face-down card (most hidden cards first).
  const reveal = ms.filter(m => m.from[0] === 'T' && m.to[0] === 'T' && (() => { const p = s.tableau[idx(m.from)]; return p.down.length > 0 && m.count === p.up.length; })());
  reveal.sort((a, b) => s.tableau[idx(b.from)].down.length - s.tableau[idx(a.from)].down.length);
  if (reveal.length) {
    const m = reveal[0], c = movingCard(s, m)!;
    return { move: m, why: `Move the ${m.count > 1 ? `run starting with the ${cardName(c)}` : cardName(c)} onto ${destText(s, m.to)} to turn over a face-down card. Hidden cards are what block you.` };
  }
  // 3) A King from the waste into an empty column.
  const king = ms.find(m => m.from === 'W' && m.to[0] === 'T' && !s.tableau[idx(m.to)].up.length);
  if (king) return { move: king, why: `Put the ${cardName(movingCard(s, king)!)} in the empty column — only a King can start one.` };
  // 4) Play the waste card onto the tableau.
  const fromW = ms.find(m => m.from === 'W' && m.to[0] === 'T');
  if (fromW) return { move: fromW, why: `Play the ${cardName(movingCard(s, fromW)!)} from the waste onto ${destText(s, fromW.to)} so the next waste card is free.` };
  // 5) Draw.
  if (s.stock.length) return { move: { kind: 'draw' }, why: `No good moves on the table — draw ${s.drawCount === 3 ? 'three cards' : 'a card'} from the stock.` };
  if (s.waste.length) return { move: { kind: 'draw' }, why: 'The stock is empty — turn the waste back over to go through it again.' };
  return null;
}

/** Tap-to-move: the best legal destination for the card(s) tapped at `from` (foundation first, then a
 *  tableau pile with cards, then an empty column only when that frees something). Null when none. */
export function autoTarget(s: KlondikeState, from: string, count = 1): KMove | null {
  if (count === 1 && from[0] !== 'F') {
    for (let f = 0; f < 4; f++) { const m: KMove = { kind: 'move', from, to: `F${f}`, count }; if (isLegal(s, m)) return m; }
  }
  let empty: KMove | null = null;
  for (let t = 0; t < 7; t++) {
    const to = `T${t}`;
    const m: KMove = { kind: 'move', from, to, count };
    if (!isLegal(s, m)) continue;
    if (s.tableau[t].up.length) return m;
    if (!empty) empty = m;
  }
  if (empty && from[0] === 'T') {
    const p = s.tableau[idx(from)];
    if (p.down.length === 0 && count === p.up.length) return null; // King already alone at the bottom: pointless
  }
  return empty;
}

/** Sanity check used by tests: every card exactly once, runs valid, foundations in order. */
export function isValidState(s: KlondikeState): boolean {
  const all = [...s.stock, ...s.waste, ...s.foundations.flat(), ...s.tableau.flatMap(p => [...p.down, ...p.up])];
  if (all.length !== 52 || new Set(all).size !== 52) return false;
  for (let f = 0; f < 4; f++) if (s.foundations[f].some((c, i) => c[1] !== FOUNDATION_SUITS[f] || rankOf(c) !== i + 1)) return false;
  for (const p of s.tableau) {
    if (p.down.length && !p.up.length) return false;
    for (let i = 1; i < p.up.length; i++) if (rankOf(p.up[i - 1]) !== rankOf(p.up[i]) + 1 || isRed(p.up[i - 1]) === isRed(p.up[i])) return false;
  }
  return true;
}

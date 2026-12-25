// How to Play registry + the in-game coach for the table games. Pure (no React).
import type { HowTo } from './types';
import { CHESS, CHECKERS, DOMINOES, TIC_TAC_TOE } from './boards';
import { SPADES, EUCHRE, BID_WHIST, HEARTS } from './trick';
import { TUNK, HOLDEM, BLACKJACK, SOLITAIRE } from './parlor';
import { Chess } from 'chess.js';
import { legalPlays, botPlay, trickWinner, ledSuit, partnerOf, SUIT_GLYPH, type Play, type TrickRules } from '../games/cards';
import * as SP from '../games/spades';
import * as EU from '../games/euchre';
import * as BW from '../games/bidWhist';
import * as CK from '../games/checkers';
import * as DO from '../games/dominoes';
import * as T from '../games/ticTacToe';
import * as HT from '../games/hearts';

export type { HowTo, Lesson, Step, Visual } from './types';

export const HOW_TO: Readonly<Record<string, HowTo>> = Object.fromEntries(
  [CHESS, CHECKERS, DOMINOES, TIC_TAC_TOE, SPADES, EUCHRE, BID_WHIST, HEARTS, TUNK, HOLDEM, BLACKJACK, SOLITAIRE].map(h => [h.id, h]),
);
/** Catalog ids that differ from the rules id. */
const ALIAS: Record<string, string> = { 'cyber-ttt': 'ttt' };
export const howTo = (id: string): HowTo | null => HOW_TO[ALIAS[id] ?? id] ?? null;

// ───────────── lesson progress (per device; tiny, so no account round-trip)
const KEY = (id: string) => `plajah.howto.${id}`;
export function lessonsDone(id: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(KEY(id)) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; }
}
export function markLessonDone(id: string, lessonId: string): string[] {
  const next = Array.from(new Set([...lessonsDone(id), lessonId]));
  try { localStorage.setItem(KEY(id), JSON.stringify(next)); } catch { /* private mode */ }
  return next;
}
/** True until the player has opened How to Play once for this game (drives the "New here?" nudge). */
export function isNewTo(id: string): boolean {
  try { return localStorage.getItem(`${KEY(id)}.seen`) !== '1'; } catch { return false; }
}
export function markSeen(id: string): void { try { localStorage.setItem(`${KEY(id)}.seen`, '1'); } catch { /* ignore */ } }

// ───────────── coach: one short tip for the spot the player is in (vs-CPU practice)
const card = (c: string) => (c === 'BJ' ? 'big joker' : c === 'LJ' ? 'little joker' : `${c[0] === 'T' ? '10' : c[0]}${SUIT_GLYPH[c[1]] ?? ''}`);
const PIECE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VAL: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function trickTip(t: any, you: number, R: TrickRules, canLead?: (c: string) => boolean): string {
  const hand: string[] = t.hands?.[you] ?? [];
  const trick: Play[] = t.trick ?? [];
  if (!hand.length) return '';
  const legal = legalPlays(hand, trick, R, canLead);
  const pick = botPlay(hand, trick, you, R, canLead);
  if (!trick.length) {
    if (canLead && legal.length < hand.length) return `Spades aren't broken yet, so you can't lead one. Try the ${card(pick)}.`;
    if (R.trump && R.eff(pick) === R.trump) return `You're leading. A trump like the ${card(pick)} draws out the trumps the others hold.`;
    return R.power(pick) >= 12 ? `You're leading. Cash a top card like the ${card(pick)} before it can be trumped.` : `You're leading. A low card from your longest suit, like the ${card(pick)}, is safe.`;
  }
  const led = ledSuit(trick, R);
  const followed = !!led && hand.some(c => R.eff(c) === led);
  const winner = trickWinner(trick, R);
  if (winner === partnerOf(you)) return `Your partner is winning this trick. Throw a low card like the ${card(pick)}.`;
  if (!followed && R.trump && R.eff(pick) === R.trump) return `You're out of the suit led. Trump it with the ${card(pick)}.`;
  if (followed) return `You must follow suit (lit cards). The ${card(pick)} is a good choice.`;
  return `You can't follow suit, so any card is legal. Throw away the ${card(pick)}.`;
}

/**
 * A one-sentence tip for `you` given the view state the board renders. Empty string = nothing useful to say.
 * For Tunk and Hold'em the rules modules provide their own coachTip (see TableGame).
 */
export function coachTip(game: string, view: string, you: number): string {
  try {
    if (game === 'chess') {
      const s = JSON.parse(view) as { fen: string; moves: string[] };
      const c = new Chess(s.fen);
      const moves = c.moves({ verbose: true });
      const mate = moves.find(m => { const d = new Chess(s.fen); d.move(m); return d.isCheckmate(); });
      if (mate) return `There's checkmate in one! Look at your ${PIECE[mate.piece]}.`;
      if (c.inCheck()) return 'You\'re in check: move your king, block the attack, or capture the attacker.';
      const grab = moves.filter(m => m.captured).sort((a, b) => VAL[b.captured!] - VAL[a.captured!])[0];
      if (grab && VAL[grab.captured!] >= 3) return `You can capture a ${PIECE[grab.captured!]} on ${grab.to} , but check whether it\'s defended first.`;
      if (s.moves.length < 12) return 'Opening: control the centre, bring out knights and bishops, and castle early.';
      return 'Before you move, ask: what is my opponent threatening? Then look for checks and captures.';
    }
    if (game === 'checkers') {
      const s = JSON.parse(view) as CK.CheckersState;
      const moves = CK.legalMoves(s);
      const jump = moves.find(m => Math.abs(m[1] - m[0]) > 9);
      if (jump) return moves.some(m => m.length > 2) ? 'A multi-jump is on. Captures are compulsory, so keep jumping.' : 'You must jump, because captures are compulsory. The lit pieces can capture.';
      return 'Keep your back row filled to stop enemy kings, and push toward the centre.';
    }
    if (game === 'dominoes') {
      const t = JSON.parse(view) as DO.DominoState;
      const hand = t.hands[you] ?? [];
      const fits = hand.filter(x => DO.playableEnds(t.line, x).length);
      if (!fits.length) return (t as any).boneCount ?? t.bone.length ? 'Nothing fits either end. Draw from the boneyard.' : 'Nothing fits and the boneyard is empty, so you pass.';
      const heavy = [...fits].sort((a, b) => DO.pips(b) - DO.pips(a))[0];
      return `Play heavy tiles first: the ${heavy} fits. Pips left in your hand count for your opponent.`;
    }
    if (game === 'ttt') {
      const mark: T.Mark = you === 0 ? 'X' : 'O';
      const best = T.bestMoves(view, mark);
      if (best.length) return `A good square: ${['top-left', 'top', 'top-right', 'left', 'centre', 'right', 'bottom-left', 'bottom', 'bottom-right'][best[0]]}. Win if you can, block if you must.`;
      return '';
    }
    if (game === 'hearts') return HT.coachTip(view, you);
    const t = JSON.parse(view);
    if (game === 'spades') {
      if (t.phase === 'bid') return `Count your sure tricks: aces, guarded kings, and spades past your third. This hand looks like about ${SP.botBid(t.hands[you])}.`;
      return trickTip(t, you, SP.R, c => t.broken || c[1] !== 'S');
    }
    if (game === 'euchre') {
      if (t.phase === 'call1') return `The upcard is the ${card(t.upcard)}. Order it up with 3+ trumps (bowers count: the same-colour jack is trump too).`;
      if (t.phase === 'call2') return t.dealer === you ? 'Stick the dealer: you must name trump. Pick the suit where you hold the most and highest cards.' : 'Name trump only if you hold three or more cards of a suit, ideally with a jack.';
      if (t.phase === 'discard') return 'Discard a lone low card from a side suit so you can trump that suit later.';
      return trickTip(t, you, EU.rulesFor(t.trump));
    }
    if (game === 'bidwhist') {
      if (t.phase === 'bid') { const b = BW.bestContract(t.hands[you]); const over = b.books - 6, how = b.bid.mode === 'up' ? 'uptown' : b.bid.mode === 'down' ? 'downtown' : 'in no trump'; return over >= 1 ? `Your hand looks best ${how}, good for about ${over} over the book. Bid only what you can make with your partner\'s help.` : `This hand is weak. Pass if you can. If you must bid, bid low and ${how}.`; }
      if (t.phase === 'kitty') return 'Lay away cards from your shortest side suits so you can trump them, and keep your strong trumps.';
      return trickTip(t, you, BW.rulesFor(t.bid?.mode ?? 'up', t.trump));
    }
  } catch { /* a bad view just means no tip */ }
  return '';
}

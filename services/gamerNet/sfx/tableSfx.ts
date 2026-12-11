// Which sounds a table-game state change should make. Pure: (game, previous view, next view) → sound names,
// so local CPU play and server-refereed online play sound the same, and tests can check it without audio.
// Views are the JSON strings the boards already receive (hidden hands may be redacted to counts).
import { Chess } from 'chess.js';
import type { SfxName } from './parlorSfx';

const parse = (s: string): any => { try { return JSON.parse(s); } catch { return null; } };

function handTotal(v: any): number {
  if (Array.isArray(v?.counts)) return v.counts.reduce((a: number, n: unknown) => a + (Number(n) || 0), 0);
  if (!Array.isArray(v?.hands)) return 0;
  return v.hands.reduce((a: number, h: unknown) => a + (Array.isArray(h) ? h.length : Number(h) || 0), 0);
}

const pieces = (board: string, set: string) => [...board].filter(ch => set.includes(ch)).length;

export function tableSfx(game: string, prevView: string, nextView: string): SfxName[] {
  if (!prevView || !nextView || prevView === nextView) return [];
  const a = parse(prevView), b = parse(nextView);
  if (!a || !b) return [];

  if (game === 'chess') {
    const am: string[] = a.moves ?? [], bm: string[] = b.moves ?? [];
    if (bm.length <= am.length) return bm.length < am.length ? ['shuffle'] : [];
    const boardA = String(a.fen ?? '').split(' ')[0], boardB = String(b.fen ?? '').split(' ')[0];
    const took = pieces(boardB, 'pnbrqkPNBRQK') < pieces(boardA, 'pnbrqkPNBRQK');
    const out: SfxName[] = [took ? 'capture' : 'wood'];
    if ((bm.at(-1) ?? '').length === 5) out.push('crown');
    try { if (new Chess(b.fen).inCheck()) out.push('check'); } catch { /* bad fen: no check sound */ }
    return out;
  }

  if (game === 'checkers') {
    if ((b.plies ?? 0) < (a.plies ?? 0)) return ['shuffle'];
    if ((b.plies ?? 0) === (a.plies ?? 0)) return [];
    const ba = String(a.b ?? ''), bb = String(b.b ?? '');
    const taken = pieces(ba, 'bBrR') - pieces(bb, 'bBrR');
    const out: SfxName[] = taken > 0 ? Array.from({ length: Math.min(4, taken) }, () => 'capture' as SfxName) : ['wood'];
    if (pieces(bb, 'BR') > pieces(ba, 'BR')) out.push('crown');
    return out;
  }

  if (game === 'dominoes') {
    if ((b.handNo ?? 0) !== (a.handNo ?? 0)) return ['shuffle', 'deal'];
    const la = a.line?.length ?? 0, lb = b.line?.length ?? 0;
    if (lb > la) return ['domino'];
    if (handTotal(b) > handTotal(a)) return ['draw'];
    return [];
  }

  // Card tables (Spades, Euchre, Bid Whist, Hearts, Tunk, Hold'em).
  const round = (v: any) => `${v.handNo ?? ''}/${v.roundNo ?? ''}`;
  if (round(a) !== round(b)) return ['shuffle', 'deal'];
  const out: SfxName[] = [];
  const ta = a.trick?.length ?? 0, tb = b.trick?.length ?? 0;
  if (tb > ta) out.push('card');
  else if (tb < ta || (JSON.stringify(a.last ?? null) !== JSON.stringify(b.last ?? null) && b.last)) out.push('card', 'sweep');
  if ((b.board?.length ?? 0) > (a.board?.length ?? 0)) out.push('card');
  const pot = (v: any) => (Number(v.pot) || 0) + (Array.isArray(v.bets) ? v.bets.reduce((s: number, n: unknown) => s + (Number(n) || 0), 0) : 0);
  if (pot(b) > pot(a)) out.push('chips');
  if (!out.length) {
    const ha = handTotal(a), hb = handTotal(b);
    if (hb > ha) out.push('draw');
    else if (hb < ha || (a.discard?.length ?? 0) !== (b.discard?.length ?? 0) || (a.spreads?.length ?? 0) !== (b.spreads?.length ?? 0)) out.push('card');
    else if (JSON.stringify(a.bids ?? null) !== JSON.stringify(b.bids ?? null) || a.phase !== b.phase) out.push('tick');
  }
  return out;
}

/** Solitaire: a fresh deal riffles; stock flips and moves snap; a card onto a foundation chimes too. */
export function solitaireSfx(a: { seed: number; moves: number; foundations: string[][]; stock: string[]; waste: string[] } | null, b: typeof a): SfxName[] {
  if (!a || !b) return [];
  if (a.seed !== b.seed) return ['shuffle', 'deal'];
  if (b.moves === a.moves) return [];
  if (b.moves < a.moves) return ['draw']; // undo
  const fa = a.foundations.reduce((n, f) => n + f.length, 0), fb = b.foundations.reduce((n, f) => n + f.length, 0);
  if (fb > fa) return ['card', 'tick'];
  if (b.stock.length > a.stock.length) return ['sweep']; // waste turned back over
  return ['card'];
}

/** Blackjack: chips on the bet, a card per card dealt, a riffle when the shoe is reshuffled. */
export function blackjackSfx(a: { round: number; shuffled: boolean; chips: number; dealer: string[]; hands: { cards: string[] }[] } | null, b: typeof a): SfxName[] {
  if (!a || !b) return [];
  const cards = (s: NonNullable<typeof a>) => s.dealer.length + s.hands.reduce((n, h) => n + (h.cards?.length ?? 0), 0);
  const out: SfxName[] = [];
  if (b.round !== a.round) { if (b.shuffled) out.push('shuffle'); out.push('chips', 'deal'); return out; }
  if (cards(b) > cards(a)) out.push('card');
  if (b.chips !== a.chips) out.push('chips');
  return out;
}

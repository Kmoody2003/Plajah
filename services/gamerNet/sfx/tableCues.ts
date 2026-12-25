// What a player should hear and see when a table changes, and when: each cue lands at the instant the piece, tile or
// card does. Pure: (game, view before, view after, my seat) → cues, so CPU and online play feel the same and tests can
// check it. How each moment looks and sounds is Playkit's business (playkit/tabletop/moments.ts).
import { Chess } from 'chess.js';
import type { MomentName } from '../../../playkit/tabletop/moments';
import type { SfxName } from '../../../playkit/tabletop/sound';
import { tableSfx } from './tableSfx';

/** Where on the table: the piece that moved, the nth piece taken, the new tile, … */
export type CueSpot = 'moved' | `gone${number}` | 'tile' | 'pot' | 'board' | 'discard' | 'spread' | 'felt';
export interface Cue { /** ms from now. */ at: number; moment?: MomentName; /** Sound only (or in place of the moment's own). */ sound?: SfxName; spot?: CueSpot; text?: string; pitch?: number; /** Particles fly to this seat. */ toSeat?: 'me' | 'them'; amount?: number }

/** Four-seat tables play their card and trick cues from the trick animation itself (TrickFelt). */
export const TRICK_GAMES = new Set(['spades', 'euchre', 'bidwhist', 'hearts']);
export const LAND_MS = 300, JUMP_MS = 260;
/** Time for the last trick to be shown and swept before the next hand's shuffle. */
const AFTER_TRICK_MS = 1500;

const parse = (s: string): any => { try { return JSON.parse(s); } catch { return null; } };

/** `onBeat`: rhythm play, where sounds answer the tap at once instead of waiting for the landing. */
export function tableCues(game: string, prevView: string, nextView: string, me: number, onBeat = false): Cue[] {
  const names = tableSfx(game, prevView, nextView);
  const a = parse(prevView), b = parse(nextView);
  if (!a || !b || prevView === nextView) return [];
  const out: Cue[] = [];
  const land = onBeat ? 0 : LAND_MS;

  if (game === 'chess') {
    if (names[0] === 'shuffle') return [{ at: 0, sound: 'shuffle' }];
    if (names.includes('capture')) out.push({ at: land, moment: 'capture', spot: 'moved' }); else if (names.includes('wood')) out.push({ at: land, moment: 'land', spot: 'moved' });
    if (names.includes('crown')) out.push({ at: land + 120, moment: 'crown', spot: 'moved' });
    if (names.includes('check')) {
      let mate = false; try { mate = new Chess(b.fen).isCheckmate(); } catch { /* bad fen */ }
      out.push(mate ? { at: land + 160, moment: 'mate', spot: 'moved', text: 'Checkmate' } : { at: land + 160, moment: 'check', spot: 'moved', text: 'Check' });
    }
    return out;
  }

  if (game === 'checkers') {
    if (names[0] === 'shuffle') return [{ at: 0, sound: 'shuffle' }];
    const taken = names.filter(n => n === 'capture').length;
    // One jump slides like any move; a chain follows its path, one hop per piece, each a step higher.
    for (let i = 0; i < taken; i++) out.push({ at: onBeat ? i * 80 : taken === 1 ? LAND_MS : JUMP_MS * (i + 0.8), moment: 'capture', spot: `gone${i}`, pitch: 1 + i * 0.12 });
    const end = taken > 1 && !onBeat ? JUMP_MS * taken : land;
    if (!taken && names.includes('wood')) out.push({ at: land, moment: 'land', spot: 'moved' });
    if (taken > 1) out.push({ at: end, moment: 'banner', spot: 'moved', text: taken === 2 ? 'Double jump' : taken === 3 ? 'Triple jump' : 'Mega jump' });
    if (names.includes('crown')) out.push({ at: end + 120, moment: 'crown', spot: 'moved', text: 'King' });
    return out;
  }

  if (game === 'dominoes') {
    if (names.includes('domino')) return [{ at: onBeat ? 0 : 170, moment: 'tile', spot: 'tile' }];
    if (names.includes('shuffle')) {
      const h = b.lastHand;
      if (h && h.winner === me) out.push({ at: 60, moment: 'pot', spot: 'felt', text: h.blocked ? `Blocked: +${h.points}` : `Domino! +${h.points}`, sound: 'trump', toSeat: 'me' });
      else if (h) out.push({ at: 60, moment: 'banner', spot: 'felt', text: h.winner === null ? 'Blocked' : `They went out: +${h.points}`, sound: 'domino' });
      out.push({ at: 700, sound: 'shuffle' }, { at: 1350, sound: 'deal' });
      return out;
    }
    return names.map((sound, i) => ({ at: i * 80, sound }));
  }

  if (game === 'holdem') {
    const fresh = b.handNo !== a.handNo, ended = b.lastHand && b.lastHand.handNo !== a.lastHand?.handNo;
    if (!fresh && !ended) {
      const more = (b.board?.length ?? 0) - (a.board?.length ?? 0);
      for (let i = 0; i < more; i++) out.push({ at: 130 + (more >= 3 ? Math.min(i, 2) * 110 : 0) + (i > 2 ? (i - 2) * 160 : 0), sound: 'card' });
      const shoved = [0, 1].find(p => a.stacks?.[p] > 0 && b.stacks?.[p] === 0);
      if (shoved !== undefined) out.push({ at: 0, moment: 'allin', spot: 'pot', text: 'All in' });
      else if (names.includes('chips')) out.push({ at: 0, moment: 'chips', spot: 'pot' });
    }
    if (ended) {
      const w: number[] = b.lastHand.winners ?? [], mine = w.includes(me), split = w.length > 1;
      const big = b.lastHand.pot >= 20 * (a.bb || 20);
      out.push(split ? { at: 80, moment: 'chips', spot: 'pot', text: 'Split pot' }
        : { at: 80, moment: 'pot', spot: 'pot', toSeat: mine ? 'me' : 'them', text: mine ? `+${Number(b.lastHand.pot).toLocaleString('en-US')}` : undefined, amount: big ? 1.8 : 1, ...(mine ? {} : { sound: 'chips' as const }) });
      if (fresh) out.push({ at: 750, sound: 'shuffle' }, { at: 1400, sound: 'card' });
    }
    if (!out.length) return names.map((sound, i) => ({ at: i * 80, sound }));
    return out;
  }

  if (game === 'tunk') {
    if (a.tunker === null && b.tunker !== null && b.tunker !== undefined) out.push({ at: 0, moment: 'tunk', spot: 'felt', text: 'Tunk!' });
    const laid = (b.spreads?.length ?? 0) > (a.spreads?.length ?? 0) && a.roundNo === b.roundNo;
    if (laid) out.push({ at: 120, moment: 'spread', spot: 'spread', text: 'Spread' });
    names.forEach((sound, i) => out.push(sound === 'card' && !laid ? { at: 200, moment: 'card', spot: 'discard' } : { at: (names.includes('shuffle') ? 500 : 0) + i * (sound === 'deal' ? 650 : 80), sound }));
    return out;
  }

  // The four-seat trick tables.
  if (names.includes('shuffle')) return [{ at: AFTER_TRICK_MS, sound: 'shuffle' }, { at: AFTER_TRICK_MS + 650, sound: 'deal' }];
  if (!a.broken && b.broken) out.push(game === 'hearts' ? { at: 520, moment: 'omen', spot: 'felt', text: 'Hearts broken' } : { at: 520, moment: 'banner', spot: 'felt', text: 'Spades broken' });
  names.forEach((sound, i) => { if (!TRICK_GAMES.has(game) || (sound !== 'card' && sound !== 'sweep')) out.push({ at: i * 80, sound }); });
  return out;
}

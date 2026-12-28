// Plajah Gamer Network — game registry. Every first-party game that wants online matches,
// ratings and leaderboards registers its rules here. The server only ever advances a match
// through these rules, so results written to the gamer ledger are verified, not self-reported.
//
// State is an opaque string the rules own (Tic Tac Toe: the 9-char board). Seat 0 moves first.

import * as ttt from './games/ticTacToe';
import { TABLE_GAMES } from './games/table';
import { POOL_GAMES } from './games/poolOnline';

export interface MatchOutcome { winnerSeat: 0 | 1 | null; draw: boolean; detail?: unknown }

export interface GameRules {
  id: string;
  title: string;
  /** Per-move clock for online matches; the player to move forfeits when it runs out. */
  moveTimeMs: number;
  /** `options`: what the host of a friendly match chose, already cleaned by `options()`. Games without options ignore it. */
  initial(options?: unknown): string;
  /** Clean a host's choices (race length, house rules). Ranked matches never carry any. */
  options?(raw: unknown): object;
  seatToMove(state: string): 0 | 1;
  /** Apply a move for `seat`; null when illegal. */
  apply(state: string, seat: 0 | 1, move: unknown): string | null;
  outcome(state: string): MatchOutcome | null;
  /** What `seat` may see (-1 = spectator). Hidden-information games strip other hands, the deck and the RNG
   *  seed here; the server never sends raw `state` for a game that defines this. Default: everything. */
  viewFor?(state: string, seat: number): string;
  /** Extra time before the clock of the next move starts to count: balls still rolling, a new rack. */
  settleMs?(state: string): number;
  /** The clock ran out. Return the state play goes on from (a lost turn), or null when that forfeits the match. Default: forfeit. */
  late?(state: string): string | null;
  /** The game is its own page, not a board the app can draw: invites open it with ?join=CODE. */
  ownPage?: string;
}

const ticTacToe: GameRules = {
  id: 'ttt',
  title: 'Cyber Tic Tac Toe',
  moveTimeMs: 45_000,
  initial: () => ttt.EMPTY,
  seatToMove: s => (ttt.turnOf(s) === 'X' ? 0 : 1),
  apply: (s, seat, move) => ttt.play(s, Number(move), seat === 0 ? 'X' : 'O'),
  outcome: s => {
    const o = ttt.outcome(s);
    if (!o) return null;
    return o.kind === 'draw' ? { winnerSeat: null, draw: true } : { winnerSeat: o.mark === 'X' ? 0 : 1, draw: false, detail: o.line };
  },
};

export const GAMES: Readonly<Record<string, GameRules>> = { [ticTacToe.id]: ticTacToe, ...Object.fromEntries([...TABLE_GAMES, ...POOL_GAMES].map(g => [g.id, g])) };
export const gameRules = (id: unknown): GameRules | null => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(GAMES, id) ? GAMES[id] : null);

/**
 * Games that log play history to the ledger but have no server-refereed matches yet (LOCAL_PLAY only,
 * source 'self', never scored). Ids match data/plajahGamesCatalog.ts so "Jump back in" on the Games page
 * follows the player across devices. Never queue or rate these: they are not in GAMES.
 */
export const PLAY_ONLY_GAMES: ReadonlySet<string> = new Set([
  'ravencrest', 'era-clash-2d', 'era-clash-3d', 'apex-elohim', 'rift-realm', 'lexicon',
  'kith-circuit', 'kith-tennis', 'kith-kombat', 'kith-crystals', 'kith-rhythm', 'kith-quest', 'kith-prism',
  'sketch-rush', 'brain-rush', 'crowd-says', 'impostor-night', 'firstlight', 'solitaire', 'blackjack',
  'pool', 'table-tennis', 'foosball', 'darts', 'air-hockey', 'bowling', 'skee-ball',
]);
export const canLogPlay = (id: unknown): boolean => !!gameRules(id) || (typeof id === 'string' && PLAY_ONLY_GAMES.has(id));

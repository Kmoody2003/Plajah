// Pool between two people on two screens. The server plays every shot itself with the same physics and rules as the table (pool.ts), so its result is
// the official one; a player only ever sends what they did with the cue. The state carries the last move and the table it was played from, so the
// other screen can roll the same shot.
//
// A turn has a clock. The first time it runs out the turn is lost; twice running, or leaving, loses the match.

import { TABLE, newPool, onTable, picks, play, type PoolGame, type PoolMove, type PoolState, type Seat } from './pool';
import { newSeed, parse } from './rng';

export interface PoolOptions { race: number; calls: PoolState['calls'] }
export interface OnlinePool {
  s: PoolState;
  /** Moves so far, lost turns included: how a screen knows what it has not shown yet. */ n: number;
  /** The table before the last move, the move, and who made it. */ prev: PoolState | null; move: PoolMove | null; by: Seat;
  /** How long the balls rolled, in ms. */ roll: number; /** The last move also ended a rack. */ ended?: boolean;
  /** Turns lost to the clock, in a row, by seat. */ late: [number, number]; /** This seat just lost its turn to the clock. */ slow?: Seat;
}
export const POOL_IDS: Record<PoolGame, string> = { eight: 'pool8', nine: 'pool9' };
export const poolOf = (id: string): PoolGame | null => (id === 'pool8' ? 'eight' : id === 'pool9' ? 'nine' : null);
/** Every ranked match is played on these terms; friends choose their own. */
export const RANKED: PoolOptions = { race: 2, calls: 'house' };
export const TURN_MS = 45_000, GRACE_MS = 2_000, SEATING_MS = 30_000, LATE_LIMIT = 2;
const RACES = [1, 2, 3, 5, 7], other = (s: Seat): Seat => (s ? 0 : 1);

/** Whatever was asked for, as something the table allows. */
export function poolOptions(raw: unknown): PoolOptions { const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<PoolOptions>; return { race: RACES.includes(o.race as number) ? o.race! : RANKED.race, calls: o.calls === 'every' ? 'every' : 'house' }; }

export function openTable(game: PoolGame, raw?: unknown, seed = newSeed()): OnlinePool {
  const o = poolOptions(raw), n = seed >>> 0, breaker: Seat = (n >>> 7) & 1 ? 1 : 0; // the coin toss
  return { s: newPool({ game, race: o.race, calls: o.calls, cloth: 'club', breaker, seed: n }), n: 0, prev: null, move: null, by: breaker, roll: 0, late: [0, 0] };
}

/** Keep only what a move is made of: it is stored and sent to the other player. */
function tidy(m: PoolMove): PoolMove | null {
  if (m?.t === 'pick') return { t: 'pick', pick: m.pick }; if (m?.t !== 'shot' || !m.shot || typeof m.shot !== 'object') return null;
  const { ax, ay, speed, side, top, raise } = m.shot; return { t: 'shot', shot: { ax, ay, speed, side, top, raise }, ...(m.at ? { at: [m.at[0], m.at[1]] as [number, number] } : {}), ...(m.call ? { call: { ball: m.call.ball, pocket: m.call.pocket } } : {}), ...(m.safe ? { safe: true } : {}), ...(m.push ? { push: true } : {}) };
}
const numbers = (m: PoolMove): boolean => m.t !== 'shot' || Object.values(m.shot).every((v) => typeof v === 'number' && Number.isFinite(v));

export function step(o: OnlinePool, seat: Seat, raw: unknown): OnlinePool | null {
  const move = raw && typeof raw === 'object' ? tidy(raw as PoolMove) : null; if (!move || !numbers(move)) return null;
  const r = play(o.s, seat, move, true); if (!r) return null; let s = r.state; const ended = s.phase === 'rack', late: [number, number] = [...o.late]; late[seat] = 0;
  if (ended) s = play(s, s.turn, { t: 'next' }, true)!.state; // nobody has to press a button for the next rack
  return { s, n: o.n + 1, prev: o.s, move, by: seat, roll: r.sim ? Math.round(r.sim.time * 1000) : 0, ...(ended ? { ended } : {}), late };
}

/** The clock ran out on the player at the table. Null when that loses them the match. */
export function runOut(o: OnlinePool): OnlinePool | null {
  const seat = o.s.turn, you = other(seat), late: [number, number] = [...o.late]; if (++late[seat] >= LATE_LIMIT) return null;
  const s: PoolState = { ...o.s, balls: o.s.balls.map((b) => ({ ...b })), last: null }, next = { n: o.n + 1, prev: null, move: null, by: seat, roll: 0, late, slow: seat };
  if (s.phase === 'ask') return { s: play(s, seat, { t: 'pick', pick: picks(s)[0] }, true)!.state, ...next }; // the plain answer, and they get another clock to play it
  if (s.phase === 'break') return { s: { ...s, turn: you, breaker: you }, ...next };
  return { s: { ...s, turn: you, hand: 'any', canPush: false, quiet: s.quiet + 1 }, ...next };
}

const read = (s: string): OnlinePool | null => parse<OnlinePool>(s);
export const onlineRules = (game: PoolGame) => ({
  id: POOL_IDS[game], title: game === 'eight' ? 'Pool: 8-ball' : 'Pool: 9-ball', moveTimeMs: TURN_MS, ownPage: '/games/pool/play/index.html',
  options: poolOptions,
  initial: (o?: unknown): string => JSON.stringify(openTable(game, o)),
  seatToMove: (s: string): Seat => read(s)?.s.turn ?? 0,
  apply: (s: string, seat: Seat, move: unknown): string | null => { const o = read(s), r = o && step(o, seat, move); return r ? JSON.stringify(r) : null; },
  outcome: (s: string): { winnerSeat: Seat; draw: false; detail: { score: [number, number] } } | null => { const o = read(s); return o?.s.phase === 'over' ? { winnerSeat: o.s.winner!, draw: false, detail: { score: o.s.score } } : null; },
  /** The clock starts when the balls have stopped, not when the cue strikes. */
  settleMs: (s: string): number => { const o = read(s); return !o ? 0 : GRACE_MS + (o.n === 0 ? SEATING_MS : o.slow !== undefined ? 1500 : (o.move?.t === 'shot' ? o.roll + 3500 : 1500) + (o.ended ? 6000 : 0)); },
  late: (s: string): string | null => { const o = read(s), r = o && runOut(o); return r ? JSON.stringify(r) : null; },
});
export const POOL_GAMES = [onlineRules('eight'), onlineRules('nine')];
/** Same table? Used by a screen to check itself against the server. */
export const sameTable = (a: PoolState, b: PoolState): boolean => a.turn === b.turn && a.phase === b.phase && a.hand === b.hand && a.score[0] === b.score[0] && a.score[1] === b.score[1] && a.solids === b.solids && a.balls.length === b.balls.length && a.balls.every((p, i) => { const q = b.balls[i]; return p.id === q.id && onTable(p) === onTable(q) && (!onTable(p) || (Math.abs(p.x - q.x) < 1e-9 && Math.abs(p.y - q.y) < 1e-9)); });
export { TABLE };

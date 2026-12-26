// Pool: 8-ball and 9-ball. Pure rules for a match between two seats, shared by the table, the computer players and (later) the server.
//
// A shot is sent as whole numbers. play() rolls it with the same physics everywhere (playkit/physics/billiards.ts), then the referee below reads what
// touched what and decides: foul or fair, whose turn, who owns which balls, who won the rack. Nobody reports a ball they pocketed; it is worked out.
//
// The rules follow the common tournament rules (call your shot in 8-ball, ball in hand after a foul, push-out and three fouls in 9-ball). Two choices
// are ours: "house" calling in 8-ball, where only the 8 must be called, and a rack that goes nowhere for 40 shots is started again.

import { CLOTHS, isFree, nineFootTable, rack, simulate, type BallState, type Contact, type Shot, type SimResult, type TableShape } from '../../../playkit/physics/billiards';
import { newSeed, parse } from './rng';

export type PoolGame = 'eight' | 'nine';
export type Seat = 0 | 1;
export type Group = 'solid' | 'stripe';
/** none: play it where it lies. kitchen: behind the head line. any: anywhere. */
export type Hand = 'none' | 'kitchen' | 'any';
export type Foul = 'scratch' | 'cueOff' | 'noTouch' | 'wrongBall' | 'noRail' | 'ballOff' | 'badBreak' | 'kitchen';
export type WinWay = 'eight' | 'nine' | 'nineBreak' | 'earlyEight' | 'wrongPocket' | 'eightFoul' | 'eightOff' | 'threeFouls';
/** A question put to the player whose turn it is. */
export type Ask = 'badBreak' | 'eightBreak' | 'pushed';
export type Pick = 'play' | 'rebreak' | 'youBreak' | 'spot' | 'pass';
export interface Call { ball: number; pocket: number }

export interface Ruling {
  shooter: Seat; foul: Foul | null; /** Object balls that went down on this shot. */ down: number[];
  /** The shooter goes on. */ again: boolean;
  breakShot?: boolean; push?: boolean; safe?: boolean; /** Pocketed something, but not what was called. */ missedCall?: boolean;
  /** This shot settled who has which balls. */ group?: Group; won?: Seat; how?: WinWay;
  /** The shooter now has two fouls in a row: one more loses the rack. */ warned?: boolean; /** Balls put back on their spot. */ spotted?: number[]; stale?: boolean;
}
export interface PoolState {
  game: PoolGame; race: number; calls: 'every' | 'house'; cloth: keyof typeof CLOTHS;
  balls: BallState[]; turn: Seat; /** What is being waited for. */ phase: 'break' | 'shot' | 'ask' | 'rack' | 'over';
  ask: Ask | null; hand: Hand;
  /** Seat 0's balls in 8-ball; null while the table is open. */ solids: Seat | null;
  /** Fouls in a row, by seat (9-ball). */ fouls: [number, number];
  /** The shot right after the break: a push-out may be called. */ canPush: boolean;
  score: [number, number]; breaker: Seat; rackNo: number; seed: number; quiet: number; shots: number; last: Ruling | null; winner: Seat | null;
}
export type PoolMove =
  /** `at` places the cue ball first, in thousandths of a millimetre from the middle of the table. */
  | { t: 'shot'; shot: Shot; at?: [number, number]; call?: Call | null; safe?: boolean; push?: boolean }
  | { t: 'pick'; pick: Pick }
  | { t: 'next' };

export const TABLE: TableShape = nineFootTable();
export const QUIET_LIMIT = 40, RACES = [1, 3, 5, 7] as const;
const other = (s: Seat): Seat => (s === 0 ? 1 : 0), GRID = 1_000_000;
export const onTable = (b: BallState): boolean => b.pocket < 0 && !b.off;
export const groupOf = (id: number): Group | null => (id === 0 || id === 8 ? null : id < 8 ? 'solid' : 'stripe');
export const seatGroup = (s: PoolState, seat: Seat): Group | null => (s.solids === null ? null : s.solids === seat ? 'solid' : 'stripe');
/** The balls this seat may touch first. */
export function targets(s: PoolState, seat: Seat = s.turn): number[] {
  const up = s.balls.filter((b) => b.id && onTable(b)).map((b) => b.id).sort((a, b) => a - b);
  if (s.phase === 'break') return s.game === 'nine' ? [1] : up;
  if (s.game === 'nine') return up.slice(0, 1);
  const g = seatGroup(s, seat), mine = up.filter((id) => (g ? groupOf(id) === g : id !== 8)); return mine.length ? mine : up.filter((id) => id === 8);
}
/** Must this shot be called? */
export const mustCall = (s: PoolState): boolean => s.game === 'eight' && s.phase === 'shot' && (s.calls === 'every' || targets(s)[0] === 8);

const fresh = (s: PoolState, breaker: Seat, seed: number): PoolState => ({ ...s, balls: rack(TABLE, s.game, seed), turn: breaker, breaker, phase: 'break', ask: null, hand: 'kitchen', solids: null, fouls: [0, 0], canPush: false, quiet: 0, seed });
const nextSeed = (n: number): number => (Math.imul(n ^ 0x5bd1e995, 0x2545f491) + 0x6d2b79f5) >>> 0;
export function newPool(o: { game: PoolGame; race?: number; calls?: PoolState['calls']; cloth?: PoolState['cloth']; breaker?: Seat; seed?: number }): PoolState {
  const s: PoolState = { game: o.game, race: o.race ?? 3, calls: o.calls ?? 'every', cloth: o.cloth ?? 'club', balls: [], turn: 0, phase: 'break', ask: null, hand: 'kitchen', solids: null, fouls: [0, 0], canPush: false, score: [0, 0], breaker: 0, rackNo: 1, seed: 0, quiet: 0, shots: 0, last: null, winner: null };
  return fresh(s, o.breaker ?? 0, (o.seed ?? newSeed()) >>> 0);
}

/** May the cue ball be put here now? */
export const canPlace = (s: PoolState, x: number, y: number): boolean => s.hand !== 'none' && (s.hand === 'any' || x <= TABLE.headX) && isFree(TABLE, s.balls, 0, x, y);

/** Put a ball back on the foot spot, or as close behind it as there is room (in front, if the way back is full). */
function spot(balls: BallState[], id: number): void {
  const b = balls.find((q) => q.id === id)!; b.pocket = -1; delete b.off; b.y = 0;
  const free = (x: number): boolean => isFree(TABLE, balls, id, x, 0); let x = TABLE.footX;
  if (!free(x)) { const step = 0.0005, end = TABLE.hx - TABLE.R - 0.0001; while (x <= end && !free(x)) x += step; if (x > end) { x = TABLE.footX; while (!free(x)) x -= step; } } b.x = x;
}

/** The cushion a ball is resting against already: pressing it there again is not "driven to a rail". */
function restingOn(b: BallState): number { const i = TABLE.segments.findIndex((g, k) => { const d = (b.x - g.x1) * g.nx + (b.y - g.y1) * g.ny - TABLE.R, ex = g.x2 - g.x1, ey = g.y2 - g.y1, l = (b.x - g.x1) * ex + (b.y - g.y1) * ey; return k < TABLE.segments.length && Math.abs(d) < 0.0004 && l >= 0 && l <= ex * ex + ey * ey; }); return i; }

/** What touched what, in the words the rules use. */
export interface Report { first: number | null; down: number[]; where: Map<number, number>; off: number[]; scratch: boolean; cueOff: boolean; /** Something reached a cushion after the first touch. */ rail: boolean; /** Object balls driven to a cushion. */ driven: number; fromKitchen: boolean }
export function report(before: ReadonlyArray<BallState>, contacts: ReadonlyArray<Contact>, after: ReadonlyArray<BallState>): Report {
  const r: Report = { first: null, down: [], where: new Map(), off: [], scratch: false, cueOff: false, rail: false, driven: 0, fromKitchen: false }, rest = new Map(before.filter(onTable).map((b) => [b.id, restingOn(b)])), hit = new Map<number, number>([[0, 0]]), driven = new Set<number>(); let away = false;
  for (const c of contacts) {
    if (c.kind === 'ball') { hit.set(c.ball, c.t); hit.set(c.other, c.t); const o = c.ball === 0 ? c.other : c.other === 0 ? c.ball : -1; if (r.first === null && o > 0) { r.first = o; const b = before.find((q) => q.id === o)!; r.fromKitchen = !away && b.x <= TABLE.headX; } }
    else if (c.kind === 'cushion') { if (c.ball === 0 && c.x > TABLE.headX) away = true; if (rest.get(c.ball) === c.other && c.t - (hit.get(c.ball) ?? 0) < 0.12) continue; if (c.ball) driven.add(c.ball); if (r.first !== null) r.rail = true; }
    else if (c.kind === 'pocket') { if (c.ball) { r.down.push(c.ball); r.where.set(c.ball, c.other); driven.add(c.ball); } }
  }
  for (const b of after) { if (!b.off || before.find((q) => q.id === b.id)?.off) continue; if (b.id) r.off.push(b.id); else r.cueOff = true; }
  r.scratch = after.some((b) => b.id === 0 && b.pocket >= 0); r.driven = driven.size; return r;
}

export interface Played { state: PoolState; /** Null for a choice. */ sim: SimResult | null; /** The table the shot was played from, cue ball in place. */ from: BallState[] }
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** Play a move for `seat`; null when it is not allowed. `bare` keeps no paths (for the server and the computer players). */
export function play(s: PoolState, seat: Seat, move: unknown, bare = false): Played | null {
  const m = move as PoolMove; if (!m || typeof m !== 'object' || s.phase === 'over' || seat !== s.turn) return null;
  if (m.t === 'next') return s.phase === 'rack' ? { state: { ...fresh(s, other(s.breaker), nextSeed(s.seed)), rackNo: s.rackNo + 1, last: null }, sim: null, from: s.balls } : null;
  if (m.t === 'pick') return s.phase === 'ask' && picks(s).includes(m.pick) ? { state: choose(s, m.pick), sim: null, from: s.balls } : null;
  if (m.t !== 'shot' || (s.phase !== 'break' && s.phase !== 'shot') || !m.shot || typeof m.shot !== 'object') return null;
  if (!whole(m.shot.ax) || !whole(m.shot.ay) || !whole(m.shot.speed) || (!m.shot.ax && !m.shot.ay)) return null;
  const from = s.balls.map((b) => ({ ...b })), cue = from.find((b) => b.id === 0)!; let placed = false;
  if (m.at) { if (!Array.isArray(m.at) || !whole(m.at[0]) || !whole(m.at[1])) return null; const x = m.at[0] / GRID, y = m.at[1] / GRID; if (!canPlace(s, x, y)) return null; Object.assign(cue, { x, y, pocket: -1 }); delete cue.off; placed = true; }
  if (!onTable(cue)) return null; if (m.push && !s.canPush) return null;
  const call = m.call && whole(m.call.ball) && whole(m.call.pocket) ? m.call : null, sim = simulate(TABLE, from, 0, m.shot, { cloth: CLOTHS[s.cloth], bare });
  return { state: referee({ ...s, balls: from }, sim, { call, safe: !!m.safe, push: !!m.push, kitchen: placed && s.hand === 'kitchen' }), sim, from };
}

/** What may be answered to the question on the table. */
export const picks = (s: PoolState): Pick[] => (s.ask === 'badBreak' ? ['play', 'rebreak', 'youBreak'] : s.ask === 'eightBreak' ? ['spot', 'rebreak'] : s.ask === 'pushed' ? ['play', 'pass'] : []);
function choose(s: PoolState, pick: Pick): PoolState {
  const on: PoolState = { ...s, phase: 'shot', ask: null, balls: s.balls.map((b) => ({ ...b })) };
  if (pick === 'rebreak') return fresh(s, s.turn, nextSeed(s.seed)); if (pick === 'youBreak') return fresh(s, other(s.turn), nextSeed(s.seed));
  if (pick === 'spot') spot(on.balls, 8); if (pick === 'pass') on.turn = other(s.turn); return on;
}

interface Said { call: Call | null; safe: boolean; push: boolean; kitchen: boolean }
function referee(s: PoolState, sim: SimResult, said: Said): PoolState {
  const me = s.turn, you = other(me), isBreak = s.phase === 'break', r = report(s.balls, sim.contacts, sim.balls), balls = sim.balls.map((b) => ({ ...b })), legal = targets(s), rule: Ruling = { shooter: me, foul: null, down: r.down, again: false };
  if (isBreak) rule.breakShot = true; if (said.push) rule.push = true; if (said.safe) rule.safe = true;
  // the fouls every shot is held to, the plainest first
  rule.foul = r.scratch ? 'scratch' : r.cueOff ? 'cueOff' : r.first === null && !said.push ? 'noTouch' : !said.push && !legal.includes(r.first!) ? 'wrongBall' : r.off.length ? 'ballOff' : said.kitchen && !isBreak && r.fromKitchen ? 'kitchen' : !isBreak && !said.push && !r.rail && !r.down.length ? 'noRail' : null;
  const next: PoolState = { ...s, balls, turn: you, phase: 'shot', ask: null, hand: rule.foul ? 'any' : 'none', canPush: false, shots: s.shots + 1, quiet: r.down.length ? 0 : s.quiet + 1, last: rule };
  const back = (id: number): void => { spot(balls, id); (rule.spotted ??= []).push(id); }, win = (seat: Seat, how: WinWay): PoolState => { rule.won = seat; rule.how = how; const score: [number, number] = [s.score[0] + (seat === 0 ? 1 : 0), s.score[1] + (seat === 1 ? 1 : 0)], done = score[seat] >= s.race; return { ...next, score, hand: 'none', phase: done ? 'over' : 'rack', winner: done ? seat : null, turn: other(s.breaker) }; };
  const done = s.game === 'nine' ? nine() : eight(); if (done.phase === 'shot' && done.quiet >= QUIET_LIMIT) { rule.stale = true; rule.again = false; return { ...fresh(done, s.breaker, nextSeed(s.seed)), last: rule }; } return done;

  function nine(): PoolState {
    if (isBreak && !rule.foul && !r.down.length && r.driven < 4) { rule.foul = 'badBreak'; next.hand = 'any'; }
    const nineDown = r.down.includes(9), fouls: [number, number] = [...s.fouls]; next.fouls = fouls;
    if (nineDown && !rule.foul && !said.push) return win(me, isBreak ? 'nineBreak' : 'nine');
    if (nineDown || r.off.includes(9)) back(9);
    if (rule.foul) { fouls[me]++; if (fouls[me] >= 3) return win(you, 'threeFouls'); if (fouls[me] === 2) rule.warned = true; return next; }
    if (said.push) { next.phase = 'ask'; next.ask = 'pushed'; return next; }
    fouls[me] = 0; rule.again = r.down.length > 0; next.turn = rule.again ? me : you; next.canPush = isBreak; return next;
  }

  function eight(): PoolState {
    const eightDown = r.down.includes(8), eightOff = r.off.includes(8);
    if (isBreak) {
      if (eightOff) { back(8); next.hand = 'kitchen'; return next; }
      if (eightDown) { if (!rule.foul) next.turn = me; else next.hand = 'kitchen'; next.phase = 'ask'; next.ask = 'eightBreak'; return next; } // back on its spot, or break again: the breaker's choice, the other player's after a foul
      if (rule.foul) { next.hand = 'kitchen'; return next; }
      if (!r.down.length && r.driven < 4) { rule.foul = 'badBreak'; next.hand = 'none'; next.phase = 'ask'; next.ask = 'badBreak'; return next; }
      rule.again = r.down.length > 0; next.turn = rule.again ? me : you; return next;
    }
    const onEight = legal[0] === 8, inCall = said.call !== null && r.where.get(said.call.ball) === said.call.pocket;
    if (eightOff) return win(you, 'eightOff');
    if (eightDown) return !onEight ? win(you, 'earlyEight') : rule.foul ? win(you, 'eightFoul') : said.call?.ball === 8 && inCall && !said.safe ? win(me, 'eight') : win(you, 'wrongPocket');
    if (rule.foul) return next;
    const mine = seatGroup(s, me), counted = s.calls === 'every' ? (inCall && (!mine || groupOf(said.call!.ball) === mine) ? said.call!.ball : null) : r.down.find((id) => !mine || groupOf(id) === mine) ?? null;
    if (r.down.length && counted === null && !said.safe) rule.missedCall = true;
    if (counted === null || said.safe) return next;
    if (!mine) { rule.group = groupOf(counted)!; next.solids = rule.group === 'solid' ? me : you; }
    rule.again = true; next.turn = me; return next;
  }
}

// ── the shape every refereed Plajah game has (registry.ts). The online table wraps it with a clock and the last shot: poolOnline.ts ──
export const poolRules = (game: PoolGame, race = 3) => ({
  initial: (): string => JSON.stringify(newPool({ game, race })),
  seatToMove: (s: string): Seat => parse<PoolState>(s)?.turn ?? 0,
  apply: (s: string, seat: Seat, move: unknown): string | null => { const st = parse<PoolState>(s), r = st && play(st, seat, move, true); return r ? JSON.stringify(r.state) : null; },
  outcome: (s: string): { winnerSeat: Seat; draw: false; detail: { score: [number, number] } } | null => { const st = parse<PoolState>(s); return st?.phase === 'over' ? { winnerSeat: st.winner!, draw: false, detail: { score: st.score } } : null; },
});

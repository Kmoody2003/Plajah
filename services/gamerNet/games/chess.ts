// Chess — full legality from chess.js (BSD-2): check, castling, en passant, promotion, mate, stalemate,
// 50-move rule, threefold repetition and insufficient material. Shared by client and server.
//
// State: { moves: ['e2e4', 'e7e5', …] (UCI), fen }. The server replays the move list, so threefold repetition
// is judged from the real history, never from a client-supplied position. Seat 0 = white.
// Move: { from: 'e2', to: 'e4', promotion?: 'q' | 'r' | 'b' | 'n' }.

import { Chess } from 'chess.js';
import { parse } from './rng';

export const ID = 'chess';
export interface ChessState { moves: string[]; fen: string }

export const START: ChessState = { moves: [], fen: new Chess().fen() };

export function replay(moves: ReadonlyArray<string>): Chess | null {
  const c = new Chess();
  for (const m of moves) {
    try { c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] || undefined }); } catch { return null; }
  }
  return c;
}

export function play(s: ChessState, move: unknown): ChessState | null {
  if (!move || typeof move !== 'object') return null;
  const { from, to, promotion } = move as { from?: unknown; to?: unknown; promotion?: unknown };
  if (typeof from !== 'string' || typeof to !== 'string' || !/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to)) return null;
  const promo = typeof promotion === 'string' && /^[qrbn]$/.test(promotion) ? promotion : undefined;
  const c = replay(s.moves); if (!c || c.isGameOver()) return null;
  let made;
  try { made = c.move({ from, to, promotion: promo ?? 'q' }); } catch { return null; }
  return { moves: [...s.moves, made.from + made.to + (made.promotion ?? '')], fen: c.fen() };
}

export type ChessEnd = 'checkmate' | 'stalemate' | 'threefold' | 'insufficient' | 'fifty-move';
export function result(s: ChessState): { winner: 0 | 1 | null; reason: ChessEnd } | null {
  const c = replay(s.moves); if (!c) return null;
  if (c.isCheckmate()) return { winner: c.turn() === 'w' ? 1 : 0, reason: 'checkmate' };
  if (c.isStalemate()) return { winner: null, reason: 'stalemate' };
  if (c.isThreefoldRepetition()) return { winner: null, reason: 'threefold' };
  if (c.isInsufficientMaterial()) return { winner: null, reason: 'insufficient' };
  if (c.isDraw()) return { winner: null, reason: 'fifty-move' };
  return null;
}

// ── CPU: alpha-beta on material + piece placement, for local play only ──────────────────
// The score is updated move by move (never re-read from the board), captures are followed to the end so it doesn't
// hang pieces past its horizon, and it stops at a time budget. The browser runs it in a worker (tableBot.ts).
const VAL: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
/** chess.js's own move form (0x88 squares: file = sq & 15, rank 8 = row 0). Its public move() rebuilds the whole legal
 *  move list on every call, far too slow to search with, so the CPU uses the same make/undo steps underneath. The
 *  chosen move still goes through play(), so the CPU can never make an illegal one. */
interface Raw { color: 'w' | 'b'; from: number; to: number; piece: string; captured?: string; promotion?: string; flags: number }
interface Engine { _moves(o: { legal: boolean }): Raw[]; _makeMove(m: Raw): void; _undoMove(): unknown; _isKingAttacked(c: 'w' | 'b'): boolean }
/** Placement bonus: rank from the piece's own side (0 = home) and distance from the centre. */
function place(type: string, color: string, sq: number, endgame: boolean): number {
  const f = sq & 15, r = color === 'w' ? 7 - (sq >> 4) : sq >> 4;
  const df = Math.abs(3.5 - f), dr = Math.abs(3.5 - r), centre = 7 - df - dr; // 6 in the middle, 0 in a corner
  switch (type) {
    case 'p': return r * (endgame ? 12 : 4) + (df < 1 && r >= 3 ? 22 : 0) - (df < 1 && r === 1 ? 14 : 0);
    case 'n': return centre * 9 - 28;
    case 'b': return centre * 5 - (r === 0 ? 14 : 0) - (df < 1 && r === 2 ? 16 : 0); // not in front of its own centre pawns
    case 'r': return (r === 6 ? 20 : 0) + (df < 2 ? 6 : 0);
    case 'q': return centre * (endgame ? 4 : 1);
    default: return endgame ? centre * 8 : (r === 0 ? (f === 6 || f === 2 ? 34 : 0) : -28 * r);
  }
}
/** What a move adds for the side making it. */
function gain(m: Raw, eg: boolean): number {
  let v = place(m.promotion ?? m.piece, m.color, m.to, eg) - place(m.piece, m.color, m.from, eg);
  if (m.captured) v += VAL[m.captured] + place(m.captured, m.color === 'w' ? 'b' : 'w', m.to, eg);
  if (m.promotion) v += VAL[m.promotion] - VAL.p;
  return v;
}
const order = (m: Raw) => (m.captured ? 1000 + VAL[m.captured] * 10 - VAL[m.piece] : 0) + (m.promotion ? 9000 : 0);

class OutOfTime extends Error {}
/** Negamax: `score` is the running total for the side to move. */
function search(e: Engine, us: 'w' | 'b', depth: number, alpha: number, beta: number, score: number, eg: boolean, stop: () => void, quiet = 0): number {
  stop();
  let best = -Infinity, any = false;
  if (depth <= 0) {
    best = score; // standing pat: nobody has to capture
    if (best >= beta || quiet >= 5) return best;
    alpha = Math.max(alpha, best);
  }
  const them = us === 'w' ? 'b' : 'w';
  const moves = e._moves({ legal: false });
  for (const m of (depth <= 0 ? moves.filter(x => x.captured || x.promotion) : moves).sort((a, b) => order(b) - order(a))) {
    e._makeMove(m);
    let v = -Infinity;
    try {
      if (e._isKingAttacked(us)) continue; // not legal: leaves the king in check
      any = true;
      v = -search(e, them, depth - 1, -beta, -alpha, -(score + gain(m, eg)), eg, stop, depth <= 0 ? quiet + 1 : 0);
    } finally { e._undoMove(); }
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  if (depth > 0 && !any) return e._isKingAttacked(us) ? -100000 - depth : 0;
  return best;
}
const uci = (sq: number) => 'abcdefgh'[sq & 15] + (8 - (sq >> 4));
export function cpuMove(s: ChessState, depth = 2, rnd: () => number = Math.random, budgetMs = 900): { from: string; to: string; promotion?: string } {
  const c = replay(s.moves)!;
  const e = c as unknown as Engine;
  const us = c.turn(), them = us === 'w' ? 'b' : 'w', men = c.board().flat().filter(x => !!x).map(x => x!);
  const eg = men.reduce((n, p) => n + (p.type === 'p' ? 0 : VAL[p.type]), 0) < 2600;
  const at = (sq: string) => (8 - Number(sq[1])) * 16 + sq.charCodeAt(0) - 97;
  const score = men.reduce((n, p) => n + (p.color === us ? 1 : -1) * (VAL[p.type] + place(p.type, p.color, at(p.square), eg)), 0);
  const end = Date.now() + budgetMs;
  let ticks = 0;
  let moves = e._moves({ legal: true }).sort((a, b) => order(b) - order(a));
  const drawn = new Set(moves.filter(m => { c.move({ from: uci(m.from), to: uci(m.to), promotion: m.promotion }); const d = c.isThreefoldRepetition(); c.undo(); return d; }));
  // One ply deeper each pass, best line first. A pass cut short by the clock is dropped.
  for (let d = 0; d <= depth; d++) {
    const stop = () => { if (d > 0 && (++ticks & 255) === 0 && Date.now() > end) throw new OutOfTime(); };
    const seen: { m: Raw; v: number }[] = [];
    let top = -Infinity;
    try {
      for (const m of moves) {
        let v = 0;
        if (!drawn.has(m)) {
          e._makeMove(m);
          // The window stays 6 points open so the small random nudge can pick between equal moves.
          try { v = -search(e, them, d, -Infinity, -(top - 6), -(score + gain(m, eg)), eg, stop); } finally { e._undoMove(); }
        }
        v += rnd() * 5; seen.push({ m, v }); if (v > top) top = v;
      }
    } catch (x) { if (x instanceof OutOfTime) break; throw x; }
    seen.sort((a, b) => b.v - a.v); moves = seen.map(x => x.m);
  }
  const best = moves[0];
  return { from: uci(best.from), to: uci(best.to), ...(best.promotion ? { promotion: best.promotion } : {}) };
}

export const initial = () => JSON.stringify(START);
export const seatToMove = (s: string): 0 | 1 => (parse<ChessState>(s)?.fen.split(' ')[1] === 'b' ? 1 : 0);
export function apply(s: string, seat: 0 | 1, move: unknown): string | null {
  const t = parse<ChessState>(s); if (!t || seatToMove(s) !== seat) return null;
  const n = play(t, move); return n ? JSON.stringify(n) : null;
}
export const outcome = (s: string) => {
  const t = parse<ChessState>(s); const r = t && result(t);
  return r ? { winnerSeat: r.winner, draw: r.winner === null, detail: { reason: r.reason } } : null;
};
export const botMove = (s: string) => cpuMove(parse<ChessState>(s)!);

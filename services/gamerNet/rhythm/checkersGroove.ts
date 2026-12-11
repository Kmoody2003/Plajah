// Rhythm Checkers — the pure part. Notes stream down the board like a note highway, one row per beat,
// zig-zagging across the dark squares the way a checker moves (bouncing off the side rails), so every note
// sits on a playable square on every beat. Land your move on a square at the moment a note reaches it,
// on the beat, for a hit. The game's rules never change: rhythm only scores how you play.
//
// Coordinates are the board as the player sees it: display row 0 is the far side (where notes enter),
// display row 7 is yours. A display square is dark when (row + col) is odd.

export type GrooveQuality = 'PERFECT' | 'GOOD' | 'BEAT' | 'MISS';
export interface GrooveNote { id: number; entry: number; col0: number; dir: 1 | -1; hit?: GrooveQuality }
export interface Cell { row: number; col: number }

export const GROOVE_TEMPOS = [
  { id: 'chill', name: 'Chill', bpm: 84 },
  { id: 'groove', name: 'Groove', bpm: 100 },
  { id: 'hype', name: 'Hype', bpm: 120 },
] as const;
export type GrooveTempo = typeof GROOVE_TEMPOS[number]['id'];

export const WINDOWS = { perfectMs: 90, goodMs: 180 };

/** Column of a note `k` rows after entry (k ≥ 0, integer). Bounces off the rails, so (row + col) stays odd. */
export function colAt(n: Pick<GrooveNote, 'col0' | 'dir'>, k: number): number {
  let c = n.col0, d: number = n.dir;
  for (let i = 0; i < k; i++) {
    if (c + d < 0 || c + d > 7) d = -d;
    c += d;
  }
  return c;
}

/** Where a note is at a (fractional) beat: row and column, smoothly between squares. */
export function notePos(n: GrooveNote, beat: number): { row: number; col: number } {
  const t = beat - n.entry;
  const k = Math.floor(t), f = t - k;
  if (k < 0) return { row: t, col: n.col0 };
  const c0 = colAt(n, k), c1 = colAt(n, k + 1);
  return { row: t, col: c0 + (c1 - c0) * f };
}

/** The square a note occupies exactly on integer beat `b` (null when it is off the board). */
export function noteCellAt(n: GrooveNote, b: number): Cell | null {
  const k = Math.round(b - n.entry);
  if (k < 0 || k > 7) return null;
  return { row: k, col: colAt(n, k) };
}

/** A note that will land on `target` exactly `lead` beats after `spawnBeat` (null if the target is light). */
export function planNote(id: number, target: Cell, spawnBeat: number, lead: number, rand: () => number = Math.random): GrooveNote | null {
  if ((target.row + target.col) % 2 !== 1) return null;
  const options: GrooveNote[] = [];
  for (let col0 = 1; col0 < 8; col0 += 2) for (const dir of [1, -1] as const) {
    if (colAt({ col0, dir }, target.row) === target.col) options.push({ id, entry: spawnBeat + lead - target.row, col0, dir });
  }
  return options.length ? options[Math.floor(rand() * options.length)] : null;
}

/** A free-running note entering on `entryBeat`. */
export function randomNote(id: number, entryBeat: number, rand: () => number = Math.random): GrooveNote {
  return { id, entry: entryBeat, col0: 1 + 2 * Math.floor(rand() * 4), dir: rand() < 0.5 ? 1 : -1 };
}

export interface Judgement { quality: GrooveQuality; offsetMs: number; note: GrooveNote | null; beat: number }

/**
 * Judge a move that landed on `landing` at fractional beat `beat`. The nearest whole beat is the target:
 * a note on that square then is a hit (PERFECT/GOOD by timing); no note but on time is BEAT; else MISS.
 */
export function judgeLanding(notes: GrooveNote[], landing: Cell, beat: number, beatSec: number, w = WINDOWS): Judgement {
  const n = Math.round(beat);
  const offsetMs = Math.round(Math.abs(beat - n) * beatSec * 1000);
  const onTime = offsetMs <= w.goodMs;
  // A note that is one square early/late still counts if the press was inside the window of that beat.
  const note = notes.find(x => !x.hit && (() => { const c = noteCellAt(x, n); return c && c.row === landing.row && c.col === landing.col; })()) ?? null;
  if (note && onTime) return { quality: offsetMs <= w.perfectMs ? 'PERFECT' : 'GOOD', offsetMs, note, beat: n };
  return { quality: onTime ? 'BEAT' : 'MISS', offsetMs, note: null, beat: n };
}

export interface GrooveScore { score: number; combo: number; best: number; hits: number; perfects: number; moves: number }
export const blankScore = (): GrooveScore => ({ score: 0, combo: 0, best: 0, hits: 0, perfects: 0, moves: 0 });

const BASE: Record<GrooveQuality, number> = { PERFECT: 300, GOOD: 150, BEAT: 50, MISS: 0 };
/** Multiplier from the combo before this move: ×1, ×2 at 3, ×3 at 6, ×4 at 10. */
export const multiplier = (combo: number) => (combo >= 10 ? 4 : combo >= 6 ? 3 : combo >= 3 ? 2 : 1);

/** Score one of your moves. Jumps on a note hit are worth +100 each. BEAT keeps the combo but does not grow it. */
export function scoreMove(s: GrooveScore, q: GrooveQuality, jumps: number): { next: GrooveScore; gained: number } {
  const hit = q === 'PERFECT' || q === 'GOOD';
  const gained = (BASE[q] + (hit ? 100 * jumps : 0)) * multiplier(s.combo);
  const combo = hit ? s.combo + 1 : q === 'BEAT' ? s.combo : 0;
  return {
    gained,
    next: { score: s.score + gained, combo, best: Math.max(s.best, combo), hits: s.hits + (hit ? 1 : 0), perfects: s.perfects + (q === 'PERFECT' ? 1 : 0), moves: s.moves + 1 },
  };
}

/** Display cell of a board square for the seat viewing it (seat 1 sees the board turned around). */
export const toCell = (sq: number, you: 0 | 1): Cell => { const i = you === 1 ? 63 - sq : sq; return { row: Math.floor(i / 8), col: i % 8 }; };

// CPU thinking off the page's main thread, so the table never freezes while the computer picks a move.
import { tableGame } from './table';

self.onmessage = (e: MessageEvent<{ id: number; game: string; view: string; seat: number }>) => {
  const { id, game, view, seat } = e.data;
  let move: unknown = null;
  try { move = tableGame(game)!.botMove(view, seat as 0 | 1); } catch { /* null: the page thinks for itself */ }
  (self as unknown as Worker).postMessage({ id, move });
};

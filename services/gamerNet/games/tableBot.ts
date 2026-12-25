// Asks the CPU for a move without blocking the page. One worker is kept for the session; if workers are missing or
// one fails to load, the move is worked out on the page instead, so a CPU game can always go on.
import { tableGame } from './table';

let worker: Worker | null = null;
let broken = false;
let nextId = 1;
const waiting = new Map<number, (move: unknown) => void>();

function start(): Worker | null {
  if (worker || broken || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./tableBot.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; move: unknown }>) => { waiting.get(e.data.id)?.(e.data.move); waiting.delete(e.data.id); };
    worker.onerror = () => { broken = true; worker?.terminate(); worker = null; for (const f of waiting.values()) f(null); waiting.clear(); };
  } catch { broken = true; worker = null; }
  return worker;
}

export async function thinkMove(game: string, view: string, seat: 0 | 1): Promise<unknown> {
  const w = start();
  const move = w ? await new Promise<unknown>(done => { const id = nextId++; waiting.set(id, done); w.postMessage({ id, game, view, seat }); }) : null;
  return move ?? tableGame(game)!.botMove(view, seat);
}

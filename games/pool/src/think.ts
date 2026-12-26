// Ask the other player for their shot. If this browser has no workers, or one fails, the page works it out itself, so a match can always go on.
import { planPool, poolMove, poolPlayer, type PoolPlan } from '../../../services/gamerNet/games/poolBot';
import type { PoolState } from '../../../services/gamerNet/games/pool';
let worker: Worker | null = null, broken = false, next = 1; const waiting = new Map<number, (p: PoolPlan | null) => void>();
function start(): Worker | null {
  if (worker || broken || typeof Worker === 'undefined') return worker;
  try { worker = new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' }); worker.onmessage = (e: MessageEvent<{ id: number; plan: PoolPlan | null }>) => { waiting.get(e.data.id)?.(e.data.plan); waiting.delete(e.data.id); }; worker.onerror = () => { broken = true; worker?.terminate(); worker = null; for (const f of waiting.values()) f(null); waiting.clear(); }; } catch { broken = true; worker = null; }
  return worker;
}
export async function think(state: PoolState, who: string): Promise<PoolPlan> { const w = start(), p = w ? await new Promise<PoolPlan | null>((done) => { const id = next++; waiting.set(id, done); w.postMessage({ id, state, who }); }) : null; return p ?? (who === 'coach' ? planPool(state, poolPlayer('deacon')) : poolMove(state, poolPlayer(who))); } // the coach says what the house pro would play, without the slip of the hand

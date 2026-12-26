// The other player thinks here, off the page, so the table never stutters while they do.
import { poolMove, poolPlayer } from '../../../services/gamerNet/games/poolBot';
import type { PoolState } from '../../../services/gamerNet/games/pool';
self.onmessage = (e: MessageEvent<{ id: number; state: PoolState; who: string }>) => { let plan = null; try { plan = poolMove(e.data.state, poolPlayer(e.data.who)); } catch (x) { console.warn('[pool] thinking failed', x); } (self as unknown as Worker).postMessage({ id: e.data.id, plan }); };

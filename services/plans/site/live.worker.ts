import { Live, sceneOf } from './live';
let live: Live | null = null; const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
self.onmessage = (e: MessageEvent) => {
  const d = e.data;
  try {
    if (d.make) { live = new Live(d.make); post({ scene: sceneOf(live.s) }); }
    else if (d.restart) live?.restart();
    else if (live) { const t = live.step(d.dt, d.turn), w = t.water; post({ tick: t, mode: d.turn.mode }, w ? [w.h.buffer, w.vx.buffer, w.vy.buffer] as Transferable[] : []); }
  } catch (err) { post({ error: (err as Error).message }); }
};

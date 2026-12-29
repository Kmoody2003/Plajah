import { makeLive, type Live } from './live';
let live: Live | null = null; const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
self.onmessage = (e: MessageEvent) => {
  const d = e.data;
  try {
    if (d.make) { live = makeLive(d.make, d.settings); post({ shape: live.shape, n: d.n }); }
    else if (d.act) live?.act?.();
    else if (live) { const t = live.step(d.dt, d.settings); post({ tick: t, n: d.n }, [t.move, t.use, t.nets, t.amps].filter(Boolean).map(a => (a as Float32Array).buffer)); }
  } catch (err) { post({ error: (err as Error).message, n: d.n }); }
};

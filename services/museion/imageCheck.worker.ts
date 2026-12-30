import { findRepeats, type Pic } from './imageCheck';
self.onmessage = (e: MessageEvent<Pic[]>) => { let last = 0; const r = findRepeats(e.data, (n, of) => { const t = Date.now(); if (t - last > 150) { last = t; self.postMessage({ n, of }); } }); self.postMessage({ done: r }); };

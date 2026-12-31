// Runs whole Compute blocks off the page, top to bottom, reporting each cell as it finishes. It stays ready for the next run.
import { NEEDS_CURVES } from './dating';
// The curve files at intcal.org carry no licence of their own, so nothing here imports ./curves and the build leaves them out.
// Once the terms are confirmed (docs/COMPUTE.md): import loadCurves too, and in place of the message below, await loadCurves(() => import('./curves')).
import { Session, type Around } from './run';
let s = new Session();
self.onmessage = async (e: MessageEvent<{ cells: { id: string; text: string }[]; around: Around; /** carry on after cells in another language, keeping every name */ more?: boolean }>) => {
  const say = (m: unknown) => (self as unknown as Worker).postMessage(m); if (!e.data.more) s = new Session(e.data.around); else s.around.shared = e.data.around.shared;
  if (e.data.cells.some(c => NEEDS_CURVES.test(c.text))) return say({ done: true, why: 'Coming soon: radiocarbon calibration opens once the terms for the published curves are confirmed. Everything else on this page works; take the calibration cells out to run it.' });
  for (const c of e.data.cells) { const t = performance.now(), out = s.run(c.text); say({ id: c.id, out, ms: Math.round(performance.now() - t) }); if (out.some(o => o.kind === 'error')) break; }
  say({ done: true, shared: s.around.shared });
};

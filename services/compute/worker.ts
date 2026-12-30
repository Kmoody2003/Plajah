// Runs whole Compute blocks off the page, top to bottom, reporting each cell as it finishes. It stays ready for the next run.
import { NEEDS_CURVES, loadCurves } from './dating';
import { Session, type Around } from './run';
let s = new Session();
self.onmessage = async (e: MessageEvent<{ cells: { id: string; text: string }[]; around: Around; /** carry on after cells in another language, keeping every name */ more?: boolean }>) => {
  const say = (m: unknown) => (self as unknown as Worker).postMessage(m); if (!e.data.more) s = new Session(e.data.around); else s.around.shared = e.data.around.shared;
  try { if (e.data.cells.some(c => NEEDS_CURVES.test(c.text))) await loadCurves(); } catch { say({ done: true, why: 'The calibration curves could not be loaded. Check your connection and run it again.' }); return; }
  for (const c of e.data.cells) { const t = performance.now(), out = s.run(c.text); say({ id: c.id, out, ms: Math.round(performance.now() - t) }); if (out.some(o => o.kind === 'error')) break; }
  say({ done: true, shared: s.around.shared });
};

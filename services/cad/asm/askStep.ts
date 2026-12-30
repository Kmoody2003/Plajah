// Asks the worker for a STEP file, or makes it here where there are no workers.
import type { StepReport } from '../stepOut';
import type { Assembly } from './types';
export function askStep(asm: Assembly, tell?: (share: number) => void): Promise<StepReport> {
  return new Promise((done, fail) => {
    let w: Worker; const here = () => void import('./toStep').then(m => done(m.assemblyStep(asm))).catch(fail);
    try { w = new Worker(new URL('./step.worker.ts', import.meta.url), { type: 'module' }); } catch { here(); return; }
    w.onmessage = e => { if (e.data.progress !== undefined) { tell?.(e.data.progress); return; } w.terminate(); if (e.data.done) done(e.data.done as StepReport); else fail(new Error(e.data.failed)); }; w.onerror = () => { w.terminate(); here(); }; w.postMessage({ asm });
  });
}
/** What to say once it is made, if there is anything to say. */
export function stepSays(r: Pick<StepReport, 'flat' | 'open'>): string {
  const names = (l: string[]) => (l.length > 3 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', '));
  return [r.flat.length ? `Some curved sides are made of small flat faces: ${names(r.flat)}.` : '', r.open.length ? `Not closed, so written as surfaces: ${names(r.open)}.` : ''].filter(Boolean).join(' ');
}

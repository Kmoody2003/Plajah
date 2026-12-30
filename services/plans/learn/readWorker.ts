// Reads a sheet away from the page, so a drawing with many thousands of lines never holds up the screen.
import type { PlanSheet } from '../types';
import { find } from './find';
import { reasons, tour } from './explain';
import { lessonsFor } from './practice';
export const readSheet = (sheet: PlanSheet) => { const items = find(sheet); return { items, steps: tour(sheet, items), reasons: reasons(sheet, items), lessons: lessonsFor(sheet, items) }; };
export type Reading = ReturnType<typeof readSheet>;
if (typeof document === 'undefined' && typeof self !== 'undefined' && 'postMessage' in self) self.onmessage = (e: MessageEvent<{ n: number; sheet: PlanSheet }>) => { const post = (m: unknown) => (self as unknown as Worker).postMessage(m); try { post({ n: e.data.n, reading: readSheet(e.data.sheet) }); } catch (err) { post({ n: e.data.n, failed: err instanceof Error ? err.message : 'This sheet could not be read.' }); } };

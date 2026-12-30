// Remembers which practice questions a person has got right, on this device only.
export const PROGRESS_KEY = 'plajah.plans.reading.v1';
export interface Progress { /** question ids by sheet, with when it was first got right */ done: Record<string, Record<string, number>>; /** simple or pro wording */ words?: 'simple' | 'pro' }
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const store = (): Store | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };
export function readProgress(from = store()): Progress { try { const p = JSON.parse(from?.getItem(PROGRESS_KEY) ?? ''); if (p && typeof p.done === 'object' && p.done) return p; } catch { /* nothing saved yet */ } return { done: {} }; }
const save = (p: Progress, to = store()) => { try { to?.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* full or private: practice still works */ } return p; };
/** Keeps the newest 60 sheets, so the store stays small. */
export function markDone(sheet: string, question: string, at = Date.now(), s = store()): Progress { const p = readProgress(s), was = p.done[sheet] ?? {}; const done = { ...p.done }; delete done[sheet]; done[sheet] = { ...was, [question]: was[question] ?? at }; for (const k of Object.keys(done).slice(0, -60)) delete done[k]; return save({ ...p, done }, s); }
export const saveWords = (words: 'simple' | 'pro', s = store()) => save({ ...readProgress(s), words }, s);
export const clearProgress = (s = store()) => { try { s?.removeItem(PROGRESS_KEY); } catch { /* nothing to clear */ } };

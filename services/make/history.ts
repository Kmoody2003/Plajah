// services/make/history.ts — the runs behind the Photos gallery and "Recent makes".
// Lab and offline: localStorage. Production: Firestore makeRuns/{uid}/runs/{id} (docs/plajah-make.md §6).
import type { MakeRun } from './types';

export interface MakeHistory {
  list(): Promise<MakeRun[]>;
  put(run: MakeRun): Promise<void>;
  subscribe(fn: (runs: MakeRun[]) => void): () => void;
}

export function memoryHistory(seed: MakeRun[] = []): MakeHistory {
  let runs = [...seed];
  const subs = new Set<(r: MakeRun[]) => void>();
  const sorted = () => [...runs].sort((a, b) => b.createdAt - a.createdAt);
  return {
    async list() { return sorted(); },
    async put(run) { runs = [run, ...runs.filter(r => r.id !== run.id)]; subs.forEach(f => f(sorted())); },
    subscribe(fn) { subs.add(fn); fn(sorted()); return () => { subs.delete(fn); }; },
  };
}

export function localHistory(key = 'plajah.make.runs', max = 200): MakeHistory {
  let seed: MakeRun[] = [];
  try { const v = JSON.parse(localStorage.getItem(key) || '[]'); if (Array.isArray(v)) seed = v; } catch { /* storage blocked */ }
  const mem = memoryHistory(seed);
  return {
    ...mem,
    async put(run) {
      await mem.put(run);
      try { localStorage.setItem(key, JSON.stringify((await mem.list()).slice(0, max))); } catch { /* quota */ }
    },
  };
}

/** Group label for the gallery: "From Fabula" when made in another room. */
export const fromLabel = (r: MakeRun) => r.source === 'photos' || r.source === 'app' ? '' : `From ${r.source[0].toUpperCase()}${r.source.slice(1)}`;

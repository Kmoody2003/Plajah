// services/heldFilmGate.ts — may the person using the app see the held films (data/heldFilms.ts)?
// Shut until the sign-in is known, so nothing shows by accident. Scripts and the server see the full catalog.
// App.tsx keeps it up to date; the catalog (services/archiveContentService.ts) and the film pages follow it.
import { useSyncExternalStore } from 'react';

let open = typeof window === 'undefined';
let known = open;
let tell: () => void = () => {};
const settled = new Promise<void>(r => { tell = r; });
const listeners = new Set<() => void>();

export const heldFilmsOpen = (): boolean => open;

export function setHeldFilmsOpen(next: boolean): void {
  const changed = next !== open;
  open = next;
  if (!known) { known = true; tell(); }
  if (changed) listeners.forEach(l => l());
}

export function onHeldFilmsChange(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** The answer once the sign-in is known. A link opened at start-up waits for it, but never for long. */
export async function heldFilmsOpenWhenKnown(): Promise<boolean> {
  if (!known) await Promise.race([settled, new Promise(r => setTimeout(r, 8000))]);
  return open;
}

export const useHeldFilmsOpen = (): boolean => useSyncExternalStore(onHeldFilmsChange, heldFilmsOpen, heldFilmsOpen);

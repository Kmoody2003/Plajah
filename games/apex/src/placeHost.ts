/** A place opened from one of the Parlor's own games (components/games/table/PlaySpots.tsx, ?place=train|club&game=chess): straight to the table, and back to that page on leaving. */
const q = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
export const PLACE = q.get('place') as 'train' | 'club' | null;
export const PLACE_GAME = q.get('game') ?? '';
/** the Parlor holds a cover over the train until it is worth looking at: until then loading may take all the time it wants (`woods`: when the trees stood) */
export const placeCover = { up: PLACE === 'train', woods: 0 };
export function tellPlace(at: 'hello' | 'progress' | 'ready' | 'leave' | 'failed', pct?: number): void {
  if (!PLACE) return;
  if (window.parent !== window) window.parent.postMessage({ type: 'plajah-place', at, pct }, '*'); else if (at === 'leave') location.href = '/?view=games';
}
tellPlace('hello');   // the first thing the place says: whoever opened it knows it is there

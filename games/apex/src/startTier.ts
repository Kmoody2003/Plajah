// The quality level the game settled on once it knew the graphics card, for things that are built once and stay.
// window.perfTier is the live level: the frame governor lowers it when loading makes frames slow, so whatever read it as its files arrived
// came out differently from one load to the next (4 or 10 kinds of parked car, with or without shadows).
let answer: (full: boolean) => void;
let settled = false;
const promise = new Promise<boolean>((r) => { answer = r; });

/** called once by region.ts: true = the full high tier, false = a lean one. Later calls change nothing. */
export function settleStartTier(full: boolean): void { if (!settled) { settled = true; answer(full); } }
/** resolves to true on the full high tier */
export const startsOnFullTier = (): Promise<boolean> => promise;

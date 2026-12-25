// Turns "the table was like this, now it is like that" into the frames a player should see. The referee resolves
// several seats at once; people want to see each card land, the full trick, and who took it.
/** A card and the seat that played it. */
export interface Play { p: number; c: string }

export interface TrickFrame { cards: Play[]; /** Seat that took the trick on show. */ winner: number | null; /** Cards are sliding to the winner. */ sweep: boolean }
export interface TrickStep { /** ms after the previous step. */ wait: number; frame: TrickFrame }

export const PLAY_MS = 300, HOLD_MS = 900, SWEEP_MS = 340;

/** `finished` is the trick completed since the previous state (null if none). */
export function trickSteps(was: Play[], now: Play[], finished: Play[] | null, winner: number): TrickStep[] {
  const steps: TrickStep[] = [];
  const starts = (a: Play[], b: Play[]) => a.every((x, i) => b[i]?.c === x.c);
  const deal = (from: Play[], to: Play[], first: number) => {
    for (let n = from.length + 1; n <= to.length; n++) steps.push({ wait: n === from.length + 1 ? first : PLAY_MS, frame: { cards: to.slice(0, n), winner: null, sweep: false } });
  };
  if (finished) {
    deal(starts(was, finished) ? was : [], finished, 0);
    steps.push({ wait: PLAY_MS, frame: { cards: finished, winner, sweep: false } });
    steps.push({ wait: HOLD_MS, frame: { cards: finished, winner, sweep: true } });
    steps.push({ wait: SWEEP_MS, frame: { cards: [], winner: null, sweep: false } });
    deal([], now, 120);
    return steps;
  }
  if (!starts(was, now)) return [];
  deal(was, now, 0);
  return steps;
}

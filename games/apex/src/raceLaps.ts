// How many laps a circuit race runs. Long courses default to 2 laps (a 10 km lap is already a long race), short street
// circuits to 3, point-to-point stages and courses billed as "one lap" to 1. The player's own pick, per circuit, wins.

export const LONG_COURSE_M = 8000;
export const MAX_LAPS = 10;

export interface LapInfo { lengthM: number; closed: boolean; oneLap: boolean }

/** the default before the player chooses */
export function defaultLaps(i: LapInfo): number {
  if (!i.closed || i.oneLap) return 1;
  return i.lengthM >= LONG_COURSE_M ? 2 : 3;
}

/** course facts from a briefing's first line, e.g. "10.4 km  ·  one lap" */
export function lapInfoFromBrief(line: string, closed: boolean): LapInfo {
  const m = /([\d.]+)\s*km/i.exec(line);
  return { lengthM: m ? parseFloat(m[1]) * 1000 : 0, closed, oneLap: /\bone lap\b/i.test(line) };
}

const KEY = (circuitId: string): string => `apex.laps.${circuitId}`;

/** the player's saved choice, or null */
export function savedLaps(circuitId: string, store: Pick<Storage, 'getItem'> | null = safeStore()): number | null {
  try {
    const v = store?.getItem(KEY(circuitId));
    const n = v == null ? NaN : parseInt(v, 10);
    return Number.isFinite(n) && n >= 1 && n <= MAX_LAPS ? n : null;
  } catch { return null; }
}

export function saveLaps(circuitId: string, n: number, store: Pick<Storage, 'setItem' | 'removeItem'> | null = safeStore()): void {
  try {
    if (n >= 1 && n <= MAX_LAPS) store?.setItem(KEY(circuitId), String(Math.round(n)));
    else store?.removeItem(KEY(circuitId));
  } catch { /* storage blocked */ }
}

export function lapsFor(circuitId: string, i: LapInfo, store: Pick<Storage, 'getItem'> | null = safeStore()): number {
  if (!i.closed) return 1;
  return savedLaps(circuitId, store) ?? defaultLaps(i);
}

function safeStore(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

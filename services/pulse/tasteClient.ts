// Pulse 8.3 — the player's copy of the day's taste snapshot (services/pulse/taste.ts).
//
// Every screen must compose a song with the same snapshot, so the player fetches the snapshot for
// the day a song starts on before composing it, and keeps today's and tomorrow's in memory. If it
// can't be fetched in time the song composes without taste (it is then a little different from other
// screens' copy, never broken), and the song says so (track.tasteDay = null), so votes and remixes
// rebuild it the same way.

import { makeTaste, parseTasteSnapshot, shiftDay, tasteDayOf, type PulseTaste } from './taste';

const cache = new Map<string, PulseTaste>();
const inflight = new Map<string, Promise<PulseTaste | null>>();
const LS_PREFIX = 'plajah:pulseTaste:';

function fromStorage(day: string): PulseTaste | null {
  try {
    const raw = localStorage.getItem(LS_PREFIX + day);
    const snap = raw ? parseTasteSnapshot(JSON.parse(raw)) : null;
    return snap && snap.day === day ? makeTaste(snap) : null;
  } catch { return null; }
}

/** Fetch one day's snapshot (once), within `timeoutMs`. */
export function loadPulseTaste(day: string, timeoutMs = 2500): Promise<PulseTaste | null> {
  const have = cache.get(day) ?? fromStorage(day);
  if (have) { cache.set(day, have); return Promise.resolve(have); }
  const running = inflight.get(day);
  if (running) return running;
  const p = (async () => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(`/api/pulse/taste/${day}`, { signal: ctl.signal });
      if (!res.ok) return null;
      const snap = parseTasteSnapshot(await res.json());
      if (!snap || snap.day !== day) return null;
      const taste = makeTaste(snap);
      cache.set(day, taste);
      try {
        localStorage.setItem(LS_PREFIX + day, JSON.stringify(snap));
        localStorage.removeItem(LS_PREFIX + shiftDay(day, -3));
      } catch { /* private mode */ }
      return taste;
    } catch {
      return null;
    } finally {
      clearTimeout(t);
      inflight.delete(day);
    }
  })();
  inflight.set(day, p);
  return p;
}

/** Today's and tomorrow's snapshots, so a set that rolls past midnight already has its taste. */
export async function primePulseTaste(nowMs = Date.now()): Promise<void> {
  const today = tasteDayOf(nowMs);
  await loadPulseTaste(today);
  void loadPulseTaste(shiftDay(today, 1), 8000);
}

/** The taste for a song starting in this hour, if the player has it. Synchronous on purpose: the
 *  broadcast composes inside its schedule loop. */
export function pulseTasteForHour(hourMs: number): PulseTaste | null {
  return cache.get(tasteDayOf(hourMs)) ?? null;
}

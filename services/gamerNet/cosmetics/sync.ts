// Parlor style sync rules, shared by the browser store and the /api/gamer/parlor route. Progress only grows
// (XP, per-deck wins and best Rhythm Checkers scores take the larger value from each device), and the equipped deck
// and table follow whichever device chose last. Anything unknown or out of range is dropped, so a bad client can't write junk to a profile.
import { DECK_SKINS, VENUES } from './catalog';
import { GROOVE_TEMPOS } from '../rhythm/checkersGroove';
import { cleanPool, mergePool, type PoolProgress } from './pool';

export interface SyncedStyle {
  skin: string;
  venue: string;
  xp: number;
  skinWins: Record<string, number>;
  /** When the deck or table was last chosen (ms). Newer choice wins on merge. */
  chosenAt: number;
  /** Best Rhythm Checkers score per tempo (chill / groove / hype). */
  groove: Record<string, number>;
  /** Pool lessons, stars, wins and looks (./pool.ts). Missing until pool has been played. */
  pool?: PoolProgress;
}

/** Sanity ceilings: far beyond real play, low enough that a tampered client can't write absurd numbers. */
export const MAX_XP = 5_000_000;
export const MAX_SKIN_WINS = 100_000;
/** A long, flawless game at ×4 scores in the tens of thousands; this ceiling only stops absurd values. */
export const MAX_GROOVE = 2_000_000;

const SKIN_IDS = new Set(DECK_SKINS.map(s => s.id));
const VENUE_IDS = new Set(VENUES.map(v => v.id));
const TEMPO_IDS: string[] = GROOVE_TEMPOS.map(t => t.id);
const int = (v: unknown, max: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };

export function cleanStyle(raw: unknown): SyncedStyle {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const wins: Record<string, number> = {};
  const rw = o.skinWins && typeof o.skinWins === 'object' ? (o.skinWins as Record<string, unknown>) : {};
  for (const id of SKIN_IDS) { const n = int(rw[id], MAX_SKIN_WINS); if (n) wins[id] = n; }
  const groove: Record<string, number> = {};
  const rg = o.groove && typeof o.groove === 'object' ? (o.groove as Record<string, unknown>) : {};
  for (const id of TEMPO_IDS) { const n = int(rg[id], MAX_GROOVE); if (n) groove[id] = n; }
  return {
    skin: typeof o.skin === 'string' && SKIN_IDS.has(o.skin) ? o.skin : 'parlor',
    venue: typeof o.venue === 'string' && VENUE_IDS.has(o.venue) ? o.venue : 'grand-parlor',
    xp: int(o.xp, MAX_XP),
    skinWins: wins,
    chosenAt: int(o.chosenAt, Number.MAX_SAFE_INTEGER),
    groove,
    ...(o.pool ? { pool: cleanPool(o.pool) } : {}),
  };
}

export function mergeStyle(a: unknown, b: unknown): SyncedStyle {
  const x = cleanStyle(a), y = cleanStyle(b);
  const skinWins: Record<string, number> = { ...x.skinWins };
  for (const [id, n] of Object.entries(y.skinWins)) skinWins[id] = Math.max(skinWins[id] ?? 0, n);
  const groove: Record<string, number> = { ...x.groove };
  for (const [id, n] of Object.entries(y.groove)) groove[id] = Math.max(groove[id] ?? 0, n);
  const pick = y.chosenAt > x.chosenAt ? y : x;
  return { skin: pick.skin, venue: pick.venue, chosenAt: pick.chosenAt, xp: Math.max(x.xp, y.xp), skinWins, groove, ...(x.pool || y.pool ? { pool: mergePool(x.pool, y.pool) } : {}) };
}

export const sameStyle = (a: SyncedStyle, b: SyncedStyle) => JSON.stringify(cleanStyle(a)) === JSON.stringify(cleanStyle(b));

/** What a device keeps: the synced fields plus device-only ones (ledger floor, owner). */
export interface DeviceStyle extends SyncedStyle { owner: string }
export const toSynced = (s: SyncedStyle): SyncedStyle => ({ skin: s.skin, venue: s.venue, xp: s.xp, skinWins: s.skinWins, chosenAt: s.chosenAt, groove: s.groove ?? {}, ...(s.pool ? { pool: s.pool } : {}) });

/** Device state for this account: another account's progress is dropped, unclaimed (signed-out) progress is kept. */
export function localFor<T extends DeviceStyle>(uid: string, s: T, blank: T): T {
  return s.owner && s.owner !== uid ? { ...blank, owner: uid } : { ...s, owner: uid };
}

/** Fold the account's style into the device state, keeping the device-only fields. */
export function adoptAccount<T extends DeviceStyle>(local: T, account: unknown): T {
  return { ...local, ...mergeStyle(toSynced(local), account) };
}

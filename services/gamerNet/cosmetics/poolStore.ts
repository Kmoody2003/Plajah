// Pool's progress on this device, for the game page: no React, no Firebase. It lives inside the Parlor style record (./store.ts, same key), so the app's locker shows it and its account sync carries it.
import { XP } from './catalog';
import { blankPool, cleanPool, mergePool, poolNew, type PoolItem, type PoolProgress } from './pool';
import { adoptAccount, localFor, sameStyle, toSynced, type DeviceStyle, type SyncedStyle } from './sync';

const KEY = 'plajah.parlor.style.v1';
type Style = DeviceStyle & Record<string, unknown>;
const blank = (): Style => ({ skin: 'parlor', venue: 'grand-parlor', xp: 0, skinWins: {}, ledgerXp: 0, chosenAt: 0, owner: '', groove: {} });
let kept: Style | null = null; // a private window still plays, it just forgets
const read = (): Style => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return v && typeof v === 'object' ? { ...blank(), ...v } : kept ?? blank(); } catch { return kept ?? blank(); } };
const write = (s: Style): void => { kept = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window */ } for (const f of heard) f(); };
const heard = new Set<() => void>(); /** Told when progress or looks change, here or in another tab. */ export const onPool = (f: () => void): void => { heard.add(f); };
if (typeof window !== 'undefined') window.addEventListener('storage', (e: StorageEvent) => { if (e.key === KEY) for (const f of heard) f(); });

export const poolNow = (): PoolProgress => cleanPool(read().pool ?? blankPool());
/** Change something; returns what it unlocked. */
export function growPool(change: (p: PoolProgress) => void, xp: 'win' | 'play' | 'lesson' | null = null): PoolItem[] {
  const s = read(), before = cleanPool(s.pool ?? blankPool()), next = cleanPool(before); change(next); const pool = cleanPool(next);
  write({ ...s, pool, xp: s.xp + (xp === 'win' ? XP.play + XP.win : xp ? XP[xp] : 0) }); later(); return poolNew(before, pool);
}

// ── the account ──
export interface PoolCloud { uid(): Promise<string | null>; load(): Promise<SyncedStyle | null>; save(s: SyncedStyle): Promise<SyncedStyle | null> }
let cloud: PoolCloud | null = null, uid = '', timer: ReturnType<typeof setTimeout> | undefined;
/** Take in what the account has, and give it what this device has. */
export async function joinPool(c: PoolCloud, onlineWins: () => number = () => 0): Promise<void> {
  const who = await c.uid(); if (!who) return; const theirs = await c.load(); if (!theirs) return; cloud = c; uid = who; const s = adoptAccount(localFor(who, read(), blank()), theirs) as Style; const wins = onlineWins(); if (wins) s.pool = mergePool(s.pool, { wins: { online: wins } }); write(s); if (!sameStyle(toSynced(s), theirs)) later();
}
function later(): void { if (!cloud) return; clearTimeout(timer); timer = setTimeout(async () => { const s = read(); if (!cloud || s.owner !== uid) return; const back = await cloud.save(toSynced(s)); if (back) { const now = read(); if (now.owner === uid && !sameStyle(toSynced(now), back)) write(adoptAccount(now, back) as Style); } }, 1200); }

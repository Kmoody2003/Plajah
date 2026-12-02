// Which roster characters this player may wear. A character from another Plajah game unlocks once the player has
// played that game (Void Stalker: Vesselbound; Jack and Elise: Ravencrest; the Scribe: Lexicon; the kaiju: any Kith
// game). Platform admins have every character. Their own Plajah avatar is always theirs.
//
// The truth is the server: GET /api/gamer/unlocks → { admin, played } (routes/gamerNet.ts), from the gamer ledger that
// every catalog launch writes (logPlay → LOCAL_PLAY). Inside Plajah the game runs in IframeGameFrame, which hands it the
// player's ID token (resolveGamerToken). No token (a guest, or the page opened on its own): only the Plajah avatar.
// The dev server (localhost) unlocks everything unless ?unlocks= says otherwise: ?unlocks=none, ?unlocks=rift-realm,lexicon.

import { resolveGamerToken } from '../onlineMultiplayer';

export interface Unlocks { admin: boolean; played: ReadonlySet<string>; /** false until the server (or the dev rule) answered */ known: boolean }

let state: Unlocks = { admin: false, played: new Set(), known: false };
const listeners = new Set<(u: Unlocks) => void>();

export const unlocks = (): Unlocks => state;
export function onUnlocks(f: (u: Unlocks) => void): () => void { listeners.add(f); return () => listeners.delete(f); }
function set(next: Unlocks): void { state = next; for (const f of listeners) f(state); }

/** the player id inside a Firebase ID token (only to key this device's offline copy; the server checks the token) */
function uidOf(token: string): string {
  try { const p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return String(p.user_id || p.sub || 'me').replace(/[^\w-]/g, ''); }
  catch { return token.startsWith('tok-') ? token.slice(4) : 'me'; }
}

const LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
/** resolves once the unlocks are known (or the lookup gave up): load the first avatar after it, so nothing swaps in late */
export const unlocksReady: Promise<Unlocks> = (async () => {
  const q = new URLSearchParams(location.search).get('unlocks');
  if (LOCAL && !new URLSearchParams(location.search).get('as')) {
    if (q === null || q === 'all') { set({ admin: true, played: new Set(), known: true }); return state; }
    set({ admin: false, played: new Set(q === 'none' ? [] : q.split(',').map((s) => s.trim()).filter(Boolean)), known: true });
    return state;
  }
  let cacheKey = '';
  try {
    const token = await resolveGamerToken();
    if (!token) { set({ admin: false, played: new Set(), known: true }); return state; }
    cacheKey = `apex.unlocks.${uidOf(token)}`;
    const res = await fetch('/api/gamer/unlocks', { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`unlocks ${res.status}`);
    const j = (await res.json()) as { admin?: boolean; played?: string[] };
    const played = Array.isArray(j.played) ? j.played.filter((g) => typeof g === 'string') : [];
    set({ admin: j.admin === true, played: new Set(played), known: true });
    try { localStorage.setItem(cacheKey, JSON.stringify({ admin: j.admin === true, played })); } catch { /* storage blocked */ }
  } catch (e) {
    // offline (the desktop app plays without a connection): this player's last answer, else only the Plajah avatar
    let cached: { admin?: boolean; played?: string[] } | null = null;
    try { cached = cacheKey ? JSON.parse(localStorage.getItem(cacheKey) || 'null') : null; } catch { cached = null; }
    if (!cached) console.warn('[avatar] unlocks unavailable:', e);
    set({ admin: cached?.admin === true, played: new Set(Array.isArray(cached?.played) ? cached!.played : []), known: true });
  }
  return state;
})();

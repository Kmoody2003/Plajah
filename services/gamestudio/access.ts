// Who can open Plajah Game Studio. While it's readied the Studio is admin-only and everyone else sees
// "Coming soon" (memory game_studio_suite_direction). The server decides (GET /api/gamestudio/access uses
// the same verified-admin check as every admin route); the owner email answers instantly so the owner
// never sees a flash of "Coming soon" while that request is in flight.

import { useEffect, useState } from 'react';
import { OWNER_EMAILS } from '../roleLens';

export type StudioAccess = 'checking' | 'admin' | 'beta' | 'coming-soon';
export type StudioBetaMode = 'admin' | 'plus' | 'all';

/** Pure server policy: defaults strictly to 'admin' until GAMESTUDIO_BETA_MODE is set to 'plus' or 'all'. */
export function studioBetaModeFromEnv(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): StudioBetaMode {
  const raw = (env.GAMESTUDIO_BETA_MODE ?? '').trim().toLowerCase();
  if (raw === 'plus' || raw === 'all') return raw;
  return 'admin';
}

export function resolveStudioBetaAccess(opts: { isAdmin: boolean; isPaid: boolean; betaMode: StudioBetaMode }): { admin: boolean; beta: boolean; mode: StudioBetaMode } {
  if (opts.isAdmin) return { admin: true, beta: true, mode: opts.betaMode };
  const beta = opts.betaMode === 'all' || (opts.betaMode === 'plus' && opts.isPaid);
  return { admin: false, beta, mode: opts.betaMode };
}

interface AuthLike { currentUser: { email?: string | null; getIdToken(): Promise<string> } | null; onAuthStateChanged?(fn: (u: any) => void): () => void }

let cache: { uid: string; access: StudioAccess } | null = null;

/** Pure: the answer before the server replies. Exported for tests. */
export function quickAccess(email?: string | null): StudioAccess {
  return email && OWNER_EMAILS.includes(email) ? 'admin' : 'checking';
}

export async function fetchStudioAccess(getToken: () => Promise<string | null>, fetchImpl: typeof fetch = fetch): Promise<StudioAccess> {
  const token = await getToken().catch(() => null);
  if (!token) return 'coming-soon';
  try {
    const r = await fetchImpl('/api/gamestudio/access', { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return 'coming-soon';
    const j = await r.json();
    if (j?.admin === true) return 'admin';
    if (j?.beta === true) return 'beta';
    return 'coming-soon';
  } catch { return 'coming-soon'; }
}

/** React hook: 'admin' opens the Studio, 'coming-soon' shows the Coming soon card. */
export function useStudioAccess(auth: AuthLike): StudioAccess {
  const user = auth.currentUser as any;
  const uid: string = user?.uid ?? '';
  const [access, setAccess] = useState<StudioAccess>(() => (cache && cache.uid === uid ? cache.access : quickAccess(user?.email)));
  useEffect(() => {
    if (!user) { setAccess('coming-soon'); return; }
    if (cache && cache.uid === uid && cache.access !== 'checking') { setAccess(cache.access); return; }
    let live = true;
    fetchStudioAccess(() => user.getIdToken()).then(a => {
      // The owner stays admin even if the server is unreachable (local dev without the API).
      const final = a === 'coming-soon' && quickAccess(user.email) === 'admin' ? 'admin' : a;
      cache = { uid, access: final };
      if (live) setAccess(final);
    });
    return () => { live = false; };
  }, [uid]);
  return access;
}

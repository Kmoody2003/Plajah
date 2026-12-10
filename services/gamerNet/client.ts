// Plajah Gamer Network — browser client for /api/gamer (routes/gamerNet.ts). Non-throwing: every call
// resolves to { ok, ... } so a flaky connection shows a message instead of breaking the board.

import { auth } from '../firebase';
import type { MatchDoc } from './match';
import type { GamerEntry } from './ledger';
import type { ScoreCard, GameStats } from './score';
import type { SyncedStyle } from './cosmetics/sync';

const base = () => `${(import.meta as any).env?.VITE_APP_URL ?? window.location.origin}/api/gamer`;

export interface GamerProfile {
  uid: string; name: string; photo: string; score: number; scoreCard: ScoreCard;
  games: Record<string, GameStats>; achievements: string[]; platforms: string[]; externalHours: number; localPlays: number;
  ledger: { length: number; head: string }; since?: number;
}
export interface TourneyRow { id: string; name: string; format: 'swiss' | 'elim'; status: string; startsAt: number; players: number; maxPlayers: number; round: number; rounds: number; gate: { minTier: string; minDedication: number }; reward: { title: string } }
export interface MatchView { match: MatchDoc; you: number; serverNow: number }
export interface LeaderRow { rank: number; uid: string; name: string; photo: string; score: number; rating?: number; wins?: number; losses?: number; draws?: number }

export interface LinkView {
  platform: string; accountId: string; name: string; avatar: string; profileUrl: string;
  linkedAt: number; lastSyncAt: number; pending: boolean; error: string; games: number; hours: number; achievements: number;
}
export interface PlatformInfo { id: string; name: string; state: 'live' | 'planned' | 'partner-only'; proof: string; imports: string; available: boolean }
export interface SyncResult { imported: number; checked: number; hours: number; achievements: number; more: boolean; link: LinkView }

export interface Fail { ok: false; error: string; httpStatus: number }
export type Res<T> = ({ ok: true } & T) | Fail;
/** Type guard (the app compiles without strictNullChecks, where `!r.ok` does not narrow the union). */
export const failed = <T,>(r: Res<T>): r is Fail => r.ok === false;

export const isSignedIn = () => !!auth.currentUser;

async function call<T>(method: string, path: string, body?: object): Promise<Res<T>> {
  try {
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    const res = await fetch(`${base()}${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json?.error || `Request failed (${res.status})`, httpStatus: res.status };
    return { ok: true, ...(json as T) };
  } catch {
    return { ok: false, error: 'Connection lost — retrying', httpStatus: 0 };
  }
}

export const gamer = {
  me: () => call<{ profile: GamerProfile; public: boolean }>('GET', '/me'),
  parlor: () => call<{ style: SyncedStyle }>('GET', '/parlor'),
  saveParlor: (style: SyncedStyle) => call<{ style: SyncedStyle }>('PUT', '/parlor', { style }),
  tourneys: (game: string) => call<{ tourneys: TourneyRow[] }>('GET', `/tourney?game=${encodeURIComponent(game)}`),
  tourney: (id: string) => call<{ tourney: { standings: Array<{ uid: string; name: string; place: number; points?: number }> }; me: { registered: boolean; eligible: boolean; problem: string } | null }>('GET', `/tourney/${encodeURIComponent(id)}`),
  tourneyMe: (id: string) => call<{ status: string; round: number; rounds: number; registered: boolean; matchId: string; bye: boolean; result: string; place: number; opponent: { name: string } | null }>('GET', `/tourney/${encodeURIComponent(id)}/me`),
  tourneyAct: (id: string, act: 'register' | 'unregister' | 'start' | 'cancel') => call<{}>('POST', `/tourney/${encodeURIComponent(id)}/${act}`, {}),
  tourneyCreate: (input: object) => call<{}>('POST', '/tourney', input),
  ladder: (game: string) => call<{ players: Array<{ place: number; uid: string; name: string; tier: string; rating: number; wins: number; losses: number; dedication: number }> }>('GET', `/tourney/ladder?game=${encodeURIComponent(game)}`),
  ranks: (uid: string) => call<{ ranks: Array<{ game: string; status: string; tier: string | null; rating: number; placementLeft: number }>; dedication: { score: number; games30: number; days30: number; dayStreak: number }; titles: unknown[] }>('GET', `/tourney/ranks/${encodeURIComponent(uid)}`),
  /** admin + every game played: what play-gated content (Apex's characters) may unlock */
  unlocks: () => call<{ admin: boolean; played: string[] }>('GET', '/unlocks'),
  profile: (uid: string) => call<{ profile: GamerProfile }>('GET', `/profile/${encodeURIComponent(uid)}`),
  history: (uid: string, limit = 30) => call<{ entries: GamerEntry[] }>('GET', `/history/${encodeURIComponent(uid)}?limit=${limit}`),
  verify: (uid: string) => call<{ chain: { ok: boolean; length: number; problem?: string }; scoreMatches: boolean; recomputed: ScoreCard }>('GET', `/verify/${encodeURIComponent(uid)}`),
  leaderboard: (game: string = 'all', limit = 25) => call<{ players: LeaderRow[] }>('GET', `/leaderboard?game=${encodeURIComponent(game)}&limit=${limit}`),
  local: (game: string, result: 'win' | 'loss' | 'draw' | undefined, vs: 'cpu' | 'local', level?: string) => call<{}>('POST', '/local', { game, result, vs, level }),
  queue: (game: string) => call<{ status: 'waiting' | 'matched'; matchId?: string }>('POST', '/queue', { game }),
  pollQueue: (game: string) => call<{ status: 'idle' | 'waiting' | 'matched'; matchId?: string; waitedMs?: number }>('GET', `/queue?game=${encodeURIComponent(game)}`),
  leaveQueue: (game: string) => call<{ status: string; matchId?: string }>('DELETE', `/queue?game=${encodeURIComponent(game)}`),
  invite: (game: string) => call<{ matchId: string; code: string }>('POST', '/private', { game }),
  join: (code: string, opts?: { auto?: boolean; game?: string }) => call<{ matchId: string; game?: string; code?: string; fresh?: boolean; host?: boolean; hostName?: string }>('POST', '/join', { code, ...opts }),
  /** Public invite preview: who is hosting which game, and whether the seat is still open. */
  invitePeek: (code: string) => call<{ code: string; game: string; host: string; hostPhoto: string; open: boolean; status: string }>('GET', `/invite/${encodeURIComponent(code)}`),
  match: (id: string) => call<MatchView>('GET', `/match/${encodeURIComponent(id)}`),
  move: (id: string, move: unknown, v: number) => call<MatchView>('POST', `/match/${encodeURIComponent(id)}/move`, { move, v }),
  resign: (id: string) => call<MatchView>('POST', `/match/${encodeURIComponent(id)}/resign`),
  rematch: (id: string) => call<MatchView>('POST', `/match/${encodeURIComponent(id)}/rematch`),
  links: () => call<{ links: LinkView[]; platforms: PlatformInfo[] }>('GET', '/links'),
  /** Returns Steam's sign-in URL; the caller navigates there and Steam redirects back to returnPath. */
  startSteamLink: (returnPath: string) => call<{ url: string }>('POST', '/links/steam/start', { returnPath }),
  syncSteam: () => call<SyncResult>('POST', '/links/steam/sync'),
  unlinkSteam: () => call<{ ok: boolean }>('DELETE', '/links/steam'),
};

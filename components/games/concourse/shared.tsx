// Shared pieces for the Concourse games home + game pages.
import React, { useEffect } from 'react';
import type { PlajahGameEntry, PlajahGameCategory } from '../../../data/plajahGamesCatalog';
import { gamer, isSignedIn } from '../../../services/gamerNet/client';
import './concourse.css';

/** Display face for the games pages only (the app shell does not load Outfit). Added once, never removed. */
export function useConcourseFont() {
  useEffect(() => {
    const id = 'gcx-outfit-font';
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Outfit:wght@500;700;900&display=swap';
    document.head.appendChild(l);
  }, []);
}

export const SHELVES: { id: string; label: string; note: string; match: (g: PlajahGameEntry) => boolean }[] = [
  { id: 'flagship', label: 'Flagship worlds', note: 'Big 3D worlds', match: g => g.category === 'ADVENTURE_3D' || g.id === 'era-clash-3d' },
  { id: 'kith', label: 'Kith Party', note: 'Couch and phone party games with the Kith', match: g => g.category === 'KITH_PARTY' },
  { id: 'era', label: 'Era Clash', note: '2D fighter and 3D campaign', match: g => g.category === 'ERA_CLASH' },
  { id: 'parlor', label: 'Parlor, board & word', note: 'Host on stream, join from the feed', match: g => g.category === 'PARLOR_BOARD_WORD' },
];

export const CATEGORY_LABEL: Record<PlajahGameCategory, string> = {
  ERA_CLASH: 'Era Clash', ADVENTURE_3D: 'Flagship worlds', KITH_PARTY: 'Kith Party', PARLOR_BOARD_WORD: 'Parlor, board & word',
};

export const FLAGSHIP_IDS = ['ravencrest', 'era-clash-3d', 'era-clash-2d'] as const;

/** Shorter names for tight spots (hero picks, cards). */
export const shortTitle = (g: PlajahGameEntry) => g.title.replace(/^Era Clash: 2D Arcade Fighter$/, 'Era Clash').replace(/ \(3D\)$/, '');

export const inviteUrl = (g: PlajahGameEntry) => `${window.location.origin}/?view=games&game=${encodeURIComponent(g.id)}`;

export async function copyInvite(g: PlajahGameEntry): Promise<string> {
  const url = inviteUrl(g);
  try { await navigator.clipboard.writeText(url); return `Invite link copied for ${g.title}. Send it in any Plajah chat or DM.`; }
  catch { return `Share this link: ${url}`; }
}

const LOCAL_RECENT_KEY = 'plajah.games.recent.v1';
export const RECENT_PLAYS_EVENT = 'plajah:games-recent-updated';

const KNOWN_SAVE_KEYS: Record<string, string[]> = {
  'apex-elohim': ['apex.garage', 'apex.tod'],
  'ravencrest': ['ravencrest.save', 'ravencrest_save', 'ravencrest.progress'],
  'era-clash-3d': ['eraclash3d.save', 'era-clash-3d.save', 'ec3d.progress'],
  'era-clash-2d': ['eraclash.save', 'era-clash.save'],
  'rift-realm': ['riftrealm.save', 'vesselbound.save'],
};

/** Read per-game last-played timestamps stored locally on this device. */
export function getLocalRecentPlays(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_RECENT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

/** True if this browser already has local save data or recent launch history for a game. */
export function hasLocalSave(gameId: string): boolean {
  if (typeof window === 'undefined') return false;
  const recent = getLocalRecentPlays();
  if (recent[gameId]) return true;
  const keys = KNOWN_SAVE_KEYS[gameId];
  if (!keys) return false;
  try {
    return keys.some((k) => Boolean(window.localStorage.getItem(k)));
  } catch {
    return false;
  }
}

/** Most recent play timestamp from either local history or Gamer Network ledger. */
export function getLastPlayedAt(gameId: string, ledgerAt?: number | null): number | null {
  const local = getLocalRecentPlays()[gameId] ?? 0;
  const cloud = typeof ledgerAt === 'number' && Number.isFinite(ledgerAt) ? ledgerAt : 0;
  const best = Math.max(local, cloud);
  return best > 0 ? best : null;
}

export function formatPlayedAgo(t: number): string {
  const m = Math.max(1, Math.round((Date.now() - t) / 60000));
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
}

/** Record a launch locally and on the player's ledger (LOCAL_PLAY, never scored) so "Jump back in" / Resume works everywhere. */
export function logPlay(g: PlajahGameEntry) {
  if (typeof window !== 'undefined') {
    try {
      const next = getLocalRecentPlays();
      next[g.id] = Date.now();
      window.localStorage.setItem(LOCAL_RECENT_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(RECENT_PLAYS_EVENT));
    } catch { /* storage blocked */ }
  }
  if (!isSignedIn()) return;
  void gamer.local(g.id, undefined, 'local');
}

export function GameThumb({ game, shot = 0, alt }: { game: PlajahGameEntry; shot?: number; alt?: string }) {
  if (game.capturePending || !game.thumbnailUrl) {
    return <div className="gcx-cover" style={{ ['--gx-h' as any]: game.accentColor }} aria-hidden><span>{game.coverGlyph ?? '◆'}</span></div>;
  }
  const url = game.screenshots[shot]?.url ?? game.thumbnailUrl;
  return <img src={url} alt={alt ?? `${game.title} gameplay`} loading="lazy" />;
}

export function Avatar({ name, photo, size }: { name?: string; photo?: string; size?: number }) {
  const style = size ? { width: size, height: size } : undefined;
  return <span className="gcx-av" style={style}>{photo ? <img src={photo} alt="" /> : (name || '?').trim().charAt(0).toUpperCase()}</span>;
}

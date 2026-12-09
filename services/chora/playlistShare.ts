// Curated playlists: what can be shared, how a shared id opens again, and the hand-off that lets a
// "Listen together" tap on a card start the listening party once the playlist page is up.
// Pure (fetchers are passed in) so the share link and the party joiner resolve ids the same way.
import type { Album, Playlist } from '../../types';

/** A playlist doc shaped as the player's playlist-as-album, so it opens on its track list. */
export function playlistAsAlbum(pl: Playlist, id: string = pl.id): Album {
  return {
    id: pl.id || id,
    ownerId: pl.ownerId,
    title: pl.title,
    artist: pl.authorName || 'Curator',
    coverImage: pl.coverImage || pl.coverUrl || '',
    description: pl.description || '',
    tracks: pl.tracks || [],
    type: 'MUSIC',
    subType: 'PLAYLIST',
    createdAt: pl.timestamp,
    isPublic: true,
    themeColor: '#6B0099',
  } as Album;
}

/**
 * Can someone else open this playlist from its id? Journeys are built on the fly, the Daily Mix and
 * the Liked/Loved lists belong to one listener, and personal playlists are private: a link or a party
 * for any of those would open nothing for the other person.
 */
export function isShareablePlaylist(a: { id?: string; subType?: string; isPublic?: boolean; isPrivate?: boolean } | null | undefined): boolean {
  if (!a?.id || a.subType !== 'PLAYLIST') return false;
  if (a.isPublic === false || a.isPrivate) return false;
  return !/^(journey:|dailymix_|smart:)/.test(a.id);
}

export interface SharedMusicSources {
  fetchAlbum: (id: string) => Promise<any>;
  fetchPlaylist: (id: string) => Promise<Playlist | null | undefined>;
  resolveAudius: (id: string) => Promise<any>;
  /** Albums that ship with the app and have no database doc (the World Cup anthems). */
  builtIn?: (id: string) => Promise<Album | null>;
}

/**
 * Any Chora music id → the thing to open, or null. `preferPlaylist` for links that say
 * type=playlist; otherwise the album is tried first (old playlist links say type=album).
 */
export async function resolveSharedMusic(id: string, src: SharedMusicSources, preferPlaylist = false): Promise<any> {
  const builtIn = await src.builtIn?.(id).catch(() => null);
  if (builtIn) return builtIn;
  if (id.startsWith('audius:')) return (await src.resolveAudius(id).catch(() => null)) || null;
  const album = () => src.fetchAlbum(id).catch(() => null);
  const playlist = async () => {
    const pl = await src.fetchPlaylist(id).catch(() => null);
    return pl ? playlistAsAlbum(pl, id) : null;
  };
  const found = preferPlaylist ? (await playlist()) || (await album()) : (await album()) || (await playlist());
  return found ? { ...found, id: found.id || id } : null;
}

export const BUILT_IN_ANTHEMS_ID = 'wc2026-national-anthems';
/** Loaded only when its id is asked for: the anthem data (48 lyric sheets) stays out of the main bundle. */
export const loadBuiltInPlaylist = async (id: string): Promise<Album | null> =>
  id === BUILT_IN_ANTHEMS_ID ? (await import('../../data/wcAnthemAlbum')).WC_ANTHEM_ALBUM : null;

// ── "Listen together" from a card ────────────────────────────────────────────
const PENDING_MS = 30_000;
let pending: { id: string; at: number } | null = null;

export function requestListenTogether(albumId: string, now = Date.now()): void {
  pending = { id: albumId, at: now };
}

/** True once, for the playlist that was asked for, while the tap is still recent. */
export function takeListenTogether(albumId: string, now = Date.now()): boolean {
  if (!pending || pending.id !== albumId) return false;
  const fresh = now - pending.at < PENDING_MS;
  pending = null;
  return fresh;
}

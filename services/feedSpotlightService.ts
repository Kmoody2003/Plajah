/**
 * feedSpotlightService — loads the Plajah spotlight cards (services/feedSpotlightCore.ts) for Social.
 *
 *   const spotlight = useSpotlightCards({ enabled, viewerProfile });
 *
 * Runs for everyone, signed in or not. Each source is loaded lazily (dynamic import / one small query) and a
 * failure in one just leaves that card out. Results are cached for the session so switching For You ↔ Following
 * doesn't refetch.
 *
 *  card              source                                                       read cost
 *  GAME_SPOTLIGHT    data/plajahGamesCatalog (bundled)                            none
 *  CHORA_PLAYLIST    playlists orderBy timestamp desc limit 24; else the          1 query (same query fetchAllPublicPlaylists runs)
 *                    season's Chora moment (discoverCuration.seasonalMoment)
 *  REELLO_PICK       videos where isPrivate==false orderBy timestamp desc limit 12 index videos(isPrivate, timestamp desc)
 *  CINEMA_PICK       archiveContentService curated films (bundled)                none
 *  LOREA_READ        albums where isPrivate==false & type=='BOOK' limit 40         equality-only
 *  TEACH_INVITE / SNEAK_PEEK / CONSERVATORY_EAR / FACTOID   static                none
 *  MUSEUM_PIECE      services/museum searchMuseums(theme of the day, Art Institute of Chicago + Cleveland, educationSafe)
 */

import { useEffect, useMemo, useState } from 'react';
import { collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore';
import { db } from './firebase';
import { filterForViewer, isChildAccount } from './contentSafety';
import { filterReleased } from './releases/visibility';
import type { UserProfile } from '../types';
import type { FeedCardItem } from './feedCardsCore';
import {
  gameSpotlightCards, choraPlaylistCard, reelloPickCard, cinemaPickCard, loreaReadCard, teachInviteCard, sneakPeekCard,
  museumPieceCard, museumThemeFor, conservatoryEarCard, factoidCard,
} from './feedSpotlightCore';

async function safe<T>(label: string, p: Promise<T>, fallback: T): Promise<T> {
  try { return await p; } catch (e) { console.warn(`[spotlight] ${label} failed:`, (e as Error)?.message?.slice(0, 160)); return fallback; }
}
const rows = (snap: { docs: { id: string; data: () => any }[] }) => snap.docs.map(d => ({ id: d.id, ...d.data() }));

/** One fetch per day per session, shared by every mount. */
let cache: { day: number; key: string; at: number; cards: FeedCardItem[] } | null = null;
let inflight: Promise<FeedCardItem[]> | null = null;
const TTL_MS = 30 * 60_000;

export async function fetchSpotlightCards(viewerProfile: UserProfile | null | undefined, viewerId: string | undefined, now = Date.now()): Promise<FeedCardItem[]> {
  const [games, playlistCard, reello, cinema, lorea, museum, fact] = await Promise.all([
    safe('games', import('../data/plajahGamesCatalog').then(m => gameSpotlightCards(m.PLAJAH_GAMES_CATALOG as any, now, 2)), [] as FeedCardItem[]),
    safe('playlists', Promise.all([
      getDocs(query(collection(db, 'playlists'), orderBy('timestamp', 'desc'), limit(24))).then(rows).catch(() => []),
      import('./chora/discoverCuration').then(m => m.seasonalMoment(new Date(now))).catch(() => null),
    ]).then(([pls, moment]) => choraPlaylistCard(pls as any, moment, now)), null),
    safe('reello', getDocs(query(collection(db, 'videos'), where('isPrivate', '==', false), orderBy('timestamp', 'desc'), limit(12)))
      .then(s => reelloPickCard(filterReleased(filterForViewer(rows(s) as any[], viewerProfile), viewerId) as any, now)), null),
    safe('cinema', import('./archiveContentService').then(m => cinemaPickCard(m.CURATED_US_CLASSIC_FILMS.concat(m.CURATED_INTERNATIONAL_FILMS) as any, now)), null),
    safe('lorea', getDocs(query(collection(db, 'albums'), where('isPrivate', '==', false), where('type', '==', 'BOOK'), limit(40)))
      .then(s => loreaReadCard(filterForViewer(rows(s) as any[], viewerProfile) as any, now)), null),
    safe('museum', import('./museum').then(async m => {
      const theme = museumThemeFor(now);
      const objs = await m.searchMuseums(theme, { sources: ['artic', 'cleveland'], limit: 8, educationSafe: true });
      return museumPieceCard(objs, theme, s => (m.SOURCE_LABEL as Record<string, string>)[s] ?? s, now);
    }), null),
    safe('factoid', import('../data/eduFactoids').then(m => factoidCard(m.EDU_FACTOIDS, now)), null),
  ]);
  return [
    ...games, playlistCard, reello, cinema, lorea, museum, fact,
    teachInviteCard(now), sneakPeekCard(now), conservatoryEarCard(now),
  ].filter((c): c is FeedCardItem => !!c);
}

export function useSpotlightCards(o: { enabled: boolean; viewerProfile?: UserProfile | null; viewerId?: string; mutedKinds?: readonly string[] }): FeedCardItem[] {
  const { enabled, viewerProfile, viewerId, mutedKinds } = o;
  const day = Math.floor(Date.now() / 86_400_000);
  const key = `${viewerId ?? 'anon'}|${isChildAccount(viewerProfile) ? 'child' : ''}`;
  const [cards, setCards] = useState<FeedCardItem[]>(() => (cache && cache.day === day && cache.key === key ? cache.cards : []));

  useEffect(() => {
    if (!enabled) return;
    if (cache && cache.day === day && cache.key === key && Date.now() - cache.at < TTL_MS) { setCards(cache.cards); return; }
    let alive = true;
    const p = inflight ?? (inflight = fetchSpotlightCards(viewerProfile, viewerId).finally(() => { inflight = null; }));
    p.then(c => { cache = { day, key, at: Date.now(), cards: c }; if (alive) setCards(c); }).catch(() => {});
    return () => { alive = false; };
    // viewerProfile is read through `key`; a new object with the same identity bits must not refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, day, key]);

  return useMemo(() => (mutedKinds?.length ? cards.filter(c => !mutedKinds.includes(c.kind)) : cards), [cards, mutedKinds]);
}

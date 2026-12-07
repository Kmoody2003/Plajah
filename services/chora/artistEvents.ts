// artistEvents: an artist's upcoming shows. Events made on Plajah come first (the artist's own,
// plus any public Plajah event that names them); then concerts found elsewhere (Bandsintown /
// Ticketmaster, looked up server-side), so artists who are only in a listener's Music Locker
// (not on Plajah or Audius) still get their tour dates. The merge is pure and tested.

export type ShowSource = 'plajah' | 'bandsintown' | 'ticketmaster';

export interface ArtistShow {
  id: string;
  title: string;
  /** Start time, ms since epoch. */
  date: number;
  venue: string;
  city: string;
  country?: string;
  /** Outside ticket or info page (found concerts). */
  url?: string;
  source: ShowSource;
  /** Plajah event id: opens the in-app event page. */
  eventId?: string;
  coverImage?: string;
  status?: string;
}

const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const norm = (s?: string) => (s || '').trim().toLowerCase();

/**
 * Plajah events first (soonest first), then found concerts (soonest first). A found concert on the
 * same day in the same city as a Plajah event is the same show, so it is dropped. Past shows drop.
 */
export function mergeShows(plajah: ArtistShow[], found: ArtistShow[], now = Date.now()): ArtistShow[] {
  const upcoming = (s: ArtistShow) => Number.isFinite(s.date) && s.date >= now - 6 * 3600_000;
  const byDate = (a: ArtistShow, b: ArtistShow) => a.date - b.date;
  const mine = plajah.filter(upcoming).sort(byDate);
  const taken = new Set(mine.map(s => `${dayKey(s.date)}|${norm(s.city)}`));
  const seen = new Set<string>();
  const others: ArtistShow[] = [];
  for (const s of found.filter(upcoming).sort(byDate)) {
    const k = `${dayKey(s.date)}|${norm(s.city)}`;
    if (taken.has(k) || seen.has(k)) continue;
    seen.add(k);
    others.push(s);
  }
  return [...mine, ...others];
}

/** Searches on each site, for when no dates are listed (or to see more). */
export function concertSearchLinks(artist: string): Array<{ label: string; url: string }> {
  const q = encodeURIComponent(artist.trim());
  return [
    { label: 'Bandsintown', url: `https://www.bandsintown.com/search?search_term=${q}` },
    { label: 'Songkick', url: `https://www.songkick.com/search?query=${q}&type=artists` },
    { label: 'Ticketmaster', url: `https://www.ticketmaster.com/search?q=${q}` },
  ];
}

/** Public Plajah events by the artist (uid) and/or naming them (name). */
export async function fetchPlajahArtistShows(opts: { uid?: string; name?: string }): Promise<ArtistShow[]> {
  const p = new URLSearchParams();
  if (opts.uid) p.set('uid', opts.uid);
  if (opts.name) p.set('name', opts.name);
  if (![...p.keys()].length) return [];
  try {
    const res = await fetch(`/api/events/artist?${p.toString()}`);
    if (!res.ok) return [];
    const d = await res.json();
    return Array.isArray(d?.events) ? d.events.map((e: any): ArtistShow => ({
      id: `plajah:${e.id}`, eventId: e.id, title: e.title || 'Live', date: Number(e.startDate) || 0,
      venue: e.venueName || (e.type === 'VIRTUAL' ? 'Online' : 'Venue TBA'), city: e.city || '', country: e.country,
      coverImage: e.coverImage, status: e.status, source: 'plajah',
    })) : [];
  } catch { return []; }
}

/** Concerts found off-platform for an artist name. `reason: 'no-key'` when the server has no lookup key. */
export async function fetchFoundConcerts(name: string): Promise<{ shows: ArtistShow[]; reason?: string }> {
  if (!name.trim()) return { shows: [] };
  try {
    const res = await fetch(`/api/concerts/artist?name=${encodeURIComponent(name.trim())}`);
    if (!res.ok) return { shows: [], reason: 'unavailable' };
    const d = await res.json();
    const shows: ArtistShow[] = Array.isArray(d?.events) ? d.events.map((e: any, i: number): ArtistShow => ({
      id: `${e.source || 'found'}:${e.id || i}`, title: e.title || `${name} live`, date: Date.parse(e.date) || 0,
      venue: e.venue || 'Venue TBA', city: e.city || '', country: e.country, url: e.url,
      source: e.source === 'ticketmaster' ? 'ticketmaster' : 'bandsintown',
    })) : [];
    return { shows, reason: d?.reason };
  } catch { return { shows: [], reason: 'unavailable' }; }
}

// discoverCuration: Chora Discover's curations across BOTH libraries: moments (Workout, Romantic,
// Soulful…), the season's shelf, the "built for you" journey, seed journeys from the Radio dial,
// artist pairings and genre charts. Plajah artists are always in and lead; Audius brings depth.
// The ordering lives in journeyShape.ts (pure + tested); this file gathers the candidates.

import type { Album, Track } from '../../types';
import type { ArchiveTrack } from '../archiveContentService';
import { canAirTrack } from '../rights/trackClearance';
import {
  fetchAudiusChartsByGenre as audiusCharts, fetchAudiusTrending as audiusTrending,
  fetchAudiusUnderground as audiusUnderground, searchAudius as audiusSearch,
  archiveTrackToNativeTrack, audiusTrackToNativeAlbum, isAudiusOwner,
} from '../audiusService';
import {
  shapeJourney, plajahShareFor, estimateEnergy, genreEnergy,
  type JourneyCandidate, type JourneyShape,
} from './journeyShape';

// Audius is on by default. A signed-in listener who turned it off in Settings gets Plajah-only
// curations: every Audius fetch below goes through these guards and comes back empty.
let audiusAllowed = true;
export function setAudiusAllowed(on: boolean): void { audiusAllowed = on; }
export function isAudiusAllowed(): boolean { return audiusAllowed; }
const none = (): Promise<ArchiveTrack[]> => Promise.resolve([]);
const fetchAudiusChartsByGenre = (genre: string, limit?: number) => (audiusAllowed ? audiusCharts(genre, limit) : none());
const fetchAudiusTrending = (genre?: string, limit?: number) => (audiusAllowed ? audiusTrending(genre, limit) : none());
const fetchAudiusUnderground = (limit?: number) => (audiusAllowed ? audiusUnderground(limit) : none());
const searchAudius = (q: string, limit?: number) => (audiusAllowed ? audiusSearch(q, limit) : none());

export interface Moment {
  id: string;
  label: string;
  sub: string;
  /** Audius genres to pull trending from. */
  audiusGenres: string[];
  /** Audius search phrases that fit the moment. */
  queries: string[];
  /** Native genre words (substring match) that fit. */
  nativeGenres: string[];
  /** Energy window a song must sit in to fit. */
  energy: [number, number];
  shape: JourneyShape;
  /** Plajah brand tint for the tile (rgba), shown while the art loads. */
  tint: string;
  /** Square artwork in public/chora/moments, used on the tile and as the journey's cover. */
  art: string;
  /** CSS object-position that keeps the subject in the wide tile crop. */
  artFocus?: string;
  seasonal?: boolean;
}

/** Every moment, and every season, needs a file here: a new season means a new image (tests check it). */
const momentArt = (name: string) => `/chora/moments/${name}.webp`;

export const MOMENTS: Moment[] = [
  { id: 'workout', art: momentArt('workout'), artFocus: '50% 22%', label: 'Workout', sub: 'Builds to 150 BPM', audiusGenres: ['Electronic', 'Hip-Hop/Rap', 'House'], queries: ['workout', 'gym'], nativeGenres: ['hip', 'rap', 'electronic', 'trap', 'house', 'dance', 'rock'], energy: [0.6, 1], shape: 'build', tint: 'rgba(255,140,0,0.32)' },
  { id: 'romantic', art: momentArt('romantic'), artFocus: '50% 20%', label: 'Romantic', sub: 'Slow R&B and soul', audiusGenres: ['R&B/Soul'], queries: ['love', 'slow jam'], nativeGenres: ['r&b', 'soul', 'jazz', 'pop'], energy: [0, 0.5], shape: 'steady', tint: 'rgba(212,0,85,0.34)' },
  { id: 'soulful', art: momentArt('soulful'), artFocus: '50% 25%', label: 'Soulful', sub: 'Soul, gospel, neo-soul', audiusGenres: ['R&B/Soul', 'Jazz'], queries: ['gospel', 'neo soul'], nativeGenres: ['soul', 'gospel', 'r&b', 'funk', 'jazz'], energy: [0.2, 0.65], shape: 'steady', tint: 'rgba(107,0,153,0.42)' },
  { id: 'focus', art: momentArt('focus'), artFocus: '50% 62%', label: 'Focus', sub: 'Low vocals, steady', audiusGenres: ['Ambient', 'Classical', 'Electronic'], queries: ['lofi', 'study'], nativeGenres: ['ambient', 'classical', 'lo-fi', 'lofi', 'soundtrack', 'jazz'], energy: [0, 0.45], shape: 'steady', tint: 'rgba(0,218,243,0.26)' },
  { id: 'late-drive', art: momentArt('late-drive'), artFocus: '50% 45%', label: 'Late drive', sub: 'Night city', audiusGenres: ['Electronic', 'Hip-Hop/Rap', 'Alternative'], queries: ['night drive', 'synthwave'], nativeGenres: ['electronic', 'hip', 'rap', 'alternative', 'r&b'], energy: [0.35, 0.75], shape: 'steady', tint: 'rgba(208,188,255,0.26)' },
  { id: 'party', art: momentArt('party'), artFocus: '50% 35%', label: 'Party', sub: 'All hands up', audiusGenres: ['Hip-Hop/Rap', 'Pop', 'House', 'Latin'], queries: ['party', 'club'], nativeGenres: ['hip', 'rap', 'pop', 'dance', 'house', 'latin', 'afro'], energy: [0.65, 1], shape: 'surprise', tint: 'rgba(212,0,85,0.22)' },
];

/** The season's moment, by month. December leans holiday; February leans love songs. */
export function seasonalMoment(date = new Date()): Moment {
  const m = date.getMonth();
  const base = { audiusGenres: ['Pop', 'R&B/Soul'], nativeGenres: ['pop', 'r&b', 'soul'], energy: [0.2, 0.75] as [number, number], shape: 'steady' as JourneyShape, tint: 'rgba(255,140,0,0.2)', seasonal: true };
  if (m === 11) return { ...base, id: 'season', art: momentArt('winter-warmers'), artFocus: '50% 68%', label: 'Winter warmers', sub: 'Seasonal · December', queries: ['christmas', 'holiday', 'winter'] };
  if (m === 0) return { ...base, id: 'season', art: momentArt('fresh-start'), artFocus: '50% 48%', label: 'Fresh start', sub: 'Seasonal · January', queries: ['new year', 'motivation'], energy: [0.4, 0.85] };
  if (m === 1) return { ...base, id: 'season', art: momentArt('love-season'), artFocus: '50% 40%', label: 'Love season', sub: 'Seasonal · February', queries: ['love', 'valentine'], energy: [0, 0.55] };
  if (m <= 4) return { ...base, id: 'season', art: momentArt('spring-bloom'), artFocus: '50% 45%', label: 'Spring bloom', sub: 'Seasonal · Spring', queries: ['spring', 'sunshine'] };
  if (m <= 7) return { ...base, id: 'season', art: momentArt('summer-heat'), artFocus: '50% 62%', label: 'Summer heat', sub: 'Seasonal · Summer', queries: ['summer', 'beach'], audiusGenres: ['Pop', 'Latin', 'Hip-Hop/Rap'], energy: [0.5, 1] };
  if (m === 9) return { ...base, id: 'season', art: momentArt('spooky-season'), artFocus: '50% 52%', label: 'Spooky season', sub: 'Seasonal · October', queries: ['halloween', 'dark'] };
  return { ...base, id: 'season', art: momentArt('autumn-rain'), artFocus: '50% 30%', label: 'Autumn rain', sub: 'Seasonal · Fall', queries: ['autumn', 'rainy day'], energy: [0.1, 0.55] };
}

export function allMoments(date = new Date()): Moment[] {
  return [...MOMENTS, seasonalMoment(date)];
}

// ── Candidates ────────────────────────────────────────────────────────────────

/** Every airable native Plajah Chora song as a journey candidate. */
export function nativeCandidates(albums: Album[]): JourneyCandidate[] {
  const out: JourneyCandidate[] = [];
  for (const album of albums) {
    if (isAudiusOwner(album.ownerId)) continue;
    if (album.type && album.type !== 'MUSIC') continue;
    for (const t of album.tracks || []) {
      if (!t?.id || !t.url || !canAirTrack(t)) continue;
      const track: Track = { ...t, genre: t.genre || album.genre, albumCover: t.albumCover || album.coverImage, artist: t.artist || album.artist };
      out.push({ track, album, native: true, reason: 'Plajah Chora artist' });
    }
  }
  return out;
}

export function audiusCandidate(t: ArchiveTrack, reason = 'on Audius'): JourneyCandidate {
  const track = archiveTrackToNativeTrack(t);
  const mood = (t as any).mood as string | undefined;
  return { track, album: audiusTrackToNativeAlbum(t), native: false, reason, mood, energy: estimateEnergy(track, mood) };
}

const fits = (c: JourneyCandidate, m: Moment) => {
  const e = c.energy ?? estimateEnergy(c.track, c.mood);
  return e >= m.energy[0] - 0.05 && e <= m.energy[1] + 0.05;
};
const genreHit = (c: JourneyCandidate, words: string[]) => {
  const g = (c.track.genre || c.album.genre || '').toLowerCase();
  return !!g && words.some(w => g.includes(w));
};

async function audiusForMoment(m: Moment): Promise<JourneyCandidate[]> {
  const settled = await Promise.allSettled([
    ...m.audiusGenres.map(g => fetchAudiusChartsByGenre(g, 20)),
    ...m.queries.map(q => searchAudius(q, 20)),
  ]);
  const seen = new Set<string>();
  const out: JourneyCandidate[] = [];
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    for (const t of r.value) {
      if (!t?.id || !t.url || seen.has(t.id)) continue;
      if ((t.duration || 0) > 12 * 60) continue; // long DJ sets belong in Mixes, not a journey
      seen.add(t.id);
      out.push(audiusCandidate(t, `${m.label} on Audius`));
    }
  }
  return out;
}

export interface Journey {
  id: string;
  title: string;
  eyebrow: string;
  blurb: string;
  shape: JourneyShape;
  items: JourneyCandidate[];
  nativeCount: number;
  audiusCount: number;
  minutes: number;
  /** Fixed artwork (moments); without it the cover comes from the songs. */
  art?: string;
}

function finish(id: string, title: string, eyebrow: string, blurb: string, shape: JourneyShape, items: JourneyCandidate[]): Journey {
  const nativeCount = items.filter(i => i.native).length;
  const secs = items.reduce((s, i) => s + (i.track.duration || 210), 0);
  return { id, title, eyebrow, blurb, shape, items, nativeCount, audiusCount: items.length - nativeCount, minutes: Math.round(secs / 60) };
}

/** A moment's journey from both libraries, Plajah artists in the strong slots. */
export async function buildMomentJourney(m: Moment, albums: Album[], opts: { length?: number; shape?: JourneyShape } = {}): Promise<Journey> {
  const natives = nativeCandidates(albums);
  const share = plajahShareFor(natives.length);
  const nativeFit = natives.filter(c => genreHit(c, m.nativeGenres) && fits(c, m));
  // Plajah is always in: fall back to any genre match, then to the closest energy, before giving up.
  const nativePool = nativeFit.length >= 3 ? nativeFit
    : [...nativeFit, ...natives.filter(c => !nativeFit.includes(c) && (genreHit(c, m.nativeGenres) || fits(c, m)))];
  const audius = (await audiusForMoment(m)).filter(c => fits(c, m));
  const shape = opts.shape ?? m.shape;
  const items = shapeJourney([...nativePool, ...audius], { shape, length: opts.length ?? 20, share, base: (m.energy[0] + m.energy[1]) / 2 });
  return { ...finish(`moment:${m.id}`, m.label, m.seasonal ? 'This season' : 'Moment', m.sub, shape, items), art: m.art };
}

/** Time-of-day framing for the hero journey. */
export function heroFrame(date = new Date()): { eyebrow: string; title: string; shape: JourneyShape; blurb: string; genres: string[] } {
  const h = date.getHours();
  const day = date.toLocaleDateString('en-US', { weekday: 'long' });
  if (h < 11) return { eyebrow: `${day} morning · built for you`, title: 'Easy Rise', shape: 'build', blurb: 'Starts soft and climbs into the day.', genres: ['R&B/Soul', 'Pop', 'Jazz'] };
  if (h < 17) return { eyebrow: `${day} afternoon · built for you`, title: 'Midday Lift', shape: 'steady', blurb: 'Even, upbeat, easy to work to.', genres: ['Pop', 'Hip-Hop/Rap', 'Electronic'] };
  if (h < 21) return { eyebrow: `${day} evening · built for you`, title: 'Golden Hour', shape: 'build', blurb: 'Warms up, peaks, then settles in.', genres: ['R&B/Soul', 'Hip-Hop/Rap', 'Pop'] };
  return { eyebrow: `${day} night · built for you`, title: 'Slow Burn Soul', shape: 'wind', blurb: 'Late and low, landing soft.', genres: ['R&B/Soul', 'Jazz', 'Electronic'] };
}

/** The hero: a time-of-day journey steered by the listener's taste genres when known. */
export async function buildHeroJourney(albums: Album[], tasteGenres: string[] = []): Promise<Journey> {
  const f = heroFrame();
  const natives = nativeCandidates(albums);
  const share = plajahShareFor(natives.length);
  const genres = Array.from(new Set([...tasteGenres.slice(0, 2), ...f.genres])).slice(0, 4);
  const settled = await Promise.allSettled([
    ...genres.map(g => fetchAudiusChartsByGenre(g, 15)),
    fetchAudiusUnderground(15),
  ]);
  const seen = new Set<string>();
  const audius: JourneyCandidate[] = [];
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    for (const t of r.value) {
      if (!t?.id || !t.url || seen.has(t.id) || (t.duration || 0) > 12 * 60) continue;
      seen.add(t.id);
      audius.push(audiusCandidate(t));
    }
  }
  const items = shapeJourney([...natives, ...audius], { shape: f.shape, length: 16, share });
  return finish('hero', f.title, f.eyebrow, f.blurb, f.shape, items);
}

/**
 * The Radio dial: a journey seeded from anything typed: a song, an artist or a feeling. Plajah
 * songs whose title, artist or genre match come first; Audius search supplies the depth.
 */
export async function buildSeedJourney(seed: string, albums: Album[], shape: JourneyShape, length = 20): Promise<Journey> {
  const q = seed.trim().toLowerCase();
  const natives = nativeCandidates(albums);
  const share = plajahShareFor(natives.length);
  const words = q.split(/\s+/).filter(w => w.length > 2);
  const matchNative = natives.filter(c => {
    const hay = `${c.track.title} ${c.track.artist} ${c.album.artist} ${c.track.genre || ''} ${c.album.genre || ''}`.toLowerCase();
    return hay.includes(q) || words.some(w => hay.includes(w));
  });
  const found = await searchAudius(seed, 40).catch(() => [] as ArchiveTrack[]);
  const seedGenre = found[0]?.genre || matchNative[0]?.track.genre;
  const [genreChart, trending] = await Promise.all([
    seedGenre ? fetchAudiusChartsByGenre(seedGenre, 25).catch(() => []) : Promise.resolve([] as ArchiveTrack[]),
    found.length < 10 ? fetchAudiusTrending(undefined, 25).catch(() => []) : Promise.resolve([] as ArchiveTrack[]),
  ]);
  const seen = new Set<string>();
  const audius: JourneyCandidate[] = [];
  for (const t of [...found, ...genreChart, ...trending]) {
    if (!t?.id || !t.url || seen.has(t.id) || (t.duration || 0) > 12 * 60) continue;
    seen.add(t.id);
    audius.push(audiusCandidate(t, `from “${seed.trim()}”`));
  }
  // Same-genre Plajah artists keep the journey Plajah-led even when nothing matched the words.
  const genreNative = seedGenre ? natives.filter(c => !matchNative.includes(c) && (c.track.genre || '').toLowerCase() === seedGenre.toLowerCase()) : [];
  const nativePool = [...matchNative, ...genreNative];
  const pool = nativePool.length ? nativePool : natives;
  const base = audius[0]?.energy ?? genreEnergy(seedGenre) ?? 0.5;
  const items = shapeJourney([...pool, ...audius], { shape, length, share, base });
  return finish(`seed:${q}`, seed.trim(), 'Your journey', 'Plajah artists first, Audius for depth, matched on energy.', shape, items);
}

/** A journey as a playable album: the player walks it in order, then Up Next radio takes over. */
export function journeyAlbum(j: Journey): Album {
  const cover = j.art || j.items.find(i => i.native)?.album.coverImage || j.items[0]?.track.albumCover || j.items[0]?.album.coverImage || '';
  return {
    id: `journey:${j.id}:${Date.now().toString(36)}`,
    title: j.title,
    artist: 'Chora Journeys',
    coverImage: cover,
    type: 'MUSIC',
    subType: 'PLAYLIST',
    description: j.blurb,
    createdAt: Date.now(),
    themeColor: '#6B0099',
    tracks: j.items.map(i => ({ ...i.track, albumCover: i.track.albumCover || i.album.coverImage })),
  } as any;
}

// ── Pairings and charts ───────────────────────────────────────────────────────

export interface ArtistPairing {
  id: string;
  title: string;
  note: string;
  genre: string;
  artists: Array<{ name: string; image?: string; native: boolean; ownerId?: string }>;
  items: JourneyCandidate[];
}

const genreTokens = (g: string) => g.toLowerCase().split(/[^a-z0-9&]+/).filter(t => t.length > 1 && t !== 'and');

/**
 * The Audius genre bucket that best fits a Plajah artist, among buckets with 2+ unused artists:
 * a shared genre word wins (hip-hop ~ hip-hop/rap, r&b ~ r&b/soul); otherwise the closest energy.
 * Real catalogs have blank or odd genres, so there is always an energy fallback.
 */
function pickPartnerBucket(
  nativeGenre: string, songs: JourneyCandidate[],
  audiusByGenre: Map<string, Map<string, ArchiveTrack[]>>, used: Set<string>,
): Map<string, ArchiveTrack[]> | undefined {
  const mine = new Set(genreTokens(nativeGenre));
  const myEnergy = songs.reduce((s, c) => s + (c.energy ?? estimateEnergy(c.track, c.mood)), 0) / Math.max(1, songs.length);
  let best: { score: number; bucket: Map<string, ArchiveTrack[]> } | undefined;
  for (const [ag, bucket] of audiusByGenre) {
    const free = Array.from(bucket.keys()).filter(a => !used.has(a)).length;
    if (free < 2) continue;
    const shared = genreTokens(ag).some(t => mine.has(t));
    const ge = genreEnergy(ag) ?? 0.5;
    const score = (shared ? 0 : 1) + Math.abs(ge - myEnergy);
    if (!best || score < best.score) best = { score, bucket };
  }
  return best?.bucket;
}

/**
 * "Artists that go together": one Plajah artist + two Audius artists who share a genre, played as a
 * short set (two songs each, energy-matched). Plajah artist always leads the set.
 */
export function pairArtists(albums: Album[], audiusTracks: ArchiveTrack[], limit = 3): ArtistPairing[] {
  const natives = nativeCandidates(albums);
  const byArtist = new Map<string, JourneyCandidate[]>();
  for (const c of natives) {
    const k = c.album.ownerId || c.track.artist;
    if (!byArtist.has(k)) byArtist.set(k, []);
    byArtist.get(k)!.push(c);
  }
  const audiusByGenre = new Map<string, Map<string, ArchiveTrack[]>>();
  for (const t of audiusTracks) {
    const g = (t.genre || '').toLowerCase();
    const a = t.artistId || t.artist;
    if (!g || !a || !t.url) continue;
    if (!audiusByGenre.has(g)) audiusByGenre.set(g, new Map());
    const m = audiusByGenre.get(g)!;
    if (!m.has(a)) m.set(a, []);
    m.get(a)!.push(t);
  }
  const out: ArtistPairing[] = [];
  const usedAudius = new Set<string>();
  for (const [ownerKey, songs] of byArtist) {
    if (out.length >= limit) break;
    const g = (songs[0].track.genre || songs[0].album.genre || '').toLowerCase();
    const bucket = pickPartnerBucket(g, songs, audiusByGenre, usedAudius);
    if (!bucket) continue;
    const partners = Array.from(bucket.entries()).filter(([a]) => !usedAudius.has(a)).slice(0, 2);
    if (partners.length < 2) continue;
    partners.forEach(([a]) => usedAudius.add(a));
    const lead = songs[0];
    const items: JourneyCandidate[] = [
      ...songs.slice(0, 2),
      ...partners.flatMap(([, ts]) => ts.slice(0, 2).map(t => audiusCandidate(t, 'goes with ' + lead.album.artist))),
    ];
    out.push({
      id: `pair:${ownerKey}`,
      title: `${lead.album.artist} and friends`,
      note: `${partners.map(([, ts]) => ts[0].artist).join(' and ')} on Audius`,
      genre: songs[0].track.genre || songs[0].album.genre || '',
      artists: [
        { name: lead.album.artist, image: lead.album.artistImage || lead.album.coverImage, native: true, ownerId: lead.album.ownerId },
        ...partners.map(([, ts]) => ({ name: ts[0].artist, image: ts[0].thumbnailUrl, native: false, ownerId: ts[0].artistId ? `audius:${ts[0].artistId}` : undefined })),
      ],
      items: shapeJourney(items, { shape: 'steady', length: items.length, share: 0.34, base: lead.energy ?? estimateEnergy(lead.track) }),
    });
  }
  return out;
}

export const CHART_GENRES = ['All', 'Hip-Hop/Rap', 'R&B/Soul', 'Electronic', 'Pop', 'Rock', 'Latin', 'Jazz'];
export type ChartKind = 'top' | 'rising' | 'underground';

/** Audius chart for a genre (or rising/underground), cached for 10 minutes. */
const chartCache = new Map<string, { at: number; tracks: ArchiveTrack[] }>();
export async function fetchChart(genre: string, kind: ChartKind = 'top', limit = 20): Promise<ArchiveTrack[]> {
  if (!audiusAllowed) return [];
  const key = `${kind}:${genre}`;
  const hit = chartCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.tracks.slice(0, limit);
  let tracks: ArchiveTrack[] = [];
  if (kind === 'underground') tracks = await fetchAudiusUnderground(limit).catch(() => []);
  else if (genre === 'All') tracks = await fetchAudiusTrending(undefined, limit).catch(() => []);
  else tracks = await fetchAudiusChartsByGenre(genre, limit).catch(() => []);
  if (kind === 'rising') tracks = [...tracks].sort((a, b) => (Number((a as any).playCount) || 0) - (Number((b as any).playCount) || 0)).slice(0, limit);
  chartCache.set(key, { at: Date.now(), tracks });
  return tracks;
}

/** The last ranking this device saw for a chart, so the chart can show ▲/▼/new. */
export function rememberChart(key: string, ids: string[]): string[] {
  try {
    const k = `chora.chart.${key}`;
    const raw = localStorage.getItem(k);
    const prev = raw ? (JSON.parse(raw) as { day: number; ids: string[] }) : null;
    const day = Math.floor(Date.now() / 86_400_000);
    // Movement compares against the previous day's ranking; same-day reloads keep yesterday's baseline.
    if (!prev || prev.day !== day) localStorage.setItem(k, JSON.stringify({ day, ids, prevIds: prev?.ids ?? [] }));
    const stored = JSON.parse(localStorage.getItem(k) || '{}');
    return Array.isArray(stored.prevIds) ? stored.prevIds : [];
  } catch { return []; }
}

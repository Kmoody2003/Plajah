/**
 * feedSpotlightCore — PURE builders for the Plajah spotlight cards woven into Social's For You and Following.
 *
 * These are the cards that make the feed feel like Plajah and not just posts: a game to Play now, a Chora
 * playlist, a fresh Reello video, a Cinema title, a Lorea read, an invitation to teach, a sneak peek of something
 * still being built, a museum piece, a Conservatory ear game and a "did you know". They need no follows, so
 * they show for a brand-new or signed-out viewer too.
 *
 * Everything rotates by day (and by slot within the day) so the feed changes daily but doesn't reshuffle while
 * someone is reading. No Firebase/React here; services/feedSpotlightService.ts fetches and calls these.
 */

import type {
  FeedCardItem, GameSpotlightData, ChoraPlaylistData, CinemaPickData, LoreaReadData, NewVideoData,
  SneakPeekData, TeachInviteData, MuseumPieceData, FactoidData, SpotlightRoute,
} from './feedCardsCore';

const DAY = 86_400_000;
export const dayIndex = (now: number) => Math.floor(now / DAY);

/** Pick `n` distinct items starting at a day-seeded offset (wraps). Stable for the whole day. */
export function rotate<T>(items: readonly T[], day: number, n: number, stride = 1): T[] {
  if (!items.length || n <= 0) return [];
  const start = ((day * stride) % items.length + items.length) % items.length;
  const out: T[] = [];
  for (let i = 0; i < Math.min(n, items.length); i++) out.push(items[(start + i) % items.length]);
  return out;
}

// Scores sit just under the personal cards (a friend going live still comes first) but high enough that the
// spotlight shows up early for a viewer with no follows yet.
const S = {
  game: 0.34, playlist: 0.33, reello: 0.31, cinema: 0.3, lorea: 0.29, teach: 0.24, peek: 0.32,
  museum: 0.28, ear: 0.26, fact: 0.27,
};

// ─── Games ───────────────────────────────────────────────────────────────────

export interface GameLike {
  id: string; title: string; subtitle?: string; thumbnailUrl?: string; capturePending?: boolean;
  categoryLabel?: string; playersLabel?: string; duration?: string; accentColor?: string; commercial?: { tagline?: string };
}

export function gameSpotlightCards(games: readonly GameLike[], now: number, n = 2): FeedCardItem[] {
  const playable = games.filter(g => g.thumbnailUrl && !g.capturePending);
  // Spread the day's picks around the catalog: neighbours are often versions of one game (Era Clash 2D/3D).
  const day = dayIndex(now);
  const step = Math.max(1, Math.floor(playable.length / Math.max(1, n)));
  const picks: GameLike[] = [];
  const seenTitle = new Set<string>();
  for (let i = 0; picks.length < Math.min(n, playable.length) && i < playable.length * 2; i++) {
    const g = playable[(((day * 3) % playable.length) + i * step + Math.floor(i / n)) % playable.length];
    const family = g.title.split(':')[0].trim().toLowerCase();
    if (seenTitle.has(family)) continue;
    seenTitle.add(family); picks.push(g);
  }
  return picks.map((g, i) => ({
    kind: 'GAME_SPOTLIGHT' as const, id: `game-${g.id}`, timestamp: now, score: S.game - i * 0.05,
    data: {
      gameId: g.id, title: g.title, subtitle: g.subtitle ?? '', thumbnailUrl: g.thumbnailUrl!,
      categoryLabel: g.categoryLabel ?? 'Game', playersLabel: g.playersLabel ?? '', duration: g.duration ?? '',
      accentColor: g.accentColor ?? '#FF8C00', tagline: g.commercial?.tagline ?? '',
    } satisfies GameSpotlightData,
  }));
}

// ─── Chora ───────────────────────────────────────────────────────────────────

export interface PlaylistLike {
  id: string; title?: string; authorName?: string; coverImage?: string; coverUrl?: string; description?: string;
  tracks?: unknown[]; isPrivate?: boolean; isPublic?: boolean; ownerId?: string;
}
export interface MomentLike { id: string; label: string; sub: string; art: string; tint: string; artFocus?: string }

/** One curated playlist a day (needs a cover and ≥3 tracks); with none published, the season's listening moment. */
export function choraPlaylistCard(playlists: readonly PlaylistLike[], moment: MomentLike | null, now: number): FeedCardItem | null {
  const good = playlists.filter(p => p.isPrivate !== true && p.isPublic !== false && (p.coverImage || p.coverUrl)
    && (p.tracks?.length ?? 0) >= 3 && (p.title ?? '').trim());
  const pl = rotate(good, dayIndex(now), 1)[0];
  if (pl) {
    return {
      kind: 'CHORA_PLAYLIST', id: `playlist-${pl.id}`, timestamp: now, score: S.playlist, authorId: pl.ownerId,
      data: {
        playlistId: pl.id, title: pl.title!.trim(), curator: pl.authorName || 'Chora curators',
        coverImage: (pl.coverImage || pl.coverUrl)!, trackCount: pl.tracks?.length ?? 0, description: pl.description?.slice(0, 160),
      } satisfies ChoraPlaylistData,
    };
  }
  if (!moment) return null;
  return {
    kind: 'CHORA_PLAYLIST', id: `moment-${moment.id}-${dayIndex(now)}`, timestamp: now, score: S.playlist - 0.03,
    data: {
      title: moment.label, curator: 'Chora', coverImage: moment.art, trackCount: 0, description: moment.sub,
      momentId: moment.id, tint: moment.tint, artFocus: moment.artFocus,
    } satisfies ChoraPlaylistData,
  };
}

// ─── Reello ──────────────────────────────────────────────────────────────────

export interface ReelloVideoLike {
  id: string; title?: string; thumbnailUrl?: string; ownerId?: string; ownerName?: string; artist?: string;
  duration?: number; timestamp?: number; isPrivate?: boolean;
}

/** The newest public Reello video with a thumbnail, from anyone (not only people you follow). */
export function reelloPickCard(videos: readonly ReelloVideoLike[], now: number, skipIds: ReadonlySet<string> = new Set()): FeedCardItem | null {
  const fresh = videos
    .filter(v => v.isPrivate !== true && v.thumbnailUrl && (v.title ?? '').trim() && !skipIds.has(v.id))
    .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  // Rotate among the newest few so the same clip doesn't hold the slot all day for everyone.
  const v = rotate(fresh.slice(0, 6), dayIndex(now) + Math.floor((now % DAY) / (4 * 3_600_000)), 1)[0];
  if (!v) return null;
  return {
    kind: 'REELLO_PICK', id: `reello-${v.id}`, timestamp: v.timestamp ?? now, score: S.reello, authorId: v.ownerId,
    data: {
      videoId: v.id, title: v.title!.trim(), thumbnailUrl: v.thumbnailUrl, ownerId: v.ownerId ?? '',
      ownerName: v.ownerName || v.artist, durationSec: v.duration, releasedAt: v.timestamp ?? now,
    } satisfies NewVideoData,
  };
}

// ─── Cinema ──────────────────────────────────────────────────────────────────

export interface FilmLike {
  identifier: string; title: string; description?: string; year?: string; runtime?: string; genre?: string;
  thumbnailUrl?: string; director?: string;
}

export function cinemaPickCard(films: readonly FilmLike[], now: number): FeedCardItem | null {
  const f = rotate(films.filter(x => x.thumbnailUrl && x.title), dayIndex(now), 1, 7)[0];
  if (!f) return null;
  return {
    kind: 'CINEMA_PICK', id: `cinema-${f.identifier}`, timestamp: now, score: S.cinema,
    data: {
      titleId: f.identifier, title: f.title, year: f.year, runtime: f.runtime, genre: f.genre,
      thumbnailUrl: f.thumbnailUrl, description: (f.description ?? '').slice(0, 220), director: f.director,
    } satisfies CinemaPickData,
  };
}

// ─── Lorea ───────────────────────────────────────────────────────────────────

export interface BookLike {
  id: string; title?: string; artist?: string; coverImage?: string; description?: string; ownerId?: string;
  isPrivate?: boolean; isDraft?: boolean;
}

export function loreaReadCard(books: readonly BookLike[], now: number): FeedCardItem | null {
  const ok = books.filter(b => !b.isPrivate && !b.isDraft && b.coverImage && (b.title ?? '').trim());
  const b = rotate(ok, dayIndex(now), 1, 5)[0];
  if (!b) return null;
  return {
    kind: 'LOREA_READ', id: `lorea-${b.id}`, timestamp: now, score: S.lorea, authorId: b.ownerId,
    data: {
      bookId: b.id, title: b.title!.trim(), author: b.artist || 'A Plajah author', coverImage: b.coverImage,
      description: b.description?.replace(/\s+/g, ' ').trim().slice(0, 180),
    } satisfies LoreaReadData,
  };
}

// ─── Teach a course ──────────────────────────────────────────────────────────

export const TEACH_INVITES: TeachInviteData[] = [
  { subject: 'music', emoji: '🎹', pitch: 'Know your way around an instrument? Teach a course on Plajah and get paid directly by your students.' },
  { subject: 'a craft', emoji: '🧵', pitch: 'Sewing, woodwork, cooking, repair: the thing you are great at is a course someone is looking for.' },
  { subject: 'film and video', emoji: '🎬', pitch: 'Shoot, edit, color, tell stories. Build a course with lessons, quizzes and live sessions.' },
  { subject: 'writing', emoji: '✍️', pitch: 'Poetry, fiction, essays, grant writing. Share how you do it and keep what students pay.' },
  { subject: 'business', emoji: '📈', pitch: 'Started something? Teach others how: pricing, marketing, books, the hard lessons.' },
  { subject: 'faith and scripture', emoji: '📖', pitch: 'Lead a Bible study or a class for your church, free or paid, from one place.' },
  { subject: 'tech and code', emoji: '💻', pitch: 'Teach the stack you use every day, with lessons people can follow at their own pace.' },
];

export function teachInviteCard(now: number): FeedCardItem {
  const t = rotate(TEACH_INVITES, dayIndex(now), 1)[0];
  return { kind: 'TEACH_INVITE', id: `teach-${dayIndex(now)}`, timestamp: now, score: S.teach, data: t };
}

// ─── Sneak peeks (built in the open) ─────────────────────────────────────────

/**
 * Features still in active development that people can already try. Keep each route real: a peek whose door
 * goes nowhere is worse than none. Remove a peek once it is finished and announced.
 */
export const SNEAK_PEEKS: SneakPeekData[] = [
  { peekId: 'chora-studio', emoji: '🎛️', tint: 'rgba(107,0,153,0.45)', status: 'In active development',
    title: 'Chora Studio', blurb: 'Make songs in the browser: drum kits recorded from real players, physical-model horns and strings, a mixer.',
    route: { slug: 'chora_studio' } },
  { peekId: 'plajah-tv', emoji: '📺', tint: 'rgba(0,218,243,0.3)', status: 'On air, still growing',
    title: 'Plajah TV channels', blurb: 'Nine always-on channels: jazz on 8.9 with a live band, EDM on 8.3, calm on 8.1. Tune in and tell us what you think.',
    route: { navigate: 'LIVE_HUB' } },
  { peekId: 'fabula', emoji: '🎞️', tint: 'rgba(255,140,0,0.32)', status: 'In active development',
    title: 'Fabula video editor', blurb: 'A timeline editor with broadcast captions and a render queue, right inside Plajah.',
    route: { slug: 'fabula' } },
  { peekId: 'build', emoji: '🛠️', tint: 'rgba(212,0,85,0.3)', status: 'Early preview',
    title: 'Plajah Build', blurb: 'Design real things: parts, circuits, patterns. Safety notes at every step.',
    route: { slug: 'build' } },
  { peekId: 'labs', emoji: '🔬', tint: 'rgba(0,218,243,0.26)', status: 'In active development',
    title: 'Plajah Labs', blurb: 'Notebooks, data visualizations and research spaces for curious people and real teams.',
    route: { slug: 'labs' } },
  { peekId: 'plan', emoji: '🗂️', tint: 'rgba(208,188,255,0.3)', status: 'Early preview',
    title: 'Plajah Plan', blurb: 'Projects, boards and timelines for your team or your church, linked to everything else you do here.',
    route: { slug: 'plan' } },
];

export function sneakPeekCard(now: number): FeedCardItem {
  const p = rotate(SNEAK_PEEKS, dayIndex(now), 1, 1)[0];
  return { kind: 'SNEAK_PEEK', id: `peek-${p.peekId}`, timestamp: now, score: S.peek, data: p };
}

// ─── Museum ──────────────────────────────────────────────────────────────────

/** Daily museum themes: objects and places, not people, so every audience sees them. */
export const MUSEUM_THEMES = ['landscape', 'still life', 'ceramic vase', 'textile', 'birds', 'horse', 'ship', 'garden', 'armor', 'lacquer box', 'astronomy', 'teapot'];
export const museumThemeFor = (now: number) => MUSEUM_THEMES[dayIndex(now) % MUSEUM_THEMES.length];

export interface ArtifactLike {
  id: string; title: string; culture?: string; date?: string; medium?: string; imageUrl?: string; thumbUrl?: string;
  source: string; sourceUrl?: string;
}

export function museumPieceCard(objects: readonly ArtifactLike[], theme: string, sourceLabel: (s: string) => string, now: number): FeedCardItem | null {
  const o = rotate(objects.filter(x => x.imageUrl && x.title), dayIndex(now), 1)[0];
  if (!o) return null;
  return {
    kind: 'MUSEUM_PIECE', id: `museum-${o.id}`, timestamp: now, score: S.museum,
    data: {
      objectId: o.id, title: o.title, culture: o.culture ?? '', date: o.date ?? '', medium: o.medium ?? '',
      imageUrl: o.imageUrl!, thumbUrl: o.thumbUrl || o.imageUrl!, source: o.source, sourceLabel: sourceLabel(o.source),
      sourceUrl: o.sourceUrl ?? '', theme,
    } satisfies MuseumPieceData,
  };
}

// ─── Conservatory ear game ───────────────────────────────────────────────────

export const INTERVALS: { semitones: number; name: string }[] = [
  { semitones: 2, name: 'Major 2nd' }, { semitones: 3, name: 'Minor 3rd' }, { semitones: 4, name: 'Major 3rd' },
  { semitones: 5, name: 'Perfect 4th' }, { semitones: 7, name: 'Perfect 5th' }, { semitones: 9, name: 'Major 6th' },
  { semitones: 12, name: 'Octave' },
];

/** One interval question a day: deterministic, three choices, the answer's slot moves around. */
export function conservatoryEarCard(now: number): FeedCardItem {
  const day = dayIndex(now);
  const target = INTERVALS[(day * 5) % INTERVALS.length];
  const others = INTERVALS.filter(i => i.semitones !== target.semitones);
  const d1 = others[(day * 3) % others.length];
  const d2 = others[(day * 3 + 2) % others.length];
  const answer = day % 3;
  const choices = [d1.name, d2.name];
  choices.splice(answer, 0, target.name);
  return {
    kind: 'CONSERVATORY_EAR', id: `ear-${day}`, timestamp: now, score: S.ear,
    data: { rootMidi: 57 + (day % 7), semitones: target.semitones, choices, answer, day },
  };
}

export const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// ─── Factoids ────────────────────────────────────────────────────────────────

export interface FactLike { id: string; subject: string; emoji: string; text: string; source: string }

export function factoidCard(facts: readonly FactLike[], now: number): FeedCardItem | null {
  const f = rotate(facts, dayIndex(now), 1, 2)[0];
  if (!f) return null;
  return { kind: 'FACTOID', id: `fact-${f.id}`, timestamp: now, score: S.fact, data: { factId: f.id, subject: f.subject, emoji: f.emoji, text: f.text, source: f.source } satisfies FactoidData };
}

/** Where "Try it" on a sneak peek goes, in launch terms. Exported for tests. */
export function describeRoute(r: SpotlightRoute): string {
  return 'slug' in r ? `slug:${r.slug}` : 'navigate' in r ? `nav:${r.navigate}` : `game:${r.game}`;
}

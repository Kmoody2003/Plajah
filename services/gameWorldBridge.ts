// ─── Games ↔ Plajah Worlds bridge ────────────────────────────────────────────
// Game Studio plan phase I (docs/game-studio-unified-plan.md, "Games and Plajah Worlds"). Two directions:
//
//   games → Worlds   Studio stories (cast, places, items, levels), campaign milestones from game telemetry,
//                    Gamer-ledger achievements / live games, in-game world events (Apex Chora Fest openings,
//                    store drops) and store products with a worldId become world Characters, Lore and
//                    Timeline events. Every entry is tagged sourceApp 'GAME' + a stable sourceRefId, exactly
//                    like the World Hub (services/worldHub.ts), so re-running a sync updates in place.
//   Worlds → Studio  worldToStudioKit() turns a world into Game Studio material: characters as cast
//                    (StoryCast.worldRef) + Character Forge seeds, places as level briefs (StoryPlace.worldRef),
//                    lore items as prop briefs, timeline events as campaign beats. applyKitToStory() merges a
//                    kit into a Game Story by worldRef, so pulling again refreshes instead of duplicating.
//
// Rules this file keeps:
//   • New entries are PRIVATE (isPublished:false) until an admin publishes them (publishGameEntries).
//   • A discarded entry (World Hub dedup / merge) is never rewritten or resurrected.
//   • Canon belongs to the world's author. Text marked as a placeholder or "(proposed)" in its source is tagged
//     DRAFT_CANON_TAG so Worlds can show it as draft; nothing here writes story that isn't in a source.
//   • Telemetry and ledger input is aggregated: counts and first dates only, never a player id.
//
// Pure except syncGameToWorld / publishGameEntries, which take a WorldDocStore (server: service-account
// Firestore REST in routes/gameWorlds.ts; tests: in memory). No Firestore rules are involved.

import type { Character, LoreEntry, TimelineEvent, WorldSourceApp } from '../types';
import type { Beat, CastRole, GameStory, StoryCast, StoryItem, StoryPlace, StorySource } from './gamestudio/story/schema';

export const GAME_SOURCE_APP: WorldSourceApp = 'GAME';
export const DRAFT_CANON_TAG = 'draft-canon';
/** The world timeline every game's live happenings land on (one per world). */
export const LIVE_TIMELINE_ID = 'games-live';
/** The world timeline a game's campaign beats land on. */
export const campaignTimelineId = (gameId: string) => `game-${slug(gameId)}`;

// Firestore rules limits on world entries (firestore.rules isValidCharacter / isValidLoreEntry / isValidTimelineEvent).
const LIMIT = { name: 190, bio: 9500, title: 490, content: 48000, description: 4800 };

// ── shared helpers ────────────────────────────────────────────────────────────

function slug(s: string): string {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'x';
}
/** FNV-1a, base 36: a short stable hash that runs in the browser and on the server. */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
const clamp = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

/** Deterministic doc id for a game entry, so a retried create can't make a second copy. */
export const gameDocId = (refId: string) => `game_${slug(refId).slice(0, 60)}_${fnv(refId)}`;

/** True when a source marks text as an empty slot or a proposal rather than the author's canon. */
export function isDraftText(text: string | undefined | null): boolean {
  // Canon that says something is still undecided ("named titans are not decided yet") is still canon: only empty
  // slots and proposals count as draft.
  return /\[\s*placeholder|\bplaceholder\b|\(proposed\)|\[\s*tbd|\bTBD\b/i.test(String(text || ''));
}
function withDraft(tags: string[] | undefined, draft: boolean | undefined, ...texts: Array<string | undefined>): string[] {
  const t = uniq(['game', ...(tags || [])]);
  return draft || texts.some(isDraftText) ? uniq([...t, DRAFT_CANON_TAG]) : t;
}

// ── payload: what a game sends to a world ────────────────────────────────────

export interface GameCharacterIn {
  refId: string; name: string; bio?: string; role?: string; imageUrl?: string; tags?: string[];
  /** The source calls this placeholder / proposed text. */
  draft?: boolean;
}
export interface GameLoreIn {
  refId: string; title: string; content?: string; type: LoreEntry['type']; tags?: string[]; imageUrl?: string;
  coordinates?: { x: number; y: number; description?: string };
  draft?: boolean;
}
/** A link target: another entry's refId in this payload or already in the world, or `world:<docId>`. */
export type EntryRef = string;
export interface GameTimelineIn {
  refId: string; timelineId: string; title: string; description?: string; year: number;
  significance?: TimelineEvent['significance']; tags?: string[]; draft?: boolean;
  characterRefs?: EntryRef[]; loreRefs?: EntryRef[]; locationRef?: EntryRef;
}
export interface GameTimelineSpec { id: string; name: string; description?: string; color?: string }

export interface GameWorldPayload {
  characters?: GameCharacterIn[];
  lore?: GameLoreIn[];
  timeline?: GameTimelineIn[];
  timelines?: GameTimelineSpec[];
}

export function mergePayloads(...ps: GameWorldPayload[]): GameWorldPayload {
  const byId = <T extends { id: string }>(xs: T[]) => [...new Map(xs.map(x => [x.id, x])).values()];
  return {
    characters: ps.flatMap(p => p.characters || []),
    lore: ps.flatMap(p => p.lore || []),
    timeline: ps.flatMap(p => p.timeline || []),
    timelines: byId(ps.flatMap(p => p.timelines || [])),
  };
}

const campaignTimeline = (gameId: string, gameTitle: string): GameTimelineSpec => ({
  id: campaignTimelineId(gameId), name: `${gameTitle}: campaign`, color: '#a855f7',
  description: `Campaign beats from ${gameTitle}, in play order. The year field is the order in the campaign, not an in-world date.`,
});
const liveTimeline = (): GameTimelineSpec => ({
  id: LIVE_TIMELINE_ID, name: 'Live in the games', color: '#22d3ee',
  description: 'What players did in the games of this world: first clears, bosses beaten, festival openings, store drops. Real-world dates.',
});

// ── games → Worlds: Studio stories ───────────────────────────────────────────

const CAST_ROLE_WORD: Record<CastRole, string> = { hero: 'Protagonist', ally: 'Ally', rival: 'Rival', enemy: 'Enemy', boss: 'Boss', npc: 'Supporting' };
const BEAT_SIGNIFICANCE: Record<Beat, TimelineEvent['significance']> = {
  hook: 'MAJOR', teach: 'MINOR', test: 'MINOR', twist: 'MAJOR', breather: 'MINOR', climax: 'PIVOTAL', resolution: 'MAJOR',
};

/** A Game Studio story as world entries: cast → Characters, places → LOCATION, items → ITEM, each level → a
 *  campaign beat on the game's timeline. Cast/places that came FROM the world (worldRef) are linked, not copied. */
export function storyToWorldPayload(story: GameStory, gameId: string, gameTitle = story.title): GameWorldPayload {
  const base = `story:${story.id}`;
  const castRef = (c: StoryCast) => c.worldRef ? `world:${c.worldRef}` : `${base}:cast:${c.id}`;
  const placeRef = (p: StoryPlace) => p.worldRef ? `world:${p.worldRef}` : `${base}:place:${p.id}`;
  const tags = ['game-studio', gameId];

  const characters: GameCharacterIn[] = story.cast.filter(c => !c.worldRef).map(c => ({
    refId: castRef(c), name: c.name, bio: c.blurb, role: CAST_ROLE_WORD[c.role] ?? 'Character', tags,
  }));
  const lore: GameLoreIn[] = [
    ...story.places.filter(p => !p.worldRef).map(p => ({
      refId: placeRef(p), title: p.name, type: 'LOCATION' as const, tags,
      content: [p.blurb, p.mood && `Mood: ${p.mood}`].filter(Boolean).join('\n\n'),
    })),
    ...story.items.map(i => ({ refId: `${base}:item:${i.id}`, title: i.name, content: i.blurb, type: 'ITEM' as const, tags })),
  ];
  const places = new Map(story.places.map(p => [p.id, p]));
  const cast = new Map(story.cast.map(c => [c.id, c]));
  let order = 0;
  const timeline: GameTimelineIn[] = story.chapters.flatMap(ch => ch.levels.map(l => {
    order++;
    const place = places.get(l.place);
    return {
      refId: `${base}:level:${l.id}`, timelineId: campaignTimelineId(gameId), year: order,
      title: `${ch.title}: ${l.title}`, description: l.story, significance: BEAT_SIGNIFICANCE[l.beat] ?? 'MINOR',
      tags: [...tags, `beat:${l.beat}`],
      characterRefs: l.cast.map(lc => cast.get(lc.castId)).filter((c): c is StoryCast => !!c).map(castRef),
      loreRefs: l.item ? [`${base}:item:${l.item}`] : [],
      locationRef: place ? placeRef(place) : undefined,
    };
  }));
  return { characters, lore, timeline, timelines: timeline.length ? [campaignTimeline(gameId, gameTitle)] : [] };
}

// ── games → Worlds: campaign milestones from telemetry rollups ──────────────

/** A gameTelemetryDaily doc (routes/gameTelemetry.ts): counters like `lvl.ch1.done`, `ev.boss_down`. Firestore keeps
 *  the dotted counters as nested maps ({ lvl: { ch1: { done: 3 } } }); both shapes are read. */
export interface TelemetryRollup { day: string; [counter: string]: unknown }

function flatCounters(o: Record<string, unknown>, prefix = '', out: Record<string, number> = {}): Record<string, number> {
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatCounters(v as Record<string, unknown>, key, out);
    else if (typeof v === 'number') out[key] = (out[key] ?? 0) + v;
  }
  return out;
}

export interface MilestoneOptions {
  gameTitle: string;
  /** Pretty names for level ids ('ch1' → 'Chapter 1: The Torn'). */
  levelNames?: Record<string, string>;
}

/** Aggregate daily rollups (any number of days/shards) into live-timeline milestones: first clear of each level,
 *  bosses beaten, chapters won, campaign steps reached. Counts only; the refId is per (game, milestone), so the
 *  event updates as the counts grow. */
export function milestonesFromRollups(gameId: string, rollups: TelemetryRollup[], opts: MilestoneOptions): GameWorldPayload {
  const totals = new Map<string, { n: number; first: string; last: string }>();
  for (const r of rollups) {
    if (!r || typeof r.day !== 'string') continue;
    for (const [k, v] of Object.entries(flatCounters(r))) {
      const n = v;
      if (!(n > 0)) continue;
      const m = /^lvl\.([\w-]+)\.done$/.exec(k);
      const key = m ? `level:${m[1]}` : k === 'ev.boss_down' ? 'boss' : k === 'dim.chapter_end.result.win' ? 'chapter_win'
        : k === 'ev.campaign_step' ? 'campaign_step' : null;
      if (!key || key === 'level:other') continue;
      const t = totals.get(key) ?? { n: 0, first: r.day, last: r.day };
      t.n += n; if (r.day < t.first) t.first = r.day; if (r.day > t.last) t.last = r.day;
      totals.set(key, t);
    }
  }
  const timeline: GameTimelineIn[] = [];
  const yearOf = (day: string) => Number(day.slice(0, 4)) || new Date().getUTCFullYear();
  const plural = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
  for (const [key, t] of [...totals].sort((a, b) => a[1].first.localeCompare(b[1].first) || a[0].localeCompare(b[0]))) {
    const since = `First on ${t.first}; ${'{N}'} through ${t.last}. From anonymous game telemetry.`;
    let title = '', what = '';
    if (key.startsWith('level:')) {
      const id = key.slice(6);
      title = `${opts.gameTitle}: ${opts.levelNames?.[id] ?? id} cleared`; what = plural(t.n, 'clear');
    } else if (key === 'boss') { title = `${opts.gameTitle}: bosses beaten`; what = plural(t.n, 'boss defeat'); }
    else if (key === 'chapter_win') { title = `${opts.gameTitle}: chapters won`; what = plural(t.n, 'chapter win'); }
    else { title = `${opts.gameTitle}: campaign steps reached`; what = plural(t.n, 'campaign step'); }
    timeline.push({
      refId: `live:${gameId}:${key}`, timelineId: LIVE_TIMELINE_ID, year: yearOf(t.first), title,
      description: since.replace('{N}', what), significance: key.startsWith('level:') ? 'MAJOR' : 'MINOR',
      tags: ['live', gameId, 'telemetry'],
    });
  }
  return { timeline, timelines: timeline.length ? [liveTimeline()] : [] };
}

// ── games → Worlds: Gamer ledger (achievements, live games) ─────────────────

/** The parts of a gamer-ledger entry (services/gamerNet/ledger.ts) the bridge reads. uid is ignored on purpose. */
export interface LedgerEventLite { event: string; game?: string; at: number; achievementId?: string; players?: number }

export function ledgerMilestones(gameId: string, entries: LedgerEventLite[], opts: { gameTitle: string; achievementNames?: Record<string, string> }): GameWorldPayload {
  const agg = new Map<string, { n: number; first: number; last: number; players: number }>();
  for (const e of entries) {
    if (e.game !== gameId || !(e.at > 0)) continue;
    const key = e.event === 'ACHIEVEMENT' && e.achievementId ? `ach:${slug(e.achievementId)}` : e.event === 'LIVE_GAME' ? 'live_games' : null;
    if (!key) continue;
    const a = agg.get(key) ?? { n: 0, first: e.at, last: e.at, players: 0 };
    a.n++; a.first = Math.min(a.first, e.at); a.last = Math.max(a.last, e.at); a.players += Math.max(0, Number(e.players) || 0);
    agg.set(key, a);
  }
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const timeline: GameTimelineIn[] = [...agg].map(([key, a]) => {
    const achId = key.startsWith('ach:') ? entries.find(e => e.achievementId && `ach:${slug(e.achievementId)}` === key)!.achievementId! : '';
    return {
      refId: `live:${gameId}:${key}`, timelineId: LIVE_TIMELINE_ID, year: new Date(a.first).getUTCFullYear(),
      title: key === 'live_games' ? `${opts.gameTitle}: live games on stream` : `${opts.gameTitle}: "${opts.achievementNames?.[achId] ?? achId}" earned`,
      description: key === 'live_games'
        ? `${a.n} live games from ${day(a.first)} to ${day(a.last)}, ${a.players} seats played. From the Gamer ledger.`
        : `First earned ${day(a.first)}; earned ${a.n} times through ${day(a.last)}. From the Gamer ledger.`,
      significance: 'MINOR', tags: ['live', gameId, 'gamer-ledger'],
    };
  });
  return { timeline, timelines: timeline.length ? [liveTimeline()] : [] };
}

// ── games → Worlds: in-game world events (festivals, store drops, seasons) ──

export interface GameWorldEvent {
  /** Stable id within the game ('chora-fest:dune:opening', 'season-3'). */
  id: string;
  kind: 'festival' | 'season' | 'store' | 'live' | 'world';
  title: string;
  description?: string;
  /** Real-world time (ms) it happened or opens. */
  at: number;
  /** A place refId in the payload/world, e.g. a festival site from festivalToWorld(). */
  placeRef?: EntryRef;
  significance?: TimelineEvent['significance'];
}

export function worldEventsToPayload(gameId: string, events: GameWorldEvent[]): GameWorldPayload {
  const timeline: GameTimelineIn[] = events.filter(e => e.id && e.title && e.at > 0).map(e => ({
    refId: `event:${gameId}:${e.id}`, timelineId: LIVE_TIMELINE_ID, year: new Date(e.at).getUTCFullYear(),
    title: e.title, description: [e.description, `On ${new Date(e.at).toISOString().slice(0, 10)}.`].filter(Boolean).join(' '),
    significance: e.significance ?? (e.kind === 'festival' || e.kind === 'season' ? 'MAJOR' : 'MINOR'),
    tags: ['live', gameId, e.kind], locationRef: e.placeRef,
  }));
  return { timeline, timelines: timeline.length ? [liveTimeline()] : [] };
}

/** Apex Chora Fest sites (public/games/apex/region/festival.json, FestivalData in games/apex/src/openWorldEvents.ts)
 *  as LOCATION lore. Game positions go in coordinates (world metres, x/z). */
export interface FestivalSiteLite { id: string; name: string; kind: string; stage?: string; x: number; z: number }
export function festivalToWorld(gameId: string, sites: FestivalSiteLite[], opts: { festivalName?: string; draft?: boolean } = {}): GameWorldPayload {
  const fest = opts.festivalName ?? 'Chora Fest';
  return {
    lore: sites.filter(s => s.id && s.name).map(s => ({
      refId: `${gameId}:festival:${s.id}`, title: `${fest}: ${s.name}`, type: 'LOCATION' as const,
      content: [`${s.kind === 'main' ? 'Main site' : 'Outpost'} of ${fest}.`, s.stage && `Stage: ${s.stage}.`].filter(Boolean).join(' '),
      tags: ['festival', gameId], draft: opts.draft,
      coordinates: { x: Math.round(s.x), y: Math.round(s.z), description: 'Game world metres (x, z)' },
    })),
  };
}
export const festivalSiteRef = (gameId: string, siteId: string) => `${gameId}:festival:${siteId}`;

// ── games → Worlds: store products with a worldId ───────────────────────────

/** The fields of a StoreProduct / MerchItem the bridge reads (types.ts, services/storeService.ts). */
export interface WorldProductLite {
  id: string; title: string; description?: string; imageUrl?: string; images?: string[];
  price?: number; worldId?: string; isActive?: boolean; sellerName?: string;
}

/** The world's shelf: active products tagged with this world, for the world page to show. */
export function worldShelf(products: WorldProductLite[], worldId: string): WorldProductLite[] {
  return products.filter(p => p.worldId === worldId && p.isActive !== false && p.title);
}

/** Products as ITEM lore so they sit in the world's codex (the product page stays the store's). */
export function storeProductsToPayload(products: WorldProductLite[], worldId: string): GameWorldPayload {
  return {
    lore: worldShelf(products, worldId).map(p => ({
      refId: `store:${p.id}`, title: p.title, type: 'ITEM' as const, tags: ['store', 'merch'],
      imageUrl: p.imageUrl || p.images?.[0],
      content: [p.description, typeof p.price === 'number' && p.price > 0 ? `In the Plajah store, $${p.price.toFixed(2)}.` : 'In the Plajah store.'].filter(Boolean).join('\n\n'),
    })),
  };
}

// ── Worlds → Studio ──────────────────────────────────────────────────────────

export interface ForgeSeed {
  worldRef: string; name: string; role: CastRole;
  /** What Character Forge starts from: the world's own description, never an invented one. */
  brief: string;
  referenceImages: string[];
  modelUrl?: string;
  draft: boolean;
}
export interface LevelBrief { worldRef: string; place: string; brief: string; kind: 'LOCATION' | 'ENVIRONMENT'; images: string[]; coordinates?: { x: number; y: number }; draft: boolean }
export interface PropBrief { worldRef: string; name: string; brief: string; images: string[]; modelUrl?: string; draft: boolean }
export interface CampaignBeat {
  worldRef: string; order: number; title: string; story: string; beat: Beat;
  significance?: TimelineEvent['significance'];
  castRefs: string[]; placeRef?: string; draft: boolean;
}
export interface WorldStudioKit {
  worldId: string;
  worldName: string;
  source: StorySource;
  cast: StoryCast[];
  places: StoryPlace[];
  items: StoryItem[];
  forgeSeeds: ForgeSeed[];
  levelBriefs: LevelBrief[];
  propBriefs: PropBrief[];
  beats: CampaignBeat[];
}

type Live<T> = T & { discarded?: boolean; tags?: string[] };
const isLive = (e: { discarded?: boolean }) => !e.discarded;
const draftOf = (e: { tags?: string[] }, ...texts: Array<string | undefined>) => (e.tags || []).includes(DRAFT_CANON_TAG) || texts.some(isDraftText);

/** A world character's role text as a Game Story cast role. */
export function castRoleFor(role: string | undefined): CastRole {
  const r = String(role || '').toLowerCase();
  if (/boss|titan|final/.test(r)) return 'boss';
  if (/villain|antagonist|enemy|demon/.test(r)) return 'enemy';
  if (/rival/.test(r)) return 'rival';
  if (/hero|protagonist|main|player|vessel|deputy/.test(r)) return 'hero';
  if (/ally|mentor|friend|companion|handler|guardian/.test(r)) return 'ally';
  return 'npc';
}

function beatFor(i: number, n: number, sig?: TimelineEvent['significance']): Beat {
  if (i === 0) return 'hook';
  if (i === n - 1) return 'resolution';
  if (sig === 'PIVOTAL') return 'climax';
  if (sig === 'MAJOR') return 'twist';
  return i % 3 === 1 ? 'teach' : i % 3 === 2 ? 'test' : 'breather';
}

/** Everything a world offers Game Studio, mapped to Studio shapes. Discarded entries are left out. Pass
 *  `excludeGameRefsFrom` to leave out entries that a given game itself wrote (no echo back into that game). */
export function worldToStudioKit(
  world: { id: string; name: string },
  characters: Array<Live<Character>>,
  lore: Array<Live<LoreEntry>>,
  events: Array<Live<TimelineEvent>>,
  opts: { excludeGameRefsFrom?: string } = {},
): WorldStudioKit {
  const echo = (e: { sourceApp?: string; sourceProjectId?: string }) =>
    !!opts.excludeGameRefsFrom && e.sourceApp === GAME_SOURCE_APP && e.sourceProjectId === opts.excludeGameRefsFrom;
  const chars = characters.filter(c => isLive(c) && !echo(c));
  const allLore = lore.filter(l => isLive(l) && !echo(l));
  // Live-timeline milestones are play history, not story: they never become campaign beats.
  const evs = events.filter(e => isLive(e) && !echo(e) && e.timelineId !== LIVE_TIMELINE_ID).sort((a, b) => (a.year - b.year) || a.title.localeCompare(b.title));
  const creatures = allLore.filter(l => l.type === 'CREATURE');
  const placesLore = allLore.filter(l => l.type === 'LOCATION' || l.type === 'ENVIRONMENT');
  const itemsLore = allLore.filter(l => l.type === 'ITEM' && !(l.tags || []).includes('store'));

  const cast: StoryCast[] = [
    ...chars.map(c => ({ id: `w-${c.id}`, name: c.name, role: castRoleFor(c.role), blurb: clamp(c.bio, 400) || undefined, worldRef: c.id })),
    ...creatures.map(l => ({ id: `w-${l.id}`, name: l.title, role: 'enemy' as CastRole, blurb: clamp(l.content, 400) || undefined, worldRef: l.id })),
  ];
  const places: StoryPlace[] = placesLore.map(l => ({ id: `w-${l.id}`, name: l.title, blurb: clamp(l.content, 400) || undefined, worldRef: l.id }));
  const items: StoryItem[] = itemsLore.map(l => ({ id: `w-${l.id}`, name: l.title, blurb: clamp(l.content, 400) || undefined }));
  const castByWorld = new Map(cast.map(c => [c.worldRef!, c.id]));
  const placeByWorld = new Map(places.map(p => [p.worldRef!, p.id]));

  return {
    worldId: world.id, worldName: world.name,
    source: { kind: 'world', worldId: world.id, ref: `worlds/${world.id}` },
    cast, places, items,
    forgeSeeds: [
      ...chars.map(c => ({
        worldRef: c.id, name: c.name, role: castRoleFor(c.role), brief: clamp([c.bio, c.lore].filter(Boolean).join('\n\n'), 4000),
        referenceImages: uniq([c.imageUrl, ...(c.gallery || [])].filter(Boolean) as string[]), modelUrl: c.modelUrl, draft: draftOf(c, c.bio, c.lore),
      })),
      ...creatures.map(l => ({
        worldRef: l.id, name: l.title, role: 'enemy' as CastRole, brief: clamp(l.content, 4000),
        referenceImages: uniq(l.gallery || []), modelUrl: l.modelUrl, draft: draftOf(l, l.content),
      })),
    ],
    levelBriefs: placesLore.map(l => ({
      worldRef: l.id, place: l.title, brief: clamp(l.content, 4000), kind: l.type as 'LOCATION' | 'ENVIRONMENT',
      images: uniq(l.gallery || []), coordinates: l.coordinates ? { x: l.coordinates.x, y: l.coordinates.y } : undefined, draft: draftOf(l, l.content),
    })),
    propBriefs: itemsLore.map(l => ({ worldRef: l.id, name: l.title, brief: clamp(l.content, 4000), images: uniq(l.gallery || []), modelUrl: l.modelUrl, draft: draftOf(l, l.content) })),
    beats: evs.map((e, i) => ({
      worldRef: e.id, order: i + 1, title: e.title, story: clamp(e.description, 2000), beat: beatFor(i, evs.length, e.significance),
      significance: e.significance,
      castRefs: (e.linkedCharacterIds || []).map(id => castByWorld.get(id)).filter((x): x is string => !!x),
      placeRef: e.locationRef ? placeByWorld.get(e.locationRef) : undefined,
      draft: draftOf(e, e.title, e.description),
    })),
  };
}

/** Merge a kit's cast, places and items into a Game Story. Matches cast/places on worldRef and items on id, so a
 *  second pull refreshes names and blurbs instead of adding copies; the author's own entries and levels are
 *  untouched. `pick` limits which world entries come in (by worldRef / item id). */
export function applyKitToStory(story: GameStory, kit: WorldStudioKit, pick?: { cast?: string[]; places?: string[]; items?: string[] }): GameStory {
  const want = (list: string[] | undefined, id: string) => !list || list.includes(id);
  const cast = [...story.cast];
  for (const c of kit.cast.filter(c => want(pick?.cast, c.worldRef!))) {
    const i = cast.findIndex(x => x.worldRef === c.worldRef);
    if (i >= 0) cast[i] = { ...cast[i], name: c.name, blurb: c.blurb ?? cast[i].blurb };
    else cast.push(c);
  }
  const places = [...story.places];
  for (const p of kit.places.filter(p => want(pick?.places, p.worldRef!))) {
    const i = places.findIndex(x => x.worldRef === p.worldRef);
    if (i >= 0) places[i] = { ...places[i], name: p.name, blurb: p.blurb ?? places[i].blurb };
    else places.push(p);
  }
  const items = [...story.items];
  for (const it of kit.items.filter(it => want(pick?.items, it.id))) {
    const i = items.findIndex(x => x.id === it.id);
    if (i >= 0) items[i] = { ...items[i], ...it }; else items.push(it);
  }
  const source = story.source.worldId ? story.source : { ...story.source, worldId: kit.worldId };
  return { ...story, cast, places, items, source };
}

// ── sync (I/O through a store) ───────────────────────────────────────────────

/** Firestore-shaped store. `list` MUST throw when it can't read (never return [] on failure), or a sync could
 *  mistake a failed read for an empty world. Paths are full doc/collection paths ('worlds/w1/lore'). */
export interface WorldDocStore {
  get(path: string): Promise<Record<string, any> | null>;
  list(collectionPath: string): Promise<Array<{ id: string; data: Record<string, any> }>>;
  set(path: string, data: Record<string, unknown>): Promise<void>;
  patch(path: string, data: Record<string, unknown>): Promise<void>;
}

export interface GameSyncReport {
  worldId: string;
  created: { characters: number; lore: number; timeline: number; timelines: number };
  updated: { characters: number; lore: number; timeline: number };
  skippedDiscarded: number;
  unresolvedLinks: string[];
}

export interface SyncOptions {
  /** sourceProjectId on every entry; publishGameEntries works per project. Defaults to the game id. */
  projectId?: string;
  /** New entries start public. Off by default: a game's entries wait for an admin to publish them. */
  publish?: boolean;
  now?: () => number;
}

const drop = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
/** For updates: an empty text from the game never blanks what the world already has. */
const dropEmpty = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));

/** Write a payload into worlds/{worldId}. Safe to re-run: matches existing entries on (sourceApp GAME,
 *  sourceRefId), creates missing ones at deterministic ids, never touches discarded entries. */
export async function syncGameToWorld(store: WorldDocStore, worldId: string, gameId: string, payload: GameWorldPayload, opts: SyncOptions = {}): Promise<GameSyncReport> {
  if (!/^[\w-]{1,128}$/.test(worldId)) throw new Error('Bad world id.');
  const world = await store.get(`worlds/${worldId}`);
  if (!world) throw new Error(`World ${worldId} does not exist.`);
  const now = opts.now ?? Date.now;
  const projectId = opts.projectId ?? gameId;
  const root = `worlds/${worldId}`;
  const report: GameSyncReport = {
    worldId, created: { characters: 0, lore: 0, timeline: 0, timelines: 0 }, updated: { characters: 0, lore: 0, timeline: 0 }, skippedDiscarded: 0, unresolvedLinks: [],
  };
  const src = (refId: string) => ({ sourceApp: GAME_SOURCE_APP, sourceProjectId: projectId, sourceRefId: refId });

  const [chars, lore, events, timelines] = await Promise.all([
    store.list(`${root}/characters`), store.list(`${root}/lore`), store.list(`${root}/timeline`), store.list(`${root}/timelines`),
  ]);
  const index = (docs: Array<{ id: string; data: Record<string, any> }>) =>
    new Map(docs.filter(d => d.data.sourceApp === GAME_SOURCE_APP && d.data.sourceRefId).map(d => [String(d.data.sourceRefId), d]));
  const charByRef = index(chars), loreByRef = index(lore), eventByRef = index(events);
  const refToId = new Map<string, string>();
  const resolve = (ref: EntryRef | undefined): string | undefined => {
    if (!ref) return undefined;
    if (ref.startsWith('world:')) return ref.slice(6);
    const id = refToId.get(ref) ?? charByRef.get(ref)?.id ?? loreByRef.get(ref)?.id;
    if (!id) report.unresolvedLinks.push(ref);
    return id;
  };

  // timelines first, so events can point at them
  const haveTimelines = new Set(timelines.map(t => t.id));
  for (const t of payload.timelines ?? []) {
    if (haveTimelines.has(t.id)) continue;
    await store.set(`${root}/timelines/${t.id}`, drop({ id: t.id, worldId, name: clamp(t.name, 190), description: clamp(t.description, LIMIT.description) || undefined, color: t.color, createdAt: now(), sourceApp: GAME_SOURCE_APP }));
    haveTimelines.add(t.id); report.created.timelines++;
  }

  for (const c of payload.characters ?? []) {
    if (!c.refId || !c.name?.trim()) continue;
    const existing = charByRef.get(c.refId);
    const fields = drop({
      worldId, name: clamp(c.name, LIMIT.name), bio: clamp(c.bio, LIMIT.bio), role: clamp(c.role || 'Character', 190),
      imageUrl: c.imageUrl || undefined, tags: withDraft(c.tags, c.draft, c.name, c.bio, c.role), ...src(c.refId),
    });
    if (existing?.data.discarded) { report.skippedDiscarded++; refToId.set(c.refId, existing.id); continue; }
    if (existing) { await store.patch(`${root}/characters/${existing.id}`, dropEmpty(fields)); refToId.set(c.refId, existing.id); report.updated.characters++; }
    else {
      const id = gameDocId(c.refId);
      await store.set(`${root}/characters/${id}`, { ...fields, id, imageUrl: fields.imageUrl ?? '', appearanceAt: [], isPublished: !!opts.publish });
      refToId.set(c.refId, id); report.created.characters++;
    }
  }

  for (const l of payload.lore ?? []) {
    if (!l.refId || !l.title?.trim()) continue;
    const existing = loreByRef.get(l.refId);
    const fields = drop({
      worldId, title: clamp(l.title, LIMIT.title), content: clamp(l.content, LIMIT.content), type: l.type,
      tags: withDraft(l.tags, l.draft, l.title, l.content), gallery: l.imageUrl ? [l.imageUrl] : undefined, coordinates: l.coordinates, ...src(l.refId),
    });
    if (existing?.data.discarded) { report.skippedDiscarded++; refToId.set(l.refId, existing.id); continue; }
    if (existing) { await store.patch(`${root}/lore/${existing.id}`, dropEmpty(fields)); refToId.set(l.refId, existing.id); report.updated.lore++; }
    else {
      const id = gameDocId(l.refId);
      await store.set(`${root}/lore/${id}`, { ...fields, id, conflictsDetected: [], isPublished: !!opts.publish });
      refToId.set(l.refId, id); report.created.lore++;
    }
  }

  for (const e of payload.timeline ?? []) {
    if (!e.refId || !e.title?.trim() || !Number.isFinite(e.year)) continue;
    const existing = eventByRef.get(e.refId);
    if (existing?.data.discarded) { report.skippedDiscarded++; continue; }
    const fields = drop({
      worldId, timelineId: haveTimelines.has(e.timelineId) ? e.timelineId : 'main', title: clamp(e.title, LIMIT.title),
      description: clamp(e.description, LIMIT.description), year: Math.round(e.year), significance: e.significance,
      tags: withDraft(e.tags, e.draft, e.title, e.description),
      linkedCharacterIds: uniq((e.characterRefs || []).map(resolve).filter(Boolean) as string[]),
      linkedLoreIds: uniq((e.loreRefs || []).map(resolve).filter(Boolean) as string[]),
      locationRef: resolve(e.locationRef), ...src(e.refId),
    });
    if (existing) { await store.patch(`${root}/timeline/${existing.id}`, dropEmpty(fields)); report.updated.timeline++; }
    else {
      const id = gameDocId(e.refId);
      await store.set(`${root}/timeline/${id}`, { ...fields, id, linkedAssetIds: [], isPublished: !!opts.publish });
      report.created.timeline++;
    }
  }
  report.unresolvedLinks = uniq(report.unresolvedLinks);
  return report;
}

/** Publish a game's private, non-discarded entries in a world. `includeDraft` false (default) keeps draft-canon
 *  entries private, so placeholder text never goes public by accident. */
export async function publishGameEntries(store: WorldDocStore, worldId: string, projectId: string, opts: { includeDraft?: boolean } = {}): Promise<number> {
  let n = 0;
  for (const col of ['characters', 'lore', 'timeline'] as const) {
    for (const d of await store.list(`worlds/${worldId}/${col}`)) {
      const x = d.data;
      if (x.sourceApp !== GAME_SOURCE_APP || x.sourceProjectId !== projectId || x.discarded || x.isPublished !== false) continue;
      if (!opts.includeDraft && (x.tags || []).includes(DRAFT_CANON_TAG)) continue;
      await store.patch(`worlds/${worldId}/${col}/${d.id}`, { isPublished: true }); n++;
    }
  }
  return n;
}

/** Read a world for the Studio (server side). Live entries only; private ones included (admin). */
export async function loadWorldForStudio(store: WorldDocStore, worldId: string): Promise<{ world: { id: string; name: string }; characters: Character[]; lore: LoreEntry[]; events: TimelineEvent[] } | null> {
  const w = await store.get(`worlds/${worldId}`);
  if (!w) return null;
  const [c, l, t] = await Promise.all([store.list(`worlds/${worldId}/characters`), store.list(`worlds/${worldId}/lore`), store.list(`worlds/${worldId}/timeline`)]);
  const withId = <T>(docs: Array<{ id: string; data: Record<string, any> }>) => docs.map(d => ({ ...d.data, id: d.id }) as unknown as T);
  return { world: { id: worldId, name: String(w.name || worldId) }, characters: withId<Character>(c), lore: withId<LoreEntry>(l), events: withId<TimelineEvent>(t) };
}

// Runtimes the Studio can open, the message protocol between the Studio and a running game, and the
// starter projects. Phase 0 runtime: Rift Realm (the pilot, plan §7). As playkit grows, other games and
// creator templates register here the same way.

import { emptyLevel, GAME_PROJECT_KIND, GAME_PROJECT_VERSION, type GameLevel, type GameProject, type LevelDefaults, type Marker, type MarkerKind, type TemplateId, type Vec3 } from './schema';
import type { Op } from './ops';

export interface RuntimeLevel { module: string; /** what the game's ?level= expects */ param: string; name: string }
export interface Runtime {
  id: string;
  name: string;
  template: TemplateId;
  levels: RuntimeLevel[];
  /** Dev server origin (the game's own vite) and the shipped path under /public. */
  devOrigin: string;
  prodBase: string;
  /** World view (edit) page and the game itself. */
  studioPage: string;
  playPage: string;
}

export const RUNTIMES: Record<string, Runtime> = {
  'rift-realm': {
    id: 'rift-realm',
    name: 'Vesselbound',
    template: 'arena-shooter',
    levels: [
      { module: 'rift-realm.shrine', param: 'shrine', name: 'Cyber-Forest Shrine' },
      { module: 'rift-realm.glacial', param: 'glacial', name: 'Glacial Citadel' },
      { module: 'rift-realm.volcanic', param: 'volcanic', name: 'Obsidian Volcanic Compound' },
      { module: 'rift-realm.marsh', param: 'marsh', name: 'Sunken Marshland Village' },
      { module: 'rift-realm.celestial', param: 'celestial', name: 'Celestial Void Citadel' },
    ],
    devOrigin: 'http://localhost:4332',
    prodBase: '/games/rift-realm/play/',
    studioPage: 'studio.html',
    playPage: 'index.html',
  },
  // Lexicon: The Unwriting — the first adventure-template runtime (lock-on, songs, dialogue, word/math gates).
  lexicon: {
    id: 'lexicon',
    name: 'Lexicon: The Unwriting',
    template: 'adventure',
    levels: [
      { module: 'lexicon.glossa', param: 'glossa', name: 'Glossa Hollow' },
      { module: 'lexicon.temple', param: 'temple', name: 'Temple of Numerals' },
    ],
    devOrigin: 'http://localhost:4392',
    prodBase: '/games/lexicon/play/',
    studioPage: 'index.html',
    playPage: 'index.html',
  },
  // Kith Kart — the public user-editable course template (services/gamestudio/userTemplates.ts).
  'kith-circuit': {
    id: 'kith-circuit',
    name: 'Kith Kart',
    template: 'racer',
    levels: [
      { module: 'kith-circuit.crestfall', param: 'crestfall', name: 'Crestfall Gardens' },
    ],
    devOrigin: 'http://localhost:3188',
    prodBase: '/kith-party/',
    studioPage: 'kith-party.html',
    playPage: 'kith-party.html',
  },
  // Rift Realm Community Multiplayer Arena Forge — players vibe-build custom multiplayer maps together
  // without ever touching Plajah's first-party Vesselbound / Rift Realm campaign or official arenas.
  'rift-mp-arena': {
    id: 'rift-mp-arena',
    name: 'Rift Realm · Multiplayer Arena',
    template: 'arena-shooter',
    levels: [
      { module: 'rift-realm.shrine', param: 'shrine', name: 'Community Arena' },
    ],
    devOrigin: 'http://localhost:4332',
    prodBase: '/games/rift-realm/play/',
    studioPage: 'studio.html',
    playPage: 'index.html',
  },
};

export const runtimeLevel = (rt: Runtime, moduleId: string) => rt.levels.find(l => l.module === moduleId);

/** URL of a runtime page; `origin` overrides where the game is served (dev server, lab). */
export function runtimeUrl(rt: Runtime, page: 'studio' | 'play', level: RuntimeLevel, opts: { dev?: boolean; origin?: string } = {}): string {
  const base = opts.origin ? opts.origin.replace(/\/$/, '') + '/' : opts.dev ? rt.devOrigin + '/' : rt.prodBase;
  const file = page === 'studio' ? rt.studioPage : rt.playPage;
  return `${base}${file}?level=${encodeURIComponent(level.param)}&studio=1`;
}

let seq = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newProjectFor(runtimeId: string, name?: string, now = Date.now()): GameProject {
  const rt = RUNTIMES[runtimeId];
  if (!rt) throw new Error(`No runtime "${runtimeId}".`);
  const levels: GameLevel[] = rt.levels.map(l => emptyLevel(l.param, l.name, l.module));
  return {
    kind: GAME_PROJECT_KIND, version: GAME_PROJECT_VERSION, id: uid('game'), name: name ?? rt.name,
    template: rt.template, runtime: { game: rt.id }, startLevel: levels[0].id, levels, assets: [], rules: [],
    createdAt: now, updatedAt: now,
  };
}

/** A project opened after its game gained levels gets the new ones appended (empty, so nothing changes in play). */
export function withRuntimeLevels(p: GameProject): GameProject {
  const rt = RUNTIMES[p.runtime.game];
  if (!rt) return p;
  const have = new Set(p.levels.map(l => l.module.id));
  const ids = new Set(p.levels.map(l => l.id));
  const add = rt.levels.filter(l => !have.has(l.module)).map(l => emptyLevel(ids.has(l.param) ? `${l.param}-${p.levels.length}` : l.param, l.name, l.module));
  return add.length ? { ...p, levels: [...p.levels, ...add] } : p;
}

/**
 * The op that makes the project own a marker kind, copying the level module's current markers of that
 * kind. The Studio sends it the first time the author edits a marker the module placed, so the edit has
 * a home and every other marker of that kind stays where it was.
 */
export function takeOverOp(level: GameLevel, defaults: LevelDefaults | null | undefined, kind: MarkerKind): Op | null {
  if (level.markers.some(m => m.kind === kind)) return null;
  const from = (defaults?.markers ?? []).filter(m => m.kind === kind);
  if (!from.length) return null;
  return { op: 'setMarkersOfKind', levelId: level.id, kind, markers: from.map(m => ({ ...m, pos: [...m.pos] as Marker['pos'] })) };
}

// ── Studio ⇄ game messages (window.postMessage; the game runs in an iframe) ──

export const STUDIO_SOURCE = 'plajah-studio';
export const GAME_SOURCE = 'plajah-studio-game';

/** Live multiplayer peer presence synced into the running game viewport during Vibe / Co-Build sessions. */
export type CoBuildRole = 'host' | 'builder' | 'player';
export interface PeerAvatarState {
  seat: number;
  uid: string;
  name: string;
  role: CoBuildRole;
  pos: Vec3;
  yaw: number;
  cursorPos?: Vec3;
  action?: string;
}

/** Live multiplayer game-mode HUD state streamed from BehaviorSandbox inside the game iframe. */
export interface BehaviorHudEntry {
  seat: number;
  name: string;
  score: number;
  tag?: string;
}
export interface BehaviorHudSnapshot {
  behaviorId: string;
  modeName: string;
  mode: string;
  statusText: string;
  scores: BehaviorHudEntry[];
  winnerName?: string | null;
  targetScore?: number | null;
  lavaY?: number | null;
  itSeat?: number | null;
  pausedError?: string | null;
}

/** Ids are unique across a level's markers and instances, so one `id` field selects either. */
export type StudioToGame =
  /** `names` maps `kind:id` (cast, item, level, zone) to the names the game shows, e.g. `cast:dracula` → Dracula. */
  | { source: typeof STUDIO_SOURCE; type: 'level'; level: GameLevel; names?: Record<string, string>; /** Play: start here instead of at the spawn. */ playFrom?: { pos: [number, number, number]; yaw: number } }
  /** World: the next click in the view picks where Play starts (false cancels). */
  | { source: typeof STUDIO_SOURCE; type: 'pickStart'; on: boolean }
  | { source: typeof STUDIO_SOURCE; type: 'select'; id: string | null }
  | { source: typeof STUDIO_SOURCE; type: 'frame'; id: string }
  /** Next click in the view drops this prefab (null cancels). */
  | { source: typeof STUDIO_SOURCE; type: 'arm'; prefab: string | null }
  /** Transform handle mode for the selected instance (scale: library pieces only). */
  | { source: typeof STUDIO_SOURCE; type: 'tool'; tool: 'move' | 'turn' | 'scale' }
  /** A library model's bytes, sent once per page before any `library:<assetId>` instance or arm uses it. */
  | { source: typeof STUDIO_SOURCE; type: 'asset'; assetId: string; name: string; glb: ArrayBuffer }
  /** World: draw a new path of this kind by clicking points (null stops drawing). */
  | { source: typeof STUDIO_SOURCE; type: 'pathTool'; kind: 'trail' | 'road' | 'river' | 'track' | null }
  /** Scatter brush: with a piece armed, dragging paints copies of it; `erase` rubs pieces out. null = place one at a time. */
  | { source: typeof STUDIO_SOURCE; type: 'brush'; brush: { radius: number; spacing: number; turn: boolean; sizeMin: number; sizeMax: number; erase?: boolean } | null }
  /** World: sculpt the ground by dragging (null stops sculpting). */
  | { source: typeof STUDIO_SOURCE; type: 'sculpt'; brush: { tool: 'raise' | 'lower' | 'smooth' | 'flatten'; radius: number; strength: number } | null }
  /** Wave 1 Vibe / Co-Build: hot-apply a single studio op into the running Play session with zero page reload. */
  | { source: typeof STUDIO_SOURCE; type: 'applyLiveOp'; seq: number; op: Op; authorName?: string }
  /** Wave 1 Co-Build: live peer avatar + builder cursor states synced from services/realtime. */
  | { source: typeof STUDIO_SOURCE; type: 'peerStates'; peers: PeerAvatarState[] }
  /** Wave 2 Behaviors: reset the active multiplayer mode round & scoreboard. */
  | { source: typeof STUDIO_SOURCE; type: 'resetRound' };

export type GameToStudio =
  | { source: typeof GAME_SOURCE; type: 'ready'; defaults: LevelDefaults }
  | { source: typeof GAME_SOURCE; type: 'select'; id: string | null }
  | { source: typeof GAME_SOURCE; type: 'move'; markerId: string; pos: [number, number, number] }
  /** A trigger zone dragged in the view; `pos` is the point on the ground under its centre. */
  | { source: typeof GAME_SOURCE; type: 'moveZone'; zoneId: string; pos: [number, number, number] }
  | { source: typeof GAME_SOURCE; type: 'placed'; prefab: string; pos: [number, number, number] }
  /** A drag of the transform handle: position and yaw (degrees). `done` marks the release. */
  | { source: typeof GAME_SOURCE; type: 'transform'; instanceId: string; pos: [number, number, number]; yaw: number; done: boolean; /** Uniform scale (library pieces). */ scale?: number }
  | { source: typeof GAME_SOURCE; type: 'stats'; frameMs: number; draws: number; triangles: number }
  /** World: a start picked for "play from here" (yaw in the game's own convention, radians). */
  | { source: typeof GAME_SOURCE; type: 'playFrom'; pos: [number, number, number]; yaw: number }
  /** World: a path finished drawing (no points = drawing was cancelled). */
  | { source: typeof GAME_SOURCE; type: 'pathDrawn'; kind: 'trail' | 'road' | 'river' | 'track'; points: Array<[number, number, number]>; closed: boolean }
  /** World: a path's points changed in the view (a point dragged, added or taken out). */
  | { source: typeof GAME_SOURCE; type: 'pathEdit'; pathId: string; points: Array<[number, number, number]> }
  /** World: one scatter-brush stroke of the armed piece, each copy dropped onto the ground (yaw in degrees). */
  | { source: typeof GAME_SOURCE; type: 'scattered'; prefab: string; points: Array<{ pos: [number, number, number]; yaw: number; scale: number }> }
  /** World: pieces rubbed out by one erase stroke. */
  | { source: typeof GAME_SOURCE; type: 'erased'; ids: string[] }
  /** World: one sculpt stroke; new surface heights by grid point (null = back to the level's own ground), and the level's ground found under them. */
  /** How each graded road came out (World view), for the path panel. */
  | { source: typeof GAME_SOURCE; type: 'graded'; paths: Record<string, { rcls: string; steepBefore: number; steepAfter: number; maxFill: number; maxCut: number }> }
  | { source: typeof GAME_SOURCE; type: 'sculpted'; tool: 'raise' | 'lower' | 'smooth' | 'flatten'; set: Record<string, number | null>; ground: Record<string, number> }
  /** Play: a level rule fired (the rule player's play log). */
  | { source: typeof GAME_SOURCE; type: 'rule'; ruleId: string; sentence: string }
  /** Play: the level's rules ended it. `next` is the level a win goes on to. */
  | { source: typeof GAME_SOURCE; type: 'levelEnd'; result: 'won' | 'lost'; next?: string }
  /** Wave 1 Vibe / Co-Build: live local player pose streamed up to Studio for multiplayer peer sync. */
  | { source: typeof GAME_SOURCE; type: 'playerPose'; pos: Vec3; yaw: number; action?: string }
  /** Wave 2 Behaviors: live custom game-mode scoreboard & objective HUD state. */
  | { source: typeof GAME_SOURCE; type: 'behaviorHud'; hud: BehaviorHudSnapshot | null };

export function isGameMessage(data: unknown): data is GameToStudio {
  return !!data && typeof data === 'object' && (data as any).source === GAME_SOURCE && typeof (data as any).type === 'string';
}
export function isStudioMessage(data: unknown): data is StudioToGame {
  return !!data && typeof data === 'object' && (data as any).source === STUDIO_SOURCE && typeof (data as any).type === 'string';
}

export interface LiveChannelHandlers {
  onLevel?: (level: GameLevel) => void;
  onLiveOp?: (op: Op, seq: number, authorName?: string) => void;
  onPeerStates?: (peers: PeerAvatarState[]) => void;
  onResetRound?: () => void;
}

/**
 * Subscribe a running Playkit game window to zero-reload Studio Vibe ops & multiplayer peer states.
 * Safe no-op outside a Studio iframe; returns an unsubscribe cleanup function.
 */
export function attachStudioLiveChannel(handlers: LiveChannelHandlers): () => void {
  if (typeof window === 'undefined' || window.parent === window) return () => {};
  const onMessage = (e: MessageEvent) => {
    if (e.source !== window.parent || !isStudioMessage(e.data)) return;
    if (e.data.type === 'level') handlers.onLevel?.(e.data.level);
    else if (e.data.type === 'applyLiveOp') handlers.onLiveOp?.(e.data.op, e.data.seq, e.data.authorName);
    else if (e.data.type === 'peerStates') handlers.onPeerStates?.(e.data.peers);
    else if (e.data.type === 'resetRound') handlers.onResetRound?.();
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}

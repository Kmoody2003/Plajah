// Game Project: the one document every Plajah game is made from (docs/game-studio-unified-plan.md §3).
// First-party games and creator games use the same file. Everything is objects with parameters, never
// a baked mesh, so whatever Aria or a template made stays editable by hand.
//
// Phase 0 shape: a level points at a level module (the game's own builder, e.g. Rift Realm's Shrine
// Arena) and holds the author's gameplay data on top of it: markers, zones, look, rules. A marker kind
// the project leaves empty falls back to the module's defaults; once the author has any marker of a
// kind, the project's list is the truth for that kind. Later phases add instances, terrain and splines
// so the module itself becomes hand-editable pieces.

import type { GameStory } from './story/schema';
import type { RoadClass } from '../civil/grade';

export const GAME_PROJECT_KIND = 'plajah.game';
export const GAME_PROJECT_VERSION = 1;

export type Vec3 = [number, number, number];

/** Genre templates (plan §5.2). Each one bundles behaviours, rules, a camera and a HUD. */
export type TemplateId = 'arena-shooter' | 'racer' | 'fighter' | 'platformer' | 'adventure' | 'picture-walk' | 'party';

export type MarkerKind = 'spawn' | 'enemySpot' | 'controlPoint' | 'pickup' | 'camera';
export const MARKER_KINDS: MarkerKind[] = ['spawn', 'enemySpot', 'controlPoint', 'pickup', 'camera'];

export interface Marker {
  id: string;
  kind: MarkerKind;
  name?: string;
  /** Spawns: which side starts here. */
  team?: 'a' | 'b';
  pos: Vec3;
  /** Facing, radians, around +Y. */
  yaw?: number;
  /** Control points and pickups: capture/collect radius in metres. */
  radius?: number;
}

export type ZoneKind = 'hazardBelow' | 'trigger';
export interface Zone {
  id: string;
  kind: ZoneKind;
  name?: string;
  /** hazardBelow: falling under this height hurts. */
  y?: number;
  /** trigger: an axis-aligned box. */
  box?: { center: Vec3; size: Vec3 };
}

/** What a drawn line is: a walking trail, a paved road, a river, or a race track (Kith Kart's course). */
export type PathKind = 'trail' | 'road' | 'river' | 'track';
/** What a trail, road or track is made of (a river is always water). */
export type PathSurface = 'dirt' | 'gravel' | 'paving' | 'asphalt' | 'planks' | 'marble' | 'snow' | 'obsidian';
export const PATH_SURFACES: PathSurface[] = ['dirt', 'gravel', 'paving', 'asphalt', 'planks', 'marble', 'snow', 'obsidian'];
export const PATH_KINDS: PathKind[] = ['trail', 'road', 'river', 'track'];
/** A path drawn in the World view: control points the line passes through (a smooth curve), a width in metres,
 *  and whether it loops back to its start (a circuit). */
export interface LevelPath {
  id: string;
  name?: string;
  kind: PathKind;
  points: Vec3[];
  width: number;
  closed: boolean;
  /** What it's made of; omitted = the kind's own (trail dirt, road paving, track asphalt). */
  surface?: PathSurface;
  /** Its civil-engineering class (max grade, cut and fill, shoulders); omitted = the kind's own (trail lane,
   *  road country road, track circuit). Rivers aren't graded. */
  roadClass?: RoadClass;
  /** Grade it to code: true or false overrides the level's setting; omitted = follow the level. */
  grade?: boolean;
}

/** A placed prefab (prop kit piece, Plajah 3D model). Phase 1 makes these editable in the World room. */
export interface Instance {
  id: string;
  prefab: string;
  pos: Vec3;
  /** Euler degrees, XYZ. */
  rot: Vec3;
  scale: Vec3;
  params?: Record<string, ParamValue>;
}

export type WeatherKind = 'clear' | 'rain' | 'snow' | 'storm' | 'neon-mist';
export const WEATHER_KINDS: WeatherKind[] = ['clear', 'rain', 'snow', 'storm', 'neon-mist'];

export interface Look {
  /** Tone-mapping exposure. */
  exposure?: number;
  /** Camera far plane in metres. */
  far?: number;
  /** Named mood preset (plan §4 Look room / Playkit STAGE_VISUAL_PRESETS). */
  preset?: string;
  /** Sky/atmosphere preset id. */
  skyPreset?: string;
  /** Live weather condition. */
  weather?: WeatherKind;
  /** Atmospheric fog density (0..1). */
  fogDensity?: number;
  /** Sun elevation in degrees (-90..90). */
  sunElevation?: number;
  /** Optional Chora/Pulse soundtrack vibe prompt. */
  musicPrompt?: string;
}

/** Live level physics tuning (Wave 1 Vibe mode + Pro Look/World). */
export interface LevelPhysics {
  /** Vertical gravity in m/s² (Earth -9.81, lunar -1.62). */
  gravity?: number;
  /** Simulation time scale multiplier (0.05..5.0). */
  timeScale?: number;
  /** Player movement speed multiplier (0.1..10.0). */
  playerSpeedMult?: number;
  /** Player jump impulse multiplier (0.1..10.0). */
  jumpMult?: number;
  /** Surface bounce restitution factor (0..2.0). */
  bounciness?: number;
}

export const DEFAULT_PHYSICS: Required<LevelPhysics> = {
  gravity: -9.81,
  timeScale: 1,
  playerSpeedMult: 1,
  jumpMult: 1,
  bounciness: 0,
};

export type BehaviorHook = 'onTick' | 'onSpawn' | 'onInteract' | 'onHit' | 'onChat';
export const BEHAVIOR_HOOKS: BehaviorHook[] = ['onTick', 'onSpawn', 'onInteract', 'onHit', 'onChat'];

/** Deterministic multiplayer-safe game mode kernels compiled by BehaviorSandbox (Wave 2). */
export type BehaviorModeKind =
  | 'king-of-the-hill'
  | 'floor-is-lava'
  | 'tag'
  | 'jump-pad-chaos'
  | 'coin-rush'
  | 'custom-pipeline';
export const BEHAVIOR_MODES: BehaviorModeKind[] = [
  'king-of-the-hill',
  'floor-is-lava',
  'tag',
  'jump-pad-chaos',
  'coin-rush',
  'custom-pipeline',
];

/** Safe declarative trigger/action step for custom-pipeline behaviors (zero eval, deterministic). */
export interface BehaviorStep {
  id: string;
  trigger: 'onStart' | 'everySeconds' | 'onPlayerNear' | 'onPlayerBelowY' | 'onScoreReached';
  /** Trigger params (intervalSec, center, radius, y, score). */
  intervalSec?: number;
  center?: Vec3;
  radius?: number;
  y?: number;
  score?: number;
  action: 'awardScore' | 'setPhysics' | 'setLook' | 'spawnPrefab' | 'applyImpulse' | 'toast' | 'declareWinner';
  /** Action params. */
  points?: number;
  prefab?: string;
  pos?: Vec3;
  impulse?: Vec3;
  physics?: LevelPhysics;
  look?: Look;
  message?: string;
}

/**
 * Constrained multiplayer-safe Vibe behavior (Wave 2).
 * Runs inside `BehaviorSandbox` with hard CPU budget (<= 2 ms/tick), entity pool cap (128),
 * deterministic seeded PRNG, and zero DOM/network/eval access.
 */
export interface ScriptBehavior {
  id: string;
  name: string;
  enabled: boolean;
  /** Prompt / human summary describing what this behavior does. */
  summary: string;
  /** Built-in deterministic multiplayer mode kernel or 'custom-pipeline'. */
  mode: BehaviorModeKind;
  /** Optional readable pseudocode/source audited by BehaviorSandbox (never eval'd directly). */
  code: string;
  hooks: BehaviorHook[];
  params?: Record<string, ParamValue>;
  /** Optional declarative pipeline steps (used when mode === 'custom-pipeline' or as bonus hooks). */
  steps?: BehaviorStep[];
}

export type ParamValue = number | string | boolean | Vec3;

// ── Rules: game logic as data, shown as sentences (plan §5.1). Phase 2 runs them; Phase 0 fixes the shape. ──
export interface RuleWhen { event: string; [k: string]: ParamValue | undefined }
export interface RuleCond { var: string; op: '==' | '!=' | '<' | '<=' | '>' | '>='; value: ParamValue }
export interface RuleAction { action: string; [k: string]: ParamValue | undefined }
export interface Rule { id: string; enabled: boolean; when: RuleWhen; if: RuleCond[]; do: RuleAction[] }

export interface LevelModule {
  /** Registered module id, `<game>.<level>`, e.g. `rift-realm.shrine`. */
  id: string;
  params: Record<string, ParamValue>;
}

export interface GameLevel {
  id: string;
  name: string;
  module: LevelModule;
  markers: Marker[];
  zones: Zone[];
  instances: Instance[];
  look: Look;
  /** Live physics tuning overrides (optional; omitted = game defaults). */
  physics?: LevelPhysics;
  rules: Rule[];
  /** Sandboxed multiplayer game-mode & Vibe behaviors (Wave 2; optional: older projects have none). */
  behaviors?: ScriptBehavior[];
  /** Trails, roads, rivers and tracks drawn in the World view (optional: older projects have none). */
  paths?: LevelPath[];
  /** Ground sculpted in the World view: hills and mounds raised on the level's own ground. */
  terrain?: LevelTerrain;
  /** Grade trails, roads and tracks to civil-engineering code (services/civil/grade.ts). Omitted = on. */
  gradeRoads?: boolean;
}

/**
 * Sculpted ground. A grid of points `cell` metres apart from the world origin; `heights` holds the height of the
 * sculpted surface at each point that rises above the level's own ground (key "i,j" = x i·cell, z j·cell).
 * Points not listed are the level's ground as built.
 */
export interface LevelTerrain {
  cell: number;
  heights: Record<string, number>;
  /** The level's own ground under the sculpted points and the ring around them, as found while sculpting. */
  ground?: Record<string, number>;
}

export interface AssetRef {
  id: string;
  kind: 'texture' | 'model' | 'audio' | 'material' | 'motion';
  url: string;
  /** Rights: licence id (CC0, CC-BY-4.0, owner) and where it came from. */
  license?: string;
  source?: string;
}

export interface GameProject {
  kind: typeof GAME_PROJECT_KIND;
  version: typeof GAME_PROJECT_VERSION;
  id: string;
  name: string;
  template: TemplateId;
  /** Which playkit runtime plays it. Phase 0: an existing game shell. */
  runtime: { game: string };
  startLevel: string;
  levels: GameLevel[];
  assets: AssetRef[];
  /** Project-wide rules (per-level rules live on the level). */
  rules: Rule[];
  /** The story this game is built from (Story Intelligence breakdown, plan §7a). Saved and versioned with the project. */
  story?: GameStory;
  /** Set on a user's own copy of a user template (services/gamestudio/userTemplates.ts), e.g. "kith-kart". */
  fromTemplate?: string;
  createdAt: number;
  updatedAt: number;
}

/** What a running game reports about a level module's own defaults (before project overrides). */
export interface LevelDefaults {
  module: string;
  name: string;
  markers: Marker[];
  zones: Zone[];
  look: Look;
  physics?: LevelPhysics;
}

export function emptyLevel(id: string, name: string, moduleId: string): GameLevel {
  return { id, name, module: { id: moduleId, params: {} }, markers: [], zones: [], instances: [], look: {}, rules: [] };
}

/** Markers that take effect for a kind: the project's if it has any of that kind, else the module's. */
export function effectiveMarkers(level: GameLevel, defaults?: LevelDefaults | null): Marker[] {
  const out: Marker[] = [];
  for (const kind of MARKER_KINDS) {
    const own = level.markers.filter(m => m.kind === kind);
    out.push(...(own.length ? own : (defaults?.markers ?? []).filter(m => m.kind === kind)));
  }
  return out;
}

/** True when the project, not the module, decides this marker kind. */
export const ownsKind = (level: GameLevel, kind: MarkerKind) => level.markers.some(m => m.kind === kind);

export function effectiveZones(level: GameLevel, defaults?: LevelDefaults | null): Zone[] {
  const kinds = new Set(level.zones.map(z => z.kind));
  return [...level.zones, ...(defaults?.zones ?? []).filter(z => !kinds.has(z.kind))];
}

export const effectiveLook = (level: GameLevel, defaults?: LevelDefaults | null): Look => ({ ...(defaults?.look ?? {}), ...level.look });

export const effectivePhysics = (level: GameLevel, defaults?: LevelDefaults | null): Required<LevelPhysics> => ({
  ...DEFAULT_PHYSICS,
  ...(defaults?.physics ?? {}),
  ...(level.physics ?? {}),
});

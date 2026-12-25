// First-party game telemetry catalog — the single list of what each game reports. Dependency-free: imported by
// the server (validation + rollups), the game client (which emits are worth sending), the admin dashboard and
// the playthrough scripts (whose step ids must be listed here; tests/gameTelemetry.test.ts checks it).
//
// Adding an event: put it under the game's `events`. Only listed names are stored; anything else a game emits
// still drives its tutorial but never leaves the device. `dims` = props with a small fixed set of values the
// dashboard breaks down by; `sums` = numeric props it totals/averages. Keep names snake_case, letter first.

export interface EventSpec {
  label: string;
  dims?: Record<string, readonly string[]>;
  sums?: readonly string[];
}

export interface GameCatalog {
  /** Same ids as services/gamerNet/registry.ts PLAY_ONLY_GAMES and data/plajahGamesCatalog.ts. */
  id: string;
  title: string;
  modes?: readonly string[];
  /** Level / track / stage ids; others collapse to "other" so a doc can't grow without bound. */
  levels?: readonly string[];
  deathCauses?: readonly string[];
  tutorialSteps: readonly string[];
  tutorialLabels?: Record<string, string>;
  events: Record<string, EventSpec>;
}

/** Every game may send these (playkit/playthrough sends most of them for you). */
export const STANDARD_EVENTS: Record<string, string> = {
  session_start: 'Session started',
  session_end: 'Session ended (visible play seconds)',
  tutorial_start: 'Tutorial started',
  tutorial_step: 'Tutorial step shown / done / skipped / hinted',
  tutorial_done: 'Tutorial finished or skipped',
  level_start: 'Level / track / stage started',
  level_done: 'Level cleared',
  level_fail: 'Level failed',
  death: 'Player died / downed / KO',
  perf: 'Frame-rate sample (30 s)',
  error: 'Uncaught error',
  pause: 'Paused',
  quit: 'Quit to menu',
  setting: 'Setting changed',
  achievement: 'Achievement unlocked',
};

const RESULT = ['win', 'loss', 'draw'] as const;
const KITH_CHAR = ['rello', 'chora', 'moki', 'zippi', 'nori', 'pippa', 'bram', 'luma', 'tavi', 'fenn'] as const;

export const TELEMETRY_GAMES: readonly GameCatalog[] = [
  {
    id: 'rift-realm', title: 'VESSELBOUND',
    modes: ['campaign', 'skirmish', 'boss', 'domination', 'explore', 'waves'],
    levels: ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'ch8', 'elderwood'],
    deathCauses: ['enemy', 'boss', 'predator', 'demon', 'ent', 'lava', 'abyss', 'drown', 'thorns', 'hazard'],
    tutorialSteps: ['move', 'look', 'jump', 'glide', 'dash', 'fire', 'melee', 'surge', 'grapple', 'forage'],
    tutorialLabels: { move: 'Move', look: 'Look', jump: 'Jump + double jump', glide: 'Glide on wings', dash: 'Dash', fire: 'Fire', melee: 'Melee', surge: 'Soul Surge', grapple: 'Grapple', forage: 'Eat / forage' },
    events: {
      enemy_killed: { label: 'Rift creature killed', dims: { boss: ['true', 'false'] } },
      wild_killed: { label: 'Predator / demon / village liberated' },
      campaign_step: { label: 'Campaign step reached', sums: ['step'] },
      vessel_switch: { label: 'Vessel switched' },
      forage_eaten: { label: 'Forage eaten', dims: { kind: ['forage', 'carcass', 'drop', 'water', 'other'] } },
      bag_open: { label: 'Bag opened' },
    },
  },
  {
    id: 'era-clash-3d', title: 'Era Clash — Falling Petal',
    modes: ['story', 'scholar', 'continue'],
    levels: ['ch0', 'ch1', 'ch2', 'ch3'],
    deathCauses: ['enemy', 'boss', 'other'],
    tutorialSteps: ['move', 'punch', 'kick', 'blade', 'block', 'roll', 'combo', 'super'],
    tutorialLabels: { move: 'Move', punch: 'Punch', kick: 'Kick', blade: 'Katana', block: 'Block', roll: 'Roll', combo: 'Land a combo', super: 'Super' },
    events: {
      section_start: { label: 'Section / wave started', sums: ['section'] },
      enemy_ko: { label: 'Enemy knocked out', dims: { by: ['strike', 'throw', 'super', 'ally', 'other'] } },
      combo: { label: 'Combo landed (5+ hits)', sums: ['hits'] },
      super_used: { label: 'Super used' },
      perfect_block: { label: 'Perfect block' },
    },
  },
  {
    id: 'era-clash-2d', title: 'Era Clash',
    modes: ['cpu', 'versus', 'online', 'campaign'],
    tutorialSteps: ['move', 'jump', 'punch', 'kick', 'block', 'dash', 'special', 'ko'],
    tutorialLabels: { move: 'Move', jump: 'Jump', punch: 'Punch', kick: 'Kick', block: 'Block', dash: 'Dash', special: 'Special', ko: 'Win a round' },
    events: {
      fighter_pick: { label: 'Fighter picked' },
      round_end: { label: 'Round ended', dims: { result: RESULT, how: ['ko', 'time'] } },
      match_end: { label: 'Match ended', dims: { result: RESULT, mode: ['cpu', 'versus', 'online'] }, sums: ['rounds'] },
      combo: { label: 'Combo landed (3+ hits)', sums: ['hits'] },
      brutality: { label: 'Brutality finisher' },
      chapter_end: { label: 'Tales chapter ended', dims: { result: RESULT } },
    },
  },
  {
    id: 'apex-elohim', title: 'Plajah Motorsport Apex',
    modes: ['free_roam', 'race', 'festival', 'online', 'showroom'],
    levels: ['free', 'ironport_grand_circuit', 'ironworks_industrial_circuit', 'harbor_district_circuit', 'civic_riverfront_circuit', 'great_lakes_cliff_raceway', 'superior_range_circuit', 'escarpment_circuit', 'pinewood_rally_stage', 'riverwalk_arts_short_course', 'lumina_night_street_circuit', 'lumina_bay_bridge_loop', 'belle_isle_street_circuit', 'belle_isle_heritage_course', 'vintners_vale_circuit', 'strait_point_circuit', 'fjordgate_ring'],
    tutorialSteps: ['throttle', 'steer', 'brake', 'handbrake', 'camera', 'reset', 'map', 'event'],
    tutorialLabels: { throttle: 'Throttle', steer: 'Steer', brake: 'Brake / reverse', handbrake: 'Handbrake drift', camera: 'Change camera', reset: 'Reset car', map: 'Open the map', event: 'Start an event' },
    events: {
      race_start: { label: 'Race / event started' },
      race_finish: { label: 'Race finished', dims: { pos: ['p1', 'p2', 'p3', 'p4_8', 'p9_up', 'dnf'] }, sums: ['ms', 'laps'] },
      lap: { label: 'Lap completed', sums: ['ms'] },
      map_open: { label: 'World map opened' },
      drive_km: { label: 'Distance driven (km, per 5 min)', sums: ['km'] },
      car_reset: { label: 'Car reset' },
    },
  },
  {
    id: 'firstlight', title: 'Project Firstlight',
    modes: ['guided', 'practice'],
    tutorialSteps: ['objective', 'snap', 'move', 'read', 'throw', 'next', 'first_down'],
    tutorialLabels: { objective: 'Objective', snap: 'Snap the ball', move: 'Move in the pocket', read: 'Pick a receiver', throw: 'Throw', next: 'Next down', first_down: 'Move the chains' },
    events: {
      snap: { label: 'Ball snapped' },
      pass: { label: 'Pass thrown', dims: { target: ['left', 'middle', 'right'], result: ['catch', 'incomplete', 'breakup', 'intercepted', 'sack'] }, sums: ['yards', 'pocket_ms'] },
      first_down: { label: 'First down' },
      touchdown: { label: 'Touchdown' },
      sack: { label: 'Sacked' },
      drive_end: { label: 'Drive ended', dims: { result: ['touchdown', 'turnover', 'field_goal', 'other'] }, sums: ['plays', 'yards'] },
      game_over: { label: 'Game over', dims: { result: RESULT } },
    },
  },
  // ── Kith Party (components/kithParty) — ids are kith-<GameId> ──
  {
    id: 'kith-circuit', title: 'Kith Circuit', modes: ['solo', 'cup', 'versus'],
    tutorialSteps: ['gas', 'steer', 'drift', 'item', 'lap'],
    tutorialLabels: { gas: 'Gas', steer: 'Steer', drift: 'Drift boost', item: 'Use an item', lap: 'Finish a lap' },
    events: {
      race_finish: { label: 'Race finished', dims: { place: ['p1', 'p2', 'p3', 'p4', 'p5_up'], kith: KITH_CHAR }, sums: ['sec'] },
      lap: { label: 'Lap' },
      voca_boost: { label: 'Voca word boost', dims: { correct: ['true', 'false'] } },
      fall: { label: 'Fell off track' },
    },
  },
  {
    id: 'kith-crystals', title: 'Kith Crystals', modes: ['solo', 'cup', 'versus'],
    tutorialSteps: ['move', 'dash', 'collect', 'bumper'],
    events: { match_end: { label: 'Match ended', dims: { place: ['p1', 'p2', 'p3', 'p4'] }, sums: ['crystals'] } },
  },
  {
    id: 'kith-rhythm', title: 'Kith Rhythm', modes: ['solo', 'cup', 'versus'],
    tutorialSteps: ['hit', 'perfect', 'combo'],
    events: { song_end: { label: 'Song finished', dims: { place: ['p1', 'p2', 'p3', 'p4'] }, sums: ['best_combo', 'perfects', 'misses'] } },
  },
  {
    id: 'kith-tennis', title: 'Kith Tennis', modes: ['solo', 'cup', 'versus'],
    tutorialSteps: ['move', 'serve', 'rally', 'shots', 'point'],
    events: {
      point: { label: 'Point won', dims: { how: ['ace', 'winner', 'out', 'net', 'fault', 'other'] } },
      match_end: { label: 'Match ended', dims: { result: RESULT }, sums: ['longest_rally', 'aces'] },
    },
  },
  {
    id: 'kith-kombat', title: 'Kith Kombat', modes: ['solo', 'versus'],
    tutorialSteps: ['drive', 'drift', 'item', 'hit'],
    events: {
      ko: { label: 'Knock-out', dims: { by_player: ['true', 'false'] } },
      match_end: { label: 'Match ended', dims: { place: ['p1', 'p2', 'p3', 'p4', 'p5_up'] }, sums: ['kos', 'sec'] },
    },
  },
  {
    id: 'kith-quest', title: 'Kith Quest', modes: ['story'],
    levels: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 's12'],
    deathCauses: ['hurt', 'pit', 'boss', 'hazard'],
    tutorialSteps: ['move', 'jump', 'double_jump', 'lash', 'dash', 'motes'],
    tutorialLabels: { move: 'Run', jump: 'Jump', double_jump: 'Double jump', lash: 'Vine lash', dash: 'Dash', motes: 'Collect motes' },
    events: {
      checkpoint: { label: 'Checkpoint reached' },
      seed: { label: 'Star Seed found' },
      boss_down: { label: 'Boss defeated' },
      game_over: { label: 'Game over' },
    },
  },
];

const BY_ID = new Map(TELEMETRY_GAMES.map(g => [g.id, g]));
export const catalogFor = (id: unknown): GameCatalog | null => (typeof id === 'string' && BY_ID.get(id)) || null;

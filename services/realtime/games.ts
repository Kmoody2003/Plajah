// Realtime game registry, shared by the API (routes/gamerRealtime.ts: queue, tickets, settle) and the
// realtime server (services/realtime/server.ts: tick rate, seats, referee). Turn-based games live in
// services/gamerNet/registry.ts; nothing here is refereed move by move.

import { PlacingReferee, DuelReferee, OpenWorldReferee, RaceReferee, type Referee } from './referee';

import { NET_PROFILES, type CombatRules, type NetProfile } from './profiles';
import type { GuardRules } from './guard';

export type RoomMeta = Record<string, string | number | boolean>;

/** Keep up to 8 short flat metadata keys (e.g. circuitId, region) so rooms and tickets stay tiny. */
export function cleanMeta(raw: unknown): RoomMeta | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: RoomMeta = {};
  let n = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (n >= 8 || k.length === 0 || k.length > 24 || !/^[A-Za-z0-9_.-]+$/.test(k)) continue;
    if (typeof v === 'string') {
      const sv = v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 64);
      if (sv) { out[k] = sv; n++; }
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[k] = Math.round(v * 1000) / 1000; n++;
    } else if (typeof v === 'boolean') {
      out[k] = v; n++;
    }
  }
  return n > 0 ? out : undefined;
}

export interface RealtimeGameDef {
  id: string;
  title: string;
  /** Server tick (state broadcast) rate, clamped 5–60 Hz. */
  tickHz: number;
  minPlayers: number;
  maxPlayers: number;
  /** Lobby → GO countdown once everyone is ready. */
  countdownMs: number;
  /** A dropped player may reconnect within this window before they forfeit (DNF). */
  reconnectGraceMs: number;
  /** Optional interest radius (metres): only states within it are sent to a player. 0 = everyone sees everyone. */
  interestRadius: number;
  /** Largest JSON state a client may send per update. */
  maxStateBytes: number;
  /** Drop-in/drop-out persistent shard: players may join after the room is running and seats free on leave. */
  dropIn?: boolean;
  /** Live Game Studio co-building mode: sequenced Op log, late-join project snapshot, and host/builder/player roles. */
  coBuild?: boolean;
  /** Peer relay: `{t:'relay', d}` is forwarded at once to the other seats (WebRTC signalling, and the input path when a direct link fails). */
  relay?: boolean;
  /** Netcode tuning (profiles.ts): distance bands and byte budget here, motion smoothing on the client. */
  net?: NetProfile;
  /** Server-checked shooting. Health lives on the server; a client can only ask to fire. */
  combat?: CombatRules;
  /** Is there a wall between a shot and what it hit? Without it shots pass through the world. */
  shotBlocked?(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, meta?: RoomMeta): boolean;
  /** Refuse impossible movement (guard.ts). Leave out when the game teleports players itself. */
  guard?: GuardRules;
  /** Server-authoritative result hook for this game. */
  referee(meta?: RoomMeta): Referee;
}

export const APEX_RACE = 'apex-race';
export const APEX_WORLD = 'apex-world';
export const STUDIO_VIBE = 'studio-vibe';
export const ERA_CLASH = 'era-clash';
export const KITH_PARTY = 'kith-party';
export const POOL_TABLE = 'pool-table';

/** Per-circuit plausibility caps (laps/s) so longer Ironport tracks aren't checked against the 4.2 km street circuit. */
const APEX_CIRCUIT_PACE: Readonly<Record<string, { laps: number; maxProgressPerSec: number }>> = {
  ironport_grand_circuit: { laps: 3, maxProgressPerSec: 0.05 },
  ironworks_industrial_circuit: { laps: 3, maxProgressPerSec: 0.045 },
  harbor_district_circuit: { laps: 3, maxProgressPerSec: 0.045 },
  civic_riverfront_circuit: { laps: 3, maxProgressPerSec: 0.045 },
  belle_isle_street_circuit: { laps: 3, maxProgressPerSec: 0.05 },
  vintners_vale_circuit: { laps: 3, maxProgressPerSec: 0.045 },
  strait_point_circuit: { laps: 3, maxProgressPerSec: 0.045 },
  fjordgate_ring: { laps: 2, maxProgressPerSec: 0.03 },
  great_lakes_cliff_raceway: { laps: 3, maxProgressPerSec: 0.03 },
  escarpment_circuit: { laps: 3, maxProgressPerSec: 0.03 },
  pinewood_rally_stage: { laps: 3, maxProgressPerSec: 0.03 },
  superior_range_circuit: { laps: 2, maxProgressPerSec: 0.02 },
};

const apexRace: RealtimeGameDef = {
  id: APEX_RACE,
  title: 'Plajah Motorsport Apex · Circuit Race',
  tickHz: NET_PROFILES.racer.tickHz,
  net: NET_PROFILES.racer,
  minPlayers: 2,
  maxPlayers: 12,
  countdownMs: 4000,
  reconnectGraceMs: 20_000,
  interestRadius: 0,
  maxStateBytes: 600,
  // Default Ironport Grand Circuit (~4.2 km, 3 laps). Longer circuits use tighter laps/s caps via room meta.
  referee: (meta) => {
    const cid = typeof meta?.circuitId === 'string' ? meta.circuitId : 'ironport_grand_circuit';
    const pace = APEX_CIRCUIT_PACE[cid] ?? APEX_CIRCUIT_PACE.ironport_grand_circuit;
    return new RaceReferee({ laps: pace.laps, maxProgressPerSec: pace.maxProgressPerSec, maxSpeedMps: 140, finishGraceMs: 45_000, maxRaceMs: 20 * 60_000 });
  },
};

// Forza Horizon-style persistent open-world shard: up to 32 simultaneous drivers on the 150 km² Ironport map,
// with 950 m spatial interest-radius filtering so bandwidth stays tiny regardless of total region population!
const apexWorld: RealtimeGameDef = {
  id: APEX_WORLD,
  title: 'Plajah Motorsport Apex · Ironport Open World',
  tickHz: 30,
  // An open world at racing speed: racer motion, crowd-style bands. A car 300 m off needs few updates to look right.
  net: { ...NET_PROFILES.racer, bands: [{ within: 150, every: 1 }, { within: 400, every: 3 }, { within: 950, every: 8 }], bytesPerSec: 24_000 },
  minPlayers: 1,
  maxPlayers: 32,
  countdownMs: 0,
  reconnectGraceMs: 30_000,
  interestRadius: 950,
  maxStateBytes: 640,
  dropIn: true,
  // Racer one minute, on foot the next: each way of getting about has its own top speed (`by` in the player's state).
  // Doors, fast travel and respawns move a player at once, so one jump every 2.5 s is accepted.
  guard: {
    maxSpeedMps: 140, maxFallMps: 90, jumpEveryMs: 2500,
    modes: { drive: { maxSpeedMps: 140, maxFallMps: 90 }, foot: { maxSpeedMps: 13, maxFallMps: 60 }, ride: { maxSpeedMps: 50, maxFallMps: 60 }, air: { maxSpeedMps: 130, maxFallMps: 90 } },
  },
  referee: () => new OpenWorldReferee(),
};

// Game Studio Wave 1 live multiplayer co-build room: drop-in up to 16 builders/testers with sequenced Ops
// and late-join project snapshot so sharing a link drops friends straight into the live edited world.
const studioVibe: RealtimeGameDef = {
  id: STUDIO_VIBE,
  title: 'Plajah Game Studio · Live Co-Build',
  tickHz: 20,
  minPlayers: 1,
  maxPlayers: 16,
  countdownMs: 0,
  reconnectGraceMs: 30_000,
  interestRadius: 0,
  maxStateBytes: 512,
  dropIn: true,
  coBuild: true,
  referee: () => new OpenWorldReferee(),
};

// Era Clash online duels: the fight runs peer to peer with rollback; the room signals WebRTC, relays inputs if the direct link fails,
// and settles the result when both fighters report the same winner.
const eraClash: RealtimeGameDef = {
  id: ERA_CLASH,
  title: 'Era Clash · Online Duel',
  tickHz: 30,
  minPlayers: 2,
  maxPlayers: 2,
  countdownMs: 0,
  reconnectGraceMs: 15_000,
  interestRadius: 0,
  maxStateBytes: 64,
  relay: true,
  referee: () => new DuelReferee(),
};

/** Kith Party online: 2–4 players, each device runs the match with rollback; the room relays inputs and settles on an agreed order. */
const kithParty: RealtimeGameDef = {
  id: KITH_PARTY,
  title: 'Kith Party · Online',
  tickHz: 30,
  minPlayers: 2,
  maxPlayers: 4,
  countdownMs: 0,
  reconnectGraceMs: 15_000,
  interestRadius: 0,
  maxStateBytes: 64,
  relay: true,
  referee: () => new PlacingReferee(),
};

/** Pool: shows each player the other's cue while they line up. Nothing here counts; the match itself is refereed shot by shot on /api/gamer/match.
 *  Seats come from that match (LIVE_TABLES, routes/gamerRealtime.ts), so it is never queued for on its own. */
const poolTable: RealtimeGameDef = {
  id: POOL_TABLE,
  title: 'Pool · Live table',
  tickHz: 15,
  minPlayers: 1,
  maxPlayers: 2,
  countdownMs: 0,
  reconnectGraceMs: 30_000,
  interestRadius: 0,
  maxStateBytes: 256,
  dropIn: true,
  relay: true,
  referee: () => new OpenWorldReferee(),
};
/** Refereed games (services/gamerNet) that also have a live room for what happens between moves: game id → room. */
export const LIVE_TABLES: Readonly<Record<string, string>> = { pool8: POOL_TABLE, pool9: POOL_TABLE };

export const REALTIME_GAMES: Readonly<Record<string, RealtimeGameDef>> = {
  [kithParty.id]: kithParty,
  [eraClash.id]: eraClash,
  [apexRace.id]: apexRace,
  [apexWorld.id]: apexWorld,
  [studioVibe.id]: studioVibe,
};
// Backwards-compatible alias while production plajah-api (master) still issues pre-rename 'fh-race' tickets.
// Preserves id: 'fh-race' so posted RoomResult.game matches the stored match doc on older API revisions.
/** Rooms reached only through a refereed match: known to the server, but not offered in any list or queue. */
const TABLES: Readonly<Record<string, RealtimeGameDef>> = { [poolTable.id]: poolTable };
export const liveTable = (id: unknown): RealtimeGameDef | null => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(TABLES, id) ? TABLES[id] : null);
const LEGACY_ALIASES: Readonly<Record<string, RealtimeGameDef>> = {
  'fh-race': { ...apexRace, id: 'fh-race' },
};
export const realtimeGame = (id: unknown): RealtimeGameDef | null => {
  if (typeof id !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(REALTIME_GAMES, id)) return REALTIME_GAMES[id];
  if (Object.prototype.hasOwnProperty.call(LEGACY_ALIASES, id)) return LEGACY_ALIASES[id];
  return null;
};

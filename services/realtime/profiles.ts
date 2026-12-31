// Netcode tuning per kind of game. A game picks the profile nearest to how it plays and inherits the rest:
//
//   shooter   60 updates a second, hits checked on the server against where targets were on the shooter's screen
//   racer     30 a second, cars drawn where they are now (needed for door-to-door racing)
//   mmo       big crowds: near players update fast, far ones slowly, with a byte budget per player
//   casual    party, table and building games
//
// Shared by the server (services/realtime/room.ts) and clients (playkit/net), so both ends always agree.

import type { MotionTuning } from '../../playkit/net/remoteMotion';

export type NetProfileId = 'shooter' | 'racer' | 'mmo' | 'casual';

export interface CombatRules {
  /** Player body: an upright capsule standing on (x, y, z). */
  radius: number; height: number;
  maxHp: number;
  /** Furthest back the server will rewind for a shot: the shooter's view delay plus their upload time (450 suits most
   *  games, 600 is the most kept). Past it the shooter has to lead the target. */
  maxRewindMs: number;
  weapons: Record<string, { damage: number; headshot: number; range: number; cooldownMs: number }>;
  respawnMs: number;
}

export interface NetProfile {
  id: NetProfileId;
  tickHz: number;
  /** How often a client reports its own player. */
  sendHz: number;
  motion: MotionTuning;
  /** Distance bands: a player inside `within` metres is sent every `every`-th tick. Beyond the last band: not sent. Empty = everyone, every tick. */
  bands: ReadonlyArray<{ within: number; every: number }>;
  /** Most state bytes one player receives per second; the nearest and longest-waiting go first. 0 = no limit. */
  bytesPerSec: number;
}

/** People in a game whose world is tuned for vehicles: they stop and turn on the spot, so they are drawn a moment late
 *  between two known places rather than predicted. */
export const ON_FOOT_MOTION: MotionTuning = { mode: 'interp', minDelayMs: 50, maxDelayMs: 320, cover: 0.9, maxExtrapolateMs: 150, correctionMs: 80, snapDistance: 8 };

export const NET_PROFILES: Readonly<Record<NetProfileId, NetProfile>> = {
  shooter: {
    id: 'shooter', tickHz: 60, sendHz: 60, bands: [], bytesPerSec: 0,
    motion: { mode: 'interp', minDelayMs: 34, maxDelayMs: 320, cover: 0.88, maxExtrapolateMs: 100, correctionMs: 60, snapDistance: 6 },
  },
  racer: {
    id: 'racer', tickHz: 30, sendHz: 30, bands: [], bytesPerSec: 0,
    motion: { mode: 'predict', minDelayMs: 0, maxDelayMs: 0, cover: 0, maxExtrapolateMs: 350, correctionMs: 110, snapDistance: 40 },
  },
  mmo: {
    id: 'mmo', tickHz: 20, sendHz: 20,
    bands: [{ within: 40, every: 1 }, { within: 120, every: 3 }, { within: 300, every: 8 }], bytesPerSec: 24_000,
    motion: { mode: 'interp', minDelayMs: 60, maxDelayMs: 450, cover: 0.95, maxExtrapolateMs: 250, correctionMs: 120, snapDistance: 25 },
  },
  casual: {
    id: 'casual', tickHz: 20, sendHz: 20, bands: [], bytesPerSec: 0,
    motion: { mode: 'interp', minDelayMs: 60, maxDelayMs: 300, cover: 0.95, maxExtrapolateMs: 150, correctionMs: 100, snapDistance: 10 },
  },
};

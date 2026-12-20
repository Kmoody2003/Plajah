// Pulse 8.3's records: real songs that air between generative songs (spec §8, the 40 % real share).
//
// They are the channel's render windows too. While a record plays, the next generative song prints
// ahead at Studio quality (services/fast/pulseBroadcast.ts), so the channel never has to render live
// faster than it plays. If a print still falls behind, a record is the breather that covers it.
//
// The first records are Plajah's own game soundtracks, heard on Pulse before the games release them:
// a Plajah Chora exclusive. Tempo, energy and length were measured from the audio
// (scripts/pulse/analyseRepertoire.mjs → repertoireGames.ts).
//
// Pure: no DOM, no Firebase. The server's remix and vote routes run the same schedule.

import { GAME_RECORDS } from './repertoireGames';

export type RecordSource = 'apex' | 'vesselbound' | 'chora';

export interface PulseRecord {
  id: string;
  title: string;
  /** Who the record is credited to on screen. */
  artist: string;
  source: RecordSource;
  /** The game it comes from, for "you just heard … from Apex" ('' for Chora uploads). */
  game: string;
  /** Same-origin URL of the audio. */
  url: string;
  /** Whole file length in seconds. */
  durationSec: number;
  bpm: number;
  /** 0..1, on the same scale as the booth's target energy. */
  energy: number;
  /** A game song not released anywhere else yet. */
  exclusive: boolean;
  /** Takes of one song share a family; two of them never air in the same hour. */
  family: string;
}

/** Real songs and the generative tracks around them hand over with this much overlap (seconds). */
export const RECORD_FADE_SEC = 6;
/** Records shorter than this make a poor render window; longer ones are faded out at this length. */
export const RECORD_MIN_SEC = 100;
export const RECORD_MAX_SEC = 300;
/** Target share of each hour on records (Kenne, 2026-12-02: 40 % real, 60 % generative). */
export const RECORD_SHARE = 0.4;

export function allRecords(): PulseRecord[] {
  return GAME_RECORDS;
}

/** The length a record airs for: the whole song, capped so one song never eats the hour. */
export function recordAirSec(r: PulseRecord): number {
  return Math.min(RECORD_MAX_SEC, r.durationSec);
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** How well a record's tempo sits in a band, counting half and double time (0 = far off, 1 = in). */
export function tempoFit(bpm: number, lo: number, hi: number): number {
  let best = Infinity;
  for (const b of [bpm, bpm * 2, bpm / 2]) {
    const gap = b < lo ? (lo - b) / lo : b > hi ? (b - hi) / hi : 0;
    best = Math.min(best, gap);
  }
  return Math.max(0, 1 - best / 0.12);
}

/**
 * The record for one slot. Every record in the pool gets a turn before any comes back: the pool is
 * walked in a per-day shuffled order from a point that moves with each slot of the day, and the first
 * record that fits the hour's tempo band and the booth's energy here is taken.
 */
export function pickRecord(opts: {
  pool: PulseRecord[];
  dateKey: string;
  /** Slot number across the day (hour * 16 + record slot in the hour), so neighbours differ. */
  daySlot: number;
  bpmBand: [number, number];
  targetEnergy: number;
  /** Records (ids) and song families already in this hour. */
  avoid: Set<string>;
  /** Longest airtime that still fits. */
  maxSec: number;
}): PulseRecord | null {
  const pool = opts.pool.filter((r) => !opts.avoid.has(r.id) && !opts.avoid.has(r.family) && recordAirSec(r) >= RECORD_MIN_SEC && recordAirSec(r) <= opts.maxSec);
  if (!pool.length) return null;
  const order = [...pool].sort((a, b) => fnv1a(`${opts.dateKey}:${a.id}`) - fnv1a(`${opts.dateKey}:${b.id}`));
  // Step by a number coprime with most pool sizes so the walk spreads over the whole catalogue.
  const start = (opts.daySlot * 7) % order.length;
  let best: { r: PulseRecord; score: number } | null = null;
  for (let i = 0; i < order.length; i++) {
    const r = order[(start + i) % order.length];
    // Energy leads: records hand over with a fade, not a beatmatch, and the measured tempos are unsure
    // (half or double time), so tempo only tips the choice.
    const fit = (1 - Math.min(1, Math.abs(r.energy - opts.targetEnergy) / 0.45)) * (0.55 + 0.45 * tempoFit(r.bpm, opts.bpmBand[0], opts.bpmBand[1]));
    // The first good fit in rotation order wins; otherwise the best fit seen.
    if (fit >= 0.55) return r;
    if (!best || fit > best.score) best = { r, score: fit };
  }
  return best && best.score > 0.15 ? best.r : null;
}

/** On-screen credit and the host's fact-only line (onair/policy checkLine rules: facts given, nothing invented). */
export function recordCredit(r: PulseRecord): { title: string; byline: string; badge: string | null } {
  return {
    title: r.title,
    byline: r.game ? `from ${r.game}` : r.artist,
    badge: r.exclusive ? 'Plajah Chora exclusive' : null,
  };
}

export function recordHostLine(r: PulseRecord, when: 'up-next' | 'just-heard', host: string): string {
  if (r.exclusive && r.game) {
    return when === 'up-next'
      ? `${host}: A Plajah Chora exclusive, before the game is out. This is "${r.title}" from ${r.game}.`
      : `${host}: That was "${r.title}" from ${r.game}, a Plajah Chora exclusive. You heard it here first.`;
  }
  return when === 'up-next' ? `${host}: Up next, "${r.title}" by ${r.artist}.` : `${host}: That was "${r.title}" by ${r.artist}.`;
}

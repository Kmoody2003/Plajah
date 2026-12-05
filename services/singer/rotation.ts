// Vesper's rotation on 8.9 Blue Lantern. Pure and deterministic (no imports from the jazz planner),
// so the hour planner (services/jazz/plan.ts), every screen and the render worker agree.
//
// A RENDITION is one song, in one style, sung by one of her voices over one tune frame (key, tempo,
// chart, sections). It lives for one broadcast week: the frame seed comes from the week, so next
// week the same song is a new rendition. Within the week the same rendition airs many times, each
// time with a new band (the planner swaps the band seed), so one render serves every airing.
//
// HEAVY ROTATION (for now, until the daily writing and render runs are going): she sings once every
// half hour, in the first stop that has a sung version, cycling through the approved songs with
// Lantern Low, her first song, weighted double.

import { DEFAULT_VERSIONS, songsOnAir, type SongDoc, type SongVersion } from './songBank';
import { voiceFor, type VoiceId } from './voices';

export const HEAVY_ROTATION = true;
/** Lantern Low opened her catalogue; it gets two turns in every cycle. */
export const FIRST_SONG_ID = 'vs-lantern-low';
/** Styles with a sung (words) version; scat and hum versions join when the rendition pool runs. */
const HEAVY_MODES: SongVersion['mode'][] = ['words'];
/** Broadcast weeks start Monday 00:00 UTC (epoch hour 0 was a Thursday, so shift by 3 days). */
const WEEK_SHIFT_H = 72;

export const broadcastWeek = (hour: number) => Math.floor((hour + WEEK_SHIFT_H) / 168);

function h32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface VocalSlot {
  song: SongDoc;
  version: SongVersion;
  voice: VoiceId;
  week: number;
  /** Frame seeds to try in order (the first that gives a 32-bar ballad or AABA tune is the frame). */
  frameSeeds: number[];
}

function cycle(songs: SongDoc[]): SongDoc[] {
  const first = songs.find((s) => s.id === FIRST_SONG_ID);
  const rest = songs.filter((s) => s !== first);
  if (!first) return rest;
  // Lantern Low leads the cycle and returns halfway through
  const half = Math.ceil(rest.length / 2);
  return [first, ...rest.slice(0, half), first, ...rest.slice(half)];
}

/** Should she sing this slot, and what? `halfIndex` counts half hours since the epoch. */
export function vocalSlot(halfIndex: number, hour: number, style: string, songs: SongDoc[] = songsOnAir()): VocalSlot | null {
  if (!HEAVY_ROTATION || !songs.length) return null;
  const order = cycle(songs);
  // walk the cycle from this half hour's turn until a song has a version for this stop
  for (let k = 0; k < order.length; k++) {
    const song = order[(halfIndex + k) % order.length];
    const version = (song.versions.length ? song.versions : DEFAULT_VERSIONS).find((v) => v.style === style && HEAVY_MODES.includes(v.mode));
    if (!version) continue;
    const week = broadcastWeek(hour);
    // her voice belongs to the rendition, not the hour, so one render serves the whole week
    const voice = version.voice ?? voiceFor(style, style === 'after-hours' || style === 'cool' ? 'ballad' : 'aaba', 12);
    const base = h32(`vesper|${week}|${song.id}|${style}|${version.mode}`);
    return { song, version, voice, week, frameSeeds: Array.from({ length: 12 }, (_, i) => (base + i * 0x9e3779b1) >>> 0) };
  }
  return null;
}

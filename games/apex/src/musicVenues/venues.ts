// The music venues on the Apex map: the real rooms behind Plajah's FAST music channels.
//
// Opus 8.4 plays from twelve invented concert halls on an hourly rotation (services/opus/concertVenues.ts),
// and Blue Lantern 8.9 moves through four invented club rooms as the hour travels through the eras
// (services/jazz/styles.ts stops → services/jazz/club/clubVenues.ts). Six of the Opus halls and all four
// Blue Lantern rooms stand somewhere in Forth America. Each takes the channel's own name for the room, so
// when the TV host says "from the Tidewave Hall", that is the hall on the map with its lights on.
//
// One channel, many rooms: the room the channel is airing from right now is LIVE (doors open, marquee lit,
// take a seat and you watch the channel itself). The others are dark and say when they're next on.
// Everything here reads the same wall clock the channels use, so it agrees with the TV with no server.
//
// Pure: no DOM, no three.js (tests/musicVenues.test.ts).

import { CONCERT_HALLS, HOURLY_CONCERT_HALL_ROTATION, type ConcertHallId } from '../../../../services/opus/concertVenues';
import { CLUB_VENUES, type ClubVenueId } from '../../../../services/jazz/club/clubVenues';
import { HOUR_STOPS, JAZZ_STYLES, NIGHT_STOPS, stopAt, type JazzStyleId } from '../../../../services/jazz/styles';

export type MusicChannel = 'opus' | 'blue-lantern';
export type VenueKind = 'opera' | 'glass-hall' | 'abbey' | 'shed' | 'forest-stage' | 'bowl' | 'club' | 'dance-hall' | 'ballroom' | 'theatre';

export interface MusicVenue {
  id: string;
  channel: MusicChannel;
  /** The room's own name, as the channel says it. */
  name: string;
  /** Where it is in Forth America (the in-game district). */
  district: string;
  hallId?: ConcertHallId;
  clubId?: ClubVenueId;
  kind: VenueKind;
  outdoor: boolean;
  /** Where to look for a site (world metres); the building goes on the nearest open, level ground by a road. */
  at: [number, number];
  /** Footprint of the building (metres, w across the front, d deep). */
  w: number;
  d: number;
  /** Use a building the world already has (the civic opera hall) instead of building one. */
  existing?: 'opera';
}

const hall = (id: ConcertHallId): string => CONCERT_HALLS[id].name.split(' · ')[0];

export const MUSIC_VENUES: readonly MusicVenue[] = [
  // ── Opus 8.4: three indoor halls and three outdoor stages (the rotation alternates the two) ──
  { id: 'orchestra-hall', channel: 'opus', hallId: 'orchestra-hall-detroit', name: hall('orchestra-hall-detroit'), district: 'Downtown Ironport', kind: 'opera', outdoor: false, at: [5450, 1250], w: 180, d: 120, existing: 'opera' },
  { id: 'tidewave-hall', channel: 'opus', hallId: 'elbtower-glass-hamburg', name: hall('elbtower-glass-hamburg'), district: 'Greywater Quay · Lumina', kind: 'glass-hall', outdoor: false, at: [-4700, 6450], w: 64, d: 48 },
  { id: 'abbey-nave', channel: 'opus', hallId: 'cathedral-nave-salzburg', name: hall('cathedral-nave-salzburg'), district: 'Saint Aurel · Maple Ridge', kind: 'abbey', outdoor: false, at: [-2250, 2920], w: 30, d: 66 },
  { id: 'timber-shed', channel: 'opus', hallId: 'tanglewood-shed-berkshires', name: hall('tanglewood-shed-berkshires'), district: 'Fernhollow · Wine Country', kind: 'shed', outdoor: true, at: [3200, -6000], w: 60, d: 70 },
  { id: 'forest-stage', channel: 'opus', hallId: 'waldbuhne-forest-berlin', name: hall('waldbuhne-forest-berlin'), district: 'Thornwald · The Giant Forest', kind: 'forest-stage', outdoor: true, at: [-5000, -8300], w: 56, d: 64 },
  { id: 'redrock-bowl', channel: 'opus', hallId: 'red-rocks-canyon', name: hall('red-rocks-canyon'), district: 'Ember Mesa · Dry Canyons', kind: 'bowl', outdoor: true, at: [1000, -11300], w: 80, d: 80 },
  // ── Blue Lantern 8.9: the four rooms of the night ──
  { id: 'blue-cellar', channel: 'blue-lantern', clubId: 'blue-cellar', name: CLUB_VENUES['blue-cellar'].name, district: 'Downtown Ironport', kind: 'club', outdoor: false, at: [5750, 1500], w: 16, d: 24 },
  { id: 'marquee-theatre', channel: 'blue-lantern', clubId: 'marquee-theatre', name: CLUB_VENUES['marquee-theatre'].name, district: 'Downtown Ironport', kind: 'theatre', outdoor: false, at: [6900, 2700], w: 32, d: 40 },
  { id: 'crescent-dance-hall', channel: 'blue-lantern', clubId: 'crescent-dance-hall', name: CLUB_VENUES['crescent-dance-hall'].name, district: 'Cedar Creek', kind: 'dance-hall', outdoor: false, at: [967, -4172], w: 20, d: 30 },
  { id: 'starlight-ballroom', channel: 'blue-lantern', clubId: 'starlight-ballroom', name: CLUB_VENUES['starlight-ballroom'].name, district: 'Lumina', kind: 'ballroom', outdoor: false, at: [-3700, 6850], w: 34, d: 50 },
];

export const CHANNEL_LABEL: Record<MusicChannel, string> = { opus: 'Opus 8.4', 'blue-lantern': 'Blue Lantern 8.9' };

const HOUR_MS = 3_600_000;
const MIN_MS = 60_000;

/** The Opus hall on air at `ms` (the channel's own rotation: concertHallForTimestamp). */
export function opusHallAt(ms: number): ConcertHallId {
  const n = HOURLY_CONCERT_HALL_ROTATION.length, h = Math.floor(ms / HOUR_MS);
  return HOURLY_CONCERT_HALL_ROTATION[((h % n) + n) % n];
}

/** The Blue Lantern stop on air at `ms` (by the schedule's stop boundaries, as styles.ts stopAt). */
export function jazzStopAt(ms: number): JazzStyleId {
  const d = new Date(ms);
  return stopAt(d.getUTCMinutes(), d.getUTCHours());
}

/** The Blue Lantern room on air at `ms`. */
export function jazzClubAt(ms: number): ClubVenueId {
  return JAZZ_STYLES[jazzStopAt(ms)].venue as ClubVenueId;
}

/** Every stop boundary (ms) from the start of `ms`'s hour, for `hours` hours. */
function jazzBoundaries(ms: number, hours: number): number[] {
  const out: number[] = [], h0 = Math.floor(ms / HOUR_MS);
  for (let h = h0; h < h0 + hours; h++) {
    const stops = (((h % 24) + 24) % 24) < 6 ? NIGHT_STOPS : HOUR_STOPS;
    for (const s of stops) out.push(h * HOUR_MS + s.fromMin * MIN_MS);
  }
  return out;
}

export interface VenueStatus {
  live: boolean;
  /** When this room is next on air (ms), if not live now; null if not within a day. */
  nextMs: number | null;
  /** Live: when it goes off air (ms). */
  untilMs: number | null;
  /** What is on, in a few words: the Opus hall's tagline or the Blue Lantern stop and its years. */
  what: string;
}

export function venueStatus(v: MusicVenue, ms: number): VenueStatus {
  if (v.channel === 'opus' && v.hallId) {
    const h = Math.floor(ms / HOUR_MS), live = opusHallAt(ms) === v.hallId;
    if (live) return { live, nextMs: null, untilMs: (h + 1) * HOUR_MS, what: CONCERT_HALLS[v.hallId].tagline };
    for (let k = 1; k <= 24; k++) if (opusHallAt((h + k) * HOUR_MS) === v.hallId) return { live, nextMs: (h + k) * HOUR_MS, untilMs: null, what: CONCERT_HALLS[v.hallId].tagline };
    return { live, nextMs: null, untilMs: null, what: CONCERT_HALLS[v.hallId].tagline };
  }
  const club = v.clubId!, live = jazzClubAt(ms) === club, bounds = jazzBoundaries(ms, 26);
  if (live) {
    const until = bounds.find((b) => b > ms && jazzClubAt(b) !== club) ?? null;
    const st = JAZZ_STYLES[jazzStopAt(ms)];
    return { live, nextMs: null, untilMs: until, what: `${st.stop} · ${st.years[0]}–${st.years[1]}` };
  }
  const next = bounds.find((b) => b > ms && jazzClubAt(b) === club) ?? null;
  const st = next !== null ? JAZZ_STYLES[jazzStopAt(next)] : null;
  return { live, nextMs: next, untilMs: null, what: st ? `${st.stop} · ${st.years[0]}–${st.years[1]}` : '' };
}

/** The room a channel is airing from at `ms`: an in-game venue, or (Opus) a hall that is not in Forth America. */
export function channelNow(channel: MusicChannel, ms: number): { venue: MusicVenue | null; roomName: string } {
  if (channel === 'opus') {
    const id = opusHallAt(ms);
    return { venue: MUSIC_VENUES.find((v) => v.hallId === id) ?? null, roomName: CONCERT_HALLS[id].name };
  }
  const id = jazzClubAt(ms);
  return { venue: MUSIC_VENUES.find((v) => v.clubId === id) ?? null, roomName: CLUB_VENUES[id].name };
}

/** The URL of a channel's own player, full screen, for a seat in the room. `base` '' = this site. */
export function seatUrl(base: string, v: MusicVenue): string {
  return `${base}/?venueTv=${encodeURIComponent(v.channel)}&venue=${encodeURIComponent(v.id)}`;
}

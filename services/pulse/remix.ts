// Pulse 8.3 — "Remix this song yourself".
//
// A Pulse song is composed live from the clock and never comes back, so a viewer can send the song
// that is playing to their own Chora Studio as a full project, but only while it plays and for
// PULSE_REMIX_GRACE_MS after it ends. Once claimed, the project is theirs to keep.
//
// Pure and shared: the player uses it to show the window, the server (routes/pulseRemix.ts) uses it
// to enforce the window on its own clock and to rebuild the exact song. The client sends only which
// song (hour + index) and the two seeds that make its "Only Yours" section; the plan, the song and
// the window all come from the schedule here.

import { planSet, type TrackPlan } from './schedule';
import { generatePulseTrack, type PulseTrack } from './trackGenerator';
import { pulseTrackToGrooveDoc } from './toGrooveDoc';
import { isTasteDay, tasteDayOf, type PulseTaste } from './taste';
import type { GrooveDoc } from '../melos/beats/grooveDoc';

/** How long after a song ends it can still be sent to Chora Studio. One constant, on purpose. */
export const PULSE_REMIX_GRACE_MS = 10 * 60_000;

/** A claim may arrive a little before the schedule says the song starts (the DJ blend brings it in
 *  early, and the viewer's clock may run ahead). Within this lead it counts as playing. */
export const PULSE_REMIX_EARLY_MS = 2 * 60_000;

const HOUR_MS = 3_600_000;

/** Which song, as the player knows it. Seeds are optional: without them the song is rebuilt
 *  without the listener's own section. */
export interface PulseRemixTicket {
  /** Start of the UTC hour of the set the song belongs to (ms, a whole hour). */
  hourMs: number;
  /** Index of the song in that hour's set. */
  index: number;
  /** The device seed the player composed with (`PulseBroadcast.seed`). */
  deviceSeed?: number;
  /** The one-time salt the player composed the song's unique section with. */
  ephemeralSalt?: number;
  /** The taste snapshot day the player composed with (services/pulse/taste.ts), if any. */
  tasteDay?: string;
  /** What the screen had heard in its recent moments when it composed the song (steers the moment). */
  recentMoments?: { forms: string[]; voices: string[] };
}

export interface PulseSongWindow {
  plan: TrackPlan;
  startMs: number;
  endMs: number;
  /** Last moment the song can be claimed: endMs + PULSE_REMIX_GRACE_MS. */
  closesAtMs: number;
}

export type PulseRemixCheck =
  | ({ ok: true } & PulseSongWindow)
  | { ok: false; reason: 'unknown-song' | 'not-started' | 'closed'; closesAtMs?: number };

const isU32 = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;

/** Validate a ticket's shape. Returns a clean copy or null. */
export function parseRemixTicket(raw: unknown): PulseRemixTicket | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return null;
  const hourMs = Number(r.hourMs);
  const index = Number(r.index);
  if (!Number.isSafeInteger(hourMs) || hourMs <= 0 || hourMs % HOUR_MS !== 0) return null;
  if (!Number.isInteger(index) || index < 0 || index > 64) return null;
  const t: PulseRemixTicket = { hourMs, index };
  if (r.deviceSeed !== undefined && r.deviceSeed !== null) {
    if (!isU32(r.deviceSeed)) return null;
    t.deviceSeed = r.deviceSeed;
  }
  if (r.ephemeralSalt !== undefined && r.ephemeralSalt !== null) {
    if (!isU32(r.ephemeralSalt)) return null;
    t.ephemeralSalt = r.ephemeralSalt;
  }
  if (r.tasteDay !== undefined && r.tasteDay !== null) {
    // A song composes with the snapshot of the day it starts on, nothing else.
    if (!isTasteDay(r.tasteDay) || r.tasteDay !== tasteDayOf(hourMs + Math.round((planSet(hourMs).tracks[index]?.startSec ?? 0) * 1000))) return null;
    t.tasteDay = r.tasteDay;
  }
  if (r.recentMoments !== undefined && r.recentMoments !== null) {
    const m = r.recentMoments as Record<string, unknown>;
    const list = (x: unknown): string[] | null =>
      Array.isArray(x) && x.length <= 8 && x.every((v) => typeof v === 'string' && v.length <= 80) ? (x as string[]) : null;
    const forms = list(m?.forms), voices = list(m?.voices);
    if (!forms || !voices) return null;
    t.recentMoments = { forms: [...forms], voices: [...voices] };
  }
  return t;
}

/** When a song plays and until when it can be claimed, straight from the schedule. */
export function songWindow(hourMs: number, index: number): PulseSongWindow | null {
  if (!Number.isSafeInteger(hourMs) || hourMs % HOUR_MS !== 0) return null;
  const plan = planSet(hourMs).tracks[index];
  // A record (a real song) is not a Pulse song: nothing to remix or vote on.
  if (!plan || plan.record) return null;
  const startMs = hourMs + Math.round(plan.startSec * 1000);
  const endMs = hourMs + Math.round((plan.startSec + plan.durationSec) * 1000);
  return { plan, startMs, endMs, closesAtMs: endMs + PULSE_REMIX_GRACE_MS };
}

/** The window check. `nowMs` must be the server's clock when this guards a write. */
export function checkRemixWindow(ticket: Pick<PulseRemixTicket, 'hourMs' | 'index'>, nowMs: number): PulseRemixCheck {
  const w = songWindow(ticket.hourMs, ticket.index);
  if (!w) return { ok: false, reason: 'unknown-song' };
  if (nowMs < w.startMs - PULSE_REMIX_EARLY_MS) return { ok: false, reason: 'not-started', closesAtMs: w.closesAtMs };
  if (nowMs > w.closesAtMs) return { ok: false, reason: 'closed', closesAtMs: w.closesAtMs };
  return { ok: true, ...w };
}

/** Rebuild the exact song the player composed (same options as services/fast/pulseBroadcast.ts). */
export function rebuildPulseSong(ticket: PulseRemixTicket, plan: TrackPlan, taste?: PulseTaste | null): PulseTrack {
  const personal = ticket.deviceSeed !== undefined;
  return generatePulseTrack(plan, personal
    ? { deviceSeed: ticket.deviceSeed, enableUniqueSection: true, ephemeralSalt: ticket.ephemeralSalt, unrepeatable: true, taste, recentMoments: ticket.recentMoments }
    : { taste });
}

/** One project per song per account: claiming twice opens the same project, never a copy. */
export function remixProjectId(ticket: Pick<PulseRemixTicket, 'hourMs' | 'index'>): string {
  return `pulse_${ticket.hourMs}_${ticket.index}`;
}

/** The scratch production every Chora Studio launch saves to (services/melos/beats/grooveStore.ts). */
export const scratchProductionId = (uid: string): string => `scratch_${uid}`;

/** Where it came from, kept on the project so Chora Studio (and the viewer) can tell. */
export interface PulseRemixOrigin {
  channel: '8.3';
  hourMs: number;
  index: number;
  title: string;
  styleId: string;
  playedAtMs: number;
  claimedAtMs: number;
}

/** The full Chora Studio project for a claimed song: drums, bass, chords, pad, lead (and the
 *  listener's solo when seeds were sent), arrangement, automation, tempo and key. */
export function buildPulseRemixProject(
  ticket: PulseRemixTicket,
  plan: TrackPlan,
  ownerUid: string,
  claimedAtMs: number,
  taste?: PulseTaste | null,
): { doc: GrooveDoc; origin: PulseRemixOrigin; track: PulseTrack } {
  const track = rebuildPulseSong(ticket, plan, taste);
  const doc = pulseTrackToGrooveDoc(track, ownerUid);
  doc.id = remixProjectId(ticket);
  doc.name = `${track.title} · Pulse 8.3 remix`;
  doc.ownerId = ownerUid;
  const origin: PulseRemixOrigin = {
    channel: '8.3',
    hourMs: ticket.hourMs,
    index: ticket.index,
    title: track.title,
    styleId: plan.styleId,
    playedAtMs: ticket.hourMs + Math.round(plan.startSec * 1000),
    claimedAtMs,
  };
  // The project keeps who made it (council, guests) and which airing it was claimed from.
  if (doc.channelOrigin) {
    doc.channelOrigin = { ...doc.channelOrigin, hourMs: origin.hourMs, index: origin.index, playedAtMs: origin.playedAtMs, claimedAtMs };
  }
  return { doc, origin, track };
}

/** "3:07" for the countdown. */
export function formatRemixCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

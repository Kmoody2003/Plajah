// Pulse 8.3 — Taste: thumbs up / down that teach the channel what to make.
//
// Every song is made of choices: the style, the producer leading the room, the influences, the
// guest player, the dares and how far it pushed (edge). A vote counts for (or against) each of those
// choices. Once a day the votes become a taste snapshot, and the generator leans its choices toward
// what people liked: a liked producer leads more often, a disliked dare is taken less.
//
// It learns recursively: snapshot(day) = snapshot(day - 1) with older votes fading
// (half-life TASTE_HALF_LIFE_DAYS) + the votes tallied on day - 2. So every day stands on all the
// days before it, and the channel keeps drifting toward its listeners. Day - 2 (not day - 1) means a
// snapshot can be frozen a day ahead, so every screen composes a song with the same snapshot and the
// shared parts of every song stay the same on every device.
//
// It never stops exploring: a weight is a bounded multiplier (TASTE_MIN … TASTE_MAX), never zero,
// and it only grows strong once many votes agree.
//
// Pure: the server (routes/pulseTaste.ts) keeps the tallies and snapshots; the player fetches a
// snapshot and passes `makeTaste(snapshot)` to generatePulseTrack.

import type { PulseTrack } from './trackGenerator';
import { designShow } from './vjCouncil';
import { REVIEW_BAR, type ReviewDimension } from './composer/review';

export const TASTE_HALF_LIFE_DAYS = 21;
export const TASTE_MIN = 0.5;
export const TASTE_MAX = 2;
/** How many votes before a choice's weight is halfway to full strength. */
export const TASTE_CONFIDENCE_VOTES = 15;
const DAY_MS = 86_400_000;

export type TasteCounts = Record<string, { u: number; d: number }>;

export interface PulseTasteSnapshot {
  /** UTC day, YYYYMMDD. Songs that start on this day compose with it. */
  day: string;
  /** Faded vote counts per choice key ("lead:juno-ratchett", "dare:stutter", …). */
  counts: TasteCounts;
  /** Faded total votes behind it. */
  votes: number;
}

export interface PulseTaste {
  day: string;
  /** Multiplier for one choice key; 1 when nobody has voted on it. */
  w(key: string): number;
  /** How far the room shifts its edge (−0.2 … +0.2): listeners who like wild songs get wilder ones. */
  edgeShift: number;
}

// ── Days ────────────────────────────────────────────────────────────────────

const DAY_RE = /^\d{8}$/;
export const isTasteDay = (s: unknown): s is string => typeof s === 'string' && DAY_RE.test(s);

export function tasteDayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}
export function dayStartMs(day: string): number {
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)));
}
export const shiftDay = (day: string, by: number): string => tasteDayOf(dayStartMs(day) + by * DAY_MS);

// ── What a vote is about ────────────────────────────────────────────────────

export const edgeBucket = (edge: number): 'low' | 'mid' | 'high' => (edge < 0.4 ? 'low' : edge < 0.7 ? 'mid' : 'high');

/** The choices a vote on this song counts for. Only shared choices: never the listener's own
 *  section, so a vote teaches the channel, not one device. */
export function songFeatures(
  track: Pick<PulseTrack, 'style' | 'council' | 'influences' | 'guests' | 'character' | 'hookReport'> & Partial<Pick<PulseTrack, 'review' | 'sections' | 'seed'>>,
  ctx: { booth?: { lead: { id: string }; journey: { id: string } }; taste?: PulseTaste | null } = {},
): string[] {
  const out = [`style:${track.style.id}`];
  if (track.council?.lead) out.push(`lead:${track.council.lead.id}`);
  for (const i of track.influences ?? []) out.push(`inf:${i}`);
  for (const g of track.guests ?? []) out.push(`guest:${g.id}`);
  for (const d of track.character?.dares ?? []) out.push(`dare:${d.id}`);
  if (track.character && track.council?.lead) out.push(`edge:${edgeBucket(track.character.edge)}`);
  if (track.hookReport?.family) out.push(`hook:${track.hookReport.family}`);
  // The councils that shaped the hour and the picture, and how the listening room heard the song:
  // so votes also teach which DJs, journeys, VJs and artists land, and which review bars matter.
  if (ctx.booth) out.push(`dj:${ctx.booth.lead.id}`, `journey:${ctx.booth.journey.id}`);
  if (track.sections?.length && track.seed !== undefined) {
    const show = designShow(track as PulseTrack, { taste: ctx.taste });
    out.push(`vj:${show.vj.id}`, `artist:${show.artist.id}`);
  }
  if (track.review) {
    for (const [dim, score] of Object.entries(track.review.scores) as Array<[ReviewDimension, number]>) out.push(`review:${dim}-${score >= REVIEW_BAR ? 'hi' : 'lo'}`);
  }
  return [...new Set(out)];
}

const KEY_RE = /^[a-z]+:[A-Za-z0-9-]{1,40}$/;
export const isFeatureKey = (k: string): boolean => KEY_RE.test(k);

/** Firestore field path for a counter inside the day tally doc (keys contain ':' and '-'). */
export const tallyField = (key: string, side: 'u' | 'd'): string => `c.\`${key}\`.${side}`;

/** What changes in the day's tally when a listener's vote on a song goes from `from` to `to`
 *  (1 up, −1 down, 0 none). */
export function voteDelta(from: -1 | 0 | 1, to: -1 | 0 | 1, features: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (from === to) return out;
  const add = (f: string, by: number) => { if (by) out[f] = (out[f] ?? 0) + by; };
  for (const k of features) {
    if (!isFeatureKey(k)) continue;
    if (from === 1) add(tallyField(k, 'u'), -1);
    if (from === -1) add(tallyField(k, 'd'), -1);
    if (to === 1) add(tallyField(k, 'u'), 1);
    if (to === -1) add(tallyField(k, 'd'), 1);
  }
  add('votes', (to !== 0 ? 1 : 0) - (from !== 0 ? 1 : 0));
  return out;
}

/** Read a day tally doc ({ c: { key: { u, d } }, votes }) into counts. */
export function tallyFromDoc(doc: Record<string, any> | null): { counts: TasteCounts; votes: number } {
  const counts: TasteCounts = {};
  const c = doc?.c && typeof doc.c === 'object' ? doc.c : {};
  for (const [k, v] of Object.entries(c as Record<string, any>)) {
    if (!isFeatureKey(k)) continue;
    const u = Math.max(0, Number(v?.u) || 0), d = Math.max(0, Number(v?.d) || 0);
    if (u || d) counts[k] = { u, d };
  }
  return { counts, votes: Math.max(0, Number(doc?.votes) || 0) };
}

// ── Learning ────────────────────────────────────────────────────────────────

const DECAY = Math.pow(0.5, 1 / TASTE_HALF_LIFE_DAYS);
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** One day of learning: yesterday's snapshot, faded a day, plus the tally of `day - 2`. */
export function rollTaste(prev: PulseTasteSnapshot | null, tally: { counts: TasteCounts; votes: number }, day: string): PulseTasteSnapshot {
  const counts: TasteCounts = {};
  for (const [k, v] of Object.entries(prev?.counts ?? {})) counts[k] = { u: v.u * DECAY, d: v.d * DECAY };
  for (const [k, v] of Object.entries(tally.counts)) {
    const c = counts[k] ?? (counts[k] = { u: 0, d: 0 });
    c.u += v.u; c.d += v.d;
  }
  for (const k of Object.keys(counts)) {
    const c = counts[k];
    c.u = r3(c.u); c.d = r3(c.d);
    if (c.u + c.d < 0.05) delete counts[k];
  }
  return { day, counts, votes: r3((prev?.votes ?? 0) * DECAY + tally.votes) };
}

/** A choice's multiplier: how much more (or less) often the room picks it. */
export function weightFor(c: { u: number; d: number } | undefined): number {
  if (!c) return 1;
  const n = c.u + c.d;
  const p = (c.u + 2) / (n + 4); // two imaginary votes each way, so a single vote can't swing it
  const conf = n / (n + TASTE_CONFIDENCE_VOTES);
  return Math.max(TASTE_MIN, Math.min(TASTE_MAX, Math.exp(1.1 * (2 * p - 1) * conf)));
}

export function makeTaste(snap: PulseTasteSnapshot): PulseTaste {
  const cache = new Map<string, number>();
  const w = (key: string) => {
    let v = cache.get(key);
    if (v === undefined) { v = weightFor(snap.counts[key]); cache.set(key, v); }
    return v;
  };
  const edgeShift = Math.max(-0.2, Math.min(0.2, 0.25 * (Math.log(w('edge:high')) - Math.log(w('edge:low')))));
  return { day: snap.day, w, edgeShift: r3(edgeShift) };
}

/** Validate a snapshot that came over the wire. */
export function parseTasteSnapshot(raw: unknown): PulseTasteSnapshot | null {
  const r = raw as Record<string, any> | null;
  if (!r || typeof r !== 'object' || !isTasteDay(r.day)) return null;
  const counts: TasteCounts = {};
  for (const [k, v] of Object.entries((r.counts ?? {}) as Record<string, any>)) {
    if (!isFeatureKey(k)) continue;
    const u = Number(v?.u), d = Number(v?.d);
    if (Number.isFinite(u) && Number.isFinite(d) && u >= 0 && d >= 0) counts[k] = { u, d };
  }
  return { day: r.day, counts, votes: Math.max(0, Number(r.votes) || 0) };
}

/** A weighted draw that uses taste (pure helper the composer modules share). */
export function tasteWeighted<T>(items: T[], base: (t: T) => number, key: (t: T) => string, taste?: PulseTaste | null): number[] {
  return items.map((t) => base(t) * (taste ? taste.w(key(t)) : 1));
}

// ── Trends: what the channel has learned, by council ────────────────────────

export interface TasteTrend { key: string; id: string; weight: number; up: number; down: number }

/** The snapshot as trends: for each group (style, lead producer, DJ, journey, VJ, artist, review
 *  bar, dare …) the choices listeners lean toward and away from, strongest first. */
export function tasteTrends(snap: PulseTasteSnapshot, perGroup = 6): Record<string, { up: TasteTrend[]; down: TasteTrend[] }> {
  const groups: Record<string, TasteTrend[]> = {};
  for (const [key, c] of Object.entries(snap.counts)) {
    const [group, id] = key.split(':');
    (groups[group] ??= []).push({ key, id, weight: Math.round(weightFor(c) * 100) / 100, up: Math.round(c.u), down: Math.round(c.d) });
  }
  const out: Record<string, { up: TasteTrend[]; down: TasteTrend[] }> = {};
  for (const [g, list] of Object.entries(groups)) {
    out[g] = {
      up: list.filter((t) => t.weight > 1.02).sort((a, b) => b.weight - a.weight).slice(0, perGroup),
      down: list.filter((t) => t.weight < 0.98).sort((a, b) => a.weight - b.weight).slice(0, perGroup),
    };
  }
  return out;
}

// Pulse 8.3 — thumbs up / down, and the taste the channel learns from them (services/pulse/taste.ts).
// Mounted in server.ts:
//   app.use('/api/pulse', express.json({ limit: '4kb' }), createPulseTasteRouter({ authMiddleware }))
//
//   GET  /api/pulse/taste/:day   → 200 PulseTasteSnapshot (public, frozen once made, cached)
//                                → 404 a day too far ahead
//   POST /api/pulse/vote         { hourMs, index, vote: 1 | -1 | 0, tasteDay? }
//                                → 200 { vote } · 401 signed out · 403 guest · 400 bad song · 410 too late
//
// The server never trusts the client about what a song was: it rebuilds the song from the schedule
// (with the taste snapshot the player says it used, which must be that song's own day) and counts
// the vote for the song's own choices. One vote per account per song; changing it moves the counts.
//
// Storage (plajah default database, server-only; clients have no rules access):
//   pulseVotes/{uid}_{hourMs}_{index}  { uid, hourMs, index, vote, features, day, at }
//   pulseTasteDays/{YYYYMMDD}          tally of votes cast that day: { c: { key: { u, d } }, votes }
//   pulseTaste/{YYYYMMDD}              frozen snapshot: { day, counts, votes, madeAt }

import { Router } from 'express';
import { fsGet, fsIncrementFields, fsSet } from '../services/firebaseAdminRest';
import { fsCreateOnce } from '../services/safety/safetyServerIo';
import { planSet } from '../services/pulse/schedule';
import { checkRemixWindow, parseRemixTicket, rebuildPulseSong } from '../services/pulse/remix';
import {
  isTasteDay, makeTaste, tasteTrends, parseTasteSnapshot, rollTaste, shiftDay, songFeatures, tallyFromDoc, tasteDayOf, voteDelta,
  type PulseTasteSnapshot,
} from '../services/pulse/taste';

/** Votes count from when a song starts until this long after it ends. */
export const PULSE_VOTE_GRACE_MS = 2 * 3_600_000;
/** How far back to look for the last snapshot before starting from nothing. */
const MAX_ROLL_DAYS = 45;

export interface PulseTasteIo {
  get: (path: string) => Promise<Record<string, any> | null>;
  set: (path: string, data: Record<string, unknown>) => Promise<boolean>;
  createOnce: (collection: string, id: string, data: Record<string, unknown>) => Promise<'created' | 'exists' | 'error'>;
  increment: (path: string, set: Record<string, unknown>, increments: Record<string, number>) => Promise<boolean>;
}

export const defaultTasteIo: PulseTasteIo = { get: fsGet, set: fsSet, createOnce: fsCreateOnce, increment: fsIncrementFields };

const memo = new Map<string, PulseTasteSnapshot>();

/** The frozen snapshot for `day`, making it (and any missing days before it) when first asked.
 *  snapshot(day) = roll(snapshot(day − 1), tally(day − 2)). Allowed up to tomorrow: tomorrow's only
 *  needs tallies that are already closed. */
export async function loadTasteSnapshot(day: string, io: PulseTasteIo, nowMs: number): Promise<PulseTasteSnapshot | null> {
  if (!isTasteDay(day) || day > shiftDay(tasteDayOf(nowMs), 1)) return null;
  const hit = memo.get(day);
  if (hit) return hit;
  const read = async (d: string) => parseTasteSnapshot(await io.get(`pulseTaste/${d}`));
  let snap = await read(day);
  if (!snap) {
    // Walk back to the last snapshot that exists, then roll forward day by day.
    const missing = [day];
    let base: PulseTasteSnapshot | null = null;
    for (let d = shiftDay(day, -1); missing.length < MAX_ROLL_DAYS; d = shiftDay(d, -1)) {
      base = await read(d);
      if (base) break;
      missing.push(d);
    }
    for (const d of missing.reverse()) {
      const tally = tallyFromDoc(await io.get(`pulseTasteDays/${shiftDay(d, -2)}`));
      const made = rollTaste(base, tally, d);
      const res = await io.createOnce('pulseTaste', d, { ...made, madeAt: nowMs });
      // Someone else froze it first: theirs is the one every screen uses.
      base = res === 'exists' ? (await read(d)) ?? made : made;
      if (res === 'error') return null; // don't serve a snapshot nobody else can get
    }
    snap = base;
  }
  if (snap) {
    memo.set(day, snap);
    if (memo.size > 8) memo.delete(memo.keys().next().value!);
  }
  return snap;
}

const asVote = (v: unknown): -1 | 0 | 1 | null => (v === 1 || v === -1 || v === 0 ? v : null);

export function createPulseTasteRouter(deps: { authMiddleware: any; now?: () => number; io?: PulseTasteIo }): Router {
  const r = Router();
  const now = deps.now ?? (() => Date.now());
  const io = deps.io ?? defaultTasteIo;

  r.get('/taste/:day', async (req, res) => {
    const day = String(req.params.day || '');
    const snap = await loadTasteSnapshot(day, io, now());
    if (!snap) return res.status(isTasteDay(day) ? 404 : 400).json({ error: 'No taste for that day.' });
    // Frozen once made: safe to cache hard.
    res.setHeader('Cache-Control', 'public, max-age=3600, immutable');
    res.json({ day: snap.day, counts: snap.counts, votes: snap.votes });
  });

  // What the channel has learned so far (today's frozen snapshot, aggregate counts only).
  r.get('/trends', async (_req, res) => {
    const day = tasteDayOf(now());
    const snap = await loadTasteSnapshot(day, io, now());
    if (!snap) return res.status(503).json({ error: 'No taste yet.' });
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.json({ day: snap.day, votes: Math.round(snap.votes), trends: tasteTrends(snap) });
  });

  r.post('/vote', deps.authMiddleware, async (req: any, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const uid = String(req.uid || '');
    if (!uid) return res.status(401).json({ error: 'Sign in to vote.' });
    if (req.isAnonymous) return res.status(403).json({ error: 'Sign in with your Plajah account to vote.', code: 'ANONYMOUS_NOT_ALLOWED' });
    const vote = asVote(req.body?.vote);
    const ticket = parseRemixTicket({ hourMs: req.body?.hourMs, index: req.body?.index, tasteDay: req.body?.tasteDay });
    if (vote === null || !ticket) return res.status(400).json({ error: 'That is not a Pulse song.' });

    const at = now();
    const win = checkRemixWindow(ticket, at);
    if ('reason' in win && win.reason !== 'closed') return res.status(400).json({ error: 'That song has not played yet.' });
    const hourSet = planSet(ticket.hourMs);
    const plan = hourSet.tracks[ticket.index];
    if (!plan || plan.record) return res.status(400).json({ error: 'That is not a Pulse song.' });
    const endMs = ticket.hourMs + Math.round((plan.startSec + plan.durationSec) * 1000);
    if (at > endMs + PULSE_VOTE_GRACE_MS) return res.status(410).json({ error: 'Voting on that song has closed.' });

    const taste = ticket.tasteDay ? await loadTasteSnapshot(ticket.tasteDay, io, at) : null;
    if (ticket.tasteDay && !taste) return res.status(503).json({ error: 'Could not reach Plajah. Try again.' });
    const songTaste = taste ? makeTaste(taste) : null;
    const features = songFeatures(rebuildPulseSong({ hourMs: ticket.hourMs, index: ticket.index }, plan, songTaste), { booth: hourSet.booth, taste: songTaste });

    const voteId = `${uid}_${ticket.hourMs}_${ticket.index}`;
    const prev = await io.get(`pulseVotes/${voteId}`);
    const from = asVote(prev?.vote) ?? 0;
    const delta = voteDelta(from, vote, Array.isArray(prev?.features) ? prev!.features : features);
    // A song's choices never change (it is rebuilt from the schedule), so a changed vote moves the same keys.
    const today = tasteDayOf(at);
    if (Object.keys(delta).length) {
      const ok = await io.increment(`pulseTasteDays/${today}`, { day: today, updatedAt: at }, delta);
      if (!ok) return res.status(503).json({ error: 'Could not save your vote. Try again.' });
    }
    await io.set(`pulseVotes/${voteId}`, { uid, hourMs: ticket.hourMs, index: ticket.index, vote, features, day: today, at });
    res.json({ vote });
  });

  return r;
}

// Pulse 8.3 — The listening room: the council hears the finished song.
//
// The council room (councilRoom.ts) votes before a note is written. Nobody used to check what came
// out. Here the finished PulseTrack is scored on what a producer listens for, the lead producer
// writes notes on whatever falls under the bar, and a note can send the hook or the progression back
// for one rewrite on a derived seed. A rewrite is kept only if the song scores higher overall.
//
// Pure and deterministic: the same song always gets the same review and the same revision, so every
// screen still plays the same music. Listener thumbs feed the review bars over time through the
// day's taste snapshot (taste.ts), not through anything per device.

import type { PulseNoteEvent } from '../algorithms';
import type { PulseRevision, PulseTrack } from '../trackGenerator';
import type { PulseTaste } from '../taste';

export type ReviewDimension = 'harmony' | 'contrast' | 'arc' | 'hook' | 'groove';

export interface ReviewNote {
  dimension: ReviewDimension;
  score: number;
  /** What the lead producer heard, in plain words. */
  says: string;
}

export interface SongReview {
  /** Who led the listening (the song's lead producer), when the council sat. */
  by: string | null;
  scores: Record<ReviewDimension, number>;
  total: number;
  notes: ReviewNote[];
  /** What the room sent back and whether it was kept, in order. */
  revisions: Array<{ what: string; kept: boolean; total: number }>;
  /** The rewrites kept, to compose a listener's personal copy with the same decision. */
  revision?: PulseRevision;
}

/** Under this a dimension gets a note. */
export const REVIEW_BAR = 72;
/** How much each dimension counts in the total. */
const WEIGHT: Record<ReviewDimension, number> = { harmony: 0.3, contrast: 0.2, arc: 0.2, hook: 0.2, groove: 0.1 };

const MELODY = new Set(['lead', 'unique', 'guest']);
const BED = new Set(['harmony', 'pad', 'bass']);
const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

/** Melody notes on strong beats against the chord sounding under them. A melody note a half step
 *  above a sounding bed note (the 4th over a major 3rd, the b9 over the root) is the clash ears
 *  hear; major 7ths and tritones are left alone because 7th and 9th chords are full of them.
 *  Strong = on a beat, and beat 1 of a bar counts double. */
function harmonyScore(notes: PulseNoteEvent[]): { score: number; clashes: number; checked: number } {
  const bed = notes.filter((n) => BED.has(n.seat));
  let clashes = 0;
  let checked = 0;
  let j = 0;
  for (const n of notes) {
    if (!MELODY.has(n.seat)) continue;
    const frac = n.beat - Math.floor(n.beat);
    if (frac > 0.06 && frac < 0.94) continue;
    const w = Math.round(n.beat) % 4 === 0 ? 2 : 1;
    while (j < bed.length && bed[j].beat + bed[j].len + 8 < n.beat) j++;
    let clash = false;
    for (let k = j; k < bed.length && bed[k].beat <= n.beat + 0.05; k++) {
      const b = bed[k];
      if (b.beat + b.len <= n.beat + 0.02) continue;
      const iv = (((n.midi - b.midi) % 12) + 12) % 12;
      if (iv === 1) { clash = true; break; }
    }
    checked += w;
    if (clash) clashes += w;
  }
  if (!checked) return { score: 80, clashes: 0, checked: 0 };
  // A few rubs are colour; one in ten strong melody notes is a problem.
  return { score: clamp(100 - (clashes / checked) * 400), clashes, checked };
}

/** Events per bar in each section kind. */
function densityBy(track: PulseTrack): Map<string, number> {
  const sum = new Map<string, { ev: number; bars: number }>();
  for (const s of track.sections) {
    const a = s.startBar * 4, b = (s.startBar + s.bars) * 4;
    let ev = 0;
    for (const n of track.notes) if (n.beat >= a && n.beat < b) ev++;
    for (const h of track.hits) if (h.beat >= a && h.beat < b) ev++;
    const cur = sum.get(s.section) ?? { ev: 0, bars: 0 };
    cur.ev += ev; cur.bars += s.bars;
    sum.set(s.section, cur);
  }
  const out = new Map<string, number>();
  for (const [k, v] of sum) out.set(k, v.bars ? v.ev / v.bars : 0);
  return out;
}

/** The drop has to land: busier than the breakdown and the intro. */
function contrastScore(track: PulseTrack): number {
  const d = densityBy(track);
  const drop = d.get('drop') ?? 0;
  const calm = Math.max(d.get('breakdown') ?? 0, d.get('intro') ?? 0) || drop * 0.6;
  if (!drop) return 60;
  const ratio = drop / Math.max(1, calm);
  // 1.6x busier or more reads as a drop; level means the drop never arrives.
  return clamp(40 + (ratio - 1) * 100);
}

/** The energy shape: builds rise, the drop is the peak, the outro lets go. */
function arcScore(track: PulseTrack): number {
  const secs = track.sections;
  if (!secs.length) return 60;
  let score = 100;
  const peak = Math.max(...secs.map((s) => Math.max(s.energyStart, s.energyEnd)));
  const dropPeak = Math.max(0, ...secs.filter((s) => s.section === 'drop').map((s) => Math.max(s.energyStart, s.energyEnd)));
  if (dropPeak < peak - 0.02) score -= 30;
  for (const s of secs) if (s.section === 'build' && s.energyEnd < s.energyStart + 0.02) score -= 12;
  const last = secs[secs.length - 1];
  if (last.section === 'outro' && last.energyEnd > dropPeak - 0.05) score -= 15;
  return clamp(score);
}

function hookScore(track: PulseTrack): number {
  const r = track.hookReport;
  if (!r) return 70;
  // The critic's score runs about −20…+20 around 0 (character and chord tones minus clashes,
  // leaps and density misses); its own clash penalty is already inside.
  return clamp(50 + r.score * 3);
}

/** Bars that are so full they blur. */
function grooveScore(track: PulseTrack): number {
  const per = new Map<number, number>();
  for (const h of track.hits) { const b = Math.floor(h.beat / 4); per.set(b, (per.get(b) ?? 0) + 1); }
  if (!per.size) return 50;
  let crowded = 0;
  for (const v of per.values()) if (v > 80) crowded++;
  return clamp(100 - (crowded / per.size) * 250);
}

const SAYS: Record<ReviewDimension, (t: PulseTrack, extra: string) => string> = {
  harmony: (_t, x) => `the melody rubs the chords${x}`,
  contrast: () => 'the drop does not land; it is barely busier than the breakdown',
  arc: () => 'the energy shape is off; the drop is not the high point',
  hook: () => 'the hook is not strong enough to carry the song',
  groove: () => 'some bars are so full the groove blurs',
};

/** What listeners taught the room: a dimension whose high-scoring songs get more thumbs up than
 *  its low-scoring ones counts for more in the total (bounded, 0.6–1.6×), so the review bars drift
 *  toward what people actually like. */
export function reviewWeights(taste?: PulseTaste | null): Record<ReviewDimension, number> {
  const out = { ...WEIGHT };
  if (!taste) return out;
  let sum = 0;
  for (const k of Object.keys(out) as ReviewDimension[]) {
    const lean = Math.max(0.6, Math.min(1.6, taste.w(`review:${k}-hi`) / taste.w(`review:${k}-lo`)));
    out[k] *= lean;
    sum += out[k];
  }
  for (const k of Object.keys(out) as ReviewDimension[]) out[k] /= sum;
  return out;
}

export function reviewSong(track: PulseTrack, taste?: PulseTaste | null): SongReview {
  const h = harmonyScore(track.notes);
  const scores: Record<ReviewDimension, number> = {
    harmony: h.score,
    contrast: contrastScore(track),
    arc: arcScore(track),
    hook: hookScore(track),
    groove: grooveScore(track),
  };
  const weight = reviewWeights(taste);
  const total = clamp((Object.keys(weight) as ReviewDimension[]).reduce((a, k) => a + scores[k] * weight[k], 0));
  const notes: ReviewNote[] = (Object.keys(scores) as ReviewDimension[])
    .filter((k) => scores[k] < REVIEW_BAR)
    .sort((a, b) => scores[a] - scores[b])
    .map((k) => ({ dimension: k, score: scores[k], says: SAYS[k](track, k === 'harmony' ? ` (${h.clashes} of ${h.checked} strong notes)` : '') }));
  return { by: track.council?.lead?.name ?? null, scores, total, notes, revisions: [] };
}

/** Salts for a revision, derived from the song seed so every screen makes the same one. */
const HOOK_SALT = 0x5eed_0a11;
const PROG_SALT = 0x0c40_d5a1;

/**
 * Compose, listen, and send back what needs it. At most two rewrites: the hook (for harmony or
 * hook notes) and then the progression (if the melody still rubs). The best-scoring version airs.
 */
export function reviewAndRevise(compose: (revision?: PulseRevision) => PulseTrack, seed: number, taste?: PulseTaste | null): PulseTrack {
  let best = compose();
  let review = reviewSong(best, taste);
  const revisions: SongReview['revisions'] = [];
  const tries: Array<{ when: (r: SongReview) => boolean; rev: PulseRevision; what: string }> = [
    { when: (r) => r.scores.harmony < REVIEW_BAR || r.scores.hook < REVIEW_BAR, rev: { hookSalt: (seed ^ HOOK_SALT) >>> 0 || 1 }, what: 'rewrote the hook' },
    { when: (r) => r.scores.harmony < REVIEW_BAR, rev: { progressionSalt: (seed ^ PROG_SALT) >>> 0 || 1 }, what: 'chose a different progression' },
  ];
  let kept: PulseRevision = {};
  for (const t of tries) {
    if (!t.when(review)) continue;
    const cand = compose({ ...kept, ...t.rev });
    const cr = reviewSong(cand, taste);
    const keep = cr.total > review.total;
    revisions.push({ what: t.what, kept: keep, total: cr.total });
    if (keep) { best = cand; review = cr; kept = { ...kept, ...t.rev }; }
  }
  review.revisions = revisions;
  review.revision = kept;
  return stampReview(best, review);
}

/** Put the room's review (and its credit) on a song. Used for the shared song, and for a
 *  listener's personal copy composed with the shared song's decision. */
export function stampReview(track: PulseTrack, review: SongReview): PulseTrack {
  track.review = review;
  const done = review.revisions.filter((r) => r.kept);
  if (done.length && review.by) {
    const line = `Revised by ${review.by}: ${done.map((r) => r.what).join(', ')}`;
    track.creditsLine = track.creditsLine ? `${line} · ${track.creditsLine}` : line;
    for (const r of done) track.council.changes.push({ what: `Review: ${r.what}`, by: [review.by] });
  }
  return track;
}

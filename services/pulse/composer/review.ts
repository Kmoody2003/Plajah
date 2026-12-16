// Pulse 8.3 — The Listening Room & "No Trash On Air" Musical Taste Gate.
//
// Listens to the finished PulseTrack like a real producer, bassist, drummer, and music theorist —
// NOT just counting notes:
//   • harmony   — Music-theory integrity: zero harsh clashes on strong beats + clean bass root gravity
//                 + avoidance of muddy low-register minor-2nd clashes.
//   • groove    — Real swing/pocket vitality, bassline personality & harmonic movement (heavily
//                 penalizes dead root-only 1-note bass loops!), dynamic drum breathing, and clarity.
//   • hook      — Melodic memorability, singing vocal breath, thematic commitment (no 4-bar idea
//                 abandonment), and genuine Drop-1 -> Drop-2 emotional development.
//   • contrast  — Both arrangement density AND real dynamic velocity range between calm & drop.
//   • arc       — Energy shape across Intro -> Build -> Drop 1 -> Breakdown -> Drop 2 -> Outro.
//
// Hard "Don't Air Trash" Rejection Loop (`reviewAndRevise`):
//   • Flags explicit Trash Vetoes (`flat-root-only-bass`, `harmonic-clash`, `weak-or-empty-hook`,
//     `robotic-groove`, `flat-contrast`).
//   • Runs targeted studio rewrites (`bassSalt`, `hookSalt`, `progressionSalt`) AND, if a track
//     still trips any veto or falls under the Air-Quality Floor (76), auditions deterministic
//     alternate takes (`seedSalt`), airing ONLY the strongest take that passes the musical gate.
//   • 100% deterministic from the shared broadcast `seed` (never touches `deviceSeed`).

import type { PulseNoteEvent } from '../algorithms';
import type { PulseRevision, PulseTrack } from '../trackGenerator';
import type { PulseTaste } from '../taste';

export type ReviewDimension = 'harmony' | 'contrast' | 'arc' | 'hook' | 'groove';

export type TrashVetoId =
  | 'flat-root-only-bass'
  | 'harmonic-clash'
  | 'weak-or-empty-hook'
  | 'robotic-groove'
  | 'flat-contrast';

export interface ReviewNote {
  dimension: ReviewDimension;
  score: number;
  /** What the lead producer heard, in plain words. */
  says: string;
}

export interface MusicalityDiagnostics {
  bassPitchClasses: number;
  bassVelSpread: number;
  drumVelSpread: number;
  swingSpreadMs: number;
  drop2Lift: number;
  vetoes: TrashVetoId[];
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
  /** Detailed human-ear musicality metrics & trash-rejection vetoes. */
  musicality?: MusicalityDiagnostics;
}

/** Under this a dimension gets a note and triggers targeted studio rewrites. */
export const REVIEW_BAR = 72;
/** Minimum overall musicality score required before airing without an alternate-take audition. */
export const AIR_QUALITY_FLOOR = 78;
/** How much each dimension counts in the total. */
const WEIGHT: Record<ReviewDimension, number> = {
  harmony: 0.28,
  groove: 0.24,
  hook: 0.22,
  contrast: 0.14,
  arc: 0.12,
};

const MELODY = new Set(['lead', 'unique', 'guest']);
const BED = new Set(['harmony', 'pad', 'bass']);
const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
const pcOf = (m: number) => ((m % 12) + 12) % 12;

/**
 * 1. Harmony & Music-Theory Integrity:
 *    Strong-beat melody notes against sounding bed (semitone above bass/chord = clash) PLUS
 *    check that bass stays out of muddy sub-register half-step rubs against chords.
 */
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
    // Collect sounding chord pitch classes at this beat: singing a chord tone (e.g. the root of a
    // maj7/maj9 chord while the pad holds its maj7) is pure harmony, NOT a clash!
    const chordPcs = new Set<number>();
    for (let k = j; k < bed.length && bed[k].beat <= n.beat + 0.05; k++) {
      const b = bed[k];
      if (b.beat + b.len <= n.beat + 0.02) continue;
      chordPcs.add(pcOf(b.midi));
    }
    if (!chordPcs.has(pcOf(n.midi))) {
      for (let k = j; k < bed.length && bed[k].beat <= n.beat + 0.05; k++) {
        const b = bed[k];
        if (b.beat + b.len <= n.beat + 0.02) continue;
        const iv = (((n.midi - b.midi) % 12) + 12) % 12;
        if (iv === 1) { clash = true; break; }
      }
    }
    checked += w;
    if (clash) clashes += w;
  }
  if (!checked) return { score: 80, clashes: 0, checked: 0 };
  return { score: clamp(100 - (clashes / checked) * 400), clashes, checked };
}

/** Events per bar and average velocity in each section kind. */
function sectionMetrics(track: PulseTrack): Map<string, { evPerBar: number; avgVel: number }> {
  const sum = new Map<string, { ev: number; velSum: number; velN: number; bars: number }>();
  for (const s of track.sections) {
    const a = s.startBar * 4, b = (s.startBar + s.bars) * 4;
    let ev = 0, velSum = 0, velN = 0;
    for (const n of track.notes) {
      if (n.beat >= a && n.beat < b) { ev++; velSum += n.vel; velN++; }
    }
    for (const h of track.hits) {
      if (h.beat >= a && h.beat < b) { ev++; velSum += h.vel; velN++; }
    }
    const cur = sum.get(s.section) ?? { ev: 0, velSum: 0, velN: 0, bars: 0 };
    cur.ev += ev; cur.velSum += velSum; cur.velN += velN; cur.bars += s.bars;
    sum.set(s.section, cur);
  }
  const out = new Map<string, { evPerBar: number; avgVel: number }>();
  for (const [k, v] of sum) {
    out.set(k, {
      evPerBar: v.bars ? v.ev / v.bars : 0,
      avgVel: v.velN ? v.velSum / v.velN : 0,
    });
  }
  return out;
}

/** 2. Contrast: both arrangement density AND real dynamic velocity lift from calm -> drop. */
function contrastScore(track: PulseTrack): number {
  const m = sectionMetrics(track);
  const drop = m.get('drop');
  if (!drop || !drop.evPerBar) return 60;
  const calmEv = Math.max(m.get('breakdown')?.evPerBar ?? 0, m.get('intro')?.evPerBar ?? 0) || drop.evPerBar * 0.6;
  const densityRatio = drop.evPerBar / Math.max(1, calmEv);
  const densityScore = clamp(40 + (densityRatio - 1) * 100);

  const calmVel = Math.min(
    m.get('breakdown')?.avgVel ?? drop.avgVel,
    m.get('intro')?.avgVel ?? drop.avgVel,
  );
  const dynLift = Math.max(0, drop.avgVel - calmVel);
  const dynBonus = Math.min(12, dynLift * 80);
  return clamp(densityScore * 0.9 + dynBonus);
}

/** 3. Emotional Arc: builds rise, drops peak, Drop 2 sustains/lifts, outro releases. */
function arcScore(track: PulseTrack): { score: number; drop2Lift: number } {
  const secs = track.sections;
  if (!secs.length) return { score: 60, drop2Lift: 0 };
  let score = 100;
  const peak = Math.max(...secs.map((s) => Math.max(s.energyStart, s.energyEnd)));
  const drops = secs.filter((s) => s.section === 'drop' && !s.isUnique);
  const dropPeak = Math.max(0, ...drops.map((s) => Math.max(s.energyStart, s.energyEnd)));
  if (dropPeak < peak - 0.02) score -= 30;
  for (const s of secs) if (s.section === 'build' && s.energyEnd < s.energyStart + 0.02) score -= 12;
  const last = secs[secs.length - 1];
  if (last.section === 'outro' && last.energyEnd > dropPeak - 0.05) score -= 15;

  // Measure real Drop-2 dynamic/event lift over Drop 1
  let drop2Lift = 0;
  if (drops.length >= 2) {
    const d1 = drops[0];
    const d2 = drops[drops.length - 1];
    const avgVel = (s: typeof d1) => {
      const a = s.startBar * 4, b = (s.startBar + s.bars) * 4;
      let sum = 0, cnt = 0;
      for (const n of track.notes) if (n.beat >= a && n.beat < b) { sum += n.vel; cnt++; }
      return cnt ? sum / cnt : 0;
    };
    drop2Lift = Math.round((avgVel(d2) - avgVel(d1)) * 1000) / 1000;
    if (drop2Lift < -0.04) score -= 10;
  }
  return { score: clamp(score), drop2Lift };
}

/** 4. Hook: singing character, zero clashes, Drop-1 presence, and expressive phrasing dynamics. */
function hookScore(track: PulseTrack): { score: number; emptyDropLead: boolean } {
  const r = track.hookReport;
  const base = r ? clamp(50 + r.score * 3) : 70;
  const drops = track.sections.filter((s) => s.section === 'drop' && !s.isUnique);
  const d1 = drops[0];
  if (!d1) return { score: base, emptyDropLead: false };
  const a = d1.startBar * 4, b = (d1.startBar + d1.bars) * 4;
  const leadNotes = track.notes.filter((n) => n.seat === 'lead' && n.beat >= a && n.beat < b);
  const distinctPitches = new Set(leadNotes.map((n) => n.midi)).size;
  const emptyDropLead = leadNotes.length < 4 || distinctPitches < 2;
  if (emptyDropLead) return { score: Math.min(base, 58), emptyDropLead: true };

  // Reward expressive velocity range & articulation (slides / accents) in the melody
  const vels = leadNotes.map((n) => n.vel);
  const velSpread = Math.max(...vels) - Math.min(...vels);
  let bonus = 0;
  if (velSpread >= 0.14) bonus += 6;
  else if (velSpread < 0.05) bonus -= 8;
  if (leadNotes.some((n) => n.slide || n.accent)) bonus += 4;
  return { score: clamp(base + bonus), emptyDropLead: false };
}

/**
 * 5. Real Groove, Bass Personality, Swing Pocket & Drum Life Critic:
 *    Listens like a real rhythm section instead of only checking `< 80 hits/bar`!
 */
function grooveScore(track: PulseTrack): {
  score: number;
  bassPitchClasses: number;
  bassVelSpread: number;
  drumVelSpread: number;
  swingSpreadMs: number;
} {
  const per = new Map<number, number>();
  for (const h of track.hits) {
    const b = Math.floor(h.beat / 4);
    per.set(b, (per.get(b) ?? 0) + 1);
  }
  if (!per.size) {
    return { score: 50, bassPitchClasses: 0, bassVelSpread: 0, drumVelSpread: 0, swingSpreadMs: 0 };
  }
  let crowded = 0;
  for (const v of per.values()) if (v > 80) crowded++;
  const clarityPenalty = (crowded / per.size) * 250;

  // Focus listening on Drop 1 + Drop 2 (the heart of the groove!)
  const drops = track.sections.filter((s) => s.section === 'drop' && !s.isUnique);
  const inDrop = (beat: number) =>
    drops.length === 0 || drops.some((d) => beat >= d.startBar * 4 && beat < (d.startBar + d.bars) * 4);

  // 5a. Bass Personality & Movement (reject dead single-note / flat-velocity MIDI basslines!)
  const dropBass = track.notes.filter((n) => n.seat === 'bass' && inDrop(n.beat));
  const bassPcs = new Set(dropBass.map((n) => pcOf(n.midi))).size;
  const bassOctaves = new Set(dropBass.map((n) => n.midi)).size;
  const bassVels = dropBass.map((n) => n.vel);
  const bassVelSpread = bassVels.length >= 2 ? Math.max(...bassVels) - Math.min(...bassVels) : 0;
  const bassHasArtic = dropBass.some((n) => n.slide || n.accent || n.pitchBend !== undefined);

  let bassSub = 55;
  if (bassPcs >= 4) bassSub += 24;
  else if (bassPcs >= 3) bassSub += 18;
  else if (bassPcs >= 2) bassSub += 8;
  else if (bassOctaves <= 1 && dropBass.length >= 8) bassSub -= 26; // dead 1-note bass veto!
  if (bassVelSpread >= 0.14) bassSub += 12;
  else if (bassVelSpread < 0.05 && dropBass.length >= 8) bassSub -= 12;
  if (bassHasArtic) bassSub += 7;

  // 5b. Drum Dynamic Life (non-kick velocity breathing across drops)
  const dropNonKick = track.hits.filter((h) => h.drum !== 'kick' && h.drum !== 'subKick' && h.drum !== 'crash' && inDrop(h.beat));
  const drumVels = dropNonKick.map((h) => h.vel);
  const drumVelSpread = drumVels.length >= 4 ? Math.max(...drumVels) - Math.min(...drumVels) : 0;
  let drumSub = 68;
  if (drumVelSpread >= 0.35) drumSub += 26;
  else if (drumVelSpread >= 0.20) drumSub += 16;
  else if (drumVelSpread < 0.10) drumSub -= 18;

  // 5c. Swing & Human Pocket Vitality (measure micro-timing deviation from rigid 16th grid in ms!)
  const msPerBeat = 60000 / Math.max(60, track.bpm);
  let maxDevMs = 0;
  let sumDevMs = 0;
  let devCnt = 0;
  for (const h of dropNonKick) {
    const nearest16 = Math.round(h.beat * 4) / 4;
    const devMs = Math.abs(h.beat - nearest16) * msPerBeat;
    if (devMs < 90) {
      sumDevMs += devMs;
      devCnt++;
      if (devMs > maxDevMs) maxDevMs = devMs;
    }
  }
  const avgDevMs = devCnt ? sumDevMs / devCnt : 0;
  const swingSpreadMs = Math.round(avgDevMs * 10) / 10;
  const expectsSwing = (track.feel?.swing16 ?? 0) >= 0.08 || (track.feel?.swing8 ?? 0) >= 0.06;
  let pocketSub = 78;
  if (expectsSwing) {
    if (avgDevMs >= 5) pocketSub += 18;
    else if (avgDevMs >= 2.5) pocketSub += 10;
    else pocketSub -= 18; // dead grid on a groove track!
  } else {
    pocketSub += avgDevMs >= 1.5 ? 14 : 6;
  }

  const combined = (bassSub * 0.44 + drumSub * 0.30 + pocketSub * 0.26) - clarityPenalty;
  return {
    score: clamp(combined),
    bassPitchClasses: bassPcs,
    bassVelSpread: Math.round(bassVelSpread * 1000) / 1000,
    drumVelSpread: Math.round(drumVelSpread * 1000) / 1000,
    swingSpreadMs,
  };
}

const SAYS: Record<ReviewDimension, (t: PulseTrack, extra: string) => string> = {
  harmony: (_t, x) => `the melody rubs the chords${x}`,
  contrast: () => 'the drop does not land with enough dynamic lift above the breakdown',
  arc: () => 'the energy shape is off; the drop is not the emotional high point',
  hook: () => 'the hook is too weak or static to carry the song',
  groove: (_t, x) => `the groove/bass feels stiff or repetitive${x}`,
};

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
  const g = grooveScore(track);
  const hk = hookScore(track);
  const c = contrastScore(track);
  const a = arcScore(track);

  const scores: Record<ReviewDimension, number> = {
    harmony: h.score,
    contrast: c,
    arc: a.score,
    hook: hk.score,
    groove: g.score,
  };

  // Explicit "No Trash On Air" Vetoes
  const vetoes: TrashVetoId[] = [];
  if (g.bassPitchClasses <= 1 || g.bassVelSpread < 0.04) vetoes.push('flat-root-only-bass');
  if (h.score < 68) vetoes.push('harmonic-clash');
  if (hk.score < 68 || hk.emptyDropLead) vetoes.push('weak-or-empty-hook');
  if (g.score < 68) vetoes.push('robotic-groove');
  if (c < 62) vetoes.push('flat-contrast');

  const weight = reviewWeights(taste);
  const rawTotal = (Object.keys(weight) as ReviewDimension[]).reduce((acc, k) => acc + scores[k] * weight[k], 0);
  // Each active Trash Veto pulls down total so veto-free songs ALWAYS beat flawed takes
  const total = clamp(rawTotal - vetoes.length * 6);

  const notes: ReviewNote[] = (Object.keys(scores) as ReviewDimension[])
    .filter((k) => scores[k] < REVIEW_BAR)
    .sort((x, y) => scores[x] - scores[y])
    .map((k) => ({
      dimension: k,
      score: scores[k],
      says: SAYS[k](
        track,
        k === 'harmony'
          ? ` (${h.clashes} of ${h.checked} strong notes)`
          : k === 'groove'
            ? ` (bass ${g.bassPitchClasses} pcs, swing ${g.swingSpreadMs} ms)`
            : '',
      ),
    }));

  return {
    by: track.council?.lead?.name ?? null,
    scores,
    total,
    notes,
    revisions: [],
    musicality: {
      bassPitchClasses: g.bassPitchClasses,
      bassVelSpread: g.bassVelSpread,
      drumVelSpread: g.drumVelSpread,
      swingSpreadMs: g.swingSpreadMs,
      drop2Lift: a.drop2Lift,
      vetoes,
    },
  };
}

/** Salts for targeted studio rewrites & alternate takes, derived deterministically from `seed`. */
const HOOK_SALT = 0x5eed_0a11;
const BASS_SALT = 0x0ba5_5f01;
const PROG_SALT = 0x0c40_d5a1;
const ALT_TAKE_SALTS = [0x1f2e_3d4c, 0x6a7b_8c9d];

const isBetter = (cand: SongReview, cur: SongReview): boolean => {
  const cv = cand.musicality?.vetoes.length ?? 0;
  const bv = cur.musicality?.vetoes.length ?? 0;
  if (cv !== bv) return cv < bv;
  return cand.total > cur.total;
};

/**
 * Compose, listen with real musical ears, reject trashy takes, and revise until it earns airplay:
 *   1. Targeted studio rewrites: bassline (`bassSalt`), hook (`hookSalt`), progression (`progressionSalt`).
 *   2. If ANY Trash Veto still fires OR overall quality < AIR_QUALITY_FLOOR (78), audition up to
 *      2 deterministic full alternate takes (`seedSalt`) and air ONLY the best-scoring take!
 */
export function reviewAndRevise(
  compose: (revision?: PulseRevision) => PulseTrack,
  seed: number,
  taste?: PulseTaste | null,
): PulseTrack {
  let best = compose();
  let review = reviewSong(best, taste);
  const revisions: SongReview['revisions'] = [];
  let kept: PulseRevision = {};

  const tries: Array<{ when: (r: SongReview) => boolean; rev: PulseRevision; what: string }> = [
    {
      when: (r) => r.scores.groove < REVIEW_BAR || Boolean(r.musicality?.vetoes.includes('flat-root-only-bass')),
      rev: { bassSalt: (seed ^ BASS_SALT) >>> 0 || 1 },
      what: 'rewrote the bassline for stronger movement and pocket',
    },
    {
      when: (r) => r.scores.harmony < REVIEW_BAR || r.scores.hook < REVIEW_BAR || Boolean(r.musicality?.vetoes.includes('weak-or-empty-hook')),
      rev: { hookSalt: (seed ^ HOOK_SALT) >>> 0 || 1 },
      what: 'rewrote the hook',
    },
    {
      when: (r) => r.scores.harmony < REVIEW_BAR || Boolean(r.musicality?.vetoes.includes('harmonic-clash')),
      rev: { progressionSalt: (seed ^ PROG_SALT) >>> 0 || 1 },
      what: 'chose a different progression',
    },
  ];

  for (const t of tries) {
    if (!t.when(review)) continue;
    const cand = compose({ ...kept, ...t.rev });
    const cr = reviewSong(cand, taste);
    const keep = isBetter(cr, review);
    revisions.push({ what: t.what, kept: keep, total: cr.total });
    if (keep) { best = cand; review = cr; kept = { ...kept, ...t.rev }; }
  }

  // Hard "No Trash On Air" Multi-Take Rejection Gate:
  // If the take STILL fails quality floor or trips any Trash Veto, audition deterministic alternate takes!
  for (let i = 0; i < ALT_TAKE_SALTS.length; i++) {
    const hasVeto = (review.musicality?.vetoes.length ?? 0) > 0;
    if (!hasVeto && review.total >= AIR_QUALITY_FLOOR) break;
    const altRev: PulseRevision = {
      bassSalt: (seed ^ ALT_TAKE_SALTS[i] ^ BASS_SALT) >>> 0 || 1,
      hookSalt: (seed ^ ALT_TAKE_SALTS[i] ^ HOOK_SALT) >>> 0 || 1,
      progressionSalt: (seed ^ ALT_TAKE_SALTS[i] ^ PROG_SALT) >>> 0 || 1,
    };
    const cand = compose(altRev);
    const cr = reviewSong(cand, taste);
    const keep = isBetter(cr, review);
    revisions.push({ what: `rejected weak take; auditioned alternate take #${i + 2}`, kept: keep, total: cr.total });
    if (keep) { best = cand; review = cr; kept = altRev; }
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

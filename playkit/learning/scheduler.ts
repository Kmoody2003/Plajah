// playkit/learning/scheduler.ts
//
// Picks the next skill to practise from the mastery state: spaced review when recall decays, new learning at a desirable
// difficulty, misconception repair, interleaving, and a frustration guard. Deterministic given an rng.
// Plan: docs/games/lexicon-learning-loop-plan.md §4.

import type { MasteryTracker } from './mastery';
import type { Rng } from './challenges';

export type PickReason = 'review' | 'learn' | 'maintain' | 'repair' | 'momentum' | 'focus' | 'fallback';

export interface PickOptions {
  /** skill ids allowed in this game moment (e.g. the word skills when a Hushling falls) */
  candidates: readonly string[];
  rng?: Rng;
  now?: number;
  /** target P(known) for new learning; ≈ 70–80 % success */
  targetP?: number;
  /** skills an adult pinned as focus */
  focus?: readonly string[];
}

export interface Pick {
  skill: string;
  reason: PickReason;
  score: number;
  /** every scored candidate, for debugging and tests */
  scores: { skill: string; score: number; reason: PickReason }[];
}

export const W = {
  review: 1.2,
  reviewDepth: 2,
  learn: 1,
  repairPerTag: 0.5,
  focus: 0.6,
  repeatLast: 0.8,
  repeatPrev: 0.3,
  jitter: 0.12,
  settled: 0.1,
};

export function pickNextSkill(tracker: MasteryTracker, opts: PickOptions): Pick | null {
  const rng = opts.rng ?? Math.random;
  const now = opts.now ?? tracker.now();
  const targetP = opts.targetP ?? 0.65;
  const known = opts.candidates.filter((id) => tracker.graph.get(id));
  if (!known.length) return null;

  const recent = tracker.state.recent;
  const inCtx = recent.filter((a) => known.includes(a.s));
  const last = recent[recent.length - 1]?.s;
  const prev = recent[recent.length - 2]?.s;

  const unlocked = known.filter((id) => tracker.isUnlocked(id, now));
  if (!unlocked.length) {
    // nothing unlocked here yet: the easiest candidate, by grade then fewest prerequisites
    const easiest = [...known].sort((a, b) => {
      const A = tracker.graph.get(a)!, B = tracker.graph.get(b)!;
      return A.grade - B.grade || A.prereqs.length - B.prereqs.length;
    })[0]!;
    return { skill: easiest, reason: 'fallback', score: 0, scores: [] };
  }

  // frustration guard: two misses in a row in this context → a skill the learner is secure in, to win back momentum
  const lastTwo = inCtx.slice(-2);
  if (lastTwo.length === 2 && lastTwo.every((a) => !a.ok)) {
    const secure = unlocked
      .filter((id) => id !== last && ['secure', 'mastered', 'reviewing'].includes(tracker.label(id, now)))
      .sort((a, b) => tracker.effective(b, now) - tracker.effective(a, now));
    const easiest = secure[0] ?? [...unlocked].sort((a, b) => tracker.effective(b, now) - tracker.effective(a, now))[0]!;
    return { skill: easiest, reason: 'momentum', score: 0, scores: [] };
  }

  const tags = tracker.recentTags();
  const scores = unlocked.map((id) => {
    const node = tracker.graph.get(id)!;
    const eff = tracker.effective(id, now);
    const label = tracker.label(id, now);
    let score = 0;
    let reason: PickReason = 'learn';
    if (label === 'reviewing') {
      score += W.review + W.reviewDepth * Math.max(0, 0.85 - tracker.retention(id, now));
      reason = 'review';
    } else if (label === 'secure' || label === 'mastered') {
      score += W.settled;
      reason = 'maintain';
    } else {
      // closest to the target difficulty scores highest; a fresh frontier skill (low P, prerequisites met) still beats
      // re-practising what is already secure
      score += W.learn * Math.max(0.2, 1 - Math.abs(eff - targetP));
    }
    let repair = 0;
    for (const t of node.targets) { const c = tags.get(t) ?? 0; if (c >= 2) repair += W.repairPerTag * Math.min(c, 4) / 2; }
    if (repair > 0) { score += repair; if (reason !== 'review') reason = 'repair'; }
    if (opts.focus?.includes(id)) { score += W.focus; if (reason === 'learn' || reason === 'maintain') reason = 'focus'; }
    if (id === last) score -= W.repeatLast;
    else if (id === prev) score -= W.repeatPrev;
    score += rng() * W.jitter;
    return { skill: id, score, reason };
  });
  scores.sort((a, b) => b.score - a.score);
  const best = scores[0]!;
  return { skill: best.skill, reason: best.reason, score: best.score, scores };
}

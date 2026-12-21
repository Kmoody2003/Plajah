// playkit/learning/mastery.ts
//
// Per-skill mastery for games that teach: Bayesian Knowledge Tracing, plus forgetting (a memory half-life per skill),
// fluency (slow-but-right counts less) and misconception tags from diagnostic wrong answers. The state is plain JSON, so it can
// be cached locally and synced through Plajah's cloud game save. mergeLearner() combines two devices' copies.
// Plan: docs/games/lexicon-learning-loop-plan.md §3.

import { bktFor, type SkillGraph, type SkillNode } from './skillGraph';

export const DAY_MS = 86_400_000;
export const RECENT_CAP = 200;
/** retention below this on a secure/mastered skill = due for review */
export const REVIEW_RETENTION = 0.85;
export const SECURE_P = 0.85;
export const MASTERED_P = 0.95;
export const MASTERED_HALF_LIFE_D = 7;
export const UNLOCK_P = 0.6;

export interface SkillState {
  /** BKT posterior right after the last update (before forgetting) */
  pK: number;
  n: number;
  correct: number;
  /** +k = k right in a row, −k = k wrong in a row */
  streak: number;
  /** epoch ms of the last attempt; 0 = never practised */
  lastAt: number;
  /** memory half-life in days */
  halfLifeD: number;
  slowCorrect: number;
  /** misconception tag → times seen */
  mis: Record<string, number>;
  /** epoch ms when the skill first became secure */
  securedAt?: number;
}

export interface Attempt {
  /** skill id */
  s: string;
  ok: boolean;
  /** epoch ms */
  t: number;
  /** response time */
  ms?: number;
  /** misconception tag of the chosen wrong answer, or 'timeout' */
  tag?: string;
}

export interface LearnerState {
  v: 1;
  skills: Record<string, SkillState>;
  recent: Attempt[];
  updatedAt: number;
}

export type MasteryLabel = 'new' | 'practising' | 'secure' | 'mastered' | 'reviewing';

export const emptyLearner = (): LearnerState => ({ v: 1, skills: {}, recent: [], updatedAt: 0 });

const clamp01 = (x: number) => Math.max(0.001, Math.min(0.999, x));

/** Sanitises anything read from storage into a LearnerState (drops what doesn't fit). */
export function saneLearner(x: unknown): LearnerState {
  const out = emptyLearner();
  if (!x || typeof x !== 'object') return out;
  const o = x as Record<string, unknown>;
  const skills = o.skills && typeof o.skills === 'object' ? (o.skills as Record<string, unknown>) : {};
  for (const [id, raw] of Object.entries(skills)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const num = (k: string, d: number) => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? (r[k] as number) : d);
    const mis: Record<string, number> = {};
    if (r.mis && typeof r.mis === 'object') for (const [t, c] of Object.entries(r.mis as Record<string, unknown>)) if (typeof c === 'number' && c > 0) mis[t] = c;
    out.skills[id] = {
      pK: clamp01(num('pK', 0.1)), n: num('n', 0), correct: num('correct', 0), streak: num('streak', 0), lastAt: num('lastAt', 0),
      halfLifeD: Math.max(0.25, num('halfLifeD', 1)), slowCorrect: num('slowCorrect', 0), mis,
      ...(typeof r.securedAt === 'number' ? { securedAt: r.securedAt } : {}),
    };
  }
  if (Array.isArray(o.recent)) {
    for (const a of o.recent) {
      if (!a || typeof a !== 'object') continue;
      const r = a as Record<string, unknown>;
      if (typeof r.s !== 'string' || typeof r.ok !== 'boolean' || typeof r.t !== 'number') continue;
      out.recent.push({ s: r.s, ok: r.ok, t: r.t, ...(typeof r.ms === 'number' ? { ms: r.ms } : {}), ...(typeof r.tag === 'string' ? { tag: r.tag } : {}) });
    }
    out.recent = out.recent.slice(-RECENT_CAP);
  }
  out.updatedAt = typeof o.updatedAt === 'number' ? o.updatedAt : 0;
  return out;
}

/** Combines two copies of the same learner (two devices). Per skill the copy with more attempts wins (then the newer);
 *  attempt logs are unioned. Commutative, so either side can merge. */
export function mergeLearner(a: LearnerState, b: LearnerState): LearnerState {
  const out = emptyLearner();
  for (const id of new Set([...Object.keys(a.skills), ...Object.keys(b.skills)])) {
    const x = a.skills[id], y = b.skills[id];
    if (!x || !y) { out.skills[id] = { ...(x ?? y)!, mis: { ...(x ?? y)!.mis } }; continue; }
    const win = x.n !== y.n ? (x.n > y.n ? x : y) : x.lastAt !== y.lastAt ? (x.lastAt > y.lastAt ? x : y) : (x.pK >= y.pK ? x : y);
    const sec = [x.securedAt, y.securedAt].filter((v): v is number => typeof v === 'number');
    out.skills[id] = { ...win, mis: { ...win.mis }, ...(sec.length ? { securedAt: Math.min(...sec) } : {}) };
  }
  const seen = new Set<string>();
  out.recent = [...a.recent, ...b.recent]
    .filter((r) => { const k = `${r.t}|${r.s}|${r.ok}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((p, q) => p.t - q.t)
    .slice(-RECENT_CAP);
  out.updatedAt = Math.max(a.updatedAt, b.updatedAt);
  return out;
}

export interface RecordInput {
  skill: string;
  ok: boolean;
  /** response time in ms */
  ms?: number;
  /** tag of the chosen distractor; 'timeout' when the clock ran out */
  tag?: string | null;
  at?: number;
}

export class MasteryTracker {
  state: LearnerState;
  /** placement prior per skill (the game decides, e.g. from its difficulty setting) */
  priorFor: (s: SkillNode) => number;

  constructor(readonly graph: SkillGraph, state?: LearnerState, priorFor?: (s: SkillNode) => number, private clock: () => number = Date.now) {
    this.state = state ? saneLearner(state) : emptyLearner();
    this.priorFor = priorFor ?? ((s) => bktFor(s).pInit);
  }

  now(): number { return this.clock(); }

  prior(id: string): number {
    const s = this.graph.get(id);
    return s ? clamp01(this.priorFor(s)) : 0.1;
  }

  peek(id: string): SkillState | undefined { return this.state.skills[id]; }

  private ensure(id: string): SkillState {
    return (this.state.skills[id] ??= { pK: this.prior(id), n: 0, correct: 0, streak: 0, lastAt: 0, halfLifeD: 1, slowCorrect: 0, mis: {} });
  }

  /** Estimated recall (0..1) given time since last practice. 1 for a skill never practised (nothing to forget). */
  retention(id: string, now = this.now()): number {
    const s = this.state.skills[id];
    if (!s || !s.lastAt) return 1;
    const dtD = Math.max(0, now - s.lastAt) / DAY_MS;
    return Math.pow(2, -dtD / s.halfLifeD);
  }

  /** P(known) right now: the BKT posterior decayed toward the placement prior by forgetting. */
  effective(id: string, now = this.now()): number {
    const s = this.state.skills[id];
    const prior = this.prior(id);
    if (!s) return prior;
    const r = this.retention(id, now);
    // decay only pulls down: a skill known better than the prior forgets toward the prior, never below it
    return s.pK > prior ? s.pK * r + prior * (1 - r) : s.pK;
  }

  label(id: string, now = this.now()): MasteryLabel {
    const s = this.state.skills[id];
    if (!s || s.n === 0) return this.prior(id) >= SECURE_P ? 'secure' : 'new';
    const reachedSecure = s.pK >= SECURE_P;
    if (reachedSecure && this.retention(id, now) < REVIEW_RETENTION) return 'reviewing';
    if (s.pK >= MASTERED_P && s.halfLifeD >= MASTERED_HALF_LIFE_D) return 'mastered';
    if (reachedSecure) return 'secure';
    return 'practising';
  }

  /** Due for spaced review: it had been secure, and recall has decayed. */
  isDue(id: string, now = this.now()): boolean {
    return this.label(id, now) === 'reviewing';
  }

  isUnlocked(id: string, now = this.now()): boolean {
    const s = this.graph.get(id);
    if (!s) return false;
    return s.prereqs.every((p) => this.effective(p, now) >= UNLOCK_P);
  }

  /** Records one attempt and returns the skill's new state. */
  record(input: RecordInput): SkillState {
    const node = this.graph.get(input.skill);
    const at = input.at ?? this.now();
    const s = this.ensure(input.skill);
    const p = node ? bktFor(node) : { pInit: 0.1, pLearn: 0.15, pSlip: 0.1, pGuess: 0.2 };
    const prev = this.effective(input.skill, at);           // forgetting applies before the new evidence
    const gapD = s.lastAt ? Math.max(0, at - s.lastAt) / DAY_MS : 0;
    const slow = input.ok && node && typeof input.ms === 'number' && input.ms > node.fluencySec * 1000;

    // BKT update
    const post = input.ok
      ? (prev * (1 - p.pSlip)) / (prev * (1 - p.pSlip) + (1 - prev) * p.pGuess)
      : (prev * p.pSlip) / (prev * p.pSlip + (1 - prev) * (1 - p.pGuess));
    s.pK = clamp01(post + (1 - post) * p.pLearn);

    // memory half-life: spaced, effortful-but-successful recall grows it most; massed practice grows it little
    if (input.ok) {
      let factor = 1.15 + 1.3 * Math.min(gapD / s.halfLifeD, 1.5);
      if (slow) factor = 1 + (factor - 1) * 0.5;
      s.halfLifeD = Math.min(180, s.halfLifeD * factor);
    } else if (input.tag !== 'timeout' || s.n > 0) {
      s.halfLifeD = Math.max(0.25, s.halfLifeD * 0.5);
    }

    s.n += 1;
    if (input.ok) { s.correct += 1; s.streak = s.streak > 0 ? s.streak + 1 : 1; if (slow) s.slowCorrect += 1; }
    else s.streak = s.streak < 0 ? s.streak - 1 : -1;
    if (!input.ok && input.tag && input.tag !== 'timeout') s.mis[input.tag] = (s.mis[input.tag] ?? 0) + 1;
    s.lastAt = at;
    if (s.pK >= SECURE_P && s.securedAt === undefined) s.securedAt = at;

    // a secure answer on a harder skill is soft evidence for its prerequisites
    if (input.ok && s.pK >= SECURE_P && node) {
      for (const pre of node.prereqs) {
        const ps = this.ensure(pre);
        ps.pK = clamp01(ps.pK + (1 - ps.pK) * 0.05);
      }
    }

    this.state.recent.push({ s: input.skill, ok: input.ok, t: at, ...(typeof input.ms === 'number' ? { ms: Math.round(input.ms) } : {}), ...(input.tag ? { tag: input.tag } : {}) });
    if (this.state.recent.length > RECENT_CAP) this.state.recent.splice(0, this.state.recent.length - RECENT_CAP);
    this.state.updatedAt = at;
    return s;
  }

  /** Misconception tags in the last `window` attempts (timeouts excluded). */
  recentTags(window = 20): Map<string, number> {
    const m = new Map<string, number>();
    for (const a of this.state.recent.slice(-window)) if (!a.ok && a.tag && a.tag !== 'timeout') m.set(a.tag, (m.get(a.tag) ?? 0) + 1);
    return m;
  }

  /** Evidence of growth for a teacher / parent view (plan §8). */
  summary(now = this.now()): LearningSummary {
    const counts: Record<MasteryLabel, number> = { new: 0, practising: 0, secure: 0, mastered: 0, reviewing: 0 };
    const skills: SkillSummary[] = this.graph.skills.map((node) => {
      const s = this.state.skills[node.id];
      const label = this.label(node.id, now);
      counts[label] += 1;
      const top = s ? Object.entries(s.mis).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([tag, count]) => ({ tag, count })) : [];
      return {
        id: node.id, title: node.title, strand: node.strand, grade: node.grade, standards: node.standards, label,
        pKnown: Number(this.effective(node.id, now).toFixed(3)), retention: Number(this.retention(node.id, now).toFixed(3)),
        attempts: s?.n ?? 0, accuracy: s && s.n ? Number((s.correct / s.n).toFixed(3)) : null,
        effortful: s?.slowCorrect ?? 0, misconceptions: top, securedAt: s?.securedAt ?? null,
      };
    });
    const tagTotals = new Map<string, { count: number; skills: Set<string> }>();
    for (const [id, s] of Object.entries(this.state.skills)) for (const [tag, c] of Object.entries(s.mis)) {
      const e = tagTotals.get(tag) ?? { count: 0, skills: new Set<string>() };
      e.count += c; e.skills.add(id); tagTotals.set(tag, e);
    }
    const securedByWeek: Record<string, number> = {};
    for (const s of Object.values(this.state.skills)) if (s.securedAt) {
      const wk = weekKey(s.securedAt);
      securedByWeek[wk] = (securedByWeek[wk] ?? 0) + 1;
    }
    const attempts = this.state.recent.length;
    return {
      counts, skills, securedByWeek,
      topMisconceptions: [...tagTotals].sort((a, b) => b[1].count - a[1].count).slice(0, 5).map(([tag, e]) => ({ tag, count: e.count, skills: [...e.skills] })),
      recentAccuracy: attempts ? Number((this.state.recent.filter((a) => a.ok).length / attempts).toFixed(3)) : null,
    };
  }
}

export interface SkillSummary {
  id: string; title: string; strand: string; grade: number; standards: string[]; label: MasteryLabel;
  pKnown: number; retention: number; attempts: number; accuracy: number | null; effortful: number;
  misconceptions: { tag: string; count: number }[]; securedAt: number | null;
}
export interface LearningSummary {
  counts: Record<MasteryLabel, number>;
  skills: SkillSummary[];
  /** ISO-week key (e.g. 2026-W52) → skills that became secure that week */
  securedByWeek: Record<string, number>;
  topMisconceptions: { tag: string; count: number; skills: string[] }[];
  recentAccuracy: number | null;
}

/** ISO 8601 week key, UTC. */
export function weekKey(t: number): string {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7;                          // Mon = 0
  const thu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const y = thu.getUTCFullYear();
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const wk = 1 + Math.round(((thu.getTime() - jan4.getTime()) / DAY_MS - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${y}-W${String(wk).padStart(2, '0')}`;
}

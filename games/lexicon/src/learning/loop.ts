// Lexicon's learning loop: when an Unwritten falls, pick the skill to practise from the learner's mastery state, generate the
// challenge inside the same rescue card, choose how much help to show (worked examples that fade), then record the answer as
// evidence. Plan: docs/games/lexicon-learning-loop-plan.md. Pure logic (storage is injected) so it runs in Node tests.
import type { LexEntry, Rng } from '../../../../playkit/learning/challenges';
import { MasteryTracker, saneLearner, type LearnerState, type LearningSummary, type MasteryLabel } from '../../../../playkit/learning/mastery';
import { pickNextSkill, type PickReason } from '../../../../playkit/learning/scheduler';
import type { SkillNode, Verb } from '../../../../playkit/learning/skillGraph';
import { generate, type LearnChallenge } from './generators';
import { lexiconSkillGraph } from './skills';

export type Difficulty = 'explorer' | 'scribe' | 'scholar';

/** Placement: the difficulty sets where a learner starts, not a ceiling (plan §3). */
export function placementPrior(d: Difficulty, s: SkillNode): number {
  const g = s.grade;
  if (d === 'explorer') return g <= 1 ? 0.3 : g <= 3 ? 0.15 : 0.02;
  if (d === 'scribe') return g <= 3 ? 0.5 : g <= 5 ? 0.2 : 0.05;
  return g <= 5 ? 0.6 : 0.2;
}

/** Which verb an Unwritten's fall is (plan §4): word creatures → word skills, Numerals → maths, the rest → word weights. */
export function verbForEnemy(kind: string): Verb {
  if (kind === 'hushling' || kind === 'lurker') return 'rescue.word';
  if (kind === 'numeral' || kind === 'golem') return 'rescue.math';
  return 'rescue.weight';
}

const TIER_CAP: Record<Difficulty, number> = { explorer: 1, scribe: 2, scholar: 3 };

export interface LoopChallenge extends LearnChallenge {
  reason: PickReason;
  label: MasteryLabel;
  /** 0 none · 2 first-step nudge · 3 worked example of a sibling problem (plan §7) */
  hintLevel: 0 | 2 | 3;
  /** lines to show on the card before answering */
  hint: string[];
  /** multiply the rescue timer by this (generous while learning, brisk for review) */
  timerScale: number;
}

export interface AnswerResult {
  ok: boolean;
  tag: string | null;
  /** what to tell the player about their slip (null when right) */
  feedback: string | null;
  /** the worked solution, shown after a miss */
  steps: string[];
  label: MasteryLabel;
}

export interface LearningStore {
  load(): LearnerState | null;
  save(s: LearnerState): void;
}

export class LexiconLearning {
  readonly graph = lexiconSkillGraph();
  readonly tracker: MasteryTracker;
  private rng: Rng;

  constructor(private opts: { difficulty: Difficulty; store?: LearningStore; rng?: Rng; now?: () => number }) {
    this.rng = opts.rng ?? Math.random;
    this.tracker = new MasteryTracker(this.graph, opts.store?.load() ?? undefined, (s) => placementPrior(this.opts.difficulty, s), opts.now);
  }

  get difficulty(): Difficulty { return this.opts.difficulty; }
  setDifficulty(d: Difficulty) { this.opts.difficulty = d; }

  /** Replace the state (e.g. after merging a cloud copy). */
  replaceState(s: LearnerState) { this.tracker.state = saneLearner(s); }

  /** The challenge for an Unwritten of `enemyKind`, with story content preferred via `prefer`. */
  next(enemyKind: string, bank: readonly LexEntry[], prefer?: (e: LexEntry) => boolean, focus?: string[]): LoopChallenge {
    const verb = verbForEnemy(enemyKind);
    const candidates = this.graph.forVerb(verb).map((s) => s.id);
    const pick = pickNextSkill(this.tracker, { candidates, rng: this.rng, focus })!;
    const cap = TIER_CAP[this.opts.difficulty];
    const capped = bank.filter((e) => e.tier <= cap);
    const ctxBank = capped.length >= 8 ? capped : bank;
    const c = generate(pick.skill, { rng: this.rng, bank: ctxBank, prefer });

    const eff = this.tracker.effective(pick.skill);
    const label = this.tracker.label(pick.skill);
    let hintLevel: LoopChallenge['hintLevel'] = 0;
    let hint: string[] = [];
    if (label !== 'reviewing' && label !== 'mastered' && label !== 'secure') {
      if (eff < 0.3) {
        const sib = this.sibling(pick.skill, c, ctxBank);
        if (sib) { hintLevel = 3; hint = [`Watch: ${sib.prompt}`, ...sib.steps]; }
        else { hintLevel = 2; hint = [c.nudge]; }
      } else if (eff < 0.6) { hintLevel = 2; hint = [c.nudge]; }
    }
    const timerScale = label === 'reviewing' || label === 'mastered' ? 0.85 : label === 'secure' ? 1 : 1.3;
    return { ...c, reason: pick.reason, label, hintLevel, hint, timerScale };
  }

  /** A different item of the same skill, used as a worked example. Never one with the same answer. */
  private sibling(skill: string, c: LearnChallenge, bank: readonly LexEntry[]): LearnChallenge | null {
    const answer = c.choices[c.answer];
    for (let i = 0; i < 6; i++) {
      const s = generate(skill, { rng: this.rng, bank });
      if (s.prompt !== c.prompt && s.choices[s.answer] !== answer) return s;
    }
    return null;
  }

  /** Records the answer (choice −1 = the clock ran out) and persists. */
  record(c: LearnChallenge, choice: number, ms?: number): AnswerResult {
    const ok = choice === c.answer;
    const tag = ok ? null : choice < 0 ? 'timeout' : c.tags[choice] ?? null;
    this.tracker.record({ skill: c.skill, ok, ms, tag });
    this.opts.store?.save(this.tracker.state);
    return {
      ok, tag,
      feedback: ok ? null : choice < 0 ? 'Time ran out. Here is how it works.' : c.why[choice] ?? null,
      steps: c.steps,
      label: this.tracker.label(c.skill),
    };
  }

  summary(): LearningSummary { return this.tracker.summary(); }
}

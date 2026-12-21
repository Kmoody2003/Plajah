// playkit/learning/skillGraph.ts
//
// A skill graph for games that teach while they play (Lexicon first, Academia games next). A skill is the smallest thing a
// game can teach, check and diagnose on its own; prerequisites form a DAG. Pure data helpers: no DOM, runs in Node tests.
// Plan: docs/games/lexicon-learning-loop-plan.md §2.

export type Strand =
  | 'phonics' | 'spelling' | 'morphology' | 'vocabulary' | 'comprehension'
  | 'number' | 'operations' | 'algebra' | 'integration';

/** Where a skill can appear in play. Games map their own moments (an enemy falling, a gate) onto these. */
export type Verb = 'rescue.word' | 'rescue.math' | 'rescue.weight' | 'gate' | 'lyre' | 'lasso' | 'puzzle';

export interface BktParams {
  /** prior P(known) before any evidence (placement may override per learner) */
  pInit: number;
  /** P(learn) per practice opportunity */
  pLearn: number;
  /** P(wrong | known) */
  pSlip: number;
  /** P(right | not known) */
  pGuess: number;
}

export interface SkillNode {
  id: string;
  title: string;
  strand: Strand;
  /** typical US grade where it is taught; K = 0 */
  grade: number;
  /** alignment references, e.g. 'CCSS.1.OA.6', 'CCSS.RF.2.3b' */
  standards: string[];
  prereqs: string[];
  /** misconception tags this skill's practice is built to repair */
  targets: string[];
  verbs: Verb[];
  /** seconds; a correct answer slower than this counts as accurate but effortful */
  fluencySec: number;
  bkt?: Partial<BktParams>;
}

export const DEFAULT_BKT: BktParams = { pInit: 0.1, pLearn: 0.15, pSlip: 0.1, pGuess: 0.2 };

export const bktFor = (s: SkillNode): BktParams => ({ ...DEFAULT_BKT, ...s.bkt });

export class SkillGraph {
  readonly byId: ReadonlyMap<string, SkillNode>;
  constructor(readonly skills: readonly SkillNode[]) {
    this.byId = new Map(skills.map((s) => [s.id, s]));
  }
  get(id: string): SkillNode | undefined { return this.byId.get(id); }
  /** Skills usable in a verb. */
  forVerb(verb: Verb): SkillNode[] { return this.skills.filter((s) => s.verbs.includes(verb)); }
  /** Every prerequisite, transitively. */
  ancestors(id: string): Set<string> {
    const out = new Set<string>();
    const walk = (k: string) => { for (const p of this.byId.get(k)?.prereqs ?? []) if (!out.has(p)) { out.add(p); walk(p); } };
    walk(id);
    return out;
  }
  /** Problems with the graph: unknown prereqs, self-loops, cycles, duplicate ids, empty verbs. Empty = valid. */
  validate(): string[] {
    const errs: string[] = [];
    if (this.byId.size !== this.skills.length) errs.push('duplicate skill ids');
    for (const s of this.skills) {
      if (!s.verbs.length) errs.push(`${s.id}: no verbs`);
      for (const p of s.prereqs) {
        if (p === s.id) errs.push(`${s.id}: requires itself`);
        else if (!this.byId.has(p)) errs.push(`${s.id}: unknown prereq ${p}`);
      }
    }
    // cycle check (DFS colouring)
    const colour = new Map<string, 0 | 1 | 2>();
    const visit = (id: string, path: string[]): void => {
      const c = colour.get(id) ?? 0;
      if (c === 2) return;
      if (c === 1) { errs.push(`cycle: ${[...path, id].join(' → ')}`); return; }
      colour.set(id, 1);
      for (const p of this.byId.get(id)?.prereqs ?? []) if (this.byId.has(p)) visit(p, [...path, id]);
      colour.set(id, 2);
    };
    for (const s of this.skills) visit(s.id, []);
    return errs;
  }
}

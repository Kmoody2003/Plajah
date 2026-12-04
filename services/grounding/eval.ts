// Eval harness core (spec §7): run gold questions through the real pipeline and count. Lane-pluggable:
// pass a model and/or an embedder to measure that lane with the same questions.
import { ask } from './ask';
import { ingestText, newPack } from './ingest';
import { memoryStore } from './store';
import type { Answer, Embedder, GroundingModel } from './types';

export interface EvalQuestion {
  q: string;
  /** Strings that must appear inside a cited quote. Null = the sources do not answer this. */
  gold: string[] | null;
  conflict?: boolean;
}
export interface EvalPack { id: string; name: string; sources: { title: string; text: string }[]; questions: EvalQuestion[] }

export interface EvalReport {
  questions: number;
  /** Share of cites that overlap a gold passage. */
  citationPrecision: number;
  /** Share of gold passages that some cite reached. */
  recall: number;
  /** Share of unanswerable questions answered "not found". */
  notFoundCorrect: number;
  /** Share of answerable questions wrongly answered "not found". */
  falseNotFound: number;
  /** Share of shown claims whose quote is not at its stated place in the source. Must be 0. */
  brokenCites: number;
  unsupportedRemoved: number;
  conflictsCaught: number;
  msPerQuestion: number;
  failures: string[];
}

const ratio = (n: number, d: number) => (d ? n / d : 1);

export async function runEval(packs: EvalPack[], opts: { model?: GroundingModel; embedder?: Embedder } = {}): Promise<EvalReport> {
  let cites = 0, goodCites = 0, goldTotal = 0, goldHit = 0, unanswerable = 0, saidNotFound = 0;
  let answerable = 0, falseNot = 0, shown = 0, broken = 0, removed = 0, conflicts = 0, conflictsHit = 0, ms = 0, n = 0;
  const failures: string[] = [];
  const store = memoryStore();

  for (const spec of packs) {
    const pack = newPack(spec.name, 'eval', { id: spec.id, now: 0 });
    const docs = spec.sources.map(s => ingestText(pack.id, { ...s, ownerUid: 'eval', fetchedAt: 0 }).doc);
    pack.sourceIds = docs.map(d => d.source.id);
    for (const question of spec.questions) {
      const a: Answer = await ask({ question: question.q, pack, docs, viewer: { uid: 'eval' }, vectors: store, ...opts });
      n++; ms += a.ms; removed += a.removed.length;
      const quotes: string[] = [];
      for (const claim of a.claims) {
        shown++;
        for (const c of claim.cites) {
          const doc = docs.find(d => d.source.id === c.sourceId);
          if (!doc || doc.text.slice(c.start, c.end) !== c.quote) { broken++; failures.push(`${question.q} → broken cite`); }
          quotes.push(c.quote);
        }
      }
      if (question.conflict) {
        conflicts++;
        if (a.conflicts?.length) conflictsHit++; else failures.push(`${question.q} → disagreement not noticed`);
      }
      if (question.gold === null) {
        unanswerable++;
        if (!a.claims.length && a.notFound?.length) saidNotFound++;
        else failures.push(`${question.q} → should be "not found", got: ${a.claims.map(c => c.text).join(' | ')}`);
        cites += quotes.length;
        continue;
      }
      answerable++;
      if (!a.claims.length) { falseNot++; failures.push(`${question.q} → "not found" but the sources answer it`); }
      goldTotal += question.gold.length;
      const missed = question.gold.filter(g => !quotes.some(x => x.includes(g)));
      goldHit += question.gold.length - missed.length;
      for (const g of missed) failures.push(`${question.q} → missed “${g}”`);
      cites += quotes.length;
      goodCites += quotes.filter(x => question.gold!.some(g => x.includes(g))).length;
    }
  }

  return {
    questions: n,
    citationPrecision: ratio(goodCites, cites),
    recall: ratio(goldHit, goldTotal),
    notFoundCorrect: ratio(saidNotFound, unanswerable),
    falseNotFound: answerable ? falseNot / answerable : 0,
    brokenCites: shown ? broken / shown : 0,
    unsupportedRemoved: removed,
    conflictsCaught: ratio(conflictsHit, conflicts),
    msPerQuestion: ms / (n || 1),
    failures,
  };
}

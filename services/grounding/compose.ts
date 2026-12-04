// Composer: drop what is unsupported, keep what is partial with its flag, notice disagreements, set
// confidence, and say "not found" when nothing is left.
import { NEGATIONS, numbersIn, terms } from './text';
import type { Answer, Claim, Confidence, GroundingLane, ReceiptStep } from './types';

/** Two sentences about the same thing that give different numbers, or differ on a "not". */
export function disagree(a: string, b: string): boolean {
  const ta = new Set(terms(a).filter(t => !/\d/.test(t)));
  const tb = new Set(terms(b).filter(t => !/\d/.test(t)));
  const both = [...ta].filter(t => tb.has(t)).length;
  const either = new Set([...ta, ...tb]).size;
  if (!either || both < 3 || both / either < 0.6) return false;
  const na = numbersIn(a), nb = numbersIn(b);
  if (na.length && nb.length) return na.slice().sort().join() !== nb.slice().sort().join();
  return NEGATIONS.test(a) !== NEGATIONS.test(b);
}

export function findConflicts(claims: Claim[], others: { text: string; sourceId: string }[], titleOf: (id: string) => string): string[] {
  const out = new Set<string>();
  const seen = new Set<string>();
  for (const claim of claims) {
    for (const cite of claim.cites) {
      for (const o of others) {
        if (o.sourceId === cite.sourceId || !disagree(cite.quote, o.text)) continue;
        const key = [cite.quote, o.text].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        out.add(`“${titleOf(cite.sourceId)}” says: ${cite.quote} “${titleOf(o.sourceId)}” says: ${o.text}`);
      }
    }
  }
  return [...out];
}

export interface ComposeInput {
  question: string;
  checked: Claim[];
  lane: GroundingLane;
  receipt: ReceiptStep[];
  notFound?: string[];
  conflicts?: string[];
  costUsd?: number;
  ms: number;
}

export function compose(i: ComposeInput): Answer {
  const claims = i.checked.filter(c => c.verdict !== 'unsupported' && c.cites.length);
  const removed = i.checked.filter(c => !claims.includes(c));
  const notFound = claims.length ? (i.notFound ?? []) : [i.question];

  let confidence: Confidence = 'low';
  if (claims.length && !i.conflicts?.length) {
    const solid = claims.filter(c => c.verdict === 'supported').length / claims.length;
    if (solid === 1 && !removed.length && !notFound.length) confidence = 'high';
    else if (solid >= 0.5) confidence = 'medium';
    // Without a model the passages are found, not read: never claim more than medium.
    if (i.lane === 'no-model' && confidence === 'high') confidence = 'medium';
  }

  return {
    question: i.question,
    claims, removed, confidence,
    lane: i.lane,
    receipt: i.receipt,
    ...(notFound.length ? { notFound } : {}),
    ...(i.conflicts?.length ? { conflicts: i.conflicts } : {}),
    costUsd: i.costUsd ?? 0,
    ms: i.ms,
  };
}

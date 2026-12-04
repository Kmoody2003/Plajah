// Lane 4, no model: pick the sentences that bear on the question and quote them as they are.
// Also the shared "is there enough here to answer at all?" gate.
import { coverageOf, idf, type Hit, type Index } from './retrieve';
import { looksLikeInstruction, sentences, terms } from './text';
import type { Cite } from './types';

/** "How long / how many …" are question framing, not words a passage needs to contain. */
export const queryTerms = (question: string): string[] =>
  terms(question.replace(/\bhow\s+(?:many|much|long|often|far|deep|high|wide|old)\b/gi, 'how'));

export interface Candidate { text: string; cite: Cite; score: number; title?: string }

export interface ExtractOptions {
  maxClaims?: number;
  /** Share of the question (IDF-weighted) a sentence and its heading must cover. */
  minCoverage?: number;
}

/** Thresholds for bge-small; a different embedder needs its own, measured by the eval harness. */
export const STRONG_COSINE = 0.75;

export function candidates(index: Index, question: string, hits: Hit[], options: ExtractOptions = {}): Candidate[] {
  const q = queryTerms(question);
  if (!q.length) return [];
  const unique = [...new Set(q)];
  const min = options.minCoverage ?? 0.55;
  const out: Candidate[] = [];
  for (const hit of hits) {
    const heading = new Set(terms(hit.chunk.heading ?? ''));
    for (const s of sentences(hit.chunk.text)) {
      if (looksLikeInstruction(s.text) || /\?$/.test(s.text)) continue;
      const own = new Set(terms(s.text));
      if (own.size < 2) continue;
      const inSentence = unique.filter(t => own.has(t));
      if (!inSentence.length) continue;
      const together = new Set([...own, ...heading]);
      const coverage = coverageOf(index, q, together);
      const close = hit.cosine !== null && hit.cosine >= STRONG_COSINE && coverage >= 0.3;
      if (coverage < min && !close) continue;
      const weight = inSentence.reduce((a, t) => a + idf(index, t), 0);
      out.push({
        text: s.text,
        cite: { chunkId: hit.chunk.id, sourceId: hit.chunk.sourceId, quote: s.text, start: hit.chunk.start + s.start, end: hit.chunk.start + s.end },
        score: coverage * 2 + weight / (1 + Math.log(1 + own.size)) + (hit.cosine ?? 0),
      });
    }
  }
  out.sort((a, b) => b.score - a.score);
  // Overlapping chunks repeat sentences; keep one of each.
  const seen = new Set<string>();
  return out.filter(c => {
    const key = `${c.cite.sourceId}:${c.cite.start}`;
    const words = `${c.cite.sourceId}:${c.text.toLowerCase()}`;
    if (seen.has(key) || seen.has(words)) return false;
    seen.add(key); seen.add(words);
    return true;
  });
}

export function pickExtractive(all: Candidate[], options: ExtractOptions = {}): Candidate[] {
  if (!all.length) return [];
  const floor = all[0].score * 0.7;
  return all.filter(c => c.score >= floor).slice(0, options.maxClaims ?? 3);
}

/** Nothing retrieved comes near the question: say "not found" without asking any model. */
export function tooThin(index: Index, question: string, hits: Hit[]): boolean {
  const q = queryTerms(question);
  if (!hits.length) return true;
  return !hits.some(h => coverageOf(index, q, index.tf[index.chunks.indexOf(h.chunk)] ?? new Map()) >= 0.3
    || (h.cosine !== null && h.cosine >= STRONG_COSINE));
}

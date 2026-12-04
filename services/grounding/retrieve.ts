// Hybrid retrieval: BM25 keyword + vector, merged by reciprocal rank fusion, then a code reranker
// takes the top 30 down to 8. Pure: vectors are passed in already computed.
import { terms } from './text';
import type { Chunk } from './types';

export interface Hit {
  chunk: Chunk;
  /** Final ordering score. Only comparable within one query. */
  score: number;
  bm25: number;
  /** Cosine similarity, or null when this chunk has no vector from the query's model. */
  cosine: number | null;
  /** IDF-weighted share of the question's terms present in this passage (0–1). */
  coverage: number;
}

export interface Index {
  chunks: Chunk[];
  tf: Map<string, number>[];
  length: number[];
  avgLength: number;
  df: Map<string, number>;
}

export function buildIndex(chunks: Chunk[]): Index {
  const df = new Map<string, number>();
  const length: number[] = [];
  const tf = chunks.map(c => {
    const t = terms(`${c.heading ?? ''}\n${c.text}`);
    length.push(t.length);
    const m = new Map<string, number>();
    for (const w of t) m.set(w, (m.get(w) ?? 0) + 1);
    for (const w of m.keys()) df.set(w, (df.get(w) ?? 0) + 1);
    return m;
  });
  return { chunks, tf, length, df, avgLength: length.reduce((a, b) => a + b, 0) / (length.length || 1) };
}

/** Inverse document frequency; a term no passage contains scores highest, which lowers coverage. */
export function idf(index: Index, term: string): number {
  const n = index.chunks.length;
  const df = index.df.get(term) ?? 0;
  return Math.log(1 + (n - df + 0.5) / (df + 0.5));
}

export function coverageOf(index: Index, queryTerms: string[], present: { has(t: string): boolean }): number {
  const unique = [...new Set(queryTerms)];
  let total = 0, found = 0;
  for (const t of unique) {
    const w = idf(index, t);
    total += w;
    if (present.has(t)) found += w;
  }
  return total ? found / total : 0;
}

function bm25(index: Index, queryTerms: string[], i: number, k1 = 1.4, b = 0.75): number {
  let score = 0;
  for (const t of new Set(queryTerms)) {
    const f = index.tf[i].get(t);
    if (!f) continue;
    score += idf(index, t) * (f * (k1 + 1)) / (f + k1 * (1 - b + b * index.length[i] / (index.avgLength || 1)));
  }
  return score;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export interface RetrieveOptions {
  queryVector?: Float32Array;
  /** The model that made `queryVector`; chunks embedded by any other model are ignored for similarity. */
  embedModel?: string;
  candidates?: number;
  top?: number;
}

const RRF_K = 60;

export function retrieve(index: Index, query: string, options: RetrieveOptions = {}): Hit[] {
  const q = terms(query);
  const vec = options.queryVector;
  const hits: Hit[] = index.chunks.map((chunk, i) => ({
    chunk,
    score: 0,
    bm25: bm25(index, q, i),
    cosine: vec && chunk.embedding && chunk.embedModel === options.embedModel && chunk.embedding.length === vec.length
      ? cosine(vec, chunk.embedding) : null,
    coverage: coverageOf(index, q, index.tf[i]),
  }));

  const rrf = new Map<Hit, number>();
  const rank = (list: Hit[]) => list.forEach((h, r) => rrf.set(h, (rrf.get(h) ?? 0) + 1 / (RRF_K + r + 1)));
  rank(hits.filter(h => h.bm25 > 0).sort((a, b) => b.bm25 - a.bm25));
  rank(hits.filter(h => h.cosine !== null).sort((a, b) => b.cosine! - a.cosine!));

  const merged = [...rrf.keys()].sort((a, b) => rrf.get(b)! - rrf.get(a)!).slice(0, options.candidates ?? 30);

  // Rerank without a model: fused rank, plus how much of the question the passage covers, plus
  // question terms sitting next to each other (a cheap stand-in for phrase matching).
  const maxRrf = merged.length ? rrf.get(merged[0])! : 1;
  const bigrams = new Set(q.slice(1).map((t, i) => `${q[i]} ${t}`));
  for (const h of merged) {
    let near = 0;
    if (bigrams.size) {
      const t = terms(h.chunk.text);
      const seen = new Set(t.slice(1).map((w, i) => `${t[i]} ${w}`));
      near = [...bigrams].filter(b => seen.has(b)).length / bigrams.size;
    }
    h.score = rrf.get(h)! / maxRrf + h.coverage + 0.5 * near;
  }
  return merged.sort((a, b) => b.score - a.score).slice(0, options.top ?? 8);
}

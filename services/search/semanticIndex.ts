// Universal search index (server). Reads the public catalogs, embeds each entry once with the same
// bge-small model the grounding layer uses (services/grounding/embedModel.ts), and answers queries by
// meaning + words. Runs on the API's own CPU: no per-search fees and no outside search service.
// Until the model and first index are ready, queries are answered by word match alone.
import { QUERY_PREFIX } from '../grounding/embedModel';
import { fsList, fsQuery } from '../firebaseAdminRest';
import { embedTexts } from './nodeEmbedder';
import { rank, textHash, toSearchDoc, type CatalogName, type SearchDoc, type SearchHit, type SearchType } from './semanticCore';

const REFRESH_MS = 20 * 60 * 1000;
const BATCH = 16;

let docs: SearchDoc[] = [];
const vectors = new Map<string, Float32Array>();
const hashes = new Map<string, string>();
let builtAt = 0;
let building: Promise<void> | null = null;
let modelFailed = false;

async function embed(texts: string[]): Promise<Float32Array[]> {
  try { return await embedTexts(texts); }
  catch (e) { modelFailed = true; throw e; }
}

async function readCatalogs(): Promise<SearchDoc[]> {
  const q = (c: string, field: string, value: string | boolean, n = 1000) => fsQuery(c, [{ field, value }], n);
  const sources: Array<[CatalogName, Promise<Array<{ id: string; data: Record<string, any> }>>]> = [
    ['albums', q('albums', 'isPrivate', false, 2000)],
    ['videos', q('videos', 'isPrivate', false, 1500)],
    ['articles', q('articles', 'isPublic', true, 800)],
    ['games', fsList('games', { maxDocs: 500 })],
    ['worlds', q('worlds', 'status', 'PUBLISHED', 300)],
    ['web_apps', q('web_apps', 'isGlobalArchive', true, 300)],
    ['organizations', q('organizations', 'isPublic', true, 1500)],
  ];
  const now = Date.now();
  const out: SearchDoc[] = [];
  const seen = new Set<string>();
  for (const [name, rows] of sources) {
    for (const r of await rows.catch(() => [])) {
      const d = toSearchDoc(name, r.id, r.data, now);
      if (d && !seen.has(d.key)) { seen.add(d.key); out.push(d); }
    }
  }
  return out;
}

async function build(): Promise<void> {
  modelFailed = false; // a failed download gets another try on the next refresh
  const next = await readCatalogs();
  if (next.length) docs = next; // a failed read keeps the last good index
  builtAt = Date.now();
  if (modelFailed) return;
  const live = new Set(docs.map(d => d.key));
  for (const k of [...vectors.keys()]) if (!live.has(k)) { vectors.delete(k); hashes.delete(k); }
  const stale = docs.filter(d => hashes.get(d.key) !== textHash(d.text));
  for (let i = 0; i < stale.length; i += BATCH) {
    const part = stale.slice(i, i + BATCH);
    const vecs = await embed(part.map(d => d.text));
    part.forEach((d, j) => { vectors.set(d.key, vecs[j]); hashes.set(d.key, textHash(d.text)); });
    // Hand the event loop back between batches so requests are never held up by indexing.
    await new Promise(r => setImmediate(r));
  }
}

function ensureFresh(): void {
  if (building || Date.now() - builtAt < REFRESH_MS) return;
  building = build().catch(e => console.warn('[search] index build failed:', e?.message || e)).finally(() => { building = null; });
}

export interface UniversalSearchResult { hits: SearchHit[]; semantic: boolean; indexed: number }

export async function universalSearch(query: string, types?: SearchType[]): Promise<UniversalSearchResult> {
  ensureFresh();
  // The very first request waits for the catalog read (a few seconds), not for the model.
  if (!docs.length && building) await Promise.race([building, new Promise(r => setTimeout(r, 8000))]);
  let queryVec: Float32Array | null = null;
  if (!modelFailed && vectors.size > 0) {
    try { [queryVec] = await embed([QUERY_PREFIX + query]); } catch { queryVec = null; }
  }
  return { hits: rank(docs, vectors, query, queryVec, { types }), semantic: !!queryVec, indexed: vectors.size };
}

/** Start loading at boot so the first search has the model warm. */
export function warmUniversalSearch(): void { ensureFresh(); }

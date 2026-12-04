// The pipeline: scope + access → retrieve → answer → verify → compose, with a receipt of what happened.
import { readableSources } from './acl';
import { ANSWER_SYSTEM, answerPrompt, parseDraft } from './answerSchema';
import { chunkSource } from './chunker';
import { compose, findConflicts } from './compose';
import { candidates, pickExtractive, tooThin } from './extract';
import { buildIndex, retrieve } from './retrieve';
import { looksLikeInstruction } from './text';
import type { Answer, Chunk, Claim, Embedder, GroundingModel, Pack, ReceiptStep, SourceDoc, Viewer } from './types';
import { resolveCites, verifyClaim } from './verify';

export interface VectorCache {
  get(model: string, chunkIds: string[]): Promise<Map<string, Float32Array>>;
  put(model: string, vectors: [string, Float32Array][]): Promise<void>;
}

export interface AskInput {
  question: string;
  pack: Pack;
  docs: SourceDoc[];
  viewer: Viewer;
  /** Omit for keyword search only. */
  embedder?: Embedder;
  vectors?: VectorCache;
  /** Omit for the no-model lane. */
  model?: GroundingModel;
  /** Why this lane was chosen (lanes.ts), for the receipt. */
  laneWhy?: string;
  signal?: AbortSignal;
  onProgress?: (status: string) => void;
  now?: () => number;
}

const EMBED_BATCH = 16;

/** Give every chunk a vector from `embedder`, using the cache first. */
export async function embedChunks(
  chunks: Chunk[], embedder: Embedder, cache?: VectorCache,
  onProgress?: (done: number, total: number) => void, signal?: AbortSignal,
): Promise<number> {
  const todo = chunks.filter(c => c.embedModel !== embedder.id || !c.embedding);
  const cached = cache ? await cache.get(embedder.id, todo.map(c => c.id)) : new Map<string, Float32Array>();
  const missing: Chunk[] = [];
  for (const c of todo) {
    const v = cached.get(c.id);
    if (v) { c.embedding = v; c.embedModel = embedder.id; } else missing.push(c);
  }
  for (let i = 0; i < missing.length; i += EMBED_BATCH) {
    signal?.throwIfAborted();
    onProgress?.(i, missing.length);
    const batch = missing.slice(i, i + EMBED_BATCH);
    const vectors = await embedder.embed(batch.map(c => (c.heading ? `${c.heading}\n${c.text}` : c.text)), 'passage', signal);
    batch.forEach((c, k) => { c.embedding = vectors[k]; c.embedModel = embedder.id; });
    await cache?.put(embedder.id, batch.map((c, k) => [c.id, vectors[k]]));
  }
  if (missing.length) onProgress?.(missing.length, missing.length);
  return missing.length;
}

export async function ask(input: AskInput): Promise<Answer> {
  const now = input.now ?? (() => Date.now());
  const started = now();
  const receipt: ReceiptStep[] = [];
  const step = (kind: ReceiptStep['kind'], label: string, detail?: string, since?: number) =>
    receipt.push({ kind, label, ...(detail ? { detail } : {}), ...(since !== undefined ? { ms: now() - since } : {}) });
  const { question, pack, viewer, signal } = input;
  let model = input.model;
  if (model?.lane === 'plus-cloud' && pack.localOnly) {
    model = undefined;
    step('note', 'This pack stays on your devices, so the cloud was not used.');
  }
  step('lane', model ? model.label : 'Search only, no model', input.laneWhy);
  step('query', question);

  const docs = readableSources(pack, input.docs, viewer);
  const hidden = pack.sourceIds.length - docs.length;
  // Count only: naming a source the viewer may not read would leak it.
  if (hidden > 0) step('note', `${hidden} source${hidden === 1 ? '' : 's'} in this pack not open to you. Not searched.`);
  const byId = new Map(docs.map(d => [d.source.id, d]));
  const titleOf = (id: string) => byId.get(id)?.source.title ?? 'Source';
  const chunks = docs.flatMap(d => chunkSource(d));
  const index = buildIndex(chunks);

  let queryVector: Float32Array | undefined;
  if (input.embedder && chunks.length) {
    const t = now();
    try {
      const made = await embedChunks(chunks, input.embedder, input.vectors,
        (d, n) => input.onProgress?.(`Indexing ${d}/${n} passages on this device`), signal);
      [queryVector] = await input.embedder.embed([question], 'query', signal);
      step('retrieve', 'Meaning search on this device', `${input.embedder.id}; ${made} new passage${made === 1 ? '' : 's'} indexed`, t);
    } catch (e: any) {
      signal?.throwIfAborted();
      step('note', 'Meaning search was not available; used keyword search.', String(e?.message || e).slice(0, 160));
    }
    // Spec §8.5: the browser must never hold the embedder and a chat model at once.
    if (model?.lane === 'browser') await input.embedder.dispose?.();
  }

  let t = now();
  input.onProgress?.('Searching your sources');
  const hits = retrieve(index, question, { queryVector, embedModel: input.embedder?.id });
  step('retrieve', `Searched ${chunks.length} passage${chunks.length === 1 ? '' : 's'} in ${docs.length} source${docs.length === 1 ? '' : 's'}`, `kept the best ${hits.length}`, t);

  const done = (checked: Claim[], extra: { notFound?: string[]; conflicts?: string[] } = {}) => {
    const lane = model?.lane ?? 'no-model';
    return compose({ question, checked, lane, receipt, ms: now() - started, ...extra });
  };

  if (tooThin(index, question, hits)) {
    step('reject', 'Nothing in the sources is close enough to the question.');
    return done([]);
  }

  for (const id of new Set(hits.map(h => h.chunk.sourceId))) step('open', titleOf(id), `${hits.filter(h => h.chunk.sourceId === id).length} passage(s) read`);
  const unused = docs.filter(d => !hits.some(h => h.chunk.sourceId === d.source.id));
  if (unused.length) step('reject', `No matching passage in: ${unused.map(d => d.source.title).join(', ')}`);
  if (hits.some(h => looksLikeInstruction(h.chunk.text))) {
    step('note', 'A source contains text that reads like orders to the assistant. It is treated as text only.');
  }

  const found = candidates(index, question, hits);
  const chunksById = new Map(chunks.map(c => [c.id, c]));
  let checked: Claim[] | null = null;
  let notFound: string[] | undefined;

  if (model) {
    t = now();
    input.onProgress?.(`Reading with ${model.label}`);
    try {
      const reply = await model.call(ANSWER_SYSTEM, answerPrompt(question, hits, titleOf), 700, { json: true, temperature: 0.2 });
      signal?.throwIfAborted();
      const draft = parseDraft(reply);
      if (!draft) throw new Error('The model did not answer in the required form.');
      step('note', `The model proposed ${draft.claims.length} claim${draft.claims.length === 1 ? '' : 's'}.`, undefined, t);
      t = now();
      input.onProgress?.('Checking each claim against its passage');
      checked = [];
      // One at a time: the local lanes have one GPU.
      for (const c of draft.claims) {
        const { cites, misquoted } = resolveCites(c, hits);
        const claim = await verifyClaim(c.text, cites, chunksById, model.call);
        if (misquoted && !cites.length) claim.reasons = ['The quoted words are not in any passage.'];
        checked.push(claim);
        signal?.throwIfAborted();
      }
      notFound = draft.notFound;
    } catch (e: any) {
      signal?.throwIfAborted();
      step('note', 'The model could not answer, so passages are shown as they are.', String(e?.message || e).slice(0, 160));
      model = undefined;
      checked = null;
    }
  }

  if (!checked) {
    checked = [];
    for (const c of pickExtractive(found)) checked.push(await verifyClaim(c.text, [c.cite], chunksById));
  }

  const bad = checked.filter(c => c.verdict === 'unsupported');
  step('verify', `Checked ${checked.length} claim${checked.length === 1 ? '' : 's'} against the passages`, bad.length ? `removed ${bad.length}` : 'none removed', t);
  for (const c of bad) step('reject', `Removed: ${c.text}`, c.reasons?.join(' '));

  const conflicts = findConflicts(
    checked.filter(c => c.verdict !== 'unsupported'),
    found.map(c => ({ text: c.text, sourceId: c.cite.sourceId })),
    titleOf,
  );
  if (conflicts.length) step('note', 'The sources disagree. Both are shown.');
  return done(checked, { notFound, conflicts });
}

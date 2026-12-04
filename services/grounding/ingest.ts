// Turn text into a source in a pack. Extraction from PDFs/URLs happens before this (not built yet).
import { chunkSource, type ChunkOptions } from './chunker';
import { hashText } from './text';
import type { Chunk, PageSpan, Pack, Source, SourceDoc, SourceKind, SourceTier, SourceAcl } from './types';

export interface IngestInput {
  title: string;
  text: string;
  kind?: SourceKind;
  tier?: SourceTier;
  url?: string;
  pages?: PageSpan[];
  ownerUid: string;
  orgId?: string;
  acl?: SourceAcl;
  fetchedAt?: number;
}

export interface Ingested { doc: SourceDoc; chunks: Chunk[] }

/** The id depends on pack + title + content, so re-adding the same thing never duplicates it. */
export function ingestText(packId: string, input: IngestInput, options?: ChunkOptions): Ingested {
  const text = input.text.replace(/\r\n?/g, '\n');
  const contentHash = hashText(text);
  const source: Source = {
    id: `src_${hashText(`${packId}|${input.title}|${contentHash}`)}`,
    packId,
    kind: input.kind ?? 'upload',
    title: input.title,
    ...(input.url ? { url: input.url } : {}),
    tier: input.tier ?? 'user',
    fetchedAt: input.fetchedAt ?? Date.now(),
    contentHash,
    ownerUid: input.ownerUid,
    ...(input.orgId ? { orgId: input.orgId } : {}),
    ...(input.acl ? { acl: input.acl } : {}),
  };
  const doc: SourceDoc = { source, text, ...(input.pages ? { pages: input.pages } : {}) };
  return { doc, chunks: chunkSource(doc, options) };
}

export function newPack(name: string, ownerUid: string, opts: { id?: string; orgId?: string; localOnly?: boolean; now?: number } = {}): Pack {
  const now = opts.now ?? Date.now();
  return {
    id: opts.id ?? `pack_${hashText(`${ownerUid}|${name}|${now}`)}`,
    name, ownerUid,
    ...(opts.orgId ? { orgId: opts.orgId } : {}),
    sourceIds: [],
    // Private by default: the owner turns cloud on per pack.
    localOnly: opts.localOnly ?? true,
    createdAt: now, updatedAt: now,
  };
}

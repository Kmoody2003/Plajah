// Grounding layer — shared types (docs/GROUNDING_LAYER_SPEC.md §3).
// The rule: a claim may only exist in an answer if it points at a source passage.
import type { EvidenceTier } from '../livingKnowledge/types';

export type SourceKind =
  | 'upload' | 'tela-doc' | 'meeting' | 'pdf' | 'url' | 'org-file' | 'class-material'
  | 'scripture' | 'federal-data' | 'case-law' | 'pubmed' | 'web';

export type SourceTier = EvidenceTier | 'user' | 'web';

/** Who may read an org source besides its owner. Empty/absent = the owner only. */
export interface SourceAcl {
  uids?: string[];
  departmentIds?: string[];
  /** Every member of `orgId`. */
  orgWide?: boolean;
}

export interface Source {
  id: string;
  packId: string;
  kind: SourceKind;
  title: string;
  url?: string;
  tier: SourceTier;
  /** ms epoch; shown to the reader so a stale source is visible. */
  fetchedAt: number;
  contentHash: string;
  ownerUid: string;
  orgId?: string;
  acl?: SourceAcl;
}

/** Character offsets of one page inside a source's text. */
export interface PageSpan { page: number; start: number; end: number }

/** A source plus the text it was ingested from. Passages are slices of `text`. */
export interface SourceDoc {
  source: Source;
  text: string;
  pages?: PageSpan[];
}

export interface Chunk {
  id: string;
  sourceId: string;
  /** Always exactly `sourceDoc.text.slice(start, end)`. */
  text: string;
  start: number;
  end: number;
  page?: number;
  heading?: string;
  embedding?: Float32Array;
  /** '' until embedded. Vectors from different models are never compared. */
  embedModel: string;
}

export interface Pack {
  id: string;
  name: string;
  ownerUid: string;
  orgId?: string;
  sourceIds: string[];
  /** Local-only packs never go to a cloud lane. */
  localOnly: boolean;
  createdAt: number;
  updatedAt: number;
}

export type Verdict = 'supported' | 'partial' | 'unsupported';

export interface Cite {
  chunkId: string;
  sourceId: string;
  /** Verbatim text from the source. */
  quote: string;
  /** Offsets of `quote` in the SOURCE text (not the chunk), so a click can highlight it. */
  start: number;
  end: number;
}

export interface Claim {
  text: string;
  cites: Cite[];
  verdict: Verdict;
  /** Why a claim is only partial or was removed. Plain words, shown to the reader. */
  reasons?: string[];
}

export type GroundingLane = 'desktop' | 'browser' | 'plus-cloud' | 'no-model';

export type ReceiptKind = 'lane' | 'query' | 'retrieve' | 'open' | 'reject' | 'verify' | 'note';

export interface ReceiptStep {
  kind: ReceiptKind;
  label: string;
  detail?: string;
  ms?: number;
}

export type Confidence = 'high' | 'medium' | 'low';

export interface Answer {
  question: string;
  claims: Claim[];
  /** Claims the verifier removed. Kept so the UI can say how many and why. */
  removed: Claim[];
  confidence: Confidence;
  lane: GroundingLane;
  receipt: ReceiptStep[];
  /** Questions or parts of the question the sources do not answer. */
  notFound?: string[];
  /** Sources that appear to disagree. Plain words. */
  conflicts?: string[];
  /** Money spent on this answer. 0 on local lanes. */
  costUsd: number;
  ms: number;
}

/** Turns text into vectors. `id` names the model and is stored on every vector. */
export interface Embedder {
  id: string;
  embed(texts: string[], kind: 'query' | 'passage', signal?: AbortSignal): Promise<Float32Array[]>;
  dispose?(): Promise<void>;
}

/** The same call shape as services/ai (`LaneFn`), so existing lanes plug straight in. */
export type GroundingModelFn = (
  system: string, user: string, maxTokens?: number,
  opts?: { json?: boolean; temperature?: number },
) => Promise<string>;

export interface GroundingModel {
  lane: Exclude<GroundingLane, 'no-model'>;
  label: string;
  call: GroundingModelFn;
}

export interface Viewer {
  uid: string;
  orgId?: string;
  departmentIds?: string[];
}

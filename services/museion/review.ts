// Peer review model: what is stored, what each reader may see, and how a paper's standing is worked out.
// Shared by the server (routes/museion.ts) and the screens. No single "trust score" anywhere: standing is a
// plain statement of what has happened.
import type { LedgerEntry } from './ledger';

export const KINDS = {
  PAPER: 'Paper', PREPRINT: 'Preprint', PROTOCOL: 'Study plan', DATASET: 'Dataset',
  REPLICATION: 'Replication', NULL_RESULT: 'Null result', FIELD_LOG: 'Field or lab log',
} as const;
export type PaperKind = keyof typeof KINDS;
export const DISCIPLINES: Record<string, string> = {
  physics: 'Physics', chemistry: 'Chemistry', biology: 'Biology', medicine: 'Medicine', neuroscience: 'Neuroscience', cs: 'Computer Science',
  engineering: 'Engineering', mathematics: 'Mathematics', data: 'Data Science', astronomy: 'Astronomy', earth: 'Earth Science', environment: 'Environment',
  networks: 'Networks', archaeology: 'Archaeology', history: 'World History', architecture: 'Architecture', linguistics: 'Linguistics',
};
export const CRITERIA = {
  methods: 'Methods could be followed by someone else', data: 'Data is available and matches the paper', statistics: 'Statistics are right for the question',
  claims: 'Claims stay within the evidence', references: 'References exist and say what is claimed',
} as const;
export type Criterion = keyof typeof CRITERIA;
export type Mark = 'YES' | 'PARTLY' | 'NO' | 'NOT_CHECKED';
export const VERDICTS = { SOUND: 'Sound as it is', MINOR: 'Sound after small changes', MAJOR: 'Needs major changes', UNSOUND: 'The evidence does not support it' } as const;
export type Verdict = keyof typeof VERDICTS;
export const OUTCOMES = { CONFIRMED: 'Same result', PARTIAL: 'Partly the same', FAILED: 'Different result', INCONCLUSIVE: 'Could not tell' } as const;
export type Outcome = keyof typeof OUTCOMES;
export const CONCERNS = { DATA: 'Data', STATISTICS: 'Statistics', REFERENCES: 'References', IMAGES: 'Images', METHODS: 'Methods', OVERLAP: 'Overlap with other work' } as const;
export type ConcernKind = keyof typeof CONCERNS;

/** An author has this long to answer a question before readers see it. */
export const REPLY_WINDOW_MS = 7 * 86_400_000;
export const REVIEWS_NEEDED = 2;

export interface Version {
  n: number; at: number; title: string; abstract: string; paperUrl?: string; dataUrl?: string; codeUrl?: string;
  /** SHA-256 seals the author attached (raw data, study plan, manuscript). */
  seals?: string[];
  aiUse: string; conflicts: string; changes?: string;
}
export interface Reply { at: number; text: string }
export interface Review {
  id: string; uid: string; name: string; signed: boolean; version: number; at: number;
  marks: Record<Criterion, Mark>; verdict: Verdict; strengths: string; problems: string; conflicts: string; aiUse: string;
  reply?: Reply; hidden?: string;
}
export interface Replication {
  id: string; uid: string; name: string; version: number; at: number; outcome: Outcome; method: string; result: string; evidenceUrl?: string; conflicts: string;
  reply?: Reply; hidden?: string;
}
export interface Concern {
  id: string; uid: string; name: string; signed: boolean; version: number; at: number; kind: ConcernKind; text: string; evidenceUrl?: string;
  logged?: boolean; reply?: Reply; resolvedAt?: number; hidden?: string;
}
export interface Paper {
  id: string; uid: string; authorName: string; coauthors: string[]; kind: PaperKind; discipline: string; createdAt: number; updatedAt: number;
  versions: Version[]; reviews: Review[]; replications: Replication[]; concerns: Concern[]; ledger: LedgerEntry[];
  withdrawn?: { at: number; reason: string }; hidden?: string;
}

export interface Standing {
  stage: 'WITHDRAWN' | 'AWAITING' | 'IN_REVIEW' | 'CHANGES_ASKED' | 'REVIEWED';
  label: string; reviews: number; replications: Record<Outcome, number>; openQuestions: number;
}
export function standingOf(p: Pick<Paper, 'versions' | 'reviews' | 'replications' | 'concerns' | 'withdrawn'>): Standing {
  const latest = p.versions.length;
  const live = p.reviews.filter(r => !r.hidden && r.version === latest);
  const replications = { CONFIRMED: 0, PARTIAL: 0, FAILED: 0, INCONCLUSIVE: 0 };
  for (const r of p.replications) if (!r.hidden) replications[r.outcome]++;
  const openQuestions = p.concerns.filter(c => !c.hidden && !c.resolvedAt).length;
  const asked = live.some(r => r.verdict === 'MAJOR' || r.verdict === 'UNSOUND');
  const stage = p.withdrawn ? 'WITHDRAWN' : asked ? 'CHANGES_ASKED' : live.length >= REVIEWS_NEEDED ? 'REVIEWED' : live.length ? 'IN_REVIEW' : 'AWAITING';
  const label = { WITHDRAWN: 'Withdrawn by the author', AWAITING: 'Waiting for reviewers', IN_REVIEW: `${live.length} of ${REVIEWS_NEEDED} reviews in`, CHANGES_ASKED: 'Reviewers asked for changes', REVIEWED: `Reviewed by ${live.length}` }[stage];
  return { stage, label, reviews: live.length, replications, openQuestions };
}

export const concernIsPublic = (c: Concern, now: number) => !c.hidden && (!!c.reply || !!c.resolvedAt || now - c.at >= REPLY_WINDOW_MS);

export type Viewed<T> = Omit<T, 'uid'> & { mine: boolean };
export type PaperView = Omit<Paper, 'uid' | 'reviews' | 'replications' | 'concerns'> & {
  mine: boolean; authorId: string; standing: Standing; reviews: Viewed<Review>[]; replications: Viewed<Replication>[]; concerns: (Viewed<Concern> & { publicAt: number; isPublic: boolean })[];
};
/** The paper as one reader may see it. Unsigned reviewers are never named, not even to the author. */
export function viewFor(p: Paper, viewer: string | null, now: number): PaperView {
  const alias = new Map<string, string>();
  for (const r of p.reviews) if (!r.signed && !alias.has(r.uid)) alias.set(r.uid, `Reviewer ${alias.size + 1}`);
  const strip = <T extends { uid: string; name: string }>(x: T, name: string): Viewed<T> => { const { uid, ...rest } = x; return { ...rest, name, mine: uid === viewer } as Viewed<T>; };
  const author = p.uid === viewer;
  const concerns = p.concerns.filter(c => !c.hidden && (concernIsPublic(c, now) || author || c.uid === viewer));
  const { uid, ...rest } = p;
  return {
    ...rest, authorId: uid, mine: author,
    reviews: p.reviews.filter(r => !r.hidden).map(r => strip(r, r.signed ? r.name : alias.get(r.uid)!)),
    replications: p.replications.filter(r => !r.hidden).map(r => strip(r, r.name)),
    concerns: concerns.map(c => ({ ...strip(c, c.signed ? c.name : 'A reader'), publicAt: c.at + REPLY_WINDOW_MS, isPublic: concernIsPublic(c, now) })),
    // Counts must not hint at a question the reader can't see yet.
    standing: standingOf({ ...p, concerns: p.concerns.filter(c => concernIsPublic(c, now)) }),
  };
}

export interface PaperCard { id: string; title: string; authorName: string; kind: PaperKind; discipline: string; updatedAt: number; versions: number; hasData: boolean; standing: Standing; mine: boolean }
export function cardFor(p: Paper, viewer: string | null, now: number): PaperCard {
  const v = p.versions[p.versions.length - 1];
  return { id: p.id, title: v.title, authorName: p.authorName, kind: p.kind, discipline: p.discipline, updatedAt: p.updatedAt, versions: p.versions.length, hasData: !!v.dataUrl, mine: p.uid === viewer, standing: viewFor(p, viewer, now).standing };
}
export interface ContributorRecord { uid: string; name: string; papers: number; signedReviews: { paperId: string; title: string; at: number }[]; unsignedReviews: number; replications: { paperId: string; title: string; at: number; outcome: Outcome }[] }

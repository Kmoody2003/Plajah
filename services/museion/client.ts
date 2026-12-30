// Browser client for Museion peer review and seals (routes/museion.ts).
import { auth } from '../backendService';
import type { CreditRecord } from './credit';
import type { ContributorRecord, PaperCard, PaperView } from './review';
import type { Batch, Profile, ProjectCard, ProjectView, Reading, RequestView, ReviewAsk, Reviewer, SourceView, Stage } from './project';
import type { ReviewView } from './lab';
import type { Affiliation, CampusView, OfficeProject, Published } from './campus';
import type { PublicProof } from '../ledger/publicProof';

export interface Seal { sha256: string; label: string; kind: 'DATA' | 'PLAN' | 'CODE' | 'PAPER'; bytes: number; at: number; name: string; already?: boolean }
let tokenOverride: (() => Promise<string | null>) | null = null;
/** Lets a lab or test supply a token without Firebase. */
export function configureMuseionClient(o: { token: () => Promise<string | null> }) { tokenOverride = o.token; }

const token = async () => { try { return tokenOverride ? await tokenOverride() : (await auth?.currentUser?.getIdToken()) ?? null; } catch { return null; /* read as signed out */ } };
/** Reads a public OSF project without an OSF key, through our server (routes/museionOsf.ts). Files come straight from OSF's storage. */
export const osfFetch = async (url: string, init?: RequestInit): Promise<Response> => {
  const file = url.startsWith('https://files.osf.io/'); let r: Response;
  for (let i = 0; ; i++) {
    const t = await token(); r = await fetch(`/api/museion/osf/${file ? 'file' : 'read'}?u=${encodeURIComponent(url)}`, { headers: t ? { Authorization: `Bearer ${t}` } : {}, signal: init?.signal });
    // Our own per-minute limit, not OSF's: a large project simply waits its turn.
    if (r.status !== 429 || r.headers.get('X-From-Osf') || r.headers.get('RateLimit-Remaining') !== '0' || i > 5) break;
    await new Promise(z => setTimeout(z, 1000 * Math.min(60, Number(r.headers.get('RateLimit-Reset')) || 15) + 500)); init?.signal?.throwIfAborted();
  }
  if (!file && r.headers.get('X-From-Osf')) return r;
  const j: any = await r.json().catch(() => null); if (!r.ok || !j?.url) throw new Error(j?.error || 'Plajah could not reach OSF. Try again shortly.');
  return fetch(j.url, { signal: init?.signal, credentials: 'omit' });
};
async function call<T>(path: string, body?: unknown): Promise<T> {
  const t = await token();
  let r: Response;
  try {
    r = await fetch(`/api/museion${path}`, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('Could not reach Museion. Check your connection and try again.'); }
  const data: any = await r.json().catch(() => null);
  if (!r.ok || !data) throw new Error(data?.error || 'Museion is not answering right now. Try again shortly.');
  return data as T;
}
const at = (id: string) => `/papers/${encodeURIComponent(id)}`;
const on = (id: string) => `/projects/${encodeURIComponent(id)}`;
export type Project = { project: ProjectView & { stage: Stage } };
export interface Me { who: string; name: string; orcid: string | null; orcidName: string | null; asked: string | null; link: string; orcidSignIn: boolean; campuses: Affiliation[]; offices: { id: string; name: string }[]; offer: { id: string; name: string; domain: string } | null }
type P = Promise<{ paper: PaperView }>;

export const museionApi = {
  papers: (q: { discipline?: string; kind?: string; queue?: boolean } = {}) => {
    const s = new URLSearchParams(Object.entries({ discipline: q.discipline, kind: q.kind, queue: q.queue ? '1' : '' }).filter((e): e is [string, string] => !!e[1]));
    return call<{ papers: PaperCard[] }>(`/papers${s.size ? `?${s}` : ''}`);
  },
  paper: (id: string): P => call(at(id)),
  submit: (b: object): P => call('/papers', b),
  version: (id: string, b: object): P => call(`${at(id)}/versions`, b),
  review: (id: string, b: object): P => call(`${at(id)}/reviews`, b),
  replicate: (id: string, b: object): P => call(`${at(id)}/replications`, b),
  reviewers: (id: string) => call<{ people: Reviewer[] }>(`${at(id)}/reviewers`),
  askReviewer: (id: string, uid: string) => call<{ people: Reviewer[] }>(`${at(id)}/reviewers`, { uid }),
  asks: () => call<{ asks: Pick<ReviewAsk, 'paperId' | 'title' | 'from' | 'at'>[] }>('/asks'),
  declineAsk: (paperId: string) => call(`/asks/${encodeURIComponent(paperId)}/no`, {}),
  ask: (id: string, b: object): P => call(`${at(id)}/concerns`, b),
  settle: (id: string, cid: string): P => call(`${at(id)}/concerns/${encodeURIComponent(cid)}/resolve`, {}),
  reply: (id: string, on: 'reviews' | 'replications' | 'concerns', itemId: string, text: string): P => call(`${at(id)}/reply`, { on, itemId, text }),
  withdraw: (id: string, reason: string): P => call(`${at(id)}/withdraw`, { reason }),
  person: (uid: string) => call<{ person: ContributorRecord }>(`/people/${encodeURIComponent(uid)}`),
  seal: (b: { sha256: string; label: string; kind: Seal['kind']; bytes: number }) => call<{ seal: Seal }>('/seals', b),
  seals: () => call<{ seals: Seal[] }>('/seals'),
  verifySeal: (sha256: string) => call<{ seals: Pick<Seal, 'at' | 'name' | 'kind'>[] }>(`/seals/verify/${sha256}`),

  projects: () => call<{ projects: ProjectCard[] }>('/projects'),
  publicProjects: (discipline?: string) => call<{ projects: ProjectCard[] }>(`/projects/public${discipline ? `?discipline=${encodeURIComponent(discipline)}` : ''}`),
  project: (id: string) => call<Project>(on(id)),
  start: (b: object) => call<Project>('/projects', b),
  bringIn: (b: object) => call<Project>('/projects/import', b), sendPiece: (id: string, n: number, text: string) => call<{ ok: true }>(`${on(id)}/import/${n}`, { text }), piece: (id: string, n: number) => call<{ text: string | null }>(`${on(id)}/import/${n}`),
  join: (code: string) => call<Project>('/projects/join', { code }),
  /** plan, tasks, logs, links, figures, visibility, invite, members */
  act: (id: string, what: string, b: object) => call<Project>(`${on(id)}/${what}`, b),
  addSource: (id: string, b: object) => call<Project & { sourceId: string; key?: string }>(`${on(id)}/sources`, b),
  onSource: (id: string, sid: string, what: 'readings' | 'pull' | 'key' | 'stop', b: object = {}) => call<Project & { added?: number; key?: string }>(`${on(id)}/sources/${encodeURIComponent(sid)}/${what}`, b),
  batches: (id: string, sid: string, q: { before?: number; after?: number } = {}) => call<{ source: SourceView; batches: Batch[] }>(`${on(id)}/sources/${encodeURIComponent(sid)}/batches?before=${q.before ?? ''}&after=${q.after ?? ''}`),
  room: (id: string) => call<{ roomId: string }>(`${on(id)}/room`, {}), docsOpen: (id: string) => call<{ ok: true }>(`${on(id)}/docs/open`, {}),
  refs: (id: string) => call<{ text: string; at: string }>(`${on(id)}/refs`), saveRefs: (id: string, text: string, at: string) => call<{ count: number; at: string }>(`${on(id)}/refs`, { text, at }),
  reviewing: (token: string) => call<{ review: ReviewView }>(`/reviewing/${encodeURIComponent(token)}`), reviewReadings: (token: string, n: number, from: number) => call<{ readings: Reading[]; next: number | null }>(`/reviewing/${encodeURIComponent(token)}/readings/${n}?from=${from}`),
  profile: () => call<{ profile: Profile | null; name: string }>('/profile'),
  saveProfile: (b: object) => call<{ profile: Profile }>('/profile', b),
  requests: (q: { kind?: string; discipline?: string } = {}) => call<{ requests: RequestView[] }>(`/requests?${new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]))}`),
  request: (b: object) => call<{ request: RequestView }>('/requests', b),
  answer: (id: string, text: string) => call<{ request: RequestView }>(`/requests/${encodeURIComponent(id)}/answers`, { text }),
  close: (id: string) => call<{ request: RequestView }>(`/requests/${encodeURIComponent(id)}/close`, {}),
  matches: (id: string) => call<{ people: { uid: string; name: string; headline: string; place: string; reasons: string[] }[] }>(`/requests/${encodeURIComponent(id)}/matches`),
  pastProjects: () => call<{ projects: { id: string; title: string; until: number }[] }>('/past-projects'),
  mine: (id: string) => call<{ record: CreditRecord }>(`${on(id)}/mine`),
  claim: (id: string, b: { part: string; note: string }) => call<Partial<Project> & { claimed?: boolean }>(`${on(id)}/claims`, b),
  sayOnClaim: (id: string, cid: string, b: { agree: boolean; why?: string }) => call<Project>(`${on(id)}/claims/${encodeURIComponent(cid)}/says`, b),
  me: () => call<Me>('/me'),
  orcidAsk: (id: string) => call<Me>('/orcid', { id }), orcidCheck: () => call<Me>('/orcid/check', {}), orcidRemove: () => call<Me>('/orcid/remove', {}), orcidWorks: () => call<{ works: Published[] }>('/orcid/works'),
  orcidStart: () => call<{ url: string }>('/orcid/start'), orcidFinish: (b: { code: string; state: string }) => call<Me>('/orcid/finish', b),
  findCampus: (domain: string) => call<{ campus: { id: string; name: string; provider: string | null } | null }>(`/campuses/find?domain=${encodeURIComponent(domain)}`),
  joinCampus: () => call<Me>('/campuses/join', {}), leaveCampus: (id: string) => call<Me>(`/campuses/${encodeURIComponent(id)}/leave`, {}),
  myCampuses: () => call<{ campuses: CampusView[] }>('/campuses/mine'), newCampus: (b: object) => call<{ campus: CampusView }>('/campuses', b), joinOffice: (code: string) => call<{ campus: CampusView }>('/campuses/office', { code }),
  /** domains, prove, code, officers */ onCampus: (id: string, what: string, b: object) => call<{ campus: CampusView }>(`/campuses/${encodeURIComponent(id)}/${what}`, b),
  officeProjects: (id: string) => call<{ projects: OfficeProject[]; more: boolean }>(`/campuses/${encodeURIComponent(id)}/projects`),
  confirmApproval: (id: string, pid: string, approval: string) => call<{ ok: boolean }>(`/campuses/${encodeURIComponent(id)}/projects/${encodeURIComponent(pid)}/confirm`, { approval }),
  epoch: async (n: number) => { const [file, ots] = await Promise.all(['file', 'ots'].map(async x => { const r = await fetch(`/api/museion/epochs/${n}/${x}`); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; })); return file && ots ? { file, ots } : null; },
  proof: (hash: string) => call<{ proof: PublicProof | null }>(`/proof/${hash}`),
};

// Browser client for Museion peer review and seals (routes/museion.ts).
import { auth } from '../backendService';
import type { ContributorRecord, PaperCard, PaperView } from './review';
import type { Batch, Profile, ProjectCard, ProjectView, RequestView, SourceView, Stage } from './project';
import type { PublicProof } from '../ledger/publicProof';

export interface Seal { sha256: string; label: string; kind: 'DATA' | 'PLAN' | 'CODE' | 'PAPER'; bytes: number; at: number; name: string; already?: boolean }
let tokenOverride: (() => Promise<string | null>) | null = null;
/** Lets a lab or test supply a token without Firebase. */
export function configureMuseionClient(o: { token: () => Promise<string | null> }) { tokenOverride = o.token; }

async function call<T>(path: string, body?: unknown): Promise<T> {
  let t: string | null = null;
  try { t = tokenOverride ? await tokenOverride() : (await auth?.currentUser?.getIdToken()) ?? null; } catch { /* read as signed out */ }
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
  join: (code: string) => call<Project>('/projects/join', { code }),
  /** plan, tasks, logs, links, figures, visibility, invite, members */
  act: (id: string, what: string, b: object) => call<Project>(`${on(id)}/${what}`, b),
  addSource: (id: string, b: object) => call<Project & { sourceId: string; key?: string }>(`${on(id)}/sources`, b),
  onSource: (id: string, sid: string, what: 'readings' | 'pull' | 'key' | 'stop', b: object = {}) => call<Project & { added?: number; key?: string }>(`${on(id)}/sources/${encodeURIComponent(sid)}/${what}`, b),
  batches: (id: string, sid: string, q: { before?: number; after?: number } = {}) => call<{ source: SourceView; batches: Batch[] }>(`${on(id)}/sources/${encodeURIComponent(sid)}/batches?before=${q.before ?? ''}&after=${q.after ?? ''}`),
  profile: () => call<{ profile: Profile | null; name: string }>('/profile'),
  saveProfile: (b: object) => call<{ profile: Profile }>('/profile', b),
  requests: (q: { kind?: string; discipline?: string } = {}) => call<{ requests: RequestView[] }>(`/requests?${new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]))}`),
  request: (b: object) => call<{ request: RequestView }>('/requests', b),
  answer: (id: string, text: string) => call<{ request: RequestView }>(`/requests/${encodeURIComponent(id)}/answers`, { text }),
  close: (id: string) => call<{ request: RequestView }>(`/requests/${encodeURIComponent(id)}/close`, {}),
  matches: (id: string) => call<{ people: { uid: string; name: string; headline: string; place: string; reasons: string[] }[] }>(`/requests/${encodeURIComponent(id)}/matches`),
  proof: (hash: string) => call<{ proof: PublicProof | null }>(`/proof/${hash}`),
};

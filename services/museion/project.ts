// Shared research projects: what is stored, what each reader sees, and the arithmetic behind a figure.
// Used by the server (routes/museionProjects.ts) and the screens, so a figure can be made again in the reader's browser.
import { digestOf, type LedgerEntry } from './ledger';
import { contributors, type Claim, type Contributor, type Past } from './credit';
import type { Approval, CampusShare, Person } from './campus';
import type { Origin } from './osf';
import type { Box, Protocol, ReviewerLink, Sample, SharedDoc, Sign } from './lab';
import type { AiWork } from './aiwork';

export const STAGES = [['QUESTION', 'Question'], ['PLAN', 'Plan'], ['COLLECT', 'Collect'], ['ANALYSE', 'Analyse'], ['WRITE', 'Write'], ['REVIEW', 'Review'], ['SHARE', 'Share']] as const;
export type Stage = (typeof STAGES)[number][0];
export const ROLES = { LEAD: 'Lead', MEMBER: 'Team member', OBSERVER: 'Can look, not change' } as const;
export type Role = keyof typeof ROLES;
export const LINKS = { DRAFT: 'Draft', CODE: 'Code', DATA: 'Data', PAPER: 'Paper', OBJECT: 'Museum object', LESSON: 'Lesson' } as const;
export type LinkKind = keyof typeof LINKS;
export const LOGS = { NOTE: 'Note', DECISION: 'Decision', PROBLEM: 'Problem' } as const;
export type LogKind = keyof typeof LOGS;

export interface Member { uid: string; /** see credit.ts */ who?: string; name: string; role: Role; at: number }
export interface Plan { v: number; at: number; by: string; expected: string; wrongIf: string; method: string; why?: string; /** true when no reading had arrived yet */ beforeData: boolean }
/** A Plan task, as the project shows it (services/museion/planLink.ts). */
export interface Task { id: string; text: string; who?: string; due?: string; done: boolean; status: 'next' | 'doing' | 'waiting' | 'done'; at: number }
export interface Log { id: string; at: number; by: string; kind: LogKind; text: string }
export interface Link { id: string; at: number; by: string; kind: LinkKind; label: string; url: string }

export interface Reading { t: number; v: number }
export interface Batch { sourceId: string; projectId: string; seq: number; receivedAt: number; /** who typed them in, when a person did */ who?: string; by?: string; readings: Reading[]; prev: string; hash: string }
export const batchHash = ({ hash: _h, ...b }: Omit<Batch, 'hash'> & { hash?: string }) => digestOf(b);

export const FEEDS = {
  USGS: { name: 'River gauge (USGS)', site: 'Site number, for example 01646500', measures: { '00065': 'River height', '00060': 'River flow', '00010': 'Water temperature' } as Record<string, string> },
  NOAA: { name: 'Coast station (NOAA)', site: 'Station number, for example 8454000', measures: { water_temperature: 'Water temperature', air_temperature: 'Air temperature', air_pressure: 'Air pressure' } as Record<string, string> },
} as const;
export type FeedId = keyof typeof FEEDS;
export interface Source {
  id: string; projectId: string; name: string; unit: string; kind: 'DEVICE' | 'FEED' | 'HAND'; feed?: { id: FeedId; site: string; measure: string };
  by: string; createdAt: number; batches: number; count: number; /** arrived more than an hour after they were taken */ late: number;
  head: string; last?: number; lastT?: number; lastAt?: number; keyHash?: string; provenAt?: number; stopped?: boolean;
}
export type SourceView = Omit<Source, 'keyHash'>;

export interface Recipe { drop: 'NONE' | 'OUTLIERS'; smooth: number }
export const SMOOTH: Record<string, string> = { 1: 'Every reading', 5: 'Average of 5', 15: 'Average of 15', 60: 'Average of 60' };
export interface FigureResult { points: Reading[]; used: number; dropped: number; mean: number; sd: number; /** change per hour, least squares */ slope: number }
export interface Figure { id: string; at: number; by: string; title: string; note?: string; sourceId: string; from: number; upTo: number; /** hash of the last batch used */ head: string; recipe: Recipe; result: FigureResult; digest: string }

const r6 = (x: number) => Number(x.toPrecision(10));
const median = (s: number[]) => { const a = [...s].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
/** Same readings and recipe always give the same figure, on any machine. */
export function runRecipe(input: Reading[], recipe: Recipe): FigureResult {
  let rows = input.map((x, i) => ({ ...x, i })).sort((a, b) => a.t - b.t || a.i - b.i).map(({ t, v }) => ({ t, v }));
  const all = rows.length;
  if (!all) throw new Error('There are no readings yet.');
  if (recipe.drop === 'OUTLIERS' && all >= 8) { // Hampel rule: further than 3.5 robust deviations from the median
    const m = median(rows.map(x => x.v)), mad = median(rows.map(x => Math.abs(x.v - m))) * 1.4826;
    if (mad > 0) rows = rows.filter(x => Math.abs(x.v - m) <= 3.5 * mad);
  }
  const used = rows.length, mean = rows.reduce((s, x) => s + x.v, 0) / used, sd = used > 1 ? Math.sqrt(rows.reduce((s, x) => s + (x.v - mean) ** 2, 0) / (used - 1)) : 0;
  const mt = rows.reduce((s, x) => s + x.t, 0) / used, sxx = rows.reduce((s, x) => s + (x.t - mt) ** 2, 0);
  const slope = sxx ? (rows.reduce((s, x) => s + (x.t - mt) * (x.v - mean), 0) / sxx) * 3_600_000 : 0;
  const step = Math.max(recipe.smooth, Math.ceil(used / 300)), points: Reading[] = [];
  for (let i = 0; i < used; i += step) { const g = rows.slice(i, i + step); points.push({ t: Math.round(g.reduce((s, x) => s + x.t, 0) / g.length), v: r6(g.reduce((s, x) => s + x.v, 0) / g.length) }); }
  return { points, used, dropped: all - used, mean: r6(mean), sd: r6(sd), slope: r6(slope) };
}
export const figureDigest = (f: Pick<Figure, 'sourceId' | 'from' | 'upTo' | 'head' | 'recipe' | 'result'>) => digestOf({ sourceId: f.sourceId, from: f.from, upTo: f.upTo, head: f.head, recipe: f.recipe, result: f.result });
/** Index of the first batch that was changed, removed or reordered, or -1. */
export async function firstBadBatch(b: Batch[]): Promise<number> {
  for (let i = 0; i < b.length; i++) if ((await batchHash(b[i])) !== b[i].hash || (i && (b[i].prev !== b[i - 1].hash || b[i].seq !== b[i - 1].seq + 1))) return i;
  return -1;
}

export interface Project {
  id: string; title: string; question: string; discipline: string; createdAt: number; updatedAt: number; visibility: 'PRIVATE' | 'PUBLIC'; inviteCode: string;
  members: Member[]; plans: Plan[]; logs: Log[]; links: Link[]; figures: Figure[]; sourceIds: string[]; ledger: LedgerEntry[];
  /** everyone who has left; never shortened */ past?: Past[]; claims?: Claim[]; /** sets of readings typed in, by person */ hand?: Record<string, number>;
  /** ethics and other approvals, kept after they end */ approvals?: Approval[]; /** research offices the lead shared this with, past ones included */ campuses?: CampusShare[];
  /** where it was before, and everyone credited there */ origin?: Origin;
  /** the working side: see lab.ts */ room?: boolean; docs?: SharedDoc[]; signs?: Sign[]; protocols?: Protocol[]; samples?: Sample[]; boxes?: Box[]; /** what AI did here, and who checked it */ ai?: AiWork[]; sampleNo?: number; reviewer?: ReviewerLink;
}
export interface ProjectView extends Omit<Project, 'inviteCode' | 'members' | 'sourceIds' | 'past' | 'hand'> { role: Role | null; inviteCode?: string; /** Null when Plan could not be reached. */ tasks: Task[] | null; planId?: string; members: (Omit<Member, 'uid'> & { uid?: string; me: boolean })[]; sources: SourceView[]; people: Contributor[] }
export interface ProjectCard { id: string; title: string; question: string; discipline: string; updatedAt: number; lead: string; people: number; stage: Stage; role?: Role }

export function stageOf(p: Pick<Project, 'plans' | 'figures' | 'links' | 'visibility' | 'docs' | 'reviewer'>, readings: number): Stage {
  if (p.visibility === 'PUBLIC') return 'SHARE';
  if (p.reviewer || p.links.some(l => l.kind === 'PAPER')) return 'REVIEW';
  if (p.docs?.some(d => d.kind === 'PAPER') || p.links.some(l => l.kind === 'DRAFT')) return 'WRITE';
  if (p.figures.length) return 'ANALYSE';
  if (readings || p.plans.length) return 'COLLECT';
  return 'PLAN';
}
/** The project as one reader may see it. Tasks, notes, invites and account ids stay inside the team. */
export function projectView(p: Project, sources: Source[], uid: string | null, tasks: Task[] | null = [], about: Map<string, Person> = new Map()): ProjectView {
  const me = p.members.find(m => m.uid === uid) ?? null, { inviteCode, sourceIds: _s, past: _p, hand: _h, ...rest } = p;
  delete rest.sampleNo; if (rest.reviewer) { if (me?.role === 'LEAD') rest.reviewer = { ...rest.reviewer, hash: '' }; else delete rest.reviewer; }
  if (!me) { delete rest.room; delete rest.docs; delete rest.signs; delete rest.samples; delete rest.boxes; }
  // Only the team sees people OSF left out of the citation.
  if (rest.origin && !me) rest.origin = { ...rest.origin, people: rest.origin.people.filter(x => x.cited) };
  return {
    ...rest, people: contributors(p, about), role: me?.role ?? null, ...(me?.role === 'LEAD' ? { inviteCode } : {}),
    members: p.members.map(({ uid: u, ...m }) => ({ ...m, me: u === uid, ...(me ? { uid: u } : {}) })),
    tasks: me ? tasks : [], ...(me ? { planId: `mu_${p.id}` } : {}), logs: me ? p.logs : p.logs.filter(l => l.kind === 'DECISION'),
    sources: sources.map(({ keyHash: _k, ...s }) => s),
  };
}

// ── Finding people ───────────────────────────────────────────────────────────
export const HELP = { COLLABORATOR: 'A collaborator', REVIEWER: 'A reviewer', REPLICATION: 'Someone to repeat a study', EQUIPMENT: 'Equipment or lab time', DATA: 'Data', VOLUNTEERS: 'Volunteers', QUESTION: 'An answer to a question' } as const;
export type HelpKind = keyof typeof HELP;
export interface Answer { id: string; uid: string; name: string; at: number; text: string; hidden?: string }
export interface HelpRequest { id: string; uid: string; name: string; at: number; kind: HelpKind; discipline: string; title: string; detail: string; skills: string[]; projectId?: string; projectTitle?: string; state: 'OPEN' | 'CLOSED'; answers: Answer[]; hidden?: string }
export interface RequestView extends Omit<HelpRequest, 'uid' | 'answers' | 'hidden'> { mine: boolean; answerCount: number; answers: (Omit<Answer, 'uid' | 'hidden'> & { mine: boolean })[] }
/** Answers to a question are public. Any other offer is between the two people. */
export function requestView(r: HelpRequest, uid: string | null): RequestView {
  const { uid: owner, hidden: _h, answers, ...rest } = r, mine = !!uid && owner === uid, live = answers.filter(a => !a.hidden);
  return { ...rest, mine, answerCount: live.length, answers: live.filter(a => mine || r.kind === 'QUESTION' || a.uid === uid).map(({ uid: u, hidden: _x, ...a }) => ({ ...a, mine: u === uid })) };
}
export interface Reviewer { uid: string; name: string; headline: string; place: string; reasons: string[]; asked?: { at: number; said?: 'NO' } }
export interface ReviewAsk { paperId: string; title: string; from: string; at: number; to: string; toName: string; by: string; said?: 'NO' }
export interface Profile { uid: string; name: string; headline: string; place: string; disciplines: string[]; skills: string[]; helps: HelpKind[]; open: 'YES' | 'NO'; at: number }
const words = (s: string[]) => new Set(s.flatMap(x => x.toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter(x => x.length > 2));
/** Why someone could review a paper, in words. Every word of a skill has to be in the paper's title or summary, so "data" alone never makes a match. */
export function fitPaper(p: Profile, paper: { discipline: string; text: string }): { points: number; reasons: string[] } | null {
  if (p.open !== 'YES' || !p.helps.includes('REVIEWER')) return null; const bare = (w: string) => w.replace(/(?<=\w{3})(es|s)$/, ''), all = new Set([...words([paper.text])].map(bare));
  const knows = p.skills.filter(s => { const w = [...words([s])].map(bare); return w.length > 0 && w.every(x => all.has(x)); }), field = p.disciplines.includes(paper.discipline); if (!field && !knows.length) return null;
  return { points: (field ? 3 : 0) + knows.length * 2, reasons: [...(field ? ['Works in this field'] : []), ...knows.map(k => `Knows ${k}, which your paper is about`)] };
}
/** Why someone fits, in words. No hidden score is ever shown as a rating of a person. */
export function fit(p: Profile, r: Pick<HelpRequest, 'kind' | 'discipline' | 'skills'>): { points: number; reasons: string[] } | null {
  if (!p.helps.includes(r.kind)) return null;
  const want = words(r.skills), shared = p.skills.filter(s => [...words([s])].some(w => want.has(w))), field = p.disciplines.includes(r.discipline);
  if (!field && !shared.length) return null;
  return { points: (field ? 3 : 0) + shared.length * 2, reasons: [...(field ? ['Works in this field'] : []), ...shared.map(s => `Knows ${s}`)] };
}

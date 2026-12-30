// Credit that cannot be erased. Every piece of work in a project is tied to the person who did it by an id that stays the same
// if their name changes or someone shares it. Leaving, or being removed, ends access to the project but never the credit.
import { digestOf, sha256Hex, type LedgerEntry } from './ledger';
import type { PublicProof } from '../ledger/publicProof';
import type { Project, Role } from './project';
import type { Affiliation, Person } from './campus';

/** The same for one person everywhere in Museion, and nobody can work back from it to their account. */
export const whoOf = async (uid: string) => (await sha256Hex(`plajah-museion-person:${uid}`)).slice(0, 16);

/** CRediT, the contributor roles most journals ask for (ANSI/NISO Z39.104). */
export const PARTS = {
  CONCEPTUALIZATION: ['Conceptualization', 'Came up with the idea or aims'], DATA_CURATION: ['Data curation', 'Cleaned, labelled and kept the data'], FORMAL_ANALYSIS: ['Formal analysis', 'Did the statistics or maths'],
  FUNDING: ['Funding acquisition', 'Found the money'], INVESTIGATION: ['Investigation', 'Ran the experiments or collected the data'], METHODOLOGY: ['Methodology', 'Designed the method'], ADMINISTRATION: ['Project administration', 'Planned and coordinated'],
  RESOURCES: ['Resources', 'Provided materials, samples or instruments'], SOFTWARE: ['Software', 'Wrote the code'], SUPERVISION: ['Supervision', 'Led or mentored the team'], VALIDATION: ['Validation', 'Checked that the results repeat'],
  VISUALIZATION: ['Visualization', 'Made the figures'], WRITING_DRAFT: ['Writing, first draft', 'Wrote the first draft'], WRITING_REVIEW: ['Writing, review and editing', 'Edited or commented on the draft'],
} as const;
export type Part = keyof typeof PARTS;
export interface Past { who: string; name: string; role: Role; from: number; to: number }
/** Someone saying what they did. Teammates can agree or disagree, and both stay on the record. */
export interface Claim { id: string; at: number; who: string; name: string; part: Part; note: string; says: Array<{ at: number; who: string; name: string; agree: boolean; why?: string }> }
/** One person's own copy of one thing they did. */
export interface Work { uid: string; page: string; who: string; projectId: string; projectTitle: string; at: number; kind: string; content: unknown; entry?: LedgerEntry; /** for readings typed in by hand: the sealed batch */ hash: string }
export type WorkView = Omit<Work, 'uid' | 'page'> & { proof?: PublicProof | null };
export interface CreditRecord { what: 'plajah-credit-record'; v: 1; at: number; person: { who: string; name: string; orcid?: string; campuses?: Affiliation[] }; project: { id: string; title: string; discipline: string }; here: boolean; times: Array<{ role: Role; from: number; to?: number }>; claims: Claim[]; work: WorkView[] }

export const DONE: Record<string, [string, string]> = { // one, many
  STARTED: ['project started', 'projects started'], PLAN_FIXED: ['plan fixed', 'plans fixed'], PLAN_CHANGED: ['plan change', 'plan changes'], NOTE: ['note', 'notes'], DECISION: ['decision', 'decisions'], PROBLEM: ['problem reported', 'problems reported'], LINKED: ['link', 'links'],
  SOURCE_CONNECTED: ['source connected', 'sources connected'], FIGURE_MADE: ['figure', 'figures'], TASK_DONE: ['task finished', 'tasks finished'], READINGS: ['set of readings', 'sets of readings'], IMPORTED: ['notebook brought in', 'notebooks brought in'], BROUGHT_IN: ['project brought from OSF', 'projects brought from OSF'], FILES_COPIED: ['set of files copied', 'sets of files copied'],
  DOC_SHARED: ['document shared', 'documents shared'], SIGNED: ['page signed', 'pages signed'], WITNESSED: ['page witnessed', 'pages witnessed'], PROTOCOL_ADDED: ['protocol written', 'protocols written'], PROTOCOL_CHANGED: ['protocol improved', 'protocols improved'], SAMPLES_ADDED: ['set of samples added', 'sets of samples added'], BOX_ADDED: ['freezer box mapped', 'freezer boxes mapped'], AI_CHECKED: ['AI result checked', 'AI results checked'],
};
export interface Contributor { who: string; name: string; role: Role; here: boolean; from: number; to?: number; did: Array<[kind: string, count: number]>; claims: Claim[]; orcid?: string; /** where they worked while they were on it */ at?: string[] }
/** Everyone who ever worked on it, those who left included, in the order they joined. */
export function contributors(p: Pick<Project, 'members' | 'past' | 'ledger' | 'claims' | 'hand'>, about: Map<string, Person> = new Map()): Contributor[] {
  const all = new Map<string, Contributor>(), add = (x: { who: string; name: string; role: Role; from: number; to?: number }, here: boolean) => { const c = all.get(x.who); if (!c) all.set(x.who, { ...x, here, did: [], claims: [] }); else { c.from = Math.min(c.from, x.from); if (here) { c.here = true; delete c.to; c.name = x.name; c.role = x.role; } else if (!c.here) { c.to = Math.max(c.to ?? 0, x.to ?? 0); c.name = x.name; } } };
  for (const x of p.past ?? []) add(x, false); for (const m of p.members) if (m.who) add({ who: m.who, name: m.name, role: m.role, from: m.at }, true);
  const n = new Map<string, Map<string, number>>(), tally = (who: string, k: string, by = 1) => { const t = n.get(who) ?? n.set(who, new Map()).get(who)!; t.set(k, (t.get(k) ?? 0) + by); }; for (const e of p.ledger) if (e.who && DONE[e.kind]) tally(e.who, e.kind); for (const [who, k] of Object.entries(p.hand ?? {})) tally(who, 'READINGS', k);
  for (const c of all.values()) { c.did = [...(n.get(c.who) ?? [])].sort((a, b) => b[1] - a[1]); c.claims = (p.claims ?? []).filter(x => x.who === c.who); const i = about.get(c.who), at = [...new Set((i?.campuses ?? []).filter(a => a.from <= (c.to ?? Infinity) && (a.to ?? Infinity) >= c.from).map(a => a.name))]; if (i?.orcid) c.orcid = i.orcid; if (at.length) c.at = at; }
  return [...all.values()].sort((a, b) => a.from - b.from);
}
export const didText = (did: Contributor['did']) => did.map(([k, n]) => `${n} ${DONE[k]?.[n === 1 ? 0 : 1] ?? k.toLowerCase()}`).join(', ');
/** Does this copy still match what was sealed? Needs nothing from Plajah. */
export async function workHolds(w: Pick<Work, 'content' | 'entry' | 'hash'>): Promise<boolean> {
  if (!w.entry) { const { hash: _h, ...body } = w.content as { hash?: string }; return (await digestOf(body)) === w.hash; }
  const { hash, ...body } = w.entry; return hash === w.hash && (await digestOf(body)) === hash && (await digestOf(w.content)) === w.entry.digest;
}

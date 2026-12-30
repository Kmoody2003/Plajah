// An issue's production schedule as a Plan project: every step dated back from the issue date, given to the person on the staff
// whose job it is, and ticked off by the work itself (laying out, signing off, printing and publishing report their stage).
// PURE. The client half is issuePlanClient.ts.
import { addDays, blankProject, blankTask, fromYmd, toYmd, type PlanMember, type PlanOp, type PlanState, type PlanTask } from '../plan/model';
import type { Frequency, Periodical, PeriodicalIssue, StaffRole } from './types';

/** `services/plan/signals.ts` knows these stages as the `issue` pipeline. */
export type IssueStage = 'stories_set' | 'laid_out' | 'signed_off' | 'issue_out';
export const ISSUE_SOURCE = 'issue';
export const issueProjectId = (issueId: string) => `pub_${issueId}`.slice(0, 36);
/** Days from the first planning meeting to the issue date. */
const LEAD: Record<Frequency, number> = { daily: 1, weekly: 6, biweekly: 12, monthly: 26, quarterly: 70, semester: 70, occasional: 28 };

interface Step { title: string; /** Share of the lead time still left when this is due. */ at: number; role: StaffRole[]; doneWhen?: IssueStage | 'printed'; checklist?: string[]; high?: boolean }
const STEPS: Step[] = [
  { title: 'Set the story list', at: 1, role: ['managing-editor', 'editor-in-chief'], doneWhen: 'stories_set', high: true },
  { title: 'Assign reporters and photographers', at: 0.9, role: ['managing-editor', 'section-editor', 'editor-in-chief'] },
  { title: 'First drafts in', at: 0.5, role: ['section-editor', 'managing-editor', 'editor-in-chief'], high: true },
  { title: 'Edit and fact-check', at: 0.38, role: ['section-editor', 'managing-editor', 'editor-in-chief'], checklist: ['Names and titles', 'Numbers and dates', 'Quotes against the recording', 'Picture credits'] },
  { title: 'Copy edit, headlines and captions', at: 0.28, role: ['copy-editor', 'managing-editor', 'editor-in-chief'] },
  { title: 'Lay out the pages in Tutto', at: 0.2, role: ['design-editor', 'managing-editor', 'editor-in-chief'], doneWhen: 'laid_out' },
  { title: 'Proof every page', at: 0.12, role: ['copy-editor', 'managing-editor', 'editor-in-chief'] },
  { title: 'Sign off the issue', at: 0.08, role: ['editor-in-chief', 'publisher'], doneWhen: 'signed_off', high: true },
  { title: 'Print the issue', at: 0.04, role: ['business-manager', 'design-editor', 'editor-in-chief'], doneWhen: 'printed' },
  { title: 'Publish the digital edition', at: 0, role: ['editor-in-chief', 'publisher'], doneWhen: 'issue_out', high: true },
];

export function issuePlan(pub: Periodical, issue: PeriodicalIssue, uid: string, now = Date.now()): PlanOp[] {
  const id = issueProjectId(issue.id), out = fromYmd(issue.date), today = toYmd(new Date(now)), lead = LEAD[pub.frequency ?? 'monthly'] ?? 26, spaceId = pub.orgId ? `o:${pub.orgId}` : undefined;
  const label = `${pub.name}, Vol. ${issue.volume}, No. ${issue.number}`, staff = pub.staff ?? [];
  const members: PlanMember[] = [...new Map(staff.filter(m => m.uid && m.uid !== uid).map(m => [m.uid!, { uid: m.uid!, name: m.name.slice(0, 80), role: 'editor' as const }])).values()];
  const project = blankProject(uid, {
    id, name: label.slice(0, 120), color: 'orange', dueDate: issue.date, members, memberUids: members.map(m => m.uid), ...(spaceId ? { spaceId } : {}),
    source: { kind: ISSUE_SOURCE, id: issue.id, label }, sourceKey: `${ISSUE_SOURCE}:${issue.id}`,
    links: [{ app: 'newsstand', kind: 'issue', id: issue.id, label: 'Issue desk', params: { publicationId: pub.id, issueId: issue.id, tier: issue.tier }, createdAt: now }, { app: 'tela', kind: 'tela-issue', id: `issue:${issue.id}`, label: 'Pages', params: { docId: `issue:${issue.id}` }, createdAt: now }],
  }, now);
  const tasks = STEPS.map((s, i) => {
    const due = toYmd(addDays(out, -Math.round(lead * s.at))), who = s.role.map(r => staff.find(m => m.role === r && m.name)).find(Boolean);
    const source = s.doneWhen === 'printed' ? { kind: 'tela', id: `issue:${issue.id}`, label } : { kind: ISSUE_SOURCE, id: issue.id, label };
    return blankTask(uid, {
      id: `${id}_${i}`, projectId: id, spaceId: project.spaceId, title: s.title, dueDate: due < today ? (issue.date < today ? issue.date : today) : due, priority: s.high ? 'high' : 'none', doneWhen: s.doneWhen ?? null,
      source, sourceKey: `${source.kind}:${source.id}`, people: who ? [{ name: who.name, ...(who.uid ? { uid: who.uid } : {}) }] : [],
      checklist: (s.checklist ?? []).map((text, n) => ({ id: `${id}_${i}c${n}`, text, done: false })), order: now + i,
    }, now);
  });
  return [{ kind: 'project', doc: project }, ...tasks.map(doc => ({ kind: 'task' as const, doc }))];
}
const live = (s: PlanState, issueId: string) => { const p = s.projects[issueProjectId(issueId)]; return p && !p.deleted ? p : null; };
const tasksOf = (s: PlanState, issueId: string): PlanTask[] => Object.values(s.tasks).filter(t => t.projectId === issueProjectId(issueId) && !t.deleted).sort((a, b) => a.order - b.order);
export interface IssueProgress { done: number; total: number; next: PlanTask | null; late: number }
/** Null when the issue has no plan. */
export function issueProgress(s: PlanState, issueId: string, today = toYmd(new Date())): IssueProgress | null {
  if (!live(s, issueId)) return null;
  const all = tasksOf(s, issueId), open = all.filter(t => t.status !== 'done').sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9') || a.order - b.order);
  return { done: all.length - open.length, total: all.length, next: open[0] ?? null, late: open.filter(t => t.dueDate && t.dueDate < today).length };
}
/** The issue date moved: everything unfinished moves by the same number of days. Dates people never set stay empty. */
export function moveIssuePlan(s: PlanState, issueId: string, date: string, now = Date.now()): PlanOp[] {
  const p = live(s, issueId); if (!p?.dueDate || p.dueDate === date) return [];
  const by = Math.round((fromYmd(date).getTime() - fromYmd(p.dueDate).getTime()) / 86_400_000);
  return [{ kind: 'project', doc: { ...p, dueDate: date, updatedAt: Math.max(now, p.updatedAt + 1) } }, ...tasksOf(s, issueId).filter(t => t.status !== 'done' && t.dueDate).map(t => ({ kind: 'task' as const, doc: { ...t, dueDate: toYmd(addDays(fromYmd(t.dueDate!), by)), updatedAt: Math.max(now, t.updatedAt + 1) } }))];
}

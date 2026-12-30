// The Publication Studio and the Newsstand talking to Plan. Loaded on demand.
import { ISSUE_SOURCE, issuePlan, issueProgress, issueProjectId, moveIssuePlan, type IssueProgress, type IssueStage } from '../../services/publication/issuePlan';
import type { Periodical, PeriodicalIssue } from '../../services/publication/types';
import { planApi, reportStage } from '../plan/planClient';
import { loadPlanState, planChanged } from '../plan/workLauncher';

const SAYS: Record<IssueStage, string> = { stories_set: 'Story list set', laid_out: 'Pages laid out', signed_off: 'Signed off', issue_out: 'Published' };
export const canPlan = () => !!planApi();
/** Sets the plan up once. Asked again, it leaves the existing one as people have changed it. */
export async function planIssue(pub: Periodical, issue: PeriodicalIssue, uid: string): Promise<IssueProgress> {
  const api = planApi(); if (!api) throw new Error('Sign in to plan this issue.');
  if (!issueProgress(await loadPlanState(), issue.id)) { await api.sync(issuePlan(pub, issue, uid)); planChanged(); }
  const p = issueProgress(await loadPlanState(), issue.id); if (!p) throw new Error('Plan did not save this. Check your connection and try again.');
  return p;
}
export async function progressOf(issueIds: string[]): Promise<Record<string, IssueProgress>> {
  if (!planApi() || !issueIds.length) return {};
  const s = await loadPlanState();
  return Object.fromEntries(issueIds.flatMap(id => { const p = issueProgress(s, id); return p ? [[id, p]] : []; }));
}
export async function moveIssue(issueId: string, date: string): Promise<boolean> {
  const api = planApi(); if (!api || !/^\d{4}-\d\d-\d\d$/.test(date)) return false;
  const ops = moveIssuePlan(await loadPlanState(), issueId, date); if (!ops.length) return false;
  await api.sync(ops); planChanged(); return true;
}
export const reportIssue = (issueId: string, stage: IssueStage) => reportStage({ sourceKind: ISSUE_SOURCE, sourceId: issueId, stage, label: SAYS[stage] }).catch(() => {});
export const openIssuePlan = (issueId: string) => window.dispatchEvent(new CustomEvent('plajah:openPlan', { detail: { projectId: issueProjectId(issueId) } }));

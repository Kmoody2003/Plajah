import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, contrast, lookFor, LOOKS, siteColors } from '../services/journalist/outletSite';
import { issuePlan, issueProgress, issueProjectId, moveIssuePlan } from '../services/publication/issuePlan';
import { applyPlanOps, applyWorkSignal, loadPlanState } from '../services/plan/sync';
import { ARTICLES, ISSUES, PUBS } from '../labs/newsstand/example';

const mem = () => { const rows = new Map<string, any>(); return { get: async (p: string) => rows.get(p) ?? null, set: async (p: string, d: any) => { rows.set(p, d); return true; }, remove: async (p: string) => rows.delete(p), query: async (c: string, f: string, v: any) => [...rows].filter(([k, d]) => k.startsWith(`${c}/`) && (Array.isArray(d[f]) ? d[f].includes(v) : d[f] === v)).map(([, d]) => d) } as any; };
const orgs = { org: async () => null, membership: async () => null, orgsOf: async () => [] } as any;
const NOW = new Date(2027, 0, 4, 9).getTime(), pub = PUBS[0], issue = { ...ISSUES.at(-1)!, date: '2027-02-01' };
const state = async (uid: string, s: any) => { const r = await loadPlanState(uid, s, orgs); return { projects: Object.fromEntries(r.projects.map(p => [p.id, p])), tasks: Object.fromEntries(r.tasks.map(t => [t.id, t])) } as any; };

test('every story appears once on an outlet front page', () => {
  const mine = ARTICLES.filter(a => a.publicationId === 'ledger'), a = arrange(pub as any, mine as any) as any;
  const ids = [a.lead, ...a.seconds, ...a.sections.flatMap((s: any) => s.stories), ...a.rest].filter(Boolean).map((x: any) => x.id);
  assert.equal(new Set(ids).size, ids.length); assert.equal(ids.length, mine.length);
});
test('any accent stays readable on any look', () => {
  for (const look of Object.keys(LOOKS)) for (const accent of ['#ffff00', '#000000', '#ffffff', '#00daf3', '#7a0016']) { const c = siteColors({ ...pub, site: { look, accent } } as any) as any; assert.ok(contrast(c.ink, c.paper) >= 7, look); }
  assert.ok(lookFor({ kind: 'magazine' } as any));
});
test('an issue plan is accepted by Plan, and the work ticks it off', async () => {
  const s = mem(), ops = issuePlan(pub, issue, 'you', NOW), r = await applyPlanOps('you', ops, s, orgs, NOW);
  assert.deepEqual(r.skipped, []); assert.equal(r.applied, ops.length);
  let st = await state('you', s); assert.equal(issueProgress(st, issue.id, '2027-01-04')!.total, 10);
  const due = Object.values(st.tasks as any).sort((a: any, b: any) => a.order - b.order).map((t: any) => t.dueDate); assert.deepEqual(due, [...due].sort()); assert.equal(due.at(-1), '2027-02-01');
  await applyWorkSignal('you', { sourceKind: 'issue', sourceId: issue.id, stage: 'laid_out', label: 'Pages laid out' }, s, orgs, NOW + 1000);
  st = await state('you', s); const done = Object.values(st.tasks as any).filter((t: any) => t.status === 'done').map((t: any) => t.title);
  assert.ok(done.includes('Lay out the pages in Tutto')); assert.ok(!done.includes('Sign off the issue')); assert.ok(!done.includes('Publish the digital edition'));
  const other = await state('u2', s); assert.ok(other.projects[issueProjectId(issue.id)], 'staff see the plan');
});
test('moving the issue date moves only unfinished work', async () => {
  const s = mem(); await applyPlanOps('you', issuePlan(pub, issue, 'you', NOW), s, orgs, NOW);
  await applyWorkSignal('you', { sourceKind: 'issue', sourceId: issue.id, stage: 'stories_set', label: 'x' }, s, orgs, NOW + 1000);
  const before = await state('you', s), ops = moveIssuePlan(before, issue.id, '2027-02-08', NOW + 2000); assert.equal((await applyPlanOps('you', ops, s, orgs, NOW + 2000)).skipped.length, 0);
  const after = await state('you', s); assert.equal(after.tasks[`${issueProjectId(issue.id)}_9`].dueDate, '2027-02-08');
  assert.equal(after.tasks[`${issueProjectId(issue.id)}_0`].dueDate, before.tasks[`${issueProjectId(issue.id)}_0`].dueDate); assert.deepEqual(moveIssuePlan(after, issue.id, '2027-02-08'), []);
});

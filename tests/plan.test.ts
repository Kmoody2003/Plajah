// Plajah Plan — parser, completion, model, signals, server sync and client store.
//   npx tsx --test tests/plan.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeTrigger, completeTrigger, parseQuickAdd, rankNames } from '../services/plan/quickAdd';
import { blankTask, bucketFor, dueLabel, doneThisWeek, emptyPlanState, sanitizeTask, toYmd, type PlanTask } from '../services/plan/model';
import { applySignal } from '../services/plan/signals';
import { addComment, applyPlanOps, deleteComment, listComments, loadPlanState, toggleCheer, type PlanOrgLookup, type PlanStorage } from '../services/plan/sync';
import { blankProject } from '../services/plan/model';
import { canUseSpace, deptSpaceId, orgSpaceId, parseSpace } from '../services/plan/spaces';
import { PlanStore, type PlanApi } from '../services/plan/store';

const WED = new Date(2026, 11, 2); // Wed 2 Dec 2026
const projects = [{ id: 'pEaster2027aa', name: 'Easter 2027' }, { id: 'pYouthRetreat', name: 'Youth Retreat' }];

test('quick add: date, time, person, project, priority', () => {
  const r = parseQuickAdd('Print programs by Fri at 3pm @Dana #easter !high', WED, { projects });
  assert.equal(r.title, 'Print programs');
  assert.equal(r.dueDate, '2026-12-04');
  assert.equal(r.dueTime, '15:00');
  assert.deepEqual(r.people, [{ name: 'Dana' }]);
  assert.equal(r.projectId, 'pEaster2027aa');
  assert.equal(r.priority, 'high');
});

test('quick add: completed multi-word names and projects', () => {
  const r = parseQuickAdd('Call the venue @Dana Moore #Youth Retreat tomorrow', WED, { projects, people: [{ name: 'Dana Moore', uid: 'u1' }] });
  assert.equal(r.title, 'Call the venue');
  assert.deepEqual(r.people, [{ name: 'Dana Moore', uid: 'u1' }]);
  assert.equal(r.projectId, 'pYouthRetreat');
  assert.equal(r.dueDate, '2026-12-03');
});

test('quick add: numbers in titles are not dates or times', () => {
  const r = parseQuickAdd('Print 400 programs for 2 services', WED);
  assert.equal(r.title, 'Print 400 programs for 2 services');
  assert.equal(r.dueDate, null);
  assert.equal(r.dueTime, null);
});

test('quick add: next fri, in 2 weeks, 12/25, Jan 5, !!', () => {
  assert.equal(parseQuickAdd('x next fri', WED).dueDate, '2026-12-11');
  assert.equal(parseQuickAdd('x in 2 weeks', WED).dueDate, '2026-12-16');
  assert.equal(parseQuickAdd('x 12/25', WED).dueDate, '2026-12-25');
  assert.equal(parseQuickAdd('x Jan 5', WED).dueDate, '2027-01-05');
  assert.equal(parseQuickAdd('Fix the stream !!', WED).priority, 'urgent');
  assert.equal(parseQuickAdd('x friday', WED).title, 'x');
});

test('@ completion: finds the trigger and finishes the name with Tab', () => {
  const text = 'Print programs @Da';
  const t = activeTrigger(text, text.length)!;
  assert.deepEqual({ trigger: t.trigger, query: t.query }, { trigger: '@', query: 'Da' });
  const done = completeTrigger(text, t, 'Dana Moore');
  assert.equal(done.text, 'Print programs @Dana Moore ');
  assert.equal(done.caret, done.text.length);
  assert.equal(activeTrigger('email me@x.com', 14), null);
  assert.equal(activeTrigger('#Eas', 4)?.trigger, '#');
  // completion in the middle keeps the rest of the line
  const mid = 'Call @Da tomorrow';
  const t2 = activeTrigger(mid, 8)!;
  assert.equal(completeTrigger(mid, t2, 'Dana Moore').text, 'Call @Dana Moore tomorrow');
});

test('rankNames prefers word-prefix matches', () => {
  const ppl = [{ name: 'Marcus Dane' }, { name: 'Dana Moore' }, { name: 'Adam Rand' }];
  assert.deepEqual(rankNames(ppl, 'da').map(p => p.name), ['Dana Moore', 'Marcus Dane', 'Adam Rand']);
});

test('buckets and labels', () => {
  assert.equal(bucketFor({ dueDate: '2026-12-01' }, WED), 'overdue');
  assert.equal(bucketFor({ dueDate: '2026-12-02' }, WED), 'today');
  assert.equal(bucketFor({ dueDate: '2026-12-08' }, WED), 'week');
  assert.equal(bucketFor({ dueDate: '2026-12-09' }, WED), 'later');
  assert.equal(bucketFor({ dueDate: null }, WED), 'someday');
  assert.equal(dueLabel('2026-12-04', WED, '15:00'), 'Fri · 3pm');
  assert.equal(dueLabel('2026-11-29', WED), '3 days late');
});

test('momentum counts only this week', () => {
  const s = emptyPlanState();
  const mon = new Date(2026, 10, 30).getTime();
  s.tasks.a = blankTask('u', { id: 'aaaaaaaa1', status: 'done', doneAt: mon + 1000 });
  s.tasks.b = blankTask('u', { id: 'aaaaaaaa2', status: 'done', doneAt: mon - 1000 });
  assert.equal(doneThisWeek(s, WED), 1);
});

test('sanitizeTask forces owner and drops bad fields', () => {
  const t = sanitizeTask({ id: 'abcdefgh12', ownerUid: 'evil', title: 'x'.repeat(999), status: 'weird', dueDate: 'soon', updatedAt: 9e15, source: { kind: 'tela', label: 'Doc', url: 'javascript:alert(1)' } }, 'me', 1000)!;
  assert.equal(t.ownerUid, 'me');
  assert.equal(t.title.length, 300);
  assert.equal(t.status, 'next');
  assert.equal(t.dueDate, null);
  assert.equal(t.updatedAt, 61_000);
  assert.equal(t.source?.url, undefined);
  assert.equal(sanitizeTask({ id: '../x' }, 'me'), null);
});

test('signals move linked tasks forward and finish them at doneWhen', () => {
  const s = emptyPlanState();
  const t = blankTask('u', { id: 'printtask1', title: 'Print programs', source: { kind: 'tela', id: 'doc1', label: 'Easter program' }, doneWhen: 'printed' });
  s.tasks[t.id] = t;
  let r = applySignal(s, { sourceKind: 'tela', sourceId: 'doc1', stage: 'sent_to_printer', label: 'Sent to Copy Corner' }, 5);
  assert.equal(r.changed[0].progress?.label, 'Sent to Copy Corner');
  assert.equal(r.finished.length, 0);
  s.tasks[t.id] = r.changed[0];
  // an older stage arriving late doesn't move it back
  assert.equal(applySignal(s, { sourceKind: 'tela', sourceId: 'doc1', stage: 'approved', label: 'Approved' }).changed.length, 0);
  r = applySignal(s, { sourceKind: 'tela', sourceId: 'doc1', stage: 'delivered', label: 'Delivered', proofUrl: 'https://x/y' }, 9);
  assert.equal(r.finished.length, 1);
  assert.equal(r.finished[0].status, 'done');
  assert.equal(r.finished[0].progress?.proofUrl, 'https://x/y');
  assert.equal(applySignal(s, { sourceKind: 'tela', sourceId: 'other', stage: 'printed', label: '' }).changed.length, 0);
});

function memStore(): PlanStorage & { m: Map<string, any> } {
  const m = new Map<string, any>();
  return {
    m,
    get: async p => m.get(p) ?? null,
    set: async (p, d) => { m.set(p, JSON.parse(JSON.stringify(d))); return true; },
    remove: async p => m.delete(p),
    query: async (c, field, value, op = 'EQUAL') => [...m.entries()]
      .filter(([k, v]) => k.startsWith(c + '/') && (op === 'ARRAY_CONTAINS' ? (v[field] || []).includes(value) : v[field] === value)).map(([, v]) => v),
  };
}
const noOrgs: PlanOrgLookup = { org: async () => null, membership: async () => null, orgsOf: async () => [] };

// Great Faith: owner Kenne; Dana is staff in Youth; Mo is an active member with no department;
// Fi is in Finance; Ada is an org admin; Zed is outside the org.
const ORG = {
  id: 'gf', name: 'Great Faith', creatorId: 'kenne', admins: ['ada'], staffUids: ['dana'], itAdminUids: ['kenne'],
  ministries: [{ id: 'youth', name: 'Youth', kind: 'DEPARTMENT', headUids: ['dana'] }, { id: 'fin', name: 'Finance', kind: 'DEPARTMENT', headUids: ['fi'] }],
  departmentUids: { youth: ['dana'], fin: ['fi'] },
};
const MEMBERS: Record<string, any> = {
  dana: { status: 'ACTIVE', userId: 'dana', ministryIds: ['youth'] },
  mo: { status: 'ACTIVE', userId: 'mo', ministryIds: [] },
  fi: { status: 'ACTIVE', userId: 'fi', ministryIds: ['fin'] },
  ada: { status: 'ACTIVE', userId: 'ada', ministryIds: [] },
};
const gfOrgs: PlanOrgLookup = {
  org: async id => (id === 'gf' ? ORG : null),
  membership: async (_o, uid) => MEMBERS[uid] ?? null,
  orgsOf: async uid => (MEMBERS[uid] || uid === 'kenne' ? ['gf'] : []),
};

test('server sync: last writer wins, cannot overwrite another person', async () => {
  const st = memStore();
  const t = blankTask('alice', { id: 'shared0001', title: 'v2', updatedAt: 200 });
  assert.equal((await applyPlanOps('alice', [{ kind: 'task', doc: t }], st, noOrgs, 1e6)).applied, 1);
  const older = await applyPlanOps('alice', [{ kind: 'task', doc: { ...t, title: 'v1', updatedAt: 100 } }], st, noOrgs, 1e6);
  assert.equal(older.skipped[0].reason, 'older');
  const hijack = await applyPlanOps('mallory', [{ kind: 'task', doc: { ...t, title: 'mine', updatedAt: 999 } }], st, noOrgs, 1e6);
  assert.equal(hijack.skipped[0].reason, 'not_yours');
  const s = await loadPlanState('alice', st, noOrgs);
  assert.equal(s.tasks[0].title, 'v2');
  assert.equal((await loadPlanState('mallory', st, noOrgs)).tasks.length, 0);
});

function fakeApi(st: PlanStorage, uid: string, fail = { on: false }): PlanApi {
  return {
    state: async () => { if (fail.on) throw new Error('down'); return loadPlanState(uid, st, noOrgs); },
    sync: async ops => { if (fail.on) throw new Error('down'); await applyPlanOps(uid, ops, st, noOrgs); return loadPlanState(uid, st, noOrgs); },
  };
}

test('store: offline edits stay on device, then reach a second device', async () => {
  const server = memStore();
  const fail = { on: true };
  const kvA = new Map<string, string>();
  const kv = { getItem: (k: string) => kvA.get(k) ?? null, setItem: (k: string, v: string) => { kvA.set(k, v); } };
  const a = new PlanStore('kenne', fakeApi(server, 'kenne', fail), { kv, flushDelayMs: 1 });
  const task: PlanTask = blankTask('kenne', { id: 'offline001', title: 'Written offline' });
  a.putTask(task);
  await a.flush();
  assert.equal(a.pendingCount, 1);
  // a reload while still offline keeps the edit and its place in the queue
  const a2 = new PlanStore('kenne', fakeApi(server, 'kenne', fail), { kv, flushDelayMs: 1 });
  assert.equal(a2.state.tasks.offline001.title, 'Written offline');
  assert.equal(a2.pendingCount, 1);
  fail.on = false;
  await a2.flush();
  assert.equal(a2.pendingCount, 0);
  const b = new PlanStore('kenne', fakeApi(server, 'kenne'), { flushDelayMs: 1 });
  await b.pull();
  assert.equal(b.state.tasks.offline001.title, 'Written offline');
  a2.stop(); b.stop(); a.stop();
});

test('store: pending local edit beats an older server copy', async () => {
  const server = memStore();
  const s = new PlanStore('k', fakeApi(server, 'k'), { flushDelayMs: 10_000 });
  await applyPlanOps('k', [{ kind: 'task', doc: blankTask('k', { id: 'racetask01', title: 'server', updatedAt: 1 }) }], server, noOrgs);
  s.putTask(blankTask('k', { id: 'racetask01', title: 'local' }));
  await s.pull();
  assert.equal(s.state.tasks.racetask01.title, 'local');
  s.stop();
});

test('toYmd is local calendar', () => { assert.equal(toYmd(new Date(2026, 0, 5, 23, 59)), '2026-01-05'); });

// ── phase 2: Spaces, sharing, assignees, comments, cheers ──

test('spaces: parse ids', () => {
  assert.deepEqual(parseSpace('u_abc'), { kind: 'personal', uid: 'abc' });
  assert.deepEqual(parseSpace('o:gf'), { kind: 'org', orgId: 'gf' });
  assert.deepEqual(parseSpace('d:gf:youth'), { kind: 'dept', orgId: 'gf', deptId: 'youth' });
  assert.equal(parseSpace('d:gf'), null);
  assert.equal(parseSpace('../x'), null);
});

test('spaces: org + department access follows the org permission model', () => {
  const youth = parseSpace(deptSpaceId('gf', 'youth'))!, fin = parseSpace(deptSpaceId('gf', 'fin'))!, org = parseSpace(orgSpaceId('gf'))!;
  assert.equal(canUseSpace('mo', org, ORG, MEMBERS.mo), true);          // members plan together org-wide
  assert.equal(canUseSpace('zed', org, ORG, null), false);              // outsiders don't
  assert.equal(canUseSpace('dana', youth, ORG, MEMBERS.dana), true);    // department member
  assert.equal(canUseSpace('mo', youth, ORG, MEMBERS.mo), false);       // not in Youth
  assert.equal(canUseSpace('ada', youth, ORG, MEMBERS.ada), true);      // org admin sees departments…
  assert.equal(canUseSpace('ada', fin, ORG, MEMBERS.ada), false);       // …except Finance
  assert.equal(canUseSpace('fi', fin, ORG, MEMBERS.fi), true);
  assert.equal(canUseSpace('kenne', fin, ORG, null), true);             // owner / IT Admin sees all
});

test('shared spaces: members write, outsiders cannot; state lists spaces', async () => {
  const st = memStore();
  const t = blankTask('dana', { id: 'youthtask1', title: 'Cabins', spaceId: deptSpaceId('gf', 'youth') });
  assert.equal((await applyPlanOps('dana', [{ kind: 'task', doc: t }], st, gfOrgs)).applied, 1);
  assert.equal((await applyPlanOps('mo', [{ kind: 'task', doc: { ...t, title: 'hijack', updatedAt: t.updatedAt + 5 } }], st, gfOrgs)).skipped[0].reason, 'not_yours');
  assert.equal((await applyPlanOps('zed', [{ kind: 'task', doc: blankTask('zed', { id: 'zedtask001', spaceId: orgSpaceId('gf') }) }], st, gfOrgs)).skipped[0].reason, 'not_yours');
  const adaState = await loadPlanState('ada', st, gfOrgs);
  assert.ok(adaState.tasks.some(x => x.id === 'youthtask1'));
  assert.deepEqual(adaState.spaces.map(s => s.id), ['u_ada', 'o:gf', 'd:gf:youth']);
  assert.equal((await loadPlanState('mo', st, gfOrgs)).tasks.length, 0);
  // ownerUid stays the creator when someone else edits
  await applyPlanOps('ada', [{ kind: 'task', doc: { ...t, title: 'Cabins booked', updatedAt: t.updatedAt + 10 } }], st, gfOrgs);
  assert.equal(st.m.get('planTasks/youthtask1').ownerUid, 'dana');
});

test('assignees see the task and may only change its progress', async () => {
  const st = memStore();
  const t = blankTask('kenne', { id: 'assigned01', title: 'Print programs', people: [{ name: 'Zed', uid: 'zed' }] });
  await applyPlanOps('kenne', [{ kind: 'task', doc: t }], st, gfOrgs);
  const zed = await loadPlanState('zed', st, gfOrgs);
  assert.equal(zed.tasks.length, 1);
  await applyPlanOps('zed', [{ kind: 'task', doc: { ...zed.tasks[0], title: 'renamed', status: 'done', doneAt: 5, updatedAt: t.updatedAt + 9 } }], st, gfOrgs);
  const saved = st.m.get('planTasks/assigned01');
  assert.equal(saved.status, 'done');
  assert.equal(saved.title, 'Print programs');
});

test('project sharing: viewers read, editors edit, neither re-shares', async () => {
  const st = memStore();
  const p = blankProject('kenne', { id: 'shareproj1', name: 'Easter', members: [{ uid: 'zed', name: 'Zed', role: 'viewer' }, { uid: 'eve', name: 'Eve', role: 'editor' }] });
  const t = blankTask('kenne', { id: 'sharetask1', title: 'Flowers', projectId: p.id });
  await applyPlanOps('kenne', [{ kind: 'project', doc: p }, { kind: 'task', doc: t }], st, gfOrgs);
  assert.deepEqual(st.m.get('planProjects/shareproj1').memberUids, ['zed', 'eve']);
  const z = await loadPlanState('zed', st, gfOrgs);
  assert.equal(z.projects.length, 1); assert.equal(z.tasks.length, 1);
  assert.equal((await applyPlanOps('zed', [{ kind: 'task', doc: { ...t, title: 'nope', updatedAt: t.updatedAt + 3 } }], st, gfOrgs)).skipped[0].reason, 'not_yours');
  assert.equal((await applyPlanOps('eve', [{ kind: 'task', doc: { ...t, title: 'Lilies', updatedAt: t.updatedAt + 4 } }], st, gfOrgs)).applied, 1);
  await applyPlanOps('eve', [{ kind: 'project', doc: { ...p, name: 'Easter 2027', members: [], updatedAt: p.updatedAt + 4 } }], st, gfOrgs);
  const sp = st.m.get('planProjects/shareproj1');
  assert.equal(sp.name, 'Easter 2027');
  assert.equal(sp.members.length, 2);      // editors can't change who it's shared with
  // an editor can't move a task out to a Space they don't have
  assert.equal((await applyPlanOps('eve', [{ kind: 'task', doc: { ...t, spaceId: 'u_eve', updatedAt: t.updatedAt + 8 } }], st, gfOrgs)).skipped[0].reason, 'not_yours');
});

test('comments and cheers', async () => {
  const st = memStore();
  const t = blankTask('kenne', { id: 'chattask01', title: 'Choir', people: [{ name: 'Dana', uid: 'dana' }] });
  await applyPlanOps('kenne', [{ kind: 'task', doc: t }], st, gfOrgs);
  const c = await addComment('dana', { name: 'Dana Moore' }, t.id, '  Slides are loaded  ', st, gfOrgs);
  assert.equal(c.text, 'Slides are loaded');
  assert.equal(st.m.get('planTasks/chattask01').commentCount, 1);
  assert.equal((await listComments('kenne', t.id, st, gfOrgs)).length, 1);
  await assert.rejects(listComments('zed', t.id, st, gfOrgs));
  await assert.rejects(deleteComment('zed', c.id, st, gfOrgs));
  assert.deepEqual(await toggleCheer('kenne', t.id, st, gfOrgs), ['kenne']);
  assert.deepEqual(await toggleCheer('kenne', t.id, st, gfOrgs), []);
  await deleteComment('dana', c.id, st, gfOrgs);
  assert.equal(st.m.get('planTasks/chattask01').commentCount, 0);
  // a later full-doc sync from the owner doesn't wipe server-owned counts
  await toggleCheer('dana', t.id, st, gfOrgs);
  await applyPlanOps('kenne', [{ kind: 'task', doc: { ...t, title: 'Choir slides', cheerUids: [], updatedAt: Date.now() + 50_000 } }], st, gfOrgs);
  assert.deepEqual(st.m.get('planTasks/chattask01').cheerUids, ['dana']);
});

test('store: losing access drops shared docs, keeps personal ones', async () => {
  const server = memStore();
  const api: PlanApi = {
    state: async () => loadPlanState('mo', server, gfOrgs),
    sync: async ops => { await applyPlanOps('mo', ops, server, gfOrgs); return loadPlanState('mo', server, gfOrgs); },
  };
  await applyPlanOps('kenne', [{ kind: 'task', doc: blankTask('kenne', { id: 'orgtask001', spaceId: orgSpaceId('gf') }) }], server, gfOrgs);
  const s = new PlanStore('mo', api, { flushDelayMs: 10_000 });
  s.putTask(blankTask('mo', { id: 'mytask0001', title: 'mine' }));
  await s.flush();
  assert.ok(s.state.tasks.orgtask001);
  MEMBERS.mo.status = 'BANNED';
  await s.pull();
  MEMBERS.mo.status = 'ACTIVE';
  assert.equal(s.state.tasks.orgtask001, undefined);
  assert.ok(s.state.tasks.mytask0001);
  s.stop();
});

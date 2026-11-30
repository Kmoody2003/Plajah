// Plajah Plan — parser, completion, model, signals, server sync and client store.
//   npx tsx --test tests/plan.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { activeTrigger, completeTrigger, parseQuickAdd, rankNames } from '../services/plan/quickAdd';
import { blankTask, bucketFor, dueLabel, doneThisWeek, emptyPlanState, sanitizeTask, toYmd, type PlanTask } from '../services/plan/model';
import { applySignal } from '../services/plan/signals';
import { applyPlanOps, loadPlanState, type PlanStorage } from '../services/plan/sync';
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
    listByOwner: async (c, uid) => [...m.entries()].filter(([k, v]) => k.startsWith(c + '/') && v.ownerUid === uid).map(([, v]) => v),
  };
}

test('server sync: last writer wins, cannot overwrite another person', async () => {
  const st = memStore();
  const t = blankTask('alice', { id: 'shared0001', title: 'v2', updatedAt: 200 });
  assert.equal((await applyPlanOps('alice', [{ kind: 'task', doc: t }], st, 1e6)).applied, 1);
  const older = await applyPlanOps('alice', [{ kind: 'task', doc: { ...t, title: 'v1', updatedAt: 100 } }], st, 1e6);
  assert.equal(older.skipped[0].reason, 'older');
  const hijack = await applyPlanOps('mallory', [{ kind: 'task', doc: { ...t, title: 'mine', updatedAt: 999 } }], st, 1e6);
  assert.equal(hijack.skipped[0].reason, 'not_yours');
  const s = await loadPlanState('alice', st);
  assert.equal(s.tasks[0].title, 'v2');
  assert.equal((await loadPlanState('mallory', st)).tasks.length, 0);
});

function fakeApi(st: PlanStorage, uid: string, fail = { on: false }): PlanApi {
  return {
    state: async () => { if (fail.on) throw new Error('down'); return loadPlanState(uid, st); },
    sync: async ops => { if (fail.on) throw new Error('down'); await applyPlanOps(uid, ops, st); return loadPlanState(uid, st); },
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
  await applyPlanOps('k', [{ kind: 'task', doc: blankTask('k', { id: 'racetask01', title: 'server', updatedAt: 1 }) }], server);
  s.putTask(blankTask('k', { id: 'racetask01', title: 'local' }));
  await s.pull();
  assert.equal(s.state.tasks.racetask01.title, 'local');
  s.stop();
});

test('toYmd is local calendar', () => { assert.equal(toYmd(new Date(2026, 0, 5, 23, 59)), '2026-01-05'); });

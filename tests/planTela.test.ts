// Plajah Plan on the Tela document stack — project ⇄ Tela doc mapping.
//   npx tsx --test tests/planTela.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { blankProject, blankTask, sanitizeProject, type PlanTask } from '../services/plan/model';
import {
  briefFromBlocks, buildPlanTelaDoc, planBoundDevices, planContentDiffers, planFieldOf, planTelaDocId, planTasksBase,
  taskFromRow, taskPatchFromCell,
} from '../services/plan/telaProject';
import type { TelaBaseDevice, TelaWriterDevice } from '../types';

const UID = 'kenneUid1';
const project = blankProject(UID, { id: 'pEaster2027aa', name: 'Easter 2027', createdAt: 1, updatedAt: 1 });
const t = (id: string, patch: Partial<PlanTask> = {}) => blankTask(UID, { id, projectId: project.id, title: id, ...patch });
const tasks = [
  t('tPrintPrograms', { title: 'Print programs', status: 'doing', dueDate: '2027-03-20', people: [{ name: 'Ana', uid: 'anaUid' }] }),
  t('tBookChoirxx', { title: 'Book choir', status: 'next', priority: 'high' }),
  t('tOldDeleted', { deleted: true }),
  blankTask(UID, { id: 'tOtherProject', projectId: 'pOtherProject', title: 'Not this one' }),
];

const baseOf = (d: ReturnType<typeof buildPlanTelaDoc>) => Object.values(d.devices).find(x => x.type === 'BASE') as TelaBaseDevice;
const writerOf = (d: ReturnType<typeof buildPlanTelaDoc>) => Object.values(d.devices).find(x => x.type === 'WRITER') as TelaWriterDevice;

test('a project is a Tela doc: brief Writer + tasks Base, both bound to Plan', () => {
  const doc = buildPlanTelaDoc(project, tasks, UID, null, 5);
  assert.equal(doc.id, planTelaDocId(project.id));
  assert.equal(doc.title, 'Easter 2027');
  assert.equal(doc.frames.length, 2);
  const base = baseOf(doc), writer = writerOf(doc);
  assert.deepEqual([base.domainBinding?.provider, base.domainBinding?.entity, base.domainBinding?.recordId], ['PLAN', 'PLAN_TASKS', project.id]);
  assert.deepEqual([writer.domainBinding?.provider, writer.domainBinding?.entity], ['PLAN', 'PLAN_BRIEF']);
  // Only this project's live tasks, Doing first; row id = task id.
  assert.deepEqual(base.rows.map(r => r.id), ['tPrintPrograms', 'tBookChoirxx']);
  const row = base.rows[0].values;
  assert.equal(row.plan_title, 'Print programs');
  assert.equal(row.plan_status, 'Doing');
  assert.equal(row.plan_dueDate, '2027-03-20');
  assert.equal(row.plan_people, 'Ana');
  assert.equal(writer.blocks[0].kind, 'h1');
  assert.equal(writer.blocks[0].text, 'Easter 2027');
});

test('refreshing keeps what people did in Tela: moved frames, extra pages, their own fields', () => {
  const first = buildPlanTelaDoc(project, tasks, UID, null, 5);
  const base = baseOf(first);
  const moved = {
    ...first,
    frames: [...first.frames.map(f => ({ ...f, x: f.x + 100 })), { id: 'frmMine', kind: 'PAPER', preset: 'LETTER', x: 0, y: 2000, w: 816, h: 1056, deviceIds: [] } as any],
    devices: {
      ...first.devices,
      [base.id]: { ...base, fields: [...base.fields, { id: 'fldBudget', name: 'Budget', type: 'NUMBER' as const }], rows: base.rows.map(r => r.id === 'tPrintPrograms' ? { ...r, values: { ...r.values, fldBudget: '240' } } : r) },
    },
  };
  const next = buildPlanTelaDoc(project, [...tasks, t('tNewOnexxxx', { title: 'Order lilies' })], UID, moved, 9);
  assert.equal(next.frames.length, 3);
  assert.equal(next.frames[0].x, 100);
  const nb = baseOf(next);
  assert.equal(nb.id, base.id);
  assert.ok(nb.fields.some(f => f.id === 'fldBudget'));
  assert.equal(nb.rows.find(r => r.id === 'tPrintPrograms')!.values.fldBudget, '240');
  assert.ok(nb.rows.some(r => r.id === 'tNewOnexxxx'));
  assert.equal(planFieldOf(nb.fields.find(f => f.id === 'fldBudget')), null);
});

test('cell edits in Tela mean the same thing as edits in Plan', () => {
  const task = tasks[0];
  assert.deepEqual(taskPatchFromCell(task, 'status', 'Done', 42), { status: 'done', doneAt: 42 });
  assert.equal(taskPatchFromCell(task, 'status', 'Bogus'), null);
  assert.equal(taskPatchFromCell(task, 'title', '   '), null, 'clearing a title to retype it is not a rename');
  assert.deepEqual(taskPatchFromCell(task, 'title', 'Print 400 programs'), { title: 'Print 400 programs' });
  assert.deepEqual(taskPatchFromCell(task, 'dueDate', ''), { dueDate: null, dueTime: null });
  assert.equal(taskPatchFromCell(task, 'dueDate', '2027-3-1'), null);
  assert.deepEqual(taskPatchFromCell(task, 'dueTime', '9:30'), { dueTime: '09:30' });
  assert.deepEqual(taskPatchFromCell(task, 'priority', 'Urgent'), { priority: 'urgent' });
  const people = taskPatchFromCell(task, 'people', 'ana, @Ben');
  assert.deepEqual(people, { people: [{ name: 'Ana', uid: 'anaUid' }, { name: 'Ben' }], assigneeUids: ['anaUid'] }, 'Ana keeps her Plajah identity');
  assert.equal(taskPatchFromCell(task, 'people', 'Ana'), null);
});

test('a row added in Tela becomes a task in the project', () => {
  const task = taskFromRow({ id: 'row_1764500000000_ab12c', values: { plan_title: 'Call florist', plan_status: 'Waiting', fldBudget: '9' } }, project, UID, 7);
  assert.equal(task.id, 'row_1764500000000_ab12c');
  assert.equal(task.projectId, project.id);
  assert.equal(task.spaceId, project.spaceId);
  assert.equal(task.title, 'Call florist');
  assert.equal(task.status, 'waiting');
  assert.equal(taskFromRow({ id: 'x', values: {} }, project, UID).title, 'New task');
});

test('the brief round-trips and is cleaned for the server', () => {
  const brief = briefFromBlocks([
    { id: 'b1', kind: 'h1', text: 'Easter <em>2027</em>' },
    { id: 'b2', kind: 'p', text: 'Sunrise <script>x</script><strong onclick="x">service</strong>' },
  ]);
  assert.deepEqual(brief[1], { id: 'b2', kind: 'p', text: 'Sunrise x<strong>service</strong>' });
  const p = sanitizeProject({ ...project, brief: [...brief, { id: 'b3', kind: 'h9', text: '<img src=x onerror=1>hi' }] }, UID)!;
  assert.equal(p.brief!.length, 3);
  assert.deepEqual(p.brief![2], { id: 'b3', kind: 'p', text: 'hi' });
  const doc = buildPlanTelaDoc(p, tasks, UID, null, 5);
  assert.equal(writerOf(doc).blocks[0].text, 'Easter <em>2027</em>');
});

test('a refresh is only saved when Plan content actually changed', () => {
  const a = buildPlanTelaDoc(project, tasks, UID, null, 5);
  const same = buildPlanTelaDoc(project, tasks, UID, a, 99);
  assert.equal(planContentDiffers(a, same, project.id), false);
  const changed = buildPlanTelaDoc(project, tasks.map(x => x.id === 'tBookChoirxx' ? { ...x, status: 'done' as const } : x), UID, a, 99);
  assert.equal(planContentDiffers(a, changed, project.id), true);
  assert.deepEqual(Object.keys(planBoundDevices(changed, project.id)).sort(), Object.keys(a.devices).sort());
  assert.equal(planTasksBase(project, []).rows.length, 0);
});

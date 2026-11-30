// Plajah Plan on the Tela document stack.
//
// Every Plan project IS a Tela document: `tela_plan_<projectId>`.
//   • the brief is a Tela Writer (domainBinding PLAN / PLAN_BRIEF), so it is written, printed, exported and versioned in Tela;
//   • the tasks are a Tela Base (domainBinding PLAN / PLAN_TASKS): one row per task, row id = task id.
// Edits in either place land on the same records. Plan's server copy (planTasks / planProjects) is the index the
// server needs to answer "assigned to me", Spaces, the daily digest and self-finishing tasks; the Tela bridge
// (components/plan/planTela.ts) keeps the two in step through the same domain-binding wire Chora's lyrics use.
//
// Pure: no storage, no network. Tested in tests/planTela.test.ts.

import type { TelaBaseDevice, TelaBlock, TelaDoc, TelaDomainBinding, TelaField, TelaFrame, TelaRow, TelaWriterDevice } from '../../types';
import {
  blankTask, cleanInlineHtml, newPlanId, PLAN_ID_RE, PLAN_PRIORITIES, PLAN_STATUS_LABEL, PLAN_STATUSES,
  type PlanBriefBlock, type PlanPerson, type PlanPriority, type PlanProject, type PlanStatus, type PlanTask,
} from './model';

export const planTelaDocId = (projectId: string) => `tela_plan_${projectId}`.replace(/[^a-z0-9_-]/gi, '_');
export const PLAN_TELA_DOC_PREFIX = 'tela_plan_';

/** The Plan fields of the tasks Base. Field id = `plan_<domainField>`; any other field people add stays theirs. */
export type PlanTaskField = 'title' | 'status' | 'dueDate' | 'dueTime' | 'people' | 'priority' | 'notes';
const PRIORITY_LABEL: Record<PlanPriority, string> = { none: 'None', low: 'Low', high: 'High', urgent: 'Urgent' };
const fid = (f: PlanTaskField) => `plan_${f}`;
export function planTaskFields(): TelaField[] {
  const f = (domainField: PlanTaskField, name: string, type: TelaField['type'], options?: string[]): TelaField =>
    ({ id: fid(domainField), name, type, ...(options ? { options } : {}), domainField });
  return [
    f('title', 'Task', 'TEXT'),
    f('status', 'Status', 'SELECT', PLAN_STATUSES.map(s => PLAN_STATUS_LABEL[s])),
    f('dueDate', 'Due', 'DATE'),
    f('dueTime', 'Time', 'TEXT'),
    f('people', 'People', 'TEXT'),
    f('priority', 'Priority', 'SELECT', PLAN_PRIORITIES.map(p => PRIORITY_LABEL[p])),
    f('notes', 'Notes', 'TEXT'),
  ];
}
const PLAN_FIELD_IDS = new Set(planTaskFields().map(f => f.id));
export const isPlanField = (fieldId: string) => PLAN_FIELD_IDS.has(fieldId);
export function planFieldOf(field: Pick<TelaField, 'id' | 'domainField'> | undefined): PlanTaskField | null {
  if (!field || !PLAN_FIELD_IDS.has(field.id)) return null;
  return (field.domainField ?? field.id.slice(5)) as PlanTaskField;
}

const binding = (entity: 'PLAN_BRIEF' | 'PLAN_TASKS', project: PlanProject): TelaDomainBinding => ({
  provider: 'PLAN', entity, direction: 'BIDIRECTIONAL', recordId: project.id,
  field: entity === 'PLAN_BRIEF' ? 'brief' : 'tasks',
  label: entity === 'PLAN_BRIEF' ? `${project.name} · brief, live with Plan` : `${project.name} · tasks, live with Plan`,
});
export const isPlanBinding = (b: TelaDomainBinding | undefined, entity?: 'PLAN_BRIEF' | 'PLAN_TASKS'): b is TelaDomainBinding =>
  !!b && b.provider === 'PLAN' && !!b.recordId && (!entity || b.entity === entity);

// ── task ⇄ row ───────────────────────────────────────────────────────────────────────────────────────

export function taskRowValues(t: PlanTask): Record<string, string> {
  const v: Record<string, string> = {
    [fid('title')]: t.title,
    [fid('status')]: PLAN_STATUS_LABEL[t.status],
    [fid('priority')]: PRIORITY_LABEL[t.priority],
  };
  if (t.dueDate) v[fid('dueDate')] = t.dueDate;
  if (t.dueTime) v[fid('dueTime')] = t.dueTime;
  if (t.people.length) v[fid('people')] = t.people.map(p => p.name).join(', ');
  if (t.notes) v[fid('notes')] = t.notes;
  return v;
}

const STATUS_BY_LABEL = new Map<string, PlanStatus>(PLAN_STATUSES.flatMap(s => [[PLAN_STATUS_LABEL[s].toLowerCase(), s], [s, s]] as [string, PlanStatus][]));
const PRIORITY_BY_LABEL = new Map<string, PlanPriority>(PLAN_PRIORITIES.map(p => [p, p] as [string, PlanPriority]));

/**
 * What one Tela cell edit means for the task, or null when it means nothing yet (an empty title while someone
 * retypes it, a half-typed time). Never invents: unknown status/priority text is ignored.
 */
export function taskPatchFromCell(task: PlanTask, field: PlanTaskField, raw: string, now = Date.now()): Partial<PlanTask> | null {
  const value = String(raw ?? '');
  switch (field) {
    case 'title': { const title = value.trim().slice(0, 300); return title && title !== task.title ? { title } : null; }
    case 'notes': return value !== task.notes ? { notes: value.slice(0, 10_000) } : null;
    case 'status': {
      const status = STATUS_BY_LABEL.get(value.trim().toLowerCase());
      if (!status || status === task.status) return null;
      return { status, doneAt: status === 'done' ? now : null };
    }
    case 'priority': {
      const priority = PRIORITY_BY_LABEL.get(value.trim().toLowerCase() || 'none');
      return priority && priority !== task.priority ? { priority } : null;
    }
    case 'dueDate': {
      const v = value.trim();
      if (!v) return task.dueDate ? { dueDate: null, dueTime: null } : null;
      return /^\d{4}-\d{2}-\d{2}$/.test(v) && v !== task.dueDate ? { dueDate: v } : null;
    }
    case 'dueTime': {
      const v = value.trim();
      if (!v) return task.dueTime ? { dueTime: null } : null;
      const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v);
      if (!m) return null;
      const hhmm = `${m[1].padStart(2, '0')}:${m[2]}`;
      return hhmm !== task.dueTime ? { dueTime: hhmm } : null;
    }
    case 'people': {
      const names = value.split(',').map(s => s.trim().replace(/^@/, '')).filter(Boolean).slice(0, 12);
      // Keep the Plajah identity of anyone already on the task; a new typed name has none until picked in Plan.
      const people: PlanPerson[] = names.map(n => task.people.find(p => p.name.toLowerCase() === n.toLowerCase()) ?? { name: n.slice(0, 80) });
      const same = people.length === task.people.length && people.every((p, i) => p.name === task.people[i].name);
      return same ? null : { people, assigneeUids: [...new Set(people.map(p => p.uid).filter((u): u is string => !!u))] };
    }
  }
}

/** A row added in Tela becomes a task in the project (row id kept as the task id when it can be). */
export function taskFromRow(row: Pick<TelaRow, 'id' | 'values'>, project: PlanProject, uid: string, now = Date.now()): PlanTask {
  let t = blankTask(uid, { id: PLAN_ID_RE.test(row.id) ? row.id : newPlanId('t'), projectId: project.id, spaceId: project.spaceId, title: 'New task', order: now }, now);
  for (const [fieldId, value] of Object.entries(row.values || {})) {
    const f = planFieldOf({ id: fieldId });
    if (!f) continue;
    const patch = taskPatchFromCell(t, f, value, now);
    if (patch) t = { ...t, ...patch };
  }
  return t;
}

const STATUS_RANK: Record<PlanStatus, number> = { doing: 0, next: 1, waiting: 2, done: 3 };
/** The tasks Base for a project. `prior` keeps the device id, any fields people added and their values. */
export function planTasksBase(project: PlanProject, tasks: PlanTask[], prior?: TelaBaseDevice): TelaBaseDevice {
  const live = tasks.filter(t => t.projectId === project.id && !t.deleted)
    .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.order - b.order || a.createdAt - b.createdAt);
  const extraFields = (prior?.fields ?? []).filter(f => !isPlanField(f.id));
  const priorRows = new Map((prior?.rows ?? []).map(r => [r.id, r]));
  const rows: TelaRow[] = live.map(t => {
    const before = priorRows.get(t.id);
    const extra: Record<string, string> = {};
    if (before) for (const f of extraFields) if (before.values[f.id] !== undefined) extra[f.id] = before.values[f.id];
    return { id: t.id, values: { ...taskRowValues(t), ...extra } };
  });
  return {
    id: prior?.id ?? `dev_plan_tasks_${project.id}`.slice(0, 60), type: 'BASE', name: 'Tasks',
    fields: [...planTaskFields(), ...extraFields], rows, domainBinding: binding('PLAN_TASKS', project),
  };
}

// ── brief ⇄ Writer ───────────────────────────────────────────────────────────────────────────────────

export function briefBlocks(project: PlanProject): TelaBlock[] {
  if (project.brief?.length) return project.brief.map(b => ({ id: b.id, kind: b.kind, text: b.text }));
  return [
    { id: `blk_${project.id}_h`, kind: 'h1', text: escapeHtml(project.name) },
    { id: `blk_${project.id}_p`, kind: 'p', text: '' },
  ];
}
export function briefFromBlocks(blocks: TelaBlock[]): PlanBriefBlock[] {
  return blocks.slice(0, 300).map(b => ({ id: String(b.id).slice(0, 200), kind: (['h1', 'h2', 'p', 'li'] as const).includes(b.kind) ? b.kind : 'p', text: cleanInlineHtml(b.text) }));
}
export function planBriefWriter(project: PlanProject, prior?: TelaWriterDevice): TelaWriterDevice {
  // A Writer with a rich `story` derives its blocks from it; Plan owns the blocks, so the bound Writer stays block-based.
  return { id: prior?.id ?? `dev_plan_brief_${project.id}`.slice(0, 60), type: 'WRITER', mode: 'DOCUMENT', blocks: briefBlocks(project), domainBinding: binding('PLAN_BRIEF', project) };
}
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ── the document ─────────────────────────────────────────────────────────────────────────────────────

function findBound<T extends TelaBaseDevice | TelaWriterDevice>(doc: TelaDoc | null | undefined, type: T['type'], entity: 'PLAN_BRIEF' | 'PLAN_TASKS', projectId: string): T | undefined {
  if (!doc) return undefined;
  return Object.values(doc.devices).find(d => d?.type === type && 'domainBinding' in d && isPlanBinding(d.domainBinding, entity) && d.domainBinding.recordId === projectId) as T | undefined;
}

/**
 * The project's Tela document. With `prior` (the doc as it is now), only the Plan-bound devices and the title
 * are refreshed: frames people moved, pages they added and anything else they put on the canvas stay.
 */
export function buildPlanTelaDoc(project: PlanProject, tasks: PlanTask[], ownerId: string, prior?: TelaDoc | null, now = Date.now()): TelaDoc {
  const oldWriter = findBound<TelaWriterDevice>(prior, 'WRITER', 'PLAN_BRIEF', project.id);
  const oldBase = findBound<TelaBaseDevice>(prior, 'BASE', 'PLAN_TASKS', project.id);
  const writer = planBriefWriter(project, oldWriter);
  const base = planTasksBase(project, tasks, oldBase);
  const frames: TelaFrame[] = prior ? [...prior.frames] : [];
  if (!oldWriter) frames.push({ id: `frm_plan_brief_${project.id}`.slice(0, 60), kind: 'PAPER', preset: 'LETTER', orientation: 'PORTRAIT', x: 0, y: 0, w: 816, h: 1056, deviceIds: [writer.id], label: 'Brief' });
  if (!oldBase) frames.push({ id: `frm_plan_tasks_${project.id}`.slice(0, 60), kind: 'BOARD', preset: 'FREE', x: 912, y: 0, w: 1120, h: 720, deviceIds: [base.id], label: 'Tasks · live with Plan' });
  return {
    ...(prior ?? {}),
    id: planTelaDocId(project.id),
    ownerId: prior?.ownerId ?? ownerId,
    title: project.name,
    frames,
    devices: { ...(prior?.devices ?? {}), [writer.id]: writer, [base.id]: base },
    bindings: prior?.bindings ?? [],
    createdAt: prior?.createdAt ?? project.createdAt ?? now,
    updatedAt: now,
  } as TelaDoc;
}

/** True when the Plan-bound content of `a` and `b` differs (so a refresh is worth a save). */
export function planContentDiffers(a: TelaDoc | null | undefined, b: TelaDoc, projectId: string): boolean {
  if (!a || a.title !== b.title) return true;
  const pick = (d: TelaDoc) => JSON.stringify([
    findBound<TelaWriterDevice>(d, 'WRITER', 'PLAN_BRIEF', projectId)?.blocks,
    (({ fields, rows }: TelaBaseDevice) => ({ fields, rows }))(findBound<TelaBaseDevice>(d, 'BASE', 'PLAN_TASKS', projectId) ?? { fields: [], rows: [] } as unknown as TelaBaseDevice),
  ]);
  return pick(a) !== pick(b);
}

/** The bound devices of a doc (what a live refresh replaces in an open Tela editor). */
export function planBoundDevices(doc: TelaDoc, projectId: string): Record<string, TelaBaseDevice | TelaWriterDevice> {
  const out: Record<string, TelaBaseDevice | TelaWriterDevice> = {};
  const w = findBound<TelaWriterDevice>(doc, 'WRITER', 'PLAN_BRIEF', projectId); if (w) out[w.id] = w;
  const b = findBound<TelaBaseDevice>(doc, 'BASE', 'PLAN_TASKS', projectId); if (b) out[b.id] = b;
  return out;
}

/** Cheap change key for one project: refresh its doc only when this moves. */
export function planProjectStamp(project: PlanProject, tasks: PlanTask[]): string {
  let n = project.updatedAt, c = 0;
  for (const t of tasks) if (t.projectId === project.id) { n = Math.max(n, t.updatedAt); c++; }
  return `${n}:${c}`;
}

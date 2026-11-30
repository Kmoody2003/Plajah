// Plajah Plan — the "+ Plan" action every tool can call, and progress reports from the work itself.
//
//   await addToPlan({ title: 'Print 400 programs', source: { kind: 'tela', id: docId, label: 'Tela · Easter program' },
//                     doneWhen: 'delivered' });
//   reportWorkStage({ sourceKind: 'tela', sourceId: docId, stage: 'sent_to_printer', label: 'Sent to Copy Corner' });
//
// Both work with Plan closed: the task is saved through the same offline-safe store Plan uses (it waits on
// this device and syncs when online), and the stage goes to the server so everyone's linked tasks move.

import { blankTask, type PlanPerson, type PlanPriority, type PlanSource, type PlanTask } from './model';
import { PlanStore, type PlanApi } from './store';
import { emitPlanSignal, type PlanSignal } from './signals';
import { parseQuickAdd } from './quickAdd';

export interface AddToPlanInput {
  title: string;
  source?: PlanSource | null;
  /** Stage of the linked work that finishes the task by itself (signals.ts PIPELINES). */
  doneWhen?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  people?: PlanPerson[];
  priority?: PlanPriority;
  notes?: string;
  /** Space id (defaults to the person's own plan). */
  spaceId?: string;
  projectId?: string | null;
  /** Read dates, @people and !priority out of the title like Plan's quick add. */
  parse?: boolean;
}

let active: PlanStore | null = null;
/** Plan's open workspace registers its store so "+ Plan" lands in it live. */
export function setActivePlanStore(s: PlanStore | null): void { active = s; }
/** The open Plan workspace's store, if any (Tela edits to a project's doc land in it live). */
export function activePlanStore(): PlanStore | null { return active; }

export function buildPlanTask(uid: string, input: AddToPlanInput, now = new Date()): PlanTask {
  let { title } = input;
  let extra: Partial<PlanTask> = {};
  if (input.parse) {
    const p = parseQuickAdd(title, now);
    title = p.title || title;
    extra = { dueDate: p.dueDate, dueTime: p.dueTime, people: p.people, priority: p.priority };
  }
  return blankTask(uid, {
    title: title.trim().slice(0, 300) || 'Untitled task',
    notes: input.notes ?? '',
    source: input.source ?? null,
    doneWhen: input.doneWhen ?? null,
    ...extra,
    ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
    ...(input.dueTime !== undefined ? { dueTime: input.dueTime } : {}),
    ...(input.people ? { people: input.people } : {}),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
    order: now.getTime(),
  });
}

/** Add a task from anywhere. Returns the task (already saved on this device; syncing in the background). */
export async function addToPlan(uid: string, api: PlanApi | null, input: AddToPlanInput): Promise<PlanTask> {
  const store = active && active.uid === uid ? active : new PlanStore(uid, api, { flushDelayMs: 0 });
  const task = buildPlanTask(uid, input);
  store.putTask(task);
  if (store !== active) { await store.flush().catch(() => {}); store.stop(); }
  return task;
}

/** Report where a piece of work is. Updates the open Plan at once and everyone's linked tasks on the server. */
export async function reportWorkStage(api: Pick<PlanApi, 'signal'> | null, sig: PlanSignal): Promise<void> {
  emitPlanSignal(sig);
  try { await api?.signal?.(sig); } catch { /* the open Plan already moved; the server catches up on the next report */ }
}

// Plajah Plan — the launcher. Turns a scout find (or one calendar event) into real work:
//   1. starts the app projects through components/plan/workAdapters.ts (Tela script, Fabula project, Chora album…),
//   2. saves a Plan project that links to all of them, with the kit's tasks dated back from the event,
//   3. tells the rest of the app (Post Man calendar, the companion panel, Plan itself) that Plan changed.
// Undo deletes the Plan project + tasks (tombstones keep the event from being set up again). The app documents
// are the person's work and are never deleted by Plan.

import { auth } from '../../services/firebase';
import { emptyPlanState, mergeDocs, type PlanLink, type PlanOp, type PlanState, type PlanTask } from '../../services/plan/model';
import { calSourceKey, type CalEventLike } from '../../services/plan/calendarBridge';
import { inferWorkKit, AUTO_SETUP_CONFIDENCE } from '../../services/plan/intent';
import { planDocsFor, type ScoutFind } from '../../services/plan/scout';
import { planApi } from './planClient';

export const PLAN_CHANGED_EVENT = 'plajah:plan-changed';
export const PLAN_SETUP_EVENT = 'plajah:plan-setup';
export const WORK_CONTEXT_EVENT = 'plajah:work-context';

/** An app saying "this is the piece of work on screen" — the companion panel narrows to its Plan project. */
export function announceWork(app: string, id: string | null): void {
  window.dispatchEvent(new CustomEvent(WORK_CONTEXT_EVENT, { detail: { app, id } }));
}

export function planChanged(): void { window.dispatchEvent(new CustomEvent(PLAN_CHANGED_EVENT)); }

export async function loadPlanState(): Promise<PlanState> {
  const api = planApi();
  if (!api) return emptyPlanState();
  const st = await api.state();
  return { tasks: mergeDocs({}, st.tasks), projects: mergeDocs({}, st.projects) };
}

export interface SetupResult { project: { id: string; name: string }; links: PlanLink[]; opened: string[]; failed: string[] }

/** Set up one find: start the apps, save the Plan project. `open` jumps into the first app afterwards. */
export async function setUpFind(find: ScoutFind, opts: { open?: boolean; state?: PlanState } = {}): Promise<SetupResult> {
  const api = planApi();
  const uid = auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.uid : null;
  if (!api || !uid) throw new Error('Sign in to set up work from your calendar.');
  const state = opts.state ?? await loadPlanState();
  const { project, tasks } = planDocsFor(find, uid, state);

  const { runLaunch } = await import('./workAdapters');
  const links: PlanLink[] = [], opened: string[] = [], failed: string[] = [];
  for (const l of find.kit.launches) {
    try {
      const link = await runLaunch(l, { planProjectId: project.id });
      if (link) { links.push(link); opened.push(link.label); }
    } catch (e) {
      console.warn('[plan] could not start', l.kind, e);
      failed.push(l.title);
    }
  }
  project.links = links;
  const ops: PlanOp[] = [{ kind: 'project', doc: project }, ...tasks.map(doc => ({ kind: 'task' as const, doc }))];
  await api.sync(ops);
  planChanged();
  const result: SetupResult = { project: { id: project.id, name: project.name }, links, opened, failed };
  window.dispatchEvent(new CustomEvent(PLAN_SETUP_EVENT, { detail: result }));
  if (opts.open && links[0]) openPlanLink(links[0]);
  return result;
}

/** "Start the work" on a Post Man event. Null when that event was already set up. */
export async function setUpFromCalendarEvent(ev: CalEventLike, opts: { open?: boolean } = {}): Promise<SetupResult | null> {
  const state = await loadPlanState();
  const key = calSourceKey(ev);
  if (Object.values(state.projects).some(p => p.sourceKey === key && !p.deleted)) return null;
  const when = new Date(ev.start);
  const ymd = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
  const kit = inferWorkKit({ title: ev.title, notes: ev.notes, dueDate: ymd });
  if (!kit) throw new Error('Plan could not tell what work this is. Add it to Plan from Plan instead.');
  return setUpFind({ key, from: { kind: 'calendar', id: ev.id, label: ev.title, when: ymd }, kit, auto: kit.confidence >= AUTO_SETUP_CONFIDENCE }, { ...opts, state });
}

/** Undo a setup: the Plan project and its kit tasks go (as tombstones). A task it adopted goes back to no project. */
export async function undoSetup(projectId: string): Promise<void> {
  const api = planApi(); if (!api) return;
  const state = await loadPlanState();
  const p = state.projects[projectId]; if (!p) return;
  const now = Date.now();
  const ops: PlanOp[] = [{ kind: 'project', doc: { ...p, deleted: true, updatedAt: now } }];
  for (const t of Object.values(state.tasks)) {
    if (t.projectId !== projectId || t.deleted) continue;
    ops.push({ kind: 'task', doc: t.source?.kind === 'kit' ? { ...t, deleted: true, updatedAt: now } : { ...t, projectId: null, updatedAt: now } });
  }
  await api.sync(ops);
  planChanged();
}

export async function markPlanTaskDone(taskId: string): Promise<void> {
  const api = planApi(); if (!api) throw new Error('Sign in to update your plan.');
  const state = await loadPlanState();
  const t: PlanTask | undefined = state.tasks[taskId];
  if (!t) throw new Error('That task is no longer in your plan.');
  const now = Date.now();
  await api.sync([{ kind: 'task', doc: { ...t, status: 'done', doneAt: now, updatedAt: now } }]);
  planChanged();
}

/** Open a piece of linked work in its own app (components/plan/workAdapters.ts knows how each app opens). */
export function openPlanLink(l: PlanLink): void {
  void import('./workAdapters').then(m => m.openLink(l)).catch(e => console.warn('[plan] open', e));
}

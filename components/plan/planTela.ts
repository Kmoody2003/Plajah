// Plan ⇄ Tela bridge (client). Each Plan project is a Tela document (services/plan/telaProject.ts); this keeps them in step.
//
//   Plan → Tela: PlanWorkspace runs syncPlanToTela(store). When a project or its tasks change, its Tela doc is rebuilt
//                (bound devices only). If Tela has that doc open, the editor takes the new devices itself
//                (PLAN_TELA_REFRESH_EVENT) and saves; otherwise the doc is saved here.
//   Tela → Plan: Tela's domain-binding hooks (services/telaDomainAdapters.ts) call planTela* below; edits go through a
//                PlanStore — the open Plan's, or a quiet one of our own — so they are offline-safe and sync like any Plan edit.

import { auth } from '../../services/firebase';
import { loadTelaDoc, saveTelaDoc } from '../../services/telaStore';
import type { TelaBaseDevice, TelaBlock, TelaDoc, TelaRow, TelaWriterDevice } from '../../types';
import { activePlanStore } from '../../services/plan/addToPlan';
import { liveProjects, liveTasks } from '../../services/plan/model';
import { PlanStore } from '../../services/plan/store';
import {
  briefFromBlocks, buildPlanTelaDoc, isPlanBinding, planBoundDevices, planContentDiffers, planFieldOf, planProjectStamp,
  planTelaDocId, taskFromRow, taskPatchFromCell,
} from '../../services/plan/telaProject';
import { planApi } from './planClient';

/** Fired on window before a background save; an open Tela editor showing `docId` takes `devices` and sets `handled`. */
export const PLAN_TELA_REFRESH_EVENT = 'plan:tela-refresh';
export interface PlanTelaRefreshDetail { docId: string; devices: TelaDoc['devices']; handled?: boolean }

// ── the store Tela writes through ────────────────────────────────────────────────────────────────────
let quiet: PlanStore | null = null;
function signedInUid(): string | null { const u = auth.currentUser; return u && !u.isAnonymous ? u.uid : null; }
/** The open Plan's store, or one of our own for when Tela is used with Plan closed. */
export function planStoreForTela(): PlanStore | null {
  const uid = signedInUid();
  if (!uid) return null;
  const a = activePlanStore();
  if (a && a.uid === uid) return a;
  if (!quiet || quiet.uid !== uid) quiet = new PlanStore(uid, planApi(), { flushDelayMs: 400 });
  else quiet.reloadLocal();   // Plan may have been open (and edited) since: never write back an old copy
  return quiet;
}
const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<void>(r => setTimeout(r, ms))]);

/** Edits that came from Tela: don't echo them straight back into the editor someone is typing in. */
const fromTela = new Map<string, number>();
const markFromTela = (projectId: string) => fromTela.set(projectId, Date.now() + 2500);
const echoing = (projectId: string) => (fromTela.get(projectId) ?? 0) > Date.now();

// ── Plan → Tela ──────────────────────────────────────────────────────────────────────────────────────

async function writeProjectDoc(store: PlanStore, projectId: string, opts: { force?: boolean } = {}): Promise<TelaDoc | null> {
  const project = store.state.projects[projectId];
  if (!project || project.deleted) return null;
  const docId = planTelaDocId(projectId);
  const prior = await loadTelaDoc(docId);
  const next = buildPlanTelaDoc(project, liveTasks(store.state), store.uid, prior);
  if (!opts.force && !planContentDiffers(prior, next, projectId)) return prior;
  const detail: PlanTelaRefreshDetail = { docId, devices: planBoundDevices(next, projectId) };
  try { window.dispatchEvent(new CustomEvent(PLAN_TELA_REFRESH_EVENT, { detail })); } catch { /* no window */ }
  if (!detail.handled) await saveTelaDoc(next);
  return next;
}

/** Open a project's document in Tela (made on first open; brought up to date every time). */
export async function openPlanProjectInTela(projectId: string, store: PlanStore | null = planStoreForTela()): Promise<boolean> {
  if (!store) return false;
  const doc = await writeProjectDoc(store, projectId, { force: true });
  if (!doc) return false;
  window.dispatchEvent(new CustomEvent('plajah:openTela', { detail: { docId: doc.id } }));
  return true;
}

/**
 * Keep every live project's Tela document current while Plan is open. Debounced per project; a project whose
 * change came from Tela a moment ago is left alone until it settles. Returns a stop function.
 */
export function syncPlanToTela(store: PlanStore, opts: { delayMs?: number } = {}): () => void {
  if (store.uid === 'guest' || !signedInUid()) return () => {};
  const stamps = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  const run = async () => {
    timer = null;
    if (running) { schedule(); return; }
    running = true;
    try {
      const tasks = liveTasks(store.state);
      for (const p of liveProjects(store.state)) {
        if (p.archived) continue;
        const stamp = planProjectStamp(p, tasks);
        if (stamps.get(p.id) === stamp) continue;
        if (echoing(p.id)) { schedule(); continue; }
        try { await writeProjectDoc(store, p.id); stamps.set(p.id, stamp); } catch { /* storage hiccup: next change retries */ }
      }
    } finally { running = false; }
  };
  const schedule = () => { if (!timer) timer = setTimeout(() => void run(), opts.delayMs ?? 1500); };
  const unsub = store.subscribe(schedule);
  schedule();
  return () => { unsub(); if (timer) clearTimeout(timer); };
}

/** Bring a Plan-bound Tela doc up to date as it opens (called by hydrateTelaDomainDoc). */
export async function hydratePlanTelaDoc(doc: TelaDoc): Promise<TelaDoc> {
  const store = planStoreForTela();
  if (!store) return doc;
  const projectIds = new Set<string>();
  for (const d of Object.values(doc.devices)) if ('domainBinding' in d && isPlanBinding(d.domainBinding)) projectIds.add(d.domainBinding.recordId!);
  if (!projectIds.size) return doc;
  if (store !== activePlanStore()) await withTimeout(store.pull().catch(() => {}), 4000);
  let out = doc;
  for (const id of projectIds) {
    const project = store.state.projects[id];
    if (!project || project.deleted) continue;
    const next = buildPlanTelaDoc(project, liveTasks(store.state), store.uid, out, out.updatedAt);
    if (planContentDiffers(out, next, id)) out = { ...next, updatedAt: Math.max(doc.updatedAt, Date.now()) };
  }
  return out;
}

// ── Tela → Plan ──────────────────────────────────────────────────────────────────────────────────────

function context(device: TelaBaseDevice | TelaWriterDevice) {
  const b = device.domainBinding;
  if (!isPlanBinding(b)) return null;
  const store = planStoreForTela();
  const project = store?.state.projects[b.recordId!];
  if (!store || !project || project.deleted) return null;
  return { store, project };
}

/** One cell edited in a project's tasks Base. A row Plan doesn't know yet becomes a task. */
export function planTelaCellEdit(base: TelaBaseDevice, rowId: string, fieldId: string, value: string): void {
  const c = context(base); if (!c) return;
  const field = planFieldOf(base.fields.find(f => f.id === fieldId));
  if (!field) return;   // a field people added in Tela: theirs, kept in the doc only
  const task = c.store.state.tasks[rowId];
  markFromTela(c.project.id);
  if (!task || task.deleted) {
    const row = base.rows.find(r => r.id === rowId) ?? { id: rowId, values: {} };
    c.store.putTask(taskFromRow({ id: rowId, values: { ...row.values, [fieldId]: value } }, c.project, c.store.uid));
    return;
  }
  const patch = taskPatchFromCell(task, field, value);
  if (patch) c.store.updateTask(rowId, patch);
}

/** Rows added or removed in a project's tasks Base (also undo/redo of either). */
export function planTelaRowsChanged(before: TelaBaseDevice, after: TelaBaseDevice): void {
  const c = context(after); if (!c) return;
  const was = new Map(before.rows.map(r => [r.id, r]));
  const now = new Set(after.rows.map(r => r.id));
  markFromTela(c.project.id);
  for (const r of after.rows) {
    const t = c.store.state.tasks[r.id];
    if (!was.has(r.id) && (!t || t.deleted)) c.store.putTask(taskFromRow(r, c.project, c.store.uid));
    else if (was.has(r.id) && t && !t.deleted) syncRowCells(c.store, t.id, was.get(r.id)!, r, after);
  }
  for (const r of before.rows) if (!now.has(r.id) && c.store.state.tasks[r.id] && !c.store.state.tasks[r.id].deleted) c.store.deleteTask(r.id);
}
function syncRowCells(store: PlanStore, taskId: string, a: TelaRow, b: TelaRow, base: TelaBaseDevice) {
  for (const f of base.fields) {
    const pf = planFieldOf(f); if (!pf) continue;
    if ((a.values[f.id] ?? '') === (b.values[f.id] ?? '')) continue;
    const t = store.state.tasks[taskId]; if (!t) return;
    const patch = taskPatchFromCell(t, pf, b.values[f.id] ?? '');
    if (patch) store.updateTask(taskId, patch);
  }
}

/** The project's brief was edited in Tela. */
let briefTimer: ReturnType<typeof setTimeout> | null = null;
export function planTelaBriefEdit(writer: TelaWriterDevice, blocks: TelaBlock[]): void {
  const c = context(writer); if (!c) return;
  markFromTela(c.project.id);
  if (briefTimer) clearTimeout(briefTimer);
  const { store, project } = c;
  briefTimer = setTimeout(() => { briefTimer = null; store.updateProject(project.id, { brief: briefFromBlocks(blocks) }); }, 500);
}

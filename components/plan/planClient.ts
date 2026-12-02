// Plajah Plan — the app's signed-in client for tools outside Plan (Tela, Chat, meetings…).
import { auth } from '../../services/firebase';
import { createPlanApi, type PlanApi } from '../../services/plan/store';
import { addToPlan, reportWorkStage, type AddToPlanInput } from '../../services/plan/addToPlan';
import type { PlanSignal } from '../../services/plan/signals';
import type { PlanTask } from '../../services/plan/model';

let api: PlanApi | null = null;
export function planApi(): PlanApi | null {
  const u = auth.currentUser;
  if (!u || u.isAnonymous) return null;
  api = api ?? createPlanApi({ getToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null) });
  return api;
}

/** Add a task to the signed-in person's plan. Signed out → a device-only plan (Plan says so). */
export async function addTaskToPlan(input: AddToPlanInput): Promise<PlanTask> {
  const u = auth.currentUser;
  const uid = u && !u.isAnonymous ? u.uid : 'guest';
  return addToPlan(uid, planApi(), input);
}

/** Report where a piece of work is (see services/plan/signals.ts). */
export function reportStage(sig: PlanSignal): Promise<void> { return reportWorkStage(planApi(), sig); }

/** Open Plan (App.tsx listens). */
export function openPlan(): void { window.dispatchEvent(new CustomEvent('plajah:openPlan')); }

/** For WorkStatusStrip: the signed-in client, or null when signed out (the strip then hides). */
export function workStatusApi() {
  const a = planApi();
  if (!a?.work) return null;
  return { work: a.work, report: reportStage, add: addTaskToPlan };
}

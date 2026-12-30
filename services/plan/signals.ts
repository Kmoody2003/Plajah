// Plajah Plan — work signals. Any Plajah tool reports where a piece of work is ("Tela doc sent to the
// printer", "Reello video live", "Drive send delivered"), and every Plan task linked to that work moves
// along by itself. A task whose `doneWhen` stage is reached finishes with the proof attached.
//
//   import { emitPlanSignal } from '../services/plan/signals';
//   emitPlanSignal({ sourceKind: 'tela', sourceId: docId, stage: 'sent_to_printer', label: 'Sent to Copy Corner' });
//
// Phase 1: in-app bus (window event) that the open Plan store applies. Phase 3 adds the server side, so
// signals from partner APIs (print shops, email replies) reach tasks while Plan is closed.

import type { PlanState, PlanTask } from './model';

export interface PlanSignal {
  sourceKind: string;      // 'tela' | 'reello' | 'drive' | 'stage' | 'print-partner' | …
  sourceId: string;        // id of the doc / video / send in that tool
  stage: string;           // machine stage, e.g. 'drafting' | 'in_review' | 'approved' | 'sent_to_printer' | 'printed' | 'delivered'
  label: string;           // what people read: "Sent to Copy Corner (email)"
  at?: number;
  proofUrl?: string;       // link to the proof: the print order, the live video, the signed doc
}

/** Ordered stages for work that has a known pipeline. Used to show progress and to never move backward. */
export const PIPELINES: Record<string, string[]> = {
  print: ['drafting', 'in_review', 'approved', 'sent_to_printer', 'printing', 'printed', 'delivered'],
  publish: ['drafting', 'in_review', 'scheduled', 'live'],
  sign: ['drafting', 'sent', 'viewed', 'signed'],
  send: ['uploading', 'sent', 'delivered', 'opened'],
  issue: ['stories_set', 'laid_out', 'signed_off', 'issue_out'],
};
export const STAGE_LABEL: Record<string, string> = {
  drafting: 'Drafting', in_review: 'In review', approved: 'Approved', sent_to_printer: 'Sent to printer', printing: 'Printing',
  printed: 'Printed', delivered: 'Delivered', scheduled: 'Scheduled', live: 'Live', sent: 'Sent', viewed: 'Viewed', signed: 'Signed',
  uploading: 'Uploading', opened: 'Opened', stories_set: 'Stories set', laid_out: 'Laid out', signed_off: 'Signed off', issue_out: 'Published',
};

function stageRank(stage: string): number {
  for (const p of Object.values(PIPELINES)) { const i = p.indexOf(stage); if (i >= 0) return i; }
  return -1;
}
function pipelineOf(stage: string): string[] | null {
  for (const p of Object.values(PIPELINES)) if (p.includes(stage)) return p;
  return null;
}

/** Tasks linked to the signal's source. */
export const linkedTasks = (s: PlanState, sig: Pick<PlanSignal, 'sourceKind' | 'sourceId'>): PlanTask[] =>
  Object.values(s.tasks).filter(t => !t.deleted && t.source?.kind === sig.sourceKind && t.source?.id === sig.sourceId);

/**
 * The task updates a signal causes (pure). A stage earlier in the same pipeline than the one already
 * recorded is ignored, so a late "approved" can't undo "printed". Returns the changed tasks only.
 */
export function applySignal(s: PlanState, sig: PlanSignal, now = Date.now()): { changed: PlanTask[]; finished: PlanTask[] } {
  const changed: PlanTask[] = [], finished: PlanTask[] = [];
  for (const t of linkedTasks(s, sig)) {
    const cur = t.progress?.stage;
    if (cur && pipelineOf(cur) === pipelineOf(sig.stage) && stageRank(sig.stage) < stageRank(cur)) continue;
    const next: PlanTask = { ...t, progress: { stage: sig.stage, label: sig.label, at: sig.at ?? now, ...(sig.proofUrl ? { proofUrl: sig.proofUrl } : {}) }, updatedAt: now };
    const reached = t.doneWhen && (sig.stage === t.doneWhen || (pipelineOf(t.doneWhen) === pipelineOf(sig.stage) && stageRank(sig.stage) >= stageRank(t.doneWhen)));
    if (reached && t.status !== 'done') { next.status = 'done'; next.doneAt = now; finished.push(next); }
    changed.push(next);
  }
  return { changed, finished };
}

export const PLAN_SIGNAL_EVENT = 'plajah:plan-signal';
/** Report progress from anywhere in the app. Safe to call when Plan isn't open (it is a no-op then). */
export function emitPlanSignal(sig: PlanSignal): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<PlanSignal>(PLAN_SIGNAL_EVENT, { detail: { ...sig, at: sig.at ?? Date.now() } }));
}

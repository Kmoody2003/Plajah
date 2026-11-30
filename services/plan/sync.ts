// Plajah Plan — server side of sync (pure logic + injected storage, so it is testable without Firestore).
// Docs live in server-only collections planTasks/{id} and planProjects/{id} (no client rules: Firestore
// denies client access to unmatched paths). routes/plan.ts wires this to Express.

import { sanitizeProject, sanitizeTask, type PlanOp, type PlanProject, type PlanTask } from './model';

export interface PlanStorage {
  get(path: string): Promise<Record<string, any> | null>;
  set(path: string, data: Record<string, unknown>): Promise<boolean>;
  listByOwner(collection: 'planTasks' | 'planProjects', uid: string): Promise<Record<string, any>[]>;
}

export const MAX_OPS_PER_SYNC = 200;

export interface SyncResult { applied: number; skipped: { id: string; reason: 'not_yours' | 'older' | 'invalid' | 'write_failed' }[] }

/** Apply a batch of client changes. Last writer wins per document; you can only write your own docs. */
export async function applyPlanOps(uid: string, rawOps: unknown, store: PlanStorage, now = Date.now()): Promise<SyncResult> {
  const ops = Array.isArray(rawOps) ? rawOps.slice(0, MAX_OPS_PER_SYNC) : [];
  const out: SyncResult = { applied: 0, skipped: [] };
  for (const op of ops as PlanOp[]) {
    const kind = op?.kind;
    const doc = kind === 'task' ? sanitizeTask(op.doc, uid, now) : kind === 'project' ? sanitizeProject(op.doc, uid, now) : null;
    if (!doc) { out.skipped.push({ id: String((op as any)?.doc?.id ?? ''), reason: 'invalid' }); continue; }
    const path = `${kind === 'task' ? 'planTasks' : 'planProjects'}/${doc.id}`;
    const cur = await store.get(path);
    if (cur && cur.ownerUid !== uid) { out.skipped.push({ id: doc.id, reason: 'not_yours' }); continue; }
    if (cur && Number(cur.updatedAt) > doc.updatedAt) { out.skipped.push({ id: doc.id, reason: 'older' }); continue; }
    if (await store.set(path, doc as unknown as Record<string, unknown>)) out.applied++;
    else out.skipped.push({ id: doc.id, reason: 'write_failed' });
  }
  return out;
}

/** Everything the person owns, cleaned. Tombstones are included so other devices learn about deletes. */
export async function loadPlanState(uid: string, store: PlanStorage): Promise<{ tasks: PlanTask[]; projects: PlanProject[] }> {
  const [t, p] = await Promise.all([store.listByOwner('planTasks', uid), store.listByOwner('planProjects', uid)]);
  return {
    tasks: t.map(d => sanitizeTask(d, uid)).filter((x): x is PlanTask => !!x),
    projects: p.map(d => sanitizeProject(d, uid)).filter((x): x is PlanProject => !!x),
  };
}

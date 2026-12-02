// Plajah Plan — server side of sync (pure logic + injected storage/org lookups, so it is testable).
// Docs live in server-only collections planTasks/{id}, planProjects/{id}, planComments/{id} (no client
// rules: Firestore denies client access to unmatched paths). routes/plan.ts wires this to Express.
//
// Who can do what (phase 2):
//   • Space users (services/plan/spaces.ts) read and write everything in that Space.
//   • People a project is shared with: viewers read it and its tasks; editors also edit them
//     (but can't move them to another Space or change who it is shared with).
//   • People assigned to a task (people[].uid) see it on their Today and may change its progress:
//     status, done, checklist, and add comments / cheers. Nothing else.
//   • Last writer wins per document (updatedAt). cheerUids and commentCount are server-owned.

import {
  sanitizeProject, sanitizeTask, newPlanId,
  type PlanComment, type PlanOp, type PlanProject, type PlanTask,
} from './model';
import { canUseSpace, parseSpace, personalSpaceId, spacesInOrg, type PlanSpace } from './spaces';
import { newlyAssigned } from './digest';
import { applySignal as applySignalToState, type PlanSignal } from './signals';

const applySignalToTasks = (tasks: PlanTask[], sig: PlanSignal, now: number) =>
  applySignalToState({ tasks: Object.fromEntries(tasks.map(t => [t.id, t])), projects: {} }, sig, now);

type Row = Record<string, any>;

export interface PlanStorage {
  get(path: string): Promise<Row | null>;
  set(path: string, data: Record<string, unknown>): Promise<boolean>;
  remove(path: string): Promise<boolean>;
  query(collection: 'planTasks' | 'planProjects' | 'planComments' | 'planPrefs' | 'planWork', field: string, value: string, op?: 'EQUAL' | 'ARRAY_CONTAINS'): Promise<Row[]>;
}
export interface PlanOrgLookup {
  org(orgId: string): Promise<Row | null>;
  membership(orgId: string, uid: string): Promise<Row | null>;
  /** Org ids the person holds an active membership in. */
  orgsOf(uid: string): Promise<string[]>;
}

export const MAX_OPS_PER_SYNC = 200;
export interface SyncResult {
  applied: number;
  skipped: { id: string; reason: 'not_yours' | 'older' | 'invalid' | 'write_failed' }[];
  /** People this batch put on a task (for assignment alerts). */
  assigned: { toUid: string; taskId: string; title: string }[];
}

/** Per-request access answers, cached. */
export class PlanAccess {
  private orgCache = new Map<string, Promise<{ org: Row | null; mem: Row | null }>>();
  private projCache = new Map<string, Promise<Row | null>>();
  constructor(readonly uid: string, private store: PlanStorage, private orgs: PlanOrgLookup) {}

  private orgCtx(orgId: string) {
    let p = this.orgCache.get(orgId);
    if (!p) { p = Promise.all([this.orgs.org(orgId), this.orgs.membership(orgId, this.uid)]).then(([org, mem]) => ({ org, mem })); this.orgCache.set(orgId, p); }
    return p;
  }
  async canUseSpace(spaceId: string): Promise<boolean> {
    const s = parseSpace(spaceId);
    if (!s) return false;
    if (s.kind === 'personal') return s.uid === this.uid;
    const { org, mem } = await this.orgCtx(s.orgId);
    return canUseSpace(this.uid, s, org, mem);
  }
  project(id: string | null | undefined): Promise<Row | null> {
    if (!id) return Promise.resolve(null);
    let p = this.projCache.get(id);
    if (!p) { p = this.store.get(`planProjects/${id}`); this.projCache.set(id, p); }
    return p;
  }
  private async shareRole(projectId: string | null | undefined, spaceId: string): Promise<'viewer' | 'editor' | null> {
    const p = await this.project(projectId);
    if (!p || p.deleted || p.spaceId !== spaceId) return null;
    const m = (p.members || []).find((x: Row) => x?.uid === this.uid);
    return m ? (m.role === 'editor' ? 'editor' : 'viewer') : null;
  }
  async canReadProject(p: Row): Promise<boolean> {
    return (await this.canUseSpace(p.spaceId)) || (p.memberUids || []).includes(this.uid);
  }
  async canReadTask(t: Row): Promise<boolean> {
    if (await this.canUseSpace(t.spaceId)) return true;
    if ((t.assigneeUids || []).includes(this.uid)) return true;
    return !!(await this.shareRole(t.projectId, t.spaceId));
  }
  /** Full edit: Space users, or editors of the (same-Space) project the task is in. */
  async canEditTask(t: Row): Promise<boolean> {
    return (await this.canUseSpace(t.spaceId)) || (await this.shareRole(t.projectId, t.spaceId)) === 'editor';
  }
  async spaces(): Promise<PlanSpace[]> {
    const out: PlanSpace[] = [{ id: personalSpaceId(this.uid), kind: 'personal', name: 'My plan' }];
    const ids = await this.orgs.orgsOf(this.uid).catch(() => [] as string[]);
    for (const orgId of [...new Set(ids)].slice(0, 30)) {
      const { org, mem } = await this.orgCtx(orgId);
      if (org) out.push(...spacesInOrg(this.uid, orgId, org, mem));
    }
    return out;
  }
}

const PROGRESS_FIELDS = ['status', 'doneAt', 'checklist', 'progress'] as const;
const PROJECT_EDITOR_FIELDS = ['name', 'color', 'dueDate', 'archived', 'order'] as const;

/** Apply a batch of client changes. */
export async function applyPlanOps(uid: string, rawOps: unknown, store: PlanStorage, orgs: PlanOrgLookup, now = Date.now()): Promise<SyncResult> {
  const ops = Array.isArray(rawOps) ? rawOps.slice(0, MAX_OPS_PER_SYNC) : [];
  const out: SyncResult = { applied: 0, skipped: [], assigned: [] };
  const acc = new PlanAccess(uid, store, orgs);
  const write = async (path: string, doc: Row, id: string) => {
    if (await store.set(path, doc)) out.applied++; else out.skipped.push({ id, reason: 'write_failed' });
  };

  for (const op of ops as PlanOp[]) {
    const kind = op?.kind;
    const id = String((op as any)?.doc?.id ?? '');
    if (kind !== 'task' && kind !== 'project') { out.skipped.push({ id, reason: 'invalid' }); continue; }
    const path = `${kind === 'task' ? 'planTasks' : 'planProjects'}/${id}`;
    const cur = /^[A-Za-z0-9_-]{8,40}$/.test(id) ? await store.get(path) : null;
    const doc = kind === 'task' ? sanitizeTask(op.doc, cur?.ownerUid ?? uid, now) : sanitizeProject(op.doc, cur?.ownerUid ?? uid, now);
    if (!doc) { out.skipped.push({ id, reason: 'invalid' }); continue; }
    if (cur && Number(cur.updatedAt) > doc.updatedAt) { out.skipped.push({ id, reason: 'older' }); continue; }

    if (kind === 'task') {
      const t = doc as PlanTask;
      const keep = { cheerUids: cur?.cheerUids ?? [], commentCount: cur?.commentCount ?? 0 };
      const before = out.applied;
      if (!cur) {
        if (await acc.canEditTask(t)) await write(path, { ...t, cheerUids: [], commentCount: 0 }, id);
        else out.skipped.push({ id, reason: 'not_yours' });
      } else if ((await acc.canEditTask(cur)) && (await acc.canEditTask(t)) && (cur.spaceId === t.spaceId || (await acc.canUseSpace(cur.spaceId)))) {
        // moving a task to another Space takes access to the Space it is leaving
        await write(path, { ...t, ...keep }, id);
      } else if ((cur.assigneeUids || []).includes(uid)) {
        const merged: Row = { ...cur, updatedAt: t.updatedAt };
        for (const f of PROGRESS_FIELDS) merged[f] = (t as any)[f];
        await write(path, merged, id);
      } else out.skipped.push({ id, reason: 'not_yours' });
      if (out.applied > before && (!cur || (await acc.canEditTask(cur)))) {
        for (const toUid of newlyAssigned(cur as any, t, uid)) out.assigned.push({ toUid, taskId: t.id, title: t.title });
      }
    } else {
      const p = doc as PlanProject;
      if (!cur) {
        if (await acc.canUseSpace(p.spaceId)) await write(path, p as unknown as Row, id);
        else out.skipped.push({ id, reason: 'not_yours' });
      } else if ((await acc.canUseSpace(cur.spaceId)) && (await acc.canUseSpace(p.spaceId))) {
        await write(path, p as unknown as Row, id);
      } else if ((cur.members || []).some((m: Row) => m?.uid === uid && m.role === 'editor')) {
        const merged: Row = { ...cur, updatedAt: p.updatedAt };
        for (const f of PROJECT_EDITOR_FIELDS) merged[f] = (p as any)[f];
        await write(path, merged, id);
      } else out.skipped.push({ id, reason: 'not_yours' });
    }
  }
  return out;
}

/** Everything the person can see: their Spaces, projects shared with them, and tasks assigned to them. */
export async function loadPlanState(uid: string, store: PlanStorage, orgs: PlanOrgLookup): Promise<{ tasks: PlanTask[]; projects: PlanProject[]; spaces: PlanSpace[] }> {
  const acc = new PlanAccess(uid, store, orgs);
  const spaces = await acc.spaces();
  const shared = spaces.filter(s => s.kind !== 'personal').map(s => s.id);

  const projRows = new Map<string, Row>();
  const add = (m: Map<string, Row>, rows: Row[]) => { for (const r of rows) if (r?.id) m.set(String(r.id), r); };
  add(projRows, await store.query('planProjects', 'ownerUid', uid));
  add(projRows, await store.query('planProjects', 'memberUids', uid, 'ARRAY_CONTAINS'));
  for (const sid of shared) add(projRows, await store.query('planProjects', 'spaceId', sid));

  const projects: PlanProject[] = [];
  for (const r of projRows.values()) {
    if (!(await acc.canReadProject(r))) continue;
    const p = sanitizeProject(r, r.ownerUid ?? uid);
    if (p) projects.push(p);
  }

  const taskRows = new Map<string, Row>();
  add(taskRows, await store.query('planTasks', 'ownerUid', uid));
  add(taskRows, await store.query('planTasks', 'assigneeUids', uid, 'ARRAY_CONTAINS'));
  for (const sid of shared) add(taskRows, await store.query('planTasks', 'spaceId', sid));
  for (const p of projects) if (!shared.includes(p.spaceId) && p.ownerUid !== uid) add(taskRows, await store.query('planTasks', 'projectId', p.id));

  const tasks: PlanTask[] = [];
  for (const r of taskRows.values()) {
    if (!(await acc.canReadTask(r))) continue;
    const t = sanitizeTask(r, r.ownerUid ?? uid);
    if (t) tasks.push({ ...t, cheerUids: r.cheerUids ?? [], commentCount: Number(r.commentCount) || 0 });
  }
  return { tasks, projects, spaces };
}

// ── comments + cheers (online actions, not part of the offline queue) ─────────────────────────────────

export class PlanForbidden extends Error { constructor(msg = 'You can’t see that task.') { super(msg); } }

async function readableTask(uid: string, taskId: string, store: PlanStorage, orgs: PlanOrgLookup): Promise<{ task: Row; acc: PlanAccess }> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(taskId)) throw new PlanForbidden();
  const task = await store.get(`planTasks/${taskId}`);
  const acc = new PlanAccess(uid, store, orgs);
  if (!task || task.deleted || !(await acc.canReadTask(task))) throw new PlanForbidden();
  return { task, acc };
}

export async function listComments(uid: string, taskId: string, store: PlanStorage, orgs: PlanOrgLookup): Promise<PlanComment[]> {
  await readableTask(uid, taskId, store, orgs);
  const rows = await store.query('planComments', 'taskId', taskId);
  return rows.filter(r => !r.deleted).map(r => ({
    id: String(r.id), taskId, spaceId: String(r.spaceId), authorUid: String(r.authorUid), authorName: String(r.authorName || 'Someone'),
    ...(r.authorPhoto ? { authorPhoto: String(r.authorPhoto) } : {}), text: String(r.text || ''), createdAt: Number(r.createdAt) || 0,
  })).sort((a, b) => a.createdAt - b.createdAt);
}

export async function addComment(
  uid: string, author: { name: string; photo?: string | null }, taskId: string, text: unknown, store: PlanStorage, orgs: PlanOrgLookup, now = Date.now(),
): Promise<PlanComment> {
  const body = typeof text === 'string' ? text.trim().slice(0, 4000) : '';
  if (!body) throw new PlanForbidden('Write something first.');
  const { task } = await readableTask(uid, taskId, store, orgs);
  const c: PlanComment = {
    id: newPlanId('m'), taskId, spaceId: String(task.spaceId), authorUid: uid, authorName: author.name.slice(0, 80) || 'Someone',
    ...(author.photo && /^https:\/\//.test(author.photo) ? { authorPhoto: author.photo.slice(0, 600) } : {}), text: body, createdAt: now,
  };
  await store.set(`planComments/${c.id}`, c as unknown as Row);
  await store.set(`planTasks/${taskId}`, { ...task, commentCount: (Number(task.commentCount) || 0) + 1, updatedAt: Math.max(now, Number(task.updatedAt) + 1) });
  return c;
}

export async function deleteComment(uid: string, commentId: string, store: PlanStorage, orgs: PlanOrgLookup, now = Date.now()): Promise<void> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(commentId)) throw new PlanForbidden('That comment is gone.');
  const c = await store.get(`planComments/${commentId}`);
  if (!c) throw new PlanForbidden('That comment is gone.');
  const { task, acc } = await readableTask(uid, String(c.taskId), store, orgs);
  if (c.authorUid !== uid && !(await acc.canUseSpace(task.spaceId))) throw new PlanForbidden('Only the author can delete this comment.');
  await store.remove(`planComments/${commentId}`);
  await store.set(`planTasks/${task.id}`, { ...task, commentCount: Math.max(0, (Number(task.commentCount) || 0) - 1), updatedAt: Math.max(now, Number(task.updatedAt) + 1) });
}

/** Cheer (or un-cheer) a task. Returns the new cheer list. */
export async function toggleCheer(uid: string, taskId: string, store: PlanStorage, orgs: PlanOrgLookup, now = Date.now()): Promise<string[]> {
  const { task } = await readableTask(uid, taskId, store, orgs);
  const cur: string[] = Array.isArray(task.cheerUids) ? task.cheerUids : [];
  const next = cur.includes(uid) ? cur.filter(x => x !== uid) : [...cur, uid].slice(-200);
  await store.set(`planTasks/${taskId}`, { ...task, cheerUids: next, updatedAt: Math.max(now, Number(task.updatedAt) + 1) });
  return next;
}

// ── work signals from the server side (Tela print, email-to-printer replies, print partners…) ─────────

/**
 * Move every task linked to a piece of work along to its new stage (services/plan/signals.ts).
 * `uid` is the person whose action produced the signal; they must be able to see a task to move it.
 * `uid = null` is a trusted partner webhook (already authenticated by its secret).
 */
export async function applyWorkSignal(uid: string | null, rawSig: unknown, store: PlanStorage, orgs: PlanOrgLookup, now = Date.now()): Promise<{ moved: number; finished: string[] }> {
  const sig = cleanSignal(rawSig);
  if (!sig) throw new PlanForbidden('That update isn’t valid.');
  const rows = await store.query('planTasks', 'sourceKey', `${sig.sourceKind}:${sig.sourceId}`);
  const acc = uid ? new PlanAccess(uid, store, orgs) : null;
  const readable: PlanTask[] = [];
  for (const r of rows) {
    if (r.deleted) continue;
    if (acc && !(await acc.canReadTask(r))) continue;
    const t = sanitizeTask(r, r.ownerUid);
    if (t) readable.push({ ...t, cheerUids: r.cheerUids ?? [], commentCount: Number(r.commentCount) || 0 });
  }
  const { changed, finished } = applySignalToTasks(readable, sig, now);
  for (const t of changed) await store.set(`planTasks/${t.id}`, t as unknown as Row);
  // the work's own stage, so the tool can show "where it's at" even with no tasks linked
  await store.set(workPath(sig.sourceKind, sig.sourceId), {
    sourceKind: sig.sourceKind, sourceId: sig.sourceId, stage: sig.stage, label: sig.label, at: now,
    by: uid ?? 'partner', ...(sig.proofUrl ? { proofUrl: sig.proofUrl } : {}),
  });
  return { moved: changed.length, finished: finished.map(t => t.id) };
}

const workPath = (kind: string, id: string) => `planWork/${kind}:${id.replace(/[^A-Za-z0-9_.-]/g, '_')}`;

export interface WorkStatus { stage: string | null; label: string | null; at: number | null; proofUrl?: string; tasks: PlanTask[] }

/** Where a piece of work is, plus the linked tasks this person can see. */
export async function getWorkStatus(uid: string, kind: string, id: string, store: PlanStorage, orgs: PlanOrgLookup): Promise<WorkStatus> {
  if (!/^[a-z0-9-]{2,40}$/.test(kind) || !id || id.length > 200) throw new PlanForbidden('Unknown work.');
  const [w, rows] = await Promise.all([store.get(workPath(kind, id)), store.query('planTasks', 'sourceKey', `${kind}:${id}`)]);
  const acc = new PlanAccess(uid, store, orgs);
  const tasks: PlanTask[] = [];
  for (const r of rows) {
    if (r.deleted || !(await acc.canReadTask(r))) continue;
    const t = sanitizeTask(r, r.ownerUid);
    if (t) tasks.push(t);
  }
  return { stage: w?.stage ?? null, label: w?.label ?? null, at: w?.at ?? null, ...(w?.proofUrl ? { proofUrl: w.proofUrl } : {}), tasks };
}

function cleanSignal(raw: any): PlanSignal | null {
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const sig: PlanSignal = {
    sourceKind: s(raw?.sourceKind, 40), sourceId: s(raw?.sourceId, 200), stage: s(raw?.stage, 40), label: s(raw?.label, 160),
    ...(typeof raw?.proofUrl === 'string' && /^(https:\/\/|\/)/.test(raw.proofUrl) ? { proofUrl: s(raw.proofUrl, 600) } : {}),
  };
  if (!/^[a-z0-9-]{2,40}$/.test(sig.sourceKind) || !sig.sourceId || !/^[a-z_]{2,40}$/.test(sig.stage)) return null;
  if (!sig.label) sig.label = sig.stage.replace(/_/g, ' ');
  return sig;
}

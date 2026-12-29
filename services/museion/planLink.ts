// A research project's tasks are Plan tasks. There is one copy: ticking a task here, in Plan, on someone's Today list or in the
// project's Tutto document is the same change. Plan's own rules decide who may do what (services/plan/sync.ts). Server only.
import { applyPlanOps, type PlanOrgLookup, type PlanStorage, type SyncResult } from '../plan/sync';
import { blankProject, blankTask, type PlanMember, type PlanOp, type PlanProject, type PlanTask } from '../plan/model';
import type { Project, Task } from './project';

export interface PlanKit { store: PlanStorage; orgs: PlanOrgLookup; tell?: (assigned: SyncResult['assigned'], by: string) => Promise<unknown> }
export const planIdOf = (projectId: string) => `mu_${projectId}`;
const homeOf = (uid: string) => `u_${uid}`;
const later = (t: number, prev?: number) => Math.max(t, (prev ?? 0) + 1); // Plan keeps the newest change, so ours must be newer

export function planLink(kit: PlanKit) {
  const rows = async (id: string) => (await kit.store.query('planTasks', 'projectId', planIdOf(id))).filter(t => !t.deleted) as PlanTask[];
  const send = async (uid: string, ops: PlanOp[], t: number) => {
    const r = await applyPlanOps(uid, ops, kit.store, kit.orgs, t);
    if (r.skipped.length) throw new Error(`plan: ${r.skipped[0].reason}`);
    return r;
  };
  /** Makes the Plan project, or brings its people in line with the team. */
  const ensure = async (p: Project, t: number): Promise<PlanProject> => {
    const path = `planProjects/${planIdOf(p.id)}`, cur = await kit.store.get(path) as PlanProject | null;
    const lead = p.members.find(m => m.role === 'LEAD')!, owner = cur && p.members.some(m => m.uid === cur.ownerUid && m.role !== 'OBSERVER') ? cur.ownerUid : lead.uid;
    const members: PlanMember[] = p.members.filter(m => m.uid !== owner).map(m => ({ uid: m.uid, name: m.name.slice(0, 80), role: m.role === 'OBSERVER' ? 'viewer' : 'editor' }));
    const key = (l: PlanMember[]) => l.map(m => `${m.uid}:${m.role}`).sort().join();
    if (cur && !cur.deleted && cur.ownerUid === owner && key(cur.members) === key(members)) return cur;
    if (cur) { // people who left stop seeing tasks that were theirs; if the owner left, the plan moves to a lead
      const gone = new Set([cur.ownerUid, ...(cur.memberUids ?? [])].filter(u => !p.members.some(m => m.uid === u))), moved = cur.ownerUid !== owner;
      if (gone.size || moved) for (const k of await rows(p.id)) {
        if (!moved && !k.assigneeUids.some(u => gone.has(u))) continue;
        const people = k.people.map(({ uid: u, ...x }) => (u && !gone.has(u) ? { ...x, uid: u } : x)); // the name stays, so the team knows what needs a new owner
        if (!await kit.store.set(`planTasks/${k.id}`, { ...k, ownerUid: moved ? owner : k.ownerUid, spaceId: homeOf(owner), people, assigneeUids: k.assigneeUids.filter(u => !gone.has(u)), updatedAt: later(t, k.updatedAt) })) throw new Error('plan: write_failed');
      }
      if (moved) await kit.store.set(path, { ...cur, ownerUid: owner, spaceId: homeOf(owner) });
    }
    const next: PlanProject = {
      ...(cur ?? blankProject(owner, { id: planIdOf(p.id), name: p.title.slice(0, 120), color: 'cyan', source: { kind: 'museion', id: p.id, label: 'Museion project' } }, t)),
      ownerUid: owner, spaceId: homeOf(owner), members, memberUids: members.map(m => m.uid), updatedAt: later(t, cur?.updatedAt),
    };
    delete next.deleted;
    await send(owner, [{ kind: 'project', doc: next }], t);
    return next;
  };
  return {
    ensure,
    async tasks(id: string): Promise<Task[]> {
      return (await rows(id)).sort((a, b) => a.order - b.order).map(t => ({ id: t.id, text: t.title, done: t.status === 'done', status: t.status, at: t.createdAt, ...(t.people.length ? { who: t.people.map(x => x.name).join(', ') } : {}), ...(t.dueDate ? { due: t.dueDate } : {}) }));
    },
    async add(p: Project, me: { uid: string; name: string }, b: { text: string; who?: string; due?: string }, t: number) {
      const plan = await ensure(p, t), who = b.who ? p.members.find(m => m.name === b.who) : undefined;
      const task = blankTask(plan.ownerUid, { projectId: plan.id, spaceId: plan.spaceId, title: b.text, dueDate: b.due ?? null, people: b.who ? [{ name: b.who, ...(who ? { uid: who.uid } : {}) }] : [], order: t }, t);
      const r = await send(me.uid, [{ kind: 'task', doc: task }], t);
      if (r.assigned.length) void kit.tell?.(r.assigned, me.name).catch(() => {});
    },
    /** False when the task is gone, or belongs to another plan. */
    async set(p: Project, uid: string, id: string, change: { done?: boolean; remove?: boolean }, t: number): Promise<boolean> {
      const cur = (await rows(p.id)).find(x => x.id === id);
      if (!cur) return false;
      await ensure(p, t);
      await send(uid, [{ kind: 'task', doc: { ...cur, ...(change.remove ? { deleted: true } : { status: change.done ? 'done' : 'next', doneAt: change.done ? t : null }), updatedAt: later(t, cur.updatedAt) } }], t);
      return true;
    },
  };
}

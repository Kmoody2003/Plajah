/**
 * Event Workspace persistence (Firestore, client SDK; rules in firestore.rules → eventWorkspaces).
 *
 *   eventWorkspaces/{id}            { ownerUid, memberUids[], editorUids[], title, startsAt, updatedAt, revision, json }
 *   eventWorkspaces/{id}/plans/{p}  { planJson, fingerprint, revision, updatedAt, updatedBy, name }
 *
 * The workspace body travels as one JSON string (like Tela Sign envelopes) so nested arrays don't fight Firestore's
 * types; the indexed fields beside it (members, title, date) drive queries and rules. Every write is a transaction
 * that bumps `revision` and refuses to overwrite a newer one — two planners editing at once get a "reload" instead of
 * silently losing each other's changes. Floor plans live beside the workspace, so they're on every device.
 */
import { collection, doc, getDoc, getDocs, onSnapshot, orderBy, query, runTransaction, where, limit } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { normalizePlan, planFingerprintOf } from '../floorPlan/integrity';
import type { FloorPlan } from '../floorPlan/model';
import type { EventWorkspace, WorkspaceRole } from './model';
import { newWorkspace } from './model';

export class StaleWriteError extends Error { constructor() { super('Someone else saved this event a moment ago. Reload to see their changes, then try again.'); } }

const col = () => collection(db, 'eventWorkspaces');
const me = () => { const u = auth.currentUser; if (!u || u.isAnonymous) throw new Error('Sign in to plan events.'); return u; };
const editorsOf = (ws: EventWorkspace) => Object.entries(ws.roles).filter(([, r]) => r === 'OWNER' || r === 'PLANNER').map(([uid]) => uid);

function fromDoc(id: string, d: any): EventWorkspace & { revision: number } {
  const body = JSON.parse(d.json || '{}');
  return { ...body, id, ownerUid: d.ownerUid, memberUids: d.memberUids || [], revision: d.revision || 0 };
}

function toDoc(ws: EventWorkspace, revision: number) {
  const { id: _id, ...body } = ws;
  return {
    ownerUid: ws.ownerUid, memberUids: ws.memberUids.slice(0, 50), editorUids: editorsOf(ws).slice(0, 50),
    title: ws.title.slice(0, 200), startsAt: ws.startsAt || 0, status: ws.status, updatedAt: Date.now(), revision,
    json: JSON.stringify({ ...body, updatedAt: Date.now() }),
  };
}

export async function createWorkspace(init: Parameters<typeof newWorkspace>[1]): Promise<EventWorkspace> {
  const u = me();
  const ws = newWorkspace(u.uid, init);
  const ref = doc(col());
  await runTransaction(db, async tx => { tx.set(ref, toDoc({ ...ws, id: ref.id }, 1)); });
  return { ...ws, id: ref.id };
}

export async function listMyWorkspaces(): Promise<(EventWorkspace & { revision: number })[]> {
  const u = me();
  const snap = await getDocs(query(col(), where('memberUids', 'array-contains', u.uid), orderBy('startsAt', 'desc'), limit(100)));
  return snap.docs.map(d => fromDoc(d.id, d.data()));
}

export function watchWorkspace(id: string, cb: (ws: (EventWorkspace & { revision: number }) | null) => void, onError?: (e: Error) => void) {
  return onSnapshot(doc(db, 'eventWorkspaces', id), s => cb(s.exists() ? fromDoc(s.id, s.data()) : null), e => onError?.(e));
}

/** Save with optimistic concurrency: `baseRevision` is the revision the edit was made on. */
export async function saveWorkspace(ws: EventWorkspace, baseRevision: number): Promise<number> {
  me();
  const ref = doc(db, 'eventWorkspaces', ws.id);
  return runTransaction(db, async tx => {
    const cur = await tx.get(ref);
    const rev = cur.exists() ? (cur.data().revision || 0) : 0;
    if (rev !== baseRevision) throw new StaleWriteError();
    tx.set(ref, toDoc(ws, rev + 1));
    return rev + 1;
  });
}

/** Add a team member by uid with a role (owner / planners only — rules enforce it). */
export function withMember(ws: EventWorkspace, uid: string, role: WorkspaceRole): EventWorkspace {
  if (role === 'OWNER') throw new Error('There is one owner.');
  return { ...ws, memberUids: [...new Set([...ws.memberUids, uid])], roles: { ...ws.roles, [uid]: role } };
}
export function withoutMember(ws: EventWorkspace, uid: string): EventWorkspace {
  if (uid === ws.ownerUid) throw new Error('The owner cannot be removed.');
  const roles = { ...ws.roles }; delete roles[uid];
  return { ...ws, memberUids: ws.memberUids.filter(m => m !== uid), roles };
}

// ── Floor plans in the workspace ─────────────────────────────────────────────────────────────────────────────

const plansCol = (wsId: string) => collection(db, 'eventWorkspaces', wsId, 'plans');

export async function loadWorkspacePlans(wsId: string): Promise<{ plan: FloorPlan; revision: number }[]> {
  const snap = await getDocs(plansCol(wsId));
  return snap.docs.map(d => ({ plan: normalizePlan(JSON.parse(d.data().planJson)).plan, revision: d.data().revision || 0 }));
}

export async function loadWorkspacePlan(wsId: string, planId: string): Promise<{ plan: FloorPlan; revision: number } | null> {
  const s = await getDoc(doc(db, 'eventWorkspaces', wsId, 'plans', planId));
  return s.exists() ? { plan: normalizePlan(JSON.parse(s.data().planJson)).plan, revision: s.data().revision || 0 } : null;
}

/** Save a floor plan into the workspace (revision-guarded) and register it on the workspace. */
export async function saveWorkspacePlan(wsId: string, plan: FloorPlan, baseRevision: number): Promise<number> {
  const u = me();
  const ref = doc(db, 'eventWorkspaces', wsId, 'plans', plan.id);
  const { attachments, ...rest } = plan;
  const planJson = JSON.stringify({ ...rest, attachments: (attachments || []).slice(-50) });
  if (planJson.length > 900_000) throw new Error('This plan is too large to save (over 900 KB). Remove loose chairs or split rooms.');
  return runTransaction(db, async tx => {
    const cur = await tx.get(ref);
    const rev = cur.exists() ? (cur.data().revision || 0) : 0;
    if (rev !== baseRevision) throw new StaleWriteError();
    tx.set(ref, { planJson, fingerprint: planFingerprintOf(plan), revision: rev + 1, updatedAt: Date.now(), updatedBy: u.uid, name: (plan.name || plan.brief.title).slice(0, 200) });
    return rev + 1;
  });
}

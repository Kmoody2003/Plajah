// routes/plan.ts — Plajah Plan. Spec: docs/plajah-plan.md.
//
//   GET    /state                      → { tasks, projects, spaces } the caller can see
//   POST   /sync    { ops: PlanOp[] }  → applies changes (last writer wins per doc), returns { result, tasks, projects, spaces }
//   GET    /tasks/:id/comments         → comments on a task the caller can see
//   POST   /tasks/:id/comments { text }→ the new comment
//   DELETE /comments/:id               → author (or a Space user) removes a comment
//   POST   /tasks/:id/cheer            → toggles the caller's cheer, returns { cheerUids }
//
// Mounted in server.ts at /api/plan. Storage: server-only Firestore collections planTasks, planProjects,
// planComments (written through the REST admin helpers; clients have no direct access).
// Access: services/plan/spaces.ts (personal / org / department Spaces) + services/plan/sync.ts.

import { Router, type Request, type Response } from 'express';
import { fsDelete, fsGetStrict, fsGetUser, fsQueryStrict, fsSet, verifyIdTokenDetailed } from '../services/firebaseAdminRest';
import { activeMembership } from '../services/hqServerAccess';
import {
  addComment, applyPlanOps, deleteComment, listComments, loadPlanState, PlanForbidden, toggleCheer,
  type PlanOrgLookup, type PlanStorage,
} from '../services/plan/sync';

export interface PlanRouteDeps {
  callerUid: (req: Request) => Promise<string | null>;
  store: PlanStorage;
  orgs: PlanOrgLookup;
  author: (uid: string) => Promise<{ name: string; photo?: string | null }>;
}

const live: PlanRouteDeps = {
  callerUid: async req => {
    const h = req.headers.authorization;
    const t = h?.startsWith('Bearer ') ? await verifyIdTokenDetailed(h.slice(7)) : null;
    return t && !t.isAnonymous ? t.uid : null;
  },
  store: {
    get: fsGetStrict,
    set: fsSet,
    remove: fsDelete,
    query: async (collection, field, value, op = 'EQUAL') =>
      (await fsQueryStrict(collection, [{ field, value, op }], 2000)).map(r => ({ ...r.data, id: r.data.id ?? r.id })),
  },
  orgs: {
    org: orgId => fsGetStrict(`organizations/${orgId}`),
    membership: (orgId, uid) => activeMembership(orgId, uid),
    orgsOf: async uid => (await fsQueryStrict('orgMemberships', [{ field: 'userId', value: uid }], 200))
      .filter(r => r.data.status === 'ACTIVE' && typeof r.data.orgId === 'string').map(r => String(r.data.orgId)),
  },
  author: async uid => {
    const u = await fsGetUser(uid).catch(() => null);
    return { name: String(u?.displayName || u?.name || 'Someone'), photo: u?.photoURL ?? u?.photoUrl ?? null };
  },
};

export function createPlanRouter(deps: PlanRouteDeps = live) {
  const router = Router();

  router.use(async (req: Request, res: Response, next) => {
    const uid = await deps.callerUid(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to sync your plan.' });
    (req as any).uid = uid;
    next();
  });

  const handle = (what: string, fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
    try { res.json(await fn(req)); }
    catch (e: any) {
      if (e instanceof PlanForbidden) return res.status(403).json({ error: e.message });
      console.warn(`[plan] ${what}`, e?.message || e);
      res.status(502).json({ error: 'Plan couldn’t reach the server. Your changes are kept on this device.' });
    }
  };
  const uidOf = (req: Request) => (req as any).uid as string;

  router.get('/state', handle('state', req => loadPlanState(uidOf(req), deps.store, deps.orgs)));

  router.post('/sync', handle('sync', async req => {
    const uid = uidOf(req);
    const result = await applyPlanOps(uid, req.body?.ops, deps.store, deps.orgs);
    return { result, ...(await loadPlanState(uid, deps.store, deps.orgs)) };
  }));

  router.get('/tasks/:id/comments', handle('comments', async req => ({ comments: await listComments(uidOf(req), String(req.params.id), deps.store, deps.orgs) })));

  router.post('/tasks/:id/comments', handle('comment', async req => {
    const uid = uidOf(req);
    return { comment: await addComment(uid, await deps.author(uid), String(req.params.id), req.body?.text, deps.store, deps.orgs) };
  }));

  router.delete('/comments/:id', handle('uncomment', async req => { await deleteComment(uidOf(req), String(req.params.id), deps.store, deps.orgs); return { ok: true }; }));

  router.post('/tasks/:id/cheer', handle('cheer', async req => ({ cheerUids: await toggleCheer(uidOf(req), String(req.params.id), deps.store, deps.orgs) })));

  return router;
}

export const planRouter = createPlanRouter();

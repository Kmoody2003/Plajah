// routes/plan.ts — Plajah Plan (personal Space, phase 1). Spec: docs/plajah-plan.md.
//
//   GET  /state                 → { tasks, projects } the caller owns (tombstones included)
//   POST /sync  { ops: PlanOp[] } → applies changes (last writer wins per doc), returns { result, tasks, projects }
//
// Mounted in server.ts at /api/plan. Storage: server-only Firestore collections planTasks/{id} and
// planProjects/{id} (written through the REST admin helpers; clients have no direct access).

import { Router, type Request, type Response } from 'express';
import { fsGetStrict, fsQueryStrict, fsSet, verifyIdTokenDetailed } from '../services/firebaseAdminRest';
import { applyPlanOps, loadPlanState, type PlanStorage } from '../services/plan/sync';

export interface PlanRouteDeps {
  callerUid: (req: Request) => Promise<string | null>;
  store: PlanStorage;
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
    listByOwner: async (collection, uid) => (await fsQueryStrict(collection, [{ field: 'ownerUid', value: uid }], 5000)).map(r => ({ ...r.data, id: r.data.id ?? r.id })),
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

  router.get('/state', async (req, res) => {
    try { res.json(await loadPlanState((req as any).uid, deps.store)); }
    catch (e: any) { console.warn('[plan] state', e?.message || e); res.status(502).json({ error: 'Plan couldn’t load. Your changes are kept on this device.' }); }
  });

  router.post('/sync', async (req, res) => {
    try {
      const uid = (req as any).uid;
      const result = await applyPlanOps(uid, req.body?.ops, deps.store);
      res.json({ result, ...(await loadPlanState(uid, deps.store)) });
    } catch (e: any) { console.warn('[plan] sync', e?.message || e); res.status(502).json({ error: 'Plan couldn’t sync. Your changes are kept on this device.' }); }
  });

  return router;
}

export const planRouter = createPlanRouter();

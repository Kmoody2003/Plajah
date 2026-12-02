// routes/plan.ts — Plajah Plan. Spec: docs/plajah-plan.md.
//
//   GET    /state                      → { tasks, projects, spaces } the caller can see
//   POST   /sync    { ops: PlanOp[] }  → applies changes (last writer wins per doc), returns { result, tasks, projects, spaces }
//                                         and alerts people newly put on a task
//   GET    /tasks/:id/comments         → comments on a task the caller can see
//   POST   /tasks/:id/comments { text }→ the new comment
//   DELETE /comments/:id               → author (or a Space user) removes a comment
//   POST   /tasks/:id/cheer            → toggles the caller's cheer, returns { cheerUids }
//   GET    /prefs  · POST /prefs       → digest + alert settings (services/plan/digest.ts)
//   POST   /signal  { sourceKind, sourceId, stage, label, proofUrl? }  → moves linked tasks the caller can see
//   GET    /work/:kind/:id             → that work's current stage + linked tasks the caller can see
//   POST   /partner/signal (header x-plan-partner-key)                → a print partner reports an order's stage
//          keys: env PLAN_PARTNER_KEYS="copycorner:<secret>,printco:<secret>"; partners may only send print stages
//
// Mounted in server.ts at /api/plan. Storage: server-only Firestore collections planTasks, planProjects,
// planComments, planPrefs (written through the REST admin helpers; clients have no direct access).
// Access: services/plan/spaces.ts + services/plan/sync.ts. The daily digest runs from the email cron.

import { Router, type Request, type Response } from 'express';
import nodeCrypto from 'node:crypto';
import { fsGetUser, verifyIdTokenDetailed } from '../services/firebaseAdminRest';
import {
  addComment, applyPlanOps, applyWorkSignal, deleteComment, getWorkStatus, listComments, loadPlanState, PlanForbidden, toggleCheer,
} from '../services/plan/sync';
import { PIPELINES } from '../services/plan/signals';
import { notifyAssigned, readPrefs, writePrefs, type PlanNotifyDeps } from '../services/plan/notifyServer';
import { livePlanNotify } from '../services/plan/liveDeps';

export interface PlanRouteDeps extends PlanNotifyDeps {
  callerUid: (req: Request) => Promise<string | null>;
  /** Which print partner a key belongs to, or null. */
  partnerFor: (key: string) => string | null;
  author: (uid: string) => Promise<{ name: string; photo?: string | null }>;
}

const live: PlanRouteDeps = {
  ...livePlanNotify,
  callerUid: async req => {
    const h = req.headers.authorization;
    const t = h?.startsWith('Bearer ') ? await verifyIdTokenDetailed(h.slice(7)) : null;
    return t && !t.isAnonymous ? t.uid : null;
  },
  partnerFor: key => partnerFromEnv(key, process.env.PLAN_PARTNER_KEYS || ''),
  author: async uid => {
    const u = await fsGetUser(uid).catch(() => null);
    return { name: String(u?.displayName || u?.name || 'Someone'), photo: u?.photoURL ?? u?.photoUrl ?? null };
  },
};

/** "name:secret,name2:secret2" → the partner whose secret matches (constant-time). */
export function partnerFromEnv(key: string, env: string): string | null {
  if (!key) return null;
  for (const pair of env.split(',')) {
    const i = pair.indexOf(':');
    if (i < 1) continue;
    const name = pair.slice(0, i).trim(), secret = pair.slice(i + 1).trim();
    const a = Buffer.from(key), b = Buffer.from(secret);
    if (secret && a.length === b.length && nodeCrypto.timingSafeEqual(a, b)) return name;
  }
  return null;
}

export function createPlanRouter(deps: PlanRouteDeps = live) {
  const router = Router();

  // Print partners have no Plajah sign-in; they hold a key and may only report print stages.
  router.post('/partner/signal', async (req: Request, res: Response) => {
    const partner = deps.partnerFor(String(req.headers['x-plan-partner-key'] || ''));
    if (!partner) return res.status(401).json({ error: 'Unknown partner key.' });
    const b = req.body || {};
    if (!PIPELINES.print.includes(String(b.stage))) return res.status(400).json({ error: `Partners can report: ${PIPELINES.print.join(', ')}.` });
    try {
      const r = await applyWorkSignal(null, { ...b, label: b.label || `${partner}: ${String(b.stage).replace(/_/g, ' ')}` }, deps.store, deps.orgs);
      res.json(r);
    } catch (e: any) {
      if (e instanceof PlanForbidden) return res.status(400).json({ error: e.message });
      console.warn('[plan] partner signal', e?.message || e);
      res.status(502).json({ error: 'Try again.' });
    }
  });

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
    if (result.assigned.length) {
      // don't hold the save up on alerts
      void deps.author(uid).then(a => notifyAssigned(result.assigned, a.name, deps)).catch(() => {});
    }
    return { result, ...(await loadPlanState(uid, deps.store, deps.orgs)) };
  }));

  router.get('/tasks/:id/comments', handle('comments', async req => ({ comments: await listComments(uidOf(req), String(req.params.id), deps.store, deps.orgs) })));

  router.post('/tasks/:id/comments', handle('comment', async req => {
    const uid = uidOf(req);
    return { comment: await addComment(uid, await deps.author(uid), String(req.params.id), req.body?.text, deps.store, deps.orgs) };
  }));

  router.delete('/comments/:id', handle('uncomment', async req => { await deleteComment(uidOf(req), String(req.params.id), deps.store, deps.orgs); return { ok: true }; }));

  router.post('/tasks/:id/cheer', handle('cheer', async req => ({ cheerUids: await toggleCheer(uidOf(req), String(req.params.id), deps.store, deps.orgs) })));

  router.post('/signal', handle('signal', req => applyWorkSignal(uidOf(req), req.body, deps.store, deps.orgs)));
  router.get('/work/:kind/:id', handle('work', req => getWorkStatus(uidOf(req), String(req.params.kind), String(req.params.id), deps.store, deps.orgs)));

  router.get('/prefs', handle('prefs', async req => {
    const uid = uidOf(req);
    const p = await readPrefs(uid, deps.store);
    // first visit: save the defaults so the daily digest starts (one a day in the bell, never email by default)
    if (!(await deps.store.get(`planPrefs/${uid}`))) await writePrefs(uid, { ...p, timeZone: req.query.tz ?? p.timeZone }, deps.store);
    return { prefs: await readPrefs(uid, deps.store) };
  }));
  router.post('/prefs', handle('prefs', async req => ({ prefs: await writePrefs(uidOf(req), req.body?.prefs, deps.store) })));

  return router;
}

export const planRouter = createPlanRouter();

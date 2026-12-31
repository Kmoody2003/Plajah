// First-week checklist (server side). See services/firstWeekQuests.ts for the quest model.
//
// Progress lives on the ACCOUNT, not the device, and the completion bonus is paid only from here.
// Nothing is client-writable, so no Firestore rules are needed (default deny; the main ruleset is at
// its size cap).
//
//   GET  /api/first-week        → { marks, verified, rewarded }  — the checklist on any device
//   POST /api/first-week/mark   → record a browser-only quest (listen | watch | explore)
//   POST /api/first-week/claim  → verify every quest and pay FIRST_WEEK_REWARD_POINTS exactly once
//
// Storage (main DB):
//   firstWeekProgress/{uid}   { marks: { listen?: ms, watch?: ms, explore?: ms }, updatedAt }
//   firstWeekRewards/{uid}    claim doc — created in the SAME commit that increments users/{uid}.totalPoints,
//                             with an exists:false precondition, so the bonus can't be paid twice even
//                             under concurrent claims.
//
// Follow / club / post are verified from the server's own records (follows, clubMemberships, posts),
// so writing a flag can't complete them. Listen / watch / explore only happen in the browser; the
// server stores them as reported. That's the accepted trust boundary for a one-time 250-point bonus.

import express from 'express';
import { dbIdFor } from '../services/opsCollections';
import {
  FIRST_WEEK_REWARD_POINTS, allQuestsComplete, isClientReportedQuest, type QuestId,
} from '../services/firstWeekQuests';

const PROJECT = 'gen-lang-client-0665118474';
const PROGRESS = 'firstWeekProgress';
const REWARDS = 'firstWeekRewards';

export interface FirstWeekDeps {
  authMiddleware: any;
  requireRegisteredUser: any;
  limiter: any;
  firestoreAuthHeaders: () => Promise<Record<string, string>>;
  read: (collection: string, id: string) => Promise<Record<string, any> | null>;
  patch: (collection: string, id: string, fields: Record<string, any>) => Promise<boolean>;
  query: (collection: string, filters: Array<{ field: string; op: string; value: any }>, limit?: number) => Promise<Array<{ id: string; data: Record<string, any> }>>;
}

const docName = (path: string) => `projects/${PROJECT}/databases/${dbIdFor(path.split('/')[0])}/documents/${path}`;

/** Facts the server checks itself. Each is a tiny single-field query (no composite index needed). */
async function verifiedFacts(deps: FirstWeekDeps, uid: string) {
  const [follows, clubs, posts] = await Promise.all([
    deps.query('follows', [{ field: 'followerId', op: 'EQUAL', value: uid }], 5),
    deps.query('clubMemberships', [{ field: 'userId', op: 'EQUAL', value: uid }], 10),
    deps.query('posts', [{ field: 'authorId', op: 'EQUAL', value: uid }], 1),
  ]);
  let post = posts.length > 0;
  // Private accounts publish to private_posts instead.
  if (!post) post = (await deps.query('private_posts', [{ field: 'authorId', op: 'EQUAL', value: uid }], 1)).length > 0;
  return {
    follow: follows.length >= 5,
    club: clubs.some(c => c.data.status === 'ACTIVE'),
    post,
  };
}

function marksOf(doc: Record<string, any> | null): Partial<Record<QuestId, number>> {
  const raw = doc?.marks;
  const out: Partial<Record<QuestId, number>> = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) if (isClientReportedQuest(k) && Number(v) > 0) out[k] = Number(v);
  }
  return out;
}

export function createFirstWeekRouter(deps: FirstWeekDeps) {
  const router = express.Router();
  const gate = [deps.limiter, deps.authMiddleware, deps.requireRegisteredUser];

  router.get('/api/first-week', ...gate, async (req: any, res) => {
    try {
      const uid = req.uid as string;
      const [progress, reward, verified] = await Promise.all([
        deps.read(PROGRESS, uid), deps.read(REWARDS, uid), verifiedFacts(deps, uid),
      ]);
      res.json({ marks: marksOf(progress), verified, rewarded: !!reward, rewardPoints: FIRST_WEEK_REWARD_POINTS });
    } catch (e: any) {
      console.error('[first-week] get', e?.message);
      res.status(500).json({ error: 'Could not load checklist' });
    }
  });

  router.post('/api/first-week/mark', ...gate, express.json({ limit: '1kb' }), async (req: any, res) => {
    const quest = req.body?.quest;
    if (!isClientReportedQuest(quest)) return res.status(400).json({ error: 'Unknown or server-verified quest' });
    try {
      const uid = req.uid as string;
      const marks = marksOf(await deps.read(PROGRESS, uid));
      if (!marks[quest]) {
        marks[quest] = Date.now();
        const ok = await deps.patch(PROGRESS, uid, { marks, updatedAt: Date.now() });
        if (!ok) return res.status(500).json({ error: 'Could not save' });
      }
      res.json({ marks });
    } catch (e: any) {
      console.error('[first-week] mark', e?.message);
      res.status(500).json({ error: 'Could not save' });
    }
  });

  router.post('/api/first-week/claim', ...gate, async (req: any, res) => {
    try {
      const uid = req.uid as string;
      if (await deps.read(REWARDS, uid)) return res.json({ rewarded: true, alreadyClaimed: true });
      const [progress, verified] = await Promise.all([deps.read(PROGRESS, uid), verifiedFacts(deps, uid)]);
      const marks = marksOf(progress);
      if (!allQuestsComplete(marks, verified)) {
        return res.status(409).json({ error: 'Checklist not complete yet', code: 'INCOMPLETE', marks, verified });
      }
      // One atomic commit: claim doc (must not exist) + points increment. Either both land or neither.
      const now = Date.now();
      const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${dbIdFor(REWARDS)}/documents:commit`, {
        method: 'POST',
        headers: { ...(await deps.firestoreAuthHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: docName(`${REWARDS}/${uid}`),
                fields: { uid: { stringValue: uid }, points: { integerValue: String(FIRST_WEEK_REWARD_POINTS) }, at: { integerValue: String(now) } },
              },
              currentDocument: { exists: false },
            },
            {
              transform: {
                document: docName(`users/${uid}`),
                fieldTransforms: [{ fieldPath: 'totalPoints', increment: { integerValue: String(FIRST_WEEK_REWARD_POINTS) } }],
              },
              currentDocument: { exists: true },
            },
          ],
        }),
      });
      if (r.ok) return res.json({ rewarded: true, points: FIRST_WEEK_REWARD_POINTS });
      // A failed exists:false precondition means a concurrent claim already won.
      if (await deps.read(REWARDS, uid)) return res.json({ rewarded: true, alreadyClaimed: true });
      console.error(`[first-week] claim commit HTTP ${r.status}`);
      res.status(500).json({ error: 'Could not pay the bonus' });
    } catch (e: any) {
      console.error('[first-week] claim', e?.message);
      res.status(500).json({ error: 'Could not pay the bonus' });
    }
  });

  return router;
}

// Points awards (server side). See services/pointsAwardsCore.ts for the award catalogue and the fact checks.
//
// users/{uid}.totalPoints is frozen for clients by firestore.rules, so every client-triggered award is paid here:
//
//   POST /api/points/award/:kind   (Bearer ID token; registered accounts only)
//     welcome          {}                    100, once per account
//     debateChallenge  { debateId }          10 per debate you issued, ≤3/day
//     debateAccepted   { debateId }          20 per debate you accepted, ≤10/day
//     debatePost       { debateId, postId }  5 per post you wrote, ≤20/day
//   → { ok: true, awarded: true, points } | { ok: true, awarded: false, alreadyAwarded: true } | { error }
//
// Each payout is ONE Firestore commit:
//   pointsClaims/{claimId}             claim doc, currentDocument exists:false  → can never pay twice
//   pointsDaily/{uid}_{kind}_{day}     daily counter n += 1, precondition on the updateTime we read (capped kinds)
//   users/{uid}                        totalPoints += points (+ any profile flag the award sets), exists:true
// Either all land or none do. Nothing here is client-writable, so no Firestore rules are needed (default deny;
// the main ruleset is near its size cap).

import express from 'express';
import { dbIdFor } from '../services/opsCollections';
import { dayKey, decideAward, factPaths, isAwardKind, parseAwardRequest, type AwardFacts } from '../services/pointsAwardsCore';

const PROJECT = 'gen-lang-client-0665118474';
export const CLAIMS = 'pointsClaims';
export const DAILY = 'pointsDaily';

export interface DocRead { data: Record<string, any>; updateTime: string }
export type CommitResult = 'ok' | 'conflict' | 'error';

export interface PointsAwardsDeps {
  authMiddleware: any;
  requireRegisteredUser: any;
  limiter: any;
  /** Read a doc by path (e.g. debates/abc/posts/xyz), with its updateTime. */
  get: (path: string) => Promise<DocRead | null>;
  /** Atomic Firestore commit. 'conflict' = a precondition failed (someone else wrote first). */
  commit: (writes: any[]) => Promise<CommitResult>;
}

export const docName = (path: string) => `projects/${PROJECT}/databases/${dbIdFor(path.split('/')[0])}/documents/${path}`;

// ── Firestore value encoding (only what the writes here need) ─────────────────

function enc(v: any): any {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: encFields(v) } };
}
function encFields(o: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, x] of Object.entries(o)) if (x !== undefined) out[k] = enc(x);
  return out;
}
function dec(v: any): any {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  if ('mapValue' in v) return decFields(v.mapValue.fields || {});
  return null;
}
function decFields(f: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(f || {})) out[k] = dec(v);
  return out;
}

/** Production I/O over Firestore REST with the service account (bypasses rules — the router authorises). */
export function firestoreRestIO(authHeaders: () => Promise<Record<string, string>>): Pick<PointsAwardsDeps, 'get' | 'commit'> {
  return {
    async get(path) {
      try {
        const res = await fetch(`https://firestore.googleapis.com/v1/${docName(path)}`, { headers: await authHeaders() });
        if (!res.ok) return null;
        const j: any = await res.json();
        return { data: decFields(j.fields), updateTime: j.updateTime };
      } catch { return null; }
    },
    async commit(writes) {
      try {
        // Every doc written here lives in the main database (users, pointsClaims, pointsDaily).
        const res = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${dbIdFor('users')}/documents:commit`, {
          method: 'POST',
          headers: { ...(await authHeaders()), 'Content-Type': 'application/json' },
          body: JSON.stringify({ writes }),
        });
        if (res.ok) return 'ok';
        const body = await res.text();
        if ([400, 409, 412].includes(res.status) && /FAILED_PRECONDITION|ALREADY_EXISTS|ABORTED|precondition/i.test(body)) return 'conflict';
        console.error(`[points] commit HTTP ${res.status} ${body.slice(0, 200)}`);
        return 'error';
      } catch { return 'error'; }
    },
  };
}

/** The single commit that pays an award. Exported so tests can assert its exact shape. */
export function buildAwardWrites(o: {
  uid: string; kind: string; claimId: string; points: number; now: number; ref: Record<string, string>;
  profileFields: Record<string, any>;
  daily?: { path: string; prevUpdateTime: string | null; day: string };
}): any[] {
  const writes: any[] = [{
    update: { name: docName(`${CLAIMS}/${o.claimId}`), fields: encFields({ uid: o.uid, kind: o.kind, points: o.points, at: o.now, ...o.ref }) },
    currentDocument: { exists: false },
  }];
  if (o.daily) {
    writes.push({
      update: { name: docName(o.daily.path), fields: encFields({ uid: o.uid, kind: o.kind, day: o.daily.day }) },
      updateMask: { fieldPaths: ['uid', 'kind', 'day'] },
      updateTransforms: [{ fieldPath: 'n', increment: { integerValue: '1' } }],
      currentDocument: o.daily.prevUpdateTime ? { updateTime: o.daily.prevUpdateTime } : { exists: false },
    });
  }
  writes.push({
    update: { name: docName(`users/${o.uid}`), fields: encFields(o.profileFields) },
    updateMask: { fieldPaths: Object.keys(o.profileFields) },
    updateTransforms: [{ fieldPath: 'totalPoints', increment: { integerValue: String(o.points) } }],
    currentDocument: { exists: true },
  });
  return writes;
}

const MAX_ATTEMPTS = 4;

export function createPointsAwardsRouter(deps: PointsAwardsDeps) {
  const router = express.Router();

  router.post('/api/points/award/:kind', deps.limiter, deps.authMiddleware, deps.requireRegisteredUser, express.json({ limit: '2kb' }), async (req: any, res) => {
    const kind = req.params.kind;
    if (!isAwardKind(kind)) return res.status(404).json({ error: 'Unknown award.' });
    const parsed = parseAwardRequest(kind, req.body);
    if ('error' in parsed) return res.status(400).json({ error: parsed.error });
    const uid = String(req.uid);

    try {
      // 1. The triggering fact, from the server's own reads.
      const paths = factPaths(kind, uid, parsed.req);
      const [profile, debate, post] = await Promise.all([
        paths.profile ? deps.get(paths.profile) : null,
        paths.debate ? deps.get(paths.debate) : null,
        paths.post ? deps.get(paths.post) : null,
      ]);
      const facts: AwardFacts = { profile: profile?.data ?? null, debate: debate?.data ?? null, post: post?.data ?? null };
      const now = Date.now();
      const decision = decideAward(kind, uid, parsed.req, facts, now);
      if ('error' in decision) {
        if (decision.alreadyAwarded) return res.json({ ok: true, awarded: false, alreadyAwarded: true });
        return res.status(decision.status).json({ error: decision.error });
      }

      const day = dayKey(now);
      const dailyPath = `${DAILY}/${uid}_${kind}_${day}`;
      const ref: Record<string, string> = {};
      if (parsed.req.debateId) ref.debateId = parsed.req.debateId;
      if (parsed.req.postId) ref.postId = parsed.req.postId;

      // 2. Claim + (daily counter) + increment in one commit; retry only on a lost precondition race.
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        if (await deps.get(`${CLAIMS}/${decision.claimId}`)) return res.json({ ok: true, awarded: false, alreadyAwarded: true });
        let daily: { path: string; prevUpdateTime: string | null; day: string } | undefined;
        if (decision.dailyCap !== null) {
          const cur = await deps.get(dailyPath);
          if ((Number(cur?.data?.n) || 0) >= decision.dailyCap) {
            return res.status(429).json({ error: `Daily limit reached for this award (${decision.dailyCap}).`, code: 'DAILY_CAP' });
          }
          daily = { path: dailyPath, prevUpdateTime: cur?.updateTime ?? null, day };
        }
        const result = await deps.commit(buildAwardWrites({
          uid, kind, claimId: decision.claimId, points: decision.points, now, ref, profileFields: decision.profileFields, daily,
        }));
        if (result === 'ok') return res.json({ ok: true, awarded: true, points: decision.points });
        if (result === 'error') return res.status(500).json({ error: 'Could not award points.' });
      }
      return res.status(409).json({ error: 'Busy — try again.' });
    } catch (e: any) {
      console.error('[points] award', kind, e?.message);
      return res.status(500).json({ error: 'Could not award points.' });
    }
  });

  return router;
}


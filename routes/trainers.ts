// Trainer profiles and the paid identity check — the server half.
// Mounted in server.ts:  app.use('/api/trainers', express.json({ limit: '16kb' }), createTrainersRouter(...))
//
//   GET    /                      published trainers (public)
//   GET    /me                    my profile; asks Stripe for news while a check is open
//   PUT    /me                    { draft, agree, publish }
//   POST   /me/identity           start (or resume) the Stripe Identity check → { url }
//   DELETE /me                    erase what I wrote and what the check told us
//   POST   /:uid/suspend          platform admin takes a profile down, or restores it
//
// The whole router answers 404 unless TRAINERS_ENABLED=1, so nothing can spend money before release.
// trainerProfiles has no Firestore rule on purpose: browsers cannot read or write it.

import { Router } from 'express';
import {
  CHECK_WINDOW_MS, MAX_CHECKS, TERMS_VERSION, emptyDraft, identityFromSession, missingToPublish, parseDraft, toPublic,
  type Identity, type StripeSession, type TrainerProfile,
} from '../services/trainers/profile';

export interface TrainerStore {
  /** null when there is no profile. Must THROW when the read fails, so a profile is never overwritten blind. */
  load(uid: string): Promise<{ data: TrainerProfile; version: string } | null>;
  /** version null = must not exist yet. false = someone else wrote first, or the write failed. */
  save(uid: string, data: TrainerProfile, version: string | null): Promise<boolean>;
  listPublished(): Promise<TrainerProfile[]>;
}

export interface TrainersRouterDeps {
  enabled(): boolean;
  store: TrainerStore;
  identity: {
    create(uid: string, returnUrl: string): Promise<StripeSession>;
    /** With verified_outputs, and the birth date when the key is allowed to read it. */
    retrieve(sessionId: string): Promise<StripeSession>;
  };
  isMinor(uid: string): Promise<boolean>;
  isAdmin(req: any): Promise<boolean>;
  origin(req: any): string;
  now?: () => number;
  authMiddleware: any;
  requireRegisteredUser: any;
}

const blank = (uid: string, at: number): TrainerProfile => ({
  ...emptyDraft(), uid, published: false, identity: { status: 'none' }, createdAt: at, updatedAt: at,
});

const OPEN: Identity['status'][] = ['started', 'processing', 'failed', 'age_unconfirmed'];

/** What the owner sees: everything except the Stripe session id and attempt times. */
function mine(p: TrainerProfile) {
  const { identity, ...rest } = p;
  return {
    profile: { ...rest, identity: { status: identity.status, checkedName: identity.checkedName, note: identity.note } },
    missing: missingToPublish(p),
  };
}

export function createTrainersRouter(deps: TrainersRouterDeps): Router {
  const r = Router();
  const now = deps.now ?? (() => Date.now());
  const user = [deps.authMiddleware, deps.requireRegisteredUser];

  r.use((_req, res, next) => (deps.enabled() ? next() : void res.status(404).json({ error: 'Not found' })));

  const guard = (fn: (req: any, res: any) => Promise<unknown>) => (req: any, res: any) => {
    res.setHeader('Cache-Control', 'private, no-store');
    fn(req, res).catch((e: any) => {
      console.error('[trainers]', e?.message || e);
      if (!res.headersSent) res.status(503).json({ error: 'Could not reach Plajah. Try again.' });
    });
  };

  const adultsOnly = async (req: any, res: any) => {
    if (!(await deps.isMinor(req.uid))) return true;
    res.status(403).json({ error: 'Trainer profiles are for adults.', code: 'ADULTS_ONLY' });
    return false;
  };

  const conflict = (res: any) => res.status(409).json({ error: 'Your profile changed elsewhere. Reload and try again.' });

  /** Ask Stripe about an open check and keep the answer. */
  async function refresh(uid: string, data: TrainerProfile, version: string): Promise<TrainerProfile> {
    const { sessionId, status } = data.identity;
    if (!sessionId || !OPEN.includes(status)) return data;
    const session = await deps.identity.retrieve(sessionId);
    if (session.metadata?.uid !== uid) return data;
    const identity = identityFromSession(session, data.identity, now());
    if (identity.status === status && identity.note === data.identity.note) return data;
    const next = { ...data, identity, updatedAt: now() };
    return (await deps.store.save(uid, next, version)) ? next : data;
  }

  r.get('/', guard(async (_req, res) => {
    const trainers = (await deps.store.listPublished()).map(toPublic).filter(Boolean);
    res.json({ trainers });
  }));

  r.get('/me', ...user, guard(async (req, res) => {
    const found = await deps.store.load(req.uid);
    if (!found) return res.json(mine(blank(req.uid, now())));
    let data = found.data;
    try { data = await refresh(req.uid, found.data, found.version); } catch (e: any) { console.error('[trainers] check not refreshed:', e?.message || e); }
    res.json(mine(data));
  }));

  r.put('/me', ...user, guard(async (req, res) => {
    if (!(await adultsOnly(req, res))) return;
    const found = await deps.store.load(req.uid);
    const before = found?.data ?? blank(req.uid, now());
    const next: TrainerProfile = {
      ...before,
      ...parseDraft(req.body?.draft),
      uid: req.uid,
      updatedAt: now(),
    };
    if (req.body?.agree === true) next.termsVersion = TERMS_VERSION;
    // An edit can't leave an incomplete profile public.
    const wanted = req.body?.publish === true || (req.body?.publish !== false && before.published);
    next.published = wanted && missingToPublish(next).length === 0;
    if (!(await deps.store.save(req.uid, next, found?.version ?? null))) return conflict(res);
    res.json(mine(next));
  }));

  r.post('/me/identity', ...user, guard(async (req, res) => {
    if (!(await adultsOnly(req, res))) return;
    const found = await deps.store.load(req.uid);
    let data = found?.data ?? blank(req.uid, now());
    let version = found?.version ?? null;
    const returnUrl = `${deps.origin(req)}/?trainer=identity`;

    if (data.suspended) return res.status(403).json({ error: 'This profile was taken down. Contact Plajah support.' });
    if (data.identity.status === 'verified') return res.status(409).json({ error: 'Your identity is already checked.' });
    if (data.identity.status === 'underage') return res.status(403).json({ error: 'Trainers must be 18 or older.' });

    // Reuse an open check before paying for another.
    if (data.identity.sessionId) {
      const session = await deps.identity.retrieve(data.identity.sessionId);
      if (session.status === 'requires_input' && session.url) return res.json({ url: session.url });
      if (session.status === 'processing' || session.status === 'verified') {
        return res.status(409).json({ error: 'Your check is being processed. Come back in a few minutes.' });
      }
    }

    const at = now();
    const recent = (data.identity.attempts ?? []).filter(t => at - t < CHECK_WINDOW_MS);
    if (recent.length >= MAX_CHECKS) {
      return res.status(429).json({ error: 'You have used your identity checks for this month. Contact Plajah support.' });
    }

    // Count the attempt before calling Stripe: of two requests at once, only one gets to create a paid check.
    data = { ...data, identity: { status: 'started', attempts: [...recent, at] }, published: false, updatedAt: at };
    if (!(await deps.store.save(req.uid, data, version))) return conflict(res);
    const session = await deps.identity.create(req.uid, returnUrl);
    const saved = await deps.store.load(req.uid);
    if (!saved) throw new Error('profile vanished');
    version = saved.version;
    const withSession = { ...saved.data, identity: { ...saved.data.identity, sessionId: session.id } };
    if (!(await deps.store.save(req.uid, withSession, version))) return conflict(res);
    if (!session.url) throw new Error('Stripe returned no verification link');
    res.json({ url: session.url });
  }));

  r.delete('/me', ...user, guard(async (req, res) => {
    const found = await deps.store.load(req.uid);
    if (!found) return res.json({ ok: true });
    // Attempt times stay, so deleting is not a way to buy unlimited checks. A takedown stays too.
    const wiped: TrainerProfile = {
      ...blank(req.uid, found.data.createdAt),
      identity: { status: found.data.identity.status === 'underage' ? 'underage' : 'none', attempts: found.data.identity.attempts ?? [] },
      suspended: found.data.suspended === true,
      updatedAt: now(),
    };
    if (!(await deps.store.save(req.uid, wiped, found.version))) return conflict(res);
    res.json({ ok: true });
  }));

  r.post('/:uid/suspend', deps.authMiddleware, guard(async (req, res) => {
    if (!(await deps.isAdmin(req))) return res.status(403).json({ error: 'Platform admin access required' });
    const found = await deps.store.load(req.params.uid);
    if (!found) return res.status(404).json({ error: 'No such trainer.' });
    const suspended = req.body?.suspended !== false;
    const next = { ...found.data, suspended, published: false, updatedAt: now() };
    if (!(await deps.store.save(req.params.uid, next, found.version))) return conflict(res);
    res.json({ ok: true, suspended });
  }));

  return r;
}

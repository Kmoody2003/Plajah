// Asking for an account to be deleted, waiting 14 days, and changing your mind. The work is in services/accountDeletion/job.ts.
//
//   GET  /            is this switched on for me, and is a request waiting?
//   GET  /on          is it switched on for everyone? No sign-in needed
//   GET  /blockers    what has to be handed over first
//   POST /  { confirm: 'DELETE' }   ask (needs a sign-in from the last 10 minutes)
//   POST /cancel      keep my account
//   GET  /staff       requests that stopped                         platform staff
//   POST /staff/count { uid }   what would happen. Changes nothing  platform staff
//   POST /staff/retry { uid }   carry on after fixing the cause     platform staff
//
// OFF unless ACCOUNT_DELETION_LIVE=1 and every kind of record has a settled rule (services/accountDeletion/records.ts).
// ACCOUNT_DELETION_TEST_UIDS (comma separated) switches it on for those accounts only.
import express, { Router } from 'express';
import type { DeletionJob, Deps } from '../services/accountDeletion/job';
import { unsettled } from '../services/accountDeletion/records';

export interface AccountDeletionRouteDeps {
  auth: express.RequestHandler; registered: express.RequestHandler; staff: express.RequestHandler;
  job: Pick<DeletionJob, 'ask' | 'cancel' | 'blockers' | 'tick' | 'count'>;
  requests: Deps['requests'];
  due(now: number): Promise<Array<{ uid: string; status: string }>>;
  needStaff(): Promise<Array<{ uid: string; why: string }>>;
  now?(): number;
  env?: Record<string, string | undefined>;
  open?: string[];
}
const RECENT_MS = 10 * 60_000;

/** Whether deletion is switched on for this account. */
export function deletionOn(uid: string, env: Record<string, string | undefined> = process.env, open = unsettled()): boolean {
  if ((env.ACCOUNT_DELETION_TEST_UIDS || '').split(',').map(s => s.trim()).filter(Boolean).includes(uid)) return true;
  return env.ACCOUNT_DELETION_LIVE === '1' && open.length === 0;
}
/** When this person last typed a password or used their provider. Call only after the token itself was checked. */
export function signedInAt(authorization: unknown): number {
  try { return Number(JSON.parse(Buffer.from(String(authorization).slice(7).split('.')[1], 'base64url').toString('utf8')).auth_time) * 1000 || 0; } catch { return 0; }
}

export function createAccountDeletionRouter(d: AccountDeletionRouteDeps) {
  const r = Router(), now = () => d.now?.() ?? Date.now(), on = (uid: string) => deletionOn(uid, d.env ?? process.env, d.open ?? unsettled());
  const safe = (h: (req: any, res: express.Response) => Promise<unknown>): express.RequestHandler => (req, res) => { res.set('Cache-Control', 'private, no-store'); h(req, res).catch(e => { console.error('[account-deletion]', e?.message || e); if (!res.headersSent) res.status(503).json({ error: 'We could not do that just now. Nothing was changed. Please try again.' }); }); };
  const view = (q: { status: string; askedAt: number; runAt: number } | undefined) => (q ? { status: q.status === 'NEEDS_STAFF' && now() < q.runAt ? 'WAITING' : q.status, askedAt: q.askedAt, runAt: q.runAt } : null);
  const me = [d.auth, d.registered], staff = [d.auth, d.staff];

  r.get('/on', (_req, res) => { res.json({ enabled: on(''), request: null }); });
  r.get('/', ...me, safe(async (req, res) => res.json({ enabled: on(req.uid), request: view((await d.requests.get(req.uid))?.data) })));
  r.get('/blockers', ...me, safe(async (req, res) => res.json({ blockers: await d.job.blockers(req.uid) })));
  r.post('/', ...me, safe(async (req, res) => {
    if (!on(req.uid)) return res.status(409).json({ error: 'Account deletion is not switched on yet. Email privacy@plajah.com.', code: 'OFF' });
    if (req.body?.confirm !== 'DELETE') return res.status(400).json({ error: 'Type DELETE to confirm.' });
    if (now() - signedInAt(req.headers.authorization) > RECENT_MS) return res.status(401).json({ error: 'For security, sign out, sign in again and come back to this page.', code: 'SIGN_IN_AGAIN' });
    const out = await d.job.ask(req.uid, String(req.email || ''), req.emailVerified === true);
    if (out.blockers.length) return res.status(409).json({ error: 'Something has to be handed over first.', code: 'BLOCKED', blockers: out.blockers });
    await d.job.tick(req.uid, 30).catch(() => {}); // a start; the timer does the rest
    res.json({ request: view(out.request) });
  }));
  // Always open: switching deletion off must never trap someone who wants to stay.
  r.post('/cancel', ...me, safe(async (req, res) => {
    if (!(await d.job.cancel(req.uid))) return res.status(409).json({ error: 'Deletion has already begun and cannot be stopped.', code: 'TOO_LATE' });
    await d.job.tick(req.uid, 60).catch(() => {});
    res.json({ request: view((await d.requests.get(req.uid))?.data) });
  }));

  const uidIn = (req: any) => (/^[A-Za-z0-9_-]{6,128}$/.test(String(req.body?.uid)) ? String(req.body.uid) : null);
  r.get('/staff', ...staff, safe(async (_req, res) => res.json({ stopped: await d.needStaff(), unsettled: d.open ?? unsettled() })));
  r.post('/staff/count', ...staff, safe(async (req, res) => { const uid = uidIn(req); return uid ? res.json(await d.job.count(uid, '')) : res.status(400).json({ error: 'Which account?' }); }));
  r.post('/staff/retry', ...staff, safe(async (req, res) => {
    const uid = uidIn(req), cur = uid ? await d.requests.get(uid) : null;
    if (!uid || cur?.data.status !== 'NEEDS_STAFF') return res.status(404).json({ error: 'No stopped request for that account.' });
    const q = cur.data;
    Object.assign(q, now() < q.runAt ? { status: 'WAITING', hidden: false } : { status: 'RUNNING', step: 0 }, { at: 0, after: null, tries: 0, passes: 0 });
    if ((await d.requests.put(uid, q, cur.version)) === false) return res.status(409).json({ error: 'It changed. Look again.' });
    res.json({ ok: true });
  }));
  return r;
}

/** One run of the timer. Bounded, and safe to run twice at once. */
export async function runDeletionTimer(d: Pick<AccountDeletionRouteDeps, 'job' | 'due' | 'env' | 'open'>, maxMs = 4 * 60_000): Promise<Record<string, number>> {
  const out: Record<string, number> = {}, end = Date.now() + maxMs;
  for (const q of await d.due(Date.now())) {
    if (Date.now() > end) break;
    // Switched off means nothing new is hidden or deleted. Putting things back always runs.
    if (q.status !== 'RESTORING' && !deletionOn(q.uid, d.env ?? process.env, d.open ?? unsettled())) { out.OFF = (out.OFF ?? 0) + 1; continue; }
    const s = await d.job.tick(q.uid, 3000).catch(() => 'ERROR');
    out[s] = (out[s] ?? 0) + 1;
  }
  return out;
}

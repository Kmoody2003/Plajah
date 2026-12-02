// Plajah Plan — assignment alerts + the daily digest (server). Storage and delivery are injected so the
// logic is testable; routes/plan.ts and routes/notifyEmail.ts pass the live Firestore / bell / Resend senders.
//
//   planPrefs/{uid}  (server-only)  PlanPrefs — see services/plan/digest.ts
//
// The digest rides the existing 15-minute email cron (POST /api/cron/email-notifications), so it needs no
// schedule of its own. Each person gets at most one per local day, at or after their chosen hour.

import { buildDigest, DEFAULT_PLAN_PREFS, digestDueNow, sanitizePrefs, type PlanDigest, type PlanPrefs } from './digest';
import { loadPlanState, type PlanOrgLookup, type PlanStorage } from './sync';

export interface PlanNotifyDeps {
  store: PlanStorage;
  orgs: PlanOrgLookup;
  /** In-app bell notification. */
  bell(toUid: string, n: { title: string; message: string; link: string; type: string }): Promise<unknown>;
  /** Email the digest (respecting the person's general email settings). Returns whether it was sent. */
  email(uid: string, d: PlanDigest): Promise<boolean>;
}

export async function readPrefs(uid: string, store: PlanStorage): Promise<PlanPrefs> {
  const raw = await store.get(`planPrefs/${uid}`);
  return sanitizePrefs(raw ?? {});
}

/** Save settings from the client. lastDigestYmd stays server-owned. */
export async function writePrefs(uid: string, raw: unknown, store: PlanStorage): Promise<PlanPrefs> {
  const cur = await readPrefs(uid, store);
  const next = sanitizePrefs({ ...(raw as object), lastDigestYmd: cur.lastDigestYmd }, cur);
  await store.set(`planPrefs/${uid}`, { ...next, uid, updatedAt: Date.now() });
  return next;
}

/** Tell each newly assigned person once. Never throws. */
export async function notifyAssigned(
  events: { toUid: string; taskId: string; title: string }[], byName: string, deps: PlanNotifyDeps,
): Promise<number> {
  let sent = 0;
  const seen = new Set<string>();
  for (const e of events.slice(0, 50)) {
    const k = `${e.toUid}:${e.taskId}`;
    if (seen.has(k)) continue;
    seen.add(k);
    try {
      const prefs = await readPrefs(e.toUid, deps.store);
      if (!prefs.assignAlerts) continue;
      await deps.bell(e.toUid, { title: `${byName} put you on a task`, message: e.title, link: 'PLAN', type: 'PLAN_ASSIGNED' });
      sent++;
    } catch { /* one failed alert never blocks the save */ }
  }
  return sent;
}

/** Run from the 15-minute cron. Returns what happened, for the cron log. */
export async function runPlanDigestCron(deps: PlanNotifyDeps, now = new Date(), maxUsers = 2000): Promise<{ checked: number; sent: number; emailed: number }> {
  const rows = [
    ...(await deps.store.query('planPrefs', 'digest', 'app')),
    ...(await deps.store.query('planPrefs', 'digest', 'email')),
  ].slice(0, maxUsers);
  let sent = 0, emailed = 0;
  for (const row of rows) {
    const uid = String(row.uid || row.id || '');
    if (!uid) continue;
    const prefs = sanitizePrefs(row);
    const { due, ymd } = digestDueNow(prefs, now);
    if (!due) continue;
    try {
      const state = await loadPlanState(uid, deps.store, deps.orgs);
      const digest = buildDigest(uid, state.tasks, ymd, now.getTime() - 24 * 3600_000);
      if (digest) {
        await deps.bell(uid, { title: digest.title, message: digest.lines.join('\n'), link: 'PLAN', type: 'PLAN_DIGEST' });
        sent++;
        if (prefs.digest === 'email' && (await deps.email(uid, digest).catch(() => false))) emailed++;
      }
      // mark the day done even when there was nothing to say, so we don't rebuild it every 15 minutes
      await deps.store.set(`planPrefs/${uid}`, { ...prefs, uid, lastDigestYmd: ymd, updatedAt: Date.now() });
    } catch { /* skip this person this round; the next run tries again */ }
  }
  return { checked: rows.length, sent, emailed };
}

export { DEFAULT_PLAN_PREFS };

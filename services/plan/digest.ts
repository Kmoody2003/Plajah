// Plajah Plan — the daily digest and assignment alerts (pure parts).
// One digest a day by default, in the person's own morning, never a pile of pings (spec §2 #5).
// Server wiring: services/plan/notifyServer.ts. Settings live in server-only planPrefs/{uid}.

import { daysBetween, type PlanTask } from './model';

export type DigestMode = 'off' | 'app' | 'email';
export interface PlanPrefs {
  digest: DigestMode;          // default 'app' (the bell); 'email' also sends an email
  digestHour: number;          // local hour, 0–23 (default 7)
  timeZone: string;            // IANA zone from the person's device
  assignAlerts: boolean;       // tell me when someone puts me on a task (default true)
  autoSetup: boolean;          // set up the work calendar events/meetings imply (Tela, Fabula, Chora…) by itself (default true)
  lastDigestYmd?: string;      // local date of the last digest sent
}
export const DEFAULT_PLAN_PREFS: PlanPrefs = { digest: 'app', digestHour: 7, timeZone: 'America/Detroit', assignAlerts: true, autoSetup: true };

export function sanitizePrefs(raw: any, base: PlanPrefs = DEFAULT_PLAN_PREFS): PlanPrefs {
  const tz = typeof raw?.timeZone === 'string' && isValidZone(raw.timeZone) ? raw.timeZone : base.timeZone;
  const hour = Number(raw?.digestHour);
  return {
    digest: (['off', 'app', 'email'] as const).includes(raw?.digest) ? raw.digest : base.digest,
    digestHour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : base.digestHour,
    timeZone: tz,
    assignAlerts: typeof raw?.assignAlerts === 'boolean' ? raw.assignAlerts : base.assignAlerts,
    autoSetup: typeof raw?.autoSetup === 'boolean' ? raw.autoSetup : (base.autoSetup ?? true),
    ...(typeof raw?.lastDigestYmd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastDigestYmd) ? { lastDigestYmd: raw.lastDigestYmd } : base.lastDigestYmd ? { lastDigestYmd: base.lastDigestYmd } : {}),
  };
}

function isValidZone(z: string): boolean { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch { return false; } }

/** The local calendar date + hour in a time zone. */
export function localNow(now: Date, timeZone: string): { ymd: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '00';
  return { ymd: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 };
}

/** Send today's digest now? Once per local day, at or after the chosen hour. */
export function digestDueNow(prefs: PlanPrefs, now: Date): { due: boolean; ymd: string } {
  const { ymd, hour } = localNow(now, prefs.timeZone);
  return { due: prefs.digest !== 'off' && hour >= prefs.digestHour && prefs.lastDigestYmd !== ymd, ymd };
}

export interface PlanDigest { title: string; lines: string[]; overdue: number; today: number; newlyAssigned: number; finishedYesterday: number }

/**
 * What goes in this person's digest for local date `ymd`: what's due today, what needs a new date, what was
 * put on their plate since yesterday, and a thank-you for what they finished. Null when there is nothing to say.
 */
export function buildDigest(uid: string, tasks: PlanTask[], ymd: string, sinceMs: number): PlanDigest | null {
  const mine = tasks.filter(t => !t.deleted && (t.spaceId === `u_${uid}` || t.assigneeUids?.includes(uid) || (t.ownerUid === uid && !t.assigneeUids?.length)));
  const open = mine.filter(t => t.status !== 'done');
  const today = open.filter(t => t.dueDate === ymd).sort((a, b) => (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99'));
  const overdue = open.filter(t => t.dueDate && daysBetween(ymd, t.dueDate) < 0);
  const fresh = open.filter(t => t.assigneeUids?.includes(uid) && t.ownerUid !== uid && t.createdAt >= sinceMs);
  const finished = mine.filter(t => t.status === 'done' && (t.doneAt ?? 0) >= sinceMs).length;
  if (!today.length && !overdue.length && !fresh.length) return null;

  const lines: string[] = [];
  if (today.length) {
    lines.push(`Today: ${today.length} ${today.length === 1 ? 'thing' : 'things'}.`);
    for (const t of today.slice(0, 5)) lines.push(`• ${t.title}${t.dueTime ? ` (${fmtTime(t.dueTime)})` : ''}`);
    if (today.length > 5) lines.push(`• …and ${today.length - 5} more`);
  }
  if (overdue.length) lines.push(`${overdue.length} ${overdue.length === 1 ? 'task needs' : 'tasks need'} a new date.`);
  if (fresh.length) lines.push(`New for you: ${fresh.slice(0, 3).map(t => `“${t.title}”`).join(', ')}${fresh.length > 3 ? ` and ${fresh.length - 3} more` : ''}.`);
  if (finished) lines.push(`You finished ${finished} yesterday. Nice work.`);
  const title = today.length ? `Your plan today: ${today.length} ${today.length === 1 ? 'thing' : 'things'}` : fresh.length ? 'New on your plan' : 'A few tasks need a new date';
  return { title, lines, overdue: overdue.length, today: today.length, newlyAssigned: fresh.length, finishedYesterday: finished };
}

function fmtTime(hhmm: string): string { const [h, m] = hhmm.split(':').map(Number); const ap = h >= 12 ? 'pm' : 'am'; const h12 = h % 12 || 12; return m ? `${h12}:${String(m).padStart(2, '0')}${ap}` : `${h12}${ap}`; }

/** People newly put on a task by this write (not the writer themself). */
export function newlyAssigned(before: Pick<PlanTask, 'assigneeUids'> | null | undefined, after: Pick<PlanTask, 'assigneeUids' | 'status' | 'deleted'>, writerUid: string): string[] {
  if (after.deleted || after.status === 'done') return [];
  const had = new Set(before?.assigneeUids ?? []);
  return (after.assigneeUids ?? []).filter(u => u !== writerUid && !had.has(u));
}

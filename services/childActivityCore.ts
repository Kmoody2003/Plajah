// Pure half of the child activity history: where it lives, its stored shape, and the one-off move off the
// public users/{uid} doc. No Firebase imports, so the client, the migration script and tests share it.
//
// users/{childUid}/childActivity/log        { entries, updatedAt }
// users/{childUid}/childActivity/screenTime ChildScreenTimeSummary
//
// firestore.rules lets the child and their guardians read and write these, and platform admins read.

import type { ChildActivityEntry, ChildScreenTimeSummary } from '../types';

export const CHILD_ACTIVITY_COLLECTION = 'childActivity';
export const ACTIVITY_LOG_DOC = 'log';
export const SCREEN_TIME_DOC = 'screenTime';
export const MAX_LOG_ITEMS = 120;
/** The fields that used to sit on the public users/{uid} doc. */
export const LEGACY_PUBLIC_FIELDS = ['childActivityLog', 'screenTimeSummary'] as const;

/** Accepts the stored shape and the older { at, view, status, durationSec } one. */
export function normalizeEntry(raw: any): ChildActivityEntry | null {
  const timestamp = Number(raw?.timestamp ?? raw?.at);
  if (!raw?.id || !Number.isFinite(timestamp)) return null;
  const action: ChildActivityEntry['action'] =
    raw.action || (raw.status === 'blocked' ? 'blocked_attempt' : 'view_opened');
  const viewId = raw.viewId || raw.view;
  const durationMins = raw.durationMins ?? (raw.durationSec ? Math.round(raw.durationSec / 6) / 10 : undefined);
  const flaggedReason = raw.flaggedReason || (action === 'blocked_attempt' ? raw.detail : undefined);
  return {
    id: String(raw.id),
    timestamp,
    category: raw.category || 'other',
    action,
    title: String(raw.title || ''),
    // A blocked entry shows its reason once, not as both detail and reason.
    ...(raw.detail && raw.detail !== flaggedReason ? { detail: String(raw.detail) } : {}),
    ...(viewId ? { viewId: String(viewId) } : {}),
    ...(durationMins ? { durationMins } : {}),
    ...(flaggedReason ? { flaggedReason: String(flaggedReason) } : {}),
  };
}

/** Newest first, one per id (the first list to name an id wins), capped. */
export function mergeEntries(...lists: unknown[]): ChildActivityEntry[] {
  const byId = new Map<string, ChildActivityEntry>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const e = normalizeEntry(raw);
      if (e && !byId.has(e.id)) byId.set(e.id, e);
    }
  }
  return [...byId.values()].sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_LOG_ITEMS);
}

export function normalizeSummary(raw: any): ChildScreenTimeSummary | null {
  const dateKey = raw?.dateKey || raw?.date;
  if (!dateKey) return null;
  return {
    dateKey: String(dateKey),
    totalMins: Number(raw.totalMins || 0),
    byCategory: { ...(raw.byCategory || {}) },
    updatedAt: Number(raw.updatedAt || 0),
  };
}

/** The later day wins; on the same day, the larger total. */
export function newerSummary(a: ChildScreenTimeSummary | null, b: ChildScreenTimeSummary | null): ChildScreenTimeSummary | null {
  if (!a || !b) return a || b;
  if (a.dateKey !== b.dateKey) return a.dateKey > b.dateKey ? a : b;
  return b.totalMins > a.totalMins ? b : a;
}

export interface MigrationIO {
  /** Must THROW on any failure other than a missing doc, so a failed read is never read as empty. */
  get(path: string): Promise<Record<string, any> | null>;
  /** Writes only the named fields; a field whose value is undefined is deleted. */
  patch(path: string, data: Record<string, unknown>): Promise<boolean>;
}

export type MigrationResult = 'none' | 'would-move' | 'moved' | 'failed';

/** Moves one user's history. The public copy is removed only after the private copy reads back. Rerunnable. */
export async function migrateUserActivity(
  io: MigrationIO,
  uid: string,
  pub: Record<string, any>,
  apply: boolean,
): Promise<MigrationResult> {
  const present = LEGACY_PUBLIC_FIELDS.filter(k => pub[k] !== undefined);
  if (!present.length) return 'none';
  if (!apply) return 'would-move';

  const base = `users/${uid}/${CHILD_ACTIVITY_COLLECTION}`;
  const logPath = `${base}/${ACTIVITY_LOG_DOC}`;
  const timePath = `${base}/${SCREEN_TIME_DOC}`;

  if (Array.isArray(pub.childActivityLog) && pub.childActivityLog.length) {
    const current = await io.get(logPath);
    const entries = mergeEntries(current?.entries, pub.childActivityLog);
    if (!(await io.patch(logPath, { entries, updatedAt: Date.now() }))) return 'failed';
    const back = await io.get(logPath);
    if ((back?.entries?.length || 0) < entries.length) return 'failed';
  }
  const legacyTime = normalizeSummary(pub.screenTimeSummary);
  if (legacyTime) {
    const next = newerSummary(normalizeSummary(await io.get(timePath)), legacyTime)!;
    if (!(await io.patch(timePath, { ...next }))) return 'failed';
    if (!normalizeSummary(await io.get(timePath))) return 'failed';
  }
  const stripped = await io.patch(`users/${uid}`, Object.fromEntries(present.map(k => [k, undefined])));
  return stripped ? 'moved' : 'failed';
}

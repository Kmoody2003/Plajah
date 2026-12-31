/**
 * firstWeekApi — the client side of routes/firstWeek.ts.
 *
 * Progress is stored on the account (so the checklist is the same on every device) and the
 * completion bonus is paid by the server only. The device copy in services/firstWeekQuests.ts is
 * just for instant feedback before the server answers.
 */
import { auth } from './firebase';
import { markQuest, isClientReportedQuest, type QuestId } from './firstWeekQuests';

export interface FirstWeekServerState {
  marks: Partial<Record<QuestId, number>>;
  verified: { follow: boolean; club: boolean; post: boolean };
  rewarded: boolean;
  rewardPoints: number;
}

async function call(path: string, init: RequestInit = {}): Promise<any> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) throw new Error('signed out');
  const token = await user.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e: any = new Error(data.error || `HTTP ${res.status}`); e.status = res.status; e.data = data; throw e; }
  return data;
}

export const fetchFirstWeek = (): Promise<FirstWeekServerState> => call('/api/first-week');

/** Report a browser-only quest to the account (no-op for server-verified ones). */
export const reportQuest = (quest: QuestId): Promise<unknown> =>
  isClientReportedQuest(quest) ? call('/api/first-week/mark', { method: 'POST', body: JSON.stringify({ quest }) }) : Promise.resolve();

export const claimFirstWeek = (): Promise<{ rewarded: boolean; points?: number; alreadyClaimed?: boolean }> =>
  call('/api/first-week/claim', { method: 'POST' });

/**
 * Mark a quest: instantly on this device, and on the account for the browser-only quests.
 * Server failures are swallowed — the device mark is re-sent the next time the checklist loads.
 */
export function recordQuest(quest: QuestId): void {
  const fresh = markQuest(quest);
  if (fresh && isClientReportedQuest(quest)) reportQuest(quest).catch(() => {});
}

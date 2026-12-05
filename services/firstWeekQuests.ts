/**
 * firstWeekQuests — the newcomer checklist on Plajah Social.
 *
 * Six small quests, each one teaching a part of the platform. Progress is kept on the ACCOUNT by
 * routes/firstWeek.ts (follow / club / post verified from server records; listen / watch / explore
 * reported by the browser via services/firstWeekApi.recordQuest). The device copy below is only for
 * instant feedback. The completion bonus is paid by the server, never from the client.
 * The pure functions here are covered by tests/firstWeekQuests.test.ts. Imported by the server too,
 * so keep it free of Firebase-client imports.
 */

export type QuestId = 'follow' | 'listen' | 'watch' | 'club' | 'post' | 'explore';

export interface QuestSpec { id: QuestId; label: string; hint: string }

export const FIRST_WEEK_QUESTS: readonly QuestSpec[] = [
  { id: 'follow', label: 'Follow 5 people', hint: 'Fills your feed' },
  { id: 'listen', label: 'Play a song on Chora', hint: 'Music from independent artists' },
  { id: 'watch', label: 'Tune in to a FAST channel', hint: 'Free, always-on TV' },
  { id: 'explore', label: 'Visit a home you picked', hint: 'Or browse them all in Explore' },
  { id: 'club', label: 'Join a club', hint: 'Chat and events with fans' },
  { id: 'post', label: 'Share your first post', hint: 'Say hi to Plajah' },
];

/**
 * Quests the SERVER verifies from its own records (follows, clubMemberships, posts) — a client can't
 * fake these by writing a flag. The rest happen only in the browser (playback, navigation), so the
 * client reports them to POST /api/first-week/mark and the server stores them on the account.
 */
export const SERVER_VERIFIED_QUESTS: readonly QuestId[] = ['follow', 'club', 'post'];
export const CLIENT_REPORTED_QUESTS: readonly QuestId[] = ['listen', 'watch', 'explore'];
export const isClientReportedQuest = (q: unknown): q is QuestId =>
  typeof q === 'string' && (CLIENT_REPORTED_QUESTS as readonly string[]).includes(q);

/** Server-side: every quest is done — verified facts for the server-checked ones, stored marks for the rest. */
export function allQuestsComplete(
  marks: Partial<Record<QuestId, number>>,
  verified: { follow: boolean; club: boolean; post: boolean },
): boolean {
  return verified.follow && verified.club && verified.post && CLIENT_REPORTED_QUESTS.every(q => !!marks[q]);
}

export const FIRST_WEEK_DAYS = 7;
export const FIRST_WEEK_REWARD_POINTS = 250;
export const FIRST_WEEK_KEY = 'plajah_first_week_v1';
export const FIRST_WEEK_EVENT = 'plajah:first-week';

export interface FirstWeekState { done: Partial<Record<QuestId, number>>; dismissed?: boolean }

/** Live facts that complete quests without a stored mark. */
export interface QuestFacts { followCount: number; clubCount: number }

export function questDone(id: QuestId, state: FirstWeekState, facts: QuestFacts): boolean {
  if (id === 'follow') return facts.followCount >= 5 || !!state.done.follow;
  if (id === 'club') return facts.clubCount > 0 || !!state.done.club;
  return !!state.done[id];
}

export function questProgress(state: FirstWeekState, facts: QuestFacts): { done: number; total: number; complete: boolean } {
  const done = FIRST_WEEK_QUESTS.filter(q => questDone(q.id, state, facts)).length;
  return { done, total: FIRST_WEEK_QUESTS.length, complete: done === FIRST_WEEK_QUESTS.length };
}

/** Within the member's first week. No start time known → not a newcomer (hide). */
export function inFirstWeek(startedAt: number | undefined, now: number): boolean {
  return startedAt != null && now >= startedAt && now - startedAt < FIRST_WEEK_DAYS * 86_400_000;
}

/** Which quest a navigation completes. `pickedHomes` are the onboarding picks' AppViews. */
export function questForView(view: string, pickedHomes: readonly string[]): QuestId | null {
  if (view === 'LIVE_HUB' || view === 'LIVE_TV') return 'watch';
  if (view === 'DASHBOARD' || pickedHomes.includes(view)) return 'explore';
  return null;
}

// ─── Device storage ───────────────────────────────────────────────────────────

export function readFirstWeek(): FirstWeekState {
  try {
    const v = JSON.parse(localStorage.getItem(FIRST_WEEK_KEY) || 'null');
    if (v && typeof v === 'object' && v.done && typeof v.done === 'object') return { done: v.done, dismissed: !!v.dismissed };
  } catch { /* fall through */ }
  return { done: {} };
}

function writeFirstWeek(s: FirstWeekState) {
  try { localStorage.setItem(FIRST_WEEK_KEY, JSON.stringify(s)); } catch { /* non-fatal */ }
  try { window.dispatchEvent(new CustomEvent(FIRST_WEEK_EVENT)); } catch { /* non-browser */ }
}

/** Mark a quest done on this device (idempotent). Returns true only the first time. */
export function markQuest(id: QuestId, now = Date.now()): boolean {
  const s = readFirstWeek();
  if (s.done[id]) return false;
  writeFirstWeek({ ...s, done: { ...s.done, [id]: now } });
  return true;
}

/** Fold the account's marks into the device copy (so another device's progress shows here). */
export function mergeServerMarks(marks: Partial<Record<QuestId, number>>): void {
  const s = readFirstWeek();
  const missing = Object.entries(marks).filter(([k, v]) => v && !s.done[k as QuestId]);
  if (!missing.length) return;
  writeFirstWeek({ ...s, done: { ...s.done, ...Object.fromEntries(missing) } });
}

export function dismissFirstWeek(): void {
  writeFirstWeek({ ...readFirstWeek(), dismissed: true });
}

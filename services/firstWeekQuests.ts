/**
 * firstWeekQuests — the newcomer checklist on Plajah Social.
 *
 * Six small quests, each one teaching a part of the platform. Some are derived live (follows, clubs);
 * the rest are marked on this device when the member does the thing (App.tsx marks `listen` when
 * playback starts and `watch`/`explore` on navigation; FeedView marks `post` after publishing).
 * The pure functions here are covered by tests/firstWeekQuests.test.ts.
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

/** Mark a quest done (idempotent; only writes the first time). */
export function markQuest(id: QuestId, now = Date.now()): void {
  const s = readFirstWeek();
  if (s.done[id]) return;
  writeFirstWeek({ ...s, done: { ...s.done, [id]: now } });
}

export function dismissFirstWeek(): void {
  writeFirstWeek({ ...readFirstWeek(), dismissed: true });
}

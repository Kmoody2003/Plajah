/**
 * onboardingPicks — what a new member said they're into on the first onboarding page.
 *
 * Kept on the device so later surfaces (feed cards from other homes, pinned nav homes,
 * the first-week checklist) can lean toward those homes without another network read.
 * The matching interests are also saved to the profile (publicInterests) by the
 * follow step, which is what people suggestions rank on.
 */

export const ONBOARDING_PICKS_KEY = 'plajah_onboarding_picks_v1';

export interface OnboardingPicks {
  /** Pick keys, e.g. ['music', 'books']. */
  picks: string[];
  /** AppView ids of the homes those picks map to, e.g. ['MUSIC', 'BOOKS']. */
  homes: string[];
  /** Epoch ms when saved. */
  at: number;
}

export function saveOnboardingPicks(picks: string[], homes: string[]): void {
  try {
    const value: OnboardingPicks = { picks, homes, at: Date.now() };
    localStorage.setItem(ONBOARDING_PICKS_KEY, JSON.stringify(value));
  } catch { /* storage unavailable — non-fatal */ }
}

export function readOnboardingPicks(): OnboardingPicks | null {
  try {
    const raw = localStorage.getItem(ONBOARDING_PICKS_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || !Array.isArray(v.picks) || !Array.isArray(v.homes)) return null;
    return { picks: v.picks.map(String), homes: v.homes.map(String), at: Number(v.at) || 0 };
  } catch {
    return null;
  }
}

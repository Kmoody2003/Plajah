// Ranks and Dedication — pure. A rank is earned per game from its Elo rating (services/gamerNet/rating.ts),
// but only after PLACEMENT_GAMES rated games, and it goes "inactive" after INACTIVE_DAYS without a rated game
// in that game. Dedication is one cross-game number (0–100) that rewards showing up consistently rather than
// grinding: rated games in the last 30 days, distinct days active, and the current run of consecutive days.
//
//   tier          rating
//   Bronze        < 1150
//   Silver        1150 – 1299
//   Gold          1300 – 1449
//   Platinum      1450 – 1599
//   Diamond       1600 – 1799
//   Grandmaster   ≥ 1800
//
//   dedication = 30 · min(games30 / 40, 1)      volume, capped so grinding stops paying early
//              + 45 · min(days30 / 20, 1)       consistency: distinct UTC days with a rated game
//              + 25 · min(dayStreak / 7, 1)     a current daily run (today or yesterday counts as unbroken)

import type { GameStats, GamerFold } from '../score';

export const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Grandmaster'] as const;
export type Tier = typeof TIERS[number];
/** Lowest rating for each tier (same order as TIERS). */
export const TIER_FLOOR: Readonly<Record<Tier, number>> = { Bronze: 0, Silver: 1150, Gold: 1300, Platinum: 1450, Diamond: 1600, Grandmaster: 1800 };
export const PLACEMENT_GAMES = 10;
export const INACTIVE_DAYS = 30;
export const DEDICATION_WINDOW_DAYS = 30;
const DAY = 86_400_000;

export const isTier = (v: unknown): v is Tier => typeof v === 'string' && (TIERS as readonly string[]).includes(v);
export const tierIndex = (t: Tier) => TIERS.indexOf(t);

export function tierFor(rating: number): Tier {
  let out: Tier = 'Bronze';
  for (const t of TIERS) if (rating >= TIER_FLOOR[t]) out = t;
  return out;
}

export type RankStatus = 'placement' | 'active' | 'inactive';
export interface Rank {
  game: string;
  status: RankStatus;
  /** The tier the rating maps to. Held (counts for ladders and gates) only while status is 'active'. */
  tier: Tier | null;
  rating: number;
  rated: number;
  /** Rated games still needed before a rank is held (placement only). */
  placementLeft: number;
  lastAt: number;
  /** When an active rank turns inactive without another rated game. */
  decaysAt: number;
}

export function rankFor(game: string, g: GameStats | undefined, now: number): Rank {
  const rating = g?.rating ?? 1200, rated = g?.rated ?? 0, lastAt = g?.lastAt ?? 0;
  if (rated < PLACEMENT_GAMES) return { game, status: 'placement', tier: null, rating, rated, placementLeft: PLACEMENT_GAMES - rated, lastAt, decaysAt: 0 };
  const decaysAt = lastAt + INACTIVE_DAYS * DAY;
  // A profile folded before lastAt existed has no timestamp: inactive until its next rated game.
  const status: RankStatus = lastAt > 0 && now < decaysAt ? 'active' : 'inactive';
  return { game, status, tier: tierFor(rating), rating, rated, placementLeft: 0, lastAt, decaysAt: lastAt ? decaysAt : 0 };
}

/** The tier a player holds right now in a game, or null (placement or inactive). */
export const heldTier = (r: Rank): Tier | null => (r.status === 'active' ? r.tier : null);

export const meetsTier = (r: Rank, min: Tier | undefined): boolean => {
  if (!min) return true;
  const held = heldTier(r);
  return !!held && tierIndex(held) >= tierIndex(min);
};

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);

export interface Dedication { score: number; games30: number; days30: number; dayStreak: number }

/** Dedication from the fold's per-day activity (UTC day → rated games). */
export function dedicationOf(activity: Record<string, number> | undefined, now: number): Dedication {
  const act = activity ?? {};
  let games30 = 0, days30 = 0;
  for (let i = 0; i < DEDICATION_WINDOW_DAYS; i++) {
    const n = Number(act[utcDay(now - i * DAY)]) || 0;
    if (n > 0) { games30 += n; days30++; }
  }
  // Current run: consecutive days ending today, or ending yesterday (today isn't over yet).
  const start = (Number(act[utcDay(now)]) || 0) > 0 ? 0 : 1;
  let dayStreak = 0;
  while ((Number(act[utcDay(now - (start + dayStreak) * DAY)]) || 0) > 0 && dayStreak < 365) dayStreak++;
  const score = Math.round(30 * Math.min(games30 / 40, 1) + 45 * Math.min(days30 / 20, 1) + 25 * Math.min(dayStreak / 7, 1));
  return { score, games30, days30, dayStreak };
}

/** Every game's rank plus Dedication for one folded profile. */
export function ranksOf(fold: GamerFold, now: number): { ranks: Rank[]; dedication: Dedication } {
  const ranks = Object.entries(fold.games ?? {}).map(([game, g]) => rankFor(game, g, now))
    .sort((a, b) => (b.status === 'active' ? 1 : 0) - (a.status === 'active' ? 1 : 0) || b.rating - a.rating);
  return { ranks, dedication: dedicationOf(fold.activity, now) };
}

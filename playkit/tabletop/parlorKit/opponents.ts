// Shared Blue Lantern regulars, per-game match records, challenges, and earned locker persistence.

export type RegularId = 'junie' | 'otis' | 'carmen' | 'deacon';

export interface ClubRegular {
  id: RegularId;
  name: string;
  shortName: string;
  level: string;
  about: string;
  /** 0.0 (beginner) to 1.0 (house pro) */
  skill: number;
  /** Error spread multiplier: higher = more human misses */
  errorSpread: number;
  /** Reaction time in seconds */
  reactionSec: number;
  /** Aggression / risk appetite (0..1) */
  nerve: number;
  portraitUrl: string;
  accent: string;
}

export const CLUB_REGULARS: readonly ClubRegular[] = [
  {
    id: 'junie',
    name: 'Junie Bell',
    shortName: 'Junie',
    level: 'Friendly',
    about: 'Warm, upbeat, plays fast and loose with big swings.',
    skill: 0.28,
    errorSpread: 1.0,
    reactionSec: 0.34,
    nerve: 0.35,
    portraitUrl: '/games/pool/faces/junie.webp',
    accent: '#e89b4a',
  },
  {
    id: 'otis',
    name: 'Otis Marsh',
    shortName: 'Otis',
    level: 'Steady',
    about: 'Patient club regular. Rarely rattles, takes the smart line.',
    skill: 0.54,
    errorSpread: 0.62,
    reactionSec: 0.24,
    nerve: 0.52,
    portraitUrl: '/games/pool/faces/otis.webp',
    accent: '#6fb38a',
  },
  {
    id: 'carmen',
    name: 'Carmen Vale',
    shortName: 'Carmen',
    level: 'Sharp',
    about: 'Loves bold angles, heavy spin, and pressure shots.',
    skill: 0.78,
    errorSpread: 0.34,
    reactionSec: 0.16,
    nerve: 0.84,
    portraitUrl: '/games/pool/faces/carmen.webp',
    accent: '#e05b73',
  },
  {
    id: 'deacon',
    name: 'Deacon Price',
    shortName: 'Deacon',
    level: 'House pro',
    about: 'Ice-cold accuracy. Reads two plays ahead and punishes mistakes.',
    skill: 0.94,
    errorSpread: 0.14,
    reactionSec: 0.10,
    nerve: 0.76,
    portraitUrl: '/games/pool/faces/deacon.webp',
    accent: '#f2c94c',
  },
];

export const regularById = (id: string): ClubRegular =>
  CLUB_REGULARS.find((r) => r.id === id) ?? CLUB_REGULARS[0];

export interface LockerItem {
  id: string;
  kind: string;
  name: string;
  about: string;
  swatchColor: string;
  swatchAccent?: string;
  /** Unlock requirement description; omit or empty for starter item */
  needText?: string;
  unlockedBy: (p: ParlorProgress) => boolean;
}

export interface ChallengeSpec {
  id: string;
  title: string;
  goal: string;
  tip: string;
}

export interface ParlorProgress {
  wins: Record<string, number>;
  losses: Record<string, number>;
  played: number;
  bestScore: number;
  stars: Record<string, 0 | 1 | 2 | 3>;
  worn: Record<string, string>;
}

const emptyProgress = (): ParlorProgress => ({
  wins: {},
  losses: {},
  played: 0,
  bestScore: 0,
  stars: {},
  worn: {},
});

export function loadProgress(gameKey: string): ParlorProgress {
  try {
    const raw = localStorage.getItem(`plajah.${gameKey}.progress.v1`);
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw) as Partial<ParlorProgress>;
    return {
      wins: parsed.wins ?? {},
      losses: parsed.losses ?? {},
      played: Number(parsed.played) || 0,
      bestScore: Number(parsed.bestScore) || 0,
      stars: parsed.stars ?? {},
      worn: parsed.worn ?? {},
    };
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(gameKey: string, p: ParlorProgress): void {
  try {
    localStorage.setItem(`plajah.${gameKey}.progress.v1`, JSON.stringify(p));
  } catch {
    /* private window */
  }
}

export function recordResult(
  gameKey: string,
  foeId: string | null,
  won: boolean,
  score = 0,
): ParlorProgress {
  const p = loadProgress(gameKey);
  p.played += 1;
  if (score > p.bestScore) p.bestScore = score;
  if (foeId) {
    if (won) p.wins[foeId] = (p.wins[foeId] ?? 0) + 1;
    else p.losses[foeId] = (p.losses[foeId] ?? 0) + 1;
  }
  saveProgress(gameKey, p);
  return p;
}

export function recordChallengeStars(
  gameKey: string,
  challengeId: string,
  stars: 0 | 1 | 2 | 3,
): ParlorProgress {
  const p = loadProgress(gameKey);
  const prev = p.stars[challengeId] ?? 0;
  if (stars > prev) p.stars[challengeId] = stars;
  saveProgress(gameKey, p);
  return p;
}

export function totalStars(p: ParlorProgress): number {
  return Object.values(p.stars).reduce<number>((a, b) => a + b, 0);
}

export function totalWins(p: ParlorProgress): number {
  return Object.values(p.wins).reduce<number>((a, b) => a + b, 0);
}

export function equipLockerItem(gameKey: string, kind: string, itemId: string): ParlorProgress {
  const p = loadProgress(gameKey);
  p.worn[kind] = itemId;
  saveProgress(gameKey, p);
  return p;
}

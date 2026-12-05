/**
 * watchTabCore — pure helpers for the Watch tab on Plajah Social (components/feed/WatchTab.tsx).
 * Covered by tests/watchTab.test.ts.
 */

/** Same genre list Plajah Cinema uses to pull films out of the shared `videos` collection. */
export const CINEMA_GENRES = ['Movie', 'Short Film', 'TV Series', 'Short', 'Teaser', 'Trailer', 'Feature Film'];

export interface WatchableVideo {
  id: string; title?: string; genre?: string; subType?: string;
  thumbnailUrl?: string; coverImageUrl?: string; duration?: number;
}

export function isCinemaVideo(v: WatchableVideo): boolean {
  return (!!v.genre && CINEMA_GENRES.includes(v.genre)) || v.subType === 'MOVIE' || v.subType === 'TV_SERIES';
}

/** Split one video list into Cinema titles and Reello videos; drops untitled or image-less items. */
export function splitWatchable<V extends WatchableVideo>(videos: readonly V[], max = 12): { cinema: V[]; reello: V[] } {
  const usable = videos.filter(v => !!v.title && !!(v.thumbnailUrl || v.coverImageUrl));
  return {
    cinema: usable.filter(isCinemaVideo).slice(0, max),
    reello: usable.filter(v => !isCinemaVideo(v)).slice(0, max),
  };
}

/** 0..100 progress for a resume bar. */
export function resumePct(positionSec: number, durationSec: number): number {
  if (!(durationSec > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((positionSec / durationSec) * 100)));
}

/** "1:02:03" / "4:05" for a duration badge; '' when unknown. */
export function fmtDuration(sec?: number): string {
  if (!sec || !isFinite(sec) || sec <= 0) return '';
  const s = Math.floor(sec % 60), m = Math.floor((sec / 60) % 60), h = Math.floor(sec / 3600);
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

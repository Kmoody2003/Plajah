// services/watchPosition.ts — the rules for "how far did they get", with no I/O so every player and test shares them.

/** Past this share of the running time a title counts as watched. */
export const COMPLETE_RATIO = 0.92;
/** Save at most this often during playback (pause, end and close always save). */
export const SAVE_EVERY_MS = 5000;

export interface PositionFields {
  positionSec: number;
  durationSec: number;
  /** Opened in someone else's embedded player, which never tells us where the viewer is. */
  positionUnknown?: boolean;
}

/** A position worth saving: real numbers read from a player that has actually started. */
export function isRealPosition(positionSec: number, durationSec: number): boolean {
  return Number.isFinite(positionSec) && Number.isFinite(durationSec) && positionSec > 0 && durationSec > 0;
}

/** Where to start: the saved position, or 0 for "from the beginning" (barely started, or in the last seconds). */
export function resumeTarget(savedSec: number, durationSec: number): number {
  if (!(savedSec > 5) || !(durationSec > 0) || !Number.isFinite(durationSec)) return 0;
  return savedSec < durationSec - 15 ? savedSec : 0;
}

/** Until 2026-12-27 Cinema wrote exactly 60 s of 5400 s for every film it opened. That was never measured, so
 *  such an entry is read back as "opened, position unknown" instead of resuming one minute in. */
export function withoutInventedPosition<T extends PositionFields>(e: T): T {
  return e.positionSec === 60 && e.durationSec === 5400 ? { ...e, positionSec: 0, durationSec: 0, positionUnknown: true } : e;
}

/** Belongs in Continue Watching: started and not finished, or opened where the position can't be known. */
export function isInProgress(e: PositionFields & { completed?: boolean }): boolean {
  return !e.completed && (e.positionSec > 5 || !!e.positionUnknown);
}

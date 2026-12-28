// The broadcast intro's clock: which shot is on air, and when the show hands off to the race. Pure, so the timing rules are tested on their own.
//
// The show has two halves:
//  - the FLEXIBLE half (open, track, lineup, hero, then filler shots): it runs while the race loads. It is at least `minSec` long, and it ends at
//    `capSec` whatever happens. The story shots (open, track, lineup, hero: the circuit, the field and the player's car) always play in full, however
//    early the race is ready; once they are done and the race is ready (and minSec has passed), a filler shot cuts to the hand-off at its end, or
//    straight away when it has already been on air for `minShotSec`.
//  - the HAND-OFF (garage -> sky -> clouds): always played in full. The clouds beat holds, fully clouded over, until the race is ready
//    (at most `cloudHoldCapSec`), so a slow load never shows half-built scenery. Then the timeline is done and the drone fly-in drops out of the clouds.
// Skipping (only after the player has seen the intro once) jumps to the hand-off; the hand-off itself is never skipped.

import type { IntroBeat } from './introScript';

export interface IntroTiming {
  minSec: number;
  capSec: number;
  minShotSec: number;
  garageSec: number;
  skySec: number;
  cloudMinSec: number;
  cloudHoldCapSec: number;
  /** nominal length of each flexible beat */
  open: number; track: number; lineup: number; hero: number; filler: number;
  /** with a course film (courseFilm.ts): open and track play over it, then beats of this length until the live shots are set, at most `scenicCapSec` into the show */
  scenic?: number; scenicCapSec?: number;
}

export const DEFAULT_TIMING: IntroTiming = {
  minSec: 9, capSec: 32, minShotSec: 1.6,
  garageSec: 3.8, skySec: 1.7, cloudMinSec: 0.9, cloudHoldCapSec: 20,
  open: 4.6, track: 4.4, lineup: 7, hero: 4.6, filler: 4.2,
};

/** the lineup shot walks the grid: about a second per car, between 6 and 12 s */
export function lineupSec(cars: number): number { return Math.max(6, Math.min(12, 1.0 * cars + 1.5)); }

export type IntroPhase = 'flex' | 'handoff' | 'done';

export interface IntroState {
  phase: IntroPhase;
  beat: IntroBeat;
  /** seconds the current beat has been on air */
  beatT: number;
  /** its nominal length (clouds: the minimum) */
  beatDur: number;
  /** 0..1 through the nominal length (clamped) */
  beatU: number;
  /** filler shots shown so far: picks the next filler angle */
  fillerIndex: number;
  /** film beats after the course's own, so far: picks the next line */
  scenicIndex: number;
  /** total seconds since the intro began */
  elapsed: number;
  /** true on the frame a new beat starts */
  changed: boolean;
  skipped: boolean;
}

const FLEX: IntroBeat[] = ['open', 'track', 'lineup', 'hero'];

export class IntroTimeline {
  private s: IntroState;
  private flexI = 0;
  private filmed = 0;
  constructor(private tm: IntroTiming = DEFAULT_TIMING, readonly skippable = false) {
    this.s = { phase: 'flex', beat: 'open', beatT: 0, beatDur: tm.open, beatU: 0, fillerIndex: 0, scenicIndex: 0, elapsed: 0, changed: true, skipped: false };
  }
  get state(): Readonly<IntroState> { return this.s; }

  private dur(b: IntroBeat): number {
    const t = this.tm;
    return b === 'open' ? t.open : b === 'track' ? t.track : b === 'lineup' ? t.lineup : b === 'hero' ? t.hero : b === 'filler' ? t.filler
      : b === 'scenic' ? t.scenic ?? 5 : b === 'garage' ? t.garageSec : b === 'sky' ? t.skySec : t.cloudMinSec;
  }
  private go(b: IntroBeat, phase: IntroPhase = this.s.phase): void {
    if (b === 'filler' && this.s.beat === 'filler') this.s.fillerIndex++;
    if (b === 'scenic' && this.s.beat === 'scenic') this.s.scenicIndex++;
    this.s.beat = b; this.s.phase = phase; this.s.beatT = 0; this.s.beatDur = this.dur(b); this.s.beatU = 0; this.s.changed = true;
  }

  /** no film after all */
  noFilm(): void { this.tm = { ...this.tm, scenic: undefined }; }
  /** skip to the hand-off; ignored unless skippable, and once the hand-off has started */
  skip(): boolean {
    if (!this.skippable || this.s.phase !== 'flex') return false;
    this.s.skipped = true;
    this.go('garage', 'handoff');
    return true;
  }

  /** `set`: the live shots can be filmed; only a show with a course film waits for it */
  step(dt: number, ready: boolean, set = true): Readonly<IntroState> {
    const s = this.s, tm = this.tm;
    s.changed = false;
    if (s.phase === 'done') return s;
    s.elapsed += dt; s.beatT += dt;
    s.beatU = Math.min(1, s.beatT / Math.max(1e-6, s.beatDur));
    if (s.phase === 'flex') {
      const shotOver = s.beatT >= s.beatDur;
      if (tm.scenic && s.beat === 'scenic') this.filmed += dt;
      if (s.elapsed - this.filmed >= tm.capSec) { this.go('garage', 'handoff'); return s; }
      const storyDone = this.flexI >= FLEX.length - 1 && (this.flexI >= FLEX.length || shotOver);   // past the hero shot, or at its end
      if (ready && s.elapsed >= tm.minSec && storyDone && (shotOver || s.beatT >= tm.minShotSec)) { this.go('garage', 'handoff'); return s; }
      if (shotOver) {
        if (tm.scenic && !set && (s.beat === 'track' || s.beat === 'scenic') && s.elapsed < (tm.scenicCapSec ?? 40)) { this.go('scenic'); return s; }
        this.flexI++;
        this.go(this.flexI < FLEX.length ? FLEX[this.flexI] : 'filler');
      }
      return s;
    }
    // hand-off
    if (s.beat === 'garage' && s.beatT >= s.beatDur) this.go('sky');
    else if (s.beat === 'sky' && s.beatT >= s.beatDur) this.go('clouds');
    else if (s.beat === 'clouds' && s.beatT >= s.beatDur && (ready || s.beatT >= tm.cloudHoldCapSec)) { s.phase = 'done'; s.changed = true; }
    return s;
  }
}

// ---------- seen / skippable ----------
const SEEN_KEY = 'apex.intro.seen';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** has the player watched this format's intro through once? (after that it can be skipped) */
export function introSeen(format: string, store: Store | null): boolean {
  try { return (JSON.parse(store?.getItem(SEEN_KEY) ?? '{}') as Record<string, number>)[format] > 0; } catch { return false; }
}
export function markIntroSeen(format: string, store: Store | null): void {
  try {
    const m = JSON.parse(store?.getItem(SEEN_KEY) ?? '{}') as Record<string, number>;
    m[format] = (m[format] ?? 0) + 1;
    store?.setItem(SEEN_KEY, JSON.stringify(m));
  } catch { /* storage blocked: the intro just stays unskippable */ }
}

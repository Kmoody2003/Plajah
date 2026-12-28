// playkit/render/workPace.ts
// How much of each frame a game's background work may take, all of it together: shader builds, world building, merging. Each worker used to keep its own limit, so four of
// them at "a third of the frame" each made a frame that was nearly all work. They share one allowance here, and it follows the player: small while keys, mouse or stick
// are in use, so a menu answers at once; larger while nobody is touching anything; none of it matters while something covers the screen.
export interface PaceLimits { /** ms a frame while the player is using the menu */ active: number; /** ms a frame when nothing has been touched for a while */ idle: number; /** how long a touch counts, ms */ holdMs: number }
export const MENU_PACE: PaceLimits = { active: 6, idle: 16, holdMs: 900 };
export class WorkPace {
  /** ms the work may take in this frame */
  limit = Infinity;
  private used = 0; private frameNo = 0; private denied = new Map<string, { frame: number; times: number }>(); private touchedAt = -Infinity;
  /** the player did something */
  touch(now: number): void { this.touchedAt = now; }
  busy(now: number, holdMs = MENU_PACE.holdMs): boolean { return now - this.touchedAt < holdMs; }
  /** a new frame begins. `covered`: nothing behind the curtain can be seen, so nothing is held back */
  frame(now: number, covered: boolean, limits: PaceLimits = MENU_PACE): number { this.used = 0; this.frameNo++; return (this.limit = covered ? Infinity : this.busy(now, limits.holdMs) ? limits.active : limits.idle); }
  spent(ms: number): void { this.used += ms; }
  /** may this worker take its next step in this frame? While there is allowance left, yes. Each worker's smallest step can be longer than the whole allowance (a car's panel, a
   *  shader's stage), and four of them each taking one a frame made frames of a tenth of a second: so they take turns. One that has stood aside for `patience` frames goes next. */
  may(who: string, patience = 3): boolean {
    if (!this.over) { this.denied.delete(who); return true; }
    const d = this.denied.get(who); if (!d) { this.denied.set(who, { frame: this.frameNo, times: 0 }); return false; }
    if (d.frame !== this.frameNo) { d.frame = this.frameNo; d.times++; }
    if (d.times < patience || this.jumped === this.frameNo) return false;
    this.jumped = this.frameNo; this.denied.delete(who); return true;                 // (one such a frame)
  }
  private jumped = -1;
  get left(): number { return this.limit - this.used; }
  get over(): boolean { return this.used >= this.limit; }
}

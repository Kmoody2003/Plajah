// playkit/render/workPace.ts
// How much of each frame a game's background work may take, all of it together: shader builds, world building, merging. Each worker used to keep its own limit, so four of
// them at "a third of the frame" each made a frame that was nearly all work. They share one allowance here, and it follows the player: small while keys, mouse or stick
// are in use, so a menu answers at once; larger while nobody is touching anything; none of it matters while something covers the screen.
export interface PaceLimits { /** ms a frame while the player is using the menu */ active: number; /** ms a frame when nothing has been touched for a while */ idle: number; /** how long a touch counts, ms */ holdMs: number }
export const MENU_PACE: PaceLimits = { active: 5, idle: 9, holdMs: 900 };
export class WorkPace {
  /** ms the work may take in this frame */
  limit = Infinity;
  private used = 0; private frameNo = 0; private denied = new Map<string, { frame: number; times: number }>(); private touchedAt = -Infinity;
  private urgentAt = -Infinity; private emaFrameMs = 16.67; private targetFrameMs = 16.67;
  /** the player did something */
  touch(now: number): void { this.touchedAt = now; }
  /** Record live gameplay/menu input from controller, keyboard, mouse, touch, or TV remote.
   *  `urgency: 'high'` (steering, braking, throttle, action press) immediately slashes background work budgets when frames are tight. */
  noteInput(now: number, urgency: 'normal' | 'high' = 'normal'): void {
    this.touchedAt = now;
    if (urgency === 'high') this.urgentAt = now;
  }
  /** Feed recent frame duration vs. device target (16.67 ms @ 60 FPS, 33.33 ms @ 30 FPS) so background builders yield BEFORE frame rate or input latency degrades. */
  noteFrameTime(frameMs: number, targetMs = 16.67): void {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) return;
    this.targetFrameMs = Math.max(8, targetMs);
    this.emaFrameMs = this.emaFrameMs * 0.85 + frameMs * 0.15;
  }
  /** True when smoothed frame time exceeds device budget by > 15% (responsiveness-first yield threshold). */
  get underPressure(): boolean { return this.emaFrameMs > this.targetFrameMs * 1.15; }
  /** True while high-urgency steering/braking/action input is active within `holdMs`. */
  isInputUrgent(now: number, holdMs = 240): boolean { return now - this.urgentAt < holdMs; }
  busy(now: number, holdMs = MENU_PACE.holdMs): boolean { return now - this.touchedAt < holdMs; }
  /** a new frame begins. `covered`: nothing behind the curtain can be seen, so nothing is held back.
   *  `enforcePressure`: set true during live gameplay so frame-pressure + urgent steering/action input immediately yields background builds without slowing menus or loading screens. */
  frame(now: number, covered: boolean, limits: PaceLimits = MENU_PACE, enforcePressure = false): number {
    this.used = 0; this.frameNo++;
    if (covered) return (this.limit = Infinity);
    let allow = this.busy(now, limits.holdMs) ? limits.active : limits.idle;
    if (enforcePressure) {
      const urgent = this.isInputUrgent(now);
      if (this.underPressure) {
        allow = Math.min(allow, urgent ? 0.8 : 1.8);
      } else if (urgent && this.emaFrameMs > this.targetFrameMs * 1.02) {
        allow = Math.min(allow, 2.5);
      }
    }
    return (this.limit = allow);
  }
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
  get usedMs(): number { return this.used; }
  get frameCount(): number { return this.frameNo; }
  get left(): number { return this.limit - this.used; }
  get over(): boolean { return this.used >= this.limit; }
}

type Timer = typeof setTimeout; type Clear = typeof clearTimeout;
export interface TimerHost { setTimeout: Timer; clearTimeout: Clear }
/** Work that is cut into slices goes on "in a moment" (setTimeout 0), and every builder that did so ran whenever its moment came: with a dozen of them a menu frame carried 38 ms of
 *  building whatever the allowance said (Apex, 2026-12-30). While the pace has a limit, timers that short wait in one line here and go on from the same allowance; the first in line
 *  always gets its turn within `patience` frames. Longer timers, and every timer while nothing is held back, are left alone. */
export class TimerLine {
  private quiet = -1;
  private line: { id: unknown; run: () => void; frame: number }[] = []; private going = false; private set: Timer; private clear: Clear;
  readonly stats = { ran: 0, most: 0 };
  constructor(private pace: WorkPace, private host: TimerHost = globalThis as unknown as TimerHost, private now: () => number = () => performance.now(), private patience = 2, private short = 4) {
    this.set = host.setTimeout; this.clear = host.clearTimeout; const set = this.set, clear = this.clear;
    host.setTimeout = ((fn: unknown, ms?: number, ...args: unknown[]) => {
      if (typeof fn !== 'function' || (ms ?? 0) > this.short || this.pace.limit === Infinity) return set.call(host, fn as () => void, ms, ...args);
      const id: unknown = set.call(host, () => { this.line.push({ id, run: () => (fn as (...a: unknown[]) => void)(...args), frame: this.pace.frameCount }); this.stats.most = Math.max(this.stats.most, this.line.length); this.next(); }, ms);
      return id;
    }) as unknown as Timer;
    host.clearTimeout = ((id: unknown) => { const i = id === undefined || id === null ? -1 : this.line.findIndex((t) => t.id === id); if (i >= 0) this.line.splice(i, 1); clear.call(host, id as number); }) as Clear;
  }
  /** once a frame, after the pace's own: the line moves on */
  frame(): void { this.next(); }
  get waiting(): number { return this.line.length; }
  remove(): void { this.host.setTimeout = this.set; this.host.clearTimeout = this.clear; while (this.line.length) this.set.call(this.host, this.line.shift()!.run, 0); }
  private nudge = false;
  private next(late = false): void {
    if (this.going || !this.line.length) return;
    const p = this.pace;
    if (!late && p.over && p.frameCount - this.line[0].frame < this.patience) {                                    // the next frame asks again; a window in the background draws none, so a slow clock does too
      if (!this.nudge) { this.nudge = true; this.set.call(this.host, () => { this.nudge = false; this.next(this.pace.frameCount === p.frameCount && this.line.length > 0 && this.quiet === p.frameCount); this.quiet = p.frameCount; }, 250); }
      return;
    }
    this.going = true; const t = this.line.shift()!, at = p.frameCount, used = p.usedMs, t0 = this.now();
    for (const w of this.line) if (p.over) w.frame = at;                                                            // one that jumps the allowance is the only one of its frame
    // what it goes on to do runs when it returns (it wakes a promise), so its time is counted in a turn of its own
    this.set.call(this.host, () => { this.going = false; if (p.frameCount === at) p.spent(Math.max(0, this.now() - t0 - (p.usedMs - used))); this.next(); }, 0);
    this.stats.ran++; t.run();
  }
}

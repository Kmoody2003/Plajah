// Controller rumble from the road: what each tyre is rolling over, felt through the pad.
// - loose surfaces (gravel, grass, sand) hum on the light motor, more with speed
// - a step under a tyre (kerb, pothole, kerb edge, joint) is a short thump; the size of the step sets the strength
// - a rail level crossing is a run of clunks: each axle hits each rail (gauge apart), front axle then rear
// - landing after a jump is one hard hit
// Pure logic: region.ts feeds it each wheel's height and surface every frame and plays what it returns.

export type HapticSurface = 'asphalt' | 'gravel' | 'grass' | 'sand';
export interface WheelSample { y: number; surf: HapticSurface }
export interface Rumble { strong: number; weak: number; ms: number }

const RAIL_GAUGE = 1.435;     // m between the rails of one track
const WHEELBASE = 3.07;       // m, front to rear axle (the player's cars are all close to this)
const LOOSE: Record<HapticSurface, number> = { asphalt: 0, gravel: 0.32, grass: 0.16, sand: 0.22 };

export class RoadHaptics {
  /** 0..1.5, the player's Settings slider */
  intensity = 1;
  private prevY: number[] = [];
  private pulses: { at: number; strong: number; weak: number }[] = [];
  private t = 0;
  private wasOnCrossing = false;
  private wasAir = false;
  private nextSend = 0;

  /**
   * One frame. wheels: front-left, front-right, rear-left, rear-right. speed in m/s. onCrossing: the front axle is on a level crossing's deck.
   * Returns a rumble to play now, or null (nothing to feel, or still inside the send interval).
   */
  step(dt: number, wheels: WheelSample[], speed: number, airborne: boolean, onCrossing: boolean): Rumble | null {
    this.t += dt;
    const v = Math.abs(speed);
    let strong = 0, weak = 0;

    // landing
    if (this.wasAir && !airborne) { strong = Math.max(strong, Math.min(1, 0.35 + v / 60)); weak = Math.max(weak, 0.5); }
    this.wasAir = airborne;

    if (!airborne) {
      // steps under each tyre: a height change faster than the suspension would smooth out at this speed
      for (let i = 0; i < wheels.length; i++) {
        const y = wheels[i].y, py = this.prevY[i];
        this.prevY[i] = y;
        if (py === undefined || !Number.isFinite(py) || dt <= 0) continue;
        const step = Math.abs(y - py);
        if (step > 0.025 && step < 0.6 && v > 2) {                       // a 2.5 cm lip or more; bigger than 60 cm is a teleport, not a bump
          const k = Math.min(1, (step - 0.025) / 0.12) * Math.min(1, v / 14);
          if (i < 2) weak = Math.max(weak, 0.25 + 0.6 * k); else strong = Math.max(strong, 0.2 + 0.55 * k);
        }
      }
      // loose surface hum on the light motor
      let loose = 0;
      for (const w of wheels) loose += LOOSE[w.surf] ?? 0;
      loose /= Math.max(1, wheels.length);
      if (loose > 0 && v > 1.5) weak = Math.max(weak, loose * Math.min(1, 0.35 + v / 30));
      // rail crossing: schedule the clunks the moment the front axle reaches the deck
      if (onCrossing && !this.wasOnCrossing && v > 1) this.scheduleCrossing(v);
    } else {
      this.prevY.length = 0;
    }
    this.wasOnCrossing = onCrossing;

    // due crossing clunks
    if (this.pulses.length) {
      const due = this.pulses.filter((p) => p.at <= this.t);
      if (due.length) {
        this.pulses = this.pulses.filter((p) => p.at > this.t);
        for (const p of due) { strong = Math.max(strong, p.strong); weak = Math.max(weak, p.weak); }
        return this.out(strong, weak, 70, true);
      }
    }
    if (strong < 0.02 && weak < 0.02) return null;
    return this.out(strong, weak, strong > 0.3 ? 90 : 70, false);
  }

  /** two rails per axle, front then rear; the time between clunks follows the speed */
  scheduleCrossing(v: number): void {
    const hit = Math.min(1, 0.45 + v / 40);
    const gap = RAIL_GAUGE / v, axle = WHEELBASE / v;
    for (const [off, s, w] of [[0, hit * 0.7, hit], [gap, hit * 0.7, hit], [axle, hit, hit * 0.6], [axle + gap, hit, hit * 0.6]] as const) {
      this.pulses.push({ at: this.t + off, strong: s, weak: w });
    }
  }

  private out(strong: number, weak: number, ms: number, force: boolean): Rumble | null {
    // playEffect restarts the motors on every call: resend at most every 45 ms unless a timed clunk is due
    if (!force && this.t < this.nextSend) return null;
    this.nextSend = this.t + 0.045;
    const k = this.intensity;
    if (k <= 0) return null;
    return { strong: Math.min(1, strong * k), weak: Math.min(1, weak * k), ms };
  }
}

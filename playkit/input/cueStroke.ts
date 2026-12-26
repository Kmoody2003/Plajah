// playkit/input/cueStroke.ts
//
// Pull back, push through. One stroke for every game with a cue, a ball to roll or a puck to push: the hand's own speed
// at the moment it passes the start point is the power. Pure and clock-free: feed it positions and times.

export interface StrokeTuning {
  /** Furthest pull, metres of cue. */ reach: number;
  /** Top speed, m/s. */ top: number;
  /** Cue speed for each m/s of hand speed. */ gain: number;
}
export const CUE_STROKE: StrokeTuning = { reach: 0.32, top: 8.3, gain: 2.1 };

export class CueStroke {
  /** How far the cue is drawn back now, 0 to `reach`. */ pull = 0;
  /** Furthest it has been this stroke. */ deepest = 0;
  active = false;
  private raw = 0;
  private track: Array<{ t: number; at: number }> = [];
  constructor(readonly tune: StrokeTuning = CUE_STROKE) {}
  begin(t: number): void { this.active = true; this.raw = this.pull = this.deepest = 0; this.track = [{ t, at: 0 }]; }
  cancel(): void { this.active = false; this.raw = this.pull = this.deepest = 0; this.track = []; }

  /** Move by `by` metres (+ back, − forward) at time `t` ms. Returns the cue speed in m/s when the tip meets the ball. */
  move(by: number, t: number): number | null {
    if (!this.active) return null;
    const before = this.raw; this.raw = Math.min(this.tune.reach, this.raw + by); this.deepest = Math.max(this.deepest, this.raw);
    this.track.push({ t, at: this.raw }); while (this.track.length > 2 && t - this.track[0].t > 70) this.track.shift();
    if (this.raw > 0 || before <= 0) { if (this.raw < 0) this.raw = 0; this.pull = this.raw; return null; }
    if (this.deepest < 0.012) { this.raw = this.pull = 0; return null; } // a twitch, not a stroke
    // speed over the forward part of the last few hundredths of a second
    let from = this.track.length - 1; while (from > 0 && this.track[from - 1].at >= this.track[from].at) from--;
    const a = this.track[from], b = this.track[this.track.length - 1], hand = (a.at - b.at) / Math.max(4, b.t - a.t) * 1000, speed = this.limit(hand * this.tune.gain);
    this.cancel(); return speed;
  }
  /** A short pull cannot make a hard shot, however fast the push. */
  private limit(v: number): number { return Math.max(0.12, Math.min(v, this.tune.top, 0.7 + this.deepest * 30)); }
}

/** Sliders and held keys set the power instead: fine control at the soft end, where most shots are. */
export const powerToSpeed = (p: number, top = CUE_STROKE.top): number => { const q = Math.min(1, Math.max(0, p)); return 0.18 + (top - 0.18) * q * (0.22 + 0.78 * q); };
export const speedToPower = (v: number, top = CUE_STROKE.top): number => { const y = Math.max(0, (v - 0.18) / (top - 0.18)); return Math.min(1, (-0.22 + Math.sqrt(0.0484 + 3.12 * y)) / 1.56); };

/** The right stick as a cue: ease it back, flick it forward. */
export class StickStroke {
  pull = 0; private deepest = 0; private leftBackAt = 0;
  /** `y` is +1 fully back, −1 fully forward. Returns 0..1 power when it goes through. */
  feed(y: number, t: number): number | null {
    if (y > 0.12) { this.pull = y; this.deepest = Math.max(this.deepest, y); if (y > this.deepest * 0.8) this.leftBackAt = t; return null; }
    if (y < -0.25 && this.deepest > 0.15) { const quick = Math.min(1, 70 / Math.max(35, t - this.leftBackAt)), p = this.deepest * (0.35 + 0.65 * quick); this.reset(); return p; }
    if (this.deepest && t - this.leftBackAt > 450) this.reset(); // let it drift home: no shot
    this.pull = Math.max(0, y); return null;
  }
  reset(): void { this.pull = this.deepest = 0; }
}

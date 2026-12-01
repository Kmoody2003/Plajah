// Monster truck pull: a weighted sled hitched behind the truck, 100 m of dirt. The sled's weight box slides forward up the deck as it is dragged, so the
// pan digs in harder the further it goes: the drag starts at about a tenth of the truck's weight and passes its traction near the end. Momentum carries a
// good pull (but the pan ploughs harder the faster it goes, so it is no drag race); flooring it at a crawl digs the tyres in and bogs the truck down (more drag while the wheels spin at a crawl), so feathering the
// throttle off the line goes further. Pure logic; region.ts applies the drag to the truck and draws the sled.

export interface PullResult { distance: number; full: boolean; medal: 'gold' | 'silver' | 'bronze' | null }

export class TruckPull {
  distance = 0; state: 'hitched' | 'pulling' | 'done' = 'hitched'; result: PullResult | null = null;
  private still = 0; private bog = 0;
  constructor(readonly length = 100) {}
  /** the sled's weight box position along its deck, 0 at the back to 1 at the front */
  get weightAt(): number { return Math.min(1, this.distance / this.length); }
  private v = 0;
  /** the sled's drag on the truck as a deceleration (m/s^2): the pan's weight at the distance pulled so far, and the dirt it ploughs (more the faster it goes) */
  dragDecel(d = this.distance, v = this.v): number { const x = Math.min(1.05, d / this.length); return 9.81 * (0.1 + 1.18 * Math.pow(x, 1.7)) * (1 + 0.5 * this.bog) + 0.16 * v * v; }
  /** one step: the truck's forward speed and throttle in, the deceleration the sled puts on it out */
  step(dt: number, forwardSpeed: number, throttle: number): number {
    if (this.state === 'done') return 0;
    if (this.state === 'hitched' && forwardSpeed > 0.3) this.state = 'pulling';
    if (this.state !== 'pulling') return 0;
    this.distance += Math.max(0, forwardSpeed) * dt;
    this.v = Math.max(0, forwardSpeed);
    const spinning = throttle > 0.92 && forwardSpeed < 2.2 && this.distance > 1;
    this.bog += ((spinning ? 1 : 0) - this.bog) * Math.min(1, dt * (spinning ? 1.6 : 0.8));   // dug-in tyres take a while to come back
    this.still = forwardSpeed < 0.25 ? this.still + dt : 0;
    if (this.distance >= this.length || (this.still > 1.4 && this.distance > 2)) this.finish();
    return this.dragDecel();
  }
  finish(): void {
    if (this.state === 'done') return;
    this.state = 'done';
    const d = Math.min(this.length, this.distance), full = d >= this.length - 0.01;
    this.result = { distance: Math.round(d * 100) / 100, full, medal: d >= 95 ? 'gold' : d >= 82 ? 'silver' : d >= 65 ? 'bronze' : null };
  }
}

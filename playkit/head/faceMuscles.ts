/**
 * faceMuscles.ts — a face that is pulled by muscles, not faded between shapes.
 *
 * Easing every shape toward its target by the same share a frame is what makes a rigged face look like a morph: everything starts at once at full speed
 * and creeps to a stop together. Muscles do not: a pull builds up and dies away smoothly, comes on about a third faster than it lets go, the lids and
 * lips are quick, the brows slower, the cheeks slowest, the jaw has weight, and the two sides never quite agree. Lips that were shut hold together a
 * moment when the jaw drops, and part. Pure numbers, no three.js.
 */
/** seconds to get most of the way there when pulling */
const PACE: [RegExp, number][] = [[/^eyeBlink/, 0.045], [/^eye/, 0.09], [/^jaw/, 0.085], [/^mouth(Close|Press|Funnel|Pucker|Roll|Lower|Upper|Shrug)/, 0.06], [/^mouth/, 0.13], [/^nose/, 0.12], [/^brow/, 0.16], [/^cheek/, 0.2]];
const LET_GO = 1.35;

interface Pull { x: number; v: number; pace: number; lag: number; held: number }
export class FaceMuscles {
  private pulls = new Map<string, Pull>();
  private seal = 0; private wasJaw = 0;
  /** `skew` 0..1: how much the two sides differ; `side`: which one leads (a person's own, the same every time) */
  constructor(private skew = 1, private side: 1 | -1 = 1) {}

  /** moves `now` toward `want` over `dt` seconds, in place; channels that have come to rest at nothing are removed */
  step(now: Record<string, number>, want: Record<string, number>, dt: number): void {
    const h = Math.min(0.1, Math.max(0, dt)); if (!h) return;
    for (const n in want) if (!this.pulls.has(n)) {
      let pace = 0.12; for (const [r, s] of PACE) if (r.test(n)) { pace = s; break; }
      const left = n.endsWith('Left'), right = n.endsWith('Right'), late = (left && this.side > 0) || (right && this.side < 0);
      this.pulls.set(n, { x: now[n] ?? 0, v: 0, pace, lag: late && !n.startsWith('eyeBlink') ? 0.022 * this.skew : 0, held: now[n] ?? 0 });
    }
    for (const [n, p] of this.pulls) {
      let to = want[n] ?? 0;
      if (p.lag) { const mix = 1 - Math.exp(-h / p.lag); p.held += (to - p.held) * mix; to = p.held; }
      // critically damped, solved exactly: the same path at 30 and at 144 frames a second, and never past the mark
      const w = 3.6 / (p.pace * (to < p.x ? LET_GO : 1)), d = p.x - to, k = Math.exp(-w * h), c = p.v + w * d;
      p.x = to + (d + c * h) * k; p.v = (p.v - w * c * h) * k;
      if (p.x < 0) { p.x = 0; p.v = 0; }
      if ((want[n] ?? 0) < 0.001 && p.x < 0.002 && Math.abs(p.v) < 0.02) { this.pulls.delete(n); delete now[n]; } else now[n] = p.x;
    }
    // sticky lips: shut lips stay together for the first part of the jaw's drop, then come apart
    const jaw = now.jawOpen ?? 0, opening = (jaw - this.wasJaw) / h; this.wasJaw = jaw;
    if (jaw < 0.03) this.seal = 1; else this.seal *= Math.exp(-h / (opening > 0 ? 0.08 : 0.03));
    this.stick = Math.min(jaw * 0.85, 0.14) * this.seal;
  }
  /** how much `mouthClose` the sticking asks for now, on top of whatever is wanted */
  stick = 0;
  /** jump to `now` (a cut, a new avatar) */
  reset(): void { this.pulls.clear(); this.seal = 0; this.wasJaw = 0; this.stick = 0; }
}

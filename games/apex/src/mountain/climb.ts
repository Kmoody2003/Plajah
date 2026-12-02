// Rock climbing on any steep face of the terrain. Pure logic (no three.js) so it can be tested; mountainFx.ts draws the holds and the climber.
//
// Holds are points of a 0.38 m lattice in 3D that sit on the rock surface (a lattice point within 20 cm of the ground there), so every cliff in the
// world has a route without anyone placing it. Each hold has a quality (a roll): crimps cost more strength to use, jugs let you shake out and rest.
// A move (up, down, left, right on the face) reaches for the best hold in that direction within an arm's span. Stamina runs down with each move and
// while hanging on poor holds; at zero you come off. Where the slope above eases under 35 degrees you top out.

export interface ClimbQuery { ground: (x: number, z: number) => number }
export interface Hold { x: number; y: number; z: number; q: number }
export type Dir = 'up' | 'down' | 'left' | 'right';
export type ClimbEvent = { kind: 'move'; hold: Hold } | { kind: 'rest' } | { kind: 'pump' } | { kind: 'fall'; height: number } | { kind: 'top'; height: number } | { kind: 'stuck' };

const S = 0.38, ON = 0.2, REACH_MIN = 0.35, REACH_MAX = 1.3, MOVE_T = 0.42;   // a fine lattice: on a near-vertical face each column touches the rock about once

function h01(a: number, b: number, c: number, k: number): number {
  let h = Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791) ^ Math.imul(k | 0, 2654435761);
  h ^= h >>> 13; h = Math.imul(h, 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
/** the slope (rise over run) of the ground at a point */
export function slopeAt(q: ClimbQuery, x: number, z: number): number {
  const e = 0.8, gx = (q.ground(x + e, z) - q.ground(x - e, z)) / (2 * e), gz = (q.ground(x, z + e) - q.ground(x, z - e)) / (2 * e);
  return Math.hypot(gx, gz);
}
/** steep enough to climb (over 45 degrees) */
export const climbable = (q: ClimbQuery, x: number, z: number): boolean => slopeAt(q, x, z) > 1.0;

export class Climb {
  x: number; y: number; z: number;
  stamina = 1;
  hold: Hold;
  moving = 0;                                          // seconds left in the current reach
  from: Hold;
  done: 'top' | 'fall' | null = null;
  readonly startY: number;
  events: ClimbEvent[] = [];
  constructor(private q: ClimbQuery, x: number, z: number) {
    const near = this.holdsNear(x, q.ground(x, z) + 0.6, z, 1.6).sort((a, b) => Math.abs(a.y - q.ground(x, z) - 0.9) - Math.abs(b.y - q.ground(x, z) - 0.9));
    this.hold = near[0] ?? { x, y: q.ground(x, z) + 0.6, z, q: 0.6 };
    this.from = this.hold; this.x = this.hold.x; this.y = this.hold.y; this.z = this.hold.z; this.startY = q.ground(x, z);
  }
  drain(): ClimbEvent[] { const e = this.events; this.events = []; return e; }

  /** the holds on the surface within r of a point */
  holdsNear(cx: number, cy: number, cz: number, r: number): Hold[] {
    const out: Hold[] = [], n = Math.ceil(r / S);
    const i0 = Math.round(cx / S), j0 = Math.round(cy / S), k0 = Math.round(cz / S);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) {
      const a = i0 + i, b = j0 + j, c = k0 + k;
      if (h01(a, b, c, 1) < 0.25) continue;                                               // blank rock: no hold here
      const x = (a + (h01(a, b, c, 2) - 0.5) * 0.5) * S, y = (b + (h01(a, b, c, 3) - 0.5) * 0.5) * S, z = (c + (h01(a, b, c, 4) - 0.5) * 0.5) * S;
      if (Math.hypot(x - cx, y - cy, z - cz) > r) continue;
      const g = this.q.ground(x, z);
      if (Math.abs(y - g) > ON) continue;
      out.push({ x, y: g + 0.04, z, q: h01(a, b, c, 5) });
    }
    return out;
  }

  /** the face's own directions here: up along the rock, and across it */
  frame(): { up: [number, number, number]; right: [number, number, number] } {
    const e = 0.8, gx = (this.q.ground(this.x + e, this.z) - this.q.ground(this.x - e, this.z)) / (2 * e), gz = (this.q.ground(this.x, this.z + e) - this.q.ground(this.x, this.z - e)) / (2 * e);
    const g = Math.hypot(gx, gz) || 1e-6;
    // uphill in plan is along the gradient; on the face, up rises steeply with it
    const ux = gx / g, uz = gz / g, up: [number, number, number] = [ux, g, uz], L = Math.hypot(...up);
    const right: [number, number, number] = [-uz, 0, ux];
    return { up: [up[0] / L, up[1] / L, up[2] / L], right };
  }

  /** seekRest: when tired, reach for the best hold in that direction rather than the most direct one */
  step(dt: number, dir: Dir | null, letGo = false, seekRest = false): ClimbEvent[] {
    if (this.done) return this.drain();
    if (letGo) { this.fall(); return this.drain(); }
    if (this.moving > 0) {
      this.moving -= dt;
      const k = 1 - Math.max(0, this.moving) / MOVE_T;
      this.x = this.from.x + (this.hold.x - this.from.x) * k; this.y = this.from.y + (this.hold.y - this.from.y) * k; this.z = this.from.z + (this.hold.z - this.from.z) * k;
      if (this.moving <= 0) this.arrived();
      return this.drain();
    }
    // hanging: a jug lets you rest, anything less wears you down (more on steep rock)
    const steep = slopeAt(this.q, this.x, this.z);
    if (this.hold.q > 0.8) { this.stamina = Math.min(1, this.stamina + dt * 0.12); if (this.stamina < 0.99 && Math.random() < dt * 0.3) this.events.push({ kind: 'rest' }); }
    else this.stamina -= dt * (0.008 + 0.014 * (1 - this.hold.q) + (steep > 1.7 ? 0.01 : 0));
    if (this.stamina <= 0) { this.fall(); return this.drain(); }
    if (dir) this.reach(dir, seekRest);
    return this.drain();
  }

  private reach(dir: Dir, seekRest = false): void {
    const { up, right } = this.frame();
    const want = dir === 'up' ? up : dir === 'down' ? up.map((v) => -v) as [number, number, number] : dir === 'right' ? right : right.map((v) => -v) as [number, number, number];
    let best: Hold | null = null, bs = -Infinity;
    for (const h of this.holdsNear(this.x, this.y, this.z, REACH_MAX)) {
      const dx = h.x - this.x, dy = h.y - this.y, dz = h.z - this.z, d = Math.hypot(dx, dy, dz);
      if (d < REACH_MIN) continue;
      const along = (dx * want[0] + dy * want[1] + dz * want[2]) / d;
      if (along < 0.55) continue;
      const s = along * 1.5 - Math.abs(d - 0.85) * 0.6 + h.q * (seekRest ? 2.5 : 0.5);
      if (s > bs) { bs = s; best = h; }
    }
    if (!best) { this.events.push({ kind: 'stuck' }); return; }
    const steep = slopeAt(this.q, best.x, best.z);
    this.stamina -= 0.018 + 0.04 * (1 - best.q) + (steep > 1.7 ? 0.015 : 0) + (dir === 'up' ? 0.005 : 0);
    if (this.stamina < 0.25 && this.stamina > 0.15) this.events.push({ kind: 'pump' });
    this.from = { x: this.x, y: this.y, z: this.z, q: this.hold.q }; this.hold = best; this.moving = MOVE_T;
    this.events.push({ kind: 'move', hold: best });
  }

  private arrived(): void {
    if (this.stamina <= 0) { this.fall(); return; }
    // over the top: the ground a metre further up the slope eases off
    const { up } = this.frame(), L = Math.hypot(up[0], up[2]) || 1, ax = this.x + up[0] / L * 1.2, az = this.z + up[2] / L * 1.2;
    if (slopeAt(this.q, ax, az) < 0.7 && slopeAt(this.q, this.x, this.z) < 1.2) { this.done = 'top'; this.x = ax; this.z = az; this.y = this.q.ground(ax, az); this.events.push({ kind: 'top', height: this.y - this.startY }); }
  }

  private fall(): void {
    // slide back down the face to where it eases off
    const h = this.y;
    let x = this.x, z = this.z;
    for (let k = 0; k < 200; k++) {
      const e = 0.8, gx = (this.q.ground(x + e, z) - this.q.ground(x - e, z)) / (2 * e), gz = (this.q.ground(x, z + e) - this.q.ground(x, z - e)) / (2 * e), g = Math.hypot(gx, gz);
      if (g < 0.8) break;
      x -= gx / g * 0.5; z -= gz / g * 0.5;
    }
    this.x = x; this.z = z; this.y = this.q.ground(x, z); this.done = 'fall';
    this.events.push({ kind: 'fall', height: Math.max(0, h - this.y) });
  }
}

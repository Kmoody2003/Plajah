// Fair hits on any connection: the server remembers where everyone was for the last half second, and checks a shot
// against the moment the shooter was actually looking at. Pure; used by RelayRoom for games with `combat` rules.

import type { CombatRules } from './profiles';

export interface TrackPoint { at: number; x: number; y: number; z: number }
export interface Ray { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number }
export interface RayHit { seat: number; dist: number; head: boolean }

const HISTORY_MS = 600;

export class PositionHistory {
  private tracks = new Map<number, TrackPoint[]>();

  record(seat: number, p: TrackPoint): void {
    let t = this.tracks.get(seat);
    if (!t) this.tracks.set(seat, t = []);
    if (t.length && p.at <= t[t.length - 1].at) return;
    t.push(p);
    while (t.length > 2 && p.at - t[1].at > HISTORY_MS) t.shift();
  }
  forget(seat: number): void { this.tracks.delete(seat); }

  at(seat: number, when: number): TrackPoint | null {
    const t = this.tracks.get(seat);
    if (!t?.length) return null;
    let i = t.length - 1;
    while (i > 0 && t[i].at > when) i--;
    const a = t[i], b = t[i + 1];
    if (!b || when <= a.at) return a;
    const u = (when - a.at) / (b.at - a.at);
    return { at: when, x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u };
  }

  /** Nearest living target along the ray at that moment. `ray` direction must be a unit vector. */
  cast(ray: Ray, when: number, range: number, body: Pick<CombatRules, 'radius' | 'height'>, targets: Iterable<number>): RayHit | null {
    let best: RayHit | null = null;
    for (const seat of targets) {
      const p = this.at(seat, when);
      if (!p) continue;
      const h = rayCapsule(ray, p, body.radius, body.height);
      if (h !== null && h.dist <= range && (!best || h.dist < best.dist)) best = { seat, dist: h.dist, head: h.y > p.y + body.height * 0.84 };
    }
    return best;
  }
}

/** Ray against an upright capsule standing at `p`. Returns distance and height of the hit. */
export function rayCapsule(r: Ray, p: { x: number; y: number; z: number }, radius: number, height: number): { dist: number; y: number } | null {
  const lo = p.y + radius, hi = p.y + Math.max(radius, height - radius), rr = radius * radius;
  const fx = r.ox - p.x, fz = r.oz - p.z;
  let best = Infinity;
  const a = r.dx * r.dx + r.dz * r.dz, b = fx * r.dx + fz * r.dz, c = fx * fx + fz * fz - rr;
  if (a > 1e-9) {
    const d = b * b - a * c;
    if (d >= 0) { const t = (-b - Math.sqrt(d)) / a, y = r.oy + r.dy * t; if (t >= 0 && y >= lo && y <= hi) best = t; }
  }
  for (const cy of [lo, hi]) {
    const fy = r.oy - cy, bb = fx * r.dx + fy * r.dy + fz * r.dz, cc = fx * fx + fy * fy + fz * fz - rr, d = bb * bb - cc;
    if (d >= 0) { const t = -bb - Math.sqrt(d); if (t >= 0 && t < best) best = t; }
  }
  return best < Infinity ? { dist: best, y: r.oy + r.dy * best } : null;
}

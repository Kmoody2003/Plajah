// Where a circuit's barrier line runs, for the replay cameras (replayDirector.ts DirectorWorld.barrierAt).
// The barriers stand a fixed distance either side of the course centre line (barrierCollide in region.ts), so "how far behind the
// barrier is this point" is the distance to the centre line minus that offset. A segment grid keeps the query cheap: the camera
// planner asks thousands of times per replay.

export interface BarrierQuery {
  /** signed metres from the barrier line (> 0 behind it), the wall top there and any catch fence behind it; null far from the course */
  at(x: number, z: number): BarrierHit | null;
}

export interface BarrierHit {
  off: number;
  top: number;
  /** a catch fence this far behind the barrier line, with its top at fenceTop */
  fenceOff?: number;
  fenceTop?: number;
}

export interface BarrierLineOpts {
  /** centre line to barrier line, m */
  offset: number;
  /** height of the wall top above the surface at (x, z) */
  topAbove: number;
  /** a catch fence behind the wall: metres behind the barrier line, and its top above the surface */
  fence?: { off: number; topAbove: number };
  /** the surface height at (x, z) */
  surfaceY: (x: number, z: number) => number;
  /** beyond this distance from the centre line there is no barrier to speak of */
  maxDist?: number;
  /** grid cell size, m */
  cell?: number;
}

export function makeBarrierQuery(P: readonly { x: number; z: number }[], o: BarrierLineOpts): BarrierQuery {
  const n = P.length;
  const cell = o.cell ?? 24;
  const maxDist = o.maxDist ?? 40;
  const grid = new Map<number, number[]>();
  const key = (gx: number, gz: number): number => (gx + 32768) * 65536 + (gz + 32768);
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n];
    const x0 = Math.floor((Math.min(a.x, b.x) - maxDist) / cell), x1 = Math.floor((Math.max(a.x, b.x) + maxDist) / cell);
    const z0 = Math.floor((Math.min(a.z, b.z) - maxDist) / cell), z1 = Math.floor((Math.max(a.z, b.z) + maxDist) / cell);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const k = key(gx, gz);
      let l = grid.get(k);
      if (!l) grid.set(k, (l = []));
      l.push(i);
    }
  }
  return {
    at(x: number, z: number) {
      if (n < 2) return null;
      const list = grid.get(key(Math.floor(x / cell), Math.floor(z / cell)));
      if (!list) return null;
      let best = Infinity;
      for (const i of list) {
        const a = P[i], b = P[(i + 1) % n];
        const tx = b.x - a.x, tz = b.z - a.z, L2 = tx * tx + tz * tz || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * tx + (z - a.z) * tz) / L2));
        const d = Math.hypot(x - (a.x + tx * t), z - (a.z + tz * t));
        if (d < best) best = d;
      }
      if (best > maxDist) return null;
      const y = o.surfaceY(x, z);
      const hit: BarrierHit = { off: best - o.offset, top: y + o.topAbove };
      if (o.fence) { hit.fenceOff = o.fence.off; hit.fenceTop = y + o.fence.topAbove; }
      return hit;
    },
  };
}

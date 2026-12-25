// Guardrails laid one way for every road (the scenic and mountain roads, the hidden roads, the verges' rails): each road's rail is its own, clipped where
// another road's carriageway is (a junction's mouth, a road crossing at the same level), and every run ends in a terminal: over its last two posts it flares
// away from the road and turns down into the ground (a buried end, not a blunt beam end facing the traffic). The audit counts rails standing inside another
// road and run ends with no terminal.

/** a point on a rail's line: `h` is the beam's height as a share of full height (1 the full W-beam, 0 the buried end) */
export interface RailPoint { x: number; y: number; z: number; h: number; ox?: number; oz?: number }
/** a road's line for the clip: its points, the height of each when known (otherwise the ground's), its half width */
export interface RoadLine { id: string; pts: number[][]; ys?: number[]; half: number }

/** a road at x,z (within its half width + `margin`) whose surface is within 3 m of `y` (a road passing under a viaduct, or over a cutting, doesn't count) */
/** is `id` this road, or one of those it is joined from ('k0+s2', roadVerge.ts joinVergeRoads) */
export const sameRoad = (id: string, road: string): boolean => id === road || (road.includes('+') && road.split('+').includes(id));
export type InsideRoad = (x: number, z: number, y: number, margin?: number, /** a road to look past (the rail's own, whose lane would otherwise hide the one crossing it) */ skip?: string) => string | null;

export const TERMINAL_POSTS = 2;     // posts in each terminal
const FLARE = 0.9;                   // metres the terminal's end stands away from the rail line
/** how far a rail stops short of the carriageway it meets: the mouth's shoulder and a car's turn-in stay clear */
export const MOUTH_CLEAR = 3.5;
const LEVEL = 3;                     // a road more than this above or below is not at the rail's level

/** the line with no gap over `step` metres */
function densify(pts: number[][], step: number): number[][] {
  const out: number[][] = pts.length ? [pts[0]] : [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}

export function roadLineIndex(lines: RoadLine[], groundY: (x: number, z: number) => number, cell = 24): InsideRoad {
  const segs: { id: string; ax: number; az: number; ay: number; bx: number; bz: number; by: number; half: number }[] = [];
  const grid = new Map<number, number[]>();
  for (const r0 of lines) {
   // a road with no heights of its own lies on the ground: follow it. (The section roads are two points kilometres apart, and a straight slope between
   // those ends is nowhere near the road, so a trail's rail crossing one was never at "its level" and stood across the lanes.)
   const r = r0.ys ? r0 : { ...r0, pts: densify(r0.pts, 12) };
   for (let i = 0; i + 1 < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[i + 1];
    const g = { id: r.id, ax: a[0], az: a[1], ay: r.ys?.[i] ?? groundY(a[0], a[1]), bx: b[0], bz: b[1], by: r.ys?.[i + 1] ?? groundY(b[0], b[1]), half: r.half };
    const gi = segs.push(g) - 1, pad = g.half + MOUTH_CLEAR + 1;
    for (let cx = Math.floor((Math.min(g.ax, g.bx) - pad) / cell); cx <= Math.floor((Math.max(g.ax, g.bx) + pad) / cell); cx++)
      for (let cz = Math.floor((Math.min(g.az, g.bz) - pad) / cell); cz <= Math.floor((Math.max(g.az, g.bz) + pad) / cell); cz++) {
        const k = cx * 65536 + cz; const l = grid.get(k); if (l) l.push(gi); else grid.set(k, [gi]);
      }
   }
  }
  return (x, z, y, margin = 0, skip) => {
    for (const gi of grid.get(Math.floor(x / cell) * 65536 + Math.floor(z / cell)) ?? []) {
      const g = segs[gi]; if (skip && sameRoad(g.id, skip)) continue;
      const ex = g.bx - g.ax, ez = g.bz - g.az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - g.ax) * ex + (z - g.az) * ez) / L2));
      if (Math.hypot(g.ax + ex * t - x, g.az + ez * t - z) >= g.half + margin) continue;
      if (Math.abs(g.ay + (g.by - g.ay) * t - y) < LEVEL) return g.id;
    }
    return null;
  };
}

/**
 * A road's rail as runs: `on[i]` says whether the rail stands at point i (x, y, z on its line, ox/oz pointing away from the road). Points inside another
 * road (`inside`, at the rail's own level) are taken off so the rail opens there, runs shorter than `minPts` are dropped, and each run's last
 * TERMINAL_POSTS points at both ends become the terminal (flared out, turned down). `self` is the road's own id (its own carriageway never clips it).
 */
export function layRailRuns(pts: { x: number; y: number; z: number; ox: number; oz: number }[], on: boolean[], o: { inside?: InsideRoad; self?: string; margin?: number; minPts?: number } = {}): RailPoint[][] {
  const n = pts.length, keep = on.slice(0, n);
  const other = (x: number, z: number, y: number, m: number): boolean => { const id = o.inside!(x, z, y, m, o.self); return !!id && id !== o.self; };
  if (o.inside) {
    for (let i = 0; i < n; i++) if (keep[i] && other(pts[i].x, pts[i].z, pts[i].y, o.margin ?? MOUTH_CLEAR)) keep[i] = false;
    // a road crossing between two posts (a narrow lane at a slant): the rail breaks there too
    const between = (a: typeof pts[number], b: typeof pts[number]): boolean => [0.25, 0.5, 0.75].some((t) => other(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, a.y + (b.y - a.y) * t, o.margin ?? MOUTH_CLEAR));
    for (let i = 0; i + 1 < n; i++) if (keep[i] && keep[i + 1] && between(pts[i], pts[i + 1])) keep[i + 1] = false;
  }
  const runs: RailPoint[][] = [], minPts = Math.max(o.minPts ?? 4, TERMINAL_POSTS * 2);
  let i = 0;
  while (i < n) {
    if (!keep[i]) { i++; continue; }
    let j = i; while (j + 1 < n && keep[j + 1]) j++;
    if (j - i + 1 >= minPts) {
      const run: RailPoint[] = [];
      for (let k = i; k <= j; k++) {
        const fromEnd = Math.min(k - i, j - k);                                   // 0 at the very end
        const t = fromEnd >= TERMINAL_POSTS ? 0 : (TERMINAL_POSTS - fromEnd) / TERMINAL_POSTS;   // 1 at the end, 0 on the rail proper
        const p = pts[k];
        let fl = FLARE * t * t;
        if (fl > 0 && o.inside && other(p.x + p.ox * fl, p.z + p.oz * fl, p.y, 0.3)) fl = 0;   // no room to flare (a road alongside): the end turns down in line
        run.push({ x: p.x + p.ox * fl, y: p.y, z: p.z + p.oz * fl, h: 1 - t, ox: p.ox, oz: p.oz });
      }
      runs.push(run);
    }
    i = j + 1;
  }
  return runs;
}

export interface RailAudit {
  runs: number;
  segments: number;
  /** rail segments standing inside another road's carriageway at its level (should be 0) */
  inRoad: number;
  /** run ends that neither turn down into a terminal nor meet a wall (should be 0) */
  bareEnds: number;
  examples: { kind: 'inRoad' | 'bareEnd'; id: string; road: string; x: number; z: number }[];
}

/** every rail run (its own road's id and its points) against the roads: segments inside another road, ends without a terminal */
export function auditRails(runs: { road: string; pts: RailPoint[] }[], inside: InsideRoad, o: { heldAt?: (x: number, z: number) => boolean; examples?: number } = {}): RailAudit {
  const rep: RailAudit = { runs: runs.length, segments: 0, inRoad: 0, bareEnds: 0, examples: [] };
  const keep = o.examples ?? 30;
  for (const r of runs) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      rep.segments++;
      for (const t of [0.25, 0.5, 0.75]) {
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t, id = inside(x, z, y, 0);
        if (id && id !== r.road) { rep.inRoad++; if (rep.examples.length < keep) rep.examples.push({ kind: 'inRoad', id, road: r.road, x: Math.round(x), z: Math.round(z) }); break; }
      }
    }
    for (const p of r.pts.length ? [r.pts[0], r.pts[r.pts.length - 1]] : []) {
      if (p.h <= 0.05 || o.heldAt?.(p.x, p.z)) continue;
      rep.bareEnds++; if (rep.examples.length < keep) rep.examples.push({ kind: 'bareEnd', id: '', road: r.road, x: Math.round(p.x), z: Math.round(p.z) });
    }
  }
  return rep;
}

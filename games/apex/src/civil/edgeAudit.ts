/**
 * edgeAudit.ts — can a car that has left the road get back onto it? Walks out from each road's edge across the verge, the way a car comes back, and finds
 * the spans it can't climb:
 *   - a step: the drivable surface jumps more than STEP (0.25 m) within 0.25 m across (the deck's edge standing over the ground, a slab)
 *   - a wall of earth: over the 2.4 m the car's bank check measures (region.ts: groundH at x +- 1.2 m), a pitch steeper than CLIMB (0.30: the game pushes a
 *     car back down anything over 0.32 off asphalt), on the way up to the road
 * A span held by a barrier (a guardrail, a parapet, a retaining wall the car can't pass) is not counted: the car doesn't get off there. A span on a structure
 * (a bridge or a viaduct, the road high over the ground) without a barrier is counted on its own: there the fix is a rail, not a slope.
 * Pure data: region.ts hands in the probes (window.apexEdgeAudit), the tests a synthetic world.
 */
export interface EdgeRoad {
  id: string; pts: [number, number][]; half: number; cls: string;
  /** spots on a bridge or viaduct: within r of one of these the road is on a structure */
  bridges?: { x: number; z: number; r?: number }[];
}
export interface EdgeProbe {
  /** the height of what a car stands on at x,z, given the height it is at (the highest drivable surface no more than a kerb above `hint`, or the ground) */
  ground: (x: number, z: number, hint: number) => number;
  /** the bare terrain at x,z */
  terrain: (x: number, z: number) => number;
  /** a barrier at x,z that a car can't drive through (within ~0.6 m) */
  barrier: (x: number, z: number) => boolean;
  /** water here (the verge is a lake or a river: not a place a car is meant to drive back from) */
  water?: (x: number, z: number) => boolean;
  /** another road's carriageway at x,z: a step there is between two roads' pavements (a junction laid at two heights), not at a verge */
  otherRoad?: (x: number, z: number, id: string) => boolean;
}
export interface EdgeIssue { road: string; cls: string; x: number; z: number; side: 1 | -1; kind: 'step' | 'steep'; rise: number; structure: boolean; atRoad?: boolean }
export interface EdgeReport {
  /** edge spans checked (every `spacing` m, both sides) */
  spans: number;
  /** spans a car can't climb back onto, outside structures */
  steps: number; steep: number;
  /** spans on a structure with neither a barrier nor a way back (a rail is missing) */
  structureOpen: number;
  /** spans held by a barrier */
  barriered: number;
  /** steps where another road meets this one at a different height (counted here, not in steps) */
  roadSteps: number;
  byClass: Record<string, { spans: number; steps: number; steep: number; structureOpen: number }>;
  examples: EdgeIssue[];
}
export const STEP = 0.25, CLIMB = 0.30;

export function auditRoadEdges(roads: EdgeRoad[], p: EdgeProbe, o: { spacing?: number; reach?: number; examples?: number; skip?: (r: EdgeRoad) => boolean } = {}): EdgeReport {
  const spacing = o.spacing ?? 12, reach = o.reach ?? 10, keep = o.examples ?? 40;
  const rep: EdgeReport = { spans: 0, steps: 0, steep: 0, structureOpen: 0, barriered: 0, roadSteps: 0, byClass: {}, examples: [] };
  const DS = 0.25;
  for (const r of roads) {
    if (o.skip?.(r) || r.pts.length < 2) continue;
    const bc = (rep.byClass[r.cls] ??= { spans: 0, steps: 0, steep: 0, structureOpen: 0 });
    let hint = NaN, carry = 0;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-6) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
      let s = carry;
      for (; s < L; s += spacing) {
        const cx = ax + tx * s, cz = az + tz * s;
        // the road's own surface, followed along the road (a car on a viaduct stays on the deck, one in a cutting on the road)
        const yc = p.ground(cx, cz, Number.isFinite(hint) ? hint : p.terrain(cx, cz) + 12);
        hint = yc;
        const structure = !!r.bridges?.some((b) => Math.hypot(b.x - cx, b.z - cz) < (b.r ?? 30));
        for (const side of [1, -1] as const) {
          rep.spans++; bc.spans++;
          // across the verge from the road's edge outward, as the car standing there sees it
          const hs: number[] = [], xs: number[] = [], zs: number[] = [];
          let y = yc, blocked = false, wet = false;
          for (let d = 0.25; d <= r.half + reach; d += DS) {             // from the centre line (the pavement as laid can be off the network's line)
            const x = cx + nx * d * side, z = cz + nz * d * side;
            if (d >= r.half - 1.5 && d <= r.half + 6 && p.barrier(x, z)) { blocked = true; break; }
            if (p.water?.(x, z)) { wet = true; break; }
            y = p.ground(x, z, y);
            hs.push(y); xs.push(x); zs.push(z);
          }
          if (blocked) { rep.barriered++; continue; }
          if (wet || hs.length < 12) continue;
          // the way back: from the far end inward. A rise of more than STEP in one step, or a pitch over CLIMB across 2.4 m going up toward the road.
          // Only where the car is below the road: one standing above it (the hillside past the top of a cutting) drives down to the road
          let issue: EdgeIssue | null = null;
          const below = (k: number) => hs[k] < yc - 0.05;
          for (let k = hs.length - 1; k > 0 && !issue; k--) {
            const up = hs[k - 1] - hs[k];
            if (up > STEP && below(k)) issue = { road: r.id, cls: r.cls, x: xs[k - 1], z: zs[k - 1], side, kind: 'step', rise: up, structure };
          }
          for (let k = hs.length - 1; k >= 10 && !issue; k--) {
            const rise = hs[k - 10] - hs[k];                   // 10 x 0.25 m = 2.5 m across
            if (rise / 2.5 > CLIMB && below(k)) issue = { road: r.id, cls: r.cls, x: xs[k - 5], z: zs[k - 5], side, kind: 'steep', rise: rise / 2.5, structure };
          }
          if (!issue) continue;
          if (p.otherRoad && (p.otherRoad(issue.x, issue.z, r.id) || p.otherRoad(issue.x + nx * side * 0.6, issue.z + nz * side * 0.6, r.id))) { rep.roadSteps++; continue; }
          if (issue.structure) { rep.structureOpen++; bc.structureOpen++; }
          else if (issue.kind === 'step') { rep.steps++; bc.steps++; }
          else { rep.steep++; bc.steep++; }
          if (rep.examples.length < keep) rep.examples.push({ ...issue, rise: Math.round(issue.rise * 100) / 100, x: Math.round(issue.x), z: Math.round(issue.z) });
        }
      }
      carry = s - L;
    }
  }
  return rep;
}

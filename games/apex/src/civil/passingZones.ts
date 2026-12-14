// Passing zones on a two-lane rural road (MUTCD 3B.02). A direction may pass where its driver can see a passing sight distance of road ahead, over the
// crests (eye and object 1.07 m, 3.5 ft, above the pavement) and round the curves (the sight line stays over the pavement and shoulder, so trees and
// cuts beyond the verge would hide it). No passing near a junction or a level rail crossing, and a zone shorter than the MUTCD minimum (400 ft) is
// marked no-passing. The result is one zone per segment of the line; countryScenes.ts lays each run of segments in the centreline texture for its zone.

/** both ways no passing: the double solid yellow (createUsRoadTexture('2lane')) */
export const ZONE_SOLID = 0;
/** both ways may pass: one broken yellow line ('2lane-pass') */
export const ZONE_BOTH = 1;
/** only traffic running against the line's order (-v) may pass: solid + broken ('2lane-pass1') as drawn */
export const ZONE_BWD = 2;
/** only traffic running in the line's order (+v) may pass: '2lane-pass1' with u flipped */
export const ZONE_FWD = 3;

/** metres of road per V tile of the passing-zone textures: one 3 m dash + 9 m gap (MUTCD 3A.06 broken line) */
export const PASS_TILE_M = 12;
/** passing sight distance: MUTCD Table 3B-1 at 50 mph is 800 ft (244 m); the country roads are designed for 80-90 km/h */
export const PASS_SIGHT_M = 250;
/** a passing zone shorter than this is no-passing (MUTCD 3B.02: 400 ft) */
export const MIN_ZONE_M = 122;
/** no passing within this of any road's end (a junction, or a dead end) */
export const JUNCTION_CLEAR = 45;
/** and the no-passing reaches on this far along the road beyond that (an approach to a junction or a rail crossing: 100 ft past the circle) */
const APPROACH_PAD = 30;
const EYE = 1.07;
/** the sight line may run this far outside the carriageway's edge (the shoulder) round a curve */
const SIGHT_SIDE = 2.5;

export interface PassPt { x: number; z: number }

/**
 * One zone per segment (i -> i + 1) of `line` (points about evenly spaced, `along` their running distance, `ys` the centreline's height).
 * `nearJunction` says whether a point is near a junction; `flatAt` (> 0 at a level rail crossing) and `noPass` (points on a bridge deck: a deck's
 * own surface covers the road's, and a long narrow bridge is no place to pass) are optional.
 */
export function passingZones(line: PassPt[], ys: ArrayLike<number>, along: number[], half: number, nearJunction: (x: number, z: number) => boolean, flatAt?: (x: number, z: number) => number, noPass?: ArrayLike<boolean>): Uint8Array {
  const n = line.length, out = new Uint8Array(Math.max(0, n - 1));
  if (n < 3 || along[n - 1] < MIN_ZONE_M + 2 * JUNCTION_CLEAR) return out;
  // blocked: near a junction or a rail crossing, spread APPROACH_PAD along the road each way
  const hit = line.map((p, i) => nearJunction(p.x, p.z) || (!!flatAt && flatAt(p.x, p.z) > 0) || !!noPass?.[i]);
  const blocked = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!hit[i]) continue;
    for (let k = i; k >= 0 && along[i] - along[k] <= APPROACH_PAD; k--) blocked[k] = 1;
    for (let k = i; k < n && along[k] - along[i] <= APPROACH_PAD; k++) blocked[k] = 1;
  }
  const side = half + SIGHT_SIDE;
  // can a driver at i see a car (its roof) at t? over every point between: above the pavement, and within the road's width of the sight line
  const sees = (i: number, t: number): boolean => {
    const a = line[i], b = line[t], ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1;
    const y0 = ys[i] + EYE, y1 = ys[t] + EYE, d = along[t] - along[i] || 1;
    const step = t > i ? 1 : -1;
    for (let k = i + step; k !== t; k += step) {
      const f = (along[k] - along[i]) / d;
      if (ys[k] + 0.05 > y0 + (y1 - y0) * f) return false;                                // a crest hides it
      const p = line[k], u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2));
      if (Math.hypot(a.x + ex * u - p.x, a.z + ez * u - p.z) > side) return false;         // the sight line leaves the road round a curve
    }
    return true;
  };
  // sight ahead from i in direction `dir`: the full passing sight distance, and partway (a car in a dip short of the far point)
  const sightOk = (i: number, dir: 1 | -1): boolean => {
    let j = i;
    while (j >= 0 && j < n && Math.abs(along[j] - along[i]) < PASS_SIGHT_M) j += dir;
    if (j < 0 || j >= n) return false;
    for (const f of [0.4, 0.7]) {
      let m = i; const want = PASS_SIGHT_M * f;
      while (Math.abs(along[m] - along[i]) < want) m += dir;
      if (!sees(i, m)) return false;
    }
    return sees(i, j);
  };
  const F = new Uint8Array(n - 1), B = new Uint8Array(n - 1);
  const fwd = new Uint8Array(n), bwd = new Uint8Array(n);
  for (let i = 0; i < n; i++) { if (blocked[i]) continue; fwd[i] = sightOk(i, 1) ? 1 : 0; bwd[i] = sightOk(i, -1) ? 1 : 0; }
  for (let i = 0; i < n - 1; i++) {
    const free = !blocked[i] && !blocked[i + 1];
    F[i] = free && fwd[i] ? 1 : 0;              // +v driver at i, looking on
    B[i] = free && bwd[i + 1] ? 1 : 0;          // -v driver at i + 1, looking back down the line
  }
  // a zone too short to finish a pass in is no zone
  for (const Z of [F, B]) {
    let i = 0;
    while (i < Z.length) {
      if (!Z[i]) { i++; continue; }
      let j = i; while (j + 1 < Z.length && Z[j + 1]) j++;
      if (along[j + 1] - along[i] < MIN_ZONE_M) Z.fill(0, i, j + 1);
      i = j + 1;
    }
  }
  for (let i = 0; i < n - 1; i++) out[i] = F[i] && B[i] ? ZONE_BOTH : F[i] ? ZONE_FWD : B[i] ? ZONE_BWD : ZONE_SOLID;
  return out;
}

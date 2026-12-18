// The Superior Range Circuit's lap: a closed loop made of two designed roads. North on the Superior Coast Highway along the cliffs and over the
// fjord bridges, back south over Glacier Pass (the saddle between the glaciated peaks, 430 m), down through the giant forest to the junction,
// then up the highway to the line. Glacier Pass meets the highway in a hairpin, its last ~40 m running beside the highway 7 m away the other
// way, so the line sits GRID_BACK_PTS points (~120 m) north of the junction: a full 12-car grid (56 m deep) stands on straight highway, clear
// of the hairpin (at 60 m the back rows stood in it and the AI's lookahead locked onto the other leg). No closing point: the lap is closed.
export interface ScenicRoadLike { name: string; xz: number[][]; y: number[]; half?: number }

export const GRID_BACK_PTS = 30;
/** a scenic road's gravel shoulder each side of the carriageway, graded flat with it (scenicRoads.ts SHOULDER), and a car's half width */
const SHOULDER = 1.6, CAR_HALF = 1.0;

/**
 * Rounds the corner a stitched lap makes at vertex k, where one road ends on another: the roads meet there in a single point (a 66–129° kink), and
 * the rivals' spline turned through it on a radius of a metre or two, so Classic AI braked late and hit the wall at every junction of the mountain
 * laps. The corner becomes a circular arc tangent to both roads, with the largest radius whose middle still keeps the whole car on the narrower
 * road's graded width, carriageway and shoulder (the arc's middle sits r(1 - cos(θ/2)) off each road's centre line; guardrails stand clear of a
 * junction's mouth). Heights run straight across the arc. k must not be within the arc of index 0 (the lap's start stays where it is).
 */
export function filletCorner(xz: number[][], y: number[], k: number, half: number): { xz: number[][]; y: number[] } {
  const n = xz.length, V = xz[k];
  // the point s metres from V along the lap (dir -1 back, +1 on), its height, and the last whole point passed on the way
  const walk = (dir: 1 | -1, s: number): { p: number[]; y: number; last: number } => {
    let acc = 0, i = k;
    for (let m = 0; m < n - 1; m++) {
      const j = i + dir;
      if (j < 0 || j >= n) break;
      const a = xz[i], b = xz[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc + L >= s) { const t = L > 1e-9 ? (s - acc) / L : 0; return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], y: y[i] + (y[j] - y[i]) * t, last: i }; }
      acc += L; i = j;
    }
    return { p: xz[i], y: y[i], last: -1 };
  };
  const pin = walk(-1, 16).p, pout = walk(1, 16).p;
  let d1x = V[0] - pin[0], d1z = V[1] - pin[1], d2x = pout[0] - V[0], d2z = pout[1] - V[1];
  const l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
  if (l1 < 1 || l2 < 1) return { xz, y };
  d1x /= l1; d1z /= l1; d2x /= l2; d2z /= l2;
  const theta = Math.acos(Math.max(-1, Math.min(1, d1x * d2x + d1z * d2z)));
  if (theta < (20 * Math.PI) / 180 || theta > (170 * Math.PI) / 180) return { xz, y };
  // only a kink at V itself: a road that already bends there (a switchback civil/roadJoin.ts laid between two road ends) is left as designed
  const a0 = xz[k - 1], c0 = xz[k + 1];
  if (!a0 || !c0) return { xz, y };
  const ux = V[0] - a0[0], uz = V[1] - a0[1], wx = c0[0] - V[0], wz = c0[1] - V[1];
  if (Math.acos(Math.max(-1, Math.min(1, (ux * wx + uz * wz) / ((Math.hypot(ux, uz) * Math.hypot(wx, wz)) || 1)))) < theta * 0.5) return { xz, y };
  const r = Math.min(40, Math.max(0, half + SHOULDER - CAR_HALF) / (1 - Math.cos(theta / 2)));
  const T = r * Math.tan(theta / 2);
  const A = walk(-1, T), B = walk(1, T);
  if (A.last < 1 || B.last < 0 || B.last >= n - 1) return { xz, y };          // too near the lap's start/end to round here
  const s = d1x * d2z - d1z * d2x > 0 ? 1 : -1;
  const cx = A.p[0] - d1z * s * r, cz = A.p[1] + d1x * s * r;                    // the centre, r to the inside of the incoming road at A
  const ax = A.p[0] - cx, az = A.p[1] - cz;
  const m = Math.max(2, Math.ceil((theta * r) / 2));                            // a point every ~2 m
  const arcXZ: number[][] = [], arcY: number[] = [];
  for (let q = 0; q <= m; q++) {
    const f = q / m, ph = s * theta * f, c = Math.cos(ph), sn = Math.sin(ph);
    arcXZ.push([cx + ax * c - az * sn, cz + ax * sn + az * c]);
    arcY.push(A.y + (B.y - A.y) * f);
  }
  // A.last is the first point dropped going back (V's side of A), B.last the last dropped going on; a kept point within 1.5 m of the arc's ends goes
  // too (a sliver segment kinks the rivals' centripetal spline)
  let i0 = A.last, i1 = B.last + 1;
  if (i0 > 1 && Math.hypot(xz[i0 - 1][0] - A.p[0], xz[i0 - 1][1] - A.p[1]) < 1.5) i0--;
  if (i1 < n - 1 && Math.hypot(xz[i1][0] - B.p[0], xz[i1][1] - B.p[1]) < 1.5) i1++;
  return { xz: [...xz.slice(0, i0), ...arcXZ, ...xz.slice(i1)], y: [...y.slice(0, i0), ...arcY, ...y.slice(i1)] };
}

export function superiorRangeLap(hw: ScenicRoadLike, gp: ScenicRoadLike): { xz: number[][]; y: number[] } {
  const j0 = gp.xz[0];
  let j = 0, best = Infinity;
  hw.xz.forEach((p, i) => { const d = (p[0] - j0[0]) ** 2 + (p[1] - j0[1]) ** 2; if (d < best) { best = d; j = i; } });
  const g = Math.min(hw.xz.length - 1, j + GRID_BACK_PTS);
  // hw[g] starts the lap, so the run up from the junction stops one point short of it (the old lap repeated it at the end). The pass's ends sit on
  // the highway's points (its last on the highway's end, its first on hw[j]), so both are left out: no zero-length segment at either junction.
  let xz = [...hw.xz.slice(g), ...gp.xz.slice(1, -1).reverse(), ...hw.xz.slice(j, g)];
  let y = [...hw.y.slice(g), ...gp.y.slice(1, -1).reverse(), ...hw.y.slice(j, g)];
  // round the two junctions, the later one first so the earlier index still holds: the pass onto the highway at hw[j], and the highway's end onto the pass
  const half = Math.min(hw.half ?? 3.4, gp.half ?? 3.4);
  ({ xz, y } = filletCorner(xz, y, hw.xz.length - g + gp.xz.length - 2, half));
  ({ xz, y } = filletCorner(xz, y, hw.xz.length - g - 1, half));
  return { xz, y };
}

/**
 * The Escarpment Circuit's lap: from the grid on Finger Lake Loop's east shore (80 m up the shore from the T) north over the lake-head bridge and down
 * the west shore to the junction, the Escarpment Road up the Stair, the Escarpment Crest Road east along the skyline and down to the lake, then the east
 * shore back to the grid. The grid sample once (a repeated closing point is a zero-length segment); its three junctions rounded (filletCorner).
 */
export function escarpmentLap(fl: ScenicRoadLike, er: ScenicRoadLike, cr: ScenicRoadLike): { xz: number[][]; y: number[] } {
  const near = (pts: number[][], p: number[]): number => { let k = 0, best = 1e18; pts.forEach((q, i) => { const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (d < best) { best = d; k = i; } }); return k; };
  const jE = near(fl.xz, er.xz[0]), jC = near(fl.xz, cr.xz[cr.xz.length - 1]), b = near(er.xz, cr.xz[0]), g = jC - 20;
  const rev = <T,>(a: T[]): T[] => a.slice().reverse();
  let xz = [...rev(fl.xz.slice(jE, g + 1)), ...er.xz.slice(1, b + 1), ...cr.xz.slice(1), ...rev(fl.xz.slice(g + 1, jC))];
  let y = [...rev(fl.y.slice(jE, g + 1)), ...er.y.slice(1, b + 1), ...cr.y.slice(1), ...rev(fl.y.slice(g + 1, jC))];
  const kE = g - jE, kB = kE + b, kC = kB + cr.xz.length - 1;                 // the junctions: shore onto the Escarpment Road, onto the Crest Road, back onto the shore
  const h = (a: ScenicRoadLike, c: ScenicRoadLike): number => Math.min(a.half ?? 3.4, c.half ?? 3.4);
  ({ xz, y } = filletCorner(xz, y, kC, h(cr, fl)));
  ({ xz, y } = filletCorner(xz, y, kB, h(er, cr)));
  ({ xz, y } = filletCorner(xz, y, kE, h(fl, er)));
  return { xz, y };
}

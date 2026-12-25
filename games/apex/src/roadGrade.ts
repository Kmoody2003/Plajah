import { GRID } from './grid';
import { ROAD_RULES, SURFACE_LIFT, daylightAt, designProfile, earthworkAt, earthworkReach, roadBed, type RoadClass } from '../../../services/civil/grade';
// Road grading & Civil Engineering Geometry Sanitizer (the rules, profile and earthworks are the shared civil
// grading service, services/civil/grade.ts, which the Game Studio uses too):
// Every road gets a vertical profile the way a highway department would design it, and the ground
// is cut or built up to it before the terrain is meshed.
//
//   class      max grade   cut   fill   shoulder   blend
//   freeway        5 %      8 m   9 m      6 m      28 m
//   highway        6 %      8 m   8 m      5 m      24 m      (coastal highway, arterials, ramps)
//   street       8.5 %      9 m   9 m      3.0 m    18 m      (city and town streets)
//   rural         10 %     10 m  10 m      3.5 m    20 m      (paved country roads)
//   lane          12 %    3.5 m 3.5 m      1.5 m    10 m      (dirt roads, farm lanes, trails)
//   drive         12 %    2.0 m 2.0 m      0.5 m     5 m      (driveways: they meet the street they join)
//
// Also includes:
//   - sanitizeRoadPolyline(): eliminates folded <52° acute hairpin spikes & underwater cliff-plunge stubs
//     that otherwise create twisted ribbons and bogus floating bridges visible in aerial shots.
//   - softenTrackBermApron(): widens steep circuit embankments (e.g. Ironport Grand Circuit's 42 m downtown
//     hillclimb berm) into a smooth civil-engineered <=10.5% urban hillside apron so perpendicular downtown
//     avenues never climb impossible 40-55% cliff faces or lean at 50% sideways cross-slopes.
export type GradeClass = Exclude<RoadClass, 'circuit'>;
export interface GradeRoad {
  xz: number[][]; half: number; cls: GradeClass;
  /** A designed road (the country roads): vertical curves on every crest and sag, a road bed with room for the crown and superelevation,
   *  and cut and fill slopes daylighted out to the natural ground instead of the class's capped easing. */
  design?: boolean;
  /** Called with the designed surface: [x, z, y] every 6 m along the line (the road mesh lays its pavement on it). */
  onProfile?: (pts: Float32Array, flags: Uint8Array) => void;
  /** Overpasses: where this road crosses a freeway it is carried over it, `clear` metres (default 7.2) above the freeway's finished surface, on
   *  a deck `r` metres either side of the crossing (default 18: the freeway's carriageway and shoulders); the approaches run up to it on the
   *  class's vertical curves. The ground under the deck is left alone (the road mesh bridges it). */
  over?: { x: number; z: number; r?: number; clear?: number }[];
  /** ends that meet a road graded elsewhere (a scenic road): the finished surface there, and the climb per metre going away from the end into this road */
  ties?: { end: 0 | 1; y: number; slope?: number }[];
}

/** Brings a profile's end to `y` (and to `slope`, if given), the change easing out along the road with no kink where it stops. The solver keeps its class's
 *  grade, so where a 6 % road met the end of a steeper scenic road it could leave air between the two pavements. Changes `y` in place. */
export function tieProfileEnd(y: number[] | Float32Array | Float64Array, step: number, tie: { end: 0 | 1; y: number; slope?: number }): void {
  const n = y.length; if (n < 3) return;
  const at = (k: number): number => (tie.end === 0 ? k : n - 1 - k);
  const d = tie.y - y[at(0)], m = tie.slope === undefined ? 0 : tie.slope - (y[at(1)] - y[at(0)]) / step;
  if (Math.abs(d) < 0.01 && Math.abs(m) < 0.005) return;
  const L = Math.min((n - 1) * step * 0.7, Math.max(60, Math.abs(d) * 25, Math.abs(m) * 600));
  for (let k = 0; k < n && k * step < L; k++) {
    const t = k * step / L, t2 = t * t, t3 = t2 * t;
    y[at(k)] += d * (2 * t3 - 3 * t2 + 1) + m * L * (t3 - 2 * t2 + t);
  }
}

const RULES = ROAD_RULES;
const STEP = 6, WATER = 0.3;

/** A fixed patch of road surface every road through it must meet (a level railway crossing: the pavement is flush with the rail heads).
 *  A box on the track: `along` metres either way along the track direction (ax, az), `across` either side of it; the surface is `y` at the
 *  centre and climbs `slope` per metre along the track. */
export interface GradeFix { x: number; z: number; ax: number; az: number; along: number; across: number; y: number; slope: number;
  /** a road bridge over the railway: the road holds this height but the ground under it is left alone (the cutting stays open; the road mesh bridges it) */
  deck?: boolean }

export interface SanitizeStats {
  roadsIn: number;
  roadsOut: number;
  acuteSpikesRemoved: number;
  waterStubsClipped: number;
  underwaterDropped: number;
}

/**
 * Civil-engineering polyline sanitizer:
 * 1. Deduplicates near-coincident vertices (< 0.75 m) that blow up spline tangents.
 * 2. Removes backtracking acute hairpin fold spikes (< 52 deg turn angle) and gently chamfers
 *    sharp elbows so 3D road ribbons & curbs never fold back over themselves in aerial views.
 * 3. Drops wholly underwater stubs and trims dead-end segments that plunge off dry cliffs (> 8 m)
 *    straight into lake water (< 0.6 m).
 */
export function sanitizeRoadPolyline(
  rawPts: number[][],
  hAt: (x: number, z: number) => number,
  stats?: SanitizeStats,
): number[][] {
  if (!rawPts || rawPts.length < 2) return [];

  // 1. Deduplicate near-identical consecutive vertices
  let pts: number[][] = [rawPts[0].slice(0, 2)];
  for (let i = 1; i < rawPts.length; i++) {
    const p = rawPts[i];
    const prev = pts[pts.length - 1];
    if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= 0.75) {
      pts.push([p[0], p[1]]);
    }
  }
  if (pts.length < 2) return [];

  // 2. Drop wholly underwater garbage stubs (all vertices below 0.6 m waterline)
  const hs0 = pts.map((p) => hAt(p[0], p[1]));
  if (hs0.every((h) => h < 0.6)) {
    if (stats) stats.underwaterDropped++;
    return [];
  }

  // 3. Trim dead-end cliff-to-water plunges at start or end of polyline
  const trimWaterEnd = (arr: number[][], atStart: boolean): number[][] => {
    if (arr.length < 2) return arr;
    const iEnd = atStart ? 0 : arr.length - 1;
    const iAdj = atStart ? 1 : arr.length - 2;
    const hEnd = hAt(arr[iEnd][0], arr[iEnd][1]);
    const hAdj = hAt(arr[iAdj][0], arr[iAdj][1]);
    if (hEnd < 0.6 && hAdj >= 6.0) {
      // Walk from dry vertex toward water and stop cleanly on dry bluff rim (h >= 2.2 m)
      const a = arr[iAdj], b = arr[iEnd];
      let bestT = 0;
      for (let k = 1; k <= 24; k++) {
        const t = k / 24;
        const x = a[0] + (b[0] - a[0]) * t;
        const z = a[1] + (b[1] - a[1]) * t;
        if (hAt(x, z) >= 2.4) bestT = t;
        else break;
      }
      if (stats) stats.waterStubsClipped++;
      if (bestT < 0.08 && arr.length === 2) return [];
      const clipped = [a[0] + (b[0] - a[0]) * bestT, a[1] + (b[1] - a[1]) * bestT];
      const next = arr.slice();
      next[iEnd] = clipped;
      return next;
    }
    return arr;
  };
  pts = trimWaterEnd(pts, false);
  pts = trimWaterEnd(pts, true);
  if (pts.length < 2) return [];

  // 4. Iteratively eliminate acute backtracking fold-back spikes (< 54 deg)
  for (let pass = 0; pass < 4 && pts.length >= 3; pass++) {
    const clean: number[][] = [pts[0]];
    let removed = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = clean[clean.length - 1];
      const b = pts[i];
      const c = pts[i + 1];
      const ux = a[0] - b[0], uz = a[1] - b[1];
      const vx = c[0] - b[0], vz = c[1] - b[1];
      const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
      if (lu < 0.5 || lv < 0.5) { removed++; continue; }
      const cos = Math.max(-1, Math.min(1, (ux * vx + uz * vz) / (lu * lv)));
      // Interior angle < 54 deg (cos > 0.588) = self-reversing fold spike!
      if (cos > 0.588) {
        removed++;
        if (stats) stats.acuteSpikesRemoved++;
        // If both legs are very long (> 60 m), insert a civil-engineered chamfer bridge instead of snapping straight across a block
        if (lu > 60 && lv > 60) {
          const cut = Math.min(18, lu * 0.2, lv * 0.2);
          clean.push([b[0] + (ux / lu) * cut, b[1] + (uz / lu) * cut]);
          clean.push([b[0] + (vx / lv) * cut, b[1] + (vz / lv) * cut]);
        }
        continue;
      }
      clean.push(b);
    }
    clean.push(pts[pts.length - 1]);
    pts = clean;
    if (removed === 0) break;
  }

  // Final pass: if any two consecutive points collapsed below 0.5 m, prune them
  const finalPts: number[][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = finalPts[finalPts.length - 1];
    if (Math.hypot(pts[i][0] - prev[0], pts[i][1] - prev[1]) >= 0.5) finalPts.push(pts[i]);
  }
  return finalPts.length >= 2 ? finalPts : [];
}

/**
 * Civil-engineered berm apron softening:
 * Around elevated street-circuit hillclimbs (like Ironport Grand Circuit's 42 m downtown hill),
 * widens razor-sharp 50-60% embankment cliffs into a graceful <= 10% urban hillside apron outside
 * the track carriageway (d > 14 m). Preserves the circuit carriageway verbatim while eliminating
 * impossible 40-55% perpendicular cross-street grades and 50% sideways cross-slopes!
 */
export function softenTrackBermApron(
  heights: Float32Array,
  W: number,
  H: number,
  mpp: number,
  trackXz: number[][],
  locked?: (x: number, z: number) => boolean,
  /** the most a place may be raised (raiseBeside: the streets beside a sunken freeway stay level with its walls) */
  limit?: (x: number, z: number) => number,
): { cellsRaised: number; maxRaise: number } {
  if (!trackXz || trackXz.length < 4) return { cellsRaised: 0, maxRaise: 0 };

  const sample = (x: number, z: number): number => {
    const fx = Math.min(W - 1.001, Math.max(0, (x - GRID.ox) / mpp + W / 2));
    const fz = Math.min(H - 1.001, Math.max(0, (z - GRID.oz) / mpp + H / 2));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    return (
      heights[j * W + i] * (1 - u) * (1 - v) +
      heights[j * W + i + 1] * u * (1 - v) +
      heights[(j + 1) * W + i] * (1 - u) * v +
      heights[(j + 1) * W + i + 1] * u * v
    );
  };

  // Densify elevated portions of the circuit every 8 m
  const pts: { x: number; z: number; y: number }[] = [];
  for (let i = 0; i < trackXz.length; i++) {
    const a = trackXz[i], b = trackXz[(i + 1) % trackXz.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.round(L / 8));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const x = a[0] + (b[0] - a[0]) * t;
      const z = a[1] + (b[1] - a[1]) * t;
      const y = sample(x, z);
      if (y > 16.5) pts.push({ x, z, y });
    }
  }
  if (!pts.length) return { cellsRaised: 0, maxRaise: 0 };

  const REACH = 270;
  const SHOULDER = 14;
  const MAX_SLOPE = 0.095; // 9.5% civil-engineered urban hillside apron
  const CELL = 48;
  const hash = new Map<number, number[]>();
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  pts.forEach((p, idx) => {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    const k = Math.floor(p.x / CELL) * 8192 + Math.floor(p.z / CELL);
    let arr = hash.get(k);
    if (!arr) { arr = []; hash.set(k, arr); }
    arr.push(idx);
  });

  const i0 = Math.max(0, Math.floor((minX - REACH - GRID.ox) / mpp + W / 2));
  const i1 = Math.min(W - 1, Math.ceil((maxX + REACH - GRID.ox) / mpp + W / 2));
  const j0 = Math.max(0, Math.floor((minZ - REACH - GRID.oz) / mpp + H / 2));
  const j1 = Math.min(H - 1, Math.ceil((maxZ + REACH - GRID.oz) / mpp + H / 2));
  const rCells = Math.ceil(REACH / CELL);

  let cellsRaised = 0;
  let maxRaise = 0;
  const orig = heights.slice();

  for (let j = j0; j <= j1; j++) {
    const wz = (j - H / 2) * mpp + GRID.oz;
    const cz = Math.floor(wz / CELL);
    for (let i = i0; i <= i1; i++) {
      const k = j * W + i;
      const h = orig[k];
      if (h < 2.2) continue; // never raise river/lake water or shoreline banks
      const wx = (i - W / 2) * mpp + GRID.ox;
      if (locked?.(wx, wz)) continue;

      const cx = Math.floor(wx / CELL);
      let bestFloor = -1e9;
      let minDist = 1e9;
      for (let a = -rCells; a <= rCells; a++) {
        for (let b = -rCells; b <= rCells; b++) {
          const list = hash.get((cx + a) * 8192 + (cz + b));
          if (!list) continue;
          for (const pi of list) {
            const p = pts[pi];
            const d = Math.hypot(wx - p.x, wz - p.z);
            if (d < minDist) minDist = d;
            if (d > REACH) continue;
            const dOut = Math.max(0, d - SHOULDER);
            // Smooth parabolic crest transition over the first 24 m from the shoulder, then linear 9.5% grade
            const drop = dOut < 24 ? (dOut * dOut) / (2 * 24) * MAX_SLOPE : (12 + (dOut - 24)) * MAX_SLOPE;
            const fl = p.y - 0.15 - drop;
            if (fl > bestFloor) bestFloor = fl;
          }
        }
      }
      if (minDist <= SHOULDER || bestFloor <= h + 0.05) continue;
      // Soft feather near outer reach so there is zero step edge where apron meets flat downtown
      const edgeT = Math.min(1, Math.max(0, (REACH - minDist) / 55));
      const feather = edgeT * edgeT * (3 - 2 * edgeT);
      const nextH = h + Math.min((bestFloor - h) * feather, limit?.(wx, wz) ?? Infinity);
      if (nextH > h + 0.02) {
        heights[k] = nextH;
        cellsRaised++;
        if (nextH - h > maxRaise) maxRaise = nextH - h;
      }
    }
  }

  // Light 1-pass Laplacian polish over the raised apron cells to eliminate any ridge crease
  if (cellsRaised > 0) {
    const tmp = heights.slice();
    for (let j = Math.max(1, j0); j <= Math.min(H - 2, j1); j++) {
      for (let i = Math.max(1, i0); i <= Math.min(W - 2, i1); i++) {
        const k = j * W + i;
        if (tmp[k] <= orig[k] + 0.05) continue;
        const avg = (tmp[k - 1] + tmp[k + 1] + tmp[k - W] + tmp[k + W]) * 0.25;
        heights[k] = tmp[k] * 0.65 + avg * 0.35;
      }
    }
  }

  return { cellsRaised, maxRaise: Number(maxRaise.toFixed(2)) };
}

export interface GradeStats {
  roads: number;
  cells: number;
  steepBefore: Record<string, number>;
  steepAfter: Record<string, number>;
  ms: number;
}

export function gradeRoads(
  heights: Float32Array,
  W: number,
  H: number,
  mpp: number,
  roads: GradeRoad[],
  locked: (x: number, z: number) => boolean,
  preLock?: Uint8Array,
  fixed: GradeFix[] = [],
): GradeStats {
  const ctx = initGradeRoads(heights, W, H, mpp, roads, locked, preLock, fixed);
  for (let i = 0; i < ctx.list.length; i++) gradeOneRoad(ctx, ctx.list[i]);
  return finishGradeRoads(ctx);
}

/** Browser-friendly async variant of gradeRoads that yields every ~25 ms across the road list so boot never stalls. */
export async function gradeRoadsAsync(
  heights: Float32Array,
  W: number,
  H: number,
  mpp: number,
  roads: GradeRoad[],
  locked: (x: number, z: number) => boolean,
  preLock?: Uint8Array,
  fixed: GradeFix[] = [],
  yieldFn?: () => Promise<void>,
): Promise<GradeStats> {
  const ctx = initGradeRoads(heights, W, H, mpp, roads, locked, preLock, fixed);
  let sliceStart = performance.now();
  for (let i = 0; i < ctx.list.length; i++) {
    gradeOneRoad(ctx, ctx.list[i]);
    if (yieldFn && (i & 15) === 15 && performance.now() - sliceStart > 26) {
      await yieldFn();
      sliceStart = performance.now();
    }
  }
  return finishGradeRoads(ctx);
}

interface GradeRoadsCtx {
  t0: number;
  heights: Float32Array;
  W: number;
  H: number;
  mpp: number;
  invMpp: number;
  halfW: number;
  halfH: number;
  ox: number;
  oz: number;
  locked: (x: number, z: number) => boolean;
  lock: Uint8Array;
  surf: Float32Array;
  bestD: Float32Array;
  bestI: Int32Array;
  lockedCell: Uint8Array;
  fixedCell: Uint8Array;
  list: GradeRoad[];
  steepBefore: Record<string, number>;
  steepAfter: Record<string, number>;
  cells: number;
  done: number;
}

function initGradeRoads(
  heights: Float32Array,
  W: number,
  H: number,
  mpp: number,
  roads: GradeRoad[],
  locked: (x: number, z: number) => boolean,
  preLock?: Uint8Array,
  fixed: GradeFix[] = [],
): GradeRoadsCtx {
  const t0 = performance.now();
  const lock = preLock ? preLock.slice() : new Uint8Array(W * H);              // 1 = fixed: an earlier road's carriageway, or (preLock) a scenic road's flat band
  const surf = new Float32Array(W * H).fill(NaN);                               // the finished road surface over each fixed cell (a designed road joins it there)
  const bestD = new Float32Array(W * H), bestI = new Int32Array(W * H);
  const lockedCell = new Uint8Array(W * H);                                      // 0 unknown, 1 free, 2 locked (cached corridor test)
  const order: Record<GradeClass, number> = { freeway: 0, highway: 1, street: 2, rural: 3, lane: 4, drive: 5 };
  const list = roads.filter((r) => r.xz.length > 1).sort((a, b) => order[a.cls] - order[b.cls]);
  const fixedCell = new Uint8Array(fixed.length ? W * H : 1);
  for (const f of fixed) {
    const R = Math.hypot(f.along, f.across), ci = Math.round((f.x - GRID.ox) / mpp + W / 2), cj = Math.round((f.z - GRID.oz) / mpp + H / 2), rc = Math.ceil(R / mpp) + 1;
    for (let j = Math.max(0, cj - rc); j <= Math.min(H - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(W - 1, ci + rc); i++) {
      const dx = ((i - W / 2) * mpp) + GRID.ox - f.x, dz = ((j - H / 2) * mpp) + GRID.oz - f.z;
      const a = dx * f.ax + dz * f.az, b = -dx * f.az + dz * f.ax;
      if (Math.abs(a) > f.along || Math.abs(b) > f.across) continue;
      const k = j * W + i; lock[k] = 1; fixedCell[k] = 1; surf[k] = f.y + f.slope * a;
      if (!f.deck && heights[k] >= WATER) heights[k] = f.y + f.slope * a - 0.04;     // the ground under the deck too: a street laid on the terrain meets it flush
    }
  }
  return {
    t0, heights, W, H, mpp, invMpp: 1 / mpp, halfW: W / 2, halfH: H / 2, ox: GRID.ox, oz: GRID.oz,
    locked, lock, surf, bestD, bestI, lockedCell, fixedCell, list,
    steepBefore: {}, steepAfter: {}, cells: 0, done: 0,
  };
}

function gradeOneRoad(ctx: GradeRoadsCtx, r: GradeRoad): void {
  const { heights, W, H, mpp, invMpp, halfW, halfH, ox, oz, locked, lock, surf, bestD, bestI, lockedCell, fixedCell, steepBefore, steepAfter } = ctx;
  const idx = (x: number, z: number): number => {
    const i = Math.min(W - 1, Math.max(0, Math.round((x - ox) * invMpp + halfW)));
    const j = Math.min(H - 1, Math.max(0, Math.round((z - oz) * invMpp + halfH)));
    return j * W + i;
  };
  const sample = (x: number, z: number): number => {
    const fx = Math.min(W - 1.001, Math.max(0, (x - ox) * invMpp + halfW));
    const fz = Math.min(H - 1.001, Math.max(0, (z - oz) * invMpp + halfH));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const row0 = j * W + i, row1 = row0 + W;
    return (
      heights[row0] * (1 - u) * (1 - v) +
      heights[row0 + 1] * u * (1 - v) +
      heights[row1] * (1 - u) * v +
      heights[row1 + 1] * u * v
    );
  };
  const R = RULES[r.cls];
  // samples every 6 m (a designed road: exactly 6 m along its whole length, so the grade cap and the vertical curves hold between
  // every pair; per segment, a short segment or a curve's 8 m chords put samples 1.5 to 9 m apart)
  const S: number[][] = [];
  if (r.design) {
    let carry = 0; S.push([r.xz[0][0], r.xz[0][1]]);
    for (let i = 0; i < r.xz.length - 1; i++) {
      const a = r.xz[i], b = r.xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let d = STEP - carry;
      while (d < L) { S.push([a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L]); d += STEP; }
      carry = L - (d - STEP);
    }
    const e = r.xz[r.xz.length - 1], q = S[S.length - 1];
    if (Math.hypot(e[0] - q[0], e[1] - q[1]) < STEP * 0.4 && S.length > 1) S[S.length - 1] = e; else S.push(e);
  } else {
    for (let i = 0; i < r.xz.length - 1; i++) {
      const a = r.xz[i], b = r.xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / STEP));
      for (let k = 0; k < n; k++) S.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    S.push(r.xz[r.xz.length - 1]);
  }
  const n = S.length; if (n < 3) return;
  // an overpass: the samples over the freeway are fixed at its surface plus the clearance, and kept off the ground (no earthworks under the deck)
  const overY = S.map((p) => {
    for (const o of r.over ?? []) {
      if (Math.hypot(p[0] - o.x, p[1] - o.z) > (o.r ?? 18)) continue;
      const sv = surf[idx(o.x, o.z)];
      return (Number.isNaN(sv) ? sample(o.x, o.z) : sv) + (o.clear ?? 7.2);
    }
    return NaN;
  });
  const skip = S.map((p, i) => !Number.isNaN(overY[i]) || locked(p[0], p[1]));
  const raw = S.map((p) => sample(p[0], p[1]));
  const hard = S.map((p, i) => !Number.isNaN(overY[i]) || lock[idx(p[0], p[1])] === 1);
  const wet = raw.map((h) => h < WATER);
  const bed = r.design ? roadBed(r.half) : 0.15;
  const skipTie = (e: 0 | 1): boolean => { const i = e ? n - 1 : 0; return wet[i] || !Number.isNaN(overY[i]); };   // water and overpasses keep their own level
  // a designed road meets the road it crosses at that road's surface (not its bed); over water its profile keeps a deck's clearance
  // and where it runs through a corridor the grade pass may not touch (a bridge approach, a scenic road) the ground there is a floor:
  // the road keeps its curves and never dips into it (where it runs well above it, the road mesh bridges the gap)
  const gin = raw.map((h, i) => {
    if (!Number.isNaN(overY[i])) return overY[i] - SURFACE_LIFT;
    const k = idx(S[i][0], S[i][1]);
    if (fixedCell[k]) return surf[k] - (r.design ? SURFACE_LIFT : 0.03);         // a level crossing: flush with the rails, whatever the road
    if (r.design && hard[i]) { const sv = surf[k]; return Number.isNaN(sv) ? h + 0.15 : sv - SURFACE_LIFT; }
    return h;
  });
  const floor = r.design && skip.some(Boolean) ? raw.map((h, i) => (skip[i] && !wet[i] && Number.isNaN(overY[i]) ? h + 0.12 : -Infinity)) : undefined;
  let { y } = designProfile({ ground: gin, step: STEP, rule: R, hard, wet, floor, waterLevel: WATER, smooth: r.design ? 3 : 2, curves: r.design, cut: r.design ? R.cut * 1.5 : undefined });
  if (r.design && wet.some(Boolean)) {
    const DECK = 4.4, lifted = y.map((v, i) => (wet[i] ? Math.max(v, DECK) : v));
    y = designProfile({ ground: lifted, step: STEP, rule: R, hard: hard.map((h, i) => h || wet[i]), smooth: 0, curves: true, floor }).y;
  }
  for (const t of r.ties ?? []) if (!skipTie(t.end)) tieProfileEnd(y, STEP, { ...t, y: t.y - SURFACE_LIFT });
  if (r.onProfile) {
    const ptsOut = new Float32Array(n * 3);
    const flagsOut = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      ptsOut[i * 3] = S[i][0]; ptsOut[i * 3 + 1] = S[i][1]; ptsOut[i * 3 + 2] = y[i] + SURFACE_LIFT;
      flagsOut[i] = (skip[i] ? 1 : 0) | (hard[i] ? 2 : 0) | (wet[i] ? 4 : 0);
    }
    r.onProfile(ptsOut, flagsOut);   // flags: 1 locked corridor, 2 on an earlier road, 4 water
  }
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(S[i][0] - S[i - 1][0], S[i][1] - S[i - 1][1]) || 1;
    if (!wet[i] && !wet[i - 1] && Math.abs(raw[i] - raw[i - 1]) / d > R.g + 0.01) steepBefore[r.cls] = (steepBefore[r.cls] ?? 0) + 1;
    if (Math.abs(y[i] - y[i - 1]) / d > R.g + 0.01) steepAfter[r.cls] = (steepAfter[r.cls] ?? 0) + 1;
  }
  // carve: nearest sample decides the target (squared-distance stamping avoids tens of millions of Math.hypot calls)
  const DL = 60, reach = r.design ? r.half + R.sh + DL : earthworkReach(r.half, R), reach2 = reach * reach, rc = Math.ceil(reach * invMpp), touched: number[] = [];
  for (let q = 0; q < n; q++) {
    if (skip[q] || wet[q]) continue;
    const sx = S[q][0], sz = S[q][1];
    const ci = Math.round((sx - ox) * invMpp + halfW), cj = Math.round((sz - oz) * invMpp + halfH);
    const jMin = Math.max(0, cj - rc), jMax = Math.min(H - 1, cj + rc);
    const iMin = Math.max(0, ci - rc), iMax = Math.min(W - 1, ci + rc);
    const wxStart = (iMin - halfW) * mpp + ox;
    for (let j = jMin; j <= jMax; j++) {
      const wz = (j - halfH) * mpp + oz;
      const dz = wz - sz, dz2 = dz * dz;
      if (dz2 > reach2) continue;
      const row = j * W;
      let wx = wxStart;
      for (let i = iMin; i <= iMax; i++, wx += mpp) {
        const k = row + i;
        if (lock[k]) continue;
        const dx = wx - sx, d2 = dx * dx + dz2;
        if (d2 > reach2) continue;
        const prev = bestD[k];
        const d2p = d2 + 1;
        if (prev !== 0 && d2p >= prev) continue;
        if (lockedCell[k] === 0) lockedCell[k] = locked(wx, wz) ? 2 : 1;
        if (lockedCell[k] === 2) continue;
        if (prev === 0) touched.push(k);
        bestD[k] = d2p;
        bestI[k] = q;
      }
    }
  }
  const mine: number[] = [];
  const halfSh = r.half + R.sh;
  const lockLim = Math.max(halfSh, mpp * 0.75);
  for (let ti = 0; ti < touched.length; ti++) {
    const k = touched[ti];
    const bd = Math.sqrt(bestD[k] - 1), bi = bestI[k]; bestD[k] = 0;
    const h = heights[k]; if (h < WATER) continue;                          // never fill water
    let yy = y[bi];
    if (r.design) {
      const b2 = Math.min(n - 1, bi + 1), a2 = Math.max(0, bi - 1);
      const tx = S[b2][0] - S[a2][0], tz = S[b2][1] - S[a2][1], tl = Math.hypot(tx, tz) || 1;
      const wx = ((k % W) - halfW) * mpp + ox, wz = (Math.floor(k / W) - halfH) * mpp + oz;
      const along = ((wx - S[bi][0]) * tx + (wz - S[bi][1]) * tz) / tl;
      yy = along >= 0 ? y[bi] + (y[b2] - y[bi]) * Math.min(1, along / STEP) : y[bi] + (y[a2] - y[bi]) * Math.min(1, -along / STEP);
    }
    if (r.design) {
      heights[k] = daylightAt(h, yy - bed, bd - halfSh, { reach: DL, ditch: 6 });   // a 6 m ditch bench in cuts: the 12 m terrain mesh then has no vertex up the cut slope beside the pavement
    } else {
      heights[k] = earthworkAt(h, y[bi] - 0.15, bd - halfSh, R);
    }
    ctx.cells++;
    const bench = r.design && bd <= halfSh + 6 && Math.abs(heights[k] - (yy - bed)) < 0.05;
    if (bd <= lockLim || bench) {
      mine.push(k);
      surf[k] = (r.design ? yy : y[bi]) + (r.design ? SURFACE_LIFT : 0.03);
    }
  }
  for (let mi = 0; mi < mine.length; mi++) lock[mine[mi]] = 1;
  ctx.done++;
}

function finishGradeRoads(ctx: GradeRoadsCtx): GradeStats {
  return { roads: ctx.done, cells: ctx.cells, steepBefore: ctx.steepBefore, steepAfter: ctx.steepAfter, ms: Math.round(performance.now() - ctx.t0) };
}

/** a quick corridor test: points with a radius, hashed on a 40 m grid */
/** how far the ground may be raised beside these lines: not at all within `flat` metres of a line's edge, then no steeper than a street may climb. The streets that
 * ran from there straight up the circuit's hill are closed (civil/hillWall.ts) */
export function raiseBeside(lines: { xz: number[][]; half: number }[], flat = 34, slope = 0.1, reach = 280): (x: number, z: number) => number {
  const C = 40, R = Math.ceil(reach / C), h = new Map<number, number[]>();
  for (const l of lines) for (const p of l.xz) { const k = Math.floor(p[0] / C) * 8192 + Math.floor(p[1] / C); let a = h.get(k); if (!a) h.set(k, (a = [])); a.push(p[0], p[1], l.half); }
  return (x, z) => {
    const cx = Math.floor(x / C), cz = Math.floor(z / C); let d = Infinity;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const q = h.get((cx + a) * 8192 + cz + b); if (q) for (let k = 0; k < q.length; k += 3) d = Math.min(d, Math.hypot(q[k] - x, q[k + 1] - z) - q[k + 2]); }
    return d >= reach ? Infinity : Math.max(0, d - flat) * slope;
  };
}
export function corridor(lines: { xz: number[][]; r: number }[]): (x: number, z: number) => boolean {
  const C = 40, h = new Map<number, number[]>();
  for (const l of lines) for (let i = 0; i < l.xz.length - 1; i++) {
    const a = l.xz[i], b = l.xz[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 10));
    for (let k = 0; k <= n; k++) {
      const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n;
      const key = Math.floor(x / C) * 8192 + Math.floor(z / C);
      let arr = h.get(key); if (!arr) { arr = []; h.set(key, arr); } arr.push(x, z, l.r);
    }
  }
  return (x, z) => {
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const arr = h.get((cx + a) * 8192 + cz + b); if (!arr) continue;
      for (let k = 0; k < arr.length; k += 3) { const dx = arr[k] - x, dz = arr[k + 1] - z; if (dx * dx + dz * dz < arr[k + 2] * arr[k + 2]) return true; }
    }
    return false;
  };
}

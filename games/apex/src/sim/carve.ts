import { type P2, pointInPoly } from './geom';
import type { AirportLayout } from './airport';
import type { RailProfile } from './railProfile';
import { GRID } from '../grid';
import { landsideRoads, landsideSites } from './halcyon';

/**
 * Cut and fill: grade the height map (metres, 1 sample per `mpp`) for railway beds and the airfield before the terrain is meshed,
 * the way carveShoreline does for the shoreline highway. The terrain mesh has a vertex every 24 m, so flat beds must be wider than that.
 */
const smooth = (t: number): number => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export interface RailCarve { profile: RailProfile; double: boolean; /** a city line: its boxes lie under streets and yards, no earth is banked over them */ city?: boolean }

/** bed half-width: 14 m single, 17 m double; the slope out to natural ground takes another 38 m */
export const railFlat = (double: boolean): number => (double ? 17 : 14);
const RAIL_REACH = 38;

export function carveRail(heights: Float32Array, W: number, H: number, mpp: number, lines: RailCarve[]): number {
  const CELL = 24;
  const R = 17 + RAIL_REACH;
  const radCells = Math.ceil(R / CELL);
  const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
  // Flat stride-4 arrays per 24 m cell: [x, z, y, flat, ...] — zero per-sample object GC
  const cells = new Map<number, number[]>();
  const ends = new Map<number, [number, number]>();
  const occX: number[] = [], occZ: number[] = [];
  let n = 0;
  for (const l of lines) {
    const P = l.profile, flat = railFlat(l.double);
    for (let i = 0; i < P.pts.length; i++) {
      // only where the track is on the ground (a bridge or tunnel leaves the terrain alone; cuttings up to 7 m and banks up to 8 m are graded); interpolate between samples so there are no gaps
      if (P.mode[i] !== 'ground') continue;
      const j = Math.min(P.pts.length - 1, i + 1);
      const sub = P.mode[j] === 'ground' && j > i ? 3 : 1;
      for (let k = 0; k < sub; k++) {
        const t = k / 3;
        const x = P.pts[i][0] + (P.pts[j][0] - P.pts[i][0]) * t;
        const z = P.pts[i][1] + (P.pts[j][1] - P.pts[i][1]) * t;
        const y = P.y[i] + (P.y[j] - P.y[i]) * t;
        const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
        const key = cellKey(cx, cz);
        let arr = cells.get(key);
        if (!arr) { arr = []; cells.set(key, arr); occX.push(cx); occZ.push(cz); }
        arr.push(x, z, y, flat);
        // the last open point before a tunnel mouth, with the way into the hill
        const into = k === 0 && P.mode[j] === 'tunnel' ? 1 : k === 0 && i > 0 && P.mode[i - 1] === 'tunnel' ? -1 : 0;
        if (into) { const o = P.pts[i + into], L = Math.hypot(o[0] - x, o[1] - z) || 1; ends.set(x * 7919 + z, [(o[0] - x) / L, (o[1] - z) / L]); }
        n++;
      }
    }
  }
  if (!n) return 0;

  // Expand only occupied 24 m rail cells by ±radCells instead of scanning millions of empty bbox pixels
  const active = new Set<number>();
  const actX: number[] = [], actZ: number[] = [];
  for (let o = 0; o < occX.length; o++) {
    const ox = occX[o], oz = occZ[o];
    for (let dz = -radCells; dz <= radCells; dz++) {
      for (let dx = -radCells; dx <= radCells; dx++) {
        const cx = ox + dx, cz = oz + dz;
        const key = cellKey(cx, cz);
        if (!active.has(key)) { active.add(key); actX.push(cx); actZ.push(cz); }
      }
    }
  }

  let touched = 0;
  const maxR2 = R * R;
  const cand: number[] = [];
  for (let a = 0; a < actX.length; a++) {
    const cx = actX[a], cz = actZ[a];
    const minWx = cx * CELL, maxWx = minWx + CELL;
    const minWz = cz * CELL, maxWz = minWz + CELL;
    const ix0 = Math.max(0, Math.floor((minWx - GRID.ox) / mpp + W / 2));
    const ix1 = Math.min(W - 1, Math.ceil((maxWx - GRID.ox) / mpp + W / 2));
    const iz0 = Math.max(0, Math.floor((minWz - GRID.oz) / mpp + H / 2));
    const iz1 = Math.min(H - 1, Math.ceil((maxWz - GRID.oz) / mpp + H / 2));
    if (ix0 > ix1 || iz0 > iz1) continue;

    cand.length = 0;
    for (let dz = -radCells; dz <= radCells; dz++) {
      for (let dx = -radCells; dx <= radCells; dx++) {
        const arr = cells.get(cellKey(cx + dx, cz + dz));
        if (!arr) continue;
        for (let m = 0; m < arr.length; m++) cand.push(arr[m]);
      }
    }
    const cLen = cand.length;
    if (!cLen) continue;

    for (let iz = iz0; iz <= iz1; iz++) {
      const z = ((iz - H / 2) * mpp) + GRID.oz;
      if (Math.floor(z / CELL) !== cz) continue;
      const row = iz * W;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = ((ix - W / 2) * mpp) + GRID.ox;
        if (Math.floor(x / CELL) !== cx) continue;
        const k = row + ix;
        if (heights[k] < 2.6) continue;                                       // never fill the river: a rail crossing water is a bridge or a tunnel, not a bank across it
        let best2 = maxR2 + 1e-3, by = 0, bflat = 0, bm = -1;
        for (let m = 0; m < cLen; m += 4) {
          const ddx = cand[m] - x, ddz = cand[m + 1] - z;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 < best2) { best2 = d2; by = cand[m + 2]; bflat = cand[m + 3]; bm = m; }
        }
        const lim = bflat + RAIL_REACH;
        if (best2 > lim * lim) continue;
        // past a tunnel mouth the hill stands: the open cutting stops at the portal's face
        const e = ends.get(cand[bm] * 7919 + cand[bm + 1]);
        if (e && (x - cand[bm]) * e[0] + (z - cand[bm + 1]) * e[1] > mpp * 1.1) continue;
        const best = Math.sqrt(best2);
        const w = 1 - smooth((best - bflat) / RAIL_REACH);
        heights[k] = heights[k] * (1 - w) + (by - 0.25) * w;
        touched++;
      }
    }
  }
  return touched;
}

/**
 * The track kept open after every other earthwork: roads, scenic banks and venues are graded once the railway has dug its bed, and their side slopes ran
 * over it (the rails went into the hillside beside the coast highway). Ground above the bed comes down to it, with cut slopes of 1 in 1.6 back up; pavement
 * and its shoulder are never touched. Where a road's cutting took the bank from under the track the bank is put back.
 */
export function clearTrack(heights: Float32Array, W: number, H: number, mpp: number, lines: RailCarve[], roadGap?: (x: number, z: number) => number): number {
  const top = new Map<number, number>(), floor = new Map<number, [number, number]>();
  for (const l of lines) {
    const P = l.profile, bed = (l.double ? 6.2 : 3.9) + mpp * 0.75, R = bed + 30, rc = Math.ceil(R / mpp);
    for (let i = 0; i + 1 < P.pts.length; i++) {
      if (P.mode[i] === 'tunnel' || P.mode[i + 1] === 'tunnel') continue;
      const [ax, az] = P.pts[i], ex = P.pts[i + 1][0] - ax, ez = P.pts[i + 1][1] - az, L2 = ex * ex + ez * ez || 1;
      const deep = P.mode.slice(Math.max(0, i - 1), i + 3).every((m) => m === 'bridge'), drop = deep ? 2.4 : 0.35, ci = Math.round((ax - GRID.ox) / mpp + W / 2), cj = Math.round((az - GRID.oz) / mpp + H / 2);
      // a portal's face holds the hill behind it: nothing is dug past the end of the open track
      const shutA = i > 0 && P.mode[i - 1] === 'tunnel', shutB = i + 2 < P.pts.length && P.mode[i + 2] === 'tunnel';
      for (let j = Math.max(0, cj - rc); j <= Math.min(H - 1, cj + rc); j++) for (let q = Math.max(0, ci - rc); q <= Math.min(W - 1, ci + rc); q++) {
        const x = (q - W / 2) * mpp + GRID.ox, z = (j - H / 2) * mpp + GRID.oz, u = ((x - ax) * ex + (z - az) * ez) / L2;
        const over = mpp * 1.1 / Math.sqrt(L2);                                        // the cell the portal's face stands in is open
        if ((shutA && u < -over) || (shutB && u > 1 + over)) continue;
        const t = Math.max(0, Math.min(1, u)), d = Math.hypot(ax + ex * t - x, az + ez * t - z);
        // another line's own bed is its floor (two tracks side by side at different heights: the lower one may not dig the higher one's bank away)
        if (P.mode[i] === 'ground' && d < bed) { const b = P.y[i] + (P.y[i + 1] - P.y[i]) * t - 0.35, k = j * W + q, f = floor.get(k); if (!f || d < f[0]) floor.set(k, [d, b]); }
        if (d > R) continue;
        const y = P.y[i] + (P.y[i + 1] - P.y[i]) * t - drop + Math.max(0, d - bed) / 1.6, k = j * W + q;
        if (heights[k] > y && y < (top.get(k) ?? Infinity)) top.set(k, y);
      }
    }
  }
  // a tunnel's roof under earth: where a road's cutting or a low slope leaves less than the lining's height over the rails, a bank goes over the box
  const cover = new Map<number, number>();
  for (const l of lines) {
    if (l.city) continue;
    const P = l.profile, roof = (l.double ? 7.4 : 4.6) + mpp * 0.6, R = roof + 16, rc = Math.ceil(R / mpp);
    for (let i = 0; i + 1 < P.pts.length; i++) {
      if (P.mode[i] !== 'tunnel' || P.mode[i + 1] !== 'tunnel') continue;
      const [ax, az] = P.pts[i], ex = P.pts[i + 1][0] - ax, ez = P.pts[i + 1][1] - az, L2 = ex * ex + ez * ez || 1, ci = Math.round((ax - GRID.ox) / mpp + W / 2), cj = Math.round((az - GRID.oz) / mpp + H / 2);
      for (let j = Math.max(0, cj - rc); j <= Math.min(H - 1, cj + rc); j++) for (let q = Math.max(0, ci - rc); q <= Math.min(W - 1, ci + rc); q++) {
        const x = (q - W / 2) * mpp + GRID.ox, z = (j - H / 2) * mpp + GRID.oz, t = ((x - ax) * ex + (z - az) * ez) / L2; if (t < 0 || t > 1) continue;
        const d = Math.hypot(ax + ex * t - x, az + ez * t - z); if (d > R) continue;
        const y = P.y[i] + (P.y[i + 1] - P.y[i]) * t + 6.7 - Math.max(0, d - roof) / 1.8, k = j * W + q;
        if (heights[k] < y && heights[k] >= 2.6 && y > (cover.get(k) ?? -1e9) && !top.has(k) && !floor.has(k)) cover.set(k, y);
      }
    }
  }
  let n = 0;
  for (const [k, y] of cover) {
    const x = (k % W - W / 2) * mpp + GRID.ox, z = (Math.floor(k / W) - H / 2) * mpp + GRID.oz, gap = roadGap ? roadGap(x, z) : 1e9;
    if (gap < 2 || heights[k] >= y) continue;
    heights[k] = Math.max(heights[k], y - Math.max(0, 5 - gap) * 0.4); n++;
  }
  for (const [k, want] of top) {
    const y = Math.max(want, floor.get(k)?.[1] ?? -1e9); if (heights[k] <= y) continue;
    const x = (k % W - W / 2) * mpp + GRID.ox, z = (Math.floor(k / W) - H / 2) * mpp + GRID.oz, gap = roadGap ? roadGap(x, z) : 1e9;
    if (gap < 1.5) continue;
    const to = y + (1 - Math.min(1, (gap - 1.5) / 3)) * 5;                      // the road's own shoulder eases into the cut (a height, not a step: run twice it digs no deeper)
    if (heights[k] > to) { heights[k] = to; n++; }
  }
  for (const [k, [d, y]] of floor) {
    if (heights[k] >= y - 0.8 || heights[k] < 2.6) continue;
    const x = (k % W - W / 2) * mpp + GRID.ox, z = (Math.floor(k / W) - H / 2) * mpp + GRID.oz;
    if (roadGap && roadGap(x, z) < 1.5) continue;
    heights[k] = y; n++; void d;
  }
  return n;
}

interface BoundedShape {
  x0: number; z0: number; x1: number; z1: number;
  fn: (x: number, z: number) => number;
}

/** Zero-allocation point-to-polygon distance (identical math to geom.distToPoly, without allocating arrays or cumLen). */
function distToPolyFast(poly: P2[], x: number, z: number): number {
  if (pointInPoly(poly, x, z)) return 0;
  const n = poly.length;
  let best2 = Infinity;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
    let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const ex = a[0] + dx * t - x, ez = a[1] + dz * t - z;
    const d2 = ex * ex + ez * ez;
    if (d2 < best2) best2 = d2;
  }
  return Math.sqrt(best2);
}

function polyBounds(poly: P2[], pad = 0): [number, number, number, number] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const x = poly[i][0], z = poly[i][1];
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return [x0 - pad, z0 - pad, x1 + pad, z1 + pad];
}

function obbBounds(ax: number, az: number, ux: number, uz: number, vx: number, vz: number, u0: number, u1: number, v0: number, v1: number): [number, number, number, number] {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const u of [u0, u1]) for (const v of [v0, v1]) {
    const x = ax + ux * u + vx * v, z = az + uz * u + vz * v;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return [x0, z0, x1, z1];
}

/** shapes that make up the airfield, with conservative AABBs and how far past each the ground is levelled */
function footprint(L: AirportLayout): BoundedShape[] {
  const sh: BoundedShape[] = [];
  const hw = 140, ext = 260;
  {
    const [x0, z0, x1, z1] = obbBounds(L.a[0], L.a[1], L.ux, L.uz, L.vx, L.vz, -ext, L.len + ext, -hw, hw);
    sh.push({
      x0, z0, x1, z1,
      fn: (x, z) => {
        const u = (x - L.a[0]) * L.ux + (z - L.a[1]) * L.uz, v = (x - L.a[0]) * L.vx + (z - L.a[1]) * L.vz;
        const du = Math.max(0, -ext - u, u - (L.len + ext)), dv = Math.max(0, Math.abs(v) - hw);
        return du === 0 && dv === 0 ? 0 : Math.hypot(du, dv);
      },
    });
  }
  for (const t of L.taxiways) {
    if (t.length < 2) continue;
    const [x0, z0, x1, z1] = polyBounds(t, 45);
    const segs = new Float64Array((t.length - 1) * 5);
    for (let i = 0; i < t.length - 1; i++) {
      const a = t[i], b = t[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], invL2 = 1 / (dx * dx + dz * dz || 1);
      segs[i * 5] = a[0]; segs[i * 5 + 1] = a[1]; segs[i * 5 + 2] = dx; segs[i * 5 + 3] = dz; segs[i * 5 + 4] = invL2;
    }
    sh.push({
      x0, z0, x1, z1,
      fn: (x, z) => {
        let best2 = Infinity;
        for (let i = 0; i < segs.length; i += 5) {
          const ax = segs[i], az = segs[i + 1], dx = segs[i + 2], dz = segs[i + 3];
          let k = ((x - ax) * dx + (z - az) * dz) * segs[i + 4];
          if (k < 0) k = 0; else if (k > 1) k = 1;
          const ex = ax + dx * k - x, ez = az + dz * k - z, d2 = ex * ex + ez * ez;
          if (d2 < best2) best2 = d2;
        }
        return best2 <= 45 * 45 ? 0 : Math.sqrt(best2) - 45;
      },
    });
  }
  if (L.apron.length >= 3) {
    const [x0, z0, x1, z1] = polyBounds(L.apron, 0);
    sh.push({ x0, z0, x1, z1, fn: (x, z) => distToPolyFast(L.apron, x, z) });
  }
  if (L.terminal.length >= 3) {
    const [x0, z0, x1, z1] = polyBounds(L.terminal, 70);
    sh.push({ x0, z0, x1, z1, fn: (x, z) => Math.max(0, distToPolyFast(L.terminal, x, z) - 70) });
  }
  for (const h of L.hangars) if (h.length >= 3) {
    const [x0, z0, x1, z1] = polyBounds(h, 50);
    sh.push({ x0, z0, x1, z1, fn: (x, z) => Math.max(0, distToPolyFast(h, x, z) - 50) });
  }
  if (L.halcyon) {
    // the other runways, every apron, building and landside site (garages, lots, the rental centre, the terminal roads)
    for (const R of L.runways.slice(1)) {
      const rh = R.use === 'ga' ? 90 : hw, re = R.use === 'ga' ? 150 : ext;
      const [x0, z0, x1, z1] = obbBounds(R.a[0], R.a[1], R.ux, R.uz, R.vx, R.vz, -re, R.len + re, -rh, rh);
      sh.push({
        x0, z0, x1, z1,
        fn: (x, z) => {
          const u = (x - R.a[0]) * R.ux + (z - R.a[1]) * R.uz, v = (x - R.a[0]) * R.vx + (z - R.a[1]) * R.vz;
          const du = Math.max(0, -re - u, u - (R.len + re)), dv = Math.max(0, Math.abs(v) - rh, v - (R.taxiV + 40));
          return du === 0 && dv === 0 ? 0 : Math.hypot(du, dv);
        },
      });
    }
    for (const a of L.aprons) if (a.length >= 3) {
      const [x0, z0, x1, z1] = polyBounds(a, 0);
      sh.push({ x0, z0, x1, z1, fn: (x, z) => distToPolyFast(a, x, z) });
    }
    for (const b of [...L.buildings, ...landsideSites()]) {
      sh.push({
        x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1,
        fn: (x, z) => {
          const dx = Math.max(0, b.x0 - x, x - b.x1), dz = Math.max(0, b.z0 - z, z - b.z1);
          return dx === 0 && dz === 0 ? 0 : Math.hypot(dx, dz);
        },
      });
    }
    for (const r of landsideRoads()) if (r.id !== 'kipt-freeway' && r.id !== 'kipt-east-access') {
      const pad = r.half + 6;
      const pad2 = pad * pad;
      for (let i = 0; i < r.xz.length - 1; i++) {
        const a = r.xz[i], b = r.xz[i + 1];
        const ax = a[0], az = a[1], dx = b[0] - ax, dz = b[1] - az, invL2 = 1 / (dx * dx + dz * dz || 1);
        sh.push({
          x0: Math.min(ax, b[0]) - pad, z0: Math.min(az, b[1]) - pad,
          x1: Math.max(ax, b[0]) + pad, z1: Math.max(az, b[1]) + pad,
          fn: (x, z) => {
            let k = ((x - ax) * dx + (z - az) * dz) * invL2;
            if (k < 0) k = 0; else if (k > 1) k = 1;
            const ex = ax + dx * k - x, ez = az + dz * k - z, d2 = ex * ex + ez * ez;
            return d2 <= pad2 ? 0 : Math.sqrt(d2) - pad;
          },
        });
      }
    }
  }
  return sh;
}

/** level the airfield; returns the field elevation (metres) and sets it on the layout */
export function carveAirport(heights: Float32Array, W: number, H: number, mpp: number, L: AirportLayout, reach = 150): number {
  const sh = footprint(L);
  const allPts: P2[] = [L.a, L.b, ...L.taxiways.flat(), ...L.apron, ...L.terminal, ...L.hangars.flat(), ...L.runways.flatMap((r) => [r.a, r.b]), ...L.aprons.flat()];
  if (L.halcyon) for (const s of landsideSites()) allPts.push([s.x0, s.z0], [s.x1, s.z1]);
  let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
  for (const p of allPts) { mnx = Math.min(mnx, p[0]); mxx = Math.max(mxx, p[0]); mnz = Math.min(mnz, p[1]); mxz = Math.max(mxz, p[1]); }
  const pad = reach + 300;
  const x0 = Math.max(0, Math.floor(((mnx - pad) - GRID.ox) / mpp + W / 2)), x1 = Math.min(W - 1, Math.ceil(((mxx + pad) - GRID.ox) / mpp + W / 2));
  const z0 = Math.max(0, Math.floor(((mnz - pad) - GRID.oz) / mpp + H / 2)), z1 = Math.min(H - 1, Math.ceil(((mxz + pad) - GRID.oz) / mpp + H / 2));

  // Evaluate distance ONCE per pixel with AABB lower-bound rejection and immediate exit at d === 0
  const bw = x1 - x0 + 1, bh = z1 - z0 + 1;
  const dists = new Float32Array(bw * bh);
  const shLen = sh.length;
  const cap = reach + 1;
  let sum = 0, cnt = 0;
  for (let iz = z0; iz <= z1; iz++) {
    const z = (((iz - H / 2) * mpp) + GRID.oz);
    const dRow = (iz - z0) * bw;
    const hRow = iz * W;
    for (let ix = x0; ix <= x1; ix++) {
      const x = (((ix - W / 2) * mpp) + GRID.ox);
      let best = cap;
      for (let s = 0; s < shLen; s++) {
        const item = sh[s];
        const bx = x < item.x0 ? item.x0 - x : x > item.x1 ? x - item.x1 : 0;
        if (bx >= best) continue;
        const bz = z < item.z0 ? item.z0 - z : z > item.z1 ? z - item.z1 : 0;
        if (bz >= best || bx * bx + bz * bz >= best * best) continue;
        const d = item.fn(x, z);
        if (d < best) {
          best = d;
          if (best <= 0) { best = 0; break; }
        }
      }
      dists[dRow + (ix - x0)] = best;
      if (best <= 0) { sum += heights[hRow + ix]; cnt++; }
    }
  }
  const level = cnt ? sum / cnt : 0;
  for (let iz = z0; iz <= z1; iz++) {
    const dRow = (iz - z0) * bw;
    const hRow = iz * W;
    for (let ix = x0; ix <= x1; ix++) {
      const d = dists[dRow + (ix - x0)];
      if (d > reach) continue;
      const w = 1 - smooth(d / reach), k = hRow + ix;
      heights[k] = heights[k] * (1 - w) + (level - 0.3) * w;
    }
  }
  L.elevation = level;
  return level;
}

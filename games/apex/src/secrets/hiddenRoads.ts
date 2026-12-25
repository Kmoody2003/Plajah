// Hidden roads: back roads in the countryside and the mountains that are not on the map, the satnav or the road signs until a driver finds them, some
// with a secret tunnel through a ridge. Pure (no three.js) so tests run it: the plan (a few waypoints, which spans bore through rock), the design (a
// smooth line every 4 m, a vertical profile held to a grade cap, a little superelevation in the bends, and where a tunnel span really is under cover),
// and the grading of the height grid (a bench under the open road with cut and fill slopes, a narrow cutting under each tunnel that the rock lid in
// hiddenRoadsFx.ts closes over).
//
// A designed road has the ScenicRoad shape (xz, y, bank, half, surface, speed), so buildScenicRoads() lays its carriageway, shoulders, lines and rails.
import { GRID } from '../grid';

export interface HiddenRoadPlan {
  id: string;
  name: string;
  surface: 'paved' | 'gravel';
  half: number;                    // half the carriageway width (m)
  speed: number;                   // design speed (km/h)
  way: [number, number][];         // waypoints (world x, z); the road runs through every one
  tunnels?: [number, number][];    // waypoint spans [a, b] bored straight through: the profile runs level-graded from a to b instead of over the hill
  straight?: boolean;              // true: run straight between waypoints; default: every open span is surveyed (routeWay) to contour the land
  maxGrade?: number;               // open-road grade cap (default 0.10; gravel tracks 0.14)
  y0?: number; y1?: number;        // the heights the ends must meet (the road joined); default the ground there
  note?: string;                   // what is at the end (the reason to find it)
}
export interface HiddenRoad {
  id: string; name: string; surface: 'paved' | 'gravel'; half: number; speed: number;
  xz: number[][]; y: number[]; bank: number[];
  tunnels: { from: number; to: number }[];     // sample ranges under real cover (inclusive)
  lid: number[][];                             // per sample: the natural ground across the road at LID_U offsets (only filled inside tunnels)
  ground: number[];                            // the natural ground on the centre line before grading
  length: number; note?: string;
}

/** ground a hidden road must not use */
export type KeepOff = (x: number, z: number) => boolean;

export const STEP = 4;                 // m between samples
export const COVER = 9;                // m of natural ground over the road for it to count as inside the tunnel (the tube is 7.2 m tall)
export const LID_HALF = 34;            // the rock lid's half width (past the cutting, which is as wide as a 12 m terrain triangle each side)
export const LID_U = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];
const SHOULDER = 1.6, MAX_FILL = 10;

/** a centripetal Catmull-Rom through the waypoints, sampled every STEP metres; seg[i] = the waypoint span the sample is in (fractional) */
export function splineWay(way: [number, number][]): { xz: number[][]; seg: number[] } {
  const P = way;
  const dense: number[][] = [], dseg: number[] = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), n = Math.max(2, Math.ceil(L / 0.5));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]); dseg.push(i + t);
    }
  }
  dense.push([P[P.length - 1][0], P[P.length - 1][1]]); dseg.push(P.length - 1);
  // resample by arc length
  const xz: number[][] = [dense[0]], seg: number[] = [dseg[0]];
  let acc = 0;
  for (let i = 1; i < dense.length; i++) {
    const a = dense[i - 1], b = dense[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let left = d, from = a;
    while (acc + left >= STEP) {
      const need = STEP - acc, f = need / left;
      const q = [from[0] + (b[0] - from[0]) * f, from[1] + (b[1] - from[1]) * f];
      xz.push(q); seg.push(dseg[i - 1] + (dseg[i] - dseg[i - 1]) * (1 - (left - need) / d));
      left -= need; from = q; acc = 0;
    }
    acc += left;
  }
  const last = P[P.length - 1];
  if (Math.hypot(xz[xz.length - 1][0] - last[0], xz[xz.length - 1][1] - last[1]) > 0.5) { xz.push([last[0], last[1]]); seg.push(P.length - 1); }
  return { xz, seg };
}

/** the left normal at sample i (the side a left-hand bend turns toward) */
export function leftNormal(xz: number[][], i: number): [number, number] {
  const a = xz[Math.max(0, i - 1)], b = xz[Math.min(xz.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
  return [-dz / l, dx / l];
}

/** cap the grade: no two neighbours more than g*STEP apart (a backward then forward pass, each clamping toward the last) */
function capGrade(y: number[], g: number, fixed?: (i: number) => boolean): void {
  const c = g * STEP;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < y.length; i++) if (!fixed?.(i)) y[i] = Math.min(y[i - 1] + c, Math.max(y[i - 1] - c, y[i]));
    for (let i = y.length - 2; i >= 0; i--) if (!fixed?.(i)) y[i] = Math.min(y[i + 1] + c, Math.max(y[i + 1] - c, y[i]));
  }
}

/** binary min-heap of [cost, node] */
class Heap { a: number[] = []; b: number[] = [];
  push(c: number, n: number): void { const a = this.a, b = this.b; let i = a.length; a.push(c); b.push(n); while (i > 0) { const p = (i - 1) >> 1; if (a[p] <= c) break; a[i] = a[p]; b[i] = b[p]; i = p; } a[i] = c; b[i] = n; }
  pop(): number { const a = this.a, b = this.b, top = b[0], lc = a.pop()!, ln = b.pop()!; if (a.length) { let i = 0; for (;;) { let m = 2 * i + 1; if (m >= a.length) break; if (m + 1 < a.length && a[m + 1] < a[m]) m++; if (a[m] >= lc) break; a[i] = a[m]; b[i] = b[m]; i = m; } a[i] = lc; b[i] = ln; } return top; }
  get size(): number { return this.a.length; }
}
const MOVES: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

/**
 * Survey a road from a to b the way an engineer would on a contour map: the cheapest line on a 16 m lattice where length costs, climbing costs more,
 * and anything past the grade cap costs a great deal (so the line contours round a hill and switches back up a slope instead of going straight
 * over), and open water is avoided, as is any ground `keepOff` names (a race track). The lattice line is thinned (Douglas-Peucker) to waypoints for the spline.
 */
export function routeWay(a: [number, number], b: [number, number], ground: (x: number, z: number) => number, cap: number, keepOff?: KeepOff): [number, number][] {
  const C = 16, d = Math.hypot(b[0] - a[0], b[1] - a[1]), M = Math.max(500, d * 0.45);
  const x0 = Math.min(a[0], b[0]) - M, z0 = Math.min(a[1], b[1]) - M;
  const NX = Math.ceil((Math.max(a[0], b[0]) + M - x0) / C) + 1, NZ = Math.ceil((Math.max(a[1], b[1]) + M - z0) / C) + 1;
  const h = new Float32Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) h[j * NX + i] = ground(x0 + i * C, z0 + j * C);
  const id = (p: [number, number]) => Math.round((p[1] - z0) / C) * NX + Math.round((p[0] - x0) / C);
  const s = id(a), t = id(b), ti = t % NX, tj = (t / NX) | 0;
  const g = new Float64Array(NX * NZ).fill(Infinity), from = new Int32Array(NX * NZ).fill(-1), done = new Uint8Array(NX * NZ);
  const heap = new Heap(); g[s] = 0; heap.push(0, s);
  while (heap.size) {
    const u = heap.pop(); if (done[u]) continue; done[u] = 1; if (u === t) break;
    const ui = u % NX, uj = (u / NX) | 0;
    for (const [di, dj] of MOVES) {
      const vi = ui + di, vj = uj + dj; if (vi < 0 || vj < 0 || vi >= NX || vj >= NZ) continue;
      const v = vj * NX + vi; if (done[v]) continue;
      const L = C * Math.hypot(di, dj), hv = h[v], hu = h[u];
      const mid = Math.abs(di) + Math.abs(dj) === 3 ? h[(uj + Math.round(dj / 2)) * NX + ui + Math.round(di / 2)] : (hu + hv) / 2;
      const grade = Math.max(Math.abs(mid - hu), Math.abs(hv - mid)) / (L / 2);
      const wet = hv < 1.5 ? 60 : keepOff?.(x0 + vi * C, z0 + vj * C) ? 400 : 0;
      const c = g[u] + L * (1 + 3 * grade + (grade > cap ? 80 * (grade - cap) : 0) + wet);
      if (c < g[v]) { g[v] = c; from[v] = u; heap.push(c + Math.hypot(vi - ti, vj - tj) * C, v); }
    }
  }
  if (from[t] < 0) return [a, b];
  const path: [number, number][] = [];
  for (let u = t; u >= 0; u = from[u]) path.push([x0 + (u % NX) * C, z0 + ((u / NX) | 0) * C]);
  path.reverse(); path[0] = [a[0], a[1]]; path[path.length - 1] = [b[0], b[1]];
  // thin it: Douglas-Peucker to 7 m
  const keep = new Uint8Array(path.length); keep[0] = keep[path.length - 1] = 1;
  const dp = (i: number, j: number) => {
    let bi = -1, bd = 7; const [ax, az] = path[i], [bx, bz] = path[j], L = Math.hypot(bx - ax, bz - az) || 1;
    for (let k = i + 1; k < j; k++) { const dd = Math.abs((path[k][0] - ax) * (bz - az) - (path[k][1] - az) * (bx - ax)) / L; if (dd > bd) { bd = dd; bi = k; } }
    if (bi >= 0) { keep[bi] = 1; dp(i, bi); dp(bi, j); }
  };
  dp(0, path.length - 1);
  return path.filter((_, k) => keep[k]);
}

/** the waypoint list with every open span surveyed; the tunnel spans re-indexed to it */
function surveyed(plan: HiddenRoadPlan, ground: (x: number, z: number) => number, cap: number, keepOff?: KeepOff): { way: [number, number][]; tunnels: [number, number][] } {
  const tw = plan.tunnels ?? [];
  if (plan.straight) return { way: plan.way, tunnels: tw };
  const way: [number, number][] = [plan.way[0]], at: number[] = [0];
  for (let i = 0; i < plan.way.length - 1; i++) {
    const bored = tw.some(([a, b]) => i >= a && i < b);
    const leg = bored ? [plan.way[i], plan.way[i + 1]] : routeWay(plan.way[i], plan.way[i + 1], ground, cap, keepOff);
    way.push(...leg.slice(1)); at.push(way.length - 1);
  }
  return { way, tunnels: tw.map(([a, b]) => [at[a], at[b]] as [number, number]) };
}

export function designHiddenRoad(plan: HiddenRoadPlan, ground: (x: number, z: number) => number, keepOff?: KeepOff): HiddenRoad {
  const sv = surveyed(plan, ground, (plan.maxGrade ?? (plan.surface === 'gravel' ? 0.14 : 0.10)) * 0.85, keepOff);
  plan = { ...plan, way: sv.way, tunnels: sv.tunnels };
  const { xz, seg } = splineWay(plan.way);
  const n = xz.length, g = xz.map((p) => ground(p[0], p[1]));
  const maxG = plan.maxGrade ?? (plan.surface === 'gravel' ? 0.14 : 0.10);
  // the open profile: the ground smoothed over +-40 m (a road rides the land, it does not trace every bump), then the grade cap
  const W = 10, y = g.map((_, i) => { let s = 0, k = 0; for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) { s += g[j]; k++; } return s / k; });
  y[0] = plan.y0 ?? g[0]; y[n - 1] = plan.y1 ?? g[n - 1];                               // the ends meet the road they join
  // bored spans: straight-graded from portal to portal (each portal at the open profile there)
  const spans = (plan.tunnels ?? []).map(([a, b]) => {
    let i0 = seg.findIndex((s) => s >= a); if (i0 < 0) i0 = 0;
    let i1 = n - 1; for (let i = n - 1; i >= 0; i--) if (seg[i] <= b) { i1 = i; break; }
    return [i0, i1] as [number, number];
  });
  for (const [i0, i1] of spans) { const a = y[i0], b = y[i1]; for (let i = i0; i <= i1; i++) y[i] = a + (b - a) * (i - i0) / Math.max(1, i1 - i0); }
  capGrade(y, maxG, (i) => (i === 0 && plan.y0 !== undefined) || (i === n - 1 && plan.y1 !== undefined));
  // tunnels: every run of 60 m or more with real cover over the road (the bored spans, and anywhere else the grade cap left the road deep under a hill)
  const tunnels: { from: number; to: number }[] = [];
  let run = -1;
  // never through a hairpin: where the road folds back past itself (another stretch of it closer than two tubes' width) the legs' tubes would cut
  // through each other, so the fold is an open cutting and the tunnels end either side of it
  const tubeW = 2 * (plan.half + 2.2) + 3;
  const folds = (i: number): boolean => { for (let j = 0; j < n; j++) if (Math.abs(i - j) >= 6 && Math.hypot(xz[i][0] - xz[j][0], xz[i][1] - xz[j][1]) < tubeW) return true; return false; };
  for (let i = 0; i <= n; i++) {
    const covered = i < n && g[i] - y[i] >= COVER && !folds(i);
    if (covered && run < 0) run = i;
    if (!covered && run >= 0) { if ((i - 1 - run) * STEP >= 60) tunnels.push({ from: run, to: i - 1 }); run = -1; }
  }
  const inTun = (i: number) => tunnels.some((t) => i >= t.from - 2 && i <= t.to + 2);
  // superelevation: lean into the bend, none in a tunnel, eased in and out
  const bank = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    if (inTun(i)) continue;
    const a = xz[i - 1], b = xz[i], c = xz[i + 1], d1 = [b[0] - a[0], b[1] - a[1]], d2 = [c[0] - b[0], c[1] - b[1]];
    const cross = (d1[0] * d2[1] - d1[1] * d2[0]) / (Math.hypot(...d1) * Math.hypot(...d2) || 1);
    bank[i] = Math.max(-0.07, Math.min(0.07, (cross / STEP) * 7));
  }
  for (let pass = 0; pass < 3; pass++) for (let i = 1; i < n - 1; i++) bank[i] = (bank[i - 1] + 2 * bank[i] + bank[i + 1]) / 4;
  // the natural ground across the road over each tunnel (the rock lid follows it)
  const lid: number[][] = xz.map((p, i) => {
    if (!tunnels.some((t) => i >= t.from - 3 && i <= t.to + 3)) return [];
    const [nx, nz] = leftNormal(xz, i);
    return LID_U.map((u) => ground(p[0] + nx * u * LID_HALF, p[1] + nz * u * LID_HALF));
  });
  return { id: plan.id, name: plan.name, surface: plan.surface, half: plan.half, speed: plan.speed, xz, y, bank, tunnels, lid, ground: g, length: (n - 1) * STEP, note: plan.note };
}

/** the road surface at sample i, lateral offset s along the left normal (the inside of a bend is low) */
export const surfAt = (r: HiddenRoad, i: number, s: number): number => r.y[i] - Math.max(-r.half, Math.min(r.half, s)) * Math.tan(r.bank[i]);
export const inTunnel = (r: HiddenRoad, i: number): boolean => r.tunnels.some((t) => i >= t.from && i <= t.to);

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Grade the height grid to the hidden roads. Open road: a flat bench (carriageway, shoulder and a cell of clearance) at the banked surface, then
 * cut or fill slopes back to the land (wider the deeper). Tunnel: only a narrow cutting at road level with steep sides; the rock lid closes it.
 * Returns the bench cells (the later road grading pass must leave them alone).
 */
export function carveHiddenRoads(heights: Float32Array, W: number, H: number, mpp: number, roads: HiddenRoad[]): Uint8Array {
  const flatMask = new Uint8Array(W * H);
  type Best = { d: number; target: number; flat: number; blend: number; tunnel: boolean };
  const best = new Map<number, Best>();
  for (const r of roads) {
    const n = r.xz.length;
    for (let i = 0; i < n - 1; i++) {
      const a = r.xz[i], b = r.xz[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1, L = Math.sqrt(L2);
      const tun = inTunnel(r, i) && inTunnel(r, i + 1);
      const flat = tun ? r.half + 3.5 + mpp * 2 : r.half + SHOULDER + mpp * 2.5, reach = flat + (tun ? 6 : 60);   // the terrain mesh is drawn every 2nd cell: a whole 12 m triangle flat each side
      const nx = -dz / L, nz = dx / L;
      const i0 = Math.floor((Math.min(a[0], b[0]) - reach - GRID.ox) / mpp + W / 2), i1 = Math.ceil((Math.max(a[0], b[0]) + reach - GRID.ox) / mpp + W / 2);
      const j0 = Math.floor((Math.min(a[1], b[1]) - reach - GRID.oz) / mpp + H / 2), j1 = Math.ceil((Math.max(a[1], b[1]) + reach - GRID.oz) / mpp + H / 2);
      for (let j = Math.max(0, j0); j <= Math.min(H - 1, j1); j++) for (let ii = Math.max(0, i0); ii <= Math.min(W - 1, i1); ii++) {
        const x = (ii - W / 2) * mpp + GRID.ox, z = (j - H / 2) * mpp + GRID.oz;
        const t = ((x - a[0]) * dx + (z - a[1]) * dz) / L2;
        if (t < -0.02 || t > 1.02) continue;
        const s = (x - a[0]) * nx + (z - a[1]) * nz, d = Math.abs(s);
        if (d > reach) continue;
        const k = j * W + ii, prev = best.get(k);
        if (prev && prev.d <= d) continue;
        const tc = Math.max(0, Math.min(1, t));
        const yc = r.y[i] + (r.y[i + 1] - r.y[i]) * tc, bk = r.bank[i] + (r.bank[i + 1] - r.bank[i]) * tc;
        best.set(k, { d, target: yc - Math.max(-r.half, Math.min(r.half, s)) * Math.tan(bk), flat, blend: 0, tunnel: tun });
      }
    }
  }
  for (const [k, c] of best) {
    const orig = heights[k];
    if (c.d <= c.flat) { if (c.target - orig <= MAX_FILL) heights[k] = c.target; flatMask[k] = 1; continue; }
    const dh = c.target - orig;
    const run = c.tunnel ? 6 : 4 + Math.abs(dh) * (dh > 0 ? 2.2 : 1.3);                   // fill ~1:2, cut ~1:1.3; the tunnel cutting's sides are near vertical
    const u = (c.d - c.flat) / run;
    if (u >= 1) continue;
    const nh = orig + dh * smooth(1 - u);
    heights[k] = c.tunnel ? Math.min(orig, nh) : dh > MAX_FILL ? orig : nh;                     // a deep hollow stays: the road crosses it on piers
  }
  return flatMask;
}

/** sample index nearest a point, and its distance (a coarse search then a refine) */
export function nearestSample(r: HiddenRoad, x: number, z: number): { i: number; d: number } {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < r.xz.length; i += 4) { const d = Math.hypot(r.xz[i][0] - x, r.xz[i][1] - z); if (d < bd) { bd = d; bi = i; } }
  for (let i = Math.max(0, bi - 4); i <= Math.min(r.xz.length - 1, bi + 4); i++) { const d = Math.hypot(r.xz[i][0] - x, r.xz[i][1] - z); if (d < bd) { bd = d; bi = i; } }
  return { i: bi, d: bd };
}

/**
 * A secret tunnel: where a road winds a long way round a hill, a straight bore from one bend to another that saves the most road. Both ends
 * on the road at about the same height (the bore no steeper than 6 %), solid hill all the way between (never a valley under the bore line), at
 * least 25 m of cover at its deepest, 160 to 700 m long. Returns the plan for it (straight, bored end to end), or null when the road has no
 * such hill.
 */
export function findTunnelShortcut(r: HiddenRoad, ground: (x: number, z: number) => number, id: string, name: string): HiddenRoadPlan | null {
  let best: { i: number; j: number; save: number } | null = null;
  const n = r.xz.length;
  for (let i = 10; i < n - 10; i += 2) {
    for (let j = i + 40; j < n - 10; j += 2) {
      const a = r.xz[i], b = r.xz[j], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 160 || d > 700) continue;
      const path = (j - i) * STEP, save = path - d;
      if (save < 250 || (best && save <= best.save)) continue;
      if (Math.abs(r.y[j] - r.y[i]) / d > 0.06) continue;
      let deep = 0, ok = true;
      for (let k = 1; k < 20; k++) {
        const t = k / 20, gy = ground(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t), ly = r.y[i] + (r.y[j] - r.y[i]) * t;
        if ((t > 0.15 && t < 0.85 && gy < ly + 12) || gy < ly - 1) { ok = false; break; }
        deep = Math.max(deep, gy - ly);
      }
      if (!ok || deep < 25) continue;
      best = { i, j, save };
    }
  }
  if (!best) return null;
  const a = r.xz[best.i], b = r.xz[best.j];
  return { id, name, surface: 'paved', half: 3.4, speed: 60, straight: true, way: [[a[0], a[1]], [b[0], b[1]]], tunnels: [[0, 1]], y0: r.y[best.i], y1: r.y[best.j], maxGrade: 0.08, note: `a shortcut that saves ${Math.round(best.save)} m of ${r.name}` };
}

/** the hidden roads (ends near a road they join; snapped to it in the game). Each is surveyed to contour the land; the long way round a hill gets
 *  a secret shortcut tunnel when there is one to be had */
export const HIDDEN_PLANS: HiddenRoadPlan[] = [
  { id: 'smugglers', name: "Smugglers' Road", surface: 'paved', half: 3.4, speed: 70, way: [[-6600, -11200], [-4000, -10250]], note: 'over the range from the coast to Glacier Pass' },
  { id: 'hermit', name: "Hermit's Track", surface: 'gravel', half: 2.6, speed: 40, maxGrade: 0.2, way: [[-3330, -12750], [-2300, -13050]], note: "up to the Hermit's Lookout" },
  { id: 'quarry', name: 'Old Quarry Road', surface: 'gravel', half: 3, speed: 50, maxGrade: 0.16, way: [[3180, -9590], [3550, -12600]], note: 'down to the old quarry' },
  { id: 'miners', name: "Miners' Road", surface: 'paved', half: 3.4, speed: 60, way: [[300, -9900], [200, -12800]], note: 'through the ridge country to the north valley' },
  { id: 'moonshine', name: 'Moonshine Run', surface: 'gravel', half: 2.6, speed: 40, maxGrade: 0.16, way: [[-2244, -2532], [-3336, -492]], note: 'through the woods' },
];

/** design every hidden road on the land as graded so far, the ends snapped onto the roads they join; then the shortcut tunnels */
export function planHiddenRoads(ground: (x: number, z: number) => number, snap: (x: number, z: number) => [number, number] | null, plans = HIDDEN_PLANS, keepOff?: KeepOff): HiddenRoad[] {
  const out: HiddenRoad[] = [];
  for (const p of plans) {
    const a = snap(p.way[0][0], p.way[0][1]) ?? p.way[0], b = snap(p.way[p.way.length - 1][0], p.way[p.way.length - 1][1]) ?? p.way[p.way.length - 1];
    const r = designHiddenRoad({ ...p, way: [a, ...p.way.slice(1, -1), b] }, ground, keepOff);
    out.push(r);
    const sc = findTunnelShortcut(r, ground, p.id + '-tunnel', p.name.replace(/ (Road|Track|Run)$/, '') + ' Tunnel');
    if (sc) { const t = designHiddenRoad(sc, ground, keepOff); if (t.tunnels.length && !t.xz.some((q) => keepOff?.(q[0], q[1]))) out.push(t); }
  }
  return out;
}

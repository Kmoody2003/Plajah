// Shared geometry for the motorsport venues (oval, derby bowls, arena, motorbike courses): closed-path sampling, a nearest-point hash, the ground
// formation a course is graded on, and the solid walls a car is held by. Pure functions, no three.js, so the tests can run them.

export interface P2 { x: number; z: number }
export interface PathPt extends P2 { s: number; tx: number; tz: number; nx: number; nz: number }   // n = (-tz, tx), the tangent turned a quarter turn

/** a closed polyline resampled every `step` metres, with arc length, tangent and left normal at every point */
export function samplePath(pts: P2[], step: number): PathPt[] {
  const out: P2[] = [];
  const n = pts.length;
  let carry = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 1e-6) continue;
    let t = carry === 0 ? 0 : step - carry;
    while (t < L - 1e-9) { out.push({ x: a.x + (b.x - a.x) * t / L, z: a.z + (b.z - a.z) * t / L }); t += step; }
    carry = L - (t - step);
    if (carry >= step - 1e-9) carry = 0;
  }
  if (out.length > 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) < step * 0.5) out.pop();
  const m = out.length;
  let s = 0;
  return out.map((p, i) => {
    const a = out[(i - 1 + m) % m], b = out[(i + 1) % m];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    if (i > 0) s += Math.hypot(p.x - out[i - 1].x, p.z - out[i - 1].z);
    return { x: p.x, z: p.z, s, tx: dx / l, tz: dz / l, nx: -dz / l, nz: dx / l };
  });
}

/** signed curvature at every point from the heading change over +-k points: positive when the path bends toward its normal n */
export function curvature(P: PathPt[], k = 3): number[] {
  const n = P.length, step = n > 1 ? P[1].s - P[0].s : 1, L = Math.max(1e-3, 2 * k * step);
  return P.map((_, i) => {
    const a = P[(i - k + n) % n], b = P[(i + k) % n];
    const ha = Math.atan2(a.tx, a.tz), hb = Math.atan2(b.tx, b.tz);
    let d = hb - ha; d = Math.atan2(Math.sin(d), Math.cos(d));
    return -d / L;                                                   // dT/ds = -n dh/ds for heading h = atan2(tx, tz)
  });
}

/** a moving average around a closed loop */
export function smoothLoop(v: number[], half: number): number[] {
  const n = v.length, out = new Array<number>(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = -half; k <= half; k++) s += v[(i + k + n) % n]; out[i] = s / (2 * half + 1); }
  return out;
}

/** limit the grade between neighbouring points (rise over run) by relaxing peaks and pits toward their neighbours, keeping the loop's mean height */
export function limitGrade(y: number[], step: number, maxGrade: number, iters = 400): number[] {
  const n = y.length, out = y.slice(), lim = maxGrade * step;
  for (let it = 0; it < iters; it++) {
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, d = out[j] - out[i];
      if (Math.abs(d) > lim) { const fix = (Math.abs(d) - lim) / 2 * Math.sign(d); out[i] += fix; out[j] -= fix; worst = Math.max(worst, Math.abs(d) - lim); }
    }
    if (worst < 1e-3) break;
  }
  return out;
}

/** nearest point of a path, through a 24 m hash of its points */
export class PathHash {
  private readonly C = 24;
  private readonly h = new Map<number, number[]>();
  constructor(readonly P: PathPt[]) {
    P.forEach((p, i) => { const k = this.key(Math.floor(p.x / this.C), Math.floor(p.z / this.C)); let a = this.h.get(k); if (!a) { a = []; this.h.set(k, a); } a.push(i); });
  }
  private key(i: number, j: number): number { return (i + 4096) * 8192 + (j + 4096); }
  /** the nearest point index within r (or -1) and the signed offset along its normal n */
  nearest(x: number, z: number, r: number): { i: number; d: number; off: number } {
    const R = Math.ceil(r / this.C), ci = Math.floor(x / this.C), cj = Math.floor(z / this.C);
    let bi = -1, bd = r * r;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      const l = this.h.get(this.key(ci + a, cj + b)); if (!l) continue;
      for (const i of l) { const p = this.P[i], d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    }
    if (bi < 0) return { i: -1, d: Infinity, off: 0 };
    // refine onto the segment either side of the nearest point
    const n = this.P.length, p = this.P[bi];
    let best = { d: Math.sqrt(bd), off: (x - p.x) * p.nx + (z - p.z) * p.nz, t: 0, i: bi };
    for (const j of [bi, (bi - 1 + n) % n]) {
      const a = this.P[j], q = this.P[(j + 1) % n], tx = q.x - a.x, tz = q.z - a.z, L2 = tx * tx + tz * tz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * tx + (z - a.z) * tz) / L2)), px = a.x + tx * t, pz = a.z + tz * t, d = Math.hypot(x - px, z - pz);
      if (d < best.d) { const nx = a.nx + (q.nx - a.nx) * t, nz = a.nz + (q.nz - a.nz) * t; best = { d, off: (x - px) * nx + (z - pz) * nz, t, i: t > 0.5 ? (j + 1) % n : j }; }
    }
    return { i: best.i, d: best.d, off: best.off };
  }
}

export interface HeightGrid { heights: Float32Array; W: number; H: number; mpp: number; ox: number; oz: number }

export function gridAt(g: HeightGrid, i: number, j: number): { x: number; z: number } { return { x: (i - g.W / 2) * g.mpp + g.ox, z: (j - g.H / 2) * g.mpp + g.oz }; }
/** every height cell within r of (x, z) */
export function eachCell(g: HeightGrid, x: number, z: number, r: number, fn: (k: number, cx: number, cz: number) => void): void {
  const i0 = Math.max(0, Math.floor((x - r - g.ox) / g.mpp + g.W / 2)), i1 = Math.min(g.W - 1, Math.ceil((x + r - g.ox) / g.mpp + g.W / 2));
  const j0 = Math.max(0, Math.floor((z - r - g.oz) / g.mpp + g.H / 2)), j1 = Math.min(g.H - 1, Math.ceil((z + r - g.oz) / g.mpp + g.H / 2));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const c = gridAt(g, i, j); fn(j * g.W + i, c.x, c.z); }
}
/** bilinear height of the raw grid */
export function gridHeight(g: HeightGrid, x: number, z: number): number {
  const fx = Math.max(0, Math.min(g.W - 1.001, (x - g.ox) / g.mpp + g.W / 2)), fz = Math.max(0, Math.min(g.H - 1.001, (z - g.oz) / g.mpp + g.H / 2));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * g.W + i, h = g.heights;
  return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + g.W] * (1 - u) + h[k + g.W + 1] * u) * v;
}

const ease = (t: number): number => { const c = Math.max(0, Math.min(1, t)); return 1 - c * c * (3 - 2 * c); };

/** grade the ground for a course: flat at the design level - `sink` within `flat` metres of the line, cut and fill eased back to the natural ground over
 *  `blend` more; the nearest course point sets the level (a cell between two legs takes the closer one). Raw height units; run before the terrain is meshed. */
export function carveFormation(g: HeightGrid, P: PathPt[], ys: number[], flat: number, blend: number, sink: number): { cut: number; filled: number } {
  const n = g.W * g.H, R = flat + blend;
  const best = new Float32Array(n).fill(1e9), lvl = new Float32Array(n);
  P.forEach((p, i) => eachCell(g, p.x, p.z, R, (k, cx, cz) => { const d = Math.hypot(cx - p.x, cz - p.z); if (d < best[k]) { best[k] = d; lvl[k] = ys[i] - sink; } }));
  let cut = 0, filled = 0;
  for (let k = 0; k < n; k++) {
    if (best[k] > R) continue;
    const w = best[k] <= flat ? 1 : ease((best[k] - flat) / blend), h = g.heights[k], t = lvl[k];
    if (h < 1.6 && t > h) continue;                                    // never build ground up out of the water
    const nh = h + (t - h) * w;
    if (nh > h) filled++; else if (nh < h) cut++;
    g.heights[k] = nh;
  }
  return { cut, filled };
}

/** a solid wall: a run of points (closed or open), how high it stands over `base`, and how thick it is */
export interface Wall { pts: P2[]; closed: boolean; top: number; base: number; half: number; id?: string; enabled?: () => boolean }
interface Seg { ax: number; az: number; bx: number; bz: number; w: Wall }

/** every wall segment in a 16 m hash; `hit` finds how far a point is inside any wall and which way is out */
export class WallSet {
  private readonly C = 16;
  private readonly h = new Map<number, Seg[]>();
  readonly walls: Wall[] = [];
  add(w: Wall): void {
    this.walls.push(w);
    const n = w.pts.length, m = w.closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = w.pts[i], b = w.pts[(i + 1) % n], s: Seg = { ax: a.x, az: a.z, bx: b.x, bz: b.z, w };
      const i0 = Math.floor((Math.min(a.x, b.x) - w.half - 2) / this.C), i1 = Math.floor((Math.max(a.x, b.x) + w.half + 2) / this.C);
      const j0 = Math.floor((Math.min(a.z, b.z) - w.half - 2) / this.C), j1 = Math.floor((Math.max(a.z, b.z) + w.half + 2) / this.C);
      for (let ii = i0; ii <= i1; ii++) for (let jj = j0; jj <= j1; jj++) { const k = (ii + 4096) * 8192 + jj + 4096; let l = this.h.get(k); if (!l) { l = []; this.h.set(k, l); } l.push(s); }
    }
  }
  /** the deepest penetration of point (x, y, z) into any enabled wall: depth and the unit direction INTO the wall (push the point back along -dir) */
  hit(x: number, y: number, z: number): { d: number; ux: number; uz: number } {
    const l = this.h.get((Math.floor(x / this.C) + 4096) * 8192 + Math.floor(z / this.C) + 4096);
    let worst = 0, ux = 0, uz = 0;
    if (!l) return { d: 0, ux, uz };
    for (const s of l) {
      if (s.w.enabled && !s.w.enabled()) continue;
      if (y > s.w.base + s.w.top || y < s.w.base - 3) continue;       // over the wall (a jump) or far below it
      const tx = s.bx - s.ax, tz = s.bz - s.az, L2 = tx * tx + tz * tz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * tx + (z - s.az) * tz) / L2));
      const px = s.ax + tx * t, pz = s.az + tz * t, dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
      const pen = s.w.half - d;
      if (pen > worst && d > 1e-4) { worst = pen; ux = -dx / d; uz = -dz / d; }
    }
    return { d: worst, ux, uz };
  }
}

/** a rounded rectangle (centre, rotation, half sizes, corner radius) as points every ~step metres, counter-clockwise seen from above */
export function roundedRect(cx: number, cz: number, rot: number, hw: number, hd: number, r: number, step = 3): P2[] {
  const out: P2[] = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  const corners: [number, number, number][] = [[hw - r, hd - r, 0], [-(hw - r), hd - r, Math.PI / 2], [-(hw - r), -(hd - r), Math.PI], [hw - r, -(hd - r), 1.5 * Math.PI]];
  for (const [ux, uz, a0] of corners) {
    const k = Math.max(2, Math.ceil((Math.PI / 2 * r) / step));
    for (let q = 0; q <= k; q++) { const a = a0 + (q / k) * Math.PI / 2, lx = ux + Math.cos(a) * r, lz = uz + Math.sin(a) * r; out.push({ x: cx + lx * c + lz * s, z: cz - lx * s + lz * c }); }
  }
  return out;
}

/** inside a rotated rectangle (with a margin) */
export function inRect(x: number, z: number, cx: number, cz: number, rot: number, hw: number, hd: number, pad = 0): boolean {
  const dx = x - cx, dz = z - cz, c = Math.cos(rot), s = Math.sin(rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) <= hw + pad && Math.abs(lz) <= hd + pad;
}
/** world point from a rectangle's local coordinates (the same frame as inRect and the city items: x across, z along) */
export function rectPt(cx: number, cz: number, rot: number, lx: number, lz: number): P2 {
  const c = Math.cos(rot), s = Math.sin(rot);
  return { x: cx + lx * c + lz * s, z: cz - lx * s + lz * c };
}

/**
 * Vertical design of a closed race course (the Ironworks civil pass, 2026-12): a smoothing-spline profile over the ground with hard levels for the
 * bridge decks and underpass floors, and the clearance sums for the structures that cross it. Pure (no three.js): tests/courseProfile.test.ts.
 */
import type { GradeFeature } from './industrialCircuit';

/** a fixed level on a closed profile: the points within `flat` metres (along the line) of point `k` are held at `y` (a bridge deck, an underpass floor);
 *  for `free` metres beyond that the ground has no say (the approach is whatever the vertical curves make it); `up` keeps the higher of two overlapping
 *  levels (bridges), else the lower (underpasses) */
export interface ProfileFix { k: number; y: number; flat: number; free: number; up: boolean; /** the ground's weight over the free stretch (0: none) */ freeW?: number;
  /** a clearance, not a level: a bridge's deck at least `y`, an underpass floor at most `y` (it may go further if that makes for easier curves) */ bound?: boolean }

/**
 * The vertical design of a closed course, the way a highway engineer fits one: the road follows the ground (each point's ground height, weighted by the
 * length it stands for) but pays for every bit of vertical curvature (lambda * the second derivative squared, per metre), so it rides over the 12 m
 * height grid's ripples and mini humps instead of tracing them, and every grade change is a vertical curve: no kinks, no humps where a ramp meets the
 * ground, curvature continuous (a smoothing spline). Fixed levels (bridge decks, underpass floors) are hard; a floor (`minY`: the inlet's water) is
 * enforced by fixing whatever dips under it and solving again. Lambda ~ (cutoff wavelength / 2 pi)^4: 6.4e4 leaves the land's shape longer than
 * ~100 m and takes out everything shorter. Pure (tests/industrialProfile.test.ts).
 */
export function designClosedProfile(P: { x: number; z: number }[], data: number[], fixes: ProfileFix[], o: { lambda?: number; minY?: number } = {}): number[] {
  const n = P.length, lam = o.lambda ?? 6.4e4, minY = o.minY ?? -Infinity;
  if (n < 5) return data.slice();
  const h = new Float64Array(n), cum = new Float64Array(n);
  for (let i = 0; i < n; i++) h[i] = Math.max(0.5, Math.hypot(P[(i + 1) % n].x - P[i].x, P[(i + 1) % n].z - P[i].z));
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + h[i - 1];
  const total = cum[n - 1] + h[n - 1];
  const along = (i: number, k: number): number => { const d = Math.abs(cum[i] - cum[k]); return Math.min(d, total - d); };
  const len = new Float64Array(n), ca = new Float64Array(n), cb = new Float64Array(n), cc = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h0 = h[(i - 1 + n) % n], h1 = h[i];
    len[i] = (h0 + h1) / 2; ca[i] = 2 / (h0 * (h0 + h1)); cc[i] = 2 / (h1 * (h0 + h1)); cb[i] = -(ca[i] + cc[i]);
  }
  const w = new Float64Array(n).fill(1), d = Float64Array.from(data), hard = new Uint8Array(n);
  const fixedY = new Float64Array(n), bound = new Int8Array(n), boundY = new Float64Array(n);   // bound: +1 at least boundY, -1 at most
  for (const f of fixes) for (let i = 0; i < n; i++) {
    const s = along(i, f.k);
    if (s <= f.flat && f.bound) {
      const y = bound[i] ? (f.up ? Math.max(boundY[i], f.y) : Math.min(boundY[i], f.y)) : f.y;
      bound[i] = f.up ? 1 : -1; boundY[i] = y; d[i] = y; w[i] = f.freeW ?? 1;
    } else if (s <= f.flat) { fixedY[i] = hard[i] ? (f.up ? Math.max(fixedY[i], f.y) : Math.min(fixedY[i], f.y)) : f.y; hard[i] = 1; }
    else if (s <= f.flat + f.free && !bound[i]) w[i] = Math.min(w[i], f.freeW ?? 0);
  }
  for (let i = 0; i < n; i++) if (hard[i]) d[i] = fixedY[i];
  const y = Float64Array.from(d);
  const A = (x: Float64Array, out: Float64Array): void => {
    for (let i = 0; i < n; i++) out[i] = w[i] * len[i] * x[i];
    for (let r = 0; r < n; r++) {
      const im = (r - 1 + n) % n, ip = (r + 1) % n, s = lam * len[r] * (ca[r] * x[im] + cb[r] * x[r] + cc[r] * x[ip]);
      out[im] += ca[r] * s; out[r] += cb[r] * s; out[ip] += cc[r] * s;
    }
  };
  const solve = (): void => {
    // conjugate gradients on the free points (the fixed ones are the boundary values)
    const r = new Float64Array(n), p = new Float64Array(n), Ap = new Float64Array(n);
    A(y, Ap);
    let rr = 0, bb = 0;
    for (let i = 0; i < n; i++) { if (hard[i]) continue; const b = w[i] * len[i] * d[i]; r[i] = b - Ap[i]; p[i] = r[i]; rr += r[i] * r[i]; bb += b * b; }
    const tol = 1e-20 * Math.max(1, bb);
    for (let it = 0; it < 6000 && rr > tol; it++) {
      A(p, Ap);
      let pAp = 0; for (let i = 0; i < n; i++) if (!hard[i]) pAp += p[i] * Ap[i];
      if (!(pAp > 0)) break;
      const al = rr / pAp; let rr2 = 0;
      for (let i = 0; i < n; i++) { if (hard[i]) continue; y[i] += al * p[i]; r[i] -= al * Ap[i]; rr2 += r[i] * r[i]; }
      const be = rr2 / rr; rr = rr2;
      for (let i = 0; i < n; i++) p[i] = hard[i] ? 0 : r[i] + be * p[i];
    }
  };
  solve();
  for (let pass = 0; pass < 12; pass++) {
    let bad = 0;
    for (let i = 0; i < n; i++) {
      if (hard[i]) continue;
      if (y[i] < minY - 1e-3) { hard[i] = 1; d[i] = y[i] = minY; bad++; }
      else if (bound[i] > 0 && y[i] < boundY[i] - 1e-3) { hard[i] = 1; d[i] = y[i] = boundY[i]; bad++; }
      else if (bound[i] < 0 && y[i] > boundY[i] + 1e-3) { hard[i] = 1; d[i] = y[i] = boundY[i]; bad++; }
    }
    if (!bad) break;
    solve();
  }
  return Array.from(y);
}

/** the polished Ironworks profile: the old design's intent kept (each bridge deck and underpass floor a level held 18 m either side of its crossing, the
 *  ramps eased to it, nothing under the water's 3.6 m, no grade over 8 %: a gully or the inlet's edge is bridged at that grade by lifting its low side),
 *  then fitted with designClosedProfile so the 12 m grid's ripples, the mini humps and the kinks where an 8 % line meets the ground or a ramp meets the
 *  land become vertical curves; the levels are hard, the ramps only lightly held (their shape is the curves'). `levels`: what each feature crosses */
export function polishedProfile(P: { x: number; z: number }[], grade: GradeFeature[], ground: (x: number, z: number) => number, o: { lambda?: number; gradeMax?: number; /** what each feature crosses, where it is known better than the ground there (the railway's own rail-head height) */ levels?: (number | undefined)[] } = {}): { ys: number[]; levels: number[] } {
  const n = P.length, FLAT = 18, G = o.gradeMax ?? 0.08;
  const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
  const total = cum[n - 1] + Math.hypot(P[0].x - P[n - 1].x, P[0].z - P[n - 1].z);
  const along = (i: number, k: number): number => { const d = Math.abs(cum[i] - cum[k]); return Math.min(d, total - d); };
  const data = P.map((p) => ground(p.x, p.z));
  const levels = grade.map((f, j) => o.levels?.[j] ?? ground(f.at[0], f.at[1]));
  const fixes: ProfileFix[] = grade.map((f, j) => {
    let k = 0, bd = 1e18; P.forEach((p, i) => { const q = (p.x - f.at[0]) ** 2 + (p.z - f.at[1]) ** 2; if (q < bd) { bd = q; k = i; } });
    const y = f.kind === 'bridge' ? levels[j] + f.clear + 1.3 : levels[j] - f.clear - 1.4;
    return { k, y, flat: FLAT, free: f.ramp, up: f.kind === 'bridge', freeW: 0.15, bound: true };
  });
  const ys = data.slice(), hard = new Uint8Array(n), dig = new Uint8Array(n);    // dig: an underpass's approach (cut down to 8 %, never lifted)
  fixes.forEach((f) => {
    for (let i = 0; i < n; i++) {
      const d = along(i, f.k); if (d > FLAT + f.free) continue;
      if (d <= FLAT) hard[i] = 1; else if (!f.up) dig[i] = 1;
      const w = d <= FLAT ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (d - FLAT) / f.free), cand = data[i] + (f.y - data[i]) * w;
      ys[i] = f.up ? Math.max(ys[i], cand) : Math.min(ys[i], cand);
    }
  });
  for (let i = 0; i < n; i++) ys[i] = Math.max(ys[i], 3.6);
  const lim = (a: number, b: number): void => {
    const d = G * Math.hypot(P[b].x - P[a].x, P[b].z - P[a].z);
    if (hard[b]) return;
    if (dig[b]) { if (hard[a] || dig[a]) ys[b] = Math.min(ys[b], ys[a] + d); }                // out of an underpass: never steeper than 8 % up from its floor
    else ys[b] = Math.max(ys[b], ys[a] - d);                                                  // elsewhere: lift the low side (a gully, the inlet's edge)
  };
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i < n + 1; i++) lim((i - 1) % n, i % n);
    for (let i = n - 1; i >= 0; i--) lim((i + 1) % n, i);
  }
  return { ys: designClosedProfile(P, ys, fixes, { minY: 3.6, lambda: o.lambda ?? 1.2e5 }), levels };
}

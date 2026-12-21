// City street regrade: the city's streets lie on the terrain itself (painted on it), so a street is as steep as the hill under it. A real city was
// graded when it was laid out: the streets were cut and filled to a grade a loaded wagon (and later a bus) could take, and the hills stayed as hills,
// just softer. This grades the terrain under the city's streets to each street class's cap, and blends the cut and fill out into the blocks.
//
// On the street corridors (a cell within the street's half width plus a verge) the ground is replaced by the mean of its upper and lower
// Lipschitz envelopes at the class's grade, measured along the corridors only: wherever the street was already within the cap the two envelopes
// are the ground itself and nothing changes; where it was steeper the street is cut at the top and filled at the foot, symmetrically, to exactly
// the cap. Beyond the corridor the change fades out over `blend` metres, so the blocks between the streets keep their hill.

export interface CityRun { c: string; p: number[][] }
export interface RegradeOpts {
  /** the grid's centre in the world (GRID.ox / GRID.oz in region.ts) */
  ox?: number; oz?: number;
  /** grade cap per city street class (rise over run); classes not listed are left alone (freeway and ramp run on their own structures) */
  caps?: Record<string, number>;
  /** half width of the corridor graded, beyond each street's centre line (m) */
  half?: Record<string, number>;
  /** the cut and fill fade out over this distance beyond the corridor (m) */
  blend?: number;
  /** cells (world x, z) that must not change: the circuit, trenches, pads already carved */
  keep?: (x: number, z: number) => boolean;
}
export interface RegradeStats { cells: number; changed: number; maxCut: number; maxFill: number }

const DEFAULT_CAPS: Record<string, number> = { street: 0.105, arterial: 0.08 };
const DEFAULT_HALF: Record<string, number> = { street: 12, arterial: 16 };

interface RegradeCtx {
  h: Float32Array;
  W: number;
  H: number;
  mpp: number;
  ox: number;
  oz: number;
  blend: number;
  keep?: (x: number, z: number) => boolean;
  i0: number;
  i1: number;
  j0: number;
  j1: number;
  sw: number;
  sh: number;
  cap: Float32Array;
  fixed: Uint8Array;
  U: Float32Array;
  Lw: Float32Array;
  stats: RegradeStats;
}

function setupRegrade(h: Float32Array, W: number, H: number, mpp: number, runs: CityRun[], o: RegradeOpts = {}): RegradeCtx | null {
  const caps = o.caps ?? DEFAULT_CAPS, halves = o.half ?? DEFAULT_HALF, blend = o.blend ?? 36, ox = o.ox ?? 0, oz = o.oz ?? 0;
  const invMpp = 1 / mpp, halfW = W / 2, halfH = H / 2;

  // Tight sub-rectangle around city streets so working buffers allocate only the city footprint instead of 5x full-region grids (~180 MB saved!)
  let i0 = W, i1 = -1, j0 = H, j1 = -1;
  for (const r of runs) {
    const g = caps[r.c]; if (!g || r.p.length < 2) continue;
    const hw = halves[r.c] ?? 12, rc = Math.ceil(hw / mpp) + 1;
    for (let k = 0; k < r.p.length; k++) {
      const px = (r.p[k][0] - ox) * invMpp + halfW;
      const pz = (r.p[k][1] - oz) * invMpp + halfH;
      const lo = Math.floor(px) - rc, hi = Math.ceil(px) + rc;
      const lz = Math.floor(pz) - rc, hz = Math.ceil(pz) + rc;
      if (lo < i0) i0 = lo; if (hi > i1) i1 = hi;
      if (lz < j0) j0 = lz; if (hz > j1) j1 = hz;
    }
  }
  if (i1 < 0) return null;
  const pad = Math.ceil(blend / mpp) + 1;
  i0 = Math.max(0, i0 - pad); i1 = Math.min(W - 1, i1 + pad);
  j0 = Math.max(0, j0 - pad); j1 = Math.min(H - 1, j1 + pad);
  if (i0 > i1 || j0 > j1) return null;

  const sw = i1 - i0 + 1, sh = j1 - j0 + 1, sn = sw * sh;
  const cap = new Float32Array(sn);
  const fixed = new Uint8Array(sn);
  const mpp2 = mpp * mpp;
  let ci0 = i1, ci1 = i0, cj0 = j1, cj1 = j0, any = false;

  for (const r of runs) {
    const g = caps[r.c]; if (!g || r.p.length < 2) continue;
    const hw = halves[r.c] ?? 12, hw2 = hw * hw, rc = Math.ceil(hw / mpp) + 1;
    for (let k = 0; k < r.p.length - 1; k++) {
      const ax = (r.p[k][0] - ox) * invMpp + halfW, az = (r.p[k][1] - oz) * invMpp + halfH;
      const bx = (r.p[k + 1][0] - ox) * invMpp + halfW, bz = (r.p[k + 1][1] - oz) * invMpp + halfH;
      const lo = Math.max(i0, Math.floor(Math.min(ax, bx)) - rc), hi = Math.min(i1, Math.ceil(Math.max(ax, bx)) + rc);
      const lz = Math.max(j0, Math.floor(Math.min(az, bz)) - rc), hz = Math.min(j1, Math.ceil(Math.max(az, bz)) + rc);
      const dx = bx - ax, dz = bz - az, invL2 = 1 / (dx * dx + dz * dz || 1);
      for (let j = lz; j <= hz; j++) {
        const lRow = (j - j0) * sw - i0;
        const wz = (j - halfH) * mpp + oz;
        for (let i = lo; i <= hi; i++) {
          let t = ((i - ax) * dx + (j - az) * dz) * invL2;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          const ex = i - ax - dx * t, ez = j - az - dz * t;
          if ((ex * ex + ez * ez) * mpp2 > hw2) continue;
          const lc = lRow + i;
          // a kept cell on a street is an anchor: the street is graded to meet it, and it does not move
          if (o.keep && !fixed[lc] && !cap[lc]) {
            if (o.keep((i - halfW) * mpp + ox, wz)) fixed[lc] = 1;
          }
          if (!cap[lc] || g < cap[lc]) cap[lc] = g;
          any = true;
          if (i < ci0) ci0 = i; if (i > ci1) ci1 = i; if (j < cj0) cj0 = j; if (j > cj1) cj1 = j;
        }
      }
    }
  }
  if (!any) return null;

  const U = new Float32Array(sn), Lw = new Float32Array(sn);
  for (let lj = 0; lj < sh; lj++) {
    const hRow = (j0 + lj) * W + i0, lRow = lj * sw;
    for (let li = 0; li < sw; li++) {
      const v = h[hRow + li];
      U[lRow + li] = v;
      Lw[lRow + li] = v;
    }
  }
  return { h, W, H, mpp, ox, oz, blend, keep: o.keep, i0, i1, j0, j1, sw, sh, cap, fixed, U, Lw, stats: { cells: 0, changed: 0, maxCut: 0, maxFill: 0 } };
}

function sweepStep(ctx: RegradeCtx): boolean {
  const { sw, sh, cap, fixed, U, Lw, mpp } = ctx;
  const D1 = mpp, D2 = mpp * Math.SQRT2;
  let moved = false;

  // Forward sweep: (-1,0), (0,-1), (-1,-1), (1,-1)
  for (let lj = 0; lj < sh; lj++) {
    const row = lj * sw, prevRow = row - sw;
    for (let li = 0; li < sw; li++) {
      const c = row + li, g = cap[c];
      if (!g || fixed[c]) continue;
      let uc = U[c], lc = Lw[c];
      if (li > 0) {
        const n = c - 1, gn = cap[n];
        if (gn) {
          const s = (g < gn ? g : gn) * D1;
          if (U[n] + s < uc - 1e-4) { uc = U[n] + s; moved = true; }
          if (Lw[n] - s > lc + 1e-4) { lc = Lw[n] - s; moved = true; }
        }
      }
      if (lj > 0) {
        let n = prevRow + li, gn = cap[n];
        if (gn) {
          const s = (g < gn ? g : gn) * D1;
          if (U[n] + s < uc - 1e-4) { uc = U[n] + s; moved = true; }
          if (Lw[n] - s > lc + 1e-4) { lc = Lw[n] - s; moved = true; }
        }
        if (li > 0) {
          n = prevRow + li - 1; gn = cap[n];
          if (gn) {
            const s = (g < gn ? g : gn) * D2;
            if (U[n] + s < uc - 1e-4) { uc = U[n] + s; moved = true; }
            if (Lw[n] - s > lc + 1e-4) { lc = Lw[n] - s; moved = true; }
          }
        }
        if (li + 1 < sw) {
          n = prevRow + li + 1; gn = cap[n];
          if (gn) {
            const s = (g < gn ? g : gn) * D2;
            if (U[n] + s < uc - 1e-4) { uc = U[n] + s; moved = true; }
            if (Lw[n] - s > lc + 1e-4) { lc = Lw[n] - s; moved = true; }
          }
        }
      }
      U[c] = uc; Lw[c] = lc;
    }
  }

  // Backward sweep: (1,0), (0,1), (1,1), (-1,1)
  for (let lj = sh - 1; lj >= 0; lj--) {
    const row = lj * sw, nextRow = row + sw;
    for (let li = sw - 1; li >= 0; li--) {
      const c = row + li, g = cap[c];
      if (!g || fixed[c]) continue;
      let uc = U[c], lc = Lw[c];
      if (li + 1 < sw) {
        const n = c + 1, gn = cap[n];
        if (gn) {
          const s = (g < gn ? g : gn) * D1;
          if (U[n] + s < uc - 1e-4) { uc = U[n] + s; moved = true; }
          if (Lw[n] - s > lc + 1e-4) { lc = Lw[n] - s; moved = true; }
        }
      }
      if (lj + 1 < sh) {
        let n = nextRow + li, gn = cap[n];
        if (gn) {
          const s = (g < gn ? g : gn) * D1;
          if (U[n] + s < uc - 1e-4) { uc = U[n] + s; moved = true; }
          if (Lw[n] - s > lc + 1e-4) { lc = Lw[n] - s; moved = true; }
        }
        if (li + 1 < sw) {
          n = nextRow + li + 1; gn = cap[n];
          if (gn) {
            const s = (g < gn ? g : gn) * D2;
            if (U[n] + s < uc - 1e-4) { uc = U[n] + s; moved = true; }
            if (Lw[n] - s > lc + 1e-4) { lc = Lw[n] - s; moved = true; }
          }
        }
        if (li > 0) {
          n = nextRow + li - 1; gn = cap[n];
          if (gn) {
            const s = (g < gn ? g : gn) * D2;
            if (U[n] + s < uc - 1e-4) { uc = U[n] + s; moved = true; }
            if (Lw[n] - s > lc + 1e-4) { lc = Lw[n] - s; moved = true; }
          }
        }
      }
      U[c] = uc; Lw[c] = lc;
    }
  }
  return moved;
}

function finishRegrade(ctx: RegradeCtx): RegradeStats {
  const { h, W, H, mpp, ox, oz, blend, keep, i0, j0, sw, sh, cap, fixed, U, Lw, stats } = ctx;
  const sn = sw * sh;
  const D1 = mpp, D2 = mpp * Math.SQRT2;
  const delta = new Float32Array(sn), dist = new Float32Array(sn).fill(Infinity);
  for (let lj = 0; lj < sh; lj++) {
    const lRow = lj * sw, hRow = (j0 + lj) * W + i0;
    for (let li = 0; li < sw; li++) {
      const c = lRow + li;
      if (!cap[c]) continue;
      stats.cells++;
      delta[c] = fixed[c] ? 0 : (U[c] + Lw[c]) * 0.5 - h[hRow + li];
      dist[c] = 0;
    }
  }

  const spreadFwd = (): void => {
    for (let lj = 0; lj < sh; lj++) {
      const row = lj * sw, prevRow = row - sw;
      for (let li = 0; li < sw; li++) {
        const c = row + li;
        let dc = dist[c], vc = delta[c];
        if (li > 0) { const nd = dist[c - 1] + D1; if (nd < dc) { dc = nd; vc = delta[c - 1]; } }
        if (lj > 0) {
          let n = prevRow + li, nd = dist[n] + D1;
          if (nd < dc) { dc = nd; vc = delta[n]; }
          if (li > 0) { n = prevRow + li - 1; nd = dist[n] + D2; if (nd < dc) { dc = nd; vc = delta[n]; } }
          if (li + 1 < sw) { n = prevRow + li + 1; nd = dist[n] + D2; if (nd < dc) { dc = nd; vc = delta[n]; } }
        }
        dist[c] = dc; delta[c] = vc;
      }
    }
  };
  const spreadBwd = (): void => {
    for (let lj = sh - 1; lj >= 0; lj--) {
      const row = lj * sw, nextRow = row + sw;
      for (let li = sw - 1; li >= 0; li--) {
        const c = row + li;
        let dc = dist[c], vc = delta[c];
        if (li + 1 < sw) { const nd = dist[c + 1] + D1; if (nd < dc) { dc = nd; vc = delta[c + 1]; } }
        if (lj + 1 < sh) {
          let n = nextRow + li, nd = dist[n] + D1;
          if (nd < dc) { dc = nd; vc = delta[n]; }
          if (li + 1 < sw) { n = nextRow + li + 1; nd = dist[n] + D2; if (nd < dc) { dc = nd; vc = delta[n]; } }
          if (li > 0) { n = nextRow + li - 1; nd = dist[n] + D2; if (nd < dc) { dc = nd; vc = delta[n]; } }
        }
        dist[c] = dc; delta[c] = vc;
      }
    }
  };
  spreadFwd(); spreadBwd(); spreadFwd();

  const halfW = W / 2, halfH = H / 2, invBlend = 1 / blend;
  for (let lj = 0; lj < sh; lj++) {
    const lRow = lj * sw, hRow = (j0 + lj) * W + i0;
    const wz = ((j0 + lj) - halfH) * mpp + oz;
    for (let li = 0; li < sw; li++) {
      const c = lRow + li, d = dist[c];
      if (!(d < blend) || !delta[c] || fixed[c]) continue;
      if (keep && !cap[c] && keep(((i0 + li) - halfW) * mpp + ox, wz)) continue;
      const t = d * invBlend, w = 1 - t * t * (3 - 2 * t);
      const dv = delta[c] * w;
      if (Math.abs(dv) < 0.01) continue;
      h[hRow + li] += dv;
      if (cap[c]) { stats.changed++; if (dv < -stats.maxCut) stats.maxCut = -dv; if (dv > stats.maxFill) stats.maxFill = dv; }
    }
  }
  return stats;
}

export function regradeCityStreets(h: Float32Array, W: number, H: number, mpp: number, runs: CityRun[], o: RegradeOpts = {}): RegradeStats {
  const ctx = setupRegrade(h, W, H, mpp, runs, o);
  if (!ctx) return { cells: 0, changed: 0, maxCut: 0, maxFill: 0 };
  for (let it = 0; it < 12; it++) if (!sweepStep(ctx)) break;
  return finishRegrade(ctx);
}

/** Browser-friendly async variant that yields between chamfer sweeps so city street grading never blocks the main thread. */
export async function regradeCityStreetsAsync(
  h: Float32Array,
  W: number,
  H: number,
  mpp: number,
  runs: CityRun[],
  o: RegradeOpts = {},
  yieldFn?: () => Promise<void>,
): Promise<RegradeStats> {
  const ctx = setupRegrade(h, W, H, mpp, runs, o);
  if (!ctx) return { cells: 0, changed: 0, maxCut: 0, maxFill: 0 };
  if (yieldFn) await yieldFn();
  for (let it = 0; it < 12; it++) {
    const moved = sweepStep(ctx);
    if (yieldFn) await yieldFn();
    if (!moved) break;
  }
  return finishRegrade(ctx);
}

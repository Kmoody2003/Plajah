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

export function regradeCityStreets(h: Float32Array, W: number, H: number, mpp: number, runs: CityRun[], o: RegradeOpts = {}): RegradeStats {
  const caps = o.caps ?? DEFAULT_CAPS, halves = o.half ?? DEFAULT_HALF, blend = o.blend ?? 36, ox = o.ox ?? 0, oz = o.oz ?? 0;
  const toPx = (x: number, z: number): [number, number] => [(x - ox) / mpp + W / 2, (z - oz) / mpp + H / 2];
  const toW = (i: number, j: number): [number, number] => [(i - W / 2) * mpp + ox, (j - H / 2) * mpp + oz];
  // the corridor mask, with each cell's cap (the strictest street over it)
  const cap = new Float32Array(W * H);                 // 0: not on a corridor
  const fixed = new Uint8Array(W * H);
  let i0 = W, i1 = -1, j0 = H, j1 = -1;
  for (const r of runs) {
    const g = caps[r.c]; if (!g || r.p.length < 2) continue;
    const hw = halves[r.c] ?? 12, rc = Math.ceil(hw / mpp) + 1;
    for (let k = 0; k < r.p.length - 1; k++) {
      const [ax, az] = toPx(r.p[k][0], r.p[k][1]), [bx, bz] = toPx(r.p[k + 1][0], r.p[k + 1][1]);
      const lo = Math.max(0, Math.floor(Math.min(ax, bx)) - rc), hi = Math.min(W - 1, Math.ceil(Math.max(ax, bx)) + rc);
      const lz = Math.max(0, Math.floor(Math.min(az, bz)) - rc), hz = Math.min(H - 1, Math.ceil(Math.max(az, bz)) + rc);
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      for (let j = lz; j <= hz; j++) for (let i = lo; i <= hi; i++) {
        const t = Math.max(0, Math.min(1, ((i - ax) * dx + (j - az) * dz) / L2));
        const d = Math.hypot(i - ax - dx * t, j - az - dz * t) * mpp;
        if (d > hw) continue;
        const c = j * W + i;
        // a kept cell on a street is an anchor: the street is graded to meet it, and it does not move
        if (o.keep && !fixed[c] && !cap[c]) { const [x, z] = toW(i, j); if (o.keep(x, z)) fixed[c] = 1; }
        if (!cap[c] || g < cap[c]) cap[c] = g;
        if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j;
      }
    }
  }
  const stats: RegradeStats = { cells: 0, changed: 0, maxCut: 0, maxFill: 0 };
  if (i1 < 0) return stats;
  const pad = Math.ceil(blend / mpp) + 1;
  i0 = Math.max(0, i0 - pad); i1 = Math.min(W - 1, i1 + pad); j0 = Math.max(0, j0 - pad); j1 = Math.min(H - 1, j1 + pad);
  // upper and lower envelopes along the corridors (chamfer passes, propagation only from corridor cell to corridor cell)
  const U = new Float32Array(W * H), Lw = new Float32Array(W * H);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const c = j * W + i; U[c] = h[c]; Lw[c] = h[c]; }
  const D1 = mpp, D2 = mpp * Math.SQRT2;
  const fwd: [number, number, number][] = [[-1, 0, D1], [0, -1, D1], [-1, -1, D2], [1, -1, D2]];
  const bwd: [number, number, number][] = [[1, 0, D1], [0, 1, D1], [1, 1, D2], [-1, 1, D2]];
  const sweep = (nb: [number, number, number][], rev: boolean): boolean => {
    let moved = false;
    for (let jj = 0; jj <= j1 - j0; jj++) {
      const j = rev ? j1 - jj : j0 + jj;
      for (let ii = 0; ii <= i1 - i0; ii++) {
        const i = rev ? i1 - ii : i0 + ii, c = j * W + i, g = cap[c];
        if (!g || fixed[c]) continue;
        for (const [di, dj, d] of nb) {
          const ni = i + di, nj = j + dj;
          if (ni < i0 || ni > i1 || nj < j0 || nj > j1) continue;
          const n = nj * W + ni, gn = cap[n];
          if (!gn) continue;
          const s = Math.min(g, gn) * d;
          if (U[n] + s < U[c] - 1e-4) { U[c] = U[n] + s; moved = true; }
          if (Lw[n] - s > Lw[c] + 1e-4) { Lw[c] = Lw[n] - s; moved = true; }
        }
      }
    }
    return moved;
  };
  for (let it = 0; it < 12; it++) { const a = sweep(fwd, false), b = sweep(bwd, true); if (!a && !b) break; }
  // the change on the corridor, then faded out beyond it (nearest corridor cell's change, by chamfer distance)
  const delta = new Float32Array(W * H), dist = new Float32Array(W * H).fill(Infinity);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = j * W + i;
    if (!cap[c]) continue;
    stats.cells++;
    delta[c] = fixed[c] ? 0 : (U[c] + Lw[c]) / 2 - h[c];
    dist[c] = 0;
  }
  const spread = (nb: [number, number, number][], rev: boolean): void => {
    for (let jj = 0; jj <= j1 - j0; jj++) {
      const j = rev ? j1 - jj : j0 + jj;
      for (let ii = 0; ii <= i1 - i0; ii++) {
        const i = rev ? i1 - ii : i0 + ii, c = j * W + i;
        for (const [di, dj, d] of nb) {
          const ni = i + di, nj = j + dj;
          if (ni < i0 || ni > i1 || nj < j0 || nj > j1) continue;
          const n = nj * W + ni;
          if (dist[n] + d < dist[c]) { dist[c] = dist[n] + d; delta[c] = delta[n]; }
        }
      }
    }
  };
  spread(fwd, false); spread(bwd, true); spread(fwd, false);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = j * W + i, d = dist[c];
    if (!(d < blend) || !delta[c]) continue;
    if (fixed[c]) continue;
    if (o.keep && !cap[c]) { const [x, z] = toW(i, j); if (o.keep(x, z)) continue; }
    const t = d / blend, w = 1 - t * t * (3 - 2 * t);
    const dv = delta[c] * w;
    if (Math.abs(dv) < 0.01) continue;
    h[c] += dv;
    if (cap[c]) { stats.changed++; if (dv < -stats.maxCut) stats.maxCut = -dv; if (dv > stats.maxFill) stats.maxFill = dv; }
  }
  return stats;
}

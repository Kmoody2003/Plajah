/**
 * Driveways a car can climb. A drive follows the ground, so one laid up a cut slope or a yard's bank became a ramp (up to 76 %). After the roads are graded:
 * a drive whose ends are near enough in height gets one even grade from the street to the house or lot; a parking lot whose entrance would still be over
 * MAX (a lot stranded up a hillside with its drive running straight up the bank) goes, drive and all, and so does a drive laid across open railway. Pure data.
 */
export interface DriveRoad { kind: string; xz: number[][]; half?: number }
export const STEEP = 0.15, MAX = 0.2;
export interface Grid { heights: Float32Array; W: number; H: number; mpp: number; ox: number; oz: number }

const heightAt = (g: Grid, x: number, z: number): number => {
  const fx = Math.max(0, Math.min(g.W - 1.001, (x - g.ox) / g.mpp + g.W / 2)), fz = Math.max(0, Math.min(g.H - 1.001, (z - g.oz) / g.mpp + g.H / 2)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * g.W + i, h = g.heights;
  return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + g.W] * (1 - u) + h[k + g.W + 1] * u) * v;
};
/** the drive's steepest 6 m */
export function driveSteepness(g: Grid, xz: number[][]): number {
  const S: number[][] = [];
  for (let i = 0; i + 1 < xz.length; i++) { const a = xz[i], b = xz[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let k = 0; k < n; k++) S.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  S.push(xz[xz.length - 1]);
  let m = 0;
  for (let i = 2; i < S.length; i++) m = Math.max(m, Math.abs(heightAt(g, S[i][0], S[i][1]) - heightAt(g, S[i - 2][0], S[i - 2][1])) / Math.max(1, Math.hypot(S[i][0] - S[i - 2][0], S[i][1] - S[i - 2][1])));
  return m;
}

/** `roads`: every road's line and half width but the drives, whose pavement is never touched; `lots`: [x, z, w, d, rot]. Returns the drives and lots to leave out. */
export function settleDrives<T extends DriveRoad>(g: Grid, drives: T[], roads: { xz: number[][]; half: number }[], lots: number[][], /** open railway here: no drive runs onto it */ rail?: (x: number, z: number, r: number) => boolean): { drop: Set<T>; dropLots: Set<number[]>; smoothed: number } {
  const drop = new Set<T>(), dropLots = new Set<number[]>(); let smoothed = 0;
  for (const d of drives) {
    if (d.xz.length < 2) continue;
    const onRail = !!rail && d.xz.some((p, i) => i > 0 && [0, 0.25, 0.5, 0.75, 1].some((t) => rail(d.xz[i - 1][0] + (p[0] - d.xz[i - 1][0]) * t, d.xz[i - 1][1] + (p[1] - d.xz[i - 1][1]) * t, 4)));
    if (!onRail && driveSteepness(g, d.xz) <= STEEP) continue;
    const a = d.xz[0], b = d.xz[d.xz.length - 1], half = d.half ?? 1.5, L = d.xz.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - d.xz[i - 1][0], p[1] - d.xz[i - 1][1]) : 0), 0);
    const lot = lots.find((l) => Math.min(Math.hypot(l[0] - a[0], l[1] - a[1]), Math.hypot(l[0] - b[0], l[1] - b[1])) < 3);
    // the lot itself is level: the climb is only from its edge to the street
    const run = Math.max(6, L - (lot ? Math.min(lot[2], lot[3]) / 2 : 0)), ya = heightAt(g, a[0], a[1]), yb = heightAt(g, b[0], b[1]);
    if (onRail || (lot && Math.abs(yb - ya) / run > MAX)) { drop.add(d); if (lot) dropLots.add(lot); continue; }
    const x0 = Math.min(a[0], b[0]) - 60, x1 = Math.max(a[0], b[0]) + 60, z0 = Math.min(a[1], b[1]) - 60, z1 = Math.max(a[1], b[1]) + 60, segs: number[][] = [];
    for (const r of roads) for (let i = 0; i + 1 < r.xz.length; i++) { const p = r.xz[i], q = r.xz[i + 1]; if (Math.max(p[0], q[0]) > x0 && Math.min(p[0], q[0]) < x1 && Math.max(p[1], q[1]) > z0 && Math.min(p[1], q[1]) < z1) segs.push([p[0], p[1], q[0], q[1], r.half]); }
    const flat = half + g.mpp * 0.75, reach = flat + 9, near = new Map<number, [number, number]>(); let s0 = 0;
    for (let i = 0; i + 1 < d.xz.length; i++) {
      const p = d.xz[i], ex = d.xz[i + 1][0] - p[0], ez = d.xz[i + 1][1] - p[1], l = Math.hypot(ex, ez) || 1;
      const i0 = Math.floor((Math.min(p[0], p[0] + ex) - reach - g.ox) / g.mpp + g.W / 2), i1 = Math.ceil((Math.max(p[0], p[0] + ex) + reach - g.ox) / g.mpp + g.W / 2), j0 = Math.floor((Math.min(p[1], p[1] + ez) - reach - g.oz) / g.mpp + g.H / 2), j1 = Math.ceil((Math.max(p[1], p[1] + ez) + reach - g.oz) / g.mpp + g.H / 2);
      for (let j = Math.max(0, j0); j <= Math.min(g.H - 1, j1); j++) for (let c = Math.max(0, i0); c <= Math.min(g.W - 1, i1); c++) {
        const x = (c - g.W / 2) * g.mpp + g.ox, z = (j - g.H / 2) * g.mpp + g.oz, t = Math.max(0, Math.min(1, ((x - p[0]) * ex + (z - p[1]) * ez) / (l * l))), dd = Math.hypot(p[0] + ex * t - x, p[1] + ez * t - z), k = j * g.W + c, o = near.get(k);
        if (dd < reach && (!o || dd < o[0])) near.set(k, [dd, s0 + t * l]);
      }
      s0 += l;
    }
    for (const [k, [dd, s]] of near) {
      if (g.heights[k] < 2.6) continue;
      const x = (k % g.W - g.W / 2) * g.mpp + g.ox, z = (Math.floor(k / g.W) - g.H / 2) * g.mpp + g.oz;
      if (segs.some((q) => { const ex = q[2] - q[0], ez = q[3] - q[1], t = Math.max(0, Math.min(1, ((x - q[0]) * ex + (z - q[1]) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(q[0] + ex * t - x, q[1] + ez * t - z) < q[4] + 1.5; })) continue;
      if (rail && rail(x, z, 14)) continue;                                        // the track's cut slope is not the drive's to fill
      const w = dd <= flat ? 1 : 1 - (dd - flat) / 9, y = ya + (yb - ya) * (L ? s / L : 0) - 0.05;
      g.heights[k] += (y - g.heights[k]) * w;
    }
    // a house drive still too steep once evened (the street's pavement holds its lower end down) is lawn
    if (driveSteepness(g, d.xz) > 0.3) { drop.add(d); if (lot) dropLots.add(lot); } else smoothed++;
  }
  // a neighbour's drive evened after it can have moved this one's ground: judged once more on the finished yards
  for (const d of drives) if (d.xz.length > 1 && !drop.has(d) && driveSteepness(g, d.xz) > 0.3) { drop.add(d); const e = [d.xz[0], d.xz[d.xz.length - 1]]; for (const l of lots) if (e.some((p) => Math.hypot(l[0] - p[0], l[1] - p[1]) < 3)) dropLots.add(l); }
  return { drop, dropLots, smoothed };
}

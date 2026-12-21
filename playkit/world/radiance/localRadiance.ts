// playkit/world/radiance/localRadiance.ts
//
// Per-object baked lighting from a terrain-layered SH9 probe grid (Radiance prototype, handoff 12-19).
//
// Today Apex samples one point (the focus) and scales the global GI hemisphere colours by grid / open-sky reference, so every
// building in view gets the same shading. This samples each object at its own position instead and returns the same three
// hemisphere ratios (up, down, horizon) per object, so a facade in a tower's shadow can sit darker than its sunlit neighbour.
//
// Contract (unchanged from games/apex/src/probeGrid.ts, read structurally so Playkit never imports a game):
//   - world metres, Y up, linear RGB;
//   - 54 floats per probe: `sky` SH9 RGB (27, coefficient-major, RGB interleaved) then `sunBounce` SH9 RGB (27);
//   - probes x fastest, then z, then layer; layer heights are above the column's ground (meta.layers);
//   - a missing probe is stored as NaN (f16 NaN decodes to NaN) and is dropped from the blend.
//
// Rules kept from the current path: open-sky normalisation (grid / median of the top layer), sky and sun bounce kept separate so a
// noon bake still fades at dusk, ratio clamped to [0.2, 2], and a fade to neutral at the grid edge. Added: no leaks through walls
// (probes behind the surface or across an occluder drop out), tunnels and anything below ground fall back to neutral and report
// `enclosed` (the tunnel lighting owns those), missing probes are skipped, and zero light (night) gives neutral, never NaN.

import { evaluateSH9, sh9Basis, type SH9Coeffs } from '../../../services/gamestudio/compiler/lightBaker';

export type RGB = [number, number, number];

/** What the radiance code needs from a baked grid. games/apex ProbeGrid satisfies it as is. */
export interface LayeredProbeGrid {
  readonly meta: {
    readonly origin: readonly number[];
    readonly spacing: readonly (number | null)[];
    readonly layers: readonly number[];
    readonly dims: readonly number[];
  };
  /** 54 floats per probe: sky SH9 RGB, then sunBounce SH9 RGB */
  readonly sh: Float32Array;
  /** world y of the terrain per column, x fastest */
  readonly ground: Float32Array;
}

/** Blocks a probe from a sample point when solid geometry lies between them. */
export interface Occluder {
  blocked(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
}

export interface LocalSampleOptions {
  /** surface normal at the sample (a facade's outward normal); probes behind it are weighted down */
  normal?: RGB;
  /** how far to step off the surface along the normal before sampling, metres (default 0.6) */
  normalOffset?: number;
  occluder?: Occluder;
}

export const PROBE_FLOATS = 54;
/** the hemisphere bands Apex's GI controller uses: up, down, and the mean of four compass directions just above the horizon */
export const BAND_DIRS: RGB[][] = [
  [[0, 1, 0]],
  [[0, -1, 0]],
  [[1, 0.15, 0], [-1, 0.15, 0], [0, 0.15, 1], [0, 0.15, -1]],
];
export const MIN_RATIO = 0.2, MAX_RATIO = 2;

/** a probe whose data is missing (NaN or infinite) is left out of the blend */
export function probeValid(sh: Float32Array, base: number): boolean {
  for (let i = 0; i < PROBE_FLOATS; i++) if (!Number.isFinite(sh[base + i])) return false;
  return true;
}

export function gridBounds(g: LayeredProbeGrid): { minX: number; minZ: number; maxX: number; maxZ: number } {
  const m = g.meta, sx = m.spacing[0] as number, sz = m.spacing[2] as number;
  return { minX: m.origin[0], minZ: m.origin[2], maxX: m.origin[0] + (m.dims[0] - 1) * sx, maxZ: m.origin[2] + (m.dims[2] - 1) * sz };
}

/** 0 at the grid edge, 1 one spacing inside (same rule as ProbeGrid.edgeWeight); 0 outside */
export function gridEdgeWeight(g: LayeredProbeGrid, x: number, z: number): number {
  const b = gridBounds(g), m = g.meta;
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return 0;
  const e = Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z) / Math.max(m.spacing[0] as number, m.spacing[2] as number);
  return Math.max(0, Math.min(1, e));
}

/** terrain height under (x, z) from the grid's own ground table (bilinear, clamped to the grid) */
export function gridGroundAt(g: LayeredProbeGrid, x: number, z: number): number {
  const m = g.meta, nx = m.dims[0], nz = m.dims[2];
  const fx = Math.max(0, Math.min(nx - 1.0001, (x - m.origin[0]) / (m.spacing[0] as number)));
  const fz = Math.max(0, Math.min(nz - 1.0001, (z - m.origin[2]) / (m.spacing[2] as number)));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, G = g.ground;
  const a = G[iz * nx + ix] * (1 - tx) + G[iz * nx + ix + 1] * tx, b = G[(iz + 1) * nx + ix] * (1 - tx) + G[(iz + 1) * nx + ix + 1] * tx;
  return a * (1 - tz) + b * tz;
}

export interface LocalSample {
  /** blended sky SH9 RGB (27) */
  sky: Float32Array;
  /** blended unit-sun bounce SH9 RGB (27) */
  sun: Float32Array;
  /** share of the trilinear weight on probes with data (missing ones excluded), times the below-ground fade (0..1); 0 if every probe was hidden */
  coverage: number;
  /** the sample is below the terrain (a tunnel, an underpass box): the grid has nothing to say there */
  enclosed: boolean;
}

export function newLocalSample(): LocalSample {
  return { sky: new Float32Array(27), sun: new Float32Array(27), coverage: 0, enclosed: false };
}

/**
 * Blend the up-to-8 probes around (x, y, z), dropping missing probes and probes the surface can't see, and renormalising.
 * Back-facing probes keep a small weight (as in DDGI's wrap term) so a lone facade never goes black from a sparse grid.
 */
export function sampleLocal(g: LayeredProbeGrid, x: number, y: number, z: number, opts: LocalSampleOptions, out: LocalSample): LocalSample {
  out.sky.fill(0); out.sun.fill(0); out.coverage = 0; out.enclosed = false;
  const m = g.meta, nx = m.dims[0], ny = m.dims[1], nz = m.dims[2];
  const sx = m.spacing[0] as number, sz = m.spacing[2] as number;
  const n = opts.normal, off = n ? (opts.normalOffset ?? 0.6) : 0;
  let nl = 1;
  if (n) nl = Math.hypot(n[0], n[1], n[2]) || 1;
  const nX = n ? n[0] / nl : 0, nY = n ? n[1] / nl : 0, nZ = n ? n[2] / nl : 0;
  const px = x + nX * off, py = y + nY * off, pz = z + nZ * off;

  const fx = Math.max(0, Math.min(nx - 1.0001, (px - m.origin[0]) / sx));
  const fz = Math.max(0, Math.min(nz - 1.0001, (pz - m.origin[2]) / sz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;

  // below the terrain (tunnel, cut-and-cover): fade the grid out over 2 m once 0.5 m under the ground
  let groundY = 0;
  for (let c = 0; c < 4; c++) {
    const cx = ix + (c & 1), cz = iz + (c >> 1);
    groundY += ((c & 1) ? tx : 1 - tx) * ((c >> 1) ? tz : 1 - tz) * g.ground[cz * nx + cx];
  }
  const depth = groundY - py;
  const groundFade = Math.max(0, Math.min(1, 1 - (depth - 0.5) / 2));
  out.enclosed = depth > 0.5;
  if (groundFade <= 0) return out;

  let triTotal = 0, usable = 0, wSum = 0;
  const idx: number[] = [], wts: number[] = [];
  for (let c = 0; c < 4; c++) {
    const cx = ix + (c & 1), cz = iz + (c >> 1);
    const wc = ((c & 1) ? tx : 1 - tx) * ((c >> 1) ? tz : 1 - tz);
    if (wc <= 0) continue;
    const gy = g.ground[cz * nx + cx], h = py - gy;
    let l0 = 0;
    while (l0 < ny - 2 && h > m.layers[l0 + 1]) l0++;
    const span = ny > 1 ? m.layers[l0 + 1] - m.layers[l0] : 1;
    const ty = ny > 1 ? Math.max(0, Math.min(1, (h - m.layers[l0]) / span)) : 0;
    for (let k = 0; k < (ny > 1 ? 2 : 1); k++) {
      const w = wc * (k ? ty : 1 - ty);
      if (w <= 0) continue;
      triTotal += w;
      const layer = l0 + k, base = ((layer * nz + cz) * nx + cx) * PROBE_FLOATS;
      if (!probeValid(g.sh, base)) continue;
      usable += w;                                         // real data: a probe hidden behind a wall is still a valid bake, not a gap
      const qx = m.origin[0] + cx * sx, qy = gy + m.layers[layer], qz = m.origin[2] + cz * sz;
      if (opts.occluder && opts.occluder.blocked(px, py, pz, qx, qy, qz)) continue;
      let v = 1;
      if (n) {
        const dx = qx - px, dy = qy - py, dz = qz - pz, dl = Math.hypot(dx, dy, dz);
        if (dl > 1e-4) { const wrap = ((dx * nX + dy * nY + dz * nZ) / dl + 1) * 0.5; v = Math.max(0.05, wrap * wrap); }
      }
      idx.push(base); wts.push(w * v); wSum += w * v;
    }
  }
  if (triTotal <= 0 || wSum <= 1e-8) return out;
  for (let j = 0; j < idx.length; j++) {
    const b = idx[j], w = wts[j] / wSum;
    for (let i = 0; i < 27; i++) { out.sky[i] += w * g.sh[b + i]; out.sun[i] += w * g.sh[b + 27 + i]; }
  }
  out.coverage = (usable / triTotal) * groundFade;
  return out;
}

const _sh: SH9Coeffs = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
/** irradiance of a flat SH9 RGB set (27 floats from `off`) for normal d, via lightBaker's own evaluateSH9 */
export function evalFlatSH(a: Float32Array, off: number, d: RGB): RGB {
  for (let i = 0; i < 9; i++) { _sh[i][0] = a[off + i * 3]; _sh[i][1] = a[off + i * 3 + 1]; _sh[i][2] = a[off + i * 3 + 2]; }
  return evaluateSH9(_sh, d) as RGB;
}

interface Ref { sky: RGB; sun: RGB }
const refCache = new WeakMap<LayeredProbeGrid, Map<string, Ref>>();

/** Open-sky reference for direction d: the median over the top layer (mostly clear of buildings), kept per set (sky, sun bounce). */
export function openSkyReference(g: LayeredProbeGrid, d: RGB): Ref {
  let per = refCache.get(g);
  if (!per) { per = new Map(); refCache.set(g, per); }
  const key = d.join(',');
  const hit = per.get(key);
  if (hit) return hit;
  const m = g.meta, nx = m.dims[0], ny = m.dims[1], nz = m.dims[2], l = ny - 1;
  const vals: number[][] = [[], [], [], [], [], []];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const base = ((l * nz + iz) * nx + ix) * PROBE_FLOATS;
    if (!probeValid(g.sh, base)) continue;
    const s = evalFlatSH(g.sh, base, d), u = evalFlatSH(g.sh, base + 27, d);
    for (let c = 0; c < 3; c++) { vals[c].push(s[c]); vals[3 + c].push(u[c]); }
  }
  const med = (a: number[]) => { a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : 0; };
  const r: Ref = { sky: [med(vals[0]), med(vals[1]), med(vals[2])], sun: [med(vals[3]), med(vals[4]), med(vals[5])] };
  per.set(key, r);
  return r;
}

// The band directions are fixed, so their SH weights (basis x cosine-lobe factor, as evaluateSH9 does) are worked out once.
const A_LOBE = [3.141593, 2.094395, 2.094395, 2.094395, 0.785398, 0.785398, 0.785398, 0.785398, 0.785398];
const BAND_W: Float64Array[][] = BAND_DIRS.map((ds) => ds.map((d) => {
  const l = Math.hypot(d[0], d[1], d[2]), b = sh9Basis([d[0] / l, d[1] / l, d[2] / l]);
  return Float64Array.from(b, (v, i) => v * A_LOBE[i]);
}));
/** irradiance of a flat SH9 RGB set at `off` for precomputed direction weights, channel c (clamped at 0 like evaluateSH9) */
function evalW(a: Float32Array, off: number, w: Float64Array, c: number): number {
  let s = 0;
  for (let i = 0; i < 9; i++) s += a[off + i * 3 + c] * w[i];
  return s > 0 ? s : 0;
}

/** per grid: for each band, the summed open-sky reference over its directions: [skyR, skyG, skyB, sunR, sunG, sunB] */
const bandRefCache = new WeakMap<LayeredProbeGrid, Float64Array[]>();
function bandReference(g: LayeredProbeGrid): Float64Array[] {
  let r = bandRefCache.get(g);
  if (r) return r;
  r = BAND_DIRS.map((ds) => {
    const acc = new Float64Array(6);
    for (const d of ds) { const ref = openSkyReference(g, d); for (let c = 0; c < 3; c++) { acc[c] += ref.sky[c]; acc[3 + c] += ref.sun[c]; } }
    return acc;
  });
  bandRefCache.set(g, r);
  return r;
}
/** after editing a grid's data in place */
export function forgetGridReference(g: LayeredProbeGrid): void { bandRefCache.delete(g); refCache.delete(g); }

export interface BandResult {
  /** 0..1: how much the grid speaks for this object (edge fade x usable probes x below-ground fade) */
  weight: number;
  enclosed: boolean;
}

/**
 * The three GI ratios (up, down, horizon; RGB each, 9 floats into `out`) for one object: local irradiance / open-sky reference with the
 * live sky and sun weights, clamped, then faded to 1 by the grid's weight. 1 means "as the game is tuned in the open".
 */
export function localBands(g: LayeredProbeGrid, x: number, y: number, z: number, skyRgb: RGB, sunRgb: RGB,
  opts: LocalSampleOptions, out: Float32Array, scratch: LocalSample = newLocalSample()): BandResult {
  out.fill(1);
  const edge = gridEdgeWeight(g, x, z);
  if (edge <= 0) return { weight: 0, enclosed: false };
  const s = sampleLocal(g, x, y, z, opts, scratch);
  const w = edge * s.coverage;
  if (w <= 0) return { weight: 0, enclosed: s.enclosed };
  const refs = bandReference(g);
  for (let b = 0; b < 3; b++) {
    const ws = BAND_W[b], ref = refs[b];
    for (let c = 0; c < 3; c++) {
      let e = 0;
      for (let k = 0; k < ws.length; k++) e += evalW(s.sky, 0, ws[k], c) * skyRgb[c] + evalW(s.sun, 0, ws[k], c) * sunRgb[c];
      const r = ref[c] * skyRgb[c] + ref[3 + c] * sunRgb[c];
      // no light at all in this channel (night, a black sun): nothing to shade, stay neutral
      const ratio = r > 1e-5 && Number.isFinite(e) ? Math.min(MAX_RATIO, Math.max(MIN_RATIO, e / r)) : 1;
      out[b * 3 + c] = 1 + (ratio - 1) * w;
    }
  }
  return { weight: w, enclosed: s.enclosed };
}

export interface Box { min: RGB; max: RGB }

/**
 * Occluder from solid boxes (building footprints, walls, tunnel shells). A segment that starts inside a box ignores that box, so an
 * object sampled from within its own footprint still sees out; a probe that sits inside a closed box is blocked.
 */
export function boxOccluder(boxes: readonly Box[]): Occluder {
  return {
    blocked(ax, ay, az, bx, by, bz) {
      const a = [ax, ay, az], d = [bx - ax, by - ay, bz - az];
      for (const box of boxes) {
        if (ax > box.min[0] && ax < box.max[0] && ay > box.min[1] && ay < box.max[1] && az > box.min[2] && az < box.max[2]) continue;
        let t0 = 0, t1 = 1, hit = true;
        for (let k = 0; k < 3 && hit; k++) {
          if (Math.abs(d[k]) < 1e-9) { if (a[k] < box.min[k] || a[k] > box.max[k]) hit = false; continue; }
          let ta = (box.min[k] - a[k]) / d[k], tb = (box.max[k] - a[k]) / d[k];
          if (ta > tb) { const t = ta; ta = tb; tb = t; }
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) hit = false;
        }
        if (hit) return true;
      }
      return false;
    },
  };
}

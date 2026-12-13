// District irradiance probe grids (baked per asset block by the asset pipeline; format agreed 2026-12-13).
//
//   <block>.probes.json  { version: 1, encoding: 'sh2-rgb-f16-x2', layerMode: 'terrain', origin: [x, y, z], spacing: [sx, null, sz],
//                          layers: [0.5, 3, 8, 20], dims: [nx, ny, nz], groundBytes, probeOffset, sunDir: [x, y, z], tod }
//   <block>.probes.bin   ground: nx*nz float32 (world y of the terrain at each column, x fastest), then at probeOffset the probes:
//                        float16 little-endian, x fastest, then z, then y (layer); per probe two SH9 RGB sets of 27 halves,
//                        `sky` (sky light and its bounce) then `sunBounce` (the bounce of a unit white sun from sunDir, no direct sun).
//                        Each set is coefficient-major, RGB interleaved: c0.r c0.g c0.b c1.r ... c8.b, in the basis order and axes of
//                        sh9Basis() in services/gamestudio/compiler/lightBaker.ts (world x, y, z as given).
//
// Units: lightBaker's (SH of incoming radiance). sky is absolute (lightBaker's default sky model); sunBounce is baked for a white sun of
// intensity pi. At runtime: E(n) = sky(n) x skyRgb + sunBounce(n) x sunRgb, with skyRgb usually (1, 1, 1) and sunRgb the live sun's
// colour x intensity / pi, so a bake made at noon still fades at dusk.

import { evaluateSH9, type SH9Coeffs } from '../../../services/gamestudio/compiler/lightBaker';

export interface ProbeGridMeta {
  version: 1;
  encoding: 'sh2-rgb-f16-x2';
  layerMode: 'terrain';
  origin: [number, number, number];
  spacing: [number, number | null, number];
  layers: number[];
  dims: [number, number, number];
  groundBytes: number;
  probeOffset: number;
  sunDir: [number, number, number];
  tod?: string;
}

const HALVES_PER_PROBE = 54;

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return s * f * 2 ** -24;
  if (e === 31) return f ? NaN : s * Infinity;
  return s * (1 + f / 1024) * 2 ** (e - 15);
}

export class ProbeGrid {
  readonly ground: Float32Array;
  /** decoded probe data: HALVES_PER_PROBE floats per probe */
  readonly sh: Float32Array;
  readonly minX: number; readonly minZ: number; readonly maxX: number; readonly maxZ: number;

  constructor(readonly meta: ProbeGridMeta, bin: ArrayBuffer) {
    const [nx, ny, nz] = meta.dims;
    if (meta.encoding !== 'sh2-rgb-f16-x2' || meta.layers.length !== ny) throw new Error(`probe grid: unsupported encoding ${meta.encoding} or layer count`);
    this.ground = new Float32Array(bin.slice(0, nx * nz * 4));
    const n = nx * ny * nz * HALVES_PER_PROBE;
    const dv = new DataView(bin, meta.probeOffset, n * 2);
    this.sh = new Float32Array(n);
    for (let i = 0; i < n; i++) this.sh[i] = halfToFloat(dv.getUint16(i * 2, true));
    this.minX = meta.origin[0]; this.minZ = meta.origin[2];
    this.maxX = this.minX + (nx - 1) * meta.spacing[0]; this.maxZ = this.minZ + (nz - 1) * meta.spacing[2];
  }

  static async load(baseUrl: string): Promise<ProbeGrid> {
    const meta = await (await fetch(`${baseUrl}.probes.json`)).json() as ProbeGridMeta;
    const bin = await (await fetch(`${baseUrl}.probes.bin`)).arrayBuffer();
    return new ProbeGrid(meta, bin);
  }

  contains(x: number, z: number): boolean { return x >= this.minX && x <= this.maxX && z >= this.minZ && z <= this.maxZ; }

  /** 0 at the grid edge, 1 one spacing inside: blend weight so leaving a block doesn't pop */
  edgeWeight(x: number, z: number): number {
    const sx = this.meta.spacing[0], sz = this.meta.spacing[2];
    const e = Math.min(x - this.minX, this.maxX - x, z - this.minZ, this.maxZ - z) / Math.max(sx, sz);
    return Math.max(0, Math.min(1, e));
  }

  private groundAt(ix: number, iz: number): number { return this.ground[iz * this.meta.dims[0] + ix]; }

  /** trilinear SH9 (sky x skyRgb + sunBounce x sunRgb) at a world position, written into `out` (9 x RGB) */
  sampleSH(x: number, y: number, z: number, skyRgb: [number, number, number], sunRgb: [number, number, number], out: SH9Coeffs): SH9Coeffs {
    const m = this.meta, [nx, ny, nz] = m.dims;
    for (let i = 0; i < 9; i++) { out[i][0] = 0; out[i][1] = 0; out[i][2] = 0; }
    const fx = Math.max(0, Math.min(nx - 1.0001, (x - m.origin[0]) / m.spacing[0]));
    const fz = Math.max(0, Math.min(nz - 1.0001, (z - m.origin[2]) / m.spacing[2]));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    for (let c = 0; c < 4; c++) {
      const cx = ix + (c & 1), cz = iz + (c >> 1);
      const wc = ((c & 1) ? tx : 1 - tx) * ((c >> 1) ? tz : 1 - tz);
      if (wc <= 0) continue;
      // the layer pair bracketing this height above this column's ground
      const h = y - this.groundAt(cx, cz);
      let l0 = 0;
      while (l0 < ny - 2 && h > m.layers[l0 + 1]) l0++;
      const span = ny > 1 ? m.layers[l0 + 1] - m.layers[l0] : 1;
      const ty = ny > 1 ? Math.max(0, Math.min(1, (h - m.layers[l0]) / span)) : 0;
      for (let k = 0; k < (ny > 1 ? 2 : 1); k++) {
        const w = wc * (k ? ty : 1 - ty);
        if (w <= 0) continue;
        const base = (((l0 + k) * nz + cz) * nx + cx) * HALVES_PER_PROBE;
        for (let i = 0; i < 9; i++) for (let ch = 0; ch < 3; ch++) {
          out[i][ch] += w * (this.sh[base + i * 3 + ch] * skyRgb[ch] + this.sh[base + 27 + i * 3 + ch] * sunRgb[ch]);
        }
      }
    }
    return out;
  }

  /** diffuse irradiance for normal n at a world position */
  irradiance(x: number, y: number, z: number, n: [number, number, number], skyRgb: [number, number, number], sunRgb: [number, number, number]): [number, number, number] {
    return evaluateSH9(this.sampleSH(x, y, z, skyRgb, sunRgb, this.scratch), n) as [number, number, number];
  }

  /** the open-sky reference per direction: median over the top layer (mostly clear of buildings) with the bake's own sun. Runtime GI uses
   *  grid / reference as a ratio on the live, tuned GI colours, so the grid adds the block's shading and bounce colour without changing the
   *  game's overall exposure. */
  reference(n: [number, number, number]): [number, number, number] {
    const key = n.join(',');
    const hit = this.refCache.get(key);
    if (hit) return hit;
    const [nx, ny, nz] = this.meta.dims, y = this.meta.layers[ny - 1];
    const vals: number[][] = [[], [], []];
    for (let iz = 0; iz < nz; iz += 2) for (let ix = 0; ix < nx; ix += 2) {
      const x = this.meta.origin[0] + ix * this.meta.spacing[0], z = this.meta.origin[2] + iz * this.meta.spacing[2];
      const e = this.irradiance(x, this.groundAt(ix, iz) + y, z, n, [1, 1, 1], [1, 1, 1]);
      for (let c = 0; c < 3; c++) vals[c].push(e[c]);
    }
    const med = (a: number[]) => { a.sort((p, q) => p - q); return Math.max(1e-4, a[a.length >> 1] ?? 1); };
    const r: [number, number, number] = [med(vals[0]), med(vals[1]), med(vals[2])];
    this.refCache.set(key, r);
    return r;
  }

  private readonly refCache = new Map<string, [number, number, number]>();
  private readonly scratch: SH9Coeffs = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
}

/** The loaded district grids; the GI controller asks for the one around the focus point. */
export class ProbeGridSet {
  private readonly grids: ProbeGrid[] = [];
  add(g: ProbeGrid): void { this.grids.push(g); }
  get count(): number { return this.grids.length; }
  /** the grid holding (x, z) with the largest edge weight, or null */
  at(x: number, z: number): { grid: ProbeGrid; weight: number } | null {
    let best: { grid: ProbeGrid; weight: number } | null = null;
    for (const g of this.grids) {
      if (!g.contains(x, z)) continue;
      const w = g.edgeWeight(x, z);
      if (!best || w > best.weight) best = { grid: g, weight: w };
    }
    return best;
  }
}

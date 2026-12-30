// playkit/world/ground/bake.ts
//
// Turns a ground recipe into repeating tiles: its relief in metres and, at two scales, slope, height and tone. Pure arithmetic with a fixed seed, so
// it can run ahead of time in the World Compiler; the lab runs it at start-up.
import type { GroundRecipe } from './recipes';

export const TILE_TEXELS = 512;
/** metres a tile covers: the large one carries the shape, the small one the grain */
export const LARGE = 6.4, SMALL = 0.7;

export interface BakedScale { height: Float32Array; tone: Float32Array; metres: number; /** the steepest slope kept: texels hold slope / steep */ steep: number; /** half height: texels hold height / half */ half: number }
export interface BakedGround { large: BakedScale; small: BakedScale }

const hash = (x: number, y: number, s: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const wrap = (a: number, n: number): number => ((a % n) + n) % n;
/** smooth noise -1..1 that repeats every `nx` by `ny` cells; u, v 0..1 over the tile */
function noise(u: number, v: number, nx: number, ny: number, s: number): number {
  const x = u * nx, y = v * ny, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const g = (i: number, j: number): number => { const a = hash(wrap(x0 + i, nx), wrap(y0 + j, ny), s) * Math.PI * 2; return Math.cos(a) * (fx - i) + Math.sin(a) * (fy - j); };
  const a = g(0, 0), b = g(1, 0), c = g(0, 1), d = g(1, 1);
  return 1.5 * (a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy);
}
const fbm = (u: number, v: number, n: number, oct: number, s: number, gain = 0.5): number => { let a = 1, t = 0; for (let i = 0; i < oct; i++) { t += a * noise(u, v, n << i, n << i, s + i); a *= gain; } return t; };
/** distance to the nearest and the next nearest scattered point, in cells, and that nearest point's own number */
function cells(u: number, v: number, n: number, s: number): [number, number, number] {
  const x = u * n, y = v * n, x0 = Math.floor(x), y0 = Math.floor(y); let a = 9, b = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = wrap(x0 + i, n), cy = wrap(y0 + j, n), d = Math.hypot(x0 + i + hash(cx, cy, s) - x, y0 + j + hash(cx, cy, s + 7) - y);
    if (d < a) { b = a; a = d; id = hash(cx, cy, s + 13); } else if (d < b) b = d;
  }
  return [a, b, id];
}
const sat = (x: number): number => Math.min(1, Math.max(0, x));
/** a rounded, slightly flattened stone in every cell: how high here (0..1), and its own number */
const pebble = (u: number, v: number, n: number, s: number, size: number): [number, number] => { const c = cells(u, v, n, s), r = size * (0.45 + 0.35 * c[2]), gap = sat((c[1] - c[0]) * 3); return [Math.sqrt(sat(1 - (c[0] / r) ** 2)) * (0.4 + 0.6 * gap) * (0.55 + 0.45 * hash(Math.floor(c[2] * 9999), 11, s)), c[2]]; };
/** thin threads wandering along u: 1 on the thread */
const strand = (u: number, v: number, n: number, s: number, thin = 1.6): number => { const w = v * n + 0.9 * noise(u, v, 4, 3, s) + 0.3 * noise(u, v, 11, 5, s + 1), k = Math.floor(w), on = hash(wrap(k, n), 1, s) > 0.35 ? sat(noise(u, wrap(k, n) / n, 3, n, s + 2) * 4 + 1) : 0; return on * Math.sqrt(sat(1 - ((w - k - 0.5) * (n * thin)) ** 2)); };
/** a leaf in most cells, turned its own way: how high here (0 off the leaf), and its own number */
function leaf(u: number, v: number, n: number, s: number): [number, number] {
  const x = u * n, y = v * n, x0 = Math.floor(x), y0 = Math.floor(y); let best = 0, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = wrap(x0 + i, n), cy = wrap(y0 + j, n), num = hash(cx, cy, s + 3); if (num < 0.2) continue; const dx = x - x0 - i - hash(cx, cy, s), dy = y - y0 - j - hash(cx, cy, s + 5), a = hash(cx, cy, s + 9) * Math.PI * 2, p = (dx * Math.cos(a) + dy * Math.sin(a)) / 0.72, q = (dy * Math.cos(a) - dx * Math.sin(a)) / 0.36;
    const e = 1 - Math.abs(p) ** 1.8 - Math.abs(q) / (1 - 0.45 * p * p + 1e-3); if (e <= 0) continue; const h = 0.55 + 0.45 * (1 - e) + (Math.abs(q) < 0.09 ? -0.2 : 0) + num * 0.3; if (h > best) { best = h; id = num; }
  }
  return [best, (id - 0.2) / 0.8];
}

type Shape = (u: number, v: number) => [height: number, tone: number];
/** the shapes a recipe can ask for, by key: height about -1..1 of the half height, tone -1..1 */
const SHAPES: Record<string, { large: Shape; small: Shape; smallHalf: number }> = {
  snow: {
    // drifts drawn out by the wind, with crisp lee edges, and a slightly crusted grain
    large: (u, v) => {
      const bend = 0.05 * noise(u, v, 3, 3, 5), d = noise(u + bend, v + bend * 2, 2, 6, 11), e = noise(u + bend * 1.4, v + bend, 5, 14, 17), f = fbm(u, v, 12, 4, 23, 0.5);
      return [0.75 * (d - 0.35 * Math.abs(d)) + 0.28 * (e - 0.4 * Math.abs(e)) + 0.1 * f, 0.6 * d + 0.4 * f];
    },
    small: (u, v) => { const f = fbm(u, v, 9, 5, 31, 0.68), c = cells(u, v, 46, 37); return [0.45 * f + 0.4 * (0.5 - c[0]), f]; },
    smallHalf: 0.0035,
  },
  mud: {
    // churned earth: clods with cracks between, hollows where water can stand, and stones pressed into it
    large: (u, v) => {
      const b = 0.03 * noise(u, v, 7, 7, 41), hollow = fbm(u, v, 2, 2, 43), c = cells(u + b, v - b, 15, 47), k = cells(u - b, v + b, 38, 53), f = fbm(u, v, 24, 4, 59, 0.55);
      const clod = sat((c[1] - c[0]) * 3.4 + 0.25 * f) ** 0.7 * c[2] ** 1.5, crumb = sat((k[1] - k[0]) * 2.6) ** 0.7 * k[2] ** 2, g = cells(u, v, 90, 73), grit = sat((g[1] - g[0]) * 2.4) * g[2] ** 3;
      const st = cells(u, v, 21, 61), stone = st[2] > 0.82 ? Math.sqrt(sat(1 - (st[0] / (0.18 + 0.2 * hash(Math.floor(st[2] * 9999), 3, 5))) ** 2)) : 0;
      return [0.55 * hollow + 0.42 * clod + 0.26 * crumb + 0.12 * grit + 0.16 * f + 0.34 * stone, stone > 0 ? 0.6 + 0.4 * st[2] : 0.7 * f + 0.5 * (clod + crumb - 0.5)];
    },
    small: (u, v) => { const f = fbm(u, v, 7, 6, 67, 0.62), c = cells(u, v, 30, 71); const d = cells(u, v, 13, 79), lump = c[2] > 0.55 ? Math.sqrt(sat(1 - (c[0] * 2.3) ** 2)) : 0, big = d[2] > 0.72 ? Math.sqrt(sat(1 - (d[0] * 2.6) ** 2)) : 0; return [0.6 * f + 0.3 * lump + 0.55 * big, 0.7 * f + (d[2] > 0.9 ? big : 0)]; },
    smallHalf: 0.009,
  },
  dirt: {
    // trodden flat, worn into shallow swells; loose crumbs in the low places and stones the traffic has polished level
    large: (u, v) => {
      const swell = fbm(u, v, 3, 3, 83), f = fbm(u, v, 18, 5, 89, 0.55), g = cells(u, v, 70, 97), st = cells(u, v, 26, 101), loose = sat(0.5 - 1.4 * swell);
      const grit = g[2] > 0.55 ? sat(1 - g[0] * 2.2) * loose : 0, stone = st[2] > 0.78 ? Math.sqrt(sat(1 - (st[0] / (0.14 + 0.2 * hash(Math.floor(st[2] * 9999), 5, 7))) ** 2)) : 0;
      return [0.6 * swell + 0.22 * f + 0.3 * grit + 0.36 * stone, stone > 0 ? 0.35 + 0.6 * st[2] : 0.55 * f + 0.3 * swell];
    },
    small: (u, v) => { const f = fbm(u, v, 10, 5, 103, 0.7), c = cells(u, v, 26, 107), d = cells(u, v, 52, 109), a = c[2] > 0.66 ? Math.sqrt(sat(1 - (c[0] * 2.5) ** 2)) : 0, b = d[2] > 0.5 ? Math.sqrt(sat(1 - (d[0] * 2.4) ** 2)) : 0; return [0.35 * f + 0.6 * a + 0.28 * b, 0.6 * f + (c[2] > 0.85 ? a * 0.8 : 0)]; },
    smallHalf: 0.004,
  },
};

Object.assign(SHAPES, {
  gravel: {
    // stones lying on and between one another, three sizes, raked into faint swells
    large: (u, v) => {
      const swell = fbm(u, v, 3, 3, 113), a = pebble(u, v, 34, 127, 0.95), b = pebble(u + 0.31, v + 0.17, 58, 131, 0.95), c = pebble(u, v, 96, 137, 0.95), top = Math.max(a[0] * 1.0, b[0] * 0.72, c[0] * 0.45), id = a[0] >= b[0] * 0.72 && a[0] >= c[0] * 0.45 ? a[1] : b[0] * 0.72 >= c[0] * 0.45 ? b[1] : c[1];
      return [0.4 * swell + 0.95 * top - 0.35, (id - 0.5) * 1.5 + 0.25 * swell - 0.5 * (1 - top)];
    },
    small: (u, v) => { const a = pebble(u, v, 19, 139, 1), b = pebble(u + 0.4, v + 0.2, 37, 149, 1), f = fbm(u, v, 24, 3, 151, 0.6), top = Math.max(a[0], b[0] * 0.55); return [top + 0.1 * f - 0.4, (a[0] >= b[0] * 0.55 ? a[1] : b[1]) - 0.5 + 0.3 * f]; },
    smallHalf: 0.006,
  },
  sand: {
    // ripples the wind drew: long, forking, steeper on the lee side
    large: (u, v) => { const w = 0.075 * noise(u, v, 3, 3, 157) + 0.02 * noise(u, v, 9, 9, 163), x = (v * 26 + w * 26 + 0.25 * noise(u, v, 5, 2, 167)) % 1, t = x < 0 ? x + 1 : x, r = t < 0.68 ? t / 0.68 : (1 - t) / 0.32, big = fbm(u, v, 2, 3, 173), k = sat(0.55 + 0.9 * noise(u, v, 3, 4, 179)); return [0.5 * big + 0.5 * k * (r * r * (3 - 2 * r) - 0.5), 0.35 * big + 0.35 * k * (r - 0.5)]; },
    small: (u, v) => { const f = fbm(u, v, 40, 3, 181, 0.8), g = cells(u, v, 60, 191); return [0.7 * f + 0.25 * (0.5 - g[0]), 0.7 * f + (g[2] > 0.94 ? -0.8 : g[2] > 0.86 ? 0.6 : 0) * sat(1 - g[0] * 2)]; },
    smallHalf: 0.0016,
  },
  turf: {
    // torn sods: crumbs of soil in clumps, threads of root across them
    large: (u, v) => { const b = 0.02 * noise(u, v, 9, 9, 193), swell = fbm(u, v, 4, 3, 197), c = cells(u + b, v - b, 24, 199), k = cells(u, v, 62, 211), f = fbm(u, v, 30, 4, 223, 0.6), clod = sat((c[1] - c[0]) * 2.8) ** 0.8 * c[2], crumb = sat((k[1] - k[0]) * 2.4) * k[2] ** 2; return [0.4 * swell + 0.55 * clod + 0.35 * crumb + 0.18 * f - 0.3, 0.5 * f + 0.6 * (clod - 0.4)]; },
    small: (u, v) => { const f = fbm(u, v, 11, 5, 227, 0.68), r = strand(u, v, 5, 229, 7), q = strand(v, u, 7, 233, 5), c = cells(u, v, 26, 239), lump = c[2] > 0.5 ? Math.sqrt(sat(1 - (c[0] * 2.2) ** 2)) : 0; return [0.5 * f + 0.45 * lump + 0.4 * Math.max(r, q), 0.5 * f + 0.9 * Math.max(r, q)]; },
    smallHalf: 0.007,
  },
  litter: {
    // leaves lying over each other every way, each with its own tone and its edges curled; humus and twigs between
    large: (u, v) => { const swell = fbm(u, v, 3, 3, 241), a = leaf(u, v, 40, 251), b = leaf(u + 0.37, v + 0.61, 52, 257), c = leaf(u + 0.71, v + 0.13, 46, 263), t = Math.max(strand(u, v, 4, 269), strand(v, u, 3, 271)), top = a[0] > 0.02 ? a : b[0] > 0.02 ? b : c; return [0.55 * swell + (a[0] > 0.02 ? 0.3 : b[0] > 0.02 ? 0.16 : 0) + 0.2 * top[0] + 0.35 * t, top[0] > 0.02 ? (top[1] - 0.45) * 1.7 : -0.75 + 0.2 * swell]; },
    small: (u, v) => { const f = fbm(u, v, 9, 5, 277, 0.62), r = strand(u, v, 6, 281, 6), q = strand(v, u, 5, 283, 9); return [0.5 * f + 0.5 * Math.max(r, q), 0.35 * f + 0.7 * Math.max(r, q)]; },
    smallHalf: 0.005,
  },
  ash: {
    // soft drifts with a crust that has cracked, and cinders on it
    large: (u, v) => { const b = 0.03 * noise(u, v, 6, 6, 293), d = fbm(u + b, v, 3, 4, 307, 0.45), c = cells(u + b, v - b, 13, 311), crack = 1 - sat((c[1] - c[0]) * 9), show = sat(0.3 + 1.6 * noise(u, v, 3, 3, 313)), s = pebble(u, v, 44, 317, 0.6), st = s[1] > 0.8 ? s[0] : 0; return [0.75 * d - 0.28 * crack * show + 0.45 * st, 0.6 * d - 0.6 * crack * show + (st > 0 ? -0.7 : 0)]; },
    small: (u, v) => { const f = fbm(u, v, 16, 4, 331, 0.7), p = pebble(u, v, 22, 337, 0.8), k = p[1] > 0.74 ? p[0] : 0; return [0.55 * f + 0.7 * k, 0.6 * f - 0.6 * k]; },
    smallHalf: 0.0028,
  },
} satisfies typeof SHAPES);

function bakeScale(shape: Shape, metres: number, half: number): BakedScale {
  const n = TILE_TEXELS, height = new Float32Array(n * n), tone = new Float32Array(n * n); let mean = 0;
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const [h, t] = shape((x + 0.5) / n, (y + 0.5) / n); height[i] = h * half; tone[i] = Math.min(1, Math.max(-1, t)); mean += height[i]; }
  mean /= n * n; let top = 1e-6; for (let i = 0; i < height.length; i++) { height[i] -= mean; top = Math.max(top, Math.abs(height[i])); }
  // the steepest slope kept: all but the sharpest 1 in 200, so 8 bits are spent on the slopes there are
  const slopes: number[] = []; for (let i = 0; i < n * n; i += 37) slopes.push(Math.abs(height[i] - height[(i % n === n - 1) ? i - n + 1 : i + 1]) * n / metres);
  slopes.sort((a, b) => a - b); return { height, tone, metres, half: top, steep: Math.max(0.05, slopes[Math.floor(slopes.length * 0.995)]) };
}

export function bakeGround(r: GroundRecipe): BakedGround {
  const s = SHAPES[r.key]; if (!s) throw new Error(`no ground shape called ${r.key}`);
  return { large: bakeScale(s.large, LARGE, r.relief), small: bakeScale(s.small, SMALL, s.smallHalf) };
}

/** every mip of a scale: slope x, slope z, height, tone as signed bytes; and the height alone as floats */
export function mipsOf(b: BakedScale): { bytes: Int8Array; height: Float32Array; size: number }[] {
  const n = TILE_TEXELS, k = n / b.metres / 2; let a = new Float32Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, xl = y * n + ((x + n - 1) % n), xr = y * n + ((x + 1) % n), yu = ((y + n - 1) % n) * n + x, yd = ((y + 1) % n) * n + x;
    a[i * 4] = (b.height[xr] - b.height[xl]) * k; a[i * 4 + 1] = (b.height[yd] - b.height[yu]) * k; a[i * 4 + 2] = b.height[i]; a[i * 4 + 3] = b.tone[i];
  }
  const out: { bytes: Int8Array; height: Float32Array; size: number }[] = [], q = (v: number): number => Math.round(Math.min(1, Math.max(-1, v)) * 127);
  for (let size = n; size >= 1; size >>= 1) {
    const bytes = new Int8Array(size * size * 4), height = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) { bytes[i * 4] = q(a[i * 4] / b.steep); bytes[i * 4 + 1] = q(a[i * 4 + 1] / b.steep); bytes[i * 4 + 2] = q(a[i * 4 + 2] / b.half); bytes[i * 4 + 3] = q(a[i * 4 + 3]); height[i] = a[i * 4 + 2]; }
    out.push({ bytes, height, size }); if (size === 1) break;
    const h = size >> 1, c = new Float32Array(h * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let j = 0; j < 4; j++) { const o = (y * 2 * size + x * 2) * 4 + j; c[(y * h + x) * 4 + j] = (a[o] + a[o + 4] + a[o + size * 4] + a[o + size * 4 + 4]) / 4; }
    a = c;
  }
  return out;
}

/** the relief under a point, metres, as the card's filter reads it at the finest level */
export function sampleHeight(b: BakedScale, x: number, z: number): number {
  const n = TILE_TEXELS, u = x / b.metres * n - 0.5, v = z / b.metres * n - 0.5, x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  const g = (i: number, j: number): number => b.height[wrap(y0 + j, n) * n + wrap(x0 + i, n)];
  return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy;
}

const F = new Float32Array(1), U = new Uint32Array(F.buffer);
/** a number as a 16-bit float (enough range for heights in metres) */
export function half(v: number): number {
  F[0] = v; const x = U[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112, m = x & 0x7fffff;
  if (e >= 31) return s | 0x7bff; if (e <= 0) return e < -10 ? s : s | (((m | 0x800000) >> (1 - e)) + 0x1000) >> 13;
  return s | Math.min(0x7bff, ((e << 10) | (m >> 13)) + ((m >> 12) & 1));
}

// Bakes the ground of the Quiet Places landscapes: npx tsx scripts/landscapes/bake.ts [id…]   (all: scripts/landscapes/all.sh)
//
// Playkit's terrain tools do the work here instead of every frame: the hills are drawn with services/terrain noise,
// weathered by its erosion, planted by rule, and the sun's shadows (trees included) and sky occlusion are worked out
// once. Out: public/visualizers/landscapes/<id>.bin (heights + trees, gzip) and <id>-{far,near}-{a,b}.webp
//   a = normal x, normal z, sunlight   b = openness to the sky, water flow / shade under trees, loose ground
import fs from 'node:fs';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { fractal, type FractalMode } from '../../services/terrain/noise';
import { EROSION_PRESETS, erodeGrid } from '../../services/terrain/erode';
import { HeightGrid } from '../../services/terrain/field';
import { LANDSCAPES, sunDir, type Landscape } from '../../components/plajahPixels/engine/landscape/scenes';

const OUT = 'public/visualizers/landscapes', cl = (v: number, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const ss = (a: number, b: number, v: number) => { const t = cl((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const n = (x: number, d: number, size: number, seed: number, mode: FractalMode = 'fbm', octaves = 5, gain = .5) => fractal(x / size, d / size, { mode, octaves, seed, gain });
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smin = (a: number, b: number, k: number) => { const h = cl(.5 + .5 * (b - a) / k); return mix(b, a, h) - k * h * (1 - h); };
/** A mountain: a ridged massif with a clear summit. */
const peak = (x: number, d: number, px: number, pd: number, r: number, h: number, seed: number) => {
  if (Math.hypot(x - px, d - pd) > r + 500) return 0;
  const wx = x + 260 * n(x, d, 900, seed + 7, 'fbm', 4), wd = d + 260 * n(x, d, 900, seed + 8, 'fbm', 4), q = Math.hypot(wx - px, wd - pd) / r;
  return h * Math.pow(Math.max(0, 1 - q), 1.25) * (.62 + .55 * n(x, d, 620, seed, 'ridged', 6, .5));
};
interface Plant { kind: number; h: [number, number]; count: number; at: (x: number, d: number, h: number, slope: number) => number }
interface Ground { size: number; h: (x: number, d: number) => number; erode?: 'light' | 'weathered'; cut?: number; plants?: Plant[]; minD?: number }

const lakeside = (x: number, d: number, cx: number, cd: number, rx: number, rd: number, seed: number) => Math.hypot((x - cx) / rx, (d - cd) / rd) + .16 * n(x, d, 260, seed, 'fbm', 4) - 1;
const G: Record<string, Ground> = {
  'land-mirror-lake': { size: 6200, erode: 'weathered', h: (x, d) => {
    const s = lakeside(x, d, 60, 640, 470, 610, 3), shore = s > 0 ? 1.1 * ss(0, .03, s) + 26 * ss(.02, .9, s) : -16 * ss(0, .5, -s) - .5 * ss(0, .03, -s);
    const side = ss(420, 2100, Math.abs(x - 60)) * 620 * (.35 + .9 * n(x, d, 900, 11, 'ridged', 6)) * ss(120, 900, d + Math.abs(x) * .5);
    return shore + 2.5 * n(x, d, 90, 5) * ss(.05, .3, s) + side + peak(x, d, 180, 3500, 1700, 1750, 21) + peak(x, d, -1050, 3900, 1500, 1400, 31) + peak(x, d, 1500, 3700, 1500, 1350, 41); },
    plants: [{ kind: 0, h: [17, 30], count: 9000, at: (x, d, h, sl) => h > .9 && h < 560 ? (.35 + 1.4 * cl(n(x, d, 190, 51) + .25)) * ss(.95, .5, sl) * (d < 60 && Math.abs(x) < 46 ? 0 : 1) * (d < 1500 ? 1 : .55) * ss(560, 360, h) : 0 },
      { kind: 1, h: [12, 24], count: 5000, at: (x, d, h, sl) => h > .9 && h < 620 ? (.3 + cl(n(x, d, 150, 52) + .2)) * ss(1, .5, sl) * (d < 60 && Math.abs(x) < 46 ? 0 : 1) * ss(620, 420, h) : 0 }] },
  'land-golden-meadow': { size: 5000, erode: 'light', h: (x, d) => 10 + 15 * n(x, d, 420, 5, 'fbm', 4, .42) - 10 * ss(0, 300, d) * ss(700, 250, d) + 60 * ss(500, 1500, d) * (.5 + .7 * n(x, d, 800, 9, 'fbm', 4, .42)) + 330 * ss(1700, 3900, d) * (.45 + .75 * n(x, d, 1250, 15, 'ridged', 5, .42)) + .25 * n(x, d, 14, 6, 'fbm', 3),
    plants: [{ kind: 3, h: [9, 17], count: 2600, at: (x, d, h, sl) => (d < 90 ? 0 : d < 420 ? .05 * +(Math.abs(x) > d * .16) : .25) * (n(x, d, 330, 53) > .12 ? 3 : .22) }, { kind: 2, h: [9, 15], count: 900, at: (x, d) => d < 180 ? 0 : cl(n(x, d, 240, 54)) }] },
  'land-pine-mist': { size: 6000, erode: 'weathered', cut: 14, h: (x, d) => {
    const w = d + 190 * n(x, d, 900, 5, 'fbm', 3), ridge = (at: number, wide: number, h: number, s: number) => h * Math.exp(-(((w - at) / wide) ** 2)) * (.72 + .5 * n(x, at, 640, s, 'fbm', 4)) ;
    return 6 + ridge(-90, 150, 210, 1) + ridge(640, 150, 128, 2) + ridge(1240, 170, 190, 3) + ridge(1950, 210, 262, 4) + ridge(2800, 270, 350, 6) + ridge(3900, 420, 520, 7) + 34 * n(x, d, 260, 8, 'ridged', 5) * ss(150, 500, d); },
    plants: [{ kind: 1, h: [15, 29], count: 26000, at: (x, d, h, sl) => (d < 130 ? 0 : d < 1500 ? 1 : .55) * (.45 + cl(n(x, d, 160, 55) + .4)) * ss(1.3, .8, sl) }, { kind: 0, h: [20, 34], count: 9000, at: (x, d, h, sl) => (d < 130 ? 0 : .8) * cl(n(x, d, 230, 56) + .3) * ss(1.2, .7, sl) }] },
  'land-quiet-shore': { size: 5000, erode: undefined, h: (x, d) => {
    const line = d - 13 - .2 * x + 5 * n(x, d, 70, 5, 'fbm', 2) + (x < -40 ? (x + 40) * .32 : 0), beach = line < 0 ? Math.min(5, -line * .055 + 2.6 * ss(-26, -60, line) * (.6 + n(x, d, 22, 8))) : -line * .035 - 5 * ss(30, 300, line);
    const head = 190 * ss(.95, .1, Math.hypot((x + 1050) / 820, (d - 1150) / 520)) * (.55 + .6 * n(x, d, 330, 9, 'ridged', 6)), far = 260 * ss(1, 0, Math.hypot((x + 1900) / 1300, (d - 2900) / 700)) * (.5 + .6 * n(x, d, 500, 10, 'ridged', 6)), isle = 95 * ss(1, 0, Math.hypot((x - 1050) / 300, (d - 2300) / 190)) * (.6 + .6 * n(x, d, 160, 12, 'ridged', 5));
    return beach + head + far + isle + .05 * n(x, d, 9, 7, 'fbm', 3); },
    plants: [{ kind: 0, h: [10, 20], count: 1500, at: (x, d, h, sl) => h > 24 ? ss(1.1, .6, sl) * cl(n(x, d, 180, 57) + .15) : 0 }] },
  'land-first-snow': { size: 5000, erode: 'light', h: (x, d) => {
    const v = Math.abs(x - 90 * Math.sin(d / 420)); return 3 * n(x, d, 60, 4, 'fbm', 4, .45) + 5 + 30 * ss(20, 260, v) + 360 * ss(240, 1500, v) * (.5 + .7 * n(x, d, 760, 5, 'ridged', 6)) * ss(-300, 700, d) - 2.4 * Math.exp(-((v / 9) ** 2)) + peak(x, d, 250, 3100, 1500, 1300, 22) + peak(x, d, -900, 3400, 1300, 1050, 23); },
    plants: [{ kind: 1, h: [9, 24], count: 15000, at: (x, d, h, sl) => { const v = Math.abs(x - 90 * Math.sin(d / 420)); return (d < 22 || v < 17 ? 0 : ss(15, 90, v)) * (.25 + 1.5 * cl(n(x, d, 130, 58) + .1)) * ss(1.1, .6, sl) * ss(620, 380, h); } }] },
  'land-silk-dunes': { size: 4600, erode: undefined, h: (x, d) => {
    const dune = (size: number, h: number, s: number, turn: number) => { const wx = x * Math.cos(turn) + d * Math.sin(turn) + size * .5 * n(x, d, size * 2.4, s, 'fbm', 2, .35), p = wx / size, f = p - Math.floor(p), along = .45 + .8 * cl(.5 + n(x, d, size * 1.7, s + 40 + 0 * Math.floor(p), 'fbm', 2, .35)); return h * along * (f < .7 ? Math.pow(Math.sin(f / .7 * Math.PI / 2), 1.7) : Math.pow(Math.cos((f - .7) / .3 * Math.PI / 2), 1.15)); };
    return dune(330, 40, 5, .5) * ss(-60, 170, d) + dune(120, 8, 6, .3) * ss(0, 90, d) + dune(980, 130, 8, .3) * ss(350, 1500, d); } },
  'land-highland-loch': { size: 6400, erode: 'weathered', h: (x, d) => {
    const mid = 190 * Math.sin(d / 900) + 40, v = Math.abs(x - mid), wide = 210 + 160 * ss(200, 1400, d) + 60 * n(x, d, 300, 4), loch = d < 90 ? 1 : 0, s = (v - wide) / 200, floor = s > 0 ? 20 * ss(0, .8, s) : -22 * ss(0, .7, -s), near = 24 * ss(150, 20, d + .15 * x);
    void loch; return Math.max(floor * ss(60, 160, d) + near * 1, near - 3 + 0 * v) + 6 * n(x, d, 70, 6, 'fbm', 4) * ss(0, .5, Math.max(s, near / 24)) + 780 * ss(wide + 60, wide + 1500, v) * (.3 + .85 * n(x, d, 950, 7, 'ridged', 6)) * ss(-200, 900, d) + peak(x, d, 250, 4300, 1900, 1150, 24); },
    plants: [{ kind: 0, h: [10, 19], count: 1300, at: (x, d, h, sl) => h > 1.5 && h < 170 && d > 220 ? (n(x, d, 260, 59) > .22 ? 1 : .015) * ss(.9, .5, sl) : 0 }] },
  'land-aurora-fjord': { size: 6400, erode: 'weathered', h: (x, d) => {
    const mid = 260 * Math.sin(d / 1100), v = Math.abs(x - mid), wide = 330 + 120 * n(x, d, 420, 4) + 90 * ss(0, 900, d), s = (v - wide) / 160, floor = s > 0 ? 24 * ss(0, 1, s) : -30 * ss(0, .6, -s), near = ss(24, -14, d) * (1.6 + 1.2 * n(x, d, 16, 9, 'fbm', 4));
    return Math.max(floor, near - .8) + 900 * ss(wide + 30, wide + 1250, v) * (.32 + .85 * n(x, d, 900, 12, 'ridged', 6)) * ss(-300, 500, d) + peak(x, d, 160, 4200, 1700, 1350, 25) + peak(x, d, -900, 4600, 1500, 1200, 26); },
    plants: [{ kind: 1, h: [9, 20], count: 5000, at: (x, d, h, sl) => h > 2 && h < 170 && d > 90 ? cl(n(x, d, 170, 60) + .25) * ss(1, .55, sl) * ss(170, 80, h) : 0 }] },
  'land-autumn-water': { size: 5400, erode: 'weathered', h: (x, d) => {
    const s = lakeside(x, d, -30, 430, 330, 410, 6), shore = s > 0 ? 1 * ss(0, .035, s) + 24 * ss(.03, .8, s) : -10 * ss(0, .5, -s) - .4 * ss(0, .03, -s);
    return shore + 2.2 * n(x, d, 80, 7) * ss(.05, .3, s) + 260 * ss(330, 1500, Math.hypot(x, (d - 430) * .8)) * (.4 + .75 * n(x, d, 700, 8, 'ridged', 6)) + peak(x, d, 420, 3500, 1600, 1500, 27) + peak(x, d, -800, 3700, 1500, 1250, 28); },
    plants: [{ kind: 2, h: [11, 20], count: 8500, at: (x, d, h, sl) => h > .8 && h < 260 ? (.4 + 1.3 * cl(n(x, d, 140, 61) + .15)) * ss(1, .5, sl) * (d < 45 && Math.abs(x) < 34 ? 0 : 1) * ss(260, 150, h) : 0 }, { kind: 3, h: [10, 18], count: 4500, at: (x, d, h, sl) => h > .8 && h < 200 ? 1.1 * cl(n(x, d, 170, 62) + .1) * ss(.9, .45, sl) * (d < 60 && Math.abs(x) < 40 ? 0 : 1) * ss(200, 120, h) : 0 },
      { kind: 0, h: [16, 28], count: 7000, at: (x, d, h, sl) => h > 1.2 && h < 620 ? (.25 + cl(n(x, d, 210, 63))) * ss(1.05, .6, sl) * (d < 90 ? .3 : 1) * (d < 60 && Math.abs(x) < 40 ? 0 : 1) * (h > 160 ? 1.5 : .45) * ss(620, 430, h) : 0 }] },
  'land-above-clouds': { size: 9000, erode: 'weathered', h: (x, d) => -160 + peak(x, d, 700, 2300, 1300, 1050, 29) + peak(x, d, -1150, 3000, 1500, 1250, 30) + peak(x, d, 150, 5200, 1700, 1650, 32) + peak(x, d, 2500, 4600, 1700, 1450, 33) + peak(x, d, -3000, 5600, 1900, 1500, 34) + peak(x, d, -420, 1250, 560, 420, 35) + 190 * ss(420, 0, Math.hypot(x, d + 60)) },
  'land-lavender-evening': { size: 5000, erode: 'light', h: (x, d) => 9 + 12 * n(x, d, 560, 5, 'fbm', 3, .35) - 7 * ss(20, 260, d) * ss(700, 250, d) + 75 * ss(420, 1500, d) * (.45 + .75 * n(x, d, 760, 9, 'fbm', 4, .4)) + 420 * ss(1600, 4000, d) * (.45 + .7 * n(x, d, 1300, 16, 'ridged', 5, .42)),
    plants: [{ kind: 3, h: [8, 15], count: 1700, at: (x, d) => d < 330 ? 0 : n(x, d, 260, 64) > .2 ? 2.5 : .16 }, { kind: 0, h: [10, 18], count: 700, at: (x, d) => d < 380 ? 0 : n(x, d, 200, 65) > .24 ? 1 : .03 }] },
  'land-moonlit-cove': { size: 4600, erode: 'light', h: (x, d) => {
    const s = lakeside(x, d, 110, 620, 420, 600, 9), arm = Math.hypot((x + 620) / 360, (d - 1050) / 900), arm2 = Math.hypot((x - 1100) / 480, (d - 950) / 1000), open = ss(700, 1300, d) * ss(620, 260, Math.abs(x - 210)), shore = s > 0 ? 2.2 * ss(0, .07, s) + 34 * ss(.04, .8, s) : -14 * ss(0, .5, -s);
    return mix(shore, -16, open) + 150 * ss(1, .15, arm) * (.5 + .7 * n(x, d, 330, 10, 'ridged', 6)) + 210 * ss(1, .2, arm2) * (.5 + .7 * n(x, d, 400, 11, 'ridged', 6)) + 2.5 * n(x, d, 60, 12) * ss(.06, .3, s) + 260 * ss(2700, 3700, d) * n(x, d, 900, 13, 'ridged', 5); },
    plants: [{ kind: 0, h: [12, 25], count: 7000, at: (x, d, h, sl) => h > 2.4 ? (.3 + 1.3 * cl(n(x, d, 150, 66) + .15)) * ss(1.1, .6, sl) * (d < 60 && Math.abs(x) < 40 ? 0 : 1) : 0 }] },
};

// DRAFT=1: a quarter of the points, for trying shapes out.
const N = process.env.DRAFT ? 512 : 1024, NN = process.env.DRAFT ? 320 : 512, rand = (s: number) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const blur = (a: Float32Array, m: number, r: number) => { const b = new Float32Array(a.length), c = new Float32Array(a.length); for (const [src, dst, sx, sy] of [[a, b, 1, m], [b, c, m, 1]] as const) for (let j = 0; j < m; j++) { let s = 0; for (let i = -r; i <= r; i++) s += src[j * sy + cl(i, 0, m - 1) * sx]; for (let i = 0; i < m; i++) { dst[j * sy + i * sx] = s / (2 * r + 1); s += src[j * sy + Math.min(m - 1, i + r + 1) * sx] - src[j * sy + Math.max(0, i - r) * sx]; } } return c; };

type Tree = { x: number; d: number; y: number; h: number; kind: number };
async function bake(l: Landscape) {
  const g = G[l.id], S = g.size, cell = S / (N - 1), x0 = -S / 2, d0 = -.05 * S, t0 = Date.now(), R = rand(l.id.length * 977 + l.id.charCodeAt(6));
  // d runs with the grid's second axis; the renderer puts it at z = -d
  let h: Float32Array = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[i + j * N] = g.h(x0 + i * cell, d0 + j * cell);
  let flow: Float32Array = new Float32Array(N * N), dep: Float32Array = new Float32Array(N * N);
  if (g.erode) {
    const wl = l.water?.level ?? -1e9, protect = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const r = Math.hypot(x0 + i * cell, d0 + j * cell), y = h[i + j * N]; protect[i + j * N] = Math.max(ss(260, 60, r), y < wl + 3 ? 1 : ss(wl + 14, wl + 3, y)); }
    const e = erodeGrid(h, N, cell, { ...EROSION_PRESETS[g.erode], protect, seed: 5, maxCut: g.cut ?? 60 } as never); h = e.height; flow = e.flow; dep = e.deposition;
  }
  const far = new HeightGrid(x0, d0, S, cell, h);
  // the ground close to the camera, finer, with its own small relief
  const ns = 330, nc = ns / (NN - 1), nx = -ns / 2, nd = -.14 * ns, small = l.ground.dunes ? 0 : l.ground.sand ? .05 : .32;
  const near = new HeightGrid(nx, nd, ns, nc, (x, d) => { const y = g.erode ? mix(g.h(x, d), far.at(x, d), ss(90, 150, Math.hypot(x, d))) : g.h(x, d); return y + small * n(x, d, 11, 77, 'fbm', 4) * ss(0, .8, Math.abs(y - (l.water?.level ?? -99))); });
  const H = (x: number, d: number) => { const e = Math.max(Math.abs(x) / (ns / 2), Math.abs(d - nd - ns / 2) / (ns / 2)); return e < 1 ? mix(near.at(x, d), far.at(x, d), ss(.8, .98, e)) : far.at(x, d); };
  const slopeAt = (x: number, d: number, e = cell) => Math.hypot(far.at(x + e, d) - far.at(x - e, d), far.at(x, d + e) - far.at(x, d - e)) / (2 * e);
  // trees: only where the camera can see them, denser close by
  const trees: Tree[] = [];
  for (const p of g.plants ?? []) for (let k = 0, got = 0; k < p.count * 60 && got < p.count; k++) {
    const a = (R() - .5) * 2.5, r = 26 + (S * .62) * Math.pow(R(), 1.5), x = Math.sin(a) * r, d = Math.cos(a) * r - 10; if (Math.abs(x) > S * .49 || d > S * .94) continue;
    const y = H(x, d); if (R() * 1.6 > p.at(x, d, y, slopeAt(x, d)) || y < (l.water?.level ?? -1e9) + .5) continue;
    got++; trees.push({ x, d, y, h: mix(p.h[0], p.h[1], R()) * (.8 + .4 * R()), kind: p.kind });
  }
  // sunlight, tree shade and openness on a grid
  const sun = sunDir(l), hd = Math.hypot(sun[0], sun[2]), sx = sun[0] / hd, sd = -sun[2] / hd, rise = sun[1] / hd;
  const maps = async (grid: HeightGrid, m: number, c: number, name: string, isNear: boolean) => {
    const canopy = new Float32Array(m * m), shade = new Float32Array(m * m), y = grid.data;
    for (const t of trees) {
      const wide = [.15, .17, .2, .42][t.kind] * t.h, i0 = (t.x - grid.x0) / c, j0 = (t.d - grid.z0) / c, r = Math.max(1, Math.ceil(wide * 1.6 / c)); if (i0 < -r || j0 < -r || i0 > m + r || j0 > m + r) continue;
      for (let j = Math.max(0, Math.floor(j0 - r)); j <= Math.min(m - 1, j0 + r); j++) for (let i = Math.max(0, Math.floor(i0 - r)); i <= Math.min(m - 1, i0 + r); i++) { const q = Math.hypot(i - i0, j - j0) * c / wide, k = i + j * m; if (q < 1) canopy[k] = Math.max(canopy[k], t.h * (t.kind < 2 ? 1 - q * .92 : Math.sqrt(1 - q * q * .8))); shade[k] = Math.max(shade[k], (1 - cl(q / 1.6)) * Math.min(1, wide / c)); }
    }
    const wideBlur = blur(y, m, Math.round((isNear ? 9 : 130) / c)), fine = blur(y, m, Math.max(1, Math.round((isNear ? 1.6 : 26) / c))), A = Buffer.alloc(m * m * 3), B = Buffer.alloc(m * m * 3), reach = isNear ? 190 : 2600;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const k = i + j * m, x = grid.x0 + i * c, d = grid.z0 + j * c, i1 = Math.min(m - 1, i + 1), i2 = Math.max(0, i - 1), j1 = Math.min(m - 1, j + 1), j2 = Math.max(0, j - 1);
      const gx = (y[i1 + j * m] - y[i2 + j * m]) / ((i1 - i2) * c), gd = (y[i + j1 * m] - y[i + j2 * m]) / ((j1 - j2) * c), q = 1 / Math.sqrt(1 + gx * gx + gd * gd);
      let lit = 1;
      for (let s = c * 1.2; s < reach && lit > 0; s *= 1.045, s += c * .55) {
        const px = x + sx * s, pd = d + sd * s, ray = y[k] + rise * s + .05; if (px < grid.x0 || px > grid.x0 + grid.size || pd < grid.z0 || pd > grid.z0 + grid.size) { if (!isNear) break; const b = far.at(px, pd) - ray; lit = Math.min(lit, 1 - ss(-.02 * s - .3, .02 * s + .3, b)); continue; }
        const g1 = grid.at(px, pd), a = Math.round((px - grid.x0) / c) + Math.round((pd - grid.z0) / c) * m, cn = canopy[a] ?? 0;
        lit = Math.min(lit, 1 - ss(-.018 * s - .2, .018 * s + .2, g1 - ray)); if (cn > 0 && s > c * 2) lit = Math.min(lit, 1 - .82 * ss(-.05 * s - .4, .05 * s + .4, g1 + cn - ray));
      }
      const open = cl(1 - .85 * cl((wideBlur[k] - y[k]) / (isNear ? 2.2 : 60)) - .5 * cl((fine[k] - y[k]) / (isNear ? .35 : 9))) * (1 - .55 * shade[k]);
      A[k * 3] = Math.round(cl(-gx * q * .5 + .5) * 255); A[k * 3 + 1] = Math.round(cl(gd * q * .5 + .5) * 255); A[k * 3 + 2] = Math.round(lit * 255);
      B[k * 3] = Math.round(open * 255); B[k * 3 + 1] = Math.round(cl(isNear ? shade[k] : Math.max(flow[k], shade[k])) * 255); B[k * 3 + 2] = Math.round(cl(dep[k] || 0) * 255);
    }
    for (const [b, s] of [[A, 'a'], [B, 'b']] as const) await sharp(b, { raw: { width: m, height: m, channels: 3 } }).webp(s === 'a' ? { quality: 90, smartSubsample: true } : { quality: 74 }).toFile(`${OUT}/${l.id}-${name}-${s}.webp`);
  };
  const t1 = Date.now();
  await maps(far, N, cell, 'far', false); await maps(near, NN, nc, 'near', true);
  // heights: 16 bits over the range, each row as differences so it packs small
  const pack = (gr: HeightGrid, m: number) => { let lo = 1e9, hi = -1e9; for (const v of gr.data) { lo = Math.min(lo, v); hi = Math.max(hi, v); } const st = (hi - lo) / 65535, q = new Uint16Array(m * m); for (let j = 0; j < m; j++) { let last = 0; for (let i = 0; i < m; i++) { const v = Math.round((gr.data[i + j * m] - lo) / st); q[i + j * m] = v - last; last = v; } } const by = Buffer.alloc(m * m * 2); for (let i = 0; i < q.length; i++) { by[i] = q[i] & 255; by[q.length + i] = q[i] >> 8; } return { lo, st, by }; };
  const f = pack(far, N), e = pack(near, NN); trees.sort((a, b) => b.d - a.d);
  const tb = new Float32Array(trees.length * 5); trees.forEach((t, i) => tb.set([t.x, t.y, t.d, t.h, t.kind], i * 5));
  const head = Buffer.from(JSON.stringify({ far: { x0, d0, size: S, n: N, lo: f.lo, st: f.st }, near: { x0: nx, d0: nd, size: ns, n: NN, lo: e.lo, st: e.st }, trees: trees.length }).padEnd(512));
  const out = zlib.gzipSync(Buffer.concat([head, f.by, e.by, Buffer.from(tb.buffer)]), { level: 9 }); fs.writeFileSync(`${OUT}/${l.id}.bin`, out);
  let mx = -1e9; for (const v of far.data) mx = Math.max(mx, v); console.log(l.id, `${trees.length} trees, top ${Math.round(mx)} m, eye ground ${H(0, 0).toFixed(1)}, ${Math.round(out.length / 1024)} KB, ${Math.round((t1 - t0) / 1000)}s ground + ${Math.round((Date.now() - t1) / 1000)}s light`);
}
const want = process.argv.slice(2); for (const l of LANDSCAPES) if (!want.length || want.some(w => l.id.includes(w))) await bake(l);

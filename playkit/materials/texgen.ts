// playkit/materials — tiled PBR maps written as code (docs/plajah-3d-asset-pipeline.md §4).
//
// Every map is a pure function of (material id, resolution): seamless (all noise is periodic over the tile), physically
// plausible albedo (de-lit, no baked light: AO lives in its own channel), height-derived normals, roughness and AO.
// No copyrighted texture enters: brick, stone, asphalt, concrete, stucco, glass, metal, bark and leaves are all
// generated here, so any Plajah game or user can use, change and ship them.
//
// Pure TypeScript, no DOM and no three.js: it runs in a Web Worker, on the main thread, and in node (tests, baking
// PNG/KTX2 sets offline). Output layout: row 0 is v = 0 (bottom of the tile), so a DataTexture with flipY = false maps
// it straight onto metre UVs; normals are OpenGL-style (+green = +v).

export type MaterialId =
  | 'asphalt' | 'concrete_sidewalk' | 'concrete' | 'brick_red' | 'brick_buff' | 'brick_brown' | 'limestone'
  | 'stucco' | 'glass' | 'metal_alu' | 'metal_dark' | 'roof_membrane' | 'slate' | 'cast_stone' | 'wood_paint' | 'canvas'
  | 'bark' | 'leaf';

export interface MaterialDef {
  id: MaterialId;
  label: string;
  /** Metres one tile covers (u, v). Box/metre UVs divide by this. */
  tile: [number, number];
  /** Edge in px at the `high` tier; `low` halves it. Chosen so texel density stays ~400–540 px/m (§4.2). */
  res: number;
  /** Height range in metres the normal map is derived from (bigger = deeper relief). */
  relief: number;
  metal: number;
  /** Card with alpha (leaves): albedo alpha is the cut-out. */
  alpha?: boolean;
  /** Bump this when the output changes (caches key on it). */
  version: number;
  /** Where it came from: always code here. */
  source: string;
}

export interface MaterialMaps {
  id: MaterialId;
  size: number;
  tile: [number, number];
  /** sRGB RGBA8 albedo (alpha = cut-out for leaves, else 255). */
  albedo: Uint8ClampedArray;
  /** Tangent-space normal RGBA8 (OpenGL, +Y = +v). */
  normal: Uint8ClampedArray;
  /** R = ambient occlusion, G = roughness, B = metalness (glTF ORM), A = macro variation (periodic low-frequency fBm, 0.5 = neutral) for anti-tiling. */
  orm: Uint8ClampedArray;
  /** px per metre along u (the texel density the lab reports). */
  density: number;
  ms: number;
}

const CODE = 'generated in code (playkit/materials/texgen.ts) — no external source';
const D = (id: MaterialId, label: string, tile: [number, number], res: number, relief: number, extra: Partial<MaterialDef> = {}): MaterialDef =>
  ({ id, label, tile, res, relief, metal: 0, version: 1, source: CODE, ...extra });

export const MATERIAL_DEFS: Record<MaterialId, MaterialDef> = {
  asphalt: D('asphalt', 'Asphalt (dense graded)', [4, 4], 2048, 0.006),
  concrete_sidewalk: D('concrete_sidewalk', 'Concrete sidewalk, 1.5 m slabs', [3, 3], 1024, 0.008),
  concrete: D('concrete', 'Board-formed concrete', [2, 2], 1024, 0.004),
  brick_red: D('brick_red', 'Red face brick, running bond', [2.4, 2.4], 1024, 0.012),
  brick_buff: D('brick_buff', 'Buff brick, running bond', [2.4, 2.4], 1024, 0.012),
  brick_brown: D('brick_brown', 'Brown wire-cut brick', [2.4, 2.4], 1024, 0.012),
  limestone: D('limestone', 'Limestone ashlar, 600 mm courses', [3.6, 3.6], 2048, 0.01),
  cast_stone: D('cast_stone', 'Cast stone trim', [2, 2], 1024, 0.003),
  stucco: D('stucco', 'Stucco, fine float', [2, 2], 1024, 0.003),
  glass: D('glass', 'Float glass', [3, 3], 512, 0.0006),
  metal_alu: D('metal_alu', 'Anodised aluminium', [2, 2], 512, 0.0005, { metal: 1 }),
  metal_dark: D('metal_dark', 'Painted steel, dark', [2, 2], 512, 0.0008, { metal: 0.6 }),
  roof_membrane: D('roof_membrane', 'Roof membrane', [4, 4], 1024, 0.004),
  slate: D('slate', 'Slate roof, 250 mm courses', [2, 2], 1024, 0.012),
  wood_paint: D('wood_paint', 'Painted timber', [2, 2], 512, 0.002),
  canvas: D('canvas', 'Awning canvas', [1, 1], 512, 0.0015),
  bark: D('bark', 'Deciduous bark, furrowed', [1, 2], 1024, 0.02),
  leaf: D('leaf', 'Broadleaf cluster atlas (4×4)', [1, 1], 1024, 0.002, { alpha: true }),
};

// ── periodic noise ───────────────────────────────────────────────────────────────────────────

function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const mod = (a: number, n: number) => ((a % n) + n) % n;
const sm = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a: number, b: number, x: number) => sm(clamp01((x - a) / (b - a)));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Value noise periodic over [0,1)² with `px` × `py` cells. */
function vnoise(u: number, v: number, px: number, py: number, s: number): number {
  const x = u * px, y = v * py, ix = Math.floor(x), iy = Math.floor(y), fx = sm(x - ix), fy = sm(y - iy);
  const x0 = mod(ix, px), x1 = mod(ix + 1, px), y0 = mod(iy, py), y1 = mod(iy + 1, py);
  return lerp(lerp(hash(x0, y0, s), hash(x1, y0, s), fx), lerp(hash(x0, y1, s), hash(x1, y1, s), fx), fy);
}
/** fBm, periodic: starts at `f` cells, doubles per octave. Returns ~0..1. */
function fbm(u: number, v: number, f: number, oct: number, s: number, fy = f): number {
  let a = 0.5, sum = 0, norm = 0, px = f, py = fy;
  for (let o = 0; o < oct; o++) { sum += a * vnoise(u, v, px, py, s + o * 101); norm += a; a *= 0.5; px *= 2; py *= 2; }
  return sum / norm;
}
/** Worley F1/F2 + cell id, periodic over `n` cells. */
function worley(u: number, v: number, n: number, s: number, out: { f1: number; f2: number; id: number }) {
  const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = ix + i, cy = iy + j, wx = mod(cx, n), wy = mod(cy, n);
    const px = cx + hash(wx, wy, s), py = cy + hash(wx, wy, s + 7);
    const d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; id = hash(wx, wy, s + 13); } else if (d < f2) f2 = d;
  }
  out.f1 = f1; out.f2 = f2; out.id = id;
}

// ── colour helpers (albedo in linear 0..1, written as sRGB) ────────────────────────────────────

type RGB = [number, number, number];
const hex = (c: number): RGB => { const f = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return [f((c >> 16) & 255), f((c >> 8) & 255), f(c & 255)]; };
const toS = (l: number) => { const x = clamp01(l); return Math.round((x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055) * 255); };
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mulRGB = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

/** What one material writes per pixel. */
interface Px { h: number; c: RGB; r: number; ao: number; a?: number; m?: number }
type Shader = (u: number, v: number, o: Px) => void;

// ── the materials ─────────────────────────────────────────────────────────────────────────────

/** Running-bond brick: 240 × 80 mm module (10 mm joints) → 10 bricks × 30 courses per 2.4 m tile. */
function brick(palette: RGB[], mortar: RGB, seed: number, burnt: number): Shader {
  const W = { f1: 0, f2: 0, id: 0 };
  const cols = 10, rows = 30, joint = 0.010 / 2.4;
  return (u, v, o) => {
    const row = Math.floor(v * rows), off = row % 2 ? 0.5 : 0;
    const bu = u * cols + off, col = Math.floor(bu), fu = bu - col, fv = v * rows - row;
    const cw = mod(col, cols);
    const bid = hash(cw, row, seed);
    // distance to the brick's edge in tile units (u and v scaled to metres)
    const du = Math.min(fu, 1 - fu) / cols * (2.4 / 2.4), dv = Math.min(fv, 1 - fv) / rows;
    const jitter = (vnoise(u, v, 240, 240, seed + 3) - 0.5) * 0.0012;
    const edge = Math.min(du, dv) - joint * 0.5 + jitter;
    const inBrick = smoothstep(-0.0004, 0.0009, edge);
    // brick face: rounded arrises, chips, fine sand texture, firing variation
    const chip = smoothstep(0.62, 0.8, fbm(u, v, 48, 3, seed + 11)) * (1 - smoothstep(0.0005, 0.003, edge));
    const face = 1 - smoothstep(0.003, 0, edge) * 0.35 - chip * 0.5 + (fbm(u, v, 160, 3, seed + 5) - 0.5) * 0.18;
    const mortarH = 0.25 + (fbm(u, v, 300, 2, seed + 9) - 0.5) * 0.15;
    o.h = lerp(mortarH, face, inBrick);
    let bc = palette[Math.floor(hash(cw, row, seed + 1) * palette.length)];
    bc = mulRGB(bc, 0.82 + 0.3 * bid);
    if (hash(cw, row, seed + 2) < burnt) bc = mulRGB(mixRGB(bc, [0.08, 0.05, 0.045], 0.55), 1);
    // flashing toward one end, sand speckle, a little efflorescence low in the tile
    bc = mulRGB(bc, 0.9 + 0.2 * fbm(u * 1 + bid, v, 40, 2, seed + 21));
    const speck = fbm(u, v, 512, 1, seed + 31);
    bc = mixRGB(bc, mulRGB(bc, 0.6), smoothstep(0.7, 0.9, speck) * 0.6);
    const m = mulRGB(mortar, 0.85 + 0.3 * fbm(u, v, 200, 2, seed + 41));
    o.c = mixRGB(m, bc, inBrick);
    o.r = lerp(0.93, 0.78 + 0.1 * bid - chip * 0.05, inBrick);
    o.ao = lerp(0.62, 1, inBrick) * (1 - smoothstep(0.002, 0, edge) * 0.15 * inBrick);
  };
}

/** Natural slate: 250 mm wide slates in 250 mm exposed courses, half-bond, each slate thicker at its butt (the lower
 *  edge casts a line of shadow on the course below), blue-grey to purple-grey with the odd rust-stained or chipped one. */
function slate(seed: number): Shader {
  const cols = 8, rows = 8, gap = 0.004 / 2;
  const pal = [0x3d4248, 0x454a52, 0x383c43, 0x4a4650, 0x41464a].map(hex);
  return (u, v, o) => {
    const row = Math.floor(v * rows), off = row % 2 ? 0.5 : 0;
    const bu = u * cols + off, col = Math.floor(bu), fu = bu - col, fv = v * rows - row;
    const cw = mod(col, cols), id = hash(cw, row, seed);
    const side = Math.min(fu, 1 - fu) / cols;
    const inSlate = smoothstep(-0.0003, 0.0008, side - gap + (vnoise(u, v, 200, 200, seed + 3) - 0.5) * 0.0008);
    // thickness rises toward the butt (fv = 0 is the exposed lower edge, overlapped above)
    const butt = smoothstep(0, 0.06, fv);
    o.h = lerp(0.1, 0.35 + (1 - fv) * 0.55 + (fbm(u, v, 120, 3, seed + 5) - 0.5) * 0.12, inSlate) * lerp(0.4, 1, butt);
    let c = mulRGB(pal[Math.floor(hash(cw, row, seed + 1) * pal.length)], 0.85 + 0.3 * id);
    if (hash(cw, row, seed + 2) < 0.05) c = mixRGB(c, hex(0x6a4a34), 0.35);
    c = mulRGB(c, 0.92 + 0.16 * fbm(u, v, 60, 2, seed + 7));
    o.c = mixRGB(hex(0x1c1e21), c, inSlate);
    o.r = lerp(0.9, 0.62 + 0.15 * id, inSlate);
    o.ao = lerp(0.5, 1, inSlate) * lerp(0.55, 1, butt);
  };
}

/** Limestone ashlar: 600 mm courses, blocks 0.9–1.5 m, 6 mm joints, honed with fossil pitting. */
function ashlar(base: RGB, seed: number): Shader {
  const rows = 6, joint = 0.006 / 3.6;
  // per-course block boundaries (in u, 0..1), deterministic
  const breaks: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const b = [0]; let x = 0;
    while (x < 1) { x += (0.9 + hash(r, b.length, seed) * 0.6) / 3.6; b.push(Math.min(1, x)); }
    if (1 - b[b.length - 2] < 0.2 / 3.6) b.splice(b.length - 2, 1);
    b[b.length - 1] = 1;
    const shift = hash(r, 99, seed);
    breaks.push(b.map((t) => t + shift));
  }
  return (u, v, o) => {
    const row = Math.floor(v * rows) % rows, fv = v * rows - Math.floor(v * rows);
    const br = breaks[row], uu = u + Math.floor(br[0] + 1 - u);
    let k = 0; while (k < br.length - 1 && !(uu >= br[k] && uu < br[k + 1])) k++;
    const a = br[k] ?? 0, b = br[k + 1] ?? 1, uu2 = uu >= a && uu < b ? uu : u;
    const du = Math.min(uu2 - a, b - uu2) * (3.6 / 3.6), dv = Math.min(fv, 1 - fv) / rows;
    const edge = Math.min(Math.abs(du), dv) - joint * 0.5;
    const inS = smoothstep(-0.0002, 0.0006, edge);
    const id = hash(row, k, seed + 3);
    const pits = smoothstep(0.78, 0.86, fbm(u, v, 220, 2, seed + 7));
    const veins = Math.abs(fbm(u, v, 6, 5, seed + 9) - 0.5) < 0.012 ? 1 : 0;
    o.h = lerp(0.3, 1 - pits * 0.25 - smoothstep(0.002, 0, edge) * 0.2 + (fbm(u, v, 64, 3, seed + 5) - 0.5) * 0.06, inS);
    let c = mulRGB(base, 0.9 + 0.16 * id + 0.12 * (fbm(u, v, 12, 4, seed + 11) - 0.5));
    c = mixRGB(c, mulRGB(base, 0.8), veins * 0.3 + pits * 0.35);
    // weathering: soft darkening that drips down from the joints
    const streak = fbm(u, v * 0.15, 40, 2, seed + 17, 6) * smoothstep(0.4, 0, fv) * 0.12;
    c = mulRGB(c, 1 - streak);
    o.c = mixRGB(mulRGB(base, 0.72), c, inS);
    o.r = lerp(0.9, 0.72 + pits * 0.15, inS);
    o.ao = lerp(0.7, 1 - pits * 0.2, inS);
  };
}

function asphalt(seed: number): Shader {
  const W = { f1: 0, f2: 0, id: 0 };
  return (u, v, o) => {
    // aggregate: worley stones at two sizes poking out of the binder
    worley(u, v, 360, seed, W);
    const s1 = smoothstep(0.42, 0.2, W.f1), id1 = W.id;
    worley(u, v, 900, seed + 1, W);
    const s2 = smoothstep(0.38, 0.18, W.f1), id2 = W.id;
    const stone = Math.max(s1 * 0.9, s2 * 0.6);
    const macro = fbm(u, v, 3, 4, seed + 5);
    const ravel = smoothstep(0.66, 0.78, fbm(u, v, 24, 3, seed + 7));
    o.h = 0.4 + s1 * 0.4 + s2 * 0.25 - ravel * 0.25 + (fbm(u, v, 700, 1, seed + 9) - 0.5) * 0.1;
    const binder: RGB = mulRGB(hex(0x2a2a2c), 0.75 + 0.5 * macro);
    const agg = mulRGB(mixRGB(hex(0x6e6c68), hex(0x8f8a82), id1), 0.75 + 0.4 * id2);
    let c = mixRGB(binder, agg, stone * 0.7);
    // oil and tyre polish in long low bands, worn lighter between
    c = mulRGB(c, 0.92 + 0.12 * fbm(u, v, 2, 3, seed + 13));
    o.c = c;
    o.r = clamp01(0.92 - stone * 0.12 - (1 - macro) * 0.06);
    o.ao = 1 - ravel * 0.35 - (1 - stone) * 0.12;
  };
}

/** Broom-finished slabs with saw-cut joints: 2 × 2 slabs of 1.5 m per tile. */
function sidewalk(seed: number): Shader {
  return (u, v, o) => {
    const su = u * 2, sv = v * 2, iu = Math.floor(su), iv = Math.floor(sv), fu = su - iu, fv = sv - iv;
    const dj = Math.min(fu, 1 - fu, fv, 1 - fv) * 1.5;           // metres to the nearest joint
    const joint = smoothstep(0.004, 0.009, dj);
    const slab = hash(iu, iv, seed);
    const broom = vnoise(u, v, 900, 30, seed + 3) * 0.6 + vnoise(u, v, 1700, 60, seed + 4) * 0.4;   // brushed across
    const stain = smoothstep(0.55, 0.85, fbm(u, v, 5, 5, seed + 7));
    const crack = Math.abs(fbm(u, v, 3, 6, seed + 11) - 0.5) < 0.004 && slab > 0.75 ? 1 : 0;
    o.h = joint * (0.7 + broom * 0.2 + (fbm(u, v, 128, 3, seed + 13) - 0.5) * 0.15) - crack * 0.3 - (1 - smoothstep(0.009, 0.02, dj)) * 0.05;
    let c = mulRGB(hex(0xa9a59c), 0.92 + 0.14 * slab + 0.1 * (fbm(u, v, 16, 4, seed + 17) - 0.5));
    c = mixRGB(c, mulRGB(c, 0.7), stain * 0.35);
    c = mixRGB(mulRGB(c, 0.55), c, joint);
    o.c = c;
    o.r = 0.86 + broom * 0.06 - stain * 0.08;
    o.ao = lerp(0.6, 1, joint) * (1 - crack * 0.4);
  };
}

function concrete(seed: number, base = 0x9c9890): Shader {
  return (u, v, o) => {
    const board = Math.floor(v * 13), fv = v * 13 - board;
    const seam = smoothstep(0.0, 0.04, Math.min(fv, 1 - fv));
    const grain = vnoise(u, v, 12, 260, seed + board) * 0.5 + vnoise(u, v, 30, 700, seed + 1) * 0.5;
    const bug = smoothstep(0.86, 0.9, fbm(u, v, 180, 2, seed + 3));
    o.h = 0.6 + grain * 0.2 * (0.5 + 0.5 * hash(board, 0, seed)) - bug * 0.4 - (1 - seam) * 0.15;
    o.c = mulRGB(hex(base), (0.88 + 0.18 * hash(board, 1, seed)) * (0.94 + 0.12 * fbm(u, v, 8, 4, seed + 5)));
    o.r = 0.82 + grain * 0.08;
    o.ao = (1 - bug * 0.5) * lerp(0.85, 1, seam);
  };
}

function stucco(seed: number, base = 0xe8e2d4): Shader {
  return (u, v, o) => {
    const fine = fbm(u, v, 160, 3, seed);
    const float = fbm(u, v, 24, 4, seed + 3);
    o.h = fine * 0.6 + float * 0.4;
    o.c = mulRGB(hex(base), 0.9 + 0.08 * float + 0.05 * (fine - 0.5) - 0.06 * smoothstep(0.6, 0.9, fbm(u, v * 0.2, 6, 3, seed + 7, 2)));
    o.r = 0.86 + 0.06 * fine;
    o.ao = 0.94 + 0.06 * fine;
  };
}

/** Smooth trim: cast stone, painted timber, canvas, membrane, metals. */
function plain(base: number, rough: number, seed: number, grainF: number, grainAmt: number, metal = 0, weaveF = 0): Shader {
  const b = hex(base);
  return (u, v, o) => {
    const g = fbm(u, v, grainF, 3, seed);
    let h = g;
    if (weaveF) h = 0.5 + 0.25 * (Math.sin(u * weaveF * Math.PI * 2) + Math.sin(v * weaveF * Math.PI * 2)) * 0.5 + g * 0.2;
    o.h = h;
    o.c = mulRGB(b, 1 + (g - 0.5) * grainAmt + (fbm(u, v, 4, 3, seed + 5) - 0.5) * grainAmt * 0.6);
    o.r = clamp01(rough + (g - 0.5) * 0.1);
    o.ao = 0.96 + 0.04 * g;
    o.m = metal;
  };
}

/** Float glass: near-black tint, very smooth, faint roller wave + smudges (pane edges come from geometry). */
function glass(seed: number): Shader {
  return (u, v, o) => {
    const wave = Math.sin(v * Math.PI * 2 * 7 + fbm(u, v, 3, 2, seed) * 3) * 0.5 + 0.5;
    const smudge = smoothstep(0.62, 0.82, fbm(u, v, 9, 4, seed + 3));
    o.h = wave * 0.6 + fbm(u, v, 2, 3, seed + 5) * 0.4;
    o.c = mulRGB(hex(0x1d262c), 1 + smudge * 0.25);
    o.r = 0.04 + smudge * 0.12;
    o.ao = 1;
  };
}

/** Furrowed bark: vertical ridges that split and join, plates, lichen spots. Tile 1 × 2 m (v up the trunk). */
function bark(seed: number): Shader {
  return (u, v, o) => {
    // long vertical ridges that wander, split and rejoin (domain-warped ridged noise, 12 across × 2 up per tile)
    const warp = fbm(u, v, 4, 3, seed, 2) - 0.5;
    const x = u + warp * 0.1;
    const r1 = 1 - Math.abs(fbm(x, v, 12, 2, seed + 1, 2) * 2 - 1);
    const r2 = 1 - Math.abs(fbm(x + 0.37, v, 24, 2, seed + 2, 4) * 2 - 1);
    const ridge = Math.max(r1 ** 2.2, r2 ** 3 * 0.7);
    // horizontal cross-checks break the ridges into long plates
    const check = smoothstep(0.6, 0.8, vnoise(x, v, 24, 10, seed + 3)) * smoothstep(0.3, 0.7, ridge);
    const h = ridge * 0.8 - check * 0.12 + (fbm(u, v, 96, 3, seed + 5, 192) - 0.5) * 0.12;
    o.h = h;
    const lichen = smoothstep(0.72, 0.8, fbm(u, v, 10, 4, seed + 7, 20)) * smoothstep(0.35, 0.7, h);
    let c = mixRGB(hex(0x231d18), hex(0x6b6156), smoothstep(0.05, 0.75, h));
    c = mulRGB(c, 0.9 + 0.2 * fbm(u, v, 30, 2, seed + 9, 60));
    c = mixRGB(c, hex(0x8a9476), lichen * 0.45);
    o.c = c;
    o.r = 0.86 + (1 - h) * 0.1;
    o.ao = 0.4 + 0.6 * smoothstep(0.0, 0.55, h);
  };
}

/**
 * Broadleaf cluster atlas, 4 × 4 cells: each cell a spray of 7–13 leaves (ovate, serrated margin, midrib and veins)
 * on a twig, in a range of greens. Alpha = leaf; normal carries the leaf's cupping and veins.
 */
function leafAtlas(seed: number): Shader {
  interface Leaf { x: number; y: number; ang: number; len: number; wid: number; col: RGB; cup: number }
  const cells: { leaves: Leaf[]; twig: [number, number, number, number] }[] = [];
  const greens = [0x3f6b2a, 0x4d7a30, 0x5a8236, 0x37602a, 0x667f2e, 0x2f5524].map(hex);
  for (let c = 0; c < 16; c++) {
    const leaves: Leaf[] = [];
    const n = 16 + Math.floor(hash(c, 0, seed) * 8);
    // twig from the bottom centre up; leaves alternate along it and crowd at the tip
    const tx = 0.5 + (hash(c, 1, seed) - 0.5) * 0.2, ta = (hash(c, 2, seed) - 0.5) * 0.6;
    for (let i = 0; i < n; i++) {
      // a twig with side shoots: leaves fan out round it and fill the cell like a real spray seen from outside
      const t = 0.1 + 0.85 * (i / n) ** 0.7;
      const side = i % 2 ? 1 : -1, reach = 0.05 + hash(c, i + 5, seed) * 0.27;
      const x = tx + Math.sin(ta) * t * 0.62 + side * reach, y = 0.06 + Math.cos(ta) * t * 0.62 + (hash(c, i + 7, seed) - 0.5) * 0.06;
      const ang = ta + side * (0.35 + hash(c, i + 10, seed) * 0.9) * (1 - t * 0.35);
      const len = 0.19 + hash(c, i + 30, seed) * 0.13 - t * 0.02, wid = len * (0.5 + hash(c, i + 50, seed) * 0.14);
      const col = mulRGB(greens[Math.floor(hash(c, i + 70, seed) * greens.length)], 0.8 + hash(c, i + 90, seed) * 0.45);
      leaves.push({ x, y, ang, len, wid, col, cup: 0.5 + hash(c, i + 110, seed) * 0.5 });
    }
    cells.push({ leaves, twig: [tx, 0.02, tx + Math.sin(ta) * 0.7, 0.08 + Math.cos(ta) * 0.75] });
  }
  return (u, v, o) => {
    const cx = Math.min(3, Math.floor(u * 4)), cy = Math.min(3, Math.floor(v * 4));
    const lu = u * 4 - cx, lv = v * 4 - cy, cell = cells[cy * 4 + cx];
    o.a = 0; o.h = 0; o.c = [0.1, 0.16, 0.06]; o.r = 0.6; o.ao = 1;
    // twig
    const [ax, ay, bx, by] = cell.twig;
    const tx = bx - ax, ty = by - ay, tl2 = tx * tx + ty * ty, tt = clamp01(((lu - ax) * tx + (lv - ay) * ty) / tl2);
    const dt = Math.hypot(lu - ax - tx * tt, lv - ay - ty * tt);
    if (dt < 0.012 * (1.2 - tt)) { o.a = 1; o.h = 0.5; o.c = hex(0x4a3a2a); o.r = 0.8; }
    // leaves, last on top
    for (let i = cell.leaves.length - 1; i >= 0; i--) {
      const L = cell.leaves[i], ca = Math.cos(-L.ang), sa = Math.sin(-L.ang);
      const dx = lu - L.x, dy = lv - L.y;
      const px = dx * ca - dy * sa, py = dx * sa + dy * ca;      // py along the leaf (0 at petiole), px across
      const t = py / L.len;
      if (t < 0 || t > 1) continue;
      // ovate outline with a drip tip, serrated margin
      const half = L.wid * 0.5 * Math.sin(Math.PI * t ** 0.85) * (1 - 0.15 * t);
      const serr = 1 - 0.06 * (0.5 + 0.5 * Math.sin(t * 60));
      if (Math.abs(px) > half * serr) continue;
      const across = Math.abs(px) / Math.max(1e-4, half);
      const vein = Math.max(1 - smoothstep(0, 0.06, across), (1 - smoothstep(0, 0.05, Math.abs(Math.sin((t * 7 - across * 1.6) * Math.PI)))) * 0.5 * (1 - across));
      o.a = 1;
      o.h = (1 - across * across) * L.cup * 0.8 + vein * 0.15 + 0.1;
      o.c = mixRGB(mulRGB(L.col, 0.85 + 0.3 * (1 - across)), mulRGB(L.col, 1.35), vein * 0.35);
      o.r = 0.45 + across * 0.15 + vein * 0.1;
      o.ao = 0.75 + 0.25 * (1 - across);
      break;
    }
  };
}

function shaderFor(id: MaterialId): Shader {
  switch (id) {
    case 'asphalt': return asphalt(11);
    case 'concrete_sidewalk': return sidewalk(23);
    case 'concrete': return concrete(29);
    case 'brick_red': return brick([0x8a3324, 0x9b3f2b, 0x7c2e22, 0xa04a32, 0x86402c].map(hex), hex(0xb9b2a4), 31, 0.06);
    case 'brick_buff': return brick([0xc9ad84, 0xd3b98f, 0xbea078, 0xc7a67a].map(hex), hex(0xc8c0b0), 37, 0.04);
    case 'brick_brown': return brick([0x5e3a28, 0x6b4430, 0x573523, 0x74503a].map(hex), hex(0x8e877c), 41, 0.08);
    case 'limestone': return ashlar(hex(0xd8cdb4), 43);
    case 'cast_stone': return plain(0xddd3bd, 0.78, 47, 120, 0.12);
    case 'stucco': return stucco(53);
    case 'glass': return glass(59);
    case 'metal_alu': return plain(0xb9bcc0, 0.32, 61, 300, 0.06, 1);
    case 'metal_dark': return plain(0x2c2f33, 0.45, 67, 200, 0.08, 0.6);
    case 'roof_membrane': return plain(0x8a8a86, 0.9, 71, 60, 0.2);
    case 'slate': return slate(79);
    case 'wood_paint': return plain(0xe9e5da, 0.55, 73, 40, 0.06);
    case 'canvas': return plain(0xe8e2d0, 0.9, 79, 64, 0.08, 0, 64);
    case 'bark': return bark(83);
    case 'leaf': return leafAtlas(89);
  }
}

/**
 * Generate one material's maps. `res` defaults to the def's edge (use `res / 2` for the low tier).
 * ~0.15–0.6 s per 1k map on one core; call it from texgen.worker.ts in games.
 */
export function generateMaterial(id: MaterialId, res?: number): MaterialMaps {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const def = MATERIAL_DEFS[id];
  const N = res ?? def.res, NV = N;
  const sh = shaderFor(id);
  const H = new Float32Array(N * NV);
  const albedo = new Uint8ClampedArray(N * NV * 4), orm = new Uint8ClampedArray(N * NV * 4), normal = new Uint8ClampedArray(N * NV * 4);
  const o: Px = { h: 0, c: [0, 0, 0], r: 0.5, ao: 1 };
  for (let y = 0; y < NV; y++) for (let x = 0; x < N; x++) {
    o.a = undefined; o.m = undefined;
    sh((x + 0.5) / N, (y + 0.5) / NV, o);
    const i = y * N + x, k = i * 4;
    H[i] = o.h;
    albedo[k] = toS(o.c[0]); albedo[k + 1] = toS(o.c[1]); albedo[k + 2] = toS(o.c[2]); albedo[k + 3] = def.alpha ? Math.round(clamp01(o.a ?? 0) * 255) : 255;
    orm[k] = Math.round(clamp01(o.ao) * 255); orm[k + 1] = Math.round(clamp01(o.r) * 255); orm[k + 2] = Math.round(clamp01(o.m ?? def.metal) * 255); orm[k + 3] = Math.round(fbm((x + 0.5) / N, (y + 0.5) / NV, 2, 4, 977) * 255);
  }
  // normals from height (metres): wrap-around central differences keep the tile seamless
  const sx = def.relief / (def.tile[0] / N), sy = def.relief / (def.tile[1] / NV);
  for (let y = 0; y < NV; y++) for (let x = 0; x < N; x++) {
    const xl = (x + N - 1) % N, xr = (x + 1) % N, yd = (y + NV - 1) % NV, yu = (y + 1) % NV;
    const dx = (H[y * N + xr] - H[y * N + xl]) * 0.5 * sx, dy = (H[yu * N + x] - H[yd * N + x]) * 0.5 * sy;
    const l = Math.hypot(dx, dy, 1), k = (y * N + x) * 4;
    normal[k] = Math.round((-dx / l * 0.5 + 0.5) * 255); normal[k + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255); normal[k + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); normal[k + 3] = 255;
  }
  // leaves: bleed colour into the transparent texels so mips don't halo dark
  if (def.alpha) bleed(albedo, N, NV);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return { id, size: N, tile: def.tile, albedo, normal, orm, density: N / def.tile[0], ms: Math.round(t1 - t0) };
}

function bleed(a: Uint8ClampedArray, w: number, h: number) {
  for (let pass = 0; pass < 6; pass++) {
    const src = a.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (src[k + 3] > 0) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = (yy * w + xx) * 4;
        if (src[j + 3] === 0 && !(src[j] || src[j + 1] || src[j + 2])) continue;
        r += src[j]; g += src[j + 1]; b += src[j + 2]; n++;
      }
      if (n) { a[k] = r / n; a[k + 1] = g / n; a[k + 2] = b / n; }
    }
  }
}

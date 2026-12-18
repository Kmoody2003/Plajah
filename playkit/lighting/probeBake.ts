// Irradiance probe bake for a city block (docs/plajah-3d-asset-pipeline.md §3.10). CPU ray casting against the
// block's building boxes and the terrain, no GPU: a grid of light probes, each two SH L2 RGB sets:
//   sky       — sky light reaching the probe, directly or after one bounce off a wall or the street;
//   sunBounce — light from a white sun of intensity π after one bounce. No direct sun: the sun stays a live light,
//               and the runtime scales this set by the live sun colour × intensity / π.
// File format agreed with the Apex look session (games/apex/src/probeGrid.ts loads it): see writeProbeFiles().
//
// Units and basis match services/gamestudio/compiler/lightBaker.ts (bakeIrradianceProbes, sh9Basis): SH of incoming
// radiance, coefficient-major with RGB interleaved, a bounce surface reflecting albedo × light colour × intensity ×
// N·L. The sky model's zenith (≈ 0.19, 0.29, 0.58) is lightBaker's default sky; it brightens toward the horizon.

export interface ProbeBox {
  /** Footprint centre on the ground (world), half sizes, yaw about +Y (radians), height above `y`. */
  x: number; y: number; z: number; hw: number; hd: number; h: number; yaw: number;
  /** Linear albedo of the walls. */
  albedo: [number, number, number];
}

export interface ProbeBakeInput {
  boxes: ProbeBox[];
  /** Terrain height (world y) at x, z. */
  ground: (x: number, z: number) => number;
  groundAlbedo?: [number, number, number];
  /** Unit vector toward the sun. */
  sunDir: [number, number, number];
  /** Grid bounds on the ground plane (world x/z), spacing in metres, heights of the layers above the terrain. */
  min: [number, number]; max: [number, number];
  spacing?: number;
  layers?: number[];
  /** Rays per probe (spherical Fibonacci). */
  rays?: number;
  /** Traverse only cells crossed by a ray on large urban bakes. */
  traverseCells?: boolean;
  tod?: string;
  /** Cooperative yield (the browser main thread); called every ~25 ms. */
  yieldFn?: () => Promise<void>;
}

export interface ProbeBake {
  json: ProbeJson;
  bin: ArrayBuffer;
  stats: { probes: number; inside: number; ms: number };
}

export interface ProbeJson {
  version: 1; origin: [number, number, number]; spacing: [number, null, number]; layers: number[]; layerMode: 'terrain';
  dims: [number, number, number]; encoding: 'sh2-rgb-f16-x2'; tod: string; sunDir: [number, number, number];
  groundBytes: number; probeOffset: number;
}

// ── sky ─────────────────────────────────────────────────────────────────────────────────────────

/** Clear-noon sky radiance (zenith = 1): blue overhead, paler and brighter toward the horizon, a little forward-scatter round the sun. */
function sky(dx: number, dy: number, dz: number, sun: [number, number, number]): [number, number, number] {
  const up = Math.max(0, dy);
  const horizon = Math.pow(1 - up, 3);
  const cosSun = Math.max(0, dx * sun[0] + dy * sun[1] + dz * sun[2]);
  const glow = 0.35 * Math.pow(cosSun, 8);
  const k = 0.58;
  return [k * (0.32 + 0.55 * horizon + glow), k * (0.5 + 0.45 * horizon + glow * 0.9), k * (1.0 + 0.1 * horizon + glow * 0.7)];
}

// ── SH L2 ───────────────────────────────────────────────────────────────────────────────────────

function shBasis(x: number, y: number, z: number, out: Float64Array) {
  out[0] = 0.282095;
  out[1] = 0.488603 * y; out[2] = 0.488603 * z; out[3] = 0.488603 * x;
  out[4] = 1.092548 * x * y; out[5] = 1.092548 * y * z; out[6] = 0.315392 * (3 * z * z - 1);
  out[7] = 1.092548 * x * z; out[8] = 0.546274 * (x * x - y * y);
}

// ── ray casting ─────────────────────────────────────────────────────────────────────────────────

interface Hit { t: number; nx: number; ny: number; nz: number; box: number }

/** Ray against a yawed box: transform into the box frame, slab test. Returns the entry hit (t > eps). */
function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, b: ProbeBox, tMax: number): Hit | null {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  // world → local: rotate by -yaw about Y (local +x = (cos, 0, -sin), local +z = (sin, 0, cos))
  const px = ox - b.x, pz = oz - b.z;
  const lox = px * c - pz * s, loz = px * s + pz * c, loy = oy - b.y;
  const ldx = dx * c - dz * s, ldz = dx * s + dz * c, ldy = dy;
  let t0 = -Infinity, t1 = Infinity, axis = -1, sign = 1;
  const slab = (o: number, d: number, lo: number, hi: number, ax: number) => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let a = (lo - o) / d, bb = (hi - o) / d, sg = -1;
    if (a > bb) { const t = a; a = bb; bb = t; sg = 1; }
    if (a > t0) { t0 = a; axis = ax; sign = sg; }
    if (bb < t1) t1 = bb;
    return t0 <= t1;
  };
  if (!slab(lox, ldx, -b.hw, b.hw, 0) || !slab(loy, ldy, 0, b.h, 1) || !slab(loz, ldz, -b.hd, b.hd, 2)) return null;
  if (t0 < 1e-3 || t0 > tMax || axis < 0) return null;
  // normal in local, back to world
  const lnx = axis === 0 ? sign : 0, lny = axis === 1 ? sign : 0, lnz = axis === 2 ? sign : 0;
  return { t: t0, nx: lnx * c + lnz * s, ny: lny, nz: -lnx * s + lnz * c, box: 0 };
}

function insideBox(x: number, y: number, z: number, b: ProbeBox): boolean {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw), px = x - b.x, pz = z - b.z;
  const lx = px * c - pz * s, lz = px * s + pz * c;
  return Math.abs(lx) <= b.hw && Math.abs(lz) <= b.hd && y >= b.y && y <= b.y + b.h;
}

// ── float16 ─────────────────────────────────────────────────────────────────────────────────────

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function toHalf(v: number): number {
  f32[0] = v; const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  let e = ((x >>> 23) & 0xff) - 127 + 15, mant = ((x & 0x7fffff) + 0x1000) >>> 13;   // round to nearest
  if (mant === 0x400) { mant = 0; e++; }
  if (e <= 0) return sign;                                   // flush tiny values to zero
  if (e >= 31) return sign | 0x7bff;                         // clamp to max finite
  return sign | (e << 10) | mant;
}

// ── bake ────────────────────────────────────────────────────────────────────────────────────────

export async function bakeProbes(o: ProbeBakeInput): Promise<ProbeBake> {
  const t0 = performance.now();
  const sp = o.spacing ?? 8, layers = o.layers ?? [0.5, 3, 8, 20], N = o.rays ?? 160;
  const gA = o.groundAlbedo ?? [0.16, 0.16, 0.17];
  const sun = o.sunDir;
  const nx = Math.max(1, Math.ceil((o.max[0] - o.min[0]) / sp) + 1), nz = Math.max(1, Math.ceil((o.max[1] - o.min[1]) / sp) + 1), ny = layers.length;
  const total = nx * ny * nz;

  // ray directions (spherical Fibonacci) and their SH weights
  const dirs = new Float64Array(N * 3), Y = new Float64Array(N * 9), tmp = new Float64Array(9);
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), phi = i * Math.PI * (3 - Math.sqrt(5));
    dirs[i * 3] = Math.cos(phi) * r; dirs[i * 3 + 1] = y; dirs[i * 3 + 2] = Math.sin(phi) * r;
    shBasis(dirs[i * 3], y, dirs[i * 3 + 2], tmp); Y.set(tmp, i * 9);
  }
  const w = (4 * Math.PI) / N;

  // ground heights per column
  const groundH = new Float32Array(nx * nz);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) groundH[k * nx + i] = o.ground(o.min[0] + i * sp, o.min[1] + k * sp);

  // a coarse 2D bucket grid of boxes (32 m) so each ray only tests boxes it can reach within 160 m
  const REACH = 160, CELL = 32;
  const bx0 = o.min[0] - REACH, bz0 = o.min[1] - REACH;
  const bnx = Math.ceil((o.max[0] - o.min[0] + 2 * REACH) / CELL) + 1, bnz = Math.ceil((o.max[1] - o.min[1] + 2 * REACH) / CELL) + 1;
  const buckets: number[][] = Array.from({ length: bnx * bnz }, () => []);
  o.boxes.forEach((b, bi) => {
    const r = Math.hypot(b.hw, b.hd);
    for (let cz = Math.floor((b.z - r - bz0) / CELL); cz <= Math.floor((b.z + r - bz0) / CELL); cz++)
      for (let cx = Math.floor((b.x - r - bx0) / CELL); cx <= Math.floor((b.x + r - bx0) / CELL); cx++)
        if (cx >= 0 && cz >= 0 && cx < bnx && cz < bnz) buckets[cz * bnx + cx].push(bi);
  });
  const near = (x: number, z: number, rad: number): number[] => {
    if (o.traverseCells) return buckets[Math.floor((z - bz0) / CELL) * bnx + Math.floor((x - bx0) / CELL)] ?? [];
    const set = new Set<number>();
    for (let cz = Math.floor((z - rad - bz0) / CELL); cz <= Math.floor((z + rad - bz0) / CELL); cz++)
      for (let cx = Math.floor((x - rad - bx0) / CELL); cx <= Math.floor((x + rad - bx0) / CELL); cx++)
        if (cx >= 0 && cz >= 0 && cx < bnx && cz < bnz) for (const bi of buckets[cz * bnx + cx]) set.add(bi);
    return [...set];
  };

  const cast = (cand: number[], ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number, g: number): (Hit & { ground?: boolean }) | null => {
    let best: (Hit & { ground?: boolean }) | null = null;
    if (o.traverseCells) {
      // Amanatides-Woo traversal in XZ. A box may span several cells. Stop only
      // when the closest intersection lies before the next cell boundary.
      let ix = Math.floor((ox - bx0) / CELL), iz = Math.floor((oz - bz0) / CELL);
      const sx = Math.sign(dx), sz = Math.sign(dz);
      let tx = dx ? (bx0 + (ix + (dx > 0 ? 1 : 0)) * CELL - ox) / dx : Infinity;
      let tz = dz ? (bz0 + (iz + (dz > 0 ? 1 : 0)) * CELL - oz) / dz : Infinity;
      const floorT = dy < -1e-4 ? (g - oy) / dy : Infinity;
      const limit = floorT > 1e-3 ? Math.min(tMax, floorT) : tMax;
      while (ix >= 0 && ix < bnx && iz >= 0 && iz < bnz) {
        for (const bi of buckets[iz * bnx + ix]) {
          const h = rayBox(ox, oy, oz, dx, dy, dz, o.boxes[bi], best ? best.t : limit);
          if (h && (!best || h.t < best.t)) { h.box = bi; best = h; }
        }
        if (Math.min(tx, tz) >= (best ? best.t : limit)) break;
        if (tx < tz) { ix += sx; tx += CELL / Math.abs(dx); }
        else { iz += sz; tz += CELL / Math.abs(dz); }
      }
    } else for (const bi of cand) { const h = rayBox(ox, oy, oz, dx, dy, dz, o.boxes[bi], best ? best.t : tMax); if (h && (!best || h.t < best.t)) { h.box = bi; best = h; } }
    // the terrain, taken as locally flat at the probe column's ground height
    if (dy < -1e-4) { const t = (g - oy) / dy; if (t > 1e-3 && t < (best ? best.t : tMax)) best = { t, nx: 0, ny: 1, nz: 0, box: -1, ground: true }; }
    return best;
  };

  // sky irradiance on a surface, before occlusion: π × mean sky radiance over the hemisphere (cheap estimate)
  const skyE = (ny_: number): [number, number, number] => {
    const s = sky(0, 1, 0, sun), h = sky(1, 0, 0, sun), up = (ny_ + 1) / 2;
    return [Math.PI * (s[0] * up + h[0] * (1 - up)) * 0.5, Math.PI * (s[1] * up + h[1] * (1 - up)) * 0.5, Math.PI * (s[2] * up + h[2] * (1 - up)) * 0.5];
  };
  // a wall in a street sees about half its sky, the street a bit more (the canyon around it)
  const SKYVIS_WALL = 0.45, SKYVIS_GROUND = 0.65;

  const skyC = new Float32Array(total * 27), sunC = new Float32Array(total * 27);
  const inside = new Uint8Array(total);
  let last = performance.now();
  for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const p = (j * nz + k) * nx + i;
    const g = groundH[k * nx + i], px = o.min[0] + i * sp, pz = o.min[1] + k * sp, py = g + layers[j];
    const cand = near(px, pz, REACH);
    if (cand.some((bi) => insideBox(px, py, pz, o.boxes[bi]))) { inside[p] = 1; continue; }
    const S = skyC.subarray(p * 27, p * 27 + 27), U = sunC.subarray(p * 27, p * 27 + 27);
    for (let r = 0; r < N; r++) {
      const dx = dirs[r * 3], dy = dirs[r * 3 + 1], dz = dirs[r * 3 + 2];
      const hit = cast(cand, px, py, pz, dx, dy, dz, REACH, g);
      let sr: number, sg: number, sb: number, ur = 0, ug = 0, ub = 0;
      if (!hit) { [sr, sg, sb] = sky(dx, dy, dz, sun); }
      else {
        const alb = hit.ground ? gA : o.boxes[hit.box].albedo;
        const E = skyE(hit.ny), vis = hit.ground ? SKYVIS_GROUND : SKYVIS_WALL;
        sr = (alb[0] / Math.PI) * E[0] * vis; sg = (alb[1] / Math.PI) * E[1] * vis; sb = (alb[2] / Math.PI) * E[2] * vis;
        // sun bounce: the hit surface lit by a white sun of intensity π (lightBaker's albedo × colour × intensity × N·L)
        const ndl = hit.nx * sun[0] + hit.ny * sun[1] + hit.nz * sun[2];
        if (ndl > 0) {
          const hx = px + dx * hit.t + hit.nx * 0.02, hy = py + dy * hit.t + hit.ny * 0.02, hz = pz + dz * hit.t + hit.nz * 0.02;
          const shadow = cast(near(hx, hz, REACH), hx, hy, hz, sun[0], sun[1], sun[2], REACH, -1e9);
          if (!shadow) { ur = alb[0] * Math.PI * ndl; ug = alb[1] * Math.PI * ndl; ub = alb[2] * Math.PI * ndl; }
        }
      }
      for (let c = 0; c < 9; c++) {
        const yw = Y[r * 9 + c] * w;
        S[c * 3] += sr * yw; S[c * 3 + 1] += sg * yw; S[c * 3 + 2] += sb * yw;
        U[c * 3] += ur * yw; U[c * 3 + 1] += ug * yw; U[c * 3 + 2] += ub * yw;
      }
    }
    if (o.yieldFn && performance.now() - last > 25) { await o.yieldFn(); last = performance.now(); }
  }

  // probes inside buildings take the nearest outside probe in their layer (so trilinear lookups near walls don't
  // pull in black)
  let insideCount = 0;
  for (let p = 0; p < total; p++) insideCount += inside[p];
  for (let pass = 0; pass < Math.max(nx, nz) && insideCount; pass++) {
    let fixed = 0;
    const was = inside.slice();
    for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const p = (j * nz + k) * nx + i;
      if (!was[p]) continue;
      for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + di, kk = k + dk;
        if (ii < 0 || kk < 0 || ii >= nx || kk >= nz) continue;
        const q = (j * nz + kk) * nx + ii;
        if (was[q]) continue;
        skyC.copyWithin(p * 27, q * 27, q * 27 + 27); sunC.copyWithin(p * 27, q * 27, q * 27 + 27);
        inside[p] = 0; fixed++; break;
      }
    }
    if (!fixed) break;
  }

  // write: ground heights (f32), then per probe sky[27] then sunBounce[27] (f16), all little-endian
  const groundBytes = nx * nz * 4, probeOffset = groundBytes;
  const bin = new ArrayBuffer(groundBytes + total * 54 * 2);
  const dv = new DataView(bin);
  for (let c = 0; c < nx * nz; c++) dv.setFloat32(c * 4, groundH[c], true);
  for (let p = 0; p < total; p++) {
    const base = probeOffset + p * 108;
    for (let c = 0; c < 27; c++) { dv.setUint16(base + c * 2, toHalf(skyC[p * 27 + c]), true); dv.setUint16(base + 54 + c * 2, toHalf(sunC[p * 27 + c]), true); }
  }
  const json: ProbeJson = {
    version: 1, origin: [o.min[0], 0, o.min[1]], spacing: [sp, null, sp], layers, layerMode: 'terrain', dims: [nx, ny, nz],
    encoding: 'sh2-rgb-f16-x2', tod: o.tod ?? 'clear-noon', sunDir: sun, groundBytes, probeOffset,
  };
  return { json, bin, stats: { probes: total, inside: insideCount, ms: Math.round(performance.now() - t0) } };
}

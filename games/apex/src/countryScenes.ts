import { dirtStones, layDirt, type DirtStation } from './dirtRoad';
import { MOUTH_CLEAR } from './civil/guardrail';
import { makeDirtRoadMaterial } from './shoulderMaterial';
import * as THREE from 'three';
import { asGroundPaint } from '../../../playkit/render/groundPaint';
import { buildCoveredBridge, coveredBridgeStone, metreUV } from './library/coveredBridge';
import { GRID } from './grid';
import { crossSlopes, roadBed, SURFACE_LIFT } from '../../../services/civil/grade';
import { loadTexTwin } from './texTwin';
import { passingZones, PASS_TILE_M, JUNCTION_CLEAR, ZONE_SOLID, ZONE_BOTH, ZONE_FWD } from './civil/passingZones';

/**
 * Countryside set pieces for the reference shots (docs/apex-elohim/reference-scenes.md):
 * Millbrook Creek, a covered bridge over it, Millbrook Road (paved, S-curves and a hairpin) and Hollow Lane (dirt, to the Hollow barn).
 * Data are plain polylines; carveCreek() cuts the creek into the height map before the terrain is meshed, buildCountryScenes() lays everything on it.
 */
export interface Pt { x: number; z: number }

export const CREEK: Pt[] = [
  { x: -650, z: -1250 }, { x: -720, z: -1420 }, { x: -800, z: -1560 }, { x: -850, z: -1680 }, { x: -885, z: -1800 }, { x: -930, z: -1950 }, { x: -985, z: -2100 },
];
export const CREEK_WATER_HALF = 7;   // the water ribbon is 14 m wide
const CARVE_R = 36;                  // the cut valley reaches this far from the centre line

/** Millbrook Road: paved, west to east across the creek, S-curves, a hairpin at the east end. */
export const MILLBROOK: Pt[] = [
  { x: -1700, z: -1500 }, { x: -1560, z: -1560 }, { x: -1420, z: -1700 }, { x: -1280, z: -1690 }, { x: -1150, z: -1590 }, { x: -1020, z: -1600 }, { x: -930, z: -1660 },
  { x: -850, z: -1680 }, { x: -770, z: -1690 }, { x: -650, z: -1700 }, { x: -520, z: -1660 }, { x: -420, z: -1560 }, { x: -380, z: -1440 }, { x: -430, z: -1350 },
  { x: -520, z: -1380 }, { x: -540, z: -1470 }, { x: -480, z: -1540 },
];
/** Hollow Lane: unpaved, from Millbrook Road at the S-curve down to the barn. */
export const HOLLOW: Pt[] = [
  { x: -1280, z: -1690 }, { x: -1300, z: -1610 }, { x: -1360, z: -1540 }, { x: -1330, z: -1470 }, { x: -1250, z: -1430 }, { x: -1230, z: -1360 }, { x: -1290, z: -1310 }, { x: -1380, z: -1300 }, { x: -1450, z: -1330 },
];
export const BRIDGE = { at: { x: -850, z: -1680 }, half: 15, causeway: 34 };   // roof and walls reach 15 m each way, the deck and approaches 34 m
export const BARN = { x: -1330, z: -1255, rotY: 0.5 };

function catmull(pts: Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  const P = (i: number): Pt => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    const n = Math.max(2, Math.round(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step));
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ ...pts[pts.length - 1] });
  return out;
}

/**
 * A road's centreline every `step` metres: the polyline resampled evenly, then lightly smoothed (three passes of a 1-2-1 average, the
 * ends held). Unlike a Catmull-Rom spline it cannot overshoot: a short segment between two long ones (where traced roads meet, or a
 * kept corner) made the spline loop tens of metres off the road, and the pavement read its profile from the wrong place.
 */
function evenLine(pts: Pt[], step: number): Pt[] {
  if (pts.length < 2) return pts.slice();
  const out: Pt[] = [{ ...pts[0] }];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z);
    let d = step - carry;
    while (d < L) { out.push({ x: a.x + (b.x - a.x) * (d / L), z: a.z + (b.z - a.z) * (d / L) }); d += step; }
    carry = L - (d - step);
  }
  const last = pts[pts.length - 1], q = out[out.length - 1];
  if (Math.hypot(last.x - q.x, last.z - q.z) < step * 0.4 && out.length > 1) out[out.length - 1] = { ...last }; else out.push({ ...last });
  for (let pass = 0; pass < 3; pass++) for (let i = 1, prev = { ...out[0] }; i < out.length - 1; i++) {
    const cur = { ...out[i] };
    out[i] = { x: (prev.x + 2 * cur.x + out[i + 1].x) / 4, z: (prev.z + 2 * cur.z + out[i + 1].z) / 4 };
    prev = cur;
  }
  return out;
}

/** the creek's centre line with the bed height (raw map units) and water height along it; filled by carveCreek */
export const creekLine: { x: number; z: number; bed: number; water: number }[] = [];

export function carveCreek(heights: Float32Array, W: number, H: number, mpp: number): void {
  const line = catmull(CREEK, 6);
  const px = (x: number): number => (x - GRID.ox) / mpp + W / 2, pz = (z: number): number => (z - GRID.oz) / mpp + H / 2;
  const raw = (x: number, z: number): number => {
    const ix = Math.max(0, Math.min(W - 1, Math.round(px(x)))), iz = Math.max(0, Math.min(H - 1, Math.round(pz(z))));
    return heights[iz * W + ix];
  };
  // bed: the ground along the line, smoothed over ±150 m, never rising downstream, 2.4 m under it
  const g = line.map((p) => raw(p.x, p.z));
  const sm = g.map((_, i) => { let s = 0, n = 0; for (let k = -25; k <= 25; k++) { const j = i + k; if (j < 0 || j >= g.length) continue; s += g[j]; n++; } return s / n; });
  let run = Infinity;
  creekLine.length = 0;
  line.forEach((p, i) => {
    run = Math.min(run, sm[i] - 2.4);
    const bed = Math.min(run, g[i] - 1.2);
    creekLine.push({ x: p.x, z: p.z, bed, water: bed + 1.0 });
  });
  // the cut: every map pixel near the line comes down to the bed, with banks that rise to meet the ground
  const cell = 24, hash = new Map<number, number[]>();
  creekLine.forEach((p, i) => { const k = Math.floor(p.x / cell) * 8192 + Math.floor(p.z / cell); const a = hash.get(k) ?? []; a.push(i); hash.set(k, a); });
  const x0 = Math.floor(px(Math.min(...creekLine.map((p) => p.x)) - CARVE_R * 1.5)), x1 = Math.ceil(px(Math.max(...creekLine.map((p) => p.x)) + CARVE_R * 1.5));
  const z0 = Math.floor(pz(Math.min(...creekLine.map((p) => p.z)) - CARVE_R * 1.5)), z1 = Math.ceil(pz(Math.max(...creekLine.map((p) => p.z)) + CARVE_R * 1.5));
  for (let iz = Math.max(0, z0); iz <= Math.min(H - 1, z1); iz++) for (let ix = Math.max(0, x0); ix <= Math.min(W - 1, x1); ix++) {
    const x = (((ix - W / 2) * mpp) + GRID.ox), z = (((iz - H / 2) * mpp) + GRID.oz);
    let best = 1e9, bi = -1;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const l = hash.get((cx + a) * 8192 + cz + b); if (!l) continue;
      for (const i of l) { const d = Math.hypot(creekLine[i].x - x, creekLine[i].z - z); if (d < best) { best = d; bi = i; } }
    }
    if (bi < 0 || best > CARVE_R) continue;
    const bed = creekLine[bi].bed;
    const t = Math.max(0, (best - 8) / (CARVE_R - 8));
    const target = best <= 8 ? bed : bed + 0.15 + Math.pow(t, 1.4) * 14;
    const k = iz * W + ix;
    if (target < heights[k]) heights[k] = target;
  }
}

export interface Shoreline { xz: number[][]; y: number[]; gallery: { from: number; to: number } }

/** grade the hillside along the shoreline highway: the road bed is flat, and the ground is cut or filled to meet it over about 40 m */
export function carveShoreline(heights: Float32Array, W: number, H: number, mpp: number, hw: Shoreline): void {
  const line: { x: number; z: number; y: number; gal: boolean }[] = [];
  for (let i = 0; i < hw.xz.length - 1; i++) {
    const a = hw.xz[i], b = hw.xz[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6)), gal = i >= hw.gallery.from && i <= hw.gallery.to;
    for (let k = 0; k < n; k++) { const t = k / n; line.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, y: hw.y[i] + (hw.y[i + 1] - hw.y[i]) * t, gal }); }
  }
  // how far into the gallery each point is: 0 at the portals, 1 once 60 m inside, so the cliff grows out of the hillside at both ends
  const fade = new Float32Array(line.length);
  { let run = 0; for (let i = 0; i < line.length; i++) { run = line[i].gal ? run + 6 : 0; fade[i] = run; }
    run = 0; for (let i = line.length - 1; i >= 0; i--) { run = line[i].gal ? run + 6 : 0; const t = Math.min(1, Math.min(fade[i], run) / 60); fade[i] = line[i].gal ? t * t * (3 - 2 * t) : 0; } }
  const cell = 24, hash = new Map<number, number[]>();
  const activeCells = new Set<number>();
  const activeList: [number, number][] = [];
  const radCells = 4; // 4 * 24 m = 96 m >= GR (90 m)
  line.forEach((p, i) => {
    const cx = Math.floor(p.x / cell), cz = Math.floor(p.z / cell);
    const k = cx * 8192 + cz;
    const a = hash.get(k);
    if (a) a.push(i); else hash.set(k, [i]);
    for (let dx = -radCells; dx <= radCells; dx++) {
      for (let dz = -radCells; dz <= radCells; dz++) {
        const ax = cx + dx, az = cz + dz, ak = ax * 8192 + az;
        if (!activeCells.has(ak)) { activeCells.add(ak); activeList.push([ax, az]); }
      }
    }
  });
  const R = 84, FLAT = 26;   // the terrain mesh has a vertex every 24 m: the flat bed must reach past the next vertex on each side or a slope vertex lifts the road under the ground
  const GR = 90;             // the gallery's cliff reaches this far each side
  const GR2 = GR * GR;
  const ss = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Process ONLY heightmap pixels inside the active corridor cells (~100x fewer pixels than scanning the full diagonal bbox!)
  for (let ci = 0; ci < activeList.length; ci++) {
    const [cx, cz] = activeList[ci];
    const wx0 = cx * cell, wx1 = wx0 + cell;
    const wz0 = cz * cell, wz1 = wz0 + cell;
    const ix0 = Math.max(0, Math.floor((wx0 - GRID.ox) / mpp + W / 2));
    const ix1 = Math.min(W - 1, Math.ceil((wx1 - GRID.ox) / mpp + W / 2));
    const iz0 = Math.max(0, Math.floor((wz0 - GRID.oz) / mpp + H / 2));
    const iz1 = Math.min(H - 1, Math.ceil((wz1 - GRID.oz) / mpp + H / 2));
    // Collect candidate line indices once per 24x24 m cell instead of 81 Map.get() calls per pixel!
    const cand: number[] = [];
    for (let a = -radCells; a <= radCells; a++) {
      for (let b = -radCells; b <= radCells; b++) {
        const l = hash.get((cx + a) * 8192 + cz + b);
        if (l) for (let m = 0; m < l.length; m++) cand.push(l[m]);
      }
    }
    if (!cand.length) continue;
    for (let iz = iz0; iz <= iz1; iz++) {
      const z = ((iz - H / 2) * mpp) + GRID.oz;
      if (z < wz0 || z >= wz1) continue;
      for (let ix = ix0; ix <= ix1; ix++) {
        const x = ((ix - W / 2) * mpp) + GRID.ox;
        if (x < wx0 || x >= wx1) continue;
        let best2 = GR2, bi = -1;
        for (let m = 0; m < cand.length; m++) {
          const idx = cand[m], p = line[idx];
          const dx = p.x - x, dz = p.z - z, d2 = dx * dx + dz * dz;
          if (d2 < best2) { best2 = d2; bi = idx; }
        }
        if (bi < 0) continue;
        const best = Math.sqrt(best2);
        const k = iz * W + ix, nat = heights[k], bed = line[bi].y - 0.25, f = fade[bi];
        // the ordinary road: a flat bed, cut or filled to meet the hillside over R
        let road = nat;
        if (best <= R) { const w = 1 - ss(FLAT, R, best); road = nat * (1 - w) + bed * w; }
        if (f <= 0) { heights[k] = road; continue; }
        // the gallery: the road is a ledge cut into a cliff. Inland the rock rises straight up behind the gallery roof to ~26 m over the road and only then gives way to
        // the hill; on the lake side the ledge stands on a steep rock face that drops ~22 m towards the beach.
        let gal: number;
        if (best > GR) gal = nat;
        else if (x > line[bi].x) {                                               // inland
          const cliff = best <= 6 ? bed : Math.max(nat, bed + 34.25 * ss(6, 17, best));
          gal = best <= 6 ? bed : cliff * (1 - ss(55, GR, best)) + nat * ss(55, GR, best);
        } else {                                                                 // lake side
          const face = best <= 8 ? bed : Math.min(nat, bed - 22 * ss(8, 20, best));
          gal = best <= 8 ? bed : face * (1 - ss(46, GR, best)) + nat * ss(46, GR, best);
        }
        heights[k] = road * (1 - f) + gal * f;
      }
    }
  }
}

/** points with the half width of the road they belong to: the test is distance < half width + r, so wide roads are covered edge to edge */
function makeCorridor(pts: (Pt & { h?: number })[]): (x: number, z: number, r: number) => boolean {
  const C = 24, h = new Map<number, number[]>();
  for (const p of pts) { const k = Math.floor(p.x / C) * 8192 + Math.floor(p.z / C); let a = h.get(k); if (!a) { a = []; h.set(k, a); } a.push(p.x, p.z, p.h ?? 0); }
  return (x, z, r) => {
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = h.get((cx + i) * 8192 + cz + j); if (!a) continue;
      for (let k = 0; k < a.length; k += 3) { const dx = a[k] - x, dz = a[k + 1] - z, rr = a[k + 2] + r; if (dx * dx + dz * dz < rr * rr) return true; }
    }
    return false;
  };
}

function rng(seed: number): () => number { let s = seed | 0 || 1; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

function noiseTex(base: [number, number, number], speck: number, tracks: boolean, repX: number, repY: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!, r = rng(17);
  g.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) { const v = (r() - 0.5) * speck; g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 240 : 0},${v > 0 ? 220 : 0},${Math.abs(v) / 255})`; g.fillRect(r() * 256, r() * 256, 1 + r() * 3, 1 + r() * 3); }
  if (tracks) { for (const [x, w, c] of [[81, 26, '40,30,20,0.24'], [175, 26, '40,30,20,0.24'], [128, 22, '210,190,150,0.16']] as const) { const rgb = c.slice(0, c.lastIndexOf(',')), gr = g.createLinearGradient(x - w, 0, x + w, 0); gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(0.5, `rgba(${c})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(x - w, 0, w * 2, 256); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX, repY); t.anisotropy = 4; return t;
}

/**
 * Photoreal crushed-limestone gravel & dusty Michigan dirt shoulder texture (512x512 RGBA):
 * - u = 0.00..0.16: asphalt-dust & broken aggregate collar gripping the road edge seamlessly
 * - u = 0.16..0.68: graded crushed gravel, warm tan earth, subtle off-edge tire wear & pebble grain
 * - u = 0.68..1.00: irregular organic noise-feathered alpha fade into roadside grass/ditch (zero harsh seam!)
 */
let cachedGravelShoulderTex: THREE.CanvasTexture | null = null;
function gravelShoulderTex(): THREE.CanvasTexture {
  if (cachedGravelShoulderTex) return cachedGravelShoulderTex;
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  const d = img.data;
  const r = rng(407);
  // Tileable value noise across Y (along road) so shoulder texture repeats cleanly with zero visible seam
  const GY = 64, GX = 32;
  const grid = new Float32Array(GX * GY);
  for (let i = 0; i < grid.length; i++) grid[i] = r();
  const sampleN = (u: number, v: number, freqX: number, freqY: number): number => {
    const fx = u * freqX, fy = ((v % 1) + 1) % 1 * freqY;
    const x0 = Math.floor(fx) % GX, y0 = Math.floor(fy) % GY;
    const x1 = (x0 + 1) % GX, y1 = (y0 + 1) % GY;
    const tx = fx - Math.floor(fx), ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = grid[y0 * GX + x0], b = grid[y0 * GX + x1];
    const e = grid[y1 * GX + x0], f = grid[y1 * GX + x1];
    return (a + (b - a) * sx) * (1 - sy) + (e + (f - e) * sx) * sy;
  };
  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / (N - 1); // 0 = road asphalt edge, 1 = outer grass verge
      const macro = sampleN(u, v, 8, 12);
      const mid = sampleN(u, v, 18, 28);
      const pebble = r();
      const grit = (pebble - 0.5) * 46 + (mid - 0.5) * 28;
      // Transition from weathered asphalt dust near edge (u < 0.16) -> warm crushed limestone/tan dirt -> dark earthy verge
      const tAsph = Math.min(1, Math.max(0, (u - 0.04) / 0.18));
      const tEarth = Math.min(1, Math.max(0, (u - 0.50) / 0.42));
      let cr = 74 * (1 - tAsph) + 148 * tAsph;
      let cg = 72 * (1 - tAsph) + 136 * tAsph;
      let cb = 70 * (1 - tAsph) + 114 * tAsph;
      // Blend outer dirt edge slightly darker & earthier where grass roots take hold
      cr = cr * (1 - tEarth * 0.28) + 92 * (tEarth * 0.28);
      cg = cg * (1 - tEarth * 0.22) + 86 * (tEarth * 0.22);
      cb = cb * (1 - tEarth * 0.34) + 60 * (tEarth * 0.34);
      // Subtle scattered bright limestone chips & dark pebbles
      if (pebble > 0.90) { cr += 34; cg += 32; cb += 26; }
      else if (pebble < 0.09) { cr -= 32; cg -= 30; cb -= 26; }
      const idx = (y * N + x) * 4;
      d[idx] = Math.max(0, Math.min(255, Math.round(cr + grit)));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(cg + grit * 0.95)));
      d[idx + 2] = Math.max(0, Math.min(255, Math.round(cb + grit * 0.85)));
      // Inner lip softly grips the asphalt edge; outer edge organically feathers out with wavy noise!
      const innerA = Math.min(1, u / 0.05);
      const edgeNoise = (macro - 0.5) * 0.26 + (mid - 0.5) * 0.12;
      const outerA = 1 - Math.min(1, Math.max(0, (u - (0.58 + edgeNoise)) / 0.34));
      const alpha = innerA * outerA * outerA * (3 - 2 * outerA);
      d[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 246)));
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  cachedGravelShoulderTex = t;
  return t;
}

/** weathered cliff rock: level strata across u, joints across v, lichen speckle (bump: the same layout in grey) */
function cliffRockTex(bump = false): THREE.CanvasTexture {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, r = rng(31);
  g.fillStyle = bump ? '#808080' : 'rgb(128,122,112)'; g.fillRect(0, 0, N, N);
  // strata: bands of varying thickness and tone, each a little wavy
  for (let x = 0; x < N;) {
    const w = 6 + r() * 34, t = (r() - 0.5);
    const col = bump ? `rgba(${t > 0 ? 255 : 0},${t > 0 ? 255 : 0},${t > 0 ? 255 : 0},${Math.abs(t) * 0.7})` : `rgba(${t > 0 ? 196 : 70},${t > 0 ? 184 : 66},${t > 0 ? 160 : 60},${Math.abs(t) * 0.75})`;
    g.fillStyle = col; g.beginPath();
    for (let y = 0; y <= N; y += 16) g.lineTo(x + Math.sin(y * 0.02 + x) * 3, y);
    for (let y = N; y >= 0; y -= 16) g.lineTo(x + w + Math.sin(y * 0.02 + x + 1) * 3, y);
    g.fill();
    g.fillStyle = bump ? 'rgba(0,0,0,0.55)' : 'rgba(30,28,26,0.45)'; g.fillRect(x + w - 1.5, 0, 2, N);          // the bedding plane between two beds
    x += w;
  }
  // joints: short dark cracks across the beds
  for (let i = 0; i < 260; i++) { const x = r() * N, y = r() * N, l = 8 + r() * 40; g.fillStyle = bump ? 'rgba(0,0,0,0.6)' : 'rgba(25,24,22,0.5)'; g.fillRect(x, y, l, 1 + r() * 1.5); }
  // speckle and lichen
  for (let i = 0; i < 9000; i++) { const v = r() - 0.5; g.fillStyle = bump ? `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) * 0.5})` : `rgba(${v > 0 ? 230 : 20},${v > 0 ? 225 : 20},${v > 0 ? 210 : 18},${Math.abs(v) * 0.35})`; g.fillRect(r() * N, r() * N, 1 + r() * 2, 1 + r() * 2); }
  if (!bump) for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(${90 + r() * 40},${100 + r() * 30},${60 + r() * 20},${0.18 + r() * 0.2})`; g.beginPath(); g.arc(r() * N, r() * N, 2 + r() * 9, 0, 6.3); g.fill(); }
  const t = new THREE.CanvasTexture(c); if (!bump) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.6, 0.35); t.anisotropy = 8; return t;
}

export interface CountryScenes {
  group: THREE.Group;
  roads: THREE.Mesh[];
  pavedNear: (x: number, z: number, r: number) => boolean;
  dirtNear: (x: number, z: number, r: number) => boolean;
  /** world-space spots to photograph from: name, camera position, target */
  shots: { name: string; cam: [number, number, number]; at: [number, number, number] }[];
  /** every paved road as drawn (the smoothed line, its surface height, half width), for the curbs and sidewalks (src/townStreets.ts) */
  pavedRuns: { line: Pt[]; ys: number[]; half: number; town: boolean; /** laid on a designed profile */ design?: boolean }[];
  /** where each driveway meets its street */
  driveMouths: Pt[];
  /** the mist lying on Millbrook Creek: set material.opacity from the weather (0 hides it) */
  mist: THREE.Mesh | null;
  /** the retaining walls and guardrails beside the country roads, as boxes for the car physics (centre, half width, half length, yaw) */
  /** colliders: retaining walls and guardrails from the ground up; bridge parapets only over their deck's height (`y0`..`y1`), so a road under the bridge passes */
  barriers: { x: number; z: number; hw: number; hd: number; rot: number; y0?: number; y1?: number }[];
  /** the guardrails' lines (h: the beam's height as a share of full, 0 at a buried terminal), by road, for the rail audit */
  railRuns: { road: string; pts: { x: number; y: number; z: number; h: number }[] }[];
  /** delineator posts laid beside the rural paved roads */
  delineators: number;
  /** 0 day .. 1 night: the delineators' reflectors light up as if caught in the headlights */
  setNight: (k: number) => void;
}

/** delineator spacing on a tangent (MUTCD 3F.04: 200-528 ft; closer here, every post a speed cue) */
const DELIN_M = 50;
/** the reflectors' glow at full night */
const DELIN_GLOW = 1.8;

/** a straight two-point run resampled every `step` metres (driveways: no spline overshoot) */
function straight(xz: number[][], step: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < xz.length - 1; i++) { const a = xz[i], b = xz[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let k = 0; k < n; k++) out.push({ x: a[0] + (b[0] - a[0]) * k / n, z: a[1] + (b[1] - a[1]) * k / n }); }
  const l = xz[xz.length - 1]; out.push({ x: l[0], z: l[1] });
  return out;
}

export interface RoadNetwork { roads: { kind: 'paved' | 'dirt' | 'drive'; xz: number[][]; half?: number; /** a town street (user_streets.json): it gets curbs and sidewalks */ town?: boolean;
  /** the designed surface from the road grade pass (roadGrade.ts): [x, z, y] every 6 m; the pavement is laid on it */ prof?: Float32Array; over?: { x: number; z: number; r?: number }[] }[] }

/** height of a designed profile under each point of a line (nearest profile segment, walked along with the line) */
function profileHeights(line: Pt[], prof: Float32Array): { y: number[]; off: number[] } {
  const m = prof.length / 3, y: number[] = [], off: number[] = [];
  const seg = (k: number, p: Pt): { d: number; v: number } => {
    const ax = prof[k * 3], az = prof[k * 3 + 1], bx = prof[k * 3 + 3], bz = prof[k * 3 + 4];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / L2));
    return { d: Math.hypot(p.x - ax - dx * t, p.z - az - dz * t), v: prof[k * 3 + 2] + (prof[k * 3 + 5] - prof[k * 3 + 2]) * t };
  };
  if (m < 2) return { y: line.map(() => (m ? prof[2] : 0)), off: line.map(() => (m ? 0 : 1e9)) };
  let cur = 0, best = 1e18;
  for (let k = 0; k < m - 1; k++) { const r = seg(k, line[0]); if (r.d < best) { best = r.d; cur = k; } }
  for (const p of line) {
    let bk = cur, br = seg(cur, p);
    for (let k = Math.max(0, cur - 1); k <= Math.min(m - 2, cur + 12); k++) { const r = seg(k, p); if (r.d < br.d - 0.05) { br = r; bk = k; } }   // forward along the profile (never back onto a segment already passed)
    if (br.d > 12) for (let k = 0; k < m - 1; k++) { const r = seg(k, p); if (r.d < br.d) { br = r; bk = k; } }   // a piece cut out of a longer road: find its place
    cur = bk; y.push(br.v); off.push(br.d);
  }
  return { y, off };
}

/** road surface another builder's corridor owns (the Ironworks circuit's cutting under the highway bridge): triangles of the country road surfaces whose
 *  centre it returns true for are left out (a sliver of the highway's ribbon draped into the cutting stood 1 m proud of the course). Set by region.ts. */
let roadClip: ((x: number, y: number, z: number) => boolean) | null = null;
export function setCountryRoadClip(fn: ((x: number, y: number, z: number) => boolean) | null): void { roadClip = fn; }

export function buildCountryScenes(o: {
  ground: (x: number, z: number) => number;
  roadMaterial?: THREE.Material;
  roadMaterial4Lane?: THREE.Material;
  plainRoadMaterial?: THREE.Material;
  /** a two-lane road's passing zones: createUsRoadTexture('2lane-pass') and ('2lane-pass1'), laid at v = metres / PASS_TILE_M */
  roadMaterialPass?: THREE.Material;
  roadMaterialPass1?: THREE.Material;
  /** the delineators' reflectors, lit by the headlights (createApexReflectorTslMaterial); without it they glow with setNight() */
  reflectorMaterial?: THREE.Material;
  network?: RoadNetwork;
  /** another road's carriageway at a rail's level (civil/guardrail.ts roadLineIndex): a country road's guardrail and retaining wall stop there (a road's
   *  line ends on the centreline of the road it joins, so its rail used to run on into that road) */
  railClear?: (x: number, z: number, y: number, margin?: number, skip?: string) => string | null;
  shoreline?: Shoreline;
  /** 0..1 at a point: a level railway crossing, where the pavement's crown and banking run out so the road lies flat in the rail plane */
  flatAt?: (x: number, z: number) => number;
  /** a dry-land bridge pier may stand at (x, z): not on a course, a road or a railway passing under the deck */
  pierClear?: (x: number, z: number) => boolean;
}): CountryScenes {
  const group = new THREE.Group(); group.name = 'country-scenes';
  let mist: THREE.Mesh | null = null;
  const roads: THREE.Mesh[] = [];
  const asphalt = o.roadMaterial ?? new THREE.MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.85 });
  const asphalt4 = o.roadMaterial4Lane ?? asphalt;
  let delinRefMat: THREE.MeshStandardMaterial | null = null, delinCount = 0;
  // the passing-zone centrelines (no material given: the double solid everywhere, as before)
  const passAsphalt = o.roadMaterialPass ?? asphalt, pass1Asphalt = o.roadMaterialPass1 ?? asphalt;
  const plainAsphalt = o.plainRoadMaterial ?? new THREE.MeshStandardMaterial({ color: 0x35373c, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const dirtMat = makeDirtRoadMaterial('road') ?? new THREE.MeshStandardMaterial({ map: noiseTex([128, 104, 78], 90, true, 1, 1), roughness: 1 });
  // driveways: brushed concrete, no markings, a touch below the street surface so the street wins where they meet at the curb
  const driveMat = (() => {
    const tl = new THREE.TextureLoader(), T = '/games/apex/tex/';
    const t = (f: string, srgb: boolean): THREE.Texture => { const x = loadTexTwin(tl, T + f); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 4; return x; };
    return new THREE.MeshStandardMaterial({ map: t('ground_concrete_sidewalk.png', true), normalMap: t('ground_concrete_sidewalk_normal.png', false), roughnessMap: t('ground_concrete_sidewalk_roughness.png', false), color: 0xd9d6cf, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  })();
  const edgeMat = new THREE.MeshStandardMaterial({ map: noiseTex([112, 100, 70], 70, false, 1, 1), roughness: 1 });

  // ---- road ribbon: crown-free strip with shoulders, following the drawn ground, with an optional causeway deck ----
  const ribbon = (line: Pt[], half: number, lift: number, mat: THREE.Material, uvLen: number, deck?: { at: Pt; r: number }): { mesh: THREE.Mesh; ys: number[] } => {
    const n = line.length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
    let dist = 0;
    // deck heights: linear between the ground at the two ends of the causeway
    let i0 = -1, i1 = -1;
    if (deck) { line.forEach((p, i) => { const d = Math.hypot(p.x - deck.at.x, p.z - deck.at.z); if (d <= deck.r) { if (i0 < 0) i0 = i; i1 = i; } }); }
    const yEnd0 = i0 >= 0 ? o.ground(line[Math.max(0, i0 - 1)].x, line[Math.max(0, i0 - 1)].z) + lift : 0;
    const yEnd1 = i1 >= 0 ? o.ground(line[Math.min(n - 1, i1 + 1)].x, line[Math.min(n - 1, i1 + 1)].z) + lift : 0;
    const ys: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = line[i], a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)];
      let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      if (i > 0) dist += Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z);
      const y = i0 >= 0 && i >= i0 && i <= i1 ? yEnd0 + (yEnd1 - yEnd0) * ((i - i0) / Math.max(1, i1 - i0)) : o.ground(p.x, p.z) + lift;
      ys.push(y);
      const nx = -dz * half, nz = dx * half;
      // Civil-engineered cross-slope clamp: max 6.5% transverse camber, raised evenly if terrain under either edge rises higher so green terrain never pokes through!
      const onDeck = i0 >= 0 && i >= i0 && i <= i1, gc = o.ground(p.x, p.z);
      const maxEdge = Math.min(0.32, half * 0.065);
      const g1 = o.ground(p.x + nx, p.z + nz), g2 = o.ground(p.x - nx, p.z - nz);
      const e1 = onDeck ? 0 : Math.max(-maxEdge, Math.min(maxEdge, g1 - gc));
      const e2 = onDeck ? 0 : Math.max(-maxEdge, Math.min(maxEdge, g2 - gc));
      const raise = onDeck ? 0 : Math.max(0, g1 + lift - (y + e1), g2 + lift - (y + e2));
      ys[i] = y + raise;
      pos.push(p.x + nx, y + raise + e1, p.z + nz, p.x - nx, y + raise + e2, p.z - nz);
      uv.push(0, dist / uvLen, 1, dist / uvLen);
    }
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true;
    return { mesh, ys };
  };

  const millLine = catmull(MILLBROOK, 4), hollowLine = catmull(HOLLOW, 4);
  const mill = ribbon(millLine, 4.2, 0.18, asphalt, 8, { at: BRIDGE.at, r: BRIDGE.causeway });
  const millShoulder = ribbon(millLine, 5.8, 0.08, edgeMat, 6, { at: BRIDGE.at, r: BRIDGE.causeway });
  millShoulder.mesh.renderOrder = -1;
  group.add(millShoulder.mesh, mill.mesh); roads.push(mill.mesh, millShoulder.mesh);
  const hollow = ribbon(hollowLine, 3.0, 0.16, dirtMat, 8);
  {
    const P = hollow.mesh.geometry.attributes.position, V = hollow.mesh.geometry.attributes.uv, n = P.count / 2, q = (i: number): [number, number, number] => [P.getX(i), P.getY(i), P.getZ(i)];
    const st: DirtStation[] = Array.from({ length: n }, (_, i) => { const l = q(i * 2), r = q(i * 2 + 1); return { l, r, m: [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2, (l[2] + r[2]) / 2], s: V.getY(i * 2) * 8, k: Math.min(1, i / 3, (n - 1 - i) / 3) }; });
    const d = layDirt(st), g = hollow.mesh.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2)); g.setIndex(d.idx); g.computeVertexNormals();
    dirtStones.add(st);
  }
  const hollowEdge = ribbon(hollowLine, 4.4, 0.05, edgeMat, 6);
  group.add(hollowEdge.mesh, hollow.mesh); roads.push(hollow.mesh, hollowEdge.mesh);

  // ---- the country roads traced from the map texture (tools/trace_roads.py): section roads and lanes laid on the drawn ground ----
  const netPaved: (Pt & { h: number })[] = [], netDirt: (Pt & { h: number })[] = [];
  const bridgeRuns: { line: Pt[]; i0: number; i1: number; half: number; ys: number[]; gy: number[] }[] = [];
  const pavedRuns: CountryScenes['pavedRuns'] = [], driveMouths: Pt[] = [];
  // ---- beside the designed country roads: a retaining wall where a cut face is still left beside the shoulder (the 12 m terrain mesh,
  // or a corridor the grade pass may not touch), a guardrail where the ground drops away steeper than a recoverable slope ----
  const wallPos: number[] = [], wallUv: number[] = [], wallIdx: number[] = [];
  const railPos: number[] = [], railIdx: number[] = [], posts: { x: number; y: number; z: number }[] = [];
  const barriers: CountryScenes['barriers'] = [], railRuns: CountryScenes['railRuns'] = [];
  const quad = (P: number[], U: number[] | null, I: number[], a: number[], b: number[], c: number[], d: number[], ua?: number[]) => {
    const q = P.length / 3; P.push(...a, ...b, ...c, ...d); if (U && ua) U.push(...ua); I.push(q, q + 1, q + 2, q, q + 2, q + 3);
  };
  const barrier = (ax: number, az: number, bx: number, bz: number, hw: number, y0?: number, y1?: number) => {
    const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) return;
    barriers.push({ x: (ax + bx) / 2, z: (az + bz) / 2, hw, hd: L / 2, rot: Math.atan2(bx - ax, bz - az), y0, y1 });
  };
  const runsOf = (flag: boolean[], minLen: number): [number, number][] => {
    const out: [number, number][] = []; let i = 0;
    while (i < flag.length) { if (!flag[i]) { i++; continue; } let j = i; while (j + 1 < flag.length && flag[j + 1]) j++; if (j - i + 1 >= minLen) out.push([i, j]); i = j + 1; }
    return out;
  };
  const sideWorks = (line: Pt[], ys: number[], yPos: Float32Array, yNeg: Float32Array, gy: number[], half: number, span: boolean[], roadId = ''): void => {
    const n = line.length, sw = half >= 6.8 ? 2.15 : 1.75;
    const dir = line.map((p, i) => { const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)]; const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return { dx: dx / l, dz: dz / l }; });
    for (const sg of [1, -1]) {
      const edge = sg > 0 ? yPos : yNeg;
      const at = (i: number, off: number) => ({ x: line[i].x - dir[i].dz * sg * off, z: line[i].z + dir[i].dx * sg * off });
      const g = (i: number, off: number) => { const q = at(i, off); return o.ground(q.x, q.z); };
      const wallOff = half + sw + 0.4, railOff = half + sw - 0.35;
      const cutH = new Array<number>(n).fill(0), cut: boolean[] = [], drop: boolean[] = [];
      // clear: no other road's carriageway at the rail's or wall's line at its level (the wall and the rail open at a junction's mouth and end before it)
      const clear = line.map((_, i) => {
        if (span[i]) return false;
        if (!o.railClear) return true;
        const qr = at(i, railOff), qw = at(i, wallOff);
        return !o.railClear(qr.x, qr.z, edge[i], MOUTH_CLEAR, roadId) && !o.railClear(qw.x, qw.z, edge[i], 1.5, roadId);
      });
      // Break runs where a segment between two adjacent stations crosses another road/circuit at the same level
      if (o.railClear) {
        for (let i = 0; i + 1 < n; i++) {
          if (!clear[i] || !clear[i + 1]) continue;
          const a = at(i, railOff), b = at(i + 1, railOff), ym = (edge[i] + edge[i + 1]) * 0.5;
          if (o.railClear((a.x + b.x) * 0.5, (a.z + b.z) * 0.5, ym, 1.5, roadId)) clear[i + 1] = false;
        }
      }
      for (let i = 0; i < n; i++) {
        const dry = gy[i] >= 2.5 && Math.abs(ys[i] - gy[i]) < 1.2;
        const up = Math.max(g(i, wallOff + 0.5), g(i, wallOff + 2)) - edge[i];
        cutH[i] = up; cut.push(dry && up > 1.2 && clear[i]);
        const d2 = edge[i] - g(i, half + sw + 2), d8 = edge[i] - g(i, half + sw + 8);
        drop.push(gy[i] >= 2.5 && (d8 > 3 || d2 > 1.6) && clear[i]);
      }
      // retaining walls: board-formed concrete on a buried footing, a coping along the top, the ends stepped down into the slope
      for (const [i0, i1] of runsOf(cut, 2)) {
        const a0 = Math.max(0, i0 - 2), a1 = Math.min(n - 1, i1 + 2);
        const foot: number[] = [], top: number[] = [], P: { x: number; z: number }[] = [];
        for (let i = a0; i <= a1; i++) {
          const f = edge[i] - 0.12 * sw - 0.45;
          const full = edge[i] + Math.max(1.2, cutH[i]) + 0.35;
          const k = i < i0 ? (i0 - i) / 3 : i > i1 ? (i - i1) / 3 : 0;
          foot.push(f); top.push(f + 0.45 + (full - f - 0.45) * (1 - k)); P.push(at(i, wallOff));
        }
        let u = 0;
        for (let k = 0; k < P.length - 1; k++) {
          const p = P[k], q = P[k + 1], L = Math.hypot(q.x - p.x, q.z - p.z), i = a0 + k;
          // the face battered back 1:12, the coping 0.45 m deep and 0.2 m proud of the top
          const bx = -dir[i].dz * sg / 12, bz = dir[i].dx * sg / 12, ox = -dir[i].dz * sg * 0.45, oz = dir[i].dx * sg * 0.45;
          const h0 = top[k] - foot[k], h1 = top[k + 1] - foot[k + 1];
          quad(wallPos, wallUv, wallIdx, [p.x, foot[k], p.z], [q.x, foot[k + 1], q.z], [q.x + bx * h1, top[k + 1], q.z + bz * h1], [p.x + bx * h0, top[k], p.z + bz * h0], [u / 3, 0, (u + L) / 3, 0, (u + L) / 3, h1 / 3, u / 3, h0 / 3]);
          const t0 = top[k] + 0.2, t1 = top[k + 1] + 0.2, px = p.x + bx * h0 - dir[i].dz * sg * -0.06, pz = p.z + bz * h0 + dir[i].dx * sg * -0.06, qx = q.x + bx * h1 - dir[i].dz * sg * -0.06, qz = q.z + bz * h1 + dir[i].dx * sg * -0.06;
          quad(wallPos, wallUv, wallIdx, [px, top[k] - 0.02, pz], [qx, top[k + 1] - 0.02, qz], [qx, t1, qz], [px, t0, pz], [u / 3, 0, (u + L) / 3, 0, (u + L) / 3, 0.07, u / 3, 0.07]);
          quad(wallPos, wallUv, wallIdx, [px, t0, pz], [qx, t1, qz], [qx + ox, t1, qz + oz], [px + ox, t0, pz + oz], [u / 3, 0, (u + L) / 3, 0, (u + L) / 3, 0.15, u / 3, 0.15]);
          barrier(p.x, p.z, q.x, q.z, 0.3, Math.min(foot[k], foot[k + 1]), Math.max(top[k], top[k + 1]) + 0.3);
          u += L;
        }
        for (const [k, i] of [[0, a0], [P.length - 1, a1]] as const) {           // the end faces, closed
          const p = P[k], ox = -dir[i].dz * sg * 0.45, oz = dir[i].dx * sg * 0.45;
          quad(wallPos, wallUv, wallIdx, [p.x, foot[k], p.z], [p.x + ox, foot[k], p.z + oz], [p.x + ox, top[k] + 0.2, p.z + oz], [p.x, top[k] + 0.2, p.z], [0, 0, 0.15, 0, 0.15, (top[k] - foot[k]) / 3, 0, (top[k] - foot[k]) / 3]);
        }
      }
      // guardrails: a W-beam on posts at the shoulder's outer edge, run on 10 m past the drop at each end and turned down into the ground there
      for (const [i0, i1] of runsOf(drop, 3)) {
        // the terminals run on past the drop only where the way is clear; at a junction the run ends in its terminal before the mouth instead
        let a0 = i0, a1 = i1;
        while (a0 > Math.max(0, i0 - 2) && clear[a0 - 1]) a0--;
        while (a1 < Math.min(n - 1, i1 + 2) && clear[a1 + 1]) a1++;
        const ti0 = a0 === i0 ? Math.min(i1, i0 + 2) : i0, ti1 = a1 === i1 ? Math.max(i0, i1 - 2) : i1;   // no room past the drop: the terminal is laid on the run's own ends
        const R: { x: number; z: number; y: number; h: number }[] = [];
        for (let i = a0; i <= a1; i++) {
          const k = i < ti0 ? (ti0 - i) / (ti0 - a0) : i > ti1 ? (i - ti1) / (a1 - ti1) : 0;          // 0 on the run, 1 at the buried terminal
          const flare = 0.9 * k * k, q = at(i, railOff + flare);
          R.push({ x: q.x, z: q.z, y: edge[i] - 0.12 * (sw - 0.35), h: 1 - k });
        }
        for (let k = 0; k < R.length - 1; k++) {
          const p = R[k], q = R[k + 1];
          const pt = p.y + 0.3 + 0.48 * p.h, qt = q.y + 0.3 + 0.48 * q.h, pb = pt - 0.31 * Math.max(0.35, p.h), qb = qt - 0.31 * Math.max(0.35, q.h);
          quad(railPos, null, railIdx, [p.x, pb - (1 - p.h) * 0.35, p.z], [q.x, qb - (1 - q.h) * 0.35, q.z], [q.x, qt - (1 - q.h) * 0.35, q.z], [p.x, pt - (1 - p.h) * 0.35, p.z]);
          for (const t of [0, 0.5]) if (Math.max(p.h, q.h) > 0.3) posts.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });
          if (p.h > 0.5 && q.h > 0.5) barrier(p.x, p.z, q.x, q.z, 0.2, Math.min(p.y, q.y) - 1.2, Math.max(p.y, q.y) + 1.4);   // held at the rail's own level only
        }
        railRuns.push({ road: roadId, pts: R });
      }
    }
  };
  if (o.network) {
    const mk = (): { pos: number[]; uv: number[]; idx: number[]; v: number } => ({ pos: [], uv: [], idx: [], v: 0 });
    const acc = { paved2: mk(), paved4: mk(), dirt: mk(), drive: mk(), pass: mk(), pass1: mk() };
    const shAcc = mk();
    // junctions: where any road's line ends (on the road it joins, or a dead end); the passing zones stay clear of them
    const JC = 64, jGrid = new Map<number, { x: number; z: number }[]>();
    for (const rr of o.network.roads) {
      if (rr.kind === 'drive' || rr.xz.length < 2) continue;
      for (const q of [rr.xz[0], rr.xz[rr.xz.length - 1]]) {
        const k = Math.floor(q[0] / JC) * 65536 + Math.floor(q[1] / JC), l = jGrid.get(k), e = { x: q[0], z: q[1] };
        if (l) l.push(e); else jGrid.set(k, [e]);
      }
    }
    const nearJunction = (x: number, z: number): boolean => {
      const R = JUNCTION_CLEAR, cx = Math.floor(x / JC), cz = Math.floor(z / JC);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gz = cz - 1; gz <= cz + 1; gz++)
        for (const e of jGrid.get(gx * 65536 + gz) ?? []) if (Math.hypot(e.x - x, e.z - z) < R) return true;
      return false;
    };
    const passStats = [0, 0, 0, 0], passRuns: { p: number[]; q: number[]; m: number }[] = [];
    // delineator posts (MUTCD 3F): white flexible posts at the shoulder's outer edge, a reflector near the top facing the traffic; DELIN_M apart on
    // the tangents, closer round a curve (3F.04: spacing falls with the radius), both sides, staggered so the two sides don't pair up
    const delin: { x: number; y: number; z: number; yaw: number }[] = [];
    const delineate = (line: Pt[], ys: number[], along: number[], span: boolean[], half: number): void => {
      const n = line.length, sw = half >= 6.8 ? 2.15 : 1.75, off = half + sw + 0.6;
      if (n < 3) return;
      for (const sg of [1, -1]) {
        let next = sg > 0 ? DELIN_M * 0.5 : DELIN_M;
        for (let i = 1; i < n - 1; i++) {
          if (along[i] < next) continue;
          const a = line[i - 1], p = line[i], b = line[i + 1];
          // the curve's radius from the turn across the two segments
          const h1 = Math.atan2(p.x - a.x, p.z - a.z), h2 = Math.atan2(b.x - p.x, b.z - p.z);
          let dh = Math.abs(h2 - h1); if (dh > Math.PI) dh = 2 * Math.PI - dh;
          const R = dh > 1e-4 ? (along[i + 1] - along[i - 1]) * 0.5 / dh : 1e9;
          next = along[i] + (R < 200 ? DELIN_M * 0.4 : R < 450 ? DELIN_M * 0.6 : DELIN_M);
          if (span[i] || along[i] < 20 || along[n - 1] - along[i] < 20) continue;      // not on a bridge deck, not in a junction's mouth
          let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          const x = p.x - dz * sg * off, z = p.z + dx * sg * off, gy = o.ground(x, z);
          if (Math.abs(gy - ys[i]) > 1.4) continue;                                     // a drop or a cut face: the guardrail or the wall stands there
          if (o.railClear && o.railClear(x, z, ys[i], 0.8)) continue;                    // another road (a junction's mouth, a lane alongside)
          delin.push({ x, y: Math.max(gy, ys[i] - 0.6) - 0.05, z, yaw: Math.atan2(dx, dz) });
        }
      }
    };
    for (const r of o.network.roads) {
      // (points closer than 1.5 m dropped first: a spline through a cluster of them overshoots and loops back on itself)
      const pts = r.kind === 'drive' ? [] : r.xz.reduce((acc: Pt[], [x, z], k) => { const q = acc[acc.length - 1]; if (!q || Math.hypot(x - q.x, z - q.z) >= 1.5) acc.push({ x, z }); else if (k === r.xz.length - 1 && acc.length > 1) acc[acc.length - 1] = { x, z }; return acc; }, []);
      const line = r.kind === 'drive' ? straight(r.xz, 3) : evenLine(pts, r.kind === 'paved' ? 5 : 7);
      if (line.length < 2) continue;
      const half = r.half ?? (r.kind === 'paved' ? 3.6 : 2.6);
      const bucket = r.kind === 'paved' ? (half >= 6.8 ? 'paved4' : 'paved2') : r.kind;
      const a = acc[bucket];
      // heights: the drawn ground, held up over streams so the road crosses them as a causeway rather than dipping into the water
      const gy = line.map((p) => o.ground(p.x, p.z));
      // heights: lift road deck cleanly over terrain mesh crests (+0.18 m for paved/dirt) so terrain triangle diagonals never poke through asphalt!
      const baseLift = r.kind === 'drive' ? 0.11 : 0.18;
      // a designed road (roadGrade.ts gave it a profile): the pavement lies on the design profile, smooth vertical curves and all, not on the
      // 12 m terrain mesh (whose facets put a small kink in the road at every triangle edge); the ground under it is its graded bed
      const design = r.kind !== 'drive' && r.prof && r.prof.length >= 6 ? profileHeights(line, r.prof) : null;
      const ys = design ? design.y.slice() : gy.map((g) => g + baseLift);
      if (design) {
        // a piece of road with no profile beside it eases back onto the ground; where the road runs well above the ground (a gully carved
        // after the grade pass, a stream bed) it stays on its profile and is bridged (below)
        for (let i = 0; i < ys.length; i++) {
          const w = Math.max(0, Math.min(1, (design.off[i] - 6) / 6)), ws = w * w * (3 - 2 * w);
          if (ws > 0) ys[i] = ys[i] * (1 - ws) + (gy[i] + baseLift) * ws;
        }
      }
      // spans: water, and on a designed road anywhere it runs more than 1.5 m over the ground (a culvert bridge over a gully)
      const bedAll = roadBed(half) + SURFACE_LIFT;
      // Short dry profile gaps are approach fill. Preserve water, explicit freeway
      // openings and deep cuts for rail or roads beneath the deck.
      const span = gy.map((g, i) => g < 2.5 || (!!design && (
        ys[i] - (g + bedAll) > 3.6 ||
        r.over?.some(c => Math.hypot(line[i].x-c.x,line[i].z-c.z) <= (c.r ?? 18)) === true)));
      {
        const RAMP = 6;
        let i = 0;
        while (i < gy.length) {
          if (!span[i]) { i++; continue; }
          let j = i; while (j + 1 < gy.length && span[j + 1]) j++;
          // Only construct a bridge deck when BOTH sides connect to dry land banks (never build dead-end bridges over open water!)
          if (i === 0 || j === gy.length - 1) {
            if (!design) for (let k = i; k <= j; k++) ys[k] = Math.max(gy[k], 2.2) + 0.14;
            i = j + 1;
            continue;
          }
          if (!design) {
            const lo = Math.max(0, i - 1), hi = Math.min(gy.length - 1, j + 1);
            const deck = Math.max(gy[lo], gy[hi], 3.2) + 1.2;
            for (let k = Math.max(0, i - RAMP); k <= Math.min(gy.length - 1, j + RAMP); k++) {
              if (k >= i && k <= j) { ys[k] = deck + 0.14; continue; }
              const t = k < i ? (k - (i - RAMP)) / RAMP : ((j + RAMP) - k) / RAMP, sm = t * t * (3 - 2 * t);
              ys[k] = (deck > gy[k] ? gy[k] + (deck - gy[k]) * sm : gy[k]) + baseLift;
            }
          }
          if ((j - i + 1) * 5 >= 10) bridgeRuns.push({ line, i0: Math.max(0, i - 1), i1: Math.min(gy.length - 1, j + 1), half, ys, gy });
          i = j + 1 + (design ? 0 : RAMP);
        }
      }
      // Compute guaranteed terrain-clearing left/right deck heights per sample (samples full cross-section + mid-chord crests so green terrain NEVER pokes through!)
      const maxCross = Math.min(0.32, half * 0.065);
      const yLeft = new Float32Array(line.length);
      const yRight = new Float32Array(line.length);
      const yMid = new Float32Array(line.length);
      if (design) {
        // the cross-section: a crown on the tangents, superelevation on the curves (rotated about the centreline), from the designed
        // alignment; town streets keep a plain crown, lanes a steeper gravel crown. ("left" here is the +normal side, the right of travel.)
        const v = r.town ? 0 : r.kind === 'dirt' ? 40 : half >= 9 ? 110 : half >= 6.8 ? 90 : 80;
        const cs = crossSlopes(line, { v, crown: r.kind === 'dirt' ? 0.03 : 0.02, emax: Math.min(0.06, (roadBed(half) + 0.01) / half) });
        if (o.flatAt) for (let i = 0; i < line.length; i++) { const w = o.flatAt(line[i].x, line[i].z); if (w > 0) { cs.l[i] *= 1 - w; cs.r[i] *= 1 - w; } }
        // where the 12 m terrain mesh still rises into the pavement (a cut on a crest, a sidehill), lift the whole section just clear,
        // the lift run along the road (a short ramp, never a step)
        const need = new Float32Array(line.length);
        for (let i = 0; i < line.length; i++) {
          const p = line[i], pa = line[Math.max(0, i - 1)], pb = line[Math.min(line.length - 1, i + 1)];
          let dx = pb.x - pa.x, dz = pb.z - pa.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          if (span[i]) continue;
          let nd = 0;
          for (const f of [-1, -0.5, 0.5, 1]) {
            const sl = f > 0 ? cs.r[i] : cs.l[i];
            const g = o.ground(p.x - dz * half * f, p.z + dx * half * f) + 0.03;
            nd = Math.max(nd, g - (ys[i] + sl * half * Math.abs(f)));
          }
          need[i] = Math.max(nd, gy[i] + 0.03 - ys[i]);
        }
        // (at most 0.4 m: a bigger poke is a terrain spike, not a reason to hump the road; the envelope is then box-smoothed so its
        // corners never put a kink in the profile)
        const R = 12, B = 6, nL = line.length, env = new Float32Array(nL);
        for (let i = 0; i < nL; i++) { let mx = 0; for (let k = Math.max(0, i - R); k <= Math.min(nL - 1, i + R); k++) { const t = 1 - Math.abs(k - i) / (R + 1); mx = Math.max(mx, Math.min(0.4, need[k]) * t * t * (3 - 2 * t)); } env[i] = mx; }
        const box = (src: Float32Array): Float32Array => { const out = new Float32Array(nL); for (let i = 0; i < nL; i++) { let sm = 0, c = 0; for (let k = Math.max(0, i - B); k <= Math.min(nL - 1, i + B); k++) { sm += src[k]; c++; } out[i] = sm / c; } return out; };
        const lift = box(box(env));
        for (let i = 0; i < line.length; i++) {
          ys[i] += lift[i];
          yLeft[i] = ys[i] + cs.r[i] * half;
          yRight[i] = ys[i] + cs.l[i] * half;
          yMid[i] = ys[i];
        }
      } else for (let i = 0; i < line.length; i++) {
        const p = line[i], pa = line[Math.max(0, i - 1)], pb = line[Math.min(line.length - 1, i + 1)];
        let dx = pb.x - pa.x, dz = pb.z - pa.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const onGround = Math.abs(ys[i] - gy[i] - baseLift) < 0.05;
        if (!onGround) {
          yLeft[i] = ys[i];
          yRight[i] = ys[i];
          yMid[i] = ys[i];
          continue;
        }
        const xl = p.x - dz * half, zl = p.z + dx * half, xr = p.x + dz * half, zr = p.z - dx * half;
        const gL = o.ground(xl, zl), gR = o.ground(xr, zr);
        const gML = o.ground(p.x - dz * half * 0.5, p.z + dx * half * 0.5);
        const gMR = o.ground(p.x + dz * half * 0.5, p.z - dx * half * 0.5);
        // Check half-step crests ahead/behind centerline so convex hills between samples never poke through the straight road chord
        const gFwd = o.ground(p.x + dx * 2.5, p.z + dz * 2.5);
        const gBwd = o.ground(p.x - dx * 2.5, p.z - dz * 2.5);
        const gCenterPeak = Math.max(gy[i], gML, gMR, (gFwd + gy[i]) * 0.5, (gBwd + gy[i]) * 0.5);
        let el = Math.max(-maxCross, Math.min(maxCross, gL - gy[i]));
        let er = Math.max(-maxCross, Math.min(maxCross, gR - gy[i]));
        // Raise the entire cross-section evenly if any part of the terrain mesh under the carriageway exceeds the clamped deck!
        let yBase = Math.max(ys[i], gCenterPeak + baseLift);
        const needL = gL + baseLift - (yBase + el);
        const needR = gR + baseLift - (yBase + er);
        const needM = Math.max(gML, gMR) + baseLift - (yBase + (el + er) * 0.5);
        const extraRaise = Math.max(0, needL, needR, needM);
        yBase += extraRaise;
        ys[i] = yBase;
        yLeft[i] = yBase + el;
        yRight[i] = yBase + er;
        yMid[i] = yBase + (el + er) * 0.5;
      }
      if (r.kind === 'paved') pavedRuns.push({ line, ys, half, town: !!r.town, design: !!design });
      else if (r.kind === 'drive') driveMouths.push(line[0], line[line.length - 1]);
      if (design && r.kind === 'paved' && !r.town) sideWorks(line, ys, yLeft, yRight, gy, half, span, (r as { netId?: string }).netId ?? 'k' + o.network.roads.indexOf(r));
      const along: number[] = [0];
      for (let i = 1; i < line.length; i++) along.push(along[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
      for (const p of line) (r.kind === 'dirt' ? netDirt : netPaved).push({ x: p.x, z: p.z, h: half });
      // the centreline: a rural two-lane road gets passing zones (broken yellow) where a driver can see far enough ahead; elsewhere the double solid
      const zone = bucket === 'paved2' && !r.town ? passingZones(line, ys, along, half, nearJunction, o.flatAt, span) : null;
      // three vertices across: edge, crown line, edge (the crown and the banking need the centre line); a run of segments in one zone is laid in that
      // zone's accumulator (a zone change repeats the vertex row, so the two meshes meet edge to edge)
      const lay = (t: typeof a, i0: number, i1: number, vLen: number, flip: boolean): void => {
        const base = t.v;
        for (let i = i0; i <= i1; i++) {
          const p = line[i], pa = line[Math.max(0, i - 1)], pb = line[Math.min(line.length - 1, i + 1)];
          let dx = pb.x - pa.x, dz = pb.z - pa.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          const xl = p.x - dz * half, zl = p.z + dx * half, xr = p.x + dz * half, zr = p.z - dx * half;
          t.pos.push(xl, yLeft[i], zl, p.x, yMid[i], p.z, xr, yRight[i], zr);
          const vv = along[i] / vLen;
          if (flip) t.uv.push(1, vv, 0.5, vv, 0, vv); else t.uv.push(0, vv, 0.5, vv, 1, vv);
        }
        for (let i = 0; i < i1 - i0; i++) { const q = base + i * 3; t.idx.push(q, q + 3, q + 1, q + 1, q + 3, q + 4, q + 1, q + 4, q + 2, q + 2, q + 4, q + 5); }
        t.v += (i1 - i0 + 1) * 3;
      };
      if (r.kind === 'dirt') {
        // the shaped surface (dirtRoad.ts), easing to the plain section at its ends and wherever another road is close, so a rut's lip never stands out of its pavement
        const id = (r as { netId?: string }).netId, end = along[along.length - 1];
        const st: DirtStation[] = line.map((p, i) => {
          const pa = line[Math.max(0, i - 1)], pb = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(pb.x - pa.x, pb.z - pa.z) || 1, dx = (pb.x - pa.x) / l, dz = (pb.z - pa.z) / l;
          let k = Math.min(1, along[i] / 12, (end - along[i]) / 12);
          if (span[i]) k = 0; else if (o.railClear) for (const [m, f] of [[3, 0], [7, 0.4], [11, 0.8]]) if (o.railClear(p.x, p.z, ys[i], m, id)) { k = Math.min(k, f); break; }
          return { l: [p.x - dz * half, yLeft[i], p.z + dx * half], m: [p.x, yMid[i], p.z], r: [p.x + dz * half, yRight[i], p.z - dx * half], s: along[i], k };
        });
        const d = layDirt(st), b = a.v; for (const v of d.pos) a.pos.push(v); for (const v of d.uv) a.uv.push(v); for (const v of d.idx) a.idx.push(b + v); a.v += d.pos.length / 3;
        dirtStones.add(st);
      } else if (!zone) lay(a, 0, line.length - 1, r.kind === 'drive' ? half * 2 : 8, false);
      else {
        let i = 0;
        while (i < zone.length) {
          let j = i; while (j + 1 < zone.length && zone[j + 1] === zone[i]) j++;
          const z = zone[i];
          if (z === ZONE_SOLID) lay(a, i, j + 1, 8, false);
          else lay(z === ZONE_BOTH ? acc.pass : acc.pass1, i, j + 1, PASS_TILE_M, z === ZONE_FWD);
          passStats[z] += along[j + 1] - along[i];
          if (z === ZONE_BOTH && along[j + 1] - along[i] >= 250 && passRuns.length < 40) { const k = Math.min(j, i + 4); passRuns.push({ p: [line[i].x, line[i].z], q: [line[k].x, line[k].z], m: Math.round(along[j + 1] - along[i]) }); }
          i = j + 1;
        }
      }
      if (r.kind === 'paved' && !r.town) delineate(line, ys, along, span, half);
      // Add feathered crushed-limestone gravel & dirt roadside shoulders along every rural paved road (blending asphalt -> gravel -> grass!)
      // (every ribbon gets the skirt: a dirt track or a drive laid on its own lift otherwise shows a raw edge standing off the grass)
      {
        const skBase = a.v;
        const skirtOut = 0.65;
        for (let i = 0; i < line.length; i++) {
          const p = line[i], pa = line[Math.max(0, i - 1)], pb = line[Math.min(line.length - 1, i + 1)];
          let dx = pb.x - pa.x, dz = pb.z - pa.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          const xl = p.x - dz * half, zl = p.z + dx * half, xr = p.x + dz * half, zr = p.z - dx * half;
          const xlo = p.x - dz * (half + skirtOut), zlo = p.z + dx * (half + skirtOut);
          const xro = p.x + dz * (half + skirtOut), zro = p.z - dx * (half + skirtOut);
          // the skirt tucks the asphalt's edge into the verge; it never hangs more than 1.5 m (over a bridge, an underpass or a course below it was a
          // curtain from the deck to the ground: the spikes in the Ironworks' start-line overpass, standing in the course)
          const ylo = Math.max(yLeft[i] - 1.5, Math.min(yLeft[i] - 0.08, o.ground(xlo, zlo) - 0.24));
          const yro = Math.max(yRight[i] - 1.5, Math.min(yRight[i] - 0.08, o.ground(xro, zro) - 0.24));
          a.pos.push(xl, yLeft[i], zl, xlo, ylo, zlo, xr, yRight[i], zr, xro, yro, zro);
          a.uv.push(0, i * 0.5, 0.12, i * 0.5, 1, i * 0.5, 0.88, i * 0.5);
        }
        for (let i = 0; i < line.length - 1; i++) {
          if (span[i] || span[i + 1]) continue;                    // a bridge's own fascia and soffit finish its edges
          const q = skBase + i * 4;
          a.idx.push(q, q + 1, q + 4, q + 1, q + 5, q + 4);
          a.idx.push(q + 2, q + 6, q + 3, q + 3, q + 6, q + 7);
        }
        a.v += line.length * 4;
        // a dead end (not at a junction) is tucked in the same way, so a track or a drive does not stop on a cut-off slab
        for (const e of [0, line.length - 1]) {
          const p = line[e], q = line[e === 0 ? 1 : e - 1];
          if (span[e] || nearJunction(p.x, p.z)) continue;
          let ox = p.x - q.x, oz = p.z - q.z; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
          const dx = -oz, dz = ox;                                  // across the road (either way round: the quad is drawn from both sides' winding below)
          const xl = p.x + dx * half, zl = p.z + dz * half, xr = p.x - dx * half, zr = p.z - dz * half;
          const yl = yLeft[e], yr = yRight[e];
          const drop = (x: number, z: number, y: number): number => Math.max(y - 1.5, Math.min(y - 0.08, o.ground(x, z) - 0.24));
          const xlo = xl + ox * 0.9, zlo = zl + oz * 0.9, xro = xr + ox * 0.9, zro = zr + oz * 0.9;
          const b = a.v;
          a.pos.push(xl, yl, zl, xr, yr, zr, xlo, drop(xlo, zlo, yl), zlo, xro, drop(xro, zro, yr), zro);
          a.uv.push(0, 0, 1, 0, 0, 0.3, 1, 0.3);
          a.idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3, b, b + 1, b + 2, b + 1, b + 3, b + 2);
          a.v += 4;
        }
      }
      if (r.kind === 'paved') {

        // Crushed gravel & dusty dirt shoulder verges on rural paved roads (skipped on elevated bridges & curbed town streets)
        if (!r.town) {
          const shBase = shAcc.v;
          const shoulderW = half >= 6.8 ? 2.15 : 1.75;
          let shDist = 0;
          for (let i = 0; i < line.length; i++) {
            const p = line[i], pa = line[Math.max(0, i - 1)], pb = line[Math.min(line.length - 1, i + 1)];
            let dx = pb.x - pa.x, dz = pb.z - pa.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
            if (i > 0) shDist += Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z);
            const onGround = Math.abs(ys[i] - gy[i]) < 0.85;
            const inOff = Math.max(1.5, half - 0.14);
            const outOff = half + shoulderW;
            const xli = p.x - dz * inOff, zli = p.z + dx * inOff;
            const xlo = p.x - dz * outOff, zlo = p.z + dx * outOff;
            const xri = p.x + dz * inOff, zri = p.z - dx * inOff;
            const xro = p.x + dz * outOff, zro = p.z - dx * outOff;
            // Tuck slightly below bridge deck when spanning water so shoulders never float off bridge sides
            const yDrop = onGround ? 0 : -2.5;
            // the shoulder falls from the edge line at a shoulder's slope: where the ground beside it is higher or lower (a cut face, a drop) the
            // strip keeps its slope (at most 12 % down, 3 % up) instead of standing up into a wall; the wall or guardrail there is sideWorks()
            const sw = outOff - inOff;
            const yli = yLeft[i] + 0.012 + yDrop;
            const ylo = Math.max(yli - 0.12 * sw, Math.min(yli + 0.03 * sw, o.ground(xlo, zlo) + 0.04 + yDrop));
            const yri = yRight[i] + 0.012 + yDrop;
            const yro = Math.max(yri - 0.12 * sw, Math.min(yri + 0.03 * sw, o.ground(xro, zro) + 0.04 + yDrop));
            const vCoord = shDist / 7.5;
            shAcc.pos.push(xli, yli, zli, xlo, ylo, zlo, xri, yri, zri, xro, yro, zro);
            shAcc.uv.push(0, vCoord, 1, vCoord, 0, vCoord, 1, vCoord);
          }
          for (let i = 0; i < line.length - 1; i++) {
            const onG0 = Math.abs(ys[i] - gy[i]) < 0.85;
            const onG1 = Math.abs(ys[i + 1] - gy[i + 1]) < 0.85;
            if (!onG0 || !onG1) continue;
            const q = shBase + i * 4;
            shAcc.idx.push(q, q + 1, q + 4, q + 1, q + 5, q + 4);
            shAcc.idx.push(q + 2, q + 6, q + 3, q + 3, q + 6, q + 7);
          }
          shAcc.v += line.length * 4;
          // Continue both shoulders down to the cut bank. Never close the opening
          // below an overpass, or put a strip across a street meeting this road.
          if (design) for (let i=1; i<line.length; i++) {
            if (span[i] || span[i-1] || Math.max(ys[i]-gy[i],ys[i-1]-gy[i-1]) < 0.85) continue;
            for (const side of [1,-1]) {
              const start = shAcc.v;
              for (const j of [i-1,i]) {
                const p=line[j], a=line[Math.max(0,j-1)], b=line[Math.min(line.length-1,j+1)];
                const l=Math.hypot(b.x-a.x,b.z-a.z)||1, nx=side*(a.z-b.z)/l, nz=side*(b.x-a.x)/l;
                const edge=side>0?yLeft[j]:yRight[j];
                const reach=half+Math.max(shoulderW,1.6*(edge-gy[j]));
                const x=p.x+nx*reach, z=p.z+nz*reach;
                shAcc.pos.push(p.x+nx*(half-0.08),edge-0.015,p.z+nz*(half-0.08),x,Math.min(edge-0.05,o.ground(x,z)-0.12),z);
                shAcc.uv.push(0,along[j]/7.5,1,along[j]/7.5);
              }
              if (side>0) shAcc.idx.push(start,start+1,start+2,start+1,start+3,start+2);
              else shAcc.idx.push(start,start+2,start+1,start+1,start+2,start+3);
              shAcc.v+=4;
            }
          }
        }
      }
    }
    const emitRoadCells = (
      pos: number[],
      uv: number[],
      idx: number[],
      mat: THREE.Material,
      baseName: string,
      cell = 900,
      addToRoads = true,
      renderOrder = 0,
    ): void => {
      const cells = new Map<string, { pos: number[]; uv: number[]; idx: number[]; map: Map<number, number> }>();
      for (let t = 0; t < idx.length; t += 3) {
        const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
        const cx = (pos[i0 * 3] + pos[i1 * 3] + pos[i2 * 3]) / 3;
        const cz = (pos[i0 * 3 + 2] + pos[i1 * 3 + 2] + pos[i2 * 3 + 2]) / 3;
        const key = `${Math.floor(cx / cell)},${Math.floor(cz / cell)}`;
        let b = cells.get(key);
        if (!b) { b = { pos: [], uv: [], idx: [], map: new Map() }; cells.set(key, b); }
        for (const vi of [i0, i1, i2]) {
          let ni = b.map.get(vi);
          if (ni === undefined) {
            ni = b.pos.length / 3;
            b.map.set(vi, ni);
            b.pos.push(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]);
            b.uv.push(uv[vi * 2], uv[vi * 2 + 1]);
          }
          b.idx.push(ni);
        }
      }
      for (const b of cells.values()) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
        g.setIndex(b.idx);
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, mat);
        m.receiveShadow = true;
        if (renderOrder) m.renderOrder = renderOrder;
        m.name = baseName;
        group.add(m);
        if (addToRoads) roads.push(m);
      }
    };
    (globalThis as { __apexPassZones?: unknown }).__apexPassZones = { solidM: Math.round(passStats[0]), bothM: Math.round(passStats[1]), bwdM: Math.round(passStats[2]), fwdM: Math.round(passStats[3]), runs: passRuns, delineators: delin.length };
    for (const [kind, mat] of [['paved2', asphalt], ['paved4', asphalt4], ['dirt', dirtMat], ['drive', driveMat], ['pass', passAsphalt], ['pass1', pass1Asphalt]] as const) {
      const a = acc[kind]; if (!a.pos.length) continue;
      if (roadClip) {
        const P = a.pos, keep: number[] = [];
        for (let t = 0; t + 2 < a.idx.length; t += 3) {
          const i0 = a.idx[t] * 3, i1 = a.idx[t + 1] * 3, i2 = a.idx[t + 2] * 3;
          if (!roadClip((P[i0] + P[i1] + P[i2]) / 3, (P[i0 + 1] + P[i1 + 1] + P[i2 + 1]) / 3, (P[i0 + 2] + P[i1 + 2] + P[i2 + 2]) / 3)) keep.push(a.idx[t], a.idx[t + 1], a.idx[t + 2]);
        }
        a.idx = keep; if (!keep.length) continue;
      }
      // the passing zones: one cell for the whole map (a mesh per quadrant at most, not one more draw per 900 m cell); their vertices are few
      emitRoadCells(a.pos, a.uv, a.idx, mat, 'country-' + kind, kind === 'pass' || kind === 'pass1' ? 1e7 : 900, true, 0);
    }
    if (shAcc.idx.length) {
      const shMat = new THREE.MeshStandardMaterial({
        map: gravelShoulderTex(),
        roughness: 0.94,
        metalness: 0,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -10,
      });
      emitRoadCells(shAcc.pos, shAcc.uv, shAcc.idx, shMat, 'country-gravel-shoulders', 900, false, 1);
    }
    if (wallIdx.length) {
      const tl = new THREE.TextureLoader(), T = '/games/apex/tex/';
      const t = (f: string, srgb: boolean): THREE.Texture => { const x = loadTexTwin(tl, T + f); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; x.anisotropy = 4; return x; };
      const wm = new THREE.MeshStandardMaterial({ map: t('tex-shared-15-concrete-boardformed_base.png', true), normalMap: t('tex-shared-15-concrete-boardformed_normal.png', false), roughnessMap: t('tex-shared-15-concrete-boardformed_roughness.png', false), color: 0xc9c5bc, roughness: 0.92, side: THREE.DoubleSide });
      const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3)); wg.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2)); wg.setIndex(wallIdx); wg.computeVertexNormals();
      const w = new THREE.Mesh(wg, wm); w.name = 'country-retaining-walls'; w.castShadow = true; w.receiveShadow = true; group.add(w);
    }
    if (railIdx.length) {
      const steel = new THREE.MeshStandardMaterial({ color: 0xb4b9bd, metalness: 0.75, roughness: 0.38, side: THREE.DoubleSide });
      const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3)); rg.setIndex(railIdx); rg.computeVertexNormals();
      const rm = new THREE.Mesh(rg, steel); rm.name = 'country-guardrail'; rm.castShadow = true; group.add(rm);
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 1.15, 0.15), new THREE.MeshStandardMaterial({ color: 0x8e9397, metalness: 0.6, roughness: 0.5 }), posts.length);
      const m4 = new THREE.Matrix4();
      posts.forEach((p, i) => { m4.makeTranslation(p.x, p.y + 0.22, p.z); im.setMatrixAt(i, m4); });
      im.name = 'country-guardrail-posts'; im.castShadow = true; group.add(im);
    }
    if (delin.length) {
      // two draws for the lot: the posts, and the reflectors (their own material, lit at night as if caught in the headlights)
      const postGeo = new THREE.BoxGeometry(0.09, 1.2, 0.03); postGeo.translate(0, 0.6, 0);
      const refGeo = new THREE.BoxGeometry(0.08, 0.16, 0.036); refGeo.translate(0, 1.04, 0);
      const postMat = new THREE.MeshStandardMaterial({ color: 0xe9e8e1, roughness: 0.62 });
      if (!o.reflectorMaterial) delinRefMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ea, roughness: 0.25, metalness: 0.1, emissive: 0xfff6dc, emissiveIntensity: 0 });
      const pm = new THREE.InstancedMesh(postGeo, postMat, delin.length), rm = new THREE.InstancedMesh(refGeo, o.reflectorMaterial ?? delinRefMat!, delin.length);
      const m4 = new THREE.Matrix4(), qy = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
      delin.forEach((d, i) => { m4.compose(at.set(d.x, d.y, d.z), qy.setFromAxisAngle(up, d.yaw), one); pm.setMatrixAt(i, m4); rm.setMatrixAt(i, m4); });
      pm.computeBoundingSphere(); rm.computeBoundingSphere();
      pm.name = 'country-delineator-posts'; rm.name = 'country-delineator-reflectors';
      group.add(pm, rm);
      delinCount = delin.length;
    }
    // ---- Clean US road cross-section / intersection aprons (plain asphalt pads over every junction so double-yellow lines never clash in an X!) ----
    if (pavedRuns.length > 1) {
      const IC = 32;
      const segGrid = new Map<number, number[]>();
      pavedRuns.forEach((run, ri) => {
        for (let i = 0; i < run.line.length - 1; i++) {
          const p = run.line[i], q = run.line[i + 1];
          const gx0 = Math.floor((Math.min(p.x, q.x) - 10) / IC), gx1 = Math.floor((Math.max(p.x, q.x) + 10) / IC);
          const gz0 = Math.floor((Math.min(p.z, q.z) - 10) / IC), gz1 = Math.floor((Math.max(p.z, q.z) + 10) / IC);
          for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
            const k = gx * 100003 + gz;
            let list = segGrid.get(k);
            if (!list) { list = []; segGrid.set(k, list); }
            list.push(ri, i);
          }
        }
      });
      const junctions: { x: number; y: number; z: number; r: number }[] = [];
      const segCross = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): [number, number] | null => {
        const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz;
        const denom = rx * sz - rz * sx;
        if (Math.abs(denom) < 1e-4) return null;
        const t = ((cx - ax) * sz - (cz - az) * sx) / denom;
        const u = ((cx - ax) * rz - (cz - az) * rx) / denom;
        if (t >= -0.08 && t <= 1.08 && u >= -0.08 && u <= 1.08) return [ax + rx * t, az + rz * t];
        return null;
      };
      for (const list of segGrid.values()) {
        for (let aIdx = 0; aIdx < list.length; aIdx += 2) {
          const rA = list[aIdx], iA = list[aIdx + 1];
          const pA = pavedRuns[rA].line[iA], qA = pavedRuns[rA].line[iA + 1];
          for (let bIdx = aIdx + 2; bIdx < list.length; bIdx += 2) {
            const rB = list[bIdx];
            if (rB === rA) continue;
            const iB = list[bIdx + 1];
            const pB = pavedRuns[rB].line[iB], qB = pavedRuns[rB].line[iB + 1];
            const hit = segCross(pA.x, pA.z, qA.x, qA.z, pB.x, pB.z, qB.x, qB.z);
            if (!hit) continue;
            const rad = Math.max(pavedRuns[rA].half, pavedRuns[rB].half) + 2.4;
            if (junctions.some((j) => Math.hypot(j.x - hit[0], j.z - hit[1]) < rad * 1.4)) continue;
            const jy = Math.max(o.ground(hit[0], hit[1]) + 0.135, (pavedRuns[rA].ys[iA] + pavedRuns[rB].ys[iB]) * 0.5 + 0.032);
            junctions.push({ x: hit[0], y: jy, z: hit[1], r: rad });
          }
        }
      }
      if (junctions.length) {
        const jPos: number[] = [], jUv: number[] = [], jIdx: number[] = [];
        const segs = 12;
        for (const j of junctions) {
          const base = jPos.length / 3;
          jPos.push(j.x, j.y, j.z); jUv.push(0.5, 0.5);
          for (let k = 0; k < segs; k++) {
            const ang = (k / segs) * Math.PI * 2;
            const px = j.x + Math.cos(ang) * j.r, pz = j.z + Math.sin(ang) * j.r;
            // Follow ground elevation softly at apron rim so apron never floats on mild slopes
            const py = Math.max(j.y - 0.14, Math.min(j.y + 0.14, o.ground(px, pz) + 0.13));
            jPos.push(px, py, pz);
            jUv.push(0.5 + Math.cos(ang) * 0.5, 0.5 + Math.sin(ang) * 0.5);
          }
          for (let k = 0; k < segs; k++) jIdx.push(base, base + 1 + ((k + 1) % segs), base + 1 + k);
        }
        const jg = new THREE.BufferGeometry();
        jg.setAttribute('position', new THREE.Float32BufferAttribute(jPos, 3));
        jg.setAttribute('uv', new THREE.Float32BufferAttribute(jUv, 2));
        jg.setIndex(jIdx);
        jg.computeVertexNormals();
        const jm = new THREE.Mesh(jg, plainAsphalt);
        jm.receiveShadow = true;
        jm.name = 'country-intersections';
        group.add(jm);
        roads.push(jm);
      }
    }
    // bridges wherever a road crosses water: concrete fascia and parapets along both edges, a soffit under the deck and piers down to the bed every 22 m
    if (bridgeRuns.length) {
      const conc = new THREE.MeshStandardMaterial({ color: 0xa29f98, roughness: 0.93, side: THREE.DoubleSide });
      const pos: number[] = [], idx: number[] = [];
      const wall = (ax: number, az: number, bx: number, bz: number, y0a: number, y0b: number, y1a: number, y1b: number): void => {
        const b0 = pos.length / 3; pos.push(ax, y0a, az, bx, y0b, bz, bx, y1b, bz, ax, y1a, az); idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
      };
      const piers: number[][] = [];
      for (const br of bridgeRuns) {
        let acc = 0;
        for (let i = br.i0; i < br.i1; i++) {
          const p = br.line[i], q = br.line[i + 1];
          let dx = q.x - p.x, dz = q.z - p.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          const nx = -dz, nz = dx;
          for (const side of [-1, 1]) {
            const e = br.half + 0.45;
            wall(p.x + nx * side * e, p.z + nz * side * e, q.x + nx * side * e, q.z + nz * side * e, br.ys[i] - 0.9, br.ys[i + 1] - 0.9, br.ys[i] + 0.95, br.ys[i + 1] + 0.95);   // fascia + parapet in one
            // the parapet holds a car on the deck (it was drawn only: a car ran straight off the side); it stands at deck height only, so the
            // road or the stream under the bridge is not walled off, and it ends with the deck at the abutments
            const by0 = Math.min(br.ys[i], br.ys[i + 1]), by1 = Math.max(br.ys[i], br.ys[i + 1]) + 0.95;
            barrier(p.x + nx * side * (e + 0.1), p.z + nz * side * (e + 0.1), q.x + nx * side * (e + 0.1), q.z + nz * side * (e + 0.1), 0.25, by0, by1);
          }
          // soffit
          const b0 = pos.length / 3, e2 = br.half + 0.45;
          pos.push(p.x + nx * e2, br.ys[i] - 0.9, p.z + nz * e2, p.x - nx * e2, br.ys[i] - 0.9, p.z - nz * e2, q.x + nx * e2, br.ys[i + 1] - 0.9, q.z + nz * e2, q.x - nx * e2, br.ys[i + 1] - 0.9, q.z - nz * e2);
          idx.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
          acc += l;
          if (acc >= 22 && br.gy[i] < 2.5) { acc = 0; piers.push([p.x, p.z, br.ys[i] - 0.9, Math.atan2(dx, dz), br.half * 2 + 0.8, Math.min(br.gy[i], 0) - 1.5]); }
          else if (acc >= 22 && o.pierClear && br.ys[i] - br.gy[i] > 2.5) {
            // over dry land (a road, a course or a railway under the deck): a wall pier where the whole of it stands clear of what passes beneath, so the
            // deck is carried, not hung in the air; it is solid to a car
            const e3 = br.half + 0.4, clear = [-1, -0.5, 0, 0.5, 1].every((f) => o.pierClear!(p.x + nx * e3 * f, p.z + nz * e3 * f));
            if (clear) {
              acc = 0; const gb = Math.min(br.gy[i], o.ground(p.x + nx * e3, p.z + nz * e3), o.ground(p.x - nx * e3, p.z - nz * e3)) - 0.6;
              piers.push([p.x, p.z, br.ys[i] - 0.9, Math.atan2(dx, dz), br.half * 2 + 0.8, gb]);
              barrier(p.x + nx * e3, p.z + nz * e3, p.x - nx * e3, p.z - nz * e3, 0.8, gb, br.ys[i] - 0.9);
            }
          }
        }
      }
      const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setIndex(idx); bg.computeVertexNormals();
      const bm = new THREE.Mesh(bg, conc); bm.castShadow = bm.receiveShadow = true; bm.name = 'country-bridges'; group.add(bm);
      const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), conc, piers.length || 1);
      const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), tp = new THREE.Vector3();
      piers.forEach((pr, k) => { const h = pr[2] - pr[5]; qq.setFromAxisAngle(up, pr[3]); sc.set(pr[4], h, 1.6); tp.set(pr[0], pr[5] + h / 2, pr[1]); pm.setMatrixAt(k, m4.compose(tp, qq, sc)); });
      pm.count = piers.length; pm.castShadow = true; group.add(pm);
    }
  }

  // ---- the shoreline highway with its open gallery ----
  const netShore: (Pt & { h: number })[] = [];
  if (o.shoreline) {
    const hw = o.shoreline, line: Pt[] = [], ly: number[] = [];
    const nodeStart: number[] = [];
    for (let i = 0; i < hw.xz.length - 1; i++) {
      nodeStart.push(line.length);
      const a = hw.xz[i], b = hw.xz[i + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
      for (let k = 0; k < n; k++) { const t = k / n; line.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t }); ly.push(hw.y[i] + (hw.y[i + 1] - hw.y[i]) * t + 0.12); }
    }
    line.push({ x: hw.xz[hw.xz.length - 1][0], z: hw.xz[hw.xz.length - 1][1] }); ly.push(hw.y[hw.y.length - 1] + 0.12);
    const per = (i: number): { nx: number; nz: number } => { const p = line[Math.max(0, i - 1)], q = line[Math.min(line.length - 1, i + 1)]; let dx = q.x - p.x, dz = q.z - p.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; return { nx: -dz, nz: dx }; };
    // the road runs north to south with the lake to the west: the lake side is where the offset normal points to smaller x
    const lakeSign = per(10).nx < 0 ? 1 : -1;
    const strip = (half: number, off: number, lift: number, mat: THREE.Material, uvLen: number, from = 0, to = line.length - 1): THREE.Mesh => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = []; let dist = 0;
      for (let i = from; i <= to; i++) {
        const { nx, nz } = per(i), p = line[i];
        if (i > from) dist += Math.hypot(p.x - line[i - 1].x, p.z - line[i - 1].z);
        pos.push(p.x + nx * (off + half), ly[i] + lift, p.z + nz * (off + half), p.x + nx * (off - half), ly[i] + lift, p.z + nz * (off - half)); uv.push(0, dist / uvLen, 1, dist / uvLen);
      }
      for (let i = 0; i < to - from; i++) { const q = i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
    };
    const road = strip(4.4, 0, 0, asphalt, 8); road.name = 'shoreline-road'; group.add(road); roads.push(road);
    const verge = strip(7.2, 0, -0.07, edgeMat, 6); group.add(verge); roads.push(verge);
    const lineMat = (c: number): THREE.Material => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    for (const off of [-0.18, 0.18]) group.add(asGroundPaint(strip(0.07, off, 0.03, lineMat(0xe8b830), 8)));
    for (const off of [-3.9, 3.9]) group.add(asGroundPaint(strip(0.08, off, 0.03, lineMat(0xeeeeea), 8)));
    // guardrail on the lake side: posts every 5 m and a rail
    {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.9, 0.16), new THREE.MeshStandardMaterial({ color: 0x9aa0a5, metalness: 0.6, roughness: 0.5 }), line.length);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < line.length; i++) { const { nx, nz } = per(i); m4.makeTranslation(line[i].x + nx * lakeSign * 5.1, ly[i] + 0.45, line[i].z + nz * lakeSign * 5.1); im.setMatrixAt(i, m4); }
      im.castShadow = true; group.add(im);
      group.add(strip(0.18, lakeSign * 5.1, 0.7, new THREE.MeshStandardMaterial({ color: 0xb8bdc2, metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide }), 8));
    }
    // the gallery: a tunnel cut into the cliff. The rock stands over the road (a ceiling of rock, the hill above it, the cliff top grassed over), the hill side is the rock face,
    // and the lake side is chiselled open: rock pillars with wide arched windows looking out over the lake. No built roof: the roof is the mountain.
    {
      // natural cliff rock: weathered grey-buff strata (the u axis runs up the face, so the bands run level along the cliff), dark joints and lichen speckle; the same
      // canvas is the bump map. Painted here because the stock stone textures are all dressed masonry, which makes the cliff read as a built wall.
      const rock = new THREE.MeshStandardMaterial({ map: cliffRockTex(), bumpMap: cliffRockTex(true), bumpScale: 2.2, roughness: 0.95, flatShading: true, side: THREE.DoubleSide });
      const lining = new THREE.MeshStandardMaterial({ color: 0x4b4842, roughness: 1, flatShading: true, side: THREE.DoubleSide });
      const a = nodeStart[hw.gallery.from], b = Math.min(line.length - 1, nodeStart[hw.gallery.to]);
      const hash = (i: number, k: number): number => { const t = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return t - Math.floor(t); };
      const at = (i: number, sLake: number): { x: number; z: number } => { const { nx, nz } = per(i); return { x: line[i].x + nx * lakeSign * sLake, z: line[i].z + nz * lakeSign * sLake }; };
      // the outer surface of the rock: lateral samples from the lake lip (+5.6) inland, up the cliff behind the roof to where it meets the hill (-42)
      const S = [5.6, 4.0, 1.5, -1.5, -5, -8, -10.5, -13, -15.5, -18, -22, -27, -34, -42, -50];
      const pos: number[] = [], idx: number[] = [], uv: number[] = [];
      const ring = (i: number): number[] => {
        const out: number[] = [];
        for (let k = 0; k < S.length; k++) {
          const p = at(i, S[k]), g = o.ground(p.x, p.z);
          const lip = ly[i] + 7.3 + (S[k] > 3 ? 0 : 0.5);
          const top = S[k] > 3 ? lip : k === S.length - 1 ? g - 0.6 : Math.max(g + 1.1, ly[i] + 7.9);           // over the ground by a metre: the terrain is coarser than the rock and would poke through                  // the plateau over the road, then whatever the hill does
          out.push(p.x, top + (hash(i, k) - 0.5) * 0.7, p.z);
        }
        return out;
      };
      let prev = ring(a);
      for (let i = a + 1; i <= b; i++) {
        const cur = ring(i), base = pos.length / 3;
        for (let k = 0; k < S.length; k++) { pos.push(prev[k * 3], prev[k * 3 + 1], prev[k * 3 + 2]); uv.push(k / 3, (i - 1) * 0.3); }
        for (let k = 0; k < S.length; k++) { pos.push(cur[k * 3], cur[k * 3 + 1], cur[k * 3 + 2]); uv.push(k / 3, i * 0.3); }
        for (let k = 0; k < S.length - 1; k++) { const p0 = base + k, p1 = base + k + 1, c0 = base + S.length + k, c1 = base + S.length + k + 1; idx.push(p0, c0, p1, p1, c0, c1); }
        prev = cur;
      }
      const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); rg.setIndex(idx); rg.computeVertexNormals();
      const rm = new THREE.Mesh(rg, rock); rm.castShadow = rm.receiveShadow = true; rm.name = 'gallery-rock'; group.add(rm);
      // the rock face under the ledge on the lake side, from the road edge down to where the face meets the beach (the terrain is graded to a steep drop there)
      {
        const S2 = [6.0, 8.0, 10.5, 13, 16, 19.5, 23.5, 28, 34, 41], fp: number[] = [], fi: number[] = [], fu: number[] = [];
        for (let i = a; i <= b; i++) for (let k = 0; k < S2.length; k++) {
          const p = at(i, S2[k]), g = o.ground(p.x, p.z);
          fp.push(p.x, (k === 0 ? ly[i] - 0.1 : k === S2.length - 1 ? g - 0.6 : g + 1.1) + (k && k < S2.length - 1 ? (hash(i, k + 20) - 0.5) * 0.9 : 0), p.z); fu.push(k / 3, i * 0.3);
        }
        for (let i = 0; i < b - a; i++) for (let k = 0; k < S2.length - 1; k++) { const p0 = i * S2.length + k, c0 = p0 + S2.length; fi.push(p0, p0 + 1, c0, p0 + 1, c0 + 1, c0); }
        const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2)); fg.setIndex(fi); fg.computeVertexNormals();
        const fm = new THREE.Mesh(fg, rock); fm.castShadow = fm.receiveShadow = true; fm.name = 'gallery-face'; group.add(fm);
      }
      // faces: the lintel (lake face, over the windows), the dark ceiling and the hill-side rock wall inside
      const face = (sOff: number, y0: number, y1: number, mat: THREE.Material, jit = 0): THREE.Mesh => {
        const fp: number[] = [], fi: number[] = [], fu: number[] = [];
        for (let i = a; i <= b; i++) { const p = at(i, sOff), j = jit ? (hash(i, 5) - 0.5) * jit : 0; fp.push(p.x, ly[i] + y0, p.z, p.x, ly[i] + y1 + j, p.z); fu.push(0, i * 0.3, 1, i * 0.3); }
        for (let i = 0; i < b - a; i++) { const q = i * 2; fi.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2)); g.setIndex(fi); g.computeVertexNormals();
        const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; group.add(m); return m;
      };
      face(5.6, 5.1, 7.3, rock, 0.6);                                                   // lintel over the windows
      face(-5.4, -0.2, 5.2, lining, 0.4);                                              // the rock face on the hill side
      const ceil = strip(5.4, 0, 5.2, lining, 9, a, b); ceil.name = 'gallery-ceiling'; group.add(ceil);
      face(5.35, 0, 1.0, rock, 0.0);                                                    // a low rock parapet along the lake edge
      // pillars between the windows: every ~15 m, rough boxes of rock
      {
        const pil = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), rock, 120), lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.15, 1.6), new THREE.MeshStandardMaterial({ color: 0xfff1c8, emissive: 0xffe2a0, emissiveIntensity: 2.2 }), 120);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), tp = new THREE.Vector3(); let k = 0, kl = 0, since = 0;
        for (let i = a; i <= b; i++) {
          since += 5;
          const { nx, nz } = per(i); q.setFromAxisAngle(up, Math.atan2(nx, nz));
          if (since >= 15) { since = 0; const p = at(i, 5.3), w = 2.0 + hash(i, 1) * 1.4; sc.set(w, 5.4, 1.5 + hash(i, 2)); tp.set(p.x, ly[i] + 2.6, p.z); if (k < 120) pil.setMatrixAt(k++, m4.compose(tp, q, sc)); }
          if (i % 4 === 0) { sc.set(1, 1, 1); tp.set(line[i].x, ly[i] + 5.0, line[i].z); if (kl < 120) lamp.setMatrixAt(kl++, m4.compose(tp, q, sc)); }
        }
        pil.count = k; lamp.count = kl; pil.castShadow = pil.receiveShadow = true; group.add(pil, lamp);
        // portals: a rough rock frame at each end, the road running into the hill
        for (const i of [a, b]) {
          const { nx, nz } = per(i); const yaw = Math.atan2(nx, nz);
          const mk = (w: number, h: number, d: number, sOff: number, y: number): void => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rock); const p = at(i, sOff); m.position.set(p.x, ly[i] + y, p.z); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; group.add(m); };
          mk(1.8, 6.6, 2.6, 5.6, 3.3); mk(1.8, 6.6, 2.6, -5.6, 3.3);                      // the two posts
          mk(13.2, 2.8, 2.6, 0, 6.2);                                                      // the lintel across the mouth
        }
      }
    }
    for (const p of line) netShore.push({ x: p.x, z: p.z, h: 7.2 });
  }

  // painted lines on Millbrook Road: a yellow centre pair and white edges, skipped on the bridge deck
  const paint = (offset: number, w: number, color: number, dashed: boolean): void => {
    const pos: number[] = [], idx: number[] = []; let v = 0;
    for (let i = 0; i < millLine.length - 1; i++) {
      if (dashed && Math.floor(i / 5) % 2) continue;
      const p = millLine[i], q = millLine[i + 1];
      let dx = q.x - p.x, dz = q.z - p.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const nx = -dz, nz = dx, y0 = mill.ys[i] + 0.025, y1 = mill.ys[i + 1] + 0.025;
      pos.push(p.x + nx * (offset - w), y0, p.z + nz * (offset - w), p.x + nx * (offset + w), y0, p.z + nz * (offset + w), q.x + nx * (offset - w), y1, q.z + nz * (offset - w), q.x + nx * (offset + w), y1, q.z + nz * (offset + w));
      idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); v += 4;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    group.add(asGroundPaint(m));
  };
  paint(0.16, 0.07, 0xe8b830, false); paint(-0.16, 0.07, 0xe8b830, false); paint(3.75, 0.07, 0xeeeeea, false); paint(-3.75, 0.07, 0xeeeeea, false);

  // ---- creek water ----
  {
    const n = creekLine.length, pos: number[] = [], uv: number[] = [], idx: number[] = []; let dist = 0;
    for (let i = 0; i < n; i++) {
      const p = creekLine[i], a = creekLine[Math.max(0, i - 1)], b = creekLine[Math.min(n - 1, i + 1)];
      let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      if (i > 0) dist += Math.hypot(p.x - creekLine[i - 1].x, p.z - creekLine[i - 1].z);
      // the ribbon reaches past the waterline: the carved bank rises through the water there, so the terrain draws the shore
      // (a ribbon that stops on the flat bed floats 1 m above it and shows as a slab edge)
      const y = p.water, w = (8 + 0.2 * (CARVE_R - 8)) * (0.96 + 0.08 * Math.sin(i * 0.37));
      pos.push(p.x - dz * w, y, p.z + dx * w, p.x + dz * w, y, p.z - dx * w); uv.push(0, dist / 10, 1, dist / 10);
    }
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const wm = new THREE.MeshStandardMaterial({ color: 0x3e524e, roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(g, wm); mesh.name = 'millbrook-creek'; mesh.renderOrder = 2;
    group.add(mesh);
    // boulders in and along the water, grey, in dozens of sizes
    const r = rng(5), rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x77746d, roughness: 0.95, flatShading: true }), 420);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), t = new THREE.Vector3();
    for (let i = 0; i < 420; i++) {
      const c = creekLine[Math.floor(r() * (n - 1))], off = (r() - 0.5) * 2 * (CREEK_WATER_HALF + 5);
      const nx = 0.5, nz = 0.5; void nx; void nz;
      const px = c.x + off * 0.8, pz = c.z + off * 0.6, sc = 0.25 + Math.pow(r(), 3) * 1.8;
      e.set(r() * 3, r() * 3, r() * 3); q.setFromEuler(e); s.set(sc * (0.8 + r() * 0.5), sc * (0.55 + r() * 0.4), sc * (0.8 + r() * 0.5));
      t.set(px, Math.max(o.ground(px, pz), c.water - 0.35) - sc * 0.15, pz); rocks.setMatrixAt(i, m4.compose(t, q, s));
    }
    rocks.castShadow = rocks.receiveShadow = true; group.add(rocks);
    // river mist: soft sheets lying on the water, 1 draw (merged quads, one cloud texture); region.ts sets its strength from the weather
    {
      const cv = document.createElement('canvas'); cv.width = cv.height = 256;
      const cx = cv.getContext('2d')!, rm = rng(77);
      for (let i = 0; i < 46; i++) {                                                 // overlapping soft blobs: a wispy cloud, transparent at the edge
        const x = 64 + rm() * 128, y = 64 + rm() * 128, r = 20 + rm() * 46;
        const gr = cx.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${0.10 + rm() * 0.12})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        cx.fillStyle = gr; cx.fillRect(0, 0, 256, 256);
      }
      const fade = cx.createRadialGradient(128, 128, 60, 128, 128, 128); fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
      cx.globalCompositeOperation = 'destination-out'; cx.fillStyle = fade; cx.fillRect(0, 0, 256, 256);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const mp: number[] = [], mu: number[] = [], mi: number[] = []; let v = 0;
      for (let i = 0; i < n; i += 2) {
        const c = creekLine[i], near = Math.hypot(c.x - BRIDGE.at.x, c.z - BRIDGE.at.z);
        const layers = near < 260 ? 3 : near < 700 ? 1 : (i % 6 === 0 ? 1 : 0);    // thick round the bridge, wisps elsewhere
        for (let k = 0; k < layers; k++) {
          const size = 16 + rm() * 22, ang = rm() * Math.PI, off = (rm() - 0.5) * 14, h = c.water + 0.5 + k * 1.1 + rm() * 0.8;
          const ux = Math.cos(ang) * size / 2, uz = Math.sin(ang) * size / 2, px = c.x + off * 0.7, pz = c.z + off * 0.7;
          mp.push(px - ux - uz, h, pz - uz + ux, px + ux - uz, h, pz + uz + ux, px + ux + uz, h, pz + uz - ux, px - ux + uz, h, pz - uz - ux);
          mu.push(0, 0, 1, 0, 1, 1, 0, 1); mi.push(v, v + 1, v + 2, v, v + 2, v + 3); v += 4;
        }
      }
      const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3)); mg.setAttribute('uv', new THREE.Float32BufferAttribute(mu, 2)); mg.setIndex(mi);
      // lit by the sky like the fog it is (an unlit sheet glows white in a dull scene)
      mist = new THREE.Mesh(mg, new THREE.MeshLambertMaterial({ map: tex, color: 0xdfe3e6, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, fog: true }));
      mist.name = 'millbrook-mist'; mist.renderOrder = 3; mist.frustumCulled = true; group.add(mist);
    }
  }

  // ---- covered bridge ----
  {
    const B = new THREE.Group(); B.name = 'covered-bridge';
    const a = millLine.findIndex((p) => Math.hypot(p.x - BRIDGE.at.x, p.z - BRIDGE.at.z) < 5);
    const p = millLine[a], q = millLine[a + 1];
    const yaw = Math.atan2(q.x - p.x, q.z - p.z) - Math.PI / 2;      // local +x runs along the road
    B.position.set(p.x, mill.ys[a], p.z); B.rotation.y = yaw + Math.PI / 2 * 0 ;
    B.rotation.y = Math.atan2(-(q.z - p.z), q.x - p.x);
    // the bridge itself is the library piece (src/library/coveredBridge.ts): board-and-batten walls, lattice truss, shingle roof, rubble abutments
    const stone = coveredBridgeStone();
    B.add(buildCoveredBridge({ length: BRIDGE.half * 2, width: 10.4, wallH: 5.4 }));
    B.position.y -= 0.1;                                                            // deck top where the old deck sat, flush with the approaches
    group.add(B);
    // stone skirts and rails along the causeway so the deck is not floating over the sloped bank
    for (const side of [-1, 1]) {
      const lo = a - Math.round(BRIDGE.causeway / 4), hi = a + Math.round(BRIDGE.causeway / 4);
      const pos: number[] = [], idx: number[] = []; let v = 0;
      for (let i = Math.max(0, lo); i < Math.min(millLine.length - 1, hi); i++) {
        const pa = millLine[i], pb = millLine[i + 1];
        if (Math.hypot((pa.x + pb.x) / 2 - BRIDGE.at.x, (pa.z + pb.z) / 2 - BRIDGE.at.z) < BRIDGE.half + 4) continue;   // the span: open over the creek, the abutments carry it
        let dx = pb.x - pa.x, dz = pb.z - pa.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const off = side * 4.4;
        const ax = pa.x - dz * off, az = pa.z + dx * off, bx = pb.x - dz * off, bz = pb.z + dx * off;
        const ya = mill.ys[i], yb = mill.ys[i + 1];
        const ga = o.ground(ax, az) - 1.5, gb = o.ground(bx, bz) - 1.5;
        pos.push(ax, ga, az, ax, ya + 0.15, az, bx, gb, bz, bx, yb + 0.15, bz); idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2, v, v + 2, v + 1, v + 1, v + 2, v + 3); v += 4;
        if (i % 3 === 0 && Math.hypot(pa.x - BRIDGE.at.x, pa.z - BRIDGE.at.z) > BRIDGE.half) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.9, 0.2), new THREE.MeshStandardMaterial({ color: 0x9a9fa4, metalness: 0.6, roughness: 0.5 }));
          post.position.set(ax, ya + 0.6, az); group.add(post);
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const sk = new THREE.Mesh(metreUV(g), stone); sk.castShadow = sk.receiveShadow = true; group.add(sk);
    }
  }

  // ---- the barn at the end of Hollow Lane: red board walls, gambrel roof, a tin silo ----
  {
    const barn = new THREE.Group(); barn.name = 'hollow-barn';
    const y = o.ground(BARN.x, BARN.z);
    barn.position.set(BARN.x, y, BARN.z); barn.rotation.y = BARN.rotY;
    const red = new THREE.MeshStandardMaterial({ map: noiseTex([124, 38, 30], 90, false, 4, 2), roughness: 0.9 });
    const tin = new THREE.MeshStandardMaterial({ color: 0x8a867f, roughness: 0.55, metalness: 0.7 });
    const white = new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.9 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, yy: number, z: number): THREE.Mesh => { const mm = new THREE.Mesh(g, m); mm.position.set(x, yy, z); mm.castShadow = mm.receiveShadow = true; barn.add(mm); return mm; };
    add(new THREE.BoxGeometry(24, 8, 14), red, 0, 4, 0);
    const gam = new THREE.Shape(); gam.moveTo(-7.4, 0); gam.lineTo(-7.4, 1.6); gam.lineTo(-4.2, 5.6); gam.lineTo(0, 7.2); gam.lineTo(4.2, 5.6); gam.lineTo(7.4, 1.6); gam.lineTo(7.4, 0); gam.closePath();
    const roofM = add(new THREE.ExtrudeGeometry(gam, { depth: 25, bevelEnabled: false }), tin, -12.5, 8, 0); roofM.rotation.y = -Math.PI / 2; roofM.position.set(-12.5, 8, 0);
    roofM.rotation.y = Math.PI / 2; roofM.position.set(-12.5, 8, 0);
    add(new THREE.BoxGeometry(5.4, 5.4, 0.3), white, -3, 2.9, 7.1);                      // big doors, white trim
    add(new THREE.BoxGeometry(5.4, 5.4, 0.3), white, 3, 2.9, 7.1);
    add(new THREE.BoxGeometry(5.0, 5.0, 0.2), new THREE.MeshStandardMaterial({ color: 0x1b1210 }), 0, 2.8, 7.16).visible = false;
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(1.0, 1.1, 0.2), white, -9 + i * 4.5, 5.5, 7.1);
    add(new THREE.CylinderGeometry(3.2, 3.2, 17, 20), tin, 14.5, 8.5, -2);               // silo
    add(new THREE.SphereGeometry(3.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), tin, 14.5, 17, -2);
    add(new THREE.BoxGeometry(5, 5, 8), red, 11, 2.5, -9);                                // lean-to
    group.add(barn);
    // a post-and-rail fence along the lane's last stretch
    const post = new THREE.BoxGeometry(0.15, 1.3, 0.15), rail = new THREE.BoxGeometry(3.4, 0.1, 0.1), fw = new THREE.MeshStandardMaterial({ color: 0x6f5a45, roughness: 1 });
    for (let i = 8; i < hollowLine.length - 2; i += 2) {
      const p = hollowLine[i], q = hollowLine[i + 2], ang = Math.atan2(-(q.z - p.z), q.x - p.x);
      for (const s of [-1, 1]) {
        const dx = (q.x - p.x), dz = (q.z - p.z), l = Math.hypot(dx, dz) || 1, nx = -dz / l * s * 5.4, nz = dx / l * s * 5.4;
        const m1 = new THREE.Mesh(post, fw); m1.position.set(p.x + nx, o.ground(p.x + nx, p.z + nz) + 0.65, p.z + nz); group.add(m1);
        const m2 = new THREE.Mesh(rail, fw); m2.position.set((p.x + q.x) / 2 + nx, o.ground(p.x + nx, p.z + nz) + 1.0, (p.z + q.z) / 2 + nz); m2.rotation.y = ang; group.add(m2);
      }
    }
    // corn, a field of it, beside the lane: rows of dark-green stalks (kept lean; Vegetation streams 3D farmCrops dynamically around camera)
    const stalk = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 2.4, 0.5), new THREE.MeshStandardMaterial({ color: 0x4f7a2a, roughness: 0.9 }), 1600);
    const r = rng(9), m4 = new THREE.Matrix4(); let k = 0;
    for (let row = 0; row < 25 && k < 1600; row++) for (let col = 0; col < 64 && k < 1600; col++) {
      const lx = -1250 + col * 2.1, lz = -1180 + row * 1.3;
      const jx = lx + (r() - 0.5) * 0.3, jz = lz + (r() - 0.5) * 0.3;
      m4.makeScale(1, 0.8 + r() * 0.5, 1).setPosition(jx, o.ground(jx, jz) + 1.1, jz); stalk.setMatrixAt(k++, m4);
    }
    stalk.count = k; stalk.castShadow = false; group.add(stalk);
  }

  const shots: CountryScenes['shots'] = [
    { name: 'Covered bridge, low from the bank', cam: [BRIDGE.at.x - 38, o.ground(BRIDGE.at.x - 38, BRIDGE.at.z + 30) + 5, BRIDGE.at.z + 30], at: [BRIDGE.at.x, o.ground(BRIDGE.at.x, BRIDGE.at.z) + 3, BRIDGE.at.z] },
    { name: 'Covered bridge, from the creek', cam: [BRIDGE.at.x - 20, o.ground(BRIDGE.at.x - 20, BRIDGE.at.z + 45) + 3, BRIDGE.at.z + 45], at: [BRIDGE.at.x, o.ground(BRIDGE.at.x, BRIDGE.at.z) + 3, BRIDGE.at.z] },
    { name: 'Hollow barn and silo', cam: [BARN.x - 60, o.ground(BARN.x - 60, BARN.z + 45) + 5, BARN.z + 45], at: [BARN.x, o.ground(BARN.x, BARN.z) + 6, BARN.z] },
    { name: 'Millbrook hairpin from above', cam: [-380, o.ground(-380, -1440) + 120, -1250], at: [-450, o.ground(-450, -1450), -1450] },
  ];
  return { group, roads, pavedNear: makeCorridor([...millLine.map((p) => ({ x: p.x, z: p.z, h: 5.8 })), ...netPaved, ...netShore]), dirtNear: makeCorridor([...hollowLine.map((p) => ({ x: p.x, z: p.z, h: 4.4 })), ...netDirt]), shots, pavedRuns, driveMouths, mist, barriers, railRuns,
    delineators: delinCount, setNight: (k: number) => { if (delinRefMat) delinRefMat.emissiveIntensity = DELIN_GLOW * k; } };
}

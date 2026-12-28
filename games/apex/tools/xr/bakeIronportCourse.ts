#!/usr/bin/env node
/**
 * Deterministic Course & Skyline Baker for Plajah XR — Real Downtown Ironport Grand Circuit.
 *
 * Reads REAL Plajah Motorsport: Apex data (read-only):
 *   - public/games/apex/region/region.json                     (ironport_grand_circuit spline & 13 real corners)
 *   - public/games/apex/region/height2.u16 + height2.json      (exact Ironport terrain elevations)
 *   - public/games/apex/region/ironport_architecture_plan.json (real Plajah Ironport skyscrapers & cathedrals)
 *   - public/games/apex/region/city_streets.json               (real Downtown Ironport street grid)
 *
 * Writes a compact, VR-budgeted course pack to `public/games/apex/vr/courses/ironport-grand/`:
 *   - course.json  : spline, corners, road/terrain/street/tower chunk descriptors, streetlights & props
 *   - meshes.bin   : interleaved Float32 positions/normals/colors/uvs + Uint32 indices (road, kerbs, walls, ground, streets)
 *   - towers.bin   : pre-built, world-transformed, material-folded real Ironport skyscrapers (~12 PBR materials)
 *
 * Run: `node --import tsx games/apex/tools/xr/bakeIronportCourse.ts`
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  buildIronportTowerWave,
  type TowerChunkPayload,
} from '../../src/ironportTowerMeshBuilder';
import type { PersistentTowerEntry } from '../../src/ironportTowerRuntime';

const here = path.dirname(
  new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
);
const repoRoot = path.resolve(here, '../../../..');
const regionDir = path.join(repoRoot, 'public/games/apex/region');
const outDir = path.join(repoRoot, 'public/games/apex/vr/courses/ironport-grand');

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

// Fold 44 architectural sub-materials into 12 photoreal PBR material families
// backed by real photographic /games/apex/tex/bld/tex-shared-*_base.jpg textures!
const VR_MAT_FOLD: Record<string, string> = {
  b_limestone: 'b_limestone',
  b_carved_limestone: 'b_limestone',
  b_cast_stone: 'b_limestone',
  b_travertine: 'b_limestone',
  b_sandstone: 'b_limestone',
  b_precast: 'b_limestone',
  b_marble: 'b_marble',
  b_stucco: 'b_marble',
  b_granite: 'b_granite',
  b_aged_granite: 'b_granite',
  b_gothic_stone: 'b_granite',
  b_terracotta: 'b_terracotta',
  b_terracotta_red: 'b_terracotta',
  b_brick_red: 'b_brick_red',
  b_brick_brown: 'b_brick_red',
  b_brick_buff: 'b_brick_red',
  b_concrete: 'b_concrete',
  b_boardformed: 'b_concrete',
  b_foundation: 'b_concrete',
  b_bronze: 'b_bronze',
  b_gold_trim: 'b_bronze',
  b_copper_bright: 'b_bronze',
  b_champagne_metal: 'b_bronze',
  b_steel_frame: 'b_steel_frame',
  b_titanium: 'b_steel_frame',
  b_alu: 'b_steel_frame',
  b_gunmetal: 'b_steel_frame',
  b_spandrel: 'b_steel_frame',
  b_metal_panel: 'b_steel_frame',
  b_metal_dark: 'b_steel_frame',
  b_corrugated_steel: 'b_steel_frame',
  b_corrugated_rust: 'b_brick_red',
  b_corrugated_blue: 'b_steel_frame',
  b_corrugated_green: 'b_copper_patina',
  b_corrugated_cream: 'b_concrete',
  b_glass: 'b_glass_blue',
  b_glass_blue: 'b_glass_blue',
  b_glass_cerulean: 'b_glass_blue',
  b_glass_emerald: 'b_glass_blue',
  b_glass_teal: 'b_glass_blue',
  b_glass_warm: 'b_glass_warm',
  b_glass_silver: 'b_glass_warm',
  b_glass_obsidian: 'b_glass_warm',
  b_stained_glass: 'b_glass_warm',
  b_shop_interior: 'b_glass_warm',
  b_beacon: 'b_glass_warm',
  b_copper_patina: 'b_granite',
  b_greenery: 'b_granite',
  b_roof: 'b_concrete',
  b_slate: 'b_granite',
  b_timber_louver: 'b_terracotta',
  b_tank_wood: 'b_terracotta',
};

interface SplinePt {
  x: number;
  y: number;
  z: number;
  s: number;
  bank: number;
  curv: number;
}

class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  idx: number[] = [];

  addVertex(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number,
    u = 0,
    v = 0,
  ): number {
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(r, g, b);
    this.uv.push(u, v);
    return id;
  }

  addQuad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, b, d, c);
  }

  computeSmoothNormals(): void {
    const vCount = this.pos.length / 3;
    const acc = new Float64Array(vCount * 3);
    for (let i = 0; i < this.idx.length; i += 3) {
      const ia = this.idx[i] * 3;
      const ib = this.idx[i + 1] * 3;
      const ic = this.idx[i + 2] * 3;
      const abx = this.pos[ib] - this.pos[ia];
      const aby = this.pos[ib + 1] - this.pos[ia + 1];
      const abz = this.pos[ib + 2] - this.pos[ia + 2];
      const acx = this.pos[ic] - this.pos[ia];
      const acy = this.pos[ic + 1] - this.pos[ia + 1];
      const acz = this.pos[ic + 2] - this.pos[ia + 2];
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      acc[ia] += nx; acc[ia + 1] += ny; acc[ia + 2] += nz;
      acc[ib] += nx; acc[ib + 1] += ny; acc[ib + 2] += nz;
      acc[ic] += nx; acc[ic + 1] += ny; acc[ic + 2] += nz;
    }
    for (let v = 0; v < vCount; v++) {
      const o = v * 3;
      const len = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1;
      this.nor[o] = acc[o] / len;
      this.nor[o + 1] = acc[o + 1] / len;
      this.nor[o + 2] = acc[o + 2] / len;
    }
  }

  bounds() {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.pos.length; i += 3) {
      const x = this.pos[i], y = this.pos[i + 1], z = this.pos[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    return {
      min: [round4(minX), round4(minY), round4(minZ)],
      max: [round4(maxX), round4(maxY), round4(maxZ)],
    };
  }
}

class BinaryPacker {
  parts: Buffer[] = [];
  offset = 0;

  align4(): void {
    const pad = (4 - (this.offset % 4)) % 4;
    if (pad > 0) {
      this.parts.push(Buffer.alloc(pad));
      this.offset += pad;
    }
  }

  writeFloat32(arr: number[] | Float32Array) {
    this.align4();
    const f32 = arr instanceof Float32Array ? arr : Float32Array.from(arr);
    const buf = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
    const slice = { offset: this.offset, count: f32.length, bytes: buf.byteLength };
    this.parts.push(buf);
    this.offset += buf.byteLength;
    return slice;
  }

  writeUint32(arr: number[] | Uint32Array) {
    this.align4();
    const u32 = arr instanceof Uint32Array ? arr : Uint32Array.from(arr);
    const buf = Buffer.from(u32.buffer, u32.byteOffset, u32.byteLength);
    const slice = { offset: this.offset, count: u32.length, bytes: buf.byteLength };
    this.parts.push(buf);
    this.offset += buf.byteLength;
    return slice;
  }

  packMesh(name: string, mb: MeshBuilder, extra: Record<string, unknown> = {}) {
    return {
      name,
      vertexCount: mb.pos.length / 3,
      triangleCount: mb.idx.length / 3,
      position: this.writeFloat32(mb.pos),
      normal: this.writeFloat32(mb.nor),
      color: this.writeFloat32(mb.col),
      uv: this.writeFloat32(mb.uv),
      index: this.writeUint32(mb.idx),
      ...extra,
    };
  }

  concat(): Buffer {
    return Buffer.concat(this.parts);
  }
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function resampleClosedCatmullRom(
  rawXZ: number[][],
  rawY: number[],
  spacingM = 4.0,
): Array<{ x: number; y: number; z: number }> {
  const m = rawXZ.length;
  // Dense oversample first, then arc-length resample cleanly to uniform spacingM
  const dense: Array<{ x: number; y: number; z: number; s: number }> = [];
  let accS = 0;
  for (let i = 0; i < m; i++) {
    const i0 = (i - 1 + m) % m;
    const i1 = i;
    const i2 = (i + 1) % m;
    const i3 = (i + 2) % m;
    const segLen = Math.hypot(rawXZ[i2][0] - rawXZ[i1][0], rawXZ[i2][1] - rawXZ[i1][1]);
    const steps = Math.max(4, Math.ceil(segLen / 1.0));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const x = catmullRom(rawXZ[i0][0], rawXZ[i1][0], rawXZ[i2][0], rawXZ[i3][0], t);
      const z = catmullRom(rawXZ[i0][1], rawXZ[i1][1], rawXZ[i2][1], rawXZ[i3][1], t);
      const y = catmullRom(rawY[i0], rawY[i1], rawY[i2], rawY[i3], t);
      if (dense.length > 0) {
        const prev = dense[dense.length - 1];
        accS += Math.hypot(x - prev.x, z - prev.z);
      }
      dense.push({ x, y, z, s: accS });
    }
  }
  const last = dense[dense.length - 1];
  const totalLen = accS + Math.hypot(dense[0].x - last.x, dense[0].z - last.z);
  const count = Math.round(totalLen / spacingM);
  const out: Array<{ x: number; y: number; z: number }> = [];
  let dIdx = 0;
  for (let i = 0; i < count; i++) {
    const targetS = (i / count) * totalLen;
    while (dIdx + 1 < dense.length && dense[dIdx + 1].s < targetS) dIdx++;
    const a = dense[dIdx];
    const b = dense[(dIdx + 1) % dense.length];
    const bS = dIdx + 1 < dense.length ? b.s : totalLen;
    const f = bS > a.s ? (targetS - a.s) / (bS - a.s) : 0;
    out.push({
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      z: a.z + (b.z - a.z) * f,
    });
  }
  // Gentle 2-pass elevation smoothing so vertical transitions are silky smooth at 180 mph
  for (let pass = 0; pass < 2; pass++) {
    const ys = out.map((p) => p.y);
    for (let i = 0; i < out.length; i++) {
      const p = ys[(i - 1 + out.length) % out.length];
      const c = ys[i];
      const n = ys[(i + 1) % out.length];
      out[i].y = p * 0.25 + c * 0.5 + n * 0.25;
    }
  }
  return out;
}

function computeCurvature(pts: Array<{ x: number; z: number }>): Float64Array {
  const n = pts.length;
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 3 + n) % n];
    const b = pts[i];
    const c = pts[(i + 3) % n];
    const h0 = Math.atan2(b.z - a.z, b.x - a.x);
    const h1 = Math.atan2(c.z - b.z, c.x - b.x);
    let dh = h1 - h0;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    const ds =
      (Math.hypot(b.x - a.x, b.z - a.z) + Math.hypot(c.x - b.x, c.z - b.z)) * 0.5 || 1;
    raw[i] = dh / ds;
  }
  const smooth = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    smooth[i] = (raw[(i - 1 + n) % n] + raw[i] * 2 + raw[(i + 1) % n]) * 0.25;
  }
  return smooth;
}

function main() {
  const regionMeta = JSON.parse(
    fs.readFileSync(path.join(regionDir, 'region.json'), 'utf8'),
  );
  const igc = regionMeta.circuits.ironport_grand_circuit as {
    name: string;
    xz: number[][];
    y: number[];
    corners: Array<{ name: string; x: number; z: number; turn: number }>;
  };

  const h2Meta = JSON.parse(
    fs.readFileSync(path.join(regionDir, 'height2.json'), 'utf8'),
  ) as { w: number; h: number; mpp: number; min: number; max: number; ox?: number; oz?: number };
  const h2Buf = fs.readFileSync(path.join(regionDir, 'height2.u16'));
  const h2U16 = new Uint16Array(h2Buf.buffer, h2Buf.byteOffset, h2Buf.byteLength / 2);

  const sampleTerrainWorldY = (wx: number, wz: number): number => {
    const gx = (wx - (h2Meta.ox ?? 0)) / h2Meta.mpp + (h2Meta.w - 1) * 0.5;
    const gz = (wz - (h2Meta.oz ?? 0)) / h2Meta.mpp + (h2Meta.h - 1) * 0.5;
    const x0 = Math.max(0, Math.min(h2Meta.w - 2, Math.floor(gx)));
    const z0 = Math.max(0, Math.min(h2Meta.h - 2, Math.floor(gz)));
    const tx = Math.max(0, Math.min(1, gx - x0));
    const tz = Math.max(0, Math.min(1, gz - z0));
    const s = (ix: number, iz: number) =>
      h2Meta.min + (h2U16[iz * h2Meta.w + ix] / 65535) * (h2Meta.max - h2Meta.min);
    return (
      (s(x0, z0) * (1 - tx) + s(x0 + 1, z0) * tx) * (1 - tz) +
      (s(x0, z0 + 1) * (1 - tx) + s(x0 + 1, z0 + 1) * tx) * tz
    );
  };

  // 1. Strip duplicate closing vertex (igc.xz[0] === igc.xz[last]), apply real Apex corner rounding,
  // resample uniformly at 4 m spacing, and center at circuit centroid!
  const rawXZ = igc.xz.map((q) => [q[0], q[1]]);
  const rawY = [...igc.y];
  while (
    rawXZ.length > 4 &&
    Math.hypot(
      rawXZ[0][0] - rawXZ[rawXZ.length - 1][0],
      rawXZ[0][1] - rawXZ[rawXZ.length - 1][1],
    ) < 1.0
  ) {
    rawXZ.pop();
    rawY.pop();
  }
  const worldPts = resampleClosedCatmullRom(rawXZ, rawY, 4.0);
  // Smooth sharp 90° street-grid corners (2 passes × 16 m window) just like region.ts smoothClosedPath
  // so the 17 m urban boulevard ribbon never self-overlaps on tight apexes!
  for (let pass = 0; pass < 3; pass++) {
    const src = worldPts.map((p) => ({ ...p }));
    const m = src.length;
    for (let i = 0; i < m; i++) {
      const a = src[(i - 2 + m) % m];
      const b = src[(i - 1 + m) % m];
      const c = src[i];
      const d = src[(i + 1) % m];
      const e = src[(i + 2) % m];
      worldPts[i].x = a.x * 0.12 + b.x * 0.22 + c.x * 0.32 + d.x * 0.22 + e.x * 0.12;
      worldPts[i].z = a.z * 0.12 + b.z * 0.22 + c.z * 0.32 + d.z * 0.22 + e.z * 0.12;
      worldPts[i].y = a.y * 0.12 + b.y * 0.22 + c.y * 0.32 + d.y * 0.22 + e.y * 0.12;
    }
  }
  const n = worldPts.length;
  let sumX = 0, sumY = 0, sumZ = 0;
  for (const p of worldPts) {
    sumX += p.x;
    sumY += p.y;
    sumZ += p.z;
  }
  const ox = sumX / n;
  const oy = Math.min(...worldPts.map((p) => p.y)); // lowest track elevation becomes y = 0 locally
  const oz = sumZ / n;

  const pts: SplinePt[] = [];
  let totalLengthM = 0;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = worldPts[i].x - ox;
    const y = worldPts[i].y - oy;
    const z = worldPts[i].z - oz;
    if (i > 0) {
      totalLengthM += Math.hypot(x - pts[i - 1].x, z - pts[i - 1].z);
    }
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    pts.push({ x, y, z, s: totalLengthM, bank: 0, curv: 0 });
  }
  totalLengthM += Math.hypot(pts[0].x - pts[n - 1].x, pts[0].z - pts[n - 1].z);

  const curv = computeCurvature(pts);
  for (let i = 0; i < n; i++) {
    pts[i].curv = curv[i];
    // Subtle urban street camber on corners (max ~2.8 deg so city streets feel crisp & natural)
    pts[i].bank = Math.max(-0.048, Math.min(0.048, -curv[i] * 2.2));
  }

  // Per-station unit tangent and right normal
  const tangents = new Array<{ tx: number; tz: number; nx: number; nz: number }>(n);
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    tangents[i] = { tx, tz, nx: -tz, nz: tx };
  }

  // Real Ironport street circuit dimensions (matches real Apex wide boulevards)
  const HALF_W = 8.4;
  const SHOULDER_W = 2.8; // raised concrete sidewalk / run-off
  const BARRIER_OFF = 11.4;

  // Map all 13 real Ironport corners onto nearest spline station
  const corners = igc.corners.map((c) => {
    const lx = c.x - ox;
    const lz = c.z - oz;
    let bestI = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < n; i++) {
      const dx = pts[i].x - lx;
      const dz = pts[i].z - lz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestI = i;
      }
    }
    const p = pts[bestI];
    return {
      name: c.name,
      s: round4(p.s),
      x: round4(p.x),
      y: round4(p.y),
      z: round4(p.z),
      radiusM: Math.round(1 / Math.max(0.002, Math.abs(p.curv))),
    };
  });

  // Load Ironport architecture plan early so we can place the start/finish line on the MOST ICONIC
  // downtown skyscraper canyon straight (towers flanking left, right, and dead ahead on frame 1!).
  const archPlan = JSON.parse(
    fs.readFileSync(path.join(regionDir, 'ironport_architecture_plan.json'), 'utf8'),
  ) as { towers: PersistentTowerEntry[] };

  const planLocal = archPlan.towers.map((t) => ({
    lx: t.x - ox,
    lz: t.z - oz,
    h: t.heightM,
  }));

  let bestStraightIdx = 0;
  let bestStraightScore = -1e9;
  for (let i = 0; i < n; i++) {
    let maxAheadCurv = 0;
    for (let k = -6; k <= 20; k++) {
      const c = Math.abs(pts[(i + k + n) % n].curv);
      if (c > maxAheadCurv) maxAheadCurv = c;
    }
    if (maxAheadCurv > 0.012) continue; // require clean drivable start straight
    const p = pts[i];
    const t = tangents[i];
    let canyonScore = 0;
    for (const tw of planLocal) {
      const dx = tw.lx - p.x;
      const dz = tw.lz - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 260 || d < 14) continue;
      const fwdDot = (dx * t.tx + dz * t.tz) / d;
      if (fwdDot > 0.25) {
        canyonScore += (tw.h / 60) * (d < 130 ? 2.6 : 1.0) * (0.4 + fwdDot);
      }
    }
    const score = canyonScore - maxAheadCurv * 600;
    if (score > bestStraightScore) {
      bestStraightScore = score;
      bestStraightIdx = i;
    }
  }
  if (bestStraightIdx > 0) {
    const rotated = [...pts.slice(bestStraightIdx), ...pts.slice(0, bestStraightIdx)];
    let acc = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        acc += Math.hypot(rotated[i].x - rotated[i - 1].x, rotated[i].z - rotated[i - 1].z);
      }
      rotated[i].s = acc;
      pts[i] = rotated[i];
    }
    totalLengthM = acc + Math.hypot(pts[0].x - pts[n - 1].x, pts[0].z - pts[n - 1].z);
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      const tx = dx / len;
      const tz = dz / len;
      tangents[i] = { tx, tz, nx: -tz, nz: tx };
    }
  }

  // Recompute corners after rotating s = 0 onto the main downtown straight
  for (let ci = 0; ci < corners.length; ci++) {
    const rawC = igc.corners[ci];
    const lx = rawC.x - ox;
    const lz = rawC.z - oz;
    let bestI = 0;
    let bestD2 = Infinity;
    for (let i = 0; i < n; i++) {
      const dx = pts[i].x - lx;
      const dz = pts[i].z - lz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestI = i;
      }
    }
    corners[ci].s = round4(pts[bestI].s);
    corners[ci].x = round4(pts[bestI].x);
    corners[ci].y = round4(pts[bestI].y);
    corners[ci].z = round4(pts[bestI].z);
  }

  const startIdx = 0;
  const startPose = {
    x: round4(pts[startIdx].x),
    y: round4(pts[startIdx].y),
    z: round4(pts[startIdx].z),
    yaw: round4(Math.atan2(tangents[startIdx].tx, tangents[startIdx].tz)),
  };

  // Helper: nearest circuit distance + elevation for terrain/tower/street blending
  const nearestOnCircuit = (lx: number, lz: number) => {
    let bestD2 = Infinity;
    let bestI = 0;
    for (let i = 0; i < n; i += 2) {
      const dx = pts[i].x - lx;
      const dz = pts[i].z - lz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestI = i;
      }
    }
    // Refine +/- 2 stations
    for (let k = -2; k <= 2; k++) {
      const idx = (bestI + k + n) % n;
      const dx = pts[idx].x - lx;
      const dz = pts[idx].z - lz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestI = idx;
      }
    }
    return { dist: Math.sqrt(bestD2), idx: bestI, pt: pts[bestI] };
  };

  // 2. Build 21 Frustum-Culled Urban Boulevard Road Chunks (13 cross-section columns matching course.ts heightField!)
  // Profile columns match createCourseHeightField breakpoints cleanly:
  // [-BARRIER_OFF, -(HALF_W+SHOULDER_W), -HALF_W, -(HALF_W-0.22), -HALF_W*0.48, -0.18, 0, 0.18, HALF_W*0.48, HALF_W-0.22, HALF_W, HALF_W+SHOULDER_W, BARRIER_OFF]
  const profile = [
    { lat: -BARRIER_OFF, dy: -0.20, col: [0.56, 0.57, 0.59] }, // Concrete sidewalk outer
    { lat: -(HALF_W + SHOULDER_W), dy: -0.08, col: [0.64, 0.65, 0.66] }, // Concrete sidewalk curb edge
    { lat: -HALF_W, dy: 0.002, col: [0.92, 0.92, 0.90] }, // Crisp white outer lane line
    { lat: -(HALF_W - 0.22), dy: 0.0, col: [0.24, 0.25, 0.28] }, // Urban asphalt outer lane
    { lat: -(HALF_W * 0.48), dy: 0.015, col: [0.20, 0.21, 0.24] }, // Rubbered racing groove
    { lat: -0.18, dy: 0.025, col: [0.93, 0.74, 0.20] }, // Downtown double-yellow stripe L
    { lat: 0.0, dy: 0.025, col: [0.24, 0.25, 0.28] }, // Center asphalt gap
    { lat: 0.18, dy: 0.025, col: [0.93, 0.74, 0.20] }, // Downtown double-yellow stripe R
    { lat: HALF_W * 0.48, dy: 0.015, col: [0.20, 0.21, 0.24] }, // Rubbered racing groove
    { lat: HALF_W - 0.22, dy: 0.0, col: [0.24, 0.25, 0.28] }, // Urban asphalt outer lane
    { lat: HALF_W, dy: 0.002, col: [0.92, 0.92, 0.90] }, // Crisp white outer lane line
    { lat: HALF_W + SHOULDER_W, dy: -0.08, col: [0.64, 0.65, 0.66] }, // Concrete sidewalk curb edge
    { lat: BARRIER_OFF, dy: -0.20, col: [0.56, 0.57, 0.59] }, // Concrete sidewalk outer
  ];
  const COLS = profile.length;
  const CHUNK_M = 200;
  const numChunks = Math.max(1, Math.ceil(totalLengthM / CHUNK_M));
  const roadChunks: Array<{ name: string; mb: MeshBuilder; sStart: number; sEnd: number }> = [];

  for (let c = 0; c < numChunks; c++) {
    const iStart = Math.floor((c * n) / numChunks);
    const iEnd = Math.floor(((c + 1) * n) / numChunks);
    const mb = new MeshBuilder();
    const sStart = pts[iStart].s;
    const sEnd = iEnd >= n ? totalLengthM : pts[iEnd].s;

    for (let step = iStart; step <= iEnd; step++) {
      const idx = step % n;
      const p = pts[idx];
      const t = tangents[idx];
      const sinB = Math.sin(p.bank);
      const sVal = step >= n ? totalLengthM : p.s;
      const isStartCheckered = sVal < 6.0 || sVal > totalLengthM - 2.0;

      for (let col = 0; col < COLS; col++) {
        const pr = profile[col];
        const clampedLat = Math.max(-(HALF_W + SHOULDER_W), Math.min(HALF_W + SHOULDER_W, pr.lat));
        const vx = p.x + t.nx * pr.lat;
        const vy = p.y + clampedLat * sinB + pr.dy;
        const vz = p.z + t.nz * pr.lat;
        let [r, g, b] = pr.col;
        // Start/finish checkered strip on asphalt
        if (isStartCheckered && col >= 3 && col <= 9) {
          const checker = ((Math.floor(sVal * 0.7) + col) & 1) === 0;
          r = checker ? 0.95 : 0.14;
          g = checker ? 0.95 : 0.14;
          b = checker ? 0.95 : 0.16;
        }
        const u = (pr.lat + BARRIER_OFF) / 8.0;
        const v = sVal / 8.0;
        mb.addVertex(vx, vy, vz, 0, 1, 0, r, g, b, u, v);
      }

      if (step > iStart) {
        const rowA = (step - iStart - 1) * COLS;
        const rowB = (step - iStart) * COLS;
        for (let col = 0; col < COLS - 1; col++) {
          mb.addQuad(rowA + col, rowA + col + 1, rowB + col, rowB + col + 1);
        }
      }
    }
    mb.computeSmoothNormals();
    roadChunks.push({ name: `ironport_road_${c}`, mb, sStart, sEnd });
  }

  // 3. Red/White FIA Street Circuit Kerbs at Corners
  const kerbsMb = new MeshBuilder();
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (Math.abs(p.curv) < 0.0055) continue;
    const nxt = pts[(i + 1) % n];
    const t0 = tangents[i];
    const t1 = tangents[(i + 1) % n];
    // Place kerb on apex inside (and exit outside)
    for (const side of [-1, 1]) {
      const innerLat = side * (HALF_W + 0.05);
      const outerLat = side * (HALF_W + 0.95);
      const stripe = Math.floor(p.s / 2.2) & 1;
      const cr = stripe ? 0.88 : 0.95;
      const cg = stripe ? 0.14 : 0.94;
      const cb = stripe ? 0.16 : 0.92;
      const y0In = p.y + innerLat * Math.sin(p.bank) + 0.018;
      const y0Out = p.y + outerLat * Math.sin(p.bank) + 0.065;
      const y1In = nxt.y + innerLat * Math.sin(nxt.bank) + 0.018;
      const y1Out = nxt.y + outerLat * Math.sin(nxt.bank) + 0.065;
      const a = kerbsMb.addVertex(p.x + t0.nx * innerLat, y0In, p.z + t0.nz * innerLat, 0, 1, 0, cr, cg, cb, 0, 0);
      const b = kerbsMb.addVertex(p.x + t0.nx * outerLat, y0Out, p.z + t0.nz * outerLat, 0, 1, 0, cr, cg, cb, 1, 0);
      const c = kerbsMb.addVertex(nxt.x + t1.nx * innerLat, y1In, nxt.z + t1.nz * innerLat, 0, 1, 0, cr, cg, cb, 0, 1);
      const d = kerbsMb.addVertex(nxt.x + t1.nx * outerLat, y1Out, nxt.z + t1.nz * outerLat, 0, 1, 0, cr, cg, cb, 1, 1);
      if (side > 0) kerbsMb.addQuad(a, b, c, d);
      else kerbsMb.addQuad(b, a, d, c);
    }
  }
  kerbsMb.computeSmoothNormals();

  // 4. FIA Street Circuit Concrete Safety Barriers (Jersey walls with Apex motorsport stripe!)
  const wallsMb = new MeshBuilder();
  const WALL_H = 1.05;
  const WALL_W = 0.42;
  for (const side of [-1, 1]) {
    const latIn = side * BARRIER_OFF;
    const latOut = side * (BARRIER_OFF + WALL_W);
    for (let i = 0; i < n; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % n];
      const t0 = tangents[i];
      const t1 = tangents[(i + 1) % n];
      const base0 = p0.y - 0.20;
      const base1 = p1.y - 0.20;
      const panel = Math.floor(p0.s / 18) % 6;
      const isAccent = panel === 0;
      const r = isAccent ? 0.16 : 0.72;
      const g = isAccent ? 0.70 : 0.74;
      const b = isAccent ? 0.84 : 0.77;

      const x0i = p0.x + t0.nx * latIn, z0i = p0.z + t0.nz * latIn;
      const x1i = p1.x + t1.nx * latIn, z1i = p1.z + t1.nz * latIn;
      const x0o = p0.x + t0.nx * latOut, z0o = p0.z + t0.nz * latOut;
      const x1o = p1.x + t1.nx * latOut, z1o = p1.z + t1.nz * latOut;
      const u0 = p0.s / 4.0, u1 = (i === n - 1 ? totalLengthM : p1.s) / 4.0;

      // Track-facing wall face
      const a = wallsMb.addVertex(x0i, base0, z0i, -t0.nx * side, 0, -t0.nz * side, r, g, b, u0, 0);
      const bV = wallsMb.addVertex(x0i, base0 + WALL_H, z0i, -t0.nx * side, 0, -t0.nz * side, r, g, b, u0, 1);
      const c = wallsMb.addVertex(x1i, base1, z1i, -t1.nx * side, 0, -t1.nz * side, r, g, b, u1, 0);
      const d = wallsMb.addVertex(x1i, base1 + WALL_H, z1i, -t1.nx * side, 0, -t1.nz * side, r, g, b, u1, 1);
      if (side > 0) wallsMb.addQuad(a, c, bV, d);
      else wallsMb.addQuad(c, a, d, bV);

      // Top cap
      const tA = wallsMb.addVertex(x0i, base0 + WALL_H, z0i, 0, 1, 0, 0.82, 0.83, 0.85, u0, 0);
      const tB = wallsMb.addVertex(x0o, base0 + WALL_H, z0o, 0, 1, 0, 0.82, 0.83, 0.85, u0, 0.3);
      const tC = wallsMb.addVertex(x1i, base1 + WALL_H, z1i, 0, 1, 0, 0.82, 0.83, 0.85, u1, 0);
      const tD = wallsMb.addVertex(x1o, base1 + WALL_H, z1o, 0, 1, 0, 0.82, 0.83, 0.85, u1, 0.3);
      if (side > 0) wallsMb.addQuad(tA, tB, tC, tD);
      else wallsMb.addQuad(tB, tA, tD, tC);
    }
  }

  // 5. Real Ironport Urban Terrain Deck & Riverfront (sampled directly from height2.u16!)
  const nearGroundMb = new MeshBuilder();
  const PAD = 520;
  const gMinX = minX - PAD, gMaxX = maxX + PAD;
  const gMinZ = minZ - PAD, gMaxZ = maxZ + PAD;
  const G_COLS = 96, G_ROWS = 96;
  for (let iz = 0; iz <= G_ROWS; iz++) {
    const fz = iz / G_ROWS;
    const lz = gMinZ + (gMaxZ - gMinZ) * fz;
    for (let ix = 0; ix <= G_COLS; ix++) {
      const fx = ix / G_COLS;
      const lx = gMinX + (gMaxX - gMinX) * fx;
      const rawY = sampleTerrainWorldY(lx + ox, lz + oz) - oy;
      const nr = nearestOnCircuit(lx, lz);
      // Keep terrain slightly below the paved circuit ribbon so it NEVER pokes through the road!
      let y = rawY;
      if (nr.dist < BARRIER_OFF + 18) {
        const blend = Math.max(0, Math.min(1, (nr.dist - (BARRIER_OFF + 2)) / 16));
        const roadUnderY = nr.pt.y - 0.34;
        y = roadUnderY * (1 - blend) + rawY * blend;
      }
      // Urban concrete/parkland color grading by elevation (riverfront grass vs downtown concrete blocks)
      const isWater = y < -1.1;
      const isShorePark = y >= -1.1 && y < 3.2;
      let r = 0.44, g = 0.45, b = 0.46; // Downtown city concrete block base
      if (isWater) {
        r = 0.14; g = 0.22; b = 0.28;
      } else if (isShorePark) {
        r = 0.34; g = 0.46; b = 0.28;
      }
      nearGroundMb.addVertex(lx, y, lz, 0, 1, 0, r, g, b, lx / 24, lz / 24);
    }
  }
  const stride = G_COLS + 1;
  for (let iz = 0; iz < G_ROWS; iz++) {
    for (let ix = 0; ix < G_COLS; ix++) {
      const a = iz * stride + ix;
      nearGroundMb.addQuad(a, a + 1, a + stride, a + stride + 1);
    }
  }
  nearGroundMb.computeSmoothNormals();

  // 6. Real Downtown Ironport Cross-Streets from city_streets.json (1 draw call!)
  const streetsMb = new MeshBuilder();
  const cityStreetsRaw = JSON.parse(
    fs.readFileSync(path.join(regionDir, 'city_streets.json'), 'utf8'),
  ) as Array<{ c: string; n?: string; p: number[][] }>;

  for (const st of cityStreetsRaw) {
    if (!Array.isArray(st.p) || st.p.length < 2) continue;
    const halfW = st.c === 'arterial' || st.c === 'ave' ? 6.5 : 4.6;
    for (let k = 0; k < st.p.length - 1; k++) {
      const ax = st.p[k][0] - ox, az = st.p[k][1] - oz;
      const bx = st.p[k + 1][0] - ox, bz = st.p[k + 1][1] - oz;
      const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
      if (mx < minX - 280 || mx > maxX + 280 || mz < minZ - 280 || mz > maxZ + 280) continue;
      // Skip segments directly overlapping the race track ribbon
      const nrA = nearestOnCircuit(ax, az);
      const nrB = nearestOnCircuit(bx, bz);
      if (nrA.dist < BARRIER_OFF + 4 && nrB.dist < BARRIER_OFF + 4) continue;
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 3) continue;
      const nx = (-dz / len) * halfW;
      const nz = (dx / len) * halfW;
      const ay = sampleTerrainWorldY(ax + ox, az + oz) - oy + 0.14;
      const by = sampleTerrainWorldY(bx + ox, bz + oz) - oy + 0.14;
      if (ay < -0.5 && by < -0.5) continue; // skip submerged points
      const v0 = streetsMb.addVertex(ax - nx, ay, az - nz, 0, 1, 0, 0.25, 0.26, 0.29, 0, 0);
      const v1 = streetsMb.addVertex(ax + nx, ay, az + nz, 0, 1, 0, 0.25, 0.26, 0.29, 1, 0);
      const v2 = streetsMb.addVertex(bx - nx, by, bz - nz, 0, 1, 0, 0.25, 0.26, 0.29, 0, len / 12);
      const v3 = streetsMb.addVertex(bx + nx, by, bz + nz, 0, 1, 0, 0.25, 0.26, 0.29, 1, len / 12);
      streetsMb.addQuad(v0, v1, v2, v3);
    }
  }

  // 7. Bake ~220 REAL Ironport Skyscrapers & Art Deco Cathedrals from ironport_architecture_plan.json!
  // (`archPlan` already loaded above for start-grid skyscraper canyon selection.)

  // Filter towers around Ironport Grand Circuit that stay cleanly outside the race road ribbon
  const validTowers: Array<{ entry: PersistentTowerEntry; localX: number; localZ: number; groundY: number; circuitDist: number }> = [];
  for (const t of archPlan.towers) {
    const lx = t.x - ox;
    const lz = t.z - oz;
    if (lx < minX - 380 || lx > maxX + 380 || lz < minZ - 380 || lz > maxZ + 380) continue;
    const nr = nearestOnCircuit(lx, lz);
    const halfFootprint = Math.hypot(t.w * 0.5, t.d * 0.5);
    if (nr.dist < BARRIER_OFF + halfFootprint + 2.5) continue; // never clip the street circuit!
    const gy = sampleTerrainWorldY(t.x, t.z) - oy;
    if (gy < -1.5) continue; // keep out of the Detroit River
    validTowers.push({ entry: t, localX: lx, localZ: lz, groundY: gy, circuitDist: nr.dist });
  }

  // Prioritize iconic front-row & tallest skyline skyscrapers (cap at 210 for crisp 72 Hz Quest 3S VR!)
  validTowers.sort((a, b) => {
    const scoreA = a.circuitDist - a.entry.heightM * 0.45;
    const scoreB = b.circuitDist - b.entry.heightM * 0.45;
    return scoreA - scoreB;
  });
  const chosenTowers = validTowers.slice(0, 210);

  // Split into front-row detailed towers (LOD 1) and outer skyline ring (LOD 2)
  const nearEntries: PersistentTowerEntry[] = [];
  const nearGroundYs: number[] = [];
  const farEntries: PersistentTowerEntry[] = [];
  const farGroundYs: number[] = [];
  for (const item of chosenTowers) {
    const shiftedEntry: PersistentTowerEntry = {
      ...item.entry,
      x: item.localX,
      z: item.localZ,
    };
    if (item.circuitDist <= 115 && nearEntries.length < 95) {
      nearEntries.push(shiftedEntry);
      nearGroundYs.push(item.groundY);
    } else {
      farEntries.push(shiftedEntry);
      farGroundYs.push(item.groundY);
    }
  }

  const nearWave = buildIronportTowerWave({
    entries: nearEntries,
    groundYs: nearGroundYs,
    partTier: 'low',
    lodProfile: 'low',
    lod: 1,
    cellSize: 1050,
    suffix: 'near',
    plinth: 10,
    fold: VR_MAT_FOLD,
  });

  const farWaveRaw = buildIronportTowerWave({
    entries: farEntries,
    groundYs: farGroundYs,
    partTier: 'low',
    lodProfile: 'low',
    lod: 2,
    cellSize: 4000,
    suffix: 'far',
    plinth: 10,
    fold: VR_MAT_FOLD,
  });

  // Merge farWave chunks that share the same material across quadrant sign boundaries into 1 chunk/material
  const farByMat = new Map<string, TowerChunkPayload[]>();
  for (const ch of farWaveRaw.chunks) {
    let arr = farByMat.get(ch.matId);
    if (!arr) {
      arr = [];
      farByMat.set(ch.matId, arr);
    }
    arr.push(ch);
  }
  const farMerged: TowerChunkPayload[] = [];
  for (const [matId, list] of farByMat) {
    if (list.length === 1) {
      farMerged.push(list[0]);
      continue;
    }
    let totalV = 0;
    let totalI = 0;
    for (const c of list) {
      totalV += c.positions.length / 3;
      totalI += c.indices.length;
    }
    const positions = new Float32Array(totalV * 3);
    const normals = new Float32Array(totalV * 3);
    const uvs = new Float32Array(totalV * 2);
    const indices = new Uint32Array(totalI);
    let vo = 0;
    let io = 0;
    let mnX = Infinity, mnY = Infinity, mnZ = Infinity;
    let mxX = -Infinity, mxY = -Infinity, mxZ = -Infinity;
    for (const c of list) {
      positions.set(c.positions, vo * 3);
      normals.set(c.normals, vo * 3);
      uvs.set(c.uvs, vo * 2);
      for (let j = 0; j < c.indices.length; j++) indices[io + j] = c.indices[j] + vo;
      for (let k = 0; k < c.positions.length; k += 3) {
        const px = c.positions[k], py = c.positions[k + 1], pz = c.positions[k + 2];
        if (px < mnX) mnX = px; if (px > mxX) mxX = px;
        if (py < mnY) mnY = py; if (py > mxY) mxY = py;
        if (pz < mnZ) mnZ = pz; if (pz > mxZ) mxZ = pz;
      }
      vo += c.positions.length / 3;
      io += c.indices.length;
    }
    const cx = (mnX + mxX) * 0.5;
    const cy = (mnY + mxY) * 0.5;
    const cz = (mnZ + mxZ) * 0.5;
    farMerged.push({
      key: `far|${matId}`,
      suffix: 'far',
      matId,
      positions,
      normals,
      uvs,
      indices,
      cx,
      cz,
      radius: Math.hypot(mxX - cx, mxY - cy, mxZ - cz),
      triangles: Math.round(totalI / 3),
    });
  }

  const allTowerChunks: TowerChunkPayload[] = [...nearWave.chunks, ...farMerged];

  // 8. Urban Boulevard Streetlights, Brake Boards & Riverfront Trees
  const streetlights: Array<[number, number, number, number]> = [];
  for (let i = 0; i < n; i += 8) {
    const p = pts[i];
    const t = tangents[i];
    const side = (i & 8) === 0 ? 1 : -1;
    const lat = side * (BARRIER_OFF + 1.4);
    const lx = p.x + t.nx * lat;
    const lz = p.z + t.nz * lat;
    const yaw = Math.atan2(-t.nx * side, -t.nz * side);
    streetlights.push([round4(lx), round4(p.y - 0.15), round4(lz), round4(yaw)]);
  }

  const brakeBoards: Array<{ meters: number; x: number; y: number; z: number; yaw: number }> = [];
  for (const c of corners) {
    if (c.radiusM > 140) continue;
    for (const meters of [150, 100, 50]) {
      let targetS = c.s - meters;
      if (targetS < 0) targetS += totalLengthM;
      let idx = 0;
      for (let i = 0; i < n; i++) {
        if (pts[i].s >= targetS) {
          idx = i;
          break;
        }
      }
      const p = pts[idx];
      const t = tangents[idx];
      const side = p.curv >= 0 ? -1 : 1;
      const lat = side * (BARRIER_OFF + 1.0);
      brakeBoards.push({
        meters,
        x: round4(p.x + t.nx * lat),
        y: round4(p.y + 0.1),
        z: round4(p.z + t.nz * lat),
        yaw: round4(Math.atan2(-t.tx, -t.tz)),
      });
    }
  }

  const trees: Array<[number, number, number, number, number]> = [];
  for (let i = 0; i < n; i += 5) {
    const p = pts[i];
    const t = tangents[i];
    for (const side of [-1, 1]) {
      const lat = side * (BARRIER_OFF + 5.2 + ((i * 7) % 6));
      const lx = p.x + t.nx * lat;
      const lz = p.z + t.nz * lat;
      const gy = sampleTerrainWorldY(lx + ox, lz + oz) - oy;
      if (gy < 0.2 || gy > 18) continue; // riverfront & mid-tier boulevard trees
      const nr = nearestOnCircuit(lx, lz);
      if (nr.dist < BARRIER_OFF + 3.8) continue;
      // Avoid planting inside a chosen tower footprint
      let inTower = false;
      for (const tw of chosenTowers) {
        if (Math.hypot(lx - tw.localX, lz - tw.localZ) < Math.max(tw.entry.w, tw.entry.d) * 0.65 + 3) {
          inTower = true;
          break;
        }
      }
      if (!inTower) {
        trees.push([round4(lx), round4(gy), round4(lz), round4((i * 1.7) % 6.28), round4(0.85 + ((i * 3) % 5) * 0.12)]);
      }
    }
  }

  // 9. Pack meshes.bin & towers.bin
  fs.mkdirSync(outDir, { recursive: true });

  const meshPacker = new BinaryPacker();
  const roadChunkDescs = roadChunks.map((rc) =>
    meshPacker.packMesh(rc.name, rc.mb, {
      sStart: round4(rc.sStart),
      sEnd: round4(rc.sEnd),
      bounds: rc.mb.bounds(),
    }),
  );
  const kerbsDesc = meshPacker.packMesh('ironport_kerbs', kerbsMb);
  const wallsDesc = meshPacker.packMesh('ironport_walls', wallsMb);
  const nearGroundDesc = meshPacker.packMesh('ironport_ground', nearGroundMb);
  const streetsDesc = meshPacker.packMesh('ironport_streets', streetsMb);
  const meshesBuf = meshPacker.concat();
  fs.writeFileSync(path.join(outDir, 'meshes.bin'), meshesBuf);

  const towerPacker = new BinaryPacker();
  const towerChunkDescs = allTowerChunks.map((tc) => ({
    key: tc.key,
    suffix: tc.suffix,
    matId: tc.matId,
    vertexCount: tc.positions.length / 3,
    triangleCount: tc.triangles,
    cx: round4(tc.cx),
    cz: round4(tc.cz),
    radius: round4(tc.radius),
    position: towerPacker.writeFloat32(tc.positions),
    normal: towerPacker.writeFloat32(tc.normals),
    uv: towerPacker.writeFloat32(tc.uvs),
    index: towerPacker.writeUint32(tc.indices),
  }));
  const towersBuf = towerPacker.concat();
  fs.writeFileSync(path.join(outDir, 'towers.bin'), towersBuf);

  // Detroit River / Great Lakes water surface elevation in local coordinates (world water = ~2.0 m)
  const localWaterY = round4(2.0 - oy);

  const manifest = {
    version: 2,
    id: 'ironport_grand_circuit',
    name: 'Ironport Grand Circuit',
    theme: 'ironport',
    closed: true,
    lengthM: round4(totalLengthM),
    halfWidthM: HALF_W,
    shoulderWidthM: SHOULDER_W,
    barrierOffsetM: BARRIER_OFF,
    originOffset: [round4(ox), round4(oy), round4(oz)],
    elevationRangeM: [round4(minY), round4(maxY)],
    boundsXZ: [round4(minX), round4(maxX), round4(minZ), round4(maxZ)],
    waterY: localWaterY,
    startPose,
    corners,
    spline: pts.map((p) => [
      round4(p.x),
      round4(p.y),
      round4(p.z),
      round4(p.bank),
      round4(p.s),
      round4(p.curv),
    ]),
    meshesFile: 'meshes.bin',
    meshesBytes: meshesBuf.byteLength,
    meshes: {
      roadChunks: roadChunkDescs,
      kerbs: kerbsDesc,
      walls: wallsDesc,
      nearGround: nearGroundDesc,
      distantHills: streetsDesc, // Downtown Ironport cross-streets mesh!
    },
    towersFile: 'towers.bin',
    towersBytes: towersBuf.byteLength,
    towerCount: chosenTowers.length,
    towerChunks: towerChunkDescs,
    props: {
      vines: [],
      trees,
      buildings: [],
      brakeBoards,
      streetlights,
    },
  };

  fs.writeFileSync(path.join(outDir, 'course.json'), JSON.stringify(manifest));

  const roadTris = roadChunkDescs.reduce((a, b) => a + b.triangleCount, 0);
  const towerTris = towerChunkDescs.reduce((a, b) => a + b.triangleCount, 0);
  console.log(
    JSON.stringify(
      {
        course: manifest.name,
        lengthM: manifest.lengthM,
        splinePoints: pts.length,
        corners: corners.length,
        roadChunks: roadChunkDescs.length,
        roadTris,
        kerbsTris: kerbsDesc.triangleCount,
        wallsTris: wallsDesc.triangleCount,
        groundTris: nearGroundDesc.triangleCount,
        streetsTris: streetsDesc.triangleCount,
        towersBuilt: chosenTowers.length,
        towerChunks: towerChunkDescs.length,
        towerTris,
        streetlights: streetlights.length,
        trees: trees.length,
        meshesKB: Math.round(meshesBuf.byteLength / 1024),
        towersKB: Math.round(towersBuf.byteLength / 1024),
      },
      null,
      2,
    ),
  );
}

main();

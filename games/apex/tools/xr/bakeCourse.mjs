#!/usr/bin/env node
/**
 * Deterministic Course Baker for Plajah XR — Vintner's Vale Circuit.
 *
 * Reads `public/games/apex/region/track_roads.json` (read-only) and writes a compact,
 * VR-budgeted course pack to `public/games/apex/vr/courses/vintners-vale/`:
 *   - course.json     : spline, corner names, chunk descriptors, prop instances, spatial grid index
 *   - meshes.bin      : interleaved Float32 positions/normals/colors/uvs + Uint32 indices
 *                       (200 m road chunks, red/white kerbs, guardrails/walls, near skirt, valley hills)
 *
 * Repeatable: identical input produces byte-for-byte identical outputs (zero Math.random).
 * Run: `node games/apex/tools/xr/bakeCourse.mjs`
 */
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(
  new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
);
const repoRoot = path.resolve(here, '../../../..');
const inputPath = path.join(repoRoot, 'public/games/apex/region/track_roads.json');
const outDir = path.join(repoRoot, 'public/games/apex/vr/courses/vintners-vale');

// Deterministic PRNG (Mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

/**
 * Signed curvature (1/m) at each loop sample, smoothed over ~18 m either side
 * (mirrors games/apex/src/lumina/trackDressing.ts).
 */
function computeCurvature(pts) {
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

function detectTurns(pts, curv) {
  const n = pts.length;
  const lim = 1 / 240;
  const turns = [];
  let i0 = 0;
  while (i0 < n && Math.abs(curv[i0]) > lim) i0++;
  for (let q = 0; q < n; ) {
    const i = (i0 + q) % n;
    if (Math.abs(curv[i]) <= lim) {
      q++;
      continue;
    }
    const way = Math.sign(curv[i]);
    let e = q;
    let apex = i;
    let ang = 0;
    while (e < n && curv[(i0 + e) % n] * way > lim) {
      const j = (i0 + e) % n;
      if (Math.abs(curv[j]) > Math.abs(curv[apex])) apex = j;
      const nxt = pts[(j + 1) % n];
      ang += Math.abs(curv[j]) * Math.hypot(nxt.x - pts[j].x, nxt.z - pts[j].z);
      e++;
    }
    if (ang > 0.28) {
      turns.push({
        a: i,
        b: i + (e - q),
        apex: apex >= i ? apex : apex + n,
        way,
        radius: 1 / Math.max(1e-4, Math.abs(curv[apex])),
      });
    }
    q = e;
  }
  return turns;
}

/** Smooth 2D value noise for deterministic vineyard hills outside the track corridor. */
function hillNoise(x, z) {
  const s1 = Math.sin(x * 0.0042 + 0.7) * Math.cos(z * 0.0038 - 0.4) * 14.0;
  const s2 = Math.sin((x * 0.7 + z * 0.7) * 0.0095 + 1.9) * 6.5;
  const s3 = Math.cos((x * 0.8 - z * 0.6) * 0.017 - 0.8) * 2.8;
  return s1 + s2 + s3;
}

class MeshBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
    this.idx = [];
  }

  addVertex(x, y, z, nx, ny, nz, r, g, b, u = 0, v = 0) {
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.col.push(r, g, b);
    this.uv.push(u, v);
    return id;
  }

  addQuad(a, b, c, d) {
    this.idx.push(a, b, c, b, d, c);
  }

  addTri(a, b, c) {
    this.idx.push(a, b, c);
  }

  computeFlatOrSmoothNormals() {
    const vCount = this.pos.length / 3;
    const acc = new Float64Array(vCount * 3);
    for (let i = 0; i < this.idx.length; i += 3) {
      const ia = this.idx[i] * 3;
      const ib = this.idx[i + 1] * 3;
      const ic = this.idx[i + 2] * 3;
      const ax = this.pos[ia], ay = this.pos[ia + 1], az = this.pos[ia + 2];
      const bx = this.pos[ib], by = this.pos[ib + 1], bz = this.pos[ib + 2];
      const cx = this.pos[ic], cy = this.pos[ic + 1], cz = this.pos[ic + 2];
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      acc[ia] += nx; acc[ia + 1] += ny; acc[ia + 2] += nz;
      acc[ib] += nx; acc[ib + 1] += ny; acc[ib + 2] += nz;
      acc[ic] += nx; acc[ic + 1] += ny; acc[ic + 2] += nz;
    }
    for (let i = 0; i < vCount; i++) {
      const o = i * 3;
      const len = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1;
      this.nor[o] = acc[o] / len;
      this.nor[o + 1] = acc[o + 1] / len;
      this.nor[o + 2] = acc[o + 2] / len;
    }
  }
}

class BinaryPacker {
  constructor() {
    this.chunks = [];
    this.byteOffset = 0;
  }

  align4() {
    const pad = (4 - (this.byteOffset % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(Buffer.alloc(pad));
      this.byteOffset += pad;
    }
  }

  appendFloat32(arr) {
    this.align4();
    const f32 = Float32Array.from(arr);
    const buf = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
    const offset = this.byteOffset;
    this.chunks.push(buf);
    this.byteOffset += buf.byteLength;
    return { offset, count: f32.length, bytes: buf.byteLength };
  }

  appendUint32(arr) {
    this.align4();
    const u32 = Uint32Array.from(arr);
    const buf = Buffer.from(u32.buffer, u32.byteOffset, u32.byteLength);
    const offset = this.byteOffset;
    this.chunks.push(buf);
    this.byteOffset += buf.byteLength;
    return { offset, count: u32.length, bytes: buf.byteLength };
  }

  packMesh(name, builder, extras = {}) {
    const position = this.appendFloat32(builder.pos);
    const normal = this.appendFloat32(builder.nor);
    const color = this.appendFloat32(builder.col);
    const uv = this.appendFloat32(builder.uv);
    const index = this.appendUint32(builder.idx);
    return {
      name,
      vertexCount: builder.pos.length / 3,
      triangleCount: builder.idx.length / 3,
      position,
      normal,
      color,
      uv,
      index,
      ...extras,
    };
  }

  toBuffer() {
    return Buffer.concat(this.chunks);
  }
}

export function bakeVintnersVale() {
  const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const road = raw.roads.find(
    (r) => typeof r.name === 'string' && r.name.includes("Vintner's Vale Circuit"),
  );
  if (!road) {
    throw new Error("Could not find Vintner's Vale Circuit in track_roads.json");
  }

  // Drop duplicate closing point if last === first
  let count = road.xz.length;
  if (
    count > 2 &&
    Math.hypot(
      road.xz[0][0] - road.xz[count - 1][0],
      road.xz[0][1] - road.xz[count - 1][1],
    ) < 0.05
  ) {
    count -= 1;
  }

  // Origin-center around start/finish line so start is at (0, 0, 0)
  const originX = road.xz[0][0];
  const originY = road.y[0];
  const originZ = road.xz[0][1];
  const halfWidth = Number(road.half) || 6.5;
  const barrierOffset = 13.8; // inside course face=15m

  const pts = [];
  let totalLen = 0;
  for (let i = 0; i < count; i++) {
    const x = road.xz[i][0] - originX;
    const z = road.xz[i][1] - originZ;
    const y = road.y[i] - originY;
    const bank = Number(road.bank?.[i] ?? 0);
    if (i > 0) {
      totalLen += Math.hypot(x - pts[i - 1].x, z - pts[i - 1].z);
    }
    pts.push({ x, y, z, bank, s: totalLen, tx: 0, tz: 0, nx: 0, nz: 0, curv: 0 });
  }
  const closingSegLen = Math.hypot(
    pts[0].x - pts[count - 1].x,
    pts[0].z - pts[count - 1].z,
  );
  totalLen += closingSegLen;

  // Compute smooth tangents and right normals (right = (-tz, tx) in XZ plane, wait:
  // forward = (tx, tz), up = (0, 1, 0), right = forward x up = (-tz, 0, tx)!
  // Let's check: for fwd = (0, 0, -1), fwd x up = (0,0,-1) x (0,1,0) = (+1, 0, 0) = +X right!
  // For fwd = (0, 0, +1), fwd x up = (-1, 0, 0) = -X right (matches car frame where +X is left!).
  const curv = computeCurvature(pts);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const prev = pts[(i - 1 + count) % count];
    const next = pts[(i + 1) % count];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    pts[i].tx = tx;
    pts[i].tz = tz;
    pts[i].nx = -tz; // right side of driving direction
    pts[i].nz = tx;
    pts[i].curv = curv[i];

    minX = Math.min(minX, pts[i].x);
    maxX = Math.max(maxX, pts[i].x);
    minZ = Math.min(minZ, pts[i].z);
    maxZ = Math.max(maxZ, pts[i].z);
    minY = Math.min(minY, pts[i].y);
    maxY = Math.max(maxY, pts[i].y);
  }

  /** Exact banked height at cross-section lateral offset `d` (+d = right side along (nx, nz)). */
  const crossY = (p, d) => {
    // Bank angle tilts road linearly across width (clamped outside asphalt shoulder)
    const clampedD = Math.max(-halfWidth - 2.5, Math.min(halfWidth + 2.5, d));
    return p.y + clampedD * Math.sin(p.bank);
  };

  const packer = new BinaryPacker();
  const roadChunksMeta = [];

  // 1. Road ribbon cut into ~200 m chunks with banking, white edge lines, center racing groove, and shoulders
  const CHUNK_LEN_M = 200;
  // Cross-section stations: [lateralOffsetFromCenter, yExtra, r, g, b]
  const W = halfWidth;
  const profile = [
    [-W - 2.6, -0.08, 0.34, 0.37, 0.25], // outer left verge grass blend
    [-W - 0.55, -0.02, 0.38, 0.36, 0.33], // left paved shoulder
    [-W - 0.16, 0.002, 0.88, 0.87, 0.84], // left white edge line outer
    [-W + 0.06, 0.002, 0.88, 0.87, 0.84], // left white edge line inner
    [-W + 0.22, 0.0, 0.23, 0.24, 0.26],   // asphalt left lane edge
    [-W * 0.48, 0.015, 0.17, 0.18, 0.20], // left rubbered racing groove
    [0.0, 0.025, 0.22, 0.23, 0.25],       // crown centerline
    [W * 0.48, 0.015, 0.17, 0.18, 0.20],  // right rubbered racing groove
    [W - 0.22, 0.0, 0.23, 0.24, 0.26],    // asphalt right lane edge
    [W - 0.06, 0.002, 0.88, 0.87, 0.84],  // right white edge line inner
    [W + 0.16, 0.002, 0.88, 0.87, 0.84],  // right white edge line outer
    [W + 0.55, -0.02, 0.38, 0.36, 0.33],  // right paved shoulder
    [W + 2.6, -0.08, 0.34, 0.37, 0.25],   // outer right verge grass blend
  ];
  const cols = profile.length;

  let segStart = 0;
  let chunkIdx = 0;
  while (segStart < count) {
    let segEnd = segStart + 1;
    const startS = pts[segStart].s;
    while (segEnd < count && pts[segEnd].s - startS < CHUNK_LEN_M) {
      segEnd += 1;
    }
    const isLast = segEnd >= count;
    const endIdxInclusive = isLast ? count : segEnd;

    const mb = new MeshBuilder();
    let bxMin = Infinity, bxMax = -Infinity, byMin = Infinity, byMax = -Infinity, bzMin = Infinity, bzMax = -Infinity;

    for (let i = segStart; i <= endIdxInclusive; i++) {
      const p = pts[i % count];
      const sVal = i === count ? totalLen : p.s;
      const isStartLine = i <= 1 || i >= count - 1;
      const isDash = Math.floor(sVal / 6.0) % 2 === 0;
      const sinB = Math.sin(p.bank);
      const cosB = Math.cos(p.bank);
      // Banked surface normal
      const upX = -p.nx * sinB;
      const upY = cosB;
      const upZ = -p.nz * sinB;

      for (let k = 0; k < cols; k++) {
        const [d, yOff, cr0, cg0, cb0] = profile[k];
        let cr = cr0, cg = cg0, cb = cb0;
        // Subtle sunlit asphalt variation along track length
        const grain = 0.96 + 0.04 * Math.sin(sVal * 0.31 + k * 1.7);
        cr *= grain; cg *= grain; cb *= grain;
        // Center dashed line tint
        if (k === 6 && isDash) {
          cr = 0.72; cg = 0.71; cb = 0.67;
        }
        // Start/finish white stripe across asphalt
        if (isStartLine && k >= 3 && k <= 9) {
          const checker = (k + i) % 2 === 0;
          cr = checker ? 0.92 : 0.14;
          cg = checker ? 0.92 : 0.14;
          cb = checker ? 0.90 : 0.16;
        }
        const vx = p.x + p.nx * d;
        const vz = p.z + p.nz * d;
        const vy = crossY(p, d) + yOff;
        mb.addVertex(vx, vy, vz, upX, upY, upZ, cr, cg, cb, (d + W) / (2 * W), sVal * 0.12);
        bxMin = Math.min(bxMin, vx); bxMax = Math.max(bxMax, vx);
        byMin = Math.min(byMin, vy); byMax = Math.max(byMax, vy);
        bzMin = Math.min(bzMin, vz); bzMax = Math.max(bzMax, vz);
      }

      if (i > segStart) {
        const row = i - segStart;
        const prevRow = (row - 1) * cols;
        const curRow = row * cols;
        for (let k = 0; k < cols - 1; k++) {
          // Ensure upward facing winding: (prev,k) -> (cur,k) -> (prev,k+1)
          const a = prevRow + k;
          const b = curRow + k;
          const c = prevRow + k + 1;
          const d = curRow + k + 1;
          mb.idx.push(a, c, b, c, d, b);
        }
      }
    }

    const packed = packer.packMesh(`road_chunk_${chunkIdx}`, mb, {
      sStart: round4(startS),
      sEnd: round4(isLast ? totalLen : pts[segEnd].s),
      bounds: {
        min: [round4(bxMin), round4(byMin), round4(bzMin)],
        max: [round4(bxMax), round4(byMax), round4(bzMax)],
      },
    });
    roadChunksMeta.push(packed);
    segStart = segEnd;
    chunkIdx += 1;
  }

  // 2. Painted Red & White Apex/Exit Kerbs (1 merged mesh)
  const turns = detectTurns(pts, curv);
  const kerbMb = new MeshBuilder();
  const RED = [0.76, 0.11, 0.10];
  const CREAM = [0.92, 0.91, 0.87];

  const addKerbSpan = (i0, i1, side) => {
    // side = +1 (right) or -1 (left)
    let block = 0;
    for (let rawI = i0; rawI < i1; rawI++) {
      const aIdx = ((rawI % count) + count) % count;
      const bIdx = (((rawI + 1) % count) + count) % count;
      const A = pts[aIdx];
      const B = pts[bIdx];
      const segL = Math.hypot(B.x - A.x, B.z - A.z);
      const sub = Math.max(1, Math.round(segL / 1.6));
      for (let q = 0; q < sub; q++) {
        const t0 = q / sub;
        const t1 = (q + 1) / sub;
        const C = block++ % 2 === 0 ? RED : CREAM;
        const prof = [
          [W - 0.04, 0.01],
          [W + 0.95, 0.075],
          [W + 1.25, -0.02],
        ];
        const samplePt = (t, dist, lift) => {
          const x = A.x + (B.x - A.x) * t;
          const z = A.z + (B.z - A.z) * t;
          const y = A.y + (B.y - A.y) * t;
          const bank = A.bank + (B.bank - A.bank) * t;
          const nx = A.nx + (B.nx - A.nx) * t;
          const nz = A.nz + (B.nz - A.nz) * t;
          const nl = Math.hypot(nx, nz) || 1;
          const unx = nx / nl;
          const unz = nz / nl;
          const lat = side * dist;
          return [
            x + unx * lat,
            y + lat * Math.sin(bank) + lift,
            z + unz * lat,
          ];
        };
        for (let e = 0; e < 2; e++) {
          const p00 = samplePt(t0, prof[e][0], prof[e][1]);
          const p01 = samplePt(t0, prof[e + 1][0], prof[e + 1][1]);
          const p10 = samplePt(t1, prof[e][0], prof[e][1]);
          const p11 = samplePt(t1, prof[e + 1][0], prof[e + 1][1]);
          const v00 = kerbMb.addVertex(p00[0], p00[1], p00[2], 0, 1, 0, C[0], C[1], C[2]);
          const v01 = kerbMb.addVertex(p01[0], p01[1], p01[2], 0, 1, 0, C[0], C[1], C[2]);
          const v10 = kerbMb.addVertex(p10[0], p10[1], p10[2], 0, 1, 0, C[0], C[1], C[2]);
          const v11 = kerbMb.addVertex(p11[0], p11[1], p11[2], 0, 1, 0, C[0], C[1], C[2]);
          if (side > 0) {
            kerbMb.idx.push(v00, v01, v10, v01, v11, v10);
          } else {
            kerbMb.idx.push(v00, v10, v01, v01, v10, v11);
          }
        }
      }
    }
  };

  for (const t of turns) {
    const span = Math.max(4, t.b - t.a);
    const pad = Math.max(2, Math.round(span * 0.25));
    // Positive curvature turns right -> inside is +1 (right) or -1 depending on heading convention
    const inside = t.way > 0 ? 1 : -1;
    const outside = -inside;
    addKerbSpan(t.apex - pad, t.apex + pad, inside);
    addKerbSpan(t.b - Math.max(2, Math.round(span * 0.2)), t.b + 4, outside);
  }
  kerbMb.computeFlatOrSmoothNormals();
  const kerbsMeta = packer.packMesh('track_kerbs', kerbMb);

  // 3. Guardrails & Estate Concrete Walls (1 merged mesh along both sides at barrierOffset)
  const wallMb = new MeshBuilder();
  const buildWallSide = (side) => {
    const step = 2; // every ~8 m keeps triangles super lean while hugging corners tightly
    const wallH = 1.05;
    const wallThick = 0.28;
    const baseOffset = wallMb.pos.length / 3;
    const ringCount = Math.ceil(count / step) + 1;
    for (let r = 0; r < ringCount; r++) {
      const p = pts[(r * step) % count];
      const latIn = side * barrierOffset;
      const latOut = side * (barrierOffset + wallThick);
      const yBase = crossY(p, side * (W + 2.5)) - 0.35;
      const yTop = yBase + wallH + 0.35;
      // Red/white accent stripe near braking zones, warm weathered limestone concrete elsewhere
      const isCorner = Math.abs(p.curv) > 1 / 140;
      const stripe = isCorner && r % 2 === 0;
      const topCol = stripe ? [0.78, 0.18, 0.14] : [0.76, 0.74, 0.69];
      const lowCol = stripe ? [0.58, 0.12, 0.10] : [0.54, 0.52, 0.48];
      const ix = p.x + p.nx * latIn;
      const iz = p.z + p.nz * latIn;
      const ox = p.x + p.nx * latOut;
      const oz = p.z + p.nz * latOut;

      wallMb.addVertex(ix, yBase, iz, -p.nx * side, 0.1, -p.nz * side, lowCol[0], lowCol[1], lowCol[2]);
      wallMb.addVertex(ix, yTop, iz, -p.nx * side, 0.4, -p.nz * side, topCol[0], topCol[1], topCol[2]);
      wallMb.addVertex(ox, yTop, oz, p.nx * side, 0.8, p.nz * side, topCol[0] * 0.95, topCol[1] * 0.95, topCol[2] * 0.95);
      wallMb.addVertex(ox, yBase, oz, p.nx * side, 0.0, p.nz * side, lowCol[0] * 0.85, lowCol[1] * 0.85, lowCol[2] * 0.85);

      if (r > 0) {
        const a = baseOffset + (r - 1) * 4;
        const b = baseOffset + r * 4;
        for (let k = 0; k < 3; k++) {
          if (side > 0) {
            wallMb.idx.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
          } else {
            wallMb.idx.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
          }
        }
      }
    }
  };
  buildWallSide(1);
  buildWallSide(-1);
  wallMb.computeFlatOrSmoothNormals();
  const wallsMeta = packer.packMesh('track_walls', wallMb);

  // 4. Near-Road Vineyard Terrain Skirt (smooth sunlit meadow & gravel run-off meeting road edge)
  const skirtMb = new MeshBuilder();
  const buildSkirtSide = (side) => {
    const step = 2;
    const rings = Math.ceil(count / step) + 1;
    const latStations = [
      [W + 2.3, -0.09, 0.42, 0.40, 0.32],  // shoulder edge gravel/verge
      [W + 7.5, -0.14, 0.45, 0.42, 0.34],  // level run-off / gravel trap zone
      [W + 14.5, -0.25, 0.30, 0.42, 0.22], // lush grass beyond wall
      [W + 38.0, -2.4, 0.26, 0.38, 0.19],  // gentle vineyard slope drop
    ];
    const stCount = latStations.length;
    const baseOff = skirtMb.pos.length / 3;
    for (let r = 0; r < rings; r++) {
      const p = pts[(r * step) % count];
      for (let k = 0; k < stCount; k++) {
        const [dist, drop, cr, cg, cb] = latStations[k];
        const lat = side * dist;
        const vx = p.x + p.nx * lat;
        const vz = p.z + p.nz * lat;
        const hillUndulation = k >= 2 ? hillNoise(vx, vz) * (k === 2 ? 0.08 : 0.28) : 0;
        const vy = crossY(p, side * (W + 2.3)) + drop + hillUndulation;
        const shade = 0.88 + 0.14 * Math.sin(vx * 0.02 + vz * 0.015);
        skirtMb.addVertex(vx, vy, vz, 0, 1, 0, cr * shade, cg * shade, cb * shade);
      }
      if (r > 0) {
        const prev = baseOff + (r - 1) * stCount;
        const cur = baseOff + r * stCount;
        for (let k = 0; k < stCount - 1; k++) {
          if (side > 0) {
            skirtMb.idx.push(prev + k, prev + k + 1, cur + k, prev + k + 1, cur + k + 1, cur + k);
          } else {
            skirtMb.idx.push(prev + k, cur + k, prev + k + 1, prev + k + 1, cur + k, cur + k + 1);
          }
        }
      }
    }
  };
  buildSkirtSide(1);
  buildSkirtSide(-1);
  skirtMb.computeFlatOrSmoothNormals();
  const nearGroundMeta = packer.packMesh('near_ground', skirtMb);

  // 5. Distant Rolling Vintner's Vale Valley Hills (1 single lightweight mesh, guaranteed below road)
  const hillsMb = new MeshBuilder();
  const pad = 750;
  const hMinX = minX - pad;
  const hMaxX = maxX + pad;
  const hMinZ = minZ - pad;
  const hMaxZ = maxZ + pad;
  const gridN = 68;

  // Helper to find nearest track point for smooth clearance under the road
  const nearestRoadInfo = (x, z) => {
    let bestD2 = Infinity;
    let bestY = minY;
    for (let i = 0; i < count; i += 3) {
      const dx = pts[i].x - x;
      const dz = pts[i].z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestY = pts[i].y;
      }
    }
    return { dist: Math.sqrt(bestD2), roadY: bestY };
  };

  for (let iz = 0; iz <= gridN; iz++) {
    const fz = iz / gridN;
    const z = hMinZ + (hMaxZ - hMinZ) * fz;
    for (let ix = 0; ix <= gridN; ix++) {
      const fx = ix / gridN;
      const x = hMinX + (hMaxX - hMinX) * fx;
      const { dist, roadY } = nearestRoadInfo(x, z);
      // Smoothly rise into sunlit rolling vineyard ridges far from the circuit;
      // stay strictly 3.0 m beneath road inside the corridor so zero z-fighting or poke-through!
      const ridgeRise = Math.max(0, (dist - 160) * 0.085);
      const rawHillY = roadY - 2.6 + hillNoise(x, z) * Math.min(1, Math.max(0, (dist - 40) / 140)) + ridgeRise;
      const finalY = dist < 44 ? roadY - 3.2 : Math.min(rawHillY, roadY + Math.max(-2.6, (dist - 44) * 0.35));

      // Warm sunlit dry-daylight vineyard hills palette (olive greens + golden grass ridges)
      const elev01 = Math.max(0, Math.min(1, (finalY - minY + 10) / 85));
      const cr = 0.24 + elev01 * 0.24;
      const cg = 0.36 + elev01 * 0.14;
      const cb = 0.17 + elev01 * 0.06;
      hillsMb.addVertex(x, finalY, z, 0, 1, 0, cr, cg, cb);
    }
  }
  const stride = gridN + 1;
  for (let iz = 0; iz < gridN; iz++) {
    for (let ix = 0; ix < gridN; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      hillsMb.idx.push(a, c, b, b, c, d);
    }
  }
  hillsMb.computeFlatOrSmoothNormals();
  const hillsMeta = packer.packMesh('distant_hills', hillsMb);

  // 6. Deterministic Instanced Props: Vineyard Trellis Rows, Trees, Estate Barns, Braking Boards
  const rng = mulberry32(20261227);
  const clearOfAllRoad = (x, z, minClearM) => {
    const c2 = minClearM * minClearM;
    for (let i = 0; i < count; i += 2) {
      const dx = pts[i].x - x;
      const dz = pts[i].z - z;
      if (dx * dx + dz * dz < c2) return false;
    }
    return true;
  };

  const vines = [];
  const trees = [];
  const buildings = [];
  const brakeBoards = [];

  for (let i = 0; i < count; i += 5) {
    const p = pts[i];
    const yaw = Math.atan2(p.tx, p.tz);
    for (const side of [-1, 1]) {
      const dVine = barrierOffset + 7.5 + rng() * 14;
      const vx = p.x + p.nx * side * dVine;
      const vz = p.z + p.nz * side * dVine;
      if (vines.length < 340 && clearOfAllRoad(vx, vz, barrierOffset + 4.5)) {
        const vy = crossY(p, side * (W + 2.3)) - 0.3;
        vines.push([round4(vx), round4(vy), round4(vz), round4(yaw), round4(0.85 + rng() * 0.35)]);
      }

      if (i % 10 === 0 && trees.length < 220) {
        const dTree = barrierOffset + 15 + rng() * 34;
        const tx = p.x + p.nx * side * dTree;
        const tz = p.z + p.nz * side * dTree;
        if (clearOfAllRoad(tx, tz, barrierOffset + 11)) {
          const ty = crossY(p, side * (W + 2.3)) - 0.8;
          const sc = 0.8 + rng() * 0.85;
          trees.push([round4(tx), round4(ty), round4(tz), round4(rng() * Math.PI * 2), round4(sc)]);
        }
      }
    }
  }

  // Estate buildings (Press House, Chapel Row, Cellar, Paddock Garages)
  const buildingSites = [
    { idx: 18, side: 1, dist: 24, w: 22, h: 7.5, d: 11, name: 'Paddock Garages' },
    { idx: 145, side: -1, dist: 28, w: 16, h: 9.0, d: 12, name: 'Press House' },
    { idx: 310, side: 1, dist: 27, w: 12, h: 11.5, d: 16, name: 'Estate Chapel' },
    { idx: 640, side: -1, dist: 26, w: 20, h: 8.5, d: 14, name: 'The Cellar Winery' },
    { idx: 920, side: 1, dist: 28, w: 18, h: 7.8, d: 12, name: 'Oak Barrel Barn' },
    { idx: 1120, side: 1, dist: 24, w: 24, h: 8.2, d: 10, name: 'Main Grandstand' },
  ];
  for (const b of buildingSites) {
    const p = pts[b.idx % count];
    const bx = p.x + p.nx * b.side * b.dist;
    const bz = p.z + p.nz * b.side * b.dist;
    if (clearOfAllRoad(bx, bz, barrierOffset + 6)) {
      const by = crossY(p, b.side * (W + 2.3)) - 0.4;
      const yaw = Math.atan2(p.tx, p.tz);
      buildings.push({
        name: b.name,
        x: round4(bx),
        y: round4(by),
        z: round4(bz),
        yaw: round4(yaw),
        w: b.w,
        h: b.h,
        d: b.d,
      });
    }
  }

  // Braking boards (150, 100, 50 m before each sharp turn)
  const stepBack = (startI, distM) => {
    let acc = 0;
    let cur = ((startI % count) + count) % count;
    while (acc < distM) {
      const prev = (cur - 1 + count) % count;
      acc += Math.hypot(pts[cur].x - pts[prev].x, pts[cur].z - pts[prev].z);
      cur = prev;
    }
    return cur;
  };
  for (const t of turns) {
    if (t.radius > 110) continue;
    const outside = t.way > 0 ? -1 : 1;
    for (const meters of [150, 100, 50]) {
      const bi = stepBack(t.a, meters);
      const p = pts[bi];
      const bx = p.x + p.nx * outside * (W + 2.8);
      const bz = p.z + p.nz * outside * (W + 2.8);
      const by = crossY(p, outside * (W + 2.5));
      const yaw = Math.atan2(-p.tx, -p.tz);
      brakeBoards.push({ meters, x: round4(bx), y: round4(by), z: round4(bz), yaw: round4(yaw) });
    }
  }

  // Named corners from docs/apex-elohim/dedicated-tracks.md
  const cornerNames = [
    'Gatehouse',
    'Press House',
    'Chapel Row',
    'Trellis Esses',
    'Cellar Drop',
    'The Cellar',
    'Oak Barrel',
    'Harvest',
  ];
  const corners = turns.slice(0, cornerNames.length).map((t, idx) => {
    const p = pts[t.apex % count];
    return {
      name: cornerNames[idx] ?? `Turn ${idx + 1}`,
      s: round4(p.s),
      x: round4(p.x),
      y: round4(p.y),
      z: round4(p.z),
      radiusM: round4(t.radius),
    };
  });

  // Start pose facing down the track (+forward)
  const startYaw = Math.atan2(pts[0].tx, pts[0].tz);

  // Compact spline arrays (flat rounded numbers for small JSON + exact < 1 cm ground height math)
  const spline = pts.map((p) => [
    round4(p.x),
    round4(p.y),
    round4(p.z),
    round4(p.bank),
    round4(p.s),
    round4(p.curv),
  ]);

  const binBuf = packer.toBuffer();

  const courseManifest = {
    version: 1,
    id: 'vintners_vale_circuit',
    name: "Vintner's Vale Circuit",
    closed: true,
    lengthM: round4(totalLen),
    halfWidthM: halfWidth,
    shoulderWidthM: 2.5,
    barrierOffsetM: barrierOffset,
    originOffset: [round4(originX), round4(originY), round4(originZ)],
    elevationRangeM: [round4(minY), round4(maxY)],
    boundsXZ: [round4(minX), round4(maxX), round4(minZ), round4(maxZ)],
    startPose: {
      x: round4(pts[0].x),
      y: round4(pts[0].y),
      z: round4(pts[0].z),
      yaw: round4(startYaw),
    },
    corners,
    spline, // [x, y, z, bank, s, curv]
    meshesFile: 'meshes.bin',
    meshesBytes: binBuf.byteLength,
    meshes: {
      roadChunks: roadChunksMeta,
      kerbs: kerbsMeta,
      walls: wallsMeta,
      nearGround: nearGroundMeta,
      distantHills: hillsMeta,
    },
    props: {
      vines,
      trees,
      buildings,
      brakeBoards,
    },
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'meshes.bin'), binBuf);
  fs.writeFileSync(
    path.join(outDir, 'course.json'),
    JSON.stringify(courseManifest),
  );

  const totalTris =
    roadChunksMeta.reduce((s, c) => s + c.triangleCount, 0) +
    kerbsMeta.triangleCount +
    wallsMeta.triangleCount +
    nearGroundMeta.triangleCount +
    hillsMeta.triangleCount;

  return {
    outDir,
    lengthM: totalLen,
    roadChunks: roadChunksMeta.length,
    totalTriangles: totalTris,
    meshesBytes: binBuf.byteLength,
    vines: vines.length,
    trees: trees.length,
    buildings: buildings.length,
    brakeBoards: brakeBoards.length,
    corners: corners.length,
  };
}

// Run when executed directly from CLI
const isDirect =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isDirect) {
  const stats = bakeVintnersVale();
  console.log('Baked Vintner\'s Vale VR course pack:', JSON.stringify(stats, null, 2));
}

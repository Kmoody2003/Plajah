import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
} from 'three/webgpu';
import type { Texture } from 'three/webgpu';
import type { CarRig } from '../car';
import type { SurfaceType } from '../world';

export interface BakedBufferSlice {
  offset: number;
  count: number;
  bytes: number;
}

export interface BakedMeshDesc {
  name: string;
  vertexCount: number;
  triangleCount: number;
  position: BakedBufferSlice;
  normal: BakedBufferSlice;
  color: BakedBufferSlice;
  uv: BakedBufferSlice;
  index: BakedBufferSlice;
  sStart?: number;
  sEnd?: number;
  bounds?: { min: [number, number, number]; max: [number, number, number] };
}

export interface BakedTowerChunkDesc {
  key: string;
  suffix: string;
  matId: string;
  vertexCount: number;
  triangleCount: number;
  cx: number;
  cz: number;
  radius: number;
  position: BakedBufferSlice;
  normal: BakedBufferSlice;
  uv: BakedBufferSlice;
  index: BakedBufferSlice;
}

export interface BakedCourseManifest {
  version: number;
  id: string;
  name: string;
  theme?: 'ironport' | 'vineyard';
  closed: boolean;
  lengthM: number;
  halfWidthM: number;
  shoulderWidthM: number;
  barrierOffsetM: number;
  originOffset: [number, number, number];
  elevationRangeM: [number, number];
  boundsXZ: [number, number, number, number];
  waterY?: number;
  startPose: { x: number; y: number; z: number; yaw: number };
  corners: Array<{
    name: string;
    s: number;
    x: number;
    y: number;
    z: number;
    radiusM: number;
  }>;
  /** Each entry: [x, y, z, bank, s, curv] */
  spline: Array<[number, number, number, number, number, number]>;
  meshesFile: string;
  meshesBytes: number;
  meshes: {
    roadChunks: BakedMeshDesc[];
    kerbs: BakedMeshDesc;
    walls: BakedMeshDesc;
    nearGround: BakedMeshDesc;
    distantHills: BakedMeshDesc;
  };
  towersFile?: string;
  towersBytes?: number;
  towerCount?: number;
  towerChunks?: BakedTowerChunkDesc[];
  props: {
    vines: Array<[number, number, number, number, number]>;
    trees: Array<[number, number, number, number, number]>;
    buildings: Array<{
      name: string;
      x: number;
      y: number;
      z: number;
      yaw: number;
      w: number;
      h: number;
      d: number;
    }>;
    brakeBoards: Array<{
      meters: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
    }>;
    streetlights?: Array<[number, number, number, number]>;
  };
}

export interface GroundSample {
  /** Exact surface height matching baked road ribbon within < 1 cm. */
  y: number;
  surface: SurfaceType;
  bank: number;
  /** Signed lateral distance from road centerline (+ = right side). */
  lateralM: number;
  /** Distance along the closed loop in [0, lengthM). */
  trackS: number;
  /** Signed curvature (1/m) at this track station. */
  curvature: number;
  /** Peak absolute curvature in the next 95 m (used for hands-only auto-throttle corner easing). */
  lookaheadMaxCurv: number;
  /** Unit forward tangent (tx, tz) and right normal (nx, nz). */
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  /** Distance from road center to outer barrier wall. */
  barrierOffsetM: number;
}

interface SplineSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  dx: number;
  dz: number;
  lenSq: number;
  len: number;
  bankA: number;
  bankB: number;
  sA: number;
  sB: number;
  curvA: number;
  curvB: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
}

export interface CourseHeightField {
  readonly lengthM: number;
  readonly halfWidthM: number;
  readonly barrierOffsetM: number;
  readonly startPose: { x: number; y: number; z: number; yaw: number };
  readonly corners: BakedCourseManifest['corners'];
  readonly routePts: ReadonlyArray<{ x: number; z: number }>;
  sample: (x: number, z: number) => GroundSample;
  heightAt: (x: number, z: number) => number;
  surfaceAt: (x: number, z: number) => SurfaceType;
  nearestCornerName: (trackS: number) => string;
}

/**
 * Pure O(1)-spatial-hashed height & surface evaluator matching the baked road ribbon
 * vertices to < 0.005 m (< 1 cm gate, docs/PLAJAH_XR.md Section 5.3 & 7).
 */
export function createCourseHeightField(
  manifest: Pick<
    BakedCourseManifest,
    'lengthM' | 'halfWidthM' | 'shoulderWidthM' | 'barrierOffsetM' | 'startPose' | 'corners' | 'spline'
  >,
): CourseHeightField {
  const pts = manifest.spline;
  const n = pts.length;
  const halfW = manifest.halfWidthM;
  const shoulderW = manifest.shoulderWidthM;
  const barrierOff = manifest.barrierOffsetM;
  const segments: SplineSegment[] = new Array(n);

  // Build smoothed per-vertex right normals matching bakeCourse.mjs identically
  const vNx = new Float64Array(n);
  const vNz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    const dx = next[0] - prev[0];
    const dz = next[2] - prev[2];
    const l = Math.hypot(dx, dz) || 1;
    vNx[i] = -dz / l;
    vNz[i] = dx / l;
  }

  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const lenSq = dx * dx + dz * dz || 1e-6;
    const len = Math.sqrt(lenSq);
    const tx = dx / len;
    const tz = dz / len;
    segments[i] = {
      ax: a[0],
      ay: a[1],
      az: a[2],
      bx: b[0],
      by: b[1],
      bz: b[2],
      dx,
      dz,
      lenSq,
      len,
      bankA: a[3],
      bankB: b[3],
      sA: a[4],
      sB: i === n - 1 ? manifest.lengthM : b[4],
      curvA: a[5],
      curvB: b[5],
      tx,
      tz,
      nx: -tz,
      nz: tx,
    };
  }

  // 2D spatial hash grid (cell size 28 m) for O(1) nearest-segment lookup
  const CELL_M = 28;
  const cells = new Map<string, number[]>();
  const cellKey = (cx: number, cz: number) => `${cx},${cz}`;

  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    const minCx = Math.floor((Math.min(seg.ax, seg.bx) - barrierOff - 6) / CELL_M);
    const maxCx = Math.floor((Math.max(seg.ax, seg.bx) + barrierOff + 6) / CELL_M);
    const minCz = Math.floor((Math.min(seg.az, seg.bz) - barrierOff - 6) / CELL_M);
    const maxCz = Math.floor((Math.max(seg.az, seg.bz) + barrierOff + 6) / CELL_M);
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const k = cellKey(cx, cz);
        let list = cells.get(k);
        if (!list) {
          list = [];
          cells.set(k, list);
        }
        list.push(i);
      }
    }
  }

  // Downsampled XZ route polyline for the car's cockpit GPS infotainment screen
  const routePts: Array<{ x: number; z: number }> = [];
  const step = Math.max(1, Math.floor(n / 180));
  for (let i = 0; i < n; i += step) {
    routePts.push({ x: pts[i][0], z: pts[i][2] });
  }

  const evalSegment = (segIdx: number, x: number, z: number) => {
    const s = segments[segIdx];
    const rx = x - s.ax;
    const rz = z - s.az;
    const t = Math.max(0, Math.min(1, (rx * s.dx + rz * s.dz) / s.lenSq));
    const px = s.ax + s.dx * t;
    const pz = s.az + s.dz * t;
    const ex = x - px;
    const ez = z - pz;
    const d2 = ex * ex + ez * ez;
    return { t, d2, ex, ez };
  };

  const sample = (x: number, z: number): GroundSample => {
    const cx = Math.floor(x / CELL_M);
    const cz = Math.floor(z / CELL_M);
    const candidates = cells.get(cellKey(cx, cz));

    let bestIdx = 0;
    let bestT = 0;
    let bestD2 = Infinity;
    let bestEx = 0;
    let bestEz = 0;

    if (candidates && candidates.length > 0) {
      for (let k = 0; k < candidates.length; k++) {
        const idx = candidates[k];
        const r = evalSegment(idx, x, z);
        if (r.d2 < bestD2) {
          bestD2 = r.d2;
          bestIdx = idx;
          bestT = r.t;
          bestEx = r.ex;
          bestEz = r.ez;
        }
      }
    } else {
      // Fallback full scan if somehow far off-track
      for (let i = 0; i < n; i++) {
        const r = evalSegment(i, x, z);
        if (r.d2 < bestD2) {
          bestD2 = r.d2;
          bestIdx = i;
          bestT = r.t;
          bestEx = r.ex;
          bestEz = r.ez;
        }
      }
    }

    const seg = segments[bestIdx];
    const nextIdx = (bestIdx + 1) % n;
    // Refine parameter `t` along the laterally-offset quad edge (A + d*nA -> B + d*nB)
    // so curved/banked road corners match the baked ribbon vertices to sub-millimetre accuracy!
    let t = bestT;
    let nxRaw = vNx[bestIdx] + (vNx[nextIdx] - vNx[bestIdx]) * t;
    let nzRaw = vNz[bestIdx] + (vNz[nextIdx] - vNz[bestIdx]) * t;
    let nLen = Math.hypot(nxRaw, nzRaw) || 1;
    let nx = nxRaw / nLen;
    let nz = nzRaw / nLen;
    let lateralM = bestEx * nx + bestEz * nz;

    for (let iter = 0; iter < 2; iter++) {
      const adx = seg.ax + vNx[bestIdx] * lateralM;
      const adz = seg.az + vNz[bestIdx] * lateralM;
      const bdx = seg.bx + vNx[nextIdx] * lateralM;
      const bdz = seg.bz + vNz[nextIdx] * lateralM;
      const sdx = bdx - adx;
      const sdz = bdz - adz;
      const sl2 = sdx * sdx + sdz * sdz;
      if (sl2 > 1e-6) {
        t = Math.max(0, Math.min(1, ((x - adx) * sdx + (z - adz) * sdz) / sl2));
      }
      const cxPt = seg.ax + seg.dx * t;
      const czPt = seg.az + seg.dz * t;
      nxRaw = vNx[bestIdx] + (vNx[nextIdx] - vNx[bestIdx]) * t;
      nzRaw = vNz[bestIdx] + (vNz[nextIdx] - vNz[bestIdx]) * t;
      nLen = Math.hypot(nxRaw, nzRaw) || 1;
      nx = nxRaw / nLen;
      nz = nzRaw / nLen;
      lateralM = (x - cxPt) * nx + (z - czPt) * nz;
    }

    const absLat = Math.abs(lateralM);
    const baseY = seg.ay + (seg.by - seg.ay) * t;
    const bank = seg.bankA + (seg.bankB - seg.bankA) * t;
    const clampedLat = Math.max(-halfW - shoulderW, Math.min(halfW + shoulderW, lateralM));
    let y = baseY + clampedLat * Math.sin(bank);

    // Match exact road crown profile breakpoints from bakeCourse.mjs
    let surface: SurfaceType = 'asphalt';
    const grooveLat = halfW * 0.48;
    const edgeLat = halfW - 0.22;
    if (absLat <= halfW) {
      if (absLat <= grooveLat) {
        y += 0.025 - (0.010 * absLat) / Math.max(0.1, grooveLat);
      } else if (absLat <= edgeLat) {
        y += 0.015 * (1 - (absLat - grooveLat) / Math.max(0.1, edgeLat - grooveLat));
      } else if (absLat >= halfW - 0.06) {
        y += 0.002;
      }
      surface = 'asphalt';
    } else if (absLat <= halfW + shoulderW) {
      const f = (absLat - halfW) / shoulderW;
      y -= f * 0.08;
      surface = absLat <= halfW + 0.65 ? 'asphalt' : 'gravel';
    } else if (absLat <= barrierOff + 0.5) {
      const f = (absLat - (halfW + shoulderW)) / Math.max(1, barrierOff - (halfW + shoulderW));
      y -= 0.08 + f * 0.12;
      surface = absLat <= halfW + 7.5 ? 'gravel' : 'grass';
    } else {
      y -= 0.25 + Math.min(2.2, (absLat - barrierOff) * 0.09);
      surface = 'grass';
    }

    // Lookahead peak curvature over next ~95 m (~24 segments) for smooth corner-aware auto-throttle
    let lookaheadMaxCurv = Math.abs(seg.curvA);
    for (let stepAhead = 1; stepAhead <= 24; stepAhead++) {
      const cVal = Math.abs(pts[(bestIdx + stepAhead) % n][5]);
      if (cVal > lookaheadMaxCurv) lookaheadMaxCurv = cVal;
    }

    return {
      y,
      surface,
      bank,
      lateralM,
      trackS: seg.sA + (seg.sB - seg.sA) * t,
      curvature: seg.curvA + (seg.curvB - seg.curvA) * t,
      lookaheadMaxCurv,
      tx: seg.tx,
      tz: seg.tz,
      nx,
      nz,
      barrierOffsetM: barrierOff,
    };
  };

  return {
    lengthM: manifest.lengthM,
    halfWidthM: halfW,
    barrierOffsetM: barrierOff,
    startPose: manifest.startPose,
    corners: manifest.corners,
    routePts,
    sample,
    heightAt: (x, z) => sample(x, z).y,
    surfaceAt: (x, z) => sample(x, z).surface,
    nearestCornerName(trackS) {
      let bestName = "Vintner's Vale";
      let bestDist = Infinity;
      for (const c of manifest.corners) {
        let d = Math.abs(c.s - trackS);
        if (d > manifest.lengthM * 0.5) d = manifest.lengthM - d;
        if (d < bestDist) {
          bestDist = d;
          bestName = c.name;
        }
      }
      return bestDist < 260 ? bestName : 'Main Straight';
    },
  };
}

// ── Scene Builder from Baked Course Pack ─────────────────────────────────────

function sliceGeometry(bin: ArrayBuffer, desc: BakedMeshDesc): BufferGeometry {
  const geo = new BufferGeometry();
  const pos = new Float32Array(bin, desc.position.offset, desc.position.count);
  const nor = new Float32Array(bin, desc.normal.offset, desc.normal.count);
  const col = new Float32Array(bin, desc.color.offset, desc.color.count);
  const uv = new Float32Array(bin, desc.uv.offset, desc.uv.count);
  const idx = new Uint32Array(bin, desc.index.offset, desc.index.count);
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nor, 3));
  geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

function sliceTowerGeometry(bin: ArrayBuffer, desc: BakedTowerChunkDesc): BufferGeometry {
  const geo = new BufferGeometry();
  const pos = new Float32Array(bin, desc.position.offset, desc.position.count);
  const nor = new Float32Array(bin, desc.normal.offset, desc.normal.count);
  const uv = new Float32Array(bin, desc.uv.offset, desc.uv.count);
  const idx = new Uint32Array(bin, desc.index.offset, desc.index.count);
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nor, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(new BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

const IRONPORT_TOWER_MAT_SPECS: Record<
  string,
  { file: string; tileW: number; tileH: number; tint: number; roughness: number; metalness: number }
> = {
  b_limestone: { file: 'tex-shared-04-limestone_base.jpg', tileW: 5.6, tileH: 5.6, tint: 0xf0e7d6, roughness: 0.78, metalness: 0.02 },
  b_marble: { file: 'tex-shared-05-white-marble_base.jpg', tileW: 5.4, tileH: 5.4, tint: 0xf4efe6, roughness: 0.44, metalness: 0.04 },
  b_granite: { file: 'tex-shared-06-granite_base.jpg', tileW: 4.4, tileH: 4.4, tint: 0x9aa0aa, roughness: 0.56, metalness: 0.08 },
  b_terracotta: { file: 'tex-shared-10-terracotta_base.jpg', tileW: 3.8, tileH: 3.8, tint: 0xecd2be, roughness: 0.66, metalness: 0.02 },
  b_brick_red: { file: 'tex-shared-01-red-brick_base.jpg', tileW: 3.2, tileH: 3.2, tint: 0xebd8d0, roughness: 0.86, metalness: 0.0 },
  b_concrete: { file: 'tex-shared-16-concrete-weathered_base.jpg', tileW: 5.6, tileH: 5.6, tint: 0xdad6ce, roughness: 0.84, metalness: 0.0 },
  b_bronze: { file: 'tex-shared-12-bronze-metal_base.jpg', tileW: 3.8, tileH: 3.8, tint: 0xdfc09a, roughness: 0.34, metalness: 0.82 },
  b_steel_frame: { file: 'tex-shared-14-steel-panel_base.jpg', tileW: 4.4, tileH: 4.4, tint: 0xbac4d0, roughness: 0.34, metalness: 0.82 },
  b_glass_blue: { file: 'tex-shared-07-glass-curtain-blue_base.jpg', tileW: 12.0, tileH: 11.1, tint: 0x9acaf2, roughness: 0.12, metalness: 0.42 },
  b_glass_warm: { file: 'tex-shared-09-glass-curtain-bronze_base.jpg', tileW: 11.8, tileH: 11.1, tint: 0xebc28c, roughness: 0.14, metalness: 0.42 },
};

function createStartGantry(halfWidth: number, bannerTitle = 'PLAJAH MOTORSPORT · IRONPORT GRAND CIRCUIT'): Group {
  const g = new Group();
  g.name = 'StartFinishGantry';
  const span = halfWidth * 2 + 4.4;
  const steelMat = new MeshStandardNodeMaterial({
    color: 0x2a2f3a,
    roughness: 0.48,
    metalness: 0.65,
  });
  const pillarGeo = new BoxGeometry(0.45, 7.2, 0.55);
  for (const side of [-1, 1]) {
    const p = new Mesh(pillarGeo, steelMat);
    p.position.set(side * span * 0.5, 3.6, 0);
    g.add(p);
  }
  const beam = new Mesh(new BoxGeometry(span + 0.6, 1.35, 0.5), steelMat);
  beam.position.set(0, 6.75, 0);
  g.add(beam);

  // Plajah Motorsport: Apex banner across the start gantry
  if (typeof document !== 'undefined') {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 192;
    const ctx = cv.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 1024, 0);
      grad.addColorStop(0, '#6B0099');
      grad.addColorStop(0.5, '#D40055');
      grad.addColorStop(1, '#FF8C00');
      ctx.fillStyle = '#120f1e';
      ctx.fillRect(0, 0, 1024, 192);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1024, 18);
      ctx.fillRect(0, 174, 1024, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 56px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(bannerTitle, 512, 98);
      const tex = new CanvasTexture(cv);
      tex.colorSpace = SRGBColorSpace;
      const mat = new MeshBasicNodeMaterial({ map: tex, toneMapped: false });
      mat.userData.bypassOutputTransform = true;
      const signGeo = new PlaneGeometry(span - 0.8, 1.15);
      const frontSign = new Mesh(signGeo, mat);
      frontSign.position.set(0, 6.75, 0.27);
      const backSign = new Mesh(signGeo, mat);
      backSign.position.set(0, 6.75, -0.27);
      backSign.rotation.y = Math.PI;
      g.add(frontSign, backSign);
    }
  }
  return g;
}

function createBrakeBoardTexture(meters: number): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 96;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#f6f4ee';
  ctx.fillRect(0, 0, 128, 96);
  ctx.strokeStyle = '#1c1b20';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 120, 88);
  ctx.fillStyle = '#111116';
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(meters), 64, 52);
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

export interface VrRivalCarState {
  readonly name: string;
  readonly trackS: number;
  readonly speedMps: number;
  readonly lap: number;
  readonly totalProgressM: number;
}

export interface LoadedVrCourse {
  readonly manifest: BakedCourseManifest;
  readonly group: Group;
  readonly heightField: CourseHeightField;
  readonly drawCallEstimate: number;
  readonly triangleCount: number;
  readonly rivals: readonly VrRivalCarState[];
  /** Advance live AI rival supercars along the circuit spline. */
  stepRivals: (dtSec: number, paused: boolean) => void;
  /** Reset AI rivals cleanly onto the rolling start grid ahead of the player. */
  resetRivals: () => void;
  dispose: () => void;
}

function loadTiledTex(
  loader: TextureLoader,
  url: string,
  repeatX: number,
  repeatY: number,
  disposables: Array<{ dispose: () => void }>,
): Texture | null {
  if (typeof document === 'undefined') return null;
  try {
    const tex = loader.load(url);
    tex.colorSpace = SRGBColorSpace;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    disposables.push(tex);
    return tex;
  } catch {
    return null;
  }
}

interface RivalInstance {
  root: Group;
  wheels: Mesh[];
  scanUpdate?: (speed: number, steer: number, dt: number, lights?: boolean, brake?: number) => void;
  name: string;
  s: number;
  startS: number;
  lateralM: number;
  baseSpeedMps: number;
  speedMps: number;
  lap: number;
  totalProgressM: number;
}

function buildLowPolyRivalMesh(
  paintHex: number,
  accentHex: number,
  disposables: Array<{ dispose: () => void }>,
): { root: Group; wheels: Mesh[] } {
  const root = new Group();
  const paintMat = new MeshStandardNodeMaterial({
    color: paintHex,
    roughness: 0.22,
    metalness: 0.72,
  });
  const glassMat = new MeshStandardNodeMaterial({
    color: 0x101722,
    roughness: 0.08,
    metalness: 0.88,
  });
  const trimMat = new MeshStandardNodeMaterial({
    color: 0x1a1c22,
    roughness: 0.52,
    metalness: 0.35,
  });
  const headMat = new MeshBasicNodeMaterial({ color: 0xfff8e6, toneMapped: false });
  headMat.userData.bypassOutputTransform = true;
  const tailMat = new MeshBasicNodeMaterial({ color: 0xff2238, toneMapped: false });
  tailMat.userData.bypassOutputTransform = true;
  const accentMat = new MeshStandardNodeMaterial({
    color: accentHex,
    roughness: 0.32,
    metalness: 0.55,
  });

  const bodyGeo = new BoxGeometry(1.94, 0.52, 4.46);
  const cabinGeo = new BoxGeometry(1.48, 0.44, 1.92);
  const noseGeo = new BoxGeometry(1.88, 0.26, 1.25);
  const wingGeo = new BoxGeometry(1.86, 0.07, 0.32);
  const lightGeo = new BoxGeometry(0.42, 0.11, 0.08);
  const wheelGeo = new CylinderGeometry(0.34, 0.34, 0.28, 12);
  wheelGeo.rotateZ(Math.PI / 2);

  disposables.push(
    paintMat,
    glassMat,
    trimMat,
    headMat,
    tailMat,
    accentMat,
    bodyGeo,
    cabinGeo,
    noseGeo,
    wingGeo,
    lightGeo,
    wheelGeo,
  );

  const body = new Mesh(bodyGeo, paintMat);
  body.position.set(0, 0.56, 0);
  const cabin = new Mesh(cabinGeo, glassMat);
  cabin.position.set(0, 0.98, -0.18);
  const nose = new Mesh(noseGeo, paintMat);
  nose.position.set(0, 0.44, 1.82);
  const wing = new Mesh(wingGeo, accentMat);
  wing.position.set(0, 1.06, -2.02);

  const hlL = new Mesh(lightGeo, headMat);
  hlL.position.set(0.66, 0.55, 2.24);
  const hlR = new Mesh(lightGeo, headMat);
  hlR.position.set(-0.66, 0.55, 2.24);
  const tlL = new Mesh(lightGeo, tailMat);
  tlL.position.set(0.66, 0.64, -2.24);
  const tlR = new Mesh(lightGeo, tailMat);
  tlR.position.set(-0.66, 0.64, -2.24);

  root.add(body, cabin, nose, wing, hlL, hlR, tlL, tlR);

  const wheels: Mesh[] = [];
  const wheelOffsets: Array<[number, number, number]> = [
    [0.92, 0.34, 1.38],
    [-0.92, 0.34, 1.38],
    [0.94, 0.34, -1.36],
    [-0.94, 0.34, -1.36],
  ];
  for (const [wx, wy, wz] of wheelOffsets) {
    const w = new Mesh(wheelGeo, trimMat);
    w.position.set(wx, wy, wz);
    root.add(w);
    wheels.push(w);
  }

  return { root, wheels };
}

/**
 * Loads a baked Apex VR course pack (real Downtown Ironport Grand Circuit by default,
 * or Vintner's Vale) and assembles its 72 Hz WebGPU TSL scene with real Apex PBR textures,
 * 210 real Ironport skyscrapers & Art Deco cathedrals, Detroit River waterfront, streetlights,
 * and 3 real Apex scanned rival supercars (`loadScanOpponentCar`).
 */
export async function loadVintnersValeCourse(
  baseUrl = '/games/apex/vr/courses/ironport-grand',
): Promise<LoadedVrCourse> {
  const [manifestRes, binRes] = await Promise.all([
    fetch(`${baseUrl}/course.json`),
    fetch(`${baseUrl}/meshes.bin`),
  ]);
  if (!manifestRes.ok) {
    throw new Error(`Failed to load course.json (HTTP ${manifestRes.status})`);
  }
  if (!binRes.ok) {
    throw new Error(`Failed to load meshes.bin (HTTP ${binRes.status})`);
  }

  const manifest = (await manifestRes.json()) as BakedCourseManifest;
  const isIronport = manifest.theme === 'ironport' || Boolean(manifest.towersFile);
  const [bin, towersBin] = await Promise.all([
    binRes.arrayBuffer(),
    manifest.towersFile
      ? fetch(`${baseUrl}/${manifest.towersFile}`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
      : Promise.resolve(null),
  ]);
  const heightField = createCourseHeightField(manifest);

  const group = new Group();
  group.name = `VrCourse_${manifest.id}`;

  const disposables: Array<{ dispose: () => void }> = [];
  let totalTriangles = 0;
  let drawEstimate = 0;

  // Load real Apex PBR textures (compact JPGs, zero RAM bloat on Quest 3S!)
  const texLoader = new TextureLoader();
  const asphaltTex = loadTiledTex(
    texLoader,
    isIronport ? '/games/apex/tex/bld/ground_asphalt_dry_base.jpg' : '/games/apex/tex/asphalt_plain.jpg',
    isIronport ? 1.5 : 2,
    isIronport ? 1.5 : 1,
    disposables,
  );
  const streetTex = isIronport
    ? loadTiledTex(texLoader, '/games/apex/tex/asphalt_street.jpg', 1, 1, disposables)
    : null;
  const grassTex = loadTiledTex(
    texLoader,
    isIronport ? '/games/apex/tex/concrete.jpg' : '/games/apex/tex/grass.jpg',
    isIronport ? 2 : 1,
    isIronport ? 2 : 1,
    disposables,
  );
  const wallTex = loadTiledTex(texLoader, '/games/apex/tex/barrier_grey.jpg', 1, 1, disposables);
  const concreteTex = loadTiledTex(texLoader, '/games/apex/tex/concrete.jpg', 2, 2, disposables);

  // Shared dry-daylight TSL materials combining Apex's real PBR textures with baked shading
  const roadMat = new MeshStandardNodeMaterial({
    vertexColors: true,
    map: asphaltTex ?? undefined,
    color: asphaltTex ? 0xf2f4f8 : 0xffffff,
    roughness: 0.74,
    metalness: 0.06,
  });
  const streetMat = new MeshStandardNodeMaterial({
    vertexColors: true,
    map: streetTex ?? asphaltTex ?? undefined,
    color: 0xe6eaf0,
    roughness: 0.80,
    metalness: 0.04,
  });
  const kerbMat = new MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.03,
  });
  const wallMat = new MeshStandardNodeMaterial({
    vertexColors: true,
    map: wallTex ?? undefined,
    color: wallTex ? 0xe8ebf0 : 0xffffff,
    roughness: 0.82,
    metalness: 0.06,
  });
  const groundMat = new MeshStandardNodeMaterial({
    vertexColors: true,
    map: grassTex ?? undefined,
    color: grassTex ? 0xe4e8e0 : 0xffffff,
    roughness: 0.90,
    metalness: 0.0,
  });
  disposables.push(roadMat, streetMat, kerbMat, wallMat, groundMat);

  // 1. Road chunks (frustum culled per ~200 m chunk!)
  for (const desc of manifest.meshes.roadChunks) {
    const geo = sliceGeometry(bin, desc);
    disposables.push(geo);
    const mesh = new Mesh(geo, roadMat);
    mesh.name = desc.name;
    mesh.receiveShadow = true;
    group.add(mesh);
    totalTriangles += desc.triangleCount;
    drawEstimate += 1;
  }

  // 2. Kerbs, walls, near ground, and cross-streets / distant hills
  const staticMeshes: Array<[BakedMeshDesc, MeshStandardNodeMaterial]> = [
    [manifest.meshes.kerbs, kerbMat],
    [manifest.meshes.walls, wallMat],
    [manifest.meshes.nearGround, groundMat],
    [manifest.meshes.distantHills, isIronport ? streetMat : groundMat],
  ];
  for (const [desc, mat] of staticMeshes) {
    if (desc.triangleCount === 0) continue;
    const geo = sliceGeometry(bin, desc);
    disposables.push(geo);
    const mesh = new Mesh(geo, mat);
    mesh.name = desc.name;
    group.add(mesh);
    totalTriangles += desc.triangleCount;
    drawEstimate += 1;
  }

  // 2b. Real Downtown Ironport Skyscrapers & Art Deco Cathedrals (towers.bin, 10 shared PBR materials!)
  if (towersBin && Array.isArray(manifest.towerChunks) && manifest.towerChunks.length > 0) {
    const towerMatCache = new Map<string, MeshStandardNodeMaterial>();
    const getTowerMat = (matId: string): MeshStandardNodeMaterial => {
      const existing = towerMatCache.get(matId);
      if (existing) return existing;
      const spec = IRONPORT_TOWER_MAT_SPECS[matId] ?? IRONPORT_TOWER_MAT_SPECS.b_limestone;
      const tex = loadTiledTex(
        texLoader,
        `/games/apex/tex/bld/${spec.file}`,
        1 / spec.tileW,
        1 / spec.tileH,
        disposables,
      );
      const mat = new MeshStandardNodeMaterial({
        map: tex ?? undefined,
        color: spec.tint,
        roughness: spec.roughness,
        metalness: spec.metalness,
      });
      disposables.push(mat);
      towerMatCache.set(matId, mat);
      return mat;
    };

    const towersGroup = new Group();
    towersGroup.name = 'IronportRealSkyscrapers';
    for (const tc of manifest.towerChunks) {
      if (tc.triangleCount === 0) continue;
      const geo = sliceTowerGeometry(towersBin, tc);
      disposables.push(geo);
      const mesh = new Mesh(geo, getTowerMat(tc.matId));
      mesh.name = `TowerChunk_${tc.key}`;
      towersGroup.add(mesh);
      totalTriangles += tc.triangleCount;
      drawEstimate += 1;
    }
    group.add(towersGroup);
  }

  const dummy = new Object3D();

  // 2c. Downtown Ironport Boulevard Streetlights (2 instanced draws: steel poles + luminaire arms!)
  if (Array.isArray(manifest.props.streetlights) && manifest.props.streetlights.length > 0) {
    const nLamps = manifest.props.streetlights.length;
    const poleGeo = new CylinderGeometry(0.08, 0.14, 7.8, 6);
    const poleMat = new MeshStandardNodeMaterial({
      color: 0x3b424c,
      roughness: 0.42,
      metalness: 0.78,
    });
    const armGeo = new BoxGeometry(0.14, 0.16, 2.2);
    const armMat = new MeshStandardNodeMaterial({
      color: 0xffe4b5,
      roughness: 0.25,
      metalness: 0.35,
    });
    const poles = new InstancedMesh(poleGeo, poleMat, nLamps);
    const arms = new InstancedMesh(armGeo, armMat, nLamps);
    poles.name = 'IronportStreetlightPoles';
    arms.name = 'IronportStreetlightArms';
    manifest.props.streetlights.forEach(([x, y, z, yaw], i) => {
      dummy.position.set(x, y + 3.9, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      dummy.position.set(x + fwdX * 1.0, y + 7.75, z + fwdZ * 1.0);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      arms.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    group.add(poles, arms);
    disposables.push(poleGeo, poleMat, armGeo, armMat);
    drawEstimate += 2;
    totalTriangles += nLamps * 24;
  }

  // 3. Instanced Vineyard Trellis Rows (1 draw call!)
  if (manifest.props.vines.length > 0) {
    const vineGeo = new BoxGeometry(0.95, 1.45, 7.6);
    const vineMat = new MeshStandardNodeMaterial({
      color: 0x3b6327,
      roughness: 0.92,
      metalness: 0.0,
    });
    const vineInst = new InstancedMesh(vineGeo, vineMat, manifest.props.vines.length);
    vineInst.name = 'VintnersVineRows';
    const c = new Color();
    manifest.props.vines.forEach(([x, y, z, yaw, sc], i) => {
      dummy.position.set(x, y + 0.72 * sc, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, sc, sc);
      dummy.updateMatrix();
      vineInst.setMatrixAt(i, dummy.matrix);
      c.setHSL(0.26 + (i % 5) * 0.012, 0.44, 0.28 + (i % 3) * 0.04);
      vineInst.setColorAt(i, c);
    });
    vineInst.instanceMatrix.needsUpdate = true;
    if (vineInst.instanceColor) vineInst.instanceColor.needsUpdate = true;
    group.add(vineInst);
    disposables.push(vineGeo, vineMat);
    drawEstimate += 1;
    totalTriangles += manifest.props.vines.length * 12;
  }

  // 4. Instanced Realistic Urban Deciduous Trees (trunks + sculpted organic canopies mapped with Apex forest.jpg!)
  if (manifest.props.trees.length > 0) {
    const foliageTex = loadTiledTex(texLoader, '/games/apex/tex/forest.jpg', 2, 2, disposables);
    const trunkGeo = new CylinderGeometry(0.16, 0.25, 3.1, 6);
    const trunkMat = new MeshStandardNodeMaterial({
      color: 0x45382c,
      roughness: 0.96,
      metalness: 0.0,
    });
    const canopyGeo = isIronport
      ? new IcosahedronGeometry(2.1, 1)
      : new ConeGeometry(1.75, 6.8, 7);
    const canopyMat = new MeshStandardNodeMaterial({
      color: isIronport ? 0xcbd4c0 : 0xffffff,
      map: isIronport ? (foliageTex ?? undefined) : undefined,
      roughness: 0.92,
      metalness: 0.0,
    });
    const nTrees = manifest.props.trees.length;
    const trunks = new InstancedMesh(trunkGeo, trunkMat, nTrees);
    const canopies = new InstancedMesh(canopyGeo, canopyMat, nTrees);
    trunks.name = isIronport ? 'IronportTreeTrunks' : 'VintnersTreeTrunks';
    canopies.name = isIronport ? 'IronportTreeCanopies' : 'VintnersTreeCanopies';
    const col = new Color();
    manifest.props.trees.forEach(([x, y, z, yaw, sc], i) => {
      dummy.position.set(x, y + 1.55 * sc, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      if (isIronport) {
        dummy.position.set(x, y + 4.4 * sc, z);
        dummy.rotation.set(((i * 5) % 7) * 0.08, yaw, ((i * 3) % 5) * 0.06);
        dummy.scale.set(
          sc * (0.88 + (i % 3) * 0.16),
          sc * (0.78 + (i % 4) * 0.10),
          sc * (0.86 + ((i + 1) % 3) * 0.16),
        );
        dummy.updateMatrix();
        canopies.setMatrixAt(i, dummy.matrix);
        // Realistic muted golden-hour Great Lakes urban oak/maple tones (no neon cartoon green!)
        col.setHSL(0.24 + (i % 5) * 0.018, 0.24 + (i % 3) * 0.05, 0.22 + (i % 4) * 0.035);
      } else {
        dummy.position.set(x, y + 5.6 * sc, z);
        dummy.scale.set(sc * (i % 2 === 0 ? 0.72 : 1.15), sc * 1.05, sc * (i % 2 === 0 ? 0.72 : 1.15));
        dummy.updateMatrix();
        canopies.setMatrixAt(i, dummy.matrix);
        col.setHSL(0.28 + (i % 4) * 0.02, 0.42, 0.24 + (i % 3) * 0.05);
      }
      canopies.setColorAt(i, col);
    });
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    group.add(trunks, canopies);
    disposables.push(trunkGeo, trunkMat, canopyGeo, canopyMat);
    drawEstimate += 2;
    totalTriangles += nTrees * (isIronport ? 92 : 26);
  }

  // 5. Estate Buildings (2 instanced draws: warm limestone walls + terracotta roofs)
  if (manifest.props.buildings.length > 0) {
    const bCount = manifest.props.buildings.length;
    const bGeo = new BoxGeometry(1, 1, 1);
    const bMat = new MeshStandardNodeMaterial({
      color: 0xe6dcc8,
      map: concreteTex ?? undefined,
      roughness: 0.84,
    });
    const roofGeo = new ConeGeometry(0.76, 0.42, 4);
    roofGeo.rotateY(Math.PI / 4);
    const roofMat = new MeshStandardNodeMaterial({ color: 0xa64b2e, roughness: 0.82 });
    const bInst = new InstancedMesh(bGeo, bMat, bCount);
    const rInst = new InstancedMesh(roofGeo, roofMat, bCount);
    bInst.name = 'VintnersEstateWalls';
    rInst.name = 'VintnersEstateRoofs';
    manifest.props.buildings.forEach((b, i) => {
      dummy.position.set(b.x, b.y + b.h * 0.5, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x, b.y + b.h + b.h * 0.22, b.z);
      dummy.scale.set(b.w * 1.06, b.h * 1.1, b.d * 1.06);
      dummy.updateMatrix();
      rInst.setMatrixAt(i, dummy.matrix);
    });
    bInst.instanceMatrix.needsUpdate = true;
    rInst.instanceMatrix.needsUpdate = true;
    group.add(bInst, rInst);
    disposables.push(bGeo, bMat, roofGeo, roofMat);
    drawEstimate += 2;
    totalTriangles += bCount * 20;
  }

  // 6. Braking Boards (3 instanced draws for 150 / 100 / 50 m markers)
  const boardGeo = new PlaneGeometry(1.35, 1.0);
  disposables.push(boardGeo);
  for (const meters of [150, 100, 50]) {
    const list = manifest.props.brakeBoards.filter((b) => b.meters === meters);
    if (list.length === 0) continue;
    const tex = createBrakeBoardTexture(meters);
    const mat = new MeshStandardNodeMaterial({
      map: tex ?? undefined,
      roughness: 0.7,
    });
    if (tex) disposables.push(tex);
    disposables.push(mat);
    const inst = new InstancedMesh(boardGeo, mat, list.length);
    inst.name = `BrakeBoards_${meters}`;
    list.forEach((b, i) => {
      dummy.position.set(b.x, b.y + 1.35, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
    drawEstimate += 1;
    totalTriangles += list.length * 2;
  }

  // 7. Start/Finish Gantry aligned to startPose
  const gantry = createStartGantry(
    manifest.halfWidthM,
    isIronport
      ? 'PLAJAH MOTORSPORT · IRONPORT GRAND CIRCUIT'
      : "PLAJAH MOTORSPORT · VINTNER'S VALE",
  );
  gantry.position.set(manifest.startPose.x, manifest.startPose.y, manifest.startPose.z);
  gantry.rotation.y = manifest.startPose.yaw;
  group.add(gantry);
  drawEstimate += 5;

  // 8. Detroit River / Great Lakes Waterfront Plane (plus distant skyline ONLY on non-Ironport courses)
  {
    const waterY =
      typeof manifest.waterY === 'number'
        ? manifest.waterY
        : manifest.elevationRangeM[0] - 16;
    const waterGeo = new PlaneGeometry(5200, 5200);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new MeshStandardNodeMaterial({
      color: 0x1a4466,
      roughness: 0.10,
      metalness: 0.58,
    });
    const waterMesh = new Mesh(waterGeo, waterMat);
    waterMesh.name = 'GreatLakesBayWater';
    waterMesh.position.set(0, waterY, 0);
    group.add(waterMesh);
    disposables.push(waterGeo, waterMat);
    drawEstimate += 1;
    totalTriangles += 2;

    if (!isIronport) {
      // Distant Ironport Downtown Skyline rising across the bay on Vintner's Vale
      const towerCount = 30;
      const towerGeo = new BoxGeometry(1, 1, 1);
      const towerMat = new MeshStandardNodeMaterial({
        color: 0xffffff,
        roughness: 0.32,
        metalness: 0.58,
      });
      const skyline = new InstancedMesh(towerGeo, towerMat, towerCount);
      skyline.name = 'IronportHorizonSkyline';
      const skyCol = new Color();
      const centerX = manifest.boundsXZ[1] + 560;
      const centerZ = (manifest.boundsXZ[2] + manifest.boundsXZ[3]) * 0.5;
      for (let i = 0; i < towerCount; i++) {
        const frac = i / (towerCount - 1) - 0.5;
        const cluster = 1 - Math.abs(frac) * 1.45;
        const h = Math.max(48, 65 + Math.max(0, cluster) * 165 + ((i * 37) % 55));
        const w = 24 + ((i * 19) % 24);
        const d = 22 + ((i * 13) % 22);
        const tx = centerX + ((i * 41) % 140) - 40;
        const tz = centerZ + frac * 980;
        dummy.position.set(tx, waterY + h * 0.5, tz);
        dummy.rotation.set(0, ((i * 7) % 5) * 0.08, 0);
        dummy.scale.set(w, h, d);
        dummy.updateMatrix();
        skyline.setMatrixAt(i, dummy.matrix);
        skyCol.setHSL(0.58 + (i % 3) * 0.02, 0.18, 0.48 + (i % 4) * 0.07);
        skyline.setColorAt(i, skyCol);
      }
      skyline.instanceMatrix.needsUpdate = true;
      if (skyline.instanceColor) skyline.instanceColor.needsUpdate = true;
      group.add(skyline);
      disposables.push(towerGeo, towerMat);
      drawEstimate += 1;
      totalTriangles += towerCount * 12;
    }
  }

  // 9. Three Live Racing REAL Apex Scanned Rival Supercars (`loadScanOpponentCar` + WebGPU TSL clearcoat!)
  const spline = manifest.spline;
  const splineCount = spline.length;
  const totalLen = manifest.lengthM;
  const rivalConfigs = [
    { scanId: 'aurelia', name: 'V. ROSSI · AURELIA', paint: 0xd41c2c, accent: 0x161820, startS: 20, lateralM: -2.6, baseSpeed: 42 },
    { scanId: 'solstice_r', name: 'K. TAKAHASHI · SOLSTICE R', paint: 0x0b78dc, accent: 0xf4f7fb, startS: 40, lateralM: 2.6, baseSpeed: 46 },
    { scanId: 'veloce', name: 'M. VANCE · VELOCE', paint: 0xf08c00, accent: 0x1a1a22, startS: 62, lateralM: -2.2, baseSpeed: 49 },
  ];

  const rivalsList: RivalInstance[] = [];
  const sampleSplineAtS = (sRaw: number) => {
    const s = ((sRaw % totalLen) + totalLen) % totalLen;
    let lo = 0;
    let hi = splineCount - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (spline[mid][4] <= s) lo = mid;
      else hi = mid;
    }
    const a = spline[lo];
    const b = spline[(lo + 1) % splineCount];
    const sA = a[4];
    const sB = lo === splineCount - 1 ? totalLen : b[4];
    const t = Math.max(0, Math.min(1, (s - sA) / Math.max(1e-4, sB - sA)));
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[2] + (b[2] - a[2]) * t;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dz) || 1;
    const tx = dx / l;
    const tz = dz / l;
    const nx = -tz;
    const nz = tx;
    const curv = Math.abs(a[5] + (b[5] - a[5]) * t);
    const yaw = Math.atan2(tx, tz);
    return { x, z, nx, nz, yaw, curv };
  };

  const placeRival = (r: RivalInstance, dtSec: number) => {
    const sp = sampleSplineAtS(r.s);
    const rx = sp.x + sp.nx * r.lateralM;
    const rz = sp.z + sp.nz * r.lateralM;
    const g = heightField.sample(rx, rz);
    r.root.position.set(rx, g.y + 0.02, rz);
    r.root.rotation.set(0, sp.yaw, -g.bank * 0.6, 'YXZ');
    if (r.scanUpdate) {
      r.scanUpdate(r.speedMps, 0, dtSec, true, 0);
    } else if (dtSec > 0) {
      const wheelSpinDelta = (r.speedMps * dtSec) / 0.34;
      for (const w of r.wheels) {
        w.rotation.x += wheelSpinDelta;
      }
    }
  };

  let disposed = false;

  for (const cfg of rivalConfigs) {
    const holder = new Group();
    holder.name = `Rival_${cfg.name}`;
    group.add(holder);
    const inst: RivalInstance = {
      root: holder,
      wheels: [],
      name: cfg.name,
      s: cfg.startS,
      startS: cfg.startS,
      lateralM: cfg.lateralM,
      baseSpeedMps: cfg.baseSpeed,
      speedMps: 0,
      lap: 1,
      totalProgressM: cfg.startS,
    };
    placeRival(inst, 0);
    rivalsList.push(inst);

    // Stream REAL Apex scanned supercar mesh (Aurelia / Solstice R / Veloce) asynchronously!
    // Dynamic import keeps Node unit tests decoupled from Vite's `import.meta.glob` in scancar.ts.
    if (typeof document !== 'undefined') {
      void Promise.all([
        import('../scancar'),
        import('../tsl/apexWebGpuAdapter'),
        import('./seat'),
      ])
        .then(async ([scancarMod, adapterMod, seatMod]) => {
          if (disposed) return;
          const scanGroup = await scancarMod.loadScanOpponentCar(cfg.scanId, cfg.paint, 'traffic');
          if (disposed) return;
          const upd = scanGroup.userData?.update as RivalInstance['scanUpdate'];
          try {
            adapterMod.upgradeCarRigToWebGPU(
              { group: scanGroup, update: upd ?? (() => {}) } as unknown as CarRig,
              seatMod.createXrApexGiUniforms(),
              cfg.paint,
            );
          } catch {
            // keep original WebGPU-compatible materials if already upgraded
          }
          scanGroup.traverse((o) => {
            const m = o as Mesh;
            if (m.isMesh) {
              m.castShadow = false;
              m.receiveShadow = true;
            }
          });
          holder.add(scanGroup);
          inst.scanUpdate = upd;
          placeRival(inst, 0);
        })
        .catch(() => {
          if (disposed) return;
          const fallback = buildLowPolyRivalMesh(cfg.paint, cfg.accent, disposables);
          holder.add(fallback.root);
          inst.wheels = fallback.wheels;
        });
    }
  }

  const resetRivals = () => {
    for (const r of rivalsList) {
      r.s = r.startS;
      r.speedMps = 18;
      r.lap = 1;
      r.totalProgressM = r.startS;
      placeRival(r, 0);
    }
  };

  const stepRivals = (dtSec: number, paused: boolean) => {
    if (paused || !Number.isFinite(dtSec) || dtSec <= 0) return;
    const dt = Math.min(0.05, dtSec);
    for (const r of rivalsList) {
      const ahead = sampleSplineAtS(r.s + 45);
      const targetSpeed =
        ahead.curv > 0.005
          ? Math.max(19, Math.min(r.baseSpeedMps, Math.sqrt(12.5 / ahead.curv)))
          : r.baseSpeedMps;
      const accel = targetSpeed > r.speedMps ? 9.5 : 16.0;
      r.speedMps += Math.sign(targetSpeed - r.speedMps) * Math.min(Math.abs(targetSpeed - r.speedMps), accel * dt);
      const ds = r.speedMps * dt;
      r.s += ds;
      r.totalProgressM += ds;
      if (r.s >= totalLen) {
        r.s -= totalLen;
        r.lap += 1;
      }
      placeRival(r, dt);
    }
  };

  return {
    manifest,
    group,
    heightField,
    drawCallEstimate: drawEstimate,
    triangleCount: totalTriangles,
    get rivals() {
      return rivalsList.map((r) => ({
        name: r.name,
        trackS: r.s,
        speedMps: r.speedMps,
        lap: r.lap,
        totalProgressM: r.totalProgressM,
      }));
    },
    stepRivals,
    resetRivals,
    dispose() {
      disposed = true;
      for (const d of disposables) d.dispose();
    },
  };
}

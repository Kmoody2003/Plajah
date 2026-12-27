// playkit/physics/core/soft.ts
//
// Step 5: Cloth (XPBD), Viscoelastic Flesh Oscillators, and Articulated Hair Strands —
// full detail near the camera only. Mirrors `rust/plajah-physics/src/soft.rs` with both
// WASM SIMD execution and an exact deterministic TypeScript fallback for parity tests.

import type { Quat, Vec3 } from './solverTs';
import { getPhysicsWasmExports, physicsWasmLive, type PhysicsExports } from './wasmHost';

export type SoftLod = 'full' | 'reduced' | 'frozen';
export const SOFT_LOD_FROM_CODE: readonly SoftLod[] = ['full', 'reduced', 'frozen'];
export const SOFT_LOD_CODE: Record<SoftLod, number> = { full: 0, reduced: 1, frozen: 2 };

export interface CapsuleColliderSpec {
  a: Vec3;
  b: Vec3;
  radius: number;
}

export interface CoreClothGridDesc {
  cols: number;
  rows: number;
  wrapU?: boolean;
  points: Float32Array;
  pins: Float32Array;
  maxDist: Float32Array;
  drive?: number;
  stretchCompliance?: number;
  bendCompliance?: number;
  damping?: number;
  particleRadius?: number;
  fullDist?: number;
  reducedDist?: number;
}

export interface CoreClothLike {
  readonly backend: 'wasm' | 'ts';
  readonly particleCount: number;
  setWind(wind: Vec3): void;
  setLodDistances(fullDist: number, reducedDist: number): void;
  updateLodFromCamera(camPos: Vec3): SoftLod;
  setLod(lod: SoftLod): void;
  setAnchors(anchors: Float32Array): void;
  setCapsules(capsules: readonly CapsuleColliderSpec[]): void;
  step(dt: number): void;
  readPositions(out: Float32Array): number;
  dispose(): void;
}

export interface CoreFleshRegionDesc {
  hz: number;
  zeta: number;
  maxSwing: number;
  amount: number;
}

export interface CoreFleshLike {
  readonly backend: 'wasm' | 'ts';
  addRegion(desc: CoreFleshRegionDesc): number;
  injectShockwave(regionIdx: number, impulse: Vec3): void;
  updateLodFromCamera(bodyPos: Vec3, camPos: Vec3): SoftLod;
  step(dt: number, bonePositions: Float32Array): void;
  readDisplacements(out: Float32Array): number;
  dispose(): void;
}

export interface CoreHairDesc {
  strands: number;
  segsPerStrand: number;
  restPoints: Float32Array;
  stiffness?: number;
  damping?: number;
  strandRadius?: number;
}

export interface CoreHairLike {
  readonly backend: 'wasm' | 'ts';
  readonly particleCount: number;
  setWind(wind: Vec3): void;
  updateLodFromCamera(headPos: Vec3, camPos: Vec3): SoftLod;
  setCapsules(capsules: readonly CapsuleColliderSpec[]): void;
  step(dt: number, headPos: Vec3, headRot: Quat): void;
  readPositions(out: Float32Array): number;
  dispose(): void;
}

function lodFromDist(dist: number, fullDist: number, reducedDist: number): SoftLod {
  return dist < fullDist ? 'full' : dist < reducedDist ? 'reduced' : 'frozen';
}

function packCapsules(caps: readonly CapsuleColliderSpec[]): Float32Array {
  const flat = new Float32Array(caps.length * 7);
  for (let i = 0; i < caps.length; i++) {
    const c = caps[i], o = i * 7;
    flat[o] = c.a[0]; flat[o + 1] = c.a[1]; flat[o + 2] = c.a[2];
    flat[o + 3] = c.b[0]; flat[o + 4] = c.b[1]; flat[o + 5] = c.b[2];
    flat[o + 6] = c.radius;
  }
  return flat;
}

function pushOutCapsule(px: number, py: number, pz: number, pr: number, cap: CapsuleColliderSpec): [number, number, number] {
  const abx = cap.b[0] - cap.a[0], aby = cap.b[1] - cap.a[1], abz = cap.b[2] - cap.a[2];
  const lsq = abx * abx + aby * aby + abz * abz;
  const t = lsq > 1e-10
    ? Math.max(0, Math.min(1, ((px - cap.a[0]) * abx + (py - cap.a[1]) * aby + (pz - cap.a[2]) * abz) / lsq))
    : 0;
  const cx = cap.a[0] + abx * t, cy = cap.a[1] + aby * t, cz = cap.a[2] + abz * t;
  const dx = px - cx, dy = py - cy, dz = pz - cz;
  const minR = cap.radius + pr;
  const dsq = dx * dx + dy * dy + dz * dz;
  if (dsq < minR * minR) {
    if (dsq > 1e-10) {
      const s = minR / Math.sqrt(dsq);
      return [cx + dx * s, cy + dy * s, cz + dz * s];
    }
    return [cx, cy + minR, cz];
  }
  return [px, py, pz];
}

function rotQuat(q: Quat, vx: number, vy: number, vz: number): [number, number, number] {
  const tx = 2 * (q[1] * vz - q[2] * vy);
  const ty = 2 * (q[2] * vx - q[0] * vz);
  const tz = 2 * (q[0] * vy - q[1] * vx);
  return [
    vx + q[3] * tx + (q[1] * tz - q[2] * ty),
    vy + q[3] * ty + (q[2] * tx - q[0] * tz),
    vz + q[3] * tz + (q[0] * ty - q[1] * tx),
  ];
}

// ── 1. Cloth (WASM + TS Fallback) ────────────────────────────────────────────────────────────

export class WasmClothSim implements CoreClothLike {
  readonly backend = 'wasm' as const;
  readonly particleCount: number;
  private readonly e: PhysicsExports;
  private readonly handle: number;
  private scratchPtr = 0;
  private scratchBytes = 0;
  private disposed = false;

  constructor(desc: CoreClothGridDesc) {
    const e = getPhysicsWasmExports();
    if (!e) throw new Error('plajah-physics WASM module not initialized');
    this.e = e;
    this.particleCount = desc.cols * desc.rows;
    const bp = desc.points.byteLength, bpin = desc.pins.byteLength, bmd = desc.maxDist.byteLength;
    const pp = e.pp_alloc(bp), ppin = e.pp_alloc(bpin), pmd = e.pp_alloc(bmd);
    try {
      new Float32Array(e.memory.buffer, pp, desc.points.length).set(desc.points);
      new Float32Array(e.memory.buffer, ppin, desc.pins.length).set(desc.pins);
      new Float32Array(e.memory.buffer, pmd, desc.maxDist.length).set(desc.maxDist);
      this.handle = e.pp_cloth_create(
        desc.cols, desc.rows, desc.wrapU ? 1 : 0, pp, ppin, pmd,
        desc.drive ?? 2.0, desc.stretchCompliance ?? 1e-4, desc.bendCompliance ?? 0.02,
        desc.damping ?? 3.5, desc.particleRadius ?? 0.012,
      );
    } finally {
      e.pp_free(pp, bp); e.pp_free(ppin, bpin); e.pp_free(pmd, bmd);
    }
    if (desc.fullDist !== undefined || desc.reducedDist !== undefined) {
      this.setLodDistances(desc.fullDist ?? 12, desc.reducedDist ?? 30);
    }
  }

  private ensureScratch(bytes: number): number {
    if (bytes > this.scratchBytes) {
      if (this.scratchPtr) this.e.pp_free(this.scratchPtr, this.scratchBytes);
      this.scratchBytes = bytes;
      this.scratchPtr = this.e.pp_alloc(bytes);
    }
    return this.scratchPtr;
  }

  setWind(w: Vec3): void { this.e.pp_cloth_set_wind(this.handle, w[0], w[1], w[2]); }
  setLodDistances(fullDist: number, reducedDist: number): void { this.e.pp_cloth_set_lod_distances(this.handle, fullDist, reducedDist); }
  updateLodFromCamera(c: Vec3): SoftLod { return SOFT_LOD_FROM_CODE[this.e.pp_cloth_update_lod(this.handle, c[0], c[1], c[2])] ?? 'frozen'; }
  setLod(lod: SoftLod): void { this.e.pp_cloth_set_lod(this.handle, SOFT_LOD_CODE[lod]); }

  setAnchors(anchors: Float32Array): void {
    const ptr = this.ensureScratch(anchors.byteLength);
    new Float32Array(this.e.memory.buffer, ptr, anchors.length).set(anchors);
    this.e.pp_cloth_set_anchors(this.handle, ptr, anchors.length);
  }

  setCapsules(capsules: readonly CapsuleColliderSpec[]): void {
    if (capsules.length === 0) { this.e.pp_cloth_set_capsules(this.handle, 0, 0); return; }
    const flat = packCapsules(capsules);
    const ptr = this.ensureScratch(flat.byteLength);
    new Float32Array(this.e.memory.buffer, ptr, flat.length).set(flat);
    this.e.pp_cloth_set_capsules(this.handle, ptr, capsules.length);
  }

  step(dt: number): void { this.e.pp_cloth_step(this.handle, dt); }

  readPositions(out: Float32Array): number {
    const ptr = this.ensureScratch(out.byteLength);
    const count = this.e.pp_cloth_read_positions(this.handle, ptr, out.length);
    out.set(new Float32Array(this.e.memory.buffer, ptr, count * 3));
    return count;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.scratchPtr) this.e.pp_free(this.scratchPtr, this.scratchBytes);
    this.e.pp_cloth_destroy(this.handle);
  }
}

export class TsClothSim implements CoreClothLike {
  readonly backend = 'ts' as const;
  readonly particleCount: number;
  private pos: Float32Array;
  private prev: Float32Array;
  private anchor: Float32Array;
  private invMass: Float32Array;
  private maxDist: Float32Array;
  private drive: number;
  private damping: number;
  private rad: number;
  private wind: Vec3 = [0, 0, 0];
  private capsules: CapsuleColliderSpec[] = [];
  private cons: Array<{ a: number; b: number; rest: number; comp: number; bend: boolean }> = [];
  private lod: SoftLod = 'full';
  private fullDist: number;
  private reducedDist: number;

  constructor(desc: CoreClothGridDesc) {
    const n = desc.cols * desc.rows;
    this.particleCount = n;
    this.pos = new Float32Array(n * 3);
    this.pos.set(desc.points.subarray(0, n * 3));
    this.prev = this.pos.slice();
    this.anchor = this.pos.slice();
    this.invMass = new Float32Array(n);
    this.maxDist = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      this.invMass[k] = (desc.pins[k] ?? 0) >= 0.999 ? 0 : 1;
      this.maxDist[k] = Math.max(0, desc.maxDist[k] ?? 0.35);
    }
    this.drive = Math.max(0, Math.min(40, desc.drive ?? 2.0));
    this.damping = Math.max(0, Math.min(20, desc.damping ?? 3.5));
    this.rad = Math.max(0.002, desc.particleRadius ?? 0.012);
    this.fullDist = desc.fullDist ?? 12;
    this.reducedDist = desc.reducedDist ?? 30;

    const stretch = Math.max(0, desc.stretchCompliance ?? 1e-4);
    const bend = Math.max(0, desc.bendCompliance ?? 0.02);
    const id = (i: number, j: number) => j * desc.cols + (desc.wrapU ? i % desc.cols : i);
    const inU = (i: number) => !!desc.wrapU || i < desc.cols;
    const addLink = (a: number, b: number, comp: number, isBend: boolean) => {
      if (this.invMass[a] === 0 && this.invMass[b] === 0) return;
      const rest = Math.hypot(this.pos[b * 3] - this.pos[a * 3], this.pos[b * 3 + 1] - this.pos[a * 3 + 1], this.pos[b * 3 + 2] - this.pos[a * 3 + 2]);
      if (rest > 1e-6) this.cons.push({ a, b, rest, comp, bend: isBend });
    };
    for (let j = 0; j < desc.rows; j++) {
      for (let i = 0; i < desc.cols; i++) {
        if (inU(i + 1)) addLink(id(i, j), id(i + 1, j), stretch, false);
        if (j + 1 < desc.rows) addLink(id(i, j), id(i, j + 1), stretch, false);
        if (inU(i + 1) && j + 1 < desc.rows) {
          addLink(id(i, j), id(i + 1, j + 1), stretch * 4, false);
          addLink(id(i + 1, j), id(i, j + 1), stretch * 4, false);
        }
        if (inU(i + 2)) addLink(id(i, j), id(i + 2, j), bend, true);
        if (j + 2 < desc.rows) addLink(id(i, j), id(i, j + 2), bend, true);
      }
    }
  }

  setWind(w: Vec3): void { this.wind = [...w]; }
  setLodDistances(f: number, r: number): void { this.fullDist = Math.max(1, f); this.reducedDist = Math.max(this.fullDist, r); }
  updateLodFromCamera(c: Vec3): SoftLod {
    const d = Math.hypot(this.anchor[0] - c[0], this.anchor[1] - c[1], this.anchor[2] - c[2]);
    this.lod = lodFromDist(d, this.fullDist, this.reducedDist);
    return this.lod;
  }
  setLod(lod: SoftLod): void { this.lod = lod; }
  setAnchors(a: Float32Array): void { this.anchor.set(a.subarray(0, this.anchor.length)); }
  setCapsules(c: readonly CapsuleColliderSpec[]): void { this.capsules = [...c]; }

  step(dtRaw: number): void {
    const n = this.particleCount;
    if (n === 0) return;
    if (this.lod === 'frozen') {
      this.pos.set(this.anchor);
      this.prev.set(this.anchor);
      return;
    }
    const dt = Math.max(1 / 240, Math.min(1 / 20, dtRaw));
    const substeps = this.lod === 'full' ? 4 : 1;
    const solveBend = this.lod === 'full';
    const h = dt / substeps, h2 = h * h;
    const dampK = Math.exp(-this.damping * h);
    const pullK = Math.min(0.45, this.drive * 25 * h2);

    for (let s = 0; s < substeps; s++) {
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        if (this.invMass[i] === 0) {
          this.pos[o] = this.anchor[o]; this.pos[o + 1] = this.anchor[o + 1]; this.pos[o + 2] = this.anchor[o + 2];
          this.prev[o] = this.anchor[o]; this.prev[o + 1] = this.anchor[o + 1]; this.prev[o + 2] = this.anchor[o + 2];
          continue;
        }
        const px = this.pos[o], py = this.pos[o + 1], pz = this.pos[o + 2];
        const vx = (px - this.prev[o]) * dampK, vy = (py - this.prev[o + 1]) * dampK, vz = (pz - this.prev[o + 2]) * dampK;
        const ax = (this.wind[0] - vx / h) * 0.35;
        const ay = -9.81 + (this.wind[1] - vy / h) * 0.35;
        const az = (this.wind[2] - vz / h) * 0.35;
        let nx = px + vx + ax * h2, ny = py + vy + ay * h2, nz = pz + vz + az * h2;
        if (pullK > 0) {
          nx += (this.anchor[o] - nx) * pullK;
          ny += (this.anchor[o + 1] - ny) * pullK;
          nz += (this.anchor[o + 2] - nz) * pullK;
        }
        this.prev[o] = px; this.prev[o + 1] = py; this.prev[o + 2] = pz;
        this.pos[o] = nx; this.pos[o + 1] = ny; this.pos[o + 2] = nz;
      }

      for (const c of this.cons) {
        if (c.bend && !solveBend) continue;
        const wa = this.invMass[c.a], wb = this.invMass[c.b], ws = wa + wb;
        if (ws === 0) continue;
        const oa = c.a * 3, ob = c.b * 3;
        const dx = this.pos[ob] - this.pos[oa], dy = this.pos[ob + 1] - this.pos[oa + 1], dz = this.pos[ob + 2] - this.pos[oa + 2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-7) continue;
        const lam = -(len - c.rest) / (ws + c.comp / h2);
        const k = lam / len;
        if (wa > 0) { this.pos[oa] -= dx * k * wa; this.pos[oa + 1] -= dy * k * wa; this.pos[oa + 2] -= dz * k * wa; }
        if (wb > 0) { this.pos[ob] += dx * k * wb; this.pos[ob + 1] += dy * k * wb; this.pos[ob + 2] += dz * k * wb; }
      }

      for (let i = 0; i < n; i++) {
        if (this.invMass[i] === 0) continue;
        const o = i * 3;
        let px = this.pos[o], py = this.pos[o + 1], pz = this.pos[o + 2];
        for (const cap of this.capsules) {
          [px, py, pz] = pushOutCapsule(px, py, pz, this.rad, cap);
        }
        const md = this.maxDist[i];
        if (md > 0) {
          const dx = px - this.anchor[o], dy = py - this.anchor[o + 1], dz = pz - this.anchor[o + 2];
          const dsq = dx * dx + dy * dy + dz * dz;
          if (dsq > md * md) {
            const s = md / Math.sqrt(dsq);
            px = this.anchor[o] + dx * s; py = this.anchor[o + 1] + dy * s; pz = this.anchor[o + 2] + dz * s;
          }
        }
        this.pos[o] = px; this.pos[o + 1] = py; this.pos[o + 2] = pz;
      }
    }
  }

  readPositions(out: Float32Array): number {
    const count = Math.min(this.particleCount, (out.length / 3) | 0);
    out.set(this.pos.subarray(0, count * 3));
    return count;
  }

  dispose(): void { this.cons = []; this.capsules = []; }
}

export function createCoreClothSim(desc: CoreClothGridDesc, forceBackend?: 'wasm' | 'ts'): CoreClothLike {
  if (forceBackend === 'ts') return new TsClothSim(desc);
  if (forceBackend === 'wasm') return new WasmClothSim(desc);
  return physicsWasmLive() ? new WasmClothSim(desc) : new TsClothSim(desc);
}

// ── 2. Viscoelastic Flesh Oscillators (WASM + TS Fallback) ───────────────────────────────────

export class WasmFleshSystem implements CoreFleshLike {
  readonly backend = 'wasm' as const;
  private readonly e: PhysicsExports;
  private readonly handle: number;
  private scratchPtr = 0;
  private scratchBytes = 0;
  private disposed = false;

  constructor() {
    const e = getPhysicsWasmExports();
    if (!e) throw new Error('plajah-physics WASM module not initialized');
    this.e = e;
    this.handle = e.pp_flesh_create();
  }

  private ensureScratch(bytes: number): number {
    if (bytes > this.scratchBytes) {
      if (this.scratchPtr) this.e.pp_free(this.scratchPtr, this.scratchBytes);
      this.scratchBytes = bytes;
      this.scratchPtr = this.e.pp_alloc(bytes);
    }
    return this.scratchPtr;
  }

  addRegion(d: CoreFleshRegionDesc): number {
    return this.e.pp_flesh_add_region(this.handle, d.hz, d.zeta, d.maxSwing, d.amount);
  }
  injectShockwave(idx: number, imp: Vec3): void {
    this.e.pp_flesh_inject_shockwave(this.handle, idx, imp[0], imp[1], imp[2]);
  }
  updateLodFromCamera(bodyPos: Vec3, camPos: Vec3): SoftLod {
    return SOFT_LOD_FROM_CODE[this.e.pp_flesh_update_lod(this.handle, bodyPos[0], bodyPos[1], bodyPos[2], camPos[0], camPos[1], camPos[2])] ?? 'frozen';
  }
  step(dt: number, bonePositions: Float32Array): void {
    const ptr = this.ensureScratch(bonePositions.byteLength);
    new Float32Array(this.e.memory.buffer, ptr, bonePositions.length).set(bonePositions);
    this.e.pp_flesh_step(this.handle, dt, ptr, (bonePositions.length / 3) | 0);
  }
  readDisplacements(out: Float32Array): number {
    const ptr = this.ensureScratch(out.byteLength);
    const n = this.e.pp_flesh_read_displacements(this.handle, ptr, (out.length / 3) | 0);
    out.set(new Float32Array(this.e.memory.buffer, ptr, n * 3));
    return n;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.scratchPtr) this.e.pp_free(this.scratchPtr, this.scratchBytes);
    this.e.pp_flesh_destroy(this.handle);
  }
}

export class TsFleshSystem implements CoreFleshLike {
  readonly backend = 'ts' as const;
  private regions: Array<{
    hz: number; zeta: number; maxSwing: number; amount: number;
    dx: number; dy: number; dz: number; vx: number; vy: number; vz: number;
    lx: number; ly: number; lz: number; lvx: number; lvy: number; lvz: number; init: boolean;
  }> = [];
  private lod: SoftLod = 'full';

  addRegion(d: CoreFleshRegionDesc): number {
    this.regions.push({
      hz: Math.max(1, Math.min(20, d.hz)), zeta: Math.max(0.08, Math.min(1.5, d.zeta)),
      maxSwing: Math.max(0.001, d.maxSwing), amount: Math.max(0, d.amount),
      dx: 0, dy: 0, dz: 0, vx: 0, vy: 0, vz: 0, lx: 0, ly: 0, lz: 0, lvx: 0, lvy: 0, lvz: 0, init: false,
    });
    return this.regions.length - 1;
  }

  injectShockwave(idx: number, imp: Vec3): void {
    if (this.lod === 'frozen') return;
    const r = this.regions[idx];
    if (!r) return;
    r.vx += imp[0] * r.amount; r.vy += imp[1] * r.amount; r.vz += imp[2] * r.amount;
  }

  updateLodFromCamera(bp: Vec3, cp: Vec3): SoftLod {
    this.lod = lodFromDist(Math.hypot(bp[0] - cp[0], bp[1] - cp[1], bp[2] - cp[2]), 10, 24);
    return this.lod;
  }

  step(dtRaw: number, bonePositions: Float32Array): void {
    const dt = Math.max(1 / 240, Math.min(1 / 20, dtRaw));
    if (this.lod === 'frozen') {
      for (const r of this.regions) { r.dx = r.dy = r.dz = r.vx = r.vy = r.vz = 0; }
      return;
    }
    const substeps = this.lod === 'full' ? 2 : 1;
    const h = dt / substeps;
    const n = Math.min(this.regions.length, (bonePositions.length / 3) | 0);
    for (let i = 0; i < n; i++) {
      const r = this.regions[i], o = i * 3;
      const bpx = bonePositions[o], bpy = bonePositions[o + 1], bpz = bonePositions[o + 2];
      if (!r.init) { r.lx = bpx; r.ly = bpy; r.lz = bpz; r.init = true; continue; }
      const bvx = (bpx - r.lx) / dt, bvy = (bpy - r.ly) / dt, bvz = (bpz - r.lz) / dt;
      let bax = (bvx - r.lvx) / dt, bay = (bvy - r.lvy) / dt, baz = (bvz - r.lvz) / dt;
      const al = Math.hypot(bax, bay, baz);
      if (al > 60) { const s = 60 / al; bax *= s; bay *= s; baz *= s; }
      r.lx = bpx; r.ly = bpy; r.lz = bpz; r.lvx = bvx; r.lvy = bvy; r.lvz = bvz;

      const omega = 2 * Math.PI * r.hz, k = omega * omega, c = 2 * r.zeta * omega;
      const dax = -bax * 0.08 * r.amount;
      const day = -bay * 0.08 * r.amount - 9.81 * 0.004 * r.amount;
      const daz = -baz * 0.08 * r.amount;
      const maxS = Math.max(0.001, r.maxSwing * Math.max(0.1, r.amount));

      for (let s = 0; s < substeps; s++) {
        r.vx += (-k * r.dx - c * r.vx + dax) * h;
        r.vy += (-k * r.dy - c * r.vy + day) * h;
        r.vz += (-k * r.dz - c * r.vz + daz) * h;
        r.dx += r.vx * h; r.dy += r.vy * h; r.dz += r.vz * h;
        const dl = Math.hypot(r.dx, r.dy, r.dz);
        if (dl > maxS * 0.7) {
          const clamped = maxS * (0.7 + 0.3 * Math.tanh((dl - maxS * 0.7) / (maxS * 0.3)));
          const sc = clamped / dl;
          r.dx *= sc; r.dy *= sc; r.dz *= sc;
          const inv = 1 / Math.max(1e-6, clamped);
          const vOut = (r.vx * r.dx + r.vy * r.dy + r.vz * r.dz) * inv;
          if (vOut > 0) { r.vx -= r.dx * inv * vOut * 0.6; r.vy -= r.dy * inv * vOut * 0.6; r.vz -= r.dz * inv * vOut * 0.6; }
        }
      }
    }
  }

  readDisplacements(out: Float32Array): number {
    const n = Math.min(this.regions.length, (out.length / 3) | 0);
    for (let i = 0; i < n; i++) {
      out[i * 3] = this.regions[i].dx; out[i * 3 + 1] = this.regions[i].dy; out[i * 3 + 2] = this.regions[i].dz;
    }
    return n;
  }

  dispose(): void { this.regions = []; }
}

export function createCoreFleshSystem(forceBackend?: 'wasm' | 'ts'): CoreFleshLike {
  if (forceBackend === 'ts') return new TsFleshSystem();
  if (forceBackend === 'wasm') return new WasmFleshSystem();
  return physicsWasmLive() ? new WasmFleshSystem() : new TsFleshSystem();
}

// ── 3. Articulated Hair Strands (WASM + TS Fallback) ─────────────────────────────────────────

export class WasmHairSim implements CoreHairLike {
  readonly backend = 'wasm' as const;
  readonly particleCount: number;
  private readonly e: PhysicsExports;
  private readonly handle: number;
  private scratchPtr = 0;
  private scratchBytes = 0;
  private disposed = false;

  constructor(desc: CoreHairDesc) {
    const e = getPhysicsWasmExports();
    if (!e) throw new Error('plajah-physics WASM module not initialized');
    this.e = e;
    this.particleCount = desc.strands * desc.segsPerStrand;
    const bytes = desc.restPoints.byteLength;
    const ptr = e.pp_alloc(bytes);
    try {
      new Float32Array(e.memory.buffer, ptr, desc.restPoints.length).set(desc.restPoints);
      this.handle = e.pp_hair_create(
        desc.strands, desc.segsPerStrand, ptr,
        desc.stiffness ?? 0.35, desc.damping ?? 4.0, desc.strandRadius ?? 0.012,
      );
    } finally {
      e.pp_free(ptr, bytes);
    }
  }

  private ensureScratch(bytes: number): number {
    if (bytes > this.scratchBytes) {
      if (this.scratchPtr) this.e.pp_free(this.scratchPtr, this.scratchBytes);
      this.scratchBytes = bytes;
      this.scratchPtr = this.e.pp_alloc(bytes);
    }
    return this.scratchPtr;
  }

  setWind(w: Vec3): void { this.e.pp_hair_set_wind(this.handle, w[0], w[1], w[2]); }
  updateLodFromCamera(h: Vec3, c: Vec3): SoftLod {
    return SOFT_LOD_FROM_CODE[this.e.pp_hair_update_lod(this.handle, h[0], h[1], h[2], c[0], c[1], c[2])] ?? 'frozen';
  }
  setCapsules(capsules: readonly CapsuleColliderSpec[]): void {
    if (capsules.length === 0) { this.e.pp_hair_set_capsules(this.handle, 0, 0); return; }
    const flat = packCapsules(capsules);
    const ptr = this.ensureScratch(flat.byteLength);
    new Float32Array(this.e.memory.buffer, ptr, flat.length).set(flat);
    this.e.pp_hair_set_capsules(this.handle, ptr, capsules.length);
  }
  step(dt: number, headPos: Vec3, headRot: Quat): void {
    this.e.pp_hair_step(this.handle, dt, headPos[0], headPos[1], headPos[2], headRot[0], headRot[1], headRot[2], headRot[3]);
  }
  readPositions(out: Float32Array): number {
    const ptr = this.ensureScratch(out.byteLength);
    const n = this.e.pp_hair_read_positions(this.handle, ptr, out.length);
    out.set(new Float32Array(this.e.memory.buffer, ptr, n * 3));
    return n;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.scratchPtr) this.e.pp_free(this.scratchPtr, this.scratchBytes);
    this.e.pp_hair_destroy(this.handle);
  }
}

export class TsHairSim implements CoreHairLike {
  readonly backend = 'ts' as const;
  readonly particleCount: number;
  private strands: number;
  private segs: number;
  private pos: Float32Array;
  private prev: Float32Array;
  private rest: Float32Array;
  private segLen: Float32Array;
  private stiffness: number;
  private damping: number;
  private rad: number;
  private wind: Vec3 = [0, 0, 0];
  private capsules: CapsuleColliderSpec[] = [];
  private lod: SoftLod = 'full';
  private initialized = false;

  constructor(desc: CoreHairDesc) {
    this.strands = desc.strands;
    this.segs = desc.segsPerStrand;
    this.particleCount = desc.strands * desc.segsPerStrand;
    this.pos = desc.restPoints.slice(0, this.particleCount * 3);
    this.prev = this.pos.slice();
    this.rest = this.pos.slice();
    this.segLen = new Float32Array(this.particleCount);
    for (let s = 0; s < this.strands; s++) {
      const base = s * this.segs;
      for (let j = 1; j < this.segs; j++) {
        const a = (base + j - 1) * 3, b = (base + j) * 3;
        this.segLen[base + j] = Math.max(0.005, Math.hypot(this.rest[b] - this.rest[a], this.rest[b + 1] - this.rest[a + 1], this.rest[b + 2] - this.rest[a + 2]));
      }
    }
    this.stiffness = Math.max(0, Math.min(1, desc.stiffness ?? 0.35));
    this.damping = Math.max(0, Math.min(20, desc.damping ?? 4.0));
    this.rad = Math.max(0.003, desc.strandRadius ?? 0.012);
  }

  setWind(w: Vec3): void { this.wind = [...w]; }
  updateLodFromCamera(h: Vec3, c: Vec3): SoftLod {
    this.lod = lodFromDist(Math.hypot(h[0] - c[0], h[1] - c[1], h[2] - c[2]), 12, 28);
    return this.lod;
  }
  setCapsules(c: readonly CapsuleColliderSpec[]): void { this.capsules = [...c]; }

  step(dtRaw: number, headPos: Vec3, headRotRaw: Quat): void {
    const ql = Math.hypot(headRotRaw[0], headRotRaw[1], headRotRaw[2], headRotRaw[3]) || 1;
    const rot: Quat = [headRotRaw[0] / ql, headRotRaw[1] / ql, headRotRaw[2] / ql, headRotRaw[3] / ql];

    if (!this.initialized || this.lod === 'frozen') {
      for (let i = 0; i < this.particleCount; i++) {
        const o = i * 3;
        const r = rotQuat(rot, this.rest[o], this.rest[o + 1], this.rest[o + 2]);
        this.pos[o] = this.prev[o] = headPos[0] + r[0];
        this.pos[o + 1] = this.prev[o + 1] = headPos[1] + r[1];
        this.pos[o + 2] = this.prev[o + 2] = headPos[2] + r[2];
      }
      this.initialized = true;
      if (this.lod === 'frozen') return;
    }

    const dt = Math.max(1 / 240, Math.min(1 / 20, dtRaw));
    const substeps = this.lod === 'full' ? 3 : 1;
    const stride = this.lod === 'full' ? 1 : 2;
    const h = dt / substeps, h2 = h * h;
    const dampK = Math.exp(-this.damping * h);
    const stiffPull = Math.min(0.5, this.stiffness * 85 * h2);

    for (let sub = 0; sub < substeps; sub++) {
      for (let s = 0; s < this.strands; s += stride) {
        const base = s * this.segs, bo = base * 3;
        const rr = rotQuat(rot, this.rest[bo], this.rest[bo + 1], this.rest[bo + 2]);
        this.pos[bo] = this.prev[bo] = headPos[0] + rr[0];
        this.pos[bo + 1] = this.prev[bo + 1] = headPos[1] + rr[1];
        this.pos[bo + 2] = this.prev[bo + 2] = headPos[2] + rr[2];

        for (let j = 1; j < this.segs; j++) {
          const idx = base + j, o = idx * 3, po = (idx - 1) * 3;
          const px = this.pos[o], py = this.pos[o + 1], pz = this.pos[o + 2];
          const vx = (px - this.prev[o]) * dampK, vy = (py - this.prev[o + 1]) * dampK, vz = (pz - this.prev[o + 2]) * dampK;
          const rw = rotQuat(rot, this.rest[o], this.rest[o + 1], this.rest[o + 2]);
          const rwx = headPos[0] + rw[0], rwy = headPos[1] + rw[1], rwz = headPos[2] + rw[2];
          const tipT = j / (this.segs - 1);
          const ws = 0.5 + 0.5 * tipT;
          let nx = px + vx + this.wind[0] * ws * h2;
          let ny = py + vy + (-9.81 + this.wind[1] * ws) * h2;
          let nz = pz + vz + this.wind[2] * ws * h2;
          const lp = stiffPull * (1 - 0.55 * tipT);
          nx += (rwx - nx) * lp; ny += (rwy - ny) * lp; nz += (rwz - nz) * lp;

          for (const cap of this.capsules) {
            [nx, ny, nz] = pushOutCapsule(nx, ny, nz, this.rad, cap);
          }

          const dx = nx - this.pos[po], dy = ny - this.pos[po + 1], dz = nz - this.pos[po + 2];
          const dl = Math.hypot(dx, dy, dz), tl = this.segLen[idx];
          if (dl > 1e-7) { nx = this.pos[po] + (dx * tl) / dl; ny = this.pos[po + 1] + (dy * tl) / dl; nz = this.pos[po + 2] + (dz * tl) / dl; }
          else { nx = this.pos[po]; ny = this.pos[po + 1] - tl; nz = this.pos[po + 2]; }

          this.prev[o] = px; this.prev[o + 1] = py; this.prev[o + 2] = pz;
          this.pos[o] = nx; this.pos[o + 1] = ny; this.pos[o + 2] = nz;
        }
      }
    }

    if (stride === 2 && this.strands >= 2) {
      for (let s = 1; s < this.strands; s += 2) {
        const sp = s - 1, sn = s + 1 < this.strands ? s + 1 : 0;
        const b = s * this.segs, bp = sp * this.segs, bn = sn * this.segs;
        const r0 = rotQuat(rot, this.rest[b * 3], this.rest[b * 3 + 1], this.rest[b * 3 + 2]);
        this.pos[b * 3] = this.prev[b * 3] = headPos[0] + r0[0];
        this.pos[b * 3 + 1] = this.prev[b * 3 + 1] = headPos[1] + r0[1];
        this.pos[b * 3 + 2] = this.prev[b * 3 + 2] = headPos[2] + r0[2];
        for (let j = 1; j < this.segs; j++) {
          const op = (bp + j) * 3, on = (bn + j) * 3, om = (b + j) * 3;
          const rp = rotQuat(rot, this.rest[op], this.rest[op + 1], this.rest[op + 2]);
          const rn = rotQuat(rot, this.rest[on], this.rest[on + 1], this.rest[on + 2]);
          const rm = rotQuat(rot, this.rest[om], this.rest[om + 1], this.rest[om + 2]);
          const dpx = this.pos[op] - (headPos[0] + rp[0]), dpy = this.pos[op + 1] - (headPos[1] + rp[1]), dpz = this.pos[op + 2] - (headPos[2] + rp[2]);
          const dnx = this.pos[on] - (headPos[0] + rn[0]), dny = this.pos[on + 1] - (headPos[1] + rn[1]), dnz = this.pos[on + 2] - (headPos[2] + rn[2]);
          this.pos[om] = this.prev[om] = headPos[0] + rm[0] + 0.5 * (dpx + dnx);
          this.pos[om + 1] = this.prev[om + 1] = headPos[1] + rm[1] + 0.5 * (dpy + dny);
          this.pos[om + 2] = this.prev[om + 2] = headPos[2] + rm[2] + 0.5 * (dpz + dnz);
        }
      }
    }
  }

  readPositions(out: Float32Array): number {
    const n = Math.min(this.particleCount, (out.length / 3) | 0);
    out.set(this.pos.subarray(0, n * 3));
    return n;
  }

  dispose(): void { this.capsules = []; }
}

export function createCoreHairSim(desc: CoreHairDesc, forceBackend?: 'wasm' | 'ts'): CoreHairLike {
  if (forceBackend === 'ts') return new TsHairSim(desc);
  if (forceBackend === 'wasm') return new WasmHairSim(desc);
  return physicsWasmLive() ? new WasmHairSim(desc) : new TsHairSim(desc);
}

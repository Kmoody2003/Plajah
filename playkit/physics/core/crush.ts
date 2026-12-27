// playkit/physics/core/crush.ts
//
// Step 4: Sheet-Metal Campbell Crush, Moving-Plane Deformation, Hinged Detachable Panels,
// and Impact Shrapnel-to-GPU-Particle Routing.
//
// Dispatches mesh folding and Campbell curves to `rust/plajah-physics` WASM when live, with an
// exact deterministic TypeScript fallback. Completely game-agnostic.

import { MAT_ALUMINIUM, MAT_GLASS, MAT_RUBBER, MAT_STEEL, type PhysicsMaterialId } from './materials';
import type { PlajahParticleSystem } from './particles';
import type { Vec3 } from './solverTs';
import { getPhysicsWasmExports, physicsWasmLive } from './wasmHost';

export type CrushZoneName = 'front' | 'rear' | 'left' | 'right';

export const CRUSH_ZONE_FRONT = 0;
export const CRUSH_ZONE_REAR = 1;
export const CRUSH_ZONE_LEFT = 2;
export const CRUSH_ZONE_RIGHT = 3;

export type CrushZoneId = 0 | 1 | 2 | 3;

export interface CampbellCoeff {
  /** Yield force per metre of contact width (N/m). */
  a: number;
  /** Crush stiffness per metre^2 of contact width (N/m^2). */
  b: number;
  /** Maximum fold depth (m). */
  maxDepth: number;
}

/** Baseline steel sheet-metal Campbell coefficients (front/rear rails stiff, side doors soft). */
export const DEFAULT_CAMPBELL: Record<CrushZoneName, CampbellCoeff> = {
  front: { a: 35_000, b: 1_100_000, maxDepth: 0.85 },
  rear: { a: 30_000, b: 900_000, maxDepth: 0.75 },
  left: { a: 15_000, b: 450_000, maxDepth: 0.32 },
  right: { a: 15_000, b: 450_000, maxDepth: 0.32 },
};

const ZONE_NAMES: readonly CrushZoneName[] = ['front', 'rear', 'left', 'right'];

export function crushZoneToId(zone: CrushZoneName | CrushZoneId): CrushZoneId {
  if (typeof zone === 'number') {
    return (zone <= 0 ? 0 : zone >= 3 ? 3 : zone) as CrushZoneId;
  }
  switch (zone) {
    case 'front': return 0;
    case 'rear': return 1;
    case 'left': return 2;
    case 'right': return 3;
  }
}

export function crushZoneFromId(id: number): CrushZoneName {
  return ZONE_NAMES[id <= 0 ? 0 : id >= 3 ? 3 : id] ?? 'right';
}

export function campbellForMaterial(
  zone: CrushZoneName | CrushZoneId,
  materialId: PhysicsMaterialId = MAT_STEEL,
): CampbellCoeff {
  const base = DEFAULT_CAMPBELL[typeof zone === 'number' ? crushZoneFromId(zone) : zone];
  const scale = materialId === MAT_ALUMINIUM ? 0.68 : 1.0;
  return { a: base.a * scale, b: base.b * scale, maxDepth: base.maxDepth };
}

/** Crush depth (m) for absorbed energy (J) over contact width (m). */
export function campbellCrush(
  energyJ: number,
  widthM: number,
  zone: CrushZoneName | CrushZoneId = 'front',
  materialId: PhysicsMaterialId = MAT_STEEL,
  forceBackend?: 'wasm' | 'ts',
): number {
  const zid = crushZoneToId(zone);
  if (forceBackend !== 'ts' && (forceBackend === 'wasm' || physicsWasmLive())) {
    const e = getPhysicsWasmExports();
    if (e) return e.pp_campbell_crush(energyJ, widthM, zid, materialId);
  }
  if (!(energyJ > 0)) return 0;
  const c = campbellForMaterial(zid, materialId);
  const w = Math.max(0.3, widthM);
  const ePerW = energyJ / w;
  const depth = (-c.a + Math.sqrt(c.a * c.a + 2 * c.b * ePerW)) / c.b;
  return Math.max(0, Math.min(c.maxDepth, depth));
}

/** Inverse Campbell curve below `maxDepth`: energy (J) to fold `depthM` over `widthM`. */
export function campbellEnergy(
  depthM: number,
  widthM: number,
  zone: CrushZoneName | CrushZoneId = 'front',
  materialId: PhysicsMaterialId = MAT_STEEL,
  forceBackend?: 'wasm' | 'ts',
): number {
  const zid = crushZoneToId(zone);
  if (forceBackend !== 'ts' && (forceBackend === 'wasm' || physicsWasmLive())) {
    const e = getPhysicsWasmExports();
    if (e) return e.pp_campbell_energy(depthM, widthM, zid, materialId);
  }
  if (!(depthM > 0)) return 0;
  const c = campbellForMaterial(zid, materialId);
  return (c.a * depthM + 0.5 * c.b * depthM * depthM) * Math.max(0.3, widthM);
}

/** Classify local-space impact `(lx, lz)` (+Z forward, +X left) into a structural crush zone. */
export function zoneOf(lx: number, lz: number): CrushZoneName {
  if (Math.abs(lz) >= Math.abs(lx) * 0.8) {
    return lz >= 0 ? 'front' : 'rear';
  }
  return lx >= 0 ? 'left' : 'right';
}

/** Inward unit direction for a structural crush zone (+Z forward, +X left). */
export function zoneDir(zone: CrushZoneName): Vec3 {
  switch (zone) {
    case 'front': return [0, 0, -1];
    case 'rear': return [0, 0, 1];
    case 'left': return [-1, 0, 0];
    case 'right': return [1, 0, 0];
  }
}

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

export interface CrushPlaneOptions {
  /** Impact contact point on the mesh in local space. */
  point: Vec3;
  /** Inward unit crush direction. */
  direction: Vec3;
  /** Target fold depth (m). */
  depth: number;
  /** Lateral influence radius (m). */
  radius: number;
  /** Sheet-metal buckling ripple amplitude (default 0.08). */
  buckle?: number;
  /** Outer protrusion capture distance ahead of the contact plane (default 0.35). */
  outer?: number;
  forceBackend?: 'wasm' | 'ts';
}

/** Pure TypeScript mirror of `rust/plajah-physics/src/crush.rs::crush_plane`. */
export function crushPlaneTs(positions: Float32Array, opts: CrushPlaneOptions): number {
  const r = opts.radius;
  const r2Max = r * r;
  const depth = opts.depth;
  if (r2Max <= 1e-12 || depth <= 0) return 0;

  const [px, py, pz] = opts.point;
  const [dx, dy, dz] = opts.direction;
  const buckle = opts.buckle ?? 0.08;
  const outer = opts.outer ?? 0.35;

  let ux = -dz;
  let uy = 0;
  let uz = dx;
  if (Math.abs(ux) + Math.abs(uz) < 1e-6) {
    ux = 1;
    uy = 0;
    uz = 0;
  }
  const uLen = Math.hypot(ux, uy, uz);
  ux /= uLen;
  uz /= uLen;

  let moved = 0;
  for (let o = 0; o + 2 < positions.length; o += 3) {
    const vx = positions[o];
    const vy = positions[o + 1];
    const vz = positions[o + 2];

    const rx = vx - px;
    const ry = vy - py;
    const rz = vz - pz;
    const s = rx * dx + ry * dy + rz * dz;
    if (s < -outer || s > depth) continue;

    const lx = rx - s * dx;
    const ly = (ry - s * dy) * 1.3;
    const lz = rz - s * dz;
    const r2 = lx * lx + ly * ly + lz * lz;
    if (r2 >= r2Max) continue;

    const q = 1 - r2 / r2Max;
    const dPlane = depth * q * q;
    if (s >= dPlane - 1e-4) continue;

    const push = dPlane - s;
    const n = hash3(vx * 13.1, vy * 13.1, vz * 13.1) - 0.5;
    const ripple = Math.sin(Math.sqrt(r2) * 26 + n * 2) * push * buckle;
    positions[o] = Math.fround(vx + dx * push + ux * ripple * 0.4);
    positions[o + 1] = Math.fround(vy + dy * push + ripple * 0.6 + n * push * buckle * 0.7);
    positions[o + 2] = Math.fround(vz + dz * push + uz * ripple * 0.4);
    moved++;
  }
  return moved;
}

/**
 * Fold interleaved xyz mesh positions in place against a moving crush plane with quartic
 * lateral falloff and buckle ripples. Uses Rust/WASM when live, exact TS fallback otherwise.
 * Returns the number of vertices displaced.
 */
export function crushPlaneCore(positions: Float32Array, opts: CrushPlaneOptions): number {
  if (opts.forceBackend !== 'ts' && (opts.forceBackend === 'wasm' || physicsWasmLive())) {
    const e = getPhysicsWasmExports();
    if (e) {
      const bytes = positions.byteLength;
      if (bytes < 12) return 0;
      const ptr = e.pp_alloc(bytes);
      try {
        new Float32Array(e.memory.buffer, ptr, positions.length).set(positions);
        const moved = e.pp_crush_plane(
          ptr,
          positions.length,
          opts.point[0], opts.point[1], opts.point[2],
          opts.direction[0], opts.direction[1], opts.direction[2],
          opts.depth,
          opts.radius,
          opts.buckle ?? 0.08,
          opts.outer ?? 0.35,
        );
        positions.set(new Float32Array(e.memory.buffer, ptr, positions.length));
        return moved;
      } finally {
        e.pp_free(ptr, bytes);
      }
    }
  }
  return crushPlaneTs(positions, opts);
}

// ── Hinged Detachable Panels (Hood / Bumper / Door / Trunk / Fender) ─────────────────────────

export interface DetachablePanelSpec {
  id: string;
  zone: CrushZoneName;
  /** Crush depth at which the panel starts bending on its hinge (m). */
  bendAt: number;
  /** Crush depth at which the hinge tears off completely (m). */
  detachAt: number;
  /** Hinge rotation axis in local space. */
  hingeAxis: Vec3;
  /** Maximum bend angle before detachment (rad). */
  maxBendRad: number;
  /** Mass of the panel once detached into a dynamic rigid body (kg). */
  massKg: number;
  /** Approximate half-extents for rigid-body handoff once torn off (m). */
  halfExtents: Vec3;
  materialId?: PhysicsMaterialId;
}

export interface DetachablePanelState {
  spec: DetachablePanelSpec;
  bendRad: number;
  detached: boolean;
}

export interface PanelStepResult {
  bendRad: number;
  justDetached: boolean;
  detached: boolean;
}

/** Update a hinged sheet-metal panel given accumulated zone crush depth and hit energy (J). */
export function stepDetachablePanel(
  state: DetachablePanelState,
  zoneCrushDepth: number,
  hitEnergyJ: number,
): PanelStepResult {
  if (state.detached) {
    return { bendRad: state.bendRad, justDetached: false, detached: true };
  }
  const s = state.spec;
  const span = Math.max(0.05, s.detachAt - s.bendAt);
  const t = Math.max(0, Math.min(1, (zoneCrushDepth - s.bendAt) / span));
  state.bendRad = Math.max(state.bendRad, t * s.maxBendRad);

  const energyFactor = hitEnergyJ > 45_000 ? 0.85 : 1.0;
  if (zoneCrushDepth >= s.detachAt * energyFactor) {
    state.detached = true;
    return { bendRad: state.bendRad, justDetached: true, detached: true };
  }
  return { bendRad: state.bendRad, justDetached: false, detached: false };
}

// ── Impact Shrapnel Routing: Small Flakes/Glass/Bolts -> GPU Particles, Heavy Panels -> CPU ──

export interface ShrapnelBurstSpec {
  worldPoint: Vec3;
  worldNormal: Vec3;
  impactSpeed: number;
  energyJ: number;
  paintRgb?: number;
  glassHit?: boolean;
  trimHit?: boolean;
  detachedPanels?: Array<{
    spec: DetachablePanelSpec;
    worldPos: Vec3;
    carrierVel: Vec3;
  }>;
}

export interface DetachedPanelHandoff {
  id: string;
  materialId: PhysicsMaterialId;
  massKg: number;
  halfExtents: Vec3;
  pos: Vec3;
  vel: Vec3;
  angVel: Vec3;
}

export interface ShrapnelBurstResult {
  gpuParticlesSpawned: number;
  heavyPanels: DetachedPanelHandoff[];
}

/**
 * Route sheet-metal impact shrapnel cleanly across the Step 3/4 boundary:
 * - Paint flakes, glass shards, fasteners/bolts, sparks, and trim chips go straight into the
 *   shared `PlajahParticleSystem` (GPU compute / deterministic CPU Render Mode).
 * - Heavy detached panels (bumpers, hoods, doors) are returned as `DetachedPanelHandoff[]` for
 *   the CPU rigid-body solver so they tumble and collide properly on the ground.
 */
export function emitShrapnelBurstToParticles(
  particles: PlajahParticleSystem,
  spec: ShrapnelBurstSpec,
): ShrapnelBurstResult {
  const severity = Math.max(0.15, Math.min(1.0, spec.energyJ / 40_000));
  const baseSpeed = Math.max(2.5, Math.min(18, spec.impactSpeed * 0.65));
  let total = 0;

  // 1. Metallic sparks
  total += particles.emit({
    position: spec.worldPoint,
    normal: spec.worldNormal,
    speedMin: baseSpeed * 0.7,
    speedMax: baseSpeed * 1.6,
    spreadRad: 1.05,
    count: Math.round(10 + 28 * severity),
    lifeMin: 0.25,
    lifeMax: 0.65,
    sizeMin: 0.015,
    sizeMax: 0.035,
    cue: 'spark',
    tintRgb: 0xffd07a,
    bounce: 0.55,
  });

  // 2. Paint flakes (painted sheet metal)
  total += particles.emit({
    position: spec.worldPoint,
    normal: spec.worldNormal,
    speedMin: baseSpeed * 0.35,
    speedMax: baseSpeed * 0.95,
    spreadRad: 1.25,
    count: Math.round(8 + 20 * severity),
    lifeMin: 0.9,
    lifeMax: 2.2,
    sizeMin: 0.02,
    sizeMax: 0.055,
    cue: 'chip',
    tintRgb: spec.paintRgb ?? 0xc83232,
    bounce: 0.28,
  });

  // 3. Fasteners / bolts / clips
  total += particles.emit({
    position: spec.worldPoint,
    normal: spec.worldNormal,
    speedMin: baseSpeed * 0.45,
    speedMax: baseSpeed * 1.15,
    spreadRad: 1.1,
    count: Math.round(3 + 8 * severity),
    lifeMin: 1.2,
    lifeMax: 2.8,
    sizeMin: 0.012,
    sizeMax: 0.025,
    cue: 'chip',
    tintRgb: 0x6f7680,
    bounce: 0.42,
  });

  // 4. Optional shattered tempered glass shards
  if (spec.glassHit) {
    total += particles.emit({
      position: spec.worldPoint,
      normal: spec.worldNormal,
      speedMin: baseSpeed * 0.5,
      speedMax: baseSpeed * 1.3,
      spreadRad: 1.35,
      count: Math.round(14 + 34 * severity),
      lifeMin: 1.0,
      lifeMax: 2.6,
      sizeMin: 0.015,
      sizeMax: 0.045,
      cue: 'splinter',
      tintRgb: 0xcbe8f6,
      bounce: 0.35,
    });
  }

  // 5. Optional plastic trim / grille fragments
  if (spec.trimHit) {
    total += particles.emit({
      position: spec.worldPoint,
      normal: spec.worldNormal,
      speedMin: baseSpeed * 0.3,
      speedMax: baseSpeed * 0.85,
      spreadRad: 1.2,
      count: Math.round(6 + 14 * severity),
      lifeMin: 1.2,
      lifeMax: 2.8,
      sizeMin: 0.03,
      sizeMax: 0.08,
      cue: 'chip',
      tintRgb: 0x25282c,
      bounce: 0.22,
    });
  }

  const heavyPanels: DetachedPanelHandoff[] = [];
  if (spec.detachedPanels) {
    const [nx, ny, nz] = spec.worldNormal;
    for (let i = 0; i < spec.detachedPanels.length; i++) {
      const p = spec.detachedPanels[i];
      const kick = Math.max(2.0, Math.min(9.0, spec.impactSpeed * 0.35));
      heavyPanels.push({
        id: p.spec.id,
        materialId: p.spec.materialId ?? (spec.trimHit ? MAT_RUBBER : spec.glassHit ? MAT_GLASS : MAT_STEEL),
        massKg: p.spec.massKg,
        halfExtents: [...p.spec.halfExtents],
        pos: [...p.worldPos],
        vel: [
          p.carrierVel[0] + nx * kick,
          p.carrierVel[1] + Math.max(1.8, Math.abs(ny) * kick + 2.2),
          p.carrierVel[2] + nz * kick,
        ],
        angVel: [
          (i % 2 === 0 ? 1 : -1) * (2.5 + severity * 4.5),
          (i % 3 === 0 ? 1 : -1) * (1.8 + severity * 3.0),
          (2.0 + severity * 3.5),
        ],
      });
    }
  }

  return { gpuParticlesSpawned: total, heavyPanels };
}

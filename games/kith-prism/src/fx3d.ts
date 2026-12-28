// games/kith-prism/src/fx3d.ts
//
// Energetic GPU-friendly 3D visual effects for Kith Prism:
// - Pooled instanced crystal shatter shards (1 draw call for hundreds of sparkling 3D gems!)
// - Hard-drop plasma trails & shockwave rings
// - Golden liberation light columns on cage break & Kith escape
// - Hollow Warden floating Sentinel + telegraphed warning laser curtain + Corruption Sweep beam
// - Electric cyan-gold shield deflection sparks + camera trauma shake envelope

import * as THREE from 'three';
import {
  COLS_PER_FACE,
  FACES,
  ROWS,
  TOTAL_COLS,
  type GridCoord,
  type PrismEvent,
  type WardenState,
} from '../../../playkit/physics/kithPrism';

export const CELL_SIZE = 1.0;
export const CORE_HALF = 3.0;
export const FACE_DIST = 3.52;
export const TOWER_BASE_Y = 0.52;

export interface TowerPose {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  tangent: THREE.Vector3;
  yaw: number;
}

/**
 * Maps any continuous prism coordinate `(col in [0, 24), row)` to tower-local 3D position & orientation.
 * Smoothly curves around the 4 beveled corners when fractional `col` crosses face boundaries (e.g. 5.0..6.0).
 */
export function prismCellToTowerLocal(col: number, row: number, extraRadial = 0, out?: TowerPose): TowerPose {
  const c = ((col % TOTAL_COLS) + TOTAL_COLS) % TOTAL_COLS;
  const face = Math.floor(c / COLS_PER_FACE);
  const lc = c - face * COLS_PER_FACE;
  const y = TOWER_BASE_Y + row * CELL_SIZE;
  const rad = FACE_DIST + extraRadial;

  const pose: TowerPose = out ?? {
    position: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    yaw: 0,
  };

  if (lc <= COLS_PER_FACE - 1) {
    const theta = face * (Math.PI / 2);
    const nx = Math.sin(theta);
    const nz = Math.cos(theta);
    const tx = Math.cos(theta);
    const tz = -Math.sin(theta);
    const u = (lc - 2.5) * CELL_SIZE;
    pose.position.set(tx * u + nx * rad, y, tz * u + nz * rad);
    pose.normal.set(nx, 0, nz);
    pose.tangent.set(tx, 0, tz);
    pose.yaw = theta;
    return pose;
  }

  // Smoothly wrap around the 3D corner between face `face` (lc=5) and `(face+1)%4` (lc=0)
  const t = lc - (COLS_PER_FACE - 1); // 0..1
  const t0 = face * (Math.PI / 2);
  const t1 = (face + 1) * (Math.PI / 2);
  const p0x = Math.cos(t0) * 2.5 + Math.sin(t0) * rad;
  const p0z = -Math.sin(t0) * 2.5 + Math.cos(t0) * rad;
  const p1x = Math.cos(t1) * -2.5 + Math.sin(t1) * rad;
  const p1z = -Math.sin(t1) * -2.5 + Math.cos(t1) * rad;

  const yaw = t0 + t * (Math.PI / 2);
  const nx = Math.sin(yaw);
  const nz = Math.cos(yaw);
  const bulge = Math.sin(t * Math.PI) * 0.34;

  pose.position.set(
    p0x + (p1x - p0x) * t + nx * bulge,
    y,
    p0z + (p1z - p0z) * t + nz * bulge,
  );
  pose.normal.set(nx, 0, nz);
  pose.tangent.set(Math.cos(yaw), 0, -Math.sin(yaw));
  pose.yaw = yaw;
  return pose;
}

interface ShardParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
  age: number;
  life: number;
  gravity: number;
  color: THREE.Color;
}

interface ShockRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
}

interface LightColumn {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  baseRadius: number;
}

export class PrismFxSystem {
  readonly group = new THREE.Group();
  readonly wardenGroup = new THREE.Group();

  private readonly maxShards: number;
  private readonly shards: ShardParticle[] = [];
  private readonly shardMesh: THREE.InstancedMesh;
  private shardCursor = 0;

  private readonly rings: ShockRing[] = [];
  private ringCursor = 0;

  private readonly columns: LightColumn[] = [];
  private colCursor = 0;

  // Hollow Warden sentinel & sweep visual elements
  private readonly wardenEyePivot = new THREE.Group();
  private readonly wardenCoreMat: THREE.MeshStandardMaterial;
  private readonly wardenRing1: THREE.Mesh;
  private readonly wardenRing2: THREE.Mesh;
  private readonly warningStrips: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
  private readonly beamStrips: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
  private readonly beamHalo: THREE.Mesh;
  private readonly beamHaloMat: THREE.MeshBasicMaterial;

  // Camera impact feel
  shakeTrauma = 0;
  zoomPunch = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly tmpPose: TowerPose = {
    position: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    tangent: new THREE.Vector3(),
    yaw: 0,
  };
  private wardenCurrentYaw = 0;

  constructor(isMobile: boolean) {
    this.group.name = 'prism-fx';
    this.maxShards = isMobile ? 160 : 320;

    // 1. Pooled instanced crystal shatter shards (single draw call)
    const shardGeo = new THREE.OctahedronGeometry(0.18, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.16,
      metalness: 0.35,
      emissive: 0x333344,
      emissiveIntensity: 0.55,
    });
    this.shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, this.maxShards);
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shardMesh.frustumCulled = false;

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const initColor = new THREE.Color(0x32e6ff);
    for (let i = 0; i < this.maxShards; i++) {
      this.shards.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 1,
        age: 0,
        life: 1,
        gravity: -14,
        color: initColor.clone(),
      });
      this.shardMesh.setMatrixAt(i, zeroMat);
      this.shardMesh.setColorAt(i, initColor);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
    this.group.add(this.shardMesh);

    // 2. Pooled shockwave rings
    const ringGeo = new THREE.TorusGeometry(0.65, 0.055, 8, 28);
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38f2ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, mat, active: false, age: 0, life: 0.5, startScale: 0.5, endScale: 3.2 });
    }

    // 3. Pooled vertical energy columns (hard-drop plasma streaks & golden liberation beams)
    const colGeo = new THREE.CylinderGeometry(0.32, 0.44, 1.0, 10, 1, true);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffdf7a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(colGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.columns.push({ mesh, mat, active: false, age: 0, life: 0.5, baseRadius: 1 });
    }

    // 4. Hollow Warden Sentinel perched ominously above the tower
    this.wardenEyePivot.position.set(0, TOWER_BASE_Y + ROWS * CELL_SIZE + 1.95, 0);
    this.wardenGroup.add(this.wardenEyePivot);

    const obsidianMat = new THREE.MeshStandardMaterial({
      color: 0x160b24,
      roughness: 0.25,
      metalness: 0.85,
      emissive: 0x2c0720,
      emissiveIntensity: 0.65,
    });
    this.wardenCoreMat = new THREE.MeshStandardMaterial({
      color: 0xff2a6d,
      emissive: 0xff1f5a,
      emissiveIntensity: 2.2,
      roughness: 0.15,
      metalness: 0.2,
    });

    const eyeCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 1), this.wardenCoreMat);
    this.wardenEyePivot.add(eyeCore);

    this.wardenRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.11, 8, 24), obsidianMat);
    this.wardenRing1.rotation.x = Math.PI * 0.35;
    this.wardenEyePivot.add(this.wardenRing1);

    this.wardenRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.08, 8, 6), obsidianMat);
    this.wardenRing2.rotation.y = Math.PI * 0.25;
    this.wardenEyePivot.add(this.wardenRing2);

    // 4 crimson crown spikes around the sentinel
    const spikeGeo = new THREE.ConeGeometry(0.2, 0.95, 4);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const sp = new THREE.Mesh(spikeGeo, obsidianMat);
      sp.position.set(Math.sin(a) * 1.45, 0.22, Math.cos(a) * 1.45);
      sp.rotation.z = -Math.sin(a) * 0.4;
      sp.rotation.x = Math.cos(a) * 0.4;
      this.wardenEyePivot.add(sp);
    }

    // Telegraphed red warning curtains & full Corruption Sweep beams (1 per column around the prism)
    const stripGeo = new THREE.PlaneGeometry(0.96, ROWS * CELL_SIZE + 0.8);
    const beamGeo = new THREE.BoxGeometry(0.94, ROWS * CELL_SIZE + 2.4, 1.38);
    for (let c = 0; c < TOTAL_COLS; c++) {
      const pose = prismCellToTowerLocal(c, (ROWS - 1) * 0.5, 0.55);
      const wMat = new THREE.MeshBasicMaterial({
        color: 0xff285c,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const wMesh = new THREE.Mesh(stripGeo, wMat);
      wMesh.position.copy(pose.position);
      wMesh.rotation.y = pose.yaw;
      wMesh.visible = false;
      this.wardenGroup.add(wMesh);
      this.warningStrips.push({ mesh: wMesh, mat: wMat });

      const bPose = prismCellToTowerLocal(c, (ROWS - 1) * 0.5, 0.05);
      const bMat = new THREE.MeshBasicMaterial({
        color: 0xff2266,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const bMesh = new THREE.Mesh(beamGeo, bMat);
      bMesh.position.copy(bPose.position);
      bMesh.rotation.y = bPose.yaw;
      bMesh.visible = false;
      this.wardenGroup.add(bMesh);
      this.beamStrips.push({ mesh: bMesh, mat: bMat });
    }

    // Sweeping horizontal halo ring during active Warden beam
    this.beamHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff3b7d,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.beamHalo = new THREE.Mesh(new THREE.TorusGeometry(4.45, 0.14, 10, 40), this.beamHaloMat);
    this.beamHalo.rotation.x = Math.PI / 2;
    this.beamHalo.visible = false;
    this.wardenGroup.add(this.beamHalo);

    this.group.add(this.wardenGroup);
  }

  private emitShard(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: string | number,
    scale = 1,
    life = 0.75,
    gravity = -13.5,
  ): void {
    const p = this.shards[this.shardCursor];
    this.shardCursor = (this.shardCursor + 1) % this.maxShards;
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    p.rotVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
    p.scale = scale;
    p.age = 0;
    p.life = life;
    p.gravity = gravity;
    p.color.set(colorHex);
    this.shardMesh.setColorAt(this.shardCursor === 0 ? this.maxShards - 1 : this.shardCursor - 1, p.color);
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
  }

  private emitRing(
    pos: THREE.Vector3,
    yaw: number,
    colorHex: string | number,
    startScale: number,
    endScale: number,
    life = 0.55,
    horizontal = false,
  ): void {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    r.active = true;
    r.age = 0;
    r.life = life;
    r.startScale = startScale;
    r.endScale = endScale;
    r.mat.color.set(colorHex);
    r.mat.opacity = 0.95;
    r.mesh.position.copy(pos);
    r.mesh.rotation.set(horizontal ? Math.PI / 2 : 0, horizontal ? 0 : yaw, 0);
    r.mesh.scale.setScalar(startScale);
    r.mesh.visible = true;
  }

  private emitColumn(
    pos: THREE.Vector3,
    height: number,
    colorHex: string | number,
    radius = 0.85,
    life = 0.55,
  ): void {
    const c = this.columns[this.colCursor];
    this.colCursor = (this.colCursor + 1) % this.columns.length;
    c.active = true;
    c.age = 0;
    c.life = life;
    c.baseRadius = radius;
    c.mat.color.set(colorHex);
    c.mat.opacity = 0.82;
    c.mesh.position.copy(pos);
    c.mesh.scale.set(radius, height, radius);
    c.mesh.visible = true;
  }

  burstAtCell(col: number, row: number, colorHex: string | number, count = 14, speed = 5.2, upwardBias = 2.6): void {
    const pose = prismCellToTowerLocal(col, row, 0.2, this.tmpPose);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.85);
      const vel = new THREE.Vector3(
        pose.normal.x * spd * 0.85 + pose.tangent.x * Math.cos(a) * spd * 0.75,
        upwardBias + Math.sin(a) * spd * 0.65 + Math.random() * 2.2,
        pose.normal.z * spd * 0.85 + pose.tangent.z * Math.cos(a) * spd * 0.75,
      );
      this.emitShard(
        pose.position.clone().addScaledVector(pose.normal, (Math.random() - 0.3) * 0.3),
        vel,
        colorHex,
        0.7 + Math.random() * 0.75,
        0.55 + Math.random() * 0.45,
      );
    }
  }

  triggerHardDrop(cells: GridCoord[], distance: number, colorHex: string): void {
    const trailH = Math.max(1.6, Math.min(10, distance * 0.85));
    for (const cell of cells) {
      const pose = prismCellToTowerLocal(cell.col, cell.row, 0.08);
      this.emitColumn(
        new THREE.Vector3(pose.position.x, pose.position.y + trailH * 0.45, pose.position.z),
        trailH,
        colorHex,
        0.65,
        0.34,
      );
      this.burstAtCell(cell.col, cell.row, colorHex, 5, 3.6, 1.8);
    }
    if (cells.length > 0) {
      const mid = cells[Math.floor(cells.length / 2)];
      const p = prismCellToTowerLocal(mid.col, mid.row, 0.32);
      this.emitRing(p.position, p.yaw, colorHex, 0.55, 2.5, 0.38);
    }
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.28 + Math.min(0.25, distance * 0.025));
    this.zoomPunch = Math.min(1, this.zoomPunch + 0.25);
  }

  triggerFaceClear(face: number, rows: number[]): void {
    const startCol = face * COLS_PER_FACE;
    for (const r of rows) {
      for (let i = 0; i < COLS_PER_FACE; i++) {
        this.burstAtCell(startCol + i, r, i % 2 === 0 ? '#50f5ff' : '#ffd866', 7, 6.2, 3.0);
      }
      const center = prismCellToTowerLocal(startCol + 2.5, r, 0.45);
      this.emitRing(center.position, center.yaw, '#64f6ff', 0.8, 5.2, 0.58);
    }
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.35 + rows.length * 0.14);
    this.zoomPunch = Math.min(1, this.zoomPunch + 0.45);
  }

  triggerPrismRing(row: number): void {
    for (let c = 0; c < TOTAL_COLS; c += 2) {
      this.burstAtCell(c, row, c % 4 === 0 ? '#ffe066' : '#32f2ff', 8, 7.6, 3.8);
    }
    this.emitRing(new THREE.Vector3(0, TOWER_BASE_Y + row * CELL_SIZE, 0), 0, '#ffe066', 4.4, 9.2, 0.82, true);
    this.emitRing(new THREE.Vector3(0, TOWER_BASE_Y + row * CELL_SIZE + 0.3, 0), 0, '#38f2ff', 4.1, 8.6, 0.72, true);
    this.shakeTrauma = 1.0;
    this.zoomPunch = 0.85;
  }

  triggerCageBreak(col: number, row: number): void {
    const pose = prismCellToTowerLocal(col, row, 0.25);
    this.burstAtCell(col, row, '#ff3d8b', 18, 6.5, 3.4);
    this.burstAtCell(col, row, '#ffe478', 16, 5.8, 4.4);
    this.emitRing(pose.position, pose.yaw, '#ffe478', 0.45, 3.8, 0.65);
    this.emitColumn(
      new THREE.Vector3(pose.position.x, pose.position.y + 4.0, pose.position.z),
      9.0,
      '#ffe57f',
      1.05,
      0.85,
    );
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.58);
    this.zoomPunch = Math.min(1, this.zoomPunch + 0.52);
  }

  triggerShieldBlock(col: number, row: number): void {
    const pose = prismCellToTowerLocal(col, row, 0.55);
    this.burstAtCell(col, row, '#2ef5e8', 22, 8.2, 3.8);
    this.burstAtCell(col, row, '#ffe680', 16, 7.4, 4.2);
    this.emitRing(pose.position, pose.yaw, '#2ef5e8', 0.7, 4.6, 0.65);
    this.emitRing(pose.position, pose.yaw, '#ffe680', 0.4, 3.4, 0.52);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.52);
    this.zoomPunch = Math.min(1, this.zoomPunch + 0.4);
  }

  triggerPhasePulse(col: number, row: number): void {
    const pose = prismCellToTowerLocal(col, row, 0.3);
    this.emitRing(new THREE.Vector3(0, pose.position.y, 0), 0, '#38f8ec', 3.8, 10.5, 0.9, true);
    this.burstAtCell(col, row, '#38f8ec', 20, 7.2, 5.2);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.42);
  }

  triggerKithEscape(col: number, row: number): void {
    const pose = prismCellToTowerLocal(col, row, 0.35);
    this.burstAtCell(col, row, '#ffe880', 22, 6.4, 5.8);
    this.burstAtCell(col, row, '#72f7ff', 14, 5.4, 4.5);
    this.emitRing(pose.position, pose.yaw, '#ffe880', 0.5, 4.2, 0.72);
    this.emitColumn(
      new THREE.Vector3(pose.position.x, pose.position.y + 4.5, pose.position.z),
      10.0,
      '#fff099',
      1.15,
      0.92,
    );
    this.zoomPunch = Math.min(1, this.zoomPunch + 0.55);
  }

  consumeEvents(events: PrismEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'hardDrop':
          this.triggerHardDrop(ev.cells, ev.distance, ev.color);
          break;
        case 'faceClear':
          this.triggerFaceClear(ev.face, ev.rows);
          break;
        case 'prismRing':
          this.triggerPrismRing(ev.row);
          break;
        case 'cageHit':
          this.burstAtCell(ev.col, ev.row, '#ff4d88', 12, 4.6, 2.2);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.25);
          break;
        case 'cageBreak':
          this.triggerCageBreak(ev.col, ev.row);
          break;
        case 'forcefieldPlaced':
          for (const cell of ev.cells) {
            this.burstAtCell(cell.col, cell.row, '#2ef5e8', 8, 4.5, 2.5);
          }
          break;
        case 'shieldBlock':
          this.triggerShieldBlock(ev.col, ev.row);
          break;
        case 'phasePulse':
          this.triggerPhasePulse(ev.col, ev.row);
          break;
        case 'kithEscaped':
          this.triggerKithEscape(ev.col, ev.row);
          break;
        case 'wardenSweep':
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.65);
          break;
        default:
          break;
      }
    }
  }

  update(dt: number, elapsed: number, warden: WardenState): void {
    // Decay camera impact
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.9);
    this.zoomPunch = Math.max(0, this.zoomPunch - dt * 2.4);

    // Update instanced shards
    let dirtyShards = false;
    for (let i = 0; i < this.maxShards; i++) {
      const p = this.shards[i];
      if (!p.active) continue;
      dirtyShards = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.shardMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      const t = p.age / p.life;
      p.vel.y += p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot.x += p.rotVel.x * dt;
      p.rot.y += p.rotVel.y * dt;
      p.rot.z += p.rotVel.z * dt;
      const s = p.scale * (1 - t * t);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.copy(p.rot);
      this.dummy.scale.setScalar(Math.max(0.001, s));
      this.dummy.updateMatrix();
      this.shardMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (dirtyShards) this.shardMesh.instanceMatrix.needsUpdate = true;

    // Update shockwave rings
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.age / r.life;
      const ease = 1 - (1 - t) * (1 - t);
      r.mesh.scale.setScalar(r.startScale + (r.endScale - r.startScale) * ease);
      r.mat.opacity = (1 - t) * 0.92;
    }

    // Update light columns
    for (const c of this.columns) {
      if (!c.active) continue;
      c.age += dt;
      if (c.age >= c.life) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      const t = c.age / c.life;
      const rad = c.baseRadius * (1 + t * 0.55);
      c.mesh.scale.x = rad;
      c.mesh.scale.z = rad;
      c.mat.opacity = (1 - t) * 0.78;
    }

    // Update Hollow Warden sentinel & sweep visual curtains
    this.wardenGroup.visible = warden.enabled;
    if (!warden.enabled) return;

    const targetYaw = warden.targetFace * (Math.PI / 2);
    let diff = targetYaw - this.wardenCurrentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.wardenCurrentYaw += diff * Math.min(1, dt * 4.5);

    const orbitRad = warden.warning || warden.activeBeamTimer > 0 ? 3.9 : 2.8;
    const hoverY = TOWER_BASE_Y + ROWS * CELL_SIZE + 2.0 + Math.sin(elapsed * 2.1) * 0.25;
    this.wardenEyePivot.position.set(
      Math.sin(this.wardenCurrentYaw) * orbitRad,
      hoverY,
      Math.cos(this.wardenCurrentYaw) * orbitRad,
    );
    this.wardenRing1.rotation.z = elapsed * (warden.warning ? 4.2 : 1.1);
    this.wardenRing2.rotation.x = elapsed * (warden.warning ? -3.6 : -0.9);

    const frozen = warden.phaseFreezeTimer > 0;
    if (frozen) {
      this.wardenCoreMat.color.setHex(0x38f5ff);
      this.wardenCoreMat.emissive.setHex(0x2ef5e8);
      this.wardenCoreMat.emissiveIntensity = 1.7 + Math.sin(elapsed * 8) * 0.4;
    } else if (warden.activeBeamTimer > 0) {
      this.wardenCoreMat.color.setHex(0xff55aa);
      this.wardenCoreMat.emissive.setHex(0xff1455);
      this.wardenCoreMat.emissiveIntensity = 4.5;
    } else if (warden.warning) {
      this.wardenCoreMat.color.setHex(0xff2a5a);
      this.wardenCoreMat.emissive.setHex(0xff1038);
      this.wardenCoreMat.emissiveIntensity = 2.6 + Math.sin(elapsed * 18) * 1.1;
    } else {
      this.wardenCoreMat.color.setHex(0xb82068);
      this.wardenCoreMat.emissive.setHex(0x881048);
      this.wardenCoreMat.emissiveIntensity = 1.4;
    }

    const warnSet = warden.warning && !frozen ? new Set(warden.sweepCols) : null;
    const beamSet = warden.activeBeamTimer > 0 ? new Set(warden.activeBeamCols) : null;
    const warnPulse = 0.14 + Math.abs(Math.sin(elapsed * 11)) * 0.24;
    const beamFade = Math.min(1, warden.activeBeamTimer / 0.85);

    for (let c = 0; c < TOTAL_COLS; c++) {
      const ws = this.warningStrips[c];
      if (warnSet && warnSet.has(c)) {
        ws.mesh.visible = true;
        ws.mat.opacity = warnPulse;
      } else {
        ws.mesh.visible = false;
      }

      const bs = this.beamStrips[c];
      if (beamSet && beamSet.has(c)) {
        bs.mesh.visible = true;
        bs.mat.opacity = beamFade * (0.58 + Math.sin(elapsed * 40 + c) * 0.16);
      } else {
        bs.mesh.visible = false;
      }
    }

    if (warden.activeBeamTimer > 0) {
      this.beamHalo.visible = true;
      const sweepT = 1 - Math.min(1, warden.activeBeamTimer / 1.25);
      this.beamHalo.position.y = TOWER_BASE_Y + (1 - sweepT) * ROWS * CELL_SIZE;
      this.beamHaloMat.opacity = beamFade * 0.88;
    } else {
      this.beamHalo.visible = false;
    }
  }
}

export function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export { FACES };

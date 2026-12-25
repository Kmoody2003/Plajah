// Crashes per driving model (Settings > Driving):
//   Classic    — unchanged: the old dent kit only (region.ts kitStep's classic path).
//   Arcade     — the same handling feel, more show: deeper dents, sparks off every scrape and hit, grit and dust at the contact, more debris.
//   Simulation — full on: the derby's Campbell crush (destruction/crush.ts) folds the real body shell by the energy the hit took, the hit
//                bleeds speed the way crushed metal does, and a bent car drives bent (pull to the damaged side, power and top speed lost).
//
// Sparks are one InstancedMesh of thin additive streaks (toneMapped off, so bloom catches them); everything else reuses existing pieces.

import * as THREE from 'three';
import { CrushLedger, CAMPBELL, zoneOf, type Zone } from './destruction/crush';
import { Crushable } from './destruction/derbyFx';
import type { CrushEvent } from './destruction/derbyPhysics';
import type { CarKit } from './carKit';

export type CrashMode = 'classic' | 'arcade' | 'simulation';

// ------------------------------------------------------------------ sparks

const SPARK_MAX = 320;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Color();
const Z = new THREE.Vector3(0, 0, 1);

export class Sparks {
  readonly mesh: THREE.InstancedMesh;
  private pos = new Float32Array(SPARK_MAX * 3);
  private vel = new Float32Array(SPARK_MAX * 3);
  private life = new Float32Array(SPARK_MAX);
  private life0 = new Float32Array(SPARK_MAX);
  private head = 0;
  private live = 0;
  constructor() {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, SPARK_MAX);
    this.mesh.name = 'crash-sparks';
    this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    _m.makeScale(0, 0, 0);
    for (let i = 0; i < SPARK_MAX; i++) { this.mesh.setMatrixAt(i, _m); this.mesh.setColorAt(i, _c.setRGB(0, 0, 0)); }
    this.mesh.count = SPARK_MAX;
  }

  /** n sparks from `at`, thrown back along the car's travel and out along (ox, oz) (unit, away from the obstacle), plus the car's own velocity */
  spawn(at: THREE.Vector3, carVel: THREE.Vector3, ox: number, oz: number, n: number, heat = 1): void {
    const sp = Math.hypot(carVel.x, carVel.z);
    for (let k = 0; k < n; k++) {
      const i = this.head; this.head = (this.head + 1) % SPARK_MAX;
      const o = i * 3;
      this.pos[o] = at.x + (Math.random() - 0.5) * 0.25; this.pos[o + 1] = at.y + (Math.random() - 0.3) * 0.2; this.pos[o + 2] = at.z + (Math.random() - 0.5) * 0.25;
      // they leave the contact slower than the car (the metal drags them) and fan out sideways and up
      const drag = 0.45 + Math.random() * 0.4, fan = (1.5 + Math.random() * 4.5) * (0.6 + Math.min(1, sp / 30));
      this.vel[o] = carVel.x * drag + ox * fan + (Math.random() - 0.5) * 3;
      this.vel[o + 1] = 0.8 + Math.random() * 3.2;
      this.vel[o + 2] = carVel.z * drag + oz * fan + (Math.random() - 0.5) * 3;
      this.life[i] = this.life0[i] = (0.18 + Math.random() * 0.45) * (0.7 + 0.5 * heat);
    }
    this.live = Math.min(SPARK_MAX, this.live + n);
  }

  update(dt: number, ground: (x: number, z: number) => number): void {
    if (this.live <= 0) return;
    let alive = 0;
    for (let i = 0; i < SPARK_MAX; i++) {
      if (this.life[i] <= 0) continue;
      const o = i * 3;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, _m); continue; }
      alive++;
      this.vel[o + 1] -= 9.81 * dt;
      const k = Math.exp(-dt * 1.6);                       // air drag on a hot fleck
      this.vel[o] *= k; this.vel[o + 2] *= k;
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      const g = ground(this.pos[o], this.pos[o + 2]);
      if (this.pos[o + 1] < g + 0.02) { this.pos[o + 1] = g + 0.02; if (this.vel[o + 1] < 0) this.vel[o + 1] *= -0.32; this.vel[o] *= 0.7; this.vel[o + 2] *= 0.7; }
      const t = this.life[i] / this.life0[i];             // 1 fresh .. 0 dead
      _d.set(this.vel[o], this.vel[o + 1], this.vel[o + 2]);
      const v = _d.length();
      if (v > 1e-3) _q.setFromUnitVectors(Z, _d.multiplyScalar(1 / v)); else _q.identity();
      const len = 0.04 + Math.min(0.55, v * 0.022);       // streak length: motion over ~1/45 s
      const w = 0.012 + 0.01 * t;
      _s.set(w, w, len);
      _p.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]);
      this.mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
      // white-yellow when fresh, orange then deep red as it cools (additive: dimming is fading)
      const b = Math.min(1, t * 1.6);
      this.mesh.setColorAt(i, _c.setRGB(3.2 * b, (0.55 + 1.9 * t) * b, (0.12 + 1.1 * t * t) * b));
    }
    this.live = alive;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ simulation crush on any kitted car

const ZONE_IN: Record<Zone, [number, number]> = { front: [0, -1], rear: [0, 1], left: [-1, 0], right: [1, 0] };

/** one car's real crush: the derby's ledger and fold over the kit's own body meshes; keeps the untouched shell for a repair */
export class SimCrash {
  readonly ledger = new CrushLedger([]);
  private readonly fold: Crushable;
  private readonly orig = new Map<THREE.BufferGeometry, { p: Float32Array; n: Float32Array | null }>();
  /** remember the untouched shape of any shell that joined the car since (the replay's best body) */
  private readonly keep: () => void;
  private readonly half: { w: number; l: number; h: number };
  /** which way a bent nose pulls (-1 right .. +1 left), from where the front hits landed */
  pullSide = 0;
  constructor(root: THREE.Object3D, kit: CarKit) {
    this.fold = new Crushable(root, kit.bodyMeshes);
    const z = kit.zones;
    this.half = { w: Math.max(0.6, z.left.max.x), l: Math.max(1.5, z.front.max.z), h: Math.max(1, z.left.max.y) };
    this.keep = () => { for (const m of kit.bodyMeshes) {
      const g = m.geometry;
      if (this.orig.has(g)) continue;
      const p = g.getAttribute('position') as THREE.BufferAttribute, n = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
      this.orig.set(g, { p: Float32Array.from(p.array as ArrayLike<number>), n: n ? Float32Array.from(n.array as ArrayLike<number>) : null });
    } };
    this.keep();
  }

  /**
   * a hit from car-frame direction (hx, hz) toward the obstacle (x left, z nose), carrying energy E (J) at closing speed `closing` (m/s).
   * Returns the zone, the crush it added (m) and the struck point (car frame).
   */
  hit(hx: number, hz: number, E: number, closing: number, now: number): { zone: Zone; added: number; depth: number; point: THREE.Vector3 } | null {
    const n = Math.hypot(hx, hz);
    if (n < 1e-6 || !(E > 0)) return null;
    hx /= n; hz /= n;
    const zone = zoneOf(hx, hz);
    const width = zone === 'front' || zone === 'rear' ? Math.min(1.7, 0.7 + closing * 0.06) : Math.min(1.6, 0.8 + closing * 0.05);
    const { added } = this.ledger.add(zone, E, width);
    const depth = this.ledger.crush[zone];
    if (zone === 'front') this.pullSide = Math.max(-1, Math.min(1, this.pullSide * 0.6 + hx * 1.5));   // an offset hit bends that corner back
    const { w, l } = this.half;
    const px = zone === 'left' ? w : zone === 'right' ? -w : Math.max(-w, Math.min(w, hx * w * 1.4));
    const pz = zone === 'front' ? l : zone === 'rear' ? -l : Math.max(-l, Math.min(l, hz * l * 1.2));
    const point = new THREE.Vector3(px, 0.55, pz);
    if (added > 0.002) {
      this.keep();
      const [dx, dz] = ZONE_IN[zone];
      const ev: CrushEvent = { car: 0, other: -1, zone, lx: px, ly: 0.55, lz: pz, dx, dz, depth, added, radius: Math.min(0.95, 0.45 + width * 0.3), energy: E, closing, torn: [] };
      this.fold.crush(ev, now);
    }
    return { zone, added, depth, point };
  }

  /** 0..1 how wrecked each part of the car's driving is */
  front(): number { return this.ledger.crush.front / CAMPBELL.front.max; }
  sides(): number { return (this.ledger.crush.left - this.ledger.crush.right) / CAMPBELL.left.max; }

  flush(now: number): void { this.fold.flush(now); }

  repair(): void {
    for (const [g, o] of this.orig) {
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      (p.array as Float32Array).set(o.p); p.needsUpdate = true;
      const n = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
      if (n && o.n) { (n.array as Float32Array).set(o.n); n.needsUpdate = true; }
      g.computeBoundingSphere();
    }
    for (const k of Object.keys(this.ledger.crush) as Zone[]) { this.ledger.crush[k] = 0; this.ledger.energy[k] = 0; }
    this.pullSide = 0;
  }
}

const sims = new WeakMap<CarKit, SimCrash>();
/** the car's SimCrash, made on its first hit (a car that never crashes never copies its shell) */
export function simCrashFor(root: THREE.Object3D, kit: CarKit): SimCrash {
  let s = sims.get(kit);
  if (!s) { s = new SimCrash(root, kit); sims.set(kit, s); }
  return s;
}
/** the car's SimCrash if it has been hit at all */
export function simCrashPeek(kit: CarKit): SimCrash | undefined { return sims.get(kit); }
/** put a car's shell back (the KeyR reset): the sim crush and the kit dents both */
export function repairCar(kit: CarKit | undefined): void {
  if (!kit) return;
  kit.damage.repair();
  sims.get(kit)?.repair();
}

/** effective mass (kg) one car brings to a hit with an obstacle `otherMass` times its weight (walls: Infinity) */
export function hitEnergy(m: number, dv: number, otherMass = Infinity): number {
  const mu = Number.isFinite(otherMass) ? (m * m * otherMass) / (m + m * otherMass) : m;   // reduced mass of the pair
  return 0.5 * mu * dv * dv;
}

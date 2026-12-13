// Things that float on core/ocean.ts.
//
// · Floater: a hull's heave, pitch and roll. It samples the sea under the bow, the stern and both sides and eases
//   toward the plane through them like a mass on a spring (long heavy ships answer slowly and ride through the
//   short chop; a small boat answers every wave). Moving hulls also squat at the stern and lift the bow.
// · FloatingDebris: planks, barrels, crates and spars from a broken ship: one instanced draw per shape, each piece
//   riding the swell, drifting on the wind and the waves' orbit, spinning slowly, burning pieces giving off smoke.
import * as THREE from 'three/webgpu';
import type { Ocean } from './ocean';

export interface Surface {
  heightAt(x: number, z: number): number;
  normalAt?(x: number, z: number, out?: THREE.Vector3): THREE.Vector3;
  flowAt?(x: number, z: number, out?: THREE.Vector3): THREE.Vector3;
}

export class Floater {
  y = 0; vy = 0; pitch = 0; vp = 0; roll = 0; vr = 0;
  /** Extra heel (e.g. a sinking ship lists), radians; extra settling (m). */
  list = 0; settle = 0;
  private init = false;
  /**
   * @param len hull length, @param beam hull width (the sample spread)
   * @param k   spring (1/s²): ~2.5 a heavy ship, ~9 a small boat; @param damp damping (1/s)
   */
  constructor(public len: number, public beam: number, public k = 6, public damp = 3.2) {}

  /** Ease toward the water under the hull at (x, z) facing `yaw`; `speed` (m/s) squats the stern. */
  update(dt: number, sea: Surface, x: number, z: number, yaw: number, speed = 0) {
    const s = Math.sin(yaw), c = Math.cos(yaw), hl = this.len * 0.42, hb = this.beam * 0.48;
    const at = (lx: number, lz: number) => sea.heightAt(x + lx * c + lz * s, z - lx * s + lz * c);
    const bow = at(0, hl), stern = at(0, -hl), port = at(hb, 0), stb = at(-hb, 0), mid = at(0, 0);
    const ty = (bow + stern + port + stb + mid * 2) / 6 - this.settle;
    const tp = Math.atan2(bow - stern, hl * 2) + Math.min(0.06, speed * 0.008);
    const tr = Math.atan2(port - stb, hb * 2) + this.list;
    if (!this.init) { this.y = ty; this.pitch = tp; this.roll = tr; this.init = true; return; }
    const h = Math.min(dt, 1 / 30);
    for (let i = 0; i < 2; i++) {
      this.vy += (this.k * (ty - this.y) - this.damp * this.vy) * h * 0.5; this.y += this.vy * h * 0.5;
      this.vp += (this.k * 1.3 * (tp - this.pitch) - this.damp * this.vp) * h * 0.5; this.pitch += this.vp * h * 0.5;
      this.vr += (this.k * 0.8 * (tr - this.roll) - this.damp * 0.7 * this.vr) * h * 0.5; this.roll += this.vr * h * 0.5;
    }
  }
  /** Put a hull group on the water: `draft` is how far the group's origin sits below the waterline. */
  apply(o: THREE.Object3D, x: number, z: number, yaw: number, draft = 0) {
    o.position.set(x, this.y - draft, z);
    o.rotation.set(-this.pitch, yaw, this.roll, 'YXZ');
  }
  /** How fast the hull is rising or falling (a slam into a wave sends spray). */
  get slam() { return Math.max(0, -this.vy); }
}

// ── Debris ─────────────────────────────────────────────────────────────────────────────────────────────
interface Piece { kind: number; p: THREE.Vector3; v: THREE.Vector3; yaw: number; spin: number; tilt: number; ph: number; life: number; burn: number; sink: number }

export class FloatingDebris {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private pieces: Piece[] = [];
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private s = new THREE.Vector3(1, 1, 1);
  private n = new THREE.Vector3(); private f = new THREE.Vector3(); private up = new THREE.Vector3(0, 1, 0); private qn = new THREE.Quaternion();
  /** Smoke from burning pieces, if a sink is given: (world position, strength 0…1). */
  smoke: ((p: THREE.Vector3, k: number) => void) | null = null;

  constructor(private sea: Surface, mats: { wood: THREE.Material; dark: THREE.Material; rope?: THREE.Material }, private max = 90) {
    const shapes: [THREE.BufferGeometry, THREE.Material][] = [
      [new THREE.BoxGeometry(0.32, 0.07, 3.2), mats.wood],                                  // plank
      [new THREE.BoxGeometry(0.28, 0.12, 5.5), mats.dark],                                  // a length of rail
      [new THREE.CylinderGeometry(0.3, 0.3, 0.8, 10).rotateZ(Math.PI / 2), mats.dark],      // barrel on its side
      [new THREE.BoxGeometry(0.7, 0.55, 0.7), mats.wood],                                   // crate
      [new THREE.CylinderGeometry(0.09, 0.12, 7, 6).rotateX(Math.PI / 2), mats.dark],       // spar
      [new THREE.CylinderGeometry(0.28, 0.32, 0.65, 8).rotateZ(Math.PI / 2), mats.rope ?? mats.wood], // rice bale
    ];
    for (const [g, m] of shapes) {
      const im = new THREE.InstancedMesh(g, m, max); im.count = 0; im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true;
      this.meshes.push(im); this.group.add(im);
    }
  }

  /** Scatter `n` pieces from a point (a ship breaking up), with a push outward of `force` m/s. */
  burst(at: THREE.Vector3, n: number, force = 1.5, spread = 3, burning = 0.6) {
    for (let i = 0; i < n; i++) {
      if (this.pieces.length >= this.max * 3) this.pieces.shift();
      const a = Math.random() * Math.PI * 2, r = Math.random() * spread;
      this.pieces.push({ kind: (Math.random() * this.meshes.length) | 0, p: new THREE.Vector3(at.x + Math.cos(a) * r, at.y, at.z + Math.sin(a) * r),
        v: new THREE.Vector3(Math.cos(a) * force * (0.4 + Math.random()), 0, Math.sin(a) * force * (0.4 + Math.random())),
        yaw: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.6, tilt: (Math.random() - 0.5) * 0.3, ph: Math.random() * 6.28,
        life: 150 + Math.random() * 90, burn: Math.random() < burning ? 8 + Math.random() * 22 : 0, sink: 0 });
    }
  }
  /** A few pieces laid where they float (flotsam in a harbour). */
  place(at: THREE.Vector3, kind?: number) {
    this.pieces.push({ kind: kind ?? (Math.random() * this.meshes.length) | 0, p: at.clone(), v: new THREE.Vector3(), yaw: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.1,
      tilt: (Math.random() - 0.5) * 0.2, ph: Math.random() * 6.28, life: Infinity, burn: 0, sink: 0 });
  }

  update(dt: number, wind: THREE.Vector2, camera: THREE.Vector3) {
    const counts = this.meshes.map(() => 0);
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const pc = this.pieces[i];
      pc.life -= dt;
      if (pc.life < 0) { pc.sink += dt * 0.25; if (pc.sink > 1) { this.pieces.splice(i, 1); continue; } }
      // drift: the outward push dies away; the wind and the waves' orbit carry it on
      pc.v.multiplyScalar(Math.exp(-dt * 0.35));
      const fl = this.sea.flowAt?.(pc.p.x, pc.p.z, this.f);
      pc.p.x += (pc.v.x + wind.x * 0.12 + (fl ? fl.x * 0.5 : 0)) * dt;
      pc.p.z += (pc.v.z + wind.y * 0.12 + (fl ? fl.z * 0.5 : 0)) * dt;
      pc.yaw += pc.spin * dt;
      const h = this.sea.heightAt(pc.p.x, pc.p.z);
      pc.p.y = h - 0.05 - pc.sink * 0.8 + Math.sin(pc.ph + pc.life * 2.1) * 0.015;
      if (pc.burn > 0) { pc.burn -= dt; this.smoke?.(pc.p, Math.min(1, pc.burn / 8)); }
      if (pc.p.distanceToSquared(camera) > 360 * 360) continue;   // far flotsam isn't drawn
      const im = this.meshes[pc.kind], k = counts[pc.kind]++;
      if (k >= this.max) continue;
      // lie on the water's slope
      const nn = this.sea.normalAt ? this.sea.normalAt(pc.p.x, pc.p.z, this.n) : this.n.set(0, 1, 0);
      this.qn.setFromUnitVectors(this.up, nn);
      this.e.set(pc.tilt, pc.yaw, 0, 'YXZ'); this.q.setFromEuler(this.e).premultiply(this.qn);
      this.m4.compose(pc.p, this.q, this.s);
      im.setMatrixAt(k, this.m4);
    }
    this.meshes.forEach((im, i) => { im.count = Math.min(this.max, counts[i]); im.instanceMatrix.needsUpdate = true; });
  }
  get count() { return this.pieces.length; }
}

/** Convenience: the ocean as a debris/floater surface. */
export const oceanSurface = (o: Ocean): Surface => o;

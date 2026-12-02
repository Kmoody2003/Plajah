import * as THREE from 'three';
import type { PlayerAvatar } from '../avatar/playerAvatar';

// On foot: the player gets out of the vehicle (F in free roam) and walks, runs and jumps; the vehicle stays where it was left. W walks, Shift runs, S steps
// back, A / D turn, Space jumps. Steeper than about 45 degrees cannot be climbed; water slows a wade and the walker stops at swimming depth. The figure is
// a jointed body whose legs and arms swing with the stride, its pace matched to the speed. When the player's Plajah avatar
// (made in the Character Designer, avatar/playerAvatar.ts) has loaded, the walker wears it instead of the capsule figure.

export interface WalkInput { fwd: number; back: number; turn: number; run: boolean; jump: boolean }
export interface WalkWorld {
  ground: (x: number, z: number) => number;
  /** the water surface over a point, if there is any (sea, river, a marsh pool) */
  water: (x: number, z: number) => number | null;
  /** solid things (walls, buildings) that push the walker back: depth and the way into the wall */
  wall?: (x: number, y: number, z: number) => { d: number; ux: number; uz: number };
}

interface Limb { upper: THREE.Group; lower: THREE.Group }

function part(geo: THREE.BufferGeometry, mat: THREE.Material, y: number, parent: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = true; parent.add(m); return m;
}
function limb(parent: THREE.Object3D, x: number, y: number, upperLen: number, lowerLen: number, r: number, matU: THREE.Material, matL: THREE.Material, foot?: THREE.Material): Limb {
  const upper = new THREE.Group(); upper.position.set(x, y, 0); parent.add(upper);
  part(new THREE.CapsuleGeometry(r, upperLen - 2 * r, 4, 8), matU, -upperLen / 2, upper);
  const lower = new THREE.Group(); lower.position.y = -upperLen; upper.add(lower);
  part(new THREE.CapsuleGeometry(r * 0.85, lowerLen - 2 * r, 4, 8), matL, -lowerLen / 2, lower);
  if (foot) { const f = part(new THREE.BoxGeometry(r * 2.1, r * 1.3, r * 4.2), foot, -lowerLen, lower); f.position.z = r * 1.2; }
  return { upper, lower };
}

export class Walker {
  active = false;
  readonly pos = new THREE.Vector3();
  yaw = 0; speed = 0; vy = 0; grounded = true; stamina = 1; wade = 0;
  readonly mesh = new THREE.Group();
  private hips = new THREE.Group(); private torso = new THREE.Group();
  private legs: Limb[]; private arms: Limb[];
  private phase = 0;
  private avatar: PlayerAvatar | null = null;
  private clock = 0;
  constructor(shirt = 0x2a5aa8) {
    const skin = new THREE.MeshStandardMaterial({ color: 0xc89a7a, roughness: 0.6 }), top = new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.75 });
    const jeans = new THREE.MeshStandardMaterial({ color: 0x2b3446, roughness: 0.85 }), boot = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.7 }), hair = new THREE.MeshStandardMaterial({ color: 0x2a1c14, roughness: 0.9 });
    this.mesh.name = 'walker';
    this.hips.position.y = 0.95; this.mesh.add(this.hips);
    part(new THREE.BoxGeometry(0.34, 0.16, 0.2), jeans, 0, this.hips);
    this.torso.position.y = 0.06; this.hips.add(this.torso);
    part(new THREE.CapsuleGeometry(0.17, 0.3, 4, 10), top, 0.27, this.torso).scale.set(1.12, 1, 0.72);
    part(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), skin, 0.56, this.torso);
    part(new THREE.SphereGeometry(0.115, 14, 12), skin, 0.7, this.torso);
    part(new THREE.SphereGeometry(0.12, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0.72, this.torso);
    this.legs = [-0.1, 0.1].map((x) => limb(this.hips, x, -0.04, 0.45, 0.45, 0.065, jeans, jeans, boot));
    this.arms = [-0.24, 0.24].map((x) => limb(this.torso, x, 0.5, 0.29, 0.27, 0.045, top, skin));
    this.mesh.visible = false;
    if (typeof window !== 'undefined' && !location.search.includes('noavatar')) {
      void import('../avatar/playerAvatar').then((m) => m.createPlayerAvatar()).then((av) => {
        if (!av) return;
        this.avatar = av;
        this.hips.visible = false;                                                    // the capsule figure stays as the fallback
        this.mesh.add(av.root);
      }).catch(() => { /* keep the capsule figure */ });
    }
  }

  /** get out beside the vehicle (on its left, the driver's door) */
  exit(x: number, y: number, z: number, yaw: number, ground: (x: number, z: number) => number): void {
    const lx = Math.cos(yaw), lz = -Math.sin(yaw);
    this.pos.set(x + lx * 1.9, 0, z + lz * 1.9); this.pos.y = ground(this.pos.x, this.pos.z);
    this.yaw = yaw; this.speed = 0; this.vy = 0; this.grounded = true; this.active = true; this.mesh.visible = true;
  }
  leave(): void { this.active = false; this.mesh.visible = false; }

  step(dt: number, inp: WalkInput, w: WalkWorld): void {
    if (!this.active) return;
    this.yaw += inp.turn * 2.6 * dt;
    const canRun = inp.run && this.stamina > 0.05 && inp.fwd > 0;
    const water = w.water(this.pos.x, this.pos.z), g0 = w.ground(this.pos.x, this.pos.z);
    this.wade = water !== null ? Math.max(0, water - g0) : 0;
    const wadeK = 1 - 0.65 * Math.min(1, this.wade / 0.9);
    const want = (inp.fwd > 0 ? (canRun ? 6.2 : 1.9) : 0) - (inp.back > 0 ? 1.4 : 0);
    this.speed += (want * wadeK - this.speed) * Math.min(1, dt * (Math.abs(want) > Math.abs(this.speed) ? 6 : 9));
    this.stamina = Math.max(0, Math.min(1, this.stamina + (canRun && Math.abs(this.speed) > 3 ? -dt / 14 : dt / 6)));
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let nx = this.pos.x + fx * this.speed * dt, nz = this.pos.z + fz * this.speed * dt;
    // too steep (over about 45 degrees) or too deep (swimming depth) to go on: stay put
    const g1 = w.ground(nx, nz), step = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    const wat1 = w.water(nx, nz), deep = wat1 !== null && wat1 - g1 > 1.25;
    if ((step > 1e-4 && (g1 - g0) / step > 1.0 && this.grounded) || deep) { nx = this.pos.x; nz = this.pos.z; this.speed *= 0.3; }
    this.pos.x = nx; this.pos.z = nz;
    if (w.wall) {
      const h = w.wall(this.pos.x, this.pos.y + 0.9, this.pos.z);
      if (h.d > 0) { this.pos.x -= h.ux * h.d; this.pos.z -= h.uz * h.d; }
    }
    const g = w.ground(this.pos.x, this.pos.z);
    if (inp.jump && this.grounded && this.wade < 0.5) { this.vy = 4.4; this.grounded = false; }
    if (!this.grounded) {
      this.vy -= 9.81 * dt; this.pos.y += this.vy * dt;
      if (this.pos.y <= g) { this.pos.y = g; this.vy = 0; this.grounded = true; }
    } else if (g < this.pos.y - 0.6) {                                              // walked off a ledge
      this.grounded = false; this.vy = 0;
    } else this.pos.y = g;
    this.pose(dt);
  }

  private pose(dt: number): void {
    const v = Math.abs(this.speed), run = v > 3;
    this.phase += dt * (v > 0.05 ? (run ? 1.55 : 1.9) * Math.sqrt(v) * Math.PI : 0);
    const amp = Math.min(1, v / 2) * (run ? 0.95 : 0.55), s = Math.sin(this.phase) * Math.sign(this.speed || 1);
    const air = this.grounded ? 0 : 1;
    this.legs.forEach((L, i) => {
      const k = i ? -1 : 1;
      L.upper.rotation.x = -(s * k) * amp * (1 - air) - air * 0.5;
      L.lower.rotation.x = Math.max(0, Math.sin(this.phase + (i ? Math.PI : 0) + 1.2)) * amp * 1.3 + air * 0.9;
    });
    this.arms.forEach((A, i) => {
      const k = i ? 1 : -1;
      A.upper.rotation.x = -(s * k) * amp * 0.9 - air * 0.6;
      A.lower.rotation.x = -(run ? 1.3 : 0.25) * Math.min(1, v / 2) - 0.1;
    });
    this.torso.rotation.x = run ? 0.18 : 0.04;
    const bob = Math.abs(Math.cos(this.phase)) * 0.04 * Math.min(1, v) - (this.wade > 0 ? Math.min(0.2, this.wade * 0.1) : 0);
    this.hips.position.y = 0.95 + bob;
    if (this.avatar) {
      this.clock += dt;
      this.avatar.walk({ phase: this.phase, amp, run, air, speed: this.speed, t: this.clock });
      this.avatar.root.position.y = bob - 0.02;
      this.avatar.tick(dt);
    }
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.yaw;
  }

  /** a chase camera over the shoulder; returns where it stands and where it looks */
  camera(dt: number, cam: THREE.Vector3, ground: (x: number, z: number) => number, yawOff = 0, pitchOff = 0): THREE.Vector3 {
    const a = this.yaw + yawOff, d = 4.3, h = 1.85 + Math.sin(pitchOff) * d;
    const want = new THREE.Vector3(this.pos.x - Math.sin(a) * d * Math.cos(pitchOff), this.pos.y + h, this.pos.z - Math.cos(a) * d * Math.cos(pitchOff));
    cam.lerp(want, Math.min(1, dt * 8));
    const gy = ground(cam.x, cam.z) + 0.5; if (cam.y < gy) cam.y = gy;
    return new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 2, this.pos.y + 1.45, this.pos.z + Math.cos(this.yaw) * 2);
  }
}

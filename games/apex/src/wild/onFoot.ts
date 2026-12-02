import * as THREE from 'three';
import type { RosterAvatar } from '../avatar/roster';
import { FootMotor } from '../../../../playkit/character/footMotor';

// On foot: the player gets out of the vehicle (F in free roam) and walks, runs and jumps; the vehicle stays where it was left. W walks, Shift runs, S steps
// back, A / D turn, Space jumps. Steeper than about 45 degrees cannot be climbed; water slows a wade and the walker stops at swimming depth. The figure is
// a jointed body whose legs and arms swing with the stride, its pace matched to the speed. When the player's chosen avatar
// (avatar/roster.ts: their Plajah avatar, a kaiju, or a character from another Plajah game) has loaded, the walker wears it.
//
// Walking about (`vessel: true`) is the Plajah action games' own on-foot system, not a vehicle's: the shared foot motor
// (playkit/character/footMotor.ts: Ravencrest's walk / run, linear acceleration, turning and lean, Vesselbound's jump
// buffer, double jump and air control), Vesselbound's Glide (games/rift-realm/src/glide.ts) for the winged, and
// Ravencrest's follow camera (an eased pivot at the head, the camera exactly on its boom, settling in behind when the
// mouse rests). The mouse (pointer lock) or right stick turns the camera, WASD / the left stick move relative to it,
// Shift runs, V switches first and third person, Space jumps and again in the air; hold it to glide.
// Activities with their own controls (hunting, hoops, interiors, fishing) still pass the older tank-style input.

export interface WalkInput {
  fwd: number; back: number; turn: number; run: boolean; jump: boolean;
  /** Vesselbound scheme: move relative to the camera (fwd/back/strafe), body faces travel; `turn` is ignored */
  vessel?: boolean;
  /** right (+) / left (-), vessel scheme only */
  strafe?: number;
  /** jump is being held (glide), vessel scheme only */
  jumpHeld?: boolean;
}

/** the on-foot camera (Ravencrest's follow camera; Vesselbound's glide pull-back) */
export const FOOT_CAM = { boom: 3.4, pivotH: 1.55, lead: 0.12, leadMax: 0.8, pivotRate: 16, glideBack: 1.2 };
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
  private avatar: RosterAvatar | null = null;
  private clock = 0;
  /** the last step used the Vesselbound scheme (the camera follows it) */
  vessel = false;
  /** camera heading and pitch on foot (vessel scheme), and the view */
  camYaw = 0; camPitch = 0.18; firstPerson = false;
  gliding = false; bank = 0;
  /** the shared foot motor (velocity, jumps, glide, facing) */
  readonly motor = new FootMotor();
  private t = 0; private lastLook = -10; private lastMx = 0; private lastMz = 0;
  private pivotS = new THREE.Vector3(); private pivotInit = false; private boomS = FOOT_CAM.boom; private glideCam = 0;
  private glidePitch = 0;
  private rig = { root: new THREE.Group() as THREE.Object3D, wings: null as unknown, glidePose: { w: 0, pitch: 0 }, poseLayerW: 0, setPoseLayer(_n: string) { /* no pose clips here */ } };
  private glideMod: Promise<typeof import('../../../rift-realm/src/glide')> | null = null;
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
      void import('../avatar/roster').then((m) => {
        const wear = (id: ReturnType<typeof m.pickedAvatar>): void => {
          void m.loadRosterAvatar(id).then((av) => {
            if (!av) return;
            if (this.avatar) this.mesh.remove(this.avatar.root);
            this.avatar = av;
            this.motor.gait = av.gait;
            this.motor.glide = null;
            if (m.ROSTER_BY_ID.get(id)?.abilities.includes('glide') && av.wings) {
              // Vesselbound's own glide: wings open on the run, hold jump in the air to glide
              this.glideMod ??= import('../../../rift-realm/src/glide');
              void this.glideMod.then((g) => { if (this.avatar === av) this.motor.glide = new g.Glide(); }).catch((e) => console.warn('[walker] glide:', e));
            }
            this.hips.visible = false;                                                // the capsule figure stays as the fallback
            this.mesh.add(av.root);
          });
        };
        void m.unlocksReady.then(() => wear(m.pickedAvatar()));                 // what this player may wear, before the first load
        m.onPickedAvatar(wear);
      }).catch(() => { /* keep the capsule figure */ });
    }
  }

  /** mouse / right-stick look (radians), vessel scheme */
  look(dYaw: number, dPitch: number): void {
    if (dYaw || dPitch) this.lastLook = this.t;
    this.camYaw += dYaw;
    this.camPitch = Math.max(-1.2, Math.min(1.25, this.camPitch + dPitch));
  }
  toggleView(): void { this.firstPerson = !this.firstPerson; }

  /** get out beside the vehicle (on its left, the driver's door) */
  exit(x: number, y: number, z: number, yaw: number, ground: (x: number, z: number) => number): void {
    const lx = Math.cos(yaw), lz = -Math.sin(yaw);
    this.pos.set(x + lx * 1.9, 0, z + lz * 1.9); this.pos.y = ground(this.pos.x, this.pos.z);
    this.yaw = yaw; this.speed = 0; this.vy = 0; this.grounded = true; this.active = true; this.mesh.visible = true;
    this.camYaw = yaw; this.camPitch = 0.18; this.gliding = false; this.motor.reset(yaw); this.pivotInit = false;
  }
  leave(): void { this.active = false; this.mesh.visible = false; this.gliding = false; if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock(); }

  step(dt: number, inp: WalkInput, w: WalkWorld): void {
    if (!this.active) return;
    this.t += dt;
    if (inp.vessel && !this.vessel) this.motor.reset(this.yaw);                    // back from an activity's own controls
    this.vessel = !!inp.vessel;
    if (inp.vessel) { this.stepVessel(dt, inp, w); return; }
    this.gliding = false;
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

  /** the shared foot motor: camera-relative, Ravencrest's walk and run, Vesselbound's jumps and glide */
  private stepVessel(dt: number, inp: WalkInput, w: WalkWorld): void {
    const M = this.motor;
    const mx = inp.strafe ?? 0, mz = inp.fwd - inp.back;
    this.lastMx = mx; this.lastMz = mz;
    const water = w.water(this.pos.x, this.pos.z), g0 = w.ground(this.pos.x, this.pos.z);
    this.wade = water !== null ? Math.max(0, water - g0) : 0;
    // the wish: the stick turned by the camera's heading (+Z is forward at yaw 0, as the body faces)
    const sy = Math.sin(this.camYaw), cy = Math.cos(this.camYaw);
    const sprint = inp.run;                                                            // no stamina gate: Ravencrest and Vesselbound run as long as Shift is held
    M.step(dt, {
      wishX: mz * sy - mx * cy, wishZ: mz * cy + mx * sy,
      run: sprint, jumpPressed: inp.jump, jumpHeld: !!inp.jumpHeld,
      backing: mz < -0.1 && Math.abs(mx) < 0.3,
      face: this.firstPerson ? this.camYaw : null,
      speedK: 1 - 0.65 * Math.min(1, this.wade / 0.9), noJump: this.wade > 0.5,
    }, this.pos, this.pos.y - g0);
    this.stamina = Math.min(1, this.stamina + dt / 6);

    // move: too steep (over about 45 degrees) or too deep to go on stops the feet; walls push back
    let nx = this.pos.x + M.vel.x * dt, nz = this.pos.z + M.vel.z * dt;
    const g1 = w.ground(nx, nz), stepLen = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    const wat1 = w.water(nx, nz), deep = wat1 !== null && wat1 - g1 > 1.25;
    if ((stepLen > 1e-4 && (g1 - g0) / stepLen > 1.0 && M.onGround) || (deep && !M.gliding)) { nx = this.pos.x; nz = this.pos.z; M.vel.multiplyScalar(0.3); }
    this.pos.x = nx; this.pos.z = nz;
    if (w.wall) {
      const h = w.wall(this.pos.x, this.pos.y + 0.9, this.pos.z);
      if (h.d > 0) { this.pos.x -= h.ux * h.d; this.pos.z -= h.uz * h.d; }
    }
    const g = w.ground(this.pos.x, this.pos.z);
    if (!M.onGround) {
      this.pos.y += M.vy * dt;
      if (this.pos.y <= g && M.vy <= 0) { this.pos.y = g; M.land(); }
    } else if (g < this.pos.y - 0.6) M.leaveGround();                               // walked off a ledge
    else this.pos.y = g;

    // the camera settles in behind when the mouse rests (Ravencrest): fast running straight, gently on diagonals,
    // never on a sidestep or backing up; standing still, after a moment
    if (!this.firstPerson) {
      const idle = this.t - this.lastLook, moving = M.speed > 0.5;
      const sidestep = moving && Math.abs(mz) < 0.3 && Math.abs(mx) > 0.3, backing = moving && mz < -0.3;
      if (idle > 0.45 && !sidestep && !backing) {
        const rate = !moving ? (idle > 0.9 ? 2.4 : 0) : Math.abs(mx) < 0.3 ? 4.2 : 1.8;
        const d = Math.atan2(Math.sin(M.yaw - this.camYaw), Math.cos(M.yaw - this.camYaw));
        this.camYaw += d * Math.min(1, dt * rate);
      }
    }
    this.yaw = M.yaw; this.speed = M.speed; this.vy = M.vy; this.grounded = M.onGround; this.gliding = M.gliding; this.bank = M.lean;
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
      const av = this.avatar, fp = this.vessel && this.firstPerson;
      av.update(dt, this.gliding ? 0 : this.speed, !this.grounded);
      // Vesselbound's glide poses the wings and asks for the prone glide posture; the wings simulate every frame
      const glide = this.motor.glide as (import('../../../rift-realm/src/glide').Glide | null);
      if (glide && av.wings) {
        this.rig.root = av.root; this.rig.wings = av.wings;
        glide.pose(this.rig as never, { firstPerson: fp, yaw: this.yaw + Math.PI });   // its headings face -Z
      }
      if (av.wings) av.wings.update(dt);
      const pitchT = this.rig.glidePose.w * this.rig.glidePose.pitch * (glide && av.wings ? 1 : 0);
      this.glidePitch += (pitchT - this.glidePitch) * (1 - Math.exp(-dt * 6));
      // prone about the body's middle, so gliding lays him level without dropping him through the ground
      const c = (av.height || 1.75) * 0.55, p = this.glidePitch;
      av.root.rotation.set(p, 0, this.bank);
      av.root.position.set(0, (av.poser ? bob - 0.02 : 0) + c - c * Math.cos(p), -c * Math.sin(p));   // clip-driven bodies bob in their own clips
      av.root.visible = !fp;                                                          // first person: no body in front of the lens
    }
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.yaw;
  }

  /** a chase camera over the shoulder; returns where it stands and where it looks */
  camera(dt: number, cam: THREE.Vector3, ground: (x: number, z: number) => number, yawOff = 0, pitchOff = 0): THREE.Vector3 {
    if (this.vessel) return this.vesselCamera(dt, cam, ground);
    const a = this.yaw + yawOff, d = 4.3, h = 1.85 + Math.sin(pitchOff) * d;
    const want = new THREE.Vector3(this.pos.x - Math.sin(a) * d * Math.cos(pitchOff), this.pos.y + h, this.pos.z - Math.cos(a) * d * Math.cos(pitchOff));
    cam.lerp(want, Math.min(1, dt * 8));
    const gy = ground(cam.x, cam.z) + 0.5; if (cam.y < gy) cam.y = gy;
    return new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 2, this.pos.y + 1.45, this.pos.z + Math.cos(this.yaw) * 2);
  }

  /** Ravencrest's follow camera (first person: at the eyes). The pivot eases after the head with a little look-ahead,
   *  the camera sits exactly on its boom from the pivot (the body stays centred however it turns), the ground pulls the
   *  boom in at once and it eases back out; gliding, it eases back so the whole wingspan shows (Vesselbound). */
  private vesselCamera(dt: number, cam: THREE.Vector3, ground: (x: number, z: number) => number): THREE.Vector3 {
    const C = FOOT_CAM, h = this.avatar?.height || 1.75, hs = THREE.MathUtils.clamp(h / 1.8, 0.85, 1.2);
    const cp = Math.cos(this.camPitch), sp = Math.sin(this.camPitch);
    const look = new THREE.Vector3(Math.sin(this.camYaw) * cp, -sp, Math.cos(this.camYaw) * cp);   // pitch > 0 looks down
    if (this.firstPerson) {
      const eye = new THREE.Vector3();
      if (this.avatar?.head) { this.avatar.head.getWorldPosition(eye); eye.addScaledVector(look, 0.12); }
      else eye.set(this.pos.x, this.pos.y + h * 0.93, this.pos.z);
      cam.copy(eye); this.pivotInit = false;                                             // no lag: the view is the head
      return eye.clone().addScaledVector(look, 10);
    }
    const lead = new THREE.Vector3(this.motor.vel.x, 0, this.motor.vel.z).multiplyScalar(C.lead);
    if (lead.length() > C.leadMax) lead.setLength(C.leadMax);
    const want = new THREE.Vector3(this.pos.x, this.pos.y + C.pivotH * (h / 1.8), this.pos.z).add(lead);
    if (!this.pivotInit || this.pivotS.distanceTo(want) > 2.5) { this.pivotS.copy(want); this.pivotInit = true; this.boomS = C.boom * hs; }
    else this.pivotS.lerp(want, 1 - Math.exp(-dt * C.pivotRate));
    this.glideCam += ((this.gliding ? 1 : 0) - this.glideCam) * (1 - Math.exp(-dt * 3.5));
    let boomWant = C.boom * hs + this.glideCam * C.glideBack;
    for (let i = 1; i <= 6; i++) {                                                       // a hill behind pulls the boom in
      const d = (boomWant * i) / 6, x = this.pivotS.x - look.x * d, z = this.pivotS.z - look.z * d;
      if (ground(x, z) + 0.35 > this.pivotS.y - look.y * d) { boomWant = Math.max(0.8, d - boomWant / 6); break; }
    }
    if (boomWant < this.boomS) this.boomS = boomWant;
    else this.boomS += (boomWant - this.boomS) * (1 - Math.exp(-dt * 3));
    cam.copy(this.pivotS).addScaledVector(look, -this.boomS);
    return this.pivotS.clone().addScaledVector(look, 10);
  }
}

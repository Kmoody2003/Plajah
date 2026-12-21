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
//
// 12-13 feel pass (Kenne: "the camera and control are fighting"; the bar is Era Clash's campaign and Vesselbound):
//   - the stick's frame is latched: a direction held steady keeps going the same way in the world while the camera
//     swings in behind; it re-reads the camera only when the stick changes direction or the player looks. Before,
//     holding W+D ran a full circle in five seconds (the camera chasing the body bent every frame of the path).
//   - the right stick turns the camera through an eased response (no on/off steps), R3 swings it behind, and after a
//     stick orbit it holds for a moment before settling back (Era Clash's orbitHold); the mouse wheel sets the boom.
//   - the boom stops short of walls, buildings and the parked car (WalkWorld.solid), not only of the ground.
//   - stairs: the slope test reads the ground 0.6 m ahead, so a flight of steps (a 17 cm riser is "a cliff" to a one-
//     frame test) climbs and a real 45-degree bank still stops the feet; the body and the camera ease over each step.
//   - getting out steps out of the driver's door and getting in walks to it, while the camera blends between the
//     car's chase camera and the follow camera (CamBlend) instead of cutting 3.7 m in one frame.
//   - the body leans into starts and back on stops; it steps round turning on the spot (roster.ts), its feet are
//     planted and fitted to the floor (playkit/character/footPlant.ts).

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
export const FOOT_CAM = {
  boom: 3.4, pivotH: 1.55, lead: 0.12, leadMax: 0.8, pivotRate: 16, glideBack: 1.2,
  /** the pivot's height eases slower than its ground track: a stair or a kerb is a glide, not a hop */
  pivotRateY: 9,
  /** a mouse at rest this long, or a stick orbit this long ago, before the camera settles in behind (Era Clash) */
  mouseRest: 0.45, orbitHold: 1.2,
  /** right stick: rad/s at full tilt (yaw, pitch), and how fast the turn eases to the stick (1/s) */
  padYaw: 3.0, padPitch: 1.9, padEase: 14,
  /** the boom stops this far short of a solid thing, and never closer to the head than this */
  wallPad: 0.28, boomMin: 0.1,
  /** a boom shorter than this (backed against a wall) hides the body rather than fill the lens with it */
  hideBody: 0.6,
};
/** stepping over: the slope test looks this far ahead, and the most a riser may be */
const PROBE = 0.6, STEP_UP = 0.42;
/** swimming (Era Clash's): past this depth the feet hang this far under the surface, head and shoulders out, riding the waves */
const SWIM_DEPTH = 1.15;
/** where the body floats over water deeper than SWIM_DEPTH, or -Infinity */
function swimLevel(water: number | null, ground: number): number { return water !== null && water - ground > SWIM_DEPTH ? water - SWIM_DEPTH : -Infinity; }
export interface WalkWorld {
  ground: (x: number, z: number) => number;
  /** the water surface over a point, if there is any (sea, river, a marsh pool) */
  water: (x: number, z: number) => number | null;
  /** solid things (walls, buildings) that push the walker back: depth and the way into the wall */
  wall?: (x: number, y: number, z: number) => { d: number; ux: number; uz: number };
  /** is this point inside something solid (a building, a wall, the parked car)? the camera's boom stops short of it */
  solid?: (x: number, y: number, z: number) => boolean;
}

/**
 * A camera blend between two rigs: start() freezes the pose shown last frame, and for `dur` seconds apply() eases the
 * camera from it to wherever the live rig put it this frame (smootherstep on position, slerp on the turn, the lens too).
 * Call apply() once a frame, last, whatever drives the camera (car, foot, air): it also records the pose for the next start.
 */
export class CamBlend {
  private last = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 60, ok: false };
  private from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 60 };
  private t = 0; private dur = 0;
  get active(): boolean { return this.t < this.dur; }
  start(dur = 0.7): void {
    if (!this.last.ok) return;
    this.from.p.copy(this.last.p); this.from.q.copy(this.last.q); this.from.fov = this.last.fov; this.t = 0; this.dur = dur;
  }
  /** drop any blend in flight and the pose it would start from: a drive torn down must not ease the next drive's camera in from where this one was */
  cancel(): void { this.t = this.dur = 0; this.last.ok = false; }
  apply(camera: THREE.PerspectiveCamera, dt: number): void {
    if (this.t < this.dur) {
      this.t = Math.min(this.dur, this.t + dt);
      const x = this.t / this.dur, k = x * x * x * (x * (x * 6 - 15) + 10);
      camera.position.lerpVectors(this.from.p, camera.position, k);
      camera.quaternion.slerpQuaternions(this.from.q, camera.quaternion, k);
      if (Math.abs(camera.fov - this.from.fov) > 0.01) { camera.fov = this.from.fov + (camera.fov - this.from.fov) * k; camera.updateProjectionMatrix(); }
    }
    this.last.p.copy(camera.position); this.last.q.copy(camera.quaternion); this.last.fov = camera.fov; this.last.ok = true;
  }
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
  /** in water too deep to stand: floating, head and shoulders out (Era Clash's swimming) */
  swimming = false;
  private swimTilt = 0; private swimLift = 0;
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
  /** the stick's frame: the camera heading the held direction was read against (see the header) */
  private refYaw = 0; private lastWishA = NaN; private lookedNow = false;
  private lastOrbit = -10; private padYawV = 0; private padPitchV = 0; private camHurry = 0;
  /** the boom's length, set with the mouse wheel (x the standard) */
  boomScale = 1;
  /** where the body is drawn: eases over a step while pos.y snaps to the floor */
  private visY = 0; private visInit = false; private pivotY = 0;
  private accelLean = 0; private lastSpeed = 0; private lastYaw = 0; private turnRate = 0;
  /** getting out (stepping from the door) or in (walking to it) */
  private auto: { kind: 'exit' | 'enter'; t: number; dir: THREE.Vector3; to?: THREE.Vector3; done?: () => void } | null = null;
  /** the camera blend between the car's and this one (region.ts calls blend.apply last each frame) */
  readonly blend = new CamBlend();
  /** play-test numbers: the planted feet's slide this frame (cm) */
  footSlideCm = 0;
  /** the boom is pulled in so close the body would fill the lens */
  private camClose = false;
  private dq = false;
  private rig = { root: new THREE.Group() as THREE.Object3D, wings: null as unknown, glidePose: { w: 0, pitch: 0 }, poseLayerW: 0, setPoseLayer(_n: string) { /* no pose clips here */ } };
  private glideMod: Promise<typeof import('../../../rift-realm/src/glide')> | null = null;
  private avatarBooted = false;
  constructor(shirt = 0x2a5aa8, opts: { dq?: boolean } = {}) {
    this.dq = !!opts.dq;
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
  }

  /** Lazy-load the full Plajah Character Forge avatar + mocap only when the player steps out on foot (saves ~20s CPU + ~100 MB RAM during boot!). */
  ensureAvatarLoaded(): void {
    if (this.avatarBooted) return;
    this.avatarBooted = true;
    if (typeof window !== 'undefined' && !location.search.includes('noavatar')) {
      void import('../avatar/roster').then((m) => {
        const wear = (id: ReturnType<typeof m.pickedAvatar>): void => {
          void m.loadRosterAvatar(id, { dq: this.dq }).then((av) => {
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

  /** mouse look (radians), vessel scheme: direct, and the frame the stick reads is taken again */
  look(dYaw: number, dPitch: number): void {
    if (dYaw || dPitch) { this.lastLook = this.t; this.lookedNow = true; this.camHurry = 0; }
    this.camYaw += dYaw;
    this.camPitch = Math.max(-1.2, Math.min(1.25, this.camPitch + dPitch));
  }
  /** right stick (-1..1 each, x right, y down): an eased turn rate with a soft centre, not a step per frame */
  padLook(x: number, y: number, dt: number): void {
    const C = FOOT_CAM, curve = (v: number) => Math.sign(v) * (0.35 * Math.abs(v) + 0.65 * v * v);
    const k = 1 - Math.exp(-dt * C.padEase);
    this.padYawV += (-curve(x) * C.padYaw - this.padYawV) * k;
    this.padPitchV += (curve(y) * C.padPitch - this.padPitchV) * k;
    if (Math.abs(x) + Math.abs(y) > 0.05) this.lastOrbit = this.t;
    if (Math.abs(this.padYawV) + Math.abs(this.padPitchV) < 1e-3) return;
    this.look(this.padYawV * dt, this.padPitchV * dt);
  }
  /** swing the camera in behind (pad R3) */
  recenter(): void { this.camHurry = 0.7; this.lastOrbit = -10; this.lastLook = -10; }
  /** the mouse wheel: the boom in or out */
  zoom(steps: number): void { this.boomScale = THREE.MathUtils.clamp(this.boomScale * Math.pow(1.08, steps), 0.55, 1.9); }
  toggleView(): void { this.firstPerson = !this.firstPerson; }

  /** get out beside the vehicle (on its left, the driver's door) */
  exit(x: number, y: number, z: number, yaw: number, ground: (x: number, z: number) => number): void {
    this.ensureAvatarLoaded();
    const lx = Math.cos(yaw), lz = -Math.sin(yaw);
    this.pos.set(x + lx * 1.9, 0, z + lz * 1.9); this.pos.y = ground(this.pos.x, this.pos.z);
    this.yaw = yaw; this.speed = 0; this.vy = 0; this.grounded = true; this.active = true; this.mesh.visible = true;
    this.camYaw = yaw; this.camPitch = 0.18; this.gliding = false; this.motor.reset(yaw); this.pivotInit = false;
    this.visInit = false; this.auto = null; this.lastWishA = NaN; this.refYaw = yaw; this.padYawV = this.padPitchV = 0; this.lastOrbit = -10;
    this.lastLook = this.t; this.lastYaw = yaw; this.turnRate = 0; this.avatar?.feet?.reset();
  }
  /**
   * Getting out of the car, animated: after exit() the body starts at the driver's door and steps out to where exit()
   * put it, while the camera blends from the car's chase camera. A push on the stick takes over once he is clear.
   */
  beginExit(car: { x: number; z: number; yaw: number }): void {
    const lx = Math.cos(car.yaw), lz = -Math.sin(car.yaw);
    const out = this.pos.clone();
    this.pos.set(car.x + lx * 1.05, this.pos.y, car.z + lz * 1.05);
    this.yaw = this.lastYaw = car.yaw + Math.PI * 0.3; this.motor.reset(this.yaw);   // turned toward the door as he swings out
    this.auto = { kind: 'exit', t: 0, dir: new THREE.Vector3(lx, 0, lz), to: out };
    this.blend.start(0.75);
  }
  /** Getting in: walk to the driver's door, then `done` (the caller seats him; leave() blends the camera back). */
  beginEnter(door: THREE.Vector3, done: () => void): void {
    if (this.auto?.kind === 'enter') return;
    this.auto = { kind: 'enter', t: 0, dir: new THREE.Vector3(), to: door.clone(), done };
  }
  get busy(): boolean { return !!this.auto; }
  leave(): void {
    this.active = false; this.mesh.visible = false; this.gliding = false; this.auto = null;
    this.blend.start(0.6);                                                               // back to the car's camera, smoothly
    if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock();
  }

  step(dt: number, inp: WalkInput, w: WalkWorld): void {
    if (!this.active) return;
    this.t += dt;
    if (inp.vessel && !this.vessel) this.motor.reset(this.yaw);                    // back from an activity's own controls
    if (this.auto && !inp.vessel) { const A = this.auto; this.auto = null; if (A.kind === 'enter') { A.done?.(); if (!this.active) return; } }   // an activity's own controls: no walk to the door
    this.vessel = !!inp.vessel;
    if (inp.vessel) { this.stepVessel(dt, inp, w); return; }
    this.gliding = false;
    this.yaw += inp.turn * 2.6 * dt;
    const canRun = inp.run && this.stamina > 0.05 && inp.fwd > 0;
    const water = w.water(this.pos.x, this.pos.z), g0 = w.ground(this.pos.x, this.pos.z);
    this.wade = water !== null ? Math.max(0, water - g0) : 0;
    const wadeK = 1 - 0.65 * Math.min(1, this.wade / 0.9);
    const want = (inp.fwd > 0 ? (canRun ? 6.2 : 1.9) : 0) - (inp.back > 0 ? 1.4 : 0);
    this.speed += (want * (this.swimming ? (canRun ? 0.3 : 0.55) : wadeK) - this.speed) * Math.min(1, dt * (Math.abs(want) > Math.abs(this.speed) ? 6 : 9));
    this.stamina = Math.max(0, Math.min(1, this.stamina + (canRun && Math.abs(this.speed) > 3 ? -dt / 14 : dt / 6)));
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let nx = this.pos.x + fx * this.speed * dt, nz = this.pos.z + fz * this.speed * dt;
    // too steep (over about 45 degrees) to go on: stay put (deep water is swum)
    const g1 = w.ground(nx, nz), step = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    if (step > 1e-4 && (g1 - g0) / step > 1.0 && this.grounded && !this.swimming) { nx = this.pos.x; nz = this.pos.z; this.speed *= 0.3; }
    this.pos.x = nx; this.pos.z = nz;
    if (w.wall) {
      const h = w.wall(this.pos.x, this.pos.y + 0.9, this.pos.z);
      if (h.d > 0) { this.pos.x -= h.ux * h.d; this.pos.z -= h.uz * h.d; }
    }
    const gG = w.ground(this.pos.x, this.pos.z), sw = swimLevel(w.water(this.pos.x, this.pos.z), gG), g = Math.max(gG, sw);
    if (inp.jump && this.grounded && this.wade < 0.5) { this.vy = 4.4; this.grounded = false; }
    if (!this.grounded) {
      this.vy -= 9.81 * dt; this.pos.y += this.vy * dt;
      if (this.pos.y <= g) { this.pos.y = g; this.vy = 0; this.grounded = true; }
    } else if (g < this.pos.y - 0.6) {                                              // walked off a ledge
      this.grounded = false; this.vy = 0;
    } else this.pos.y = g;
    this.swimming = this.grounded && sw > gG;
    this.pose(dt, w);
  }

  /** the shared foot motor: camera-relative, Ravencrest's walk and run, Vesselbound's jumps and glide */
  private stepVessel(dt: number, inp: WalkInput, w: WalkWorld): void {
    const M = this.motor;
    let mx = inp.strafe ?? 0, mz = inp.fwd - inp.back, run = inp.run, jump = inp.jump;
    // getting out / in: the body walks itself (a step out of the door, the walk to it); a push on the stick takes over
    // once he is clear of the door
    const A = this.auto;
    let wishX = 0, wishZ = 0, autoMove = false;
    if (A) {
      A.t += dt;
      if (A.kind === 'exit') {
        const left = A.to ? Math.hypot(A.to.x - this.pos.x, A.to.z - this.pos.z) : 0;
        if (left < 0.12 || A.t > 0.9 || (Math.hypot(mx, mz) > 0.3 && A.t > 0.28)) this.auto = null;
        else { wishX = A.dir.x * 0.55; wishZ = A.dir.z * 0.55; autoMove = true; }
      } else {
        const dx = A.to!.x - this.pos.x, dz = A.to!.z - this.pos.z, d = Math.hypot(dx, dz);
        if (d < 0.35 || A.t > 1.1) { const done = A.done; this.auto = null; done?.(); if (!this.active) return; }
        else { const k = Math.min(1, d / 0.8) * 0.75 + 0.25; wishX = (dx / d) * k; wishZ = (dz / d) * k; autoMove = true; }
      }
      if (autoMove) { mx = 0; mz = 0; run = false; jump = false; }
    }
    this.lastMx = mx; this.lastMz = mz;
    const water = w.water(this.pos.x, this.pos.z), g0 = w.ground(this.pos.x, this.pos.z);
    this.wade = water !== null ? Math.max(0, water - g0) : 0;
    // the wish: the stick turned by the camera's heading as it was when this direction was first held (+Z is forward at
    // yaw 0, as the body faces). The heading is read again when the stick turns, is let go, or the player looks, so the
    // camera settling in behind never bends a held path.
    if (!autoMove) {
      if (Math.hypot(mx, mz) < 0.05) { this.lastWishA = NaN; this.refYaw = this.camYaw; }
      else {
        const a = Math.atan2(mx, mz);
        // a new direction (over ~57 degrees from the one latched) reads the camera again; a stick's wobble does not, so
        // the path never jumps by however far the camera has swung since
        const turned = Number.isNaN(this.lastWishA) || Math.abs(Math.atan2(Math.sin(a - this.lastWishA), Math.cos(a - this.lastWishA))) > 1.0;
        if (turned || this.lookedNow || this.firstPerson) { this.refYaw = this.camYaw; this.lastWishA = a; }
      }
      const sy = Math.sin(this.refYaw), cy = Math.cos(this.refYaw);
      wishX = mz * sy - mx * cy; wishZ = mz * cy + mx * sy;
    }
    this.lookedNow = false;
    M.step(dt, {
      wishX, wishZ,
      run, jumpPressed: jump, jumpHeld: !autoMove && !!inp.jumpHeld,         // no stamina gate: Ravencrest and Vesselbound run as long as Shift is held
      backing: mz < -0.1 && Math.abs(mx) < 0.3,
      face: this.firstPerson ? this.camYaw : null,
      speedK: this.swimming ? (run ? 0.3 : 0.55) : 1 - 0.65 * Math.min(1, this.wade / 0.9), noJump: this.wade > 0.5,
    }, this.pos, this.pos.y - g0);
    this.stamina = Math.min(1, this.stamina + dt / 6);

    // move: too steep (over about 45 degrees, read over the next 0.6 m so a flight of steps is not a cliff), a single
    // riser over STEP_UP stops the feet (deep water is swum: Era Clash's swimming); walls push back
    let nx = this.pos.x + M.vel.x * dt, nz = this.pos.z + M.vel.z * dt;
    const g1 = w.ground(nx, nz), stepLen = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    let steep = false;
    // swimming to a bank: one up to ~1.2 m over the water climbs out (Era Clash's hoist); a wall or a pier face stops the stroke
    if (this.swimming && g1 - this.pos.y > SWIM_DEPTH + 1.2) steep = true;
    else if (stepLen > 1e-4 && M.onGround && !this.swimming && g1 - g0 > 0.02) {
      const ux = (nx - this.pos.x) / stepLen, uz = (nz - this.pos.z) / stepLen;
      const gp = w.ground(this.pos.x + ux * PROBE, this.pos.z + uz * PROBE);
      steep = g1 - g0 > STEP_UP || (gp - g0) / PROBE > 1.0;
    }
    if (steep) { nx = this.pos.x; nz = this.pos.z; M.vel.multiplyScalar(0.3); }
    this.pos.x = nx; this.pos.z = nz;
    if (w.wall) {
      const h = w.wall(this.pos.x, this.pos.y + 0.9, this.pos.z);
      if (h.d > 0) { this.pos.x -= h.ux * h.d; this.pos.z -= h.uz * h.d; }
    }
    const gG = w.ground(this.pos.x, this.pos.z), sw = swimLevel(w.water(this.pos.x, this.pos.z), gG), g = Math.max(gG, sw);
    if (!M.onGround) {
      this.pos.y += M.vy * dt;
      if (this.pos.y <= g && M.vy <= 0) { this.pos.y = g; M.land(); }
    } else if (g < this.pos.y - 0.6) M.leaveGround();                               // walked off a ledge
    else this.pos.y = g;
    this.swimming = M.onGround && sw > gG;

    // the camera settles in behind when the mouse rests (Ravencrest / Era Clash): fast running straight, nearly as fast
    // on diagonals, slowly on a sidestep, never backing up toward it; standing still, after a moment. The stick's frame
    // is latched (above), so this swing no longer bends the path. A stick orbit holds a while first; R3 hurries it.
    if (!this.firstPerson) {
      const C = FOOT_CAM, idle = this.t - this.lastLook, moving = M.speed > 0.5 && !autoMove;
      const sidestep = moving && Math.abs(mz) < 0.3 && Math.abs(mx) > 0.3, backing = moving && mz < -0.3;
      const d = Math.atan2(Math.sin(M.yaw - this.camYaw), Math.cos(M.yaw - this.camYaw));
      if (this.camHurry > 0) {
        this.camHurry = Math.max(0, this.camHurry - dt);
        this.camYaw += d * Math.min(1, dt * 7); this.camPitch += (0.18 - this.camPitch) * Math.min(1, dt * 7);
      } else if (idle > C.mouseRest && this.t - this.lastOrbit > C.orbitHold && !backing && !autoMove) {
        const rate = !moving ? (idle > 0.9 ? 2.4 : 0) : sidestep ? 0.9 : Math.abs(mx) < 0.3 ? 4.4 : 3.2;
        this.camYaw += d * Math.min(1, dt * rate);
        if (this.lastOrbit > 0) this.camPitch += (0.18 - this.camPitch) * Math.min(1, dt * 2.2);   // a stick tilt eases back level too
      }
    }
    // the turn on the spot and the lean of a start or a stop, for the body
    const dyaw = Math.atan2(Math.sin(M.yaw - this.lastYaw), Math.cos(M.yaw - this.lastYaw));
    this.turnRate += (dyaw / Math.max(dt, 1e-3) - this.turnRate) * (1 - Math.exp(-dt * 12));
    const acc = (M.speed - this.lastSpeed) / Math.max(dt, 1e-3);
    this.accelLean += (THREE.MathUtils.clamp(acc * 0.006, -0.07, 0.09) * (M.onGround ? 1 : 0) - this.accelLean) * (1 - Math.exp(-dt * 8));
    this.lastYaw = M.yaw; this.lastSpeed = M.speed;
    this.yaw = M.yaw; this.speed = M.speed; this.vy = M.vy; this.grounded = M.onGround; this.gliding = M.gliding; this.bank = M.lean;
    this.pose(dt, w);
  }

  private pose(dt: number, w?: WalkWorld): void {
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
    // where the body is drawn: a step up or down (stairs, a kerb) eases over ~0.1 s instead of popping; a drop, a jump
    // or a teleport is followed at once
    if (!this.visInit || Math.abs(this.pos.y - this.visY) > 0.6 || !this.grounded) { this.visY = this.pos.y; this.visInit = true; }
    else this.visY += (this.pos.y - this.visY) * (1 - Math.exp(-dt * 16));
    if (this.avatar) {
      this.clock += dt;
      const av = this.avatar, fp = this.vessel && this.firstPerson;
      av.update(dt, this.gliding ? 0 : this.speed, !this.grounded, this.vessel ? this.turnRate : 0);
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
      // swimming (Era Clash's): tread water upright; stroking, lie forward along the surface
      const stroking = this.swimming && Math.abs(this.speed) > 0.4, se = 1 - Math.exp(-dt * 5);
      this.swimTilt += ((stroking ? 1.25 : this.swimming ? 0.12 : 0) - this.swimTilt) * se;
      this.swimLift += ((stroking ? 0.78 : 0) - this.swimLift) * se;
      av.root.rotation.set(p + (this.vessel ? this.accelLean : 0) + this.swimTilt, 0, this.bank);
      av.root.position.set(0, (av.poser && !av.feet ? bob - 0.02 : 0) + c - c * Math.cos(p) + this.swimLift, -c * Math.sin(p));   // clip-driven bodies bob in their own clips
      av.root.visible = !fp && !(this.vessel && this.camClose);                     // first person, or backed against a wall: no body in front of the lens
    }
    this.mesh.position.set(this.pos.x, this.visY, this.pos.z);
    this.mesh.rotation.y = this.yaw;
    // the feet: planted where they land, each on its own floor (after the clip, with the body where it is drawn)
    const feet = this.avatar?.feet;
    this.footSlideCm = 0;
    if (feet && this.avatar!.root.visible) {
      this.mesh.updateMatrixWorld(true);
      feet.update(dt, this.grounded && !this.gliding && this.glidePitch < 0.05, this.speed < 0.15 && Math.abs(this.turnRate) < 0.3, this.visY, w ? w.ground : null);
      this.footSlideCm = feet.slideCm;
    }
  }

  /** a chase camera over the shoulder; returns where it stands and where it looks */
  camera(dt: number, cam: THREE.Vector3, ground: (x: number, z: number) => number, yawOff = 0, pitchOff = 0, world?: Pick<WalkWorld, 'solid'>): THREE.Vector3 {
    if (this.vessel) return this.vesselCamera(dt, cam, ground, world?.solid);
    const a = this.yaw + yawOff, d = 4.3, h = 1.85 + Math.sin(pitchOff) * d;
    const want = new THREE.Vector3(this.pos.x - Math.sin(a) * d * Math.cos(pitchOff), this.pos.y + h, this.pos.z - Math.cos(a) * d * Math.cos(pitchOff));
    cam.lerp(want, Math.min(1, dt * 8));
    const gy = ground(cam.x, cam.z) + 0.5; if (cam.y < gy) cam.y = gy;
    return new THREE.Vector3(this.pos.x + Math.sin(this.yaw) * 2, this.pos.y + 1.45, this.pos.z + Math.cos(this.yaw) * 2);
  }

  /** Ravencrest's follow camera (first person: at the eyes). The pivot eases after the head with a little look-ahead,
   *  the camera sits exactly on its boom from the pivot (the body stays centred however it turns), the ground pulls the
   *  boom in at once and it eases back out; gliding, it eases back so the whole wingspan shows (Vesselbound). */
  private vesselCamera(dt: number, cam: THREE.Vector3, ground: (x: number, z: number) => number, solid?: (x: number, y: number, z: number) => boolean): THREE.Vector3 {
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
    const want = new THREE.Vector3(this.pos.x, this.visY + C.pivotH * (h / 1.8), this.pos.z);
    // the look-ahead stops short of a wall he runs at (a pivot inside it would put the whole boom inside it)
    for (const k of [1, 0.5, 0.2, 0]) { if (!solid || k === 0 || !solid(want.x + lead.x * k, want.y, want.z + lead.z * k)) { want.addScaledVector(lead, k); break; } }
    if (!this.pivotInit || this.pivotS.distanceTo(want) > 2.5) { this.pivotS.copy(want); this.pivotY = want.y; this.pivotInit = true; this.boomS = C.boom * hs * this.boomScale; }
    else {
      this.pivotS.lerp(want, 1 - Math.exp(-dt * C.pivotRate));
      // the height eases on its own, slower: steps and kerbs glide (a jump still shows, followed at 9/s)
      this.pivotY += (want.y - this.pivotY) * (1 - Math.exp(-dt * C.pivotRateY));
      this.pivotS.y = this.pivotY;
    }
    this.glideCam += ((this.gliding ? 1 : 0) - this.glideCam) * (1 - Math.exp(-dt * 3.5));
    let boomWant = C.boom * hs * this.boomScale + this.glideCam * C.glideBack;
    // the ground, walls, buildings and the parked car pull the boom in (tested in 12 steps along it, the edge found to a
    // couple of centimetres); open space lets it ease back out
    const N = 12, hit = (d: number) => {
      const x = this.pivotS.x - look.x * d, y = this.pivotS.y - look.y * d, z = this.pivotS.z - look.z * d;
      return ground(x, z) + 0.35 > y || (!!solid && solid(x, y, z));
    };
    for (let i = 1; i <= N; i++) {
      const d = (boomWant * i) / N;
      if (!hit(d)) continue;
      let lo = (boomWant * (i - 1)) / N, hi = d;
      for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (hit(m)) hi = m; else lo = m; }
      boomWant = Math.max(C.boomMin, lo - Math.min(C.wallPad, lo * 0.5));          // right against a wall: half the gap, never through it
      break;
    }
    if (boomWant < this.boomS) this.boomS = boomWant;
    else this.boomS += (boomWant - this.boomS) * (1 - Math.exp(-dt * 3));
    this.camClose = this.boomS < C.hideBody;
    cam.copy(this.pivotS).addScaledVector(look, -this.boomS);
    // squeezed against a wall the camera rises and looks down over the shoulder, instead of filling the lens with the back
    const squeeze = THREE.MathUtils.clamp(1 - this.boomS / (C.boom * hs * this.boomScale), 0, 1);
    if (squeeze > 0.25) cam.y += (squeeze - 0.25) * 0.8;
    return this.pivotS.clone().addScaledVector(look, 10);
  }
}

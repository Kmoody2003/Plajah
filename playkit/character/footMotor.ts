// The on-foot motor the Plajah action games share: how a person (or a kaiju, or a Soul Vessel) walks, runs, turns,
// jumps and lands. The numbers and the rules are lifted from the controllers that already feel right, so a game that
// uses this feels like them:
//   Ravencrest (games/ravencrest/src/player.ts): walk 2.0 / run 5.6 m/s, a linear 20 / 26 m/s² toward the wanted
//     velocity (snappy starts and stops, never a slide), the body turning at 16 rad/s to face travel, a lean into turns,
//     coyote time, a running jump that goes higher.
//   Vesselbound (games/rift-realm/src/player.ts): camera-relative wish, the jump buffer, the double jump, steerable air
//     (26/s toward the wish, a slow drift without input), falling 1.35x faster than rising (snappy arcs), and the glide
//     (glide.ts, the Glide class itself, driven through steer() / fall() as player.ts does).
//   Era Clash / Lexicon share Ravencrest's locomotion blend (see footLocomotion below).
//
// Headings: the body faces (sin yaw, cos yaw) — +Z at yaw 0, as Ravencrest's and Apex's bodies do. The motor moves
// nothing: it owns the velocity, the vertical speed, the facing and the lean; the game integrates the position against
// its own ground and walls and tells the motor whether it is standing (land / leaveGround).

import * as THREE from 'three';

export const FOOT = {
  walk: 2.0, run: 5.6,          // m/s (Ravencrest WALK / RUN)
  backK: 0.55,                  // backing straight toward the camera: this share of the walk (Ravencrest)
  accel: 20, decel: 26,         // m/s² on the ground (Ravencrest)
  airAccel: 26, airDrift: 2,    // 1/s toward the wish in the air, with / without input (Vesselbound)
  turn: 16,                     // rad/s, the body turning to face travel (Ravencrest / Vesselbound TURN)
  gravity: 24, fallMul: 1.35,   // m/s² (Ravencrest GRAVITY); falls faster than it rises (Vesselbound)
  jumpWalk: 6.4, jumpRun: 7.7,  // m/s (Ravencrest: higher off a run, over 4.2 m/s)
  doubleJump: 6.8,              // m/s, the second jump in the air (Vesselbound's double jump, scaled to a person)
  doubleJumpCarry: 2.4,         // m/s added along the wish on the double jump (Vesselbound)
  coyote: 0.12, buffer: 0.14,   // s (both games)
  leanK: 0.035, leanMax: 0.22,  // lean into turns (Ravencrest bank), eased at 10/s
} as const;

export interface FootGait { walk: number; run: number }

/** What the player wants this frame. wishX / wishZ: the world direction to go (length 0..1: how far the stick is pushed). */
export interface FootIntent {
  wishX: number; wishZ: number;
  run: boolean;
  /** this frame's press (edge) and whether jump is held (the glide) */
  jumpPressed: boolean; jumpHeld: boolean;
  /** straight back toward the camera (it walks back slower, still facing travel) */
  backing?: boolean;
  /** face this heading instead of travel (first person: where the camera looks); null: face travel */
  face?: number | null;
  /** slows the gait (wading 0..1 = full speed..0.35) */
  speedK?: number;
  /** no jumping (deep water) */
  noJump?: boolean;
}

/** the glide a winged character carries (Vesselbound's Glide: update / steer / fall / pose) */
export interface FootGlide {
  gliding: boolean;
  bank: number;
  update(dt: number, i: { onGround: boolean; hsp: number; vy: number; jumpHeld: boolean; crouch: boolean; combat: boolean; busy: boolean; groundBelow?: number; pos: THREE.Vector3 }): void;
  steer(vel: THREE.Vector3, wish: THREE.Vector3, dt: number): void;
  fall(vy: number, dt: number): number;
}

export class FootMotor {
  readonly vel = new THREE.Vector3();          // horizontal (y = 0), m/s
  vy = 0;
  onGround = true;
  yaw = 0;
  lean = 0;
  gait: FootGait = { walk: FOOT.walk, run: FOOT.run };
  glide: FootGlide | null = null;
  /** set when a jump fired this step ('jump' | 'double'), for sounds and clips */
  jumped: '' | 'jump' | 'double' = '';
  private coyote = 0; private jumpBuffer = 0; private airJumps = 1;
  private wish = new THREE.Vector3();

  get speed(): number { return Math.hypot(this.vel.x, this.vel.z); }
  get gliding(): boolean { return !!this.glide?.gliding; }

  reset(yaw: number): void {
    this.vel.set(0, 0, 0); this.vy = 0; this.onGround = true; this.yaw = yaw; this.lean = 0;
    this.coyote = 0; this.jumpBuffer = 0; this.airJumps = 1; if (this.glide) this.glide.gliding = false;
  }

  /** velocity, jumps, the glide and the facing for this frame. pos / groundBelow feed the glide (wind, landing flare). */
  step(dt: number, i: FootIntent, pos: THREE.Vector3, groundBelow: number): void {
    this.jumped = '';
    const k = i.speedK ?? 1;
    const raw = Math.hypot(i.wishX, i.wishZ), mag = Math.min(1, raw);
    this.wish.set(i.wishX, 0, i.wishZ);
    if (raw > 1) this.wish.divideScalar(raw);                          // diagonals are no faster
    const top = (i.backing ? this.gait.walk * FOOT.backK : i.run ? this.gait.run : this.gait.walk) * k;
    const target = mag > 0.02 ? this.wish.clone().setLength(top * Math.max(0.35, mag)) : new THREE.Vector3();

    // jump: edge-triggered and buffered, coyote time off a ledge, one more in the air
    if (i.jumpPressed) this.jumpBuffer = FOOT.buffer;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = this.onGround ? FOOT.coyote : Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0 && !i.noJump) {
      if (this.coyote > 0) {
        this.vy = this.speed > 4.2 ? FOOT.jumpRun : FOOT.jumpWalk;
        this.coyote = 0; this.jumpBuffer = 0; this.onGround = false; this.jumped = 'jump';
      } else if (!this.onGround && this.airJumps > 0 && !this.gliding) {
        this.vy = Math.max(this.vy, FOOT.doubleJump);
        if (mag > 0.2) this.vel.addScaledVector(this.wish.clone().normalize(), FOOT.doubleJumpCarry);
        this.airJumps--; this.jumpBuffer = 0; this.jumped = 'double';
      }
    }

    // the glide decides first (Vesselbound order: after the jump input, before the movement)
    this.glide?.update(dt, { onGround: this.onGround, hsp: this.speed, vy: this.vy, jumpHeld: i.jumpHeld, crouch: false, combat: false, busy: false, groundBelow, pos });

    // horizontal: linear toward the wish on the ground, steerable air, the glide's own steering
    if (this.onGround) {
      const dv = target.clone().sub(this.vel);
      const rate = (target.lengthSq() > this.vel.lengthSq() ? FOOT.accel : FOOT.decel) * dt;
      if (dv.length() > rate) dv.setLength(rate);
      this.vel.add(dv);
    } else if (this.glide?.gliding) this.glide.steer(this.vel, this.wish, dt);
    else this.vel.lerp(target, Math.min(1, (mag > 0.02 ? FOOT.airAccel : FOOT.airDrift) * dt));
    this.vel.y = 0;

    // vertical
    if (this.onGround) { if (this.vy < 0) this.vy = 0; }
    else if (this.glide?.gliding) this.vy = this.glide.fall(this.vy, dt);
    else this.vy -= FOOT.gravity * dt * (this.vy < 0 ? FOOT.fallMul : 1);

    // facing: travel (or the given heading), at the turn rate, the short way round; lean into the turn
    const sp = this.speed;
    let want: number | null = i.face ?? null;
    if (want === null && sp > 0.15) want = Math.atan2(this.vel.x, this.vel.z);
    let turned = 0;
    if (want !== null) {
      const d = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
      turned = THREE.MathUtils.clamp(d, -FOOT.turn * dt, FOOT.turn * dt);
      this.yaw += turned;
    }
    const leanT = this.glide?.gliding ? this.glide.bank
      : i.face != null || sp < 0.8 ? 0
        : THREE.MathUtils.clamp(-(turned / Math.max(dt, 1e-3)) * FOOT.leanK * Math.min(1, sp / this.gait.run), -FOOT.leanMax, FOOT.leanMax);
    this.lean += (leanT - this.lean) * (1 - Math.exp(-dt * 10));
  }

  /** the game found the feet on the ground */
  land(): void {
    this.onGround = true; this.airJumps = 1;
    if (this.vy < 0) this.vy = 0;
  }
  /** walked off a ledge (or the ground fell away) */
  leaveGround(): void { this.onGround = false; }
}

/**
 * Ravencrest / Era Clash locomotion blend: idle → walk → run weights by smoothstep on the speed, eased; the walk and run
 * clips play at a rate matched to the speed (the Soldier and CMU walk ≈ 1.45 m/s, run ≈ 4.3 m/s), and the run is kept in
 * phase with the walk while both show, so feet never slide or pop.
 */
export function footLocomotion(actions: { idle: THREE.AnimationAction; walk: THREE.AnimationAction; run: THREE.AnimationAction }, natural = { walk: 1.45, run: 4.3 }, maxRun = 1.35) {
  const w = { idle: 1, walk: 0, run: 0 };
  return (dt: number, speed: number, gait: FootGait = { walk: FOOT.walk, run: FOOT.run }): { idle: number; walk: number; run: number } => {
    let ti = 0, tw = 0, tr = 0;
    if (speed <= gait.walk) { tw = THREE.MathUtils.smoothstep(speed, 0.05, gait.walk); ti = 1 - tw; }
    else { tr = THREE.MathUtils.smoothstep(speed, gait.walk, gait.run); tw = 1 - tr; }
    const k = 1 - Math.exp(-dt * 13);                                   // Era Clash eases 0.2 a frame at 60 fps
    w.idle += (ti - w.idle) * k; w.walk += (tw - w.walk) * k; w.run += (tr - w.run) * k;
    actions.walk.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / natural.walk, 0.7, 1.6));
    actions.run.setEffectiveTimeScale(THREE.MathUtils.clamp(speed / natural.run, 0.75, maxRun));   // maxRun: a jog capture asked to sprint may step quicker (Apex's Plajah avatar)
    if (w.run > 0.05 && w.walk > 0.05 && actions.walk !== actions.run) {
      const wc = actions.walk.getClip(), rc = actions.run.getClip();
      actions.run.time = (actions.walk.time / wc.duration) * rc.duration;
    }
    return { ...w };
  };
}

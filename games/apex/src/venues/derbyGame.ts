// Demolition derby: the last car still running wins. Pure game logic (no three.js) so it can be tested; region.ts draws the cars and feeds in the player.
//
// Damage follows how a real derby is driven: the front of a car is its engine and radiator, so a car takes the most damage on the nose (x1.3), less on the
// sides and least on the rear (x0.55). Experienced drivers back into the others; the AI does too once it has taken a few hits. A car is out when its
// health reaches zero. A car that is not hitting anyone for too long takes a slow "no-contact" penalty, as real derbies disqualify sandbaggers.

import { DerbyPhysics, TICK, type PhysOpts } from '../destruction/derbyPhysics';

export interface DerbyArena { cx: number; cz: number; rot: number; hw: number; hd: number; r: number }
export interface DerbyCar {
  id: number; player: boolean; x: number; z: number; yaw: number; v: number; hp: number; alive: boolean;
  target: number; mode: 'charge' | 'backoff' | 'reverseRam' | 'aim'; modeT: number; stuck: number; lastHitBy: number; kills: number; idle: number; paint: number;
}
export interface DerbyHit { a: number; b: number; severity: number; x: number; z: number }
/** the player's car as the game's own physics left it this frame (physics mode reads its velocity and yaw rate too) */
export interface DerbyPlayerIn { x: number; z: number; yaw: number; v: number; vx?: number; vz?: number; w?: number }
/** what the derby's contacts did to the player's car this frame (physics mode) */
export interface DerbyPlayerOut { x: number; z: number; yaw: number; vx: number; vz: number; w: number; heaveV: number; roll: number; pitch: number }
export interface DerbyResult { placement: number; kills: number; survived: number; won: boolean; /** laser tag: the player's points and, in teams, each team's */ score?: number; teamScores?: [number, number] }

const CAR_R = 2.0, MAX_V = 16, MAX_REV = -9, ACC = 7.5, IDLE_LIMIT = 25;
export const PAINTS = [0xd7262e, 0x2a5aa8, 0xf2c200, 0x3aa35b, 0xff7a1a, 0x8e44ad, 0xf2f2f2, 0x1d1d22, 0x14b8a6, 0xe0457b];

export class DerbyGame {
  readonly cars: DerbyCar[] = [];
  time = 0; readonly limit: number; over = false; result: DerbyResult | null = null;
  protected seed: number;
  protected order: number[] = [];                                                     // car ids in the order they went out
  /** physics mode: rigid-body cars, crush and shrapnel (destruction/derbyPhysics.ts); null on the old kinematic path (laser tag) */
  phys: DerbyPhysics | null = null;
  /** physics mode: the player's car after this frame's contacts, when a contact touched it */
  playerOut: DerbyPlayerOut | null = null;
  private acc = 0;
  constructor(readonly arena: DerbyArena, aiCount: number, seed = 1, limit = 240, physics: PhysOpts | null = null) {
    this.seed = seed; this.limit = limit;
    const n = aiCount + 1;
    for (let i = 0; i < n; i++) {
      // round the arena on an ellipse, every car facing the middle
      const a = (i / n) * Math.PI * 2, lx = Math.cos(a) * (arena.hw - 9), lz = Math.sin(a) * (arena.hd - 8);
      const p = this.toWorld(lx, lz);
      this.cars.push({ id: i, player: i === 0, x: p.x, z: p.z, yaw: Math.atan2(arena.cx - p.x, arena.cz - p.z), v: 0, hp: 100, alive: true, target: -1, mode: 'charge', modeT: 0, stuck: 0, lastHitBy: -1, kills: 0, idle: 0, paint: PAINTS[i % PAINTS.length] });
    }
    if (physics) this.phys = new DerbyPhysics(this.cars, this.cars.map((c) => c.paint), (x, z) => this.wallPen(x, z, 0), physics, seed);
  }
  protected rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  toWorld(lx: number, lz: number): { x: number; z: number } { const c = Math.cos(this.arena.rot), s = Math.sin(this.arena.rot); return { x: this.arena.cx + lx * c + lz * s, z: this.arena.cz - lx * s + lz * c }; }
  toLocal(x: number, z: number): { lx: number; lz: number } { const dx = x - this.arena.cx, dz = z - this.arena.cz, c = Math.cos(this.arena.rot), s = Math.sin(this.arena.rot); return { lx: dx * c - dz * s, lz: dx * s + dz * c }; }
  get alive(): number { return this.cars.filter((c) => c.alive).length; }
  get player(): DerbyCar { return this.cars[0]; }

  /** how far a point is outside the arena's inner face (and the way back in), for the walls */
  wallPen(x: number, z: number, pad = 1.1): { d: number; nx: number; nz: number } {
    const A = this.arena, { lx, lz } = this.toLocal(x, z);
    const ax = Math.abs(lx) - (A.hw - A.r), az = Math.abs(lz) - (A.hd - A.r);
    let d: number, ux: number, uz: number;
    if (ax > 0 && az > 0) { const L = Math.hypot(ax, az); d = L - (A.r - pad); ux = ax / L * Math.sign(lx); uz = az / L * Math.sign(lz); }
    else if (ax > az) { d = ax - (A.r - pad); ux = Math.sign(lx); uz = 0; }
    else { d = az - (A.r - pad); ux = 0; uz = Math.sign(lz); }
    const c = Math.cos(A.rot), s = Math.sin(A.rot);
    return { d, nx: -(ux * c + uz * s), nz: -(-ux * s + uz * c) };                    // pointing back inside
  }

  /** damage `victim` takes from a hit of closing speed `rel` landing at world point (hx, hz) */
  static damageFor(victim: { x: number; z: number; yaw: number }, hx: number, hz: number, rel: number): number {
    const fx = Math.sin(victim.yaw), fz = Math.cos(victim.yaw), dx = hx - victim.x, dz = hz - victim.z, L = Math.hypot(dx, dz) || 1;
    const along = (dx * fx + dz * fz) / L;                                           // +1 the nose, -1 the tail
    const zone = along > 0.55 ? 1.3 : along < -0.55 ? 0.55 : 1.0;
    return Math.max(0, rel - 1.5) ** 1.35 * 0.95 * zone;
  }

  hurt(victim: DerbyCar, by: number, dmg: number): void {
    if (!victim.alive || dmg <= 0) return;
    victim.hp -= dmg;
    if (by >= 0) { victim.lastHitBy = by; this.cars[by].idle = 0; }
    victim.idle = 0;
    if (victim.hp <= 0) {
      victim.hp = 0; victim.alive = false; this.order.push(victim.id);
      if (victim.lastHitBy >= 0 && victim.lastHitBy !== victim.id) this.cars[victim.lastHitBy].kills++;
    }
  }

  /** the player's state in, the AI moved, collisions between AI cars resolved; returns the hits this step (the player's own contacts are resolved by
   *  the game's car physics and reported back with `playerHit`) */
  step(dt: number, p: DerbyPlayerIn): DerbyHit[] {
    if (this.phys) return this.stepPhysics(dt, p);
    const hits: DerbyHit[] = [];
    if (this.over) return hits;
    this.time += dt;
    const me = this.player; Object.assign(me, { x: p.x, z: p.z, yaw: p.yaw, v: p.v });
    for (const c of this.cars) {
      if (!c.alive) { c.v *= Math.exp(-dt * 2.5); this.advance(c, dt, 0); continue; }
      c.idle += dt;
      if (c.idle > IDLE_LIMIT) this.hurt(c, -1, 4 * dt);                              // the no-contact rule
      if (c.player) continue;
      this.think(c, dt);
    }
    // AI against AI (and against wrecks): circles at the nose and tail of each car
    for (let i = 1; i < this.cars.length; i++) for (let j = i + 1; j < this.cars.length; j++) {
      const h = this.collide(this.cars[i], this.cars[j]); if (h) hits.push(h);
    }
    this.checkOver();
    return hits;
  }

  /**
   * physics mode: the frame's time in fixed ticks. The player's car is an external body: rewound to where it stood at the start of the frame
   * and carried along its velocity through the ticks, so contacts meet it where it really was; if any contact touched it, `playerOut` has the
   * position and velocities to hand back to its own physics.
   */
  protected stepPhysics(dt: number, p: DerbyPlayerIn): DerbyHit[] {
    const hits: DerbyHit[] = [], P = this.phys!;
    this.playerOut = null;
    const pb = P.bodies[0];
    const vx = p.vx ?? Math.sin(p.yaw) * p.v, vz = p.vz ?? Math.cos(p.yaw) * p.v, w = p.w ?? 0;
    const span = Math.min(0.25, dt + this.acc);
    pb.x = p.x - vx * span; pb.z = p.z - vz * span; pb.yaw = p.yaw - w * span; pb.vx = vx; pb.vz = vz; pb.w = w;
    P.playerTouched = false;
    this.acc = Math.min(0.25, this.acc + dt);
    while (this.acc >= TICK) {
      this.acc -= TICK;
      if (!this.over) this.time += TICK;
      const me = this.player;
      for (const c of this.cars) {
        if (c.player) continue;
        if (this.over) { const b = P.bodies[c.id]; b.throttle = 0; b.steer = 0; b.brake = 0.4; continue; }   // the result is in: everyone brakes
        if (!c.alive) { this.advance(c, TICK, 0); continue; }
        c.idle += TICK;
        if (c.idle > IDLE_LIMIT) this.hurt(c, -1, 4 * TICK);
        this.think(c, TICK);
      }
      if (!this.over && me.alive) { me.idle += TICK; if (me.idle > IDLE_LIMIT) this.hurt(me, -1, 4 * TICK); }
      for (const imp of P.tick()) {
        if (imp.closing < 0.8) continue;
        if (imp.b < 0) {
          const c = this.cars[imp.a];
          if (imp.closing > 3 && c.alive && !this.over) this.hurt(c, c.lastHitBy, imp.closing * 0.35);
          continue;
        }
        const a = this.cars[imp.a], b = this.cars[imp.b];
        if (!this.over) {
          this.hurt(a, b.id, DerbyGame.damageFor(a, imp.x, imp.z, imp.closing));
          this.hurt(b, a.id, DerbyGame.damageFor(b, imp.x, imp.z, imp.closing));
          for (const c of [a, b]) if (!c.player && c.alive && c.mode === 'charge' && imp.closing > 2 && this.rnd() < 0.6) { c.mode = 'backoff'; c.modeT = 0.7 + this.rnd() * 0.7; }
        }
        hits.push({ a: a.id, b: b.id, severity: imp.closing, x: imp.x, z: imp.z });
      }
      for (const c of this.cars) {
        const b = P.bodies[c.id];
        c.x = b.x; c.z = b.z; c.yaw = b.yaw; c.v = b.vx * Math.sin(b.yaw) + b.vz * Math.cos(b.yaw);
      }
      this.checkOver();
    }
    // carry the external body over the leftover fraction so it ends the frame where the player's car is drawn
    pb.x += pb.vx * this.acc; pb.z += pb.vz * this.acc; pb.yaw += pb.w * this.acc;
    if (P.playerTouched) this.playerOut = { x: pb.x, z: pb.z, yaw: pb.yaw, vx: pb.vx, vz: pb.vz, w: pb.w, heaveV: pb.heaveV, roll: pb.roll, pitch: pb.pitch };
    const me = this.player; Object.assign(me, { x: p.x, z: p.z, yaw: p.yaw, v: p.v });
    if (this.playerOut) Object.assign(me, { x: pb.x, z: pb.z, yaw: pb.yaw });
    return hits;
  }

  /** a contact between the player and car `j` that the car physics resolved: closing speed `rel` at world point (hx, hz) */
  playerHit(j: number, rel: number, hx: number, hz: number, pushX: number, pushZ: number): void {
    const me = this.player, o = this.cars[j];
    if (!o) return;
    this.hurt(me, j, DerbyGame.damageFor(me, hx, hz, rel));
    this.hurt(o, 0, DerbyGame.damageFor(o, hx, hz, rel));
    // the AI car is shoved by the hit (the player's physics already took its share)
    const k = rel * 0.55;
    const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
    o.v += (pushX * fx + pushZ * fz) * k;
    o.x += pushX * 0.25; o.z += pushZ * 0.25;
    if (o.alive && o.mode === 'charge' && this.rnd() < 0.7) { o.mode = 'backoff'; o.modeT = 0.8 + this.rnd() * 0.8; }
    this.checkOver();
  }

  protected think(c: DerbyCar, dt: number): void {
    // pick a target now and then: the nearest running car, the player more often than not (it is a show)
    if (c.target < 0 || !this.cars[c.target].alive || this.rnd() < dt * 0.25) {
      let best = -1, bd = 1e9;
      for (const o of this.cars) { if (o === c || !o.alive) continue; const d = Math.hypot(o.x - c.x, o.z - c.z) * (o.player ? 0.7 : 1) * (0.8 + this.rnd() * 0.4); if (d < bd) { bd = d; best = o.id; } }
      c.target = best;
    }
    const t = c.target >= 0 ? this.cars[c.target] : null;
    c.modeT -= dt;
    let throttle = 0, steer = 0;
    if (t) {
      // aim where the target will be in a moment
      const lead = Math.min(0.9, Math.hypot(t.x - c.x, t.z - c.z) / 14);
      const tx = t.x + Math.sin(t.yaw) * t.v * lead, tz = t.z + Math.cos(t.yaw) * t.v * lead;
      const want = Math.atan2(tx - c.x, tz - c.z);
      if (c.mode === 'charge') {
        let d = want - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        steer = Math.max(-1, Math.min(1, d * 1.8)); throttle = Math.abs(d) > 1.9 ? 0.35 : 1;
        // a battered car protects its radiator: it turns its tail to the target and backs in
        if (c.hp < 55 && Math.hypot(tx - c.x, tz - c.z) < 26 && this.rnd() < dt * 0.8) { c.mode = 'reverseRam'; c.modeT = 2.2; }
      } else if (c.mode === 'reverseRam') {
        let d = (want + Math.PI) - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        steer = -Math.max(-1, Math.min(1, d * 1.6)); throttle = -1;
        if (c.modeT <= 0) c.mode = 'charge';
      } else {
        throttle = -0.8; steer = Math.sin(c.id * 1.7 + this.time) * 0.6;
        if (c.modeT <= 0) c.mode = 'charge';
      }
    }
    // stuck against the wall: back away
    const w = this.wallPen(c.x + Math.sin(c.yaw) * 3, c.z + Math.cos(c.yaw) * 3, 1.6);
    if (w.d > 0 && c.mode === 'charge') { c.stuck += dt; if (c.stuck > 0.6) { c.mode = 'backoff'; c.modeT = 1.1; c.stuck = 0; } } else c.stuck = 0;
    this.advance(c, dt, throttle, steer);
  }

  protected advance(c: DerbyCar, dt: number, throttle: number, steer = 0): void {
    if (this.phys) {
      // physics mode: the controls go to the rigid body; the tyres, the engine and the contacts move it
      const b = this.phys.bodies[c.id];
      b.dead = !c.alive; b.throttle = throttle * (c.hp > 30 ? 1 : 0.6); b.steer = steer; b.brake = 0;
      return;
    }
    const target = throttle >= 0 ? throttle * MAX_V : -throttle * MAX_REV;
    const acc = throttle === 0 ? -Math.sign(c.v) * Math.min(Math.abs(c.v) / dt, 3) : Math.sign(target - c.v) * Math.min(Math.abs(target - c.v) / dt, ACC * (c.hp > 30 ? 1 : 0.6));
    c.v += acc * dt;
    c.yaw += (c.v / 2.7) * Math.tan(steer * 0.55) * dt;
    c.x += Math.sin(c.yaw) * c.v * dt; c.z += Math.cos(c.yaw) * c.v * dt;
    const w = this.wallPen(c.x, c.z);
    if (w.d > 0) {
      c.x += w.nx * w.d; c.z += w.nz * w.d;
      const into = -(Math.sin(c.yaw) * w.nx + Math.cos(c.yaw) * w.nz) * c.v;
      if (into > 3 && c.alive) this.hurt(c, c.lastHitBy, into * 0.35);
      c.v *= -0.25;
    }
  }

  protected collide(a: DerbyCar, b: DerbyCar): DerbyHit | null {
    if (Math.hypot(a.x - b.x, a.z - b.z) > 7) return null;
    let worst: DerbyHit | null = null;
    for (const ka of [1.3, -1.3]) for (const kb of [1.3, -1.3]) {
      const ax = a.x + Math.sin(a.yaw) * ka, az = a.z + Math.cos(a.yaw) * ka, bx = b.x + Math.sin(b.yaw) * kb, bz = b.z + Math.cos(b.yaw) * kb;
      let dx = ax - bx, dz = az - bz; const d = Math.hypot(dx, dz);
      if (d >= CAR_R * 2 || d < 1e-4) continue;
      dx /= d; dz /= d;
      const pen = CAR_R * 2 - d;
      a.x += dx * pen * 0.5; a.z += dz * pen * 0.5; b.x -= dx * pen * 0.5; b.z -= dz * pen * 0.5;
      const va = { x: Math.sin(a.yaw) * a.v, z: Math.cos(a.yaw) * a.v }, vb = { x: Math.sin(b.yaw) * b.v, z: Math.cos(b.yaw) * b.v };
      const rel = -((va.x - vb.x) * dx + (va.z - vb.z) * dz);
      if (rel <= 0) continue;
      const hx = (ax + bx) / 2, hz = (az + bz) / 2;
      if (!worst || rel > worst.severity) worst = { a: a.id, b: b.id, severity: rel, x: hx, z: hz };
    }
    if (!worst) return null;
    const rel = worst.severity;
    this.hurt(a, b.id, DerbyGame.damageFor(a, worst.x, worst.z, rel));
    this.hurt(b, a.id, DerbyGame.damageFor(b, worst.x, worst.z, rel));
    // equal masses: swap the closing speed along each car's own axis, with a loss
    const av = a.v, bv = b.v;
    a.v = av * 0.35 + bv * 0.35 * Math.cos(a.yaw - b.yaw); b.v = bv * 0.35 + av * 0.35 * Math.cos(a.yaw - b.yaw);
    for (const c of [a, b]) if (c.alive && c.mode === 'charge' && this.rnd() < 0.6) { c.mode = 'backoff'; c.modeT = 0.7 + this.rnd() * 0.7; }
    return worst;
  }

  protected checkOver(): void {
    if (this.over) return;
    const me = this.player, others = this.cars.filter((c) => !c.player && c.alive).length;
    if (!me.alive || others === 0 || this.time >= this.limit) {
      this.over = true;
      let placement: number;
      if (!me.alive) placement = others + 1;                                           // the derby ends the moment the player is out
      else if (others === 0) placement = 1;
      else placement = 1 + this.cars.filter((c) => !c.player && c.alive && c.hp > me.hp).length;   // time: ranked on health left
      this.result = { placement, kills: me.kills, survived: this.time, won: placement === 1 };
    }
  }
}

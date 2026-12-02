import * as THREE from 'three';

// Flight for the airfield's aircraft: two prop planes and a light helicopter, plus the skydiver and the co-pilot who flies a plane home after a jump.
// Arcade-realistic: a plane flies on lift (which grows with airspeed and angle of attack and collapses past the stall), drag, propeller thrust that fades
// with speed, and gravity; the stick commands roll, pitch and yaw rates, scaled by airspeed so the controls go soft when slow; the plane weathervanes into the
// airflow. On the ground it rolls on its wheels, steers with the rudder and brakes. The helicopter hovers on its collective, leans its rotor with the cyclic
// to move, turns on the pedals, and levels itself when the cyclic is let go. Local frame for every aircraft: +z forward, +y up, +x the left wing (the
// game's convention: facing +z, the left is +x). Pure logic (three.js maths only), no scene.

export interface PlaneType {
  id: string; name: string; mass: number; wingArea: number; thrust: number; vMax: number; cl0: number; clAlpha: number; stall: number; cd0: number; k: number;
  rollRate: number; pitchRate: number; yawRate: number; gear: number; rotateSpeed: number; seats: number; skydive: boolean;
}
export const PLANES: Record<string, PlaneType> = {
  // a 4-seat high-wing trainer: forgiving, slow, and the jump plane (the door comes off for skydivers)
  skylark: { id: 'skylark', name: 'Kestrel Skylark', mass: 1050, wingArea: 16.2, thrust: 3300, vMax: 72, cl0: 0.32, clAlpha: 5.0, stall: 0.27, cd0: 0.032, k: 0.055, rollRate: 1.7, pitchRate: 1.0, yawRate: 0.45, gear: 1.1, rotateSpeed: 27, seats: 4, skydive: true },
  // a two-seat low-wing aerobatic plane: quick in roll, fast, no jumps
  swift: { id: 'swift', name: 'Aurelia Swift 300', mass: 820, wingArea: 11.5, thrust: 5200, vMax: 105, cl0: 0.12, clAlpha: 4.8, stall: 0.3, cd0: 0.024, k: 0.06, rollRate: 3.6, pitchRate: 1.6, yawRate: 0.6, gear: 1.0, rotateSpeed: 33, seats: 2, skydive: false },
  // the STOL jump plane: a big wing for its weight (it lifts off short and climbs with ten jumpers aboard)
  pelican: { id: 'pelican', name: 'Kestrel Pelican', mass: 2600, wingArea: 30, thrust: 9000, vMax: 85, cl0: 0.36, clAlpha: 5.0, stall: 0.27, cd0: 0.036, k: 0.05, rollRate: 1.2, pitchRate: 0.8, yawRate: 0.38, gear: 1.45, rotateSpeed: 31, seats: 10, skydive: true },
};
export interface HeliType { id: string; name: string; mass: number; maxLift: number; tilt: number; yawRate: number; drag: number; skid: number }
export const HELIS: Record<string, HeliType> = { heron: { id: 'heron', name: 'Ironhide Heron', mass: 1150, maxLift: 2.1, tilt: 0.38, yawRate: 1.3, drag: 0.32, skid: 0.0 } };

/** -1..1 each: pitch + nose up (plane) or cyclic forward (helicopter); roll + to the left; yaw + to the left; throttle 0..1 (collective for the helicopter) */
export interface FlightControls { pitch: number; roll: number; yaw: number; throttle: number; brake: boolean }
const G = 9.81, RHO = 1.225;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export interface Ground { height: (x: number, z: number) => number; water: (x: number, z: number) => boolean }

export class Plane {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  readonly omega = new THREE.Vector3();              // body rates: x pitch, y yaw, z roll (radians per second, about the local axes)
  throttle = 0; onGround = true; crashed = false; alpha = 0; stalled = false; airspeed = 0;
  constructor(readonly type: PlaneType) {}
  place(x: number, y: number, z: number, heading: number): void {
    this.pos.set(x, y + this.type.gear, z); this.vel.set(0, 0, 0); this.omega.set(0, 0, 0);
    this.quat.setFromAxisAngle(Y, heading); this.throttle = 0; this.onGround = true; this.crashed = false;
  }
  get forward(): THREE.Vector3 { return Z.clone().applyQuaternion(this.quat); }
  get up(): THREE.Vector3 { return Y.clone().applyQuaternion(this.quat); }
  get left(): THREE.Vector3 { return X.clone().applyQuaternion(this.quat); }
  get heading(): number { const f = this.forward; return Math.atan2(f.x, f.z); }
  /** one step: controls -1..1 (pitch + pulls the nose up, roll + rolls left, yaw + yaws left), throttle 0..1 */
  step(dt: number, c: FlightControls, ground: Ground): void {
    if (this.crashed) return;
    const T = this.type;
    this.throttle += (Math.max(0, Math.min(1, c.throttle)) - this.throttle) * Math.min(1, dt * 1.5);
    const F = this.forward, U = this.up, L = this.left;
    const V = this.vel.length(); this.airspeed = V;
    const inv = this.quat.clone().invert(), vl = this.vel.clone().applyQuaternion(inv);
    this.alpha = V > 1 ? Math.atan2(-vl.y, Math.max(0.5, vl.z)) : 0;
    const beta = V > 1 ? Math.atan2(vl.x, Math.max(0.5, vl.z)) : 0;
    const q = 0.5 * RHO * V * V;
    // lift: linear to the stall, then it falls away
    const a = this.alpha, as = T.stall;
    let cl = T.cl0 + T.clAlpha * a;
    this.stalled = Math.abs(a) > as;
    if (this.stalled) cl = Math.sign(a) * (T.cl0 + T.clAlpha * as) * Math.max(0.35, 1 - (Math.abs(a) - as) * 2.5);
    const force = new THREE.Vector3(0, -T.mass * G, 0);
    if (V > 0.5) {
      const vhat = this.vel.clone().divideScalar(V);
      const liftDir = new THREE.Vector3().crossVectors(vhat, L).normalize();           // perpendicular to the airflow, in the plane of symmetry
      if (liftDir.dot(U) < 0) liftDir.negate();
      force.addScaledVector(liftDir, q * T.wingArea * cl);
      force.addScaledVector(vhat, -q * T.wingArea * (T.cd0 + T.k * cl * cl + (this.onGround ? 0.01 : 0)));
      force.addScaledVector(L, -q * T.wingArea * 0.5 * beta);                         // the fuselage and fin push back against a sideslip
    }
    force.addScaledVector(F, T.thrust * this.throttle * Math.max(0, 1 - Math.max(0, vl.z) / T.vMax));
    // rates: what the stick asks for, scaled by airspeed (soft when slow), plus the plane's own stability (nose into the airflow)
    const auth = Math.min(1, V / 28);
    const want = new THREE.Vector3(-c.pitch * T.pitchRate * auth, c.yaw * T.yawRate * auth, -c.roll * T.rollRate * auth);
    // pitch stability with auto-trim: a centred stick holds the angle of attack that carries the weight at this speed (level flight); the stick moves it from
    // there (full back is about at the stall). +x pitches the nose down
    const trim = q > 50 ? Math.max(-0.05, Math.min(as * 0.75, (T.mass * G / (q * T.wingArea) - T.cl0) / T.clAlpha)) : 0;
    want.x += (this.alpha - (this.onGround ? 0 : trim)) * 3.2 * auth;
    want.y += beta * 2.2 * auth;                                                        // weathervane
    this.omega.lerp(want, Math.min(1, dt * 4));
    // the ground: wheels carry the weight, the rudder steers, the brakes stop; the nose stays down until flying speed
    const gy = ground.height(this.pos.x, this.pos.z) + T.gear;
    this.onGround = this.pos.y <= gy + 0.05;
    if (this.onGround) {
      const vDown = -this.vel.y;
      if (vDown > 6.5 || this.up.y < 0.6 || ground.water(this.pos.x, this.pos.z)) { this.crashed = true; return; }
      if (this.vel.y <= 0) { this.pos.y = gy; this.vel.y = 0; }                          // lifting off: let it go
      // the gear only rolls forward: kill the sideways slide, roll resistance and brakes along the heading
      const fwd = new THREE.Vector3(F.x, 0, F.z).normalize(), side = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const vf = this.vel.dot(fwd), vs = this.vel.dot(side);
      const decel = (c.brake ? 4.5 : 0.25) * dt;
      const nvf = Math.sign(vf) * Math.max(0, Math.abs(vf) - decel);
      this.vel.addScaledVector(fwd, nvf - vf).addScaledVector(side, -vs * Math.min(1, dt * 8));
      // nose-wheel / rudder steering on the ground, and no roll; the nose can come up once fast enough to fly
      this.omega.y = c.yaw * Math.min(0.9, 0.25 + Math.abs(vf) * 0.05) + c.roll * 0.4 * Math.min(1, Math.abs(vf) / 10);
      this.omega.z = 0;
      const e = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
      if (vf < T.rotateSpeed && e.x < 0) this.omega.x = Math.max(this.omega.x, -e.x * 3);  // the nose settles back down when slow
      if (e.x > 0.02) this.omega.x = Math.min(this.omega.x, -0.5);                       // never nose-down into the runway
      if (e.x < -0.2) { e.x = -0.2; this.omega.x = Math.max(this.omega.x, 0); }        // about 11 degrees of rotation before the tail touches
      e.z *= Math.max(0, 1 - dt * 8);
      this.quat.setFromEuler(e);
      force.y = Math.max(force.y, 0);
    }
    this.vel.addScaledVector(force, dt / T.mass);
    this.pos.addScaledVector(this.vel, dt);
    const w = this.omega, ang = w.length() * dt;
    if (ang > 1e-6) this.quat.multiply(new THREE.Quaternion().setFromAxisAngle(w.clone().normalize(), ang)).normalize();
    // terrain or water at speed: a crash
    const g2 = ground.height(this.pos.x, this.pos.z);
    if (!this.onGround && this.pos.y < g2 + 0.4) { if (this.vel.y < -6.5 || this.up.y < 0.6 || ground.water(this.pos.x, this.pos.z)) this.crashed = true; else { this.pos.y = g2 + T.gear; } }
  }
}

export class Heli {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0; pitch = 0; roll = 0; collective = 0; rotor = 0; onGround = true; crashed = false;
  constructor(readonly type: HeliType) {}
  place(x: number, y: number, z: number, heading: number): void { this.pos.set(x, y, z); this.vel.set(0, 0, 0); this.yaw = heading; this.pitch = this.roll = 0; this.collective = 0; this.rotor = 0; this.crashed = false; this.onGround = true; }
  get quat(): THREE.Quaternion { return new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, 'YXZ')); }
  get heading(): number { return this.yaw; }
  get airspeed(): number { return this.vel.length(); }
  /** c.throttle: collective (0..1, 0.5 holds a hover once the rotor is up to speed); c.pitch: cyclic forward (+) / back; c.roll: cyclic left (+); c.yaw: pedals, + left */
  step(dt: number, c: FlightControls, ground: Ground): void {
    if (this.crashed) return;
    const T = this.type;
    this.rotor = Math.min(1, this.rotor + dt / 4);                                       // the rotor spools up over 4 s
    this.collective += (Math.max(0, Math.min(1, c.throttle)) - this.collective) * Math.min(1, dt * 2);
    // the cyclic leans the rotor (and the body); let go and it levels
    this.pitch += (c.pitch * T.tilt - this.pitch) * Math.min(1, dt * 2.5);
    this.roll += (-c.roll * T.tilt - this.roll) * Math.min(1, dt * 2.5);
    this.yaw += c.yaw * T.yawRate * dt;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quat);
    const lift = Math.min(this.collective * 2, T.maxLift) * T.mass * G * this.rotor;     // half collective holds a hover
    const force = up.multiplyScalar(lift).add(new THREE.Vector3(0, -T.mass * G, 0)).addScaledVector(this.vel, -T.drag * T.mass * 0.5);
    this.vel.addScaledVector(force, dt / T.mass);
    this.pos.addScaledVector(this.vel, dt);
    const gy = ground.height(this.pos.x, this.pos.z);
    this.onGround = this.pos.y <= gy + 0.02;
    if (this.onGround) {
      if (this.vel.y < -7 || Math.abs(this.roll) > 0.6 || ground.water(this.pos.x, this.pos.z)) { this.crashed = true; return; }
      this.pos.y = gy; if (this.vel.y < 0) this.vel.y = 0;
      this.vel.x *= Math.max(0, 1 - dt * 6); this.vel.z *= Math.max(0, 1 - dt * 6);
    }
  }
}

/** a skydiver: freefall (about 55 m/s at terminal, steering on the arms), then the canopy (about 9 m/s forward, 4.5 m/s down; S flares) */
export class Skydiver {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0; canopy = false; landed = false; hard = false; canopyT = 0;
  start(p: THREE.Vector3, v: THREE.Vector3, yaw: number): void { this.pos.copy(p); this.vel.copy(v); this.yaw = yaw; this.canopy = false; this.landed = false; this.hard = false; this.canopyT = 0; }
  open(): void { if (!this.canopy && !this.landed) { this.canopy = true; this.canopyT = 0; } }
  /** c.yaw turns (+ left), c.pitch + dives (freefall) or flares (- under canopy) */
  step(dt: number, c: FlightControls, ground: Ground): void {
    if (this.landed) return;
    this.yaw += c.yaw * (this.canopy ? 0.9 : 1.6) * dt;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    if (!this.canopy) {
      const k = G / (55 * 55);                                                             // quadratic drag for a 55 m/s terminal speed
      const sp = this.vel.length();
      this.vel.y -= G * dt;
      this.vel.addScaledVector(this.vel, -k * sp * dt);
      const track = 6 + Math.max(0, c.pitch) * 12;                                         // tracking: the body flies forward
      this.vel.x += (fx * track - this.vel.x) * Math.min(1, dt * 0.8);
      this.vel.z += (fz * track - this.vel.z) * Math.min(1, dt * 0.8);
    } else {
      this.canopyT += dt;
      const flare = Math.max(0, -c.pitch), fwd = 9 - flare * 4, sink = this.canopyT < 2.5 ? 4.5 + (1 - this.canopyT / 2.5) * 30 : 4.5 - flare * 2.5;
      this.vel.x += (fx * fwd - this.vel.x) * Math.min(1, dt * 2);
      this.vel.z += (fz * fwd - this.vel.z) * Math.min(1, dt * 2);
      this.vel.y += (-sink - this.vel.y) * Math.min(1, dt * 2.5);
    }
    this.pos.addScaledVector(this.vel, dt);
    const gy = ground.height(this.pos.x, this.pos.z);
    if (this.pos.y <= gy) { this.pos.y = gy; this.landed = true; this.hard = -this.vel.y > 8; }
  }
}

/** the co-pilot: flies the plane home after the jump and lands it. Kinematic (it follows a planned path, it does not fight the physics): round to the runway
 *  extension, down the 4 % glide slope to the threshold, roll out, and taxi to its stand. */
export class CoPilot {
  done = false; private leg = 0; private speed = 0;
  private readonly path: { x: number; y: number; z: number; v: number }[];
  constructor(start: THREE.Vector3, startVel: THREE.Vector3, runway: { x: number; z: number; heading: number; length: number; level: number }, stand: { x: number; z: number }) {
    const s = Math.sin(runway.heading), c = Math.cos(runway.heading), half = runway.length / 2;
    const thr = { x: runway.x - s * (half - 60), z: runway.z - c * (half - 60) };           // touchdown 60 m in from the approach end
    const app = (d: number, h: number) => ({ x: thr.x - s * d, y: runway.level + h, z: thr.z - c * d });
    this.path = [
      { ...app(2600, 160), v: 45 }, { ...app(1500, 70), v: 38 }, { ...app(300, 14), v: 32 }, { x: thr.x, y: runway.level + 1.2, z: thr.z, v: 28 },
      { x: runway.x + s * (half - 180), y: runway.level + 1.1, z: runway.z + c * (half - 180), v: 14 }, { x: stand.x, y: runway.level + 1.1, z: stand.z, v: 7 },   // roll out and taxi at a brisk pace: the player waits for it
    ];
    this.speed = Math.max(30, startVel.length());
  }
  /** move the plane along the path; returns the plane's new position and heading, and its bank */
  step(dt: number, p: THREE.Vector3, heading: number): { heading: number; bank: number; pitch: number } {
    if (this.done) return { heading, bank: 0, pitch: 0 };
    const t = this.path[this.leg];
    const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz);
    let dh = want - heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const turn = this.leg >= 4 ? 0.7 : 0.16;                                                   // nosewheel steering on the ground, a rate-one turn in the air
    const rate = Math.max(-turn, Math.min(turn, dh * (this.leg >= 4 ? 2 : 0.8)));
    heading += rate * dt;
    const vWant = this.leg >= 5 ? Math.min(t.v, 1 + d * 0.35) : t.v;                          // ease up to the stand
    this.speed += (vWant - this.speed) * Math.min(1, dt * (this.leg >= 4 ? 0.6 : 0.25));
    const step = Math.max(0.5, this.speed) * dt;
    const along = Math.cos(dh) > 0 ? step : step * 0.3;
    p.x += Math.sin(heading) * along; p.z += Math.cos(heading) * along;
    const climb = (t.y - p.y) * Math.min(1, dt * (d < 200 ? 1.2 : 0.35));
    p.y += Math.max(-6 * dt, Math.min(5 * dt, climb));
    if (d < (this.leg >= 4 ? 4 : 60)) { this.leg++; if (this.leg >= this.path.length) this.done = true; }
    return { heading, bank: this.leg >= 4 ? 0 : -Math.atan(this.speed * rate / G), pitch: Math.max(-0.12, Math.min(0.12, climb / Math.max(1, step) * 0.2)) };
  }
}

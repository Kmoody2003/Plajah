// Rigid-body car dynamics for contact-heavy events (the demolition derby first). Pure maths, no three.js, so it can be tested and stepped at a
// fixed rate for replays and online play.
//
// Each car is a planar rigid body (x, z, yaw with linear and angular velocity) wearing an oriented box whose four faces move in as the body
// crushes, plus three small out-of-plane states (roll, pitch, heave) that a hit or the tyres' grip excite and the suspension and gravity
// bring back. Contacts use sequential impulses at the contact points: mass and yaw inertia of both cars, speed-dependent restitution and
// Coulomb friction at the point, so an off-centre hit spins a car, a square one shoves it, and a nose wedged low lifts it.
//
// Frame: y up, yaw 0 faces +Z, forward = (sin yaw, cos yaw), the car's left = (cos yaw, -sin yaw) (the model frame has x to the left, z to the nose).
// A point at offset r = (rx, rz) from the centre moves at v + w * (rz, -rx); an impulse J there turns the body by cross(r, J) / I with
// cross(r, J) = rz * Jx - rx * Jz.

export const G = 9.81;

export interface Extents { front: number; rear: number; left: number; right: number }

export interface Body {
  id: number;
  x: number; z: number; yaw: number;
  vx: number; vz: number; w: number;
  /** kg and kg m^2 (yaw); roll and pitch inertia for the out-of-plane states */
  m: number; I: number; Iroll: number; Ipitch: number;
  /** the undamaged box (m from the centre) and how far each face has crushed in */
  ext: Extents; crush: Extents;
  /** centre-of-mass and bumper heights above the ground, the car's height */
  hCoM: number; hBumper: number; height: number;
  /** distance of the front and rear axles from the centre; half track */
  a: number; b: number; track: number;
  /** tyre-ground friction coefficient (mud ~0.7, asphalt ~1.0) */
  mu: number;
  /** controls: throttle -1..1 (reverse to forward), steer -1..1 (+ left), brake 0..1 */
  throttle: number; steer: number; brake: number;
  /** drive force (N) and top speeds forward / reverse (m/s) */
  drive: number; vMax: number; vRev: number;
  /** a slow pull to one side from a bent front end (rad of steer) */
  steerBias: number;
  /** out-of-plane: roll (+ left side up), pitch (+ nose up), heave (m above rest) and their rates */
  roll: number; rollW: number; pitch: number; pitchW: number; heave: number; heaveV: number;
  /** stepped by another physics (the player's car): contacts change its velocity, the tyres here leave it alone */
  external: boolean;
  /** a wreck: no drive, the brakes dragging */
  dead: boolean;
}

export interface BodyOpts { m?: number; halfW?: number; halfL?: number; height?: number; hCoM?: number; hBumper?: number; a?: number; b?: number; track?: number; mu?: number; drive?: number; vMax?: number; vRev?: number; external?: boolean }

/** a derby sedan by default: 1800 kg full-size, 5.4 m x 1.84 m */
export function makeBody(id: number, x: number, z: number, yaw: number, o: BodyOpts = {}): Body {
  const m = o.m ?? 1800, hw = o.halfW ?? 0.92, hl = o.halfL ?? 2.7, h = o.height ?? 1.55;
  return {
    id, x, z, yaw, vx: 0, vz: 0, w: 0,
    m, I: m * ((2 * hl) ** 2 + (2 * hw) ** 2) / 12, Iroll: m * ((2 * hw) ** 2 + h ** 2) / 12 + m * 0.15, Ipitch: m * ((2 * hl) ** 2 + h ** 2) / 12,
    ext: { front: hl, rear: hl, left: hw, right: hw }, crush: { front: 0, rear: 0, left: 0, right: 0 },
    hCoM: o.hCoM ?? 0.58, hBumper: o.hBumper ?? 0.5, height: h,
    a: o.a ?? 1.56, b: o.b ?? 1.49, track: o.track ?? 0.82,
    mu: o.mu ?? 0.8, throttle: 0, steer: 0, brake: 0, drive: o.drive ?? m * 6.5, vMax: o.vMax ?? 16, vRev: o.vRev ?? 9, steerBias: 0,
    roll: 0, rollW: 0, pitch: 0, pitchW: 0, heave: 0, heaveV: 0,
    external: o.external ?? false, dead: false,
  };
}

export const fwd = (b: Body): [number, number] => [Math.sin(b.yaw), Math.cos(b.yaw)];
export const left = (b: Body): [number, number] => [Math.cos(b.yaw), -Math.sin(b.yaw)];
export const cross = (rx: number, rz: number, jx: number, jz: number): number => rz * jx - rx * jz;
export function pointVel(b: Body, rx: number, rz: number): [number, number] { return [b.vx + b.w * rz, b.vz - b.w * rx]; }

/** apply impulse (jx, jz) at offset (rx, rz) from the centre, at height hc above the ground (for roll and pitch) */
export function applyImpulse(b: Body, rx: number, rz: number, jx: number, jz: number, hc = b.hCoM): void {
  if (!isFinite(b.m)) return;
  b.vx += jx / b.m; b.vz += jz / b.m; b.w += cross(rx, rz, jx, jz) / b.I;
  const [fx, fz] = fwd(b), [lx, lz] = left(b), h = hc - b.hCoM;
  const jf = jx * fx + jz * fz, jl = jx * lx + jz * lz;
  b.pitchW += (h * jf) / b.Ipitch;                     // a push back above the centre of mass lifts the nose, below it dives it
  b.rollW -= (h * jl) / b.Iroll;                       // a push to the left above it tips the car to the left
}

/** the box's corners in world space: front-left, front-right, rear-right, rear-left */
export function corners(b: Body): [number, number][] {
  const [fx, fz] = fwd(b), [lx, lz] = left(b);
  const F = b.ext.front - b.crush.front, R = -(b.ext.rear - b.crush.rear), L = b.ext.left - b.crush.left, Rt = -(b.ext.right - b.crush.right);
  const at = (l: number, f: number): [number, number] => [b.x + lx * l + fx * f, b.z + lz * l + fz * f];
  return [at(L, F), at(Rt, F), at(Rt, R), at(L, R)];
}

/** is world point (px, pz) inside body b's box; with the depth to the nearest face and that face's outward normal */
export function pointInBox(b: Body, px: number, pz: number): { depth: number; nx: number; nz: number } | null {
  const [fx, fz] = fwd(b), [lx, lz] = left(b), dx = px - b.x, dz = pz - b.z;
  const l = dx * lx + dz * lz, f = dx * fx + dz * fz;
  const dF = b.ext.front - b.crush.front - f, dR = f + (b.ext.rear - b.crush.rear), dL = b.ext.left - b.crush.left - l, dRt = l + (b.ext.right - b.crush.right);
  const d = Math.min(dF, dR, dL, dRt);
  if (d <= 0) return null;
  if (d === dF) return { depth: d, nx: fx, nz: fz };
  if (d === dR) return { depth: d, nx: -fx, nz: -fz };
  if (d === dL) return { depth: d, nx: lx, nz: lz };
  return { depth: d, nx: -lx, nz: -lz };
}

export interface ContactPoint { x: number; z: number; depth: number }
export interface Manifold { nx: number; nz: number; depth: number; points: ContactPoint[] }

/** separating-axis test of two boxes; the normal points from a to b */
export function boxContact(a: Body, b: Body): Manifold | null {
  const ca = corners(a), cb = corners(b);
  const axes: [number, number][] = [fwd(a), left(a), fwd(b), left(b)];
  let best = Infinity, bnx = 0, bnz = 0;
  for (const [ax, az] of axes) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of ca) { const p = x * ax + z * az; if (p < a0) a0 = p; if (p > a1) a1 = p; }
    for (const [x, z] of cb) { const p = x * ax + z * az; if (p < b0) b0 = p; if (p > b1) b1 = p; }
    const o = Math.min(a1 - b0, b1 - a0);
    if (o <= 0) return null;
    if (o < best) { best = o; bnx = ax; bnz = az; }
  }
  // orient a -> b by the box centres
  const cax = (ca[0][0] + ca[2][0]) / 2, caz = (ca[0][1] + ca[2][1]) / 2, cbx = (cb[0][0] + cb[2][0]) / 2, cbz = (cb[0][1] + cb[2][1]) / 2;
  if ((cbx - cax) * bnx + (cbz - caz) * bnz < 0) { bnx = -bnx; bnz = -bnz; }
  const pts: ContactPoint[] = [];
  for (const [x, z] of cb) { const q = pointInBox(a, x, z); if (q) pts.push({ x, z, depth: Math.min(best, q.depth) }); }
  for (const [x, z] of ca) { const q = pointInBox(b, x, z); if (q) pts.push({ x, z, depth: Math.min(best, q.depth) }); }
  if (!pts.length) {
    // edge across edge with no corner inside: the middle of the overlap
    pts.push({ x: (cax + cbx) / 2, z: (caz + cbz) / 2, depth: best });
  }
  pts.sort((p, q) => q.depth - p.depth || p.x - q.x || p.z - q.z);
  return { nx: bnx, nz: bnz, depth: best, points: pts.slice(0, 2) };
}

/** restitution of a car-to-car (or car-to-barrier) hit: springy at a nudge, nearly plastic once metal folds */
export function restitution(closing: number): number { return 0.08 + 0.3 * Math.exp(-Math.abs(closing) / 4); }
export const CONTACT_MU = 0.45;

export interface Impact {
  a: number; b: number;          // body ids; b = -1 for the barrier
  x: number; z: number; y: number;
  nx: number; nz: number;        // from a to b
  /** closing speed at the point (m/s), total normal and friction impulse (N s), energy lost to crushing (J) */
  closing: number; jn: number; jt: number; energy: number;
}

/** inverse effective mass of the pair along unit direction (nx, nz) at offsets ra, rb */
function invMassAlong(a: Body, b: Body | null, rax: number, raz: number, rbx: number, rbz: number, nx: number, nz: number): number {
  let k = 1 / a.m + cross(rax, raz, nx, nz) ** 2 / a.I;
  if (b) k += 1 / b.m + cross(rbx, rbz, nx, nz) ** 2 / b.I;
  return k;
}

/**
 * resolve a contact between a and b (b null = the immovable barrier, the manifold normal then points from a into the wall). Sequential impulses
 * over the points with accumulated clamping; restitution from the first closing speed. Returns the impact, or null if the boxes are parting.
 */
export function resolve(a: Body, b: Body | null, M: Manifold, iterations = 6): Impact | null {
  const nx = M.nx, nz = M.nz, tx = -nz, tz = nx;
  const P = M.points.map((p) => ({ ...p, rax: p.x - a.x, raz: p.z - a.z, rbx: b ? p.x - b.x : 0, rbz: b ? p.z - b.z : 0, jn: 0, jt: 0, bias: 0, kn: 0, kt: 0 }));
  const relV = (p: (typeof P)[number]): [number, number] => {
    const [ax, az] = pointVel(a, p.rax, p.raz), [bx, bz] = b ? pointVel(b, p.rbx, p.rbz) : [0, 0];
    return [bx - ax, bz - az];
  };
  let closing = 0, energy = 0;
  for (const p of P) {
    const [vx, vz] = relV(p), vn = vx * nx + vz * nz;
    p.kn = invMassAlong(a, b, p.rax, p.raz, p.rbx, p.rbz, nx, nz);
    p.kt = invMassAlong(a, b, p.rax, p.raz, p.rbx, p.rbz, tx, tz);
    if (vn < 0) {
      const e = restitution(vn);
      p.bias = -e * vn;
      if (-vn > closing) { closing = -vn; energy = 0.5 * (1 / p.kn) * (1 - e * e) * vn * vn; }
    }
  }
  if (closing <= 0 && M.depth < 0.02) return null;
  const ke0 = kinetic(a) + (b ? kinetic(b) : 0);
  const hc = Math.min(a.hBumper, b ? b.hBumper : a.hBumper) + 0.05;
  for (let it = 0; it < iterations; it++) {
    for (const p of P) {
      const [vx, vz] = relV(p);
      const vn = vx * nx + vz * nz;
      let dj = (-vn + p.bias) / p.kn;
      const jn0 = p.jn; p.jn = Math.max(0, jn0 + dj); dj = p.jn - jn0;
      const vt = vx * tx + vz * tz;
      let dt = -vt / p.kt;
      const jt0 = p.jt, lim = CONTACT_MU * p.jn; p.jt = Math.max(-lim, Math.min(lim, jt0 + dt)); dt = p.jt - jt0;
      const jx = nx * dj + tx * dt, jz = nz * dj + tz * dt;
      applyImpulse(a, p.rax, p.raz, -jx, -jz, hc);
      if (b) applyImpulse(b, p.rbx, p.rbz, jx, jz, hc);
    }
  }
  // the energy the hit took out of the planar motion (normal and friction work): what goes into bending metal
  energy = Math.max(0, ke0 - kinetic(a) - (b ? kinetic(b) : 0));
  // push the boxes apart (split by inverse mass), leaving a little overlap so resting contact stays warm
  const slop = 0.01, corr = Math.max(0, M.depth - slop) * 0.8;
  const ia = 1 / a.m, ib = b ? 1 / b.m : 0, sum = ia + ib;
  a.x -= nx * corr * ia / sum; a.z -= nz * corr * ia / sum;
  if (b) { b.x += nx * corr * ib / sum; b.z += nz * corr * ib / sum; }
  let jn = 0, jt = 0, cx = 0, cz = 0;
  for (const p of P) { jn += p.jn; jt += Math.abs(p.jt); cx += p.x * (p.jn + 1e-9); cz += p.z * (p.jn + 1e-9); }
  const wsum = P.reduce((s, p) => s + p.jn + 1e-9, 0);
  // ride-up: two noses meeting at a closing speed shove the struck car's front up a little (more if its bumper sits lower)
  if (b && closing > 4 && jn > 0) {
    const lift = Math.min(0.25, 0.04 + Math.max(0, a.hBumper - b.hBumper) * 1.5 + Math.max(0, b.hBumper - a.hBumper) * 1.5);
    const low = a.hBumper < b.hBumper ? a : b, jy = jn * lift;
    low.heaveV += jy / low.m * 0.5;
    const [fx, fz] = fwd(low), along = ((cx / wsum - low.x) * fx + (cz / wsum - low.z) * fz);
    low.pitchW += (jy * along) / low.Ipitch * 0.5;
  }
  return { a: a.id, b: b ? b.id : -1, x: cx / wsum, z: cz / wsum, y: hc, nx, nz, closing, jn, jt, energy };
}

/** the tyres, the drive and the suspension over one step h: lateral grip to the friction circle at each axle, the engine at the rear */
export function stepTyres(b: Body, h: number): void {
  const grounded = b.heave < 0.06 && Math.abs(b.roll) < 0.25 && Math.abs(b.pitch) < 0.25;
  const [fx, fz] = fwd(b), [lx, lz] = left(b);
  const vf = b.vx * fx + b.vz * fz;
  if (grounded && !b.external) {
    const axles: [number, number, boolean][] = [[b.a, b.b / (b.a + b.b), true], [-b.b, b.a / (b.a + b.b), false]];
    for (const [off, share, front] of axles) {
      const rx = fx * off, rz = fz * off;
      const d = front ? (b.steer * 0.55 + b.steerBias) : 0, sy = Math.sin(b.yaw + d), cy = Math.cos(b.yaw + d);
      const wfx = sy, wfz = cy, wlx = cy, wlz = -sy;
      const [px, pz] = pointVel(b, rx, rz);
      const vl = px * wlx + pz * wlz, vw = px * wfx + pz * wfz;
      const N = b.m * G * share, cap = b.mu * N * h;
      // lateral: cancel the sideways slide at the contact patch
      const kl = 1 / b.m + cross(rx, rz, wlx, wlz) ** 2 / b.I;
      let jl = -vl / kl;
      // longitudinal: the engine at the rear, the brakes (or a wreck's dragging) on both, rolling resistance always
      let jf = 0;
      if (!front && !b.dead) {
        const target = b.throttle >= 0 ? b.throttle * b.vMax : b.throttle * b.vRev;
        if (b.throttle !== 0) jf = Math.sign(target - vf) * Math.min(Math.abs(target - vf) * b.m * share, b.drive * Math.abs(b.throttle) * h);
      }
      const brake = b.dead ? 0.6 : b.brake + (b.throttle === 0 ? 0.08 : 0);
      if (brake > 0) { const kf = 1 / b.m + cross(rx, rz, wfx, wfz) ** 2 / b.I; jf += Math.max(-brake * cap, Math.min(brake * cap, -vw / kf)); }
      jf -= vw * 0.015 * b.m * share * h;
      const mag = Math.hypot(jl, jf);
      if (mag > cap) { jl *= cap / mag; jf *= cap / mag; }
      const jx = wlx * jl + wfx * jf, jz = wlz * jl + wfz * jf;
      applyImpulse(b, rx, rz, jx, jz, 0);           // the tyres push at the ground, below the centre of mass: a hard slide leans the car over
    }
  }
  // out of the plane: suspension springs while all four wheels are down, gravity about the tyre edge once a side lifts
  const wr = 2 * Math.PI * 1.4, zr = 0.45;
  const roll0 = Math.abs(b.roll), tip = Math.atan2(b.track, b.hCoM);
  let rollAcc: number;
  if (roll0 < 0.07) rollAcc = -wr * wr * b.roll - 2 * zr * wr * b.rollW;
  else rollAcc = -Math.sign(b.roll) * (b.m * G * Math.hypot(b.track, b.hCoM) * Math.cos(roll0 + (Math.PI / 2 - tip))) / b.Iroll - 0.6 * b.rollW;
  b.rollW += rollAcc * h; b.roll += b.rollW * h;
  if (Math.abs(b.roll) > Math.PI) { b.roll = Math.sign(b.roll) * Math.PI; b.rollW = 0; }
  const wp = 2 * Math.PI * 1.2;
  b.pitchW += (-wp * wp * b.pitch - 2 * zr * wp * b.pitchW) * h; b.pitch += b.pitchW * h;
  b.pitch = Math.max(-0.6, Math.min(0.6, b.pitch));
  b.heaveV -= G * h; b.heave += b.heaveV * h;
  if (b.heave < 0) { b.heave = 0; b.heaveV = b.heaveV < -1 ? -b.heaveV * 0.2 : 0; }
  // the out-of-plane rates never grow without bound on a numerical spike
  b.rollW = Math.max(-12, Math.min(12, b.rollW)); b.pitchW = Math.max(-8, Math.min(8, b.pitchW));
}

/** move the body along its velocity */
export function integrate(b: Body, h: number): void { b.x += b.vx * h; b.z += b.vz * h; b.yaw += b.w * h; }

/** a barrier: how far a point sits past the wall face (> 0 inside the wall) and the normal back into the arena */
export type WallFn = (x: number, z: number) => { d: number; nx: number; nz: number };

/** the box's corners against the barrier; one manifold (normal into the wall) or null */
export function wallContact(b: Body, wall: WallFn): Manifold | null {
  const pts: ContactPoint[] = [];
  let nx = 0, nz = 0, depth = 0;
  for (const [x, z] of corners(b)) {
    const w = wall(x, z);
    if (w.d > 0) { pts.push({ x, z, depth: w.d }); nx -= w.nx * w.d; nz -= w.nz * w.d; depth = Math.max(depth, w.d); }
  }
  if (!pts.length) return null;
  const L = Math.hypot(nx, nz) || 1;
  pts.sort((p, q) => q.depth - p.depth);
  return { nx: nx / L, nz: nz / L, depth, points: pts.slice(0, 2) };
}

export interface WorldStep { impacts: Impact[] }

/**
 * one fixed step of a set of bodies: tyres and drive, integration, then car-to-car and car-to-barrier contacts in id order (deterministic).
 * Only pairs whose centres are within `near` metres are tested.
 */
export function stepBodies(bodies: Body[], h: number, wall: WallFn | null, near = 7.5): Impact[] {
  const out: Impact[] = [];
  for (const b of bodies) stepTyres(b, h);
  for (const b of bodies) integrate(b, h);
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
    const a = bodies[i], b = bodies[j];
    if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > near * near) continue;
    const M = boxContact(a, b);
    if (!M) continue;
    const imp = resolve(a, b, M);
    if (imp) out.push(imp);
  }
  if (wall) for (const b of bodies) {
    const M = wallContact(b, wall);
    if (!M) continue;
    const imp = resolve(b, null, M);
    if (imp) out.push(imp);
  }
  return out;
}

/** kinetic energy of the planar motion (J) */
export function kinetic(b: Body): number { return 0.5 * b.m * (b.vx * b.vx + b.vz * b.vz) + 0.5 * b.I * b.w * b.w; }

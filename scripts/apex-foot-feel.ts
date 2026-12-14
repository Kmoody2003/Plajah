// Apex on foot: the feel numbers, measured on the Walker itself (games/apex/src/wild/onFoot.ts) in a headless sim, no
// browser and no 9 GB world. Scripted inputs at a jittery ~60 fps over a test yard (gentle hills, a flight of stairs, a
// wall, the parked car), the camera driven exactly as region.ts drives it. Prints one JSON line per run.
//   npx tsx scripts/apex-foot-feel.ts            (the Walker as it is now)
// Numbers:
//   latency      W pressed from a stand: ms until the body moves (0.1 m/s) and until it is at 90 % of walking pace
//   circling     W+D held 4 s, mouse resting: how far the travel direction turns after it has settled (deg; 0 = a straight line)
//   fightFrames  frames with the stick held steady where the travel direction still turns > 0.5 deg (the camera bending the path)
//   exitJump     getting out: the largest one-frame camera jump (m) and turn (deg) in the first second
//   jitter       running over the stairs and hills: RMS of the camera's frame-to-frame acceleration (m/s^2) and of its angular
//                acceleration (deg/s^2); lower is calmer
//   inWall       frames the camera sat inside the wall or the car while the player backed into them
import * as THREE from 'three';
import type { WalkInput, WalkWorld } from '../games/apex/src/wild/onFoot';
// APEX_WALKER=before measures a copy of the Walker as it was (games/apex/src/wild/onFoot.before.ts, made from git)
const { Walker } = (process.env.APEX_WALKER === 'before'
  ? await import('../games/apex/src/wild/onFoot.before' as string)
  : await import('../games/apex/src/wild/onFoot')) as typeof import('../games/apex/src/wild/onFoot');
type Walker = InstanceType<typeof Walker>;

const CAR = { x: 0, z: 0, yaw: 0, hw: 1.0, hl: 2.3, h: 1.4 };
const WALL = { x0: -30, x1: 30, z: -14 };                              // a long wall behind the start, 3 m tall
const STAIRS = { z0: 20, z1: 32, rise: 0.17, tread: 0.3 };
function ground(x: number, z: number): number {
  let g = 0.4 * Math.sin(x * 0.07) * Math.cos(z * 0.05);
  if (z > STAIRS.z0 && z < STAIRS.z1) g += Math.floor((z - STAIRS.z0) / STAIRS.tread) * STAIRS.rise;
  else if (z >= STAIRS.z1) g += Math.floor((STAIRS.z1 - STAIRS.z0) / STAIRS.tread) * STAIRS.rise;
  return g;
}
function insideCar(x: number, y: number, z: number, pad = 0): boolean {
  const c = Math.cos(CAR.yaw), s = Math.sin(CAR.yaw), dx = x - CAR.x, dz = z - CAR.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.abs(lx) < CAR.hw + pad && Math.abs(lz) < CAR.hl + pad && y < ground(CAR.x, CAR.z) + CAR.h;
}
function solid(x: number, y: number, z: number): boolean {
  return (z < WALL.z && x > WALL.x0 && x < WALL.x1 && y < ground(x, z) + 3) || insideCar(x, y, z);
}
const world: WalkWorld & { solid?: (x: number, y: number, z: number) => boolean } = {
  ground, water: () => null,
  wall: (x, _y, z) => {
    if (z < WALL.z + 0.3 && x > WALL.x0 && x < WALL.x1) return { d: WALL.z + 0.3 - z, ux: 0, uz: -1 };
    return { d: 0, ux: 0, uz: 0 };
  },
  solid,
};

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const dtNow = () => 1 / 60 + (rnd() - 0.5) * 0.004;                      // frame pacing wobble

interface Frame { t: number; px: number; pz: number; py: number; yaw: number; speed: number; cx: number; cy: number; cz: number; cyaw: number; cpitch: number; vx: number; vz: number }
type Inp = { w?: boolean; a?: boolean; s?: boolean; d?: boolean; run?: boolean; jump?: boolean; lookX?: number; lookY?: number; stickX?: number; stickY?: number };

function rig() {
  const W = new Walker();
  const cam = new THREE.Vector3(CAR.x - 0.4, ground(0, 0) + 2.2, CAR.z - 6.2);   // the chase camera behind the parked car
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  camera.position.copy(cam); camera.lookAt(CAR.x, 1.4, CAR.z + 15);
  (W as unknown as { blend?: { apply(c: THREE.PerspectiveCamera, dt: number): void } }).blend?.apply(camera, 0);   // the car's camera, shown before
  return { W, cam, camera };
}
type Rig = ReturnType<typeof rig>;
const anyW = (W: Walker) => W as unknown as Record<string, unknown>;

function frame(R: Rig, dt: number, i: Inp, t: number, out: Frame[]): void {
  const { W, cam, camera } = R;
  if (i.lookX || i.lookY) W.look(-(i.lookX ?? 0) * dt * 2.6, (i.lookY ?? 0) * dt * 1.8);
  const inp: WalkInput & Record<string, unknown> = {
    vessel: true, fwd: i.w ? 1 : Math.max(0, i.stickY ?? 0), back: i.s ? 1 : Math.max(0, -(i.stickY ?? 0)),
    strafe: i.stickX ?? ((i.d ? 1 : 0) - (i.a ? 1 : 0)), turn: 0, run: !!i.run, jump: !!i.jump, jumpHeld: !!i.jump,
  };
  W.step(dt, inp, world);
  const at = (W.camera as unknown as (dt: number, c: THREE.Vector3, g: typeof ground, yo: number, po: number, w?: unknown) => THREE.Vector3)(dt, cam, ground, 0, 0, world);
  camera.position.copy(cam); camera.lookAt(at);
  (W as unknown as { blend?: { apply(c: THREE.PerspectiveCamera, dt: number): void } }).blend?.apply(camera, dt);   // region.ts: the car / foot blend, last
  const f = new THREE.Vector3(); camera.getWorldDirection(f);
  const mv = (W.motor.vel);
  out.push({ t, px: W.pos.x, pz: W.pos.z, py: W.pos.y, yaw: W.yaw, speed: W.speed, cx: camera.position.x, cy: camera.position.y, cz: camera.position.z,
    cyaw: Math.atan2(f.x, f.z), cpitch: Math.asin(THREE.MathUtils.clamp(f.y, -1, 1)), vx: mv.x, vz: mv.z });
}

function run(R: Rig, secs: number, i: Inp | ((t: number) => Inp), out: Frame[], t0 = 0): number {
  let t = t0;
  while (t < t0 + secs) { const dt = dtNow(); t += dt; frame(R, dt, typeof i === 'function' ? i(t - t0) : i, t, out); }
  return t;
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const deg = (r: number) => (r * 180) / Math.PI;

function exitRig(): Rig {
  const R = rig();
  R.W.exit(CAR.x, ground(0, 0), CAR.z, CAR.yaw, ground);
  (anyW(R.W).beginExit as ((car: unknown) => void) | undefined)?.call(R.W, { x: CAR.x, z: CAR.z, yaw: CAR.yaw });
  return R;
}

const res: Record<string, unknown> = {};
// 1. latency
{
  const R = exitRig(); const fr: Frame[] = [];
  let t = run(R, 1.6, {}, fr);                                     // the exit settles
  const t0 = t; const pace = 2.0;
  t = run(R, 1.5, { w: true }, fr, t);
  const after = fr.filter((f) => f.t > t0);
  const move = after.find((f) => f.speed > 0.1), pace90 = after.find((f) => f.speed > pace * 0.9);
  const stopFrames: Frame[] = []; run(R, 1.2, {}, stopFrames, t);
  const st = stopFrames.find((f) => f.speed < 0.1);
  res.latency = { moveMs: move ? Math.round((move.t - t0) * 1000) : null, walk90Ms: pace90 ? Math.round((pace90.t - t0) * 1000) : null, stopMs: st ? Math.round((st.t - t) * 1000) : null };
}
// 2. circling and fighting: W+D held, mouse at rest; then the stick held at 45 deg
for (const [name, inp] of [['diagKeys', { w: true, d: true }], ['diagStick', { stickX: 0.7, stickY: 0.7 }], ['sideStep', { d: true }]] as const) {
  const R = exitRig(); const fr: Frame[] = [];
  let t = run(R, 1.6, {}, fr);
  const t0 = t; t = run(R, 5, inp as Inp, fr, t);
  const seg = fr.filter((f) => f.t > t0 + 0.7 && Math.hypot(f.vx, f.vz) > 0.5);
  let turn = 0, fight = 0;
  for (let k = 1; k < seg.length; k++) {
    const d = wrap(Math.atan2(seg[k].vx, seg[k].vz) - Math.atan2(seg[k - 1].vx, seg[k - 1].vz));
    turn += d; if (Math.abs(deg(d)) > 0.5) fight++;
  }
  res[name] = { circlingDeg: Math.round(deg(turn)), fightFrames: fight, frames: seg.length };
}
// 3. look, let go, run: does the camera fight the mouse? (pad orbit 1 s right, then hands off while running forward)
{
  const R = exitRig(); const fr: Frame[] = [];
  let t = run(R, 1.6, {}, fr);
  t = run(R, 1.0, { lookX: 1 }, fr, t);
  const t0 = t; run(R, 3, { w: true, run: true }, fr, t);
  const seg = fr.filter((f) => f.t > t0 + 0.6);
  let turn = 0; for (let k = 1; k < seg.length; k++) turn += Math.abs(wrap(Math.atan2(seg[k].vx, seg[k].vz) - Math.atan2(seg[k - 1].vx, seg[k - 1].vz)));
  res.afterOrbitRunBendDeg = Math.round(deg(turn));
}
// 4. getting out: the camera's first second
{
  const R = rig(); const fr: Frame[] = [];
  const before = { x: R.camera.position.x, y: R.camera.position.y, z: R.camera.position.z, yaw: 0 };
  { const f = new THREE.Vector3(); R.camera.getWorldDirection(f); before.yaw = Math.atan2(f.x, f.z); }
  R.W.exit(CAR.x, ground(0, 0), CAR.z, CAR.yaw, ground);
  (anyW(R.W).beginExit as ((car: unknown) => void) | undefined)?.call(R.W, { x: CAR.x, z: CAR.z, yaw: CAR.yaw });
  run(R, 1.0, {}, fr);
  let maxStep = Math.hypot(fr[0].cx - before.x, fr[0].cy - before.y, fr[0].cz - before.z), maxTurn = Math.abs(deg(wrap(fr[0].cyaw - before.yaw)));
  for (let k = 1; k < fr.length; k++) {
    maxStep = Math.max(maxStep, Math.hypot(fr[k].cx - fr[k - 1].cx, fr[k].cy - fr[k - 1].cy, fr[k].cz - fr[k - 1].cz));
    maxTurn = Math.max(maxTurn, Math.abs(deg(wrap(fr[k].cyaw - fr[k - 1].cyaw))));
  }
  const inCar = fr.filter((f) => insideCar(f.cx, f.cy, f.cz)).length;
  res.exitJump = { maxStepM: +maxStep.toFixed(2), maxTurnDeg: +maxTurn.toFixed(1), camInCarFrames: inCar };
}
// 5. jitter: run up the stairs and over the hills
{
  const R = exitRig(); const fr: Frame[] = [];
  let t = run(R, 1.6, {}, fr);
  R.W.pos.set(3, ground(3, 8), 8); R.W.yaw = 0; R.W.camYaw = 0; R.W.motor.reset(0);
  t = run(R, 0.5, {}, fr, t);
  const t0 = t; run(R, 7, { w: true, run: true }, fr, t);
  const seg = fr.filter((f) => f.t > t0 + 0.4);
  let acc = 0, ang = 0, n = 0, bodyY = 0;
  for (let k = 2; k < seg.length; k++) {
    const d1 = seg[k].t - seg[k - 1].t, d0 = seg[k - 1].t - seg[k - 2].t;
    const v1 = [(seg[k].cx - seg[k - 1].cx) / d1, (seg[k].cy - seg[k - 1].cy) / d1, (seg[k].cz - seg[k - 1].cz) / d1];
    const v0 = [(seg[k - 1].cx - seg[k - 2].cx) / d0, (seg[k - 1].cy - seg[k - 2].cy) / d0, (seg[k - 1].cz - seg[k - 2].cz) / d0];
    const a = Math.hypot(v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]) / ((d0 + d1) / 2);
    const w1 = wrap(seg[k].cpitch - seg[k - 1].cpitch) / d1, w0 = wrap(seg[k - 1].cpitch - seg[k - 2].cpitch) / d0;
    const y1 = wrap(seg[k].cyaw - seg[k - 1].cyaw) / d1, y0 = wrap(seg[k - 1].cyaw - seg[k - 2].cyaw) / d0;
    acc += a * a; ang += deg(Math.hypot(w1 - w0, y1 - y0) / ((d0 + d1) / 2)) ** 2; n++;
    bodyY = Math.max(bodyY, Math.abs(seg[k].py - seg[k - 1].py));
  }
  res.jitter = { camAccRms: +Math.sqrt(acc / n).toFixed(1), camAngAccRmsDeg: Math.round(Math.sqrt(ang / n)), climbedM: +(seg[seg.length - 1].py - seg[0].py).toFixed(2) };
}
// 6. backing into the wall and around the car: is the camera ever inside?
{
  const R = exitRig(); const fr: Frame[] = [];
  let t = run(R, 1.6, {}, fr);
  R.W.pos.set(0, ground(0, -12), -12); R.W.yaw = 0; R.W.camYaw = 0; R.W.motor.reset(0);
  t = run(R, 2, { s: true }, fr, t);                                  // back up toward the wall: the camera is between him and it
  const n1 = fr.filter((f) => f.t > t - 2 && solid(f.cx, f.cy, f.cz)).length;
  R.W.pos.set(-2.2, ground(-2.2, 0), 0); R.W.yaw = -Math.PI / 2; R.W.camYaw = -Math.PI / 2; R.W.camPitch = -0.12; R.W.motor.reset(-Math.PI / 2);
  const t1 = t; t = run(R, 3, (u) => ({ lookX: u < 1.5 ? 0.25 : -0.25 }), fr, t);   // beside the car looking away from it, a little up: the boom crosses the car
  const n2 = fr.filter((f) => f.t > t1 && solid(f.cx, f.cy, f.cz)).length;
  res.inWall = { wallFrames: n1, carFrames: n2 };
}
console.log(JSON.stringify(res));

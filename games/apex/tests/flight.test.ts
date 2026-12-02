import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CoPilot, Heli, HELIS, Plane, PLANES, Skydiver } from '../src/air/flight';

const flat = { height: () => 10, water: () => false };
const C = (o: Partial<{ pitch: number; roll: number; yaw: number; throttle: number; brake: boolean }> = {}) => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: false, ...o });

test('the Skylark rolls down the runway at full throttle, lifts off inside 700 m when the pilot rotates, and climbs', () => {
  const p = new Plane(PLANES.skylark);
  p.place(0, 10, 0, 0);
  let liftoff = -1;
  for (let t = 0; t < 60; t += 1 / 60) {
    const fast = p.airspeed > PLANES.skylark.rotateSpeed;
    p.step(1 / 60, C({ throttle: 1, pitch: fast && p.pos.y < 40 ? 0.45 : 0 }), flat);
    if (liftoff < 0 && !p.onGround && p.pos.y > 12) liftoff = p.pos.z;
    assert.ok(!p.crashed, `no crash (t ${t.toFixed(1)})`);
  }
  assert.ok(liftoff > 0 && liftoff < 700, `lift-off at ${liftoff.toFixed(0)} m`);
  assert.ok(p.pos.y > 60, `climbed to ${p.pos.y.toFixed(0)} m`);
});

for (const id of ['swift', 'pelican'] as const) test(`the ${PLANES[id].name} takes off from the runway and climbs`, () => {
  const T = PLANES[id], p = new Plane(T);
  p.place(0, 10, 0, 0);
  let liftoff = -1;
  for (let t = 0; t < 60; t += 1 / 60) {
    const fast = p.airspeed > T.rotateSpeed;
    p.step(1 / 60, C({ throttle: 1, pitch: fast && p.pos.y < 80 ? 0.45 : 0 }), flat);   // the aerobatic wing holds no climb by itself: keep the stick back
    if (liftoff < 0 && !p.onGround && p.pos.y > 12) liftoff = p.pos.z;
    assert.ok(!p.crashed, `no crash (t ${t.toFixed(1)})`);
  }
  assert.ok(liftoff > 0 && liftoff < 800, `lift-off at ${liftoff.toFixed(0)} m`);   // the runway is 900 m
  assert.ok(p.pos.y > 60, `climbed to ${p.pos.y.toFixed(0)} m`);
});

test('pulling back hard at low speed stalls the wing', () => {
  const p = new Plane(PLANES.skylark);
  p.place(0, 600, 0, 0); p.vel.set(0, 0, 40); p.onGround = false;
  let stalled = false;
  for (let t = 0; t < 12; t += 1 / 60) { p.step(1 / 60, C({ throttle: 0, pitch: 1 }), { height: () => -1000, water: () => false }); stalled ||= p.stalled; }
  assert.ok(stalled, 'stalls');
});

test('the helicopter spools up, hovers on half collective, and climbs on more', () => {
  const h = new Heli(HELIS.heron);
  h.place(0, 10, 0, 0);
  for (let t = 0; t < 6; t += 1 / 60) h.step(1 / 60, C({ throttle: 0.7 }), flat);
  assert.ok(h.pos.y > 20, `climbed to ${h.pos.y.toFixed(1)}`);
  for (let t = 0; t < 2; t += 1 / 60) h.step(1 / 60, C({ throttle: 0.5 }), flat);      // the collective settles
  const y0 = h.pos.y; h.vel.set(0, 0, 0);
  for (let t = 0; t < 3; t += 1 / 60) h.step(1 / 60, C({ throttle: 0.5 }), flat);
  assert.ok(Math.abs(h.pos.y - y0) < 3, `hovers (moved ${(h.pos.y - y0).toFixed(2)} m)`);
  for (let t = 0; t < 4; t += 1 / 60) h.step(1 / 60, C({ throttle: 0.5, pitch: 1 }), flat);
  assert.ok(h.vel.z > 4, `the cyclic moves it forward (${h.vel.z.toFixed(1)} m/s)`);
});

test('a skydiver reaches about 55 m/s in freefall and drifts down at about 4.5 m/s under the canopy', () => {
  const s = new Skydiver();
  s.start(new THREE.Vector3(0, 1500, 0), new THREE.Vector3(0, 0, 40), 0);
  for (let t = 0; t < 20; t += 1 / 60) s.step(1 / 60, C(), flat);
  assert.ok(-s.vel.y > 48 && -s.vel.y < 58, `freefall ${(-s.vel.y).toFixed(1)} m/s`);
  s.open();
  for (let t = 0; t < 10; t += 1 / 60) s.step(1 / 60, C(), flat);
  assert.ok(-s.vel.y > 3.5 && -s.vel.y < 6, `canopy ${(-s.vel.y).toFixed(1)} m/s`);
  for (let t = 0; t < 400 && !s.landed; t += 1 / 60) s.step(1 / 60, C(), flat);
  assert.ok(s.landed && !s.hard, 'a soft landing under the canopy');
});

test('the co-pilot flies the plane round, lands on the runway and taxis to its stand', () => {
  const runway = { x: 0, z: 0, heading: 0, length: 900, level: 10 }, stand = { x: 40, z: 250 };
  const p = new THREE.Vector3(3000, 900, 2000);
  const cp = new CoPilot(p, new THREE.Vector3(0, 0, 45), runway, stand);
  let h = Math.PI, t = 0, lowest = 1e9;
  for (; t < 900 && !cp.done; t += 1 / 30) { const r = cp.step(1 / 30, p, h); h = r.heading; if (Math.abs(p.x) > 30 || Math.abs(p.z) > 470) lowest = Math.min(lowest, p.y - runway.level); }
  assert.ok(cp.done, `arrived (t ${t.toFixed(0)} s)`);
  assert.ok(Math.hypot(p.x - stand.x, p.z - stand.z) < 6, 'at its stand');
  assert.ok(lowest > 0, 'never under the ground off the runway');
});

// ---- the player's controls (Air.step): the car's keys fly the plane ----
import { Air, type AirKeys } from '../src/air/index';
const NOKEYS = (): AirKeys => ({ up: false, down: false, left: false, right: false, q: false, e: false, arrowUp: false, arrowDown: false, arrowLeft: false, arrowRight: false, space: false, pad: { steer: 0, throttle: 0, brake: 0, stickY: 0, hand: false } });
function airWith(kind: 'skylark' | 'heron'): Air {
  const air = new Air({ name: 'Test Field', x: 0, z: 0, heading: 0, level: 10, runway: { length: 900 }, road: [0, -500] } as unknown as ConstructorParameters<typeof Air>[0]);
  const rig = { group: new THREE.Group(), update: () => {} };
  const c = { spot: { kind, x: 0, z: 0, heading: 0 }, rig, state: 'parked', throttle: 0, engine: 'off', engineT: 0, plane: kind === 'heron' ? undefined : new Plane(PLANES[kind]), heli: kind === 'heron' ? new Heli(HELIS.heron) : undefined };
  (c.plane ?? c.heli!).place(0, 10, 0, 0);
  (air.crafts as unknown[]).push(c);
  return air;
}
const world = { ground: () => 10, water: () => false };

test('with the car keys: board, W starts the engine and rolls, ↓ lifts off, D banks and the wings level on release, S and ↑ bring it down, it stops and the pilot gets out', () => {
  const air = airWith('skylark'), dt = 1 / 60;
  const c = air.near(new THREE.Vector3(3, 0, 0));
  assert.ok(c, 'a parked plane within reach');
  air.board(c!);
  assert.equal(air.telemetry(world.ground)!.engine, 'off', 'boards with the engine off');
  const run = (secs: number, keys: (t: NonNullable<ReturnType<Air['telemetry']>>) => Partial<AirKeys>): void => {
    for (let t = 0; t < secs; t += dt) { const tel = air.telemetry(world.ground)!; const r = air.step(dt, { ...NOKEYS(), ...keys(tel) }, world); assert.notEqual(r, 'crash', `no crash (${JSON.stringify([Math.round(tel.airspeedKt), Math.round(tel.agl), tel.onGround])})`); }
  };
  run(0.5, () => ({}));
  assert.equal(air.flying!.plane!.airspeed, 0, 'no engine, no movement');
  run(45, (t) => ({ up: true, arrowDown: t.airspeedKt >= t.rotateKt && t.agl < 90 }));       // W: start and full power; at rotate speed pull back and climb
  const tel = air.telemetry(world.ground)!;
  assert.equal(tel.engine, 'on');
  assert.ok(tel.agl > 60, `climbed to ${tel.agl.toFixed(0)} m`);
  const p = air.flying!.plane!, bank = (): number => -Math.asin(p.left.y) * 180 / Math.PI, h0 = p.heading, y0 = p.pos.y;
  run(6, () => ({ right: true }));                                                           // D: a right turn
  assert.ok(bank() < -25 && bank() > -50, `holds a right bank (${bank().toFixed(0)}°)`);
  assert.ok(Math.abs(p.pos.y - y0) < 40, `holds its height in the turn (${(p.pos.y - y0).toFixed(0)} m)`);
  const turned = Math.atan2(Math.sin(p.heading - h0), Math.cos(p.heading - h0)) * 180 / Math.PI;
  assert.ok(turned < -30, `turned right ${(-turned).toFixed(0)}°`);
  run(4, () => ({}));
  assert.ok(Math.abs(bank()) < 5, `wings level when D is let go (${bank().toFixed(0)}°)`);
  run(2, () => ({ down: true }));                                                            // S: throttle back
  // the approach: ↑ to hold about 3 m/s down, ease the descent near the ground, then S and Space on the ground until stopped
  for (let t = 0; t < 120 && !air.telemetry(world.ground)!.canExit; t += dt) {
    const s = air.telemetry(world.ground)!;
    const k: Partial<AirKeys> = s.onGround ? { down: true, space: true } : s.agl > 15 ? { arrowUp: s.vsi > -3 } : { arrowDown: s.vsi < -1.5 };
    assert.notEqual(air.step(dt, { ...NOKEYS(), ...k }, world), 'crash', `landed without a crash (${Math.round(s.vsi)} m/s down)`);
  }
  assert.ok(air.telemetry(world.ground)!.canExit, 'stopped on the ground');
  const out = air.exit(world.ground);
  assert.ok(out && !air.flying, 'climbed out');
});

test('the helicopter: W starts the rotor and lifts, A turns, the left stick flies it forward', () => {
  const air = airWith('heron'), dt = 1 / 60;
  air.board(air.near(new THREE.Vector3(2, 0, 0))!);
  for (let t = 0; t < 4; t += dt) air.step(dt, { ...NOKEYS(), up: true }, world);
  const h = air.flying!.heli!;
  assert.ok(h.pos.y > 14, `lifted to ${(h.pos.y - 10).toFixed(1)} m`);
  const y0 = h.yaw;
  for (let t = 0; t < 1; t += dt) air.step(dt, { ...NOKEYS(), left: true }, world);
  assert.ok(h.yaw - y0 > 0.5, 'A turns it left');
  for (let t = 0; t < 3; t += dt) air.step(dt, { ...NOKEYS(), pad: { steer: 0, throttle: 0, brake: 0, stickY: 1, hand: false } }, world);
  assert.ok(h.vel.length() > 3, `the stick moves it (${h.vel.length().toFixed(1)} m/s)`);
  for (let t = 0; t < 4; t += dt) air.step(dt, NOKEYS(), world);                         // hands off: it settles into a hover
  const y1 = h.pos.y;
  for (let t = 0; t < 3; t += dt) air.step(dt, NOKEYS(), world);
  assert.ok(Math.abs(h.pos.y - y1) < 2.5, `holds its height hands off (moved ${(h.pos.y - y1).toFixed(1)} m)`);
  let landed = false;
  for (let t = 0; t < 40 && !landed; t += dt) { assert.notEqual(air.step(dt, { ...NOKEYS(), down: true }, world), 'crash', 'S brings it down without a crash'); landed = h.onGround; }
  assert.ok(landed, 'S lands it');
  for (let t = 0; t < 1; t += dt) air.step(dt, NOKEYS(), world);
  assert.ok(air.exit(world.ground), 'climbs out once down');
});

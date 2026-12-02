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

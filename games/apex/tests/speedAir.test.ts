import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SpeedAir, wrapped } from '../../../playkit/render/speedAir';

test('a mote stays where it is in the world while the camera passes, and is always near', () => {
  const at = (c: number): number => c + wrapped(0.37, c, 70);
  for (let c = -4000; c < 9000; c += 13.7) assert.ok(Math.abs(wrapped(0.37, c, 70)) <= 35.001);
  const a = at(5000), b = at(5003); assert.ok(Math.abs(a - b) < 1e-6 || Math.abs(Math.abs(a - b) - 70) < 1e-6);
});
test('shown only at speed, eased in, and its trail follows the car', () => {
  const s = new SpeedAir(10), c = new THREE.Vector3(5000, 10, 900), v = new THREE.Vector3(0, 0, 50);
  s.update(c, v, 0, 8, 0.03, null); assert.equal(s.mesh.visible, false);
  for (let i = 0; i < 60; i++) s.update(c, v, 1, 8, 0.03, c); assert.equal(s.mesh.visible, true);
  const u = s.mesh.material.uniforms; assert.ok(u.uAmount.value > 0.15); assert.ok(u.uTrail.value.z > 2 && u.uTrail.value.z <= 4.5);
  s.update(new THREE.Vector3(0, 0, 0), v, 1, 8, 0.03, c); assert.ok(u.uAmount.value < 0.1 || !s.mesh.visible, 'put somewhere else: it fades in again');
});

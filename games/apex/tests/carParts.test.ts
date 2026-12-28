import { test } from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three';
import { packParts, unpackParts, fairShellNormals } from '../src/carPartsBuild';
test('a body comes back from the worker exactly as it was made', () => {
  const a = new THREE.BoxGeometry(1, 2, 3), b = new THREE.SphereGeometry(1, 8, 6), shared = new Float32Array(48).map((_, i) => i);
  b.userData = { hinge: 'doorL' }; b.setDrawRange(3, 12);
  const c = new THREE.BufferGeometry(); c.setAttribute('position', new THREE.BufferAttribute(shared.subarray(0, 24), 3)); c.setAttribute('normal', new THREE.BufferAttribute(shared.subarray(24), 3)); c.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(32).fill(7), 4, true));
  fairShellNormals([a, b]);
  const { geos, transfer } = packParts({ a, 'b#7': b, c }), back = unpackParts(structuredClone(geos, { transfer }));
  assert.deepEqual(Object.keys(back), ['a', 'b#7', 'c']);
  const pos = (g: THREE.BufferGeometry): number[] => [...g.getAttribute('position').array];
  assert.deepEqual(pos(back.a), pos(new THREE.BoxGeometry(1, 2, 3))); assert.equal(back.a.groups.length, 6); assert.equal(back.a.index!.count, 36);
  assert.deepEqual([back['b#7'].drawRange.start, back['b#7'].drawRange.count, back['b#7'].userData.hinge], [3, 12, 'doorL']); assert.equal(back.a.drawRange.count, Infinity);
  assert.equal(back.c.getAttribute('normal').getX(0), 24); assert.equal(back.c.getAttribute('color').normalized, true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { assembleCar, CarSlots, DETAIL_CARS } from '../src/streetCars';

test('a car keeps its slot while it stays, a left slot is reused, and a full batch refuses', () => {
  const s = new CarSlots(2);
  assert.equal(s.take(7), 0); assert.equal(s.take(9), 1); assert.equal(s.take(7), 0); assert.equal(s.take(11), -1);
  assert.equal(s.drop(7), 0); assert.equal(s.take(11), 0); assert.equal(s.take(9), 1); assert.equal(s.drop(99), -1); assert.equal(s.top, 2);
});

test('the shell gets four wheels standing on the road, marked as wheels', () => {
  const g = assembleCar(new THREE.BoxGeometry(1.8, 1, 4.4).translate(0, 0.8, 0), { front: { z: 1.4, r: 0.33, x: 0.85 }, rear: { z: -1.3, r: 0.35, x: 0.85 } });
  const p = g.getAttribute('position'), a = g.getAttribute('aPart'); let low = 9, wheels = 0;
  for (let i = 0; i < p.count; i++) if (a.getW(i) > 0) { wheels++; low = Math.min(low, p.getY(i)); assert.ok(Math.abs(p.getX(i)) > 0.5); }
  assert.ok(wheels > 0); assert.ok(Math.abs(low) < 0.01); assert.equal(g.getAttribute('uv').count, p.count);
});

test('every street model has its files', () => {
  for (const { id } of Object.values(DETAIL_CARS)) for (const f of ['lod2.glb', 'wheels.json', 'base_1024.jpg', 'mr_1024.jpg', 'nrm_1024.jpg']) assert.ok(fs.existsSync(`public/games/apex/car/${id}_hy/${f}`), id + '/' + f);
});

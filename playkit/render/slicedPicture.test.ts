import * as THREE from 'three/webgpu';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SliceGate, CameraLead } from './slicedPicture';

test('every draw goes through once, in order, over several goes', () => {
  let t = 0; const g = new SliceGate(() => t), objects = Array.from({ length: 25 }, (_, i) => ({ i })), drawn: number[] = [];
  g.restart(); let goes = 0;
  do { g.begin(4); goes++; for (const o of objects) if (g.take(o, null, null)) { drawn.push(o.i); t += 1; } } while (g.left > 0 && goes < 50);
  assert.deepEqual(drawn, objects.map((o) => o.i)); assert.equal(goes, 7);
});
test('a mesh with several materials, and both sides of glass, are draws of their own', () => {
  const g = new SliceGate(() => 0), o = {}, a = {}, b = {}; g.restart(); g.begin(1);
  assert.deepEqual([g.take(o, a, null), g.take(o, b, null), g.take(o, a, 'backSide'), g.take(o, a, null)], [true, true, true, false]);
});
test('no time at all still moves the picture on, and a new picture starts over', () => {
  let t = 0; const g = new SliceGate(() => ++t), o = {}, p = {}; g.restart(); g.begin(0);
  assert.equal(g.take(o, null, null), true); assert.equal(g.take(p, null, null), false); assert.equal(g.left, 1);
  g.begin(0); assert.equal(g.take(o, null, null), false); assert.equal(g.take(p, null, null), true); assert.equal(g.left, 0);
  g.restart(); g.begin(5); assert.equal(g.take(o, null, null), true);
});

test('a camera that turns steadily is met where it will be; one that stands still stays put', () => {
  const lead = new CameraLead(), m = new THREE.Matrix4(), pose = (a: number) => m.makeRotationY(a).setPosition(1000 * Math.sin(a), 500, 1000 * Math.cos(a));
  for (let i = 0; i < 60; i++) lead.see(pose(i * 0.005), i * 16);
  const at = pose(59 * 0.005).clone(), turned = lead.ahead(at, 0.16), want = pose(69 * 0.005);
  assert.ok(Math.abs(turned - 0.05) < 1e-3, 'turned ' + turned);
  assert.ok(at.elements.every((v, i) => Math.abs(v - want.elements[i]) < (i > 11 ? 5 : 0.002)));
  for (let i = 60; i < 120; i++) lead.see(want, i * 16);
  const still = want.clone(); assert.ok(lead.ahead(still, 0.5) < 1e-4);
  assert.ok(still.elements.every((v, i) => Math.abs(v - want.elements[i]) < 1e-2));
});

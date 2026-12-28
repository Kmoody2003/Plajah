import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ShaderWarmer } from '../../../playkit/render/warmShaders';

/** a renderer that builds one shader per material colour, the way three shares them by content */
function fake() {
  const programs: { getUniforms(): void; used: number }[] = [], have = new Set<number>(), order: string[] = [];
  const compile = (s: { traverse(f: (o: THREE.Mesh) => void): void }): void => s.traverse((o) => { order.push(o.name); const c = (o.material as THREE.MeshBasicMaterial).color.getHex(); if (!have.has(c)) { have.add(c); programs.push({ used: 0, getUniforms() { this.used++; } }); } });
  return { r: { info: { programs }, compile } as unknown as THREE.WebGLRenderer, programs, order };
}
const box = (name: string, color: number, x: number): THREE.Mesh => { const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color })); m.name = name; m.position.x = x; m.updateMatrixWorld(); return m; };

test('one shader a step, nearest first, each finished once; shared ones cost nothing', () => {
  const { r, programs, order } = fake(), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(), at = new THREE.Vector3();
  const hidden = new THREE.Group(); hidden.name = 'editor'; hidden.add(box('no', 9, 0));
  scene.add(box('far', 1, 100), box('near', 2, 1), box('same', 2, 2), hidden);
  const w = new ShaderWarmer(r, scene, { gap: 0, skip: (o) => o.name === 'editor' });
  assert.equal(w.done, false);
  assert.equal(w.step(cam, at, 0), true); assert.equal(programs.length, 1); assert.deepEqual(order, ['near']);
  w.step(cam, at, 1000); assert.equal(programs.length, 2); assert.deepEqual(order, ['near', 'same', 'far']);
  assert.equal(w.done, true); assert.equal(w.built, 2); assert.ok(programs.every((p) => p.used === 1));
});

test('what is added later is found at the next look, and nothing is asked for twice', () => {
  const { r, programs, order } = fake(), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(), at = new THREE.Vector3();
  const w = new ShaderWarmer(r, scene, { gap: 0 }); scene.add(box('a', 1, 0)); w.step(cam, at, 0);
  scene.add(box('b', 3, 0)); assert.equal(w.step(cam, at, 500), false); assert.equal(programs.length, 1);
  assert.equal(w.step(cam, at, 2000), true); assert.equal(programs.length, 2); assert.deepEqual(order, ['a', 'b']);
});

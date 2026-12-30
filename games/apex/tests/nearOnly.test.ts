import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NearOnly, squaresOf } from '../../../playkit/render/nearOnly';

const wall = (): THREE.Mesh => {                                             // a barrier 8 km long, 1 m tall, a quad every 4 m
  const p: number[] = [], ix: number[] = []; for (let i = 0; i < 2000; i++) { const x = i * 4 - 4000, b = p.length / 3; p.push(x, 0, 0, x + 4, 0, 0, x + 4, 1, 0, x, 1, 0); ix.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); return new THREE.Mesh(g, new THREE.MeshBasicMaterial());
};
const posts = (n: number): THREE.InstancedMesh => { const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), n); for (let i = 0; i < n; i++) m.setMatrixAt(i, new THREE.Matrix4().setPosition(i * 4 - n * 2, 0, 0)); return m; };

test('sorting into squares keeps every triangle exactly once', () => {
  const m = wall(), q = squaresOf(m.geometry.index!.array, m.geometry.attributes.position, m.matrixWorld, 96), key = (a: ArrayLike<number>): string[] => Array.from({ length: a.length / 3 }, (_, t) => [a[t * 3], a[t * 3 + 1], a[t * 3 + 2]].join()).sort();
  assert.deepEqual(key(q.order), key(m.geometry.index!.array)); assert.equal(q.from.at(-1), q.order.length);
});

test('a long wall and a row of posts are drawn only near the camera, follow it, and come back whole on a map', () => {
  const scene = new THREE.Scene(), root = new THREE.Group(), a = wall(), b = posts(3000); scene.add(root); root.add(a, b); scene.updateMatrixWorld();
  let on = true; const near = new NearOnly({ on: () => on, triangles: 1000 }), at = new THREE.Vector3(-4000, 0, 0); near.add(root); near.add(root); near.prepare(2000);
  for (let i = 0; i < 4; i++) near.update(at);
  const [sa, sb] = [a.children[0] as THREE.Mesh, b.children[0] as THREE.InstancedMesh];
  assert.equal(near.stats.meshes, 2); assert.equal(a.layers.mask, 0); assert.equal(sa.layers.mask, 1);
  const tris = sa.geometry.drawRange.count / 3; assert.ok(tris > 350 && tris < 520, 'about 700 to 900 m of 8 km: ' + tris);
  at.set(0, 0, 0); for (let i = 0; i < 3; i++) near.update(at);
  const m = new THREE.Matrix4(), xs = Array.from({ length: sb.count }, (_, i) => { sb.getMatrixAt(i, m); return m.elements[12]; }); const reach = Math.sqrt(0.75) / 0.003 + 60;
  assert.ok(Math.max(...xs) <= reach && Math.min(...xs) >= -reach && xs.length > 150, 'posts to ' + reach);
  const used = new Set(Array.from({ length: sa.geometry.drawRange.count }, (_, i) => a.geometry.attributes.position.getX(sa.geometry.index!.getX(i)))); assert.ok(used.has(0) && !used.has(-3996));
  on = false; near.update(at); assert.equal(a.layers.mask, 1); assert.equal(sa.layers.mask, 0);
  on = true; near.update(at); assert.equal(sa.layers.mask, 1); near.dispose(); assert.equal(a.layers.mask, 1); assert.equal(a.children.length, 0);
});

test('thin posts go sooner than thick ones of the same height', () => {
  const row = (w: number): THREE.InstancedMesh => { const m = posts(3000), x = new THREE.Matrix4(); for (let i = 0; i < 3000; i++) m.setMatrixAt(i, x.makeScale(w, 4, w).setPosition(i * 4 - 6000, 0, 0)); return m; };
  const root = new THREE.Group(), thick = row(1), thin = row(0.08); root.add(thick, thin); root.updateMatrixWorld(true); const near = new NearOnly({ on: () => true, triangles: 1000 }); near.add(root); near.prepare(2000); near.update(new THREE.Vector3());near.update(new THREE.Vector3());
  const n = (m: THREE.Mesh): number => (m.children[0] as THREE.InstancedMesh).count; assert.ok(Math.abs(n(thin) - 190) < 4, 'to 380 m: ' + n(thin)); assert.ok(n(thick) > 470, String(n(thick)));
});

test('a mesh put somewhere else after it was sorted is sorted again', () => {
  const root = new THREE.Group(), a = wall(); root.add(a); root.updateMatrixWorld(true); const near = new NearOnly({ on: () => true, triangles: 1000 }), at = new THREE.Vector3(-4000, 0, 0); near.add(root); near.prepare(2000); near.update(at);
  const before = near.stats.now; assert.ok(before > 100); a.position.x = 50000; root.updateMatrixWorld(true); near.update(at); assert.equal(a.layers.mask, 1); near.prepare(2000); near.update(at); assert.equal(near.stats.now, 0); assert.equal(near.stats.meshes, 1);
});

test('pieces that keep moving are left alone; small, dynamic and special meshes are not taken', () => {
  const root = new THREE.Group(), b = posts(3000), few = posts(20), drawn = posts(3000); drawn.onBeforeRender = () => undefined; root.add(b, few, drawn); root.updateMatrixWorld(true);
  const near = new NearOnly({ on: () => true, triangles: 1000 }), at = new THREE.Vector3(); near.add(root); near.prepare(2000); near.update(at); assert.equal(near.stats.meshes, 1);
  for (let i = 0; i < 12; i++) { b.instanceMatrix.needsUpdate = true; near.update(at); }
  assert.equal(near.stats.meshes, 0); assert.equal(b.layers.mask, 1); assert.equal(b.children.length, 0);
});

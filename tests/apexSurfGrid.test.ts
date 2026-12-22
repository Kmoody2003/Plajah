import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SurfGrid } from '../games/apex/src/surfGrid';

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const road = (indexed = true) => {
  const g = new THREE.PlaneGeometry(20 + rnd() * 80, 8, 12, 2); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(indexed ? g : g.toNonIndexed());
  m.position.set((rnd() - 0.5) * 400, rnd() * 12, (rnd() - 0.5) * 400); m.rotation.set(rnd() * 0.1, rnd() * 6, 0);
  return m;
};
/** the answer worked out from every triangle, with no grid */
const brute = (meshes: THREE.Mesh[], x: number, z: number): number => {
  let top = -1e9; const hit = new THREE.Vector3(), ray = new THREE.Ray(new THREE.Vector3(x, 1e4, z), new THREE.Vector3(0, -1, 0));
  for (const m of meshes) { m.updateMatrixWorld(true); const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k).applyMatrix4(m.matrixWorld)); if (ray.intersectTriangle(a, b, c, false, hit)) top = Math.max(top, hit.y); } }
  return top;
};

test('surface grid: grown road by road it equals a full rebuild, and the triangles themselves', () => {
  const meshes: THREE.Mesh[] = [], grid = new SurfGrid();
  for (let i = 0; i < 25; i++) {
    meshes.push(road(i % 3 !== 0)); grid.invalidate();
    if (i % 4 === 0) grid.top(meshes, 0, 0);
  }
  assert.equal(grid.compareWithRebuild(meshes).differences, 0);
  assert.equal(grid.stats.rebuilds, 0);
  let on = 0;
  for (let i = 0; i < 2500; i++) {
    const x = (rnd() - 0.5) * 400, z = (rnd() - 0.5) * 400, got = grid.top(meshes, x, z), want = brute(meshes, x, z);
    if (want > -1e8) { on++; assert.ok(Math.abs(got - want) < 1e-2, `${got} vs ${want}`); }
  }
  assert.ok(on > 50);
});

test('surface grid: removing, moving or editing a surface starts it over; steps can be interrupted by a query', () => {
  const meshes = Array.from({ length: 8 }, () => road()), grid = new SurfGrid();
  grid.sync(meshes);
  const change = [
    () => meshes.splice(2, 1),
    () => { meshes[1].position.y += 5; },
    () => { const p = meshes[0].geometry.attributes.position as THREE.BufferAttribute; p.setY(0, 9); p.needsUpdate = true; },
  ];
  for (const [i, c] of change.entries()) { c(); grid.invalidate(); assert.equal(grid.compareWithRebuild(meshes).differences, 0); assert.equal(grid.stats.rebuilds, i + 1); }
  meshes.push(road(), road(), road()); grid.invalidate();
  const steps = grid.steps(meshes); steps.next(); grid.top(meshes, 1, 1); for (const _ of steps) { /* finish */ }
  assert.equal(grid.compareWithRebuild(meshes).differences, 0);
});

test('surface grid: a surface removed between steps does not stay in the grid', () => {
  const meshes = Array.from({ length: 6 }, () => road()), grid = new SurfGrid();
  const steps = grid.steps(meshes); steps.next(); steps.next(); steps.next();
  meshes.splice(1, 1); grid.invalidate();
  for (const _ of steps) { /* finish */ }
  assert.equal(grid.ready, false);
  grid.top(meshes, 0, 0);
  assert.equal(grid.ready, true);
  assert.equal(grid.compareWithRebuild(meshes).differences, 0);
});

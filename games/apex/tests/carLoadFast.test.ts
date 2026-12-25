import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { byteMedian, firstHitZ, ownFrame } from '../src/carLoadFast';

let seed = 7; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('the fast ray gives the raycaster\'s nearest hit, for every side, indexed or not', () => {
  let hits = 0, misses = 0;
  for (let k = 0; k < 400; k++) {
    const meshes = Array.from({ length: 1 + (k % 3) }, (_, i) => {
      let g: THREE.BufferGeometry = i % 2 ? new THREE.TorusKnotGeometry(0.5, 0.18, 60, 8) : new THREE.SphereGeometry(0.8, 18, 12);
      if (k % 4 === 1) g = g.toNonIndexed();
      if (k % 5 === 2) g.setDrawRange(30, 600);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide][k % 3] }));
      m.position.set(rnd() - 0.5, rnd() - 0.5, rnd() * 4 - 2); m.rotation.set(rnd() * 3, rnd() * 3, 0); m.scale.set(0.6 + rnd(), 0.6 + rnd(), k % 7 === 3 ? -1 : 1); m.updateMatrixWorld(true);
      return m;
    });
    const dir = k & 1 ? 1 : -1, from = new THREE.Vector3((rnd() - 0.5) * 1.6, (rnd() - 0.5) * 1.6, dir * 6), d = new THREE.Vector3(0, 0, -dir), rc = new THREE.Raycaster(from, d); rc.far = 7;
    const want = rc.intersectObjects(meshes, false)[0]?.point.z ?? null, got = firstHitZ(meshes, from, d, 7);
    if (want === null) { misses++; assert.equal(got, null, `case ${k}`); } else { hits++; assert.ok(got !== null && Math.abs(got - want) < 1e-9, `case ${k}: ${got} for ${want}`); }
  }
  assert.ok(hits > 100 && misses > 20, `${hits} hits, ${misses} misses`);
});

test('the byte median is the sorted upper median', () => {
  for (const n of [0, 1, 2, 3, 10, 999, 1000]) {
    const l = Array.from({ length: n }, () => Math.floor(rnd() * 256)), bins = new Uint32Array(256); for (const v of l) bins[v]++;
    assert.equal(byteMedian(bins, n), l.sort((a, b) => a - b)[n >> 1] ?? 0);
  }
});

test('callers are let through one at a time, in order, with no frames to wait for', async () => {
  const seen: number[] = []; await Promise.all([0, 1, 2, 3].map((i) => ownFrame().then(() => { seen.push(i); })));
  assert.deepEqual(seen, [0, 1, 2, 3]);
});

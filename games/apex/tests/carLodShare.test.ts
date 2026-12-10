import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildTriClassIndex, installScreenSizeLod, screenSizeDistance, transferTriClass, LOD_REF_FOV } from '../src/carLodShare';

test('screen-size distance: plain distance at the reference FOV, much nearer through a long lens', () => {
  assert.ok(Math.abs(screenSizeDistance(40, LOD_REF_FOV) - 40) < 1e-9);
  assert.ok(screenSizeDistance(40, 15) < 40 * 0.25);
  assert.ok(screenSizeDistance(40, 90) > 40);
});

test('a car 40 m away through a 15 degree lens shows its near level', () => {
  const lod = installScreenSizeLod(new THREE.LOD());
  const near = new THREE.Group(), mid = new THREE.Group(), far = new THREE.Group();
  lod.addLevel(near, 0); lod.addLevel(mid, 14); lod.addLevel(far, 45);
  lod.updateMatrixWorld(true);
  const cam = new THREE.PerspectiveCamera(15, 1, 0.1, 1000);
  cam.position.set(0, 0, 40); cam.updateMatrixWorld(true);
  lod.update(cam);
  assert.equal(lod.getCurrentLevel(), 0);
  cam.fov = 60; lod.update(cam);
  assert.equal(lod.getCurrentLevel(), 1);
});

test('glass classes transfer from the best level to a coarser one', () => {
  // fine: a 20x20 grid plane, the upper half "glass" (class 1); coarse: the same plane as 4x4
  const fine = new THREE.PlaneGeometry(2, 2, 20, 20), coarse = new THREE.PlaneGeometry(2, 2, 4, 4);
  const pos = fine.getAttribute('position'), idx = fine.index!.array;
  const cls = new Uint8Array(idx.length / 3);
  for (let t = 0; t < cls.length; t++) cls[t] = (pos.getY(idx[t * 3]) + pos.getY(idx[t * 3 + 1]) + pos.getY(idx[t * 3 + 2])) / 3 > 0 ? 1 : 0;
  const out = transferTriClass(coarse, buildTriClassIndex(fine, cls), 0.4);
  const cp = coarse.getAttribute('position'), ci = coarse.index!.array;
  for (let t = 0; t < out.length; t++) {
    const cy = (cp.getY(ci[t * 3]) + cp.getY(ci[t * 3 + 1]) + cp.getY(ci[t * 3 + 2])) / 3;
    assert.equal(out[t], cy > 0 ? 1 : 0, `triangle ${t} at y ${cy}`);
  }
});

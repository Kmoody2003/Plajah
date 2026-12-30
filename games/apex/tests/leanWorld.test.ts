import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installLeanWorld, placeForDrawing } from '../../../playkit/render/leanWorld';

test('while driving, tiny and far things are left out and hidden ones wait for their matrix until shown', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1e5); camera.updateMatrixWorld();
  const box = (size: number, z: number): THREE.Mesh => { const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size)); m.position.z = z; scene.add(m); return m; };
  const near = box(1, -20), tiny = box(0.5, -400), hill = box(200, -9000), venue = box(200, -9000); venue.userData.farCut = 3500;
  const car = new THREE.Group(), seat = new THREE.Mesh(new THREE.BoxGeometry()); car.add(seat); scene.add(car);
  let drawn: THREE.Object3D[] = [], on = true;
  const renderer = { render(s: THREE.Scene, c: THREE.PerspectiveCamera) {
    s.updateMatrixWorld();
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
    drawn = [near, tiny, hill, venue].filter((o) => f.intersectsObject(o));
  } } as unknown as THREE.WebGLRenderer;
  const lean = installLeanWorld(renderer, { scene, on: () => on });
  renderer.render(scene, camera); assert.deepEqual(drawn, [near, hill]); assert.equal(lean.small, 2);
  on = false; renderer.render(scene, camera); assert.equal(drawn.length, 4); on = true;
  seat.visible = false; car.position.x = 5; renderer.render(scene, camera);
  assert.equal(seat.matrixWorld.elements[12], 0); assert.equal(lean.asleep, 1);
  renderer.render(scene, camera); seat.visible = true; renderer.render(scene, camera);
  assert.equal(seat.matrixWorld.elements[12], 5, 'it catches up the moment it is shown');
  seat.visible = false; car.position.x = 9; scene.updateMatrixWorld(); assert.equal(seat.matrixWorld.elements[12], 9, 'outside a render the walk is the usual one');
  car.position.x = 12; placeForDrawing(scene); assert.equal(seat.matrixWorld.elements[12], 9, 'ahead of a picture hidden things sit it out too'); assert.equal(car.matrixWorld.elements[12], 12);
  on = false; placeForDrawing(scene); assert.equal(seat.matrixWorld.elements[12], 12, 'not on a map'); on = true;
});

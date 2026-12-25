import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { markStill, markStillChildren, markMoved, staleUnderStill, stillSubtrees } from '../../../playkit/render/stillSubtrees';

const fixed = (x = 0): THREE.Mesh => { const m = new THREE.Mesh(); m.position.x = x; m.matrixAutoUpdate = false; m.updateMatrix(); return m; };
function world(): { scene: THREE.Scene; town: THREE.Group; a: THREE.Mesh; frame: () => { skipped: number; walked: number } } {
  const scene = new THREE.Scene(), town = new THREE.Group(), a = fixed(3);
  town.add(a); scene.add(town); markStill(town);
  const frame = (): { skipped: number; walked: number } => { stillSubtrees.resetCounts(); scene.updateMatrixWorld(); return { skipped: stillSubtrees.skipped, walked: stillSubtrees.walked }; };
  return { scene, town, a, frame };
}

test('a group where nothing changes is walked once, then skipped', () => {
  const { a, frame, scene } = world();
  assert.deepEqual(frame(), { skipped: 0, walked: 1 });
  assert.equal(a.matrixWorld.elements[12], 3);
  assert.deepEqual(frame(), { skipped: 1, walked: 0 });
  assert.deepEqual(staleUnderStill(scene), []);
});

test('adding, placing with updateMatrix, removing: each is picked up on the next frame, at any depth', () => {
  const { town, a, frame, scene } = world(); frame(); frame();
  const inner = new THREE.Group(), b = fixed(5); inner.matrixAutoUpdate = false; inner.add(b); town.add(inner);
  assert.equal(frame().walked, 1); assert.equal(b.matrixWorld.elements[12], 5); assert.equal(frame().skipped, 1);
  const c = fixed(7); inner.add(c);                                         // two levels down
  assert.equal(frame().walked, 1); assert.equal(c.matrixWorld.elements[12], 7);
  a.position.x = 9; a.updateMatrix();
  assert.equal(frame().walked, 1); assert.equal(a.matrixWorld.elements[12], 9);
  inner.remove(c); assert.equal(frame().walked, 1); assert.equal(frame().skipped, 1);
  assert.deepEqual(staleUnderStill(scene), []);
});

test('moving the group, or its parent, moves what is under it', () => {
  const { scene, town, a, frame } = world(); frame(); frame();
  town.position.y = 2; frame(); assert.equal(a.matrixWorld.elements[13], 2);
  assert.equal(frame().skipped, 1);
  scene.position.z = 4; frame(); assert.equal(a.matrixWorld.elements[14], 4);
});

test('a group holding anything that updates itself is never skipped', () => {
  const { town, frame } = world(); frame();
  const car = new THREE.Mesh(); town.add(car);                              // matrixAutoUpdate on
  frame();
  car.position.x = 1; assert.equal(frame().walked, 1); assert.equal(car.matrixWorld.elements[12], 1);
  car.position.x = 2; assert.equal(frame().walked, 1); assert.equal(car.matrixWorld.elements[12], 2);
  town.remove(car); frame(); assert.equal(frame().skipped, 1);
});

test('direct matrix writes need markMoved, and the review check finds one that was missed', () => {
  const { scene, a, frame } = world(); frame(); frame();
  a.matrix.makeTranslation(11, 0, 0); a.matrixWorldNeedsUpdate = true;
  frame(); assert.equal(a.matrixWorld.elements[12], 3);
  assert.equal(staleUnderStill(scene).length, 1);
  markMoved(a); frame(); assert.equal(a.matrixWorld.elements[12], 11);
  assert.deepEqual(staleUnderStill(scene), []);
});

test('children of a container become still groups as they arrive; switched off, three walks everything', () => {
  const scene = new THREE.Scene(), box = new THREE.Group(); scene.add(box);
  const one = new THREE.Group(); one.add(fixed(1)); box.add(one);
  markStillChildren(box);
  const two = new THREE.Group(), t = fixed(2); two.add(t); box.add(two);
  const mover = new THREE.Mesh(); scene.add(mover);
  scene.updateMatrixWorld(); stillSubtrees.resetCounts(); scene.updateMatrixWorld();
  assert.equal(stillSubtrees.skipped, 2); assert.equal(t.matrixWorld.elements[12], 2);
  stillSubtrees.enabled = false; stillSubtrees.resetCounts(); scene.updateMatrixWorld();
  assert.equal(stillSubtrees.skipped, 0); assert.equal(stillSubtrees.walked, 2);
  stillSubtrees.enabled = true;
});

test('objects switched to fixed after they were placed stop keeping the group awake', () => {
  const { town, frame } = world(); frame();
  const sign = new THREE.Mesh(); town.add(sign); frame();
  sign.updateMatrix(); sign.matrixAutoUpdate = false;                       // the order that reports nothing
  for (let i = 0; i < 70; i++) frame();
  assert.equal(frame().skipped, 1);
});

test('a fix group composes what arrives once, then skips; a later move is reported until updateMatrix is called', () => {
  const scene = new THREE.Scene(), yard = new THREE.Group(), train = new THREE.Group(); train.name = 'trains';
  const rail = new THREE.Group(); rail.add(yard, train); scene.add(rail);
  markStillChildren(rail, { fix: true, except: (c) => c.name === 'trains' });
  const post = new THREE.Mesh(), holder = new THREE.Group(); holder.position.set(0, 4, 0); post.position.x = 6; holder.add(post); yard.add(holder);   // both self-updating as built
  const car = new THREE.Mesh(); train.add(car);
  scene.updateMatrixWorld(); stillSubtrees.resetCounts(); scene.updateMatrixWorld();
  assert.equal(stillSubtrees.skipped, 1);
  assert.deepEqual([post.matrixWorld.elements[12], post.matrixWorld.elements[13], post.matrixAutoUpdate, car.matrixAutoUpdate], [6, 4, false, true]);
  car.position.x = 3; scene.updateMatrixWorld(); assert.equal(car.matrixWorld.elements[12], 3);
  post.position.x = 8; scene.updateMatrixWorld();
  assert.equal(staleUnderStill(scene).length, 1);
  post.updateMatrix(); scene.updateMatrixWorld();
  assert.equal(post.matrixWorld.elements[12], 8); assert.deepEqual(staleUnderStill(scene), []);
});

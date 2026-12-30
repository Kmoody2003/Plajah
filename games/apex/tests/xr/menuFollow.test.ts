import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapStep } from '../../../../playkit/xr/mapStep';
import * as THREE from 'three';
import { glassPiece, menuSpan, menuTurn } from '../../../../playkit/xr/floatingPage';
import { FirstSight } from '../../../../playkit/render/firstSight';

const d = Math.PI / 180;
const span = menuSpan([{ yaw: 25 * d, pitch: 5 * d, far: 1, w: 20 * d, h: 30 * d }, { yaw: -25 * d, pitch: 0, far: 1, w: 20 * d, h: 30 * d }]);
const settle = (yaw: number, pitch: number, from = { yaw: 0, pitch: 0 }) => { let m = { ...from, going: false }; for (let i = 0; i < 200; i++) m = menuTurn({ yaw: yaw * d, pitch: pitch * d }, m, span, m.going, 0.1); return m; };

test('an instrument that grows by a digit, or shakes a little, keeps its panel', () => {
  const e = { left: 100, top: 50, width: 120, height: 30 }, has = glassPiece(e, null)!; assert.ok(has.left <= 80 && has.left + has.width >= 240 && has.top <= 38 && has.top + has.height >= 92);
  assert.equal(glassPiece({ ...e, width: 130, left: 95 }, has), null); assert.ok(glassPiece({ ...e, width: 400 }, has)); assert.ok(glassPiece({ ...e, left: 700 }, has));
  assert.ok(glassPiece({ left: 110, top: 55, width: 10, height: 10 }, { left: 0, top: 0, width: 640, height: 320 }), 'a far too large one is given back');
});
test('looking about inside a menu leaves it where it is', () => { for (const y of [-38, -20, 0, 20, 38]) assert.equal(settle(y, 0).yaw, 0); });
test('turning away brings the whole menu round, also past the back', () => {
  for (const y of [60, -60, 170, -170]) assert.ok(Math.abs(settle(y, 0).yaw - y * d) < 3 * d, String(y));
  const over = settle(-120, 0, { yaw: 170 * d, pitch: 0 }); assert.ok(Math.abs(over.yaw - 240 * d) < 3 * d);       // 70 degrees on, not 290 back
});
test('looking down at the map keeps the menu at the top of the view', () => {
  const low = settle(0, -55).pitch + span.low; assert.ok(Math.abs(low - -47 * d) < d); assert.ok(Math.abs(settle(0, 0).pitch) < 1e-6);
});
test('a menu that opens while the player looks aside opens there', () => { assert.ok(Math.abs(menuTurn({ yaw: 1, pitch: 0 }, { yaw: 0, pitch: 0 }, span, false, 1, true).yaw - 1) < 1e-6); });

test('what is behind the player is sent once, unseen, and handed back as it was', () => {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(90, 1, 0.1, 1000), box = (z: number, name: string) => { const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); m.geometry.computeBoundingSphere(); m.position.z = z; m.name = name; m.castShadow = true; scene.add(m); return m; };
  const ahead = box(-20, 'ahead'), behind = box(20, 'behind'), far = box(900, 'far'), parked = box(30, 'parked'), off = box(25, 'off'), speck = box(940, 'speck'); parked.visible = off.visible = false; far.scale.setScalar(120);     // a hill on the horizon, and a kerb just as far away
  scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
  const f = new FirstSight(scene, { parked: (o) => o === parked }), at = new THREE.Vector3(); assert.equal(f.done, false);
  f.lend(cam, at, 100, 8, 500, 0);
  assert.deepEqual([ahead, behind, far, parked, off, speck].map((m) => m.frustumCulled), [true, false, false, false, true, true]); assert.equal(parked.visible, true); assert.equal(behind.castShadow, false); assert.equal(off.visible, false);
  f.giveBack(); assert.equal(parked.visible, false); assert.ok(behind.frustumCulled && behind.castShadow); assert.equal(f.count, 3); assert.equal(f.done, true);
  f.lend(cam, at, 100, 8, 500, 5000); assert.ok(behind.frustumCulled); f.giveBack();
});

test('sending ahead stops at its limit', () => {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(90, 1, 0.1, 1000); for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1, 60, 60, 60), new THREE.MeshBasicMaterial()); m.position.z = 20 + i; scene.add(m); }
  scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
  const f = new FirstSight(scene, { most: 2 }); f.lend(cam, new THREE.Vector3(), 100, 99, 500, 0); f.giveBack(); assert.ok(f.count > 0 && f.count < 6, String(f.count)); assert.equal(f.done, true);
});

test('the stick moves over the map the way the player looks', () => {
  const near = (a: { x: number; z: number }, x: number, z: number) => { assert.ok(Math.abs(a.x - x) < 1e-6 && Math.abs(a.z - z) < 1e-6, JSON.stringify(a)); };
  near(mapStep(0, -1, 0, 10), 0, -10);                       // up: away, looking along -z
  near(mapStep(1, 0, 0, 10), 10, 0);                         // right
  near(mapStep(0, -1, Math.PI / 2, 10), -10, 0);             // turned left: away is -x
  near(mapStep(0.05, 0.05, 0, 10), 0, 0);                    // a stick at rest does nothing
});

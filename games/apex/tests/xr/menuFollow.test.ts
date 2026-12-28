import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { menuSpan, menuTurn } from '../../../../playkit/xr/floatingPage';
import { FirstSight } from '../../../../playkit/render/firstSight';

const d = Math.PI / 180;
const span = menuSpan([{ yaw: 25 * d, pitch: 5 * d, far: 1, w: 20 * d, h: 30 * d }, { yaw: -25 * d, pitch: 0, far: 1, w: 20 * d, h: 30 * d }]);
const settle = (yaw: number, pitch: number, from = { yaw: 0, pitch: 0 }) => { let m = { ...from, going: false }; for (let i = 0; i < 200; i++) m = menuTurn({ yaw: yaw * d, pitch: pitch * d }, m, span, m.going, 0.1); return m; };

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
  const ahead = box(-20, 'ahead'), behind = box(20, 'behind'), far = box(900, 'far'), parked = box(30, 'parked'), off = box(25, 'off'); parked.visible = off.visible = false;
  scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
  const f = new FirstSight(scene, { parked: (o) => o === parked }), at = new THREE.Vector3(); assert.equal(f.done, false);
  f.lend(cam, at, 100, 8, 500, 0);
  assert.deepEqual([ahead, behind, far, parked, off].map((m) => m.frustumCulled), [true, false, true, false, true]); assert.equal(parked.visible, true); assert.equal(behind.castShadow, false); assert.equal(off.visible, false);
  f.giveBack(); assert.equal(parked.visible, false); assert.ok(behind.frustumCulled && behind.castShadow); assert.equal(f.count, 2); assert.equal(f.done, true);
  f.lend(cam, at, 100, 8, 500, 5000); assert.ok(behind.frustumCulled); f.giveBack();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { attachCarKit, buildCockpit, buildLiveSuspension, createDamage, linkMatrix, needleAngle, poseCorner, zoneFor } from '../src/carKit';

const W = { frontZ: 1.455, rearZ: -1.355, frontX: 0.78, rearX: 0.8, centreY: 0.355, tyreR: 0.355 };

/** a car-sized body: a subdivided box 1.9 x 1.3 x 4.7 m standing on y = 0 */
function bodyMesh(): THREE.Mesh {
  const g = new THREE.BoxGeometry(1.9, 1.3, 4.7, 16, 12, 40);
  g.translate(0, 0.65, 0);
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial());
}

test('linkMatrix maps the unit part onto the segment', () => {
  const a = new THREE.Vector3(0.2, 0.3, 1), b = new THREE.Vector3(0.6, 0.5, 1.2);
  const m = linkMatrix(a, b, 0.01);
  const base = new THREE.Vector3(0, 0, 0).applyMatrix4(m), top = new THREE.Vector3(0, 1, 0).applyMatrix4(m);
  assert.ok(base.distanceTo(a) < 1e-6);
  assert.ok(top.distanceTo(b) < 1e-6);
});

test('suspension: chassis pickups stay put, the upright rides with the wheel, the steering arm swings', () => {
  const rest = poseCorner(W, true, true, 0, 0);
  const bump = poseCorner(W, true, true, 0.08, 0);
  assert.ok(Math.abs(bump.hub.y - rest.hub.y - 0.08) < 1e-9, 'hub follows the wheel travel');
  assert.ok(bump.lowerA[1].equals(rest.lowerA[1]) && bump.upperB[1].equals(rest.upperB[1]), 'subframe pickups fixed');
  assert.ok(bump.damperHi.equals(rest.damperHi), 'damper top mount fixed');
  assert.ok(bump.damperLo.distanceTo(bump.damperHi) < rest.damperLo.distanceTo(rest.damperHi), 'damper shortens in bump');
  const steered = poseCorner(W, true, true, 0, 0.3);
  assert.ok(steered.rod[1].distanceTo(rest.rod[1]) > 0.02, 'tie-rod end moves with steering');
  // left corners sit on +x, right on -x, all inside the track
  assert.ok(rest.hub.x > 0 && poseCorner(W, true, false, 0, 0).hub.x < 0);
  assert.ok(Math.abs(rest.hub.x) < W.frontX);
  const rear = poseCorner(W, false, true, 0.05, 0.3);
  assert.ok(rear.rod[1].equals(rear.hub), 'rear driveshaft ends at the hub; rear does not steer');
});

test('suspension builds six instanced draws and updates without throwing', () => {
  const s = buildLiveSuspension(W);
  assert.equal(s.group.children.length, 6);
  s.update([0.05, -0.03, 0.2, -0.2], 0.2);   // past the clamp both ways
  assert.ok(s.corners[2].hub.y <= W.centreY + 0.16 + 1e-9 && s.corners[3].hub.y >= W.centreY - 0.15 - 1e-9);
});

test('zones follow the impact direction', () => {
  assert.equal(zoneFor(0, 1), 'front');
  assert.equal(zoneFor(0, -1), 'rear');
  assert.equal(zoneFor(1, 0), 'left');
  assert.equal(zoneFor(-1, 0.2), 'right');
  assert.equal(zoneFor(0.7, 0.7), 'front');   // a front corner is still the nose on a long car
});

test('damage dents the struck side only, stays capped, and repairs exactly', () => {
  const root = new THREE.Group();
  const m = bodyMesh();
  root.add(m);
  root.position.set(50, 0, -20); root.rotation.y = 0.7;            // world placement must not matter
  root.updateMatrixWorld(true);
  const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
  const before = Float32Array.from(pos.array as Float32Array);
  const dmg = createDamage(root, [m], { halfW: 0.95, halfL: 2.35, height: 1.3 });
  assert.equal(dmg.hit(0, 1, 1.5), null, 'a soft touch does nothing');
  const r = dmg.hit(0, 1, 14);
  assert.ok(r && r.zone === 'front');
  assert.ok(r!.point.z > 2.3, 'contact point is on the nose');
  let movedFront = 0, movedRear = 0, maxMove = 0;
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i) - before[i * 3], pos.getY(i) - before[i * 3 + 1], pos.getZ(i) - before[i * 3 + 2]);
    if (d > 1e-6) { if (before[i * 3 + 2] > 0) movedFront++; else movedRear++; }
    maxMove = Math.max(maxMove, d);
    if (d > 1e-6) assert.ok(pos.getZ(i) < before[i * 3 + 2] + 1e-9, 'nose pushed in, never out');
  }
  assert.ok(movedFront > 10 && movedRear === 0);
  assert.ok(dmg.levels.front > 0 && dmg.levels.rear === 0);
  for (let k = 0; k < 40; k++) dmg.hit(0, 1, 30);                   // pile-up
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i) - before[i * 3], pos.getY(i) - before[i * 3 + 1], pos.getZ(i) - before[i * 3 + 2]);
    assert.ok(d <= 0.15 + 1e-5, 'dent depth capped');
  }
  assert.ok(dmg.levels.front <= 1);
  dmg.repair();
  for (let i = 0; i < before.length; i++) assert.equal((pos.array as Float32Array)[i], before[i]);
  assert.equal(dmg.total(), 0);
});

test('side hit dents the left flank', () => {
  const root = new THREE.Group(); const m = bodyMesh(); root.add(m); root.updateMatrixWorld(true);
  const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
  const before = Float32Array.from(pos.array as Float32Array);
  const dmg = createDamage(root, [m], { halfW: 0.95, halfL: 2.35, height: 1.3 });
  const r = dmg.hit(1, 0, 10);
  assert.equal(r?.zone, 'left');
  for (let i = 0; i < pos.count; i++) if (pos.getX(i) !== before[i * 3]) assert.ok(before[i * 3] > 0.5, 'only the left side moved');
});

test('needles sweep 270 degrees; cockpit wheel turns the right way', () => {
  assert.ok(Math.abs(needleAngle(0, 9000) - -Math.PI * 0.75) < 1e-9);
  assert.ok(Math.abs(needleAngle(9000, 9000) - -Math.PI * 2.25) < 1e-9);
  const c = buildCockpit({ halfW: 0.76, belt: 0.97, roof: 1.31, screenBaseZ: 0.79, screenTopZ: 0.1, driverX: 0.4, accent: 0xb9531a, redlineRpm: 7500, maxRpm: 9000, maxMph: 220 });
  c.update({ steer: 0.1, rpm: 3000, speedMps: 20, gear: 3 });
  assert.ok(c.steeringWheel.rotation.z < 0, 'left steer (+) turns the wheel anticlockwise for the driver');
  assert.ok(Math.abs(c.steeringWheel.rotation.z) <= 2.6);
  c.configure({ redlineRpm: 8800 });                                 // max rpm grows to fit the redline
});

test('attachCarKit reads the shell and hides the cockpit until asked', () => {
  const g = new THREE.Group(); const m = bodyMesh(); g.add(m); g.updateMatrixWorld(true);
  const kit = attachCarKit(g, { wheels: W, bodyMeshes: [m], accent: 0xb9531a, belt: 0.97 });
  assert.ok(kit.cockpit && kit.cockpit.group.visible === false);
  assert.ok(kit.zones.front.min.z > 0 && kit.zones.rear.max.z < 0);
  const none = attachCarKit(new THREE.Group(), { wheels: W, bodyMeshes: [], accent: 0, cockpit: false });
  assert.equal(none.cockpit, null);
});

test('suspension arms are rigid: the ball joints swing on arcs, the arms never stretch through the travel', () => {
  for (const [front, left] of [[true, true], [true, false], [false, true], [false, false]] as [boolean, boolean][]) {
    const rest = poseCorner(W, front, left, 0, 0);
    const len = (p: ReturnType<typeof poseCorner>, k: 'lowerA' | 'upperA'): number => Math.hypot(p[k][0].x - p[k][1].x, p[k][0].y - p[k][1].y);
    for (const c of [-0.15, -0.06, 0.07, 0.16]) {
      const p = poseCorner(W, front, left, c, 0);
      assert.ok(Math.abs(len(p, 'lowerA') - len(rest, 'lowerA')) < 1e-6, `lower arm length at ${c}`);
      assert.ok(Math.abs(len(p, 'upperA') - len(rest, 'upperA')) < 1e-6, `upper arm length at ${c}`);
      assert.ok(Math.sign(p.lowerA[0].x) === (left ? 1 : -1), 'ball joint stays outboard');
    }
  }
});

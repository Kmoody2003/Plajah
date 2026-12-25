import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { asGroundPaint, GROUND_PAINT_ORDER, layOnGround } from '../../../playkit/render/groundPaint';

const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];

test('paint tests depth but never writes it, and draws after the road', () => {
  const m = asGroundPaint(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial()));
  const mat = m.material as THREE.Material;
  assert.equal(mat.depthWrite, false); assert.equal(mat.depthTest, true); assert.equal(mat.transparent, false);
  assert.equal(m.renderOrder, GROUND_PAINT_ORDER); assert.equal(m.castShadow, false);
});

test('every corner of a marking lies the same distance over a sloping road, at any heading', () => {
  const road = (x: number, z: number): number => 12 + x * 0.06 - z * 0.04;
  for (const yaw of [0, 0.7, 2.4, -1.9]) {
    const m = layOnGround(road, 30, -8, yaw, 0.5, 3, 0.035);
    for (const [a, b] of corners) { const p = new THREE.Vector3(a, 0, b).applyMatrix4(m); assert.ok(Math.abs(p.y - road(p.x, p.z) - 0.035) < 1e-6); }
    assert.ok(m.determinant() > 0);                                     // not mirrored: the plane still faces up
    const c = corners.map(([a, b]) => new THREE.Vector3(a, 0, b).applyMatrix4(m));
    assert.ok(Math.abs(Math.hypot(c[1].x - c[0].x, c[1].z - c[0].z) - 0.5) < 1e-6);
    assert.ok(Math.abs(Math.hypot(c[2].x - c[1].x, c[2].z - c[1].z) - 3) < 1e-6);
  }
});

test('a kerb caught by one sample does not stand the marking on edge', () => {
  const m = layOnGround((x) => (x > 0.2 ? 0.17 : 0), 0, 0, 0, 0.5, 1, 0.03);
  const p = new THREE.Vector3(0.5, 0, 0).applyMatrix4(m);
  assert.ok(p.y <= 0.03 + 0.25 * 0.2 + 1e-6);
});

test('pieces laid end to end over a bump meet without a step', () => {
  const road = (x: number, z: number): number => 0.05 * Math.sin(x * 1.3) + 0.04 * Math.cos(z * 1.7);
  const a = layOnGround(road, 0, 0, 0, 0.5, 1.5, 0.035), b = layOnGround(road, 0, 1.5, 0, 0.5, 1.5, 0.035);
  const end = new THREE.Vector3(0, 0, 0.5).applyMatrix4(a), start = new THREE.Vector3(0, 0, -0.5).applyMatrix4(b);
  assert.ok(end.distanceTo(start) < 1e-6);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { metreUvBox, cliffSurfaces } from '../src/cliffSurfaces';

test('metreUvBox lays each face in metres / tile (a 2.95 m barrier spans 1.475 tiles at 2 m, not one stretched copy)', () => {
  const g = metreUvBox(new THREE.BoxGeometry(0.55, 0.84, 2.95), 2.0);
  const uv = g.getAttribute('uv'), nr = g.getAttribute('normal');
  let sideU = [Infinity, -Infinity], sideV = [Infinity, -Infinity];
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(nr.getX(i)) > 0.5) {                       // the long side faces: u along z, v up y
      sideU = [Math.min(sideU[0], uv.getX(i)), Math.max(sideU[1], uv.getX(i))];
      sideV = [Math.min(sideV[0], uv.getY(i)), Math.max(sideV[1], uv.getY(i))];
    }
  }
  assert.ok(Math.abs(sideU[1] - sideU[0] - 2.95 / 2) < 1e-6);
  assert.ok(Math.abs(sideV[1] - sideV[0] - 0.84 / 2) < 1e-6);
});

test('no surface sets outside a browser (the materials fall back to the old look)', () => {
  assert.equal(cliffSurfaces(), null);
});

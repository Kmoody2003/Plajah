import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildParkingGarage, buildSurfaceLot } from '../src/parkingGarage';

const draws = (g: THREE.Object3D): number => { let n = 0; g.traverse((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.LineSegments).isLineSegments) n++; }); return n; };
const tris = (g: THREE.Object3D): number => { let n = 0; g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); return n; };

test('a parking garage is a handful of draws (one mesh per material), not one per column and parapet', () => {
  const G = buildParkingGarage({ name: 'T', x0: 0, z0: 0, x1: 160, z1: 90, levels: 5, y: 10 });
  // 5 levels on a 160 x 90 m footprint used to be ~110 loose meshes
  assert.ok(draws(G.group) <= 6, `draws ${draws(G.group)}`);
  assert.ok(G.stalls.length > 500);
  // every box survives the merge: 12 triangles each, decks + parapets + columns + ramps + core
  assert.ok(tris(G.group) > 12 * 60);
  // geometry stays in world space at the site (the merged mesh sits at the origin)
  const box = new THREE.Box3().setFromObject(G.group);
  assert.ok(box.min.x > -2 && box.max.x < 162 && box.min.y > 9 && box.max.y < 40, JSON.stringify(box));
});

test('a surface lot merges its lamp posts', () => {
  const S = buildSurfaceLot({ name: 'L', x0: 0, z0: 0, x1: 300, z1: 200, y: 0 });
  assert.ok(draws(S.group) <= 3, `draws ${draws(S.group)}`);
});

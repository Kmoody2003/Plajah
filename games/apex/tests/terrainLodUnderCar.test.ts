import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { populateTerrainLOD, terrainLodDistances } from '../src/enginePerf';

test('a terrain tile keeps its full detail while the car is anywhere on it, whatever its size', () => {
  for (const [cells, tv, wanted] of [[24, 120, [0, 1200, 2600, 5000]], [24, 144, [0, 1700, 3200, 5800]], [24, 56, [0, 1500, 3000, 5400]]] as const) {
    const n = tv + 1, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 3; pos[k] = i * cells; pos[k + 1] = Math.sin(i) * 3; pos[k + 2] = j * cells; nor[k + 1] = 1; }
    const g = new THREE.Group(); populateTerrainLOD(g, new THREE.MeshBasicMaterial(), n, n, pos, uv, nor, tv, [...wanted]);
    const lod = g.children[0] as THREE.LOD, cam = new THREE.PerspectiveCamera(), w = tv * cells; g.updateMatrixWorld(true);
    // out of the tile and back in: the corner must be at full detail on the way in too (three's hysteresis)
    for (const at of [[0, 0], [-9000, -9000], [0, 0], [w, w], [w, 0], [w / 2, w / 2]]) {
      cam.position.set(at[0], 40, at[1]); cam.updateMatrixWorld(); lod.update(cam);
      assert.equal(lod.getCurrentLevel(), at[0] < 0 ? 3 : 0, `tile ${w} m at ${at}`);
    }
  }
});

test('distances that already clear the tile are left as they were, and levels stay in order', () => {
  assert.deepEqual(terrainLodDistances([0, 1500, 3000, 5400], 950), [0, 1500, 3000, 5400]);
  const d = terrainLodDistances([0, 1200, 2600, 5000], 2036); assert.ok(d[1] * 0.9 >= 2336 && d[2] > d[1] && d[3] >= d[2]);
});

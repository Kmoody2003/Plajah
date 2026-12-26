import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildCurbBuffers, CURB_REACH, curbMeshes, curbReach, CurbRange } from '../src/cityCurbs';

const chunk = (x: number, y: number): THREE.Mesh => { const g = new THREE.BoxGeometry(200, 0.15, 200); g.translate(x, y, 0); return new THREE.Mesh(g); };
test('is 600 m on the street, further from above and with a zoom', () => {
    assert.equal(curbReach(1.2), CURB_REACH); assert.equal(curbReach(-20), CURB_REACH); assert.equal(curbReach(1.2, 1), CURB_REACH);
    assert.equal(curbReach(50), 2000); assert.equal(curbReach(1.2, 3.8), CURB_REACH * 2);
  });
test("hides three's far chunks and gives the Plajah renderer a reach that covers the ones left", () => {
    const r = new CurbRange(), near = chunk(500, 0), far = chunk(3000, 0); r.add(near.geometry, near, false); r.add(far.geometry, far, false);
    assert.ok(r.update({ x: 0, y: 1.2, z: 0 }, 1.9) >= CURB_REACH); assert.deepEqual([near.visible, far.visible], [true, false]);
    const up = r.update({ x: 0, y: 100, z: 0 }, 1.9); assert.deepEqual([near.visible, far.visible], [true, true]); assert.ok(up > 2800);   // the far chunk's near edge
    r.on = false; assert.equal(r.update({ x: 0, y: 1.2, z: 0 }, 1.9), 0); assert.equal(far.visible, true);
  });
test('measures height over each chunk, not over the lowest street', () => {
    const r = new CurbRange(), low = chunk(1500, 0), level = chunk(-1500, 40); r.add(low.geometry, low, false); r.add(level.geometry, level, false);
    r.update({ x: 0, y: 41, z: 0 }, 1.9); assert.deepEqual([low.visible, level.visible], [true, false]);
  });
test('keeps a twin hidden while the Plajah renderer draws it', () => {
    const r = new CurbRange(), m = chunk(0, 0); r.add(m.geometry, m, true); r.twinsHidden = true; r.update({ x: 0, y: 1, z: 0 }, 1.9); assert.equal(m.visible, false);
    r.twinsHidden = false; r.update({ x: 0, y: 1, z: 0 }, 1.9); assert.equal(m.visible, true);
  });
test('a chunk still counts after a build worker has taken its arrays', () => {
  const p = [0, 0, 0, 1, 0, 60, 0, 0, 1, 0]; const { chunks } = buildCurbBuffers([{ z: 0, p } as never], { ground: () => 3, shift: () => 0 } as never), [m] = curbMeshes(chunks, new THREE.MeshBasicMaterial());
  assert.ok(m); for (const n of ['position', 'normal']) { const a = m.geometry.getAttribute(n).array as Float32Array; structuredClone(a.buffer, { transfer: [a.buffer] }); }
  const r = new CurbRange(); r.add(m.geometry, null, true); r.update({ x: 0, y: 4, z: 0 }, 1.9); assert.equal(r.stats.near, 1);
  const bare = chunk(0, 0), a = bare.geometry.getAttribute('position'); (a as unknown as { array: Float32Array }).array = new Float32Array(0); bare.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  r.add(bare.geometry, bare, false); r.update({ x: 9000, y: 1, z: 0 }, 1.9); assert.equal(bare.visible, true);   // unknown height: never hidden
});

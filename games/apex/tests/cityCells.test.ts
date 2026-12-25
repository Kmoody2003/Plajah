import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CITY_SEED_STEP, CityCellBatches, type CityPart } from '../src/cityBatch';

(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame ??= (f: () => void) => setTimeout(f, 0);

const mat = (hex = 0xffffff): THREE.Material => new THREE.MeshStandardMaterial({ color: hex });
const part = (material: THREE.Material, at: [number, number, number][], extra: Partial<CityPart> = {}): CityPart => ({
  geometry: new THREE.BoxGeometry(4, 4, 4), material, castShadow: true,
  transforms: at.map(([x, y, z]) => new THREE.Matrix4().makeTranslation(x, y, z)), ...extra,
});
const cells = (c: CityCellBatches): THREE.Mesh[] => c.group.children as THREE.Mesh[];
/** at the origin, looking down -z */
const camera = (): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000); c.updateMatrixWorld(); return c; };

test('every part ends up in a cell, trim and colours included', async () => {
  const c = new CityCellBatches(true);
  await c.appendPartsSliced([part(mat(), [[10, 0, 10], [20, 0, 10]]), part(mat(0xaa3322), [[10, 4, 10]]), part(mat(), [[10, 8, 10]], { maxDist: 145, castShadow: false })], 520);
  assert.equal(c.instances, 4);
  assert.equal(cells(c).length, 3);                       // walls, the other colour, and the trim with its own distance
  assert.equal(cells(c).reduce((s, m) => s + m.geometry.getAttribute('position').count, 0), 4 * 24);
});

test('height above the base survives merging, whatever the ground level', async () => {
  const c = new CityCellBatches(true);
  await c.appendPartsSliced([part(mat(), [[10, 37, 10]])], 520);
  const h = cells(c)[0].geometry.getAttribute('cityHeight') as THREE.BufferAttribute;
  for (let i = 0; i < h.count; i++) {
    const level = h.getX(i) - Math.round(h.getX(i) / CITY_SEED_STEP) * CITY_SEED_STEP;
    assert.ok(Math.abs(Math.abs(level) - 2) < 1e-3, `level ${level}`);
  }
});

test('a building behind the camera still casts on the full high tier, and is off on lean tiers', async () => {
  for (const offscreen of [true, false]) {
    const c = new CityCellBatches(offscreen);
    await c.appendPartsSliced([part(mat(), [[0, 0, 60]])], 520);
    c.update(camera(), 1000, 300);
    assert.equal(cells(c)[0].visible, offscreen);
    assert.equal(cells(c)[0].castShadow, offscreen);
    assert.equal(cells(c)[0].frustumCulled, offscreen);     // three then skips it in the view pass itself
  }
});

test('trim fades out by its own distance, walls by the city distance', async () => {
  const c = new CityCellBatches(true);
  await c.appendPartsSliced([part(mat(), [[0, 0, -400]]), part(mat(), [[0, 4, -400]], { maxDist: 145, castShadow: false })], 520);
  c.update(camera(), 1000, 300);
  assert.deepEqual(cells(c).map((m) => m.visible).sort(), [false, true]);
});

test('the cell nearest the focus merges first', async () => {
  const c = new CityCellBatches(true);
  c.focus = () => ({ x: 5000, z: 0, r: 200 });
  await c.appendPartsSliced([part(mat(), [[10, 0, 10], [2600, 0, 10], [5010, 0, 10]])], 520, 80000, 0);
  assert.ok(cells(c)[0].geometry.boundingSphere!.center.x > 5000);
  await c.nearMerged();
});

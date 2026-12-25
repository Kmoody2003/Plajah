// The merged city builds what is within reach of the camera and gives back what it leaves behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
(globalThis as unknown as { requestAnimationFrame: (f: () => void) => unknown }).requestAnimationFrame = (f) => setTimeout(f, 0);
const { CityCellBatches } = await import('../src/cityBatch');

const mat = new THREE.MeshStandardMaterial(), box = new THREE.BoxGeometry(10, 10, 10);
const row = (): THREE.Matrix4[] => Array.from({ length: 21 }, (_, i) => new THREE.Matrix4().makeTranslation(i * 500 + 250, 0, 250));
const cam = (x: number): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(60, 1, 1, 5000); c.position.set(x, 50, 250); c.lookAt(x + 100, 0, 250); c.updateMatrixWorld(); return c; };
const settle = async (city: InstanceType<typeof CityCellBatches>, c: THREE.Camera): Promise<void> => { for (let i = 0; i < 60; i++) { city.update(c, 1000, 300); await new Promise((r) => setTimeout(r, 1)); } };

test('only the squares within reach are built; the rest wait', async () => {
  const city = new CityCellBatches(); city.keepMargin = 500;
  const c = cam(250); city.update(c, 1000, 300);
  await city.appendPartsSliced([{ geometry: box, material: mat, transforms: row(), castShadow: true }], 500, 80000, 1000);
  assert.equal(city.pieces, 4, 'squares 0 to 3: within 1,500 m of the camera'); assert.equal(city.nearOnly.waiting, 17);
});

test('moving on builds what comes within reach and releases what is left behind', async () => {
  const city = new CityCellBatches(); city.keepMargin = 500;
  const a = cam(250); city.update(a, 1000, 300);
  await city.appendPartsSliced([{ geometry: box, material: mat, transforms: row(), castShadow: true }], 500, 80000, 1000);
  await settle(city, cam(8250));
  const xs = city.group.children.map((m) => Math.round((m as THREE.Mesh).geometry.boundingSphere!.center.x)).sort((p, q) => p - q);
  assert.deepEqual(xs, [6750, 7250, 7750, 8250, 8750, 9250, 9750], 'three squares either side of the camera');
  assert.equal(city.nearOnly.released, 4); assert.equal(city.pieces, 7); assert.equal(city.nearOnly.waiting, 14);
  await settle(city, cam(250));
  assert.equal(city.pieces, 4, 'and back again'); assert.equal(city.instances, 21);
});

test('with no margin set, everything is built as before', async () => {
  const city = new CityCellBatches();
  city.update(cam(250), 1000, 300);
  await city.appendPartsSliced([{ geometry: box, material: mat, transforms: row(), castShadow: true }], 500, 80000, 1000);
  assert.equal(city.pieces, 21);
});

test('a sink takes merged pieces in place of three meshes, and gets them back when the player leaves', async () => {
  const city = new CityCellBatches(); city.keepMargin = 500;
  const other = new THREE.MeshStandardMaterial({ name: 'other', color: 0x334455 }), held = new Set<number>(); let n = 0, verts = 0;
  city.sink = (g, m, cast, maxDist) => { if (m !== mat) return null; assert.ok(g.index && cast && maxDist > 0); const count = g.getAttribute('position').count, id = n++; verts += count; held.add(id); return () => { verts -= count; assert.ok(held.delete(id), 'released once'); }; };
  city.update(cam(250), 1000, 300);
  await city.appendPartsSliced([{ geometry: box, material: mat, transforms: row(), castShadow: true }, { geometry: box, material: other, transforms: row(), castShadow: true }], 500, 80000, 1000);
  assert.equal(held.size, 4, 'the four squares in reach, one piece each'); assert.equal(verts, 4 * 24);
  assert.equal(city.group.children.length, 4, 'the material the sink refused is still drawn by three');
  assert.ok(city.group.children.every((m) => (m as THREE.Mesh).material === other));
  await settle(city, cam(8250));
  assert.equal(held.size, 7); assert.equal(verts, 7 * 24); assert.equal(city.group.children.length, 7);
  city.dispose(); assert.equal(held.size, 0, 'nothing left behind');
});

test('measuring mode keeps both, and shows one of the two', async () => {
  const city = new CityCellBatches(); city.sinkTwins = true; let taken = 0;
  city.sink = () => { taken++; return () => { taken--; }; };
  const c = cam(250); city.update(c, 1000, 300);
  await city.appendPartsSliced([{ geometry: box, material: mat, transforms: row(), castShadow: true }], 500, 80000, 1000);
  assert.equal(taken, 21); assert.equal(city.group.children.length, 21);
  const shown = (): number => { city.update(c, 1000, 300); return city.group.children.filter((m) => m.visible).length; };
  assert.equal(shown(), 0); city.sinkShown = false; assert.ok(shown() > 0);
});

test('a raw sink takes a square before it is merged: nothing is merged here, and it is released like any other piece', async () => {
  const city = new CityCellBatches(); city.keepMargin = 500; let live = 0, merged = 0;
  const seen: { n: number; key: string; auxY: number; x: number }[] = [];
  city.sink = () => { merged++; return () => {}; };
  city.sinkRaw = (pieces, m, cast) => { assert.ok(m === mat && cast); return pieces.map((list) => { for (const p of list) seen.push({ n: list.length, key: p.key, auxY: p.auxY, x: p.matrix.elements[12] }); live++; return () => { live--; }; }); };
  city.update(cam(250), 1000, 300);
  await city.appendPartsSliced([{ geometry: box, material: mat, transforms: row(), castShadow: true }], 500, 80000, 1000);
  assert.equal(live, 4); assert.equal(merged, 0); assert.equal(city.group.children.length, 0);
  assert.deepEqual(seen.map((s) => s.x), [250, 750, 1250, 1750]); assert.ok(seen.every((s) => s.n === 1 && s.key === box.uuid && Number.isFinite(s.auxY)));
  await settle(city, cam(8250)); assert.equal(live, 7);
  city.dispose(); assert.equal(live, 0);
});

test('a raw sink that declines leaves the square to be merged as usual', async () => {
  const city = new CityCellBatches(); city.keepMargin = 500; let asked = 0;
  city.sinkRaw = () => { asked++; return null; };
  city.update(cam(250), 1000, 300);
  await city.appendPartsSliced([{ geometry: box, material: mat, transforms: row(), castShadow: true }], 500, 80000, 1000);
  assert.equal(asked, 4); assert.equal(city.group.children.length, 4);
});

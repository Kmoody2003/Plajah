// Fixed scenery moved into shared pages: the originals stay as stand-ins and keep deciding what is drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { PagedGroup, PAGED_LAYER } from '../../../playkit/render/pagedGroup';

const box = (mat: THREE.Material, x: number): THREE.Mesh => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat); m.position.set(x, 0, 0); return m; };
const cam = (): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(60, 1, 0.1, 1000); c.position.set(0, 0, 20); c.updateMatrixWorld(); return c; };
const drawn = (m: THREE.Mesh, c: THREE.Camera): number => { (m.onBeforeRender as unknown as (...a: unknown[]) => void).call(m, null, null, c); return (m.geometry.indirectOffset as unknown as number[]).length; };
const pagesOf = (root: THREE.Object3D): THREE.Mesh[] => root.children.filter((c) => c.userData.pkPaged && c.name.endsWith('(paged)')) as THREE.Mesh[];

test('meshes that share a material become one page, baked where they stood', async () => {
  const root = new THREE.Group(), mat = new THREE.MeshStandardMaterial(), other = new THREE.MeshStandardMaterial();
  const row = new THREE.Group(); row.position.set(0, 5, 0); root.add(row);
  const boxes = [0, 2, 4, 6].map((x) => box(mat, x)); for (const b of boxes) row.add(b);
  root.add(box(other, 0));                                             // one of a kind: left alone
  const pg = new PagedGroup(root);
  assert.equal(await pg.adopt(), 4);
  assert.equal(await pg.adopt(), 0, 'nothing new the second time');
  const pages = pagesOf(root);
  assert.equal(pages.length, 1); assert.equal(pages[0].material, mat);
  assert.ok(boxes.every((b) => b.layers.mask === 1 << PAGED_LAYER)); assert.equal(pg.stats.left, 1);
  const pos = pages[0].geometry.getAttribute('position'); let maxX = -Infinity, minY = Infinity;
  for (let i = 0; i < 4 * 24; i++) { maxX = Math.max(maxX, pos.getX(i)); minY = Math.min(minY, pos.getY(i)); }
  assert.equal(maxX, 6.5); assert.equal(minY, 4.5);
});

test('the stand-ins decide what is drawn', async () => {
  const root = new THREE.Group(), mat = new THREE.MeshStandardMaterial();
  const boxes = [0, 2, 4, 500].map((x) => box(mat, x)); for (const b of boxes) { b.castShadow = true; root.add(b); }
  const pg = new PagedGroup(root); await pg.adopt();
  const page = pagesOf(root)[0], c = cam();
  pg.update(c);
  assert.equal(drawn(page, c), 3, 'the far box is outside the view');
  boxes[0].visible = false; pg.update(c);
  assert.equal(drawn(page, c), 2);
  boxes[0].visible = true; boxes[1].castShadow = false; pg.update(c);
  (page.onBeforeShadow as unknown as () => void)(); const inShadow = drawn(page, c); (page.onAfterShadow as unknown as () => void)();
  assert.equal(inShadow, 3, 'three casters: the far one casts from off screen, one was switched off');
  for (const b of boxes) b.visible = false; pg.update(c);
  assert.equal(page.visible, false);
});

test('left alone: see-through, instanced, and shader materials away from the origin', async () => {
  const root = new THREE.Group(), glass = new THREE.MeshStandardMaterial({ transparent: true }), node = new THREE.MeshStandardNodeMaterial(), solid = new THREE.MeshStandardMaterial();
  for (const x of [0, 1, 2]) { root.add(box(glass, x)); root.add(box(node, x + 1)); root.add(new THREE.InstancedMesh(new THREE.BoxGeometry(), solid, 2)); }
  const atOrigin = [0, 1, 2].map(() => { const m = box(node, 0); return m; }); for (const m of atOrigin) root.add(m);
  const pg = new PagedGroup(root);
  assert.equal(await pg.adopt(), 3, 'only the shader-material meshes at the origin');
  assert.ok(atOrigin.every((m) => m.userData.pkPaged));
});

test('lines keep being lines', async () => {
  const root = new THREE.Group(), mat = new THREE.LineBasicMaterial();
  for (const x of [0, 1, 2]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([x, 0, 0, x, 1, 0], 3)); root.add(new THREE.LineSegments(g, mat)); }
  const pg = new PagedGroup(root); assert.equal(await pg.adopt(), 3);
  const page = pagesOf(root)[0] as unknown as THREE.LineSegments;
  assert.equal(page.isLineSegments, true); assert.deepEqual([...(page.geometry.index!.array as Uint32Array).subarray(0, 6)], [0, 1, 2, 3, 4, 5]);
});

test('a mesh that moves, or leaves the scene, is handed back', async () => {
  const root = new THREE.Group(), mat = new THREE.MeshStandardMaterial();
  const boxes = [0, 2, 4, 6].map((x) => box(mat, x)); for (const b of boxes) root.add(b);
  const pg = new PagedGroup(root); await pg.adopt();
  const page = pagesOf(root)[0], c = cam();
  pg.update(c); assert.equal(drawn(page, c), 4);
  boxes[0].position.y = 1; boxes[0].updateMatrixWorld();
  root.remove(boxes[1]);
  pg.update(c);
  assert.equal(drawn(page, c), 2);
  assert.equal(boxes[0].layers.mask, 1, 'three draws the moved one itself again'); assert.equal(pg.stats.released, 1);
  assert.equal(await pg.adopt(), 0, 'and it is not taken again');
});

test('a branch can be kept out', async () => {
  const root = new THREE.Group(), mat = new THREE.MeshStandardMaterial(), trains = new THREE.Group(); trains.name = 'trains'; root.add(trains);
  for (const x of [0, 1, 2]) { root.add(box(mat, x)); trains.add(box(mat, x)); }
  const pg = new PagedGroup(root, { skip: (o) => o.name === 'trains' });
  assert.equal(await pg.adopt(), 3);
  assert.ok(trains.children.every((t) => t.layers.mask === 1));
});

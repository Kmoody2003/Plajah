import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { FarTogether, plainLook } from '../../../playkit/render/farTogether';

const cam0 = (): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(60, 1, 0.1, 5000); c.position.set(0, 3, 0); c.lookAt(0, 3, -100); c.updateMatrixWorld(); return c; };
const asks = (c: THREE.Camera): { intersectsObject(o: THREE.Object3D, c?: THREE.Camera): boolean } => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)) as never;
function park(n = 6, z = -1000): { scene: THREE.Scene; root: THREE.Group; things: THREE.Mesh[] } {
  const scene = new THREE.Scene(), root = new THREE.Group(), things: THREE.Mesh[] = []; scene.add(root);
  for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.1 * (i + 1), 0.2, 0.3), roughness: 0.5 })); m.position.set(10 + i * 5, 1, z); root.add(m); things.push(m); }
  scene.updateMatrixWorld(true); return { scene, root, things };
}
const settle = (f: FarTogether): void => { for (let i = 0; i < 4; i++) { f.update(); f.work(50, 0); } f.update(); };

test('far things become one shape at the same places; the given camera passes them over, others do not', () => {
  const { scene, root, things } = park(), camera = cam0(), f = new FarTogether({ scene, camera, roots: () => [root], on: () => true, average: () => null }), q = asks(camera); settle(f);
  assert.equal(f.stats.joined, 6); assert.equal(f.pages.length, 1); for (const t of things) { assert.equal(q.intersectsObject(t, camera), false); assert.equal(q.intersectsObject(t, camera.clone()), true); assert.equal(q.intersectsObject(t), true); }
  const page = f.pages[0].mesh, g = page.geometry; assert.equal(q.intersectsObject(page, camera), true); assert.equal(q.intersectsObject(page, camera.clone()), false); assert.equal(g.drawRange.count, 6 * 36);
  // every corner of every triangle where the thing has it, facing the same way
  const v = new THREE.Vector3(), w = new THREE.Vector3(); let at = 0; for (const { mesh: t } of f.pages[0].things) { const ix = t.geometry.index!; for (let j = 0; j < ix.count; j++) { v.fromBufferAttribute(t.geometry.attributes.position as THREE.BufferAttribute, ix.getX(j)).applyMatrix4(t.matrixWorld); w.fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, g.index!.getX(at++)); assert.ok(v.distanceTo(w) < 1e-3); } }
  f.enabled = false; f.update(); assert.equal(q.intersectsObject(things[0], camera), true); assert.equal(q.intersectsObject(page, camera), false); f.dispose();
});

test('near things, moving things, hidden things and repainted things draw themselves', () => {
  const { scene, root, things } = park(), camera = cam0(), f = new FarTogether({ scene, camera, roots: () => [root], on: () => true, average: () => null }), q = asks(camera); settle(f);
  things[0].visible = false; f.update(); assert.equal(f.stats.joined, 5); assert.equal(f.pages[0].mesh.geometry.drawRange.count, 5 * 36); things[0].visible = true; f.update(); assert.equal(f.stats.joined, 6);
  things[1].position.x += 1; things[1].updateMatrixWorld(true); f.update(); assert.equal(q.intersectsObject(things[1], camera), true); things[2].material = new THREE.MeshStandardMaterial(); f.update(); assert.equal(q.intersectsObject(things[2], camera), true); assert.equal(f.stats.joined, 4);
  root.visible = false; f.update(); assert.equal(f.stats.joined, 0); root.visible = true; f.update(); assert.equal(f.stats.joined, 4);
  camera.position.z = -700; camera.updateMatrixWorld(); f.update(); assert.equal(f.stats.joined, 0); assert.equal(asks(camera).intersectsObject(things[3], camera), true); f.dispose();
});

test('switched off out of the picture is not hidden: the page is not made anew each time the head turns', () => {
  const { scene, root, things } = park(), camera = cam0(), f = new FarTogether({ scene, camera, roots: () => [root], on: () => true, average: () => null }); settle(f); const fills = f.stats.fills;
  camera.lookAt(700, 3, -1000); camera.updateMatrixWorld(); for (const t of things) t.visible = false; f.update(); camera.lookAt(0, 3, -1000); camera.updateMatrixWorld(); for (const t of things) t.visible = true; f.update(); assert.equal(f.stats.fills, fills); assert.equal(f.stats.joined, 6); f.dispose();
});

test('nothing is passed over before the shared shader has been drawn', async () => {
  const { scene, root, things } = park(), camera = cam0(); let done!: (ok: boolean) => void; const f = new FarTogether({ scene, camera, roots: () => [root], on: () => true, average: () => null, drawn: () => new Promise((r) => { done = r; }) }), q = asks(camera); settle(f);
  assert.equal(q.intersectsObject(f.pages[0].mesh, camera), true); assert.equal(q.intersectsObject(things[0], camera), true); done(true); await Promise.resolve(); await Promise.resolve(); assert.equal(q.intersectsObject(things[0], camera), false); f.dispose();
});

test('copies, mirrored things and lamps that change keep their looks; see-through and unrepeated pictures are left alone', () => {
  const { scene, root, things } = park(3), camera = cam0(), lamp = things[0].material as THREE.MeshStandardMaterial;
  const many = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 3); for (let i = 0; i < 3; i++) many.setMatrixAt(i, new THREE.Matrix4().makeScale(i === 1 ? -1 : 1, 1, 1).setPosition(i * 4, 0, -1000)); root.add(many); const glass = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 })); glass.position.z = -1000; root.add(glass); scene.updateMatrixWorld(true);
  const f = new FarTogether({ scene, camera, roots: () => [root], on: () => true, average: () => null }); settle(f); assert.equal(f.stats.joined, 4); assert.equal(asks(camera).intersectsObject(glass, camera), true);
  const g = f.pages[0].mesh.geometry, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < g.drawRange.count; i += 3) { const k = g.index!.getX(i); a.fromBufferAttribute(p, k); b.fromBufferAttribute(p, g.index!.getX(i + 1)).sub(a); c.fromBufferAttribute(p, g.index!.getX(i + 2)).sub(a); n.fromBufferAttribute(g.attributes.normal as THREE.BufferAttribute, k); assert.ok(b.cross(c).dot(n) > 0, 'every triangle faces the way its normal says'); }
  const was = f.palette.version; f.update(); assert.equal(f.palette.version, was); lamp.emissive.set(1, 1, 1); f.update(); assert.ok(f.palette.version > was);
  const t = new THREE.Texture(); assert.equal(plainLook(new THREE.MeshStandardMaterial({ map: t }), () => [1, 1, 1]), null); t.wrapS = THREE.RepeatWrapping; assert.equal(plainLook(new THREE.MeshStandardMaterial({ map: t }), () => [1, 1, 1])!.pictures, true); f.dispose();
});

test('a page is drawn only while something on it can be seen', () => {
  const { scene, root, things } = park(), camera = cam0(), away = new Set<THREE.Object3D>(things), f = new FarTogether({ scene, camera, roots: () => [root], on: () => true, average: () => null, hidden: (m) => away.has(m) }), q = asks(camera); settle(f);
  const page = f.pages[0].mesh; assert.equal(q.intersectsObject(page, camera), false); away.delete(things[4]); f.update(); assert.equal(q.intersectsObject(page, camera), true); assert.equal(q.intersectsObject(things[0], camera), false); f.dispose();
});

test('when the room is full the squares left behind make way, and come back when they are wanted again', () => {
  const { scene, root, things } = park(6, -1000), more = park(6, -9000).things; for (const m of more) root.add(m); scene.updateMatrixWorld(true); const one = 6 * (24 * 24 + 12 * 12) / 1e6, camera = cam0();
  const f = new FarTogether({ scene, camera, roots: () => [root], on: () => true, average: () => null, room: one * 1.5 }); settle(f); assert.equal(f.stats.joined, 6); const first = f.pages[0].mesh;
  camera.position.z = -8000; camera.updateMatrixWorld(); settle(f); assert.equal(f.pages.length, 1); assert.notEqual(f.pages[0].mesh, first); assert.equal(first.parent, null); assert.equal(f.stats.joined, 6); assert.equal(asks(camera).intersectsObject(more[0], camera), false);
  camera.position.z = 0; camera.updateMatrixWorld(); assert.equal(asks(camera).intersectsObject(things[0], camera), true); settle(f); assert.equal(f.pages.length, 1); assert.equal(asks(camera).intersectsObject(things[0], camera), false); f.dispose();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OneDraw, oneShadow, sharedKind } from '../../../playkit/render/oneDraw';

const box = new THREE.BoxGeometry(1, 1, 1), std = (color: number, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, ...o });
const posts = (n: number, m: THREE.Material, z = 0): THREE.InstancedMesh => { const i = new THREE.InstancedMesh(box, m, n); for (let k = 0; k < n; k++) i.setMatrixAt(k, new THREE.Matrix4().setPosition(k * 100, 0, z)); i.receiveShadow = true; return i; };
const drawn = (o: OneDraw): THREE.Vector3[] => [...o.groups.values()].filter((g) => g.shown).flatMap((g) => { const p = g.mesh.geometry.attributes.position, ix = g.mesh.geometry.index!; return Array.from({ length: g.mesh.geometry.drawRange.count }, (_, k) => new THREE.Vector3().fromBufferAttribute(p, ix.getX(k))); });

function town() {
  const scene = new THREE.Scene(), root = new THREE.Group(); scene.add(root); const a = posts(5, std(0x336699)), b = new THREE.Mesh(box, std(0xff0000, { roughness: 0.2 })), lamp = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0xffeeaa }));
  b.receiveShadow = true; b.position.set(0, 5, 20); b.scale.set(2, 1, 1); lamp.position.set(0, 9, 0); root.add(a, b, lamp); scene.updateMatrixWorld(); return { scene, root, a, b, lamp };
}

test('things of different colours share one draw, stand where they stood, and come back', () => {
  const t = town(); let on = true; const o = new OneDraw({ on: () => on, scene: t.scene }), eye = new THREE.Vector3(); o.add(t.root); o.add(t.root); o.prepare(1000, new THREE.Vector3()); o.update(eye);
  assert.deepEqual([o.stats.groups, o.stats.things, o.stats.now], [1, 3, 7 * 12]); assert.deepEqual([t.a, t.b, t.lamp].map((m) => m.layers.mask), [0, 0, 0]);
  const want = new Set<string>(), v = new THREE.Vector3(), m = new THREE.Matrix4(), key = (p: THREE.Vector3): string => p.toArray().map((x) => x.toFixed(2)).join();
  for (let k = 0; k < 7; k++) { if (k < 5) { t.a.getMatrixAt(k, m); m.premultiply(t.a.matrixWorld); } else m.copy((k === 5 ? t.b : t.lamp).matrixWorld); for (let j = 0; j < 24; j++) want.add(key(v.fromBufferAttribute(box.attributes.position, j).applyMatrix4(m))); }
  assert.deepEqual(new Set(drawn(o).map(key)), want);
  on = false; o.update(eye); assert.deepEqual([t.a, t.b, t.lamp].map((x) => x.layers.mask), [1, 1, 1]); assert.equal([...o.groups.values()][0].mesh.layers.mask, 0);
});

test('a lamp that goes on is seen at once, and a hidden, moved or knocked-over thing too', () => {
  const t = town(), o = new OneDraw({ on: () => true, scene: t.scene }), eye = new THREE.Vector3(); o.add(t.root); o.prepare(1000, new THREE.Vector3()); o.update(eye); const v = o.palette.version;
  (t.b.material as THREE.MeshStandardMaterial).emissive.set(1, 1, 1); (t.b.material as THREE.MeshStandardMaterial).emissiveIntensity = 3; o.update(eye); assert.ok(o.palette.version > v); assert.ok([...(o.palette.image.data as unknown as Float32Array)].includes(3));
  t.lamp.visible = false; o.update(eye); assert.equal(o.stats.now, 6 * 12); t.lamp.visible = true; o.update(eye); assert.equal(o.stats.now, 7 * 12);
  t.a.setMatrixAt(1, new THREE.Matrix4().makeScale(0, 0, 0)); t.a.instanceMatrix.needsUpdate = true; o.update(eye); assert.equal(o.stats.now, 6 * 12, 'the fallen post is gone'); assert.equal(t.a.layers.mask, 0);
  t.b.position.x = 50; t.b.updateMatrixWorld(); o.update(eye); assert.equal(t.b.layers.mask, 1, 'it moves: it draws itself'); assert.equal(o.stats.now, 5 * 12);
});

test('only what is near is drawn, and only what casts is shown to the sun', () => {
  const t = town(); t.b.castShadow = true; const o = new OneDraw({ on: () => true, scene: t.scene, tiny: 0.005 }), eye = new THREE.Vector3(); o.add(t.root); o.prepare(1000, new THREE.Vector3()); o.update(eye, 1);
  assert.equal(o.stats.now, 4 * 12, 'posts within 173 m, the box, the lamp'); const g = [...o.groups.values()][0].mesh; assert.equal(g.castShadow, true);
  (g.onBeforeShadow as () => void)(); assert.equal(g.geometry.drawRange.count, 36); (g.onAfterShadow as () => void)(); assert.equal(g.geometry.drawRange.count, 4 * 36);
});

test('what cannot share is left alone, and nothing changes before the shader is there', () => {
  const m = (o: THREE.MeshStandardMaterialParameters): THREE.Mesh => new THREE.Mesh(box, std(1, o));
  for (const x of [m({ transparent: true }), m({ map: new THREE.Texture() }), m({ alphaTest: 0.5 }), m({ fog: false } as never)]) assert.equal(sharedKind(x), null);
  const hooked = m({}); (hooked.material as THREE.Material).onBeforeCompile = () => undefined; assert.equal(sharedKind(hooked), null); assert.notEqual(sharedKind(m({})), sharedKind(m({ side: THREE.DoubleSide })));
  const t = town(); let there = false; const o = new OneDraw({ on: () => true, scene: t.scene, ready: () => there }); o.add(t.root); o.prepare(1000, new THREE.Vector3()); o.update(new THREE.Vector3()); assert.equal(t.a.layers.mask, 1);
  there = true; o.update(new THREE.Vector3()); assert.equal(t.a.layers.mask, 0); const late = posts(3, std(0x00ff00), 40); t.root.add(late); t.scene.updateMatrixWorld(); o.add(t.root); o.prepare(1000, new THREE.Vector3()); o.update(new THREE.Vector3()); assert.equal(late.layers.mask, 0); assert.equal(o.stats.now, 10 * 12);
});

test('what is far off is taken in only when the player comes near', () => {
  const t = town(), away = new THREE.Mesh(box, std(0x00ff00)); away.receiveShadow = true; away.position.set(9000, 0, 0); t.root.add(away); t.scene.updateMatrixWorld();
  const o = new OneDraw({ on: () => true, scene: t.scene }), at = new THREE.Vector3(); o.add(t.root); o.prepare(1000, at); assert.deepEqual([o.stats.away, o.stats.things], [1, 3]);
  at.x = 8500; o.prepare(1000, at); assert.deepEqual([o.stats.away, o.stats.things], [0, 4]);
});

test('walls of many materials cast one shadow, and the shape that casts it is not in the picture', () => {
  const walls = [1, 2, 3].map((x) => { const m = new THREE.Mesh(box, std(x)); m.position.x = x * 10; m.castShadow = true; return m; }), [s, ...more] = oneShadow(walls);
  assert.equal(more.length, 0); assert.ok(walls.every((w) => !w.castShadow)); assert.equal(s.castShadow, true); assert.equal((s.material as THREE.Material).shadowSide, THREE.BackSide); assert.equal(s.geometry.index!.count, 3 * 36);
  s.geometry.computeBoundingBox(); assert.deepEqual([s.geometry.boundingBox!.min.x, s.geometry.boundingBox!.max.x], [9.5, 30.5]);
  assert.equal(s.geometry.drawRange.count, 0); (s.onBeforeShadow as () => void)(); assert.equal(s.geometry.drawRange.count, Infinity); (s.onAfterShadow as () => void)(); assert.equal(s.geometry.drawRange.count, 0);
});

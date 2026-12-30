import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { canJoin, ManyShapes } from '../../../playkit/render/manyShapes';

const planting = (g: THREE.BufferGeometry, n: number, x: number, m: THREE.Material): THREE.InstancedMesh => { const i = new THREE.InstancedMesh(g, m, n + 3); i.count = n; for (let k = 0; k < n; k++) { i.setMatrixAt(k, new THREE.Matrix4().makeTranslation(x + k, 0, -50)); i.setColorAt(k, new THREE.Color(0.1 * (k + 1), 0.5, 0.25)); } i.computeBoundingSphere(); return i; };
const camera = (): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(60, 1, 1, 1000); c.updateMatrixWorld(); return c; };
const draw = (s: ManyShapes, c: THREE.Camera): void => { const r = { info: { render: { drawCalls: 0 } } }; s.mesh.onBeforeRender(r as never, null as never, c, null as never, null as never, null as never); r.info.render.drawCalls++; s.mesh.onAfterRender(r as never, null as never, c, null as never, null as never, null as never); };
const world = () => { const m = new THREE.MeshStandardMaterial(), box = new THREE.BoxGeometry(), ball = new THREE.SphereGeometry(1, 6, 4), root = new THREE.Scene(), a = planting(box, 3, 0, m), b = planting(ball, 2, 4, m), far = planting(box, 2, 900, m); root.add(a, b, far); root.updateMatrixWorld(true); const s = new ManyShapes({ name: 't', material: m, root }); root.add(s.mesh); s.set([a, b, far]); return { m, root, a, b, far, s }; };

test('each planting becomes one line of the table: its shape, its copies, where they begin', () => {
  const { a, b, s } = world(), t = (s.mesh.geometry as unknown as { indirect: { array: Uint32Array } }).indirect.array, box = a.geometry.index!.count, ball = b.geometry.index!.count;
  assert.equal(s.stats.shapes, 2); assert.deepEqual([...t.slice(0, 15)], [box, 3, 0, 0, 0, ball, 2, box, 0, 3, box, 2, 0, 0, 5]);
  const m = new THREE.Matrix4().fromArray(s.mesh.instanceMatrix.array as Float32Array, 4 * 16); assert.equal(m.elements[12], 5); assert.ok(Math.abs((s.mesh.instanceColor!.array as Float32Array)[4] - 0.2) < 1e-6);
  const idx = s.mesh.geometry.index!.array, pos = s.mesh.geometry.attributes.position; for (let i = 0; i < ball; i++) assert.equal(pos.getY(idx[box + i]), b.geometry.attributes.position.getY(b.geometry.index!.getX(i)));
});
test('every camera gets what it can see, the light what casts, and nothing that is hidden or has left', () => {
  const { a, b, far, root, s } = world(), c = camera(); assert.deepEqual(s.pick(c, false), [0, 20]); a.castShadow = true; assert.deepEqual(s.pick(c, true), [0]);
  b.visible = false; assert.deepEqual(s.pick(c, false), [0]); b.visible = true; const g = new THREE.Group(); g.visible = false; root.add(g); g.add(a); assert.deepEqual(s.pick(c, false), [20]); b.removeFromParent(); assert.deepEqual(s.pick(c, false), []); c.position.x = 900; c.updateMatrixWorld(); assert.deepEqual(s.pick(c, false), [40]); assert.ok(far);
});
test('the plantings draw themselves until the shared draw has happened, and again when it is off', () => {
  const { a, s } = world(), c = camera(); assert.equal(a.layers.mask, 1); draw(s, c); assert.equal(a.layers.mask, 0); s.turn(false); assert.equal(a.layers.mask, 1); assert.deepEqual(s.pick(c, false), []); s.turn(true); assert.equal(a.layers.mask, 0); s.dispose(); assert.equal(a.layers.mask, 1);
});
test('a new count or more plantings: the list is made anew, in another table', () => {
  const { a, b, far, root, m, s } = world(), was = (s.mesh.geometry as unknown as { indirect: object }).indirect; a.count = 1; s.refresh(); assert.equal(s.stats.copies, 5); assert.notEqual((s.mesh.geometry as unknown as { indirect: object }).indirect, was);
  const more = planting(a.geometry, 400, 0, m); root.add(more); s.set([a, b, far, more]); assert.equal(s.stats.copies, 405); assert.ok(s.mesh.instanceMatrix.count >= 405); assert.equal(s.mesh.parent, root); draw(s, camera()); s.set([a, b, far]); assert.equal(more.layers.mask, 1);
});
test('a planting whose points were given back keeps its own draw', () => { const { a } = world(); assert.equal(canJoin(a), true); a.geometry.attributes.position.array = new Float32Array(0); assert.equal(canJoin(a), false); });

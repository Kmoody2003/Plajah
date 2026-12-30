import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { installQuickWalk, quickWalk } from './quickWalk';
import { installQuickObjects, quickObjects } from './quickObjects';

const world = () => {
  const s = new THREE.Scene(), mesh = (n: string, on = true) => { const m = new THREE.Mesh(new THREE.BufferGeometry()); m.name = n; m.visible = on; return m; };
  const a = new THREE.Group(), b = new THREE.Group(), off = new THREE.Group(), hollow = new THREE.Group(); off.visible = false; a.renderOrder = 3;
  a.add(mesh('a1'), mesh('a2', false), new THREE.Object3D()); b.add(mesh('b1')); b.children[0].add(mesh('b1-child')); off.add(mesh('never')); hollow.add(mesh('dark', false)); s.add(a, b, off, hollow); return s;
};
test('every picture of a frame finds the same things in the same order, with fewer visits', () => {
  let visits = 0; const got: string[] = [];
  const own = function (this: { _projectObject: (...a: unknown[]) => void }, o: THREE.Object3D, c: THREE.Camera, order: number, l: unknown, k: unknown) {
    visits++; if (!o.visible) return; if ((o as THREE.Group).isGroup) order = o.renderOrder; if ((o as THREE.Mesh).isMesh) got.push(o.name + order); for (const q of o.children) this._projectObject(q, c, order, l, k);
  };
  const r = { _projectObject: own as (...a: unknown[]) => void }, s = world(), cam = new THREE.PerspectiveCamera(), look = () => { got.length = 0; r._projectObject(s, cam, 0, null, null); return got.join(); };
  const want = look(); assert.equal(want, 'a13,b10,b1-child0'); assert.ok(installQuickWalk(r)); assert.equal(look(), want);
  quickWalk.during(() => { assert.equal(look(), want); assert.equal(look(), want); quickWalk.visits = 0; s.children[0].children[0].visible = false; assert.equal(look(), 'b10,b1-child0'); assert.ok(quickWalk.visits <= 6); });
  s.children[3].children[0].visible = true;                                                     // the next frame looks afresh
  quickWalk.during(() => assert.equal(look(), 'b10,b1-child0,dark0'));
  quickWalk.during(() => { look(); quickWalk.check = true; s.children[2].visible = true; look(); }); assert.deepEqual(quickWalk.missed, ['Group / never'].map(() => 'Group'));
  assert.ok(visits > 0);
});
test('a record is found quickly while nothing changed, and the long way when something did', () => {
  let made = 0; const r = { info: { calls: 1 }, contextNode: { id: 1, version: 0 }, _objects: { get(o: any, material: any, scene: any, camera: any, lightsNode: any): any {
    made++; const ro = (o.kept ??= { object: o, camera, scene, lightsNode, onDispose() { o.kept = null; }, updateClipping() {}, clippingNeedsUpdate: false, getDynamicCacheKey: () => r.info.calls > 4 ? 8 : 7, initialNodesCacheKey: 7 });
    ro.geometry = o.geometry; ro.version = material.version; ro.attributesId = { position: o.geometry.attributes.position.id }; return ro; } } };
  assert.ok(installQuickObjects(r)); const o: any = { receiveShadow: true, geometry: { attributes: { position: { id: 5 } } } }, m = { version: 0 }, s = {}, c = {}, l = {}, x = {}, ask = () => r._objects.get(o, m, s, c, l, x, null, undefined);
  const ro = ask(); assert.equal(ask(), ro); assert.equal(ask(), ro); assert.equal(made, 1); assert.equal(quickObjects.quick, 2);
  m.version++; ask(); assert.equal(made, 2); o.geometry.attributes.position = { id: 6 }; ask(); assert.equal(made, 3); ask(); assert.equal(made, 3);
  ro.onDispose(); assert.notEqual(ask(), ro); assert.equal(made, 4); r.info.calls = 5; ask(); assert.equal(made, 5);
});

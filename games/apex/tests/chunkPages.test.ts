// The shared-page drawing helper: pieces land in one page, the page grows, and each pass is handed the right list of pieces.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { ChunkPages } from '../../../playkit/render/chunkPages';

const quad = (x: number): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0]), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2, 0, 2, 3]), 1));
  return g;
};
const sphere = (x: number): THREE.Sphere => new THREE.Sphere(new THREE.Vector3(x + 0.5, 0.5, 0), 1);
const draw = (m: THREE.Mesh, camera: THREE.Camera, shadow = false): number[] => {
  const call = (f: unknown): void => { (f as (...a: unknown[]) => void).call(m, null, null, camera); };
  if (shadow) call(m.onBeforeShadow);
  call(m.onBeforeRender);
  const list = [...(m.geometry.indirectOffset as unknown as number[])];
  if (shadow) call(m.onAfterShadow);
  return list;
};

test('pieces share one page and keep their own draw entry', () => {
  const added: THREE.Mesh[] = [], pages = new ChunkPages(new THREE.MeshBasicMaterial(), { castShadow: true }, (m) => added.push(m));
  const a = pages.add(quad(0), sphere(0)), b = pages.add(quad(10), sphere(10));
  assert.equal(added.length, 1); assert.equal(pages.meshes.length, 1);
  assert.deepEqual([a.page, a.offset, b.page, b.offset], [0, 0, 0, 20]);
  const g = pages.meshes[0].geometry, ind = g.indirect!.array as Uint32Array;
  assert.deepEqual([...ind.subarray(0, 10)], [6, 1, 0, 0, 0, 6, 1, 6, 0, 0]);
  assert.deepEqual([...(g.index!.array as Uint32Array).subarray(6, 12)], [4, 5, 6, 4, 6, 7]);        // the second piece's indices point at its own vertices
  assert.equal((g.getAttribute('position').array as Float32Array)[12], 10);
  assert.ok(g.boundingSphere!.containsPoint(new THREE.Vector3(10.5, 0.5, 0)));
});

test('a full page grows and keeps what it held', () => {
  const pages = new ChunkPages(new THREE.MeshBasicMaterial(), {});
  const first = pages.meshes;
  const pieces = Array.from({ length: 3000 }, (_, i) => pages.add(quad(i), sphere(i)));               // 12,000 vertices: past the first 4,096
  assert.equal(first.length, 1, 'still one page');
  const g = pages.meshes[0].geometry;
  assert.ok(g.getAttribute('position').count >= 12000);
  assert.equal((g.getAttribute('position').array as Float32Array)[2999 * 12], 2999);
  assert.equal((g.index!.array as Uint32Array)[2999 * 6 + 1], 2999 * 4 + 1);
  assert.equal(pieces[2999].offset, 2999 * 20);
  assert.equal((g.indirect!.array as Uint32Array)[2999 * 5 + 2], 2999 * 6);
});

test('a page past its limit starts another', () => {
  const pages = new ChunkPages(new THREE.MeshBasicMaterial(), { maxPageVertices: 8 });
  pages.add(quad(0), sphere(0)); pages.add(quad(1), sphere(1));
  const c = pages.add(quad(2), sphere(2));
  assert.equal(pages.meshes.length, 2); assert.deepEqual([c.page, c.offset], [1, 0]);
});

test('each pass draws its own list', () => {
  const pages = new ChunkPages(new THREE.MeshBasicMaterial(), { castShadow: true });
  const a = pages.add(quad(0), sphere(0)), b = pages.add(quad(10), sphere(10)), c = pages.add(quad(20), sphere(20));
  const main = new THREE.PerspectiveCamera(), probe = new THREE.PerspectiveCamera(), m = pages.meshes[0];
  pages.begin();
  pages.show(a, true, true, true); pages.show(b, false, true, false); pages.show(c, false, false, false);
  pages.end(main);
  assert.equal(m.visible, true); assert.equal(m.castShadow, true);
  assert.deepEqual(draw(m, main), [0]);
  assert.deepEqual(draw(m, probe), [0, 20]);
  assert.deepEqual(draw(m, main, true), [0]);
  assert.deepEqual(draw(m, main), [0], 'back to the view list after the shadow pass');
  pages.begin(); pages.end(main);
  assert.equal(m.visible, false); assert.equal(m.castShadow, false);
});

test('a group that does not cast is never drawn into shadow maps', () => {
  const pages = new ChunkPages(new THREE.MeshBasicMaterial(), { castShadow: false });
  const a = pages.add(quad(0), sphere(0));
  pages.begin(); pages.show(a, true, true, true); pages.end(new THREE.PerspectiveCamera());
  assert.equal(pages.meshes[0].castShadow, false);
});

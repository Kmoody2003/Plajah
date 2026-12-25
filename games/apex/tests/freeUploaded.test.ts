// A fixed mesh gives its vertex arrays back once the graphics card has them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { freeAfterUpload, freeUploadedStats } from '../../../playkit/render/freeUploaded';

const fakeRenderer = (uploaded: Set<object>): unknown => ({ backend: { get: (o: object) => (uploaded.has(o) ? { buffer: {} } : {}) } });
const after = (m: THREE.Mesh, r: unknown): void => { (m.onAfterRender as unknown as (r: unknown) => void)(r); };

test('arrays are released only when every buffer is on the card', () => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()), g = m.geometry, pos = g.getAttribute('position') as THREE.BufferAttribute;
  const count = pos.count, bytes = [...Object.values(g.attributes), g.index!].reduce((s, a) => s + (a.array as Float32Array).byteLength, 0), uploaded = new Set<object>();
  assert.equal(freeAfterUpload(m), true);
  after(m, fakeRenderer(uploaded));
  assert.ok((pos.array as Float32Array).length > 0, 'nothing uploaded yet: kept');
  for (const a of [...Object.values(g.attributes), g.index!]) uploaded.add(a);
  const before = freeUploadedStats.bytes;
  after(m, fakeRenderer(uploaded));
  assert.equal((pos.array as Float32Array).length, 0); assert.ok(pos.array instanceof Float32Array);
  assert.equal(pos.count, count, 'the draw still knows how many vertices there are');
  assert.equal(g.index!.count, 36); assert.equal(freeUploadedStats.bytes - before, bytes);
  assert.ok(g.boundingSphere && g.boundingSphere.radius > 0.8);
  assert.equal(m.onAfterRender, THREE.Object3D.prototype.onAfterRender, 'the hook removes itself');
  assert.deepEqual(new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1)).intersectObject(m), [], 'raycasts skip it instead of failing');
});

test('a mesh with its own after-render hook, or another renderer, is left alone', () => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), own = (): void => { /* its own */ }; m.onAfterRender = own;
  assert.equal(freeAfterUpload(m), false); assert.equal(m.onAfterRender, own);
  const n = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); freeAfterUpload(n); after(n, {});
  assert.ok((n.geometry.getAttribute('position').array as Float32Array).length > 0);
});

test('a picture is closed once every texture showing it has been on the card for two sweeps', async () => {
  const { freeUploadedTextures, freeTextureStats } = await import('../../../playkit/render/freeUploaded');
  let closed = 0;
  class Bitmap { width = 2048; height = 1024; close(): void { closed++; } }
  (globalThis as unknown as { ImageBitmap: unknown }).ImageBitmap = Bitmap;
  const pic = new Bitmap(), a = new THREE.Texture(pic as unknown as HTMLImageElement), b = new THREE.Texture(pic as unknown as HTMLImageElement), canvasLike = new THREE.Texture({ width: 4, height: 4 } as unknown as HTMLImageElement);
  a.needsUpdate = b.needsUpdate = canvasLike.needsUpdate = true;
  const scene = new THREE.Scene(), up = new Map<THREE.Texture, number>();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: a, roughnessMap: canvasLike })), new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: b })));
  const renderer = { _textures: { get: (t: THREE.Texture) => (up.has(t) ? { initialized: true, isDefaultTexture: false, version: up.get(t) } : {}) } };
  up.set(a, a.version); up.set(canvasLike, canvasLike.version);
  freeUploadedTextures(renderer, scene); freeUploadedTextures(renderer, scene); freeUploadedTextures(renderer, scene);
  assert.equal(closed, 0, 'the second texture is not on the card yet');
  up.set(b, b.version);
  freeUploadedTextures(renderer, scene); assert.equal(closed, 0, 'first sweep that sees it there');
  freeUploadedTextures(renderer, scene); assert.equal(closed, 1);
  assert.deepEqual([a.image.width, a.image.height, b.image.width], [2048, 1024, 2048], 'the size is still readable');
  assert.equal(a.source.dataReady, false); assert.equal(freeTextureStats.bytes, 2048 * 1024 * 4);
  assert.equal((canvasLike.image as { width: number }).width, 4, 'anything that is not a decoded picture is left alone');
  freeUploadedTextures(renderer, scene); assert.equal(closed, 1); assert.equal(freeTextureStats.late, 0);
  const late = a.clone(); late.needsUpdate = true; scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: late })));
  freeUploadedTextures(renderer, scene); assert.equal(freeTextureStats.late, 1, 'a copy made afterwards is counted');
  const fresh = new Bitmap(); b.image = fresh as unknown as HTMLImageElement;
  assert.equal(b.source.dataReady, true, 'a new picture put in later uploads as usual'); assert.equal(b.image, fresh);
});

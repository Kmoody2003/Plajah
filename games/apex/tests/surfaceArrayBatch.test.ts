import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SurfaceArrayBatches, readSurfacesFromArrays, surfaceClass } from '../../../playkit/render/surfaceArrayBatch';
import { patchFacadeMasonry, patchGlassInterior } from '../src/buildingShaders';

const pic = (name: string, size = 8): THREE.CompressedTexture => {
  const mip = (s: number): { data: Uint8Array; width: number; height: number } => ({ data: new Uint8Array(Math.ceil(s / 4) ** 2 * 16).fill(name.length), width: s, height: s });
  const t = new THREE.CompressedTexture([mip(size), mip(size / 2)] as never, size, size, THREE.RGBA_ASTC_4x4_Format); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.userData.srcKey = name; return t;
};
const wall = (name: string, over: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial => { const r = pic(name + '_r'); return new THREE.MeshStandardMaterial({ map: pic(name + '_b'), normalMap: pic(name + '_n'), roughnessMap: r, metalnessMap: r, ...over }); };
const u = { value: 0 }, sun = { value: new THREE.Vector3(0, 1, 0) };
const at = (x: number, z = 0): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, 0, z);
const normalise = (g: THREE.BufferGeometry): THREE.BufferGeometry => { const n = g.clone(); n.computeBoundingSphere(); return n; };

/** a graphics chip that takes what it is given: how many layers it was sent for each texture */
const chip = () => { const got = new Map<THREE.Texture, number>(); return { got, initTexture: (t: THREE.Texture): void => { const a = t as THREE.CompressedArrayTexture; got.set(t, (got.get(t) ?? 0) + a.layerUpdates.size); a.clearLayerUpdates(); a.onUpdate!(a); } }; };

test('both building shaders read every surface picture from the arrays', () => {
  for (const patch of [(m: THREE.MeshStandardMaterial) => patchFacadeMasonry(m, false, u, u, sun), (m: THREE.MeshStandardMaterial) => patchFacadeMasonry(m, true, u, u, sun), (m: THREE.MeshStandardMaterial) => patchGlassInterior(m, u, u, sun, true)]) {
    const m = wall('a'); patch(m);
    const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    m.onBeforeCompile(sh as never, null as never); readSurfacesFromArrays(sh);
    for (const s of ['map', 'normalMap', 'roughnessMap', 'metalnessMap']) assert.equal(sh.fragmentShader.split(`uniform mediump sampler2DArray ${s};`).length, 2, s);
    assert.doesNotMatch(sh.fragmentShader, /texture2D\(\s*(map|normalMap|roughnessMap|metalnessMap)\b/);
    assert.match(sh.vertexShader, /vPkLayer = floor/);
  }
});

test('different pictures and tints share one draw; another shader or a see-through one does not', async () => {
  const b = new SurfaceArrayBatches({ normalise }), g = new THREE.BoxGeometry(), part = (material: THREE.Material, castShadow = true) => ({ geometry: g, material, transforms: [at(0), at(5)], castShadow });
  const glassy = wall('d', { transparent: true });
  const rest = await b.append([part(wall('a')), part(wall('bb', { color: 0x808080 })), part(wall('ccc', { roughness: 0.05 })), part(glassy)]);
  assert.equal(b.drawCalls, 2); assert.equal(b.instances, 6); assert.equal(rest.length, 1); assert.equal(rest[0].material, glassy); assert.equal(surfaceClass(glassy), null);
  const mesh = b.group.children[0] as THREE.BatchedMesh, tint = new THREE.Vector4(); mesh.getColorAt(2, tint as never);
  assert.equal(tint.w, 1); assert.ok(tint.x < 0.5);
  const arr = (mesh.material as THREE.MeshStandardMaterial).map as THREE.CompressedArrayTexture;
  assert.equal(arr.isCompressedArrayTexture, true);
  // each layer hands over its own picture, on every mip level
  const lv = arr.mipmaps![1].data as Uint8Array, bytes = 16; assert.equal(lv.subarray(bytes, bytes * 2)[0], 'bb_b'.length);
  const c = chip(); b.send(c, 100); assert.ok(c.got.get(arr)! >= 2); assert.equal(arr.layerUpdates.size, 0);
  const once = c.got.get(arr)!; b.send(c, 100); assert.equal(c.got.get(arr), once); b.restore(); b.send(c, 100); assert.equal(c.got.get(arr), once * 2);
});

test('unused metalness pictures do not multiply the layers, and memory grows with use', async () => {
  const b = new SurfaceArrayBatches({ normalise }), g = new THREE.BoxGeometry(), rough = pic('r');
  const mats = Array.from({ length: 10 }, (_, i) => wall('w' + 'x'.repeat(i % 2), { metalness: 0, roughnessMap: rough, metalnessMap: pic('m' + i) }));
  await b.append(mats.map((material) => ({ geometry: g, material, transforms: [at(0)], castShadow: true })));
  assert.equal(b.drawCalls, 1);
  const m = (b.group.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial, depth = (): number => (m.map!.image as unknown as { depth: number }).depth;
  assert.equal(m.metalnessMap, m.roughnessMap); const c = chip(), first = m.map!, all = (): void => { for (let i = 0; i < 60; i++) b.send(c, 1); }; all(); assert.equal(c.got.get(first), 2); assert.equal(depth(), 8);
  await b.append(Array.from({ length: 9 }, (_, i) => ({ geometry: g, material: wall('n' + i, { metalness: 0 }), transforms: [at(0)], castShadow: true })));
  // the old pictures stay in use until the larger set is complete, and a building without its pictures is not shown
  const cam = new THREE.Vector3(); b.update(cam); const [old, fresh] = b.group.children;
  b.send(c, 1); assert.equal(m.map, first); assert.equal(old.visible, true); assert.equal(fresh.visible, false);
  all(); assert.notEqual(m.map, first); assert.equal(depth(), 16); assert.equal(c.got.get(m.map!), 11); assert.equal(m.metalnessMap, m.roughnessMap); assert.equal(fresh.visible, true);
});

test('only near, visible instances are drawn, and an unchanged view uploads nothing', async () => {
  const b = new SurfaceArrayBatches({ normalise }); b.viewDist = 500; b.shadowDist = 50;
  await b.append([{ geometry: new THREE.BoxGeometry(4, 4, 4), material: wall('a'), transforms: [at(0, -20), at(0, 20), at(0, -5000)], castShadow: true }]);
  const mesh = b.group.children[0] as THREE.BatchedMesh & { _multiDrawCount: number; _indirectTexture: THREE.DataTexture };
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 9000); cam.updateMatrixWorld();
  const draw = (): void => { mesh.onBeforeRender(null as never, null as never, cam, null as never, null as never, null as never); };
  b.update(cam.position); draw(); assert.equal(mesh._multiDrawCount, 1);
  const v = mesh._indirectTexture.version; draw(); assert.equal(mesh._indirectTexture.version, v);
  cam.position.z = -4990; cam.updateMatrixWorld(); b.update(cam.position); draw(); assert.equal(mesh._multiDrawCount, 1); assert.notEqual(mesh._indirectTexture.version, v);
});

test('each instance draws its own shape, in a small batch (2-byte indices) as in a big one (4-byte)', async () => {
  for (const [fine, bytes] of [[1, 2], [110, 4]] as const) {
    const b = new SurfaceArrayBatches({ normalise }), shapes = [new THREE.BoxGeometry(1, 1, 1, fine, fine, fine), new THREE.BoxGeometry(2, 2, 2)];
    await b.append(shapes.map((geometry) => ({ geometry, material: wall('a'), transforms: [at(0, -20)], castShadow: false })));
    const mesh = b.group.children[0] as THREE.BatchedMesh & { _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number };
    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 9000); cam.updateMatrixWorld(); b.update(cam.position);
    mesh.onBeforeRender(null as never, null as never, cam, null as never, null as never, null as never);
    assert.equal(mesh.geometry.index!.array.BYTES_PER_ELEMENT, bytes); assert.equal(mesh._multiDrawCount, 2);
    assert.equal(mesh._multiDrawStarts[1], shapes[0].index!.count * bytes); assert.equal(mesh._multiDrawCounts[1], shapes[1].index!.count);
  }
});

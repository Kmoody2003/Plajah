import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SteadyBatches } from '../../../../playkit/render/steadyBatches';
import { samePlace } from '../../../../playkit/xr/floatingPage';
import { eyeFromMiddle, middleView, windowEyes } from '../../../../playkit/xr/eyes';
import { packKerb } from '../../src/cityCurbs';

test('the shadow pass has a draw list of its own, and the picture\'s is written before it begins', () => {
  const sent: unknown[] = [], keep = new SteadyBatches({ initTexture: (t: THREE.Texture) => { sent.push(t); } } as never);
  try {
    const scene = new THREE.Scene(), mat = new THREE.MeshBasicMaterial(), b = new THREE.BatchedMesh(4, 100, 200, mat) as THREE.BatchedMesh & { _indirectTexture: THREE.DataTexture; _multiDrawCount: number; _multiDrawStarts: Int32Array };
    b.sortObjects = false; b.perObjectFrustumCulled = true; const g = b.addGeometry(new THREE.BoxGeometry());
    for (const z of [-10, -20, 10, 30]) b.setMatrixAt(b.addInstance(g), new THREE.Matrix4().makeTranslation(0, 0, z));
    scene.add(b); scene.updateMatrixWorld(true);
    const eye = new THREE.PerspectiveCamera(60, 1, 0.1, 100), sun = new THREE.PerspectiveCamera(60, 1, 0.1, 100); sun.rotation.y = Math.PI; eye.updateMatrixWorld(); sun.updateMatrixWorld();
    b.onBeforeRender({} as never, scene, eye, b.geometry, mat, null as never);                    // seen once: known from now on
    keep.begin(eye); assert.equal(keep.ready, 1); assert.ok(sent.includes(b._indirectTexture));
    const list = b._indirectTexture, v = list.version, ids = [...(list.image.data as Uint32Array).slice(0, 2)]; assert.deepEqual(ids, [0, 1]); assert.equal(b._multiDrawCount, 2);
    b.onBeforeShadow({} as never, b, eye, sun, b.geometry, mat, null as never); assert.notEqual(b._indirectTexture, list); assert.deepEqual([...(b._indirectTexture.image.data as Uint32Array).slice(0, 2)], [2, 3]);
    b.onAfterShadow({} as never, b, eye, sun, b.geometry, mat, null as never);
    b.onBeforeRender({} as never, scene, eye, b.geometry, mat, null as never); keep.end();
    assert.equal(b._indirectTexture, list); assert.equal(list.version, v, 'not touched during the picture'); assert.deepEqual([...(list.image.data as Uint32Array).slice(0, 2)], [0, 1]); assert.equal(b._multiDrawCount, 2);
    b.visible = false; keep.begin(eye); assert.equal(keep.ready, 0); keep.end();
  } finally { keep.remove(); }
});
test('a card that lifts under the pointer keeps its panel', () => {
  const a = { left: 20, top: 100, width: 300, height: 80 };
  assert.ok(samePlace(a, { left: 26, top: 98, width: 306, height: 82 })); assert.ok(!samePlace(a, { left: 20, top: 140, width: 300, height: 80 })); assert.ok(!samePlace(a, { left: 20, top: 100, width: 300, height: 160 }));
});
test('on the window, what is at the set distance lies on the glass, nearer comes out, farther goes in', () => {
  const at = 8, tall = 0.5, eyes = windowEyes(tall, 16 / 9, at, 0.0165), mid = middleView(eyes, 0.5, 5000);
  const x = (d: number): number[] => eyes.map((e) => { const p = new THREE.Vector4(0, 0, -d, 1).applyMatrix4(mid).applyMatrix4(eyeFromMiddle(e, mid, 0.5, 5000)); return p.x / p.w; });
  const gap = (d: number): number => { const [l, r] = x(d); return (r - l) / 2; };                 // share of the glass's width: over 0 = behind it
  assert.ok(Math.abs(gap(at)) < 1e-6); assert.ok(gap(4) < -0.01); assert.ok(gap(40) > 0.01); assert.ok(gap(4900) < 0.0166 && gap(4900) > 0.016);
});
test('a packed kerb keeps its shape, light and colour', () => {
  const g = new THREE.BufferGeometry(); for (const [n, s, v] of [['position', 3, [1, 2, 3]], ['uv', 2, [0.5, 9]], ['normal', 3, [0, 1, 0]], ['color', 3, [0.5, 0.2, 1]], ['aG', 3, [1, 1, 1]], ['aDir', 2, [1, 0]]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute([...v], s));
  packKerb(g); assert.equal(g.attributes.normal.getY(0), 1); assert.ok(Math.abs(g.attributes.color.getX(0) - 0.5) < 0.01); assert.equal(g.attributes.aG, undefined); assert.equal(g.attributes.position.getZ(0), 3);
});
test('a batch that makes its own list, and the bones, are sent before the picture and not touched during it', () => {
  const sent: unknown[] = [], keep = new SteadyBatches({ initTexture: (t: THREE.Texture) => { sent.push(t); } } as never);
  try {
    const scene = new THREE.Scene(), mat = new THREE.MeshBasicMaterial(), b = new THREE.BatchedMesh(2, 100, 200, mat) as THREE.BatchedMesh & { _indirectTexture: THREE.DataTexture }, cams: unknown[] = [];
    b.setMatrixAt(b.addInstance(b.addGeometry(new THREE.BoxGeometry())), new THREE.Matrix4()); b.onBeforeRender = (_r, _s, c) => { cams.push(c); }; scene.add(b);
    const bone = new THREE.Bone(), sk = new THREE.Skeleton([bone]); sk.computeBoneTexture(); scene.add(bone); sk.update();
    const eye = new THREE.PerspectiveCamera(), sun = new THREE.PerspectiveCamera();
    bone.position.x = 5; keep.begin(eye, scene); assert.deepEqual(cams, [eye]); assert.ok(sent.includes(sk.boneTexture) && sent.includes(b._indirectTexture)); assert.equal(sk.boneMatrices[12], 5, 'where the bone is now, not a picture ago');
    const v = sk.boneTexture!.version; sk.update(); assert.equal(sk.boneTexture!.version, v); assert.equal(scene.matrixWorldAutoUpdate, false);
    const list = b._indirectTexture; b.onBeforeShadow({} as never, b, eye, sun, b.geometry, mat, null as never); assert.equal(cams[1], sun); assert.notEqual(b._indirectTexture, list); b.onAfterShadow({} as never, b, eye, sun, b.geometry, mat, null as never); assert.equal(b._indirectTexture, list);
    keep.end(); assert.equal(scene.matrixWorldAutoUpdate, true);
    cams.length = 0; keep.begin(eye, new THREE.Scene()); assert.equal(cams.length, 0, 'another scene leaves it alone'); keep.end();
  } finally { keep.remove(); }
});
test('a picture that changed goes ahead when the chip has it, and only then', () => {
  const sent: unknown[] = [], has = new THREE.Texture(), fresh = new THREE.Texture(), keep = new SteadyBatches({ initTexture: (t: THREE.Texture) => { sent.push(t); }, properties: { get: (t: object) => (t === has ? { __webglTexture: {} } : {}) } } as never);
  try { has.needsUpdate = true; fresh.needsUpdate = true; assert.equal(has.version, 1); keep.begin(new THREE.PerspectiveCamera()); keep.end(); assert.deepEqual(sent, [has]); keep.begin(new THREE.PerspectiveCamera()); assert.equal(sent.length, 1); } finally { keep.remove(); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { faceCoordsOf, tuckSockets, faceFrameOf } from './livingCast';
import { livingSkinMaterial, sharingShader } from './livingSkin';

test('a face frame from two eyeballs puts the eyes at ±1 and the mouth at -1, whatever unit the points are in', () => {
  const eye = (x: number) => new THREE.Box3(new THREE.Vector3(x - 0.012, 1.6, 0.11), new THREE.Vector3(x + 0.012, 1.624, 0.135)), f = faceFrameOf(eye(0.032), eye(-0.032), [32, 64], -0.06, 0.17);
  assert.ok(Math.abs(f.half - 0.032) < 1e-6 && Math.abs(f.tall - 0.064) < 1e-6);
  const unit = 0.5, P = new THREE.BufferAttribute(new Float32Array([0.032, 1.612, 0.15, 0, 1.612 - 0.064, 0.16, 0, 1.2, 0].map((x) => x / unit)), 3), c = faceCoordsOf(P, new THREE.Matrix4().makeScale(unit, unit, unit), f);
  assert.ok(Math.abs(c[0] - 1) < 1e-4 && Math.abs(c[1]) < 1e-4 && c[2] > 0.99, 'the eye'); assert.ok(Math.abs(c[4] + 1) < 1e-4 && c[5] > 0.99, 'the mouth'); assert.equal(c[8], 0, 'the chest is no face');
});

test('figures on one shared shader, and foes cloned from them, keep their own picture and the same nodes', () => {
  const src = () => new THREE.MeshPhysicalMaterial({ map: new THREE.Texture(), clearcoat: 0.1, sheen: 0.2, vertexColors: true }) as THREE.Material, a = src() as THREE.MeshPhysicalMaterial, b = src() as THREE.MeshPhysicalMaterial;
  const like = livingSkinMaterial(a, [32, 65], { perObject: true }), one = sharingShader(like, a), two = sharingShader(like, b), foe = two.clone();
  assert.notEqual(one.map, two.map); assert.equal(foe.map, b.map); assert.notEqual(foe, two);
  assert.equal(foe.customProgramCacheKey(), one.customProgramCacheKey());
  assert.equal(foe.colorNode, one.colorNode); foe.color.setHex(0xff0000); assert.notEqual(two.color.getHex(), 0xff0000);
  assert.ok(Object.prototype.hasOwnProperty.call(foe, 'setupLightingModel'), 'the skin light comes along');
});

test('the lining behind the lids goes inside the eyeball, the lids stay', () => {
  // lids: a ring in front of the ball; lining: the ring behind it; pocket: a cup of its own on that ring's inner edge
  const at: number[] = [], ix: number[] = [], N = 24, row = (r: number, z: number): number => { const o = at.length / 3; for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; at.push(Math.cos(a) * r, Math.sin(a) * r, z); } return o; };
  const join = (a: number, b: number): void => { for (let i = 0; i < N; i++) { const j = (i + 1) % N; ix.push(a + i, a + j, b + i, a + j, b + j, b + i); } };
  const face = row(0.09, 0.012), lid = row(0.012, 0.016), lining = row(0.009, 0.013), rim = row(0.0085, 0.0125), cup = row(0.0085, 0.0125), back = row(0.005, -0.015);
  join(face, lid); join(lid, lining); join(lining, rim); join(cup, back);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(ix);
  assert.equal(tuckSockets(g, new THREE.Matrix4(), [{ at: new THREE.Vector3(), r: 0.0125 }]), N * 4);
  const P = g.getAttribute('position'), p = new THREE.Vector3();
  for (let i = 0; i < N; i++) { assert.ok(p.fromBufferAttribute(P, lid + i).z > 0.0159); for (const o of [lining, rim, cup, back]) assert.ok(p.fromBufferAttribute(P, o + i).length() < 0.0125); }
});

import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three/webgpu';
import { skinFalloff } from './skinLight'; import { ballTurn, domeOf, seenIris } from './eyeOptics';

test('light on a flat cheek is a plain cosine; past the edge of the light only red carries on, further the tighter the flesh', () => {
  for (const a of [0, 0.6, 1.2]) for (const c of skinFalloff(a, 500)) assert.ok(Math.abs(c - Math.cos(a)) < 0.015, `${a} ${c}`);
  const cheek = skinFalloff(1.65, 45), nose = skinFalloff(1.65, 9);
  assert.ok(nose[0] > cheek[0] && nose[0] > nose[1] * 1.5 && nose[1] > nose[2], JSON.stringify([cheek, nose]));
  assert.ok(skinFalloff(Math.PI, 9)[0] < 0.02); assert.ok(skinFalloff(0, 9)[0] < 1);
});
test('the dome stands 1-3 mm proud and the iris lies 2-4 mm under its top', () => {
  for (const s of [1, 0.8]) { const e = domeOf(15.7 * s); assert.ok(e.top - 15.7 * s > 0.8 && e.top - 15.7 * s < 3, JSON.stringify(e)); assert.ok(e.top - e.plane > 2 && e.top - e.plane < 4, JSON.stringify(e)); }
});
test('straight on the pupil is in the middle; from the side the iris swims toward whoever looks', () => {
  const v = new THREE.Vector3(0, 0, 1), mid = seenIris(new THREE.Vector3(0, 0, 1), v, 12.6)!; assert.ok(mid.length() < 1e-6);
  const side = new THREE.Vector3(Math.sin(0.7), 0, Math.cos(0.7)), at = seenIris(new THREE.Vector3(0, 0, 1), side, 12.6)!;
  assert.ok(at.x < -0.6 && at.x > -3.5 && Math.abs(at.y) < 1e-6, String(at.x));       // through the middle of the ball one sees the iris' far side: the pupil shows nearer the viewer
});
test('the ball turns with its bone', () => {
  const g = new THREE.SphereGeometry(0.0157, 8, 8), n = g.getAttribute('position').count; g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => +(i % 4 === 0)), 4));
  const bone = new THREE.Bone(), s = new THREE.SkinnedMesh(g); s.add(bone); s.updateMatrixWorld(true); s.bind(new THREE.Skeleton([bone])); bone.rotation.y = Math.PI / 2; s.updateMatrixWorld(true);
  const f = new THREE.Vector3(0, 0, 1).applyMatrix3(ballTurn(s, new THREE.Matrix3())); assert.ok(f.distanceTo(new THREE.Vector3(1, 0, 0)) < 1e-6, JSON.stringify(f));
});
test('a strand card is wound against its normals, and that is noticed; a box is not', async () => {
  const { buildCurvedHairCardsGeometry } = await import('../avatar/wardrobe/hairEngine'); const T = await import('three');
  const c = new T.Color(0x222222), pts = Array.from({ length: 8 }, (_, i) => [0.01 * Math.sin(i), 1.7 - i * 0.03, 0.1 + 0.01 * i]);
  const g = (buildCurvedHairCardsGeometry as unknown as (...a: unknown[]) => InstanceType<typeof T.BufferGeometry>)([{ points: pts, facing: pts.map(() => [0, 0.2, 1]), width: 0.02, column: 1 }], { root: c, mid: c, tip: c }, 8);
  const P = g.getAttribute('position'), N = g.getAttribute('normal'), I = g.index!, v = (a: InstanceType<typeof T.BufferAttribute>, i: number) => new T.Vector3().fromBufferAttribute(a, i); let against = 0;
  for (let i = 0; i < I.count; i += 3) { const [a, b, d] = [I.getX(i), I.getX(i + 1), I.getX(i + 2)], n = v(P as never, b).sub(v(P as never, a)).cross(v(P as never, d).sub(v(P as never, a))); if (n.dot(v(N as never, a)) < 0) against++; }
  const { woundAgainst } = await import('./livingSkin'); assert.equal(against, I.count / 3); assert.equal(woundAgainst(g as never), true); assert.equal(woundAgainst(new T.BoxGeometry(1, 1, 1) as never), false);
});

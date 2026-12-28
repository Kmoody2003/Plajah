import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three/webgpu';
test('point is in front of the ball, plain and skinned', async () => {
  const { eyeShadePoint } = await import('./livingSkin');
  const g = new THREE.SphereGeometry(0.0157, 8, 8); g.translate(0.03, 1.6, 0.08); const m = new THREE.Mesh(g); m.position.x = 5; m.updateMatrixWorld();
  const p = eyeShadePoint(m, new THREE.Vector3()); assert.ok(p.distanceTo(new THREE.Vector3(5.03, 1.6, 0.125)) < 1e-4, JSON.stringify(p));
  const n = g.getAttribute('position').count; g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(n * 4).fill(0), 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => +(i % 4 === 0)), 4));
  const bone = new THREE.Bone(); bone.position.set(0, 1.5, 0); const s = new THREE.SkinnedMesh(g); s.add(bone); s.updateMatrixWorld(true); s.bind(new THREE.Skeleton([bone])); s.position.x = 5; bone.rotation.y = Math.PI; s.updateMatrixWorld(true);
  const q = eyeShadePoint(s, new THREE.Vector3()); assert.ok(q.distanceTo(new THREE.Vector3(4.97, 1.6, -0.125)) < 1e-4, JSON.stringify(q));
});

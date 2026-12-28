import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three'; import { FootPlant, restSole } from './footPlant';

/** a pair of legs 0.9 m long with boxes for shoes, whose hips stay where a standing body has them whatever the knees do (as in a capture) */
function legs() {
  const root = new THREE.Group(), hips = new THREE.Bone(); hips.name = 'hips'; hips.position.y = 0.95; root.add(hips); const bones: THREE.Bone[] = [hips];
  for (const [side, x] of [['left', 0.1], ['right', -0.1]] as const) { let p: THREE.Object3D = hips; for (const [n, y] of [['UpperLeg', 0], ['LowerLeg', -0.44], ['Foot', -0.43]] as const) { const b = new THREE.Bone(); b.name = side + n; b.position.set(n === 'UpperLeg' ? x : 0, y, 0); p.add(b); p = b; bones.push(b); } }
  root.updateMatrixWorld(true); const skeleton = new THREE.Skeleton(bones);
  for (const [k, x] of [[3, 0.1], [6, -0.1]] as const) {
    const g = new THREE.BoxGeometry(0.08, 0.07, 0.26); g.translate(x, 0.035, 0.06); const n = g.attributes.position.count;
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : k)), 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
    const m = new THREE.SkinnedMesh(g); root.add(m); m.bind(skeleton, new THREE.Matrix4());
  }
  const lowest = () => { let y = 9; const v = new THREE.Vector3(); root.updateMatrixWorld(true); root.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) for (let i = 0; i < m.geometry.attributes.position.count; i++) y = Math.min(y, m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld).y); }); return y; };
  const pose = (bend: number, pitch: number) => { for (const o of [1, 4]) { bones[o].quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -bend); bones[o + 1].quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), bend * 2); bones[o + 2].quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -bend + pitch); } };
  return { root, lowest, pose };
}
test('the sole is found under the foot, shoe and all', () => { const s = restSole(legs().root)!; assert.ok(Math.abs(s.h - 0.08) < 1e-6); assert.ok(s.tips[0][0].z > 0.15 && s.tips[0][1].z < -0.05); });
test('bent knees do not leave the body hanging in the air, and a foot on its toes stays above the floor', () => {
  const m = legs(), feet = new FootPlant(m.root, { sole: restSole(m.root) }); m.pose(0.5, 0); assert.ok(m.lowest() > 0.08);
  const run = (pitch: number) => { for (let k = 0; k < 150; k++) { feet.restore(); m.pose(0.5, pitch); feet.update(1 / 60, true, false, 0, () => 0); } };
  run(0); assert.ok(Math.abs(m.lowest()) < 0.01, String(m.lowest())); run(0.4); assert.ok(m.lowest() > -0.004, String(m.lowest()));
});

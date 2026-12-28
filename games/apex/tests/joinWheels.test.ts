import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { joinWheels } from '../src/carFold';
import type { CarRig } from '../src/car';

test('four wheels become one mesh a kind, every vertex where it was, spinning and steering', () => {
  const car = new THREE.Group(), map = new THREE.Texture(), heatMap = new THREE.Texture(), world: { mesh: THREE.Mesh; node: THREE.Object3D; m: THREE.Matrix4 }[] = [];
  const nodes = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([x, z]) => {
    const root = new THREE.Group(), steer = new THREE.Group(), spin = new THREE.Group(); root.position.set(x, 0.35, z * 1.4); root.scale.setScalar(1.1); car.add(root); root.add(steer); steer.add(spin);
    const discMat = new THREE.MeshPhysicalMaterial({ map, emissive: 0x5a0600, emissiveMap: heatMap, emissiveIntensity: 0 });
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material): void => { const me = new THREE.Mesh(g, m); me.position.set(0.02, 0.1, 0); if (x < 0) me.scale.x = -1; to.add(me); world.push({ mesh: me, node: to, m: new THREE.Matrix4() }); };
    add(spin, new THREE.TorusGeometry(0.3, 0.05, 4, 8), new THREE.MeshPhysicalMaterial({ map })); add(spin, new THREE.CylinderGeometry(0.2, 0.2, 0.03, 8), discMat);
    add(spin, new THREE.BoxGeometry(0.2, 0.2, 0.05), new THREE.MeshPhysicalMaterial({ color: 0x333333 })); add(steer, new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshPhysicalMaterial({ color: 0xd49a2b }));
    return { spin, steer, discMat };
  });
  const rig = { group: car, wheelNodes: nodes, update: () => { nodes.forEach((w, i) => { w.spin.rotation.x = 1 + i; w.steer.rotation.y = i < 2 ? 0.3 : 0; }); nodes[1].discMat.emissiveIntensity = 2; } } as unknown as CarRig;
  assert.equal(joinWheels(rig), 0); assert.equal(joinWheels(rig), -1);
  const joined = car.children.filter((o) => o.name === 'wheels-joined') as THREE.SkinnedMesh[]; assert.equal(joined.length, 3);
  car.position.set(9000, 10, -7000); car.rotation.y = 0.7;
  rig.update(0, 0, 0.1); car.updateMatrixWorld(true); joined[0].skeleton.update();
  const want: THREE.Vector3[] = [], got: THREE.Vector3[] = [], v = new THREE.Vector3();
  for (const { mesh, node } of world) { mesh.updateMatrix(); const m = new THREE.Matrix4().multiplyMatrices(node.matrixWorld, mesh.matrix), p = mesh.geometry.attributes.position; for (let i = 0; i < p.count; i++) want.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m)); }
  for (const j of joined) { const g = j.geometry.attributes, b = j.skeleton.boneMatrices!; for (let i = 0; i < g.position.count; i++) { v.fromBufferAttribute(g.position, i).applyMatrix4(new THREE.Matrix4().fromArray(b, g.skinIndex.getX(i) * 16)); assert.ok(j.boundingSphere!.containsPoint(v)); got.push(v.clone().applyMatrix4(j.matrixWorld)); } }
  assert.equal(got.length, want.length);
  const key = (p: THREE.Vector3): number => p.x * 3 + p.y * 5 + p.z * 7; want.sort((a, b) => key(a) - key(b)); got.sort((a, b) => key(a) - key(b));
  assert.ok(want.every((p) => got.some((q) => q.distanceTo(p) < 2e-3)), 'every vertex is where it was');
  const sh = { uniforms: {} as Record<string, { value: THREE.Color[] }>, vertexShader: '', fragmentShader: '' };
  (joined.find((j) => j.geometry.attributes.wheelNo)!.material as THREE.Material).onBeforeCompile(sh as never, null as never);
  assert.deepEqual(sh.uniforms.uDiscHeat.value.map((c) => c.r > 0), [false, true, false, false], 'only the hot disc glows');
});

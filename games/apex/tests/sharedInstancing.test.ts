import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { installSharedInstancing, instanceAttributes, sharesInstancing } from '../../../playkit/render/sharedInstancing';
import { InstanceVisibility } from '../src/instanceVisibility';

const mesh = (n = 4): THREE.InstancedMesh => new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), n);

test('only instances that stand still share a shader', () => {
  assert.equal(sharesInstancing(mesh()), true);
  const moving = mesh(); moving.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  assert.equal(sharesInstancing(moving), false);
  const optOut = mesh(); optOut.userData.staticInstances = false;
  assert.equal(sharesInstancing(optOut), false);
  assert.equal(sharesInstancing(new THREE.Mesh()), false);
  // the city culler re-packs its fixed buildings through a dynamic buffer: it says so itself
  assert.equal(sharesInstancing(new InstanceVisibility(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), [new THREE.Matrix4()]).mesh), true);
});

test('every mesh gets its own buffers, over its own matrices', () => {
  const a = mesh(), b = mesh(), A = instanceAttributes(a), B = instanceAttributes(b);
  assert.notEqual(A.columns[0].data, B.columns[0].data);
  assert.equal(A.columns[0].data.array, a.instanceMatrix.array);
  assert.deepEqual(A.columns.map((c) => c.offset), [0, 4, 8, 12]);
  assert.equal(instanceAttributes(a), A);
  assert.equal(A.colorAttr, null);
  a.setColorAt(0, new THREE.Color(1, 0, 0));
  assert.equal(instanceAttributes(a).colorAttr!.array, a.instanceColor!.array);
});

test('buffers upload when the matrices change, with their ranges, and not otherwise', () => {
  const m = mesh(), data = instanceAttributes(m).columns[0].data, v = data.version;
  assert.equal(data.usage, THREE.StaticDrawUsage);
  m.instanceMatrix.addUpdateRange(0, 16); m.instanceMatrix.needsUpdate = true;
  assert.equal(data.version, v + 1);
  assert.deepEqual(data.updateRanges, [{ start: 0, count: 16 }]);
  data.clearUpdateRanges();
  assert.equal(m.instanceMatrix.updateRanges.length, 1);
});

test('stays off without WebGPU, or while three keeps matrices in uniform buffers', () => {
  assert.equal(installSharedInstancing({ backend: { isWebGPUBackend: false } }), null);
  assert.equal(installSharedInstancing({ backend: { isWebGPUBackend: true, capabilities: { getUniformBufferLimit: () => 65536 } }, _objects: { createRenderObject() {} } }), null);
});

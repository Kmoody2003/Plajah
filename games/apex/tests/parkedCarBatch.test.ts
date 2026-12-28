import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three';
test('one object a square, each car its own kind, place and paint, the shapes kept once', async () => {
  const { batchCars } = await import('../src/carLibraryInstancer');
  const kind = (role: string, w: number) => ({ role, geometry: (() => { const g = new THREE.BoxGeometry(w, 1.4, 4.5); g.deleteAttribute('uv'); return g; })(), material: new THREE.MeshStandardMaterial(), size: new THREE.Vector3(w, 1.4, 4.5) });
  const models = new Map([['sedan', kind('sedan', 1.8)], ['pickup', kind('pickup', 2)]]) as never, home = new THREE.Group();
  const cars = Array.from({ length: 40 }, (_, i) => ({ x: i * 20 + 5, y: 1, z: 3, yaw: 0.5, color: i % 2 ? 0xff0000 : 0x0000ff }));
  batchCars(home, cars, models, ['sedan', 'pickup'], true, false);
  const b = home.children as THREE.BatchedMesh[]; assert.equal(b.length, 4); assert.equal(b.reduce((n, x) => n + x.instanceCount, 0), 40); assert.ok(b.every((x) => x.geometry === b[0].geometry && x.material === b[0].material));
  const m = new THREE.Matrix4(), c = new THREE.Color(), xs: number[] = []; for (const x of b) for (let i = 0; i < x.instanceCount; i++) { x.getMatrixAt(i, m); xs.push(m.elements[12]); x.getColorAt(i, c); const n = Math.round((m.elements[12] - 5) / 20); assert.equal(x.getGeometryIdAt(i), n % 2); assert.ok(n % 2 ? c.r > 0.9 : c.b > 0.9); }
  assert.deepEqual(xs.sort((p, q) => p - q), cars.map((x) => Math.fround(x.x))); assert.ok(b[1].boundingSphere!.center.x > 220 && b[1].boundingSphere!.center.x < 440);
  b[0].dispose(); assert.ok(b[1].geometry.getAttribute('position').count === 48);
});
test('squares of parked cars stop at their own distance, as single objects do', async () => {
  const { batchCars } = await import('../src/carLibraryInstancer'), { SpatialCuller } = await import('../src/enginePerf');
  const g = new THREE.BoxGeometry(1.8, 1.4, 4.5); g.deleteAttribute('uv');
  const models = new Map([['sedan', { role: 'sedan', geometry: g, material: new THREE.MeshStandardMaterial(), size: new THREE.Vector3(1.8, 1.4, 4.5) }]]) as never, home = new THREE.Group();
  batchCars(home, Array.from({ length: 100 }, (_, i) => ({ x: i * 20 + 5, y: 1, z: 3, yaw: 0, color: 0xffffff })), models, ['sedan'], true, false);
  const loose = new THREE.BatchedMesh(1, 24, 36, new THREE.MeshStandardMaterial()); home.add(loose);
  const cam = new THREE.PerspectiveCamera(70, 1.8, 0.1, 9000); cam.position.set(-20, 2, 3); cam.lookAt(2000, 2, 3); cam.updateMatrixWorld();
  const cull = new SpatialCuller(); cull.indexGroups([home]); cull.update(cam, { shadowMap: {} }, false, 2600, 240);
  const seen = (home.children as THREE.BatchedMesh[]).filter((x) => x !== loose && x.visible).map((x) => x.boundingSphere!.center.x);
  assert.equal(home.children.length, 11); assert.ok(seen.length >= 1 && seen.length <= 3 && Math.max(...seen) < 700, String(seen)); assert.equal(loose.visible, true);
});
test('a square is already in its group when its cars are named, so the detailed cars can take their places', async () => {
  const { batchCars } = await import('../src/carLibraryInstancer');
  const g = new THREE.BoxGeometry(1.8, 1.4, 4.5); g.deleteAttribute('uv');
  const models = new Map([['sedan', { role: 'sedan', geometry: g, material: new THREE.MeshStandardMaterial(), size: new THREE.Vector3(1.8, 1.4, 4.5) }]]) as never, home = new THREE.Group(), homes: unknown[] = [];
  const was = THREE.BatchedMesh.prototype.setColorAt; THREE.BatchedMesh.prototype.setColorAt = function (...a) { homes.push(this.parent); return was.apply(this, a); };
  try { batchCars(home, [{ x: 1, y: 0, z: 1, yaw: 0, color: 0xffffff }], models, ['sedan'], true, false); } finally { THREE.BatchedMesh.prototype.setColorAt = was; }
  assert.equal(homes.length, 1); assert.ok(homes[0] === home);
});

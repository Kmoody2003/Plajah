// Platform-wide Playkit renderer, culling, arena allocator, and multi-worker pool tests.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { installLeanWorld } from '../playkit/render/leanWorld';
import { boxesOf } from '../playkit/render/hiddenBehind';
import { Ranges } from '../playkit/world/pjworld/ranges';
import { frustumPlanes, frustumPlanesInto } from '../playkit/world/pjworld/cull';
import { CULL_WGSL } from '../playkit/world/pjworld/shaders';
import { workerBudget } from '../playkit/platform/workerBudget';
import { compileLevel } from '../playkit/world/compiler/compileLevel';
import { decodeBlock } from '../playkit/world/compiler/blockCodec';
import { LevelLoader, type LevelSource } from '../playkit/world/compiler/levelLoader';
import { openBlock, type OpenReply, type OpenRequest } from '../playkit/world/compiler/levelWorker';
import { streetObjectsFromBlock, streetObjectsLayer } from '../games/apex/src/worldLayers';

test('Ranges.high tracks the tight upper bound as pages are added and freed', () => {
  const r = new Ranges(100);
  assert.equal(r.high, 0);
  const a = r.take(10); assert.equal(a, 0); assert.equal(r.high, 10);
  const b = r.take(25); assert.equal(b, 10); assert.equal(r.high, 35);
  const c = r.take(65); assert.equal(c, 35); assert.equal(r.high, 100);
  r.give(10, 25); assert.equal(r.high, 100);            // middle hole does not shrink high
  r.give(35, 65); assert.equal(r.high, 10);             // freeing tail collapses through middle hole!
  r.give(0, 10); assert.equal(r.high, 0);
});

test('frustumPlanesInto matches frustumPlanes bit-for-bit', () => {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 2000);
  cam.position.set(120, 45, -300);
  cam.lookAt(0, 10, 0);
  cam.updateMatrixWorld();
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements;
  const a = frustumPlanes(vp);
  const buf = new Float32Array(40);
  frustumPlanesInto(vp, buf, 16);
  for (let i = 0; i < 24; i++) assert.equal(buf[16 + i], a[i], `plane float ${i}`);
});

test('CULL_WGSL scan uses 256-thread parallel workgroup prefix sum', () => {
  assert.match(CULL_WGSL, /@workgroup_size\(256\)\s+fn\s+scan/);
  assert.match(CULL_WGSL, /var<workgroup>\s+wgSums:\s*array<u32,\s*256>/);
});

test('installLeanWorld forwards camera argument to downstream Frustum.intersectsObject hooks', () => {
  const proto = THREE.Frustum.prototype as unknown as { intersectsObject(o: THREE.Object3D, c?: THREE.Camera): boolean };
  const prev = proto.intersectsObject;
  const seen: (THREE.Camera | undefined)[] = [];
  proto.intersectsObject = function (this: THREE.Frustum, o: THREE.Object3D, c?: THREE.Camera): boolean {
    seen.push(c);
    return prev.call(this, o, c);
  };
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  cam.position.set(0, 5, 20);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4));
  scene.add(mesh);
  scene.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
  );
  let active = false;
  const fakeRenderer = {
    render(_s: THREE.Object3D, c: THREE.Camera) {
      frustum.intersectsObject(mesh, c as never);
    },
  } as unknown as THREE.WebGLRenderer;
  installLeanWorld(fakeRenderer, { scene, on: () => active, tiny: 0.001 });
  // When on() is false (desktop driving), camera must still reach downstream hooks
  fakeRenderer.render(scene, cam);
  assert.equal(seen[0], cam);
  // When on() is true (map / mobile), camera must ALSO reach downstream hooks
  active = true;
  fakeRenderer.render(scene, cam);
  assert.equal(seen[1], cam);
});

test('workerBudget returns sensible positive bounds', () => {
  for (const kind of ['build', 'level', 'ktx', 'general'] as const) {
    const n = workerBudget(kind);
    assert.ok(Number.isInteger(n) && n >= 1 && n <= 8, `${kind}=${n}`);
  }
});

test('LevelLoader distributes block opens across a multi-worker pool and survives a worker crash', async () => {
  const rows = Array.from({ length: 1200 }, (_, i) => [(i % 30) * 100, Math.floor(i / 30) * 100, i]);
  const { manifest, files } = compileLevel(
    { gameId: 'g', level: 'l', key: 'k', inputs: [], cellSize: 500 },
    { props: { tables: { items: { names: ['x', 'z', 'id'], rows } } } },
  );
  const source: LevelSource = { get: async (p) => files.get(p)! };
  const counts: number[] = [];
  let crashedOnce = false;
  const prevWorker = (globalThis as Record<string, unknown>).Worker;
  class MockWorker {
    onmessage: ((e: MessageEvent<OpenReply>) => void) | null = null;
    onerror: ((e: Event) => void) | null = null;
    idx: number;
    constructor() { this.idx = counts.length; counts.push(0); }
    postMessage(req: OpenRequest) {
      counts[this.idx]++;
      if (this.idx === 0 && !crashedOnce) {
        crashedOnce = true;
        queueMicrotask(() => this.onerror?.({} as Event));
        return;
      }
      queueMicrotask(() => {
        const res = openBlock(req.bytes, req.place, req.make);
        this.onmessage?.({ data: { id: req.id, opened: res.opened } } as MessageEvent<OpenReply>);
      });
    }
    terminate() {}
  }
  (globalThis as Record<string, unknown>).Worker = MockWorker;
  try {
    let applied = 0;
    const loader = new LevelLoader(
      source,
      manifest,
      [{ name: 'props', apply: (_c, o) => { applied += o.block.items.count; } }],
      { reach: Infinity, keep: Infinity, ahead: 8 },
      { worker: () => new MockWorker() as unknown as Worker, workers: 3 },
    );
    assert.equal(loader.stats.workers, 3);
    loader.update(0, 0);
    for (let i = 0; i < 400 && !loader.idle; i++) {
      loader.step(5);
      await new Promise((r) => setImmediate(r));
    }
    assert.equal(loader.idle, true);
    assert.equal(applied, rows.length);
    assert.equal(loader.failed.length, 0);
    assert.equal(counts.length, 3);
    assert.ok(counts[1] > 0 && counts[2] > 0, `expected work across workers: ${counts.join(',')}`);
    loader.dispose();
  } finally {
    if (prevWorker === undefined) delete (globalThis as Record<string, unknown>).Worker;
    else (globalThis as Record<string, unknown>).Worker = prevWorker;
  }
});

test('streetObjectsLayer compiles and decodes trackside objects with ground heights', () => {
  const sample = [
    { kind: 'bench', x: 100.25, z: -240.5, rot: 1.5708 },
    { kind: 'tub', x: 104.1, z: -239.2, rot: 0 },
    { kind: 'shelter', x: 1510.75, z: 320.5, rot: -0.7854 },
  ];
  const layer = streetObjectsLayer(sample, (x, z) => 12 + x * 0.001 + z * 0.0005, () => 12);
  const { manifest, files } = compileLevel({ gameId: 'apex', level: 'ironport', key: 'k', inputs: [], cellSize: 1000 }, { streetObjects: layer });
  assert.equal(Object.keys(manifest.layers.streetObjects.cells).length, 2);
  const decoded = [...files.entries()]
    .filter(([p]) => p.endsWith('.pjwb'))
    .flatMap(([, bytes]) => streetObjectsFromBlock(decodeBlock(bytes), manifest.layers.streetObjects.info?.kinds as string[]));
  assert.equal(decoded.length, 3);
  const shelter = decoded.find((d) => d.kind === 'shelter')!;
  assert.ok(Math.abs(shelter.x - 1510.75) < 0.02);
  assert.ok(Math.abs((shelter.y ?? 0) - (12 + 1510.75 * 0.001 + 320.5 * 0.0005)) < 0.01);
});

test('boxesOf voxelizes normal meshes accurately and skips huge non-instanced ribbons', () => {
  const small = new THREE.Mesh(new THREE.BoxGeometry(4, 6, 4));
  small.position.set(10, 3, 20);
  small.updateMatrixWorld(true);
  const boxes = boxesOf(small, 12, 1);
  assert.ok(boxes && boxes.length >= 5 && boxes.length % 5 === 0, 'expected boxes for small mesh');
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < boxes.length; i += 5) {
    if (boxes[i] < minX) minX = boxes[i];
    if (boxes[i + 2] > maxX) maxX = boxes[i + 2];
    if (boxes[i + 4] > maxY) maxY = boxes[i + 4];
  }
  assert.ok(minX <= 8 && maxX >= 12 && maxY >= 6, `unexpected box bounds: ${Array.from(boxes)}`);

  // Giant non-instanced ribbon (> 18,000 indices) should be skipped in O(1)
  const bigGeo = new THREE.BufferGeometry();
  bigGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(21000 * 3), 3));
  const big = new THREE.Mesh(bigGeo);
  big.updateMatrixWorld(true);
  assert.equal(boxesOf(big), null);
});

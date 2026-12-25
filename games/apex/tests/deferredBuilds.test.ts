import test from 'node:test';
import assert from 'node:assert/strict';
import { installDeferredBuilds } from '../src/deferredBuilds.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
function fake() {
  const store = new Map<any, any>(), get = (k: any): any => { if (!store.has(k)) store.set(k, {}); return store.get(k); };
  const built: string[] = [], drawn: string[] = [], cache = new Map<any, any>();
  const ros = new Map<any, any>();
  const renderer: any = {
    _currentRenderBundle: null, _currentRenderContext: {}, getRenderTarget: () => null, getMRT: () => null,
    _nodes: { get, nodeBuilderCache: cache, nodeFrame: { frameId: 1 }, getForRenderCacheKey: (ro: any) => ro.key,
      _createNodeBuilder: (ro: any) => ({ buildAsync: async () => { built.push(ro.key); } }), _createNodeBuilderState: () => ({ usedTimes: 0 }) },
    _objects: { get: (object: any, material: any) => { if (!ros.has(object)) ros.set(object, { object, material, key: material.key }); return ros.get(object); } },
    _renderObjectDirect(object: any) { drawn.push(object.name); },
  };
  return { renderer, built, drawn, draw: (o: any) => renderer._renderObjectDirect(o, o.material, {}, {}, {}, null, null, null) };
}
const mesh = (name: string, key: string, radius: number, over: any = {}): any => ({ name, isMesh: true, material: { key }, geometry: { boundingSphere: { radius } }, ...over });
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 60));

test('during a drive one build serves every mesh of a shader, the biggest first, city chunks included', async () => {
  const f = fake(), api = installDeferredBuilds(f.renderer)!;
  api.deferMesh = () => true; api.startsPerFrame = 0;                                 // nothing starts inside the frame: all of it goes through the queue
  const all = [mesh('sign', 'sign', 1), mesh('road', 'road', 400), mesh('towerA', 'tower', 60, { isInstancedMesh: true, count: 40 }), mesh('towerB', 'tower', 60, { isInstancedMesh: true, count: 40 }), mesh('sign2', 'sign', 1)];
  all.forEach(f.draw);
  assert.equal(api.stats().queued, 3); assert.deepEqual(f.drawn, []);
  await settle();
  assert.deepEqual(f.built, ['tower', 'road', 'sign']); assert.equal(api.stats().queued, 0);
  all.forEach(f.draw);
  assert.deepEqual(f.drawn, ['sign', 'road', 'towerA', 'towerB', 'sign2']);
});

test('off a drive, instanced chunks past the frame budget wait for a later frame and ordinary meshes draw at once', async () => {
  const f = fake(), api = installDeferredBuilds(f.renderer)!;
  api.startsPerFrame = 0;
  f.draw(mesh('chunk', 'chunk', 10, { isInstancedMesh: true, count: 2 })); f.draw(mesh('wall', 'wall', 10));
  await settle();
  assert.deepEqual(f.built, []); assert.deepEqual(f.drawn, ['wall']); assert.equal(api.stats().queued, 0);
});

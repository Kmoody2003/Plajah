import test from 'node:test';
import assert from 'node:assert/strict';
import { installAsyncPipelines } from '../../../playkit/render/asyncPipelines.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
function fake(fail = false) {
  const data = new Map<any, any>(), get = (k: any): any => { if (!data.has(k)) data.set(k, {}); return data.get(k); };
  const log: string[] = [], finish: (() => void)[] = [];
  const backend = { isWebGPUBackend: true, get, createRenderPipeline(ro: any, promises: Promise<void>[] | null) {
    if (promises === null) { log.push('sync'); get(ro.pipeline).pipeline = 'gpu'; return; }
    log.push('async'); promises.push(new Promise((r) => finish.push(() => { if (!fail) get(ro.pipeline).pipeline = 'gpu'; r(); })));
  } };
  const own = new Map<any, any>();
  const pipes: any = { get: (k: any) => { if (!own.has(k)) own.set(k, {}); return own.get(k); }, isReady: (ro: any) => !!get(own.get(ro)?.pipeline).pipeline,
    _getRenderPipeline(ro: any, _v: unknown, _f: unknown, _k: unknown, promises: any) { ro.pipeline = { usedTimes: 0 }; backend.createRenderPipeline(ro, promises); return ro.pipeline; } };
  let target: any = null;
  const draw = (ro: any, promises: any = null): void => { const p = pipes._getRenderPipeline(ro, 0, 0, 'k', promises); p.usedTimes++; pipes.get(ro).pipeline = p; };
  return { renderer: { _pipelines: pipes, backend, getRenderTarget: () => target }, pipes, log, finish, draw, setTarget: (t: any) => { target = t; } };
}
const scene = {}, cam = { isPerspectiveCamera: true };
const ro = (over: any = {}): any => ({ scene, camera: cam, material: { name: 'wall' }, object: {}, ...over });

test('a new world object compiles off the frame and is skipped until ready', async () => {
  const f = fake(), api = installAsyncPipelines(f.renderer, scene)!, r = ro();
  f.draw(r); assert.deepEqual(f.log, ['async']); assert.equal(f.pipes.isReady(r), false); assert.equal(api.stats().pending, 1);
  f.finish[0](); await new Promise((x) => setTimeout(x, 0));
  assert.equal(f.pipes.isReady(r), true); assert.deepEqual([api.stats().pending, api.stats().done], [0, 1]);
});

test('post passes, shadows, cube probes, refused objects and objects already on screen compile in the frame', () => {
  const f = fake(); const car = {}; const api = installAsyncPipelines(f.renderer, scene, (o) => o !== car)!;
  f.draw(ro({ scene: {} })); f.draw(ro({ camera: { isOrthographicCamera: true } })); f.draw(ro({ material: { name: 'ShadowMaterial' } })); f.draw(ro({ object: { isQuadMesh: true } })); f.draw(ro({ object: car }));
  f.setTarget({ isCubeRenderTarget: true }); f.draw(ro()); f.setTarget(null);
  const seen = ro(); f.pipes.get(seen).pipeline = {}; f.draw(seen);
  api.enabled = false; f.draw(ro());
  assert.deepEqual(f.log, Array(8).fill('sync'));
});

test('a failed background compile is made the ordinary way, and compileAsync keeps its own promises', async () => {
  const f = fake(true), api = installAsyncPipelines(f.renderer, scene)!, r = ro();
  f.draw(r); f.finish[0](); await new Promise((x) => setTimeout(x, 0));
  assert.deepEqual(f.log, ['async', 'sync']); assert.equal(f.pipes.isReady(r), true); assert.equal(api.stats().failed, 1);
  const own: any[] = []; f.draw(ro(), own); assert.equal(own.length, 1); assert.equal(api.stats().pending, 0);
});

test('an object that has drawn never blinks out when a material change makes three rebuild its render object', async () => {
  const f = fake(); installAsyncPipelines(f.renderer, scene);
  const road = {}, context = { id: 1 };
  f.draw(ro({ object: road, context })); f.draw(ro({ object: road, context }));      // changed again before it ever drew: still off the frame
  f.finish.forEach((x) => x()); await new Promise((x) => setTimeout(x, 0));
  f.draw(ro({ object: road, context }));                                             // a new render object for the same mesh in the same pass
  f.draw(ro({ object: road, context: { id: 2 } }));                                  // its first time in another pass
  assert.deepEqual(f.log, ['async', 'async', 'sync', 'async']);
});

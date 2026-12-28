import test from 'node:test';
import assert from 'node:assert/strict';
import { installBackgroundCompile } from '../../../playkit/render/backgroundCompile.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** as much of three's renderer as compileAsync touches; a material is its shader key */
function fake() {
  const log: string[] = [], cache = new Map<any, any>(), data = new Map<any, any>();
  let mrt: any = null;
  const spin = (ms: number): void => { const t = performance.now(); while (performance.now() - t < ms); };
  const nodes: any = {
    nodeBuilderCache: cache, get: (ro: any) => { if (!data.has(ro)) data.set(ro, {}); return data.get(ro); }, getForRenderCacheKey: (ro: any) => ro.material,
    _createNodeBuilder: (ro: any) => ({ context: {}, flowNodes: { fragment: [{ build: (b: any) => { spin(3); log.push(`${ro.material}:${b.renderer.getMRT()}`); } }], vertex: [], compute: [] }, prebuild() {}, setBuildStage() {}, setShaderStage() {}, flowNode() {}, buildCode() {}, buildUpdateNodes() {} }),
    _createNodeBuilderState: () => ({ usedTimes: 0 }),
    getForRender(ro: any) { const d = nodes.get(ro); if (!d.nodeBuilderState) { d.nodeBuilderState = cache.get(ro.material); if (!d.nodeBuilderState) { log.push('SYNC ' + ro.material); cache.set(ro.material, d.nodeBuilderState = { usedTimes: 0 }); } d.nodeBuilderState.usedTimes++; } return d.nodeBuilderState; },
    updateBefore() {}, updateForRender() {}, updateAfter() {},
  };
  const r: any = {
    backend: { isWebGPUBackend: true }, _nodes: nodes, _compilationPromises: null, _initialized: true, getMRT: () => mrt, getRenderTarget: () => null,
    _objects: { get: (object: any, material: any) => ({ object, material }) }, _geometries: { updateForRender: (ro: any) => { nodes.getForRender(ro); } },
    _bindings: { updateForRender() {} }, _pipelines: { getForRender: (ro: any) => { log.push('pipeline ' + ro.material); } },
    _createObjectPipeline(...a: any[]) { this._compilationPromises.push(a); },
    async compileAsync(objs: any[]) { const list: any[] = []; this._compilationPromises = list; for (const o of objs) this._createObjectPipeline(o, o.material); this._compilationPromises = null; for (const _ of list) log.push('three did it'); },
  };
  return { r, log, setMrt: (v: any) => { mrt = v; } };
}
const obj = (material: string): any => ({ material, geometry: { drawRange: {} } });

test('shaders are built in stages before the attributes ask for them, with the outputs they were asked for', async () => {
  const f = fake(), api = installBackgroundCompile(f.r)!;
  f.setMrt('scene pass'); const p = f.r.compileAsync([obj('wall'), obj('road')]); f.setMrt(null); await p;
  assert.ok(!f.log.some((l) => /SYNC|three/.test(l)), f.log.join());
  assert.ok(f.log.includes('wall:scene pass') && f.log.includes('road:scene pass') && !f.log.some((l) => l.endsWith(':null')));
  assert.deepEqual([api.stats().objects, api.stats().built, api.stats().pending], [2, 2, 0]);
});

test('one build serves everyone waiting for the same shader', async () => {
  const f = fake(), api = installBackgroundCompile(f.r)!;
  await Promise.all([f.r.compileAsync([obj('wall'), obj('wall')]), f.r.compileAsync([obj('wall')])]);
  assert.equal(api.stats().built, 1); assert.equal(f.log.filter((l) => l === 'pipeline wall').length, 3);
});

test('inside a budget: a stage or so a frame, and what the picture is missing goes first', async () => {
  const f = fake(), api = installBackgroundCompile(f.r)!; api.budgetMs = 2; api.urgentMs = 2; api.urgentMs = 2;
  const frames: (() => void)[] = []; (globalThis as any).requestAnimationFrame = (g: () => void) => frames.push(g);
  let tick: ReturnType<typeof setInterval> | undefined;
  try {
    const slow = f.r.compileAsync([obj('a'), obj('b')]), urgent = api.build(Object.assign(f.r._nodes._createNodeBuilder({ material: 'now' }), { renderer: f.r }), true).then(() => f.log.push('urgent done'));
    const wait = (ms: number): Promise<void> => new Promise((g) => setTimeout(g, ms));
    await wait(30); const before = f.log.length; assert.ok(before <= 2, `${before} stages without a frame`);
    tick = setInterval(() => { for (const g of frames.splice(0)) g(); }, 5);
    await Promise.all([slow, urgent]);
    assert.ok(f.log.indexOf('urgent done') < f.log.indexOf('pipeline a'), f.log.join());
  } finally { clearInterval(tick); delete (globalThis as any).requestAnimationFrame; }
});

test('a shader the picture asks for while a warm-up is making it is not made twice, and moves up the line', async () => {
  const f = fake(), api = installBackgroundCompile(f.r)!;
  const warm = f.r.compileAsync([obj('a'), obj('b')]);
  for (let i = 0; i < 40 && !api.building('b') && !api.building('a'); i++) await null;
  const p = api.build(Object.assign(f.r._nodes._createNodeBuilder({ material: 'c' }), { renderer: f.r }), true, 10, 1, 'c');
  assert.equal(api.building('c', true, 50), true); assert.equal(api.building('never'), false);
  const later = f.r.compileAsync([obj('c')]);                                        // waits for the one above
  await Promise.all([p.then(() => { f.r._nodes.nodeBuilderCache.set('c', { usedTimes: 0 }); }), warm, later]);
  assert.equal(f.log.filter((l) => l.startsWith('c:')).length, f.log.filter((l) => l.startsWith('a:')).length, f.log.join()); assert.ok(!f.log.some((l) => l.startsWith('SYNC')), f.log.join()); assert.equal(api.building('c'), false);
});

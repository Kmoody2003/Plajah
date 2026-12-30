import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { packShaderList, plainNames, readShaderList, ShaderList } from '../playkit/render/shaderList';

/** a graphics card that notes what it is asked and answers when told */
function card(slow = false) {
  const made: any[] = [], wait: (() => void)[] = []; let n = 0;
  const dev = { made, wait, createShaderModule: (d: any) => ({ code: d.code }), createBindGroupLayout: (d: any) => ({ entries: d.entries }), createPipelineLayout: (d: any) => ({ groups: d.bindGroupLayouts }),
    createRenderPipeline: (d: any) => { made.push(['now', d]); return { id: n++ }; }, createRenderPipelineAsync: (d: any) => { made.push(['later', d]); if (d.vertex.module.code.includes('broken')) return Promise.reject(new Error('no')); const p = { id: n++ }; return slow ? new Promise((r) => wait.push(() => r(p))) : Promise.resolve(p); },
    pushErrorScope() {}, popErrorScope: async () => null };
  return dev as typeof dev & GPUDevice;
}
const ask = (d: any, vs: string, fs: string | null, more: any = {}, entries: any[] = [{ binding: 0, visibility: 3, buffer: {} }]) => ({ label: 'x' + Math.random(), layout: d.createPipelineLayout({ bindGroupLayouts: [d.createBindGroupLayout({ entries })] }),
  vertex: { module: d.createShaderModule({ code: vs }), buffers: [{ arrayStride: 12, attributes: [] }] }, ...(fs === null ? {} : { fragment: { module: d.createShaderModule({ code: fs }), targets: [{ format: 'rgba16float', blend: undefined }] } }), primitive: { topology: 'triangle-list' }, ...more });
const settle = () => new Promise((r) => setTimeout(r, 5));
function recorded() { const d = card(), l = new ShaderList(d, true); d.createRenderPipeline(ask(d, 'a\nb', 'c\nb')); d.createRenderPipeline(ask(d, 'a\nb', 'c\nb')); l.where = 'race'; d.createRenderPipeline(ask(d, 'a\nb', null, { depthStencil: { format: 'depth24plus' } })); return packShaderList('g', 'high', l.asked); }

test('a recorded list is small, in order, and survives the trip through a file', async () => {
  const f = recorded(); assert.equal(f.pipelines.length, 2); assert.deepEqual(f.lines, ['a', 'b', 'c']); assert.deepEqual(f.pipelines.map((p) => p.where), ['boot', 'race']); assert.equal(f.pipelines[1].f, -1);
  const z = gzipSync(JSON.stringify(f)); assert.deepEqual(await readShaderList(z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength) as ArrayBuffer), JSON.parse(JSON.stringify(f)));
  assert.equal(await readShaderList(new TextEncoder().encode('<!doctype html>').buffer as ArrayBuffer), null);
});
test('the game is handed the finished pipeline, and only for exactly the same thing', async () => {
  const d = card(), l = new ShaderList(d); l.open(recorded()); await settle(); assert.equal(l.stats().made, 2); const before = d.made.length;
  const p = d.createRenderPipeline(ask(d, 'a\nb', 'c\nb') as any); assert.equal(d.made.length, before); assert.equal(p, await d.createRenderPipelineAsync(ask(d, 'a\nb', 'c\nb') as any));
  d.createRenderPipeline(ask(d, 'a\nb', 'c\nB') as any); d.createRenderPipeline(ask(d, 'a\nb', 'c\nb', { primitive: { topology: 'line-list' } }) as any); d.createRenderPipeline(ask(d, 'a\nb', 'c\nb', {}, [{ binding: 0, visibility: 1, buffer: {} }]) as any);
  assert.equal(d.made.length, before + 3); assert.deepEqual([l.stats().ready, l.stats().missed], [2, 3]);
});
test('one the driver is still at is waited for, not made twice; drawing in the frame never waits', async () => {
  const d = card(true), l = new ShaderList(d); l.open(recorded()); const n = d.made.length, got = d.createRenderPipelineAsync(ask(d, 'a\nb', 'c\nb') as any); assert.equal(d.made.length, n);
  d.createRenderPipeline(ask(d, 'a\nb', 'c\nb') as any); assert.equal(d.made.length, n + 1); d.wait.forEach((w) => w()); assert.ok(await got); assert.equal(l.stats().joined, 1);
});
test('a list that does not fit is given up, and a broken entry falls back', async () => {
  const src = card(), rec = new ShaderList(src, true); for (let i = 0; i < 80; i++) src.createRenderPipeline(ask(src, 'old' + i, 'x') as any); src.createRenderPipeline(ask(src, 'broken', 'x') as any);
  const f = packShaderList('g', 'high', rec.asked), d = card(true), l = new ShaderList(d); l.open(f); for (let i = 0; i < 24; i++) d.createRenderPipeline(ask(d, 'new' + i, 'x') as any); assert.ok(l.stats().givenUp); d.wait.splice(0).forEach((w) => w()); await settle(); assert.ok(l.done);
  const e = card(), m = new ShaderList(e); m.open({ ...f, pipelines: f.pipelines.slice(-1) }); await settle(); assert.equal(m.stats().failed, 1); e.createRenderPipeline(ask(e, 'broken', 'x') as any); assert.equal(e.made.at(-1)[0], 'now');
});
test('a shader is the same shader whatever number three gave its buffers', () => {
  const w = (a: number, b: number) => `struct NodeBuffer_${a}Struct { v : f32 }\nvar<uniform> NodeBuffer_${a} : NodeBuffer_${a}Struct;\nvar<uniform> NodeBuffer_${b} : NodeBuffer_${b}Struct;\nlet x = textureSample( t_2 );`;
  assert.equal(plainNames(w(3027, 30)), plainNames(w(9, 3027))); assert.match(plainNames(w(1, 2)), /NodeBuffer_n0 : NodeBuffer_n0Struct;[^]*NodeBuffer_n1 : NodeBuffer_n1Struct;[^]*t_2/); assert.notEqual(plainNames(w(1, 2)), plainNames(w(1, 1)));
});

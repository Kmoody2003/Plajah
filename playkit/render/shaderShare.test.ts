import test from 'node:test';
import assert from 'node:assert/strict';
import { MeshStandardMaterial, MeshPhysicalMaterial, DoubleSide } from 'three';
import { installShaderShare, sharedShaderKey } from './shaderShare';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** three's own way of making the key (RenderObject.getMaterialCacheKey), enough of it */
const ro = (material: any): any => ({
  material,
  getMaterialCacheKey() {
    const keys = Object.keys(this.material); for (let p = Object.getPrototypeOf(this.material); p; p = Object.getPrototypeOf(p)) for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) if (typeof (d as any).get === 'function') keys.push(k);
    let s = this.material.customProgramCacheKey();
    for (const k of keys) { if (/^(is[A-Z]|_)|^(visible|version|uuid|name|opacity|userData)$/.test(k)) continue; const v = this.material[k]; s += (typeof v === 'number' ? (v ? 1 : 0) : v && typeof v === 'object' ? '{}' : String(v)) + ','; }
    return s;
  },
  getCacheKey() { return this.getMaterialCacheKey() + '|7'; },
  get initialCacheKey() { return this.getCacheKey(); },
});

test('materials that differ in numbers read at run time share a shader; what reaches the shader keeps them apart', () => {
  const key = (o: object, M: any = MeshStandardMaterial): unknown => sharedShaderKey(ro(new M(o)));
  const chrome = { metalness: 1, roughness: 0 }, rubber = { metalness: 0, roughness: 0.9, emissiveIntensity: 0, polygonOffset: true, polygonOffsetFactor: -1 };
  assert.notEqual(ro(new MeshStandardMaterial(chrome)).getCacheKey(), ro(new MeshStandardMaterial(rubber)).getCacheKey());      // as three has it
  assert.equal(key(chrome), key(rubber));
  for (const o of [{ side: DoubleSide }, { transparent: true }, { alphaTest: 0.5 }, { vertexColors: true }, { flatShading: true }]) assert.notEqual(key(o), key({}), JSON.stringify(o));
  assert.notEqual(key({ clearcoat: 1 }, MeshPhysicalMaterial), key({ clearcoat: 0 }, MeshPhysicalMaterial));
  assert.notEqual(key({ transmission: 1 }, MeshPhysicalMaterial), key({}, MeshPhysicalMaterial));
});

test('the material itself is left alone, node materials keep their own key, and a key is remembered', () => {
  const m = new MeshStandardMaterial({ metalness: 0.4 }), nodes: any = { getForRenderCacheKey: (r: any) => r.initialCacheKey }, api = installShaderShare({ _nodes: nodes })!;
  const a = ro(m), k = nodes.getForRenderCacheKey(a);
  assert.equal(m.metalness, 0.4);
  m.transparent = true; assert.equal(nodes.getForRenderCacheKey(a), k);                    // three lets go of it under the key it took it by
  const n = ro(Object.assign(new MeshStandardMaterial(), { isNodeMaterial: true, metalness: 0 })); assert.equal(nodes.getForRenderCacheKey(n), n.initialCacheKey);
  api.on = false; const b = ro(new MeshStandardMaterial()); assert.equal(nodes.getForRenderCacheKey(b), b.initialCacheKey);
  assert.equal(installShaderShare({ _nodes: nodes }), api);
});

test('the same picture drawn deeper inside other passes shares its shaders; another format, the screen and shadow passes do not', () => {
  let made = 0; const byKey = new Map<string, any>();
  const contexts: any = { get: (rt: any = null, mrt: any = null, depth = 0) => { const k = [rt?.texture.format, rt?.samples, mrt?.id, depth].join(); if (!byKey.has(k)) byKey.set(k, { id: ++made }); return byKey.get(k); } };
  const nodes: any = { getForRenderCacheKey: (r: any) => r.initialCacheKey }; installShaderShare({ _nodes: nodes, _renderContexts: contexts });
  const target = (format: number): any => { const t = { format, type: 1, colorSpace: '', name: 'a' }; return { texture: t, textures: [t], samples: 0, depthBuffer: true, stencilBuffer: false }; };
  const draw = (m: any, c: any): unknown => { const r = ro(m); r.context = c; const g = r.getCacheKey; r.getCacheKey = function () { return g.call(this) + '|' + this.context.id; }; return nodes.getForRenderCacheKey(r); };
  const m = new MeshStandardMaterial(), n = Object.assign(new MeshStandardMaterial(), { isNodeMaterial: true }), mrt = { id: 5 };
  const shallow = contexts.get(target(10), mrt, 1), deep = contexts.get(target(10), mrt, 4), other = contexts.get(target(11), mrt, 4);
  assert.notEqual(shallow.id, deep.id);
  assert.equal(draw(m, shallow), draw(m, deep)); assert.equal(draw(n, shallow), draw(n, deep)); assert.notEqual(draw(m, deep), draw(m, other));
  assert.notEqual(draw(m, contexts.get(null, null, 1)), draw(m, contexts.get(null, null, 4)));
  const shadow = Object.assign(new MeshStandardMaterial(), { isNodeMaterial: true, name: 'ShadowMaterial' }); assert.notEqual(draw(shadow, shallow), draw(shadow, deep));
});

// ?neonfoliage=1 / ?impostorRing=1 wiring in EzTreeField (no GPU: geometry routing, GLSL patch targets, WGSL node builds).
// Run: node node_modules/tsx/dist/cli.mjs --test games/apex/tests/neonFoliage.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
const ctx2d: any = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' || k === 'createImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
const fakeEl = () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} });
(globalThis as any).document ??= { createElement: fakeEl, createElementNS: fakeEl };
(globalThis as any).location ??= { search: '' };
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import * as T from 'three/webgpu';
import { uniform } from 'three/tsl';
import { fetchHeroes } from '../src/foliage/heroTrees';
import { createNeonHeroMaterials } from '../src/foliage/neonMaterials';
import { createImpostorRingNodeMaterial } from '../src/foliage/impostorRing';
import { ringVariantId, setImpostorRingAssets } from '../src/foliage/impostorRingField';
import { cardLodUniforms } from '../src/trees';
import type { FoliageManifest } from '../src/foliage/types';

const base = 'games/apex/src/foliage/generated/';
const manifest: FoliageManifest = JSON.parse(readFileSync(base + 'foliage-manifest.json', 'utf8'));
const load = async (name: string) => Uint8Array.from(readFileSync(base + name)).buffer;
const setSearch = (s: string) => { (globalThis as any).location.search = s; };

function wgsl(mesh: THREE.Mesh) {
  const canvas = { width: 256, height: 256, style: {}, addEventListener() {}, getContext() { return null; } };
  const renderer = new T.WebGPURenderer({ canvas: canvas as unknown as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  const builder: any = (renderer.backend as any).createNodeBuilder(mesh, renderer);
  builder.scene = new T.Scene();
  builder.camera = new T.PerspectiveCamera();
  builder.lightsNode = renderer.lighting.createNode([new T.DirectionalLight()]);
  Object.assign(builder, { getUniformBufferLimit: () => 65536 });
  builder.build();
  for (const src of [builder.vertexShader!, builder.fragmentShader!]) assert.doesNotMatch(src, /\b(?:NaN|undefined|Infinity)\b/);
  return builder;
}

test('neon library: all four variants keyed to the EzTreeField seeds, Neon wind attributes kept in unit space', async () => {
  const lib = await fetchHeroes(manifest, load, true);
  assert.deepEqual([...lib.keys()].sort((a, b) => a - b), [107, 211, 409, 521]);
  for (const tree of lib.values()) {
    assert.ok(tree.neon && tree.id === tree.neon.id);
    for (const { bark, leaves } of tree.levels) for (const g of [bark, leaves]) {
      for (const k of ['aPivot', 'aWind', 'aLeafThick', 'aCrownAo']) assert.ok(g.getAttribute(k), k);
      const piv = g.getAttribute('aPivot').array as Float32Array;
      let maxY = 0;
      for (let i = 1; i < piv.length; i += 3) maxY = Math.max(maxY, piv[i]);
      assert.ok(maxY > 0.05 && maxY < 1.2, 'pivots normalized like the positions: ' + maxY);
    }
  }
  // default library is untouched: two heroes, Neon attributes stripped
  const def = await fetchHeroes(manifest, load);
  assert.deepEqual([...def.keys()].sort(), [107, 409]);
  for (const t of def.values()) { assert.equal(t.neon, undefined); assert.equal(t.levels[0].leaves.getAttribute('aWind'), undefined); }
});

test('neon WebGL materials patch every shader chunk they target', async () => {
  const v = manifest.variants.find((x) => x.id === 'deciduous_white_oak_b')!;
  const u = { uTime: { value: 0 }, uWind: { value: 0.3 }, uCam: { value: new THREE.Vector3() }, uFadeStart: { value: 200 }, uFadeEnd: { value: 226 } };
  const { bark, leaf } = createNeonHeroMaterials(v, u);
  for (const [m, markers] of [[bark, ['aPivot', 'transformed += nD / nSc', 'treeIgn', 'max(0.3, vCrownAo)']], [leaf, ['aPivot', 'transformed += nD / nSc', 'treeIgn', 'normal *= faceDirection', 'smoothstep(0.18, 0.96, vCrownAo)', 'roughnessFactor = max(0.62', 'uThickMap, vLeafUv']]] as const) {
    const sh = { uniforms: {} as Record<string, unknown>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    (m as THREE.MeshStandardMaterial).onBeforeCompile(sh as any, {} as any);
    const all = sh.vertexShader + sh.fragmentShader;
    for (const k of markers) assert.ok(all.includes(k), `${(m as THREE.Material).customProgramCacheKey()} lacks ${k}`);
    assert.equal(sh.uniforms.uFadeStart, u.uFadeStart);
  }
  assert.equal((leaf as THREE.MeshStandardMaterial).alphaTest, 0.38);
});

test('neon node materials compile to WGSL on an instanced hero level', async () => {
  const lib = await fetchHeroes(manifest, load, true);
  const tree = lib.get(107)!;
  const fU = { uCam: uniform(new THREE.Vector3()), uWet: uniform(0.4), uSunDir: uniform(new THREE.Vector3(0.3, 0.8, 0.2)), uSunCol: uniform(new THREE.Color(1, 0.95, 0.85)) };
  const mats = createNeonHeroMaterials(tree.neon!, {} as any, { uTime: uniform(0), uWind: uniform(0.4), uFadeStart: uniform(200), uFadeEnd: uniform(226), fU });
  for (const [geo, mat] of [[tree.levels[2].bark, mats.bark], [tree.levels[2].leaves, mats.leaf]] as const) {
    const mesh = new THREE.InstancedMesh(geo, mat, 2);
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    const b = wgsl(mesh);
    assert.match(b.vertexShader!, /aWind/);
    assert.ok((b.fragmentShader!.match(/textureSample/g)?.length ?? 0) >= 2);
  }
});

test('impostor ring node material with an outer hand-back still compiles', () => {
  const v = manifest.variants[0];
  const mat = createImpostorRingNodeMaterial(v, { albedo: new THREE.Texture(), normal: new THREE.Texture() }, { nodes: { uNearR: uniform(246), uFarR: uniform(626) } });
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.setAttribute('aPosScale', new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0, 1]), 4));
  geo.setAttribute('aYawTint', new THREE.InstancedBufferAttribute(new Float32Array([0.4, 1.0]), 2));
  wgsl(new THREE.InstancedMesh(geo, mat, 1));
});

test('ring variant choice follows the 3D hero seed, then species', () => {
  const all = () => true;
  assert.equal(ringVariantId(211, true, 0.1, all), 'conifer_douglas_fir_b');
  assert.equal(ringVariantId(313, true, 0.9, all), 'conifer_douglas_fir_b');
  assert.equal(ringVariantId(61, false, 0.2, all), 'deciduous_white_oak');
  assert.equal(ringVariantId(521, false, 0.2, (id) => id === 'deciduous_white_oak'), 'deciduous_white_oak');
  assert.equal(ringVariantId(107, true, 0.2, () => false), undefined);
});

test('flags: neon heroes draw with Neon materials; impostor ring covers envelope..outer and moves the cards out', async () => {
  (globalThis as any).Image ??= class { addEventListener() {} };
  const { EzTreeField } = await import('../src/ezforest');
  const lib = await fetchHeroes(manifest, load, true);
  const pts = [5, 40, 400, 520, 900].flatMap((x) => [[x, 0, 1, .5, 1], [x, 3, 0, .5, 1]]);
  const cam = new THREE.Vector3(0, 2, 0), view = new THREE.Vector3(1, 0, 0);

  setSearch('?neonfoliage=1&impostorRing=1');
  const tex = () => ({ albedo: new THREE.Texture(), normal: new THREE.Texture() });
  setImpostorRingAssets({ variants: new Map(manifest.variants.map((v) => [v.id, v])), maps: new Map(manifest.variants.map((v) => [v.id, tex()])) });
  const field = new EzTreeField(pts, () => 0, () => 1, true, undefined, undefined, lib);
  const keys = field.group.children.map((c) => ((c as THREE.Mesh).material as THREE.Material | undefined)?.customProgramCacheKey?.());
  assert.ok(keys.includes('apex-neon-ez-bark-v1') && keys.includes('apex-neon-ez-leaf-v1'));
  field.update(.5, cam, view, 1000);
  const ring = field.group.children.find((c) => c.name === 'neon-impostor-ring')!;
  assert.ok(ring, 'ring built synchronously from cached assets');
  const drawn = ring.children.reduce((n, m) => n + (m as THREE.InstancedMesh).count, 0);
  // x=400 and x=520 (both species) sit between the envelope and the 640 m ring; x=5/40 are 3D trees, x=900 stays card country
  assert.equal(drawn, 4);
  assert.equal(field.count, 4);
  assert.equal(cardLodUniforms.uNearR.value, 640 - 14, 'cards handed out to the ring radius');
  const used = ring.children.find((m) => (m as THREE.InstancedMesh).count > 0) as THREE.InstancedMesh;
  const w = used.geometry.getAttribute('aPosScale').getW(0);
  assert.ok(w > 0.4 && w < 2, 'impostor scale = planted height / baked height: ' + w);

  // a field without a ring (flags off) must pull the cards straight back to the 3D envelope: no tree may lose both
  setSearch('');
  const plain = new EzTreeField(pts, () => 0, () => 1, true, undefined, undefined, lib);
  plain.update(.5, cam, view, 1000);
  assert.ok(!plain.group.children.some((c) => c.name === 'neon-impostor-ring'));
  assert.ok(!plain.group.children.some((c) => ((c as THREE.Mesh).material as THREE.Material | undefined)?.customProgramCacheKey?.().startsWith('apex-neon')));
  assert.ok(cardLodUniforms.uNearR.value < 260, 'cards back at the envelope: ' + cardLodUniforms.uNearR.value);
});

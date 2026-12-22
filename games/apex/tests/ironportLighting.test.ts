import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three/webgpu';
import { uniform } from 'three/tsl';
import {
  createApexFacadeTslMaterial, createApexGlassTslMaterial, createApexUsRoadTslMaterial,
  createApexWorldTriplanarPbrMaterial, createApexTslSharedUniforms,
} from '../src/tsl/apexMaterialsTsl';
import { createDirectionalBounce, enhanceMaterialWithPlaykitGi } from '../../../playkit/render/liveLighting';
import { createPhotorealWebGPUArchMaterial, getArchWallTint, getPhotorealTexSpec, updatePhotorealWebGPUAtmosphere } from '../../../playkit/parts/photorealArchMaterials';

// Generate WGSL without requiring a GPU device. Device validation and timings still require a browser.
function shader(material: T.MeshStandardNodeMaterial) {
  const canvas = { width: 256, height: 256, style: {}, addEventListener() {}, getContext() { return null; } };
  const renderer = new T.WebGPURenderer({ canvas: canvas as unknown as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  const geometry = new T.BoxGeometry();
  geometry.setAttribute('cityHeight', new T.Float32BufferAttribute(new Float32Array(24), 1));
  geometry.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(72).fill(0.8), 3));
  const mesh = new T.Mesh(geometry, material);
  const builder = renderer.backend.createNodeBuilder(mesh, renderer);
  builder.scene = new T.Scene();
  builder.camera = new T.PerspectiveCamera();
  builder.lightsNode = renderer.lighting.createNode([new T.DirectionalLight()]);
  builder.build();
  const source = builder.fragmentShader!;
  assert.match(source, /@fragment/);
  assert.doesNotMatch(source, /\b(?:NaN|undefined|Infinity)\b/);
  return source;
}

const shared = createApexTslSharedUniforms();
const gi = {
  directional: createDirectionalBounce(), uGiUpper: uniform(new T.Color()), uGiLower: uniform(new T.Color()),
  uGiInteriorMix: uniform(0), uDetailStrength: uniform(1),
};
for (const lean of [true, false]) {
  test('Ironport facade, glass and industrial shaders generate WGSL, lean=' + lean, () => {
    const maps = { map: new T.Texture(), normalMap: new T.Texture(),
      ormMap: new T.Texture(), heightMap: lean ? null : new T.Texture() };
    for (const isHero of [true, false]) {
      const facade = createApexFacadeTslMaterial({ ...maps, isHero, shared, gi, leanGi: lean,
        cityHeight: true, vertexColors: true, worldTileM: isHero ? undefined : 1.2 });
      shader(facade);
      const streamed = new T.Texture();
      facade.userData.__setStreamedAlbedo(streamed);
      assert.equal(facade.map, streamed);
    }
    shader(createApexUsRoadTslMaterial({ map: maps.map, shared, gi, leanMobile: lean }));
    shader(createApexGlassTslMaterial({ cityHeight: true, shared, gi, leanMobile: lean }));
    shader(createApexWorldTriplanarPbrMaterial({ ...maps, shared, gi, canyonAo: true, leanMobile: lean }));
  });
}

test('directional bounce remains opt-in without extra texture reads', () => {
  const compile = (directionalBounce: boolean) => {
    const mat = new T.MeshStandardNodeMaterial();
    enhanceMaterialWithPlaykitGi(mat, gi, { directionalBounce, detailStrength: 0 });
    return shader(mat);
  };
  const base = compile(false), enhanced = compile(true);
  assert.ok(enhanced.length > base.length);
  assert.equal(enhanced.match(/textureSample/g)?.length ?? 0, base.match(/textureSample/g)?.length ?? 0);
});

test('photoreal Ironport tower materials (opaque, glass, stained) generate WGSL with TBN and weather', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }),
    createElement: () => ({ width: 1, height: 1, getContext: () => ({ fillStyle: '', fillRect() {} }) }),
  };
  try {
    updatePhotorealWebGPUAtmosphere(0.1, new T.DirectionalLight(0xffe0b0, 2.5), {
      wet: 0.75,
      overcast: 0.4,
      sunDir: new T.Vector3(0.4, 0.5, 0.7).normalize(),
      sunCol: new T.Color(1.0, 0.85, 0.65),
    });
    for (const matId of ['b_limestone', 'b_glass_blue', 'b_bronze', 'b_stained_glass']) {
      const src = shader(createPhotorealWebGPUArchMaterial(matId));
      assert.ok(src.length > 200, matId);
    }
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});

// three.js compiles one shader for materials with the same key and texture file, then updates its nodes for each object drawn.
test('tower materials that share a shader keep their own tint, scale and finish', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }),
    createElement: () => ({ width: 1, height: 1, getContext: () => ({ fillStyle: '', fillRect() {} }) }),
  };
  try {
    for (const [idA, idB] of [['b_glass_blue', 'b_glass_green'], ['b_limestone', 'b_granite']]) {
      const a = createPhotorealWebGPUArchMaterial(idA), b = createPhotorealWebGPUArchMaterial(idB);
      const specA = getPhotorealTexSpec(idA), specB = getPhotorealTexSpec(idB);
      assert.notEqual(specA.tint, specB.tint);
      assert.equal(a.customProgramCacheKey() === b.customProgramCacheKey(), specA.file === specB.file, 'one shader per texture file');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const refs = new Map<string, any>();
      for (const root of [a.colorNode, a.normalNode, a.roughnessNode, a.metalnessNode, a.emissiveNode]) root!.traverse((n) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = n as any; if (r.isMaterialReferenceNode && r.property) refs.set(r.property, r);
      });
      for (const name of ['pjInvTile', 'color', 'normalScale', 'pjPhys']) assert.ok(refs.has(name), `${idA} reads ${name}`);
      for (const [name, node] of refs) {
        assert.ok(node.updateReference({ material: a }) === a, name);
        assert.ok(node.updateReference({ material: b }) === b, `${name} comes from the material being drawn`);   // not equal(): a failure would print both materials
        assert.ok(node.updateReference({ material: new T.NodeMaterial() }) === a, `${name} in the shadow pass`);
      }
    }
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});

test('tower rooms, panes and courses use the wall normal, not the bumped one', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }),
    createElement: () => ({ width: 1, height: 1, getContext: () => ({ fillStyle: '', fillRect() {} }) }),
  };
  try {
    for (const id of ['b_glass_blue', 'b_limestone']) {
      const m = createPhotorealWebGPUArchMaterial(id), src = shader(m);
      assert.match(src, /normalWorldGeometry/, id);
      assert.doesNotMatch(src, /\bnormalWorld\b/, id);
    }
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});

test('tower walls reflect a believable share of light, and night uplights keep their level', () => {
  const luma = (c: T.Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  // the granite photo is a neutral 14% grey, so its tint must bring it into the real 20-30% range
  const granite = luma(getArchWallTint('b_granite').tint) * 0.1425;
  assert.ok(granite > 0.2 && granite < 0.3, `granite ${granite}`);
  for (const id of ['b_brick_buff', 'b_terracotta', 'b_gold_trim', 'b_limestone']) {
    const { gain } = getArchWallTint(id);
    assert.ok(gain > 1 && gain < 12, `${id} ${gain}`);
  }
  assert.equal(getArchWallTint('b_marble').gain, 1);
  assert.equal(getArchWallTint('b_glass_blue').gain, 1);
});

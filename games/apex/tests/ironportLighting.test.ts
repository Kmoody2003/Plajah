import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as T from 'three/webgpu';
import { uniform } from 'three/tsl';
import {
  createApexFacadeTslMaterial, createApexGlassTslMaterial, createApexUsRoadTslMaterial,
  createApexWorldTriplanarPbrMaterial, createApexTslSharedUniforms,
} from '../src/tsl/apexMaterialsTsl';
import { createDirectionalBounce, enhanceMaterialWithPlaykitGi } from '../../../playkit/render/liveLighting';
import { createPhotorealWebGPUArchMaterial, getArchWallTint, getPhotorealTexSpec, getWallSet, getSharedWall, WALL_SETS, updatePhotorealWebGPUAtmosphere } from '../../../playkit/parts/photorealArchMaterials';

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
    for (const [idA, idB] of [['b_glass_blue', 'b_glass_green'], ['b_slate', 'b_roof'], ['b_limestone', 'b_sandstone'], ['b_limestone', 'b_granite']]) {
      const a = createPhotorealWebGPUArchMaterial(idA), b = createPhotorealWebGPUArchMaterial(idB);
      const specA = getPhotorealTexSpec(idA), specB = getPhotorealTexSpec(idB);
      assert.notEqual(specA.tint, specB.tint);
      assert.equal(a.customProgramCacheKey() === b.customProgramCacheKey(), (getWallSet(idA)?.key ?? specA.file) === (getWallSet(idB)?.key ?? specB.file), 'one shader per picture set');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const refs = new Map<string, any>();
      for (const root of [a.colorNode, a.normalNode, a.roughnessNode, a.metalnessNode, a.emissiveNode]) root!.traverse((n) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = n as any; if (r.isMaterialReferenceNode && r.property) refs.set(r.property, r);
      });
      for (const name of getWallSet(idA) ? ['color', 'pjPhys'] : ['pjInvTile', 'color', 'normalScale', 'pjPhys']) assert.ok(refs.has(name), `${idA} reads ${name}`);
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

test('drawn walls: every picture ships, and each course pattern can swap units without a seam', () => {
    for (const [name, set] of Object.entries(WALL_SETS)) {
        for (const f of [set.a, set.n]) assert.ok(existsSync(new URL(`../../../public/games/apex/tex/wall/${f}.webp`, import.meta.url)), `${name}: ${f}.webp`);
        assert.equal(set.units[1] % 2, 0, `${name}: units are swapped by pairs of courses`);
    }
    for (const id of ['b_brick_red', 'b_limestone', 'b_granite', 'b_bronze', 'b_concrete']) {
        const w = getWallSet(id); assert.ok(w, id);
        const t = getArchWallTint(id, w.set).tint, lum = 0.2126 * t.r * w.set.mean[0] + 0.7152 * t.g * w.set.mean[1] + 0.0722 * t.b * w.set.mean[2];
        assert.ok(lum > 0.08 && lum < 0.6, `${id} reflects ${lum.toFixed(3)}`);
    }
    assert.equal(getWallSet('b_glass'), null);
});

test('drawn walls build valid shaders on towers and on the older buildings', () => {
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
        createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v: string) {} }),
        createElement: () => ({ width: 1, height: 1, getContext: () => ({ fillStyle: '', fillRect() {} }) }),
    };
    try {
        for (const id of ['b_brick_red', 'b_concrete', 'b_bronze']) assert.match(shader(createPhotorealWebGPUArchMaterial(id) as unknown as T.NodeMaterial), /textureSampleGrad/, id);
        assert.match(shader(createPhotorealWebGPUArchMaterial('street_hedge') as unknown as T.NodeMaterial), /textureSampleGrad/);
        const lobby = createPhotorealWebGPUArchMaterial('street_lobby'), glass = createPhotorealWebGPUArchMaterial('b_glass');
        assert.ok(shader(lobby as unknown as T.NodeMaterial)); assert.notEqual(lobby.customProgramCacheKey(), glass.customProgramCacheKey(), 'a lobby is one storey from its own floor: not the towers\' glass shader');
        const wall = getSharedWall('red-brick', 2048);
        assert.ok(wall);
        assert.equal(getSharedWall('white-marble', 2048), null);
        for (const leanGi of [true, false]) {
            const src = shader(createApexFacadeTslMaterial({ map: new T.Texture(), normalMap: new T.Texture(), ormMap: new T.Texture(), wall, worldTileM: 0.9, cityHeight: true, vertexColors: true, shared, gi, leanGi }));
            assert.match(src, /textureSampleGrad/);
        }
    } finally {
        (globalThis as { document?: unknown }).document = prevDoc;
    }
});

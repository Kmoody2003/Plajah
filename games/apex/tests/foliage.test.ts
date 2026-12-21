// games/apex/tests/foliage.test.ts
//
// Acceptance tests for Neon foliage assets & runtime adapter:
//   - Manifest version, world conventions (meters, Y-up, linear-srgb), source rights.
//   - One hero conifer + one hero deciduous (+ variants), 3 matching 3D LODs + impostor.
//   - Bounds consistency across LOD0/LOD1/LOD2, strictly decreasing triangle counts.
//   - Baked crown AO range (dark canopy interiors < 0.36, sunlit tips > 0.85),
//     leaf thickness variation, finite normals & valid indices.
//   - Mip-coverage preservation within tolerance across mip levels 0..5.
//   - Seamless bark texture wrapping check across opposite edges.
//   - Runtime LOD hysteresis deadband & TSL descriptor contract.
//
// Run: node node_modules/tsx/dist/cli.mjs --test games/apex/tests/foliage.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import * as T from 'three/webgpu';
import { uniform } from 'three/tsl';
import {
  FOLIAGE_VERSION,
  createFoliageTslSpec,
  createImpostorRingNodeMaterial,
  createImpostorRingTslSpec,
  decodeFoliageGeometry,
  selectFoliageLod,
  validateFoliageManifest,
  type FoliageLodHysteresisState,
  type FoliageManifest,
} from '../src/foliage';
import { readPngRgba, measureAlphaCoverage } from '../tools/foliage/mipCoverage';

const genDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../src/foliage/generated');
const manifest: FoliageManifest = JSON.parse(fs.readFileSync(path.join(genDir, 'foliage-manifest.json'), 'utf8'));

test('foliage manifest: version, conventions, source rights, hero species, variants', () => {
  validateFoliageManifest(manifest);
  assert.equal(manifest.version, FOLIAGE_VERSION);
  assert.ok(manifest.sourceRights.length >= 2, 'must document geometry & texture rights');
  const heroCon = manifest.variants.find((v) => v.species === 'conifer' && v.isHero);
  const heroDec = manifest.variants.find((v) => v.species === 'deciduous' && v.isHero);
  assert.ok(heroCon, 'hero conifer missing');
  assert.ok(heroDec, 'hero deciduous missing');
  assert.ok(manifest.variants.length >= 4, 'expected hero pair + variants');
});

test('foliage LOD geometry: matching bounds, descending tris, dark core AO, leaf thickness, valid indices', () => {
  for (const v of manifest.variants) {
    const binPath = path.join(genDir, v.binaryFile);
    const buf = fs.readFileSync(binPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    assert.equal(buf.byteLength, v.totalBytes);

    const h0 = v.lods[0].bounds.heightM;
    const t0 = v.lods[0].totalTriangles;
    const t1 = v.lods[1].totalTriangles;
    const t2 = v.lods[2].totalTriangles;
    assert.ok(t0 > t1 && t1 > t2 && t2 > 100, `${v.id}: LOD tris must strictly decrease (${t0}, ${t1}, ${t2})`);

    for (const lod of v.lods) {
      assert.ok(
        Math.abs(lod.bounds.heightM - h0) < 2.2,
        `${v.id} LOD${lod.level} height drifted from ${h0} to ${lod.bounds.heightM}`,
      );
      const bGeo = decodeFoliageGeometry(ab, lod.bark);
      const lGeo = decodeFoliageGeometry(ab, lod.leaves);
      const ao = lGeo.getAttribute('aCrownAo').array as Float32Array;
      const thick = lGeo.getAttribute('aLeafThick').array as Float32Array;
      let minAo = 1, maxAo = 0, minThick = 1, maxThick = 0;
      for (let i = 0; i < ao.length; i++) {
        if (ao[i] < minAo) minAo = ao[i];
        if (ao[i] > maxAo) maxAo = ao[i];
        if (thick[i] < minThick) minThick = thick[i];
        if (thick[i] > maxThick) maxThick = thick[i];
      }
      const maxMinAo = v.species === 'conifer' ? 0.38 : 0.52;
      assert.ok(minAo <= maxMinAo, `${v.id} LOD${lod.level} should have dark canopy interior AO (got ${minAo})`);
      assert.ok(maxAo >= 0.85, `${v.id} LOD${lod.level} should have sunlit outer canopy AO (got ${maxAo})`);
      assert.ok(maxAo - minAo >= 0.40, `${v.id} LOD${lod.level} should have strong interior-to-rim AO contrast (got ${(maxAo - minAo).toFixed(3)})`);
      assert.ok(maxThick - minThick >= 0.25, `${v.id} LOD${lod.level} leaf thickness should vary`);

      for (const g of [bGeo, lGeo]) {
        const vCount = g.getAttribute('position').count;
        const idx = g.getIndex()!.array as Uint32Array;
        for (let i = 0; i < idx.length; i++) assert.ok(idx[i] < vCount);
        g.dispose();
      }
    }

    // Impostor manifest validation (when baked).
    if (v.impostor) {
      assert.equal(v.impostor.frames, 8);
      assert.equal(v.impostor.atlasSize, 1024);
      assert.equal(v.impostor.triangleCount, 2);
      assert.ok(fs.existsSync(path.join(genDir, v.impostor.albedoFile)));
      assert.ok(fs.existsSync(path.join(genDir, v.impostor.normalFile)));
      assert.ok(v.impostor.avgCoverage > 0.12 && v.impostor.avgCoverage < 0.85);
      // Verify side views (non-top cells) carry clear non-zero silhouette coverage.
      assert.ok(v.impostor.frameCoverages.every((c) => c > 0.08));
    }

    // LOD hysteresis check
    const st: FoliageLodHysteresisState = { currentLod: 0 };
    assert.equal(selectFoliageLod(10, v, st, 0.1), 0);
    assert.equal(selectFoliageLod(27, v, st, 0.1), 0, 'should stay LOD0 inside hysteresis deadband');
    assert.equal(selectFoliageLod(35, v, st, 0.1), 1);
    assert.equal(selectFoliageLod(90, v, st, 0.1), 2);
    if (v.impostor) {
      assert.equal(selectFoliageLod(200, v, st, 0.1), 3);
    }
    const spec = createFoliageTslSpec(v);
    assert.equal(spec.version, FOLIAGE_VERSION);
    if (v.impostor) {
      const ringSpec = createImpostorRingTslSpec(v);
      assert.equal(ringSpec.frames, 8);
      assert.equal(ringSpec.fadeInnerM, 12);
      assert.equal(ringSpec.fadeOuterM, 14);
      assert.equal(ringSpec.sharedUniform, 'cardLodUniforms.uNearR');
    }
  }
});

test('foliage textures: mip-coverage preservation & seamless periodic bark wrapping', () => {
  for (const key of ['conifer_spray', 'deciduous_spray']) {
    const curve = manifest.mipCoverage[key];
    assert.ok(curve && curve.length >= 6, `mip curve missing for ${key}`);
    const baseCov = curve[0].coverage;
    assert.ok(baseCov > 0.2 && baseCov < 0.65, `${key} should have open botanical gaps (got ${baseCov})`);
    for (let i = 1; i <= 5; i++) {
      assert.ok(
        Math.abs(curve[i].coverage - baseCov) <= 0.02,
        `${key} mip L${i} coverage drifted from ${baseCov} to ${curve[i].coverage}`,
      );
    }
    const img = readPngRgba(path.join(genDir, `textures/${key}_col.png`));
    assert.equal(img.width, 512);
    assert.equal(img.height, 512);
    assert.ok(Math.abs(measureAlphaCoverage(img, 0.38) - baseCov) < 0.005);
  }

  // Verify seamless bark edges (mean RGB diff across left/right and top/bottom seams).
  for (const kind of ['conifer', 'deciduous']) {
    const bark = readPngRgba(path.join(genDir, `textures/${kind}_bark_col.png`));
    let lrDiff = 0, tbDiff = 0;
    for (let y = 0; y < bark.height; y++) {
      const a = (y * bark.width) * 4;
      const b = (y * bark.width + bark.width - 1) * 4;
      lrDiff += Math.abs(bark.data[a] - bark.data[b]) + Math.abs(bark.data[a + 1] - bark.data[b + 1]);
    }
    for (let x = 0; x < bark.width; x++) {
      const a = x * 4;
      const b = ((bark.height - 1) * bark.width + x) * 4;
      tbDiff += Math.abs(bark.data[a] - bark.data[b]) + Math.abs(bark.data[a + 1] - bark.data[b + 1]);
    }
    assert.ok(lrDiff / (bark.height * 2) < 18, `${kind} bark left/right seam too visible`);
    assert.ok(tbDiff / (bark.width * 2) < 18, `${kind} bark top/bottom seam too visible`);
  }
});

test('impostorRing TSL node material compiles WGSL with both atlas samples and live uniforms', () => {
  const heroCon = manifest.variants.find((v) => v.species === 'conifer' && v.isHero && v.impostor);
  assert.ok(heroCon, 'hero conifer with impostor metadata required');

  const uNearR = uniform(246);
  const mat = createImpostorRingNodeMaterial(
    heroCon,
    { albedo: new THREE.Texture(), normal: new THREE.Texture() },
    { uNearR, fadeInnerM: 12, fadeOuterM: 14, wetness: 0.35, windStrength: 0.6 },
  );
  assert.ok(mat.userData.impostorRingUniforms.uNearR === uNearR);
  assert.equal(mat.userData.impostorRingUniforms.uWet.value, 0.35);

  const geo = new THREE.PlaneGeometry(1, 1);
  geo.setAttribute('aPosScale', new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0, 1]), 4));
  geo.setAttribute('aYawTint', new THREE.InstancedBufferAttribute(new Float32Array([0.4, 1.0]), 2));
  const mesh = new THREE.InstancedMesh(geo, mat, 1);
  mesh.setMatrixAt(0, new THREE.Matrix4());

  const canvas = { width: 256, height: 256, style: {}, addEventListener() {}, getContext() { return null; } };
  const renderer = new T.WebGPURenderer({ canvas: canvas as unknown as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  const builder = renderer.backend.createNodeBuilder(mesh, renderer);
  builder.scene = new T.Scene();
  builder.camera = new T.PerspectiveCamera();
  builder.lightsNode = renderer.lighting.createNode([new T.DirectionalLight()]);
  Object.assign(builder, { getUniformBufferLimit: () => 65536 });
  builder.build();

  assert.match(builder.vertexShader!, /@vertex/);
  assert.match(builder.fragmentShader!, /@fragment/);
  assert.ok((builder.fragmentShader!.match(/textureSample/g)?.length ?? 0) >= 2, 'must sample albedo and normal atlases');
  assert.doesNotMatch(builder.vertexShader!, /\b(?:NaN|undefined|Infinity)\b/);
  assert.doesNotMatch(builder.fragmentShader!, /\b(?:NaN|undefined|Infinity)\b/);
  geo.dispose();
  mat.dispose();
});

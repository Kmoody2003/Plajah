// games/apex/tests/atlasPageCache.test.ts
//
// Acceptance tests for VirtualAtlasRuntime built on playkit/world/renderBudget.ts TexturePages:
//   - Slot 0 permanently pinned with coarse fallback tile.
//   - Border-padded UV rect maps cleanly inside physical slot gutters.
//   - Fenced slot reuse blocks overwriting a slot still in flight on the GPU until fence retires.
//   - Truncated / rejected fetches roll back without corrupting slot 0 or resident tiles.
//   - O(1) pageTable uint16 updates stay synchronized with residency and eviction.
//
// Run: node node_modules/tsx/dist/cli.mjs --test games/apex/tests/atlasPageCache.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as T from 'three/webgpu';
import { uv } from 'three/tsl';
import {
  VIRTUAL_ATLAS_LOOKUP_WGSL,
  VirtualAtlasRuntime,
  buildSyntheticAtlasManifest,
} from '../../../playkit/world/strata/atlasPageCache';
import { VirtualAtlasGpuAdapter } from '../../../playkit/world/strata/atlasTextureAdapter';

test('virtual atlas: fallback slot 0, UV gutter mapping, fenced eviction, rollback on truncation', async () => {
  const manifest = buildSyntheticAtlasManifest(4, 1, 2, 8, 1); // 4 physical slots: slot 0 fallback + 3 detail slots
  const padded = 10;
  const pageBytes = padded * padded * 4;
  const uploads: { slotX: number; slotY: number; marker: number }[] = [];
  const runtime = new VirtualAtlasRuntime(
    manifest,
    {
      uploadSubRect: (slotX, slotY, w, h, rgba) => {
        assert.equal(w, padded);
        assert.equal(h, padded);
        uploads.push({ slotX, slotY, marker: rgba[0] });
      },
    },
    new Uint8Array(pageBytes).fill(255),
  );

  // Unloaded tile falls back to slot 0 cleanly inside gutter [1/20, 9/20].
  const fb = runtime.lookup('0:0:0');
  assert.equal(fb.slot, 0);
  assert.equal(fb.isFallback, true);
  assert.deepEqual(fb.uvRect, [1 / 20, 1 / 20, 9 / 20, 9 / 20]);

  const makeTile = (v: number) => async (_o: number, len: number) => new Uint8Array(len).fill(v);

  // Fill slots 1, 2, 3 on frame 1 (GPU fence still at 0).
  runtime.advanceFrame(0);
  assert.equal(await runtime.requestPage('0:0:0', new Set(), makeTile(11)), 'uploaded');
  assert.equal(await runtime.requestPage('0:1:0', new Set(), makeTile(22)), 'uploaded');
  assert.equal(await runtime.requestPage('0:2:0', new Set(), makeTile(33)), 'uploaded');
  assert.equal(runtime.lookup('0:0:0').slot, 1);
  assert.equal(runtime.lookup('0:1:0').slot, 2);
  assert.equal(runtime.lookup('0:2:0').slot, 3);
  assert.equal(runtime.pageTable[3], 1); // resident flag for tile (0,0)

  // Frame 2 with fence STILL 0: requesting tile 4 MUST be deferred because all victims were read on frame 1 > fence 0!
  runtime.advanceFrame(0);
  const deferred = await runtime.requestPage('0:3:0', new Set(), makeTile(44));
  assert.equal(deferred, 'deferred-fence');
  assert.ok(runtime.stats.fenceBlockedCount >= 1);
  assert.equal(runtime.lookup('0:3:0').isFallback, true);

  // Advance GPU fence past frame 1 -> eviction & reuse of oldest slot (1) now succeeds!
  runtime.advanceFrame(1);
  const uploaded = await runtime.requestPage('0:3:0', new Set(['0:1:0', '0:2:0']), makeTile(44));
  assert.equal(uploaded, 'uploaded');
  assert.equal(runtime.lookup('0:3:0').slot, 1);
  assert.equal(runtime.lookup('0:0:0').isFallback, true, 'evicted tile falls back to slot 0');
  assert.equal(runtime.pageTable[3], 0, 'evicted tile pageTable resident bit cleared');
  assert.equal(runtime.pageTable[3 * 4 + 3], 1, 'new tile pageTable resident bit set');

  // Advance GPU fence past frame 3 so slot 1 is eligible for reuse, then test truncated fetch rollback.
  runtime.advanceFrame(3);
  const bad = await runtime.requestPage('0:0:0', new Set(['0:1:0', '0:2:0']), async () => new Uint8Array(12));
  assert.equal(bad, 'rejected');
  assert.equal(runtime.lookup('0:3:0').slot, 1);
  assert.ok(VIRTUAL_ATLAS_LOOKUP_WGSL.includes('fn sampleVirtualAtlasUv'));
  assert.equal(uploads[0].slotX, 0);
  assert.equal(uploads[0].slotY, 0);
});

test('VirtualAtlasGpuAdapter: sub-rect uploads, RGBA8 page table sync, and WGSL compilation', async () => {
  const manifest = buildSyntheticAtlasManifest(2, 2, 2, 8, 1); // padded=10, atlas=20x20
  const padded = 10;
  const pageBytes = padded * padded * 4;
  const fb = new Uint8Array(pageBytes).fill(200);
  const adapter = new VirtualAtlasGpuAdapter(manifest, fb, { colorSpace: THREE.SRGBColorSpace });

  // Slot 0 fallback lives at (0..9, 0..9) inside the 20x20 physical atlas.
  assert.equal(adapter.atlasTex.image.width, 20);
  assert.equal(adapter.atlasData[0], 200);
  assert.equal(adapter.pageTableData[3], 0, 'unloaded virtual tile (0,0) points to fallback (alpha=0)');

  adapter.advanceFrame(0);
  const tileBytes = new Uint8Array(pageBytes).fill(77);
  const res = await adapter.requestPage('0:1:0', new Set(['0:1:0']), async () => tileBytes);
  assert.equal(res, 'uploaded');

  // Slot 1 is (slotX=1, slotY=0) => physical texel (10, 0).
  assert.equal(adapter.atlasData[(0 * 20 + 10) * 4], 77);
  // Virtual tile (1, 0) in page table => index 1*4 => R=1, G=0, B=0, A=255.
  assert.equal(adapter.pageTableData[4], 1);
  assert.equal(adapter.pageTableData[5], 0);
  assert.equal(adapter.pageTableData[7], 255);

  const mat = new T.MeshBasicNodeMaterial();
  mat.colorNode = adapter.sampleNode(uv());
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);

  const canvas = { width: 128, height: 128, style: {}, addEventListener() {}, getContext() { return null; } };
  const renderer = new T.WebGPURenderer({ canvas: canvas as unknown as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  const builder = renderer.backend.createNodeBuilder(mesh, renderer);
  builder.scene = new T.Scene();
  builder.camera = new T.PerspectiveCamera();
  builder.lightsNode = renderer.lighting.createNode([]);
  Object.assign(builder, { getUniformBufferLimit: () => 65536 });
  builder.build();

  assert.match(builder.fragmentShader!, /@fragment/);
  assert.match(builder.fragmentShader!, /textureLoad\(/, 'NearestFilter page table should compile to exact textureLoad');
  assert.match(builder.fragmentShader!, /textureSample\(/, 'LinearFilter physical atlas must compile to textureSample');
  assert.doesNotMatch(builder.fragmentShader!, /\b(?:NaN|undefined|Infinity)\b/);
  mesh.geometry.dispose();
  mat.dispose();
  adapter.dispose();
});

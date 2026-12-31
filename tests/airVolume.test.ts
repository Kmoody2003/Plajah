// Shared 3D Froxel Air Volume unit tests (Step 3 of docs/PLAYKIT_LIGHT_AND_CAMERA.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AIR_ACCUMULATE_WGSL,
  AIR_INJECT_WGSL,
  AIR_VOLUME_TIERS,
  airConfigForTier,
  airDepthToSliceT,
  airSliceTToDepth,
} from '../playkit/render/airVolume';
import { evaluateFogTransmittance, froxelSliceForDepth, FROXEL_TIER_CONFIGS, henyeyGreenstein } from '../playkit/render/froxelFog';

test('airDepthToSliceT and airSliceTToDepth round-trip exponentially with fine near resolution', () => {
  const near = 0.6, far = 185;
  assert.equal(airDepthToSliceT(0.1, near, far), 0);
  assert.equal(airDepthToSliceT(near, near, far), 0);
  assert.equal(airDepthToSliceT(far, near, far), 1);
  assert.equal(airDepthToSliceT(900, near, far), 1);

  for (const d of [0.8, 2.5, 10, 35, 90, 160]) {
    const t = airDepthToSliceT(d, near, far);
    const back = airSliceTToDepth(t, near, far);
    assert.ok(Math.abs(back - d) < 1e-6, `round-trip failed for ${d}m: got ${back}`);
  }
  // Half of all depth slices concentrate within the nearest ~10.5 m (headlights & streetlamp halos!)
  const midDepth = airSliceTToDepth(0.5, near, far);
  assert.ok(midDepth > 9 && midDepth < 12, `expected mid slice depth ~10.5m, got ${midDepth}`);
});

test('AIR_VOLUME_TIERS scale froxel budgets monotonically across low/medium/high/ultra', () => {
  const tiers = ['low', 'medium', 'high', 'ultra'] as const;
  let prev = 0;
  for (const t of tiers) {
    const c = airConfigForTier(t);
    const voxels = c.width * c.height * c.depth;
    assert.ok(voxels > prev, `${t} voxels (${voxels}) should exceed previous (${prev})`);
    assert.ok(c.near > 0 && c.far > c.near * 50);
    prev = voxels;
  }
  assert.ok(AIR_VOLUME_TIERS.high.width * AIR_VOLUME_TIERS.high.height * AIR_VOLUME_TIERS.high.depth <= 300_000);
});

test('AIR_INJECT_WGSL and AIR_ACCUMULATE_WGSL include sun shadows, cloud shade, night lamps, temporal reprojection, and Beer-Lambert accumulation', () => {
  assert.match(AIR_INJECT_WGSL, /@compute\s+@workgroup_size\(4,\s*4,\s*4\)\s*fn\s+inject/);
  assert.match(AIR_INJECT_WGSL, /fn\s+pkCloudShade\(/);
  assert.match(AIR_INJECT_WGSL, /fn\s+nightPattern\(/);
  assert.match(AIR_INJECT_WGSL, /fn\s+nightBounce\(/);
  assert.match(AIR_INJECT_WGSL, /textureSampleCompareLevel\(map,\s*shadowSamp/);
  assert.match(AIR_INJECT_WGSL, /textureSampleLevel\(prevScatter,\s*prevSamp/);
  assert.match(AIR_ACCUMULATE_WGSL, /@compute\s+@workgroup_size\(8,\s*8,\s*1\)\s*fn\s+accumulate/);
  assert.match(AIR_ACCUMULATE_WGSL, /exp\(-sigmaT \* thickness\)/);
});

test('froxelFog analytical helpers remain consistent with exponential slicing and forward Mie scatter', () => {
  const cfg = FROXEL_TIER_CONFIGS.high;
  assert.equal(froxelSliceForDepth(cfg.near, cfg), 0);
  assert.equal(froxelSliceForDepth(cfg.far, cfg), cfg.depthSlices - 1);
  assert.ok(henyeyGreenstein(0.95, 0.72) > henyeyGreenstein(-0.5, 0.72) * 20);
  const low = evaluateFogTransmittance(1, 50, 0.9, cfg);
  const high = evaluateFogTransmittance(80, 50, 0.9, cfg);
  assert.ok(low.transmittance < high.transmittance, 'ground-level air should be denser than 80m up');
});

// games/apex/tests/strata.test.ts
//
// Acceptance tests for Playkit Strata bounded mesh clusters (playkit/world/strata):
//   - Offline static tower build: parent, contiguous child range, material, bounds,
//     monotonic geometric error, aligned byte ranges, manifest JSON round-trip.
//   - Projected-pixel-error selection with hysteresis (no oscillation in deadband).
//   - Residency-gated refinement: parent remains resident until ALL selected children
//     are ready (zero holes, zero parent+child overlap).
//   - Bounded LRU memory eviction honors maxResidentBytes without evicting pinned cut.
//   - Device loss fallback returns valid coarse roots and recovers cleanly.
//   - CPU traversal vs WGSL-equivalent parallel kernel exact cut parity.
//
// Run: node node_modules/tsx/dist/cli.mjs --test games/apex/tests/strata.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STRATA_VERSION,
  STRATA_TRAVERSAL_WGSL,
  StrataResidencyCache,
  buildStaticTowerFixture,
  buildStrataAsset,
  compareCpuVsKernelParity,
  decodeStrataManifest,
  encodeStrataManifest,
  makeTestView,
  packStrataGpuBuffers,
  projectedErrorPx,
  readClusterGeometry,
  selectStrataCut,
  verifyCutCompleteness,
} from '../../../playkit/world/strata';

const towerParts = buildStaticTowerFixture(18);
const towerAsset = buildStrataAsset(towerParts, {
  name: 'apex-strata-tower-18f',
  maxTrisPerCluster: 128,
  branchFactor: 4,
});

test('strata tower asset: hierarchy, bounds, monotonic error, byte ranges, manifest', () => {
  assert.equal(towerAsset.version, STRATA_VERSION);
  assert.equal(towerAsset.units, 'meters');
  assert.equal(towerAsset.upAxis, 'Y');
  assert.equal(towerAsset.colorSpace, 'linear-srgb');
  assert.equal(towerAsset.materials.length, 4);
  assert.equal(towerAsset.rootIds.length, 4);
  assert.ok(towerAsset.materials.some((m) => m.name === 'concrete_spandrel'));
  assert.ok(towerAsset.clusters.length > 20, `expected >20 clusters, got ${towerAsset.clusters.length}`);
  assert.ok(towerAsset.totalBytes > 0 && towerAsset.totalBytes === towerAsset.binary.byteLength);

  // Manifest JSON round-trip preserves exact metadata without binary bloat.
  const manifestJson = JSON.stringify(encodeStrataManifest(towerAsset));
  const decoded = decodeStrataManifest(manifestJson);
  assert.equal(decoded.clusters.length, towerAsset.clusters.length);
  assert.deepEqual(decoded.rootIds, towerAsset.rootIds);

  let leafCount = 0;
  let internalCount = 0;
  let expectedOffset = 0;

  for (const c of towerAsset.clusters) {
    assert.equal(c.byteOffset, expectedOffset, `cluster ${c.id} must be packed contiguously`);
    assert.equal(c.byteLength % 4, 0, `cluster ${c.id} byteLength must be 4-byte aligned`);
    assert.ok(c.materialId >= 0 && c.materialId < towerAsset.materials.length);
    assert.ok(c.triangleCount > 0);
    expectedOffset += c.byteLength;

    // Direct byte-range decode round-trip.
    const geo = readClusterGeometry(towerAsset, c.id);
    assert.equal(geo.positions.length, c.vertexCount * 3);
    assert.equal(geo.normals.length, c.vertexCount * 3);
    assert.equal(geo.uvs.length, c.vertexCount * 2);
    assert.equal(geo.indices.length, c.indexCount);
    for (let i = 0; i < geo.indices.length; i++) {
      assert.ok(geo.indices[i] < c.vertexCount, `index out of range in cluster ${c.id}`);
    }

    if (c.childCount === 0) {
      leafCount++;
      assert.equal(c.error, 0, `leaf ${c.id} error must be 0`);
      assert.ok(c.triangleCount <= 128, `leaf ${c.id} exceeded maxTrisPerCluster`);
    } else {
      internalCount++;
      assert.ok(c.error > 0, `parent ${c.id} error must be > 0`);
      for (let k = 0; k < c.childCount; k++) {
        const ch = towerAsset.clusters[c.childStart + k];
        assert.ok(ch, `child ${c.childStart + k} missing`);
        assert.equal(ch.parent, c.id, `child ${ch.id} parent mismatch`);
        assert.equal(ch.materialId, c.materialId, `child ${ch.id} material mismatch`);
        assert.ok(c.error >= ch.error, `non-monotonic error at parent ${c.id} -> child ${ch.id}`);
        // Parent AABB encloses every child AABB.
        for (let axis = 0; axis < 3; axis++) {
          assert.ok(c.bounds.min[axis] <= ch.bounds.min[axis] + 1e-5);
          assert.ok(c.bounds.max[axis] >= ch.bounds.max[axis] - 1e-5);
        }
      }
    }
  }
  assert.equal(expectedOffset, towerAsset.totalBytes);
  assert.ok(leafCount > 10 && internalCount > 3);
  console.log(
    `[strata] tower: ${towerAsset.clusters.length} clusters (${leafCount} leaves, ${internalCount} internal), ` +
    `${(towerAsset.totalBytes / 1024).toFixed(1)} KiB binary, ` +
    `source tris=${towerParts.reduce((s, p) => s + p.indices.length / 3, 0)}`,
  );
});

test('strata selection: projected pixel error, hysteresis deadband, zero holes/overlaps', () => {
  const cache = new StrataResidencyCache(towerAsset, towerAsset.totalBytes * 2);
  for (const c of towerAsset.clusters) cache.markReady(c.id);

  // Very far camera collapses to coarse root clusters only.
  const farView = makeTestView([0, 40, 25000], 2.0, 1080, 55, 1.15);
  const farCut = selectStrataCut(towerAsset, cache, farView);
  assert.deepEqual(farCut.selectedIds.sort((a, b) => a - b), [...towerAsset.rootIds].sort((a, b) => a - b));
  assert.deepEqual(verifyCutCompleteness(towerAsset, farCut.selectedIds), { valid: true, holes: [], overlaps: [] });

  // Close camera refines deeply and strictly increases triangle count vs far view.
  const nearView = makeTestView([0, 36, 42], 1.5, 1080, 55, 1.15);
  const nearCut = selectStrataCut(towerAsset, cache, nearView);
  assert.ok(nearCut.totalTriangles > farCut.totalTriangles, 'near cut should render more detail than far cut');
  assert.deepEqual(verifyCutCompleteness(towerAsset, nearCut.selectedIds), { valid: true, holes: [], overlaps: [] });

  // Hysteresis deadband: pick one root cluster and evaluate exactly at threshold * 1.0 (inside [T/1.15, T*1.15]).
  const root0 = towerAsset.clusters[towerAsset.rootIds[0]];
  const refDistView = makeTestView([root0.bounds.sphere[0], root0.bounds.sphere[1], root0.bounds.sphere[2] + 300], 2.0);
  const exactErr = projectedErrorPx(root0, refDistView);
  const deadbandView = makeTestView(refDistView.cameraPos, exactErr, 1080, 55, 1.15);

  const notPrevRefined = selectStrataCut(towerAsset, cache, deadbandView, { prevRefinedIds: new Set() });
  assert.ok(notPrevRefined.selectedIds.includes(root0.id), 'should stay coarse when entering deadband from coarse state');

  const wasPrevRefined = selectStrataCut(towerAsset, cache, deadbandView, { prevRefinedIds: new Set([root0.id]) });
  assert.ok(!wasPrevRefined.selectedIds.includes(root0.id), 'should stay refined when entering deadband from refined state');
});

test('strata residency: parent stays resident until ALL selected children are ready', () => {
  const cache = new StrataResidencyCache(towerAsset, towerAsset.totalBytes * 2);
  cache.markRootsReady();

  const closeView = makeTestView([0, 40, 35], 1.0, 1080, 55, 1.15);
  const root0 = towerAsset.clusters[towerAsset.rootIds[0]];
  assert.ok(root0.childCount >= 2);

  // Cold start: only roots ready -> roots stay selected, children requested, zero holes.
  const cold = selectStrataCut(towerAsset, cache, closeView);
  assert.deepEqual(verifyCutCompleteness(towerAsset, cold.selectedIds), { valid: true, holes: [], overlaps: [] });
  assert.ok(cold.selectedIds.includes(root0.id));
  assert.ok(cold.requestedIds.length > 0);

  // Mark all children of root0 EXCEPT the last one ready -> root0 MUST remain resident!
  for (let k = 0; k < root0.childCount - 1; k++) {
    cache.markReady(root0.childStart + k);
  }
  const partial = selectStrataCut(towerAsset, cache, closeView);
  assert.ok(partial.selectedIds.includes(root0.id), 'root0 must stay resident while 1 child is missing');
  for (let k = 0; k < root0.childCount - 1; k++) {
    assert.ok(!partial.selectedIds.includes(root0.childStart + k), 'must not double-draw child with fallback parent');
  }
  assert.deepEqual(verifyCutCompleteness(towerAsset, partial.selectedIds), { valid: true, holes: [], overlaps: [] });

  // Now mark the final child ready -> root0 cleanly retires in favor of its children!
  cache.markReady(root0.childStart + root0.childCount - 1);
  const complete = selectStrataCut(towerAsset, cache, closeView);
  assert.ok(!complete.selectedIds.includes(root0.id), 'root0 should retire once all children are ready');
  for (let k = 0; k < root0.childCount; k++) {
    assert.ok(complete.selectedIds.includes(root0.childStart + k));
  }
  assert.deepEqual(verifyCutCompleteness(towerAsset, complete.selectedIds), { valid: true, holes: [], overlaps: [] });
});

test('strata memory budget & LRU eviction: never exceeds budget and never evicts pinned cut', () => {
  const rootBytes = towerAsset.rootIds.reduce((s, id) => s + towerAsset.clusters[id].byteLength, 0);
  // Budget fits roots plus ~45% of all clusters.
  const budget = Math.max(rootBytes + 1024, Math.floor(towerAsset.totalBytes * 0.45));
  const cache = new StrataResidencyCache(towerAsset, budget);
  for (const c of towerAsset.clusters) cache.markReady(c.id);

  const farView = makeTestView([0, 40, 20000], 2.0);
  const res = selectStrataCut(towerAsset, cache, farView);
  assert.ok(res.residentBytes <= budget, `resident ${res.residentBytes} exceeded budget ${budget}`);
  assert.equal(res.overBudget, false);
  for (const id of res.selectedIds) {
    assert.equal(cache.getState(id), 'ready', `active cluster ${id} must remain ready`);
  }
  assert.deepEqual(verifyCutCompleteness(towerAsset, res.selectedIds), { valid: true, holes: [], overlaps: [] });
});

test('strata device loss fallback and recovery', () => {
  const cache = new StrataResidencyCache(towerAsset, towerAsset.totalBytes * 2);
  for (const c of towerAsset.clusters) cache.markReady(c.id);

  cache.handleDeviceLoss();
  assert.equal(cache.deviceLost, true);
  assert.equal(cache.residentBytes, 0);

  const lostCut = selectStrataCut(towerAsset, cache, makeTestView([0, 35, 30], 1.0));
  assert.equal(lostCut.usedDeviceLossFallback, true);
  assert.deepEqual(lostCut.selectedIds.sort((a, b) => a - b), [...towerAsset.rootIds].sort((a, b) => a - b));
  assert.deepEqual(verifyCutCompleteness(towerAsset, lostCut.selectedIds), { valid: true, holes: [], overlaps: [] });

  cache.recoverDevice(true);
  assert.equal(cache.deviceLost, false);
  const recovered = selectStrataCut(towerAsset, cache, makeTestView([0, 35, 30], 1.0));
  assert.equal(recovered.usedDeviceLossFallback, false);
  assert.ok(recovered.requestedIds.length > 0, 'recovery should resume streaming finer children');
  assert.deepEqual(verifyCutCompleteness(towerAsset, recovered.selectedIds), { valid: true, holes: [], overlaps: [] });
});

test('strata CPU vs WGSL-equivalent compute kernel parity', () => {
  assert.ok(STRATA_TRAVERSAL_WGSL.includes('@compute @workgroup_size(64)'));
  const packed = packStrataGpuBuffers(towerAsset);
  assert.equal(packed.buffer.byteLength, towerAsset.clusters.length * 64);

  const cache = new StrataResidencyCache(towerAsset, towerAsset.totalBytes * 2);
  // Test full residency, partial residency, and cold roots across distances.
  cache.markRootsReady();
  const coldParity = compareCpuVsKernelParity(towerAsset, cache, makeTestView([0, 40, 45], 1.5));
  assert.equal(coldParity.exactMatch, true, 'cold parity mismatch');
  assert.equal(coldParity.measuredOnGpu, false);

  for (let i = 0; i < towerAsset.clusters.length; i += 2) cache.markReady(i);
  const partialParity = compareCpuVsKernelParity(towerAsset, cache, makeTestView([0, 40, 60], 1.5));
  assert.equal(partialParity.exactMatch, true, 'partial parity mismatch');

  for (const c of towerAsset.clusters) cache.markReady(c.id);
  const prevRefined = new Set(towerAsset.rootIds);
  const fullParity = compareCpuVsKernelParity(towerAsset, cache, makeTestView([0, 40, 55], 1.5), prevRefined);
  assert.equal(fullParity.exactMatch, true, 'full residency parity mismatch');
  assert.deepEqual(verifyCutCompleteness(towerAsset, fullParity.cpuIds), { valid: true, holes: [], overlaps: [] });
  console.log(
    `[strata] CPU vs WGSL-kernel parity OK (full cut=${fullParity.cpuIds.length} clusters, ` +
    `cpu=${fullParity.cpuMs.toFixed(3)}ms, refKernel=${fullParity.kernelMs.toFixed(3)}ms, measuredOnGpu=false)`,
  );

  // Frustum-culling parity: vertical plane clipping half the tower, and plane behind camera culling all.
  const halfCutView = {
    ...makeTestView([0, 40, 55], 1.5),
    frustumPlanes: [[1, 0, 0, 0] as const], // keep x >= 0
  };
  const halfParity = compareCpuVsKernelParity(towerAsset, cache, halfCutView, prevRefined);
  assert.equal(halfParity.exactMatch, true, 'frustum half-plane parity mismatch');
  assert.ok(halfParity.cpuIds.length > 0 && halfParity.cpuIds.length < fullParity.cpuIds.length);

  const behindView = {
    ...makeTestView([0, 40, 55], 1.5),
    frustumPlanes: [[0, 0, 1, -200] as const], // keep z >= 200 (tower at origin is culled!)
  };
  const behindParity = compareCpuVsKernelParity(towerAsset, cache, behindView);
  assert.equal(behindParity.exactMatch, true, 'frustum full-cull parity mismatch');
  assert.equal(behindParity.cpuIds.length, 0);
});

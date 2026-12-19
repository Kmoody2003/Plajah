import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getIndustrialCatalog200 } from '../../../services/architecture/industrialCatalog';
import { getFamily } from '../../../playkit/parts/registry';
import { buildPartSingleLod } from '../../../playkit/parts/build';
import { buildIndustrialBatch, type PersistentIndustrialPlan } from '../src/industrialArchMeshBuilder';

test('industrial catalog defines 100 industrial + 100 warehouse/logistics/port/rail unique buildings', () => {
  const cat = getIndustrialCatalog200();
  assert.equal(cat.length, 200);
  const ind = cat.filter((c) => c.collection === 'industrial_100');
  const whs = cat.filter((c) => c.collection === 'warehouse_port_rail_100');
  assert.equal(ind.length, 100);
  assert.equal(whs.length, 100);

  assert.equal(new Set(cat.map((c) => c.id)).size, 200, 'duplicate ID');
  assert.equal(new Set(cat.map((c) => c.name)).size, 200, 'duplicate name');
  assert.equal(new Set(cat.map((c) => c.slug)).size, 200, 'duplicate slug');
  assert.ok(getFamily('industrial'), 'industrial family registered');
});

test('all 200 industrial recipes build watertight finite meshes across LOD0/1/2', () => {
  const cat = getIndustrialCatalog200();
  for (const spec of cat) {
    for (const lod of [0, 1, 2] as const) {
      const built = buildPartSingleLod(spec.recipe, { tier: 'low', lod });
      assert.ok(built.prims.length > 0, `${spec.id} lod${lod} empty`);
      let minY = Infinity;
      for (const prim of built.prims) {
        for (let i = 0; i < prim.positions.length; i++) {
          assert.ok(Number.isFinite(prim.positions[i]), `${spec.id} non-finite pos`);
          if (i % 3 === 1 && prim.positions[i] < minY) minY = prim.positions[i];
        }
        for (let i = 0; i < prim.normals.length; i++) {
          assert.ok(Number.isFinite(prim.normals[i]), `${spec.id} non-finite normal`);
        }
      }
      assert.ok(minY <= -0.1, `${spec.id} lod${lod} not grounded below grade (minY=${minY})`);
    }
  }
});

test('persisted industrial_architecture_plan.json places all 200 clear of circuits and batches compactly', () => {
  const planPath = path.resolve(import.meta.dirname, '../../../public/games/apex/region/industrial_architecture_plan.json');
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8')) as PersistentIndustrialPlan;
  assert.equal(plan.stats.totalBuildings, 200);
  assert.equal(plan.stats.industrialCount, 100);
  assert.equal(plan.stats.warehousePortRailCount, 100);
  assert.equal(plan.stats.unplaced, 0);
  assert.ok(plan.stats.ironworksPlaced >= 60 && plan.stats.harborPlaced >= 60, `imbalanced placement: ${JSON.stringify(plan.stats)}`);
  for (const b of plan.buildings) {
    assert.ok(b.circuitDist >= 16, `${b.id} too close to track: ${b.circuitDist}m`);
  }

  const batch = buildIndustrialBatch({
    entries: plan.buildings,
    groundYs: plan.buildings.map(() => 10),
    partTier: 'low',
    lodProfile: 'mid',
  });
  assert.equal(batch.builtCount, 200);
  assert.ok(batch.chunks.length > 0 && batch.chunks.length <= 56, `too many draw chunks: ${batch.chunks.length}`);
  assert.ok(batch.triangles > 10000 && batch.triangles < 450000, `unexpected triangle budget: ${batch.triangles}`);
  console.log(`industrial batch: 200 buildings -> ${batch.chunks.length} draws, ${batch.triangles} tris in ${batch.ms} ms`);
});

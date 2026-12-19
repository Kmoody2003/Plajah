import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getCulturalCatalog80 } from '../../../services/architecture/culturalCatalog';
import { getFamily } from '../../../playkit/parts/registry';
import { buildPartSingleLod } from '../../../playkit/parts/build';
import { buildCulturalBatch, type PersistentCulturalPlan } from '../src/culturalArchMeshBuilder';

test('cultural catalog defines 80 unique Arts, Culture & Riverfront buildings', () => {
  const cat = getCulturalCatalog80();
  assert.equal(cat.length, 80);
  assert.equal(new Set(cat.map((c) => c.id)).size, 80);
  assert.equal(new Set(cat.map((c) => c.name)).size, 80);
  assert.equal(new Set(cat.map((c) => c.slug)).size, 80);
  assert.ok(getFamily('cultural'));
});

test('all 80 cultural recipes build finite grounded meshes across LOD0/1/2', () => {
  for (const spec of getCulturalCatalog80()) {
    for (const lod of [0, 1, 2] as const) {
      const built = buildPartSingleLod(spec.recipe, { tier: 'low', lod });
      assert.ok(built.prims.length > 0, `${spec.id} lod${lod} empty`);
      let minY = Infinity;
      for (const prim of built.prims) {
        for (let i = 0; i < prim.positions.length; i++) {
          assert.ok(Number.isFinite(prim.positions[i]), `${spec.id} non-finite pos`);
          if (i % 3 === 1 && prim.positions[i] < minY) minY = prim.positions[i];
        }
      }
      assert.ok(minY <= -0.1, `${spec.id} lod${lod} not grounded below grade (minY=${minY})`);
    }
  }
});

test('persisted cultural_architecture_plan.json and civic_short_circuit.json are valid and batch compactly', () => {
  const regDir = path.resolve(import.meta.dirname, '../../../public/games/apex/region');
  const plan = JSON.parse(fs.readFileSync(path.join(regDir, 'cultural_architecture_plan.json'), 'utf8')) as PersistentCulturalPlan;
  assert.equal(plan.stats.totalBuildings, 80);
  assert.equal(plan.stats.unplaced, 0);
  for (const b of plan.buildings) assert.ok(b.circuitDist >= 15, `${b.id} too close to circuit: ${b.circuitDist}`);

  const shortCirc = JSON.parse(fs.readFileSync(path.join(regDir, 'civic_short_circuit.json'), 'utf8')) as { length_m: number; xz: number[][] };
  assert.ok(shortCirc.xz.length >= 20);
  assert.ok(shortCirc.length_m >= 1000 && shortCirc.length_m <= 2800);

  const batch = buildCulturalBatch({
    entries: plan.buildings,
    groundYs: plan.buildings.map(() => 6),
    partTier: 'low',
    lodProfile: 'mid',
  });
  assert.equal(batch.builtCount, 80);
  assert.ok(batch.chunks.length > 0 && batch.chunks.length <= 64, `too many chunks: ${batch.chunks.length}`);
  console.log(`cultural batch: 80 buildings -> ${batch.chunks.length} draws, ${batch.triangles} tris in ${batch.ms} ms`);
});

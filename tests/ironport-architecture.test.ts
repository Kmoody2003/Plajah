// tests/ironport-architecture.test.ts
//
// End-to-end verification suite for Ironport's Plajah-built Architecture System:
//   - 100-Tower Plajah Showcase Library (watertight, unique signatures, subterranean caissons, CAD/BIM, IFC4, DXF, Argilla PolyMesh)
//   - Persistent Ironport City Plan (100 showcase + 240 persisted procedural + 4 Grand Circuit construction sites)
//   - Unified Ironport Metro Subway + NYC-Style Elevated ("El") Rail Network (>= 2 elevated crossings over Grand Circuit with >= 7.2m headroom & 0 pier encroachments)

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getIronportTowerCatalog325 } from '../services/architecture/ironportTowerCatalog';
import { deliberateTowerSite } from '../services/architecture/architectureCouncil';
import {
  buildAndValidateTower,
  exportTowerToBuildStudioProject,
  exportTowerToGlb,
  towerPartToArgillaPolyMesh,
} from '../services/argilla/archTowerModeler';
import {
  buildTowerCadBundle,
  exportTowerToDxf,
  exportTowerToIfc4,
} from '../services/cad/towerCadBuilder';
import { loadHeights, loadMap, loadGenRoads } from '../games/apex/tools/railData';
import { featuresToSim } from '../games/apex/src/sim/data';
import { layoutRail, TrainSim } from '../games/apex/src/sim/rail';
import { profileModeAt, profileY } from '../games/apex/src/sim/railProfile';
import { planRailStructures } from '../games/apex/src/structures/railStructures';

const ROOT = path.resolve(import.meta.dirname, '..');

test('325-Model Plajah Architectural Library: 300 Global/Deco/Gothic Towers + 25 Great Catholic Cathedrals with foundations, CAD/BIM & Argilla exports', () => {
  const catalog = getIronportTowerCatalog325();
  assert.equal(catalog.length, 325, 'Catalog must contain exactly 325 bespoke Plajah models');
  assert.equal(catalog.filter((t) => t.collection === 'detroit_nyc').length, 100, '100 Detroit x NYC towers');
  assert.equal(catalog.filter((t) => t.collection === 'singapore_china').length, 50, '50 Singapore & China glass/steel towers');
  assert.equal(catalog.filter((t) => t.collection === 'london_europe_deco').length, 50, '50 London, Europe & Art Deco towers');
  assert.equal(catalog.filter((t) => t.collection === 'deco_gothic_1920s_40s').length, 100, '100 1920s-1940s Art Deco & Gothic ornate stone towers');
  assert.equal(catalog.filter((t) => t.collection === 'catholic_cathedrals').length, 25, '25 Great Catholic Cathedrals');

  const names = new Set<string>();
  const visualSigs = new Set<string>();
  for (const t of catalog) {
    assert.ok(!names.has(t.name), `Duplicate tower name: ${t.name}`);
    names.add(t.name);
    const sig = t.signature.split('|').slice(1).join('|');
    assert.ok(!visualSigs.has(sig), `Duplicate tower signature: ${sig}`);
    visualSigs.add(sig);
    assert.ok(t.structural.passed, `${t.id} structural engineering check must pass`);
    assert.ok(t.structural.caissonCount >= 4, `${t.id} must have >= 4 bedrock caissons`);
    assert.ok(t.structural.basementLevels >= 1, `${t.id} must have >= 1 subterranean basement level`);
    assert.equal(t.floorPlan.interiorPhaseStatus, 'cad_blueprint_ready');
  }

  // Validate geometry + GLB + IFC4 + DXF + Argilla PolyMesh + Plajah Build Studio across all 5 collections, gargoyle towers & Catholic Cathedrals
  for (const idx of [0, 20, 60, 99, 100, 122, 150, 178, 200, 201, 220, 240, 260, 280, 299, 300, 308, 315, 320, 324]) {
    const t = catalog[idx];
    const res = buildAndValidateTower(t.recipe, 'low');
    assert.ok(res.report.ok, `${t.id} failed playkit/parts validation`);
    assert.ok(res.aboveGradeTris > 500 && res.aboveGradeTris < 25000, `${t.id} above-grade tris out of fast budget: ${res.aboveGradeTris}`);
    assert.ok(res.subterraneanTris > 100, `${t.id} missing subterranean geometry`);

    const poly = towerPartToArgillaPolyMesh(res.part, { lod: 0, includeSubterranean: true });
    assert.ok(poly.verts.length > 50 && poly.faces.length > 30, `${t.id} Argilla PolyMesh valid`);

    const { glb } = exportTowerToGlb(t.recipe, 'high');
    assert.ok(glb.byteLength > 1024, `${t.id} GLB export valid`);
    assert.equal(new TextDecoder().decode(glb.subarray(0, 4)), 'glTF', 'Valid GLB magic header');

    const cad = buildTowerCadBundle({ id: t.id, name: t.name, district: t.district, recipe: t.recipe, floorPlan: t.floorPlan });
    assert.ok(cad.summary.caissons >= 4 && cad.summary.walls >= 8);
    assert.ok(exportTowerToIfc4({ id: t.id, name: t.name, district: t.district, recipe: t.recipe, floorPlan: t.floorPlan }).includes('IFCBUILDING'));
    assert.ok(exportTowerToDxf({ id: t.id, name: t.name, district: t.district, recipe: t.recipe, floorPlan: t.floorPlan }).includes('EOF'));

    const buildProj = exportTowerToBuildStudioProject(t.name, t.recipe);
    assert.ok(buildProj.scene.shapes.length >= 4);
  }
});

test('Architecture Council & Urban Planner: zero-repetition deliberation across zoning districts', () => {
  const d1 = deliberateTowerSite({
    brief: { parcelId: 'TEST-A', district: 'B5-NYC', lotWidthM: 40, lotDepthM: 34, transitDistM: 120, circuitDistM: 35 },
    seed: 101,
  });
  const d2 = deliberateTowerSite({
    brief: { parcelId: 'TEST-B', district: 'B5-NYC', lotWidthM: 40, lotDepthM: 34, transitDistM: 120, circuitDistM: 35 },
    nearbyStyles: [String(d1.recipe.params.style)],
    nearbyCrowns: [String(d1.recipe.params.crown)],
    seed: 102,
  });
  assert.equal(d1.votes.length, 6, 'All 6 Architecture Council directors vote');
  assert.ok(d1.zoning.transitBonusApplied, 'Transit FAR bonus applied within 320m of Metro');
  assert.ok(d1.zoning.subwayKnockoutRecommended, 'Subway knock-out wall mandated near Metro');
  assert.notEqual(d1.recipe.params.style, d2.recipe.params.style, 'Council prevents adjacent style repetition');
  assert.notEqual(d1.recipe.params.crown, d2.recipe.params.crown, 'Council prevents adjacent crown repetition');
});

test('Persistent Ironport City Plan: 325 Plajah models (300 towers + 25 Catholic Cathedrals) + 125 persisted infill + 4 Grand Circuit construction sites', () => {
  const planPath = path.join(ROOT, 'public/games/apex/region/ironport_architecture_plan.json');
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  assert.equal(plan.persistent, true);
  assert.equal(plan.stats.showcaseTowers, 325);
  assert.equal(plan.stats.catholicCathedrals, 25);
  assert.equal(plan.stats.decoGothic1920s40s, 100);
  assert.equal(plan.stats.constructionSites, 4);
  assert.ok(plan.stats.totalUniqueTowers >= 440);
  const idxSet = new Set(plan.replacedCityIndices);
  assert.equal(idxSet.size, plan.replacedCityIndices.length, 'Zero duplicate replaced legacy city indices');
});

test('Unified Ironport Metro Subway & NYC-Style Elevated Rail: >= 2 elevated crossings over Grand Circuit with full clearance', () => {
  const ground = loadHeights();
  const userMap = loadMap();
  const genRoads = loadGenRoads();
  const region = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/games/apex/region/region.json'), 'utf8'));
  const gcPts: number[][] = region.circuits.ironport_grand_circuit.xz;

  const simData = featuresToSim(userMap, genRoads);
  const net = layoutRail(simData.rails, simData.stations, ground);
  const structs = planRailStructures(net);
  const sim = new TrainSim(net);

  const elLine = net.lines.find((l) => l.id === 'gen-rail-metro-el');
  assert.ok(elLine, 'Ironport Metro Line 2 (gen-rail-metro-el) present');
  assert.ok(elLine.profile.bridges.length >= 1, 'Line 2 has elevated viaduct span');
  assert.ok(elLine.profile.tunnels.length >= 1, 'Line 2 has underground downtown subway span');
  assert.ok(sim.trains.filter((t) => t.line === elLine.index).length >= 2, 'Active metro trains run on Line 2');

  const segInt = (a: number[], b: number[], c: number[], d: number[]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], ex = d[0] - c[0], ez = d[1] - c[1];
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-6) return null;
    const t = ((c[0] - a[0]) * ez - (c[1] - a[1]) * ex) / den;
    const u = ((c[0] - a[0]) * dz - (c[1] - a[1]) * dx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a[0] + dx * t, z: a[1] + dz * t, t } : null;
  };

  const P = elLine.profile;
  const elevatedCrossings: Array<{ s: number; clearance: number }> = [];
  for (let i = 0; i < P.pts.length - 1; i++) {
    for (let j = 0; j < gcPts.length - 1; j++) {
      const h = segInt(P.pts[i], P.pts[i + 1], gcPts[j], gcPts[j + 1]);
      if (!h) continue;
      const s = P.cum[i] + h.t * (P.cum[i + 1] - P.cum[i]);
      if (elevatedCrossings.some((x) => Math.abs(x.s - s) < 25)) continue;
      if (profileModeAt(P, s) === 'bridge') {
        const clearance = profileY(P, s) - ground(h.x, h.z);
        elevatedCrossings.push({ s, clearance });
      }
    }
  }

  assert.ok(elevatedCrossings.length >= 2, `Expected >= 2 elevated train crossings over Grand Circuit, got ${elevatedCrossings.length}`);
  for (const c of elevatedCrossings) {
    assert.ok(c.clearance >= 7.2, `Overpass vertical clearance must be >= 7.2m, got ${c.clearance.toFixed(2)}m`);
  }

  // Zero viaduct piers encroaching on the Grand Circuit carriageway (< 6.0m from centerline)
  for (const pier of structs.piers) {
    for (let j = 0; j < gcPts.length; j++) {
      const d = Math.hypot(pier.x - gcPts[j][0], pier.z - gcPts[j][1]);
      assert.ok(d >= 6.0, `Steel viaduct pier encroaches on Grand Circuit at (${pier.x.toFixed(1)}, ${pier.z.toFixed(1)}), dist=${d.toFixed(2)}m`);
    }
  }
});

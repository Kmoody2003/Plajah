// scripts/build-ironport-towers.mjs
//
// Plajah 100-Tower Architectural Foundry & Validator.
// Runs ALL 100 bespoke Ironport towers (IPT-001 .. IPT-100) through:
//   1. playkit/parts (closed-shell LOD0/1/2 + watertight / manifold / outward / budget validator)
//   2. services/cad/towerCadBuilder.ts (2D CAD plan + 3D BIM + IFC4 + DXF verification)
//   3. services/argilla/archTowerModeler.ts (Argilla PolyMesh + GLB 2.0 export verification)
// Writes compact runtime & platform catalog manifest to:
//   public/games/apex/ironport/plajah-towers-100.json
//
// Usage: npx tsx scripts/build-ironport-towers.mjs [--export-sample-glb]

import fs from 'node:fs';
import path from 'node:path';
import { getIronportTowerCatalog325 } from '../services/architecture/ironportTowerCatalog.ts';
import {
  buildAndValidateTower,
  exportTowerToBuildStudioProject,
  exportTowerToGlb,
  towerPartToArgillaPolyMesh,
} from '../services/argilla/archTowerModeler.ts';
import {
  buildTowerCadBundle,
  exportTowerToDxf,
  exportTowerToIfc4,
} from '../services/cad/towerCadBuilder.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_MANIFEST = path.join(ROOT, 'public/games/apex/ironport/plajah-towers-325.json');
const OUT_MANIFEST_200 = path.join(ROOT, 'public/games/apex/ironport/plajah-towers-200.json');
const OUT_MANIFEST_COMPAT = path.join(ROOT, 'public/games/apex/ironport/plajah-towers-100.json');
const SAMPLE_OUT_DIR = path.join(ROOT, 'public/games/apex/ironport/plajah-showcase-samples');
const exportSamples = process.argv.includes('--export-sample-glb');

const catalog = getIronportTowerCatalog325();
if (catalog.length !== 325) {
  throw new Error(`Expected exactly 325 towers/cathedrals in catalog, found ${catalog.length}`);
}

const tStart = performance.now();
const names = new Set();
const signatures = new Set();
const styleCounts = {};
const districtCounts = {};
const failures = [];

let totalAboveTris = 0;
let totalSubTris = 0;
let maxAboveTris = 0;
let maxBuildMs = 0;
let ifcVerified = 0;
let dxfVerified = 0;
let polyVerified = 0;

const manifestTowers = [];

for (let i = 0; i < catalog.length; i++) {
  const tower = catalog[i];
  if (names.has(tower.name)) failures.push(`${tower.id}: duplicate name "${tower.name}"`);
  names.add(tower.name);

  // Strip the ID prefix when checking visual/architectural uniqueness across all 100 towers
  const visualSig = tower.signature.split('|').slice(1).join('|');
  if (signatures.has(visualSig)) failures.push(`${tower.id}: duplicate architectural signature ${visualSig}`);
  signatures.add(visualSig);

  styleCounts[tower.style] = (styleCounts[tower.style] || 0) + 1;
  districtCounts[tower.district] = (districtCounts[tower.district] || 0) + 1;

  // 1. Build & validate watertight LOD0/1/2 + subterranean foundations on baseline low tier (Intel Arc 60 fps)
  const res = buildAndValidateTower(tower.recipe, 'low');
  maxBuildMs = Math.max(maxBuildMs, res.buildMs);
  totalAboveTris += res.aboveGradeTris;
  totalSubTris += res.subterraneanTris;
  maxAboveTris = Math.max(maxAboveTris, res.aboveGradeTris);

  if (!res.report.ok) {
    const bad = res.report.checks.filter((c) => !c.ok).map((c) => `${c.id}: ${c.detail}`);
    failures.push(`${tower.id} (${tower.name}) failed validation: ${bad.join(' | ')}`);
  }
  if (res.subterraneanTris <= 0) {
    failures.push(`${tower.id} missing subterranean foundation geometry!`);
  }
  if (!tower.structural.passed) {
    failures.push(`${tower.id} failed structural check (H/d=${tower.structural.tipDriftRatio}, SF=${tower.structural.coreBucklingSafetyFactor})`);
  }

  // 2. Verify CAD/BIM bundle on every tower (fast: < 2ms each!)
  const cad = buildTowerCadBundle({
    id: tower.id,
    name: tower.name,
    district: tower.district,
    recipe: tower.recipe,
    floorPlan: tower.floorPlan,
  });
  if (cad.summary.caissons < 4 || cad.summary.walls < 8) {
    failures.push(`${tower.id} CAD/BIM incomplete: ${JSON.stringify(cad.summary)}`);
  }

  // Spot-verify full IFC4 STEP, AutoCAD DXF, Argilla PolyMesh, and Plajah Build Studio exports across every 10th tower
  if (i % 10 === 0) {
    const ifc = exportTowerToIfc4({
      id: tower.id, name: tower.name, district: tower.district, recipe: tower.recipe, floorPlan: tower.floorPlan,
    });
    if (!ifc.includes('ISO-10303-21;') || !ifc.includes('IFCBUILDING')) {
      failures.push(`${tower.id} IFC4 export invalid`);
    } else {
      ifcVerified++;
    }
    const dxf = exportTowerToDxf({
      id: tower.id, name: tower.name, district: tower.district, recipe: tower.recipe, floorPlan: tower.floorPlan,
    });
    if (!dxf.includes('SECTION') || !dxf.includes('EOF')) {
      failures.push(`${tower.id} DXF export invalid`);
    } else {
      dxfVerified++;
    }
    const poly = towerPartToArgillaPolyMesh(res.part, { lod: 0, includeSubterranean: true });
    if (poly.verts.length < 24 || poly.faces.length < 12) {
      failures.push(`${tower.id} Argilla PolyMesh conversion empty`);
    } else {
      polyVerified++;
    }
    const studioProj = exportTowerToBuildStudioProject(tower.name, tower.recipe);
    if (studioProj.scene.shapes.length < 3) {
      failures.push(`${tower.id} Plajah Build Studio project empty`);
    }
  }

  // Optional sample GLB showcase export (e.g., first 5 icons)
  if (exportSamples && i < 5) {
    fs.mkdirSync(SAMPLE_OUT_DIR, { recursive: true });
    const { glb } = exportTowerToGlb(tower.recipe, 'high');
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, `${tower.slug}.glb`), glb);
  }

  manifestTowers.push({
    id: tower.id,
    slug: tower.slug,
    collection: tower.collection,
    name: tower.name,
    neighborhood: tower.neighborhood,
    era: tower.era,
    district: tower.district,
    style: tower.style,
    plan: tower.plan,
    crown: tower.crown,
    program: tower.program,
    tagline: tower.tagline,
    recipe: tower.recipe,
    hash: res.part.hash,
    heightM: tower.approxHeightM,
    widthM: Number(tower.recipe.params.width),
    depthM: Number(tower.recipe.params.depth),
    floors: Number(tower.recipe.params.floors),
    subterraneanDepthM: cad.summary.subterraneanDepthM,
    basementLevels: Number(tower.recipe.params.basementLevels),
    caissonCount: tower.structural.caissonCount,
    subwayLink: Boolean(tower.recipe.params.subwayLink),
    lods: res.part.lods.map((l) => l.triangles),
    aboveGradeTris: res.aboveGradeTris,
    subterraneanTris: res.subterraneanTris,
    draws: res.aboveGradeDraws,
    cadSummary: cad.summary,
    floorPlan: tower.floorPlan,
    structural: tower.structural,
    leadDirector: tower.leadDirector,
    councilSummary: tower.councilSummary,
  });
  if ((i + 1) % 50 === 0 || i === catalog.length - 1) {
    console.log(`   [${i + 1}/${catalog.length}] validated through ${tower.id} (${tower.name})...`);
  }
}

if (failures.length > 0) {
  console.error('❌ Ironport 325-Model Architectural Foundry FAILED:');
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}

const manifest = {
  version: 3,
  generator: 'Plajah 325-Model Architectural Foundry (Detroit x NYC 100 + Singapore/China 50 + London/EU/Deco 50 + 1920s–40s Art Deco & Gothic 100 + Great Catholic Cathedrals 25)',
  generatedAt: new Date().toISOString(),
  count: manifestTowers.length,
  collections: {
    detroit_nyc: manifestTowers.filter((t) => t.collection === 'detroit_nyc').length,
    singapore_china: manifestTowers.filter((t) => t.collection === 'singapore_china').length,
    london_europe_deco: manifestTowers.filter((t) => t.collection === 'london_europe_deco').length,
    deco_gothic_1920s_40s: manifestTowers.filter((t) => t.collection === 'deco_gothic_1920s_40s').length,
    catholic_cathedrals: manifestTowers.filter((t) => t.collection === 'catholic_cathedrals').length,
  },
  uniqueVisualSignatures: signatures.size,
  styleBreakdown: styleCounts,
  districtBreakdown: districtCounts,
  metrics: {
    avgAboveGradeTris: Math.round(totalAboveTris / manifestTowers.length),
    maxAboveGradeTris: maxAboveTris,
    avgSubterraneanTris: Math.round(totalSubTris / manifestTowers.length),
    maxBuildMs,
    totalBuildMs: Math.round(performance.now() - tStart),
    ifc4SpotChecksPassed: ifcVerified,
    dxfSpotChecksPassed: dxfVerified,
    argillaPolyMeshSpotChecksPassed: polyVerified,
  },
  towers: manifestTowers,
};

fs.mkdirSync(path.dirname(OUT_MANIFEST), { recursive: true });
fs.writeFileSync(OUT_MANIFEST, JSON.stringify(manifest, null, 2));
fs.writeFileSync(OUT_MANIFEST_200, JSON.stringify({ ...manifest, towers: manifestTowers.slice(0, 200), count: 200 }, null, 2));
fs.writeFileSync(OUT_MANIFEST_COMPAT, JSON.stringify({ ...manifest, towers: manifestTowers.slice(0, 100), count: 100 }, null, 2));

console.log('✅ Plajah 325-Model Foundry PASSED 325/325!');
console.log('   Manifest:', OUT_MANIFEST, `(${Math.round(fs.statSync(OUT_MANIFEST).size / 1024)} KB)`);
console.log('   Collections:', JSON.stringify(manifest.collections));
console.log('   Metrics:', JSON.stringify(manifest.metrics));
console.log('   Styles:', JSON.stringify(styleCounts));
console.log('   Districts:', JSON.stringify(districtCounts));

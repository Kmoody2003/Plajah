// scripts/plan-ironport-city.mjs
//
// Persistent Ironport Urban Master Planner & Architecture Council City Plotter.
// Reads Ironport's real street-aligned parcels (public/games/apex/region/city.json),
// the Ironport Grand Circuit (region.json), the Ironport Metro rail/subway network (user_map.json),
// and the 100-Tower Plajah Library (public/games/apex/ironport/plajah-towers-100.json), then:
//   1. Permanently plots ALL 100 bespoke Plajah Towers (IPT-001 .. IPT-100) onto road-cleared,
//      circuit-aligned Downtown Ironport lots matching each tower's zoning district & footprint.
//   2. Permanently plots 4 iconic Multi-Stage Construction Sites directly flanking the Ironport
//      Grand Circuit (excavation/caissons, core + steel frame, superstructure, topping-out).
//   3. Permanently plots ~240 unique, non-repeating Architecture Council procedural infill towers
//      along the Grand Circuit corridor & downtown core — every lot receives a unique persisted
//      architectural recipe so NO neighboring buildings ever repeat and map permanence is 100%.
//
// Output: public/games/apex/region/ironport_architecture_plan.json
// Usage: npx tsx scripts/plan-ironport-city.mjs

import fs from 'node:fs';
import path from 'node:path';
import { getIronportTowerCatalog325 } from '../services/architecture/ironportTowerCatalog.ts';
import { classifyIronportDistrict } from '../services/architecture/ironportZoning.ts';
import { deliberateTowerSite } from '../services/architecture/architectureCouncil.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const REG_DIR = path.join(ROOT, 'public/games/apex/region');
const OUT_PLAN = path.join(REG_DIR, 'ironport_architecture_plan.json');

const cityJson = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'city.json'), 'utf8'));
const regionJson = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'region.json'), 'utf8'));
const userMap = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'user_map.json'), 'utf8'));
const catalog325 = getIronportTowerCatalog325();

const gcPts = regionJson.circuits.ironport_grand_circuit.xz;
const stations = userMap.features.filter((f) => f.type === 'station').map((s) => s.pts[0]);
const railLines = userMap.features.filter((f) => f.type === 'rail');

function nearestCircuit(x, z) {
  let bestD = Infinity;
  let bestIdx = 0;
  let bestPt = gcPts[0];
  for (let i = 0; i < gcPts.length; i++) {
    const p = gcPts[i];
    const d = Math.hypot(p[0] - x, p[1] - z);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
      bestPt = p;
    }
  }
  return { dist: bestD, idx: bestIdx, pt: bestPt };
}

function nearestStationDist(x, z) {
  let best = Infinity;
  for (const s of stations) {
    const d = Math.hypot(s[0] - x, s[1] - z);
    if (d < best) best = d;
  }
  return best;
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function nearViaductOrRailSurface(x, z, pad = 22) {
  for (const rl of railLines) {
    const pts = rl.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      if (distToSegment(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) < pad) {
        return true;
      }
    }
  }
  return false;
}

// Compute facing yaw so front lobby/storefront (+Z) faces the Grand Circuit (snapped to the lot's 4 orthogonal sides!)
function circuitFacingYaw(it, targetPt) {
  const cx = it.bx ?? it.x;
  const cz = it.bz ?? it.z;
  const toPath = Math.atan2(targetPt[0] - cx, targetPt[1] - cz);
  let rel = toPath - it.rotY;
  rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  const side = ((Math.round(rel / (Math.PI / 2)) % 4) + 4) % 4;
  const yaw = +(it.rotY + side * (Math.PI / 2)).toFixed(4);
  const sideways = side % 2 === 1;
  return {
    yaw,
    w: +(sideways ? it.d : it.w).toFixed(1),
    d: +(sideways ? it.w : it.d).toFixed(1),
  };
}

// Collect candidate generic downtown tower lots (preserving all historic heroes!)
const heroPoints = cityJson.items
  .filter((it) => it.kind === 'hero')
  .map((it) => ({ x: it.bx ?? it.x, z: it.bz ?? it.z, r: Math.max(it.w, it.d) * 0.55 + 14 }));

const candidates = [];
for (let idx = 0; idx < cityJson.items.length; idx++) {
  const it = cityJson.items[idx];
  if (it.kind !== 'generic') continue;
  const cx = it.bx ?? it.x;
  const cz = it.bz ?? it.z;
  // Dense Downtown Ironport + Grand Circuit + Civic Riverfront + Midtown + Historic Parishes envelope (packs 325 showcase + 325 dense infill!)
  if (cx < 3700 || cx > 7050 || cz < 120 || cz > 3200) continue;
  if (it.h < 12 || Math.min(it.w, it.d) < 11) continue;

  const gc = nearestCircuit(cx, cz);
  // Keep clear of the racing surface itself while hugging the circuit corridor tightly like Manhattan!
  const halfDiag = Math.hypot(it.w, it.d) * 0.5;
  if (gc.dist < Math.max(14, halfDiag * 0.48 + 7)) continue;
  if (heroPoints.some((h) => Math.hypot(cx - h.x, cz - h.z) < h.r + halfDiag * 0.42)) continue;
  if (nearViaductOrRailSurface(cx, cz, 16)) continue;

  const district = classifyIronportDistrict(cx, cz, gc.dist);
  const transitDist = nearestStationDist(cx, cz);
  const aligned = circuitFacingYaw(it, gc.pt);
  candidates.push({
    cityIndex: idx,
    origSlug: it.slug,
    x: +cx.toFixed(2),
    z: +cz.toFixed(2),
    rotY: aligned.yaw,
    w: aligned.w,
    d: aligned.d,
    h: +it.h.toFixed(1),
    district,
    circuitDist: +gc.dist.toFixed(1),
    circuitIdx: gc.idx,
    transitDist: +transitDist.toFixed(1),
  });
}

// Sort by visual prominence along the Grand Circuit & downtown core
candidates.sort((a, b) => {
  const scoreA = a.circuitDist * 0.75 + Math.hypot(a.x - 5260, a.z - 1520) * 0.25 - Math.min(80, a.h) * 0.45;
  const scoreB = b.circuitDist * 0.75 + Math.hypot(b.x - 5260, b.z - 1520) * 0.25 - Math.min(80, b.h) * 0.45;
  return scoreA - scoreB;
});

const usedIndices = new Set();
const occupiedSpots = []; // { x, z, r, style, crown }

function isClearOfPlaced(x, z, r) {
  return !occupiedSpots.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r);
}

function nearbyTraits(x, z, radius = 150) {
  const styles = [];
  const crowns = [];
  for (const o of occupiedSpots) {
    if (Math.hypot(o.x - x, o.z - z) <= radius) {
      if (o.style) styles.push(o.style);
      if (o.crown) crowns.push(o.crown);
    }
  }
  return { styles, crowns };
}

// =========================================================================
// 1. PLOT 4 GRAND CIRCUIT ACTIVE CONSTRUCTION SITES (4 distinct lap sectors!)
// =========================================================================
const SITE_DEFS = [
  {
    id: 'CONST-01',
    name: 'Woodward Exchange Foundation Excavation',
    stage: 'excavation_foundation',
    sectorTarget: 28,
    floorsTarget: 54,
    developer: 'Plajah Civic Development & Ironport Architecture Council',
    craneHeightM: 58,
  },
  {
    id: 'CONST-02',
    name: 'Griswold Transit Tower Concrete Core',
    stage: 'core_and_lower_steel',
    sectorTarget: 76,
    floorsTarget: 62,
    developer: 'Ironport Metro TOD Authority · Built on Plajah CAD/BIM',
    craneHeightM: 88,
  },
  {
    id: 'CONST-03',
    name: 'Midtown Circuit Diagrid Steel Frame',
    stage: 'steel_superstructure',
    sectorTarget: 124,
    floorsTarget: 48,
    developer: 'Detroit-Metropolis Structural Consortium',
    craneHeightM: 116,
  },
  {
    id: 'CONST-04',
    name: 'Riverfront Horizon Topping-Out & Curtain Wall',
    stage: 'topping_out_glazing',
    sectorTarget: 168,
    floorsTarget: 42,
    developer: 'Ironport Waterfront Revival Partnership',
    craneHeightM: 132,
  },
];

const constructionSites = [];
for (const sd of SITE_DEFS) {
  // Pick a prominent roadside lot near the target circuit sector with ample footprint (>= 24 x 20 m)
  let best = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    if (usedIndices.has(c.cityIndex)) continue;
    if (c.circuitDist > 110 || c.circuitDist < 18) continue;
    if (Math.min(c.w, c.d) < 15) continue;
    const rad = Math.hypot(c.w, c.d) * 0.5 + 6;
    if (!isClearOfPlaced(c.x, c.z, rad)) continue;
    const sectDiff = Math.min(Math.abs(c.circuitIdx - sd.sectorTarget), gcPts.length - Math.abs(c.circuitIdx - sd.sectorTarget));
    const score = sectDiff * 3 + Math.abs(c.circuitDist - 34) * 1.4 - Math.min(45, Math.min(c.w, c.d));
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  if (!best) continue;
  usedIndices.add(best.cityIndex);
  const fitW = Math.max(20, Math.min(44, best.w));
  const fitD = Math.max(18, Math.min(38, best.d));
  occupiedSpots.push({ x: best.x, z: best.z, r: Math.hypot(fitW, fitD) * 0.5 + 8, style: 'construction', crown: 'crane' });
  constructionSites.push({
    ...sd,
    cityIndex: best.cityIndex,
    x: best.x,
    z: best.z,
    rotY: best.rotY,
    w: +fitW.toFixed(1),
    d: +fitD.toFixed(1),
    district: best.district,
    circuitDist: best.circuitDist,
    circuitIdx: best.circuitIdx,
    basementLevels: 3,
    excavationDepthM: 12.5,
  });
}

// =========================================================================
// 2. PERMANENTLY PLOT ALL 325 BESPOKE PLAJAH MODELS (IPT-001 .. IPT-325)
//    A) First, plot the 25 Great Catholic Cathedrals onto wide civic/boulevard/
//       riverfront squares spaced across 25 distinct parishes!
//    B) Next, interleave all 300 showcase skyscrapers across Detroit x NYC (100),
//       1920s–40s Art Deco & Gothic (100), Singapore/China (50), and
//       London/Europe/Art Deco (50) so every Grand Circuit block is uniquely rich!
// =========================================================================
const placedShowcaseTowers = [];
const detNyc = catalog325.slice(0, 100);
const sgCn = catalog325.slice(100, 150);
const ldnEu = catalog325.slice(150, 200);
const decoGothic = catalog325.slice(200, 300);
const cathedrals = catalog325.slice(300, 325);

const interleaved300 = [];
for (let i = 0; i < 50; i++) {
  interleaved300.push(
    detNyc[i * 2],
    decoGothic[i * 2],
    sgCn[i],
    ldnEu[i],
    decoGothic[i * 2 + 1],
    detNyc[i * 2 + 1],
  );
}

const ordered325 = [...cathedrals, ...interleaved300];
for (const tower of ordered325) {
  const isCathedral = tower.collection === 'catholic_cathedrals';
  const tw = Number(tower.recipe.params.width);
  const td = Number(tower.recipe.params.depth);
  let best = null;
  let bestScore = Infinity;

  for (const c of candidates) {
    if (usedIndices.has(c.cityIndex)) continue;
    const fitW = isCathedral
      ? Math.max(26, Math.min(tw, c.w * 1.10))
      : Math.max(14, Math.min(tw, c.w * 1.04));
    const fitD = isCathedral
      ? Math.max(38, Math.min(td, c.d * 1.12))
      : Math.max(14, Math.min(td, c.d * 1.04));
    const rad = Math.hypot(fitW, fitD) * 0.44 + (isCathedral ? 4.5 : 1.6);
    if (!isClearOfPlaced(c.x, c.z, rad)) continue;
    if (isCathedral && c.circuitDist < Math.max(26, rad * 0.72 + 10)) continue;

    // Prefer matching district, strong circuit visibility, compatible footprint, and zero adjacent style/crown repetition!
    const distMatch = c.district === tower.district ? 0 : 65;
    const sizeErr = Math.abs(c.w - tw) + Math.abs(c.d - td);
    const nb = nearbyTraits(c.x, c.z, isCathedral ? 260 : 130);
    const stylePenalty = nb.styles.includes(tower.style) ? (isCathedral ? 280 : 95) : 0;
    const cathedralSpreadPenalty = isCathedral && nb.styles.some((s) => s.startsWith('cathedral_')) ? 240 : 0;
    const crownPenalty = nb.crowns.includes(tower.crown) ? 55 : 0;
    const transitBonus = tower.recipe.params.subwayLink && c.transitDist < 320 ? -35 : 0;
    const score = distMatch + sizeErr * (isCathedral ? 1.9 : 1.6) + c.circuitDist * 0.35 + stylePenalty + cathedralSpreadPenalty + crownPenalty + transitBonus;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }

  if (!best) {
    throw new Error(`Could not find clear downtown lot for ${tower.id} (${tower.name})`);
  }

  usedIndices.add(best.cityIndex);
  // Fit footprint smoothly inside the real street parcel so zero towers ever clip sidewalks or curbs!
  const clampedW = +(isCathedral ? Math.max(26, Math.min(tw, best.w * 1.04)) : Math.max(14, Math.min(tw, best.w * 0.96))).toFixed(1);
  const clampedD = +(isCathedral ? Math.max(38, Math.min(td, best.d * 1.06)) : Math.max(14, Math.min(td, best.d * 0.96))).toFixed(1);
  occupiedSpots.push({
    x: best.x,
    z: best.z,
    r: Math.hypot(clampedW, clampedD) * 0.44 + (isCathedral ? 4.0 : 1.4),
    style: tower.style,
    crown: tower.crown,
  });

  const fittedRecipe = {
    ...tower.recipe,
    params: {
      ...tower.recipe.params,
      width: clampedW,
      depth: clampedD,
    },
  };

  placedShowcaseTowers.push({
    kind: 'showcase_325',
    id: tower.id,
    slug: tower.slug,
    collection: tower.collection,
    name: tower.name,
    era: tower.era,
    district: best.district,
    style: tower.style,
    crown: tower.crown,
    cityIndex: best.cityIndex,
    x: best.x,
    z: best.z,
    rotY: best.rotY,
    w: clampedW,
    d: clampedD,
    floors: Number(tower.recipe.params.floors),
    heightM: tower.approxHeightM,
    basementLevels: Number(tower.recipe.params.basementLevels),
    caissonDepthM: Number(tower.recipe.params.caissonDepth),
    subwayLink: Boolean(tower.recipe.params.subwayLink),
    circuitDist: best.circuitDist,
    lodBias: isCathedral || best.circuitDist < 95 ? 0 : best.circuitDist < 240 ? 1 : 2,
    recipe: fittedRecipe,
    floorPlanStatus: tower.floorPlan.interiorPhaseStatus,
    councilSummary: tower.councilSummary,
  });
}

// =========================================================================
// 3. PERMANENTLY PACK ~325 NON-REPEATING COUNCIL-GENERATED DENSE INFILL TOWERS
//    Along the rest of the Grand Circuit & Downtown core so Ironport feels Manhattan-dense!
// =========================================================================
const MAX_PROCEDURAL_INFILL = 325;
const placedProceduralTowers = [];
const usedSignatures = new Set(placedShowcaseTowers.map((t) => `${t.style}|${t.crown}|${t.floors}|${t.w}x${t.d}`));

for (const c of candidates) {
  if (placedProceduralTowers.length >= MAX_PROCEDURAL_INFILL) break;
  if (usedIndices.has(c.cityIndex)) continue;
  // Pack dense downtown & boulevard lots within 680 m of the Grand Circuit or tall downtown blocks
  if (c.circuitDist > 680 && c.h < 30) continue;

  const fitW = +Math.max(14, Math.min(54, c.w * 0.96)).toFixed(1);
  const fitD = +Math.max(14, Math.min(48, c.d * 0.96)).toFixed(1);
  const rad = Math.hypot(fitW, fitD) * 0.44 + 1.2;
  if (!isClearOfPlaced(c.x, c.z, rad)) continue;

  const nb = nearbyTraits(c.x, c.z, 120);
  const parcelId = `IP-PROC-${String(placedProceduralTowers.length + 1).padStart(3, '0')}`;
  const delib = deliberateTowerSite({
    brief: {
      parcelId,
      district: c.district,
      lotWidthM: fitW,
      lotDepthM: fitD,
      targetHeightM: Math.max(38, Math.min(220, c.h * 1.12)),
      transitDistM: c.transitDist,
      circuitDistM: c.circuitDist,
      worldX: c.x,
      worldZ: c.z,
      rotY: c.rotY,
    },
    nearbyStyles: nb.styles,
    nearbyCrowns: nb.crowns,
    seed: c.cityIndex * 2654435761,
  });

  // Guarantee unique signature across the persistent map
  let sig = delib.architecturalSignature;
  if (usedSignatures.has(sig)) {
    delib.recipe.params.floors = Math.min(88, Number(delib.recipe.params.floors) + 2 + (placedProceduralTowers.length % 5));
    sig = `${sig}|v${placedProceduralTowers.length}`;
  }
  usedSignatures.add(sig);

  usedIndices.add(c.cityIndex);
  occupiedSpots.push({
    x: c.x,
    z: c.z,
    r: rad,
    style: String(delib.recipe.params.style),
    crown: String(delib.recipe.params.crown),
  });

  placedProceduralTowers.push({
    kind: 'procedural_persisted',
    id: parcelId,
    slug: parcelId.toLowerCase(),
    name: `${c.district} Parcel #${c.cityIndex}`,
    era: 'Council Persisted',
    district: c.district,
    style: String(delib.recipe.params.style),
    crown: String(delib.recipe.params.crown),
    cityIndex: c.cityIndex,
    x: c.x,
    z: c.z,
    rotY: c.rotY,
    w: Number(delib.recipe.params.width),
    d: Number(delib.recipe.params.depth),
    floors: Number(delib.recipe.params.floors),
    heightM: delib.structuralReport.totalHeightM + Number(delib.recipe.params.spireH || 0),
    basementLevels: Number(delib.recipe.params.basementLevels),
    caissonDepthM: Number(delib.recipe.params.caissonDepth),
    subwayLink: Boolean(delib.recipe.params.subwayLink),
    circuitDist: c.circuitDist,
    lodBias: c.circuitDist < 85 ? 0 : c.circuitDist < 220 ? 1 : 2,
    recipe: delib.recipe,
    floorPlanStatus: delib.floorPlan.interiorPhaseStatus,
    councilSummary: delib.synthesisSummary,
  });
}

const replacedCityIndices = [
  ...constructionSites.map((s) => s.cityIndex),
  ...placedShowcaseTowers.map((t) => t.cityIndex),
  ...placedProceduralTowers.map((t) => t.cityIndex),
].sort((a, b) => a - b);

const plan = {
  version: 1,
  persistent: true,
  generator: 'Plajah Urban Planner & Architecture Council Persistent Plotter',
  generatedAt: new Date().toISOString(),
  stats: {
    showcaseTowers: placedShowcaseTowers.length,
    catholicCathedrals: placedShowcaseTowers.filter((t) => t.collection === 'catholic_cathedrals').length,
    decoGothic1920s40s: placedShowcaseTowers.filter((t) => t.collection === 'deco_gothic_1920s_40s').length,
    proceduralPersistedTowers: placedProceduralTowers.length,
    totalUniqueTowers: placedShowcaseTowers.length + placedProceduralTowers.length,
    constructionSites: constructionSites.length,
    replacedLegacyCityLots: replacedCityIndices.length,
  },
  replacedCityIndices,
  constructionSites,
  towers: [...placedShowcaseTowers, ...placedProceduralTowers],
};

fs.writeFileSync(OUT_PLAN, JSON.stringify(plan));
console.log('✅ Persistent Ironport Architecture Plan generated!');
console.log('   File:', OUT_PLAN, `(${Math.round(fs.statSync(OUT_PLAN).size / 1024)} KB)`);
console.log('   Stats:', JSON.stringify(plan.stats));
console.log('   Construction Sites:', constructionSites.map((s) => `${s.id}@(${Math.round(s.x)},${Math.round(s.z)}) d=${s.circuitDist}m [${s.stage}]`).join(' | '));

// scripts/benchPhysicsCore.mjs
//
// Step 1 Test Bench: compares Plajah Physics Core (Rust WASM SIMD + TS fallback) against
// Rapier 0.21 SIMD (and Box3D if installed) on identical scenes on this machine:
//   - Scene A: 720 mixed boxes/spheres (12x5x12) on 7,200-triangle wavy terrain + 20,000 raycasts
//   - Scene B: 2048 mixed boxes/spheres (16x8x16) on 7,200-triangle wavy terrain + 20,000 raycasts
//   - Scene C: 10-high vertical box stack settling & sleeping
//   - Scene D: Multi-story building collapse (Step 2)
//
// Run with: `npx tsx scripts/benchPhysicsCore.mjs`

import fs from 'node:fs';
import RAPIER from '@dimforge/rapier3d-simd-compat';
import {
  initPhysicsWasmSync,
  WasmPhysicsWorld,
  TsPhysicsWorld,
  MAT_CONCRETE,
  MAT_BRICK,
  buildDestructibleBuilding,
  createCoreClothSim,
  createCoreFleshSystem,
  createCoreHairSim,
  createFourWheelVehicle,
  crushPlaneCore,
  defaultSportsVehicleParams,
  PhysicsNpuPredictor,
} from '../playkit/physics/core/index.ts';

function makeWavyTerrain() {
  const n = 60;
  const V = [];
  const I = [];
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      V.push((i - 30) * 2, Math.sin(i * 0.4) * Math.cos(j * 0.3), (j - 30) * 2);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * (n + 1) + j;
      I.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
    }
  }
  return { V: new Float32Array(V), I: new Uint32Array(I) };
}

function benchPlajah(backend, grid, layers) {
  const w = backend === 'wasm' ? new WasmPhysicsWorld([0, -9.81, 0]) : new TsPhysicsWorld([0, -9.81, 0]);
  const { V, I } = makeWavyTerrain();
  w.addTrimesh(V, I, MAT_CONCRETE, 0.5);

  const ids = [];
  for (let l = 0; l < layers; l++) {
    for (let i = 0; i < grid; i++) {
      for (let j = 0; j < grid; j++) {
        const isBox = (l + i) % 3 !== 0;
        const id = w.addBody({
          kind: 'dynamic',
          position: [(i - grid / 2) * 1.05, 4 + l * 1.05, (j - grid / 2) * 1.05],
          shape: isBox ? { kind: 'box', halfExtents: [0.5, 0.5, 0.5] } : { kind: 'sphere', radius: 0.5 },
          mass: 1.0,
          materialId: MAT_BRICK,
          friction: 0.5,
          restitution: 0.1,
          linearDamping: 0.01,
        });
        ids.push(id);
      }
    }
  }

  // 60 warmup steps, then 180 measured steps (matches Rapier benchmark exactly)
  w.stepN(1 / 60, 60);
  const t0 = performance.now();
  w.stepN(1 / 60, 180);
  const stepMs = (performance.now() - t0) / 180;

  let fellThrough = 0;
  const xforms = new Float32Array(w.bodyCount() * 8);
  w.readTransforms(xforms);
  for (const id of ids) {
    if (xforms[id * 8 + 1] < -3) fellThrough++;
  }
  const awake = w.awakeCount();
  const hash = w.stateHash();

  // 20,000 raycasts (single-call API & batch API)
  const tRay = performance.now();
  let lastHit = null;
  for (let i = 0; i < 20000; i++) {
    lastHit = w.raycast([(i % 97) * 0.5 - 24, 60, 0], [0, -1, 0], 200);
  }
  const rayUs = (performance.now() - tRay) / 20;

  let batchRayUs = null;
  if (w instanceof WasmPhysicsWorld) {
    const rays = new Float32Array(20000 * 7);
    for (let i = 0; i < 20000; i++) {
      const o = i * 7;
      rays[o] = (i % 97) * 0.5 - 24;
      rays[o + 1] = 60;
      rays[o + 2] = 0;
      rays[o + 3] = 0;
      rays[o + 4] = -1;
      rays[o + 5] = 0;
      rays[o + 6] = 200;
    }
    const tb = performance.now();
    w.raycastBatch(rays);
    batchRayUs = +((performance.now() - tb) / 20).toFixed(2);
  }

  w.dispose();
  return {
    engine: `plajah-${backend}`,
    bodies: ids.length,
    stepMs: +stepMs.toFixed(2),
    fellThrough,
    awake,
    hash,
    rayUs: +rayUs.toFixed(2),
    batchRayUs,
    hitOk: lastHit !== null,
  };
}

async function benchRapier(grid, layers) {
  const R = RAPIER.default?.World ? RAPIER.default : RAPIER;
  await R.init();
  const w = new R.World({ x: 0, y: -9.81, z: 0 });
  const { V, I } = makeWavyTerrain();
  w.createCollider(R.ColliderDesc.trimesh(V, I), w.createRigidBody(R.RigidBodyDesc.fixed()));

  const bodies = [];
  for (let l = 0; l < layers; l++) {
    for (let i = 0; i < grid; i++) {
      for (let j = 0; j < grid; j++) {
        const b = w.createRigidBody(
          R.RigidBodyDesc.dynamic().setTranslation((i - grid / 2) * 1.05, 4 + l * 1.05, (j - grid / 2) * 1.05),
        );
        w.createCollider((l + i) % 3 ? R.ColliderDesc.cuboid(0.5, 0.5, 0.5) : R.ColliderDesc.ball(0.5), b);
        bodies.push(b);
      }
    }
  }

  for (let i = 0; i < 60; i++) w.step();
  const t0 = performance.now();
  for (let i = 0; i < 180; i++) w.step();
  const stepMs = (performance.now() - t0) / 180;

  let fellThrough = 0;
  let awake = 0;
  for (const b of bodies) {
    if (b.translation().y < -3) fellThrough++;
    if (!b.isSleeping()) awake++;
  }
  const ray = new R.Ray({ x: 0, y: 60, z: 0 }, { x: 0, y: -1, z: 0 });
  const tRay = performance.now();
  let hit = null;
  for (let i = 0; i < 20000; i++) {
    ray.origin.x = (i % 97) * 0.5 - 24;
    hit = w.castRayAndGetNormal(ray, 200, true);
  }
  const rayUs = (performance.now() - tRay) / 20;
  w.free();
  return {
    engine: `rapier-${R.version()}`,
    bodies: bodies.length,
    stepMs: +stepMs.toFixed(2),
    fellThrough,
    awake,
    rayUs: +rayUs.toFixed(2),
    hitOk: hit !== null,
  };
}

function benchBuildingCollapse() {
  const w = new WasmPhysicsWorld([0, -9.81, 0]);
  w.addBody({ kind: 'static', position: [0, -0.5, 0], shape: { kind: 'box', halfExtents: [30, 0.5, 30] }, materialId: MAT_CONCRETE });
  const bldg = buildDestructibleBuilding(w, { stories: 4, footprint: [6, 6] });
  const initialBonds = w.intactBondCount();
  // Knock out ground-floor columns
  const broken = w.applyDamageImpulse([0, 1.5, 0], 7.0, 25000);
  const t0 = performance.now();
  let totalContacts = 0;
  for (let i = 0; i < 120; i++) {
    w.step(1 / 60);
    totalContacts += w.getContactEvents().length;
  }
  const stepMs = (performance.now() - t0) / 120;
  const remainingBonds = w.intactBondCount();
  const roofDrop = bldg.roofIds.reduce((acc, id) => acc + (w.readBodyState(id)?.pos[1] ?? 0), 0) / bldg.roofIds.length;
  w.dispose();
  return {
    scene: 'building-4story-collapse',
    bodies: bldg.allBodyIds.length,
    initialBonds,
    brokenByBlast: broken,
    remainingBonds,
    avgRoofFinalY: +roofDrop.toFixed(2),
    stepMs: +stepMs.toFixed(3),
    contactEvents: totalContacts,
  };
}

const wasmBytes = fs.readFileSync(new URL('../playkit/physics/core/plajah_physics.wasm', import.meta.url));
if (!initPhysicsWasmSync(wasmBytes)) {
  throw new Error('Failed to load plajah_physics.wasm');
}

console.log('=== Plajah Physics Core Benchmark ===');
console.log('720 bodies (12x5x12 on 7,200-tri wavy terrain):');
console.log(' ', JSON.stringify(benchPlajah('wasm', 12, 5)));
console.log(' ', JSON.stringify(await benchRapier(12, 5)));

console.log('2048 bodies (16x8x16 on 7,200-tri wavy terrain):');
console.log(' ', JSON.stringify(benchPlajah('wasm', 16, 8)));
console.log(' ', JSON.stringify(await benchRapier(16, 8)));

function benchCharacterSoftCast(charCount = 10) {
  // Full-detail near-camera cast: each character has 10x10 XPBD cloth (100 particles) +
  // 10 viscoelastic flesh regions + 16x8 articulated hair strands (128 particles) + 6 capsules.
  const cols = 10, rows = 10, nCloth = cols * rows;
  const cPts = new Float32Array(nCloth * 3), cPins = new Float32Array(nCloth), cMax = new Float32Array(nCloth).fill(0.5);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      cPts[k * 3] = (i - 4.5) * 0.08; cPts[k * 3 + 1] = 1.4 - j * 0.08; cPts[k * 3 + 2] = 0;
      if (j === 0) cPins[k] = 1;
    }
  }
  const strands = 16, segs = 8;
  const hRest = new Float32Array(strands * segs * 3);
  for (let s = 0; s < strands; s++) {
    const a = (s / strands) * Math.PI * 2;
    for (let j = 0; j < segs; j++) {
      const o = (s * segs + j) * 3;
      hRest[o] = Math.sin(a) * 0.11; hRest[o + 1] = -j * 0.055; hRest[o + 2] = Math.cos(a) * 0.11;
    }
  }
  const caps = Array.from({ length: 6 }, (_, i) => ({
    a: [0, 0.3 + i * 0.22, 0],
    b: [0, 0.5 + i * 0.22, 0],
    radius: 0.12,
  }));

  const cloths = [], fleshes = [], hairs = [];
  const bones = new Float32Array(10 * 3);
  for (let c = 0; c < charCount; c++) {
    const cl = createCoreClothSim({ cols, rows, points: cPts, pins: cPins, maxDist: cMax }, 'wasm');
    cl.setCapsules(caps); cl.setWind([2, 0, 1]);
    cloths.push(cl);
    const fl = createCoreFleshSystem('wasm');
    for (let r = 0; r < 10; r++) fl.addRegion({ hz: 4.5 + r * 0.4, zeta: 0.26, maxSwing: 0.02, amount: 1 });
    fleshes.push(fl);
    const hr = createCoreHairSim({ strands, segsPerStrand: segs, restPoints: hRest }, 'wasm');
    hr.setCapsules(caps); hr.setWind([2, 0, 1]);
    hairs.push(hr);
  }

  for (let i = 0; i < 20; i++) {
    for (let c = 0; c < charCount; c++) {
      cloths[c].step(1 / 60); fleshes[c].step(1 / 60, bones); hairs[c].step(1 / 60, [0, 1.7, 0], [0, 0, 0, 1]);
    }
  }
  const t0 = performance.now();
  const steps = 120;
  for (let i = 0; i < steps; i++) {
    bones[1] = 1.3 + Math.sin(i * 0.2) * 0.04;
    for (let c = 0; c < charCount; c++) {
      cloths[c].step(1 / 60);
      fleshes[c].step(1 / 60, bones);
      hairs[c].step(1 / 60, [0, 1.7, 0], [0, 0, 0, 1]);
    }
  }
  const frameMs = (performance.now() - t0) / steps;
  for (let c = 0; c < charCount; c++) { cloths[c].dispose(); fleshes[c].dispose(); hairs[c].dispose(); }
  return {
    scene: `step5-full-lod-cast-${charCount}chars`,
    clothParticles: charCount * nCloth,
    fleshRegions: charCount * 10,
    hairParticles: charCount * strands * segs,
    frameMs: +frameMs.toFixed(3),
  };
}

function benchStep4VehiclesAndCrush(vehicleCount = 12) {
  // 1. Sheet-metal moving-plane crush throughput on a 10,000-vertex mesh (WASM vs TS)
  const verts = 10_000;
  const src = new Float32Array(verts * 3);
  for (let i = 0; i < verts; i++) {
    src[i * 3] = ((i % 100) - 50) * 0.025;
    src[i * 3 + 1] = 0.25 + Math.floor(i / 100) * 0.012;
    src[i * 3 + 2] = 2.0 - (i % 7) * 0.03;
  }
  const opts = {
    point: [0, 0.7, 2.0],
    direction: [0, 0, -1],
    depth: 0.45,
    radius: 0.9,
    buckle: 0.08,
    outer: 0.35,
  };
  const bufW = new Float32Array(src);
  const bufT = new Float32Array(src);
  // Warmup
  crushPlaneCore(bufW, { ...opts, forceBackend: 'wasm' });
  crushPlaneCore(bufT, { ...opts, forceBackend: 'ts' });

  const crushRuns = 25;
  let t0 = performance.now();
  let movedW = 0;
  for (let r = 0; r < crushRuns; r++) {
    bufW.set(src);
    movedW = crushPlaneCore(bufW, { ...opts, forceBackend: 'wasm' });
  }
  const crushWasmMs = (performance.now() - t0) / crushRuns;

  t0 = performance.now();
  for (let r = 0; r < crushRuns; r++) {
    bufT.set(src);
    crushPlaneCore(bufT, { ...opts, forceBackend: 'ts' });
  }
  const crushTsMs = (performance.now() - t0) / crushRuns;

  // 2. 12 simultaneous 4-wheel Pacejka vehicles stepped at 60 Hz (360 Hz internal substeps)
  const params = defaultSportsVehicleParams();
  const fleet = Array.from({ length: vehicleCount }, (_, i) => {
    const v = createFourWheelVehicle(params, { forceBackend: 'wasm' });
    v.setPose(i * 4, 0, 0, 0, 0, 22, 0);
    return v;
  });
  for (let s = 0; s < 30; s++) {
    for (let i = 0; i < vehicleCount; i++) {
      fleet[i].step({ dt: 1 / 60, throttle: 0.85, brake: 0, steer: Math.sin(s * 0.05) * 0.25 });
    }
  }
  const steps = 180;
  t0 = performance.now();
  for (let s = 0; s < steps; s++) {
    const steer = Math.sin(s * 0.04) * 0.3;
    for (let i = 0; i < vehicleCount; i++) {
      fleet[i].step({ dt: 1 / 60, throttle: 0.8, brake: 0, steer });
    }
  }
  const fleetFrameMs = (performance.now() - t0) / steps;
  for (const v of fleet) v.dispose();

  return {
    scene: `step4-crush-10k-and-${vehicleCount}vehicles`,
    crush10kVertsMoved: movedW,
    crush10kWasmMs: +crushWasmMs.toFixed(3),
    crush10kTsMs: +crushTsMs.toFixed(3),
    vehiclesCount: vehicleCount,
    vehicles360HzFrameMs: +fleetFrameMs.toFixed(3),
    perVehicleUs: +((fleetFrameMs * 1000) / vehicleCount).toFixed(1),
  };
}

console.log('Step 2 Building Collapse (4 stories):');
console.log(' ', JSON.stringify(benchBuildingCollapse()));
console.log('Step 4 Sheet-Metal Crush (10k verts) & 4-Wheel Pacejka Fleet (12 cars @ 360 Hz):');
console.log(' ', JSON.stringify(benchStep4VehiclesAndCrush(12)));
console.log('Step 5 Cloth + Flesh + Hair Cast (Full LOD, 10 characters):');
console.log(' ', JSON.stringify(benchCharacterSoftCast(10)));
console.log('Step 6 NPU Micro-Model Gain Gate:');
console.log(' ', JSON.stringify(new PhysicsNpuPredictor().evaluateAndGateModels()));

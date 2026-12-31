import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CROWD_FORMATION_PRESETS,
  CROWD_SCHEMA,
  PlajahCrowdSimulation,
  archetypeFromCharacterDoc,
  archetypeFromNpcPreset,
} from '../playkit/crowd/crowdSimulation';
import {
  CROWD_AGENT_STRIDE_BYTES,
  CROWD_AGENT_STRIDE_FLOATS,
  CROWD_GPU_CULL_WGSL,
  packCrowdCullUniforms,
  packCrowdInstanceBuffer,
  packRgb01ToFloatBits,
  unpackFloatBitsToRgb01,
} from '../playkit/render/crowdInstancer';
import { buildFrustumPlanes } from '../playkit/render/gpuCuller';
import {
  createArgillaSceneCrowd,
  extractSceneCrowdObstacles,
  sampleArgillaSceneCrowdAtTime,
} from '../services/argilla/scene/sceneCrowd';
import { createDefaultHolisticCharacter } from '../playkit/character/holisticRig';
import { ensureStoryProfile } from '../playkit/character/characterStoryStudio';
import { GameCharacterDirector } from '../playkit/character/gameCharacterDirector';
import type { Scene } from '../services/argilla/scene/sceneModel';

test('Plajah Render Rule 1: crowdSimulation and crowdInstancer have zero Three.js imports', () => {
  const simSrc = fs.readFileSync(path.resolve('playkit/crowd/crowdSimulation.ts'), 'utf8');
  const instSrc = fs.readFileSync(path.resolve('playkit/render/crowdInstancer.ts'), 'utf8');
  assert.equal(/from\s+['"]three['"]/.test(simSrc), false, 'crowdSimulation.ts must not import three');
  assert.equal(/from\s+['"]three['"]/.test(instSrc), false, 'crowdInstancer.ts must not import three');
});

test('Plajah Render Rule 4: identical seed and fixed dt produce bit-identical crowd motion', () => {
  const a = new PlajahCrowdSimulation({ seed: 424242, count: 64, presetId: 'city-promenade' });
  const b = new PlajahCrowdSimulation({ seed: 424242, count: 64, presetId: 'city-promenade' });

  for (let f = 0; f < 60; f++) {
    a.step(1 / 60);
    b.step(1 / 60);
  }
  assert.deepEqual(Array.from(a.posX), Array.from(b.posX));
  assert.deepEqual(Array.from(a.posZ), Array.from(b.posZ));
  assert.deepEqual(Array.from(a.yaw), Array.from(b.yaw));
  assert.deepEqual(Array.from(a.state), Array.from(b.state));
});

test('Obstacle, hero clearance, and Argilla SDF sampler keep crowd agents outside solid geometry', () => {
  const pillarX = 4.0;
  const pillarZ = 0.0;
  const pillarR = 1.6;
  const sim = new PlajahCrowdSimulation({
    seed: 777,
    count: 56,
    presetId: 'market-bazaar',
    arenaRadiusM: 12,
    heroClearRadiusM: 2.0,
    obstacles: [{ id: 'fountain', kind: 'circle', x: -3.5, z: 2.5, radiusOrHalfX: 1.5 }],
    sampleSdf: (x, _y, z) => Math.hypot(x - pillarX, z - pillarZ) - pillarR,
  });

  for (let f = 0; f < 90; f++) sim.step(1 / 60);

  let heroPenetrations = 0;
  let fountainPenetrations = 0;
  let sdfDeepPenetrations = 0;
  for (let i = 0; i < sim.count; i++) {
    const x = sim.posX[i];
    const z = sim.posZ[i];
    if (Math.hypot(x, z) < 1.95) heroPenetrations++;
    if (Math.hypot(x + 3.5, z - 2.5) < 1.45) fountainPenetrations++;
    if (Math.hypot(x - pillarX, z - pillarZ) < pillarR - 0.15) sdfDeepPenetrations++;
  }
  assert.equal(heroPenetrations, 0, 'agents must stay clear of hero center zone');
  assert.equal(fountainPenetrations, 0, 'agents must stay outside circle obstacle');
  assert.equal(sdfDeepPenetrations, 0, 'agents must be repelled by Argilla SDF surface');
});

test('Social contagion waves (cheer_wave, danger_panic) + authored PlajahCharacterDoc NPC barks', () => {
  const heroDoc = createDefaultHolisticCharacter('hero-racer-test', 'Elena Vance');
  const story = ensureStoryProfile(heroDoc);
  story.npcBehavior.enabled = true;
  story.npcBehavior.talkativeness = 1.0;
  story.npcBehavior.reactivity = 1.0;
  story.npcBehavior.socialAttitude = 'friendly';
  story.faction = 'Apex Circuit';

  const sim = new PlajahCrowdSimulation({
    seed: 9001,
    count: 48,
    presetId: 'race-paddock',
    arenaRadiusM: 12,
    archetypes: [archetypeFromCharacterDoc(heroDoc), archetypeFromNpcPreset('pit-mechanic')],
  });

  for (let f = 0; f < 10; f++) sim.step(1 / 60);

  sim.triggerWorldEvent('cheer_wave', 0, 0, 18);
  let cheerTel = sim.step(1 / 60);
  for (let f = 0; f < 55; f++) cheerTel = sim.step(1 / 60);
  assert.ok(cheerTel.stateCounts.cheer > 20, `expected >20 cheering agents, got ${cheerTel.stateCounts.cheer}`);
  assert.ok(cheerTel.recentBark && cheerTel.recentBark.line.length > 0, 'expected an authored NPC bark');

  sim.triggerWorldEvent('danger_panic', 0, 0, 20);
  let panicTel = sim.step(1 / 60);
  for (let f = 0; f < 55; f++) panicTel = sim.step(1 / 60);
  assert.ok(panicTel.stateCounts.flee > 20, `expected >20 fleeing agents, got ${panicTel.stateCounts.flee}`);

  sim.triggerWorldEvent('calm_resume');
  const calmTel = sim.step(1 / 60);
  assert.equal(calmTel.activeEvent, null);
});

test('Frustum culling, 4-tier LOD, Hero promotion, and GameCharacterDirector bridge', () => {
  const sim = new PlajahCrowdSimulation({
    seed: 1234,
    count: 100,
    presetId: 'stadium-surge',
    arenaRadiusM: 18,
    maxHeroPromotions: 4,
  });

  // Camera sits at origin looking along -Z so roughly half the arena behind +Z is frustum-culled
  const tel = sim.step(1 / 60, {
    camPos: [0, 2.2, 0],
    camForward: [0, 0, -1],
    camRight: [1, 0, 0],
    camUp: [0, 1, 0],
    fovYRad: (50 * Math.PI) / 180,
    aspect: 16 / 9,
    heroFocusPos: [0, 0, -4],
  });

  assert.ok(tel.culledAgents > 10, `expected >10 culled agents behind camera, got ${tel.culledAgents}`);
  assert.ok(tel.visibleAgents > 10, `expected >10 visible agents in front, got ${tel.visibleAgents}`);
  assert.ok(tel.promotedHeroes.length >= 1 && tel.promotedHeroes.length <= 4, 'expected 1..4 Tier-0 promoted heroes');
  assert.equal(tel.lodCounts[0], tel.promotedHeroes.length);

  // Sync promoted heroes cleanly into GameCharacterDirector
  const director = new GameCharacterDirector('in_game');
  const ids = director.syncCrowdPromotions(tel.promotedHeroes);
  assert.equal(ids.length, tel.promotedHeroes.length);
  assert.equal(director.list().length, tel.promotedHeroes.length);
  const frameSummary = director.stepAll(1 / 60, [0, 2.2, 0]);
  assert.equal(frameSummary.totalCharacters, tel.promotedHeroes.length);

  // Demote when empty
  director.syncCrowdPromotions([]);
  assert.equal(director.list().length, 0);
  director.dispose();
});

test('Plajah Render Stage 4 WebGPU 64-byte packer, RGB bit-pack round-trip, and WGSL shader', () => {
  assert.equal(CROWD_AGENT_STRIDE_FLOATS, 16);
  assert.equal(CROWD_AGENT_STRIDE_BYTES, 64);

  const packedBits = packRgb01ToFloatBits(0.8, 0.4, 0.2);
  const [r, g, b] = unpackFloatBitsToRgb01(packedBits);
  assert.ok(Math.abs(r - 0.8) < 0.01);
  assert.ok(Math.abs(g - 0.4) < 0.01);
  assert.ok(Math.abs(b - 0.2) < 0.01);

  const sim = new PlajahCrowdSimulation({ seed: 55, count: 60, presetId: 'village-square' });
  const tel = sim.step(1 / 60, {
    camPos: [0, 3, 14],
    camForward: [0, -0.15, -0.98],
    camRight: [1, 0, 0],
    camUp: [0, 0.98, -0.15],
  });

  const packed = packCrowdInstanceBuffer(sim);
  assert.equal(packed.packedCount, tel.visibleAgents);
  assert.equal(packed.buffer.length, sim.count * 16);

  const planes = buildFrustumPlanes([0, 3, 14], [0, 0, -1], [1, 0, 0], [0, 1, 0], 0.7, 1.77, 0.1, 200);
  const uniforms = packCrowdCullUniforms(planes, [0, 3, 14], sim.count);
  assert.equal(uniforms.length, 32);
  assert.equal(uniforms[27], sim.count);

  assert.match(CROWD_GPU_CULL_WGSL, /struct CrowdAgentGpu/);
  assert.match(CROWD_GPU_CULL_WGSL, /struct DrawIndexedIndirect/);
  assert.match(CROWD_GPU_CULL_WGSL, /@compute @workgroup_size\(64\)/);
});

test('Argilla scene obstacle extraction and deterministic time sampling', () => {
  const mockScene: Scene = {
    version: 1,
    name: 'Test Courtyard',
    extent: 28,
    ground: { material: 'stone', color: '#888888', roughness: 0.8, metalness: 0 },
    sky: { top: '#224466', horizon: '#aabbcc', sunElevation: 40, sunAzimuth: 120, sunColor: '#fff', sunIntensity: 1.5, fogDensity: 0 },
    objects: [
      { id: 'statue', name: 'Fountain Statue', kind: 'primitive', position: [3, 1.2, -2], rotation: [0, 0, 0], size: [2.2, 2.4, 2.2], color: '#ccc', roughness: 0.6, metalness: 0 },
      { id: 'bench', name: 'Stone Bench', kind: 'primitive', position: [-4, 0.4, 1], rotation: [0, 0, 0], size: [2.4, 0.8, 0.8], color: '#999', roughness: 0.8, metalness: 0 },
      { id: 'lantern-high', name: 'Floating Lantern', kind: 'primitive', position: [0, 6.0, 0], rotation: [0, 0, 0], size: [0.5, 0.5, 0.5], color: '#ff0', roughness: 0.3, metalness: 0 },
    ],
    shots: [],
    lights: [],
  };

  const obs = extractSceneCrowdObstacles(mockScene);
  assert.equal(obs.length, 2, 'should extract ground-standing props and skip floating lantern at y=6');

  const crowd = createArgillaSceneCrowd(mockScene, { count: 40, presetId: 'village-square', seed: 999 });
  assert.equal(crowd.obstacles.length, 2);

  const s1 = sampleArgillaSceneCrowdAtTime(mockScene, { count: 32, presetId: 'village-square', seed: 999 }, 2.0);
  const s2 = sampleArgillaSceneCrowdAtTime(mockScene, { count: 32, presetId: 'village-square', seed: 999 }, 2.0);
  assert.deepEqual(Array.from(s1.posX), Array.from(s2.posX));
  assert.deepEqual(Array.from(s1.posZ), Array.from(s2.posZ));
});

test('Export package schema and 500-agent real-time performance benchmark', () => {
  assert.ok(CROWD_FORMATION_PRESETS.length >= 6);
  const sim = new PlajahCrowdSimulation({ seed: 2026, count: 500, presetId: 'stadium-surge' });
  const pkg = sim.toExportPackage();
  assert.equal(pkg.schema, CROWD_SCHEMA);
  assert.equal(pkg.count, 500);
  assert.ok(pkg.archetypes.length >= 3);

  const t0 = performance.now();
  const frames = 30;
  for (let f = 0; f < frames; f++) {
    sim.step(1 / 60, {
      camPos: [0, 6, 22],
      camForward: [0, -0.25, -0.96],
      camRight: [1, 0, 0],
      camUp: [0, 0.96, -0.25],
    });
  }
  const avgMs = (performance.now() - t0) / frames;
  assert.ok(avgMs < 15, `500-agent simulation averaged ${avgMs.toFixed(2)} ms/frame (budget < 15 ms)`);
});

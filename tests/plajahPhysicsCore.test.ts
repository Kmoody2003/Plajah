// tests/plajahPhysicsCore.test.ts
//
// End-to-end verification of `docs/PLAJAH_PHYSICS_CORE.md` Steps 0, 1, 2, and 3:
//   - Step 0: Unified MaterialRecord registry & ContactEvent / collapse rumble ranking
//   - Step 1: Rust/WASM SIMD core vs TypeScript fallback parity, stacking, sleeping, trimesh, raycast,
//             determinism, and `PhysicsBackendAdapter` integration with `PlajahPhysicsWorld`
//   - Step 2: Structural bonds, weak-hit cracking vs heavy-hit breaking, BFS ground-support collapse
//             for One Wall and One Multi-Story Building, and GPU debris handoffs
//   - Step 3: Shared GPU/CPU particle system (live + deterministic render mode video export),
//             contact-to-modal sound bridge, and live room acoustic transmission when a wall falls

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { PlajahPhysicsWorld } from '../playkit/physics/runtime';
import {
  allMaterialRecords,
  buildDestructibleBuilding,
  buildDestructibleWall,
  buildSoundFrameFromContacts,
  campbellCrush,
  campbellEnergy,
  createCoreClothSim,
  createCoreFleshSystem,
  createCoreHairSim,
  createFourWheelVehicle,
  createPlajahCorePhysicsAdapter,
  crushPlaneCore,
  defaultSportsVehicleParams,
  emitShrapnelBurstToParticles,
  getMaterialRecord,
  initPhysicsWasmSync,
  loadPlajahAudioWasmSync,
  MAT_ALUMINIUM,
  MAT_BRICK,
  MAT_CONCRETE,
  MAT_GLASS,
  MAT_OAK,
  MAT_STEEL,
  PARTICLE_COMPUTE_WGSL,
  PhysicsModalAudioEngine,
  PhysicsNpuPredictor,
  plainFleshPoseShape,
  plainWallBreakPattern,
  PlajahParticleSystem,
  rankCollapseContacts,
  resolveMaterialId,
  stepDetachablePanel,
  stepWaterCoupling,
  traceAcousticPath,
  TsPhysicsWorld,
  WasmPhysicsWorld,
  WebGpuParticleRunner,
  worldToListenerSpace,
  zoneOf,
  type ContactEvent,
  type CorePhysicsWorldLike,
  type MinimalGpuDevice,
} from '../playkit/physics/core/index';
import { MATERIAL_DEFS } from '../playkit/materials/texgen';
import {
  renderParticleBurstOnSharedCore,
  SharedParticleFxController,
} from '../components/plajahPixels/engine/fx/physicsParticleBridge';
import { DestructionInstanceBatcher } from '../playkit/render/destructionInstancing';
import { campbellCrush as apexCampbellCrush, crushPlane as apexCrushPlane } from '../games/apex/src/destruction/crush';
import { Shrapnel as ApexShrapnel } from '../games/apex/src/destruction/shrapnel';
import { createCoreApexVehicle, measurePerformance } from '../games/apex/src/vehicleDynamics';
import { CARS } from '../games/apex/src/manufacturers';

const wasmBytes = fs.readFileSync(new URL('../playkit/physics/core/plajah_physics.wasm', import.meta.url));
assert.ok(initPhysicsWasmSync(wasmBytes), 'plajah_physics.wasm must load and match ABI version');

function makeFlatFloorMesh(halfSize = 20): { V: Float32Array; I: Uint32Array } {
  const V = new Float32Array([
    -halfSize, 0, -halfSize,
    halfSize, 0, -halfSize,
    halfSize, 0, halfSize,
    -halfSize, 0, halfSize,
  ]);
  // CCW looking from +Y -> outward normal +Y
  const I = new Uint32Array([0, 3, 2, 0, 2, 1]);
  return { V, I };
}

describe('Step 0 — Unified Material Record & Contact Reports', () => {
  it('links mechanics, particles, sound, and playkit/materials look IDs in one record', () => {
    const all = allMaterialRecords();
    assert.ok(all.length >= 20);

    const steel = getMaterialRecord('steel');
    assert.equal(steel.id, MAT_STEEL);
    assert.equal(steel.mechanics.failureMode, 'bend');
    assert.equal(steel.particles.onHit, 'spark');
    assert.equal(steel.sound.modalMaterial, 'iron');
    assert.equal(steel.visualMaterialId, 'metal_dark');
    assert.ok(steel.visualMaterialId && steel.visualMaterialId in MATERIAL_DEFS);

    const glass = getMaterialRecord('glass');
    assert.equal(glass.id, MAT_GLASS);
    assert.equal(glass.mechanics.failureMode, 'shatter');
    assert.equal(glass.sound.modalMaterial, 'glass');
    assert.ok(glass.mechanics.fractureStrength < steel.mechanics.fractureStrength);
    assert.ok(glass.sound.transmission > steel.sound.transmission);

    // Every visual material ID in playkit/materials resolves to a valid physics material
    for (const key of Object.keys(MATERIAL_DEFS)) {
      const id = resolveMaterialId(key);
      const rec = getMaterialRecord(id);
      assert.ok(rec.mechanics.density > 0, `expected valid material for ${key}`);
    }
  });

  it('ranks thousands of collapse contacts into top-K individual voices plus one merged rumble', () => {
    const events: ContactEvent[] = [];
    for (let i = 0; i < 600; i++) {
      events.push({
        bodyA: i,
        bodyB: i + 1,
        matA: i % 3 === 0 ? MAT_GLASS : MAT_BRICK,
        matB: MAT_CONCRETE,
        kind: i % 10 === 0 ? 'break' : 'hit',
        point: [(i % 20) * 0.6, 1 + (i % 5) * 0.4, Math.floor(i / 20) * 0.5],
        normal: [0, 1, 0],
        normalImpulse: 8 + (i % 15),
        tangentImpulse: 1.5,
        relativeSpeed: 4.5,
        tangentSpeed: 0.6,
        energy: 25 + (i % 40) * 3,
        penetration: 0.01,
      });
    }
    const ranked = rankCollapseContacts(events, [0, 1.5, 0], 12);
    assert.equal(ranked.individual.length, 12);
    assert.equal(ranked.rumble.count, 588);
    assert.ok(ranked.rumble.totalEnergy > 0);
    assert.ok(ranked.rumble.peakImpulse > 0);
    // Ranking is deterministic
    const ranked2 = rankCollapseContacts(events, [0, 1.5, 0], 12);
    assert.deepEqual(ranked, ranked2);
  });
});

describe('Step 1 — Rigid Bodies, Contacts, Stacking, Sleeping, Raycast & WASM-vs-TS Parity', () => {
  function runStackScene(world: CorePhysicsWorldLike) {
    world.addBody({
      kind: 'static',
      position: [0, -0.5, 0],
      shape: { kind: 'box', halfExtents: [25, 0.5, 25] },
      materialId: MAT_CONCRETE,
    });
    const ids: number[] = [];
    for (let i = 0; i < 8; i++) {
      ids.push(
        world.addBody({
          kind: 'dynamic',
          position: [0, 0.51 + i * 1.01, 0],
          shape: { kind: 'box', halfExtents: [0.5, 0.5, 0.5] },
          mass: 10,
          materialId: MAT_BRICK,
          friction: 0.7,
          restitution: 0.05,
          linearDamping: 0.02,
        }),
      );
    }
    world.stepN(1 / 60, 240);
    return {
      top: world.readBodyState(ids[ids.length - 1])!,
      bottom: world.readBodyState(ids[0])!,
      awake: world.awakeCount(),
      hash: world.stateHash(),
      hit: world.raycast([0, 20, 0], [0, -1, 0], 40),
    };
  }

  it('stacks 8 boxes cleanly, puts the island to sleep, and matches Rust WASM vs TS fallback', () => {
    const wasm = new WasmPhysicsWorld([0, -9.81, 0]);
    const ts = new TsPhysicsWorld([0, -9.81, 0]);
    try {
      const rw = runStackScene(wasm);
      const rt = runStackScene(ts);

      assert.ok(rw.top.pos[1] > 7.2 && rw.top.pos[1] < 7.8, `WASM stack top y=${rw.top.pos[1]}`);
      assert.ok(rt.top.pos[1] > 7.2 && rt.top.pos[1] < 7.8, `TS stack top y=${rt.top.pos[1]}`);
      assert.equal(rw.awake, 0, 'WASM stack must sleep');
      assert.equal(rt.awake, 0, 'TS stack must sleep');
      assert.ok(Math.abs(rw.top.pos[1] - rt.top.pos[1]) < 0.02, `WASM (${rw.top.pos[1]}) vs TS (${rt.top.pos[1]}) parity`);
      assert.ok(rw.hit && rt.hit);
      assert.equal(rw.hit.bodyId, rt.hit.bodyId);
      assert.ok(Math.abs(rw.hit.distance - rt.hit.distance) < 0.02);
    } finally {
      wasm.dispose();
      ts.dispose();
    }
  });

  it('emits Hit and Scrape contact events with matching WASM vs TS dynamics on trimesh landing', () => {
    const { V, I } = makeFlatFloorMesh(20);
    const run = (w: CorePhysicsWorldLike) => {
      w.addTrimesh(V, I, MAT_CONCRETE, 0.5);
      const box = w.addBody({
        kind: 'dynamic',
        position: [0, 3.0, 0],
        shape: { kind: 'box', halfExtents: [0.5, 0.5, 0.5] },
        mass: 5,
        materialId: MAT_STEEL,
        friction: 0.4,
        restitution: 0.25,
      });
      w.setVelocity(box, [4, 0, 0]);
      let hits = 0;
      let scrapes = 0;
      for (let s = 0; s < 120; s++) {
        w.step(1 / 60);
        for (const ev of w.getContactEvents()) {
          if (ev.kind === 'hit') hits++;
          if (ev.kind === 'scrape') scrapes++;
        }
      }
      const st = w.readBodyState(box)!;
      return { st, hits, scrapes };
    };

    const wasm = new WasmPhysicsWorld([0, -9.81, 0]);
    const ts = new TsPhysicsWorld([0, -9.81, 0]);
    try {
      const a = run(wasm);
      const b = run(ts);
      assert.ok(a.st.pos[1] > 0.42 && a.st.pos[1] < 0.62, `box landed on trimesh y=${a.st.pos[1]}`);
      assert.ok(a.hits >= 1, 'landing impact must emit Hit event');
      assert.ok(a.scrapes >= 1, 'sliding box must emit Scrape event');
      assert.ok(Math.abs(a.st.pos[0] - b.st.pos[0]) < 0.05, `WASM x=${a.st.pos[0]} vs TS x=${b.st.pos[0]}`);
      assert.ok(Math.abs(a.st.pos[1] - b.st.pos[1]) < 0.02, `WASM y=${a.st.pos[1]} vs TS y=${b.st.pos[1]}`);
    } finally {
      wasm.dispose();
      ts.dispose();
    }
  });

  it('plugs cleanly into PlajahPhysicsWorld via PhysicsBackendAdapter', () => {
    const adapter = createPlajahCorePhysicsAdapter({ gravity: [0, -20, 0], forceBackend: 'wasm' });
    const world = new PlajahPhysicsWorld({ gravity: [0, -20, 0], backend: adapter });
    try {
      assert.equal(world.backendName, 'plajah-physics-wasm');
      const { V, I } = makeFlatFloorMesh(15);
      adapter.addTrimesh('floor', V, I, 'concrete');
      const crate = world.addBody({
        id: 'crate_1',
        kind: 'dynamic',
        position: [0, 3, 0],
        mass: 4,
        restitution: 0.1,
        shape: { kind: 'box', halfExtents: [0.5, 0.5, 0.5] },
        surfaceTag: 'wood',
      });
      for (let i = 0; i < 90; i++) world.step(1 / 60);
      assert.ok(crate.position[1] >= 0.44 && crate.position[1] <= 0.62, `crate landed at y=${crate.position[1]}`);
      const hit = world.raycast([0, 6, 0], [0, -1, 0], 10);
      assert.ok(hit);
      assert.equal(hit.bodyId, 'crate_1');
      assert.equal(hit.surfaceTag, 'wood');
    } finally {
      adapter.dispose();
    }
  });
});

describe('Step 2 — Bonds, Fracture, Structural Support Graph (One Wall & One Building) & Debris Handoff', () => {
  it('cracks a brick wall on a weak hit, breaks it on a heavy hit, and drops unsupported upper blocks (WASM vs TS parity)', () => {
    const runWall = (w: CorePhysicsWorldLike) => {
      w.addBody({
        kind: 'static',
        position: [0, -0.5, 0],
        shape: { kind: 'box', halfExtents: [20, 0.5, 20] },
        materialId: MAT_CONCRETE,
      });
      const wall = buildDestructibleWall(w, { cols: 5, rows: 4, materialId: MAT_BRICK });
      const initialBonds = w.intactBondCount();

      // Weak hit: cracks mortar, breaks zero bonds, upper row stays held
      const weakBroken = w.applyDamageImpulse([0, 1.2, 0], 1.5, 650);
      const cracks = w.getContactEvents().filter((e) => e.kind === 'crack').length;

      // Heavy hit on the front face (z = +0.8): knocks middle bricks back so upper row collapses into the void
      const heavyBroken = w.applyDamageImpulse([0, 1.2, 0.8], 3.5, 22000);
      const breaks = w.getContactEvents().filter((e) => e.kind === 'break').length;

      const topCenter = wall.grid[3][2];
      const yBefore = w.readBodyState(topCenter)!.pos[1];
      w.stepN(1 / 60, 75);
      const stAfter = w.readBodyState(topCenter)!;
      return { initialBonds, weakBroken, cracks, heavyBroken, breaks, yBefore, yAfter: stAfter.pos[1], held: stAfter.structurallyHeld };
    };

    const wasm = new WasmPhysicsWorld([0, -9.81, 0]);
    const ts = new TsPhysicsWorld([0, -9.81, 0]);
    try {
      const a = runWall(wasm);
      const b = runWall(ts);

      assert.equal(a.weakBroken, 0);
      assert.ok(a.cracks > 0, 'weak hit should emit Crack events');
      assert.ok(a.heavyBroken >= 4, `heavy hit should break multiple bonds, got ${a.heavyBroken}`);
      assert.ok(a.breaks >= 4, 'heavy hit should emit Break events');
      assert.equal(a.held, false, 'severed top brick must detach');
      assert.ok(a.yAfter < a.yBefore - 0.8, `detached brick should fall: ${a.yBefore} -> ${a.yAfter}`);

      // Exact structural parity between Rust WASM and TypeScript fallback
      assert.equal(a.initialBonds, b.initialBonds);
      assert.equal(a.weakBroken, b.weakBroken);
      assert.equal(a.heavyBroken, b.heavyBroken);
      assert.ok(Math.abs(a.yAfter - b.yAfter) < 0.05, `wall collapse parity WASM=${a.yAfter} TS=${b.yAfter}`);
    } finally {
      wasm.dispose();
      ts.dispose();
    }
  });

  it('collapses a 3-story building when ground columns are cut and hands off light glass shards to GPU debris', () => {
    const w = new WasmPhysicsWorld([0, -9.81, 0]);
    try {
      w.addBody({
        kind: 'static',
        position: [0, -0.5, 0],
        shape: { kind: 'box', halfExtents: [30, 0.5, 30] },
        materialId: MAT_CONCRETE,
      });
      // Hand off detached glass panels below 1200 kg to GPU debris
      w.setDebrisMassThreshold(1200);
      const bldg = buildDestructibleBuilding(w, { stories: 3, footprint: [6, 6] });
      const roofY0 = w.readBodyState(bldg.roofIds[0])!.pos[1];

      // Cut the 4 ground-story columns off-center so they buckle outward and drop the upper floors
      const broken = w.applyDamageImpulse([0.4, 1.5, 0.4], 6.5, 36000);
      assert.ok(broken >= 8, `expected ground columns & panes to snap, broke ${broken}`);
      const handoffs = w.getDebrisHandoffs();
      assert.ok(handoffs.length > 0, 'small detached panes should emit GPU DebrisHandoffs');

      w.stepN(1 / 60, 120);
      const roofY1 = w.readBodyState(bldg.roofIds[0])!.pos[1];
      assert.ok(roofY1 < roofY0 - 2.0, `roof should drop significantly on collapse: ${roofY0} -> ${roofY1}`);
    } finally {
      w.dispose();
    }
  });
});

describe('Step 3 — Shared GPU/CPU Particles, Video Effect Render Mode, Modal Audio Bridge & Room Acoustics', () => {
  it('ingests physics contacts and debris handoffs, settles particles, and renders deterministic video frames', () => {
    assert.ok(PARTICLE_COMPUTE_WGSL.includes('@compute'));
    const ps = new PlajahParticleSystem({ maxParticles: 2048, mode: 'render', seed: 42, floorY: 0 });
    const spawned = ps.ingestContactEvents([
      {
        bodyA: 1, bodyB: 2, matA: MAT_STEEL, matB: MAT_CONCRETE, kind: 'hit',
        point: [0, 1.5, 0], normal: [0, 1, 0], normalImpulse: 40, tangentImpulse: 5,
        relativeSpeed: 9, tangentSpeed: 1, energy: 180, penetration: 0.01,
      },
    ]);
    assert.ok(spawned >= 5);
    ps.ingestDebrisHandoffs([
      { bodyId: 9, materialId: MAT_GLASS, pos: [0, 0.5, 0], vel: [0.2, -0.5, 0], angVel: [0, 0, 0], halfExtents: [0.05, 0.05, 0.05] },
    ]);
    for (let i = 0; i < 120; i++) ps.step(1 / 60);
    assert.ok(ps.settledCount > 0 || ps.aliveCount === 0, 'particles settle or expire cleanly');

    // Video export Render Mode: same seed & timeSec must produce byte-identical RGBA buffer
    const spec = {
      position: [0, 1, 0] as [number, number, number],
      normal: [0, 1, 0] as [number, number, number],
      speedMin: 2, speedMax: 6, spreadRad: 0.9, count: 64,
      lifeMin: 1, lifeMax: 2, sizeMin: 0.04, sizeMax: 0.1,
      cue: 'spark' as const, tintRgb: 0xffbb55,
    };
    const buf1 = new Uint8ClampedArray(64 * 64 * 4);
    const buf2 = new Uint8ClampedArray(64 * 64 * 4);
    const r1 = ps.renderEffectFrame(spec, 0.5, { seed: 1337, width: 64, height: 64, outRgba: buf1 });
    const r2 = ps.renderEffectFrame(spec, 0.5, { seed: 1337, width: 64, height: 64, outRgba: buf2 });
    assert.ok(r1.alive > 0);
    assert.equal(r1.hash, r2.hash);
    assert.deepEqual(buf1, buf2);

    // Pixels / Fabula `particleburst` video effect routed onto the shared particle core
    const fxA = renderParticleBurstOnSharedCore({ presetOrParams: 'sparks', timeSec: 0.4, width: 64, height: 64, seed: 2026, mode: 'render' });
    const fxB = renderParticleBurstOnSharedCore({ presetOrParams: 'sparks', timeSec: 0.4, width: 64, height: 64, seed: 2026, mode: 'render' });
    assert.ok(fxA.alive > 0, 'particleburst preset must emit live particles on shared core');
    assert.equal(fxA.hash, fxB.hash);
    assert.deepEqual(fxA.rgba, fxB.rgba);
  });

  it('opens acoustic transmission when a wall collapses and tracks head-rotated listener space', () => {
    const w = new WasmPhysicsWorld([0, -9.81, 0]);
    try {
      w.addBody({
        kind: 'static',
        position: [0, -0.5, 0],
        shape: { kind: 'box', halfExtents: [25, 0.5, 25] },
        materialId: MAT_CONCRETE,
      });
      // Solid brick wall between source (z = -3) and listener (z = +3)
      buildDestructibleWall(w, { origin: [0, 0, 0], cols: 6, rows: 4, materialId: MAT_BRICK });

      const before = traceAcousticPath(w, [0, 1.5, -3], [0, 1.5, 3]);
      assert.ok(before.occluderCount >= 1, 'intact wall must occlude direct sound path');
      assert.ok(before.transmissionGain < 0.25, `wall should muffle direct sound, got ${before.transmissionGain}`);
      assert.ok(before.lowpassHz < 4000, `wall should low-pass muffle sound, got ${before.lowpassHz}`);

      // Blast open the center of the wall and let fallen bricks clear the line of sight
      w.applyDamageImpulse([0, 1.2, 0], 3.2, 22000);
      w.stepN(1 / 60, 60);

      const after = traceAcousticPath(w, [0, 2.2, -3], [0, 2.2, 3]);
      assert.ok(after.transmissionGain > before.transmissionGain, `fallen wall must let sound through (${before.transmissionGain} -> ${after.transmissionGain})`);
      assert.ok(after.lowpassHz > before.lowpassHz);

      // Build modal audio frame & check VR head-tracked coordinate frame (+X right, +Y up, -Z front)
      const listener = { position: [0, 1.6, 3] as [number, number, number], forward: [0, 0, -1] as [number, number, number], up: [0, 1, 0] as [number, number, number] };
      const local = worldToListenerSpace([2, 1.6, 0], listener);
      assert.ok(Math.abs(local[0] - 2) < 1e-4 && Math.abs(local[2] - -3) < 1e-4);

      const soundFrame = buildSoundFrameFromContacts(
        w,
        [
          {
            bodyA: 1, bodyB: 2, matA: MAT_OAK, matB: MAT_CONCRETE, kind: 'break',
            point: [0, 2.2, -3], normal: [0, 1, 0], normalImpulse: 35, tangentImpulse: 2,
            relativeSpeed: 6, tangentSpeed: 0.4, energy: 120, penetration: 0,
          },
        ],
        listener,
      );
      assert.equal(soundFrame.strikes.length, 1);
      assert.equal(soundFrame.strikes[0].modalMaterial, 'wood');
      assert.ok(soundFrame.strikes[0].gain > 0);
    } finally {
      w.dispose();
    }
  });

  it('dispatches WebGpuParticleRunner compute pipeline with @workgroup_size(64) workgroups', () => {
    const ps = new PlajahParticleSystem({ maxParticles: 256, mode: 'live', seed: 9 });
    ps.colliders = [{ min: [-2, 0, -2], max: [2, 1, 2] }];
    const calls: string[] = [];
    let dispatchedX = 0;
    const mockDevice: MinimalGpuDevice = {
      createShaderModule: (d) => { assert.ok(d.code.includes('step_particles')); calls.push('shader'); return {}; },
      createComputePipeline: () => { calls.push('pipeline'); return { getBindGroupLayout: () => ({}) }; },
      createBuffer: (d) => { calls.push(`buf:${d.size}`); return { size: d.size, destroy: () => calls.push('destroy') }; },
      createBindGroup: () => { calls.push('bindGroup'); return {}; },
      createCommandEncoder: () => ({
        beginComputePass: () => ({
          setPipeline: () => {},
          setBindGroup: () => {},
          dispatchWorkgroups: (x) => { dispatchedX = x; },
          end: () => {},
        }),
        finish: () => ({}),
      }),
      queue: {
        writeBuffer: () => calls.push('write'),
        submit: () => calls.push('submit'),
      },
    };
    const runner = new WebGpuParticleRunner(mockDevice, ps, 8);
    const groups = runner.dispatchStep(1 / 60, 0, [0, -9.81, 0]);
    assert.equal(groups, 4); // 256 / 64
    assert.equal(dispatchedX, 4);
    assert.ok(calls.includes('shader') && calls.includes('pipeline') && calls.includes('submit'));
    runner.dispose();
  });
});

describe('Water Coupling — Archimedes Buoyancy & Wave Pushing (WASM vs TS Parity)', () => {
  it('floats oak wood and drifts with wave flow while steel sinks with hydrodynamic drag', () => {
    const run = (w: CorePhysicsWorldLike) => {
      const wood = w.addBody({
        kind: 'dynamic',
        position: [0, 0.2, 0],
        shape: { kind: 'box', halfExtents: [0.5, 0.4, 0.5] },
        materialId: MAT_OAK, // density 740 < water 1000 -> floats!
      });
      const steel = w.addBody({
        kind: 'dynamic',
        position: [3, 0.2, 0],
        shape: { kind: 'box', halfExtents: [0.5, 0.4, 0.5] },
        materialId: MAT_STEEL, // density 7850 > water 1000 -> sinks!
      });
      const surface = {
        heightAt: (x: number) => 0.5 + 0.12 * Math.sin(x * 0.5),
        normalAt: (): [number, number, number] => [0.05, 0.998, 0],
        flowAt: (): [number, number, number] => [1.5, 0, 0],
      };
      for (let i = 0; i < 120; i++) {
        stepWaterCoupling(w, [wood, steel], surface, 1 / 60);
        w.step(1 / 60);
      }
      return { wood: w.readBodyState(wood)!, steel: w.readBodyState(steel)! };
    };

    const wasm = new WasmPhysicsWorld([0, -9.81, 0]);
    const ts = new TsPhysicsWorld([0, -9.81, 0]);
    try {
      const a = run(wasm);
      const b = run(ts);
      assert.ok(a.wood.pos[1] > 0.1 && a.wood.pos[1] < 1.2, `oak should float near water y=0.5, got ${a.wood.pos[1]}`);
      assert.ok(a.wood.pos[0] > 0.5, `wave flow should push floating wood in +X, got x=${a.wood.pos[0]}`);
      assert.ok(a.steel.pos[1] < -2.0, `steel must sink in water, got y=${a.steel.pos[1]}`);
      assert.ok(Math.abs(a.wood.pos[1] - b.wood.pos[1]) < 0.02, `WASM/TS buoyancy parity ${a.wood.pos[1]} vs ${b.wood.pos[1]}`);
      assert.ok(Math.abs(a.steel.pos[1] - b.steel.pos[1]) < 0.05, `WASM/TS sink parity ${a.steel.pos[1]} vs ${b.steel.pos[1]}`);
    } finally {
      wasm.dispose();
      ts.dispose();
    }
  });
});

describe('Step 5 — Cloth (XPBD), Viscoelastic Flesh & Hair Strands with Camera LOD (WASM vs TS Parity)', () => {
  it('simulates XPBD cloth with wind, capsule collision, camera LOD, and WASM-vs-TS parity', () => {
    const cols = 6, rows = 6, n = cols * rows;
    const pts = new Float32Array(n * 3);
    const pins = new Float32Array(n);
    const maxD = new Float32Array(n).fill(0.8);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        pts[k * 3] = (i - 2.5) * 0.12;
        pts[k * 3 + 1] = 1.6 - j * 0.12;
        pts[k * 3 + 2] = 0;
        if (j === 0) pins[k] = 1; // top hem pinned
      }
    }
    const desc = { cols, rows, points: pts, pins, maxDist: maxD, drive: 0.5, stretchCompliance: 1e-4, bendCompliance: 0.02 };
    const cw = createCoreClothSim(desc, 'wasm');
    const ct = createCoreClothSim(desc, 'ts');
    try {
      assert.equal(cw.updateLodFromCamera([0, 1.5, 4]), 'full');
      assert.equal(ct.updateLodFromCamera([0, 1.5, 4]), 'full');
      const caps = [{ a: [0, 0.9, 0.18] as [number, number, number], b: [0, 1.5, 0.18] as [number, number, number], radius: 0.16 }];
      cw.setCapsules(caps); ct.setCapsules(caps);
      cw.setWind([0, 0, 5]); ct.setWind([0, 0, 5]);
      for (let i = 0; i < 45; i++) { cw.step(1 / 60); ct.step(1 / 60); }

      const outW = new Float32Array(n * 3);
      const outT = new Float32Array(n * 3);
      cw.readPositions(outW); ct.readPositions(outT);
      let maxDiff = 0;
      for (let i = 0; i < outW.length; i++) maxDiff = Math.max(maxDiff, Math.abs(outW[i] - outT[i]));
      assert.ok(maxDiff < 0.005, `cloth WASM vs TS max diff=${maxDiff}`);
      // Center hem is blocked cleanly outside the leg capsule (z=0.18, r=0.16), while unblocked outer corner swings with +Z wind
      const botMid = (rows - 1) * cols + 2;
      const botOuter = (rows - 1) * cols + (cols - 1);
      const distToCap = Math.hypot(outW[botMid * 3], outW[botMid * 3 + 2] - 0.18);
      assert.ok(distToCap >= 0.165, `capsule must block cloth penetration, dist=${distToCap}`);
      assert.ok(outW[botOuter * 3 + 2] > 0.08, `wind must deflect unblocked cloth hem, got z=${outW[botOuter * 3 + 2]}`);

      // Far camera snaps cloth to Frozen LOD (exact anchor positions)
      assert.equal(cw.updateLodFromCamera([0, 1.5, 50]), 'frozen');
      cw.step(1 / 60);
      cw.readPositions(outW);
      assert.ok(Math.abs(outW[botOuter * 3 + 2]) < 1e-5, 'frozen LOD locks cloth to skinned anchor');
    } finally {
      cw.dispose(); ct.dispose();
    }
  });

  it('simulates viscoelastic flesh regions with heel-strike shockwaves, far-LOD zeroing, and WASM-vs-TS parity', () => {
    const fw = createCoreFleshSystem('wasm');
    const ft = createCoreFleshSystem('ts');
    try {
      for (const f of [fw, ft]) {
        f.addRegion({ hz: 4.1, zeta: 0.24, maxSwing: 0.026, amount: 1.0 }); // chestL
        f.addRegion({ hz: 8.6, zeta: 0.24, maxSwing: 0.011, amount: 1.0 }); // calfL
      }
      const bones = new Float32Array([0.08, 1.35, 0.05, 0.10, 0.35, -0.02]);
      fw.step(1 / 60, bones); ft.step(1 / 60, bones);
      // Heel-strike shockwave + upward stride bounce
      fw.injectShockwave(1, [0, -0.35, 0.08]);
      ft.injectShockwave(1, [0, -0.35, 0.08]);
      for (let s = 0; s < 12; s++) {
        bones[1] = 1.35 + Math.sin(s * 0.4) * 0.06;
        fw.step(1 / 60, bones); ft.step(1 / 60, bones);
      }
      const dw = new Float32Array(6), dt = new Float32Array(6);
      fw.readDisplacements(dw); ft.readDisplacements(dt);
      assert.ok(Math.hypot(dw[0], dw[1], dw[2]) > 0.0005, 'chest flesh must react to torso stride');
      assert.ok(Math.hypot(dw[3], dw[4], dw[5]) <= 0.0115, 'calf tremor stays smoothly clamped to maxSwing');
      for (let i = 0; i < 6; i++) assert.ok(Math.abs(dw[i] - dt[i]) < 1e-4, `flesh WASM vs TS parity idx=${i}`);

      assert.equal(fw.updateLodFromCamera([0, 1, 0], [0, 1, 40]), 'frozen');
      fw.step(1 / 60, bones);
      fw.readDisplacements(dw);
      assert.equal(dw[1], 0, 'far LOD zeros soft-tissue displacement cleanly');
    } finally {
      fw.dispose(); ft.dispose();
    }
  });

  it('simulates articulated hair strands with length preservation, reduced-LOD interpolation, and WASM-vs-TS parity', () => {
    const strands = 8, segs = 6;
    const rest = new Float32Array(strands * segs * 3);
    for (let s = 0; s < strands; s++) {
      const a = (s / strands) * Math.PI * 2;
      for (let j = 0; j < segs; j++) {
        const o = (s * segs + j) * 3;
        rest[o] = Math.sin(a) * 0.11;
        rest[o + 1] = -j * 0.06;
        rest[o + 2] = Math.cos(a) * 0.11;
      }
    }
    const hw = createCoreHairSim({ strands, segsPerStrand: segs, restPoints: rest, stiffness: 0.35, damping: 4.0 }, 'wasm');
    const ht = createCoreHairSim({ strands, segsPerStrand: segs, restPoints: rest, stiffness: 0.35, damping: 4.0 }, 'ts');
    try {
      const headCap = [{ a: [0, 1.62, 0] as [number, number, number], b: [0, 1.72, 0] as [number, number, number], radius: 0.095 }];
      hw.setCapsules(headCap); ht.setCapsules(headCap);
      hw.setWind([4, 0, 0]); ht.setWind([4, 0, 0]);
      for (let i = 0; i < 30; i++) {
        hw.step(1 / 60, [0, 1.7, 0], [0, 0, 0, 1]);
        ht.step(1 / 60, [0, 1.7, 0], [0, 0, 0, 1]);
      }
      const pw = new Float32Array(strands * segs * 3);
      const pt = new Float32Array(strands * segs * 3);
      hw.readPositions(pw); ht.readPositions(pt);

      // Exact segment length preservation along strand 0
      for (let j = 1; j < segs; j++) {
        const a = (j - 1) * 3, b = j * 3;
        const len = Math.hypot(pw[b] - pw[a], pw[b + 1] - pw[a + 1], pw[b + 2] - pw[a + 2]);
        assert.ok(Math.abs(len - 0.06) < 1e-4, `hair segment ${j} length must stay 0.06 m, got ${len}`);
      }
      let maxDiff = 0;
      for (let i = 0; i < pw.length; i++) maxDiff = Math.max(maxDiff, Math.abs(pw[i] - pt[i]));
      assert.ok(maxDiff < 0.002, `hair WASM vs TS max diff=${maxDiff}`);

      // Reduced LOD (mid distance) interpolates odd strands cleanly
      assert.equal(hw.updateLodFromCamera([0, 1.7, 0], [0, 1.7, 20]), 'reduced');
      hw.step(1 / 60, [0, 1.7, 0], [0, 0, 0, 1]);
      hw.readPositions(pw);
      const tipOdd = (1 * segs + (segs - 1)) * 3;
      assert.ok(pw[tipOdd] > 0.08, 'reduced-LOD odd hair strand tracks wind sway from simulated neighbors');
    } finally {
      hw.dispose(); ht.dispose();
    }
  });
});

describe('Step 6 — NPU Micro-Models with Plain Fallback & Gain Gate', () => {
  it('defaults safely to plain analytical fallbacks and activates models only when benchmarked gain passes', () => {
    const npu = new PhysicsNpuPredictor();
    const samplePose = {
      elbowFlex: 0.6, kneeFlex: 0.8, hipFlex: 0.85, spineTwist: 0.5,
      shoulderLift: 0.4, anklePlant: 0.9, strideSpeedNorm: 0.95, muscleTone: 0.85,
    };
    const sampleWall = {
      hitHeightNorm: 0.12, hitOffsetX: 0, speedNorm: 0.85, massNorm: 1.2,
      brittleness: 0.6, aspectNorm: 1.1, priorDamage: 0.2, supportSpanNorm: 0.6,
    };

    // Before gain gate runs, plain analytical fallbacks are used automatically
    assert.deepEqual(npu.predictFleshPoseShape(samplePose), plainFleshPoseShape(samplePose));
    assert.deepEqual(npu.predictWallBreakPattern(sampleWall), plainWallBreakPattern(sampleWall));

    // Run gain evaluation against physical reference curves
    const gate = npu.evaluateAndGateModels();
    assert.ok(gate.flesh.modelRmse < gate.flesh.fallbackRmse, `flesh model RMSE (${gate.flesh.modelRmse}) should beat fallback (${gate.flesh.fallbackRmse})`);
    assert.ok(gate.wall.modelRmse < gate.wall.fallbackRmse, `wall model RMSE (${gate.wall.modelRmse}) should beat fallback (${gate.wall.fallbackRmse})`);
    assert.equal(gate.flesh.enabled, true);
    assert.equal(gate.wall.enabled, true);

    const wallPred = npu.predictWallBreakPattern(sampleWall);
    assert.ok(wallPred.upperCollapseRisk > 0.65, `low heavy hit should predict high upper collapse risk, got ${wallPred.upperCollapseRisk}`);
  });
});

describe('Step 3 Live Wiring — Real plajah_audio.wasm Modal/Spatial Synthesis & Pixels SharedParticleFxController', () => {
  it('synthesizes real spatialized modal PCM in plajah_audio.wasm that opens when a wall collapses and pans with head rotation', () => {
    const audioWasmBytes = fs.readFileSync(new URL('../services/melos/beats/engine/dsp/plajah_audio.wasm', import.meta.url));
    const audioExports = loadPlajahAudioWasmSync(audioWasmBytes);
    assert.ok(audioExports.pa_abi_version() >= 10, `expected modern plajah_audio.wasm ABI, got ${audioExports.pa_abi_version()}`);

    const world = new WasmPhysicsWorld([0, -9.81, 0]);
    const synth = new PhysicsModalAudioEngine(audioExports, { sampleRate: 48000, maxVoices: 6, layout: 'stereo' });
    try {
      world.addBody({ kind: 'static', position: [0, -0.5, 0], shape: { kind: 'box', halfExtents: [25, 0.5, 25] }, materialId: MAT_CONCRETE });
      const wall = buildDestructibleWall(world, { origin: [0, 0, 0], cols: 5, rows: 4, blockSize: [1.0, 0.8, 0.35], materialId: MAT_BRICK });

      const listener = { position: [0, 1.4, 5.0] as [number, number, number], forward: [0, 0, -1] as [number, number, number], up: [0, 1, 0] as [number, number, number] };
      const strikeEvent: ContactEvent = {
        bodyA: 0, bodyB: 1, matA: MAT_STEEL, matB: MAT_CONCRETE, kind: 'hit',
        point: [0, 1.4, -3.5], normal: [0, 1, 0],
        normalImpulse: 220, tangentImpulse: 10, relativeSpeed: 12, tangentSpeed: 0.5, energy: 950, penetration: 0.01,
      };

      const rmsOf = (ch: Float32Array) => {
        let sum = 0;
        for (let i = 0; i < ch.length; i++) {
          assert.ok(Number.isFinite(ch[i]), 'synthesized audio sample must be finite');
          sum += ch[i] * ch[i];
        }
        return Math.sqrt(sum / ch.length);
      };

      // 1. Behind intact brick wall -> muffled lower RMS
      const frameBlocked = buildSoundFrameFromContacts(world, [strikeEvent], listener);
      assert.ok(synth.triggerSoundFrame(frameBlocked, listener) >= 1);
      const pcmBlocked = synth.renderBlock(2048);
      const rmsBlocked = 0.5 * (rmsOf(pcmBlocked[0]) + rmsOf(pcmBlocked[1]));
      assert.ok(rmsBlocked > 1e-4, `expected audible muffled PCM through wall, got rms=${rmsBlocked}`);

      // 2. Smash the wall down and strike again -> direct line of sight opens real synthesized PCM loudness
      world.applyDamageImpulse([0, 1.2, 0], 3.5, 95_000);
      for (let i = 0; i < 65; i++) world.step(1 / 60);

      const synthOpen = new PhysicsModalAudioEngine(audioExports, { sampleRate: 48000, maxVoices: 6, layout: 'stereo' });
      try {
        const frameOpen = buildSoundFrameFromContacts(world, [strikeEvent], listener);
        assert.ok(synthOpen.triggerSoundFrame(frameOpen, listener) >= 1);
        const pcmOpen = synthOpen.renderBlock(2048);
        const rmsOpen = 0.5 * (rmsOf(pcmOpen[0]) + rmsOf(pcmOpen[1]));
        assert.ok(rmsOpen > rmsBlocked * 1.4, `collapsing wall must open synthesized PCM: open=${rmsOpen} blocked=${rmsBlocked}`);

        // 3. Head-tracked stereo panning: source at +X (right) when facing -Z -> Right ear louder;
        //    turn head 180 deg to face +Z -> source is now on Left -> Left ear louder!
        const rightStrike: ContactEvent = { ...strikeEvent, point: [4.0, 1.4, 5.0] };
        const synthPan = new PhysicsModalAudioEngine(audioExports, { sampleRate: 48000, maxVoices: 4, layout: 'stereo' });
        try {
          const facingNegZ = { position: [0, 1.4, 5.0] as [number, number, number], forward: [0, 0, -1] as [number, number, number], up: [0, 1, 0] as [number, number, number] };
          const facingPosZ = { position: [0, 1.4, 5.0] as [number, number, number], forward: [0, 0, 1] as [number, number, number], up: [0, 1, 0] as [number, number, number] };

          synthPan.triggerSoundFrame(buildSoundFrameFromContacts(world, [rightStrike], facingNegZ, { tracePaths: false }), facingNegZ);
          const panRight = synthPan.renderBlock(1024);
          assert.ok(rmsOf(panRight[1]) > rmsOf(panRight[0]) * 1.3, `source to right should pan to R channel: L=${rmsOf(panRight[0])} R=${rmsOf(panRight[1])}`);

          // Turn head 180° while the modal body is still ringing -> live spatial.rs re-pans to Left ear!
          synthPan.setListenerPose(facingPosZ);
          const panLeft = synthPan.renderBlock(1024);
          assert.ok(rmsOf(panLeft[0]) > rmsOf(panLeft[1]) * 1.3, `turning head 180° must re-pan ringing body to L channel: L=${rmsOf(panLeft[0])} R=${rmsOf(panLeft[1])}`);

          // 4. First-Order Ambisonics (4ch ACN/SN3D) + merged collapse rumble bus
          synthPan.setLayout('ambisonicFoa');
          assert.equal(synthPan.channelCount, 4);
          const manyContacts: ContactEvent[] = Array.from({ length: 30 }, (_, i) => ({
            ...strikeEvent,
            bodyA: i,
            bodyB: i + 1,
            point: [(i % 5) - 2, 1.0, -2.0],
            energy: 200 + i * 25,
          }));
          synthPan.triggerSoundFrame(buildSoundFrameFromContacts(world, manyContacts, facingNegZ, { maxVoices: 4, tracePaths: false }), facingNegZ);
          const foaPcm = synthPan.renderBlock(1024);
          assert.equal(foaPcm.length, 4);
          assert.ok(rmsOf(foaPcm[0]) > 1e-3, 'FOA W channel must carry non-zero collapse + rumble audio');
          let peak = 0;
          for (const ch of foaPcm) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
          assert.ok(peak <= 1.0, `soft-clip limiter must keep dense collapse <= 1.0, got ${peak}`);
        } finally {
          synthPan.dispose();
        }
      } finally {
        synthOpen.dispose();
      }
      assert.ok(wall.bodyIds.length === 20);
    } finally {
      synth.dispose();
      world.dispose();
    }
  });

  it('drives Pixels/Fabula SharedParticleFxController in Live Mode and deterministic Render Mode', () => {
    const ctrlA = new SharedParticleFxController();
    const ctrlB = new SharedParticleFxController();
    const params = [0.5, 0.65, 0.9, 70, 1.2, 1.2, 2.5, 0.07]; // 'sparks' preset vector

    // Render Mode: byte-identical RGBA frames across independent instances
    const r1 = ctrlA.renderNodeRgba('node-burst-1', params, 320, 180, 0.45, { mode: 'render', seed: 777 });
    const r2 = ctrlB.renderNodeRgba('node-burst-1', params, 320, 180, 0.45, { mode: 'render', seed: 777 });
    assert.ok(r1.alive > 20, `expected >20 live particles in Render Mode, got ${r1.alive}`);
    assert.equal(r1.hash, r2.hash, 'Render Mode frame hashes must match exactly');
    assert.deepEqual(r1.rgba, r2.rgba, 'Render Mode RGBA pixel buffers must be byte-identical');

    // Live Mode: continuous forward stepping advances cleanly and resets cleanly on backward scrub
    const l1 = ctrlA.renderNodeRgba('node-live-1', params, 320, 180, 0.1, { mode: 'live', seed: 99 });
    const l2 = ctrlA.renderNodeRgba('node-live-1', params, 320, 180, 0.15, { mode: 'live', seed: 99 });
    const lScrub = ctrlA.renderNodeRgba('node-live-1', params, 320, 180, 0.1, { mode: 'live', seed: 99 });
    assert.ok(l1.alive > 0 && l2.alive > 0 && lScrub.alive > 0);
    assert.notEqual(l1.hash, l2.hash, 'Live Mode should evolve frame to frame');
    assert.equal(l1.hash, lScrub.hash, 'Scrubbing backward in Live Mode should reset cleanly to matching frame');
    ctrlA.reset();
    ctrlB.reset();
  });
});

describe('Step 2 & Step 4 Joint Integration — Instanced Destruction Batcher & Live Apex Bridge', () => {
  it('draws a collapsing 3-story building in fixed per-material draw calls (0 added draws on collapse) and hides GPU debris handoffs', () => {
    const world = new WasmPhysicsWorld([0, -9.81, 0]);
    const batcher = new DestructionInstanceBatcher({ maxPerMaterial: 256 });
    try {
      world.addBody({ kind: 'static', position: [0, -0.5, 0], shape: { kind: 'box', halfExtents: [30, 0.5, 30] }, materialId: MAT_CONCRETE });
      const bldg = buildDestructibleBuilding(world, { origin: [0, 0, 0], stories: 3, footprint: [4.5, 4.5], storyHeight: 3.0 });

      for (const id of bldg.columnIds) batcher.registerPiece(id, MAT_STEEL, [0.3, 1.5, 0.3]);
      for (const id of bldg.slabIds) batcher.registerPiece(id, MAT_CONCRETE, [2.25, 0.16, 2.25]);
      for (const id of bldg.windowIds) batcher.registerPiece(id, MAT_GLASS, [2.0, 1.2, 0.008]);
      for (const id of bldg.roofIds) batcher.registerPiece(id, MAT_OAK, [2.25, 0.16, 2.25]);

      const s0 = batcher.syncFromPhysicsWorld(world);
      assert.equal(s0.drawCalls, 4, `expected 4 material draw calls (steel, concrete, glass, oak), got ${s0.drawCalls}`);
      assert.equal(s0.totalPieces, bldg.columnIds.length + bldg.slabIds.length + bldg.windowIds.length + bldg.roofIds.length);

      // Snapshot top roof slab Y from the InstancedMesh matrix (column-major translation Y = index 13)
      const concreteMesh = batcher.getMaterialBatch(MAT_CONCRETE)!;
      const topSlot = bldg.slabIds.length - 1;
      const roofY0 = (concreteMesh.instanceMatrix.array as Float32Array)[topSlot * 16 + 13];

      world.setDebrisMassThreshold(1200);
      // Cut the ground columns and collapse the building
      world.applyDamageImpulse([0, 1.2, 0], 5.5, 240_000);
      let handoffsTotal = 0;
      const drainHandoffs = () => {
        for (const h of world.getDebrisHandoffs()) {
          batcher.removePiece(h.bodyId);
          handoffsTotal++;
        }
      };
      drainHandoffs();
      for (let i = 0; i < 65; i++) {
        world.step(1 / 60);
        drainHandoffs();
      }
      const s1 = batcher.syncFromPhysicsWorld(world);
      const roofY1 = (concreteMesh.instanceMatrix.array as Float32Array)[topSlot * 16 + 13];

      assert.equal(s1.drawCalls, 4, 'building collapse must NOT add any draw calls');
      assert.ok(roofY1 < roofY0 - 0.8, `instanced roof matrix must drop with collapse: ${roofY0} -> ${roofY1}`);
      assert.ok(handoffsTotal > 0 && s1.hiddenPieces >= handoffsTotal, `glass debris handoffs must be hidden cleanly: handoffs=${handoffsTotal} hidden=${s1.hiddenPieces}`);
    } finally {
      batcher.dispose();
      world.dispose();
    }
  });

  it('runs Apex crush, GPU-mirrored shrapnel, and CARS.kestrel on the Rust/WASM physics core with intact Apex performance', () => {
    // 1. Apex crushPlane + campbellCrush run through Rust/WASM SIMD (`plajah_physics.wasm` is live)
    const d = apexCampbellCrush(45_000, 1.4, 'front');
    assert.ok(d > 0.1 && d < 0.85, `Apex Campbell depth expected 0.1..0.85, got ${d}`);
    const hood = new Float32Array([0, 0.5, 2.7, 0.2, 0.5, 2.7, -0.2, 0.5, 2.7, 0, 0.5, 1.2]);
    const moved = apexCrushPlane(hood, { px: 0, py: 0.5, pz: 2.7, dx: 0, dy: 0, dz: -1, depth: 0.25, radius: 0.6, buckle: 0 });
    assert.equal(moved, 3);
    assert.equal(hood[11], Math.fround(1.2), 'deep vertex stays untouched');

    // 2. Apex Shrapnel mirrors small shards into shared PlajahParticleSystem
    const ps = new PlajahParticleSystem({ maxParticles: 1024, mode: 'render', seed: 11 });
    const shrap = new ApexShrapnel(128, 7);
    shrap.attachGpuParticles(ps);
    const nCpu = shrap.burst(0, 0.8, 0, 1, 0, 0, 0, 14, [0xd02020, 0x2040d0]);
    assert.ok(nCpu > 15 && shrap.gpuParticlesSpawned > 30, `expected GPU mirrored shards > 30, got ${shrap.gpuParticlesSpawned}`);

    // 3. Apex CARS.kestrel runs on compiled Rust/WASM 360 Hz vehicle solver & Apex measurePerformance stays intact
    const perfSim = measurePerformance(CARS.kestrel, 'simulation');
    assert.ok(perfSim.zeroTo100 > 3 && perfSim.zeroTo100 < 5, `Apex Kestrel 0-100 preserved: ${perfSim.zeroTo100}s`);
    const coreKestrel = createCoreApexVehicle(CARS.kestrel, { forceBackend: 'wasm' });
    try {
      for (let i = 0; i < 240; i++) {
        coreKestrel.step({ dt: 1 / 60, throttle: 1, brake: 0, steer: 0, absOn: true, tcsOn: true });
      }
      const st = coreKestrel.readState();
      assert.ok(st.speedU > 26 && st.gear >= 2, `WASM Kestrel 4.0s launch expected >26 m/s & gear>=2, got v=${st.speedU} gear=${st.gear}`);
    } finally {
      coreKestrel.dispose();
    }
  });
});

describe('Step 4 — Sheet-Metal Campbell Crush, Shrapnel-to-GPU & 4-Wheel Pacejka Vehicle (WASM vs TS Parity)', () => {
  it('evaluates Campbell crush & inverse energy identically in WASM and TS for steel and aluminium', () => {
    for (const mat of [MAT_STEEL, MAT_ALUMINIUM] as const) {
      for (const zone of ['front', 'rear', 'left', 'right'] as const) {
        const energy = 65_000;
        const width = 1.4;
        const dw = campbellCrush(energy, width, zone, mat, 'wasm');
        const dt = campbellCrush(energy, width, zone, mat, 'ts');
        assert.ok(Math.abs(dw - dt) < 1e-5, `campbellCrush mismatch (${zone}/${mat}): wasm=${dw} ts=${dt}`);
        assert.ok(dw > 0.05, `expected non-trivial crush depth, got ${dw}`);

        // Inverse energy round-trip below maxDepth
        const probeDepth = dw * 0.5;
        const ew = campbellEnergy(probeDepth, width, zone, mat, 'wasm');
        const et = campbellEnergy(probeDepth, width, zone, mat, 'ts');
        assert.ok(Math.abs(ew - et) < 1e-1, `campbellEnergy mismatch: wasm=${ew} ts=${et}`);
        const dRound = campbellCrush(ew, width, zone, mat, 'wasm');
        assert.ok(Math.abs(dRound - probeDepth) < 1e-4, `round-trip depth mismatch: ${dRound} vs ${probeDepth}`);
      }
    }
    // Aluminium folds deeper than steel for the same impact energy
    const dSteel = campbellCrush(50_000, 1.2, 'front', MAT_STEEL, 'wasm');
    const dAlu = campbellCrush(50_000, 1.2, 'front', MAT_ALUMINIUM, 'wasm');
    assert.ok(dAlu > dSteel * 1.15, `aluminium (${dAlu}) should crush deeper than steel (${dSteel})`);
    assert.equal(zoneOf(0.1, 2.0), 'front');
    assert.equal(zoneOf(0.1, -2.0), 'rear');
    assert.equal(zoneOf(1.2, 0.2), 'left');
    assert.equal(zoneOf(-1.2, 0.2), 'right');
  });

  it('folds a multi-hundred-vertex sheet-metal mesh identically in WASM and TS without disturbing deep vertices', () => {
    // 20x15 front hood/bumper grid (300 vertices) + 40 rear cabin vertices far behind the impact plane
    const verts: number[] = [];
    for (let iy = 0; iy < 15; iy++) {
      for (let ix = 0; ix < 20; ix++) {
        verts.push((ix - 9.5) * 0.09, 0.35 + iy * 0.045, 2.15 - iy * 0.015);
      }
    }
    const rearStart = verts.length;
    for (let i = 0; i < 40; i++) {
      verts.push((i % 8 - 3.5) * 0.2, 0.6 + Math.floor(i / 8) * 0.15, -1.5);
    }
    const orig = new Float32Array(verts);
    const posWasm = new Float32Array(orig);
    const posTs = new Float32Array(orig);

    const opts = {
      point: [0.05, 0.55, 2.15] as [number, number, number],
      direction: [0, 0, -1] as [number, number, number],
      depth: 0.42,
      radius: 0.78,
      buckle: 0.09,
      outer: 0.35,
    };
    const movedW = crushPlaneCore(posWasm, { ...opts, forceBackend: 'wasm' });
    const movedT = crushPlaneCore(posTs, { ...opts, forceBackend: 'ts' });
    assert.equal(movedW, movedT, `moved vertex count must match: wasm=${movedW} ts=${movedT}`);
    assert.ok(movedW > 80, `expected >80 vertices folded, got ${movedW}`);

    let maxDiff = 0;
    for (let i = 0; i < posWasm.length; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(posWasm[i] - posTs[i]));
    }
    assert.ok(maxDiff < 1e-4, `crushPlane WASM vs TS max vertex diff=${maxDiff}`);

    // Deep rear vertices must remain 100% untouched
    for (let i = rearStart; i < orig.length; i++) {
      assert.equal(posWasm[i], orig[i], `rear vertex float ${i} should not move`);
    }
  });

  it('bends and detaches hinged panels and routes shrapnel bursts into the shared GPU/CPU particle system', () => {
    const hood = {
      spec: {
        id: 'front-hood',
        zone: 'front' as const,
        bendAt: 0.12,
        detachAt: 0.48,
        hingeAxis: [1, 0, 0] as [number, number, number],
        maxBendRad: 0.65,
        massKg: 18,
        halfExtents: [0.72, 0.04, 0.68] as [number, number, number],
      },
      bendRad: 0,
      detached: false,
    };

    const r1 = stepDetachablePanel(hood, 0.25, 20_000);
    assert.equal(r1.detached, false);
    assert.ok(r1.bendRad > 0.2, `panel should bend at 0.25 m crush, got ${r1.bendRad}`);

    const r2 = stepDetachablePanel(hood, 0.52, 60_000);
    assert.equal(r2.justDetached, true);
    assert.equal(r2.detached, true);

    const psA = new PlajahParticleSystem({ maxParticles: 2048, mode: 'render', seed: 4242 });
    const psB = new PlajahParticleSystem({ maxParticles: 2048, mode: 'render', seed: 4242 });
    const burst = {
      worldPoint: [0, 0.7, 2.1] as [number, number, number],
      worldNormal: [0, 0.25, 1] as [number, number, number],
      impactSpeed: 18,
      energyJ: 55_000,
      paintRgb: 0xd02626,
      glassHit: true,
      trimHit: true,
      detachedPanels: [{ spec: hood.spec, worldPos: [0, 0.9, 1.5] as [number, number, number], carrierVel: [0, 0, 12] as [number, number, number] }],
    };
    const outA = emitShrapnelBurstToParticles(psA, burst);
    const outB = emitShrapnelBurstToParticles(psB, burst);
    assert.ok(outA.gpuParticlesSpawned >= 90, `expected >=90 shrapnel particles, got ${outA.gpuParticlesSpawned}`);
    assert.equal(outA.heavyPanels.length, 1);
    assert.equal(outA.heavyPanels[0].id, 'front-hood');
    assert.ok(outA.heavyPanels[0].vel[1] > 1.5, 'detached heavy panel should receive upward kick');

    psA.step(1 / 60);
    psB.step(1 / 60);
    assert.deepEqual(psA.data, psB.data, 'Render Mode shrapnel burst must be bit-identical across runs');
  });

  it('simulates 360 Hz 4-wheel Pacejka launch, gear shifts, ABS braking, and cornering with tight WASM-vs-TS parity', () => {
    const params = defaultSportsVehicleParams();
    const vw = createFourWheelVehicle(params, { forceBackend: 'wasm' });
    const vt = createFourWheelVehicle(params, { forceBackend: 'ts' });
    try {
      // Phase 1: Full-throttle launch for 5.0 seconds (300 frames at 60 Hz = 1,800 internal 360 Hz substeps)
      for (let i = 0; i < 300; i++) {
        vw.step({ dt: 1 / 60, throttle: 1, brake: 0, steer: 0, absOn: true, tcsOn: true });
        vt.step({ dt: 1 / 60, throttle: 1, brake: 0, steer: 0, absOn: true, tcsOn: true });
      }
      const swLaunch = vw.readState();
      const stLaunch = vt.readState();
      assert.ok(swLaunch.speedU > 24 && swLaunch.speedU < 45, `realistic 5.0s launch speed expected (24..45 m/s), got ${swLaunch.speedU}`);
      assert.ok(swLaunch.gear >= 2, `auto gearbox should upshift past 1st gear, got gear ${swLaunch.gear}`);
      assert.equal(swLaunch.gear, stLaunch.gear, `gear parity mismatch: wasm=${swLaunch.gear} ts=${stLaunch.gear}`);
      assert.ok(Math.abs(swLaunch.speedU - stLaunch.speedU) < 1e-3, `launch speed parity: wasm=${swLaunch.speedU} ts=${stLaunch.speedU}`);
      assert.ok(Math.abs(swLaunch.z - stLaunch.z) < 2e-3, `launch distance parity: wasm=${swLaunch.z} ts=${stLaunch.z}`);

      // Phase 2: Steady-state high-speed cornering (0.35 steer + partial throttle) for 1.5 seconds
      for (let i = 0; i < 90; i++) {
        vw.step({ dt: 1 / 60, throttle: 0.45, brake: 0, steer: 0.35, absOn: true, tcsOn: true });
        vt.step({ dt: 1 / 60, throttle: 0.45, brake: 0, steer: 0.35, absOn: true, tcsOn: true });
      }
      const swTurn = vw.readState();
      const stTurn = vt.readState();
      const wheelsW = vw.readWheels();
      const wheelsT = vt.readWheels();
      assert.ok(Math.abs(swTurn.yawRate) > 0.25, `car should yaw smoothly in corner, got yawRate=${swTurn.yawRate}`);
      assert.ok(Math.abs(swTurn.roll) > 0.005, `sprung chassis should roll under lateral G, got roll=${swTurn.roll}`);
      assert.ok(Math.abs(swTurn.yaw - stTurn.yaw) < 2e-3, `corner yaw parity: wasm=${swTurn.yaw} ts=${stTurn.yaw}`);
      assert.ok(Math.abs(swTurn.x - stTurn.x) < 5e-3, `corner X parity: wasm=${swTurn.x} ts=${stTurn.x}`);
      assert.ok(Math.abs(wheelsW[0].fz - wheelsT[0].fz) < 1.0, `FL normal load parity: wasm=${wheelsW[0].fz} ts=${wheelsT[0].fz}`);

      // Phase 3: Full ABS emergency braking for 2.0 seconds
      const vBeforeBrake = swTurn.speedU;
      for (let i = 0; i < 120; i++) {
        vw.step({ dt: 1 / 60, throttle: 0, brake: 1, steer: 0, absOn: true, tcsOn: true });
        vt.step({ dt: 1 / 60, throttle: 0, brake: 1, steer: 0, absOn: true, tcsOn: true });
      }
      const swBrake = vw.readState();
      const stBrake = vt.readState();
      assert.ok(swBrake.speedU < vBeforeBrake - 15, `ABS braking should decelerate sharply: ${vBeforeBrake} -> ${swBrake.speedU}`);
      assert.ok(Math.abs(swBrake.speedU - stBrake.speedU) < 5e-3, `braking speed parity: wasm=${swBrake.speedU} ts=${stBrake.speedU}`);
    } finally {
      vw.dispose();
      vt.dispose();
    }
  });
});

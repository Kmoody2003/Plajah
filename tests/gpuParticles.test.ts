// tests/gpuParticles.test.ts
// Unit & WGSL contract verification for Playkit Step 6 Unified GPU Particle System (playkit/render/gpuParticles.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GPU_PARTICLE_SPAWN_WGSL,
  GPU_PARTICLE_TIERS,
  GPU_PARTICLE_WGSL,
  MAX_GLOW_CLUSTERS,
  PARTICLE_FLOATS,
  ParticleAirCoupler,
  evaluateSparkCoolingRgb,
  packParticleKindRot,
  particleTierConfig,
  unpackParticleKindRot,
} from '../playkit/render/gpuParticles';
import { MAX_AIR_EMITTERS, type AirEmitter } from '../playkit/render/airVolume';

test('Device-scaled GPU particle tiers scale monotonically from mobile low to desktop ultra', () => {
  const low = particleTierConfig('low');
  const med = particleTierConfig('medium');
  const high = particleTierConfig('high');
  const ultra = particleTierConfig('ultra');
  assert.ok(low.capacity < med.capacity && med.capacity < high.capacity && high.capacity < ultra.capacity);
  assert.ok(low.spawnRateScale < med.spawnRateScale && med.spawnRateScale < high.spawnRateScale && high.spawnRateScale < ultra.spawnRateScale);
  assert.equal(GPU_PARTICLE_TIERS.high.capacity % 64, 0, 'Workgroup size 64 alignment');
  assert.equal(PARTICLE_FLOATS % 4, 0, 'std430 vec4f alignment');
});

test('Particle kind + rotation bit-free packing roundtrips cleanly across all 5 optical kinds', () => {
  for (let kind = 0; kind <= 4; kind++) {
    for (const rot of [-1.25, 0, 0.785, Math.PI, 6.2, 12.9]) {
      const packed = packParticleKindRot(kind, rot);
      const out = unpackParticleKindRot(packed);
      assert.equal(out.kind, kind);
      const expected = ((rot % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      assert.ok(Math.abs(out.rot - expected) < 1e-6);
    }
  }
});

test('Physical blackbody spark cooling transitions from hot white-yellow to deep crimson and dark', () => {
  const fresh = evaluateSparkCoolingRgb(1.0);
  const mid = evaluateSparkCoolingRgb(0.45);
  const dying = evaluateSparkCoolingRgb(0.05);
  assert.ok(fresh[0] > 3.0 && fresh[1] > 2.0 && fresh[2] > 1.0, 'Fresh metal spark is incandescent white-yellow');
  assert.ok(mid[0] > mid[1] && mid[1] > mid[2], 'Mid-life spark cools toward orange');
  assert.ok(dying[0] < mid[0] && dying[2] < 0.05, 'Dying spark fades to dim crimson');
});

test('ParticleAirCoupler thickens AirVolume with smoke clusters and injects colored glow lights', () => {
  const coupler = new ParticleAirCoupler(MAX_AIR_EMITTERS);
  coupler.addSmoke(10, 1, 20, 3.0, 0.05, 1.8, 2.0, -1.0);
  coupler.addSmoke(10.6, 1.1, 20.4, 3.0, 0.04, 1.8, 2.0, -1.0); // merges smoothly into first cluster
  coupler.addGlow(12, 1.5, 22, 6.0, 0.4, 0.9, 3.5, 0.6); // e.g. arcane cyan-blue magic burst or flame

  const out: AirEmitter[] = [];
  const counts = coupler.fillAirEmitters(out);
  assert.equal(counts.smoke, 1, 'Nearby smoke spawns coalesce into one smooth cluster');
  assert.equal(counts.glow, 1, 'Glow burst creates luminous AirEmitter');
  assert.equal(out.length, 2);

  const smokeE = out.find((e) => e.density > 0)!;
  const glowE = out.find((e) => e.b > 0)!;
  assert.ok(smokeE.density > 0.03, 'Merged smoke cluster thickens AirVolume density cleanly without over-fogging');
  assert.ok(glowE.b > glowE.r && glowE.density === 0, 'Glow burst emits pure colored light into AirVolume');

  const glowBuf = new Float32Array(MAX_GLOW_CLUSTERS * 8);
  const packedN = coupler.packGlowLights(glowBuf, 0);
  assert.equal(packedN, 1);
  assert.ok(glowBuf[6] > glowBuf[4], 'Glow light RGB packed for GPU particle-to-smoke lighting');

  // Step 0.8 s in realistic 0.1 s ticks -> glow (0.6 s life) expires cleanly while smoke (1.8 s) drifts and persists!
  for (let k = 0; k < 8; k++) coupler.step(0.1, 4.0, 0.0);
  const after = coupler.fillAirEmitters(out);
  assert.equal(after.glow, 0);
  assert.equal(after.smoke, 1);
  assert.ok(out[0].x > 10.2, 'Smoke cluster advects with wind');
  assert.ok(out[0].radius > 3.2, 'Smoke cluster expands softly over time');
});

test('Step 6 WGSL shaders contain required Radiance, CloudShade, AirVolume & indirect compaction bindings', () => {
  assert.ok(GPU_PARTICLE_SPAWN_WGSL.includes('fn injectSpawns'));
  assert.ok(GPU_PARTICLE_WGSL.includes('fn simulateAndLight'));
  assert.ok(GPU_PARTICLE_WGSL.includes('pkCloudShade('), 'Particles evaluate Step 1 cloud shade');
  assert.ok(GPU_PARTICLE_WGSL.includes('nightPattern('), 'Particles evaluate Step 5 ECE headlights & lamps');
  assert.ok(GPU_PARTICLE_WGSL.includes('nightBounce('), 'Particles evaluate bounced street light');
  assert.ok(GPU_PARTICLE_WGSL.includes('evalParticleGlowLights('), 'Glowing spells/sparks light nearby smoke');
  assert.ok(GPU_PARTICLE_WGSL.includes('airAccum'), 'Particles read shared Step 3 AirVolume');
  assert.ok(GPU_PARTICLE_WGSL.includes('atomicAdd(&drawArgs.instanceCount, 1u)'), 'Indirect draw compaction active');
  assert.ok(MAX_AIR_EMITTERS >= 16, 'AirVolume expanded for simultaneous smoke + glow clusters');
});

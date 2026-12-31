import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MATERIAL_ACOUSTICS,
  SURFACE_ACOUSTICS,
  computeDoorAcoustics,
  computeModalImpact,
  computeSurfaceRollingParams,
  type AcousticMaterialId,
  type SurfaceAcousticId,
} from '../playkit/audio/modalMaterials';
import {
  ENGINE_TOPOLOGIES,
  ENGINE_TOPOLOGY_ORDER,
  EXHAUST_SETUPS,
  MAX_SPATIAL_ENGINES,
  PhysicalAcousticDspCore,
  SpatialVehicleDspCore,
  buildPhysicalAudioWorkletSource,
  type EngineTopologyId,
  type ExhaustSetupId,
  type PhysicalAcousticControlFrame,
} from '../playkit/audio/engineAcoustics';
import { PlaykitPhysicalAudioEngine } from '../playkit/audio/physicalAudioEngine';
import { inferPhysicalEngineProfile } from '../games/apex/src/audio';
import { SCHEMATIC_TIMING, SchematicClock } from '../playkit/render/schematicData';
import { framePace, ownFrame } from '../games/apex/src/carLoadFast';
import type { CarSpec } from '../games/apex/src/manufacturers';

function makeFrame(overrides: Partial<PhysicalAcousticControlFrame> = {}): PhysicalAcousticControlFrame {
  return {
    rpm: 4600,
    idleRpm: 800,
    redlineRpm: 7600,
    throttle: 0.75,
    brake: 0,
    gear: 3,
    speedMps: 38,
    turboBoost: 0.4,
    shiftCut: 1,
    cabinMix: 0,
    windMps: 4,
    roarGain: 0.5,
    roarHz: 180,
    gritGain: 0.25,
    gritHz: 1200,
    ribHz: 0,
    ribGain: 0,
    wetSprayGain: 0,
    wetSprayHz: 2200,
    screechHz: 950,
    screechGain: 0,
    screechWobbleHz: 20,
    engineMix: 0.7,
    sfxMix: 0.7,
    ...overrides,
  };
}

test('all 12 Playkit engine topologies & 6 exhaust setups synthesize bounded, non-zero finite audio', () => {
  const topologies = Object.keys(ENGINE_TOPOLOGIES) as EngineTopologyId[];
  const exhausts = Object.keys(EXHAUST_SETUPS) as ExhaustSetupId[];
  assert.equal(topologies.length, 12);
  assert.equal(exhausts.length, 6);

  for (const top of topologies) {
    const dsp = new PhysicalAcousticDspCore(48000);
    const exh: ExhaustSetupId = top === 'electric' ? 'ev-silent' : 'sport-dual';
    dsp.configure(top, exh, top === 'electric' ? 'electric' : 'na');
    const f = makeFrame({ rpm: top === 'electric' ? 6000 : 5200 });
    let energy = 0;
    for (let i = 0; i < 1024; i++) {
      const [eng, sfx] = dsp.stepSample(f);
      assert.ok(Number.isFinite(eng) && eng >= -1 && eng <= 1, `${top} eng out of range: ${eng}`);
      assert.ok(Number.isFinite(sfx) && sfx >= -1 && sfx <= 1, `${top} sfx out of range: ${sfx}`);
      energy += eng * eng;
    }
    const rms = Math.sqrt(energy / 1024);
    assert.ok(rms > 0.01, `${top} RMS too quiet: ${rms}`);
  }
});

test('exhaust geometry & firing order produce measurable acoustic differences (straight-pipe vs muffled; cabin vs exterior)', () => {
  const runRmsAndHf = (top: EngineTopologyId, exh: ExhaustSetupId, cabinMix: number): { rms: number; hfDiff: number } => {
    const dsp = new PhysicalAcousticDspCore(48000);
    dsp.configure(top, exh, 'na');
    const f = makeFrame({ rpm: 5800, throttle: 0.9, cabinMix });
    let sumSq = 0;
    let diffSq = 0;
    let prev = 0;
    for (let i = 0; i < 2048; i++) {
      const [eng] = dsp.stepSample(f);
      if (i >= 512) {
        sumSq += eng * eng;
        const d = eng - prev;
        diffSq += d * d;
      }
      prev = eng;
    }
    return { rms: Math.sqrt(sumSq / 1536), hfDiff: Math.sqrt(diffSq / 1536) };
  };

  const stock = runRmsAndHf('v8-crossplane', 'stock-muffled', 0);
  const straight = runRmsAndHf('v8-crossplane', 'titanium-straight', 0);
  assert.ok(straight.rms > stock.rms, `titanium-straight (${straight.rms}) should be louder than stock-muffled (${stock.rms})`);
  assert.ok(straight.hfDiff > stock.hfDiff * 1.15, 'titanium-straight should have crisper high-frequency exhaust bite than stock-muffled');

  const exterior = runRmsAndHf('v10', 'valved-active', 0);
  const cabin = runRmsAndHf('v10', 'valved-active', 0.9);
  assert.ok(cabin.hfDiff < exterior.hfDiff, 'enclosed interior cabinMix should attenuate high-frequency harshness vs exterior');
});

test('exhaust backfire impulse produces a sharp detonation spike through the exhaust resonator and decays cleanly', () => {
  const dsp = new PhysicalAcousticDspCore(48000);
  dsp.configure('v8-flatplane', 'titanium-straight', 'turbo');
  const coastFrame = makeFrame({ rpm: 5400, throttle: 0.02, engineMix: 0.8 });

  let basePeak = 0;
  for (let i = 0; i < 1500; i++) {
    const [eng] = dsp.stepSample(coastFrame);
    if (i > 600) basePeak = Math.max(basePeak, Math.abs(eng));
  }

  dsp.triggerBackfire(1.0, 1.05, 1);
  let popPeak = 0;
  for (let i = 0; i < 1200; i++) {
    const [eng] = dsp.stepSample(coastFrame);
    assert.ok(Number.isFinite(eng) && eng >= -1 && eng <= 1);
    popPeak = Math.max(popPeak, Math.abs(eng));
  }
  assert.ok(popPeak > basePeak * 1.35, `backfire peak (${popPeak.toFixed(3)}) must clearly surge above coasting (${basePeak.toFixed(3)})`);
});

test('ground-surface acoustics adapt automatically across all 8 surfaces, wetness, kerbs, bridges, and airborne state', () => {
  const surfaces = Object.keys(SURFACE_ACOUSTICS) as SurfaceAcousticId[];
  assert.equal(surfaces.length, 8);

  const dry = computeSurfaceRollingParams('asphalt-dry', 35, 0.0, 0.55, 0.8);
  const wet = computeSurfaceRollingParams('asphalt-dry', 35, 0.85, 0.55, 0.8);
  assert.ok(wet.wetSprayGain > 0.4 && dry.wetSprayGain === 0, 'wet road should automatically trigger hydro-spray hiss');
  assert.ok(wet.screechGain < dry.screechGain * 0.65, 'wet surface must damp tire screech vs dry asphalt');
  assert.ok(wet.screechHz < dry.screechHz, 'wet surface must lower tire screech pitch');

  const kerb = computeSurfaceRollingParams('kerb-rumble', 27.5, 0, 0.1, 0.7);
  assert.ok(Math.abs(kerb.ribHz - 27.5 / 0.55) < 0.01, `kerb rib Hz must lock to v/spacing (got ${kerb.ribHz})`);
  assert.ok(kerb.ribGain > 0.5, 'kerb rumble gain must be prominent');

  const bridge = computeSurfaceRollingParams('concrete-bridge', 36, 0, 0.05, 0.7);
  assert.ok(bridge.ribHz >= 3 && bridge.ribGain > 0.3, 'concrete bridge expansion joints must pulse with speed');

  const gravel = computeSurfaceRollingParams('gravel-dirt', 28, 0, 0.4, 0.7);
  assert.ok(gravel.loosePingRate > 12 && gravel.loosePingGain > 0.5, 'gravel must emit rapid wheel-arch stone pings');
  assert.ok(gravel.screechGain < dry.screechGain * 0.25, 'gravel must not screech like dry tarmac');

  const air = computeSurfaceRollingParams('asphalt-dry', 50, 0.8, 0.9, 0.8, true);
  assert.equal(air.roarGain, 0);
  assert.equal(air.screechGain, 0);
  assert.equal(air.wetSprayGain, 0);
});

test('modal object acoustics synthesize distinct physical profiles for doors and colliding material pairs', () => {
  const carShut = computeDoorAcoustics('car-door', 'shut', 0.8);
  const woodShut = computeDoorAcoustics('wood-door', 'shut', 0.8);
  const garageOpen = computeDoorAcoustics('garage-door', 'open', 0.75);
  assert.ok(carShut.thumpGain > 0.3 && carShut.latchClickHz > woodShut.latchClickHz, 'car door should have higher metallic latch click than wood door');
  assert.ok(garageOpen.tailNoiseDurSec > carShut.tailNoiseDurSec * 4, 'garage bay door opening must have sustained mechanical track travel');

  const mats = Object.keys(MATERIAL_ACOUSTICS) as AcousticMaterialId[];
  assert.equal(mats.length, 11);

  const softCarHit = computeModalImpact('sheet-metal', 'concrete-wall', 4, 1500);
  const hardCarHit = computeModalImpact('sheet-metal', 'concrete-wall', 24, 1500);
  assert.ok(hardCarHit.intensity > softCarHit.intensity * 2.2, 'faster crash must scale impact intensity');
  assert.ok(hardCarHit.modes.length === 5, 'blended material-pair impact must combine resonant modes from both materials');

  const glassHit = computeModalImpact('sheet-metal', 'glass', 14, 1200);
  const concreteHit = computeModalImpact('sheet-metal', 'concrete-wall', 14, 1200);
  assert.ok(glassHit.crunchCutoffHz > concreteHit.crunchCutoffHz, 'glass impact must have brighter spectral centroid than concrete');
});

test('AudioWorklet processor JS source parses cleanly with zero syntax errors and registers its processor name', () => {
  const src = buildPhysicalAudioWorkletSource();
  let registered = '';
  const stub = new Function(
    'AudioWorkletProcessor',
    'registerProcessor',
    'sampleRate',
    src,
  );
  class FakeWorklet {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null };
  }
  stub(FakeWorklet, (name: string, Ctor: new () => { process(i: unknown, o: Float32Array[][]): boolean }) => {
    registered = name;
    const inst = new Ctor();
    const out0 = new Float32Array(128);
    const out1 = new Float32Array(128);
    const ok = inst.process([], [[out0], [out1]]);
    assert.equal(ok, true);
    for (let i = 0; i < 128; i++) {
      assert.ok(Number.isFinite(out0[i]) && Number.isFinite(out1[i]));
    }
  }, 48000);
  assert.equal(registered, 'playkit-physical-acoustic-processor');
});

test('Apex CarSpec -> Playkit physical powertrain mapping covers V8, V10, V12, I5 rally, flatplane track, and EV', () => {
  const fakeSpec = (over: Partial<Omit<CarSpec, 'engine'>> & { engine: Partial<CarSpec['engine']> }): CarSpec => ({
    id: 'test',
    manufacturer: 'Test',
    model: 'Test',
    vehicleClass: over.vehicleClass ?? 'gt',
    massKg: 1450,
    topSpeedMps: 85,
    corneringGrip: 1.0,
    aeroDownforce: 0.4,
    drivetrain: 'RWD',
    wheelbase: 2.7,
    trackWidth: 1.6,
    cgHeightM: 0.48,
    finalDrive: 3.4,
    engine: {
      code: 'T1',
      name: 'Test Engine',
      layout: 'V8',
      displacementL: 5.0,
      aspiration: 'Naturally Aspirated',
      peakHp: 550,
      peakTorqueNm: 540,
      idleRpm: 800,
      redlineRpm: 7500,
      torqueCurve: [0.5, 0.75, 0.9, 1.0, 0.96, 0.88],
      pitchBaseHz: 50,
      ...over.engine,
    },
    suspension: { architecture: 'double-wishbone', rideHeightM: 0.12, travelM: 0.14, springRateNm: 55000, damperNsM: 4200, antiRollFactor: 0.6 },
    brakes: { systemName: 'Carbon', rotorDiameterMm: 390, maxTorqueNm: 4500, frontBias: 0.62, coolingRate: 0.25 },
  } as CarSpec);

  assert.equal(inferPhysicalEngineProfile(fakeSpec({ vehicleClass: 'muscle', engine: { soundBank: 'muscle_v8', layout: 'V8' } })).topology, 'v8-crossplane');
  assert.equal(inferPhysicalEngineProfile(fakeSpec({ vehicleClass: 'track', engine: { soundBank: 'hypercar_tt_v8', aspiration: 'Twin-Turbo' } })).topology, 'v8-flatplane');
  assert.equal(inferPhysicalEngineProfile(fakeSpec({ vehicleClass: 'gt', engine: { soundBank: 'supercar_v10', layout: 'V10' } })).topology, 'v10');
  assert.equal(inferPhysicalEngineProfile(fakeSpec({ vehicleClass: 'rally', engine: { soundBank: 'turbo_i5', aspiration: 'Twin-Turbo' } })).topology, 'inline-5');
  const ev = inferPhysicalEngineProfile(fakeSpec({ vehicleClass: 'ev', engine: { aspiration: 'Electric' } }));
  assert.equal(ev.topology, 'electric');
  assert.equal(ev.exhaust, 'ev-silent');

  // Verify PlaykitPhysicalAudioEngine handles uninitialized calls safely without throwing
  const eng = new PlaykitPhysicalAudioEngine();
  assert.equal(eng.isWorkletActive, false);
  eng.setEngineProfile('v12', 'titanium-straight', 'na');
  eng.triggerExhaustBackfire({ intensity: 0.9, distanceM: 12, pan: 0.3 });
  eng.triggerDoor('car-door', 'shut', 0.8);
  eng.triggerImpact('sheet-metal', 'steel-barrier', 16, 1450);
  eng.dispose();
});

test('blueprint SchematicClock completes draw + hold + reveal briskly enough to reveal during lineup pan', () => {
  assert.ok(SCHEMATIC_TIMING.drawSec + SCHEMATIC_TIMING.holdSec + SCHEMATIC_TIMING.revealSec <= 1.7);
  const clk = new SchematicClock();
  clk.begin();
  let t = 0;
  while (clk.s.phase !== 'done' && t < 3) {
    clk.step(0.05, true, true);
    t += 0.05;
  }
  assert.equal(clk.s.phase, 'done');
  assert.ok(t <= 1.75, `expected blueprint reveal within 1.75 s, took ${t.toFixed(2)} s`);
});

test('carLoadFast ownFrame refreshes budget on new animation frames without skipping them', async () => {
  const prevPer = framePace.perFrame;
  const prevMay = framePace.may;
  const prevDoc = (globalThis as Record<string, unknown>).document;
  const prevRaf = (globalThis as Record<string, unknown>).requestAnimationFrame;
  let rafCalls = 0;
  let fakeTime = 100;
  try {
    framePace.perFrame = 40;
    framePace.may = null;
    (globalThis as Record<string, unknown>).document = {
      timeline: { get currentTime() { fakeTime += 16.67; return fakeTime; } },
    };
    (globalThis as Record<string, unknown>).requestAnimationFrame = (cb: () => void) => {
      rafCalls++;
      setTimeout(cb, 2);
      return rafCalls;
    };
    const t0 = performance.now();
    for (let i = 0; i < 12; i++) {
      await ownFrame(0.5);
    }
    const elapsed = performance.now() - t0;
    // Previously, ticking document.timeline.currentTime forced a full nextFrame() wait on EVERY step (12+ rAFs)!
    assert.equal(rafCalls, 0, `expected 0 skipped frames when each step is tiny and timeline advances, got ${rafCalls}`);
    assert.ok(elapsed < 120, `expected 12 tiny steps to complete fast, took ${elapsed.toFixed(1)} ms`);
  } finally {
    framePace.perFrame = prevPer;
    framePace.may = prevMay;
    if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
    else (globalThis as Record<string, unknown>).document = prevDoc;
    if (prevRaf === undefined) delete (globalThis as Record<string, unknown>).requestAnimationFrame;
    else (globalThis as Record<string, unknown>).requestAnimationFrame = prevRaf;
  }
});

test('SpatialVehicleDspCore & stereo AudioWorklet synthesize realistic V8, supercharger whine, V10, and EV rivals with stereo pan', () => {
  assert.equal(ENGINE_TOPOLOGY_ORDER.length, 12);
  assert.equal(MAX_SPATIAL_ENGINES, 4);

  const leftV8 = new SpatialVehicleDspCore(48000, 11);
  const rightSc = new SpatialVehicleDspCore(48000, 29);
  let sumL = 0, sumR = 0, scEnergy = 0;
  for (let i = 0; i < 4096; i++) {
    const [l1, r1] = leftV8.stepStereo({
      active: true, topology: 'v8-crossplane', aspiration: 'na',
      rpm: 4800, throttle: 0.9, gain: 0.5, pan: -0.9, airLpHz: 2400, passWhoosh: 0,
    });
    const [l2, r2] = rightSc.stepStereo({
      active: true, topology: 'v8-crossplane', aspiration: 'supercharger',
      rpm: 6200, throttle: 1.0, gain: 0.5, pan: 0.9, airLpHz: 3200, passWhoosh: 0.4,
    });
    assert.ok(Number.isFinite(l1) && Number.isFinite(r1) && Number.isFinite(l2) && Number.isFinite(r2));
    sumL += l1 * l1;
    sumR += r1 * r1;
    scEnergy += r2 * r2;
  }
  assert.ok(sumL > sumR * 5, `left-panned V8 rival must favor left channel (${sumL.toFixed(2)} vs ${sumR.toFixed(2)})`);
  assert.ok(scEnergy > 1.0, `supercharged V8 rival must output strong finite energy (${scEnergy.toFixed(2)})`);

  // Verify stereo 2-channel AudioWorklet processes spatial rival message cleanly with zero NaN/Inf
  const src = buildPhysicalAudioWorkletSource();
  const stub = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', src);
  class FakeWorklet {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null };
  }
  let testedStereo = false;
  stub(FakeWorklet, (_name: string, Ctor: new () => { port: { onmessage: ((e: { data: unknown }) => void) | null }; process(i: unknown, o: Float32Array[][]): boolean }) => {
    const inst = new Ctor();
    const spatial = new Float32Array(MAX_SPATIAL_ENGINES * 9);
    // Slot 0: supercharged crossplane V8 on the right; Slot 1: V10 on the left
    spatial.set([1, 5, 2, 5400, 0.95, 0.5, 0.85, 2800, 0.3], 0);
    spatial.set([1, 7, 0, 7600, 0.85, 0.45, -0.85, 3000, 0.1], 9);
    inst.port.onmessage?.({ data: { type: 'spatial', data: spatial } });
    const engL = new Float32Array(128), engR = new Float32Array(128);
    const sfxL = new Float32Array(128), sfxR = new Float32Array(128);
    for (let block = 0; block < 8; block++) {
      assert.equal(inst.process([], [[engL, engR], [sfxL, sfxR]]), true);
    }
    let eL = 0, eR = 0;
    for (let i = 0; i < 128; i++) {
      assert.ok(Number.isFinite(engL[i]) && Number.isFinite(engR[i]) && Number.isFinite(sfxL[i]) && Number.isFinite(sfxR[i]));
      eL += engL[i] * engL[i];
      eR += engR[i] * engR[i];
    }
    assert.ok(eL > 0.01 && eR > 0.01, `expected active stereo rival energy in worklet (${eL.toFixed(4)}, ${eR.toFixed(4)})`);
    testedStereo = true;
  }, 48000);
  assert.equal(testedStereo, true);
});

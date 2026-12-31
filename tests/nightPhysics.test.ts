import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LAMP_SPECS,
  computeNightCloudGroundFill,
  createNightPhysicsController,
  evaluateEceLowBeam,
} from '../playkit/render/nightPhysics';
import { lampPattern, type NightSource } from '../playkit/world/radiance/nightField';
import { classifyIronportLampType } from '../games/apex/src/nightLamps';

test('LAMP_SPECS distinguish warm orange HPS sodium from crisp white LED and metal halide', () => {
  const hps = LAMP_SPECS.hps_sodium;
  const warmLed = LAMP_SPECS.warm_led;
  const neutralLed = LAMP_SPECS.neutral_led;
  const coolLed = LAMP_SPECS.cool_led;

  // Sodium must be strongly amber-orange (R >> B), Cool LED must be cool white (B > R)
  assert.ok(hps.cctK < 2200);
  assert.ok(hps.rgb[0] > hps.rgb[2] * 8, `HPS sodium should be strongly orange: ${hps.rgb}`);
  assert.ok(warmLed.rgb[0] > warmLed.rgb[2] * 1.8);
  assert.ok(Math.abs(neutralLed.rgb[0] - neutralLed.rgb[2]) < 0.2);
  assert.ok(coolLed.rgb[2] > coolLed.rgb[0], `Cool LED should lean cool white: ${coolLed.rgb}`);
});

test('ECE R112 asymmetric low-beam enforces sharp oncoming cutoff, +15 deg kerb kick, and hot-spot', () => {
  // Forward ray pointing +Z: dx=0, dz=1. In RHT, h = (x*-dz + z*dx)/d = -x/d -> h > 0 is right kerb, h < 0 is oncoming left!
  const src: NightSource = { x: 0, y: 0.7, z: 0, r: 1000, g: 1000, b: 1000, range: 120, kind: 2, dx: 0, dz: 1, ece: true };

  // 1. Exact parity between evaluateEceLowBeam() and nightField.ts lampPattern()
  const samples: [number, number, number][] = [
    [0, -0.025, 1],
    [-0.15, 0.01, 1],
    [0.25, 0.03, 1],
    [0.04, -0.02, 1],
  ];
  for (const [x, y, z] of samples) {
    const d = Math.hypot(x, y, z);
    const f = z / d;
    const h = -x / d;
    const v = y / d;
    const pField = lampPattern(src, x, y, z, d);
    const pRef = evaluateEceLowBeam(f, h, v);
    assert.ok(Math.abs(pField - pRef) < 1e-6, `ECE mismatch at (${x},${y},${z}): ${pField} vs ${pRef}`);
  }

  // 2. Oncoming driver eye level (left h=-0.15, above horizon v=+0.01) stays glare-free!
  const oncomingGlare = evaluateEceLowBeam(0.98, -0.15, 0.01);
  const roadHotSpot = evaluateEceLowBeam(0.99, 0.04, -0.02);
  assert.ok(oncomingGlare < 0.035, `Oncoming eye glare too high: ${oncomingGlare}`);
  assert.ok(roadHotSpot > 1.8, `Projector hot-spot below cutoff too weak: ${roadHotSpot}`);
  assert.ok(roadHotSpot / oncomingGlare > 60, `Cutoff contrast ratio too soft: ${roadHotSpot / oncomingGlare}`);

  // 3. Asymmetric kerb kick: right kerb at +1.7 deg (h=+0.25, v=+0.03) is strongly lit vs same elevation on left oncoming side (h=-0.25, v=+0.03)
  const rightKerbSign = evaluateEceLowBeam(0.96, 0.25, 0.03);
  const leftSameElev = evaluateEceLowBeam(0.96, -0.25, 0.03);
  assert.ok(rightKerbSign > leftSameElev * 10, `Right kerb kick should exceed oncoming left by >10x: R=${rightKerbSign}, L=${leftSameElev}`);
});

test('Kyba overcast cloud-glow ground fill lifts urban overcast warmly while leaving clear nights crisp blue', () => {
  const clearSky: [number, number, number] = [0.08, 0.12, 0.24];
  const clearGround: [number, number, number] = [0.03, 0.04, 0.07];

  const clearNight = computeNightCloudGroundFill({
    cityLight: 0.9,
    coverage: 0.02,
    darkness: 0,
    night: 1,
    clearSkyRgb: clearSky,
    clearGroundRgb: clearGround,
    baseHemiIntensity: 0.22,
    baseEnvIntensity: 0.15,
  });
  assert.equal(clearNight.skyAmplification, 1);
  assert.equal(clearNight.hemiIntensity, 0.22);

  const ruralOvercast = computeNightCloudGroundFill({
    cityLight: 0.0,
    coverage: 0.92,
    darkness: 0.25,
    night: 1,
    clearSkyRgb: clearSky,
    clearGroundRgb: clearGround,
    baseHemiIntensity: 0.22,
    baseEnvIntensity: 0.15,
  });

  const urbanOvercast = computeNightCloudGroundFill({
    cityLight: 0.92,
    coverage: 0.92,
    darkness: 0.25,
    night: 1,
    wet: 0.8,
    clearSkyRgb: clearSky,
    clearGroundRgb: clearGround,
    baseHemiIntensity: 0.22,
    baseEnvIntensity: 0.15,
  });

  // Rural overcast lifts ~2.5-3.2x; urban overcast lifts ~7-9x and shifts warm amber (R > B)!
  assert.ok(ruralOvercast.skyAmplification > 2.4 && ruralOvercast.skyAmplification < 3.4);
  assert.ok(urbanOvercast.skyAmplification > 6.5 && urbanOvercast.skyAmplification < 10.5);
  assert.ok(urbanOvercast.hemiIntensity > ruralOvercast.hemiIntensity * 1.15);
  assert.ok(urbanOvercast.envIntensity > clearNight.envIntensity * 1.8);
  assert.ok(urbanOvercast.skyRgb[0] > urbanOvercast.skyRgb[2], `Urban overcast sky should shift warm amber: ${urbanOvercast.skyRgb}`);
  assert.ok(urbanOvercast.bounceFillRgb[0] > 0.02);
});

test('NightPhysics controller off-switch & spatial Ironport lamp zoning produce mixed sodium and LED districts', () => {
  const ctrl = createNightPhysicsController(false);
  assert.equal(ctrl.enabled, false);

  assert.equal(classifyIronportLampType(0, 0, 'lumina-approach'), 'cool_led');
  assert.equal(classifyIronportLampType(0, 0, 'riverfront'), 'tungsten_heritage');

  const seen = new Set<string>();
  for (let x = 5800; x <= 6800; x += 120) {
    for (let z = 500; z <= 1900; z += 120) {
      seen.add(classifyIronportLampType(x, z, 'districts'));
    }
  }
  assert.ok(seen.has('hps_sodium'), 'Ironport should include HPS sodium streets');
  assert.ok(seen.has('neutral_led') || seen.has('warm_led'), 'Ironport should include LED avenues');
  assert.ok(seen.has('metal_halide'), 'Industrial harbor zone should include metal halide floods');
});

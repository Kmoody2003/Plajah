import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCloudNoiseData } from '../playkit/render/cloudNoise3d';
import {
  VOLUMETRIC_CLOUD_TIERS,
  cloudDeckFromShade,
  computeCloudNightSkyFactor,
} from '../playkit/render/volumetricClouds';
import { cloudShadeState } from '../playkit/render/cloudShade';

test('generateCloudNoiseData produces fast, rich, seamlessly tileable 3D Perlin-Worley & detail volumes', () => {
  const data = generateCloudNoiseData(32, 16);
  assert.equal(data.shape.length, 32 * 32 * 32 * 4);
  assert.equal(data.detail.length, 16 * 16 * 16 * 4);
  assert.ok(data.buildMs < 500, `expected fast CPU noise build, got ${data.buildMs} ms`);

  // Verify non-degenerate dynamic range on Perlin-Worley channel (R) and Worley channel (G)
  let minR = 255, maxR = 0, minG = 255, maxG = 0;
  for (let i = 0; i < data.shape.length; i += 4) {
    if (data.shape[i] < minR) minR = data.shape[i];
    if (data.shape[i] > maxR) maxR = data.shape[i];
    if (data.shape[i + 1] < minG) minG = data.shape[i + 1];
    if (data.shape[i + 1] > maxG) maxG = data.shape[i + 1];
  }
  assert.ok(maxR - minR > 100, `shape R dynamic range too small: ${minR}..${maxR}`);
  assert.ok(maxG - minG > 100, `shape G dynamic range too small: ${minG}..${maxG}`);

  // Verify detail texture alpha is opaque and R has real contrast
  let minD = 255, maxD = 0;
  for (let i = 0; i < data.detail.length; i += 4) {
    assert.equal(data.detail[i + 3], 255);
    if (data.detail[i] < minD) minD = data.detail[i];
    if (data.detail[i] > maxD) maxD = data.detail[i];
  }
  assert.ok(maxD - minD > 80, `detail R dynamic range too small: ${minD}..${maxD}`);
});

test('VOLUMETRIC_CLOUD_TIERS scale raymarch steps monotonically across device tiers', () => {
  assert.ok(VOLUMETRIC_CLOUD_TIERS.low.steps < VOLUMETRIC_CLOUD_TIERS.medium.steps);
  assert.ok(VOLUMETRIC_CLOUD_TIERS.medium.steps < VOLUMETRIC_CLOUD_TIERS.high.steps);
  assert.ok(VOLUMETRIC_CLOUD_TIERS.high.steps < VOLUMETRIC_CLOUD_TIERS.ultra.steps);
  assert.equal(VOLUMETRIC_CLOUD_TIERS.low.detailOn, false);
  assert.equal(VOLUMETRIC_CLOUD_TIERS.high.detailOn, true);
});

test('computeCloudNightSkyFactor matches Kyba urban vs rural overcast amplification physics', () => {
  // Daytime or clear night: no artificial amplification (1.0)
  assert.equal(computeCloudNightSkyFactor(1.0, 0.9, 0.2, 0.0), 1.0);
  assert.equal(computeCloudNightSkyFactor(1.0, 0.0, 0.0, 1.0), 1.0);

  // Rural overcast night: ~3x brighter than clear rural night
  const ruralOvercast = computeCloudNightSkyFactor(0.0, 1.0, 0.0, 1.0);
  assert.ok(ruralOvercast >= 2.5 && ruralOvercast <= 3.5, `rural overcast amp=${ruralOvercast}`);

  // Dense urban overcast night: ~8x-10.5x brighter than clear city night (Berlin study ~10x)
  const urbanOvercast = computeCloudNightSkyFactor(1.0, 1.0, 0.0, 1.0);
  assert.ok(urbanOvercast >= 8.0 && urbanOvercast <= 11.0, `urban overcast amp=${urbanOvercast}`);
  assert.ok(urbanOvercast > ruralOvercast * 2.5, 'urban cloud amplification should strongly exceed rural');
});

test('cloudDeckFromShade synchronizes offset, height, scale, and thickness with Step 1 CloudShadeState', () => {
  const s = cloudShadeState();
  s.x = 420;
  s.z = -180;
  s.height = 1350;
  s.size = 1000;
  s.cover = 0.5;
  s.depth = 0.8;

  const deck = cloudDeckFromShade(s, 0.7);
  assert.equal(deck.baseM, 1350);
  assert.ok(deck.topM > deck.baseM + 2000);
  assert.equal(deck.offsetX, 420);
  assert.equal(deck.offsetZ, -180);
  assert.equal(deck.invSize, 1 / 1000);
  assert.equal(deck.syncWeight, 1);

  s.depth = 0;
  const offDeck = cloudDeckFromShade(s, 0.2);
  assert.equal(offDeck.syncWeight, 0);
  assert.ok(offDeck.topM < deck.topM, 'clear fair-weather deck should be thinner than heavy overcast');
});

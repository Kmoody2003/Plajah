// Physical Sky, Sunlight, Aerial Haze & Photometric Units tests (Step 2 of PLAYKIT_LIGHT_AND_CAMERA.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SOLAR_CONSTANT_LUX,
  ev100ToExposure,
  ev100ToLux,
  luxToEv100,
  nitsToEv100,
  scenePreExposureLux,
} from '../playkit/render/physicalUnits';
import {
  PhysicalSky,
  SKYVIEW_H,
  SKYVIEW_W,
  miePhase,
  rayleighPhase,
  skyViewLatToV,
  skyViewVToLat,
} from '../playkit/render/physicalSky';

test('photometric EV100 conversions satisfy Sunny 16 and round-trip cleanly', () => {
  // Sunny 16: 100,000 lux midday sun is EV100 ~ 15.3
  const noonEv = luxToEv100(100_000);
  assert.ok(noonEv > 15.0 && noonEv < 15.6, `expected EV100 ~ 15.3 at 100k lux, got ${noonEv}`);
  assert.ok(Math.abs(ev100ToLux(noonEv) - 100_000) < 1e-6);

  // Night street (~20 lux) is EV100 = 3.0
  assert.ok(Math.abs(luxToEv100(20) - 3.0) < 1e-6);

  // Luminance EV100 & Frostbite exposure are monotonic
  assert.ok(nitsToEv100(4000) > nitsToEv100(400));
  assert.ok(ev100ToExposure(10) > ev100ToExposure(15));
  assert.ok(Math.abs(ev100ToExposure(10) / ev100ToExposure(11) - 2) < 1e-6);

  // Pre-exposure stays half-float safe across 6 orders of magnitude
  const noon = scenePreExposureLux(100_000);
  const golden = scenePreExposureLux(20_000);
  const night = scenePreExposureLux(1);
  assert.ok(noon.preExposureLux > golden.preExposureLux && golden.preExposureLux > night.preExposureLux);
  assert.ok(SOLAR_CONSTANT_LUX / noon.preExposureLux < 20, 'scene intensity must stay well inside float16');
});

test('Sky-View non-linear latitude mapping round-trips and concentrates resolution at horizon', () => {
  for (const deg of [-80, -30, -5, 0, 2, 10, 45, 85]) {
    const rad = (deg * Math.PI) / 180;
    const back = skyViewVToLat(skyViewLatToV(rad));
    assert.ok(Math.abs(back - rad) < 1e-6, `round-trip failed for ${deg} deg`);
  }
  // 25% of upper-hemisphere texels (v=0.5..0.625) map to 0..5.6 deg above horizon!
  const elQuarter = (skyViewVToLat(0.625) * 180) / Math.PI;
  assert.ok(elQuarter < 7, `expected horizon concentration < 7 deg, got ${elQuarter}`);
});

test('Rayleigh and Mie phase functions integrate and peak physically', () => {
  assert.ok(miePhase(0.99, 0.8) > miePhase(0.0, 0.8) * 20, 'Mie must strongly forward-scatter');
  assert.ok(Math.abs(rayleighPhase(1) - rayleighPhase(-1)) < 1e-9, 'Rayleigh is symmetric forward/back');
  assert.ok(rayleighPhase(1) > rayleighPhase(0) * 1.9, 'Rayleigh peaks along forward/back axes');
});

test('PhysicalSky midday produces realistic solar lux, blue open-shade fill (~10-22% of sun), and cobalt zenith', () => {
  const sky = new PhysicalSky();
  sky.update({ sunDir: [0.4, 0.82, -0.41], turbidity: 1.0, cloudCover: 0 });
  const { physical, scene } = sky.solution;

  // Clear ~55 deg sun: direct illuminance 70,000 - 115,000 lux
  assert.ok(physical.sunLux > 65_000 && physical.sunLux < 115_000, `midday sunLux=${physical.sunLux}`);
  // Open shade (sky dome alone) is ~8% - 24% of total horizontal light (textbook 1/10 to 1/5!)
  assert.ok(physical.openShadeRatio > 0.08 && physical.openShadeRatio < 0.25, `openShadeRatio=${physical.openShadeRatio}`);
  // Open shade fill is genuinely blue (B > G > R)
  assert.ok(scene.hemiSkyColor[2] > scene.hemiSkyColor[1] && scene.hemiSkyColor[1] > scene.hemiSkyColor[0], `hemiSkyColor=${scene.hemiSkyColor}`);
  // Zenith is deeper blue and darker than the horizon
  assert.ok(scene.zenithColor[2] > scene.zenithColor[0] * 2.0, `zenith=${scene.zenithColor}`);
  assert.ok(physical.horizonNits > physical.zenithNits * 1.3, `horizon=${physical.horizonNits}, zenith=${physical.zenithNits}`);
  // Every LUT texel is finite and non-negative
  for (let i = 0; i < SKYVIEW_W * SKYVIEW_H * 4; i++) {
    assert.ok(Number.isFinite(sky.skyViewData[i]) && sky.skyViewData[i] >= 0);
  }
});

test('PhysicalSky golden hour & sunset redden sunlight, brighten solar horizon, and preserve blue twilight zenith (Ozone)', () => {
  const sky = new PhysicalSky();
  sky.update({ sunDir: [0.5, 0.82, -0.28], turbidity: 1.0 });
  const noonBlueRatio = sky.solution.scene.sunColor[2] / sky.solution.scene.sunColor[0];
  const noonLux = sky.solution.physical.sunLux;

  // Golden hour (~7 deg elevation)
  sky.update({ sunDir: [0.992, 0.122, 0], turbidity: 1.2 });
  const goldBlueRatio = sky.solution.scene.sunColor[2] / sky.solution.scene.sunColor[0];
  const goldLux = sky.solution.physical.sunLux;
  assert.ok(goldBlueRatio < noonBlueRatio * 0.72, `golden sun should redden: noon B/R=${noonBlueRatio}, gold B/R=${goldBlueRatio}`);
  assert.ok(goldLux < noonLux * 0.65 && goldLux > 8_000, `golden sunLux=${goldLux}`);

  // Horizon toward sun is warmer and brighter than horizon opposite sun
  const toward: [number, number, number] = [0, 0, 0];
  const away: [number, number, number] = [0, 0, 0];
  sky.sampleSkyCpu(0.99, 0.06, 0, [0.992, 0.122, 0], toward);
  sky.sampleSkyCpu(-0.99, 0.06, 0, [0.992, 0.122, 0], away);
  assert.ok(toward[0] > away[0] * 1.5, `solar horizon should glow brighter: toward=${toward}, away=${away}`);

  // Civil twilight (-3 deg): Ozone absorption keeps zenith cool blue (B > R)
  sky.update({ sunDir: [0.998, -0.052, 0], turbidity: 1.0 });
  assert.ok(sky.solution.scene.zenithColor[2] > sky.solution.scene.zenithColor[0], `twilight zenith should stay blue: ${sky.solution.scene.zenithColor}`);
});

test('PhysicalSky skips table rebuilds when inputs are steady and responds to overcast/turbidity', () => {
  const sky = new PhysicalSky();
  const changed1 = sky.update({ sunDir: [0.6, 0.5, -0.62], turbidity: 1.0, cloudCover: 0 });
  assert.equal(changed1, false, 'already initialized at same pose');
  const v0 = sky.skyVersion;
  const changed2 = sky.update({ sunDir: [0.6, 0.5, -0.62], turbidity: 1.0, cloudCover: 0 });
  assert.equal(changed2, false);
  assert.equal(sky.skyVersion, v0);

  const clearSun = sky.solution.physical.sunLux;
  const changed3 = sky.update({ sunDir: [0.6, 0.5, -0.62], turbidity: 1.0, cloudCover: 0.96, cloudDark: 0.35 });
  assert.equal(changed3, true);
  assert.ok(sky.solution.physical.sunLux < clearSun * 0.25, 'overcast should sharply dim direct sun beam');
  assert.ok(sky.solution.physical.openShadeRatio > 0.5, 'overcast should be sky-dominated');
});

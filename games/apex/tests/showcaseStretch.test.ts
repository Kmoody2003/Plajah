import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DIST_RANGE, STRETCH_ON, STRETCH_ROAD, bakeRoadDistance, readSky, sampleRoadDistance, setupStretch, vergePlant } from '../src/showcaseStretch';

const road = JSON.parse(fs.readFileSync(new URL('../../../public/games/apex/region/scenic_roads.json', import.meta.url), 'utf8')).roads.find((r: { name: string }) => r.name === STRETCH_ROAD);

test('the stretch is off without the flag', () => assert.equal(STRETCH_ON, false));

test('Mill Road is a 1-2 km stretch', () => {
  let len = 0; for (let i = 1; i < road.xz.length; i++) len += Math.hypot(road.xz[i][0] - road.xz[i - 1][0], road.xz[i][1] - road.xz[i - 1][1]);
  assert.ok(len > 1000 && len < 2000, `${len}`);
});

test('the distance map reads the true distance from the centreline', () => {
  const r = bakeRoadDistance([[0, 0], [100, 0]]);
  for (const d of [2, 3.4, 5, 9, 18]) assert.ok(Math.abs(sampleRoadDistance(r, 50, d) - d) < 0.15, `${d}: ${sampleRoadDistance(r, 50, d)}`);
  assert.equal(sampleRoadDistance(r, 50, 500), DIST_RANGE);
  assert.equal(r.w % 4, 0);
});

test('the map covers the whole road', () => {
  const r = bakeRoadDistance(road.xz);
  for (const [x, z] of road.xz) assert.ok(sampleRoadDistance(r, x, z) < 0.7);
});

test('nothing grows on the gravel, and the far verge is left alone', () => {
  setupStretch({ xz: [[0, 0], [100, 0]], half: 3.4 });
  for (let x = 5; x < 95; x += 3) assert.equal(vergePlant(x, 4.4, 0.01)?.grow, false);
  assert.equal(vergePlant(50, 14, 0.5), null);
});

test('the sky is turned to the sun, put the right way up, clipped, and lights the haze from its horizon', () => {
  const w = 64, h = 32, src = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) src.set(y < h / 2 ? [0.2, 0.4, 0.8, 1] : [0.1, 0.1, 0.1, 1], (y * w + x) * 4);
  src.set([9000, 9000, 9000, 1], (7 * w + 10) * 4);
  const { data, light } = readSky(src, w, h, 0.75);
  const at = ((h - 1 - 7) * w + 48 - (0.75 * w - 0.5 >= 47.5 ? 0 : 1)) * 4;
  assert.ok(data[at] > 5.9 && data[at] < 6.1, `${data[at]}`);
  assert.ok(Math.abs(data[0] - 0.1) < 1e-6 && Math.abs(data[(w * h - 1) * 4 + 2] - 0.8) < 1e-6);
  assert.ok(Math.abs(light.fog.b - 0.8) < 1e-6 && light.hemiSky.b === 1);
});

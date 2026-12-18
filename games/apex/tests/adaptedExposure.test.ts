import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptedExposure } from '../../../playkit/render/adaptedExposure';

test('exposure lift is bounded and matches at 30, 60 and 144 fps', () => {
  const gains = [30, 60, 144].map(fps => {
    const eye = new AdaptedExposure();
    let gain = 1;
    for (let i = 0; i < fps; i++) gain = eye.step(1 / fps, 1, 0.2, true);
    assert.ok(gain > 1 && gain < 2 ** 0.45);
    return gain;
  });
  assert.ok(Math.max(...gains) - Math.min(...gains) < 1e-8);
});

test('open sky stays neutral, shade adapts gently, cuts and map mode reset', () => {
  const eye = new AdaptedExposure();
  assert.equal(eye.step(1, 0, 1, true), 1);
  const shade = eye.step(1, 0, 0.3, true);
  assert.ok(shade > 1 && shade < 1.17);
  assert.equal(eye.step(0, 0, 1, true, true), 1);
  eye.step(1, 1, 1, true);
  assert.equal(eye.step(0, 1, 1, false), 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudShadeAt, cloudShadeState, driftClouds } from './cloudShade';

const up = { x: 0, y: 1, z: 0 };
const shaded = (cover: number): number => { const s = { ...cloudShadeState(), cover, depth: 1 }; let n = 0, of = 0; for (let x = -30000; x < 30000; x += 310) for (let z = -30000; z < 30000; z += 310) { n += 1 - cloudShadeAt(s, x, 0, z, up); of++; } return n / of; };

test('the share of the land in shade follows the cover', () => {
  for (const c of [0.16, 0.3, 0.46, 0.6]) { const got = shaded(c); assert.ok(Math.abs(got - c) < 0.08, `cover ${c} shades ${got.toFixed(3)}`); }
});
test('no clouds: full sun, and a cloud never takes more than its depth', () => {
  assert.equal(cloudShadeAt({ ...cloudShadeState(), depth: 0 }, 5, 0, 5, up), 1);
  const s = { ...cloudShadeState(), depth: 0.8 }; for (let i = 0; i < 4000; i++) { const v = cloudShadeAt(s, i * 37, 0, i * -53, up); assert.ok(v >= 0.2 - 1e-9 && v <= 1); }
});
test('the shade moves with the wind, and falls away from the sun', () => {
  const a = { ...cloudShadeState(), depth: 1 }, b = { ...a }; driftClouds(b, 1, 0, 12, 10);
  for (let i = 0; i < 300; i++) assert.ok(Math.abs(cloudShadeAt(a, i * 41, 0, i * 29, up) - cloudShadeAt(b, i * 41 + 120, 0, i * 29, up)) < 1e-6);
  const low = { x: 0.8, y: 0.6, z: 0 }, off = a.height * 0.8 / 0.6;
  for (let i = 0; i < 300; i++) assert.ok(Math.abs(cloudShadeAt(a, i * 41 + off, 0, i * 29, up) - cloudShadeAt(a, i * 41, 0, i * 29, low)) < 1e-6);
});
test('a rim is tens of metres soft, not a line', () => {
  const s = { ...cloudShadeState(), depth: 1 }; let most = 0; for (let x = 0; x < 60000; x += 1) most = Math.max(most, Math.abs(cloudShadeAt(s, x + 1, 0, 77, up) - cloudShadeAt(s, x, 0, 77, up)));
  assert.ok(most < 1 / 12, `steepest change in a metre ${most.toFixed(3)}`);
});

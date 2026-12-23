import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { CITY_LIGHTS, cityGlowFrom, cityLightAt } from '../src/nightSky';

test('stars are washed out downtown and full in open country', () => {
  assert.ok(cityLightAt(5400, 1550) > 0.99, 'downtown Ironport');
  assert.ok(cityLightAt(-4070, 6290) > 0.99, 'Lumina');
  assert.ok(cityLightAt(-2250, 2920) < 0.15, 'Maple Ridge farms');
  assert.ok(cityLightAt(967, -4172) < 0.35, 'Cedar Creek woods');
  const port = cityLightAt(-6216, 3072); assert.ok(port > 0.4 && port < 0.8, `Port Halcyon is a small town (${port})`);
});
test('the sky changes slowly as you drive out', () => {
  let last = cityLightAt(5700, 1200);
  for (let x = 5700; x > -2000; x -= 50) { const k = cityLightAt(x, 1200); assert.ok(Math.abs(k - last) < 0.03 && k >= 0 && k <= 1); last = k; }
});
test('a city glows on the horizon from outside, not from its own streets', () => {
  const g = { x: 0, y: 0, z: 0 }, c = CITY_LIGHTS[0];
  cityGlowFrom(0, c.x, c.z, g); assert.ok(g.z < 0.01);
  cityGlowFrom(0, c.x - 5000, c.z, g); assert.ok(g.z > 0.3 && g.x > 0.99, 'it points at the city');
});
test('the clear-night panorama ships with the game', () => assert.ok(existsSync(new URL('../../../public/games/apex/tex/sky2_night_eye.jpg', import.meta.url))));

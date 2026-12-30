import test from 'node:test';
import assert from 'node:assert/strict';
import { leafThrough } from '../../../playkit/render/leafLight';

const GREEN: [number, number, number] = [0.06, 0.12, 0.04], AUTUMN: [number, number, number] = [0.35, 0.16, 0.03];
test('a green leaf lets through about as much green as it sends back, and hardly any blue', () => {
  const [r, g, b] = leafThrough(GREEN); assert.ok(g > 0.07 && g < 0.13, `${g}`); assert.ok(b < g * 0.1 && r < g * 0.5);
  assert.ok(r / b > GREEN[0] / GREEN[2] && g / b > GREEN[1] / GREEN[2], 'yellower than its face');
});
test('an autumn leaf glows orange', () => { const [r, g, b] = leafThrough(AUTUMN); assert.ok(r > g * 1.8 && g > b * 5); });
test('no more light leaves than came, for any colour, thickness and wetness', () => {
  for (let i = 0, c = 0; i <= 20; c = ++i / 20) for (const thick of [0.3, 0.6, 1, 2]) for (const wet of [0, 1]) { const t = leafThrough([c, c, c], thick, 0, wet)[0]; assert.ok(t >= 0 && t + c <= 1.0001, `${c} ${thick} ${t}`); }
});
test('thick leaves and veins shut it out, water opens it a little', () => {
  const g = leafThrough(GREEN)[1]; assert.ok(leafThrough(GREEN, 2.2)[1] < g * 0.25); assert.ok(leafThrough(GREEN, 1, 1)[1] < g * 0.4); const w = leafThrough(GREEN, 1, 0, 1)[1]; assert.ok(w > g && w < g * 1.3);
});

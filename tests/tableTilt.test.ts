// A board lying on a table: it fits its space with the pieces standing on it, and the far row stays big enough to tap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitPlane, fitTilt, tiltFor, tiltForCards, tiltPoint } from '../playkit/tabletop/tableTilt';

const LIE = { aspect: 0.965, edge: 0.05, stand: 0.075 };
for (const [width, height] of [[1180, 447], [1180, 560], [700, 420], [390, 460], [390, 250]]) test(`a lying board fits ${width} x ${height}, pieces and all`, () => {
  const f = fitTilt({ width, height, ...LIE }), near = height - f.size * LIE.edge, far = tiltPoint(f, near, f.size * LIE.aspect);
  assert.ok(f.size > 180 && f.size <= width, `size ${f.size}`);
  assert.ok(far.y - f.size * LIE.stand * far.scale >= -1);
  const row = f.size * LIE.aspect / 9.5, tall = tiltPoint(f, near, row * 7.9).y - tiltPoint(f, near, row * 8.9).y;
  assert.ok(tall > (height < 300 ? 14 : 22), `far row ${tall}`);
});
test('the tilt is gentler on a phone', () => assert.ok(tiltFor(390) < tiltFor(1180)));
for (const [width, height, stand] of [[1120, 387, 40], [842, 468, 6], [374, 400, 40], [374, 230, 40]]) test(`a card table fills ${width} x ${height}, with room for what stands on its far edge`, () => {
  const f = fitPlane({ height, edge: 16, stand }, tiltForCards(width)), far = tiltPoint({ ...f, size: 0 }, height - 16, f.length), top = far.y - stand * far.scale;
  assert.ok(top >= -1 && top < 3, `top ${top}`); assert.ok(f.length > height * 0.7, `length ${f.length}`);
});

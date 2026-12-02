// Apex airfields stay airfields (games/apex/src/sim/airfieldClear.ts): roads go round the fence, buildings stay out of the airside and the approach.
import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutAirport } from '../games/apex/src/sim/airport';
import { airportKeepOut, blocksAirfield, routeAround } from '../games/apex/src/sim/airfieldClear';

// Halcyon International as the map editor draws it: runway 09/27 along +x, apron, terminal and hangars to the north (-z)
const L = layoutAirport([
  { id: 'rw', kind: 'runway', pts: [[-6500, 4380], [-3900, 4380]] },
  { id: 'ap', kind: 'apron', pts: [[-4900, 4050], [-4000, 4050], [-4000, 4180], [-4900, 4180]] },
  { id: 'tm', kind: 'terminal', pts: [[-4880, 3955], [-4020, 3955], [-4020, 4030], [-4880, 4030]] },
  { id: 'h1', kind: 'hangar', pts: [[-3930, 4070], [-3790, 4070], [-3790, 4150], [-3930, 4150]] },
], 34)!;
const K = airportKeepOut(L);
const len = (p: number[][]): number => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

test('the fence contour closes round the airside', () => {
  const R = K.ring(0, 8);
  assert.ok(R.length > 200, `ring points ${R.length}`);
  const gap = Math.hypot(R[0][0] - R[R.length - 1][0], R[0][1] - R[R.length - 1][1]);
  assert.ok(gap < 12, `closed (gap ${gap.toFixed(1)} m)`);
  for (const p of R) assert.ok(Math.abs(K.sd(p[0], p[1])) < 0.5, 'on the line');
  assert.ok(K.sd(-5200, 4380) < -100, 'mid runway is deep inside');
  assert.ok(K.sd(-4450, 3990) > 0, 'the terminal is outside the fence (it straddles it)');
});

test('a road straight across the runway goes round the perimeter and comes back to its course', () => {
  const road = [[-5200, 3600], [-5200, 4380], [-5200, 5200]];
  const pcs = routeAround(road, K, { off: 20 });
  assert.equal(pcs.length, 1, 'one continuous road');
  const p = pcs[0];
  for (const q of p) assert.ok(K.sd(q[0], q[1]) > 19, `point ${q.map(Math.round)} clear of the fence (${K.sd(q[0], q[1]).toFixed(1)})`);
  assert.deepEqual(p[0], road[0]); assert.deepEqual(p[p.length - 1], road[road.length - 1]);
  for (let i = 1; i < p.length; i++) assert.ok(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) < 30, 'no jumps');
  assert.ok(len(p) > 1600, `the long way round (${len(p).toFixed(0)} m)`);
});

test('a road that ends on the field stops at the fence; a drive is cut; roads clear of it are untouched', () => {
  const pcs = routeAround([[-5300, 3700], [-5600, 4220], [-5760, 4512]], K, { off: 20 });
  assert.equal(pcs.length, 1);
  const end = pcs[0][pcs[0].length - 1];
  assert.ok(Math.abs(K.sd(end[0], end[1]) - 20) < 0.5, 'ends at the perimeter');
  const drive = routeAround([[-5200, 3700], [-5200, 5200]], K, { off: 8, cutOnly: true });
  assert.equal(drive.length, 2, 'cut in two');
  const far = [[0, 0], [100, 0]];
  assert.equal(routeAround(far, K)[0], far);
});

test('no building inside the airside, on the terminal site or up into the approach; low ones under it are fine', () => {
  assert.ok(blocksAirfield(K, -5767, 4423, 20, 39), 'the hotel by the runway');
  assert.ok(blocksAirfield(K, -6500 - 1200, 4380, 10, 60), 'a tower 1.2 km off the end, under the approach');
  assert.ok(!blocksAirfield(K, -6500 - 1200, 4380, 10, 8), 'a house there is below the 2 % surface');
  assert.ok(!blocksAirfield(K, -5200, 3400, 10, 60), 'a tower well to the side');
});

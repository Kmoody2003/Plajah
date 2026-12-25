// Night light: lamps shine down, headlamps ahead, and bounced light goes round corners but not through walls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NightField, lampPattern, NIGHT_GRID, NIGHT_CELL, NIGHT_LAYERS, type NightSource } from '../../../playkit/world/radiance/nightField';

const lamp = (x: number, z: number, o: Partial<NightSource> = {}): NightSource => ({ x, y: 8, z, r: 200, g: 170, b: 120, range: 34, kind: 1, fixed: true, ...o });
const at = (f: NightField, x: number, z: number): { up: number; way: number[] } => {
  const i = Math.floor((x - f.originX) / NIGHT_CELL), j = Math.floor((z - f.originZ) / NIGHT_CELL), o = (j * NIGHT_GRID + i) * NIGHT_LAYERS * 4;
  return { up: f.grid[o + 16], way: [0, 1, 2, 3].map((d) => f.grid[o + d * 4]) };
};
const field = (solid: (x: number, z: number) => boolean = () => false): NightField => new NightField({ solid, ground: () => 0 });
const run = (f: NightField, n = 60): void => { for (let i = 0; i < n; i++) f.step(0, 0); };

test('a street lamp shines down, a headlamp ahead and below its cut-off', () => {
  const s = lamp(0, 0), h: NightSource = { ...s, kind: 2, dx: 0, dz: 1 };
  assert.ok(lampPattern(s, 0, -8, 0, 8) > 0.9); assert.ok(lampPattern(s, 0, 8, 0, 8) < 0.05);
  const p = (x: number, y: number, z: number): number => lampPattern(h, x, y, z, Math.hypot(x, y, z));
  assert.ok(p(0, -0.6, 25) > 1); assert.ok(p(0, 3, 25) < 0.08); assert.equal(p(0, -0.6, -25), 0); assert.ok(p(20, -0.6, 10) < 0.1);
});
test('bounced light settles, spreads past the pool and stays finite', () => {
  const f = field(); f.sources.push(lamp(0, 0)); run(f, 80); const a = at(f, 2, 2), far = at(f, 46, 2);
  run(f, 80); const b = at(f, 2, 2);
  assert.ok(a.up > 0 && Math.abs(a.way[0] - b.way[0]) < a.way[0] * 0.01, 'settled');
  assert.ok(far.way[0] > 0 && far.way[0] < a.way[0] * 0.2, 'a trace further out, going away from the lamp'); assert.ok(far.way[0] > far.way[1] * 5);
  assert.ok(f.grid.every(Number.isFinite));
});
test('a wall keeps light out of the next street and brightens its own', () => {
  const wall = (x: number): boolean => x > 8 && x < 20, open = field(), shut = field(wall);
  for (const f of [open, shut]) { f.sources.push(lamp(0, 0, { range: 20 })); run(f); }
  assert.ok(at(shut, 26, 2).way[0] < at(open, 26, 2).way[0] * 0.35);
  assert.ok(at(shut, 6, 2).way[1] > at(open, 6, 2).way[1] * 1.3, 'light comes back off the wall');
});
test('the grid follows the car without losing its light', () => {
  const f = field(); f.sources.push(lamp(0, 0)); run(f); const before = at(f, 2, 2).way[2];
  for (let i = 0; i < 3; i++) f.step(24, 8);
  assert.ok(Math.abs(at(f, 2, 2).way[2] - before) < before * 0.05);
});
test('a step is cheap', () => {
  const f = field((x) => Math.abs(x) > 14); for (let i = -7; i < 7; i++) f.sources.push(lamp(i % 2 ? 9 : -9, i * 12));
  f.sources.push(lamp(0, 0, { kind: 2, y: 0.7, dx: 0, dz: 1, range: 90, r: 2500, g: 2400, b: 2100, fixed: false })); run(f, 200);
  const t = performance.now(); run(f, 200); const ms = (performance.now() - t) / 200;
  console.log('step', ms.toFixed(3), 'ms'); assert.ok(ms < 3);
});

// Sunlight thrown back by the ground and the walls: in their colours, not where a roof stands in the way, and worked out only when something changed.
import test from 'node:test'; import assert from 'node:assert/strict';
import { NightField, NIGHT_CELL, NIGHT_GRID, NIGHT_LAYERS, type DaySun } from '../../../playkit/world/radiance/nightField';
import { RoofMap, wallPaint, type Block } from '../src/dayBounce';
// a street running north-south, 24 m wide; brick to its west, limestone 30 m high to its east
const brick = wallPaint('red-brick'), stone = wallPaint('limestone'), blocks: (Block & { c: readonly number[] })[] = [{ x: -32, z: 0, rotY: 0, w: 40, d: 400, h: 20, c: brick }, { x: 32, z: 0, rotY: 0, w: 40, d: 400, h: 30, c: stone }];
const roofs = new RoofMap(() => blocks, () => 0);
const make = (sun: DaySun | null): NightField => { const f = new NightField({ solid: (x) => Math.abs(x) > 12 && Math.abs(x) < 52, ground: () => 0, top: (x, z) => roofs.at(x, z),
  paint: (x, _z, solid, out) => { const c = solid ? (x < 0 ? brick : stone) : [0.1, 0.1, 0.1]; out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; } }); f.sun = sun; for (let i = 0; i < 120; i++) f.step(0, 0); return f; };
const unit = (x: number, y: number, z: number): DaySun => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l, r: 2.4, g: 2.4, b: 2.4 }; };
const cell = (f: NightField, x: number, z = 2): Float32Array => { const o = (Math.floor((z - f.originZ) / NIGHT_CELL) * NIGHT_GRID + Math.floor((x - f.originX) / NIGHT_CELL)) * NIGHT_LAYERS * 4; return f.grid.slice(o, o + 20); };
test('roofs are as high as the buildings, and nothing stands in the street', () => { assert.equal(roofs.at(-30, 5), 20); assert.equal(roofs.at(30, 5), 30); assert.ok(roofs.at(0, 5) < -1e8); });
test('a sunlit brick front warms the shaded side of the street', () => {
  const c = cell(make(unit(1, 1.6, 0)), 10), red = c[0] / c[2];                  // sun in the east: it lights the brick in the west; light travelling +x lands on the shaded stone
  assert.ok(c[0] > 0.03, `reaches the shaded wall ${c[0]}`); assert.ok(red > 1.5, `and is red: ${red}`);
});
test('no sun, no light; a sun behind the roofs lights less', () => {
  assert.ok(make(null).grid.every((v) => v === 0)); const high = make(unit(1, 3, 0)), low = make(unit(1, 0.25, 0));
  assert.ok(cell(low, -10)[16] < cell(high, -10)[16] * 0.15); assert.ok(high.grid.every(Number.isFinite));
});
test('once settled, nothing is worked out or sent again until the sun has moved', () => {
  const f = make(unit(1, 1.6, 0)), v = f.version; for (let i = 0; i < 50; i++) f.step(0, 0); assert.equal(f.version, v); f.sun = unit(1, 1.2, 0); f.step(0, 0); assert.ok(f.version > v);
  const t = performance.now(); for (let i = 0; i < 40; i++) f.step(0, 0); const ms = (performance.now() - t) / 40; console.log(`while changing: ${ms.toFixed(2)} ms a step`); assert.ok(ms < 6);
});
test('driving on brings new ground into the light', () => { const f = make(unit(1, 1.6, 0)); for (let i = 0; i < 120; i++) f.step(0, 40 + i); assert.equal(f.waiting, 0); assert.ok(cell(f, 10, 150)[0] > 0.03); });

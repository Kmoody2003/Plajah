import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daySteps, dayLight, facing, studySun, sunAt, type Tris } from '../services/cad/sun';
const near = (a: number, b: number, t: number, s = '') => assert.ok(Math.abs(a - b) <= t, `${s} ${a} is not ${b}`), LONDON = { lat: 51.5, lon: 0, zone: 0, north: 0 };
/** Boxes: x, y, z, width, depth, height. */
const boxes = (...l: number[][]): Tris => { const pos: number[] = [], owner: number[] = []; l.forEach(([x, y, z, w, d, h], id) => { const c = [[x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z], [x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]]; for (const f of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) { for (const i of f) pos.push(...c[i]); owner.push(id); } }); return { pos: new Float32Array(pos), owner: new Int32Array(owner) }; };
test('the sun is where the almanac says', () => {
  near(sunAt(LONDON, 6, 21, 12.03).altitude, 90 - 51.5 + 23.43, 0.1); near(sunAt(LONDON, 12, 21, 12).altitude, 90 - 51.5 - 23.43, 0.1); near(sunAt(LONDON, 3, 20, 12.12).azimuth, 180, 0.5); near(dayLight(LONDON, 3, 20).dayLength, 12.15, 0.08);
  const noon = sunAt(LONDON, 3, 20, 12.12).dir; near(noon[0], 0, 0.01); assert.ok(noon[1] < 0 && noon[2] > 0, 'the noon sun is to the south'); const s = sunAt({ lat: -33.9, lon: 151.2, zone: 10, north: 0 }, 6, 21, 12).dir; assert.ok(s[1] > 0, 'and to the north from Sydney'); const turned = sunAt({ ...LONDON, north: 90 }, 3, 20, 12.12).dir; assert.ok(turned[0] < -0.5, 'north turned to the right puts south on the left'); near(Math.hypot(...turned), 1, 1e-9);
});
test('a shadow is as long as the height over the tangent of the sun', () => {
  const ray = sunAt(LONDON, 3, 20, 12.12), long = 10 / Math.tan(ray.altitude * Math.PI / 180), s = studySun(boxes([-5, -5, 0, 10, 10, 10]), [ray], 1, { x: -40, y: -40, w: 80, h: 80, ground: 0 }, [], 400), dark = s.hours.reduce((n, v) => n + (v ? 0 : 1), 0) * s.size ** 2; near(dark, 10 * (10 + long), 2.5);
  const at = (x: number, y: number) => s.hours[Math.floor((y - s.y) / s.size) * s.cells + Math.floor((x - s.x) / s.size)]; assert.equal(at(0, 5 + long - 0.5), 0); assert.equal(at(0, 5 + long + 0.5), 1); assert.equal(at(0, -6), 1);
  const buried = studySun(boxes([-5, -5, -10, 10, 10, 10]), [ray], 1, { x: -40, y: -40, w: 80, h: 80, ground: 0 }, [], 100); assert.ok(buried.hours.every(v => v === 1), 'what is under the ground casts nothing');
});
test('windows: south sees the sun all winter day, north never, and a tower in front takes it away', () => {
  const { rays, hours } = daySteps(LONDON, 12, 21), S = { id: 0, name: 'S', at: [5, 0, 1.5] as [number, number, number], out: [0, -1, 0] as [number, number, number] }, N = { ...S, name: 'N', at: [5, 8, 1.5] as [number, number, number], out: [0, 1, 0] as [number, number, number] }, area = { x: -30, y: -30, w: 70, h: 70, ground: 0 }, house = [0, 0, 0, 10, 8, 3];
  const open = studySun(boxes(house), rays, hours, area, [S, N], 64); near(open.panes[0].hours, open.daylight, 1e-9); assert.equal(open.panes[1].hours, 0); near(open.daylight, 7.8, 0.4); const shut = studySun(boxes(house, [-30, -20, 0, 70, 5, 40]), rays, hours, area, [S, N], 64); assert.equal(shut.panes[0].hours, 0);
  const walls = boxes([0, 0, 0, 10, 0.2, 3], [0, 7.8, 0, 10, 0.2, 3], [0, 0, 0, 0.2, 8, 3], [9.8, 0, 0, 0.2, 8, 3]), hung = { ...S, id: 9, at: [5, 0.1, 1.5] as [number, number, number], out: [0, 1, 0] as [number, number, number] }; assert.ok(facing(walls, hung).out[1] < 0, 'outdoors is found from the walls');
  assert.ok(Math.max(...open.hours) <= open.daylight + 1e-6); const t = performance.now(); studySun(boxes(...Array.from({ length: 900 }, (_, i) => [i % 30 * 3, Math.floor(i / 30) * 3, 0, 2, 2, 3])), daySteps(LONDON, 6, 21).rays, 0.25, { x: 0, y: 0, w: 90, h: 90, ground: 0 }, [S], 256); assert.ok(performance.now() - t < 6000, `${performance.now() - t} ms for 10,800 triangles`); console.log(Math.round(performance.now() - t), 'ms');
});

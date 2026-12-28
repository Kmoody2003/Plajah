import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lidRims } from '../playkit/avatar/eyelashes';

test('the lid edges are the skin that travels in a blink, and the front corner of the lid that stays', () => {
  const pos: number[] = [], move: number[] = [], kind: string[] = [], add = (k: string, x: number, y: number, z: number, d: number): void => { kind.push(k); pos.push(x, y, z); move.push(d); };
  for (let k = -12; k <= 12; k++) { const x = 0.03 + k * 0.0011, arch = 1 - (k / 14) ** 2;
    add('lid', x, 0.006, 0.013, -0.002); add('edge', x, 0.004 * arch, 0.0124, -0.0098 * arch); add('rim', x, 0.0014, 0.0093, -0.0002);
    add('low', x, -0.0069, 0.0122, 0); add('lowRim', x, -0.0063, 0.0087, 0); add('cheek', x, -0.012, 0.0114, 0); }
  const uv = { getX: () => 0.84, getY: () => 0.48 }, eye = { x: 0.03, y: 0, z: 0 }, map = { count: kind.length, pos: Float32Array.from(pos), head: { eyeL: eye, eyeR: { x: -0.03, y: 0, z: 0 } } } as any;
  const [rim, ...more] = lidRims(map, uv, (_s, i) => move[i]);
  assert.equal(more.length, 0); assert.ok(rim.upper.length > 15); assert.ok(rim.upper.every((i) => kind[i] === 'edge')); assert.ok(rim.lower.length > 15 && rim.lower.every((i) => kind[i] === 'low'));
  assert.equal(lidRims(map, uv, () => 0).length, 0);
});

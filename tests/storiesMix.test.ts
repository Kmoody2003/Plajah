import { test } from 'node:test';
import assert from 'node:assert/strict';

import { interleaveChannels, dailyRotate } from '../services/storiesMix';

const kinds = (row: { kind: string }[]) => row.map(r => (r.kind === 'story' ? 'S' : 'C')).join('');

test('a channel follows every two story bubbles', () => {
  assert.equal(kinds(interleaveChannels([1, 2, 3, 4, 5], ['a', 'b', 'c'])), 'SSCSSCSC');
});

test('no stories still yields a row of channels', () => {
  assert.equal(kinds(interleaveChannels([], ['a', 'b'])), 'CC');
});

test('channel count is capped', () => {
  const row = interleaveChannels([], Array.from({ length: 20 }, (_, i) => i), 2, 8);
  assert.equal(row.length, 8);
});

test('no channels leaves stories untouched', () => {
  assert.equal(kinds(interleaveChannels([1, 2, 3], [])), 'SSS');
});

test('dailyRotate shifts by one each day and keeps every item', () => {
  const day = 86_400_000;
  const a = dailyRotate(['x', 'y', 'z'], 0);
  const b = dailyRotate(['x', 'y', 'z'], day);
  assert.deepEqual(a, ['x', 'y', 'z']);
  assert.deepEqual(b, ['y', 'z', 'x']);
});

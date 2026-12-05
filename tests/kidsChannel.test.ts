import { test } from 'node:test';
import assert from 'node:assert/strict';
import { block, BLOCK_SECONDS, CHANNEL_EPOCH, LINEUPS, onAir } from '../services/kids/channel';
import { STORY_BOOKS } from '../services/kids/storyTime';

test('each age has a two-hour block; books match the age', () => {
  const books = new Set<string>();
  for (const age of ['toddler', 'prek', 'k2'] as const) {
    const list = block(age, 0);
    const total = list.reduce((s, p) => s + p.seconds, 0);
    assert.ok(total >= BLOCK_SECONDS && total < BLOCK_SECONDS + 900, `${age} ${total}`);
    for (const p of list) if (p.kind === 'story') {
      books.add(p.book);
      // there is no toddler daytime book yet, so toddlers borrow one written for 3 to 5
      if (!(age === 'toddler' && p.book === 'beep-block-street')) assert.equal(STORY_BOOKS.find((b) => b.id === p.book)!.age, age);
    }
  }
  // Moon Blanket waits for the audio-only bedtime
  assert.equal(books.size, 5);
});

test('every visit starts with its hello and ends with its goodbye, and no bedtime pictures air', () => {
  for (const [age, prefix] of [['toddler', 't'], ['prek', 'p'], ['k2', 'k']] as const) {
    const line = LINEUPS[age];
    assert.equal(line[0], `${prefix}-hello`);
    assert.equal(line[line.length - 1], `${prefix}-bye`);
    assert.equal(line.filter((k) => k === `${prefix}-hello`).length, line.filter((k) => k === `${prefix}-bye`).length);
    assert.ok(!line.some((k) => k.includes('moon-blanket') || k === 'goodnight'));
  }
});

test('everyone tuning in at the same moment gets the same place', () => {
  const now = CHANNEL_EPOCH + 1000 * 1000;
  assert.deepEqual(onAir('prek', now), onAir('prek', now));
  assert.equal(onAir('k2', CHANNEL_EPOCH).index, 0);
  const later = onAir('k2', CHANNEL_EPOCH + (BLOCK_SECONDS + 5) * 1000);
  assert.equal(later.block, 1); assert.equal(later.index, 0); assert.ok(Math.abs(later.offset - 5) < 0.01);
});

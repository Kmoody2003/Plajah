import { test } from 'node:test';
import assert from 'node:assert/strict';
import { block, BLOCK_SECONDS, CHANNEL_EPOCH, LINEUPS, onAir } from '../services/kids/channel';
import { STORY_BOOKS } from '../services/kids/storyTime';

test('each age has a three-hour block of its own programmes, and every book airs', () => {
  const books = new Set<string>();
  for (const age of ['toddler', 'prek', 'k2'] as const) {
    const list = block(age, 0);
    const total = list.reduce((s, p) => s + p.seconds, 0);
    assert.ok(total >= BLOCK_SECONDS && total < BLOCK_SECONDS + 900, `${age} ${total}`);
    for (const p of list) if (p.kind === 'story') { books.add(p.book); assert.equal(STORY_BOOKS.find((b) => b.id === p.book)!.age, age); }
  }
  assert.equal(books.size, 6);
});

test('Moon Blanket airs only as the bedtime handoff, followed by goodnight', () => {
  const ids = block('toddler', 0).map((p) => (p.kind === 'story' ? p.book : p.id));
  assert.deepEqual(ids.slice(-2), ['moon-blanket', 'goodnight']);
  assert.ok(ids.slice(0, -2).every((id) => id === 'colours'));
  assert.ok(!LINEUPS.toddler.some((k) => k.includes('moon-blanket') || k === 'goodnight'));
});

test('everyone tuning in at the same moment gets the same place', () => {
  const now = CHANNEL_EPOCH + 1000 * 1000;
  assert.deepEqual(onAir('prek', now), onAir('prek', now));
  assert.equal(onAir('k2', CHANNEL_EPOCH).index, 0);
  const later = onAir('k2', CHANNEL_EPOCH + (BLOCK_SECONDS + 5) * 1000);
  assert.equal(later.block, 1); assert.equal(later.index, 0); assert.ok(Math.abs(later.offset - 5) < 0.01);
});

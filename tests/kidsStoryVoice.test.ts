import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showcaseById } from '../data/showcase';
import { STORY_BOOKS } from '../services/kids/storyTime';
import { recordedPage } from '../services/kids/storyVoice';

test('every storybook page has a reading, with a start time for each word', () => {
  for (const { id } of STORY_BOOKS) {
    showcaseById(id)!.spreads.filter((s) => s.beat !== 'back').forEach((spread, i) => {
      const take = recordedPage(id, i + 1);
      // Scarlet did not speak Moon Blanket's title: that page is silent
      if (id === 'moon-blanket' && i === 0) { assert.equal(take, null); return; }
      assert.ok(take, `${id} page ${i + 1}: no recording`);
      assert.equal(take.wordsAt.length, spread.text.split(/\s+/).filter(Boolean).length, `${id} page ${i + 1}: words changed since recording`);
      assert.ok(take.wordsAt.every((t, k) => t >= (take.wordsAt[k - 1] ?? 0) && t <= take.seconds * 1000), `${id} page ${i + 1}: word times`);
      assert.match(take.url, /kids%2Fstories%2Fv1%2F.*\.mp3\?alt=media&token=/);
    });
  }
});

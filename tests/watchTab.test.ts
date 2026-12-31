import { test } from 'node:test';
import assert from 'node:assert/strict';

import { splitWatchable, isCinemaVideo, resumePct, fmtDuration } from '../services/watchTabCore';

const v = (id: string, extra: Record<string, any> = {}) => ({ id, title: `t${id}`, thumbnailUrl: 'x.jpg', ...extra });

test('cinema titles are split from Reello videos the same way Cinema does', () => {
  const { cinema, reello } = splitWatchable([
    v('1', { genre: 'Movie' }), v('2', { subType: 'TV_SERIES' }), v('3', { genre: 'Vlog' }), v('4'),
  ]);
  assert.deepEqual(cinema.map(x => x.id), ['1', '2']);
  assert.deepEqual(reello.map(x => x.id), ['3', '4']);
});

test('items without a title or image are dropped, and lists are capped', () => {
  const { reello } = splitWatchable([v('1', { title: '' }), v('2', { thumbnailUrl: undefined }), v('3', { thumbnailUrl: undefined, coverImageUrl: 'c.jpg' })]);
  assert.deepEqual(reello.map(x => x.id), ['3']);
  assert.equal(splitWatchable(Array.from({ length: 30 }, (_, i) => v(String(i))), 12).reello.length, 12);
});

test('isCinemaVideo', () => {
  assert.equal(isCinemaVideo({ id: 'a', subType: 'MOVIE' }), true);
  assert.equal(isCinemaVideo({ id: 'a', genre: 'Music Video' }), false);
});

test('resume bar and duration badge', () => {
  assert.equal(resumePct(30, 120), 25);
  assert.equal(resumePct(500, 120), 100);
  assert.equal(resumePct(10, 0), 0);
  assert.equal(fmtDuration(65), '1:05');
  assert.equal(fmtDuration(3723), '1:02:03');
  assert.equal(fmtDuration(undefined), '');
});

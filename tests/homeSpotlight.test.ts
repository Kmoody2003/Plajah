import { test } from 'node:test';
import assert from 'node:assert/strict';

import { homeSpotlightCards, HOME_SPOTLIGHT_WINDOW_DAYS } from '../services/feedCardsCore';

const DAY = 86_400_000;
const now = 100 * DAY;

test('newcomers get spotlights with their picked homes first', () => {
  const cards = homeSpotlightCards({ picks: ['books'], pickedAt: now - DAY, followCount: 20, now });
  assert.ok(cards.length > 0 && cards.length <= 6);
  assert.deepEqual(cards.slice(0, 2).map(c => c.data.key), ['lorea', 'tela']);
  assert.ok(cards.slice(0, 2).every(c => c.data.picked));
  assert.ok(cards[0].score > cards[cards.length - 1].score);
});

test('a thin follow list keeps spotlights on even without picks', () => {
  assert.ok(homeSpotlightCards({ picks: [], followCount: 2, now }).length > 0);
});

test('settled members get none', () => {
  const pickedAt = now - (HOME_SPOTLIGHT_WINDOW_DAYS + 1) * DAY;
  assert.equal(homeSpotlightCards({ picks: ['music'], pickedAt, followCount: 12, now }).length, 0);
});

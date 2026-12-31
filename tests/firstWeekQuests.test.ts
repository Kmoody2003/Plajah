import { test } from 'node:test';
import assert from 'node:assert/strict';

import { questDone, questProgress, inFirstWeek, questForView, FIRST_WEEK_QUESTS } from '../services/firstWeekQuests';

const none = { followCount: 0, clubCount: 0 };

test('follow and club quests complete from live facts', () => {
  assert.equal(questDone('follow', { done: {} }, { followCount: 5, clubCount: 0 }), true);
  assert.equal(questDone('follow', { done: {} }, { followCount: 4, clubCount: 0 }), false);
  assert.equal(questDone('club', { done: {} }, { followCount: 0, clubCount: 1 }), true);
});

test('stored marks complete the other quests', () => {
  assert.equal(questDone('listen', { done: { listen: 1 } }, none), true);
  assert.equal(questDone('post', { done: {} }, none), false);
});

test('progress counts every quest and flags completion', () => {
  const all = Object.fromEntries(FIRST_WEEK_QUESTS.map(q => [q.id, 1]));
  assert.deepEqual(questProgress({ done: {} }, none), { done: 0, total: 6, complete: false });
  assert.deepEqual(questProgress({ done: all }, none), { done: 6, total: 6, complete: true });
});

test('first week is seven days from start; no start means not a newcomer', () => {
  const day = 86_400_000;
  assert.equal(inFirstWeek(0, 6 * day), true);
  assert.equal(inFirstWeek(0, 7 * day), false);
  assert.equal(inFirstWeek(undefined, 0), false);
});

test('navigation maps to quests', () => {
  assert.equal(questForView('LIVE_HUB', []), 'watch');
  assert.equal(questForView('DASHBOARD', []), 'explore');
  assert.equal(questForView('BOOKS', ['BOOKS']), 'explore');
  assert.equal(questForView('BOOKS', ['MUSIC']), null);
});

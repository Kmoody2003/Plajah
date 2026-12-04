import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedbackUrl, isChannelThread } from '../services/tv/alphaFeedback';

test('each channel has its own feedback link and finds its own thread', () => {
  assert.equal(feedbackUrl('8.5'), 'https://plajah.com/?discuss=tv-alpha-feedback&ch=8.5');
  assert.ok(isChannelThread('8.5 Plajah Toddler: tell us what you think', '8.5'));
  assert.ok(isChannelThread('Feedback for channel 8.5', '8.5'));
  assert.ok(!isChannelThread('18.5 something else', '8.5'));
  assert.ok(!isChannelThread('8.50 minutes', '8.5'));
  assert.ok(!isChannelThread('805 things', '8.5'));
});

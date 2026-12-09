import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { allMoments, journeyAlbum } from '../services/chora/discoverCuration';

test('every moment in every month has its own artwork on disk', () => {
  const byLabel = new Map<string, string>();
  for (let month = 0; month < 12; month++) for (const m of allMoments(new Date(2026, month, 15))) byLabel.set(m.label, m.art);
  assert.equal(byLabel.size, 13);
  assert.equal(new Set(byLabel.values()).size, 13);
  for (const [label, art] of byLabel) assert.ok(fs.existsSync(`public${art}`), `${label}: ${art}`);
});

test('a moment journey wears the moment art as its cover', () => {
  const journey: any = { id: 'moment:party', title: 'Party', blurb: '', items: [], art: '/chora/moments/party.webp' };
  assert.equal(journeyAlbum(journey).coverImage, journey.art);
});

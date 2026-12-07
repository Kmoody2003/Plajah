import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeShows, concertSearchLinks, type ArtistShow } from '../services/chora/artistEvents';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 6, 12);
const show = (id: string, days: number, city: string, source: ArtistShow['source']): ArtistShow =>
  ({ id, title: id, date: NOW + days * DAY, venue: 'V', city, source });

test('Plajah events lead, even when a found concert is sooner', () => {
  const out = mergeShows([show('p1', 20, 'Detroit', 'plajah')], [show('f1', 2, 'Chicago', 'bandsintown')], NOW);
  assert.deepEqual(out.map(s => s.id), ['p1', 'f1']);
});

test('a found concert on the same day and city as a Plajah event is the same show', () => {
  const out = mergeShows([show('p1', 5, 'Detroit', 'plajah')],
    [show('f1', 5, 'detroit ', 'ticketmaster'), show('f2', 5, 'Detroit', 'bandsintown'), show('f3', 9, 'Austin', 'bandsintown')], NOW);
  assert.deepEqual(out.map(s => s.id), ['p1', 'f3']);
});

test('past shows drop, found shows sort soonest first and dedupe across sources', () => {
  const out = mergeShows([show('pOld', -3, 'Detroit', 'plajah')],
    [show('f9', 9, 'Austin', 'bandsintown'), show('f4', 4, 'Paris', 'ticketmaster'), show('f4b', 4, 'Paris', 'bandsintown'), show('fOld', -1, 'X', 'bandsintown')], NOW);
  assert.deepEqual(out.map(s => s.id), ['f4', 'f9']);
});

test('concert search links are encoded per site', () => {
  const l = concertSearchLinks('Earth, Wind & Fire');
  assert.equal(l.length, 3);
  assert.ok(l.every(x => x.url.startsWith('https://') && x.url.includes('Earth%2C%20Wind%20%26%20Fire')));
});

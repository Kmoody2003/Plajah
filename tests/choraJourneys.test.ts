// Chora journeys: energy curves, Plajah-first slots, shelf blending, chart movement. Pure: tsx --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  shapeJourney, mixShelf, plajahShareFor, nativeSlots, curveAt, peakIndex, estimateEnergy, chartMovement,
  PLAJAH_SHARE_MIN, PLAJAH_SHARE_MAX, type JourneyCandidate,
} from '../services/chora/journeyShape';

const cand = (id: string, native: boolean, energy: number, artist = id): JourneyCandidate => ({
  track: { id, title: id, artist, url: `u:${id}`, artistId: artist } as any,
  album: { id: `a:${id}`, title: id, artist, coverImage: '', description: '', tracks: [], createdAt: 0, themeColor: '', ownerId: native ? `uid_${artist}` : `audius:${artist}` } as any,
  native, reason: 'test', energy,
});

const pool = () => [
  ...Array.from({ length: 6 }, (_, i) => cand(`n${i}`, true, 0.15 + i * 0.15, `nat${i}`)),
  ...Array.from({ length: 20 }, (_, i) => cand(`a${i}`, false, (i % 10) / 10 + 0.05, `aud${i}`)),
];

test('Plajah artists open the journey and hold the peak', () => {
  const out = shapeJourney(pool(), { shape: 'build', length: 16, share: 0.3 });
  assert.equal(out.length, 16);
  assert.equal(out[0].native, true, 'opener is a Plajah artist');
  assert.equal(out[peakIndex('build', 16)].native, true, 'peak is a Plajah artist');
  assert.ok(out.filter(c => c.native).length >= Math.ceil(16 * 0.3), 'meets the Plajah share');
  assert.ok(out.some(c => !c.native), 'Audius is in the mix');
});

test('a journey always includes Plajah when any Plajah song exists, even at a tiny share', () => {
  const p = [cand('only', true, 0.5), ...Array.from({ length: 12 }, (_, i) => cand(`a${i}`, false, 0.5, `aud${i}`))];
  const out = shapeJourney(p, { shape: 'steady', length: 10, share: 0.01 });
  assert.equal(out.filter(c => c.native).length, 1);
  assert.equal(out[0].native, true);
});

test('the build shape rises to the peak and lands lower', () => {
  const out = shapeJourney(pool(), { shape: 'build', length: 14, share: 0.3 });
  const e = out.map(c => c.energy as number);
  const peak = peakIndex('build', 14);
  const firstThird = e.slice(0, 4).reduce((s, x) => s + x, 0) / 4;
  assert.ok(e[peak] > firstThird, 'peak above the warm-up');
  assert.ok(e[e.length - 1] < e[peak], 'lands below the peak');
});

test('no artist plays twice in a row and no songs repeat', () => {
  const p = [...pool(), ...Array.from({ length: 8 }, (_, i) => cand(`dup${i}`, false, 0.5, 'sameArtist'))];
  const out = shapeJourney(p, { shape: 'steady', length: 20, share: 0.3 });
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].track.artistId, out[i - 1].track.artistId);
  assert.equal(new Set(out.map(c => c.track.id)).size, out.length);
});

test('the Plajah share grows with the native catalog', () => {
  assert.equal(plajahShareFor(0), PLAJAH_SHARE_MIN);
  assert.ok(plajahShareFor(500) > plajahShareFor(100));
  assert.equal(plajahShareFor(10_000), PLAJAH_SHARE_MAX);
});

test('reserved slots: opener, peak, then spread to the quota', () => {
  const s = nativeSlots(10, 4, 6);
  assert.equal(s.size, 4);
  assert.ok(s.has(0) && s.has(6));
  assert.equal(nativeSlots(5, 9, 2).size, 5);
});

test('mixShelf leads with Plajah, keeps the share, and fills with Audius', () => {
  const out = mixShelf(['n1', 'n2', 'n3'], ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'], 0.3, 8);
  assert.equal(out[0], 'n1');
  assert.equal(out.length, 8);
  assert.ok(out.filter(x => x.startsWith('n')).length >= Math.ceil(8 * 0.3) - 1);
  assert.deepEqual(mixShelf([], ['a1', 'a2'], 0.5, 5), ['a1', 'a2']);
  assert.deepEqual(mixShelf(['n1', 'n2'], [], 0.3, 5), ['n1', 'n2']);
});

test('energy estimate uses BPM, mood and genre', () => {
  const fast = estimateEnergy({ id: 'x', title: '', artist: '', url: '', genre: 'Electronic', audioAnalysis: { bpm: 150 } } as any);
  const slow = estimateEnergy({ id: 'y', title: '', artist: '', url: '', genre: 'R&B/Soul' } as any, 'Romantic');
  assert.ok(fast > 0.7 && slow < 0.45, `fast ${fast} slow ${slow}`);
  assert.equal(estimateEnergy({ id: 'z', title: '', artist: '', url: '' } as any), 0.5);
  assert.ok(curveAt('wind', 0) > curveAt('wind', 1));
});

test('chart movement: climbs, drops and new entries', () => {
  assert.deepEqual(chartMovement(['b', 'a', 'z'], ['a', 'b', 'c']), [1, -1, 'new']);
});

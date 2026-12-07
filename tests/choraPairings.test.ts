import test from 'node:test';
import assert from 'node:assert/strict';
import { pairArtists } from '../services/chora/discoverCuration';

const album = (id: string, artist: string, genre: string) => ({
  id, ownerId: `uid_${id}`, title: id, artist, genre, coverImage: '', description: '', createdAt: 0, themeColor: '', type: 'MUSIC',
  tracks: [0, 1].map(i => ({ id: `${id}_${i}`, title: `${id} ${i}`, artist, genre, url: `https://x.invalid/${id}${i}.mp3`, duration: 200 })),
}) as any;
const au = (id: string, artist: string, genre: string) => ({ id, title: id, artist, artistId: artist, genre, url: `https://a.invalid/${id}`, duration: 200, thumbnailUrl: '' }) as any;

test('pairings match genre words across naming styles, and fall back to energy for blank genres', () => {
  const albums = [album('a', 'Nia', 'R&B'), album('b', 'Blank', '')];
  const pool = [au('1', 'S1', 'R&B/Soul'), au('2', 'S2', 'R&B/Soul'), au('3', 'E1', 'Electronic'), au('4', 'E2', 'Electronic')];
  const pairs = pairArtists(albums, pool, 3);
  assert.equal(pairs.length, 2);
  assert.deepEqual(pairs[0].artists.map(a => a.name), ['Nia', 'S1', 'S2']);
  assert.ok(pairs[1].artists[0].native && pairs[1].artists.slice(1).every(a => !a.native));
});

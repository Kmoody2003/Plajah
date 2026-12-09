import test from 'node:test';
import assert from 'node:assert/strict';
import { isShareablePlaylist, playlistAsAlbum, requestListenTogether, resolveSharedMusic, takeListenTogether, BUILT_IN_ANTHEMS_ID, loadBuiltInPlaylist } from '../services/chora/playlistShare';
import { buildShareUrl } from '../services/deepLinkService';

const pl: any = { id: 'curated_MUSIC_1', ownerId: 'admin', title: 'Night Drive', authorName: 'Plajah', coverImage: 'c.jpg', tracks: [{ id: 't1' }], timestamp: 5 };
const sources = (over: any = {}) => ({
  fetchAlbum: async () => null,
  fetchPlaylist: async (id: string) => (id === pl.id ? pl : null),
  resolveAudius: async (id: string) => ({ id, title: 'Audius set', subType: 'PLAYLIST' }),
  builtIn: loadBuiltInPlaylist,
  ...over,
});

test('a curated playlist link names the playlist', () => {
  const u = new URL(buildShareUrl('playlist', pl.id), 'https://plajah.com');
  assert.equal(u.searchParams.get('type'), 'playlist');
  assert.equal(u.searchParams.get('id'), pl.id);
});

test('a shared id resolves to the playlist, with or without the playlist hint (party joiners pass none)', async () => {
  for (const prefer of [true, false]) {
    const a = await resolveSharedMusic(pl.id, sources(), prefer);
    assert.equal(a.id, pl.id);
    assert.equal(a.subType, 'PLAYLIST');
    assert.equal(a.tracks.length, 1);
  }
});

test('Audius, built-in and unknown ids', async () => {
  assert.equal((await resolveSharedMusic('audius:album:abc', sources())).title, 'Audius set');
  assert.equal((await resolveSharedMusic(BUILT_IN_ANTHEMS_ID, sources())).id, BUILT_IN_ANTHEMS_ID);
  assert.equal(await resolveSharedMusic('nope', sources()), null);
  assert.equal(await resolveSharedMusic('audius:album:x', sources({ resolveAudius: async () => { throw new Error('down'); } })), null);
});

test('only playlists someone else can open get share and Listen together', () => {
  assert.equal(isShareablePlaylist(playlistAsAlbum(pl)), true);
  assert.equal(isShareablePlaylist({ id: 'audius:album:abc', subType: 'PLAYLIST' }), true);
  for (const id of ['journey:hero:x', 'dailymix_abc_2026', 'smart:liked']) assert.equal(isShareablePlaylist({ id, subType: 'PLAYLIST' }), false, id);
  assert.equal(isShareablePlaylist({ id: 'playlist_1', subType: 'PLAYLIST', isPublic: false }), false);
  assert.equal(isShareablePlaylist({ id: 'album_1', subType: 'ALBUM' }), false);
});

test('a Listen together tap is taken once, by that playlist, while fresh', () => {
  requestListenTogether('a', 1000);
  assert.equal(takeListenTogether('b', 1001), false);
  assert.equal(takeListenTogether('a', 1002), true);
  assert.equal(takeListenTogether('a', 1003), false);
  requestListenTogether('a', 1000);
  assert.equal(takeListenTogether('a', 100000), false);
});

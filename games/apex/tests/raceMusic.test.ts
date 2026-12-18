import test from 'node:test';
import assert from 'node:assert/strict';
import { racePlaylist } from '../src/raceMusic';

test('race tracks rotate through the catalog without repeating across boundaries', () => {
  const tracks = ['a', 'b', 'c'].map(file => ({file}));
  const next = racePlaylist('a', () => 0);
  let previous = 'a';
  for (let cycle = 0; cycle < 5; cycle++) {
    const played = new Set();
    for (const _ of tracks) {
      const song = next(tracks)!;
      assert.notEqual(song, previous);
      previous = song;
      played.add(song);
    }
    assert.equal(played.size, tracks.length);
  }
  assert.equal(next([]), undefined);
  assert.equal(next([{file:'a'}]), 'a');
});

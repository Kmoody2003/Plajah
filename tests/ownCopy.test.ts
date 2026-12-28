import assert from 'node:assert/strict';
import test from 'node:test';
import { ownCopyIndex } from '../services/video/ownCopy';
const guid = 'e34dcccd-d10d-414e-9c52-90acb9157d75';
const c = ownCopyIndex({ zombie: { bunnyVideoId: guid, bunnyCdnHost: 'films.example', seconds: 10 } }, { zombie: { muxPlaybackId: 'AbC123xyz000' }, other: { muxPlaybackId: 'Other999zzzz' } });
const ours = `https://films.example/${guid}/playlist.m3u8`;
test('an old Mux address of a film we hold becomes our own copy', () => {
  assert.equal(c.address('https://stream.mux.com/AbC123xyz000.m3u8'), ours);
  assert.equal(c.byMuxId('AbC123xyz000'), ours);
  assert.deepEqual(c.video({ url: 'https://stream.mux.com/AbC123xyz000.m3u8' }), { host: 'films.example', guid });
  assert.equal(c.byFilm('public_domain_zombie'), ours);
});
test('every other address stays as it was', () => {
  for (const u of ['https://stream.mux.com/Other999zzzz.m3u8', 'https://a.example/film.mp4', '']) assert.equal(c.address(u), u);
  assert.equal(c.byMuxId(undefined), '');
});

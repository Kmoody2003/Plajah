// Glass playlist + the shared model: a pattern painted in Glass is a Timeline clip, scene
// sections from MEKA stay owned by the scenes, and editing a pattern reaches every clip.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGrooveDoc } from '../services/melos/beats/grooveDoc';
import { addPatternTrack, clipAt, erasePlaylistClip, paintPatternClip, paintableTracks, patternBeats, playlistBars } from '../services/melos/beats/playlist';
import { addScene, addSection, syncSongFromSections } from '../services/melos/beats/songSections';

const doc = () => newGrooveDoc('me', 'Test');

test('paint a pattern onto a track: clip length follows the pattern, no overlaps', () => {
  const d = doc();
  const pat = d.patterns[0];
  const tr = addPatternTrack(d, pat);
  assert.equal(patternBeats(pat), pat.length / 4);
  const a = paintPatternClip(d, tr.id, 0, pat.id);
  assert.ok(a);
  assert.equal(a!.lengthBeats, patternBeats(pat));
  assert.equal(paintPatternClip(d, tr.id, 0, pat.id), null, 'occupied');
  // A clip painted just before another is trimmed to fit.
  const b = paintPatternClip(d, tr.id, 12, pat.id);
  const c = paintPatternClip(d, tr.id, 12 - 2, pat.id);
  assert.ok(b && c);
  assert.equal(c!.startBeats + c!.lengthBeats, 12);
  assert.equal(clipAt(tr, 11)?.id, c!.id);
  // The painted clip lives in doc.arrangement — the same list the Timeline draws and plays.
  assert.ok(d.arrangement.find((t) => t.id === tr.id)!.clips.some((x) => x.id === a!.id));
});

test('erase removes hand-painted clips only; scene sections stay with the scenes', () => {
  const d = doc();
  const pat = d.patterns[0];
  const scene = addScene(d, { 0: pat.id }, 'Verse');
  addSection(d, scene.id, 2);
  syncSongFromSections(d);
  const groupTrack = d.arrangement.find((t) => t.songGroup === 0)!;
  const sec = groupTrack.clips.find((c) => c.sectionId)!;
  assert.ok(sec, 'section clip written');
  assert.equal(erasePlaylistClip(d, groupTrack.id, sec.id), false);
  assert.equal(paintPatternClip(d, groupTrack.id, sec.startBeats, pat.id), null, 'cannot paint over a section');
  // Paint after the section, then a re-sync keeps the hand-painted clip.
  const hand = paintPatternClip(d, groupTrack.id, sec.startBeats + sec.lengthBeats, pat.id)!;
  syncSongFromSections(d);
  assert.ok(groupTrack.clips.some((c) => c.id === hand.id));
  assert.equal(erasePlaylistClip(d, groupTrack.id, hand.id), true);
  assert.ok(!groupTrack.clips.some((c) => c.id === hand.id));
});

test('one pattern, every view: clips reference the pattern, so an edit reaches them all', () => {
  const d = doc();
  const pat = d.patterns[0];
  const tr = addPatternTrack(d, pat);
  paintPatternClip(d, tr.id, 0, pat.id);
  paintPatternClip(d, tr.id, 8, pat.id);
  (pat.steps[0] ??= {})[3] = { v: 90 };
  const users = d.arrangement.flatMap((t) => t.clips).filter((c) => c.patternId === pat.id); // the default song's clip too
  assert.equal(tr.clips.length, 2);
  assert.ok(users.length >= 2);
  assert.ok(users.every((c) => d.patterns.find((p) => p.id === c.patternId)!.steps[0][3].v === 90));
});

test('paintable tracks and bar count', () => {
  const d = doc();
  const before = paintableTracks(d).length;
  const tr = addPatternTrack(d);
  assert.equal(paintableTracks(d).length, before + 1);
  assert.equal(playlistBars(d), 16);
  paintPatternClip(d, tr.id, 80, d.patterns[0].id);
  assert.ok(playlistBars(d) >= 24);
});

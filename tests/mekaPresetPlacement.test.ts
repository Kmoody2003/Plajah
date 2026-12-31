// Drum presets never overwrite what you have, and preview on the kit loaded in MEKA. Pure — tsx --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGrooveDoc } from '../services/melos/beats/grooveDoc';
import { applyGenrePreset, GENRE_PRESETS } from '../services/melos/beats/genrePresets';
import { applyDrummerPreset, DRUMMER_PRESETS } from '../services/melos/beats/drummers/library';
import { canReplacePattern, placePresetPatterns } from '../services/melos/beats/presetPlacement';
import { drummerKitPhrase, patternKitPhrase } from '../services/melos/beats/drummers/kitAudition';
import { resolveRolePads } from '../services/melos/beats/drummers/roles';

const mine = () => {
  const d = newGrooveDoc('u', 'presets');
  const cur = d.patterns[0];
  cur.name = 'My beat';
  cur.steps = { 0: { 0: { v: 110 }, 8: { v: 100 } } };
  return { d, cur };
};

test('Add as new: the preset lands as a new pattern and the current one is untouched', () => {
  const { d, cur } = mine();
  const before = JSON.stringify(cur);
  const n = d.patterns.length;
  const ids = placePresetPatterns(d, [applyGenrePreset(d, GENRE_PRESETS[0])], 'new', cur.id);
  assert.equal(d.patterns.length, n + 1);
  assert.notEqual(ids[0], cur.id);
  assert.equal(JSON.stringify(d.patterns.find((p) => p.id === cur.id)), before);
});

test('Replace: the current pattern takes the preset and a copy keeps what it had', () => {
  const { d, cur } = mine();
  const oldSteps = JSON.stringify(cur.steps);
  const n = d.patterns.length;
  const ids = placePresetPatterns(d, [applyGenrePreset(d, GENRE_PRESETS[0])], 'replace', cur.id);
  assert.equal(ids[0], cur.id, 'same id, so scenes and clips using it play the new groove');
  assert.equal(d.patterns.length, n + 1, 'one extra pattern: the copy');
  const i = d.patterns.findIndex((p) => p.id === cur.id);
  const backup = d.patterns[i + 1];
  assert.equal(backup.name, 'My beat (before)');
  assert.equal(JSON.stringify(backup.steps), oldSteps);
  assert.notEqual(JSON.stringify(cur.steps), oldSteps);
  assert.equal(cur.name, GENRE_PRESETS[0].make().name);
});

test('Replace a drummer phrase: first chunk into the current pattern, the rest as new', () => {
  const { d, cur } = mine();
  const preset = DRUMMER_PRESETS[0];
  const pushed = applyDrummerPreset(d, preset, { bank: 0, seed: 7, bars: 8, kit: 'keep', setTempo: false }).patternIds;
  assert.equal(pushed.length, 2);
  const ids = placePresetPatterns(d, pushed, 'replace', cur.id);
  assert.deepEqual(ids, [cur.id, pushed[1]]);
  assert.ok(!d.patterns.some((p) => p.id === pushed[0]), 'the moved chunk is not left behind as a duplicate');
  assert.ok(d.patterns.some((p) => p.name === 'My beat (before)'));
});

test('Replace only within the same Group; otherwise it adds as new', () => {
  const { d, cur } = mine();
  cur.groupIdx = 1;
  assert.equal(canReplacePattern(d, cur.id, 0), false);
  const n = d.patterns.length;
  const ids = placePresetPatterns(d, [applyGenrePreset(d, GENRE_PRESETS[0])], 'replace', cur.id);
  assert.notEqual(ids[0], cur.id);
  assert.equal(d.patterns.length, n + 1);
  assert.equal(cur.name, 'My beat');
});

test('Preview plays the kit loaded in MEKA: hits go to the Group pads applying would use', () => {
  const d = newGrooveDoc('u', 'kit');
  const preset = DRUMMER_PRESETS[0];
  const pads = new Set(Object.values(resolveRolePads(d, 0)));
  const ph = drummerKitPhrase(d, preset, 0, 4, preset.bpm, 3);
  assert.equal(ph.steps, 64);
  assert.ok(ph.hits.length > 10);
  for (const h of ph.hits) assert.ok(pads.has(h.pad) && h.pad < 16, `pad ${h.pad} in Group A`);
  const g = GENRE_PRESETS[0].make();
  const gp = patternKitPhrase(g);
  assert.equal(gp.steps, g.length);
  assert.ok(gp.hits.length > 0 && gp.hits.every((h) => h.vel > 0 && h.pos >= 0));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSongPrompt } from '../services/melos/direct/songPrompt';
import { compileSongBrief } from '../services/melos/direct/songBrief';
import { SIGNATURE_COUNCILS, SIGNATURE_SEATS, reviewWithCouncil, seatStyleTags } from '../services/melos/council/signatureCouncils';
import { SCALES } from '../services/melos/theory';

const brief = (style: string, lyrics: string) => compileSongBrief(parseSongPrompt({ style, lyrics }));

test('two councils of eight original seats', () => {
  assert.equal(SIGNATURE_COUNCILS.composer.seats.length, 8);
  assert.equal(SIGNATURE_COUNCILS.producer.seats.length, 8);
  assert.equal(new Set(SIGNATURE_SEATS.map((s) => s.id)).size, 16);
});

test('no seat is named after, or tags with, the artist it draws from', () => {
  for (const s of SIGNATURE_SEATS) {
    const surname = s.inspiredBy.split(' ').pop()!.toLowerCase();
    const shown = [s.name, s.title, s.aesthetic, ...s.signatures, ...s.tags, s.voice, ...s.questions].join(' ').toLowerCase();
    assert.ok(!shown.includes(surname), `${s.id} mentions ${surname}`);
  }
  assert.ok(seatStyleTags(SIGNATURE_SEATS.map((s) => s.id), 200).length > 50);
});

test('taste modes are real scale ids', () => {
  const ids = new Set(SCALES.map((x) => x.id));
  for (const s of SIGNATURE_SEATS) for (const m of s.taste.modes ?? []) assert.ok(ids.has(m), `${s.id}: ${m}`);
});

test('composer council flags a theme that never returns', () => {
  const b = brief('epic trailer, heroic brass, D minor', '[Intro | 8 bars | p]\n[Build | 8 bars | mf]\n[Drop | 16 bars | ff]');
  const r = reviewWithCouncil('composer', b);
  assert.ok(r.notes.some((n) => n.from === 'aldric-vane' && n.level === 'problem' && /comes back/.test(n.message)));
  assert.ok(r.notes.every((n) => n.message.length > 10));
});

test('producer council: the reducer trims a big lineup, and the review is deterministic', () => {
  const b = brief('epic trailer, massive war drums, heroic brass, choir, strings, piano, D minor', '[Intro | 8 bars | p]\n[Theme | 16 bars | f]\n[Theme | 16 bars | ff]');
  const a = reviewWithCouncil('producer', b);
  const again = reviewWithCouncil('producer', b);
  assert.deepEqual(a, again);
  if (b.lineup.length > 4) assert.ok(a.notes.some((n) => n.from === 'abbot-lane' && /let go of/.test(n.message)));
  assert.ok(a.notes.filter((n) => n.level === 'info').length >= 8, 'every seat offers a signature move');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blend, rank, toSearchDoc, wordScore, textHash, type SearchDoc } from '../services/search/semanticCore';

test('private, draft, unlisted and future albums never enter the index', () => {
  const now = 1_000;
  assert.equal(toSearchDoc('albums', 'a', { title: 'X', isPrivate: true }, now), null);
  assert.equal(toSearchDoc('albums', 'a', { title: 'X', isDraft: true }, now), null);
  assert.equal(toSearchDoc('albums', 'a', { title: 'X', visibility: 'unlisted' }, now), null);
  assert.equal(toSearchDoc('albums', 'a', { title: 'X', isScheduled: true, releaseDate: 2_000 }, now), null);
  assert.equal(toSearchDoc('organizations', 'o', { name: 'Hidden church', isPublic: false }, now), null);
  assert.equal(toSearchDoc('articles', 'r', { title: 'Draft', isPublic: false }, now), null);
});

test('catalog rows become typed entries', () => {
  assert.equal(toSearchDoc('albums', 'b', { title: 'Pride', type: 'BOOK' })?.type, 'BOOK');
  assert.equal(toSearchDoc('albums', 'p', { title: 'Talk', subType: 'PODCAST' })?.type, 'PODCAST');
  assert.equal(toSearchDoc('videos', 'm', { title: 'Film', category: 'MOVIE' })?.type, 'MOVIE');
  const org = toSearchDoc('organizations', 'o', { name: 'Greater Grace', orgType: 'CHURCH', city: 'Detroit', state: 'MI', isPublic: true, mission: 'Feeding families' });
  assert.equal(org?.key, 'ORG:o');
  assert.match(org!.subtitle!, /church · Detroit, MI/);
  assert.match(org!.text, /Feeding families/);
});

test('word score prefers exact and leading title matches', () => {
  const d = { title: 'Blue Lantern Jazz', text: 'Blue Lantern Jazz. live band. 1920s' };
  assert.ok(wordScore(d, 'blue lantern jazz') > wordScore(d, 'blue lantern'));
  assert.ok(wordScore(d, 'blue lantern') > wordScore(d, 'lantern'));
  assert.ok(wordScore(d, 'live band') > 0);
  assert.equal(wordScore(d, 'opera'), 0);
});

test('meaning alone can rank a result with no shared words; words alone still work without the model', () => {
  assert.equal(blend(0.4, 0), 0);
  assert.ok(blend(0.7, 0) > 0.4);
  assert.ok(blend(null, 1) >= 0.5);
});

const v = (...xs: number[]) => { const a = Float32Array.from(xs); const n = Math.hypot(...xs); return a.map(x => x / n); };

test('rank: closest meaning first, weak tail cut, one type cannot take every place', () => {
  const docs: SearchDoc[] = [
    { key: 'MUSIC:1', type: 'MUSIC', id: '1', title: 'Gospel choir', text: 'Gospel choir' },
    { key: 'ORG:2', type: 'ORG', id: '2', title: 'Food pantry', text: 'Food pantry' },
    { key: 'GAME:3', type: 'GAME', id: '3', title: 'Car racing', text: 'Car racing' },
    ...Array.from({ length: 10 }, (_, i) => ({ key: `MUSIC:s${i}`, type: 'MUSIC' as const, id: `s${i}`, title: `Hymn ${i}`, text: 'hymn' })),
  ];
  const vectors = new Map<string, Float32Array>([
    ['MUSIC:1', v(1, 0, 0)], ['ORG:2', v(0, 1, 0)], ['GAME:3', v(0, 0, 1)],
    ...Array.from({ length: 10 }, (_, i) => [`MUSIC:s${i}`, v(1, 0.05, 0)] as [string, Float32Array]),
  ]);
  const hits = rank(docs, vectors, 'songs to praise god', v(1, 0.1, 0), { perType: 4 });
  assert.equal(hits[0].type, 'MUSIC');
  assert.ok(hits.filter(h => h.type === 'MUSIC').length <= 4);
  assert.ok(!hits.some(h => h.type === 'GAME'), 'unrelated meaning is cut');
  const words = rank(docs, vectors, 'food pantry', null);
  assert.deepEqual(words.map(h => h.id), ['2'], 'word search while the model loads');
  assert.deepEqual(rank(docs, vectors, 'pantry', null, { types: ['GAME'] }), []);
});

test('text hash changes when text changes', () => {
  assert.equal(textHash('a b'), textHash('a b'));
  assert.notEqual(textHash('a b'), textHash('a c'));
});

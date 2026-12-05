import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRound, makeRounds } from '../services/kids/countingOn';
import { moveFocus, remoteAction, startFocus } from '../services/kids/remote';
import { SEGMENTS } from '../services/kids/segments';
import { pickTake, SONG_TAKES } from '../services/kids/songTakes';
import { SONG_TIMINGS } from '../services/kids/songTimings';
import { SAME_START } from '../services/kids/segments/phonics';
import { newSession, record, summarize } from '../services/kids/sessionStats';
import { beatSeconds, segmentSeconds, type Age, type Beat } from '../services/kids/types';

const MAX_WORDS: Record<Age, number> = { toddler: 7, prek: 10, k2: 12 };
const startsWith = (k: string) => Object.entries(SAME_START).find(([, words]) => words.includes(k as never))?.[0];
const spoken = (b: Beat) => (b.k === 'say' ? [b.text] : b.k === 'ask' ? [b.text, b.praise, b.retry] : []);
const all = () => Object.entries(SEGMENTS).flatMap(([id, make]) => Array.from({ length: 40 }, (_, seed) => ({ id, seed, s: make(seed) })));

test('every generated counting round is correct, across many seeds', () => {
  for (let seed = 0; seed < 2000; seed++) for (const r of makeRounds(seed)) assert.deepEqual(checkRound(r), [], `seed ${seed}`);
});

test('same seed gives the same segment', () => {
  for (const make of Object.values(SEGMENTS)) assert.deepEqual(make(7), make(7));
});

test('lessons are about four minutes, visit pieces one to three', () => {
  for (const { id, seed, s } of all()) {
    const t = segmentSeconds(s);
    const [low, high] = /^[tpk]-/.test(id) ? [60, 200] : [220, 275];
    assert.ok(t >= low && t <= high, `${id} seed ${seed}: ${t.toFixed(0)}s`);
    assert.ok(s.beats.every((b) => beatSeconds(b) > 0));
  }
});

test('sentences stay short for the age', () => {
  for (const { s } of all()) for (const b of s.beats) for (const text of spoken(b))
    for (const sentence of text.split(/[.!?]/)) assert.ok(sentence.trim().split(/\s+/).length <= MAX_WORDS[s.age], `${s.id}: ${text}`);
});

test('each question has exactly one right choice, and the answer index points at it', () => {
  for (const { s } of all()) for (const b of s.beats) {
    if (b.k !== 'ask') continue;
    assert.ok(b.answer >= 0 && b.answer < b.choices.length);
    assert.equal(new Set(b.choices.map((c) => JSON.stringify(c))).size, b.choices.length);
    const c = b.choices[b.answer];
    if ('n' in c) { if (b.board.type === 'count') assert.equal(b.board.shown + c.n, b.board.total); continue; }
    const others = b.choices.filter((_, i) => i !== b.answer);
    if (s.id === 'shapes' && 'item' in c) assert.ok(b.text.includes(c.item.kind), b.text);
    // phonics answers are checked by code: exactly one picture matches
    if (s.id === 'samestart' && 'item' in c && b.board.type === 'big') {
      const want = startsWith(b.board.item.kind);
      assert.equal(startsWith(c.item.kind), want);
      for (const o of others) assert.ok('item' in o && startsWith(o.item.kind) !== want);
    }
    if (s.id === 'atfamily' && 'item' in c) { assert.ok(c.item.kind.endsWith('at')); for (const o of others) assert.ok('item' in o && !o.item.kind.endsWith('at')); }
    if (s.id === 'atfamily' && 'word' in c && b.board.type === 'big') assert.equal(c.word, b.board.item.kind);
  }
});

test('toddlers are never asked to tap; bedtime has no questions, slow songs, and ends faded', () => {
  for (const { s } of all()) {
    if (s.age === 'toddler') assert.ok(s.beats.every((b) => b.k !== 'ask'));
    if (s.dayPart !== 'bedtime') continue;
    assert.ok(s.beats.every((b) => b.k !== 'ask' && (b.k !== 'song' || b.bpm <= 70) && (b.k !== 'say' || (!b.hop && !b.sound))));
    const last = s.beats[s.beats.length - 1];
    assert.ok(last.k === 'title' && last.fade);
  }
});

test('each song line has one note and one length per word', () => {
  for (const { s } of all()) for (const b of s.beats) {
    if (b.k !== 'song') continue;
    for (const l of b.lines) { assert.equal(l.notes.length, l.words.length, l.words.join(' ')); assert.equal(l.beats.length, l.words.length, l.words.join(' ')); }
  }
});

test('remote: the ring starts in the middle, skips tried choices and does not wrap', () => {
  assert.equal(startFocus(3), 1);
  assert.equal(moveFocus(1, 1, 3, new Set()), 2);
  assert.equal(moveFocus(2, 1, 3, new Set()), 2);
  assert.equal(moveFocus(0, -1, 3, new Set()), 0);
  assert.equal(moveFocus(0, 1, 3, new Set([1])), 2);
  assert.equal(startFocus(3, new Set([1])), 0);
  assert.equal(remoteAction('Enter'), 'ok');
  assert.equal(remoteAction('ArrowUp'), null);
});

test('session stats add up, and shared watching is not credited to one child', () => {
  const seg = { id: 'x', title: 'X', age: 'k2' as const, goal: 'g' };
  let s = newSession({ id: 'a', name: 'Ava', kind: 'child' }, 0);
  s = record(s, { type: 'watched', ...seg, seconds: 60 });
  s = record(s, { type: 'watched', ...seg, seconds: 60 });
  s = record(s, { type: 'answer', record: { segment: 'x', question: 'q1', tries: 1, correct: true } });
  s = record(s, { type: 'answer', record: { segment: 'x', question: 'q2', tries: 2, correct: true } });
  s = record(s, { type: 'answer', record: { segment: 'x', question: 'q3', tries: 0, correct: false } });
  s = record(s, { type: 'finished', id: 'x' });
  assert.deepEqual(summarize(s), { minutes: 2, finished: 1, asked: 3, answered: 2, firstTry: 1, goals: ['g'], creditable: true });
  assert.equal(summarize(newSession({ id: 't', name: 'All', kind: 'together' }, 0)).creditable, false);
});

test('every song keeps two takes and either can be picked', () => {
  assert.equal(Object.keys(SONG_TAKES).length, 31);   // 18 lesson songs, 13 visit songs
  const ids = Object.values(SONG_TAKES).flat();
  assert.equal(new Set(ids).size, 62);
  for (const song of Object.keys(SONG_TAKES)) {
    // a take that is not saved yet is never offered
    const saved = SONG_TAKES[song].filter((clip) => clip in SONG_TIMINGS);
    assert.equal(pickTake(song, () => 0)?.clip, saved[0]);
    assert.equal(pickTake(song, () => 0.999)?.clip, saved[saved.length - 1]);
  }
  assert.equal(pickTake('nope'), null);
});

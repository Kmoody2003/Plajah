import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GuideSession, gradeFor, type GuideNote } from '../services/melos/teach/guidePlay';
import { EXERCISES, displayRange } from '../services/melos/teach/exercises';
import { coachAfter, coachOn } from '../services/melos/teach/coach';

const n = (id: number, key: number, start: number, hand: 'L' | 'R' = 'R'): GuideNote => ({ id, key, start, len: 0.9, hand });
const MPB = 500; // 120 bpm

test('grades by timing', () => {
  assert.equal(gradeFor(20, 150), 'perfect');
  assert.equal(gradeFor(60, 150), 'good');
  assert.equal(gradeFor(120, 150), 'ok');
  assert.equal(gradeFor(200, 150), 'miss');
});

test('wait mode holds the cursor on the next note until it is played', () => {
  const s = new GuideSession([n(1, 60, 0), n(2, 62, 1)], { mode: 'wait', bpm: 120, hands: 'both', leadIn: 0 });
  s.advance(5000);
  assert.equal(s.beat, 0);
  assert.deepEqual(s.waiting().map((x) => x.key), [60]);
  const wrong = s.noteOn(61);
  assert.equal(wrong[0].kind, 'wrong');
  const hit = s.noteOn(60);
  assert.equal(hit[0].kind, 'hit');
  s.advance(5000);
  assert.equal(s.beat, 1);
  s.noteOn(62);
  const end = s.advance(1000);
  assert.ok(end.some((e) => e.kind === 'done'));
  const st = s.stats();
  assert.equal(st.hits, 2);
  assert.equal(st.wrongNotes, 1);
  assert.equal(st.troubleKeys[0].key, 60);
});

test('wait mode needs every note of a chord', () => {
  const s = new GuideSession([n(1, 48, 0, 'L'), n(2, 52, 0, 'L'), n(3, 55, 0, 'L'), n(4, 60, 1, 'L')], { mode: 'wait', bpm: 120, hands: 'both', leadIn: 0 });
  s.noteOn(48); s.noteOn(55);
  s.advance(2000);
  assert.equal(s.beat, 0);
  s.noteOn(52);
  s.advance(2000);
  assert.equal(s.beat, 1);
});

test('flow mode times hits and misses late notes', () => {
  const s = new GuideSession([n(1, 60, 0), n(2, 62, 1), n(3, 64, 2)], { mode: 'flow', bpm: 120, hands: 'both', leadIn: 0, windowMs: 150 });
  s.advance(40);                                   // 40 ms late
  const h = s.noteOn(60);
  assert.equal(h[0].kind, 'hit');
  assert.equal((h[0] as { timingMs: number }).timingMs, 40);
  s.advance(MPB - 40 - 60);                         // 60 ms before beat 1
  const h2 = s.noteOn(62);
  assert.equal((h2[0] as { timingMs: number }).timingMs, -60);
  const ev = s.advance(MPB + 60 + 200);             // past beat 2's window, never played
  assert.ok(ev.some((e) => e.kind === 'miss'));
  const st = s.stats();
  assert.equal(st.hits, 2);
  assert.equal(st.misses, 1);
  assert.equal(st.biasMs, -10);
});

test('the other hand is played for you and not scored', () => {
  const s = new GuideSession([n(1, 48, 0, 'L'), n(2, 60, 0, 'R')], { mode: 'wait', bpm: 120, hands: 'R', leadIn: 0 });
  assert.deepEqual(s.waiting().map((x) => x.key), [60]);
  s.noteOn(60);
  const ev = s.advance(2000);
  assert.ok(ev.some((e) => e.kind === 'done'));
  assert.equal(s.stats().scored, 1);
});

test('loop ramps tempo after a clean pass and keeps going', () => {
  const s = new GuideSession([n(1, 60, 0), n(2, 62, 1)], { mode: 'wait', bpm: 100, hands: 'both', leadIn: 0, loop: [0, 2], ramp: 0.05, targetBpm: 120 });
  s.noteOn(60); s.advance(1000); s.noteOn(62);
  const ev = s.advance(2000);
  const pass = ev.find((e) => e.kind === 'pass') as { clean: boolean; bpm: number };
  assert.equal(pass.clean, true);
  assert.equal(pass.bpm, 105);
  assert.equal(s.finished, false);
  assert.equal(s.waiting()[0].key, 60);
});

test('wrong octave is called out', () => {
  const s = new GuideSession([n(1, 60, 0)], { mode: 'wait', bpm: 120, hands: 'both', leadIn: 0 });
  const ev = s.noteOn(72);
  const line = coachOn(ev[0]);
  assert.match(line!.text, /octave too high/);
});

test('coach names rushing in the teacher\'s voice', () => {
  const line = coachAfter({ scored: 10, hits: 10, misses: 0, wrongNotes: 0, accuracy: 1, meanAbsMs: 50, biasMs: -50, streak: 10, bestStreak: 10, xp: 70, perfect: 0, good: 10, ok: 0, troubleKeys: [], passes: 1, cleanPasses: 1 }, 'marcus');
  assert.equal(line.tone, 'fix');
  assert.match(line.text, /ms early/);
});

test('every exercise fits a 25-key controller and has unique note ids', () => {
  const ids = new Set<number>();
  for (const ex of EXERCISES) {
    for (const note of ex.notes) {
      assert.ok(note.key >= 48 && note.key <= 72, `${ex.id} key ${note.key} outside C3–C5`);
      assert.ok(!ids.has(note.id), `${ex.id} duplicate id`);
      ids.add(note.id);
    }
    const [lo, hi] = displayRange(ex.notes);
    assert.ok(hi - lo + 1 >= 25);
    // Every exercise can be played start to finish in wait mode.
    const s = new GuideSession(ex.notes, { mode: 'wait', bpm: ex.bpm, hands: 'both', leadIn: 0 });
    let guard = 0;
    while (!s.finished && guard++ < 1000) {
      for (const w of s.waiting()) s.noteOn(w.key);
      s.advance(250);
    }
    assert.ok(s.finished, `${ex.id} never finished`);
    assert.equal(s.stats().accuracy, 1, ex.id);
  }
});

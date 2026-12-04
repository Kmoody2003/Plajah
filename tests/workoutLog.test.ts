import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as w from '../services/health/workoutLog';

const day = (date: string, names: string[], updatedAt?: number): w.WorkoutDay => ({
  ...w.emptyDay(date),
  exercises: names.map((name, i) => ({ exerciseId: i, name, sets: [{ reps: 10, weight: 0 }] })),
  ...(updatedAt ? { updatedAt } : {}),
});

test('adding an exercise gives it one set; blank names add nothing', () => {
  const empty = w.emptyDay('2026-12-04');
  assert.deepEqual(w.addExercise(empty, ' Squat ', 7).exercises, [{ exerciseId: 7, name: 'Squat', sets: [{ reps: 10, weight: 0 }] }]);
  assert.equal(w.addExercise(empty, '   '), empty);
});

test('removing an exercise or its last set removes it', () => {
  const d = day('2026-12-04', ['Squat', 'Plank']);
  assert.deepEqual(w.removeExercise(d, 0).exercises.map(e => e.name), ['Plank']);
  assert.deepEqual(w.removeSet(d, 1, 0).exercises.map(e => e.name), ['Squat']);
  assert.equal(w.addSet(d, 0).exercises[0].sets.length, 2);
  assert.equal(w.updateSet(d, 0, 0, 'weight', 45).exercises[0].sets[0].weight, 45);
});

test('the later edit of a day wins and only newer days are uploaded', () => {
  const cloud = [day('2026-12-04', ['Cloud'], 200), day('2026-12-03', ['Cloud old'], 100)];
  const local = [day('2026-12-04', ['Stale'], 150), day('2026-12-03', ['Local newer'], 300), day('2026-12-01', ['Legacy'])];
  const { days, toUpload } = w.mergeLogs(cloud, local);
  assert.deepEqual(days.map(d => d.exercises[0].name), ['Cloud', 'Local newer', 'Legacy']);
  assert.deepEqual(toUpload.map(d => d.date), ['2026-12-03', '2026-12-01']);
  assert.equal(w.mergeLogs(days, days).toUpload.length, 0);
});

test('keeps the newest days only', () => {
  const many = Array.from({ length: w.KEPT_DAYS + 5 }, (_, i) => day(w.localDate(new Date(2026, 0, i + 1)), ['x']));
  const kept = w.mergeLogs([], many);
  assert.equal(kept.days.length, w.KEPT_DAYS);
  assert.equal(kept.toUpload.length, w.KEPT_DAYS);
});

test('a day is dated by the local calendar', () => {
  assert.equal(w.localDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

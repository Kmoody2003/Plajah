// The workout log: one entry per calendar day. Pure functions, no storage.

export interface WorkoutSet { reps: number; weight: number; }
export interface LoggedExercise { exerciseId: number; name: string; sets: WorkoutSet[]; }
export interface WorkoutDay {
  id: string;
  date: string; // YYYY-MM-DD on the person's own calendar
  exercises: LoggedExercise[];
  notes: string;
  updatedAt?: number; // entries saved before cloud sync have none
}

export const KEPT_DAYS = 90;

export const localDate = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const emptyDay = (date: string): WorkoutDay => ({ id: `d-${date}`, date, exercises: [], notes: '' });

const newestFirst = (days: WorkoutDay[]) => [...days].sort((a, b) => b.date.localeCompare(a.date)).slice(0, KEPT_DAYS);

export const isWorkoutDay = (d: any): d is WorkoutDay =>
  !!d && typeof d.date === 'string' && Array.isArray(d.exercises);

export const putDay = (log: WorkoutDay[], day: WorkoutDay): WorkoutDay[] =>
  newestFirst([day, ...log.filter(d => d.date !== day.date)]);

/**
 * One list from the account copy and the copy on this device. For each date the
 * later edit wins; `toUpload` is what the account does not have yet.
 */
export const mergeLogs = (cloud: WorkoutDay[], local: WorkoutDay[]) => {
  const byDate = new Map(cloud.map(d => [d.date, d]));
  const newer: WorkoutDay[] = [];
  for (const d of local) {
    const theirs = byDate.get(d.date);
    if (!theirs || (d.updatedAt ?? 0) > (theirs.updatedAt ?? 0)) {
      byDate.set(d.date, d);
      newer.push(d);
    }
  }
  const days = newestFirst([...byDate.values()]);
  return { days, toUpload: newer.filter(d => days.includes(d)) };
};

export const addExercise = (day: WorkoutDay, name: string, id: number = Date.now()): WorkoutDay => {
  const clean = name.trim();
  if (!clean) return day;
  return { ...day, exercises: [...day.exercises, { exerciseId: id, name: clean, sets: [{ reps: 10, weight: 0 }] }] };
};

export const removeExercise = (day: WorkoutDay, index: number): WorkoutDay =>
  ({ ...day, exercises: day.exercises.filter((_, i) => i !== index) });

const editSets = (day: WorkoutDay, index: number, edit: (sets: WorkoutSet[]) => WorkoutSet[]): WorkoutDay => ({
  ...day,
  exercises: day.exercises.map((e, i) => (i === index ? { ...e, sets: edit(e.sets) } : e)).filter(e => e.sets.length > 0),
});

export const addSet = (day: WorkoutDay, index: number): WorkoutDay =>
  editSets(day, index, sets => [...sets, { reps: 10, weight: 0 }]);

export const updateSet = (day: WorkoutDay, index: number, set: number, field: keyof WorkoutSet, value: number): WorkoutDay =>
  editSets(day, index, sets => sets.map((s, j) => (j === set ? { ...s, [field]: value } : s)));

/** Removing the last set removes the exercise. */
export const removeSet = (day: WorkoutDay, index: number, set: number): WorkoutDay =>
  editSets(day, index, sets => sets.filter((_, j) => j !== set));

// The workout log for one person. Signed in: saved to users/{uid}/prefs/fitnessLog
// (owner only in firestore.rules) and kept current across devices; this device's
// copy is a cache. Signed out: this device only.
import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteField, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import {
  emptyDay, isWorkoutDay, localDate, mergeLogs, putDay, type WorkoutDay,
} from '../../services/health/workoutLog';

export type LogStatus = 'device' | 'saving' | 'saved' | 'error';

const cacheKey = (uid?: string) => `plajahFitnessLog_${uid ?? 'guest'}`;

const readCache = (key: string): WorkoutDay[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v.filter(isWorkoutDay) : [];
  } catch { return []; }
};
const writeCache = (key: string, days: WorkoutDay[]) => {
  try { localStorage.setItem(key, JSON.stringify(days)); } catch { /* storage full or blocked */ }
};

export function useWorkoutLog(uid?: string) {
  const key = cacheKey(uid);
  const [state, setState] = useState(() => ({ key, days: readCache(key) }));
  const [status, setStatus] = useState<LogStatus>(uid ? 'saving' : 'device');
  const latest = useRef(state);

  const show = useCallback((k: string, days: WorkoutDay[]) => {
    latest.current = { key: k, days };
    setState(latest.current);
    writeCache(k, days);
  }, []);

  const upload = useCallback((id: string, days: WorkoutDay[], dropped: string[] = []) => {
    const patch: Record<string, unknown> = {};
    for (const d of days) patch[d.date] = d;
    for (const date of dropped) patch[date] = deleteField();
    setDoc(doc(db, 'users', id, 'prefs', 'fitnessLog'), { days: patch }, { merge: true })
      .catch(() => setStatus('error'));
  }, []);

  useEffect(() => {
    show(key, readCache(key));
    setStatus(uid ? 'saving' : 'device');
    if (!uid) return;
    return onSnapshot(
      doc(db, 'users', uid, 'prefs', 'fitnessLog'),
      { includeMetadataChanges: true },
      snap => {
        const cloud = Object.values(snap.data()?.days ?? {}).filter(isWorkoutDay);
        const { days, toUpload } = mergeLogs(cloud, latest.current.days);
        show(key, days);
        const { fromCache, hasPendingWrites } = snap.metadata;
        // Only after hearing from the server, so an old copy here cannot overwrite a newer one there.
        if (!fromCache && toUpload.length) upload(uid, toUpload);
        setStatus(fromCache || hasPendingWrites || toUpload.length ? 'saving' : 'saved');
      },
      () => setStatus('error'),
    );
  }, [uid, key, show, upload]);

  const days = state.key === key ? state.days : [];
  const date = localDate();
  const today = days.find(d => d.date === date) ?? emptyDay(date);

  const change = useCallback((edit: (day: WorkoutDay) => WorkoutDay) => {
    const now = localDate();
    const before = latest.current.days;
    const current = before.find(d => d.date === now) ?? emptyDay(now);
    const edited = edit(current);
    if (edited === current) return;
    const day = { ...edited, updatedAt: Date.now() };
    const after = putDay(before, day);
    show(key, after);
    if (!uid) return;
    setStatus('saving');
    upload(uid, [day], before.filter(d => !after.some(a => a.date === d.date)).map(d => d.date));
  }, [uid, key, show, upload]);

  return { days, today, change, status };
}

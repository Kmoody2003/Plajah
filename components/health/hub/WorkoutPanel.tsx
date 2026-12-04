// Today's workout: add moves, edit sets, see recent days. Shown in the side rail on wide screens, in a sheet below that.
import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { useWorkoutLog } from '../useWorkoutLog';
import * as workout from '../../../services/health/workoutLog';
import { ghost, muted, primary } from './ui';

const LOG_STATUS = {
  device: 'Saved on this device only. Sign in to keep it on your account.',
  saving: 'Saving to your account…',
  saved: 'Saved to your account.',
  error: 'Not saved to your account. This copy is on this device only for now.',
} as const;

const field = 'w-16 h-9 rounded-lg border border-white/15 bg-black/40 text-sm text-white text-center focus:outline-none focus:border-[#D40055]';
const dayLabel = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export const WorkoutPanel: React.FC<{ workoutLog: ReturnType<typeof useWorkoutLog> }> = ({ workoutLog }) => {
  const { days, today, change, status } = workoutLog;
  const [name, setName] = useState('');

  const add = () => { change(day => workout.addExercise(day, name)); setName(''); };
  const sets = today.exercises.reduce((n, e) => n + e.sets.length, 0);
  const volume = today.exercises.reduce((sum, e) => sum + e.sets.reduce((s, set) => s + set.reps * (set.weight || 1), 0), 0);
  const recent = days.filter(d => d.date !== today.date && d.exercises.length > 0).slice(0, 5);

  return (
    <div className="space-y-4">
      <p role="status" className={`text-xs leading-snug ${status === 'error' ? 'text-red-300' : muted}`}>{LOG_STATUS[status]}</p>

      {today.exercises.length === 0 ? (
        <p className={`text-sm ${muted}`}>Nothing logged yet today. Add a move below, or from the exercise list.</p>
      ) : (
        <>
          <p className={`text-xs ${muted}`}>{today.exercises.length} exercise{today.exercises.length === 1 ? '' : 's'} · {sets} set{sets === 1 ? '' : 's'} · volume {volume} lbs·reps</p>
          <ul className="space-y-3">
            {today.exercises.map((ex, i) => (
              <li key={i} className="border-t border-white/10 pt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[15px] font-semibold text-white min-w-0 break-words">{ex.name}</p>
                  <button type="button" onClick={() => change(day => workout.removeExercise(day, i))} aria-label={`Remove ${ex.name}`}
                    className="w-9 h-9 shrink-0 grid place-items-center rounded-full text-[#A9A7B8] hover:text-red-300 hover:bg-white/10">
                    <Trash2 size={15} />
                  </button>
                </div>
                {ex.sets.map((set, j) => (
                  <div key={j} className={`flex items-center gap-2 text-xs ${muted}`}>
                    <span className="w-10">Set {j + 1}</span>
                    <input type="number" value={set.reps} min={0} max={999} aria-label={`${ex.name} set ${j + 1} reps`}
                      onChange={e => change(day => workout.updateSet(day, i, j, 'reps', parseInt(e.target.value) || 0))} className={field} />
                    <span>reps</span>
                    <input type="number" value={set.weight} min={0} max={9999} step={2.5} aria-label={`${ex.name} set ${j + 1} weight in pounds`}
                      onChange={e => change(day => workout.updateSet(day, i, j, 'weight', parseFloat(e.target.value) || 0))} className={field} />
                    <span>lbs</span>
                    <button type="button" onClick={() => change(day => workout.removeSet(day, i, j))} aria-label={`Remove ${ex.name} set ${j + 1}`}
                      className="ml-auto w-8 h-8 grid place-items-center rounded-full hover:text-red-300 hover:bg-white/10">
                      <X size={14} />
                    </button>
                  </div>
                ))}
                <button type="button" onClick={() => change(day => workout.addSet(day, i))}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D0BCFF] hover:text-white">
                  <Plus size={13} /> Add set
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="flex gap-2">
        <input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }}
          placeholder="Add a move" aria-label="Add a move"
          className="flex-1 min-w-0 h-11 px-4 rounded-full border border-white/15 bg-black/40 text-sm text-white placeholder:text-[#8E8C9E] focus:outline-none focus:border-[#D40055]" />
        <button type="button" onClick={add} disabled={!name.trim()} className={name.trim() ? primary : ghost}>Add</button>
      </div>

      {recent.length > 0 && (
        <div className="space-y-1 border-t border-white/10 pt-3">
          <p className="text-xs font-semibold text-[#D0BCFF]">Recent days</p>
          {recent.map(d => (
            <p key={d.id} className={`flex justify-between text-xs ${muted}`}>
              <span>{dayLabel(d.date)}</span>
              <span>{d.exercises.length} exercise{d.exercises.length === 1 ? '' : 's'} · {d.exercises.reduce((n, e) => n + e.sets.length, 0)} sets</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

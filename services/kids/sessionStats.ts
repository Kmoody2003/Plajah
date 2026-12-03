// What one sitting produced, for the grown-up. Pure functions: no network, no storage.
// A TV cannot see who is there; someone picks. "Together" means more than one child may have answered, so
// answers are not credited to any one child's skills.
import type { Age } from './types';

export interface Viewer { id: string; name: string; kind: 'child' | 'together' | 'guest' }

export interface AnswerRecord {
  segment: string;
  question: string;
  /** presses used, including the right one */
  tries: number;
  correct: boolean;
}

export interface SegmentRecord { id: string; title: string; age: Age; goal: string; seconds: number; finished: boolean }

export interface Session {
  viewer: Viewer;
  startedAt: number;
  segments: SegmentRecord[];
  answers: AnswerRecord[];
}

export type KidsEvent =
  | { type: 'watched'; id: string; title: string; age: Age; goal: string; seconds: number }
  | { type: 'finished'; id: string }
  | { type: 'answer'; record: AnswerRecord };

export const newSession = (viewer: Viewer, now: number): Session => ({ viewer, startedAt: now, segments: [], answers: [] });

export function record(s: Session, e: KidsEvent): Session {
  if (e.type === 'answer') return { ...s, answers: [...s.answers, e.record] };
  const segments = [...s.segments];
  const i = segments.findIndex((x) => x.id === e.id);
  if (e.type === 'finished') {
    if (i >= 0) segments[i] = { ...segments[i], finished: true };
  } else if (i >= 0) segments[i] = { ...segments[i], seconds: segments[i].seconds + e.seconds };
  else segments.push({ id: e.id, title: e.title, age: e.age, goal: e.goal, seconds: e.seconds, finished: false });
  return { ...s, segments };
}

export interface Summary {
  minutes: number;
  finished: number;
  asked: number;
  answered: number;
  firstTry: number;
  /** goals practised; only listed as the child's own when one child was picked */
  goals: string[];
  creditable: boolean;
}

export function summarize(s: Session): Summary {
  const answered = s.answers.filter((a) => a.tries > 0);
  return {
    minutes: Math.round(s.segments.reduce((t, x) => t + x.seconds, 0) / 6) / 10,
    finished: s.segments.filter((x) => x.finished).length,
    asked: s.answers.length,
    answered: answered.length,
    firstTry: answered.filter((a) => a.correct && a.tries === 1).length,
    goals: [...new Set(s.segments.map((x) => x.goal))],
    creditable: s.viewer.kind === 'child',
  };
}

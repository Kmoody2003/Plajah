// Chora Teach Me to Play — first exercises for Guide Play. Each belongs to a Session Band teacher
// and fits a 25-key controller (C3–C5 by default), so the Kontrol S25 can play all of them
// without shifting octave. Melodies are public domain. Spec: docs/chora/TEACH_ME_TO_PLAY_SPEC.md.

import type { GuideNote, Hand } from './guidePlay';

export type SkillTag = 'notes-c-position' | 'scale-c-major' | 'thumb-under' | 'melody' | 'triads' | 'chord-changes'
  | 'bass-root-fifth' | 'bass-walkup' | 'backbeat' | 'steady-quarters' | 'left-hand';

export interface Exercise {
  id: string;
  title: string;
  /** Session Band player who teaches it (roster.ts id). */
  teacherId: string;
  /** What the teacher says before you start — in their voice. */
  intro: string;
  /** One-line goal shown on screen. */
  goal: string;
  level: 'new' | 'beginner' | 'intermediate';
  bpm: number;
  targetBpm: number;
  beatsPerBar: number;
  skills: SkillTag[];
  notes: GuideNote[];
  /** Drum pads: label each key with the drum it plays. */
  drumNames?: Record<number, string>;
}

let uid = 1;
type Spec = [key: number, len: number, finger?: number];

/** Lay notes end to end from `at`, one hand. */
function line(hand: Hand, at: number, notes: Spec[]): GuideNote[] {
  let t = at;
  return notes.map(([key, len, finger]) => {
    const n: GuideNote = { id: uid++, key, start: t, len: len * 0.95, hand, finger };
    t += len;
    return n;
  });
}

/** Chords on the beats given: [startBeat, keys[], len]. */
function chords(hand: Hand, list: [number, number[], number][]): GuideNote[] {
  return list.flatMap(([start, keys, len]) => keys.map((key) => ({ id: uid++, key, start, len: len * 0.95, hand })));
}

const C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69, B4 = 71, C5 = 72;
const C3 = 48, D3 = 50, E3 = 52, F3 = 53, G3 = 55, A3 = 57, B3 = 59;

export const EXERCISES: Exercise[] = [
  {
    id: 'five-finger-c',
    title: 'Five fingers, middle C',
    teacherId: 'theo',
    intro: 'Put your right thumb on middle C and let each finger rest on its own key — C, D, E, F, G. That\'s home base. We walk up and walk back, one key per beat. Don\'t look for speed; look for even.',
    goal: 'Right hand, C to G and back, one finger per key',
    level: 'new', bpm: 70, targetBpm: 100, beatsPerBar: 4,
    skills: ['notes-c-position', 'steady-quarters'],
    notes: line('R', 0, [[C4, 1, 1], [D4, 1, 2], [E4, 1, 3], [F4, 1, 4], [G4, 1, 5], [F4, 1, 4], [E4, 1, 3], [D4, 1, 2],
      [C4, 1, 1], [E4, 1, 3], [G4, 1, 5], [E4, 1, 3], [C4, 4, 1]]),
  },
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy (Beethoven)',
    teacherId: 'theo',
    intro: 'Beethoven wrote this tune for a choir in 1824 and it fits under five fingers — the same home base. Sing it in your head as you play; if you can hum it, your fingers will find it.',
    goal: 'The melody with the right hand, steady quarter notes',
    level: 'beginner', bpm: 76, targetBpm: 110, beatsPerBar: 4,
    skills: ['melody', 'notes-c-position'],
    notes: line('R', 0, [
      [E4, 1, 3], [E4, 1, 3], [F4, 1, 4], [G4, 1, 5], [G4, 1, 5], [F4, 1, 4], [E4, 1, 3], [D4, 1, 2],
      [C4, 1, 1], [C4, 1, 1], [D4, 1, 2], [E4, 1, 3], [E4, 1.5, 3], [D4, 0.5, 2], [D4, 2, 2],
      [E4, 1, 3], [E4, 1, 3], [F4, 1, 4], [G4, 1, 5], [G4, 1, 5], [F4, 1, 4], [E4, 1, 3], [D4, 1, 2],
      [C4, 1, 1], [C4, 1, 1], [D4, 1, 2], [E4, 1, 3], [D4, 1.5, 2], [C4, 0.5, 1], [C4, 2, 1],
    ]),
  },
  {
    id: 'c-major-scale',
    title: 'C major scale, thumb under',
    teacherId: 'theo',
    intro: 'Eight notes, five fingers — so the thumb tucks under after E and you keep going from F. Keep the wrist level and let the thumb travel, not the elbow.',
    goal: 'C to C and back: 1-2-3, thumb under, 1-2-3-4-5',
    level: 'beginner', bpm: 72, targetBpm: 120, beatsPerBar: 4,
    skills: ['scale-c-major', 'thumb-under'],
    notes: line('R', 0, [[C4, 1, 1], [D4, 1, 2], [E4, 1, 3], [F4, 1, 1], [G4, 1, 2], [A4, 1, 3], [B4, 1, 4], [C5, 1, 5],
      [B4, 1, 4], [A4, 1, 3], [G4, 1, 2], [F4, 1, 1], [E4, 1, 3], [D4, 1, 2], [C4, 2, 1]]),
  },
  {
    id: 'three-chords',
    title: 'Three chords: C, F, G',
    teacherId: 'hez',
    intro: 'Most of the songs you know live on three chords. Left hand holds them — C, then F, then G (D-G-B, the shape that keeps your hand still), then home. Move the smallest distance you can; good players barely move their hands.',
    goal: 'Left-hand triads, one chord per bar, all keys together',
    level: 'beginner', bpm: 72, targetBpm: 100, beatsPerBar: 4,
    skills: ['triads', 'chord-changes', 'left-hand'],
    notes: chords('L', [
      [0, [C3, E3, G3], 4], [4, [C3, F3, A3], 4], [8, [D3, G3, B3], 4], [12, [C3, E3, G3], 4],
      [16, [C3, E3, G3], 2], [18, [C3, F3, A3], 2], [20, [D3, G3, B3], 2], [22, [C3, E3, G3], 2],
    ]),
  },
  {
    id: 'bass-root-fifth',
    title: 'Bass on keys: root and fifth',
    teacherId: 'dwayne',
    intro: 'On the bass the root is home and the fifth is the porch. Left hand, one note at a time — root on one, fifth on three, and on the last beat I walk you up into the next chord. Play it like a bass: short, even, locked to the click. On a real bass that C is the 3rd fret of the A string.',
    goal: 'C – A minor – F – G: root on 1, fifth on 3, walk-up into the change',
    level: 'beginner', bpm: 80, targetBpm: 104, beatsPerBar: 4,
    skills: ['bass-root-fifth', 'bass-walkup', 'left-hand'],
    notes: line('L', 0, [
      [C3, 2], [G3, 1], [G3 + 1, 1],   // C: root, fifth, G# walks up into A
      [A3, 2], [C4, 1], [E3, 1],       // Am: root, third, E is a half step under F
      [F3, 2], [C4, 1], [F3 + 1, 1],   // F: root, fifth, F# walks up into G
      [G3, 2], [D3, 1], [D3 - 1, 1],   // G: root, fifth, C# steps down into C
      [C3, 4],
    ]),
  },
  {
    id: 'backbeat-pads',
    title: 'The backbeat on pads',
    teacherId: 'marcus',
    intro: 'Kick on one and three, snare on two and four — that\'s the backbeat, and it\'s why people move. Hi-hat counts every eighth. Lowest keys or the bottom pads: C is kick, D is snare, F# is hat.',
    goal: 'Kick 1 & 3, snare 2 & 4, hat on every eighth',
    level: 'new', bpm: 80, targetBpm: 110, beatsPerBar: 4,
    skills: ['backbeat', 'steady-quarters'],
    drumNames: { 48: 'Kick', 50: 'Snare', 54: 'Hat' },
    notes: [
      ...Array.from({ length: 32 }, (_, i): GuideNote => ({ id: uid++, key: 54, start: i * 0.5, len: 0.25, hand: 'R' })),
      ...[0, 2, 4, 6, 8, 10, 12, 14].map((s): GuideNote => ({ id: uid++, key: 48, start: s, len: 0.5, hand: 'L' })),
      ...[1, 3, 5, 7, 9, 11, 13, 15].map((s): GuideNote => ({ id: uid++, key: 50, start: s, len: 0.5, hand: 'L' })),
    ],
  },
];

export const exerciseById = (id: string): Exercise | undefined => EXERCISES.find((e) => e.id === id);

/** The keyboard range to draw: whole octaves around the exercise, at least 25 keys (C to C). */
export function displayRange(notes: GuideNote[], minKeys = 25): [number, number] {
  if (!notes.length) return [48, 72];
  let lo = Math.min(...notes.map((n) => n.key));
  let hi = Math.max(...notes.map((n) => n.key));
  lo = lo - (lo % 12);
  hi = hi + ((12 - (hi % 12)) % 12);
  // Grow upward first: a 25-key controller sits at C3–C5 by default, so low lessons still fit it.
  while (hi - lo + 1 < minKeys) { if (hi < 108) hi += 12; else lo -= 12; }
  return [lo, hi];
}

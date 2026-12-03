// Channel 8.8 Vigor — the timetable. Pure functions of the clock: no state, no three.js, no network.
//
// The day is 30-minute blocks in the VIEWER'S local time (a morning class should be in their morning).
// Each block is one coached class, then the magazine (herbs, minerals, recipes, the body, headlines),
// then the timetable board to the half hour.

import { EXERCISES, type ExerciseId } from './exercises';

export const BLOCK_SEC = 1800;

export type Level = 'Foundations' | 'Build' | 'Strong';

export interface LevelSpec { sets: number; reps: number; hold: number; rest: number }
export const LEVELS: Record<Level, LevelSpec> = {
  Foundations: { sets: 2, reps: 8, hold: 20, rest: 40 },
  Build: { sets: 3, reps: 10, hold: 30, rest: 40 },
  Strong: { sets: 3, reps: 12, hold: 40, rest: 35 },
};

export interface ClassPlan { id: string; title: string; focus: string; warmup: ExerciseId[]; main: ExerciseId[]; cooldown: ExerciseId[] }

const WARM: ExerciseId[] = ['march', 'arm-circles', 'jacks'];
const COOL: ExerciseId[] = ['side-reach', 'forward-fold'];

export const CLASSES: Record<string, ClassPlan> = {
  full: { id: 'full', title: 'Full Body', focus: 'Every major muscle group', warmup: WARM, main: ['squat', 'knee-push-up', 'glute-bridge', 'bird-dog', 'calf-raise'], cooldown: COOL },
  lower: { id: 'lower', title: 'Legs and Hips', focus: 'Strength for standing, climbing and carrying', warmup: WARM, main: ['squat', 'reverse-lunge', 'hip-hinge', 'glute-bridge', 'calf-raise'], cooldown: COOL },
  upper: { id: 'upper', title: 'Push and Core', focus: 'Chest, shoulders, arms and middle', warmup: WARM, main: ['push-up', 'bird-dog', 'plank', 'knee-push-up'], cooldown: COOL },
  move: { id: 'move', title: 'Wake and Move', focus: 'Easy movement, no jumping required', warmup: ['march', 'arm-circles'], main: ['chair-squat', 'hip-hinge', 'calf-raise', 'bird-dog'], cooldown: COOL },
  loosen: { id: 'loosen', title: 'Mobility and Balance', focus: 'Joints, posture and steadiness', warmup: ['march', 'arm-circles'], main: ['bird-dog', 'glute-bridge', 'hip-hinge', 'calf-raise'], cooldown: COOL },
};

/** Classes take turns every half hour, so neighbouring blocks are never the same. Mornings stay gentle. */
const GENTLE = ['move', 'loosen'];
const ROTATION = ['lower', 'upper', 'full'];   // shares nothing with GENTLE, so the changeovers cannot repeat

export function classFor(d: Date): { plan: ClassPlan; level: Level } {
  const h = d.getHours();
  const slot = h * 2 + (d.getMinutes() < 30 ? 0 : 1);
  const pool = h < 9 ? GENTLE : ROTATION;
  // the day shifts the rotation, so a given time of day is a different class tomorrow
  const plan = CLASSES[pool[(slot + d.getDay()) % pool.length]];
  // On the hour is always the easy start; the half hour steps up with the day.
  const level: Level = d.getMinutes() < 30 || h < 9 ? 'Foundations' : h < 17 ? 'Build' : 'Strong';
  return { plan, level };
}

export type SegmentKind = 'welcome' | 'preview' | 'work' | 'rest' | 'finish' | 'herb' | 'mineral' | 'recipe' | 'body' | 'news' | 'board';

export interface Segment {
  kind: SegmentKind;
  /** seconds from the top of the block */
  start: number;
  dur: number;
  phase: 'warm-up' | 'main' | 'cool-down' | 'magazine';
  exercise?: ExerciseId;
  set?: number;
  sets?: number;
  /** counted reps; absent for holds and timed warm-ups */
  reps?: number;
  /** which item of its catalogue a magazine segment shows */
  pick?: number;
}

export interface Block { key: string; plan: ClassPlan; level: Level; segments: Segment[] }

const MAGAZINE: { kind: SegmentKind; dur: number }[] = [
  { kind: 'body', dur: 130 }, { kind: 'herb', dur: 100 }, { kind: 'news', dur: 80 },
  { kind: 'recipe', dur: 110 }, { kind: 'mineral', dur: 90 },
];
const MIN_BOARD_SEC = 30;

export function blockStart(ms: number): number {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() < 30 ? 0 : 30, 0, 0);
  return d.getTime();
}

export function buildBlock(ms: number): Block {
  const d = new Date(blockStart(ms));
  const { plan, level } = classFor(d);
  const spec = LEVELS[level];
  /** half-hours since the epoch: rotates the magazine so consecutive blocks differ */
  const serial = Math.floor(d.getTime() / (BLOCK_SEC * 1000));
  const segments: Segment[] = [];
  let at = 0;
  const add = (s: Omit<Segment, 'start'>) => { segments.push({ ...s, start: at }); at += s.dur; };

  add({ kind: 'welcome', dur: 40, phase: 'warm-up' });
  for (const id of plan.warmup) {
    add({ kind: 'preview', dur: 10, phase: 'warm-up', exercise: id });
    add({ kind: 'work', dur: 35, phase: 'warm-up', exercise: id });
  }
  // three-set levels take four exercises, so the half hour still has room for the body, herbs and headlines
  for (const id of spec.sets >= 3 ? plan.main.slice(0, 4) : plan.main) {
    const e = EXERCISES[id];
    add({ kind: 'preview', dur: 18, phase: 'main', exercise: id, sets: spec.sets });
    for (let set = 1; set <= spec.sets; set++) {
      const dur = e.hold ? spec.hold : Math.round(spec.reps * e.tempo);
      add({ kind: 'work', dur, phase: 'main', exercise: id, set, sets: spec.sets, reps: e.hold ? undefined : spec.reps });
      add({ kind: 'rest', dur: spec.rest, phase: 'main', exercise: id, set, sets: spec.sets });
    }
  }
  for (const id of plan.cooldown) {
    add({ kind: 'preview', dur: 10, phase: 'cool-down', exercise: id });
    add({ kind: 'work', dur: 40, phase: 'cool-down', exercise: id });
  }
  add({ kind: 'finish', dur: 30, phase: 'cool-down' });

  const seen: Partial<Record<SegmentKind, number>> = {};
  for (let i = 0; ; i++) {
    const m = MAGAZINE[i % MAGAZINE.length];
    if (at + m.dur > BLOCK_SEC - MIN_BOARD_SEC) break;
    const n = seen[m.kind] ?? 0;
    seen[m.kind] = n + 1;
    add({ kind: m.kind, dur: m.dur, phase: 'magazine', pick: serial + n });
  }
  add({ kind: 'board', dur: BLOCK_SEC - at, phase: 'magazine' });

  return { key: `${d.getTime()}`, plan, level, segments };
}

export interface Position { block: Block; index: number; segment: Segment; /** seconds into the segment */ t: number; /** seconds into the block */ at: number }

export function positionAt(ms: number, block?: Block): Position {
  const start = blockStart(ms);
  const b = block && block.key === `${start}` ? block : buildBlock(ms);
  const at = Math.min(BLOCK_SEC - 0.001, Math.max(0, (ms - start) / 1000));
  let index = b.segments.findIndex((s) => at < s.start + s.dur);
  if (index < 0) index = b.segments.length - 1;
  const segment = b.segments[index];
  return { block: b, index, segment, t: at - segment.start, at };
}

export interface VigorEpgEntry { start: number; end: number; title: string; level: Level; focus: string }

export function vigorEpg(ms: number, count = 6): VigorEpgEntry[] {
  const first = blockStart(ms);
  return Array.from({ length: count }, (_, i) => {
    const start = first + i * BLOCK_SEC * 1000;
    const { plan, level } = classFor(new Date(start));
    return { start, end: start + BLOCK_SEC * 1000, title: plan.title, level, focus: plan.focus };
  });
}

// Channel 8.8 Vigor — the exercise library. Data only: the motion for each id lives in motion.ts.
//
// Starter library, written for general adult education. It has NOT been reviewed by a certified trainer;
// get that review before the channel goes on air.

export type ExerciseId =
  | 'march' | 'jacks' | 'arm-circles' | 'chair-squat' | 'squat' | 'reverse-lunge' | 'calf-raise' | 'hip-hinge'
  | 'glute-bridge' | 'knee-push-up' | 'push-up' | 'bird-dog' | 'plank' | 'side-reach' | 'forward-fold';

export interface Exercise {
  id: ExerciseId;
  name: string;
  /** seconds for one rep; ignored for holds */
  tempo: number;
  /** a timed hold instead of counted reps */
  hold?: boolean;
  /** alternates sides each rep (the count is per rep, not per side) */
  alternates?: boolean;
  /** what the second coach shows, and what a viewer can do instead */
  easier?: ExerciseId;
  /** spoken and captioned during the demonstration */
  cues: [string, string, string];
  safety: string;
  muscles: string;
  /** matched against anatomy mesh names (muscular.glb) */
  meshes: RegExp;
}

const ex = (e: Exercise): Exercise => e;

export const EXERCISES: Record<ExerciseId, Exercise> = {
  'march': ex({ id: 'march', name: 'March in place', tempo: 1.4, alternates: true,
    cues: ['Stand tall and lift one knee at a time.', 'Swing the opposite arm.', 'Land softly and keep breathing.'],
    safety: 'Hold a wall or chair if balance is a concern.', muscles: 'Hip flexors, calves', meshes: /rectus femoris|gastrocnemius|soleus|psoas/i }),
  'jacks': ex({ id: 'jacks', name: 'Jumping jacks', tempo: 1.4, easier: 'march',
    cues: ['Jump the feet out as the arms go up.', 'Keep the knees soft when you land.', 'Find a steady rhythm.'],
    safety: 'March instead if jumping bothers your joints.', muscles: 'Calves, shoulders, hips', meshes: /deltoid|gastrocnemius|soleus|gluteus medius/i }),
  'arm-circles': ex({ id: 'arm-circles', name: 'Arm circles', tempo: 1.6,
    cues: ['Arms out to the sides.', 'Draw small, smooth circles.', 'Keep your shoulders away from your ears.'],
    safety: 'Make the circles smaller if a shoulder pinches.', muscles: 'Shoulders, upper back', meshes: /deltoid|trapezius/i }),
  'chair-squat': ex({ id: 'chair-squat', name: 'Chair squat', tempo: 4,
    cues: ['Feet about hip width, bench behind you.', 'Sit back until you touch the seat.', 'Press through your whole foot to stand.'],
    safety: 'Use a sturdy chair that cannot slide.', muscles: 'Thighs, glutes', meshes: /vastus|rectus femoris|gluteus maximus/i }),
  'squat': ex({ id: 'squat', name: 'Bodyweight squat', tempo: 4, easier: 'chair-squat',
    cues: ['Chest up, hips back and down.', 'Knees travel in line with your toes.', 'Stand up and squeeze at the top.'],
    safety: 'Only go as low as you can with your heels down.', muscles: 'Thighs, glutes', meshes: /vastus|rectus femoris|gluteus maximus/i }),
  'reverse-lunge': ex({ id: 'reverse-lunge', name: 'Reverse lunge', tempo: 4, alternates: true, easier: 'chair-squat',
    cues: ['Step one foot back.', 'Lower the back knee toward the floor.', 'Push through the front foot to return.'],
    safety: 'Keep a hand on a wall until you feel steady.', muscles: 'Thighs, glutes, calves', meshes: /vastus|rectus femoris|gluteus|biceps femoris/i }),
  'calf-raise': ex({ id: 'calf-raise', name: 'Calf raise', tempo: 3,
    cues: ['Rise onto the balls of your feet.', 'Pause at the top.', 'Lower slowly.'],
    safety: 'Hold something for balance.', muscles: 'Calves', meshes: /gastrocnemius|soleus/i }),
  'hip-hinge': ex({ id: 'hip-hinge', name: 'Hip hinge', tempo: 4,
    cues: ['Soft knees, hands on your chest.', 'Send the hips back with a long, flat back.', 'Drive the hips forward to stand.'],
    safety: 'Stop before your back rounds.', muscles: 'Hamstrings, glutes, lower back', meshes: /biceps femoris|semitendinosus|semimembranosus|gluteus maximus|iliocostalis lumborum/i }),
  'glute-bridge': ex({ id: 'glute-bridge', name: 'Glute bridge', tempo: 4,
    cues: ['Lie back with knees bent, feet flat.', 'Press your heels and lift your hips.', 'Lower one bone at a time.'],
    safety: 'Lift only to a straight line from knees to shoulders.', muscles: 'Glutes, hamstrings', meshes: /gluteus maximus|biceps femoris|semitendinosus|semimembranosus/i }),
  'knee-push-up': ex({ id: 'knee-push-up', name: 'Knee push-up', tempo: 4,
    cues: ['Knees down, hands under your shoulders.', 'Lower your chest as one piece.', 'Press the floor away.'],
    safety: 'Do them against a wall if the floor is too much.', muscles: 'Chest, triceps, shoulders', meshes: /pectoralis|triceps|deltoid/i }),
  'push-up': ex({ id: 'push-up', name: 'Push-up', tempo: 4, easier: 'knee-push-up',
    cues: ['One straight line from head to heels.', 'Elbows angle back, not straight out.', 'Press up without letting the hips sag.'],
    safety: 'Drop to your knees as soon as your form breaks.', muscles: 'Chest, triceps, shoulders, core', meshes: /pectoralis|triceps|deltoid|rectus abdominis/i }),
  'bird-dog': ex({ id: 'bird-dog', name: 'Bird dog', tempo: 5, alternates: true,
    cues: ['Hands and knees, back level.', 'Reach one arm and the opposite leg.', 'Move slowly and keep the hips square.'],
    safety: 'Pad your knees if the floor is hard.', muscles: 'Back, glutes, core', meshes: /longissimus|iliocostalis|gluteus maximus|transversus abdominis/i }),
  'plank': ex({ id: 'plank', name: 'Forearm plank', tempo: 4, hold: true,
    cues: ['Elbows under shoulders.', 'Brace your middle and squeeze your glutes.', 'Breathe. Do not hold your breath.'],
    safety: 'Rest your knees down whenever you need to.', muscles: 'Core, shoulders', meshes: /rectus abdominis|abdominal oblique|transversus abdominis/i }),
  'side-reach': ex({ id: 'side-reach', name: 'Side reach', tempo: 6, alternates: true,
    cues: ['Reach one arm overhead.', 'Lean gently to the other side.', 'Breathe into your ribs.'],
    safety: 'Stretch should feel easy, never sharp.', muscles: 'Sides, back', meshes: /latissimus|abdominal oblique/i }),
  'forward-fold': ex({ id: 'forward-fold', name: 'Forward fold', tempo: 4, hold: true,
    cues: ['Fold from the hips with soft knees.', 'Let your head and arms hang.', 'Roll up slowly when we finish.'],
    safety: 'Come up slowly to avoid feeling dizzy. Skip this if bending over is not advised for you.', muscles: 'Hamstrings, back', meshes: /biceps femoris|semitendinosus|semimembranosus|longissimus/i }),
};

/** 0 at the top of a rep, 1 at the working end: lower, pause, return, pause. */
export function repDepth(phase: number): number {
  const p = ((phase % 1) + 1) % 1;
  const s = (x: number) => x * x * (3 - 2 * x);
  if (p < 0.42) return s(p / 0.42);
  if (p < 0.55) return 1;
  if (p < 0.92) return 1 - s((p - 0.55) / 0.37);
  return 0;
}

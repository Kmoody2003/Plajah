// Chora Teach Me to Play — the teacher's quick words during Guide Play. Local and instant, from the
// numbers only: what to fix next, said by the player who teaches the exercise. The longer, reasoned
// coaching (Pokee, with the learner profile) comes later and builds on the same stats.

import { midiToName } from '../theory';
import type { GuideEvent, GuideStats } from './guidePlay';

export interface CoachLine { text: string; tone: 'praise' | 'fix' | 'info' }

const pick = <T,>(arr: T[], seed: number): T => arr[Math.abs(seed) % arr.length];

/** One line after a pass or the end of a run. */
export function coachAfter(stats: GuideStats, teacherId: string, opts: { clean?: boolean; bpm?: number; targetBpm?: number; loop?: boolean } = {}): CoachLine {
  const seed = stats.scored + stats.xp;
  const { accuracy, biasMs, meanAbsMs, troubleKeys } = stats;
  if (opts.clean && opts.bpm && opts.targetBpm && opts.bpm >= opts.targetBpm) {
    return { tone: 'praise', text: pick(TARGET[teacherId] ?? TARGET.default, seed) };
  }
  if (accuracy < 0.7 && troubleKeys.length) {
    const k = troubleKeys[0].key;
    return { tone: 'fix', text: `${midiToName(k)} keeps getting away from you. Try the loop slower and say the note name out loud as you play it.` };
  }
  if (Math.abs(biasMs) >= 30 && meanAbsMs > 0) {
    return biasMs < 0
      ? { tone: 'fix', text: pick(RUSH[teacherId] ?? RUSH.default, seed) + ` (about ${Math.abs(biasMs)} ms early)` }
      : { tone: 'fix', text: pick(DRAG[teacherId] ?? DRAG.default, seed) + ` (about ${biasMs} ms late)` };
  }
  if (opts.clean) return { tone: 'praise', text: pick(CLEAN[teacherId] ?? CLEAN.default, seed) + (opts.loop && opts.bpm ? ` Tempo up to ${opts.bpm}.` : '') };
  if (accuracy >= 0.9) return { tone: 'praise', text: pick(CLOSE.default, seed) };
  return { tone: 'info', text: pick(KEEP.default, seed) };
}

/** A quick reaction to one event, or null to stay quiet (never talk over every note). */
export function coachOn(e: GuideEvent): CoachLine | null {
  if (e.kind === 'wrong' && e.octaveOff) {
    return { tone: 'fix', text: e.octaveOff > 0 ? 'Right note, one octave too high — move down.' : 'Right note, one octave too low — move up.' };
  }
  return null;
}

const RUSH: Record<string, string[]> = {
  default: ['You\'re getting there before the beat. Let the click land first, then play.'],
  theo: ['You\'re ahead of the beat — sit back, let the time come to you. New Orleans never hurries.', 'Early. Breathe with the click; the note will still be there.'],
  dwayne: ['You\'re pushing. Bass sits right on it or a hair behind — lock with the kick, don\'t chase it.'],
  marcus: ['Rushing, brother. Count it out loud — "one, two, three, four" — and put the hit on the word.'],
  hez: ['Patience — the chord changes when the bar does, not before.'],
};
const DRAG: Record<string, string[]> = {
  default: ['You\'re landing a little behind. Look ahead to the next note while you play this one.'],
  theo: ['A touch behind — read one note ahead so your finger is already on its way.'],
  dwayne: ['Laid back is a style, but this is behind. Get the next note under your finger early.'],
  marcus: ['Dragging. Tap your foot on the quarter notes and play with the foot.'],
  hez: ['Get your hand to the next chord shape during the last beat of the bar.'],
};
const CLEAN: Record<string, string[]> = {
  default: ['Clean pass. Again.'],
  theo: ['Clean. Your fingers know it now — let\'s see if they know it faster.', 'Beautiful, every note in its place.'],
  dwayne: ['That\'s locked. That\'s a bass player right there.', 'Clean — the band would follow that.'],
  marcus: ['In the pocket! Again, a little quicker.', 'That\'s a groove. People would dance to that.'],
  hez: ['Smooth changes. Church would say amen.'],
};
const TARGET: Record<string, string[]> = {
  default: ['That\'s the target tempo, clean. Lesson done — on to the next one.'],
  theo: ['Full tempo and clean. That one\'s yours now.'],
  dwayne: ['Full tempo, locked in. You just played a bass line on the keys.'],
  marcus: ['Up to tempo and in the pocket. You\'re a drummer now.'],
};
const CLOSE: Record<string, string[]> = { default: ['Nearly clean — one more pass.', 'So close. Same again.'] };
const KEEP: Record<string, string[]> = { default: ['Keep going — try Wait mode if the notes are coming too fast.', 'Slow it down and get it clean first; speed comes for free.'] };

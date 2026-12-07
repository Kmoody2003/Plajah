// What the score is doing, in the terms the meditation guide cares about. Kept apart from
// scoreComposer so the guide (and its tests) need not pull in the composer and its councils.

import type { GuideContext } from './guidedBreath';

interface MovementLike { stage?: string; rigs: readonly string[] }

export function guideContextFor(movement: MovementLike | null | undefined, _t?: number): GuideContext {
  if (!movement) return {};
  return {
    elevated: !!movement.stage && movement.stage !== 'kindle',
    chant: movement.rigs.includes('monkChant') || movement.rigs.includes('overtoneChant'),
  };
}

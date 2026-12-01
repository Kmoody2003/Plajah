// services/make/route.ts — decide where each step runs and what it costs. Pure.
// Auto = free on this PC when the PC can make it; cloud for what needs it. Prices come only from the
// gen-cloud catalog (quote()), so the plan card and the charge always agree.

import { getEngine } from '../genCloud/catalog';
import { quote, QuoteError } from '../genCloud/pricing';
import type { GenRequest } from '../genCloud/types';
import type { LocalCaps, MakePlan, MakeStep, PricedPlan, RunMode, Where } from './types';
import { editOp, LOCAL_EDIT_OPS } from './editOp';

const KIND_WORD: Record<string, string> = { image: 'images', edit: 'image edits', video: 'video', voice: 'voices', music: 'music' };

/** Rough wall-clock estimates (seconds). Local numbers are for a mid-range RTX laptop. */
export function estimate(step: MakeStep, where: Where): number {
  const n = step.count ?? 1;
  if (where === 'room' || step.kind === 'part') return 1;
  if (where === 'local') return step.kind === 'image' ? 10 * n : step.kind === 'edit' ? 15 : step.kind === 'video' ? 150 : step.kind === 'music' ? 6 * n : 10;
  return step.kind === 'image' || step.kind === 'edit' ? 6 + 2 * n : step.kind === 'video' ? 20 + 8 * (step.seconds ?? 6) : 5;
}

export function cloudAspect(a?: string): GenRequest['aspect'] {
  return a === '4:5' ? '3:4' : (a as GenRequest['aspect']);
}

/** Credits for one cloud step, or a reason it cannot be priced. */
export function priceStep(step: MakeStep): { credits: number } | { error: string } {
  const engine = step.engine ? getEngine(step.engine) : undefined;
  if (!engine) return { error: `Plajah Cloud can't make ${KIND_WORD[step.kind] ?? step.kind} yet.` };
  try {
    const q = quote(engine, {
      engine: engine.id, prompt: step.prompt || step.label, count: step.count, seconds: step.seconds,
      resolution: step.resolution, aspect: cloudAspect(step.aspect), text: step.kind === 'voice' ? (step.prompt || step.label) : undefined,
    });
    return { credits: q.credits };
  } catch (e) {
    return { error: e instanceof QuoteError ? e.message : 'Could not price this step.' };
  }
}

function placeFor(step: MakeStep, mode: RunMode, caps: LocalCaps): { where?: Where; blocked?: string } {
  if (step.kind === 'place') return { where: 'room' };
  // parts are code: they build in any browser or the desktop app, free, so they always run here
  if (step.kind === 'part') return step.part ? { where: 'local' } : { blocked: 'This part step has no recipe.' };
  // The PC can only upscale and relight; other edits (variations, expand…) exist only on Plajah Cloud.
  const local = caps[step.kind as keyof LocalCaps] === true && (step.kind !== 'edit' || LOCAL_EDIT_OPS.has(editOp(step)));
  const cloud = !!step.engine;
  if (step.kind === 'music') {
    return local ? { where: 'local' } : { blocked: "Music generation is still in testing and isn't available on this account yet. Plajah Cloud has no music engine." };
  }
  if (mode === 'local') return local ? { where: 'local' } : { blocked: `This PC can't make ${KIND_WORD[step.kind]} yet. Switch to Auto or Cloud.` };
  if (mode === 'cloud') return cloud ? { where: 'cloud' } : local ? { where: 'local' } : { blocked: `Nothing can make ${KIND_WORD[step.kind]} here yet.` };
  // auto: local video is slow and short, so it goes to the cloud unless there is no cloud engine.
  if (step.kind === 'video') return cloud ? { where: 'cloud' } : local ? { where: 'local' } : { blocked: 'No video engine is available.' };
  return local ? { where: 'local' } : cloud ? { where: 'cloud' } : { blocked: `Nothing can make ${KIND_WORD[step.kind]} here yet.` };
}

export function routePlan(plan: MakePlan, mode: RunMode, caps: LocalCaps): PricedPlan {
  let total = 0;
  const steps = plan.steps.map(s => {
    const out: MakeStep = { ...s, where: undefined, credits: 0, blocked: undefined };
    const p = placeFor(s, mode, caps);
    if (p.blocked) { out.blocked = p.blocked; return out; }
    out.where = p.where;
    if (p.where === 'cloud') {
      const price = priceStep(s);
      if ('error' in price) { out.blocked = price.error; return out; }
      out.credits = price.credits;
      total += price.credits;
    }
    out.estSeconds = estimate(s, out.where!);
    return out;
  });
  return { ...plan, steps, mode, totalCredits: total, needsApproval: total > 0, blocked: steps.some(s => s.blocked) };
}

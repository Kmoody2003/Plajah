// services/make/runner.ts — run a priced plan step by step. Executors are injected so the same runner
// drives the desktop GPU, Plajah Cloud, the lab fakes and the tests. Cloud steps never run unapproved.

import type { MakeContext, MakeOutput, MakeRun, MakeStep, PricedPlan, StepStatus } from './types';

export type StepOutput = Omit<MakeOutput, 'stepId' | 'where'>;

export interface Executors {
  local(step: MakeStep, input: MakeOutput | undefined, ctx: MakeContext, signal?: AbortSignal): Promise<StepOutput[]>;
  /** Returns the outputs and the credits actually charged (0 when the job failed). */
  cloud(step: MakeStep, input: MakeOutput | undefined, ctx: MakeContext, signal?: AbortSignal): Promise<{ outputs: StepOutput[]; credits: number }>;
  /** Put a result into the room (timeline, track, page). */
  room?(step: MakeStep, input: MakeOutput, ctx: MakeContext): Promise<void>;
  /** Copy a PC-made result (or the room's selection) into the user's Plajah storage; returns its https URL.
   *  Cloud engines only take references from Plajah storage (routes/genCloud.ts). */
  upload?(o: MakeOutput): Promise<string>;
}

/** URLs the cloud router accepts as reference images. */
export function isPlajahStorage(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && /(^|\.)firebasestorage\.googleapis\.com$|(^|\.)storage\.googleapis\.com$/.test(u.hostname); } catch { return false; }
}

export class RunError extends Error {
  constructor(public code: 'blocked' | 'needs_approval', msg: string) { super(msg); }
}

export function newRun(id: string, request: string, source: MakeContext['source'], plan: PricedPlan, now: number, parentRunId?: string): MakeRun {
  const status: Record<string, StepStatus> = {};
  for (const s of plan.steps) status[s.id] = 'waiting';
  return { id, title: plan.title, source, request, plan, status, errors: {}, outputs: [], picks: {}, creditsSpent: 0, createdAt: now, ...(parentRunId ? { parentRunId } : {}) };
}

export function outputsOf(run: MakeRun, stepId: string): MakeOutput[] {
  return run.outputs.filter(o => o.stepId === stepId);
}

export function pickedOutput(run: MakeRun, stepId: string): MakeOutput | undefined {
  const outs = outputsOf(run, stepId);
  return outs[Math.min(run.picks[stepId] ?? 0, Math.max(0, outs.length - 1))];
}

/** The input a step works from: its fromStep's pick, else nothing. */
export function inputFor(run: MakeRun, step: MakeStep): MakeOutput | undefined {
  return step.fromStep ? pickedOutput(run, step.fromStep) : undefined;
}

export interface RunOpts {
  executors: Executors;
  ctx: MakeContext;
  approved: boolean;
  onUpdate?: (run: MakeRun) => void;
  signal?: AbortSignal;
  /** Run only steps from this one on (re-run after changing a pick). */
  fromStepId?: string;
  /** Stop before this step so the user can pick (e.g. after stills, before animating). */
  pauseBefore?: (step: MakeStep, run: MakeRun) => boolean;
}

/** Runs the plan; resolves with the final run (never throws for a step failure — the run records it). */
export async function runPlan(start: MakeRun, opts: RunOpts): Promise<MakeRun> {
  const plan = start.plan;
  if (plan.blocked) throw new RunError('blocked', plan.steps.find(s => s.blocked)?.blocked ?? 'This plan cannot run.');
  if (plan.needsApproval && !opts.approved) throw new RunError('needs_approval', `This plan spends ${plan.totalCredits} credits. Press Run it to approve.`);

  let run: MakeRun = { ...start, status: { ...start.status }, errors: { ...start.errors }, outputs: [...start.outputs], picks: { ...start.picks }, used: { ...start.used } };
  const emit = () => opts.onUpdate?.({ ...run, status: { ...run.status }, outputs: [...run.outputs] });
  const startAt = opts.fromStepId ? plan.steps.findIndex(s => s.id === opts.fromStepId) : 0;
  if (opts.fromStepId) {
    // Clear what will be remade.
    const redo = new Set(plan.steps.slice(startAt).map(s => s.id));
    run.outputs = run.outputs.filter(o => !redo.has(o.stepId));
    for (const id of redo) { run.status[id] = 'waiting'; delete run.errors[id]; }
  }

  for (let i = Math.max(0, startAt); i < plan.steps.length; i++) {
    const step = plan.steps[i];
    if (opts.signal?.aborted) break;
    if (i > startAt && opts.pauseBefore?.(step, run)) break;
    const input = inputFor(run, step);
    if (step.fromStep && !input) {
      run.status[step.id] = 'failed'; run.errors[step.id] = 'The step it builds on has no result.';
      break;
    }
    run.status[step.id] = 'running'; emit();
    try {
      let outs: StepOutput[] = [];
      if (step.where === 'room') {
        if (opts.executors.room && input) await opts.executors.room(step, input, opts.ctx);
      } else if (step.where === 'cloud') {
        let inp = input;
        let ctx = opts.ctx;
        const up = opts.executors.upload;
        if (up && inp && !isPlajahStorage(inp.url)) inp = { ...inp, url: await up(inp) };
        if (up && !inp && ctx.refImageUrl && (step.kind === 'video' || step.kind === 'edit') && !isPlajahStorage(ctx.refImageUrl)) {
          ctx = { ...ctx, refImageUrl: await up({ url: ctx.refImageUrl, mime: 'image/png', stepId: 'ref', where: 'room' }) };
        }
        const r = await opts.executors.cloud(step, inp, ctx, opts.signal);
        outs = r.outputs; run.creditsSpent += r.credits;
      } else {
        outs = await opts.executors.local(step, input, opts.ctx, opts.signal);
      }
      if (step.where !== 'room' && !outs.length) throw new Error('Nothing came back.');
      run.outputs.push(...outs.map(o => ({ ...o, stepId: step.id, where: step.where! })));
      if (step.fromStep) run.used = { ...run.used, [step.fromStep]: run.picks[step.fromStep] ?? 0 };
      run.status[step.id] = 'done';
    } catch (e) {
      run.status[step.id] = 'failed';
      run.errors[step.id] = e instanceof Error ? e.message : 'Failed.';
      emit();
      break;
    }
    emit();
  }
  for (const s of plan.steps) if (run.status[s.id] === 'waiting' && Object.values(run.status).includes('failed')) run.status[s.id] = 'skipped';
  emit();
  return run;
}

/** The first finished step whose input pick changed after it was made (a remake is due), if any. */
export function remakeDue(run: MakeRun) {
  return run.plan.steps.find(s => s.fromStep && run.status[s.id] === 'done' && run.used?.[s.fromStep] !== undefined && run.used[s.fromStep] !== (run.picks[s.fromStep] ?? 0));
}

/** Steps still waiting (paused for a pick). */
export const nextWaiting = (run: MakeRun) => run.plan.steps.find(s => run.status[s.id] === 'waiting');

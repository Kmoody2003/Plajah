// components/make/useMakeSession.ts — one conversation with Aria about making things. Shared by the
// Thread and the Spark Bar so both behave the same: say it → plan → Run it → pick → continue → use.
import { useCallback, useEffect, useRef, useState } from 'react';
import { planRequest, revisePlan } from '../../services/make/planner';
import { routePlan } from '../../services/make/route';
import { newRun, outputsOf, remakeDue, runPlan, RunError, type Executors } from '../../services/make/runner';
import { NO_LOCAL, type LocalCaps, type MakeContext, type MakeOutput, type MakeRun, type RunMode } from '../../services/make/types';
import { useMakeEngine } from './engine';

export interface Msg { id: string; role: 'user' | 'aria'; text: string; voice?: 'device' | 'browser'; runId?: string }

const modeKey = (src: string) => `plajah.make.mode.${src}`;
const readMode = (src: string): RunMode => {
  try { const v = localStorage.getItem(modeKey(src)); return v === 'local' || v === 'cloud' ? v : 'auto'; } catch { return 'auto'; }
};

const started = (r: MakeRun) => Object.values(r.status).some(s => s !== 'waiting');

export interface SessionOpts {
  onUse?: (outputs: MakeOutput[], meta: { runId: string; prompt: string }) => void | Promise<void>;
  /** Local-only plans run without pressing Run it (spec default: on). */
  autoRunFree?: boolean;
}

export function useMakeSession(ctx: MakeContext, opts: SessionOpts = {}) {
  const engine = useMakeEngine();
  const [caps, setCaps] = useState<LocalCaps>(NO_LOCAL);
  const [mode, setModeState] = useState<RunMode>(() => readMode(ctx.source));
  const [balance, setBalance] = useState<number | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [runs, setRuns] = useState<Record<string, MakeRun>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState<'planning' | 'running' | null>(null);
  const runsRef = useRef(runs); runsRef.current = runs;
  const capsRef = useRef(caps); capsRef.current = caps;
  const optsRef = useRef(opts); optsRef.current = opts;
  const ctxRef = useRef(ctx); ctxRef.current = ctx;

  useEffect(() => { engine.caps().then(setCaps).catch(() => {}); engine.balance().then(setBalance).catch(() => {}); }, [engine]);

  const say = useCallback((m: Omit<Msg, 'id'>) => setMessages(ms => [...ms, { ...m, id: engine.newId() }]), [engine]);
  const putRun = useCallback((r: MakeRun) => {
    setRuns(rs => ({ ...rs, [r.id]: r }));
    if (started(r)) engine.history.put(r).catch(() => {});
  }, [engine]);

  const executors = useCallback((runId: string): Executors => ({
    ...engine.executors,
    room: async (_step, input) => {
      await optsRef.current.onUse?.([input], { runId, prompt: runsRef.current[runId]?.request ?? '' });
    },
  }), [engine]);
  const activeIdRef = useRef(activeId); activeIdRef.current = activeId;

  const go = useCallback(async (runId: string, fromStepId?: string) => {
    const run = runsRef.current[runId];
    if (!run) return;
    setBusy('running');
    try {
      const done = await runPlan(run, {
        executors: executors(runId), ctx: ctxRef.current, approved: true, fromStepId,
        onUpdate: putRun,
        // Stop for a pick when the step builds on several options the user hasn't chosen between yet.
        pauseBefore: (step, r) => !!step.fromStep && outputsOf(r, step.fromStep).length > 1 && r.picks[step.fromStep] === undefined,
      });
      putRun(done);
      const failedStep = done.plan.steps.find(s => done.status[s.id] === 'failed');
      const paused = done.plan.steps.find(s => done.status[s.id] === 'waiting');
      if (failedStep) say({ role: 'aria', text: `${failedStep.label} didn't work: ${done.errors[failedStep.id]}${failedStep.where === 'cloud' ? ' Nothing was charged.' : ''}` });
      else if (paused) say({ role: 'aria', text: `Pick the one you like, then I'll ${paused.label.charAt(0).toLowerCase()}${paused.label.slice(1)}. You can also say “use the second one”.` });
      else if (done.plan.steps.every(st => done.status[st.id] === 'done')) {
        const placed = done.plan.steps.find(st => st.kind === 'place');
        const spent = done.creditsSpent ? ` Used ${done.creditsSpent} credits.` : ' It was free.';
        say({ role: 'aria', text: placed ? `Done — it's on ${ctxRef.current.placeTarget ?? 'your project'}.${spent}` : `Done. Pick the one you like and press Use.${spent}` });
      }
      engine.balance().then(setBalance).catch(() => {});
    } catch (e) {
      say({ role: 'aria', text: e instanceof RunError ? e.message : 'Something went wrong running that.' });
    } finally { setBusy(null); }
  }, [engine, executors, putRun, say]);

  const approve = useCallback((runId: string) => go(runId), [go]);

  /** Continue a paused run (or remake later steps after changing a pick). */
  const continueRun = useCallback((runId: string) => {
    const r = runsRef.current[runId];
    if (!r) return;
    // Paused or failed → carry on from there; finished → remake from the first step that builds on a pick.
    const next = r.plan.steps.find(s => r.status[s.id] !== 'done') ?? remakeDue(r);
    if (!next) return;
    const picks = { ...r.picks };
    if (next.fromStep && picks[next.fromStep] === undefined) picks[next.fromStep] = 0;
    runsRef.current = { ...runsRef.current, [runId]: { ...r, picks } };
    setRuns(runsRef.current);
    go(runId, next.id);
  }, [go]);

  const pick = useCallback((runId: string, stepId: string, index: number) => {
    const r = runsRef.current[runId];
    if (!r) return;
    putRun({ ...r, picks: { ...r.picks, [stepId]: index } });
  }, [putRun]);

  const reroute = useCallback((r: MakeRun, m: RunMode): MakeRun => ({ ...r, plan: routePlan(r.plan, m, capsRef.current) }), []);

  const setMode = useCallback((m: RunMode) => {
    setModeState(m);
    try { localStorage.setItem(modeKey(ctxRef.current.source), m); } catch { /* ignore */ }
    setRuns(rs => Object.fromEntries(Object.entries(rs).map(([k, r]) => [k, started(r) ? r : reroute(r, m)])));
  }, [reroute]);

  // Re-price unstarted plans once the PC's abilities are known.
  useEffect(() => { setRuns(rs => Object.fromEntries(Object.entries(rs).map(([k, r]) => [k, started(r) ? r : reroute(r, mode)]))); }, [caps]); // eslint-disable-line react-hooks/exhaustive-deps

  /** meta: a refinement started from an existing result (gallery Variations/Animate…) keeps its lineage. */
  const send = useCallback(async (text: string, voice?: 'device' | 'browser', meta?: { title?: string; parentRunId?: string }) => {
    const t = text.trim();
    if (!t || busy === 'planning') return;
    say({ role: 'user', text: t, voice });
    const active = activeIdRef.current ? runsRef.current[activeIdRef.current] : undefined;

    if (active && !meta) {
      const rev = revisePlan(active.plan, t);
      if (rev.understood) {
        let r = active;
        let m = mode;
        if (rev.mode) { m = rev.mode; setMode(rev.mode); }
        if (rev.pick) r = { ...r, picks: { ...r.picks, [rev.pick.stepId]: rev.pick.index } };
        if (!started(active)) r = { ...r, plan: routePlan({ ...active.plan, steps: rev.plan.steps }, m, capsRef.current) };
        putRun(r);
        // The plan card above updates in place; the reply only says what changed.
        say({ role: 'aria', text: `Done — ${rev.note}.${started(active) ? (rev.pick ? ' Press Continue when you\'re ready.' : '') : ` New total: ${r.plan.totalCredits ? `${r.plan.totalCredits} credits` : 'free'}.`}` });
        return;
      }
    }

    setBusy('planning');
    try {
      const lane = await engine.planner().catch(() => undefined);
      const plan = await planRequest(t, ctxRef.current, lane);
      const priced = routePlan(plan, mode, capsRef.current);
      const run = newRun(engine.newId(), t, ctxRef.current.source, meta?.title ? { ...priced, title: meta.title } : priced, Date.now(), meta?.parentRunId);
      runsRef.current = { ...runsRef.current, [run.id]: run };
      setRuns(runsRef.current);
      setActiveId(run.id); activeIdRef.current = run.id;
      say({ role: 'aria', text: plan.reply, runId: run.id });
      if (!priced.needsApproval && !priced.blocked && (optsRef.current.autoRunFree ?? true)) {
        setBusy(null);
        await go(run.id);
        return;
      }
    } finally { setBusy(b => (b === 'planning' ? null : b)); }
  }, [busy, engine, go, mode, putRun, say, setMode]);

  const use = useCallback(async (runId: string, outs: MakeOutput[]) => {
    const r = runsRef.current[runId];
    await optsRef.current.onUse?.(outs, { runId, prompt: r?.request ?? '' });
  }, []);

  return { caps, mode, setMode, balance, messages, runs, activeId, busy, send, approve, continueRun, pick, use, deviceVoice: !!engine.deviceVoice || caps.asr };
}

export type MakeSession = ReturnType<typeof useMakeSession>;
